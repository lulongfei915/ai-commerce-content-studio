"""Persist image copies and custom names on the shared canvas."""

import sqlalchemy as sa
from alembic import op

revision = "0024_canvas_node_edits"
down_revision = "0023_result_deletion"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("canvas_layouts", sa.Column("node_edits", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("canvas_layouts", "node_edits")
