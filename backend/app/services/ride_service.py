"""Booking lifecycle service with strict state transitions and ride history recording."""

import random
import string
import uuid
from typing import Any, Dict, List, Optional

from ..extensions import get_store
from ..models.constants import (
    ACTIVE_STATUSES,
    ALLOWED_TRANSITIONS,
    RIDE_CATEGORIES,
    STATUS_ACCEPTED,
    STATUS_ASSIGNED,
    STATUS_CANCELLED,
    STATUS_COMPLETED,
    STATUS_IN_PROGRESS,
    STATUS_REQUESTED,
    TRIP_TYPE_STANDARD,
)
from ..models.schemas import sanitize_booking, utc_now_iso
from ..repositories.store import DuplicateRecordError
from ..utils.errors import APIError
from ..utils.validators import validate_location_obj
from .dispatch_service import (
    check_driver_eligibility,
    evaluate_driver_gps,
    get_busy_driver_ids,
    get_dispatch_radius_km,
)
from .fare_service import estimate_category_fare, haversine_km
from .location_service import get_route
from .service_area import validate_trip_service_area


def _generate_booking_code() -> str:
    suffix = "".join(random.choices(string.ascii_uppercase + string.digits, k=6))
    return f"NR-{suffix}"


def _hydrate_booking(booking: Dict[str, Any], viewer_role: str) -> Dict[str, Any]:
    store = get_store()
    passenger_doc = (
        store.users.find_one({"_id": booking["passenger_id"]})
        if viewer_role == "driver"
        else None
    )
    driver_doc = (
        store.drivers.find_one({"_id": booking["assigned_driver_id"]})
        if viewer_role == "passenger" and booking.get("assigned_driver_id")
        else None
    )
    return sanitize_booking(booking, viewer_role, passenger_doc=passenger_doc, driver_doc=driver_doc)


def _assert_transition(current_status: str, next_status: str) -> None:
    if next_status not in ALLOWED_TRANSITIONS.get(current_status, set()):
        raise APIError(
            f"Cannot transition ride from '{current_status}' to '{next_status}'.",
            409,
            "INVALID_STATE_TRANSITION",
        )


def _append_history_entry(status: str, note: str) -> Dict[str, Any]:
    return {"status": status, "timestamp": utc_now_iso(), "note": note}


