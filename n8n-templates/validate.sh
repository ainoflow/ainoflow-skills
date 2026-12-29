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

KEY_LIKE='sk-[A-Za-z0-9]{8,}|aino_[A-Za-z0-9]{8,}|eyJ[A-Za-z0-9_-]{20,}'
# Isolation claims only: isolat* stems, or "data is separated per ...".
# Neutral "per project" / "per agent" / "one workflow per project" must not match.
ISOLATION_CLAIM_RE='isolat|separated[[:space:]]+per[[:space:]-]'

# Bind the candidate name before index() so "." is not rebound to the names array.
# `$names | index(.)` is always 0 (the array is a prefix of itself), so a broken
# graph would never fail static validation.
missing_connection_names() {
  jq -r '
    . as $wf
    | ($wf.nodes | map(.name)) as $names
    | [
        ($wf.connections | keys[]? | select(. as $n | ($names | index($n)) == null)),
        ($wf.connections | .. | objects | select(has("node")) | .node
          | select(. as $n | ($names | index($n)) == null))
      ] | unique | .[]
  ' "$1"
}

selftest_connection_check() {
  local tmp missing
  tmp=$(mktemp)
  cat > "${tmp}" <<'JSON'
{"nodes":[{"name":"OnlyReal","type":"n8n-nodes-base.noOp","parameters":{},"id":"only","position":[0,0]}],"connections":{"GhostSrc":{"main":[[{"node":"GhostDst","type":"main","index":0}]]}}}
JSON
  missing=$(missing_connection_names "${tmp}")
  rm -f "${tmp}"
  echo "${missing}" | grep -qx 'GhostSrc' || fail "connection check self-test: missing source not flagged"
  echo "${missing}" | grep -qx 'GhostDst' || fail "connection check self-test: missing destination not flagged"
  pass "connection check self-test: broken refs flagged"
}

selftest_isolation_regex() {
  local sample
  for sample in \
    "isolated per tenant" \
    "tenant isolation" \
    "isolation per project" \
    "isolated per project" \
    "isolated per agent" \
    "data is separated per tenant" \
    "data is separated per workspace"
  do
    echo "${sample}" | grep -Eiq "${ISOLATION_CLAIM_RE}" \
      || fail "isolation regex self-test: did not match '${sample}'"
  done
  for sample in \
    "one workflow per project" \
    "per project" \
    "per agent" \
    "rate and concurrency limits" \
    "shared project data" \
    "Ainoflow Memory"
  do
    echo "${sample}" | grep -Eiq "${ISOLATION_CLAIM_RE}" \
      && fail "isolation regex self-test: false positive on '${sample}'"
  done
  pass "isolation regex self-test: isolation claims match, neutral per-project does not"
}

check_workflow_json() {
  local file="$1"
  jq empty "${file}" || fail "${file}: invalid JSON"

  jq -e 'type == "object"' "${file}" >/dev/null || fail "${file}: root must be an object"
  jq -e '.nodes | type == "array" and length > 0' "${file}" >/dev/null \
    || fail "${file}: nodes must be a non-empty array"
  jq -e '.connections | type == "object" and (keys | length) > 0' "${file}" >/dev/null \
    || fail "${file}: connections must be a non-empty object"

  if jq -e '[.nodes[]? | select(has("webhookId"))] | length > 0' "${file}" >/dev/null; then
    fail "${file}: inline webhookId must be stripped"
  fi

  local missing
  missing=$(missing_connection_names "${file}")
  if [ -n "${missing}" ]; then
    echo "${missing}" >&2
    fail "${file}: connections reference missing node names"
  fi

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

  if grep -Eiq "${KEY_LIKE}" "${file}"; then
    fail "${file}: API-key-looking string"
  fi

  pass "${file}: json, structure, no Bearer, no credential id, no key-like secrets"
}

