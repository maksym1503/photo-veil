import { type Env } from "./types";
import { equalSecret } from "./security";

type RunnerDBEnv = Pick<Env, "DB" | "ADMIN_TOKEN"> & { RUNNER_TOKEN?: string };
const MAX_BYTES = 128 * 1024;
function reply(status: number, error: string) {
  return Response.json(
    { error },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
function keys(
  value: unknown,
  expected: string[],
): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === expected.length &&
    expected.every((key) => Object.hasOwn(value, key))
  );
}
/** Lexical boundary only: quoted semicolons/comment-looking data remain ordinary SQL literals. */
function allowedSQL(sql: unknown): sql is string {
  if (
    typeof sql !== "string" ||
    !/^(?:SELECT|INSERT|UPDATE|DELETE)\b/i.test(sql.trim()) ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(sql)
  )
    return false;
  let quote = "";
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (quote) {
      if (ch === quote) {
        if (quote !== "]" && sql[i + 1] === quote) i++;
        else quote = "";
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "[") {
      quote = "]";
      continue;
    }
    if (
      sql.slice(i, i + 2) === "--" ||
      sql.slice(i, i + 2) === "/*" ||
      sql.slice(i, i + 2) === "*/"
    )
      return false;
    if (ch === ";" && sql.slice(i + 1).trim()) return false;
  }
  return !quote;
}
function validParam(value: unknown) {
  return (
    value === null ||
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

/** Privileged runner-only transport. Database identity is exclusively the configured DB binding. */
export async function handleRunnerDB(
  req: Request,
  env: RunnerDBEnv,
): Promise<Response> {
  if (req.method !== "POST") return reply(405, "runner_db_method");
  if (
    !env.RUNNER_TOKEN ||
    env.RUNNER_TOKEN.length < 32 ||
    env.RUNNER_TOKEN === env.ADMIN_TOKEN
  )
    return reply(503, "runner_db_unconfigured");
  const authorization = req.headers.get("authorization") || "";
  if (
    !authorization.startsWith("Bearer ") ||
    !(await equalSecret(authorization.slice(7), env.RUNNER_TOKEN))
  )
    return reply(401, "unauthorized");
  if (Number(req.headers.get("content-length")) > MAX_BYTES)
    return reply(413, "runner_db_body_limit");
  let body: unknown;
  try {
    const reader = req.body?.getReader();
    if (!reader) return reply(400, "runner_db_body");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return reply(413, "runner_db_body_limit");
      }
      chunks.push(value);
    }
    const data = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      data.set(chunk, offset);
      offset += chunk.length;
    }
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
  } catch {
    return reply(400, "runner_db_body");
  }
  if (
    !keys(body, ["statements"]) ||
    !Array.isArray(body.statements) ||
    body.statements.length < 1 ||
    body.statements.length > 30
  )
    return reply(400, "runner_db_statements");
  // Validate the whole request before preparing or executing any statement.
  for (const statement of body.statements) {
    if (
      !keys(statement, ["sql", "params"]) ||
      !allowedSQL(statement.sql) ||
      !Array.isArray(statement.params) ||
      statement.params.length > 100 ||
      !statement.params.every(validParam)
    )
      return reply(400, "runner_db_statement");
  }
  try {
    const results = await env.DB.batch(
      body.statements.map((statement: any) =>
        env.DB.prepare(statement.sql).bind(...statement.params),
      ),
    );
    return Response.json(
      { results },
      {
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  } catch {
    return reply(503, "runner_db_failed");
  }
}
