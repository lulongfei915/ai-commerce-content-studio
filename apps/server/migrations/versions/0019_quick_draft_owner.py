"""Store owners for new personal quick drafts."""

import sqlalchemy as sa
from alembic import op

revision = "0019_quick_draft_owner"
down_revision = "0018_prompt_presets"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Historical quick drafts were shared and have no reliable owner.
    op.add_column("creations", sa.Column("owner_id", sa.String(36), nullable=True))
    op.create_index("ix_creation_owner", "creations", ["tenant_id", "task_id", "owner_id", "id"])


def downgrade() -> None:
    op.drop_index("ix_creation_owner", table_name="creations")
    op.drop_column("creations", "owner_id")
