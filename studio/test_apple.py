import datetime as dt
import gzip
import zlib
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from apple import APP, import_report, sync_apple, apple_snapshot
from memory import append


class AppleTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.executescript(
            "CREATE TABLE config(key TEXT PRIMARY KEY, value TEXT); CREATE TABLE records(seq INTEGER PRIMARY KEY, at TEXT, type TEXT, body TEXT); CREATE TABLE signals(name TEXT PRIMARY KEY, at TEXT, value TEXT, error TEXT, attempted TEXT);"
        )

    def tearDown(self):
        self.db.close()

    def test_setup_reconciles_pending_requests_without_repeating_creation(self):
        from apple_client import configure, TYPES

        class Provider:
            listed = []
            sent = []

            def requests(self):
                return self.listed

            def create(self, kind):
                self.sent.append(kind)
                row = {"id": kind, "attributes": {"accessType": kind}}
                self.listed.append(row)
                if kind == TYPES[0]:
                    raise OSError("Uncertain response")
                return row

        provider = Provider()
        with self.assertRaises(OSError):
            configure(self.db, provider)
        with patch.object(provider, "requests", return_value=[]), self.assertRaises(
            ValueError
        ):
            configure(self.db, provider)
        self.assertEqual(configure(self.db, provider), list(TYPES))
        self.assertEqual(configure(self.db, provider), list(TYPES))
        self.assertEqual(provider.sent, list(TYPES))

    def test_reporting_rejects_unsafe_paths_and_untrusted_segment_hosts(self):
        from apple_client import secure, Client

        with tempfile.TemporaryDirectory() as folder:
            f = Path(folder) / "input"
            f.write_bytes(b"synthetic")
            f.chmod(0o644)
            with self.assertRaises(PermissionError):
                secure(f)
            f.chmod(0o600)
            link = Path(folder) / "reference"
            link.symlink_to(f)
            with self.assertRaises(PermissionError):
                secure(link)
            (Path(folder) / "reports").symlink_to(Path(folder) / "missing")
            with patch("apple_client.ROOT", Path(folder)), patch.object(
                Client, "_refresh"
            ) as sign, self.assertRaises(PermissionError):
                Client()
            sign.assert_not_called()
        client = Client.__new__(Client)
        for link in (
            "http://reports.apple.com/test",
            "https://reports.apple.com.example.org/test",
            "https://user@reports.apple.com/test",
        ):
            with self.assertRaises(ValueError):
                client.segment(link)
        with patch.object(client, "_fetch") as read:
            client.segment("https://reports.apple.com/test")
            read.assert_called_once_with(
                "https://reports.apple.com/test", external=True
            )

    def test_import_aggregate_tsv_and_keep_suppressed_unknown(self):
        content = (
            "Date\tApp Apple Identifier\tDownload Type\tCounts\n"
            f"2026-12-01\t{APP}\tFirst-Time Download\t3\n"
            f"2026-12-01\t{APP}\tRedownload\t2\n"
            "2026-12-01\t999\tFirst-Time Download\t99\n"
            f"2026-12-02\t{APP}\tFirst-Time Download\t\n"
        )
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "App-Downloads.txt.gz"
            path.write_bytes(gzip.compress(content.encode()))
            result = import_report(self.db, path)
        self.assertEqual(result["pointsImported"], 1)
        self.assertEqual(result["metrics"], ["downloads"])
        self.assertEqual(apple_snapshot(self.db)["importedMetrics"][0]["value"], 5)

    def test_rejects_row_level_or_unknown_columns(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "bad.csv"
            path.write_text("Date,Subscriber ID,Subscriptions\n2026-12-01,abc,1\n")
            with self.assertRaisesRegex(ValueError, "Unsupported"):
                import_report(self.db, path)

    def test_sales_trends_summary_keeps_app_units_and_us_proceeds_distinct(self):
        content = (
            "Begin Date,End Date,Title,Apple Identifier,Product Type Identifier,Units,Developer Proceeds,Currency of Proceeds\n"
            f"2026-12-01,2026-12-01,Blur, {APP},1,2,1.25,USD\n"
            f"2026-12-01,2026-12-01,Blur, {APP},7,9,8.00,USD\n"
        )
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "S_D_report.csv"
            path.write_text(content)
            result = import_report(self.db, path)
        self.assertEqual(result["pointsImported"], 2)
        metrics = {
            (m["metric"], m["value"])
            for m in apple_snapshot(self.db)["importedMetrics"]
        }
        self.assertIn(("appUnits", 2.0), metrics)
        self.assertIn(("proceedsUSD", 74.5), metrics)
        self.assertNotIn(("downloads", 2.0), metrics)

    def test_reimport_replaces_prior_apple_values(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "report.csv"
            for value in ("3", "4"):
                path.write_text(
                    f"Date,App Apple Identifier,Downloads\n2026-12-01,{APP},{value}\n"
                )
                import_report(self.db, path)
            metrics = apple_snapshot(self.db)["importedMetrics"]
        self.assertEqual(len(metrics), 1)
        self.assertEqual(metrics[0]["value"], 4)
        self.assertEqual(
            self.db.execute(
                "SELECT count(*) FROM records WHERE type='metric'"
            ).fetchone()[0],
            2,
        )

    def test_suppressed_metric_group_is_unknown_not_partial(self):
        content = (
            "Date,App Apple Identifier,Downloads\n"
            f"2026-12-01,{APP},3\n"
            f"2026-12-01,{APP},\n"
        )
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "report.csv"
            path.write_text(content)
            result = import_report(self.db, path)
        self.assertEqual(result["pointsImported"], 0)

    def test_rejects_duplicate_rows_and_invalid_dates(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "report.csv"
            path.write_text(
                f"Date,App Apple Identifier,Downloads\n2026-12-01,{APP},3\n2026-12-01,{APP},3\n"
            )
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                import_report(self.db, path)
            path.write_text(
                f"Date,App Apple Identifier,Downloads\nnot-a-date,{APP},3\n"
            )
            with self.assertRaisesRegex(ValueError, "date"):
                import_report(self.db, path)

    def test_broken_sales_archive_does_not_stop_other_collectors(self):
        with patch("apple.sales", side_effect=zlib.error("fixture")), patch(
            "apple._call", return_value={"data": []}
        ):
            sync_apple(self.db)
        self.assertEqual(
            self.db.execute(
                "SELECT error FROM signals WHERE name='appleSales'"
            ).fetchone()[0],
            "No supported daily summary",
        )
        self.assertEqual(
            self.db.execute(
                "SELECT count(*) FROM signals WHERE name='appleAnalytics'"
            ).fetchone()[0],
            1,
        )

    def test_event_counts_are_not_unique_devices(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "events.tsv"
            path.write_text(
                f"Date\tApp Apple Identifier\tEvent\tCounts\tUnique Devices\n2026-12-01\t{APP}\tImpression\t7\t4\n"
            )
            import_report(self.db, path)
        self.assertEqual(apple_snapshot(self.db)["importedMetrics"][0]["value"], 7)

    def test_corrected_refund_and_overlapping_events(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "aggregate.csv"
            for value in ("-2", "3"):
                path.write_text(
                    f"Date,App Apple Identifier,Purchases\n2026-12-01,{APP},{value}\n"
                )
                import_report(self.db, path)
            self.assertEqual(
                [x["metric"] for x in apple_snapshot(self.db)["importedMetrics"]],
                ["purchases"],
            )
            path.write_text(
                f"Date,App Apple Identifier,Event,Counts,Impressions\n2026-12-01,{APP},Impression,3,3\n"
            )
            with self.assertRaisesRegex(ValueError, "Overlapping"):
                import_report(self.db, path)

    def test_release_windows_exclude_launch_day_and_report_coverage(self):
        append(
            self.db,
            "release",
            {
                "id": "r1",
                "date": "2026-01-01",
                "hypothesis": "downloads improve",
                "metric": "downloads",
                "goal": 1,
                "source": "Apple",
            },
        )
        for offset in range(-30, 31):
            if offset == 0:
                continue
            day = dt.date(2026, 1, 1) + dt.timedelta(days=offset)
            append(
                self.db,
                "metric",
                {
                    "date": day.isoformat(),
                    "metric": "downloads",
                    "value": 2 if offset > 0 else 1,
                    "source": "Apple",
                },
            )
        windows = apple_snapshot(self.db)["releaseComparisons"][0]["windows"]
        self.assertEqual([w["days"] for w in windows], [7, 14, 30])
        self.assertEqual(windows[0]["beforeCoverage"], 7)
        self.assertEqual(windows[0]["afterCoverage"], 7)
        self.assertEqual(windows[0]["delta"], 7)

    def test_sync_reports_precise_analytics_permission_failure_without_raw_output(self):
        def fake(*args):
            if args[1:3] == ("apps", "public"):
                return {
                    "appId": APP,
                    "averageRating": 4.5,
                    "description": "secret prose",
                }
            raise PermissionError("analytics request permission denied")

        with patch(
            "apple.sales", return_value=(None, "Vendor number not configured")
        ), patch("apple._call", side_effect=fake):
            snapshot = sync_apple(self.db)
        self.assertEqual(snapshot["listing"]["averageRating"], 4.5)
        self.assertNotIn("description", snapshot["listing"])
        self.assertEqual(
            snapshot["analyticsReports"]["error"],
            "API key does not allow analytics report requests",
        )


if __name__ == "__main__":
    unittest.main()
