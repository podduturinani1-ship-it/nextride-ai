"""Driver profile, availability, location, requests, earnings, and history routes."""

from datetime import datetime, timezone
from flask import Blueprint, current_app, g, jsonify, request
from ..extensions import get_store
from ..models.constants import ACTIVE_STATUSES, RIDE_CATEGORIES
from ..models.schemas import sanitize_driver_self, utc_now_iso
from ..services.dispatch_service import evaluate_driver_gps, get_dispatch_radius_km
from ..services.fare_service import haversine_km
from ..services.ride_service import (
    get_driver_requests_and_active,
    get_driver_rides,
)
from ..services.service_area import validate_service_point
from ..utils.decorators import auth_required
from ..utils.errors import APIError
from ..utils.validators import require_json, validate_coordinates

driver_bp = Blueprint("driver", __name__)


@driver_bp.route("/profile", methods=["GET"])
@auth_required(role="driver")
def get_profile():
    store = get_store()
    doc = store.drivers.find_one({"_id": g.current_user_id})
    if not doc:
        raise APIError("Driver account not found.", 404, "DRIVER_NOT_FOUND")
    max_age = int(current_app.config.get("GPS_MAX_AGE_SECONDS", 120))
    gps_ok, gps_reason = evaluate_driver_gps(doc, max_age)
    return jsonify({"driver": sanitize_driver_self(doc), "gps_status": {"eligible": gps_ok, "reason": gps_reason}}), 200


@driver_bp.route("/availability", methods=["PUT"])
@auth_required(role="driver")
def update_availability():
    data = require_json(request.get_json(silent=True))
    is_online = data.get("is_online")
    if not isinstance(is_online, bool):
        raise APIError("'is_online' must be a boolean.", 400, "INVALID_AVAILABILITY")

    store = get_store()
    doc = store.drivers.find_one({"_id": g.current_user_id})
    if not doc:
        raise APIError("Driver account not found.", 404, "DRIVER_NOT_FOUND")

    if is_online:
        max_age = int(current_app.config.get("GPS_MAX_AGE_SECONDS", 120))
        gps_ok, gps_reason = evaluate_driver_gps(doc, max_age)
        if not gps_ok:
            if gps_reason == "GPS_STALE":
                raise APIError(
                    "Your device GPS location is stale. Refresh location permission and wait for a fresh GPS fix before going online.",
                    409,
                    "GPS_STALE",
                )
            raise APIError(
                "A verified, active device GPS location is required before going online.",
                409,
                "GPS_REQUIRED",
            )

    updated = store.drivers.update_one(
        {"_id": g.current_user_id}, {"$set": {"is_online": is_online}}
    )
    if not updated:
        raise APIError("Driver account not found.", 404, "DRIVER_NOT_FOUND")

    return jsonify({"driver": sanitize_driver_self(updated)}), 200


@driver_bp.route("/location", methods=["PUT"])
@auth_required(role="driver")
def update_location():
    data = require_json(request.get_json(silent=True))
    lat, lng = validate_coordinates(data.get("lat"), data.get("lng"), "Driver location")
    raw_source = str(data.get("source") or "").strip().lower()
    if raw_source != "gps":
        raise APIError(
            "Only verified device GPS location updates (source='gps') are accepted.",
            400,
            "GPS_SOURCE_REQUIRED",
        )
    accuracy_raw = data.get("accuracy_m")
    accuracy_m = None
    if isinstance(accuracy_raw, (int, float)) and 0 <= accuracy_raw <= 50000:
        accuracy_m = round(float(accuracy_raw), 1)
    raw_label = str(data.get("label") or "").strip()[:120]
    # Prevent clients from forging a "(Simulated)" tag or blank label
    if not raw_label:
        raw_label = f"{lat:.4f}, {lng:.4f}"
    location = {
        "lat": lat,
        "lng": lng,
        "label": raw_label,
        "source": "gps",
        "accuracy_m": accuracy_m,
        "updated_at": utc_now_iso(),
    }

    store = get_store()
    updated = store.drivers.update_one(
        {"_id": g.current_user_id}, {"$set": {"current_location": location}}
    )
    if not updated:
        raise APIError("Driver account not found.", 404, "DRIVER_NOT_FOUND")

    # Emit one idempotent 'driver_approaching' notification when verified live GPS nears pickup (<= 0.8 km)
    active_bk = store.bookings.find_one(
        {"assigned_driver_id": g.current_user_id, "status": "accepted"}
    )
    if active_bk:
        dist_km = haversine_km(
            lat, lng, active_bk["pickup"]["lat"], active_bk["pickup"]["lng"]
        )
        if dist_km <= 0.8:
            from ..services.notification_service import create_notification

            create_notification(
                active_bk["passenger_id"],
                "passenger",
                "driver_approaching",
                f"Driver approaching pickup ({active_bk['booking_code']})",
                f"{updated['name']} is approximately {dist_km:.1f} km from your pickup point.",
                event_key=f"ride:{active_bk['_id']}:approaching",
                entity_type="ride",
                entity_id=active_bk["_id"],
                link_path=f"/ride/active/{active_bk['_id']}",
            )
    return jsonify({"driver": sanitize_driver_self(updated)}), 200


