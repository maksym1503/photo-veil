import { setTimeout as delay } from "node:timers/promises";
import { createRemoteD1 } from "./remote-d1";
import { tick } from "../src/publisher";
import { meta, refresh } from "../src/meta";
import { event, one, type Env, type Post } from "../src/types";
import { criticalFailure, pauseFor } from "../src/live-safety";

const origin = process.env.GROWTH_ORIGIN;
const token = process.env.GROWTH_RUNNER_TOKEN;
const key = process.env.TOKEN_ENCRYPTION_KEY;
if (!origin?.startsWith("https://") || !token || !key)
  throw Error("runner_credentials_missing");
const live = process.env.PUBLISHING_ENABLED === "true";
const env: Env = {
  DB: createRemoteD1(origin + "/internal/runner-db", token),
  ASSETS: {} as Fetcher,
  TOKEN_ENCRYPTION_KEY: key,
  PUBLIC_ORIGIN: origin,
  ZERO_COST: "true",
  AI_ENABLED: "false",
  PUBLISHER_EXECUTOR: "github-actions",
  EXPECTED_THREADS_USER_ID: "29299915606355199",
  MODE: live ? "LIVE" : "REVIEW",
  LIVE_PUBLISHING: live ? "true" : "false",
  OWNER_LIVE_APPROVAL: live ? "owner-actions-launch-20261211" : undefined,
};
try {
  // Recheck the real immutable identity each run. Requested OAuth scopes are not evidence.
  await refresh(env);
  const api = await meta(env);
  const identity = await api.me();
  if (identity.id !== env.EXPECTED_THREADS_USER_ID) {
    await pauseFor(env, "account_mismatch");
    throw Error("account_mismatch");
  }
  await event(
    env,
    "runner",
    null,
    live ? "actions_live_started" : "actions_review_checked",
  );
  console.log(
    JSON.stringify({ account: identity.username, id: identity.id, live }),
  );
  if (live) {
    // Each phase persists its next eligible attempt. Wait for that timestamp, never busy-retry.
    for (let phase = 0; phase < 8; phase++) {
      const result = await tick(env);
      console.log(JSON.stringify(result));
      if ("error" in result) throw Error(result.error);
      if (!("processed" in result)) break;
      const p = await one<Post>(
        env,
        "SELECT * FROM posts WHERE id=?",
        result.processed,
      );
      if (!p || !["approved", "processing"].includes(p.status)) break;
      const wait = Math.max(
        1000,
        Date.parse(p.next_attempt_at) - Date.now() + 1000,
      );
      if (!Number.isFinite(wait) || wait > 90000) break;
      await delay(wait);
    }
  }
  await event(
    env,
    "runner",
    null,
    live ? "actions_live_completed" : "actions_review_completed",
  );
} catch (error) {
  const code = error instanceof Error ? error.message : "";
  if (criticalFailure(code, true)) await pauseFor(env, code).catch(() => {});
  // Do not expose provider URLs, tokens, SQL, or exception bodies in a public repo's logs.
  console.error(
    "Publisher run failed. Inspect authenticated dashboard events; do not blindly retry an unknown publication.",
  );
  process.exitCode = 1;
}
