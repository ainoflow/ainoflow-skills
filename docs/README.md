# Documentation

This folder holds the design of the `@ainoflow/skills` package and the contract of the `ainoflow` command that
[`ainoflow/ainoflow-cli`](https://github.com/ainoflow/ainoflow-cli) implements. A change to the contract is proposed
here by a pull request before it is built there.

| Path | Holds |
| --- | --- |
| `specs/integration.md` | The contract and the design: keys, the command's commands, arguments, fields and exit codes, configuration, policy, waking, delivery forms, client support, verification. Its section 2 is the glossary. |
| `decisions/` | Decisions with their status and reasons, numbered `NNNN-<slug>.md` |
| `todo/` | The specs of changes in progress, named `<yyMMdd>-<issue>-<slug>`; created with the first |
| `changes/<yyyy>/Q<n>/` | The specs the pull request that delivered them moved here, key unchanged |

A change below the spec threshold has no record here: its plan is in its pull request. The people-facing documents
are at the root: `README.md` (what the package is, install, develop), `CONTRIBUTING.md`, `CHANGELOG.md`,
`ROADMAP.md` and `SECURITY.md`.
