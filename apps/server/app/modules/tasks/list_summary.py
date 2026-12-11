from datetime import timezone
from typing import get_args

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.assets.models import PrivateFile
from app.modules.creation.models import Creation, CreationOutput
from app.modules.creation.results import IMAGE_TYPES
from app.modules.delivery.models import Adoption
from app.modules.products.models import Product, ProductFact

from .models import DeliveryPosition, Task, TaskProduct
from .schemas import Purpose, TaskListItem, TaskListProduct, TaskListProgress
from .service import summary

IN_PROGRESS = ("queued", "generating", "saving")


def list_summaries(db: Session, tenant: str, tasks: list[Task]) -> list[TaskListItem]:
    if not tasks:
        return []

    items = {
        task.id: TaskListItem(
            **summary(task).model_dump(), created_at=task.created_at.replace(tzinfo=timezone.utc),
            products=[], contents=[], progress=TaskListProgress(),
        )
        for task in tasks
    }
    ids = list(items)
    products = (
        select(TaskProduct.task_id, Product.id, Product.name, Product.sku, ProductFact.photos)
        .join(Product, Product.id == TaskProduct.product_id)
        .outerjoin(
            ProductFact,
            (ProductFact.tenant_id == Product.tenant_id)
            & (ProductFact.product_id == Product.id)
            & (ProductFact.version == Product.fact_version),
        )
        .where(
            TaskProduct.tenant_id == tenant,
            TaskProduct.task_id.in_(ids),
            Product.tenant_id == tenant,
        )
        .order_by(TaskProduct.task_id, TaskProduct.sequence)
    )
    for task_id, product_id, name, sku, photos in db.execute(products):
        cover_file_id = str(photos[0]["file_id"]) if photos else None
        items[task_id].products.append(
            TaskListProduct(id=product_id, name=name, sku=sku, cover_file_id=cover_file_id)
        )

    positions = (
        select(
            DeliveryPosition.task_id,
            DeliveryPosition.purpose,
            func.count(),
        )
        .where(DeliveryPosition.tenant_id == tenant, DeliveryPosition.task_id.in_(ids))
        .group_by(DeliveryPosition.task_id, DeliveryPosition.purpose)
    )
    purposes: dict[str, set[str]] = {task_id: set() for task_id in ids}
    for task_id, purpose, count in db.execute(positions):
        purposes[task_id].add(purpose)
        items[task_id].progress.positions += count
    for task_id, item in items.items():
        item.contents = [purpose for purpose in get_args(Purpose) if purpose in purposes[task_id]]

    adopted = (
        select(DeliveryPosition.task_id, func.count())
        .join(Adoption, Adoption.position_id == DeliveryPosition.id)
        .join(CreationOutput, CreationOutput.id == Adoption.output_id)
        .join(PrivateFile, PrivateFile.id == CreationOutput.file_id)
        .where(
            DeliveryPosition.tenant_id == tenant,
            DeliveryPosition.task_id.in_(ids),
            CreationOutput.status == "approved",
            PrivateFile.tenant_id == tenant,
            PrivateFile.status == "ready",
            PrivateFile.version == CreationOutput.file_version,
            PrivateFile.object_key != "",
            PrivateFile.content_type.in_((*sorted(IMAGE_TYPES), "video/mp4")),
        )
        .group_by(DeliveryPosition.task_id)
    )
    for task_id, count in db.execute(adopted):
        items[task_id].progress.adopted = count

    outputs = (
        select(Creation.task_id, CreationOutput.status, func.count())
        .join(CreationOutput, CreationOutput.creation_id == Creation.id)
        .where(
            Creation.tenant_id == tenant,
            Creation.task_id.in_(ids),
            CreationOutput.deleted_at.is_(None),
            CreationOutput.status.in_((*IN_PROGRESS, "pending_review", "approved")),
        )
        .group_by(Creation.task_id, CreationOutput.status)
    )
    for task_id, status, count in db.execute(outputs):
        progress = items[task_id].progress
        if status in IN_PROGRESS:
            progress.in_progress += count
        elif status == "pending_review":
            progress.pending_review = count
        else:
            progress.approved = count

    return list(items.values())
