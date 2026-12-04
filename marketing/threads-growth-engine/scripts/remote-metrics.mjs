// Read-only provider telemetry. OAuth credential remains process-local; never logged.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { parseWranglerConfig } from "./deployment-guards.mjs";
const config = parseWranglerConfig(readFileSync("wrangler.jsonc", "utf8"));
const credential = JSON.parse(
  execFileSync("npx", ["wrangler", "auth", "token", "--json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  }),
);
const script = process.env.METRICS_SCRIPT || config.name;
if (script !== config.name && !/^vail-cpu-rehearsal-[a-f0-9]{8}$/.test(script))
  throw Error("Unsupported metric target");
const start =
  process.env.METRICS_START || new Date(Date.now() - 86400000).toISOString();
const end = new Date().toISOString();
const query = `query Metrics($accountTag: string, $start: string, $end: string, $script: string) { viewer { accounts(filter:{accountTag:$accountTag}) { workersInvocationsAdaptive(limit:1000,filter:{scriptName:$script,datetime_geq:$start,datetime_leq:$end}) { sum { requests errors subrequests } quantiles { cpuTimeP50 cpuTimeP99 } dimensions { datetime status eventType httpResponseStatus scriptVersion } } } } }`;
const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
  method: "POST",
  headers: {
    Authorization: "Bearer " + credential.token,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    query,
    variables: {
      accountTag: config.account_id,
      start,
      end,
      script,
    },
  }),
});
const result = await response.json();
if (!response.ok || result.errors)
  throw Error("Provider metrics unavailable: " + JSON.stringify(result.errors));
const rows = result.data.viewer.accounts[0]?.workersInvocationsAdaptive || [];
const evidence = {
  at: end,
  start,
  source: "Cloudflare GraphQL workersInvocationsAdaptive",
  cpuUnit: "microseconds",
  sampled: true,
  worker: script,
  rows,
  requests: rows.reduce((n, r) => n + r.sum.requests, 0),
  errors: rows.reduce((n, r) => n + r.sum.errors, 0),
  maxReportedP99Ms: rows.length
    ? Math.max(...rows.map((r) => r.quantiles.cpuTimeP99)) / 1000
    : null,
};
writeFileSync(
  script === config.name
    ? ".wrangler/remote-provider-metrics.json"
    : ".wrangler/" + script + "-metrics.json",
  JSON.stringify(evidence, null, 2) + "\n",
);
console.log(
  JSON.stringify({
    at: end,
    worker: script,
    groups: rows.length,
    requests: evidence.requests,
    errors: evidence.errors,
    maxReportedP99Ms: evidence.maxReportedP99Ms,
    statuses: [...new Set(rows.map((r) => r.dimensions.status))],
  }),
);
