#!/usr/bin/env bash
# Validate n8n templates: static JSON/secret/dash checks, or live REST replay.
# Usage: bash n8n-templates/validate.sh static|live <template|all>
# Never enable xtrace: the live key must not be printed.

set -euo pipefail
set +x

if [ "${1:-}" = "-x" ] || [ "${-#*x}" != "${-}" ]; then
  echo "error: do not run this script with xtrace (the API key must not be printed)" >&2
  exit 2
fi

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
TEMPLATES_DIR="${SCRIPT_DIR}"

ALL_TEMPLATES=(ai-agent-shared-memory agent-handoff-storage-queue expense-tracker-no-ocr)
API_HOST="https://api.ainoflow.io"

MODE="${1:-}"
TARGET="${2:-all}"

usage() {
  echo "Usage: bash n8n-templates/validate.sh static|live <template|all>" >&2
  exit 2
}

[ "${MODE}" = "static" ] || [ "${MODE}" = "live" ] || usage

if [ "${TARGET}" = "all" ]; then
  SELECTED=("${ALL_TEMPLATES[@]}")
else
  found=0
  for t in "${ALL_TEMPLATES[@]}"; do
    if [ "${t}" = "${TARGET}" ]; then
      found=1
      break
    fi
  done
  if [ "${found}" -ne 1 ]; then
    echo "error: unknown template '${TARGET}'" >&2
    usage
  fi
  SELECTED=("${TARGET}")
fi

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

pass() {
  echo "OK: $*"
}

enc() {
  jq -nr --arg s "$1" '$s|@uri'
}

# --- static ---

check_workflow_json() {
  local file="$1"
  jq empty "${file}" || fail "${file}: invalid JSON"

  if grep -q "Bearer" "${file}"; then
    fail "${file}: contains 'Bearer'"
  fi

  if jq -e '
    [.. | objects | .credentials? | objects | .. | objects | select(has("id"))] | length > 0
  ' "${file}" >/dev/null; then
    fail "${file}: credentials object contains an id"
  fi

  if jq -e 'has("pinData")' "${file}" | grep -q true; then
    fail "${file}: pinData must be stripped"
  fi

  if jq -e '.meta != null and .meta.instanceId != null' "${file}" >/dev/null; then
    fail "${file}: meta.instanceId must be stripped"
  fi

  if grep -Eiq 'sk-[A-Za-z0-9]{8,}|aino_[A-Za-z0-9]{8,}|eyJ[A-Za-z0-9_-]{20,}' "${file}"; then
    fail "${file}: API-key-looking string"
  fi

  pass "${file}: json, no Bearer, no credential id, no key-like secrets"
}

check_added_file_prose() {
  local file="$1"
  if grep -n -F $'\xe2\x80\x94' "${file}" >/dev/null; then
    fail "${file}: em dash (U+2014) is not allowed; use ASCII hyphen"
  fi
  if grep -n -F $'\xe2\x80\x93' "${file}" >/dev/null; then
    fail "${file}: en dash (U+2013) is not allowed; use ASCII hyphen"
  fi
  if grep -Eiq 'exactly-once|exactly once' "${file}"; then
    fail "${file}: forbidden phrase exactly-once / exactly once"
  fi
  if grep -Eiq 'gdpr' "${file}"; then
    fail "${file}: forbidden GDPR claim"
  fi

  if grep -n -E 'OCR' "${file}" >/dev/null; then
    if [ "${file}" = "${TEMPLATES_DIR}/expense-tracker-no-ocr/README.md" ]; then
      local bad
      bad=$(grep -n -E 'OCR' "${file}" | grep -v 'replaces the older OCR-based' || true)
      if [ -n "${bad}" ]; then
        echo "${bad}" >&2
        fail "${file}: OCR is only allowed in the migration sentence"
      fi
    else
      fail "${file}: OCR is not allowed outside the expense README migration sentence"
    fi
  fi
}

run_static() {
  local slug file
  for slug in "${SELECTED[@]}"; do
    file="${TEMPLATES_DIR}/${slug}/workflow.json"
    [ -f "${file}" ] || fail "missing ${file}"
    check_workflow_json "${file}"
  done

  # Prose rules on README and workflow JSON only (this script holds the grep
  # patterns and would otherwise match itself).
  local f
  while IFS= read -r f; do
    check_added_file_prose "${f}"
  done < <(find "${TEMPLATES_DIR}" -type f \( -name 'README.md' -o -name 'workflow.json' \))

  pass "static checks passed for: ${SELECTED[*]}"
}

