"""Two-Stage Remote Destination Ride Allocation API routes (Stage 2B)."""

from flask import Blueprint, g, jsonify, request
from ..data.demand_zones import DEMAND_METADATA, INTERMEDIATE_DEMAND_ZONES
from ..services.two_stage_planner_service import plan_two_stage_journey
from ..services.two_stage_service import (
    cancel_two_stage_journey,
    create_two_stage_journey,
    get_two_stage_journey_for_user,
    list_passenger_two_stage_journeys,
    mark_at_intermediate_point,
    retry_second_stage_allocation,
)
from ..utils.decorators import auth_required
from ..utils.validators import require_json, validate_location_obj

two_stage_bp = Blueprint("two_stage", __name__)


@two_stage_bp.route("/zones", methods=["GET"])
def zones():
    return jsonify({"zones": INTERMEDIATE_DEMAND_ZONES, "metadata": DEMAND_METADATA}), 200


@two_stage_bp.route("/plan", methods=["POST"])
def plan():
    data = require_json(request.get_json(silent=True))
    pickup = validate_location_obj(data.get("pickup"), "Pickup location")
    destination = validate_location_obj(data.get("destination"), "Destination")
    road_category = str(data.get("road_category") or "economy").strip().lower()
    result = plan_two_stage_journey(pickup, destination, road_category=road_category)
    return jsonify(result), 200


@two_stage_bp.route("/journeys", methods=["POST"])
@auth_required(role="passenger")
def create():
    data = require_json(request.get_json(silent=True))
    journey = create_two_stage_journey(g.current_user_id, data)
    return jsonify({"journey": journey}), 201


@two_stage_bp.route("/journeys", methods=["GET"])
@auth_required(role="passenger")
def list_mine():
    return jsonify(list_passenger_two_stage_journeys(g.current_user_id)), 200


@two_stage_bp.route("/journeys/<journey_id>", methods=["GET"])
@auth_required()
def get_one(journey_id: str):
    return (
        jsonify(
            {
                "journey": get_two_stage_journey_for_user(
                    journey_id, g.current_user_id, g.current_user_role
                )
            }
        ),
        200,
    )


@two_stage_bp.route("/journeys/<journey_id>/retry-second-stage", methods=["POST"])
@auth_required(role="passenger")
def retry_s2(journey_id: str):
    return jsonify({"journey": retry_second_stage_allocation(journey_id, g.current_user_id)}), 200


@two_stage_bp.route("/journeys/<journey_id>/mark-at-intermediate", methods=["POST"])
@auth_required(role="passenger")
def at_intermediate(journey_id: str):
    return jsonify({"journey": mark_at_intermediate_point(journey_id, g.current_user_id)}), 200


@two_stage_bp.route("/journeys/<journey_id>/cancel", methods=["POST"])
@auth_required(role="passenger")
def cancel(journey_id: str):
    data = request.get_json(silent=True) or {}
    reason = data.get("reason") if isinstance(data, dict) else None
    return (
        jsonify(
            {
                "journey": cancel_two_stage_journey(
                    journey_id, g.current_user_id, reason=reason
                )
            }
        ),
        200,
    )
