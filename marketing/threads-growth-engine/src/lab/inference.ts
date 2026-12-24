import { Lab, commit, record, unpaused } from "./store";
import { Fault, one, rows, nowISO, settings } from "../types";
import { quality } from "../content";
import { validateFeatureClaims } from "../exchange";
import { contentHash } from "../security";
import { analyze, Sample } from "./learning";
import { scenes } from "./scenes";

export const model = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const maxCalls = 5,
  reservation = 190,
  limit = reservation * maxCalls;
const keys = ["joke", "tip", "brief", "hypothesis"] as const;
type Copy = Record<(typeof keys)[number], string>;
export interface Idea extends Copy {
  slug: string;
  topic: string;
  at: string;
  style: string;
}
const directions = [
  "a three-word setup and an absurdly specific punchline",
  "a tiny argument between two inanimate objects in the photo",
  "a fake classified ad for something nobody would sell",
  "the quiet social rule a friend just broke, in deadpan lowercase",
  "a completely unnecessary award for an everyday mishap",
  "a two-line mock receipt, give one item a ridiculous price",
  "a scene from a family group chat, leave out the explanation",
  "a hyper-specific thing the camera noticed before the photographer",
  "a photo described as if it's an apartment listing",
  "a mock job title for a background object",
];
const topics = [...new Set(scenes.map((x) => x[1]))];
const schema = {
  type: "object",
  properties: Object.fromEntries(keys.map((k) => [k, { type: "string" }])),
  required: [...keys],
  additionalProperties: false,
};
export function validateIdea(output: unknown, prior: string[]): Copy | null {
  try {
    let v =
      typeof output === "string"
        ? JSON.parse(
            output
              .trim()
              .replace(/^\x60{3}(?:json)?\s*/i, "")
              .replace(/\x60{3}$/, ""),
          )
        : output;
    if (!v || typeof v !== "object" || Object.keys(v).length !== keys.length)
      return null;
    const result = {} as Copy;
    for (const k of keys) {
      if (typeof v[k] !== "string") return null;
      const t = v[k].trim().normalize("NFC");
      if (
        t.length < 12 ||
        t.length > 240 ||
        /[<>@#\u0000-\u0009\u000b-\u001f\u202a-\u202e]|https?:|www\.|\b(?:i|i'm|my|our|we|us|veil|vail|download|subscribe|died|trump|politic\w*|war|shooting|traged\w*|nude|sex\w*|abuse|minor|suicide|leak\w*|kill\w*|harass\w*|guarantee\w*|like and share|follow me|comment below|tag a friend)\b/i.test(
          t,
        )
      )
        return null;
      if (k === "joke" || k === "tip") {
        if (!quality(t, [...prior, ...Object.values(result)]).pass) return null;
        validateFeatureClaims({
          text: t,
          category: "everyday",
          feature_refs: [],
        });
      }
      result[k] = t;
    }
    return result;
  } catch {
    return null;
  }
}
function allowed(l: Lab) {
  return (
    l.env.MODE === "LIVE" &&
    l.config.content &&
    l.config.level === 3 &&
    l.env.ZERO_COST === "true" &&
    l.env.AI_ENABLED !== "true" &&
    l.env.LAB_AI_ALLOWANCE === l.scope &&
    !!l.env.LAB_AI
  );
}
// A second independent brake on the dedicated deployment. Account telemetry
// cannot allocate capacity. The reservation and sole-consumer requirement still apply.
export async function accountHeadroom(
  l: Lab,
  day: string,
  transport: typeof fetch = fetch,
) {
  const token = l.env.CF_ANALYTICS_TOKEN,
    account = l.env.CF_ACCOUNT_ID;
  if (!token || !account || !/^[0-9a-f]{32}$/.test(account)) return false;
  const query =
    "query($account: string,$since: string){viewer{accounts(filter:{accountTag:$account}){aiInferenceAdaptiveGroups(limit:2,filter:{datetime_geq:$since}){count sum{totalNeurons} dimensions{requestSource}}}}}";
  try {
    const reply = await transport(
      "https://api.cloudflare.com/client/v4/graphql",
      {
        method: "POST",
        // workerd rejects redirect="error" before dispatch. Manual mode keeps
        // the bearer at the fixed origin. The non-2xx guard rejects redirects.
        redirect: "manual",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query,
          variables: { account, since: day + "T00:00:00Z" },
        }),
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!reply.ok) return false;
    const value = (await reply.json()) as any;
    const groups =
      value?.data?.viewer?.accounts?.[0]?.aiInferenceAdaptiveGroups;
    if (value?.errors?.length || !Array.isArray(groups) || groups.length > 1)
      return false;
    if (!groups.length) return true;
    if (
      !/^workers?(?:[ _-]?binding)?$/i.test(
        groups[0]?.dimensions?.requestSource ?? "",
      )
    )
      return false;
    const total = groups[0].sum?.totalNeurons;
    const reserved = await one<{ used: number; calls: number }>(
      l.env,
      "SELECT coalesce(sum(reserved),0) used,count(*) calls FROM lab_inference WHERE day=? AND status IN ('accepted','quality check declined')",
      day,
    );
    return (
      Number.isFinite(total) &&
      total >= 0 &&
      total <= reserved!.used &&
      Number.isSafeInteger(groups[0].count) &&
      groups[0].count >= 0 &&
      groups[0].count <= reserved!.calls
    );
  } catch {
    return false;
  }
}
export async function freshIdeas(l: Lab, n = 60): Promise<Idea[]> {
  const data = await rows<{ idea: string }>(
    l.env,
    "SELECT idea FROM lab_inference WHERE scope=? AND status='accepted' AND idea IS NOT NULL ORDER BY at DESC LIMIT ?",
    l.scope,
    n,
  );
  return data.map((r) => JSON.parse(r.idea));
}
export async function aiStatus(l: Lab) {
  const day = nowISO().slice(0, 10);
  const [usage, last, success, examples] = await Promise.all([
    one<{
      used: number;
      calls: number;
      prompt: number | null;
      completion: number | null;
    }>(
      l.env,
      "SELECT COALESCE(sum(reserved),0) used, count(*) calls, sum(prompt_tokens) prompt, sum(completion_tokens) completion FROM lab_inference WHERE day=?",
      day,
    ),
    one<{ status: string; at: string }>(
      l.env,
      "SELECT status,at FROM lab_inference WHERE scope=? ORDER BY at DESC LIMIT 1",
      l.scope,
    ),
    one<{ finished: string }>(
      l.env,
      "SELECT finished FROM lab_inference WHERE scope=? AND status='accepted' ORDER BY finished DESC LIMIT 1",
      l.scope,
    ),
    freshIdeas(l, 5),
  ]);
  const failure = await one<{ at: string; reason: string }>(
    l.env,
    "SELECT at, reason FROM lab_activity WHERE scope=? AND action='Lab task stopped' AND reason='AI allocation could not be verified' ORDER BY at DESC LIMIT 1",
    l.scope,
  );
  const unavailable = failure && (!last || failure.at > last.at);
  const paused = (await settings(l.env)).pause;
  const state = paused
    ? "Paused"
    : !allowed(l)
      ? "Disabled"
      : unavailable
        ? "Fallback"
        : last?.status === "accepted" &&
            Date.parse(last.at) > Date.now() - 86400000
          ? "Operational"
          : last
            ? "Fallback"
            : "Awaiting first run";
  return {
    provider: "Cloudflare Workers AI",
    model,
    state,
    successAt: success?.finished ?? null,
    attemptAt: unavailable ? failure.at : (last?.at ?? null),
    reason: paused
      ? "Emergency pause"
      : !allowed(l)
        ? "Requires Level 3, content, model binding and a verified free allocation."
        : unavailable
          ? failure.reason
          : usage!.calls >= maxCalls
            ? "Daily inference limit reached. Resets at 00:00 UTC."
            : last?.status === "accepted" && state === "Operational"
              ? "Validated private output."
              : last?.status === "accepted"
                ? "No successful generation in 24 hours."
                : (last?.status ?? "Waiting for a private generation slot."),
    used: usage!.used,
    limit,
    remaining: Math.max(0, limit - usage!.used),
    calls: usage!.calls,
    maxCalls,
    promptTokens: usage!.prompt,
    completionTokens: usage!.completion,
    examples,
    spendMicros: 0,
    spendLimitMicros: 0,
  };
}
// One slot per UTC interval, shared by every account generation. Neither manual
// invocation nor a timeout can repeat a call or refund a reservation.
export async function generatePrivate(
  l: Lab,
  samples: Sample[],
  signal?: string,
  transport: typeof fetch = fetch,
) {
  if (!allowed(l)) return { status: "disabled" };
  const at = nowISO(),
    day = at.slice(0, 10),
    hour = Number(at.slice(11, 13));
  if (hour === 23 && Number(at.slice(14, 16)) >= 50)
    return { status: "utc_rollover" };
  const slot = Math.floor((hour * maxCalls) / 24);
  if (
    await one(
      l.env,
      "SELECT 1 FROM lab_inference WHERE day=? AND slot=?",
      day,
      slot,
    )
  )
    return { status: "reserved" };
  if (!(await accountHeadroom(l, day, transport))) {
    await commit(
      l,
      [
        record(
          l,
          "Lab task stopped",
          "AI allocation could not be verified",
          "Account analytics unavailable or other usage detected",
          "Keep content private and use editorial fallback",
          "No inference request",
        ),
      ],
      unpaused,
    );
    return { status: "unverified headroom" };
  }
  const serial = Math.floor(Date.parse(day) / 86400000) * maxCalls + slot;
  const mature = analyze(samples, 72);
  const top = mature.groups.find(
    (g) => g.dimension === "topic" && topics.includes(g.value),
  )?.value;
  const topic =
    slot === 2 && signal && topics.includes(signal)
      ? signal
      : slot === 0 && top
        ? top
        : topics[serial % topics.length];
  const style =
    directions[(serial + Math.floor(serial / 5)) % directions.length];
  const brief = [
    "Write one entirely original US Threads photo comedy concept. Read like an observant younger friend with excellent comic timing. No brand or product. Specific everyday objects, surprising detail, a real joke with a turn. No privacy lecture.",
    "Date " +
      day +
      ". Subject: " +
      topic +
      ". Format: " +
      style +
      ". Use a current seasonal detail if natural. No celebrity, news, tragedy, politics, engagement bait, emoji, hashtags, URLs, testimonials or first person.",
    "Audience signal: " +
      mature.n +
      " measured 72-hour posts, " +
      (mature.actions ?? 0) +
      " actions on " +
      (mature.views ?? 0) +
      " views. Evidence is exploratory. Avoid demonstration hooks.",
    "Return JSON only with four strings, each 25-165 characters. joke: the finished caption, no explanation. tip: a different practical photo caption about the same scene. brief: a shootable fictional visual, no real people or data. hypothesis: propose an A/B test of two creative treatments with 72-hour actions per view as outcome. No invented results. Never use I, my, we or our.",
  ].join("\n");
  if (new TextEncoder().encode(brief).length > 1800)
    throw new Fault("lab_prompt_limit");
  const db = l.env.DB;
  try {
    await commit(
      l,
      [
        db
          .prepare(
            "INSERT INTO lab_inference(day,slot,scope,at,model,reserved,status) VALUES(?,?,?,?,?,?,'reserved')",
          )
          .bind(day, slot, l.scope, at, model, reservation),
      ],
      unpaused +
        " AND (SELECT coalesce(sum(reserved),0) FROM lab_inference WHERE day=?)<=? AND json_extract((SELECT value FROM settings WHERE id=1),'$.monthlyBudgetMicros')=0",
      [day, limit - reservation],
    );
  } catch (e) {
    if (e instanceof Fault && e.status === 409) return { status: "blocked" };
    throw e;
  }
  let status = "model unavailable",
    idea: Idea | null = null,
    prompt: number | null = null,
    completion: number | null = null;
  try {
    const response = (await l.env.LAB_AI!.run(model, {
      messages: [{ role: "user", content: brief }],
      max_tokens: 384,
      temperature: 0.93,
      response_format: { type: "json_schema", json_schema: schema },
    })) as any;
    const count = (n: unknown) =>
      typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
    prompt = count(response?.usage?.prompt_tokens);
    completion = count(response?.usage?.completion_tokens);
    status = "quality check declined";
    const history = await freshIdeas(l);
    const copy = validateIdea(
      response?.response,
      history.flatMap((x) => [x.joke, x.tip]),
    );
    if (copy) {
      const slug = "cloud-" + day + "-" + slot;
      idea = { ...copy, slug, topic, at, style };
      status = "accepted";
    }
  } catch {
    /* No logging of provider payloads. Keep the reservation. */
  }
  const done = nowISO();
  try {
    await commit(
      l,
      [
        db
          .prepare(
            "UPDATE lab_inference SET status=?,finished=?,prompt_tokens=?,completion_tokens=?,idea=?,fingerprint=? WHERE day=? AND slot=? AND scope=? AND status='reserved'",
          )
          .bind(
            status,
            done,
            prompt,
            completion,
            idea ? JSON.stringify(idea) : null,
            idea ? await contentHash(idea.joke) : null,
            day,
            slot,
            l.scope,
          ),
        record(
          l,
          "Private generation",
          topic + " · " + style,
          model +
            " · " +
            reservation +
            " Neurons reserved · " +
            mature.n +
            " mature observations",
          "Fresh caption, concept and test hypothesis",
          status,
        ),
      ],
      unpaused,
    );
  } catch (e) {
    if (e instanceof Fault && e.status === 409) return { status: "discarded" };
    throw e;
  }
  return { status };
}
