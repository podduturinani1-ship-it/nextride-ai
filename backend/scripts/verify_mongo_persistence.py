"""Stage 3 real MongoDB persistence & restart verification script.

Uses a live Flask API against the configured MongoDB database (recommended: set
MONGO_DB_NAME=nextride_ai_stage3_test in your environment so production/dev data stays clean).

Workflow:
  1. Start Flask with MongoDB connected (ALLOW_IN_MEMORY_FALLBACK=false, persistent SECRET_KEY).
  2. Run:  .\.venv\Scripts\python.exe scripts\verify_mongo_persistence.py --phase write
  3. Stop Flask and restart Flask.
  4. Run:  .\.venv\Scripts\python.exe scripts\verify_mongo_persistence.py --phase verify
  5. Optional cleanup (only if using a dedicated test database ending with _test):
     .\.venv\Scripts\python.exe scripts\verify_mongo_persistence.py --cleanup
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path
import requests
from pymongo import MongoClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.config import Config, redact_mongo_uri

STATE_FILE = Path(__file__).resolve().parent / ".stage3_verify_state.json"
API_BASE = os.getenv("VERIFY_API_BASE", "http://127.0.0.1:5000/api").rstrip("/")


def _assert_live_mongo() -> dict:
    r = requests.get(f"{API_BASE}/health", timeout=8)
    r.raise_for_status()
    health = r.json()
    db = health.get("database", {})
    if not db.get("is_persistent") or db.get("mode") != "mongodb":
        raise RuntimeError(
            f"Refusing to run persistence verification: backend is in mode '{db.get('mode')}' "
            f"(is_persistent={db.get('is_persistent')}). Connect MongoDB first."
        )
    if health.get("security", {}).get("using_ephemeral_secret"):
        print("[WARN] Backend is using an ephemeral SECRET_KEY. Set SECRET_KEY in backend/.env for persistent JWTs.")
    return health


def _login(email: str, password: str, role: str) -> str:
    r = requests.post(
        f"{API_BASE}/auth/login",
        json={"email": email, "password": password, "role": role},
        timeout=10,
    )
    r.raise_for_status()
    return r.json()["token"]


def _hdr(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def phase_write() -> None:
    health = _assert_live_mongo()
    db_name = health["database"]["database_name"]
    print(f"[OK] Backend connected to MongoDB database '{db_name}' with indexes_ready={health['database']['indexes_ready']}")

    stamp = int(time.time())
    pax_direct_email = f"s3-direct-{stamp}@example.com"
    pax_metro_email = f"s3-metro-{stamp}@example.com"
    pax_ts_email = f"s3-twostage-{stamp}@example.com"
    pw = f"S3!Persist-{stamp % 10000}"

    # 1. Register 3 fresh passengers (Direct, Metro + Ride, Two-Stage)
    def reg_pax(name: str, email: str) -> tuple[str, str]:
        res = requests.post(
            f"{API_BASE}/auth/register",
            json={"role": "passenger", "name": name, "email": email, "phone": "+919800011122", "password": pw},
            timeout=10,
        )
        res.raise_for_status()
        return res.json()["token"], res.json()["user"]["id"]

    t_direct, id_direct = reg_pax("Stage3 Direct", pax_direct_email)
    t_metro, id_metro = reg_pax("Stage3 Metro", pax_metro_email)
    t_ts, id_ts = reg_pax("Stage3 TwoStage", pax_ts_email)

    # Save a location to confirm saved_locations persistence
    sl = requests.post(
        f"{API_BASE}/passengers/saved-locations",
        json={"label": "Campus", "address": "HITEC City, Hyderabad", "lat": 17.4488, "lng": 78.3827},
        headers=_hdr(t_direct),
        timeout=10,
    )
    sl.raise_for_status()

    # 2. Direct Ride: book + accept + start + complete (persists into bookings, ride_history, driver earnings)
    bk_res = requests.post(
        f"{API_BASE}/rides",
        json={
            "pickup": {"address": "Banjara Hills, Hyderabad", "lat": 17.4126, "lng": 78.4482},
            "destination": {"address": "HITEC City, Hyderabad", "lat": 17.4488, "lng": 78.3827},
            "category": "auto",
        },
        headers=_hdr(t_direct),
        timeout=12,
    )
    bk_res.raise_for_status()
    direct_booking = bk_res.json()["booking"]
    auto_tok = _login("auto@nextride.demo", "DemoDriver123", "driver")
    # Accept/start/complete via whichever auto driver was matched (or demo auto if assigned)
    if direct_booking.get("driver", {}).get("id") == "drv_demo_auto":
        requests.post(f"{API_BASE}/rides/{direct_booking['id']}/accept", headers=_hdr(auto_tok), timeout=10).raise_for_status()
        requests.post(f"{API_BASE}/rides/{direct_booking['id']}/start", headers=_hdr(auto_tok), timeout=10).raise_for_status()
        requests.post(f"{API_BASE}/rides/{direct_booking['id']}/complete", headers=_hdr(auto_tok), timeout=10).raise_for_status()
        direct_final_status = "completed"
    else:
        direct_final_status = direct_booking["status"]

    # 3. Metro + Ride journey
    mj_res = requests.post(
        f"{API_BASE}/journeys",
        json={
            "pickup": {"address": "Bachupally, Hyderabad", "lat": 17.5280, "lng": 78.3740},
            "destination": {"address": "Secunderabad, Hyderabad", "lat": 17.4480, "lng": 78.5040},
            "road_category": "economy",
        },
        headers=_hdr(t_metro),
        timeout=15,
    )
    mj_res.raise_for_status()
    metro_j = mj_res.json()["journey"]

    # 4. Two-Stage journey
    ts_res = requests.post(
        f"{API_BASE}/two-stage/journeys",
        json={
            "pickup": {"address": "Miyapur, Hyderabad", "lat": 17.4964, "lng": 78.3728},
            "destination": {"address": "Isnapur, Telangana", "lat": 17.5390, "lng": 78.1878},
            "road_category": "economy",
        },
        headers=_hdr(t_ts),
        timeout=15,
    )
    ts_res.raise_for_status()
    ts_j = ts_res.json()["journey"]

    # 5. Direct MongoDB verification of collections & indexes
    client = MongoClient(Config.MONGO_URI, serverSelectionTimeoutMS=4000)
    try:
        db = client[db_name]
        for col in ("users", "drivers", "bookings", "ride_history", "journeys"):
            cnt = db[col].count_documents({})
            idxs = list(db[col].index_information().keys())
            print(f"[MONGO] {col}: count={cnt}, indexes={idxs}")
        assert db.users.find_one({"_id": id_direct}) is not None
        assert db.bookings.find_one({"_id": direct_booking["id"]}) is not None
        assert db.journeys.find_one({"_id": metro_j["id"]}) is not None
        assert db.journeys.find_one({"_id": ts_j["id"]}) is not None
    finally:
        client.close()

    state = {
        "db_name": db_name,
        "password": pw,
        "pax_direct_email": pax_direct_email,
        "pax_metro_email": pax_metro_email,
        "pax_ts_email": pax_ts_email,
        "direct_booking_id": direct_booking["id"],
        "direct_booking_status": direct_final_status,
        "metro_journey_id": metro_j["id"],
        "metro_journey_status": metro_j["status"],
        "ts_journey_id": ts_j["id"],
        "ts_journey_status": ts_j["status"],
    }
    STATE_FILE.write_text(json.dumps(state, indent=2), encoding="utf-8")
    print(f"[OK] Write phase complete. Now RESTART Flask, then run --phase verify.")


def phase_verify() -> None:
    if not STATE_FILE.exists():
        raise RuntimeError(f"State file not found: {STATE_FILE}. Run --phase write first.")
    state = json.loads(STATE_FILE.read_text(encoding="utf-8"))
    health = _assert_live_mongo()
    assert health["database"]["database_name"] == state["db_name"], "Database name changed across restart!"

    # Re-authenticate using the same accounts after Flask restart
    t_direct = _login(state["pax_direct_email"], state["password"], "passenger")
    t_metro = _login(state["pax_metro_email"], state["password"], "passenger")
    t_ts = _login(state["pax_ts_email"], state["password"], "passenger")

    # Verify saved location persisted
    prof = requests.get(f"{API_BASE}/passengers/profile", headers=_hdr(t_direct), timeout=10)
    prof.raise_for_status()
    assert any(l["label"] == "Campus" for l in prof.json()["user"]["saved_locations"])

    # Verify Direct Ride booking & status persisted
    bk = requests.get(f"{API_BASE}/rides/{state['direct_booking_id']}", headers=_hdr(t_direct), timeout=10)
    bk.raise_for_status()
    assert bk.json()["booking"]["status"] == state["direct_booking_status"]

    # Verify Metro + Ride journey & state persisted
    mj = requests.get(f"{API_BASE}/journeys/{state['metro_journey_id']}", headers=_hdr(t_metro), timeout=10)
    mj.raise_for_status()
    assert mj.json()["journey"]["status"] == state["metro_journey_status"]

    # Verify Two-Stage journey & state persisted
    ts = requests.get(f"{API_BASE}/two-stage/journeys/{state['ts_journey_id']}", headers=_hdr(t_ts), timeout=10)
    ts.raise_for_status()
    assert ts.json()["journey"]["status"] == state["ts_journey_status"]

    # Verify demo accounts still work
    _login("passenger@nextride.demo", "DemoPass123", "passenger")
    _login("driver@nextride.demo", "DemoDriver123", "driver")

    print("[PASS] ALL Stage 3 MongoDB persistence & restart checks succeeded!")


def phase_cleanup() -> None:
    db_name = Config.MONGO_DB_NAME
    if not db_name.endswith("_test"):
        raise RuntimeError(
            f"Refusing to drop database '{db_name}': only databases ending with '_test' may be dropped."
        )
    client = MongoClient(Config.MONGO_URI, serverSelectionTimeoutMS=4000)
    try:
        client.drop_database(db_name)
        print(f"[OK] Dropped test database '{db_name}' at {redact_mongo_uri(Config.MONGO_URI)}.")
    finally:
        client.close()
    if STATE_FILE.exists():
        STATE_FILE.unlink()


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify NextRide AI MongoDB persistence across Flask restart.")
    parser.add_argument("--phase", choices=("write", "verify"), help="Verification phase to execute.")
    parser.add_argument("--cleanup", action="store_true", help="Drop test database (only *_test).")
    args = parser.parse_args()

    if args.cleanup:
        phase_cleanup()
        return 0
    if args.phase == "write":
        phase_write()
        return 0
    if args.phase == "verify":
        phase_verify()
        return 0
    parser.error("Provide --phase write, --phase verify, or --cleanup.")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
