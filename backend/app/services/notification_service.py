"""Persistent idempotent notification service for passengers and drivers."""

import uuid
from typing import Any, Dict, List, Optional

from ..extensions import get_store
from ..models.schemas import utc_now_iso
from ..repositories.store import DuplicateRecordError
from ..utils.errors import APIError
from .dispatch_service import find_eligible_drivers_for_pickup


def serialize_notification(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": doc["_id"],
        "user_id": doc["user_id"],
        "role": doc["role"],
        "type": doc["type"],
        "title": doc["title"],
        "body": doc["body"],
        "entity_type": doc.get("entity_type"),
        "entity_id": doc.get("entity_id"),
        "link_path": doc.get("link_path"),
        "is_read": bool(doc.get("is_read", False)),
        "read_at": doc.get("read_at"),
        "created_at": doc.get("created_at"),
    }


def create_notification(
    user_id: str,
    role: str,
    notif_type: str,
    title: str,
    body: str,
    *,
    event_key: str,
    entity_type: Optional[str] = None,
    entity_id: Optional[str] = None,
    link_path: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Create a persistent notification strictly once per `event_key`.
    Repeated calls with the same event_key are ignored idempotently.
    """
    if not user_id or not role or not event_key:
        return None
    store = get_store()
    doc = {
        "_id": f"ntf_{uuid.uuid4().hex[:12]}",
        "event_key": event_key,
        "user_id": user_id,
        "role": role,
        "type": notif_type,
        "title": title.strip()[:120],
        "body": body.strip()[:300],
        "entity_type": entity_type,
        "entity_id": entity_id,
        "link_path": link_path,
        "is_read": False,
        "read_at": None,
        "created_at": utc_now_iso(),
    }
    try:
        store.notifications.insert_one(doc)
        return serialize_notification(doc)
    except DuplicateRecordError:
        return None


def notify_eligible_drivers_for_request(
    *,
    category: str,
    pickup_lat: float,
    pickup_lng: float,
    notif_type: str,
    title: str,
    body: str,
    entity_type: str,
    entity_id: str,
    link_path: str,
) -> int:
    """Send notifications ONLY to eligible online, free, fresh-GPS drivers within 10 km."""
    eligible = find_eligible_drivers_for_pickup(category, pickup_lat, pickup_lng)
    created = 0
    for _, drv in eligible:
        res = create_notification(
            drv["_id"],
            "driver",
            notif_type,
            title,
            body,
            event_key=f"{entity_type}:{entity_id}:req_driver:{drv['_id']}",
            entity_type=entity_type,
            entity_id=entity_id,
            link_path=link_path,
        )
        if res:
            created += 1
    return created


def list_notifications(user_id: str, role: str, limit: int = 50) -> Dict[str, Any]:
    store = get_store()
    safe_limit = max(1, min(100, int(limit)))
    docs = store.notifications.find_many(
        {"user_id": user_id, "role": role},
        sort_key="created_at",
        descending=True,
        limit=safe_limit,
    )
    unread = store.notifications.count(
        {"user_id": user_id, "role": role, "is_read": False}
    )
    return {
        "notifications": [serialize_notification(d) for d in docs],
        "unread_count": int(unread),
    }


def get_unread_count(user_id: str, role: str) -> int:
    store = get_store()
    return int(
        store.notifications.count(
            {"user_id": user_id, "role": role, "is_read": False}
        )
    )


def mark_notification_read(notif_id: str, user_id: str, role: str) -> Dict[str, Any]:
    store = get_store()
    existing = store.notifications.find_one({"_id": notif_id})
    if not existing:
        raise APIError("Notification not found.", 404, "NOTIFICATION_NOT_FOUND")
    if existing.get("user_id") != user_id or existing.get("role") != role:
        raise APIError("You do not have access to this notification.", 403, "FORBIDDEN")
    if existing.get("is_read"):
        return serialize_notification(existing)
    now = utc_now_iso()
    updated = store.notifications.update_one(
        {"_id": notif_id, "user_id": user_id, "role": role},
        {"$set": {"is_read": True, "read_at": now}},
    )
    return serialize_notification(updated or existing)


def mark_all_notifications_read(user_id: str, role: str) -> int:
    store = get_store()
    unread_docs = store.notifications.find_many(
        {"user_id": user_id, "role": role, "is_read": False},
        limit=500,
    )
    now = utc_now_iso()
    updated_count = 0
    for doc in unread_docs:
        res = store.notifications.update_one(
            {"_id": doc["_id"], "user_id": user_id, "role": role, "is_read": False},
            {"$set": {"is_read": True, "read_at": now}},
        )
        if res:
            updated_count += 1
    return updated_count
