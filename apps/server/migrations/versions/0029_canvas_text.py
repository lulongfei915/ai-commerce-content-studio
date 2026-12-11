"""Persist questions and answers for canvas text nodes."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.mysql import LONGTEXT

revision = "0029_canvas_text"
down_revision = "0028_product_deletion"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "canvas_text_nodes",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), nullable=False),
        sa.Column("task_id", sa.String(36), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text().with_variant(LONGTEXT(), "mysql"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id", "task_id"], ["tasks.tenant_id", "tasks.id"]),
    )
    op.create_index("ix_canvas_text_nodes_task_id", "canvas_text_nodes", ["task_id"])


def downgrade() -> None:
    op.drop_table("canvas_text_nodes")
