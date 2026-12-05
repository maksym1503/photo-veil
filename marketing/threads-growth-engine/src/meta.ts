import { queueMetaAudit } from "./audit-buffer";
import { activeAccount, zeroCost } from "./accounts";
import {
  Env,
  Credential,
  Fault,
  one,
  run,
  nowISO,
  event,
  requestRead,
} from "./types";
import { seal, unseal } from "./security";
export const GRAPH = "https://graph.threads.com";
export class MetaError extends Fault {
  constructor(
    public apiCode: number,
    public retryable: boolean,
    status: number,
  ) {
    super("meta_" + apiCode, status);
  }
}
type MetaAudit = (
  path: string,
  status: number,
  diagnostic?: string,
) => Promise<void>;
const routes = new Set([
  "me",
  "threads",
  "threads_publish",
  "threads_publishing_limit",
  "insights",
  "threads_insights",
  "replies",
  "access_token",
  "refresh_access_token",
]);
function safeRoute(path: string) {
  if (path === "/oauth/access_token") return "oauth/access_token";
  const tail = path.split("/").at(-1) || "";
  return routes.has(tail) ? tail : "object";
}
function transportDiagnostic(error: unknown) {
  if (error instanceof Error) {
    if (["AbortError", "TimeoutError"].includes(error.name))
      return "transport_timeout";
    if (error.message.includes("Illegal invocation"))
      return "transport_illegal_invocation";
    if (error.name === "TypeError") return "transport_network";
  }
  return "transport_unknown";
}
function auditFor(env: Env): MetaAudit {
  return async (path, status, diagnostic) => {
    const code =
      safeRoute(path) + ":" + status + (diagnostic ? ":" + diagnostic : "");
    if (!queueMetaAudit(env, code)) await event(env, "meta_api", null, code);
  };
}

