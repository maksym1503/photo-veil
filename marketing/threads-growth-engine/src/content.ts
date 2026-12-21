import { APP_STORE, CATEGORIES, Media, Post } from "./types";
import { normalize } from "./security";
import { EDITORIAL_TEXT_CORPUS } from "./editorial-corpus";
export const FACTS = `Vail iPhone photo editor: face blur, license plate redaction, manual rectangle/ellipse/brush, custom text watermarks, optional Remove metadata, Save and Share processed copies. Detection can miss details; review the image. Originals unchanged. No promise of perfect anonymity, no video editing, no background monitoring, no universal removal of online photos, no free-unlimited claim. Core editing works on device. Never invent UI, testimonials, personal experience, trial length or pricing.`;
export interface Quality {
  score: number;
  pass: boolean;
  issues: string[];
  checks: Record<string, boolean>;
}
interface TextSignature {
  normalized: string;
  opening: string;
  words: ReadonlySet<string>;
}
const SIGNATURE_CACHE_LIMIT = 256;
const SIGNATURE_CACHE_MAX_LENGTH = 2048;
// Exact input keys preserve punctuation/case distinctions. Cache derived text only, never verdicts.
const signatures = new Map<string, TextSignature>();
function signature(text: string): TextSignature {
  const cacheable = text.length <= SIGNATURE_CACHE_MAX_LENGTH;
  if (cacheable) {
    const cached = signatures.get(text);
    if (cached) {
      signatures.delete(text);
      signatures.set(text, cached);
      return cached;
    }
  }
  const normalized = normalize(text);
  const result: TextSignature = {
    normalized,
    opening: normalized.split(/\s+/).slice(0, 4).join(" "),
    words: new Set(
      normalized
        .replace(/[^a-z0-9 ]/g, "")
        .split(" ")
        .filter((x) => x.length > 2),
    ),
  };
  if (cacheable) {
    signatures.set(text, result);
    if (signatures.size > SIGNATURE_CACHE_LIMIT) {
      const oldest = signatures.keys().next().value;
      if (oldest !== undefined) signatures.delete(oldest);
    }
  }
  return result;
}
/** Derive bounded text signatures only; warming never evaluates or records approval/quality. */
export function warmTextSignatures(texts: readonly string[]): void {
  for (
    let index = 0, limit = Math.min(texts.length, SIGNATURE_CACHE_LIMIT);
    index < limit;
    index++
  ) {
    const text = texts[index];
    if (typeof text === "string" && text.length <= SIGNATURE_CACHE_MAX_LENGTH)
      signature(text);
  }
}
warmTextSignatures(EDITORIAL_TEXT_CORPUS);

