import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { Env, Post, run, one } from "../src/types";
import { contentHash, revisionHash } from "../src/security";
export function database() {
  const db = new DatabaseSync(":memory:");
  for (const name of readdirSync(new URL("../migrations/", import.meta.url))
    .filter((name) => name.endsWith(".sql"))
    .sort())
    db.exec(
      readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8"),
    );
  const prepare = (sql: string) => {
    let args: any[] = [];
    return {
      bind(...values: any[]) {
        args = values;
        return this;
      },
      async first() {
        const r = db.prepare(sql).get(...args);
        return r ? { ...r } : null;
      },
      async all() {
        const before = (db.prepare("SELECT total_changes() n").get() as any).n;
        const results = db
          .prepare(sql)
          .all(...args)
          .map((r) => ({ ...r }));
        return {
          results,
          success: true,
          meta: {
            changes: Number(
              (db.prepare("SELECT total_changes() n").get() as any).n - before,
            ),
          },
        };
      },
      async run() {
        const r = db.prepare(sql).run(...args);
        return { success: true, meta: { changes: Number(r.changes) } };
      },
    };
  };
  const binding = {
    prepare,
    async batch(stmts: any[]) {
      db.exec("BEGIN");
      try {
        const results = [];
        for (const s of stmts) results.push(await s.all());
        db.exec("COMMIT");
        return results;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  } as unknown as D1Database;
  return { db, binding };
}
export function environment() {
  const { db, binding } = database();
  // Retain original v1 paid-adapter regression fixtures; production migrations default to $0.
  db.exec(
    "UPDATE settings SET value=json_set(value,'$.monthlyBudgetMicros',10000000,'$.dailyVolume',7,'$.linkTarget',2)",
  );
  const env: Env = {
    DB: binding,
    ZERO_COST: "false",
    MEDIA: {} as R2Bucket,
    ASSETS: { fetch: async () => new Response("asset") } as unknown as Fetcher,
    ADMIN_TOKEN: "test-only-admin-credential-32-characters",
    TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    MODE: "REVIEW",
    LIVE_PUBLISHING: "false",
    PUBLIC_ORIGIN: "https://growth.example",
    EXPECTED_THREADS_USER_ID: "owner123",
    LLM_PROVIDER: "openai",
    LLM_MODEL: "test-model",
    AI_ENABLED: "false",
    AI_REQUEST_RESERVE_MICROS: "100000",
    AI_INPUT_MICROS_PER_MILLION: "1000000",
    AI_OUTPUT_MICROS_PER_MILLION: "1000000",
  };
  return { env, db };
}
export async function active(env: Env) {
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('false')) WHERE id=1",
  );
  env.MODE = "LIVE";
  env.LIVE_PUBLISHING = "true";
  env.OWNER_LIVE_APPROVAL = "test-approval";
}
export async function post(env: Env, overrides: Partial<Post> = {}) {
  const p = {
    id: crypto.randomUUID(),
    text: "Before listing a used lamp, check the mirror behind it for faces and paperwork.",
    category: "everyday",
    topic: "selling",
    scheduled_at: new Date(Date.now() - 60000).toISOString(),
    media_json: "[]",
    campaign_link: null,
    ...overrides,
  };
  await run(
    env,
    "INSERT INTO posts(id,text,category,topic,scheduled_at,media_json,campaign_link,content_hash) VALUES(?,?,?,?,?,?,?,?)",
    p.id,
    p.text,
    p.category,
    p.topic,
    p.scheduled_at,
    p.media_json,
    p.campaign_link,
    await contentHash(p.text),
  );
  const full = (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
  await run(
    env,
    "UPDATE posts SET status='approved',approved_hash=? WHERE id=?",
    await revisionHash(full),
    p.id,
  );
  return (await one<Post>(env, "SELECT * FROM posts WHERE id=?", p.id))!;
}
export const admin = (env: Env, path: string, method = "GET", body?: unknown) =>
  new Request("https://growth.example" + path, {
    method,
    headers: {
      Authorization: "Bearer " + env.ADMIN_TOKEN,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
