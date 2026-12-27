"""Automated integration tests for Stage 2A: Hyderabad Metro Multimodal Planning."""

import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app
from app.config import Config
from app.services.metro_service import find_metro_route


class MetroTestConfig(Config):
    TESTING = True
    DEBUG = False
    SEED_DEMO_DATA = True
    ALLOW_IN_MEMORY_FALLBACK = True
    MONGO_URI = "mongodb://127.0.0.1:27099"


class NextRideMetroTestCase(unittest.TestCase):
    def setUp(self):
        self.app = create_app(MetroTestConfig)
        self.client = self.app.test_client()

    def _login(self, email, password, role):
        resp = self.client.post(
            "/api/auth/login", json={"email": email, "password": password, "role": role}
        )
        self.assertEqual(resp.status_code, 200, resp.get_json())
        return resp.get_json()["token"]

    def _hdr(self, token):
        return {"Authorization": f"Bearer {token}"}

    def _bring_online_gps(self, token, lat, lng, label="Hyderabad Live GPS"):
        r1 = self.client.put(
            "/api/drivers/location",
            json={"lat": lat, "lng": lng, "label": label, "source": "gps", "accuracy_m": 10.0},
            headers=self._hdr(token),
        )
        self.assertEqual(r1.status_code, 200, r1.get_json())
        r2 = self.client.put(
            "/api/drivers/availability",
            json={"is_online": True},
            headers=self._hdr(token),
        )
        self.assertEqual(r2.status_code, 200, r2.get_json())

    def test_metro_network_and_interchanges(self):
        resp = self.client.get("/api/metro/network")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertEqual(len(data["lines"]), 3)
        self.assertEqual(len(data["stations"]), 56)
        interchange_ids = {s["id"] for s in data["interchanges"]}
        self.assertEqual(interchange_ids, {"ameerpet", "mgbs", "jbs"})
        self.assertFalse(data["metadata"]["live_tracking_available"])

    def test_metro_graph_connectivity_and_interchange_routing(self):
        # Same line (Red): Miyapur -> Ameerpet
        same_line = find_metro_route("miyapur", "ameerpet")
        self.assertIsNotNone(same_line)
        self.assertEqual(same_line["interchange_count"], 0)
        self.assertEqual(same_line["stops_count"], 10)

        # Cross line (Red -> Blue): Miyapur -> JBS Parade Ground via Ameerpet
        cross = find_metro_route("miyapur", "jbs")
        self.assertIsNotNone(cross)
        self.assertGreaterEqual(cross["interchange_count"], 1)
        self.assertIn("Ameerpet", [s["name"] for s in cross["interchanges"]])
        self.assertGreater(cross["fare_inr"], 0)
        self.assertTrue(cross["is_schematic_route"])

    def test_multimodal_planner_bachupally_to_jbs_and_out_of_area(self):
        bachupally = {"address": "Bachupally, Hyderabad", "lat": 17.5449, "lng": 78.3845}
        jbs = {"address": "JBS Bus Stop, Secunderabad", "lat": 17.4429, "lng": 78.4979}

        resp = self.client.post(
            "/api/metro/plan",
            json={"pickup": bachupally, "destination": jbs, "road_category": "economy"},
        )
        self.assertEqual(resp.status_code, 200, resp.get_json())
        data = resp.get_json()
        self.assertTrue(data["metro_available"])
        self.assertIsNotNone(data["metro_plan"])
        self.assertIsNotNone(data["comparison"])
        self.assertEqual(
            data["metro_plan"]["total_fare"],
            data["metro_plan"]["first_mile"]["estimated_fare"]
            + data["metro_plan"]["metro"]["fare_inr"]
            + data["metro_plan"]["last_mile"]["estimated_fare"],
        )

        # Out-of-coverage location (Bengaluru) is strictly rejected by service-area guard (400)
        blr = self.client.post(
            "/api/metro/plan",
            json={
                "pickup": {"address": "Indiranagar, Bengaluru", "lat": 12.9718, "lng": 77.6411},
                "destination": {"address": "MG Road, Bengaluru", "lat": 12.9756, "lng": 77.6066},
                "road_category": "economy",
            },
        )
        self.assertEqual(blr.status_code, 400)
        self.assertEqual(blr.get_json()["error"]["code"], "OUTSIDE_SERVICE_AREA")

    def test_complete_multimodal_journey_lifecycle(self):
        p_tok = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        fm_drv_tok = self._login("hyd-firstmile@nextride.demo", "DemoDriver123", "driver")
        lm_drv_tok = self._login("hyd-lastmile@nextride.demo", "DemoDriver123", "driver")
        self._bring_online_gps(fm_drv_tok, 17.5200, 78.3700, "Bachupally")
        self._bring_online_gps(lm_drv_tok, 17.4455, 78.4972, "JBS Parade Ground")

        bachupally = {"address": "Bachupally, Hyderabad", "lat": 17.5280, "lng": 78.3740}
        sec_drop = {"address": "Marredpally, Secunderabad", "lat": 17.4502, "lng": 78.5045}

        # 1. Create Metro + Ride journey -> first-mile ride starts honestly in awaiting_first_mile_driver
        create = self.client.post(
            "/api/journeys",
            json={"pickup": bachupally, "destination": sec_drop, "road_category": "economy"},
            headers=self._hdr(p_tok),
        )
        self.assertEqual(create.status_code, 201, create.get_json())
        j = create.get_json()["journey"]
        jid = j["id"]
        fm_id = j["first_mile_booking"]["id"]
        self.assertEqual(j["status"], "awaiting_first_mile_driver")
        self.assertEqual(j["first_mile_booking"]["trip_type"], "metro_first_mile")

        # Cannot start metro before first-mile completes
        premature = self.client.post(
            f"/api/journeys/{jid}/start-metro", headers=self._hdr(p_tok)
        )
        self.assertEqual(premature.status_code, 409)

        # 2. First-mile driver accepts -> starts -> completes
        self.assertEqual(
            self.client.post(f"/api/rides/{fm_id}/accept", headers=self._hdr(fm_drv_tok)).status_code, 200
        )
        self.assertEqual(
            self.client.post(f"/api/rides/{fm_id}/start", headers=self._hdr(fm_drv_tok)).status_code, 200
        )
        self.assertEqual(
            self.client.post(f"/api/rides/{fm_id}/complete", headers=self._hdr(fm_drv_tok)).status_code, 200
        )

        # Journey auto-syncs to awaiting_metro_journey
        j_state = self.client.get(f"/api/journeys/{jid}", headers=self._hdr(p_tok)).get_json()["journey"]
        self.assertEqual(j_state["status"], "awaiting_metro_journey")

        # 3. Passenger boards metro
        boarded = self.client.post(
            f"/api/journeys/{jid}/start-metro", headers=self._hdr(p_tok)
        )
        self.assertEqual(boarded.status_code, 200)
        self.assertEqual(boarded.get_json()["journey"]["status"], "metro_in_progress")

        # 4. Passenger shares GPS close to destination station -> approaching_destination_station
        dest_st = j["plan"]["destination_station"]
        gps = self.client.post(
            f"/api/journeys/{jid}/location",
            json={"lat": dest_st["lat"] + 0.004, "lng": dest_st["lng"] + 0.004},
            headers=self._hdr(p_tok),
        )
        self.assertEqual(gps.status_code, 200)
        self.assertEqual(gps.get_json()["journey"]["status"], "approaching_destination_station")

        # 5. Request last-mile driver -> honestly stays awaiting_last_mile_driver until driver accepts
        lm_req = self.client.post(
            f"/api/journeys/{jid}/request-last-mile", headers=self._hdr(p_tok)
        )
        self.assertEqual(lm_req.status_code, 200, lm_req.get_json())
        lm_j = lm_req.get_json()["journey"]
        self.assertEqual(lm_j["status"], "awaiting_last_mile_driver")
        lm_id = lm_j["last_mile_booking"]["id"]

        # 6. Last-mile driver explicitly accepts -> starts -> completes -> journey completed!
        self.assertEqual(
            self.client.post(f"/api/rides/{lm_id}/accept", headers=self._hdr(lm_drv_tok)).status_code, 200
        )
        self.assertEqual(
            self.client.post(f"/api/rides/{lm_id}/start", headers=self._hdr(lm_drv_tok)).status_code, 200
        )
        self.assertEqual(
            self.client.post(f"/api/rides/{lm_id}/complete", headers=self._hdr(lm_drv_tok)).status_code, 200
        )

        final_j = self.client.get(f"/api/journeys/{jid}", headers=self._hdr(p_tok)).get_json()["journey"]
        self.assertEqual(final_j["status"], "completed")

    def test_manual_arrival_fallback_and_unavailable_last_mile_driver(self):
        p_tok = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        fm_drv_tok = self._login("hyd-firstmile@nextride.demo", "DemoDriver123", "driver")
        lm_drv_tok = self._login("hyd-lastmile@nextride.demo", "DemoDriver123", "driver")
        self._bring_online_gps(fm_drv_tok, 17.5200, 78.3700, "Bachupally")

        create = self.client.post(
            "/api/journeys",
            json={
                "pickup": {"address": "Bachupally", "lat": 17.5280, "lng": 78.3740},
                "destination": {"address": "Secunderabad", "lat": 17.4480, "lng": 78.5040},
                "road_category": "economy",
            },
            headers=self._hdr(p_tok),
        )
        jid = create.get_json()["journey"]["id"]
        fm_id = create.get_json()["journey"]["first_mile_booking"]["id"]

        # Complete first mile -> board metro -> manual arrival confirmation
        self.client.post(f"/api/rides/{fm_id}/accept", headers=self._hdr(fm_drv_tok))
        self.client.post(f"/api/rides/{fm_id}/start", headers=self._hdr(fm_drv_tok))
        self.client.post(f"/api/rides/{fm_id}/complete", headers=self._hdr(fm_drv_tok))
        self.client.post(f"/api/journeys/{jid}/start-metro", headers=self._hdr(p_tok))

        arr = self.client.post(f"/api/journeys/{jid}/arrived-station", headers=self._hdr(p_tok))
        self.assertEqual(arr.status_code, 200)
        self.assertEqual(arr.get_json()["journey"]["status"], "approaching_destination_station")
        self.assertTrue(arr.get_json()["journey"]["metro_tracking"]["manual_arrival_confirmed"])

        # Put first-mile driver offline so NO Hyderabad economy driver is online
        self.client.put(
            "/api/drivers/availability",
            json={"is_online": False},
            headers=self._hdr(fm_drv_tok),
        )

        # Request last-mile -> must honestly stay awaiting_last_mile_driver (no fake confirmation!)
        lm_wait = self.client.post(
            f"/api/journeys/{jid}/request-last-mile", headers=self._hdr(p_tok)
        )
        self.assertEqual(lm_wait.status_code, 200)
        self.assertEqual(lm_wait.get_json()["journey"]["status"], "awaiting_last_mile_driver")
        self.assertIsNone(lm_wait.get_json()["journey"]["last_mile_booking"]["driver"])
        lm_id = lm_wait.get_json()["journey"]["last_mile_booking"]["id"]

        # Bring last-mile driver online with fresh GPS -> sees open request and accepts explicitly
        self._bring_online_gps(lm_drv_tok, 17.4455, 78.4972, "JBS Parade Ground, Hyderabad")
        lm_reqs = self.client.get("/api/drivers/requests", headers=self._hdr(lm_drv_tok))
        self.assertTrue(any(r["id"] == lm_id for r in lm_reqs.get_json()["incoming_requests"]))
        self.assertEqual(
            self.client.post(f"/api/rides/{lm_id}/accept", headers=self._hdr(lm_drv_tok)).status_code,
            200,
        )
        lm_after = self.client.get(f"/api/journeys/{jid}", headers=self._hdr(p_tok)).get_json()["journey"]
        self.assertEqual(lm_after["status"], "last_mile_assigned")

    def test_journey_cancellation_cascades_to_first_mile(self):
        p_tok = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        fm_drv_tok = self._login("hyd-firstmile@nextride.demo", "DemoDriver123", "driver")
        self._bring_online_gps(fm_drv_tok, 17.5200, 78.3700, "Bachupally")

        create = self.client.post(
            "/api/journeys",
            json={
                "pickup": {"address": "Bachupally", "lat": 17.5280, "lng": 78.3740},
                "destination": {"address": "Secunderabad", "lat": 17.4480, "lng": 78.5040},
                "road_category": "economy",
            },
            headers=self._hdr(p_tok),
        )
        jid = create.get_json()["journey"]["id"]
        fm_id = create.get_json()["journey"]["first_mile_booking"]["id"]

        # Cancel journey cascades to first-mile booking
        cancelled = self.client.post(
            f"/api/journeys/{jid}/cancel",
            json={"reason": "Testing cancel"},
            headers=self._hdr(p_tok),
        )
        self.assertEqual(cancelled.status_code, 200)
        self.assertEqual(cancelled.get_json()["journey"]["status"], "cancelled")

        # Driver cannot start cancelled first-mile booking (403 unassigned / 409 cancelled)
        bad_start = self.client.post(
            f"/api/rides/{fm_id}/start", headers=self._hdr(fm_drv_tok)
        )
        self.assertIn(bad_start.status_code, (403, 409))

    def test_last_mile_decline_no_duplicate_and_cross_passenger_isolation(self):
        p_tok = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        fm_drv_tok = self._login("hyd-firstmile@nextride.demo", "DemoDriver123", "driver")
        lm_drv_tok = self._login("hyd-lastmile@nextride.demo", "DemoDriver123", "driver")
        self._bring_online_gps(fm_drv_tok, 17.5200, 78.3700, "Bachupally")
        self._bring_online_gps(lm_drv_tok, 17.4455, 78.4972, "JBS Parade Ground")

        # Register a second passenger to verify strict cross-user isolation
        p2_reg = self.client.post(
            "/api/auth/register",
            json={
                "role": "passenger",
                "name": "Other Passenger",
                "email": "other-pax@example.com",
                "phone": "+919000099999",
                "password": "Password123",
            },
        )
        self.assertEqual(p2_reg.status_code, 201)
        p2_tok = p2_reg.get_json()["token"]

        create = self.client.post(
            "/api/journeys",
            json={
                "pickup": {"address": "Bachupally", "lat": 17.5280, "lng": 78.3740},
                "destination": {"address": "Secunderabad", "lat": 17.4480, "lng": 78.5040},
                "road_category": "economy",
            },
            headers=self._hdr(p_tok),
        )
        self.assertEqual(create.status_code, 201)
        j = create.get_json()["journey"]
        jid = j["id"]
        fm_id = j["first_mile_booking"]["id"]

        # Another passenger CANNOT view, board, request last-mile, or cancel this journey
        self.assertEqual(
            self.client.get(f"/api/journeys/{jid}", headers=self._hdr(p2_tok)).status_code, 403
        )
        self.assertEqual(
            self.client.post(f"/api/journeys/{jid}/start-metro", headers=self._hdr(p2_tok)).status_code, 403
        )
        self.assertEqual(
            self.client.post(f"/api/journeys/{jid}/request-last-mile", headers=self._hdr(p2_tok)).status_code, 403
        )
        self.assertEqual(
            self.client.post(f"/api/journeys/{jid}/cancel", headers=self._hdr(p2_tok)).status_code, 403
        )

        # Complete first mile -> board metro -> manual arrival
        self.client.post(f"/api/rides/{fm_id}/accept", headers=self._hdr(fm_drv_tok))
        self.client.post(f"/api/rides/{fm_id}/start", headers=self._hdr(fm_drv_tok))
        self.client.post(f"/api/rides/{fm_id}/complete", headers=self._hdr(fm_drv_tok))
        self.client.post(f"/api/journeys/{jid}/start-metro", headers=self._hdr(p_tok))
        self.client.post(f"/api/journeys/{jid}/arrived-station", headers=self._hdr(p_tok))

        # Request last-mile twice -> must NOT create a duplicate last-mile booking
        r1 = self.client.post(f"/api/journeys/{jid}/request-last-mile", headers=self._hdr(p_tok))
        r2 = self.client.post(f"/api/journeys/{jid}/request-last-mile", headers=self._hdr(p_tok))
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r2.status_code, 200)
        lm1_id = r1.get_json()["journey"]["last_mile_booking"]["id"]
        lm2_id = r2.get_json()["journey"]["last_mile_booking"]["id"]
        self.assertEqual(lm1_id, lm2_id)

        # Put all other Hyderabad economy drivers offline so decline leaves none
        ts_drv_tok = self._login("ts-stage2@nextride.demo", "DemoDriver123", "driver")
        drv_main_tok = self._login("driver@nextride.demo", "DemoDriver123", "driver")
        for t in (fm_drv_tok, ts_drv_tok, drv_main_tok):
            self.client.put(
                "/api/drivers/availability",
                json={"is_online": False},
                headers=self._hdr(t),
            )
        decline = self.client.post(
            f"/api/rides/{lm1_id}/reject", headers=self._hdr(lm_drv_tok)
        )
        self.assertEqual(decline.status_code, 200)
        self.assertFalse(decline.get_json()["reassigned"])

        # Journey syncs back cleanly to awaiting_last_mile_driver (no fake confirmation!)
        after_decline = self.client.get(
            f"/api/journeys/{jid}", headers=self._hdr(p_tok)
        ).get_json()["journey"]
        self.assertEqual(after_decline["status"], "awaiting_last_mile_driver")
        self.assertIsNone(after_decline["last_mile_booking"]["driver"])


if __name__ == "__main__":
    unittest.main()
