"""Parcel delivery REST API routes."""

from flask import Blueprint, g, jsonify, request
from ..services.parcel_service import (
    PARCEL_CATEGORIES,
    PARCEL_SIZE_SPECS,
    cancel_parcel,
    create_parcel,
    driver_accept_parcel,
    driver_decline_parcel,
    driver_deliver_parcel,
    driver_pickup_parcel,
    driver_start_transit_parcel,
    estimate_parcel_fare,
    get_driver_parcels,
    get_parcel_for_user,
    list_passenger_parcels,
    regenerate_parcel_otp,
)
from ..utils.decorators import auth_required
from ..utils.validators import require_json

parcels_bp = Blueprint("parcels", __name__)


@parcels_bp.route("/meta", methods=["GET"])
def parcel_meta():
    return (
        jsonify(
            {
                "categories": [{"id": k, "label": v} for k, v in PARCEL_CATEGORIES.items()],
                "sizes": list(PARCEL_SIZE_SPECS.values()),
                "restrictions": "Ordinary permitted items only. No hazardous, flammable, illegal, cash, or uninsured high-value items.",
            }
        ),
        200,
    )


@parcels_bp.route("/estimate", methods=["POST"])
def estimate():
    data = require_json(request.get_json(silent=True))
    result = estimate_parcel_fare(
        data.get("pickup") or {},
        data.get("destination") or {},
        str(data.get("size") or "small"),
    )
    return jsonify(result), 200


@parcels_bp.route("", methods=["POST"])
@auth_required(role="passenger")
def book_parcel():
    data = require_json(request.get_json(silent=True))
    result = create_parcel(g.current_user_id, data)
    return jsonify(result), 201


@parcels_bp.route("", methods=["GET"])
@auth_required(role="passenger")
def my_parcels():
    return jsonify(list_passenger_parcels(g.current_user_id)), 200


@parcels_bp.route("/driver", methods=["GET"])
@auth_required(role="driver")
def driver_parcels():
    return jsonify(get_driver_parcels(g.current_user_id)), 200


@parcels_bp.route("/<parcel_id>", methods=["GET"])
@auth_required()
def get_parcel(parcel_id: str):
    return jsonify({"parcel": get_parcel_for_user(parcel_id, g.current_user_id, g.current_user_role)}), 200


@parcels_bp.route("/<parcel_id>/accept", methods=["POST"])
@auth_required(role="driver")
def accept_parcel(parcel_id: str):
    return jsonify({"parcel": driver_accept_parcel(parcel_id, g.current_user_id)}), 200


@parcels_bp.route("/<parcel_id>/decline", methods=["POST"])
@auth_required(role="driver")
def decline_parcel(parcel_id: str):
    return jsonify(driver_decline_parcel(parcel_id, g.current_user_id)), 200


@parcels_bp.route("/<parcel_id>/pickup", methods=["POST"])
@auth_required(role="driver")
def pickup_parcel(parcel_id: str):
    return jsonify({"parcel": driver_pickup_parcel(parcel_id, g.current_user_id)}), 200


@parcels_bp.route("/<parcel_id>/in-transit", methods=["POST"])
@auth_required(role="driver")
def in_transit_parcel(parcel_id: str):
    return jsonify({"parcel": driver_start_transit_parcel(parcel_id, g.current_user_id)}), 200


@parcels_bp.route("/<parcel_id>/deliver", methods=["POST"])
@auth_required(role="driver")
def deliver_parcel(parcel_id: str):
    data = require_json(request.get_json(silent=True))
    return jsonify({"parcel": driver_deliver_parcel(parcel_id, g.current_user_id, data.get("otp", ""))}), 200


@parcels_bp.route("/<parcel_id>/regenerate-otp", methods=["POST"])
@auth_required(role="passenger")
def regen_otp(parcel_id: str):
    return jsonify(regenerate_parcel_otp(parcel_id, g.current_user_id)), 200


@parcels_bp.route("/<parcel_id>/cancel", methods=["POST"])
@auth_required()
def cancel(parcel_id: str):
    data = request.get_json(silent=True) or {}
    reason = data.get("reason") if isinstance(data, dict) else None
    return jsonify({"parcel": cancel_parcel(parcel_id, g.current_user_id, g.current_user_role, reason=reason)}), 200
