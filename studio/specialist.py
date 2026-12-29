"""One explicit local read-only role invocation. No background model calls."""

import argparse
import json
from pathlib import Path
import subprocess
import sys
import time
import tomllib

ROOT = Path(__file__).resolve().parents[1]


def catalog():
    raw = subprocess.check_output(["codex", "debug", "models"], cwd=ROOT, timeout=30)
    return {
        m["slug"]: [e["effort"] for e in m["supported_reasoning_levels"]]
        for m in json.loads(raw)["models"]
        if m["visibility"] == "list"
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=["designer", "reviewer", "cto", "qa"])
    parser.add_argument("prompt")
    parser.add_argument("--image", type=Path, action="append", default=[])
    args = parser.parse_args()
    role = tomllib.loads((ROOT / ".codex/agents" / (args.role + ".toml")).read_text())
    model, effort = role["model"], role["model_reasoning_effort"]
    if effort not in catalog().get(model, []):
        sys.exit(f"BLOCKED: {model}/{effort} unavailable")
    cmd = [
        "codex",
        "exec",
        "--strict-config",
        "--no-subagents",
        "--no-read-memories",
        "--sandbox",
        "read-only",
        "--json",
        "--model",
        model,
        "--effort",
        effort,
    ]
    for path in args.image:
        cmd.extend(["--image", str(path.resolve())])
    start = time.monotonic()
    report = dict(role=args.role, requested=model, effort=effort, messages=[])
    cmd += [
        "--",
        role["developer_instructions"]
        + "\nRead-only delegated assignment. No external actions.\n"
        + args.prompt,
    ]
    with subprocess.Popen(
        cmd, cwd=ROOT, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True
    ) as proc:
        for line in proc.stdout:
            event = json.loads(line)
            if event["type"] == "thread.started":
                report["thread"] = event["thread_id"]
            if event["type"] == "turn.completed":
                report["usage"] = event.get("usage")
            if (
                event["type"] == "item.completed"
                and event["item"]["type"] == "agent_message"
            ):
                report["messages"].append(event["item"]["text"])
        report.update(seconds=round(time.monotonic() - start), exit=proc.wait())
    print(json.dumps(report, ensure_ascii=False, indent=2))
    sys.exit(report["exit"] or int("usage" not in report))


if __name__ == "__main__":
    main()
