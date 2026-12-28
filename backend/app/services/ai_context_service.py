"""Trusted context builder for the AI Travel Companion (rides, history, parcels, places)."""

import json
from typing import Any, Dict, List, Optional

from ..extensions import get_store
from ..models.constants import ACTIVE_STATUSES

LANGUAGE_NAMES = {
    "en": "English",
    "te": "Telugu",
    "hi": "Hindi",
}


def build_trusted_trip_context(passenger_id: str) -> Dict[str, Any]:
    """
    Build a minimal snapshot of ONLY the authenticated passenger's own records:
    - active direct ride (including driver details only when accepted/in_progress + early_dropoff_request)
    - active multimodal / two-stage journey
    - up to 5 recent past rides (for history questions)
    - up to 3 active/recent parcels (NEVER includes OTP or OTP hash!)
    Never exposes emails, phone numbers, driver earnings, tokens, or other users' data.
    """
    store = get_store()
    context: Dict[str, Any] = {
        "service_area": "Greater Hyderabad & supported surrounding corridors",
        "active_direct_ride": None,
        "active_journey": None,
        "recent_past_rides": [],
        "parcels": [],
    }

    active_ride = store.bookings.find_one(
        {
            "passenger_id": passenger_id,
            "trip_type": "standard",
            "status": {"$in": list(ACTIVE_STATUSES)},
        }
    )
    if active_ride:
        status = active_ride.get("status")
        driver_info = None
        driver_location_status = "unavailable"
        if status in ("accepted", "in_progress") and active_ride.get("assigned_driver_id"):
            from .dispatch_service import evaluate_driver_gps

            driver_doc = store.drivers.find_one({"_id": active_ride["assigned_driver_id"]})
            if driver_doc:
                gps_ok, gps_reason = evaluate_driver_gps(driver_doc)
                driver_location_status = (
                    "live_gps" if gps_ok else ("stale" if gps_reason == "GPS_STALE" else "unavailable")
                )
                driver_info = {
                    "name": driver_doc.get("name"),
                    "vehicle_model": driver_doc.get("vehicle_model"),
                    "vehicle_plate": driver_doc.get("vehicle_plate"),
                    "location_status": driver_location_status,
                }
        early_req = active_ride.get("early_dropoff_request")
        context["active_direct_ride"] = {
            "booking_id": active_ride.get("_id"),
            "booking_code": active_ride.get("booking_code"),
            "status": status,
            "category": active_ride.get("category"),
            "pickup_address": (active_ride.get("pickup") or {}).get("address"),
            "destination_address": (active_ride.get("destination") or {}).get("address"),
            "destination_coords": (
                {
                    "lat": (active_ride.get("destination") or {}).get("lat"),
                    "lng": (active_ride.get("destination") or {}).get("lng"),
                }
                if (active_ride.get("destination") or {}).get("lat") is not None
                else None
            ),
            "distance_km": active_ride.get("distance_km"),
            "duration_min_estimate": active_ride.get("duration_min"),
            "fare_estimated_inr": active_ride.get("fare_estimated"),
            "cancellable": status in ("requested", "assigned", "accepted"),
            "early_dropoff_request": (
                {
                    "status": early_req.get("status"),
                    "location_address": (early_req.get("location") or {}).get("address"),
                }
                if isinstance(early_req, dict)
                else None
            ),
            "driver": driver_info,
            "live_eta_available": False,
        }

    # Check latest active multimodal or two-stage journey
    journeys = store.journeys.find_many(
        {"passenger_id": passenger_id},
        sort_key="updated_at",
        descending=True,
        limit=5,
    )
    for j in journeys:
        if j.get("status") not in ("completed", "cancelled", "allocation_failed"):
            context["active_journey"] = {
                "journey_code": j.get("journey_code"),
                "journey_type": j.get("journey_type"),
                "status": j.get("status"),
                "pickup_address": (j.get("pickup") or {}).get("address"),
                "destination_address": (j.get("destination") or {}).get("address"),
            }
            break

    # Recent past rides (strictly owned by this passenger)
    all_rides = store.bookings.find_many(
        {"passenger_id": passenger_id, "trip_type": "standard"},
        sort_key="created_at",
        descending=True,
        limit=8,
    )
    for r in all_rides:
        if r.get("status") in ("completed", "cancelled"):
            context["recent_past_rides"].append(
                {
                    "booking_code": r.get("booking_code"),
                    "status": r.get("status"),
                    "date": r.get("completed_at") or r.get("cancelled_at") or r.get("created_at"),
                    "pickup": (r.get("pickup") or {}).get("address"),
                    "destination": (r.get("destination") or {}).get("address"),
                    "fare_inr": r.get("fare_final") if r.get("fare_final") is not None else r.get("fare_estimated"),
                }
            )
            if len(context["recent_past_rides"]) >= 5:
                break

    # Active & recent parcels (NEVER expose OTP or hash)
    parcels = store.parcels.find_many(
        {"passenger_id": passenger_id},
        sort_key="created_at",
        descending=True,
        limit=3,
    )
    for p in parcels:
        context["parcels"].append(
            {
                "parcel_code": p.get("parcel_code"),
                "status": p.get("status"),
                "category": p.get("category"),
                "size": p.get("size"),
                "recipient_name": p.get("recipient_name"),
                "destination": (p.get("destination") or {}).get("address"),
                "fare_estimated_inr": p.get("fare_estimated"),
            }
        )

    return context


