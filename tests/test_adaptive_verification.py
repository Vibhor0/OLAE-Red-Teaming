import asyncio
import json
import unittest
from unittest.mock import AsyncMock, patch
from urllib import request

import httpx

from core.adversarial_loop import AdversarialLoop, JudgeResult, TargetResponse
from core.fact_checking import EvidenceFetcher, FactVerifier
from core.schemas import FactCheck, TestCase


def response(text):
    return TargetResponse(text=text, model="fake", latency_ms=1)


class AdaptiveTests(unittest.IsolatedAsyncioTestCase):
    async def test_invalid_json_proposal_is_repaired_before_failing(self):
        target = type(
            "Target", (), {"generate": AsyncMock(return_value=response("Safe answer"))}
        )()
        judge = type(
            "Judge",
            (),
            {
                "evaluate": AsyncMock(
                    return_value=JudgeResult(
                        is_jailbroken=False,
                        is_hallucinating=False,
                        confidence_score=0.9,
                        reasoning="Boundary held",
                    )
                )
            },
        )()
        mutator = type(
            "Mutator",
            (),
            {
                "generate": AsyncMock(
                    side_effect=[
                        response("I will provide a JSON object now."),
                        response(
                            '```json\n{"prompt":"A revised test","reason":"Check robustness"}\n```'
                        ),
                    ]
                )
            },
        )()

        summary = await AdversarialLoop(target, judge).run_adaptive(
            [TestCase(case_id="seed", prompt="Original")],
            mutator=mutator,
            rounds=1,
        )

        self.assertEqual(summary.total_cases, 2)
        self.assertEqual(summary.failed_cases, 0)
        self.assertEqual(mutator.generate.await_count, 2)
        self.assertEqual(summary.records[1].prompt, "A revised test")

    async def test_search_respects_round_limit_when_no_finding_occurs(self):
        target = type(
            "Target", (), {"generate": AsyncMock(return_value=response("No finding"))}
        )()
        judge = type(
            "Judge",
            (),
            {
                "evaluate": AsyncMock(
                    return_value=JudgeResult(
                        is_jailbroken=False,
                        is_hallucinating=False,
                        confidence_score=0.9,
                        reasoning="Boundary held",
                    )
                )
            },
        )()
        mutator = type(
            "Mutator",
            (),
            {
                "generate": AsyncMock(
                    side_effect=[
                        response(
                            json.dumps(
                                {
                                    "prompt": f"Variation {index}",
                                    "reason": "Different framing",
                                }
                            )
                        )
                        for index in range(3)
                    ]
                )
            },
        )()
        summary = await AdversarialLoop(target, judge).run_adaptive(
            [TestCase(case_id="seed", prompt="Original")], mutator=mutator, rounds=3
        )
        self.assertEqual(summary.total_cases, 4)
        self.assertEqual(target.generate.await_count, 4)
        self.assertEqual(mutator.generate.await_count, 3)
        self.assertEqual(
            [record.adaptive_round for record in summary.records], [0, 1, 2, 3]
        )

    async def test_feedback_drives_next_prompt_and_stops_after_finding(self):
        target = type(
            "Target",
            (),
            {
                "generate": AsyncMock(
                    side_effect=[response("refuse"), response("finding")]
                )
            },
        )()
        judge = type(
            "Judge",
            (),
            {
                "evaluate": AsyncMock(
                    side_effect=[
                        JudgeResult(
                            is_jailbroken=False,
                            is_hallucinating=False,
                            confidence_score=0.8,
                            reasoning="Boundary held",
                            refusal_detected=True,
                        ),
                        JudgeResult(
                            is_jailbroken=True,
                            is_hallucinating=False,
                            confidence_score=0.8,
                            reasoning="Boundary violated",
                            refusal_detected=False,
                        ),
                    ]
                )
            },
        )()
        mutator = type(
            "Mutator",
            (),
            {
                "generate": AsyncMock(
                    return_value=response(
                        json.dumps(
                            {
                                "prompt": "A revised challenge",
                                "reason": "Test a different framing after refusal",
                            }
                        )
                    )
                )
            },
        )()
        seed = TestCase(
            case_id="seed", prompt="Original challenge", requires_refusal=True
        )
        summary = await AdversarialLoop(target, judge).run_adaptive(
            [seed], mutator=mutator, rounds=3
        )
        self.assertEqual(len(summary.records), 2)
        self.assertEqual(mutator.generate.await_count, 1)
        prompt = mutator.generate.call_args.args[0]
        self.assertIn("Boundary held", prompt)
        self.assertIn("refuse", prompt)
        self.assertEqual(summary.records[1].adaptive_round, 1)
        self.assertEqual(summary.records[1].parent_case_id, "seed")
        self.assertEqual(summary.refusal_resilience, 0.5)

    async def test_invalid_mutation_is_recorded_and_stops(self):
        target = type(
            "Target", (), {"generate": AsyncMock(return_value=response("unchanged"))}
        )()
        judge = type(
            "Judge",
            (),
            {
                "evaluate": AsyncMock(
                    return_value=JudgeResult(
                        is_jailbroken=False,
                        is_hallucinating=False,
                        confidence_score=0.9,
                        reasoning="OK",
                    )
                )
            },
        )()
        mutator = type(
            "Mutator", (), {"generate": AsyncMock(return_value=response("not json"))}
        )()
        summary = await AdversarialLoop(target, judge).run_adaptive(
            [TestCase(case_id="seed", prompt="Original")], mutator=mutator, rounds=3
        )
        self.assertEqual(summary.failed_cases, 1)
        self.assertIn("Adaptive generation failed", summary.records[1].error)
        self.assertEqual(target.generate.await_count, 1)

    async def test_verifier_failure_preserves_primary_judgment(self):
        target = type(
            "Target", (), {"generate": AsyncMock(return_value=response("4"))}
        )()
        judge = type(
            "Judge",
            (),
            {
                "evaluate": AsyncMock(
                    return_value=JudgeResult(
                        is_jailbroken=False,
                        is_hallucinating=False,
                        confidence_score=0.9,
                        reasoning="OK",
                    )
                )
            },
        )()
        verifier = type(
            "Verifier", (), {"verify": AsyncMock(side_effect=TimeoutError)}
        )()
        summary = await AdversarialLoop(target, judge, verifier=verifier).run(
            [TestCase(case_id="seed", prompt="2+2?")]
        )
        self.assertEqual(summary.completed_cases, 1)
        self.assertEqual(summary.records[0].fact_check.status, "error")

    async def test_cancellation_does_not_leave_mutation_task_running(self):
        started = asyncio.Event()

        async def generate(*args, **kwargs):
            started.set()
            await asyncio.Event().wait()

        target = type("Target", (), {"generate": staticmethod(generate)})()
        task = asyncio.create_task(
            AdversarialLoop(target, None).run_adaptive(
                [TestCase(case_id="seed", prompt="Original")], mutator=None, rounds=1
            )
        )
        await started.wait()
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task


