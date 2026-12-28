"""Configurable Telangana operating zones & strict route-geometry coverage validation.

Critical guarantee:
Both pickup and destination being inside individually enabled zones does NOT automatically
make a trip serviceable. Every sampled point along the actual road route geometry must stay
within an enabled zone (or explicitly connected zone cluster). For example:
- Hyderabad -> Karimnagar: REJECTED (Karimnagar not enabled & route leaves core cluster).
- Hyderabad -> Warangal: REJECTED (route crosses unsupported gap between clusters).
- Local trip inside Warangal-Hanamkonda pilot zone: ACCEPTED.
- Local/corridor trip within connected Hyderabad core zones: ACCEPTED.
"""

from typing import Any, Dict, List, Optional, Tuple
from flask import current_app

from ..utils.errors import APIError
from .fare_service import haversine_km

SERVICE_AREA_ERROR_MESSAGE = (
    "NextRide is currently available in Hyderabad, surrounding core districts, and the "
    "Warangal-Hanamkonda local zone. This location is outside our service area."
)

ROUTE_COVERAGE_ERROR_MESSAGE = (
    "This route travels outside NextRide's currently serviceable zones or crosses an "
    "unsupported district corridor."
)

DEFAULT_CENTER_LAT = 17.3850
DEFAULT_CENTER_LNG = 78.4867
DEFAULT_MIN_LAT = 17.05
DEFAULT_MAX_LAT = 17.85
DEFAULT_MIN_LNG = 78.00
DEFAULT_MAX_LNG = 78.85
DEFAULT_MAX_RADIUS_KM = 65.0

# Telangana search viewbox (used ONLY to bias place search, NOT to enable service!)
TELANGANA_SEARCH_VIEWBOX = {
    "min_lat": 15.80,
    "max_lat": 19.95,
    "min_lng": 77.20,
    "max_lng": 81.35,
}

# Configurable zones. `cluster` determines which zones form a continuous drivable area.
# Two zones with different clusters are NOT connected even if both are individually enabled.
SERVICE_ZONES: List[Dict[str, Any]] = [
    # ---- CORE ENABLED (Connected Greater Hyderabad cluster) ----
    {
        "id": "hyderabad",
        "name": "Hyderabad",
        "tier": "core",
        "cluster": "hyderabad_core",
        "enabled": True,
        "bounds": {"min_lat": 17.24, "max_lat": 17.56, "min_lng": 78.28, "max_lng": 78.60},
    },
    {
        "id": "rangareddy",
        "name": "Rangareddy",
        "tier": "core",
        "cluster": "hyderabad_core",
        "enabled": True,
        "bounds": {"min_lat": 17.05, "max_lat": 17.48, "min_lng": 78.10, "max_lng": 78.75},
    },
    {
        "id": "medchal_malkajgiri",
        "name": "Medchal–Malkajgiri",
        "tier": "core",
        "cluster": "hyderabad_core",
        "enabled": True,
        "bounds": {"min_lat": 17.38, "max_lat": 17.78, "min_lng": 78.30, "max_lng": 78.82},
    },
    {
        "id": "sangareddy",
        "name": "Sangareddy Corridor",
        "tier": "core",
        "cluster": "hyderabad_core",
        "enabled": True,
        "bounds": {"min_lat": 17.42, "max_lat": 17.68, "min_lng": 78.00, "max_lng": 78.38},
    },
    {
        "id": "yadadri_bhuvanagiri",
        "name": "Yadadri Bhuvanagiri (West)",
        "tier": "core",
        "cluster": "hyderabad_core",
        "enabled": True,
        "bounds": {"min_lat": 17.28, "max_lat": 17.65, "min_lng": 78.58, "max_lng": 78.92},
    },
    # ---- APPROVED LOCAL PILOT ZONE (NOT connected to Hyderabad core) ----
    {
        "id": "warangal_hanamkonda",
        "name": "Warangal–Hanamkonda",
        "tier": "pilot",
        "cluster": "warangal_local",
        "enabled": True,
        "bounds": {"min_lat": 17.88, "max_lat": 18.12, "min_lng": 79.45, "max_lng": 79.72},
    },
    # ---- EXPANSION CANDIDATES (Documented, DISABLED by default) ----
    {
        "id": "karimnagar",
        "name": "Karimnagar",
        "tier": "expansion_candidate",
        "cluster": "karimnagar_local",
        "enabled": False,
        "bounds": {"min_lat": 18.35, "max_lat": 18.55, "min_lng": 79.02, "max_lng": 79.25},
    },
    {
        "id": "siddipet",
        "name": "Siddipet",
        "tier": "expansion_candidate",
        "cluster": "siddipet_local",
        "enabled": False,
        "bounds": {"min_lat": 18.02, "max_lat": 18.20, "min_lng": 78.75, "max_lng": 78.95},
    },
    {
        "id": "jangaon",
        "name": "Jangaon",
        "tier": "expansion_candidate",
        "cluster": "jangaon_local",
        "enabled": False,
        "bounds": {"min_lat": 17.65, "max_lat": 17.80, "min_lng": 79.08, "max_lng": 79.25},
    },
    {
        "id": "mahabubnagar",
        "name": "Mahabubnagar",
        "tier": "expansion_candidate",
        "cluster": "mahabubnagar_local",
        "enabled": False,
        "bounds": {"min_lat": 16.65, "max_lat": 16.85, "min_lng": 77.90, "max_lng": 78.10},
    },
    {
        "id": "nalgonda",
        "name": "Nalgonda",
        "tier": "expansion_candidate",
        "cluster": "nalgonda_local",
        "enabled": False,
        "bounds": {"min_lat": 16.95, "max_lat": 17.15, "min_lng": 79.18, "max_lng": 79.38},
    },
    {
        "id": "peddapalli",
        "name": "Peddapalli",
        "tier": "expansion_candidate",
        "cluster": "peddapalli_local",
        "enabled": False,
        "bounds": {"min_lat": 18.52, "max_lat": 18.70, "min_lng": 79.28, "max_lng": 79.52},
    },
    {
        "id": "kamareddy",
        "name": "Kamareddy",
        "tier": "expansion_candidate",
        "cluster": "kamareddy_local",
        "enabled": False,
        "bounds": {"min_lat": 18.22, "max_lat": 18.42, "min_lng": 78.25, "max_lng": 78.45},
    },
]


