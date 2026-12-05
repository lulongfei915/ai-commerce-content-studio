from fastapi import APIRouter, HTTPException, Query, Request, Response
from sqlalchemy import select

from app.entrypoints.generation_queue import notify_scheduler
from app.modules.assets.models import PrivateFile
from app.modules.assets.routes import Storage, stream_private_file
from app.modules.identity.domain import Permission
from app.modules.identity.security import (
    ActiveIdentity,
    Database,
    WriteIdentity,
    require_permission,
)
from app.modules.tasks.models import TaskProduct
from app.modules.tasks.service import get_task
from app.shared.config import get_settings
from app.shared.entitlements import require_paid_calls
from app.shared.studio_errors import check_version

from .audio import (
    ACTIVE,
    MODEL_V1,
    AudioNodeCreate,
    AudioNodeEdit,
    AudioNodeView,
    AudioParameters,
    AudioRunView,
    AudioSubmit,
    audio_api_key,
    node_view,
    run_view,
)
from .models import CanvasAudioNode, CanvasAudioRun

router = APIRouter(prefix="/audio")


def get_node(
    db: Database, tenant: str, task_id: str, node_id: str, *, lock: bool = False,
) -> CanvasAudioNode:
    query = select(CanvasAudioNode).where(
        CanvasAudioNode.id == node_id, CanvasAudioNode.task_id == task_id,
        CanvasAudioNode.tenant_id == tenant,
    )
    node = db.scalar(query.with_for_update() if lock else query)
    if node is None:
        raise HTTPException(404, "audio_node_not_found")
    return node


def active_run(db: Database, node: CanvasAudioNode) -> bool:
    return db.scalar(select(CanvasAudioRun.id).where(
        CanvasAudioRun.node_id == node.id, CanvasAudioRun.status.in_(ACTIVE),
    ).limit(1)) is not None


@router.post("", status_code=201)
def create_audio(
    task_id: str, data: AudioNodeCreate, identity: WriteIdentity, db: Database,
) -> AudioNodeView:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    get_task(db, tenant, task_id, lock=True)
    if not db.scalar(select(TaskProduct.id).where(
        TaskProduct.tenant_id == tenant, TaskProduct.task_id == task_id,
        TaskProduct.product_id == data.product_id,
    )):
        raise HTTPException(422, "product_not_in_task")
    node = CanvasAudioNode(
        tenant_id=tenant, task_id=task_id, product_id=data.product_id,
        parameters=AudioParameters().model_dump(),
    )
    db.add(node)
    db.commit()
    return node_view(node, [])


@router.put("/{node_id}")
def edit_audio(
    task_id: str, node_id: str, data: AudioNodeEdit, identity: WriteIdentity, db: Database,
) -> AudioNodeView:
    require_permission(identity, Permission.CREATE)
    get_task(db, identity.tenant.id, task_id, lock=True)
    node = get_node(db, identity.tenant.id, task_id, node_id, lock=True)
    check_version(node.version, data.expected_version)
    node.prompt, node.parameters = data.prompt, data.parameters.model_dump()
    node.version += 1
    db.commit()
    runs = db.scalars(select(CanvasAudioRun).where(CanvasAudioRun.node_id == node.id)
                      .order_by(CanvasAudioRun.created_at.desc(), CanvasAudioRun.id.desc()))
    return node_view(node, [run_view(run) for run in runs])


@router.delete("/{node_id}", status_code=204)
def delete_audio(
    task_id: str, node_id: str, identity: WriteIdentity, db: Database,
    expected_version: int = Query(ge=1),
) -> None:
    require_permission(identity, Permission.CREATE)
    get_task(db, identity.tenant.id, task_id, lock=True)
    node = get_node(db, identity.tenant.id, task_id, node_id, lock=True)
    check_version(node.version, expected_version)
    if db.scalar(select(CanvasAudioRun.id).where(CanvasAudioRun.node_id == node.id).limit(1)):
        raise HTTPException(409, "canvas_creation_has_executions")
    db.delete(node)
    db.commit()


