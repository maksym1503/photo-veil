// Local diagnostic only: node --import tsx scripts/profile-live-cpu.mjs
import WebSocket from "ws";
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve, relative } from "node:path";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { createServer } from "node:net";
import { performance } from "node:perf_hooks";
import { seal, contentHash, revisionHash } from "../src/security.ts";

const cwd = process.cwd(),
  started = Date.now(),
  lifetime = 5 * 60000;
if (
  !readFileSync(resolve(cwd, "package.json"), "utf8").includes(
    "vail-threads-growth-engine",
  )
)
  throw Error("Run from marketing/threads-growth-engine");
const nonce = randomBytes(4).toString("hex"),
  name = "vail-cpu-rehearsal-" + nonce;
const directory = resolve(".wrangler/profile-state-" + nonce),
  persistence = resolve(directory, "state");
mkdirSync(directory, { recursive: true });
const configPath = resolve(directory, "wrangler.json"),
  envPath = resolve(directory, ".env");
const wrangler = resolve("node_modules/.bin/wrangler"),
  port = 8894,
  inspectorPort = 9294;
const origin = `http://127.0.0.1:${port}`,
  inspector = `http://127.0.0.1:${inspectorPort}`;
const account = "synthetic-cpu-account",
  token = "synthetic-token-never-valid",
  key = Buffer.alloc(32, 7).toString("base64");
const admin = "synthetic-local-profiler-admin-never-production";
const vars = {
  REHEARSAL: "synthetic-only",
  REHEARSAL_DB_NAME: name,
  REHEARSAL_PHASE: "ready",
  MODE: "LIVE",
  LIVE_PUBLISHING: "true",
  OWNER_LIVE_APPROVAL: "synthetic-only",
  ZERO_COST: "true",
  LIVE_CANARY_ACCEPTED: "true",
  PUBLIC_ORIGIN: `https://${name}.fixture.workers.dev`,
  EXPECTED_THREADS_USER_ID: account,
  ADMIN_TOKEN: admin,
  TOKEN_ENCRYPTION_KEY: key,
  AI_ENABLED: "false",
};
const entryPath = resolve(directory, "entry.ts");
writeFileSync(
  entryPath,
  `import handler from ${JSON.stringify(resolve("tests/workerd/live-rehearsal.ts"))};\nexport default handler;\n`,
);
const config = {
  name,
  main: entryPath,
  compatibility_date: "2026-11-30",
  d1_databases: [
    { binding: "DB", database_name: name, database_id: randomUUID() },
  ],
  vars,
};
writeFileSync(envPath, "");
// Wrangler resolves local secrets beside this isolated config, never the application's .dev.vars.
writeFileSync(
  resolve(directory, ".dev.vars"),
  `ADMIN_TOKEN=${admin}\nTOKEN_ENCRYPTION_KEY=${key}\n`,
);
const childEnv = Object.fromEntries(
  ["PATH", "HOME", "TMPDIR", "LANG"]
    .filter((k) => process.env[k])
    .map((k) => [k, process.env[k]]),
);
Object.assign(childEnv, {
  WRANGLER_SEND_METRICS: "false",
  CI: "true",
  CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
});
let child = null,
  ws = null,
  childLog = "";
