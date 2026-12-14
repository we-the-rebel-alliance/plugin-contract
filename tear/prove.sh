#!/usr/bin/env bash
set -euo pipefail

TEAR_BIN="${TEAR_BIN:-$(command -v tear || true)}"
if [ -z "$TEAR_BIN" ]; then
  echo "tear binary not found on PATH and TEAR_BIN is unset" >&2
  exit 3
fi

TARGET="tear/contract.tear.ts"

prove_model() {
  local test_id="$1"
  local out_dir="target/tear/prove-${test_id}"
  mkdir -p "$out_dir"

  echo "=== Proving planted mutant on ${TARGET} (${test_id}) ==="
  set +e
  "$TEAR_BIN" test "$TARGET" --test "$test_id" --plant-bug --jobs 1 --seed 1 --runs 200 --out "${out_dir}/mutant.json"
  local rc=$?
  set -e
  if [ "$rc" -ne 1 ]; then
    echo "Expected planted mutant on ${test_id} to fail with exit 1, got ${rc}" >&2
    exit 1
  fi

  local token
  token=$(node -e 'const fs=require("fs"); const r=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); console.log(r.replayToken || (r.failures && r.failures[0] && r.failures[0].replayToken) || "");' "${out_dir}/mutant.json")
  if [ -z "$token" ]; then
    echo "Expected mutant report ${out_dir}/mutant.json to emit a replayToken" >&2
    cat "${out_dir}/mutant.json" >&2
    exit 1
  fi

  echo "=== Replaying ${token} with --twice ==="
  set +e
  "$TEAR_BIN" test "$TARGET" --test "$test_id" --plant-bug --replay "$token" --twice
  local replay_rc=$?
  set -e
  if [ "$replay_rc" -ne 1 ]; then
    echo "Expected --replay --twice on planted mutant ${test_id} to reproduce failure cleanly (exit 1), got ${replay_rc}" >&2
    exit 1
  fi

  echo "=== Confirming fixed model passes (${test_id}) ==="
  "$TEAR_BIN" test "$TARGET" --test "$test_id" --fixed --jobs 1 --seed 1 --runs 100 --out "${out_dir}/fixed.json"
}

prove_model "plan-store"
prove_model "verify-grant"
prove_model "event-log"

rm -rf target/tear/prove-*
rmdir target/tear target 2>/dev/null || true
git diff --exit-code
