"""Domain constants for NextRide AI (complete vehicle catalogue & booking lifecycle)."""

VEHICLE_GROUPS = [
    {"id": "two_wheeler", "label": "Two-wheelers"},
    {"id": "three_wheeler", "label": "Three-wheelers"},
    {"id": "economy", "label": "Economy"},
    {"id": "premium", "label": "Premium"},
    {"id": "large", "label": "Larger vehicles"},
]

# Complete passenger ride categories (every category backed by driver registration,
# pricing, DB persistence, and strict real-GPS 10 km dispatch).
RIDE_CATEGORIES = {
    # Two-wheelers
    "bike": {
        "id": "bike",
        "name": "Bike",
        "group": "two_wheeler",
        "description": "Quick solo motorcycle ride through city traffic",
        "capacity": 1,
        "base_fare": 25.0,
        "per_km_rate": 7.5,
        "per_min_rate": 1.0,
        "min_fare": 35.0,
        "avg_speed_kmh": 28.0,
        "surge_multiplier": 1.0,
        "parcel_sizes": ["small"],
    },
    "scooter": {
        "id": "scooter",
        "name": "Scooter",
        "group": "two_wheeler",
        "description": "Smooth solo scooter ride for short city hops",
        "capacity": 1,
        "base_fare": 22.0,
        "per_km_rate": 7.0,
        "per_min_rate": 1.0,
        "min_fare": 32.0,
        "avg_speed_kmh": 26.0,
        "surge_multiplier": 1.0,
        "parcel_sizes": ["small"],
    },
    # Three-wheelers
    "auto": {
        "id": "auto",
        "name": "Auto",
        "group": "three_wheeler",
        "description": "Affordable everyday three-wheeler ride",
        "capacity": 3,
        "base_fare": 35.0,
        "per_km_rate": 12.0,
        "per_min_rate": 1.5,
        "min_fare": 50.0,
        "avg_speed_kmh": 24.0,
        "surge_multiplier": 1.0,
        "parcel_sizes": ["small", "medium"],
    },
    "auto_priority": {
        "id": "auto_priority",
        "name": "Auto Priority",
        "group": "three_wheeler",
        "description": "Priority-tier auto category with higher base rate",
        "capacity": 3,
        "base_fare": 45.0,
        "per_km_rate": 13.5,
        "per_min_rate": 1.8,
        "min_fare": 65.0,
        "avg_speed_kmh": 24.0,
        "surge_multiplier": 1.0,
        "parcel_sizes": ["small", "medium"],
    },
    # Economy
    "economy": {
        "id": "economy",
        "name": "Economy AC",
        "group": "economy",
        "description": "Air-conditioned hatchback or compact sedan",
        "capacity": 4,
        "base_fare": 55.0,
        "per_km_rate": 15.5,
        "per_min_rate": 2.0,
        "min_fare": 85.0,
        "avg_speed_kmh": 26.0,
        "surge_multiplier": 1.0,
        "parcel_sizes": ["small", "medium", "large"],
    },
    "economy_non_ac": {
        "id": "economy_non_ac",
        "name": "Economy Non-AC",
        "group": "economy",
        "description": "Budget hatchback without air conditioning",
        "capacity": 4,
        "base_fare": 45.0,
        "per_km_rate": 13.5,
        "per_min_rate": 1.8,
        "min_fare": 70.0,
        "avg_speed_kmh": 26.0,
        "surge_multiplier": 1.0,
        "parcel_sizes": ["small", "medium", "large"],
    },
    # Premium
    "sedan": {
        "id": "sedan",
        "name": "Sedan",
        "group": "premium",
        "description": "Comfortable AC sedan with extra boot space",
        "capacity": 4,
        "base_fare": 75.0,
        "per_km_rate": 18.5,
        "per_min_rate": 2.5,
        "min_fare": 115.0,
        "avg_speed_kmh": 27.0,
        "surge_multiplier": 1.0,
        "parcel_sizes": ["small", "medium", "large"],
    },
    "premium": {
        "id": "premium",
        "name": "Premier",
        "group": "premium",
        "description": "Spacious top-tier sedan ride",
        "capacity": 4,
        "base_fare": 95.0,
        "per_km_rate": 22.0,
        "per_min_rate": 3.0,
        "min_fare": 150.0,
        "avg_speed_kmh": 28.0,
        "surge_multiplier": 1.0,
        "parcel_sizes": ["small", "medium", "large"],
    },
    # Larger vehicles
    "xl": {
        "id": "xl",
        "name": "XL",
        "group": "large",
        "description": "Roomy MPV / 6-seater for groups and luggage",
        "capacity": 6,
        "base_fare": 110.0,
        "per_km_rate": 24.0,
        "per_min_rate": 3.2,
        "min_fare": 175.0,
        "avg_speed_kmh": 25.0,
        "surge_multiplier": 1.0,
        "parcel_sizes": ["small", "medium", "large"],
    },
    "suv": {
        "id": "suv",
        "name": "SUV",
        "group": "large",
        "description": "Full-size SUV for extra space and comfort",
        "capacity": 6,
        "base_fare": 135.0,
        "per_km_rate": 27.5,
        "per_min_rate": 3.5,
        "min_fare": 210.0,
        "avg_speed_kmh": 26.0,
        "surge_multiplier": 1.0,
        "parcel_sizes": ["small", "medium", "large"],
    },
}

