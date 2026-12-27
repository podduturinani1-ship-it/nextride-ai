"""Optional development seed accounts for quick evaluation (Hyderabad service area)."""

import logging
from .extensions import get_store
from .models.schemas import utc_now_iso
from .repositories.store import DuplicateRecordError
from .services.auth_service import hash_password

logger = logging.getLogger(__name__)


def seed_demo_accounts() -> None:
    store = get_store()

    demo_passenger_email = "passenger@nextride.demo"
    if not store.users.find_one({"email": demo_passenger_email}):
        try:
            store.users.insert_one(
                {
                    "_id": "usr_demo_001",
                    "role": "passenger",
                    "name": "Aarav Sharma",
                    "email": demo_passenger_email,
                    "phone": "+91 98765 43210",
                    "password_hash": hash_password("DemoPass123"),
                    "saved_locations": [
                        {
                            "id": "loc_demo_home",
                            "label": "Home",
                            "address": "Banjara Hills Road No. 12, Hyderabad",
                            "lat": 17.4126,
                            "lng": 78.4482,
                        },
                        {
                            "id": "loc_demo_work",
                            "label": "Work",
                            "address": "HITEC City, Madhapur, Hyderabad",
                            "lat": 17.4488,
                            "lng": 78.3827,
                        },
                    ],
                    "created_at": utc_now_iso(),
                }
            )
            logger.info("Seeded demo passenger: %s", demo_passenger_email)
        except DuplicateRecordError:
            pass

    demo_drivers = [
        {
            "_id": "drv_demo_economy",
            "role": "driver",
            "name": "Rohan Verma",
            "email": "driver@nextride.demo",
            "phone": "+91 98111 22334",
            "password_hash": hash_password("DemoDriver123"),
            "vehicle_type": "economy",
            "vehicle_model": "Maruti Suzuki Dzire",
            "vehicle_plate": "TS-09-MJ-4021",
            "is_online": True,
            "current_location": {
                "lat": 17.4239,
                "lng": 78.4738,
                "label": "Somajiguda, Hyderabad (Simulated)",
                "updated_at": utc_now_iso(),
            },
            "rating": 4.9,
            "total_trips": 0,
            "total_earnings": 0.0,
            "created_at": utc_now_iso(),
        },
        {
            "_id": "drv_demo_auto",
            "role": "driver",
            "name": "Kiran Gowda",
            "email": "auto@nextride.demo",
            "phone": "+91 98222 33445",
            "password_hash": hash_password("DemoDriver123"),
            "vehicle_type": "auto",
            "vehicle_model": "Bajaj RE Auto",
            "vehicle_plate": "TS-08-AF-7712",
            "is_online": True,
            "current_location": {
                "lat": 17.4357,
                "lng": 78.4446,
                "label": "Ameerpet, Hyderabad (Simulated)",
                "updated_at": utc_now_iso(),
            },
            "rating": 4.7,
            "total_trips": 0,
            "total_earnings": 0.0,
            "created_at": utc_now_iso(),
        },
        {
            "_id": "drv_demo_bike",
            "role": "driver",
            "name": "Vikram Nair",
            "email": "bike@nextride.demo",
            "phone": "+91 98333 44556",
            "password_hash": hash_password("DemoDriver123"),
            "vehicle_type": "bike",
            "vehicle_model": "Honda Activa 6G",
            "vehicle_plate": "TS-07-NB-1988",
            "is_online": True,
            "current_location": {
                "lat": 17.4488,
                "lng": 78.3827,
                "label": "HITEC City, Hyderabad (Simulated)",
                "updated_at": utc_now_iso(),
            },
            "rating": 4.8,
            "total_trips": 0,
            "total_earnings": 0.0,
            "created_at": utc_now_iso(),
        },
        {
            "_id": "drv_demo_premium",
            "role": "driver",
            "name": "Meera Iyer",
            "email": "premium@nextride.demo",
            "phone": "+91 98444 55667",
            "password_hash": hash_password("DemoDriver123"),
            "vehicle_type": "premium",
            "vehicle_model": "Honda City ZX",
            "vehicle_plate": "TS-09-PR-9004",
            "is_online": True,
            "current_location": {
                "lat": 17.4126,
                "lng": 78.4482,
                "label": "Banjara Hills, Hyderabad (Simulated)",
                "updated_at": utc_now_iso(),
            },
            "rating": 4.95,
            "total_trips": 0,
            "total_earnings": 0.0,
            "created_at": utc_now_iso(),
        },
        # Hyderabad Metro-zone simulated drivers (Stage 2A)
        {
            "_id": "drv_hyd_bachupally_econ",
            "role": "driver",
            "name": "Srinivas Rao",
            "email": "hyd-firstmile@nextride.demo",
            "phone": "+91 90101 11223",
            "password_hash": hash_password("DemoDriver123"),
            "vehicle_type": "economy",
            "vehicle_model": "Hyundai Aura",
            "vehicle_plate": "TS-07-UB-2410",
            "is_online": True,
            "current_location": {
                "lat": 17.5142,
                "lng": 78.3685,
                "label": "Bachupally / Miyapur, Hyderabad (Simulated)",
                "updated_at": utc_now_iso(),
            },
            "rating": 4.88,
            "total_trips": 0,
            "total_earnings": 0.0,
            "created_at": utc_now_iso(),
        },
        {
            "_id": "drv_hyd_jbs_econ",
            "role": "driver",
            "name": "Arjun Reddy",
            "email": "hyd-lastmile@nextride.demo",
            "phone": "+91 90202 33445",
            "password_hash": hash_password("DemoDriver123"),
            "vehicle_type": "economy",
            "vehicle_model": "Maruti Ertiga",
            "vehicle_plate": "TS-09-UC-8891",
            "is_online": True,
            "current_location": {
                "lat": 17.4455,
                "lng": 78.4972,
                "label": "JBS Parade Ground, Hyderabad (Simulated)",
                "updated_at": utc_now_iso(),
            },
            "rating": 4.92,
            "total_trips": 0,
            "total_earnings": 0.0,
            "created_at": utc_now_iso(),
        },
        {
            "_id": "drv_hyd_miyapur_auto",
            "role": "driver",
            "name": "Mahesh Goud",
            "email": "hyd-auto@nextride.demo",
            "phone": "+91 90303 55667",
            "password_hash": hash_password("DemoDriver123"),
            "vehicle_type": "auto",
            "vehicle_model": "Piaggio Ape Auto",
            "vehicle_plate": "TS-08-FA-3192",
            "is_online": True,
            "current_location": {
                "lat": 17.4981,
                "lng": 78.3742,
                "label": "Miyapur Metro, Hyderabad (Simulated)",
                "updated_at": utc_now_iso(),
            },
            "rating": 4.78,
            "total_trips": 0,
            "total_earnings": 0.0,
            "created_at": utc_now_iso(),
        },
        # Hyderabad remote-corridor simulated driver near Patancheru Junction (Stage 2B)
        {
            "_id": "drv_hyd_patancheru_econ",
            "role": "driver",
            "name": "Deepak Yadav",
            "email": "ts-stage2@nextride.demo",
            "phone": "+91 90404 77889",
            "password_hash": hash_password("DemoDriver123"),
            "vehicle_type": "economy",
            "vehicle_model": "Suzuki Baleno",
            "vehicle_plate": "TS-15-UE-5520",
            "is_online": True,
            "current_location": {
                "lat": 17.5295,
                "lng": 78.2660,
                "label": "Patancheru Junction, Hyderabad (Simulated)",
                "updated_at": utc_now_iso(),
            },
            "rating": 4.86,
            "total_trips": 0,
            "total_earnings": 0.0,
            "created_at": utc_now_iso(),
        },
    ]

    for d in demo_drivers:
        # Keep seeded demo drivers strictly offline and marked as simulated so they never enter real dispatch.
        d["is_online"] = False
        d["rating"] = None
        if isinstance(d.get("current_location"), dict):
            d["current_location"]["source"] = "simulated"
        if not store.drivers.find_one({"email": d["email"]}):
            try:
                store.drivers.insert_one(d)
                logger.info("Seeded demo driver (%s): %s", d["vehicle_type"], d["email"])
            except DuplicateRecordError:
                pass
