"""Domain constants for NextRide AI (Stage 1)."""

RIDE_CATEGORIES = {
    "bike": {
        "id": "bike",
        "name": "Bike",
        "description": "Quick solo ride through city traffic",
        "capacity": 1,
        "base_fare": 25.0,
        "per_km_rate": 7.5,
        "per_min_rate": 1.0,
        "min_fare": 35.0,
        "eta_range_min": (2, 5),
        "avg_speed_kmh": 28.0,
        "surge_multiplier": 1.0,
    },
    "auto": {
        "id": "auto",
        "name": "Auto",
        "description": "Affordable everyday three-wheeler ride",
        "capacity": 3,
        "base_fare": 35.0,
        "per_km_rate": 12.0,
        "per_min_rate": 1.5,
        "min_fare": 50.0,
        "eta_range_min": (3, 7),
        "avg_speed_kmh": 24.0,
        "surge_multiplier": 1.0,
    },
    "economy": {
        "id": "economy",
        "name": "Economy",
        "description": "Comfortable hatchback or compact sedan",
        "capacity": 4,
        "base_fare": 55.0,
        "per_km_rate": 15.5,
        "per_min_rate": 2.0,
        "min_fare": 85.0,
        "eta_range_min": (4, 8),
        "avg_speed_kmh": 26.0,
        "surge_multiplier": 1.0,
    },
    "premium": {
        "id": "premium",
        "name": "Premium",
        "description": "Spacious sedan with top-rated drivers",
        "capacity": 4,
        "base_fare": 95.0,
        "per_km_rate": 22.0,
        "per_min_rate": 3.0,
        "min_fare": 150.0,
        "eta_range_min": (5, 10),
        "avg_speed_kmh": 28.0,
        "surge_multiplier": 1.0,
    },
}

VALID_ROLES = {"passenger", "driver"}
VALID_VEHICLE_TYPES = set(RIDE_CATEGORIES.keys())

# Booking lifecycle states (Stage 1: standard single-leg ride)
STATUS_REQUESTED = "requested"
STATUS_ASSIGNED = "assigned"
STATUS_ACCEPTED = "accepted"
STATUS_IN_PROGRESS = "in_progress"
STATUS_COMPLETED = "completed"
STATUS_CANCELLED = "cancelled"

ACTIVE_STATUSES = {
    STATUS_REQUESTED,
    STATUS_ASSIGNED,
    STATUS_ACCEPTED,
    STATUS_IN_PROGRESS,
}

TERMINAL_STATUSES = {STATUS_COMPLETED, STATUS_CANCELLED}

# Allowed state transitions enforced by ride_service
ALLOWED_TRANSITIONS = {
    STATUS_REQUESTED: {STATUS_ASSIGNED, STATUS_ACCEPTED, STATUS_CANCELLED},
    STATUS_ASSIGNED: {STATUS_ACCEPTED, STATUS_REQUESTED, STATUS_CANCELLED},
    STATUS_ACCEPTED: {STATUS_IN_PROGRESS, STATUS_CANCELLED},
    STATUS_IN_PROGRESS: {STATUS_COMPLETED},
    STATUS_COMPLETED: set(),
    STATUS_CANCELLED: set(),
}

# Reserved for future stages (do not implement advanced logic in Stage 1)
TRIP_TYPE_STANDARD = "standard"
