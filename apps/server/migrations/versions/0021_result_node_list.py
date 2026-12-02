"""Store task result labels and visibility in the canvas node list."""

import sqlalchemy as sa
from alembic import op

revision = "0021_result_node_list"
down_revision = "0020_task_reviews"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("creation_outputs", sa.Column("display_name", sa.String(120), nullable=True))
    op.add_column("creation_outputs", sa.Column(
        "node_list_hidden", sa.Boolean(), nullable=False, server_default=sa.false(),
    ))


def downgrade() -> None:
    op.drop_column("creation_outputs", "node_list_hidden")
    op.drop_column("creation_outputs", "display_name")
