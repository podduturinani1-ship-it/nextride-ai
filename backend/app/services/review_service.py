"""Post-ride passenger review service (strict ownership, completed-only, unique per trip)."""

import uuid
from typing import Any, Dict, List, Optional

from ..extensions import get_store
from ..models.constants import STATUS_COMPLETED
from ..models.schemas import utc_now_iso
from ..repositories.store import DuplicateRecordError
from ..utils.errors import APIError

VALID_REVIEW_SOURCES = {"modal", "activity", "chat_confirmed"}
CHILD_LEG_TRIP_TYPES = {
    "metro_first_mile",
    "metro_last_mile",
    "two_stage_leg_1",
    "two_stage_leg_2",
}


def _serialize_review(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": doc["_id"],
        "booking_id": doc["booking_id"],
        "booking_code": doc.get("booking_code"),
        "rating": int(doc["rating"]),
        "comment": doc.get("comment") or "",
        "category": doc.get("category"),
        "source": doc.get("source", "modal"),
        "created_at": doc.get("created_at"),
    }


def _find_reviewable_record(target_id: str) -> tuple[Optional[str], Optional[Dict[str, Any]]]:
    """Locate either a direct booking or a top-level Metro/Two-Stage journey."""
    store = get_store()
    bk = store.bookings.find_one({"_id": target_id})
    if bk:
        return "booking", bk
    jrn = store.journeys.find_one({"_id": target_id})
    if jrn:
        return "journey", jrn
    return None, None


def list_eligible_completed_rides(passenger_id: str, limit: int = 10) -> List[Dict[str, Any]]:
    """
    Return completed direct rides and completed Metro/Two-Stage journeys owned by
    the passenger that have not yet been reviewed. Child leg bookings are skipped so
    multimodal trips are never prompted for duplicate reviews.
    """
    store = get_store()
    existing_reviews = store.ride_reviews.find_many(
        {"passenger_id": passenger_id}, limit=200
    )
    reviewed_ids = {r.get("booking_id") for r in existing_reviews}

    eligible: List[Dict[str, Any]] = []

    completed_bookings = store.bookings.find_many(
        {"passenger_id": passenger_id, "status": STATUS_COMPLETED},
        sort_key="completed_at",
        descending=True,
        limit=max(1, min(50, limit * 4)),
    )
    for bk in completed_bookings:
        if bk.get("trip_type") in CHILD_LEG_TRIP_TYPES:
            continue
        if bk["_id"] in reviewed_ids:
            continue
        driver_doc = (
            store.drivers.find_one({"_id": bk.get("assigned_driver_id")})
            if bk.get("assigned_driver_id")
            else None
        )
        eligible.append(
            {
                "booking_id": bk["_id"],
                "booking_code": bk.get("booking_code"),
                "trip_type": bk.get("trip_type", "standard"),
                "category": bk.get("category"),
                "pickup_address": (bk.get("pickup") or {}).get("address", ""),
                "destination_address": (bk.get("destination") or {}).get("address", ""),
                "fare_final": bk.get("fare_final") or bk.get("fare_estimated"),
                "currency": bk.get("currency", "INR"),
                "completed_at": bk.get("completed_at") or bk.get("updated_at"),
                "driver_name": driver_doc.get("name") if driver_doc else None,
                "vehicle_model": driver_doc.get("vehicle_model") if driver_doc else None,
                "vehicle_plate": driver_doc.get("vehicle_plate") if driver_doc else None,
            }
        )

    completed_journeys = store.journeys.find_many(
        {"passenger_id": passenger_id, "status": STATUS_COMPLETED},
        sort_key="completed_at",
        descending=True,
        limit=max(1, min(50, limit * 2)),
    )
    for jrn in completed_journeys:
        if jrn["_id"] in reviewed_ids:
            continue
        plan = jrn.get("plan") or {}
        jtype = jrn.get("journey_type", "metro_assisted")
        fare = plan.get("combined_fare") if jtype == "two_stage_remote" else plan.get("total_fare")
        eligible.append(
            {
                "booking_id": jrn["_id"],
                "booking_code": jrn.get("journey_code"),
                "trip_type": jtype,
                "category": jrn.get("road_category", "economy"),
                "pickup_address": (jrn.get("pickup") or {}).get("address", ""),
                "destination_address": (jrn.get("destination") or {}).get("address", ""),
                "fare_final": fare,
                "currency": "INR",
                "completed_at": jrn.get("completed_at") or jrn.get("updated_at"),
                "driver_name": None,
                "vehicle_model": None,
                "vehicle_plate": None,
            }
        )

    eligible.sort(key=lambda item: str(item.get("completed_at") or ""), reverse=True)
    return eligible[:limit]


