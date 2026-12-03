"""Track generation updates and add canvas audio nodes."""

import sqlalchemy as sa
from alembic import op

revision = "0022_canvas_audio"
down_revision = "0021_result_node_list"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("image_steps", sa.Column("updated_at", sa.DateTime()))
    op.add_column("image_steps", sa.Column("provider_status", sa.String(24)))
    op.create_table(
        "canvas_audio_nodes",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), nullable=False),
        sa.Column("task_id", sa.String(36), nullable=False),
        sa.Column("product_id", sa.String(36), sa.ForeignKey("products.id"), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("parameters", sa.JSON(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id", "task_id"], ["tasks.tenant_id", "tasks.id"]),
    )
    op.create_index("ix_canvas_audio_nodes_task_id", "canvas_audio_nodes", ["task_id"])
    op.create_table(
        "canvas_audio_runs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("node_id", sa.String(36), sa.ForeignKey("canvas_audio_nodes.id"), nullable=False),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("request_key", sa.String(100), nullable=False),
        sa.Column("snapshot", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("lease", sa.DateTime()),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("result_url", sa.Text()),
        sa.Column("error", sa.String(80)),
        sa.Column("file_id", sa.String(36), sa.ForeignKey("private_files.id")),
        sa.UniqueConstraint("node_id", "request_key"),
    )
    op.create_index("ix_canvas_audio_runs_node_id", "canvas_audio_runs", ["node_id"])
    op.create_index("ix_canvas_audio_runs_status", "canvas_audio_runs", ["status"])


def downgrade() -> None:
    op.drop_table("canvas_audio_runs")
    op.drop_table("canvas_audio_nodes")
    op.drop_column("image_steps", "provider_status")
    op.drop_column("image_steps", "updated_at")
