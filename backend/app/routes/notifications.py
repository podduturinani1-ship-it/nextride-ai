"""Authenticated Notification Centre routes for passengers and drivers."""

from flask import Blueprint, g, jsonify, request
from ..services.notification_service import (
    get_unread_count,
    list_notifications,
    mark_all_notifications_read,
    mark_notification_read,
)
from ..utils.decorators import auth_required
from ..utils.errors import APIError

notifications_bp = Blueprint("notifications", __name__)


@notifications_bp.route("", methods=["GET"])
@auth_required()
def get_my_notifications():
    raw_limit = request.args.get("limit", "50")
    try:
        limit = int(raw_limit)
    except ValueError:
        raise APIError("Query parameter 'limit' must be an integer.", 400, "INVALID_QUERY_PARAM")
    data = list_notifications(g.current_user_id, g.current_user_role, limit=limit)
    return jsonify(data), 200


@notifications_bp.route("/unread-count", methods=["GET"])
@auth_required()
def unread_count():
    count = get_unread_count(g.current_user_id, g.current_user_role)
    return jsonify({"unread_count": count}), 200


@notifications_bp.route("/<notif_id>/read", methods=["POST"])
@auth_required()
def mark_read(notif_id: str):
    notif = mark_notification_read(notif_id, g.current_user_id, g.current_user_role)
    count = get_unread_count(g.current_user_id, g.current_user_role)
    return jsonify({"notification": notif, "unread_count": count}), 200


@notifications_bp.route("/read-all", methods=["POST"])
@auth_required()
def mark_all_read():
    marked = mark_all_notifications_read(g.current_user_id, g.current_user_role)
    return jsonify({"marked_count": marked, "unread_count": 0}), 200
