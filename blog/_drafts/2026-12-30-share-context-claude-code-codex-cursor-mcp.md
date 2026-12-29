---
layout: post
title: "Share Context Between Claude Code, Codex, Cursor"
description: "How to share context between Claude Code and Codex, plus Claude Code Cursor shared memory: files, a local MCP memory server, git docs, and hosted Memory."
canonical_url: https://blog.ainoflow.io/share-context-claude-code-codex-cursor-mcp/
keywords: "share context between claude code and codex, claude code cursor shared memory, mcp memory server"
---

You already know the scene. On Monday you walk Claude Code through why the billing API still uses a session cookie. On Tuesday Codex is in the same repo and asks you to explain it again. On Wednesday Cursor has never heard of the decision. Thursday, a teammate's laptop is a blank slate. Friday, an n8n workflow asks "what is our session policy?" and none of the IDE agents can answer it.

The models are capable. The context is not shared. Each tool starts a session with a fresh window. Instruction files help until they become a dumping ground. Chat history can resume in the same client, but it does not follow you to another tool, another machine, or a teammate. A gist on one machine does not exist on another. Automations sit outside the IDE, so they never see what the coding agents learned.

This article is for people who need to share context between Claude Code and Codex, and who want Claude Code Cursor shared memory that can also reach a workflow runner. It starts with options that cost nothing extra. A hosted MCP memory server shows up only after those options.

Shared context is not a longer system prompt. It is a place every agent can write a decision and every other agent can find later. You want it durable (new chat, new laptop, teammate clone), addressable (`decisions/session-store` instead of a 2,000-line file), and findable when you forget the key. Files are for instructions. Memory is for evolving knowledge.

## Start with CLAUDE.md and AGENTS.md

Before you add any server, put the rules you repeat out loud into files the tools already load.

