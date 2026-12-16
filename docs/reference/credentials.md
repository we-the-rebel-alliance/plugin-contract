# Credentials

`credentials`: host-neutral service resource tokens and short-lived connector tokens (`decision 0055` §3; contract row 23).

A plugin declares the service audiences it needs in `capabilities.audiences` (for example `["artifacts"]` or `["models"]`) and requests short-lived single-audience `resource+jwt` tokens through `resourceToken(audience)` or `call.resourceToken(audience)` inside a `register` handler, without naming any host runtime. For third-party OAuth connectors (such as `"slack"` or `"gws"`), `connectorToken(kind, options)` or `call.connectorToken(kind, options)` resolves short-lived access tokens from the host connector broker while keeping `client_secret` and `refresh_token` material outside the engine VM.

```ts
import { connectorToken, resourceToken } from "@we-the-rebel-alliance/plugin-contract/credentials"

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

const connector = await connectorToken("slack", {
  account: call.account,
  scope: "channels:read",
  sessionID: call.sessionID,
  integration: ctx.integration,
})
```

## Two backends

1. **Managed host:** When `OPENCODE_RESOURCE_TOKEN_URL` / `resourceTokenEndpoint` or a `globalThis` bridge (`Symbol.for("opencode.plugin.resourceToken")`) is present, the host supplies short-lived single-audience tokens while keeping long-lived host keys outside the engine process. When `OPENCODE_RESOURCE_TOKEN_URL` is set in the environment without `OPENCODE_RESOURCE_TOKEN_AUTH` and a sealed `globalThis` bridge (`Symbol.for("opencode.plugin.resourceToken")`) exists, `resourceToken` prefers the neutral bridge rather than sending an unauthenticated HTTP request. Likewise, `OPENCODE_CONNECTOR_TOKEN_URL` or `Symbol.for("opencode.plugin.connectorToken")` supplies short-lived third-party connector access tokens (`connectorToken`). Managed-host accessors are exclusive: a host refusal never falls back to the standalone `/connect` credential.
2. **Standalone OpenCode:** When no managed host backend is active, `resourceToken` and `connectorToken` resolve from OpenCode's own `ctx.integration.connection` store (or `oidcToken` / configured `token` / `tokenFile` for `resourceToken`).

`metal.identity` (`LEGACY_IDENTITY_ACCESSOR_SYMBOL`) stays solely as a temporary deprecated alias during the Protocol 8 migration window, returning `source: "legacy-alias"` and `deprecated: true`.

## Exports

| Export | Does |
|---|---|
| `DEFAULT_RESOURCE_TOKEN_SYMBOL`, `LEGACY_IDENTITY_ACCESSOR_SYMBOL`, `RESOURCE_TOKEN_URL_ENV`, `RESOURCE_TOKEN_AUTH_ENV`, `DEFAULT_CONNECTOR_TOKEN_SYMBOL`, `CONNECTOR_TOKEN_URL_ENV`, `CONNECTOR_TOKEN_AUTH_ENV` | host-neutral bridge symbols, temporary deprecated alias, and broker environment variable names |
| `resourceToken`, `createResourceTokenAccessor`, `connectorToken`, `createConnectorTokenAccessor`, `resolveCredential` | resolve a short-lived resource or connector bearer token, build a setup-bound accessor, or resolve a hosted workspace key |
| `ResourceToken`, `ResourceTokenAccessor`, `ResourceTokenCallOptions`, `ResourceTokenCode`, `ResourceTokenIntegrationContext`, `ResourceTokenOptions`, `ResourceTokenResolution`, `ResourceTokenResult`, `ResourceTokenSource`, `HostResourceTokenBridge`, `ConnectorToken`, `ConnectorTokenAccessor`, `ConnectorTokenCallOptions`, `ConnectorTokenCode`, `ConnectorTokenOptions`, `ConnectorTokenResult`, `ConnectorTokenSource`, `HostConnectorTokenBridge`, `HostPrincipal`, `PrincipalActor`, `PrincipalActorKind`, `CredentialSource`, `AccountCredentialValue` | token results, host-asserted principal, hosted credential shapes, error codes, backend types and OpenCode integration context |
