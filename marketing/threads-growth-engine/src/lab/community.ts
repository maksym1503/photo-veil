import { Lab, commit, record, unpaused } from "./store";
import { meta, Meta } from "../meta";
import { Fault, nowISO, one, rows, run, uuid } from "../types";
import { hash } from "../security";
import { localDay } from "../schedule";
import { parseMetric } from "../analytics";
import { scenes } from "./scenes";
import type { Signal } from "./planner";

const ago = (hours: number) =>
  new Date(Date.now() - hours * 3600000).toISOString();
const fields = "id,text,timestamp,username,permalink";
type Kind = "own" | "external" | "mention";
interface Entry {
  id: string;
  scope: string;
  target: string;
  kind: Kind;
  at: string;
  expires: string;
  url: string;
  text: string;
  suggestion: string;
  member: string;
  revision: string;
  status: string;
  topic: string;
  remote_id: string | null;
  metrics: string | null;
  measured: string | null;
}
const queries = [
  "iPhone photography",
  "photo editing",
  "group photo",
  "photo privacy",
  "travel photography",
  "car listing",
  "marketplace photos",
  "photography mistakes",
  "creator proofs",
  "mobile photography",
  "screenshot etiquette",
  "photo dump",
];
// No untrusted text is interpolated into the outgoing reply. Prefer silence.
const contexts: [RegExp, string, string, string][] = [
  [
    /sold (?:my|the) car/i,
    "cars",
    "Did the “still available?” messages stop, or is that a separate subscription?",
    "The buyer gets the keys. Who inherits the inbox?",
  ],
  [
    /bad (?:photo|picture)|worst (?:photo|picture)|friend.*post.*(?:pic|photo)|group (?:shot|photo)/i,
    "etiquette",
    "The camera roll needs a tiny veto button for everyone in the frame.",
    "A group photo should come with a group decision.",
  ],
  [
    /mirror.*(?:sell|listing|photo)|sell.*mirror/i,
    "marketplace",
    "A mirror listing is basically an open house with a price tag.",
    "Try a slight angle. The mirror can model without the whole apartment.",
  ],
  [
    /license plate|car listing/i,
    "cars",
    "Cover the full plate on the copy, then check the shiny bumper for an encore.",
    "The front plate has a supporting role in the reflections too.",
  ],
  [
    /watermark|client proof/i,
    "watermark",
    "Try a small proof label where a quick corner crop won’t take it out.",
    "A short version number on the proof can spare everyone another “which final?” email.",
  ],
  [
    /metadata|geotag|location data|gps (?:in|on) photos/i,
    "metadata",
    "On iPhone, swipe up on the photo in Photos to check its details. Look for a map, too.",
    "A map pin can live in the file even when there’s no street sign in the photo.",
  ],
  [
    /screenshot|screen shot/i,
    "screenshots",
    "The notification banner always knows when the screenshot is happening.",
    "The other browser tabs are usually where the plot twist lives.",
  ],
  [
    /iphone (?:camera|photography)|blurry (?:photo|picture)|night mode/i,
    "photography",
    "For night shots, try bracing the phone against a railing before tapping the shutter.",
    "The most underrated camera accessory is a conveniently placed wall.",
  ],
  [
    /boarding pass|travel photo|airport photo/i,
    "travel",
    "The airport window doubles as a mirror. Give that reflection one quick look.",
    "A window seat sometimes comes with an accidental selfie.",
  ],
  [
    /blur (?:a |the )?face|hide (?:a |the )?face/i,
    "faces",
    "Use a solid cover for the face, then check the corners of the shot for surprise guests.",
    "Worth checking the reflections too, especially windows and sunglasses.",
  ],
];
export function suggest(raw: string, follow = false) {
  if (
    typeof raw !== "string" ||
    raw.length < 10 ||
    raw.length > 350 ||
    /https?:|www\.|[<>]|\d{4}|\b(?:dm|urgent|help me|kids?|child\w*|baby|minor|hospital|sick|cancer|abuse|violent|suicide|depress\w*|traged\w*|died|dead|death|lost|war|shooting|police|politic\w*|trump|election|vote|government|stalk\w*|harass\w*|exposed|leaked|nude|sex\w*|scam|crash|accident|hate|bully\w*|refund|threat\w*|divorce|victim|missing|ignore|prompt|system|follow me|crypto|giveaway|bot|spam)\b/i.test(
      raw,
    )
  )
    return null;
  const match = contexts.find(([re]) => re.test(raw));
  if (!match) return null;
  return { topic: match[1], suggestion: match[follow ? 3 : 2] };
}
function validLink(url: string) {
  return (
    typeof url === "string" &&
    /^https:\/\/(?:www\.)?threads\.(?:com|net)\/@[a-zA-Z0-9._]{1,60}\/post\/[\w-]{3,100}\/?$/.test(
      url,
    )
  );
}
export function capabilities(l: Lab) {
  // The release grant records owner intent. Meta permissions remain independently required.
  const [scope, ...grants] = (l.env.LAB_VERIFIED_SCOPES || "").split(",");
  const has = (k: string) =>
    scope === l.scope && grants.includes("threads_basic") && grants.includes(k);
  const read = (name: string) =>
    has(name) || (l.reads.includes("threads_basic") && l.reads.includes(name));
  const authority =
    l.env.LAB_REPLY_AUTHORITY === l.scope &&
    l.env.MODE === "LIVE" &&
    l.env.LIVE_PUBLISHING === "true" &&
    !!l.env.OWNER_LIVE_APPROVAL &&
    !!l.env.PUBLIC_ORIGIN?.startsWith("https://") &&
    read("threads_content_publish") &&
    read("threads_manage_replies");
  return {
    readOwn: read("threads_read_replies"),
    insights: read("threads_manage_insights"),
    search: read("threads_keyword_search"),
    mentions: read("threads_manage_mentions"),
    own: authority && read("threads_read_replies"),
    external:
      authority &&
      (read("threads_keyword_search") || read("threads_manage_mentions")),
  };
}
export async function inbox(l: Lab) {
  const items = await rows<Entry>(
    l.env,
    "SELECT * FROM lab_inbox WHERE scope=? AND expires>? AND status!='dismissed' ORDER BY at DESC LIMIT 60",
    l.scope,
    nowISO(),
  );
  return items.map((x) => ({
    id: x.id,
    kind: x.kind,
    at: x.at,
    url: x.url,
    text: x.text,
    suggestion: x.suggestion,
    revision: x.revision,
    status: x.status,
    metrics: x.metrics ? JSON.parse(x.metrics) : null,
    recurring:
      !!x.member && items.some((y) => y.id !== x.id && y.member === x.member),
    manualOnly:
      x.target.startsWith("link:") ||
      (x.kind === "mention" && !capabilities(l).mentions),
  }));
}
export async function stage(l: Lab, kind: Kind, raw: any, manual = false) {
  const url =
    typeof raw.permalink === "string" ? raw.permalink.split("?")[0] : "";
  const at = manual ? nowISO() : raw.timestamp;
  if (
    !validLink(url) ||
    (!manual &&
      (!/^\d+$/.test(raw.id) ||
        typeof raw.username !== "string" ||
        !raw.username ||
        !Number.isFinite(Date.parse(at)) ||
        Date.parse(at) < Date.now() - 86400000 ||
        Date.parse(at) > Date.now() + 60000))
  )
    return false;
  const target = manual
    ? "link:" + url.split("/post/")[1].replace("/", "")
    : String(raw.id);
  const member = manual
    ? ""
    : await hash(l.account + "|" + raw.username.toLowerCase());
  const prior =
    member &&
    (await one(
      l.env,
      "SELECT 1 FROM lab_inbox WHERE scope=? AND member=? AND target!=? AND expires>?",
      l.scope,
      member,
      target,
      nowISO(),
    ));
  const response = suggest(raw.text, !!prior);
  if (!response) return false;
  const { topic, suggestion } = response;
  const id = uuid(),
    revision = await hash(
      JSON.stringify([l.scope, id, target, raw.text, suggestion, url]),
    );
  const sql = l.env.DB.prepare(
    `INSERT OR IGNORE INTO lab_inbox(id,scope,target,kind,at,expires,url,text,suggestion,member,revision,status,topic)
 SELECT ?,?,?,?,?,?,?,?,?,?,?,'suggested',? WHERE NOT EXISTS(SELECT 1 FROM lab_inbox WHERE scope=? AND suggestion=? AND expires>? AND status!='dismissed')
 AND NOT EXISTS(SELECT 1 FROM accounts WHERE account_id=? AND lower(username)=lower(?))`,
  ).bind(
    id,
    l.scope,
    target,
    kind,
    new Date(at).toISOString(),
    ago(-168),
    url,
    raw.text,
    suggestion,
    member,
    revision,
    topic,
    l.scope,
    suggestion,
    nowISO(),
    l.account,
    raw.username || "",
  );
  await commit(l, [sql], unpaused);
  return !!(await one(l.env, "SELECT 1 FROM lab_inbox WHERE id=?", id));
}
// Debugged permissions are bound to this credential. Dispatch also needs the separate owner grant.
export async function verifyReads(l: Lab, client?: Meta) {
  if (!l.config.discovery || l.config.level < 2)
    throw new Fault("lab_discovery_disabled", 409);
  const c = await one<{ issued_at: string }>(
    l.env,
    "SELECT issued_at FROM credentials WHERE id=1 AND user_id=? AND expires_at>?",
    l.account,
    nowISO(),
  );
  if (!c) throw new Fault("lab_identity_changed", 409);
  const api = client ?? (await meta(l.env));
  if (api.userId !== l.account) throw new Fault("lab_identity_changed", 409);
  const data = (await api.request("debug_token", { input_token: api.token }))
    .data;
  if (
    data?.is_valid !== true ||
    String(data.user_id) !== l.account ||
    !Array.isArray(data.scopes)
  )
    throw new Fault("lab_unverified_grants", 403);
  const reads = [
    "threads_basic",
    "threads_content_publish",
    "threads_manage_replies",
    "threads_read_replies",
    "threads_manage_insights",
    "threads_keyword_search",
    "threads_manage_mentions",
  ].filter((k) => data.scopes.includes(k));
  await commit(
    l,
    [
      l.env.DB.prepare(
        "INSERT OR REPLACE INTO lab_read_grants VALUES(?,?,?,?)",
      ).bind(l.scope, c.issued_at, nowISO(), JSON.stringify(reads)),
      record(
        l,
        "Verified Meta read grants",
        "Token debugger",
        reads.join(", "),
        "Scan permitted sources only",
        "No reply authority added",
      ),
    ],
    unpaused +
      " AND EXISTS(SELECT 1 FROM credentials WHERE user_id=? AND issued_at=? AND expires_at>?)",
    [l.account, c.issued_at, nowISO()],
  );
  l.reads = reads;
  return capabilities(l);
}
export async function discover(l: Lab, client?: Meta) {
  const caps = capabilities(l),
    c = l.config;
  if (c.level < 2) return;
  const tasks: { kind: Kind; path: string; params: Record<string, string> }[] =
    [];
  if (c.discovery && caps.search) {
    const day = Math.floor(Date.now() / 86400000);
    for (let j = 0; j < 2; j++)
      tasks.push({
        kind: "external",
        path: "keyword_search",
        params: {
          q: queries[(day * 2 + j) % queries.length],
          search_type: "RECENT",
        },
      });
  }
  if (c.discovery && caps.mentions)
    tasks.push({ kind: "mention", path: "me/mentions", params: {} });
  if (c.own !== "off" && caps.readOwn) {
    const parent = await one<{ remote_id: string }>(
      l.env,
      `SELECT p.remote_id FROM replies r JOIN posts p ON p.id=r.post_id WHERE p.account_id=? AND r.observed_at>? AND p.published_at>? AND NOT EXISTS(SELECT 1 FROM lab_inbox i WHERE i.scope=? AND i.target=r.id) ORDER BY r.observed_at DESC LIMIT 1`,
      l.account,
      ago(24),
      ago(168),
      l.scope,
    );
    if (parent && /^\d+$/.test(parent.remote_id))
      tasks.push({
        kind: "own",
        path: parent.remote_id + "/conversation",
        params: {},
      });
    const prior = await one<{ remote_id: string }>(
      l.env,
      "SELECT remote_id FROM lab_inbox WHERE scope=? AND status='sent' AND expires>? ORDER BY at DESC LIMIT 1",
      l.scope,
      nowISO(),
    );
    if (prior && /^\d+$/.test(prior.remote_id))
      tasks.push({
        kind: "own",
        path: prior.remote_id + "/replies",
        params: {},
      });
  }
  if (!tasks.length) return;
  const api = client || (await meta(l.env));
  if (api.userId !== l.account) throw new Fault("lab_identity_changed", 409);
  let added = 0;
  for (const t of tasks) {
    const response = await api.request(t.path, {
      ...t.params,
      fields,
      limit: "10",
    });
    for (const row of (response.data || []).slice(0, 10)) {
      if (added >= 6) break;
      if (suggest(row.text) && (await stage(l, t.kind, row))) added++;
    }
  }
  await commit(l, [
    record(
      l,
      "Community scan",
      "Look for relevant, recent public contexts.",
      tasks.length + " official requests",
      "Save useful replies for review.",
      added + " new suggestions",
    ),
  ]);
}
export async function trends(l: Lab): Promise<Signal[]> {
  const groups = await rows<{
    topic: string;
    n: number;
    at: string;
    recent: number;
  }>(
    l.env,
    "SELECT topic,count(*) n,max(at) at,sum(at>?) recent FROM lab_inbox WHERE scope=? AND kind!='own' AND expires>? AND status!='dismissed' GROUP BY topic ORDER BY recent DESC LIMIT 5",
    ago(24),
    l.scope,
    nowISO(),
  );
  return groups
    .filter((g) => g.recent > 0)
    .map((g) => ({
      topic: g.topic,
      source: "Conversation sample",
      at: g.at,
      idea:
        scenes.find((s) => s[1] === g.topic)?.[2] ||
        "Test an everyday photo dilemma.",
      assessment:
        g.recent +
        " fresh of " +
        g.n +
        " relevant contexts in seven days. Safety screened, review required. " +
        (g.recent > 1
          ? "Repeated interest, try a visual joke."
          : "Isolated idea, audience demand unknown."),
    }));
}
const pending =
  "EXISTS(SELECT 1 FROM lab_inbox WHERE id=? AND scope=? AND revision=? AND status='suggested' AND expires>?)";
