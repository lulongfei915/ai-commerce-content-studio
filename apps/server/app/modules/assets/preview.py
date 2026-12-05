from functools import lru_cache
from io import BytesIO

from fastapi import HTTPException, Response
from PIL import Image, ImageOps

from app.adapters.object_storage import ObjectStorage, StorageUnavailable


def _render_image(storage: ObjectStorage, key: str, max_bytes: int, edge: int) -> bytes:
    try:
        with storage.read(key, None) as stream:
            data = stream.read(max_bytes + 1)
        if len(data) > max_bytes:
            raise ValueError("preview source exceeds limit")
        with Image.open(BytesIO(data), formats=["JPEG", "PNG", "WEBP"]) as source:
            if source.width * source.height > 25_000_000:
                raise ValueError("preview source exceeds pixel limit")
            image = ImageOps.exif_transpose(source)
            image.thumbnail((edge, edge))
            output = BytesIO()
            # A fresh RGB image drops metadata and original encoded bytes.
            rgb = Image.new("RGB", image.size, "white")
            rgba = image.convert("RGBA")
            rgb.paste(rgba, mask=rgba.getchannel("A"))
            rgb.save(output, format="JPEG", quality=80)
    except (StorageUnavailable, OSError, ValueError, Image.DecompressionBombError) as exc:
        raise HTTPException(503, "product_preview_unavailable") from exc
    return output.getvalue()


@lru_cache(maxsize=128)
def _versioned_thumbnail(
    storage: "_StorageIdentity", key: str, max_bytes: int, revision: tuple[str, str, int],
) -> bytes:
    return _render_image(storage.value, key, max_bytes, 384)


class _StorageIdentity:
    def __init__(self, storage: ObjectStorage) -> None:
        self.value = storage

    def __hash__(self) -> int:
        return id(self.value)

    def __eq__(self, other: object) -> bool:
        return isinstance(other, _StorageIdentity) and self.value is other.value


def image_preview(
    storage: ObjectStorage, key: str, *, max_bytes: int = 10 * 1024 * 1024, edge: int = 384,
    revision: tuple[str, str, int] | None = None,
) -> Response:
    data = (
        _versioned_thumbnail(_StorageIdentity(storage), key, max_bytes, revision)
        if revision is not None and edge == 384
        else _render_image(storage, key, max_bytes, edge)
    )
    return Response(
        data,
        media_type="image/jpeg",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )
