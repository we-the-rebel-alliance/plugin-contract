# `execution`

The durable action execution record and the executing host adapter (contract §8, C3). The module owns the plan and
execution state machine, single-use grant consumption, independent status lookup and the vectors consumers replay.

```js
import { openExecutionJournal, executeAct, executionStatus } from "@we-the-rebel-alliance/plugin-contract/execution"
```

## Durable journal

`openExecutionJournal({ path })` opens one SQLite file through Node's built-in `node:sqlite`. The path is required and
must not be `:memory:`: there is no process-local fallback. The file holds the execution records and the single-use grant
ledger, survives process restart and is shared by concurrent connections through SQLite transactions. Opening an older
journal migrates missing columns (including nullable `operation_id` and `context_digest`) before it creates the unique
`executions_operation_id` index, so existing records survive an upgrade. Existing plan records remain usable; a legacy
direct record with no `operation_id` cannot be matched to an authenticated operation id, so a matching unresolved or
completed legacy attempt refuses a new dispatch instead of duplicating it, while `recover()` honestly fences old
executing rows according to their durable dispatched marker.

States are `planned → reserved → executing → succeeded | failed | uncertain`. One claimant reserves a plan. `claim`
atomically inserts the grant `jti` into the durable ledger and records execution intent; `beginDispatch` marks the
point after which a crash cannot prove non-dispatch. `complete` stores a bounded result (64 KB by default); a larger
result becomes `uncertain`. `fail` records a definitive `failed` outcome when the durable dispatched marker is zero and the caller says non-dispatch,
or when the caller explicitly passes `nothingWritten: true` with `dispatched: false` to confirm that nothing was written
at the service; otherwise, once dispatch began, the durable marker dominates any contradictory `dispatched: false` option,
records `uncertain`, and never clears it. `openExecutionJournal` exposes its clock as `now`, so plan secrets and plan
expiries follow one clock. When `reserve` or `claim` sees a plan that expired and was marked `failed`, both answer
`PLAN_INVALID` saying the plan expired; other failed plans answer `PLAN_USED`. Write transactions sample the current clock only
after acquiring SQLite's `BEGIN IMMEDIATE` write lock, so a lock acquired after an expiry cannot dispatch an expired
plan or grant. `beginDirect` refuses a grantless execution with no authority source and, with a grant, requires a host-authenticated stable
operation id distinct from the grant jti and session/message ids. Reusing an operation id with another authority source
or grant-required mode refuses in both directions without replay, disclosure or grant consumption, and a fresh grant
still replays a signed success only after consuming that grant. A grantless call that carries a non-null operation id
opts into the same durable retry path with a deterministic direct plan id and a stored non-null `operation_id`; a
grantless call with no operation id stays keyless and receives a fresh random record. A plugin-local opt-in call stores
only an opaque, domain-separated derived identity rather than the raw caller key, including when a `writeOnly` input
equals that key. Prior plugin-local direct rows recorded with a raw key are matched during migration inside the direct transaction by
both old and current deterministic plan identities and by raw or opaque operation matches in the operation column and
`intent_json.operation_id`, with normal plan/operation lookup staying indexed and a partial boolean suspect-row index
triggering a safe fallback scan only for legacy or corrupt rows; its canonical SQL representation detects identifier
mismatch and any noncanonical intent representation (duplicate or null-first keys, decoded alternate spellings, arbitrary
whitespace, reordered or missing fields), and invalid intent rows join the suspect index so a tolerant root scanner can
recover a surviving operation identity without accepting malformed non-identity numbers (such as `1e999`), raw control
or invalid escape strings, malformed keys/separators, prefix or root corruption, extra commas, invalid or deep
non-identity data, trailing text, malformed scalar boundaries or a missing final brace. Root traversal requires
matching delimiter kinds, strict scalar grammar and token boundaries, complete root consumption, and complete strict
JSON syntax validation before treating readable suspect text as root-only. Any other corrupt suspect text may use the
bounded quote-token fallback, so early/missing/wrong delimiters, adjacent scalar/key damage and trailing corruption
recover surviving identities while valid JSON with unrelated nested `operation_id` metadata never blocks independent
replay or fresh invocation. Healthy rows and nested
unrelated field names are never treated as suspect identity evidence. Healthy rows stay out of the index and opening a journal
never copies a raw caller key into a new durable index. Normal completed successes replay without redispatch; executing, uncertain and
failed rows stay refused; changed input, method or scope conflicts refuse without exposing the old key. Durable plan,
operation and intent identities must agree canonically with all redundant intent fields, explicit grant marker presence
and the creation timestamp; duplicate, escaped, contradictory, invalid or malformed plan/operation/intent/authority/grant
evidence, or ambiguous multiple matching records, refuse without dispatch or disclosure, while unrelated records remain
independent. Its durable lookup is keyed by
that operation id plus immutable caller/request identity (never mutable expiry or just the input), and validates exact
input, targets, policy, authority, credential, caller identity and the optional `bindingContext` digest against the
stored binding; raw binding context is never stored and must be a plain JSON object before canonicalisation, never a
Promise, Date, cycle, undefined or non-finite value. Changed bindings, input or context and duplicate uncertain outcomes
are refused, while an executing or uncertain grantless retry returns `PLAN_USED` with reconciliation guidance and
dispatches nothing. A repeated direct claim for an unresolved dispatched operation (executing or uncertain), even with
the original grant, returns `PLAN_USED` with non-retry reconciliation guidance rather than fresh-grant advice; current
caller, authority, target, credential, expiry and revoked checks still run first, and another principal receives
`PERMISSION_DENIED` without the operation state or evidence. Executing and uncertain planned commits carry the same
non-retry reconciliation guidance. A revoked binding refuses before a new direct dispatch or a successful replay and
spends no grant; explicit revocation during finalization refuses before dispatch. The same grant stays spent, distinct
intentionally approved identical operations need distinct operation ids, and a fresh grant for the same operation
replays its stored result without re-dispatch across expiry renewals. Stored failure details are redacted before persistence;
post-dispatch exceptions become bounded sanitised reconciliation guidance (no provider error text and no retry
instruction), and a persistence failure when recording the result or failure still returns that bounded
reconciliation-only refusal without clearing the durable dispatched marker, so recovery records the outcome as
uncertain. `status` returns only bounded failure fields (code at most 64, reason and next step at most 160 characters).

