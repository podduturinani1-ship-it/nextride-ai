"""Ride fare estimation, booking creation, and ride lifecycle endpoints."""

from flask import Blueprint, g, jsonify, request
from ..extensions import get_store
from ..services.dispatch_service import count_eligible_live_drivers
from ..services.fare_service import estimate_all_categories, haversine_km
from ..services.location_service import get_route
from ..services.service_area import validate_trip_service_area
from ..services.ride_service import (
    cancel_booking,
    create_booking,
    driver_accept_booking,
    driver_complete_booking,
    driver_reject_booking,
    driver_start_booking,
    get_booking_for_user,
    request_early_dropoff,
    respond_early_dropoff,
)
from ..utils.decorators import auth_required
from ..utils.errors import APIError
from ..utils.validators import require_json, validate_coordinates

rides_bp = Blueprint("rides", __name__)


@rides_bp.route("/estimate", methods=["POST"])
def estimate_fares():
    """Public fare & route estimation so visitors can preview fares before signing in."""
    data = require_json(request.get_json(silent=True))
    pickup = data.get("pickup") or {}
    destination = data.get("destination") or {}
    p_lat, p_lng = validate_coordinates(pickup.get("lat"), pickup.get("lng"), "Pickup")
    d_lat, d_lng = validate_coordinates(
        destination.get("lat"), destination.get("lng"), "Destination"
    )
    validate_trip_service_area({"lat": p_lat, "lng": p_lng}, {"lat": d_lat, "lng": d_lng})

    if haversine_km(p_lat, p_lng, d_lat, d_lng) < 0.05:
        raise APIError(
            "Pickup and destination are too close. Please choose distinct locations.",
            400,
            "SAME_LOCATION",
        )

    route = get_route(p_lat, p_lng, d_lat, d_lng)
    categories = estimate_all_categories(route["distance_km"], route["duration_min"])

    # Truthful count of online, free, fresh verified-GPS drivers within dispatch radius (10 km)
    for cat in categories:
        cat["online_drivers_count"] = count_eligible_live_drivers(cat["id"], p_lat, p_lng)

    return (
        jsonify(
            {
                "route": route,
                "categories": categories,
                "fare_is_simulated": True,
                "currency": "INR",
            }
        ),
        200,
    )


@rides_bp.route("", methods=["POST"])
@auth_required(role="passenger")
def book_ride():
    data = require_json(request.get_json(silent=True))
    booking = create_booking(g.current_user_id, data)
    return jsonify({"booking": booking}), 201


@rides_bp.route("/<booking_id>", methods=["GET"])
@auth_required()
def get_booking(booking_id: str):
    booking = get_booking_for_user(booking_id, g.current_user_id, g.current_user_role)
    return jsonify({"booking": booking}), 200


@rides_bp.route("/<booking_id>/accept", methods=["POST"])
@auth_required(role="driver")
def accept_ride(booking_id: str):
    booking = driver_accept_booking(booking_id, g.current_user_id)
    return jsonify({"booking": booking}), 200


@rides_bp.route("/<booking_id>/reject", methods=["POST"])
@auth_required(role="driver")
def reject_ride(booking_id: str):
    result = driver_reject_booking(booking_id, g.current_user_id)
    return jsonify(result), 200


@rides_bp.route("/<booking_id>/start", methods=["POST"])
@auth_required(role="driver")
def start_ride(booking_id: str):
    booking = driver_start_booking(booking_id, g.current_user_id)
    return jsonify({"booking": booking}), 200


@rides_bp.route("/<booking_id>/complete", methods=["POST"])
@auth_required(role="driver")
def complete_ride(booking_id: str):
    booking = driver_complete_booking(booking_id, g.current_user_id)
    return jsonify({"booking": booking}), 200


@rides_bp.route("/<booking_id>/cancel", methods=["POST"])
@auth_required()
def cancel_ride(booking_id: str):
    data = request.get_json(silent=True) or {}
    reason = data.get("reason") if isinstance(data, dict) else None
    booking = cancel_booking(booking_id, g.current_user_id, g.current_user_role, reason=reason)
    return jsonify({"booking": booking}), 200


@rides_bp.route("/<booking_id>/early-dropoff", methods=["POST"])
@auth_required(role="passenger")
def create_early_dropoff(booking_id: str):
    data = require_json(request.get_json(silent=True))
    booking = request_early_dropoff(booking_id, g.current_user_id, data)
    return jsonify({"booking": booking}), 200


@rides_bp.route("/<booking_id>/early-dropoff/respond", methods=["POST"])
@auth_required(role="driver")
def answer_early_dropoff(booking_id: str):
    data = require_json(request.get_json(silent=True))
    booking = respond_early_dropoff(booking_id, g.current_user_id, str(data.get("decision") or ""))
    return jsonify({"booking": booking}), 200
