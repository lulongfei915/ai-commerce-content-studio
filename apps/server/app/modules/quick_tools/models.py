from datetime import datetime
from typing import Any

from sqlalchemy import JSON, ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.db import Base


class QuickToolRun(Base):
    __tablename__ = "quick_tool_runs"
    __table_args__ = (
        UniqueConstraint("tenant_id", "user_id", "request_id"),
        Index("ix_quick_tool_runs_owner", "tenant_id", "user_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    request_id: Mapped[str] = mapped_column(String(36))
    tenant_id: Mapped[str] = mapped_column(ForeignKey("tenants.id"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    kind: Mapped[str] = mapped_column(String(20))
    budget: Mapped[str] = mapped_column(String(10))
    reserved_cents: Mapped[int]
    fingerprint: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime]
    next_poll: Mapped[datetime | None]
    provider_id: Mapped[str | None] = mapped_column(String(128))
    suggestion: Mapped[str | None] = mapped_column(Text)
    summary: Mapped[str | None] = mapped_column(Text)
    error: Mapped[str | None] = mapped_column(String(80))
    preview: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True))
