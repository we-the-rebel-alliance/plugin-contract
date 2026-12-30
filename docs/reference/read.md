# `read`

The consumer side of a source read (contract §7 and §9). Every v2 read requires a trusted server-side read policy
attachment on the host and a request policy attachment on the request. An app resolves the manifest of the installed
package, checks that the person's grant covers the read, and calls the plugin's method inside a session fenced by
exactly the grant's rules. The app keeps its own cursor; `read` returns the page and stores nothing. The host also
reads the plugin's `status` answer (contract §11), and its `status.accounts` supply the aliases a fence may name; a
caller cannot invent that list, and status that is unavailable is refused rather than defaulted.

## What a read does

1. The request is snapshotted at entry. A missing or forged policy attachment, or a host without its trusted policy
   attachment, is refused before status, session or provider transport. The source is declared, the person has not
   turned it off, and the grant is this consumer's for the installed manifest hash and account.
2. The read policy resolves the installed source through the trusted host authority. The requested selection is within
   the grant. Params, `since`, `$me` and `pick` are resolved and canonicalised before anything is called.
3. Authority is checked at preflight and before account or session setup. After the account and session setup, current
   authority is checked again immediately before the fenced call, carrying the exact paid `invocationId` to the trusted
   authority resolver and the host call so separate concurrent dispatches are associated with their own invocation.
   The session is always closed.
4. The answer is captured as an isolated immutable JSON copy immediately when the call resolves, then checked: the
   account, `trust: "untrusted"`, the size against the source's `maxBytes`, and an events page's shape or a snapshot's
   output schema. `pick` keeps only the selected paths. For a paid source (`billed`, or `metered` with or without
   declared units), host authority must return authenticated exact `{ invocationId, usd_micros }` measured usage for
   this exact invocation within the bound and current ceiling before delivery; an absent, mismatched, unmeasured or
   over-bound proof fails closed without delivery and does not ask for another automatic paid read. Settlement and
   consistency checks run even when the answer is invalid or the call throws, with no retry guidance or
   `retryAfterSec`. Any self-reported answer `cost` is cross-checked against that host total; it is never the proof.
   Authority is checked once more from fresh time before delivery; a late refusal delivers nothing. Free sources keep
   their ordinary behaviour and need no cost authority or measured usage. `readDetail` verifies `ReadHost.policy` through
   the same preflight, dispatch and delivery checkpoints, fencing the session with `detailRules` and forwarding only the
   fields `detail.from` declares on the event. Paid probes have no authenticated metering route and refuse before any
   status or provider call. See [read-policy](read-policy.md) for the exact bound, ceiling and usage shapes.

A snapshot's output schema is the registry's, by the name the source's `output` gives, or the source's own when that
name is an `x-<plugin>/<name>`: then the manifest states a JSON Schema 2020-12 inline as `outputSchema`, and `read`
checks `data` against it through the same path. A `pick` is checked against the same schema before anything is called.
An `x-` source that states no schema is read unchecked, as it was before the field existed; stating a schema is what
makes `read` check the data.

A snapshot read may carry `params`: the inputs the source declares at read time. `read` refuses a param the source does
not declare, a param that fails its JSON Schema, and a read that misses a required one. It resolves a relative time,
window or `$me` in the person's context, then merges the params into the method's input beside the source's fixed
`input`, the account and the scope; those three win over a param of the same name. An events read carries none of
`params` or `pick`, only its cursor, `since`, `limit` and `thumbnails`.

The method's input carries `account` only when the installed plugin declares accounts. A plugin that declares none signs
in to nothing, and its `register` refuses an `account` key, so `read` and `readDetail` leave the key out. The grant, the
session fence, the answer check and the audit record still name the implicit `default` account (contract §5), so an
answer that names `default` is accepted. A plugin that declares accounts is always sent the granted one.

