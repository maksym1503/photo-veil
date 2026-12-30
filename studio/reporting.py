"""Bounded ingestion of aggregate Apple App Store Connect reports.

Only explicitly recognized aggregate fields are retained. The module stores
normalized points and instance checkpoints in the existing private config table;
provider payloads, segment URLs, and row identifiers are never persisted.
"""

from __future__ import annotations

import csv
import datetime as dt
import hashlib
import gzip
import io
import json
import math
import zlib

from actions import get, put
from apple import APP
from memory import now

KEY = "appleReportingV1"
MAX_STORED_POINTS = 100_000
MAX_SEGMENT_BYTES = 20 * 1024 * 1024
MAX_TOTAL_BYTES = 48 * 1024 * 1024
MAX_SEGMENTS_PER_REFRESH = 12
MAX_REQUESTS = 12
MAX_REPORTS_PER_REQUEST = 30
MAX_INSTANCES_PER_REPORT = 5000
RECENT_DAYS = 14
BACKFILL_INSTANCES = 2
SALES_DAILY_LOOKBACK = 7

# Header allow-list is deliberately narrow. A report that mixes in an
# unrecognized field (including a customer, device, or subscriber identifier)
# is rejected as a whole before values are stored.
DATE_HEADERS = ("Date", "Event Date", "Start Date", "Begin Date", "Day")
APP_HEADERS = ("App Apple Identifier", "App Apple ID", "Apple Identifier", "App ID")
DIMENSIONS = {
    "Territory": "territory",
    "Country Code": "territory",
    "Country of Sale": "territory",
    "Platform": "platform",
    "Device": "device",
    "App Version": "appVersion",
    "Platform Version": "platformVersion",
    "Product Type": "productType",
    "Purchase Type": "purchaseType",
    "Event": "event",
    "Event Type": "event",
    "Offer Type": "offerType",
    "Subscription Offer Type": "offerType",
    "Page Type": "pageType",
    "Source Type": "sourceType",
    "Engagement Type": "engagementType",
    "Country": "territory",
    "Content Name": "product",
}
METRIC_HEADERS = {
    "Impressions": ("impressions", "count"),
    "Product Page Views": ("productPageViews", "count"),
    "First-Time Downloads": ("firstTimeDownloads", "count"),
    "First Time Downloads": ("firstTimeDownloads", "count"),
    "Redownloads": ("redownloads", "count"),
    "Downloads": ("downloads", "count"),
    "Conversion Rate": ("conversionRate", "percent"),
    "Sales": ("sales", "currency"),
    "Sales (USD)": ("sales", "USD"),
    "Sales in USD": ("sales", "USD"),
    "Developer Proceeds": ("proceeds", "currency"),
    "Developer Proceeds (USD)": ("proceeds", "USD"),
    "Proceeds": ("proceeds", "currency"),
    "Proceeds (USD)": ("proceeds", "USD"),
    "Proceeds in USD": ("proceeds", "USD"),
    "Trial Starts": ("trialStarts", "count"),
    "Trial Conversions": ("trialConversions", "count"),
    "Active Subscriptions": ("activeSubscriptions", "count"),
    "Subscriptions": ("activeSubscriptions", "count"),
    "Renewals": ("renewals", "count"),
    "Paid Renewals": ("renewals", "count"),
    "Cancellations": ("cancellations", "count"),
    "Crashes": ("crashes", "count"),
    "Retention": ("retention", "percent"),
    "MRR": ("MRR", "currency"),
    "App Units": ("appUnits", "count"),
    "Purchases": ("purchases", "count"),
    "Active Standard Price Subscriptions": ("activeSubscriptions", "count"),
    "Active Pay Up Front Introductory Offer Subscriptions": (
        "activeSubscriptions",
        "count",
    ),
    "Active Pay as You Go Introductory Offer Subscriptions": (
        "activeSubscriptions",
        "count",
    ),
    "Pay Up Front Promotional Offer Subscriptions": ("activeSubscriptions", "count"),
    "Pay As You Go Promotional Offer Subscriptions": ("activeSubscriptions", "count"),
    "Pay Up Front Offer Code Subscriptions": ("activeSubscriptions", "count"),
    "Pay As You Go Offer Code Subscriptions": ("activeSubscriptions", "count"),
    "Pay Up Front Win-Back Offers": ("activeSubscriptions", "count"),
    "Pay As You Go Win-Back Offers": ("activeSubscriptions", "count"),
    "Active Pay Up Front Subscriptions": ("activeSubscriptions", "count"),
    "Active Pay As You Go Subscriptions": ("activeSubscriptions", "count"),
    "Sessions": ("sessions", "count"),
}
ALLOWED_HEADERS = (
    set(DATE_HEADERS)
    | set(APP_HEADERS)
    | set(DIMENSIONS)
    | set(METRIC_HEADERS)
    | {
        "End Date",
        "Currency",
        "Customer Currency",
        "Currency of Proceeds",
        "Provider",
        "Provider Country",
        "App Name",
        "Title",
        "SKU",
        "Download Type",
        "Product Type Identifier",
        "Order Type",
        "Download Type",
        "Source Type",
        "Source Name",
        "Subscription",
        "Period",
        "Version",
        "Category",
        "Report Date",
        "Processing Date",
        "Report Type",
        "Customer Price",
        "Developer Proceeds (per unit)",
        "Unique Devices",
        "Total Count",
        "Unique Counts",
        "Units",
        "Counts",
        "Developer",
        "Promo Code",
        "CMB",
        "Supported Platforms",
        "Proceeds Reason",
        "Preserved Pricing",
        "Client",
        "Apple Sales Org",
        "Parent Identifier",
        "Platform Version",
        "App Download Date",
        "Total Session Duration",
        "Subscription Name",
        "Subscription Apple ID",
        "Subscription Group ID",
        "Standard Subscription Duration",
        "Subscription Offer Name",
        "Promotional Offer ID",
        "Proceeds Currency",
        "State",
        "Active Standard Price Subscriptions",
        "Active Free Trial Introductory Offer Subscriptions",
        "Active Pay Up Front Introductory Offer Subscriptions",
        "Active Pay as You Go Introductory Offer Subscriptions",
        "Free Trial Promotional Offer Subscriptions",
        "Pay Up Front Promotional Offer Subscriptions",
        "Pay As You Go Promotional Offer Subscriptions",
        "Free Trial Offer Code Subscriptions",
        "Pay Up Front Offer Code Subscriptions",
        "Pay As You Go Offer Code Subscriptions",
        "Marketing Opt-Ins",
        "Billing Retry",
        "Grace Period",
        "Subscribers",
        "Free Trial Win-Back Offers",
        "Pay Up Front Win-Back Offers",
        "Pay As You Go Win-Back Offers",
        "Subscription Offer Duration",
        "Marketing Opt-In",
        "Marketing Opt-In Duration",
        "Consecutive Paid Periods",
        "Original Start Date",
        "Previous Subscription Name",
        "Previous Subscription Apple ID",
        "Days Before Canceling",
        "Cancellation Reason",
        "Days Canceled",
        "Quantity",
        "Paid Service Days Recovered",
        "Introductory Price Type",
        "Introductory Price Duration",
        "Start Date",
        "Partner Share",
        "Extended Partner Share",
        "Partner Share Currency",
        "Vendor Name",
        "Vendor Identifier",
        "UPC",
        "ISRC / ISBN",
        "ISAN / Other Identifier",
        "Sale or Return",
        "Artist / Show / Developer / Author",
        "Label / Studio / Network / Developer / Publisher",
        "Grid",
        "Pre-order Flag",
        "Region",
        "Sessions",
        "Developer Name",
        "ISRC/ISBN",
        "Label / Studio / Network",
        "App Apple ID",
        "Content Name",
        "Content Apple Identifier",
        "Item Name",
        "Item Identifier",
        "Display Name",
        "Payment Method",
        "Pre-Order",
        "Paying Users",
    }
)
SUBSCRIPTION_EVENT_METRICS = {
    "trial start": "trialStarts",
    "trial starts": "trialStarts",
    "trial conversion": "trialConversions",
    "trial conversions": "trialConversions",
    "conversion to paid": "trialConversions",
    "paid conversion": "trialConversions",
    "paid renewal": "renewals",
    "renewal": "renewals",
    "renewals": "renewals",
    "cancellation": "cancellations",
    "cancellations": "cancellations",
    "voluntary churn": "cancellations",
    "involuntary churn": "cancellations",
}
DISCOVERY_EVENT_METRICS = {"impression": "impressions", "page view": "productPageViews"}
REPORT_NAMES = {
    "App Downloads Standard": "downloads",
    "App Crashes": "crashes",
    "App Store Discovery and Engagement Standard": "discovery",
    "App Sessions Standard": "sessions",
    "App Store Purchases Standard": "purchases",
}