def create_booking(
    passenger_id: str,
    data: Dict[str, Any],
    *,
    trip_type: str = TRIP_TYPE_STANDARD,
    journey_id: Optional[str] = None,
    segment_role: Optional[str] = None,
    allow_existing_active: bool = False,
    forced_driver_id: Optional[str] = None,
) -> Dict[str, Any]:
    store = get_store()
    pickup = validate_location_obj(data.get("pickup"), "Pickup location")
    destination = validate_location_obj(data.get("destination"), "Destination")
    validate_trip_service_area(pickup, destination)

    if haversine_km(pickup["lat"], pickup["lng"], destination["lat"], destination["lng"]) < 0.05:
        raise APIError(
            "Pickup and destination are too close. Please choose different locations.",
            400,
            "SAME_LOCATION",
        )

    category = str(data.get("category") or "").strip().lower()
    if category not in RIDE_CATEGORIES:
        raise APIError(
            "Invalid ride category. Choose bike, auto, economy, or premium.",
            400,
            "INVALID_CATEGORY",
        )

    # Prevent multiple simultaneous active rides per passenger (unless internal journey leg)
    if not allow_existing_active:
        existing_active = store.bookings.find_one(
            {"passenger_id": passenger_id, "status": {"$in": list(ACTIVE_STATUSES)}}
        )
        if existing_active:
            raise APIError(
                "You already have an active ride. Complete or cancel it before booking another.",
                409,
                "ACTIVE_RIDE_EXISTS",
            )

    route = get_route(pickup["lat"], pickup["lng"], destination["lat"], destination["lng"])
    cat_info = RIDE_CATEGORIES[category]
    adjusted_duration = max(route["duration_min"] * (26.0 / cat_info["avg_speed_kmh"]), 3.0)
    estimate = estimate_category_fare(category, route["distance_km"], adjusted_duration)

    now = utc_now_iso()
    booking_doc = {
        "_id": f"bk_{uuid.uuid4().hex[:12]}",
        "booking_code": _generate_booking_code(),
        "trip_type": trip_type,
        "journey_id": journey_id,
        "segment_role": segment_role,
        "passenger_id": passenger_id,
        "assigned_driver_id": None,
        "rejected_driver_ids": [],
        "status": STATUS_REQUESTED,
        "category": category,
        "pickup": pickup,
        "destination": destination,
        "distance_km": route["distance_km"],
        "duration_min": estimate["duration_min"],
        "route_source": route["source"],
        "fare_estimated": estimate["estimated_fare"],
        "fare_final": None,
        "currency": "INR",
        "assignment_mode": "real_gps_dispatch",
        "status_history": [
            _append_history_entry(
                STATUS_REQUESTED,
                "Ride requested. Waiting for a nearby driver to accept.",
            )
        ],
        "segments": [],  # Reserved for future metro / two-stage trips
        "created_at": now,
        "updated_at": now,
        "completed_at": None,
        "cancelled_at": None,
        "cancel_reason": None,
    }

    # Standard and Metro rides ALWAYS stay 'requested' until an eligible real-GPS driver explicitly accepts.
    # Forced driver IDs are permitted ONLY for Two-Stage planner pairs that already verified online fresh GPS drivers
    # and still start in 'assigned' (never auto-accepted).
    if forced_driver_id:
        candidate = store.drivers.find_one({"_id": forced_driver_id, "is_online": True})
        if candidate:
            busy_ids = get_busy_driver_ids(store)
            ok, _, _ = check_driver_eligibility(
                candidate,
                pickup["lat"],
                pickup["lng"],
                category=category,
                busy_driver_ids=busy_ids,
            )
            if ok:
                booking_doc["assigned_driver_id"] = candidate["_id"]
                booking_doc["status"] = STATUS_ASSIGNED
                booking_doc["status_history"].append(
                    _append_history_entry(
                        STATUS_ASSIGNED,
                        f"Sent request to eligible nearby {category} driver (awaiting acceptance).",
                    )
                )

    for attempt in range(5):
        try:
            store.bookings.insert_one(booking_doc)
            break
        except DuplicateRecordError:
            if attempt == 4:
                raise APIError("Could not allocate a unique booking code. Please retry.", 500, "BOOKING_CODE_COLLISION")
            booking_doc["booking_code"] = _generate_booking_code()
    return _hydrate_booking(booking_doc, "passenger")


def try_assign_pending_bookings_for_driver(driver_id: str) -> None:
    """
    Deprecated no-op kept for backward compatibility.
    Bookings are never auto-assigned without explicit driver acceptance;
    eligible online fresh-GPS drivers see open 'requested' bookings within 10 km
    via GET /api/drivers/requests and accept explicitly.
    """
    return None


def get_booking_for_user(booking_id: str, user_id: str, role: str) -> Dict[str, Any]:
    store = get_store()
    booking = store.bookings.find_one({"_id": booking_id})
    if not booking:
        raise APIError("Booking not found.", 404, "BOOKING_NOT_FOUND")
    if role == "passenger" and booking["passenger_id"] != user_id:
        raise APIError("You do not have access to this booking.", 403, "FORBIDDEN")
    if role == "driver" and booking.get("assigned_driver_id") != user_id:
        raise APIError("You are not assigned to this booking.", 403, "FORBIDDEN")
    return _hydrate_booking(booking, role)


def get_passenger_rides(passenger_id: str) -> List[Dict[str, Any]]:
    store = get_store()
    docs = store.bookings.find_many(
        {"passenger_id": passenger_id}, sort_key="created_at", descending=True, limit=50
    )
    return [_hydrate_booking(d, "passenger") for d in docs]


def get_passenger_active_ride(passenger_id: str) -> Optional[Dict[str, Any]]:
    store = get_store()
    doc = store.bookings.find_one(
        {"passenger_id": passenger_id, "status": {"$in": list(ACTIVE_STATUSES)}}
    )
    return _hydrate_booking(doc, "passenger") if doc else None


