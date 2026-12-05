import { Env, nowISO, uuid, Fault } from "./types";
interface Record {
  id: string;
  at: string;
  code: string;
}
const buffers = new WeakMap<Env, Record[]>();
/** Request-local sanitized API observations only; never tokens, URLs, request bodies or decisions. */
export function beginMetaAudits(env: Env) {
  if (!buffers.has(env)) buffers.set(env, []);
}
export function queueMetaAudit(env: Env, code: string) {
  const buffer = buffers.get(env);
  if (!buffer) return false;
  if (!/^[a-z0-9_/:.-]{1,100}$/.test(code) || buffer.length >= 20)
    throw new Fault("meta_audit_invalid", 503);
  buffer.push({ id: uuid(), at: nowISO(), code });
  // Successful observations are durably audited with the phase commit. Mirror failures only.
  if (!/^[a-z_/]+:2[0-9]{2}$/.test(code))
    console.log(JSON.stringify({ kind: "meta_api", entity: null, code }));
  return true;
}
/** API audit and phase result share one atomic persistence boundary. Failure retains the audit buffer. */
export async function auditBatch(env: Env, statements: D1PreparedStatement[]) {
  const buffer = buffers.get(env),
    records = buffer ? [...buffer] : [];
  const result = await env.DB.batch([
    ...statements,
    ...records.map((r) =>
      env.DB.prepare("INSERT OR IGNORE INTO events VALUES(?,?,?,?,?)").bind(
        r.id,
        r.at,
        "meta_api",
        null,
        r.code,
      ),
    ),
  ]);
  if (buffer && records.length) {
    const committed = new Set(records.map((r) => r.id));
    buffers.set(
      env,
      buffer.filter((r) => !committed.has(r.id)),
    );
  }
  return result;
}
export async function flushMetaAudits(env: Env) {
  if (buffers.get(env)?.length) await auditBatch(env, []);
}
