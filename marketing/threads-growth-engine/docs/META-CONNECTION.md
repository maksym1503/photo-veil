# Existing Threads account connection and first publication

Status: official integration implemented and mock-tested; no Meta developer app, account identity or live API response is connected in this session. Keep the owner's existing football-news Threads account. No profile edits, post deletion, new Threads account or unsolicited replies are part of setup.

1. Sign in at https://developers.facebook.com/apps/ with the owner's existing Meta account. Choose/create the authorized application with the Threads API use case. No paid provider registration or new consumer account is needed. Owner login and app/tester consent cannot be performed without the owner's session.
2. In Threads API use-case settings, register the secured review host's exact `/oauth/callback` HTTPS URI. Store Threads App ID and secret through supported Wrangler configuration/secrets; never paste passwords, access tokens or app secrets in chat. Prepared privacy/deletion notices are served from `/privacy` and `/data-deletion`; owner must review those notices before app registration.
3. Add the existing Threads profile as a tester if required and accept the invitation while logged into that profile. Request only `threads_basic`, `threads_content_publish`, `threads_read_replies`, `threads_manage_insights`. No reply publishing or profile/post deletion scopes are needed. Advanced access/app review may be required beyond approved testers.
4. Settings → Connect Threads opens official OAuth. The callback validates session-bound, expiring, one-use state and its account generation; it saves encrypted **pending** credentials. It does not activate the account or publish. Requested scope names are displayed as requested; they are not falsely reported as verified grants.
5. Review the actual returned username and immutable account ID in Settings and confirm the identity. Read-only `/me` has already been checked during OAuth. Remain paused. Validate a real insights/read-reply response for this owned account once authorized; permission errors remain explicit rather than simulated success.
6. Choose the actual launch date and preview the three-per-day schedule. Apply rebasing only after identity review. Every draft remains unapproved. No old football post is imported, deleted, edited or attributed to the new strategy; historical account snapshots are preserved separately.

Switching accounts is explicit, paused and generation-fenced. It clears credentials/pending OAuth and pending approval authority, retains account-owned content/analytics, and refuses while a publication is in flight or ambiguous. Disconnect increments the generation too, so an old callback cannot reconnect itself. Published/ambiguous/container-bearing records cannot be relabeled. Historical exports can be requested for an explicit prior account ID; never reuse an old post ID under a new account.

Proposed first post (text-only, no link):

> A small change of pace here: along with the things we follow, I’ll be sharing useful ways to be more intentional with the photos we post. First habit: check the corners. The shipping label, name badge, and open laptop rarely asked to join the picture.

This is a proposal, not publication approval. Before publishing, show the owner the exact connected account/ID, complete saved text, any media, future Eastern/UTC time and link destination (none here). Obtain explicit approval of that exact revision. Real publication additionally needs the separate live deployment gates; the owner has not enabled them. After one official API publication, retain actual remote ID/permalink/account identity and available insights. Do not retry an uncertain final request. Do not activate automatic approval based on this single-post consent. Zero-cost operation uses human-reviewed queued content; the old paid model-critic policy is disabled. A future bounded zero-cost approval policy needs separate documented owner consent.

## Deployed REVIEW setup values (December 3)

| Meta setting                   | Exact value                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| Valid OAuth redirect URI       | `https://vail-threads-growth-review.veil-38f.workers.dev/oauth/callback`             |
| App website                    | `https://vail-threads-growth-review.veil-38f.workers.dev`                            |
| Privacy policy URL             | `https://vail-threads-growth-review.veil-38f.workers.dev/privacy`                    |
| Data deletion instructions URL | `https://vail-threads-growth-review.veil-38f.workers.dev/data-deletion`              |
| Requested scopes               | `threads_basic,threads_content_publish,threads_read_replies,threads_manage_insights` |

Use the existing profile and its tester invitation. Meta's actual **Threads App ID/secret** are distinct from a generic Meta app's values. Store them locally through interactive supported secret commands; enter the values only into those terminal prompts, never chat or shell arguments/history:

```sh
npx wrangler secret put THREADS_APP_ID
npx wrangler secret put THREADS_APP_SECRET
```

Run from this marketing directory with the deployed dedicated config. These commands do not enable live publication. Settings → Connect Threads then creates the official authorization URL and HttpOnly session cookie. Initial zero-cost connection does **not** require guessing an immutable account ID: returned identity stays pending until founder confirmation. Missing app ID/secret/redirect fails before OAuth state creation. The legacy nonzero-cost profile still requires its expected account ID. Explicit pending identity confirmation does not unpause or enable live deployment gates.

Official authentication documentation rechecked December3: [Meta access tokens and permissions](https://developers.facebook.com/documentation/threads/get-started/get-access-tokens-and-permissions). Authorization uses `https://threads.com/oauth/authorize`; server code exchange uses `https://graph.threads.com/oauth/access_token`. The redirect must exactly match, including any trailing slash. Our state is mandatory, generation/session-bound, expires after10minutes and is one-use, even though Meta describes state as optional.

No Meta developer credentials or browser session were available to this implementation. The application cannot generate a valid owner authorization URL until the actual Threads App ID is supplied. The exact unavoidable next owner action is sign in to [Meta apps](https://developers.facebook.com/apps/), select/create the authorized Threads use-case app, register the values above and accept the existing profile's tester/permission consent. No guessed client ID or simulated identity is used. App registration/privacy-notice review must precede connecting. First publication and autonomous activation remain separate explicit approvals.
