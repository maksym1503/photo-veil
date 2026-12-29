"""Run from this directory or pass the absolute path to this script."""

import argparse
import datetime as dt
import fcntl
import json
import sys
from collect import sync
from memory import HOME, ZONE, append, connect, due, now
from meetings import run_due
from server import serve, snapshot
from specialist import catalog


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "command",
        choices=["sync", "serve", "tick", "record", "show", "start", "backup"],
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
            sys.exit("Studio collection already running")
        instant = dt.datetime.now(ZONE)
        with db:
            if args.command == "start":
                db.execute(
                    "INSERT OR IGNORE INTO config VALUES('installed',?)",
                    (str(instant.date()),),
                )
        with db:
            if args.command == "tick" and not due(db, instant):
                return
            sync(db)
            run_due(db, dt.datetime.now(ZONE))
            db.execute("INSERT OR REPLACE INTO config VALUES('last',?)", (now(),))


if __name__ == "__main__":
    main()
