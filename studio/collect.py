"""Fixed read-only requests. Raw provider output is never written to Studio."""

from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

from memory import BASE, store_signal
from specialist import catalog

APP = "6822230720"
REPO = "maksym1503/photo-veil"
installed = (BASE / "project.txt").exists()
PROJECT = Path((BASE / "project.txt").read_text()) if installed else BASE.parent
LAB = BASE / "lab" if installed else PROJECT / "marketing/threads-growth-engine"
WRANGLER = str(LAB / "node_modules/.bin/wrangler")
SQL = """
WITH a AS (SELECT account_id id,account_id||'/'||generation scope FROM account_context
 WHERE id=1 AND reviewed=1 AND account_id='29299915606355199')
SELECT (SELECT json_extract(value,'$.pause') FROM settings WHERE id=1) paused,
 (SELECT inventory_count FROM live_health WHERE account_id=a.id) inventory,
 (SELECT inventory_checked_at FROM live_health WHERE account_id=a.id) checked,
 (SELECT count(*) FROM posts WHERE account_id=a.id AND status='published') published,
 (SELECT count(*) FROM posts WHERE account_id=a.id AND status='approved' AND scheduled_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) upcoming,
 (SELECT count(*) FROM posts WHERE account_id=a.id AND status IN ('failed','ambiguous')) exceptions,
 (SELECT max(published_at) FROM posts WHERE account_id=a.id) lastPost,
 (SELECT count(*) FROM lab_cards WHERE scope=a.scope AND status='proposed') proposed,
 (SELECT max(at) FROM lab_runs WHERE scope=a.scope) lastRun FROM a;
SELECT day,model,count(*) calls,sum(reserved) reserved,sum(status='accepted') accepted,
 sum(status='quality check declined') declined,sum(prompt_tokens) input,sum(completion_tokens) output
 FROM lab_inference WHERE day>=date('now','-30 days') GROUP BY day,model ORDER BY day DESC;
SELECT json_extract(j.value,'$.status') status,json_extract(j.value,'$.arms[0].n') pairs
 FROM json_each((SELECT experiments FROM lab_runs,account_context c WHERE
 c.reviewed=1 AND scope=c.account_id||'/'||c.generation ORDER BY at DESC LIMIT 1)) j;
WITH sample AS (
 SELECT date(published_at) day,window_hours h,metrics_json,
 (julianday(observed_at)-julianday(published_at))*24 age,
 json_extract(metrics_json,'$.views') views,json_extract(metrics_json,'$.likes') likes,
 json_extract(metrics_json,'$.replies') replies,json_extract(metrics_json,'$.reposts') reposts,
 json_extract(metrics_json,'$.quotes') quotes
 FROM posts JOIN snapshots ON snapshots.post_id=posts.id JOIN account_context c ON c.account_id=posts.account_id
 WHERE c.reviewed=1 AND status='published' AND window_hours IN (24,72)
 AND published_at>=date('now','-67 days')),
 clean AS (SELECT *, age>=h AND age<h+24 AND json_type(metrics_json,'$.views') IN ('integer','real') AND views=cast(views as integer) AND views<=9007199254740991 AND views>0
 AND json_type(metrics_json,'$.likes') IN ('integer','real') AND likes=cast(likes as integer) AND likes<=9007199254740991 AND json_type(metrics_json,'$.replies') IN ('integer','real') AND replies=cast(replies as integer) AND replies<=9007199254740991 AND json_type(metrics_json,'$.reposts') IN ('integer','real') AND reposts=cast(reposts as integer) AND reposts<=9007199254740991
 AND json_type(metrics_json,'$.quotes') IN ('integer','real') AND quotes=cast(quotes as integer) AND quotes<=9007199254740991 AND min(likes,replies,reposts,quotes)>=0 ok FROM sample)
 SELECT day,h,count(*) rows,count(CASE WHEN ok THEN 1 END) n,
 sum(CASE WHEN ok THEN views END) views,sum(CASE WHEN ok THEN likes+replies+reposts+quotes END) actions
 FROM clean GROUP BY day,h ORDER BY day DESC;
SELECT date(published_at) day,count(*) n FROM posts p JOIN account_context c ON p.account_id=c.account_id
 WHERE reviewed=1 AND status='published' AND published_at>=date('now','-67 days') GROUP BY day ORDER BY day DESC;
WITH sample AS (
 SELECT date(published_at) day,window_hours h,metrics_json,
 CASE WHEN posts.hook_type IN ('tip','question','checklist','observation','contrast','scenario','product_demo','humor','practical tip','punchline','demonstration') THEN posts.hook_type ELSE 'other' END format,
 CASE json_extract(cards.payload,'$.origin') WHEN 'Workers AI · original' THEN 'Workers AI'
 WHEN 'Editorial text' THEN 'Editorial' WHEN 'Fictional AI photo' THEN 'AI photo'
 WHEN 'Original photo diary' THEN 'Photo diary' WHEN 'Simulator' THEN 'Simulator' ELSE 'Unclassified' END origin,
 CASE WHEN posts.campaign_link IS NOT NULL THEN 1 ELSE 0 END linked,
 (julianday(observed_at)-julianday(published_at))*24 age,
 json_extract(metrics_json,'$.views') views,json_extract(metrics_json,'$.likes') likes,
 json_extract(metrics_json,'$.replies') replies,json_extract(metrics_json,'$.reposts') reposts,
 json_extract(metrics_json,'$.quotes') quotes
 FROM posts JOIN snapshots ON snapshots.post_id=posts.id JOIN account_context c ON c.account_id=posts.account_id
 LEFT JOIN lab_cards cards ON cards.post_id=posts.id AND cards.scope=c.account_id||'/'||c.generation
 WHERE c.reviewed=1 AND posts.status='published' AND window_hours IN (24,72)
 AND published_at>=date('now','-10 days')),
 clean AS (SELECT *, age>=h AND age<h+24 AND json_type(metrics_json,'$.views') IN ('integer','real') AND views=cast(views as integer) AND views<=9007199254740991 AND views>0
 AND json_type(metrics_json,'$.likes') IN ('integer','real') AND likes=cast(likes as integer) AND likes<=9007199254740991 AND json_type(metrics_json,'$.replies') IN ('integer','real') AND replies=cast(replies as integer) AND replies<=9007199254740991 AND json_type(metrics_json,'$.reposts') IN ('integer','real') AND reposts=cast(reposts as integer) AND reposts<=9007199254740991
 AND json_type(metrics_json,'$.quotes') IN ('integer','real') AND quotes=cast(quotes as integer) AND quotes<=9007199254740991 AND min(likes,replies,reposts,quotes)>=0 ok FROM sample)

 SELECT format,origin,count(*) n,sum(views) views,sum(likes+replies+reposts+quotes) actions,
 sum(replies) replies,sum(linked) links FROM clean WHERE ok AND h=72
 AND day>=date('now','-10 days') AND day<date('now','-3 days') GROUP BY format,origin;
SELECT date(observed_at) day,json_extract(metrics_json,'$.followers_count.data[0].total_value.value') followers,
 (SELECT sum(json_extract(l.value,'$.value')) FROM json_each(s.metrics_json,'$.clicks.data[0].link_total_values') l
 WHERE json_extract(l.value,'$.link_url') LIKE 'https://apps.apple.com/%/id6822230720'
 AND json_type(l.value,'$.value')='integer') storeLinkClicks FROM account_snapshots s JOIN account_context c
 ON c.account_id=s.account_id WHERE c.reviewed=1 AND observed_at>=date('now','-8 days')
 ORDER BY observed_at DESC LIMIT 10;
SELECT count(*) observed,count(CASE WHEN status='sent' THEN 1 END) sent FROM lab_inbox i JOIN account_context c
 ON i.scope=c.account_id||'/'||c.generation WHERE c.reviewed=1 AND i.at>=date('now','-7 days');
"""


