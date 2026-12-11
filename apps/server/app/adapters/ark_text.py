import json
from typing import Any

import httpx

from app.shared.config import Settings


class ArkTextError(Exception):
    pass


def output_text(response: dict[str, Any]) -> str:
    messages = response.get("output") or []
    return "\n\n".join(
        "".join(part["text"] for part in message.get("content", [])
                if part.get("type") == "output_text" and isinstance(part.get("text"), str))
        for message in messages if message.get("type") == "message"
        and message.get("role") == "assistant"
    ).strip()


def generate_answer(settings: Settings, api_key: str, question: str) -> str:
    payload = {
        "model": settings.ark_text_model,
        "stream": True,
        "store": False,
        "max_output_tokens": 8192,
        "tools": [{"type": "web_search", "max_keyword": 3}],
        "input": [{"role": "user", "content": [{"type": "input_text", "text": question}]}],
    }
    try:
        with httpx.stream(
            "POST", f"{settings.ark_base_url.rstrip('/')}/responses",
            headers={"Authorization": f"Bearer {api_key}", "Accept": "text/event-stream"},
            json=payload, timeout=settings.ark_timeout_seconds,
        ) as response:
            response.raise_for_status()
            for line in response.iter_lines():
                if not line.startswith("data:"):
                    continue
                data = line.removeprefix("data:").strip()
                if data == "[DONE]":
                    break
                event = json.loads(data)
                event_type = event.get("type")
                if event_type in {"error", "response.failed", "response.incomplete"}:
                    break
                if event_type == "response.completed":
                    answer = output_text(event["response"])
                    if answer:
                        return answer
                    break
    except httpx.TimeoutException as cause:
        raise ArkTextError("text_generation_timeout") from cause
    except (httpx.HTTPError, ValueError, TypeError, KeyError, AttributeError) as cause:
        raise ArkTextError("text_generation_failed") from cause
    raise ArkTextError("text_generation_failed")
