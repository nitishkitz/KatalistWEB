# Magic Box capability audit — 2026-10-16

Local configured model: `sarvam-105b-conversations`, V1 chat completions. A synthetic READY request returned HTTP200 with text. No user data was sent. The existing agent supports text/tool-calling; no model migration performed.

| Capability | Evidence / release state |
|---|---|
| Text discussion and task tools | Existing integration and synthetic text probe. Real task facts remain scoped to authenticated Workspace tools. |
| Thought preparation | New proposed-title/description endpoint; user edits and Toss required. Bounded input/output, no provider write action. |
| Task creation | Existing coey_create_things: atomic up to25 items, per-user idempotency receipt. Description and uploads are separate authorized enrichments; warnings cannot turn successful creation into a retry-create. |
| Flight quote provider | No integration/contract/API proven. Disabled; no inventory/prices fabricated. |
| Web search | No integration proven. Disabled. |
| Reference images | Wikimedia Commons API proven by real synthetic request: four attributed thumbnails, exact Commons/thumbnail/Creative Commons hosts, bounded metadata, explicit public query. Browser rendered Bengaluru references. Not flight evidence. |
| Image generation | No integration proven. Disabled. Indus UI is not proof of access through this model/API. |
| Image understanding | Current configured text model has no image attachment reader in this code. Disabled. |
| Files | Existing task upload/signing works. Explicit reading supports TXT, CSV, Markdown and JSON up to 1MB, bounded to 6,000 characters per file and three sources per request. Partial coverage is labeled; PDF and image understanding remain disabled. Selected originals can upload after task creation; failures are shown separately. |
| Conversation persistence | Session-memory recovery available; durable server storage requires additive migration + activation. No claim of cross-refresh/cross-device history until that gate passes. |

Official docs rechecked: https://docs.sarvam.ai/api/api-guides-tutorials/chat-completion/overview and https://docs.sarvam.ai/api/api-guides-tutorials/chat-completion/responses-api . V2/image support is account/model dependent and is not enabled based on docs alone.

Provider policies: preparation maximum20000ms, output1600 tokens; existing assistant stream remains30000ms; history validator bounds32 messages of1200 characters. No unbounded provider loop or autonomous booking. New provider adapters have no limits configured because they remain disabled; configure limits before activation.

Schema findings: description_document is separate from notes JSON. New thoughts use existing create receipt then authorized description save and selected file upload. Existing receipt does not bind payload hashes or expose read-only receipt lookup; planned additive wrapper must address that before durable multi-device commit claims. No production schema changed by this audit.
