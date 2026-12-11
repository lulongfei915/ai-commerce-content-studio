import sys
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from sqlalchemy import engine_from_config, pool

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.modules.assets import models as assets_models  # noqa: E402, F401
from app.modules.canvas import models as canvas_models  # noqa: E402, F401
from app.modules.cases import models as cases_models  # noqa: E402, F401
from app.modules.commerce import models as commerce_models  # noqa: E402, F401
from app.modules.creation import batch_domain as batch_models  # noqa: E402, F401
from app.modules.creation import models as creation_models  # noqa: E402, F401
from app.modules.delivery import models as delivery_models  # noqa: E402, F401
from app.modules.execution import models as execution_models  # noqa: E402, F401
from app.modules.identity import models as identity_models  # noqa: E402, F401
from app.modules.products import models as product_models  # noqa: E402, F401
from app.modules.prompt_assist import models as preset_models  # noqa: E402, F401
from app.modules.prompt_expert import models as expert_models  # noqa: E402, F401
from app.modules.quick_tools import models as quick_tool_models  # noqa: E402, F401
from app.modules.tasks import models as task_models  # noqa: E402, F401
from app.modules.templates import models as templates_models  # noqa: E402, F401
from app.shared import models  # noqa: E402, F401
from app.shared.config import get_settings  # noqa: E402
from app.shared.db import Base  # noqa: E402

config = context.config
config.set_main_option("sqlalchemy.url", get_settings().database_url.replace("%", "%%"))
if config.config_file_name:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    context.configure(
        url=get_settings().database_url,
        target_metadata=target_metadata,
        literal_binds=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
