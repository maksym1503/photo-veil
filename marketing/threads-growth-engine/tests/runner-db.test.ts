import { test } from "node:test";
import assert from "node:assert/strict";
import { environment } from "./helpers";
import { handleRunnerDB } from "../src/runner-db";
import { createRemoteD1 } from "../scripts/remote-d1";
const TOKEN = "synthetic-runner-token-distinct-from-admin-123456";
const endpoint = "https://synthetic.invalid/api/runner/db";
function setup() {
  const { env, db } = environment();
  return { env: { ...env, RUNNER_TOKEN: TOKEN }, db };
}
function request(statements: unknown, token = TOKEN) {
  return new Request(endpoint, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ statements }),
  });
}
const select = { sql: "SELECT 1 n", params: [] };

test("runner auth is separate, required and rejects missing/short/reused configuration before body or database access", async () => {
  const { env } = setup();
  let calls = 0;
  env.DB = {
    prepare() {
      calls++;
      throw Error("no access");
    },
  } as any;
  for (const token of ["", env.ADMIN_TOKEN!, "wrong-token"])
    assert.equal(
      (await handleRunnerDB(request([select], token), env)).status,
      401,
    );
  for (const RUNNER_TOKEN of [undefined, "short", env.ADMIN_TOKEN])
    assert.equal(
      (await handleRunnerDB(request([select]), { ...env, RUNNER_TOKEN }))
        .status,
      503,
    );
  assert.equal((await handleRunnerDB(new Request(endpoint), env)).status, 405);
  assert.equal(calls, 0);
});

test("bridge rejects unsupported SQL, comments, multiple statements and invalid schemas before any execution", async () => {
  const { env, db } = setup();
  for (const sql of [
    "CREATE TABLE bad(id)",
    "PRAGMA foreign_keys=OFF",
    "ATTACH DATABASE 'x' AS x",
    "DROP TABLE posts",
    "BEGIN",
    "WITH t AS(SELECT 1) SELECT * FROM t",
    "SELECT 1; DELETE FROM posts",
    "SELECT 1; --comment",
    "SELECT /* hidden */ 1",
    "-- comment\nSELECT 1",
    "SELECT 1\u0000;DELETE FROM posts",
    "SELECT 'unterminated",
  ])
    assert.equal(
      (await handleRunnerDB(request([{ sql, params: [] }]), env)).status,
      400,
      sql,
    );
  for (const statements of [
    [],
    Array.from({ length: 31 }, () => select),
    [{ ...select, params: Array(101).fill(1) }],
    [{ ...select, params: [{}] }],
    [{ ...select, params: [true] }],
    [{ ...select, params: [[]] }],
    [{ ...select, extra: true }],
  ])
    assert.equal((await handleRunnerDB(request(statements), env)).status, 400);
  const extra = new Request(endpoint, {
    method: "POST",
    headers: { Authorization: "Bearer " + TOKEN },
    body: JSON.stringify({ statements: [select], database: "attacker" }),
  });
  assert.equal((await handleRunnerDB(extra, env)).status, 400);
  assert.equal((db.prepare("SELECT count(*) n FROM posts").get() as any).n, 0);
});

test("body cap uses actual streamed UTF8 bytes, including dishonest or missing content length", async () => {
  const { env } = setup();
  const big = JSON.stringify({
    statements: [{ sql: "SELECT ?", params: ["é".repeat(70000)] }],
  });
  const bytes = new TextEncoder().encode(big);
  let canceled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, 100000));
      controller.enqueue(bytes.slice(100000));
    },
    cancel() {
      canceled = true;
    },
  });
  const req = new Request(endpoint, {
    method: "POST",
    headers: { Authorization: "Bearer " + TOKEN, "Content-Length": "2" },
    body: stream,
    duplex: "half",
  } as any);
  assert.equal((await handleRunnerDB(req, env)).status, 413);
  assert.equal(canceled, true);
  const declared = request([select]);
  declared.headers.set("content-length", String(128 * 1024 + 1));
  assert.equal((await handleRunnerDB(declared, env)).status, 413);
});

