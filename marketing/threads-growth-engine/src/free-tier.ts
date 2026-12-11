import { Env, one, rows, run, nowISO } from "./types";
export const FREE_LIMITS = {
  requestsPerDay: 100000,
  cpuMs: 10,
  subrequestsPerInvocation: 50,
  d1ReadsPerDay: 5000000,
  d1WritesPerDay: 100000,
  d1StorageBytes: 5000000000,
  cronMinutes: 5,
  maxDailyPosts: 5,
  maxCarousel: 4,
};
// Dashboard counters are this application's measured database statements, not account billing totals.
export async function freeTierState(env: Env, observed?: unknown[]) {
  return {
    mode: env.WORKERS_PAID === "true" ? "WORKERS_PAID" : "ZERO_COST",
    cronMinutes: 5,
    limits:
      env.WORKERS_PAID === "true"
        ? {
            cpuMs: 100,
            cronMinutes: 5,
            maxDailyPosts: 3,
            maxPromotionalPosts: 1,
            maxCarousel: 4,
          }
        : FREE_LIMITS,
    usage:
      observed ??
      (await rows(env, "SELECT * FROM usage_daily ORDER BY day DESC LIMIT 7")),
    providerUsageVerified: false,
    paidAI: "blocked",
    media: "reviewed static assets",
    note:
      env.WORKERS_PAID === "true"
        ? "Workers Paid: $5/month base plus excess usage. CPU cap 100ms. Paid AI blocked. Account spending controls are managed in Cloudflare Billing."
        : "Provider account totals and remote CPU require authenticated Cloudflare metrics. Exhaustion stops work; no upgrades.",
  };
}
export async function tickCount(env: Env) {
  await run(
    env,
    "INSERT INTO usage_daily(day,invocations) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET invocations=invocations+1",
    nowISO().slice(0, 10),
  );
}
