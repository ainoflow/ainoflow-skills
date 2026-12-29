# Text expense tracker (no receipt images)

Track spending from a Telegram text message or a webhook. Storage holds monthly budget totals. Memory holds a human-readable monthly summary. Shield helps prevent duplicate runs when Telegram or the webhook retries.

This template replaces the older OCR-based Telegram expense and invoice-vs-budget flow: you send a text message such as lunch 12.50 EUR food instead of a receipt image.

## Problem

People still want a one-line text expense such as "I spent 12.50 on lunch" to update a monthly budget and reply with what is left.

## Who it is for

Anyone who used (or would have used) the Telegram expense / invoice-vs-budget templates and can type or paste a one-line expense. Finance-adjacent n8n bots that want structured totals plus a searchable monthly note.

## Which Ainoflow services and why

| Service | Why |
| --- | --- |
| **Storage** | Running monthly budget and per-category totals as JSON. `POST` create-if-absent writes the first month document (`409` if it already exists). Existing months are patched with `If-Match`. |
| **Memory** | Human-readable monthly summary with `[[wiki-links]]`, searchable later from n8n or MCP. |
| **Shield** | Idempotency protection on a key of source + chat id + message id. A retry of the same key does not acquire again, which helps prevent duplicate runs. |

REST host: `https://api.ainoflow.io`.

n8n currently calls Memory, Storage, and Shield via HTTP Request nodes. `@ainoflow/n8n-nodes-ainoflow` 1.0.7 includes a native Storage node; this template still uses HTTP Request for consistency.

## Flow

1. Telegram Trigger (or Webhook) receives text like `lunch 12.50 EUR food`. The webhook requires Header Auth credential `Webhook Auth`.
2. `POST /api/v1/shield/{key}` acquires a lock. The key is `expense-msg-{source}-{chatId}-{messageId}`. HTTP `201` with `acquired: true` continues. HTTP `409` with `acquired: false` is a duplicate and is skipped. HTTP `400`, `401`, and `429` fail (they are not duplicates).
3. A Code node parses description, amount, currency, and category. You can swap that node for an LLM later; if you do, put Guard rate limiting in front of the model.
4. `GET` the month budget JSON (`allowEmpty=true`) including `ETag`. If a stored `currency` differs from this expense, the run fails (this template does not add mixed currencies in one period). `monthlyBudget` on **Set Variables** is written on every successful expense and is the cap used for remaining. Compute new totals, then `PATCH` with `If-Match` when an ETag exists, or `POST` create-if-absent when the month document is missing. HTTP `412` (lost `If-Match`) or `409` (create-if-absent lost the race) re-reads and re-applies the merge in this same run, still holding the original Shield token. A second `412` after that in-workflow retry fails the run. Do not re-send the Telegram or webhook message to recover from `412`: a second delivery re-acquires the same Shield key and is skipped as a duplicate.
5. `GET` the Memory summary. On `200`, append a line. On `404`, `POST` create-if-absent. Any other GET status fails without writing.
6. `PUT /api/v1/shield/{key}/complete` with `X-Shield-Token` from acquire.
7. Telegram-originated messages get a Telegram reply. Webhook callers get the `Build reply` JSON via **Respond to Webhook** (remaining budget included).

Webhook `messageId`: pass `messageId` (and `chatId` when you have one) so retries share a Shield key. If `messageId` is omitted, the workflow generates a distinct key for that run, so a retry is processed as a new expense.

## Setup (under 10 minutes)

1. Create an Ainoflow account: [https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=expense-tracker-no-ocr](https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=expense-tracker-no-ocr)
2. Open App, select the project, open Keys, and issue an API key.
3. In n8n, add a **Header Auth** credential named `Ainoflow API`. Header name `Authorization`, value `Bearer` plus your key. Do not paste the key into HTTP Request nodes. Add a **Telegram** credential named `Telegram Bot` if you use that trigger.
4. Add a **Header Auth** credential named `Webhook Auth`. Choose a header name and secret value. Webhook callers must send that header. Map it on **Expense webhook**. If you only use Telegram, disable the webhook node.
5. Import `workflow.json`. Map `Ainoflow API` (and `Telegram Bot` if used) by name. Disable Telegram or Webhook so only one trigger is active.
6. Set variables: `storageCategory` (default `expenses`), `memoryCategory` (default `expenses`), `monthlyBudget` (default `500`), `defaultCurrency` (`EUR`). `monthlyBudget` is the cap written on each expense.
7. Run: send `lunch 12.50 EUR food` to the bot, or `POST` `{"text":"lunch 12.50 EUR food","messageId":"demo-1","chatId":"1"}` to the webhook with the `Webhook Auth` header. Telegram replies in chat. The webhook response body includes `remaining`. A second delivery with the same source, chat id, and `messageId` should skip the write.