`recover()` fences prior claimants only after their owning process is gone (tracked by PID and process start identity,
never a reused PID): stale reservations and consumed approvals with no dispatch start become `failed` with no provider
effect, while started dispatches become `uncertain`. Opening another project folder or a second journal in the same
live process leaves an in-flight plan or dispatch untouched. Old claim tokens cannot complete
or overwrite the recovered record. A consumed grant stays spent. A grant-backed claim binds its required receipt;
dispatch fails closed if that receipt is missing or expired. `prune()` removes expired unused previews and aged
`succeeded` and `failed` records: an unresolved `uncertain` record is never pruned by age, and any receipt it references is retained as
evidence. A failed receipt check terminates without dispatch while preserving an existing `uncertain` outcome.
Resolved tombstones remain durable for the retention window (seven days by default); unknown or pruned plans are never
executable, and an uncertain plan is never retried or replaced automatically.

## Retention and deletion

What the file `execution.sqlite` holds, and for how long:

| What | How long |
|---|---|
| The content of a preview that nobody has committed | It can be committed for 15 minutes at most. After that it is deleted at the next preview, the next start or a late commit |
| The content of a preview whose commit has ended | Until the commit ends, whether it succeeded, failed or has an unknown outcome |
| Ids, digests, state and times, and the answer of a successful commit | At least seven days. A repeated commit in that time gets the same answer, and nothing runs twice. An answer over the size limit is not kept: the repeated commit is then refused |
| A commit with an unknown outcome, without the preview's content | It stays, and is never deleted by age |

Deleted content is overwritten in the file. SQLite also keeps a second file, `execution.sqlite-wal`, and the kit empties it
after each deletion. If another OpenCode window is reading at that moment, the commit does not wait: the second file is
then emptied at a later deletion, or when the last window closes.

### Hand a secret from the preview to the commit

