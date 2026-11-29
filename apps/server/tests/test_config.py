from app.shared.config import Settings, session_cookie_secure


def test_settings_have_safe_local_defaults() -> None:
    settings = Settings(_env_file=None)

    assert settings.api_prefix == "/api/v1"
    assert settings.storage_bucket == "studio-private"


def test_session_cookie_secure_follows_environment_unless_set() -> None:
    development = Settings(_env_file=None, environment="development", cookie_secure=None)
    production = Settings(_env_file=None, environment="production", cookie_secure=None)
    plain_http = Settings(_env_file=None, environment="production", cookie_secure=False)

    assert session_cookie_secure(development) is False
    assert session_cookie_secure(production) is True
    # 纯 IP + HTTP 的内部部署必须能显式关闭 Secure。
    assert session_cookie_secure(plain_http) is False
