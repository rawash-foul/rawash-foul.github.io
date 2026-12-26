# rawash-pay Worker — source snapshot

Cloudflare Worker behind the Rawash site: pricing, orders, per-branch availability,
staff PINs, the kitchen API and the payment webhooks.

This is a snapshot committed so the work survives a rebuild of the build machine.
It is NOT what GitHub Pages serves (Pages publishes the repository root of `main`).

- `src/index.js` — the Worker itself.
- `src/menu-table.js` — prices keyed by `<category>|<item name>`. Must match `menu.json`
  exactly, or checkout rejects items the site shows. Regenerate by hand from `menu.json`.
- `src/areas-table.js` — delivery fees per branch and zone. Must match `areas.js`.
- `deploy.py` — uploads the Worker. It reads the API token from a file path; no secret
  is stored here.

Secrets live in Cloudflare, not in this repo: `EASYKASH_API_KEY`, `EASYKASH_HMAC_SECRET`,
`KITCHEN_PIN`. Plain settings (`AUTO_DISCOUNT_PCT`, `PAY_DELIVERY_ONLINE`, amounts,
origins) are in `deploy.py`'s bindings block.
