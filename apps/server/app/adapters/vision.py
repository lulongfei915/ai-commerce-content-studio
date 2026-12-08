import base64
import json
from typing import Any

import httpx

from app.shared.config import DEFAULT_ARK_PROMPT_MODEL, Settings


def data_url(mime: str, body: bytes) -> str:
    return f"data:{mime};base64,{base64.b64encode(body).decode('ascii')}"


class AssistanceModelUnconfigured(ValueError):
    def __init__(self) -> None:
        super().__init__("assistance_model_not_configured")


def assistance_model(settings: Settings, *, reference: bool) -> str:
    prompt_model = settings.ark_prompt_model.strip()
    return settings.ark_vision_model.strip() if reference else (
        prompt_model or settings.ark_vision_model.strip()
    )


def suggest(
    settings: Settings, instruction: str, context: dict[str, Any], images: list[str],
    *, video: str | None = None,
) -> tuple[str, str, dict[str, Any]]:
    model = assistance_model(settings, reference=bool(images or video))
    api_key = settings.ark_api_key.get_secret_value().strip() if settings.ark_api_key else ""
    if not api_key or not model:
        raise AssistanceModelUnconfigured()
    text_context = json.dumps(context, ensure_ascii=False)
    content: str | list[dict[str, Any]] = text_context
    if images or video:
        content = [
            {"type": "text", "text": text_context},
            *({"type": "image_url", "image_url": {"url": image}} for image in images),
        ]
        if video:
            content.append({"type": "video_url", "video_url": {"url": video, "fps": 2}})
    payload: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "system", "content": instruction},
            {"role": "user", "content": content},
        ],
        "max_tokens": 1500,
    }
    if not (images or video) and model == DEFAULT_ARK_PROMPT_MODEL:
        payload["thinking"] = {"type": "disabled"}
    response = httpx.post(
        f"{settings.ark_base_url.rstrip('/')}/chat/completions",
        headers={"Authorization": f"Bearer {api_key}"},
        json=payload,
        timeout=settings.ark_timeout_seconds,
    )
    response.raise_for_status()
    result = response.json()
    text = result["choices"][0]["message"]["content"]
    if not isinstance(text, str) or not text.strip():
        raise ValueError("empty_response")
    return (
        text.strip(),
        str(response.headers.get("x-request-id") or result["id"]),
        result.get("usage", {}),
    )
