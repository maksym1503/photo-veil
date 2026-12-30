import datetime as dt
import http.client
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
import unittest
from unittest.mock import patch

import collect
from meetings import run_due
from memory import append, connect, due, signals, store_signal, comparisons, ZONE
from policy import classify, infer, validate
from server import Handler, ThreadingHTTPServer, TOKEN


class StudioTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.db = connect(self.home)
        self.addCleanup(self.db.close)

    def test_calendar_catchup_restart_and_duplicates(self):
        for day in ("2026-03-30", "2026-10-26"):
            t = dt.datetime.fromisoformat(day + "T09:00").replace(tzinfo=ZONE)
            with self.db:
                self.db.execute(
                    "INSERT OR REPLACE INTO config VALUES('installed',?)", (day,)
                )
                self.assertEqual(
                    due(self.db, t - dt.timedelta(minutes=1)), [day + "/daily"]
                )
                self.assertIn(
                    day + "/weekly", due(self.db, t.astimezone(dt.timezone.utc))
                )
                run_due(self.db, t)
                run_due(self.db, t)
            other = connect(self.home)
            self.assertFalse(due(other, t))
            self.assertEqual(len(due(other, t + dt.timedelta(days=1))), 1)
            other.close()
        self.assertEqual(
            self.db.execute("SELECT count(*) FROM meetings").fetchone()[0], 4
        )
        self.db.execute("PRAGMA user_version=9")
        with self.assertRaises(ValueError):
            connect(self.home)

    def test_reader_during_collection(self):
        with self.db:
            store_signal(self.db, "test", 1)
        with self.db:
            store_signal(self.db, "test", 2)
            reader = connect(self.home)
            self.assertEqual(signals(reader)["test"]["data"], 1)
            reader.close()

    def test_unknown_stale_and_private_fields(self):
        store_signal(self.db, "test", {"count": 2})
        store_signal(self.db, "test", error="Unavailable")
        self.assertEqual(signals(self.db)["test"]["data"], {"count": 2})
        with patch.object(
            collect,
            "call",
            return_value={
                "meta": {"paging": {"total": 2}},
                "data": [{"attributes": {"rating": 4, "body": "private"}}],
            },
        ):
            self.assertEqual(collect.apple("reviews list"), dict(count=2, mean=None))
        with patch.object(
            collect, "call", side_effect=ValueError("secret payload")
        ), patch.object(collect, "usage", return_value=[]), patch.object(
            collect, "catalog", return_value={}
        ):
            collect.sync(self.db)
            self.assertNotIn("secret payload", json.dumps(signals(self.db)))
            self.assertIsNone(signals(self.db)["growth"]["data"])

    def test_revision_and_independent_visual_gate(self):
        entry = dict(
            actor="test-review",
            session="r",
            kind="agent",
            gate="design",
            outcome="APPROVED",
            requested="model",
            observed="model",
            effort="medium",
            digest="d",
            evidence="test.png",
        )
        record = dict(
            base="base",
            digest="d",
            scopes=["ui"],
            implementers=["dev"],
            implementerSessions=["i"],
            reviews=[entry],
        )
        validate(record, "base", "d", {"ui"})
        for change in (
            dict(session="i"),
            dict(actor="DEV"),
            dict(outcome="NOT_APPLICABLE"),
            dict(digest="old"),
            dict(evidence="unit tests"),
            dict(observed=""),
        ):
            with self.assertRaises(ValueError):
                validate(dict(record, reviews=[entry | change]), "base", "d", {"ui"})
        with self.assertRaises(ValueError):
            validate(record, "base", "d", infer(["Sources/PaywallView.swift"]))
        with self.assertRaises(ValueError):
            validate(record, "base", "new", {"ui"})
        with self.assertRaises(ValueError):
            validate(dict(record, reviews=[]), "base", "d", {"ui"})

    def test_critical_review_floor_cannot_be_chosen_by_envelope(self):
        mandatory = infer(["studio/collect.py"])
        self.assertIn("critical", mandatory)
        good = dict(
            kind="agent",
            actor="independent",
            session="reviewer",
            outcome="APPROVED",
            digest="candidate",
            evidence="synthetic test",
            requested="gpt-6.3-astra",
            observed="gpt-6.3-astra",
            effort="high",
        )
        approvals = [
            dict(good, gate=gate) for gate in ("privacy", "qa", "cto", "review")
        ]
        record = dict(
            base="parent",
            digest="candidate",
            implementers=["dev"],
            implementerSessions=["d"],
            scopes=list(mandatory),
            reviews=approvals,
        )
        validate(record, "parent", "candidate", mandatory)
        for scopes in (mandatory, mandatory - {"critical"}):
            for downgrade in (dict(observed="gpt-6-luna"), dict(effort="low")):
                with self.assertRaises(ValueError):
                    validate(
                        dict(
                            record,
                            scopes=list(scopes),
                            criticalReviewerModel="gpt-6-luna",
                            reviews=approvals[:-1] + [approvals[-1] | downgrade],
                        ),
                        "parent",
                        "candidate",
                        mandatory,
                    )

    def test_routing(self):
        self.assertIsNone(classify({}, {})["requested"])
        result = classify(dict(privacy=1), {})
        self.assertTrue(result["status"].startswith("blocked"))
        self.assertEqual(result["tier"], "L4")
        self.assertIn("privacy", result["gates"])
        self.assertIn("CTO", classify(dict(failures=2), {})["status"])

    def test_daily_windows_are_complete_and_exclude_launch(self):
        append(
            self.db,
            "release",
            dict(
                id="x",
                date="2024-01-08",
                metric="downloads",
                goal=7,
                hypothesis="Increase",
                source="fixture",
            ),
        )
        for i in range(1, 16):
            if i == 3:
                continue
            append(
                self.db,
                "metric",
                dict(
                    date=f"2024-01-{i:02}",
                    metric="downloads",
                    value=999 if i == 8 else 1,
                    source="fixture",
                ),
            )
        a = comparisons(self.db)[0]
        self.assertIsNone(a["delta"])
        self.assertEqual(a["after"], 7)
        append(
            self.db,
            "metric",
            dict(date="2024-01-03", metric="downloads", value=1, source="fixture"),
        )
        append(
            self.db,
            "release",
            dict(
                id="x",
                date="2024-01-08",
                metric="downloads",
                goal=10,
                hypothesis="Corrected",
                source="fixture",
            ),
        )
        corrected = comparisons(self.db)
        self.assertEqual(len(corrected), 3)
        self.assertEqual(corrected[0]["assessment"], "Investigate shortfall")

    def test_origin_and_host(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        for path, headers, code in [
            ("/", {}, 200),
            ("/data", {"Host": "untrusted.invalid"}, 403),
            ("/data", {"Origin": "https://external.invalid"}, 403),
            ("/../studio.sqlite", {}, 404),
        ]:
            c = http.client.HTTPConnection(*server.server_address, timeout=3)
            c.request("GET", path, headers=headers)
            res = c.getresponse()
            res.read()
            self.assertEqual(res.status, code)
            c.close()
        origin = "http://127.0.0.1:" + str(server.server_port)
        for override, body, status in [
            ({"Origin": "https://external.invalid"}, "{}", 403),
            ({"X-Studio-Token": "wrong"}, "{}", 403),
            ({"Sec-Fetch-Site": "cross-site"}, "{}", 403),
            ({}, '{"op":"run","op":"preview"}', 400),
        ]:
            c = http.client.HTTPConnection(*server.server_address, timeout=3)
            c.request(
                "POST",
                "/command",
                body,
                headers={
                    "Origin": origin,
                    "Content-Type": "application/json",
                    "X-Studio-Token": TOKEN,
                    **override,
                },
            )
            res = c.getresponse()
            res.read()
            self.assertEqual(res.status, status)
            c.close()
