"""Hyderabad Metro Rail (HMRL) network dataset for Stage 2A prototype.

DATA SOURCE & LICENSING NOTE:
- Official HMRL static GTFS data is published at hmrl.co.in/open-data.html and
  data.telangana.gov.in under HMRL's open non-exclusive license requiring
  attribution: "Contains data provided by Hyderabad Metro Rail Ltd."
- This Stage 2A module stores the operational 57-station network (Red, Blue, and
  Green lines, 3 interchange hubs) with approximate corridor-aligned coordinates
  and published May 2025 distance-slab fares (Rs 11 - Rs 69).
- NO live timetable feed or live train-tracking API is connected. Travel times
  are estimated from inter-station distance, average speed, dwell time, and
  assumed waiting/transfer buffers.
"""

from typing import Dict, List

METRO_METADATA = {
    "network_name": "Hyderabad Metro Rail",
    "operator": "HMRL / L&T Metro Rail (Hyderabad) Ltd.",
    "attribution": "Contains network data derived from publicly published Hyderabad Metro Rail Ltd. (HMRL) route & fare slab information.",
    "data_source": "Static Stage 2A prototype dataset (no live GTFS feed connected)",
    "live_tracking_available": False,
    "fare_basis": "Configurable prototype estimate aligned to published May 2025 HMRL distance slabs (INR 11–69).",
    "time_basis": "Estimated from station-to-station distance (~34 km/h avg), 30s dwell/stop, 4 min wait, and 5 min interchange transfer.",
    "station_count": 56,
    "line_count": 3,
}

# Published May 2025 HMRL distance slabs (max_km, fare_inr)
METRO_FARE_SLABS = [
    (2.0, 11),
    (4.0, 17),
    (6.0, 28),
    (9.0, 37),
    (12.0, 47),
    (15.0, 51),
    (18.0, 56),
    (21.0, 61),
    (24.0, 65),
    (float("inf"), 69),
]

AVG_TRAIN_SPEED_KMH = 34.0
STATION_DWELL_MIN = 0.5
AVG_INITIAL_WAIT_MIN = 4.0
INTERCHANGE_TRANSFER_MIN = 5.0
TRACK_DISTANCE_FACTOR = 1.15  # Approximate track curvature vs straight-line

# (id, name, lat, lng)
_RED_STATIONS = [
    ("miyapur", "Miyapur", 17.4964, 78.3728),
    ("jntu_college", "JNTU College", 17.4986, 78.3887),
    ("kphb_colony", "KPHB Colony", 17.4937, 78.4017),
    ("kukatpally", "Kukatpally", 17.4849, 78.4114),
    ("balanagar", "Dr. B.R. Ambedkar Balanagar", 17.4754, 78.4237),
    ("moosapet", "Moosapet", 17.4682, 78.4319),
    ("bharat_nagar", "Bharat Nagar", 17.4631, 78.4375),
    ("erragadda", "Erragadda", 17.4567, 78.4423),
    ("esi_hospital", "ESI Hospital", 17.4488, 78.4437),
    ("sr_nagar", "S.R. Nagar", 17.4430, 78.4460),
    ("ameerpet", "Ameerpet", 17.4357, 78.4446),
    ("punjagutta", "Punjagutta", 17.4285, 78.4513),
    ("irrum_manzil", "Irrum Manzil", 17.4216, 78.4560),
    ("khairatabad", "Khairatabad", 17.4112, 78.4608),
    ("lakdi_ka_pul", "Lakdi-ka-pul", 17.4044, 78.4638),
    ("assembly", "Assembly", 17.3976, 78.4706),
    ("nampally", "Nampally", 17.3917, 78.4694),
    ("gandhi_bhavan", "Gandhi Bhavan", 17.3863, 78.4730),
    ("osmania_medical", "Osmania Medical College", 17.3822, 78.4795),
    ("mgbs", "MG Bus Station (MGBS)", 17.3782, 78.4847),
    ("malakpet", "Malakpet", 17.3752, 78.4945),
    ("new_market", "New Market", 17.3712, 78.5037),
    ("musarambagh", "Musarambagh", 17.3702, 78.5131),
    ("dilsukhnagar", "Dilsukhnagar", 17.3688, 78.5245),
    ("chaitanyapuri", "Chaitanyapuri", 17.3682, 78.5363),
    ("victoria_memorial", "Victoria Memorial", 17.3612, 78.5446),
    ("lb_nagar", "LB Nagar", 17.3497, 78.5484),
]

