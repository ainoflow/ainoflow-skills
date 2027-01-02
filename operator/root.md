# Operator instructions for this project

The root sessions read this file: the communication session the person talks to, and the monitor.

## Where tasks live and how one is added

A task is an open issue of this repository that an owner or member opened (`operator/development.json` > `issues`),
or an open pull request labelled `pipeline:handoff`. Issues enter in the order they were opened, one at a time.

## What discovery reads, and in what order

`node operator/discover.mjs` (profile `operator_discover`) reads the open pull requests, the issue queue, and the
runtime's jobs, waits and claims, and asks for each pull request's next phase by its milestone, as the
operator-development pack's discovery contract says. `--standalone` names the next skill per pull request by hand.

## What a task's run does, and where it ends

Each phase is one skill of the operator-development pack in slot `w1`: intake, plan, implement, review on Codex
(Claude when Codex is unavailable), verify, merge. A pull request ends merged by `operator-merge` only after the
owner's `owner:accepted` on its current head, or closed. Clarification runs in `c1` and changes documents only.

## Which checks decide

The `ci` workflow (`npm run verify` on Ubuntu and Windows) and the success factors `ai:verified` and `ai:reviewed`
on the same head (profile `pr_success_factors`).

## Decisions the person made

- This repository owns the contract of the `ainoflow` command (`docs/specs/integration.md`); `ainoflow/ainoflow-cli`
  builds it only after a change here is merged.
- Merging, tags, releases and rights are the owner's alone.
