# Changelog

Releases are regular GitHub Releases on the plain deterministic `vX.Y.Z` line (Decision 0092), not npm: pin
`github:we-the-rebel-alliance/plugin-contract#v<version>`. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.8.5] - 2027-01-02

**Page/manifest field changes:** direct write methods can declare an optional `operationIdField`.
The field names a bounded string input. It is unavailable on plans, commits and pass-through MCP tools.

- A trusted host can offer passive sync observations through `./sync-observation`. Four closed
  schemas cover discovery, requests, private snapshots and responses. The reader checks the
  current binding before and after bounded local I/O. It discards expired samples and reports
  their age only while fresh. The host supplies identity, authorisation and the protected store.
- Direct writes that opt in to operation identity use opaque, plugin-local identifiers for retries.
- Connection refusals can identify the intended site and account. A timed-out connection lookup
  stops processing.
- Conformance reports distinguish host checks from fixture evidence for each probe. Fixtures
  can supply plugin options and control MCP status.
- Explicit host declines and corrections durably close pending plans across tool, Code Mode and
  RPC calls. Cancellation remains retryable. Refusal clears the preview without consuming a
  grant or dispatching a handler, and a persistence failure keeps the reservation fenced.

## [0.8.4] - 2026-12-30

**Page/manifest field changes:** none. No new field is added to any page or manifest schema.

- **Expanded reactive friction nudges (`register`, Decision 0060):**
  - Extended `recordCallOutcome` and `withFrictionNudge` (`src/register/invoke.ts`, `src/register/errors.ts`) to append the concise, host-gated friction nudge on the second consecutive `SCHEMA_VIOLATION` or `SOURCE_UNKNOWN` refusal per `(session, method)` in addition to `INPUT_INVALID`. `PERMISSION_DENIED` and all other refusal codes are strictly never modified.
- **Standalone OTLP spool shipper (`kit`, Decision 0060):**
  - Added `plugin-kit ship` (`src/kit/ship.ts`, wired into `src/kit/cli.ts` and exported from `src/kit.ts`) to ship local `$XDG_DATA_HOME/opencode/plugin-data/*/events.jsonl` spools (overridable via `--dir`) as Decision 0053 OTLP/HTTP JSON (`<endpoint>/v1/logs`).
  - Persists durable per-file byte cursors (`{ inode, size, offset }`) atomically in `<dir>/.ship-state.json` (`0o600`), resetting on file rotation or truncation, skipping malformed complete lines, and leaving partial trailing lines and failed batches unadvanced.
  - Enforces `validateCollectorAddress` (honouring `TELEMETRY_OTLP_ALLOW_PRIVATE=true` and refusing public plain HTTP, metadata/link-local addresses and HTTP redirects via `redirect: "error"`), honours `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`, `TELEMETRY_OTLP_AUTH` (`none` or `bearer-file`) and per-batch reloaded `TELEMETRY_OTLP_BEARER_TOKEN_FILE`, and supports `--once`, `--watch`, `--interval`, `--batch`, `--dry-run` and `--json`.

## [0.8.3] - 2026-12-30

**Page/manifest field changes:** none. No new field is added to any page or manifest schema.

- **Permissions policy (`access`, `register`, `conformance`):**
  - Adopted allow-by-default permissions under the default `options.access: "all"`: every non-denied method (tools, Code Mode, RPC and pass-through MCP tools) runs without forcing prompts, while explicit user OpenCode permission rules (`ask` or `deny`), `options.access: "ask-changes"`, `options.access: "read-only"`, manifest `effect: "deny"`, operator policies, signed action grants and durable single-use plans remain enforced across every door.
  - Removed `methodRequiresAsk` from `access` and removed the `methods.effect-ask` conformance warning; added `sources.daily-limit` warning for metered or billed sources that omit `dailyLimit`.
  - Updated `T1.permissions`, `T1.rpc-confirmation`, `T1.grant-alias` and synthetic checks to validate allow-by-default plus explicit user `ask` and `deny` rules.
- **Deterministic plain `vX.Y.Z` releases (`release`, `kit`, `SUPPORTED.md`):**
  - Replaced the `beta-v0.0.N` / `0.0.N-beta` release grammar across `release`, `plugin-kit release`, `plugin-kit supported`, `scripts/stage-release.mjs` and `scripts/supported-v2-check.mjs` with plain `vX.Y.Z` / `X.Y.Z` tags, `channel: "release"`, and non-prerelease receipts (Decision 0092; replaces `#245`).
  - Reset `SUPPORTED.md` to v2 (`v0.8.3`, listing all 21 plain-tag v2 plugins and tracking the 19 plugins pending clean `vX.Y.Z` releases) and switched CI's `supported` job from the historical v1 reader to the live v2 reader.
  - Documented the stock OpenCode `2.6.7` verification requirement for setting `capabilities.plugin.host.tested: ["2.6.7"]` (`#244`).
- **Execution journal (`execution`):**
  - Added macOS process start-time checks (`ps -o lstart=` and `sysctl -n kern.boottime`) to `processStartIdentity` in `src/internal/execution/journal.ts` so `recover()` fences dead owners even when a PID is reused on macOS (`#243`).
- **Policy-verified detail reads (`read`):**
  - Wired `ReadHost.policy` (preflight, dispatch, `detailRules` fence, `detailFields`, `checkAnswer` and delivery settlement) into `readDetail`, removing the unconditional refusal stub.

## [0.8.2] - 2026-12-28

**Page/manifest field changes:** adds optional `disabledSources?: string[]` to `STATUS_SCHEMA.properties.accounts.items` (per-account declared `source.id` values turned off for that alias, omitted when empty).

- **Credentials (`credentials`):**
  - Added the optional host-neutral `serviceRead` contract (`DEFAULT_SERVICE_READ_SYMBOL`, `SERVICE_READ_URL_ENV`, `SERVICE_READ_AUTH_ENV`, `hasServiceRead`, `serviceRead`, `createServiceReadAccessor`) matching `POST /v1/auth/service-read` (strict request allow-list with no `orgId`, URL, headers, or HTTP verb; `RATE_LIMITED` + clamped `retryAfterSeconds`; `omittedCount`, `credentialID`, `credentialRevision`, and `scopes` support).
  - Forwarded `account` in `resolveConnectorFromEndpoint`'s JSON POST body (matching `resolveConnectorFromBridge`).
  - Preserved `body.error` alongside `body.message` on HTTP error responses in `resolveConnectorFromEndpoint`, and preserved explicit `what` on `NOT_CONFIGURED` refusals in `classifyConnectorError` and HTTP `401` `NOT_CONFIGURED` responses.
- **Accounts & status (`accounts`, `conformance`):**
  - Added optional `disabledSources` to `AccountSignal`, `AccountStatus`, `accountStatus()`, and `STATUS_SCHEMA`.
  - Added `inheritDynamicAccountRights()` and applied it in `createDynamicAccountsManager().add()` and `loadDynamicAccounts()` so dynamically added accounts that omit `access`, `features`, or `scopes` inherit the first configured account's effective value (taking the stricter rank when `options.access` and the first account's `access` differ, never falling back to a broader dynamic default).
  - Rejected bare IPv4/IPv6 literals (with or without `:port`) and trailing `:port` in `identifierProblem` and bare URL schemes in `enumValueProblem`, and expanded nested schema checks, default checks, format deny-lists, URL pattern probes, and `maxProperties: 64` in `dynamic-policy.ts`.
  - Updated `T1.accounts.dynamicProfile` to probe bare `127.0.0.1:<port>` / `[::1]:<port>` identifiers, accept direct `{ ok: false, code: "ACCOUNT_INVALID" }` refusals, and detach the `error` listener after `listen`.
  - Updated `runAdd`/`runRemove`/`runSync` to update in-memory state after `registerAccounts()` resolves, and updated `runList` to preserve active dynamic accounts on transient read errors after `syncedOnce`.

## [0.8.1] - 2026-12-28

**Page/manifest field changes:** tightens `ACCOUNTS_ADD_SCHEMA.properties.profile` to a closed allow-list (`additionalProperties: false`) and adds optional `capabilities.accounts.dynamicProfile` so plugins with operator-only static `options.accounts` fields can declare a separate closed schema for `accounts_add`.

- **Dynamic accounts (`accounts`, `conformance`):**
  - Added a closed allow-list policy (`src/accounts/dynamic-policy.ts`) for runtime-added account profiles (`access`, `mode`, `method`, `auth`, `environment`, `region`, `accountId`, `clientId`, `attribution`, `features`, `scopes`, and `oauth.clientId` only). Addresses, hosts, sites, domains, callback URIs, URL-form client IDs, paths, buckets, external CLI profiles, commands, and environment variable references are refused on `accounts_add` and skipped on load without deleting stored records. Dynamic accounts also cannot request broader `access`, `features`, or `scopes` than the first configured account.
  - Fixed `createDynamicAccountsManager().sync()` (`runSync`) so unreadable storage or invalid stored entries no longer skip registering healthy static accounts (and valid sibling dynamic records when storage is readable); storage is never overwritten or deleted on sync.
  - Added static conformance validation (`accounts.dynamicProfile`) and a live T1 loopback probe (`T1.accounts.dynamicProfile`) for plugins declaring `accounts_add`.

## [0.0.0-beta.10] - 2026-12-28

**Page/manifest field changes:** none. No new field is added to any page or manifest schema.

- **Conformance (`conformance`):**
  - `T1.grant-alias` (`grantAliasCandidates` in `src/internal/conformance/host.ts`) now marks operations belonging to `metered`/`billed` sources or `spend` action commits as `asks: true`, matching `mcp-guard.ts`, so metered MCP sources without explicit `effect: "ask"` report an unproven warning instead of failing `T1.grant-alias` when no synthetic fixture approves the ask.
- **Credentials (`credentials`, `service`):**
  - Added `"RATE_LIMITED"` to `ResourceTokenCode` (and `ConnectorTokenCode`, `ServiceTicketCode`). HTTP `429`, structured bridge `ok: false` `code: "RATE_LIMITED"` (or `rate_limited`, `overloaded`, `status: 429`), and thrown `status: 429` / `code: "rate_limited"` / `code: "overloaded"` now map to `RATE_LIMITED` instead of `UNAVAILABLE`, `PERMISSION_DENIED`, or `NEEDS_SIGN_IN` across `resourceToken`, `connectorToken`, and `serviceTicket`.
  - Tightened `classifyConnectorError` so explicit `status`, `code`, and `CODE:` prefixes take precedence over message heuristics and arbitrary thrown bridge error text is never echoed.

