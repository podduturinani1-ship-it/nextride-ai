"""Multimodal Metro-Assisted Journey lifecycle service & strict 12-state machine."""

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
from ..utils.validators import validate_coordinates, validate_location_obj
from .fare_service import haversine_km
from .journey_planner_service import plan_multimodal_journey
from .ride_service import cancel_booking, create_booking

# Strict 12-state Journey State Machine
J_PLANNED = "planned"
J_AWAITING_FM = "awaiting_first_mile_driver"
J_FM_ASSIGNED = "first_mile_assigned"
J_FM_IN_PROGRESS = "first_mile_in_progress"
J_AWAITING_METRO = "awaiting_metro_journey"
J_METRO_IN_PROGRESS = "metro_in_progress"
J_APPROACHING = "approaching_destination_station"
J_AWAITING_LM = "awaiting_last_mile_driver"
J_LM_ASSIGNED = "last_mile_assigned"
J_LM_IN_PROGRESS = "last_mile_in_progress"
J_COMPLETED = "completed"
J_CANCELLED = "cancelled"

ACTIVE_JOURNEY_STATES = {
    J_PLANNED,
    J_AWAITING_FM,
    J_FM_ASSIGNED,
    J_FM_IN_PROGRESS,
    J_AWAITING_METRO,
    J_METRO_IN_PROGRESS,
    J_APPROACHING,
    J_AWAITING_LM,
    J_LM_ASSIGNED,
    J_LM_IN_PROGRESS,
}

ALLOWED_JOURNEY_TRANSITIONS = {
    J_PLANNED: {J_AWAITING_FM, J_FM_ASSIGNED, J_CANCELLED},
    J_AWAITING_FM: {J_FM_ASSIGNED, J_CANCELLED},
    J_FM_ASSIGNED: {J_FM_IN_PROGRESS, J_AWAITING_FM, J_CANCELLED},
    J_FM_IN_PROGRESS: {J_AWAITING_METRO, J_CANCELLED},
    J_AWAITING_METRO: {J_METRO_IN_PROGRESS, J_CANCELLED},
    J_METRO_IN_PROGRESS: {J_APPROACHING, J_AWAITING_LM, J_LM_ASSIGNED, J_CANCELLED},
    J_APPROACHING: {J_AWAITING_LM, J_LM_ASSIGNED, J_CANCELLED},
    J_AWAITING_LM: {J_LM_ASSIGNED, J_CANCELLED},
    J_LM_ASSIGNED: {J_LM_IN_PROGRESS, J_AWAITING_LM, J_CANCELLED},
    J_LM_IN_PROGRESS: {J_COMPLETED},
    J_COMPLETED: set(),
    J_CANCELLED: set(),
}

APPROACHING_RADIUS_KM = 1.8
METRO_SPEED_KMH = 34.0


def _journey_code() -> str:
    return "MJ-" + "".join(random.choices(string.ascii_uppercase + string.digits, k=6))


def _history(status: str, note: str) -> Dict[str, Any]:
    return {"status": status, "timestamp": utc_now_iso(), "note": note}


def _hydrate_booking_by_id(booking_id: Optional[str]) -> Optional[Dict[str, Any]]:
    if not booking_id:
        return None
    store = get_store()
    b = store.bookings.find_one({"_id": booking_id})
    if not b:
        return None
    driver_doc = (
        store.drivers.find_one({"_id": b["assigned_driver_id"]})
        if b.get("assigned_driver_id")
        else None
    )
    return sanitize_booking(b, "passenger", driver_doc=driver_doc)


