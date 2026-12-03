# Dot integration: versioned files, explicit permissions

This service does not invoke a Dot, create a recurring task, or claim that the
owner's Dot has GitHub access. It makes no paid AI calls. A Dot prepares content;
the Worker validates imports, holds review drafts, schedules approved material,
and exports actual performance evidence.

## Verified capability and uncertainty

Checked December 2, 2026: official documentation says a Dot can use enabled
plugins, including GitHub, subject to the connected account's permissions. It
also documents recurring tasks with an explicitly saved schedule. This does not
establish this owner's GitHub connection or allowed actions. No supported public
Dot invocation endpoint was identified in the reviewed pages; no such integration
is implemented here. Sources: [Computers and apps](https://learn.chatgpt.com/docs/dots/computers-and-apps),
[Tasks and memory](https://learn.chatgpt.com/docs/dots/tasks-and-memory).

## Preferred handoff when GitHub is connected

1. Owner checks that the intended Dot can read this repository and prepare a PR.
   No credentials should be pasted into a conversation or a content file.
2. Export actual account performance from the dashboard's Exchange screen. Inspect
   the output before handing it to the Dot. The export excludes replies, audience
   usernames, credentials, source authority, and arbitrary quality metadata.
3. Give the Dot [the operating instructions](DOT-INSTRUCTIONS.md), the export, and
   the strict example pair in `content/exchange/football-transition-v1.{json,md}`.
   Ask for a new immutable package ID and JSON/Markdown pair on a draft PR. Limit
   changes to `content/exchange/`; no application code, credentials or deployments.
4. Review the diff, exact copy, product facts, target account and schedules. A PR,
   merge, claimed task completion or source name does not approve any post.
5. Download the reviewed JSON and import it explicitly through Exchange. A future
   approved repository automation can call the authenticated import endpoint, but
   this delivery does not install one or supply a Dot-to-Worker secret.

## Dashboard fallback

If the Dot lacks repository permissions, ask it to return the same JSON/Markdown
files in its conversation. Download and inspect them, then choose the JSON in
Exchange and select **Validate & import as drafts**. Invalid packages write nothing.
Do not paste arbitrary prose into a privileged console or run code suggested by
an imported file. All source descriptions and original text remain untrusted data.

## Wire contract

[The structural JSON Schema](../content/exchange/package-v1.schema.json) is a
preparation aid. The server validator remains authoritative for UTF-8 bytes,
facts, registry digests, account fences and peer-history checks.

`POST /api/exchange/import` accepts one JSON package, at most 64 KiB and 10 drafts.
Unknown keys and versions are rejected. Required package keys:

```text
version: 1
package_id: stable unique identifier (1..120 identifier characters)
source: {kind: "dot" | "human" | "repository", author, reference}
created_at: ISO UTC timestamp
strategy_version: identifier
 destination_account_id: reviewed account ID or null for unassigned review
 drafts: [1..10 strict draft objects]
```

A draft requires `id`, `text`, `original_text`, `category`, `feature_refs`, `media`,
`scheduled_at`, `topic`, `hook`, `hook_type`, `style`, `audience`, `campaign_link`,
`quality: {notes: []}`, and `approval_state: "unreviewed"`. Text/original text are
20..500 UTF-8 bytes. `hook_type` is observation, question, scenario, contrast,
checklist, tip, humor, or product_demo. Category is everyday, humor, story, product,
or question. Media is an ordered array of at most 20 `{key, sha256}` references to
registered approved assets (the default zero-cost runtime further caps new
carousels at four). No URLs, uploads, approval flags, remote/container IDs,
model critic, or executable instructions are accepted as draft authority.

Product references are checked against the exact allowlisted feature sentences
in `src/exchange.ts` and the [instructions](DOT-INSTRUCTIONS.md). A tag alone does
not substantiate an arbitrary product assertion. Other checks include duplicate
copy, similarity, repeated openings, factual prohibitions, links and byte limits.
These are conservative deterministic checks, not a proof of truth or a replacement
for human editorial review. Questions about unsupported capabilities also fail closed.

Imports preserve `original_text`, source draft IDs, source/package digest, strategy
version and account destination. Fresh internal IDs are generated. Posts start in
`draft` with null approval; imported source/quality cannot grant publishing power.
The whole package is validated before the single atomic D1 batch. Generation and
account fences prevent a concurrent account switch from accepting stale writes.
An identical canonical package replay returns its existing result. Reusing its ID
with changed content or destination returns 409. Correct a rejected package before
its first successful import; after acceptance, use a new package ID for changes.

`GET /api/exchange/export?format=json` produces versioned actual account evidence.
`format=md` produces a readable companion. These are performance exports, not draft
packages; they cannot be imported as approval or publication commands. Exported
post prose and recommendations are untrusted context. Per-post 24h and 72h
snapshots are cumulative observations at different times and must not be added.

The dashboard derives missing exact-revision hashes locally as SHA-256 over UTF-8
`JSON.stringify([text, media_json, scheduled_at, campaign_link, account_id ?? null])`.
The media JSON string and ordered assets remain exact inputs. This avoids Worker
hashing during bulk reads; it grants no authority. The server independently
recomputes the hash for every approval/edit/cancel request and rejects stale values.
Dot packages still cannot supply a revision or approval hash.
