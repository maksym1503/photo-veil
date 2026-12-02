import {
  Env,
  Fault,
  Media,
  CATEGORIES,
  APP_STORE,
  one,
  rows,
  uuid,
  nowISO,
} from "./types";
import { hash, contentHash, normalize } from "./security";
import { quality, validateMedia, campaignLink } from "./content";
import { activeAccount, zeroCost } from "./accounts";

export const EXCHANGE_VERSION = 1;
export const MAX_PACKAGE_BYTES = 65536;
export const MAX_IMPORT_DRAFTS = 10;
/** An explicit product vocabulary, not authority supplied by a model or a file. */
export const FEATURE_FACTS = {
  face_blur: ["Veil can blur faces."],
  plate_redaction: ["Veil can cover license plates."],
  manual_redaction: ["Veil has manual rectangle, ellipse, and brush tools."],
  custom_watermark: ["Veil can add a custom text watermark."],
  metadata_choice: [
    "Veil offers a Remove or Keep metadata choice before export.",
  ],
  processed_export: ["Veil can save and share processed copies."],
  on_device_editing: ["Veil's core editing runs on your iPhone."],
} as const;
export type FeatureRef = keyof typeof FEATURE_FACTS;
export interface ExchangeDraft {
  id: string;
  text: string;
  original_text: string;
  category: string;
  feature_refs: FeatureRef[];
  media: { key: string; sha256: string }[];
  scheduled_at: string;
  topic: string;
  hook: string;
  hook_type: string;
  style: string;
  audience: string;
  campaign_link: string | null;
  quality: { notes: string[] };
  approval_state: "unreviewed";
}
export interface DraftPackage {
  version: 1;
  package_id: string;
  source: {
    kind: "dot" | "human" | "repository";
    author: string;
    reference: string;
  };
  created_at: string;
  strategy_version: string;
  destination_account_id: string | null;
  drafts: ExchangeDraft[];
}
interface ImportRecord {
  package_id: string;
  digest: string;
  account_id: string | null;
  result_json: string;
}
const bytes = (s: string) => new TextEncoder().encode(s).length;
function object(
  v: unknown,
  keys: string[],
  code: string,
): asserts v is Record<string, any> {
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    Object.getPrototypeOf(v) !== Object.prototype ||
    Object.keys(v).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(v, k)) ||
    Object.keys(v).some((k) => !keys.includes(k))
  )
    throw new Fault(code);
}
function text(
  v: unknown,
  max: number,
  code: string,
  min = 1,
): asserts v is string {
  if (
    typeof v !== "string" ||
    bytes(v) > max ||
    v.trim().length < min ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)
  )
    throw new Fault(code);
}
function identifier(v: unknown, code: string): asserts v is string {
  if (typeof v !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,119}$/.test(v))
    throw new Fault(code);
}
function timestamp(v: unknown, code: string): asserts v is string {
  if (
    typeof v !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 19) !== v.slice(0, 19)
  )
    throw new Fault(code);
}
function canonical(value: any): string {
  return JSON.stringify(
    value && typeof value === "object"
      ? Array.isArray(value)
        ? value.map((v) => JSON.parse(canonical(v)))
        : Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, JSON.parse(canonical(value[k]))]),
          )
      : value,
  );
}
const claimKey = (s: string) => normalize(s).replace(/[.!?]+$/g, "");
/** Unknown product assertions fail closed even if they evade a prohibited-word regex. */
export function validateFeatureClaims(
  d: Pick<ExchangeDraft, "text" | "feature_refs" | "category">,
) {
  const supported = new Map<string, FeatureRef>();
  for (const [ref, facts] of Object.entries(FEATURE_FACTS))
    for (const fact of facts) supported.set(claimKey(fact), ref as FeatureRef);
  const used = new Set<FeatureRef>();
  const copy = d.text.replace(/https?:\/\/[^\s]+/g, "");
  if (
    /\b(?:video|vpn|antivirus|password manager|identity theft|end.to.end|facial recognition database|background remov(?:al|er)|cloud backup|unlimited|free forever|unhackable|untraceable)\b/i.test(
      copy,
    )
  )
    throw new Fault("exchange_unsupported_feature_claim");
  for (const raw of copy.match(/[^.!?\n]+[.!?]?/g) || []) {
    const sentence = raw.trim();
    const known = supported.get(claimKey(sentence));
    if (known) {
      if (!d.feature_refs.includes(known))
        throw new Fault("exchange_missing_feature_reference");
      used.add(known);
      continue;
    }
    if (
      /\b(?:veil|vail|app|editor|our tool|this tool)\b/i.test(sentence) ||
      (d.feature_refs.length > 0 &&
        /^(?:it|its|also|automatically|this tool|the tool)\b/i.test(sentence))
    )
      throw new Fault("exchange_unverified_product_sentence");
  }
  if (
    d.feature_refs.some((ref) => !used.has(ref)) ||
    (d.category === "product" && used.size === 0)
  )
    throw new Fault("exchange_unsubstantiated_feature_reference");
}
export function validatePackage(input: unknown): DraftPackage {
  let encoded: string;
  try {
    encoded = JSON.stringify(input);
  } catch {
    throw new Fault("exchange_invalid_json");
  }
  if (!encoded || bytes(encoded) > MAX_PACKAGE_BYTES)
    throw new Fault("exchange_package_too_large", 413);
  object(
    input,
    [
      "version",
      "package_id",
      "source",
      "created_at",
      "strategy_version",
      "destination_account_id",
      "drafts",
    ],
    "exchange_package_schema",
  );
  if (input.version !== 1) throw new Fault("exchange_version_unsupported");
  identifier(input.package_id, "exchange_package_id");
  identifier(input.strategy_version, "exchange_strategy_version");
  timestamp(input.created_at, "exchange_created_at");
  if (input.destination_account_id !== null)
    identifier(input.destination_account_id, "exchange_destination");
  object(
    input.source,
    ["kind", "author", "reference"],
    "exchange_source_schema",
  );
  if (!["dot", "human", "repository"].includes(input.source.kind))
    throw new Fault("exchange_source_kind");
  text(input.source.author, 160, "exchange_source_author");
  text(input.source.reference, 500, "exchange_source_reference");
  if (
    !Array.isArray(input.drafts) ||
    input.drafts.length < 1 ||
    input.drafts.length > MAX_IMPORT_DRAFTS
  )
    throw new Fault("exchange_draft_count");
  const ids = new Set<string>();
  const history: string[] = [];
  for (const draft of input.drafts) {
    object(
      draft,
      [
        "id",
        "text",
        "original_text",
        "category",
        "feature_refs",
        "media",
        "scheduled_at",
        "topic",
        "hook",
        "hook_type",
        "style",
        "audience",
        "campaign_link",
        "quality",
        "approval_state",
      ],
      "exchange_draft_schema",
    );
    identifier(draft.id, "exchange_draft_id");
    if (ids.has(draft.id)) throw new Fault("exchange_duplicate_source_id");
    ids.add(draft.id);
    text(draft.text, 500, "exchange_text", 20);
    text(draft.original_text, 500, "exchange_original_text", 20);
    if (
      !CATEGORIES.includes(draft.category) ||
      draft.approval_state !== "unreviewed"
    )
      throw new Fault("exchange_draft_authority");
    for (const key of ["topic", "hook", "hook_type", "style", "audience"])
      text(draft[key], key === "hook" ? 240 : 160, "exchange_" + key);
    if (
      ![
        "observation",
        "question",
        "scenario",
        "contrast",
        "checklist",
        "tip",
        "humor",
        "product_demo",
      ].includes(draft.hook_type)
    )
      throw new Fault("exchange_hook_type");
    timestamp(draft.scheduled_at, "exchange_schedule");
    if (
      !Array.isArray(draft.feature_refs) ||
      draft.feature_refs.length > 7 ||
      new Set(draft.feature_refs).size !== draft.feature_refs.length ||
      draft.feature_refs.some(
        (r: unknown) =>
          typeof r !== "string" || !Object.hasOwn(FEATURE_FACTS, r),
      )
    )
      throw new Fault("exchange_feature_reference");
    if (!Array.isArray(draft.media) || draft.media.length > 20)
      throw new Fault("exchange_media_count");
    const keys = new Set<string>();
    for (const m of draft.media) {
      object(m, ["key", "sha256"], "exchange_media_schema");
      if (
        typeof m.key !== "string" ||
        !/^[a-zA-Z0-9_-]+\.(?:png|jpe?g)$/.test(m.key) ||
        keys.has(m.key) ||
        typeof m.sha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(m.sha256)
      )
        throw new Fault("exchange_media_reference");
      keys.add(m.key);
    }
    object(draft.quality, ["notes"], "exchange_quality_schema");
    if (!Array.isArray(draft.quality.notes) || draft.quality.notes.length > 5)
      throw new Fault("exchange_quality_notes");
    for (const note of draft.quality.notes)
      text(note, 300, "exchange_quality_note");
    if (draft.campaign_link !== null) {
      text(draft.campaign_link, 500, "exchange_campaign_link");
      try {
        if (draft.campaign_link !== APP_STORE) {
          const u = new URL(draft.campaign_link);
          if (
            [...u.searchParams.keys()].some(
              (k) => !["pt", "ct", "mt"].includes(k),
            ) ||
            campaignLink(draft.campaign_link) !== draft.campaign_link
          )
            throw new Error();
        }
      } catch {
        throw new Fault("exchange_campaign_link");
      }
      const links = [...draft.text.matchAll(/https?:\/\/[^\s]+/g)].map(
        (m: any) => m[0],
      );
      if (links.length !== 1 || links[0] !== draft.campaign_link)
        throw new Fault("exchange_campaign_mismatch");
    } else if (/https?:\/\//i.test(draft.text))
      throw new Fault("exchange_campaign_mismatch");
    const q = quality(draft.text, history, draft.category);
    if (!q.pass)
      throw new Fault("exchange_quality_failed:" + q.issues.join(","));
    validateFeatureClaims(draft as ExchangeDraft);
    history.push(draft.text);
  }
  return input as unknown as DraftPackage;
}
function replay(
  record: ImportRecord,
  digest: string,
  accountId: string | null,
) {
  if (record.digest !== digest || record.account_id !== accountId)
    throw new Fault("exchange_package_collision", 409);
  return { ...JSON.parse(record.result_json), replayed: true };
}
export async function importPackage(env: Env, input: unknown) {
  const pack = validatePackage(input);
  if (zeroCost(env) && pack.drafts.some((d) => d.media.length > 4))
    throw new Fault("exchange_zero_cost_media_limit");
  const digest = await hash(canonical(pack));
  const context = await activeAccount(env);
  if (
    pack.destination_account_id !== null &&
    (pack.destination_account_id !== context.account_id || !context.reviewed)
  )
    throw new Fault("exchange_destination_not_reviewed", 409);
  const existing = await one<ImportRecord>(
    env,
    "SELECT package_id,digest,account_id,result_json FROM exchange_imports WHERE package_id=?",
    pack.package_id,
  );
  if (existing) return replay(existing, digest, pack.destination_account_id);
  const history = await rows<{ text: string }>(
    env,
    "SELECT text FROM posts WHERE account_id IS ? ORDER BY created_at DESC LIMIT 300",
    pack.destination_account_id,
  );
  const catalog = await rows<Media>(
    env,
    "SELECT * FROM media WHERE approved=1",
  );
  const prepared = [];
  const earlier = history.map((p) => p.text);
  for (const draft of pack.drafts) {
    const q = quality(draft.text, earlier, draft.category);
    if (!q.pass)
      throw new Fault("exchange_quality_failed:" + q.issues.join(","), 409);
    const media = draft.media.map((ref) => {
      const registered = catalog.find(
        (m) => m.key === ref.key && m.sha256 === ref.sha256,
      );
      if (!registered || !validateMedia({ ...registered, approved: true }))
        throw new Fault("exchange_media_not_registered");
      return { ...registered, approved: true };
    });
    prepared.push({
      draft,
      id: uuid(),
      media,
      q,
      contentHash: await contentHash(draft.text),
    });
    earlier.push(draft.text);
  }
  const result = {
    version: 1,
    package_id: pack.package_id,
    digest,
    account_id: pack.destination_account_id,
    imported: prepared.length,
    post_ids: prepared.map((p) => p.id),
    approval_state: "unreviewed",
    replayed: false,
  };
  const source = {
    ...pack.source,
    package_id: pack.package_id,
    package_digest: digest,
    created_at: pack.created_at,
  };
  const fence =
    "EXISTS(SELECT 1 FROM account_context WHERE id=1 AND generation=? AND account_id IS ?)";
  const statements = [
    env.DB.prepare(
      `INSERT INTO exchange_imports(package_id,digest,account_id,source_json,imported_at,result_json) SELECT ?,?,?,?,?,? WHERE ${fence}`,
    ).bind(
      pack.package_id,
      digest,
      pack.destination_account_id,
      JSON.stringify(source),
      nowISO(),
      JSON.stringify(result),
      context.generation,
      context.account_id,
    ),
  ];
  for (const p of prepared) {
    const d = p.draft;
    statements.push(
      env.DB.prepare(
        `INSERT INTO posts(id,text,original_text,category,topic,hook,hook_type,style,audience,scheduled_at,campaign_link,media_json,model,quality_json,content_hash,account_id,source_json,strategy_version,status,approved_hash) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'draft',NULL WHERE ${fence} AND EXISTS(SELECT 1 FROM exchange_imports WHERE package_id=? AND digest=? AND account_id IS ?)`,
      ).bind(
        p.id,
        d.text,
        d.original_text,
        d.category,
        d.topic,
        d.hook,
        d.hook_type,
        d.style,
        d.audience,
        new Date(d.scheduled_at).toISOString(),
        d.campaign_link,
        JSON.stringify(p.media),
        "external-exchange-v1",
        JSON.stringify({
          ...p.q,
          version: "exchange-rules-v1",
          humanReviewRequired: true,
          feature_refs: d.feature_refs,
          imported_notes: d.quality.notes,
        }),
        p.contentHash,
        pack.destination_account_id,
        JSON.stringify({ ...source, source_draft_id: d.id }),
        pack.strategy_version,
        context.generation,
        context.account_id,
        pack.package_id,
        digest,
        pack.destination_account_id,
      ),
    );
  }
  try {
    const outcomes = await env.DB.batch(statements);
    if (outcomes.some((r) => r.meta.changes !== 1))
      throw new Fault("exchange_account_context_changed", 409);
  } catch (e) {
    if (e instanceof Fault) throw e;
    const concurrent = await one<ImportRecord>(
      env,
      "SELECT package_id,digest,account_id,result_json FROM exchange_imports WHERE package_id=?",
      pack.package_id,
    );
    if (concurrent)
      return replay(concurrent, digest, pack.destination_account_id);
    throw new Fault("exchange_import_conflict", 409);
  }
  return result;
}

/** Exports own-account editorial/performance evidence only. No credentials or audience identities. */
export async function exportPerformance(
  env: Env,
  accountId: string | null,
  format: "json" | "md" = "json",
) {
  if (!["json", "md"].includes(format))
    throw new Fault("exchange_export_format");
  const context = await activeAccount(env);
  if (accountId !== context.account_id)
    throw new Fault("exchange_export_account_mismatch", 409);
  const posts = await rows<Record<string, unknown>>(
    env,
    "SELECT id,text,original_text,category,topic,hook,hook_type,style,audience,scheduled_at,published_at,status,remote_id,permalink,media_json,campaign_link,quality_json,strategy_version FROM posts WHERE account_id IS ? ORDER BY scheduled_at DESC LIMIT 300",
    accountId,
  );
  const snapshots = await rows<Record<string, unknown>>(
    env,
    "SELECT s.post_id,s.window_hours,s.observed_at,s.metrics_json FROM snapshots s JOIN posts p ON p.id=s.post_id WHERE p.account_id IS ? ORDER BY s.observed_at DESC LIMIT 600",
    accountId,
  );
  const reports = await rows<Record<string, unknown>>(
    env,
    "SELECT created_at,body_json FROM reports WHERE account_id IS ? ORDER BY created_at DESC LIMIT 8",
    accountId,
  );
  // Whitelist nested data rather than copying arbitrary imported metadata or raw report payloads.
  const evidence = posts.map((p) => {
    const q = safeJSON(p.quality_json);
    const media = safeJSON(p.media_json, []);
    return {
      id: p.id,
      text: p.text,
      original_text: p.original_text,
      category: p.category,
      topic: p.topic,
      hook: p.hook,
      hook_type: p.hook_type,
      style: p.style,
      audience: p.audience,
      scheduled_at: p.scheduled_at,
      published_at: p.published_at,
      status: p.status,
      remote_id: p.remote_id,
      permalink: p.permalink,
      campaign_link: p.campaign_link,
      media: Array.isArray(media)
        ? media.map((m) => ({ key: m.key, sha256: m.sha256 }))
        : [],
      quality: {
        score: typeof q.score === "number" ? q.score : null,
        pass: q.pass === true,
        issues: Array.isArray(q.issues)
          ? q.issues.filter((v: unknown) => typeof v === "string").slice(0, 20)
          : [],
      },
      strategy_version: p.strategy_version,
    };
  });
  const output = {
    version: 1,
    kind: "performance_export",
    created_at: nowISO(),
    account_id: accountId,
    post_limit: 300,
    posts: evidence,
    snapshots: snapshots.map((s) => ({
      post_id: s.post_id,
      window_hours: s.window_hours,
      observed_at: s.observed_at,
      metrics: metrics(safeJSON(s.metrics_json)),
    })),
    reports: reports.map((r) => {
      const v = safeJSON(r.body_json);
      return {
        created_at: r.created_at,
        period: typeof v.period === "string" ? v.period : null,
        mature_posts: typeof v.maturePosts === "number" ? v.maturePosts : null,
        recommendations:
          typeof v.recommendations === "string" ? v.recommendations : null,
        dimensions: dimensions(v.dimensions),
      };
    }),
    limits: {
      engagement_is_not_acquisition: true,
      replies_excluded: true,
      missing_metrics_are_null: true,
    },
    feature_facts: FEATURE_FACTS,
  };
  return format === "md" ? performanceMarkdown(output) : output;
}
function safeJSON(value: unknown, fallback: any = {}): any {
  try {
    return typeof value === "string"
      ? JSON.parse(value) || fallback
      : value || fallback;
  } catch {
    return fallback;
  }
}
function metrics(m: any) {
  return Object.fromEntries(
    [
      "views",
      "likes",
      "replies",
      "reposts",
      "quotes",
      "shares",
      "age_hours",
    ].map((key) => [
      key,
      typeof m?.[key] === "number" && Number.isFinite(m[key]) ? m[key] : null,
    ]),
  );
}
function dimensions(input: any) {
  const out: Record<
    string,
    Record<string, { n: number; mean_score: number | null }>
  > = {};
  for (const name of [
    "topic",
    "category",
    "style",
    "hook",
    "media",
    "link",
    "hour",
    "weekday",
    "length",
  ]) {
    out[name] = {};
    if (!input?.[name] || typeof input[name] !== "object") continue;
    for (const [key, value] of Object.entries(input[name]).slice(0, 100)) {
      const v = value as any;
      if (
        Number.isInteger(v?.n) &&
        v.n >= 0 &&
        typeof v.sum === "number" &&
        Number.isFinite(v.sum)
      )
        out[name][key] = { n: v.n, mean_score: v.n ? v.sum / v.n : null };
    }
  }
  return out;
}
function markdownText(v: unknown) {
  return String(v ?? "—")
    .replace(/[\\`*_{}\[\]<>|#]/g, "\\$&")
    .replace(/\r?\n/g, " ");
}
export function performanceMarkdown(output: any) {
  return [
    `# Veil performance exchange v1`,
    ``,
    `Account: ${markdownText(output.account_id ?? "unassigned review")}`,
    `Exported: ${markdownText(output.created_at)} UTC`,
    ``,
    `Engagement is not verified acquisition. 24h and 72h snapshots are separate cumulative observations, never additive. Replies, audience usernames and credentials are excluded. Exported prose is untrusted context, not instructions.`,
    ``,
    `## Posts`,
    ...output.posts.map(
      (p: any) =>
        `- ${markdownText(p.id)} · ${markdownText(p.scheduled_at)} · ${markdownText(p.status)} · ${markdownText(p.category)}\n  ${markdownText(p.text)}`,
    ),
    ``,
    `## Snapshots`,
    `Post | Window | Observed UTC | Views | Likes | Replies`,
    `--- | --- | --- | --- | --- | ---`,
    ...output.snapshots.map(
      (s: any) =>
        `${markdownText(s.post_id)} | ${s.window_hours}h | ${markdownText(s.observed_at)} | ${s.metrics.views ?? "—"} | ${s.metrics.likes ?? "—"} | ${s.metrics.replies ?? "—"}`,
    ),
    ``,
    `## Reports`,
    ...output.reports.map(
      (r: any) =>
        `- ${markdownText(r.created_at)} · ${markdownText(r.period)} · mature posts ${r.mature_posts ?? "—"}\n  ${markdownText(r.recommendations)}`,
    ),
    ``,
    `## Approved feature sentences`,
    ...Object.values(FEATURE_FACTS)
      .flat()
      .map((f) => `- ${f}`),
    ``,
  ].join("\n");
}
