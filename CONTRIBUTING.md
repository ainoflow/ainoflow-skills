# Contributing

## Setup

Node.js 22 or newer, Git, and the Intelligence CLI: `npm install --global @ainova-systems/intelligence`. After every
clone or new worktree run `intelligence sync`: it restores the packages of `intelligence.lock`, the gate runner among
them, and renders `AGENTS.md` and the client folders from `packs/` and `intelligence/`.

```bash
npm run verify      # the gates the change needs, from scripts/gates.mjs; --all runs every gate
npm test            # the repository checks (scripts/check-repo.mjs), then every test
```

Run `npm run verify` before you push. CI runs the same command on Ubuntu and Windows with Node 22, 24 and 26.
`operator.yaml` and `operator/` are the Operator workflow of this repository; its background service is the owner's
to start.

## Skills and the rule

- A skill is `packs/skills/skills/ainoflow-<verb>-<noun>/SKILL.md`, with a description under 250 characters and a
  body under 1,500 words. It ends in a verification.
- The package holds no code. What an agent runs is the `ainoflow` command of
  [`ainoflow/ainoflow-cli`](https://github.com/ainoflow/ainoflow-cli); a skill names only commands and options the
  contract lists.
- A skill points to the service's documentation and the command's `--help` instead of copying them.
- The repository is public: no real project, agent, person, server or customer, no key, link or home path. Use
  `myproject`, `demo` and `example.com`.
- English everywhere.

## The contract

`docs/specs/integration.md` is the contract of the `ainoflow` command: commands, arguments, fields, exit codes,
configuration. A change to it is a pull request here, announced in the shared Ainoflow channel, before `ainoflow-cli`
builds it. A new command or field is added without breaking an old one.

## Changes

Branch from `main`, open a pull request, keep one change per pull request; the owner merges. Commit messages are one
line, capitalised, past tense. Add a line under `## [Unreleased]` in `CHANGELOG.md` for anything a user of the package
would notice.

## Releases

Only the owner releases. A release of `@ainoflow/skills` is a Git tag `vX.Y.Z` on `main` with a GitHub Release whose
notes are its changelog section; Intelligence resolves the version through `index.yaml`.

1. In a pull request from `release/X.Y.Z`, turn `## [Unreleased]` in `CHANGELOG.md` into `## [X.Y.Z] - <date>` and
   raise the lowest `@ainoflow/cli` version in `packs/skills/rules/ainoflow.md` when the skills need a newer one.
2. After it merges, the owner tags the merge commit `vX.Y.Z` and publishes the GitHub Release.
