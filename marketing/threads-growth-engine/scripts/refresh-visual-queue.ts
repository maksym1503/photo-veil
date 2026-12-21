/** Read-only snapshot for the local visual compositor. Credentials remain process-local. */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
const origin = config.vars.PUBLIC_ORIGIN;
const credential = readFileSync(".dev.vars", "utf8").match(
  /^ADMIN_TOKEN=(.+)$/m,
)?.[1];
if (!credential)
  throw Error("Use the existing local ADMIN_TOKEN; never paste it into chat.");
async function get(path: string) {
  const r = await fetch(origin + path, {
    headers: { Authorization: "Bearer " + credential! },
  });
  if (!r.ok) throw Error("Authenticated queue read failed HTTP " + r.status);
  return r.json() as Promise<any>;
}
const s = await get("/api/state");
if (
  !s.accountContext.reviewed ||
  s.connection?.user_id !== s.accountContext.account_id
)
  throw Error("Reviewed connected account required");
const posts = [...s.posts];
let offset = s.postPagination.nextOffset;
while (offset !== null) {
  const p = await get(
    "/api/posts/page?offset=" +
      offset +
      "&generation=" +
      s.accountContext.generation,
  );
  if (p.generation !== s.accountContext.generation)
    throw Error("Account changed while reading queue");
  posts.push(...p.posts);
  offset = p.nextOffset;
}
mkdirSync(".wrangler", { recursive: true });
writeFileSync(
  ".wrangler/visual-audit-current.json",
  JSON.stringify(
    {
      at: new Date().toISOString(),
      identity: { id: s.connection.user_id, username: s.connection.username },
      generation: s.accountContext.generation,
      posts,
    },
    null,
    2,
  ),
  { mode: 0o600 },
);
console.log(
  JSON.stringify({
    readOnly: true,
    posts: posts.length,
    approved: posts.filter((p) => p.status === "approved").length,
    account: s.connection.username,
  }),
);
