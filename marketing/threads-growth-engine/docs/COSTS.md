# Growth 2.0 budget: $0 additional recurring cost

The owner has authorized genuinely free dedicated REVIEW resources, not billing enrollment. The deployment defaults to ZERO_COST and blocks paid generation/providers/critic even when old configuration or credentials are populated. ChatGPT/Dot subscription eligibility and usage allowances apply separately; the Worker never reuses a ChatGPT session token and never invokes private endpoints.

| Component    | Selected path                                                        | Status                                                                  |
| ------------ | -------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Intelligence | Existing owner's Dot, supported GitHub plugin or JSON/Markdown files | Official capability documented; actual Dot permissions/tasks unverified |
| Execution    | Workers Free, five-minute cron, free workers.dev HTTPS               | Deployed paused REVIEW; owner-confirmed Free plans; Workers Free rechecked in authenticated dashboard      |
| Database     | Dedicated D1 Free                                                    | Dedicated remote database; eight additive migrations; 98 source drafts reviewed individually      |
| Media        | Six reviewed Worker static assets with gated delivery                | No R2 subscription or card needed                                       |
| AI APIs      | Disabled, guarded server-side                                        | No paid calls made; no API billing needed                               |
| Monitoring   | Application D1 counters/events and a dedicated account Analytics Read-only token           | Actual remote GraphQL CPU/error telemetry; see remote acceptance        |
| Threads      | Existing owner football account, official OAuth/API                  | Official account/token/grants verified; introduction published once, unattended release still guarded                  |

See [free operations](FREE-OPERATIONS.md) for official limits and retained measurements. Five-minute cron is288/day; three posts/day; five requires separate explicit owner authorization and a reviewed policy change. Free limits may stop the system, and account-wide usage by other apps must be included. Nothing in this service automatically upgrades a plan or purchases capacity. No subscription creation/update, checkout, R2 provisioning or paid-provider endpoint is called by the zero-cost deployment path.

`cloud-review.mjs` requires recognized complete Workers Free subscription evidence or recent account-bound owner dashboard evidence. Restricted OAuth cannot read subscriptions; it does not request billing-write. Explicit paid-plan evidence rejects the owner-attestation fallback regardless of price. Dedicated resource identity and existing REVIEW state are checked before migrations/secrets/deploy. Read [actual acceptance](CLOUD-REVIEW-ACCEPTANCE.md) for evidence provenance and measured limits.

Historical v1 paid-adapter code and tests remain for regression coverage; original fixture tests explicitly opt into a nonproduction legacy profile. This is not authorization to enable that profile. Production `.env.example` contains no paid API credentials. Earlier ADR-001 paid pricing and R2 discussion is superseded by ADR-002 for this deployment.