## Live test (n8n)

`validate.sh live` replays REST only; it does not execute this workflow in n8n. Before undraft, import `workflow.json` and run:

1. Happy path: one text expense as in Setup step 7. Confirm Storage totals, Memory summary, Shield complete, and the Telegram or webhook reply.
2. Duplicate Shield skip: send the same source + `chatId` + `messageId` again. The run should skip the write (`acquired: false`).
3. Conflict retry (`409`/`412`): the workflow must re-read the budget, recompute totals, and `PATCH` with the new `If-Match` **in the same run**, without a second Shield acquire.

   Trigger it either way:

   - Two concurrent submissions with **different** `messageId` values (so Shield grants both) against the same month key. One write wins; the other should hit `409` (create-if-absent) or `412` (stale `If-Match`) and succeed via **Retry GET budget**.
   - Or force a stale ETag: after the workflow has read the budget, `PATCH` the same key from another client, then let the run write so `If-Match` returns `412`.

   Do not re-send the same Shield key to recover from `412`; that is a duplicate skip, not this retry.

## n8n.io listing

**Title:** Text expense tracker with Ainoflow Storage and Memory

**Description:** Telegram or webhook text expenses (for example lunch 12.50 EUR food) update Ainoflow Storage monthly totals and a Memory summary, then reply with remaining budget. Shield helps prevent duplicate runs on retries. Sign up: https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=expense-tracker-no-ocr

## How n8n calls Ainoflow

n8n currently calls Memory, Storage, and Shield via HTTP Request nodes. `@ainoflow/n8n-nodes-ainoflow` 1.0.7 includes a native Storage node if you prefer that for Storage-only steps later.

## Security

Use n8n credentials. Never paste API keys or Telegram tokens into node parameters or this JSON. Anyone with the same Ainoflow key can read expenses in that category. Add your own Telegram allow-list if you need to restrict who can send messages.

Do not activate the webhook without `Webhook Auth`. The path is predictable; without Header Auth, anyone who can reach it can record expenses using your Ainoflow credential.

## REST calls in this template

Grounded on [Storage](https://docs.ainoflow.io/docs/api/storage?utm_source=n8n&utm_medium=template&utm_campaign=expense-tracker-no-ocr), [Memory](https://docs.ainoflow.io/docs/api/memory?utm_source=n8n&utm_medium=template&utm_campaign=expense-tracker-no-ocr), and [Shield](https://docs.ainoflow.io/docs/api/shield?utm_source=n8n&utm_medium=template&utm_campaign=expense-tracker-no-ocr):

| Method | Path | Role |
| --- | --- | --- |
| `POST` | `/api/v1/shield/{key}` | Idempotency protection (acquire). `409` + `acquired: false` means duplicate. |
| `PUT` | `/api/v1/shield/{key}/complete` | Mark the lock completed (`X-Shield-Token`) |
| `GET` | `/api/v1/storage/json/{category}/{key}?allowEmpty=true` | Read monthly budget JSON and `ETag` |
| `POST` | `/api/v1/storage/json/{category}/{key}` | Create-if-absent for the first month document (`409` if it exists) |
| `PATCH` | `/api/v1/storage/json/{category}/{key}` | Merge-patch totals with `If-Match` when the month exists |
| `GET` | `/api/v1/memory/{category}/{key}` | Existing monthly summary (`200` append, `404` create, other statuses fail) |
| `POST` | `/api/v1/memory/{category}/{key}` | Create monthly summary markdown when GET returned 404 |
| `POST` | `/api/v1/memory/{category}/{key}/edit` | Append a line to the summary |