def get_driver_requests_and_active(driver_id: str) -> Dict[str, Any]:
    store = get_store()
    driver = store.drivers.find_one({"_id": driver_id})
    active = store.bookings.find_one(
        {
            "assigned_driver_id": driver_id,
            "status": {"$in": [STATUS_ACCEPTED, STATUS_IN_PROGRESS]},
        }
    )
    # Never surface incoming requests while a driver is already serving an active trip
    if active:
        return {
            "incoming_requests": [],
            "active_ride": _hydrate_booking(active, "driver"),
        }

    # Include any explicit pre-assigned requests (e.g. Two-Stage legs)
    assigned = store.bookings.find_many(
        {"assigned_driver_id": driver_id, "status": STATUS_ASSIGNED},
        sort_key="created_at",
        descending=False,
    )
    incoming_docs: List[tuple[Dict[str, Any], Optional[float]]] = []
    seen_ids = set()

    if driver and driver.get("is_online"):
        gps_ok, _ = evaluate_driver_gps(driver)
        if gps_ok:
            for b in assigned:
                ok, _, dist_km = check_driver_eligibility(
                    driver,
                    b["pickup"]["lat"],
                    b["pickup"]["lng"],
                    category=b["category"],
                )
                if ok:
                    incoming_docs.append((b, dist_km))
                    seen_ids.add(b["_id"])

            # Broadcast open 'requested' bookings ONLY to eligible online fresh-GPS drivers within 10 km
            open_requests = store.bookings.find_many(
                {"status": STATUS_REQUESTED, "category": driver["vehicle_type"]},
                sort_key="created_at",
                descending=False,
                limit=50,
            )
            radius_km = get_dispatch_radius_km()
            for b in open_requests:
                if b["_id"] in seen_ids:
                    continue
                if driver_id in b.get("rejected_driver_ids", []):
                    continue
                if b.get("assigned_driver_id") not in (None, ""):
                    continue
                # Prevent one driver from seeing both legs of a Two-Stage journey
                if b.get("trip_type") in ("two_stage_leg_1", "two_stage_leg_2") and b.get("journey_id"):
                    j = store.journeys.find_one({"_id": b["journey_id"]})
                    if j:
                        other_key = (
                            "stage_2_booking_id"
                            if b["trip_type"] == "two_stage_leg_1"
                            else "stage_1_booking_id"
                        )
                        other_b = store.bookings.find_one({"_id": j.get(other_key)})
                        if other_b and other_b.get("assigned_driver_id") == driver_id:
                            continue
                ok, _, dist_km = check_driver_eligibility(
                    driver,
                    b["pickup"]["lat"],
                    b["pickup"]["lng"],
                    category=b["category"],
                    radius_km=radius_km,
                )
                if ok:
                    incoming_docs.append((b, dist_km))
                    seen_ids.add(b["_id"])

    incoming_payload: List[Dict[str, Any]] = []
    for b, dist_km in incoming_docs:
        item = _hydrate_booking(b, "driver")
        if dist_km is not None:
            item["pickup_distance_km"] = dist_km
        incoming_payload.append(item)

    return {
        "incoming_requests": incoming_payload,
        "active_ride": None,
    }


def get_driver_rides(driver_id: str) -> List[Dict[str, Any]]:
    store = get_store()
    docs = store.bookings.find_many(
        {
            "assigned_driver_id": driver_id,
            "status": {"$in": [STATUS_COMPLETED, STATUS_CANCELLED]},
        },
        sort_key="updated_at",
        descending=True,
        limit=50,
    )
    return [_hydrate_booking(d, "driver") for d in docs]


