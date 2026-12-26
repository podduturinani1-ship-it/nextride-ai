"""Driver dispatch abstraction (Stage 1: simple simulated matching)."""

from typing import Any, Dict, List, Optional
from ..extensions import get_store
from ..models.constants import ACTIVE_STATUSES
from .fare_service import haversine_km


MAX_DISPATCH_RADIUS_KM = 50.0


def find_candidate_driver(
    category: str,
    pickup_lat: float,
    pickup_lng: float,
    excluded_driver_ids: Optional[List[str]] = None,
) -> Optional[Dict[str, Any]]:
    """
    Find an online, free driver matching the requested category within dispatch range.

    FUTURE EXTENSIBILITY NOTE:
    Stage 2B+ can swap this strategy for intelligent demand-aware dispatch
    or two-stage remote-destination allocation without changing the booking API contract.
    """
    store = get_store()
    excluded = set(excluded_driver_ids or [])

    online_drivers = store.drivers.find_many({"is_online": True, "vehicle_type": category})
    if not online_drivers:
        return None

    # Exclude drivers who already rejected this booking or have an active trip
    busy_driver_ids = set()
    active_bookings = store.bookings.find_many({"status": {"$in": list(ACTIVE_STATUSES)}})
    for b in active_bookings:
        if b.get("assigned_driver_id") and b.get("status") in (
            "assigned",
            "accepted",
            "in_progress",
        ):
            busy_driver_ids.add(b["assigned_driver_id"])

    candidates = []
    for d in online_drivers:
        if d["_id"] in excluded or d["_id"] in busy_driver_ids:
            continue
        loc = d.get("current_location")
        if loc and "lat" in loc and "lng" in loc:
            dist_km = haversine_km(pickup_lat, pickup_lng, loc["lat"], loc["lng"])
            if dist_km > MAX_DISPATCH_RADIUS_KM:
                continue
        candidates.append(d)

    if not candidates:
        return None

    # Sort by nearest known location when available; otherwise highest rating
    def sort_key(d: Dict[str, Any]):
        loc = d.get("current_location")
        if loc and "lat" in loc and "lng" in loc:
            return (0, haversine_km(pickup_lat, pickup_lng, loc["lat"], loc["lng"]))
        return (1, -float(d.get("rating", 4.5)))

    candidates.sort(key=sort_key)
    return candidates[0]
