"""Idempotent scheduler that moves due scheduled rides into real GPS driver dispatch.

Guarantees:
- Never dispatches before the configured dispatch window (default 15 minutes before pickup).
- Uses atomic update_one precondition (status='scheduled', dispatch_triggered_at=None) so
  duplicate scheduler runs NEVER create duplicate dispatch requests or notifications.
- Uses ONLY real eligible online fresh-GPS drivers within 10 km; never promises a driver
  or simulates acceptance/completion.
"""

from datetime import datetime, timedelta, timezone
from typing import Dict, Any, List

from ..extensions import get_store
from ..models.constants import (
    SCHEDULE_DISPATCH_WINDOW_MINUTES,
    STATUS_REQUESTED,
    STATUS_SCHEDULED,
)
from ..models.schemas import utc_now_iso
from .notification_service import create_notification, notify_eligible_drivers_for_request


def process_due_scheduled_rides(window_minutes: int = SCHEDULE_DISPATCH_WINDOW_MINUTES) -> List[Dict[str, Any]]:
    """
    Promote all scheduled rides whose pickup time is within `window_minutes` from now
    into `status='requested'` for real 10 km GPS driver matching.
    Returns list of promoted booking summaries.
    """
    store = get_store()
    now_dt = datetime.now(timezone.utc)
    cutoff_dt = now_dt + timedelta(minutes=max(1, int(window_minutes)))

    scheduled = store.bookings.find_many(
        {"status": STATUS_SCHEDULED},
        sort_key="scheduled_for_utc",
        descending=False,
        limit=100,
    )
    promoted: List[Dict[str, Any]] = []
    for booking in scheduled:
        if booking.get("dispatch_triggered_at") is not None:
            continue
        raw_ts = booking.get("scheduled_for_utc")
        if not raw_ts:
            continue
        try:
            sched_dt = datetime.fromisoformat(str(raw_ts).replace("Z", "+00:00"))
            if sched_dt.tzinfo is None:
                sched_dt = sched_dt.replace(tzinfo=timezone.utc)
            sched_dt = sched_dt.astimezone(timezone.utc)
        except ValueError:
            continue

        if sched_dt > cutoff_dt:
            continue

        now_iso = utc_now_iso()
        updated = store.bookings.update_one(
            {
                "_id": booking["_id"],
                "status": STATUS_SCHEDULED,
                "dispatch_triggered_at": None,
            },
            {
                "$set": {
                    "status": STATUS_REQUESTED,
                    "dispatch_triggered_at": now_iso,
                    "updated_at": now_iso,
                },
                "$push": {
                    "status_history": {
                        "status": STATUS_REQUESTED,
                        "timestamp": now_iso,
                        "note": "Scheduled dispatch window opened. Searching for a nearby eligible GPS driver.",
                    }
                },
            },
        )
        if not updated:
            continue  # Already transitioned concurrently

        notified = notify_eligible_drivers_for_request(
            category=updated["category"],
            pickup_lat=updated["pickup"]["lat"],
            pickup_lng=updated["pickup"]["lng"],
            notif_type="ride_request_nearby",
            title=f"Scheduled {updated['category']} ride ready",
            body=f"{updated['booking_code']}: {updated['pickup']['address']} to {updated['destination']['address']}.",
            entity_type="ride",
            entity_id=updated["_id"],
            link_path="/driver",
        )
        msg = (
            f"Dispatch window opened for scheduled ride {updated['booking_code']}. "
            + (
                f"Notified {notified} nearby eligible driver{'s' if notified != 1 else ''}."
                if notified > 0
                else "No eligible nearby GPS drivers are online yet. We will keep searching until you cancel or a driver accepts."
            )
        )
        create_notification(
            updated["passenger_id"],
            "passenger",
            "scheduled_dispatch_started",
            f"Finding a driver for {updated['booking_code']}",
            msg,
            event_key=f"ride:{updated['_id']}:scheduled_dispatch",
            entity_type="ride",
            entity_id=updated["_id"],
            link_path=f"/ride/active/{updated['_id']}",
        )
        promoted.append(
            {
                "booking_id": updated["_id"],
                "booking_code": updated["booking_code"],
                "notified_drivers": notified,
            }
        )
    return promoted
