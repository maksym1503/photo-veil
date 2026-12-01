# Costs and credentials

No paid services, credits, registrations or remote resources were activated. Account plans and model availability must be checked before activation; these are planning inputs, not an invoice or promise of a free service.

| Component | Need | Control |
| --- | --- | --- |
| Cloudflare Workers | Dedicated service; Free may suffice for small request/CPU load, Paid currently starts at $5/month | Provider budgets/alerts; deployment remains owner-gated |
| D1 | Persistent queue and aggregate data | Included allowance then row/storage charges; inspect actual provider dashboard |
| R2 Standard | Six approved images initially about 4 MB, private bucket | Storage/operations charges; no public bucket or uncontrolled uploads |
| Meta | Owner's developer app and Threads account, approved tester/permissions | Official API publishing quota and app rate limits; no unofficial automation |
| Runtime LLM | Owner-approved OpenAI or Anthropic account/key | Default disabled; configurable monthly max $0–$100, default $10; daily max 1/10 of monthly cap |
| Apple | Existing App Store Connect access only if authorized | No new app SDK/account or customer-level data; aggregate exports |
| Notifications | Optional existing approved HTTPS receiver | Empty by default; only identifiers/error codes sent |

Provider evaluation: OpenAI Responses supports structured JSON, token usage and disabled response storage, making it the default code path for candidate generation. Anthropic Messages supports equivalent short generation and usage, so it is the second adapter; JSON is explicitly requested and parsed/validated. Neither is silently used or free through an interactive Codex subscription. Model availability/quality and current price must be validated in the owner's API account. A single priced deployment model is selectable in settings; arbitrary models cannot bypass the budget.

Prices are in integer USD microdollars: $1 = 1,000,000 micros. For each million model tokens, set `AI_INPUT_MICROS_PER_MILLION` and `AI_OUTPUT_MICROS_PER_MILLION` from the exact selected model's current rates. Zero/unconfigured prices block calls. Cached tokens are conservatively charged at normal input price; no cache/tool/image generation charges are enabled. Requests cap output at 1,800 tokens; input bytes plus framing allowance conservatively bound input tokens. A reservation must cover that bound. The default 100,000-micro reservation is $0.10 and may require adjustment for a more expensive model or long history.

Each generated slot costs one request containing three candidates; 7/day means approximately 210 candidate requests/month, plus optional reply suggestions. Actual cost formula is `(input_tokens*input_rate + output_tokens*output_rate)/1,000,000` micros. A hypothetical 2,000-input/500-output request at $1/$5 per million costs $0.0045, or about $0.95 for 210 requests; **this example is not an asserted current model price**. Failed/unknown outcomes retain the full reservation. Atomic SQL enforces current pause, monthly budget and daily 10% cap before egress. Reported usage settles known calls. Unknown usage blocks spending conservatively; reconcile against provider billing before releasing reservations. Configured prices must remain accurate; provider billing/budgets are the final account-level backstop.

Cloud costs are separate from AI reservations. External users can create invocation/storage costs even with publishing paused; configure Cloudflare's own limits. Current documentation consulted December 1, 2026: [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/), [R2](https://developers.cloudflare.com/r2/pricing/), [OpenAI](https://developers.openai.com/api/docs/pricing), [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing). Recheck at activation.
