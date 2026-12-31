"""Fixed-source operational observations. No private customer content in the packet."""

from datetime import datetime, timezone, timedelta
import json
import re
import subprocess
from apple import apple_snapshot
from collect import PROJECT, LAB
from discovery import inventory
from memory import now, records, signals, store_signal
from meetings import cohort
from inference import ENV


def public_checks():
    checks = []
    for endpoint in ("", "robots.txt", "sitemap.xml", "support"):
        url = "https://veil-legal.pages.dev/" + endpoint
        row = dict(url=url, status=None)
        try:
            r = subprocess.run(
                [
                    "/usr/bin/curl",
                    "-q",
                    "--silent",
                    "--max-filesize",
                    "262144",
                    "--max-time",
                    "8",
                    "--write-out",
                    "\n%{http_code}",
                    url,
                ],
                env=ENV,
                capture_output=True,
                timeout=10,
            )
            if r.returncode == 0:
                body, status = r.stdout.rsplit(b"\n", 1)
                row["status"] = int(status)
                if status == b"200":
                    row.update(
                        storeLink=b"apps.apple.com" in body,
                        structuredData=b"application/ld+json" in body,
                        noindex=bool(
                            re.search(rb'content=["\x27][^"\x27]*noindex', body, re.I)
                        ),
                    )
                    if endpoint == "robots.txt":
                        row["publicAllow"] = bool(
                            re.search(rb"(?im)^user-agent:\s*\*\s*allow:\s*/\s*$", body)
                        )
        except (ValueError, OSError, subprocess.SubprocessError):
            pass
        checks.append(row)
    for app in ("6822230720", "6790605345", "6827145739", "1534690075"):
        url = "https://itunes.apple.com/lookup?country=us&id=" + app
        row = dict(url=url, status=None)
        try:
            raw = subprocess.check_output(
                [
                    "/usr/bin/curl",
                    "-q",
                    "-fsS",
                    "--max-filesize",
                    "262144",
                    "--max-time",
                    "8",
                    url,
                ],
                stderr=subprocess.DEVNULL,
                timeout=10,
                env=ENV,
            )
            data = json.loads(raw)["results"][0]
            if str(data["trackId"]) == app:
                row.update(
                    status=200,
                    version=re.sub("[^0-9.]", "", data["version"])[:20],
                    release=data["currentVersionReleaseDate"][:10],
                    listingMentions=[
                        x
                        for x in (
                            "batch",
                            "on-device",
                            "metadata",
                            "watermark",
                            "share sheet",
                            "face",
                            "plate",
                            "blur",
                        )
                        if x in data["description"].casefold()
                    ],
                )
        except (
            ValueError,
            TypeError,
            KeyError,
            IndexError,
            OSError,
            subprocess.SubprocessError,
        ):
            pass
        checks.append(row)
    return checks


def research(db):
    result = inventory(PROJECT)
    result["live"] = public_checks()
    result["checked"] = now()
    release = next(
        (x for x in result["live"] if "id=6822230720" in x["url"] and x.get("release")),
        None,
    )
    if release:
        from memory import append

        key = "US-" + release["version"]
        if not any(r["id"] == key for r in records(db, "release")):
            append(
                db,
                "release",
                dict(
                    id=key,
                    date=release["release"],
                    hypothesis="Exploratory • compare daily download volume around the US release. No preregistered target.",
                    metric="downloads",
                    goal=None,
                    source="Apple",
                ),
            )
    store_signal(db, "inventory", result)


def unresolved(runs):
    # A pass on a different branch cannot clear the failure. Older snapshots
    # without branch provenance remain history, not verified open incidents.
    current = {}
    for run in sorted(
        runs, key=lambda r: (r["createdAt"], r["databaseId"]), reverse=True
    ):
        if not run.get("headBranch") or run["conclusion"] not in (
            "failure",
            "success",
            "timed_out",
            "action_required",
        ):
            continue
        key = (run["workflowName"], run["headBranch"])
        current.setdefault(key, run)
    return [r["databaseId"] for r in current.values() if r["conclusion"] != "success"]


