import WebSocket from "ws";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { performance } from "node:perf_hooks";
const origin = process.env.GROWTH_BENCH_ORIGIN || "http://localhost:8792";
const inspector = process.env.GROWTH_BENCH_INSPECTOR || "http://127.0.0.1:9232";
const token = readFileSync(".dev.vars", "utf8").match(
  /^ADMIN_TOKEN=(.+)$/m,
)?.[1];
if (!token) throw Error("Local-only admin credential missing");
const target = (await (await fetch(inspector + "/json")).json())[0];
const ws = new WebSocket(target.webSocketDebuggerUrl, {
  headers: { Origin: inspector },
});
await new Promise((resolve, reject) => {
  ws.once("open", resolve);
  ws.once("error", reject);
});
let id = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id) {
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result);
  }
});
function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => {
      pending.delete(n);
      ws.terminate();
      reject(
        Error(
          "Inspector request timed out; run only after Worker source is stable",
        ),
      );
    }, 15000);
    pending.set(n, {
      resolve: (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
}
await cdp("Profiler.enable");
await cdp("Profiler.setSamplingInterval", { interval: 100 });
const scenarios = [
  ["state-page-30", "/api/state", "GET", undefined, 20],
  ["paused-cron", "/api/tick", "POST", {}, 20],
  [
    "launch-preview-98",
    "/api/launch/preview?launch_date=2027-01-03&daily_volume=3",
    "GET",
    undefined,
    10,
  ],
  ["media-1.5MB", "/media/club-run-face.png", "GET", undefined, 10],
];
const result = [];
const usage=async()=>((await(await fetch(origin+"/api/state",{headers:{Authorization:"Bearer "+token}})).json()).freeTier.usage[0]||{});
for (const [name, path, method, body, n] of scenarios) {
  const before=await usage();
  const times = [];
  await cdp("Profiler.start");
  for (let i = 0; i < n; i++) {
    const start = performance.now();
    const r = await fetch(origin + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    await r.arrayBuffer();
    if (!r.ok) throw Error(name + " returned " + r.status);
    times.push(performance.now() - start);
  }
  const { profile } = await cdp("Profiler.stop");
  const nodes = new Map(profile.nodes.map((x) => [x.id, x]));
  let activeMicros = 0;
  const frames = new Map();
  for (let i = 0; i < (profile.samples || []).length; i++) {
    const node = nodes.get(profile.samples[i]);
    if (
      node &&
      !["(idle)", "(program)", "(root)"].includes(node.callFrame.functionName)
    ) {
      const delta = profile.timeDeltas?.[i] || 0;
      activeMicros += delta;
      const frame = node.callFrame.url + " :: " + node.callFrame.functionName;
      frames.set(frame, (frames.get(frame) || 0) + delta);
    }
  }
  times.sort((a, b) => a - b);
  const after=await usage();
  result.push({
    name,d1ObservedDelta:{reads:(after.db_reads||0)-(before.db_reads||0),writes:(after.db_writes||0)-(before.db_writes||0),invocations:(after.invocations||0)-(before.invocations||0),note:"Includes one state probe; conservative workload observation, not billing"},
    requests: n,
    wallMedianMs: times[Math.floor(n / 2)],
    wallP95Ms: times[Math.ceil(n * 0.95) - 1],
    sampledV8ActiveMsPerRequest: activeMicros / 1000 / n,
    profileSamples: profile.samples?.length || 0,
    topSampledFrames: [...frames]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([frame, micros]) => ({ frame, msPerRequest: micros / 1000 / n })),
  });
}
const state = await (
  await fetch(origin + "/api/state", {
    headers: { Authorization: "Bearer " + token },
  })
).json();
const report = {
  at: new Date().toISOString(),
  environment:
    "local workerd via Wrangler; V8 CPU sampling, not Cloudflare production CPU enforcement",
  samplingMicros: 100,
  remoteVerified: false,
  scenarios: result,
  d1Observed: state.freeTier,
  projection: { cronInvocationsPerDay: 288, postsPerDay: 3, maxPostsPerDay: 5 },
  limitations: [
    "V8 sampling is approximate and omits native/provider CPU and other processes.",
    "Wall time includes D1/network I/O and is not CPU billing.",
    "Actual remote CPU/quota/plan acceptance requires Cloudflare account authorization.",
  ],
};
mkdirSync("content/benchmarks", { recursive: true });
writeFileSync(
  "content/benchmarks/local-free-tier.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(report, null, 2));
ws.close();
ws.terminate();
