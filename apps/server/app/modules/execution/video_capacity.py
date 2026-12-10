from collections import Counter

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.creation.models import Creation, CreationOutput
from app.shared.config import Settings

from .models import Execution, ImageStep


class VideoCapacity:
    def __init__(self, db: Session, settings: Settings) -> None:
        self.provider_limit = settings.video_provider_slots or settings.image_provider_slots
        legacy_tenant_limit = (
            settings.image_tenant_slots if "image_tenant_slots" in settings.model_fields_set else 4
        )
        self.tenant_limit = settings.video_tenant_slots or legacy_tenant_limit
        self.active = 0
        self.batch_active = 0
        self.tenant_active: Counter[str] = Counter()
        self.tenant_batch_active: Counter[str] = Counter()
        query = (
            select(Execution.tenant_id, Creation.entry, func.count())
            .join(ImageStep, ImageStep.execution_id == Execution.id)
            .join(CreationOutput, CreationOutput.id == ImageStep.output_id)
            .join(Creation, Creation.id == Execution.creation_id)
            .where(
                Execution.snapshot["media"].as_string() == "video",
                CreationOutput.status == "generating",
            )
            .group_by(Execution.tenant_id, Creation.entry)
        )
        for tenant, entry, count in db.execute(query):
            self.occupy(tenant, is_batch=entry == "batch", count=count)

    def allows(self, tenant: str, *, is_batch: bool) -> bool:
        if self.active >= self.provider_limit or self.tenant_active[tenant] >= self.tenant_limit:
            return False
        if not is_batch:
            return True
        # Keep one slot available for interactive work when capacity is greater than one.
        return (
            self.batch_active < max(1, self.provider_limit - 1)
            and self.tenant_batch_active[tenant] < max(1, self.tenant_limit - 1)
        )

    def occupy(self, tenant: str, *, is_batch: bool, count: int = 1) -> None:
        self.active += count
        self.tenant_active[tenant] += count
        if is_batch:
            self.batch_active += count
            self.tenant_batch_active[tenant] += count
