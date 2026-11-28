# ContextAI HTTP API

All paths are relative to the application origin. JSON requests use `Content-Type: application/json`. Call `GET /api/workspace` first and retain the returned HTTP-only cookie. The cookie identifies a private browser workspace and is required for every other endpoint. API clients should reuse the same cookie jar across calls.

| Method | Path | Input | Success |
| --- | --- | --- | --- |
| GET | `/api/workspace` | — | Mode, settings, documents, inbox, and latest thread. Creates a workspace when there is no current session. |
| GET | `/api/conversations` | — | Conversation summaries, newest activity first. |
| POST | `/api/conversations` | — | `201` with the new empty thread. |
| GET | `/api/conversations/{id}` | — | Thread with chronological messages and citation snapshots. |
| POST | `/api/conversations/{id}/reply` | `{"content":"..."}` | NDJSON stream. Open threads receive an agent reply. Waiting threads accept the visitor message only. |
| POST | `/api/conversations/{id}/operator-reply` | `{"content":"..."}` | Updated thread. The conversation must be waiting for a human. |
| PATCH | `/api/conversations/{id}/status` | `{"status":"waiting"}` | Updated thread. Also accepts `open` and `resolved`. |
| GET | `/api/documents` | — | Indexed document records, including passage counts. |
| POST | `/api/documents` | Multipart part `file` | `201` with the indexed document. |
| DELETE | `/api/documents/{id}` | — | `204`. Removes the document and its indexed passages from future retrieval. |
| GET | `/api/settings` | — | Current agent settings. |
| PUT | `/api/settings` | `{"name":"Milo","instructions":"Be concise.","autoHandoff":true}` | Saved settings. |
| GET | `/api/metrics` | — | Status totals, counts by answer outcome, and seven daily message counts in UTC. |

Conversation and document IDs are UUIDs. Message roles are `visitor`, `agent`, or `operator`. Agent outcomes are `grounded` or `insufficient`. Each citation has an `id`, `name`, nullable `page`, and `excerpt`. In saved text, a marker such as `[1]` refers to the first entry in that message’s citation array.

## Streaming replies

`POST /reply` returns `application/x-ndjson`. Decode the response incrementally as UTF-8 and process complete newline-terminated records. A record can span network chunks.

| Event | Fields | Client behavior |
| --- | --- | --- |
| `delta` | `type`, `text` | Append text to a provisional answer. |
| `done` | `type`, `thread` | Replace provisional state with the committed thread. |
| `error` | `type`, `error.code`, `error.message` | Discard provisional state. |

A stream can end after a commit if the connection drops while transmitting `done`. Refetch the thread before retrying. Only one active turn per conversation can hold a write lease.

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
