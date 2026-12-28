"""AI Travel Companion service: conversations, history, preferences, rate limiting, and chat."""

from collections import defaultdict, deque
import re
import threading
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

from flask import current_app

from ..extensions import get_store
from ..models.constants import VALID_VEHICLE_TYPES
from ..models.schemas import utc_now_iso
from ..repositories.store import DuplicateRecordError
from ..utils.errors import APIError
from .ai_context_service import (
    build_provider_messages,
    build_system_prompt,
    build_trusted_trip_context,
)
from .ai_providers import create_ai_provider
from .places_service import detect_recommendation_intent, search_hyderabad_recommendations
from .review_service import list_eligible_completed_rides

RETENTION_POLICY = (
    "Full conversation history is stored until you delete a conversation. "
    "Personal travel preferences are stored only when memory is explicitly enabled "
    "and are cleared immediately when memory is disabled or preferences are deleted."
)

SUPPORTED_LANGUAGES = {"en", "te", "hi"}
CONVERSATION_ID_RE = re.compile(r"^aic_[a-f0-9]{12}$")


class _SlidingWindowRateLimiter:
    """Thread-safe per-key sliding-window rate limiter (per process)."""

    def __init__(self) -> None:
        self._buckets: Dict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, limit: int, window_seconds: float = 60.0) -> None:
        if limit <= 0:
            return
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            q = self._buckets[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= limit:
                raise APIError(
                    "Too many AI requests. Please wait a moment and try again.",
                    429,
                    "AI_RATE_LIMITED",
                )
            q.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


ai_rate_limiter = _SlidingWindowRateLimiter()


def enforce_ai_rate_limit(passenger_id: str, bucket: str = "api") -> None:
    if bucket == "chat":
        limit = int(current_app.config.get("AI_CHAT_RATE_LIMIT_PER_MIN", 15))
    else:
        limit = int(current_app.config.get("AI_API_RATE_LIMIT_PER_MIN", 60))
    ai_rate_limiter.check(f"{bucket}:{passenger_id}", limit, window_seconds=60.0)


def validate_language(raw: Any, default: str = "en") -> str:
    if raw is None or str(raw).strip() == "":
        return default
    lang = str(raw).strip().lower()
    if lang not in SUPPORTED_LANGUAGES:
        raise APIError(
            "Language must be one of: en (English), te (Telugu), hi (Hindi).",
            400,
            "INVALID_LANGUAGE",
        )
    return lang


def validate_message_text(raw: Any) -> str:
    if not isinstance(raw, str):
        raise APIError("Message text must be a string.", 400, "INVALID_MESSAGE")
    text = raw.strip()
    if not text:
        raise APIError("Message cannot be empty.", 400, "EMPTY_MESSAGE")
    max_len = int(current_app.config.get("AI_MAX_MESSAGE_LENGTH", 2000))
    if len(text) > max_len:
        raise APIError(
            f"Message must be {max_len} characters or fewer.",
            400,
            "MESSAGE_TOO_LONG",
        )
    return text


def _serialize_conversation(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": doc["_id"],
        "title": doc.get("title", "New conversation"),
        "language": doc.get("language", "en"),
        "summary": doc.get("summary"),
        "summary_updated_at": doc.get("summary_updated_at"),
        "message_count": int(doc.get("message_count", 0)),
        "last_message_at": doc.get("last_message_at"),
        "created_at": doc.get("created_at"),
        "updated_at": doc.get("updated_at"),
    }


def _serialize_message(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": doc["_id"],
        "conversation_id": doc["conversation_id"],
        "role": doc["role"],
        "content": doc["content"],
        "language": doc.get("language", "en"),
        "provider": doc.get("provider"),
        "model": doc.get("model"),
        "created_at": doc.get("created_at"),
    }


def _serialize_preferences(doc: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if not doc:
        return {
            "language": "en",
            "memory_enabled": False,
            "preferred_vehicle_category": None,
            "travel_style": None,
            "remembered_notes": [],
            "has_saved_preferences": False,
            "updated_at": None,
        }
    return {
        "language": doc.get("language", "en"),
        "memory_enabled": bool(doc.get("memory_enabled", False)),
        "preferred_vehicle_category": doc.get("preferred_vehicle_category"),
        "travel_style": doc.get("travel_style"),
        "remembered_notes": list(doc.get("remembered_notes") or []),
        "has_saved_preferences": True,
        "updated_at": doc.get("updated_at"),
    }


def _get_owned_conversation(conversation_id: str, passenger_id: str) -> Dict[str, Any]:
    if not isinstance(conversation_id, str) or not CONVERSATION_ID_RE.match(conversation_id):
        raise APIError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND")
    store = get_store()
    conv = store.ai_conversations.find_one({"_id": conversation_id})
    if not conv:
        raise APIError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND")
    if conv.get("passenger_id") != passenger_id:
        raise APIError("You do not have access to this conversation.", 403, "FORBIDDEN")
    return conv


def get_preferences(passenger_id: str) -> Dict[str, Any]:
    store = get_store()
    doc = store.ai_preferences.find_one({"passenger_id": passenger_id})
    return _serialize_preferences(doc)


def update_preferences(passenger_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    store = get_store()
    existing = store.ai_preferences.find_one({"passenger_id": passenger_id})

    memory_enabled = (
        data["memory_enabled"]
        if "memory_enabled" in data
        else bool(existing.get("memory_enabled", False)) if existing else False
    )
    if not isinstance(memory_enabled, bool):
        raise APIError("'memory_enabled' must be a boolean.", 400, "INVALID_PREFERENCE")

    language = (
        validate_language(data.get("language"))
        if "language" in data
        else (existing.get("language", "en") if existing else "en")
    )

    wants_memory_fields = any(
        k in data and data[k] not in (None, "", [])
        for k in ("remembered_notes", "preferred_vehicle_category", "travel_style")
    )
    if wants_memory_fields and not memory_enabled:
        raise APIError(
            "Enable memory permission (memory_enabled: true) before saving personal travel preferences.",
            400,
            "MEMORY_PERMISSION_REQUIRED",
        )

    preferred_category: Optional[str] = None
    travel_style: Optional[str] = None
    remembered_notes: List[str] = []

    if memory_enabled:
        if "preferred_vehicle_category" in data:
            raw_cat = data.get("preferred_vehicle_category")
            if raw_cat in (None, ""):
                preferred_category = None
            else:
                cat = str(raw_cat).strip().lower()
                if cat not in VALID_VEHICLE_TYPES:
                    raise APIError(
                        "preferred_vehicle_category must be bike, auto, economy, or premium.",
                        400,
                        "INVALID_PREFERENCE",
                    )
                preferred_category = cat
        elif existing:
            preferred_category = existing.get("preferred_vehicle_category")

        if "travel_style" in data:
            raw_style = data.get("travel_style")
            if raw_style in (None, ""):
                travel_style = None
            else:
                style = str(raw_style).strip()[:60]
                travel_style = style if style else None
        elif existing:
            travel_style = existing.get("travel_style")

        if "remembered_notes" in data:
            raw_notes = data.get("remembered_notes")
            if not isinstance(raw_notes, list):
                raise APIError("'remembered_notes' must be a list of strings.", 400, "INVALID_PREFERENCE")
            if len(raw_notes) > 10:
                raise APIError("Maximum of 10 remembered preference notes allowed.", 400, "INVALID_PREFERENCE")
            for item in raw_notes:
                if not isinstance(item, str):
                    raise APIError("Each preference note must be a string.", 400, "INVALID_PREFERENCE")
                cleaned = item.strip()
                if not cleaned:
                    continue
                if len(cleaned) > 160:
                    raise APIError("Each preference note must be 160 characters or fewer.", 400, "INVALID_PREFERENCE")
                remembered_notes.append(cleaned)
        elif existing:
            remembered_notes = list(existing.get("remembered_notes") or [])

    now = utc_now_iso()
    if existing:
        updated = store.ai_preferences.update_one(
            {"passenger_id": passenger_id},
            {
                "$set": {
                    "language": language,
                    "memory_enabled": memory_enabled,
                    "preferred_vehicle_category": preferred_category,
                    "travel_style": travel_style,
                    "remembered_notes": remembered_notes,
                    "updated_at": now,
                }
            },
        )
        return _serialize_preferences(updated)

    doc = {
        "_id": passenger_id,
        "passenger_id": passenger_id,
        "language": language,
        "memory_enabled": memory_enabled,
        "preferred_vehicle_category": preferred_category,
        "travel_style": travel_style,
        "remembered_notes": remembered_notes,
        "created_at": now,
        "updated_at": now,
    }
    try:
        store.ai_preferences.insert_one(doc)
        return _serialize_preferences(doc)
    except DuplicateRecordError:
        updated = store.ai_preferences.update_one(
            {"passenger_id": passenger_id},
            {
                "$set": {
                    "language": language,
                    "memory_enabled": memory_enabled,
                    "preferred_vehicle_category": preferred_category,
                    "travel_style": travel_style,
                    "remembered_notes": remembered_notes,
                    "updated_at": now,
                }
            },
        )
        return _serialize_preferences(updated)


def delete_preferences(passenger_id: str) -> bool:
    store = get_store()
    return store.ai_preferences.delete_one({"passenger_id": passenger_id})


def list_conversations(passenger_id: str, limit: int = 30) -> List[Dict[str, Any]]:
    safe_limit = max(1, min(100, int(limit)))
    store = get_store()
    docs = store.ai_conversations.find_many(
        {"passenger_id": passenger_id},
        sort_key="updated_at",
        descending=True,
        limit=safe_limit,
    )
    return [_serialize_conversation(d) for d in docs]


def get_conversation_with_messages(
    conversation_id: str,
    passenger_id: str,
    message_limit: int = 100,
) -> Dict[str, Any]:
    conv = _get_owned_conversation(conversation_id, passenger_id)
    safe_limit = max(1, min(500, int(message_limit)))
    store = get_store()
    # Fetch newest window first, then return chronological order for readable display
    newest_first = store.ai_messages.find_many(
        {"conversation_id": conversation_id, "passenger_id": passenger_id},
        sort_key="created_at",
        descending=True,
        limit=safe_limit,
    )
    newest_first.reverse()
    return {
        "conversation": _serialize_conversation(conv),
        "messages": [_serialize_message(m) for m in newest_first],
    }


def delete_conversation(conversation_id: str, passenger_id: str) -> Dict[str, Any]:
    _get_owned_conversation(conversation_id, passenger_id)
    store = get_store()
    deleted_messages = store.ai_messages.delete_many(
        {"conversation_id": conversation_id, "passenger_id": passenger_id}
    )
    deleted_conv = store.ai_conversations.delete_one(
        {"_id": conversation_id, "passenger_id": passenger_id}
    )
    if not deleted_conv:
        raise APIError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND")
    return {
        "deleted": True,
        "conversation_id": conversation_id,
        "deleted_messages": deleted_messages,
    }


def _get_recent_context_messages(conversation_id: str, passenger_id: str) -> List[Dict[str, Any]]:
    """Bounded context retrieval so future requests never load the entire history."""
    limit = max(1, int(current_app.config.get("AI_CONTEXT_MESSAGE_LIMIT", 12)))
    store = get_store()
    recent = store.ai_messages.find_many(
        {"conversation_id": conversation_id, "passenger_id": passenger_id},
        sort_key="created_at",
        descending=True,
        limit=limit,
    )
    recent.reverse()
    return recent


def _maybe_refresh_rolling_summary(conversation_id: str, passenger_id: str) -> Optional[str]:
    """
    Maintain a deterministic rolling summary of messages older than the recent context window.
    Uses stored user prompts only (never invents facts or triggers extra AI billing calls).
    """
    limit = max(1, int(current_app.config.get("AI_CONTEXT_MESSAGE_LIMIT", 12)))
    store = get_store()
    total = store.ai_messages.count({"conversation_id": conversation_id, "passenger_id": passenger_id})
    if total <= limit + 2:
        return None
    all_chronological = store.ai_messages.find_many(
        {"conversation_id": conversation_id, "passenger_id": passenger_id},
        sort_key="created_at",
        descending=False,
        limit=total - limit,
    )
    if not all_chronological:
        return None
    topics = []
    for m in all_chronological:
        if m.get("role") == "user":
            snippet = str(m.get("content") or "").strip().replace("\n", " ")
            if snippet:
                topics.append(snippet[:90] + ("..." if len(snippet) > 90 else ""))
    if not topics:
        return None
    summary = "Earlier passenger requests: " + " | ".join(topics[-6:])
    summary = summary[:600]
    store.ai_conversations.update_one(
        {"_id": conversation_id, "passenger_id": passenger_id},
        {"$set": {"summary": summary, "summary_updated_at": utc_now_iso()}},
    )
    return summary


def _detect_pending_action(message_text: str, trip_context: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """
    Detect passenger action intent (cancel ride or early drop-off) and return a
    structured confirmation proposal backed by real database state.
    NEVER executes or mutates a booking automatically.
    """
    low = message_text.lower()
    active = trip_context.get("active_direct_ride")

    cancel_keywords = ("cancel", "రద్దు", "रद्द", "कैंसल")
    dropoff_keywords = (
        "early drop",
        "earlier drop",
        "earlier stop",
        "drop me early",
        "drop off early",
        "drop me off early",
        "stop earlier",
        "stop early",
        "end ride early",
        "get off early",
        "ముందే దిగ",
        "ముందు దిగ",
        "जल्दी उतर",
        "पहले उतर",
        "पहले रोक",
    )

    if any(k in low for k in dropoff_keywords):
        if active and active.get("status") == "in_progress":
            return {
                "type": "early_dropoff",
                "booking_id": active.get("booking_id"),
                "booking_code": active.get("booking_code"),
                "status": active.get("status"),
                "eligible": True,
                "existing_request": active.get("early_dropoff_request"),
                "summary": (
                    f"Select an earlier drop-off location in Hyderabad for ride {active.get('booking_code')}. "
                    "The driver must accept before your destination changes."
                ),
            }
        return {
            "type": "early_dropoff",
            "booking_id": active.get("booking_id") if active else None,
            "booking_code": active.get("booking_code") if active else None,
            "status": active.get("status") if active else None,
            "eligible": False,
            "summary": "Early drop-off requests are available only while a ride is in progress.",
        }

    if any(k in low for k in cancel_keywords):
        if active and active.get("cancellable"):
            return {
                "type": "cancel_ride",
                "booking_id": active.get("booking_id"),
                "booking_code": active.get("booking_code"),
                "status": active.get("status"),
                "cancellable": True,
                "summary": (
                    f"Please confirm if you want to cancel ride {active.get('booking_code')} "
                    f"(currently {active.get('status').replace('_', ' ')})."
                ),
            }
        if active:
            return {
                "type": "cancel_ride",
                "booking_id": active.get("booking_id"),
                "booking_code": active.get("booking_code"),
                "status": active.get("status"),
                "cancellable": False,
                "summary": f"Ride {active.get('booking_code')} is already in progress and cannot be cancelled. You can request an early drop-off instead.",
            }
    return None


def _strip_decorative_markdown(text: str) -> str:
    """Remove stray bold/star clutter so companion replies stay clean and conversational."""
    cleaned = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    cleaned = re.sub(r"^\s*\*\s+", "- ", cleaned, flags=re.MULTILINE)
    return cleaned.strip()


def chat_with_companion(passenger_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Validate request, ensure AI provider is configured, persist complete history,
    and invoke the provider with bounded context + trusted read-only trip snapshot
    + grounded Hyderabad places when requested.
    Rolls back the pending user message on provider failure so retries never duplicate prompts.
    """
    message_text = validate_message_text(data.get("message"))
    saved_prefs = get_preferences(passenger_id)
    language = (
        validate_language(data.get("language"))
        if data.get("language") is not None
        else saved_prefs.get("language", "en")
    )

    conv_id = data.get("conversation_id")
    existing_conv: Optional[Dict[str, Any]] = None
    created_new_conv = False
    if conv_id is not None and str(conv_id).strip() != "":
        existing_conv = _get_owned_conversation(str(conv_id).strip(), passenger_id)

    provider = create_ai_provider(current_app.config)
    if not provider.is_configured:
        raise APIError(
            "AI Travel Companion is not configured on the server yet.",
            503,
            "AI_NOT_CONFIGURED",
        )

    store = get_store()
    now = utc_now_iso()

    if existing_conv is None:
        created_new_conv = True
        title = message_text[:60] + ("..." if len(message_text) > 60 else "")
        existing_conv = {
            "_id": f"aic_{uuid.uuid4().hex[:12]}",
            "passenger_id": passenger_id,
            "title": title,
            "language": language,
            "summary": None,
            "summary_updated_at": None,
            "message_count": 0,
            "last_message_at": now,
            "created_at": now,
            "updated_at": now,
        }
        store.ai_conversations.insert_one(existing_conv)

    conversation_id = existing_conv["_id"]
    prev_lang = existing_conv.get("language", "en")
    prev_last = existing_conv.get("last_message_at")
    prev_updated = existing_conv.get("updated_at")

    user_msg = {
        "_id": f"aim_{uuid.uuid4().hex[:12]}",
        "conversation_id": conversation_id,
        "passenger_id": passenger_id,
        "role": "user",
        "content": message_text,
        "language": language,
        "provider": None,
        "model": None,
        "created_at": now,
    }
    store.ai_messages.insert_one(user_msg)
    store.ai_conversations.update_one(
        {"_id": conversation_id, "passenger_id": passenger_id},
        {
            "$set": {"language": language, "last_message_at": now, "updated_at": now},
            "$inc": {"message_count": 1},
        },
    )

    # Assemble bounded context + read-only trip snapshot + opted-in preferences
    recent = _get_recent_context_messages(conversation_id, passenger_id)
    trip_context = build_trusted_trip_context(passenger_id)
    summary = existing_conv.get("summary") or _maybe_refresh_rolling_summary(
        conversation_id, passenger_id
    )

    # Fetch real OpenStreetMap Hyderabad places when recommendation intent detected
    rec_payload = None
    rec_cat = detect_recommendation_intent(message_text)
    if rec_cat:
        dest_coords = ((trip_context.get("active_direct_ride") or {}).get("destination_coords")) or {}
        rec_payload = search_hyderabad_recommendations(
            category=rec_cat,
            anchor_lat=dest_coords.get("lat"),
            anchor_lng=dest_coords.get("lng"),
            limit=5,
        )

    # Strip internal destination_coords helper before passing snapshot to LLM prompt
    prompt_trip_context = dict(trip_context)
    if prompt_trip_context.get("active_direct_ride"):
        clean_ride = dict(prompt_trip_context["active_direct_ride"])
        clean_ride.pop("destination_coords", None)
        prompt_trip_context["active_direct_ride"] = clean_ride

    system_prompt = build_system_prompt(
        language=language,
        trip_context=prompt_trip_context,
        preferences=saved_prefs if saved_prefs.get("memory_enabled") else None,
        conversation_summary=summary,
        grounded_places=(rec_payload or {}).get("places") or None,
        is_first_message=created_new_conv or len(recent) <= 1,
    )
    provider_messages = build_provider_messages(system_prompt, recent)
    pending_action = _detect_pending_action(message_text, trip_context)

    timeout_s = float(current_app.config.get("AI_REQUEST_TIMEOUT_SECONDS", 20))
    try:
        result = provider.generate_reply(provider_messages, timeout_seconds=timeout_s)
    except Exception:
        # Clean rollback so passenger retries never duplicate unanswered prompts
        store.ai_messages.delete_one({"_id": user_msg["_id"], "passenger_id": passenger_id})
        if created_new_conv:
            store.ai_conversations.delete_one({"_id": conversation_id, "passenger_id": passenger_id})
        else:
            store.ai_conversations.update_one(
                {"_id": conversation_id, "passenger_id": passenger_id},
                {
                    "$set": {
                        "language": prev_lang,
                        "last_message_at": prev_last,
                        "updated_at": prev_updated,
                    },
                    "$inc": {"message_count": -1},
                },
            )
        raise

    reply_ts = utc_now_iso()
    clean_reply = _strip_decorative_markdown(result.content)
    assistant_msg = {
        "_id": f"aim_{uuid.uuid4().hex[:12]}",
        "conversation_id": conversation_id,
        "passenger_id": passenger_id,
        "role": "assistant",
        "content": clean_reply,
        "language": language,
        "provider": result.provider,
        "model": result.model,
        "created_at": reply_ts,
    }
    store.ai_messages.insert_one(assistant_msg)
    updated_conv = store.ai_conversations.update_one(
        {"_id": conversation_id, "passenger_id": passenger_id},
        {
            "$set": {"last_message_at": reply_ts, "updated_at": reply_ts},
            "$inc": {"message_count": 1},
        },
    )

    eligible_reviews = list_eligible_completed_rides(passenger_id, limit=1)
    review_prompt = any(
        kw in message_text.lower()
        for kw in ("review", "rate", "rating", "feedback", "రివ్యూ", "రేటింగ్", "रिव्यू", "रेटिंग")
    ) and bool(eligible_reviews)

    return {
        "conversation": _serialize_conversation(updated_conv or existing_conv),
        "user_message": _serialize_message(user_msg),
        "assistant_message": _serialize_message(assistant_msg),
        "recommendations": (rec_payload or {}).get("places") or [],
        "recommendations_meta": (
            {
                "category": rec_payload.get("category"),
                "source": rec_payload.get("source"),
                "data_limitations": rec_payload.get("data_limitations"),
                "error": rec_payload.get("error"),
            }
            if rec_payload
            else None
        ),
        "eligible_review_ride": eligible_reviews[0] if review_prompt else None,
        "pending_action": pending_action,
    }
