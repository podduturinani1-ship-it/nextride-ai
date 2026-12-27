"""Trusted read-only context builder for the AI Travel Companion (Phase 1)."""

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
    Build a minimal, read-only snapshot of the passenger's current active trip or journey.
    Never exposes emails, phone numbers, driver earnings, tokens, or other users' data.
    Prepared for Phase 2 live companion guidance without allowing booking mutations.
    """
    store = get_store()
    context: Dict[str, Any] = {
        "service_area": "Greater Hyderabad & supported surrounding corridors",
        "active_direct_ride": None,
        "active_journey": None,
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
        context["active_direct_ride"] = {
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
            "driver": driver_info,
            "live_eta_available": False,
            "data_note": (
                "Booking status, pickup/destination, and accepted driver details (if present) are confirmed app records. "
                "Duration and fare are estimates. Do NOT invent live driver ETAs or locations when live_eta_available is false."
                + (" Currently waiting for a nearby driver to accept." if status == "requested" else "")
            ),
        }

    # Check latest active multimodal or two-stage journey (read-only)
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

    return context


def build_system_prompt(
    language: str,
    trip_context: Dict[str, Any],
    preferences: Optional[Dict[str, Any]] = None,
    conversation_summary: Optional[str] = None,
    grounded_places: Optional[List[Dict[str, Any]]] = None,
) -> str:
    """Construct the authoritative system prompt enforcing safety, honesty, and read-only rules."""
    lang_label = LANGUAGE_NAMES.get(language, "English")
    lines = [
        "You are the NextRide AI Travel Companion for passengers in Hyderabad.",
        f"Respond clearly and concisely in {lang_label}.",
        "Strict rules:",
        "- NextRide AI travel modes (describe these accurately when comparing options):",
        "  1. Direct Ride: one continuous cab/auto/bike trip from pickup to destination.",
        "  2. Metro + Ride: a first-mile ride to a metro station, a Hyderabad Metro rail segment, and a last-mile ride from the destination metro station.",
        "  3. Two-Stage Ride: two connected cab/auto ride legs coordinated through an intermediate transfer point (Leg 1: pickup to transfer point; Leg 2: transfer point to final destination, with both drivers confirmed before Leg 1 departs).",
        "- You are read-only. NEVER claim to modify bookings, change destinations, dispatch drivers, cancel rides, process payments, or submit ratings/reviews.",
        "- You may ONLY suggest alternative destinations or travel modes for the passenger to review manually.",
        "- Distinguish clearly between confirmed application data, estimates, and unavailable information.",
        "- Do not invent live traffic conditions, live driver ETAs, real-time train schedules, business ratings, reviews, prices, or opening hours.",
        "- Do not request or repeat passwords, payment card details, API keys, or sensitive personal identifiers.",
        "",
        "Trusted read-only trip context (JSON):",
        json.dumps(trip_context, ensure_ascii=False),
    ]

    if grounded_places:
        minimal_places = [
            {
                "name": p.get("name"),
                "area": p.get("area"),
                "distance_km": p.get("distance_km"),
                "category": p.get("category"),
                "source": "openstreetmap_nominatim",
            }
            for p in grounded_places
        ]
        lines.extend(
            [
                "",
                "Grounded real Hyderabad place search results from OpenStreetMap Nominatim (JSON).",
                "ONLY recommend places from this list. State clearly that ratings, prices, and live opening hours are unavailable from this source:",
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
            lines.extend(
                [
                    "",
                    "Passenger-approved preferences (JSON):",
                    json.dumps(safe_prefs, ensure_ascii=False),
                ]
            )

    if conversation_summary:
        lines.extend(
            [
                "",
                "Summary of earlier messages in this conversation:",
                conversation_summary,
            ]
        )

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