@router.post("/{node_id}/runs", status_code=202)
def submit_audio(
    task_id: str, node_id: str, data: AudioSubmit, identity: WriteIdentity, db: Database,
) -> AudioRunView:
    require_permission(identity, Permission.CREATE)
    get_task(db, identity.tenant.id, task_id, lock=True)
    node = get_node(db, identity.tenant.id, task_id, node_id, lock=True)
    previous = db.scalar(select(CanvasAudioRun).where(
        CanvasAudioRun.node_id == node.id, CanvasAudioRun.request_key == data.idempotency_key,
    ))
    if previous:
        previous_parameters = AudioParameters.model_validate(previous.snapshot["parameters"])
        if (previous.user_id != identity.user.id or previous.snapshot["prompt"] != data.prompt
                or previous.snapshot["model"] != data.parameters.model
                or previous_parameters != data.parameters):
            raise HTTPException(409, "idempotency_conflict")
        return run_view(previous)
    if not data.prompt:
        raise HTTPException(422, "audio_prompt_required")
    if data.parameters.model == MODEL_V1 and len(data.prompt) > 3000:
        raise HTTPException(422, "audio_prompt_too_long")
    check_version(node.version, data.expected_version)
    if active_run(db, node):
        raise HTTPException(409, "audio_run_active")
    settings = get_settings()
    require_paid_calls(settings)
    if not audio_api_key(settings, data.parameters.model):
        raise HTTPException(503, "audio_provider_not_configured")
    node.prompt, node.parameters = data.prompt, data.parameters.model_dump()
    node.version += 1
    run = CanvasAudioRun(
        node_id=node.id, user_id=identity.user.id, request_key=data.idempotency_key,
        snapshot={
            "model": data.parameters.model, "prompt": node.prompt, "parameters": node.parameters,
        },
        status="queued",
    )
    db.add(run)
    db.commit()
    notify_scheduler(settings.redis_url)
    return run_view(run)


def get_run(
    db: Database, node: CanvasAudioNode, run_id: str, *, lock: bool = False,
) -> CanvasAudioRun:
    query = select(CanvasAudioRun).where(
        CanvasAudioRun.id == run_id, CanvasAudioRun.node_id == node.id,
    )
    run = db.scalar(query.with_for_update() if lock else query)
    if run is None:
        raise HTTPException(404, "audio_run_not_found")
    return run


@router.post("/{node_id}/runs/{run_id}/{action}")
def change_audio_run(
    task_id: str, node_id: str, run_id: str, action: str, identity: WriteIdentity, db: Database,
) -> AudioRunView:
    require_permission(identity, Permission.CREATE)
    get_task(db, identity.tenant.id, task_id, lock=True)
    node = get_node(db, identity.tenant.id, task_id, node_id, lock=True)
    run = get_run(db, node, run_id, lock=True)
    if run.user_id != identity.user.id:
        require_permission(identity, Permission.MANAGE)
    if action == "cancel" and run.status == "queued":
        run.status = "cancelled"
    elif (
        action == "retry" and run.status == "save_failed" and run.result_url
        and not active_run(db, node)
    ):
        run.status, run.error, run.lease = "saving", None, None
    else:
        raise HTTPException(409, "audio_action_unavailable")
    db.commit()
    if run.status == "saving":
        notify_scheduler(get_settings().redis_url)
    return run_view(run)


@router.get("/{node_id}/runs/{run_id}/content", response_class=Response)
def audio_content(
    task_id: str, node_id: str, run_id: str, request: Request, identity: ActiveIdentity,
    db: Database, storage: Storage, download: bool = False,
) -> Response:
    require_permission(identity, Permission.VIEW)
    get_task(db, identity.tenant.id, task_id)
    node = get_node(db, identity.tenant.id, task_id, node_id)
    run = get_run(db, node, run_id)
    file = db.get(PrivateFile, run.file_id) if run.status == "saved" and run.file_id else None
    if not file or file.tenant_id != identity.tenant.id or file.status != "ready":
        raise HTTPException(404, "audio_result_unavailable")
    return stream_private_file(file, request, identity, db, storage, inline=not download)
