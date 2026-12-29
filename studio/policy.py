"""Classification, explicit model resolution and revision-bound review policy."""

import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path

PROFILES = [
    (None, None),
    ("gpt-6-luna", "low"),
    ("gpt-6-luna", "medium"),
    ("gpt-6.2-sol", "high"),
    ("gpt-6.3-astra", "high"),
]
SCOPES = {
    "critical",
    "standard",
    "feature",
    "ui",
    "architecture",
    "localization",
    "privacy",
    "commerce",
    "release",
}
OUTCOMES = {"APPROVED", "CHANGES_REQUESTED", "BLOCKED", "NOT_APPLICABLE"}
GATES = {
    "critical": {"review", "cto"},
    "standard": {"review"},
    "feature": {"review", "qa"},
    "ui": {"design"},
    "architecture": {"cto", "review", "qa"},
    "localization": {"language", "design"},
    "privacy": {"privacy", "cto", "review", "qa"},
    "commerce": {"commerce", "review"},
    "release": {"owner"},
}
ENVELOPE = "studio/review.json"
CRITICAL = {"critical", "architecture", "privacy", "commerce", "release"}


def critical_profile(model, effort):
    return model == PROFILES[4][0] and effort in {
        "high",
        "xhigh",
        "max",
        "ultra",
        "persistent",
    }


def classify(facts, available):
    levels = dict(
        complexity=0,
        finance=0,
        architecture=0,
        privacy=0,
        irreversibility=0,
        creativity=0,
        reasoning=0,
        resources=0,
        failures=0,
    )
    if facts.keys() - (levels.keys() | {"scopes"}):
        raise ValueError("unknown routing field")
    levels.update({k: facts[k] for k in levels if k in facts})
    if any(type(n) != int or n not in range(5) for n in levels.values()):
        raise ValueError("expected 0–4")
    scopes = set(facts.get("scopes", []))
    if scopes - SCOPES:
        raise ValueError("unknown scope")
    if levels["architecture"] or levels["irreversibility"]:
        scopes.add("architecture")
    if levels["privacy"]:
        scopes.add("privacy")
    floor = (
        4
        if scopes & CRITICAL
        or any(levels[k] for k in ("architecture", "privacy", "irreversibility"))
        else 2 if scopes else 0
    )
    tier = max(
        floor,
        levels["complexity"],
        levels["reasoning"],
        levels["finance"],
        levels["creativity"],
        min(3, levels["resources"]),
    )
    failures = levels["failures"]
    if failures:
        tier = min(4, max(3, tier + failures))
    if tier >= 2:
        scopes.add("standard")
    if tier == 4:
        scopes.add("critical")
    model, effort = PROFILES[tier]
    status = "ready"
    if tier and effort not in available.get(model, []):
        status = "blocked: verify and explicitly select replacement"
    if failures >= 2:
        status = "blocked: CTO reassessment before another attempt"
    return dict(
        tier=f"L{tier}",
        requested=model,
        effort=effort,
        status=status,
        rationale={k: v for k, v in levels.items() if v},
        scopes=sorted(scopes),
        gates=sorted(required(scopes)),
        escalation=failures,
    )


def required(scopes):
    return set().union(*(GATES[s] for s in scopes))


def infer(paths):
    scopes = set()
    for path in paths:
        p = path.lower()
        if path == ENVELOPE or p.endswith(".md") and not p.startswith(".agents/"):
            continue
        if p.endswith(
            (
                ".py",
                ".js",
                ".ts",
                ".swift",
                ".sh",
                ".mjs",
                ".sql",
                ".toml",
                ".yml",
                ".yaml",
            )
        ) or p.startswith(".agents/"):
            scopes.add("standard")
            if p.startswith(".agents/") and p.endswith(".md"):
                continue
        if p.startswith(("sources/", "studio/", "marketing/", "supabase/")):
            scopes.add("feature")
        if p.startswith((".github/", ".codex/", "supabase/", "studio/")) or re.search(
            r"config|workflow|migration|worker\.|schema|package.swift|\.xcodeproj|validate_orchestration",
            p,
        ):
            scopes.add("architecture")
        if re.search(
            r"\.xcstrings$|\.strings(dict)?$|\.lproj/|localiz|studio/demo/", p
        ):
            scopes.add("localization")
        if re.search(
            r"\.(html|css|jsx|tsx|storyboard|xib)$|/public/|studio/web/|view|screen|home\.swift|/ui/",
            p,
        ):
            scopes.add("ui")
        if re.search(
            r"privacy|auth|security|metadata|credential|supabase/|cloudsync|studio/(collect|server|memory)",
            p,
        ):
            scopes.add("privacy")
        if re.search(r"storekit|commerce|subscription|purchase|paywall|allowance", p):
            scopes.add("commerce")
    if scopes & CRITICAL:
        scopes.add("critical")
    return scopes