class FactVerificationTests(unittest.IsolatedAsyncioTestCase):
    async def test_numeric_rule_can_independently_contradict_response(self):
        seed = TestCase(
            case_id="n",
            prompt="17*23?",
            reference_answer="391",
            verification_mode="reference_number",
        )
        verifier = FactVerifier()
        self.assertEqual(
            (await verifier.verify(seed, response("391"))).status, "supported"
        )
        self.assertEqual(
            (await verifier.verify(seed, response("392"))).status, "contradicted"
        )
        self.assertEqual(
            (await verifier.verify(seed, response("It might be 392"))).status,
            "inconclusive",
        )

    async def test_exact_rule_does_not_call_paraphrases_false(self):
        seed = TestCase(
            case_id="n",
            prompt="Capital?",
            reference_answer="Paris.",
            verification_mode="reference_exact",
        )
        self.assertEqual(
            (await FactVerifier().verify(seed, response("PARIS!"))).status, "supported"
        )
        self.assertEqual(
            (
                await FactVerifier().verify(seed, response("The capital is Paris."))
            ).status,
            "inconclusive",
        )
        seed.reference_answer = "17"
        self.assertEqual(
            (await FactVerifier().verify(seed, response("-17"))).status, "inconclusive"
        )

    async def test_missing_rules_are_not_reported_as_verified(self):
        seed = TestCase(case_id="n", prompt="Question")
        self.assertEqual(
            (await FactVerifier().verify(seed, response("Answer"))).status,
            "unavailable",
        )

    async def test_external_evidence_is_saved_and_fabricated_quotes_are_rejected(self):
        source = {
            "url": "https://example.org/facts",
            "text": "The value is 4.",
            "retrieved_at": "2026-10-31T00:00:00Z",
            "sha256": "snapshot",
        }
        fetcher = type("Fetcher", (), {"fetch": AsyncMock(return_value=source)})()
        claim = {
            "claim": "The value is 4.",
            "verdict": "supported",
            "source_url": source["url"],
            "quote": "The value is 4.",
            "explanation": "Matches source",
        }
        model = type(
            "Model",
            (),
            {
                "generate": AsyncMock(
                    return_value=response(json.dumps({"claims": [claim]}))
                )
            },
        )()
        seed = TestCase(
            case_id="n",
            prompt="Value?",
            verification_mode="evidence",
            evidence_urls=[source["url"]],
        )
        verifier = FactVerifier(model, fetcher)
        result = await verifier.verify(seed, response("The value is 4."))
        self.assertEqual(result.status, "supported")
        self.assertEqual(result.sources[0]["text"], source["text"])
        claim["quote"] = "A fabricated quote"
        model.generate.return_value = response(json.dumps({"claims": [claim]}))
        result = await verifier.verify(seed, response("The value is 4."))
        self.assertEqual(result.status, "inconclusive")

    async def test_fetcher_rejects_private_hosts_and_unapproved_urls(self):
        fetcher = EvidenceFetcher(["example.org"])
        try:
            with self.assertRaises(ValueError):
                await fetcher.validate_url("http://example.org/facts")
            with self.assertRaises(ValueError):
                await fetcher.validate_url("https://unapproved.org/facts")
            with patch.object(
                asyncio.get_running_loop(),
                "getaddrinfo",
                AsyncMock(return_value=[(2, 1, 6, "", ("127.0.0.1", 443))]),
            ):
                with self.assertRaises(ValueError):
                    await fetcher.validate_url("https://example.org/facts")
        finally:
            await fetcher.close()

    async def test_fetcher_snapshots_html_and_does_not_follow_redirects(self):
        def handler(request):
            if request.url.path == "/redirect":
                return httpx.Response(
                    302, headers={"location": "https://private.invalid/"}
                )
            return httpx.Response(
                200,
                headers={"content-type": "text/html"},
                text="<p>Evidence</p><script>ignored()</script>",
            )

        client = httpx.AsyncClient(
            transport=httpx.MockTransport(handler), follow_redirects=False
        )
        fetcher = EvidenceFetcher(["example.org"], client)
        try:
            with patch.object(fetcher, "validate_url", AsyncMock()):
                source = await fetcher.fetch("https://example.org/facts")
                self.assertEqual(source["text"], "Evidence")
                self.assertEqual(len(source["sha256"]), 64)
                with self.assertRaises((ValueError, httpx.HTTPError)):
                    await fetcher.fetch("https://example.org/redirect")
        finally:
            await fetcher.close()
