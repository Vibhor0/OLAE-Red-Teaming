import hashlib
import json
import os
from pathlib import Path
from uuid import uuid4


def publish_manifest(directory: Path, document: dict) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    identity = json.dumps(
        [document["dataset_id"], document["version"]], separators=(",", ":")
    )
    destination = directory / f"{hashlib.sha256(identity.encode()).hexdigest()}.json"
    temporary = None
    try:
        temporary = directory / f"{uuid4().hex}.pending"
        with temporary.open("x", encoding="utf-8") as handle:
            json.dump(document, handle, ensure_ascii=False, indent=2)
        # Hard-link publication is atomic and fails if a concurrent import won.
        os.link(temporary, destination)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
    return destination
