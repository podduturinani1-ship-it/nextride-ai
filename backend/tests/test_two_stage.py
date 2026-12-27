"""Comprehensive backend tests for Stage 2B: Two-Stage Remote Destination Allocation."""

import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app
from app.config import Config


class TwoStageTestConfig(Config):
    TESTING = True
    DEBUG = False
    SEED_DEMO_DATA = True
    ALLOW_IN_MEMORY_FALLBACK = True
    MONGO_URI = "mongodb://127.0.0.1:27099"


class NextRideTwoStageTestCase(unittest.TestCase):
    def setUp(self):
        self.app = create_app(TwoStageTestConfig)
        self.client = self.app.test_client()

    def _login(self, email, password, role):
        r = self.client.post(
            "/api/auth/login", json={"email": email, "password": password, "role": role}
        )
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()["token"]

    def _hdr(self, token):
        return {"Authorization": f"Bearer {token}"}

    def _register_driver(self, email, lat, lng, category="economy"):
        reg = self.client.post(
            "/api/auth/register",
            json={
                "role": "driver",
                "name": f"Driver {email}",
                "email": email,
                "phone": "+919555500000",
                "password": "Password123",
                "vehicle_type": category,
                "vehicle_model": "Swift Dzire",
                "vehicle_plate": "TS-15-AA-0001",
            },
        )
        self.assertEqual(reg.status_code, 201)
        tok = reg.get_json()["token"]
        self.client.put(
            "/api/drivers/location",
            json={"lat": lat, "lng": lng, "label": "Hub", "source": "gps", "accuracy_m": 10.0},
            headers=self._hdr(tok),
        )
        self.client.put(
            "/api/drivers/availability", json={"is_online": True}, headers=self._hdr(tok)
        )
        return tok

    def test_zones_metadata_marks_demand_simulated(self):
        r = self.client.get("/api/two-stage/zones")
        self.assertEqual(r.status_code, 200)
        data = r.get_json()
        self.assertTrue(data["metadata"]["is_simulated"])
        self.assertGreaterEqual(len(data["zones"]), 5)

    def test_planning_feasible_and_infeasible_cases(self):
        miyapur = {"address": "Miyapur, Hyderabad", "lat": 17.4964, "lng": 78.3728}
        isnapur = {"address": "Isnapur, Telangana", "lat": 17.5390, "lng": 78.1878}

        # Bring two distinct drivers online with verified fresh GPS near pickup & Patancheru hub
        d1_tok = self._register_driver("ts-plan-s1@example.com", 17.5000, 78.3700)
        d2_tok = self._register_driver("ts-plan-s2@example.com", 17.5295, 78.2660)

        # Feasible route via Patancheru Junction
        plan_res = self.client.post(
            "/api/two-stage/plan",
            json={"pickup": miyapur, "destination": isnapur, "road_category": "economy"},
        )
        self.assertEqual(plan_res.status_code, 200, plan_res.get_json())
        p = plan_res.get_json()
        self.assertTrue(p["two_stage_available"])
        self.assertEqual(
            p["two_stage_plan"]["combined_fare"],
            p["two_stage_plan"]["stage_1"]["estimated_fare"]
            + p["two_stage_plan"]["stage_2"]["estimated_fare"],
        )
        self.assertTrue(p["two_stage_plan"]["intermediate_point"]["demand_is_simulated"])

        # Out-of-area route (Bengaluru) -> strictly rejected with 400 OUTSIDE_SERVICE_AREA
        blr = self.client.post(
            "/api/two-stage/plan",
            json={
                "pickup": {"address": "Indiranagar, Bengaluru", "lat": 12.9718, "lng": 77.6411},
                "destination": {"address": "MG Road, Bengaluru", "lat": 12.9756, "lng": 77.6066},
                "road_category": "economy",
            },
        )
        self.assertEqual(blr.status_code, 400)
        self.assertEqual(blr.get_json()["error"]["code"], "OUTSIDE_SERVICE_AREA")

        # No Stage 2 driver available (keep only s1 online)
        self.client.put("/api/drivers/availability", json={"is_online": False}, headers=self._hdr(d2_tok))

        only_one = self.client.post(
            "/api/two-stage/plan",
            json={"pickup": miyapur, "destination": isnapur, "road_category": "economy"},
        )
        self.assertEqual(only_one.status_code, 200)
        self.assertFalse(only_one.get_json()["two_stage_available"])

        # Take last driver offline too -> no first-stage driver
        self.client.put("/api/drivers/availability", json={"is_online": False}, headers=self._hdr(d1_tok))
        no_drv = self.client.post(
            "/api/two-stage/plan",
            json={"pickup": miyapur, "destination": isnapur, "road_category": "economy"},
        )
        self.assertFalse(no_drv.get_json()["two_stage_available"])

    def _bring_online_gps(self, token, lat, lng):
        self.client.put(
            "/api/drivers/location",
            json={"lat": lat, "lng": lng, "label": "Hyderabad Live GPS", "source": "gps", "accuracy_m": 10.0},
            headers=self._hdr(token),
        )
        self.client.put(
            "/api/drivers/availability", json={"is_online": True}, headers=self._hdr(token)
        )

    def test_full_two_stage_lifecycle_and_safety_guards(self):
        p_tok = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        d1_tok = self._login("hyd-firstmile@nextride.demo", "DemoDriver123", "driver")
        d2_tok = self._login("ts-stage2@nextride.demo", "DemoDriver123", "driver")
        self._bring_online_gps(d1_tok, 17.5000, 78.3700)
        self._bring_online_gps(d2_tok, 17.5295, 78.2660)

        miyapur = {"address": "Miyapur, Hyderabad", "lat": 17.4964, "lng": 78.3728}
        isnapur = {"address": "Isnapur, Telangana", "lat": 17.5390, "lng": 78.1878}

        created = self.client.post(
            "/api/two-stage/journeys",
            json={"pickup": miyapur, "destination": isnapur, "road_category": "economy"},
            headers=self._hdr(p_tok),
        )
        self.assertEqual(created.status_code, 201, created.get_json())
        j = created.get_json()["journey"]
        jid = j["id"]
        s1_id = j["stage_1_booking"]["id"]
        s2_id = j["stage_2_booking"]["id"]

        # CRITICAL: Two distinct drivers assigned, and NOT confirmed yet!
        self.assertNotEqual(j["stage_1_booking"]["driver"]["id"], j["stage_2_booking"]["driver"]["id"])
        self.assertFalse(j["is_confirmed"])

        # Map which token owns which leg
        s1_drv_id = j["stage_1_booking"]["driver"]["id"]
        tok_s1 = d1_tok if s1_drv_id == "drv_hyd_bachupally_econ" else d2_tok
        tok_s2 = d2_tok if tok_s1 == d1_tok else d1_tok

        # Duplicate active journey blocked
        dup = self.client.post(
            "/api/two-stage/journeys",
            json={"pickup": miyapur, "destination": isnapur, "road_category": "economy"},
            headers=self._hdr(p_tok),
        )
        self.assertEqual(dup.status_code, 409)

        # Stage 1 accepts ONLY -> still NOT confirmed!
        self.assertEqual(
            self.client.post(f"/api/rides/{s1_id}/accept", headers=self._hdr(tok_s1)).status_code, 200
        )
        mid = self.client.get(f"/api/two-stage/journeys/{jid}", headers=self._hdr(p_tok)).get_json()["journey"]
        self.assertFalse(mid["is_confirmed"])
        self.assertEqual(mid["status"], "awaiting_second_stage_driver")

        # SAFETY GUARD: Stage 1 CANNOT start before Stage 2 explicitly accepts!
        blocked_start = self.client.post(f"/api/rides/{s1_id}/start", headers=self._hdr(tok_s1))
        self.assertEqual(blocked_start.status_code, 409)

        # Stage 2 accepts -> NOW both_drivers_confirmed!
        self.assertEqual(
            self.client.post(f"/api/rides/{s2_id}/accept", headers=self._hdr(tok_s2)).status_code, 200
        )
        conf = self.client.get(f"/api/two-stage/journeys/{jid}", headers=self._hdr(p_tok)).get_json()["journey"]
        self.assertTrue(conf["is_confirmed"])
        self.assertEqual(conf["status"], "both_drivers_confirmed")

        # Stage 2 CANNOT start before Stage 1 finishes!
        premature_s2 = self.client.post(f"/api/rides/{s2_id}/start", headers=self._hdr(tok_s2))
        self.assertEqual(premature_s2.status_code, 409)

        # Stage 1 starts & completes -> double complete blocked
        self.assertEqual(
            self.client.post(f"/api/rides/{s1_id}/start", headers=self._hdr(tok_s1)).status_code, 200
        )
        self.assertEqual(
            self.client.post(f"/api/rides/{s1_id}/complete", headers=self._hdr(tok_s1)).status_code, 200
        )
        self.assertEqual(
            self.client.post(f"/api/rides/{s1_id}/complete", headers=self._hdr(tok_s1)).status_code, 409
        )

        # Passenger marks waiting at intermediate hub -> Stage 2 starts & completes!
        self.assertEqual(
            self.client.post(
                f"/api/two-stage/journeys/{jid}/mark-at-intermediate", headers=self._hdr(p_tok)
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(f"/api/rides/{s2_id}/start", headers=self._hdr(tok_s2)).status_code, 200
        )
        self.assertEqual(
            self.client.post(f"/api/rides/{s2_id}/complete", headers=self._hdr(tok_s2)).status_code, 200
        )

        done = self.client.get(f"/api/two-stage/journeys/{jid}", headers=self._hdr(p_tok)).get_json()["journey"]
        self.assertEqual(done["status"], "completed")

        # Earnings credited exactly ONCE per driver
        self.assertEqual(
            self.client.get("/api/drivers/earnings", headers=self._hdr(tok_s1)).get_json()["completed_rides"],
            1,
        )
        self.assertEqual(
            self.client.get("/api/drivers/earnings", headers=self._hdr(tok_s2)).get_json()["completed_rides"],
            1,
        )

    def test_stage2_cancel_midtrip_triggers_safe_fallback_and_blocks_drop(self):
        p_tok = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        d1_tok = self._login("hyd-firstmile@nextride.demo", "DemoDriver123", "driver")
        d2_tok = self._login("ts-stage2@nextride.demo", "DemoDriver123", "driver")
        self._bring_online_gps(d1_tok, 17.5000, 78.3700)
        self._bring_online_gps(d2_tok, 17.5295, 78.2660)

        created = self.client.post(
            "/api/two-stage/journeys",
            json={
                "pickup": {"address": "Miyapur, Hyderabad", "lat": 17.4964, "lng": 78.3728},
                "destination": {"address": "Isnapur, Telangana", "lat": 17.5390, "lng": 78.1878},
                "road_category": "economy",
            },
            headers=self._hdr(p_tok),
        )
        j = created.get_json()["journey"]
        jid = j["id"]
        s1_id = j["stage_1_booking"]["id"]
        s2_id = j["stage_2_booking"]["id"]
        s1_drv_id = j["stage_1_booking"]["driver"]["id"]
        tok_s1 = d1_tok if s1_drv_id == "drv_hyd_bachupally_econ" else d2_tok
        tok_s2 = d2_tok if tok_s1 == d1_tok else d1_tok

        # Both accept -> Stage 1 starts
        self.client.post(f"/api/rides/{s1_id}/accept", headers=self._hdr(tok_s1))
        self.client.post(f"/api/rides/{s2_id}/accept", headers=self._hdr(tok_s2))
        self.client.post(f"/api/rides/{s1_id}/start", headers=self._hdr(tok_s1))

        # Stage 2 driver cancels mid-trip!
        self.assertEqual(
            self.client.post(f"/api/rides/{s2_id}/cancel", headers=self._hdr(tok_s2)).status_code, 200
        )

        # Journey enters safe_fallback_required and is_confirmed=False
        alert = self.client.get(f"/api/two-stage/journeys/{jid}", headers=self._hdr(p_tok)).get_json()["journey"]
        self.assertEqual(alert["status"], "safe_fallback_required")
        self.assertFalse(alert["is_confirmed"])

        # SAFETY BLOCK: Stage 1 driver CANNOT drop passenger at intermediate hub!
        blocked_drop = self.client.post(f"/api/rides/{s1_id}/complete", headers=self._hdr(tok_s1))
        self.assertEqual(blocked_drop.status_code, 409)

        # Bring a replacement Stage 2 driver online near Patancheru and retry!
        rep_tok = self._register_driver("replacement@example.com", 17.5290, 78.2650)
        retried = self.client.post(
            f"/api/two-stage/journeys/{jid}/retry-second-stage", headers=self._hdr(p_tok)
        )
        self.assertEqual(retried.status_code, 200)
        retried_j = retried.get_json()["journey"]
        self.assertEqual(retried_j["status"], "awaiting_second_stage_driver")
        self.assertFalse(retried_j["is_confirmed"])
        # Same s2 booking ID reused (no duplicates!)
        self.assertEqual(retried_j["stage_2_booking"]["id"], s2_id)

        # Replacement explicitly accepts -> Stage 1 can now safely complete!
        self.assertEqual(
            self.client.post(f"/api/rides/{s2_id}/accept", headers=self._hdr(rep_tok)).status_code, 200
        )
        self.assertEqual(
            self.client.post(f"/api/rides/{s1_id}/complete", headers=self._hdr(tok_s1)).status_code, 200
        )

    def test_cross_passenger_isolation_and_cancellation(self):
        p_tok = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        d1_tok = self._login("hyd-firstmile@nextride.demo", "DemoDriver123", "driver")
        d2_tok = self._login("ts-stage2@nextride.demo", "DemoDriver123", "driver")
        self._bring_online_gps(d1_tok, 17.5000, 78.3700)
        self._bring_online_gps(d2_tok, 17.5295, 78.2660)
        p2 = self.client.post(
            "/api/auth/register",
            json={
                "role": "passenger",
                "name": "Other User",
                "email": "ts-other@example.com",
                "phone": "+919000012345",
                "password": "Password123",
            },
        ).get_json()["token"]

        created = self.client.post(
            "/api/two-stage/journeys",
            json={
                "pickup": {"address": "Miyapur, Hyderabad", "lat": 17.4964, "lng": 78.3728},
                "destination": {"address": "Isnapur, Telangana", "lat": 17.5390, "lng": 78.1878},
                "road_category": "economy",
            },
            headers=self._hdr(p_tok),
        )
        jid = created.get_json()["journey"]["id"]

        self.assertEqual(
            self.client.get(f"/api/two-stage/journeys/{jid}", headers=self._hdr(p2)).status_code, 403
        )
        self.assertEqual(
            self.client.post(f"/api/two-stage/journeys/{jid}/cancel", headers=self._hdr(p2)).status_code, 403
        )

        # Owner cancels -> cascades to both bookings
        c = self.client.post(
            f"/api/two-stage/journeys/{jid}/cancel",
            json={"reason": "Plan changed"},
            headers=self._hdr(p_tok),
        )
        self.assertEqual(c.status_code, 200)
        cj = c.get_json()["journey"]
        self.assertEqual(cj["status"], "cancelled")
        self.assertEqual(cj["stage_1_booking"]["status"], "cancelled")
        self.assertEqual(cj["stage_2_booking"]["status"], "cancelled")


if __name__ == "__main__":
    unittest.main()
