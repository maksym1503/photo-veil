import { test } from "node:test";
import assert from "node:assert/strict";
import { environment } from "./helpers";
import {
  beginMetaAudits,
  queueMetaAudit,
  auditBatch,
  flushMetaAudits,
} from "../src/audit-buffer";
import { one } from "../src/types";
test("sanitized audit batches atomically with state and is not duplicated on flush", async () => {
  const { env } = environment();
  beginMetaAudits(env);
  queueMetaAudit(env, "threads_publish:200");
  await auditBatch(env, [
    env.DB.prepare(
      "UPDATE settings SET value=json_set(value,'$.pause',json('false')) WHERE id=1",
    ),
  ]);
  await flushMetaAudits(env);
  assert.equal(
    (await one<any>(env, "SELECT count(*) n FROM events WHERE kind='meta_api'"))
      .n,
    1,
  );
  assert.equal(
    JSON.parse((await one<any>(env, "SELECT value FROM settings")).value).pause,
    false,
  );
});
test("failed atomic write retains queued audit and rolls back state", async () => {
  const { env } = environment();
  beginMetaAudits(env);
  queueMetaAudit(env, "threads_publish:200");
  await assert.rejects(() =>
    auditBatch(env, [
      env.DB.prepare(
        "UPDATE settings SET value=json_set(value,'$.pause',json('false')) WHERE id=1",
      ),
      env.DB.prepare("INSERT INTO operation_guards VALUES('reject',0)"),
    ]),
  );
  assert.equal(
    JSON.parse((await one<any>(env, "SELECT value FROM settings")).value).pause,
    true,
  );
  assert.equal((await one<any>(env, "SELECT count(*) n FROM events")).n, 0);
  await flushMetaAudits(env);
  assert.equal((await one<any>(env, "SELECT count(*) n FROM events")).n, 1);
});
test("audit buffers are per-request and refuse unsafe or excessive records", async () => {
  const { env } = environment();
  const other = { ...env };
  beginMetaAudits(env);
  assert.equal(queueMetaAudit(other, "object:200"), false);
  assert.throws(() =>
    queueMetaAudit(env, "https://provider.example/?token=secret"),
  );
  for (let i = 0; i < 20; i++) queueMetaAudit(env, "object:200");
  assert.throws(() => queueMetaAudit(env, "object:200"));
});
