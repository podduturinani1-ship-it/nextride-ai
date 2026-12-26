"""Authentication routes for passengers and drivers."""

from flask import Blueprint, g, jsonify, request
from ..services.auth_service import get_current_profile, login_user, register_user
from ..utils.decorators import auth_required
from ..utils.validators import require_json

auth_bp = Blueprint("auth", __name__)


@auth_bp.route("/register", methods=["POST"])
def register():
    data = require_json(request.get_json(silent=True))
    token, user = register_user(data)
    return jsonify({"token": token, "user": user}), 201


@auth_bp.route("/login", methods=["POST"])
def login():
    data = require_json(request.get_json(silent=True))
    token, user = login_user(data)
    return jsonify({"token": token, "user": user}), 200


@auth_bp.route("/me", methods=["GET"])
@auth_required()
def me():
    profile = get_current_profile(g.current_user_id, g.current_user_role)
    return jsonify({"user": profile}), 200
