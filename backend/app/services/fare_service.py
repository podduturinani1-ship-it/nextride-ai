"""Distance calculation and modular fare estimation service (Stage 1)."""

import math
from typing import Any, Dict, List
from ..models.constants import RIDE_CATEGORIES


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in kilometers between two WGS84 coordinates."""
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = (
        math.sin(dphi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    )
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def estimate_category_fare(
    category_id: str, distance_km: float, duration_min: float
) -> Dict[str, Any]:
    cat = RIDE_CATEGORIES[category_id]
    safe_distance = max(0.5, float(distance_km))
    safe_duration = max(2.0, float(duration_min))

    raw_fare = (
        cat["base_fare"]
        + safe_distance * cat["per_km_rate"]
        + safe_duration * cat["per_min_rate"]
    ) * cat["surge_multiplier"]
    fare = round(max(cat["min_fare"], raw_fare))

    eta_low, eta_high = cat["eta_range_min"]
    # Slight deterministic variation so UI reads naturally
    eta_min = eta_low + (1 if safe_distance > 8 else 0)
    eta_max = eta_high + (1 if safe_distance > 8 else 0)

    return {
        "id": cat["id"],
        "name": cat["name"],
        "description": cat["description"],
        "capacity": cat["capacity"],
        "estimated_fare": fare,
        "currency": "INR",
        "eta_min": eta_min,
        "eta_max": eta_max,
        "duration_min": max(3, round(safe_duration)),
        "distance_km": round(safe_distance, 2),
        "is_simulated_estimate": True,
        "fare_breakdown": {
            "base_fare": cat["base_fare"],
            "distance_charge": round(safe_distance * cat["per_km_rate"], 2),
            "time_charge": round(safe_duration * cat["per_min_rate"], 2),
            "minimum_fare": cat["min_fare"],
        },
    }


def estimate_all_categories(distance_km: float, duration_min: float) -> List[Dict[str, Any]]:
    results = []
    for cat_id, cat in RIDE_CATEGORIES.items():
        # Adjust trip duration slightly by vehicle average speed if caller supplied rough estimate
        cat_duration = max(duration_min * (26.0 / cat["avg_speed_kmh"]), 3.0)
        results.append(estimate_category_fare(cat_id, distance_km, cat_duration))
    return results
