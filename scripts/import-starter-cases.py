"""Import the Studio-owned sample images into the selected company's case library."""

import argparse
from pathlib import Path

from app.adapters.object_storage import get_object_storage
from app.modules.assets.schemas import UploadRequest
from app.modules.assets.service import (
    complete_upload,
    reserve_file,
    store_upload,
    upload_target,
)
from app.modules.cases.models import Case
from app.modules.identity.domain import Role
from app.modules.identity.models import Membership, Tenant, User
from app.shared.config import get_settings
from app.shared.db import SessionLocal
from sqlalchemy import select

ASSETS = Path(__file__).resolve().parents[1] / "docs" / "案例素材"
SAMPLES = (
    ("floating-sneaker", "留白之间，自在生长", "apparel", "悬浮构图 · 自然侧光"),
    ("everyday-jacket", "把日常，穿成风格", "apparel", "人物中景 · 克制色调"),
    ("botanical-light", "一束光里的自然感", "beauty", "植物投影 · 暖色侧光"),
    ("soft-color-blocks", "色彩，恰到好处", "beauty", "色块构成 · 柔和配色"),
    (
        "whole-to-detail",
        "从全貌，到每处细节",
        "apparel",
        "全貌定场 · 细节过渡 · 图片分镜",
    ),
    ("warm-vintage", "复古暖调 · 商品质感", "apparel", "斜向构图 · 织物暖调"),
)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tenant", required=True, help="Target company slug")
    args = parser.parse_args()
    settings = get_settings()
    storage = get_object_storage()
    with SessionLocal() as db:
        company = db.scalar(select(Tenant).where(Tenant.slug == args.tenant))
        if company is None:
            parser.error("Target company does not exist.")
        owner = db.scalar(
            select(User.id)
            .join(Membership, Membership.user_id == User.id)
            .where(
                Membership.tenant_id == company.id,
                Membership.role == Role.ADMIN.value,
                Membership.active.is_(True),
                User.active.is_(True),
            )
            .order_by(User.id)
            .limit(1)
        )
        if owner is None:
            parser.error("Target company needs an active administrator.")
        for slug, name, category, description in SAMPLES:
            source = f"{description} · Seedream 文生图"
            present = db.scalar(
                select(Case.id)
                .where(
                    Case.tenant_id == company.id,
                    Case.name == name,
                    Case.source == source,
                )
                .limit(1)
            )
            if present:
                print(f"已登记　{name}")
                continue
            path = ASSETS / f"{slug}.jpg"
            upload = reserve_file(
                db,
                company.id,
                owner,
                UploadRequest(
                    filename=path.name,
                    content_type="image/jpeg",
                    size_bytes=path.stat().st_size,
                ),
                settings,
            )
            target = upload_target(db, company.id, owner, upload.id)
            store_upload(db, target, path, storage)
            file = complete_upload(db, company.id, owner, upload.id)
            db.add(
                Case(
                    tenant_id=company.id,
                    name=name,
                    category=category,
                    source=source,
                    file_id=file.id,
                    file_version=file.version,
                    media="image",
                    usage_scope="公司内部 AI 创作参考",
                    usage_purposes=["video"]
                    if slug == "whole-to-detail"
                    else ["main", "detail", "video"],
                )
            )
            db.commit()
            print(f"已导入　{name}")


if __name__ == "__main__":
    main()
