"""Two-Stage Ride Allocation planner for remote destinations (Stage 2B)."""

from typing import Any, Dict, List, Optional, Tuple

from ..data.demand_zones import DEMAND_METADATA, INTERMEDIATE_DEMAND_ZONES
from ..extensions import get_store
from ..models.constants import ACTIVE_STATUSES, RIDE_CATEGORIES
from ..utils.errors import APIError
from .dispatch_service import (
    evaluate_driver_gps,
    get_busy_driver_ids,
    get_dispatch_radius_km,
)
from .fare_service import estimate_category_fare, haversine_km
from .location_service import get_route
from .service_area import validate_trip_service_area

# Configurable planning thresholds
MAX_DETOUR_RATIO = 1.45          # (leg1 + leg2) must be <= 1.45 * direct distance
MIN_LEG1_DISTANCE_KM = 1.2       # Avoid trivial first-leg splits
MIN_LEG2_DISTANCE_KM = 1.0       # Avoid trivial second-leg splits
MAX_STAGE2_DRIVER_RADIUS_KM = 10.0
REMOTE_SUPPLY_CHECK_RADIUS_KM = 10.0
TRANSFER_WAIT_MIN = float(DEMAND_METADATA["transfer_buffer_min"])


def _get_free_online_drivers(category: str) -> List[Dict[str, Any]]:
    """Return actual online, free, fresh verified-GPS drivers matching vehicle category."""
    store = get_store()
    online = store.drivers.find_many({"is_online": True, "vehicle_type": category})
    if not online:
        return []
    busy_ids = get_busy_driver_ids(store)
    eligible: List[Dict[str, Any]] = []
    for d in online:
        if d["_id"] in busy_ids:
            continue
        gps_ok, _ = evaluate_driver_gps(d)
        if not gps_ok:
            continue
        eligible.append(d)
    return eligible


def count_drivers_near(
    drivers: List[Dict[str, Any]], lat: float, lng: float, radius_km: float
) -> List[Dict[str, Any]]:
    """Filter free registered drivers within radius_km (excluding unlocated or far drivers)."""
    nearby = []
    for d in drivers:
        loc = d.get("current_location")
        if loc and "lat" in loc and "lng" in loc:
            dist = haversine_km(lat, lng, loc["lat"], loc["lng"])
            if dist <= radius_km:
                nearby.append((dist, d))
    nearby.sort(key=lambda item: item[0])
    return [d for _, d in nearby]


def find_distinct_driver_pair(
    category: str,
    pickup_lat: float,
    pickup_lng: float,
    hub_lat: float,
    hub_lng: float,
    excluded_ids: Optional[List[str]] = None,
) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]], int, int]:
    """
    Find two DISTINCT free online registered drivers:
    - Stage 1 driver near pickup
    - Stage 2 driver near the intermediate hub
    Never counts the same single driver for both overlapping commitments.
    """
    excluded = set(excluded_ids or [])
    free_drivers = [d for d in _get_free_online_drivers(category) if d["_id"] not in excluded]
    radius_km = get_dispatch_radius_km()
    s1_pool = count_drivers_near(free_drivers, pickup_lat, pickup_lng, radius_km)
    s2_pool = count_drivers_near(free_drivers, hub_lat, hub_lng, radius_km)

    if not s1_pool or not s2_pool:
        return (s1_pool[0] if s1_pool else None, s2_pool[0] if s2_pool else None, len(s1_pool), len(s2_pool))

    # Prefer picking Stage 2 from hub-closest driver first (harder constraint) then Stage 1 from remaining
    for d2 in s2_pool:
        for d1 in s1_pool:
            if d1["_id"] != d2["_id"]:
                return d1, d2, len(s1_pool), len(s2_pool)

    # Same single driver covered both zones — cannot commit one driver to two simultaneous legs
    return s1_pool[0], None, len(s1_pool), 0