def _data(response, what):
    if not isinstance(response, dict) or not isinstance(response.get("data"), list):
        raise ValueError(f"Invalid Apple {what} response")
    return response["data"]


def _attrs(item, what):
    if not isinstance(item, dict) or not isinstance(item.get("id"), str):
        raise ValueError(f"Invalid Apple {what} resource")
    attrs = item.get("attributes", {})
    if not isinstance(attrs, dict):
        raise ValueError(f"Invalid Apple {what} attributes")
    return item["id"], attrs


def _relationship_id(item, key):
    relationships = item.get("relationships", {})
    rel = relationships.get(key, {}) if isinstance(relationships, dict) else {}
    data = rel.get("data") if isinstance(rel, dict) else None
    return data.get("id") if isinstance(data, dict) else None


def _app_is_veil(item):
    app_id = _relationship_id(item, "app")
    if app_id is not None:
        return app_id == APP
    attrs = item.get("attributes", {})
    # App-scoped endpoint is authoritative; some fixture/response shapes omit
    # the relationship. Refuse an explicit different app identifier.
    return str(attrs.get("appId", attrs.get("appAppleId", APP))) == APP


def _date(value):
    if not isinstance(value, str):
        raise ValueError("Invalid report date")
    raw = value.strip()
    for candidate in (raw[:10], raw):
        try:
            return dt.date.fromisoformat(candidate).isoformat()
        except ValueError:
            pass
        try:
            return (
                dt.datetime.strptime(candidate, "%Y-%m")
                .date()
                .replace(day=1)
                .isoformat()
            )
        except ValueError:
            pass
        try:
            return dt.datetime.strptime(candidate, "%m/%d/%Y").date().isoformat()
        except ValueError:
            pass
    raise ValueError("Invalid report date")


