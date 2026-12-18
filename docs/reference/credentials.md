# Credentials

`credentials`: host-neutral service resource tokens and connector tokens (`decision 0055` §3; contract row 23). `connectorToken` serves two classes of kind: OAuth and registration. The registration class is provisional.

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

## Migration from v0.7.0

`v0.8.0` removes the deprecated legacy identity symbol alias from `resourceToken` and `createResourceTokenAccessor`:
`LEGACY_IDENTITY_ACCESSOR_SYMBOL`, the `allowLegacyAlias` option, the `"legacy-alias"` option value and the
`identityAccessor` fallback are gone. A plugin on `v0.8.0` needs no compatibility option. Managed hosts supply the
neutral `OPENCODE_RESOURCE_TOKEN_URL` broker or the `Symbol.for("opencode.plugin.resourceToken")` bridge, and
standalone OpenCode resolves through `ctx.integration.connection`. Downstream plugins such as `model-plugin` and
`nova-plugin` therefore remove any `allowLegacyAlias` or `identityAccessor` setting, pin `plugin-contract` to `v0.8.0`,
and validate their conformance fixtures against the `v0.8.0` manifest and output schemas. A stale option is ignored
rather than read as an alias, so a migration fixture should prove the neutral backend answers without it.

## Connector classes

| Class | Kinds | What the broker returns |
|---|---|---|
| OAuth | Kinds such as `slack` and `gws`. | A short-lived access token. The client secret and refresh token never leave the broker. One grant per person or organisation. |
| Registration | One kind, `telegram`. | A deployment-wide value that a protocol needs inside the plugin process. No person authorises it. |

### The registration class

The registration class carries a deployment-wide value that a protocol needs inside the plugin process. Its one kind is `telegram`: the Telegram registration is the pair of values Telegram issues at my.telegram.org, and a deployment supplies it once. A plugin for a person's own Telegram account needs it in its own process to open a session, so a short-lived access token cannot stand in for it. With it, a person signs in with only a phone number and a login code.

### Reading it

Only a managed host with a connector broker can answer the class. A plugin reads it through `connectorToken` with the same helper as an OAuth kind:

```ts
async function handler(call) {
  const result = await call.connectorToken?.("telegram", {
    account: call.account,
    sessionID: call.sessionID,
  })
  if (result === undefined || !result.ok) {
    // Report the fixed problem in status by code only. Do not ask the person and do not use a stored value.
    return
  }
  if (result.value.source !== "host") return // A stored credential, not a registration.
  // The encoding of the pair in accessToken is provisional.
  const registration = registrationOf(result.value.accessToken)
}
```

The helper returns a `ConnectorTokenResult`. On success, `result.value.accessToken` is a non-empty string that carries the value, and the result has no typed field for the pair. The helper returns these failure codes: `NEEDS_SIGN_IN`, `PERMISSION_DENIED`, `INPUT_INVALID`, `UNAVAILABLE`. A value counts as a registration only when `result.value.source` is `"host"`. Any other source is a stored credential and is not used. On a failure, a plugin reports the fixed problem in `status` by code only. It does not ask the person for the value and does not use a stored one. A managed host's refusal never falls back to a stored credential, as the page already says for every kind.

### How it differs from an OAuth kind

- It is a secret that enters the plugin process. An OAuth kind keeps the secret in the broker.
- It is not tied to one person's grant. Whether an organisation can have its own is not settled; see Provisional.
- It is not a short-lived token. Whether it carries an expiry, and what asking again does, is not settled; see Provisional.
- It is not a bearer token and is never sent as an `Authorization` header.
- It carries no scopes of a person.
- The known cost: on the host, anything that can read the plugin process can read it. The Telegram session, which is more sensitive, already lives there.

### Standalone OpenCode

With no managed host there is no broker and no registration class. The helper does not know this: it then answers from OpenCode's credential store, with `source: "opencode"`, or fails with `NEEDS_SIGN_IN`. A plugin accepts the value only when `source` is `"host"`. A plugin then gets the Telegram registration as its own documentation says, for example from the deployment's environment or from the person, and holds a person's own registration in OpenCode's credential store.

### Provisional

The broker side is provisional until the identity service settles it in [identity issue 136](https://github.com/we-the-rebel-alliance/identity/issues/136) and [principles issue 238, which proposes the decision record](https://github.com/we-the-rebel-alliance/principles/issues/238). These points are provisional:

- How the pair is carried in the answer is not settled. Until it is settled, the helper passes on only a non-empty string that the broker returns as the token. Any other shape fails. The encoding of the two values is not defined, and a typed field may replace it. A plugin that reads the class today keeps the parsing in one place.
- Whether `tokenType`, `expiresAt`, `expiresIn`, `scope` and `forceRefresh` mean anything for this class is not settled. A registration is not a bearer token whatever `tokenType` reads, and a plugin must not send it as an `Authorization` header anywhere.
- How the organisation is chosen when a plugin asks before any session exists, and which scope an unattended request needs, are not settled.
- Rotation is not settled. What is known: changing the registration ends the Telegram sessions made with it, so every person signs in again.

The rule for when a plugin may use the class is in the [plugin standard](plugin-standard.md#101-the-registration-connector-class).

## Exports

| Export | Does |
|---|---|
| `DEFAULT_RESOURCE_TOKEN_SYMBOL`, `RESOURCE_TOKEN_URL_ENV`, `RESOURCE_TOKEN_AUTH_ENV`, `DEFAULT_CONNECTOR_TOKEN_SYMBOL`, `CONNECTOR_TOKEN_URL_ENV`, `CONNECTOR_TOKEN_AUTH_ENV` | host-neutral bridge symbols and broker environment variable names |
| `resourceToken`, `createResourceTokenAccessor`, `connectorToken`, `createConnectorTokenAccessor`, `resolveCredential` | resolve a short-lived resource or connector bearer token, build a setup-bound accessor, or resolve a hosted workspace key |
| `ResourceToken`, `ResourceTokenAccessor`, `ResourceTokenCallOptions`, `ResourceTokenCode`, `ResourceTokenIntegrationContext`, `ResourceTokenOptions`, `ResourceTokenResolution`, `ResourceTokenResult`, `ResourceTokenSource`, `HostResourceTokenBridge`, `ConnectorToken`, `ConnectorTokenAccessor`, `ConnectorTokenCallOptions`, `ConnectorTokenCode`, `ConnectorTokenOptions`, `ConnectorTokenResult`, `ConnectorTokenSource`, `HostConnectorTokenBridge`, `HostPrincipal`, `PrincipalActor`, `PrincipalActorKind`, `CredentialSource`, `AccountCredentialValue` | token results, host-asserted principal, hosted credential shapes, error codes, backend types and OpenCode integration context |
