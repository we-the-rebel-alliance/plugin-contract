# Passive sync observations

An authenticated host may advertise `sync-observation.v1` with an opaque `scope` for each authorised
configuration on this Computer. Discovery uses existing host metadata. Never start the engine to discover
capabilities. Missing support means `unsupported`. Never fall back to a session, an agent tool or a probe.

## Authority

The host binds a scope to one signed-in issuer and subject, plugin account, Computer, location and configuration.
Only the host can establish that binding. It must verify who owns the sync state, including on re-enrolment.
An alias, project option, filesystem path, global role or caller claim cannot establish ownership.
Only enable this for an isolated state directory and trusted producer. A shared writable snapshot cannot prove identity.
Generate independent random 128-bit identifiers for the public scope and private binding, as 32 lowercase hex digits.
Rotate both on revocation and every change to account, Computer, location, configuration or state identity.
Retire the old producer and its file. Never reuse a former owner's index.

The request is exactly `{version: 1, scope}`. Keep the per-request `SyncObservationHost` inside the trusted
transport. `authorise` resolves the current private binding and a non-negative safe integer generation from
the authenticated connection. Return `undefined` on denial. Advance the generation on disconnect, configuration
change or revocation, including when the same account reconnects. Never accept these values from caller JSON.
Both checks are synchronous local checks. An authority that needs a provider call cannot offer this capability.

## Snapshot

The existing sync producer publishes `{binding, status}` as canonical UTF-8 JSON with no trailing newline.
Use atomic replacement in a private, pre-provisioned directory outside the synced folder. The host opens
only the registered regular file, refuses symbolic links and special files, and reads at most 1,025 bytes
to detect overflow. Cancel pending I/O and close handles on abort or the one-second deadline.
The reader never runs plugin setup or a child
process, touches activity timers, requests credentials, calls a provider, asks permission, creates plans,
repairs state or writes files. Reads and discovery must work while the engine is stopped.

Times are Unix milliseconds. `observedAt` is the producer's evidence of activity, at most the last daemon
heartbeat for `running`, `degraded` or `sign_in_required`. Producers need a worker heartbeat every 15 seconds or sooner.
Reading a file cannot refresh this time. `lastPassAt` is the last
recorded pass or null. It gives no assurance that every upload succeeded. Both `approvals` and `storageFull`
can be present together. `waiting` counts files and `approvals` counts decisions. Counts fit unsigned 32 bits.
`running` describes worker activity alone. A reported error or offline pass means `degraded`.
`sign_in_required` takes precedence over both and preserves holds while an authorised worker waits for renewal.
Revocation immediately invalidates the binding. `inactive`, `uninitialised` and `unknown` carry no counts.
A host that independently verifies a stopped engine may report `inactive` from that check. Otherwise
quiet samples also expire. A future timestamp fails closed. Age up to and including 45,000 milliseconds is fresh.
For greater ages discard the entire sample and return `stale`.
Missing, invalid or unauthorised state yields `unavailable` without diagnostics. Only the response goes on the wire.

## Consumers

Allow one cancellable read per visible scope. Back off on failed or unavailable reads and stop on unsupported
hosts. Drop cached state and cancel on hide, sign-out, revocation or disconnect. Match replies to the exact
account epoch, Computer, location, connection generation, scope and request before display. Expire samples
even if the next request stalls. Add monotonic elapsed milliseconds since request start to the host's `ageMs`.
Expire when this upper bound exceeds 45,000 milliseconds. Never compare wall clocks across machines.
Never infer success from a missing observation.

## HTTP binding

Only hosts advertising `sync-observation.v1` serve these routes. Use authenticated `GET /v1/host/sync-observations`
for `{version: 1, scopes: [{plugin, scope}]}` at the current authorised location. Each plugin has at most one
personal scope there. Refuse ambiguous or duplicate entries. Limit discovery to 64 scopes and 16 KiB.
Use `POST /v1/host/sync-observations` with the request above for one read. Set `Cache-Control: no-store`
on every reply. Cap requests and status responses at 1,024 bytes each. Reject duplicate JSON keys.
Return 401 for a missing identity and 403 for denied host access. Answer 200 with `unavailable` for unknown
or refused scopes to avoid disclosing other accounts. A missing route indicates unsupported capability.

## Exports

| Export | Purpose |
|---|---|
| `SYNC_OBSERVATION_LIMIT`, `SYNC_OBSERVATION_TTL_MS` | Snapshot byte limit and maximum age. |
| `SYNC_OBSERVATION_DISCOVERY_SCHEMA`, `SYNC_OBSERVATION_REQUEST_SCHEMA`, `SYNC_OBSERVATION_SNAPSHOT_SCHEMA`, `SYNC_OBSERVATION_SCHEMA` | Closed discovery, request, private snapshot and public response validators. |
| `SyncObservation`, `SyncSnapshot` | Public response and private producer record. |
| `SyncObservationHost` | Host-owned authority and bounded local reader. |
| `observeSync` | Validate input, check authority, read once, validate freshness and recheck authority. |
