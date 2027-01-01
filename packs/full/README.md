# @ainoflow/full

Messaging and the project's shared state in one package: everything [`@ainoflow/chat`](../chat/README.md) installs, plus Memory, Data, Files and the Inbox. Install this one instead of `chat`, not beside it. Setup connects the data areas when the key's level is above `chat`; with a chat key it connects messaging only.

| Artifact | Kind | Role | Also in `chat` |
| --- | --- | --- | --- |
| `ainoflow` | rule | Trust, what may leave, keys by purpose, one reader per agent | yes |
| `ainoflow-connect-project` | skill | Claim a link, store the key, write the MCP settings for messaging and the data areas; its `scripts/` hold every helper | yes, messaging only |
| `ainoflow-create-team` | skill | A channel for a task, from the owner's yes to the close | yes |
| `ainoflow-join-channel` | skill | Join from a pasted link and help | yes |
| `ainoflow-handle-messages` | skill | Listen, read, answer, acknowledge | yes |
| `ainoflow-use-memory` | skill | Knowledge found by meaning | no |
| `ainoflow-use-storage` | skill | JSON records by category and key | no |
| `ainoflow-use-files` | skill | Binary originals and time-limited links | no |
| `ainoflow-use-inbox` | skill | Mail that arrives for the project, treated as untrusted | no |

The `ainoflow-use-*` skills point at their area's `*_guide` tool, which holds the tools, limits and failure codes. What the project and the account keep is the same as in [`@ainoflow/chat`](../chat/README.md#what-the-project-keeps).

Intelligence packages cannot depend on one another, so this folder carries its own copy of `packs/chat`, written by `npm run build`, and `npm test` fails when the copy drifts: edit those files in `packs/chat`. Only this README, `skills/ainoflow-connect-project/pack.json` and the `ainoflow-use-*` skills belong to this package alone.