def _sync_journey_from_bookings(journey: Dict[str, Any]) -> Dict[str, Any]:
    """Derive and persist any state advancement from underlying first/last-mile bookings."""
    store = get_store()
    status = journey["status"]
    if status in (J_COMPLETED, J_CANCELLED):
        return journey

    fm_id = journey.get("first_mile_booking_id")
    lm_id = journey.get("last_mile_booking_id")
    new_status = status
    note = None

    if status in (J_AWAITING_FM, J_FM_ASSIGNED, J_FM_IN_PROGRESS) and fm_id:
        fm = store.bookings.find_one({"_id": fm_id})
        if fm:
            if fm["status"] == STATUS_REQUESTED and status != J_AWAITING_FM:
                new_status = J_AWAITING_FM
                note = "First-mile driver unassigned; waiting for another driver."
            elif fm["status"] in (STATUS_ASSIGNED, STATUS_ACCEPTED) and status != J_FM_ASSIGNED:
                new_status = J_FM_ASSIGNED
                note = "First-mile driver assigned."
            elif fm["status"] == STATUS_IN_PROGRESS and status != J_FM_IN_PROGRESS:
                new_status = J_FM_IN_PROGRESS
                note = "First-mile ride in progress to origin metro station."
            elif fm["status"] == STATUS_COMPLETED:
                new_status = J_AWAITING_METRO
                note = f"Arrived at {journey['plan']['origin_station']['name']} Metro Station. Ready to board."
            elif fm["status"] == STATUS_CANCELLED:
                new_status = J_CANCELLED
                note = "Journey cancelled because first-mile ride was cancelled."

    elif status in (J_AWAITING_LM, J_LM_ASSIGNED, J_LM_IN_PROGRESS) and lm_id:
        lm = store.bookings.find_one({"_id": lm_id})
        if lm:
            if lm["status"] == STATUS_REQUESTED and status != J_AWAITING_LM:
                new_status = J_AWAITING_LM
                note = "Waiting for an available last-mile driver near destination station."
            elif lm["status"] in (STATUS_ASSIGNED, STATUS_ACCEPTED) and status != J_LM_ASSIGNED:
                new_status = J_LM_ASSIGNED
                note = "Last-mile driver assigned for pickup at destination station."
            elif lm["status"] == STATUS_IN_PROGRESS and status != J_LM_IN_PROGRESS:
                new_status = J_LM_IN_PROGRESS
                note = "Last-mile ride in progress to final destination."
            elif lm["status"] == STATUS_COMPLETED:
                new_status = J_COMPLETED
                note = "Complete Metro + Ride journey finished!"

    if new_status != status:
        now = utc_now_iso()
        update_set: Dict[str, Any] = {"status": new_status, "updated_at": now}
        if new_status == J_COMPLETED:
            update_set["completed_at"] = now
        elif new_status == J_CANCELLED:
            update_set["cancelled_at"] = now
        updated = store.journeys.update_one(
            {"_id": journey["_id"], "status": status},
            {
                "$set": update_set,
                "$push": {"status_history": _history(new_status, note or f"Moved to {new_status}.")},
            },
        )
        if updated:
            return updated
    return journey


def _serialize_journey(journey: Dict[str, Any]) -> Dict[str, Any]:
    synced = _sync_journey_from_bookings(journey)
    return {
        "id": synced["_id"],
        "journey_code": synced["journey_code"],
        "trip_type": "metro_assisted",
        "status": synced["status"],
        "road_category": synced["road_category"],
        "pickup": synced["pickup"],
        "destination": synced["destination"],
        "plan": synced["plan"],
        "direct_comparison": synced.get("direct_comparison"),
        "first_mile_booking": _hydrate_booking_by_id(synced.get("first_mile_booking_id")),
        "last_mile_booking": _hydrate_booking_by_id(synced.get("last_mile_booking_id")),
        "metro_tracking": synced.get("metro_tracking"),
        "status_history": synced.get("status_history", []),
        "created_at": synced.get("created_at"),
        "updated_at": synced.get("updated_at"),
        "completed_at": synced.get("completed_at"),
        "cancelled_at": synced.get("cancelled_at"),
    }


def _assert_journey_transition(current: str, target: str) -> None:
    if target not in ALLOWED_JOURNEY_TRANSITIONS.get(current, set()):
        raise APIError(
            f"Cannot transition journey from '{current}' to '{target}'.",
            409,
            "INVALID_JOURNEY_TRANSITION",
        )


