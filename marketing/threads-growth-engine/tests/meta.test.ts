import { test } from "node:test";
import assert from "node:assert/strict";
import { environment } from "./helpers";
import { connect, refresh } from "../src/meta";
import { one, run } from "../src/types";
import { seal, unseal } from "../src/security";
test("OAuth uses official code/long exchange and saves only encrypted verified identity", async () => {
  const { env } = environment();
  env.THREADS_APP_ID = "app";
  env.THREADS_APP_SECRET = "test-secret";
  env.OAUTH_REDIRECT_URI = "https://growth.example/oauth/callback";
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async (input: any, init: any) => {
    calls++;
    const u = new URL(input);
    assert.equal(u.hostname, "graph.threads.com");
    if (u.pathname === "/oauth/access_token") {
      const body = new URLSearchParams(init.body);
      assert.equal(body.get("code"), "test-code");
      return new Response(
        JSON.stringify({ access_token: "short-token", user_id: "owner123" }),
      );
    }
    if (u.pathname === "/access_token") {
      assert.equal(u.searchParams.get("grant_type"), "th_exchange_token");
      return new Response(
        JSON.stringify({ access_token: "long-token", expires_in: 5184000 }),
      );
    }
    return new Response(JSON.stringify({ id: "owner123", username: "vail" }));
  }) as any;
  try {
    await connect(env, "test-code");
    const c = await one<any>(env, "SELECT * FROM credentials");
    assert.equal(calls, 3);
    assert.equal(c.user_id, "owner123");
    assert.ok(!c.token_cipher.includes("long-token"));
    assert.equal(await unseal(env, c.token_cipher, c.user_id), "long-token");
  } finally {
    globalThis.fetch = original;
  }
});
test("token refresh persists newly encrypted token and expiry without raw token auditing", async () => {
  const { env } = environment();
  await run(
    env,
    "INSERT INTO credentials VALUES(1,?,?,?,?,?)",
    "owner123",
    "vail",
    await seal(env, "old-token", "owner123"),
    new Date(Date.now() - 40 * 86400000).toISOString(),
    new Date(Date.now() + 5 * 86400000).toISOString(),
  );
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = (async (input: any) => {
    called = true;
    const u = new URL(input);
    assert.equal(u.pathname, "/refresh_access_token");
    assert.equal(u.searchParams.get("grant_type"), "th_refresh_token");
    return new Response(
      JSON.stringify({ access_token: "refreshed-token", expires_in: 5184000 }),
    );
  }) as any;
  try {
    await refresh(env);
    const c = await one<any>(env, "SELECT * FROM credentials");
    assert.equal(called, true);
    assert.equal(
      await unseal(env, c.token_cipher, c.user_id),
      "refreshed-token",
    );
    assert.ok(Date.parse(c.expires_at) > Date.now() + 59 * 86400000);
  } finally {
    globalThis.fetch = original;
  }
});

