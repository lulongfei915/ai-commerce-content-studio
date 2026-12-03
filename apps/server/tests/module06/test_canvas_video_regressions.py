import pytest
from fastapi import HTTPException

from app.modules.assets.models import PrivateFile
from app.modules.canvas.schemas import CanvasEdge, CanvasNode, CanvasView, LayoutView, NodePosition
from app.modules.canvas.service import check_positions
from app.modules.delivery.service import matches_spec
from app.modules.tasks.models import DeliveryPosition


def test_delivery_uses_archived_video_measurements():
    position = DeliveryPosition(purpose="video", ratio="16:9", resolution="720p", duration=5)
    assert matches_spec(position, PrivateFile(width=1280, height=720, duration_seconds=5.04))
    assert not matches_spec(position, PrivateFile(width=720, height=1280, duration_seconds=5))
    assert not matches_spec(position, PrivateFile(width=1280, height=720, duration_seconds=6))
    assert not matches_spec(position, PrivateFile(width=1280, height=720))


def test_failed_video_result_can_be_hidden_and_restored_without_removing_history():
    node = CanvasNode(
        id="result:out", kind="result", source_id="out", label="结果",
        media="video", status="save_failed", source_creation_id="owner",
    )
    point = NodePosition(id=node.id, x=0, y=0, hidden=True)
    layout = LayoutView(positions=[point])
    canvas = CanvasView(layout=layout, viewport=None, nodes=[node], edges=[], creations=[])
    check_positions(canvas, LayoutView())
    check_positions(canvas.model_copy(update={"layout": LayoutView()}), layout)
    canvas.edges.append(CanvasEdge(
        id="edge", source=node.id, target="creation:other", usage="product",
    ))
    with pytest.raises(HTTPException):
        check_positions(canvas, LayoutView())