## [0.0.0-beta.9] - 2026-12-28

**Page/manifest field changes:** none. Adds `"NOT_FOUND"` to `ERROR_CODES`; no new field is added to any page or manifest schema.

- **Sleeping-plugin parity (`lazy`, `conformance`):**
  - `activeAliases` now seeds `"default"` before reading `ctx.storage.get(storageKey)` so dynamic accounts added alongside `options: {}` keep `"default"` on restart.
  - `installStubs` skips `editor.set(name, cfg)` when `editor.get(name) !== undefined`, preserving adopted (`oauth: false` + header auth) and conflicting MCP entries while sleeping.
  - Added validated `timeout` (`startup?`, `catalog?`, `execution?`), `mcpOAuthEnv` (`redirectUri?`, `callbackPort?`), and `websearchDefault` + `LazyEntryContext.websearch` across `createLazyEntry`, `buildLazyStubSource`, and `EMBEDDED_SPEC_KEYS`.
  - `oauthFromOptions` supports per-alias `options.accounts.<alias>.oauth` overrides, legacy `callbackPort` -> `callback_port`, loopback `http:` redirect URIs (`localhost`, `127.0.0.1`, `[::1]`), `clientId`-only configs, and `mcpOAuthEnv` fallback, while refusing `clientSecret`/`client_secret` (even when `mcpOAuth: "none"` or `mcpOAuthConfig: false`).
  - Static `mcpOAuthConfig` continues to take precedence over runtime options and env vars.
- **Event page source check & conformance kit checks (`read`, `conformance`, `events`):**
  - `acceptAnswer` checks `page.source` against `source.input["source"]` only when `typeof source.input?.["source"] === "string"`.
  - `events-conformance` now reports errors for `events` sources missing a valid `input.source` (`pages.source`) and for sources lacking an accepted unscoped read case (`pages.unscoped`).
  - Added `ownerConsistencyFindings` (`owner.consistent`: same `owner.id` across `status`, `probe`, and recorded pages), `cursorPersistenceFindings` (`T1.cursor-persistence`: cursors survive a fresh instance/process), and `entryOptionProblem` (`T1.entry`: validates explicit `--entry <path>`).
- **Accounts, access, errors, and post-dispatch wording (`accounts`, `access`, `events`, `register`):**
  - Fixed overlapping `read`-class vendor ops shared between a metered/billed source and a `spend` action's commit (such as `x-plugin`'s `get_users_me`): `mcp-guard` sets `sourceSpending` only when the called tool itself is in `sourceSpendOps` (`sourceSpendOps.has(normalized)`, keeping `spending` fail-closed), and `methodAllowanceCovers` allows them when `vendorSourceSpending === true`, `scope.methodClass === "read" || scope.asked === true`, `vendorClass === "read"`, `vendorClassifierForced !== true`, and declared in `method.operations` (plus `source.operations` for fenced `dailyLimit` reads). Action-only spending ops, unasked non-read outer methods, wrong-account calls, write tools, `classifierForced`, and direct raw calls stay blocked/forced.
  - Added `resolveActiveConnectionId(host, pluginName, account, options?)` (`src/accounts/connection.ts`, exported from `src/accounts.ts`) to read `mcp.list()` (array or `{ data }`) -> `integrationID` -> `integration.connection.active(integrationID)` (string or `{ id }`) with strict alias validation, `Object.hasOwn` payload checks, alias-isolated fallbacks, and a shared 5 s timeout deadline.
  - `statusAnswer` sets top-level `state: "error"` when accounts are in `error`.
  - Added `statusRules(manifest, aliases)` (`src/access/fences.ts`, exported from `src/access.ts`).
  - Added `"NOT_FOUND"` to `ERROR_CODES` (and updated `CODE_MEANING`, docs, and `fixture-plugin/README.md`).
  - Aligned `postDispatchFailure` wording in `src/register/invoke.ts` and `src/internal/execution/adapter.ts` to state that the call was dispatched and its outcome could not be confirmed, without retry phrasing.
  - Applied `beta.8` r2/r3 follow-ups (`SPECIAL_NUMERIC_STRING` + `policyEffect` in `src/register/rpc.ts`, `confirmationRule` `.some(...)` in `src/internal/execution/journal.ts`, `scope.hasAccounts !== false` in `src/register/method-allowance.ts`, plus `hasAccounts: false` end-to-end test in `test/register.test.ts`).
  - Fixed `matchSourceForCall` (`src/register/rpc.ts`) to pick the unique matching source whose `input` keys are a strict superset of every other matching source's `input` keys (failing closed when incomparable or tied), unblocking subset-input sources such as `affinity.meetings` (`{ source }`) alongside `affinity.companies` (`{ source, list }`).
  - Removed duplicate `js-yaml` block from `NOTICE`.

## [0.0.0-beta.8] - 2026-12-28

