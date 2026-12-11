"""Keep deleted products available to their existing tasks."""

import sqlalchemy as sa
from alembic import op

revision = "0028_product_deletion"
down_revision = "0027_prompt_expert"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("products", sa.Column("deleted_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("products", "deleted_at")
