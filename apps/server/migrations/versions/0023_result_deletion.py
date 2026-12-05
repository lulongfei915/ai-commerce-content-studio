"""Track reversible deletion of generation results."""

import sqlalchemy as sa
from alembic import op

revision = "0023_result_deletion"
down_revision = "0022_canvas_audio"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("creation_outputs", sa.Column("deleted_at", sa.DateTime()))


def downgrade() -> None:
    op.drop_column("creation_outputs", "deleted_at")
