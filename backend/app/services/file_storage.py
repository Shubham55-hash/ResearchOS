"""Store originals on disk locally and in a private Vercel Blob store when hosted."""
from contextlib import contextmanager
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory

from app.config import settings


def is_blob_reference(reference: str) -> bool:
    return reference.startswith("blob:researchos/")


def _blob_key(reference: str) -> str:
    key = reference.removeprefix("blob:")
    parts = PurePosixPath(key).parts
    if not is_blob_reference(reference) or len(parts) < 3 or ".." in parts or "\\" in key:
        raise ValueError("Invalid ResearchOS file reference.")
    return key


def put_private_file(reference: str, data: bytes, content_type: str, *, overwrite: bool = False) -> str:
    from vercel.blob.sync import put_blob

    put_blob(_blob_key(reference), data, access="private", content_type=content_type, allow_overwrite=overwrite)
    return reference


def save_upload(data: bytes, path: Path, category: str, content_type: str) -> str:
    if settings.RESEARCHOS_MANAGED:
        return put_private_file(f"blob:researchos/{category}/{path.name}", data, content_type)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return str(path)


def read_private_file(reference: str) -> bytes:
    from vercel.blob.errors import BlobNotFoundError
    from vercel.blob.sync import get_blob

    try:
        return get_blob(_blob_key(reference), access="private").body
    except BlobNotFoundError as exc:
        raise FileNotFoundError("Original file is unavailable.") from exc


@contextmanager
def materialize_file(reference: str):
    if not is_blob_reference(reference):
        yield Path(reference)
        return
    with TemporaryDirectory(prefix="researchos-file-") as directory:
        path = Path(directory) / PurePosixPath(_blob_key(reference)).name
        path.write_bytes(read_private_file(reference))
        yield path


def remove_upload(reference: str) -> None:
    if is_blob_reference(reference):
        from vercel.blob.sync import delete_blob

        delete_blob(_blob_key(reference))
    else:
        Path(reference).unlink(missing_ok=True)
