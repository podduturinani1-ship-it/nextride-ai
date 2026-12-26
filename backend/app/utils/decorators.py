"""Authentication & role-based authorization decorators."""

from functools import wraps
from typing import Optional
from flask import g, request
import jwt

from ..services.auth_service import decode_token
from .errors import APIError


def auth_required(role: Optional[str] = None):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            header = request.headers.get("Authorization", "")
            if not header.startswith("Bearer "):
                raise APIError("Authentication token is required.", 401, "AUTH_REQUIRED")
            token = header.split(" ", 1)[1].strip()
            if not token:
                raise APIError("Authentication token is empty.", 401, "AUTH_REQUIRED")
            try:
                payload = decode_token(token)
            except jwt.ExpiredSignatureError:
                raise APIError("Session expired. Please sign in again.", 401, "TOKEN_EXPIRED")
            except jwt.InvalidTokenError:
                raise APIError("Invalid authentication token.", 401, "INVALID_TOKEN")

            user_role = payload.get("role")
            if role and user_role != role:
                raise APIError(
                    f"This endpoint requires a {role} account.",
                    403,
                    "FORBIDDEN_ROLE",
                )
            g.current_user_id = payload.get("sub")
            g.current_user_role = user_role
            return fn(*args, **kwargs)

        return wrapper

    return decorator
