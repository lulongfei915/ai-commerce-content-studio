import argparse
import re
from getpass import getpass

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.identity.domain import STUDIO_ROLES, STUDIO_SLUG, Role
from app.modules.identity.models import Membership, Tenant, User
from app.modules.identity.schemas import Credentials
from app.modules.identity.service import hash_password
from app.shared.db import SessionLocal

MIN_PASSWORD_LENGTH = 6


def create_account(db: Session, credentials: Credentials, role: str) -> None:
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,63}", credentials.account):
        raise ValueError("账号须为 3 至 64 个字符，使用字母、数字、点、下划线或连字符")
    if role not in STUDIO_ROLES:
        raise ValueError("请选择运营主管或普通运营")
    account_role = STUDIO_ROLES[role]
    password = credentials.password.get_secret_value()
    if len(password) < MIN_PASSWORD_LENGTH:
        raise ValueError(f"密码至少需要 {MIN_PASSWORD_LENGTH} 个字符")
    if db.scalar(select(User.id).where(User.email == credentials.account)):
        raise ValueError("该账号已存在")
    tenant = db.scalar(select(Tenant).where(Tenant.slug == STUDIO_SLUG))
    if tenant is None:
        tenant = Tenant(slug=STUDIO_SLUG, name="造物 Studio")
        db.add(tenant)
    user = User(email=credentials.account, password_hash=hash_password(password))
    db.add(user)
    db.flush()
    db.add(Membership(
        tenant_id=tenant.id,
        user_id=user.id,
        role=account_role,
        download_allowed=account_role == Role.ADMIN,
    ))
    db.commit()


def main() -> int:
    parser = argparse.ArgumentParser(description="创建造物 Studio 账号")
    parser.add_argument("--account", required=True, help="登录账号，例如 studio-admin")
    parser.add_argument(
        "--role", choices=STUDIO_ROLES, required=True,
        help="supervisor 为运营主管，operator 为普通运营",
    )
    args = parser.parse_args()
    password = getpass("密码：")
    if getpass("确认密码：") != password:
        parser.error("两次输入的密码不一致")
    try:
        credentials = Credentials(account=args.account, password=password)
    except ValidationError:
        parser.error(f"账号无效，或密码长度不在 {MIN_PASSWORD_LENGTH} 至 256 个字符之间")
    try:
        with SessionLocal() as db:
            create_account(db, credentials, args.role)
    except ValueError as exc:
        parser.error(str(exc))
    except IntegrityError:
        parser.error("账号刚被创建，请检查账号或重试")
    label = "运营主管" if args.role == "supervisor" else "普通运营"
    print(f"{label}账号 {credentials.account} 已创建。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
