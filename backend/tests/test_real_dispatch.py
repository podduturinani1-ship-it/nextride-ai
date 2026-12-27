"""Comprehensive tests for real 10 km GPS-only dispatch, lifecycle, privacy, and reviews."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import unittest
from unittest.mock import patch

from app import create_app
from app.extensions import get_store
from app.models.schemas import utc_now_iso


def _fake_route(p_lat, p_lng, d_lat, d_lng):
    return {
        "distance_km": 4.2,
        "duration_min": 11.0,
        "coordinates": [[p_lat, p_lng], [d_lat, d_lng]],
        "source": "osrm",
        "is_fallback": False,
        "notice": None,
    }


class TestRealDispatchConfig:
    TESTING = True
    ENV = "development"
    IS_PRODUCTION = False
    DEBUG = False
    SECRET_KEY = "real-dispatch-test-secret-key-at-least-32-chars"
    USING_EPHEMERAL_SECRET = False
    JWT_EXPIRY_HOURS = 2
    GPS_MAX_AGE_SECONDS = 120
    DISPATCH_RADIUS_KM = 10.0
    MONGO_URI = "mongodb://127.0.0.1:27099"
    MONGO_DB_NAME = "nextride_real_dispatch_unit"
    MONGO_SERVER_SELECTION_TIMEOUT_MS = 200
    ALLOW_IN_MEMORY_FALLBACK = True
    CORS_ORIGINS = ["http://localhost:5173"]
    NOMINATIM_BASE_URL = "https://nominatim.openstreetmap.org"
    NOMINATIM_USER_AGENT = "NextRideAI-Test/1.0"
    OSRM_BASE_URL = "https://router.project-osrm.org"
    EXTERNAL_HTTP_TIMEOUT = 2.0
    SEED_DEMO_DATA = True
    SERVICE_AREA_ENFORCED = True
    SERVICE_MIN_LAT = 17.05
    SERVICE_MAX_LAT = 17.85
    SERVICE_MIN_LNG = 78.00
    SERVICE_MAX_LNG = 78.85
    SERVICE_MAX_RADIUS_KM = 65.0
    AI_PROVIDER = "gemini"
    OPENAI_API_KEY = ""
    OPENAI_BASE_URL = "https://api.openai.com/v1"
    AI_MODEL = ""
    GEMINI_API_KEY = ""
    GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
    GEMINI_MODEL = ""
    AI_REQUEST_TIMEOUT_SECONDS = 5.0
    AI_MAX_MESSAGE_LENGTH = 2000
    AI_CONTEXT_MESSAGE_LIMIT = 12
    AI_CHAT_RATE_LIMIT_PER_MIN = 15
    AI_API_RATE_LIMIT_PER_MIN = 60


class RealDispatchTestCase(unittest.TestCase):
    def setUp(self):
        self.route_patch = patch("app.services.ride_service.get_route", side_effect=_fake_route)
        self.route_patch2 = patch("app.routes.rides.get_route", side_effect=_fake_route)
        self.route_patch.start()
        self.route_patch2.start()
        self.app = create_app(TestRealDispatchConfig)
        self.client = self.app.test_client()

    def tearDown(self):
        self.route_patch.stop()
        self.route_patch2.stop()

    def _register_passenger(self, email: str, name: str = "Test Rider"):
        res = self.client.post(
            "/api/auth/register",
            json={
                "role": "passenger",
                "name": name,
                "email": email,
                "phone": "9876543210",
                "password": "StrongPassword1!",
            },
        )
        self.assertEqual(res.status_code, 201, res.get_json())
        body = res.get_json()
        return body["token"], body["user"]

    def _register_driver(
        self,
        email: str,
        name: str = "Test Driver",
        vehicle_type: str = "economy",
        plate: str = "TS-09-AB-1234",
    ):
        res = self.client.post(
            "/api/auth/register",
            json={
                "role": "driver",
                "name": name,
                "email": email,
                "phone": "9123456789",
                "password": "StrongDriver1!",
                "vehicle_type": vehicle_type,
                "vehicle_model": "Maruti Dzire",
                "vehicle_plate": plate,
            },
        )
        self.assertEqual(res.status_code, 201, res.get_json())
        body = res.get_json()
        return body["token"], body["user"]

    def _set_driver_gps_and_online(self, token: str, lat: float, lng: float, online: bool = True):
        r1 = self.client.put(
            "/api/drivers/location",
            headers={"Authorization": f"Bearer {token}"},
            json={"lat": lat, "lng": lng, "label": "Hyderabad Live GPS", "source": "gps"},
        )
        self.assertEqual(r1.status_code, 200, r1.get_json())
        if online:
            r2 = self.client.put(
                "/api/drivers/availability",
                headers={"Authorization": f"Bearer {token}"},
                json={"is_online": True},
            )
            self.assertEqual(r2.status_code, 200, r2.get_json())

    def _create_ride(self, p_token: str, pickup=(17.4239, 78.4738), dest=(17.4488, 78.3827), category="economy"):
        return self.client.post(
            "/api/rides",
            headers={"Authorization": f"Bearer {p_token}"},
            json={
                "pickup": {"address": "Somajiguda, Hyderabad", "lat": pickup[0], "lng": pickup[1]},
                "destination": {"address": "HITEC City, Hyderabad", "lat": dest[0], "lng": dest[1]},
                "category": category,
            },
        )

    def test_seeded_drivers_are_offline_and_simulated_and_never_dispatched(self):
        p_tok, _ = self._register_passenger("p1@test.local")
        res = self._create_ride(p_tok)
        self.assertEqual(res.status_code, 201)
        bk = res.get_json()["booking"]
        self.assertEqual(bk["status"], "requested")
        self.assertIsNone(bk["driver"])
        self.assertEqual(bk["assignment_mode"], "real_gps_dispatch")

        # Estimate reports 0 eligible live drivers (seeded drivers excluded)
        est = self.client.post(
            "/api/rides/estimate",
            json={
                "pickup": {"lat": 17.4239, "lng": 78.4738},
                "destination": {"lat": 17.4488, "lng": 78.3827},
            },
        )
        self.assertEqual(est.status_code, 200)
        for cat in est.get_json()["categories"]:
            self.assertEqual(cat["online_drivers_count"], 0)

    def test_offline_no_gps_simulated_and_over_10km_drivers_excluded(self):
        p_tok, _ = self._register_passenger("p2@test.local")

        # Offline driver
        offline_tok, _ = self._register_driver("off@test.local", plate="TS-09-OF-0001")
        self._set_driver_gps_and_online(offline_tok, 17.4240, 78.4740, online=False)

        # Online driver with NO GPS (bypass API via store to simulate bad record)
        no_gps_tok, no_gps_drv = self._register_driver("nogps@test.local", plate="TS-09-NG-0002")
        with self.app.app_context():
            get_store().drivers.update_one(
                {"_id": no_gps_drv["id"]},
                {"$set": {"is_online": True, "current_location": None}},
            )

        # Online driver with simulated label/source
        sim_tok, sim_drv = self._register_driver("sim@test.local", plate="TS-09-SM-0003")
        with self.app.app_context():
            get_store().drivers.update_one(
                {"_id": sim_drv["id"]},
                {
                    "$set": {
                        "is_online": True,
                        "current_location": {
                            "lat": 17.4240,
                            "lng": 78.4740,
                            "label": "Somajiguda (Simulated)",
                            "source": "simulated",
                            "updated_at": utc_now_iso(),
                        },
                    }
                },
            )

        # Online fresh-GPS driver > 10 km away (~15 km north)
        far_tok, _ = self._register_driver("far@test.local", plate="TS-09-FR-0004")
        self._set_driver_gps_and_online(far_tok, 17.5600, 78.4738, online=True)

        # Create booking at Somajiguda
        bk = self._create_ride(p_tok).get_json()["booking"]
        self.assertEqual(bk["status"], "requested")

        # None of those 4 ineligible drivers receive the request
        for tok in (offline_tok, no_gps_tok, sim_tok, far_tok):
            reqs = self.client.get("/api/drivers/requests", headers={"Authorization": f"Bearer {tok}"})
            self.assertEqual(reqs.status_code, 200)
            self.assertEqual(reqs.get_json()["incoming_requests"], [])

        # Far driver cannot bypass by calling accept directly
        acc = self.client.post(f"/api/rides/{bk['id']}/accept", headers={"Authorization": f"Bearer {far_tok}"})
        self.assertEqual(acc.status_code, 409)
        self.assertEqual(acc.get_json()["error"]["code"], "OUT_OF_DISPATCH_RADIUS")

    def test_eligible_driver_within_10km_receives_and_accepts_genuinely(self):
        p_tok, _ = self._register_passenger("p3@test.local")
        d_tok, drv = self._register_driver("near@test.local", name="Karan Real", plate="TS-09-NR-1111")
        # Newly registered driver must NOT have a fabricated rating
        self.assertIsNone(drv["rating"])
        self._set_driver_gps_and_online(d_tok, 17.4300, 78.4700, online=True)

        bk = self._create_ride(p_tok).get_json()["booking"]
        self.assertEqual(bk["status"], "requested")
        self.assertIsNone(bk["driver"])

        reqs = self.client.get("/api/drivers/requests", headers={"Authorization": f"Bearer {d_tok}"})
        self.assertEqual(reqs.status_code, 200)
        incoming = reqs.get_json()["incoming_requests"]
        self.assertEqual(len(incoming), 1)
        self.assertEqual(incoming[0]["id"], bk["id"])
        self.assertIn("pickup_distance_km", incoming[0])
        self.assertLessEqual(incoming[0]["pickup_distance_km"], 10.0)

        # Passenger still sees requested before acceptance (no auto-assign!)
        before = self.client.get(f"/api/rides/{bk['id']}", headers={"Authorization": f"Bearer {p_tok}"})
        self.assertEqual(before.get_json()["booking"]["status"], "requested")

        # Driver explicitly accepts
        acc = self.client.post(f"/api/rides/{bk['id']}/accept", headers={"Authorization": f"Bearer {d_tok}"})
        self.assertEqual(acc.status_code, 200)
        self.assertEqual(acc.get_json()["booking"]["status"], "accepted")

        # Passenger now sees real driver details and live GPS status
        after = self.client.get(f"/api/rides/{bk['id']}", headers={"Authorization": f"Bearer {p_tok}"})
        after_bk = after.get_json()["booking"]
        self.assertEqual(after_bk["status"], "accepted")
        self.assertEqual(after_bk["driver"]["name"], "Karan Real")
        self.assertEqual(after_bk["driver"]["vehicle_plate"], "TS-09-NR-1111")
        self.assertEqual(after_bk["driver"]["location_status"], "live_gps")
        self.assertIsNotNone(after_bk["driver"]["current_location"])
        self.assertIsNone(after_bk["driver"]["rating"])

    def test_concurrent_dual_accept_only_one_driver_wins(self):
        p_tok, _ = self._register_passenger("p4@test.local")
        d1_tok, _ = self._register_driver("d1@test.local", name="Driver One", plate="TS-09-D1-0001")
        d2_tok, _ = self._register_driver("d2@test.local", name="Driver Two", plate="TS-09-D2-0002")
        self._set_driver_gps_and_online(d1_tok, 17.4250, 78.4740, online=True)
        self._set_driver_gps_and_online(d2_tok, 17.4260, 78.4750, online=True)

        bk = self._create_ride(p_tok).get_json()["booking"]

        def _accept_with(tok):
            c = self.app.test_client()
            return c.post(f"/api/rides/{bk['id']}/accept", headers={"Authorization": f"Bearer {tok}"}).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(_accept_with, [d1_tok, d2_tok]))

        self.assertEqual(sorted(statuses), [200, 409])

    def test_busy_driver_cannot_receive_or_accept_second_ride(self):
        p1_tok, _ = self._register_passenger("bp1@test.local")
        p2_tok, _ = self._register_passenger("bp2@test.local")
        d_tok, _ = self._register_driver("busy@test.local", plate="TS-09-BS-0001")
        self._set_driver_gps_and_online(d_tok, 17.4250, 78.4740, online=True)

        bk1 = self._create_ride(p1_tok).get_json()["booking"]
        acc1 = self.client.post(f"/api/rides/{bk1['id']}/accept", headers={"Authorization": f"Bearer {d_tok}"})
        self.assertEqual(acc1.status_code, 200)

        bk2 = self._create_ride(p2_tok).get_json()["booking"]
        reqs = self.client.get("/api/drivers/requests", headers={"Authorization": f"Bearer {d_tok}"})
        self.assertEqual(reqs.get_json()["incoming_requests"], [])

        acc2 = self.client.post(f"/api/rides/{bk2['id']}/accept", headers={"Authorization": f"Bearer {d_tok}"})
        self.assertEqual(acc2.status_code, 409)
        self.assertEqual(acc2.get_json()["error"]["code"], "DRIVER_BUSY")

    def test_stale_gps_reports_location_unavailable_and_privacy_enforced(self):
        p1_tok, _ = self._register_passenger("sp1@test.local")
        p2_tok, _ = self._register_passenger("sp2@test.local")
        d_tok, drv = self._register_driver("stale@test.local", plate="TS-09-ST-0001")
        self._set_driver_gps_and_online(d_tok, 17.4250, 78.4740, online=True)

        bk = self._create_ride(p1_tok).get_json()["booking"]
        self.assertEqual(
            self.client.post(f"/api/rides/{bk['id']}/accept", headers={"Authorization": f"Bearer {d_tok}"}).status_code,
            200,
        )

        # Unrelated passenger cannot view booking or driver location
        unauth = self.client.get(f"/api/rides/{bk['id']}", headers={"Authorization": f"Bearer {p2_tok}"})
        self.assertEqual(unauth.status_code, 403)

        # Expire driver GPS timestamp
        old_ts = (datetime.now(timezone.utc) - timedelta(seconds=600)).isoformat()
        with self.app.app_context():
            get_store().drivers.update_one(
                {"_id": drv["id"]},
                {"$set": {"current_location.updated_at": old_ts}},
            ) if False else None
            # InMemory & Mongo parity: replace whole current_location dict
            doc = get_store().drivers.find_one({"_id": drv["id"]})
            loc = dict(doc["current_location"])
            loc["updated_at"] = old_ts
            get_store().drivers.update_one({"_id": drv["id"]}, {"$set": {"current_location": loc}})

        stale_view = self.client.get(f"/api/rides/{bk['id']}", headers={"Authorization": f"Bearer {p1_tok}"})
        stale_drv = stale_view.get_json()["booking"]["driver"]
        self.assertEqual(stale_drv["location_status"], "stale")
        self.assertIsNone(stale_drv["current_location"])

    def test_review_rules_cancelled_completed_duplicate_and_cross_passenger(self):
        p1_tok, _ = self._register_passenger("rp1@test.local")
        p2_tok, _ = self._register_passenger("rp2@test.local")
        d_tok, _ = self._register_driver("rd1@test.local", plate="TS-09-RV-0001")
        self._set_driver_gps_and_online(d_tok, 17.4250, 78.4740, online=True)

        # Cancelled ride: ineligible for review
        bk_cancel = self._create_ride(p1_tok).get_json()["booking"]
        self.assertEqual(
            self.client.post(f"/api/rides/{bk_cancel['id']}/cancel", headers={"Authorization": f"Bearer {p1_tok}"}).status_code,
            200,
        )
        elig_after_cancel = self.client.get("/api/reviews/eligible", headers={"Authorization": f"Bearer {p1_tok}"})
        self.assertEqual(elig_after_cancel.get_json()["eligible_rides"], [])
        rev_cancel = self.client.post(
            "/api/reviews",
            headers={"Authorization": f"Bearer {p1_tok}"},
            json={"booking_id": bk_cancel["id"], "rating": 5},
        )
        self.assertEqual(rev_cancel.status_code, 409)

        # Completed ride lifecycle -> eligible -> submit once -> reject duplicate & cross-passenger
        bk = self._create_ride(p1_tok).get_json()["booking"]
        self.assertEqual(
            self.client.post(f"/api/rides/{bk['id']}/accept", headers={"Authorization": f"Bearer {d_tok}"}).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(f"/api/rides/{bk['id']}/start", headers={"Authorization": f"Bearer {d_tok}"}).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(f"/api/rides/{bk['id']}/complete", headers={"Authorization": f"Bearer {d_tok}"}).status_code,
            200,
        )

        elig = self.client.get("/api/reviews/eligible", headers={"Authorization": f"Bearer {p1_tok}"})
        self.assertEqual([r["booking_id"] for r in elig.get_json()["eligible_rides"]], [bk["id"]])

        # Cross-passenger blocked
        cross = self.client.post(
            "/api/reviews",
            headers={"Authorization": f"Bearer {p2_tok}"},
            json={"booking_id": bk["id"], "rating": 4},
        )
        self.assertEqual(cross.status_code, 403)

        # Valid owner review succeeds
        ok = self.client.post(
            "/api/reviews",
            headers={"Authorization": f"Bearer {p1_tok}"},
            json={"booking_id": bk["id"], "rating": 5, "comment": "Smooth ride"},
        )
        self.assertEqual(ok.status_code, 201)

        # Duplicate review blocked
        dup = self.client.post(
            "/api/reviews",
            headers={"Authorization": f"Bearer {p1_tok}"},
            json={"booking_id": bk["id"], "rating": 3},
        )
        self.assertEqual(dup.status_code, 409)

    def test_completed_journey_supports_single_review_without_child_leg_duplicates(self):
        p_tok, p_user = self._register_passenger("jp1@test.local")
        now = utc_now_iso()
        with self.app.app_context():
            store = get_store()
            # Child leg completed booking MUST NOT appear separately as reviewable
            store.bookings.insert_one(
                {
                    "_id": "bk_child_fm",
                    "booking_code": "NR-CHILD1",
                    "trip_type": "metro_first_mile",
                    "journey_id": "jrn_done_1",
                    "passenger_id": p_user["id"],
                    "assigned_driver_id": None,
                    "status": "completed",
                    "category": "economy",
                    "pickup": {"address": "A", "lat": 17.5, "lng": 78.37},
                    "destination": {"address": "B", "lat": 17.49, "lng": 78.37},
                    "distance_km": 2.0,
                    "duration_min": 6.0,
                    "fare_estimated": 90,
                    "fare_final": 90,
                    "currency": "INR",
                    "completed_at": now,
                    "updated_at": now,
                }
            )
            store.journeys.insert_one(
                {
                    "_id": "jrn_done_1",
                    "journey_code": "MJ-DONE01",
                    "journey_type": "metro_assisted",
                    "passenger_id": p_user["id"],
                    "status": "completed",
                    "road_category": "economy",
                    "pickup": {"address": "Bachupally", "lat": 17.52, "lng": 78.37},
                    "destination": {"address": "Secunderabad", "lat": 17.44, "lng": 78.50},
                    "plan": {"total_fare": 210},
                    "completed_at": now,
                    "updated_at": now,
                }
            )

        elig = self.client.get("/api/reviews/eligible", headers={"Authorization": f"Bearer {p_tok}"})
        self.assertEqual([r["booking_id"] for r in elig.get_json()["eligible_rides"]], ["jrn_done_1"])

        ok = self.client.post(
            "/api/reviews",
            headers={"Authorization": f"Bearer {p_tok}"},
            json={"booking_id": "jrn_done_1", "rating": 4, "comment": "Smooth metro transfer"},
        )
        self.assertEqual(ok.status_code, 201)

        # Duplicate review on same journey blocked
        dup = self.client.post(
            "/api/reviews",
            headers={"Authorization": f"Bearer {p_tok}"},
            json={"booking_id": "jrn_done_1", "rating": 5},
        )
        self.assertEqual(dup.status_code, 409)


if __name__ == "__main__":
    unittest.main()
