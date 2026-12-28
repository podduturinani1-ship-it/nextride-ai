"""Automated API integration tests for NextRide AI Stage 1."""

import sys
import os
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app
from app.config import Config


class TestConfig(Config):
    TESTING = True
    DEBUG = False
    SEED_DEMO_DATA = True
    ALLOW_IN_MEMORY_FALLBACK = True
    MONGO_URI = "mongodb://127.0.0.1:27099"  # Unreachable port to force isolated in-memory test store


class NextRideAPITestCase(unittest.TestCase):
    def setUp(self):
        self.app = create_app(TestConfig)
        self.client = self.app.test_client()

    def _login(self, email, password, role):
        resp = self.client.post(
            "/api/auth/login",
            json={"email": email, "password": password, "role": role},
        )
        self.assertEqual(resp.status_code, 200, resp.get_json())
        return resp.get_json()["token"], resp.get_json()["user"]

    def _auth_header(self, token):
        return {"Authorization": f"Bearer {token}"}

    def test_health_endpoint(self):
        resp = self.client.get("/api/health")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["database"]["mode"], "in_memory_fallback")
        self.assertFalse(data["database"]["is_persistent"])

    def test_register_and_role_separation(self):
        reg = self.client.post(
            "/api/auth/register",
            json={
                "role": "passenger",
                "name": "Priya Patel",
                "email": "priya@example.com",
                "phone": "+919000011111",
                "password": "Password123",
            },
        )
        self.assertEqual(reg.status_code, 201, reg.get_json())
        token = reg.get_json()["token"]

        # Duplicate email rejected
        dup = self.client.post(
            "/api/auth/register",
            json={
                "role": "passenger",
                "name": "Priya Again",
                "email": "priya@example.com",
                "phone": "+919000011111",
                "password": "Password123",
            },
        )
        self.assertEqual(dup.status_code, 409)

        # Passenger cannot access driver endpoint
        forbidden = self.client.get(
            "/api/drivers/profile", headers=self._auth_header(token)
        )
        self.assertEqual(forbidden.status_code, 403)

    def _bring_online_with_gps(self, token, lat=17.4239, lng=78.4738, label="Somajiguda, Hyderabad"):
        r1 = self.client.put(
            "/api/drivers/location",
            json={"lat": lat, "lng": lng, "label": label, "source": "gps", "accuracy_m": 10.0},
            headers=self._auth_header(token),
        )
        self.assertEqual(r1.status_code, 200, r1.get_json())
        r2 = self.client.put(
            "/api/drivers/availability",
            json={"is_online": True},
            headers=self._auth_header(token),
        )
        self.assertEqual(r2.status_code, 200, r2.get_json())

    def test_full_passenger_and_driver_ride_workflow(self):
        p_token, _ = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        d_token, _ = self._login("driver@nextride.demo", "DemoDriver123", "driver")
        self._bring_online_with_gps(d_token, 17.4239, 78.4738)

        pickup = {"address": "Banjara Hills, Hyderabad", "lat": 17.4126, "lng": 78.4482}
        dest = {"address": "HITEC City, Hyderabad", "lat": 17.4488, "lng": 78.3827}

        # 1. Estimate fares
        est = self.client.post(
            "/api/rides/estimate", json={"pickup": pickup, "destination": dest}
        )
        self.assertEqual(est.status_code, 200, est.get_json())
        cats = est.get_json()["categories"]
        self.assertEqual(len(cats), 10)
        self.assertTrue(est.get_json()["fare_is_simulated"])

        # 2. Passenger books economy ride -> stays 'requested' until a driver explicitly accepts
        book = self.client.post(
            "/api/rides",
            json={"pickup": pickup, "destination": dest, "category": "economy"},
            headers=self._auth_header(p_token),
        )
        self.assertEqual(book.status_code, 201, book.get_json())
        booking = book.get_json()["booking"]
        booking_id = booking["id"]
        self.assertEqual(booking["status"], "requested")
        self.assertIsNone(booking["driver"])

        # 3. Eligible driver within 10 km sees incoming request
        reqs = self.client.get(
            "/api/drivers/requests", headers=self._auth_header(d_token)
        )
        self.assertEqual(reqs.status_code, 200)
        incoming = reqs.get_json()["incoming_requests"]
        self.assertTrue(any(r["id"] == booking_id for r in incoming))
        # Privacy check: passenger email & saved locations NOT exposed to driver
        match = next(r for r in incoming if r["id"] == booking_id)
        self.assertNotIn("email", match["passenger"])
        self.assertNotIn("saved_locations", match["passenger"])

        # 4. Driver explicitly accepts ride
        acc = self.client.post(
            f"/api/rides/{booking_id}/accept", headers=self._auth_header(d_token)
        )
        self.assertEqual(acc.status_code, 200, acc.get_json())
        self.assertEqual(acc.get_json()["booking"]["status"], "accepted")

        # 5. Passenger sees accepted status, real driver info (no email/earnings), and masked phone
        p_check = self.client.get(
            f"/api/rides/{booking_id}", headers=self._auth_header(p_token)
        )
        self.assertEqual(p_check.status_code, 200)
        p_bk = p_check.get_json()["booking"]
        self.assertEqual(p_bk["status"], "accepted")
        self.assertIsNotNone(p_bk["driver"])
        self.assertNotIn("email", p_bk["driver"])
        self.assertNotIn("total_earnings", p_bk["driver"])
        self.assertIsNotNone(p_bk["driver"]["phone_masked"])

        # 6. Driver cannot complete before starting (state machine guard)
        bad_complete = self.client.post(
            f"/api/rides/{booking_id}/complete", headers=self._auth_header(d_token)
        )
        self.assertEqual(bad_complete.status_code, 409)

        # 7. Driver starts ride
        start = self.client.post(
            f"/api/rides/{booking_id}/start", headers=self._auth_header(d_token)
        )
        self.assertEqual(start.status_code, 200)
        self.assertEqual(start.get_json()["booking"]["status"], "in_progress")

        # 8. Driver completes ride
        done = self.client.post(
            f"/api/rides/{booking_id}/complete", headers=self._auth_header(d_token)
        )
        self.assertEqual(done.status_code, 200)
        completed = done.get_json()["booking"]
        self.assertEqual(completed["status"], "completed")
        self.assertEqual(completed["fare_final"], completed["fare_estimated"])

        # 9. Driver earnings updated & ride history populated
        earnings = self.client.get(
            "/api/drivers/earnings", headers=self._auth_header(d_token)
        )
        self.assertEqual(earnings.status_code, 200)
        self.assertEqual(earnings.get_json()["completed_rides"], 1)
        self.assertEqual(earnings.get_json()["total_earnings"], completed["fare_final"])

        # 10. Passenger ride history includes completed booking
        p_rides = self.client.get(
            "/api/passengers/rides", headers=self._auth_header(p_token)
        )
        self.assertEqual(p_rides.status_code, 200)
        self.assertIsNone(p_rides.get_json()["active_ride"])
        self.assertEqual(p_rides.get_json()["rides"][0]["status"], "completed")

    def test_saved_locations_and_cancellation(self):
        p_token, _ = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        add_loc = self.client.post(
            "/api/passengers/saved-locations",
            json={
                "label": "Office",
                "address": "Manyata Tech Park, Bengaluru",
                "lat": 13.0456,
                "lng": 77.6203,
            },
            headers=self._auth_header(p_token),
        )
        self.assertEqual(add_loc.status_code, 201)
        loc_id = add_loc.get_json()["saved_locations"][-1]["id"]

        del_loc = self.client.delete(
            f"/api/passengers/saved-locations/{loc_id}",
            headers=self._auth_header(p_token),
        )
        self.assertEqual(del_loc.status_code, 200)

        # Booking validation: same pickup and drop rejected
        same = self.client.post(
            "/api/rides",
            json={
                "pickup": {"address": "Point A, Hyderabad", "lat": 17.42, "lng": 78.44},
                "destination": {"address": "Point A, Hyderabad", "lat": 17.42, "lng": 78.44},
                "category": "auto",
            },
            headers=self._auth_header(p_token),
        )
        self.assertEqual(same.status_code, 400)

        # Valid booking then passenger cancels
        bk = self.client.post(
            "/api/rides",
            json={
                "pickup": {"address": "Banjara Hills, Hyderabad", "lat": 17.4126, "lng": 78.4482},
                "destination": {"address": "Ameerpet, Hyderabad", "lat": 17.4357, "lng": 78.4446},
                "category": "auto",
            },
            headers=self._auth_header(p_token),
        )
        self.assertEqual(bk.status_code, 201)
        bid = bk.get_json()["booking"]["id"]

        cancel = self.client.post(
            f"/api/rides/{bid}/cancel",
            json={"reason": "Changed plans"},
            headers=self._auth_header(p_token),
        )
        self.assertEqual(cancel.status_code, 200)
        self.assertEqual(cancel.get_json()["booking"]["status"], "cancelled")

    def test_cancelled_booking_cannot_be_accepted_started_or_completed(self):
        p_token, _ = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        d_token, _ = self._login("driver@nextride.demo", "DemoDriver123", "driver")
        self._bring_online_with_gps(d_token, 17.4239, 78.4738)

        bk = self.client.post(
            "/api/rides",
            json={
                "pickup": {"address": "Banjara Hills, Hyderabad", "lat": 17.4126, "lng": 78.4482},
                "destination": {"address": "Secunderabad, Hyderabad", "lat": 17.4399, "lng": 78.4983},
                "category": "economy",
            },
            headers=self._auth_header(p_token),
        )
        self.assertEqual(bk.status_code, 201)
        bid = bk.get_json()["booking"]["id"]

        self.client.post(
            f"/api/rides/{bid}/cancel",
            json={"reason": "No longer needed"},
            headers=self._auth_header(p_token),
        )

        # Cancelled unassigned booking cannot transition to accepted, in_progress, or completed
        for action in ("accept", "start", "complete"):
            res = self.client.post(
                f"/api/rides/{bid}/{action}", headers=self._auth_header(d_token)
            )
            self.assertIn(res.status_code, (403, 409), f"Expected 403/409 for {action}, got {res.status_code}")

    def test_two_drivers_cannot_accept_same_booking_and_decline_reassigns(self):
        p_token, _ = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        d1_token, _ = self._login("driver@nextride.demo", "DemoDriver123", "driver")
        self._bring_online_with_gps(d1_token, 17.4239, 78.4738)

        # Register a second economy driver and bring online with verified GPS
        reg_d2 = self.client.post(
            "/api/auth/register",
            json={
                "role": "driver",
                "name": "Second Driver",
                "email": "driver2@example.com",
                "phone": "+919111122222",
                "password": "Password123",
                "vehicle_type": "economy",
                "vehicle_model": "Tata Tigor",
                "vehicle_plate": "KA-02-TD-1002",
            },
        )
        self.assertEqual(reg_d2.status_code, 201)
        d2_token = reg_d2.get_json()["token"]
        self._bring_online_with_gps(d2_token, 17.4200, 78.4450, label="Panjagutta, Hyderabad")

        bk = self.client.post(
            "/api/rides",
            json={
                "pickup": {"address": "Banjara Hills, Hyderabad", "lat": 17.4126, "lng": 78.4482},
                "destination": {"address": "HITEC City, Hyderabad", "lat": 17.4488, "lng": 78.3827},
                "category": "economy",
            },
            headers=self._auth_header(p_token),
        )
        self.assertEqual(bk.status_code, 201)
        bid = bk.get_json()["booking"]["id"]
        self.assertEqual(bk.get_json()["booking"]["status"], "requested")

        # First driver declines -> booking stays 'requested' for second driver
        decline = self.client.post(
            f"/api/rides/{bid}/reject", headers=self._auth_header(d1_token)
        )
        self.assertEqual(decline.status_code, 200)
        self.assertEqual(decline.get_json()["status"], "requested")
        self.assertFalse(decline.get_json()["reassigned"])

        # Declining driver no longer sees the request; second driver still sees it
        r1 = self.client.get("/api/drivers/requests", headers=self._auth_header(d1_token))
        self.assertEqual(r1.get_json()["incoming_requests"], [])
        r2 = self.client.get("/api/drivers/requests", headers=self._auth_header(d2_token))
        self.assertEqual([x["id"] for x in r2.get_json()["incoming_requests"]], [bid])

        first_token, second_token = d1_token, d2_token

        # Now second driver can accept, start, and complete
        self.assertEqual(
            self.client.post(
                f"/api/rides/{bid}/accept", headers=self._auth_header(second_token)
            ).status_code,
            200,
        )
        # First driver cannot accept the already-accepted booking
        self.assertEqual(
            self.client.post(
                f"/api/rides/{bid}/accept", headers=self._auth_header(first_token)
            ).status_code,
            409,
        )
        # Double accept rejected
        self.assertEqual(
            self.client.post(
                f"/api/rides/{bid}/accept", headers=self._auth_header(second_token)
            ).status_code,
            409,
        )
        self.assertEqual(
            self.client.post(
                f"/api/rides/{bid}/start", headers=self._auth_header(second_token)
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(
                f"/api/rides/{bid}/complete", headers=self._auth_header(second_token)
            ).status_code,
            200,
        )
        # Double complete rejected so earnings never double-count
        self.assertEqual(
            self.client.post(
                f"/api/rides/{bid}/complete", headers=self._auth_header(second_token)
            ).status_code,
            409,
        )
        earn = self.client.get(
            "/api/drivers/earnings", headers=self._auth_header(second_token)
        )
        self.assertEqual(earn.get_json()["completed_rides"], 1)

    def test_invalid_and_missing_tokens_rejected(self):
        self.assertEqual(self.client.get("/api/auth/me").status_code, 401)
        self.assertEqual(
            self.client.get(
                "/api/auth/me", headers={"Authorization": "Bearer invalid.jwt.token"}
            ).status_code,
            401,
        )

    def test_password_hash_never_exposed(self):
        _, p_user = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        _, d_user = self._login("driver@nextride.demo", "DemoDriver123", "driver")
        self.assertNotIn("password_hash", p_user)
        self.assertNotIn("password_hash", d_user)

    def test_service_area_rejects_ocean_turkey_and_bengaluru(self):
        p_token, _ = self._login("passenger@nextride.demo", "DemoPass123", "passenger")
        hyd = {"address": "Banjara Hills, Hyderabad", "lat": 17.4126, "lng": 78.4482}
        invalid_cases = [
            ({"address": "Ocean GPS", "lat": 8.16689, "lng": 69.08850}, hyd),
            (hyd, {"address": "Istanbul, Turkey", "lat": 41.0082, "lng": 28.9784}),
            (hyd, {"address": "Bengaluru", "lat": 12.9718, "lng": 77.6411}),
        ]
        for pickup, dest in invalid_cases:
            est = self.client.post("/api/rides/estimate", json={"pickup": pickup, "destination": dest})
            self.assertEqual(est.status_code, 400)
            self.assertEqual(est.get_json()["error"]["code"], "OUTSIDE_SERVICE_AREA")

            rt = self.client.post("/api/locations/route", json={"pickup": pickup, "destination": dest})
            self.assertEqual(rt.status_code, 400)

            bk = self.client.post(
                "/api/rides",
                json={"pickup": pickup, "destination": dest, "category": "economy"},
                headers=self._auth_header(p_token),
            )
            self.assertEqual(bk.status_code, 400)
            self.assertEqual(bk.get_json()["error"]["code"], "OUTSIDE_SERVICE_AREA")

            mp = self.client.post("/api/metro/plan", json={"pickup": pickup, "destination": dest})
            self.assertEqual(mp.status_code, 400)

            tp = self.client.post("/api/two-stage/plan", json={"pickup": pickup, "destination": dest})
            self.assertEqual(tp.status_code, 400)

    def test_weak_password_rejected_on_register(self):
        weak_samples = ["123456", "12345678", "password", "abcdefgh", "alllower1", "NoNumbers", "aaaaaaaa"]
        for idx, pw in enumerate(weak_samples):
            res = self.client.post(
                "/api/auth/register",
                json={
                    "role": "passenger",
                    "name": "Weak PW User",
                    "email": f"weak-{idx}@example.com",
                    "phone": "+919876543210",
                    "password": pw,
                },
            )
            self.assertEqual(res.status_code, 400, f"Expected 400 for weak password '{pw}'")
            self.assertEqual(res.get_json()["error"]["code"], "WEAK_PASSWORD")

        # Strong password accepted and can log in cleanly
        strong_pw = "kX9m!-pqr2w-tz7ab"
        ok = self.client.post(
            "/api/auth/register",
            json={
                "role": "passenger",
                "name": "Strong PW User",
                "email": "strong-pw@example.com",
                "phone": "+919876543211",
                "password": strong_pw,
            },
        )
        self.assertEqual(ok.status_code, 201)
        self.assertNotIn("password_hash", ok.get_json()["user"])
        login_res = self._login("strong-pw@example.com", strong_pw, "passenger")
        self.assertTrue(login_res[0])


if __name__ == "__main__":
    unittest.main()