def _point_in_bounds(lat: float, lng: float, b: Dict[str, float]) -> bool:
    return b["min_lat"] <= lat <= b["max_lat"] and b["min_lng"] <= lng <= b["max_lng"]


def find_service_zone(lat: float, lng: float) -> Optional[Dict[str, Any]]:
    """Return the first enabled zone containing (lat, lng), or None if unsupported."""
    for zone in SERVICE_ZONES:
        if zone["enabled"] and _point_in_bounds(lat, lng, zone["bounds"]):
            # Apply radial cap on Hyderabad core cluster so extreme corners stay bounded
            if zone["cluster"] == "hyderabad_core":
                max_r = float(current_app.config.get("SERVICE_MAX_RADIUS_KM", DEFAULT_MAX_RADIUS_KM))
                if haversine_km(DEFAULT_CENTER_LAT, DEFAULT_CENTER_LNG, lat, lng) > max_r:
                    continue
            return zone
    return None


def find_candidate_zone(lat: float, lng: float) -> Optional[Dict[str, Any]]:
    for zone in SERVICE_ZONES:
        if not zone["enabled"] and _point_in_bounds(lat, lng, zone["bounds"]):
            return zone
    return None


def get_service_area_config() -> Dict[str, Any]:
    return {
        "name": "Greater Hyderabad & Selected Telangana Zones",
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
        "search_viewbox": TELANGANA_SEARCH_VIEWBOX,
        "enforced": bool(current_app.config.get("SERVICE_AREA_ENFORCED", True)),
        "message": SERVICE_AREA_ERROR_MESSAGE,
        "route_coverage_policy": (
            "Trips are accepted only when pickup, destination, and the entire road route geometry "
            "remain inside the same connected enabled service cluster."
        ),
        "enabled_zones": [
            {"id": z["id"], "name": z["name"], "tier": z["tier"], "cluster": z["cluster"], "bounds": z["bounds"]}
            for z in SERVICE_ZONES
            if z["enabled"]
        ],
        "expansion_candidates": [
            {"id": z["id"], "name": z["name"], "tier": z["tier"], "enabled": False}
            for z in SERVICE_ZONES
            if not z["enabled"]
        ],
    }