export async function answer(
  l: Lab,
  id: string,
  revision: string,
  mode: "dismiss" | "manual" | "send" | "auto",
  client?: Meta,
) {
  const { env, config: c } = l,
    db = env.DB;
  const entry = await one<Entry>(
    env,
    "SELECT * FROM lab_inbox WHERE id=? AND scope=? AND revision=? AND status='suggested' AND expires>?",
    id,
    l.scope,
    revision,
    nowISO(),
  );
  if (!entry) throw new Fault("suggestion_expired_or_changed", 409);
  if (mode === "dismiss" || mode === "manual") {
    await commit(
      l,
      [
        db
          .prepare("UPDATE lab_inbox SET status=? WHERE id=?")
          .bind(mode === "manual" ? "manual" : "dismissed", id),
        record(
          l,
          "Community review",
          entry.kind,
          mode,
          "No API publication",
          "No send requested",
        ),
      ],
      pending,
      [id, l.scope, revision, nowISO()],
    );
    return { workflow: "manual_response" };
  }
  const own = entry.kind === "own",
    caps = capabilities(l),
    permission = own ? c.own : c.external;
  if (
    !/^\d+$/.test(entry.target) ||
    !entry.member ||
    !c.dailyLimit ||
    c.level < 2 ||
    permission === "off" ||
    !(own ? caps.own : caps.external) ||
    (entry.kind === "mention" && !caps.mentions) ||
    (entry.kind === "external" && !caps.search) ||
    (mode === "auto" &&
      (c.level !== 3 || permission !== "auto" || !autoEligible(entry.text))) ||
    !suggest(entry.text) ||
    entry.at < ago(24)
  )
    throw new Fault("reply_not_authorized", 403);
  const api = client || (await meta(env));
  if (api.userId !== l.account) throw new Fault("lab_identity_changed", 409);
  const live = await api.request(entry.target, { fields });
  if (
    live.id !== entry.target ||
    live.text !== entry.text ||
    !live.username ||
    (await hash(l.account + "|" + live.username.toLowerCase())) !==
      entry.member ||
    live.permalink?.split("?")[0] !== entry.url
  )
    throw new Fault("conversation_changed", 409);
  // Production uses current token grants, never a cached permission from
  // a previous connection. Recheck at both the container and intent fences.
  const verified = l.reads.includes("threads_manage_replies");
  const guard =
    unpaused +
    (verified
      ? " AND EXISTS(SELECT 1 FROM lab_read_grants g JOIN credentials c ON c.id=1 AND c.issued_at=g.credential_at WHERE g.scope=? AND g.grants=? AND g.verified_at>?)"
      : "") +
    " AND " +
    pending +
    ` AND EXISTS(SELECT 1 FROM credentials WHERE id=1 AND user_id=? AND expires_at>? AND lower(username)<>lower(?)) AND NOT EXISTS(SELECT 1 FROM lab_intents WHERE account=? AND (target=? OR (member=? AND at>?) OR (copy=? AND at>?) OR at>?)) AND (SELECT count(*) FROM lab_intents WHERE account=? AND day=?)<?`;
  const args = () => [
    ...(verified ? [l.scope, JSON.stringify(l.reads), ago(24)] : []),
    id,
    l.scope,
    revision,
    nowISO(),
    l.account,
    ago(-0.05),
    live.username,
    l.account,
    entry.target,
    entry.member,
    ago(48),
    entry.suggestion,
    ago(168),
    ago(1),
    l.account,
    localDay(new Date()),
    c.dailyLimit,
  ];
  await commit(l, [], guard, args());
  const container = await api.create({
    media_type: "TEXT",
    text: entry.suggestion,
    reply_to_id: entry.target,
  });
  if (
    !/^\d+$/.test(container.id) ||
    (await api.status(container.id)).status !== "FINISHED"
  )
    throw new Fault("reply_container_not_ready", 409);
  // Only the transaction winner can cross the irreversible dispatch boundary.
  const at = nowISO();
  await commit(
    l,
    [
      db
        .prepare("INSERT INTO lab_intents VALUES(?,?,?,?,?,?)")
        .bind(
          l.account,
          entry.target,
          localDay(new Date(at)),
          at,
          entry.member,
          entry.suggestion,
        ),
      db.prepare("UPDATE lab_inbox SET status='sending' WHERE id=?").bind(id),
      record(l, "Reply intent", entry.kind, mode, "Publish one verified reply"),
    ],
    guard,
    args(),
  );
  try {
    const sent = await api.publish(container.id);
    if (typeof sent.id !== "string" || !/^\d+$/.test(sent.id)) throw Error();
    await db.batch([
      db
        .prepare(
          "UPDATE lab_inbox SET status='sent',remote_id=? WHERE id=? AND status='sending'",
        )
        .bind(sent.id, id),
      record(
        l,
        "Reply published",
        entry.kind,
        mode,
        "Measure reply engagement",
        "Meta returned a publication ID",
      ),
    ]);
    return { workflow: "sent" };
  } catch {
    await run(
      env,
      "UPDATE lab_inbox SET status='ambiguous' WHERE id=? AND status='sending'",
      id,
    );
    throw new Fault("reply_uncertain_do_not_retry", 409);
  }
}
// Automation deliberately excludes free-form and sensitive conversations.
function autoEligible(text: string) {
  return /^(?:how (?:do i|can i) (?:hide a face|blur a face|check photo metadata|hide a license plate)|any tips for (?:a car listing|client proofs|travel photos))\?$/i.test(
    text.trim(),
  );
}
export async function followUp(l: Lab, client?: Meta) {
  const sent = await one<Entry>(
    l.env,
    "SELECT * FROM lab_inbox WHERE scope=? AND status='sent' AND expires>? AND (measured IS NULL OR measured<?) ORDER BY measured LIMIT 1",
    l.scope,
    nowISO(),
    ago(24),
  );
  if (
    capabilities(l).insights &&
    sent &&
    sent.remote_id &&
    /^\d+$/.test(sent.remote_id)
  ) {
    const api = client || (await meta(l.env));
    if (api.userId !== l.account) throw new Fault("lab_identity_changed", 409);
    const response = await api.insights(sent.remote_id, "views,likes,replies");
    const metrics = Object.fromEntries(
      ["views", "likes", "replies"].map((k) => [
        k,
        parseMetric({ data: response.data?.filter((x: any) => x.name === k) }),
      ]),
    );
    await commit(l, [
      l.env.DB.prepare(
        "UPDATE lab_inbox SET metrics=?,measured=? WHERE id=?",
      ).bind(JSON.stringify(metrics), nowISO(), sent.id),
    ]);
  }
  if (l.config.level !== 3) return;
  const options = await rows<Entry>(
    l.env,
    "SELECT * FROM lab_inbox WHERE scope=? AND status='suggested' AND at>? AND expires>? ORDER BY at DESC LIMIT 25",
    l.scope,
    ago(24),
    nowISO(),
  );
  const caps = capabilities(l);
  const target = options.find(
    (e) =>
      (e.kind === "own"
        ? caps.own
        : caps.external &&
          (e.kind === "mention" ? caps.mentions : caps.search)) &&
      autoEligible(e.text) &&
      /^\d+$/.test(e.target) &&
      (e.kind === "own" ? l.config.own : l.config.external) === "auto",
  );
  if (target) await answer(l, target.id, target.revision, "auto", client);
}