check_readme_secrets() {
  local file="$1"
  if grep -Eiq "${KEY_LIKE}" "${file}"; then
    fail "${file}: API-key-looking string"
  fi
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
  if grep -Eiq 'native memory node will follow' "${file}"; then
    fail "${file}: do not promise a native Memory node"
  fi
  if grep -Eiq "${ISOLATION_CLAIM_RE}" "${file}"; then
    fail "${file}: isolation wording is not allowed"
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
  selftest_connection_check
  selftest_isolation_regex
  local slug file readme
  for slug in "${SELECTED[@]}"; do
    file="${TEMPLATES_DIR}/${slug}/workflow.json"
    readme="${TEMPLATES_DIR}/${slug}/README.md"
    [ -f "${file}" ] || fail "missing ${file}"
    [ -f "${readme}" ] || fail "missing ${readme}"
    check_workflow_json "${file}"
    check_readme_secrets "${readme}"
  done

  local f
  while IFS= read -r f; do
    check_added_file_prose "${f}"
  done < <(find "${TEMPLATES_DIR}" -type f \( -name 'README.md' -o -name 'workflow.json' \))

  if [ -f "${TEMPLATES_DIR}/README.md" ]; then
    check_readme_secrets "${TEMPLATES_DIR}/README.md"
  fi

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
CLEANUP_FAILURES=()

# Cleanup must not abort the remaining deletes: curl transport errors would
# otherwise trip set -e and leave later keys behind.
cleanup_one() {
  local kind="$1"
  local method="$2"
  local url="$3"
  local category="${4:-}"
  local key="${5:-}"
  local label body_file hdr_file code rc
  if [ -n "${category}" ]; then
    label="${kind} ${category}/${key}"
  else
    label="${kind} ${key}"
  fi
  body_file=$(mktemp)
  hdr_file=$(mktemp)
  set +e
  code=$(curl -sS -D "${hdr_file}" -o "${body_file}" -w "%{http_code}" \
    -X "${method}" "${url}" \
    -H "Authorization: Bearer ${AINOFLOW_API_KEY}")
  rc=$?
  set -e
  rm -f "${body_file}" "${hdr_file}"
  if [ "${rc}" -ne 0 ]; then
    echo "cleanup ${label}: transport error (curl exit ${rc})" >&2
    CLEANUP_FAILURES+=("${kind}|${category}|${key}|transport error (curl exit ${rc})")
    return 0
  fi
  case "${code}" in
    200|404)
      pass "cleanup ${label}: HTTP ${code}"
      ;;
    *)
      echo "cleanup ${label}: unexpected HTTP ${code}" >&2
      CLEANUP_FAILURES+=("${kind}|${category}|${key}|HTTP ${code}")
      ;;
  esac
}

cleanup_live() {
  local item cat key
  for item in "${CREATED_MEMORY[@]+"${CREATED_MEMORY[@]}"}"; do
    cat="${item%%|*}"
    key="${item#*|}"
    cleanup_one "memory" DELETE \
      "${API_HOST}/api/v1/memory/$(enc "${cat}")/$(enc "${key}")" \
      "${cat}" "${key}"
  done
  for item in "${CREATED_STORAGE[@]+"${CREATED_STORAGE[@]}"}"; do
    cat="${item%%|*}"
    key="${item#*|}"
    cleanup_one "storage" DELETE \
      "${API_HOST}/api/v1/storage/json/$(enc "${cat}")/$(enc "${key}")" \
      "${cat}" "${key}"
  done
  for item in "${CREATED_SHIELD[@]+"${CREATED_SHIELD[@]}"}"; do
    cleanup_one "shield" DELETE \
      "${API_HOST}/api/v1/shield/$(enc "${item}")" \
      "" "${item}"
  done
  for item in "${CREATED_GUARD[@]+"${CREATED_GUARD[@]}"}"; do
    cleanup_one "guard" DELETE \
      "${API_HOST}/api/v1/guard/$(enc "${item}")/policies" \
      "" "${item}"
  done
  if [ "${#CLEANUP_FAILURES[@]}" -gt 0 ]; then
    echo "FAIL: cleanup could not finish ${#CLEANUP_FAILURES[@]} item(s):" >&2
    local line kind category key status rest
    for line in "${CLEANUP_FAILURES[@]}"; do
      kind="${line%%|*}"
      rest="${line#*|}"
      category="${rest%%|*}"
      rest="${rest#*|}"
      key="${rest%%|*}"
      status="${rest#*|}"
      if [ -n "${category}" ]; then
        echo "  - ${kind} key=${key} category=${category} ${status}" >&2
      else
        echo "  - ${kind} key=${key} ${status}" >&2
      fi
    done
    exit 1
  fi
}