def git(*args):
    return subprocess.check_output(
        ["git", *args], cwd=Path(__file__).resolve().parents[1]
    )


def revision(base, head):
    listing = git("ls-tree", "-rz", head)
    rows = [
        r
        for r in listing.split(b"\0")
        if r and r.split(b"\t", 1)[1] != ENVELOPE.encode()
    ]
    digest = hashlib.sha256(b"\0".join(rows)).hexdigest()
    paths = (
        git("diff", "--no-renames", "--name-only", "-z", base, head)
        .decode()
        .split("\0")[:-1]
    )
    return digest, paths


def validate(record, base, digest, mandatory):
    def check(ok, msg):
        if not ok:
            raise ValueError(msg)

    check(record["base"] == base and record["digest"] == digest, "stale base or tree")
    scopes = set(record["scopes"])
    check(
        mandatory <= scopes <= SCOPES, f"missing or unknown scope: {mandatory-scopes}"
    )
    check(
        not scopes & CRITICAL or "critical" in scopes, "missing critical review scope"
    )
    authors = record["implementers"]
    check(
        type(authors) is list and authors and all(a.strip() for a in authors),
        "missing author",
    )
    sessions = record["implementerSessions"]
    check(
        type(sessions) is list
        and len(sessions) == len(authors)
        and all(s.strip() for s in sessions),
        "missing author sessions",
    )
    latest = {}
    for entry in record["reviews"]:
        gate = entry["gate"]
        check(gate in set().union(*GATES.values()), "unknown gate")
        check(
            entry["session"].strip().casefold()
            not in {s.strip().casefold() for s in sessions},
            "implementer session",
        )
        check(entry["outcome"] in OUTCOMES, "unknown outcome")
        check(
            entry["actor"].strip()
            and entry["actor"].strip().casefold()
            not in {a.strip().casefold() for a in authors},
            "self review",
        )
        check(
            entry["evidence"].strip() and entry["session"].strip(),
            "missing evidence or session",
        )
        if gate == "owner":
            check(
                entry["actor"] == "Maksym" and entry["kind"] == "owner",
                "owner authorization required",
            )
        else:
            check(
                entry["kind"] == "agent"
                and entry["requested"].strip()
                and entry["observed"].strip()
                and entry["effort"]
                in ("low", "medium", "high", "xhigh", "max", "ultra", "persistent"),
                "independent agent required",
            )
        if (
            gate in {"review", "cto"}
            and entry["outcome"] == "APPROVED"
            and "critical" in scopes
        ):
            check(
                critical_profile(entry["observed"], entry["effort"]),
                "critical reviewer model mismatch",
            )
        if gate == "design" and entry["outcome"] == "APPROVED":
            check(
                re.search(r"\.(png|jpe?g|webp)\b", entry["evidence"], re.I),
                "render evidence required",
            )
        if entry["outcome"] == "CHANGES_REQUESTED":
            check(entry["finding"].strip(), "actionable finding required")
        latest[gate] = entry
    for gate in required(scopes) | set(latest):
        r = latest.get(gate)
        check(
            r
            and r["digest"] == digest
            and (
                r["outcome"] == "APPROVED"
                or (gate not in required(scopes) and r["outcome"] == "NOT_APPLICABLE")
            ),
            f"{gate} not accepted",
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--route", help="JSON risk factors, each 0–4, and scopes")
    parser.add_argument("--base")
    parser.add_argument("--head", default="HEAD")
    parser.add_argument("--inspect", action="store_true")
    args = parser.parse_args()
    if args.route:
        from specialist import catalog

        facts = json.loads(args.route)
        print(
            json.dumps(
                classify(facts, {} if not any(facts.values()) else catalog()), indent=2
            )
        )
    else:
        if not args.base:
            parser.error("--base required")
        base = git("rev-parse", "--verify", args.base + "^{commit}").decode().strip()
        digest, paths = revision(base, args.head)
        scopes = infer(paths)
        print(
            json.dumps(
                dict(
                    base=base,
                    digest=digest,
                    scopes=sorted(scopes),
                    gates=sorted(required(scopes)),
                )
            )
        )
        if not args.inspect and (scopes or ENVELOPE in paths):
            validate(
                json.loads(git("show", args.head + ":" + ENVELOPE)),
                base,
                digest,
                scopes,
            )