def _inflate(payload):
    if not isinstance(payload, (bytes, bytearray)) or len(payload) > MAX_SEGMENT_BYTES:
        raise ValueError("Invalid Apple report segment")
    raw = bytes(payload)
    try:
        if raw[:2] == b"\x1f\x8b":
            with gzip.GzipFile(fileobj=io.BytesIO(raw)) as stream:
                raw = stream.read(MAX_SEGMENT_BYTES + 1)
        elif raw[:2] in (b"\x78\x01", b"\x78\x9c", b"\x78\xda"):
            decoder = zlib.decompressobj()
            raw = decoder.decompress(raw, MAX_SEGMENT_BYTES + 1)
            if decoder.unconsumed_tail:
                raise ValueError("Apple report segment too large")
    except (OSError, EOFError, zlib.error) as exc:
        raise ValueError("Invalid Apple report compression") from exc
    if len(raw) > MAX_SEGMENT_BYTES:
        raise ValueError("Apple report segment too large")
    return raw


def _parse(payload, source, origin, known_currency=None, default_date=None):
    raw = _inflate(payload)
    try:
        text = raw.decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text, newline=""), delimiter="\t")
        headers = reader.fieldnames
        if not headers or len(headers) != len(set(headers)):
            raise ValueError("Invalid Apple report headers")
        unsupported = set(headers) - ALLOWED_HEADERS
        if unsupported:
            raise ValueError("Unsupported Apple report columns")
        metrics = [h for h in headers if h in METRIC_HEADERS]
        if origin == "downloads" and "Counts" in headers:
            metrics.append("Counts")
        if origin == "crashes" and "Counts" in headers:
            metrics.append("Counts")
        if origin == "SUBSCRIPTION_EVENT" and "Counts" in headers:
            metrics.append("Counts")
        if origin == "SUBSCRIPTION_EVENT" and "Quantity" in headers:
            metrics.append("Quantity")
        if origin == "discovery" and "Counts" in headers:
            metrics.append("Counts")
        if origin == "FINANCE":
            metrics.extend(
                h for h in ("Customer Price", "Extended Partner Share") if h in headers
            )
        if not metrics:
            return []
        date_key = (
            "End Date"
            if origin.endswith(("_WEEKLY", "_MONTHLY")) and "End Date" in headers
            else next((h for h in DATE_HEADERS if h in headers), None)
        )
        if date_key is None:
            # Summary reports use Begin Date; keep the explicit fallback for
            # vendor report variants that use only End Date.
            date_key = "End Date" if "End Date" in headers else None
        if date_key is None and default_date is None:
            raise ValueError("Apple report has no date column")
        app_key = next((h for h in APP_HEADERS if h in headers), None)
        strict_app = origin.startswith("SALES") or origin in {
            "SUBSCRIPTION",
            "SUBSCRIPTION_EVENT",
            "FINANCE",
        }
        if strict_app and app_key is None:
            raise ValueError("Sales report has no app identifier")
        dimension_keys = [(h, DIMENSIONS[h]) for h in headers if h in DIMENSIONS]
        totals = {}
        for row in reader:
            if None in row or not any(v not in (None, "") for v in row.values()):
                continue
            if any(row.get(header) is None for header in headers):
                raise ValueError("Malformed Apple report row")
            if app_key:
                app_value = (row.get(app_key) or "").strip()
                if strict_app and not app_value:
                    continue
                if app_value not in (None, "", APP):
                    continue
            day = _date(row.get(date_key) if date_key else default_date)
            dimensions = []
            for header, dimension in dimension_keys:
                value = (row.get(header) or "").strip()
                if value:
                    if len(value) > 80 or any(ord(char) < 32 for char in value):
                        raise ValueError("Invalid Apple report dimension")
                    dimensions.append((dimension, value))
            if origin == "downloads":
                download_type = (row.get("Download Type") or "").strip()
                normalized_type = download_type.casefold()
                if normalized_type and normalized_type not in {
                    "first-time download",
                    "first time download",
                    "redownload",
                    "download",
                }:
                    continue
                metric = (
                    "redownloads"
                    if normalized_type == "redownload"
                    else (
                        "firstTimeDownloads"
                        if normalized_type
                        in {"first-time download", "first time download"}
                        else "downloads"
                    )
                )
                metric_headers = (
                    ["Counts"]
                    if "Counts" in headers
                    else ["Downloads"] if "Downloads" in headers else []
                )
            elif origin == "crashes" and "Counts" in headers:
                metric = "crashes"
                metric_headers = ["Counts"]
            elif origin == "crashes" and "Crashes" in headers:
                metric = "crashes"
                metric_headers = ["Crashes"]
            elif origin == "SUBSCRIPTION_EVENT":
                metric = _subscription_event_metric(row)
                count_header = "Quantity" if "Quantity" in headers else "Counts"
                metric_headers = (
                    [count_header] if metric and count_header in headers else []
                )
            elif origin == "discovery" and "Counts" in headers:
                event = (row.get("Event") or "").strip().casefold()
                metric = DISCOVERY_EVENT_METRICS.get(event)
                metric_headers = ["Counts"] if metric else []
            else:
                metric = None
                metric_headers = metrics
            for header in metric_headers:
                if origin.startswith("SALES") and header in {
                    "Developer Proceeds",
                    "Developer Proceeds (per unit)",
                }:
                    continue
                if origin == "SUBSCRIPTION" and header in {
                    "Developer Proceeds",
                    "Developer Proceeds (per unit)",
                }:
                    continue
                if origin == "FINANCE" and header in {
                    "Customer Price",
                    "Extended Partner Share",
                }:
                    metric = "sales" if header == "Customer Price" else "proceeds"
                    default_metric = metric
                    default_unit = "count"
                    unit = (
                        row.get("Customer Currency")
                        if header == "Customer Price"
                        else row.get("Partner Share Currency") or ""
                    ).strip()
                    if len(unit) != 3 or not unit.isalpha() or not unit.isupper():
                        continue
                elif header not in METRIC_HEADERS:
                    if origin not in {
                        "downloads",
                        "crashes",
                        "SUBSCRIPTION_EVENT",
                        "discovery",
                    }:
                        continue
                    default_metric = metric or "downloads"
                    default_unit = "count"
                    unit = default_unit
                else:
                    default_metric, default_unit = METRIC_HEADERS[header]
                    unit = default_unit
                row_metric = metric or default_metric
                currency = (
                    row.get("Currency")
                    or row.get("Customer Currency")
                    or row.get("Currency of Proceeds")
                    or row.get("Proceeds Currency")
                    or known_currency
                    or ""
                ).strip()
                if default_unit == "currency":
                    if (
                        len(currency) != 3
                        or not currency.isalpha()
                        or not currency.isupper()
                    ):
                        continue
                    unit = currency
                label = None
                if "Event" in row and row.get("Event"):
                    label = row["Event"].strip()[:80]
                dimension = (
                    ";".join(f"{key}={value}" for key, value in dimensions) or "all"
                )
                key = (day, row_metric, unit, dimension, label)
                value_text = (row.get(header) or "").strip()
                if value_text in ("", "-", "—", "<5", "< 5"):
                    totals[key] = None
                    continue
                try:
                    value = float(value_text.replace(",", ""))
                except ValueError as exc:
                    raise ValueError("Invalid Apple report value") from exc
                if header == "Customer Price" and origin == "FINANCE":
                    quantity = (row.get("Quantity") or "").strip()
                    try:
                        value *= float(quantity.replace(",", ""))
                    except ValueError as exc:
                        raise ValueError("Invalid Apple finance quantity") from exc
                if (
                    origin.startswith("SALES") or origin == "SUBSCRIPTION_EVENT"
                ) and header in {"Developer Proceeds", "Developer Proceeds (per unit)"}:
                    units_text = (row.get("Units") or "").strip()
                    if not units_text:
                        raise ValueError("Per-unit proceeds need Units")
                    try:
                        value *= float(units_text.replace(",", ""))
                    except ValueError as exc:
                        raise ValueError("Invalid Apple report units") from exc
                if not math.isfinite(value) or abs(value) >= 1e15:
                    raise ValueError("Invalid Apple report value")
                if totals.get(key, 0) is not None:
                    totals[key] = totals.get(key, 0.0) + value

            # Sales and Trends reports express price and proceeds per unit.
            # Signed Units preserve refund direction; product classes are kept
            # separate from in-app purchase sales.
            if (
                origin.startswith("SALES")
                and "Units" in row
                and "Product Type Identifier" in row
            ):
                product_type = (
                    (row.get("Product Type Identifier") or "").strip().upper()
                )
                try:
                    units = float((row.get("Units") or "0").replace(",", ""))
                except ValueError as exc:
                    raise ValueError("Invalid Apple report units") from exc
                app_metric = (
                    "appUnits"
                    if product_type in {"1", "1F", "1T"}
                    else "redownloads" if product_type == "7" else None
                )
                sales_dimension = (
                    ";".join(f"{key}={value}" for key, value in dimensions) or "all"
                )
                if app_metric and units:
                    totals[(day, app_metric, "count", sales_dimension, None)] = (
                        totals.get(
                            (day, app_metric, "count", sales_dimension, None), 0.0
                        )
                        + units
                    )
                for header, metric, currency_header in (
                    ("Customer Price", "sales", "Customer Currency"),
                    ("Developer Proceeds", "proceeds", "Currency of Proceeds"),
                ):
                    amount_text = (row.get(header) or "").strip()
                    currency = (row.get(currency_header) or "").strip()
                    if amount_text and len(currency) == 3 and currency.isupper():
                        try:
                            amount = float(amount_text.replace(",", "")) * units
                        except ValueError as exc:
                            raise ValueError("Invalid Apple report money") from exc
                        totals[(day, metric, currency, sales_dimension, None)] = (
                            totals.get(
                                (day, metric, currency, sales_dimension, None), 0.0
                            )
                            + amount
                        )
        points = []
        for (day, metric, unit, dimension, label), value in totals.items():
            if value is not None and (not math.isfinite(value) or abs(value) >= 1e15):
                raise ValueError("Invalid Apple aggregate total")
            point = dict(
                date=day,
                metric=metric,
                value=value,
                unit=unit,
                source=source,
                dimension=dimension,
            )
            if label:
                point["label"] = label
            points.append(point)
        return points
    except (UnicodeDecodeError, csv.Error) as exc:
        raise ValueError("Invalid Apple report text") from exc


