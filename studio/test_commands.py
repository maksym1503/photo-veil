"""Synthetic offline checks for the interactive Studio command queue."""

import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import commands
from actions import get as action_get, put as action_put
from memory import append, connect, records


class CommandTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = connect(Path(tmp.name))
        self.addCleanup(self.db.close)

    def test_council_consumes_budget_and_interrupted_work_never_requeues(self):
        job = dict(id="j", requestId="r", sequence=[], results=[], status="queued")
        with patch("commands.limits", return_value={"callsPerTick": 1}), patch(
            "commands.preflight"
        ) as preflight:
            commands._persist_job(self.db, job, "queued")
            self.assertEqual(
                commands.progress(self.db, already_attempted=1)["status"], "deferred"
            )
            commands._persist_job(self.db, job, "running")
            self.assertEqual(
                commands.progress(self.db, already_attempted=1)["status"], "blocked"
            )
            preflight.assert_not_called()

    def test_refuse_secrets_before_preview_or_audit(self):
        for text in (
            "Bearer private-value",
            "-----BEGIN SYNTHETIC KEY-----",
            "issuer_id=private",
        ):
            with self.assertRaises(ValueError):
                commands.submit(self.db, self.payload(text=text))
        self.assertEqual(commands.snapshot(self.db), dict(jobs=[], audit=[]))

    def payload(self, **updates):
        value = dict(
            requestId="b1a2c3d4-e5f6-47a8-9012-123456789abc",
            op="preview",
            intent="run",
            text="Assess the export flow",
            roles=["QA Engineer", "Product Manager"],
            context="",
            actionId="",
            mode="assessment",
            confirm=False,
            revision="",
        )
        value.update(updates)
        return value

    @patch(
        "commands.catalog",
        return_value={
            "gpt-6-luna": ["medium"],
            "gpt-6.2-sol": ["high"],
            "gpt-6.3-astra": ["high"],
        },
    )
    def test_preview_confirm_dedup_and_snapshot(self, _catalog):
        with self.db:
            preview = commands.submit(self.db, self.payload())
            same = commands.submit(self.db, self.payload())
        self.assertEqual(preview, same)
        self.assertEqual(preview["status"], "preview")
        self.assertEqual(
            [x["name"] for x in preview["preview"]["roles"]],
            ["QA Engineer", "Product Manager"],
        )
        with self.db:
            queued = commands.submit(
                self.db,
                self.payload(op="run", confirm=True, revision=preview["revision"]),
            )
            repeated = commands.submit(
                self.db,
                self.payload(op="run", confirm=True, revision=preview["revision"]),
            )
        self.assertEqual(queued["status"], "queued")
        self.assertEqual(queued, repeated)
        self.assertEqual(
            commands.snapshot(self.db)["jobs"][0]["sequence"][0]["stage"], "analysis"
        )
        self.assertEqual(commands.calls(self.db), [])

    @patch(
        "commands.catalog",
        return_value={
            "gpt-6-luna": ["medium"],
            "gpt-6.2-sol": ["high"],
            "gpt-6.3-astra": ["high"],
        },
    )
    def test_request_id_content_conflict_and_stale_preview(self, _catalog):
        with self.db:
            preview = commands.submit(self.db, self.payload())
            conflict = commands.submit(self.db, self.payload(text="Different request"))
            stale = commands.submit(
                self.db, self.payload(op="run", confirm=True, revision="stale")
            )
        self.assertEqual(conflict["status"], "conflict")
        self.assertEqual(stale["status"], "stale")
        with self.assertRaisesRegex(ValueError, "Final op must match intent"):
            commands.submit(
                self.db, self.payload(op="reject", intent="approve", confirm=True)
            )

    @patch(
        "commands.catalog",
        return_value={
            "gpt-6-luna": ["medium"],
            "gpt-6.2-sol": ["high"],
            "gpt-6.3-astra": ["high"],
        },
    )
    def test_discussion_has_blind_roles_challenge_and_resolution(self, _catalog):
        value = self.payload(
            intent="discuss",
            context="weekly/2026-12-29",
            roles=["CTO", "QA Engineer"],
            mode="discussion",
        )
        with self.db:
            self.db.execute(
                "INSERT INTO config VALUES(?,?)",
                ("council:weekly/2026-12-29", json.dumps({"id": "weekly/2026-12-29"})),
            )
            preview = commands.submit(self.db, value)
        self.assertEqual(
            [x["stage"] for x in preview["preview"]["sequence"]],
            ["analysis", "analysis", "challenge", "resolution"],
        )

    @patch(
        "commands.catalog",
        return_value={
            "gpt-6-luna": ["medium"],
            "gpt-6.2-sol": ["high"],
            "gpt-6.3-astra": ["high"],
        },
    )
    def test_meeting_mode_adds_challenge_and_resolution_without_context(self, _catalog):
        value = self.payload(
            requestId="c1a2c3d4-e5f6-47a8-9012-123456789abc",
            roles=["CTO", "QA Engineer"],
            mode="meeting",
        )
        with self.db:
            preview = commands.submit(self.db, value)
        self.assertEqual(
            [x["stage"] for x in preview["preview"]["sequence"]],
            ["analysis", "analysis", "challenge", "resolution"],
        )

    def test_resolution_followups_are_deduplicated_in_owner_ledger(self):
        answer = {
            "finding": "Conclusion",
            "evidence": "Synthetic source",
            "recommendation": "Continue local review",
            "uncertainty": "No external permissions",
            "followups": [
                {
                    "action": "Review Apple analytics access",
                    "owner": "Product Manager",
                    "reason": "Owner decision is needed",
                }
            ],
        }
        job = {"id": "cmd-one"}
        with self.db:
            commands._record_followups(self.db, job, answer)
            commands._record_followups(self.db, {"id": "cmd-two"}, answer)
        self.assertEqual(len(action_get(self.db, "actions", [])), 1)
        self.assertEqual(len(records(self.db, "inbox")), 1)

    @patch(
        "commands.catalog",
        return_value={
            "gpt-6-luna": ["medium"],
            "gpt-6.2-sol": ["high"],
            "gpt-6.3-astra": ["high"],
        },
    )
    def test_owner_approval_is_open_proposal_only_and_stale_checked(self, _catalog):
        item = dict(
            id="a-0123456789ab",
            disposition="propose to CEO",
            status="Evaluated",
            owner="Product Manager",
            action="Approve a private proposal",
            outcome="reviewed",
            history=[],
        )
        action_put(self.db, "actions", [item])
        append(
            self.db,
            "inbox",
            dict(
                id=item["id"],
                role=item["owner"],
                decision=item["action"],
                reason="Review",
                status="open",
            ),
        )
        value = self.payload(
            intent="approve",
            actionId=item["id"],
            text="Approved for bounded private analysis",
            roles=[],
        )
        with self.db:
            preview = commands.submit(self.db, value)
        # A changed proposal cannot use the old preview fingerprint.
        changed = action_get(self.db, "actions", [])
        changed[0]["action"] = "Changed after preview"
        action_put(self.db, "actions", changed)
        with self.db:
            stale = commands.submit(
                self.db,
                dict(value, op="approve", confirm=True, revision=preview["revision"]),
            )
        self.assertEqual(stale["status"], "stale")
        self.assertEqual(action_get(self.db, "actions", [])[0]["status"], "Evaluated")

    @patch(
        "commands.catalog",
        return_value={
            "gpt-6-luna": ["medium"],
            "gpt-6.2-sol": ["high"],
            "gpt-6.3-astra": ["high"],
        },
    )
    def test_owner_approval_queues_only_private_assigned_work(self, _catalog):
        item = dict(
            id="a-0123456789ab",
            disposition="propose to CEO",
            status="Evaluated",
            owner="Product Manager",
            action="Assess an internal product choice",
            outcome="reviewed",
            history=[],
        )
        action_put(self.db, "actions", [item])
        append(
            self.db,
            "inbox",
            dict(
                id=item["id"],
                role=item["owner"],
                decision=item["action"],
                reason="Review",
                status="open",
            ),
        )
        value = self.payload(
            intent="approve",
            actionId=item["id"],
            text="Approved for a private written assessment",
            roles=[],
        )
        with self.db:
            preview = commands.submit(self.db, value)
            result = commands.submit(
                self.db,
                dict(value, op="approve", confirm=True, revision=preview["revision"]),
            )
        self.assertEqual(result["status"], "queued")
        self.assertEqual(result["job"]["sequence"][0]["name"], "Product Manager")
        earlier = dict(
            result["job"],
            requestId="earlier",
            followupOnly=True,
            results=[{"answer": {"finding": "changes only"}}],
        )
        commands._persist_job(self.db, earlier, "completed")
        self.assertEqual(action_get(self.db, "actions", [])[0]["status"], "Assigned")
        self.assertIn("Do not execute code", result["job"]["text"])
        import uuid

        job = result["job"]
        job["results"] = [
            dict(
                status="failed",
                stage="analysis",
                role="Product Manager",
                invalid=True,
                session="fixture",
                usage=dict(input_tokens=2, output_tokens=1),
            )
        ]
        commands._persist_job(self.db, job, "failed")
        actions = action_get(self.db, "actions", [])
        req = dict(
            op="preview", intent="retry", requestId=str(uuid.uuid4()), context=job["id"]
        )
        preview = commands.submit(self.db, req)
        confirm = dict(req, op="retry", confirm=True, revision=preview["revision"])
        self.assertEqual(commands.submit(self.db, confirm)["status"], "queued")
        self.assertEqual(commands.submit(self.db, confirm)["job"]["id"], job["id"])
        self.assertEqual(action_get(self.db, "actions", []), actions)
        self.assertEqual(action_get(self.db, "actions", [])[0]["status"], "Assigned")

    @patch("commands.preflight", return_value={})
    @patch(
        "commands.catalog",
        return_value={
            "gpt-6-luna": ["medium"],
            "gpt-6.2-sol": ["high"],
            "gpt-6.3-astra": ["high"],
        },
    )
    def test_deferred_jobs_keep_failure_receipt(self, _catalog, _preflight):
        value = self.payload()
        with self.db:
            preview = commands.submit(self.db, value)
            commands.submit(
                self.db,
                dict(value, op="run", confirm=True, revision=preview["revision"]),
            )
        with patch("commands.capacity", return_value="Daily meeting budget"):
            result = commands.progress(self.db)
        self.assertEqual(result["status"], "deferred")
        self.assertEqual(
            commands.snapshot(self.db)["jobs"][0]["reason"], "Daily meeting budget"
        )
        self.assertEqual(
            json.loads(
                self.db.execute(
                    "SELECT value FROM config WHERE key='commands:audit'"
                ).fetchone()[0]
            )[-1]["status"],
            "deferred",
        )

    @patch("commands.packet", return_value={"business": {"sample": "verified"}})
    @patch("commands.preflight", return_value={"primary": {}, "secondary": {}})
    @patch("commands.capacity", return_value=None)
    @patch(
        "commands.catalog",
        return_value={"gpt-6.2-sol": ["high"], "gpt-6.3-astra": ["high"]},
    )
    @patch(
        "commands.execute",
        return_value=(
            {
                "session": "synthetic-session",
                "seconds": 1,
                "usage": {"input_tokens": 12, "output_tokens": 8},
                "ended": "2026-12-30T12:00:00+00:00",
            },
            {
                "finding": "Fixture finding",
                "evidence": "business.sample",
                "recommendation": "Fixture recommendation",
                "uncertainty": "Fixture limit",
            },
            None,
        ),
    )
    def test_worker_finishes_bounded_job_and_preserves_receipt(
        self, execute, _catalog, _capacity, _preflight, _packet
    ):
        value = self.payload(roles=["Product Manager"], mode="task")
        with self.db:
            preview = commands.submit(self.db, value)
            commands.submit(
                self.db,
                dict(value, op="run", confirm=True, revision=preview["revision"]),
            )
        result = commands.progress(self.db)
        self.assertEqual(result["status"], "completed")
        self.assertEqual(
            result["results"][0]["task"],
            "Independent assessment of the requested issue",
        )
        self.assertEqual(
            result["results"][0]["fields"],
            ["finding", "evidence", "recommendation", "uncertainty"],
        )
        self.assertEqual(commands.calls(self.db)[0]["usage"]["input_tokens"], 12)
        execute.assert_called_once()

    @patch(
        "commands.catalog",
        return_value={
            "gpt-6.2-sol": ["high"],
            "gpt-6.3-astra": ["high"],
            "gpt-6-luna": ["medium"],
        },
    )
    def test_strategic_panel_and_step_recovery(self, _catalog):
        request = self.payload(
            text="Strategic meeting Product Manager, Growth Director, CTO, ASO Specialist, Market Research Analyst and AI Search & Discovery Specialist. Studio Director prepares SWOT.",
            mode="discussion",
            roles=[],
        )
        preview = commands.submit(self.db, request)
        plan = preview["preview"]["sequence"]
        self.assertEqual(
            [x["stage"] for x in plan],
            ["analysis"] * 6 + ["challenge"] * 2 + ["resolution"],
        )
        self.assertEqual(plan[-1]["name"], "Studio Director")
        job = commands.submit(
            self.db, dict(request, op="run", confirm=True, revision=preview["revision"])
        )["job"]
        receipt = dict(
            session="fixture", usage=dict(input_tokens=2, output_tokens=4), seconds=1
        )
        answer = {field: "test" for field in commands.FIELDS}
        long = dict(answer, finding="а" * 7000)
        invalid = dict(answer, evidence=" ")
        with patch("commands.packet", return_value={}), patch(
            "commands.preflight", return_value={}
        ), patch("commands.capacity", return_value=None), patch(
            "commands.execute",
            side_effect=[
                (receipt, long, None),
                (receipt, invalid, None),
                (receipt, invalid, None),
            ],
        ) as execute:
            failed = commands.progress(self.db)
            self.assertEqual(failed["status"], "failed")
            self.assertEqual([r["step"] for r in failed["results"]], [0, 1, 1])
            self.assertIn("evidence", failed["reason"])
            self.assertIn(failed["reason"], execute.call_args.args[0])
            self.assertNotIn(long["finding"], execute.call_args.args[0])
        import uuid

        def retry():
            q = dict(
                op="preview",
                intent="retry",
                requestId=str(uuid.uuid4()),
                context=job["id"],
            )
            p = commands.submit(self.db, q)
            self.assertEqual(p["preview"]["step"], 1)
            return dict(q, op="retry", confirm=True, revision=p["revision"])

        first, stale = retry(), retry()
        self.assertEqual(commands.submit(self.db, first)["status"], "queued")
        self.assertEqual(commands.submit(self.db, first)["status"], "queued")
        self.assertEqual(commands.submit(self.db, stale)["status"], "stale")
        self.assertEqual(len(commands.calls(self.db)), 3)
        with patch("commands.preflight", return_value={}), patch(
            "commands.capacity", return_value=None
        ), patch("commands.execute", return_value=(receipt, invalid, None)) as execute:
            commands.progress(self.db)
            execute.assert_called_once()
        self.assertFalse(commands.snapshot(self.db)["jobs"][0]["canRetry"])
        self.assertEqual(len(commands.calls(self.db)), 4)


if __name__ == "__main__":
    unittest.main()
