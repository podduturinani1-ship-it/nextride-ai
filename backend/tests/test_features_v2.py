"""Tests for Persistent Notification Centre, Parcel Delivery, Early Drop-off, and AI Companion updates.

Uses isolated in-memory storage and mocked AI provider HTTP calls only.
Never connects to live Gemini/OpenAI APIs or production MongoDB Atlas.
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import unittest
from unittest.mock import MagicMock, patch

from app import create_app
from app.extensions import get_store
from app.services.ai_service import ai_rate_limiter
from app.services.notification_service import create_notification


def _fake_route(p_lat, p_lng, d_lat, d_lng):
    return {
        "distance_km": 5.4,
        "duration_min": 14.0,
        "coordinates": [[p_lat, p_lng], [d_lat, d_lng]],
        "source": "osrm",
        "is_fallback": False,
        "notice": None,
    }


def _mock_openai_reply(text: str):
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "model": "mock-model-v2",
        "choices": [{"message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
    }
    return resp


class FeaturesV2TestConfig:
    TESTING = True
    ENV = "development"
    IS_PRODUCTION = False
    DEBUG = False
    SECRET_KEY = "features-v2-test-secret-key-at-least-32-chars"
    USING_EPHEMERAL_SECRET = False
    JWT_EXPIRY_HOURS = 2
    GPS_MAX_AGE_SECONDS = 120
    DISPATCH_RADIUS_KM = 10.0
    MONGO_URI = "mongodb://127.0.0.1:27099"
    MONGO_DB_NAME = "nextride_features_v2_unit"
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
    AI_PROVIDER = "openai"
    OPENAI_API_KEY = "sk-mock-only-never-called-live"
    OPENAI_BASE_URL = "https://api.openai.com/v1"
    AI_MODEL = "mock-model-v2"
    GEMINI_API_KEY = ""
    GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
    GEMINI_MODEL = ""
    AI_REQUEST_TIMEOUT_SECONDS = 5.0
    AI_MAX_MESSAGE_LENGTH = 2000
    AI_CONTEXT_MESSAGE_LIMIT = 12
    AI_CHAT_RATE_LIMIT_PER_MIN = 30
    AI_API_RATE_LIMIT_PER_MIN = 100


class FeaturesV2TestCase(unittest.TestCase):
    def setUp(self):
        ai_rate_limiter.reset()
        self._p1 = patch("app.services.ride_service.get_route", side_effect=_fake_route)
        self._p2 = patch("app.routes.rides.get_route", side_effect=_fake_route)
        self._p3 = patch("app.services.parcel_service.get_route", side_effect=_fake_route)
        self._p1.start()
        self._p2.start()
        self._p3.start()
        self.app = create_app(FeaturesV2TestConfig)
        self.client = self.app.test_client()

        self.pickup = {"address": "Kukatpally, Hyderabad", "lat": 17.4849, "lng": 78.4138}
        self.dest = {"address": "Madhapur, Hyderabad", "lat": 17.4483, "lng": 78.3915}
        self.early_stop = {"address": "JNTU Metro, Hyderabad", "lat": 17.4986, "lng": 78.3892}

    def tearDown(self):
        self._p1.stop()
        self._p2.stop()
        self._p3.stop()

    def _register_passenger(self, email: str, name: str = "Rider"):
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
        data = res.get_json()
        return {"Authorization": f"Bearer {data['token']}"}, data["user"]

    def _register_driver(self, email: str, vehicle_type: str = "economy", plate: str = "TS-09-AB-1111"):
        res = self.client.post(
            "/api/auth/register",
            json={
                "role": "driver",
                "name": f"Driver {vehicle_type}",
                "email": email,
                "phone": "9123456789",
                "password": "StrongDriver1!",
                "vehicle_type": vehicle_type,
                "vehicle_model": "Test Vehicle",
                "vehicle_plate": plate,
            },
        )
        self.assertEqual(res.status_code, 201, res.get_json())
        data = res.get_json()
        return {"Authorization": f"Bearer {data['token']}"}, data["user"]

    def _bring_driver_online(self, hdr, lat: float, lng: float):
        r1 = self.client.put(
            "/api/drivers/location",
            headers=hdr,
            json={"lat": lat, "lng": lng, "label": "Live GPS", "source": "gps"},
        )
        self.assertEqual(r1.status_code, 200, r1.get_json())
        r2 = self.client.put("/api/drivers/availability", headers=hdr, json={"is_online": True})
        self.assertEqual(r2.status_code, 200, r2.get_json())

    def _create_parcel(self, p_hdr, size="small", category="documents"):
        res = self.client.post(
            "/api/parcels",
            headers=p_hdr,
            json={
                "pickup": self.pickup,
                "destination": self.dest,
                "sender_name": "Arjun",
                "sender_phone": "9876543210",
                "recipient_name": "Kiran",
                "recipient_phone": "9876501234",
                "category": category,
                "size": size,
                "instructions": "Call at gate",
            },
        )
        return res

    # ------------------------------------------------------------------
    # FEATURE 2: Persistent Notification Centre
    # ------------------------------------------------------------------
    def test_notifications_idempotency_ownership_and_read_actions(self):
        p1_hdr, p1 = self._register_passenger("n-p1@test.local", "P1")
        p2_hdr, p2 = self._register_passenger("n-p2@test.local", "P2")
        d1_hdr, d1 = self._register_driver("n-d1@test.local", "economy", "TS-09-NN-0001")

        # Idempotent event_key: inserting twice keeps a single notification
        n1 = create_notification(
            p1["id"],
            "passenger",
            "ride_requested",
            "Ride requested",
            "Searching nearby drivers.",
            entity_type="ride",
            entity_id="bk_test_1",
            event_key="test:dedupe:1",
        )
        n2 = create_notification(
            p1["id"],
            "passenger",
            "ride_requested",
            "Duplicate",
            "Should be ignored.",
            entity_type="ride",
            entity_id="bk_test_1",
            event_key="test:dedupe:1",
        )
        self.assertIsNotNone(n1)
        self.assertIsNone(n2)

        create_notification(
            p1["id"],
            "passenger",
            "ride_accepted",
            "Driver assigned",
            "Driver is on the way.",
            event_key="test:p1:2",
        )
        create_notification(
            p2["id"],
            "passenger",
            "ride_requested",
            "Other user",
            "Private.",
            event_key="test:p2:1",
        )

        # Unread count & listing isolation
        self.assertEqual(self.client.get("/api/notifications/unread-count", headers=p1_hdr).get_json()["unread_count"], 2)
        self.assertEqual(self.client.get("/api/notifications/unread-count", headers=p2_hdr).get_json()["unread_count"], 1)
        self.assertEqual(self.client.get("/api/notifications/unread-count", headers=d1_hdr).get_json()["unread_count"], 0)

        p1_list = self.client.get("/api/notifications", headers=p1_hdr).get_json()["notifications"]
        self.assertEqual(len(p1_list), 2)
        first_id = p1_list[0]["id"]

        # Cross-user and cross-role mark-read blocked
        self.assertIn(
            self.client.post(f"/api/notifications/{first_id}/read", headers=p2_hdr).status_code,
            (403, 404),
        )
        self.assertIn(
            self.client.post(f"/api/notifications/{first_id}/read", headers=d1_hdr).status_code,
            (403, 404),
        )

        # Owner marks one read
        r_read = self.client.post(f"/api/notifications/{first_id}/read", headers=p1_hdr)
        self.assertEqual(r_read.status_code, 200)
        self.assertEqual(r_read.get_json()["unread_count"], 1)

        # Owner marks all read (other user untouched)
        r_all = self.client.post("/api/notifications/read-all", headers=p1_hdr)
        self.assertEqual(r_all.status_code, 200)
        self.assertEqual(r_all.get_json()["unread_count"], 0)
        self.assertEqual(self.client.get("/api/notifications/unread-count", headers=p2_hdr).get_json()["unread_count"], 1)

    def test_ride_lifecycle_and_nearby_driver_notifications(self):
        p_hdr, _ = self._register_passenger("rn-p@test.local", "Rider")
        d_near_hdr, _ = self._register_driver("rn-dnear@test.local", "economy", "TS-09-RN-0001")
        d_far_hdr, _ = self._register_driver("rn-dfar@test.local", "economy", "TS-09-RN-0002")
        d_off_hdr, _ = self._register_driver("rn-doff@test.local", "economy", "TS-09-RN-0003")

        # Near (~1 km away), far (~25 km away), offline
        self._bring_driver_online(d_near_hdr, 17.4930, 78.4140)
        self._bring_driver_online(d_far_hdr, 17.2800, 78.5500)
        self.client.put(
            "/api/drivers/location",
            headers=d_off_hdr,
            json={"lat": 17.4850, "lng": 78.4140, "label": "Offline", "source": "gps"},
        )

        bk_res = self.client.post(
            "/api/rides",
            headers=p_hdr,
            json={"pickup": self.pickup, "destination": self.dest, "category": "economy"},
        )
        self.assertEqual(bk_res.status_code, 201, bk_res.get_json())
        bk_id = bk_res.get_json()["booking"]["id"]

        # Only eligible nearby online driver notified
        self.assertEqual(
            len(self.client.get("/api/notifications", headers=d_near_hdr).get_json()["notifications"]), 1
        )
        self.assertEqual(
            len(self.client.get("/api/notifications", headers=d_far_hdr).get_json()["notifications"]), 0
        )
        self.assertEqual(
            len(self.client.get("/api/notifications", headers=d_off_hdr).get_json()["notifications"]), 0
        )

        # Accept -> approaching (<=0.8 km emitted once) -> start -> complete
        self.assertEqual(self.client.post(f"/api/rides/{bk_id}/accept", headers=d_near_hdr).status_code, 200)
        self.client.put(
            "/api/drivers/location",
            headers=d_near_hdr,
            json={"lat": 17.4875, "lng": 78.4138, "label": "Near", "source": "gps"},
        )
        self.client.put(
            "/api/drivers/location",
            headers=d_near_hdr,
            json={"lat": 17.4860, "lng": 78.4138, "label": "Closer", "source": "gps"},
        )
        self.assertEqual(self.client.post(f"/api/rides/{bk_id}/start", headers=d_near_hdr).status_code, 200)
        self.assertEqual(self.client.post(f"/api/rides/{bk_id}/complete", headers=d_near_hdr).status_code, 200)

        types = [n["type"] for n in self.client.get("/api/notifications", headers=p_hdr).get_json()["notifications"]]
        self.assertIn("ride_requested", types)
        self.assertIn("driver_accepted", types)
        self.assertEqual(types.count("driver_approaching"), 1)
        self.assertIn("ride_started", types)
        self.assertIn("ride_completed", types)

    # ------------------------------------------------------------------
    # FEATURE 3: Parcel Delivery + Hashed OTP + Rate Limiting + Dispatch
    # ------------------------------------------------------------------
    def test_parcel_validation_and_vehicle_eligibility(self):
        p_hdr, _ = self._register_passenger("pv-p@test.local", "Sender")
        bike_hdr, _ = self._register_driver("pv-bike@test.local", "bike", "TS-09-BK-0001")
        auto_hdr, _ = self._register_driver("pv-auto@test.local", "auto", "TS-09-AU-0001")
        car_hdr, _ = self._register_driver("pv-car@test.local", "economy", "TS-09-CR-0001")

        for h in (bike_hdr, auto_hdr, car_hdr):
            self._bring_driver_online(h, 17.4855, 78.4140)

        # Validation failures
        self.assertEqual(self._create_parcel(p_hdr, size="xl").status_code, 400)
        self.assertEqual(self._create_parcel(p_hdr, category="explosives").status_code, 400)
        out_res = self.client.post(
            "/api/parcels",
            headers=p_hdr,
            json={
                "pickup": self.pickup,
                "destination": {"address": "Delhi", "lat": 28.6139, "lng": 77.2090},
                "sender_name": "Arjun",
                "sender_phone": "9876543210",
                "recipient_name": "Kiran",
                "recipient_phone": "9876501234",
                "category": "documents",
                "size": "small",
            },
        )
        self.assertEqual(out_res.status_code, 400)

        # Large parcel eligible only to economy/premium (not bike or auto)
        res = self._create_parcel(p_hdr, size="large", category="small_box")
        self.assertEqual(res.status_code, 201, res.get_json())
        large_id = res.get_json()["parcel"]["id"]

        self.assertEqual(len(self.client.get("/api/parcels/driver", headers=bike_hdr).get_json()["incoming_parcels"]), 0)
        self.assertEqual(len(self.client.get("/api/parcels/driver", headers=auto_hdr).get_json()["incoming_parcels"]), 0)
        self.assertEqual(len(self.client.get("/api/parcels/driver", headers=car_hdr).get_json()["incoming_parcels"]), 1)

        # Bike cannot force-accept large parcel
        self.assertEqual(self.client.post(f"/api/parcels/{large_id}/accept", headers=bike_hdr).status_code, 403)

    def test_parcel_atomic_accept_otp_rate_limit_and_privacy(self):
        p1_hdr, _ = self._register_passenger("po-p1@test.local", "Sender1")
        p2_hdr, _ = self._register_passenger("po-p2@test.local", "Sender2")
        d1_hdr, _ = self._register_driver("po-d1@test.local", "economy", "TS-09-PO-0001")
        d2_hdr, _ = self._register_driver("po-d2@test.local", "economy", "TS-09-PO-0002")
        d_stale_hdr, d_stale = self._register_driver("po-ds@test.local", "economy", "TS-09-PO-0003")

        self._bring_driver_online(d1_hdr, 17.4860, 78.4140)
        self._bring_driver_online(d2_hdr, 17.4870, 78.4145)
        self._bring_driver_online(d_stale_hdr, 17.4855, 78.4140)
        stale_ts = (datetime.now(timezone.utc) - timedelta(seconds=600)).isoformat()
        d_stale_id = d_stale["_id"] if "_id" in d_stale else d_stale["id"]
        d_stale_doc = get_store().drivers.find_one({"_id": d_stale_id})
        stale_loc = dict(d_stale_doc["current_location"])
        stale_loc["updated_at"] = stale_ts
        get_store().drivers.update_one({"_id": d_stale_id}, {"$set": {"current_location": stale_loc}})

        created = self._create_parcel(p1_hdr, size="small")
        self.assertEqual(created.status_code, 201, created.get_json())
        body = created.get_json()
        parcel_id = body["parcel"]["id"]
        otp = body["recipient_otp"]
        self.assertRegex(otp, r"^\d{6}$")

        # Raw DB stores scrypt hash only, NEVER plaintext OTP
        raw_doc = get_store().parcels.find_one({"_id": parcel_id})
        self.assertNotIn("recipient_otp", raw_doc)
        self.assertNotEqual(raw_doc["recipient_otp_hash"], otp)
        self.assertTrue(raw_doc["recipient_otp_hash"].startswith("scrypt:"))

        # Stale GPS driver does not see request
        self.assertEqual(len(self.client.get("/api/parcels/driver", headers=d_stale_hdr).get_json()["incoming_parcels"]), 0)

        # Cross-passenger blocked
        self.assertEqual(self.client.get(f"/api/parcels/{parcel_id}", headers=p2_hdr).status_code, 403)
        self.assertEqual(self.client.post(f"/api/parcels/{parcel_id}/cancel", headers=p2_hdr).status_code, 403)

        # Atomic dual accept: exactly 1 succeeds
        def _accept(hdr):
            with self.app.test_client() as c:
                return c.post(f"/api/parcels/{parcel_id}/accept", headers=hdr).status_code

        with ThreadPoolExecutor(max_workers=2) as ex:
            codes = list(ex.map(_accept, [d1_hdr, d2_hdr]))
        self.assertEqual(sorted(codes), [200, 409])
        winner_hdr = d1_hdr if codes[0] == 200 else d2_hdr

        # Driver response NEVER leaks OTP or otp_hash
        drv_view = self.client.get(f"/api/parcels/{parcel_id}", headers=winner_hdr).get_json()["parcel"]
        self.assertNotIn("otp_hash", drv_view)
        self.assertNotIn("recipient_otp_hash", drv_view)
        self.assertNotIn("recipient_otp", drv_view)
        self.assertNotIn(otp, json.dumps(drv_view))

        # Busy driver cannot accept a ride while serving active parcel
        ride_res = self.client.post(
            "/api/rides",
            headers=p2_hdr,
            json={"pickup": self.pickup, "destination": self.dest, "category": "economy"},
        )
        ride_id = ride_res.get_json()["booking"]["id"]
        self.assertEqual(self.client.post(f"/api/rides/{ride_id}/accept", headers=winner_hdr).status_code, 409)

        # Pickup -> cancel blocked after pickup -> in-transit
        self.assertEqual(self.client.post(f"/api/parcels/{parcel_id}/pickup", headers=winner_hdr).status_code, 200)
        self.assertEqual(self.client.post(f"/api/parcels/{parcel_id}/cancel", headers=p1_hdr).status_code, 409)
        self.assertEqual(self.client.post(f"/api/parcels/{parcel_id}/in-transit", headers=winner_hdr).status_code, 200)

        # Wrong OTP attempts: 4 fail with 400, 5th locks with 429
        wrong = "000000" if otp != "000000" else "999999"
        for i in range(4):
            r = self.client.post(f"/api/parcels/{parcel_id}/deliver", headers=winner_hdr, json={"otp": wrong})
            self.assertEqual(r.status_code, 400, f"attempt {i+1}: {r.get_json()}")
        r_lock = self.client.post(f"/api/parcels/{parcel_id}/deliver", headers=winner_hdr, json={"otp": wrong})
        self.assertEqual(r_lock.status_code, 429)
        # Even right OTP rejected during lock
        self.assertEqual(
            self.client.post(f"/api/parcels/{parcel_id}/deliver", headers=winner_hdr, json={"otp": otp}).status_code,
            429,
        )

        # Passenger regenerates OTP -> resets lock -> delivery succeeds
        regen = self.client.post(f"/api/parcels/{parcel_id}/regenerate-otp", headers=p1_hdr)
        self.assertEqual(regen.status_code, 200)
        new_otp = regen.get_json()["recipient_otp"]
        deliv = self.client.post(f"/api/parcels/{parcel_id}/deliver", headers=winner_hdr, json={"otp": new_otp})
        self.assertEqual(deliv.status_code, 200, deliv.get_json())
        self.assertEqual(deliv.get_json()["parcel"]["status"], "delivered")
        self.assertTrue(deliv.get_json()["parcel"]["otp_verified"])

        # Notifications emitted for parcel milestones
        p_notifs = [n["type"] for n in self.client.get("/api/notifications", headers=p1_hdr).get_json()["notifications"]]
        for expected in ("parcel_requested", "parcel_accepted", "parcel_picked_up", "parcel_in_transit", "parcel_delivered"):
            self.assertIn(expected, p_notifs)

    # ------------------------------------------------------------------
    # FEATURE 4: Early Drop-off + Intelligent AI Companion (Mocked!)
    # ------------------------------------------------------------------
    def test_early_dropoff_request_decline_and_accept(self):
        p_hdr, _ = self._register_passenger("ed-p@test.local", "Rider")
        other_hdr, _ = self._register_passenger("ed-p2@test.local", "Other")
        d_hdr, _ = self._register_driver("ed-d@test.local", "economy", "TS-09-ED-0001")
        self._bring_driver_online(d_hdr, 17.4860, 78.4140)

        bk_id = self.client.post(
            "/api/rides",
            headers=p_hdr,
            json={"pickup": self.pickup, "destination": self.dest, "category": "economy"},
        ).get_json()["booking"]["id"]

        # Rejected while requested
        self.assertEqual(
            self.client.post(f"/api/rides/{bk_id}/early-dropoff", headers=p_hdr, json={"location": self.early_stop}).status_code,
            409,
        )

        self.client.post(f"/api/rides/{bk_id}/accept", headers=d_hdr)
        self.assertEqual(
            self.client.post(f"/api/rides/{bk_id}/early-dropoff", headers=p_hdr, json={"location": self.early_stop}).status_code,
            409,
        )

        self.client.post(f"/api/rides/{bk_id}/start", headers=d_hdr)

        # Cross-passenger blocked
        self.assertEqual(
            self.client.post(f"/api/rides/{bk_id}/early-dropoff", headers=other_hdr, json={"location": self.early_stop}).status_code,
            403,
        )

        # Passenger requests -> driver declines (destination unchanged)
        req1 = self.client.post(
            f"/api/rides/{bk_id}/early-dropoff",
            headers=p_hdr,
            json={"location": self.early_stop, "reason": "Stopping near metro"},
        )
        self.assertEqual(req1.status_code, 200, req1.get_json())
        self.assertEqual(req1.get_json()["booking"]["early_dropoff_request"]["status"], "pending")

        dec = self.client.post(
            f"/api/rides/{bk_id}/early-dropoff/respond",
            headers=d_hdr,
            json={"decision": "decline"},
        )
        self.assertEqual(dec.status_code, 200)
        self.assertEqual(dec.get_json()["booking"]["early_dropoff_request"]["status"], "declined")
        self.assertEqual(dec.get_json()["booking"]["destination"]["address"], self.dest["address"])

        # Passenger requests again -> driver accepts (updates dest, keeps original_destination, stays in_progress)
        self.client.post(
            f"/api/rides/{bk_id}/early-dropoff",
            headers=p_hdr,
            json={"location": self.early_stop},
        )
        acc = self.client.post(
            f"/api/rides/{bk_id}/early-dropoff/respond",
            headers=d_hdr,
            json={"decision": "accept"},
        )
        self.assertEqual(acc.status_code, 200)
        bk = acc.get_json()["booking"]
        self.assertEqual(bk["status"], "in_progress")
        self.assertEqual(bk["early_dropoff_request"]["status"], "accepted")
        self.assertEqual(bk["destination"]["address"], self.early_stop["address"])
        self.assertEqual(bk["original_destination"]["address"], self.dest["address"])
        self.assertFalse(bk["early_dropoff_request"].get("fare_recalculated"))
        self.assertIn("not automatically recalculated", bk["status_history"][-1]["note"])

    def test_cancelled_parcel_cannot_progress_and_busy_ride_driver_blocked_from_parcels(self):
        p_hdr, _ = self._register_passenger("cb-p@test.local", "Sender")
        other_p_hdr, _ = self._register_passenger("cb-p2@test.local", "Other")
        d_hdr, _ = self._register_driver("cb-d@test.local", "economy", "TS-09-CB-0001")
        self._bring_driver_online(d_hdr, 17.4860, 78.4140)

        # 1) Cancelled parcel cannot be accepted, picked up, moved in_transit, or delivered
        created = self._create_parcel(p_hdr, size="small")
        self.assertEqual(created.status_code, 201, created.get_json())
        c_body = created.get_json()
        cancelled_id = c_body["parcel"]["id"]
        cancelled_otp = c_body["recipient_otp"]

        # Cross-passenger cannot regenerate OTP
        self.assertEqual(self.client.post(f"/api/parcels/{cancelled_id}/regenerate-otp", headers=other_p_hdr).status_code, 403)

        self.assertEqual(self.client.post(f"/api/parcels/{cancelled_id}/accept", headers=d_hdr).status_code, 200)
        self.assertEqual(self.client.post(f"/api/parcels/{cancelled_id}/cancel", headers=p_hdr).status_code, 200)
        self.assertEqual(self.client.post(f"/api/parcels/{cancelled_id}/pickup", headers=d_hdr).status_code, 409)
        self.assertEqual(self.client.post(f"/api/parcels/{cancelled_id}/in-transit", headers=d_hdr).status_code, 409)
        self.assertEqual(
            self.client.post(f"/api/parcels/{cancelled_id}/deliver", headers=d_hdr, json={"otp": cancelled_otp}).status_code,
            409,
        )

        # 2) Driver with an active ride cannot see or accept a new parcel
        ride_id = self.client.post(
            "/api/rides",
            headers=p_hdr,
            json={"pickup": self.pickup, "destination": self.dest, "category": "economy"},
        ).get_json()["booking"]["id"]
        self.assertEqual(self.client.post(f"/api/rides/{ride_id}/accept", headers=d_hdr).status_code, 200)

        p2_id = self._create_parcel(other_p_hdr, size="small").get_json()["parcel"]["id"]
        self.assertEqual(len(self.client.get("/api/parcels/driver", headers=d_hdr).get_json()["incoming_parcels"]), 0)
        self.assertEqual(self.client.post(f"/api/parcels/{p2_id}/accept", headers=d_hdr).status_code, 409)

    @patch("app.services.ai_providers.requests.post")
    def test_ai_companion_style_context_multilingual_and_pending_actions(self, mock_post):
        p1_hdr, _ = self._register_passenger("ai2-p1@test.local", "Rider1")
        p2_hdr, _ = self._register_passenger("ai2-p2@test.local", "Rider2")
        d_hdr, _ = self._register_driver("ai2-d@test.local", "economy", "TS-09-AI-0001")
        self._bring_driver_online(d_hdr, 17.4860, 78.4140)

        # Create a private past ride for p2 (must NEVER appear in p1's AI context)
        p2_bk = self.client.post(
            "/api/rides",
            headers=p2_hdr,
            json={"pickup": self.pickup, "destination": {"address": "Secret P2 Place", "lat": 17.4483, "lng": 78.3915}, "category": "economy"},
        ).get_json()["booking"]["id"]
        self.client.post(f"/api/rides/{p2_bk}/cancel", headers=p2_hdr)

        # Create a parcel for p1 (OTP must NEVER appear in AI prompt)
        p1_parcel = self._create_parcel(p1_hdr, size="small").get_json()
        p1_otp = p1_parcel["recipient_otp"]

        # Create an active ride for p1
        p1_bk = self.client.post(
            "/api/rides",
            headers=p1_hdr,
            json={"pickup": self.pickup, "destination": self.dest, "category": "economy"},
        ).get_json()["booking"]
        p1_bk_id = p1_bk["id"]

        # 1) First message in English -> greeting rule ON, stars stripped, cancel pending_action (NO auto-cancel!)
        mock_post.return_value = _mock_openai_reply("Hello! **Please confirm** cancellation below.")
        r1 = self.client.post(
            "/api/ai/chat",
            headers=p1_hdr,
            json={"message": "Cancel my current ride", "language": "en"},
        )
        self.assertEqual(r1.status_code, 200, r1.get_json())
        b1 = r1.get_json()
        self.assertEqual(b1["assistant_message"]["content"], "Hello! Please confirm cancellation below.")
        self.assertEqual(b1["pending_action"]["type"], "cancel_ride")
        self.assertTrue(b1["pending_action"]["cancellable"])
        self.assertEqual(b1["pending_action"]["booking_id"], p1_bk_id)

        # Ride MUST still be 'requested' in DB (no silent auto-cancel)
        self.assertEqual(
            get_store().bookings.find_one({"_id": p1_bk_id})["status"],
            "requested",
        )

        # Inspect system prompt sent to mocked provider
        sys1 = mock_post.call_args_list[0].kwargs["json"]["messages"][0]["content"]
        self.assertIn("first message in the conversation", sys1)
        self.assertNotIn("Secret P2 Place", sys1)
        self.assertNotIn(p1_otp, sys1)
        self.assertNotIn("recipient_otp_hash", sys1)
        self.assertIn(p1_parcel["parcel"]["parcel_code"], sys1)

        # 2) Follow-up in Telugu -> no repeat greeting rule
        mock_post.return_value = _mock_openai_reply("మీ పార్సెల్ ప్రస్తుతం రిక్వెస్టెడ్ స్థితిలో ఉంది.")
        r2 = self.client.post(
            "/api/ai/chat",
            headers=p1_hdr,
            json={
                "conversation_id": b1["conversation"]["id"],
                "message": "నా పార్సెల్ స్థితి ఏమిటి?",
                "language": "te",
            },
        )
        self.assertEqual(r2.status_code, 200)
        sys2 = mock_post.call_args_list[1].kwargs["json"]["messages"][0]["content"]
        self.assertIn("do NOT greet again", sys2)
        self.assertIn("Telugu", sys2)

        # 3) Hindi message when ride is in_progress -> early_dropoff pending_action eligible
        self.client.post(f"/api/rides/{p1_bk_id}/accept", headers=d_hdr)
        self.client.post(f"/api/rides/{p1_bk_id}/start", headers=d_hdr)
        mock_post.return_value = _mock_openai_reply("कृपया नीचे दिए गए कार्ड से नया स्टॉप चुनें।")
        r3 = self.client.post(
            "/api/ai/chat",
            headers=p1_hdr,
            json={
                "conversation_id": b1["conversation"]["id"],
                "message": "Drop me early near JNTU",
                "language": "hi",
            },
        )
        self.assertEqual(r3.status_code, 200)
        self.assertEqual(r3.get_json()["pending_action"]["type"], "early_dropoff")
        self.assertTrue(r3.get_json()["pending_action"]["eligible"])


if __name__ == "__main__":
    unittest.main()
