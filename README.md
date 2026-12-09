# the-forest-network-village-web

The Forest Network skin for [Element Web](https://github.com/element-hq/element-web), served at the Village web client. A thin derived image, not a fork: stock Element Web at a pinned version plus our config, stylesheet, welcome page, icons and an nginx patch.

## What's in it
- `config.json`: locked to the Forest Network homeserver, brand, welcome page and footer links.
- `forest/`: `forest.css` (Compound token overrides and start-screen styling, mirroring the iOS app), `welcome.html`, logo and icons.
- `nginx/`: injected into the image's own nginx template at build time (stylesheet, title, icons). The build fails if upstream changes the anchors we patch.
- `scripts/smoke-test.sh`: runs the built image and checks the skin is wired in.
- `scripts/screenshot-check.mjs`: headless Chrome loads the welcome page (light/dark, desktop/phone), saves screenshots and asserts the skin rendered. CI uploads the images as an artifact so you can eyeball them on a Dependabot PR.

## Releasing
1. Dependabot opens a PR when a new `vectorim/element-web` tag appears. CI builds the image and runs the smoke test.
2. Before merging, try it against the test stack (see the ops runbook) and look at the welcome page in light and dark.
3. Tag `v<element-version>-forest.<n>` (for example `v1.12.36-forest.1`). CI pushes `ghcr.io/the-forest-network/the-forest-network-village-web:<tag>`.
4. Update the image tag in the stack's compose file and redeploy only the `tfn-element-web` container. Rollback: the previous tag.

There is deliberately no `latest` tag and Watchtower is opted out for this container.

## Local check
```
docker build -t village-web:test .
scripts/smoke-test.sh village-web:test
```
