"""Authenticated passenger post-ride review endpoints."""

from flask import Blueprint, g, jsonify, request
from ..services.review_service import (
    get_review_for_booking,
    list_eligible_completed_rides,
    list_passenger_reviews,
    submit_review,
)
from ..utils.decorators import auth_required
from ..utils.validators import require_json

reviews_bp = Blueprint("reviews", __name__)


@reviews_bp.route("/eligible", methods=["GET"])
@auth_required(role="passenger")
def eligible_rides():
    rides = list_eligible_completed_rides(g.current_user_id)
    return jsonify({"eligible_rides": rides}), 200


@reviews_bp.route("", methods=["GET"])
@auth_required(role="passenger")
def list_reviews():
    reviews = list_passenger_reviews(g.current_user_id)
    return jsonify({"reviews": reviews}), 200


@reviews_bp.route("/booking/<booking_id>", methods=["GET"])
@auth_required(role="passenger")
def booking_review(booking_id: str):
    review = get_review_for_booking(booking_id, g.current_user_id)
    return jsonify({"review": review}), 200


@reviews_bp.route("", methods=["POST"])
@auth_required(role="passenger")
def create_review():
    data = require_json(request.get_json(silent=True))
    review = submit_review(g.current_user_id, data)
    return jsonify({"review": review}), 201
