"""创建私有对象桶并开启版本保护；在迁移后、API 启动前执行一次。"""

import time

from botocore.exceptions import BotoCoreError, ClientError

from app.adapters.object_storage import s3_client
from app.shared.config import get_settings

EXISTING_CODES = {"BucketAlreadyOwnedByYou", "BucketAlreadyExists"}


def ensure_bucket(attempts: int = 30, delay_seconds: float = 2.0) -> None:
    settings = get_settings()
    client = s3_client(settings, settings.storage_endpoint)
    bucket = settings.storage_bucket
    for attempt in range(1, attempts + 1):
        try:
            try:
                client.create_bucket(Bucket=bucket)
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") not in EXISTING_CODES:
                    raise
            client.put_bucket_versioning(
                Bucket=bucket, VersioningConfiguration={"Status": "Enabled"}
            )
            print(f"对象桶 {bucket} 已就绪，版本保护已开启。")
            return
        except (BotoCoreError, ClientError) as exc:
            if attempt == attempts:
                raise SystemExit(f"对象桶初始化失败：{exc}") from exc
            print(f"等待对象存储就绪（{attempt}/{attempts}）：{exc}")
            time.sleep(delay_seconds)


if __name__ == "__main__":
    ensure_bucket()
