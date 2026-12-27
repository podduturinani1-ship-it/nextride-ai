"""Provider-independent AI interface and OpenAI REST adapter (backend-only)."""

from abc import ABC, abstractmethod
from dataclasses import dataclass
import logging
from typing import Dict, List, Optional
import requests

from ..utils.errors import APIError

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class AIProviderResult:
    content: str
    provider: str
    model: str
    finish_reason: Optional[str] = None


class AIProvider(ABC):
    """Abstract interface so AI providers can be swapped without changing routes or storage."""

    provider_name: str = "unconfigured"

    @property
    @abstractmethod
    def is_configured(self) -> bool:
        """Return True only when all required credentials and model settings exist."""

    @property
    @abstractmethod
    def model_name(self) -> str:
        """Configured model identifier (empty when unconfigured)."""

    @abstractmethod
    def generate_reply(
        self,
        messages: List[Dict[str, str]],
        *,
        timeout_seconds: float = 20.0,
    ) -> AIProviderResult:
        """Generate a single assistant reply from sanitized role/content messages."""


class OpenAIProvider(AIProvider):
    """Minimal REST adapter for OpenAI's Chat Completions API using `requests`."""

    provider_name = "openai"

    def __init__(self, api_key: str, model: str, base_url: str = "https://api.openai.com/v1"):
        self._api_key = (api_key or "").strip()
        self._model = (model or "").strip()
        self._base_url = (base_url or "https://api.openai.com/v1").rstrip("/")

    @property
    def is_configured(self) -> bool:
        return bool(self._api_key and self._model)

    @property
    def model_name(self) -> str:
        return self._model

    def generate_reply(
        self,
        messages: List[Dict[str, str]],
        *,
        timeout_seconds: float = 20.0,
    ) -> AIProviderResult:
        if not self.is_configured:
            raise APIError(
                "AI Travel Companion is not configured on the server yet.",
                503,
                "AI_NOT_CONFIGURED",
            )

        endpoint = f"{self._base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": self._model,
            "messages": messages,
        }

        try:
            response = requests.post(
                endpoint,
                headers=headers,
                json=payload,
                timeout=max(1.0, float(timeout_seconds)),
            )
        except requests.Timeout:
            logger.warning("AI provider timeout (%s)", self.provider_name)
            raise APIError(
                "The AI service took too long to respond. Please try again.",
                504,
                "AI_TIMEOUT",
            )
        except requests.RequestException:
            # Never log request headers, keys, or raw exception strings that could leak credentials
            logger.warning("AI provider connection error (%s)", self.provider_name)
            raise APIError(
                "The AI service is temporarily unavailable. Please try again later.",
                502,
                "AI_PROVIDER_UNAVAILABLE",
            )

        if response.status_code == 429:
            raise APIError(
                "The AI service is currently rate-limited. Please try again shortly.",
                429,
                "AI_PROVIDER_RATE_LIMITED",
            )

        if response.status_code >= 400:
            logger.warning(
                "AI provider returned HTTP %s (%s)", response.status_code, self.provider_name
            )
            raise APIError(
                "The AI service could not complete this request.",
                502,
                "AI_PROVIDER_ERROR",
            )

        try:
            data = response.json()
        except ValueError:
            logger.warning("AI provider returned invalid JSON (%s)", self.provider_name)
            raise APIError(
                "The AI service returned an invalid response.",
                502,
                "AI_INVALID_RESPONSE",
            )

        choices = data.get("choices") if isinstance(data, dict) else None
        if not isinstance(choices, list) or not choices:
            raise APIError(
                "The AI service returned an empty response.",
                502,
                "AI_INVALID_RESPONSE",
            )

        first = choices[0] if isinstance(choices[0], dict) else {}
        message = first.get("message") if isinstance(first.get("message"), dict) else {}
        content = message.get("content")
        if not isinstance(content, str) or not content.strip():
            raise APIError(
                "The AI service returned an empty response.",
                502,
                "AI_INVALID_RESPONSE",
            )

        return AIProviderResult(
            content=content.strip(),
            provider=self.provider_name,
            model=str(data.get("model") or self._model),
            finish_reason=(
                str(first.get("finish_reason")) if first.get("finish_reason") is not None else None
            ),
        )


