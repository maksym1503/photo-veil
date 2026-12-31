"""Single-user loopback workspace with one capability-bound local command endpoint."""

import secrets
import sqlite3
import sys
import threading
import commands
import reporting
from pathlib import Path

import datetime as dt
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import re
import tomllib
import subprocess

from memory import (
    BASE,
    HOME,
    ROLES,
    FIELDS,
    connect,
    records,
    comparisons,
    signals,
    due,
    ZONE,
)
from meetings import cohort
from apple import apple_snapshot
from actions import get
from council import councils
from inference import limits

TOKEN = secrets.token_urlsafe(32)
MAX_BODY = 16384


def wake():
    # Fixed local worker only. If the calendar owns the lock, a later tick drains the queue.
    try:
        proc = subprocess.Popen(
            [sys.executable, str(BASE / "studio.py"), "dispatch"],
            cwd=BASE,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
        )
        threading.Thread(target=proc.wait, daemon=True).start()
    except OSError:
        pass


def unique_object(items):
    if len(dict(items)) != len(items):
        raise ValueError("Duplicate key")
    return dict(items)


PORT = 8743
FILES = {
    "/": "web/index.html",
    "/app.js": "web/app.js",
    "/workspace.js": "web/workspace.js",
    "/workspace.css": "web/workspace.css",
    "/founder.svg": "web/founder.svg",
    **{f"/avatars/{n}.webp": f"web/avatars/{n}.webp" for n in range(1, 22)},
    "/app.css": "web/app.css",
    "/demo/": "demo/index.html",
    "/demo/demo.css": "demo/demo.css",
    "/demo/demo.js": "demo/demo.js",
}
MIME = {
    "webp": "image/webp",
    "svg": "image/svg+xml",
    "js": "text/javascript",
    "css": "text/css",
    "html": "text/html",
}


def inventory(root):
    skills = {}
    for file in sorted((root / ".agents/skills").glob("studio-*/SKILL.md")):
        skills[file.parent.name] = (
            file.read_text().split("description: ", 1)[1].splitlines()[0]
        )
    pins = {}
    for f in [root / ".codex/config.toml", *(root / ".codex/agents").glob("*.toml")]:
        role = tomllib.loads(f.read_text())
        pins[role.get("name", "root")] = (
            role["model"] + " · " + role["model_reasoning_effort"]
        )
    adrs = []
    for f in sorted(
        (root / "Documentation/Engineering/Decisions").glob("[0-9]*.md"), reverse=True
    ):
        adrs.append(dict(name=f.stem, title=f.read_text().splitlines()[0].lstrip("# ")))
    return dict(
        skills=skills,
        pins=pins,
        adrs=adrs,
        revision=subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=root, text=True
        ).strip(),
    )


