// Real workerd receiver semantics + an unauthenticated official Meta request. No owner credentials.
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
mkdirSync(".wrangler", { recursive: true });
const config = ".wrangler/meta-workerd-check.json";
writeFileSync(
  config,
  JSON.stringify({
    name: "local-meta-receiver-check",
    main: fileURLToPath(
      new URL("../tests/workerd/meta-fetch.ts", import.meta.url),
    ),
    compatibility_date: "2026-11-30",
  }),
);
const child = spawn(
  "npx",
  [
    "wrangler",
    "dev",
    "--local",
    "--config",
    config,
    "--port",
    "8799",
    "--inspector-port",
    "9249",
  ],
  {
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  },
);
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Local workerd readiness deadline exceeded")),
      20000,
    );
    const ready = (chunk) => {
      if (chunk.toString().includes("Ready on http://")) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on("data", ready);
    child.stderr.on("data", ready);
    child.once("error", () => {
      clearTimeout(timer);
      reject(Error("Local workerd could not start"));
    });
    child.once("exit", () => {
      clearTimeout(timer);
      reject(Error("Local workerd exited before readiness"));
    });
  });
  const response = await fetch("http://localhost:8799/", {
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json();
  if (
    !response.ok ||
    result.negativeControl !== "illegal_invocation" ||
    result.fixedHttp !== 400 ||
    result.realAccountVerified !== false
  )
    throw Error("Native fetch receiver regression failed");
  writeFileSync(
    ".wrangler/meta-workerd-result.json",
    JSON.stringify({ at: new Date().toISOString(), ...result }, null, 2),
  );
  console.log(JSON.stringify(result));
} finally {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {}
}
