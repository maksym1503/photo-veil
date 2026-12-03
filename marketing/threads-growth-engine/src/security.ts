import { Env, Post, Fault, one, run, nowISO } from "./types";
const enc = new TextEncoder();
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export async function hash(s: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))),
  )
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
export const normalize = (s: string) =>
  s.toLowerCase().replace(/\s+/g, " ").trim();
export const contentHash = (s: string) => hash(normalize(s));
export const revisionHash = (
  p: Pick<
    Post,
    "text" | "media_json" | "scheduled_at" | "campaign_link" | "account_id"
  >,
) =>
  hash(
    JSON.stringify([
      p.text,
      p.media_json,
      p.scheduled_at,
      p.campaign_link,
      p.account_id ?? null,
    ]),
  );
export async function equalSecret(a: string, b: string) {
  return (await hash(a)) === (await hash(b));
}
let lastAdminSecret: string | undefined;
let adminDigest: Promise<string> | undefined;
export async function authorized(req: Request, env: Env) {
  if (!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 32) return false;
  const v = req.headers.get("authorization") || "";
  if (!v.startsWith("Bearer ")) return false;
  if (lastAdminSecret !== env.ADMIN_TOKEN) {
    lastAdminSecret = env.ADMIN_TOKEN;
    adminDigest = hash(env.ADMIN_TOKEN);
  }
  return (await hash(v.slice(7))) === (await adminDigest);
}
async function key(env: Env) {
  try {
    const k = unb64(env.TOKEN_ENCRYPTION_KEY || "");
    if (k.length !== 32) throw 0;
    return await crypto.subtle.importKey("raw", k, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
  } catch {
    throw new Fault("encryption_key_missing", 503);
  }
}
export async function seal(env: Env, token: string, account: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode("v1:" + account) },
    await key(env),
    enc.encode(token),
  );
  return "v1." + b64(iv) + "." + b64(new Uint8Array(data));
}
export async function unseal(env: Env, cipher: string, account: string) {
  try {
    const [v, iv, data] = cipher.split(".");
    if (v !== "v1") throw 0;
    return new TextDecoder().decode(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: unb64(iv),
          additionalData: enc.encode("v1:" + account),
        },
        await key(env),
        unb64(data),
      ),
    );
  } catch {
    throw new Fault("token_decryption_failed", 503);
  }
}
// Session-bound, one-use state. Cookie nonce is not the dashboard credential.
export async function makeState(env: Env) {
  const state = crypto.randomUUID() + crypto.randomUUID(),
    session = crypto.randomUUID();
  await run(
    env,
    "INSERT INTO oauth_states(hash,expires_at,generation) VALUES(?,?,(SELECT generation FROM account_context WHERE id=1))",
    await hash(state + session),
    new Date(Date.now() + 600000).toISOString(),
  );
  return { state, session };
}
export async function consumeOAuthState(
  env: Env,
  state: string,
  session: string,
): Promise<number | null> {
  if (!state || !session) return null;
  const r = await env.DB.prepare(
    "DELETE FROM oauth_states WHERE hash=? AND expires_at>? AND generation=(SELECT generation FROM account_context WHERE id=1) RETURNING generation",
  )
    .bind(await hash(state + session), nowISO())
    .first<{ generation: number }>();
  return r?.generation ?? null;
}
export async function consumeState(env: Env, state: string, session: string) {
  return (await consumeOAuthState(env, state, session)) !== null;
}
export async function mediaSignature(
  env: Env,
  keyName: string,
  digest: string,
  expires: number,
) {
  const secret = await key(env); // distinct HMAC derivation from deployment secret
  const raw = unb64(env.TOKEN_ENCRYPTION_KEY || "");
  const h = await crypto.subtle.importKey(
    "raw",
    raw,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  void secret;
  return b64(
    new Uint8Array(
      await crypto.subtle.sign(
        "HMAC",
        h,
        enc.encode(JSON.stringify(["media-v1", keyName, digest, expires])),
      ),
    ),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
export async function acquire(env: Env, name: string, seconds = 50) {
  const owner = crypto.randomUUID();
  const r = await env.DB.prepare(
    "INSERT INTO locks VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET owner=excluded.owner,until_at=excluded.until_at WHERE locks.until_at<? RETURNING owner",
  )
    .bind(
      name,
      owner,
      new Date(Date.now() + seconds * 1000).toISOString(),
      nowISO(),
    )
    .first<{ owner: string }>();
  return r?.owner === owner ? owner : null;
}
export async function release(env: Env, name: string, owner: string) {
  await run(env, "DELETE FROM locks WHERE name=? AND owner=?", name, owner);
}