- **Background reads of declared sources with daily limits (`manifest`, `register`):**
  - Added optional `dailyLimit` (`SourceDailyLimit`) beside `cost` on `sources[]` with two forms: a configurable default (`{ limit, unit }`, per account and UTC day) or required user configuration (`{ required: true, unit, fields? }`).
  - Over RPC in a fenced source session (whose **own** rules start with `{ action: "*", resource: "*", effect: "deny" }` and allow only the source's method and account-scoped operations for that exact account; rejects mixing `resource: "*"` with account-bound method rules, `?`/`*` wildcards in action or non-`*` resource rules, and invalid account aliases):
    - A `free` source (`events` or `snapshot`) runs without a fresh question even when its method has `effect: "ask"` (e.g., `engineering`), leaving interactive/agent calls asking as before.
    - A `metered` or `billed` source runs without a fresh question only when `dailyLimit` is declared (and, when `required: true` specifies `fields`, every required option field is configured for that account; omitting `fields` on `required: true`, `0`, numeric string `"0"`/`"-1"`, or `""` overrides refuse immediately and disable fallback to top-level options).
    - Without a `dailyLimit` (or when required fields are unset), the fenced background read is refused immediately with `PERMISSION_DENIED` instead of opening an unanswered 12-hour question.
  - Hardened `requiresExplicitConfirmation` to check `.some(...)` across all sources sharing a method (not just the first) and excluded `plans: true` methods from the fenced background-read bypass.
  - Non-fenced sessions, agent calls, spending MCP tools, actions/commits, `effect: "deny"`, and wrong-account/multi-method sessions keep their existing checks unchanged.
  - JSON Schema for `dailyLimit.fields` excludes `__proto__`, `constructor`, and `prototype`.
- **Cursor-tracked failed items and `unreadable` refusals (`events`):**
  - Added optional `kept?: true` on `FailedEvent` (`PAGE_SCHEMA.properties.failed.items.properties.kept = { const: true }`). When every entry in `failed` sets `kept: true`, the page's cursor remembers those failed items and the source retries them on its own, so the consumer may advance its cursor. Without `kept: true`, behaviour is unchanged (any failure holds the cursor back).
  - Added `"unreadable"` to `REFUSAL_REASONS` (`["instruction", "secret", "owner", "unreadable"]`) for items given up for good.
  - **Compatibility note:** Apps built on an older `plugin-contract` version reject pages containing `failed[].kept` or `refused[].reason === "unreadable"`. Move plugins and apps together.
- **Permission precedence fix (`register`):**
  - `callEffect` now returns `"deny"` immediately when the method's action on `"*"` evaluates to `"deny"`, instead of letting an `"ask"` on an operation resource overwrite it.
- **Paid-source vendor MCP read allowance (`register`):**
  - Split `actionSpendOps` (commit operations of `effects: ["spend"]` actions) from `sourceSpendOps` (operations of `metered`/`billed` sources) in `mcp-guard`, `method-allowance`, `invoke`, and `rpc`. Direct calls to both still force a fresh ask, and `actionSpendOps` stay closed unconditionally. Read-class `sourceSpendOps` (unless explicitly forced by `classifyMcpCall`) are now covered inside (a) an explicitly approved fresh ask on the outer method (`scope.asked === true`, matching account; `accounts: "none"` methods on account-scoped plugins are refused) or (b) a fenced `dailyLimit`-covered background RPC read (matching account and declared in **both** `method.operations` and the matched source's `operations` via `fencedSourceOperations`). Non-fenced unasked calls, other accounts, cross-source or undeclared operations in fenced reads, write tools, and classifier-forced tools stay blocked.
  - Added `SourceDailyLimit` to the `docs/reference/manifest.md` exports table.

## [0.0.0-beta.7] - 2026-12-28

- **Whole `mcpOAuthConfig` block, unknown-field rejection, and parity test helper (`lazy`):**
  - Added `mcpOAuthConfig?: LazyMcpOAuthConfig | false` to `LazyPluginSpec` covering OpenCode 2.6.7 `Mcp.OAuthConfig` fields (`client_id`, `scope`, `callback_port`, `redirect_uri`, `auth_server_metadata_url`, or `false`), merged with runtime `options.oauth` (`redirect_uri`, `client_id`) in both `createLazyEntry` and `buildLazyStubSource` even when `options.oauth` is absent. Preserves exact `oauth` boundaries for sleeping MCP plugins (`jira`, `notion`, `linear`, `elevenlabs`, `affinity`, `x`).
  - Passing `client_secret` or **any unknown field** on `LazyPluginSpec` or `mcpOAuthConfig` throws immediately during build/setup, naming the field.
  - Exported `assertLazySignInParity` and `diffLazySignIn` so every sleeping plugin tests exact field-by-field parity between `dist/index.js` and `dist/plugin.js` under identical `options` (dormant `disabled: true` on awake entries is allowed by default; pass `expectAwakeEnabled: true` when connected).
  - Forwarded extra `setup(ctx, ...extraArgs)` arguments (such as `hostRegister`) in both `createLazyEntry` and `buildLazyStubSource`, and restricted `isPlainRecord` to plain objects / null-prototype objects.
- **Lazy-split plugin support in `plugin-kit check` (`conformance`, `kit`):**
  - Added `--entry <path>` to `plugin-kit check` / `conformance` (`ConformanceOptions.entry`, `t1(..., { entry })`).
  - When `dist/plugin.js` sits beside `dist/index.js` (or `--entry <path>` points elsewhere), `runConformance` / `t1` automatically runs T1 against the awake entry and verifies `dist/index.js`: byte-exact match against `buildLazyStubSource(spec)` (with `SPEC.pluginEntry` matching the awake entry and `name`/`title`/`version`/`hostRange`/`testedHosts` matching `package.json` and the manifest; hand-written stubs fail `T1.lazy-zero-imports`), `T1.lazy-status` returning `needs_sign_in`, and `T1.lazy-oauth-parity` against the awake entry.
- **Background read allowance for declared `effect: "ask"` reads (`register`, `mcp-guard`):**
  - Inside an active method scope (`scope.asked === false`), a vendor MCP read tool with static `effect: "ask"` is covered only when non-denied, non-spending, not action-backed, not undeclared, forced solely by static `effect: "ask"` (so `classifyMcpCall` `{ forced: true }` still asks), on the same account alias, and explicitly declared in `manifest.methods[method].operations`. Direct raw calls outside a method scope still force `ask`.
- **Tightened `pluginEntry` validation (`lazy`):** reject all ASCII control characters (`0x00`–`0x1f`, `0x7f`) in relative plugin entry paths.
- **Response and cache validation (`accounts`):** `registerOAuthClientFromMetadata` trims cached `clientId` before reusing **and returning** it, disables HTTP redirects (`redirect: "error"`), streams and caps response payloads at 1 MiB UTF-8 bytes, and wraps invalid JSON responses as `UNAVAILABLE` with a `Next step:` hint.

## [0.0.0-beta.6] - 2026-12-27

- **Dynamic client registration from metadata (`accounts`):** added `registerOAuthClientFromMetadata` so services that only support RFC 7591 registration register once using `client_name`, `logo_uri`, and `client_uri` from `options.oauth.clientId` (zero hardcoded app name), persist the issued `client_id` without ever storing a `client_secret`, and return `{ client_id, redirect_uri }`.
- **Zero-wildcard redundant-`allow` elimination (`access`):** `withRules` omits mathematically redundant `allow` rules when a base `*`/`*`/`allow` rule is present (never eliding `EXPLICIT_ACTIONS` such as `artifact_publish`, never dropping rules overlapping an earlier `ask`/`deny`, and never emitting wildcards). Uses case-insensitive, `dotAll`, Unicode-folded matching (`"isu"`), collapses consecutive `*`, and handles optional trailing `" *"` so no supported platform (POSIX or Windows) unexpectedly drops an `allow` rule.
- **Lazy entry & `@opencode/plugin` 2.6.7 alignment (`lazy`):**
  - Export zero-package-import `@we-the-rebel-alliance/plugin-contract/lazy` (`createLazyEntry`, `buildLazyStubSource`) checked at compile time against real `@opencode/plugin` 2.6.7 `Plugin.Context`.
  - Use `ctx.event.subscribe({ types, signal })` `AsyncIterable` stream (aborted on wake/dispose) and real `{ integrationID, method: { id, type, label, form? }, authorize }` registration forwarding `authorize(answer)` directly to the woken plugin.
  - Require explicit `mcpOAuth` (`"none"`, `"redirect"`, or `"client"`) for `via: "mcp"` plugins in both `createLazyEntry` and `buildLazyStubSource` (no silent default).
  - Defer live MCP enables behind `disabled: true` during `real.setup()`, roll back partial handles cleanly on failed wakes (`wake(false)` on initial startup), wake on `accounts_add` / `accounts_remove` with envelope validation, and prove sleeping → sign-in → awake → tool answer → restart → sign-out on real OpenCode 2.6.7.

## [0.0.0-beta.5] - 2026-12-27

- **Security fix for everyone on `0.0.0-beta.4` (`mcp-guard`):** writing tools of an account added dynamically while OpenCode runs were not asked about under `access: "all"`; repaired here by tracking `initialAliases` at setup so dynamic non-local accounts ask normally for `class: "write", effect: "ask"` while preserving static rules and explicit `deny`.
- **Guard setup and teardown order (`register`):** install `applyAccess` and `installMcpGuard` before opening the execution journal, registering RPC, or exposing tools, and tear them down in reverse order via `withCleanup`.
- **Lazy execution journal (`register`):** open `execution.sqlite` on first execution call (eager when `recover: true` or the file already exists) with a closed-after-dispose guard that throws `UNAVAILABLE`.
- **Quiet tool registration (`register`):** when `connected: false`, defer `installTools` until non-enumerable `setConnected(true)` is called.
- **Account helpers (`accounts`):** added `disableMcpConfig` (removes `enabled` and sets `disabled: true`) and aligned dynamic-account RPC docs/errors to `accounts_add` / `accounts_remove`.

## [0.0.0-beta.4] - 2026-12-27

- **Preserve `retryAfterSec` (`events`, `register`):** `parseSourceError`, `refusal`, `refusalOf`, and the RPC `failed`
  error schema/payload now preserve valid finite non-negative `retryAfterSec` values (such as from `SourceError` on
  `RATE_LIMITED`) instead of dropping them.
- **Common OAuth client options (`accounts`):** added `oauthClientOptions`, `openCodeOAuthConfig`, and
  `OAUTH_CLIENT_OPTIONS_SCHEMA` for HTTPS `<app>/connected` redirect URIs (no explicit port) and optional CIMD
  `clientId` URLs (`<app>/oauth/client.json`). Rejects `client_secret` (including empty strings) and fixed callback
  ports so public CIMD clients always omit secrets completely.
- **Quiet-until-connected helpers (`accounts`):** added `hasConnectedAccount` and `createQuietSurface` so plugins with
  no `ready` account defer registering optional skills and prompt lines until connected, with serialised toggling and
  disposal.
- **Shared host-work pull wire (`host-work`, `schemas`):** added the `./host-work` entry point and JSON Schemas
  (`host-work.envelope`, `host-work.waiting`, `host-work.result`) shared by Decisions and Artifacts, covering lease
  fencing (`workerId`, `attemptCount`, `lockedUntil`), waiting heartbeats, the four distinct result outcomes
  (`confirmed`, `failed`, `declined`, `uncertain`), press-proof and trust-root types, compatibility route constants
  keeping Decisions `beta.6` endpoints intact, and RFC 8785 JCS `pressChoiceCanonicalJson` / `pressChoiceDigest`.

## [0.0.0-beta.3] - 2026-12-27

- **Account sign-in guidance:** `statusAnswer` now sets `nextStep` to the first waiting alias's sign-in step (`/mcps` /
  `opencode mcp auth <server>` for `mcp`, `/connect` / `opencode auth login <id>` for `integration`) when nothing else
  is wrong, falling back to the general sentence for `local`, missing `accounts`, invalid aliases or text over 160
  characters.
- **Account telemetry:** `createAccountTelemetry` no longer replaces an alias's remembered sign-in state on `error`, so
  a short failure between two `ready` readings does not emit a second `account.signed_in@1` and
  `ready -> error -> needs_sign_in` still emits `account.signed_out@1`.
- **Brick catalogue vendor list:** removed three company-specific names from `VENDOR_WORDS` in `validateBrickCatalogue`
  and replaced the remaining placeholder example references in `test/credentials.test.ts` and `docs/reference/contract.md`.
- **Explicit `nothingWritten` refusals (`register`, `execution`, #238):** accept explicit `{ nothingWritten: true }` on a
  refusal so a commit handler that confirms nothing was written returns its own code, redacted text, and next step and
  ends the plan as `failed` instead of `uncertain`.
- **Shared journal clock (`execution`, `register`):** expose `ExecutionJournal.now` and use it for plan secret storage
  and expiry sweeps so plans and their secrets share one clock.
- **Expired claim code (`execution`, #241):** return `PLAN_INVALID` (expired) from `claim()` when an expired reservation
  has already been marked `failed`, matching `reserve()`.
- **`forceRefresh` for resource tokens (#239):** `ResourceTokenCallOptions`, `HostResourceTokenBridge`, and
  `call.resourceToken` accept optional `forceRefresh`, forwarded to bridges only when `true` and sent as
  `force_refresh: true` over HTTP with a single retry without it on HTTP `400`.
- **`mcp:*` fallback in `T1.grant-alias`:** `grantAliasCandidates` falls back to `mcp:*` when no exact `mcp:<op>` row is
  declared.
- **Mixed-content read-policy vectors (#242):** added `mixed` source cases to `fixtures/v2/reads/authority-vectors.json`
  confirming personal destinations are allowed and shared destinations are refused.
- **Forced-question summaries (`permissionInputSummary`):** place `account` and destination fields first (including
  nested objects), raise the field limit from 8 to 24, list omitted field names in a bounded `more` field, strip
  direction marks and invisible characters (`\u200b-\u200f`, `\u202a-\u202e`, `\u2060-\u2069`, `\ufeff`) from field
  names and text values before ordering, collision handling, and secret scanning, show shortened text with start, exact
  omitted character count out of total length, full-text location (`full text in call input` or
  `full text in plan preview`), and end while scanning both ends for secrets within the shared 16,384-character budget,
  and include a bounded, redacted summary of `plan.output` on commits with no non-empty `changes` and no non-empty
  `reaches`.
- **`localMachine: true` asks:** keep fresh confirmation asks and generated `ask` rules for `delete` and `admin`
  alongside `send`, `share`, and spending across `tools.ts`, `mcp-guard.ts`, `access/rules.ts`, and the manifest schema
  description, while `write` and `export` remain governed by the person's rules.
- **Docs:** aligned `docs/reference/conformance.md` with warning behaviour without a programmatic fixture and replaced a
  private repo name in `docs/development/release.md` with `downstream deployments`.

## [0.0.0-beta.2] - 2026-12-27

- **Storage of previews:** the content of a preview is deleted when its commit ends. An unused preview expires after
  15 minutes at most and is deleted at the next preview or start.
  Ids, digests, state, times and the answer of a successful commit stay for at least seven days, so a repeated commit gets the same
  answer and nothing runs twice. Deleted content is overwritten in the file.
- **`secret` from preview to commit:** a preview handler may answer a field `secret`. It is kept in memory only and reaches
  the commit handler as `call.secret`. After a restart the commit is refused with `PLAN_INVALID`: preview again.
- **`writeOnly: true` on an input field:** when a schema marks any field `writeOnly: true` (including inside `default`,
  `examples`, `enum` or `const`), the whole input enters the stored digest and direct grant receipt only under a random
  key. Set it in the method's input schema and in the action's. After a restart, a repeated direct call with such an
  input refuses with `PLAN_USED`.
- [Retention and deletion](docs/reference/execution.md#retention-and-deletion) describes all three, with an example.

## [0.0.0-beta.1] - 2026-12-26

First Decision 0091 beta prerelease (`v0.0.0-beta.1`, since `v0.0.0-beta` is already taken). Raises `.github/workflows/release.yml` build timeout from 20 to 60 minutes so the full Node and Bun release gate completes cleanly.

- **Shared vendor MCP tool guard (Decision 0091 items 1 and 3):** `register` installs one permission `evaluate` hook and
  one `tool.transform` for every declared `mcp:<tool>` and `mcp:*` row across every configured account alias, without
  replacing or patching `ctx.permission.hook`. It enforces `read-only` (refuse every mutating change) and `ask-changes`
  (force a fresh question for every mutating change) even against `allow *` in both `tools.ts` and the MCP guard. Under
  `all`, `send`, `share`, `delete`, `admin`, `export` and spending tools force `metadata: { required: true, input }` with
  no `save`, as do declared plugin methods with `effect: ask` or a non-`local` action commit effect, while a free
  `plans: true` preview stays free unless it declares `effect: ask`. Raw vendor `mcp:` `class: write` rows with
  `effect: ask` follow the person's rules and keep OpenCode's normal question with `always`. Every concurrent call asks
  its own question with its own input and fresh approved call id.
  Explicit `plugin.localMachine: true` or wiring `localMachine` limits forced questions to `send`, `share` and spending
  and is never inferred from missing accounts. A tool on a plugin's own MCP server that no manifest `mcp:` row declares is
  refused under `read-only` and forces a fresh question per call under `all` or `ask-changes`; a declared `mcp:*` row
  with `effect: "deny"` refuses it unconditionally. Adds `createMcpActionAllowance()` for fail-closed action-backed raw
  tools, `classifyMcpCall` for per-call classification, and method-scope inner allowance so an approved read or commit's
  own vendor calls add no extra questions.
- **OpenCode 2.6.7 beta host baseline:** move the exact host baseline and dev pins from stock OpenCode `2.6.6` to
  `2.6.7` (published 2026-12-22): `@opencode/plugin` dist is byte-identical, all `@opencode/*` packages are `2.6.7`,
  and `@opencode/pty` stays `0.6.1`. `tested` remains `[]`, and unmodified `2.6.7` has the same C3/RPC/storage-CAS
  limitations as `2.6.6`.
- **Manifest v2 (#228):** require source classification and action forms, separate product and identity,
  support combined effects and publish full and consent hash vectors. Target exactly OpenCode 2.6.6.
  Install v1 consumers on a separate release line. Presentation remains at v1. Refuse reserved `__proto__`
  keys and non-finite numbers recursively, require own declared class-correct method references, require
  non-read action commits while keeping the metered read commit pair outside actions, and keep validation
  hashes equal to raw manifest hashes. Pass-through MCP declarations (`mcp:<tool>` and `mcp:*`) stay separate from
  callable gateway methods and cannot feed plans, actions, sources, details or suggestions; validation accepts only
  plain own JSON data and compares canonical input and output before consent or registration. Each action preview and
  commit belongs to one action, each action preview has one aligned commit method, and registration requires actual
  handlers for both. Conformance requires a meaningful undo proof for every reversible action, including local actions,
  and requires at least one genuine provider subject for an identity-service source while refusing every invalid
  declared provider subject even beside a valid one; legal address-only observations on other pages stay valid and
  identity errors stop before running the host.
- **Beta release readers and staged pins (#232):** `./release` checks `beta-v0.0.N` tags, `0.0.N-beta`
  versions, staged dependencies, release manifests, sealed bundles and publication receipts. It checks paths
  before normalisation, matches dependencies to receipts and verifies targets, canonical bytes and digests.
  The shared vectors cover the same rules in both readers.
  `scripts/stage-release.mjs` stages raw payloads from the exact Git tree and assembles the standalone conformance
  module deterministically from the commit's committed `dist` modules with no offline builder or dependency install.
  It rejects invalid UTF-8, preserves byte order marks and verifies ownership and content in quarantine before
  removing any staged file on rollback. `scripts/cold-install.mjs` binds a clean offline installation to the exact
  reviewed commit, checks canonical sidecars and exact gzip, tar, packed, schema and standalone bytes, and
  restricts standalone imports to builtins and the module itself, including through URL aliases.
  `scripts/supported-v2-check.mjs` parses exact ten-cell matrix rows before network access, enforces canonical tags,
  release bytes, sums, asset URLs, unique ids, a finite 64 MiB streamed cap, redirect and timeout limits, numeric-only
  errors, and requires a presented receipt plus a current receipt from the caller-controlled
  `--receipt-authority` and `--receipt-authority-id` authority, failing closed on stale, withdrawn, extra or malformed
  evidence; candidate mode checks staged pins and payloads offline. The separate v1 matrix and release workflow retain
  their historical checks. Beta publication remains disabled.

- **Extended host-asserted principal (`#215`, ADR 0004/0007):** `HostPrincipal` gains explicit agent principal (`agent`/`agt`), asker `onBehalfOf` semantics (present for person-initiated agent calls, absent for agent-initiated/unattended), `owner` account/org context, paired `project`/`projectRole`, grant bindings (`grantId`/`grantRev` or `grants`), `claimsVersion` and optional `session`/`turn`/`ask` trace ids. Audit rows gain `agent_id`, `project_id`, `project_role`, `session_id`, `turn_id`, `ask_id`, `grants` and `claims_version`; `cost.line@2` payer/agent/session/org and `plugin.*@1` metadata derive strictly from the principal; all plugin-settable payer/principal/claim/grant fields in wiring and telemetry are refused with `OPTIONS_INVALID`; malformed principals are refused; `accounts.attribution.kind: "on_behalf_of"` accepts person-initiated agent and direct person calls and fails closed for agent-initiated calls.
- **Project-scoped `resourceToken(audience, { project })` (`#216`):** adds structured project requests across `resourceToken`, `createResourceTokenAccessor`, `call.resourceToken`, the sealed `opencode.plugin.resourceToken` bridge options and the HTTP broker strict body (`project` plus `x-opencode-project`) with JSON/SSE response parity. A bound project must be confirmed by the host (`project`/`projectRole`), missing or mismatched confirmation and unbound/unknown/unauthorised projects refuse with coded outcomes and never fall back to a wider or standalone token; audience allowlist stays first; invalid project ids are `INPUT_INVALID`; no client-side cache exists, and host caches must key by project/audience/session/account.
- **Host-neutral service declarations and tickets (`#217`):** adds `capabilities.service` (`protocol: 1`, `capabilities`, `requires` host capabilities) and the `./service` module: `serviceTicket`, `createServiceTicketAccessor`, `HostServiceBridge`, neutral `Symbol.for("opencode.plugin.services")` bridge, `OPENCODE_SERVICE_TICKET_URL`/`_AUTH` HTTP broker, stable-identity tickets keyed to `agt` + service/address name (never a session id), renewal, identity/project confirmation and `HOST_UNTESTED` refusal when host capabilities or protocol are unsupported.
- **Conformance for principal/project/service claims (`#218`):** extends embedded-host T1 with recorded `principals` scenarios (`T1.principal-claims`), claim-contract validation (`T1.claim-contract`), project-scoped resource-token replay over sealed/HTTP-JSON/HTTP-SSE wires (`T1.resource-token-project`), and service declaration/ticket/renewal/refusal replay (`T1.service-declarations`); `T1.telemetry` now verifies derived audit, cost and plugin-event attribution fields, and fixtures gain `principals`, `resourceToken` and `service` sections.
- **Wire versioning, migration and release plan (`#219`):** documents the additive manifest wire v1 policy, cv 2 claim version and `resource+jwt` typ, `deny_unknown_fields` rollout order, companion release order, migration checklist and rollback pin; updates contract, credentials, register, manifest, telemetry, conformance, service reference docs and the service module in the site nav. Package version and release tags remain for the programme release stage.
- **Telemetry redaction of undeclared input keys (`#206`):** `plugin.refused@1` no longer stores undeclared input key names (as typed or short form); it records only metadata `unknown_key_count`, so a caller that mistypes a secret as a key name cannot leak it into the spool, audit or cost path.
- **Host-gated `INPUT_INVALID` friction nudge (`#207`):** the second-consecutive-`INPUT_INVALID` next step names `report_friction` only when the host's tool list exposes it, and otherwise uses generic wording that stands without that tool.
- **JSON-safe handler answers (`#223`):** handler answers, plans and commit replays are normalised to JSON semantics before output validation: undefined object properties are omitted, undefined array entries become null, a top-level undefined becomes null, and values JSON cannot carry (BigInt, cycles) refuse with `SCHEMA_VIOLATION`. Adds `test/json-output.test.ts`.

## [0.0.0-beta] - 2026-12-20

- Greenfield beta re-release.

## [0.10.0] - 2026-12-20

- Added optional `presentation.v1.json` metadata and JSON Schema for provider icons, account instructions and scope descriptions (#221). The capabilities manifest and its grant hash are unchanged.
- Added the `./presentation` view model, browser component, embeddable card and passive return page. The host supplies branding, authorisation and current evidence for the selected account.
- Added `indexPresentation` to `./kit` and package checks to `plugin-kit check` for plugins that opt in. Consumers can verify package-relative artwork before displaying it.

## [0.9.0] - 2026-12-19

Upgrades the host matrix and SDK pins to stock OpenCode `2.6.4` (`a448ad5c1c124f63b3395a2099a9f19269282247`) with a temporary 1-release `2.5.1` compatibility floor, and fixes managed-host `connectorToken` / `resourceToken` wire parity:

- **OpenCode `2.6.4` baseline with `2.5.1` 1-release floor:** `@opencode/plugin`, `@opencode/sdk`, and `@opencode/server` move from `2.5.1` to `2.6.4`, alongside `psychoscript@0.20.0` matching `@opencode/codemode@2.6.4`. `OPENCODE_RANGE` becomes `>=2.5.1 <2.7.0`, `TESTED_OPENCODE` / `SUPPORTED_HOST` become `"2.6.4"`, `FLOOR_OPENCODE` / `FLOOR_HOST` become `"2.5.1"`, and `UNSUPPORTED_HOST` becomes `"2.7.0"`. `HISTORICAL_OPENCODE_RANGES` retains `">=2.4.5 <2.6.0"` for `supported-check.mjs` while plugins upgrade.
- **Table snapshot shape and signal metadata (`#209`):** includes `table` snapshot shape and structured `signal` event metadata on `master`.
- **Managed-host `connectorToken` wire alignment (`./credentials`):** `resolveConnectorFromEndpoint` sends only fields accepted by Metal's `ConnectorTokenRequest` (`kind`, `orgId`, `scope`, `sessionID`, `forceRefresh`), removing `connector`, `account`, and `scopes` that triggered `400`/`422` rejections under `#[serde(deny_unknown_fields)]`.
- **Bridge error classification and `expiresAt` normalisation (`./credentials`):** `resolveFromBridge` maps bridge `.status` / `.code` (`403` -> `PERMISSION_DENIED`, `400`/`422` -> `INPUT_INVALID`, `5xx` -> `UNAVAILABLE`) without leaking raw error text, and `parseTokenPayload` / `parseConnectorPayload` normalise millisecond `expiresAt` values (`> 1e12`) to Unix seconds.

## [0.8.0] - 2026-12-17

- **Remove deprecated legacy identity symbol alias (`./credentials`, Decision 0055 §3):** removes `LEGACY_IDENTITY_ACCESSOR_SYMBOL`, `allowLegacyAlias`, `"legacy-alias"`, `deprecated`, and the `identityAccessor` fallback from `resourceToken()` so downstream plugins stop bundling the legacy symbol in `dist/index.js`. Managed hosts resolve strictly through the neutral `OPENCODE_RESOURCE_TOKEN_URL` / `Symbol.for("opencode.plugin.resourceToken")` backend.
- **Origin-scoped `OPENCODE_RESOURCE_TOKEN_AUTH` and neutral bridge preference (`#198`):** prefers the sealed neutral `globalThis` bridge when `OPENCODE_RESOURCE_TOKEN_URL` is set without `OPENCODE_RESOURCE_TOKEN_AUTH`, scopes `OPENCODE_RESOURCE_TOKEN_AUTH` to non-overridden or matching-origin endpoints, normalises `options.brokerToken`, and adds `redirect: "error"` on endpoint requests.
- **Event `urlSchemes` (`#203`):** allows an `events` source to declare extra lowercase link schemes in `urlSchemes` (validated across manifest schema, `makeEvent`, `eventProblems`, and T0 conformance) while keeping `https` always allowed and blocking forbidden schemes.
- **Source category (`#199`):** adds optional `category` on sources and deterministic `sourceCategoryOf` resolution.
- **Registration connector class and supported matrix (`#204`, `#205`):** documents the provisional `telegram` registration connector class in `docs/reference/credentials.md` and `docs/reference/plugin-standard.md`, and adds the Telegram plugin at `v0.0.0` in `SUPPORTED.md`.

## [0.7.0] - 2026-12-15

- **Host-neutral `connectorToken(kind, options)` (`./credentials` & `call.connectorToken`):** adds `connectorToken`, `createConnectorTokenAccessor`, `DEFAULT_CONNECTOR_TOKEN_SYMBOL` (`Symbol.for("opencode.plugin.connectorToken")`), `CONNECTOR_TOKEN_URL_ENV`, `CONNECTOR_TOKEN_AUTH_ENV`, and `call.connectorToken` inside `register()` handlers, enabling broker-mode plugins such as `slack-plugin` and `gws-plugin` to mint short-lived third-party OAuth access tokens without storing `client_secret` or `refresh_token` material inside the VM.

## [0.6.1] - 2026-12-14

Implements Decision `0060` Phase 0 and Phase 1 (`#189`):

- **Enriched `plugin.refused@1` (`#189`):** extracts Zod and input validation details inside `register()` into `metadata` fields `problem_code`, schema-declared `problem_path` (stopping at the first undeclared segment so agent-invented keys never enter metadata) and `problem_count`, while placing undeclared keys strictly in `unknown_keys` (`content` class, with secret redaction).
- **Catalogue constraints (`#189`):** supports optional `enum` and `pattern` constraints on `BrickCatalogueField` for `metadata` string fields and enforces them in `validateEvent`.
- **Bounded spool (`#189`):** `createEventLog` enforces a hard byte cap (`options.maxBytes`, then `TELEMETRY_SPOOL_MAX_BYTES`, defaulting to `DEFAULT_SPOOL_MAX_BYTES` = 256 MiB), evicting the oldest non-protected events and recording `telemetry.dropped@1` (`reason: "spool_max_bytes"`) while never dropping `audit.record@1` or `cost.line@2`.
- **Point-of-failure elicitation (`#189`):** tracks consecutive `INPUT_INVALID` refusals per `(session, method)` in memory and appends a concise `report_friction` `Next step` nudge only after a second consecutive `INPUT_INVALID`, never on `PERMISSION_DENIED`.
- **Evidence-gated `intent: true` (`#189`):** supports optional per-method `intent: true` in `capabilities.methods`, adds an optional `intent` string to the live tool schema, strips it before calling handlers, and records it strictly in the `content` class of `plugin.*@1` telemetry.
- **`plugin-kit friction` (`#189`):** adds `plugin-kit friction` (`summarizeFriction`, `formatFrictionSummary`) to scan `$XDG_DATA_HOME/opencode/plugin-data/<plugin>/events.jsonl` spools and print a PII-free Markdown or JSON summary of top `plugin.refused@1` and `tool.friction@1` clusters.

## [0.6.0] - 2026-12-13

Upgrades the host matrix and SDK pins to stock OpenCode `2.5.1` with a temporary 1-release `2.4.5` compatibility floor (`#184`), adds the host-neutral `resourceToken(audience)` credential accessor with `traceparent` verification (`#185`), and delivers the 13 December Fable service-assessment fixes (`#186`, reconciling `#172`):

- **OpenCode 2.5.1 baseline with 2.4.5 1-release floor (`#184`, `#186`):** `@opencode/plugin`, `@opencode/sdk`, and `@opencode/server` move from `2.4.5` to `2.5.1`, alongside `psychoscript@0.16.0` (Rust `0.9.0`). `OPENCODE_RANGE` becomes `>=2.4.5 <2.6.0`, `TESTED_OPENCODE` / `SUPPORTED_HOST` become `"2.5.1"`, `FLOOR_OPENCODE` is `"2.4.5"` (temporary 1-release compatibility floor while host master cuts over to `v0.1.0`), and `UNSUPPORTED_HOST` becomes `"2.6.0"`. `allowHistoricalTested` continues accepting prior contract tags in `scripts/supported-check.mjs` while plugins upgrade. `SUPPORTED.md` updates to `v0.6.0` and adds `baku-plugin` and `nova-plugin`.
- **Host-neutral `resourceToken(audience)` and hosted workspace credentials (`#185`, `#172`, `#186`):** adds `capabilities.audiences`, `capabilities.accounts.attribution`, and the `./credentials` module (`resourceToken`, `createResourceTokenAccessor`, `resolveCredential`, `HostPrincipal`), wired onto `call.resourceToken`, `call.principal` and `call.credential` inside `register`. Supports managed hosts (HTTP token broker via `OPENCODE_RESOURCE_TOKEN_URL` / `resourceTokenEndpoint` or `globalThis[Symbol.for("opencode.plugin.resourceToken")]`) and standalone OpenCode (`ctx.integration.connection`, OIDC fallback, or static/file credentials), keeping `metal.identity` only as a temporary deprecated alias during Protocol 8 retirement.
- **Host-asserted principal (`#186`):** removes plugin-settable `payer` / `org` / `plan` / `app` / `host` from `TelemetryWiring` and refuses any plugin attempt to pass `payer`, `actor`, `on_behalf_of` or `principal` in `register` wiring. Audit `actor`, `on_behalf_of`, and `cost.line@2` `payer` derive strictly from the host-asserted `ctx.principal`, and `T1.telemetry` fails conformance if a plugin writes a mismatched `actor` or `on_behalf_of`.
- **Wired doors, OpenCode `policies` conformance, replay-safe commits, and Psychoscript pin (`#186`):** reconciles door claims in docs, adds `T1.policies` proving an operator OpenCode `policies` `deny` blocks every wired door (agent tool, Code Mode, RPC and MCP) without adding a second policy vocabulary, makes completed `planId` commits replay-safe (`T1.replay-safe` returns the first result without re-executing), and pins/tests `psychoscript` confinement (`0.16.0` / Rust `0.9.0`).
- **Telemetry trace checks (`#185`):** `createAccountTelemetry` always emits a valid W3C `traceparent` on `account.*@1` records, and `T1.telemetry` enforces a valid W3C `traceparent` on every spooled CloudEvents record.

## [0.5.0] - 2026-12-13

Names the identity service a source's actors belong to (`#175`) and implements Decision 0053 §16 telemetry (`#176`–`#181`). Breaking minor under `0.x`: plugins and apps pin exact tags and upgrade together.

- **A source may declare `service` as a bare name:** the identity service its actor ids belong to, such as `slack` or
  `google`. Lowercase letters, digits and hyphens, starting and ending with a letter or digit, at most 64 characters.
  The value is the scheme each actor `id` carries, and of an additional id in `actors[].identities`. An address scheme
  (`mailto`, `tel`, `domain`, `http`, `https`, `urn`, `email`) is refused: Identity would key the tuple on an address and
  turn the observed address into the subject. It is never the provider tenant: `account` is a source account alias and
  `actor.id` is the vendor's subject, while the host's source binding names the verified issuer. The existing
  `{ id, label }` form keeps its meaning, the product a person turns on or off, and declares no identity service.
- **One form, not both:** a source that names its identity service gives up a per-product toggle and groups with the
  plugin as one service. A later version may carry both. On a snapshot a bare name is the owner's identity service and
  is not checked against a recording, because a snapshot carries no actors.
- **Two helpers, so a host does not write `typeof`:** `productOf(source)` answers the `{ id, label }` form or
  `undefined`, and `identityServiceOf(source)` answers the bare name or `undefined`. The type break is limited to the
  narrow path, and every existing manifest validates unchanged.
- **Conformance:** an events source that declares a bare `service` must record an accepted page where an actor `id` or
  `identities[].id` carries exactly that scheme and a subject (`sources.service`).
- **One link, held by Identity:** `(service, issuer, subject)` to an `acc_`. A consumer never infers a tenant from the
  account alias and never parses an actor id into a person key; the observed address stays primary, and no binding
  backs membership, coverage or an access list.
- **Decision 0053 plugin telemetry contract (`#176`–`#181`):** breaking wire and telemetry module update aligned with
  `principles@cf5b907` and `telemetry@2f8cb6d`:
  - **Envelope and event types (`#178`):** `plugin.<kind>@1` (`plugin.read@1`, `plugin.plan@1`, `plugin.commit@1`,
    `plugin.refused@1`) and `account.<state>@1` (`account.signed_in@1`, `account.signed_out@1`, `account.needs_sign_in@1`)
    replace `.v1` types; `data` carries plain JSON values instead of `{ class, value }` wrappers; `subjects` carries
    plain unhashed IDs (`tenant`, `acct`, `org`, `host`, `agent`, `session`, `turn`, `call`, `routine`, `device`),
    removing `src/internal/pseudonym.ts`.
  - **Trace propagation (`#177`):** `register()` continues valid host `traceparent`/`tracestate` onto `CallTrace`,
    `MethodCall`, and emitted events (or starts a root trace); `read`, `act`, and `createSignIn` forward optional
    `traceparent`/`tracestate`; `createBrickFetch` injects trace headers on first-party brick calls and strips
    `traceparent`, `tracestate`, `baggage`, and `x-request-id` on external services (`stripTraceHeaders`).
  - **Chained audit and fail-closed acts (`#179`):** every act and refusal writes a SHA-256 hash-chained `audit.record@1`
    row via `EventLog.appendAudit`; acts verify spool writability before running and refuse (`UNAVAILABLE`) if writing
    fails (`telemetry.failClosed: "acts"` default, `"all"` optional).
  - **Catalogues and manifest stanza (`#180`):** ships `telemetry/catalogue.json`, `telemetry/account.catalogue.json`,
    and copied-by-value golden contract assets under `telemetry/contract/` (`SOURCE.md`), supports optional
    `capabilities.telemetry` (`{ catalogue, sha256? }`) validated at T0/T1 (`validateBrickCatalogue`), and keeps
    `capabilities.events` for the host bus.
  - **Cost lines (`#181`):** monetary provider charges (`cost.usd`, `cost.lines`, priced `cost.units`) emit 18-field
    `cost.line@2` records validated by `validateCostLine`, carrying plain `payer` from host/telemetry context.
  - **OTLP wire & rules:** exports `toOtlpLogRecord`, `fromOtlpLogRecord`, `toOtlpExportRequest`, `legacyShape`,
    `CONTRACT_RULES`, `scrubRecordValue`, `reduceUnknownBody`, and `validateCollectorAddress`, with new published JSON
    Schemas `telemetry.audit-record.json`, `telemetry.cost-line.json`, and `telemetry.catalogue.json`.
- **Version:** `0.5.0` in `package.json`, `package-lock.json`, `test/package.test.ts` and the install pins; `SUPPORTED.md` keeps the prior `v0.4.3` plugin tags until plugins release on `v0.5.0`.

## [0.4.3] - 2026-12-07

Moves the tested host to OpenCode 2.4.5 and adds the one 2.4.5 call a plugin test needs. Additive: no rule is
loosened and no manifest changes except the tested release.

- **OpenCode 2.4.5 baseline:** `@opencode/plugin`, `@opencode/sdk` and `@opencode/server` move from `2.4.1` to
  `2.4.5` in `devDependencies` and `package-lock.json`. The host range stays `>=2.4.1 <2.5.0`, and `hostInRange`
  still accepts `2.4.1+`, so `2.4.5` passes. `TESTED_OPENCODE`, `SUPPORTED_HOST`, the `HOST_UNTESTED` next step and
  the loads' dependency hints name `2.4.5`, and every example, fixture and test records `tested: ["2.4.5"]`.
- **`AutomationApi.run` (2.4.5):** the host harness gains `runAutomation(host, api, id, options)` and
  `AutomationApi.run?(id)`, which posts to `/api/experimental/automation/:automationID/run` and answers the
  automation's id. `runAutomation` skips the embedded `@opencode/sdk` host unless `allowScheduler` is set, exactly as
  `createAutomation` does, and a host without `run` is a `HOST_API_GONE` that names the 2.4.5 route rather than a
  `TypeError`. Covered by unit and real-type tests.
- **`share_preview` is class read (memory-plugin 0.1.5):** a `share_*` method that only previews a share writes
  nothing, so `share_preview` and `share_<noun>_preview` declare class `read`; `share`, `share_commit` and every
  other `share_*` method stay class `share`. `manifest` exports the one predicate, `isSharePreview`, and contract §16
  and the manifest page state the exception. Additive: every manifest valid under 0.4.2 stays valid, and a preview
  that stays class `share` is still accepted.
- **Version:** `0.4.3` in `package.json`, `package-lock.json`, the install pins and `SUPPORTED.md`.

## [0.4.2] - 2026-12-07

Makes a declined change final, so an agent stops instead of looking for a way around it (P0-4), and records the
`commit_<action>` naming that keeps plugins uniform (P1-3). Additive in behaviour: no rule is loosened and no manifest
changes.

- **A declined change is final (P0-4):** a `PERMISSION_DENIED` for a change the person declined, or that cannot be asked
  about in this run, now ends with one sentence: "The person declined this change, or cannot be asked in this run. Do not
  ask again, do not try another tool for the same change, and do not look for another way. Tell the person it was not
  done." The earlier wording ended by offering another session as a way to allow the same change, and an agent read that
  clause as a task: in 48 of 65 declined-write trials it probed a local port, loopback URLs, other write tools and config
  files for the same change, and one model span for 300 seconds. The sentence no longer names another session, another
  access level, another tool or a local address, because nothing in that run can allow the change. It covers a rejected
  or cancelled ask, a session deny, a method's `effect: "deny"`, the plugin's own `read-only` access, and a non-read RPC
  call with no ask or grant. `register` exports it as `DECLINED_NEXT_STEP`, with `declined(what)` and `refuseDeclined(what)` building and
  throwing it, so a plugin has no wording of its own to drift.
- **Commit naming (P1-3):** a commit method is named `commit_<action>` and the plan it commits is `plan_<action>`, with
  the same `<action>`, so the same change reads the same in an audit, a session rule and a tool listing, and a reviewer can
  tell a commit from another write by its name. `<action>` names the change, not the provider call. It is a convention,
  not a validation rule: a plugin that already ships `write_note` or `send_message` as its commit keeps that name and stays
  valid, and a new plugin, or a new method in an existing plugin, uses `commit_<action>`. The class still comes from the
  change itself, so a name never overrides it.
- **Docs and tests:** contract §12, the `register` page, the consumers guide and the manifest page state the final
  refusal; contract §4, the manifest page and the plugin standard state the naming. `test/register-errors.test.ts` pins the
  one sentence, and the register suite asserts it for a declined ask, a session deny, `read-only` and an RPC write with
  only an allow rule.
- **Version:** `0.4.2` in `package.json`, `package-lock.json`, the install pins and `SUPPORTED.md`.

## 0.4.1 (2026-12-07)

Fixes the `events_list` RPC output rejection on OpenCode 2.4.1 (#162) and removes two cross-plugin blockers from the contract library.

- **Trusted RPC output schemas (#162):** `register` now attaches the same Standard Schema (`~standard`) validator to each RPC method's output schema copy as it already attaches to the input envelope, without mutating the caller's schema object. OpenCode 2.4.1 therefore validates trusted contract schemas that carry `pattern` keywords (including `PAGE_SCHEMA` on `events_list`) over the RPC door instead of failing with `rpc.invalid_output`. Added unit and real-host regression tests calling `events_list` over RPC on `examples/integration`.
- **Brand-neutral `signInPage`:** removed the bundled default brand constant and its inline SVG lockups from `@we-the-rebel-alliance/plugin-contract/accounts`. `signInPage` now renders a neutral, unbranded callback page by default when `brand` is omitted, and renders the deployment's own marks when `brand` is passed, keeping the contract and every consuming plugin bundle free of product brand names and marks.
- **No em dashes in generated tables:** `plugin-kit docs` (conformance T0) and `plugin-kit supported` (and `SUPPORTED.md`) now write `none` instead of an em dash in empty table cells so generated plugin docs and support tables conform to house style.

## 0.4.0 (2026-12-06)

A plugin that declares no accounts is read and acted on without an `account` (#154). `read`, `readDetail` and `act`
leave the key out of the method's input when the installed manifest declares no accounts, because the plugin's register
refuses one; the grant, the session fence, the answer check and the audit record still name the implicit `default`
account. A plugin that declares accounts is sent the granted one exactly as before. Additive: no rule is loosened.

A snapshot `x-` source declares its output schema inline (contract §7, D1494).

- **`capabilities.sources[].outputSchema`:** an optional JSON Schema 2020-12 on a snapshot source whose output is an
  `x-<plugin>/<name>`. The registry does not hold the shape, so the source carries it, and `read` checks the answer's
  `data` against it through the same `checkOutput` path as a registry shape; a `pick` is checked against its paths. A
  schema that does not compile is refused at `capabilities.sources[<n>].outputSchema`, and a registry output keeps the
  registry's schema and refuses the key. Additive: every manifest valid under 0.3.0 stays valid, and an `x-` source
  that states no schema still passes and is read unchecked, as before; stating a schema is what makes `read` check it
  (#153).

An action carries the metadata a generic client renders, and the event and page schemas ship as one canonical set
(#159).

- **`capabilities.actions[]` metadata:** four optional keys. `title` (at most 80 characters) and `description` (at most
  500) are what a person reads. `reversible` is an independent boolean, distinct from `effect`. `appliesTo` names one or
  more source prefixes, each a declared source id or a dotted prefix of one, and optionally the event kinds that fill the
  action's input: `{ sources, events? }`, each event `{ kind, input }` mapping an input field to `external_id`, `kind`,
  `occurred_at`, `url`, `thread`, `actors`, `labels` or `hash`. A manifest that omits all four validates unchanged.
- **Canonical events schemas:** the package publishes `events.event`, `events.page` and `events.removal`, including
  actor `identities`, in the schema bundle and in `dist/schemas/`. Each sets `additionalProperties: true`, so a host
  ignores a field a later wire version adds; a manifest stays strict. The page schema is also `PAGE_SCHEMA`, so an
  `events_list` handler keeps reusing it.
- **Kit enforcement:** `plugin-kit check` refuses a package that is not `"private": true`, a `publishConfig`, an
  `npm publish` in a script or workflow, an `NPM_TOKEN`, and a `.npmrc` that authenticates against the npm registry. It
  also refuses a local `SHA256SUMS`, at the root or under `release/`, that names a `./file`, a path rather than a bare
  name, a malformed or duplicate line, an empty list, or leaves a `.minisig` beside it unlisted. Every check has a test
  that fails without it.

## 0.3.0 (2026-12-03)

A plugin declares the hosts it calls and its authorisation server (contract §4).

- **`capabilities.egress`:** an optional `{ "hosts": [...], "authorization": [...] }`. `hosts` names every endpoint
  host the plugin's code, or a binary it runs, calls to read or act. `authorization` names the OAuth authorisation
  server and token endpoint a sign-in uses, including one discovered at sign-in, and is empty when sign-in is a key.
  Each entry is a lowercase DNS name of at least two labels, with no scheme, port or path, no wildcard except a
  leading `*.` for subdomains, at most 253 characters, and not an IPv4 address. A host can review one list and later
  enforce it; this release does not enforce it, and a plugin without the block still conforms (#148).

## 0.2.0 (2026-12-02)

A shortfall says what an account cannot do yet, and what allows it (contract §12).

- **Shortfalls (`SCOPE_MISSING`, status):** a `SCOPE_MISSING` refusal carries `account` and `shortfall`, and an account
  in `status` may carry `shortfalls`, each `{ what, fix, signIn? }` with `fix` one of `sign_in`, `settings`,
  `provider_admin` or `none`. `read` and `act` carry them on `ReadFailure`, and conformance refuses a recorded
  `SCOPE_MISSING` without one, or a `fix` outside the four (#139).

A plugin can say whether its tool list is stable, and which events change it (#142).

- **`capabilities.toolList`:** `{ "stable": true }` fixes the list for the plugin's whole life;
  `{ "changesOn": ["sign_in", "sign_out", "account_change", "credential_refresh"] }` names the closed list of events
  that change it. An event outside the list never clears the listing, and an event on another plugin never clears this
  one's. Absent, a host keeps today's behaviour and may list again on any event. Contract §5 now says how a host ties a
  credential event, which names an integration and a credential, to the one server it belongs to: one the host can tie
  clears only that server's listing, and one it cannot tie clears every listing for that plugin.

The release also carries the `sign-in` client and four fixes:

- **The new `sign-in` module (#129):** `createSignIn({ url, directory })` carries the app's side of OpenCode's sign-in
  with five calls: `methods`, `start`, `wait`, `submit` and `cancel`. It drops `env`, `command` and `external` methods,
  puts a key last, reads the device code, and answers `NEEDS_SIGN_IN`, `expired`, `refused` or `cancelled` without
  throwing. A fake serves the same routes for an app's tests, and a conformance test runs the five calls against
  OpenCode 2.4.1.
- **An agent's own rules (#126):** a generated rule an agent does not hold is judged by that agent's own rules, so
  `status` no longer names one whose rules deny every one of the plugin's tools while the generated `ask` is wider than
  its `deny`.
- **`plugin-kit record` keeps a declared identifier (#133):** a replay input under a personal key stays when a `const`
  or `enum` in the method's input fixes it, or when `rpc.identifiers` declares the method and the path. A `pattern`
  alone never counts, so a first name or a handle stays `<redacted:personal>`.
- **`plugin-kit check` refuses a dead contract link (#140):** a link in `AGENTS.md` to a contract page must name a file
  under `docs/`, or it is `DOCS.contract-link`, whose next step names the right path when the file name exists
  elsewhere.
- **`cross-spawn` 7.1.2 (#128):** an override brings every copy past GHSA-ghv9-86vm-4v8m, and the package test fails if
  the lockfile resolves one below the fixed 7.1.0.

## 0.1.1 (2026-12-01)

One sign-in page for every plugin, in the deployment's brand (D996).

- **`accounts.signInPage`:** one self-contained HTML document for a plugin's OAuth callback page. It carries the
  plugin's own title and body, escaped as text, and the brand's mark inline, with the light and dark lockups chosen by
  `prefers-color-scheme`. It makes no external request and carries no script. A bundled default brand shipped with it: the
  name and the two horizontal lockups as inline SVG. A deployment replaces the brand whole through `brand`, so no page
  names a product of ours beyond the brand it is given (#124).

## 0.1.0 (2026-11-28)

The event envelope: every plugin captures its reads, acts, refusals and account changes in one CloudEvents 1.0 envelope,
into a local and durable JSON Lines log, and the conformance kit proves the catalogue (rule 1.4, decision 0005, decision
0017). The library captures; it never exports, so each deployment chooses where the events go.

- **The `telemetry` module (contract §19):** `TELEMETRY_CATALOGUE` declares every plugin event type and the class of each
  field (`metadata`, `personal` or `content`): `plugin.read`, `plugin.plan`, `plugin.commit`, `plugin.refused`,
  `account.signed_in`, `account.signed_out` and `account.needs_sign_in`, each at version 1 and all marked as audit events.
  An event carries the CloudEvents envelope (`id`, `time`, `type`, `source`, `subject`, `traceparent`, `data`); `subject`
  holds pseudonymous `person_…`, `agent_…`, `session_…` and trace ids, never a raw id. `TELEMETRY_EVENT_SCHEMA` and
  `validateEvent` refuse an unknown type, a missing or unclassed field, a malformed `traceparent`, a subject trace that
  disagrees with it, and any value the secret screen flags. `createEventLog({ path })` appends and fsyncs one JSON line
  per event, screens every event before it writes, and never throws into the caller.
- **`register` emits a call event (#97):** one event per call through doors 1 and 3, before the door answers:
  `plugin.read`, `plugin.plan`, `plugin.commit` or `plugin.refused`, with the method, its class and effect, the resolved
  account, the consumer, `allowed_by` (`grant`, `ask`, `rule` or `none`), the outcome and the duration, and a read's
  `count` and, when the provider reports it, `cost_usd`. A tool's input, its answer, provider text, a credential and a
  grant are never captured. The log is `telemetry.path` on `register`'s fourth argument, or the plugin's data directory;
  a log that cannot be written leaves the call's answer unchanged.
- **`accounts` emits state changes (#98):** `createAccountTelemetry(manifest, { path, version, deployment })` records
  `account.signed_in` when an account becomes ready, `account.signed_out` when a ready account reports `needs_sign_in`,
  and `account.needs_sign_in` when one that was not ready does. The event carries the alias, the new state and a redacted,
  one-line reason as metadata, and the owner only as a pseudonymous subject. A state that has not changed writes nothing,
  and all fields are metadata.
- **`T1.telemetry` (#99):** the conformance kit collects every event the run wrote and refuses an event that does not
  validate against the catalogue, a method the run exercised that left no read, plan, commit or refusal event, a ready
  account that left no sign-in event, and any event carrying a secret or content where the catalogue allows only
  metadata. `docs/conformance.md`, `docs/kit.md`, contract §16 and `docs/plugin-standard.md` list the check, and the
  self-test runs it on all three examples.

### Also in this release

- **The audit report (#94, #95):** `audit` exports `auditReport`, `AUDIT_SCHEMA` and `renderAuditReport`, which answer an
  auditor's first question for one person: what may each installed plugin read and do, and who granted it. The report
  carries declarations and grant bindings, never provider content, a credential or a token.
- **`SUPPORTED.md` (#102, #111):** all 27 plugins carry the company MCP server they are built on.
- **`capabilities.methods` descriptions and inputs (#80):** each method may carry its `description` and `input` schema;
  on a register method the input is the live tool's, including `account` and a commit's `{ planId }`. A plugin fills them
  from its tool definitions at build time, so an app can show how to call a method before the provider is connected.
  Conformance (`T1.methods`) checks every register method's declared values against the live tool. An `mcp:<tool>` row
  carries the plugin's own claim from the vendor's tool definition and is not checked; `mcp:*` carries neither field.
  Both fields stay optional.
- **A fenced read cannot override a method's `effect: "deny"` (#76):** the RPC door checks the plugin's own
  access setting for a read as well as a write, so a read method the plugin turned off is refused with
  `PERMISSION_DENIED` even in a session whose fence allows its method, as a brokered read does.
- **`capabilities.errors`:** an optional map of a plugin's own error codes, each `{ surface: "status", meaning }`, for a
  code such as `SKILLS_INVALID` that only `status` shows (#73). `plugin-kit docs` writes them after the contract's codes in
  the generated errors table, and conformance (`status.code`) refuses a recorded `status.nextStep` that starts with a code
  neither the contract nor the manifest holds. A plugin with no extra codes is unchanged.
- **`capabilities.guestTools` (#93):** an optional list of up to 64 method-shaped names for tools a plugin's helper adds
  on another machine, such as the boxd guest's `done`. T0 accepts `<plugin>_<guestTool>` in a skill for a declared name;
  a repeat or a collision with a declared method is refused. The list registers nothing and grants nothing.
- **`FORBIDDEN.secret`:** the scan no longer flags `const token = pageToken`, `const token = ++renderToken`, a typed
  parameter such as `login(password: string)` or `set(key: string, token: MintedToken)`, or the format `header.payload.signature`
  in a code span. It judges where a value sits (a declaration, a signature, a code span) and sets aside only what the
  syntax proves is no literal, so a quoted value, a config or environment line and every known token shape stay findings.
  The 44-row true-positive corpus is the regression test; `secretKinds`, and so event screening, is unchanged (#71).
- **Tools-only plugins over a vendor's MCP server (#74):** `PROBE_SCHEMA` makes `source` optional, as contract §11's probe
  has none, so a plugin with no source reuses it. `methods.mcp-wildcard` warns only about an `mcp:<tool>` row that repeats
  `mcp:*` exactly (class, `effect` and `operations`); a row with its own class or `effect` is kept without a warning. The
  contract and the manifest page say that such a plugin declares no `sources` or `actions` and shows a billed or sending tool
  by its class and `effect: "ask"`.
- **`read.probe`:** a probe is fenced only by the plugin's declared `methods.probe` action and operations, and a caller
  can no longer pass `identityOperations` to widen it (#8). The contract states the tool path `<name>.probe`, the
  `{ source?, account }` input and the owner id at `owner.id`.

## 0.0.0 (2026-11-25)

The first release in `we-the-rebel-alliance`: the contract at wire version 1, greenfield, with no compatibility path to
`source-contract` v0.x.

- **Examples' `since` paging:** the integration and mcp examples carry the read's `since` window in the cursor, so a
  `since` read paged one event at a time returns every matching event exactly once (#70).
- **`FORBIDDEN.main-branch`:** only a `main` link under the plugin's own GitHub owner is a finding, read from
  `package.json` `repository`. A third-party repository's `main` branch is legitimate, and a package with no repository
  has no owner to flag.
- **`plugin-kit release` outside a plugin:** it reads the package before the check and refuses a `package.json` with no
  `capabilities` with one `KIT_NOT_A_PLUGIN` error naming `scripts/release.mjs`; no conformance or check runs.
- **`accounts` conformance:** a recorded cross-account cursor is required only when the plugin declares an events source
  (#77); a snapshot-only or no-source plugin no longer has to invent one. The contract and the missing-fixture hint say
  the same.
- **Pass-through MCP tool names:** vendor case is preserved (`mcp:getJiraIssue`), malformed names are refused, and names
  that differ only in case are refused because OpenCode's permission matcher is case-insensitive on Windows.
- **Plugin names:** 1–31 lowercase letters or digits, so `x` is valid for x-plugin. Account names such as `x-work` stay
  separate from manifest extension keys such as `x-work`; the bus reads `rpc.x.changed`.
- **The contract and the standard:** `docs/contract.md` and `docs/plugin-standard.md`, with the settled decisions in
  `docs/decisions.md` and the plugin list in `SUPPORTED.md`. `docs/index.md` lists every page;
  `docs/consumers.md` is the app's end-to-end guide (discover, read, subscribe, act, the app-UI grant flow, access
  levels and the error table).
- **`manifest`:** the `capabilities` schema at wire version 1, strict validation, lookups, canonical JSON and the
  `sha256:` hash, and `readInstalledManifest` from the installed package on disk.
- **`accounts`:** aliases and profiles, the `integration`, `mcp` and `local` mechanisms, per-alias registration and
  status, `account` resolution (`ACCOUNT_REQUIRED`, `ACCOUNT_UNKNOWN`) and redacted reasons.
- **`access`:** the `all`, `ask-changes` and `read-only` levels compiled to OpenCode permission rules, the per-agent
  transform and `unguardedAgents`, the `<server>_<tool>` rewrite, and the fenced session rules a grant compiles to.
- **`register`:** doors 1–3 from one handler table: agent tool, Code Mode and RPC, with strict input and output
  schemas, account resolution, permission assertions, plan/commit, and the RPC envelope that carries a grant and its
  consumer. A non-read method over RPC without an ask or a grant is refused (LD-5).
- **`act` on a plan:** a preview calls the action's `plans: true` method and answers the `planId` the register minted
  for it; the commit calls the action's `commits` method with exactly `{ planId }` and the host-signed action grant that
  `register` verifies, each phase in its own fence, so an app's write works against every plugin built on `register`.
- **Minted plan ids:** the register mints every `planId` from 128 random bits, keeps the plan handler's full answer for
  the commit's `call.plan`, and never reuses a live id; a handler that answers its own `planId` is `PLAN_INVALID`. A
  plan expires after 15 minutes and commits once: a second commit is `PLAN_USED`, a replayed grant `GRANT_INVALID`, and
  the commit fence denies every method outside the commit until it returns.
- **`events` and `cursor`:** the event and page model, `makeEvent`, `eventHash`, secret and instruction screening, page
  and fact checks, the one error table (`ERROR_CODES`, `SourceError`, `parseSourceError`), and the opaque cursor bound
  to plugin, source, account and scope with `foreign` and `malformed` refusals.
- **`bus`:** the typed `changed`, `status` and `account` nudges, `busEvents` for the one registration, the writer
  `register` builds for `registration.bus` and `call.bus`, and `readBusEvent` to decode a payload and refuse a secret.
- **`grant`:** the Ed25519 compact action grant, `signGrant` for the host and `verifyGrant` for `register`, with every
  binding, the canonical input digest, the confirmation rule, the single-use `GrantStore`, and the published
  `GRANT_CODES` that all map to `GRANT_INVALID`.
- **`outputs`:** the twelve snapshot shapes (`agenda`, `inbox`, `metric`, `list`, `progress`, `note`, `links`,
  `countdown`, `image`, `thread`, `table`, `record`), the extension output rule, and `checkOutput`.
- **`read`, `act`, `params` and `pick`:** fenced reads with cursors, detail reads and `probe`; preview then commit of the
  register-minted `{ planId }` under the host-signed action grant; relative times, windows and `$me`; and field
  selection checked against the output schema.
- **`catalog`:** installed manifests from the OpenCode 2.4.1 npm cache, including its generations, rejected siblings,
  Git keys and hosted Git URLs; a manifest read once, validated and hashed; the broker request keyed on `consumer`; and
  `sourceReader`, which asks a broker first and reads embedded otherwise. A registry target with no version and no own
  cache entry is reported, never bound to another entry for the package.
- **`hints`:** the generic hint file, its strict frontmatter, the forbidden consumer decisions and `hintProblems`.
- **Notices:** the root `NOTICE` carries the verbatim MIT text of `zod` 4.6.7, bundled into every `dist/` entry, and
  the Public Suffix List's MPL-2.0 notice; `npm pack` ships it beside `dist/THIRD-PARTY-NOTICES.md`.
- **`schemas`:** every published JSON Schema by name, generated from the zod source of truth and bundled at the release.
- **The conformance kit (`conformance`):** T0 (namespace and skill budgets, tool references, pin evidence, generated
  docs), T1 (the plugin loads on 2.4.1, its doors and permissions hold, LD-5's RPC refusal, a clean `HOST_UNTESTED` for
  an unsupported host), the declaration and its classes, two-account recordings, events, status, actions, and the #40
  grant cases including the four refusals.
- **`kit`:** `plugin-kit` with `check`, `docs`, `record`, `conformance`, `hosts`, `release`, `supported` and
  `forbidden`; fixture redaction; the release guards; and the shared OpenCode 2.4 host harness.
- **The examples** under `examples/`: `integration` (accounts through the integration mechanism, with a fake provider),
  `mcp` (two aliases, `accounts.real: true`), and `tools` (methods only). Each is an installed package as an app finds
  it on disk, with a manifest, a server entry, a skill, generated docs and a recorded fixture, run through the kit by
  `npm run conformance:self-test`. All three call `assertHost`, build their `status` answer with `statusAnswer` and the
  call's own `unguardedAgents()`, reuse the exported output schemas, and take their bus from `register` in one step.
- **Ergonomics at setup:** `manifest` exports `hostInRange`; `register` exports `assertHost`, so a plugin refuses an
  untested release with `HOST_UNTESTED` in one call; `register` always builds the bus writer from its one RPC
  registration and gives it to every handler call as `call.bus` and to the plugin as `registration.bus`, with no flag,
  no optional writer and no second registration; `accounts` exports `STATUS_SCHEMA` and `statusAnswer`, which builds the
  whole `status` answer from the manifest, the installed and host versions, the account states, the problems and
  `call.unguardedAgents()`, so a status handler keeps no state between `register` and the call; `events` exports
  `PAGE_SCHEMA`, `PROBE_SCHEMA` and `LIST_OPTIONS_SCHEMA`, so a plugin reuses the answer shapes instead of copying them.
- **The pre-tag API freeze:** the writer is the only way to emit: `register` does not return the RPC events emitter, so
  `registration.bus` and `call.bus` are the only writers, and every emit passes the schema and secret checks. A handler
  call carries no access registration: nothing on `call` can change or dispose the rules. `call.unguardedAgents()`
  answers `{ ok: true, agents }` or `{ ok: false, error }` instead of throwing, and `statusAnswer` takes that answer
  and reports a failure as a problem. The examples build every page with `eventsListResult`, `parseEventsListInput`
  and `fitPage`, and every probe with `probeResult`. `events` exports an explicit list, and `cut`, `PAGE` and `PROBE`
  are internal.
- **Plan safety:** the register copies each recorded plan with `structuredClone`, so nothing the handler or the public
  answer holds can change `call.plan` later, and refuses a plan over `PLAN_MAX_BYTES` (64 KB of JSON) or one a copy
  cannot carry with `PLAN_INVALID`.
- **Cancellation:** a cancelled call rejects the permission ask it opened (found by its source id), so a stale request
  does not stay on the person's screen, and still answers the contract's cancellation refusal. Every RPC ask carries
  the call's id as its source, fresh or not, so aborting an RPC read that asked rejects its ask too.
- **`forbidden`:** a conformance fixture's signed grant claims are decoded and screened, so a secret inside a signed
  claim is `FORBIDDEN.secret`; a verified grant case with an address outside `example.test` and `example.com` is
  `FORBIDDEN.grant-email`.
- **Conformance:** T1 proves on the real 2.4.1 host that a grant for one account alias allows that alias's MCP tool and
  that another alias's tool is denied with exactly `PERMISSION_DENIED` (`T1.grant-alias`), using the mcp example's two
  aliases and a real session fence. Each assert is bounded to 1.5 s, so a compiled rule that asks becomes a `TIMEOUT`
  finding instead of hanging the kit, and `HostRun.assert` answers a contract code rather than throwing;
  `grantAliasFindings` is exported and a stub-host test proves a leaky allow, an unanswered ask, a deny on the granted
  alias's own tool and another deny code all fail.
- **The docs check:** `test/docs.test.ts` compares every module page's `## Exports` table with the module's real export
  declarations, both directions, and fails if a name is missing or does not exist.
