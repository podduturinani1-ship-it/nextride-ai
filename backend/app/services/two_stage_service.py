"""Two-Stage Remote Destination Journey service & critical safety enforcement (Stage 2B)."""

import random
import string
import uuid
from typing import Any, Dict, List, Optional

from ..extensions import get_store
from ..models.constants import (
    ACTIVE_STATUSES,
    STATUS_ACCEPTED,
    STATUS_ASSIGNED,
    STATUS_CANCELLED,
    STATUS_COMPLETED,
    STATUS_IN_PROGRESS,
    STATUS_REQUESTED,
)
from ..models.schemas import sanitize_booking, utc_now_iso
from ..repositories.store import DuplicateRecordError
from ..utils.errors import APIError
from ..utils.validators import validate_location_obj
from .dispatch_service import find_candidate_driver
from .ride_service import cancel_booking, create_booking
from .two_stage_planner_service import (
    find_distinct_driver_pair,
    plan_two_stage_journey,
)

# Explicit Two-Stage Journey States
TS_PLANNING = "planning"
TS_AWAITING_S1 = "awaiting_first_stage_driver"
TS_AWAITING_S2 = "awaiting_second_stage_driver"
TS_BOTH_CONFIRMED = "both_drivers_confirmed"
TS_S1_APPROACHING = "first_stage_approaching"
TS_S1_IN_PROGRESS = "first_stage_in_progress"
TS_S1_COMPLETED = "first_stage_completed"
TS_AT_INTERMEDIATE = "at_intermediate_point"
TS_S2_READY = "second_stage_ready"
TS_S2_IN_PROGRESS = "second_stage_in_progress"
TS_COMPLETED = "completed"
TS_SAFE_FALLBACK = "safe_fallback_required"
TS_ALLOCATION_FAILED = "allocation_failed"
TS_CANCELLED = "cancelled"

ACTIVE_TS_STATES = {
    TS_PLANNING,
    TS_AWAITING_S1,
    TS_AWAITING_S2,
    TS_BOTH_CONFIRMED,
    TS_S1_APPROACHING,
    TS_S1_IN_PROGRESS,
    TS_S1_COMPLETED,
    TS_AT_INTERMEDIATE,
    TS_S2_READY,
    TS_S2_IN_PROGRESS,
    TS_SAFE_FALLBACK,
}

# Hard transition rules for manual API transitions
TERMINAL_TS_STATES = {TS_COMPLETED, TS_CANCELLED, TS_ALLOCATION_FAILED}


def _ts_code() -> str:
    return "TS-" + "".join(random.choices(string.ascii_uppercase + string.digits, k=6))


def _hist(status: str, note: str) -> Dict[str, Any]:
    return {"status": status, "timestamp": utc_now_iso(), "note": note}


def _hydrate_booking(bid: Optional[str], viewer_role: str = "passenger") -> Optional[Dict[str, Any]]:
    if not bid:
        return None
    store = get_store()
    b = store.bookings.find_one({"_id": bid})
    if not b:
        return None
    driver_doc = (
        store.drivers.find_one({"_id": b["assigned_driver_id"]})
        if viewer_role == "passenger" and b.get("assigned_driver_id")
        else None
    )
    passenger_doc = (
        store.users.find_one({"_id": b["passenger_id"]})
        if viewer_role == "driver"
        else None
    )
    return sanitize_booking(b, viewer_role, passenger_doc=passenger_doc, driver_doc=driver_doc)


def _assign_booking_direct(booking_id: str, driver_id: str, note: str) -> Optional[Dict[str, Any]]:
    store = get_store()
    return store.bookings.update_one(
        {"_id": booking_id, "status": STATUS_REQUESTED},
        {
            "$set": {
                "assigned_driver_id": driver_id,
                "status": STATUS_ASSIGNED,
                "updated_at": utc_now_iso(),
            },
            "$push": {"status_history": _hist(STATUS_ASSIGNED, note)},
        },
    )