def packet(db, kind, actions):
    sig = signals(db)

    def get(k):
        row = sig.get(k, {})
        return row.get("data") if not row.get("error") else None

    day = datetime.now(timezone.utc).date()
    span = {"daily": 1, "weekly": 7, "monthly": 30}[kind]
    evidence = get("inventory") or {}
    gh = get("github") or {}
    lab = get("growth") or {}
    apple = apple_snapshot(db)
    series = apple.pop("importedMetrics")
    history = {r["id"]: r for r in records(db, "decision")}

    def period(rows, field, i):
        end = day - timedelta(days=i * span)
        return [
            r
            for r in rows
            if str(end - timedelta(days=span)) <= r[field][:10] < str(end)
        ]

    business = []
    for i in [0, 1]:
        subset = period(series, "date", i)
        summary = {}
        for m in subset:
            if m["source"] != "Apple":
                continue
            summary.setdefault(m["metric"], []).append(m["value"])
        business.append(
            {
                k: dict(
                    days=len(v),
                    sum=(
                        sum(v)
                        if "rate" not in k.lower() and "percent" not in k.lower()
                        else None
                    ),
                )
                for k, v in summary.items()
            }
        )
    # Do not let a busy daily queue hide an older specialist's document.
    pending = {}
    recent = []
    for item in actions:
        if kind == "daily" and item.get("kind") == "brief":
            continue
        if item.get("duplicateOf") or item["status"] in ("Reviewed", "Rejected"):
            continue
        if item["disposition"] == "private brief" and item["status"] in (
            "Assigned",
            "In progress",
        ):
            group = pending.setdefault(item["owner"], [])
            group.append(item)
        else:
            recent.append(item)
    # Stable ties preserve assignment order. A blocked round lets others go first.
    for group in pending.values():
        group.sort(key=lambda item: item.get("briefDeferrals", 0))
        del group[3:]
    usage = period(get("usage") or [], "start", 0)
    from business import summary

    return dict(
        business=summary(db, span),
        period=dict(
            captured=now(),
            days=span,
            order="current then preceding full UTC days, mature Threads windows lagged",
            missing=[k for k, s in sig.items() if s["error"]],
        ),
        product=dict(
            features=[
                {k: f[k] for k in ("id", "label", "coverage")}
                for f in evidence.get("features", [])
            ],
            versions=(get("versions") or [])[:5],
            limits="Source markers, not device QA. Gallery and processing local. Cloud provider activation requires owner. No personal tracking. Five-language selector was a browser exercise. Do not treat it as shipped.",
        ),
        research=dict(
            asOf=evidence.get("as_of"),
            gaps=evidence.get("gaps"),
            competitors=evidence.get("competitors", [])[:4],
            queries=evidence.get("search_queries"),
            checks=evidence.get("live"),
            seeds=[a.get("seed") for a in evidence.get("opportunities", [])],
            sources=[s["id"] for s in evidence.get("sources", [])],
        ),
        previous=dict(
            # Keep the owner ledger independent of the rolling action window.
            ownerRequests=[
                dict(
                    id=a["id"],
                    action=a["action"][:250],
                    status=a["status"],
                    outcome=a["outcome"][:180],
                )
                for a in actions
                if a["disposition"] == "propose to CEO" and not a.get("duplicateOf")
            ][-100:],
            decisions=[
                {k: d[k][:220] for k in ("id", "decision", "outcome")}
                for d in list(history.values())[-8:]
            ],
            actions=[
                {
                    k: a[k]
                    for k in (
                        "id",
                        "disposition",
                        "owner",
                        "action",
                        "status",
                        "due",
                        "outcome",
                    )
                }
                for a in recent[-30:] + [a for group in pending.values() for a in group]
            ],
        ),
        apple=dict(
            listing=(
                apple["listing"]
                if not sig.get("applePublic", {}).get("error")
                else None
            ),
            reports=apple["analyticsReports"],
            periods=business,
            releases=apple["releaseComparisons"][-3:],
            reviews=get("reviews"),
            testFlightFeedback=get("feedback"),
            testFlightCrashSubmissions=get("betaCrashes"),
        ),
        operations=dict(
            deployment=get("worker"),
            openPRs=[p["number"] for p in gh.get("pr", [])] if gh else None,
            mergedSample=(
                [len(period(gh["merged"], "mergedAt", i)) for i in [0, 1]]
                if gh
                else None
            ),
            unresolvedChecks=unresolved(gh["runs"]) if gh else None,
            failedInPeriod=(
                [
                    x["databaseId"]
                    for x in period(gh["runs"], "createdAt", 0)
                    if x["conclusion"] in ("failure", "timed_out", "action_required")
                ]
                if gh
                else None
            ),
            last50Failed=(
                [
                    x["databaseId"]
                    for x in gh.get("runs", [])
                    if x["conclusion"] in ("failure", "timed_out", "action_required")
                ]
                if gh
                else None
            ),
            issues=[
                r["id"]
                for r in {x["id"]: x for x in records(db, "issue")}.values()
                if r["status"] == "open"
            ],
        ),
        growth={
            **{
                k: lab.get(k)
                for k in ("health", "trials", "formats", "audience", "community")
            },
            "formatScope": "valid 72h last mature week, no raw copy. Store link clicks are not installs.",
            "cohorts": {
                str(h): [cohort(lab, day, h, span, i) for i in (0, 1)] for h in (24, 72)
            },
        },
        resources=dict(
            windows=get("windows"),
            observedSessions=len(usage) if get("usage") is not None else None,
            priorMeetings=[
                dict(
                    id=r["id"],
                    status=r["status"],
                    calls=len(r["calls"]),
                    failures=sum(c["status"] == "Failed" for c in r["calls"]),
                    tokens=sum(
                        (c.get("usage") or {}).get("input_tokens", 0)
                        + (c.get("usage") or {}).get("output_tokens", 0)
                        for c in r["calls"]
                    )
                    or None,
                )
                for r in (
                    json.loads(row[0])
                    for row in db.execute(
                        "SELECT value FROM config WHERE key LIKE 'council:%' ORDER BY key DESC LIMIT 8"
                    )
                )
                if r.get("calls")
            ],
            localSessionTokens=(
                sum(x["input_tokens"] + x["output_tokens"] for x in usage)
                if usage
                else None
            ),
            labReservedNeurons=(
                sum(x["reserved"] for x in period(lab["usage"], "day", 0))
                if lab
                else None
            ),
            extraSpendAllowed=0,
        ),
    )


def plan(slot, focus):
    if focus == "hold":
        return None
    date = (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )
    p = subprocess.run(
        [str(LAB / "node_modules/.bin/tsx"), "scripts/studio-plan.ts"],
        cwd=LAB,
        env=ENV,
        input=json.dumps(dict(focus=focus, slot=slot, timestamp=date)),
        text=True,
        capture_output=True,
        timeout=20,
        check=True,
    )
    return json.loads(p.stdout)
