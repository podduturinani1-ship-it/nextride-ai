"""Real-time GPS-verified driver dispatch service (10 km server-enforced radius)."""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from flask import current_app, has_app_context

from ..extensions import get_store
from ..models.constants import ACTIVE_STATUSES
from .fare_service import haversine_km

DEFAULT_MAX_DISPATCH_RADIUS_KM = 10.0
MAX_DISPATCH_RADIUS_KM = DEFAULT_MAX_DISPATCH_RADIUS_KM
DEFAULT_GPS_MAX_AGE_SECONDS = 120


def get_dispatch_radius_km() -> float:
    if has_app_context():
        try:
            return max(0.5, float(current_app.config.get("DISPATCH_RADIUS_KM", DEFAULT_MAX_DISPATCH_RADIUS_KM)))
        except (TypeError, ValueError):
            pass
    return DEFAULT_MAX_DISPATCH_RADIUS_KM


def get_gps_max_age_seconds() -> int:
    if has_app_context():
        try:
            return max(10, int(current_app.config.get("GPS_MAX_AGE_SECONDS", DEFAULT_GPS_MAX_AGE_SECONDS)))
        except (TypeError, ValueError):
            pass
    return DEFAULT_GPS_MAX_AGE_SECONDS


def evaluate_driver_gps(driver_doc: Optional[Dict[str, Any]], max_age_seconds: Optional[int] = None) -> Tuple[bool, str]:
    """Server-side check: require a fresh, non-simulated device GPS fix."""
    if not isinstance(driver_doc, dict):
        return False, "GPS_MISSING"
    loc = driver_doc.get("current_location")
    if not isinstance(loc, dict):
        return False, "GPS_MISSING"
    if loc.get("lat") is None or loc.get("lng") is None:
        return False, "GPS_MISSING"
    try:
        lat = float(loc["lat"])
        lng = float(loc["lng"])
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
            return False, "GPS_MISSING"
    except (TypeError, ValueError):
        return False, "GPS_MISSING"

    label = str(loc.get("label") or "").lower()
    if loc.get("source") != "gps" or "(simulated)" in label:
        return False, "GPS_NOT_VERIFIED"

    raw_ts = loc.get("updated_at")
    if not raw_ts:
        return False, "GPS_STALE"
    try:
        ts = datetime.fromisoformat(str(raw_ts).replace("Z", "+00:00"))
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        age = (datetime.now(timezone.utc) - ts).total_seconds()
    except ValueError:
        return False, "GPS_STALE"

    limit_s = get_gps_max_age_seconds() if max_age_seconds is None else int(max_age_seconds)
    if age < -30 or age > limit_s:
        return False, "GPS_STALE"
    return True, "OK"


def get_busy_driver_ids(store=None, exclude_booking_id: Optional[str] = None, exclude_parcel_id: Optional[str] = None) -> set:
    """Return IDs of drivers holding any active ride OR active parcel delivery."""
    repo = store if store is not None else get_store()
    busy = set()
    active_bookings = repo.bookings.find_many({"status": {"$in": list(ACTIVE_STATUSES)}}, limit=500)
    for b in active_bookings:
        if exclude_booking_id and b.get("_id") == exclude_booking_id:
            continue
        drv_id = b.get("assigned_driver_id")
        if drv_id and b.get("status") in ("assigned", "accepted", "in_progress"):
            busy.add(drv_id)
    active_parcels = repo.parcels.find_many(
        {"status": {"$in": ["accepted", "picked_up", "in_transit"]}}, limit=500
    )
    for p in active_parcels:
        if exclude_parcel_id and p.get("_id") == exclude_parcel_id:
            continue
        drv_id = p.get("assigned_driver_id")
        if drv_id:
            busy.add(drv_id)
    return busy


