# Diaspora Insurance welcome desk

A responsive visitor welcome desk built from the **Diaspora Insurance** Figma page: onboarding, check-in, QR scanning, confirmation, check-out and authorised reception registration. The wider Blackspot CRM and records dashboard are outside scope.

## Run locally

Use **Node.js 24 LTS** and npm 11. From the repository root:

```sh
npm install
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
npm run dev
```

Open [localhost:3000](http://localhost:3000). Express listens on `127.0.0.1:8080`. The root command builds shared contracts, then watches all three workspaces. The interface and QR work without Google credentials; saving and staff sign-in show an explicit unavailable state until configured. There is no alternate production storage or authentication bypass.

| Command             | Purpose                                                         |
| ------------------- | --------------------------------------------------------------- |
| `npm run dev`       | Shared compiler, Express and Next development servers           |
| `npm run build`     | Compile shared/backend, then produce a Next production build    |
| `npm start`         | Run compiled backend and Next; run build first                  |
| `npm run lint`      | ESLint and Prettier checks                                      |
| `npm run typecheck` | Strict checks across all workspaces                             |
| `npm test`          | Critical API, persistence, concurrency and authentication tests |
| `npm run format`    | Format source and documentation                                 |

## Google configuration

1. Enable **Google Sheets API** in a Google Cloud project. Create a service account and a private key. Share the target spreadsheet with its service-account email as **Editor**. Keep the key outside Git.
2. Create a tab named `Visitors`, or set `GOOGLE_SHEET_TAB`. Leave it empty for automatic headers, or retain the previous application's A:K headers; the service adds the new consent header in column L on first access:

   `Visit ID | First Name | Last Name | Phone Number | Email | Purpose of Visit | Sign-in Time | Sign-out Time | Sign-in Method | Sign-out Method | Visit Status | Contact Consent`

3. In `backend/.env`, set `GOOGLE_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL` and `GOOGLE_PRIVATE_KEY`. The ID is the segment after `/d/` in the spreadsheet URL. Encode key newlines as `\n` inside a quoted environment value. Never place service-account credentials in frontend variables.
4. For reception access, create a Google OAuth **Web application** client, configure its consent screen/test users and add `http://localhost:3000/auth/google/callback` as an authorised redirect URI. Set `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_CALLBACK_URL` and comma-separated `RECEPTIONIST_EMAILS`. Only verified, allowlisted Google emails gain access.
5. Set `APP_BASE_URL` to the public frontend origin. The generated QR links to that origin. A phone cannot reach another machine's `localhost`; use a reachable HTTPS hostname when testing on a phone. Camera access requires HTTPS or localhost and browser permission.

The service creates UTC ISO timestamps automatically and displays them in `TIME_ZONE` (default `Africa/Lagos`) using British English. It preserves historical purpose values, methods and VST references. New check-ins require name, phone, email, visit reason and explicit contact consent; the selected reason is stored in `Purpose of Visit` and consent in the appended `Contact Consent` column. Old rows with no consent value remain blank and are not treated as consented. References contain cryptographic randomness to prevent guessing. Check-out requires the original reference and returns no personal data.

## Environment variables

The examples document all settings. `backend/.env` is loaded relative to the backend workspace for both development and production.

| Variable                                                                            | Default / purpose                                                                         |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `PORT`                                                                              | `8080`, backend port                                                                      |
| `APP_BASE_URL`                                                                      | `http://localhost:3000`, canonical frontend origin for QR, OAuth and origin checks        |
| `TIME_ZONE`                                                                         | `Africa/Lagos`, receipt display                                                           |
| `SESSION_KEYS`                                                                      | Comma-separated cookie signing keys, newest first; temporary random local key if absent   |
| `RECEPTIONIST_EMAILS`                                                               | Staff email allowlist, empty by default                                                   |
| `GOOGLE_SHEET_ID`, `GOOGLE_SHEET_TAB`                                               | Spreadsheet and tab                                                                       |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`                                | Server-only Sheets credentials                                                            |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_CALLBACK_URL` | Server-only staff identity configuration                                                  |
| `TRUST_PROXY_HOPS`                                                                  | `0` by default; example uses `1` for the Next proxy. Match the real trusted proxy chain   |
| `NODE_ENV`                                                                          | Set `production` for production backend                                                   |
| `BACKEND_URL`                                                                       | Frontend server-only rewrite target, default `http://127.0.0.1:8080`; set before building |

Generate a signing key with `openssl rand -hex 48`. Production requires HTTPS `APP_BASE_URL` and signing keys of at least 48 characters. Deploy Next and Express on the same host (Express binds to loopback), place Next behind a TLS reverse proxy and set the correct proxy-hop count. Configure Google's production redirect URI and rebuild with the correct `BACKEND_URL`. Run `NODE_ENV=production npm start` after `npm run build`. Runtime starts use compiled files and a native Node.js process runner; they do not need tsx, the shared watcher or development dependencies. After building, `npm prune --omit=dev` is supported.

Signed HttpOnly, Secure-in-production, SameSite cookies expire after eight hours. OAuth uses state, nonce and PKCE. Staff writes require CSRF tokens; every staff request rechecks the allowlist. Cookies contain minimal staff identity and no Google tokens. Individual stolen cookies cannot be revoked centrally with this stateless design; remove an email from the allowlist (restart required), rotate signing keys to revoke all sessions, or replace the session implementation when introducing a conventional database. The frontend serves security headers and keeps all requests same-origin.

## Architecture and persistence limits

- `frontend/src/app`: App Router pages and metadata, including the separate `/qr` display page. `components`: reusable brand, shell and controls. `features/visits`: forms, scanner, receipts and staff flow. `lib`: API client.
- `backend/src/routes` → `controllers` → `services` → `repositories/visit-repository.ts`. The Google Sheets implementation owns row mapping, header checks, caching and row positions; `integrations` owns Google's transport and identity clients. Configuration and middleware are centralised.
- `shared/src`: Zod schemas, provider-independent domain models and API contracts. Production consumers import compiled ESM, using the single root lockfile.

Run **exactly one backend instance** and make it the only writer. A FIFO queue covers duplicate checks and updates. Sheets does not offer transactions across application instances; manual row sorting/deletion while running is unsupported. The repository bounds reads to 20,000 visits and refuses further writes at capacity; archive only while the server is stopped. Reads are briefly cached, with fresh reads on each exclusive operation. Safe requests use bounded exponential backoff with jitter and timeouts. Appends are never automatically retried; an ambiguous result is reconciled by reference or reported for reception to resolve. RAW writes prevent spreadsheet formula interpretation.

To migrate, implement `VisitRepository` with database transactions/unique constraints and change dependency construction in `app.ts`; controllers, services, frontend contracts and validation stay the same. No second database or CMS is included.

See [the research and implementation plan](docs/implementation-plan.md) for screen/node evidence, API contracts, assumptions and official references. Figma did not provide separate check-out or staff authentication layouts; these reuse its visual system. The supplied delivery plan and questions response PDFs have now been reviewed as supporting context; [the requirements review](docs/requirements-review.md) maps their relevant requirements and distinguishes the wider website/CMS proposals from this task. The supplied Verdana Pro font was not available, so headings use system Verdana with Inter fallback; body Inter is bundled locally. Brand images were exported directly from Figma.

The supporting documents also raise deployment matters that this code does not establish: DI's approved hosting/Google data location, identity-provider MFA policy, visitor retention/deletion policy, and backup/monitoring/recovery arrangements. These remain unverified; no automated retention, backup or monitoring services are included. The requirements review records these limits without expanding the Figma scope.

## Verification without Google credentials

`npm test` uses a test-only Sheets transport and Google identity double, exercising the real Express routes, validation, services and repository without touching live visitor records. To exercise successful flows manually in a browser, stop normal development, then run these commands in separate terminals:

```sh
NODE_ENV=test npm exec -w backend -- tsx tests/browser-server.ts
BACKEND_URL=http://127.0.0.1:4001 npm run dev
```

The fixture listens on 4001, keeps test rows in memory and simulates reception authentication. It is excluded from the production build. Records disappear when it stops. Restart ordinary `npm run dev` afterwards. Live Sheets access, actual Google login and physical-camera scanning must also be verified with deployment credentials and a camera-enabled device.

## Port configuration

`backend/.env` sets Express `PORT` (default 8080). The frontend proxy derives its target from that same file through `config/network.mjs`, avoiding a separate mismatched API port. `frontend/.env.local` sets `FRONTEND_PORT` (default 3000); Next receives an explicit CLI port and fails rather than silently choosing another port. Use `BACKEND_PORT` to override the API port from the shell and `FRONTEND_PORT` for the web port. Next sets its own `PORT` internally, so the proxy deliberately does not use that variable. `BACKEND_URL` remains an optional server-only proxy override for remote APIs; rebuild after changing production proxy configuration. If changing the frontend port, also update `APP_BASE_URL` and the registered Google OAuth callback URL. Startup logs show the actual listeners.

The repository also accepts the existing ordered header labels `Phone`, `Purpose`, `Signed In At`, `Signed Out At`, `Sign In Method`, `Sign Out Method` and `Status`, without rewriting them.

Real Google OAuth and Sheets test results, cleanup and remaining camera limitations are recorded in [the port-fix verification report](docs/port-verification.md).

## Vercel frontend build

Select `frontend` as the project Root Directory and enable access to source files outside that directory (needed for `shared` and `config`). Use the workspace build command `npm run build`, install development dependencies for compilation, and select Node.js **24.x** in the Vercel project settings. The frontend build now compiles its shared dependency first. Set `BACKEND_URL` to the deployed API origin before building. Vercel’s Node 26 selection in the failed log does not match this repository’s supported Node 24 engine. This addresses build configuration; the previously documented Sheets write-coordination constraint still applies to a serverless backend.

## Vercel backend build

For the separate Express project, select `backend` as Root Directory, allow access to files outside it, include development dependencies during installation, and use `npm run build`. This command builds `shared` before compiling the backend. Set this project’s Node.js Version to **24.x** too; the Node 26 engine warnings in the supplied backend log are separate from the missing shared-build error. Configure production secrets only on the backend project. A successful build does not verify the Vercel runtime or resolve the documented cross-instance Sheets write-queue limitation.

## Affiliate partnerships

The affiliate portal is `/affiliates`; visitor routes and reception permissions remain separate. Dedicated modules live in `frontend/src/affiliates`, `backend/src/affiliates` and `shared/src/affiliates`. App Router pages remain thin entry points. Shared Zod contracts validate mutations; the Express composition root injects repositories and identity providers for testing.

### Setup and access

- Set `AFFILIATES_GOOGLE_SHEET_ID` to a **separate** spreadsheet shared with the existing service account as Editor. Create an empty `Events` tab. The service initialises and validates its headers: `Event ID | Kind | Payload | Actor | Time | Action`.
- Add independent administrators to `AFFILIATES_ADMIN_EMAILS`. This has no automatic relationship to `RECEPTIONIST_EMAILS`. No administrator is granted automatically.
- Register `${APP_BASE_URL}/auth/affiliates/google/callback` as an additional Google OAuth authorised redirect URI. The existing client/scopes are reused, and the reception callback is preserved.
- Set `AFFILIATES_DESTINATION_ORIGINS` to comma-separated exact approved origins. The application's own origin is always permitted. External destinations require HTTPS; credentials in URLs are rejected.
- `AFFILIATES_ATTRIBUTION_DAYS` defaults to 30 and limits the age of a recorded click eligible for a manually confirmed conversion. Change this to match the actual agreement.
- Production mutations require `AFFILIATES_SINGLE_WRITER=true`, which is an operator declaration that exactly one persistent backend process is the only writer. Do not enable this on an unconstrained serverless or multi-instance deployment.

Applicants use Google sign-in, submit their profile and wait for administrator approval. Approved affiliates can create multiple labelled links for active campaigns, copy/pause links, edit their profile, and inspect their own reports. Administrators can approve/suspend accounts, create/edit/schedule/archive campaigns, create links for approved affiliates, review clicks, confirm conversions and maintain explicit commission entries. Affiliate sessions use a separate `diaspora_affiliates` signed HttpOnly cookie; identity is bound to Google's stable subject identifier. Authorisation is checked on the server. Suspended accounts cannot create/reactivate links, and their public redirects stop working; they retain read access to their own historical records.

### Attribution and commissions: deliberate boundaries

`GET /r/:code` validates link, campaign schedule and affiliate status, records a click, then redirects temporarily with configured UTM values and `di_click`. Existing unrelated destination parameters are preserved; request parameters cannot override the destination. Redirect responses are not cacheable. A known valid destination still redirects if click persistence fails, but no unconfirmed click identifier is emitted. Resolution failures return an explicit unavailable response rather than guessing a destination.

Clicks represent redirect requests, including repeat visitors and potentially previews/bots. No unique-visitor metric is claimed; IP addresses, user agents and tracking cookies are not collected. There is no implicit visitor-to-conversion matching or cross-device attribution. External destinations must retain `di_click` and supply an authoritative conversion source before an authenticated external ingestion adapter can be added. The current adapter is administrator confirmation of a unique external reference against an existing click; duplicate references cannot create another conversion.

No commission rate, currency, insurer integration or payout provider is assumed. An administrator explicitly records a positive integer amount in **minor units**, a currency code and an agreement/reference note. Each conversion permits one commission entry. Entries move from pending to approved, then optionally to paid; reversal is also supported and every transition requires a note. “Paid” records an external payment reference: it does not transfer money. Currency balances must never be combined without conversion rules. Reporting dates use UTC; date filters affect clicks, conversions and commissions linked to filtered conversions. Responses default to 100 records per section/page (maximum 500); pagination preserves overall and per-link analytics totals. Campaign and date filters are supported.

### Storage decisions and limits

The storage-independent repository exposes exclusive domain work, reads and immutable event appends. The Sheets adapter stores one event per change, including actor/time/action and entity snapshot, and materialises the current state in linear time. This replaces multi-tab read–modify–write operations with one auditable append per mutation. The audit history lives in the spreadsheet; the portal displays current entity state. A conventional database can implement the repository contract later without spreadsheet logic entering controllers or UI.

The journal is bounded to 30,000 events, uses a three-second process-local read cache and serialises local mutations. Link/campaign creation supports `Idempotency-Key`; conversion references and commission constraints prevent duplicate financial records within the supported single-writer model. Ambiguous appends reconcile by event ID instead of replaying the append. RAW input prevents formula execution. Do not edit, reorder or delete journal rows while the application runs. Archive with the writer stopped, preserving latest entity snapshots and an external audit backup; there is no automatic archival job.

This is a low-volume initial implementation. Synchronous click persistence consumes Sheets quota and can delay redirects during outages. There is no durable queue, distributed lock, cross-instance uniqueness guarantee, fraud engine, automatic sales webhook or automated payout integration. Before increasing traffic, agree a throughput/retention target and a durable coordination strategy. Global rate limiting is currently process-local. Existing signed cookies cannot be centrally revoked, but affiliate status and configured admin access are rechecked per request; session expiry is eight hours. No banking data or Google tokens are stored in the journal.

### API surface

- `GET /auth/affiliates/google` and callback: independent OAuth.
- `GET /api/affiliates/session`, `POST /api/affiliates/logout`.
- `GET /api/affiliates/overview?page=1&limit=100&from=YYYY-MM-DD&to=YYYY-MM-DD`: permission-scoped paginated records and analytics.
- `POST /api/affiliates/affiliates`: own application; `POST /api/affiliates/profile`: own profile update.
- `PATCH /api/affiliates/affiliates/:id`: administrator status change.
- `POST/PATCH /api/affiliates/campaigns[/:id]`: administrator campaign management.
- `POST /api/affiliates/links`, `PATCH /api/affiliates/links/:id`: creation/status management with ownership enforcement.
- `POST /api/affiliates/conversions`: administrator-confirmed source reference and click ID.
- `POST /api/affiliates/commissions`, `PATCH /api/affiliates/commissions/:id`: explicit amount creation/status transition.
- `GET /r/:code`: public redirect, proxied through Next to Express.

Mutations require JSON, matching origin when supplied, and `X-CSRF-Token`. Ownership and administrator checks are independent of UI visibility. Existing error envelopes and HTTP status conventions are retained.

### Helmet resolution fix

Removed the declaration-file `paths` alias from `backend/tsconfig.json`. That alias is also consumed by `tsx`, redirecting a runtime package import to `index.d.mts`, which has no executable default export. Normal NodeNext resolution correctly pairs Helmet's `index.mjs` runtime with its adjacent ESM declarations. The locked Helmet 8.3.0 tarball includes both declarations and runtime files. Both source execution under Node 24.8.0 and the compiled backend build are checked without aliases or edits to node_modules. If another environment still reports missing types, use a clean root `npm ci` with the tracked lockfile and supported Node version rather than restoring the alias.

### Verification

`npm test` includes affiliate domain, real repository/transport-fixture and independent-session API checks alongside the visitor tests. Existing visitor fixtures were updated to use the current `Meeting` purpose rather than a removed option; visitor business rules were not broadened.

`npm run test:affiliates:live -w backend` is an explicit opt-in check against the configured real affiliate spreadsheet. It uses an injected identity in an isolated test app, creates identifiable synthetic records, verifies referral redirects, UTM/click persistence, conversion deduplication, commission transitions and readback, then clears only its appended rows after checking pre-existing data. It does **not** claim to test real Google sign-in. Run it only while other affiliate writers are stopped; an unexpected concurrent change aborts cleanup for manual review.

Local verification used the root `npm run dev` command with `FRONTEND_PORT=3001 APP_BASE_URL=http://localhost:3001` because port 3000 belonged to another application. Express listened on 127.0.0.1:8080. The real affiliate spreadsheet was created through the connected browser after service-account spreadsheet creation returned 403, then shared with the service account and configured only in ignored `backend/.env`. Real persistence tests passed and synthetic records were cleaned. The initial Google sign-in attempt returned `redirect_uri_mismatch`. Both local affiliate callbacks (ports 3000 and 3001) were then registered through the connected Google Cloud console, preserving existing reception callbacks. Real Google sign-in subsequently passed. A temporary process-only affiliate administrator grant for the selected Google test account was used to verify approval, campaign creation, link creation, redirects, conversion confirmation and commission approval/payment status in Chrome against real Sheets. It was removed after testing; no administrator grant was persisted. Mobile/tablet/desktop checks found and fixed dropdown overflow. Production affiliate callbacks and permanent administrator emails still need configuration. No payment was transferred.
