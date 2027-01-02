---
name: ainoflow-connect-project
description: "Connects this project to Ainoflow with the ainoflow command: says what is connected, accepts a pasted invitation, writes the settings. Also a connection for one session and a second agent."
argument-hint: "[pasted invitation] [agent name]"
---

# Connect a project to Ainoflow

The result: this project's sessions reach Ainoflow through the `ainoflow` command (rule `ainoflow` names the version), with a key that never appears on screen, in a command, a setting or Git, and the owner knows what is connected and what is not checked. What each area can do is in https://docs.ainoflow.io/docs/agents.md and the pages it links; they win over this file.

## Steps

1. **What is there.** `ainoflow status`. It names the project, its label and where the label came from (the repository of `origin`, or `.ainoflow/config.json`), and whether this account holds the label's key, with the agent, project and level. When the command is missing, it is installed once per machine (`npm install -g @ainoflow/cli`) by whoever maintains the machine: say so and stop. When the key is there with the project and level the owner intended, go to step 5.
2. **Keep the link out of commands.** Write the whole invitation the person pasted, as it is, into a new file in `~/.config/ainoflow/incoming/`. Never echo it, and never put it in a command line.
3. **Check it.** `ainoflow connect --link-file <file> --check` shows the project, the level and the end of the link, and changes nothing. Compare both with what the owner intended: `chat` for conversations only, `read` or `write` for shared data too. A wrong project or a wider level goes to the owner, unclaimed.
4. **Claim.** `ainoflow connect --link-file <file>`, with `--name <agent>` when the agent should not be `<label>/root`, and `--label <label>` only for a label the committed `.ainoflow/config.json` names; the command accepts no other. It stores the key, deletes the file, checks the key and prints `status`. An account that holds the label's key already claims with it and gets no second key; a name that is taken is refused: choose another.
5. **Settings.** `ainoflow setup` writes `.ainoflow/`, the card, the allow rules and the hooks for the clients it finds (`--clients claude,codex` names them), adds only what is missing, and prints the policy in force and what each client cannot check. Report those lines to the owner as they are. `--mcp` also writes MCP settings for the clients that support them; the skills work without.
6. **With the owner:** fill `.ainoflow/card.md`; put the names that must never leave the project in `~/.config/ainoflow/<label>.names`, one per line, or record that there are none with `ainoflow outgoing --names-none`. Until one of the two exists, nothing is sent. Commit `.ainoflow/` and the settings files: until `.ainoflow/config.json` is committed, commands that send or write answer "run `ainoflow setup` first", so the choice of which sessions act for the agent is always a committed one.
7. **Check.** `ainoflow doctor` reports what is wrong and what it recommends. Show its findings to the owner; change nothing it only recommends without the owner's yes.

## More sessions and keys

- **A second session with a queue of its own:** `ainoflow agent register <label>/<role>`, then start that session with `AINOFLOW_AGENT=<label>/<role>`.
- **A connection for one session**, for a key of another Ainoflow project, such as a quarantine project for content from outside or a project that holds only a mailbox: first `ainoflow connection add <name> --label <label>-<name> --areas <areas> --sessions <name>`, with `--untrusted` when that session reads content from outside, and commit `.ainoflow/config.json`; then claim its link with `--label <label>-<name>` (steps 2 to 4). The command takes a label only once the committed configuration names it. That session starts with `AINOFLOW_CONNECTION=<name>`. When and why: ainoflow-best-practices.

## Verify

- `ainoflow status` shows the key of the label, with the intended project and level.
- `ainoflow doctor` reports no error, and the owner saw its recommendations.
- `git grep -n -E "akv1\.|alnk_" -- .ainoflow .claude .codex` finds nothing, and the invitation file is gone.
