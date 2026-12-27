"""Tests for AI Travel Companion Phase 2: status, grounded Hyderabad places, rollback, summaries, and reviews."""

import os
import unittest
from unittest.mock import MagicMock, patch
import requests

os.environ.setdefault("MONGO_URI", "mongodb://127.0.0.1:27099")
os.environ.setdefault("MONGO_SERVER_SELECTION_TIMEOUT_MS", "200")
os.environ.setdefault("ALLOW_IN_MEMORY_FALLBACK", "true")
os.environ.setdefault("SEED_DEMO_DATA", "true")

from app import create_app
from app.extensions import get_store
from app.services.ai_service import ai_rate_limiter


class Phase2AIConfig:
    TESTING = True
    ENV = "development"
    IS_PRODUCTION = False
    DEBUG = False
    SECRET_KEY = "ai-phase2-test-secret-key-at-least-32-chars"
    USING_EPHEMERAL_SECRET = False
    JWT_EXPIRY_HOURS = 24
    GPS_MAX_AGE_SECONDS = 120
    MONGO_URI = "mongodb://127.0.0.1:27099"
    MONGO_DB_NAME = "nextride_ai_phase2_unit_test"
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
    AI_PROVIDER = "openai"
    OPENAI_API_KEY = "sk-test-fake-phase2-key"
    OPENAI_BASE_URL = "https://api.openai.com/v1"
    AI_MODEL = "test-model-id"
    AI_REQUEST_TIMEOUT_SECONDS = 5.0
    AI_MAX_MESSAGE_LENGTH = 2000
    AI_CONTEXT_MESSAGE_LIMIT = 4
    AI_CHAT_RATE_LIMIT_PER_MIN = 30
    AI_API_RATE_LIMIT_PER_MIN = 100


def _fake_nominatim_places():
    resp = MagicMock()
    resp.raise_for_status.return_value = None
    resp.json.return_value = [
        {
            "name": "Bawarchi Restaurant",
            "display_name": "Bawarchi Restaurant, RTC X Roads, Hyderabad",
            "lat": "17.4065",
            "lon": "78.4969",
            "type": "restaurant",
            "address": {"suburb": "RTC X Roads", "city": "Hyderabad"},
        },
        {
            "name": "Outside City Cafe",
            "display_name": "Outside City Cafe, Delhi",
            "lat": "28.6139",
            "lon": "77.2090",
            "type": "cafe",
            "address": {"city": "Delhi"},
        },
    ]
    return resp