A preview handler may answer a field `secret`, with any JSON value. The kit takes the protected own property out of the
answer before normalising it, including a non-enumerable secret or custom `toJSON()`, and gives it to the commit handler
as `call.secret`. It is kept in memory only, for as long as the plan is valid. A preview that repeats the secret publicly,
including through `toJSON()`, is refused before any plan is recorded or persisted; validation diagnostics scrub it.

- **Commit in the same OpenCode window.** After a restart, or in another window, the commit is refused with `PLAN_INVALID`
  and the next step `Preview again.`
- **Do not send it back.** The kit looks for each text of eight characters or more from `secret`, and in a text with
  several lines for each line of eight characters or more. A preview that repeats one in another field is refused with
  `SCHEMA_VIOLATION`. In the commit's answer it becomes `[redacted]`, and in errors `redacted`. The kit does not look for
  shorter texts, a part of a line, numbers, or a secret that your code has changed, such as an encoded one.
- **Put only secret values in it.** The kit cannot tell an ordinary word from a secret: each line of a secret counts,
  so user names, paths and other plain words do not belong in it. A preview that uses such a word elsewhere is refused.

### Mark a secret input

Set JSON Schema's `writeOnly: true` on an input field that holds a secret. The kit stores a digest of each input. If the
schema has such a mark anywhere, the digest of the whole input is made with a random key, and the key is never stored. The
same holds for the receipt of a direct grant. A mark inside `default`, `examples`, `enum` or `const` counts too.

- Set it in the method's `input` and in the `input` of the action that uses the method. If only one of them has it, a host
  that runs the action refuses the preview. For host-signed previews, update the host first, then the plugin.
- It covers the digest only. The existing output contract stores and replays ordinary handler answers; do not repeat a writeOnly input value in an answer. For opted-in direct writes, `register` refuses an answer or sanitises a handler failure that repeats a writeOnly input value (including short embedded strings, matching `patternProperties`, recursive `$ref` paths, array `items` and `contains` forms) before it is returned, stored or replayed, leaving other methods unchanged and preserving safe library advice; preview secrets pass only through the in-memory `secret` field.
- The key is new after each restart. A host that then repeats a direct call with the same operation id gets `PLAN_USED`
  and the advice to look up the outcome at the provider, and nothing runs again. The same happens in another window.

```ts
const handlers: HandlerTable = {
  plan_connect: {
    description: "Preview connecting an account.",
    input: {
      type: "object",
      properties: { apiKey: { type: "string", writeOnly: true } },
      required: ["apiKey"],
      additionalProperties: false,
    },
    output: { type: "object" },
    async run(input) {
      return { method: "commit_connect", output: { label: "API key" }, secret: { apiKey: input.apiKey } }
    },
  },
  commit_connect: {
    description: "Connect the account.",
    input: {
      type: "object",
      properties: { planId: { type: "string" } },
      required: ["planId"],
      additionalProperties: false,
    },
    output: { type: "object" },
    async run(_input, call) {
      const { apiKey } = call.secret as { apiKey: string }
      await connect(apiKey) // your own call to the service
      return { connected: true }
    },
  },
}
```

Every plan has one authoritative durable owner: `"door"` when the registered plugin creates it, or `"host"` when the
standalone host adapter creates it. `recordPlan` creates a door-owned plan and refuses a duplicate id. `joinPlan`
idempotently joins an existing plan only when the package, plugin, manifest, action/method pair, consumer, account,
principal, tenant, credential, policy, authority, targets, effects, expiries, input digest and preview digest all match;
it never overwrites the stored plan or changes its owner. `planOwner(planId)` exposes that owner to the host adapter so
only the owner reserves, claims, begins dispatch and completes the execution.

`refuse(reservation)` closes an exact pending reservation as `failed` without claiming a grant
or starting dispatch. It clears the preview and fences the reservation. Stale reservations,
completed replays and dispatched executions cannot be changed by this operation. The register
uses it for explicit host declines and corrections across tool, Code Mode and RPC calls.
Cancellation releases the reservation instead. A refusal persistence failure keeps it reserved.

