#!/usr/bin/env bash
set -euo pipefail

export CODEPULSE_AI_PROVIDER="${AI_PROVIDER:-pollinations-free}"
if [ -n "${AI_API_KEY:-}" ]; then
  export CODEPULSE_AI_API_KEY="${AI_API_KEY}"
fi

BASE_REF="${BITBUCKET_PR_DESTINATION_BRANCH:-main}"
WAIT_ARG=""
if [ "${FAIL_ON_BLOCKER:-true}" = "true" ]; then
  WAIT_ARG="--wait"
fi

codepulse review --from "origin/${BASE_REF}" --to "HEAD" --mode "${MODE:-debate}" --format sarif --out codepulse.sarif || true
codepulse review --from "origin/${BASE_REF}" --to "HEAD" --mode "${MODE:-debate}" ${WAIT_ARG}
