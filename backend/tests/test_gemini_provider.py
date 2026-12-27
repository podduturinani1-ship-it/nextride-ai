"""Unit tests for GeminiProvider and provider-factory switching (zero live API calls)."""

import os
import unittest
from unittest.mock import MagicMock, patch
import requests

os.environ.setdefault("MONGO_URI", "mongodb://127.0.0.1:27099")
os.environ.setdefault("MONGO_SERVER_SELECTION_TIMEOUT_MS", "200")
os.environ.setdefault("ALLOW_IN_MEMORY_FALLBACK", "true")
os.environ.setdefault("SEED_DEMO_DATA", "true")

from app import create_app
from app.services.ai_providers import GeminiProvider, OpenAIProvider, create_ai_provider
from app.services.ai_service import ai_rate_limiter
from app.utils.errors import APIError


class GeminiTestConfig:
    TESTING = True
    ENV = "development"
    IS_PRODUCTION = False
    DEBUG = False
    SECRET_KEY = "gemini-test-secret-key-at-least-32-chars"
    USING_EPHEMERAL_SECRET = False
    JWT_EXPIRY_HOURS = 24
    GPS_MAX_AGE_SECONDS = 120
    MONGO_URI = "mongodb://127.0.0.1:27099"
    MONGO_DB_NAME = "nextride_gemini_unit_test"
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
    AI_PROVIDER = "gemini"
    OPENAI_API_KEY = ""
    OPENAI_BASE_URL = "https://api.openai.com/v1"
    AI_MODEL = ""
    GEMINI_API_KEY = "AIza-fake-gemini-key-do-not-leak-12345"
    GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
    GEMINI_MODEL = "models/gemini-2.5-flash"
    AI_REQUEST_TIMEOUT_SECONDS = 10.0
    AI_MAX_MESSAGE_LENGTH = 2000
    AI_CONTEXT_MESSAGE_LIMIT = 6
    AI_CHAT_RATE_LIMIT_PER_MIN = 20
    AI_API_RATE_LIMIT_PER_MIN = 60


def _fake_gemini_response(text: str, status: int = 200):
    resp = MagicMock()
    resp.status_code = status
    resp.json.return_value = {
        "modelVersion": "gemini-2.5-flash",
        "candidates": [
            {
                "content": {
                    "role": "model",
                    "parts": [
                        {"text": "internal thought", "thought": True},
                        {"text": text},
                    ],
                },
                "finishReason": "STOP",
            }
        ],
    }
    return resp