A probe is not a read of content. It runs under the plugin's declared `methods.probe` action, `<name>.probe`, and the
provider operations that method declares in `methods.probe.operations`; a caller cannot supply or widen them. The
answer's `owner.id` is the signed-in id, the one `$me` resolves to and a broker keys its cache on. A paid source's
probe is refused because probes have no authenticated cost authority or measured usage verification; detail reads verify
`ReadHost.policy` through `readDetail`.

## Exports

| Export | Does |
|---|---|
| `read` | `read(host, request)` reads a source under a grant; never throws for a refused or failed read |
| `statusAliases` | `statusAliases(host, installed)` reads the plugin's `status.accounts`, the aliases a fence may name |
| `readDetail` | `readDetail(host, request)` reads one declared event detail under `ReadHost.policy` and `detailRules`, forwarding only `detail.from` fields |
| `probe` | `probe(host, request)` reads the signed-in owner and scopes under the declared `methods.probe` action and operations; it reads no content |
| `acceptAnswer` | `acceptAnswer(source, account, answer, options?)` checks an answer as a read does, then applies `pick` |
| `detailFields` | the event fields a detail may take, and nothing else |
| `ReadHost`, `ReadRequest`, `ReadOutcome` | the host the app supplies, one read, and its result |
| `EventsPage`, `Snapshot`, `DetailRequest`, `ProbeAnswer` | the checked shapes |
| `FailureCode`, `ReadFailure` | the contract's error table, as a failure; a `SCOPE_MISSING` one carries `account` and `shortfall` |

## Example

```js
import { read } from "@we-the-rebel-alliance/plugin-contract/read"

const outcome = await read(host, {
  installed,                       // readInstalledDescriptor(packageDir)
  source: "acme.feed",
  grant,                           // consumer, source, account, manifest hash
  consumer: "notes",
  policy: { grantId, destinationId, selection: { kind: "whole" } },
  since: "-1d",
  limit: 100,
  context: { now: Date.now(), timeZone: "Europe/Amsterdam" },
})

if (!outcome.ok) console.log(outcome.failure.message) // CODE: what happened. Next step: …
else if (outcome.kind === "events") console.log(outcome.page.events.length)
```

A snapshot read passes the params its source declares, and the fields to keep:

```js
const snapshot = await read(host, {
  installed,
  source: "acme.sheet",
  grant,
  consumer: "notes",
  policy: { grantId, destinationId, selection: { kind: "whole" } },
  params: { spreadsheetId: "sheet-1", range: "Sheet1!A1:D50" },
  pick: ["rows"],
  context: { now: Date.now(), timeZone: "Europe/Amsterdam" },
})
```

`host` supplies three calls: `openSession({ rules, title })`, `status({ package })`, and
`call({ package, method, sessionID, input })`. Each app implements them over its own OpenCode server. `call` also
accepts `grant` and `consumer`, which an `act` commit sends in the RPC envelope; `read` never sets either. A paid `read`
also sends its exact `invocationId` on `host.call` for trusted transport association; a free read omits it.
`ReadRequest`, `DetailRequest` and `probe` also accept optional `traceparent` and `tracestate` and forward them to
`host.call`.

A v2 `ReadHost` carries the trusted server-side `policy` attachment: `authority` (the current host evidence resolver)
and an optional compatibility `metadata` slot that may only exactly restate the manifest's declared scope descriptors
and param bindings. The request carries a required `policy` attachment with only request choices:
the active `grantId`, optional `destinationId`, discriminated `selection` and optional stored cursor record. It cannot
carry a cost bound, ceiling or approval. The installed manifest source supplies classification, category, operations,
cost, fixed input, strict scope descriptors and param bindings. `read` snapshots the request at entry, resolves
and revalidates exact canonical params and refuses
fixed-input collisions before authority lookup, resolves authority before dispatch, sends the exact resolved selection,
params, feed and fixed input to the host at each check and requires exact value proof for supplied or defaulted
authority-bound params, rechecks after account and session setup immediately before the call, runs the fenced call,
and checks measured usage and current authority before delivery. See [read-policy](read-policy.md) for the semantics and
limits.
