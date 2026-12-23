import { Env, Fault, Post, rows, one, nowISO, settings, run } from "../types";
import { quality, validateMedia, campaignLink } from "../content";
import { contentHash, revisionHash, hash } from "../security";
import { localDay, nextDay, localToUTC } from "../schedule";
import {
  Lab,
  context,
  record,
  commit,
  validateConfig,
  unpaused,
} from "./store";
import { intelligence, train, Sample } from "./learning";
import { inventory, plan, seasonal } from "./planner";
import { Card, evaluate } from "./experiments";
import {
  inbox,
  stage,
  answer,
  capabilities,
  discover,
  trends,
  followUp,
  verifyReads,
} from "./community";
import { assets } from "./assets";
import { generatePrivate, aiStatus } from "./inference";
import { mixFor } from "./editorial";
import { weeklyReport } from "./report";

async function evidence(l: Lab) {
  const { env, account, scope } = l;
  const samples = await rows<Sample>(
    env,
    `SELECT p.id,p.text,p.topic,p.category,p.hook_type,p.style,p.media_json,p.campaign_link,p.permalink,p.published_at,p.scheduled_at,s.window_hours,s.metrics_json,s.observed_at FROM posts p JOIN snapshots s ON p.id=s.post_id WHERE p.account_id=? AND p.status='published' AND s.window_hours IN(24,72) ORDER BY s.observed_at DESC LIMIT 540`,
    account,
  );
  const recent = await rows<Post>(
    env,
    "SELECT * FROM posts WHERE account_id=? AND status='published' ORDER BY published_at DESC LIMIT 120",
    account,
  );
  const future = await rows<Post>(
    env,
    "SELECT * FROM posts WHERE account_id=? AND scheduled_at>? AND status IN ('approved','processing','draft','publishing','ambiguous') ORDER BY scheduled_at LIMIT 220",
    account,
    nowISO(),
  );
  const posts = [...recent, ...future];
  const cards = await rows<{ payload: string; status: string; at: string }>(
    env,
    "SELECT payload,status,at FROM lab_cards WHERE scope=? ORDER BY at DESC LIMIT 300",
    scope,
  );
  const history: Card[] = cards.map((c) => JSON.parse(c.payload)).reverse();
  const active: Card[] = cards
    .filter((c) => c.status === "proposed" && c.at > nowISO())
    .map((c) => JSON.parse(c.payload))
    .reverse();
  // Exposed assignments are never silently re-randomized. Only unexposed losses
  // (dismissal, expiry, cancellation or edits) can free a predeclared arm.
  const assigned = await rows<{
    payload: string;
    eligible: number;
    status: string;
    published_at: string | null;
  }>(
    env,
    `
  WITH registry AS (SELECT c.payload,c.status,c.at,p.published_at,
    CASE WHEN c.status='proposed' AND c.at>? THEN 1
    WHEN c.status='queued' AND (p.published_at IS NOT NULL OR p.status IN('publishing','ambiguous') OR
      (p.status IN('approved','processing') AND p.scheduled_at=c.at AND p.text=json_extract(c.payload,'$.text') AND p.media_json='[]' AND p.campaign_link IS NULL)) THEN 1 ELSE 0 END eligible
    FROM lab_cards c LEFT JOIN posts p ON p.id=c.post_id AND p.account_id=?
    WHERE c.scope=? AND json_extract(c.payload,'$.experiment') IS NOT NULL) SELECT * FROM registry WHERE eligible=1 UNION ALL SELECT * FROM (SELECT * FROM registry WHERE eligible=0 ORDER BY at DESC LIMIT 300)`,
    nowISO(),
    account,
    scope,
  );
  const assignments: Card[] = assigned
    .filter((r) => r.eligible)
    .map((r) => JSON.parse(r.payload));
  const experimentSamples = await rows<Sample>(
    env,
    `SELECT p.id,p.text,p.topic,p.category,p.hook_type,p.style,p.media_json,p.campaign_link,p.permalink,p.published_at,p.scheduled_at,s.window_hours,s.metrics_json,s.observed_at FROM lab_cards c JOIN posts p ON p.id=c.post_id JOIN snapshots s ON p.id=s.post_id WHERE c.scope=? AND p.account_id=? AND p.status='published' AND s.window_hours=72 AND json_extract(c.payload,'$.experiment') IS NOT NULL ORDER BY s.observed_at LIMIT 100`,
    scope,
    account,
  );
  const experiments = evaluate(assignments, experimentSamples);
  for (const trial of experiments) {
    const members = assigned.filter(
      (r) => JSON.parse(r.payload).experiment === trial.id,
    );
    trial.confidence +=
      " Unexposed withdrawals: " +
      members.filter((r) => !r.eligible).length +
      " in the most recent 300 withdrawals.";
    const settled = members.filter(
      (r) =>
        r.eligible &&
        r.published_at &&
        Date.parse(r.published_at) < Date.now() - 96 * 3600000,
    );
    if (settled.length === 24 && trial.status !== "completed") {
      trial.status = "incomplete";
      trial.decision =
        "Close without a winner. Missing or unmatched mature observations cannot be replaced after exposure.";
    }
  }
  const volume = Math.min(3, (await settings(env)).dailyVolume);
  const signals = [...(await trends(l)), seasonal(nowISO())];
  return {
    samples,
    recent,
    posts,
    history,
    active,
    experiments,
    assignments,
    volume,
    signals,
    stock: inventory(future, volume),
  };
}
export async function dashboard(l: Lab) {
  const { env, account, scope } = l;
  const d = await evidence(l);
  const audience = await rows<{ observed_at: string; metrics_json: string }>(
    env,
    "SELECT observed_at,metrics_json FROM account_snapshots WHERE account_id=? ORDER BY observed_at DESC LIMIT 90",
    account,
  );
  const activity = await rows(
    env,
    "SELECT at,action,reason,evidence,expected,actual FROM lab_activity WHERE scope=? ORDER BY at DESC LIMIT 40",
    scope,
  );
  const outcomes = await rows<{
    at: string;
    action: string;
    reason: string;
    evidence: string;
    expected: string;
    actual: string;
  }>(
    env,
    `
  SELECT s.observed_at at,'Post measured' action, p.topic reason,
  s.window_hours||'h · '||json_extract(c.payload,'$.lane') evidence,'Measure actual views and interaction' expected,
  COALESCE(json_extract(s.metrics_json,'$.views'),'—')||' views · '||COALESCE(json_extract(s.metrics_json,'$.likes'),'—')||' likes · '||COALESCE(json_extract(s.metrics_json,'$.replies'),'—')||' replies' actual
  FROM lab_cards c JOIN posts p ON p.id=c.post_id JOIN snapshots s ON s.post_id=p.id
  WHERE c.scope=? AND p.account_id=? AND p.text=json_extract(c.payload,'$.text') AND p.scheduled_at=c.at ORDER BY s.observed_at DESC LIMIT 20`,
    scope,
    account,
  );
  const strategy = await rows<{ strategy: string }>(
    env,
    "SELECT strategy FROM lab_runs WHERE scope=? ORDER BY day DESC LIMIT 14",
    scope,
  );
  const acquisition = await rows(
    env,
    "SELECT * FROM acquisition WHERE account_id=? ORDER BY reported_at DESC LIMIT 50",
    account,
  );
  const usage = await one<{ n: number }>(
    env,
    "SELECT count(*) n FROM lab_intents WHERE account=? AND day=?",
    account,
    localDay(new Date()),
  );
  const report = await one<{ report: string }>(
    env,
    "SELECT report FROM lab_weekly WHERE scope=? ORDER BY at DESC LIMIT 1",
    scope,
  );
  return {
    generationAI: await aiStatus(l),
    mix: mixFor(d.active),
    weekly: report ? JSON.parse(report.report) : {},
    generation: l.generation,
    version: l.version,
    config: l.config,
    capabilities: capabilities(l),
    inventory: d.stock,
    performance: intelligence(d.samples, d.recent, audience),
    experiments: d.experiments,
    activity: [...outcomes, ...activity]
      .sort((a: any, b: any) => b.at.localeCompare(a.at))
      .slice(0, 40),
    creative: d.active,
    strategy: strategy.map((s) => JSON.parse(s.strategy)),
    community: await inbox(l),
    used: usage!.n,
    trends: d.signals,
    acquisition,
  };
}
export async function cycle(l: Lab, preview = false) {
  const db = l.env.DB,
    at = nowISO(),
    day = localDay(new Date(at)),
    d = await evidence(l),
    model = train(d.samples);
  const priorDay = await one<{ strategy: string }>(
    l.env,
    "SELECT strategy FROM lab_runs WHERE scope=? AND day<? ORDER BY day DESC LIMIT 1",
    l.scope,
    day,
  );
  const last = priorDay
    ? JSON.parse(priorDay.strategy).current
    : "Editorial rotation";
  const top = model.weights
    .filter((x) => x[1] > 0)
    .slice(0, 3)
    .map(([k]) => k.replace("=", " · "))
    .join(", ");
  const repetition = intelligence(d.samples, d.recent, []).fatigue[0];
  const recommended = repetition
    ? repetition + " Try everyday humor and lifestyle situations."
    : top
      ? "Test " + top
      : "Rotate topics while collecting mature samples";
  const made = await plan(
    l,
    d.posts,
    d.active,
    d.history,
    d.volume,
    model,
    d.experiments,
    d.signals,
    7,
    preview ? 14 + d.stock.days : 14,
    d.assignments,
  );
  const applied =
    l.config.level === 3 &&
    l.config.strategy &&
    model.n > 0 &&
    made.some((c) => c.lane === "exploit");
  const strategy = {
    at,
    previous: last,
    current: applied
      ? "Mature model ranking for " +
        made.filter((c) => c.lane === "exploit").length +
        " new candidates"
      : last,
    recommended,
    applied,
    evidence:
      model.n +
      " complete 72h posts. Regularized feature ranking. " +
      [...new Set(d.experiments.map((r) => r.decision))].join(" "),
  };
  const statements = [
    db
      .prepare(
        "UPDATE lab_cards SET status='withdrawn' WHERE scope=? AND status='queued' AND EXISTS(SELECT 1 FROM posts WHERE id=lab_cards.post_id AND published_at IS NULL AND (status IN ('cancelled','missed','failed') OR scheduled_at!=lab_cards.at))",
      )
      .bind(l.scope),
    db
      .prepare(
        "UPDATE lab_cards SET status='expired' WHERE scope=? AND status='proposed' AND at<=?",
      )
      .bind(l.scope, at),
    // Keep the most recent actual application for the day even if later checks
    // find no vacancies. The activity feed retains every individual decision.
    db
      .prepare(
        `INSERT INTO lab_runs VALUES(?,?,?,?,?,?) ON CONFLICT(scope,day) DO UPDATE SET
         at=excluded.at,strategy=CASE WHEN json_extract(lab_runs.strategy,'$.applied')=1
           AND json_extract(excluded.strategy,'$.applied')=0 THEN lab_runs.strategy ELSE excluded.strategy END,
         experiments=excluded.experiments,trends=excluded.trends`,
      )
      .bind(
        l.scope,
        day,
        at,
        JSON.stringify(strategy),
        JSON.stringify(d.experiments),
        JSON.stringify(d.signals),
      ),
    record(
      l,
      applied ? "Applied strategy" : "Review strategy",
      recommended,
      strategy.evidence,
      "Improve the next creative selection",
      made.length +
        " private proposals, " +
        d.stock.shortfall +
        " approved slots missing over the next 14 full days.",
    ),
    ...(await Promise.all(
      made.map(async (c) =>
        db
          .prepare(
            "INSERT INTO lab_cards(id,scope,at,revision,fingerprint,payload) VALUES(?,?,?,?,?,?)",
          )
          .bind(
            c.id,
            l.scope,
            c.at,
            c.revision,
            await contentHash(c.text),
            JSON.stringify(c),
          ),
      ),
    )),
  ];
  if (
    l.config.content &&
    l.config.level >= 2 &&
    made.length < 7 &&
    made.length + d.active.length <
      (preview ? d.stock.target : d.stock.shortfall)
  )
    statements.push(
      record(
        l,
        "Inventory warning",
        "Original material is running low.",
        made.length + d.active.length + " private proposals",
        "Refresh scenes or use the draft exchange.",
      ),
    );
  await commit(l, statements, unpaused);
  return {
    created: made.length,
    more: made.length === 7 && made.length + d.active.length < d.stock.target,
  };
}
async function review(l: Lab, id: string, revision: string, approve: boolean) {
  const { env, scope, config } = l,
    db = env.DB;
  const guard =
    "EXISTS(SELECT 1 FROM lab_cards WHERE scope=? AND id=? AND revision=? AND status='proposed' AND at>?)";
  const args = [
    scope,
    id,
    revision,
    new Date(Date.now() + 300000).toISOString(),
  ];
  const found = await one<{ payload: string }>(
    env,
    "SELECT payload FROM lab_cards WHERE scope=? AND id=? AND revision=? AND status='proposed' AND at>?",
    ...args,
  );
  if (!found) throw new Fault("proposal_expired_or_changed", 409);
  const card: Card = JSON.parse(found.payload),
    { revision: digest, ...rest } = card;
  if (
    digest !== revision ||
    digest !== (await hash(JSON.stringify([scope, rest])))
  )
    throw new Fault("proposal_changed", 409);
  if (!approve) {
    await commit(
      l,
      [
        db
          .prepare("UPDATE lab_cards SET status='rejected' WHERE id=?")
          .bind(id),
        record(
          l,
          "Dismissed proposal",
          card.topic,
          revision,
          "Exclude from future supply",
        ),
      ],
      guard,
      args,
    );
    return { dismissed: true };
  }
  if (
    !config.publishing ||
    config.level < 2 ||
    (card.experiment && !config.experiments) ||
    (card.media && !config.visuals)
  )
    throw new Fault("lab_handoff_disabled", 403);
  const history = await rows<{ text: string }>(
    env,
    "SELECT text FROM posts WHERE account_id=? AND status NOT IN ('failed','cancelled') ORDER BY scheduled_at DESC LIMIT 150",
    l.account,
  );
  const q = quality(
    card.text,
    history.map((p) => p.text),
    card.category,
  );
  const links = card.text.match(/https?:\/\/[^\s]+/gi) || [],
    link = links[0] ?? null;
  if (
    !q.pass ||
    links.length > 1 ||
    (link && (card.experiment || link !== campaignLink(env.APPLE_CAMPAIGN_URL)))
  )
    throw new Fault("quality_or_link_conflict", 409);
  const statements: D1PreparedStatement[] = [];
  const media = card.media ? { ...card.media, approved: true } : null;
  if (media) {
    if (
      !validateMedia(media) ||
      JSON.stringify(card.media) !== JSON.stringify(assets[card.slug])
    )
      throw new Fault("asset_changed", 409);
    const resource = await env.ASSETS.fetch(
      new Request(new URL("/media/" + media.key, env.PUBLIC_ORIGIN)),
    );
    if (!resource.ok) throw new Fault("asset_unavailable", 409);
    const bytes = await resource.arrayBuffer();
    const sha = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    if (sha !== media.sha256 || bytes.byteLength !== media.bytes)
      throw new Fault("asset_changed", 409);
    statements.push(
      db
        .prepare("INSERT OR IGNORE INTO media VALUES(?,?,?,?,?,?,?,1)")
        .bind(
          media.key,
          media.sha256,
          media.mime,
          media.bytes,
          media.width,
          media.height,
          media.alt,
        ),
    );
  }
  const p = {
    text: card.text,
    scheduled_at: card.at,
    media_json: JSON.stringify(media ? [media] : []),
    campaign_link: link,
    account_id: l.account,
  };
  const approval = await revisionHash(p),
    day = localDay(new Date(card.at));
  const source = JSON.stringify({
    kind: "lab",
    revision,
    experiment: card.experiment,
    pair: card.pair,
    variant: card.variant,
    origin: card.origin,
  });
  statements.push(
    db
      .prepare(
        `INSERT INTO posts(id,text,original_text,category,topic,hook,hook_type,style,audience,scheduled_at,media_json,content_hash,approved_hash,quality_json,status,account_id,model,source_json,strategy_version,campaign_link)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'approved',?,'editorial-ridge-v1',?,'lab-v1',?)`,
      )
      .bind(
        id,
        card.text,
        card.text,
        card.category,
        card.topic,
        card.text.split("\n")[0],
        card.hook,
        card.style,
        "US",
        card.at,
        p.media_json,
        await contentHash(card.text),
        approval,
        JSON.stringify({
          ...q,
          approval: { kind: "human", reference: "lab:" + revision },
        }),
        l.account,
        source,
        link,
      ),
    db
      .prepare("UPDATE lab_cards SET status='queued',post_id=id WHERE id=?")
      .bind(id),
    record(
      l,
      "Owner approved proposal",
      card.topic,
      revision,
      "Measure at 24 and 72 hours",
      "Queued for " + card.at,
    ),
  );
  await commit(
    l,
    statements,
    guard +
      " AND " +
      unpaused +
      ` AND (SELECT count(*) FROM posts WHERE account_id=? AND scheduled_at>=? AND scheduled_at<? AND status NOT IN ('failed','cancelled','missed'))<min(3,json_extract((SELECT value FROM settings WHERE id=1),'$.dailyVolume')) AND NOT EXISTS(SELECT 1 FROM posts WHERE account_id=? AND status NOT IN ('failed','cancelled','missed') AND abs(unixepoch(scheduled_at)-unixepoch(?))<2700) AND (? IS NULL OR (json_extract((SELECT value FROM settings WHERE id=1),'$.linkTarget')>=1 AND NOT EXISTS(SELECT 1 FROM posts WHERE account_id=? AND scheduled_at>=? AND scheduled_at<? AND campaign_link IS NOT NULL AND status NOT IN ('failed','cancelled','missed')))) AND NOT EXISTS(SELECT 1 FROM media WHERE key=? AND (sha256<>? OR approved<>1))`,
    [
      ...args,
      l.account,
      localToUTC(day, 0, 0),
      localToUTC(nextDay(day), 0, 0),
      l.account,
      card.at,
      link,
      l.account,
      localToUTC(day, 0, 0),
      localToUTC(nextDay(day), 0, 0),
      media?.key ?? null,
      media?.sha256 ?? null,
    ],
  );
  return { queued: true, id };
}
export async function labApi(env: Env, action: string, b?: any) {
  const l = await context(env);
  if (action === "" && !b) return dashboard(l);
  if (!b || b.generation !== l.generation || b.version !== l.version)
    throw new Fault("lab_context_changed", 409);
  if (action === "/settings") {
    const config = validateConfig(b.config);
    const caps = capabilities(l);
    if (
      (config.own === "auto" && !caps.own) ||
      (config.external === "auto" && !caps.external)
    )
      throw new Fault("owner_authority_and_verified_grants_required", 403);
    await commit(l, [
      env.DB.prepare(
        "INSERT INTO lab_config VALUES(?,?,?) ON CONFLICT(scope) DO UPDATE SET version=excluded.version,config=excluded.config",
      ).bind(l.scope, l.version + 1, JSON.stringify(config)),
      record(
        l,
        "Owner changed controls",
        "Version " + (l.version + 1),
        JSON.stringify(config),
        "Apply on next eligible action",
        "Saved",
      ),
    ]);
    return { version: l.version + 1 };
  }
  if (action === "/run") return cycle(l, b.preview === true);
  if (["/research", "/generate", "/weekly"].includes(action)) {
    if ((await settings(env)).pause) throw new Fault("lab_paused", 409);
    if (action === "/research") {
      await verifyReads(l);
      await discover(l);
      return { checked: true, capabilities: capabilities(l) };
    }
    const d = await evidence(l);
    if (action === "/weekly") return weeklyReport(l, d);
    return generatePrivate(l, d.samples, d.signals[0]?.topic);
  }
  if (action === "/discover") {
    if (
      l.config.level < 2 ||
      !l.config.discovery ||
      !(await stage(l, "external", { text: b.text, permalink: b.url }, true))
    )
      throw new Fault("unsafe_duplicate_or_irrelevant_context", 409);
    await commit(l, [
      record(
        l,
        "Owner supplied conversation",
        "Reviewed public URL",
        "Manual context only",
        "Review suggestion in Threads",
      ),
    ]);
    return { added: true };
  }
  if (typeof b.id !== "string" || typeof b.revision !== "string")
    throw new Fault("exact_revision_required");
  if (action === "/approve" || action === "/reject")
    return review(l, b.id, b.revision, action === "/approve");
  if (action === "/reply" || action === "/dismiss")
    return answer(
      l,
      b.id,
      b.revision,
      action === "/dismiss" ? "dismiss" : b.send === true ? "send" : "manual",
    );
  throw new Fault("unknown_lab_operation", 404);
}
// Called only *after* an idle publisher tick. Never catch a publication error here.
export async function labScheduled(env: Env, at: Date) {
  if (env.WORKERS_PAID !== "true" || ![0, 15].includes(at.getUTCMinutes()))
    return;
  const hour = at.getUTCHours();
  if (hour === 7 && at.getUTCMinutes() === 0) {
    await run(env, "DELETE FROM lab_inbox WHERE expires<=?", nowISO());
    await run(
      env,
      "DELETE FROM lab_intents WHERE at<?",
      new Date(Date.now() - 8 * 86400000).toISOString(),
    );
  }
  const l = await context(env);
  if ((await settings(env)).pause) return;
  try {
    if (at.getUTCMinutes() === 15) {
      if (l.config.content && l.config.level === 3 && l.env.LAB_AI) {
        const d = await evidence(l);
        await generatePrivate(l, d.samples, d.signals[0]?.topic);
      }
    } else if (hour === 15 || hour === 16) {
      const latest = await one<{ at: string }>(
        env,
        "SELECT at FROM lab_weekly WHERE scope=? ORDER BY at DESC LIMIT 1",
        l.scope,
      );
      if (!latest || Date.parse(latest.at) < Date.now() - 7 * 86400000)
        await weeklyReport(l, await evidence(l));
    } else if (hour >= 8 && hour <= 14) {
      if (
        !(await one(
          env,
          "SELECT 1 FROM lab_runs WHERE scope=? AND day=? AND (?=0 OR (SELECT COUNT(*) FROM lab_cards WHERE scope=? AND status='proposed' AND at>?)>=?)",
          l.scope,
          localDay(at),
          Number(l.config.level >= 2 && l.config.content),
          l.scope,
          nowISO(),
          14 * Math.min(3, (await settings(env)).dailyVolume),
        ))
      )
        await cycle(l);
    } else if (hour === 7 || hour === 19) {
      if (l.config.discovery && l.config.level >= 2) await verifyReads(l);
      await discover(l);
    } else if (
      l.config.level >= 2 &&
      (l.config.own !== "off" || l.config.external !== "off")
    )
      await followUp(l);
  } catch (e) {
    await commit(l, [
      record(
        l,
        "Lab task stopped",
        "Publisher unaffected",
        e instanceof Fault ? e.code : "lab_failure",
        "Inspect before retry",
      ),
    ]);
  }
}
