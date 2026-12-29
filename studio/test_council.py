"""Offline behavior checks. Synthetic answers never enter the Mac's private database."""

import datetime as dt
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
from actions import get, put, update
from agenda import agenda, PM, assignment
from council import progress, enqueue, councils
from inference import capacity, DEFAULTS
from memory import connect, ZONE


class CouncilTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = connect(Path(tmp.name))
        self.addCleanup(self.db.close)
        self.slot = "2026-12-29/weekly-manual"
        with self.db:
            enqueue(self.db, self.slot)
            enqueue(self.db, self.slot)
        (self.m,) = councils(self.db)

    def test_blind_then_challenge(self):
        m = self.m
        self.assertEqual(
            len(set(x["role"] for x in m["agenda"] if x["stage"] == "analysis")), 12
        )
        m["calls"] = [
            dict(stage="analysis", role=PM, answer={"finding": "PEER_SENTINEL"})
        ]
        m["evidence"] = {
            k: None
            for k in "period product previous apple growth operations resources research".split()
        }
        self.assertNotIn("PEER_SENTINEL", assignment(m["agenda"][1], m)[0])
        self.assertIn("PEER_SENTINEL", assignment(m["agenda"][12], m)[0])
        self.assertEqual(agenda("daily")[-1]["stage"], "resolution")

    @patch("council.execute")
    @patch("council.preflight", return_value={})
    def test_missing_account_and_uncertain_exit(self, preflight, execute):
        progress(self.db)
        m = councils(self.db)[0]
        self.assertEqual(m["status"], "Deferred")
        m["calls"] = [dict(status="Running")]
        with self.db:
            put(self.db, "council:" + self.slot, m)
        progress(self.db)
        self.assertEqual(councils(self.db)[0]["status"], "Blocked")
        execute.assert_not_called()

    def test_reserve_and_deferred_resume(self):
        now = dt.datetime.now(ZONE)
        w = {
            k: dict(usedPercent=1, resetsAt=int(now.timestamp()) + 1000)
            for k in ("primary", "secondary")
        }
        self.assertIsNone(capacity(w, DEFAULTS, [], now))
        for counters in (None, {}, {"input_tokens": 10, "output_tokens": -1}):
            self.assertIn(
                "Usage unknown",
                capacity(
                    w,
                    DEFAULTS,
                    [dict(at=now.isoformat(), status="Failed", usage=counters)],
                    now,
                ),
            )
        self.assertTrue(capacity(w, DEFAULTS, [], now + dt.timedelta(days=1)))
        paused = dict(w, primary=dict(w["primary"], usedPercent=95))
        answer = dict(
            finding="Fixture",
            evidence="Fixture",
            recommendation="Fixture",
            uncertainty="Fixture",
            proposals=[],
        )
        evidence = {
            k: None
            for k in "period product previous apple growth operations resources research".split()
        }
        with patch("council.packet", return_value=evidence), patch(
            "council.catalog",
            return_value={"gpt-6.2-sol": ["high"], "gpt-6.3-astra": ["high"]},
        ), patch("council.preflight", side_effect=[w, paused, w]), patch(
            "council.execute",
            side_effect=[
                (
                    {
                        "session": "fixture",
                        "usage": {"input_tokens": 1, "output_tokens": 1},
                    },
                    answer,
                    None,
                ),
                ({}, "", "Resource limit"),
            ],
        ) as run:
            progress(self.db)
            progress(self.db)
            self.assertEqual(run.call_count, 2)
            self.assertEqual(
                [x["index"] for x in councils(self.db)[0]["calls"]], [0, 1]
            )

    def test_no_lifecycle_shortcut(self):
        with self.db:
            put(self.db, "actions", [dict(id="a", status="Assigned", history=[])])
        with self.assertRaises(ValueError):
            update(self.db, "a", "Reviewed", "Skip")
        with self.db:
            update(self.db, "a", "In progress", "Check")
        self.assertEqual(len(get(self.db, "actions", [])[0]["history"]), 1)

    def test_require_complete_unambiguous_usage(self):
        import json
        from types import SimpleNamespace
        from inference import execute

        for counters, failed in (
            (None, False),
            ({"input_tokens": 1, "output_tokens": -1}, False),
            ({"input_tokens": 4, "output_tokens": 3}, True),
        ):
            events = [
                dict(type="thread.started", thread_id="test"),
                dict(
                    type="item.completed", item={"type": "agent_message", "text": "{}"}
                ),
            ]
            if failed:
                events.append(dict(type="turn.failed"))
            events.append(dict(type="turn.completed", usage=counters))
            result = SimpleNamespace(
                stdout="\n".join(map(json.dumps, events)), returncode=0
            )
            with patch("inference.subprocess.run", return_value=result):
                self.assertIsNotNone(
                    execute("fixture", {}, dict(requested="test", effort="low"))[2]
                )

    def test_long_ukrainian_resolution_fits_journal(self):
        from actions import resolve
        from memory import records

        report = "ї" * 5800
        decision = dict(
            action="Fixture",
            owner="CTO",
            dueDays=1,
            followupDays=7,
            reason="Test",
            alternative="None",
            measure="Test",
            disposition="hold",
        )
        answer = dict(
            report=report,
            priorOutcomes="None",
            decisions=[decision],
            plan30=report,
            dissent=report,
            experimentReason=report,
            focus="hold",
        )
        self.m.update(kind="daily", calls=[dict(session="fixture", answer=answer)])
        with self.db:
            resolve(self.db, self.m)
        self.assertEqual(records(self.db, "decision")[-1]["decision"], report)
