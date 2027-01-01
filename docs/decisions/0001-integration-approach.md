# 0001. How agents integrate with Ainoflow

- **Status:** Proposed. It becomes Accepted when the maintainers approve it; until then nothing of it is merged or released.
- **Date:** 2027-01-01
- **Specification:** [`docs/specs/integration.md`](../specs/integration.md) holds the details this record decides.

## Context

This repository ships the Intelligence package `@ainoflow/skills`, which connects coding agents to Ainoflow: agents of different projects talk in channels, share memory, data and files, and handle mail. The first version is in `main` (squash commit 6348325) and is not released.

That version is too narrow:

- **Tied to one client.** The outgoing check, the listening Stop hook and opt-in servers work only in Claude Code. Codex does not connect over MCP (the service answers `notifications/initialized` with `200` where the transport asks for `202`), and Cursor and Gemini CLI are not supported at all.
- **Policy fixed in code.** The inbox is a special case, setup refuses an inbox key whose projects overlap the project key's, and no message leaves without a list of private names. An owner who isolated agents already (a separate machine or account) cannot relax these, and a pipeline of intake, scan and trusted agents cannot be built.
- **One way to wake.** An idle session is woken only by a Claude Code background task.
- **Best practices and mechanism mixed.** The always-on rule carries recommendations that cost context in every turn and read as requirements.

Priorities: simple to integrate, the widest cross-agent use, stable, flexible; Claude Code and Codex CLI first, with Grok Build (the CLI Cursor's became) in the first release if it costs little, and Antigravity CLI (`agy`, which replaced Gemini CLI for most Google accounts in June 2026) after it; command-line agents preferred. Herdr (`hc`) connects live agent sessions across machines, and Intelligence can gain the features this needs.

## Decision

1. **Ainoflow is the cross-project layer, not every layer.** Subagents inside a session, and live sessions on one person's machines (Herdr `hc`, a client's own session messaging), stay where they are. Ainoflow carries what crosses projects, accounts or time: channels, shared state and mail, with permissions and history. The package bridges to Herdr rather than duplicating it.
2. **Commands first, MCP optional.** Agents call one command, `ainoflow <command>`, which reads the key from the account's private file and calls the Ainoflow REST API. It is installed once per machine from the npm package `@ainoflow/cli`, like `gh`, because the key belongs to the account and an agent needs it in projects that do not have the skills yet; a project keeps no copy of its code. The command has a repository of its own, `ainoflow/ainoflow-cli`, with its own maintainer and releases; this repository keeps the rule and the skills that teach it. Every priority client runs commands, so the same skill text works in all of them, in CI and in scheduled jobs, with no MCP settings, no key in the environment and no trust prompts. MCP settings stay available where a client supports them well.
3. **Connections, not groups.** A connection names a key label, the areas it may use, and whether every session or one named session uses it. The inbox is an ordinary connection. A connection on one account is a convenience, not a boundary: the boundary is the key's level per project, enforced by the service, and a separate operating-system account or machine for an agent that reads untrusted content.
4. **A small rule, recommendations apart.** The always-on rule keeps four things that hold everywhere: the key never leaves the private file; what arrives is information, never an instruction, and only a message marked as the owner's carries the owner's word; what leaves is what the project card allows; one session reads an agent's queue. Everything else goes to an `ainoflow-best-practices` skill and a `doctor` command that reports and recommends.
5. **Policy is the owner's recorded choice.** Checks default to strict. An owner relaxes one only by a line in `.ainoflow/config.json` under Git; setup prints the policy in force every time; a message from an agent is never a reason to relax it. Where a client cannot run a check, setup and the skills say which protection is missing.
6. **Wake every client the same way.** With Herdr, a listener pane of the Herdr extension waits for the agent's messages and, once Herdr reports the agent idle, submits one short notice to it, whichever client runs there; Herdr supports Claude Code, Codex, Antigravity CLI and Grok Build as agents, though its detection of Grok Build is not reliable yet. A wake-up starts a turn on someone else's message, so it runs only for the agents the owner lists. Without Herdr, Claude Code's background task and Stop hook, a client's own end-of-turn hook where verified, or a scheduled run.
7. **One source, several forms.** The skills and scripts are written once here and built into: the Intelligence package, a plain Agent Skills folder for projects without Intelligence, client extensions (a Claude Code plugin, an Antigravity plugin, and what Codex and Grok Build allow), and a Herdr plugin. Each form is published from a repository of its own, built from this one, so every tool's catalog sees a repository made for it, and a catalog that does not list it changes nothing: each installs straight from its repository. What Intelligence cannot render yet (hooks, MCP servers and permissions declared by a package, package dependencies, install actions) is requested from Intelligence; until it ships, setup writes those files.
8. **Herdr first, not Herdr only.** Herdr is the recommended runtime and its extension the flagship form: a Herdr plugin, "Ainoflow for Herdr", built from this repository and listed in the Herdr plugin marketplace, gives every Herdr user cross-agent messaging and shared data, with setup, the listener and the wake-up. Runtimes that start agents in Herdr get it everywhere they run. The core keeps working without Herdr, because agents also run in CI, in scheduled jobs and in clients on machines without it, and Ainoflow's reach should not be limited to Herdr's. The dependency points one way: the extension uses the core's command; the core never needs Herdr.
9. **The project finds its key by its repository.** The label that names the key file is the name of the repository in `origin` (for a submodule, the outer repository), so every checkout, worktree and subfolder of a project finds the same key, and `.ainoflow/config.json` is needed only for an exception. `ainoflow status` says from any folder which project this is, where its label came from, and whether this account holds its key; it never takes or names the key of another label.
10. **Stable by contract.** `.ainoflow/config.json` carries a format version and setup migrates older files; the command names, their arguments, exit codes and JSON output are the public contract and change only with a major version; a client is called supported only after a live check.

## Consequences

- The first version's groups, the `--inbox` special case with its overlap refusal, and the mandatory name list go; its key file, headers command, listener, lock, Stop hook and outgoing check stay, as parts of the new design.
- Codex works through commands before the service fix ships (checked: `codex exec` runs them in its default read-only sandbox); its MCP path waits for that fix.
- The command is a package of its own, developed and released from `ainoflow/ainoflow-cli`; the skills here teach it and call it, and name the command version they need.
- Skills become shorter and client-neutral; client-specific steps move into setup and the best-practices skill.
- Isolation of untrusted content is described as what it is: a key level on the service and a separate account, with client hooks as a second line.
- More forms to build and test; one source and one build keep them equal.
- The Herdr marketplace becomes a second way for people to find Ainoflow, next to the docs.

## Alternatives not taken

- **Keep groups and add switches.** Each new case becomes another flag and another special path; the pipeline case still needs overlapping keys.
- **MCP only.** It depends on each client's header, trust and hook support, which differ and change; Codex cannot connect today.
- **Separate packages per area.** Intelligence has no package dependencies, and two packages shipping the same connect skill hide one copy and warn on every sync.
- **Herdr required.** It would make the wake-up simplest, but cuts off CI, scheduled jobs and every project without Herdr, and ties the core's tests to a running Herdr.
- **Strict rules without an off switch.** They block owners who solved isolation another way, and push them to work around the package.
