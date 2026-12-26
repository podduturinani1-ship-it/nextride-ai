"""Prototype demand-zone catalog for Stage 2B Two-Stage Ride Allocation.

DATA TRANSPARENCY NOTE:
- All `simulated_demand_score` values (0.0 to 1.0) are STATIC PROTOTYPE ESTIMATES
  intended solely to demonstrate intermediate-point ranking.
- They do NOT represent live demand data or real-time booking heatmaps.
- Actual driver availability is queried separately from the live registered
  `drivers` collection at planning and booking time.
"""

DEMAND_METADATA = {
    "is_simulated": True,
    "source": "Static Stage 2B prototype zone scores (no live demand feed connected)",
    "score_explanation": (
        "Heuristic 0.0–1.0 index reflecting typical transit/commercial activity "
        "around major highway junctions (static configuration, not live demand)."
    ),
    "transfer_buffer_min": 5.0,
}

# Candidate intermediate hubs along Hyderabad outer/remote corridors
INTERMEDIATE_DEMAND_ZONES = [
    {
        "id": "zone_patancheru",
        "name": "Patancheru Junction",
        "lat": 17.5287,
        "lng": 78.2643,
        "zone_type": "highway_junction",
        "simulated_demand_score": 0.78,
        "is_safe_drop_point": True,
        "safety_note": "Well-lit NH65 town junction with bus bay and commercial shops.",
    },
    {
        "id": "zone_kompally",
        "name": "Kompally Main Junction",
        "lat": 17.5366,
        "lng": 78.4846,
        "zone_type": "commercial_hub",
        "simulated_demand_score": 0.82,
        "is_safe_drop_point": True,
        "safety_note": "Major NH44 commercial hub with active pickup bays.",
    },
    {
        "id": "zone_shamshabad_hub",
        "name": "Shamshabad Town Center",
        "lat": 17.2403,
        "lng": 78.4294,
        "zone_type": "transit_hub",
        "simulated_demand_score": 0.84,
        "is_safe_drop_point": True,
        "safety_note": "Busy airport-corridor town center with public lighting.",
    },
    {
        "id": "zone_uppal_ring",
        "name": "Uppal X Roads",
        "lat": 17.4017,
        "lng": 78.5600,
        "zone_type": "transit_hub",
        "simulated_demand_score": 0.88,
        "is_safe_drop_point": True,
        "safety_note": "Major eastern corridor junction beside Metro station.",
    },
    {
        "id": "zone_lb_nagar",
        "name": "LB Nagar Ring Road Junction",
        "lat": 17.3497,
        "lng": 78.5484,
        "zone_type": "transit_hub",
        "simulated_demand_score": 0.90,
        "is_safe_drop_point": True,
        "safety_note": "High-visibility transit hub with dedicated pickup areas.",
    },
    {
        "id": "zone_miyapur_x",
        "name": "Miyapur X Roads",
        "lat": 17.4964,
        "lng": 78.3728,
        "zone_type": "transit_hub",
        "simulated_demand_score": 0.89,
        "is_safe_drop_point": True,
        "safety_note": "Well-lit western corridor junction near Metro terminal.",
    },
    {
        "id": "zone_gachibowli",
        "name": "Gachibowli Circle",
        "lat": 17.4401,
        "lng": 78.3489,
        "zone_type": "commercial_hub",
        "simulated_demand_score": 0.92,
        "is_safe_drop_point": True,
        "safety_note": "Major IT hub intersection with continuous street lighting.",
    },
    {
        "id": "zone_rajendranagar",
        "name": "Rajendranagar Hub",
        "lat": 17.3188,
        "lng": 78.4011,
        "zone_type": "commercial_hub",
        "simulated_demand_score": 0.72,
        "is_safe_drop_point": True,
        "safety_note": "Main road junction serving southern suburbs.",
    },
]
