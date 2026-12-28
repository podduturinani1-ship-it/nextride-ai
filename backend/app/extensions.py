"""Database initialization with truthful MongoDB detection, complete indexes, and optional dev fallback."""

import logging
from typing import Optional
from pymongo import MongoClient, ASCENDING, DESCENDING
from pymongo.errors import PyMongoError

from .config import redact_mongo_uri
from .repositories.store import (
    DataStore,
    InMemoryCollectionRepository,
    MongoCollectionRepository,
)

logger = logging.getLogger(__name__)

_store: Optional[DataStore] = None
_mongo_client: Optional[MongoClient] = None


def _active_driver_conflict(candidate: dict, existing: dict) -> bool:
    """Parity rule for MongoDB partial unique index on active accepted/in_progress driver trips."""
    active_trip_states = ("accepted", "in_progress")
    c_drv = candidate.get("assigned_driver_id")
    if not c_drv:
        return False
    return (
        candidate.get("status") in active_trip_states
        and existing.get("status") in active_trip_states
        and existing.get("assigned_driver_id") == c_drv
    )


def ensure_indexes(db) -> None:
    """Create all uniqueness and query performance indexes idempotently."""
    # Users (passengers)
    db.users.create_index([("email", ASCENDING)], unique=True, name="uniq_users_email")

    # Drivers
    db.drivers.create_index([("email", ASCENDING)], unique=True, name="uniq_drivers_email")
    db.drivers.create_index(
        [("is_online", ASCENDING), ("vehicle_type", ASCENDING)],
        name="idx_drivers_online_vehicle",
    )

    # Bookings
    db.bookings.create_index(
        [("booking_code", ASCENDING)], unique=True, name="uniq_bookings_code"
    )
    db.bookings.create_index(
        [("passenger_id", ASCENDING), ("created_at", DESCENDING)],
        name="idx_bookings_passenger_created",
    )
    db.bookings.create_index(
        [("assigned_driver_id", ASCENDING), ("status", ASCENDING)],
        name="idx_bookings_driver_status",
    )
    db.bookings.create_index(
        [("journey_id", ASCENDING), ("segment_role", ASCENDING)],
        sparse=True,
        name="idx_bookings_journey_segment",
    )
    db.bookings.create_index(
        [("status", ASCENDING), ("category", ASCENDING), ("created_at", ASCENDING)],
        name="idx_bookings_pending_dispatch",
    )
    # Hard MongoDB-level guarantee: one driver cannot hold two simultaneous accepted/in_progress trips.
    db.bookings.create_index(
        [("assigned_driver_id", ASCENDING)],
        unique=True,
        partialFilterExpression={
            "assigned_driver_id": {"$type": "string"},
            "status": {"$in": ["accepted", "in_progress"]},
        },
        name="uniq_active_driver_trip",
    )

    # Ride history (immutable completed trip ledger)
    db.ride_history.create_index(
        [("booking_id", ASCENDING)], unique=True, name="uniq_ride_history_booking"
    )
    db.ride_history.create_index(
        [("passenger_id", ASCENDING), ("completed_at", DESCENDING)],
        name="idx_ride_history_passenger_completed",
    )
    db.ride_history.create_index(
        [("driver_id", ASCENDING), ("completed_at", DESCENDING)],
        name="idx_ride_history_driver_completed",
    )

    # Multimodal & Two-Stage Journeys
    db.journeys.create_index(
        [("journey_code", ASCENDING)], unique=True, name="uniq_journeys_code"
    )
    db.journeys.create_index(
        [("passenger_id", ASCENDING), ("created_at", DESCENDING)],
        name="idx_journeys_passenger_created",
    )
    db.journeys.create_index(
        [("passenger_id", ASCENDING), ("journey_type", ASCENDING), ("status", ASCENDING)],
        name="idx_journeys_passenger_type_status",
    )
    db.journeys.create_index([("status", ASCENDING)], name="idx_journeys_status")

    # AI Travel Companion (Phase 1)
    db.ai_conversations.create_index(
        [("passenger_id", ASCENDING), ("updated_at", DESCENDING)],
        name="idx_ai_conversations_passenger_updated",
    )
    db.ai_messages.create_index(
        [("conversation_id", ASCENDING), ("created_at", ASCENDING)],
        name="idx_ai_messages_conv_created",
    )
    db.ai_messages.create_index(
        [("passenger_id", ASCENDING), ("created_at", DESCENDING)],
        name="idx_ai_messages_passenger_created",
    )
    db.ai_preferences.create_index(
        [("passenger_id", ASCENDING)],
        unique=True,
        name="uniq_ai_preferences_passenger",
    )

    # Post-ride passenger reviews (one review per completed booking)
    db.ride_reviews.create_index(
        [("booking_id", ASCENDING)],
        unique=True,
        name="uniq_ride_reviews_booking",
    )
    db.ride_reviews.create_index(
        [("passenger_id", ASCENDING), ("created_at", DESCENDING)],
        name="idx_ride_reviews_passenger_created",
    )

    # Persistent Notification Centre (idempotent per event_key)
    db.notifications.create_index(
        [("event_key", ASCENDING)],
        unique=True,
        name="uniq_notifications_event_key",
    )
    db.notifications.create_index(
        [("user_id", ASCENDING), ("role", ASCENDING), ("created_at", DESCENDING)],
        name="idx_notifications_user_role_created",
    )
    db.notifications.create_index(
        [("user_id", ASCENDING), ("role", ASCENDING), ("is_read", ASCENDING)],
        name="idx_notifications_user_role_read",
    )

    # Parcel Delivery Service
    db.parcels.create_index(
        [("parcel_code", ASCENDING)],
        unique=True,
        name="uniq_parcels_code",
    )
    db.parcels.create_index(
        [("passenger_id", ASCENDING), ("created_at", DESCENDING)],
        name="idx_parcels_passenger_created",
    )
    db.parcels.create_index(
        [("assigned_driver_id", ASCENDING), ("status", ASCENDING)],
        name="idx_parcels_driver_status",
    )
    db.parcels.create_index(
        [("status", ASCENDING), ("created_at", ASCENDING)],
        name="idx_parcels_status_created",
    )

    # Scheduled rides lookup index
    db.bookings.create_index(
        [("status", ASCENDING), ("scheduled_for_utc", ASCENDING)],
        sparse=True,
        name="idx_bookings_scheduled_dispatch",
    )

    # Genuine Promotions & Redemptions
    db.promotions.create_index(
        [("code", ASCENDING)],
        unique=True,
        name="uniq_promotions_code",
    )
    db.promotions.create_index(
        [("is_active", ASCENDING), ("valid_until", ASCENDING)],
        name="idx_promotions_active_expiry",
    )
    db.promo_redemptions.create_index(
        [("promo_id", ASCENDING), ("user_id", ASCENDING)],
        name="idx_promo_redemptions_promo_user",
    )


