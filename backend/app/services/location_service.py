"""OpenStreetMap Nominatim & OSRM proxy with Hyderabad bias, service-area checks, and caching."""

import time
import threading
from typing import Any, Dict, List, Tuple
from flask import current_app
import requests

from .fare_service import haversine_km
from .service_area import (
    SERVICE_AREA_ERROR_MESSAGE,
    TELANGANA_SEARCH_VIEWBOX,
    find_service_zone,
    get_service_area_config,
    is_within_service_area,
    validate_trip_service_area,
)

_cache_lock = threading.Lock()
_geocode_cache: Dict[str, Tuple[float, List[Dict[str, Any]]]] = {}
_route_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_CACHE_TTL_SECONDS = 300


def _get_cached(cache: Dict[str, Any], key: str):
    with _cache_lock:
        entry = cache.get(key)
        if not entry:
            return None
        ts, data = entry
        if time.time() - ts > _CACHE_TTL_SECONDS:
            cache.pop(key, None)
            return None
        return data


def _set_cached(cache: Dict[str, Any], key: str, value: Any):
    with _cache_lock:
        if len(cache) > 256:
            oldest = min(cache.items(), key=lambda item: item[1][0])[0]
            cache.pop(oldest, None)
        cache[key] = (time.time(), value)


def _format_nominatim_item(item: Dict[str, Any]) -> Dict[str, Any]:
    lat = round(float(item["lat"]), 6)
    lng = round(float(item["lon"]), 6)
    zone = find_service_zone(lat, lng)
    return {
        "display_name": item.get("display_name", ""),
        "short_name": _short_label(item),
        "lat": lat,
        "lng": lng,
        "type": item.get("type", ""),
        "in_service_area": zone is not None,
        "zone_id": zone["id"] if zone else None,
        "zone_name": zone["name"] if zone else None,
    }


def search_places(query: str, limit: int = 5) -> Dict[str, Any]:
    """
    Query Nominatim geocoding API biased to Hyderabad's service area.
    Returns `in_service_area` per item so unsupported locations (e.g. international
    or out-of-city queries) are transparently identified and rejected.
    """
    q = query.strip()
    if len(q) < 2:
        return {"results": [], "source": "nominatim", "error": None, "outside_only": False}

    cache_key = f"search_hyd:{q.lower()}:{limit}"
    cached = _get_cached(_geocode_cache, cache_key)
    if cached is not None:
        return {
            "results": cached,
            "source": "nominatim_cache",
            "error": None,
            "outside_only": bool(cached) and all(not r["in_service_area"] for r in cached),
        }

    base_url = current_app.config["NOMINATIM_BASE_URL"]
    headers = {"User-Agent": current_app.config["NOMINATIM_USER_AGENT"]}
    timeout = current_app.config["EXTERNAL_HTTP_TIMEOUT"]
    b = TELANGANA_SEARCH_VIEWBOX
    viewbox = f"{b['min_lng']},{b['max_lat']},{b['max_lng']},{b['min_lat']}"
    max_results = max(1, min(limit, 8))

    try:
        # 1. Search across Telangana first (landmarks, colleges, hospitals, stations, English/Telugu)
        resp = requests.get(
            f"{base_url}/search",
            params={
                "q": q,
                "format": "jsonv2",
                "addressdetails": 1,
                "limit": max_results,
                "countrycodes": "in",
                "viewbox": viewbox,
                "bounded": 1,
            },
            headers=headers,
            timeout=timeout,
        )
        resp.raise_for_status()
        items = resp.json()
        results = [_format_nominatim_item(item) for item in items]

        # 2. If nothing inside Hyderabad matched, check broadly ONLY so we can honestly
        # tell passengers their entered place is outside the service area.
        if not results:
            fallback_resp = requests.get(
                f"{base_url}/search",
                params={
                    "q": q,
                    "format": "jsonv2",
                    "addressdetails": 1,
                    "limit": min(3, max_results),
                },
                headers=headers,
                timeout=timeout,
            )
            fallback_resp.raise_for_status()
            results = [_format_nominatim_item(item) for item in fallback_resp.json()]

        # Sort in-area matches first
        results.sort(key=lambda r: (0 if r["in_service_area"] else 1))
        _set_cached(_geocode_cache, cache_key, results)
        return {
            "results": results,
            "source": "nominatim",
            "error": None,
            "outside_only": bool(results) and all(not r["in_service_area"] for r in results),
        }
    except Exception as exc:
        return {
            "results": [],
            "source": "unavailable",
            "error": f"Location search is temporarily unavailable ({type(exc).__name__}). Please try again.",
            "outside_only": False,
        }


