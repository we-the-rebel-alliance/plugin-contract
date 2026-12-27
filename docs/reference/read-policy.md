# `read-policy`

The frozen v2 read authority policy (contract C1 and C2). It decides whether one read, cache hit, cursor commit or
direct page ingest is allowed, using a source declaration, a host authority adapter and current host evidence.

The module is independent of provider SDKs and performs no network access. It reads a frozen structural source
declaration, resolves the data being requested and returns a plan whose binding every later boundary rechecks. The
installed v2 manifest supplies classification, category, operations, cost, strict scope descriptors and param
bindings through `compileReadPolicySource`; all of those fields are bound to the reviewed manifest and consent hash.

## What it enforces

- **Source classification.** `private`, `category`, non-empty `operations` and `cost` are required in v2. Missing or
  invalid classification is refused for a v2 read and treated as personal when older data is inspected. A shared
  destination requires explicit non-personal classification and host-verified audience authority. Unknown and
  unauthorised destinations are refused.
- **Source cost declaration.** `cost` is a strict `{ class, units? }` object. `free` forbids `units`. `billed` requires
  non-empty `units: [{ per, usd }]`. `metered` accepts priced units or omits `units`, which explicitly means the unit
  price is unknown, never free and never zero; when present, `units` is non-empty. Every `per` matches
  `^[a-z][a-z0-9-]{0,31}$`; every `usd` is a positive finite binary64 number whose canonical shortest roundtrip
  decimal (`String(value)`) converts exactly to whole safe USD micros (1 USD is 1,000,000 micros, so at most six exact
  fractional decimal digits, at most `9007199254.74099` USD and within the safe integer micro range; near-one
  non-exact values such as `1.0000000000000002`, high-magnitude non-multiples and overflow `9007199254.740992` are
  refused); no other fields are allowed. The manifest schema, published `capabilities.json` and `audit.json` schemas,
  `compileReadPolicySource` and `sourcePolicyProblems` enforce the same conditional and exact positive safe price
  bounds. Above `2^33` the binary64 ULP exceeds `1e-6`, so validators must follow the canonical rule in
  [schemas](schemas.md#usd-number-and-multipleof-0000001-contract), not a floating tolerance or raw JSON token
  parser.
- **Paid read bounds and ceilings.** For a `billed` or `metered` source, the authenticated host authority evidence
  carries `cost: { bound, ceiling }`, with exactly those two fields. Each is one of `{ usd_micros }` (a non-negative
  safe integer), `{ usd }` (a finite non-negative number that converts exactly to whole USD micros), or
  `{ units: [{ per, count }] }` (non-empty, non-negative integer counts converted through the source's declared price
  units). The bound must be positive and no greater than the current ceiling. Missing, malformed, non-USD,
  unconvertible or over-ceiling authority refuses with `BUDGET_EXCEEDED` before any provider transport. It is checked
  at preflight, dispatch (before status and again inside the fence immediately before transport), cache hit, delivery,
  cursor commit and direct ingest; any change to the bound or current ceiling at a later checkpoint refuses. Checked
  values normalise to `{ bound: { usd_micros }, ceiling: { usd_micros } }` on evidence, the plan and checkpoints.
  Paid dispatch queries carry the exact `invocationId`; so do the paid host call and paid broker request, so the
  trusted transport records each concurrent identical operation under its own invocation and the later usage proof is
  not an echo of a request value. Evidence comes only from `ReadAuthorityHost.resolve`; the request policy attachment
  accepts only request choices, so request JSON cannot supply a bound, ceiling or approval.
- **Host-authenticated measured usage.** Each paid read plan has an exact `invocationId`. At a paid cache hit,
  delivery or cursor checkpoint (and the second direct-ingest provenance check), host authority evidence must carry
  `usage: { invocationId, usd_micros }` with exactly those fields: the invocation id must equal the plan or direct
  provenance invocation, and `usd_micros` is the host-verified exact total in non-negative safe integer micros. The
  host must verify the exact total for that invocation, including across concurrent or batched provider calls; a
  handler or provider's self-reported `cost` in answer or page JSON is never proof. Missing, malformed, wrongly
  attributed or over-bound host usage refuses with `SCHEMA_VIOLATION` or `BUDGET_EXCEEDED` as appropriate, before
  delivery and before any cursor advance, with a next step that says not to retry automatically and no
  `retryAfterSec`. `verifyReadUsage` checks the same host proof against the plan's invocation, bound and ceiling. A
  handler or provider `cost` that is present is additionally parsed as measured usage: a strict object with at least
  one non-empty measure of `usd_micros` (safe non-negative integer, the unambiguous alternative), `usd`
  (non-negative canonical binary64 shortest roundtrip decimal exact micro conversion within the safe range, at most
  `9007199254.74099` USD) or `units` (non-empty `[{ per, count }]` with safe non-negative integer counts), at most
  one of `usd_micros` and `usd` and no other fields. The events page `cost` field, `usageMicros`, `resultProblems`,
  the published `events.page.json` schema and the runtime page schema check enforce the same restrictions. It must
  convert exactly and agree with the host-verified total; unknown units, a `metered` source without priced units,
  fractional counts, rounding, conflicting monetary values or a mismatch fail closed, never guessed or defaulted to
  zero. Settlement and consistency checks run even when the answer is invalid, the call throws or the path went
  through a broker cache hit to delivery; any post-dispatch uncertain paid failure removes retry guidance and
  `retryAfterSec`. Direct ingest binds the authenticated cost and the host-verified unique provenance token into
  `provenanceDigest`, and binds the usage invocation and plan invocation to that unique operation digest;
  `verifyCursorCommit` no longer accepts a caller-supplied `usage` field. A free source needs no cost authority or
  measured usage and keeps its ordinary read behaviour; paid detail reads and probes have no authenticated metering
  route and are refused before any call.
- **Grant selection.** A grant selection is discriminated as `{ kind: "whole" }` or
  `{ kind: "restricted", values }`. An absent scope descriptor allows whole-source consent only. Request omission
  inherits the full grant selection. Explicit `{}`, empty values or lists, unknown keys, lost keys and undeclared filters
  are refused before canonicalisation and before any provider call.
- **Equality and subsets.** Declared sets normalise to sorted unique non-empty lists. Scalar types, exact strings and
  order-sensitive opaque values are preserved. Exact equality is required by default. A request may only narrow within
  a declared independent static set dimension, and every restriction must remain. Dynamic membership and queries,
  ordering and other opaque filters require exact equality.
- **Params.** Relative times, windows and `$me` resolve only with trusted host context. A `me: true` param accepts
  `$me` or a literal equal to the trusted signed-in owner, and its default must be `"$me"` rather than an arbitrary
  literal id. A scope-bound param must be supplied or resolved from its published default and must stay within the
  grant selection: a `set` key expects a normalised list (an independent static subset only where declared), while a
  `scalar` key requires exact equality with its granted choice. The exact canonical value, including a published
  default and a deduplicated, sorted scope-bound set, is validated again against the param's JSON Schema before the
  host authority lookup, so a set that collapses below the schema's bounds refuses. A supplied or defaulted
  authority-bound param requires both a host-verified capability and an explicit `authorisedParams` proof entry for
  its exact param name and resolved value; a stale capability name alone never authorises a different selector.
  A param cannot replace the fixed input, account or scope, and a fixed input key cannot replace the account, scope, a
  supplied or defaulted param, or an applied events feed field. The same exact collision check runs before authority
  lookup in standalone preflight, embedded and broker preparation, and direct ingest.
- **Empty restrictions.** Explicit `{}`, empty strings, empty lists and empty opaque values or nested empty values are
  refused for both requests and grants, including when a request omits its selection and would inherit them. Explicit
  `null` and other non-empty scalar values remain valid. Scalar string restrictions respect the same non-empty,
  well-formed, control-free and 200-character limits as descriptor defaults. Cardinality is supported on `set` keys
  and on `opaque` array restrictions; scalar keys cannot declare cardinality, and an opaque key declaring cardinality
  rejects non-array restrictions.
- **Authority evidence.** Evidence is obtained only by calling the host authority adapter for each checkpoint:
  preflight, dispatch, cache hit, delivery, cursor commit or direct ingest. Every checkpoint query carries immutable
  snapshots of the exact resolved `params`, fixed `sourceInput`, applied canonical `selection` and resolved `feed`, so
  the authenticated host can authorise the real request rather than a capability name alone. Caller JSON never
  supplies a principal, tenant, grant revision, destination or identity. Each authority checkpoint uses fresh host
  time for expiry, even when the host clock is absent and a stale request timestamp exists. The current evidence must
  match the preflight plan exactly, including package, manifest and consent hashes, grant id and revision, account,
  owner id when present, credential, verified identity context, capabilities and exact `authorisedParams` proof.
  Revoked, disabled, expired, narrowed or destination-changed authority refuses; an `ownerId` mismatch (or one side
  supplying `ownerId` without the other) refuses with `ACCOUNT_MISMATCH`. If proof is unavailable the affected route
  is disabled. A plan
  whose stored fields no longer match its digest, cache key or cursor binding is refused before use.
- **Cache and cursor binding.** Cache keys partition by binding, canonical selection, resolved request, pick,
  authenticated cost authority, verified identity and viewer. Cursor records bind the opaque plugin cursor to the
  binding id and revision, consent hash, manifest and package hashes, canonical selection, tenant, destination, account,
  optional `ownerId` and credential, verified identity context where present and feed parameters. Existing v1 records
  without `ownerId` on either side remain accepted; a missing or mismatched `ownerId` refuses with `CURSOR_INVALID`.
  Foreign, stale or expired cursors refuse
  with an explicit restart next step. A cursor commit requires an explicit compare-and-swap on the read's actual cursor
  and prior record: the expected prior cursor and prior record must match `plan.feed.cursor` exactly, including null
  for a first read. An omitted expectation, omitted prior record, missing or unexpected prior record or changed cursor
  is refused. A cursor commit rechecks current authority and host-authenticated usage, then rechecks both prior and
  next cursor expiry with fresh host time after the final async authority lookup, and persists no next cursor on
  refusal.
- **Direct ingest.** A direct page requires host-verified provenance for the active binding revision and consent, and
  the host verifies that provenance is bound to the exact resolved request, subset, feed, authenticated cost, unique
  provenance token, binding hash and canonical page/account digests, and to the host-authenticated exact usage for
  that direct invocation. The deterministic content digest includes the provenance token, so it is a unique
  authenticated operation id and cannot be reused across pages, requests or tokens. A caller-supplied owner is never
  proof. Missing proof disables the route. A page account mismatch is reported only after the host evidence is
  checked.

## Integration

`ReadHost` requires the trusted server-side `policy` attachment: its `authority` resolver and optional source
`metadata`. Every v2 `ReadRequest` requires a request `policy` attachment with only request choices (`grantId`,
`destinationId`, `selection`, `cursor`). Missing or forged policy attachments are refused before any status, session,
broker or provider transport; there is no unguarded legacy read path. The optional `metadata` slot is kept only for
compatibility: it may exactly restate the manifest-declared `scope` or `paramBindings`, but it cannot add, rename,
change or widen any scope or param policy. The manifest declaration is authoritative and part of consent.

`read` snapshots the request at entry, resolves the installed source through the host authority, checks authority at
preflight and before account/session setup, rechecks after account and session setup immediately before the call with
the paid invocation id, runs the fenced call, captures an isolated immutable copy of the transport answer immediately
when it resolves before any await, checks the answer, settles every paid outcome (including invalid answers and
exceptions) with host-authenticated usage and current authority from fresh time before delivery, and cross-checks any
self-reported cost. `sourceReader`
applies the same checks to brokered reads, snapshots the request and transport answer at entry, carries the paid
invocation id on the broker request and cache, partitions a cached answer with a matching `cacheKey`, rechecks
authority and host-authenticated usage on the cache hit and delivery (including invalid cached answers and when the
cache hit authority check itself refuses, so delivery settlement and reported-cost consistency still run), and never
falls back after a broker exception, malformed answer, refusal or policy refusal. Only an explicit `{ offered: false }`
answer may read embedded, with fresh preflight, dispatch and delivery checks.

The paid broker request additionally carries the exact `invocationId`; a free request leaves it out. The broker
request carries the resolved canonical values from the plan: `selection`, resolved `params`, fixed `sourceInput`,
resolved `since`, `limit`, `thumbnails`, `pick`, `grantId` and `cacheKey`, never raw client values or a legacy scope
map. Its preflight, dispatch, cache and delivery authority queries carry the same immutable resolved `selection`,
`params`, `feed` and `sourceInput` as an embedded read. The broker host must resolve authority on its own side, require
exact `authorisedParams` proof for supplied or defaulted authority-bound params, record the paid dispatch under its
invocation id, and echo `cacheKey` on a cache hit. A broker without host authority disables the policy route rather
than accepting the caller's selection or revision.

The host adapter implements `ReadAuthorityHost.resolve(query)` over its authenticated transport context and current
server-side grant, binding, destination and identity store. The query carries the exact canonical `selection`, resolved
`params`, resolved `feed` and fixed `sourceInput` at preflight and every later checkpoint; evidence returns
`authorisedParams` keyed by param name with the exact authorised value for each supplied or defaulted authority-bound
param. At paid dispatch it receives `query.invocationId` and must associate the actual trusted transport dispatch with
that exact invocation, including for concurrent identical operations; echoing a request id without a recorded dispatch
is not usage proof. For direct ingest it verifies the opaque unique provenance token against the exact resolved query
values, authenticated cost, provenance token and page/account digests, and returns host-authenticated exact measured
usage for the exact invocation requested by `query.usageInvocationId` where required. It returns current verified
evidence or a coded refusal. No naked revision, identity or ownership field from request JSON is proof, and handler
self-report is never used as the usage proof. Sources with no supplied or defaulted authority-bound param need no extra
authority call: their existing checkpoints simply carry the exact request values.

The v2 manifest schema declares required source classification, category, operations and cost, strict scope
descriptors and param bindings. `compileReadPolicySource` consumes those manifest declarations directly. A bare scope
key is the truthful shorthand for an exact, non-independent, non-dynamic set, whose `describe` is the scope sentence,
with no invented cardinality or default; an object descriptor publishes its assertions and unknown fields are refused.
A source without a declared scope accepts whole-source consent only. A param publishes `binding` as `scope` (naming a
declared scope key), `trusted` (only with `relative: true` or `me: true`, and implied only by those annotations), or
`authority` (requiring a host-verified capability and an exact `authorisedParams` name/value proof whenever the param
is supplied or defaulted); an unbound param is refused by manifest validation and by the compiler. A missing,
inherited, malformed or ambiguous binding fails closed. Changing exactness, cardinality, default, description, suggest,
or a binding kind/key/capability changes `manifestHash` and `consentHash` and requires fresh consent.

### Cache authority vs result freshness

C2 requires a live authority check on every cache hit and again before delivery: `sourceReader` echoes the matching
`cacheKey` from the broker and `verifyCachedRead` rechecks the partition key and calls the host authority resolver at
the cache checkpoint, just as it does at preflight, dispatch, cursor and delivery. A cache entry bound to another
binding, selection, resolved request, viewer, account, tenant, credential, identity or destination is refused, and a
revoked, expired, narrowed or destination-changed grant is refused on the hit. C2 does not prescribe a universal cache
TTL: the contract defines authority freshness for every hit, while result freshness (how old a cached answer may be)
is a host/provider cache policy, recorded or bounded by the host when it serves a result (`asOf`/`cached` on a broker
answer). Live authority is therefore required regardless of any cache TTL; a longer or shorter TTL never substitutes
for the per-hit authority check.

Shared positive and negative vectors live in
[`fixtures/v2/reads/scope-vectors.json`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/fixtures/v2/reads/scope-vectors.json),
[`fixtures/v2/reads/authority-vectors.json`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/fixtures/v2/reads/authority-vectors.json) and
[`fixtures/v2/reads/metering-vectors.json`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/fixtures/v2/reads/metering-vectors.json). They cover canonical
selection bytes and digests, pass and fail selection cases, dynamic and opaque filters, params including exact
`authorisedParams` proofs for supplied and defaulted authority-bound selectors, privacy, authority
evidence, destinations, expected checkpoint bindings, cursor binding hashes, source cost declarations, host cost
bounds and ceilings, and measured usage acceptance and refusal. Manifest cost validation cases are also in
[`fixtures/v2/validation.json`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/fixtures/v2/validation.json).

## Limits

The module decides policy over the values the host adapter returns. It does not perform network calls, verify
cryptographic issuer tokens, read provider data, execute actions or own durable execution records. The host must
authenticate the evidence resolver, verify exact totals for concurrent or batched provider calls, and actually enforce
the bound, current ceiling and measured usage it returns; this module refuses missing, mismatched or unconvertible
values but does not hold a budget itself. Currency is USD only: a count-only charge from a `metered` source without
declared priced units needs an explicit host USD bound and host-authenticated exact USD usage, and is never guessed or
treated as free. Paid detail reads and probes are refused because they have no authenticated cost and measured usage
route; action spending and read-class commit execution remain separate. Provider success and real host integration
still require host tests. An absent scope descriptor cannot be bypassed with a restricted grant. A policy refusal
never triggers a fallback.

## Example

```js
import { beginReadPolicy, verifyReadAt } from "@we-the-rebel-alliance/plugin-contract/read-policy"
```

Use `beginReadPolicy` for preflight, `verifyReadAt` at dispatch, cache, delivery or cursor checkpoints,
`verifyCachedRead` for a cached result, `verifyCursorCommit` before advancing a cursor and `verifyDirectIngest` for a
direct page. `read` and `sourceReader` always call the same policy through the required host and request attachments.

## Exports

| Export | Does |
|---|---|
| `READ_POLICY_VERSION`, `READ_POLICY_CURSOR_VERSION`, `READ_POLICY_CACHE_VERSION` | the frozen policy, cursor and cache partition versions |
| `PolicyResult` | a checked policy value, or a read failure in the contract's sentence form |
| `ReadPolicySource`, `ReadPolicyScope`, `ReadPolicyScopeKey`, `ReadPolicyParam`, `ReadPolicyParamBinding` | the frozen v2 source, scope descriptor and param binding shapes |
| `ReadPolicySelection`, `ReadPolicyDestination`, `ReadVerifiedIdentity`, `ReadAuthorityBinding`, `ReadAuthorityExpectation` | selection, destination authority, verified identity and host evidence shapes |
| `ReadCostUnitCount`, `ReadCostAmount`, `ReadCostAuthority`, `ReadCostUsage`, `ReadAuthenticatedUsage`, `ReadMeasuredUsage` | measured unit counts, host bound/ceiling amounts, normalised exact USD micros, host-authenticated invocation usage proof and self-reported usage shapes |
| `ReadAuthorityHost`, `ReadAuthorityQuery`, `ReadAuthorityResult`, `ReadPolicyCheckpoint` | the host authority adapter, its query and answer, and the checkpoint names |
| `ReadPolicyHost` | the trusted server-side host policy attachment: authority resolver and optional exact-restatement source metadata |
| `ReadPolicyRequest`, `ReadPolicyAttachment`, `ReadPolicyPlan` | preflight input, the request policy attachment, and the plan later checkpoints recheck |
| `ReadPolicyManifestSource`, `ReadPolicyCompileMetadata` | the installed manifest source shape and the compatibility metadata slot that may only restate it |
| `ReadCursorBinding`, `ReadCursorRecord`, `CursorCommitRequest`, `DirectIngestRequest` | cursor binding and record shapes, cursor commit input and direct ingest input |
| `sourceIsPersonal` | true unless the source is explicitly classified non-personal; missing or invalid classification stays personal |
| `compileReadPolicySource` | compile an installed manifest source's declared scope descriptors and param bindings; bare keys become exact non-independent sets, and metadata cannot widen them |
| `sourcePolicyProblems` | every reason a frozen source declaration is invalid; empty when valid |
| `resolveSelection` | resolve and canonicalise a request selection against its grant and descriptor |
| `canonicalSelectionJson`, `selectionDigest` | canonical selection JSON bytes and their `sha256:` digest |
| `resolveReadPolicyParams` | resolve read-time params through trusted host context and enforce param bindings |
| `checkAuthorityEvidence` | check one host evidence snapshot against a query, source classification, destination, expiry and expected checkpoint binding |
| `beginReadPolicy` | preflight a read and return a plan, or a refusal |
| `verifyReadUsage` | check host-authenticated `{ invocationId, usd_micros }` usage for the plan's invocation and bounds; self-reported JSON is refused; free plans need none |
| `verifyReadAt` | recheck current authority and, on paid cache, delivery and cursor checkpoints, host-authenticated usage against the plan |
| `verifyCachedRead` | verify a cached result's cost-partitioned key, current authority and host-authenticated usage before serving it |
| `cursorBindingOf`, `cursorBindingHash`, `createCursorRecord`, `checkCursorRecord` | derive a cursor binding, its hash, a stored record and check a record against the current binding and time |
| `verifyCursorCommit` | verify expected prior cursor, next cursor and active authority before advancing a cursor |
| `verifyDirectIngest` | verify host provenance and active binding before accepting a direct page |
