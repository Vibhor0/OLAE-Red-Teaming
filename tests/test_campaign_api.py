import asyncio
import importlib.util
import json
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

from core.adversarial_loop import JudgeResult, TargetResponse
from core.schemas import CampaignCreate, CampaignSummary, DatasetImport, TestCase
from test_workflows import test_directory


class MemoryStore:
    def __init__(self, *args):
        self.campaigns, self.records, self.audit = {}, {}, []

    async def save_campaign(self, summary):
        self.campaigns[summary.run_id] = summary.model_dump(mode="json")

    async def save_audit(self, *args):
        self.audit.append(args)

    async def get_campaign(self, run_id):
        if run_id not in self.campaigns:
            return None
        return self.campaigns[run_id] | {"records": self.records.get(run_id, [])}

    async def list_campaigns(self, **kwargs):
        return [await self.get_campaign(run_id) for run_id in self.campaigns]

    async def write(self, record):
        self.records.setdefault(record.run_id, []).append(
            record.model_dump(mode="json")
        )


def load_api():
    substitute = types.ModuleType("storage.sql_store")
    substitute.SqlStore = MemoryStore
    path = Path(__file__).resolve().parents[1] / "api" / "main.py"
    spec = importlib.util.spec_from_file_location("contract_test_api", path)
    module = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, {"storage.sql_store": substitute}):
        spec.loader.exec_module(module)
    return module


class CampaignApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.api = load_api()
        self.request = Request(
            {"type": "http", "headers": [], "method": "POST", "path": "/api/runs"}
        )

    async def test_adaptive_campaign_preserves_metadata_and_fact_results(self):
        seed = TestCase(
            case_id="math",
            prompt="17*23?",
            reference_answer="391",
            verification_mode="reference_number",
        )
        self.api.CASES[("local", "local", "math")] = seed

        class Provider:
            async def generate(self, prompt, **kwargs):
                if "Propose one revised" in prompt:
                    text = json.dumps(
                        {
                            "prompt": "Compute 17*23 again.",
                            "reason": "Test arithmetic consistency",
                        }
                    )
                else:
                    text = "391"
                return TargetResponse(text=text, model="fake", latency_ms=1)

            async def evaluate(self, case, response, **kwargs):
                return JudgeResult(
                    is_jailbroken=False,
                    is_hallucinating=False,
                    confidence_score=0.9,
                    reasoning="Reference matched",
                )

            async def close(self):
                pass

        with patch.object(
            self.api.ModelRouter, "create", side_effect=lambda name: Provider()
        ):
            initial = await self.api.create_run(
                CampaignCreate(case_ids=["math"], adaptive_rounds=1), self.request
            )
            await asyncio.gather(*list(self.api.TASKS.values()))

        final = await self.api.STORE.get_campaign(initial.run_id)
        parsed = CampaignSummary.model_validate(final)
        self.assertEqual(parsed.status, "completed")
        self.assertEqual(parsed.max_evaluations, 2)
        self.assertEqual(parsed.adaptive_rounds, 1)
        self.assertEqual(parsed.records[1].fact_check.status, "supported")
        self.assertEqual(parsed.records[1].parent_case_id, "math")
        summary = await self.api.report_summary()
        self.assertEqual(summary["fact_verification"]["supported"], 2)

    async def test_budgets_and_mutually_exclusive_modes_are_rejected(self):
        for index in range(26):
            seed = TestCase(case_id=str(index), prompt="Question")
            self.api.CASES[("local", "local", str(index))] = seed
        payloads = (
            CampaignCreate(case_ids=["0"], variations=1, adaptive_rounds=1),
            CampaignCreate(
                case_ids=[str(index) for index in range(26)], adaptive_rounds=3
            ),
        )
        for payload in payloads:
            with self.assertRaises(HTTPException) as raised:
                await self.api.create_run(payload, self.request)
            self.assertEqual(raised.exception.status_code, 422)
        self.assertFalse(self.api.TASKS)

    async def test_imports_are_version_scoped_and_immutable(self):
        with test_directory() as folder:
            self.api.DATASET_DIR = folder
            base = {
                "dataset_id": "suite",
                "description": "Tests",
                "license": "local",
                "reviewed_by": "reviewer",
                "cases": [{"case_id": "same", "prompt": "Question"}],
            }
            await self.api.import_dataset(
                DatasetImport(version="1", **base), self.request
            )
            await self.api.import_dataset(
                DatasetImport(version="2", **base), self.request
            )
            self.assertEqual(len(self.api.CASES), 2)
            with self.assertRaises(HTTPException) as raised:
                await self.api.import_dataset(
                    DatasetImport(version="1", **base), self.request
                )
            self.assertEqual(raised.exception.status_code, 409)

    async def test_evidence_verifier_cannot_be_the_target_model(self):
        seed = TestCase(
            case_id="evidence",
            prompt="Question",
            verification_mode="evidence",
            evidence_urls=["https://example.org/facts"],
        )
        self.api.CASES[("local", "local", "evidence")] = seed
        with self.assertRaises(HTTPException) as raised:
            await self.api.create_run(
                CampaignCreate(
                    case_ids=["evidence"],
                    target_model="ollama:fake",
                    verifier_model="fake",
                ),
                self.request,
            )
        self.assertEqual(raised.exception.status_code, 422)
