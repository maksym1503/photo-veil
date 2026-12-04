import { test } from "node:test";
import assert from "node:assert/strict";
import { environment } from "./helpers";
import { metered } from "../src/meter";
import { settings, run, requestRead, primeRequestRead } from "../src/types";
import {
  activeAccount,
  disconnectAccount,
  switchAccount,
} from "../src/accounts";
test("request snapshots reuse reads, detach caller mutations and isolate invocations", async () => {
  const { env } = environment();
  let reads = 0;
  const a = metered(env).env,
    b = metered(env).env;
  const loader = () => {
    reads++;
    return { pause: true };
  };
  const first = await requestRead(a, "settings", loader);
  first.pause = false;
  assert.equal((await requestRead(a, "settings", loader)).pause, true);
  assert.equal(reads, 1);
  await requestRead(b, "settings", loader);
  assert.equal(reads, 2);
});
test("own settings writes invalidate snapshots before and after the operation", async () => {
  const { env: base } = environment();
  const env = metered(base).env;
  assert.equal((await settings(env)).pause, true);
  await run(
    env,
    "UPDATE settings SET value=json_set(value,'$.pause',json('false')) WHERE id=1",
  );
  assert.equal((await settings(env)).pause, false);
});
test("failed batch invalidates snapshots and preserves transaction rollback", async () => {
  const { env: base } = environment();
  const env = metered(base).env;
  await settings(env);
  await assert.rejects(() =>
    env.DB.batch([
      env.DB.prepare(
        "UPDATE settings SET value=json_set(value,'$.pause',json('false')) WHERE id=1",
      ),
      env.DB.prepare("INSERT INTO operation_guards VALUES('bad',0)"),
    ]),
  );
  assert.equal((await settings(env)).pause, true);
});
test("disconnect and account switch cannot reuse cached account or credentials", async () => {
  const { env: base } = environment();
  const env = metered(base).env;
  await run(
    env,
    "UPDATE account_context SET account_id='first',reviewed=1 WHERE id=1",
  );
  await activeAccount(env);
  primeRequestRead(env, "credentials", {
    token_cipher: "encrypted-only",
    user_id: "first",
  });
  await disconnectAccount(env);
  assert.equal((await activeAccount(env)).reviewed, 0);
  assert.equal(await requestRead(env, "credentials", () => null), null);
  const current = await activeAccount(env);
  await switchAccount(env, {
    expected_generation: current.generation,
    account_id: "second",
  });
  assert.equal((await activeAccount(env)).account_id, "second");
});
test("unknown mutation invalidates conservatively; nonsecurity events preserve reuse", async () => {
  const { env: base } = environment();
  const env = metered(base).env;
  let n = 0;
  const load = () => ({ generation: ++n });
  await requestRead(env, "account", load);
  await run(
    env,
    "INSERT INTO events VALUES('one','2026-12-04','test',NULL,'redacted')",
  );
  assert.equal((await requestRead(env, "account", load)).generation, 1);
  await run(
    env,
    "/* unknown statement */ UPDATE settings SET value=value WHERE id=1",
  );
  assert.equal((await requestRead(env, "account", load)).generation, 2);
});
test("in-flight read from invalidated generation cannot repopulate current snapshot", async () => {
  const { env: base } = environment();
  const env = metered(base).env;
  let finish!: (v: any) => void;
  const old = requestRead(
    env,
    "account",
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  await Promise.resolve();
  await run(
    env,
    "UPDATE account_context SET generation=generation+1 WHERE id=1",
  );
  const current = await activeAccount(env);
  finish({ generation: 0 });
  await old;
  assert.equal((await activeAccount(env)).generation, current.generation);
});
test("quoted security writes and INSERT OR REPLACE invalidate existing snapshots", async () => {
  const { env: base } = environment();
  const env = metered(base).env;
  await activeAccount(env);
  await run(env, 'UPDATE "account_context" SET generation=9 WHERE id=1');
  assert.equal((await activeAccount(env)).generation, 9);
  await run(
    env,
    "INSERT INTO credentials VALUES(1,'first','first','cipher-first','2026-01-01','2027-01-01')",
  );
  const loader = () =>
    env.DB.prepare("SELECT * FROM credentials WHERE id=1").first<any>();
  assert.equal(
    (await requestRead(env, "credentials", loader))!.user_id,
    "first",
  );
  await run(
    env,
    "INSERT OR REPLACE INTO credentials VALUES(1,'second','second','cipher-second','2026-01-01','2027-01-01')",
  );
  assert.equal(
    (await requestRead(env, "credentials", loader))!.user_id,
    "second",
  );
});