def list_passenger_reviews(passenger_id: str, limit: int = 50) -> List[Dict[str, Any]]:
    store = get_store()
    docs = store.ride_reviews.find_many(
        {"passenger_id": passenger_id},
        sort_key="created_at",
        descending=True,
        limit=max(1, min(100, int(limit))),
    )
    return [_serialize_review(d) for d in docs]


def get_review_for_booking(booking_id: str, passenger_id: str) -> Dict[str, Any]:
    kind, rec = _find_reviewable_record(booking_id)
    if not rec:
        raise APIError("Booking not found.", 404, "BOOKING_NOT_FOUND")
    if rec.get("passenger_id") != passenger_id:
        raise APIError("You do not have access to this booking.", 403, "FORBIDDEN")
    store = get_store()
    rev = store.ride_reviews.find_one({"booking_id": booking_id})
    if not rev:
        raise APIError("No review found for this booking.", 404, "REVIEW_NOT_FOUND")
    return _serialize_review(rev)


def submit_review(passenger_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Persist an explicit passenger-confirmed review for an owned, completed booking
    or completed top-level Metro/Two-Stage journey.
    Never modifies driver ratings or earnings. Strictly prevents duplicate reviews.
    """
    booking_id = str(data.get("booking_id") or "").strip()
    if not booking_id:
        raise APIError("booking_id is required.", 400, "INVALID_BOOKING_ID")

    raw_rating = data.get("rating")
    if isinstance(raw_rating, bool) or not isinstance(raw_rating, int) or not (1 <= raw_rating <= 5):
        raise APIError("Rating must be an integer between 1 and 5.", 400, "INVALID_RATING")

    raw_comment = data.get("comment")
    comment = ""
    if raw_comment is not None:
        if not isinstance(raw_comment, str):
            raise APIError("Comment must be a string.", 400, "INVALID_COMMENT")
        comment = raw_comment.strip()
        if len(comment) > 600:
            raise APIError("Comment must be 600 characters or fewer.", 400, "COMMENT_TOO_LONG")

    raw_source = str(data.get("source") or "modal").strip().lower()
    source = raw_source if raw_source in VALID_REVIEW_SOURCES else "modal"

    kind, rec = _find_reviewable_record(booking_id)
    if not rec:
        raise APIError("Booking not found.", 404, "BOOKING_NOT_FOUND")
    if rec.get("passenger_id") != passenger_id:
        raise APIError("You can only review your own completed rides.", 403, "FORBIDDEN")
    if rec.get("status") != STATUS_COMPLETED:
        raise APIError(
            "Only completed rides can be reviewed.",
            409,
            "BOOKING_NOT_COMPLETED",
        )

    store = get_store()
    existing = store.ride_reviews.find_one({"booking_id": booking_id})
    if existing:
        raise APIError("You have already reviewed this ride.", 409, "REVIEW_EXISTS")

    doc = {
        "_id": f"rev_{uuid.uuid4().hex[:12]}",
        "booking_id": booking_id,
        "booking_code": rec.get("booking_code") if kind == "booking" else rec.get("journey_code"),
        "passenger_id": passenger_id,
        "driver_id": rec.get("assigned_driver_id") if kind == "booking" else None,
        "category": rec.get("category") if kind == "booking" else rec.get("road_category"),
        "trip_type": rec.get("trip_type", "standard") if kind == "booking" else rec.get("journey_type", "metro_assisted"),
        "rating": raw_rating,
        "comment": comment,
        "source": source,
        "created_at": utc_now_iso(),
    }
    try:
        store.ride_reviews.insert_one(doc)
    except DuplicateRecordError:
        raise APIError("You have already reviewed this ride.", 409, "REVIEW_EXISTS")
    return _serialize_review(doc)
