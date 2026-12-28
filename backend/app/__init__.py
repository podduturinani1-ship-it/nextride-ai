"""NextRide AI Flask application factory."""

import logging
from flask import Flask
from flask_cors import CORS

from .config import Config, validate_runtime_config
from .extensions import init_datastore
from .routes.ai import ai_bp
from .routes.auth import auth_bp
from .routes.driver import driver_bp
from .routes.health import health_bp
from .routes.locations import locations_bp
from .routes.metro import journeys_bp, metro_bp
from .routes.notifications import notifications_bp
from .routes.parcels import parcels_bp
from .routes.promotions import promotions_bp
from .routes.two_stage import two_stage_bp
from .routes.passenger import passenger_bp
from .routes.reviews import reviews_bp
from .routes.rides import rides_bp
from .seed import seed_demo_accounts
from .utils.errors import register_error_handlers


def create_app(config_class=Config) -> Flask:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )

    app = Flask(__name__)
    app.config.from_object(config_class)
    validate_runtime_config(config_class)

    if app.config.get("IS_PRODUCTION") and app.config.get("ALLOW_IN_MEMORY_FALLBACK"):
        logging.getLogger(__name__).warning(
            "ALLOW_IN_MEMORY_FALLBACK is enabled in production mode. "
            "Data will NOT persist across restarts if MongoDB is unreachable."
        )

    if app.config.get("USING_EPHEMERAL_SECRET"):
        logging.getLogger(__name__).warning(
            "SECRET_KEY not set in environment; using an ephemeral dev secret. "
            "Tokens will reset on server restart."
        )

    CORS(
        app,
        resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}},
        supports_credentials=False,
    )

    init_datastore(config_class)
    if app.config.get("SEED_DEMO_DATA"):
        seed_demo_accounts()

    register_error_handlers(app)

    app.register_blueprint(health_bp, url_prefix="/api")
    app.register_blueprint(ai_bp, url_prefix="/api/ai")
    app.register_blueprint(auth_bp, url_prefix="/api/auth")
    app.register_blueprint(passenger_bp, url_prefix="/api/passengers")
    app.register_blueprint(reviews_bp, url_prefix="/api/reviews")
    app.register_blueprint(driver_bp, url_prefix="/api/drivers")
    app.register_blueprint(locations_bp, url_prefix="/api/locations")
    app.register_blueprint(rides_bp, url_prefix="/api/rides")
    app.register_blueprint(notifications_bp, url_prefix="/api/notifications")
    app.register_blueprint(parcels_bp, url_prefix="/api/parcels")
    app.register_blueprint(promotions_bp, url_prefix="/api/promotions")
    app.register_blueprint(metro_bp, url_prefix="/api/metro")
    app.register_blueprint(journeys_bp, url_prefix="/api/journeys")
    app.register_blueprint(two_stage_bp, url_prefix="/api/two-stage")

    return app
