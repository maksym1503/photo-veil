"""Calendar records use explicit deterministic contributions, never simulated speech."""

import datetime as dt
import json

from memory import due, now, signals, ZONE


def cohort(growth, day, hours, length, offset=0):
    end = day - dt.timedelta(days=hours // 24 + offset * length)
    start = end - dt.timedelta(days=length)

    def inside(r):
        return str(start) <= r["day"] < str(end)

    sample = [r for r in growth.get("samples", []) if inside(r) and r["h"] == hours]
    count = sum(r["n"] for r in sample)
    posts = (
        sum(r["n"] for r in growth.get("posts", []) if inside(r)) if growth else None
    )
    return dict(
        start=str(start),
        end=str(end - dt.timedelta(days=1)),
        valid=count if growth else None,
        posts=posts,
        views=sum(r["views"] or 0 for r in sample) if count else None,
        actions=sum(r["actions"] or 0 for r in sample) if count else None,
    )


def generate(db, slot, instant):
    """Collection receipt only. AI scheduling and results have their own journal."""
    date, kind = slot.split("/")
    observations = signals(db)
    return dict(
        id=slot,
        date=date,
        title="Збір даних • " + kind,
        source="Календар • без участі моделей",
        report="Джерела на момент збору даних\n"
        + "\n".join(
            name + " — " + (row["error"] or row["at"])
            for name, row in observations.items()
        ),
        observations={k: v["at"] for k, v in observations.items()},
        delayed=date != str(instant.astimezone(ZONE).date()),
    )


def run_due(db, instant):
    for slot in due(db, instant):
        body = generate(db, slot, instant)
        db.execute(
            "INSERT OR IGNORE INTO meetings VALUES(?,?,?)",
            (slot, now(), json.dumps(body)),
        )
    db.execute("DELETE FROM meetings WHERE date(at)<date('now','-730 days')")
