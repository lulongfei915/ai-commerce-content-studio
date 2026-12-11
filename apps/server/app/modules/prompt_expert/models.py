from datetime import datetime
from typing import Any

from sqlalchemy import JSON, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.db import Base


class ExpertRun(Base):
    __tablename__ = "prompt_expert_runs"
    __table_args__ = (Index("ix_prompt_expert_budget", "tenant_id", "reserved_cents"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(36), ForeignKey("tenants.id"))
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"))
    task_id: Mapped[str] = mapped_column(String(36), ForeignKey("tasks.id"))
    product_id: Mapped[str] = mapped_column(String(36), ForeignKey("products.id"))
    media: Mapped[str] = mapped_column(String(5))
    fact_version: Mapped[int]
    count: Mapped[int]
    request: Mapped[dict[str, Any]] = mapped_column(JSON)
    bindings: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    result: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True))
    reserved_cents: Mapped[int]
    provider_id: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(default=datetime.utcnow)


class QuickExpertImport(Base):
    __tablename__ = "prompt_expert_quick_imports"

    run_id: Mapped[str] = mapped_column(ForeignKey("prompt_expert_runs.id"), primary_key=True)
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(64))
    draft_id: Mapped[str] = mapped_column(ForeignKey("creations.id"))
