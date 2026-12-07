import json
import logging
from pathlib import Path

from core.schemas import TestCase
from datasets.catalog import CATALOG_CASES
from datasets.seed import SEED_CASES

logger = logging.getLogger(__name__)


def case_key(case: TestCase) -> tuple[str, str, str]:
    return case.dataset_id, case.dataset_version, case.case_id


def load_cases(directory: Path) -> list[TestCase]:
    cases = {case_key(case): case for case in [*SEED_CASES, *CATALOG_CASES]}
    directory.mkdir(parents=True, exist_ok=True)
    for path in sorted(directory.glob("*.json")):
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
            rows = payload if isinstance(payload, list) else payload.get("cases", [])
            parsed = [TestCase.model_validate(row) for row in rows]
            if (
                isinstance(payload, dict)
                and payload.get("dataset_id")
                and payload.get("version")
            ):
                parsed = [
                    case.model_copy(
                        update={
                            "dataset_id": payload["dataset_id"],
                            "dataset_version": payload["version"],
                        }
                    )
                    for case in parsed
                ]
            if len({case.case_id for case in parsed}) != len(parsed):
                raise ValueError("case IDs must be unique within the file")
            collisions = {case_key(case) for case in parsed} & cases.keys()
            if collisions:
                raise ValueError(
                    "case IDs already exist: "
                    + ", ".join(str(key) for key in sorted(collisions)[:5])
                )
            for case in parsed:
                cases[case_key(case)] = case
        except (OSError, ValueError, TypeError) as exc:
            logger.error(
                "Skipping invalid dataset file %s (%s)", path.name, type(exc).__name__
            )
    return list(cases.values())
