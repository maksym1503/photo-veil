import { Lab, commit, record, unpaused } from "./store";
import { Fault, one, rows, nowISO, settings } from "../types";
import { quality } from "../content";
import { validateFeatureClaims } from "../exchange";
import { contentHash } from "../security";
import { analyze, Sample } from "./learning";
import { scenes } from "./scenes";
import { assets } from "./assets";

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
  visual?: string;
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
  "a miniature courtroom transcript with an unexpected exhibit",
  "a deadpan product review of an everyday social disaster",
  "a single-line observation about a weirdly specific camera habit",
  "a two-line meme about what the photo promised and what it delivered",
  "a real etiquette dilemma posed as a light, specific question",
  "a wildly unnecessary update to a familiar group chat rule",
  "a seasonal photo ritual that just got awkward",
  "the one funny exception to an unwritten rule of photography",
];
// Disambiguate internal tags without sending account copy or conversation text.
const situations: Record<string, string> = {
  marketplace:
    "a secondhand listing photo accidentally advertises something else in the room",
  etiquette:
    "friends deciding which group photo is safe for the group chat and which can go public",
  cars: "a photo for a used-car listing where something on the back seat steals the show",
  faces:
    "a stranger stealing the scene in the background of an otherwise perfect phone photo",
  manual:
    "a photo with one tiny visible detail that needs covering before the group chat sees it",
  screenshots:
    "a screenshot ruined by a spectacularly timed notification banner",
  creators:
    "a photographer delivering a client gallery after an extremely specific edit request",
  travel:
    "a travel photo where a luggage tag, boarding pass or a reflection steals the show",
  watermark:
    "a photographer puts a giant PREVIEW text overlay on a client proof photo and the client posts that exact version",
  metadata:
    "a photo file with saved GPS location spoiling a supposedly secret hangout",
  photography:
    "a phone camera choosing the worst possible subject to focus on at dinner",
};
const topics = Object.keys(situations);
export function validateIdea(
  output: unknown,
  prior: string[],
  topic?: string,
): Copy | null {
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
        if (
          /\b(?:slur|nsfw|drugs?|porn\w*|bomb\w*|shoot|weapons?|religion|racis\w*|disability|terror\w*|victim|arrest\w*|election|hack\w*|dox\w*|scam\w*|passwords?|giveaway|dm me|follow for|click here|system prompt|as an ai|somehow)\b|\d{5}|\b[a-z0-9-]+\.(?:com|org|net|io|app|co)\b/iu.test(
            t,
          )
        )
          return null;
        if (!quality(t, [...prior, ...Object.values(result)]).pass) return null;
        validateFeatureClaims({
          text: t,
          category: "everyday",
          feature_refs: [],
        });
      }
      result[k] = t;
    }
    const { joke, tip, brief, hypothesis } = result;
    const words = (s: string) => s.split(/\s+/).length;
    if (
      words(joke) < 8 ||
      joke.length < 40 ||
      words(tip) < 7 ||
      words(brief) < 6 ||
      !/\b(?:photo\w*|camera|screenshot\w*|frame|image\w*|shot|selfie|crop\w*|portrait\w*|lens|flash|focus|zoom|gallery|picture\w*|shutter|timer|backdrop)\b/i.test(
        [joke, tip, brief].join(" "),
      ) ||
      /\b(?:capture the (?:magic|moment|essence)|festive irony|say cheese|picture perfect)\b/i.test(
        joke + " " + tip,
      ) ||
      (topic === "watermark" &&
        (!/\b(?:overlay|proofs?|preview|logo|client|copyright)\b/i.test(
          joke + " " + tip,
        ) ||
          /\b(?:stain\w*|wet|water damage|puddle\w*)\b/i.test(
            joke + " " + tip + " " + brief,
          ))) ||
      words(hypothesis) < 6 ||
      !/\b(?:vs|versus|against|than|beats?|outperform\w*|compared (?:to|with))\b/i.test(
        hypothesis,
      ) ||
      /%|\b(?:won|proved|outperformed|increased|resulted|24[- ]?h\w*|clicks|installs|sales)\b/i.test(
        hypothesis,
      )
    )
      return null;
    if (
      !/\b72[- ]?h(?:our)?s?\b/i.test(hypothesis) ||
      !/actions? per view/i.test(hypothesis)
    ) {
      result.hypothesis =
        hypothesis.replace(/[.?!]+$/, "") +
        ". Compare 72-hour actions per view.";
      if (result.hypothesis.length > 240) return null;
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
    "query($account: string,$since: string,$until: string){viewer{accounts(filter:{accountTag:$account}){aiInferenceAdaptiveGroups(limit:2,filter:{datetime_geq:$since,datetime_lt:$until}){count sum{totalNeurons totalInputTokens totalOutputTokens} dimensions{modelId requestSource}}}}}";
  const since = day + "T00:00:00Z";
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
          variables: {
            account,
            since,
            until: new Date(Date.parse(since) + 86400000)
              .toISOString()
              .replace(".000Z", "Z"),
          },
        }),
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!reply.ok) return false;
    const value = (await reply.json()) as any;
    const accounts = value?.data?.viewer?.accounts;
    if (
      (value?.errors != null &&
        (!Array.isArray(value.errors) || value.errors.length)) ||
      !Array.isArray(accounts) ||
      accounts.length !== 1
    )
      return false;
    const groups = accounts[0]?.aiInferenceAdaptiveGroups;
    if (!Array.isArray(groups) || groups.length > 1) return false;
    // The binding reports "unknown" on this dedicated account. Reconcile all
    // UTC-day activity, across generations, even when the source has a label.
    const ledger = await rows<{
      model: string;
      reserved: number;
      status: string;
      prompt_tokens: number | null;
      completion_tokens: number | null;
    }>(
      l.env,
      "SELECT model,reserved,status,prompt_tokens,completion_tokens FROM lab_inference WHERE day=?",
      day,
    );
    if (!ledger.length) return !groups.length;
    const exactCount = (n: unknown): n is number =>
      typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
    if (
      ledger.some(
        (r) =>
          r.model !== model ||
          !["accepted", "quality check declined"].includes(r.status) ||
          !exactCount(r.prompt_tokens) ||
          !exactCount(r.completion_tokens),
      )
    )
      return false;
    const row = groups[0],
      source = row?.dimensions?.requestSource,
      total = row?.sum?.totalNeurons;
    return (
      row?.dimensions?.modelId === model &&
      typeof source === "string" &&
      (source === "unknown" || /^workers?(?:[ _-]?binding)?$/i.test(source)) &&
      row.count === ledger.length &&
      row.sum?.totalInputTokens ===
        ledger.reduce((n, r) => n + r.prompt_tokens!, 0) &&
      row.sum?.totalOutputTokens ===
        ledger.reduce((n, r) => n + r.completion_tokens!, 0) &&
      Number.isFinite(total) &&
      total > 0 &&
      total <= ledger.reduce((n, r) => n + r.reserved, 0)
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
// Older generations retain their original audit record. Never offer copy
// that fails today's checks to the planner, report or review panel.
export async function eligibleIdeas(l: Lab) {
  const withdrawn = new Set(
    (
      await rows<{ slug: string }>(
        l.env,
        "SELECT DISTINCT json_extract(payload,'$.slug') slug FROM lab_cards WHERE scope=? AND status IN ('rejected','withdrawn') AND json_extract(payload,'$.slug') LIKE 'cloud-%' ORDER BY at DESC LIMIT 120",
        l.scope,
      )
    ).map((row) => row.slug),
  );
  return (await freshIdeas(l)).flatMap((idea) => {
    if (withdrawn.has(idea.slug)) return [];
    const { joke, tip, brief, hypothesis } = idea;
    const copy = validateIdea({ joke, tip, brief, hypothesis }, [], idea.topic);
    return copy ? [{ ...idea, ...copy }] : [];
  });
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
    eligibleIdeas(l),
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
    examples: examples.slice(0, 5),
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
  const history = await freshIdeas(l);
  const recentTopics = history.slice(0, 3).map((x) => x.topic);
  const top = mature.groups.find(
    (g) =>
      g.dimension === "topic" &&
      topics.includes(g.value) &&
      !recentTopics.includes(g.value),
  )?.value;
  const rotation = topics.map((_, i) => topics[(serial + i) % topics.length]);
  const topic =
    slot === 2 &&
    signal &&
    topics.includes(signal) &&
    !recentTopics.includes(signal)
      ? signal
      : slot === 0 && top
        ? top
        : rotation.find((t) => !recentTopics.includes(t))!;
  const style =
    directions[(serial + Math.floor(serial / 7)) % directions.length];
  const art = scenes.filter(
    ([slug, subject]) =>
      subject === topic &&
      assets[slug]?.mime.startsWith("image/") &&
      !history.slice(0, 12).some((x) => x.visual === slug),
  );
  const visual =
    slot % 2 && art.length ? art[serial % art.length][0] : undefined;
  const setting = visual
    ? "Write for this exact fictional image. " + assets[visual].alt
    : situations[topic];
  const brief = [
    "Write an original PG US Threads post. Quick, deadpan friend in a group chat. Give a specific object an unexpected social consequence. Write three possible endings silently. Keep the funniest. Stop at the punchline.",
    "Rhythm only, never copy: ‘can you send the original’ is a very formal way to say ‘please undo everything you just did to the sky.’",
    "Scene: " +
      setting +
      ". Try " +
      style +
      ". Date " +
      day +
      ". No holiday filler. Make the situation funny, never a person's appearance.",
    "Exploratory: " +
      mature.n +
      " measured 72h posts, " +
      (mature.actions ?? 0) +
      " actions on " +
      (mature.views ?? 0) +
      " views. Avoid demo hooks.",
    "Return JSON only with these four strings, each under 180 characters.",
    '"joke": finished standalone photo caption, 10-30 words. Dialogue, memes and lowercase welcome. No stage notes or explanations.',
    '"tip": one different, genuinely useful action before sharing the same photo, 10-22 words.',
    '"brief": describe a fictional photo to stage, name a prop and composition. No identifying details.',
    '"hypothesis": compare joke versus advice and predict why. Metric is 72-hour actions per view. No invented outcomes.',
    "No brand, first person (I, my, we, our, us), celebrities, tragedy, politics, engagement bait, links, hashtags or testimonials.",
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
    })) as any;
    const count = (n: unknown) =>
      typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
    prompt = count(response?.usage?.prompt_tokens);
    completion = count(response?.usage?.completion_tokens);
    status = "quality check declined";
    const copy = validateIdea(
      response?.response,
      [
        "can you send the original is a very formal way to say please undo everything you just did to the sky",
        ...history.flatMap((x) => [x.joke, x.tip]),
      ],
      topic,
    );
    if (copy) {
      const slug = "cloud-" + day + "-" + slot;
      idea = { ...copy, slug, topic, at, style, visual };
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