def _requests(client):
    response = client.get(f"/v1/apps/{APP}/analyticsReportRequests", {})
    items = _data(response, "report requests")
    if len(items) > MAX_REQUESTS:
        raise ValueError("Too many Apple analytics report requests")
    selected = []
    for item in items:
        request_id, attrs = _attrs(item, "report request")
        if not _app_is_veil(item):
            continue
        access = attrs.get("accessType")
        if access not in ("ONGOING", "ONE_TIME_SNAPSHOT"):
            continue
        selected.append((request_id, access, item))
    return selected


def _reports(client, request_id, request_item):
    response = client.get(f"/v1/analyticsReportRequests/{request_id}/reports", {})
    reports = _data(response, "reports")
    selected = []
    for report in reports:
        _, attrs = _attrs(report, "report")
        if isinstance(attrs.get("name"), str) and attrs.get("name") in REPORT_NAMES:
            selected.append(report)
    return selected[:MAX_REPORTS_PER_REQUEST]


def _instances(client, report_id, today):
    # One auto-paginating list per report keeps the endpoint count bounded.
    # Selection and downloads below remain bounded even when a snapshot exposes
    # years of history.
    response = client.get(
        f"/v1/analyticsReports/{report_id}/instances",
        {"filter[granularity]": "DAILY", "limit": 200},
    )
    items = _data(response, "report instances")
    if len(items) > MAX_INSTANCES_PER_REPORT:
        items = items[:MAX_INSTANCES_PER_REPORT]
    result = {}
    for item in items:
        instance_id, attrs = _attrs(item, "report instance")
        if attrs.get("granularity") != "DAILY":
            continue
        date = _date(attrs.get("processingDate"))
        result[instance_id] = (date, item)
    return result