live_ai_agent_shared_memory() {
  local prefix="$1"
  local cat="${prefix}-notes"
  local brief_key="notes/brief-smoke"
  local key="notes/session-smoke"
  local guard_key="${prefix}-llm"
  local md

  CREATED_GUARD+=("${guard_key}")
  CREATED_MEMORY+=("${cat}|${brief_key}")
  CREATED_MEMORY+=("${cat}|${key}")

  ainoflow_request POST \
    "${API_HOST}/api/v1/guard/$(enc "${guard_key}")/counter?rateMax=60&rateWindow=3600&returnSuccess=true"
  assert_code "200" "guard counter"
  assert_json '.allowed == true and .verdict == "allow"' "guard allowed"

  md=$'# Brief smoke\n\nShared brief for the session note.\n'
  ainoflow_request POST \
    "${API_HOST}/api/v1/memory/$(enc "${cat}")/$(enc "${brief_key}")" \
    -H "Content-Type: text/markdown" \
    --data-binary "${md}"
  assert_code "201" "memory POST brief"

  md=$'---\ntitle: Smoke session\ntags: [n8n, smoke]\n---\n\n# Smoke session\n\nRelated: [[notes/brief-smoke]].\n'
  ainoflow_request POST \
    "${API_HOST}/api/v1/memory/$(enc "${cat}")/$(enc "${key}")" \
    -H "Content-Type: text/markdown" \
    --data-binary "${md}"
  assert_code "201" "memory POST session"
  assert_json '.key == "notes/session-smoke" and .version != null and .etag != null' "memory POST fields"

  ainoflow_request POST \
    "${API_HOST}/api/v1/memory/$(enc "${cat}")/$(enc "${key}")" \
    -H "Content-Type: text/markdown" \
    --data-binary "${md}"
  assert_code "409" "memory POST duplicate address"

  ainoflow_request POST \
    "${API_HOST}/api/v1/memory/$(enc "${cat}")/search?aggregate=true" \
    -H "Content-Type: application/json" \
    --data '{"q":"smoke session","sort":"blended","limit":5,"prefix":"notes/"}'
  assert_code "200" "memory search"
  assert_json 'has("items")' "memory search aggregate items"

  ainoflow_request GET \
    "${API_HOST}/api/v1/memory/$(enc "${cat}")/$(enc "${key}")"
  assert_code "200" "memory GET"
  printf '%s' "${RESPONSE_BODY}" | grep -q '\[\[notes/brief-smoke\]\]' \
    || fail "memory GET: missing wiki-link to related note"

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
    "${API_HOST}/api/v1/storage/json/$(enc "${cat}")?prefix=$(enc "tasks/")&where=$(enc "status:queued")&aggregate=true"
  assert_code "200" "storage list queued"
  assert_json 'has("items")' "storage list aggregate items"
  if ! printf '%s' "${RESPONSE_BODY}" | jq -e '
      .items | map(.key) | index("tasks/smoke-1") != null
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
  # REST replay does not execute n8n. Conflict retry (409/412 -> re-read ->
  # recompute -> If-Match, no second Shield acquire) is an n8n live-checklist
  # item: two concurrent submissions or a stale ETag. See expense README.
  echo "NOTE: n8n conflict-retry (409/412 re-read without a second Shield acquire) is not covered here; run it in n8n (expense-tracker-no-ocr/README.md Live test)."
  local cat="${prefix}-expenses"
  local budget_key="budget/2026-12"
  local summary_key="summaries/2026-12"
  local shield_key="${prefix}-telegram-1-smoke-1"
  local token
  local md
  local etag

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

  ainoflow_request POST \
    "${API_HOST}/api/v1/storage/json/$(enc "${cat}")/$(enc "${budget_key}")" \
    -H "Content-Type: application/json" \
    --data '{"period":"2026-12","currency":"EUR","monthlyBudget":500,"spent":12.5,"byCategory":{"food":12.5}}'
  assert_code "201" "storage POST budget create-if-absent"
  assert_json '.key == "budget/2026-12"' "storage POST budget key"

  ainoflow_request GET \
    "${API_HOST}/api/v1/storage/json/$(enc "${cat}")/$(enc "${budget_key}")"
  assert_code "200" "storage GET budget after create"
  etag=$(header_value ETag)
  [ -n "${etag}" ] || fail "storage GET budget: missing ETag"

  ainoflow_request PATCH \
    "${API_HOST}/api/v1/storage/json/$(enc "${cat}")/$(enc "${budget_key}")" \
    -H "Content-Type: application/json" \
    -H "If-Match: ${etag}" \
    --data '{"spent":25,"byCategory":{"food":25}}'
  assert_code "200" "storage PATCH budget If-Match"

  md=$'---\ntitle: 2026-12 expenses\nperiod: 2026-12\n---\n\n# 2026-12 expenses\n\n- lunch: 12.5 EUR (food)\n'
  ainoflow_request POST \
    "${API_HOST}/api/v1/memory/$(enc "${cat}")/$(enc "${summary_key}")" \
    -H "Content-Type: text/markdown" \
    --data-binary "${md}"
  assert_code "201" "memory POST summary"

  ainoflow_request PUT \
    "${API_HOST}/api/v1/shield/$(enc "${shield_key}")/complete" \
    -H "X-Shield-Token: ${token}"
  assert_code "200" "shield complete"
  assert_json '.success == true' "shield complete success"
}

run_live() {
  : "${AINOFLOW_API_KEY:?set AINOFLOW_API_KEY (the script never prints it)}"
  local base_prefix="${AINOFLOW_TEST_PREFIX:-n8n-template-smoke}"
  local run_id
  run_id="$(date -u +%Y%m%d%H%M%S)-${RANDOM}"
  local prefix="${base_prefix}-${run_id}"
  echo "LIVE prefix=${prefix} (unique run suffix; does not reuse fixed names)"
  trap cleanup_live EXIT

  local slug
  for slug in "${SELECTED[@]}"; do
    echo "LIVE ${slug}"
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
