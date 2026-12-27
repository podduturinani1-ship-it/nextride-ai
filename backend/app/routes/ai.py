"""Authenticated passenger endpoints for the AI Travel Companion (Phase 1)."""

from flask import Blueprint, current_app, g, jsonify, request
from ..services.ai_providers import create_ai_provider
from ..services.ai_service import (
    RETENTION_POLICY,
    chat_with_companion,
    delete_conversation,
    delete_preferences,
    enforce_ai_rate_limit,
    get_conversation_with_messages,
    get_preferences,
    list_conversations,
    update_preferences,
)
from ..services.places_service import search_hyderabad_recommendations
from ..utils.decorators import auth_required
from ..utils.errors import APIError
from ..utils.validators import require_json

ai_bp = Blueprint("ai", __name__)


def _parse_int_param(name: str, default: int) -> int:
    raw = request.args.get(name)
    if raw is None or raw == "":
        return default
    try:
        return int(raw)
    except ValueError:
        raise APIError(f"Query parameter '{name}' must be an integer.", 400, "INVALID_QUERY_PARAM")


@ai_bp.route("/status", methods=["GET"])
@auth_required(role="passenger")
def ai_status():
    enforce_ai_rate_limit(g.current_user_id, bucket="api")
    provider = create_ai_provider(current_app.config)
    return (
        jsonify(
            {
                "configured": provider.is_configured,
                "provider": provider.provider_name,
                "model_configured": bool(provider.model_name),
                "supported_languages": ["en", "te", "hi"],
                "places_source": "openstreetmap_nominatim",
                "retention_policy": RETENTION_POLICY,
            }
        ),
        200,
    )


@ai_bp.route("/recommendations", methods=["GET"])
@auth_required(role="passenger")
def recommendations():
    enforce_ai_rate_limit(g.current_user_id, bucket="api")
    category = request.args.get("category", "restaurants")
    query = request.args.get("q")
    limit = _parse_int_param("limit", 6)
    lat_raw = request.args.get("lat")
    lng_raw = request.args.get("lng")
    anchor_lat = None
    anchor_lng = None
    if lat_raw is not None and lng_raw is not None and lat_raw != "" and lng_raw != "":
        try:
            anchor_lat = float(lat_raw)
            anchor_lng = float(lng_raw)
        except ValueError:
            raise APIError("lat and lng must be valid numbers.", 400, "INVALID_COORDS")
    result = search_hyderabad_recommendations(
        category=category,
        query=query,
        anchor_lat=anchor_lat,
        anchor_lng=anchor_lng,
        limit=limit,
    )
    return jsonify(result), 200


@ai_bp.route("/chat", methods=["POST"])
@auth_required(role="passenger")
def chat():
    enforce_ai_rate_limit(g.current_user_id, bucket="chat")
    data = require_json(request.get_json(silent=True))
    result = chat_with_companion(g.current_user_id, data)
    return jsonify(result), 200


@ai_bp.route("/conversations", methods=["GET"])
@auth_required(role="passenger")
def conversations_list():
    enforce_ai_rate_limit(g.current_user_id, bucket="api")
    limit = _parse_int_param("limit", 30)
    items = list_conversations(g.current_user_id, limit=limit)
    return jsonify({"conversations": items, "retention_policy": RETENTION_POLICY}), 200


@ai_bp.route("/conversations/<conversation_id>", methods=["GET"])
@auth_required(role="passenger")
def conversation_detail(conversation_id: str):
    enforce_ai_rate_limit(g.current_user_id, bucket="api")
    limit = _parse_int_param("limit", 100)
    result = get_conversation_with_messages(
        conversation_id, g.current_user_id, message_limit=limit
    )
    return jsonify(result), 200


@ai_bp.route("/conversations/<conversation_id>", methods=["DELETE"])
@auth_required(role="passenger")
def conversation_delete(conversation_id: str):
    enforce_ai_rate_limit(g.current_user_id, bucket="api")
    result = delete_conversation(conversation_id, g.current_user_id)
    return jsonify(result), 200


@ai_bp.route("/preferences", methods=["GET"])
@auth_required(role="passenger")
def preferences_get():
    enforce_ai_rate_limit(g.current_user_id, bucket="api")
    return jsonify({"preferences": get_preferences(g.current_user_id), "retention_policy": RETENTION_POLICY}), 200


@ai_bp.route("/preferences", methods=["PUT"])
@auth_required(role="passenger")
def preferences_update():
    enforce_ai_rate_limit(g.current_user_id, bucket="api")
    data = require_json(request.get_json(silent=True))
    prefs = update_preferences(g.current_user_id, data)
    return jsonify({"preferences": prefs}), 200


@ai_bp.route("/preferences", methods=["DELETE"])
@auth_required(role="passenger")
def preferences_delete():
    enforce_ai_rate_limit(g.current_user_id, bucket="api")
    deleted = delete_preferences(g.current_user_id)
    return jsonify({"deleted": deleted, "preferences": get_preferences(g.current_user_id)}), 200
