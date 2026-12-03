import { test } from "node:test";
import assert from "node:assert/strict";
import { environment, post, active, admin } from "./helpers";
import { run, one, Post, settings } from "../src/types";
import { paidCompletion, provider } from "../src/ai";
import { activePolicy } from "../src/policy";
import {
  activeAccount,
  switchAccount,
  confirmAccount,
  launchPlan,
} from "../src/accounts";
import { revisionHash, makeState, consumeState, seal } from "../src/security";
import { claim, processPost } from "../src/publisher";
import { Meta, connect } from "../src/meta";
import worker from "../src/worker";
async function owner(env: any, id = "existing-football-account") {
  env.ZERO_COST = "true";
  await run(
    env,
    "UPDATE account_context SET account_id=?,reviewed=1 WHERE id=1",
    id,
  );
  return activeAccount(env);
}
test("zero-cost defaults fail closed with paid credentials and AI enabled", async () => {
  const { env } = environment();
  delete env.ZERO_COST;
  env.AI_ENABLED = "true";
  env.OPENAI_API_KEY = "would-charge";
  env.ANTHROPIC_API_KEY = "would-charge";
  await active(env);
  let calls = 0;
  await assert.rejects(
    () =>
      paidCompletion(env, "test", "test", "test", {
        async complete() {
          calls++;
          return { text: "{}", input: 1, output: 1 };
        },
      }),
    /paid_ai_forbidden/,
  );
  assert.throws(() => provider(env), /paid_ai_forbidden/);
  assert.equal(await activePolicy(env), null);
  assert.equal(calls, 0);
  assert.equal(
    (await worker.fetch(admin(env, "/api/generate", "POST", { days: 1 }), env))
      .status,
    403,
  );
  assert.equal((await one<any>(env, "SELECT count(*) n FROM ai_usage")).n, 0);
});
test("zero-cost settings forbid paid paths and seven-post target", async () => {
  const { env } = environment();
  env.ZERO_COST = "true";
  for (const body of [
    { dailyVolume: 7 },
    { autoGenerate: true },
    { monthlyBudgetMicros: 1 },
  ])
    assert.ok(
      (await worker.fetch(admin(env, "/api/settings", "PUT", body), env))
        .status >= 400,
    );
  assert.equal(
    (
      await worker.fetch(
        admin(env, "/api/settings", "PUT", { dailyVolume: 3 }),
        env,
      )
    ).status,
    200,
  );
});
test("switch pauses and preserves immutable history while fencing OAuth state", async () => {
  const { env } = environment();
  await owner(env);
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET account_id='existing-football-account',status='published',remote_id='historical' WHERE id=?",
    p.id,
  );
  const s = await makeState(env);
  await switchAccount(env, {
    expected_generation: 0,
    account_id: "another-account",
  });
  assert.equal((await settings(env)).pause, true);
  assert.equal(await consumeState(env, s.state, s.session), false);
  const saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(saved.account_id, "existing-football-account");
  assert.equal(saved.remote_id, "historical");
  await assert.rejects(
    () =>
      run(
        env,
        "UPDATE posts SET account_id='another-account' WHERE id=?",
        p.id,
      ),
    /immutable_publication_account/,
  );
});
test("switch rejects an active publishing request or unresolved outcome", async () => {
  const { env } = environment();
  await owner(env);
  const p = await post(env);
  for (const status of ["publishing", "ambiguous"]) {
    await run(env, "UPDATE posts SET status=? WHERE id=?", status, p.id);
    await assert.rejects(
      () => switchAccount(env, { expected_generation: 0, account_id: null }),
      /resolve_inflight/,
    );
  }
});
test("unassigned or wrong-account approved draft cannot make Meta calls", async () => {
  const { env } = environment();
  await owner(env);
  await active(env);
  const p = await post(env);
  let calls = 0;
  const api = new Meta("mock", "existing-football-account", async () => {
    calls++;
    return new Response("{}");
  });
  await processPost(env, (await claim(env, p.id))!, api);
  assert.equal(calls, 0);
  assert.equal(
    (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!.last_error,
    "post_account_mismatch",
  );
});
test("approval revision includes account destination", async () => {
  const { env } = environment();
  const p = await post(env);
  assert.notEqual(
    await revisionHash({ ...p, account_id: "account-a" }),
    await revisionHash({ ...p, account_id: "account-b" }),
  );
});
test("launch rebases future drafts at three daily and clears every approval", async () => {
  const { env } = environment();
  await owner(env);
  const p = await post(env, { scheduled_at: "2026-01-01T10:00:00Z" });
  await run(
    env,
    "UPDATE posts SET status='draft',approved_hash=NULL WHERE id=?",
    p.id,
  );
  const day = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const preview = await launchPlan(env, { launch_date: day, daily_volume: 3 });
  assert.equal(preview.plan.length, 1);
  const applied = await launchPlan(
    env,
    { launch_date: day, daily_volume: 3, expected_generation: 0 },
    true,
  );
  assert.equal(applied.rescheduled, 1);
  const saved = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  assert.equal(saved.account_id, "existing-football-account");
  assert.equal(saved.status, "draft");
  assert.equal(saved.approved_hash, null);
  assert.ok(Date.parse(saved.scheduled_at) > Date.now());
  assert.equal((await settings(env)).dailyVolume, 3);
  assert.equal((await settings(env)).pause, true);
});
test("pending OAuth identity requires explicit owner review and generation match", async () => {
  const { env } = environment();
  env.ZERO_COST = "true";
  await run(
    env,
    "INSERT INTO pending_connections VALUES(1,?,?,?,?,?,?,?)",
    "existing-football-account",
    "football_handle",
    await seal(env, "token", "existing-football-account"),
    new Date(Date.now() + 86400000).toISOString(),
    0,
    "requested:threads_basic",
    new Date().toISOString(),
  );
  assert.equal((await activeAccount(env)).reviewed, 0);
  await assert.rejects(
    () => confirmAccount(env, { account_id: "wrong", generation: 0 }),
    /pending_identity/,
  );
  await confirmAccount(env, {
    account_id: "existing-football-account",
    generation: 0,
  });
  assert.equal((await activeAccount(env)).reviewed, 1);
  assert.equal(
    (await one<any>(env, "SELECT user_id FROM credentials")).user_id,
    "existing-football-account",
  );
  assert.equal((await settings(env)).pause, true);
});
test("stale OAuth exchange cannot reinstall credentials after account switch", async () => {
  const { env } = environment();
  env.ZERO_COST = "true";
  env.EXPECTED_THREADS_USER_ID = "";
  env.THREADS_APP_ID = "app";
  env.THREADS_APP_SECRET = "secret";
  env.OAUTH_REDIRECT_URI = "https://growth.example/oauth/callback";
  let n = 0;
  const original = globalThis.fetch;
  globalThis.fetch = (async () => {
    n++;
    if (n === 1)
      return new Response(
        JSON.stringify({
          access_token: "short",
          user_id: "existing-football-account",
        }),
      );
    if (n === 2)
      return new Response(
        JSON.stringify({ access_token: "long", expires_in: 3600 }),
      );
    await switchAccount(env, { expected_generation: 0, account_id: null });
    return new Response(
      JSON.stringify({
        id: "existing-football-account",
        username: "old-football",
      }),
    );
  }) as any;
  try {
    await assert.rejects(() => connect(env, "code"), /account_changed/);
    assert.equal(await one(env, "SELECT * FROM credentials"), null);
    assert.equal(await one(env, "SELECT * FROM pending_connections"), null);
  } finally {
    globalThis.fetch = original;
  }
});
test("transaction guard rejects stale switch without deleting a newer credential", async () => {
  const { env } = environment();
  await owner(env);
  await run(
    env,
    "INSERT INTO credentials VALUES(1,?,?,?,?,?)",
    "existing-football-account",
    "same",
    "cipher",
    "2026",
    "2027",
  );
  const original = env.DB.batch.bind(env.DB);
  env.DB.batch = (async (stmts: any) => {
    await run(env, "UPDATE account_context SET generation=1 WHERE id=1");
    return original(stmts);
  }) as any;
  await assert.rejects(
    () => switchAccount(env, { expected_generation: 0, account_id: null }),
    /transition_conflict/,
  );
  assert.ok(await one(env, "SELECT * FROM credentials"));
  assert.equal((await activeAccount(env)).generation, 1);
});
test("identity replacement before confirmation aborts the whole batch", async () => {
  const { env } = environment();
  env.ZERO_COST = "true";
  await run(
    env,
    "INSERT INTO pending_connections VALUES(1,?,?,?,?,?,?,?)",
    "account-a",
    "handle-a",
    "cipher-a",
    new Date(Date.now() + 86400000).toISOString(),
    0,
    "requested",
    new Date().toISOString(),
  );
  const original = env.DB.batch.bind(env.DB);
  env.DB.batch = (async (stmts: any) => {
    await run(
      env,
      "UPDATE pending_connections SET account_id='account-b',token_cipher='cipher-b' WHERE id=1",
    );
    return original(stmts);
  }) as any;
  await assert.rejects(
    () => confirmAccount(env, { account_id: "account-a", generation: 0 }),
    /transition_conflict/,
  );
  assert.equal((await activeAccount(env)).reviewed, 0);
  assert.equal(await one(env, "SELECT * FROM credentials"), null);
  assert.equal(
    (await one<any>(env, "SELECT * FROM pending_connections")).account_id,
    "account-b",
  );
});
test("disconnect invalidates consumed OAuth generation before exchange", async () => {
  const { env } = environment();
  env.ZERO_COST = "true";
  env.THREADS_APP_ID = "app";
  env.THREADS_APP_SECRET = "secret";
  env.OAUTH_REDIRECT_URI = "https://growth.example/oauth/callback";
  await worker.fetch(admin(env, "/api/connection", "DELETE"), env);
  await assert.rejects(() => connect(env, "old-code", 0), /account_changed/);
  assert.equal((await activeAccount(env)).generation, 1);
});
test("same acquisition period is preserved independently for each account", async () => {
  const { env } = environment();
  env.ZERO_COST = "false";
  const body = {
    start_date: "2026-11-01",
    end_date: "2026-11-07",
    campaign: "campaign",
    metric: "downloads",
    value: 5,
    source: "App Store Connect export: actual.csv",
  };
  for (const id of ["account-a", "account-b"]) {
    await run(env, "UPDATE account_context SET account_id=? WHERE id=1", id);
    assert.equal(
      (await worker.fetch(admin(env, "/api/acquisition", "POST", body), env))
        .status,
      200,
    );
  }
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM acquisition")).n,
    2,
  );
});
test("launch conflict aborts all changes rather than reporting skipped rows as rescheduled", async () => {
  const { env } = environment();
  await owner(env);
  const p = await post(env);
  await run(
    env,
    "UPDATE posts SET status='draft',approved_hash=NULL WHERE id=?",
    p.id,
  );
  const original = env.DB.batch.bind(env.DB);
  env.DB.batch = (async (stmts: any) => {
    await run(env, "UPDATE posts SET status='approved' WHERE id=?", p.id);
    return original(stmts);
  }) as any;
  await assert.rejects(
    () =>
      launchPlan(
        env,
        {
          launch_date: new Date(Date.now() + 2 * 86400000)
            .toISOString()
            .slice(0, 10),
          daily_volume: 3,
          expected_generation: 0,
        },
        true,
      ),
    /transition_conflict/,
  );
  assert.equal(
    (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!.account_id,
    null,
  );
});
test("paged history requires an explicit unchanged account generation", async () => {
  const { env } = environment();
  assert.equal(
    (await worker.fetch(admin(env, "/api/posts/page?offset=30"), env)).status,
    409,
  );
  assert.equal(
    (
      await worker.fetch(
        admin(env, "/api/posts/page?offset=30&generation=0"),
        env,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await worker.fetch(
        admin(env, "/api/posts/page?offset=30&generation=1"),
        env,
      )
    ).status,
    409,
  );
});
test("three-post launch plan spreads promotional drafts to at most one per Eastern day", async () => {
  const { env } = environment();
  await owner(env);
  for (let i = 0; i < 4; i++) {
    const p = await post(env, {
      text: `Sharing a photo thoughtfully includes checking the label in the corner, example ${i}.`,
      campaign_link:
        "https://apps.apple.com/us/app/blur-watermark-metadata/id6822230720",
    });
    await run(
      env,
      "UPDATE posts SET status='draft',approved_hash=NULL WHERE id=?",
      p.id,
    );
  }
  const r = await launchPlan(env, {
    launch_date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
    daily_volume: 3,
  });
  const days = r.plan.map((p) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(
      new Date(p.scheduled_at),
    ),
  );
  assert.equal(new Set(days).size, 4);
});

test("zero-cost OAuth starts without a guessed account and leaves identity unreviewed", async () => {
  const { env } = environment();
  env.ZERO_COST = "true";
  env.THREADS_APP_ID = "test-app";
  env.THREADS_APP_SECRET = "test-only-app-secret";
  env.OAUTH_REDIRECT_URI = "https://growth.example/oauth/callback";
  delete env.EXPECTED_THREADS_USER_ID;
  const response = await worker.fetch(
    admin(env, "/api/oauth/start", "POST", {}),
    env,
  );
  assert.equal(response.status, 200);
  const payload = (await response.json()) as { url: string };
  const url = new URL(payload.url);
  assert.equal(url.origin, "https://threads.com");
  assert.equal(url.pathname, "/oauth/authorize");
  assert.equal(url.searchParams.get("redirect_uri"), env.OAUTH_REDIRECT_URI);
  assert.ok(url.searchParams.get("state"));
  assert.match(
    response.headers.get("set-cookie")!,
    /HttpOnly; SameSite=Lax; Max-Age=600; Secure/,
  );
  const account = await activeAccount(env);
  assert.equal(account.account_id, null);
  assert.equal(account.reviewed, 0);
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM credentials")).n,
    0,
  );
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM pending_connections")).n,
    0,
  );
  assert.equal((await settings(env)).pause, true);
  assert.equal(env.LIVE_PUBLISHING, "false");
});
test("OAuth start fails closed before state creation for missing app config or legacy identity", async () => {
  for (const missing of [
    "THREADS_APP_ID",
    "THREADS_APP_SECRET",
    "OAUTH_REDIRECT_URI",
    "EXPECTED_THREADS_USER_ID",
  ] as const) {
    const { env } = environment();
    env.THREADS_APP_ID = "test-app";
    env.THREADS_APP_SECRET = "test-only-app-secret";
    env.OAUTH_REDIRECT_URI = "https://growth.example/oauth/callback";
    env.ZERO_COST = missing === "EXPECTED_THREADS_USER_ID" ? "false" : "true";
    delete env[missing];
    const response = await worker.fetch(
      admin(env, "/api/oauth/start", "POST", {}),
      env,
    );
    assert.equal(response.status, 503);
    assert.equal(
      (await one<any>(env, "SELECT count(*) n FROM oauth_states")).n,
      0,
    );
  }
});

test("small state pages preserve complete generation-bound history traversal", async () => {
  const { env } = environment();
  env.ZERO_COST = "true";
  for (let i = 0; i < 31; i++)
    await post(env, { id: "paged-" + i, text: "Pagination fixture " + i });
  const first = (await (
    await worker.fetch(admin(env, "/api/state"), env)
  ).json()) as any;
  assert.equal(first.posts.length, 15);
  assert.equal(first.postPagination.nextOffset, 15);
  const ids = new Set(first.posts.map((p: any) => p.id));
  let offset = first.postPagination.nextOffset;
  while (offset !== null) {
    const r = await worker.fetch(
      admin(
        env,
        "/api/posts/page?offset=" +
          offset +
          "&generation=" +
          first.accountContext.generation,
      ),
      env,
    );
    assert.equal(r.status, 200);
    const page = (await r.json()) as any;
    assert.ok(page.posts.length <= 15);
    for (const p of page.posts) {
      assert.ok(!ids.has(p.id));
      ids.add(p.id);
    }
    offset = page.nextOffset;
  }
  assert.equal(ids.size, 31);
});
