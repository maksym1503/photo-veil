# Growth 2.0 budget: $0 additional recurring cost

The owner has authorized genuinely free dedicated REVIEW resources, not billing enrollment. The deployment defaults to ZERO_COST and blocks paid generation/providers/critic even when old configuration or credentials are populated. ChatGPT/Dot subscription eligibility and usage allowances apply separately; the Worker never reuses a ChatGPT session token and never invokes private endpoints.

| Component | Selected path | Status |
| --- | --- | --- |
| Intelligence | Existing owner's Dot, supported GitHub plugin or JSON/Markdown files | Official capability documented; actual Dot permissions/tasks unverified |
| Execution | Workers Free, five-minute cron, free workers.dev HTTPS | Prepared; CLI logged out, remote acceptance pending |
| Database | Dedicated D1 Free | Local migration/seed tested; remote provisioning pending |
| Media | Six reviewed Worker static assets with gated delivery | No R2 subscription or card needed |
| AI APIs | Disabled, guarded server-side | No paid calls made; no API billing needed |
| Monitoring | Application D1 counters/events and provider's free metrics | Local counters measured; remote CPU/account headroom pending |
| Threads | Existing owner football account, official OAuth/API | Developer/login/permissions pending; no public posting |

See [free operations](FREE-OPERATIONS.md) for official limits and retained measurements. Five-minute cron is288/day; three posts/day initially, explicit maximumfive. Free limits may stop the system, and account-wide usage by other apps must be included. Nothing in this service automatically upgrades a plan or purchases capacity. No subscription creation/update, checkout, R2 provisioning or paid-provider endpoint is called by the zero-cost deployment path.

`cloud-review.mjs` requires positive structured Workers Free subscription evidence and complete results. Unknown/empty evidence fails closed. It also checks dedicated resource identity and existing REVIEW state before any migration/secret replacement. The prepared guard may need adjustment to the actual documented account response after login; no unrecognized response is silently certified free. Existing resource ownership must be established through the local provisioning record. Remote verification is not claimed while access is absent.

Historical v1 paid-adapter code and tests remain for regression coverage; original fixture tests explicitly opt into a nonproduction legacy profile. This is not authorization to enable that profile. Production `.env.example` contains no paid API credentials. Earlier ADR-001 paid pricing and R2 discussion is superseded by ADR-002 for this deployment.
