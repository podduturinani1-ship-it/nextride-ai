"""Hyderabad Metro graph routing, fare slab calculation, and nearby station lookup."""

import heapq
from typing import Any, Dict, List, Optional, Tuple

from ..data.hyderabad_metro import (
    AVG_INITIAL_WAIT_MIN,
    AVG_TRAIN_SPEED_KMH,
    INTERCHANGE_IDS,
    INTERCHANGE_TRANSFER_MIN,
    METRO_FARE_SLABS,
    METRO_LINES,
    METRO_METADATA,
    METRO_STATIONS,
    STATION_DWELL_MIN,
    TRACK_DISTANCE_FACTOR,
)
from .fare_service import haversine_km


def _build_adjacency() -> Dict[str, List[Tuple[str, str, float, float]]]:
    """Graph edges: station_id -> [(neighbor_id, line_id, dist_km, run_min)]."""
    adj: Dict[str, List[Tuple[str, str, float, float]]] = {
        sid: [] for sid in METRO_STATIONS
    }
    for line_id, line in METRO_LINES.items():
        seq = line["station_ids"]
        for i in range(len(seq) - 1):
            a, b = seq[i], seq[i + 1]
            sa, sb = METRO_STATIONS[a], METRO_STATIONS[b]
            dist_km = max(0.5, haversine_km(sa["lat"], sa["lng"], sb["lat"], sb["lng"]) * TRACK_DISTANCE_FACTOR)
            run_min = (dist_km / AVG_TRAIN_SPEED_KMH) * 60.0 + STATION_DWELL_MIN
            adj[a].append((b, line_id, dist_km, run_min))
            adj[b].append((a, line_id, dist_km, run_min))
    return adj


_ADJACENCY = _build_adjacency()


def calculate_metro_fare(distance_km: float) -> int:
    """Estimate metro fare from published May 2025 HMRL distance slabs."""
    for max_km, fare in METRO_FARE_SLABS:
        if distance_km <= max_km:
            return fare
    return METRO_FARE_SLABS[-1][1]


def get_network_payload() -> Dict[str, Any]:
    return {
        "metadata": METRO_METADATA,
        "lines": list(METRO_LINES.values()),
        "stations": list(METRO_STATIONS.values()),
        "interchanges": [METRO_STATIONS[sid] for sid in INTERCHANGE_IDS],
    }


def find_nearby_stations(
    lat: float, lng: float, limit: int = 4, max_km: float = 22.0
) -> List[Dict[str, Any]]:
    candidates = []
    for st in METRO_STATIONS.values():
        d_km = haversine_km(lat, lng, st["lat"], st["lng"])
        if d_km <= max_km:
            candidates.append({**st, "straight_distance_km": round(d_km, 2)})
    candidates.sort(key=lambda item: item["straight_distance_km"])
    return candidates[:limit]


def find_metro_route(origin_id: str, dest_id: str) -> Optional[Dict[str, Any]]:
    """
    Dijkstra shortest-path over (station_id, active_line) minimizing estimated time
    plus interchange transfer penalties.
    """
    if origin_id not in METRO_STATIONS or dest_id not in METRO_STATIONS:
        return None
    if origin_id == dest_id:
        return None

    # Heap entries: (cost_min, station_id, line_id, dist_km, run_min, path_steps)
    heap: List[Tuple[float, str, Optional[str], float, float, List[Tuple[str, str]]]] = []
    best_cost: Dict[Tuple[str, Optional[str]], float] = {}

    for neighbor, line_id, d_km, r_min in _ADJACENCY[origin_id]:
        state = (neighbor, line_id)
        if r_min < best_cost.get(state, float("inf")):
            best_cost[state] = r_min
            heapq.heappush(heap, (r_min, neighbor, line_id, d_km, r_min, [(origin_id, line_id), (neighbor, line_id)]))

    best_result = None
    while heap:
        cost, current, curr_line, total_dist, total_run, path = heapq.heappop(heap)
        if cost > best_cost.get((current, curr_line), float("inf")):
            continue
        if current == dest_id:
            best_result = (total_dist, total_run, path)
            break

        for neighbor, next_line, d_km, r_min in _ADJACENCY[current]:
            transfer_penalty = INTERCHANGE_TRANSFER_MIN if next_line != curr_line else 0.0
            next_cost = cost + r_min + transfer_penalty
            state = (neighbor, next_line)
            if next_cost < best_cost.get(state, float("inf")):
                best_cost[state] = next_cost
                next_path = list(path) + [(neighbor, next_line)]
                heapq.heappush(
                    heap,
                    (
                        next_cost,
                        neighbor,
                        next_line,
                        total_dist + d_km,
                        total_run + r_min + transfer_penalty,
                        next_path,
                    ),
                )

    if not best_result:
        return None

    total_dist_km, total_run_min, raw_path = best_result

    # Group consecutive edges into line segments (Red / Blue / Green)
    segments: List[Dict[str, Any]] = []
    interchanges: List[Dict[str, Any]] = []

    curr_seg_line = raw_path[1][1]
    curr_seg_stations = [raw_path[0][0]]

    for i in range(1, len(raw_path)):
        sid, line_id = raw_path[i]
        if line_id != curr_seg_line:
            segments.append(_build_segment(curr_seg_line, curr_seg_stations))
            interchanges.append(METRO_STATIONS[curr_seg_stations[-1]])
            curr_seg_line = line_id
            curr_seg_stations = [curr_seg_stations[-1], sid]
        else:
            curr_seg_stations.append(sid)

    if len(curr_seg_stations) >= 2:
        segments.append(_build_segment(curr_seg_line, curr_seg_stations))

    travel_min = round(max(2.0, total_run_min), 1)
    wait_min = AVG_INITIAL_WAIT_MIN
    total_dist_km = round(total_dist_km, 2)
    fare_inr = calculate_metro_fare(total_dist_km)

    all_station_ids = []
    for seg in segments:
        for st in seg["stations"]:
            if not all_station_ids or all_station_ids[-1]["id"] != st["id"]:
                all_station_ids.append(st)

    return {
        "origin_station": METRO_STATIONS[origin_id],
        "destination_station": METRO_STATIONS[dest_id],
        "distance_km": total_dist_km,
        "travel_time_min": travel_min,
        "estimated_wait_min": wait_min,
        "interchange_transfer_min": len(interchanges) * INTERCHANGE_TRANSFER_MIN,
        "total_metro_time_min": round(travel_min + wait_min, 1),
        "interchange_count": len(interchanges),
        "interchanges": interchanges,
        "stops_count": max(1, len(all_station_ids) - 1),
        "fare_inr": fare_inr,
        "fare_is_estimate": True,
        "is_schematic_route": True,
        "segments": segments,
        "stations": all_station_ids,
    }


def _build_segment(line_id: str, station_ids: List[str]) -> Dict[str, Any]:
    line = METRO_LINES[line_id]
    stations = [METRO_STATIONS[sid] for sid in station_ids]
    coords = [[s["lat"], s["lng"]] for s in stations]
    return {
        "line_id": line_id,
        "line_name": line["name"],
        "color": line["color"],
        "from_station": stations[0]["name"],
        "to_station": stations[-1]["name"],
        "stops_count": max(1, len(stations) - 1),
        "stations": stations,
        "coordinates": coords,  # Schematic station-to-station polyline
    }