`status(planId, context)` is an independent read-only lookup. It does not run a handler. The fresh context must match
the bound package, plugin, manifest, action/method pair, consumer, account, principal, tenant, credential and authority.
A wrong principal, consumer or account is refused with `PERMISSION_DENIED`; a revoked or changed authority returns the
state with `restricted: true` and withholds the stored result. The record stores no token, secret or provider payload
beyond the bounded plan answer and result needed for replay and reconciliation.

## Logical authorisation binding

An `ExecutionBinding` binds the package, plugin id, full manifest hash, action id, capability, preview and commit
methods, consumer, account, canonical principal/asker (never session or turn ids), tenant, credential/account binding,
policy version, authority revision, immutable targets/content versions and the v2 `effects` list. Actor, credential and
authority expiries are bound when applicable. The host-owned installation always supplies a real non-null principal
(actor id and kind), credential binding, non-access policy revision, non-access-only authority object, absolute
authority expiry in epoch milliseconds and non-empty immutable targets for every registered execution; a missing or
weaker binding fails closed before the handler runs. The journal also binds the canonical preview input digest, the
public preview digest (including revealed fields, never a planId or private plan data) and the effective expiry. A plan
lives at most fifteen minutes, capped by every bound actor, credential and authority expiry; a grant's short lifetime is
capped by the plan. A changed caller, consumer, account, credential, expiry, target, policy, input, cost bound or
revoked authority requires a new preview and review. A status lookup requires the applicable credential and expiry
bindings to match and uses a fresh current clock on every path, including after dispatch; an expired actor, credential
or authority withholds the stored result.

## Host-owned installation across many plugins

The host creates one provider from its durable journal and fresh authority resolver, and a bundle-specific trusted
loader creates a private registrar closure from the host-controlled capability (execution provider plus RPC invocation
authenticator). The registrar closure is bound at construction, stores no authority on any context, option, wiring,
global or public symbol, and controls the actual registration callback itself; there is no public install-on-context
method. Public `register` imported by ordinary plugins never acquires the capability by context, so a fresh context
cannot self-elevate and stock-host/ordinary plugin imports refuse protected execution and RPC calls. A trusted loader
that controls plugin registration calls the registrar in the same loaded module copy the plugin bundle uses; two
bundled copies can join because the loader calls each copy's factory with the same host capability object (whose
provider/journal and callback methods work across copies).

```ts
import {
  authenticatedFromHostExecution,
  createHostExecution,
  executeAct,
  openExecutionJournal,
} from "@we-the-rebel-alliance/plugin-contract/execution"
import { createHostRegistration } from "@we-the-rebel-alliance/plugin-contract/register"

const journal = openExecutionJournal({ path: "/var/lib/plugin-contract/execution.sqlite" })
const hostExecution = createHostExecution({
  journal,
  // Spending actions also require trusted independent host measurement. `measurementAvailable` may reject a preflight
  // request before dispatch; `measure` returns one complete measurement whose call totals sum exactly, bound to the
  // exact request execution, plan digest, binding digest, approved bound and ceiling. Handler `usage` is never authority.
  measurementAvailable(request) {
    return request.phase === "preflight" ? trustedMeterReady(request) : undefined
  },
  async measure(request) {
    return trustedMeterMeasurement(request) // { ...request identity fields, complete: true, calls, usage }
  },
  async authorize(request) {
    // Resolve fresh server-side authority for this live session/call from the host's authenticated state.
    // request.input is the frozen actual input and request.planId is present for commits; never copy them as authority.
    // Return undefined to refuse. Never copy identity, policy, authority or targets from caller JSON.
    return {
      operationId: operationIdFor(request), // stable authenticated id distinct from grant jti/session, across renewals
      package: request.package,
      principal: hostPrincipal,          // real actor { kind, id }, never null
      credential: credentialBinding,     // e.g. "credential:work", never empty
      policyVersion: "policy:1",         // host policy revision, never "access:all"
      authority: { grantRev: 1 },        // never {} or { access } only
      authorityExpiresAt: expiresAtMs,   // absolute epoch ms, enforced by journal/status
      targets: { note: "note-1" },       // immutable non-empty target/content versions
      maxCostUsdMicros: 10_000_000,      // required for spending actions: exact host ceiling in USD micros
    }
  },
})

// Trusted loader: create the closure in the plugin bundle's own register copy and control the actual registration
// callback. There is no public install(ctx); the capability stays private in this closure.
const registrar = createHostRegistration({
  execution: hostExecution,
  authenticateInvocation(request) {
    // Authenticate from transport/session state. request.claimedSessionID/claimedConsumer come from caller JSON and
    // are only claims; caller JSON is never authority. Return undefined to refuse.
    return authenticatedInvocationFor(request)
  },
})
const registration = await registrar.register(ctx, manifest, handlers, wiring)
```