def driver_accept_booking(booking_id: str, driver_id: str) -> Dict[str, Any]:
    store = get_store()
    booking = store.bookings.find_one({"_id": booking_id})
    if not booking:
        raise APIError("Booking not found.", 404, "BOOKING_NOT_FOUND")
    driver = store.drivers.find_one({"_id": driver_id})
    if not driver:
        raise APIError("Driver account not found.", 404, "DRIVER_NOT_FOUND")

    status = booking["status"]
    if status == STATUS_ASSIGNED and booking.get("assigned_driver_id") != driver_id:
        raise APIError("This request is not assigned to you.", 403, "FORBIDDEN")
    if status not in (STATUS_REQUESTED, STATUS_ASSIGNED):
        _assert_transition(status, STATUS_ACCEPTED)

    # Prevent a driver from accepting a second simultaneous active trip
    existing_trip = store.bookings.find_one(
        {
            "assigned_driver_id": driver_id,
            "status": {"$in": [STATUS_ACCEPTED, STATUS_IN_PROGRESS]},
            "_id": {"$ne": booking_id},
        }
    )
    if existing_trip:
        raise APIError(
            "Complete or cancel your current active ride before accepting another.",
            409,
            "DRIVER_BUSY",
        )

    # Server-side revalidation: online, matching category, fresh verified GPS, and <= 10 km radius
    if driver_id in booking.get("rejected_driver_ids", []):
        raise APIError("You already declined this ride request.", 409, "REQUEST_DECLINED")

    ok, reason, _ = check_driver_eligibility(
        driver,
        booking["pickup"]["lat"],
        booking["pickup"]["lng"],
        category=booking["category"],
    )
    if not ok:
        if reason == "DRIVER_OFFLINE":
            raise APIError("Go online before accepting ride requests.", 409, "DRIVER_OFFLINE")
        if reason == "VEHICLE_MISMATCH":
            raise APIError("Your vehicle category does not match this request.", 403, "VEHICLE_MISMATCH")
        if reason == "GPS_STALE":
            raise APIError(
                "Your device GPS location is stale. Refresh location before accepting a ride.",
                409,
                "GPS_STALE",
            )
        if reason in ("GPS_MISSING", "GPS_NOT_VERIFIED"):
            raise APIError(
                "A verified active device GPS location is required to accept a ride.",
                409,
                "GPS_REQUIRED",
            )
        if reason == "OUT_OF_DISPATCH_RADIUS":
            raise APIError(
                f"You are outside the {get_dispatch_radius_km():g} km pickup radius for this request.",
                409,
                "OUT_OF_DISPATCH_RADIUS",
            )
        raise APIError("Driver is not eligible for this ride request.", 409, reason)

    # Two-Stage opposite-leg distinctness check
    if booking.get("trip_type") in ("two_stage_leg_1", "two_stage_leg_2") and booking.get("journey_id"):
        j = store.journeys.find_one({"_id": booking["journey_id"]})
        if j:
            other_key = (
                "stage_2_booking_id"
                if booking["trip_type"] == "two_stage_leg_1"
                else "stage_1_booking_id"
            )
            other_b = store.bookings.find_one({"_id": j.get(other_key)})
            if other_b and other_b.get("assigned_driver_id") == driver_id:
                raise APIError(
                    "The same driver cannot accept both legs of a Two-Stage journey.",
                    409,
                    "DUPLICATE_TWO_STAGE_DRIVER",
                )

    now = utc_now_iso()
    # Atomic conditional update prevents dual-accept race conditions & concurrent cancels
    match_query = (
        {"_id": booking_id, "status": STATUS_REQUESTED, "assigned_driver_id": None}
        if status == STATUS_REQUESTED
        else {"_id": booking_id, "status": STATUS_ASSIGNED, "assigned_driver_id": driver_id}
    )
    try:
        updated = store.bookings.update_one(
            match_query,
            {
                "$set": {
                    "assigned_driver_id": driver_id,
                    "status": STATUS_ACCEPTED,
                    "updated_at": now,
                },
                "$push": {
                    "status_history": _append_history_entry(
                        STATUS_ACCEPTED, "Driver accepted the ride and is heading to pickup."
                    )
                },
            },
        )
    except DuplicateRecordError:
        raise APIError(
            "Complete or cancel your current active ride before accepting another.",
            409,
            "DRIVER_BUSY",
        )
    if not updated:
        raise APIError(
            "This ride is no longer available to accept (it may have been accepted by another driver or cancelled).",
            409,
            "INVALID_STATE_TRANSITION",
        )
    return _hydrate_booking(updated, "driver")