function numericCode(value: unknown, fallback: number) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}
export class Meta {
  constructor(
    public token: string,
    public userId: string,
    private fetcher: typeof fetch = fetch,
    private audit?: MetaAudit,
  ) {}
  async request(
    path: string,
    params: Record<string, string> = {},
    method = "GET",
  ): Promise<any> {
    const url = new URL(GRAPH + "/v1.0/" + path);
    const headers: Record<string, string> = {
      Authorization: "Bearer " + this.token,
    };
    let body: URLSearchParams | undefined;
    if (method === "GET")
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    else {
      body = new URLSearchParams(params);
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    }
    let response: Response;
    try {
      // Native workerd fetch rejects a Meta instance as its receiver.
      const fetcher = this.fetcher;
      response = await fetcher(url, {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      await this.audit?.(safeRoute(path), 0, transportDiagnostic(error));
      // Preserve publication ambiguity/retry semantics; diagnostics are separate fixed codes.
      throw new Fault("meta_transport_unknown", 503);
    }
    let data: any;
    try {
      data = await response.json();
    } catch (error) {
      const malformed = error instanceof SyntaxError;
      await this.audit?.(
        safeRoute(path),
        response.status,
        malformed ? "response_invalid_json" : transportDiagnostic(error),
      );
      if (!malformed) throw new Fault("meta_transport_unknown", 503);
      if (!response.ok)
        throw new MetaError(
          response.status,
          response.status === 429 || response.status >= 500,
          response.status,
        );
      throw new Fault("meta_response_invalid_json", 502);
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      await this.audit?.(
        safeRoute(path),
        response.status,
        "response_invalid_shape",
      );
      throw new Fault("meta_response_invalid_shape", 502);
    }
    const code = numericCode(data.error?.code, response.status);
    await this.audit?.(
      safeRoute(path),
      response.status,
      data.error ? "api_" + code : undefined,
    );
    if (!response.ok || data.error) {
      throw new MetaError(
        code,
        response.status === 429 ||
          response.status >= 500 ||
          [1, 2, 4, 17, 32, 613].includes(code),
        response.status || 502,
      );
    }
    return data;
  }
  me() {
    return this.request("me", { fields: "id,username" });
  }
  quota() {
    return this.request(this.userId + "/threads_publishing_limit", {
      fields: "quota_usage,config",
    });
  }
  create(params: Record<string, string>) {
    return this.request(this.userId + "/threads", params, "POST");
  }
  status(id: string) {
    return this.request(id, { fields: "id,status,error_message" });
  }
  publish(id: string) {
    return this.request(
      this.userId + "/threads_publish",
      { creation_id: id },
      "POST",
    );
  }
  info(id: string) {
    return this.request(id, { fields: "id,permalink,text,timestamp" });
  }
  recent() {
    return this.request(this.userId + "/threads", {
      fields: "id,text,timestamp,permalink",
      limit: "100",
    });
  }
  insights(id: string, metric: string) {
    return this.request(id + "/insights", { metric });
  }
  account(metric: string) {
    return this.request(this.userId + "/threads_insights", { metric });
  }
  replies(id: string, after?: string) {
    return this.request(id + "/replies", {
      fields: "id,text,username,timestamp",
      limit: "20",
      ...(after ? { after } : {}),
    });
  }
}
export async function meta(env: Env, fetcher: typeof fetch = fetch) {
  const c = await requestRead(env, "credentials", () =>
    one<Credential>(env, "SELECT * FROM credentials WHERE id=1"),
  );
  if (!c) throw new Fault("threads_not_connected", 503);
  const context = await activeAccount(env);
  if (
    zeroCost(env)
      ? !context.reviewed ||
        context.account_id !== c.user_id ||
        (!!env.EXPECTED_THREADS_USER_ID &&
          c.user_id !== env.EXPECTED_THREADS_USER_ID)
      : !env.EXPECTED_THREADS_USER_ID ||
        c.user_id !== env.EXPECTED_THREADS_USER_ID
  )
    throw new Fault("account_mismatch", 503);
  if (Date.parse(c.expires_at) < Date.now() + 60000)
    throw new Fault("token_expired", 503);
  return new Meta(
    await unseal(env, c.token_cipher, c.user_id),
    c.user_id,
    fetcher,
    auditFor(env),
  );
}
async function tokenRequest(
  env: Env,
  path: string,
  params: Record<string, string>,
  method = "GET",
  fetcher: typeof fetch = fetch,
) {
  const u = new URL(GRAPH + path);
  let body: URLSearchParams | undefined;
  const headers: Record<string, string> = {};
  if (method === "GET")
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  else {
    body = new URLSearchParams(params);
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  const audit = auditFor(env);
  let r: Response;
  try {
    r = await fetcher(u, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    await audit(path, 0, transportDiagnostic(error));
    throw new Fault("oauth_token_transport_unknown", 503);
  }
  let d: any;
  try {
    d = await r.json();
  } catch (error) {
    await audit(
      path,
      r.status,
      error instanceof SyntaxError
        ? "response_invalid_json"
        : transportDiagnostic(error),
    );
    throw new Fault("oauth_token_response_invalid", 502);
  }
  const valid =
    d &&
    typeof d === "object" &&
    !Array.isArray(d) &&
    typeof d.access_token === "string" &&
    d.access_token.length > 0;
  await audit(
    path,
    r.status,
    d?.error
      ? "api_" + numericCode(d.error?.code, r.status)
      : valid
        ? undefined
        : "response_invalid_shape",
  );
  if (!r.ok || !valid) throw new Fault("oauth_token_exchange_failed", 502);
  return d;
}
export async function connect(
  env: Env,
  code: string,
  consumedGeneration?: number,
) {
  if (
    !env.THREADS_APP_ID ||
    !env.THREADS_APP_SECRET ||
    !env.OAUTH_REDIRECT_URI ||
    (!zeroCost(env) && !env.EXPECTED_THREADS_USER_ID)
  )
    throw new Fault("oauth_configuration_missing", 503);
  const context = await activeAccount(env);
  if (
    consumedGeneration !== undefined &&
    context.generation !== consumedGeneration
  )
    throw new Fault("account_changed_during_oauth", 409);
  const short = await tokenRequest(
    env,
    "/oauth/access_token",
    {
      client_id: env.THREADS_APP_ID,
      client_secret: env.THREADS_APP_SECRET,
      grant_type: "authorization_code",
      redirect_uri: env.OAUTH_REDIRECT_URI,
      code,
    },
    "POST",
  );
  const long = await tokenRequest(env, "/access_token", {
    grant_type: "th_exchange_token",
    client_secret: env.THREADS_APP_SECRET,
    access_token: short.access_token,
  });
  if (!Number.isFinite(long.expires_in) || long.expires_in <= 0)
    throw new Fault("oauth_token_response_invalid", 502);
  const api = new Meta(
    long.access_token,
    String(short.user_id),
    fetch,
    auditFor(env),
  );
  const profile = await api.me();
  if (
    typeof profile.id !== "string" ||
    !profile.id ||
    typeof profile.username !== "string" ||
    !profile.username
  )
    throw new Fault("oauth_profile_response_invalid", 502);
  if (
    (env.EXPECTED_THREADS_USER_ID &&
      profile.id !== env.EXPECTED_THREADS_USER_ID) ||
    (context.account_id && context.account_id !== profile.id)
  )
    throw new Fault("account_mismatch");
  if (zeroCost(env)) {
    const saved = await run(
      env,
      "INSERT OR REPLACE INTO pending_connections(id,account_id,username,token_cipher,expires_at,generation,scopes,issued_at) SELECT 1,?,?,?,?,?,?,? WHERE (SELECT generation FROM account_context WHERE id=1)=?",
      profile.id,
      profile.username,
      await seal(env, long.access_token, profile.id),
      new Date(Date.now() + long.expires_in * 1000).toISOString(),
      context.generation,
      "requested:threads_basic,threads_content_publish,threads_read_replies,threads_manage_insights",
      nowISO(),
      context.generation,
    );
    if (saved.meta.changes !== 1)
      throw new Fault("account_changed_during_oauth", 409);
    return { ...profile, reviewRequired: true };
  }
  await run(
    env,
    "INSERT OR REPLACE INTO credentials VALUES(1,?,?,?,?,?)",
    profile.id,
    profile.username,
    await seal(env, long.access_token, profile.id),
    nowISO(),
    new Date(Date.now() + long.expires_in * 1000).toISOString(),
  );
  return profile;
}
export async function refresh(env: Env, fetcher: typeof fetch = fetch) {
  const c = await requestRead(env, "credentials", () =>
    one<Credential>(env, "SELECT * FROM credentials WHERE id=1"),
  );
  if (!c || Date.parse(c.expires_at) > Date.now() + 14 * 86400000) return;
  if (Date.parse(c.expires_at) <= Date.now())
    throw new Fault("token_expired", 503);
  if (Date.parse(c.issued_at) > Date.now() - 86400000) return;
  const result = await tokenRequest(
    env,
    "/refresh_access_token",
    {
      grant_type: "th_refresh_token",
      access_token: await unseal(env, c.token_cipher, c.user_id),
    },
    "GET",
    fetcher,
  );
  await run(
    env,
    "UPDATE credentials SET token_cipher=?,issued_at=?,expires_at=? WHERE id=1 AND token_cipher=?",
    await seal(env, result.access_token, c.user_id),
    nowISO(),
    new Date(Date.now() + result.expires_in * 1000).toISOString(),
    c.token_cipher,
  );
  return true;
}
