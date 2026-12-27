"""Unit & integration tests for AI Travel Companion Phase 1 (isolated, zero live API calls)."""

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


class BaseAIConfig:
    TESTING = True
    ENV = "development"
    IS_PRODUCTION = False
    DEBUG = False
    SECRET_KEY = "ai-phase1-test-secret-key-at-least-32-chars"
    USING_EPHEMERAL_SECRET = False
    JWT_EXPIRY_HOURS = 24
    GPS_MAX_AGE_SECONDS = 120
    MONGO_URI = "mongodb://127.0.0.1:27099"
    MONGO_DB_NAME = "nextride_ai_phase1_unit_test"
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
    OPENAI_API_KEY = ""
    OPENAI_BASE_URL = "https://api.openai.com/v1"
    AI_MODEL = ""
    AI_REQUEST_TIMEOUT_SECONDS = 5.0
    AI_MAX_MESSAGE_LENGTH = 500
    AI_CONTEXT_MESSAGE_LIMIT = 4
    AI_CHAT_RATE_LIMIT_PER_MIN = 15
    AI_API_RATE_LIMIT_PER_MIN = 60


class ConfiguredAIConfig(BaseAIConfig):
    OPENAI_API_KEY = "sk-test-fake-do-not-leak-987654321"
    AI_MODEL = "test-model-id"


class RateLimitedAIConfig(ConfiguredAIConfig):
    AI_CHAT_RATE_LIMIT_PER_MIN = 2


