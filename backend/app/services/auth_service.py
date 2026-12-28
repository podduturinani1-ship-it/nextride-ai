"""Authentication service: secure password hashing and JWT token handling."""

from datetime import datetime, timedelta, timezone
import uuid
from typing import Any, Dict, Tuple
from flask import current_app
import jwt
from werkzeug.security import check_password_hash, generate_password_hash

from ..extensions import get_store
from ..models.constants import VALID_DRIVER_VEHICLE_TYPES, VALID_ROLES
from ..models.schemas import sanitize_driver_self, sanitize_user_self, utc_now_iso
from ..repositories.store import DuplicateRecordError
from ..utils.errors import APIError
from ..utils.validators import (
    validate_email,
    validate_name,
    validate_password,
    validate_phone,
)


def hash_password(password: str) -> str:
    return generate_password_hash(password, method="scrypt")


def verify_password(password_hash: str, password: str) -> bool:
    return check_password_hash(password_hash, password)


def create_token(user_id: str, role: str) -> str:
    now = datetime.now(timezone.utc)
    expiry = now + timedelta(hours=current_app.config["JWT_EXPIRY_HOURS"])
    payload = {
        "sub": user_id,
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int(expiry.timestamp()),
    }
    return jwt.encode(payload, current_app.config["SECRET_KEY"], algorithm="HS256")


def decode_token(token: str) -> Dict[str, Any]:
    return jwt.decode(
        token,
        current_app.config["SECRET_KEY"],
        algorithms=["HS256"],
    )


def register_user(data: Dict[str, Any]) -> Tuple[str, Dict[str, Any]]:
    role = str(data.get("role") or "passenger").strip().lower()
    if role not in VALID_ROLES:
        raise APIError("Role must be either 'passenger' or 'driver'.", 400, "INVALID_ROLE")

    name = validate_name(data.get("name"), "Full name")
    email = validate_email(data.get("email"))
    phone = validate_phone(data.get("phone"))
    password = validate_password(data.get("password"))

    store = get_store()
    # Prevent duplicate emails within the same role collection
    if role == "passenger":
        if store.users.find_one({"email": email}):
            raise APIError("An account with this email already exists.", 409, "EMAIL_EXISTS")
        doc = {
            "_id": f"usr_{uuid.uuid4().hex[:12]}",
            "role": "passenger",
            "name": name,
            "email": email,
            "phone": phone,
            "password_hash": hash_password(password),
            "saved_locations": [],
            "created_at": utc_now_iso(),
        }
        try:
            store.users.insert_one(doc)
        except DuplicateRecordError:
            raise APIError("An account with this email already exists.", 409, "EMAIL_EXISTS")
        return create_token(doc["_id"], "passenger"), sanitize_user_self(doc)

    # Driver registration
    if store.drivers.find_one({"email": email}):
        raise APIError("A driver account with this email already exists.", 409, "EMAIL_EXISTS")

    vehicle_type = str(data.get("vehicle_type") or "").strip().lower()
    if vehicle_type not in VALID_DRIVER_VEHICLE_TYPES:
        allowed = ", ".join(sorted(VALID_DRIVER_VEHICLE_TYPES))
        raise APIError(
            f"Unsupported vehicle type. Choose one of: {allowed}.",
            400,
            "INVALID_VEHICLE_TYPE",
        )
    vehicle_model = str(data.get("vehicle_model") or "").strip()
    vehicle_plate = str(data.get("vehicle_plate") or "").strip().upper()
    if len(vehicle_model) < 2:
        raise APIError("Vehicle model is required.", 400, "INVALID_VEHICLE_MODEL")
    if len(vehicle_plate) < 4:
        raise APIError("Vehicle plate number is required.", 400, "INVALID_VEHICLE_PLATE")

    doc = {
        "_id": f"drv_{uuid.uuid4().hex[:12]}",
        "role": "driver",
        "name": name,
        "email": email,
        "phone": phone,
        "password_hash": hash_password(password),
        "vehicle_type": vehicle_type,
        "vehicle_model": vehicle_model[:60],
        "vehicle_plate": vehicle_plate[:20],
        "is_online": False,
        "current_location": None,
        "rating": None,
        "total_trips": 0,
        "total_earnings": 0.0,
        "created_at": utc_now_iso(),
    }
    try:
        store.drivers.insert_one(doc)
    except DuplicateRecordError:
        raise APIError("A driver account with this email already exists.", 409, "EMAIL_EXISTS")
    return create_token(doc["_id"], "driver"), sanitize_driver_self(doc)


def login_user(data: Dict[str, Any]) -> Tuple[str, Dict[str, Any]]:
    role = str(data.get("role") or "passenger").strip().lower()
    if role not in VALID_ROLES:
        raise APIError("Role must be either 'passenger' or 'driver'.", 400, "INVALID_ROLE")

    email = validate_email(data.get("email"))
    password = str(data.get("password") or "")
    if not password:
        raise APIError("Password is required.", 400, "PASSWORD_REQUIRED")

    store = get_store()
    col = store.users if role == "passenger" else store.drivers
    doc = col.find_one({"email": email})
    if not doc or not verify_password(doc["password_hash"], password):
        raise APIError("Invalid email or password.", 401, "INVALID_CREDENTIALS")

    profile = sanitize_user_self(doc) if role == "passenger" else sanitize_driver_self(doc)
    return create_token(doc["_id"], role), profile


def get_current_profile(user_id: str, role: str) -> Dict[str, Any]:
    store = get_store()
    if role == "passenger":
        doc = store.users.find_one({"_id": user_id})
        if not doc:
            raise APIError("Passenger account not found.", 404, "USER_NOT_FOUND")
        return sanitize_user_self(doc)
    doc = store.drivers.find_one({"_id": user_id})
    if not doc:
        raise APIError("Driver account not found.", 404, "DRIVER_NOT_FOUND")
    return sanitize_driver_self(doc)
