import {
  Env,
  nowISO,
  enableRequestReads,
  invalidateRequestReads,
} from "./types";
// Only fixed repository tables whose writes do not change the three security snapshots.
const otherTables = new Set([
  "posts",
  "events",
  "usage_daily",
  "locks",
  "snapshots",
  "account_snapshots",
  "replies",
  "ai_usage",
  "strategy_history",
  "reports",
  "acquisition",
  "media",
  "oauth_states",
  "pending_connections",
  "policy_slots",
  "publication_slots",
  "operation_guards",
  "live_health",
  "provider_health",
  "meta_quota",
]);
function invalidatesReads(sql: string) {
  // Unknown/comment-prefixed/quoted SQL and compound statements deliberately invalidate.
  // This is an allowlist of complete command/table prefixes, not a search for security-table substrings.
  const source = sql.trim();
  const semi = source.indexOf(";");
  if (semi !== -1 && semi !== source.length - 1) return true;
  if (/^SELECT(?:\s|$)/i.test(source)) return false;
  const match =
    /^(?:INSERT(?:\s+OR\s+(?:ABORT|FAIL|IGNORE|REPLACE|ROLLBACK))?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+(?:ABORT|FAIL|IGNORE|REPLACE|ROLLBACK))?|DELETE\s+FROM)\s+(?:main\.)?([a-zA-Z_][a-zA-Z_0-9]*)(?=\s|\(|;|$)/i.exec(
      source,
    );
  return !match || !otherTables.has(match[1].toLowerCase());
}
/** Measures this Worker's D1 metadata, never provider account billing totals. */
export function metered(env: Env) {
  const db = env.DB;
  let reads = 0,
    writes = 0,
    queries = 0,
    bridges = 0;
  let requestEnv: Env;
  const statements = new WeakMap<object, { raw: any; invalidates: boolean }>();
  const collect = (r: any) => {
    queries++;
    reads += Number(r?.meta?.rows_read || 0);
    writes += Number(r?.meta?.rows_written || 0);
    return r;
  };
  const execute = async <T>(
    invalidates: boolean,
    action: () => Promise<T>,
  ): Promise<T> => {
    if (invalidates) invalidateRequestReads(requestEnv);
    try {
      return await action();
    } finally {
      if (invalidates) invalidateRequestReads(requestEnv);
    }
  };
  const wrap = (raw: any, invalidates: boolean): any => {
    const statement = {
      raw,
      bind(...args: any[]) {
        try {
          return wrap(raw.bind(...args), invalidates);
        } catch (error) {
          if (invalidates) invalidateRequestReads(requestEnv);
          throw error;
        }
      },
      async all() {
        bridges++;
        return execute(invalidates, async () => collect(await raw.all()));
      },
      async run() {
        bridges++;
        return execute(invalidates, async () => collect(await raw.run()));
      },
      async first(column?: string) {
        bridges++;
        return execute(invalidates, async () => {
          const r = collect(await raw.all());
          const row = r.results?.[0] ?? null;
          return column && row ? row[column] : row;
        });
      },
    };
    statements.set(statement, { raw, invalidates });
    return statement;
  };
  const binding = {
    prepare(sql: string) {
      const invalidates = invalidatesReads(sql);
      try {
        return wrap(db.prepare(sql), invalidates);
      } catch (error) {
        if (invalidates) invalidateRequestReads(requestEnv);
        throw error;
      }
    },
    async batch(stmts: any[]) {
      bridges++;
      const invalidates = stmts.some(
        (s) =>
          !s ||
          typeof s !== "object" ||
          !statements.has(s) ||
          statements.get(s)!.invalidates,
      );
      return execute(invalidates, async () => {
        const results = await db.batch(
          stmts.map((s) => statements.get(s)?.raw || s.raw || s),
        );
        for (const r of results) collect(r);
        return results;
      });
    },
  } as unknown as D1Database;
  requestEnv = { ...env, DB: binding };
  enableRequestReads(requestEnv);
  return {
    env: requestEnv,
    snapshot: () => ({ reads, writes, queries, bridges }),
    async flush() {
      if (!queries) return;
      bridges++;
      await db
        .prepare(
          "INSERT INTO usage_daily(day,invocations,db_reads,db_writes) VALUES(?,1,?,?) ON CONFLICT(day) DO UPDATE SET invocations=invocations+1,db_reads=db_reads+excluded.db_reads,db_writes=db_writes+excluded.db_writes",
        )
        .bind(nowISO().slice(0, 10), reads, writes + 1)
        .run();
    },
  };
}