The registrar closure uses the provider journal (refusing a different `execution.journal` or `execution.path` with
`OPTIONS_INVALID`). It calls `authorize` for every preview, commit and grant-bearing read with frozen actual input (and
planId for commits), verifies the returned package matches the execution package, the principal matches any
host-asserted principal, and the stable operation id is distinct from the session/message ids, and records that
binding in the plan or direct execution. Plain reads that create no plan or direct execution do not need an execution
grant. Authorization is rechecked after approval and before dispatch; a changed or refused authority releases any
reservation and never runs the handler. Without an execution capability, the plugin runs on stock OpenCode: every action, plan and commit uses the plugin's
own SQLite plan store (15 minute TTL, single-use reserve/claim/beginDispatch before the provider call, `uncertain` after
a crash with no automatic retry) and marks the binding `authoritySource: "plugin-local"` with no verified principal,
project or grant. When a host supplies an
execution capability or signed grant, every existing authority, expiry, target, revocation and trusted-measurement
check still runs and a bad one refuses; it is marked `authoritySource: "host"`. Without `authenticateInvocation`, RPC
uses the session named by the call and forces a fresh permission ask on every change. Ordinary public `register`
cannot acquire a host capability from context, options, wiring or symbols, and a managed host loader must control the
actual registration callback in each bundle copy.

The host action adapter uses the same provider and supplies the same trusted measurement capability (`measure`, and
optionally `measurementAvailable`) on its `AuthenticatedActHost`. `authenticatedFromHostExecution(grant, { installed,
action, consumer, account })` maps a validated `HostExecutionGrant` to the adapter's `AuthenticatedExecution`; the host's
`authenticate(request)` resolves a fresh grant from `hostExecution.authorize` for that live fenced session (receiving
`request.input` frozen and `request.planId` for commits/status) and passes it to that mapper. `executeAct` validates
the resulting principal, credential, policy, authority expiry and immutable targets itself, refuses a denied preview or
commit method before approval/dispatch, and reauthenticates after approval before joining or claiming. A spending action
without the measurement capability refuses before transport; an unavailable or invalid measurement after dispatch makes
the durable outcome `uncertain`.

## Host adapter

`executeAct(host, request)` wraps `act` across distinct fenced preview and commit sessions. The host supplies
`authenticate({ phase, package, action, method, sessionID, consumer, account, input, planId? })`, which must return a
fresh, server-side authenticated `AuthenticatedExecution` for that live session or `undefined`; it must carry a real
principal, credential, non-access policy, authority with expiry, immutable non-empty targets and a stable operation id
distinct from session/grant. The adapter never takes an identity from caller JSON, and refuses a manifest method with
`effect: deny` before authentication or approval. It reauthenticates after the approval step and refuses any changed or
explicitly revoked authority before join/claim/dispatch; post-dispatch failures are recorded as `uncertain` and answer
bounded sanitised reconciliation guidance, never a provider error or retry instruction, unless the thrown refusal carries
an explicit `nothingWritten: true` mark (in which case the refusal's own code, redacted text and next step are returned
and the plan ends as `failed`, with no second run of that plan id). A journal persistence throw
after dispatch (including when recording the uncertain failure itself) still returns that bounded reconciliation
refusal and leaves the durable dispatched marker for recovery. Once dispatched, a contradictory non-dispatch flag cannot
clear or downgrade the record.

- a preview authenticates its own fenced session, calls the read-only preview method, computes the preview digest and
  joins the plan bound to the logical context. When the registered plugin shares the same journal, the plugin's
  preview already created the plan as owner `"door"`; the adapter's `joinPlan` verifies the identical binding and
  digest and records no duplicate row. When no plugin row exists, the adapter creates the plan as owner `"host"`.
  A preview dispatches nothing;
