# Credentials

`credentials`: host-neutral service resource tokens and connector tokens (`decision 0055` §3; contract row 23). `connectorToken` serves two classes of kind: OAuth and registration. The registration class is provisional.

A plugin declares the service audiences it needs in `capabilities.audiences` (for example `["artifacts"]` or `["models"]`) and requests short-lived single-audience `resource+jwt` tokens through `resourceToken(audience)` or `call.resourceToken(audience)` inside a `register` handler, without naming any host runtime. A project-scoped request uses the same call with `{ project: "prj_…" }` (#216). For third-party OAuth connectors (such as `"slack"` or `"gws"`), `connectorToken(kind, options)` or `call.connectorToken(kind, options)` resolves short-lived access tokens from the host connector broker while keeping `client_secret` and `refresh_token` material outside the engine VM.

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
2. **Standalone OpenCode:** When no managed host backend is active, `resourceToken` and `connectorToken` resolve from OpenCode's own `ctx.integration.connection` store (or `oidcToken` / configured `token` / `tokenFile` for `resourceToken`). A project-scoped request is never served from this standalone path: it refuses with `PERMISSION_DENIED` rather than return a wider credential.

## Project-scoped resource tokens

`resourceToken(audience, { project })` and `call.resourceToken(audience, { project })` request a token scoped to a project `prj_…` (ADR 0007 item 5, #216). The host validates that the host-verified session or agent context is bound to that project and that the actor holds a project role; Identity then mints `project` and `project_role` (`owner`, `manage`, `edit` or `view`) claims.

- The audience allowlist is checked first: an undeclared audience is `PERMISSION_DENIED` before any project or host call.
- A malformed project id is `INPUT_INVALID`.
- On the HTTP broker, the JSON request body is `{ audience, account, sessionID?, project?, force_refresh? }` (no other fields; `force_refresh: true` is sent only when `forceRefresh` is `true`), also carrying `x-opencode-project: <project>` when project is supplied; the host endpoint must accept the strict body. If a broker answers HTTP `400` to a request carrying `force_refresh: true`, the helper sends one more request without `force_refresh` and returns that second answer. JSON and SSE (`text/event-stream`) answers parse to the same result. The sealed bridge receives `{ sessionID, account, project?, forceRefresh?, traceparent?, tracestate? }` with `forceRefresh: true` forwarded only when `forceRefresh` is `true`.
- A successful project response must confirm the exact requested `project`; `projectRole` is carried when the host supplies it. A missing or mismatched confirmation is `PERMISSION_DENIED`, and a refused request never falls back to a wider or standalone token.
- Host refusals map crisply: `401` is `NEEDS_SIGN_IN`, `403` and `404` are `PERMISSION_DENIED`, `400` and `422` are `INPUT_INVALID`, and `5xx` is `UNAVAILABLE`. A structured bridge refusal `{ ok: false, code, what, next }` keeps its coded outcome.
- There is no client-side token cache: every call reaches the host, whose cache key must include project, audience, session and account alias so project tokens never share entries.
- Omitting `project` keeps the pre-wave behaviour and wire shape unchanged.

## Host-asserted principal

The host supplies `RegisterContext.principal`; a plugin cannot fabricate or override `actor`, agent principal (`agent`), asker `onBehalfOf`, `owner`, `project`/`projectRole`, grant bindings, claims version, trace ids, `org`, `plan`, `app` or `host`. Supplying any such key in register wiring or telemetry wiring is refused with `OPTIONS_INVALID` (#215, #216, #218).

| Field | Meaning |
|---|---|
| `actor` | The acting principal `{ kind, id }`: a person `acc_…`, an agent principal `agt_…`, a service or an operator. |
| `agent` | Optional explicit agent principal (`agt_…`); equals `actor.id` when `actor.kind` is `agent`. |
| `onBehalfOf` | The asker person `acc_…` on person-initiated agent calls; absent or `null` on person calls and on agent-initiated/unattended calls. |
| `owner` | `{ kind: "account" | "org", id }` owner context of the acting agent or host, distinct from the asker. |
| `project`, `projectRole` | Supplied together for a project-scoped call (`prj_…`, `owner|manage|edit|view`). |
| `grantId`, `grantRev` or `grants` | Standing Capability Grant bindings (`grant_id` and `grant_rev`); singular and list forms are mutually exclusive. |
| `claimsVersion` | Optional token claim-contract version (`cv`, 2 for the project/agent wave). |
| `session`, `turn`, `ask` | Optional trace attribution ids when the host knows them. |
| `org`, `plan`, `app`, `host` | Deployment, plan and host context as before. |

Derivation rules:

- Audit `actor` is the host `actor`; `on_behalf_of` is the asker on person-initiated agent calls and `null` otherwise; `agent_id`, `project_id`, `project_role`, `session_id`, `turn_id`, `ask_id`, `grants` and `claims_version` come strictly from the principal.
- `cost.line@2` `payer` is the asker `on_behalfOf` when present, else a person actor, else the `owner` id; `agent` uses the agent principal when present (falling back to the OpenCode agent name for legacy person-only host contexts). A handler cannot override payer, agent or session in a cost line.
- `plugin.*@1` events carry `agent_id` and `project_role` as metadata and `project_id` with personal `ref` pseudonym classification when present (the `_id` suffix is denied for metadata); subjects carry plain `agent`, `session`, `acct`, `org`, `host` and `turn`. No raw content or PII enters metadata.
- `accounts.attribution.kind: "on_behalf_of"` is satisfied for person-initiated agent-for-person calls (asker `onBehalfOf`) and direct person calls (`actor.kind: "person"`); an agent-initiated/unattended call carries no asker and fails closed with `NEEDS_SIGN_IN`.
- Malformed or mismatched principals (for example a person actor carrying `onBehalfOf`, a mismatched `agent.id`, `project` without `projectRole`, an invalid role, or combined singular and list grants) are refused with `OPTIONS_INVALID`.
- Legacy person-only principals (just `actor` plus optional `onBehalfOf`, `org`, `plan`, `app`, `host`) keep working.

## Migration from 0.9.0

- Plugin authors: keep `resourceToken(audience)` unchanged; add `{ project }` only where project context is needed, and handle `PERMISSION_DENIED` as a final refusal without retrying with a wider request.
- Host authors: accept the strict `{ audience, account, sessionID?, project? }` body on the resource-token endpoint and return confirmed `project`/`project_role` fields; provide `host.principal` with `agent`, `onBehalfOf`, `owner`, `project`, `projectRole` and grant bindings; refuse with `HOST_UNTESTED` when a required service capability is missing.
- The manifest wire version is `2`; new manifest fields (`service`) and credential request/response fields are additive. Claim additions are gated by claim version `cv: 2` and resource token `typ`.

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
| `DEFAULT_RESOURCE_TOKEN_SYMBOL`, `RESOURCE_TOKEN_URL_ENV`, `RESOURCE_TOKEN_AUTH_ENV`, `DEFAULT_CONNECTOR_TOKEN_SYMBOL`, `CONNECTOR_TOKEN_URL_ENV`, `CONNECTOR_TOKEN_AUTH_ENV`, `DEFAULT_SERVICE_READ_SYMBOL`, `SERVICE_READ_URL_ENV`, `SERVICE_READ_AUTH_ENV` | host-neutral bridge symbols and broker/read-proxy environment variable names |
| `resourceToken`, `createResourceTokenAccessor`, `connectorToken`, `createConnectorTokenAccessor`, `hasServiceRead`, `serviceRead`, `createServiceReadAccessor`, `resolveCredential` | resolve a short-lived resource or connector bearer token, call an optional host-side read proxy for unnarrowable connectors, build setup-bound accessors, or resolve a hosted workspace key |
| `ResourceToken`, `ResourceTokenAccessor`, `ResourceTokenCallOptions`, `ResourceTokenCode`, `ResourceTokenIntegrationContext`, `ResourceTokenOptions`, `ResourceTokenResolution`, `ResourceTokenResult`, `ResourceTokenSource`, `HostResourceTokenBridge`, `PROJECT_ROLES`, `ProjectRole`, `ConnectorToken`, `ConnectorTokenAccessor`, `ConnectorTokenCallOptions`, `ConnectorTokenCode`, `ConnectorTokenOptions`, `ConnectorTokenResult`, `ConnectorTokenSource`, `HostConnectorTokenBridge`, `ServiceReadCode`, `ServiceReadValue`, `ServiceReadRefusal`, `ServiceReadResult`, `ServiceReadRequest`, `HostServiceReadBridge`, `ServiceReadCallOptions`, `ServiceReadOptions`, `ServiceReadAccessor`, `HostPrincipal`, `PrincipalActor`, `PrincipalActorKind`, `PrincipalOwner`, `PrincipalGrant`, `CredentialSource`, `AccountCredentialValue` | token and read-proxy results, project roles, host-asserted principal, hosted credential shapes, error codes, backend types and OpenCode integration context |
