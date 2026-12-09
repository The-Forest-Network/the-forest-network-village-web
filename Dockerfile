# Thin derived image: stock Element Web plus the Forest Network skin.
# Bump the tag (Dependabot does this) and release a new v<element>-forest.<n>.
FROM vectorim/element-web:v1.12.36

COPY config.json /app/config.json
COPY forest/ /usr/share/nginx/html/forest/
COPY nginx/ /tmp/forest-nginx/

# Patch the image's own nginx template rather than shipping a copy, so an upgrade can't leave
# us with a stale template. Both anchors are asserted: if upstream changes them the build fails.
USER root
RUN set -eu; \
    t=/etc/nginx/templates/default.conf.template; \
    grep -q 'location = /index.html {' "$t"; \
    grep -q '^    location = /version {' "$t"; \
    sed -i '/location = \/index.html {/r /tmp/forest-nginx/index-filters.conf' "$t"; \
    sed -i '/^    location = \/version {/i\    include /etc/nginx/forest-locations.conf;' "$t"; \
    cp /tmp/forest-nginx/forest-locations.conf /etc/nginx/forest-locations.conf; \
    rm -rf /tmp/forest-nginx; \
    grep -q 'forest.css' "$t"; grep -q 'forest-locations.conf' "$t"
USER nginx
