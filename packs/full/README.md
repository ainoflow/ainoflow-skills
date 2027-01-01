# @ainoflow/full

Everything in [`@ainoflow/chat`](../chat/README.md), plus the project's shared state: Memory, Data, Files and the Inbox. Setup connects those areas when the key's level is above `chat`; with a chat key it connects messaging only.

| Skill | Role |
| --- | --- |
| `ainoflow-use-memory` | Knowledge found by meaning |
| `ainoflow-use-storage` | JSON records by category and key |
| `ainoflow-use-files` | Binary originals and time-limited links |
| `ainoflow-use-inbox` | Mail that arrives for the project, treated as untrusted |

Each points at its area's `*_guide` tool, which holds the tools, limits and failure codes.

Everything else in this folder is a copy of `packs/chat`, written by `npm run build`: edit it there. Only this README, `skills/ainoflow-connect-project/pack.json` and the `ainoflow-use-*` skills belong to this package alone.