# --- live ---

RESPONSE_BODY=""
RESPONSE_CODE=""
RESPONSE_HEADERS=""

ainoflow_request() {
  local method="$1"
  local url="$2"
  shift 2
  local body_file hdr_file
  body_file=$(mktemp)
  hdr_file=$(mktemp)
  # The key is only passed to curl as a header; it is never echoed.
  RESPONSE_CODE=$(curl -sS -D "${hdr_file}" -o "${body_file}" -w "%{http_code}" \
    -X "${method}" "${url}" \
    -H "Authorization: Bearer ${AINOFLOW_API_KEY}" \
    "$@")
  RESPONSE_BODY=$(cat "${body_file}")
  RESPONSE_HEADERS=$(cat "${hdr_file}")
  rm -f "${body_file}" "${hdr_file}"
}

assert_code() {
  local wanted="$1"
  local label="$2"
  case "|${wanted}|" in
    *"|${RESPONSE_CODE}|"*)
      pass "${label}: HTTP ${RESPONSE_CODE}"
      ;;
    *)
      echo "body (truncated): $(printf '%s' "${RESPONSE_BODY}" | head -c 500)" >&2
      fail "${label}: expected HTTP ${wanted}, got ${RESPONSE_CODE}"
      ;;
  esac
}

assert_json() {
  local expr="$1"
  local label="$2"
  if ! printf '%s' "${RESPONSE_BODY}" | jq -e "${expr}" >/dev/null; then
    echo "body (truncated): $(printf '%s' "${RESPONSE_BODY}" | head -c 500)" >&2
    fail "${label}: jq '${expr}' failed"
  fi
}

header_value() {
  local name="$1"
  printf '%s' "${RESPONSE_HEADERS}" | awk -v n="${name}" '
    BEGIN { IGNORECASE=1 }
    tolower($1) == tolower(n)":" {
      sub(/^[^:]+:[[:space:]]*/, "")
      sub(/\r$/, "")
      print
      exit
    }'
}

CREATED_MEMORY=()
CREATED_STORAGE=()
CREATED_SHIELD=()
CREATED_GUARD=()

cleanup_live() {
  local item cat key
  for item in "${CREATED_MEMORY[@]+"${CREATED_MEMORY[@]}"}"; do
    cat="${item%%|*}"
    key="${item#*|}"
    curl -sS -o /dev/null -w "" -X DELETE \
      "${API_HOST}/api/v1/memory/$(enc "${cat}")/$(enc "${key}")" \
      -H "Authorization: Bearer ${AINOFLOW_API_KEY}" || true
  done
  for item in "${CREATED_STORAGE[@]+"${CREATED_STORAGE[@]}"}"; do
    cat="${item%%|*}"
    key="${item#*|}"
    curl -sS -o /dev/null -w "" -X DELETE \
      "${API_HOST}/api/v1/storage/json/$(enc "${cat}")/$(enc "${key}")" \
      -H "Authorization: Bearer ${AINOFLOW_API_KEY}" || true
  done
  for item in "${CREATED_SHIELD[@]+"${CREATED_SHIELD[@]}"}"; do
    curl -sS -o /dev/null -w "" -X DELETE \
      "${API_HOST}/api/v1/shield/$(enc "${item}")" \
      -H "Authorization: Bearer ${AINOFLOW_API_KEY}" || true
  done
  for item in "${CREATED_GUARD[@]+"${CREATED_GUARD[@]}"}"; do
    curl -sS -o /dev/null -w "" -X DELETE \
      "${API_HOST}/api/v1/guard/$(enc "${item}")/policies" \
      -H "Authorization: Bearer ${AINOFLOW_API_KEY}" || true
  done
}