def _estimate_road_leg(
    lat1: float, lng1: float, lat2: float, lng2: float, category: str, use_osrm: bool = True
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    if use_osrm:
        route = get_route(lat1, lng1, lat2, lng2)
    else:
        straight_km = haversine_km(lat1, lng1, lat2, lng2)
        approx_km = round(max(0.3, straight_km * 1.25), 2)
        approx_min = round(max(2.0, (approx_km / 26.0) * 60.0), 1)
        route = {
            "distance_km": approx_km,
            "duration_min": approx_min,
            "coordinates": [],
            "source": "straight_line_estimate",
            "is_fallback": True,
            "notice": "Approximate 1.25x Haversine estimate used during candidate ranking.",
        }
    cat_info = RIDE_CATEGORIES[category]
    adj_dur = max(route["duration_min"] * (26.0 / cat_info["avg_speed_kmh"]), 3.0)
    fare = estimate_category_fare(category, route["distance_km"], adj_dur)
    return route, fare


def plan_two_stage_journey(
    pickup: Dict[str, Any],
    destination: Dict[str, Any],
    road_category: str = "economy",
) -> Dict[str, Any]:
    """
    Evaluate whether a trip can/should be split across a safe intermediate demand zone.
    Always returns an honest Direct Ride option and explicit reason if unavailable.
    """
    category = (road_category or "economy").strip().lower()
    if category not in RIDE_CATEGORIES:
        category = "economy"

    p_lat, p_lng = float(pickup["lat"]), float(pickup["lng"])
    d_lat, d_lng = float(destination["lat"]), float(destination["lng"])
    validate_trip_service_area(pickup, destination)

    direct_straight = haversine_km(p_lat, p_lng, d_lat, d_lng)
    if direct_straight < 0.05:
        raise APIError(
            "Pickup and destination are too close. Please choose distinct locations.",
            400,
            "SAME_LOCATION",
        )

    direct_route, direct_fare = _estimate_road_leg(
        p_lat, p_lng, d_lat, d_lng, category, use_osrm=True
    )
    free_drivers = _get_free_online_drivers(category)
    dest_nearby_drivers = count_drivers_near(free_drivers, d_lat, d_lng, REMOTE_SUPPLY_CHECK_RADIUS_KM)

    direct_option = {
        "mode": "direct",
        "category": category,
        "category_name": RIDE_CATEGORIES[category]["name"],
        "distance_km": direct_route["distance_km"],
        "duration_min": direct_fare["duration_min"],
        "estimated_fare": direct_fare["estimated_fare"],
        "currency": "INR",
        "route": direct_route,
        "live_drivers_near_destination": len(dest_nearby_drivers),
        "is_estimate": True,
    }

    # Evaluate every safe intermediate demand zone
    candidates: List[Dict[str, Any]] = []
    rejected_summary: List[Dict[str, str]] = []
    direct_km_ref = max(direct_route["distance_km"], direct_straight * 1.15)

    for zone in INTERMEDIATE_DEMAND_ZONES:
        if not zone.get("is_safe_drop_point", False):
            rejected_summary.append({"zone": zone["name"], "reason": "Marked unsafe for drop-off"})
            continue

        z_lat, z_lng = zone["lat"], zone["lng"]
        leg1_straight = haversine_km(p_lat, p_lng, z_lat, z_lng)
        leg2_straight = haversine_km(z_lat, z_lng, d_lat, d_lng)

        if leg1_straight < MIN_LEG1_DISTANCE_KM or leg2_straight < MIN_LEG2_DISTANCE_KM:
            rejected_summary.append({"zone": zone["name"], "reason": "Too close to pickup or destination"})
            continue

        approx_total = (leg1_straight + leg2_straight) * 1.25
        if approx_total > direct_km_ref * MAX_DETOUR_RATIO:
            rejected_summary.append({"zone": zone["name"], "reason": "Excessive detour vs direct route"})
            continue

        d1, d2, s1_count, s2_count = find_distinct_driver_pair(
            category, p_lat, p_lng, z_lat, z_lng
        )
        if not d1:
            rejected_summary.append({"zone": zone["name"], "reason": "No free first-stage driver near pickup"})
            continue
        if not d2:
            rejected_summary.append(
                {"zone": zone["name"], "reason": "No distinct second-stage driver available near hub"}
            )
            continue

        l1_route, l1_fare = _estimate_road_leg(p_lat, p_lng, z_lat, z_lng, category, use_osrm=False)
        l2_route, l2_fare = _estimate_road_leg(z_lat, z_lng, d_lat, d_lng, category, use_osrm=False)

        combined_fare = l1_fare["estimated_fare"] + l2_fare["estimated_fare"]
        combined_time = round(l1_fare["duration_min"] + TRANSFER_WAIT_MIN + l2_fare["duration_min"])

        # Reject unreasonable combined fare (>1.6x direct)
        if combined_fare > direct_fare["estimated_fare"] * 1.65:
            rejected_summary.append({"zone": zone["name"], "reason": "Combined fare too high vs direct ride"})
            continue

        # Score balances cost, time, simulated demand opportunity, and real driver supply
        demand_bonus = float(zone["simulated_demand_score"]) * 40.0
        supply_bonus = min(s2_count, 3) * 12.0
        score = combined_fare + (combined_time * 1.4) - demand_bonus - supply_bonus

        candidates.append(
            {
                "zone": zone,
                "score": score,
                "s1_count": s1_count,
                "s2_count": s2_count,
            }
        )

    if not candidates:
        # Provide the most informative reason
        reasons = {r["reason"] for r in rejected_summary}
        if "No distinct second-stage driver available near hub" in reasons:
            unavail = (
                "No distinct second-stage driver is currently available near a suitable intermediate hub. "
                "To avoid leaving you stranded, Two-Stage Ride is unavailable right now — Direct Ride is offered instead."
            )
            code = "no_second_stage_driver"
        elif "No free first-stage driver near pickup" in reasons:
            unavail = "No free first-stage driver is currently online near your pickup."
            code = "no_first_stage_driver"
        else:
            unavail = (
                "No suitable intermediate transfer hub satisfies detour, safety, and driver-availability rules for this route. "
                "Direct Ride is recommended."
            )
            code = "no_suitable_hub"

        return {
            "pickup": pickup,
            "destination": destination,
            "direct": direct_option,
            "two_stage_available": False,
            "unavailable_code": code,
            "unavailable_reason": unavail,
            "two_stage_plan": None,
            "comparison": None,
            "rejected_candidates": rejected_summary[:5],
            "demand_metadata": DEMAND_METADATA,
        }

    # Refine the winning candidate with live OSRM road routing
    candidates.sort(key=lambda c: c["score"])
    best = candidates[0]
    zone = best["zone"]

    leg1_route, leg1_fare = _estimate_road_leg(
        p_lat, p_lng, zone["lat"], zone["lng"], category, use_osrm=True
    )
    leg2_route, leg2_fare = _estimate_road_leg(
        zone["lat"], zone["lng"], d_lat, d_lng, category, use_osrm=True
    )

    combined_fare = leg1_fare["estimated_fare"] + leg2_fare["estimated_fare"]
    combined_time = round(leg1_fare["duration_min"] + TRANSFER_WAIT_MIN + leg2_fare["duration_min"])
    combined_dist = round(leg1_route["distance_km"] + leg2_route["distance_km"], 2)

    cost_diff = combined_fare - direct_fare["estimated_fare"]
    time_diff = combined_time - direct_fare["duration_min"]

    plan = {
        "category": category,
        "category_name": RIDE_CATEGORIES[category]["name"],
        "intermediate_point": {
            "id": zone["id"],
            "name": zone["name"],
            "address": f"{zone['name']} (Transfer Hub)",
            "lat": zone["lat"],
            "lng": zone["lng"],
            "zone_type": zone["zone_type"],
            "safety_note": zone["safety_note"],
            "simulated_demand_score": zone["simulated_demand_score"],
            "demand_is_simulated": True,
        },
        "stage_1": {
            "label": f"Pickup → {zone['name']}",
            "pickup": pickup,
            "destination": {
                "address": f"{zone['name']} (Transfer Point — NOT final destination)",
                "lat": zone["lat"],
                "lng": zone["lng"],
            },
            "distance_km": leg1_route["distance_km"],
            "duration_min": leg1_fare["duration_min"],
            "estimated_fare": leg1_fare["estimated_fare"],
            "route": leg1_route,
            "live_available_drivers": best["s1_count"],
        },
        "stage_2": {
            "label": f"{zone['name']} → Final Destination",
            "pickup": {
                "address": f"{zone['name']} (Transfer Point)",
                "lat": zone["lat"],
                "lng": zone["lng"],
            },
            "destination": destination,
            "distance_km": leg2_route["distance_km"],
            "duration_min": leg2_fare["duration_min"],
            "estimated_fare": leg2_fare["estimated_fare"],
            "route": leg2_route,
            "live_available_drivers": best["s2_count"],
        },
        "transfer_wait_min": TRANSFER_WAIT_MIN,
        "combined_distance_km": combined_dist,
        "combined_fare": combined_fare,
        "combined_time_min": combined_time,
        "currency": "INR",
        "is_estimate": True,
        "second_driver_requires_explicit_accept": True,
    }

    return {
        "pickup": pickup,
        "destination": destination,
        "direct": direct_option,
        "two_stage_available": True,
        "unavailable_code": None,
        "unavailable_reason": None,
        "two_stage_plan": plan,
        "comparison": {
            "direct_fare": direct_fare["estimated_fare"],
            "direct_time_min": direct_fare["duration_min"],
            "two_stage_fare": combined_fare,
            "two_stage_time_min": combined_time,
            "cost_difference_inr": cost_diff,
            "time_difference_min": time_diff,
            "summary": (
                f"Two-Stage adds a transfer at {zone['name']} "
                f"(fare diff: {'+' if cost_diff > 0 else ''}₹{cost_diff}, "
                f"time diff: {'+' if time_diff > 0 else ''}{time_diff} min). "
                "Both drivers must explicitly accept before the split journey is confirmed."
            ),
            "disclaimer": (
                "Fares and travel times are prototype estimates. Demand-zone scores are simulated "
                "(not live demand). Driver counts reflect actual online registered accounts."
            ),
        },
        "rejected_candidates": rejected_summary[:4],
        "demand_metadata": DEMAND_METADATA,
    }
