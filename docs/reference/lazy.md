# Lazy entry

Zero-dependency lazy entry helpers keep disconnected plugins out of startup JS parsing, eager `execution.sqlite`
opens, HTTP MCP probes, skills, Code Mode namespaces, and agent permission rules while staying ordinary OpenCode
plugins. `dist/lazy.js` has zero package or contract-module imports (only esbuild's shared 2 KB helper chunk), and
the ESM stub emitted by `buildLazyStubSource` has zero imports of any kind.

```ts
import {
  buildLazyStubSource,
  createLazyEntry,
} from "@we-the-rebel-alliance/plugin-contract/lazy"
```

## How it works

- `status` RPC is answered straight from the small stub without importing `./plugin.js`.
- Non-local plugins (unless `accountsRpc: false`) expose `accounts_add` and `accounts_remove` with envelope validation
  at the stub boundary; valid calls wake `./plugin.js` once and forward `(input, rpcContext)` to the real handler so
  the same call answers. Unsupported plugins return a structured RPC `failed` error with `code: "UNSUPPORTED"` (or
  throw if no error helper is provided).
- `via: "mcp"` servers register with `disabled: true` (zero HTTP probes; `/api/integration` OAuth Connect works) and
  require explicit `mcpOAuth` (`"none"`, `"redirect"`, or `"client"`) so the sleeping stub forwards the exact same
  `options.oauth` fields as the awake plugin (`{}`, `{ redirect_uri }`, or `{ redirect_uri, client_id }`). Omitting
  `mcpOAuth` for `via: "mcp"` throws immediately in both `createLazyEntry` and `buildLazyStubSource`.
  Plugins whose awake `oauth` block sets additional OpenCode fields (`scope`, `auth_server_metadata_url`,
  `callback_port`, static `client_id` / `redirect_uri`, or `false`) pass the whole block via `mcpOAuthConfig`
  (secrets like `client_secret` and any unknown field on `LazyPluginSpec` or `mcpOAuthConfig` throw immediately,
  naming the field).
- Every sleeping plugin should call `assertLazySignInParity({ asleepEntry, awakeEntry, options })` in its tests so any
  field difference between the sleeping stub and the awake registration fails with the exact field path. When
  `dist/plugin.js` sits beside a lazy `dist/index.js`, `plugin-kit check` automatically runs T1 against `dist/plugin.js`
  (or pass `--entry <path>`) and checks `dist/index.js` for zero static imports, sleeping `status: "needs_sign_in"`,
  and sign-in parity.
- `via: "integration"` entries register OpenCode 2.6.7 `{ integrationID, method, authorize }` methods (with optional
  `form`). When `authorize(answer)` runs, the stub wakes `./plugin.js`, captures the real plugin's `authorize`
  callback, and forwards `answer` so the first sign-in click returns the real `{ url, instructions, mode, callback }`.
- Event watching uses OpenCode 2.6.7's `ctx.event.subscribe({ types, signal })` `AsyncIterable` stream for
  `credential.updated`, `credential.switched`, `integration.updated`, and `mcp.status.changed`, aborting cleanly on
  wake or dispose.
- Static `options.accounts` and dynamic `accounts.dynamic.v1` storage records both reload across restarts.
- First connected account, matching event, `authorize()`, or `accounts_add` / `accounts_remove` wakes `./plugin.js`
  once:
  - While `real.setup()` runs, live MCP enables (`mcp.transform` / `mcp.reload`) are deferred behind `disabled: true`
    until `real.setup()` returns cleanly, so agent rules and the MCP guard are installed before any MCP tool runs.
    Once `real.setup()` finishes, `ctx.mcp.reload()` re-runs the plugin's own transforms live with no stale snapshot
    transform left behind.
  - If `real.setup()` fails halfway during a post-setup wake, partial registrations are rolled back in reverse order,
    the sleeping stubs are restored before `wakePromise` clears, and the next attempt starts cleanly from the sleeping
    state. If an already-connected initial `setup()` fails, partial registrations are rolled back and no stubs are left
    registered because `setup()` rejects without returning a disposer.
- `LazyEntryContext` is verified at compile time against `@opencode/plugin` 2.6.7's `Plugin.Context` without leaking
  `@opencode/plugin` imports into published declarations.

## Exports

| Export | Does |
|---|---|
| `createLazyEntry`, `buildLazyStubSource` | build a lightweight lazy plugin entry or emit a zero-import ESM stub source for `dist/index.js` |
| `assertLazySignInParity`, `diffLazySignIn` | fail with exact field paths whenever a sleeping entry's MCP or integration sign-in differs from the awake plugin |
| `LazyAccountVia`, `LazyEntryContext`, `LazyIntegrationMethod`, `LazyMcpOAuthConfig`, `LazyMcpOAuthEnv`, `LazyMcpOAuthMode`, `LazyMcpTimeoutConfig`, `LazyPluginModule`, `LazyPluginSpec`, `LazySignInParityInput`, `LazySignInSnapshot` | types describing the static lazy entry metadata, whole `oauth` block, env var fallback names, MCP timeout config, parity check, and host context |
