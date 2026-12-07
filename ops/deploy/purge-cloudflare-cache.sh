#!/bin/bash
# Purge Cloudflare's edge cache for the whole zone, so cached HTML never
# outlives a deploy. Never fails the caller: a deploy without a purge only
# serves the old pages until s-maxage runs out (10 min, see
# apps/website-ssr/server/edgeCache.ts).
#
# Needs CLOUDFLARE_ZONE_ID and CLOUDFLARE_API_TOKEN (a token with only
# Zone > Cache Purge on uni-feedback.com), from the environment or .env.docker.
# Also useful by hand after loading data to prod:
#   ops/deploy/purge-cloudflare-cache.sh

cd "$(dirname "$0")/../.."
if [ -z "$CLOUDFLARE_ZONE_ID" ] && [ -f .env.docker ]; then
  # shellcheck disable=SC1091
  source .env.docker
fi

if [ -z "$CLOUDFLARE_ZONE_ID" ] || [ -z "$CLOUDFLARE_API_TOKEN" ]; then
  echo "⚠️  CLOUDFLARE_ZONE_ID or CLOUDFLARE_API_TOKEN not set: edge cache NOT purged"
  exit 0
fi

response=$(curl -sS -X POST \
  "https://api.cloudflare.com/client/v4/zones/${CLOUDFLARE_ZONE_ID}/purge_cache" \
  -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
  -H "Content-Type: application/json" \
  --data '{"purge_everything":true}' 2>&1)

if echo "$response" | grep -q '"success":[[:space:]]*true'; then
  echo "🧽 Cloudflare edge cache purged"
else
  echo "⚠️  Cloudflare purge failed: $response"
fi
exit 0
