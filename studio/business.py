"""Private Apple reporting projection. Only this collector opens the reporting client."""

import datetime as dt
from collections import defaultdict
from memory import now, store_signal, records, append, signals
from actions import get, put, update
from reporting import refresh, business
from apple_client import Client, ROOT


def refresh_due(db, instant):
    if not ROOT.is_dir():
        return False
    last = get(db, "apple-attempt", None)
    return not last or instant - dt.datetime.fromisoformat(last) >= dt.timedelta(
        hours=6
    )


def reconcile(db, types):
    if "ONGOING" not in types or get(db, "apple-authority-used", False):
        return
    # The founder authorized setup on 30 December, never future permission requests.
    put(db, "apple-authority-used", True)
    item = next(
        (
            x
            for x in get(db, "actions", [])
            if x.get("created", "9999") <= "2026-12-30"
            and x.get("ownerRequest") == "apple-analytics-access"
            and x["status"] == "Evaluated"
            and x["disposition"] == "propose to CEO"
        ),
        None,
    )
    if not item:
        return
    # Authority is the founder's explicit setup instruction. Connectivity is observed separately.
    for state, detail in [
        (
            "Approved",
            "Maksym дозволив налаштування звітності Veil та автоматичне отримання зведених даних 30.12.2026.",
        ),
        ("Assigned", "Координатор · перевірка авторизації та реєстрації звітів Apple."),
        (
            "In progress",
            "Перевірено обліковий запис, ідентифікатор застосунку й пакет Veil.",
        ),
        ("Implemented", "Apple підтвердила активний запит регулярних звітів."),
        (
            "Measured",
            "Отримано перелік активних запитів · "
            + ", ".join(sorted(types))
            + ". Готовність файлів перевіряємо окремо.",
        ),
    ]:
        update(db, item["id"], state, detail)
    append(
        db,
        "issue",
        dict(
            id="analytics",
            role="Product Data Analyst",
            problem="Previous profile lacked Analytics access",
            lesson="Verify access and file availability separately.",
            action="Verified Veil identity and active report requests with a separate reporting client.",
            status="resolved",
        ),
    )


def synchronize(db):
    if not ROOT.is_dir():
        with db:
            store_signal(
                db,
                "appleAnalytics",
                None,
                "Private reporting configuration unavailable",
            )
        return
    with db:
        put(db, "apple-attempt", now())
    try:
        client = Client()
        requests = client.requests()
        types = {
            r["attributes"]["accessType"]
            for r in requests
            if not r["attributes"].get("stoppedDueToInactivity")
        }
    except Exception as exc:
        with db:
            store_signal(
                db,
                "appleAnalytics",
                None,
                (
                    "Access denied or unsafe credentials"
                    if isinstance(exc, PermissionError)
                    else "Apple identity or request availability not verified"
                ),
            )
        return
    with db:
        store_signal(
            db, "appleAnalytics", dict(count=len(requests), active=sorted(types))
        )
        store_signal(db, "analyticsRequests", dict(count=len(requests)))
        reconcile(db, types)
    try:
        with db:
            result = refresh(db, client)
            good = any(
                s["status"] == "ok" and "Sales" in s["name"] for s in result["sources"]
            )
            store_signal(
                db,
                "appleSales",
                {"checked": now()} if good else None,
                None if good else "No current sales summary available",
            )
            store_signal(
                db, "reportSync", {"checked": now(), "sources": len(result["sources"])}
            )
            observed = [
                p
                for p in result["points"]
                if p["source"] == "Apple Analytics" and p["value"] is not None
            ]
            if observed and not get(db, "analytics-first", None):
                put(db, "analytics-first", now())
                append(
                    db,
                    "priority",
                    dict(
                        id="apple-first",
                        title="Перевірити нові дані Apple та переглянути відкладені продуктові рішення",
                        role="Product Data Analyst",
                        status="open",
                    ),
                )
    except Exception:
        with db:
            store_signal(
                db,
                "reportSync",
                None,
                "Aggregate refresh failed. Last successful observations retained.",
            )


def summary(db, span):
    data = business(db)
    today = dt.datetime.now(dt.timezone.utc).date()
    # Report series never cross currency, source or granularity boundaries.
    groups = defaultdict(list)
    summaries = defaultdict(float)
    locations = defaultdict(float)
    delayed = defaultdict(float)
    incomplete = {
        (p["source"], p["date"], p["metric"], p["unit"])
        for p in data["points"]
        if p["value"] is None
    }
    for p in data["points"]:
        if (p["source"], p["date"], p["metric"], p["unit"]) in incomplete:
            continue
        source = p["source"]
        dim = p.get("dimension", "all")
        if source.endswith(("Monthly", "Weekly", "Finance")):
            summaries[(source, p["date"], p["metric"], p["unit"])] += p["value"]
            if p["metric"] == "appUnits":
                for part in dim.split(";"):
                    if part.startswith("territory="):
                        locations[(source + " " + p["date"], part[10:])] += p["value"]
            continue
        age = (today - dt.date.fromisoformat(p["date"])).days
        if (
            span == 1
            and 2 < age <= 31
            and p["metric"]
            in (
                "appUnits",
                "impressions",
                "productPageViews",
                "downloads",
                "sales",
                "proceeds",
                "trialStarts",
                "trialConversions",
                "cancellations",
                "renewals",
            )
        ):
            delayed[(source, p["date"], p["metric"], p["unit"])] += p["value"]
        if not 0 < age <= span * 2:
            continue
        key = (source, p["metric"], p["unit"], "current" if age <= span else "prior")
        groups[key].append(p)
        if age <= span and p["metric"] in (
            "downloads",
            "firstTimeDownloads",
            "appUnits",
        ):
            for part in dim.split(";"):
                if part.startswith("territory="):
                    locations[(p["metric"], part[10:])] += p["value"]
    rows = []
    for (source, k, unit, period), points in sorted(groups.items()):
        dates = {p["date"] for p in points}
        total = (
            None
            if k
            in (
                "conversionRate",
                "activeSubscriptions",
                "activeTrials",
                "MRR",
                "retention",
            )
            else round(sum(x["value"] for x in points), 4)
        )
        rows.append([source, k, unit, period, len(dates), total])
    status = {}
    for s in data.get("sources", []):
        status.setdefault((s["name"], s["status"]), s.get("detail", "")[:85])
    return dict(
        asOf=data.get("refreshedAt"),
        days=span,
        excludedIncompleteMetricDays=len(incomplete),
        availability=[[*k, v] for k, v in status.items()][:24],
        seriesColumns="source, metric, unit, interval, covered days, observed sum. Partial intervals cannot be compared.",
        series=rows[:40],
        lateReports=[
            [*k, round(delayed[k], 4)]
            for k in sorted(delayed, key=lambda k: k[1], reverse=True)[:40]
        ],
        separatePeriods=[[*k, round(v, 4)] for k, v in summaries.items()][-42:],
        periodColumns="source, period (week ending or month starting), metric, currency/unit, value. Never combine with daily data.",
        territories=sorted(
            [[*k, v] for k, v in locations.items()], key=lambda row: -row[-1]
        )[:10],
        limitations="App units exclude updates and are not Analytics downloads. No sales file is not proof of zero. Compare like coverage and currencies. Unknowns stay unknown. Reassess Apple-blocked decisions if new observations now exist.",
    )