def driver_reject_booking(booking_id: str, driver_id: str) -> Dict[str, Any]:
    store = get_store()
    booking = store.bookings.find_one({"_id": booking_id})
    if not booking:
        raise APIError("Booking not found.", 404, "BOOKING_NOT_FOUND")
    driver = store.drivers.find_one({"_id": driver_id})
    if not driver:
        raise APIError("Driver account not found.", 404, "DRIVER_NOT_FOUND")

    status = booking["status"]
    now = utc_now_iso()

    if status == STATUS_REQUESTED:
        if booking.get("category") != driver.get("vehicle_type"):
            raise APIError("This request is not available for your vehicle category.", 403, "FORBIDDEN")
        rejected = list(set(booking.get("rejected_driver_ids", []) + [driver_id]))
        updated = store.bookings.update_one(
            {"_id": booking_id, "status": STATUS_REQUESTED},
            {
                "$set": {"rejected_driver_ids": rejected, "updated_at": now},
            },
        )
        if not updated:
            raise APIError(
                "This ride request can no longer be declined.",
                409,
                "INVALID_STATE_TRANSITION",
            )
        return {"booking_id": booking_id, "status": updated["status"], "reassigned": False}

    if booking.get("assigned_driver_id") != driver_id:
        raise APIError("This request is not assigned to you.", 403, "FORBIDDEN")
    _assert_transition(status, STATUS_REQUESTED)

    rejected = list(set(booking.get("rejected_driver_ids", []) + [driver_id]))
    updated = store.bookings.update_one(
        {"_id": booking_id, "status": STATUS_ASSIGNED, "assigned_driver_id": driver_id},
        {
            "$set": {
                "assigned_driver_id": None,
                "rejected_driver_ids": rejected,
                "status": STATUS_REQUESTED,
                "updated_at": now,
            },
            "$push": {
                "status_history": _append_history_entry(
                    STATUS_REQUESTED, "Driver declined; waiting for a nearby driver."
                )
            },
        },
    )
    if not updated:
        raise APIError(
            "This ride request can no longer be declined.",
            409,
            "INVALID_STATE_TRANSITION",
        )
    return {"booking_id": booking_id, "status": updated["status"], "reassigned": False}


def driver_start_booking(booking_id: str, driver_id: str) -> Dict[str, Any]:
    store = get_store()
    booking = store.bookings.find_one({"_id": booking_id})
    if not booking:
        raise APIError("Booking not found.", 404, "BOOKING_NOT_FOUND")
    if booking.get("assigned_driver_id") != driver_id:
        raise APIError("This ride is not assigned to you.", 403, "FORBIDDEN")
    _assert_transition(booking["status"], STATUS_IN_PROGRESS)

    # CRITICAL STAGE 2B SAFETY GUARDS for two-stage remote rides
    if booking.get("trip_type") == "two_stage_leg_1" and booking.get("journey_id"):
        j = store.journeys.find_one({"_id": booking["journey_id"]})
        if j:
            s2 = store.bookings.find_one({"_id": j.get("stage_2_booking_id")})
            if not s2 or s2["status"] not in (STATUS_ACCEPTED, STATUS_IN_PROGRESS):
                raise APIError(
                    "Cannot start Leg 1 until the second-stage driver explicitly accepts (passenger safety guard).",
                    409,
                    "SECOND_STAGE_NOT_CONFIRMED",
                )
    if booking.get("trip_type") == "two_stage_leg_2" and booking.get("journey_id"):
        j = store.journeys.find_one({"_id": booking["journey_id"]})
        if j:
            s1 = store.bookings.find_one({"_id": j.get("stage_1_booking_id")})
            if not s1 or s1["status"] != STATUS_COMPLETED:
                raise APIError(
                    "Cannot start Leg 2 before Leg 1 completes at the intermediate point.",
                    409,
                    "FIRST_STAGE_NOT_COMPLETED",
                )

    now = utc_now_iso()
    updated = store.bookings.update_one(
        {"_id": booking_id, "status": STATUS_ACCEPTED, "assigned_driver_id": driver_id},
        {
            "$set": {"status": STATUS_IN_PROGRESS, "updated_at": now},
            "$push": {
                "status_history": _append_history_entry(
                    STATUS_IN_PROGRESS, "Trip started. Heading to destination."
                )
            },
        },
    )
    if not updated:
        raise APIError(
            "Cannot start ride because its status changed.",
            409,
            "INVALID_STATE_TRANSITION",
        )
    return _hydrate_booking(updated, "driver")


