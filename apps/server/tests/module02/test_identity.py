import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from .conftest import ORIGIN, PASSWORD, login


def test_account_login_scopes_session_to_its_only_active_workspace(
    client: TestClient, db: Session
) -> None:
    headers = {"Origin": ORIGIN, "X-Studio-Login": "1"}
    request = {"account": " Alice@Example.Test ", "password": PASSWORD}
    response = client.post("/api/v1/sessions", json=request, headers=headers)
    assert response.status_code == 201
    assert response.json()["tenant"]["slug"] == "alpha"
    db.execute(text(
        "INSERT INTO memberships (tenant_id, user_id, role, download_allowed, active, version) "
        "VALUES ('beta', 'alice', 'viewer', 0, 1, 1)"
    ))
    db.commit()
    assert client.post("/api/v1/sessions", json=request, headers=headers).status_code == 401


def test_account_with_six_character_password_can_sign_in(client: TestClient, db: Session) -> None:
    from app.entrypoints.create_account import create_account
    from app.modules.identity.schemas import Credentials

    password = "s3Vq8z"
    create_account(db, Credentials(account="My_Studio", password=password), "supervisor")
    headers = {"Origin": ORIGIN, "X-Studio-Login": "1"}
    request = {"account": "my_studio", "password": password}
    response = client.post("/api/v1/sessions", json=request, headers=headers)
    assert response.status_code == 201
    assert response.json()["role"] == "admin"
    assert response.json()["tenant"]["slug"] == "studio"
    request["password"] = "incorrect-password"
    assert client.post("/api/v1/sessions", json=request, headers=headers).status_code == 401


def test_account_creation_rejects_five_character_password(db: Session) -> None:
    from app.entrypoints.create_account import create_account
    from app.modules.identity.schemas import Credentials

    with pytest.raises(ValueError, match="密码至少需要 6 个字符"):
        create_account(db, Credentials(account="my_studio", password="s3Vq8"), "operator")


def test_operator_can_download_in_shared_studio_without_review_or_manage_permission(
    client: TestClient, db: Session
) -> None:
    from app.entrypoints.create_account import create_account
    from app.modules.identity.schemas import Credentials

    create_account(db, Credentials(account="team_lead", password=PASSWORD), "supervisor")
    create_account(db, Credentials(account="team_member", password=PASSWORD), "operator")
    headers = {"Origin": ORIGIN, "X-Studio-Login": "1"}
    lead, member = (
        client.post(
            "/api/v1/sessions", json={"account": account, "password": PASSWORD}, headers=headers
        ).json()
        for account in ("team_lead", "team_member")
    )
    assert lead["tenant"] == member["tenant"]
    assert lead["role"] == "admin" and {"create", "review"} <= set(lead["permissions"])
    assert member["role"] == "designer" and set(member["permissions"]) == {
        "create", "view", "download",
    }
    assert client.get("/api/v1/reviews").status_code == 403
    assert client.post(
        "/api/v1/assets/any/review", json={"version": 1, "decision": "approved"},
        headers={"X-CSRF-Token": member["csrf_token"]},
    ).status_code == 403
    assert client.get("/api/v1/company/members").status_code == 403
    client.post(
        "/api/v1/sessions", json={"account": "team_lead", "password": PASSWORD}, headers=headers,
    )
    members = client.get("/api/v1/company/members").json()
    assert next(row for row in members if row["id"] == member["user_id"])["download_allowed"]


def test_session_is_scoped_to_active_membership(client: TestClient, db: Session) -> None:
    assert client.get("/api/v1/me").status_code == 401
    token = login(client)
    response = client.get("/api/v1/me")
    assert response.json()["tenant"]["slug"] == "alpha"
    assert response.json()["role"] == "admin"
    assert response.headers["Cache-Control"] == "no-store"
    assert response.json()["csrf_token"] == token
    db.execute(text("UPDATE memberships SET active = 0 WHERE user_id = 'alice'"))
    db.commit()
    assert client.get("/api/v1/me").status_code == 401


