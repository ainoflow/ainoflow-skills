# Agent handoff Storage queue

Pass structured work between a producer workflow and a consumer using Ainoflow Storage JSON: list by prefix, filter by status, claim with `If-Match`, then patch to `done`.

## Problem

Two automations (or two agents) need a shared task queue. Chat transcripts and spreadsheets do not give you a conditional claim, so two consumers can pick the same row. You want JSON records under a category/key prefix, a list filter, and a version precondition so only one consumer wins the claim.

## Who it is for

n8n users who split intake and processing across workflows or agents. Teams that already use Ainoflow Storage for workflow state and want a queue pattern with documented ETag / `If-Match` (or `expectedVersion`) preconditions.

## Which Ainoflow services and why

| Service | Why |
| --- | --- |
| **Storage** (Data JSON) | Schema-free JSON by `category`/`key`. List supports `prefix` and repeatable `where=field:value`. `PUT`/`PATCH` accept `If-Match` or `?expectedVersion=`. Optional `expiresMs` / `expiresAt` on `PUT`/`POST` for scratch keys. `PATCH` does not set TTL. |

REST host: `https://api.ainoflow.io`.

n8n currently calls Storage via HTTP Request nodes in this template. The community package `@ainoflow/n8n-nodes-ainoflow` 1.0.7 includes a native Storage node.

## Flow

**Producer (Webhook)**

1. Receive a JSON task body. The webhook requires Header Auth credential `Webhook Auth`.
2. `PUT /api/v1/storage/json/{category}/{key}` with `status: queued` (key `tasks/{id}`; `/` encoded as `%2F`). PUT is an upsert: if the caller reuses the same `id`, the existing task is overwritten.
3. Optionally `PUT` a scratch record with `expiresMs` for short-lived worker state.

**Consumer (schedule)**

1. `GET /api/v1/storage/json/{category}?prefix=tasks/&where=status:queued&aggregate=true` (`aggregate=true` so n8n does not split a top-level array).
2. Take one item, `GET` it to read `ETag` and the stored body. Continue only when `status` is still `queued`.
3. `PATCH` `{ "status": "claimed" }` with `If-Match` set to that ETag. `412` means another worker claimed it; skip. Other non-200 claim statuses fail.
4. Run your processing stub.
5. `PATCH` `{ "status": "done" }` with `If-Match` from the claim response, then check that the HTTP status is `200`.

A lost race on write is `409` (re-read and re-apply). A failed precondition is `412`. They are different codes; see the Storage docs.

## Setup (under 10 minutes)

1. Create an Ainoflow account: [https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=agent-handoff-storage-queue](https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=agent-handoff-storage-queue)
2. Open App, select the project, open Keys, and issue an API key.
3. In n8n, add a **Header Auth** credential named `Ainoflow API`. Header name `Authorization`, value `Bearer` plus your key. Do not paste the key into HTTP Request nodes.
4. Add a **Header Auth** credential named `Webhook Auth`. Choose a header name and secret value. Callers of the enqueue webhook must send that header. Map it on **Enqueue webhook**.
5. Import `workflow.json`. Select `Ainoflow API` on every HTTP Request node.
6. Set **Producer Config** / **Consumer Config**: `storageCategory` (default `handoff-queue`), `taskPrefix` (`tasks/`), `scratchPrefix` (`scratch/`), `scratchExpiresMs` (`3600000` = one hour). Point the consumer processing Code node at your real work (HTTP, agent, etc.).
7. Run: `POST` the producer webhook with `{"title":"Review invoice","payload":{"id":"inv-1"}}` and the `Webhook Auth` header. Wait for the schedule (or execute the consumer branch) and confirm the record `status` is `done`.

## n8n.io listing

**Title:** Agent handoff queue using Ainoflow Storage JSON

**Description:** Producer writes queued task JSON to Ainoflow Storage; consumer lists by prefix and status, claims with If-Match, then patches done. Optional TTL on scratch keys. Sign up: https://www.ainoflow.io/signup?utm_source=n8n&utm_medium=template&utm_campaign=agent-handoff-storage-queue

## How n8n calls Ainoflow

n8n currently calls Storage via HTTP Request in this template. `@ainoflow/n8n-nodes-ainoflow` 1.0.7 ships a native Storage node if you prefer that for Storage-only steps later.

## Security

Use n8n credentials. Never paste API keys into node parameters or this JSON. Anyone with the same Ainoflow key can list and patch the same Storage category. Treat `handoff-queue` as shared workflow state.

Do not activate the enqueue webhook without `Webhook Auth`. The path is predictable; without Header Auth, anyone who can reach it can enqueue work that your consumer will process with your Ainoflow credential.

## REST calls in this template

Grounded on [Storage](https://docs.ainoflow.io/docs/api/storage?utm_source=n8n&utm_medium=template&utm_campaign=agent-handoff-storage-queue):

| Method | Path | Role |
| --- | --- | --- |
| `PUT` | `/api/v1/storage/json/{category}/{key}` | Upsert queued task (overwrites on reused id); scratch keys may pass `expiresMs` |
| `GET` | `/api/v1/storage/json/{category}` | List with `prefix`, `where=status:queued`, and `aggregate=true` |
| `GET` | `/api/v1/storage/json/{category}/{key}` | Read body and `ETag` before claim |
| `PATCH` | `/api/v1/storage/json/{category}/{key}` | JSON Merge Patch for `claimed` then `done`, with `If-Match` |
