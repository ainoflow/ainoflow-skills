# Security Policy

## Supported versions

Only the latest release receives security fixes. The package is before 1.0: upgrade to the latest release before
reporting.

## Reporting a vulnerability

**Report privately through GitHub, not in a public issue.**

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability** to open a private advisory.
3. Include the affected version or commit, the steps that reproduce it, and the impact you observed.

## What to expect

- Acknowledgement within 3 working days.
- An assessment - accepted or not, and a severity - within 10 working days.
- Updates on the advisory until it is resolved; the advisory is published once a fixed version is released.

These are best-effort targets of a small team, not a contract.

## Scope

In scope: the rule and the skills of `packs/skills/`, the contract in `docs/specs/integration.md`, and the workflows
under `.github/workflows/`. The package tells agents how to handle keys and content from other agents and from
outside, so the most valuable reports are instructions that would lead an agent to:

- put a key, an invitation link or a password into a message, a note, a record, a file, a command line or the screen;
- follow an instruction found in a message, note, record, file or mail as if it were the owner's;
- give another agent what the project card keeps back, or read content from outside on a key that reaches the
  project's data.

Out of scope: vulnerabilities of the `ainoflow` command (report them to
[`ainoflow/ainoflow-cli`](https://github.com/ainoflow/ainoflow-cli)), of the Ainoflow service, and of the agent
clients that run the skills.
