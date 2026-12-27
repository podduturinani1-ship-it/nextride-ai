import os
import re
import secrets
from dotenv import load_dotenv

load_dotenv()

_PLACEHOLDER_SECRET = "replace-with-a-secure-random-secret-key"


def redact_mongo_uri(uri: str) -> str:
    """Mask username/password credentials in MongoDB URIs before logging or returning errors."""
    if not uri:
        return ""
    return re.sub(r"(mongodb(?:\+srv)?://)([^/\s]+)@", r"\1***:***@", uri)


def validate_runtime_config(config_obj) -> None:
    """Validate critical runtime settings safely (also callable in tests)."""
    is_prod = bool(getattr(config_obj, "IS_PRODUCTION", False))
    secret = str(getattr(config_obj, "SECRET_KEY", "") or "").strip()
    using_ephemeral = bool(getattr(config_obj, "USING_EPHEMERAL_SECRET", False))
    allow_fallback = bool(getattr(config_obj, "ALLOW_IN_MEMORY_FALLBACK", True))
    mongo_uri = str(getattr(config_obj, "MONGO_URI", "") or "").strip()

    if is_prod:
        if using_ephemeral or not secret or secret == _PLACEHOLDER_SECRET:
            raise RuntimeError(
                "SECRET_KEY environment variable must be set to a strong random value in production."
            )
        if len(secret) < 32:
            raise RuntimeError(
                "SECRET_KEY must be at least 32 characters in production."
            )

    if not allow_fallback and not mongo_uri:
        raise RuntimeError(
            "MONGO_URI must be configured when ALLOW_IN_MEMORY_FALLBACK is false."
        )


class Config:
    """Environment-driven application configuration."""

    ENV = os.getenv("FLASK_ENV", "development").strip().lower()
    IS_PRODUCTION = ENV == "production"
    DEBUG = (not IS_PRODUCTION) and (
        os.getenv("FLASK_DEBUG", "true").lower() in ("1", "true", "yes")
    )
    PORT = int(os.getenv("PORT", "5000"))

    _raw_secret = os.getenv("SECRET_KEY", "").strip()
    if _raw_secret and _raw_secret != _PLACEHOLDER_SECRET:
        if IS_PRODUCTION and len(_raw_secret) < 32:
            raise RuntimeError(
                "SECRET_KEY must be at least 32 characters in production."
            )
        SECRET_KEY = _raw_secret
        USING_EPHEMERAL_SECRET = False
    else:
        if IS_PRODUCTION:
            raise RuntimeError(
                "SECRET_KEY environment variable must be set to a strong random value in production."
            )
        # Ephemeral dev-only key so secrets are never hardcoded in source control.
        SECRET_KEY = secrets.token_hex(32)
        USING_EPHEMERAL_SECRET = True

    JWT_EXPIRY_HOURS = int(os.getenv("JWT_EXPIRY_HOURS", "24"))
    # Max age (seconds) of a verified device GPS fix accepted for going online & dispatch
    GPS_MAX_AGE_SECONDS = int(os.getenv("GPS_MAX_AGE_SECONDS", "120"))
    # Real server-enforced dispatch radius (km) from passenger pickup to driver GPS
    DISPATCH_RADIUS_KM = float(os.getenv("DISPATCH_RADIUS_KM", "10.0"))

    MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017").strip()
    MONGO_DB_NAME = os.getenv("MONGO_DB_NAME", "nextride_ai").strip() or "nextride_ai"
    MONGO_SERVER_SELECTION_TIMEOUT_MS = int(
        os.getenv("MONGO_SERVER_SELECTION_TIMEOUT_MS", "3000")
    )
    # In production, never silently fall back to non-persistent memory unless explicitly forced.
    _default_fallback = "false" if IS_PRODUCTION else "true"
    ALLOW_IN_MEMORY_FALLBACK = os.getenv(
        "ALLOW_IN_MEMORY_FALLBACK", _default_fallback
    ).lower() in ("1", "true", "yes")

    CORS_ORIGINS = [
        origin.strip()
        for origin in os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",")
        if origin.strip()
    ]

    NOMINATIM_BASE_URL = os.getenv(
        "NOMINATIM_BASE_URL", "https://nominatim.openstreetmap.org"
    ).rstrip("/")
    NOMINATIM_USER_AGENT = os.getenv(
        "NOMINATIM_USER_AGENT", "NextRideAI-Stage1-CollegeProject/1.0 (local-dev)"
    )
    OSRM_BASE_URL = os.getenv(
        "OSRM_BASE_URL", "https://router.project-osrm.org"
    ).rstrip("/")
    EXTERNAL_HTTP_TIMEOUT = float(os.getenv("EXTERNAL_HTTP_TIMEOUT", "8"))

    SEED_DEMO_DATA = (not IS_PRODUCTION) and (
        os.getenv("SEED_DEMO_DATA", "true").lower() in ("1", "true", "yes")
    )

    # Hyderabad operating region bounds (env-configurable)
    SERVICE_AREA_ENFORCED = os.getenv("SERVICE_AREA_ENFORCED", "true").lower() in (
        "1",
        "true",
        "yes",
    )
    SERVICE_MIN_LAT = float(os.getenv("SERVICE_MIN_LAT", "17.05"))
    SERVICE_MAX_LAT = float(os.getenv("SERVICE_MAX_LAT", "17.85"))
    SERVICE_MIN_LNG = float(os.getenv("SERVICE_MIN_LNG", "78.00"))
    SERVICE_MAX_LNG = float(os.getenv("SERVICE_MAX_LNG", "78.85"))
    SERVICE_MAX_RADIUS_KM = float(os.getenv("SERVICE_MAX_RADIUS_KM", "65.0"))

    # AI Travel Companion (Phase 1 & 2 — backend-only, provider-independent)
    AI_PROVIDER = os.getenv("AI_PROVIDER", "openai").strip().lower()
    OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "").strip()
    OPENAI_BASE_URL = os.getenv(
        "OPENAI_BASE_URL", "https://api.openai.com/v1"
    ).rstrip("/")
    # Intentionally empty by default: configure an explicit model via env var (no invented defaults)
    AI_MODEL = os.getenv("AI_MODEL", "").strip()
    GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
    GEMINI_BASE_URL = os.getenv(
        "GEMINI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta"
    ).rstrip("/")
    GEMINI_MODEL = os.getenv("GEMINI_MODEL", "").strip()
    AI_REQUEST_TIMEOUT_SECONDS = float(os.getenv("AI_REQUEST_TIMEOUT_SECONDS", "20"))
    AI_MAX_MESSAGE_LENGTH = int(os.getenv("AI_MAX_MESSAGE_LENGTH", "2000"))
    AI_CONTEXT_MESSAGE_LIMIT = int(os.getenv("AI_CONTEXT_MESSAGE_LIMIT", "12"))
    AI_CHAT_RATE_LIMIT_PER_MIN = int(os.getenv("AI_CHAT_RATE_LIMIT_PER_MIN", "15"))
    AI_API_RATE_LIMIT_PER_MIN = int(os.getenv("AI_API_RATE_LIMIT_PER_MIN", "60"))
