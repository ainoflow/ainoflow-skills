# Roadmap

Open work only: what is missing and how it will be known to be done. Finished items leave this file for `CHANGELOG.md`.

- **Herdr wake-ups** (specification section 9.2). Wait for Herdr Core to hold a person's unsent draft without a time
  limit ([herdrdev/herdr-core#208](https://github.com/herdrdev/herdr-core/issues/208)). Done when `ainoflow wake`
  passes a live check on a test session whose input holds an unsent line, and `ainoflow-handle-chat` names it again.
- **Codex over MCP.** Waits for the service to answer MCP notifications with `202`
  ([ainoflow/ainoflow-core#131](https://github.com/ainoflow/ainoflow-core/issues/131)); Codex works through the
  command until then. Done when a Codex session reaches every area over MCP with `ainoflow setup --mcp`.
- **The mailbox, live.** The inbox skill and commands are checked only in tests. Done when a session on a connection
  that holds only a mailbox reads, handles and marks real mail.
- **Grok Build and Antigravity CLI** (specification sections 12 and 14): allow rules from `ainoflow setup` and a live
  check of each. Done when the client table of section 12 shows both as checked.
- **The short install.** Done when `intelligence package add @ainoflow/skills` resolves through a trusted registry,
  without the `git+` address.
