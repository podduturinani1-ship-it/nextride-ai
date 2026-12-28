"""Stage 3 hardening unit & integration tests."""

import os
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import create_app
from app.config import Config, redact_mongo_uri, validate_runtime_config
from app.extensions import get_store
from app.repositories.store import DuplicateRecordError
from app.seed import seed_demo_accounts


class HardeningTestConfig(Config):
    TESTING = True
    DEBUG = False
    SEED_DEMO_DATA = True
    ALLOW_IN_MEMORY_FALLBACK = True
    MONGO_URI = "mongodb://127.0.0.1:27099"


class Stage3HardeningTestCase(unittest.TestCase):
    def setUp(self):
        self.app = create_app(HardeningTestConfig)
        self.client = self.app.test_client()

    def test_redact_mongo_uri_masks_credentials(self):
        atlas = "mongodb+srv://adminUser:SuperSecretP@ss123@cluster0.abcde.mongodb.net/nextride_ai?retryWrites=true"
        safe = redact_mongo_uri(atlas)
        self.assertNotIn("SuperSecret", safe)
        self.assertNotIn("adminUser", safe)
        self.assertIn("mongodb+srv://***:***@cluster0.abcde.mongodb.net", safe)

        local = "mongodb://127.0.0.1:27017"
        self.assertEqual(redact_mongo_uri(local), local)

    def test_production_config_fails_fast_without_strong_secret_or_mongo_uri(self):
        class BadSecretProd:
            IS_PRODUCTION = True
            USING_EPHEMERAL_SECRET = True
            SECRET_KEY = "dev"
            ALLOW_IN_MEMORY_FALLBACK = False
            MONGO_URI = "mongodb://127.0.0.1:27017"

        with self.assertRaises(RuntimeError):
            validate_runtime_config(BadSecretProd)

        class ShortSecretProd:
            IS_PRODUCTION = True
            USING_EPHEMERAL_SECRET = False
            SECRET_KEY = "short-secret"
            ALLOW_IN_MEMORY_FALLBACK = False
            MONGO_URI = "mongodb://127.0.0.1:27017"

        with self.assertRaises(RuntimeError):
            validate_runtime_config(ShortSecretProd)

        class MissingMongoProd:
            IS_PRODUCTION = True
            USING_EPHEMERAL_SECRET = False
            SECRET_KEY = "a" * 40
            ALLOW_IN_MEMORY_FALLBACK = False
            MONGO_URI = ""

        with self.assertRaises(RuntimeError):
            validate_runtime_config(MissingMongoProd)

    def test_health_reports_stage3_metadata_without_leaking_uri(self):
        res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        body = res.get_json()
        self.assertEqual(body["stage"], "3")
        db = body["database"]
        self.assertEqual(db["mode"], "in_memory_fallback")
        self.assertFalse(db["is_persistent"])
        self.assertFalse(db["indexes_ready"])
        self.assertEqual(
            set(db["collections"]),
            {
                "users",
                "drivers",
                "bookings",
                "ride_history",
                "journeys",
                "ai_conversations",
                "ai_messages",
                "ai_preferences",
                "ride_reviews",
                "notifications",
                "parcels",
                "promotions",
                "promo_redemptions",
            },
        )
        self.assertNotIn("27099", str(body))
        self.assertNotIn("mongo_uri", str(body).lower())

    def test_repository_enforces_unique_constraints_and_active_driver_exclusivity(self):
        store = get_store()

        # Duplicate user email blocked at repository layer
        with self.assertRaises(DuplicateRecordError):
            store.users.insert_one(
                {
                    "_id": "usr_dup_test",
                    "role": "passenger",
                    "name": "Dup",
                    "email": "passenger@nextride.demo",
                    "phone": "+919000000000",
                    "password_hash": "x",
                    "saved_locations": [],
                }
            )

        # Duplicate booking_code blocked
        store.bookings.insert_one(
            {
                "_id": "bk_uniq_1",
                "booking_code": "NR-UNIQ01",
                "status": "accepted",
                "assigned_driver_id": "drv_lock_test",
            }
        )
        with self.assertRaises(DuplicateRecordError):
            store.bookings.insert_one(
                {
                    "_id": "bk_uniq_2",
                    "booking_code": "NR-UNIQ01",
                    "status": "requested",
                    "assigned_driver_id": None,
                }
            )

        # Same driver cannot hold two simultaneous accepted/in_progress trips
        with self.assertRaises(DuplicateRecordError):
            store.bookings.insert_one(
                {
                    "_id": "bk_drv_conflict",
                    "booking_code": "NR-UNIQ02",
                    "status": "in_progress",
                    "assigned_driver_id": "drv_lock_test",
                }
            )

        # Duplicate ride_history booking_id blocked
        store.ride_history.insert_one({"_id": "rh_1", "booking_id": "bk_uniq_1", "fare_final": 100})
        with self.assertRaises(DuplicateRecordError):
            store.ride_history.insert_one({"_id": "rh_2", "booking_id": "bk_uniq_1", "fare_final": 100})

    def test_seed_demo_accounts_is_idempotent_and_preserves_existing_data(self):
        store = get_store()
        store.drivers.update_one(
            {"_id": "drv_demo_economy"},
            {"$set": {"total_trips": 7, "total_earnings": 1250.5}},
        )
        before_users = store.users.count()
        before_drivers = store.drivers.count()

        seed_demo_accounts()
        seed_demo_accounts()

        self.assertEqual(store.users.count(), before_users)
        self.assertEqual(store.drivers.count(), before_drivers)
        drv = store.drivers.find_one({"_id": "drv_demo_economy"})
        self.assertEqual(drv["total_trips"], 7)
        self.assertEqual(drv["total_earnings"], 1250.5)

    def test_two_stage_creation_rolls_back_orphaned_bookings_on_journey_insert_error(self):
        p_tok = self.client.post(
            "/api/auth/login",
            json={"email": "passenger@nextride.demo", "password": "DemoPass123", "role": "passenger"},
        ).get_json()["token"]
        # Bring two distinct drivers online with verified GPS near pickup and Patancheru hub
        for email, lat, lng in (
            ("hyd-firstmile@nextride.demo", 17.5000, 78.3700),
            ("ts-stage2@nextride.demo", 17.5295, 78.2660),
        ):
            dtok = self.client.post(
                "/api/auth/login",
                json={"email": email, "password": "DemoDriver123", "role": "driver"},
            ).get_json()["token"]
            hdr = {"Authorization": f"Bearer {dtok}"}
            self.client.put(
                "/api/drivers/location",
                json={"lat": lat, "lng": lng, "label": "Hyderabad Live GPS", "source": "gps"},
                headers=hdr,
            )
            self.client.put("/api/drivers/availability", json={"is_online": True}, headers=hdr)
        store = get_store()
        before_bookings = store.bookings.count()

        with patch.object(store.journeys, "insert_one", side_effect=RuntimeError("simulated DB failure")):
            with self.assertRaises(RuntimeError):
                self.client.post(
                    "/api/two-stage/journeys",
                    json={
                        "pickup": {"address": "Miyapur, Hyderabad", "lat": 17.4964, "lng": 78.3728},
                        "destination": {"address": "Isnapur, Telangana", "lat": 17.5390, "lng": 78.1878},
                        "road_category": "economy",
                    },
                    headers={"Authorization": f"Bearer {p_tok}"},
                )

        self.assertEqual(store.bookings.count(), before_bookings)

    def test_unreachable_mongo_fails_fast_when_fallback_disabled(self):
        class StrictUnreachableConfig(Config):
            TESTING = True
            DEBUG = False
            ALLOW_IN_MEMORY_FALLBACK = False
            MONGO_URI = "mongodb://baduser:SecretPass123@127.0.0.1:27099"
            MONGO_SERVER_SELECTION_TIMEOUT_MS = 500

        with self.assertRaises(RuntimeError) as ctx:
            create_app(StrictUnreachableConfig)
        self.assertNotIn("SecretPass123", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