def _fake_ai_reply(text: str):
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "model": "test-model-id",
        "choices": [{"message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
    }
    return resp


class AIPhase2Tests(unittest.TestCase):
    def setUp(self):
        ai_rate_limiter.reset()
        self.app = create_app(Phase2AIConfig)
        self.client = self.app.test_client()
        self.store = get_store()

        p1 = self.client.post(
            "/api/auth/login",
            json={"email": "passenger@nextride.demo", "password": "DemoPass123", "role": "passenger"},
        )
        self.p1_hdr = {"Authorization": f"Bearer {p1.get_json()['token']}"}

        p2 = self.client.post(
            "/api/auth/register",
            json={
                "role": "passenger",
                "name": "Second Rider",
                "email": "second-p2@example.com",
                "phone": "+919800099988",
                "password": "Password123",
            },
        )
        self.p2_hdr = {"Authorization": f"Bearer {p2.get_json()['token']}"}

        d1 = self.client.post(
            "/api/auth/login",
            json={"email": "driver@nextride.demo", "password": "DemoDriver123", "role": "driver"},
        )
        self.d_hdr = {"Authorization": f"Bearer {d1.get_json()['token']}"}
        self.d_id = d1.get_json()["user"]["id"]
        self.client.put(
            "/api/drivers/location",
            json={"lat": 17.4190, "lng": 78.4420, "label": "Banjara Hills", "source": "gps"},
            headers=self.d_hdr,
        )
        self.client.put(
            "/api/drivers/availability",
            json={"is_online": True},
            headers=self.d_hdr,
        )

    def test_status_endpoint_exposes_no_secrets(self):
        self.assertEqual(self.client.get("/api/ai/status").status_code, 401)
        res = self.client.get("/api/ai/status", headers=self.p1_hdr)
        self.assertEqual(res.status_code, 200)
        body = res.get_json()
        self.assertTrue(body["configured"])
        self.assertEqual(body["places_source"], "openstreetmap_nominatim")
        self.assertNotIn("sk-test-fake", str(body))
        self.assertIn("te", body["supported_languages"])
        self.assertIn("hi", body["supported_languages"])

    def test_hyderabad_recommendations_filters_out_of_area_and_marks_unavailable_fields(self):
        # Out-of-Hyderabad anchor rejected
        bad = self.client.get(
            "/api/ai/recommendations?category=restaurants&lat=28.6139&lng=77.2090",
            headers=self.p1_hdr,
        )
        self.assertEqual(bad.status_code, 400)

        with patch("app.services.places_service.requests.get", return_value=_fake_nominatim_places()):
            res = self.client.get(
                "/api/ai/recommendations?category=restaurants&lat=17.4177&lng=78.4399",
                headers=self.p1_hdr,
            )
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertEqual(len(data["places"]), 1)
        place = data["places"][0]
        self.assertEqual(place["name"], "Bawarchi Restaurant")
        self.assertIsNone(place["rating"])
        self.assertIsNone(place["price_level"])
        self.assertIsNone(place["opening_hours"])
        self.assertIn("google.com/maps", place["maps_url"])

        # Upstream error handled honestly
        with patch("app.services.places_service.requests.get", side_effect=requests.Timeout()):
            err = self.client.get(
                "/api/ai/recommendations?category=food", headers=self.p1_hdr
            )
        self.assertEqual(err.status_code, 200)
        self.assertEqual(err.get_json()["source"], "unavailable")
        self.assertEqual(err.get_json()["places"], [])

    def test_provider_failure_rolls_back_pending_user_message_for_clean_retry(self):
        with patch("app.services.ai_providers.requests.post", side_effect=requests.Timeout()):
            res = self.client.post(
                "/api/ai/chat",
                json={"message": "Retry me", "language": "en"},
                headers=self.p1_hdr,
            )
        self.assertEqual(res.status_code, 504)
        self.assertEqual(self.store.ai_conversations.count({}), 0)
        self.assertEqual(self.store.ai_messages.count({}), 0)

    def test_chat_attaches_grounded_places_and_creates_rolling_summary(self):
        def fake_ai(url, headers=None, json=None, timeout=None):
            return _fake_ai_reply("Here are grounded options.")

        with patch("app.services.places_service.requests.get", return_value=_fake_nominatim_places()):
            with patch("app.services.ai_providers.requests.post", side_effect=fake_ai):
                r1 = self.client.post(
                    "/api/ai/chat",
                    json={"message": "Best biryani restaurant nearby", "language": "en"},
                    headers=self.p1_hdr,
                )
                self.assertEqual(r1.status_code, 200)
                body = r1.get_json()
                conv_id = body["conversation"]["id"]
                self.assertEqual(len(body["recommendations"]), 1)
                self.assertEqual(body["recommendations"][0]["name"], "Bawarchi Restaurant")

                # Add 3 more turns -> 8 messages (> AI_CONTEXT_MESSAGE_LIMIT=4 + 2) -> rolling summary generated
                for i in range(3):
                    self.client.post(
                        "/api/ai/chat",
                        json={"conversation_id": conv_id, "message": f"Follow up topic {i}"},
                        headers=self.p1_hdr,
                    )

        detail = self.client.get(f"/api/ai/conversations/{conv_id}", headers=self.p1_hdr).get_json()
        self.assertIsNotNone(detail["conversation"]["summary"])
        self.assertIn("Earlier passenger requests:", detail["conversation"]["summary"])

    def test_post_ride_review_eligibility_ownership_uniqueness_and_no_driver_mutation(self):
        # Record initial driver rating/earnings
        drv_before = self.store.drivers.find_one({"_id": self.d_id})

        # Create ride & complete it via real lifecycle
        bk = self.client.post(
            "/api/rides",
            json={
                "pickup": {"address": "Banjara Hills", "lat": 17.4177, "lng": 78.4399},
                "destination": {"address": "HITEC City", "lat": 17.4488, "lng": 78.3827},
                "category": "economy",
            },
            headers=self.p1_hdr,
        ).get_json()["booking"]

        # Review BEFORE completion must fail (409)
        early = self.client.post(
            "/api/reviews",
            json={"booking_id": bk["id"], "rating": 5},
            headers=self.p1_hdr,
        )
        self.assertEqual(early.status_code, 409)

        # Complete ride as driver
        self.client.post(f"/api/rides/{bk['id']}/accept", headers=self.d_hdr)
        self.client.post(f"/api/rides/{bk['id']}/start", headers=self.d_hdr)
        done = self.client.post(f"/api/rides/{bk['id']}/complete", headers=self.d_hdr)
        self.assertEqual(done.status_code, 200)

        # Eligible list includes completed booking
        elig = self.client.get("/api/reviews/eligible", headers=self.p1_hdr).get_json()["eligible_rides"]
        self.assertEqual([e["booking_id"] for e in elig], [bk["id"]])

        # Cross-passenger review blocked (403)
        foreign = self.client.post(
            "/api/reviews",
            json={"booking_id": bk["id"], "rating": 5},
            headers=self.p2_hdr,
        )
        self.assertEqual(foreign.status_code, 403)

        # Invalid ratings rejected (400)
        for bad_rating in (0, 6, True, "5"):
            r = self.client.post(
                "/api/reviews",
                json={"booking_id": bk["id"], "rating": bad_rating},
                headers=self.p1_hdr,
            )
            self.assertEqual(r.status_code, 400)

        # Too-long comment rejected (400)
        self.assertEqual(
            self.client.post(
                "/api/reviews",
                json={"booking_id": bk["id"], "rating": 4, "comment": "x" * 601},
                headers=self.p1_hdr,
            ).status_code,
            400,
        )

        # Valid submission succeeds (201)
        ok = self.client.post(
            "/api/reviews",
            json={
                "booking_id": bk["id"],
                "rating": 5,
                "comment": "Smooth ride!",
                "source": "chat_confirmed",
            },
            headers=self.p1_hdr,
        )
        self.assertEqual(ok.status_code, 201)
        self.assertEqual(ok.get_json()["review"]["rating"], 5)

        # Duplicate review rejected (409)
        dup = self.client.post(
            "/api/reviews",
            json={"booking_id": bk["id"], "rating": 3},
            headers=self.p1_hdr,
        )
        self.assertEqual(dup.status_code, 409)
        self.assertEqual(dup.get_json()["error"]["code"], "REVIEW_EXISTS")

        # No longer appears in eligible list
        elig_after = self.client.get("/api/reviews/eligible", headers=self.p1_hdr).get_json()["eligible_rides"]
        self.assertEqual(elig_after, [])

        # Driver rating was NOT altered by review submission
        drv_after = self.store.drivers.find_one({"_id": self.d_id})
        self.assertEqual(drv_before["rating"], drv_after["rating"])


if __name__ == "__main__":
    unittest.main()
