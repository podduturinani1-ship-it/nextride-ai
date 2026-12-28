"""Authenticated and public promotion routes backed strictly by MongoDB."""

from flask import Blueprint, g, jsonify, request
from ..services.promotions_service import list_active_promotions, validate_and_calculate_promotion
from ..utils.decorators import auth_required
from ..utils.errors import APIError
from ..utils.validators import require_json

promotions_bp = Blueprint("promotions", __name__)


@promotions_bp.route("", methods=["GET"])
def list_promos():
    category = (request.args.get("category") or "").strip().lower() or None
    raw_fare = request.args.get("fare")
    fare = None
    if raw_fare is not None and raw_fare != "":
        try:
            fare = float(raw_fare)
        except ValueError:
            fare = None
    user_id = getattr(g, "current_user_id", None)
    promos = list_active_promotions(category=category, fare=fare, user_id=user_id)
    return jsonify({"promotions": promos}), 200


@promotions_bp.route("/validate", methods=["POST"])
@auth_required(role="passenger")
def validate_promo():
    data = require_json(request.get_json(silent=True))
    code = str(data.get("code") or "")
    category = str(data.get("category") or "").strip().lower()
    raw_fare = data.get("fare")
    try:
        fare = float(raw_fare)
    except (TypeError, ValueError):
        raise APIError("Valid fare amount is required.", 400, "INVALID_FARE")
    result = validate_and_calculate_promotion(code, g.current_user_id, category, fare)
    return jsonify(result), 200
