import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, delete
from sqlalchemy.orm import sessionmaker

from app.modules.canvas.models import CanvasViewport
from app.modules.canvas.routes import put_viewport
from app.modules.canvas.schemas import ViewportEdit
from app.modules.identity.models import LoginSession, Membership, Tenant, User
from app.modules.identity.service import Identity
from app.modules.tasks.models import Task
from app.modules.tasks.service import get_task


@pytest.mark.skipif(not os.environ.get("STUDIO_M2_MYSQL"), reason="requires scratch MySQL")
def test_canvas_personal_viewports_can_save_concurrently() -> None:
    engine = create_engine(os.environ["STUDIO_M2_MYSQL"])
    assert engine.url.database and engine.url.database.startswith("studio_m2_")
    sessions = sessionmaker(engine, expire_on_commit=False)
    tenant_id, task_id = uuid4().hex, uuid4().hex
    tenant = Tenant(id=tenant_id, slug=f"canvas-{tenant_id}", name="Viewport test")
    people = [
        User(id=identifier, email=f"{identifier}@example.test", password_hash="unused")
        for identifier in (uuid4().hex, uuid4().hex)
    ]
    memberships = [
        Membership(tenant_id=tenant_id, user_id=user.id, role="viewer", download_allowed=False)
        for user in people
    ]
    operators = [
        Identity(LoginSession(), member, tenant, user)
        for user, member in zip(people, memberships, strict=True)
    ]
    with sessions.begin() as db:
        db.add_all([tenant, *people])
        db.flush()
        db.add_all(memberships)
        db.flush()
        db.add(Task(id=task_id, tenant_id=tenant_id, created_by=people[0].id, name="Viewport test"))

    def save(operator: Identity, expected: int, start: Barrier | None = None) -> tuple[int, int]:
        with sessions() as db:
            if start:
                start.wait(timeout=5)
            try:
                viewport = put_viewport(
                    task_id, ViewportEdit(expected_version=expected, x=25, y=50, zoom=0.75),
                    operator, db,
                )
                return 200, viewport.version
            except HTTPException as exc:
                assert exc.status_code == 409 and exc.detail["code"] == "version_conflict"
                return exc.status_code, exc.detail["version"]

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            # A second user can save while another request holds a shared task lock.
            with sessions.begin() as db:
                get_task(db, tenant_id, task_id, lock="shared")
                assert pool.submit(save, operators[0], 0).result(timeout=5) == (200, 1)
            for expected in (0, 1):
                start = Barrier(2)
                writes = [pool.submit(save, operators[1], expected, start) for _ in range(2)]
                assert sorted(write.result(timeout=5) for write in writes) == [
                    (200, expected + 1), (409, expected + 1),
                ]
        with sessions.begin() as db:
            task = get_task(db, tenant_id, task_id, lock=True)
            task.status = "archived"
        with sessions() as db, pytest.raises(HTTPException, match="task_archived"):
            put_viewport(
                task_id, ViewportEdit(expected_version=1, x=0, y=0, zoom=1), operators[0], db,
            )
    finally:
        with sessions.begin() as db:
            db.execute(delete(CanvasViewport).where(CanvasViewport.tenant_id == tenant_id))
            db.execute(delete(Task).where(Task.id == task_id))
            db.execute(delete(Membership).where(Membership.tenant_id == tenant_id))
            db.execute(delete(User).where(User.id.in_([user.id for user in people])))
            db.execute(delete(Tenant).where(Tenant.id == tenant_id))
        engine.dispose()
