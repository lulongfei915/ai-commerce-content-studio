import logging
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from time import perf_counter

output_context: ContextVar[str | None] = ContextVar("generation_output", default=None)
logger = logging.getLogger("studio.generation")


def log_duration(stage: str, seconds: float, *, output_id: str | None = None) -> None:
    if identifier := output_id or output_context.get():
        logger.info(
            "generation_timing output_id=%s stage=%s duration_ms=%.1f",
            identifier, stage, max(0, seconds) * 1000,
        )


@contextmanager
def generation_stage(stage: str) -> Iterator[None]:
    started = perf_counter()
    try:
        yield
    finally:
        log_duration(stage, perf_counter() - started)
