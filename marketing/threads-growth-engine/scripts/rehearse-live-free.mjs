// Temporary, isolated native Worker/D1 CPU rehearsal. No real Meta transport or credentials.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import {
  certifyDashboardPlanEvidence,
  parseWranglerConfig,
} from "./deployment-guards.mjs";
import { seal, contentHash, revisionHash } from "../src/security.ts";
const production = parseWranglerConfig(readFileSync("wrangler.jsonc", "utf8"));
const account = production.account_id;
const name = "vail-cpu-rehearsal-" + randomBytes(4).toString("hex");
const directory = ".wrangler/" + name;
const receiptPath = directory + ".json",
  configPath = directory + "-config.json";
if (!process.argv.includes("--execute")) {
  console.log(
    "Dry run. --execute creates a temporary Free Worker/D1, rehearses synthetic transports, records provider CPU, then deletes only owned resources. It cannot authorize LIVE.",
  );
  process.exit(0);
}
certifyDashboardPlanEvidence(
  JSON.parse(readFileSync(".wrangler/free-dashboard-observation.json", "utf8")),
  account,
);
const credential = JSON.parse(
  execFileSync("npx", ["wrangler", "auth", "token", "--json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }),
);
const admin = randomBytes(32).toString("base64url");
const key = Buffer.alloc(32, 7).toString("base64");
const fakeAccount = "synthetic-cpu-account",
  fakeToken = "synthetic-token-never-valid";
const started = Date.now();
const matchedHistoryDiagnostic = process.argv.includes(
  "--matched-history-diagnostic",
);
const historyTexts = Array.from({ length: 98 }, () =>
  Array.from({ length: 24 }, () => randomBytes(5).toString("hex")).join(" "),
);
const record = {
  version: 1,
  kind: "synthetic transport rehearsal; NOT real publication evidence",
  account,
  name,
  startedAt: new Date(started).toISOString(),
  databaseId: null,
  workerReserved: false,
  phases: [],
  cleanup: {},
  liveAccepted: false,
  matchedHistoryDiagnostic,
  historyDatasetSha256: createHash("sha256")
    .update(historyTexts.join("\n"))
    .digest("hex"),
  variant: process.argv.includes("--label")
    ? process.argv[process.argv.indexOf("--label") + 1]
    : "baseline",
  runtimeSourceSha256: createHash("sha256")
    .update(
      [
        ...readdirSync("src")
          .filter((f) => f.endsWith(".ts"))
          .sort()
          .map((f) => readFileSync("src/" + f, "utf8")),
        readFileSync("tests/workerd/live-rehearsal.ts", "utf8"),
      ].join("\n"),
    )
    .digest("hex"),
};
if (!/^[a-z0-9-]{1,100}$/.test(record.variant || ""))
  throw Error("Invalid rehearsal label");
const persist = () =>
  writeFileSync(receiptPath, JSON.stringify(record, null, 2), { mode: 0o600 });
persist();
async function cf(path, method = "GET", body, missing = false) {
  const r = await fetch("https://api.cloudflare.com/client/v4" + path, {
    method,
    headers: {
      Authorization: "Bearer " + credential.token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  if (missing && r.status === 404) return null;
  const d = await r.json();
  if (!r.ok || !d.success) throw Error("Cloudflare rehearsal HTTP " + r.status);
  return d.result;
}
const base = "/accounts/" + account;
function assertOwned() {
  if (
    !/^vail-cpu-rehearsal-[a-f0-9]{8}$/.test(record.name) ||
    record.name !== name ||
    record.account !== account ||
    record.databaseId === production.d1_databases[0].database_id ||
    record.name === production.name
  )
    throw Error("Rehearsal resource isolation failed");
}
async function sql(query, params = []) {
  assertOwned();
  if (!record.databaseId) throw Error("No owned rehearsal database");
  return cf(base + "/d1/database/" + record.databaseId + "/query", "POST", {
    sql: query,
    params,
  });
}
function command(args, input) {
  if (Date.now() - started > 15 * 60000)
    throw Error("Rehearsal lifetime exceeded");
  try {
    return execFileSync("npx", ["wrangler", ...args, "--config", configPath], {
      input,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
      timeout: Math.max(1, 15 * 60000 - (Date.now() - started)),
      killSignal: "SIGTERM",
    });
  } catch {
    throw Error("Wrangler rehearsal " + args[0] + " failed; output withheld");
  }
}
let config, origin;
async function seed(media, cancelled = false) {
  await sql(
    "DELETE FROM publication_slots; DELETE FROM posts; DELETE FROM locks; DELETE FROM meta_quota; DELETE FROM events; DELETE FROM media;",
  );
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
  await sql("UPDATE settings SET value=? WHERE id=1", [
    JSON.stringify(settings),
  ]);
  await sql(
    "UPDATE account_context SET account_id=?,generation=0,reviewed=1 WHERE id=1",
    [fakeAccount],
  );
  await sql("INSERT OR REPLACE INTO credentials VALUES(1,?,?,?,?,?)", [
    fakeAccount,
    "synthetic-cpu",
    await seal({ TOKEN_ENCRYPTION_KEY: key }, fakeToken, fakeAccount),
    new Date(Date.now() - 3600000).toISOString(),
    new Date(Date.now() + 60 * 86400000).toISOString(),
  ]);
  if (media)
    await sql(
      "INSERT INTO media VALUES('synthetic-example.png',?,'image/png',1024,320,320,'Synthetic test image for transport rehearsal',1)",
      ["f".repeat(64)],
    );
  const fixtureMedia = media
    ? [
        {
          key: "synthetic-example.png",
          sha256: "f".repeat(64),
          mime: "image/png",
          bytes: 1024,
          width: 320,
          height: 320,
          alt: "Synthetic test image for transport rehearsal",
          approved: true,
        },
      ]
    : [];
  const posts = [];
  for (let i = 0; i < 98; i++) {
    const text = historyTexts[i];
    posts.push({
      id: "synthetic-history-" + String(i).padStart(3, "0"),
      text,
      category: "everyday",
      topic: "synthetic fixture",
      scheduled_at: new Date(Date.now() + 86400000 + i * 60000).toISOString(),
      media_json: "[]",
      quality_json: "{}",
      status: cancelled ? "cancelled" : "draft",
      account_id: fakeAccount,
      content_hash: await contentHash(text),
      approved_hash: null,
    });
  }
  const p = {
    id: media ? "synthetic-cpu-image" : "synthetic-cpu-text",
    text: "Before sharing a kitchen photo, move the paperwork off the counter.",
    category: "everyday",
    topic: "synthetic current fixture",
    scheduled_at: new Date(Date.now() - 5 * 60000).toISOString(),
    media_json: JSON.stringify(fixtureMedia),
    quality_json: JSON.stringify({
      approval: { kind: "human", reference: "synthetic-only" },
    }),
    status: "approved",
    account_id: fakeAccount,
    campaign_link: null,
  };
  p.content_hash = await contentHash(p.text);
  p.approved_hash = await revisionHash(p);
  posts.push(p);
  await sql(
    `INSERT INTO posts(id,text,category,topic,scheduled_at,media_json,quality_json,status,account_id,content_hash,approved_hash) SELECT json_extract(value,'$.id'),json_extract(value,'$.text'),json_extract(value,'$.category'),json_extract(value,'$.topic'),json_extract(value,'$.scheduled_at'),json_extract(value,'$.media_json'),json_extract(value,'$.quality_json'),json_extract(value,'$.status'),json_extract(value,'$.account_id'),json_extract(value,'$.content_hash'),json_extract(value,'$.approved_hash') FROM json_each(?)`,
    [JSON.stringify(posts)],
  );
  return p.id;
}
async function probe(phase, postId, scenario = "control-active") {
  await sql("UPDATE posts SET next_attempt_at='' WHERE id=?", [postId]);
  await sql(
    "UPDATE provider_health SET checked_at=?,valid=1,incidents_json='[]',max_p99_ms=1,errors=0,sample_count=1 WHERE id=1",
    [new Date().toISOString()],
  );
  config.vars.REHEARSAL_PHASE = phase;
  config.vars.REHEARSAL_RUN_NONCE = randomBytes(16).toString("hex");
  writeFileSync(configPath, JSON.stringify(config, null, 2));
  const output = command(["deploy"]);
  const version = output.match(/Current Version ID:\s*([a-f0-9-]{36})/)?.[1];
  if (!version) throw Error("No deployment version receipt");
  const observation = {
    phase,
    scenario,
    eligibleHistoryRows: scenario.includes("cancelled") ? 0 : 98,
    version,
    startupMs: output.match(/Worker Startup Time:\s*([0-9.]+)\s*ms/)
      ? Number(output.match(/Worker Startup Time:\s*([0-9.]+)\s*ms/)[1])
      : null,
    startedAt: new Date().toISOString(),
    isolation: "dedicated synthetic DB and rejecting transport",
  };
  record.phases.push(observation);
  persist();
  const deadline = Date.now() + 90000;
  while (true) {
    const r = await fetch(origin + "/probe", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + admin,
        "x-rehearsal-phase": phase,
        "x-rehearsal-run-nonce": config.vars.REHEARSAL_RUN_NONCE,
      },
      signal: AbortSignal.timeout(30000),
    });
    const body = await r
      .json()
      .catch(() => ({ error: "non_json_provider_response" }));
    if (
      r.status === 409 &&
      ["version_propagating", "scheduler_phase_reserved"].includes(
        body.error,
      ) &&
      Date.now() < deadline
    ) {
      // Wait only for explicit routing/scheduler preconditions; never retry a failed state transition.
      const delay =
        body.error === "scheduler_phase_reserved"
          ? Math.min(60000, 60000 - (Date.now() % 60000) + 100)
          : 2000;
      await new Promise((resolve) => setTimeout(resolve, delay));
      continue;
    }
    observation.finishedAt = new Date().toISOString();
    observation.httpStatus = r.status;
    observation.result = body;
    persist();
    const expected = phase.endsWith("quota")
      ? 201
      : phase.endsWith("create")
        ? 202
        : phase.endsWith("ready")
          ? 203
          : 200;
    const route = phase.replace("image-", "");
    const proof =
      body.proof?.committedPhase === true &&
      body.syntheticOnly === true &&
      body.account === fakeAccount &&
      body.phase === phase &&
      body.result?.processed === postId &&
      body.result?.busy === false &&
      !body.result?.error &&
      body.ncalls === 1 &&
      Array.isArray(body.calls) &&
      body.calls.length === 1 &&
      body.calls[0]?.route === route &&
      (route !== "quota" || body.quotaFresh === true);
    if (r.status !== expected || body.error || !proof)
      throw Error("Synthetic phase did not match expected transition proof");
    break;
  }
}
async function collectMetricsBeforeCleanup() {
  if (!record.phases.length) return;
  const deadline = Math.min(started + 15 * 60000, Date.now() + 90000);
  while (true) {
    try {
      const query = `query Bench($account: string,$start: string,$end: string,$script: string){viewer{accounts(filter:{accountTag:$account}){workersInvocationsAdaptive(limit:1000,filter:{scriptName:$script,datetime_geq:$start,datetime_leq:$end}){dimensions{datetime scriptVersion httpResponseStatus eventType status}quantiles{cpuTimeP50 cpuTimeP99}sum{requests errors subrequests}}}}}`;

      const response = await fetch(
        "https://api.cloudflare.com/client/v4/graphql",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + credential.token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            query,
            variables: {
              account,
              start: record.startedAt,
              end: new Date().toISOString(),
              script: name,
            },
          }),
          signal: AbortSignal.timeout(15000),
        },
      );
      const result = await response.json();
      if (!response.ok || result.errors) throw Error("metrics_unavailable");
      const rows =
        result.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive;
      if (!Array.isArray(rows)) throw Error("metrics_unavailable");
      record.metrics = rows;
      record.metricsError = false;
      record.phaseMeasurements = record.phases.map((p) => {
        const matching = rows.filter(
          (r) =>
            r.dimensions.scriptVersion === p.version &&
            Number(r.dimensions.httpResponseStatus) === p.httpStatus,
        );
        return {
          phase: p.phase,
          scenario: p.scenario,
          eligibleHistoryRows: p.eligibleHistoryRows,
          version: p.version,
          samples: matching.length,
          maxP99Ms: matching.length
            ? Math.max(...matching.map((r) => r.quantiles.cpuTimeP99)) / 1000
            : null,
          errors: matching.length
            ? matching.reduce((n, r) => n + r.sum.errors, 0)
            : null,
        };
      });
      persist();
      if (
        record.phaseMeasurements.every((p) => p.samples > 0) ||
        Date.now() >= deadline
      )
        break;
    } catch {
      record.metricsError = true;
      if (Date.now() >= deadline) break;
    }
    // Provider-ingestion readiness only. A high CPU result is retained, never retried toward green.
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(10000, Math.max(1, deadline - Date.now()))),
    );
  }
}