def call(*args, cwd=BASE, timeout=35):
    r = subprocess.run(
        args,
        cwd=cwd,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        timeout=timeout,
        env={**os.environ, "GH_PROMPT_DISABLED": "1", "WRANGLER_SEND_METRICS": "false"},
    )
    if r.returncode or len(r.stdout) > 4_000_000:
        raise ValueError("collector failed")
    return json.loads(r.stdout)


def growth():
    result = call(
        WRANGLER, "d1", "execute", "DB", "--remote", "--command", SQL, "--json", cwd=LAB
    )
    if len(result) != 8 or not all(row["success"] for row in result):
        raise ValueError("incomplete")
    health, usage, trials, samples, posts, formats, audience, community = [
        row["results"] for row in result
    ]
    if len(health) != 1:
        raise ValueError("unverified account")
    for row in audience:
        for key in ("followers", "storeLinkClicks"):
            if type(row[key]) is not int or row[key] < 0:
                row[key] = None
    return dict(
        health=health[0],
        usage=usage,
        trials=trials,
        samples=samples,
        posts=posts,
        formats=formats,
        audience=audience,
        community=community,
    )


def deployment():
    rows = call(WRANGLER, "deployments", "list", "--json", cwd=LAB)
    return dict(latest=max(row["created_on"] for row in rows))


def apple(route):
    r = call("asc", *route.split(), "--app", APP)
    if not isinstance(r.get("data"), list):
        raise ValueError("no data")
    if route == "versions list":
        return [
            dict(
                version=v["attributes"]["versionString"],
                state=v["attributes"]["appStoreState"],
            )
            for v in r["data"]
        ]
    count = r["meta"]["paging"]["total"]
    ratings = (
        [v["attributes"]["rating"] for v in r["data"]]
        if route == "reviews list"
        else []
    )
    return dict(
        count=count,
        mean=sum(ratings) / len(ratings) if ratings and len(ratings) == count else None,
    )


