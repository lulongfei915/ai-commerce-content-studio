"""Store private quick tool run state and billing reservations."""

import sqlalchemy as sa
from alembic import op

revision = "0025_quick_tools"
down_revision = "0024_canvas_node_edits"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "quick_tool_runs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("request_id", sa.String(36), nullable=False),
        sa.Column("tenant_id", sa.String(36), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("budget", sa.String(10), nullable=False),
        sa.Column("reserved_cents", sa.Integer(), nullable=False),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("next_poll", sa.DateTime()),
        sa.Column("provider_id", sa.String(128)),
        sa.Column("suggestion", sa.Text()),
        sa.Column("summary", sa.Text()),
        sa.Column("error", sa.String(80)),
        sa.Column("preview", sa.JSON(none_as_null=True)),
        sa.UniqueConstraint("tenant_id", "user_id", "request_id"),
    )
    op.create_index(
        "ix_quick_tool_runs_owner", "quick_tool_runs", ["tenant_id", "user_id", "status"]
    )


def downgrade() -> None:
    op.drop_index("ix_quick_tool_runs_owner", table_name="quick_tool_runs")
    op.drop_table("quick_tool_runs")