def _try_reassign_stage2(journey: Dict[str, Any], excluded_ids: List[str]) -> Optional[Dict[str, Any]]:
    """Attempt to find a replacement distinct online driver for Stage 2."""
    store = get_store()
    s1 = store.bookings.find_one({"_id": journey.get("stage_1_booking_id")})
    s2 = store.bookings.find_one({"_id": journey.get("stage_2_booking_id")})
    if not s2:
        return None
    excluded = set(excluded_ids or [])
    excluded.update(s2.get("rejected_driver_ids", []))
    if s1 and s1.get("assigned_driver_id"):
        excluded.add(s1["assigned_driver_id"])

    candidate = find_candidate_driver(
        s2["category"],
        s2["pickup"]["lat"],
        s2["pickup"]["lng"],
        excluded_driver_ids=list(excluded),
    )
    if not candidate:
        return None

    updated_s2 = store.bookings.update_one(
        {"_id": s2["_id"], "status": {"$in": [STATUS_REQUESTED, STATUS_CANCELLED]}},
        {
            "$set": {
                "assigned_driver_id": candidate["_id"],
                "rejected_driver_ids": list(excluded),
                "status": STATUS_ASSIGNED,
                "cancelled_at": None,
                "cancel_reason": None,
                "updated_at": utc_now_iso(),
            },
            "$push": {
                "status_history": _hist(
                    STATUS_ASSIGNED,
                    "Replacement second-stage driver assigned (awaiting explicit acceptance).",
                )
            },
        },
    )
    return updated_s2