live_ai_agent_shared_memory() {
  local prefix="$1"
  local cat="${prefix}-notes"
  local key="notes/session-smoke"
  local guard_key="${prefix}-llm"
  local md

  CREATED_GUARD+=("${guard_key}")
  CREATED_MEMORY+=("${cat}|${key}")

  ainoflow_request POST \
    "${API_HOST}/api/v1/guard/$(enc "${guard_key}")/counter?rateMax=60&rateWindow=3600&returnSuccess=true"
  assert_code "200" "guard counter"
  assert_json '.allowed == true and .verdict == "allow"' "guard allowed"

  md=$'---\ntitle: Smoke session\ntags: [n8n, smoke]\n---\n\n# Smoke session\n\nNote for [[notes/session-smoke]].\n'
  ainoflow_request PUT \
    "${API_HOST}/api/v1/memory/$(enc "${cat}")/$(enc "${key}")" \
    -H "Content-Type: text/markdown" \
    --data-binary "${md}"
  assert_code "200|201" "memory PUT"
  assert_json '.key == "notes/session-smoke" and .version != null and .etag != null' "memory PUT fields"

  ainoflow_request POST \
    "${API_HOST}/api/v1/memory/$(enc "${cat}")/search" \
    -H "Content-Type: application/json" \
    --data '{"q":"smoke session","sort":"blended","limit":5,"prefix":"notes/"}'
  assert_code "200" "memory search"
  if ! printf '%s' "${RESPONSE_BODY}" | jq -e 'type == "array" or has("items")' >/dev/null; then
    fail "memory search: expected array or {items}"
  fi

  ainoflow_request GET \
    "${API_HOST}/api/v1/memory/$(enc "${cat}")/$(enc "${key}")"
  assert_code "200" "memory GET"
  printf '%s' "${RESPONSE_BODY}" | grep -q '\[\[notes/session-smoke\]\]' \
    || fail "memory GET: missing wiki-link"

  ainoflow_request POST \
    "${API_HOST}/api/v1/memory/$(enc "${cat}")/$(enc "${key}")/edit" \
    -H "Content-Type: application/json" \
    --data '{"operation":"append","newText":"\nAppended by live validate.\n"}'
  assert_code "200" "memory edit append"
  assert_json '.version != null and .etag != null' "memory edit fields"
}

live_agent_handoff_storage_queue() {
  local prefix="$1"
  local cat="${prefix}-queue"
  local task_key="tasks/smoke-1"
  local scratch_key="scratch/smoke-1"
  local etag

  CREATED_STORAGE+=("${cat}|${task_key}")
  CREATED_STORAGE+=("${cat}|${scratch_key}")

  ainoflow_request PUT \
    "${API_HOST}/api/v1/storage/json/$(enc "${cat}")/$(enc "${task_key}")" \
    -H "Content-Type: application/json" \
    --data '{"status":"queued","type":"handoff","id":"smoke-1","title":"smoke","payload":{"n":1}}'
  assert_code "200|201" "storage PUT task"
  assert_json '.key == "tasks/smoke-1" and .etag != null' "storage PUT task fields"

  ainoflow_request PUT \
    "${API_HOST}/api/v1/storage/json/$(enc "${cat}")/$(enc "${scratch_key}")?expiresMs=3600000" \
    -H "Content-Type: application/json" \
    --data '{"taskId":"smoke-1","stage":"enqueued"}'
  assert_code "200|201" "storage PUT scratch TTL"
  assert_json '.key == "scratch/smoke-1"' "storage PUT scratch fields"

  ainoflow_request GET \
    "${API_HOST}/api/v1/storage/json/$(enc "${cat}")?prefix=$(enc "tasks/")&where=$(enc "status:queued")"
  assert_code "200" "storage list queued"
  if ! printf '%s' "${RESPONSE_BODY}" | jq -e '
      (if type == "array" then . else .items end)
      | map(.key) | index("tasks/smoke-1") != null
    ' >/dev/null; then
    fail "storage list: missing tasks/smoke-1"
  fi

  ainoflow_request GET \
    "${API_HOST}/api/v1/storage/json/$(enc "${cat}")/$(enc "${task_key}")"
  assert_code "200" "storage GET task"
  etag=$(printf '%s' "${RESPONSE_BODY}" | jq -r '.status')
  [ "${etag}" = "queued" ] || fail "storage GET: expected status queued"

  etag=$(header_value ETag)
  [ -n "${etag}" ] || fail "storage GET: missing ETag header"

  ainoflow_request PATCH \
    "${API_HOST}/api/v1/storage/json/$(enc "${cat}")/$(enc "${task_key}")" \
    -H "Content-Type: application/json" \
    -H "If-Match: ${etag}" \
    --data '{"status":"claimed","claimedBy":"n8n-template-smoke"}'
  assert_code "200" "storage PATCH claim"
  assert_json '.etag != null' "storage PATCH claim etag"

  etag=$(header_value ETag)
  [ -n "${etag}" ] || fail "storage PATCH claim: missing ETag"

  ainoflow_request PATCH \
    "${API_HOST}/api/v1/storage/json/$(enc "${cat}")/$(enc "${task_key}")" \
    -H "Content-Type: application/json" \
    -H "If-Match: ${etag}" \
    --data '{"status":"done"}'
  assert_code "200" "storage PATCH done"
}