def is_within_service_area(lat: float, lng: float) -> bool:
    if not bool(current_app.config.get("SERVICE_AREA_ENFORCED", True)):
        return True
    return find_service_zone(float(lat), float(lng)) is not None


def validate_service_point(lat: float, lng: float, label: str = "Location") -> Dict[str, Any]:
    """Reject coordinates outside enabled service zones with an honest explanation."""
    if not bool(current_app.config.get("SERVICE_AREA_ENFORCED", True)):
        return {"id": "unrestricted", "name": "Unrestricted", "cluster": "all"}
    zone = find_service_zone(float(lat), float(lng))
    if zone is not None:
        return zone
    cand = find_candidate_zone(float(lat), float(lng))
    if cand is not None:
        raise APIError(
            f"{cand['name']} is a proposed future expansion district and is not currently enabled for NextRide bookings.",
            400,
            "OUTSIDE_SERVICE_AREA",
            details={"field": label, "candidate_zone": cand["id"]},
        )
    raise APIError(
        SERVICE_AREA_ERROR_MESSAGE,
        400,
        "OUTSIDE_SERVICE_AREA",
        details={"field": label},
    )


def _sample_route_points(coords: List[List[float]], step_km: float = 1.5) -> List[Tuple[float, float]]:
    """Interpolate route segments so long straight hops cannot skip unsupported gaps."""
    sampled: List[Tuple[float, float]] = []
    if not coords:
        return sampled
    for i in range(len(coords) - 1):
        lat1, lng1 = float(coords[i][0]), float(coords[i][1])
        lat2, lng2 = float(coords[i + 1][0]), float(coords[i + 1][1])
        sampled.append((lat1, lng1))
        seg_km = haversine_km(lat1, lng1, lat2, lng2)
        if seg_km > step_km:
            steps = int(seg_km // step_km)
            for s in range(1, steps + 1):
                frac = s / (steps + 1)
                sampled.append((lat1 + (lat2 - lat1) * frac, lng1 + (lng2 - lng1) * frac))
    last = coords[-1]
    sampled.append((float(last[0]), float(last[1])))
    return sampled


def validate_trip_service_area(
    pickup: Dict[str, Any], destination: Dict[str, Any]
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Validate pickup and destination lie within the same connected enabled cluster."""
    p_zone = validate_service_point(float(pickup["lat"]), float(pickup["lng"]), "pickup")
    d_zone = validate_service_point(float(destination["lat"]), float(destination["lng"]), "destination")
    if bool(current_app.config.get("SERVICE_AREA_ENFORCED", True)):
        if p_zone["cluster"] != d_zone["cluster"]:
            raise APIError(
                f"Direct trips between {p_zone['name']} and {d_zone['name']} are not supported yet "
                "because the route crosses unserviceable areas between these zones.",
                400,
                "ROUTE_OUTSIDE_SERVICE_AREA",
                details={"pickup_zone": p_zone["id"], "destination_zone": d_zone["id"]},
            )
    return p_zone, d_zone


def validate_route_geometry_coverage(
    pickup: Dict[str, Any],
    destination: Dict[str, Any],
    coordinates: Optional[List[List[float]]],
) -> None:
    """
    Verify every sampled point along the actual road route geometry remains inside
    the same enabled connected cluster as pickup and destination.
    """
    p_zone, _ = validate_trip_service_area(pickup, destination)
    if not bool(current_app.config.get("SERVICE_AREA_ENFORCED", True)):
        return
    if not coordinates or len(coordinates) < 2:
        coordinates = [
            [float(pickup["lat"]), float(pickup["lng"])],
            [float(destination["lat"]), float(destination["lng"])],
        ]
    required_cluster = p_zone["cluster"]
    for idx, (lat, lng) in enumerate(_sample_route_points(coordinates)):
        z = find_service_zone(lat, lng)
        if z is None or z["cluster"] != required_cluster:
            raise APIError(
                ROUTE_COVERAGE_ERROR_MESSAGE,
                400,
                "ROUTE_OUTSIDE_SERVICE_AREA",
                details={"waypoint_index": idx, "required_cluster": required_cluster},
            )