_BLUE_STATIONS = [
    ("nagole", "Nagole", 17.3906, 78.5594),
    ("uppal", "Uppal", 17.4017, 78.5600),
    ("stadium", "Stadium", 17.4050, 78.5445),
    ("ngri", "NGRI", 17.4126, 78.5432),
    ("habsiguda", "Habsiguda", 17.4204, 78.5403),
    ("tarnaka", "Tarnaka", 17.4281, 78.5326),
    ("mettuguda", "Mettuguda", 17.4342, 78.5194),
    ("secunderabad_east", "Secunderabad East", 17.4357, 78.5048),
    ("jbs", "JBS Parade Ground", 17.4426, 78.4979),
    ("paradise", "Paradise", 17.4437, 78.4871),
    ("rasoolpura", "Rasoolpura", 17.4433, 78.4774),
    ("prakash_nagar", "Prakash Nagar", 17.4443, 78.4665),
    ("begumpet", "Begumpet", 17.4375, 78.4567),
    ("ameerpet", "Ameerpet", 17.4357, 78.4446),
    ("madhura_nagar", "Madhura Nagar", 17.4368, 78.4357),
    ("yusufguda", "Yusufguda", 17.4351, 78.4264),
    ("road_no_5_jh", "Road No. 5 Jubilee Hills", 17.4293, 78.4221),
    ("jh_check_post", "Jubilee Hills Check Post", 17.4282, 78.4119),
    ("peddamma_gudi", "Peddamma Gudi", 17.4307, 78.4046),
    ("madhapur", "Madhapur", 17.4372, 78.3982),
    ("durgam_cheruvu", "Durgam Cheruvu", 17.4427, 78.3879),
    ("hitec_city", "HITEC City", 17.4488, 78.3827),
    ("raidurg", "Raidurg", 17.4422, 78.3772),
]

_GREEN_STATIONS = [
    ("jbs", "JBS Parade Ground", 17.4426, 78.4979),
    ("secunderabad_west", "Secunderabad West", 17.4335, 78.4981),
    ("gandhi_hospital", "Gandhi Hospital", 17.4256, 78.5015),
    ("musheerabad", "Musheerabad", 17.4193, 78.4998),
    ("rtc_x_roads", "RTC X Roads", 17.4068, 78.4969),
    ("chikkadpally", "Chikkadpally", 17.4008, 78.4944),
    ("narayanguda", "Narayanguda", 17.3941, 78.4906),
    ("sultan_bazar", "Sultan Bazar", 17.3863, 78.4876),
    ("mgbs", "MG Bus Station (MGBS)", 17.3782, 78.4847),
]

METRO_LINES: Dict[str, dict] = {
    "red": {
        "id": "red",
        "name": "Red Line",
        "color": "#DC2626",
        "terminals": ["Miyapur", "LB Nagar"],
        "station_ids": [s[0] for s in _RED_STATIONS],
    },
    "blue": {
        "id": "blue",
        "name": "Blue Line",
        "color": "#2563EB",
        "terminals": ["Nagole", "Raidurg"],
        "station_ids": [s[0] for s in _BLUE_STATIONS],
    },
    "green": {
        "id": "green",
        "name": "Green Line",
        "color": "#16A34A",
        "terminals": ["JBS Parade Ground", "MG Bus Station (MGBS)"],
        "station_ids": [s[0] for s in _GREEN_STATIONS],
    },
}


def _build_stations() -> Dict[str, dict]:
    stations: Dict[str, dict] = {}
    for line_id, entries in (
        ("red", _RED_STATIONS),
        ("blue", _BLUE_STATIONS),
        ("green", _GREEN_STATIONS),
    ):
        for sid, name, lat, lng in entries:
            if sid not in stations:
                stations[sid] = {
                    "id": sid,
                    "name": name,
                    "lat": lat,
                    "lng": lng,
                    "lines": [],
                    "is_interchange": False,
                }
            if line_id not in stations[sid]["lines"]:
                stations[sid]["lines"].append(line_id)
    for st in stations.values():
        st["is_interchange"] = len(st["lines"]) > 1
    return stations


METRO_STATIONS: Dict[str, dict] = _build_stations()
INTERCHANGE_IDS: List[str] = [
    sid for sid, st in METRO_STATIONS.items() if st["is_interchange"]
]
