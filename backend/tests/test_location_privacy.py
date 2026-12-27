"""Backend tests for mandatory verified GPS enforcement, location privacy, and authorization."""

from datetime import datetime, timedelta, timezone
import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app
from app.config import Config
from app.extensions import get_store


class LocationPrivacyTestConfig(Config):
    TESTING = True
    DEBUG = False
    SEED_DEMO_DATA = True
    ALLOW_IN_MEMORY_FALLBACK = True
    MONGO_URI = "mongodb://127.0.0.1:27099"
    GPS_MAX_AGE_SECONDS = 120


class LocationPrivacyTestCase(unittest.TestCase):
    def setUp(self):
        self.app = create_app(LocationPrivacyTestConfig)
        self.client = self.app.test_client()

    def _login(self, email, password, role):
        r = self.client.post(
            "/api/auth/login", json={"email": email, "password": password, "role": role}
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()["token"]

    def _hdr(self, token):
        return {"Authorization": f"Bearer {token}"}

    def _register_driver(self, email):
        reg = self.client.post(
            "/api/auth/register",
            json={
                "role": "driver",
                "name": "GPS Test Driver",
                "email": email,
                "phone": "+919000088877",
                "password": "Password123",
                "vehicle_type": "economy",
                "vehicle_model": "Maruti Dzire",
                "vehicle_plate": "TS-09-GP-1122",
            },
        )
        self.assertEqual(reg.status_code, 201)
        return reg.get_json()["token"], reg.get_json()["user"]["id"]

    def test_manual_and_simulated_sources_rejected_on_location_endpoint(self):
        d_tok, _ = self._register_driver("manual-reject@example.com")

        # Omitted source rejected
        r0 = self.client.put(
            "/api/drivers/location",
            json={"lat": 17.4200, "lng": 78.4500, "label": "Tapped pin"},
            headers=self._hdr(d_tok),
        )
        self.assertEqual(r0.status_code, 400)
        self.assertEqual(r0.get_json()["error"]["code"], "GPS_SOURCE_REQUIRED")

        # Manual source rejected
        r1 = self.client.put(
            "/api/drivers/location",
            json={"lat": 17.4200, "lng": 78.4500, "label": "Tapped pin", "source": "manual"},
            headers=self._hdr(d_tok),
        )
        self.assertEqual(r1.status_code, 400)
        self.assertEqual(r1.get_json()["error"]["code"], "GPS_SOURCE_REQUIRED")

        # Verified GPS accepted
        r2 = self.client.put(
            "/api/drivers/location",
            json={
                "lat": 17.4210,
                "lng": 78.4510,
                "label": "Somajiguda",
                "source": "gps",
                "accuracy_m": 12.4,
            },
            headers=self._hdr(d_tok),
        )
        self.assertEqual(r2.status_code, 200)
        loc = r2.get_json()["driver"]["current_location"]
        self.assertEqual(loc["source"], "gps")
        self.assertEqual(loc["accuracy_m"], 12.4)

    def test_availability_blocks_missing_simulated_and_stale_gps(self):
        d_tok, drv_id = self._register_driver("gps-gate@example.com")

        # 1. No GPS yet -> blocked with 409 GPS_REQUIRED
        no_gps = self.client.put(
            "/api/drivers/availability",
            json={"is_online": True},
            headers=self._hdr(d_tok),
        )
        self.assertEqual(no_gps.status_code, 409)
        self.assertEqual(no_gps.get_json()["error"]["code"], "GPS_REQUIRED")

        # 2. Simulated label cannot satisfy online requirement
        sim_tok = self._login("driver@nextride.demo", "DemoDriver123", "driver")
        self.client.put(
            "/api/drivers/availability", json={"is_online": False}, headers=self._hdr(sim_tok)
        )
        sim_online = self.client.put(
            "/api/drivers/availability", json={"is_online": True}, headers=self._hdr(sim_tok)
        )
        self.assertEqual(sim_online.status_code, 409)
        self.assertEqual(sim_online.get_json()["error"]["code"], "GPS_REQUIRED")

        # 3. Stale GPS (>120s old) blocked with 409 GPS_STALE
        old_ts = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
        get_store().drivers.update_one(
            {"_id": drv_id},
            {
                "$set": {
                    "current_location": {
                        "lat": 17.42,
                        "lng": 78.44,
                        "label": "Banjara Hills",
                        "source": "gps",
                        "updated_at": old_ts,
                    }
                }
            },
        )
        stale = self.client.put(
            "/api/drivers/availability",
            json={"is_online": True},
            headers=self._hdr(d_tok),
        )
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.get_json()["error"]["code"], "GPS_STALE")

        # 4. Fresh verified GPS fix -> allowed online!
        self.client.put(
            "/api/drivers/location",
            json={
                "lat": 17.42,
                "lng": 78.44,
                "label": "Banjara Hills",
                "source": "gps",
                "accuracy_m": 11.0,
            },
            headers=self._hdr(d_tok),
        )
        ok = self.client.put(
            "/api/drivers/availability",
            json={"is_online": True},
            headers=self._hdr(d_tok),
        )
        self.assertEqual(ok.status_code, 200)
        self.assertTrue(ok.get_json()["driver"]["is_online"])

    def test_driver_location_shared_only_during_active_ride_and_isolated_by_owner(self):
        p_tok = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        d_tok = self._login("auto@nextride.demo", "DemoDriver123", "driver")

        p2_tok = self.client.post(
            "/api/auth/register",
            json={
                "role": "passenger",
                "name": "Unrelated Rider",
                "email": "unrelated-loc@example.com",
                "phone": "+919000011223",
                "password": "Password123",
            },
        ).get_json()["token"]

        self.client.put(
            "/api/drivers/location",
            json={"lat": 17.4220, "lng": 78.4490, "label": "Ameerpet", "source": "gps", "accuracy_m": 9.0},
            headers=self._hdr(d_tok),
        )
        self.client.put(
            "/api/drivers/availability",
            json={"is_online": True},
            headers=self._hdr(d_tok),
        )

        bk = self.client.post(
            "/api/rides",
            json={
                "pickup": {"address": "Banjara Hills, Hyderabad", "lat": 17.4126, "lng": 78.4482},
                "destination": {"address": "HITEC City, Hyderabad", "lat": 17.4488, "lng": 78.3827},
                "category": "auto",
            },
            headers=self._hdr(p_tok),
        )
        self.assertEqual(bk.status_code, 201)
        bid = bk.get_json()["booking"]["id"]
        self.assertIsNone(bk.get_json()["booking"]["driver"])

        self.assertEqual(
            self.client.get(f"/api/rides/{bid}", headers=self._hdr(p2_tok)).status_code,
            403,
        )

        self.assertEqual(self.client.post(f"/api/rides/{bid}/accept", headers=self._hdr(d_tok)).status_code, 200)
        mid = self.client.get(f"/api/rides/{bid}", headers=self._hdr(p_tok)).get_json()["booking"]
        self.assertIsNotNone(mid["driver"]["current_location"])
        self.assertEqual(mid["driver"]["current_location"]["source"], "gps")

        self.assertEqual(self.client.post(f"/api/rides/{bid}/start", headers=self._hdr(d_tok)).status_code, 200)
        in_prog = self.client.get(f"/api/rides/{bid}", headers=self._hdr(p_tok)).get_json()["booking"]
        self.assertIsNotNone(in_prog["driver"]["current_location"])

        self.assertEqual(self.client.post(f"/api/rides/{bid}/complete", headers=self._hdr(d_tok)).status_code, 200)
        done = self.client.get(f"/api/rides/{bid}", headers=self._hdr(p_tok)).get_json()["booking"]
        self.assertIsNone(done["driver"]["current_location"])

    def test_cancelled_ride_stops_driver_location_sharing(self):
        p_tok = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        d_tok = self._login("bike@nextride.demo", "DemoDriver123", "driver")
        self.client.put(
            "/api/drivers/location",
            json={"lat": 17.4150, "lng": 78.4490, "label": "Banjara Hills", "source": "gps"},
            headers=self._hdr(d_tok),
        )
        self.client.put(
            "/api/drivers/availability",
            json={"is_online": True},
            headers=self._hdr(d_tok),
        )
        bk = self.client.post(
            "/api/rides",
            json={
                "pickup": {"address": "Banjara Hills, Hyderabad", "lat": 17.4126, "lng": 78.4482},
                "destination": {"address": "Ameerpet, Hyderabad", "lat": 17.4357, "lng": 78.4446},
                "category": "bike",
            },
            headers=self._hdr(p_tok),
        )
        bid = bk.get_json()["booking"]["id"]
        self.assertEqual(
            self.client.post(f"/api/rides/{bid}/accept", headers=self._hdr(d_tok)).status_code,
            200,
        )
        accepted = self.client.get(f"/api/rides/{bid}", headers=self._hdr(p_tok)).get_json()["booking"]
        self.assertIsNotNone(accepted["driver"]["current_location"])

        cancelled = self.client.post(
            f"/api/rides/{bid}/cancel",
            json={"reason": "No longer needed"},
            headers=self._hdr(p_tok),
        )
        self.assertEqual(cancelled.status_code, 200)
        self.assertIsNone(cancelled.get_json()["booking"]["driver"]["current_location"])


if __name__ == "__main__":
    unittest.main()
