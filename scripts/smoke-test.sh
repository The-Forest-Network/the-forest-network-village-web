#!/bin/sh
# usage: scripts/smoke-test.sh <image>
# Runs the image and checks the skin is wired in. Fails loudly if an Element upgrade
# breaks an anchor we depend on.
set -eu
image="$1"
name="village-web-smoke-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$name" -p 18080:80 "$image" >/dev/null
for i in $(seq 1 30); do curl -fs -o /dev/null http://127.0.0.1:18080/ && break; sleep 1; done

fail() { echo "FAIL: $1" >&2; exit 1; }
index=$(curl -fs http://127.0.0.1:18080/)
echo "$index" | grep -q '/forest/forest.css'            || fail "forest.css not injected into index.html"
echo "$index" | grep -q '<title>The Forest Network</title>' || fail "title not rewritten"
echo "$index" | grep -q 'href="/forest/icons/512.png"'  || fail "icons not injected"
echo "$index" | grep -q 'x-element-icon'                || fail "Element's own icon links not neutralised"
for p in forest/forest.css forest/welcome.html forest/logo.png forest/icons/180.png; do
  curl -fs -o /dev/null "http://127.0.0.1:18080/$p" || fail "/$p not served"
done
curl -fsI http://127.0.0.1:18080/forest/forest.css | grep -qi 'cache-control: no-cache' || fail "/forest/ not no-cache"
cfg=$(curl -fs http://127.0.0.1:18080/config.json)
echo "$cfg" | grep -q '"disable_custom_urls": true'     || fail "homeserver not locked"
echo "$cfg" | grep -q '"welcome_url": "/forest/welcome.html"' || fail "welcome page not configured"
echo "smoke test passed"
