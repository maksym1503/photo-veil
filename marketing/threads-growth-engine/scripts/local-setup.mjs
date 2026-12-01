import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
if (!existsSync(".dev.vars")) {
  writeFileSync(
    ".dev.vars",
    `# Local-only secrets; ignored by Git. Read ADMIN_TOKEN here to connect dashboard.\nADMIN_TOKEN=${randomBytes(32).toString("base64url")}\nTOKEN_ENCRYPTION_KEY=${randomBytes(32).toString("base64")}\nMODE=REVIEW\nLIVE_PUBLISHING=false\nAI_ENABLED=false\nPUBLIC_ORIGIN=http://localhost:8787\n`,
    { mode: 0o600 },
  );
  console.log(
    "Created ignored local .dev.vars. No external credentials configured.",
  );
} else console.log("Preserved existing .dev.vars.");
