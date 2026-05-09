#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:?usage: smoke-test.sh <base_url>}"

echo "==> Smoke test mod $BASE_URL"

SMOKE_USER="smoke-test-$(date +%s)"
SMOKE_PASS="smoke-test-password-123"

# Opret smoke-test bruger
echo "--> Opretter smoke-test bruger..."
curl -sf -X POST "$BASE_URL/auth/register" \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"$SMOKE_USER\",\"password\":\"$SMOKE_PASS\"}" -o /dev/null

# Log ind og hent token
echo "--> Logger ind..."
TOKEN=$(curl -sf -X POST "$BASE_URL/auth/token" \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"$SMOKE_USER\",\"password\":\"$SMOKE_PASS\"}" \
  | sed 's/.*"access_token":"\([^"]*\)".*/\1/')
[ -n "$TOKEN" ] || { echo "FEJL: kunne ikke hente token"; exit 1; }

AUTH="-H \"Authorization: Bearer $TOKEN\""

# Opret testnode
echo "--> Opretter testnode..."
NODE=$(curl -sf -X POST "$BASE_URL/api/nodes" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"content":"smoke-test-node"}')
NODE_ID=$(echo "$NODE" | sed 's/.*"id":"\([^"]*\)".*/\1/')
echo "    Node oprettet: $NODE_ID"

# Hent alle noder
echo "--> Henter noder..."
NODES=$(curl -sf "$BASE_URL/api/nodes" -H "Authorization: Bearer $TOKEN")
echo "$NODES" | grep -q "smoke-test-node" || { echo "FEJL: node ikke fundet i liste"; exit 1; }

# Slet testnode
echo "--> Sletter testnode..."
curl -sf -X DELETE "$BASE_URL/api/nodes/$NODE_ID" \
  -H "Authorization: Bearer $TOKEN" -o /dev/null
echo "    Slettet."

# Slet smoke-test bruger
echo "--> Sletter smoke-test bruger..."
curl -sf -X DELETE "$BASE_URL/auth/me" \
  -H "Authorization: Bearer $TOKEN" -o /dev/null

# Bekræft 401 uden token
echo "--> Bekræfter auth..."
STATUS=$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL/api/nodes")
[ "$STATUS" = "401" ] || { echo "FEJL: forventede 401, fik $STATUS"; exit 1; }

echo "==> Smoke test OK"
