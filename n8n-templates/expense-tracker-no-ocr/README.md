# Text expense tracker (no receipt images)

Track spending from a Telegram text message or a webhook. Storage holds monthly budget totals. Memory holds a human-readable monthly summary. Shield helps prevent duplicate runs when Telegram or the webhook retries.

This template replaces the older OCR-based Telegram expense and invoice-vs-budget flow: you send a text message such as lunch 12.50 EUR food instead of a receipt image.

## Problem

The older n8n expense templates were built around receipt images and Convert. That path is no longer the inbound story. People still want "I spent 12.50 on lunch" to update a monthly budget and reply with what is left.

## Who it is for

Anyone who used (or would have used) the Telegram expense / invoice-vs-budget templates and can type or paste a one-line expense. Finance-adjacent n8n bots that want structured totals plus a searchable monthly note.

## Which Ainoflow services and why

| Service | Why |
| --- | --- |
| **Storage** | Running monthly budget and per-category totals as JSON. `PATCH` (JSON Merge Patch) updates `spent` and `byCategory` without rewriting the whole document. |
| **Memory** | Human-readable monthly summary with `[[wiki-links]]`, searchable later from n8n or MCP. |
| **Shield** | Idempotency protection on the Telegram `message_id` (or webhook message id). A retry of the same id does not acquire again, which helps prevent duplicate runs. |

REST host: `https://api.ainoflow.io`.

A native n8n Memory node is not shipped yet. This template uses HTTP Request nodes. A native Memory node will follow. `@ainoflow/n8n-nodes-ainoflow` 1.0.7 includes a native Storage node; this template still uses HTTP Request for consistency.

## Flow

1. Telegram Trigger (or Webhook) receives text like `lunch 12.50 EUR food`.
2. `POST /api/v1/shield/{message-key}` acquires a lock for that message id. If the key already exists, skip (duplicate delivery).
3. A Code node parses description, amount, currency, and category. You can swap that node for an LLM later; if you do, put Guard rate and concurrency limits in front of the model.
4. `GET` the month budget JSON (`allowEmpty=true`), compute new totals, `PATCH` Storage.
5. Write or append the Memory summary for `{yyyy-mm}`.
6. `PUT /api/v1/shield/{key}/complete` with `X-Shield-Token` from acquire.
7. Reply with amount recorded and remaining budget.

## Setup (under 10 minutes)

1. Create an Ainoflow account: [https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=expense-tracker-no-ocr](https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=expense-tracker-no-ocr)
2. Open App, select the project, open Keys, and issue an API key.
3. In n8n, add a **Header Auth** credential named `Ainoflow API`. Header name `Authorization`, value `Bearer` plus your key. Do not paste the key into HTTP Request nodes. Add a **Telegram** credential named `Telegram Bot` if you use that trigger.
4. Import `workflow.json`. Map `Ainoflow API` (and `Telegram Bot` if used) by name. Disable Telegram or Webhook so only one trigger is active.
5. Set variables: `storageCategory` (default `expenses`), `memoryCategory` (default `expenses`), `monthlyBudget` (default `500`), `defaultCurrency` (`EUR`). Adjust `monthlyBudget` to your real cap.
6. Run: send `lunch 12.50 EUR food` to the bot, or `POST` `{"text":"lunch 12.50 EUR food","messageId":"demo-1","chatId":"1"}` to the webhook. You should get remaining budget back. A second delivery with the same `messageId` should skip the write.

## n8n.io listing

**Title:** Text expense tracker with Ainoflow Storage and Memory

**Description:** Telegram or webhook text expenses (for example lunch 12.50 EUR food) update Ainoflow Storage monthly totals and a Memory summary, then reply with remaining budget. Shield helps prevent duplicate runs on retries. Sign up: https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=expense-tracker-no-ocr

## Native n8n node

A native n8n Memory node is not shipped yet. A native Memory node will follow. HTTP Request nodes call Memory, Storage, and Shield. `@ainoflow/n8n-nodes-ainoflow` 1.0.7 includes a native Storage node if you prefer that for Storage-only steps later.

## Security

Use n8n credentials. Never paste API keys or Telegram tokens into node parameters or this JSON. Anyone with the same Ainoflow key can read expenses in that category. This template does not implement per-user access separation; lock down the Telegram bot with your own allow-list if you need one.

## REST calls in this template

Grounded on [Storage](https://docs.ainoflow.io/docs/api/storage), [Memory](https://docs.ainoflow.io/docs/api/memory), and [Shield](https://docs.ainoflow.io/docs/api/shield):

| Method | Path | Role |
| --- | --- | --- |
| `POST` | `/api/v1/shield/{key}` | Idempotency protection (acquire). `409` + `acquired: false` means duplicate. |
| `PUT` | `/api/v1/shield/{key}/complete` | Mark the lock completed (`X-Shield-Token`) |
| `GET` | `/api/v1/storage/json/{category}/{key}?allowEmpty=true` | Read monthly budget JSON |
| `PATCH` | `/api/v1/storage/json/{category}/{key}` | Merge-patch totals |
| `GET` | `/api/v1/memory/{category}/{key}` | Existing monthly summary (404 -> create) |
| `PUT` | `/api/v1/memory/{category}/{key}` | Create monthly summary markdown |
| `POST` | `/api/v1/memory/{category}/{key}/edit` | Append a line to the summary |
