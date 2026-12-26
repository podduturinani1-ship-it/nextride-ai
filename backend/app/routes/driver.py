"""Driver profile, availability, location, requests, earnings, and history routes."""

from datetime import datetime, timezone
from flask import Blueprint, current_app, g, jsonify, request
from ..extensions import get_store
from ..models.schemas import sanitize_driver_self, utc_now_iso
from ..services.ride_service import (
    get_driver_requests_and_active,
    get_driver_rides,
    try_assign_pending_bookings_for_driver,
)
from ..utils.decorators import auth_required
from ..utils.errors import APIError
from ..utils.validators import require_json, validate_coordinates

driver_bp = Blueprint("driver", __name__)


def evaluate_driver_gps(driver_doc: dict, max_age_seconds: int) -> tuple[bool, str]:
    """Server-side check: require a fresh, non-simulated device GPS fix."""
    loc = driver_doc.get("current_location")
    if not isinstance(loc, dict):
        return False, "GPS_MISSING"
    if loc.get("lat") is None or loc.get("lng") is None:
        return False, "GPS_MISSING"
    label = str(loc.get("label") or "").lower()
    if loc.get("source") != "gps" or "(simulated)" in label:
        return False, "GPS_NOT_VERIFIED"
    raw_ts = loc.get("updated_at")
    if not raw_ts:
        return False, "GPS_STALE"
    try:
        ts = datetime.fromisoformat(str(raw_ts).replace("Z", "+00:00"))
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        age = (datetime.now(timezone.utc) - ts).total_seconds()
    except ValueError:
        return False, "GPS_STALE"
    if age < -30 or age > max_age_seconds:
        return False, "GPS_STALE"
    return True, "OK"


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

    if is_online:
        try_assign_pending_bookings_for_driver(g.current_user_id)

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
                "is_simulated": True,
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
