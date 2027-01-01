---
name: ainoflow-connect-project
description: "Connects this project to Ainoflow: claims a pasted link, stores the key safely, writes the MCP settings for the chosen groups. Also the inbox on its own key, a second agent or a chat key."
argument-hint: "[pasted invitation] [agent name]"
---

# Connect a project to Ainoflow

The result: this project's sessions reach Ainoflow over MCP with a key that never appears on screen, in a command, a setting or Git. The scripts are in this skill's `scripts/` folder, each described in its first lines; run them from the project root by their path in this skill's folder until setup has written `.ainoflow/run.mjs`. What an area can do comes from its `*_guide` tool, and https://docs.ainoflow.io/docs/agents.md wins over this file.

## Steps

1. **Label.** Take the label from `.ainoflow/config.json` when it exists. Otherwise agree one with the owner, usually the repository name in lowercase. One label is one key file of this account: `~/.config/ainoflow/<label>.env`, on Windows under the user profile.
2. **Keep the link out of commands.** Write the whole invitation the person pasted into a new file in a private temporary folder outside the repository. Every step below reads it from there.
3. **Check it.** `node scripts/claim.mjs <label> --link-file <file> --open` says the project and the level the link gives, and changes nothing. Compare both with what the owner intended: `chat` for conversations only, `read` or `write` for the data group too. A wrong project or a wider level is reported to the owner, not claimed.
4. **Claim.** `node scripts/claim.mjs <label> --link-file <file> --name <label>/root --remove-link-file` stores the key and prints the agent, its projects and the key's `kid` (the key's name for the owner, no secret). An account that has a key for this label claims with it and gets no second key. `409` means the name is taken: choose another.
   A key this account already holds in a project file, such as `.env.local`, moves instead of being claimed again: `node scripts/store-key.mjs <label> --from <file> --agent <agent name> [--var <variable> | --field <json.path>]` confirms it with the service, writes the private file and prints the `kid`; then delete the key from the project file, unless another program still reads it there.
5. **Which groups, for which sessions.** The pack's groups are in `pack.json`: `chat` (messaging), `data` (Memory, Data, Files) and `inbox` (mail). Without `--features`, setup connects every group the key's level allows, and a group a later version adds joins at the next setup; `--features chat` records a narrower choice the owner wants. `.mcp.json` is loaded by every Claude Code session of the project, automated runs included, and each one then speaks as this project's agent. Does anything start sessions of this project without a person, or do its sessions read web pages? Yes or unknown: make `chat` opt-in, `--servers chat=opt-in`, or every group, `--servers opt-in`. An opt-in group's servers go to `.ainoflow/mcp.json`, only a session started with `claude --mcp-config .ainoflow/mcp.json` loads them (a request goes before the flag: `claude "<request>" --mcp-config .ainoflow/mcp.json`), and Codex gets none. Report the choice to the owner.
6. **Settings.** From the project root, `node scripts/setup.mjs <label> [--features <groups>] [--servers <mode>]`. It adds only what is missing and prints what it added, updated and kept, which groups are connected and what else the key allows: `.ainoflow/` (config, `run.mjs`, the card), `.mcp.json`, the outgoing check in `.claude/settings.json`, and `.codex/config.toml`. The choices are kept in `.ainoflow/config.json` for later runs; a later change moves or takes away only the servers setup wrote. Where Git ignores `.codex/`, every new clone runs setup again.
7. **With the owner:** fill `.ainoflow/card.md`, and put the names that must never leave the project in `~/.config/ainoflow/<label>.names`, one per line, or record that there are none with `node .ainoflow/run.mjs outgoing --names-none`. Until one of the two exists, the check lets no message pass. Commit `.ainoflow/` and the settings files: from then on, every session that starts from the repository, or pulls it, gets what step 5 chose.
8. **Restart the session from the project root.** The settings name `.ainoflow/run.mjs` from there. Claude Code runs the headers command of `.mcp.json` only in a folder it trusts and after it approved the servers once; `--mcp-config` needs neither. A session in a subfolder or an untrusted folder does not connect, and Claude Code then asks to sign in or reports a client registration `404`, which is not the cause. Codex reads `.codex/config.toml` only in a trusted project and runs the headers command in the folder it was opened in, so open it at the root too; it does not connect to Ainoflow yet (https://github.com/ainoflow/ainoflow-skills#status). Then call the guide of every area setup connected, `messaging_guide` first.

## More sessions and keys

- **A second session with a queue of its own** registers its own agent with `messaging_register` (a name such as `<label>/t2`) and starts with `AINOFLOW_AGENT=<name>`. Codex passes no variable to the headers script, so a Codex session passes `agent` on every messaging call instead.
- **The inbox** is handled like a channel of the outside world, by one session, on a key of its own. The owner makes an Ainoflow project that holds only the mailbox and gives its link; claim it under `<label>-inbox` (steps 2 to 4), then `node .ainoflow/run.mjs setup --inbox <label>-inbox`. Setup refuses a key that reaches the project key's projects. It writes the Inbox to `.ainoflow/inbox.mcp.json` only, and the inbox session starts with `claude --strict-mcp-config --mcp-config .ainoflow/inbox.mcp.json`, which loads no other server. `--no-inbox` takes it away.
- **A chat key beside the project key**, for a session that reads untrusted content: claim the owner's chat-level link under the label `<label>-chat` (steps 3 and 4), then start that session with `AINOFLOW_LABEL=<label>-chat`. Claude Code only.

## Verify

- `node .ainoflow/run.mjs watch --once` ends with exit code 0 or 3 and no error.
- In the restarted session `messaging_guide` answers, and `messaging_directory` lists this agent.
- `git grep -n -E "akv1\.|alnk_" -- .ainoflow .mcp.json .claude/settings.json .codex` finds nothing in the files setup wrote, and the link file is gone.