def sync_two_stage_journey(journey: Dict[str, Any]) -> Dict[str, Any]:
    """
    Derive and persist exact Two-Stage Journey state from both underlying bookings.
    ENFORCES: Never mark confirmed until BOTH Stage 1 AND Stage 2 are explicitly accepted!
    """
    store = get_store()
    status = journey["status"]
    if status in TERMINAL_TS_STATES:
        return journey

    s1 = store.bookings.find_one({"_id": journey.get("stage_1_booking_id")})
    s2 = store.bookings.find_one({"_id": journey.get("stage_2_booking_id")})
    if not s1 or not s2:
        return journey

    s1_st = s1["status"]
    s2_st = s2["status"]
    new_status = status
    note = None

    # Stage 1 cancelled → whole journey cancels safely (and cancel Stage 2 if still pending)
    if s1_st == STATUS_CANCELLED:
        if s2_st in (STATUS_REQUESTED, STATUS_ASSIGNED, STATUS_ACCEPTED):
            store.bookings.update_one(
                {"_id": s2["_id"], "status": s2_st},
                {
                    "$set": {
                        "status": STATUS_CANCELLED,
                        "cancelled_at": utc_now_iso(),
                        "cancel_reason": "First-stage ride cancelled",
                        "updated_at": utc_now_iso(),
                    },
                    "$push": {"status_history": _hist(STATUS_CANCELLED, "First-stage ride cancelled")},
                },
            )
        new_status = TS_CANCELLED
        note = "Two-Stage journey cancelled because the first-stage ride was cancelled."

    # Stage 2 cancelled or dropped back to requested (declined) → try reassignment or SAFE FALLBACK!
    elif s2_st in (STATUS_REQUESTED, STATUS_CANCELLED) and s1_st != STATUS_COMPLETED:
        reassigned = None
        if s2_st == STATUS_REQUESTED and s2.get("assigned_driver_id") is None:
            # Already unmatched after decline — attempt immediate replacement check
            reassigned = _try_reassign_stage2(journey, [])
        elif s2_st == STATUS_CANCELLED:
            prev_s2_drv = s2.get("assigned_driver_id")
            excl = [prev_s2_drv] if prev_s2_drv else []
            reassigned = _try_reassign_stage2(journey, excl)

        if reassigned:
            new_status = TS_AWAITING_S2
            note = "Previous second-stage driver unavailable. Replacement driver assigned and awaiting explicit acceptance."
        else:
            if s1_st in (STATUS_ACCEPTED, STATUS_IN_PROGRESS):
                new_status = TS_SAFE_FALLBACK
                note = (
                    "SAFETY ALERT: Second-stage driver is unavailable. Do NOT exit at the intermediate "
                    "point without a confirmed continuation driver. Retry reassignment or arrange a safe fallback."
                )
            else:
                new_status = TS_AWAITING_S2
                note = (
                    "Second-stage driver declined or is unavailable. Journey is NOT confirmed yet — "
                    "retry allocation or switch to Direct Ride."
                )

    elif s2_st == STATUS_COMPLETED:
        new_status = TS_COMPLETED
        note = "Two-Stage journey completed! Both legs finished safely."

    elif s2_st == STATUS_IN_PROGRESS:
        new_status = TS_S2_IN_PROGRESS
        note = "Second-stage ride in progress to final destination."

    elif s1_st == STATUS_COMPLETED:
        if s2_st == STATUS_ACCEPTED:
            if status in (TS_S1_COMPLETED, TS_AT_INTERMEDIATE):
                new_status = TS_S2_READY
                note = "Second-stage driver is ready at the intermediate transfer hub."
            elif status not in (TS_S2_READY, TS_AT_INTERMEDIATE):
                new_status = TS_S1_COMPLETED
                note = "First-stage completed at intermediate transfer hub. Proceed to second-stage driver."
        else:
            new_status = TS_SAFE_FALLBACK
            note = "SAFETY ALERT: Second-stage driver is no longer confirmed. Retry allocation immediately."

    elif s1_st == STATUS_IN_PROGRESS:
        if s2_st == STATUS_ACCEPTED:
            new_status = TS_S1_IN_PROGRESS
            note = "First-stage ride in progress toward intermediate hub (second-stage driver confirmed)."
        elif s2_st == STATUS_ASSIGNED:
            new_status = TS_AWAITING_S2
            note = "Replacement second-stage driver assigned and awaiting explicit acceptance."
        else:
            new_status = TS_SAFE_FALLBACK
            note = "SAFETY ALERT: Second-stage driver is not confirmed while first-stage is active."

    elif s1_st == STATUS_ACCEPTED and s2_st == STATUS_ACCEPTED:
        if status not in (TS_BOTH_CONFIRMED, TS_S1_APPROACHING):
            new_status = TS_BOTH_CONFIRMED
            note = "Both drivers have explicitly accepted! Your Two-Stage journey is now confirmed."

    elif s1_st == STATUS_ACCEPTED and s2_st == STATUS_ASSIGNED:
        new_status = TS_AWAITING_S2
        note = "First-stage driver accepted. Waiting for second-stage driver to explicitly accept."

    elif s1_st == STATUS_ASSIGNED and s2_st == STATUS_ACCEPTED:
        new_status = TS_AWAITING_S1
        note = "Second-stage driver accepted. Waiting for first-stage driver to explicitly accept."

    elif s1_st == STATUS_REQUESTED:
        new_status = TS_AWAITING_S1
        note = "Waiting for an available first-stage driver."

    if new_status != status:
        now = utc_now_iso()
        set_fields: Dict[str, Any] = {"status": new_status, "updated_at": now}
        if new_status == TS_COMPLETED:
            set_fields["completed_at"] = now
        elif new_status == TS_CANCELLED:
            set_fields["cancelled_at"] = now
        updated = store.journeys.update_one(
            {"_id": journey["_id"], "status": status},
            {
                "$set": set_fields,
                "$push": {"status_history": _hist(new_status, note or f"Status updated: {new_status}")},
            },
        )
        if updated:
            return updated
    return journey


