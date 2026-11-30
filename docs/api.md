# ContextAI HTTP API

All paths are relative to the application origin. JSON requests use `Content-Type: application/json`. For the demonstration, call `GET /api/workspace` first and retain its anonymous HTTP-only cookie. For verified accounts, use the same workspace endpoints under `/api/private/` with the Supabase session cookie. The server resolves workspace scope from the verified account. No client-supplied workspace ID is accepted.

| Method | Path | Input | Success |
| --- | --- | --- | --- |
| GET | `/api/workspace` | — | Mode, settings, documents, inbox, and latest thread. Creates a workspace when there is no current session. |
| GET | `/api/conversations` | — | Conversation summaries, newest activity first. |
| POST | `/api/conversations` | — | `201` with the new empty thread. |
| GET | `/api/conversations/{id}` | — | Thread with messages, citation snapshots, and activity events. |
| POST | `/api/conversations/{id}/reply` | `{"content":"..."}` | NDJSON stream. Open threads receive an agent reply. Threads waiting for or receiving human support persist only the visitor message. |
| POST | `/api/conversations/{id}/operator-reply` | `{"content":"..."}` | Updated thread. Accepts a thread in human support or claims a waiting thread before saving the reply. |
| PATCH | `/api/conversations/{id}/status` | `{"status":"waiting"}` | Updated thread. Also accepts `open`, `handling`, and `resolved` according to the transition rules. |
| PATCH | `/api/conversations/{id}/archive` | `{"archived":true}` | Archives a resolved conversation. Set `false` to restore. Repeating the same request preserves a single transition event. |
| GET | `/api/documents` | — | Indexed document records, including passage counts. |
| POST | `/api/documents` | Multipart part `file` | `201` with the indexed document. |
| GET | `/api/documents/{id}` | — | Document metadata and indexed passages with page numbers where available. |
| DELETE | `/api/documents/{id}` | — | `204`. Removes the document and its indexed passages from future retrieval. |
| GET | `/api/settings` | — | Current agent settings. |
| PUT | `/api/settings` | `{"name":"Milo","instructions":"Be concise.","autoHandoff":true}` | Saved settings. Optional fields are `tone` (`concise`, `friendly`, `formal`) and `replyLanguage` (`auto`, `pt-BR`, `en-US`). |
| GET | `/api/metrics` | Optional `timeZone` query parameter | Status totals, counts by answer outcome, and seven calendar days in the selected IANA time zone. Defaults to UTC. |
| POST | `/api/playground` | `{"content":"..."}` with optional `settings` draft and up to four `history` messages | Answer, citations, retrieved evidence, simulated handoff, model IDs, and elapsed milliseconds. Adds no support records. |

Conversation and document IDs are UUIDs. Message roles are `visitor`, `agent`, or `operator`. Agent outcomes are `grounded`, `insufficient`, `offered`, `social`, and `blocked`. The evidence metric includes grounded replies and gaps, including offers. Each citation has an `id`, `name`, nullable `page`, and `excerpt`. In saved text, a marker such as `[1]` refers to the first entry in that message’s citation array.

The optional agent `profile` holds `company`, `avatar`, `welcome`, `introduce`, `suggestions`, `detail`, `fallback`, `fallbackMessage`, `supportEmail`, and `contactUrl`. The fallback values are `automatic`, `offer`, and `message`. Legacy settings without a profile still honor `autoHandoff`. Visitor replies and Playground calls accept an optional `locale` fallback for short messages.

### Embedded widget

`GET` and `PUT /api/integrations/web` read or update allowed origins, activation and accent in the fictional admin workspace. `/embed/{channelId}` serves the iframe with a channel-specific framing policy. `POST /api/web/{channelId}/session` issues a visitor token for the provided origin. `GET /api/web/{channelId}/thread` and `POST /api/web/{channelId}/message` require that token as a bearer credential and the registered origin in `X-ContextAI-Parent`. The visitor addresses one session-bound conversation. Disabling the channel revokes its sessions.

Opening a session leaves the Inbox unchanged. The first valid message starts the conversation. Use a UUID `requestId` on each write, and reuse the same ID and content if the result is uncertain. A confirmed replay returns the existing transcript. A closed conversation rejects new writes. The widget can open a fresh session without deleting the prior transcript. The thread endpoint returns HTTP 204 when `since` matches the last returned version. Visitor snapshots exclude citations, document names, passages and security events.

