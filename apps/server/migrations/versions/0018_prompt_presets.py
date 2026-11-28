"""Store personal prompt presets and recent usage."""

import sqlalchemy as sa
from alembic import op

revision = "0018_prompt_presets"
down_revision = "0017_video_storyboard"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "prompt_presets",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("title", sa.String(80), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id", "user_id"], ["memberships.tenant_id", "memberships.user_id"]
        ),
    )
    op.create_index(
        "ix_prompt_presets_owner", "prompt_presets", ["tenant_id", "user_id", "updated_at"]
    )
    op.create_table(
        "prompt_preset_histories",
        sa.Column("tenant_id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), primary_key=True),
        sa.Column("entries", sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id", "user_id"], ["memberships.tenant_id", "memberships.user_id"]
        ),
    )


def downgrade() -> None:
    op.drop_table("prompt_preset_histories")
    op.drop_index("ix_prompt_presets_owner", table_name="prompt_presets")
    op.drop_table("prompt_presets")