def github():
    def gh(cmd, keys):
        return call("gh", cmd, "list", "--repo", REPO, "--limit", "50", "--json", keys)

    return dict(
        pr=gh("pr", "number,title,updatedAt,url,isDraft"),
        runs=gh(
            "run",
            "databaseId,headBranch,workflowName,status,conclusion,headSha,createdAt,url",
        ),
        releases=gh("release", "tagName,publishedAt"),
        merged=call(
            "gh",
            "pr",
            "list",
            "--repo",
            REPO,
            "--limit",
            "50",
            "--state",
            "merged",
            "--json",
            "number,title,mergedAt",
        ),
    )


def runtime(guard=False):
    proc = subprocess.Popen(
        ["codex", "app-server", "--forced-login-method", "chatgpt"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        cwd=BASE,
    )

    def rpc(method, params, i=None):
        msg = dict(method=method, params=params)
        if i is not None:
            msg["id"] = i
        proc.stdin.write(json.dumps(msg) + "\n")
        proc.stdin.flush()
        if i is not None:
            for line in proc.stdout:
                r = json.loads(line)
                if r.get("id") == i:
                    return r.get("result", {})
            raise ValueError("app server unavailable")

    try:
        rpc(
            "initialize",
            dict(clientInfo=dict(name="studio", title="Studio", version="1")),
            1,
        )
        rpc("initialized", {})
        limits = rpc("account/rateLimits/read", {}, 2)
        usage = limits.get("rateLimits", {})
        if guard:
            account = rpc("account/read", {}, 3).get("account") or {}
            credits = usage.get("credits") or {}
            if not (
                account.get("type") == "chatgpt"
                and account.get("planType") == "plus"
                and usage.get("planType") == "plus"
                and limits.get("ordinaryUsageAllowed") is True
                and credits.get("hasCredits") is False
                and credits.get("unlimited") is False
                and credits.get("balance") == "0"
                and usage.get("spendControlReached") is False
            ):
                return {}
        return {
            key: {
                k: usage[key].get(k)
                for k in ("usedPercent", "windowDurationMins", "resetsAt")
            }
            for key in ("primary", "secondary")
            if usage.get(key)
        }
    finally:
        proc.terminate()
        proc.wait(timeout=5)


def session_usage(path):
    # Read only local metadata & cumulative counters. Never store messages, paths or tool payloads.
    with path.open("rb") as f:
        meta = json.loads(next(f))
        if meta["type"] != "session_meta" or meta["payload"].get("cwd") != str(PROJECT):
            return
        data = meta["payload"]
        role = data.get("agent_role") or "root / CLI"
        totals = None
        context = {}
        last = meta["timestamp"]
        for line in f:
            if len(line) > 2048 * 1024 or not (
                b'"turn_context"' in line[:100] or b'"event_msg"' in line[:100]
            ):
                continue
            try:
                row = json.loads(line)
            except ValueError:
                continue
            payload = row["payload"]
            if row["type"] == "turn_context":
                context = payload
            elif payload.get("type") == "token_count" and payload.get("info"):
                totals = payload["info"]["total_token_usage"]
                last = row["timestamp"]
        if totals:
            return dict(
                session=hashlib.sha256(data["id"].encode()).hexdigest()[:16],
                role=role,
                start=meta["timestamp"],
                last=last,
                model=context.get("model"),
                effort=context.get("effort"),
                **{
                    k: totals.get(k)
                    for k in (
                        "input_tokens",
                        "cached_input_tokens",
                        "output_tokens",
                        "reasoning_output_tokens",
                    )
                },
            )


def usage():
    result = {}
    today = datetime.now(timezone.utc)
    for i in range(-1, 30):
        folder = (
            Path.home()
            / ".codex/sessions"
            / (today - timedelta(days=i)).strftime("%Y/%m/%d")
        )
        for path in folder.glob("rollout-*.jsonl"):
            if path.is_symlink() or path.stat().st_size > 100_000_000:
                continue
            try:
                item = session_usage(path)
                if item:
                    result[item["session"]] = item
            except (OSError, ValueError, KeyError, StopIteration):
                continue
    return list(result.values())


def sync(db):
    collectors = {
        "github": github,
        "growth": growth,
        "worker": deployment,
        "versions": lambda: apple("versions list"),
        "reviews": lambda: apple("reviews list"),
        "feedback": lambda: apple("testflight feedback list"),
        "betaCrashes": lambda: apple("testflight crashes list"),
        "catalog": catalog,
        "usage": usage,
        "windows": lambda: call(sys.executable, str(BASE / "collect.py"), "windows"),
    }
    batch = []
    for name, fn in collectors.items():
        try:
            value = fn()
            if value is None or name == "windows" and not value:
                raise ValueError("missing data")
            batch.append((name, value, None))
        except (
            ValueError,
            TypeError,
            OSError,
            KeyError,
            IndexError,
            subprocess.SubprocessError,
        ):
            batch.append((name, None, "Read unavailable"))
    for name, value, error in batch:
        store_signal(db, name, value, error)


if __name__ == "__main__" and sys.argv[1:] in (["windows"], ["guard"]):
    print(json.dumps(runtime(sys.argv[1] == "guard")))
