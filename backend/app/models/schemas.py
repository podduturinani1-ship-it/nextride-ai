"""Document builders and strict privacy-preserving sanitizers."""

from datetime import datetime, timezone
from typing import Any, Dict, Optional


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def mask_phone(phone: Optional[str]) -> Optional[str]:
    if not phone:
        return None
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) < 4:
        return "****"
    return f"******{digits[-4:]}"


def sanitize_user_self(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Full profile returned ONLY to the authenticated passenger themselves."""
    return {
        "id": doc["_id"],
        "role": doc["role"],
        "name": doc["name"],
        "email": doc["email"],
        "phone": doc.get("phone", ""),
        "saved_locations": doc.get("saved_locations", []),
        "created_at": doc.get("created_at"),
    }


def sanitize_driver_self(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Full profile returned ONLY to the authenticated driver themselves."""
    return {
        "id": doc["_id"],
        "role": "driver",
        "name": doc["name"],
        "email": doc["email"],
        "phone": doc.get("phone", ""),
        "vehicle_type": doc["vehicle_type"],
        "vehicle_model": doc.get("vehicle_model", ""),
        "vehicle_plate": doc.get("vehicle_plate", ""),
        "is_online": bool(doc.get("is_online", False)),
        "current_location": doc.get("current_location"),
        "rating": doc.get("rating"),
        "total_trips": doc.get("total_trips", 0),
        "total_earnings": round(float(doc.get("total_earnings", 0.0)), 2),
        "created_at": doc.get("created_at"),
    }


def sanitize_driver_for_passenger(
    doc: Optional[Dict[str, Any]],
    reveal_contact: bool = False,
    share_location: bool = True,
) -> Optional[Dict[str, Any]]:
    """
    Public/assigned driver card shown to passengers.
    Never exposes email, earnings, password, simulated coordinates, or stale coordinates as live GPS.
    """
    if not doc:
        return None
    from ..services.dispatch_service import evaluate_driver_gps

    raw_loc = doc.get("current_location")
    if not share_location:
        exposed_loc = None
        location_status = "stopped"
        last_updated = None
    else:
        gps_ok, gps_reason = evaluate_driver_gps(doc)
        if gps_ok:
            exposed_loc = raw_loc
            location_status = "live_gps"
            last_updated = raw_loc.get("updated_at") if isinstance(raw_loc, dict) else None
        elif gps_reason == "GPS_STALE":
            exposed_loc = None
            location_status = "stale"
            last_updated = raw_loc.get("updated_at") if isinstance(raw_loc, dict) else None
        else:
            exposed_loc = None
            location_status = "unavailable"
            last_updated = None

    return {
        "id": doc["_id"],
        "name": doc["name"],
        "vehicle_type": doc["vehicle_type"],
        "vehicle_model": doc.get("vehicle_model", ""),
        "vehicle_plate": doc.get("vehicle_plate", ""),
        "rating": doc.get("rating"),
        "current_location": exposed_loc,
        "location_status": location_status,
        "location_last_updated_at": last_updated,
        # Only reveal masked contact once accepted or in progress
        "phone_masked": mask_phone(doc.get("phone")) if reveal_contact else None,
    }


def sanitize_passenger_for_driver(doc: Optional[Dict[str, Any]], reveal_contact: bool = False) -> Optional[Dict[str, Any]]:
    """Minimal passenger info shown to a driver. Never exposes email or saved addresses."""
    if not doc:
        return None
    return {
        "id": doc["_id"],
        "name": doc["name"].split(" ")[0] if doc.get("name") else "Passenger",
        "phone_masked": mask_phone(doc.get("phone")) if reveal_contact else None,
    }


def sanitize_booking(
    booking: Dict[str, Any],
    viewer_role: str,
    passenger_doc: Optional[Dict[str, Any]] = None,
    driver_doc: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Role-aware booking serializer enforcing data minimization."""
    reveal_contact = booking.get("status") in ("accepted", "in_progress")
    # Stop sharing driver's live coordinates once a ride is completed or cancelled.
    share_location = booking.get("status") in ("assigned", "accepted", "in_progress")
    payload = {
        "id": booking["_id"],
        "booking_code": booking["booking_code"],
        "trip_type": booking.get("trip_type", "standard"),
        "journey_id": booking.get("journey_id"),
        "segment_role": booking.get("segment_role"),
        "status": booking["status"],
        "category": booking["category"],
        "pickup": booking["pickup"],
        "destination": booking["destination"],
        "distance_km": booking["distance_km"],
        "duration_min": booking["duration_min"],
        "route_source": booking.get("route_source", "estimated"),
        "fare_estimated": booking["fare_estimated"],
        "original_fare": booking.get("original_fare"),
        "discount_amount": booking.get("discount_amount", 0),
        "promo_code": booking.get("promo_code"),
        "fare_final": booking.get("fare_final"),
        "currency": booking.get("currency", "INR"),
        "assignment_mode": booking.get("assignment_mode", "real_gps_dispatch"),
        "fare_is_simulated": True,
        "scheduled_for_utc": booking.get("scheduled_for_utc"),
        "scheduled_timezone": booking.get("scheduled_timezone"),
        "dispatch_window_minutes": booking.get("dispatch_window_minutes"),
        "dispatch_triggered_at": booking.get("dispatch_triggered_at"),
        "status_history": booking.get("status_history", []),
        "created_at": booking.get("created_at"),
        "updated_at": booking.get("updated_at"),
        "completed_at": booking.get("completed_at"),
        "cancelled_at": booking.get("cancelled_at"),
        "cancel_reason": booking.get("cancel_reason"),
        "original_destination": booking.get("original_destination"),
        "early_dropoff_request": booking.get("early_dropoff_request"),
        "segments": booking.get("segments", []),  # Reserved for future multimodal/two-stage trips
    }
    raw_rider = booking.get("rider_details")
    if isinstance(raw_rider, dict) and not raw_rider.get("is_self", True):
        payload["rider_details"] = {
            "is_self": False,
            "name": raw_rider.get("name"),
            "country_code": raw_rider.get("country_code", "+91"),
            "phone_masked": mask_phone(raw_rider.get("phone")),
            "phone": (
                raw_rider.get("phone")
                if viewer_role == "passenger" or reveal_contact
                else None
            ),
            "verified": False,
        }
    else:
        payload["rider_details"] = {"is_self": True}
    if viewer_role == "passenger":
        payload["driver"] = sanitize_driver_for_passenger(
            driver_doc,
            reveal_contact=reveal_contact,
            share_location=share_location,
        )
    elif viewer_role == "driver":
        payload["passenger"] = sanitize_passenger_for_driver(passenger_doc, reveal_contact=reveal_contact)
        # Do not leak driver-rejection list back to driver views needlessly
    return payload