- a commit authenticates its own new fenced session and validates the same logical binding. If the plan is owned by
  the registered plugin (`"door"`), the adapter verifies the single-use action grant and joins the plugin's dispatch
  through `host.call`; it does not reserve, claim, begin dispatch or complete a second time. The plugin door remains
  the one owner that reserves, atomically consumes the grant `jti` with execution intent, begins dispatch and records
  `succeeded`, `failed` or `uncertain`. If the plan is owned by the standalone adapter (`"host"`), the adapter performs
  that reserve/claim/beginDispatch/complete sequence itself;
- a completed plan replays its stored result with a fresh verified grant and dispatches no second handler;
- wrong principal, consumer, account, target, policy, plan, input, expired plan/grant or unverified grant is refused
  before dispatch. A plugin commit refuses a plan owned by another route.

`executionStatus(host, request)` authenticates a fresh status lookup and returns the stored state, result or
`uncertain` without running a handler. Revocation withholds the result.

## Spending action costs

A spending action (`effects` contains `"spend"`) has one exact monetary bound in whole USD micros, matching the host
cost model. `AuthenticatedExecution` and `HostExecutionGrant` carry `maxCostUsdMicros`, a non-negative safe integer
from authenticated execution context; it is never read from caller JSON, plugin options or the action input. Missing or
malformed ceiling refuses a spending preview or commit before transport, and a changed ceiling, policy, expiry or bound
on commit is `PLAN_INVALID` and requires a new review.

The preview answers a separate `cost` upper bound with exactly one of `usd_micros` (a non-negative safe integer) or
`usd` (a finite non-negative dollar number scaling exactly to whole micros without rounding), optional `currency: "USD"`
and optional bound `kind`. With no host execution authority and no signed grant, a plugin-local spending action may
instead answer an unknown-price cost `{ kind: "unknown", unit, limit?, estimate?, note? }`: `unit` is a non-empty string
of at most 40 characters naming the vendor unit (such as credits, bytes or minutes), `limit` and `estimate` are optional
finite non-negative numbers in that unit, and `note` is an optional string of at most 160 characters. An unknown-price
cost refuses `usd`, `usd_micros`, `currency` and any other field with `SCHEMA_VIOLATION`, so a plugin never states zero
USD for a call that costs something. A free class or a bare unit quota is not a bound. A missing, malformed or
over-ceiling exact USD bound refuses before a plan is recorded, and an unknown-price cost with a host execution
authority or signed grant refuses with `UNAVAILABLE`. The plan records the approved exact bound or, for a plugin-local
unknown price, stores the cost without a USD bound and completes without requiring host measurement.

On commit, handler-supplied `usage` and `cost` are untrusted reports and never cost authority. The reserved top-level
`usage` key is stripped after JSON serialization and parsing from stored, status, replay and public action results,
including legacy rows; nested `output.usage` is preserved as untrusted provider payload, never as host measurement.
Safe own-key copying prevents `toJSON` or own `__proto__` keys from smuggling top-level `usage` or mutating prototypes.
The trusted host measurement capability independently measures every provider call for the exact execution. It supplies `measure` and
may supply `measurementAvailable`; a missing capability or unavailable preflight refuses before dispatch. The
measurement request is bound to the exact plan id, binding digest, plan digest, preview digest, approved bound, ceiling,
attempt and epoch; its response must echo those exact fields, be `complete: true`, carry a non-empty complete list of
unique call ids with `complete: true` and exact monetary `usage`, and state a `usage` total equal to the exact sum of
the calls. Both the preview bound and the host ceiling are enforced. Missing, unavailable, incomplete, ambiguous, stale
or mismatched measurements, a non-JSON result, or a total over either bound, are recorded durably `uncertain` (not
`succeeded`) under the claim fence, clear the stored result, and cannot be retried automatically under the same plan.
Direct raw `beginDirect` dispatch of a spending binding
and direct grant-bearing calls to a method linked to a spending action are refused before the handler.

