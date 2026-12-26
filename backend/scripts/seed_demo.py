"""Standalone idempotent demo account seeding script for NextRide AI.

Usage (from backend/):
    .\.venv\Scripts\python.exe scripts\seed_demo.py

Safety:
- Never deletes or overwrites existing accounts, saved locations, or earnings.
- Refuses to silently seed into ephemeral in-memory storage.
"""

import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.config import Config
from app.extensions import close_datastore, get_store, init_datastore
from app.seed import seed_demo_accounts


def main() -> int:
    store = init_datastore(Config)
    try:
        if not store.is_persistent:
            print(
                f"[ABORT] MongoDB is not connected (mode={store.mode}). "
                "Configure MONGO_URI in backend/.env and start MongoDB first."
            )
            return 1

        before_users = store.users.count()
        before_drivers = store.drivers.count()
        seed_demo_accounts()
        after_users = store.users.count()
        after_drivers = store.drivers.count()

        print(
            f"[OK] Seeded MongoDB database '{store.database_name}' idempotently. "
            f"users: {before_users} -> {after_users}, "
            f"drivers: {before_drivers} -> {after_drivers}."
        )
        return 0
    finally:
        close_datastore()


if __name__ == "__main__":
    raise SystemExit(main())
