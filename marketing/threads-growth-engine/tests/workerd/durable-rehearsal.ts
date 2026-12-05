import fixture, {
  type RehearsalEnv,
  SYNTHETIC_ACCOUNT,
  SYNTHETIC_KEY,
} from "./live-rehearsal";
import { authorized } from "../../src/security";

export interface DurableRehearsalEnv extends RehearsalEnv {
  INTERNAL_RUNNER?: DurableObjectNamespace;
}
const phases = new Set([
  "quota",
  "create",
  "ready",
  "publish",
  "image-quota",
  "image-create",
  "image-ready",
  "image-publish",
]);
function json(error: string, status: number) {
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
function syntheticConfiguration(env: DurableRehearsalEnv) {
  const name = env.REHEARSAL_DB_NAME;
  if (
    typeof name !== "string" ||
    !/^vail-cpu-rehearsal-[a-f0-9]{8}$/.test(name)
  )
    return false;
  let origin: URL;
  try {
    origin = new URL(env.PUBLIC_ORIGIN || "");
  } catch {
    return false;
  }
  return (
    env.REHEARSAL === "synthetic-only" &&
    origin.protocol === "https:" &&
    origin.hostname.startsWith(name + ".") &&
    /^vail-cpu-rehearsal-[a-f0-9]{8}\.[a-z0-9-]+\.workers\.dev$/.test(
      origin.hostname,
    ) &&
    !origin.username &&
    !origin.password &&
    !origin.port &&
    origin.pathname === "/" &&
    !origin.search &&
    !origin.hash &&
    env.EXPECTED_THREADS_USER_ID === SYNTHETIC_ACCOUNT &&
    env.TOKEN_ENCRYPTION_KEY === SYNTHETIC_KEY &&
    env.MODE === "LIVE" &&
    env.LIVE_PUBLISHING === "true" &&
    env.OWNER_LIVE_APPROVAL === "synthetic-only" &&
    env.ZERO_COST === "true" &&
    env.LIVE_CANARY_ACCEPTED === "true" &&
    !env.THREADS_APP_ID &&
    !env.THREADS_APP_SECRET &&
    !env.CF_ANALYTICS_TOKEN &&
    !env.OPENAI_API_KEY &&
    !env.ANTHROPIC_API_KEY &&
    !env.ALERT_WEBHOOK_URL &&
    typeof env.REHEARSAL_RUN_NONCE === "string" &&
    /^[a-f0-9]{32}$/i.test(env.REHEARSAL_RUN_NONCE)
  );
}

async function boundary(req: Request, env: DurableRehearsalEnv) {
  const url = new URL(req.url);
  if (
    req.method !== "POST" ||
    url.pathname !== "/probe" ||
    url.search ||
    url.hash
  )
    return json("not_found", 404);
  if (!(await authorized(req, env))) return json("unauthorized", 401);
  if (
    !syntheticConfiguration(env) ||
    !phases.has(req.headers.get("x-rehearsal-phase") || "")
  )
    return json("synthetic_isolation_required", 403);
  if (req.headers.get("x-rehearsal-run-nonce") !== env.REHEARSAL_RUN_NONCE)
    return json("version_propagating", 409);
  return null;
}

/** Internal singleton actor only. Each invocation gets its own phase snapshot; stored Env never changes. */
export class SyntheticRehearsalRunner {
  constructor(
    _state: DurableObjectState,
    private readonly env: DurableRehearsalEnv,
  ) {}
  async fetch(req: Request) {
    const rejected = await boundary(req, this.env);
    if (rejected) return rejected;
    return fixture.fetch(req, {
      ...this.env,
      REHEARSAL_PHASE: req.headers.get("x-rehearsal-phase")!,
    });
  }
}

export default {
  async fetch(req: Request, env: DurableRehearsalEnv) {
    const rejected = await boundary(req, env);
    if (rejected) return rejected;
    const namespace = env.INTERNAL_RUNNER;
    if (
      !namespace ||
      typeof namespace.idFromName !== "function" ||
      typeof namespace.get !== "function"
    )
      return json("internal_runner_unavailable", 503);
    try {
      const stub = namespace.get(
        namespace.idFromName("synthetic-only-singleton"),
      );
      if (!stub || typeof stub.fetch !== "function")
        return json("internal_runner_unavailable", 503);
      // Neither URL/body nor caller-supplied actor IDs select the runner or its operation.
      return await stub.fetch(
        new Request("https://synthetic-runner.invalid/probe", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + env.ADMIN_TOKEN,
            "x-rehearsal-phase": req.headers.get("x-rehearsal-phase")!,
            "x-rehearsal-run-nonce": env.REHEARSAL_RUN_NONCE!,
          },
        }),
      );
    } catch {
      return json("internal_runner_unavailable", 503);
    }
  },
};