```json
{
  "phase": "result",
  "executionId": "plan-id", "planId": "plan-id",
  "bindingDigest": "sha256:…", "planDigest": "sha256:…", "previewDigest": "sha256:…",
  "approvedCostMicros": 100, "maxCostUsdMicros": 1000,
  "attempt": "claim-token", "epoch": 1,
  "package": "@example/plugin", "manifest": "sha256:…", "action": "plugin.send",
  "capability": "plugin.commit_send", "consumer": "consumer:notes", "account": "work"
}
```

The measurement response echoes the same fields without `phase`, plus `complete: true`, `calls: [{ "id": "call-1",
"complete": true, "usage": { "usd_micros": 40 } }, …]`, and `usage: { "usd_micros": <exact sum> }`.

`parseCostBoundMicros(value)`, `parseMeasuredAmountMicros(value)`, `parseHostCostCeiling(value)` and
`parseUnknownUnitCost(value)` expose the shared parsers. The exact USD parsers return `{ ok: true, micros }` in
`UsdMicros`; `parseUnknownUnitCost` returns `{ ok: true, value }` in `UnknownCost`; every parser returns a `CostRefusal`
with a contract `code`, `what` and `next` when it refuses. `parseSpendCostBound(value, { allowUnknown? })` combines the
two shapes for a spend preview and refuses an unknown price unless `allowUnknown` is true. Forced permission questions
summarise an unknown-price plan as `price unknown: unit <unit>, limit <limit>, estimate <estimate>` in `metadata.input`.
`parseMeasuredAmountMicros` parses one exact measured monetary amount as data only; it never makes a handler report
authoritative. `CostOutcome`, `CostRefusal`, `SpendCostOutcome`, `UnknownCost`, `UnknownCostOutcome` and `UsdMicros`
are their types. Exact USD fields refuse quota, credit and per-unit counts rather than converting them; a host
authority or signed grant requires the exact USD shape, while a plugin-local unknown price stays in the vendor's unit.

## Limits

- Share one host-owned journal and `HostExecutionProvider` across `register` for every plugin and the host adapter.
  The host adapter joins a door-owned plan and never claims it; the registered door is the sole plan/claim/effect owner.
  A standalone adapter remains supported for a host that executes actions without a registered plugin sharing the
  journal, but it must not be mixed with a second route writing the same plan id.
- `register` binds the handler's resolved input and full preview answer; the adapter's preview calls the registered
  method over its host route and joins that same record. Both sides must receive identical host authority, targets and
  expiry from the shared provider.
- No automatic retry, replacement or exactly-once claim. Unresolved `uncertain` records and their grant receipts are
  never pruned by age and stay `uncertain` until authoritative evidence settles them.
- Direct mutations without a plan are refused on every register door; the legitimate route is a preview and planned
  commit through the same door. Direct read grants remain valid, hash the actual input envelope (including optional
  `account` and `intent`), and use a deterministic authenticated caller/request key for replay without re-dispatch.
  A metered or billed source read, `effect: ask`, a non-read class (send, delete, write and so on), a read-class commit
  and every action commit enter their confirmation rule independently of local effects; local effects never weaken a
  class or commit rule, and an action commit carrying a grant is always verified under its action rule. A method with
  `effect: deny` is refused before approval, grant or dispatch on every register and adapter route.
- Journal write transactions sample the current time only after acquiring SQLite's write lock, so a late lock cannot
  dispatch an expired plan or grant. Stored failures are redacted before persistence and status returns bounded
  failure fields (code at most 64, reason and next step at most 160 characters).
- Host brokers and raw pass-through MCP tools are not executed by `register`. The host owns their route and must apply
  the same deny, fresh confirmation, duplicate-dispatch protection, cost-bound and measured-usage rules and status checks
  explicitly, using `confirmationRule` and the declared vectors; no broker or raw MCP call may silently bypass a required
  decision. A host without a finite ceiling or a provider without exact USD micros refuses spending actions rather than
  inventing a dollar price from credits, quotas or estimates.
- Errors after a claim but before dispatch (`measurementRequest` or `beginDispatch`) are recorded through the fenced
  non-dispatch failure path, never left `executing`. Completion errors, including a throwing host measurement validator
  or guarded journal failure, persist `uncertain` under the claim fence where possible and surface a deterministic
  failure; marking uncertain clears both stored result bytes and result JSON. A non-JSON result after dispatch becomes
  durable `uncertain` with no automatic retry.
