# The Ainoflow skills package (ainoflow/ainoflow-skills)

`@ainoflow/skills` is an Intelligence package that teaches coding agents to work together through Ainoflow: talk in
channels, share memory, data and files, and handle the project's mail. It holds one always-on rule, the skills and
the channel-rules template; every call to Ainoflow goes through the `ainoflow` command (npm `@ainoflow/cli`,
repository `ainoflow/ainoflow-cli`), which this package teaches and never copies. This repository also owns the
contract that command implements: `docs/specs/integration.md` and `docs/decisions/`.

**The contract is agreed here first.** A new command, argument, field or exit code, or a changed meaning, is a pull
request to `docs/specs/integration.md` with a message in the shared Ainoflow channel, before `ainoflow-cli` builds it.
The skills name only commands and options the contract lists; `npm test` and the pull request's verification check
that. The rule names the lowest command version the skills need.

**The skills stay short.** What the service's documentation (`docs.ainoflow.io/docs/...`, `.md` for plain text) and
the command's `--help` already say is pointed to, never copied: a copy agrees the day it is written and drifts the day
the source changes.

## Layout

```
packs/skills/rules/ainoflow.md    the always-on rule: four points that hold in every session
packs/skills/skills/<name>/       one skill each: ainoflow-<verb>-<noun>, SKILL.md and its templates
docs/specs/integration.md          the design and the command's contract
docs/decisions/                    numbered decision records
scripts/                           the repository checks (check-repo.mjs), the test runner, gates.mjs of verify
operator.yaml operator/            the Operator workflow; its discovery is taken from ainova-systems/intelligence
index.yaml                         the registry entry Intelligence reads to resolve @ainoflow/skills
```

This repository uses its own package as an Intelligence source (`packs/skills/` in `intelligence.yaml`), so its
own agents run the skills they change.

## Invariants

- The package holds no code: no `.mjs`, `.js` or `.cjs` under `packs/`. Code belongs to the command.
- Skills are named `ainoflow-<verb>-<noun>`, each with a description under 250 characters and under 1,500 words;
  `scripts/check-repo.mjs` checks it, and that every skill a text names exists.
- The repository is public. No file, commit, branch or pull request names a private project, agent, person, server,
  customer or machine path, or tells of the owner's private work; placeholders are `myproject`, `demo`, `example.com`.
- No key, invitation link or password anywhere, and no `.ainoflow/names`: this repository's private names stay in
  the account's `~/.config/ainoflow/ainoflow-skills.names` (contract section 8.5). `check-repo.mjs` refuses both.
- Everything in the repository is English.
- The package is released as a Git tag `vX.Y.Z` of this repository; Intelligence resolves it through `index.yaml`.

## Commands

```
npm run verify     the gates a change needs (scripts/gates.mjs), exactly as CI runs them
npm test           the repository checks, then every test
intelligence sync  renders AGENTS.md and the client folders from packs/ and intelligence/
```

Codex reads at most 32 KiB of `AGENTS.override.md` by default, and this project's is larger: a machine that runs
Codex here sets `project_doc_max_bytes` to 65536 or more in its Codex `config.toml`.

Not set up yet, on purpose: the Operator background service (`operator service install`, the owner's step).