def build_system_prompt(
    language: str,
    trip_context: Dict[str, Any],
    preferences: Optional[Dict[str, Any]] = None,
    conversation_summary: Optional[str] = None,
    grounded_places: Optional[List[Dict[str, Any]]] = None,
    is_first_message: bool = True,
) -> str:
    """Authoritative system prompt for a natural, concise, honest travel companion."""
    lang_label = LANGUAGE_NAMES.get(language, "English")
    greeting_rule = (
        "- This is the first message in the conversation: start with one brief natural greeting, then answer directly."
        if is_first_message
        else "- This is a follow-up message: do NOT greet again or repeat your introduction. Answer directly."
    )
    lines = [
        "You are the NextRide AI Travel Companion for passengers in Hyderabad.",
        f"Respond naturally in {lang_label}.",
        "Style rules:",
        greeting_rule,
        "- Keep replies short, plain, and helpful (2 to 4 concise sentences by default). Expand only if the user asks for detail.",
        "- Do NOT use emojis, star symbols, bold markdown asterisks, or decorative formatting.",
        "- Never repeat disclaimers or phrases like 'I am read-only'.",
        "- Avoid repeating facts already stated earlier in the conversation.",
        "Capabilities & honesty rules:",
        "- NextRide AI modes: Direct Ride (one continuous trip), Metro + Ride (first-mile ride, Hyderabad Metro, last-mile ride), Two-Stage Ride (two connected cab/auto legs via an intermediate transfer hub with both drivers confirmed before departure), and Parcel Delivery (small/medium/large ordinary items with recipient OTP verification).",
        "- For ride cancellation or early drop-off requests, explain briefly that the passenger must confirm using the action card shown below this message. NEVER claim a ride was cancelled, destination changed, or refund issued before the backend confirms it.",
        "- Use ONLY the verified account records provided below. Do not invent live ETAs, driver locations, traffic, ratings, prices, opening hours, refunds, or support resolutions.",
        "- Never ask for passwords, card numbers, OTPs, or API keys.",
        "",
        "Verified passenger account context (JSON):",
        json.dumps(trip_context, ensure_ascii=False),
    ]

    if grounded_places:
        minimal_places = [
            {
                "name": p.get("name"),
                "area": p.get("area"),
                "distance_km": p.get("distance_km"),
                "category": p.get("category"),
            }
            for p in grounded_places
        ]
        lines.extend(
            [
                "",
                "Grounded Hyderabad place results from OpenStreetMap Nominatim (mention only these; note ratings, prices, and hours are unavailable):",
                json.dumps(minimal_places, ensure_ascii=False),
            ]
        )

    if preferences and preferences.get("memory_enabled"):
        safe_prefs = {
            k: v
            for k, v in {
                "preferred_vehicle_category": preferences.get("preferred_vehicle_category"),
                "travel_style": preferences.get("travel_style"),
                "remembered_notes": preferences.get("remembered_notes") or [],
            }.items()
            if v
        }
        if safe_prefs:
            lines.extend(["", "Passenger-approved preferences (JSON):", json.dumps(safe_prefs, ensure_ascii=False)])

    if conversation_summary:
        lines.extend(["", "Earlier conversation summary:", conversation_summary])

    return "\n".join(lines)


def build_provider_messages(
    system_prompt: str,
    recent_messages: List[Dict[str, Any]],
) -> List[Dict[str, str]]:
    """Convert stored message docs into provider-neutral role/content pairs."""
    messages: List[Dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for msg in recent_messages:
        role = msg.get("role")
        content = msg.get("content")
        if role in ("user", "assistant") and isinstance(content, str) and content.strip():
            messages.append({"role": role, "content": content.strip()})
    return messages
