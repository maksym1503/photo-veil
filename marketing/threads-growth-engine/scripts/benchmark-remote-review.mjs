// Real HTTPS REVIEW workload. Never use against an active/live deployment.
import { readFileSync, writeFileSync } from "node:fs";
import { parseWranglerConfig } from "./deployment-guards.mjs";
const config = parseWranglerConfig(readFileSync("wrangler.jsonc", "utf8"));
const origin = config.vars.PUBLIC_ORIGIN;
if (
  !/^https:\/\/vail-threads-growth-review\.[a-z0-9-]+\.workers\.dev$/.test(
    origin,
  )
)
  throw Error("Dedicated REVIEW host required");
const token = readFileSync(".dev.vars", "utf8").match(
  /^ADMIN_TOKEN=(.+)$/m,
)?.[1];
if (!token) throw Error("Local admin credential required");
const headers = {
  Authorization: "Bearer " + token,
  "Content-Type": "application/json",
};
async function state() {
  const r = await fetch(origin + "/api/state", { headers });
  if (!r.ok) throw Error("Authenticated state unavailable");
  const s = await r.json();
  if (
    s.health.mode !== "REVIEW" ||
    !s.settings.pause ||
    s.health.liveConfigured ||
    s.health.aiConfigured ||
    s.freeTier?.mode !== "ZERO_COST"
  )
    throw Error("Paused zero-cost REVIEW required");
  return s;
}
const before = await state();
const scenarios = [
  ["state", "/api/state", "GET", 20],
  ["paused-tick", "/api/tick", "POST", 20],
  [
    "launch-preview",
    "/api/launch/preview?launch_date=2027-01-03&daily_volume=3",
    "GET",
    10,
  ],
  ["media", "/media/club-run-face.png", "GET", 10],
  ["export", "/api/exchange/export", "GET", 5],
  ["report", "/api/report", "GET", 5],
];
const results = [];
for (const [name, path, method, n] of scenarios) {
  const startedAt = new Date().toISOString();
  const samples = [];
  for (let i = 0; i < n; i++) {
    const start = performance.now();
    const r = await fetch(origin + path, {
      method,
      headers,
      body: method === "POST" ? "{}" : undefined,
    });
    if (name === "paused-tick") {
      const result = await r.json();
      if (result.paused !== true || result.error)
        throw Error("Paused scheduler acceptance failed");
    } else await r.arrayBuffer();
    if (!r.ok) throw Error(name + " failed with HTTP " + r.status);
    samples.push({ http: r.status, wallMs: performance.now() - start });
  }
  results.push({ name, startedAt, endedAt: new Date().toISOString(), samples });
  console.log(
    name +
      ": " +
      n +
      " successful requests (wall time only; CPU requires provider telemetry)",
  );
}
const after = await state();
writeFileSync(
  ".wrangler/remote-workload.json",
  JSON.stringify(
    {
      at: new Date().toISOString(),
      origin,
      cpuMeasured: false,
      results,
      beforeUsage: before.freeTier.usage,
      afterUsage: after.freeTier.usage,
    },
    null,
    2,
  ) + "\n",
);
