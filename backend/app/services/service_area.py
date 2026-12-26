"""Configurable Hyderabad operating region & service-area validation."""

from typing import Any, Dict
from flask import current_app

from ..utils.errors import APIError
from .fare_service import haversine_km

SERVICE_AREA_ERROR_MESSAGE = (
    "NextRide is currently available in Hyderabad and selected surrounding areas. "
    "This location is outside our service area."
)

# Greater Hyderabad + supported outer corridors (Bachupally, Patancheru, Isnapur,
# Kompally, Medchal, Shamshabad, Ghatkesar, LB Nagar, Uppal, Rajendranagar, HITEC City)
DEFAULT_CENTER_LAT = 17.3850
DEFAULT_CENTER_LNG = 78.4867
DEFAULT_MIN_LAT = 17.05
DEFAULT_MAX_LAT = 17.85
DEFAULT_MIN_LNG = 78.00
DEFAULT_MAX_LNG = 78.85
DEFAULT_MAX_RADIUS_KM = 65.0


def get_service_area_config() -> Dict[str, Any]:
    return {
        "name": "Greater Hyderabad & Surrounding Corridors",
        "city": "Hyderabad",
        "center": {"lat": DEFAULT_CENTER_LAT, "lng": DEFAULT_CENTER_LNG},
        "bounds": {
            "min_lat": float(current_app.config.get("SERVICE_MIN_LAT", DEFAULT_MIN_LAT)),
            "max_lat": float(current_app.config.get("SERVICE_MAX_LAT", DEFAULT_MAX_LAT)),
            "min_lng": float(current_app.config.get("SERVICE_MIN_LNG", DEFAULT_MIN_LNG)),
            "max_lng": float(current_app.config.get("SERVICE_MAX_LNG", DEFAULT_MAX_LNG)),
        },
        "max_radius_km": float(
            current_app.config.get("SERVICE_MAX_RADIUS_KM", DEFAULT_MAX_RADIUS_KM)
        ),
        "enforced": bool(current_app.config.get("SERVICE_AREA_ENFORCED", True)),
        "message": SERVICE_AREA_ERROR_MESSAGE,
    }


def is_within_service_area(lat: float, lng: float) -> bool:
    cfg = get_service_area_config()
    if not cfg["enforced"]:
        return True
    b = cfg["bounds"]
    if not (b["min_lat"] <= lat <= b["max_lat"] and b["min_lng"] <= lng <= b["max_lng"]):
        return False
    dist = haversine_km(
        cfg["center"]["lat"], cfg["center"]["lng"], float(lat), float(lng)
    )
    return dist <= cfg["max_radius_km"]


def validate_service_point(lat: float, lng: float, label: str = "Location") -> None:
    """Reject coordinates outside Hyderabad's supported operating region."""
    if not is_within_service_area(float(lat), float(lng)):
        raise APIError(
            SERVICE_AREA_ERROR_MESSAGE,
            400,
            "OUTSIDE_SERVICE_AREA",
            details={"field": label},
        )


def validate_trip_service_area(
    pickup: Dict[str, Any], destination: Dict[str, Any]
) -> None:
    """Validate both pickup and destination lie within Hyderabad service bounds."""
    validate_service_point(float(pickup["lat"]), float(pickup["lng"]), "pickup")
    validate_service_point(
        float(destination["lat"]), float(destination["lng"]), "destination"
    )
