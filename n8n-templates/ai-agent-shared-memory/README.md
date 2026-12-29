# AI agent shared memory

Give an n8n AI Agent durable Memory across runs, then share the same notes with Claude Code, Cursor, and other MCP-capable agents.

## Problem

Chat-only agent memory dies when the workflow run ends. A second agent in another tool cannot see what the first one learned. You want one markdown Memory that n8n can search and write, and that other MCP-capable agents can read with the same API key.

## Who it is for

Builders who run an n8n AI Agent (chat or webhook) and also work in Claude Code, Cursor, or another MCP-capable client. Teams that want a shared note graph with `[[wiki-links]]`, not a private n8n-only store.

## Which Ainoflow services and why

| Service | Why |
| --- | --- |
| **Memory** | Markdown documents with revisions, `[[wiki-links]]`, and ranked search. Search returns snippets, not bodies; read a document with GET when you need the full note. |
| **Guard** | Rate and concurrency limits on the LLM step so a busy chat cannot unbounded-loop the model. |

REST host: `https://api.ainoflow.io`. MCP Memory (same data, Bearer key): `https://mcp.ainoflow.io/mcp/v1/memory`.

A native n8n Memory node is not shipped yet. This template uses HTTP Request nodes. A native Memory node will follow.

## Cross-tool Memory

n8n writes and searches Memory over REST. Claude Code, Cursor, and other MCP-capable agents connect to the same Memory with a Bearer key at `https://mcp.ainoflow.io/mcp/v1/memory`. Use the same key (same Ainoflow scope) and the same category (default `agent-notes`). There is no dedicated Cursor or Claude OAuth integration; MCP is the documented connection.

The Cursor plugin is available on GitHub ([github.com/ainoflow/cursor-plugin](https://github.com/ainoflow/cursor-plugin)); install it locally if you want that client helper.

## Flow

1. Chat Trigger or Webhook receives the user message.
2. Guard checks rate and concurrency limits for the LLM key.
3. `POST /api/v1/memory/{category}/search` recalls ranked notes (`q` from the message, `sort: blended`).
4. Optional GET of the top hit when search returns a key (`/` in a key is sent as `%2F`).
5. The n8n AI Agent answers with those notes in context.
6. The workflow upserts a session note (`PUT`) or appends (`POST .../edit`, `operation: append`) with `[[wiki-links]]`.

## Setup (under 10 minutes)

1. Create an Ainoflow account: [https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=ai-agent-shared-memory](https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=ai-agent-shared-memory)
2. Open App, select the project, open Keys, and issue an API key. Store it in a password manager, not in a chat.
3. In n8n, add a **Header Auth** credential named `Ainoflow API`. Header name `Authorization`, value `Bearer` plus your key (space after Bearer). Do not paste the key into HTTP Request nodes.
4. Import `workflow.json`. Select the `Ainoflow API` credential on every Ainoflow HTTP Request node. Add your own **OpenAI** credential (by that name) on the Chat Model node, or swap the model node for another LangChain chat model.
5. Set variables on **Set Variables**: `memoryCategory` (default `agent-notes`), `noteKeyPrefix` (default `notes/`), `guardKey` (default `n8n-agent-llm`). Guard first-check query params are `rateMax=60` and `rateWindow=3600` (60 checks per hour). Change those to match how often this agent may call the model.
6. Run: open the chat (Chat Trigger) or `POST` JSON `{"message":"What did we decide about Apollo?","sessionId":"demo"}` to the webhook. Confirm a document at `agent-notes` / `notes/session-{sessionId}`. From Cursor or Claude Code, search the same category over MCP.

Disable the trigger you do not use (chat or webhook) so you have a single entry point.

## n8n.io listing

**Title:** AI agent with shared Ainoflow Memory in n8n

**Description:** n8n AI Agent that searches and writes Ainoflow Memory so notes survive across runs and can be read from Claude Code, Cursor, or other MCP-capable agents at https://mcp.ainoflow.io/mcp/v1/memory with the same Bearer key. Sign up: https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=ai-agent-shared-memory

## Native n8n node

A native n8n Memory node is not shipped yet. This template uses HTTP Request nodes against the public REST API. A native Memory node will follow.

## Security

Use n8n credentials. Never paste API keys into node parameters, sticky notes, or this JSON. Anyone with the same key can read and write the same Memory category. Treat `agent-notes` as shared project data.

## REST calls in this template

Grounded on [Memory](https://docs.ainoflow.io/docs/api/memory) and [Guard](https://docs.ainoflow.io/docs/api/guard):

| Method | Path | Role |
| --- | --- | --- |
| `POST` | `/api/v1/guard/{key}/counter` | Rate and concurrency limits before the LLM |
| `POST` | `/api/v1/memory/{category}/search` | Ranked recall (`q`, `sort: blended`) |
| `GET` | `/api/v1/memory/{category}/{key}` | Full markdown of a search hit (`/` in key as `%2F`) |
| `PUT` | `/api/v1/memory/{category}/{key}` | Create or replace the session note (`text/markdown`) |
| `POST` | `/api/v1/memory/{category}/{key}/edit` | Append when the session note already exists |