live_expense_tracker_no_ocr() {
  local prefix="$1"
  local cat="${prefix}-expenses"
  local budget_key="budget/2026-12"
  local summary_key="summaries/2026-12"
  local shield_key="${prefix}-msg-smoke-1"
  local token
  local md

  CREATED_SHIELD+=("${shield_key}")
  CREATED_STORAGE+=("${cat}|${budget_key}")
  CREATED_MEMORY+=("${cat}|${summary_key}")

  ainoflow_request POST \
    "${API_HOST}/api/v1/shield/$(enc "${shield_key}")?ttl=1800&reference=expense-tracker-no-ocr"
  assert_code "201" "shield acquire"
  assert_json '.acquired == true and .token != null' "shield acquire fields"
  token=$(printf '%s' "${RESPONSE_BODY}" | jq -r '.token')
  [ -n "${token}" ] && [ "${token}" != "null" ] || fail "shield acquire: empty token"

  ainoflow_request POST \
    "${API_HOST}/api/v1/shield/$(enc "${shield_key}")?ttl=1800&reference=expense-tracker-no-ocr"
  assert_code "409" "shield duplicate"
  assert_json '.acquired == false' "shield duplicate acquired=false"

  ainoflow_request GET \
    "${API_HOST}/api/v1/storage/json/$(enc "${cat}")/$(enc "${budget_key}")?allowEmpty=true"
  assert_code "200" "storage GET budget allowEmpty"

  ainoflow_request PATCH \
    "${API_HOST}/api/v1/storage/json/$(enc "${cat}")/$(enc "${budget_key}")" \
    -H "Content-Type: application/json" \
    --data '{"period":"2026-12","currency":"EUR","monthlyBudget":500,"spent":12.5,"byCategory":{"food":12.5}}'
  assert_code "200|201" "storage PATCH budget"
  assert_json '.key == "budget/2026-12"' "storage PATCH budget key"

  md=$'---\ntitle: 2026-12 expenses\nperiod: 2026-12\n---\n\n# 2026-12 expenses\n\n- lunch: 12.5 EUR (food)\n'
  ainoflow_request PUT \
    "${API_HOST}/api/v1/memory/$(enc "${cat}")/$(enc "${summary_key}")" \
    -H "Content-Type: text/markdown" \
    --data-binary "${md}"
  assert_code "200|201" "memory PUT summary"

  ainoflow_request PUT \
    "${API_HOST}/api/v1/shield/$(enc "${shield_key}")/complete" \
    -H "X-Shield-Token: ${token}"
  assert_code "200" "shield complete"
  assert_json '.success == true' "shield complete success"
}

run_live() {
  : "${AINOFLOW_API_KEY:?set AINOFLOW_API_KEY (the script never prints it)}"
  local prefix="${AINOFLOW_TEST_PREFIX:-n8n-template-smoke}"
  trap cleanup_live EXIT

  local slug
  for slug in "${SELECTED[@]}"; do
    echo "LIVE ${slug} (prefix=${prefix})"
    case "${slug}" in
      ai-agent-shared-memory) live_ai_agent_shared_memory "${prefix}" ;;
      agent-handoff-storage-queue) live_agent_handoff_storage_queue "${prefix}" ;;
      expense-tracker-no-ocr) live_expense_tracker_no_ocr "${prefix}" ;;
      *) fail "no live harness for ${slug}" ;;
    esac
  done
  pass "live checks passed for: ${SELECTED[*]}"
}

case "${MODE}" in
  static) run_static ;;
  live) run_live ;;
  *) usage ;;
esac
