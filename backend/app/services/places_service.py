"""Grounded Hyderabad place recommendations via OpenStreetMap Nominatim (no fabricated business data)."""

from typing import Any, Dict, List, Optional
from urllib.parse import quote_plus
from flask import current_app
import requests

from .fare_service import haversine_km
from .service_area import (
    DEFAULT_CENTER_LAT,
    DEFAULT_CENTER_LNG,
    get_service_area_config,
    is_within_service_area,
    validate_service_point,
)

CATEGORY_QUERIES: Dict[str, str] = {
    "restaurants": "restaurant",
    "food": "cafe bakery biryani",
    "attractions": "landmark park museum lake",
    "shopping": "shopping mall market",
    "entertainment": "cinema park museum",
    "nearby": "restaurant cafe attraction",
}

ATTRACTION_FALLBACK_TERMS: tuple[str, ...] = (
    "park Hyderabad",
    "museum Hyderabad",
    "lake Hyderabad",
    "Charminar Hyderabad",
    "Golconda Fort Hyderabad",
)

DATA_LIMITATIONS_NOTE = (
    "Names, areas, and coordinates come from OpenStreetMap Nominatim (Hyderabad only). "
    "Ratings, reviews, prices, and live opening hours are not available from this source."
)


def _maps_url(lat: float, lng: float, name: str) -> str:
    return f"https://www.google.com/maps/search/?api=1&query={quote_plus(f'{lat},{lng}')}"


def _short_name(item: Dict[str, Any]) -> str:
    name = str(item.get("name") or "").strip()
    if name:
        return name
    disp = str(item.get("display_name") or "").strip()
    return disp.split(",")[0].strip() if disp else "Place in Hyderabad"


def _area_label(item: Dict[str, Any]) -> str:
    addr = item.get("address") or {}
    parts = [
        addr.get("suburb") or addr.get("neighbourhood") or addr.get("road"),
        addr.get("city_district") or addr.get("city") or addr.get("town") or "Hyderabad",
    ]
    cleaned = [str(p).strip() for p in parts if p]
    return ", ".join(dict.fromkeys(cleaned))


