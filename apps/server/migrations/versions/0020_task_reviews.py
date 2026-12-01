"""Save immutable task review selections and stage old studio candidates."""

import sqlalchemy as sa
from alembic import op

revision = "0020_task_reviews"
down_revision = "0019_quick_draft_owner"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "task_reviews",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), nullable=False),
        sa.Column("task_id", sa.String(36), nullable=False),
        sa.Column("round", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("selections", sa.JSON(), nullable=False),
        sa.Column("submitted_by", sa.String(36), nullable=False),
        sa.Column("submitted_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id", "task_id"], ["tasks.tenant_id", "tasks.id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "submitted_by"], ["memberships.tenant_id", "memberships.user_id"]
        ),
        sa.UniqueConstraint("tenant_id", "task_id", "round", name="uq_task_review_round"),
    )
    op.execute(sa.text(
        "UPDATE creation_outputs SET status = 'candidate' WHERE status = 'pending_review' "
        "AND creation_id IN (SELECT c.id FROM creations c JOIN tenants t ON t.id = c.tenant_id "
        "WHERE t.slug = 'studio')"
    ))


def downgrade() -> None:
    op.execute(sa.text(
        "UPDATE creation_outputs SET status = 'pending_review' WHERE status = 'candidate'"
    ))
    op.drop_table("task_reviews")
