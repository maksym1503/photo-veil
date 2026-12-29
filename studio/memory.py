"""Private event store and calendar. Only aggregate observations leave adapters."""

import datetime as dt
import json
import os
from pathlib import Path
import sqlite3
from zoneinfo import ZoneInfo

from policy import OUTCOMES, classify, critical_profile

BASE = Path(__file__).resolve().parent
HOME = Path.home() / "Library/Application Support/StudioOS/Veil"
ZONE = ZoneInfo("Europe/Warsaw")
ROLES = json.loads((BASE / "roles.json").read_text())
FIELDS = {
    "task": "id title objective criteria facts",
    "event": "task role stage actor kind requested observed effort rationale evidence outcome seconds",
    "decision": "id date role evidence alternatives recommendation decision impact review outcome",
    "issue": "id role problem lesson action status",
    "priority": "id role title status",
    "inbox": "id role decision reason status",
    "release": "id date hypothesis metric goal source",
    "metric": "date metric value source",
    "meeting": "id title date report source",
    "skill": "name role outcome evidence",
}
METRICS = {
    "downloads",
    "impressions",
    "trials",
    "subscriptions",
    "subscriptionStarts",
    "revenueUSD",
    "crashes",
    "productPageViews",
    "conversions",
    "installations",
    "appUnits",
    "appUnitRefunds",
    "purchaseRefunds",
    "purchases",
    "trialStarts",
    "trialConversions",
    "renewals",
    "cancellations",
    "conversionRate",
    "proceedsUSD",
    "proceedsRefundsUSD",
    "refundsUSD",
}


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def connect(home=HOME):
    os.umask(0o077)
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    if (
        home.is_symlink()
        or home.stat().st_mode & 0o077
        or home.stat().st_uid != os.getuid()
    ):
        raise ValueError("Studio directory must be owner-only")
    db = sqlite3.connect(home / "studio.sqlite", timeout=10)
    db.row_factory = sqlite3.Row
    version = db.execute("pragma user_version").fetchone()[0]
    if version == 1:
        return db
    if version != 0:
        db.close()
        raise ValueError("Unsupported Studio schema")
    db.executescript("""
    CREATE TABLE IF NOT EXISTS records(seq INTEGER PRIMARY KEY, at TEXT, type TEXT, body TEXT);
    CREATE TABLE IF NOT EXISTS signals(name TEXT PRIMARY KEY, at TEXT, value TEXT, error TEXT, attempted TEXT);
    CREATE TABLE IF NOT EXISTS meetings(slot TEXT PRIMARY KEY, at TEXT, body TEXT);
    CREATE TABLE IF NOT EXISTS config(key TEXT PRIMARY KEY, value TEXT);
    PRAGMA user_version=1;
    """)
    return db


def records(db, kind):
    return [
        dict(json.loads(row["body"]), at=row["at"])
        for row in db.execute(
            "SELECT * FROM records WHERE type=? ORDER BY seq", (kind,)
        )
    ]


def append(db, kind, value, catalog=None):
    if not isinstance(value, dict) or kind not in FIELDS:
        raise ValueError("Unknown record type")
    fields = set(FIELDS[kind].split())
    extra = (
        {
            "usage",
            "digest",
            "dependencies",
            "escalation",
            "session",
            "finding",
            "images",
        }
        if kind == "event"
        else set()
    )
    # Four resolution fields can each contain 6000 Unicode codepoints.
    # Measure the actual compact representation, not escaped ASCII expansion.
    maximum = 26000 if kind == "decision" else 24000
    if (
        not fields <= value.keys() <= fields | extra
        or len(json.dumps(value, ensure_ascii=False)) > maximum
    ):
        raise ValueError(FIELDS[kind])
    for key in fields - {"facts", "seconds", "value", "goal"}:
        if not isinstance(value[key], str) or not value[key].strip():
            raise ValueError(key)
    if "role" in value and value["role"] not in {r["name"] for r in ROLES}:
        raise ValueError("Unknown role")
    for key in ("date", "review"):
        if key in value:
            dt.date.fromisoformat(value[key])
    if "metric" in value and value["metric"] not in METRICS:
        raise ValueError("Unsupported metric")
    for key in ("seconds", "value", "goal"):
        if kind == "metric" and key == "value" and value[key] is None:
            continue
        if kind == "release" and key == "goal" and value[key] is None:
            continue
        if key in value and (
            type(value[key]) not in (float, int) or not 0 <= value[key] < 1e15
        ):
            raise ValueError(key)
    if kind == "task":
        if any(t["id"] == value["id"] for t in records(db, kind)):
            raise ValueError("duplicate task")
        value = dict(value, route=classify(value["facts"], catalog or {}))
    if kind == "skill" and value["name"] not in {s for r in ROLES for s in r["skills"]}:
        raise ValueError("unknown skill")
    if kind == "event":
        if not isinstance(value.get("dependencies", []), list) or not all(
            isinstance(d, str) for d in value.get("dependencies", [])
        ):
            raise ValueError("expected dependency labels")
        task = next((t for t in records(db, "task") if t["id"] == value["task"]), None)
        if not task:
            raise ValueError("unknown task")
        if value["kind"] not in {"agent", "coordinator", "deterministic", "owner"}:
            raise ValueError("invalid executor")
        if value["outcome"] not in OUTCOMES | {
            "ASSIGNED",
            "COMPLETED",
            "FAILED",
            "ESCALATED",
            "QUEUED",
        }:
            raise ValueError("invalid outcome")
        if value["outcome"] == "CHANGES_REQUESTED" and not value.get("finding"):
            raise ValueError("actionable finding needed")
        history = [r for r in records(db, kind) if r["task"] == value["task"]]
        if value["stage"] == "closure" and value["outcome"] == "COMPLETED":
            latest = {r["stage"]: r for r in history}
            for gate in task["route"]["gates"]:
                r = latest.get(gate, {})
                if r.get("outcome") != "APPROVED" or r.get("digest") != value.get(
                    "digest"
                ):
                    raise ValueError(f"{gate} missing or stale")
        if value["outcome"] == "APPROVED":
            prior = [
                r for r in history if r["stage"] in {"prototype", "implementation"}
            ]
            if (
                not value.get("digest")
                or not value.get("session")
                or value["kind"] not in {"agent", "owner"}
                or any(
                    r.get("session") == value["session"] or r["actor"] == value["actor"]
                    for r in prior
                )
            ):
                raise ValueError("independent evidence required")
            if (
                task["route"]["tier"] == "L4"
                and value["stage"] in {"cto", "review"}
                and not critical_profile(value["observed"], value["effort"])
            ):
                raise ValueError("insufficient L4 review profile")
            if (value["stage"] == "owner") != (value["kind"] == "owner"):
                raise ValueError("wrong approval authority")
            if value["stage"] == "design" and not value.get("images"):
                raise ValueError("render evidence required")
    db.execute(
        "INSERT INTO records(at,type,body) VALUES(?,?,?)",
        (now(), kind, json.dumps(value, ensure_ascii=False, allow_nan=False)),
    )


