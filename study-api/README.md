# FocusUp Study API

The deployed extension only needs the public URL in `src/study-endpoint.js`. These steps are for maintainers. Package only `manifest.json`, `icons`, `src`, `popup`, `settings` and `blocked` for the browser.

## Request and decisions

The background worker checks the sender, selected YouTube ID, active mode and saved consent. It sends a JSON POST to `/v1/study` with a title and optional description. The shared cleaner strips common URLs, email addresses and @handles and caps the fields at 200 and 800 UTF-16 units. Names or other personal information written into titles and descriptions can remain.

1. D1 looks up the SHA-256 fingerprint of the cleaned input and a version derived from the classifier, service, cleaner and index. Equal requests in the same running instance can share work. Separate instances can still race on a cold cache.
2. [EmbeddingGemma 2](https://developers.cloudflare.com/workers-ai/models/embeddinggemma-2/) embeds the combined text and, when a description exists, the title alone in one call. The index contains 1,041 synthetic examples generated from templates and manually selected pairs. The closest ten vote with squared cosine similarity weights. The closest must score at least 0.8 and the fifth at least 0.65. An educational share of at least 90% or at most 10% with a matching nearest label can decide playback when both views agree. These cutoffs are heuristics.
3. [Clef Flash](https://developers.cloudflare.com/workers-ai/models/clef-flash/) checks disagreements, weak matches, short standalone titles, suspicious wording and embedding failures. It separately estimates teaching and entertainment. A teaching score of at least 0.88 with entertainment at most 0.2 permits playback. Entertainment of at least 0.8 with teaching at most 0.2 blocks it. Remaining cases are uncertain and stay paused. Neither result verifies the actual footage.
4. Only `allow`, `block` and `uncertain` results are cached. The first two expire after seven days and the third after an hour. An hourly job deletes expired rows. A timeout or unavailable service is retryable and never saved as a classification.

## Maintain the Worker

Use Node 22.13+ and npm from the repository root. The development commands use a pinned Wrangler CLI. Sign in only on your development machine with `npx wrangler@4.176.0 login`. Alternatively use a scoped Cloudflare token and account ID in the process environment. Never put credentials in the extension. Select the correct account with `CLOUDFLARE_ACCOUNT_ID` if several are connected.

- `npm run study:provision` finds the existing workers.dev subdomain and creates or reuses the dedicated D1 database. For a fresh account with no address, use the Cloudflare dashboard or explicitly append `-- --register` to assign a random FocusUp subdomain. The command writes ignored account settings.
- `npm run study:index` generates the quantized 256-dimensional reference library through Workers AI. Run it on a fresh checkout and whenever the model, dimensions, input format or seeds change.
- `npm run study:evaluate` runs the hybrid policy on 50 synthetic cases. It checks the allow/hold outcome, counts false blocks and exits unsuccessfully on false allows. These cases were used to tune the thresholds. Add representative independent videos in relevant languages before drawing broader accuracy conclusions.
- `npm run study:deploy -- --dry-run` validates the package. `npm run study:deploy` publishes the Worker, checks two public responses and then writes the public endpoint. A failed post-deployment smoke check does not roll back the Worker. Use Cloudflare's deployment history for rollback. A stable endpoint lets server policy updates reach existing installs.
- `npm run study:public` uses YouTube oEmbed to try public video names without descriptions. `node tests/browser-smoke.mjs --study-only` uses a temporary Chromium profile and simulated responses. Add `--study-live` to send sample texts to the deployed Worker and `--study-public` to open two public watch pages. Live tests use network access and provider quotas.
- `npm test` exercises offline policy, sender validation, request handling and SQLite cache behavior. No Cloudflare account is needed.

## Limits

The Worker is a public endpoint. Browser origin checks and the [rate limit binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) reduce abuse but cannot authenticate installs. The limit is 90 checks per minute per source IP at each Cloudflare location. Users on shared networks may share that limit. There is no automatic paid upgrade in this code. Monitor [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/), Workers and [D1 usage](https://developers.cloudflare.com/d1/platform/pricing/) in Cloudflare. Provider quotas, latency, model availability and YouTube page structure can change. A free account can run out of capacity. On a paid account, usage may be billed.
