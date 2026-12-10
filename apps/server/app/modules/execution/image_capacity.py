from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.creation.models import CreationOutput
from app.shared.config import Settings

from .models import Execution, ImageStep


class ImageCapacity:
    def __init__(self, db: Session, settings: Settings) -> None:
        self.provider_limit = settings.image_provider_slots
        self.tenant_limit = settings.image_tenant_slots
        query = (
            select(Execution.tenant_id, func.count())
            .join(ImageStep, ImageStep.execution_id == Execution.id)
            .join(CreationOutput, CreationOutput.id == ImageStep.output_id)
            .where(
                CreationOutput.status.in_(("generating", "unknown")),
                func.coalesce(Execution.snapshot["media"].as_string(), "image") != "video",
            )
            .group_by(Execution.tenant_id)
        )
        self.tenant_active = {tenant: count for tenant, count in db.execute(query)}
        self.active = sum(self.tenant_active.values())

    def allows(self, tenant: str) -> bool:
        return (
            self.active < self.provider_limit
            and self.tenant_active.get(tenant, 0) < self.tenant_limit
        )

    def occupy(self, tenant: str) -> None:
        self.active += 1
        self.tenant_active[tenant] = self.tenant_active.get(tenant, 0) + 1