def check_driver_eligibility(
    driver_doc: Optional[Dict[str, Any]],
    pickup_lat: float,
    pickup_lng: float,
    *,
    category: Optional[str] = None,
    radius_km: Optional[float] = None,
    max_age_seconds: Optional[int] = None,
    excluded_driver_ids: Optional[set] = None,
    busy_driver_ids: Optional[set] = None,
) -> Tuple[bool, str, Optional[float]]:
    """
    Strictly validate real driver dispatch eligibility:
    - Registered & currently online
    - Matching vehicle category (when specified)
    - Not excluded and not busy with another active trip
    - Has a fresh, verified device GPS fix (`source == 'gps'`, non-simulated)
    - Within `radius_km` (default 10 km) of passenger pickup
    """
    if not isinstance(driver_doc, dict):
        return False, "DRIVER_NOT_FOUND", None
    if not driver_doc.get("is_online"):
        return False, "DRIVER_OFFLINE", None
    if category and driver_doc.get("vehicle_type") != category:
        return False, "VEHICLE_MISMATCH", None
    drv_id = driver_doc.get("_id")
    if excluded_driver_ids and drv_id in excluded_driver_ids:
        return False, "DRIVER_EXCLUDED", None
    if busy_driver_ids and drv_id in busy_driver_ids:
        return False, "DRIVER_BUSY", None

    gps_ok, gps_reason = evaluate_driver_gps(driver_doc, max_age_seconds=max_age_seconds)
    if not gps_ok:
        return False, gps_reason, None

    loc = driver_doc["current_location"]
    dist_km = haversine_km(float(pickup_lat), float(pickup_lng), float(loc["lat"]), float(loc["lng"]))
    max_r = get_dispatch_radius_km() if radius_km is None else float(radius_km)
    if dist_km > max_r:
        return False, "OUT_OF_DISPATCH_RADIUS", round(dist_km, 2)

    return True, "OK", round(dist_km, 2)


def find_eligible_drivers_for_pickup(
    category: str,
    pickup_lat: float,
    pickup_lng: float,
    *,
    excluded_driver_ids: Optional[List[str]] = None,
    radius_km: Optional[float] = None,
    max_age_seconds: Optional[int] = None,
) -> List[Tuple[float, Dict[str, Any]]]:
    """Return sorted (distance_km, driver_doc) pairs for all eligible real GPS drivers."""
    store = get_store()
    excluded = set(excluded_driver_ids or [])
    busy_ids = get_busy_driver_ids(store)
    query: Dict[str, Any] = {"is_online": True}
    if category:
        query["vehicle_type"] = category
    online_drivers = store.drivers.find_many(query, limit=300)

    eligible: List[Tuple[float, Dict[str, Any]]] = []
    for d in online_drivers:
        ok, _, dist_km = check_driver_eligibility(
            d,
            pickup_lat,
            pickup_lng,
            category=category,
            radius_km=radius_km,
            max_age_seconds=max_age_seconds,
            excluded_driver_ids=excluded,
            busy_driver_ids=busy_ids,
        )
        if ok and dist_km is not None:
            eligible.append((dist_km, d))

    eligible.sort(key=lambda item: item[0])
    return eligible


def find_candidate_driver(
    category: str,
    pickup_lat: float,
    pickup_lng: float,
    excluded_driver_ids: Optional[List[str]] = None,
    radius_km: Optional[float] = None,
) -> Optional[Dict[str, Any]]:
    """Return nearest eligible verified-GPS online free driver within radius_km, or None."""
    matches = find_eligible_drivers_for_pickup(
        category,
        pickup_lat,
        pickup_lng,
        excluded_driver_ids=excluded_driver_ids,
        radius_km=radius_km,
    )
    return matches[0][1] if matches else None


def count_eligible_live_drivers(
    category: str,
    pickup_lat: float,
    pickup_lng: float,
    radius_km: Optional[float] = None,
) -> int:
    """Truthful count of real, online, free, fresh-GPS drivers within dispatch radius."""
    return len(
        find_eligible_drivers_for_pickup(
            category, pickup_lat, pickup_lng, radius_km=radius_km
        )
    )
