"""Store prompt document provenance and confirmation receipts."""

import sqlalchemy as sa
from alembic import op

revision = "0026_batch_prompt_imports"
down_revision = "0025_quick_tools"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("creations", sa.Column("batch_sequence", sa.Integer(), nullable=True))
    op.add_column("creations", sa.Column("batch_import", sa.JSON(), nullable=True))
    op.create_index(
        "ix_creation_batch_sequence", "creations", ["task_id", "entry", "batch_sequence"],
    )
    op.create_table(
        "batch_prompt_imports",
        sa.Column("task_id", sa.String(36), sa.ForeignKey("tasks.id"), primary_key=True),
        sa.Column("media", sa.String(5), primary_key=True),
        sa.Column("key", sa.String(100), primary_key=True),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("drafts", sa.JSON(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("batch_prompt_imports")
    op.drop_index("ix_creation_batch_sequence", table_name="creations")
    op.drop_column("creations", "batch_import")
    op.drop_column("creations", "batch_sequence")
