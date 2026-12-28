"""Booking lifecycle service with strict state transitions and ride history recording."""

from datetime import datetime, timedelta, timezone
import random
import re
import string
import uuid
from typing import Any, Dict, List, Optional

from ..extensions import get_store
from ..models.constants import (
    ACTIVE_STATUSES,
    ALLOWED_TRANSITIONS,
    MAX_UPCOMING_SCHEDULED_RIDES,
    PARCEL_VEHICLE_CATEGORIES,
    RIDE_CATEGORIES,
    SCHEDULE_DISPATCH_WINDOW_MINUTES,
    SCHEDULE_MAX_HORIZON_DAYS,
    SCHEDULE_MIN_LEAD_MINUTES,
    SCHEDULE_TIMEZONE,
    STATUS_ACCEPTED,
    STATUS_ASSIGNED,
    STATUS_CANCELLED,
    STATUS_COMPLETED,
    STATUS_IN_PROGRESS,
    STATUS_REQUESTED,
    STATUS_SCHEDULED,
    TRIP_TYPE_STANDARD,
)
from ..models.schemas import sanitize_booking, utc_now_iso
from ..repositories.store import DuplicateRecordError
from ..utils.errors import APIError
from ..utils.validators import validate_location_obj, validate_phone
from .dispatch_service import (
    check_driver_eligibility,
    evaluate_driver_gps,
    get_busy_driver_ids,
    get_dispatch_radius_km,
)
from .fare_service import estimate_category_fare, haversine_km
from .location_service import get_route
from .notification_service import create_notification, notify_eligible_drivers_for_request
from .promotions_service import record_promotion_redemption, validate_and_calculate_promotion
from .service_area import validate_route_geometry_coverage, validate_trip_service_area


def _parse_and_validate_schedule(raw_scheduled_for: Any) -> str:
    if not raw_scheduled_for:
        raise APIError("Select a pickup date and time to schedule this ride.", 400, "INVALID_SCHEDULE_TIME")
    try:
        dt = datetime.fromisoformat(str(raw_scheduled_for).strip().replace("Z", "+00:00"))
    except ValueError:
        raise APIError("Invalid scheduled pickup date/time format.", 400, "INVALID_SCHEDULE_TIME")
    if dt.tzinfo is None:
        raise APIError("Scheduled pickup time must include timezone offset or UTC 'Z'.", 400, "INVALID_SCHEDULE_TIME")
    dt_utc = dt.astimezone(timezone.utc)
    now_utc = datetime.now(timezone.utc)
    min_dt = now_utc + timedelta(minutes=SCHEDULE_MIN_LEAD_MINUTES)
    max_dt = now_utc + timedelta(days=SCHEDULE_MAX_HORIZON_DAYS)
    if dt_utc < now_utc:
        raise APIError("Scheduled pickup time cannot be in the past.", 400, "SCHEDULE_IN_PAST")
    if dt_utc < min_dt:
        raise APIError(
            f"Schedule rides at least {SCHEDULE_MIN_LEAD_MINUTES} minutes in advance.",
            400,
            "SCHEDULE_TOO_SOON",
        )
    if dt_utc > max_dt:
        raise APIError(
            f"Rides can be scheduled up to {SCHEDULE_MAX_HORIZON_DAYS} days in advance.",
            400,
            "SCHEDULE_BEYOND_HORIZON",
        )
    return dt_utc.isoformat()