const report = {
  version: 1,
  kind: "local native workerd V8 sampling diagnostic; NOT Cloudflare CPU acceptance",
  startedAt: new Date().toISOString(),
  directory: relative(cwd, directory),
  ports: { http: port, inspector: inspectorPort },
  syntheticRows: 99,
  networkScope:
    "loopback only; Meta transport has no native fetch fallback; no remote Wrangler commands",
  runtimeSourceSha256: createHash("sha256")
    .update(
      readdirSync("src")
        .filter((f) => f.endsWith(".ts"))
        .sort()
        .map((f) => readFileSync("src/" + f))
        .join("\n"),
    )
    .digest("hex"),
  scenarios: [],
  limitations: [
    "V8 sampling is approximate and includes inspector/runtime overhead.",
    "Wall time includes loopback HTTP and local D1 I/O; it is not CPU billing.",
    "Garbage collection samples are counted in non-idle sampling. Unattributed/program samples are reported separately, never subtracted as a CPU estimate.",
    "Native workerd/D1 work can be missing or unattributed; local profiles cannot certify Cloudflare Free CPU or publication acceptance.",
    "No global fetch/Date interception. Source and fixture are unchanged.",
  ],
};
function remaining() {
  const value = lifetime - (Date.now() - started);
  if (value <= 0) throw Error("Local profiling lifetime exceeded");
  return value;
}
function command(args) {
  if (!args.includes("--local"))
    throw Error("Every D1 command requires explicit --local");
  return execFileSync(
    wrangler,
    [...args, "--config", configPath, "--env-file", envPath],
    {
      cwd,
      env: childEnv,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: Math.min(45000, remaining()),
    },
  );
}
async function freePort(p) {
  const s = createServer();
  await new Promise((ok, bad) => {
    s.once("error", bad);
    s.listen(p, "127.0.0.1", ok);
  });
  await new Promise((ok) => s.close(ok));
}
async function stopChild() {
  if (ws) {
    ws.terminate();
    ws = null;
  }
  if (!child) return;
  const owned = child;
  child = null;
  if (owned.exitCode === null) {
    const exited = new Promise((ok) => owned.once("exit", ok));
    try {
      process.kill(-owned.pid, "SIGTERM");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
    let timer;
    await Promise.race([
      exited,
      new Promise((ok) => {
        timer = setTimeout(() => {
          try {
            process.kill(-owned.pid, "SIGKILL");
          } catch {}
          ok();
        }, 2000);
      }),
    ]);
    clearTimeout(timer);
  }
}
async function startWorker(phase) {
  await freePort(port);
  await freePort(inspectorPort);
  config.vars.REHEARSAL_PHASE = phase;
  writeFileSync(configPath, JSON.stringify(config, null, 2));
  childLog = "";
  child = spawn(
    wrangler,
    [
      "dev",
      "--local",
      "--config",
      configPath,
      "--env-file",
      envPath,
      "--persist-to",
      persistence,
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-ip",
      "127.0.0.1",
      "--inspector-port",
      String(inspectorPort),
      "--no-show-interactive-dev-session",
    ],
    { cwd, env: childEnv, detached: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  await new Promise((ok, bad) => {
    const timer = setTimeout(
      () => bad(Error("Local workerd did not announce readiness")),
      Math.min(45000, remaining()),
    );
    const onData = (data) => {
      childLog = (childLog + data.toString()).slice(-400000);
      if (childLog.includes(`Ready on ${origin}`)) {
        clearTimeout(timer);
        ok();
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.once("error", (error) => {
      clearTimeout(timer);
      bad(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      bad(Error("Local workerd exited before readiness: " + code));
    });
  });
}
const quote = (value) =>
  value === null ? "NULL" : "'" + String(value).replaceAll("'", "''") + "'";
async function seed(phase, cancelled = false) {
  const now = Date.now();
  const p = {
    id: "synthetic-cpu-text",
    text: "Before sharing a kitchen photo, move the paperwork off the counter.",
    scheduled_at: new Date(now - 300000).toISOString(),
    media_json: "[]",
    campaign_link: null,
    account_id: account,
  };
  const statements = [
    "DELETE FROM publication_slots",
    "DELETE FROM posts",
    "DELETE FROM credentials",
    "DELETE FROM locks",
    "DELETE FROM meta_quota",
    "DELETE FROM events",
    "DELETE FROM operation_guards",
    "DELETE FROM usage_daily",
  ];
  const settings = {
    dailyVolume: 3,
    timezone: "America/New_York",
    pause: false,
    monthlyBudgetMicros: 0,
    autoGenerate: false,
    autoApprove: false,
    model: "",
    mix: {
      everyday: 0.3,
      humor: 0.25,
      story: 0.2,
      product: 0.1,
      question: 0.15,
    },
    linkTarget: 1,
  };
  statements.push(
    `UPDATE settings SET value=${quote(JSON.stringify(settings))} WHERE id=1`,
    `UPDATE account_context SET account_id=${quote(account)},generation=0,reviewed=1 WHERE id=1`,
    `INSERT INTO credentials VALUES(1,${[account, "synthetic-cpu", await seal({ TOKEN_ENCRYPTION_KEY: key }, token, account), new Date(now - 3600000).toISOString(), new Date(now + 60 * 86400000).toISOString()].map(quote).join(",")})`,
  );
  for (let i = 0; i < 98; i++) {
    const text = Array.from({ length: 24 }, (_, j) =>
      createHash("sha256")
        .update(`synthetic-history-${i}-word-${j}`)
        .digest("hex")
        .slice(0, 10),
    ).join(" ");
    statements.push(
      `INSERT INTO posts(id,text,category,topic,scheduled_at,content_hash,account_id,status) VALUES(${["synthetic-history-" + String(i).padStart(3, "0"), text, "everyday", "synthetic fixture", new Date(now + 86400000 + i * 60000).toISOString(), await contentHash(text), account, cancelled ? "cancelled" : "draft"].map(quote).join(",")})`,
    );
  }
  statements.push(
    `INSERT INTO posts(id,text,category,topic,scheduled_at,media_json,campaign_link,account_id,content_hash,approved_hash,status,container_id,ready_at,quality_json) VALUES(${[p.id, p.text, "everyday", "synthetic current fixture", p.scheduled_at, p.media_json, null, account, await contentHash(p.text), await revisionHash(p), "processing", "bench-container", phase === "publish" ? new Date(now - 60000).toISOString() : null, JSON.stringify({ approval: { kind: "human", reference: "synthetic-only" } })].map(quote).join(",")})`,
    `INSERT INTO meta_quota VALUES(${quote(account)},0,0,250,${quote(new Date(now).toISOString())})`,
    `UPDATE provider_health SET checked_at=${quote(new Date(now).toISOString())},valid=1,incidents_json='[]',max_p99_ms=1,errors=0,sample_count=1 WHERE id=1`,
  );
  const path = resolve(
    directory,
    `${phase}-${cancelled ? "cancelled" : "active"}-seed.sql`,
  );
  writeFileSync(path, statements.join(";\n") + ";\n");
  command([
    "d1",
    "execute",
    "DB",
    "--local",
    "--persist-to",
    persistence,
    "--file",
    path,
    "--yes",
  ]);
}
async function allowedMinute() {
  const minute = new Date().getUTCMinutes();
  if (minute % 15 !== 0 && minute !== 5) return;
  const delay = 60000 - (Date.now() % 60000) + 100;
  if (delay > 61000) throw Error("Invalid scheduler precondition");
  console.log(
    "Waiting for the explicit native scheduler reservation to end (bounded at one minute).",
  );
  await new Promise((ok) => setTimeout(ok, Math.min(delay, remaining())));
  if (new Date().getUTCMinutes() % 15 === 0 || new Date().getUTCMinutes() === 5)
    throw Error("Scheduler precondition remains reserved");
}
async function inspectorSession() {
  const targets = await (
    await fetch(inspector + "/json", { signal: AbortSignal.timeout(10000) })
  ).json();
  const target = targets.find((t) => t.type === "node") || targets[0];
  if (!target) throw Error("Local inspector has no target");
  const u = new URL(target.webSocketDebuggerUrl);
  if (
    !["127.0.0.1", "localhost"].includes(u.hostname) ||
    Number(u.port) !== inspectorPort
  )
    throw Error("Inspector escaped loopback");
  ws = new WebSocket(u, {
    headers: { Origin: inspector },
    handshakeTimeout: 10000,
  });
  await new Promise((ok, bad) => {
    ws.once("open", ok);
    ws.once("error", bad);
  });
  let id = 0;
  const pending = new Map();
  ws.on("message", (data) => {
    const message = JSON.parse(String(data));
    if (!message.id) return;
    const p = pending.get(message.id);
    if (!p) return;
    pending.delete(message.id);
    clearTimeout(p.timer);
    message.error
      ? p.bad(Error("Inspector " + message.error.code))
      : p.ok(message.result);
  });
  return (method, params = {}) =>
    new Promise((ok, bad) => {
      const n = ++id,
        timer = setTimeout(
          () => {
            pending.delete(n);
            bad(Error("Inspector command timeout: " + method));
          },
          Math.min(15000, remaining()),
        );
      pending.set(n, { ok, bad, timer });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
}
function summarize(profile) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n])),
    parents = new Map();
  for (const n of profile.nodes)
    for (const child of n.children || []) parents.set(child, n.id);
  const categories = {
      idle: 0,
      gc: 0,
      root: 0,
      programUnattributed: 0,
      nativeUnattributed: 0,
      javascript: 0,
    },
    frames = new Map();
  let gcSamples = 0;
  for (let i = 0; i < (profile.samples || []).length; i++) {
    const node = nodes.get(profile.samples[i]);
    if (!node) continue;
    const micros = profile.timeDeltas?.[i] || 0,
      frame = node.callFrame,
      name = frame.functionName;
    const category =
      name === "(idle)"
        ? "idle"
        : name === "(garbage collector)"
          ? "gc"
          : name === "(root)"
            ? "root"
            : name === "(program)"
              ? "programUnattributed"
              : !frame.url
                ? "nativeUnattributed"
                : "javascript";
    categories[category] += micros;
    if (category === "gc") gcSamples++;
    let ancestor = node;
    const seen = new Set();
    while (ancestor && !seen.has(ancestor.id)) {
      seen.add(ancestor.id);
      const f = ancestor.callFrame,
        key = `${f.url || "<native/unattributed>"}:${f.lineNumber + 1} :: ${f.functionName || "<anonymous>"}`;
      const row = frames.get(key) || {
        frame: key,
        selfMicros: 0,
        inclusiveMicros: 0,
      };
      row.inclusiveMicros += micros;
      if (ancestor.id === node.id) row.selfMicros += micros;
      frames.set(key, row);
      ancestor = nodes.get(parents.get(ancestor.id));
    }
  }
  const categoryMs = Object.fromEntries(
    Object.entries(categories).map(([k, v]) => [k, v / 1000]),
  );
  return {
    samples: profile.samples?.length || 0,
    profileDurationMs: (profile.endTime - profile.startTime) / 1000,
    categoryMs,
    gcSamples,
    sampledNonIdleApproxMs: Object.entries(categoryMs)
      .filter(([k]) => !["idle", "root"].includes(k))
      .reduce((sum, [, v]) => sum + v, 0),
    topSelfFrames: [...frames.values()]
      .sort((a, b) => b.selfMicros - a.selfMicros)
      .slice(0, 20)
      .map((r) => ({
        frame: r.frame,
        selfMs: r.selfMicros / 1000,
        inclusiveMs: r.inclusiveMicros / 1000,
      })),
    topInclusiveFrames: [...frames.values()]
      .sort((a, b) => b.inclusiveMicros - a.inclusiveMicros)
      .slice(0, 20)
      .map((r) => ({
        frame: r.frame,
        selfMs: r.selfMicros / 1000,
        inclusiveMs: r.inclusiveMicros / 1000,
      })),
  };
}
try {
  await freePort(port);
  await freePort(inspectorPort);
  writeFileSync(configPath, JSON.stringify(config, null, 2));
  const migrationPath = resolve(directory, "migrations.sql");
  writeFileSync(
    migrationPath,
    readdirSync("migrations")
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => readFileSync("migrations/" + f, "utf8"))
      .join("\n"),
  );
  command([
    "d1",
    "execute",
    "DB",
    "--local",
    "--persist-to",
    persistence,
    "--file",
    migrationPath,
    "--yes",
  ]);
  const cases = [
    { phase: "ready", cancelled: false },
    { phase: "publish", cancelled: false },
  ];
  if (process.argv.includes("--compare-cancelled"))
    cases.push(
      { phase: "ready", cancelled: true },
      { phase: "publish", cancelled: true },
    );
  for (const scenario of cases) {
    await seed(scenario.phase, scenario.cancelled);
    await allowedMinute();
    await startWorker(scenario.phase);
    await allowedMinute();
    const cdp = await inspectorSession();
    await cdp("Profiler.enable");
    await cdp("Profiler.setSamplingInterval", { interval: 100 });
    await cdp("Profiler.start");
    const wallStarted = performance.now();
    const response = await fetch(origin + "/probe", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + admin,
        "x-rehearsal-phase": scenario.phase,
      },
      signal: AbortSignal.timeout(20000),
    });
    const body = await response.json(),
      wallMs = performance.now() - wallStarted;
    const { profile } = await cdp("Profiler.stop");
    const label =
      (scenario.cancelled ? "cancelled-history" : "active-history") +
      "-" +
      scenario.phase;
    const profilePath = resolve(directory, label + ".cpuprofile");
    writeFileSync(profilePath, JSON.stringify(profile));
    const expected = scenario.phase === "ready" ? 203 : 200;
    if (
      response.status !== expected ||
      !body.proof?.committedPhase ||
      body.ncalls !== 1
    )
      throw Error(
        "Local fixture transition failed: " +
          response.status +
          " " +
          (body.error || "no committing proof"),
      );
    report.scenarios.push({
      label,
      historyRows: 98,
      historyStatus: scenario.cancelled ? "cancelled" : "draft",
      phase: scenario.phase,
      httpStatus: response.status,
      wallMs,
      profilePath: relative(cwd, profilePath),
      nativeBridgeCounts: body.nativeBridgeCounts,
      proof: body.proof,
      ...summarize(profile),
    });
    writeFileSync(resolve(directory, label + "-worker.log"), childLog);
    await stopChild();
    console.log(
      JSON.stringify({
        scenario: label,
        httpStatus: response.status,
        wallMs,
        sampledNonIdleApproxMs: report.scenarios.at(-1).sampledNonIdleApproxMs,
        profile: relative(cwd, profilePath),
      }),
    );
  }
} catch (error) {
  report.error = error.message;
  process.exitCode = 1;
  console.error("Local diagnostic failed: " + error.message);
} finally {
  await stopChild();
  writeFileSync(resolve(directory, "last-worker.log"), childLog);
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(directory, "summary.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(
    "Diagnostic summary: " + relative(cwd, resolve(directory, "summary.json")),
  );
}