def test_login_and_logout_check_csrf_and_logout_revokes_cookie(client: TestClient) -> None:
    assert (
        client.post(
            "/api/v1/sessions",
            json={
                "tenant_slug": "alpha",
                "email": "alice@example.test",
                "password": PASSWORD,
            },
            headers={"Origin": "https://other.example", "X-Studio-Login": "1"},
        ).status_code
        == 403
    )
    token = login(client)
    cookie = client.cookies.get("studio_session")
    assert cookie
    assert client.delete("/api/v1/sessions/current").status_code == 403
    assert (
        client.delete(
            "/api/v1/sessions/current",
            headers={
                "X-CSRF-Token": token,
                "Origin": "https://other.example",
            },
        ).status_code
        == 403
    )
    assert (
        client.delete("/api/v1/sessions/current", headers={"X-CSRF-Token": token}).status_code
        == 204
    )
    client.cookies.set("studio_session", cookie)
    assert client.get("/api/v1/me").status_code == 401


@pytest.mark.parametrize(
    ("user", "role", "expected"),
    [
        ("alice", "admin", {"manage", "create", "review", "adopt", "download", "view"}),
        ("dina", "designer", {"create", "adopt", "download", "view"}),
        ("rene", "reviewer", {"review", "download", "view"}),
        ("vern", "viewer", {"view"}),
        ("denied", "designer", {"create", "adopt", "view"}),
    ],
)
def test_role_grants_and_download_flag(
    client: TestClient,
    user: str,
    role: str,
    expected: set[str],
) -> None:
    login(client, user)
    response = client.get("/api/v1/me").json()
    assert response["role"] == role
    assert set(response["permissions"]) == expected


def test_correct_password_for_wrong_tenant_has_generic_denial(client: TestClient) -> None:
    response = client.post(
        "/api/v1/sessions",
        json={
            "tenant_slug": "beta",
            "email": "alice@example.test",
            "password": PASSWORD,
        },
        headers={"Origin": ORIGIN, "X-Studio-Login": "1"},
    )
    assert response.status_code == 401
    assert response.json() == {"detail": "invalid_credentials"}


def test_expired_session_and_malformed_login_are_safe(client: TestClient, db: Session) -> None:
    login(client)
    db.execute(text("UPDATE login_sessions SET expires_at = '2000-01-01 00:00:00'"))
    db.commit()
    assert client.get("/api/v1/me").status_code == 401
    private_value = "private-validation-value" * 20
    invalid = client.post(
        "/api/v1/sessions",
        json={
            "tenant_slug": "alpha",
            "email": "alice@example.test",
            "password": private_value,
        },
        headers={"X-Studio-Login": "1"},
    )
    assert invalid.status_code == 422
    assert private_value not in invalid.text


def test_configured_admin_requires_fresh_otp(client: TestClient, db: Session) -> None:
    import pyotp
    from cryptography.fernet import Fernet
    from pydantic import SecretStr

    from app.main import app
    from app.shared.config import get_settings

    encryption_key = Fernet.generate_key()
    secret = pyotp.random_base32()
    encrypted = Fernet(encryption_key).encrypt(secret.encode()).decode()
    db.execute(
        text("UPDATE memberships SET totp_secret_encrypted = :secret WHERE role = 'admin'"),
        {"secret": encrypted},
    )
    db.commit()
    settings = get_settings().model_copy(
        update={"auth_totp_key": SecretStr(encryption_key.decode())}
    )
    app.dependency_overrides[get_settings] = lambda: settings
    request = {"tenant_slug": "alpha", "email": "alice@example.test", "password": PASSWORD}
    headers = {"Origin": ORIGIN, "X-Studio-Login": "1"}
    assert client.post("/api/v1/sessions", json=request, headers=headers).status_code == 401
    assert client.post(
        "/api/v1/sessions", json={"account": request["email"], "password": PASSWORD},
        headers=headers,
    ).status_code == 401
    request["otp"] = pyotp.TOTP(secret).now()
    assert client.post("/api/v1/sessions", json=request, headers=headers).status_code == 201
    assert client.post("/api/v1/sessions", json=request, headers=headers).status_code == 401
