"""One disposable, noninteractive ChatGPT subscription invocation per contribution."""

import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

from memory import BASE, HOME, ZONE, now
from policy import classify

DEFAULTS = {
    "primary": 84,
    "secondary": 78,
    "callsPerDay": 32,
    "callsPerTick": 22,
    "tokensPerDay": 450000,
}
DISABLED = "code_mode_host goals sleep_tool hooks shell_tool unified_exec plugins apps browser_use computer_use view_image image_generation remote_plugin skill_mcp_dependency_install multi_agent_v2".split()
ENV = dict(
    PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin",
    HOME=str(Path.home()),
    LANG="en_US.UTF-8",
)
if os.getenv("TMPDIR"):
    ENV["TMPDIR"] = os.environ["TMPDIR"]


def limits(home=HOME):
    path = home / "limits.json"
    values = json.loads(path.read_text()) if path.exists() else {}
    if not isinstance(values, dict) or values.keys() - DEFAULTS.keys():
        raise ValueError("Invalid resource limits")
    for k, v in values.items():
        if type(v) is not int or not 0 <= v <= (
            90 if k in ("primary", "secondary") else DEFAULTS[k]
        ):
            raise ValueError("Invalid resource limit")
    return DEFAULTS | values


def preflight():
    raw = subprocess.check_output(
        [sys.executable, str(BASE / "collect.py"), "guard"],
        timeout=30,
        env=ENV,
        stderr=subprocess.DEVNULL,
    )
    return json.loads(raw)


def capacity(windows, budget, calls, instant):
    day = instant.astimezone(ZONE).date()
    today = [
        x
        for x in calls
        if dt.datetime.fromisoformat(x["at"]).astimezone(ZONE).date() == day
    ]
    # Missing counters count against the whole remaining daily allowance.
    # This applies across slots, including interrupted and unsuccessful calls.
    tokens = 0
    for attempt in today:
        u = attempt.get("usage")
        if not isinstance(u, dict) or any(
            type(u.get(k)) is not int or u[k] < 0
            for k in ("input_tokens", "output_tokens")
        ):
            return "Usage unknown. Daily budget reserved until Warsaw midnight"
        tokens += u["input_tokens"] + u["output_tokens"]
    if len(today) >= budget["callsPerDay"] or tokens >= budget["tokensPerDay"]:
        return "Daily meeting budget"
    for key in ("primary", "secondary"):
        w = windows.get(key) or {}
        used = w.get("usedPercent")
        if (
            type(used) is not int
            or not 0 <= used <= 100
            or type(w.get("resetsAt")) is not int
            or w["resetsAt"] <= instant.timestamp()
        ):
            return "Subscription, billing or fresh quota unavailable"
        if used >= budget[key]:
            return (
                key
                + " reserve until "
                + dt.datetime.fromtimestamp(w["resetsAt"], ZONE).isoformat()
            )
    return None


def route(role, stage, available, failures=0):
    level = (
        4
        if role == "CTO" or stage == "resolution"
        else (
            3
            if role in ("Studio Director", "Product Manager") and stage == "analysis"
            else 2
        )
    )
    return classify(
        dict(complexity=level, reasoning=level, failures=failures), available
    )


def answer_error(value, schema, path=""):
    # Validate exactly the same bounded subset sent to the structured-output provider.
    kind = schema["type"]
    if kind == "object":
        if type(value) is not dict:
            return f"{path or 'result'} — очікувався об’єкт"
        for key in schema["required"]:
            if key not in value:
                return f"{path}{key} — немає обов’язкового поля"
        if value.keys() - schema["properties"].keys():
            return f"{path or 'result'} — зайві поля"
        for key, prop in schema["properties"].items():
            if key in value:
                err = answer_error(
                    value[key],
                    prop,
                    (path + "." if path and not path.endswith(".") else path) + key,
                )
                if err:
                    return err
    elif kind == "array":
        if type(value) is not list or len(value) > schema["maxItems"]:
            return f"{path} — очікується список до {schema['maxItems']} пунктів"
        for i, v in enumerate(value):
            err = answer_error(v, schema["items"], f"{path}[{i}].")
            if err:
                return err
    elif kind == "integer":
        if type(value) is not int or value not in schema["enum"]:
            return f"{path} — число поза дозволеним переліком"
    elif (
        type(value) is not str
        or not value.strip()
        or "\x00" in value
        or any(0xD800 <= ord(c) <= 0xDFFF for c in value)
    ):
        return f"{path} — потрібен непорожній коректний текст"
    elif "enum" in schema and value not in schema["enum"]:
        return f"{path} — недопустимий варіант"
    elif "maxLength" in schema and len(value) > schema["maxLength"]:
        return f"{path} — {len(value)} символів, дозволено {schema['maxLength']}"
    return None