def snapshot(db):
    result = {k: records(db, k) for k in FIELDS}
    for k in ("decision", "priority", "inbox", "issue", "release"):
        result[k] = list({r["id"]: r for r in result[k]}.values())
    result["meeting"] += [
        dict(json.loads(row["body"]), at=row["at"])
        for row in db.execute("SELECT * FROM meetings ORDER BY slot DESC LIMIT 100")
    ]
    result["meeting"].sort(key=lambda m: m["at"], reverse=True)
    result["metric"] = [
        x
        for x in {
            (m["source"], m["date"], m["metric"]): m for m in result["metric"]
        }.values()
        if x["value"] is not None
    ]
    s = signals(db)
    t = dt.datetime.now(dt.timezone.utc)
    lab = s.get("growth", {}).get("data") or {}
    observed = s.get("growth", {}).get("at")
    growth_day = dt.datetime.fromisoformat(observed).date() if observed else t.date()
    meta = BASE / "registry.json"
    registry = json.loads(meta.read_text()) if meta.exists() else inventory(BASE.parent)
    images = [
        f.name
        for f in (HOME / "evidence").glob("*.png")
        if re.fullmatch(r"[a-z0-9-]+\.png", f.name) and not f.is_symlink()
    ]
    return dict(
        **result,
        councils=councils(db)[:90],
        actions=get(db, "actions", []),
        commands=commands.snapshot(db),
        business=reporting.business(db),
        apple=apple_snapshot(db),
        limits=limits(),
        **registry,
        signals=s,
        roles=ROLES,
        impact=comparisons(db),
        due=due(db, t),
        images=sorted(images),
        date=str(t.astimezone(ZONE).date()),
        cohorts=[
            dict(h=h, **cohort(lab, growth_day, h, 7, i))
            for h in (24, 72)
            for i in (0, 1)
        ],
    )


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(8)

    def log_message(self, *args):
        pass

    def reply(self, status, data):
        body = json.dumps(data, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        host = f"127.0.0.1:{self.server.server_port}"
        h = self.headers
        if (
            self.path != "/command"
            or h.get_all("Host") != [host]
            or h.get_all("Origin") != ["http://" + host]
            or h.get_all("Sec-Fetch-Site", ["same-origin"]) != ["same-origin"]
            or h.get_all("Content-Type") != ["application/json"]
            or h.get_all("X-Studio-Token") != [TOKEN]
            or h.get_all("Transfer-Encoding")
        ):
            return self.reply(403, {"status": "denied"})
        lengths = h.get_all("Content-Length", [])
        if (
            len(lengths) != 1
            or not re.fullmatch(r"[1-9][0-9]{0,4}", lengths[0])
            or int(lengths[0]) > MAX_BODY
        ):
            return self.reply(413, {"status": "size"})
        try:
            raw = self.rfile.read(int(lengths[0]))
            if len(raw) != int(lengths[0]):
                raise ValueError()
            value = json.loads(raw.decode("utf8"), object_pairs_hook=unique_object)
            db = connect()
            try:
                db.execute("PRAGMA busy_timeout=1500")
                with db:
                    db.execute("BEGIN IMMEDIATE")
                    result = commands.submit(db, value)
            finally:
                db.close()
        except (
            ValueError,
            TypeError,
            KeyError,
            AttributeError,
            OverflowError,
            RecursionError,
        ):
            return self.reply(400, {"status": "invalid"})
        except (sqlite3.Error, OSError, subprocess.SubprocessError):
            return self.reply(503, {"status": "busy"})
        if result.get("status") == "queued":
            wake()
        self.reply(
            409 if result.get("status") in ("conflict", "stale") else 200, result
        )

    def do_GET(self):
        host = f"127.0.0.1:{self.server.server_port}"
        if (
            self.headers.get_all("Host") != [host]
            or self.headers.get("Origin", "http://" + host) != "http://" + host
            or self.headers.get("Sec-Fetch-Site", "none") not in ("same-origin", "none")
        ):
            return self.send_error(403)
        if self.path == "/favicon.ico":
            self.send_response(204)
            return self.end_headers()
        if self.path == "/data":
            db = connect()
            try:
                db.execute("BEGIN")
                body = json.dumps(
                    snapshot(db) | {"token": TOKEN}, allow_nan=False
                ).encode()
            finally:
                db.close()
            mime = "application/json"
        elif self.path in FILES:
            file = BASE / FILES[self.path]
            body = file.read_bytes()
            mime = MIME[file.suffix[1:]]
        elif re.fullmatch(r"/evidence/[a-z0-9-]+\.png", self.path):
            file = HOME / self.path[1:]
            if (
                not file.is_file()
                or file.is_symlink()
                or file.resolve().parent != HOME / "evidence"
            ):
                return self.send_error(404)
            body = file.read_bytes()
            mime = "image/png"
        else:
            return self.send_error(404)
        self.send_response(200)
        for k, v in {
            "Cache-Control": "no-store",
            "Content-Type": mime,
            "Content-Length": str(len(body)),
            "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'",
            "Cross-Origin-Resource-Policy": "same-origin",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
        }.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)


def serve():
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