Operator clients can use `GET /api/inbox/sync?thread={uuid}&since={updatedAt}` to load the queue and refresh a selected thread only when it has changed. Private accounts use `/api/private/inbox/sync`. Synchronization and cached thread display operate within the current workspace.

When the staging preview is explicitly enabled, manage the channel at `/api/private/integrations/web`. The iframe and each widget request also require the verified Supabase cookie for the owner of the channel. The allowed origins must share the staging hostname and protocol. The request uses that workspace's Gemini key and shares its quotas with the Inbox and Playground. Public anonymous Gemini channels are unavailable.

In local Gemini modes, unlock the cookie session with `POST /api/ai/unlock` and the local owner token. Verified accounts use the private prefix without a local token. BYOK accepts `PUT /api/ai/credential` with a Gemini model and replacement key, and `DELETE /api/ai/credential` removes the saved key. `POST /api/ai/test` tests generation and embeddings. Connection metadata contains a masked suffix for new or replaced keys. `POST /api/documents/reindex` updates passages whose embedding space differs from the active configuration.

With accounts enabled, `POST /api/auth` accepts the actions below. A delivery response can include `resendAfter` in seconds. A rate limit uses the `Retry-After` header.

| Action | Input |
| --- | --- |
| `signup`, `login` | `email`, `password` |
| `resend`, `recover` | `email` |
| `confirm`, `verify_recovery` | `email`, `code` |
| `reset` | `password` and the temporary HttpOnly cookie issued by `verify_recovery` |
| `save_profile` | `name` |
| `change_password` | `currentPassword`, `password` and an authenticated session |
| `logout` | Session cookie |
| `delete` | Email as `confirmation` and the current `password` |

`GET /api/auth/account` returns the verified profile and email. `PATCH /api/private/profile` accepts `workspaceName` or `onboardingHidden`. An operator reply may have a saved `operatorName` from the profile. Email addresses used for login are excluded from author identity.

## Streaming replies

`POST /reply` returns `application/x-ndjson`. Decode the response incrementally as UTF-8 and process complete newline-terminated records. A record can span network chunks.

| Event | Fields | Client behavior |
| --- | --- | --- |
| `delta` | `type`, `text` | Append text to a provisional answer. |
| `done` | `type`, `thread` | Replace provisional state with the committed thread. |
| `error` | `type`, `error.code`, `error.message` | Discard provisional state. |

A stream can end after a commit if the connection drops while transmitting `done`. Refetch the thread before retrying. Only one active turn per conversation can hold a write lease. Generative responses, indexing and credential operations share a separate workspace lease.

Gemini replies are emitted after checking their structured output. Each supported part needs a numbered passage and a quote present in that passage. The server assigns citation markers and preserves verified parts when applying the configured fallback. A partially covered reply can therefore include citations with an `insufficient` or `offered` outcome. Invalid provider output produces `provider_invalid_answer` rather than starting a handoff.

## Error responses

Before streaming starts, errors use the HTTP status and shape below. A rate-limit response includes a `Retry-After` header in seconds.

```json
{ "error": { "code": "conversation_resolved", "message": "Reopen this conversation before replying." } }
```

| Status | Examples |
| --- | --- |
| `400` | Invalid JSON, missing file, or invalid fields |
| `401` | Missing or expired workspace session |
| `403` | Cross-origin write rejected |
| `404` | Missing resource, including IDs belonging to another workspace |
| `409` | Active turn, duplicate document, inbox limit, or invalid conversation state |
| `413` | Body, file, page, or extracted-text limit exceeded |
| `415` | Unsupported file extension or request media type |
| `422` | Unreadable PDF, invalid text encoding, or no indexable text |
| `429` | Application or provider quota reached |
| `500` | Unexpected server or provider failure |
| `504` | AI provider deadline exceeded before streaming. During streaming this is reported as `provider_timeout`. |

## Run a request locally

```sh
curl -sS -c cookies.txt http://localhost:3000/api/workspace
curl -sS -b cookies.txt -X POST http://localhost:3000/api/conversations
curl -N -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"content":"How long does standard shipping take?"}' \
  http://localhost:3000/api/conversations/CONVERSATION_UUID/reply
```

Use a disposable cookie jar and keep it out of version control.
