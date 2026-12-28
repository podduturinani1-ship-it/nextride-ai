"""Tests for Uber-inspired booking upgrade: expanded vehicle catalogue, scheduled rides,
ride-for-someone-else, genuine promotions, and Telangana route-coverage validation.

Uses isolated in-memory storage only. Never calls live Gemini/OpenAI APIs or production Atlas.
"""

from datetime import datetime, timedelta, timezone
import unittest
from unittest.mock import patch

from app import create_app
from app.extensions import get_store
from app.services.scheduler_service import process_due_scheduled_rides


def _fake_route(p_lat, p_lng, d_lat, d_lng):
    return {
        "distance_km": 6.5,
        "duration_min": 18.0,
        "coordinates": [[p_lat, p_lng], [d_lat, d_lng]],
        "source": "osrm",
        "is_fallback": False,
        "notice": None,
    }


class BookingUpgradeConfig:
    TESTING = True
    ENV = "development"
    IS_PRODUCTION = False
    DEBUG = False
    SECRET_KEY = "booking-upgrade-test-secret-key-at-least-32-chars"
    USING_EPHEMERAL_SECRET = False
    JWT_EXPIRY_HOURS = 2
    GPS_MAX_AGE_SECONDS = 120
    DISPATCH_RADIUS_KM = 10.0
    MONGO_URI = "mongodb://127.0.0.1:27099"
    MONGO_DB_NAME = "nextride_booking_upgrade_unit"
    MONGO_SERVER_SELECTION_TIMEOUT_MS = 200
    ALLOW_IN_MEMORY_FALLBACK = True
    CORS_ORIGINS = ["http://localhost:5173"]
    NOMINATIM_BASE_URL = "https://nominatim.openstreetmap.org"
    NOMINATIM_USER_AGENT = "NextRideAI-Test/1.0"
    OSRM_BASE_URL = "https://router.project-osrm.org"
    EXTERNAL_HTTP_TIMEOUT = 2.0
    SEED_DEMO_DATA = True
    SERVICE_AREA_ENFORCED = True
    SERVICE_MIN_LAT = 17.05
    SERVICE_MAX_LAT = 17.85
    SERVICE_MIN_LNG = 78.00
    SERVICE_MAX_LNG = 78.85
    SERVICE_MAX_RADIUS_KM = 65.0
    AI_PROVIDER = "gemini"
    OPENAI_API_KEY = ""
    OPENAI_BASE_URL = "https://api.openai.com/v1"
    AI_MODEL = ""
    GEMINI_API_KEY = ""
    GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
    GEMINI_MODEL = ""
    AI_REQUEST_TIMEOUT_SECONDS = 5.0
    AI_MAX_MESSAGE_LENGTH = 2000
    AI_CONTEXT_MESSAGE_LIMIT = 12
    AI_CHAT_RATE_LIMIT_PER_MIN = 30
    AI_API_RATE_LIMIT_PER_MIN = 100


