# Examples: business handoffs through Ainoflow

Five Agent Skills that show how two roles share structured state through Ainoflow, one writing and the other reading the same addresses. They are examples to copy and adapt, not part of the packages.

| Skill | When to use | Areas |
| --- | --- | --- |
| [`invoice-intake`](skills/invoice-intake/SKILL.md) | Vendor invoices arrive by email or PDF and wait for AP review | Inbox, Files, Data, Memory |
| [`expense-tracking-handoff`](skills/expense-tracking-handoff/SKILL.md) | An employee submits a report and receipts; finance reviews the same records | Data, Files, Memory |
| [`inbox-triage-to-storage`](skills/inbox-triage-to-storage/SKILL.md) | Inbound mail is routed into queues for specialist agents | Inbox, Data, Memory |
| [`research-notes-memory`](skills/research-notes-memory/SKILL.md) | A researcher and a writer share wiki-linked notes and progress | Memory, Data |
| [`vendor-onboarding-files`](skills/vendor-onboarding-files/SKILL.md) | Contracts and onboarding packets go to compliance with a checklist | Files, Data, Memory |

## Connect MCP

Connect the areas with the [`@ainoflow/skills`](../packs/skills/README.md) package: its `ainoflow-connect-project` skill keeps the key out of every configuration. Agents share these records when their keys belong to the same Ainoflow project. Call each area's `*_guide` tool first; where a page and a guide disagree, the guide is right.

## Try them

Copy-paste prompts are in [`prompts/`](prompts/), and smoke tests with their cleanup in [`TESTING.md`](TESTING.md). Use keys that contain `smoke-` and delete only those.
