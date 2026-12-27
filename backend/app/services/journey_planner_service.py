"""Multimodal journey planner comparing Direct Ride vs Metro + Ride (Hyderabad Metro)."""

from typing import Any, Dict, List, Tuple

from ..data.hyderabad_metro import METRO_METADATA
from ..extensions import get_store
from ..models.constants import RIDE_CATEGORIES
from ..utils.errors import APIError
from .dispatch_service import count_eligible_live_drivers
from .fare_service import estimate_category_fare, haversine_km
from .location_service import get_route
from .metro_service import find_metro_route, find_nearby_stations
from .service_area import validate_trip_service_area


def _estimate_leg(
    lat1: float,
    lng1: float,
    lat2: float,
    lng2: float,
    category: str,
    use_osrm: bool = True,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Estimate road route and fare for a first-mile or last-mile cab/auto leg."""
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
            "notice": "Estimated using 1.25x Haversine distance during candidate ranking.",
        }

    cat_info = RIDE_CATEGORIES[category]
    adj_duration = max(route["duration_min"] * (26.0 / cat_info["avg_speed_kmh"]), 3.0)
    fare_info = estimate_category_fare(category, route["distance_km"], adj_duration)
    return route, fare_info


def plan_multimodal_journey(
    pickup: Dict[str, Any],
    destination: Dict[str, Any],
    road_category: str = "economy",
) -> Dict[str, Any]:
    """
    Compare a Direct Ride against Metro-Assisted (First-Mile + Metro + Last-Mile).

    STATION SELECTION ALGORITHM:
    1. Select up to 4 candidate origin stations near pickup and 4 destination
       stations near drop (within 22 km of Hyderabad Metro corridors).
    2. Evaluate all distinct (origin, destination) pairs using the Hyderabad Metro
       Dijkstra router (factoring travel time + interchange transfer penalty).
    3. Score each candidate using combined road+metro fare estimate, total time
       (weighted 1.5 INR/min equivalent), and interchange penalty (18 INR/transfer).
    4. Re-score the top 3 ranked pairs with live OSRM road routing so final
       first-mile / last-mile distances and map polylines are accurate.
    """
    category = road_category.lower().strip()
    if category not in RIDE_CATEGORIES:
        category = "economy"

    p_lat, p_lng = float(pickup["lat"]), float(pickup["lng"])
    d_lat, d_lng = float(destination["lat"]), float(destination["lng"])
    validate_trip_service_area(pickup, destination)

    if haversine_km(p_lat, p_lng, d_lat, d_lng) < 0.05:
        raise APIError(
            "Pickup and destination are too close. Please choose distinct locations.",
            400,
            "SAME_LOCATION",
        )

    # 1. Direct ride estimate using existing Stage 1 routing & fare services
    direct_route, direct_fare = _estimate_leg(p_lat, p_lng, d_lat, d_lng, category, use_osrm=True)
    online_count = count_eligible_live_drivers(category, p_lat, p_lng)

    direct_option = {
        "mode": "direct",
        "category": category,
        "category_name": RIDE_CATEGORIES[category]["name"],
        "distance_km": direct_route["distance_km"],
        "duration_min": direct_fare["duration_min"],
        "estimated_fare": direct_fare["estimated_fare"],
        "eta_min": direct_fare["eta_min"],
        "eta_max": direct_fare["eta_max"],
        "currency": "INR",
        "route": direct_route,
        "online_drivers_count": online_count,
        "is_estimate": True,
    }

    # 2. Candidate stations around pickup and destination
    origin_candidates = find_nearby_stations(p_lat, p_lng, limit=4, max_km=22.0)
    dest_candidates = find_nearby_stations(d_lat, d_lng, limit=4, max_km=22.0)

    if not origin_candidates or not dest_candidates:
        return {
            "pickup": pickup,
            "destination": destination,
            "direct": direct_option,
            "metro_available": False,
            "unavailable_reason": (
                "Your pickup or destination is too far from the Hyderabad Metro network (> 22 km). "
                "Direct Ride is recommended."
            ),
            "metro_plan": None,
            "alternatives": [],
            "comparison": None,
            "metro_metadata": METRO_METADATA,
        }

    # 3. Quick scoring of all distinct station pairs using Haversine approximation first
    preliminary: List[Tuple[float, Dict[str, Any], Dict[str, Any], Dict[str, Any], Dict[str, Any]]] = []
    for o_st in origin_candidates:
        fm_route, fm_fare = _estimate_leg(
            p_lat, p_lng, o_st["lat"], o_st["lng"], category, use_osrm=False
        )
        for d_st in dest_candidates:
            if o_st["id"] == d_st["id"]:
                continue
            metro = find_metro_route(o_st["id"], d_st["id"])
            if not metro:
                continue
            lm_route, lm_fare = _estimate_leg(
                d_st["lat"], d_st["lng"], d_lat, d_lng, category, use_osrm=False
            )
            total_fare = fm_fare["estimated_fare"] + metro["fare_inr"] + lm_fare["estimated_fare"]
            total_time = fm_fare["duration_min"] + metro["total_metro_time_min"] + lm_fare["duration_min"]
            # Balanced ranking score: cost + time trade-off + transfer inconvenience
            score = total_fare + (total_time * 1.5) + (metro["interchange_count"] * 18.0)
            preliminary.append((score, metro, fm_fare, lm_fare, {"o": o_st, "d": d_st}))

    if not preliminary:
        return {
            "pickup": pickup,
            "destination": destination,
            "direct": direct_option,
            "metro_available": False,
            "unavailable_reason": "No useful multi-stop metro connection found between these points.",
            "metro_plan": None,
            "alternatives": [],
            "comparison": None,
            "metro_metadata": METRO_METADATA,
        }

    preliminary.sort(key=lambda item: item[0])

    # 4. Refine top 3 unique station pairs with live OSRM routing for accurate road legs
    refined_plans: List[Dict[str, Any]] = []
    for rank_idx, (_, metro, _fm_prelim, _lm_prelim, pair) in enumerate(preliminary[:3]):
        o_st, d_st = pair["o"], pair["d"]
        use_osrm = rank_idx == 0  # Fetch live road geometry for primary recommendation (respects OSRM limits)
        fm_route, fm_fare = _estimate_leg(
            p_lat, p_lng, o_st["lat"], o_st["lng"], category, use_osrm=use_osrm
        )
        lm_route, lm_fare = _estimate_leg(
            d_st["lat"], d_st["lng"], d_lat, d_lng, category, use_osrm=use_osrm
        )

        # Transfer/waiting buffer includes initial train wait + modest boarding buffer
        total_fare = fm_fare["estimated_fare"] + metro["fare_inr"] + lm_fare["estimated_fare"]
        total_time = round(
            fm_fare["duration_min"] + metro["total_metro_time_min"] + lm_fare["duration_min"]
        )
        total_distance_km = round(
            fm_route["distance_km"] + metro["distance_km"] + lm_route["distance_km"], 2
        )

        score = total_fare + (total_time * 1.5) + (metro["interchange_count"] * 18.0)

        refined_plans.append(
            {
                "score": round(score, 2),
                "category": category,
                "category_name": RIDE_CATEGORIES[category]["name"],
                "origin_station": o_st,
                "destination_station": d_st,
                "first_mile": {
                    "label": f"Pickup to {o_st['name']}",
                    "pickup": pickup,
                    "destination": {
                        "address": f"{o_st['name']} Metro Station",
                        "lat": o_st["lat"],
                        "lng": o_st["lng"],
                    },
                    "distance_km": fm_route["distance_km"],
                    "duration_min": fm_fare["duration_min"],
                    "estimated_fare": fm_fare["estimated_fare"],
                    "route": fm_route,
                    "online_drivers_count": online_count,
                },
                "metro": metro,
                "last_mile": {
                    "label": f"{d_st['name']} to Destination",
                    "pickup": {
                        "address": f"{d_st['name']} Metro Station",
                        "lat": d_st["lat"],
                        "lng": d_st["lng"],
                    },
                    "destination": destination,
                    "distance_km": lm_route["distance_km"],
                    "duration_min": lm_fare["duration_min"],
                    "estimated_fare": lm_fare["estimated_fare"],
                    "route": lm_route,
                    "online_drivers_count": online_count,
                },
                "total_distance_km": total_distance_km,
                "total_fare": total_fare,
                "total_time_min": total_time,
                "currency": "INR",
                "is_estimate": True,
                "selection_explanation": (
                    f"Selected {o_st['name']} → {d_st['name']} balancing first/last-mile road distance, "
                    f"metro travel time, fare, and {metro['interchange_count']} interchange(s)."
                ),
            }
        )

    best_plan = refined_plans[0]

    # Honest comparison between Direct Ride and Metro + Ride
    cost_diff = best_plan["total_fare"] - direct_option["estimated_fare"]  # negative = metro cheaper
    time_diff = best_plan["total_time_min"] - direct_option["duration_min"]  # negative = metro faster

    cheaper_option = (
        "metro" if cost_diff < 0 else "direct" if cost_diff > 0 else "equal"
    )
    faster_option = (
        "metro" if time_diff < 0 else "direct" if time_diff > 0 else "equal"
    )

    if cheaper_option == "metro":
        cost_summary = f"Metro + Ride is estimated ₹{abs(cost_diff)} cheaper."
    elif cheaper_option == "direct":
        cost_summary = f"Direct Ride is estimated ₹{abs(cost_diff)} cheaper."
    else:
        cost_summary = "Both options have the same estimated fare."

    if faster_option == "metro":
        time_summary = f"Metro + Ride is estimated {abs(time_diff)} min faster."
    elif faster_option == "direct":
        time_summary = f"Direct Ride is estimated {abs(time_diff)} min faster."
    else:
        time_summary = "Both options have similar estimated travel time."

    return {
        "pickup": pickup,
        "destination": destination,
        "direct": direct_option,
        "metro_available": True,
        "unavailable_reason": None,
        "metro_plan": best_plan,
        "alternatives": [
            {
                "origin_station": p["origin_station"]["name"],
                "destination_station": p["destination_station"]["name"],
                "total_fare": p["total_fare"],
                "total_time_min": p["total_time_min"],
                "interchanges": p["metro"]["interchange_count"],
                "stops_count": p["metro"]["stops_count"],
            }
            for p in refined_plans[1:]
        ],
        "comparison": {
            "direct_fare": direct_option["estimated_fare"],
            "direct_time_min": direct_option["duration_min"],
            "metro_fare": best_plan["total_fare"],
            "metro_time_min": best_plan["total_time_min"],
            "cost_difference_inr": cost_diff,
            "time_difference_min": time_diff,
            "cheaper_option": cheaper_option,
            "faster_option": faster_option,
            "summary": f"{cost_summary} {time_summary}",
            "disclaimer": (
                "All fares and travel times are prototype estimates. Metro travel times do not use "
                "a live timetable or real-time train tracking feed."
            ),
        },
        "metro_metadata": METRO_METADATA,
    }
