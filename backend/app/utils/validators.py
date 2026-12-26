"""Input validation utilities."""

import re
from typing import Any, Dict, Tuple
from .errors import APIError

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^[0-9+\-\s()]{7,18}$")


def require_json(payload: Any) -> Dict[str, Any]:
    if not isinstance(payload, dict):
        raise APIError("Request body must be valid JSON.", 400, "INVALID_JSON")
    return payload


def validate_email(email: Any) -> str:
    value = str(email or "").strip().lower()
    if not EMAIL_RE.match(value):
        raise APIError("Please enter a valid email address.", 400, "INVALID_EMAIL")
    return value


COMMON_WEAK_PASSWORDS = {
    "password",
    "passw0rd",
    "qwerty",
    "qwertyuiop",
    "letmein",
    "iloveyou",
    "welcome",
    "admin",
    "monkey",
    "dragon",
    "football",
    "baseball",
    "sunshine",
    "princess",
    "abc123",
    "abcdef",
    "abcdef12",
    "login",
    "master",
    "hello",
    "freedom",
    "whatever",
    "trustno1",
    "superman",
    "starwars",
    "secret",
    "12345678",
    "123456789",
    "1234567890",
    "987654321",
}


def validate_password(password: Any) -> str:
    """Authoritative server-side password policy (min 8 chars, mixed case, digit, non-trivial)."""
    value = str(password or "")
    if len(value) < 8:
        raise APIError("Password must be at least 8 characters long.", 400, "WEAK_PASSWORD")
    if len(value) > 128:
        raise APIError("Password must be 128 characters or fewer.", 400, "WEAK_PASSWORD")
    lower = value.lower()
    if (
        lower in COMMON_WEAK_PASSWORDS
        or re.fullmatch(r"(.)\1+", value)
        or re.fullmatch(r"0?123456789?0?", value)
    ):
        raise APIError(
            "This password is too common or predictable. Choose a stronger password.",
            400,
            "WEAK_PASSWORD",
        )
    if not (re.search(r"[a-z]", value) and re.search(r"[A-Z]", value)):
        raise APIError(
            "Password must include both uppercase and lowercase letters.",
            400,
            "WEAK_PASSWORD",
        )
    if not re.search(r"\d", value):
        raise APIError(
            "Password must include at least one number.",
            400,
            "WEAK_PASSWORD",
        )
    return value


def validate_name(name: Any, field: str = "Name") -> str:
    value = str(name or "").strip()
    if len(value) < 2 or len(value) > 80:
        raise APIError(f"{field} must be between 2 and 80 characters.", 400, "INVALID_NAME")
    return value


def validate_phone(phone: Any) -> str:
    value = str(phone or "").strip()
    if not PHONE_RE.match(value):
        raise APIError("Please enter a valid phone number.", 400, "INVALID_PHONE")
    return value


def validate_coordinates(lat: Any, lng: Any, label: str = "Location") -> Tuple[float, float]:
    try:
        lat_f = float(lat)
        lng_f = float(lng)
    except (TypeError, ValueError):
        raise APIError(f"{label} coordinates must be valid numbers.", 400, "INVALID_COORDS")
    if not (-90 <= lat_f <= 90 and -180 <= lng_f <= 180):
        raise APIError(f"{label} coordinates are out of range.", 400, "COORDS_OUT_OF_RANGE")
    return round(lat_f, 6), round(lng_f, 6)


def validate_location_obj(loc: Any, label: str = "Location") -> Dict[str, Any]:
    if not isinstance(loc, dict):
        raise APIError(f"{label} is required.", 400, "INVALID_LOCATION")
    address = str(loc.get("address") or "").strip()
    if len(address) < 2:
        raise APIError(f"{label} address is required.", 400, "INVALID_ADDRESS")
    lat, lng = validate_coordinates(loc.get("lat"), loc.get("lng"), label)
    return {"address": address[:240], "lat": lat, "lng": lng}