def store_signal(db, name, data=None, error=None):
    stamp = now()
    db.execute(
        """INSERT INTO signals VALUES(?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET
        at=coalesce(excluded.at,at),value=coalesce(excluded.value,value),
        error=excluded.error,attempted=excluded.attempted""",
        (
            name,
            None if error else stamp,
            None if error else json.dumps(data, allow_nan=False),
            error,
            stamp,
        ),
    )


def signals(db):
    return {
        r["name"]: dict(
            at=r["at"],
            attempted=r["attempted"],
            error=r["error"],
            data=json.loads(r["value"]) if r["value"] else None,
        )
        for r in db.execute("SELECT * FROM signals")
    }


def due(db, instant):
    local = instant.astimezone(ZONE)
    start = db.execute("SELECT value FROM config WHERE key='installed'").fetchone()
    if not start:
        return []
    first = dt.date.fromisoformat(start[0])
    done = {r[0] for r in db.execute("SELECT slot FROM meetings")}
    done.update(
        r[0].removeprefix("council:")
        for r in db.execute("SELECT key FROM config WHERE key LIKE 'council:%'")
    )
    slots = []
    for i in range((local.date() - first).days + 1):
        day = first + dt.timedelta(days=i)
        for name, hour, ok in [
            ("daily", 8, True),
            ("weekly", 9, day.weekday() == 0),
            ("monthly", 10, day.day == 1),
        ]:
            slot = f"{day}/{name}"
            if ok and (day < local.date() or local.hour >= hour) and slot not in done:
                slots.append(slot)
    return slots


def comparisons(db):
    series = {
        (m["metric"], m["source"], m["date"]): m["value"] for m in records(db, "metric")
    }
    result = []
    for r in {x["id"]: x for x in records(db, "release")}.values():
        day = dt.date.fromisoformat(r["date"])
        for n in (7, 14, 30):

            def window(direction):
                values = [
                    series.get(
                        (
                            r["metric"],
                            r["source"],
                            str(day + dt.timedelta(days=i * direction)),
                        )
                    )
                    for i in range(1, n + 1)
                ]
                return (
                    None
                    if None in values
                    else sum(values) / (n if r["metric"] == "conversionRate" else 1)
                )

            before, after = window(-1), window(1)
            ready = dt.datetime.now(ZONE).date() > day + dt.timedelta(days=n)
            complete = ready and before is not None and after is not None
            delta = after - before if complete else None
            result.append(
                dict(
                    **r,
                    days=n,
                    before=before,
                    after=after,
                    delta=delta,
                    followup=str(day + dt.timedelta(days=n + 1)),
                    assessment=(
                        "Incomplete"
                        if not complete
                        else (
                            "Observational only"
                            if r["goal"] is None
                            else (
                                "Keep under observation"
                                if (
                                    after <= r["goal"]
                                    if r["metric"] == "crashes"
                                    else after >= r["goal"]
                                )
                                else "Investigate shortfall"
                            )
                        )
                    ),
                )
            )
    return result
