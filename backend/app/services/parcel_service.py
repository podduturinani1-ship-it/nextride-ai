"""Parcel delivery service with real 10 km GPS dispatch, atomic lifecycle, and hashed recipient OTP."""

from datetime import datetime, timedelta, timezone
import random
import secrets
import string
import uuid
from typing import Any, Dict, List, Optional

from werkzeug.security import check_password_hash, generate_password_hash

from ..extensions import get_store
from ..models.schemas import sanitize_driver_for_passenger, sanitize_passenger_for_driver, utc_now_iso
from ..repositories.store import DuplicateRecordError
from ..utils.errors import APIError
from ..utils.validators import validate_location_obj, validate_phone
from .dispatch_service import (
    check_driver_eligibility,
    evaluate_driver_gps,
    get_busy_driver_ids,
    get_dispatch_radius_km,
)
from .fare_service import haversine_km
from .location_service import get_route
from .notification_service import create_notification, notify_eligible_drivers_for_request
from .service_area import validate_route_geometry_coverage, validate_trip_service_area

PARCEL_REQUESTED = "requested"
PARCEL_ACCEPTED = "accepted"
PARCEL_PICKED_UP = "picked_up"
PARCEL_IN_TRANSIT = "in_transit"
PARCEL_DELIVERED = "delivered"
PARCEL_CANCELLED = "cancelled"

ACTIVE_PARCEL_STATUSES = {PARCEL_REQUESTED, PARCEL_ACCEPTED, PARCEL_PICKED_UP, PARCEL_IN_TRANSIT}
DRIVER_ACTIVE_PARCEL_STATUSES = {PARCEL_ACCEPTED, PARCEL_PICKED_UP, PARCEL_IN_TRANSIT}
CANCELLABLE_PARCEL_STATUSES = {PARCEL_REQUESTED, PARCEL_ACCEPTED}

PARCEL_CATEGORIES = {
    "documents": "Documents & envelopes",
    "electronics": "Small electronics (sealed)",
    "food_sealed": "Sealed food / groceries",
    "clothing": "Clothing & accessories",
    "small_box": "Standard box / gift",
    "other_permitted": "Other ordinary permitted item",
}

PARCEL_SIZE_SPECS = {
    "small": {
        "id": "small",
        "label": "Small",
        "max_weight_kg": 2,
        "max_dimensions": "30 × 20 × 15 cm",
        "base_fare": 35.0,
        "per_km_rate": 9.0,
        "min_fare": 45.0,
        "eligible_vehicles": [
            "parcel_bike",
            "parcel_scooter",
            "parcel_auto",
            "bike",
            "scooter",
            "auto",
            "auto_priority",
            "economy",
            "economy_non_ac",
            "sedan",
            "premium",
            "xl",
            "suv",
        ],
    },
    "medium": {
        "id": "medium",
        "label": "Medium",
        "max_weight_kg": 7,
        "max_dimensions": "45 × 35 × 25 cm",
        "base_fare": 55.0,
        "per_km_rate": 12.0,
        "min_fare": 75.0,
        "eligible_vehicles": [
            "parcel_auto",
            "auto",
            "auto_priority",
            "economy",
            "economy_non_ac",
            "sedan",
            "premium",
            "xl",
            "suv",
        ],
    },
    "large": {
        "id": "large",
        "label": "Large",
        "max_weight_kg": 15,
        "max_dimensions": "60 × 45 × 40 cm",
        "base_fare": 85.0,
        "per_km_rate": 16.0,
        "min_fare": 120.0,
        "eligible_vehicles": [
            "economy",
            "economy_non_ac",
            "sedan",
            "premium",
            "xl",
            "suv",
        ],
    },
}

MAX_OTP_ATTEMPTS = 5
OTP_LOCK_SECONDS = 900  # 15-minute cooldown after 5 wrong OTP attempts


def _generate_parcel_code() -> str:
    return "PX-" + "".join(random.choices(string.ascii_uppercase + string.digits, k=6))


def _generate_otp() -> str:
    return f"{secrets.randbelow(900000) + 100000:06d}"


