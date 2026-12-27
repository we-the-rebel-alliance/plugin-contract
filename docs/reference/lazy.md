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
- `via: "mcp"` servers register with `disabled: true` (zero HTTP probes; `/api/integration` OAuth Connect works).
- `via: "integration"` entries register static OAuth methods whose `authorize()` wakes `./plugin.js`.
- Static `options.accounts` and dynamic `accounts.dynamic.v1` storage records both reload across restarts.
- First connected account, matching credential/integration/MCP event, `authorize()`, or `accounts_add` /
  `accounts_remove` wakes `./plugin.js` once:
  - While `real.setup()` runs, live MCP enables (`mcp.transform` / `mcp.reload`) are deferred behind `disabled: true`
    until `real.setup()` returns cleanly, so agent rules and the MCP guard are installed before any MCP tool runs.
    Once `real.setup()` finishes, `ctx.mcp.reload()` re-runs the plugin's own transforms live with no stale snapshot
    transform left behind.
  - If `real.setup()` fails halfway during a post-setup wake, partial registrations are rolled back in reverse order,
    the sleeping stubs are restored before `wakePromise` clears, and the next attempt starts cleanly from the sleeping
    state. If an already-connected initial `setup()` fails, partial registrations are rolled back and no stubs are left
    registered because `setup()` rejects without returning a disposer.

## Exports

| Export | Does |
|---|---|
| `createLazyEntry`, `buildLazyStubSource` | build a lightweight lazy plugin entry or emit a zero-import ESM stub source for `dist/index.js` |
| `LazyAccountVia`, `LazyEntryContext`, `LazyIntegrationMethod`, `LazyPluginModule`, `LazyPluginSpec` | types describing the static lazy entry metadata and host context |
