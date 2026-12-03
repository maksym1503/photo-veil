import { Env, nowISO } from "./types";
/** Measures this Worker's D1 result metadata, never provider account billing totals. */
export function metered(env: Env) {
  const db = env.DB;
  let reads = 0,
    writes = 0,
    queries = 0;
  const collect = (r: any) => {
    queries++;
    reads += Number(r?.meta?.rows_read || 0);
    writes += Number(r?.meta?.rows_written || 0);
    return r;
  };
  const wrap = (raw: any): any => ({
    raw,
    bind(...a: any[]) {
      return wrap(raw.bind(...a));
    },
    async all() {
      return collect(await raw.all());
    },
    async run() {
      return collect(await raw.run());
    },
    async first(column?: string) {
      const r = collect(await raw.all());
      const row = r.results?.[0] ?? null;
      return column && row ? row[column] : row;
    },
  });
  const binding = {
    prepare: (s: string) => wrap(db.prepare(s)),
    batch: async (stmts: any[]) => {
      const results = await db.batch(stmts.map((s) => s.raw || s));
      for (const r of results) collect(r);
      return results;
    },
  } as unknown as D1Database;
  return {
    env: { ...env, DB: binding },
    async flush() {
      if (!queries) return;
      await db
        .prepare(
          "INSERT INTO usage_daily(day,invocations,db_reads,db_writes) VALUES(?,1,?,?) ON CONFLICT(day) DO UPDATE SET invocations=invocations+1,db_reads=db_reads+excluded.db_reads,db_writes=db_writes+excluded.db_writes",
        )
        .bind(nowISO().slice(0, 10), reads, writes + 1)
        .run();
    },
  };
}