- The spending cost fields keep exact USD micros bounds, ceilings and measured usage for every host authority or signed
  grant, and allow an explicit vendor-unit unknown price only for plugin-local plans with no host and no signed grant.
  There is no automatic currency conversion, quota accounting, refund netting or reconciliation of an uncertain spend;
  those remain host or provider responsibilities with explicit evidence.

Declared vectors live in [`fixtures/v2/execution/`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/fixtures/v2/execution/README.md).

## Exports

| Export | Does |
|---|---|
| `openExecutionJournal`, `ExecutionJournal`, `ExecutionJournalOptions` | open and query the durable SQLite execution journal (`path` required; no in-memory fallback); `recordPlan` creates a door-owned plan, `joinPlan` idempotently joins a matching plan without changing its owner, and `planOwner` reports the authoritative owner |
| `defaultExecutionPath` | the plugin's default durable journal path under the data root |
| `ExecutionBinding`, `ExecutionClaimContext`, `NewExecutionPlan`, `NewDirectExecution` | the logical authorisation binding and the inputs to record a plan or direct execution |
| `ExecutionOwner`, `ExecutionJoinOutcome`, `ExecutionReservation`, `ExecutionClaim`, `ExecutionState`, `ExecutionEffect`, `ExecutionFailure`, `ExecutionStatus` | ownership, joining, reservation, claim, state, effects, failure and status shapes |
| `ExecutionRecordOutcome`, `ExecutionReserveOutcome`, `ExecutionClaimOutcome`, `ExecutionOk`, `ExecutionStatusOutcome`, `ExecutionRefusal` | the journal's outcomes and contract-shaped refusals |
| `PLAN_TTL_MS`, `PLAN_ID_BYTES`, `PLAN_MAX_BYTES`, `RESULT_MAX_BYTES`, `DEFAULT_TOMBSTONE_MS`, `EXECUTION_STATES`, `EXECUTION_EFFECTS`, `EXECUTION_AUTHORITY_SOURCES`, `ExecutionAuthoritySource` | the published limits, states, effect vocabulary and truthful authority marker |
| `mintPlanId`, `digestValue`, `previewDigestOf`, `checkEffects`, `effectsForMethod`, `confirmationRule`, `ExecutionConfirmationRule` | plan ids, canonical digests, effect validation and the confirmation-sensitive method rule |
| `createHostExecution` | create one host-owned execution provider (`journal`, `authorize`) passed to `createHostRegistration` in `register`; it holds no context installation authority itself |
| `HostExecution`, `HostExecutionProvider`, `HostExecutionGrant`, `HostExecutionRequest` | the host capability provider, its fresh authority resolver, validated grant (including stable operation id) and authorisation request shapes (frozen actual input and planId included) |
| `authenticatedFromHostExecution` | validate a host grant and map it to the host adapter's `AuthenticatedExecution` |
| `executeAct`, `executionStatus` | the authenticated host action adapter (joins door-owned shared plans without a second claim) and its independent status lookup |
| `AuthenticatedActHost`, `AuthenticatedExecution`, `AuthenticationRequest`, `ExecuteActRequest`, `ExecutionGrantWiring`, `ExecutionStatusRequest` | the adapter's host authentication, grant wiring and request shapes |
| `parseCostBoundMicros`, `parseMeasuredAmountMicros`, `parseHostCostCeiling`, `parseSpendCostBound`, `parseUnknownUnitCost`, `CostOutcome`, `CostRefusal`, `SpendCostOutcome`, `UnknownCost`, `UnknownCostOutcome`, `UsdMicros` | exact USD micros parsing for spending preview bounds, measured monetary amounts and the authenticated host cost ceiling, plus the strict plugin-local unknown unit-price shape; parser results do not make handler reports authoritative |
| `HostMeasurementRequest`, `HostExecutionMeasurement`, `HostMeasurementCall`, `HostMeasurementCapability` | the trusted host measurement request, complete exactly summed execution measurement, call measurement and host capability shapes bound to one exact execution, plan, binding and approved bound |
