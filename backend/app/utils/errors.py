"""Consistent API error types and Flask JSON error handlers."""

from flask import jsonify


class APIError(Exception):
    def __init__(self, message: str, status_code: int = 400, code: str = "BAD_REQUEST", details=None):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code
        self.details = details


def register_error_handlers(app):
    @app.errorhandler(APIError)
    def handle_api_error(err: APIError):
        payload = {"error": {"code": err.code, "message": err.message}}
        if err.details is not None:
            payload["error"]["details"] = err.details
        return jsonify(payload), err.status_code

    @app.errorhandler(404)
    def handle_not_found(_err):
        return jsonify({"error": {"code": "NOT_FOUND", "message": "Endpoint not found."}}), 404

    @app.errorhandler(405)
    def handle_method_not_allowed(_err):
        return jsonify({"error": {"code": "METHOD_NOT_ALLOWED", "message": "HTTP method not allowed."}}), 405

    @app.errorhandler(500)
    def handle_server_error(_err):
        return jsonify({"error": {"code": "INTERNAL_ERROR", "message": "An unexpected server error occurred."}}), 500