class GeminiProviderTests(unittest.TestCase):
    def test_factory_selects_gemini_and_preserves_openai(self):
        gp = create_ai_provider(
            {"AI_PROVIDER": "gemini", "GEMINI_API_KEY": "k", "GEMINI_MODEL": "models/gemini-2.5-flash"}
        )
        self.assertIsInstance(gp, GeminiProvider)
        self.assertTrue(gp.is_configured)
        self.assertEqual(gp.model_name, "gemini-2.5-flash")

        op = create_ai_provider(
            {"AI_PROVIDER": "openai", "OPENAI_API_KEY": "k", "AI_MODEL": "gpt-4.1-mini"}
        )
        self.assertIsInstance(op, OpenAIProvider)
        self.assertTrue(op.is_configured)

        with self.assertRaises(APIError) as ctx:
            create_ai_provider({"AI_PROVIDER": "unknown"})
        self.assertEqual(ctx.exception.status_code, 503)

    def test_unconfigured_gemini_returns_503_without_http(self):
        gp = GeminiProvider(api_key="", model="gemini-2.5-flash")
        self.assertFalse(gp.is_configured)
        with patch("app.services.ai_providers.requests.post") as mock_post:
            with self.assertRaises(APIError) as ctx:
                gp.generate_reply([{"role": "user", "content": "Hello"}])
            mock_post.assert_not_called()
        self.assertEqual(ctx.exception.status_code, 503)
        self.assertEqual(ctx.exception.code, "AI_NOT_CONFIGURED")

    def test_system_instruction_history_mapping_and_header_auth(self):
        captured = {}

        def fake_post(url, headers=None, json=None, timeout=None):
            captured["url"] = url
            captured["headers"] = headers
            captured["json"] = json
            return _fake_gemini_response("నమస్కారం! చార్మినార్ చూడవచ్చు.")

        gp = GeminiProvider(api_key="AIza-secret-test", model="models/gemini-2.5-flash")
        with patch("app.services.ai_providers.requests.post", side_effect=fake_post):
            res = gp.generate_reply(
                [
                    {"role": "system", "content": "Respond in Telugu."},
                    {"role": "user", "content": "Hi"},
                    {"role": "assistant", "content": "Hello!"},
                    {"role": "user", "content": "Places?"},
                ]
            )

        # Key sent in header, NEVER in URL query string
        self.assertNotIn("AIza-secret-test", captured["url"])
        self.assertEqual(captured["headers"]["x-goog-api-key"], "AIza-secret-test")
        self.assertIn("system_instruction", captured["json"])
        self.assertEqual(captured["json"]["system_instruction"]["parts"][0]["text"], "Respond in Telugu.")
        roles = [c["role"] for c in captured["json"]["contents"]]
        self.assertEqual(roles, ["user", "model", "user"])
        # Thought part filtered out cleanly
        self.assertEqual(res.content, "నమస్కారం! చార్మినార్ చూడవచ్చు.")
        self.assertEqual(res.provider, "gemini")
        self.assertEqual(res.model, "gemini-2.5-flash")

    def test_error_mapping_never_leaks_key(self):
        gp = GeminiProvider(api_key="AIza-secret-key-999", model="gemini-2.5-flash")

        # Timeout -> 504
        with patch("app.services.ai_providers.requests.post", side_effect=requests.Timeout()):
            with self.assertRaises(APIError) as ctx:
                gp.generate_reply([{"role": "user", "content": "hi"}])
            self.assertEqual(ctx.exception.status_code, 504)

        # Connection error -> 502 without leaking key
        with patch(
            "app.services.ai_providers.requests.post",
            side_effect=requests.ConnectionError("AIza-secret-key-999"),
        ):
            with self.assertRaises(APIError) as ctx:
                gp.generate_reply([{"role": "user", "content": "hi"}])
            self.assertEqual(ctx.exception.status_code, 502)
            self.assertNotIn("AIza-secret-key-999", ctx.exception.message)

        # HTTP 429 RESOURCE_EXHAUSTED -> 429 AI_QUOTA_EXHAUSTED
        quota_resp = MagicMock()
        quota_resp.status_code = 429
        quota_resp.json.return_value = {"error": {"status": "RESOURCE_EXHAUSTED"}}
        with patch("app.services.ai_providers.requests.post", return_value=quota_resp):
            with self.assertRaises(APIError) as ctx:
                gp.generate_reply([{"role": "user", "content": "hi"}])
            self.assertEqual(ctx.exception.status_code, 429)
            self.assertEqual(ctx.exception.code, "AI_QUOTA_EXHAUSTED")

        # HTTP 404 unsupported model -> 502
        not_found = MagicMock()
        not_found.status_code = 404
        with patch("app.services.ai_providers.requests.post", return_value=not_found):
            with self.assertRaises(APIError) as ctx:
                gp.generate_reply([{"role": "user", "content": "hi"}])
            self.assertEqual(ctx.exception.status_code, 502)

        # Empty candidates -> 502
        empty = MagicMock()
        empty.status_code = 200
        empty.json.return_value = {"candidates": []}
        with patch("app.services.ai_providers.requests.post", return_value=empty):
            with self.assertRaises(APIError) as ctx:
                gp.generate_reply([{"role": "user", "content": "hi"}])
            self.assertEqual(ctx.exception.status_code, 502)

    def test_chat_endpoint_works_with_gemini_provider(self):
        ai_rate_limiter.reset()
        app = create_app(GeminiTestConfig)
        client = app.test_client()
        login = client.post(
            "/api/auth/login",
            json={"email": "passenger@nextride.demo", "password": "DemoPass123", "role": "passenger"},
        )
        hdr = {"Authorization": f"Bearer {login.get_json()['token']}"}

        st = client.get("/api/ai/status", headers=hdr)
        self.assertEqual(st.status_code, 200)
        self.assertEqual(st.get_json()["provider"], "gemini")
        self.assertTrue(st.get_json()["configured"])
        self.assertNotIn("AIza-fake", st.get_data(as_text=True))

        with patch("app.services.ai_providers.requests.post", return_value=_fake_gemini_response("Ready to help!")):
            res = client.post(
                "/api/ai/chat",
                json={"message": "Hello companion", "language": "en"},
                headers=hdr,
            )
        self.assertEqual(res.status_code, 200)
        body = res.get_json()
        self.assertEqual(body["assistant_message"]["provider"], "gemini")
        self.assertEqual(body["assistant_message"]["content"], "Ready to help!")
        self.assertNotIn("AIza-fake", res.get_data(as_text=True))


if __name__ == "__main__":
    unittest.main()
