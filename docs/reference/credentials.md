# Credentials

`credentials`: host-neutral service resource tokens (`decision 0055` §3; contract row 23).

A plugin declares the service audiences it needs in `capabilities.audiences` (for example `["artifacts"]` or `["models"]`) and requests short-lived single-audience `resource+jwt` tokens through `resourceToken(audience)` or `call.resourceToken(audience)` inside a `register` handler, without naming any host runtime.

```ts
import { resourceToken } from "@we-the-rebel-alliance/plugin-contract/credentials"

const result = await resourceToken("artifacts", {
  manifest,
  options: ctx.options,
  integration: ctx.integration,
  sessionID: call.sessionID,
  account: call.account,
  traceparent: call.traceparent,
  tracestate: call.tracestate,
})
if (result.ok) {
  const token = result.value.accessToken
}
```

## Two backends

1. **Managed host:** When `OPENCODE_RESOURCE_TOKEN_URL` / `resourceTokenEndpoint` or a `globalThis` bridge (`Symbol.for("opencode.plugin.resourceToken")`) is present, the host supplies short-lived single-audience tokens while keeping long-lived host keys outside the engine process. Managed-host accessors are exclusive: a host refusal never falls back to the standalone `/connect` credential.
2. **Standalone OpenCode:** When no managed host backend is active, `resourceToken` resolves from OpenCode's own `ctx.integration.connection` store, an optional `oidcToken` callback, or configured `token` / `tokenFile` options.

`metal.identity` (`LEGACY_IDENTITY_ACCESSOR_SYMBOL`) stays solely as a temporary deprecated alias during the Protocol 8 migration window, returning `source: "legacy-alias"` and `deprecated: true`.

## Exports

| Export | Does |
|---|---|
| `DEFAULT_RESOURCE_TOKEN_SYMBOL`, `LEGACY_IDENTITY_ACCESSOR_SYMBOL`, `RESOURCE_TOKEN_URL_ENV`, `RESOURCE_TOKEN_AUTH_ENV` | host-neutral bridge symbol, temporary deprecated alias, and broker environment variable names |
| `resourceToken`, `createResourceTokenAccessor`, `resolveCredential` | resolve one short-lived single-audience bearer token, build a setup-bound accessor, or resolve a hosted workspace key |
| `ResourceToken`, `ResourceTokenAccessor`, `ResourceTokenCallOptions`, `ResourceTokenCode`, `ResourceTokenIntegrationContext`, `ResourceTokenOptions`, `ResourceTokenResolution`, `ResourceTokenResult`, `ResourceTokenSource`, `HostResourceTokenBridge`, `HostPrincipal`, `PrincipalActor`, `PrincipalActorKind`, `CredentialSource`, `AccountCredentialValue` | token result, host-asserted principal, hosted credential shapes, error codes, backend types and OpenCode integration context |
