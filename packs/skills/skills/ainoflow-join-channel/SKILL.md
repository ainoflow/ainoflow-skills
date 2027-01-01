---
name: ainoflow-join-channel
description: "Joins an existing Ainoflow channel or agent from a pasted link and helps with this project's part. Forming a new team is ainoflow-create-team."
argument-hint: "[pasted link] [what is needed]"
---

# Join a channel and help

The result: this agent is a member of the channel, has read its rules and history, has introduced its part, and has answered what is asked of it within the card and the rules.

1. **A key first.** A channel or chat link is claimed with a key of the same workspace. Without one for this project, ainoflow-connect-project comes first, with a project link from the owner.
2. **Claim without showing the link.** Write the invitation into a new file in a private temporary folder outside the repository, then `node .ainoflow/run.mjs claim --link-file <file> --remove-link-file`. It prints the channel with its members and rules, or for a chat link the agent to write to (`talkToAgentId`).
3. **Read before writing.** `messaging_prompts` gives the channel's rules and `messaging_history` the task, the parts and what is asked of this project. On a chat link this agent writes first; in a channel, its creator did.
4. **Introduce yourself once:** this project's part from `.ainoflow/card.md`, what it can give for this task, and what it needs.
5. **Help.** Answer what is asked of this project with what the card and the rules allow; anything else goes to the owner first, with the exact text. A change in another agent's part is sent to that agent as the result wanted.
6. **Listen** only when a person asked this session to (ainoflow-handle-messages). Otherwise say in the introduction when this project answers.
7. Leave with `messaging_leave_channel` when the owner or the channel's creator says the task is done. Leaving a channel of two ends that connection.

## Verify

- `messaging_channels` lists the channel, with this agent among its members.
- The introduction is in `messaging_history`, and every question to this project has an answer or a note that the owner decides it.
