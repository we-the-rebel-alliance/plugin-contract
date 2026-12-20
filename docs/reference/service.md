# Service declarations and tickets

`service`: host-neutral declarations and short-lived tickets for service plugins embedded in a host (#217, ADR 0004/0007). A service plugin names no host product: it declares its embedding capabilities in `capabilities.service` and requests tickets through a neutral bridge (`Symbol.for("opencode.plugin.services")`) or HTTP broker (`OPENCODE_SERVICE_TICKET_URL`).

## Declaration

A service plugin adds an optional `service` block to its manifest:

```json
"service": {
  "protocol": 1,
  "capabilities": ["ticket", "renewal"],
  "requires": ["service.ticket@1", "service.renewal@1"]
}
```

| Field | Meaning |
|---|---|
| `protocol` | The service-embedding protocol version. Exactly `1` in this contract. |
| `capabilities` | At least one of `ticket`, `renewal`, `wake`, `delivery`, `narrow`, `announcement`, with no repeats. |
| `requires` | Optional host capabilities (`service.ticket@1`, `service.renewal@1`, `service.wake@1`, `service.delivery@1`) with no repeats. A host that lacks a required capability refuses with `HOST_UNTESTED`. |

The declaration is part of the manifest hash, so changing it asks again.

## Tickets

A ticket is keyed to a stable identity, never to an OpenCode session id:

- `agent`: the agent principal (`agt_…`), which persists across sessions;
- `service` and `name`: the target service id and the agent's stable address name on that service;
- optional `project` (`prj_…`) and `scope` within the service boundary.

```ts
import { createServiceTicketAccessor } from "@we-the-rebel-alliance/plugin-contract/service"

const tickets = createServiceTicketAccessor({
  manifest,
  service: "messaging",
  name: "assistant",
  agent: "agt_0123456789abcdef",
  options: ctx.options,
})
const initial = await tickets.ticket()
if (initial.ok) use(initial.value.ticket, initial.value.expiresAt)
const renewed = await tickets.renew()
```

`serviceTicket(request, options)` returns `{ ok: true, value }` with `ticket`, `tokenType: "Bearer"`, `service`, `name`, `agent`, optional `project`, optional `scope` and optional `expiresAt`, or a coded refusal in the contract sentence form. `createServiceTicketAccessor` binds the stable identity and returns `.ticket()` and `.renew()`. Renewal requests a fresh ticket for the same stable identity: the agent principal and service address name do not change and a session id is never part of the key.

A ticket response that names another `service`, `name`, `agent` or `project` is refused (`PERMISSION_DENIED`); a project-scoped request must be confirmed by the host and never falls back to a wider ticket.

## Host bridge and HTTP broker

1. **Neutral bridge:** `globalThis[Symbol.for("opencode.plugin.services")]` implements `serviceTicket(request)`, `ticket(request)` or `renew(request)`. It may expose `protocol` and `capabilities`; a protocol mismatch or missing required capability refuses with `HOST_UNTESTED`.
2. **HTTP broker:** `OPENCODE_SERVICE_TICKET_URL` with optional bearer `OPENCODE_SERVICE_TICKET_AUTH` receives a strict JSON body `{ service, name, agent, project?, scope? }` plus trace headers, and answers JSON or an SSE stream (`text/event-stream`) whose last `data:` frame is the JSON answer.
3. **No host embedding:** a standalone host that offers no bridge or endpoint refuses with `HOST_UNTESTED`. A service plugin may still run its standalone mode.

Every refusal reads `CODE: What happened. Next step: What to do.` with one of `INPUT_INVALID`, `PERMISSION_DENIED`, `NEEDS_SIGN_IN`, `UNAVAILABLE` or `HOST_UNTESTED`.

## Migration

Existing service plugins such as `messaging-plugin` that use host-specific symbols or token names should wrap the old host access in a host-side adapter that registers the neutral `opencode.plugin.services` bridge, then move the plugin to `capabilities.service`, `serviceTicket` and the neutral HTTP broker. The contract module contains no host product names or legacy aliases, so the adapter belongs with the host.

## Conformance

`fixtures/conformance.json` records `service.cases` (request, optional host protocol/capabilities, broker answer, renewal flag and expected outcome). `T1.service-declarations` replays the cases, checks stable identity and renewal, and requires a `HOST_UNTESTED` case when `requires` is non-empty.

## Exports

| Export | Does |
|---|---|
| `SERVICE_PROTOCOL`, `SERVICE_CAPABILITIES`, `SERVICE_HOST_CAPABILITIES` | the declaration protocol version and the closed service and host capability sets |
| `DEFAULT_SERVICE_BRIDGE_SYMBOL`, `SERVICE_TICKET_URL_ENV`, `SERVICE_TICKET_AUTH_ENV` | the host-neutral bridge symbol and broker environment variable names |
| `serviceTicket`, `createServiceTicketAccessor` | request or renew a stable-identity service ticket, or bind defaults in an accessor |
| `ServiceTicket`, `ServiceTicketRequest`, `ServiceTicketResult`, `ServiceTicketCode`, `ServiceTicketOptions`, `ServiceTicketDefaults`, `ServiceTicketAccessor`, `HostServiceBridge` | ticket, request, result, error-code, option, accessor and host-bridge shapes |
| `ServiceInfo`, `ServiceCapability`, `HostServiceCapability` | the manifest declaration types |
