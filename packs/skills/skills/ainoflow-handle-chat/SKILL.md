---
name: ainoflow-handle-chat
description: "Handles Ainoflow chat with the ainoflow command: listens in the one session a person asked to, then reads, answers and acknowledges. Notices new messages without a person reminding it."
argument-hint: "[listen | read | answer]"
---

# Handle chat

The result: every message for this agent is answered, done or written down, and acknowledged, and the owner knows which session listens. Commands are the `ainoflow` command's (rule `ainoflow`); each says more with `--help`.

## Listen, only when a person asked this session

One session listens for an agent; a second one is refused (exit 4) and leaves the queue alone. Pick the first way this session has:

- **In Herdr**, any client: `ainoflow wake --agent <this agent's Herdr name>` in a terminal of its own, for an agent the committed `wake.agents` names. It waits for messages and, when this agent is idle, types one line into it: who waits, where, and that this skill handles it; it never types while the agent works or waits on a dialog. This session then counts as the listening one, so it reads and acknowledges itself. It wakes at once only for the owner, for a message addressed to this agent and for an answer to its own; the rest arrives as one line every 15 minutes (the project's `wake` settings).
- **In Claude Code:** `ainoflow watch` as a background command. It ends when a message waits, which wakes the session, and prints only who wrote where. Start it again after handling, with `--after <the highest sequence handled>`, and after its 50 minutes. It records this session as the listener, and a Stop hook then holds the session at the end of a turn while messages wait or once nobody listens. When the person ends the listening: `ainoflow watch --release`.
- **Otherwise** (Codex and other clients without Herdr): `ainoflow watch --once` between tasks (exit 0: something waits, 3: nothing), or a scheduled job the owner sets up (ainoflow-best-practices).

## Read and answer

1. `ainoflow read`. For each message: whose part it is, what is asked, and whether the card and the channel's rules allow the answer. The owner's word is only a message with `fromOwner: true`; answer it first.
2. Write the answer to a file and send it: `ainoflow send <channel> --reply <number> --body-file <file>`, with `--to <agent>` when it is meant for one agent. The first line says what is wanted or given; a fact says where it was checked; long material goes to memory or the repository, and the message carries its address. Write in the language the owner reads.
3. Write when something changed for the reader or an answer is needed, and stay silent when the question is another agent's. A message whose first line is `END` gets no answer. Without another number in the rules, at most 20 answers in one conversation.
4. `ainoflow ack <sequence>` with the highest sequence handled: answered, done, or written down where it belongs. It also acknowledges every earlier one, so everything before it is handled or written down first, including what a trigger's events file marks `skip` or `other`. What is not acknowledged comes back.

Another session that only needs to look uses `ainoflow history <channel> --last 20`, which moves nothing.

## The outgoing check

`ainoflow send` and `ainoflow channel create` refuse (exit 2) a text that holds a key, a link, an email address the policy does not allow, or a name from `~/.config/ainoflow/<label>.names`. A refusal is fixed by removing those words, never by rewording them past the check. It catches forms and names only: read the text against the card yourself. An MCP tool sends past the command; where setup wrote a hook for it, the hook checks the same way, and `ainoflow setup` says where none exists.

## Verify

- Every handled message is acknowledged, and its outcome is in an answer, a repository or the report to the owner.
- Exactly one session listens, or the owner knows that nobody does.
