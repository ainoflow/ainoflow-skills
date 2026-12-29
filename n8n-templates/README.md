# n8n workflow templates

HTTP Request templates that show [Ainoflow](https://www.ainoflow.io/?utm_source=n8n&utm_medium=template&utm_campaign=n8n-templates) **Memory** and **Storage** from n8n.

Each folder has `workflow.json` (import into n8n) and `README.md` (setup, listing copy, security). REST auth is an n8n **Header Auth** credential named `Ainoflow API` (`Authorization` = `Bearer` plus your key). Webhook nodes use a second Header Auth credential named `Webhook Auth`. Workflow JSON contains no credential ids, keys, or tokens.

n8n currently calls Memory via HTTP Request nodes against `https://api.ainoflow.io`. The community package `@ainoflow/n8n-nodes-ainoflow` 1.0.7 includes a native Storage node (plus Files and Convert); Storage-using templates still use HTTP Request for a consistent import.

Claude Code, Cursor, and other MCP-capable agents can read the same Memory with a Bearer key at `https://mcp.ainoflow.io/mcp/v1/memory`. There is no dedicated n8n-to-Cursor OAuth integration.

| Slug | What it shows | Ainoflow services |
| --- | --- | --- |
| [ai-agent-shared-memory](ai-agent-shared-memory/) | n8n AI Agent recalls and writes Memory notes other agents can search | Memory, Guard |
| [agent-handoff-storage-queue](agent-handoff-storage-queue/) | Producer/consumer task queue in Storage JSON with ETag claims | Storage |
| [expense-tracker-no-ocr](expense-tracker-no-ocr/) | Text expense intake, monthly budget totals, Memory summary | Storage, Memory, Shield |

## UTM convention

Signup links and docs navigation links in this folder use `utm_source=n8n&utm_medium=template&utm_campaign=<slug>`. The index uses campaign `n8n-templates`. REST host (`https://api.ainoflow.io`) and MCP endpoint URLs are not tagged.

## Validate

```bash
bash n8n-templates/validate.sh static all
```

Live replay (maintainer, needs a test key; never print the key). Each live run appends a unique suffix so it does not touch pre-existing records:

```bash
export AINOFLOW_API_KEY='your-test-key'
export AINOFLOW_TEST_PREFIX='n8n-template-smoke'
bash n8n-templates/validate.sh live all
```

Usage: `bash n8n-templates/validate.sh static|live <template|all>`

Live REST replay does not execute the workflows in n8n. Before undraft, import each `workflow.json` and run it. For `expense-tracker-no-ocr`, also exercise the conflict-retry path (`409`/`412` → re-read → recompute → `If-Match` write, no second Shield acquire). Trigger with two concurrent submissions (different `messageId`) or a stale ETag; see that template README.

Publishing these templates to n8n.io is out of scope for this folder.

## Docs

- REST: [API](https://docs.ainoflow.io/docs/api?utm_source=n8n&utm_medium=template&utm_campaign=n8n-templates), [Memory](https://docs.ainoflow.io/docs/api/memory?utm_source=n8n&utm_medium=template&utm_campaign=n8n-templates), [Storage](https://docs.ainoflow.io/docs/api/storage?utm_source=n8n&utm_medium=template&utm_campaign=n8n-templates), [Shield](https://docs.ainoflow.io/docs/api/shield?utm_source=n8n&utm_medium=template&utm_campaign=n8n-templates), [Guard](https://docs.ainoflow.io/docs/api/guard?utm_source=n8n&utm_medium=template&utm_campaign=n8n-templates)
- MCP Memory: [Memory MCP](https://docs.ainoflow.io/docs/mcp/memory?utm_source=n8n&utm_medium=template&utm_campaign=n8n-templates)