def search_hyderabad_recommendations(
    category: str = "restaurants",
    query: Optional[str] = None,
    anchor_lat: Optional[float] = None,
    anchor_lng: Optional[float] = None,
    limit: int = 6,
) -> Dict[str, Any]:
    """
    Query real OpenStreetMap Nominatim places strictly inside Hyderabad's service bounds.
    Never invents businesses, ratings, reviews, prices, or opening hours.
    """
    cat = (category or "restaurants").strip().lower()
    if cat not in CATEGORY_QUERIES:
        cat = "nearby"

    ref_lat = DEFAULT_CENTER_LAT
    ref_lng = DEFAULT_CENTER_LNG
    if anchor_lat is not None and anchor_lng is not None:
        validate_service_point(float(anchor_lat), float(anchor_lng), "Reference location")
        ref_lat = float(anchor_lat)
        ref_lng = float(anchor_lng)

    user_q = (query or "").strip()
    search_term = f"{user_q} Hyderabad" if user_q else f"{CATEGORY_QUERIES[cat]} Hyderabad"
    # Bias tightly around anchor (~6 km viewbox) when near a ride/destination, else Hyderabad bounds
    if anchor_lat is not None and anchor_lng is not None:
        delta = 0.055
        viewbox = f"{ref_lng - delta:.5f},{ref_lat + delta:.5f},{ref_lng + delta:.5f},{ref_lat - delta:.5f}"
    else:
        b = get_service_area_config()["bounds"]
        viewbox = f"{b['min_lng']},{b['max_lat']},{b['max_lng']},{b['min_lat']}"

    max_results = max(1, min(10, int(limit)))
    base_url = current_app.config["NOMINATIM_BASE_URL"]
    headers = {"User-Agent": current_app.config["NOMINATIM_USER_AGENT"]}
    timeout = float(current_app.config.get("EXTERNAL_HTTP_TIMEOUT", 8))

    raw_items: List[Dict[str, Any]] = []
    search_error = False

    def _query_nominatim(q_text: str, box: str, req_limit: int) -> List[Dict[str, Any]]:
        resp = requests.get(
            f"{base_url}/search",
            params={
                "q": q_text,
                "format": "jsonv2",
                "addressdetails": 1,
                "limit": req_limit,
                "countrycodes": "in",
                "viewbox": box,
                "bounded": 1,
            },
            headers=headers,
            timeout=timeout,
        )
        resp.raise_for_status()
        data = resp.json()
        return data if isinstance(data, list) else []

    try:
        raw_items.extend(_query_nominatim(search_term, viewbox, max_results + 4))
        # Broaden sightseeing lookup cleanly inside Hyderabad bounds when narrow query returns too few hits
        if cat == "attractions" and not user_q and len(raw_items) < max_results:
            b = get_service_area_config()["bounds"]
            city_box = f"{b['min_lng']},{b['max_lat']},{b['max_lng']},{b['min_lat']}"
            for term in ATTRACTION_FALLBACK_TERMS:
                if len(raw_items) >= max_results + 6:
                    break
                raw_items.extend(_query_nominatim(term, city_box, 3))
    except Exception:
        if not raw_items:
            search_error = True

    if search_error:
        return {
            "places": [],
            "category": cat,
            "query": user_q or CATEGORY_QUERIES[cat],
            "source": "unavailable",
            "error": "Hyderabad place search is temporarily unavailable. Please try again.",
            "data_limitations": DATA_LIMITATIONS_NOTE,
            "reference_location": {"lat": round(ref_lat, 5), "lng": round(ref_lng, 5)},
        }

    GENERIC_NAMES = {"park", "museum", "lake", "temple", "restaurant", "cafe", "mall", "cinema", "market", "place in hyderabad"}
    places: List[Dict[str, Any]] = []
    seen = set()
    for item in raw_items:
        try:
            lat = round(float(item["lat"]), 6)
            lng = round(float(item["lon"]), 6)
        except (KeyError, TypeError, ValueError):
            continue
        if not is_within_service_area(lat, lng):
            continue
        name = _short_name(item)
        key = name.lower().strip()
        if key in GENERIC_NAMES or "(u/c)" in key or key in seen:
            continue
        seen.add(key)
        dist_km = round(haversine_km(ref_lat, ref_lng, lat, lng), 2)
        places.append(
            {
                "name": name,
                "area": _area_label(item),
                "category": cat,
                "place_type": str(item.get("type") or "").replace("_", " ") or None,
                "lat": lat,
                "lng": lng,
                "distance_km": dist_km,
                "maps_url": _maps_url(lat, lng, name),
                # Explicitly null — Nominatim does not provide these reliably
                "rating": None,
                "price_level": None,
                "opening_hours": None,
                "source": "openstreetmap_nominatim",
            }
        )
        if len(places) >= max_results:
            break

    places.sort(key=lambda p: p["distance_km"])
    return {
        "places": places,
        "category": cat,
        "query": user_q or CATEGORY_QUERIES[cat],
        "source": "openstreetmap_nominatim",
        "error": None,
        "data_limitations": DATA_LIMITATIONS_NOTE,
        "reference_location": {"lat": round(ref_lat, 5), "lng": round(ref_lng, 5)},
    }


def detect_recommendation_intent(text: str) -> Optional[str]:
    """Detect Hyderabad recommendation intent in English, Telugu, or Hindi keywords."""
    lower = (text or "").lower()
    checks = [
        ("restaurants", ("restaurant", "biryani", "dinner", "lunch", "dining", "రెస్టారెంట్", "భోజనం", "బిర్యానీ", "रेस्टोरेंट", "खाना", "बिरयानी")),
        ("food", ("food", "cafe", "coffee", "snack", "bakery", "eat", "కేఫ్", "కాఫీ", "ఆహారం", "कैफे", "कॉफी", "नाश्ता")),
        ("attractions", ("tourist", "attraction", "visit", "sightseeing", "temple", "fort", "lake", "charminar", "గోల్కొండ", "చార్మినార్", "పర్యాటక", "చూడవలసిన", "पर्यटन", "घूमने", "चारमीनार")),
        ("shopping", ("shopping", "mall", "market", "bazaar", "షాపింగ్", "మాల్", "మార్కెట్", "शॉपिंग", "मॉल", "बाज़ार")),
        ("entertainment", ("movie", "cinema", "park", "museum", "entertainment", "సినిమా", "పార్క్", "సంగ్రాహాలయం", "सिनेमा", "पार्क", "फिल्म")),
        ("nearby", ("nearby", "around me", "near my destination", "near pickup", "దగ్గరలో", "సమీపంలో", "आसपास", "नज़दीक")),
    ]
    for cat, keywords in checks:
        if any(kw in lower for kw in keywords):
            return cat
    return None
