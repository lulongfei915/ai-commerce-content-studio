from typing import Annotated, Literal

from fastapi import APIRouter, Query
from sqlalchemy import or_, select

from app.modules.identity.domain import Permission
from app.modules.identity.security import (
    ActiveIdentity,
    Database,
    WriteIdentity,
    require_permission,
)
from app.modules.products.models import Product
from app.modules.products.schemas import ResourceId

from .lifecycle import change_lifecycle, lifecycle_availability
from .list_summary import list_summaries
from .models import Task, TaskProduct
from .schemas import (
    TaskCreate,
    TaskLifecycleChange,
    TaskList,
    TaskNameSuggestion,
    TaskProductAdd,
    TaskResponse,
    TaskScope,
    TaskUpdate,
)
from .service import add_products, create_task, get_task, rename_task, suggest_task_name, task_view

router = APIRouter(prefix="/tasks", tags=["任务"])


@router.get("", operation_id="listTasks")
def list_tasks(
    identity: ActiveIdentity,
    db: Database,
    q: Annotated[str, Query(max_length=100)] = "",
    cursor: Annotated[str | None, Query(max_length=36)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    scope: Literal["active", "archived"] = "active",
    ids: Annotated[list[ResourceId] | None, Query(max_length=6)] = None,
) -> TaskList:
    require_permission(identity, Permission.VIEW)
    tenant = identity.tenant.id
    query = select(Task).where(Task.tenant_id == tenant, Task.status != "deleted")
    query = query.where(
        Task.status == "archived" if scope == "archived" else Task.status != "archived"
    )
    if ids is not None:
        query = query.where(Task.id.in_(ids))
    if q.strip():
        term = q.strip()
        products = (
            select(TaskProduct.task_id)
            .join(Product, TaskProduct.product_id == Product.id)
            .where(
                TaskProduct.tenant_id == tenant,
                Product.tenant_id == tenant,
                or_(
                    Product.name.contains(term, autoescape=True),
                    Product.sku.icontains(term, autoescape=True),
                ),
            )
        )
        query = query.where(or_(Task.name.contains(term, autoescape=True), Task.id.in_(products)))
    if cursor:
        query = query.where(Task.id > cursor)
    page = list(db.scalars(query.order_by(Task.id).limit(limit + 1)))
    tasks = page[:limit]
    items = list_summaries(db, tenant, tasks)
    availability = lifecycle_availability(db, identity, tasks)
    for item in items:
        item.lifecycle_action, item.lifecycle_reason = availability[item.id]
    return TaskList(items=items, next_cursor=tasks[-1].id if len(page) > limit else None)


@router.post("", status_code=201, operation_id="createTask")
def create(data: TaskCreate, identity: WriteIdentity, db: Database) -> TaskResponse:
    require_permission(identity, Permission.CREATE)
    return create_task(db, identity.tenant.id, identity.user.id, data)


@router.post("/name-suggestion", operation_id="suggestTaskName")
def suggest_name(data: TaskScope, identity: WriteIdentity, db: Database) -> TaskNameSuggestion:
    require_permission(identity, Permission.CREATE)
    return TaskNameSuggestion(name=suggest_task_name(db, identity.tenant.id, data))


@router.get("/{task_id}", operation_id="getTask")
def get(task_id: str, identity: ActiveIdentity, db: Database) -> TaskResponse:
    require_permission(identity, Permission.VIEW)
    return task_view(db, get_task(db, identity.tenant.id, task_id))


@router.patch("/{task_id}", operation_id="updateTask")
def update(task_id: str, data: TaskUpdate, identity: WriteIdentity, db: Database) -> TaskResponse:
    require_permission(identity, Permission.CREATE)
    return rename_task(db, get_task(db, identity.tenant.id, task_id, lock=True), data)


@router.post("/{task_id}/lifecycle", status_code=204, operation_id="changeTaskLifecycle")
def change(task_id: str, data: TaskLifecycleChange, identity: WriteIdentity, db: Database) -> None:
    change_lifecycle(db, identity, task_id, data)


@router.post("/{task_id}/products", operation_id="addTaskProducts")
def add(task_id: str, data: TaskProductAdd, identity: WriteIdentity, db: Database) -> TaskResponse:
    require_permission(identity, Permission.CREATE)
    return add_products(
        db,
        get_task(db, identity.tenant.id, task_id, lock=True),
        data.expected_version,
        data.product_ids,
    )
