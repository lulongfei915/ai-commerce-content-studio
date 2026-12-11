"""Store prompt expert results, budget reservations and quick import receipts."""

import sqlalchemy as sa
from alembic import op

revision = "0027_prompt_expert"
down_revision = "0026_batch_prompt_imports"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "prompt_expert_runs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("task_id", sa.String(36), sa.ForeignKey("tasks.id"), nullable=False),
        sa.Column("product_id", sa.String(36), sa.ForeignKey("products.id"), nullable=False),
        sa.Column("media", sa.String(5), nullable=False),
        sa.Column("fact_version", sa.Integer(), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.Column("request", sa.JSON(), nullable=False),
        sa.Column("bindings", sa.JSON(), nullable=False),
        sa.Column("result", sa.JSON(), nullable=True),
        sa.Column("reserved_cents", sa.Integer(), nullable=False),
        sa.Column("provider_id", sa.String(200), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index(
        "ix_prompt_expert_budget", "prompt_expert_runs", ["tenant_id", "reserved_cents"]
    )
    op.create_table(
        "prompt_expert_quick_imports",
        sa.Column(
            "run_id", sa.String(36), sa.ForeignKey("prompt_expert_runs.id"), primary_key=True
        ),
        sa.Column("key", sa.String(64), primary_key=True),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("draft_id", sa.String(36), sa.ForeignKey("creations.id"), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("prompt_expert_quick_imports")
    op.drop_table("prompt_expert_runs")
