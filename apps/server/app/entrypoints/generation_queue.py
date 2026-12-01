import logging
from functools import lru_cache
from uuid import uuid4

from redis import Redis
from redis.backoff import NoBackoff
from redis.exceptions import RedisError
from redis.retry import Retry

WAKE_KEY = "studio:generation:wake"
DELIVERY_SECONDS = 30
logger = logging.getLogger(__name__)


@lru_cache(maxsize=4)
def redis_client(url: str) -> Redis:
    return Redis.from_url(
        url, socket_connect_timeout=0.5, socket_timeout=0.5, retry=Retry(NoBackoff(), 0),
    )


def notify_scheduler(url: str) -> None:
    try:
        with redis_client(url).pipeline() as pipe:
            pipe.lpush(WAKE_KEY, "1")
            pipe.ltrim(WAKE_KEY, 0, 0)
            pipe.execute()
    except (RedisError, ValueError):
        logger.warning("Generation wake unavailable; periodic recovery will retry")


def claim_delivery(url: str, identifier: str) -> str | None:
    token = uuid4().hex
    if redis_client(url).set(f"studio:generation:delivery:{identifier}", token,
                             nx=True, ex=DELIVERY_SECONDS):
        return token
    return None


def release_delivery(url: str, identifier: str, token: str) -> None:
    try:
        redis_client(url).eval(
            "if redis.call('get', KEYS[1]) == ARGV[1] "
            "then return redis.call('del', KEYS[1]) end",
            1, f"studio:generation:delivery:{identifier}", token,
        )
    except (RedisError, ValueError):
        logger.warning("Generation delivery lock could not be released; it will expire")
