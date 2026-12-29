# AI agent shared memory

Give an n8n AI Agent durable Memory across runs, then share the same notes with Claude Code, Cursor, and other MCP-capable agents.

## Problem

Chat-only agent memory dies when the workflow run ends. A second agent in another tool cannot see what the first one learned. You want one markdown Memory that n8n can search and write, and that other MCP-capable agents can read with the same API key.

## Who it is for

Builders who run an n8n AI Agent (chat or webhook) and also work in Claude Code, Cursor, or another MCP-capable client. Teams that want a shared note graph with `[[wiki-links]]`, not a private n8n-only store.

## Which Ainoflow services and why

| Service | Why |
| --- | --- |
| **Memory** | Markdown documents with revisions, `[[wiki-links]]`, and ranked search. Search returns snippets, not bodies; this workflow reads the top hit with GET when search returns a key. |
| **Guard** | Rate limiting on the LLM step (`rateMax` / `rateWindow`). This template does not set `concurrencyMax` and does not release a concurrency slot. |

REST host: `https://api.ainoflow.io`. MCP Memory (same data, Bearer key): `https://mcp.ainoflow.io/mcp/v1/memory`.

n8n currently calls Memory via HTTP Request nodes.

## Cross-tool Memory

n8n writes and searches Memory over REST. Claude Code, Cursor, and other MCP-capable agents connect to the same Memory with a Bearer key at `https://mcp.ainoflow.io/mcp/v1/memory`. Use the same key (same Ainoflow scope) and the same category (default `agent-notes`). There is no dedicated Cursor or Claude OAuth integration; MCP is the documented connection.

The Cursor plugin is available on GitHub ([github.com/ainoflow/cursor-plugin](https://github.com/ainoflow/cursor-plugin)); install it locally if you want that client helper.

## Flow

1. Chat Trigger or Webhook receives the user message. The webhook requires Header Auth credential `Webhook Auth`.
2. Guard checks the rate limit for the LLM key (`POST /api/v1/guard/{key}/counter` with `rateMax` and `rateWindow`). HTTP `200` with `allowed: true` continues. A verdict `deny` is the per-key rate window; `queued` is the concurrency cap (this template does not set `concurrencyMax`). Problem documents are split by status: `429` + `RATE_LIMITED` is the monthly check allowance (the only rate-limit message besides verdict `deny`), `409` + `CONFLICT` is a policy mismatch, `400` is invalid parameters, `404` is policy or resource not found (check Guard setup), `401`/`403` is auth, and `5xx` is a Guard service error (retry later).
3. `POST /api/v1/memory/{category}/search?aggregate=true` recalls ranked notes (`q` truncated to 1024 characters, `sort: blended`). `aggregate=true` returns `{ items }` so n8n does not split a top-level array into separate items. An empty result still continues to the agent.
4. When search returns at least one key, `GET /api/v1/memory/{category}/{key}` reads the top hit (`/` in a key is sent as `%2F`). A non-200 GET does not stop the agent; snippets stay in context.
5. The n8n AI Agent answers with those notes in context.
6. `GET` the session note. On `200`, append (`POST .../edit`, `operation: append`) with `[[wiki-links]]` to **other** recalled keys (not a self-link). On `404`, create with `POST /api/v1/memory/{category}/{key}` (create-if-absent). Any other GET status fails without writing.

## Setup (under 10 minutes)

1. Create an Ainoflow account: [https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=ai-agent-shared-memory](https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=ai-agent-shared-memory)
2. Open App, select the project, open Keys, and issue an API key. Store it in a password manager, not in a chat.
3. In n8n, add a **Header Auth** credential named `Ainoflow API`. Header name `Authorization`, value `Bearer` plus your key (space after Bearer). Do not paste the key into HTTP Request nodes.
4. Add a second **Header Auth** credential named `Webhook Auth`. Choose a header name and secret value. Callers of the webhook must send that header. Map it on the Webhook node. If you only use Chat Trigger, disable the Webhook node instead of leaving it open.
5. Import `workflow.json`. Select the `Ainoflow API` credential on every Ainoflow HTTP Request node. Add your own **OpenAI** credential (by that name) on the Chat Model node, or swap the model node for another LangChain chat model.
6. Set variables on **Set Variables**: `memoryCategory` (default `agent-notes`), `noteKeyPrefix` (default `notes/`), `guardKey` (default `n8n-agent-llm`). Guard query params are `rateMax=60` and `rateWindow=3600` (60 checks per hour). The first successful check stores that policy. Sending different `rateMax` / `rateWindow` later returns `409` unless you omit those params, match the stored policy, or pass `allowPolicyOverwrite=true`.
7. Run: open the chat (Chat Trigger) or `POST` JSON `{"message":"What did we decide about Apollo?","sessionId":"demo"}` to the webhook with the `Webhook Auth` header. Confirm a document at `agent-notes` / `notes/session-{sessionId}`. From Cursor or Claude Code, search the same category over MCP.

Disable the trigger you do not use (chat or webhook) so you have a single entry point.

## n8n.io listing

**Title:** AI agent with shared Ainoflow Memory in n8n

**Description:** n8n AI Agent that searches and writes Ainoflow Memory so notes survive across runs and can be read from Claude Code, Cursor, or other MCP-capable agents at https://mcp.ainoflow.io/mcp/v1/memory with the same Bearer key. Sign up: https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=ai-agent-shared-memory

## How n8n calls Ainoflow

n8n currently calls Memory via HTTP Request nodes against the public REST API. `@ainoflow/n8n-nodes-ainoflow` 1.0.7 does not include a Memory node.

## Security

Use n8n credentials. Never paste API keys into node parameters, sticky notes, or this JSON. Anyone with the same Ainoflow key can read and write the same Memory category. Treat `agent-notes` as shared project data.

Do not activate the webhook without `Webhook Auth`. The path is predictable; without Header Auth, anyone who can reach it can write Memory and consume model usage with your Ainoflow credential.

## REST calls in this template

Grounded on [Memory](https://docs.ainoflow.io/docs/api/memory?utm_source=n8n&utm_medium=template&utm_campaign=ai-agent-shared-memory) and [Guard](https://docs.ainoflow.io/docs/api/guard?utm_source=n8n&utm_medium=template&utm_campaign=ai-agent-shared-memory):

| Method | Path | Role |
| --- | --- | --- |
| `POST` | `/api/v1/guard/{key}/counter` | Rate limit before the LLM |
| `POST` | `/api/v1/memory/{category}/search?aggregate=true` | Ranked recall (`q` max 1024, `sort: blended`) |
| `GET` | `/api/v1/memory/{category}/{key}` | Full markdown of the top search hit, and of the session note |
| `POST` | `/api/v1/memory/{category}/{key}` | Create the session note when GET returned 404 |
| `POST` | `/api/v1/memory/{category}/{key}/edit` | Append when the session note already exists |
