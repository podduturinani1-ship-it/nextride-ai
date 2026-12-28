"""Geocoding and routing endpoints proxying OpenStreetMap Nominatim and OSRM."""

from flask import Blueprint, jsonify, request
from ..services.location_service import get_route, reverse_geocode, search_places
from ..services.service_area import (
    get_service_area_config,
    validate_route_geometry_coverage,
    validate_trip_service_area,
)
from ..utils.errors import APIError
from ..utils.validators import require_json, validate_coordinates

locations_bp = Blueprint("locations", __name__)


@locations_bp.route("/service-area", methods=["GET"])
def service_area():
    return jsonify(get_service_area_config()), 200


@locations_bp.route("/search", methods=["GET"])
def search():
    q = (request.args.get("q") or "").strip()
    if len(q) < 2:
        raise APIError("Search query must be at least 2 characters.", 400, "QUERY_TOO_SHORT")
    try:
        limit = int(request.args.get("limit", "5"))
    except ValueError:
        limit = 5
    result = search_places(q, limit=limit)
    status = 200 if result["source"] != "unavailable" else 503
    return jsonify(result), status


@locations_bp.route("/reverse", methods=["GET"])
def reverse():
    lat, lng = validate_coordinates(request.args.get("lat"), request.args.get("lng"), "Coordinates")
    result = reverse_geocode(lat, lng)
    return jsonify(result), 200


@locations_bp.route("/route", methods=["POST"])
def route():
    data = require_json(request.get_json(silent=True))
    pickup = data.get("pickup") or {}
    destination = data.get("destination") or {}
    p_lat, p_lng = validate_coordinates(pickup.get("lat"), pickup.get("lng"), "Pickup")
    d_lat, d_lng = validate_coordinates(
        destination.get("lat"), destination.get("lng"), "Destination"
    )
    validate_trip_service_area({"lat": p_lat, "lng": p_lng}, {"lat": d_lat, "lng": d_lng})
    result = get_route(p_lat, p_lng, d_lat, d_lng)
    validate_route_geometry_coverage(
        {"lat": p_lat, "lng": p_lng},
        {"lat": d_lat, "lng": d_lng},
        result.get("coordinates"),
    )
    return jsonify(result), 200