test("native transaction results and metadata survive; constraint failure rolls back every prior write", async () => {
  const { env, db } = setup();
  const statements = [
    {
      sql: "INSERT INTO events VALUES('synthetic','now','runner',NULL,'test') RETURNING id",
      params: [],
    },
    { sql: "SELECT '; -- /* literal */' value", params: [] },
  ];
  const response = await handleRunnerDB(request(statements), env),
    result = (await response.json()) as any;
  assert.equal(response.status, 200);
  assert.equal(result.results[0].results[0].id, "synthetic");
  assert.equal(result.results[0].meta.changes, 1);
  assert.equal(result.results[1].results[0].value, "; -- /* literal */");
  const failed = await handleRunnerDB(
    request([
      {
        sql: "INSERT INTO events VALUES('rollback','now','runner',NULL,'test')",
        params: [],
      },
      {
        sql: "INSERT INTO events VALUES('synthetic','now','runner',NULL,'duplicate')",
        params: [],
      },
    ]),
    env,
  );
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: "runner_db_failed" });
  assert.equal(
    db.prepare("SELECT id FROM events WHERE id='rollback'").get(),
    undefined,
  );
});

test("Node adapter first/all/run/raw and batch use the bridge and preserve ordering/results/meta", async () => {
  const { env } = setup();
  let calls = 0;
  const remote = createRemoteD1(endpoint, TOKEN, (async (
    url: any,
    init: any,
  ) => {
    calls++;
    assert.equal(url, endpoint);
    assert.equal(init.redirect, "manual");
    return handleRunnerDB(new Request(url, init), env);
  }) as typeof fetch);
  assert.equal(await remote.prepare("SELECT ? n").bind(7).first("n"), 7);
  assert.deepEqual(await remote.prepare("SELECT 2 n").first(), { n: 2 });
  assert.equal(await remote.prepare("SELECT 2 n WHERE 0").first(), null);
  assert.equal(
    (
      await remote
        .prepare("INSERT INTO events VALUES('node','now','runner',NULL,'test')")
        .run()
    ).meta.changes,
    1,
  );
  assert.deepEqual((await remote.prepare("SELECT 3 n").all()).results, [
    { n: 3 },
  ]);
  assert.deepEqual(await remote.prepare("SELECT 3 n,4 m").raw(), [[3, 4]]);
  assert.deepEqual(
    await remote.prepare("SELECT 3 n,4 m").raw({ columnNames: true }),
    [
      ["n", "m"],
      [3, 4],
    ],
  );
  const results = await remote.batch([
    remote.prepare("SELECT ? n").bind(8),
    remote.prepare("SELECT ? n").bind(9),
  ]);
  assert.deepEqual(
    results.map((r) => (r.results[0] as any).n),
    [8, 9],
  );
  assert.equal(calls, 8);
});

test("Node binding snapshots and limits reject invalid input without dispatching", async () => {
  let calls = 0;
  const remote = createRemoteD1(endpoint, TOKEN, (async () => {
    calls++;
    return Response.json({});
  }) as typeof fetch);
  assert.throws(
    () => remote.prepare("SELECT ?").bind(...Array(101).fill(1)),
    /remote_d1_params/,
  );
  assert.throws(
    () => remote.prepare("SELECT ?").bind(Infinity),
    /remote_d1_params/,
  );
  assert.throws(
    () => remote.prepare("SELECT ?").bind({ private: "not serializable" }),
    /remote_d1_params/,
  );
  await assert.rejects(
    () =>
      remote.batch(
        Array.from({ length: 31 }, () => remote.prepare("SELECT 1")),
      ),
    /remote_d1_statements/,
  );
  const other = createRemoteD1(endpoint, TOKEN);
  await assert.rejects(
    () => remote.batch([other.prepare("SELECT 1")]),
    /remote_d1_foreign_statement/,
  );
  await assert.rejects(
    () =>
      remote
        .prepare("SELECT ?")
        .bind("x".repeat(128 * 1024))
        .run(),
    /remote_d1_body_limit/,
  );
  assert.equal(calls, 0);
});

test("Node transport failures, redirects, malformed responses and unknown write outcomes are never retried", async () => {
  for (const failure of ["network", "redirect", "http", "malformed"]) {
    let calls = 0;
    const remote = createRemoteD1(endpoint, TOKEN, (async () => {
      calls++;
      if (failure === "network") throw Error("do not expose token or request");
      if (failure === "redirect") return new Response(null, { status: 307 });
      if (failure === "http")
        return Response.json(
          { error: "sensitive server failure" },
          { status: 503 },
        );
      return Response.json({ results: [] });
    }) as typeof fetch);
    await assert.rejects(
      () => remote.prepare("UPDATE settings SET value=value").run(),
      /remote_d1_/,
    );
    assert.equal(calls, 1);
  }
});