class BookingUpgradeTestCase(unittest.TestCase):
    def setUp(self):
        self._p1 = patch("app.services.ride_service.get_route", side_effect=_fake_route)
        self._p2 = patch("app.routes.rides.get_route", side_effect=_fake_route)
        self._p3 = patch("app.services.parcel_service.get_route", side_effect=_fake_route)
        self._p1.start()
        self._p2.start()
        self._p3.start()
        self.app = create_app(BookingUpgradeConfig)
        self.client = self.app.test_client()

        self.hyd_pickup = {"address": "Kukatpally, Hyderabad", "lat": 17.4849, "lng": 78.4138}
        self.hyd_dest = {"address": "Madhapur, Hyderabad", "lat": 17.4483, "lng": 78.3915}
        self.wgl_pickup = {"address": "Hanamkonda, Warangal", "lat": 18.0070, "lng": 79.5580}
        self.wgl_dest = {"address": "Warangal Railway Station", "lat": 17.9689, "lng": 79.6041}
        self.karimnagar = {"address": "Karimnagar Bus Stand", "lat": 18.4386, "lng": 79.1288}

    def tearDown(self):
        self._p1.stop()
        self._p2.stop()
        self._p3.stop()

    def _register_passenger(self, email: str, name: str = "Rider"):
        res = self.client.post(
            "/api/auth/register",
            json={
                "role": "passenger",
                "name": name,
                "email": email,
                "phone": "9876543210",
                "password": "StrongPassword1!",
            },
        )
        self.assertEqual(res.status_code, 201, res.get_json())
        d = res.get_json()
        return {"Authorization": f"Bearer {d['token']}"}, d["user"]

    def _register_driver(self, email: str, vehicle_type: str, plate: str):
        res = self.client.post(
            "/api/auth/register",
            json={
                "role": "driver",
                "name": f"Driver {vehicle_type}",
                "email": email,
                "phone": "9123456789",
                "password": "StrongDriver1!",
                "vehicle_type": vehicle_type,
                "vehicle_model": f"Model {vehicle_type}",
                "vehicle_plate": plate,
            },
        )
        return res

    def _bring_online(self, hdr, lat: float, lng: float):
        self.assertEqual(
            self.client.put(
                "/api/drivers/location",
                headers=hdr,
                json={"lat": lat, "lng": lng, "label": "Live GPS", "source": "gps"},
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.put("/api/drivers/availability", headers=hdr, json={"is_online": True}).status_code,
            200,
        )

    # 1) Expanded vehicle catalogue
    def test_expanded_vehicle_catalogue_registration_and_parcel_isolation(self):
        cat_res = self.client.get("/api/rides/categories")
        self.assertEqual(cat_res.status_code, 200)
        cat_body = cat_res.get_json()
        self.assertEqual(len(cat_body["categories"]), 10)
        self.assertEqual(len(cat_body["parcel_categories"]), 3)

        p_hdr, _ = self._register_passenger("vc-p@test.local")

        # Unsupported category rejected on registration & booking
        self.assertEqual(self._register_driver("bad@test.local", "helicopter", "TS-09-XX-0001").status_code, 400)
        self.assertEqual(
            self.client.post(
                "/api/rides",
                headers=p_hdr,
                json={"pickup": self.hyd_pickup, "destination": self.hyd_dest, "category": "helicopter"},
            ).status_code,
            400,
        )

        # Parcel-only vehicle rejected for passenger rides
        for pv in ("parcel_bike", "parcel_scooter", "parcel_auto"):
            r = self.client.post(
                "/api/rides",
                headers=p_hdr,
                json={"pickup": self.hyd_pickup, "destination": self.hyd_dest, "category": pv},
            )
            self.assertEqual(r.status_code, 400, r.get_json())
            self.assertEqual(r.get_json()["error"]["code"], "PARCEL_VEHICLE_NOT_ALLOWED")

        # Estimate returns 10 categories with NO fabricated pickup ETAs
        est = self.client.post("/api/rides/estimate", json={"pickup": self.hyd_pickup, "destination": self.hyd_dest})
        self.assertEqual(est.status_code, 200)
        cats = est.get_json()["categories"]
        self.assertEqual(len(cats), 10)
        self.assertTrue(all(c["eta_min"] is None and c["eta_max"] is None for c in cats))

        # Driver registers with new passenger category (suv) and parcel-only (parcel_bike)
        suv_res = self._register_driver("vc-suv@test.local", "suv", "TS-09-SV-0001")
        self.assertEqual(suv_res.status_code, 201, suv_res.get_json())
        pb_res = self._register_driver("vc-pb@test.local", "parcel_bike", "TS-09-PB-0001")
        self.assertEqual(pb_res.status_code, 201, pb_res.get_json())
        pb_hdr = {"Authorization": f"Bearer {pb_res.get_json()['token']}"}
        self._bring_online(pb_hdr, 17.4855, 78.4140)

        # parcel_bike sees small parcel, NOT large parcel
        small_id = self.client.post(
            "/api/parcels",
            headers=p_hdr,
            json={
                "pickup": self.hyd_pickup,
                "destination": self.hyd_dest,
                "sender_name": "Arjun",
                "sender_phone": "9876543210",
                "recipient_name": "Kiran",
                "recipient_phone": "9876501234",
                "category": "documents",
                "size": "small",
            },
        ).get_json()["parcel"]["id"]
        large_id = self.client.post(
            "/api/parcels",
            headers=p_hdr,
            json={
                "pickup": self.hyd_pickup,
                "destination": self.hyd_dest,
                "sender_name": "Arjun",
                "sender_phone": "9876543210",
                "recipient_name": "Kiran",
                "recipient_phone": "9876501234",
                "category": "small_box",
                "size": "large",
            },
        ).get_json()["parcel"]["id"]
        self.assertEqual(self.client.post(f"/api/parcels/{large_id}/accept", headers=pb_hdr).status_code, 403)
        self.assertEqual(self.client.post(f"/api/parcels/{small_id}/accept", headers=pb_hdr).status_code, 200)

    # 2) Scheduled rides + IST->UTC + no immediate dispatch + idempotent window trigger
    def test_scheduled_ride_validation_no_immediate_dispatch_and_idempotent_trigger(self):
        p_hdr, _ = self._register_passenger("sc-p@test.local")
        d_res = self._register_driver("sc-d@test.local", "sedan", "TS-09-SD-0001")
        d_hdr = {"Authorization": f"Bearer {d_res.get_json()['token']}"}
        self._bring_online(d_hdr, 17.4855, 78.4140)

        now = datetime.now(timezone.utc)
        # Past, too soon (<15m), beyond 30 days rejected
        for bad_dt in (
            now - timedelta(hours=1),
            now + timedelta(minutes=5),
            now + timedelta(days=35),
        ):
            r = self.client.post(
                "/api/rides",
                headers=p_hdr,
                json={
                    "pickup": self.hyd_pickup,
                    "destination": self.hyd_dest,
                    "category": "sedan",
                    "scheduled_for": bad_dt.isoformat(),
                },
            )
            self.assertEqual(r.status_code, 400, r.get_json())

        # Valid IST offset timestamp (+2 hours from now)
        ist_tz = timezone(timedelta(hours=5, minutes=30))
        future_ist = (now + timedelta(hours=2)).astimezone(ist_tz).replace(microsecond=0)
        res = self.client.post(
            "/api/rides",
            headers=p_hdr,
            json={
                "pickup": self.hyd_pickup,
                "destination": self.hyd_dest,
                "category": "sedan",
                "scheduled_for": future_ist.isoformat(),
            },
        )
        self.assertEqual(res.status_code, 201, res.get_json())
        bk = res.get_json()["booking"]
        self.assertEqual(bk["status"], "scheduled")
        self.assertEqual(bk["scheduled_timezone"], "Asia/Kolkata")
        self.assertEqual(
            datetime.fromisoformat(bk["scheduled_for_utc"].replace("Z", "+00:00")),
            future_ist.astimezone(timezone.utc),
        )

        # Must NOT dispatch immediately to driver
        self.assertEqual(len(self.client.get("/api/drivers/requests", headers=d_hdr).get_json()["incoming_requests"]), 0)
        self.assertEqual(len(process_due_scheduled_rides(window_minutes=15)), 0)

        # Move scheduled_for_utc inside 10-minute window -> scheduler promotes ONCE atomically
        soon_utc = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()
        get_store().bookings.update_one({"_id": bk["id"]}, {"$set": {"scheduled_for_utc": soon_utc}})
        first_run = process_due_scheduled_rides(window_minutes=15)
        second_run = process_due_scheduled_rides(window_minutes=15)
        self.assertEqual(len(first_run), 1)
        self.assertEqual(len(second_run), 0)

        self.assertEqual(get_store().bookings.find_one({"_id": bk["id"]})["status"], "requested")
        self.assertEqual(len(self.client.get("/api/drivers/requests", headers=d_hdr).get_json()["incoming_requests"]), 1)

    # 3) Ride for someone else validation & privacy
    def test_ride_for_someone_else_validation_and_privacy(self):
        p_hdr, p_user = self._register_passenger("rf-p@test.local", "Owner Account")
        d_res = self._register_driver("rf-d@test.local", "xl", "TS-09-XL-0001")
        d_hdr = {"Authorization": f"Bearer {d_res.get_json()['token']}"}
        self._bring_online(d_hdr, 17.4855, 78.4140)

        # Invalid guest rider details rejected
        bad = self.client.post(
            "/api/rides",
            headers=p_hdr,
            json={
                "pickup": self.hyd_pickup,
                "destination": self.hyd_dest,
                "category": "xl",
                "rider_details": {"is_self": False, "name": "A", "country_code": "91", "phone": "123"},
            },
        )
        self.assertEqual(bad.status_code, 400)

        ok = self.client.post(
            "/api/rides",
            headers=p_hdr,
            json={
                "pickup": self.hyd_pickup,
                "destination": self.hyd_dest,
                "category": "xl",
                "rider_details": {
                    "is_self": False,
                    "name": "Ravi Guest",
                    "country_code": "+91",
                    "phone": "9876500001",
                },
            },
        )
        self.assertEqual(ok.status_code, 201, ok.get_json())
        bk = ok.get_json()["booking"]
        self.assertFalse(bk["rider_details"]["verified"])
        self.assertEqual(get_store().bookings.find_one({"_id": bk["id"]})["passenger_id"], p_user["id"])

        # Driver sees masked phone before accepting, full phone after accepting
        pre = self.client.get("/api/drivers/requests", headers=d_hdr).get_json()["incoming_requests"][0]
        self.assertIsNone(pre["rider_details"]["phone"])
        self.assertEqual(pre["rider_details"]["phone_masked"], "******0001")

        acc = self.client.post(f"/api/rides/{bk['id']}/accept", headers=d_hdr).get_json()["booking"]
        self.assertEqual(acc["rider_details"]["phone"], "9876500001")

    # 4) Genuine promotions validation & empty state
    def test_promotions_empty_state_validation_and_redemption(self):
        p_hdr, _ = self._register_passenger("pr-p@test.local")
        # Empty DB returns empty list (no fake offers)
        self.assertEqual(self.client.get("/api/promotions").get_json()["promotions"], [])

        now = datetime.now(timezone.utc)
        store = get_store()
        store.promotions.insert_one(
            {
                "_id": "promo_pct",
                "code": "HYD20",
                "title": "20% off Economy AC",
                "description": "Up to Rs 30 off",
                "discount_type": "percent",
                "discount_value": 20,
                "max_discount": 30,
                "min_fare": 100,
                "valid_from": (now - timedelta(days=1)).isoformat(),
                "valid_until": (now + timedelta(days=5)).isoformat(),
                "eligible_categories": ["economy"],
                "usage_limit": 10,
                "used_count": 0,
                "per_user_limit": 1,
                "is_active": True,
                "created_at": now.isoformat(),
            }
        )
        store.promotions.insert_one(
            {
                "_id": "promo_exp",
                "code": "EXPIRED10",
                "title": "Old promo",
                "discount_type": "fixed",
                "discount_value": 10,
                "max_discount": None,
                "min_fare": 0,
                "valid_from": (now - timedelta(days=10)).isoformat(),
                "valid_until": (now - timedelta(days=1)).isoformat(),
                "eligible_categories": [],
                "usage_limit": None,
                "used_count": 0,
                "per_user_limit": 1,
                "is_active": True,
                "created_at": now.isoformat(),
            }
        )

        # Only active non-expired promo listed
        listed = self.client.get("/api/promotions").get_json()["promotions"]
        self.assertEqual([p["code"] for p in listed], ["HYD20"])

        # Expired / wrong category / low fare rejected
        self.assertEqual(
            self.client.post("/api/promotions/validate", headers=p_hdr, json={"code": "EXPIRED10", "category": "economy", "fare": 200}).status_code,
            400,
        )
        self.assertEqual(
            self.client.post("/api/promotions/validate", headers=p_hdr, json={"code": "HYD20", "category": "bike", "fare": 200}).status_code,
            400,
        )
        self.assertEqual(
            self.client.post("/api/promotions/validate", headers=p_hdr, json={"code": "HYD20", "category": "economy", "fare": 50}).status_code,
            400,
        )

        # Valid percent capped at max_discount (20% of 250 = 50 -> capped at 30)
        val = self.client.post("/api/promotions/validate", headers=p_hdr, json={"code": "HYD20", "category": "economy", "fare": 250})
        self.assertEqual(val.status_code, 200)
        self.assertEqual(val.get_json()["discount_amount"], 30)
        self.assertEqual(val.get_json()["final_estimated_fare"], 220)

        # Booking redeems promo; second attempt hits per_user_limit (409)
        bk_res = self.client.post(
            "/api/rides",
            headers=p_hdr,
            json={"pickup": self.hyd_pickup, "destination": self.hyd_dest, "category": "economy", "promo_code": "HYD20"},
        )
        self.assertEqual(bk_res.status_code, 201, bk_res.get_json())
        bk = bk_res.get_json()["booking"]
        self.assertEqual(bk["promo_code"], "HYD20")
        self.assertGreater(bk["discount_amount"], 0)
        self.assertEqual(bk["fare_estimated"], bk["original_fare"] - bk["discount_amount"])
        self.assertEqual(
            self.client.post("/api/promotions/validate", headers=p_hdr, json={"code": "HYD20", "category": "economy", "fare": 200}).status_code,
            409,
        )

    # 5) Telangana route-coverage validation
    def test_telangana_zone_and_route_geometry_coverage(self):
        p_hdr, _ = self._register_passenger("tg-p@test.local")

        # Local Warangal-Hanamkonda trip accepted
        wgl_est = self.client.post("/api/rides/estimate", json={"pickup": self.wgl_pickup, "destination": self.wgl_dest})
        self.assertEqual(wgl_est.status_code, 200, wgl_est.get_json())

        # Hyderabad -> Karimnagar rejected (candidate district disabled)
        knr = self.client.post("/api/rides/estimate", json={"pickup": self.hyd_pickup, "destination": self.karimnagar})
        self.assertEqual(knr.status_code, 400)
        self.assertEqual(knr.get_json()["error"]["code"], "OUTSIDE_SERVICE_AREA")

        # Hyderabad -> Warangal rejected (both individually enabled, unconnected clusters!)
        h2w = self.client.post("/api/rides/estimate", json={"pickup": self.hyd_pickup, "destination": self.wgl_pickup})
        self.assertEqual(h2w.status_code, 400)
        self.assertEqual(h2w.get_json()["error"]["code"], "ROUTE_OUTSIDE_SERVICE_AREA")

        # Parcel booking also rejects Hyderabad -> Karimnagar
        parcel_knr = self.client.post(
            "/api/parcels",
            headers=p_hdr,
            json={
                "pickup": self.hyd_pickup,
                "destination": self.karimnagar,
                "sender_name": "Arjun",
                "sender_phone": "9876543210",
                "recipient_name": "Kiran",
                "recipient_phone": "9876501234",
                "category": "documents",
                "size": "small",
            },
        )
        self.assertEqual(parcel_knr.status_code, 400)

        # Route detour leaving core cluster even when endpoints are inside core -> REJECTED!
        def _detour_route(p_lat, p_lng, d_lat, d_lng):
            return {
                "distance_km": 220.0,
                "duration_min": 240.0,
                "coordinates": [[p_lat, p_lng], [18.4386, 79.1288], [d_lat, d_lng]],
                "source": "osrm",
                "is_fallback": False,
                "notice": None,
            }

        with patch("app.routes.rides.get_route", side_effect=_detour_route):
            detour = self.client.post("/api/rides/estimate", json={"pickup": self.hyd_pickup, "destination": self.hyd_dest})
            self.assertEqual(detour.status_code, 400)
            self.assertEqual(detour.get_json()["error"]["code"], "ROUTE_OUTSIDE_SERVICE_AREA")


if __name__ == "__main__":
    unittest.main()
