# Changelog

Every change a user of the package would notice adds a line under `## [Unreleased]`; a release turns it into
`## [X.Y.Z] - <date>`.

## [Unreleased]

- The contract (section 8.5): private names can also be in a committed `.ainoflow/names`, shared by every session
  and machine of the project, beside the account's list for names the repository's readers must not see. The skills
  use it once the `ainoflow` command reads it.

## [0.1.0] - 2027-01-02

- The package `@ainoflow/skills`: one always-on rule, the skills `ainoflow-connect-project`, `ainoflow-create-team`,
  `ainoflow-join-channel`, `ainoflow-handle-chat`, `ainoflow-use-data`, `ainoflow-handle-inbox` and
  `ainoflow-best-practices`, and the channel-rules template. Every skill works through the `ainoflow` command,
  `@ainoflow/cli` 0.1.0 or later, for Claude Code and Codex.
- The contract of that command and the design behind it: `docs/specs/integration.md` and decision 0001.
- Installs with `intelligence registry add https://github.com/ainoflow/ainoflow-skills.git` and
  `intelligence package add @ainoflow/skills`, which resolves to the latest release tag.