# Dedicated parcel-only driver vehicle categories (NOT allowed for ordinary passenger rides)
PARCEL_VEHICLE_CATEGORIES = {
    "parcel_bike": {
        "id": "parcel_bike",
        "name": "Parcel Bike",
        "group": "parcel",
        "description": "Motorcycle courier for small parcels up to 2 kg",
        "max_weight_kg": 2,
        "parcel_sizes": ["small"],
        "is_parcel_only": True,
    },
    "parcel_scooter": {
        "id": "parcel_scooter",
        "name": "Parcel Scooter",
        "group": "parcel",
        "description": "Scooter courier for small parcels up to 2 kg",
        "max_weight_kg": 2,
        "parcel_sizes": ["small"],
        "is_parcel_only": True,
    },
    "parcel_auto": {
        "id": "parcel_auto",
        "name": "Parcel Auto",
        "group": "parcel",
        "description": "Three-wheeler courier for parcels up to 7 kg",
        "max_weight_kg": 7,
        "parcel_sizes": ["small", "medium"],
        "is_parcel_only": True,
    },
}

ALL_DRIVER_VEHICLES = {**RIDE_CATEGORIES, **PARCEL_VEHICLE_CATEGORIES}

VALID_ROLES = {"passenger", "driver"}
VALID_PASSENGER_VEHICLE_TYPES = set(RIDE_CATEGORIES.keys())
VALID_PARCEL_VEHICLE_TYPES = set(PARCEL_VEHICLE_CATEGORIES.keys())
VALID_DRIVER_VEHICLE_TYPES = set(ALL_DRIVER_VEHICLES.keys())
# Backwards-compatible alias used across existing passenger/ride services
VALID_VEHICLE_TYPES = VALID_PASSENGER_VEHICLE_TYPES

# Booking lifecycle states
STATUS_SCHEDULED = "scheduled"
STATUS_REQUESTED = "requested"
STATUS_ASSIGNED = "assigned"
STATUS_ACCEPTED = "accepted"
STATUS_IN_PROGRESS = "in_progress"
STATUS_COMPLETED = "completed"
STATUS_CANCELLED = "cancelled"

# Active real-time dispatch/trip states (excludes 'scheduled' so riders can keep upcoming trips)
ACTIVE_STATUSES = {
    STATUS_REQUESTED,
    STATUS_ASSIGNED,
    STATUS_ACCEPTED,
    STATUS_IN_PROGRESS,
}

TERMINAL_STATUSES = {STATUS_COMPLETED, STATUS_CANCELLED}

ALLOWED_TRANSITIONS = {
    STATUS_SCHEDULED: {STATUS_REQUESTED, STATUS_CANCELLED},
    STATUS_REQUESTED: {STATUS_ASSIGNED, STATUS_ACCEPTED, STATUS_CANCELLED},
    STATUS_ASSIGNED: {STATUS_ACCEPTED, STATUS_REQUESTED, STATUS_CANCELLED},
    STATUS_ACCEPTED: {STATUS_IN_PROGRESS, STATUS_CANCELLED},
    STATUS_IN_PROGRESS: {STATUS_COMPLETED},
    STATUS_COMPLETED: set(),
    STATUS_CANCELLED: set(),
}

TRIP_TYPE_STANDARD = "standard"

# Scheduled rides configuration
SCHEDULE_TIMEZONE = "Asia/Kolkata"
SCHEDULE_MIN_LEAD_MINUTES = 15
SCHEDULE_MAX_HORIZON_DAYS = 30
SCHEDULE_DISPATCH_WINDOW_MINUTES = 15
MAX_UPCOMING_SCHEDULED_RIDES = 5
