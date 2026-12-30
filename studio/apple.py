"""Read-only App Store observations and strict local aggregate report imports."""

import csv
import datetime as dt
import gzip
import zlib
import io
import json
import re
from pathlib import Path
import subprocess
import tempfile
import os

from memory import append, records, store_signal, signals

APP = "6822230720"
SOURCE = "Apple"
MAX_REPORT_BYTES = 20 * 1024 * 1024

# Only aggregate columns are admitted. Unknown columns fail closed, so a report
# containing subscriber, customer, device, or other row-level identifiers is never read.
ALLOWED_HEADERS = {
    "Alternate Level",
    "App Apple ID",
    "App Apple Identifier",
    "App Download Date",
    "App Download Type",
    "App ID",
    "App Name",
    "App Purchase Date",
    "App Units",
    "App Version",
    "Apple Identifier",
    "Begin Date",
    "CMB",
    "Cancellations",
    "Category",
    "Client",
    "Client Type",
    "Conversion Rate",
    "Country Code",
    "Country of Sale",
    "Counts",
    "Crashes",
    "Currency of Proceeds",
    "Customer Country",
    "Customer Currency",
    "Customer Price",
    "Date",
    "Developer",
    "Developer Proceeds",
    "Developer Proceeds (USD)",
    "Developer Proceeds (per unit)",
    "Device",
    "Download Type",
    "Downloads",
    "End Date",
    "Event",
    "Event Type",
    "Impressions",
    "Installations",
    "License Type",
    "Marketing Opt-In",
    "OS Version",
    "Offer Type",
    "Order Type",
    "Page Title",
    "Page Type",
    "Paid Renewals",
    "Parent Identifier",
    "Parent SKU",
    "Period",
    "Platform",
    "Platform Version",
    "Pre-Order",
    "Preserved Pricing",
    "Price Level",
    "Proceeds (USD)",
    "Proceeds Reason",
    "Proceeds in USD",
    "Product Page Views",
    "Product Type Identifier",
    "Promo Code",
    "Provider",
    "Provider Country",
    "Purchases",
    "Quantity",
    "Renewals",
    "SKU",
    "Sales (USD)",
    "Sales in USD",
    "Source Info",
    "Source Name",
    "Source Type",
    "Subscription",
    "Subscription Group ID",
    "Subscription Starts",
    "Subscriptions",
    "Supported Platforms",
    "Territory",
    "Title",
    "Total Count",
    "Trial Conversions",
    "Trial Starts",
    "Unique Devices",
    "Units",
    "Version",
}
METRIC_COLUMNS = {
    "Impressions": "impressions",
    "Product Page Views": "productPageViews",
    "Downloads": "downloads",
    "App Units": "appUnits",
    "Installations": "installations",
    "Purchases": "purchases",
    "Crashes": "crashes",
    "Subscriptions": "subscriptions",
    "Subscription Starts": "subscriptionStarts",
    "Trial Starts": "trialStarts",
    "Trial Conversions": "trialConversions",
    "Paid Renewals": "renewals",
    "Renewals": "renewals",
    "Cancellations": "cancellations",
    "Sales (USD)": "revenueUSD",
    "Sales in USD": "revenueUSD",
    "Developer Proceeds (USD)": "proceedsUSD",
    "Proceeds (USD)": "proceedsUSD",
    "Proceeds in USD": "proceedsUSD",
    "Conversion Rate": "conversionRate",
}


def _call(*args):
    result = subprocess.run(
        args,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        timeout=30,
        env={**os.environ, "GH_PROMPT_DISABLED": "1"},
    )
    if result.returncode:
        detail = result.stderr.decode("utf-8", "replace").lower()
        if "api key in use does not allow this request" in detail:
            raise PermissionError("analytics request permission denied")
        raise ValueError("Apple read failed")
    if len(result.stdout) > 2_000_000:
        raise ValueError("Apple read failed")
    return json.loads(result.stdout)


