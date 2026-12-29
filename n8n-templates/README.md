# n8n workflow templates

HTTP Request templates that show [Ainoflow](https://www.ainoflow.io) **Memory** and **Storage** from n8n. They do not use Convert.

Each folder has `workflow.json` (import into n8n) and `README.md` (setup, listing copy, security). Auth is an n8n **Header Auth** credential named `Ainoflow API` (`Authorization` = `Bearer` plus your key). Workflow JSON contains no credential ids, keys, or tokens.

A native n8n Memory node is not shipped yet. These templates use HTTP Request nodes against `https://api.ainoflow.io` so they keep working until that node exists. The community package `@ainoflow/n8n-nodes-ainoflow` 1.0.7 includes a native Storage node (plus Files and Convert); Storage-using templates still use HTTP Request for a consistent import.

Claude Code, Cursor, and other MCP-capable agents can read the same Memory with a Bearer key at `https://mcp.ainoflow.io/mcp/v1/memory`. There is no dedicated n8n-to-Cursor OAuth integration.

| Slug | What it shows | Ainoflow services |
| --- | --- | --- |
| [ai-agent-shared-memory](ai-agent-shared-memory/) | n8n AI Agent recalls and writes Memory notes other agents can search | Memory, Guard |
| [agent-handoff-storage-queue](agent-handoff-storage-queue/) | Producer/consumer task queue in Storage JSON with ETag claims | Storage |
| [expense-tracker-no-ocr](expense-tracker-no-ocr/) | Text expense intake, monthly budget totals, Memory summary | Storage, Memory, Shield |

## Validate

```bash
bash n8n-templates/validate.sh static all
```

Live replay (maintainer, needs a test key; never print the key):

```bash
export AINOFLOW_API_KEY='your-test-key'
export AINOFLOW_TEST_PREFIX='n8n-template-smoke'
bash n8n-templates/validate.sh live all
```

Usage: `bash n8n-templates/validate.sh static|live <template|all>`

Publishing these templates to n8n.io is out of scope for this folder.

## Docs

- REST: [API](https://docs.ainoflow.io/docs/api), [Memory](https://docs.ainoflow.io/docs/api/memory), [Storage](https://docs.ainoflow.io/docs/api/storage), [Shield](https://docs.ainoflow.io/docs/api/shield), [Guard](https://docs.ainoflow.io/docs/api/guard)
- MCP Memory: [Memory MCP](https://docs.ainoflow.io/docs/mcp/memory)
