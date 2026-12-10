// Temporary, isolated native Worker/D1 CPU rehearsal. No real Meta transport or credentials.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import {
  certifyDashboardPlanEvidence,
  parseWranglerConfig,
} from "./deployment-guards.mjs";
import { sharedCoverage, periodicCoverage } from "./rehearsal-evidence.mjs";
import { representativeInventory } from "./representative-inventory.mjs";
import {
  EDITORIAL_TEXT_CORPUS,
  EDITORIAL_CORPUS_SHA256,
} from "../src/editorial-corpus.ts";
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
const durableRunnerFeasibility = process.argv.includes(
  "--durable-runner-feasibility",
);
const inventoryMode = process.argv.includes("--representative-inventory");
if (
  inventoryMode &&
  (durableRunnerFeasibility ||
    process.argv.includes("--matched-history-diagnostic"))
)
  throw Error("Representative inventory requires ordinary cold Worker mode");
const inventorySource = inventoryMode
  ? JSON.parse(readFileSync("content/launch-review.json", "utf8"))
  : null;
const inventory = inventoryMode
  ? representativeInventory(inventorySource, EDITORIAL_TEXT_CORPUS[0])
  : null;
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
  durableRunnerFeasibility,
  representativeInventory: inventoryMode,
  editorialCorpusSha256: inventoryMode ? EDITORIAL_CORPUS_SHA256 : null,
  inventorySourceSha256: inventoryMode
    ? createHash("sha256")
        .update(readFileSync("content/launch-review.json"))
        .digest("hex")
    : null,
  inventoryDistribution: inventory?.distribution ?? null,
  cpuAttribution: durableRunnerFeasibility
    ? "warm shared-version aggregate; per-phase CPU unavailable"
    : "cold phase-version observations",
  durableNamespaceId: null,
  historyDatasetSha256: createHash("sha256")
    .update(
      (inventory ? inventory.histories.map((h) => h.text) : historyTexts).join(
        "\n",
      ),
    )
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
        ...(durableRunnerFeasibility
          ? [readFileSync("tests/workerd/durable-rehearsal.ts", "utf8")]
          : []),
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
function command(args, input, cleanup = false) {
  if (
    cleanup &&
    (!durableRunnerFeasibility ||
      config?.durable_objects ||
      config?.exports?.SyntheticRehearsalRunner?.state !== "deleted")
  )
    throw Error("Cleanup command guard failed");
  if (!cleanup && Date.now() - started > 15 * 60000)
    throw Error("Rehearsal lifetime exceeded");
  try {
    return execFileSync("npx", ["wrangler", ...args, "--config", configPath], {
      input,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
      timeout: cleanup
        ? 120000
        : Math.max(1, 15 * 60000 - (Date.now() - started)),
      killSignal: "SIGTERM",
    });
  } catch {
    throw Error("Wrangler rehearsal " + args[0] + " failed; output withheld");
  }
}
let config, origin;
async function namespaces() {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const result = await cf(
      base + "/workers/durable_objects/namespaces?per_page=100&page=" + page,
    );
    if (!Array.isArray(result)) throw Error("Namespace listing malformed");
    all.push(...result);
    if (result.length < 100) return all;
  }
  throw Error("Namespace listing truncated");
}
async function discoverNamespace() {
  assertOwned();
  const candidates = (await namespaces()).filter(
    (n) => n.script === name && n.class === "SyntheticRehearsalRunner",
  );
  if (candidates.length !== 1 || !/^[a-f0-9]{32}$/.test(candidates[0].id))
    throw Error("Owned namespace not verified");
  record.durableNamespaceId = candidates[0].id;
  persist();
}
async function deleteNamespace() {
  assertOwned();
  // Discover even after a partially successful first deploy. Never tombstone another script/class.
  const current = (await namespaces()).filter(
    (n) => n.script === name && n.class === "SyntheticRehearsalRunner",
  );
  if (!current.length) {
    if (record.durableNamespaceId)
      throw Error("Namespace disappeared without owned tombstone");
    return;
  }
  if (
    current.length !== 1 ||
    (record.durableNamespaceId && current[0].id !== record.durableNamespaceId)
  )
    throw Error("Namespace ownership mismatch");
  record.durableNamespaceId = current[0].id;
  persist();
  const cleanupEntry = directory + "-cleanup.ts";
  writeFileSync(
    cleanupEntry,
    "export default { fetch(){return new Response('synthetic runner removed',{status:410});} };\n",
  );
  config.main = resolve(cleanupEntry);
  delete config.durable_objects;
  config.exports = {
    SyntheticRehearsalRunner: { type: "durable-object", state: "deleted" },
  };
  writeFileSync(configPath, JSON.stringify(config, null, 2));
  command(["deploy"], undefined, true);
  const remaining = await namespaces();
  if (
    remaining.some(
      (n) =>
        n.id === record.durableNamespaceId ||
        (n.script === name && n.class === "SyntheticRehearsalRunner"),
    )
  )
    throw Error("Namespace deletion not verified");
}

