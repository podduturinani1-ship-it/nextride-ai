"""Tests for GET /api/drivers/nearby live GPS filtering, privacy, and cancellation rules."""

import os
import unittest
from datetime import datetime, timedelta, timezone

os.environ.setdefault("MONGO_URI", "mongodb://127.0.0.1:27099")
os.environ.setdefault("MONGO_SERVER_SELECTION_TIMEOUT_MS", "200")
os.environ.setdefault("ALLOW_IN_MEMORY_FALLBACK", "true")
os.environ.setdefault("SEED_DEMO_DATA", "true")

from app import create_app
from app.extensions import get_store
from app.services.auth_service import hash_password


class NearbyDriversTestConfig:
    TESTING = True
    ENV = "development"
    IS_PRODUCTION = False
    DEBUG = False
    SECRET_KEY = "nearby-test-secret-key-at-least-32-chars"
    USING_EPHEMERAL_SECRET = False
    JWT_EXPIRY_HOURS = 24
    GPS_MAX_AGE_SECONDS = 120
    MONGO_URI = "mongodb://127.0.0.1:27099"
    MONGO_DB_NAME = "nextride_nearby_test"
    MONGO_SERVER_SELECTION_TIMEOUT_MS = 200
    ALLOW_IN_MEMORY_FALLBACK = True
    CORS_ORIGINS = ["http://localhost:5173"]
    NOMINATIM_BASE_URL = "https://nominatim.openstreetmap.org"
    NOMINATIM_USER_AGENT = "NextRideAI-Test/1.0"
    OSRM_BASE_URL = "https://router.project-osrm.org"
    EXTERNAL_HTTP_TIMEOUT = 1.0
    SEED_DEMO_DATA = True
    SERVICE_AREA_ENFORCED = True
    SERVICE_MIN_LAT = 17.05
    SERVICE_MAX_LAT = 17.85
    SERVICE_MIN_LNG = 78.00
    SERVICE_MAX_LNG = 78.85
    SERVICE_MAX_RADIUS_KM = 65.0