def _serialize_ts_journey(journey: Dict[str, Any], viewer_role: str = "passenger") -> Dict[str, Any]:
    synced = sync_two_stage_journey(journey)
    s1 = _hydrate_booking(synced.get("stage_1_booking_id"), viewer_role)
    s2 = _hydrate_booking(synced.get("stage_2_booking_id"), viewer_role)
    s1_accepted = bool(s1 and s1["status"] in (STATUS_ACCEPTED, STATUS_IN_PROGRESS, STATUS_COMPLETED))
    s2_accepted = bool(s2 and s2["status"] in (STATUS_ACCEPTED, STATUS_IN_PROGRESS, STATUS_COMPLETED))

    return {
        "id": synced["_id"],
        "journey_code": synced["journey_code"],
        "journey_type": "two_stage_remote",
        "trip_type": "two_stage_remote",
        "status": synced["status"],
        "is_confirmed": bool(s1_accepted and s2_accepted),
        "safety_warning": (
            "Second-stage driver is not currently confirmed. Do NOT drop or exit at the intermediate point."
            if synced["status"] == TS_SAFE_FALLBACK
            else (
                "Pending explicit acceptance from both drivers. Split journey is NOT confirmed yet."
                if synced["status"] in (TS_AWAITING_S1, TS_AWAITING_S2)
                else None
            )
        ),
        "road_category": synced["road_category"],
        "pickup": synced["pickup"],
        "destination": synced["destination"],
        "plan": synced["plan"],
        "direct_comparison": synced.get("direct_comparison"),
        "stage_1_booking": s1,
        "stage_2_booking": s2,
        "status_history": synced.get("status_history", []),
        "created_at": synced.get("created_at"),
        "updated_at": synced.get("updated_at"),
        "completed_at": synced.get("completed_at"),
        "cancelled_at": synced.get("cancelled_at"),
    }