try {
  if (
    await cf(
      base + "/workers/scripts/" + name + "/settings",
      "GET",
      undefined,
      true,
    )
  )
    throw Error("Resource name collision");
  const db = await cf(base + "/d1/database", "POST", { name });
  record.databaseId = db.uuid;
  assertOwned();
  persist();
  const subdomain = (await cf(base + "/workers/subdomain")).subdomain;
  origin = "https://" + name + "." + subdomain + ".workers.dev";
  config = {
    name,
    account_id: account,
    main: resolve("tests/workerd/live-rehearsal.ts"),
    compatibility_date: production.compatibility_date,
    workers_dev: true,
    preview_urls: false,
    d1_databases: [
      {
        binding: "DB",
        database_name: name,
        database_id: db.uuid,
        migrations_dir: resolve("migrations"),
      },
    ],
    observability: { enabled: false },
    vars: {
      REHEARSAL: "synthetic-only",
      REHEARSAL_DB_NAME: name,
      REHEARSAL_PHASE: "bootstrap",
      MODE: "LIVE",
      LIVE_PUBLISHING: "true",
      ZERO_COST: "true",
      AI_ENABLED: "false",
      OWNER_LIVE_APPROVAL: "synthetic-only",
      EXPECTED_THREADS_USER_ID: fakeAccount,
      LIVE_CANARY_ACCEPTED: "true",
      PUBLIC_ORIGIN: origin,
    },
  };
  writeFileSync(configPath, JSON.stringify(config, null, 2));
  command(["d1", "migrations", "apply", name, "--remote"]);
  record.workerReserved = true;
  persist();
  command(["deploy"]);
  command(
    ["secret", "bulk"],
    JSON.stringify({ ADMIN_TOKEN: admin, TOKEN_ENCRYPTION_KEY: key }),
  );
  const cases = matchedHistoryDiagnostic
    ? [
        { media: false, cancelled: false, scenario: "control-active-text" },
        {
          media: false,
          cancelled: true,
          scenario: "diagnostic-cancelled-text",
        },
        {
          media: true,
          cancelled: true,
          scenario: "diagnostic-cancelled-image",
        },
        { media: true, cancelled: false, scenario: "control-active-image" },
      ]
    : [
        { media: false, cancelled: false, scenario: "control-active-text" },
        { media: true, cancelled: false, scenario: "control-active-image" },
      ];
  for (const entry of cases) {
    const postId = await seed(entry.media, entry.cancelled);
    for (const phase of ["quota", "create", "ready", "publish"])
      await probe(
        (entry.media ? "image-" : "") + phase,
        postId,
        entry.scenario,
      );
  }
  record.transitionsComplete = true;
} catch (error) {
  record.failure = error instanceof Error ? error.message : "Rehearsal failed";
  process.exitCode = 1;
} finally {
  await collectMetricsBeforeCleanup();
  assertOwned();
  if (record.workerReserved) {
    try {
      await cf(base + "/workers/scripts/" + name, "DELETE", undefined, true);
      record.cleanup.worker = true;
    } catch {
      record.cleanup.worker = false;
    }
  }
  if (record.databaseId) {
    try {
      const db = await cf(base + "/d1/database/" + record.databaseId);
      if (db.name !== name) throw Error("Name mismatch");
      await cf(base + "/d1/database/" + record.databaseId, "DELETE");
      record.cleanup.database = true;
    } catch {
      record.cleanup.database = false;
    }
  }
  record.finishedAt = new Date().toISOString();
  persist();
}

persist();
console.log(
  JSON.stringify({
    kind: record.kind,
    receipt: receiptPath,
    phases: record.phases.map((p) => ({
      phase: p.phase,
      version: p.version,
      httpStatus: p.httpStatus,
    })),
    failure: record.failure ?? null,
    cleanup: record.cleanup,
    metricsAvailable: !!record.metrics?.length,
    liveAccepted: false,
  }),
);
