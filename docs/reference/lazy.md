# Lazy entry

Zero-dependency lazy entry helpers keep disconnected plugins out of startup JS parsing, eager `execution.sqlite`
opens, HTTP MCP probes, skills, Code Mode namespaces, and agent permission rules while staying ordinary OpenCode
plugins.

```ts
import {
  buildLazyStubSource,
  createLazyEntry,
} from "@we-the-rebel-alliance/plugin-contract/lazy"
```

## How it works

- `status` RPC is answered straight from the small stub without importing `./plugin.js`.
- `via: "mcp"` servers register with `disabled: true` (zero HTTP probes; `/api/integration` OAuth Connect works).
- `via: "integration"` entries register static OAuth methods whose `authorize()` wakes `./plugin.js`.
- Static `options.accounts` and dynamic `accounts.dynamic.v1` storage records both reload across restarts.
- First connected account, matching credential/integration/MCP event, or `authorize()` wakes `./plugin.js` once.

## Exports

| Export | Does |
|---|---|
| `createLazyEntry`, `buildLazyStubSource` | build a lightweight lazy plugin entry or emit a zero-import ESM stub source for `dist/index.js` |
| `LazyAccountVia`, `LazyEntryContext`, `LazyIntegrationMethod`, `LazyPluginModule`, `LazyPluginSpec` | types describing the static lazy entry metadata and host context |