async function seed(media, cancelled = false, unprimed = false) {
  const representative = inventoryMode
    ? representativeInventory(
        inventorySource,
        EDITORIAL_TEXT_CORPUS[0],
        unprimed,
      )
    : null;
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
    const reference = representative?.histories[i];
    const text = reference?.text ?? historyTexts[i];
    posts.push({
      id: "synthetic-history-" + String(i).padStart(3, "0"),
      text,
      category: reference?.category ?? "everyday",
      topic: "synthetic fixture",
      scheduled_at: new Date(
        reference?.status === "published"
          ? Date.now() - 86400000
          : Date.now() + 86400000 + i * 60000,
      ).toISOString(),
      media_json: "[]",
      quality_json: "{}",
      status: reference?.status ?? (cancelled ? "cancelled" : "draft"),
      remote_id:
        reference?.status === "published" ? "synthetic-previous-intro" : null,
      published_at:
        reference?.status === "published"
          ? new Date(Date.now() - 86400000).toISOString()
          : null,
      account_id: fakeAccount,
      content_hash: await contentHash(text),
      approved_hash: null,
    });
  }
  const p = {
    id: media ? "synthetic-cpu-image" : "synthetic-cpu-text",
    text:
      representative?.candidate.text ??
      "Before sharing a kitchen photo, move the paperwork off the counter.",
    category: representative?.candidate.category ?? "everyday",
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
  if (representative)
    for (const h of posts.filter((h) => h.status === "approved"))
      h.approved_hash = await revisionHash(h);
  await sql(
    `INSERT INTO posts(id,text,category,topic,scheduled_at,media_json,quality_json,status,account_id,content_hash,approved_hash,remote_id,published_at) SELECT json_extract(value,'$.id'),json_extract(value,'$.text'),json_extract(value,'$.category'),json_extract(value,'$.topic'),json_extract(value,'$.scheduled_at'),json_extract(value,'$.media_json'),json_extract(value,'$.quality_json'),json_extract(value,'$.status'),json_extract(value,'$.account_id'),json_extract(value,'$.content_hash'),json_extract(value,'$.approved_hash'),json_extract(value,'$.remote_id'),json_extract(value,'$.published_at') FROM json_each(?)`,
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
  let output = "";
  if (!durableRunnerFeasibility) {
    config.vars.REHEARSAL_PHASE = phase;
    config.vars.REHEARSAL_RUN_NONCE = randomBytes(16).toString("hex");
    writeFileSync(configPath, JSON.stringify(config, null, 2));
    output = command(["deploy"]);
  }
  const version = durableRunnerFeasibility
    ? record.sharedVersion
    : output.match(/Current Version ID:\s*([a-f0-9-]{36})/)?.[1];
  if (!version) throw Error("No deployment version receipt");
  const scenarioInventory = inventoryMode
    ? representativeInventory(
        inventorySource,
        EDITORIAL_TEXT_CORPUS[0],
        scenario.includes("unprimed"),
      )
    : null;
  const observation = {
    phase,
    candidateTextSha256: scenarioInventory
      ? createHash("sha256")
          .update(scenarioInventory.candidate.text)
          .digest("hex")
      : null,
    scenarioHistorySha256: scenarioInventory
      ? createHash("sha256")
          .update(scenarioInventory.histories.map((h) => h.text).join("\n"))
          .digest("hex")
      : null,
    scenario,
    eligibleHistoryRows: inventoryMode
      ? 84
      : scenario.includes("cancelled")
        ? 0
        : 98,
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
      if (durableRunnerFeasibility) {
        const matching = rows.filter(
          (r) => r.dimensions.scriptVersion === record.sharedVersion,
        );
        record.callerCoverage = sharedCoverage(
          matching,
          record.sharedVersion,
          record.phases.at(-1),
          "worker",
        );
        record.callerAggregate = {
          version: record.sharedVersion,
          samples: matching.length,
          maxP99Ms: matching.length
            ? Math.max(...matching.map((r) => r.quantiles.cpuTimeP99)) / 1000
            : null,
          errors: matching.length
            ? matching.reduce((n, r) => n + r.sum.errors, 0)
            : null,
          attribution:
            "shared version aggregate; includes rejected readiness probes; per-phase CPU unavailable",
        };
      }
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
          samples: durableRunnerFeasibility ? 0 : matching.length,
          maxP99Ms: durableRunnerFeasibility
            ? null
            : matching.length
              ? Math.max(...matching.map((r) => r.quantiles.cpuTimeP99)) / 1000
              : null,
          errors: durableRunnerFeasibility
            ? null
            : matching.length
              ? matching.reduce((n, r) => n + r.sum.errors, 0)
              : null,
        };
      });
      persist();
      if (
        (durableRunnerFeasibility
          ? record.callerCoverage?.complete === true
          : record.phaseMeasurements.every((p) => p.samples > 0)) ||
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

async function collectDurableMetricsBeforeCleanup() {
  if (
    !durableRunnerFeasibility ||
    !record.durableNamespaceId ||
    !record.phases.length
  )
    return;
  const deadline = Math.min(started + 14 * 60000, Date.now() + 90000);
  while (true) {
    try {
      const filter = `namespaceId:${JSON.stringify(record.durableNamespaceId)},datetime_geq:${JSON.stringify(record.startedAt)},datetime_leq:${JSON.stringify(new Date().toISOString())}`;
      const query = `{viewer{accounts(filter:{accountTag:${JSON.stringify(account)}}){ invocations:durableObjectsInvocationsAdaptiveGroups(limit:1000,filter:{${filter}}){dimensions{datetime namespaceId scriptName scriptVersion status type} quantiles{cpuTimeP99} sum{requests errors wallTime}} periodic:durableObjectsPeriodicGroups(limit:1000,filter:{${filter}}){dimensions{datetime namespaceId objectId} sum{cpuTime activeTime duration rowsRead rowsWritten exceededCpuErrors exceededMemoryErrors fatalInternalErrors}}}}}`;
      const response = await fetch(
        "https://api.cloudflare.com/client/v4/graphql",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + credential.token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ query }),
          signal: AbortSignal.timeout(15000),
        },
      );
      const body = await response.json();
      if (!response.ok || body.errors)
        throw Error("durable_metrics_unavailable");
      const data = body.data?.viewer?.accounts?.[0];
      if (
        !Array.isArray(data?.invocations) ||
        !Array.isArray(data?.periodic) ||
        data.invocations.length >= 1000 ||
        data.periodic.length >= 1000
      )
        throw Error("durable_metrics_malformed");
      record.durableMetrics = data;
      record.durableMetricsError = false;
      const matching = data.invocations.filter(
        (r) =>
          r.dimensions.namespaceId === record.durableNamespaceId &&
          r.dimensions.scriptName === name &&
          r.dimensions.scriptVersion === record.sharedVersion,
      );
      record.durableCoverage = sharedCoverage(
        matching,
        record.sharedVersion,
        record.phases.at(-1),
        "durable",
      );
      record.durableAggregate = {
        version: record.sharedVersion,
        samples: matching.length,
        maxP99Ms: matching.length
          ? Math.max(...matching.map((r) => r.quantiles.cpuTimeP99)) / 1000
          : null,
        errors: matching.length
          ? matching.reduce((n, r) => n + r.sum.errors, 0)
          : null,
        attribution: "warm/shared-version aggregate; per-phase CPU unavailable",
      };
      record.durablePhaseMeasurements = record.phases.map((p) => ({
        phase: p.phase,
        version: p.version,
        samples: 0,
        maxP99Ms: null,
        errors: null,
        reason:
          "shared deployment aggregate cannot be assigned to an individual phase",
      }));
      record.durableUsage = {
        durationGBSeconds: data.periodic.length
          ? data.periodic.reduce((n, r) => n + r.sum.duration, 0)
          : null,
        rowsRead: data.periodic.length
          ? data.periodic.reduce((n, r) => n + r.sum.rowsRead, 0)
          : null,
        rowsWritten: data.periodic.length
          ? data.periodic.reduce((n, r) => n + r.sum.rowsWritten, 0)
          : null,
        source:
          "official GraphQL namespace observations; missing is unavailable, not zero",
        cpuUnits: "microseconds converted to milliseconds for invocation p99",
        durationUnits: "GB*s per provider schema",
      };
      persist();
      record.durableUsage.coverageComplete =
        record.durableCoverage.complete &&
        periodicCoverage(data.periodic, record.phases.at(-1));
      persist();
      if (record.durableUsage.coverageComplete) break;
    } catch {
      record.durableMetricsError = true;
      persist();
    }
    if (Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 3000));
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
    main: resolve(
      durableRunnerFeasibility
        ? "tests/workerd/durable-rehearsal.ts"
        : "tests/workerd/live-rehearsal.ts",
    ),
    ...(durableRunnerFeasibility
      ? {
          durable_objects: {
            bindings: [
              {
                name: "INTERNAL_RUNNER",
                class_name: "SyntheticRehearsalRunner",
              },
            ],
          },
          exports: {
            SyntheticRehearsalRunner: {
              type: "durable-object",
              storage: "sqlite",
            },
          },
        }
      : {}),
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
      REHEARSAL_PHASE: durableRunnerFeasibility ? "quota" : "bootstrap",
      ...(durableRunnerFeasibility
        ? { REHEARSAL_RUN_NONCE: randomBytes(16).toString("hex") }
        : {}),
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
  const bootstrap = command(["deploy"]);
  if (durableRunnerFeasibility) {
    record.sharedVersion = bootstrap.match(
      /Current Version ID:\s*([a-f0-9-]{36})/,
    )?.[1];
    if (!record.sharedVersion)
      throw Error("No shared deployment version receipt");
    record.sharedStartupMs = Number(
      bootstrap.match(/Worker Startup Time:\s*([0-9.]+)\s*ms/)?.[1] ?? NaN,
    );
    await discoverNamespace();
  }
  command(
    ["secret", "bulk"],
    JSON.stringify({ ADMIN_TOKEN: admin, TOKEN_ENCRYPTION_KEY: key }),
  );
  if (durableRunnerFeasibility) {
    config.vars.REHEARSAL_RUN_NONCE = randomBytes(16).toString("hex");
    writeFileSync(configPath, JSON.stringify(config, null, 2));
    const final = command(["deploy"]);
    record.sharedVersion = final.match(
      /Current Version ID:\s*([a-f0-9-]{36})/,
    )?.[1];
    if (!record.sharedVersion)
      throw Error("No final shared deployment version receipt");
    record.sharedStartupMs = Number(
      final.match(/Worker Startup Time:\s*([0-9.]+)\s*ms/)?.[1] ?? NaN,
    );
    persist();
  }
  const cases = inventoryMode
    ? [
        {
          media: false,
          cancelled: false,
          unprimed: false,
          scenario: "representative-known-text",
        },
        {
          media: false,
          cancelled: false,
          unprimed: true,
          scenario: "representative-unprimed-text",
        },
        {
          media: true,
          cancelled: false,
          unprimed: true,
          scenario: "representative-unprimed-image",
        },
        {
          media: true,
          cancelled: false,
          unprimed: false,
          scenario: "representative-known-image",
        },
      ]
    : matchedHistoryDiagnostic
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
    const postId = await seed(
      entry.media,
      entry.cancelled,
      entry.unprimed ?? false,
    );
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
  await collectDurableMetricsBeforeCleanup();
  assertOwned();
  if (record.workerReserved && durableRunnerFeasibility) {
    try {
      await deleteNamespace();
      record.cleanup.durableNamespace = true;
    } catch {
      record.cleanup.durableNamespace = false;
      process.exitCode = 1;
    }
  }
  if (
    record.workerReserved &&
    (!durableRunnerFeasibility || record.cleanup.durableNamespace)
  ) {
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
