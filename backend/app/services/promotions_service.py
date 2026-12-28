"""Genuine database-backed promotions & offers service (no hardcoded fake discounts)."""

from datetime import datetime, timezone
import uuid
from typing import Any, Dict, List, Optional

from ..extensions import get_store
from ..models.schemas import utc_now_iso
from ..utils.errors import APIError


def _parse_iso(raw: Any) -> Optional[datetime]:
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


def sanitize_promotion(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": doc["_id"],
        "code": doc["code"],
        "title": doc.get("title") or doc["code"],
        "description": doc.get("description") or "",
        "discount_type": doc["discount_type"],  # "percent" | "fixed"
        "discount_value": float(doc["discount_value"]),
        "max_discount": float(doc["max_discount"]) if doc.get("max_discount") is not None else None,
        "min_fare": float(doc.get("min_fare") or 0),
        "valid_from": doc.get("valid_from"),
        "valid_until": doc.get("valid_until"),
        "eligible_categories": list(doc.get("eligible_categories") or []),
        "usage_limit": doc.get("usage_limit"),
        "used_count": int(doc.get("used_count") or 0),
        "per_user_limit": int(doc.get("per_user_limit") or 1),
        "is_active": bool(doc.get("is_active", False)),
    }


def list_active_promotions(
    *,
    category: Optional[str] = None,
    fare: Optional[float] = None,
    user_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Return ONLY real, active, non-expired promotions stored in MongoDB."""
    store = get_store()
    now = datetime.now(timezone.utc)
    docs = store.promotions.find_many({"is_active": True}, sort_key="created_at", descending=True, limit=50)
    results: List[Dict[str, Any]] = []
    for doc in docs:
        v_from = _parse_iso(doc.get("valid_from"))
        v_until = _parse_iso(doc.get("valid_until"))
        if v_from and now < v_from:
            continue
        if v_until and now > v_until:
            continue
        usage_limit = doc.get("usage_limit")
        if usage_limit is not None and int(doc.get("used_count") or 0) >= int(usage_limit):
            continue
        if category:
            elig = doc.get("eligible_categories") or []
            if elig and category not in elig:
                continue
        item = sanitize_promotion(doc)
        if fare is not None and float(fare) < item["min_fare"]:
            item["eligible_for_current_fare"] = False
        elif user_id:
            per_user = int(doc.get("per_user_limit") or 1)
            user_used = store.promo_redemptions.count({"promo_id": doc["_id"], "user_id": user_id})
            item["eligible_for_current_fare"] = user_used < per_user
            item["user_redemptions"] = user_used
        else:
            item["eligible_for_current_fare"] = True
        results.append(item)
    return results


def validate_and_calculate_promotion(
    raw_code: str,
    user_id: str,
    category: str,
    fare_amount: float,
) -> Dict[str, Any]:
    """Validate a promotion code against DB rules and compute exact server-side discount."""
    code = str(raw_code or "").strip().upper()
    if not code:
        raise APIError("Enter a promotion code.", 400, "EMPTY_PROMO_CODE")

    store = get_store()
    doc = store.promotions.find_one({"code": code})
    if not doc:
        raise APIError("Promotion code not found.", 404, "PROMO_NOT_FOUND")
    if not doc.get("is_active", False):
        raise APIError("This promotion is no longer active.", 400, "PROMO_INACTIVE")

    now = datetime.now(timezone.utc)
    v_from = _parse_iso(doc.get("valid_from"))
    v_until = _parse_iso(doc.get("valid_until"))
    if v_from and now < v_from:
        raise APIError("This promotion is not valid yet.", 400, "PROMO_NOT_STARTED")
    if v_until and now > v_until:
        raise APIError("This promotion has expired.", 400, "PROMO_EXPIRED")

    elig = doc.get("eligible_categories") or []
    if elig and category not in elig:
        raise APIError(
            "This promotion does not apply to the selected vehicle category.",
            400,
            "PROMO_CATEGORY_MISMATCH",
        )

    safe_fare = max(0.0, float(fare_amount))
    min_fare = float(doc.get("min_fare") or 0)
    if safe_fare < min_fare:
        raise APIError(
            f"Minimum estimated fare of ₹{round(min_fare)} is required for {code}.",
            400,
            "PROMO_MIN_FARE_NOT_MET",
        )

    usage_limit = doc.get("usage_limit")
    if usage_limit is not None and int(doc.get("used_count") or 0) >= int(usage_limit):
        raise APIError("This promotion has reached its usage limit.", 409, "PROMO_LIMIT_REACHED")

    per_user = int(doc.get("per_user_limit") or 1)
    user_used = store.promo_redemptions.count({"promo_id": doc["_id"], "user_id": user_id})
    if user_used >= per_user:
        raise APIError(
            "You have already used this promotion the maximum number of times.",
            409,
            "PROMO_USER_LIMIT_REACHED",
        )

    dtype = doc["discount_type"]
    dval = float(doc["discount_value"])
    if dtype == "percent":
        discount = safe_fare * (dval / 100.0)
    else:
        discount = dval
    max_disc = doc.get("max_discount")
    if max_disc is not None:
        discount = min(discount, float(max_disc))
    discount = round(min(safe_fare, max(0.0, discount)))
    final_fare = round(max(0.0, safe_fare - discount))

    return {
        "promotion": sanitize_promotion(doc),
        "original_fare": round(safe_fare),
        "discount_amount": discount,
        "final_estimated_fare": final_fare,
        "currency": "INR",
    }


def record_promotion_redemption(promo_id: str, code: str, user_id: str, booking_id: str, discount_amount: float) -> None:
    """Atomically increment promo usage count and persist redemption ledger entry."""
    store = get_store()
    doc = store.promotions.find_one({"_id": promo_id})
    if not doc:
        raise APIError("Promotion is no longer available.", 409, "PROMO_NOT_FOUND")
    usage_limit = doc.get("usage_limit")
    if usage_limit is not None:
        # Conditional check before increment; parity-safe across MongoDB & in-memory
        updated = store.promotions.update_one(
            {"_id": promo_id, "used_count": int(doc.get("used_count") or 0)},
            {"$inc": {"used_count": 1}},
        )
        if not updated:
            raise APIError("Promotion usage changed; please retry.", 409, "PROMO_LIMIT_REACHED")
        if int(updated.get("used_count") or 0) > int(usage_limit):
            store.promotions.update_one({"_id": promo_id}, {"$inc": {"used_count": -1}})
            raise APIError("This promotion has reached its usage limit.", 409, "PROMO_LIMIT_REACHED")
    else:
        store.promotions.update_one({"_id": promo_id}, {"$inc": {"used_count": 1}})

    store.promo_redemptions.insert_one(
        {
            "_id": f"prm_{uuid.uuid4().hex[:12]}",
            "promo_id": promo_id,
            "code": code,
            "user_id": user_id,
            "booking_id": booking_id,
            "discount_amount": float(discount_amount),
            "redeemed_at": utc_now_iso(),
        }
    )
