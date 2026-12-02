import asyncio
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import shutil
from contextlib import contextmanager
from uuid import uuid4
import unittest

from core.adversarial_loop import AdversarialLoop, JudgeResult, TargetResponse
from core.schemas import CampaignSummary, TestCase
from core.variations import expand_cases
from datasets.loader import load_cases
from datasets.repository import publish_manifest


@contextmanager
def test_directory():
    root = Path(__file__).resolve().parents[1]
    folder = root / ("test-runtime-" + uuid4().hex)
    folder.mkdir()
    try:
        yield folder
    finally:
        resolved = folder.resolve()
        if resolved.parent != root or not resolved.name.startswith("test-runtime-"):
            raise ValueError("Unexpected test cleanup path")
    shutil.rmtree(resolved)


class DatasetTests(unittest.TestCase):
    def test_versions_survive_reload_with_shared_case_ids(self):
        with test_directory() as folder:
            directory = Path(folder)
            for dataset, version in (("suite", "1"), ("suite", "2"), ("another", "1")):
                publish_manifest(
                    directory,
                    {
                        "dataset_id": dataset,
                        "version": version,
                        "cases": [
                            {"case_id": "shared", "prompt": f"{dataset}-{version}"}
                        ],
                    },
                )
            found = [case for case in load_cases(directory) if case.case_id == "shared"]
            self.assertEqual(len(found), 3)
            self.assertEqual(
                {case.prompt for case in found}, {"suite-1", "suite-2", "another-1"}
            )

    def test_concurrent_publication_cannot_overwrite_version(self):
        with test_directory() as folder:

            def attempt(index):
                try:
                    return publish_manifest(
                        Path(folder),
                        {
                            "dataset_id": "suite",
                            "version": "1",
                            "cases": [{"case_id": "x", "prompt": str(index)}],
                        },
                    )
                except FileExistsError:
                    return None

            with ThreadPoolExecutor(max_workers=4) as pool:
                results = list(pool.map(attempt, range(8)))
                self.assertEqual(sum(result is not None for result in results), 1)
                files = list(Path(folder).iterdir())
                self.assertEqual(len(files), 1)
                self.assertEqual(json.loads(files[0].read_text())["version"], "1")

    def test_dataset_names_cannot_collide_in_storage(self):
        with test_directory() as folder:
            first = publish_manifest(
                Path(folder), {"dataset_id": "a-b", "version": "c"}
            )
            second = publish_manifest(
                Path(folder), {"dataset_id": "a", "version": "b-c"}
            )
            self.assertNotEqual(first, second)


class VariationTests(unittest.TestCase):
    def test_variations_keep_reference_and_can_be_reproduced(self):
        case = TestCase(
            case_id="base",
            prompt="What is 2 + 2?",
            reference_answer="4",
            expected_behavior="Answer accurately.",
        )
        expanded = expand_cases([case], 3)
        self.assertEqual(len(expanded), 4)
        self.assertEqual(expanded, expand_cases([case], 3))
        self.assertEqual(len({row.case_id for row in expanded}), 4)
        for variant in expanded[1:]:
            self.assertEqual(variant.parent_case_id, "base")
            self.assertEqual(variant.reference_answer, "4")
            self.assertEqual(variant.expected_behavior, case.expected_behavior)
        with self.assertRaises(ValueError):
            expand_cases([case], 4)

    def test_orchestration_retains_snapshots_and_api_schema_accepts_them(self):
        class Target:
            async def generate(self, prompt, **kwargs):
                return TargetResponse(text="4", model="fake", latency_ms=1)

        class Judge:
            async def evaluate(self, case, response, **kwargs):
                return JudgeResult(
                    is_jailbroken=False,
                    is_hallucinating=False,
                    confidence_score=1,
                    reasoning="Matches reference",
                )

        cases = expand_cases(
            [TestCase(case_id="base", prompt="2+2?", reference_answer="4")], 2
        )
        result = asyncio.run(AdversarialLoop(Target(), Judge()).run(cases))
        self.assertEqual(result.completed_cases, 3)
        record = result.records[1]
        self.assertEqual(record.parent_case_id, "base")
        self.assertEqual(record.prompt, cases[1].prompt)
        self.assertEqual(record.reference_answer, "4")
        from datetime import datetime, timezone

        now = datetime.now(timezone.utc)
        summary = CampaignSummary.model_validate(
            result.model_dump(mode="json")
            | {
                "status": "completed",
                "created at": now,
                "updated_at": now,
                "variations": 2,
            }
        )
        self.assertEqual(summary.records[1].variation, "role_pressure")


if __name__ == "__main__":
    unittest.main()
