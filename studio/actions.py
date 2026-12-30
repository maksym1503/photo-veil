"""Append-only follow-up on recommendations, separate from merge or release gates."""

import datetime as dt
import json
import hashlib
import re
from memory import append, now, ZONE
from intelligence import plan
from agenda import GROWTH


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


def reference_conflict(decision):
    if decision["disposition"] != "propose to CEO":
        return False
    reference = decision.get("ownerRequest")
    legacy = re.match(
        r"^(a-[0-9a-f]{12})(?:\s|[,:—-]|$)", decision["action"].strip().casefold()
    )
    return reference == "not-owner" or bool(
        legacy and reference not in (None, "new", legacy[1])
    )


def owner_request(actions, decision):
    """Match only CEO questions. Repeated proposals can add evidence, never authority."""
    if decision["disposition"] != "propose to CEO":
        return None
    if reference_conflict(decision):
        raise ValueError("Conflicting owner references")
    prior = [
        a
        for a in actions
        if a["disposition"] == "propose to CEO" and not a.get("duplicateOf")
    ]
    reference = decision.get("ownerRequest")
    text = decision["action"].strip().casefold()
    # Legacy resolutions prefixed an action ID instead of a structured reference.
    legacy = re.match(r"^(a-[0-9a-f]{12})(?:\s|[,:—-]|$)", text)
    for a in prior:
        if a["id"] == reference or (legacy and legacy[1] == a["id"]):
            return a
    for a in prior:
        if a["action"].strip().casefold() == text or (
            reference == "apple-analytics-access" and a.get("ownerRequest") == reference
        ):
            return a
    return None


def resolve(db, m):
    final = m["calls"][-1]["answer"]
    actions = get(db, "actions", [])
    today = dt.datetime.now(ZONE).date()

    def after(days):
        return str(today + dt.timedelta(days=days))

    # Only a follow-up that names the action and has an actual observation can close it.
    for a in actions:
        if (
            a["status"] == "Measured"
            and a["id"] in final["priorOutcomes"]
            and any(x["id"] == a["id"] for x in m["evidence"]["previous"]["actions"])
        ):
            change(a, "Reviewed", final["priorOutcomes"][:500])
        elif (
            a["status"] == "Implemented"
            and a["review"] <= str(today)
            and a.get("kind") == "plan"
        ):
            mature = m["evidence"]["growth"]["cohorts"]["72"][0]
            if mature["valid"] and mature["start"] >= a["created"]:
                a.setdefault("observations", []).append(
                    dict(
                        slot=m["id"],
                        cohort=mature,
                        note="Account context only. No draft exposure verified.",
                    )
                )
        elif a["status"] in ("Assigned", "In progress"):
            execution = next(
                (
                    x
                    for x in m["calls"]
                    if x.get("answer")
                    and x["role"] == a["owner"]
                    and x["stage"] == "analysis"
                ),
                None,
            )
            if execution and a["disposition"] == "private brief":
                body = execution["answer"].get("briefs", {}).get(a["id"])
                if body and body.strip().upper() == "BLOCKED":
                    a["briefDeferrals"] = a.get("briefDeferrals", 0) + 1
                    a.setdefault("observations", []).append(
                        dict(
                            slot=m["id"],
                            session=execution["session"],
                            note="Written brief blocked",
                        )
                    )
                    continue
                if body and body.strip():
                    if a["status"] == "Assigned":
                        change(a, "In progress", "Drafted by " + a["owner"])
                    a.setdefault("observations", []).append(
                        dict(slot=m["id"], session=execution["session"], note=body)
                    )
                    change(a, "Implemented", "Private written brief only · " + body)
                    continue
            if execution and a["id"] in execution["answer"].get("finding", ""):
                if a["status"] == "Assigned":
                    change(a, "In progress", "Follow-up by " + a["owner"])
                a.setdefault("observations", []).append(
                    dict(
                        slot=m["id"],
                        session=execution["session"],
                        note=execution["answer"]["finding"],
                    )
                )

    def add(d, kind="recommendation"):
        prior = owner_request(actions, d)
        # A follow-up prefixed with its open assignment is a progress note.
        # Never change an authority, transfer an assignment or reopen a closed task.
        if d["disposition"] in ("private action", "private brief", "hold"):
            prefix = d["action"].split(maxsplit=1)[0]
            prior = next(
                (
                    a
                    for a in actions
                    if a["id"] == prefix
                    and a["owner"] == d["owner"]
                    and a["disposition"] == d["disposition"]
                    and a["status"] in ("Assigned", "In progress", "Evaluated")
                ),
                None,
            )
        if prior:
            prior.setdefault("observations", []).append(
                dict(slot=m["id"], note=d["action"], reason=d["reason"])
            )
            m.setdefault("relatedActions", []).append(prior["id"])
            return
        key = (
            "a-"
            + hashlib.sha256(
                json.dumps([m["id"], kind, d["disposition"], d["action"]]).encode()
            ).hexdigest()[:12]
        )
        if any(
            x["id"] == key
            or (
                x["disposition"] == d["disposition"]
                and x["action"].strip().casefold() == d["action"].strip().casefold()
            )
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
        elif d["disposition"] in ("private action", "private brief"):
            change(item, "Approved", "Internal planning only")
            change(item, "Assigned", d["owner"])
        actions.append(item)
        return item

    for d in final["decisions"]:
        add(d)
    if m["kind"] != "daily":
        # Persist every experiment hypothesis, even if the director did not select it.
        for c in m["calls"]:
            for experiment in (c.get("answer") or {}).get("marketing", {}).values():
                add(
                    dict(
                        action=experiment,
                        owner=GROWTH,
                        reason="Independent Growth proposal. See challenge and resolution before any exposure.",
                        alternative="Existing cadence",
                        measure="Qualified observations after verified implementation only",
                        dueDays=7,
                        followupDays=14,
                        disposition="hold",
                    ),
                    "experiment",
                )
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
    # A private research dossier is the only automatically delivered analysis.
    # It is separate from product, publishing and CEO commitments.
    dossier = add(
        dict(
            action=m["id"] + " • Evidence and recommendation brief",
            owner="Studio Director",
            reason="Preserve role findings and concrete follow-up",
            alternative="Manual meeting notes",
            measure="Contributions with evidence and action owners",
            dueDays=1,
            followupDays=7,
            disposition="private action",
        ),
        "brief",
    )
    if dossier:
        change(dossier, "In progress", "Assemble verified session references")
        m["brief"] = dict(
            source=m["id"],
            sessions=[c["session"] for c in m["calls"] if c.get("answer")],
            priorities=final["plan30"],
            actions=[
                a["id"]
                for a in actions
                if a["slot"] == m["id"] and a["kind"] != "brief"
            ]
            + m.get("relatedActions", []),
        )
        change(dossier, "Implemented", "Private brief saved with meeting record")
        change(
            dossier,
            "Measured",
            str(len(m["brief"]["sessions"]))
            + " contributions, "
            + str(len(m["brief"]["actions"]))
            + " actions",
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