def create_two_stage_journey(passenger_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    store = get_store()
    pickup = validate_location_obj(data.get("pickup"), "Pickup location")
    destination = validate_location_obj(data.get("destination"), "Destination")
    category = str(data.get("road_category") or "economy").strip().lower()

    # Prevent duplicate active journeys or overlapping direct rides
    existing_j = store.journeys.find_one(
        {"passenger_id": passenger_id, "status": {"$in": list(ACTIVE_TS_STATES)}}
    )
    if existing_j:
        raise APIError(
            "You already have an active Two-Stage journey. Complete or cancel it first.",
            409,
            "ACTIVE_JOURNEY_EXISTS",
        )
    existing_ride = store.bookings.find_one(
        {"passenger_id": passenger_id, "status": {"$in": list(ACTIVE_STATUSES)}}
    )
    if existing_ride:
        raise APIError(
            "You already have an active ride. Complete or cancel it before booking a Two-Stage Ride.",
            409,
            "ACTIVE_RIDE_EXISTS",
        )

    planned = plan_two_stage_journey(pickup, destination, road_category=category)
    if not planned["two_stage_available"] or not planned["two_stage_plan"]:
        raise APIError(
            planned.get("unavailable_reason") or "Two-Stage Ride is currently unavailable.",
            409,
            "TWO_STAGE_UNAVAILABLE",
        )

    plan = planned["two_stage_plan"]
    hub = plan["intermediate_point"]

    # Verify two DISTINCT real online drivers BEFORE creating linked bookings
    d1, d2, _, _ = find_distinct_driver_pair(
        category, pickup["lat"], pickup["lng"], hub["lat"], hub["lng"]
    )
    if not d1 or not d2 or d1["_id"] == d2["_id"]:
        raise APIError(
            "Could not reserve two distinct drivers right now. Please try Direct Ride.",
            409,
            "INSUFFICIENT_DRIVERS",
        )

    now = utc_now_iso()
    journey_id = f"ts_{uuid.uuid4().hex[:12]}"

    # Create Stage 1 & Stage 2 bookings explicitly assigned to distinct drivers (BOTH status='assigned', NOT accepted!)
    s1_booking = create_booking(
        passenger_id,
        {
            "pickup": plan["stage_1"]["pickup"],
            "destination": plan["stage_1"]["destination"],
            "category": category,
        },
        trip_type="two_stage_leg_1",
        journey_id=journey_id,
        segment_role="stage_1",
        allow_existing_active=True,
        forced_driver_id=d1["_id"],
    )
    try:
        s2_booking = create_booking(
            passenger_id,
            {
                "pickup": plan["stage_2"]["pickup"],
                "destination": plan["stage_2"]["destination"],
                "category": category,
            },
            trip_type="two_stage_leg_2",
            journey_id=journey_id,
            segment_role="stage_2",
            allow_existing_active=True,
            forced_driver_id=d2["_id"],
        )
    except Exception:
        store.bookings.delete_one({"_id": s1_booking["id"]})
        raise

    doc = {
        "_id": journey_id,
        "journey_code": _ts_code(),
        "journey_type": "two_stage_remote",
        "passenger_id": passenger_id,
        "status": TS_AWAITING_S1,
        "road_category": category,
        "pickup": pickup,
        "destination": destination,
        "plan": plan,
        "direct_comparison": planned["comparison"],
        "stage_1_booking_id": s1_booking["id"],
        "stage_2_booking_id": s2_booking["id"],
        "status_history": [
            _hist(
                TS_PLANNING,
                f"Two-Stage Ride planned via {hub['name']} (NOT confirmed yet — awaiting both driver acceptances).",
            ),
            _hist(
                TS_AWAITING_S1,
                "Requests sent to two distinct drivers (Leg 1 & Leg 2). Both must accept explicitly.",
            ),
        ],
        "created_at": now,
        "updated_at": now,
        "completed_at": None,
        "cancelled_at": None,
    }
    try:
        for attempt in range(5):
            try:
                store.journeys.insert_one(doc)
                break
            except DuplicateRecordError:
                if attempt == 4:
                    raise
                doc["journey_code"] = _ts_code()
    except Exception:
        store.bookings.delete_one({"_id": s1_booking["id"]})
        store.bookings.delete_one({"_id": s2_booking["id"]})
        raise
    return _serialize_ts_journey(doc, "passenger")


def list_passenger_two_stage_journeys(passenger_id: str) -> Dict[str, Any]:
    store = get_store()
    docs = store.journeys.find_many(
        {"passenger_id": passenger_id, "journey_type": "two_stage_remote"},
        sort_key="created_at",
        descending=True,
        limit=30,
    )
    serialized = [_serialize_ts_journey(d, "passenger") for d in docs]
    active = next((j for j in serialized if j["status"] in ACTIVE_TS_STATES), None)
    return {"journeys": serialized, "active_journey": active}


def get_two_stage_journey_for_user(journey_id: str, user_id: str, role: str) -> Dict[str, Any]:
    store = get_store()
    doc = store.journeys.find_one({"_id": journey_id, "journey_type": "two_stage_remote"})
    if not doc:
        raise APIError("Two-Stage journey not found.", 404, "JOURNEY_NOT_FOUND")
    if role == "passenger":
        if doc["passenger_id"] != user_id:
            raise APIError("You do not have access to this journey.", 403, "FORBIDDEN")
        return _serialize_ts_journey(doc, "passenger")
    # Driver access only if assigned to Stage 1 or Stage 2
    s1 = store.bookings.find_one({"_id": doc.get("stage_1_booking_id")})
    s2 = store.bookings.find_one({"_id": doc.get("stage_2_booking_id")})
    allowed_drivers = {
        b.get("assigned_driver_id") for b in (s1, s2) if b and b.get("assigned_driver_id")
    }
    if user_id not in allowed_drivers:
        raise APIError("You are not assigned to this journey.", 403, "FORBIDDEN")
    return _serialize_ts_journey(doc, "driver")


def retry_second_stage_allocation(journey_id: str, passenger_id: str) -> Dict[str, Any]:
    """Idempotent retry for assigning a replacement Stage 2 driver without duplicating bookings."""
    store = get_store()
    doc = store.journeys.find_one({"_id": journey_id, "journey_type": "two_stage_remote"})
    if not doc:
        raise APIError("Journey not found.", 404, "JOURNEY_NOT_FOUND")
    if doc["passenger_id"] != passenger_id:
        raise APIError("Forbidden.", 403, "FORBIDDEN")

    doc = sync_two_stage_journey(doc)
    if doc["status"] in TERMINAL_TS_STATES:
        raise APIError("Cannot retry allocation on a finished or cancelled journey.", 409, "INVALID_JOURNEY_STATE")

    s2 = store.bookings.find_one({"_id": doc.get("stage_2_booking_id")})
    if s2 and s2["status"] in (STATUS_ASSIGNED, STATUS_ACCEPTED, STATUS_IN_PROGRESS):
        return _serialize_ts_journey(doc, "passenger")

    reassigned = _try_reassign_stage2(doc, [])
    if reassigned:
        updated = store.journeys.update_one(
            {"_id": journey_id},
            {
                "$set": {"status": TS_AWAITING_S2, "updated_at": utc_now_iso()},
                "$push": {
                    "status_history": _hist(
                        TS_AWAITING_S2,
                        "Replacement second-stage driver found and awaiting explicit acceptance.",
                    )
                },
            },
        )
        return _serialize_ts_journey(updated or doc, "passenger")

    return _serialize_ts_journey(doc, "passenger")


def mark_at_intermediate_point(journey_id: str, passenger_id: str) -> Dict[str, Any]:
    store = get_store()
    doc = store.journeys.find_one({"_id": journey_id, "journey_type": "two_stage_remote"})
    if not doc:
        raise APIError("Journey not found.", 404, "JOURNEY_NOT_FOUND")
    if doc["passenger_id"] != passenger_id:
        raise APIError("Forbidden.", 403, "FORBIDDEN")
    doc = sync_two_stage_journey(doc)
    if doc["status"] not in (TS_S1_COMPLETED, TS_S2_READY):
        raise APIError(
            "You can mark yourself at the intermediate hub only after Stage 1 completes.",
            409,
            "INVALID_JOURNEY_STATE",
        )
    updated = store.journeys.update_one(
        {"_id": journey_id},
        {
            "$set": {"status": TS_AT_INTERMEDIATE, "updated_at": utc_now_iso()},
            "$push": {
                "status_history": _hist(
                    TS_AT_INTERMEDIATE,
                    f"Passenger confirmed waiting at {doc['plan']['intermediate_point']['name']}.",
                )
            },
        },
    )
    return _serialize_ts_journey(updated or doc, "passenger")


def cancel_two_stage_journey(
    journey_id: str, passenger_id: str, reason: Optional[str] = None
) -> Dict[str, Any]:
    store = get_store()
    doc = store.journeys.find_one({"_id": journey_id, "journey_type": "two_stage_remote"})
    if not doc:
        raise APIError("Journey not found.", 404, "JOURNEY_NOT_FOUND")
    if doc["passenger_id"] != passenger_id:
        raise APIError("Forbidden.", 403, "FORBIDDEN")
    doc = sync_two_stage_journey(doc)
    if doc["status"] in TERMINAL_TS_STATES:
        raise APIError("Journey is already finished or cancelled.", 409, "INVALID_JOURNEY_STATE")
    if doc["status"] == TS_S2_IN_PROGRESS:
        raise APIError("Cannot cancel while the second-stage ride is in progress.", 409, "INVALID_JOURNEY_STATE")

    for key in ("stage_1_booking_id", "stage_2_booking_id"):
        bid = doc.get(key)
        if not bid:
            continue
        b = store.bookings.find_one({"_id": bid})
        if b and b["status"] in (STATUS_REQUESTED, STATUS_ASSIGNED, STATUS_ACCEPTED):
            cancel_booking(
                bid,
                passenger_id,
                "passenger",
                reason="Parent Two-Stage journey cancelled",
            )

    clean_reason = (reason or "Cancelled by passenger").strip()[:180]
    updated = store.journeys.update_one(
        {"_id": journey_id},
        {
            "$set": {"status": TS_CANCELLED, "cancelled_at": utc_now_iso(), "updated_at": utc_now_iso()},
            "$push": {"status_history": _hist(TS_CANCELLED, clean_reason)},
        },
    )
    return _serialize_ts_journey(updated or doc, "passenger")