def _history(status: str, note: str) -> Dict[str, Any]:
    return {"status": status, "timestamp": utc_now_iso(), "note": note}


def estimate_parcel_fare(pickup: Dict[str, Any], destination: Dict[str, Any], size: str) -> Dict[str, Any]:
    size_key = str(size or "").strip().lower()
    if size_key not in PARCEL_SIZE_SPECS:
        raise APIError(
            "Invalid parcel size. Choose small (≤2 kg), medium (≤7 kg), or large (≤15 kg).",
            400,
            "INVALID_PARCEL_SIZE",
        )
    p = validate_location_obj(pickup, "Pickup address")
    d = validate_location_obj(destination, "Delivery address")
    validate_trip_service_area(p, d)

    if haversine_km(p["lat"], p["lng"], d["lat"], d["lng"]) < 0.05:
        raise APIError(
            "Pickup and delivery addresses are too close. Please choose distinct locations.",
            400,
            "SAME_LOCATION",
        )

    route = get_route(p["lat"], p["lng"], d["lat"], d["lng"])
    validate_route_geometry_coverage(p, d, route.get("coordinates"))
    spec = PARCEL_SIZE_SPECS[size_key]
    fare = round(max(spec["min_fare"], spec["base_fare"] + max(0.5, route["distance_km"]) * spec["per_km_rate"]))

    # Honest count of eligible real GPS drivers within 10 km across allowed vehicle types
    store = get_store()
    busy_ids = get_busy_driver_ids(store)
    online_drivers = store.drivers.find_many({"is_online": True}, limit=300)
    eligible_count = 0
    for drv in online_drivers:
        if drv.get("vehicle_type") not in spec["eligible_vehicles"]:
            continue
        ok, _, _ = check_driver_eligibility(
            drv,
            p["lat"],
            p["lng"],
            category=drv["vehicle_type"],
            busy_driver_ids=busy_ids,
        )
        if ok:
            eligible_count += 1

    return {
        "route": route,
        "size": spec,
        "estimated_fare": fare,
        "currency": "INR",
        "eligible_drivers_nearby": eligible_count,
        "fare_is_estimate": True,
        "restrictions": "Ordinary permitted items only. No hazardous, flammable, illegal, cash, or fragile uninsured valuables.",
    }


def sanitize_parcel(
    doc: Dict[str, Any],
    viewer_role: str,
    *,
    passenger_doc: Optional[Dict[str, Any]] = None,
    driver_doc: Optional[Dict[str, Any]] = None,
    pickup_distance_km: Optional[float] = None,
) -> Dict[str, Any]:
    """Role-aware parcel serializer. NEVER exposes OTP hash to anyone or OTP to drivers."""
    reveal_contact = doc.get("status") in (PARCEL_ACCEPTED, PARCEL_PICKED_UP, PARCEL_IN_TRANSIT)
    share_location = doc.get("status") in (PARCEL_ACCEPTED, PARCEL_PICKED_UP, PARCEL_IN_TRANSIT)

    payload: Dict[str, Any] = {
        "id": doc["_id"],
        "parcel_code": doc["parcel_code"],
        "status": doc["status"],
        "pickup": doc["pickup"],
        "destination": doc["destination"],
        "sender_name": doc["sender_name"],
        "sender_phone": doc["sender_phone"] if viewer_role == "passenger" or reveal_contact else None,
        "recipient_name": doc["recipient_name"],
        "recipient_phone": doc["recipient_phone"] if viewer_role == "passenger" or reveal_contact else None,
        "category": doc["category"],
        "size": doc["size"],
        "size_label": PARCEL_SIZE_SPECS.get(doc["size"], {}).get("label", doc["size"]),
        "max_weight_kg": PARCEL_SIZE_SPECS.get(doc["size"], {}).get("max_weight_kg"),
        "max_dimensions": PARCEL_SIZE_SPECS.get(doc["size"], {}).get("max_dimensions"),
        "instructions": doc.get("instructions") or "",
        "distance_km": doc["distance_km"],
        "duration_min": doc["duration_min"],
        "route_source": doc.get("route_source", "estimated"),
        "fare_estimated": doc["fare_estimated"],
        "fare_final": doc.get("fare_final"),
        "currency": doc.get("currency", "INR"),
        "otp_verified": bool(doc.get("otp_verified", False)),
        "otp_attempts_remaining": max(0, MAX_OTP_ATTEMPTS - int(doc.get("otp_attempts", 0))),
        "status_history": doc.get("status_history", []),
        "created_at": doc.get("created_at"),
        "updated_at": doc.get("updated_at"),
        "picked_up_at": doc.get("picked_up_at"),
        "delivered_at": doc.get("delivered_at"),
        "cancelled_at": doc.get("cancelled_at"),
        "cancel_reason": doc.get("cancel_reason"),
    }
    if pickup_distance_km is not None:
        payload["pickup_distance_km"] = pickup_distance_km

    if viewer_role == "passenger":
        payload["driver"] = sanitize_driver_for_passenger(
            driver_doc, reveal_contact=reveal_contact, share_location=share_location
        )
    else:
        payload["passenger"] = sanitize_passenger_for_driver(
            passenger_doc, reveal_contact=reveal_contact
        )
    return payload