def execute(prompt, schema, selection):
    with tempfile.TemporaryDirectory() as tmp:
        spec = Path(tmp) / "format.json"
        spec.write_text(json.dumps(schema))
        args = [
            "codex",
            "--no-daemon",
            "-a",
            "never",
            "exec",
            "--ephemeral",
            "--ignore-user-config",
            "--no-read-memories",
            "--no-subagents",
            "--strict-config",
            "--skip-git-repo-check",
            "--web-search",
            "disabled",
            "--sandbox",
            "read-only",
            "--enable",
            "skip_host_skill_discovery",
        ]
        for flag in DISABLED:
            args.extend(["--disable", flag])
        for option in (
            'approval_policy="never"',
            'forced_login_method="chatgpt"',
            'model_provider="openai"',
            "project_doc_max_bytes=0",
        ):
            args.extend(["-c", option])
        args.extend(
            [
                "--model",
                selection["requested"],
                "--effort",
                selection["effort"],
                "--output-schema",
                str(spec),
                "--json",
                "-",
            ]
        )
        start = time.monotonic()
        result = subprocess.run(
            args,
            input=prompt,
            text=True,
            cwd=tmp,
            env=ENV,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=420,
        )
        receipt = dict(
            seconds=round(time.monotonic() - start, 1), ended=now(), observed=None
        )
        message = None
        reason = "Failed invocation"
        failed = False
        terminal = 0
        for line in result.stdout.splitlines():
            event = json.loads(line)
            item = event.get("item", {})
            kind = event.get("type")
            if kind == "thread.started":
                receipt["session"] = hashlib.sha256(
                    event["thread_id"].encode()
                ).hexdigest()[:16]
            if kind == "turn.completed":
                terminal += 1
                counters = event.get("usage")
                if (
                    not isinstance(counters, dict)
                    or not {"input_tokens", "output_tokens"} <= counters.keys()
                ):
                    return receipt, None, "Missing token counters"
                if (
                    any(
                        type(counters.get(k, 0)) is not int or counters.get(k, 0) < 0
                        for k in (
                            "input_tokens",
                            "output_tokens",
                            "cached_input_tokens",
                            "reasoning_output_tokens",
                        )
                    )
                    or counters.get("cached_input_tokens", 0) > counters["input_tokens"]
                    or counters.get("reasoning_output_tokens", 0)
                    > counters["output_tokens"]
                ):
                    return receipt, None, "Invalid token counters"
                receipt["usage"] = {
                    k: v
                    for k, v in (event.get("usage") or {}).items()
                    if k
                    in (
                        "input_tokens",
                        "output_tokens",
                        "cached_input_tokens",
                        "reasoning_output_tokens",
                    )
                    and type(v) is int
                }
            if kind == "item.completed" and item.get("type") == "agent_message":
                message = item["text"]
            if kind in ("error", "turn.failed") or item.get("type") == "error":
                if (
                    kind in ("error", "turn.failed")
                    or item.get("severity") != "warning"
                ):
                    failed = True
                error = line.lower()
                if any(
                    word in error
                    for word in (
                        "usage limit",
                        "rate limit",
                        "quota",
                        "usage_limit",
                        "429",
                        "capacity",
                    )
                ):
                    reason = "Resource limit"
                if (
                    "fallback" in error
                    or "switched to" in error
                    or "routed to" in error
                ):
                    return receipt, None, "Unexpected model substitution"
            elif item and item.get("type") not in ("agent_message", "reasoning"):
                return receipt, None, "Unexpected tool or item"
        if (
            failed
            or terminal != 1
            or result.returncode
            or not message
            or not receipt.get("session")
            or "usage" not in receipt
        ):
            return receipt, None, reason
        try:
            return receipt, json.loads(message), None
        except ValueError:
            return receipt, None, "Malformed contribution"