def _segments(client, instance_id):
    response = client.get(f"/v1/analyticsReportInstances/{instance_id}/segments", {})
    return _data(response, "report segments")


def _segment_url(item):
    _, attrs = _attrs(item, "report segment")
    url = attrs.get("url")
    if not isinstance(url, str) or not url.startswith("https://"):
        raise ValueError("Invalid Apple report segment URL")
    return url


def _remove_instance(points, request_id, report_id, instance_id):
    for key in list(points):
        if key.startswith(f"{request_id}:{report_id}:{instance_id}:"):
            del points[key]


def _key_id(value):
    return hashlib.sha256(str(value).encode("utf-8")).hexdigest()


def _merge_points(points):
    merged = {}
    for point in points:
        key = (
            point["date"],
            point["metric"],
            point["unit"],
            point.get("dimension", "all"),
            point.get("label"),
        )
        if key not in merged:
            merged[key] = dict(point)
        else:
            previous = merged[key]["value"]
            merged[key]["value"] = (
                None
                if previous is None or point["value"] is None
                else previous + point["value"]
            )
    return list(merged.values())


def _subscription_event_metric(row):
    event = (row.get("Event") or row.get("Event Type") or "").strip().casefold()
    offer_type = (
        (row.get("Subscription Offer Type") or row.get("Introductory Price Type") or "")
        .strip()
        .casefold()
    )
    if event in SUBSCRIPTION_EVENT_METRICS:
        return SUBSCRIPTION_EVENT_METRICS[event]
    if event == "start introductory offer" and offer_type == "free trial":
        return "trialStarts"
    if (
        event == "paid subscription from introductory offer"
        and offer_type == "free trial"
    ):
        return "trialConversions"
    if event.startswith(("renew", "renewal")):
        return "renewals"
    if event.startswith(("cancel", "canceled")):
        return "cancellations"
    return None