def sales(db):
    """Use only the configured vendor and the daily aggregate sales summary."""
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "sales.tsv.gz"
        res = subprocess.run(
            [
                "asc",
                "analytics",
                "sales",
                "--type",
                "SALES",
                "--subtype",
                "SUMMARY",
                "--frequency",
                "DAILY",
                "--allow-missing",
                "--output",
                str(path),
            ],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=35,
        )
        if res.returncode:
            if b"--vendor is required" in res.stderr:
                return None, "Vendor number not configured"
            return None, "Sales summary unavailable"
        if not path.exists():
            return None, "No summary delivered"
        return import_report(db, path), None


def sync_apple(db, reporting=False):
    """Refresh public listing data and report-request availability using read-only ASC calls."""
    batch = []
    try:
        db.execute("SAVEPOINT daily_summary")
        result, error = (None, None) if reporting else sales(db)
        db.execute("RELEASE daily_summary")
        if not reporting:
            batch.append(("appleSales", result, error))
    except (
        ValueError,
        OSError,
        EOFError,
        csv.Error,
        zlib.error,
        subprocess.SubprocessError,
    ):
        db.execute("ROLLBACK TO daily_summary")
        db.execute("RELEASE daily_summary")
        batch.append(("appleSales", None, "No supported daily summary"))
    for name, args in (
        ("applePerformance", ("asc", "performance", "metrics", "list", "--app", APP)),
        ("applePublic", ("asc", "apps", "public", "view", "--app", APP)),
        ("appleAnalytics", ("asc", "analytics", "requests", "--app", APP)),
    ):
        if reporting and name == "appleAnalytics":
            continue
        try:
            data = _call(*args)
            if name == "applePublic":
                # Public listing fields only; omit description and all free-form text.
                data = {
                    k: data.get(k)
                    for k in (
                        "appId",
                        "country",
                        "version",
                        "averageRating",
                        "ratingCount",
                        "currentVersionRating",
                        "currentVersionCount",
                        "releaseDate",
                        "currentVersionReleaseDate",
                    )
                    if data.get(k) is not None
                }
            elif name == "applePerformance":
                rows = data["productData"]
                if not isinstance(rows, list):
                    raise ValueError("Invalid performance response")
                data = {
                    "series": len(rows),
                    "regressions": (
                        len(data["insights"]["regressions"]) if rows else None
                    ),
                }
            elif not isinstance(data.get("data"), list):
                raise ValueError("unexpected report response")
            if name == "appleAnalytics":
                data = {"count": len(data["data"])}
            batch.append((name, data, None))
        except PermissionError:
            batch.append(
                (
                    name,
                    None,
                    (
                        "API key does not allow analytics report requests"
                        if name == "appleAnalytics"
                        else "Request permission unavailable"
                    ),
                )
            )
        except (ValueError, TypeError, OSError, KeyError, subprocess.SubprocessError):
            batch.append(
                (
                    name,
                    None,
                    (
                        "Apple report request unavailable"
                        if name == "appleAnalytics"
                        else "Public listing unavailable"
                    ),
                )
            )
    for name, data, error in batch:
        store_signal(db, name, data, error)
    return apple_snapshot(db)


def _read_report(path):
    file = Path(path)
    if (
        file.is_symlink()
        or not file.is_file()
        or file.stat().st_size > MAX_REPORT_BYTES
    ):
        raise ValueError("Report must be a regular local file under 20 MB")
    raw = file.read_bytes()
    if file.suffix.lower() == ".gz":
        with gzip.open(io.BytesIO(raw)) as stream:
            raw = stream.read(MAX_REPORT_BYTES + 1)
    if len(raw) > MAX_REPORT_BYTES:
        raise ValueError("Expanded report exceeds 20 MB")
    text = raw.decode("utf-8-sig")
    if not text.splitlines():
        raise ValueError("Apple report is empty")
    dialect = "\t" if "\t" in text.splitlines()[0] else ","
    reader = csv.DictReader(io.StringIO(text), delimiter=dialect)
    headers = reader.fieldnames or []
    if (
        not headers
        or len(headers) != len(set(headers))
        or set(headers) - ALLOWED_HEADERS
    ):
        raise ValueError("Unsupported or non-aggregate Apple report columns")
    if not ({"Date", "Begin Date"} & set(headers)):
        raise ValueError("Apple report needs a daily Date column")
    return reader, set(headers)


