"""Run from this directory or pass the absolute path to this script."""

import argparse
import csv
import zlib
import datetime as dt
import fcntl
import json
import sys
from collect import sync
import commands
from business import synchronize, refresh_due
from council import progress, enqueue, resume
from actions import update
from intelligence import research
from apple import import_report, sync_apple
from memory import HOME, ZONE, append, connect, due, now, store_signal
from meetings import run_due
from server import serve, snapshot
from specialist import catalog


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "command",
        choices=[
            "sync",
            "serve",
            "tick",
            "record",
            "show",
            "start",
            "backup",
            "meet",
            "resume",
            "import",
            "action",
            "advance",
            "dispatch",
            "reports",
        ],
    )
    parser.add_argument("kind", nargs="?")
    args = parser.parse_args()
    if args.command == "serve":
        return serve()
    db = connect()
    if args.command == "show":
        state = snapshot(db)
        print(
            json.dumps(
                state[args.kind] if args.kind else state, ensure_ascii=False, indent=2
            )
        )
        return
    if args.command == "record":
        data = json.load(sys.stdin)
        with db:
            db.execute("BEGIN IMMEDIATE")
            append(db, args.kind, data, catalog() if args.kind == "task" else None)
        return
    if args.command == "backup":
        import sqlite3

        target = sqlite3.connect(HOME / "previous.sqlite")
        db.backup(target)
        target.close()
        return
    with (HOME / "calendar.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            if args.command in ("tick", "dispatch"):
                return
            sys.exit("Studio collection already running")
        instant = dt.datetime.now(ZONE)
        if args.command == "dispatch":
            return commands.progress(db)
        if args.command == "reports":
            return synchronize(db)
        if args.command == "import":
            try:
                with db:
                    print(json.dumps(import_report(db, args.kind)))
            except (ValueError, TypeError, OSError, EOFError, csv.Error, zlib.error):
                raise SystemExit(
                    "Import rejected. Verify the file, daily dates, app ID, columns, units and aggregate values."
                ) from None
            return
        if args.command == "action":
            with db:
                update(db, args.kind, **json.load(sys.stdin))
            return
        if args.command == "resume":
            resume(db, args.kind)
            return progress(db, args.kind)
        if args.command == "advance":
            return progress(db, args.kind)
        manual = args.command == "meet"
        if manual and args.kind not in ("weekly", "daily", "monthly"):
            sys.exit("Choose daily, weekly or monthly")
        slot = f"{instant.date()}/{args.kind}-manual" if manual else None
        with db:
            if args.command == "start":
                db.execute(
                    "INSERT OR IGNORE INTO config VALUES('installed',?)",
                    (str(instant.date()),),
                )
        slots = due(db, instant)
        if manual or slots or args.command != "tick" or refresh_due(db, instant):
            synchronize(db)
        if manual or slots or args.command != "tick":
            with db:
                sync(db)
                status = sync_apple(db, reporting=True)["analyticsReports"]

                store_signal(
                    db,
                    "analyticsRequests",
                    dict(count=status["requestCount"]),
                    status["error"],
                )
                research(db)
                run_due(db, instant)
                for key in slots:
                    enqueue(db, key)
                if manual:
                    enqueue(db, slot)
                db.execute("INSERT OR REPLACE INTO config VALUES('last',?)", (now(),))
        if args.command != "sync":
            before = len(commands.calls(db))
            progress(db, slot)
            if args.command == "tick":
                commands.progress(
                    db, already_attempted=len(commands.calls(db)) - before
                )


if __name__ == "__main__":
    main()
