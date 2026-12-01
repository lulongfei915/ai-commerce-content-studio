import httpx
import pytest

from app.adapters import vision
from app.shared.config import Settings


def test_default_prompt_model_matches_ark_example_and_disables_thinking(monkeypatch) -> None:
    settings = Settings(_env_file=None, ark_api_key="test", ark_vision_model="vision-endpoint")

    def post(url, *, headers, json, timeout):
        assert url.endswith("/chat/completions")
        assert json["model"] == "doubao-seed-2-1-pro-260915"
        assert json["thinking"] == {"type": "disabled"}
        return httpx.Response(200, request=httpx.Request("POST", url), json={
            "id": "request-1",
            "choices": [{"finish_reason": "stop", "message": {"content": "增强后的提示词"}}],
        })

    monkeypatch.setattr(vision.httpx, "post", post)
    assert vision.suggest(settings, "输出提示词", {"prompt": "原文"}, [])[0] == "增强后的提示词"


@pytest.mark.parametrize("model", ["doubao-text-endpoint", "deepseek-text-endpoint"])
def test_prompt_optimization_can_use_a_text_endpoint_without_a_vision_model(
    monkeypatch, model,
) -> None:
    settings = Settings(_env_file=None, ark_api_key="test", ark_vision_model="",
                        ark_prompt_model=model)

    def post(url, *, headers, json: dict, timeout):
        assert url.endswith("/chat/completions")
        assert json["model"] == model
        assert isinstance(json["messages"][1]["content"], str)
        return httpx.Response(
            200, request=httpx.Request("POST", url),
            json={"id": "request-1", "choices": [{"message": {"content": " 商品提示词 "}}],
                  "usage": {"total_tokens": 20}},
        )

    monkeypatch.setattr(vision.httpx, "post", post)
    assert vision.suggest(settings, "输出提示词", {"prompt": "原文"}, []) == (
        "商品提示词", "request-1", {"total_tokens": 20},
    )


def test_reference_analysis_keeps_the_vision_endpoint(monkeypatch) -> None:
    settings = Settings(_env_file=None, ark_api_key="test", ark_vision_model="vision-endpoint",
                        ark_prompt_model="text-endpoint")
    image = "data:image/png;base64,fixture"

    def post(url, *, headers, json: dict, timeout):
        assert json["model"] == "vision-endpoint"
        assert "thinking" not in json
        assert json["messages"][1]["content"][1]["image_url"]["url"] == image
        return httpx.Response(
            200, request=httpx.Request("POST", url),
            content=b'{"id":"request-2","choices":[{"message":{"content":"prompt"}}]}',
        )

    monkeypatch.setattr(vision.httpx, "post", post)
    assert vision.suggest(settings, "输出提示词", {"prompt": "原文"}, [image])[0] == "prompt"


def test_missing_prompt_endpoint_never_sends_a_request(monkeypatch) -> None:
    def unexpected(*args, **kwargs):
        pytest.fail("missing configuration must fail before sending a request")

    monkeypatch.setattr(vision.httpx, "post", unexpected)
    settings = Settings(
        _env_file=None, ark_api_key="test", ark_vision_model="", ark_prompt_model="",
    )
    with pytest.raises(ValueError, match="assistance_model_not_configured"):
        vision.suggest(settings, "输出提示词", {"prompt": "original"}, [])