@driver_bp.route("/requests", methods=["GET"])
@auth_required(role="driver")
def list_requests():
    store = get_store()
    doc = store.drivers.find_one({"_id": g.current_user_id})
    max_age = int(current_app.config.get("GPS_MAX_AGE_SECONDS", 120))
    gps_ok, gps_reason = evaluate_driver_gps(doc or {}, max_age)
    result = get_driver_requests_and_active(g.current_user_id)
    result["gps_status"] = {"eligible": gps_ok, "reason": gps_reason}
    return jsonify(result), 200


@driver_bp.route("/earnings", methods=["GET"])
@auth_required(role="driver")
def get_earnings():
    store = get_store()
    driver = store.drivers.find_one({"_id": g.current_user_id})
    if not driver:
        raise APIError("Driver account not found.", 404, "DRIVER_NOT_FOUND")
    history = store.ride_history.find_many(
        {"driver_id": g.current_user_id}, sort_key="completed_at", descending=True, limit=0
    )
    total_earnings = sum(float(h.get("fare_final", 0)) for h in history)
    total_distance = sum(float(h.get("distance_km", 0)) for h in history)
    return (
        jsonify(
            {
                "currency": "INR",
                "total_earnings": round(total_earnings, 2),
                "completed_rides": len(history),
                "total_distance_km": round(total_distance, 2),
                "average_fare": round(total_earnings / len(history), 2) if history else 0.0,
                "is_simulated": False,
                "fare_is_estimate": True,
                "recent_trips": history[:10],
            }
        ),
        200,
    )


@driver_bp.route("/rides", methods=["GET"])
@auth_required(role="driver")
def list_rides():
    rides = get_driver_rides(g.current_user_id)
    return jsonify({"rides": rides}), 200


@driver_bp.route("/nearby", methods=["GET"])
@auth_required(role="passenger")
def list_nearby_live_drivers():
    """
    Return nearby online, unoccupied drivers with FRESH VERIFIED DEVICE GPS only.
    Simulated seed drivers, offline drivers, occupied drivers, and stale GPS drivers
    are strictly excluded from the returned `drivers` list and never disguised as live cars.
    Exposes minimal non-personal fields only (no name, phone, email, plate, rating, or earnings).
    """
    lat_raw = request.args.get("lat")
    lng_raw = request.args.get("lng")
    try:
        lat_val = float(lat_raw) if lat_raw is not None else None
        lng_val = float(lng_raw) if lng_raw is not None else None
    except ValueError:
        raise APIError("Valid numeric lat and lng query parameters are required.", 400, "INVALID_COORDS")
    lat, lng = validate_coordinates(lat_val, lng_val, "Pickup location")
    validate_service_point(lat, lng, "Pickup location")

    category = (request.args.get("category") or "").strip().lower()
    if category and category not in RIDE_CATEGORIES:
        raise APIError(
            "Invalid vehicle category. Choose bike, auto, economy, or premium.",
            400,
            "INVALID_CATEGORY",
        )

    raw_radius = request.args.get("radius_km", str(get_dispatch_radius_km()))
    try:
        radius_km = float(raw_radius)
    except ValueError:
        radius_km = get_dispatch_radius_km()
    radius_km = max(0.5, min(25.0, radius_km))

    max_age = int(current_app.config.get("GPS_MAX_AGE_SECONDS", 120))
    store = get_store()

    query = {"is_online": True}
    if category:
        query["vehicle_type"] = category
    online_drivers = store.drivers.find_many(query, limit=200)

    # Exclude drivers who already hold an active assignment or trip
    busy_driver_ids = set()
    active_bookings = store.bookings.find_many(
        {"status": {"$in": list(ACTIVE_STATUSES)}}, limit=500
    )
    for b in active_bookings:
        if b.get("assigned_driver_id") and b.get("status") in (
            "assigned",
            "accepted",
            "in_progress",
        ):
            busy_driver_ids.add(b["assigned_driver_id"])

    live_drivers = []
    simulated_online_count = 0
    total_online_free = 0

    for d in online_drivers:
        if d["_id"] in busy_driver_ids:
            continue
        loc = d.get("current_location")
        if not isinstance(loc, dict) or loc.get("lat") is None or loc.get("lng") is None:
            continue
        dist_km = haversine_km(lat, lng, float(loc["lat"]), float(loc["lng"]))
        if dist_km > radius_km:
            continue
        total_online_free += 1

        label = str(loc.get("label") or "").lower()
        is_simulated = loc.get("source") != "gps" or "(simulated)" in label
        if is_simulated:
            simulated_online_count += 1
            continue

        gps_ok, _ = evaluate_driver_gps(d, max_age)
        if not gps_ok:
            continue

        live_drivers.append(
            {
                "id": d["_id"],
                "vehicle_type": d["vehicle_type"],
                "lat": round(float(loc["lat"]), 5),
                "lng": round(float(loc["lng"]), 5),
                "distance_km": round(dist_km, 2),
                "location_source": "gps",
                "updated_at": loc.get("updated_at"),
            }
        )

    live_drivers.sort(key=lambda item: item["distance_km"])
    return (
        jsonify(
            {
                "drivers": live_drivers[:25],
                "counts": {
                    "live_gps_available": len(live_drivers),
                    "simulated_online_count": simulated_online_count,
                    "total_online_matching": total_online_free,
                },
                "radius_km": radius_km,
                "max_age_seconds": max_age,
            }
        ),
        200,
    )
