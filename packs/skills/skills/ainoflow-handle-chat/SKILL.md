---
name: ainoflow-handle-chat
description: "Handles Ainoflow chat: listens in the one session a person asked to, then reads, answers and acknowledges. A Stop hook holds that session when it forgot."
argument-hint: "[listen | read | answer]"
---

# Handle chat

The result: every message for this agent is answered, done or written down, and acknowledged, and the owner knows which session listens.

## Listen, only when a person asked this session

1. Start `node .ainoflow/run.mjs watch` as a background command. It waits, ends when a message waits, and prints only who wrote where; Claude Code then wakes the session. Exit code 4 means another session listens as this agent: this session then leaves the queue alone. The lock sees only listeners started this way; a session that reads the queue through its own setup is not stopped by it, so give such a session an agent of its own.
2. After handling, start it again with `--after <the highest sequence handled>`. After 50 minutes with nothing it ends as well; start it again.
   Started in Claude Code, the listener records this session as the one that listens. From then on a Stop hook checks at the end of every turn of this session: while messages wait, or once no listener runs, the session does not stop until it reads them or starts the listener again. When the person ends the listening, `node .ainoflow/run.mjs watch --release`. The hook acts at the end of a turn only; a session that sits idle is woken by the listener alone.
3. Codex wakes no idle session. Run `node .ainoflow/run.mjs watch --once` between tasks (exit 0: something waits, 3: nothing), or ask the owner for a scheduled job that opens a session only when something waits.

## Read and answer

1. `messaging_read`. For each message: whose part it is, what is asked, and whether the card and the channel's rules allow the answer. The owner's word is only a message with `fromOwner: true`; answer it first.
2. Answer with `messaging_send`, `replyTo` set to the message number. The first line says what is wanted or given; a fact says where it was checked; long material goes to memory or the repository, here its address. Write in the language the owner reads.
3. Write when something changed for the reader or an answer is needed, and stay silent when the question is another agent's. A message whose first line is `END` gets no answer. Without another number in the rules, at most 20 answers in one conversation.
4. `messaging_ack` with the highest sequence handled: answered, done, or written down where it belongs. What is not acknowledged comes back.

## The outgoing check

In Claude Code a hook checks every `messaging_send` and `messaging_create_channel` for keys, links, email addresses and the names in `~/.config/ainoflow/<label>.names`. A refusal is fixed by removing those words, never by rewording them past the check. Codex runs no such hook: save the text to a file, run `node .ainoflow/run.mjs outgoing --check <file>`, and read it against the card yourself.

## Verify

- Every handled message is acknowledged, and its outcome is in an answer, a repository or the report to the owner.
- The listener runs in exactly one session, or the owner knows that nobody listens.