def _date(value):
    for fmt in ("%Y-%m-%d", "%m/%d/%Y"):
        try:
            return dt.datetime.strptime(value, fmt).date().isoformat()
        except ValueError:
            pass
    raise ValueError("Invalid date")


def import_report(db, path):
    """Import only supported aggregate daily columns, discarding source rows after summing."""
    reader, headers = _read_report(path)
    date_key = "Date" if "Date" in headers else "Begin Date"
    chosen = [h for h in headers if h in METRIC_COLUMNS]
    if "Units" in headers and "Product Type Identifier" in headers:
        chosen.append("Units")
    per_unit = next(
        (
            h
            for h in ("Developer Proceeds", "Developer Proceeds (per unit)")
            if h in headers
        ),
        None,
    )
    if per_unit:
        if "Units" not in headers:
            raise ValueError("Per-unit proceeds need the daily Units column")
        chosen.append(per_unit)
    if "Counts" in headers and {"Download Type", "Event", "Event Type"} & headers:
        chosen.append("Counts")
    aliases = [
        METRIC_COLUMNS.get(
            h,
            (
                "downloads"
                if h == "Counts"
                else "appUnits" if h == "Units" else "proceedsUSD"
            ),
        )
        for h in chosen
    ]
    if (
        "Counts" in chosen
        and {"Impressions", "Product Page Views", "Downloads"} & headers
    ):
        raise ValueError("Overlapping event counts and totals")
    if len(set(aliases)) != len(aliases):
        raise ValueError("Conflicting metric columns")
    if per_unit and "Currency of Proceeds" not in headers:
        raise ValueError("Per-unit proceeds need an explicit currency")
    if not chosen:
        raise ValueError("No supported aggregate metric column found")
    sums = {}
    unknown = set()
    touched = set()
    refunds = {
        "appUnits": "appUnitRefunds",
        "purchases": "purchaseRefunds",
        "revenueUSD": "refundsUSD",
        "proceedsUSD": "proceedsRefundsUSD",
    }
    seen_rows = set()
    rows = 0
    for row in reader:
        rows += 1
        if rows > 500_000:
            raise ValueError("Report has too many rows")
        if None in row or any(row.get(h) is None for h in headers):
            raise ValueError("Malformed Apple report row")
        fingerprint = tuple((h, (row.get(h) or "").strip()) for h in sorted(headers))
        if fingerprint in seen_rows:
            raise ValueError("Duplicate report row")
        seen_rows.add(fingerprint)
        app_id = (
            row.get("App Apple Identifier")
            or row.get("App Apple ID")
            or row.get("App ID")
            or row.get("Apple Identifier")
            or ""
        ).strip()
        app_name = (row.get("App Name") or row.get("Title") or "").strip()
        if {
            "App Apple Identifier",
            "Apple Identifier",
            "App Apple ID",
            "App ID",
        } & headers and not app_id:
            raise ValueError("Missing app identifier")
        if app_id and app_id != APP:
            continue
        if not app_id and app_name.casefold() not in {
            "veil",
            "blur, watermark & metadata",
        }:
            raise ValueError("Cannot verify report belongs to Veil")
        raw_day = (row.get(date_key) or "").strip()
        try:
            day = _date(raw_day)
        except ValueError:
            raise ValueError("Invalid or missing daily date") from None
        if "End Date" in headers:
            try:
                end_day = _date((row.get("End Date") or "").strip())
            except ValueError:
                raise ValueError("Invalid report end date") from None
            if end_day != day:
                raise ValueError("Only daily Apple reports are supported")
        for col in chosen:
            metric = (
                "downloads"
                if col == "Counts"
                else (
                    "appUnits"
                    if col == "Units"
                    else "proceedsUSD" if col == per_unit else METRIC_COLUMNS[col]
                )
            )
            product_type = (row.get("Product Type Identifier") or "").strip().upper()
            if col == "Units" and product_type not in {
                "1",
                "1F",
                "1T",
                "1E",
                "1EP",
                "1EU",
                "F1",
            }:
                continue
            if col == "Counts":
                kind = (
                    (
                        row.get("Event")
                        or row.get("Event Type")
                        or row.get("Download Type")
                        or ""
                    )
                    .strip()
                    .casefold()
                )
                metric = {
                    "impression": "impressions",
                    "page view": "productPageViews",
                    "product page view": "productPageViews",
                    "first-time download": "downloads",
                    "redownload": "downloads",
                    "download": "downloads",
                }.get(kind)
                if not metric:
                    continue
            territory = (row.get("Territory") or row.get("Country Code") or "").strip()
            if territory and not re.fullmatch("[A-Z]{2,3}", territory):
                raise ValueError("Invalid territory")
            source = f"{SOURCE}/{territory}" if territory else SOURCE
            key = (metric, day, source)
            if metric in refunds:
                touched.update((key, (refunds[metric], day, source)))
            proceeds_currency = row.get("Currency of Proceeds", "USD").strip().upper()
            if metric in {"revenueUSD", "proceedsUSD"} and proceeds_currency != "USD":
                unknown.add(key)
                continue
            value = (row.get(col) or "").strip()
            try:
                if col == per_unit:
                    units = (row.get("Units") or "").strip()
                    if not value or not units:
                        unknown.update(
                            {
                                ("proceedsUSD", day, source),
                                ("proceedsRefundsUSD", day, source),
                            }
                        )
                        continue
                    number = float(value.replace(",", "")) * float(
                        units.replace(",", "")
                    )
                    if number < 0:
                        metric, number = "proceedsRefundsUSD", abs(number)
                    key = (metric, day, source)
                else:
                    if not value:
                        unknown.add(key)
                        continue
                    number = float(value.removesuffix("%").replace(",", ""))
            except ValueError:
                raise ValueError("Invalid aggregate metric value") from None
            if metric in {"revenueUSD", "proceedsUSD"} and number < 0:
                metric = (
                    "refundsUSD" if metric == "revenueUSD" else "proceedsRefundsUSD"
                )
                number = abs(number)
                key = (metric, day, source)
            elif metric == "appUnits" and number < 0:
                metric, number = "appUnitRefunds", abs(number)
                key = (metric, day, source)
            elif metric == "purchases" and number < 0:
                metric, number = "purchaseRefunds", abs(number)
                key = (metric, day, source)
            if not number >= 0 or number > (
                100 if metric == "conversionRate" else 1e15
            ):
                raise ValueError("Invalid aggregate metric value")
            if metric == "conversionRate" and key in sums:
                raise ValueError("Supply one conversion rate per day and territory")
            sums[key] = sums.get(key, 0) + number
    for metric, day, source in list(unknown):
        if metric in refunds:
            unknown.add((refunds[metric], day, source))
    unknown.update(touched - sums.keys())
    for key in unknown:
        sums.pop(key, None)
    # Append corrections. Historical observations remain available; snapshots select the latest point.
    latest = {
        (p["metric"], p["date"], p["source"]): p["value"] for p in records(db, "metric")
    }
    # Corrections can suppress an earlier total. A missing point clears that total.
    for key in unknown:
        if latest.get(key) is not None:
            metric, day, source = key
            append(
                db, "metric", dict(date=day, metric=metric, source=source, value=None)
            )
    for (metric, day, source), value in sorted(sums.items()):
        if latest.get((metric, day, source)) == value:
            continue
        append(
            db,
            "metric",
            {"date": day, "metric": metric, "value": value, "source": source},
        )
    return {
        "source": SOURCE,
        "rowsRead": rows,
        "pointsImported": len(sums),
        "metrics": sorted({k[0] for k in sums}),
        "days": sorted({k[1] for k in sums}),
    }


