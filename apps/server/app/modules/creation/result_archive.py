import re
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from pathlib import PurePosixPath
from tempfile import TemporaryFile
from zipfile import ZipFile

from fastapi import HTTPException
from fastapi.responses import StreamingResponse

from app.adapters.object_storage import ObjectStorage, StorageUnavailable

ARCHIVE_LIMIT_BYTES = 256 * 1024 * 1024
CHUNK_SIZE = 256 * 1024
IMAGE_EXTENSIONS = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}


@dataclass(frozen=True)
class ArchiveImage:
    version_id: str
    key: str
    filename: str
    content_type: str
    size: int

    def entry_name(self, index: int) -> str:
        stem = PurePosixPath(self.filename.replace("\\", "/")).stem
        stem = re.sub(r'[\x00-\x1f<>:"|?*]', "_", stem).strip(" .")[:60] or "image"
        return f"{index:03d}-{stem}{IMAGE_EXTENSIONS[self.content_type]}"


def image_archive(images: Sequence[ArchiveImage], storage: ObjectStorage) -> StreamingResponse:
    if sum(image.size for image in images) > ARCHIVE_LIMIT_BYTES:
        raise HTTPException(413, "result_batch_too_large")
    archive = TemporaryFile()
    try:
        with ZipFile(archive, "w") as package:
            for index, image in enumerate(images, start=1):
                name = image.entry_name(index)
                detail = {"code": "result_download_unavailable", "item_id": image.version_id}
                size = 0
                try:
                    with storage.read(image.key, None) as source, package.open(name, "w") as dest:
                        while chunk := source.read(CHUNK_SIZE):
                            size += len(chunk)
                            if size > image.size:
                                raise HTTPException(409, detail)
                            dest.write(chunk)
                except StorageUnavailable as exc:
                    raise HTTPException(503, "storage_unavailable") from exc
                if size != image.size:
                    raise HTTPException(409, detail)
        length = archive.tell()
        archive.seek(0)
    except BaseException:
        archive.close()
        raise

    def chunks() -> Iterator[bytes]:
        with archive:
            while data := archive.read(CHUNK_SIZE):
                yield data

    return StreamingResponse(chunks(), media_type="application/zip", headers={
        "Cache-Control": "private, no-store",
        "Content-Disposition": 'attachment; filename="studio-originals.zip"',
        "Content-Length": str(length),
        "X-Content-Type-Options": "nosniff",
    })
