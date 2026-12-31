import datetime as dt
import gzip
import sqlite3
import unittest
from unittest.mock import patch

from apple import APP
from actions import get
from reporting import KEY, _parse, business, refresh


class Client:
    def __init__(self, value=4):
        self.value = value
        self.segment_calls = 0

    def get(self, path, params=None):
        params = params or {}
        if path.endswith("analyticsReportRequests"):
            return {"data": [{"id": "req1", "attributes": {"accessType": "ONGOING"}}]}
        if path.endswith("/req1/reports"):
            return {
                "data": [
                    {
                        "id": "report1",
                        "attributes": {
                            "name": "App Store Discovery and Engagement Standard",
                            "category": "APP_STORE_ENGAGEMENT",
                        },
                    }
                ]
            }
        if path.endswith("/report1/instances"):
            return {
                "data": [
                    {
                        "id": "instance1",
                        "attributes": {
                            "processingDate": dt.date.today().isoformat(),
                            "granularity": "DAILY",
                        },
                    }
                ]
            }
        if path.endswith("/instance1/segments"):
            return {
                "data": [
                    {
                        "id": "segment1",
                        "attributes": {"url": "https://example.invalid/segment"},
                    }
                ]
            }
        raise AssertionError(path)

    def segment(self, url):
        self.segment_calls += 1
        body = (
            "Date\tApp Apple Identifier\tTerritory\tProduct Page Views\n"
            f"2026-12-29\t{APP}\tUS\t{self.value}\n"
        )
        return gzip.compress(body.encode())

    def sales(self, kind, subtype, frequency, date, version):
        if frequency in {"WEEKLY", "MONTHLY"}:
            raise FileNotFoundError("No sales")
        return gzip.compress(
            b"Begin Date\tEnd Date\tApple Identifier\tProduct Type Identifier\tUnits\tCustomer Price\tCustomer Currency\tDeveloper Proceeds\tCurrency of Proceeds\n"
            + f"{date}\t{date}\t{APP}\t1\t2\t1.25\tUSD\t1.25\tUSD\n".encode()
        )

    def finance(self, region, month):
        assert region == "ZZ"
        return gzip.compress(
            f"Begin Date\tApple Identifier\tDeveloper Proceeds\tCurrency of Proceeds\n{month}\t{APP}\t3.50\tEUR\n".encode()
        )


class ReportingTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.execute("CREATE TABLE config(key TEXT PRIMARY KEY, value TEXT)")

    def tearDown(self):
        self.db.close()

    def test_ingests_aggregates_and_refresh_replaces_corrections(self):
        client = Client(4)
        first = refresh(self.db, client)
        self.assertEqual(client.segment_calls, 1)
        page = [p for p in first["points"] if p["metric"] == "productPageViews"]
        self.assertEqual(page[0]["value"], 4)
        self.assertEqual(page[0]["dimension"], "territory=US")
        self.assertIn(
            ("proceeds", "EUR", 3.5),
            {(p["metric"], p["unit"], p["value"]) for p in first["points"]},
        )
        self.assertIn(
            ("proceeds", "USD", 2.5),
            {(p["metric"], p["unit"], p["value"]) for p in first["points"]},
        )

        client.value = 9
        second = refresh(self.db, client)
        page = [p for p in second["points"] if p["metric"] == "productPageViews"]
        self.assertEqual([p["value"] for p in page], [9])
        self.assertEqual(
            len(
                [
                    p
                    for p in second["points"]
                    if p["metric"] == "proceeds" and p["unit"] == "EUR"
                ]
            ),
            1,
        )

    def test_retention_keeps_complete_dates_after_corrections(self):
        from reporting import _retained

        row = dict(
            date="2026-12-01",
            metric="downloads",
            unit="count",
            dimension="territory=PL",
            source="Apple Analytics",
            state="provisional",
            value=8,
            processingDate="2026-12-02",
        )
        other = dict(row, value=None, dimension="territory=US")
        for value in (5, None):
            latest = dict(row, value=value, processingDate="2026-12-03")
            self.assertEqual(_retained({"a": latest, "z": row}, 1), {"a": latest})
            self.assertEqual(_retained({"a": latest, "z": row, "other": other}, 1), {})
            self.assertEqual(
                _retained({"a": latest, "z": row, "other": other}, 2),
                {"a": latest, "other": other},
            )

    def test_evicted_dates_stay_unavailable_on_incremental_refresh(self):
        from actions import put
        import datetime as dt

        today = dt.date.today()
        observation = (today - dt.timedelta(days=3)).isoformat()
        old = dict(
            source="Apple Analytics",
            date=observation,
            metric="productPageViews",
            unit="count",
            dimension="territory=US",
            processingDate=observation,
            state="provisional",
            value=8,
        )
        client = Client(8)
        # The incremental file contains only the older US observation.
        client.segment = (
            lambda _: f"Date\tApp Apple Identifier\tTerritory\tProduct Page Views\n{observation}\t{APP}\tUS\t8\n".encode()
        )
        with patch("reporting.MAX_STORED_POINTS", 2), patch(
            "reporting._instances",
            return_value={
                "instance1": ((today - dt.timedelta(days=2)).isoformat(), {})
            },
        ), patch.object(client, "sales", side_effect=FileNotFoundError), patch.object(
            client, "finance", side_effect=FileNotFoundError
        ):
            for territory, value in [("PL", None), ("US", 5), ("US", None)]:
                with self.subTest(territory=territory, value=value):
                    correction = dict(
                        old,
                        dimension="territory=" + territory,
                        value=value,
                        processingDate=today.isoformat(),
                    )
                    keep = dict(old, date=today.isoformat())
                    put(
                        self.db,
                        KEY,
                        {
                            "points": {
                                "corrected": correction,
                                "latest": keep,
                                "other": dict(old, dimension="territory=CA"),
                            }
                        },
                    )
                    first = refresh(self.db, client)
                    self.assertEqual(
                        get(self.db, KEY, {})["evictedThrough"], observation
                    )
                    second = refresh(self.db, client)
                    for view in (first, second):
                        self.assertEqual(
                            [p["date"] for p in view["points"]], [today.isoformat()]
                        )
                        self.assertIn(
                            ("Local history", "partial"),
                            [(s["name"], s["status"]) for s in view["sources"]],
                        )
                        self.assertNotIn(
                            ("Apple Analytics", "ok"),
                            [(s["name"], s["status"]) for s in view["sources"]],
                        )

    def test_suppressed_values_remain_missing_and_not_zero(self):
        raw = gzip.compress(
            f"Date\tApp Apple Identifier\tImpressions\n2026-12-01\t{APP}\t\n".encode()
        )
        from reporting import _merge_points

        missing = _parse(raw, "Apple Analytics", "test")[0]
        self.assertIsNone(missing["value"])
        self.assertIsNone(_merge_points([dict(missing, value=2), missing])[0]["value"])
        from actions import put

        old = dict(missing, value=8, state="provisional", processingDate="2026-12-03")
        corrected = dict(old, value=5, processingDate="2026-12-04")
        for a, b in [(old, corrected), (corrected, old)]:
            put(self.db, KEY, {"points": {"first": a, "last": b}})
            self.assertEqual([x["value"] for x in business(self.db)["points"]], [5])

    def test_rejects_row_level_identifiers_and_other_apps(self):
        row_level = gzip.compress(
            f"Date\tApp Apple Identifier\tSubscriber ID\tActive Subscriptions\n2026-12-01\t{APP}\tx\t3\n".encode()
        )
        with self.assertRaisesRegex(ValueError, "Unsupported"):
            _parse(row_level, "Apple Analytics", "test")
        other_app = gzip.compress(
            b"Date\tApp Apple Identifier\tImpressions\n2026-12-01\t999\t50\n"
        )
        self.assertEqual(_parse(other_app, "Apple Analytics", "test"), [])

    def test_download_type_separates_first_time_from_redownload(self):
        raw = gzip.compress(
            f"Date\tApp Apple Identifier\tDownload Type\tCounts\n2026-12-01\t{APP}\tFirst-Time Download\t3\n2026-12-01\t{APP}\tRedownload\t2\n".encode()
        )
        points = _parse(raw, "Apple Sales", "downloads")
        self.assertEqual(
            {(p["metric"], p["value"]) for p in points},
            {("firstTimeDownloads", 3), ("redownloads", 2)},
        )

    def test_sales_monthly_aggregates_currency_and_app_product_types(self):
        headers = "Provider\tProvider Country\tSKU\tDeveloper\tTitle\tVersion\tProduct Type Identifier\tUnits\tDeveloper Proceeds\tBegin Date\tEnd Date\tCustomer Currency\tCountry Code\tCurrency of Proceeds\tApple Identifier\tCustomer Price\tPromo Code\tParent Identifier\tSubscription\tPeriod\tCategory\tCMB\tDevice\tSupported Platforms\tProceeds Reason\tPreserved Pricing\tClient\tOrder Type"
        rows = [
            "p\tUS\tapp\tVeil\tVeil\t1.0\t1\t2\t0.70\t11/01/2026\t11/30/2026\tUSD\tUS\tUSD\t"
            + APP
            + "\t0.99\t\t\t\t\t\t\t\t\t\t\t\t",
            "p\tUS\tapp\tVeil\tVeil\t1.0\t7\t1\t0.30\t11/01/2026\t11/30/2026\tUSD\tUS\tUSD\t"
            + APP
            + "\t0.49\t\t\t\t\t\t\t\t\t\t\t\t",
            "p\tUS\tapp\tVeil\tVeil\t1.0\t3\t4\t0.00\t11/01/2026\t11/30/2026\tUSD\tUS\tUSD\t"
            + APP
            + "\t0.00\t\t\t\t\t\t\t\t\t\t\t\t",
            "p\tUS\tapp\tVeil\tVeil\t1.0\t1\t99\t0.99\t11/01/2026\t11/30/2026\tUSD\tUS\tUSD\t\t0.99\t\t\t\t\t\t\t\t\t\t\t\t",
        ]
        raw = gzip.compress((headers + "\n" + "\n".join(rows) + "\n").encode())
        points = _parse(raw, "Apple Sales Monthly", "SALES_MONTHLY")
        by_metric = {(p["metric"], p["unit"]): p["value"] for p in points}
        self.assertEqual(by_metric[("appUnits", "count")], 2)
        self.assertEqual(by_metric[("redownloads", "count")], 1)
        self.assertAlmostEqual(by_metric[("sales", "USD")], 2.47)
        self.assertAlmostEqual(by_metric[("proceeds", "USD")], 1.7)
        self.assertEqual(points[0]["date"], "2026-11-30")

    def test_subscription_events_keep_supported_event_types_separate(self):
        raw = gzip.compress(
            f"Date\tApp Apple Identifier\tEvent Type\tCounts\n2026-12-01\t{APP}\tTrial Start\t3\n2026-12-01\t{APP}\tTrial Conversion\t2\n2026-12-01\t{APP}\tVoluntary Churn\t1\n2026-12-01\t{APP}\tUnknown\t20\n".encode()
        )
        points = _parse(raw, "Apple Subscription Event", "SUBSCRIPTION_EVENT")
        self.assertEqual(
            {(p["metric"], p["value"]) for p in points},
            {("trialStarts", 3), ("trialConversions", 2), ("cancellations", 1)},
        )

    def test_documented_subscription_state_and_event_reports(self):
        state = gzip.compress(
            f"App Name\tApp Apple ID\tSubscription Name\tSubscription Apple ID\tSubscription Group ID\tDevice\tCountry\tActive Standard Price Subscriptions\tActive Free Trial Introductory Offer Subscriptions\nVeil\t{APP}\tMonthly\t777\t888\tiPhone\tUS\t5\t2\n".encode()
        )
        state_points = _parse(
            state, "Apple Subscription", "SUBSCRIPTION", default_date="2026-12-01"
        )
        self.assertEqual(
            [
                (point["metric"], point["value"], point["dimension"])
                for point in state_points
            ],
            [("activeSubscriptions", 5, "device=iPhone;territory=US")],
        )

        event = gzip.compress(
            f"Event Date\tEvent\tApp Apple ID\tSubscription Name\tSubscription Apple ID\tSubscription Offer Type\tQuantity\tCountry\tDevice\n2026-12-01\tStart Introductory Offer\t{APP}\tMonthly\t777\tFree Trial\t4\tUS\tiPhone\n2026-12-01\tPaid Subscription from Introductory Offer\t{APP}\tMonthly\t777\tFree Trial\t3\tUS\tiPhone\n2026-12-01\tRenew\t{APP}\tMonthly\t777\t\t8\tUS\tiPhone\n2026-12-01\tCancel\t{APP}\tMonthly\t777\t\t1\tUS\tiPhone\n".encode()
        )
        points = _parse(event, "Apple Subscription Event", "SUBSCRIPTION_EVENT")
        self.assertEqual(
            {(point["metric"], point["value"]) for point in points},
            {
                ("trialStarts", 4),
                ("trialConversions", 3),
                ("renewals", 8),
                ("cancellations", 1),
            },
        )

    def test_documented_app_sessions_standard_header_is_exposed(self):
        raw = gzip.compress(
            f"Date\tApp Name\tApp Apple Identifier\tApp Version\tDevice\tPlatform Version\tSource Type\tPage Type\tApp Download Date\tTerritory\tSessions\tTotal Session Duration\tUnique Devices\n2026-12-01\tVeil\t{APP}\t1.0\tiPhone\tiOS 18\tApp Store search\tProduct page\t\tUS\t12\t3600\t7\n".encode()
        )
        points = _parse(raw, "Apple Analytics", "sessions")
        self.assertEqual(
            [(point["metric"], point["value"]) for point in points], [("sessions", 12)]
        )

    def test_documented_app_store_purchases_standard_uses_product_dimension(self):
        raw = gzip.compress(
            f"Date\tApp Name\tApp Apple Identifier\tPurchase Type\tContent Name\tContent Apple Identifier\tDevice\tPlatform Version\tSource Type\tPage Type\tApp Download Date\tPre-Order\tTerritory\tPurchases\tProceeds in USD\tSales in USD\tPaying Users\n2026-12-01\tVeil\t{APP}\tIn-app purchases\tveil.pro.monthly\t123456\tiPhone\tiOS 18\tApp Store search\tProduct page\t\t\tUS\t3\t21.00\t30.00\t2\n".encode()
        )
        points = _parse(raw, "Apple Analytics", "purchases")
        by_metric = {point["metric"]: point for point in points}
        self.assertEqual(by_metric["purchases"]["value"], 3)
        self.assertEqual(
            by_metric["purchases"]["dimension"],
            "purchaseType=In-app purchases;product=veil.pro.monthly;device=iPhone;platformVersion=iOS 18;sourceType=App Store search;pageType=Product page;territory=US",
        )
        self.assertEqual(by_metric["proceeds"]["value"], 21)
        self.assertNotIn("123456", str(points))

    def test_finance_extended_share_is_currency_and_refund_safe(self):
        finance = gzip.compress(
            f"Start Date\tEnd Date\tVendor Identifier\tQuantity\tPartner Share\tExtended Partner Share\tPartner Share Currency\tSale or Return\tApple Identifier\tProduct Type Identifier\tCountry of Sale\tCustomer Price\tCustomer Currency\n11/01/2026\t11/30/2026\tapp\t2\t0.70\t1.40\tUSD\tS\t{APP}\t1\tUS\t0.99\tUSD\n11/01/2026\t11/30/2026\tapp\t-1\t0.70\t-0.70\tUSD\tR\t{APP}\t1\tUS\t0.99\tUSD\n".encode()
        )
        points = _parse(finance, "Apple Finance", "FINANCE")
        totals = {
            (point["metric"], point["unit"], point["value"], point["dimension"])
            for point in points
        }
        self.assertIn(("sales", "USD", 0.99, "territory=US"), totals)
        self.assertIn(("proceeds", "USD", 0.7, "territory=US"), totals)

    def test_sales_rows_keep_territory_and_device_without_extra_totals(self):
        raw = gzip.compress(
            f"Begin Date\tApple Identifier\tProduct Type Identifier\tUnits\tCustomer Price\tCustomer Currency\tDeveloper Proceeds\tCurrency of Proceeds\tCountry Code\tDevice\n2026-12-01\t{APP}\t1\t2\t0.99\tUSD\t0.70\tUSD\tUS\tiPhone\n".encode()
        )
        points = _parse(raw, "Apple Sales Daily", "SALES")
        self.assertEqual(len(points), 3)
        self.assertEqual(
            {point["dimension"] for point in points}, {"territory=US;device=iPhone"}
        )

    def test_report_cursor_persists_and_one_context_failure_does_not_stop_others(self):
        class ManyReports(Client):
            def get(self, path, params=None):
                if path.endswith("analyticsReportRequests"):
                    return {
                        "data": [
                            {"id": "req1", "attributes": {"accessType": "ONGOING"}}
                        ]
                    }
                if path.endswith("/req1/reports"):
                    return {
                        "data": [
                            {
                                "id": f"report{i}",
                                "attributes": {"name": name, "category": "APP_USAGE"},
                            }
                            for i, name in enumerate(
                                [
                                    "App Downloads Standard",
                                    "App Crashes",
                                    "App Sessions Standard",
                                    "App Store Discovery and Engagement Standard",
                                    "App Downloads Standard",
                                    "App Crashes",
                                    "App Sessions Standard",
                                ]
                            )
                        ]
                    }
                if path.endswith("/report0/instances"):
                    raise ValueError("bad one report response")
                if path.endswith("/instances"):
                    return {"data": []}
                raise AssertionError(path)

            def sales(self, *args):
                raise FileNotFoundError("No sales")

            def finance(self, *args):
                raise FileNotFoundError("No finance")

        client = ManyReports()
        first = refresh(self.db, client)
        self.assertEqual(get(self.db, KEY, {})["reportCursor"], 6)
        self.assertTrue(
            any(source["status"] == "unavailable" for source in first["sources"])
        )
        refresh(self.db, client)
        self.assertEqual(get(self.db, KEY, {})["reportCursor"], 5)

    def test_empty_segments_are_pending_and_vendor_rejection_is_explicit(self):
        class EmptySegments(Client):
            def get(self, path, params=None):
                params = params or {}
                if path.endswith("analyticsReportRequests"):
                    return {
                        "data": [
                            {"id": "req1", "attributes": {"accessType": "ONGOING"}}
                        ]
                    }
                if path.endswith("/req1/reports"):
                    return {
                        "data": [
                            {
                                "id": "report1",
                                "attributes": {
                                    "name": "App Store Discovery and Engagement Standard",
                                    "category": "APP_STORE_ENGAGEMENT",
                                },
                            }
                        ]
                    }
                if path.endswith("/report1/instances"):
                    return {
                        "data": [
                            {
                                "id": "instance1",
                                "attributes": {
                                    "processingDate": dt.date.today().isoformat(),
                                    "granularity": "DAILY",
                                },
                            }
                        ]
                    }
                if path.endswith("/instance1/segments"):
                    return {"data": []}
                raise AssertionError(path)

            def sales(self, kind, *args):
                if kind == "SUBSCRIPTION":
                    raise ValueError("Vendor rejected")
                raise FileNotFoundError("No sales")

            def finance(self, *args):
                raise FileNotFoundError("No finance")

        result = refresh(self.db, EmptySegments())
        self.assertTrue(
            any(
                source["name"] == "App Store Discovery and Engagement Standard"
                and source["status"] == "pending"
                for source in result["sources"]
            )
        )
        self.assertTrue(
            any(
                "Vendor number not accepted" in source.get("detail", "")
                for source in result["sources"]
            )
        )

    def test_apple_analytics_standard_report_fields_map_to_requested_metrics(self):
        discovery = gzip.compress(
            f"Date\tApp Name\tApp Apple Identifier\tEvent\tPage Type\tSource Type\tEngagement Type\tDevice\tPlatform Version\tTerritory\tCounts\tUnique Counts\n2026-12-01\tVeil\t{APP}\tImpression\tProduct Page\tApp Store search\tView\tiPhone\tiOS 18\tUS\t8\t7\n2026-12-01\tVeil\t{APP}\tPage View\tProduct Page\tApp Store search\tTap\tiPhone\tiOS 18\tUS\t4\t3\n".encode()
        )
        points = _parse(discovery, "Apple Analytics", "discovery")
        self.assertEqual(
            {(p["metric"], p["value"]) for p in points},
            {("impressions", 8), ("productPageViews", 4)},
        )
        crashes = gzip.compress(
            f"Date\tApp Name\tApp Apple Identifier\tApp Version\tDevice\tPlatform Version\tCrashes\tUnique Devices\n2026-12-01\tVeil\t{APP}\t1.0\tiPhone\tiOS 18\t5\t4\n".encode()
        )
        self.assertEqual(
            _parse(crashes, "Apple Analytics", "crashes")[0]["metric"], "crashes"
        )

    def test_business_view_contains_only_allowlisted_aggregate_fields(self):
        client = Client()
        refresh(self.db, client)
        state = get(self.db, KEY, {})
        self.assertNotIn("checkpoints", business(self.db))
        self.assertTrue(business(self.db)["sources"])
        self.assertNotIn("raw", str(state).lower())


if __name__ == "__main__":
    unittest.main()
