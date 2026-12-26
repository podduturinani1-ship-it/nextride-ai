"""Passenger profile, saved locations, and ride history routes."""

import uuid
from flask import Blueprint, g, jsonify, request
from ..extensions import get_store
from ..models.schemas import sanitize_user_self
from ..services.ride_service import get_passenger_active_ride, get_passenger_rides
from ..utils.decorators import auth_required
from ..utils.errors import APIError
from ..utils.validators import (
    require_json,
    validate_location_obj,
    validate_name,
    validate_phone,
)

passenger_bp = Blueprint("passenger", __name__)


@passenger_bp.route("/profile", methods=["GET"])
@auth_required(role="passenger")
def get_profile():
    store = get_store()
    doc = store.users.find_one({"_id": g.current_user_id})
    if not doc:
        raise APIError("Passenger account not found.", 404, "USER_NOT_FOUND")
    return jsonify({"user": sanitize_user_self(doc)}), 200


@passenger_bp.route("/profile", methods=["PUT"])
@auth_required(role="passenger")
def update_profile():
    data = require_json(request.get_json(silent=True))
    updates = {}
    if "name" in data:
        updates["name"] = validate_name(data.get("name"), "Full name")
    if "phone" in data:
        updates["phone"] = validate_phone(data.get("phone"))
    if not updates:
        raise APIError("No updatable fields provided.", 400, "NO_UPDATES")

    store = get_store()
    doc = store.users.update_one({"_id": g.current_user_id}, {"$set": updates})
    if not doc:
        raise APIError("Passenger account not found.", 404, "USER_NOT_FOUND")
    return jsonify({"user": sanitize_user_self(doc)}), 200


@passenger_bp.route("/saved-locations", methods=["POST"])
@auth_required(role="passenger")
def add_saved_location():
    data = require_json(request.get_json(silent=True))
    label = str(data.get("label") or "").strip()[:30]
    if len(label) < 2:
        raise APIError("Location label must be at least 2 characters.", 400, "INVALID_LABEL")
    loc = validate_location_obj(data, "Saved location")
    entry = {"id": f"loc_{uuid.uuid4().hex[:8]}", "label": label, **loc}

    store = get_store()
    doc = store.users.find_one({"_id": g.current_user_id})
    if not doc:
        raise APIError("Passenger account not found.", 404, "USER_NOT_FOUND")
    saved = doc.get("saved_locations", [])
    if len(saved) >= 8:
        raise APIError("Maximum of 8 saved locations allowed.", 400, "LIMIT_REACHED")
    saved.append(entry)
    updated = store.users.update_one(
        {"_id": g.current_user_id}, {"$set": {"saved_locations": saved}}
    )
    return jsonify({"saved_locations": updated["saved_locations"]}), 201


@passenger_bp.route("/saved-locations/<loc_id>", methods=["DELETE"])
@auth_required(role="passenger")
def remove_saved_location(loc_id: str):
    store = get_store()
    updated = store.users.update_one(
        {"_id": g.current_user_id}, {"$pull": {"saved_locations": {"id": loc_id}}}
    )
    if not updated:
        raise APIError("Passenger account not found.", 404, "USER_NOT_FOUND")
    return jsonify({"saved_locations": updated.get("saved_locations", [])}), 200


@passenger_bp.route("/rides", methods=["GET"])
@auth_required(role="passenger")
def list_rides():
    rides = get_passenger_rides(g.current_user_id)
    active = get_passenger_active_ride(g.current_user_id)
    return jsonify({"rides": rides, "active_ride": active}), 200
