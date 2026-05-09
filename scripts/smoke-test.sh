#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:?usage: smoke-test.sh <base_url> <api_key>}"
API_KEY="${2:?usage: smoke-test.sh <base_url> <api_key>}"

echo "==> Smoke test mod $BASE_URL"

# Opret testnode
echo "--> Opretter testnode..."
NODE=$(curl -sf -X POST "$BASE_URL/api/nodes" \
  -H "x-api-key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"content":"smoke-test-node"}')
NODE_ID=$(echo "$NODE" | sed 's/.*"id":"\([^"]*\)".*/\1/')
echo "    Node oprettet: $NODE_ID"

# Hent alle noder
echo "--> Henter noder..."
NODES=$(curl -sf "$BASE_URL/api/nodes" -H "x-api-key: $API_KEY")
echo "$NODES" | grep -q "smoke-test-node" || { echo "FEJL: node ikke fundet i liste"; exit 1; }

# Slet testnode
echo "--> Sletter testnode..."
curl -sf -X DELETE "$BASE_URL/api/nodes/$NODE_ID" -H "x-api-key: $API_KEY" -o /dev/null
echo "    Slettet."

# Bekræft 401 uden API-nøgle
echo "--> Bekræfter auth..."
STATUS=$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL/api/nodes")
[ "$STATUS" = "401" ] || { echo "FEJL: forventede 401, fik $STATUS"; exit 1; }

echo "==> Smoke test OK"
