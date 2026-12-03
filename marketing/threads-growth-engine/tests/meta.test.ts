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
