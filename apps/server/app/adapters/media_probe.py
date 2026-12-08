import json
import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, UnidentifiedImageError


class InvalidMedia(Exception):
    pass


class MediaUnavailable(Exception):
    pass


@dataclass(frozen=True)
class MediaInfo:
    width: int
    height: int
    duration_seconds: float | None = None


_AUDIO_FORMATS = {"audio/mpeg": "mp3", "audio/wav": "wav"}
_IMAGE_TYPES = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}


def inspect_media(path: Path, content_type: str, *, max_video_edge: int = 4096) -> MediaInfo:
    if content_type in _AUDIO_FORMATS:
        return _audio(path, content_type)
    return (
        _image(path, content_type)
        if content_type.startswith("image/")
        else _video(path, content_type, max_video_edge)
    )


def _image(path: Path, content_type: str) -> MediaInfo:
    try:
        with Image.open(path, formats=list(_IMAGE_TYPES)) as image:
            if _IMAGE_TYPES.get(image.format or "") != content_type:
                raise InvalidMedia("media_type_mismatch")
            if getattr(image, "n_frames", 1) != 1 or image.width * image.height > 25_000_000:
                raise InvalidMedia("unsupported_media_dimensions")
            image.verify()
        with Image.open(path, formats=list(_IMAGE_TYPES)) as image:
            image.load()
            return MediaInfo(image.width, image.height)
    except (
        UnidentifiedImageError,
        OSError,
        SyntaxError,
        ValueError,
        Image.DecompressionBombError,
    ) as exc:
        raise InvalidMedia("invalid_image") from exc


def _video(path: Path, content_type: str, max_edge: int) -> MediaInfo:
    ffprobe, ffmpeg = shutil.which("ffprobe"), shutil.which("ffmpeg")
    if sys.platform == "darwin" and not (ffprobe and ffmpeg):
        # launchd workers may lack Homebrew's bin directory in PATH.
        brew_path = "/opt/homebrew/bin:/usr/local/bin"
        ffprobe = ffprobe or shutil.which("ffprobe", path=brew_path)
        ffmpeg = ffmpeg or shutil.which("ffmpeg", path=brew_path)
    if not ffprobe or not ffmpeg:
        raise MediaUnavailable
    # Accept only ordinary local MP4/MOV containers and disable external data references.
    input_options = [
        "-protocol_whitelist",
        "file,pipe",
        "-f",
        "mov",
        "-enable_drefs",
        "0",
        "-probesize",
        "10000000",
        "-analyzeduration",
        "10000000",
    ]
    try:
        with path.open("rb") as body:
            marker = body.read(12)
        if marker[4:8] != b"ftyp":
            raise InvalidMedia("invalid_video")
        is_mov = marker[8:12] == b"qt  "
        if is_mov != (content_type == "video/quicktime"):
            raise InvalidMedia("media_type_mismatch")
        probe = subprocess.run(
            [
                ffprobe,
                "-v",
                "error",
                *input_options,
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height,avg_frame_rate:format=duration",
                "-of",
                "json",
                str(path),
            ],
            capture_output=True,
            timeout=10,
            check=True,
        )
        result = json.loads(probe.stdout)
        stream = result["streams"][0]
        width, height = int(stream["width"]), int(stream["height"])
        duration = float(result["format"]["duration"])
        numer, denom = map(int, stream["avg_frame_rate"].split("/"))
        if not (
            0 < width <= max_edge
            and 0 < height <= max_edge
            and width * height <= 4096**2
            and 0 < duration <= 120
            and 0 < denom
            and 0 < (fps := numer / denom) <= 120
            and duration * fps <= 7200
        ):
            raise InvalidMedia("unsupported_video_dimensions_or_duration")
        subprocess.run(
            [
                ffmpeg,
                "-nostdin",
                "-v",
                "error",
                "-xerror",
                "-max_alloc",
                "134217728",
                *input_options,
                "-threads",
                "2",
                "-i",
                str(path),
                "-map",
                "0:v:0",
                "-an",
                "-f",
                "null",
                "-",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=25,
            check=True,
        )
        return MediaInfo(width, height, duration)
    except subprocess.TimeoutExpired as exc:
        raise InvalidMedia("media_probe_timeout") from exc
    except (
        subprocess.CalledProcessError,
        OSError,
        ValueError,
        TypeError,
        KeyError,
        IndexError,
    ) as exc:
        raise InvalidMedia("invalid_video") from exc


def _audio(path: Path, content_type: str) -> MediaInfo:
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        raise MediaUnavailable
    try:
        probe = subprocess.run([
            ffprobe, "-v", "error", "-protocol_whitelist", "file,pipe",
            "-f", _AUDIO_FORMATS[content_type], "-select_streams", "a:0",
            "-show_entries", "stream=codec_name:format=duration", "-of", "json", str(path),
        ], capture_output=True, timeout=10, check=True)
        result = json.loads(probe.stdout)
        codec = result["streams"][0]["codec_name"]
        seconds = float(result["format"]["duration"])
        if not (0 < seconds <= 120) or (
            content_type == "audio/mpeg" and codec != "mp3"
        ) or (content_type == "audio/wav" and not codec.startswith("pcm_")):
            raise InvalidMedia("invalid_audio")
        return MediaInfo(0, 0, seconds)
    except (OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError) as exc:
        raise InvalidMedia("invalid_audio") from exc