[Claude Code's memory docs](https://code.claude.com/docs/en/memory) describe `CLAUDE.md` (`./CLAUDE.md` or `./.claude/CLAUDE.md`) as markdown loaded at the start of every session. The same page says Claude Code can also read a repository `AGENTS.md` as project instructions. By default, if both files exist in the working directory or above it, Claude Code reads **only** `CLAUDE.md`. To share one file with Codex and Cursor, keep the shared rules in `AGENTS.md` and put an `@AGENTS.md` import at the top of `CLAUDE.md` (or use one file).

[Codex documents `AGENTS.md`](https://learn.chatgpt.com/docs/agent-configuration/agents-md) as the file it reads before it starts work, from `~/.codex/` down through the repo.

[Cursor's Rules page](https://cursor.com/docs/context/rules) describes `AGENTS.md` as a plain markdown instruction file in the project root (and nested directories), as a simpler alternative to `.cursor/rules`. This article uses `AGENTS.md` as the shared file because Codex and Claude Code have a public story for it too.

<!-- TO-VALIDATE: Cursor AGENTS.md load behavior on every Cursor agent surface was not re-tested for this article; claim follows public Rules docs only -->

> Note: TO-VALIDATE - Cursor loading `AGENTS.md` has not been re-tested on every Cursor agent surface. The claim follows public Rules docs only.

A short, useful `AGENTS.md` looks like this:

```markdown
# Project instructions

- Package manager is pnpm.
- Run `pnpm test` before opening a pull request.
- Public HTTP handlers live in `src/http/`.
- Do not invent a session store. Check project docs first.
```

Keep overlapping rules in `AGENTS.md`. If the repo also has a `CLAUDE.md`, import that file so Claude Code still sees it:

```markdown
@AGENTS.md

## Claude Code

Add Claude-only notes below the import.
```

<!-- TO-VALIDATE: Claude Code @AGENTS.md import when both CLAUDE.md and AGENTS.md exist; default is CLAUDE.md only per public memory docs -->

> Note: TO-VALIDATE - the `@AGENTS.md` import in `CLAUDE.md` follows [Claude Code memory docs](https://code.claude.com/docs/en/memory). Default load (CLAUDE.md only when both files exist) was not re-tested in this article.

### When this is enough

Instruction files are enough when the knowledge is **stable**: build commands, lint rules, "handlers live here," "never commit `.env`." They travel with git. A new clone gets them. You do not need a network call.

They stop being enough when the knowledge **moves**. If you append every decision to `AGENTS.md`, the file becomes a changelog that every session pays for. Claude Code's own guidance is to keep `CLAUDE.md` short. Codex caps how many bytes of `AGENTS.md` it injects. Instruction files are the contract. They are not the archive.

## A local MCP memory server

The [Model Context Protocol reference servers](https://github.com/modelcontextprotocol/servers) include a **Memory** server: a local knowledge graph persisted as JSONL, published as [`@modelcontextprotocol/server-memory`](https://www.npmjs.com/package/@modelcontextprotocol/server-memory) ([`src/memory`](https://github.com/modelcontextprotocol/servers/tree/main/src/memory)). Run it with `npx -y @modelcontextprotocol/server-memory` (stdio). The data model is entities, relations, and observations, not markdown documents.

That is a real MCP memory server. It is the right first experiment if you want tools instead of a growing file, and you work on **one computer**. Confirm every host reads the same JSONL path; desktop apps often start their own process. Tool names (`create_entities`, `search_nodes`, and the rest) are not the ones used later in this article.

### When this is enough

Enough for a single developer on one machine who wants a local-first graph of people, projects, and facts. No hosted account.

Not enough when you switch laptops, share with a teammate, need an n8n workflow to read the same notes (stdio is not HTTP), or want markdown documents, wiki-links, and ranked full-text recall. If that is not your problem, stop here. You do not need a hosted product.

## A git-tracked `docs/decisions` folder

The third option is boring and often correct: Architecture Decision Records, or a lighter `docs/decisions/YYYY-MM-DD-title.md`. Humans review them in pull requests. Agents read them with file tools. You grep, blame, and revert. Full-text search over the folder works until the set gets large.

### When this is enough

Enough when decisions should be **reviewed as code**, you want a PR trail, and the set is small enough that "open the folder" (and search in the repo) works. Best home for anything that must ship with the repo even if every MCP server is down.

Not enough when the folder has grown past comfortable in-repo search, you remember the topic but not the filename, you want ranked recall ("session cookie vs JWT," not `2026-04-12-auth.md`), or you need n8n to see the note without cloning the app repo. A fair combo: ADRs for published decisions, Memory for working notes, instruction files to tell the agent which is which.

## When a hosted shared memory helps

Reach for a hosted layer when at least one of these is true:

- **Several machines.** The same person, Cursor at home and Claude Code at work, without rsyncing a JSONL file.
- **A team.** Two developers, two IDEs, one set of decision notes.
- **IDE agents plus automations.** n8n, or any HTTP client, should see what the coding agents wrote.
- **Ranked recall.** You want search that scores match strength, inbound links, and freshness, instead of one file that only grows.

That is the job Memory over MCP is built for. The rest of this article uses [Ainoflow Memory](https://docs.ainoflow.io/docs/mcp/memory?utm_source=blog&utm_medium=article&utm_campaign=shared-context-claude-codex-cursor): markdown documents by category and key, with version history, `[[wiki-links]]`, and ranked full-text recall, over remote Streamable HTTP with a Bearer API key.

## Memory over MCP

Public docs: [Memory MCP](https://docs.ainoflow.io/docs/mcp/memory?utm_source=blog&utm_medium=article&utm_campaign=shared-context-claude-codex-cursor).

Endpoint:

```text
https://mcp.ainoflow.io/mcp/v1/memory
```

Every request sends:

```http
Authorization: Bearer YOUR_API_KEY
Content-Type: application/json
```

Replace `YOUR_API_KEY` with a key from your Ainoflow project. Do not commit the real key. The MCP host is `mcp.ainoflow.io` (Streamable HTTP). `api.ainoflow.io` is REST and will not serve MCP.

Documents live at a **category** plus a path-like **key** (`decisions/session-store`). The default category is `main`. Bodies are markdown; optional frontmatter can filter `memory_search`. Writes keep previous bodies as revisions. `[[wiki-links]]` point at other keys. Search returns ranked hits, not full bodies; follow with `memory_read`.

Call `memory_guide` once after you connect. It returns the live tool list, schemas, and limits for your key. If the page and the guide disagree, the guide is current.

Tool names on this surface (use only these):

| Tool | Role |
| --- | --- |
| `memory_guide` | Contract, schemas, limits |
| `memory_write` | Create or replace a document |
| `memory_read` | Raw markdown plus version metadata |
| `memory_edit` | `str_replace`, `insert`, or `append` |
| `memory_move` | Rename a key, keep history |
| `memory_delete` | Soft-delete a document |
| `memory_list` | Metadata only, filter by prefix |
| `memory_context` | `[[wiki-link]]` neighborhood |
| `memory_search` | Ranked full-text recall |

There is a Free plan at EUR 0 with 10,000 Memory documents. See [pricing](https://www.ainoflow.io/pricing?utm_source=blog&utm_medium=article&utm_campaign=shared-context-claude-codex-cursor) if you want the current allowances.

## Connect Cursor (from public docs)

Ainoflow's public docs show MCP config for **Claude Desktop** and **Cursor**. They do not show Claude Code or Codex. Save this in `~/.cursor/mcp.json` (every project) or `.cursor/mcp.json` (this project). The shape matches the Cursor IDE example on [the Memory page](https://docs.ainoflow.io/docs/mcp/memory?utm_source=blog&utm_medium=article&utm_campaign=shared-context-claude-codex-cursor). Prefer an environment variable instead of a literal key:

```json
{
  "mcpServers": {
    "ainoflow-memory": {
      "url": "https://mcp.ainoflow.io/mcp/v1/memory",
      "headers": {
        "Authorization": "Bearer ${env:AINOFLOW_API_KEY}"
      }
    }
  }
}
```

<!-- TO-VALIDATE: Cursor mcp.json ${env:AINOFLOW_API_KEY} interpolation in headers for a remote Streamable HTTP server -->

> Note: TO-VALIDATE - Cursor `${env:VAR}` in `mcp.json` headers is documented for config interpolation. It has not been tested end to end against Ainoflow Memory. Export `AINOFLOW_API_KEY` in the environment Cursor starts from, then reload MCP so `memory_guide` appears.

## Connect Claude Code (likely config)

<!-- TO-VALIDATE: Claude Code remote Streamable HTTP MCP config against mcp.ainoflow.io with Authorization header from ${AINOFLOW_API_KEY}; not tested end to end. Live check: export AINOFLOW_API_KEY=... then claude mcp add --transport http ainoflow-memory https://mcp.ainoflow.io/mcp/v1/memory --header 'Authorization: Bearer ${AINOFLOW_API_KEY}' -->

> Note: TO-VALIDATE - this config has not been tested end to end yet. It is the published Claude Code pattern for a remote HTTP MCP server with a header, applied to Ainoflow's Memory URL. Do not treat it as a supported integration. Live check: `export AINOFLOW_API_KEY=...` then `claude mcp add --transport http ainoflow-memory https://mcp.ainoflow.io/mcp/v1/memory --header 'Authorization: Bearer ${AINOFLOW_API_KEY}'`.

[Claude Code MCP docs](https://code.claude.com/docs/en/mcp) show:

```sh
claude mcp add --transport http <name> <url> --header "Authorization: Bearer your-token"
```

Export the key in the shell that will run `claude`, then add the server. Single quotes around the header keep the **shell** from expanding `${AINOFLOW_API_KEY}`. Claude Code then expands `${AINOFLOW_API_KEY}` from its environment when it sends the header.

```sh
export AINOFLOW_API_KEY=YOUR_API_KEY
claude mcp add --transport http ainoflow-memory https://mcp.ainoflow.io/mcp/v1/memory \
  --header 'Authorization: Bearer ${AINOFLOW_API_KEY}'
```

If you used double quotes, the shell would expand the variable (or replace it with empty) before Claude Code saw it. Then run `claude mcp list`. If your build wants `type: http` in `.mcp.json`, follow the Claude Code page; a `url` without `type` is documented as a configuration error. This is a remote MCP URL plus a header, not a packaged integration.

## Connect Codex (likely config)

<!-- TO-VALIDATE: Codex config.toml Streamable HTTP MCP entry against mcp.ainoflow.io with bearer_token_env_var; not tested end to end -->

> Note: TO-VALIDATE - this config has not been tested end to end yet. It follows Codex's public Streamable HTTP MCP settings, not an Ainoflow Codex guide.

[Codex MCP docs](https://learn.chatgpt.com/docs/extend/mcp) say the ChatGPT desktop app, Codex CLI, and IDE extension share `~/.codex/config.toml` (or a project `.codex/config.toml` on a trusted repo). Streamable HTTP servers use a `url` plus optional `bearer_token_env_var` (sends `Authorization: Bearer <value>`), `http_headers`, and `env_http_headers`.

```toml
[mcp_servers.ainoflow-memory]
url = "https://mcp.ainoflow.io/mcp/v1/memory"
bearer_token_env_var = "AINOFLOW_API_KEY"
```

Export `AINOFLOW_API_KEY` in the environment Codex starts from. Do not commit the key. For HTTP, the docs describe editing `config.toml` or the MCP UI (name, Streamable HTTP, URL). If the Memory tools do not appear, stop and do not assume the block works.

## A key convention that survives three tools

Pick a category and stick to it. `main` is the default. Inside it, use prefixes:

| Prefix | What belongs there |
| --- | --- |
| `decisions/` | Named decisions ("session cookie stays until Q1") |
| `projects/` | Living project notes, status, owners |
| `people/` | Optional names you `[[wiki-link]]` from decisions |
| `runbooks/` | How to do a recurring task, not a one-off chat |

List with `memory_list` and `prefix: "decisions/"`. Search with the same prefix so "session" does not drown in runbooks. Wiki-link related notes (`[[projects/billing-api]]`, `[[people/dana]]`). `memory_context` on a decision key returns that neighborhood without dumping bodies.

## Workflow: Cursor writes, Claude Code recalls, Codex appends

Use one API key on all three clients if they should see the same documents. Anyone with that key can read what the others write.

<!-- TO-VALIDATE: end-to-end cross-agent recall with a real API key (Cursor memory_write, Claude Code memory_search and memory_read, Codex memory_edit append) -->

> Note: TO-VALIDATE - the tool sequence below matches public Memory docs. It has not been run end to end with a real key across Cursor, Claude Code, and Codex.

### Agent A: Cursor writes the decision

In Cursor, after Memory is connected:

```text
Write a Memory note for the billing session-store decision.
Use memory_write, category main, key decisions/session-store.
Link [[projects/billing-api]] and [[people/dana]].
```

What you want the tool call to look like:

```json
{
  "name": "memory_write",
  "arguments": {
    "category": "main",
    "key": "decisions/session-store",
    "content": "---\nstatus: active\ntags:\n  - auth\n  - billing\n---\n\n# Decision: session store\n\nWe keep the HTTP session cookie for the billing API through Q1 2027.\nJWT migration is scheduled after the invoice export ships.\n\nProject: [[projects/billing-api]]\nOwner: [[people/dana]]\n"
  }
}
```

Create `projects/billing-api` and `people/dana` with `memory_write` if those keys do not exist yet. Dangling wiki-links are allowed until the targets exist.

### Agent B: Claude Code finds it without the key

A new Claude Code session should not need the exact key. Ask:

```text
What did we decide about the billing session store?
Search Memory first.
```

Expected tools:

1. `memory_search` with `q: "billing session store"`, `category: "main"`, `prefix: "decisions/"`, `sort: "blended"`.
2. Read the hit's `key`.
3. `memory_read` on `decisions/session-store`.

`memory_search` returns title, snippet, score, and key, not the body. Always `memory_read` before you quote a decision. If you already know the key, skip search. For "what changed this week," use `memory_list` with `updatedAfter`.

### Agent C: Codex appends an outcome

Codex should not overwrite the whole document for a one-line update. Use `memory_edit` with `append`:

```json
{
  "name": "memory_edit",
  "arguments": {
    "category": "main",
    "key": "decisions/session-store",
    "operation": "append",
    "newText": "\n## Follow-up (Codex)\n\nInvoice export shipped 2026-12-28. JWT spike is unblocked.\n"
  }
}
```

`str_replace` changes a unique stretch of text; if the old text is missing or repeats, the edit is refused. Prefer `append` for a running log. `memory_move` renames a key. `memory_delete` is soft: the key leaves reads, lists, and search; revision history remains.

## Tell every agent to check Memory first

Files still earn their keep. Put a small, stable rule in `AGENTS.md` so Codex and Cursor load it. Put the same bullets in `CLAUDE.md` only if that is your single instruction file. If both files exist, Claude Code reads `CLAUDE.md` only unless you import:

```markdown
@AGENTS.md
```

That combo is the fair split: files for instructions, Memory for evolving knowledge.

```markdown
## Shared knowledge

Before you answer a question about past decisions, project status, or "why did we do X":

1. Call memory_search on category `main` (prefix `decisions/` or `projects/` when the topic is clear).
2. memory_read the best key. Do not quote a search snippet as the source of truth.
3. If you made a new decision, memory_write or memory_edit it. Use [[wiki-links]] to `projects/...` and `people/...`.
4. Do not append long decision logs to this file. This file is for stable rules only.
```

<!-- TO-VALIDATE: whether Claude Code loads AGENTS.md through a CLAUDE.md @AGENTS.md import was not re-tested; follow current Claude Code memory docs -->

> Note: TO-VALIDATE - Claude Code reading both `CLAUDE.md` and `AGENTS.md` via an `@AGENTS.md` import was not re-tested. Public docs say the default without an import is `CLAUDE.md` only.

That snippet is how you share context between Claude Code and Codex without hoping the model remembers last week's chat, and how Claude Code Cursor shared memory stays aligned: same keys, search first. If Cursor uses `.cursor/rules` instead of `AGENTS.md`, paste the same bullets into an always-apply rule.

## Automations sit on HTTP, not on the IDE

An n8n workflow will not see Cursor's open chat. It can still read the same Memory documents. There is no dedicated n8n integration in this article. Use n8n's **HTTP Request** against the Memory REST API on `https://api.ainoflow.io` with `Authorization: Bearer YOUR_API_KEY`. See [Memory REST](https://docs.ainoflow.io/docs/api/memory?utm_source=blog&utm_medium=article&utm_campaign=shared-context-claude-codex-cursor).

Read with `GET /api/v1/memory/{category}/{key}`. Write with `PUT` (create or replace) or `POST .../edit`. Encode each `/` in a path-like key as `%2F`, or the request is split as extra path segments ([API overview](https://docs.ainoflow.io/docs/api?utm_source=blog&utm_medium=article&utm_campaign=shared-context-claude-codex-cursor)). Example read:

```text
GET https://api.ainoflow.io/api/v1/memory/main/decisions%2Fsession-store
Authorization: Bearer YOUR_API_KEY
```

<!-- TO-VALIDATE: n8n HTTP Request against Memory REST GET/PUT/POST, including %2F encoding of slashes in the key; no n8n workflow was run -->

> Note: TO-VALIDATE - the n8n HTTP Request steps above follow public Memory REST docs. No n8n workflow was run against a live key.

MCP for IDE agents, HTTP for workflow tools. That is why hosted Memory beats a local JSONL graph when automations are in the mix.

## Try it

If the hosted path matches how you work, connect Cursor with the documented config first. Add Claude Code and Codex only after `memory_write` / `memory_search` / `memory_read` work on one client.

[Create an Ainoflow account](https://www.ainoflow.io/signup?utm_source=blog&utm_medium=article&utm_campaign=shared-context-claude-codex-cursor)

Start with one decision note, one project note, and the instruction-file snippet. Instruction files, a local MCP memory server, and `docs/decisions/` remain valid. Use them when they fit.