def refresh(db, client):
    """Refresh bounded daily aggregates and return the public business view."""
    state = get(db, KEY, {})
    if not isinstance(state, dict):
        state = {}
    points = state.get("points", {})
    checkpoints = state.get("checkpoints", {})
    if not isinstance(points, dict) or not isinstance(checkpoints, dict):
        points, checkpoints = {}, {}
    today = dt.date.today()
    budget = {"segments": MAX_SEGMENTS_PER_REFRESH, "bytes": MAX_TOTAL_BYTES}
    sources = []
    capped = False
    analytics_success = False
    analytics_pending = False
    analytics_failed = False
    try:
        requests = _requests(client)
        if not requests:
            analytics_pending = True
        contexts = []
        for request_id, access, request_item in requests:
            try:
                reports = _reports(client, request_id, request_item)
            except (PermissionError, FileNotFoundError, ValueError, OSError):
                sources.append(
                    dict(
                        name=f"Analytics {access.lower()}",
                        status="unavailable",
                        at=now(),
                        detail="Report list unavailable",
                    )
                )
                analytics_failed = True
                continue
            for report_item in reports:
                report_id, attrs = _attrs(report_item, "report")
                name = attrs.get("name")
                contexts.append(
                    (request_id, access, report_id, name, REPORT_NAMES[name])
                )

        # Rotate through report/request pairs so a multi-year snapshot backlog
        # cannot starve the other standard reports under the segment budget.
        if contexts:
            start = int(state.get("reportCursor", 0)) % len(contexts)
            rotated = contexts[start:] + contexts[:start]
            selected = rotated[: min(6, len(rotated))]
            state["reportCursor"] = (start + len(selected)) % len(contexts)
        else:
            selected = []
        for request_id, access, report_id, name, report_kind in selected:
            try:
                instances = _instances(client, report_id, today)
                ordered = sorted(
                    instances.items(),
                    key=lambda pair: (pair[1][0], pair[0]),
                    reverse=True,
                )
                if not ordered:
                    sources.append(
                        dict(
                            name=name,
                            status="pending",
                            at=now(),
                            detail="No daily instances available",
                        )
                    )
                    analytics_pending = True
                    continue
                request_key = _key_id(request_id)
                report_key = _key_id(report_id)
                ck = f"{request_key}:{report_key}"
                previous = checkpoints.get(ck, {})
                done = (
                    set(previous.get("instances", []))
                    if isinstance(previous, dict)
                    else set()
                )
                recent = [
                    iid
                    for iid, (processing, _) in ordered
                    if (today - dt.date.fromisoformat(processing)).days < RECENT_DAYS
                ]
                old = [
                    iid
                    for iid, _ in ordered
                    if iid not in recent and _key_id(iid) not in done
                ]
                recent_backfill = [iid for iid in recent if _key_id(iid) not in done]
                candidates = recent[:1]
                candidates += [iid for iid in recent_backfill if iid not in candidates][
                    :1
                ]
                candidates += old[:1]
                if not candidates:
                    analytics_success = True
                for instance_id in candidates:
                    if budget["segments"] <= 0 or budget["bytes"] <= 0:
                        capped = True
                        analytics_pending = True
                        break
                    segment_items = _segments(client, instance_id)
                    if len(segment_items) > 100:
                        raise ValueError("Too many Apple report segments")
                    unique_segments = {}
                    for segment_item in segment_items:
                        segment_id, _ = _attrs(segment_item, "report segment")
                        unique_segments[segment_id] = segment_item
                    if not unique_segments:
                        analytics_pending = True
                        sources.append(
                            dict(
                                name=name,
                                status="pending",
                                at=now(),
                                detail="No segments available yet",
                            )
                        )
                        continue
                    batch = []
                    for segment_item in unique_segments.values():
                        if budget["segments"] <= 0:
                            capped = True
                            analytics_pending = True
                            break
                        payload = client.segment(_segment_url(segment_item))
                        budget["segments"] -= 1
                        if not isinstance(payload, (bytes, bytearray)):
                            raise ValueError("Invalid Apple report segment")
                        budget["bytes"] -= len(payload)
                        if budget["bytes"] < 0:
                            capped = True
                            analytics_pending = True
                            break
                        batch.extend(_parse(payload, "Apple Analytics", report_kind))
                    if capped:
                        break
                    batch = _merge_points(batch)
                    instance_key = _key_id(instance_id)
                    prefix = f"{request_key}:{report_key}:{instance_key}:"
                    _remove_instance(points, request_key, report_key, instance_key)
                    for index, point in enumerate(batch):
                        point["state"] = (
                            "final" if access == "ONE_TIME_SNAPSHOT" else "provisional"
                        )
                        point["processingDate"] = instances[instance_id][0]
                        point["revision"] = instance_key
                        points[prefix + str(index)] = point
                    done.add(instance_key)
                    analytics_success = True
                checkpoints[ck] = {
                    "instances": sorted(done)[-MAX_INSTANCES_PER_REPORT:],
                    "access": access,
                }
            except PermissionError:
                sources.append(
                    dict(
                        name=name,
                        status="unavailable",
                        at=now(),
                        detail="Report access denied",
                    )
                )
                analytics_failed = True
            except FileNotFoundError:
                sources.append(
                    dict(
                        name=name,
                        status="pending",
                        at=now(),
                        detail="Report data is not available yet",
                    )
                )
                analytics_pending = True
            except (ValueError, OSError, zlib.error):
                sources.append(
                    dict(
                        name=name,
                        status="unavailable",
                        at=now(),
                        detail="Report data unavailable or invalid",
                    )
                )
                analytics_failed = True
            if capped:
                break
    except PermissionError:
        analytics_failed = True
        sources.append(
            dict(
                name="Apple Analytics",
                status="unavailable",
                at=now(),
                detail="Report access denied",
            )
        )
    except FileNotFoundError:
        analytics_pending = True
        sources.append(
            dict(
                name="Apple Analytics",
                status="pending",
                at=now(),
                detail="Reports not available yet",
            )
        )
    except (ValueError, OSError, zlib.error):
        analytics_failed = True
        sources.append(
            dict(
                name="Apple Analytics",
                status="unavailable",
                at=now(),
                detail="Report data unavailable or invalid",
            )
        )

    if analytics_success:
        status = "partial" if analytics_pending or analytics_failed or capped else "ok"
        detail = (
            "Daily aggregate report refresh"
            if status == "ok"
            else "Some daily report work remains or was unavailable"
        )
    elif analytics_failed:
        status, detail = "unavailable", "No analytics report was ingested"
    else:
        status, detail = "pending", "No analytics reports were available"
    sources.append(dict(name="Apple Analytics", status=status, at=now(), detail=detail))

    # Sales and subscription reports are independent datasets. Query yesterday;
    # when Sales has no daily report, use a weekly summary ending Sunday and then
    # a completed monthly summary. Each source/date remains a distinct period.
    yesterday = today - dt.timedelta(days=1)
    jobs = (
        ("SALES", "SUMMARY", "1_0"),
        ("SUBSCRIPTION", "SUMMARY", "1_3"),
        ("SUBSCRIPTION_EVENT", "SUMMARY", "1_3"),
    )
    for kind, subtype, version in jobs:
        source_base = "Apple " + kind.replace("_", " ").title()
        lookback = SALES_DAILY_LOOKBACK if kind == "SALES" else 1
        for days_ago in range(lookback):
            date = (yesterday - dt.timedelta(days=days_ago)).isoformat()
            source_name = source_base + " Daily"
            try:
                payload = client.sales(kind, subtype, "DAILY", date, version)
                parsed = _parse(payload, source_name, kind, default_date=date)
                _replace_source_date(points, source_name, date, parsed)
                sources.append(
                    dict(
                        name=source_name,
                        status="ok",
                        at=now(),
                        detail=f"Daily aggregate for {date}",
                    )
                )
            except PermissionError:
                sources.append(
                    dict(
                        name=source_name,
                        status="unavailable",
                        at=now(),
                        detail="Report access denied",
                    )
                )
            except FileNotFoundError:
                sources.append(
                    dict(
                        name=source_name,
                        status="pending",
                        at=now(),
                        detail=f"No report for {date}; no zero recorded",
                    )
                )
            except ValueError as exc:
                detail = (
                    "Vendor number not accepted for subscription report"
                    if "vendor" in str(exc).casefold()
                    else "Report data unavailable or invalid"
                )
                sources.append(
                    dict(
                        name=source_name, status="unavailable", at=now(), detail=detail
                    )
                )
            except (OSError, zlib.error):
                sources.append(
                    dict(
                        name=source_name,
                        status="unavailable",
                        at=now(),
                        detail="Report data unavailable or invalid",
                    )
                )

    # Keep four weekly Sales summaries alongside daily reports as distinct
    # period observations. Their date is the Sunday end date and values are never
    # spread across days or added to daily totals.
    week_end = yesterday - dt.timedelta(days=(yesterday.weekday() + 1) % 7)
    for weeks_ago in range(4):
        end = week_end - dt.timedelta(days=7 * weeks_ago)
        source_name = "Apple Sales Weekly"
        try:
            payload = client.sales("SALES", "SUMMARY", "WEEKLY", end.isoformat(), "1_0")
            parsed = _parse(payload, source_name, "SALES_WEEKLY")
            _replace_source_date(points, source_name, end.isoformat(), parsed)
            sources.append(
                dict(
                    name=source_name,
                    status="ok",
                    at=now(),
                    detail=f"Weekly aggregate ending {end.isoformat()}",
                )
            )
        except FileNotFoundError:
            sources.append(
                dict(
                    name=source_name,
                    status="pending",
                    at=now(),
                    detail=f"No weekly report for {end.isoformat()}",
                )
            )
        except PermissionError:
            sources.append(
                dict(
                    name=source_name,
                    status="unavailable",
                    at=now(),
                    detail="Report access denied",
                )
            )
        except (ValueError, OSError, zlib.error):
            sources.append(
                dict(
                    name=source_name,
                    status="unavailable",
                    at=now(),
                    detail="Weekly report unavailable or invalid",
                )
            )

    prior_month = today.replace(day=1) - dt.timedelta(days=1)
    month_start = prior_month.replace(day=1)
    try:
        month_arg = month_start.strftime("%Y-%m")
        payload = client.sales("SALES", "SUMMARY", "MONTHLY", month_arg, "1_0")
        parsed = _parse(payload, "Apple Sales Monthly", "SALES_MONTHLY")
        parsed = [dict(point, date=month_start.isoformat()) for point in parsed]
        _replace_source_date(
            points, "Apple Sales Monthly", month_start.isoformat(), parsed
        )
        sources.append(
            dict(
                name="Apple Sales Monthly",
                status="ok",
                at=now(),
                detail=f"Monthly aggregate for {month_start.strftime('%Y-%m')}",
            )
        )
    except FileNotFoundError:
        sources.append(
            dict(
                name="Apple Sales Monthly",
                status="pending",
                at=now(),
                detail="No completed month report available",
            )
        )
    except PermissionError:
        sources.append(
            dict(
                name="Apple Sales Monthly",
                status="unavailable",
                at=now(),
                detail="Report access denied",
            )
        )
    except (ValueError, OSError, zlib.error):
        sources.append(
            dict(
                name="Apple Sales Monthly",
                status="unavailable",
                at=now(),
                detail="Monthly report unavailable or invalid",
            )
        )

    # Finance is final monthly proceeds. Query only the previous completed month.
    month = month_start.isoformat()
    try:
        payload = client.finance("ZZ", prior_month.strftime("%Y-%m"))
        parsed = _parse(payload, "Apple Finance", "FINANCE")
        _replace_source_period(
            points, "Apple Finance", prior_month.strftime("%Y-%m"), parsed
        )
        sources.append(
            dict(
                name="Apple Finance",
                status="ok",
                at=now(),
                detail="Monthly finance report",
            )
        )
    except PermissionError:
        sources.append(
            dict(
                name="Apple Finance",
                status="unavailable",
                at=now(),
                detail="Finance role unavailable",
            )
        )
    except FileNotFoundError:
        sources.append(
            dict(
                name="Apple Finance",
                status="pending",
                at=now(),
                detail="No report available",
            )
        )
    except (ValueError, OSError, zlib.error):
        sources.append(
            dict(
                name="Apple Finance",
                status="unavailable",
                at=now(),
                detail="Report data unavailable or invalid",
            )
        )

    # A checkpoint only proves a file was read. After eviction a subsequent
    # incremental pass cannot reconstruct the other territories or corrections
    # for the same date. Only a fresh complete rebuild can remove this floor.
    floor = state.get("evictedThrough", "")
    eligible = {k: p for k, p in points.items() if p["date"] > floor}
    values = _retained(eligible, MAX_STORED_POINTS)
    if len(values) < len(eligible):
        dates = {p["date"] for p in eligible.values()}
        dates.difference_update(p["date"] for p in values.values())
        if dates:
            floor = max(floor, max(dates))
    if floor:
        for source in sources:
            if source["name"] == "Apple Analytics" and source["status"] == "ok":
                source.update(
                    status="partial",
                    detail="Older history excluded by the local storage window",
                )
        sources.append(
            dict(
                name="Local history",
                status="partial",
                at=now(),
                detail=f"Dates through {floor} excluded. A complete rebuild is required for older coverage.",
            )
        )
    state = {
        "version": 1,
        "evictedThrough": floor,
        "points": dict(values),
        "checkpoints": checkpoints,
        "reportCursor": state.get("reportCursor", 0),
        "sources": sources,
        "refreshedAt": now(),
    }
    put(db, KEY, state)
    return business(db)