def _hydrate_parcel(doc: Dict[str, Any], viewer_role: str, pickup_distance_km: Optional[float] = None) -> Dict[str, Any]:
    store = get_store()
    passenger_doc = (
        store.users.find_one({"_id": doc["passenger_id"]}) if viewer_role == "driver" else None
    )
    driver_doc = (
        store.drivers.find_one({"_id": doc["assigned_driver_id"]})
        if viewer_role == "passenger" and doc.get("assigned_driver_id")
        else None
    )
    return sanitize_parcel(
        doc,
        viewer_role,
        passenger_doc=passenger_doc,
        driver_doc=driver_doc,
        pickup_distance_km=pickup_distance_km,
    )


def create_parcel(passenger_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    store = get_store()
    pickup = validate_location_obj(data.get("pickup"), "Pickup address")
    destination = validate_location_obj(data.get("destination"), "Delivery address")
    validate_trip_service_area(pickup, destination)

    if haversine_km(pickup["lat"], pickup["lng"], destination["lat"], destination["lng"]) < 0.05:
        raise APIError(
            "Pickup and delivery addresses are too close. Please choose distinct locations.",
            400,
            "SAME_LOCATION",
        )

    sender_name = str(data.get("sender_name") or "").strip()
    recipient_name = str(data.get("recipient_name") or "").strip()
    if len(sender_name) < 2:
        raise APIError("Sender name is required.", 400, "INVALID_SENDER_NAME")
    if len(recipient_name) < 2:
        raise APIError("Recipient name is required.", 400, "INVALID_RECIPIENT_NAME")

    sender_phone = validate_phone(data.get("sender_phone"))
    recipient_phone = validate_phone(data.get("recipient_phone"))

    category = str(data.get("category") or "").strip().lower()
    if category not in PARCEL_CATEGORIES:
        raise APIError("Invalid parcel category.", 400, "INVALID_PARCEL_CATEGORY")

    size = str(data.get("size") or "").strip().lower()
    if size not in PARCEL_SIZE_SPECS:
        raise APIError(
            "Invalid parcel size. Choose small (≤2 kg), medium (≤7 kg), or large (≤15 kg).",
            400,
            "INVALID_PARCEL_SIZE",
        )

    instructions = str(data.get("instructions") or "").strip()[:300]
    route = get_route(pickup["lat"], pickup["lng"], destination["lat"], destination["lng"])
    validate_route_geometry_coverage(pickup, destination, route.get("coordinates"))
    spec = PARCEL_SIZE_SPECS[size]
    fare_est = round(
        max(spec["min_fare"], spec["base_fare"] + max(0.5, route["distance_km"]) * spec["per_km_rate"])
    )

    plain_otp = _generate_otp()
    otp_hash = generate_password_hash(plain_otp, method="scrypt")

    now = utc_now_iso()
    doc = {
        "_id": f"prc_{uuid.uuid4().hex[:12]}",
        "parcel_code": _generate_parcel_code(),
        "passenger_id": passenger_id,
        "assigned_driver_id": None,
        "rejected_driver_ids": [],
        "status": PARCEL_REQUESTED,
        "pickup": pickup,
        "destination": destination,
        "sender_name": sender_name[:80],
        "sender_phone": sender_phone,
        "recipient_name": recipient_name[:80],
        "recipient_phone": recipient_phone,
        "category": category,
        "size": size,
        "instructions": instructions,
        "distance_km": route["distance_km"],
        "duration_min": max(3, round(route["duration_min"])),
        "route_source": route["source"],
        "fare_estimated": fare_est,
        "fare_final": None,
        "currency": "INR",
        "recipient_otp_hash": otp_hash,
        "otp_attempts": 0,
        "otp_locked_until": None,
        "otp_verified": False,
        "status_history": [
            _history(PARCEL_REQUESTED, "Parcel delivery requested. Waiting for a nearby driver to accept.")
        ],
        "created_at": now,
        "updated_at": now,
        "picked_up_at": None,
        "delivered_at": None,
        "cancelled_at": None,
        "cancel_reason": None,
    }

    for attempt in range(5):
        try:
            store.parcels.insert_one(doc)
            break
        except DuplicateRecordError:
            if attempt == 4:
                raise APIError("Could not allocate a unique parcel code. Please retry.", 500, "PARCEL_CODE_COLLISION")
            doc["parcel_code"] = _generate_parcel_code()

    # Persistent notifications (idempotent per event_key)
    create_notification(
        passenger_id,
        "passenger",
        "parcel_requested",
        f"Parcel {doc['parcel_code']} requested",
        f"Waiting for an eligible nearby driver to accept pickup from {pickup['address']}.",
        event_key=f"parcel:{doc['_id']}:requested",
        entity_type="parcel",
        entity_id=doc["_id"],
        link_path="/parcels",
    )
    for v_cat in spec["eligible_vehicles"]:
        notify_eligible_drivers_for_request(
            category=v_cat,
            pickup_lat=pickup["lat"],
            pickup_lng=pickup["lng"],
            notif_type="parcel_request_nearby",
            title=f"New parcel request ({spec['label']})",
            body=f"{doc['parcel_code']}: {pickup['address']} to {destination['address']}.",
            entity_type="parcel",
            entity_id=doc["_id"],
            link_path="/driver",
        )

    return {
        "parcel": _hydrate_parcel(doc, "passenger"),
        # Returned ONCE strictly to the creating passenger; only scrypt hash is stored.
        "recipient_otp": plain_otp,
    }


def regenerate_parcel_otp(parcel_id: str, passenger_id: str) -> Dict[str, Any]:
    store = get_store()
    doc = store.parcels.find_one({"_id": parcel_id})
    if not doc:
        raise APIError("Parcel not found.", 404, "PARCEL_NOT_FOUND")
    if doc["passenger_id"] != passenger_id:
        raise APIError("You do not have access to this parcel.", 403, "FORBIDDEN")
    if doc["status"] in (PARCEL_DELIVERED, PARCEL_CANCELLED):
        raise APIError("Cannot regenerate OTP for a completed or cancelled parcel.", 409, "INVALID_PARCEL_STATE")

    plain_otp = _generate_otp()
    updated = store.parcels.update_one(
        {"_id": parcel_id, "passenger_id": passenger_id},
        {
            "$set": {
                "recipient_otp_hash": generate_password_hash(plain_otp, method="scrypt"),
                "otp_attempts": 0,
                "otp_locked_until": None,
                "updated_at": utc_now_iso(),
            }
        },
    )
    return {
        "parcel": _hydrate_parcel(updated or doc, "passenger"),
        "recipient_otp": plain_otp,
    }


def list_passenger_parcels(passenger_id: str) -> Dict[str, Any]:
    store = get_store()
    docs = store.parcels.find_many(
        {"passenger_id": passenger_id}, sort_key="created_at", descending=True, limit=50
    )
    hydrated = [_hydrate_parcel(d, "passenger") for d in docs]
    active = next((p for p in hydrated if p["status"] in ACTIVE_PARCEL_STATUSES), None)
    return {"parcels": hydrated, "active_parcel": active}


def get_parcel_for_user(parcel_id: str, user_id: str, role: str) -> Dict[str, Any]:
    store = get_store()
    doc = store.parcels.find_one({"_id": parcel_id})
    if not doc:
        raise APIError("Parcel not found.", 404, "PARCEL_NOT_FOUND")
    if role == "passenger" and doc["passenger_id"] != user_id:
        raise APIError("You do not have access to this parcel.", 403, "FORBIDDEN")
    if role == "driver" and doc.get("assigned_driver_id") != user_id:
        raise APIError("You are not assigned to this parcel.", 403, "FORBIDDEN")
    return _hydrate_parcel(doc, role)


def get_driver_parcels(driver_id: str) -> Dict[str, Any]:
    store = get_store()
    driver = store.drivers.find_one({"_id": driver_id})
    active = store.parcels.find_one(
        {
            "assigned_driver_id": driver_id,
            "status": {"$in": list(DRIVER_ACTIVE_PARCEL_STATUSES)},
        }
    )
    past_docs = store.parcels.find_many(
        {
            "assigned_driver_id": driver_id,
            "status": {"$in": [PARCEL_DELIVERED, PARCEL_CANCELLED]},
        },
        sort_key="updated_at",
        descending=True,
        limit=30,
    )

    incoming: List[Dict[str, Any]] = []
    # Never show new parcel requests if driver is busy with an active parcel OR active ride
    busy_ids = get_busy_driver_ids(store)
    if not active and driver and driver.get("is_online") and driver_id not in busy_ids:
        gps_ok, _ = evaluate_driver_gps(driver)
        if gps_ok:
            open_parcels = store.parcels.find_many(
                {"status": PARCEL_REQUESTED},
                sort_key="created_at",
                descending=False,
                limit=50,
            )
            radius_km = get_dispatch_radius_km()
            for p in open_parcels:
                if driver_id in p.get("rejected_driver_ids", []):
                    continue
                if p.get("assigned_driver_id") not in (None, ""):
                    continue
                spec = PARCEL_SIZE_SPECS.get(p["size"])
                if not spec or driver.get("vehicle_type") not in spec["eligible_vehicles"]:
                    continue
                ok, _, dist_km = check_driver_eligibility(
                    driver,
                    p["pickup"]["lat"],
                    p["pickup"]["lng"],
                    category=driver["vehicle_type"],
                    radius_km=radius_km,
                    busy_driver_ids=busy_ids,
                )
                if ok:
                    incoming.append(_hydrate_parcel(p, "driver", pickup_distance_km=dist_km))

    return {
        "incoming_parcels": incoming,
        "active_parcel": _hydrate_parcel(active, "driver") if active else None,
        "past_parcels": [_hydrate_parcel(d, "driver") for d in past_docs],
    }


def driver_accept_parcel(parcel_id: str, driver_id: str) -> Dict[str, Any]:
    store = get_store()
    doc = store.parcels.find_one({"_id": parcel_id})
    if not doc:
        raise APIError("Parcel not found.", 404, "PARCEL_NOT_FOUND")
    if doc["status"] != PARCEL_REQUESTED:
        raise APIError("This parcel request is no longer available.", 409, "INVALID_STATE_TRANSITION")
    driver = store.drivers.find_one({"_id": driver_id})
    if not driver:
        raise APIError("Driver account not found.", 404, "DRIVER_NOT_FOUND")

    spec = PARCEL_SIZE_SPECS.get(doc["size"])
    if not spec or driver.get("vehicle_type") not in spec["eligible_vehicles"]:
        raise APIError(
            f"Your vehicle category cannot carry a {doc['size']} parcel.",
            403,
            "VEHICLE_MISMATCH",
        )

    busy_ids = get_busy_driver_ids(store)
    if driver_id in busy_ids:
        raise APIError("Complete your active ride or parcel before accepting another.", 409, "DRIVER_BUSY")
    if driver_id in doc.get("rejected_driver_ids", []):
        raise APIError("You already declined this parcel request.", 409, "REQUEST_DECLINED")

    ok, reason, _ = check_driver_eligibility(
        driver,
        doc["pickup"]["lat"],
        doc["pickup"]["lng"],
        category=driver["vehicle_type"],
        busy_driver_ids=busy_ids,
    )
    if not ok:
        if reason == "OUT_OF_DISPATCH_RADIUS":
            raise APIError(
                f"You are outside the {get_dispatch_radius_km():g} km pickup radius for this parcel.",
                409,
                "OUT_OF_DISPATCH_RADIUS",
            )
        if reason == "GPS_STALE":
            raise APIError("Your GPS location is stale. Refresh GPS before accepting.", 409, "GPS_STALE")
        if reason in ("GPS_MISSING", "GPS_NOT_VERIFIED"):
            raise APIError("A verified active device GPS fix is required to accept.", 409, "GPS_REQUIRED")
        raise APIError("Driver is not eligible for this parcel request.", 409, reason)

    now = utc_now_iso()
    updated = store.parcels.update_one(
        {"_id": parcel_id, "status": PARCEL_REQUESTED, "assigned_driver_id": None},
        {
            "$set": {
                "assigned_driver_id": driver_id,
                "status": PARCEL_ACCEPTED,
                "updated_at": now,
            },
            "$push": {
                "status_history": _history(
                    PARCEL_ACCEPTED, "Driver accepted the parcel request and is heading to pickup."
                )
            },
        },
    )
    if not updated:
        raise APIError(
            "This parcel was already accepted by another driver or cancelled.",
            409,
            "INVALID_STATE_TRANSITION",
        )

    create_notification(
        updated["passenger_id"],
        "passenger",
        "parcel_accepted",
        f"Driver accepted parcel {updated['parcel_code']}",
        f"{driver['name']} ({driver.get('vehicle_model', '')}) is heading to pickup.",
        event_key=f"parcel:{parcel_id}:accepted",
        entity_type="parcel",
        entity_id=parcel_id,
        link_path="/parcels",
    )
    return _hydrate_parcel(updated, "driver")


def driver_decline_parcel(parcel_id: str, driver_id: str) -> Dict[str, Any]:
    store = get_store()
    doc = store.parcels.find_one({"_id": parcel_id})
    if not doc:
        raise APIError("Parcel not found.", 404, "PARCEL_NOT_FOUND")
    if doc["status"] != PARCEL_REQUESTED:
        raise APIError("Parcel request can no longer be declined.", 409, "INVALID_STATE_TRANSITION")
    rejected = list(set(doc.get("rejected_driver_ids", []) + [driver_id]))
    updated = store.parcels.update_one(
        {"_id": parcel_id, "status": PARCEL_REQUESTED},
        {"$set": {"rejected_driver_ids": rejected, "updated_at": utc_now_iso()}},
    )
    if not updated:
        raise APIError("Parcel request can no longer be declined.", 409, "INVALID_STATE_TRANSITION")
    return {"parcel_id": parcel_id, "status": updated["status"]}


def driver_pickup_parcel(parcel_id: str, driver_id: str) -> Dict[str, Any]:
    store = get_store()
    doc = store.parcels.find_one({"_id": parcel_id})
    if not doc:
        raise APIError("Parcel not found.", 404, "PARCEL_NOT_FOUND")
    if doc.get("assigned_driver_id") != driver_id:
        raise APIError("You are not assigned to this parcel.", 403, "FORBIDDEN")
    if doc["status"] != PARCEL_ACCEPTED:
        raise APIError(f"Cannot confirm pickup from status '{doc['status']}'.", 409, "INVALID_STATE_TRANSITION")
    now = utc_now_iso()
    updated = store.parcels.update_one(
        {"_id": parcel_id, "status": PARCEL_ACCEPTED, "assigned_driver_id": driver_id},
        {
            "$set": {"status": PARCEL_PICKED_UP, "picked_up_at": now, "updated_at": now},
            "$push": {"status_history": _history(PARCEL_PICKED_UP, "Driver confirmed parcel pickup.")},
        },
    )
    if not updated:
        raise APIError("Parcel status changed.", 409, "INVALID_STATE_TRANSITION")
    create_notification(
        updated["passenger_id"],
        "passenger",
        "parcel_picked_up",
        f"Parcel {updated['parcel_code']} picked up",
        "Your driver has picked up the parcel from the sender.",
        event_key=f"parcel:{parcel_id}:picked_up",
        entity_type="parcel",
        entity_id=parcel_id,
        link_path="/parcels",
    )
    return _hydrate_parcel(updated, "driver")


def driver_start_transit_parcel(parcel_id: str, driver_id: str) -> Dict[str, Any]:
    store = get_store()
    doc = store.parcels.find_one({"_id": parcel_id})
    if not doc:
        raise APIError("Parcel not found.", 404, "PARCEL_NOT_FOUND")
    if doc.get("assigned_driver_id") != driver_id:
        raise APIError("You are not assigned to this parcel.", 403, "FORBIDDEN")
    if doc["status"] != PARCEL_PICKED_UP:
        raise APIError(f"Cannot start transit from status '{doc['status']}'.", 409, "INVALID_STATE_TRANSITION")
    now = utc_now_iso()
    updated = store.parcels.update_one(
        {"_id": parcel_id, "status": PARCEL_PICKED_UP, "assigned_driver_id": driver_id},
        {
            "$set": {"status": PARCEL_IN_TRANSIT, "updated_at": now},
            "$push": {"status_history": _history(PARCEL_IN_TRANSIT, "Parcel is in transit to recipient.")},
        },
    )
    if not updated:
        raise APIError("Parcel status changed.", 409, "INVALID_STATE_TRANSITION")
    create_notification(
        updated["passenger_id"],
        "passenger",
        "parcel_in_transit",
        f"Parcel {updated['parcel_code']} in transit",
        f"Heading toward {updated['destination']['address']}.",
        event_key=f"parcel:{parcel_id}:in_transit",
        entity_type="parcel",
        entity_id=parcel_id,
        link_path="/parcels",
    )
    return _hydrate_parcel(updated, "driver")


def driver_deliver_parcel(parcel_id: str, driver_id: str, otp_input: str) -> Dict[str, Any]:
    """Verify recipient OTP hash with rate limiting; mark delivered ONLY on exact match."""
    store = get_store()
    doc = store.parcels.find_one({"_id": parcel_id})
    if not doc:
        raise APIError("Parcel not found.", 404, "PARCEL_NOT_FOUND")
    if doc.get("assigned_driver_id") != driver_id:
        raise APIError("You are not assigned to this parcel.", 403, "FORBIDDEN")
    if doc["status"] not in (PARCEL_PICKED_UP, PARCEL_IN_TRANSIT):
        raise APIError(
            "Parcel must be picked up or in transit before verifying delivery OTP.",
            409,
            "INVALID_STATE_TRANSITION",
        )

    otp = str(otp_input or "").strip()
    if len(otp) != 6 or not otp.isdigit():
        raise APIError("Enter the 6-digit recipient OTP.", 400, "INVALID_OTP_FORMAT")

    now_dt = datetime.now(timezone.utc)
    lock_raw = doc.get("otp_locked_until")
    if lock_raw:
        try:
            lock_dt = datetime.fromisoformat(str(lock_raw).replace("Z", "+00:00"))
            if lock_dt.tzinfo is None:
                lock_dt = lock_dt.replace(tzinfo=timezone.utc)
            if now_dt < lock_dt:
                raise APIError(
                    "Too many incorrect OTP attempts. Please wait or ask the sender to regenerate the OTP.",
                    429,
                    "OTP_RATE_LIMITED",
                )
            # Lockout elapsed -> reset attempts cleanly
            store.parcels.update_one(
                {"_id": parcel_id},
                {"$set": {"otp_attempts": 0, "otp_locked_until": None}},
            )
            doc["otp_attempts"] = 0
        except ValueError:
            pass

    if not check_password_hash(doc.get("recipient_otp_hash", ""), otp):
        attempts = int(doc.get("otp_attempts", 0)) + 1
        update_fields: Dict[str, Any] = {"otp_attempts": attempts, "updated_at": utc_now_iso()}
        if attempts >= MAX_OTP_ATTEMPTS:
            update_fields["otp_locked_until"] = (
                now_dt + timedelta(seconds=OTP_LOCK_SECONDS)
            ).isoformat()
        store.parcels.update_one({"_id": parcel_id}, {"$set": update_fields})
        if attempts >= MAX_OTP_ATTEMPTS:
            raise APIError(
                "Too many incorrect OTP attempts. Verification is locked for 15 minutes.",
                429,
                "OTP_RATE_LIMITED",
            )
        remaining = MAX_OTP_ATTEMPTS - attempts
        raise APIError(
            f"Incorrect delivery OTP. {remaining} attempt{'s' if remaining != 1 else ''} remaining.",
            400,
            "INVALID_OTP",
        )

    now = utc_now_iso()
    final_fare = doc["fare_estimated"]
    updated = store.parcels.update_one(
        {
            "_id": parcel_id,
            "assigned_driver_id": driver_id,
            "status": {"$in": [PARCEL_PICKED_UP, PARCEL_IN_TRANSIT]},
        },
        {
            "$set": {
                "status": PARCEL_DELIVERED,
                "otp_verified": True,
                "fare_final": final_fare,
                "delivered_at": now,
                "updated_at": now,
            },
            "$push": {
                "status_history": _history(
                    PARCEL_DELIVERED, "Delivery completed with recipient OTP verification."
                )
            },
        },
    )
    if not updated:
        raise APIError("Parcel was already completed or status changed.", 409, "INVALID_STATE_TRANSITION")

    create_notification(
        updated["passenger_id"],
        "passenger",
        "parcel_delivered",
        f"Parcel {updated['parcel_code']} delivered",
        f"Delivery to {updated['recipient_name']} completed and verified via OTP.",
        event_key=f"parcel:{parcel_id}:delivered",
        entity_type="parcel",
        entity_id=parcel_id,
        link_path="/parcels",
    )
    return _hydrate_parcel(updated, "driver")


def cancel_parcel(parcel_id: str, user_id: str, role: str, reason: Optional[str] = None) -> Dict[str, Any]:
    store = get_store()
    doc = store.parcels.find_one({"_id": parcel_id})
    if not doc:
        raise APIError("Parcel not found.", 404, "PARCEL_NOT_FOUND")
    if role == "passenger" and doc["passenger_id"] != user_id:
        raise APIError("You cannot cancel this parcel.", 403, "FORBIDDEN")
    if role == "driver" and doc.get("assigned_driver_id") != user_id:
        raise APIError("You cannot cancel this parcel.", 403, "FORBIDDEN")
    if doc["status"] not in CANCELLABLE_PARCEL_STATUSES:
        raise APIError(
            "Parcels cannot be cancelled after pickup or completion.",
            409,
            "INVALID_STATE_TRANSITION",
        )

    now = utc_now_iso()
    clean_reason = (reason or f"Cancelled by {role}").strip()[:180]
    updated = store.parcels.update_one(
        {"_id": parcel_id, "status": doc["status"]},
        {
            "$set": {
                "status": PARCEL_CANCELLED,
                "cancelled_at": now,
                "cancel_reason": clean_reason,
                "updated_at": now,
            },
            "$push": {"status_history": _history(PARCEL_CANCELLED, clean_reason)},
        },
    )
    if not updated:
        raise APIError("Parcel status changed while cancelling.", 409, "INVALID_STATE_TRANSITION")

    create_notification(
        updated["passenger_id"],
        "passenger",
        "parcel_cancelled",
        f"Parcel {updated['parcel_code']} cancelled",
        clean_reason,
        event_key=f"parcel:{parcel_id}:cancelled:passenger",
        entity_type="parcel",
        entity_id=parcel_id,
        link_path="/parcels",
    )
    if updated.get("assigned_driver_id"):
        create_notification(
            updated["assigned_driver_id"],
            "driver",
            "parcel_cancelled",
            f"Parcel {updated['parcel_code']} cancelled",
            clean_reason,
            event_key=f"parcel:{parcel_id}:cancelled:driver",
            entity_type="parcel",
            entity_id=parcel_id,
            link_path="/driver",
        )
    return _hydrate_parcel(updated, role)
