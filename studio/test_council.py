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

    def test_daily_delta_ignores_routine_updates_and_resolved_checks(self):
        from agenda import daily_changes
        from intelligence import unresolved

        run = dict(
            createdAt="2026-12-30",
            headBranch="feature",
            workflowName="CI",
            conclusion="failure",
            databaseId=1,
        )
        passed = dict(run, createdAt="2026-12-31", conclusion="success", databaseId=2)
        self.assertEqual(unresolved([run, passed]), [])
        self.assertEqual(unresolved([run, dict(passed, headBranch="main")]), [1])
        old = dict(
            period=dict(captured="2026-12-30"),
            growth=dict(health=dict(checked="old", published=3)),
            operations=dict(unresolvedChecks=[1]),
            previous=dict(actions=[], ownerRequests=[], decisions=["STALE"]),
        )
        current = dict(
            old,
            period=dict(captured="2026-12-31"),
            growth=dict(health=dict(checked="new", published=3)),
            operations=dict(unresolvedChecks=[], last50Failed=[1]),
            business=dict(datedDaily=[["Apple", "2026-12-25", "sales", "PLN", 0]]),
        )
        old["business"] = {"datedDaily": []}
        changes = daily_changes(current, old)
        aged = ["Apple", "2026-12-28", "sales", "PLN", 2]
        same = dict(business=dict(datedDaily=[aged]))
        self.assertNotIn("business", daily_changes(current | same, old | same))
        self.assertNotIn("growth", changes)
        self.assertEqual(
            changes["business"]["lateReports"], current["business"]["datedDaily"]
        )
        self.assertEqual(changes["operations"], dict(unresolvedChecks=[]))
        steps = agenda("daily", changes)
        self.assertEqual(len(steps), 3)
        prompt = assignment(
            steps[0],
            dict(kind="daily", evidence=current, changes=changes, calls=[], backlog=[]),
        )[0]
        self.assertNotIn("STALE", prompt)
        self.assertNotIn("last50Failed", prompt)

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

    def test_owner_followup_retains_one_question_even_after_resolution(self):
        from actions import resolve
        from memory import records

        decision = dict(
            action="Allow Apple reports?",
            ownerRequest="apple-analytics-access",
            owner="CTO",
            dueDays=1,
            followupDays=7,
            reason="Missing reports",
            alternative="Import",
            measure="Coverage",
            disposition="propose to CEO",
        )

        def meeting(n, question):
            answer = dict(
                report="Report",
                priorOutcomes="No change",
                decisions=(
                    [dict(question, disposition="private brief"), question]
                    if n == 26
                    else [question]
                ),
                plan30="Plan",
                dissent="None",
                experimentReason="Hold",
                focus="hold",
            )
            m = dict(
                id=f"2026-12-{n}/daily",
                kind="daily",
                calls=[
                    dict(
                        session="fixture",
                        role="Studio Director",
                        stage="resolution",
                        answer=answer,
                    )
                ],
                evidence=dict(previous=dict(actions=[])),
            )
            with self.db:
                resolve(self.db, m)
            return m

        meeting(26, decision)
        key = records(self.db, "inbox")[0]["id"]
        self.assertEqual(
            meeting(27, dict(decision, action=key + " — repeat", ownerRequest="new"))[
                "relatedActions"
            ],
            [key],
        )
        with self.db:
            update(self.db, key, "Rejected", "Use export")
        self.assertEqual(
            meeting(28, dict(decision, action="Give access to Apple analytics?"))[
                "relatedActions"
            ],
            [key],
        )
        self.assertEqual(
            meeting(29, dict(decision, action="Rephrased", ownerRequest=key))[
                "relatedActions"
            ],
            [key],
        )
        self.assertEqual(
            [x["status"] for x in records(self.db, "inbox")], ["open", "resolved"]
        )
        meeting(
            30, dict(decision, ownerRequest="new", action="Approve a separate release?")
        )
        inbox = records(self.db, "inbox")
        self.assertEqual(len(inbox), 3)
        conflict = dict(
            decision, action=key + " — repeat", ownerRequest=inbox[-1]["id"]
        )
        with self.assertRaisesRegex(ValueError, "Conflicting owner"):
            meeting(31, conflict)

    def test_only_assigned_private_briefs_can_be_delivered_by_analysis(self):
        from actions import resolve
        from intelligence import packet

        items = [
            dict(
                id=k,
                action="Prepare review",
                owner=PM,
                kind="recommendation",
                slot="old",
                status="Assigned",
                outcome="Assigned",
                history=[],
                due="2026-12-30",
                disposition=d,
            )
            for k, d in [("memo", "private brief"), ("work", "private action")]
        ]
        with self.db:
            put(self.db, "actions", items)
        # Daily traffic must not evict an older assignment from the weekly packet.
        self.m["evidence"] = packet(
            self.db, "weekly", items + [dict(items[1], id=str(n)) for n in range(32)]
        )
        spec = assignment(self.m["agenda"][0], self.m)[1]
        self.assertEqual(spec["properties"]["briefs"]["required"], ["memo"])
        self.assertNotIn(
            "briefs", assignment(self.m["agenda"][1], self.m)[1]["properties"]
        )
        self.m.update(
            kind="daily",
            calls=[
                dict(
                    role=PM,
                    stage="analysis",
                    session="fixture",
                    answer=dict(
                        briefs={"memo": "Private checklist", "work": "Not authority"}
                    ),
                ),
                dict(
                    session="fixture2",
                    role="Studio Director",
                    stage="resolution",
                    answer=dict(
                        report="Result",
                        priorOutcomes="None",
                        decisions=[],
                        plan30="Plan",
                        dissent="None",
                        experimentReason="Hold",
                        focus="hold",
                    ),
                ),
            ],
        )
        with self.db:
            resolve(self.db, self.m)
        self.assertEqual(
            [x["status"] for x in get(self.db, "actions", [])[:2]],
            ["Implemented", "Assigned"],
        )

    def test_blocked_briefs_yield_to_other_assignments(self):
        from actions import resolve
        from intelligence import packet

        items = [
            dict(
                id=str(n),
                owner=PM,
                action="Brief " + str(n),
                kind="recommendation",
                slot="old",
                status="Assigned",
                outcome="Assigned",
                history=[],
                due="2026-12-30",
                disposition="private brief",
            )
            for n in range(4)
        ]
        with self.db:
            put(self.db, "actions", items)
        self.m["evidence"] = packet(self.db, "weekly", items)

        def assigned():
            return assignment(self.m["agenda"][0], self.m)[1]["properties"]["briefs"][
                "required"
            ]

        self.assertEqual(assigned(), ["0", "1", "2"])
        self.m.update(
            kind="daily",
            calls=[
                dict(
                    role=PM,
                    stage="analysis",
                    session="fixture",
                    answer=dict(briefs={k: "BLOCKED" for k in assigned()}),
                ),
                dict(
                    role="Studio Director",
                    stage="resolution",
                    session="fixture2",
                    answer=dict(
                        report="Result",
                        priorOutcomes="None",
                        decisions=[],
                        plan30="Plan",
                        dissent="None",
                        experimentReason="Hold",
                        focus="hold",
                    ),
                ),
            ],
        )
        with self.db:
            resolve(self.db, self.m)
        self.assertEqual(assigned(), ["0", "1", "2"])
        items = get(self.db, "actions", [])[:4]
        self.assertTrue(all(a["status"] == "Assigned" for a in items))
        self.m["evidence"] = packet(self.db, "weekly", items)
        self.assertEqual(assigned(), ["3", "0", "1"])