def driver_complete_booking(booking_id: str, driver_id: str) -> Dict[str, Any]:
    store = get_store()
    booking = store.bookings.find_one({"_id": booking_id})
    if not booking:
        raise APIError("Booking not found.", 404, "BOOKING_NOT_FOUND")
    if booking.get("assigned_driver_id") != driver_id:
        raise APIError("This ride is not assigned to you.", 403, "FORBIDDEN")
    _assert_transition(booking["status"], STATUS_COMPLETED)

    # CRITICAL STAGE 2B SAFETY GUARD: never drop passenger at intermediate hub without confirmed Stage 2 driver!
    if booking.get("trip_type") == "two_stage_leg_1" and booking.get("journey_id"):
        j = store.journeys.find_one({"_id": booking["journey_id"]})
        if j:
            s2 = store.bookings.find_one({"_id": j.get("stage_2_booking_id")})
            if not s2 or s2["status"] not in (STATUS_ACCEPTED, STATUS_IN_PROGRESS):
                raise APIError(
                    "SAFETY BLOCK: Cannot complete Leg 1 at the intermediate point because no second-stage driver is confirmed.",
                    409,
                    "SECOND_STAGE_NOT_CONFIRMED",
                )

    now = utc_now_iso()
    final_fare = booking["fare_estimated"]
    updated = store.bookings.update_one(
        {"_id": booking_id, "status": STATUS_IN_PROGRESS, "assigned_driver_id": driver_id},
        {
            "$set": {
                "status": STATUS_COMPLETED,
                "fare_final": final_fare,
                "completed_at": now,
                "updated_at": now,
            },
            "$push": {
                "status_history": _append_history_entry(
                    STATUS_COMPLETED, "Trip completed. Thank you for riding with NextRide AI."
                )
            },
        },
    )
    if not updated:
        raise APIError(
            "Ride was already completed or its status changed.",
            409,
            "INVALID_STATE_TRANSITION",
        )

    # Persist immutable summary into ride_history FIRST so unique index prevents double-crediting earnings
    try:
        store.ride_history.insert_one(
            {
                "_id": f"rh_{uuid.uuid4().hex[:12]}",
                "booking_id": booking_id,
                "booking_code": booking["booking_code"],
                "passenger_id": booking["passenger_id"],
                "driver_id": driver_id,
                "category": booking["category"],
                "trip_type": booking.get("trip_type", TRIP_TYPE_STANDARD),
                "journey_id": booking.get("journey_id"),
                "pickup_address": booking["pickup"]["address"],
                "destination_address": booking["destination"]["address"],
                "distance_km": booking["distance_km"],
                "duration_min": booking["duration_min"],
                "fare_final": final_fare,
                "currency": booking.get("currency", "INR"),
                "completed_at": now,
            }
        )
        # Update driver stats & earnings strictly once per inserted ride_history record
        store.drivers.update_one(
            {"_id": driver_id},
            {"$inc": {"total_trips": 1, "total_earnings": final_fare}},
        )
    except DuplicateRecordError:
        # Already recorded; never double-credit driver earnings
        pass

    return _hydrate_booking(updated, "driver")


def cancel_booking(booking_id: str, user_id: str, role: str, reason: Optional[str] = None) -> Dict[str, Any]:
    store = get_store()
    booking = store.bookings.find_one({"_id": booking_id})
    if not booking:
        raise APIError("Booking not found.", 404, "BOOKING_NOT_FOUND")
    if role == "passenger" and booking["passenger_id"] != user_id:
        raise APIError("You cannot cancel this booking.", 403, "FORBIDDEN")
    if role == "driver" and booking.get("assigned_driver_id") != user_id:
        raise APIError("You cannot cancel this booking.", 403, "FORBIDDEN")
    _assert_transition(booking["status"], STATUS_CANCELLED)

    now = utc_now_iso()
    clean_reason = (reason or f"Cancelled by {role}").strip()[:180]
    updated = store.bookings.update_one(
        {"_id": booking_id, "status": booking["status"]},
        {
            "$set": {
                "status": STATUS_CANCELLED,
                "cancelled_at": now,
                "cancel_reason": clean_reason,
                "updated_at": now,
            },
            "$push": {
                "status_history": _append_history_entry(STATUS_CANCELLED, clean_reason)
            },
        },
    )
    if not updated:
        raise APIError(
            "Ride status changed while attempting to cancel.",
            409,
            "INVALID_STATE_TRANSITION",
        )
    return _hydrate_booking(updated, role)
