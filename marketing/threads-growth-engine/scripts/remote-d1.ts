/** Node runner adapter. A failed or ambiguous request is never retried automatically. */
interface Statement {
  sql: string;
  params: unknown[];
}
export class RemoteD1Error extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "RemoteD1Error";
  }
}
function fail(code: string): never {
  throw new RemoteD1Error(code);
}
function params(values: unknown[]) {
  if (
    values.length > 100 ||
    values.some(
      (value) =>
        !(
          value === null ||
          typeof value === "string" ||
          (typeof value === "number" && Number.isFinite(value))
        ),
    )
  )
    fail("remote_d1_params");
  return [...values];
}
export function createRemoteD1(
  endpoint: string,
  token: string,
  fetcher: typeof fetch = fetch,
): D1Database {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return fail("remote_d1_endpoint");
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
    )
  )
    fail("remote_d1_endpoint");
  if (typeof token !== "string" || token.length < 32) fail("remote_d1_token");
  const statements = new WeakMap<object, Statement>();
  async function execute(items: Statement[]): Promise<D1Result[]> {
    if (items.length < 1 || items.length > 30) fail("remote_d1_statements");
    const body = JSON.stringify({ statements: items });
    if (new TextEncoder().encode(body).length > 128 * 1024)
      fail("remote_d1_body_limit");
    let response: Response;
    try {
      const send = fetcher;
      response = await send(url.href, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(30000),
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body,
      });
    } catch {
      return fail("remote_d1_transport_unknown");
    }
    if (response.status >= 300 && response.status < 400)
      fail("remote_d1_redirect");
    if (!response.ok) fail("remote_d1_http_" + response.status);
    let data: any;
    try {
      data = await response.json();
    } catch {
      return fail("remote_d1_response_unknown");
    }
    if (
      !data ||
      !Array.isArray(data.results) ||
      data.results.length !== items.length ||
      data.results.some(
        (result: any) =>
          !result ||
          result.success !== true ||
          !Array.isArray(result.results) ||
          !result.meta ||
          typeof result.meta !== "object",
      )
    )
      fail("remote_d1_response_unknown");
    return data.results;
  }
  function prepare(sql: string, values: unknown[] = []): D1PreparedStatement {
    if (typeof sql !== "string" || !sql.trim()) fail("remote_d1_sql");
    const descriptor = { sql, params: params(values) };
    const statement = {
      bind: (...values: unknown[]) => prepare(sql, values),
      all: async <T = Record<string, unknown>>() =>
        (await execute([descriptor]))[0] as D1Result<T>,
      run: async <T = Record<string, unknown>>() =>
        (await execute([descriptor]))[0] as D1Result<T>,
      first: async <T = Record<string, unknown>>(column?: string) => {
        const row = (await execute([descriptor]))[0].results[0] as
          Record<string, unknown> | undefined;
        if (!row) return null;
        if (column === undefined) return row as T;
        if (!Object.hasOwn(row, column)) fail("remote_d1_column_missing");
        return row[column] as T;
      },
      raw: async <T = unknown[]>(options?: { columnNames?: boolean }) => {
        const rows = (await execute([descriptor]))[0].results as Record<
          string,
          unknown
        >[];
        const columns = rows.length ? Object.keys(rows[0]) : [];
        const values = rows.map((row) => columns.map((column) => row[column]));
        return (options?.columnNames ? [columns, ...values] : values) as T[];
      },
    };
    statements.set(statement, descriptor);
    return statement as unknown as D1PreparedStatement;
  }
  return {
    prepare,
    batch: async <T = unknown>(items: D1PreparedStatement[]) => {
      const descriptors = items.map((statement) => {
        const descriptor = statements.get(statement);
        if (!descriptor) fail("remote_d1_foreign_statement");
        return descriptor;
      });
      return (await execute(descriptors)) as D1Result<T>[];
    },
    exec: async () => fail("remote_d1_unsupported"),
    dump: async () => fail("remote_d1_unsupported"),
    withSession: () => fail("remote_d1_unsupported"),
  } as unknown as D1Database;
}
