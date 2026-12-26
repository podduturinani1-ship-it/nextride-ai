"""Hyderabad Metro network, multimodal planning, and journey lifecycle routes."""

from flask import Blueprint, g, jsonify, request
from ..services.journey_planner_service import plan_multimodal_journey
from ..services.journey_service import (
    cancel_metro_journey,
    confirm_station_arrival,
    create_metro_journey,
    get_journey_by_id,
    get_passenger_journeys,
    request_last_mile_driver,
    start_metro_leg,
    update_metro_location,
)
from ..services.metro_service import get_network_payload
from ..utils.decorators import auth_required
from ..utils.validators import require_json, validate_location_obj

metro_bp = Blueprint("metro", __name__)
journeys_bp = Blueprint("journeys", __name__)


@metro_bp.route("/network", methods=["GET"])
def network():
    return jsonify(get_network_payload()), 200


@metro_bp.route("/plan", methods=["POST"])
def plan():
    """Public Direct vs Metro + Ride comparison endpoint."""
    data = require_json(request.get_json(silent=True))
    pickup = validate_location_obj(data.get("pickup"), "Pickup location")
    destination = validate_location_obj(data.get("destination"), "Destination")
    road_category = str(data.get("road_category") or "economy").strip().lower()
    result = plan_multimodal_journey(pickup, destination, road_category=road_category)
    return jsonify(result), 200


@journeys_bp.route("", methods=["POST"])
@auth_required(role="passenger")
def create_journey():
    data = require_json(request.get_json(silent=True))
    journey = create_metro_journey(g.current_user_id, data)
    return jsonify({"journey": journey}), 201


@journeys_bp.route("", methods=["GET"])
@auth_required(role="passenger")
def list_journeys():
    return jsonify(get_passenger_journeys(g.current_user_id)), 200


@journeys_bp.route("/<journey_id>", methods=["GET"])
@auth_required(role="passenger")
def get_journey(journey_id: str):
    return jsonify({"journey": get_journey_by_id(journey_id, g.current_user_id)}), 200


@journeys_bp.route("/<journey_id>/start-metro", methods=["POST"])
@auth_required(role="passenger")
def start_metro(journey_id: str):
    return jsonify({"journey": start_metro_leg(journey_id, g.current_user_id)}), 200


@journeys_bp.route("/<journey_id>/location", methods=["POST"])
@auth_required(role="passenger")
def share_location(journey_id: str):
    data = require_json(request.get_json(silent=True))
    return jsonify({"journey": update_metro_location(journey_id, g.current_user_id, data)}), 200


@journeys_bp.route("/<journey_id>/arrived-station", methods=["POST"])
@auth_required(role="passenger")
def arrived_station(journey_id: str):
    return jsonify({"journey": confirm_station_arrival(journey_id, g.current_user_id)}), 200


@journeys_bp.route("/<journey_id>/request-last-mile", methods=["POST"])
@auth_required(role="passenger")
def request_last_mile(journey_id: str):
    return jsonify({"journey": request_last_mile_driver(journey_id, g.current_user_id)}), 200


@journeys_bp.route("/<journey_id>/cancel", methods=["POST"])
@auth_required(role="passenger")
def cancel_journey(journey_id: str):
    data = request.get_json(silent=True) or {}
    reason = data.get("reason") if isinstance(data, dict) else None
    return (
        jsonify({"journey": cancel_metro_journey(journey_id, g.current_user_id, reason=reason)}),
        200,
    )
