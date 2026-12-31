"""Install a private snapshot, keeping unattended execution outside the mutable checkout."""

import datetime as dt
import fcntl
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile

from memory import BASE, HOME, ZONE, connect
from server import inventory

DOMAIN = f"gui/{os.getuid()}"
AGENTS = Path.home() / "Library/LaunchAgents"
TARGET = HOME / "app"
JOBS = ("serve", "tick")


def launch(*args, required=True):
    return subprocess.run(
        ["launchctl", *args],
        check=required,
        stdout=subprocess.DEVNULL,
        stderr=None if required else subprocess.DEVNULL,
    )


def label(job):
    return "local.studioos.veil." + job


def unload():
    for job in JOBS:
        name = label(job)
        plist = AGENTS / (name + ".plist")
        if plist.exists():
            if plistlib.loads(plist.read_bytes()).get("WorkingDirectory") != str(
                TARGET
            ):
                raise ValueError("Another service owns this label")
            launch("bootout", DOMAIN + "/" + name, required=False)
            plist.unlink()


def install():
    db = connect()
    with tempfile.TemporaryDirectory(dir=HOME) as temp:
        dest = Path(temp) / "app"
        dest.mkdir()
        for filename in [
            "studio",
            "apple_client",
            "commands",
            "reporting",
            "business",
            "agenda",
            "council",
            "intelligence",
            "inference",
            "discovery",
            "apple",
            "actions",
            "server",
            "policy",
            "collect",
            "specialist",
            "memory",
            "meetings",
        ]:
            shutil.copyfile(BASE / (filename + ".py"), dest / (filename + ".py"))
        for asset in (
            "roles.json",
            "research.json",
            "web/index.html",
            "web/app.css",
            "web/app.js",
            "web/workspace.js",
            "web/workspace.css",
            "web/founder.svg",
            *(f"web/avatars/{n}.webp" for n in range(1, 22)),
            "demo/index.html",
            "demo/demo.js",
            "demo/demo.css",
        ):
            (dest / asset).parent.mkdir(exist_ok=True)
            shutil.copyfile(BASE / asset, dest / asset)
        (dest / "registry.json").write_text(json.dumps(inventory(BASE.parent)))
        (dest / "project.txt").write_text(str(BASE.parent))
        lab = BASE.parent / "marketing/threads-growth-engine"
        (dest / "lab").mkdir()
        for directory in ("src", "scripts"):
            (dest / "lab" / directory).mkdir()
        for filename in ("package.json", "scripts/studio-plan.ts"):
            shutil.copyfile(lab / filename, dest / "lab" / filename)
        for file in (lab / "src").rglob("*.ts"):
            if file.is_symlink():
                raise ValueError("Unexpected source symlink")
            copy = dest / "lab" / file.relative_to(lab)
            copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(file, copy)
        # Copy the existing dependency tree once per install. Never source project .dev.vars.
        # APFS copy-on-write clone avoids a second full workerd binary allocation.
        subprocess.run(
            [
                "/bin/cp",
                "-cR",
                str(lab / "node_modules"),
                str(dest / "lab/node_modules"),
            ],
            check=True,
        )
        for p in (dest / "lab/node_modules").rglob("*"):
            if p.is_symlink() and not p.resolve().is_relative_to(dest):
                raise ValueError("External dependency symlink")
        config = json.loads((lab / "wrangler.jsonc").read_text())
        (dest / "lab/wrangler.jsonc").write_text(
            json.dumps(
                {
                    key: config[key]
                    for key in (
                        "name",
                        "account_id",
                        "d1_databases",
                        "compatibility_date",
                    )
                }
            )
        )
        unload()
        prior = HOME / "previous-app"
        if prior.exists():
            shutil.rmtree(prior)
        if TARGET.exists():
            TARGET.rename(prior)
        dest.rename(TARGET)
    with db:
        db.execute(
            "INSERT OR IGNORE INTO config VALUES('installed',?)",
            (str(dt.datetime.now(ZONE).date()),),
        )
    AGENTS.mkdir(exist_ok=True)
    for job in JOBS:
        name = label(job)
        plist = AGENTS / (name + ".plist")
        config = dict(
            Label=name,
            ProgramArguments=[sys.executable, str(TARGET / "studio.py"), job],
            WorkingDirectory=str(TARGET),
            RunAtLoad=True,
            Umask=63,
            EnvironmentVariables=dict(
                PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
            ),
        )
        if job == "tick":
            # Calendar triggers coalesce after sleep. The DB owns Warsaw eligibility.
            config["StartCalendarInterval"] = [{"Minute": n} for n in range(0, 60, 15)]
        else:
            config["KeepAlive"] = True
        plist.write_bytes(plistlib.dumps(config))
        launch("bootstrap", DOMAIN, str(plist))


if __name__ == "__main__":
    if sys.argv[1:] == ["install"]:
        connect().close()
        with (HOME / "calendar.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            install()
    elif sys.argv[1:] == ["stop"]:
        unload()
    else:
        sys.exit("Pass install or stop")