def _parse_rider_details(raw_details: Any) -> Dict[str, Any]:
    if not raw_details or not isinstance(raw_details, dict) or raw_details.get("is_self", True):
        return {"is_self": True}
    name = str(raw_details.get("name") or "").strip()
    if len(name) < 2 or len(name) > 80:
        raise APIError("Enter the rider's full name (at least 2 characters).", 400, "INVALID_RIDER_NAME")
    cc = str(raw_details.get("country_code") or "+91").strip()
    if not re.match(r"^\+\d{1,4}$", cc):
        raise APIError("Enter a valid country calling code (for example, +91).", 400, "INVALID_COUNTRY_CODE")
    phone = validate_phone(raw_details.get("phone"))
    return {
        "is_self": False,
        "name": name,
        "country_code": cc,
        "phone": phone,
        "verified": False,
    }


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
    if category in PARCEL_VEHICLE_CATEGORIES:
        raise APIError(
            "Parcel-only vehicles are available for parcel delivery, not passenger rides.",
            400,
            "PARCEL_VEHICLE_NOT_ALLOWED",
        )
    if category not in RIDE_CATEGORIES:
        allowed = ", ".join(RIDE_CATEGORIES.keys())
        raise APIError(
            f"Unsupported ride category. Choose one of: {allowed}.",
            400,
            "INVALID_CATEGORY",
        )

    scheduled_for_utc: Optional[str] = None
    is_scheduled = bool(data.get("scheduled_for"))
    if is_scheduled:
        if trip_type != TRIP_TYPE_STANDARD:
            raise APIError("Scheduling is currently supported for Direct Rides.", 400, "SCHEDULE_UNSUPPORTED_MODE")
        scheduled_for_utc = _parse_and_validate_schedule(data.get("scheduled_for"))
        upcoming_count = store.bookings.count(
            {"passenger_id": passenger_id, "status": STATUS_SCHEDULED}
        )
        if upcoming_count >= MAX_UPCOMING_SCHEDULED_RIDES:
            raise APIError(
                f"You can hold up to {MAX_UPCOMING_SCHEDULED_RIDES} upcoming scheduled rides.",
                409,
                "SCHEDULE_LIMIT_REACHED",
            )

    rider_details = _parse_rider_details(data.get("rider_details"))

    # Prevent multiple simultaneous active rides per passenger (unless scheduled or internal journey leg)
    if not allow_existing_active and not is_scheduled:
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
    validate_route_geometry_coverage(pickup, destination, route.get("coordinates"))

    cat_info = RIDE_CATEGORIES[category]
    adjusted_duration = max(route["duration_min"] * (26.0 / cat_info["avg_speed_kmh"]), 3.0)
    estimate = estimate_category_fare(category, route["distance_km"], adjusted_duration)

    original_fare = estimate["estimated_fare"]
    discount_amount = 0
    applied_promo = None
    raw_promo_code = data.get("promo_code")
    if raw_promo_code and str(raw_promo_code).strip():
        promo_eval = validate_and_calculate_promotion(
            str(raw_promo_code), passenger_id, category, original_fare
        )
        applied_promo = promo_eval["promotion"]
        discount_amount = promo_eval["discount_amount"]
    final_estimated_fare = max(0, round(original_fare - discount_amount))

    now = utc_now_iso()
    initial_status = STATUS_SCHEDULED if is_scheduled else STATUS_REQUESTED
    initial_note = (
        f"Ride scheduled for {scheduled_for_utc} (UTC / {SCHEDULE_TIMEZONE}). "
        f"Driver matching opens {SCHEDULE_DISPATCH_WINDOW_MINUTES} minutes before pickup."
        if is_scheduled
        else "Ride requested. Waiting for a nearby driver to accept."
    )
    booking_doc = {
        "_id": f"bk_{uuid.uuid4().hex[:12]}",
        "booking_code": _generate_booking_code(),
        "trip_type": trip_type,
        "journey_id": journey_id,
        "segment_role": segment_role,
        "passenger_id": passenger_id,
        "assigned_driver_id": None,
        "rejected_driver_ids": [],
        "status": initial_status,
        "category": category,
        "pickup": pickup,
        "destination": destination,
        "distance_km": route["distance_km"],
        "duration_min": estimate["duration_min"],
        "route_source": route["source"],
        "fare_estimated": final_estimated_fare,
        "original_fare": original_fare if applied_promo else None,
        "discount_amount": discount_amount,
        "promo_code": applied_promo["code"] if applied_promo else None,
        "fare_final": None,
        "currency": "INR",
        "assignment_mode": "real_gps_dispatch",
        "scheduled_for_utc": scheduled_for_utc,
        "scheduled_timezone": SCHEDULE_TIMEZONE if is_scheduled else None,
        "dispatch_window_minutes": SCHEDULE_DISPATCH_WINDOW_MINUTES if is_scheduled else None,
        "dispatch_triggered_at": None,
        "rider_details": rider_details,
        "status_history": [_append_history_entry(initial_status, initial_note)],
        "segments": [],  # Reserved for future metro / two-stage trips
        "created_at": now,
        "updated_at": now,
        "completed_at": None,
        "cancelled_at": None,
        "cancel_reason": None,
    }

    # Standard and Metro rides ALWAYS stay 'requested'/'scheduled' until an eligible real-GPS driver explicitly accepts.
    # Forced driver IDs are permitted ONLY for Two-Stage planner pairs that already verified online fresh GPS drivers.
    if forced_driver_id and not is_scheduled:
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

    if applied_promo:
        record_promotion_redemption(
            applied_promo["id"],
            applied_promo["code"],
            passenger_id,
            booking_doc["_id"],
            discount_amount,
        )

    rider_label = (
        f" (for {rider_details['name']})"
        if not rider_details.get("is_self", True)
        else ""
    )
    if trip_type == TRIP_TYPE_STANDARD:
        if is_scheduled:
            create_notification(
                passenger_id,
                "passenger",
                "ride_scheduled",
                f"Ride {booking_doc['booking_code']} scheduled",
                f"Scheduled{rider_label} for {scheduled_for_utc} (UTC / {SCHEDULE_TIMEZONE}). Matching starts {SCHEDULE_DISPATCH_WINDOW_MINUTES} min prior.",
                event_key=f"ride:{booking_doc['_id']}:scheduled",
                entity_type="ride",
                entity_id=booking_doc["_id"],
                link_path="/activity",
            )
        else:
            create_notification(
                passenger_id,
                "passenger",
                "ride_requested",
                f"Ride {booking_doc['booking_code']} requested",
                f"Looking for an eligible {cat_info['name']} driver near {pickup['address']}{rider_label}.",
                event_key=f"ride:{booking_doc['_id']}:requested",
                entity_type="ride",
                entity_id=booking_doc["_id"],
                link_path=f"/ride/active/{booking_doc['_id']}",
            )
            notify_eligible_drivers_for_request(
                category=category,
                pickup_lat=pickup["lat"],
                pickup_lng=pickup["lng"],
                notif_type="ride_request_nearby",
                title=f"New {cat_info['name']} ride request",
                body=f"{booking_doc['booking_code']}{rider_label}: {pickup['address']} to {destination['address']}.",
                entity_type="ride",
                entity_id=booking_doc["_id"],
                link_path="/driver",
            )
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
    from .scheduler_service import process_due_scheduled_rides

    process_due_scheduled_rides()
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
    from .scheduler_service import process_due_scheduled_rides

    process_due_scheduled_rides()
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
    # Prevent a driver serving an active parcel delivery from accepting a passenger ride
    existing_parcel = store.parcels.find_one(
        {
            "assigned_driver_id": driver_id,
            "status": {"$in": ["accepted", "picked_up", "in_transit"]},
        }
    )
    if existing_parcel:
        raise APIError(
            "Complete or cancel your active parcel delivery before accepting a passenger ride.",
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
    create_notification(
        updated["passenger_id"],
        "passenger",
        "driver_accepted",
        f"Driver accepted {updated['booking_code']}",
        f"{driver['name']} ({driver.get('vehicle_model', '')} · {driver.get('vehicle_plate', '')}) accepted your ride.",
        event_key=f"ride:{booking_id}:accepted",
        entity_type="ride",
        entity_id=booking_id,
        link_path=f"/ride/active/{booking_id}",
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
    create_notification(
        updated["passenger_id"],
        "passenger",
        "ride_started",
        f"Ride {updated['booking_code']} started",
        f"Heading toward {updated['destination']['address']}.",
        event_key=f"ride:{booking_id}:started",
        entity_type="ride",
        entity_id=booking_id,
        link_path=f"/ride/active/{booking_id}",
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

    create_notification(
        updated["passenger_id"],
        "passenger",
        "ride_completed",
        f"Ride {updated['booking_code']} completed",
        f"Arrived at {updated['destination']['address']}. Final fare estimate: INR {final_fare}.",
        event_key=f"ride:{booking_id}:completed",
        entity_type="ride",
        entity_id=booking_id,
        link_path="/activity",
    )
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
    create_notification(
        updated["passenger_id"],
        "passenger",
        "ride_cancelled",
        f"Ride {updated['booking_code']} cancelled",
        clean_reason,
        event_key=f"ride:{booking_id}:cancelled:passenger",
        entity_type="ride",
        entity_id=booking_id,
        link_path="/activity",
    )
    if updated.get("assigned_driver_id"):
        create_notification(
            updated["assigned_driver_id"],
            "driver",
            "ride_cancelled",
            f"Ride {updated['booking_code']} cancelled",
            clean_reason,
            event_key=f"ride:{booking_id}:cancelled:driver",
            entity_type="ride",
            entity_id=booking_id,
            link_path="/driver",
        )
    return _hydrate_booking(updated, role)


def request_early_dropoff(booking_id: str, passenger_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Create an authenticated early drop-off request for an in-progress ride.
    Preserves the original destination until the assigned driver explicitly accepts.
    """
    store = get_store()
    booking = store.bookings.find_one({"_id": booking_id})
    if not booking:
        raise APIError("Booking not found.", 404, "BOOKING_NOT_FOUND")
    if booking["passenger_id"] != passenger_id:
        raise APIError("You do not have access to this booking.", 403, "FORBIDDEN")
    if booking["status"] != STATUS_IN_PROGRESS:
        raise APIError(
            "Early drop-off can only be requested while a ride is in progress.",
            409,
            "INVALID_STATE_TRANSITION",
        )
    existing_req = booking.get("early_dropoff_request")
    if isinstance(existing_req, dict) and existing_req.get("status") == "pending":
        raise APIError(
            "An early drop-off request is already awaiting driver response.",
            409,
            "REQUEST_ALREADY_PENDING",
        )

    loc = validate_location_obj(data.get("location"), "Early drop-off location")
    validate_trip_service_area(booking["pickup"], loc)
    if haversine_km(booking["pickup"]["lat"], booking["pickup"]["lng"], loc["lat"], loc["lng"]) < 0.05:
        raise APIError(
            "Choose an early drop-off location away from your pickup point.",
            400,
            "SAME_LOCATION",
        )

    note = str(data.get("note") or "").strip()[:180]
    now = utc_now_iso()
    req_obj = {
        "status": "pending",
        "location": loc,
        "note": note,
        "requested_at": now,
        "resolved_at": None,
    }
    updated = store.bookings.update_one(
        {"_id": booking_id, "status": STATUS_IN_PROGRESS},
        {
            "$set": {"early_dropoff_request": req_obj, "updated_at": now},
            "$push": {
                "status_history": _append_history_entry(
                    STATUS_IN_PROGRESS,
                    f"Passenger requested early drop-off at {loc['address']} (pending driver response).",
                )
            },
        },
    )
    if not updated:
        raise APIError("Ride status changed; unable to send request.", 409, "INVALID_STATE_TRANSITION")

    if updated.get("assigned_driver_id"):
        create_notification(
            updated["assigned_driver_id"],
            "driver",
            "early_dropoff_requested",
            f"Early drop-off request ({updated['booking_code']})",
            f"Passenger asked to end the ride earlier at {loc['address']}.",
            event_key=f"ride:{booking_id}:early_dropoff_req:{now}",
            entity_type="ride",
            entity_id=booking_id,
            link_path="/driver",
        )
    return _hydrate_booking(updated, "passenger")


def respond_early_dropoff(booking_id: str, driver_id: str, decision: str) -> Dict[str, Any]:
    """Assigned driver explicitly accepts or declines an early drop-off request."""
    store = get_store()
    booking = store.bookings.find_one({"_id": booking_id})
    if not booking:
        raise APIError("Booking not found.", 404, "BOOKING_NOT_FOUND")
    if booking.get("assigned_driver_id") != driver_id:
        raise APIError("You are not assigned to this booking.", 403, "FORBIDDEN")
    if booking["status"] != STATUS_IN_PROGRESS:
        raise APIError("Early drop-off responses are allowed only during an active ride.", 409, "INVALID_STATE_TRANSITION")

    req_obj = booking.get("early_dropoff_request")
    if not isinstance(req_obj, dict) or req_obj.get("status") != "pending":
        raise APIError("No pending early drop-off request for this ride.", 409, "NO_PENDING_REQUEST")

    clean_decision = str(decision or "").strip().lower()
    if clean_decision not in ("accept", "decline"):
        raise APIError("Decision must be 'accept' or 'decline'.", 400, "INVALID_DECISION")

    now = utc_now_iso()
    new_req = dict(req_obj)
    new_req["status"] = "accepted" if clean_decision == "accept" else "declined"
    new_req["resolved_at"] = now

    set_fields: Dict[str, Any] = {"early_dropoff_request": new_req, "updated_at": now}
    if clean_decision == "accept":
        if not booking.get("original_destination"):
            set_fields["original_destination"] = booking["destination"]
        set_fields["destination"] = req_obj["location"]
        new_req["fare_recalculated"] = False
        hist_note = (
            f"Driver accepted early drop-off at {req_obj['location']['address']}. "
            "Original fare/distance estimates are retained and are not automatically recalculated."
        )
    else:
        hist_note = "Driver declined early drop-off; original destination remains unchanged."

    updated = store.bookings.update_one(
        {"_id": booking_id, "status": STATUS_IN_PROGRESS, "assigned_driver_id": driver_id},
        {
            "$set": set_fields,
            "$push": {"status_history": _append_history_entry(STATUS_IN_PROGRESS, hist_note)},
        },
    )
    if not updated:
        raise APIError("Ride status changed while responding.", 409, "INVALID_STATE_TRANSITION")

    create_notification(
        updated["passenger_id"],
        "passenger",
        f"early_dropoff_{new_req['status']}",
        f"Early drop-off {new_req['status']} ({updated['booking_code']})",
        hist_note,
        event_key=f"ride:{booking_id}:early_dropoff_res:{new_req['status']}:{req_obj.get('requested_at', now)}",
        entity_type="ride",
        entity_id=booking_id,
        link_path=f"/ride/active/{booking_id}",
    )
    return _hydrate_booking(updated, "driver")