def _precedence(point):
    return (
        int(point.get("state") == "provisional"),
        point.get("processingDate", ""),
        point.get("revision", ""),
    )


def _retained(points, limit=100_000):
    """Prune only after revision resolution, never in the middle of a day."""
    if len(points) <= limit:
        return points
    latest = {}
    for storage_key, point in points.items():
        key = tuple(
            point.get(k) for k in ("date", "metric", "unit", "label", "source")
        ) + (
            point.get("dimension", "all"),
        )
        if key not in latest or _precedence(point) > _precedence(latest[key][1]):
            latest[key] = (storage_key, point)
    days = {}
    for key, point in latest.values():
        days.setdefault(point["date"], {})[key] = point
    retained = {}
    for day in sorted(days, reverse=True):
        if len(retained) + len(days[day]) > limit:
            break
        retained.update(days[day])
    return retained


def _replace_source_date(points, source, date, incoming, date_prefix=False):
    if date_prefix:
        incoming = [dict(p, date=date[:7] + "-01") for p in incoming]
    exact_date = date[:7] + "-01" if date_prefix else date
    for key in list(points):
        point = points[key]
        if point.get("source") == source and point.get("date") == exact_date:
            del points[key]
    for index, point in enumerate(incoming):
        point["source"] = source
        point["state"] = "final" if source == "Apple Finance" else "provisional"
        points[f"{source}:{date}:{index}"] = point


