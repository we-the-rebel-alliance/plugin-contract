# `read`

The consumer side of a source read (contract §7 and §9). An app resolves the manifest of the installed package, checks
that the person's grant covers the read, and calls the plugin's method inside a session fenced by exactly the grant's
rules. The app keeps its own cursor; `read` returns the page and stores nothing. The host also reads the plugin's
`status` answer (contract §11), and its `status.accounts` supply the aliases a fence may name; a caller cannot invent
that list, and status that is unavailable is refused rather than defaulted.

## What a read does

1. The source is declared, the person has not turned it off, and the grant is this consumer's for the installed
   manifest hash and account.
2. The requested scope is within the grant. Params, `since`, `$me` and `pick` are resolved and checked before anything
   is called.
3. The call runs in a host session whose rules are the grant's (`sessionRules`), and the session is always closed.
4. The answer is checked: the account, `trust: "untrusted"`, the size against the source's `maxBytes`, and an events
   page's shape or a snapshot's output schema. `pick` keeps only the selected paths.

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
answer's `owner.id` is the signed-in id, the one `$me` resolves to and a broker keys its cache on.

## Exports

| Export | Does |
|---|---|
| `read` | `read(host, request)` reads a source under a grant; never throws for a refused or failed read |
| `statusAliases` | `statusAliases(host, installed)` reads the plugin's `status.accounts`, the aliases a fence may name |
| `readDetail` | `readDetail(host, request)` reads one declared detail of an event, pinned to the confirmed scope |
| `probe` | `probe(host, request)` reads the signed-in owner and scopes under the declared `methods.probe` action and operations; it reads no content |
| `checkReadRequest` | the checks before any call, and the source and scope to read |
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
  grant,                           // consumer, source, account, scope, manifest hash
  consumer: "notes",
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
  params: { spreadsheetId: "sheet-1", range: "Sheet1!A1:D50" },
  pick: ["rows"],
  context: { now: Date.now(), timeZone: "Europe/Amsterdam" },
})
```

`host` supplies three calls: `openSession({ rules, title })`, `status({ package })`, and
`call({ package, method, sessionID, input })`. Each app implements them over its own OpenCode server. `call` also
accepts `grant` and `consumer`, which an `act` commit sends in the RPC envelope; `read` never sets either. `ReadRequest`,
`DetailRequest` and `probe` also accept optional `traceparent` and `tracestate` and forward them to `host.call`.