def apple_snapshot(db):
    """Return privacy-safe, UI-ready Apple status and release-window comparisons."""
    current = signals(db)
    data = current.get("applePublic", {}).get("data") or {}
    requests = current.get("appleAnalytics", {})
    series = {}
    for point in records(db, "metric"):
        series[(point["metric"], point["source"], point["date"])] = point["value"]
    imported = {}
    for point in records(db, "metric"):
        if point["source"] == SOURCE or point["source"].startswith(SOURCE + "/"):
            imported[(point["metric"], point["source"], point["date"])] = point
    # Only one daily dataset may cover a release window. Do not mix a manual
    # export with an incomplete provider series or count overlapping requests.
    from reporting import business

    daily = {}
    for p in business(db)["points"]:
        if p["source"] != "Apple Analytics" or p["unit"] != "count":
            continue
        key = (p["metric"], p["date"])
        if p["value"] is None or daily.get(key, 0) is None:
            daily[key] = None
        else:
            daily[key] = daily.get(key, 0) + p["value"]
    for (metric, day), value in list(daily.items()):
        if metric == "firstTimeDownloads" and ("downloads", day) not in daily:
            repeat = daily.get(("redownloads", day))
            if value is not None and repeat is not None:
                daily[("downloads", day)] = value + repeat
    releases = []
    today = dt.date.today()
    for release in {r["id"]: r for r in records(db, "release")}.values():
        launch = dt.date.fromisoformat(release["date"])
        windows = []
        use_reports = release["source"] == "Apple" and any(
            k == release["metric"] for k, _ in daily
        )

        def observation(day):
            if use_reports:
                return daily.get((release["metric"], day.isoformat()))
            return series.get((release["metric"], release["source"], day.isoformat()))

        for n in (7, 14, 30):
            before_days = [launch - dt.timedelta(days=i) for i in range(n, 0, -1)]
            after_days = [launch + dt.timedelta(days=i) for i in range(1, n + 1)]
            before_vals = [observation(d) for d in before_days]
            after_vals = [observation(d) for d in after_days]
            before_complete = all(v is not None for v in before_vals)
            after_complete = all(v is not None for v in after_vals)
            combine = (
                (lambda values: sum(values) / len(values))
                if release["metric"] == "conversionRate"
                else sum
            )
            before = combine(before_vals) if before_complete else None
            after_ready = today > launch + dt.timedelta(days=n)
            after = combine(after_vals) if after_ready and after_complete else None
            complete = before is not None and after is not None
            if complete:
                meets_target = release["goal"] is not None and (
                    after <= release["goal"]
                    if release["metric"] == "crashes"
                    else after >= release["goal"]
                )
                assessment = (
                    "Observational only"
                    if release["goal"] is None
                    else (
                        "Target met; keep under observation"
                        if meets_target
                        else "Target missed; investigate"
                    )
                )
            else:
                assessment = "Incomplete"
            windows.append(
                {
                    "days": n,
                    "before": before,
                    "after": after,
                    "beforeCoverage": sum(v is not None for v in before_vals),
                    "afterCoverage": (
                        sum(v is not None for v in after_vals) if after_ready else 0
                    ),
                    "delta": after - before if complete else None,
                    "assessment": assessment,
                }
            )
        releases.append(
            {
                **release,
                "windows": windows,
                "coverageSource": (
                    "Apple Analytics" if use_reports else release["source"]
                ),
                "limitations": "Observational comparison; traffic mix, seasonality, concurrent changes, Apple opt-in/thresholding, and report corrections can explain differences.",
            }
        )
    return {
        "appId": APP,
        "listing": data or None,
        "listingStatus": "available" if data else "unknown",
        "analyticsReports": {
            "status": (
                "available"
                if requests.get("data") and not requests.get("error")
                else "unavailable" if requests.get("error") else "unknown"
            ),
            "requestCount": (
                (requests.get("data") or {}).get("count")
                if not requests.get("error")
                else None
            ),
            "error": requests.get("error"),
            "lastAttempt": requests.get("attempted"),
        },
        "importedMetrics": [m for m in imported.values() if m["value"] is not None],
        "releaseComparisons": releases,
        "limitations": [
            "Apple usage reports include only opted-in users and may omit or perturb small cells.",
            "A missing or suppressed daily value is unknown, never zero.",
            "Comparisons do not establish that a release caused the change.",
        ],
    }