def _replace_source_period(points, source, period, incoming):
    prefix = f"{source}:{period}:"
    for key in list(points):
        if key.startswith(prefix):
            del points[key]
    for index, point in enumerate(incoming):
        point["source"] = source
        point["state"] = "final"
        points[prefix + str(index)] = point


def business(db):
    """Return a sanitized, stable aggregate view for web and meeting consumers."""
    state = get(db, KEY, {})
    if not isinstance(state, dict):
        state = {}
    raw_points = state.get("points", {})
    unique = {}
    precedence = {}
    if isinstance(raw_points, dict):
        for point in raw_points.values():
            if not isinstance(point, dict):
                continue
            required = {"date", "metric", "value", "unit", "source"}
            if not required <= point.keys() or point["metric"] not in {
                "impressions",
                "productPageViews",
                "firstTimeDownloads",
                "redownloads",
                "downloads",
                "appUnits",
                "conversionRate",
                "sales",
                "proceeds",
                "trialStarts",
                "trialConversions",
                "activeSubscriptions",
                "renewals",
                "cancellations",
                "crashes",
                "retention",
                "MRR",
                "purchases",
                "sessions",
            }:
                continue
            if point["value"] is not None and (
                type(point["value"]) not in (int, float)
                or not math.isfinite(point["value"])
            ):
                continue
            try:
                normalized_date = _date(point["date"])
            except ValueError:
                continue
            if not isinstance(point["unit"], str) or not isinstance(
                point["source"], str
            ):
                continue
            clean = {
                k: point[k]
                for k in (
                    "date",
                    "metric",
                    "value",
                    "unit",
                    "source",
                    "dimension",
                    "label",
                    "state",
                )
                if k in point
            }
            clean["date"] = normalized_date
            key = (
                clean["date"],
                clean["metric"],
                clean["unit"],
                clean.get("dimension", "all"),
                clean.get("label"),
                clean["source"],
            )
            # Apple corrections arrive in later processing instances. A revision
            # tag remains private and breaks same-day ties independently of SQL order.
            rank = _precedence(point)
            if key not in precedence or rank > precedence[key]:
                precedence[key] = rank
                unique[key] = clean
    points = list(unique.values())
    points.sort(
        key=lambda p: (p["date"], p["metric"], p.get("dimension", ""), p["source"])
    )
    raw_sources = state.get("sources", [])
    sources = []
    if isinstance(raw_sources, list):
        for item in raw_sources:
            if not isinstance(item, dict) or not isinstance(item.get("name"), str):
                continue
            if item.get("status") not in {"ok", "partial", "pending", "unavailable"}:
                continue
            sources.append(
                {
                    k: str(item[k])[:300]
                    for k in ("name", "status", "at", "detail")
                    if k in item
                }
            )
    return {
        "points": points,
        "sources": sources,
        "refreshedAt": state.get("refreshedAt"),
    }