def init_datastore(config) -> DataStore:
    global _store, _mongo_client

    mongo_uri = config.MONGO_URI
    safe_uri = redact_mongo_uri(mongo_uri)
    db_name = config.MONGO_DB_NAME
    allow_fallback = config.ALLOW_IN_MEMORY_FALLBACK
    timeout_ms = int(getattr(config, "MONGO_SERVER_SELECTION_TIMEOUT_MS", 3000))

    client = None
    try:
        client = MongoClient(mongo_uri, serverSelectionTimeoutMS=timeout_ms)
        client.admin.command("ping")
        db = client[db_name]
        ensure_indexes(db)

        _mongo_client = client
        _store = DataStore(
            mode="mongodb",
            users=MongoCollectionRepository(db.users),
            drivers=MongoCollectionRepository(db.drivers),
            bookings=MongoCollectionRepository(db.bookings),
            ride_history=MongoCollectionRepository(db.ride_history),
            journeys=MongoCollectionRepository(db.journeys),
            ai_conversations=MongoCollectionRepository(db.ai_conversations),
            ai_messages=MongoCollectionRepository(db.ai_messages),
            ai_preferences=MongoCollectionRepository(db.ai_preferences),
            ride_reviews=MongoCollectionRepository(db.ride_reviews),
            notifications=MongoCollectionRepository(db.notifications),
            parcels=MongoCollectionRepository(db.parcels),
            promotions=MongoCollectionRepository(db.promotions),
            promo_redemptions=MongoCollectionRepository(db.promo_redemptions),
            database_name=db_name,
            indexes_ready=True,
        )
        logger.info("Connected to MongoDB database '%s' (%s) with indexes verified.", db_name, safe_uri)
        return _store

    except PyMongoError as exc:
        if client is not None:
            client.close()
        safe_exc = redact_mongo_uri(str(exc))
        if not allow_fallback:
            raise RuntimeError(
                f"MongoDB connection failed ({safe_exc}) and ALLOW_IN_MEMORY_FALLBACK is false."
            ) from exc

        logger.warning(
            "=================================================================\n"
            "WARNING: MongoDB is NOT reachable at %s.\n"
            "Reason: %s\n"
            "Running in IN-MEMORY DEVELOPMENT FALLBACK mode.\n"
            "Data WILL BE LOST when the server restarts.\n"
            "Start MongoDB or configure MONGO_URI in backend/.env for persistence.\n"
            "=================================================================",
            safe_uri,
            safe_exc,
        )
        _store = DataStore(
            mode="in_memory_fallback",
            users=InMemoryCollectionRepository(unique_fields=("email",)),
            drivers=InMemoryCollectionRepository(unique_fields=("email",)),
            bookings=InMemoryCollectionRepository(
                unique_fields=("booking_code",),
                partial_unique_check=_active_driver_conflict,
            ),
            ride_history=InMemoryCollectionRepository(unique_fields=("booking_id",)),
            journeys=InMemoryCollectionRepository(unique_fields=("journey_code",)),
            ai_conversations=InMemoryCollectionRepository(),
            ai_messages=InMemoryCollectionRepository(),
            ai_preferences=InMemoryCollectionRepository(unique_fields=("passenger_id",)),
            ride_reviews=InMemoryCollectionRepository(unique_fields=("booking_id",)),
            notifications=InMemoryCollectionRepository(unique_fields=("event_key",)),
            parcels=InMemoryCollectionRepository(unique_fields=("parcel_code",)),
            promotions=InMemoryCollectionRepository(unique_fields=("code",)),
            promo_redemptions=InMemoryCollectionRepository(),
            reason=f"MongoDB unreachable: {safe_exc}",
            database_name=None,
            indexes_ready=False,
        )
        return _store


def get_store() -> DataStore:
    if _store is None:
        raise RuntimeError("DataStore has not been initialized.")
    return _store


def close_datastore() -> None:
    global _mongo_client
    if _mongo_client is not None:
        _mongo_client.close()
        _mongo_client = None