def _mock_openai_response(text: str, status: int = 200, model: str = "test-model-id"):
    resp = MagicMock()
    resp.status_code = status
    resp.json.return_value = {
        "model": model,
        "choices": [{"message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
    }
    return resp


class AIPhase1Tests(unittest.TestCase):
    def setUp(self):
        ai_rate_limiter.reset()
        self.app = create_app(ConfiguredAIConfig)
        self.client = self.app.test_client()
        self.store = get_store()

        # Passenger A (seeded)
        p1 = self.client.post(
            "/api/auth/login",
            json={"email": "passenger@nextride.demo", "password": "DemoPass123", "role": "passenger"},
        )
        self.p1_hdr = {"Authorization": f"Bearer {p1.get_json()['token']}"}
        self.p1_id = p1.get_json()["user"]["id"]

        # Passenger B (fresh registration)
        p2 = self.client.post(
            "/api/auth/register",
            json={
                "role": "passenger",
                "name": "Other Passenger",
                "email": "other-ai@example.com",
                "phone": "+919888877766",
                "password": "Password123",
            },
        )
        self.p2_hdr = {"Authorization": f"Bearer {p2.get_json()['token']}"}

        # Driver (must be denied on all /api/ai/* endpoints)
        d1 = self.client.post(
            "/api/auth/login",
            json={"email": "driver@nextride.demo", "password": "DemoDriver123", "role": "driver"},
        )
        self.d_hdr = {"Authorization": f"Bearer {d1.get_json()['token']}"}

    def test_auth_and_role_enforcement_on_all_endpoints(self):
        routes = [
            ("POST", "/api/ai/chat", {"message": "Hello"}),
            ("GET", "/api/ai/conversations", None),
            ("GET", "/api/ai/conversations/aic_000000000000", None),
            ("DELETE", "/api/ai/conversations/aic_000000000000", None),
            ("GET", "/api/ai/preferences", None),
            ("PUT", "/api/ai/preferences", {"language": "te"}),
            ("DELETE", "/api/ai/preferences", None),
        ]
        for method, path, payload in routes:
            fn = getattr(self.client, method.lower())
            unauth = fn(path, json=payload) if payload is not None else fn(path)
            self.assertEqual(unauth.status_code, 401, f"Expected 401 on {method} {path}")

            drv = (
                fn(path, json=payload, headers=self.d_hdr)
                if payload is not None
                else fn(path, headers=self.d_hdr)
            )
            self.assertEqual(drv.status_code, 403, f"Expected 403 for driver on {method} {path}")

    def test_missing_api_key_or_model_returns_503_without_fabricating_or_calling_provider(self):
        ai_rate_limiter.reset()
        unconf_app = create_app(BaseAIConfig)
        unconf_client = unconf_app.test_client()
        login = unconf_client.post(
            "/api/auth/login",
            json={"email": "passenger@nextride.demo", "password": "DemoPass123", "role": "passenger"},
        )
        hdr = {"Authorization": f"Bearer {login.get_json()['token']}"}

        with patch("app.services.ai_providers.requests.post") as mock_post:
            res = unconf_client.post(
                "/api/ai/chat",
                json={"message": "Suggest spots near Banjara Hills", "language": "en"},
                headers=hdr,
            )
            mock_post.assert_not_called()

        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.get_json()["error"]["code"], "AI_NOT_CONFIGURED")
        # Ensure nothing was stored as a fake conversation or reply
        convs = unconf_client.get("/api/ai/conversations", headers=hdr).get_json()["conversations"]
        self.assertEqual(convs, [])

    def test_message_and_language_validation(self):
        for bad in ({"message": ""}, {"message": "   "}, {"message": 123}, {"message": "a" * 501}):
            res = self.client.post("/api/ai/chat", json=bad, headers=self.p1_hdr)
            self.assertEqual(res.status_code, 400, f"Expected 400 for {bad}")

        bad_lang = self.client.post(
            "/api/ai/chat",
            json={"message": "Hi", "language": "fr"},
            headers=self.p1_hdr,
        )
        self.assertEqual(bad_lang.status_code, 400)
        self.assertEqual(bad_lang.get_json()["error"]["code"], "INVALID_LANGUAGE")

    def test_preferences_permission_update_and_delete(self):
        # Default before saving anything
        default_res = self.client.get("/api/ai/preferences", headers=self.p1_hdr)
        self.assertEqual(default_res.status_code, 200)
        prefs = default_res.get_json()["preferences"]
        self.assertEqual(prefs["language"], "en")
        self.assertFalse(prefs["memory_enabled"])
        self.assertFalse(prefs["has_saved_preferences"])

        # Saving personal preferences WITHOUT memory_enabled must fail
        denied = self.client.put(
            "/api/ai/preferences",
            json={
                "language": "te",
                "memory_enabled": False,
                "remembered_notes": ["Prefers quiet rides"],
            },
            headers=self.p1_hdr,
        )
        self.assertEqual(denied.status_code, 400)
        self.assertEqual(denied.get_json()["error"]["code"], "MEMORY_PERMISSION_REQUIRED")

        # Language alone works without enabling memory
        lang_only = self.client.put(
            "/api/ai/preferences",
            json={"language": "te", "memory_enabled": False},
            headers=self.p1_hdr,
        )
        self.assertEqual(lang_only.status_code, 200)
        self.assertEqual(lang_only.get_json()["preferences"]["language"], "te")
        self.assertFalse(lang_only.get_json()["preferences"]["memory_enabled"])

        # Opting into memory allows saving preferences
        opt_in = self.client.put(
            "/api/ai/preferences",
            json={
                "language": "hi",
                "memory_enabled": True,
                "preferred_vehicle_category": "economy",
                "travel_style": "Budget-friendly",
                "remembered_notes": ["Likes metro options for long trips"],
            },
            headers=self.p1_hdr,
        )
        self.assertEqual(opt_in.status_code, 200)
        p = opt_in.get_json()["preferences"]
        self.assertTrue(p["memory_enabled"])
        self.assertEqual(p["language"], "hi")
        self.assertEqual(p["preferred_vehicle_category"], "economy")
        self.assertEqual(p["remembered_notes"], ["Likes metro options for long trips"])

        # Turning memory OFF clears remembered fields immediately
        opt_out = self.client.put(
            "/api/ai/preferences",
            json={"memory_enabled": False},
            headers=self.p1_hdr,
        )
        self.assertEqual(opt_out.status_code, 200)
        p_off = opt_out.get_json()["preferences"]
        self.assertFalse(p_off["memory_enabled"])
        self.assertIsNone(p_off["preferred_vehicle_category"])
        self.assertEqual(p_off["remembered_notes"], [])

        # Delete removes record completely
        deleted = self.client.delete("/api/ai/preferences", headers=self.p1_hdr)
        self.assertEqual(deleted.status_code, 200)
        self.assertTrue(deleted.get_json()["deleted"])
        self.assertFalse(deleted.get_json()["preferences"]["has_saved_preferences"])

    def test_chat_context_isolation_bounded_window_and_cascade_delete(self):
        # Create an active ride for Passenger A so trusted read-only context includes it
        bk = self.client.post(
            "/api/rides",
            json={
                "pickup": {"address": "Banjara Hills", "lat": 17.4177, "lng": 78.4399},
                "destination": {"address": "HITEC City", "lat": 17.4488, "lng": 78.3827},
                "category": "economy",
            },
            headers=self.p1_hdr,
        ).get_json()["booking"]

        # Opt into memory
        self.client.put(
            "/api/ai/preferences",
            json={
                "language": "te",
                "memory_enabled": True,
                "remembered_notes": ["Prefers coffee stops"],
            },
            headers=self.p1_hdr,
        )

        captured_payloads = []

        def fake_post(url, headers=None, json=None, timeout=None):
            captured_payloads.append({"url": url, "headers": headers, "json": json})
            return _mock_openai_response(f"Reply #{len(captured_payloads)}")

        with patch("app.services.ai_providers.requests.post", side_effect=fake_post):
            # Turn 1 creates conversation
            r1 = self.client.post(
                "/api/ai/chat",
                json={"message": "First question", "language": "te"},
                headers=self.p1_hdr,
            )
            self.assertEqual(r1.status_code, 200)
            conv_id = r1.get_json()["conversation"]["id"]

            # Seed summary and push 2 more turns so total messages = 6 (> AI_CONTEXT_MESSAGE_LIMIT=4)
            self.store.ai_conversations.update_one(
                {"_id": conv_id}, {"$set": {"summary": "Earlier summary about Hyderabad trip."}}
            )
            self.client.post(
                "/api/ai/chat",
                json={"conversation_id": conv_id, "message": "Second question"},
                headers=self.p1_hdr,
            )
            self.client.post(
                "/api/ai/chat",
                json={"conversation_id": conv_id, "message": "Third question"},
                headers=self.p1_hdr,
            )

        # Verify bounded context & read-only trip context & no leaked driver email/phone
        last_msgs = captured_payloads[-1]["json"]["messages"]
        sys_prompt = last_msgs[0]["content"]
        self.assertIn("Telugu", sys_prompt)
        self.assertIn(bk["booking_code"], sys_prompt)
        self.assertIn("Earlier summary about Hyderabad trip.", sys_prompt)
        self.assertIn("Prefers coffee stops", sys_prompt)
        self.assertNotIn("driver@nextride.demo", sys_prompt)
        self.assertNotIn("98111", sys_prompt)
        # 1 system + at most AI_CONTEXT_MESSAGE_LIMIT (4) conversation messages
        self.assertLessEqual(len(last_msgs), 5)

        # Full history still preserved in DB (6 messages across 3 turns)
        detail = self.client.get(f"/api/ai/conversations/{conv_id}", headers=self.p1_hdr)
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(len(detail.get_json()["messages"]), 6)

        # Passenger B cannot view, continue, or delete Passenger A's conversation
        self.assertEqual(
            self.client.get(f"/api/ai/conversations/{conv_id}", headers=self.p2_hdr).status_code,
            403,
        )
        self.assertEqual(
            self.client.delete(f"/api/ai/conversations/{conv_id}", headers=self.p2_hdr).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/ai/chat",
                json={"conversation_id": conv_id, "message": "Hijack"},
                headers=self.p2_hdr,
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.get("/api/ai/conversations", headers=self.p2_hdr).get_json()["conversations"],
            [],
        )

        # Passenger A deletes conversation -> cascades to ai_messages
        del_res = self.client.delete(f"/api/ai/conversations/{conv_id}", headers=self.p1_hdr)
        self.assertEqual(del_res.status_code, 200)
        self.assertEqual(del_res.get_json()["deleted_messages"], 6)
        self.assertEqual(self.store.ai_messages.count({"conversation_id": conv_id}), 0)
        self.assertEqual(
            self.client.get(f"/api/ai/conversations/{conv_id}", headers=self.p1_hdr).status_code,
            404,
        )

    def test_provider_timeout_errors_and_invalid_responses_never_leak_key(self):
        # Timeout -> 504
        with patch("app.services.ai_providers.requests.post", side_effect=requests.Timeout()):
            r = self.client.post("/api/ai/chat", json={"message": "Hello"}, headers=self.p1_hdr)
        self.assertEqual(r.status_code, 504)
        self.assertEqual(r.get_json()["error"]["code"], "AI_TIMEOUT")
        self.assertNotIn("sk-test-fake", r.get_data(as_text=True))

        # Connection failure -> 502
        with patch(
            "app.services.ai_providers.requests.post",
            side_effect=requests.ConnectionError("secret sk-test-fake-do-not-leak-987654321"),
        ):
            r = self.client.post("/api/ai/chat", json={"message": "Hello"}, headers=self.p1_hdr)
        self.assertEqual(r.status_code, 502)
        self.assertEqual(r.get_json()["error"]["code"], "AI_PROVIDER_UNAVAILABLE")
        self.assertNotIn("sk-test-fake", r.get_data(as_text=True))

        # HTTP 429 -> 429
        rate_resp = MagicMock()
        rate_resp.status_code = 429
        with patch("app.services.ai_providers.requests.post", return_value=rate_resp):
            r = self.client.post("/api/ai/chat", json={"message": "Hello"}, headers=self.p1_hdr)
        self.assertEqual(r.status_code, 429)
        self.assertEqual(r.get_json()["error"]["code"], "AI_PROVIDER_RATE_LIMITED")

        # HTTP 500 -> 502
        err_resp = MagicMock()
        err_resp.status_code = 500
        with patch("app.services.ai_providers.requests.post", return_value=err_resp):
            r = self.client.post("/api/ai/chat", json={"message": "Hello"}, headers=self.p1_hdr)
        self.assertEqual(r.status_code, 502)
        self.assertEqual(r.get_json()["error"]["code"], "AI_PROVIDER_ERROR")

        # Invalid JSON -> 502
        bad_json = MagicMock()
        bad_json.status_code = 200
        bad_json.json.side_effect = ValueError("not json")
        with patch("app.services.ai_providers.requests.post", return_value=bad_json):
            r = self.client.post("/api/ai/chat", json={"message": "Hello"}, headers=self.p1_hdr)
        self.assertEqual(r.status_code, 502)
        self.assertEqual(r.get_json()["error"]["code"], "AI_INVALID_RESPONSE")

        # Empty choices -> 502
        empty_choices = MagicMock()
        empty_choices.status_code = 200
        empty_choices.json.return_value = {"choices": []}
        with patch("app.services.ai_providers.requests.post", return_value=empty_choices):
            r = self.client.post("/api/ai/chat", json={"message": "Hello"}, headers=self.p1_hdr)
        self.assertEqual(r.status_code, 502)
        self.assertEqual(r.get_json()["error"]["code"], "AI_INVALID_RESPONSE")

    def test_chat_rate_limit_enforced(self):
        ai_rate_limiter.reset()
        rl_app = create_app(RateLimitedAIConfig)
        rl_client = rl_app.test_client()
        login = rl_client.post(
            "/api/auth/login",
            json={"email": "passenger@nextride.demo", "password": "DemoPass123", "role": "passenger"},
        )
        hdr = {"Authorization": f"Bearer {login.get_json()['token']}"}

        with patch(
            "app.services.ai_providers.requests.post",
            return_value=_mock_openai_response("Ok"),
        ):
            self.assertEqual(
                rl_client.post("/api/ai/chat", json={"message": "1"}, headers=hdr).status_code, 200
            )
            self.assertEqual(
                rl_client.post("/api/ai/chat", json={"message": "2"}, headers=hdr).status_code, 200
            )
            blocked = rl_client.post("/api/ai/chat", json={"message": "3"}, headers=hdr)
            self.assertEqual(blocked.status_code, 429)
            self.assertEqual(blocked.get_json()["error"]["code"], "AI_RATE_LIMITED")


if __name__ == "__main__":
    unittest.main()
