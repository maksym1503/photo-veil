"""Append-only follow-up on recommendations, separate from merge or release gates."""

import datetime as dt
import json
import hashlib
from memory import append, now, ZONE, records
from intelligence import plan


def get(db, key, default):
    r = db.execute("SELECT value FROM config WHERE key=?", (key,)).fetchone()
    return json.loads(r[0]) if r else default


def put(db, key, value):
    db.execute(
        "INSERT OR REPLACE INTO config VALUES(?,?)",
        (key, json.dumps(value, ensure_ascii=False, allow_nan=False)),
    )


def change(item, status, detail):
    item["status"] = status
    item["outcome"] = detail
    item["history"].append(dict(status=status, at=now(), detail=detail))


def update(db, id, status, note):
    actions = get(db, "actions", [])
    item = next((x for x in actions if x["id"] == id), None)
    allowed = {
        "Evaluated": ["Approved", "Rejected"],
        "Approved": ["Assigned"],
        "Assigned": ["In progress"],
        "In progress": ["Implemented"],
        "Implemented": ["Measured"],
        "Measured": ["Reviewed"],
    }
    if (
        not item
        or status not in allowed.get(item["status"], [])
        or not 1 <= len(note.strip()) <= 500
    ):
        raise ValueError("Invalid transition or evidence")
    change(item, status, note)
    if status in ("Approved", "Rejected") and item["disposition"] == "propose to CEO":
        append(
            db,
            "inbox",
            dict(
                id=id,
                role=item["owner"],
                decision=item["action"],
                reason=note,
                status="resolved",
            ),
        )
    put(db, "actions", actions)


def resolve(db, m):
    final = m["calls"][-1]["answer"]
    actions = get(db, "actions", [])
    today = dt.datetime.now(ZONE).date()

    def after(days):
        return str(today + dt.timedelta(days=days))

    for a in actions:
        if (
            a["status"] == "Implemented"
            and a["review"] <= str(today)
            and a.get("kind") == "plan"
        ):
            mature = m["evidence"]["growth"]["cohorts"]["72"][0]
            if mature["valid"] and mature["start"] >= a["created"]:
                change(
                    a,
                    "Measured",
                    f"Account observation only, no attribution to private drafts. {mature['valid']} eligible posts, {mature['views']} views.",
                )
        elif a["status"] == "Measured" and any(
            x["id"] == a["id"] for x in m["evidence"]["previous"]["actions"]
        ):
            change(a, "Reviewed", final["priorOutcomes"][:500])

    def add(d, kind="recommendation"):
        key = (
            "a-"
            + hashlib.sha256((m["id"] + kind + d["action"]).encode()).hexdigest()[:12]
        )
        if any(
            x["id"] == key
            or x["action"].strip().casefold() == d["action"].strip().casefold()
            for x in actions
        ):
            return
        item = dict(
            d,
            id=key,
            kind=kind,
            slot=m["id"],
            history=[],
            created=str(today),
            due=after(d["dueDays"]),
            review=after(d["followupDays"]),
        )
        change(item, "Proposed", d["action"])
        change(item, "Evaluated", d["reason"])
        if d["disposition"] == "propose to CEO":
            append(
                db,
                "inbox",
                dict(
                    id=key,
                    role=item["owner"],
                    decision=d["action"],
                    reason=d["reason"],
                    status="open",
                ),
            )
        elif d["disposition"] == "reject":
            change(item, "Rejected", d["reason"])
        elif d["disposition"] == "private action":
            change(item, "Approved", "Internal planning only")
            change(item, "Assigned", d["owner"])
        actions.append(item)
        return item

    for d in final["decisions"]:
        add(d)
    if m["kind"] != "daily":
        focus = final["focus"]
        item = add(
            dict(
                action=f"{m['id']} • Growth Lab • {focus}",
                reason=final["experimentReason"],
                alternative="Maintain existing order",
                measure="Private draft order and later account observations",
                owner="Growth Director",
                dueDays=1,
                followupDays=14,
                disposition="hold" if focus == "hold" else "private action",
            ),
            "plan",
        )
        if item and focus != "hold":
            change(
                item,
                "In progress",
                "Validate unreviewed candidates against the Lab exchange contract",
            )
            m["lab"] = plan(m["id"], focus)
            change(
                item,
                "Implemented",
                "Private exchange package "
                + m["lab"]["plan"]["package_id"]
                + ". No publication.",
            )
    put(db, "actions", actions)
    append(
        db,
        "decision",
        dict(
            id=m["id"],
            role="Studio Director",
            date=str(today),
            evidence=m["id"] + " • " + str(len(m["calls"])) + " attempts",
            alternatives=final["dissent"],
            recommendation=final["plan30"],
            decision=final["report"],
            impact=final["experimentReason"],
            review=after(7),
            outcome="Action register • " + m["id"],
        ),
    )