def reverse_geocode(lat: float, lng: float) -> Dict[str, Any]:
    """Reverse geocode coordinates via Nominatim; never disguises raw coords as a street address."""
    in_area = is_within_service_area(lat, lng)
    cache_key = f"rev_v2:{lat:.4f}:{lng:.4f}"
    cached = _get_cached(_geocode_cache, cache_key)
    if cached is not None:
        return {
            "result": cached,
            "source": "nominatim_cache",
            "error": None if in_area else SERVICE_AREA_ERROR_MESSAGE,
        }

    base_url = current_app.config["NOMINATIM_BASE_URL"]
    headers = {"User-Agent": current_app.config["NOMINATIM_USER_AGENT"]}
    timeout = current_app.config["EXTERNAL_HTTP_TIMEOUT"]

    try:
        resp = requests.get(
            f"{base_url}/reverse",
            params={"lat": lat, "lon": lng, "format": "jsonv2", "zoom": 18},
            headers=headers,
            timeout=timeout,
        )
        resp.raise_for_status()
        data = resp.json()
        if "error" in data or not data.get("display_name"):
            raise ValueError(data.get("error", "No address found"))
        short_label = _short_label(data)
        result = {
            "display_name": data.get("display_name"),
            "short_name": short_label or data.get("display_name"),
            "lat": round(float(lat), 6),
            "lng": round(float(lng), 6),
            "address_found": True,
            "in_service_area": in_area,
        }
        _set_cached(_geocode_cache, cache_key, result)
        return {
            "result": result,
            "source": "nominatim",
            "error": None if in_area else SERVICE_AREA_ERROR_MESSAGE,
        }
    except Exception as exc:
        return {
            "result": {
                "display_name": "",
                "short_name": "",
                "lat": round(float(lat), 6),
                "lng": round(float(lng), 6),
                "address_found": False,
                "in_service_area": in_area,
            },
            "source": "unavailable",
            "error": (
                SERVICE_AREA_ERROR_MESSAGE
                if not in_area
                else f"Could not resolve a street address for this location ({type(exc).__name__}). Please enter your pickup address manually."
            ),
        }


def get_route(
    pickup_lat: float, pickup_lng: float, drop_lat: float, drop_lng: float
) -> Dict[str, Any]:
    """Fetch road route from OSRM after validating both points are inside Hyderabad service area."""
    validate_trip_service_area(
        {"lat": pickup_lat, "lng": pickup_lng}, {"lat": drop_lat, "lng": drop_lng}
    )

    cache_key = f"route:{pickup_lat:.4f},{pickup_lng:.4f}->{drop_lat:.4f},{drop_lng:.4f}"
    cached = _get_cached(_route_cache, cache_key)
    if cached is not None:
        return cached

    base_url = current_app.config["OSRM_BASE_URL"]
    timeout = current_app.config["EXTERNAL_HTTP_TIMEOUT"]
    url = f"{base_url}/route/v1/driving/{pickup_lng},{pickup_lat};{drop_lng},{drop_lat}"

    try:
        resp = requests.get(
            url,
            params={"overview": "full", "geometries": "geojson"},
            headers={"User-Agent": current_app.config["NOMINATIM_USER_AGENT"]},
            timeout=timeout,
        )
        resp.raise_for_status()
        data = resp.json()
        if data.get("code") != "Ok" or not data.get("routes"):
            raise ValueError("No route returned by OSRM")
        route = data["routes"][0]
        coords = [[round(pt[1], 6), round(pt[0], 6)] for pt in route["geometry"]["coordinates"]]
        payload = {
            "distance_km": round(float(route["distance"]) / 1000.0, 2),
            "duration_min": round(max(1.0, float(route["duration"]) / 60.0), 1),
            "coordinates": coords,
            "source": "osrm",
            "is_fallback": False,
            "notice": None,
        }
        _set_cached(_route_cache, cache_key, payload)
        return payload
    except Exception as exc:
        straight_km = haversine_km(pickup_lat, pickup_lng, drop_lat, drop_lng)
        approx_road_km = round(max(0.3, straight_km * 1.25), 2)
        approx_min = round(max(2.0, (approx_road_km / 26.0) * 60.0), 1)
        return {
            "distance_km": approx_road_km,
            "duration_min": approx_min,
            "coordinates": [],
            "source": "straight_line_estimate",
            "is_fallback": True,
            "notice": (
                f"Live road routing is temporarily unavailable ({type(exc).__name__}). "
                "Showing an approximate straight-line estimate."
            ),
        }


def _short_label(item: Dict[str, Any]) -> str:
    name = item.get("name")
    addr = item.get("address") or {}
    area = (
        addr.get("suburb")
        or addr.get("neighbourhood")
        or addr.get("city_district")
        or addr.get("city")
        or addr.get("town")
        or addr.get("state")
    )
    if name and area and name != area:
        return f"{name}, {area}"
    if name:
        return str(name)
    disp = str(item.get("display_name") or "")
    return ", ".join(disp.split(",")[:2]).strip()
