"""Health and service status endpoint."""

from flask import Blueprint, current_app, jsonify
from ..extensions import get_store

health_bp = Blueprint("health", __name__)


@health_bp.route("/health", methods=["GET"])
def health_check():
    store = get_store()
    return jsonify(
        {
            "status": "ok",
            "service": "NextRide AI API",
            "stage": "3",
            "database": {
                "mode": store.mode,
                "is_persistent": store.is_persistent,
                "database_name": store.database_name,
                "collections": list(store.collections),
                "indexes_ready": store.indexes_ready,
                "notice": (
                    f"Connected to MongoDB database '{store.database_name}'."
                    if store.is_persistent
                    else "Using in-memory development fallback. Configure MongoDB for persistent storage."
                ),
            },
            "security": {
                "using_ephemeral_secret": bool(
                    current_app.config.get("USING_EPHEMERAL_SECRET", False)
                )
            },
            "external_services": {
                "geocoding": "OpenStreetMap Nominatim (via backend proxy)",
                "routing": "OSRM Public Router (via backend proxy with approximate fallback on failure)",
                "dispatch": "Simulated local driver matching pool (Stage 1–2B)",
            },
        }
    )
