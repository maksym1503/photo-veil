"""Read-only App Store observations and strict local aggregate report imports."""

import csv
import datetime as dt
import gzip
import io
import json
import re
from pathlib import Path
import subprocess

from memory import append, records, store_signal, signals

APP = "6822230720"
SOURCE = "Apple"
MAX_REPORT_BYTES = 20 * 1024 * 1024

# Only aggregate columns are admitted. Unknown columns fail closed, so a report
# containing subscriber, customer, device, or other row-level identifiers is never read.
ALLOWED_HEADERS = {
    "Date",
    "App Name",
    "App Apple Identifier",
    "Apple Identifier",
    "SKU",
    "Title",
    "Version",
    "Provider",
    "Provider Country",
    "Developer",
    "Product Type Identifier",
    "Download Type",
    "Source Type",
    "Platform",
    "Territory",
    "Country Code",
    "Platform Version",
    "Counts",
    "Units",
    "Impressions",
    "Product Page Views",
    "Downloads",
    "App Units",
    "Units",
    "Installations",
    "Crashes",
    "Purchases",
    "Subscriptions",
    "Subscription Starts",
    "Trial Starts",
    "Trial Conversions",
    "Paid Renewals",
    "Renewals",
    "Cancellations",
    "Sales (USD)",
    "Sales in USD",
    "Conversion Rate",
    "Developer Proceeds (USD)",
    "Proceeds (USD)",
    "Proceeds in USD",
    "Currency of Proceeds",
    "Developer Proceeds",
    "Customer Currency",
    "Parent Identifier",
    "Promo Code",
    "Subscription",
    "Begin Date",
    "End Date",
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
    "Subscription Starts": "trialStarts",
    "Trial Starts": "trialStarts",
    "Trial Conversions": "trialConversions",
    "Paid Renewals": "renewals",
    "Renewals": "renewals",
    "Cancellations": "cancellations",
    "Sales (USD)": "revenueUSD",
    "Sales in USD": "revenueUSD",
    "Developer Proceeds (USD)": "proceedsUSD",
    "Developer Proceeds": "proceedsUSD",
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
        env={**__import__("os").environ, "GH_PROMPT_DISABLED": "1"},
    )
    if result.returncode:
        detail = result.stderr.decode("utf-8", "replace").lower()
        if "api key in use does not allow this request" in detail:
            raise PermissionError("analytics request permission denied")
        raise ValueError("Apple read failed")
    if len(result.stdout) > 2_000_000:
        raise ValueError("Apple read failed")
    return json.loads(result.stdout)


def sync_apple(db):
    """Refresh public listing data and report-request availability using read-only ASC calls."""
    batch = []
    for name, args in (
        ("applePublic", ("asc", "apps", "public", "view", "--app", APP)),
        ("appleAnalytics", ("asc", "analytics", "requests", "--app", APP)),
    ):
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
            elif not isinstance(data.get("data"), list):
                raise ValueError("unexpected report response")
            if name == "appleAnalytics":
                data = {"count": len(data["data"])}
            batch.append((name, data, None))
        except PermissionError:
            batch.append(
                (name, None, "API key does not allow analytics report requests")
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


def import_report(db, path):
    """Import only supported aggregate daily columns, discarding source rows after summing."""
    reader, headers = _read_report(path)
    date_key = "Date" if "Date" in headers else "Begin Date"
    chosen = [h for h in headers if h in METRIC_COLUMNS]
    if "Units" in headers and "Product Type Identifier" in headers:
        chosen.append("Units")
    if "Counts" in headers and "Download Type" in headers:
        chosen.append("Counts")
    if not chosen:
        raise ValueError("No supported aggregate metric column found")
    sums = {}
    unknown = set()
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
            row.get("App Apple Identifier") or row.get("Apple Identifier") or ""
        ).strip()
        app_name = (row.get("App Name") or row.get("Title") or "").strip()
        if {"App Apple Identifier", "Apple Identifier"} & headers and not app_id:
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
            day = dt.date.fromisoformat(raw_day[:10]).isoformat()
        except ValueError as exc:
            raise ValueError("Invalid or missing daily date") from exc
        if "End Date" in headers:
            try:
                end_day = dt.date.fromisoformat(
                    (row.get("End Date") or "")[:10]
                ).isoformat()
            except ValueError as exc:
                raise ValueError("Invalid report end date") from exc
            if end_day != day:
                raise ValueError("Only daily Apple reports are supported")
        for col in chosen:
            metric = (
                "downloads"
                if col == "Counts"
                else "appUnits" if col == "Units" else METRIC_COLUMNS[col]
            )
            if (
                col == "Units"
                and (row.get("Product Type Identifier") or "").strip() != "1"
            ):
                continue
            if col == "Counts":
                kind = (row.get("Download Type") or "").strip().casefold()
                if kind not in {"first-time download", "redownload", "download"}:
                    continue
            territory = (row.get("Territory") or row.get("Country Code") or "").strip()
            if territory and not re.fullmatch("[A-Z]{2,3}", territory):
                raise ValueError("Invalid territory")
            source = f"{SOURCE}/{territory}" if territory else SOURCE
            key = (metric, day, source)
            proceeds_currency = (
                (row.get("Currency of Proceeds") or "USD").strip().upper()
            )
            if metric in {"revenueUSD", "proceedsUSD"} and proceeds_currency != "USD":
                unknown.add(key)
                continue
            value = (row.get(col) or "").strip()
            if not value:
                unknown.add(
                    key
                )  # Suppression invalidates this entire date/metric group.
                continue
            try:
                number = float(value.strip().removesuffix("%").replace(",", ""))
            except ValueError as exc:
                raise ValueError("Invalid aggregate metric value") from exc
            if not number >= 0 or number > (
                100 if metric == "conversionRate" else 1e15
            ):
                raise ValueError("Invalid aggregate metric value")
            if metric == "conversionRate" and key in sums:
                raise ValueError("Supply one conversion rate per day and territory")
            sums[key] = sums.get(key, 0) + number
    for key in unknown:
        sums.pop(key, None)
    # Append corrections. Historical observations remain available; snapshots select the latest point.
    for (metric, day, source), value in sorted(sums.items()):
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
    releases = []
    today = dt.date.today()
    for release in {r["id"]: r for r in records(db, "release")}.values():
        launch = dt.date.fromisoformat(release["date"])
        windows = []
        for n in (7, 14, 30):
            before_days = [launch - dt.timedelta(days=i) for i in range(n, 0, -1)]
            after_days = [launch + dt.timedelta(days=i) for i in range(1, n + 1)]
            before_vals = [
                series.get((release["metric"], release["source"], d.isoformat()))
                for d in before_days
            ]
            after_vals = [
                series.get((release["metric"], release["source"], d.isoformat()))
                for d in after_days
            ]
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
                meets_target = (
                    after <= release["goal"]
                    if release["metric"] == "crashes"
                    else after >= release["goal"]
                )
                assessment = (
                    "Observational only"
                    if release["id"].startswith("US-")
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
        "importedMetrics": list(imported.values()),
        "releaseComparisons": releases,
        "limitations": [
            "Apple usage reports include only opted-in users and may omit or perturb small cells.",
            "A missing or suppressed daily value is unknown, never zero.",
            "Comparisons do not establish that a release caused the change.",
        ],
    }