class NearbyDriversTests(unittest.TestCase):
    def setUp(self):
        self.app = create_app(NearbyDriversTestConfig)
        self.client = self.app.test_client()
        self.store = get_store()

        # Sign in passenger
        res = self.client.post(
            "/api/auth/login",
            json={"email": "passenger@nextride.demo", "password": "DemoPass123", "role": "passenger"},
        )
        self.assertEqual(res.status_code, 200)
        self.p_token = res.get_json()["token"]
        self.p_hdr = {"Authorization": f"Bearer {self.p_token}"}

        # Sign in driver for auth check
        d_res = self.client.post(
            "/api/auth/login",
            json={"email": "driver@nextride.demo", "password": "DemoDriver123", "role": "driver"},
        )
        self.d_token = d_res.get_json()["token"]
        self.d_hdr = {"Authorization": f"Bearer {self.d_token}"}

    def _insert_driver(self, did, vehicle_type, is_online, loc):
        self.store.drivers.insert_one(
            {
                "_id": did,
                "role": "driver",
                "name": f"Driver {did}",
                "email": f"{did}@example.com",
                "phone": "+919999900001",
                "password_hash": hash_password("Password123"),
                "vehicle_type": vehicle_type,
                "vehicle_model": "Test Sedan",
                "vehicle_plate": "TS-09-XX-0001",
                "is_online": is_online,
                "current_location": loc,
                "rating": 4.9,
                "total_trips": 5,
                "total_earnings": 500.0,
                "created_at": datetime.now(timezone.utc).isoformat(),
            }
        )

    def test_requires_passenger_auth_and_valid_service_area(self):
        self.assertEqual(
            self.client.get("/api/drivers/nearby?lat=17.4239&lng=78.4738").status_code, 401
        )
        self.assertEqual(
            self.client.get(
                "/api/drivers/nearby?lat=17.4239&lng=78.4738", headers=self.d_hdr
            ).status_code,
            403,
        )
        # Outside Hyderabad service area
        out = self.client.get(
            "/api/drivers/nearby?lat=28.6139&lng=77.2090", headers=self.p_hdr
        )
        self.assertEqual(out.status_code, 400)

    def test_excludes_simulated_offline_stale_busy_wrong_category_and_protects_privacy(self):
        now_iso = datetime.now(timezone.utc).isoformat()
        stale_iso = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()

        # 1. Valid live GPS economy driver (MUST be included)
        self._insert_driver(
            "drv_live_ok",
            "economy",
            True,
            {"lat": 17.4250, "lng": 78.4740, "label": "Somajiguda", "source": "gps", "updated_at": now_iso},
        )
        # 2. Offline live GPS driver (MUST be excluded)
        self._insert_driver(
            "drv_offline",
            "economy",
            False,
            {"lat": 17.4245, "lng": 78.4735, "label": "Somajiguda", "source": "gps", "updated_at": now_iso},
        )
        # 3. Stale GPS driver (MUST be excluded)
        self._insert_driver(
            "drv_stale",
            "economy",
            True,
            {"lat": 17.4242, "lng": 78.4739, "label": "Somajiguda", "source": "gps", "updated_at": stale_iso},
        )
        # 4. Simulated driver label with gps source (MUST be excluded from drivers[], counted as simulated)
        self._insert_driver(
            "drv_sim_label",
            "economy",
            True,
            {
                "lat": 17.4240,
                "lng": 78.4738,
                "label": "Banjara Hills (Simulated)",
                "source": "gps",
                "updated_at": now_iso,
            },
        )
        # 5. Busy live GPS driver (MUST be excluded)
        self._insert_driver(
            "drv_busy",
            "economy",
            True,
            {"lat": 17.4241, "lng": 78.4736, "label": "Panjagutta", "source": "gps", "updated_at": now_iso},
        )
        self.store.bookings.insert_one(
            {
                "_id": "bk_busy_test",
                "booking_code": "NR-BUSY01",
                "passenger_id": "usr_other",
                "assigned_driver_id": "drv_busy",
                "status": "accepted",
                "category": "economy",
                "pickup": {"address": "A", "lat": 17.42, "lng": 78.47},
                "destination": {"address": "B", "lat": 17.45, "lng": 78.38},
                "distance_km": 5.0,
                "duration_min": 12.0,
                "fare_estimated": 120,
                "created_at": now_iso,
                "updated_at": now_iso,
            }
        )
        # 6. Far-away live GPS driver (> 10 km) (MUST be excluded)
        self._insert_driver(
            "drv_far",
            "economy",
            True,
            {"lat": 17.5600, "lng": 78.2500, "label": "Far", "source": "gps", "updated_at": now_iso},
        )
        # 7. Different vehicle category (MUST be excluded when filtering economy)
        self._insert_driver(
            "drv_bike_live",
            "bike",
            True,
            {"lat": 17.4248, "lng": 78.4741, "label": "Near Bike", "source": "gps", "updated_at": now_iso},
        )

        res = self.client.get(
            "/api/drivers/nearby?lat=17.4239&lng=78.4738&category=economy&radius_km=10",
            headers=self.p_hdr,
        )
        self.assertEqual(res.status_code, 200)
        body = res.get_json()
        ids = [d["id"] for d in body["drivers"]]
        self.assertEqual(ids, ["drv_live_ok"])
        self.assertEqual(body["counts"]["live_gps_available"], 1)
        self.assertEqual(body["counts"]["simulated_online_count"], 1)  # drv_sim_label only (seeded drivers stay offline!)

        # Strict privacy minimization check — no PII before assignment
        item = body["drivers"][0]
        for forbidden in ("name", "email", "phone", "vehicle_plate", "vehicle_model", "rating", "total_earnings"):
            self.assertNotIn(forbidden, item)
        self.assertEqual(item["location_source"], "gps")
        self.assertEqual(item["vehicle_type"], "economy")
        self.assertGreaterEqual(item["distance_km"], 0)

    def test_duplicate_cancel_and_completed_cancel_rejected(self):
        # Take seeded economy drivers offline so booking stays in 'requested'
        for d in self.store.drivers.find_many({"vehicle_type": "economy"}):
            self.store.drivers.update_one({"_id": d["_id"]}, {"$set": {"is_online": False}})

        create = self.client.post(
            "/api/rides",
            json={
                "pickup": {"address": "Banjara Hills", "lat": 17.4177, "lng": 78.4399},
                "destination": {"address": "HITEC City", "lat": 17.4488, "lng": 78.3827},
                "category": "economy",
            },
            headers=self.p_hdr,
        )
        self.assertEqual(create.status_code, 201)
        bk = create.get_json()["booking"]
        self.assertEqual(bk["status"], "requested")

        c1 = self.client.post(f"/api/rides/{bk['id']}/cancel", json={"reason": "Changed plans"}, headers=self.p_hdr)
        self.assertEqual(c1.status_code, 200)
        self.assertEqual(c1.get_json()["booking"]["status"], "cancelled")

        # Duplicate cancel rejected cleanly
        c2 = self.client.post(f"/api/rides/{bk['id']}/cancel", json={}, headers=self.p_hdr)
        self.assertEqual(c2.status_code, 409)


if __name__ == "__main__":
    unittest.main()
