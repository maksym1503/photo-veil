import {
  Env,
  Credential,
  Fault,
  one,
  nowISO,
  uuid,
  requestRead,
} from "./types";
import { activeAccount } from "./accounts";
import { meta } from "./meta";
import { criticalFailure, pauseFor } from "./live-safety";
/** Verify the existing immutable binding. An alias update never switches or approves an account. */
export async function verifyConnectedProfile(
  env: Env,
  input: any,
  transport: typeof fetch = fetch,
) {
  const context = await activeAccount(env);
  if (
    !context.reviewed ||
    !context.account_id ||
    input?.account_id !== context.account_id ||
    input.expected_generation !== context.generation
  )
    throw new Fault("profile_verification_conflict", 409);
  const credential = await requestRead(env, "credentials", () =>
    one<Credential>(env, "SELECT * FROM credentials WHERE id=1"),
  );
  try {
    const profile = await (await meta(env, transport)).me();
    if (profile.id !== context.account_id) {
      throw new Fault("account_mismatch", 409);
    }
    if (
      typeof profile.username !== "string" ||
      !/^[-A-Za-z0-9._]{1,100}$/.test(profile.username)
    )
      throw new Fault("threads_profile_invalid", 502);
    if (!credential || credential.user_id !== context.account_id)
      throw new Fault("account_mismatch", 409);
    const at = nowISO();
    const aliasUpdated = credential.username !== profile.username;
    const guard = uuid();
    const previous = /^[-A-Za-z0-9._]{1,100}$/.test(credential.username || "")
      ? credential.username
      : "previous_alias";
    const code = "alias:" + previous + ":" + profile.username;
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO operation_guards VALUES(?,CASE WHEN EXISTS(SELECT 1 FROM account_context WHERE id=1 AND reviewed=1 AND account_id=? AND generation=?) AND EXISTS(SELECT 1 FROM credentials WHERE id=1 AND user_id=? AND token_cipher=? AND username IS ?) THEN 1 ELSE 0 END)",
        ).bind(
          guard,
          context.account_id,
          context.generation,
          context.account_id,
          credential.token_cipher,
          credential.username ?? null,
        ),
        ...(aliasUpdated
          ? [
              env.DB.prepare(
                "UPDATE credentials SET username=? WHERE id=1 AND user_id=?",
              ).bind(profile.username, context.account_id),
              env.DB.prepare(
                "INSERT INTO accounts VALUES(?,?,?) ON CONFLICT(account_id) DO UPDATE SET username=excluded.username",
              ).bind(context.account_id, profile.username, at),
              env.DB.prepare("INSERT INTO events VALUES(?,?,?,?,?)").bind(
                uuid(),
                at,
                "account_profile",
                context.account_id,
                code,
              ),
            ]
          : []),
        env.DB.prepare("DELETE FROM operation_guards WHERE id=?").bind(guard),
      ]);
    } catch {
      throw new Fault("profile_verification_conflict", 409);
    }
    if (aliasUpdated)
      console.log(
        JSON.stringify({
          kind: "account_profile",
          entity: context.account_id,
          code,
        }),
      );
    return {
      verified: true,
      account_id: profile.id,
      username: profile.username,
      generation: context.generation,
      aliasUpdated,
      checkedAt: at,
    };
  } catch (error) {
    if (
      error instanceof Fault &&
      (criticalFailure(error.code, false) ||
        error.code === "threads_profile_invalid")
    )
      await pauseFor(env, error.code);
    throw error;
  }
}