function signatureSimilarity(x: TextSignature, y: TextSignature): number {
  let intersection = 0;
  const smaller = x.words.size <= y.words.size ? x.words : y.words;
  const larger = x.words.size <= y.words.size ? y.words : x.words;
  for (const word of smaller) if (larger.has(word)) intersection++;
  return intersection / Math.max(1, x.words.size + y.words.size - intersection);
}
export function similarity(a: string, b: string) {
  return signatureSimilarity(signature(a), signature(b));
}
export function opening(text: string) {
  return signature(text).opening;
}
export function quality(
  text: string,
  history: string[] = [],
  category = "everyday",
): Quality {
  // No history means none of the three signature-dependent predicates can run.
  const current = history.length ? signature(text) : null;
  let duplicate = false,
    similar = false,
    repeatedOpening = false;
  // Share each history signature across the three predicates. Retain all independent
  // results; only stop once every original some() predicate has found its match.
  for (let index = 0, length = history.length; index < length; index++) {
    if (!(index in history)) continue; // Array.some() skips sparse slots.
    const previous = signature(history[index]);
    duplicate ||= previous.normalized === current!.normalized;
    similar ||= signatureSimilarity(previous, current!) > 0.72;
    repeatedOpening ||= previous.opening === current!.opening;
    if (duplicate && similar && repeatedOpening) break;
  }
  const issues: string[] = [];
  const check = (name: string, pass: boolean) => {
    if (!pass) issues.push(name);
    return pass;
  };
  const checks = {
    length: check(
      "length",
      new TextEncoder().encode(text).length <= 500 && text.trim().length >= 20,
    ),
    category: check(
      "category",
      CATEGORIES.includes(category as (typeof CATEGORIES)[number]),
    ),
    duplicate: check("duplicate", !duplicate),
    similarity: check("similarity", !similar),
    opening: check("repeated_opening", !repeatedOpening),
    brand: check(
      "banned_phrase",
      !/delve|game.changer|in today.s digital|unlock the power|peace of mind|you won.t believe|comment yes|like and share|tag three|100% (safe|secure)|military.grade/i.test(
        text,
      ),
    ),
    facts: check(
      "unsupported_claim",
      !/end.to.end encrypt|guarantee|unlimited free|video edit|removes? (every|all) (trace|metadata)|prevent(s)? identity theft|we never collect|AI.proof|our users (say|love)|five.star/i.test(
        text,
      ),
    ),
    format: check(
      "robotic_format",
      !/^\s*(\*\*|#|1\.)/m.test(text) && !/(🔥|🚀|💯)/u.test(text),
    ),
    links: check(
      "unapproved_link",
      [...text.matchAll(/https?:\/\/[^\s]+/g)].every((m) => {
        try {
          const u = new URL(m[0]);
          return (
            u.protocol === "https:" &&
            u.hostname === "apps.apple.com" &&
            u.pathname.endsWith("/id6822230720")
          );
        } catch {
          return false;
        }
      }),
    ),
  };
  return {
    score: Math.max(0, 100 - issues.length * 20),
    pass: issues.length === 0,
    issues,
    checks,
  };
}
export function validateMedia(m: Media) {
  return (
    !!m.approved &&
    ((m.mime === "image/png" && m.key.endsWith(".png")) ||
      (m.mime === "image/jpeg" && /\.jpe?g$/.test(m.key)) ||
      (m.mime === "video/mp4" && m.key.endsWith(".mp4"))) &&
    /^[a-zA-Z0-9_./-]+\.(png|jpe?g|mp4)$/.test(m.key) &&
    !m.key.includes("..") &&
    /^[a-f0-9]{64}$/.test(m.sha256) &&
    m.alt.length >= 8 &&
    m.alt.length <= 1000 &&
    (["image/png", "image/jpeg"].includes(m.mime) ||
      (m.mime === "video/mp4" && m.key.endsWith(".mp4") && m.width <= 1920)) &&
    m.bytes > 0 &&
    m.bytes <= 8 * 1024 * 1024 &&
    m.width >= 320 &&
    m.width <= 14400 &&
    m.height >= 320 &&
    m.height <= 14400 &&
    m.width / m.height >= 0.1 &&
    m.width / m.height <= 10
  );
}
export function campaignLink(configured?: string) {
  if (!configured) return APP_STORE;
  const u = new URL(configured);
  if (
    u.protocol !== "https:" ||
    u.hostname !== "apps.apple.com" ||
    !u.pathname.endsWith("/id6822230720") ||
    !/^\d+$/.test(u.searchParams.get("pt") || "") ||
    !u.searchParams.get("ct") ||
    u.searchParams.get("mt") !== "8"
  )
    throw new Error("invalid_apple_campaign");
  return u.toString();
}
export function classifyReply(s: string) {
  if (/buy followers|crypto profit|https?:\/\//i.test(s))
    return "spam_or_abuse";
  if (/crash|not working|charged|refund|can.t (save|share|open)/i.test(s))
    return "technical_support";
  if (/wish|please add|feature|would be nice/i.test(s))
    return "feature_request";
  if (/but |disappoint|difficult|confus|expensive/i.test(s))
    return "constructive_criticism";
  if (s.includes("?")) return "genuine_question";
  return "positive_feedback";
}
export const SAFE_REPLY: Record<string, string> = {
  technical_support:
    "Thanks for flagging this. Which iOS version and Vail version are you using? Please avoid posting private photos or payment details here.",
  feature_request:
    "Thanks for the suggestion. What would you like that workflow to help you do?",
  constructive_criticism:
    "Thanks for the candid feedback. What part of the experience would you most like to improve?",
  genuine_question:
    "Thanks for asking. We’re checking the details so we can give you an accurate answer.",
  positive_feedback: "Thanks for taking the time to tell us.",
  spam_or_abuse: "",
};