class GeminiProvider(AIProvider):
    """Minimal REST adapter for Google Gemini's `generateContent` API using `requests`."""

    provider_name = "gemini"

    def __init__(
        self,
        api_key: str,
        model: str,
        base_url: str = "https://generativelanguage.googleapis.com/v1beta",
    ):
        self._api_key = (api_key or "").strip()
        raw_model = (model or "").strip()
        if raw_model.startswith("models/"):
            raw_model = raw_model.split("/", 1)[1]
        self._model = raw_model
        self._base_url = (
            base_url or "https://generativelanguage.googleapis.com/v1beta"
        ).rstrip("/")

    @property
    def is_configured(self) -> bool:
        return bool(self._api_key and self._model)

    @property
    def model_name(self) -> str:
        return self._model

    def _to_gemini_payload(self, messages: List[Dict[str, str]]) -> Dict[str, object]:
        system_parts: List[str] = []
        contents: List[Dict[str, object]] = []

        for msg in messages:
            role = msg.get("role")
            content = msg.get("content")
            if not isinstance(content, str) or not content.strip():
                continue
            text = content.strip()
            if role == "system":
                system_parts.append(text)
            elif role == "assistant":
                contents.append({"role": "model", "parts": [{"text": text}]})
            elif role == "user":
                contents.append({"role": "user", "parts": [{"text": text}]})

        if not contents:
            raise APIError("Message cannot be empty.", 400, "EMPTY_MESSAGE")

        payload: Dict[str, object] = {"contents": contents}
        if system_parts:
            payload["system_instruction"] = {
                "parts": [{"text": "\n\n".join(system_parts)}]
            }
        return payload

    def generate_reply(
        self,
        messages: List[Dict[str, str]],
        *,
        timeout_seconds: float = 20.0,
    ) -> AIProviderResult:
        if not self.is_configured:
            raise APIError(
                "AI Travel Companion is not configured on the server yet.",
                503,
                "AI_NOT_CONFIGURED",
            )

        endpoint = f"{self._base_url}/models/{self._model}:generateContent"
        # Use x-goog-api-key header instead of query string to prevent key exposure in URLs/logs
        headers = {
            "x-goog-api-key": self._api_key,
            "Content-Type": "application/json",
        }
        payload = self._to_gemini_payload(messages)

        try:
            response = requests.post(
                endpoint,
                headers=headers,
                json=payload,
                timeout=max(1.0, float(timeout_seconds)),
            )
        except requests.Timeout:
            logger.warning("AI provider timeout (%s)", self.provider_name)
            raise APIError(
                "The AI service took too long to respond. Please try again.",
                504,
                "AI_TIMEOUT",
            )
        except requests.RequestException:
            logger.warning("AI provider connection error (%s)", self.provider_name)
            raise APIError(
                "The AI service is temporarily unavailable. Please try again later.",
                502,
                "AI_PROVIDER_UNAVAILABLE",
            )

        if response.status_code == 429:
            err_status = ""
            try:
                err_obj = (response.json() or {}).get("error") or {}
                err_status = str(err_obj.get("status") or "").upper()
            except ValueError:
                pass
            if err_status == "RESOURCE_EXHAUSTED":
                raise APIError(
                    "The AI service quota has been reached. Please try again later.",
                    429,
                    "AI_QUOTA_EXHAUSTED",
                )
            raise APIError(
                "The AI service is currently rate-limited. Please try again shortly.",
                429,
                "AI_PROVIDER_RATE_LIMITED",
            )

        if response.status_code >= 400:
            logger.warning(
                "AI provider returned HTTP %s (%s)", response.status_code, self.provider_name
            )
            raise APIError(
                "The AI service could not complete this request.",
                502,
                "AI_PROVIDER_ERROR",
            )

        try:
            data = response.json()
        except ValueError:
            logger.warning("AI provider returned invalid JSON (%s)", self.provider_name)
            raise APIError(
                "The AI service returned an invalid response.",
                502,
                "AI_INVALID_RESPONSE",
            )

        candidates = data.get("candidates") if isinstance(data, dict) else None
        if not isinstance(candidates, list) or not candidates:
            raise APIError(
                "The AI service returned an empty response.",
                502,
                "AI_INVALID_RESPONSE",
            )

        first = candidates[0] if isinstance(candidates[0], dict) else {}
        content_obj = first.get("content") if isinstance(first.get("content"), dict) else {}
        parts = content_obj.get("parts") if isinstance(content_obj.get("parts"), list) else []
        text_chunks = [
            p["text"].strip()
            for p in parts
            if isinstance(p, dict)
            and not p.get("thought")
            and isinstance(p.get("text"), str)
            and p["text"].strip()
        ]
        if not text_chunks:
            raise APIError(
                "The AI service returned an empty response.",
                502,
                "AI_INVALID_RESPONSE",
            )

        return AIProviderResult(
            content="\n".join(text_chunks).strip(),
            provider=self.provider_name,
            model=str(data.get("modelVersion") or self._model),
            finish_reason=(
                str(first.get("finishReason")) if first.get("finishReason") is not None else None
            ),
        )


def create_ai_provider(config) -> AIProvider:
    """Factory selecting the configured AI provider from Flask config."""
    provider_id = str(config.get("AI_PROVIDER", "openai") or "openai").strip().lower()
    if provider_id == "openai":
        return OpenAIProvider(
            api_key=str(config.get("OPENAI_API_KEY", "") or ""),
            model=str(config.get("AI_MODEL", "") or ""),
            base_url=str(config.get("OPENAI_BASE_URL", "https://api.openai.com/v1") or ""),
        )
    if provider_id == "gemini":
        return GeminiProvider(
            api_key=str(config.get("GEMINI_API_KEY", "") or ""),
            model=str(config.get("GEMINI_MODEL", "") or ""),
            base_url=str(
                config.get(
                    "GEMINI_BASE_URL",
                    "https://generativelanguage.googleapis.com/v1beta",
                )
                or ""
            ),
        )
    raise APIError(
        "Configured AI provider is not supported.",
        503,
        "AI_PROVIDER_UNSUPPORTED",
    )