test("Meta invokes fetch without a receiver, retaining official /me headers and timeout", async () => {
  const fetcher = async function (this: unknown, input: any, init: any) {
    assert.equal(
      this,
      undefined,
      "native workerd fetch rejects an object receiver",
    );
    const url = new URL(input);
    assert.equal(url.origin, "https://graph.threads.com");
    assert.equal(url.pathname, "/v1.0/me");
    assert.equal(url.searchParams.get("fields"), "id,username");
    assert.equal(init.headers.Authorization, "Bearer test-only-token");
    assert.ok(init.signal instanceof AbortSignal);
    return Response.json({ id: "owner123", username: "vail" });
  } as typeof fetch;
  const { Meta } = await import("../src/meta");
  assert.equal(
    (await new Meta("test-only-token", "owner123", fetcher).me()).id,
    "owner123",
  );
});
test("transport diagnostics are fixed codes and preserve unknown-publication semantics", async () => {
  const { Meta } = await import("../src/meta");
  const cases: [Error, string][] = [
    [
      new TypeError("Illegal invocation with token=DO-NOT-LOG"),
      "transport_illegal_invocation",
    ],
    [new DOMException("code=DO-NOT-LOG", "TimeoutError"), "transport_timeout"],
    [new TypeError("network secret=DO-NOT-LOG"), "transport_network"],
    [new Error("DO-NOT-LOG"), "transport_unknown"],
  ];
  for (const [cause, diagnostic] of cases) {
    const logs: unknown[] = [];
    const api = new Meta(
      "test-only-token",
      "owner123",
      (async () => {
        throw cause;
      }) as typeof fetch,
      async (...args) => {
        logs.push(args);
      },
    );
    await assert.rejects(() => api.me(), /meta_transport_unknown/);
    assert.deepEqual(logs, [["me", 0, diagnostic]]);
    assert.ok(!JSON.stringify(logs).includes("DO-NOT-LOG"));
  }
});
test("invalid provider JSON or shape cannot masquerade as successful API data", async () => {
  const { Meta, MetaError } = await import("../src/meta");
  for (const [body, status, expected] of [
    ["<html>DO-NOT-LOG</html>", 200, "meta_response_invalid_json"],
    ["null", 200, "meta_response_invalid_shape"],
    ["<html>DO-NOT-LOG</html>", 502, "meta_502"],
  ] as const) {
    const logs: unknown[] = [];
    const api = new Meta(
      "test-only-token",
      "owner123",
      (async () => new Response(body, { status })) as typeof fetch,
      async (...args) => {
        logs.push(args);
      },
    );
    await assert.rejects(() => api.me(), new RegExp(expected));
    assert.ok(!JSON.stringify(logs).includes("DO-NOT-LOG"));
  }
  const api = new Meta("token", "owner123", (async () =>
    Response.json(
      { error: { code: 190, message: "DO-NOT-LOG" } },
      { status: 400 },
    )) as typeof fetch);
  await assert.rejects(
    () => api.me(),
    (e: any) => e instanceof MetaError && e.apiCode === 190 && !e.retryable,
  );
});
test("OAuth records safe exchange and /me diagnostics without secret persistence in events", async () => {
  const { env } = environment();
  env.ZERO_COST = "true";
  env.EXPECTED_THREADS_USER_ID = "";
  env.THREADS_APP_ID = "app";
  env.THREADS_APP_SECRET = "SECRET-NEVER-LOG";
  env.OAUTH_REDIRECT_URI = "https://growth.example/oauth/callback";
  const original = globalThis.fetch;
  globalThis.fetch = async function (this: unknown, input: any) {
    assert.equal(this, undefined);
    const u = new URL(input);
    if (u.pathname === "/oauth/access_token")
      return Response.json({
        access_token: "SHORT-NEVER-LOG",
        user_id: "real123",
      });
    if (u.pathname === "/access_token")
      return Response.json({
        access_token: "LONG-NEVER-LOG",
        expires_in: 5184000,
      });
    return Response.json({
      id: "real123",
      username: "existing-football-account",
    });
  } as typeof fetch;
  try {
    await connect(env, "CODE-NEVER-LOG");
    const events = await env.DB.prepare("SELECT * FROM events").all();
    const text = JSON.stringify(events.results);
    for (const secret of [
      "SECRET-NEVER-LOG",
      "SHORT-NEVER-LOG",
      "LONG-NEVER-LOG",
      "CODE-NEVER-LOG",
    ])
      assert.ok(!text.includes(secret));
    assert.match(text, /oauth\/access_token:200/);
    assert.match(text, /me:200/);
    assert.equal(
      (await one<any>(env, "SELECT count(*) n FROM credentials")).n,
      0,
    );
    const pending = await one<any>(env, "SELECT * FROM pending_connections");
    assert.equal(pending.account_id, "real123");
    assert.equal(
      await unseal(env, pending.token_cipher, pending.account_id),
      "LONG-NEVER-LOG",
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("failed /me or token JSON never creates a pending/active connection", async () => {
  for (const failure of ["me-timeout", "token-json"]) {
    const { env } = environment();
    env.ZERO_COST = "true";
    env.EXPECTED_THREADS_USER_ID = "";
    env.THREADS_APP_ID = "app";
    env.THREADS_APP_SECRET = "secret";
    env.OAUTH_REDIRECT_URI = "https://growth.example/oauth/callback";
    const original = globalThis.fetch;
    globalThis.fetch = async function (input: any) {
      const u = new URL(input);
      if (failure === "token-json") return new Response("DO-NOT-LOG");
      if (u.pathname === "/oauth/access_token")
        return Response.json({ access_token: "short", user_id: "real123" });
      if (u.pathname === "/access_token")
        return Response.json({ access_token: "long", expires_in: 5184000 });
      throw new DOMException("DO-NOT-LOG", "TimeoutError");
    } as typeof fetch;
    try {
      await assert.rejects(
        () => connect(env, "CODE-NEVER-LOG"),
        new RegExp(
          failure === "token-json"
            ? "oauth_token_response_invalid"
            : "meta_transport_unknown",
        ),
      );
      assert.equal(
        (await one<any>(env, "SELECT count(*) n FROM pending_connections")).n,
        0,
      );
      assert.equal(
        (await one<any>(env, "SELECT count(*) n FROM credentials")).n,
        0,
      );
      const log = JSON.stringify(
        (await env.DB.prepare("SELECT * FROM events").all()).results,
      );
      assert.match(
        log,
        failure === "token-json"
          ? /response_invalid_json/
          : /me:0:transport_timeout/,
      );
      assert.ok(!log.includes("DO-NOT-LOG"));
    } finally {
      globalThis.fetch = original;
    }
  }
});