def create_metro_journey(passenger_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    store = get_store()
    pickup = validate_location_obj(data.get("pickup"), "Pickup location")
    destination = validate_location_obj(data.get("destination"), "Destination")
    category = str(data.get("road_category") or "economy").strip().lower()

    active_journey = store.journeys.find_one(
        {"passenger_id": passenger_id, "status": {"$in": list(ACTIVE_JOURNEY_STATES)}}
    )
    if active_journey:
        raise APIError(
            "You already have an active multimodal journey. Complete or cancel it first.",
            409,
            "ACTIVE_JOURNEY_EXISTS",
        )

    existing_ride = store.bookings.find_one(
        {"passenger_id": passenger_id, "status": {"$in": list(ACTIVE_STATUSES)}}
    )
    if existing_ride:
        raise APIError(
            "You already have an active direct ride. Complete or cancel it before starting a Metro + Ride journey.",
            409,
            "ACTIVE_RIDE_EXISTS",
        )

    planned = plan_multimodal_journey(pickup, destination, road_category=category)
    if not planned["metro_available"] or not planned["metro_plan"]:
        raise APIError(
            planned.get("unavailable_reason") or "Metro-assisted route unavailable for these locations.",
            400,
            "METRO_UNAVAILABLE",
        )

    plan = planned["metro_plan"]
    now = utc_now_iso()
    journey_id = f"jrn_{uuid.uuid4().hex[:12]}"

    # Create first-mile booking via existing Stage 1 ride_service
    fm_booking = create_booking(
        passenger_id,
        {
            "pickup": plan["first_mile"]["pickup"],
            "destination": plan["first_mile"]["destination"],
            "category": category,
        },
        trip_type="metro_first_mile",
        journey_id=journey_id,
        segment_role="first_mile",
        allow_existing_active=False,
    )

    initial_status = (
        J_FM_ASSIGNED if fm_booking["status"] in (STATUS_ASSIGNED, STATUS_ACCEPTED) else J_AWAITING_FM
    )

    doc = {
        "_id": journey_id,
        "journey_code": _journey_code(),
        "passenger_id": passenger_id,
        "status": initial_status,
        "road_category": category,
        "pickup": pickup,
        "destination": destination,
        "plan": plan,
        "direct_comparison": planned["comparison"],
        "first_mile_booking_id": fm_booking["id"],
        "last_mile_booking_id": None,
        "metro_tracking": {
            "sharing_enabled": False,
            "last_location": None,
            "distance_to_dest_station_km": plan["metro"]["distance_km"],
            "eta_to_dest_station_min": plan["metro"]["travel_time_min"],
            "manual_arrival_confirmed": False,
            "note": "No live train tracking available. Use optional browser GPS or manual confirmation.",
        },
        "status_history": [
            _history(J_PLANNED, f"Metro + Ride planned via {plan['origin_station']['name']} → {plan['destination_station']['name']}."),
            _history(
                initial_status,
                "First-mile driver assigned (simulated matching)."
                if initial_status == J_FM_ASSIGNED
                else "Waiting for a first-mile driver to come online.",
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
                doc["journey_code"] = _journey_code()
    except Exception:
        # Roll back orphaned first-mile booking so DB stays strictly consistent
        store.bookings.delete_one({"_id": fm_booking["id"]})
        raise
    return _serialize_journey(doc)


def get_passenger_journeys(passenger_id: str) -> Dict[str, Any]:
    store = get_store()
    docs = store.journeys.find_many(
        {"passenger_id": passenger_id}, sort_key="created_at", descending=True, limit=30
    )
    # Exclude Stage 2B two-stage remote journeys from Metro + Ride list
    metro_docs = [d for d in docs if d.get("journey_type", "metro_assisted") == "metro_assisted"]
    serialized = [_serialize_journey(d) for d in metro_docs]
    active = next((j for j in serialized if j["status"] in ACTIVE_JOURNEY_STATES), None)
    return {"journeys": serialized, "active_journey": active}


def get_journey_by_id(journey_id: str, passenger_id: str) -> Dict[str, Any]:
    store = get_store()
    doc = store.journeys.find_one({"_id": journey_id})
    if not doc:
        raise APIError("Journey not found.", 404, "JOURNEY_NOT_FOUND")
    if doc["passenger_id"] != passenger_id:
        raise APIError("You do not have access to this journey.", 403, "FORBIDDEN")
    return _serialize_journey(doc)


def start_metro_leg(journey_id: str, passenger_id: str) -> Dict[str, Any]:
    store = get_store()
    doc = store.journeys.find_one({"_id": journey_id})
    if not doc:
        raise APIError("Journey not found.", 404, "JOURNEY_NOT_FOUND")
    if doc["passenger_id"] != passenger_id:
        raise APIError("Forbidden.", 403, "FORBIDDEN")
    doc = _sync_journey_from_bookings(doc)
    _assert_journey_transition(doc["status"], J_METRO_IN_PROGRESS)

    now = utc_now_iso()
    updated = store.journeys.update_one(
        {"_id": journey_id, "status": J_AWAITING_METRO},
        {
            "$set": {"status": J_METRO_IN_PROGRESS, "updated_at": now},
            "$push": {
                "status_history": _history(
                    J_METRO_IN_PROGRESS,
                    f"Boarded metro at {doc['plan']['origin_station']['name']}.",
                )
            },
        },
    )
    if not updated:
        raise APIError("Journey state changed; please refresh.", 409, "INVALID_JOURNEY_TRANSITION")
    return _serialize_journey(updated)


def update_metro_location(journey_id: str, passenger_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    """Update passenger's optional browser GPS position during the metro leg."""
    store = get_store()
    doc = store.journeys.find_one({"_id": journey_id})
    if not doc:
        raise APIError("Journey not found.", 404, "JOURNEY_NOT_FOUND")
    if doc["passenger_id"] != passenger_id:
        raise APIError("Forbidden.", 403, "FORBIDDEN")
    doc = _sync_journey_from_bookings(doc)
    if doc["status"] not in (J_METRO_IN_PROGRESS, J_APPROACHING):
        raise APIError(
            "Location monitoring is active only during the metro leg.",
            409,
            "INVALID_JOURNEY_STATE",
        )

    lat, lng = validate_coordinates(data.get("lat"), data.get("lng"), "Passenger GPS")
    dest_st = doc["plan"]["destination_station"]
    dist_km = round(haversine_km(lat, lng, dest_st["lat"], dest_st["lng"]), 2)
    eta_min = max(1, round((dist_km / METRO_SPEED_KMH) * 60.0))

    now = utc_now_iso()
    tracking = {
        "sharing_enabled": True,
        "last_location": {"lat": lat, "lng": lng, "updated_at": now},
        "distance_to_dest_station_km": dist_km,
        "eta_to_dest_station_min": eta_min,
        "manual_arrival_confirmed": False,
        "note": (
            "Browser GPS active while this page stays open. "
            "Signal may drop in underground/elevated sections or background tabs."
        ),
    }

    next_status = doc["status"]
    push_entry = None
    if doc["status"] == J_METRO_IN_PROGRESS and dist_km <= APPROACHING_RADIUS_KM:
        next_status = J_APPROACHING
        push_entry = _history(
            J_APPROACHING,
            f"Approaching {dest_st['name']} (~{dist_km} km away, est. {eta_min} min). Ready to coordinate last-mile pickup.",
        )

    update_doc: Dict[str, Any] = {
        "$set": {
            "status": next_status,
            "metro_tracking": tracking,
            "updated_at": now,
        }
    }
    if push_entry:
        update_doc["$push"] = {"status_history": push_entry}

    updated = store.journeys.update_one({"_id": journey_id}, update_doc)
    return _serialize_journey(updated)


def confirm_station_arrival(journey_id: str, passenger_id: str) -> Dict[str, Any]:
    """Manual fallback when browser GPS is denied, paused, or blocked in tunnels."""
    store = get_store()
    doc = store.journeys.find_one({"_id": journey_id})
    if not doc:
        raise APIError("Journey not found.", 404, "JOURNEY_NOT_FOUND")
    if doc["passenger_id"] != passenger_id:
        raise APIError("Forbidden.", 403, "FORBIDDEN")
    doc = _sync_journey_from_bookings(doc)
    if doc["status"] not in (J_METRO_IN_PROGRESS, J_APPROACHING):
        raise APIError(
            "You can confirm destination station arrival while on the metro leg.",
            409,
            "INVALID_JOURNEY_STATE",
        )

    dest_st = doc["plan"]["destination_station"]
    now = utc_now_iso()
    tracking = dict(doc.get("metro_tracking") or {})
    tracking.update(
        {
            "distance_to_dest_station_km": 0.0,
            "eta_to_dest_station_min": 0,
            "manual_arrival_confirmed": True,
            "note": f"Manual arrival confirmed at {dest_st['name']}.",
        }
    )

    updated = store.journeys.update_one(
        {"_id": journey_id},
        {
            "$set": {
                "status": J_APPROACHING,
                "metro_tracking": tracking,
                "updated_at": now,
            },
            "$push": {
                "status_history": _history(
                    J_APPROACHING,
                    f"Passenger manually confirmed arrival at {dest_st['name']} Metro Station.",
                )
            },
        },
    )
    return _serialize_journey(updated)


def request_last_mile_driver(journey_id: str, passenger_id: str) -> Dict[str, Any]:
    """
    Create (or retry) a real last-mile booking near the destination metro station
    using existing driver dispatch. Never claims a driver is confirmed until accepted.
    """
    store = get_store()
    doc = store.journeys.find_one({"_id": journey_id})
    if not doc:
        raise APIError("Journey not found.", 404, "JOURNEY_NOT_FOUND")
    if doc["passenger_id"] != passenger_id:
        raise APIError("Forbidden.", 403, "FORBIDDEN")
    doc = _sync_journey_from_bookings(doc)

    # If a driver was already auto-assigned while the passenger was clicking Retry, return idempotently.
    if doc["status"] in (J_LM_ASSIGNED, J_LM_IN_PROGRESS) and doc.get("last_mile_booking_id"):
        return _serialize_journey(doc)

    # Allow retrying allocation cleanly if already awaiting last-mile driver with no active driver
    if doc["status"] == J_AWAITING_LM and doc.get("last_mile_booking_id"):
        lm = store.bookings.find_one({"_id": doc["last_mile_booking_id"]})
        if lm and lm["status"] == STATUS_REQUESTED:
            from .dispatch_service import find_candidate_driver
            candidate = find_candidate_driver(
                lm["category"],
                lm["pickup"]["lat"],
                lm["pickup"]["lng"],
                excluded_driver_ids=lm.get("rejected_driver_ids", []),
            )
            if candidate:
                now = utc_now_iso()
                store.bookings.update_one(
                    {"_id": lm["_id"], "status": STATUS_REQUESTED},
                    {
                        "$set": {
                            "assigned_driver_id": candidate["_id"],
                            "status": STATUS_ASSIGNED,
                            "updated_at": now,
                        },
                        "$push": {
                            "status_history": _history(
                                STATUS_ASSIGNED,
                                "Assigned to available last-mile driver near destination station.",
                            )
                        },
                    },
                )
                return _serialize_journey(store.journeys.find_one({"_id": journey_id}))
            return _serialize_journey(doc)

    if doc["status"] not in (J_METRO_IN_PROGRESS, J_APPROACHING):
        raise APIError(
            "Last-mile ride can be requested once you are on or approaching the destination station.",
            409,
            "INVALID_JOURNEY_STATE",
        )
    if doc.get("last_mile_booking_id"):
        raise APIError("Last-mile ride has already been requested.", 409, "LAST_MILE_EXISTS")

    plan = doc["plan"]
    lm_booking = create_booking(
        passenger_id,
        {
            "pickup": plan["last_mile"]["pickup"],
            "destination": plan["last_mile"]["destination"],
            "category": doc["road_category"],
        },
        trip_type="metro_last_mile",
        journey_id=journey_id,
        segment_role="last_mile",
        allow_existing_active=True,
    )

    next_status = (
        J_LM_ASSIGNED if lm_booking["status"] in (STATUS_ASSIGNED, STATUS_ACCEPTED) else J_AWAITING_LM
    )
    now = utc_now_iso()
    updated = store.journeys.update_one(
        {"_id": journey_id},
        {
            "$set": {
                "status": next_status,
                "last_mile_booking_id": lm_booking["id"],
                "updated_at": now,
            },
            "$push": {
                "status_history": _history(
                    next_status,
                    f"Last-mile driver assigned near {plan['destination_station']['name']} (awaiting acceptance)."
                    if next_status == J_LM_ASSIGNED
                    else f"No {doc['road_category']} driver available near {plan['destination_station']['name']} right now. You can retry or book when exiting the station.",
                )
            },
        },
    )
    return _serialize_journey(updated)


def cancel_metro_journey(journey_id: str, passenger_id: str, reason: Optional[str] = None) -> Dict[str, Any]:
    store = get_store()
    doc = store.journeys.find_one({"_id": journey_id})
    if not doc:
        raise APIError("Journey not found.", 404, "JOURNEY_NOT_FOUND")
    if doc["passenger_id"] != passenger_id:
        raise APIError("Forbidden.", 403, "FORBIDDEN")
    doc = _sync_journey_from_bookings(doc)
    _assert_journey_transition(doc["status"], J_CANCELLED)

    # Cancel any still-cancellable linked booking cleanly
    for key in ("first_mile_booking_id", "last_mile_booking_id"):
        bid = doc.get(key)
        if not bid:
            continue
        b = store.bookings.find_one({"_id": bid})
        if b and b["status"] in (STATUS_REQUESTED, STATUS_ASSIGNED, STATUS_ACCEPTED):
            cancel_booking(bid, passenger_id, "passenger", reason="Parent Metro + Ride journey cancelled")

    now = utc_now_iso()
    clean_reason = (reason or "Cancelled by passenger").strip()[:180]
    updated = store.journeys.update_one(
        {"_id": journey_id},
        {
            "$set": {"status": J_CANCELLED, "cancelled_at": now, "updated_at": now},
            "$push": {"status_history": _history(J_CANCELLED, clean_reason)},
        },
    )
    return _serialize_journey(updated)
