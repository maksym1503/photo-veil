"""One writer under calendar.lock. A saved intent with an unknown exit cannot be replayed silently."""

import datetime as dt
import subprocess
import json
from actions import get, put, resolve, reference_conflict
from agenda import agenda, assignment, check, proposals
from inference import capacity, execute, preflight, route, limits
from intelligence import packet
from memory import ZONE, now, store_signal
from specialist import catalog


def councils(db):
    return [
        json.loads(r[0])
        for r in db.execute(
            "SELECT value FROM config WHERE key LIKE 'council:%' ORDER BY key DESC"
        )
    ]


def save(db, m):
    with db:
        put(db, "council:" + m["id"], m)


def enqueue(db, slot):
    if get(db, "council:" + slot, None):
        return
    kind = slot.split("/")[1].removesuffix("-manual")
    put(
        db,
        "council:" + slot,
        dict(
            id=slot,
            kind=kind,
            status="Waiting",
            queued=now(),
            calls=[],
            agenda=agenda(kind),
            backlog=[],
        ),
    )


def resume(db, slot):
    m = get(db, "council:" + slot, None)
    if not m or m["status"] != "Blocked":
        raise ValueError("No blocked meeting")
    if m["calls"] and m["calls"][-1]["status"] == "Running":
        m["calls"][-1].update(
            status="Unconfirmed",
            ended=now(),
            reason="Operator reconciled interrupted attempt",
        )
    m.update(status="Waiting", reason=None)
    save(db, m)


def progress(db, slot=None):
    all_runs = councils(db)
    candidates = sorted(
        [
            m
            for m in all_runs
            if (slot is None or m["id"] == slot)
            and m["status"] not in ("Completed", "Blocked")
        ],
        key=lambda m: (not m["calls"], m["kind"] == "daily", m["id"]),
    )
    if not candidates:
        return
    m = candidates[0]

    def stop(status, reason):
        m.update(status=status, reason=reason)
        save(db, m)
        print(m["id"], status, reason, flush=True)

    if any(c["status"] == "Running" for c in m["calls"]):
        return stop("Blocked", "Interrupted intent requires reconciliation")
    budget = limits()
    calls = [c for r in all_runs for c in r["calls"]]
    done = [c for c in m["calls"] if c.get("answer")]
    count = 0
    while len(done) < len(m["agenda"]):
        if count >= budget["callsPerTick"]:
            return stop("Waiting", "Per-run call budget")
        try:
            windows = preflight()
            reason = capacity(windows, budget, calls, dt.datetime.now(ZONE))
            if reason:
                return stop("Deferred", reason)
            with db:
                store_signal(db, "windows", windows)
            available = catalog()
        except (ValueError, OSError, KeyError, subprocess.SubprocessError):
            return stop("Deferred", "Subscription or catalog unavailable")
        if "evidence" not in m:
            m.update(
                evidence=packet(db, m["kind"], get(db, "actions", [])), started=now()
            )
        step = m["agenda"][len(done)]
        failures = sum(
            1 for c in m["calls"] if c["index"] == len(done) and c["status"] == "Failed"
        )
        selection = route(step["role"], step["stage"], available, failures)
        if selection["status"] != "ready":
            return stop("Blocked", selection["status"])
        prompt, spec, task, fields = assignment(step, m)
        call = dict(
            step | selection,
            index=len(done),
            status="Running",
            at=now(),
            task=task,
            fields=fields,
            windows=windows,
            skills=[],
        )
        m["calls"].append(call)
        calls.append(call)
        m.update(
            status="Running" if step["stage"] == "analysis" else "Reviewing",
            reason=None,
        )
        save(db, m)
        try:
            receipt, answer, error = execute(prompt, spec, selection)
        except (ValueError, TypeError, OSError, KeyError, subprocess.SubprocessError):
            return stop("Blocked", "Unknown execution outcome. Reconcile intent.")
        call.update(receipt)
        if not error and (
            not check(answer, spec)
            or step["stage"] == "resolution"
            and (
                not answer["decisions"]
                or any(reference_conflict(d) for d in answer["decisions"])
            )
        ):
            error = "Invalid contribution"
        if error:
            call.update(
                status="Deferred" if error == "Resource limit" else "Failed",
                reason=error,
            )
            return stop("Deferred" if error == "Resource limit" else "Blocked", error)
        call.update(status="Completed", answer=answer)
        done.append(call)
        count += 1
        m["backlog"] = proposals(done)
        save(db, m)
        print(
            m["id"],
            len(done),
            step["role"],
            step["stage"],
            call.get("seconds"),
            flush=True,
        )
    try:
        # All local outputs and actions commit together. Retrying never re-runs inference.
        with db:
            db.execute("BEGIN IMMEDIATE")
            resolve(db, m)
            m.update(status="Completed", ended=now())
            put(db, "council:" + m["id"], m)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        m.pop("lab", None)
        m.pop("brief", None)
        return stop(
            "Blocked",
            "Private output validation failed. Repair planner or data before resume.",
        )
