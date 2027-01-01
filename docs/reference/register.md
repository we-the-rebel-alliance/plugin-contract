# `register`

`register` writes a plugin's doors once (contract §9). A plugin's `src/index.ts` is:

```ts
import { Plugin } from "@opencode/plugin"
import { assertHost, register } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest } from "./manifest.ts"
import { handlers } from "./handlers/index.ts"

export default Plugin.define({
  id: manifest.plugin.name,
  async setup(ctx) {
    assertHost(ctx, manifest)
    const registration = await register(ctx, manifest, handlers)
    return () => registration.dispose()
  },
})
```

The returned registration carries the typed writer as `registration.bus`, and every handler call carries the same writer
as `call.bus` (§10), so a plugin needs no flag, no mutable placeholder and no second registration. Only the events the
manifest declares are registered; emitting an undeclared one answers `unavailable`. The registration's raw events
emitter stays inside `register`: `registration.bus` and `call.bus` are the only writers a plugin reaches.
A plugin never calls `ctx.rpc.register` itself, never adds a tool itself, and never evaluates a permission rule itself.

## The host gate

The plugin journal tracks its owning process identity, so opening another folder or window in the same process leaves a live
plan or dispatch alone; `recover` fences only a record whose owning process is gone. `assertHost(ctx, manifest)` checks that the required registration APIs exist on `ctx` and returns the truthful
`HostTestStatus` (`{ version, range, testedOn, tested, note? }`). A release outside `manifest.plugin.host.tested` is
not refused: the plugin starts and `hostTestStatus` gives `tested: false` with a plain warning note, which `statusAnswer`
includes as `host.note`. Only a missing required API refuses, with `UNAVAILABLE` naming every missing API; there is no
override option. Call it first in `setup`, before registering anything. `hostInRange` remains the exact supported-release
predicate (`2.6.7` stays the beta evaluation and release target, and `tested` stays empty until binary proof).

## The handler table

One handler per declared method, by the method's name:

```ts
const handlers = {
  events_list: {
    description: "List the messages in a channel.",
    input: { type: "object", properties: { channel: { type: "string" } }, required: ["channel"], additionalProperties: false },
    output: { type: "object", additionalProperties: true },
    async run(input, call) {
      return provider.list({ channel: input.channel, account: call.account, signal: call.signal })
    },
  },
}
```

| Field | Meaning |
|---|---|
| `description` | The agent tool's description. |
| `input` | The method's own JSON Schema object, without `account`. The register adds the account selector. |
| `output` | The answer's JSON Schema. A `plans` method answers `{ method, … }`; the register mints the `planId` and the door publishes `PLAN_OUTPUT`. It may also answer `secret`, which is kept in memory only and reaches the commit as `call.secret` ([how](execution.md#hand-a-secret-from-the-preview-to-the-commit)). |
| `run(input, call)` | The work. `call` carries the session, agent, message id, call id, signal, progress, resolved `account`, `principal`, `bus`, `unguardedAgents()`, door, and (once, on a commit whose preview returned `secret`) `secret`. |

## Where plans are stored

`register` keeps plans in `opencode/plugin-data/<name>/execution.sqlite` inside the data folder (`$XDG_DATA_HOME`,
otherwise `~/.local/share`). [Retention and deletion](execution.md#retention-and-deletion) says what the file holds and
for how long, how a preview hands a secret to its commit, and how to mark a secret input with `writeOnly: true`.

## Host-asserted principal

`ctx.principal` is supplied by the host and is never settable by a plugin. It carries `actor`, optional `agent`
(`agt_…`), `onBehalfOf` (asker person on person-initiated agent calls; absent or `null` on person and agent-initiated
calls), `owner` (account or org context), paired `project`/`projectRole`, grant bindings (`grantId`/`grantRev` or
`grants`), `claimsVersion`, optional `session`/`turn`/`ask` trace ids and `org`/`plan`/`app`/`host`. Audit, cost and
telemetry fields derive strictly from it; a person actor carrying `onBehalfOf`, a mismatched agent id, project without
a role, an invalid role or combined grant forms is refused with `OPTIONS_INVALID`. Wiring keys for any principal,
payer, claim or grant field are refused with `OPTIONS_INVALID`. See [credentials](credentials.md#host-asserted-principal)
for the derivation table. `accounts.attribution.kind: "on_behalf_of"` accepts asker `onBehalfOf` or a person actor and
fails closed with `NEEDS_SIGN_IN` for agent-initiated calls.

A method's `capabilities.methods` entry may also carry the handler's `description` and the live tool's full `input`
schema: `account` for a method that takes one, and `{ planId }` for a commit. Conformance (`T1.methods`) checks them
against the tool the register builds. A pass-through MCP row describes the vendor's tool, which T1 does not load, so its
values are the plugin's own claim; `mcp:*` carries neither field.

`register` refuses a declared method with no handler, a handler the manifest does not declare, and a handler for a
pass-through MCP method (`mcp:*` or concrete `mcp:<tool>`). The handler table is read by own entries only: inherited
prototype properties never satisfy a handler, and a legitimate own entry named `constructor` still works. A pass-through
MCP method is declared in `methods` for its class and access rule; the
vendor's server owns its tool, so this module does not register or proxy it. Its tool name keeps the vendor's case,
so the action is `<server>_getJiraIssue`, not a lowercased rewrite.

A handler needs no state of its own. `call.bus` is the writer from the one RPC registration, and
`call.unguardedAgents()` asks the host for the agents whose own rules are wider than a generated rule; it answers
`{ ok: true, agents }` or `{ ok: false, error }` and never throws, so a status handler passes the result straight to
`statusAnswer`. A handler gets no access registration: nothing on the call can change the rules. Status reads its agent
answer from the call, so nothing is written after `register` returns.

## Doors 1 to 3

| Door | Registration | Permission action |
|---|---|---|
| 1 Agent tool | `ctx.tool.transform`, namespace `<name>`, one tool `<method>` | `<name>.<method>` |
| 2 Code Mode and automations | the same tool, `tools.<name>.<method>` | `<name>.<method>` |
| 3 RPC | one `ctx.rpc.register`, id `<name>`, method `<method>` | `<name>.<method>`, capped by `access` |

The tool's effective name in OpenCode is `<name>_<method>` (dots in a namespace become underscores); the namespace line
is the manifest's `plugin.summary`, which T0 keeps within 400 characters. A `pinned: true` method sets Code Mode's
`pinned` flag; no method is pinned by default.

`pinned: true` is the only Code Mode flag a method may set (`Tool.Options.codemode`, `@opencode/schema/dist/tool.d.ts`).
No method is pinned by default.

## RPC

```http
POST /api/rpc/<name>/<method>
{ "sessionID": "<session>", "input": <the method's input> }
```

The call runs as the session and agent it names, under the agent's rules followed by the session's (the order OpenCode
uses). The envelope is strict: an unknown key is `rpc.invalid_input`, not silently dropped.

Every call passes one gate, `ctx.permission.assert`, once (OpenCode 2.6.7 `PermissionDomain.assert`,
`@opencode/plugin/dist/promise/permission.d.ts`). A tool's `permission` option only hides a fully denied tool and
`tool.add` adds no ask, so the register calls the gate itself for every door. Under the default `access: "all"`, every
non-denied method runs without forcing a prompt, and the person adds OpenCode permission rules (or sets `options.access`
to `"ask-changes"` or `"read-only"`) only when they want prompts or denials. A method whose `effect` is `deny` is
refused with `PERMISSION_DENIED` before the gate on every door, even in a session that allows it; under `read-only` a
mutating call (including a `commits` method whose class is `read`) is refused even with a grant; under `ask-changes`,
mutating calls force a fresh ask with `metadata: { required: true, input }` and no `save`. Whenever a user-supplied
rule or `ask-changes` prompts, RPC asks never save (an answer applies to that one call) and tool asks save only
`<account>:*`. A call's `signal` cancels a pending ask: the gate rejects the request it opened (found by the call's
source id, which every RPC ask carries) so nothing stays on the person's screen, refuses at once, and a commit releases
its plan instead of holding it until expiry.

When the host supplies `authenticateInvocation(request)` through the capability factory below, the register uses only
the returned session, agent and consumer; caller JSON `sessionID` and `consumer` are untrusted claims and are checked
against the authenticated values, and bad or mismatched metadata refuses with `PERMISSION_DENIED`. On stock OpenCode,
where no authenticator exists, RPC runs in the session named by the call and evaluates the session's permission rules
through `ctx.permission.assert`. When a host supplies a signed action grant in the envelope, the register verifies it
strictly and refuses any invalid, expired, mismatched or replayed grant.

A mutating method over RPC (any non-`read` class and any `commits` method, even one classed `read`) needs one of
contract §8's two confirmations (LD-5):

- a permission ask: a rule resolves to `ask`, the gate prompts; a client answers and the call proceeds or is refused;
  or
- a host-signed action grant in the envelope, with the consumer it was issued to:

  ```json
  { "sessionID": "<session>", "input": { "planId": "<id>" }, "grant": "<compact token>", "consumer": "<consumer>" }
  ```

  The register verifies it with `verifyGrantProof` (`./grant`): audience, authenticated consumer, capability
  `<name>.<method>`, the action the method commits, account, manifest hash, exact input digest, time window and `cfm`.
  Single use and execution intent are then recorded atomically in the durable execution journal (see
  [execution](execution.md)); a verified token cannot dispatch twice, and a consumed token stays spent. Direct
  grant-bearing dispatch of a spending action without a plan is refused with `PERMISSION_DENIED`; a direct non-read
  RPC method without a grant runs only after a fresh permission ask (an `allow` rule cannot skip it and a denial stops
  it), a missing grant verifier returns `GRANT_INVALID`, and non-spending direct grants require host execution
  authority and a stable operation id. A direct read grant
  (optional or confirmation-sensitive read) hashes the actual input envelope, including optional `account` and
  `intent`, while the handler still receives its schema input without those selectors. Its durable key uses the
  host-authenticated stable operation id plus immutable caller/request identity, never mutable expiry or just the
  input; exact input/targets binding is checked, changed bindings or duplicate uncertain outcomes refuse, distinct
  operations need distinct ids, and a fresh grant for the same operation replays the stored result across expiry
  renewals without re-dispatch.

Every forced question (an `effect: "ask"` read, a `send`, `share`, `delete`, `admin` or `export` method, a spending
method, a mutating method under `access: ask-changes`, and every RPC change) carries
`metadata: { required: true, input: <concise bounded redacted summary> }` so OpenCode's auto-accept waits for the person,
and passes no `save` so it never offers a saved answer. The summary strips direction marks and other invisible
characters from field names and text values, places `account` and destination fields (such as `to`, `recipient`,
`channel`, `url`, `repo`, `path`, `id` and compound names ending in one of those words or `<destination>Name`) first in
caller order, keeps up to 24 fields (naming omitted fields in `more`), shows the beginning, the omitted character count
out of total length, where to read the full text (`full text in call input` or `full text in plan preview`), and the end
of shortened text while redacting secrets in both scanned ends, and includes a bounded summary of `plan.output` on
commits whose plan has no `changes` and no `reaches`. A change over RPC asks fresh in the session named by the call even when the session has an allow rule; a saved
"Always allow" from a tool door never confirms an RPC write. The register forces a fresh one-call ask through the
`evaluate` hook, matching both the call id and the session/action/resource scope so Code Mode's rewritten outer source
id cannot skip it; a valid grant is the other confirmation. A tool door saves only `<account>:*` for its own method
action, never a project-wide `*`.

Every action commit carrying a grant, including an optional-confirmation read, enters the grant verifier under its
method's rule; the grant is never ignored on the read path. A method with `effect: deny` is refused before any
approval, grant or dispatch on every route. The plugin passes the verifier's grant wiring to `register` as its fourth
argument, while the trusted host loader controls the actual registration callback through a private registrar closure
created in the plugin bundle's own copy (see [execution](execution.md#host-owned-installation-across-many-plugins)):

```ts
// Host coordinator / trusted loader, in each loaded copy of the plugin's contract module, controls the registration callback:
import { createHostExecution, openExecutionJournal } from "@we-the-rebel-alliance/plugin-contract/execution"
import { createHostRegistration } from "@we-the-rebel-alliance/plugin-contract/register"

const journal = openExecutionJournal({ path: "/var/lib/plugin-contract/execution.sqlite" })
const hostExecution = createHostExecution({
  journal,
  async authorize(request) {
    // Fresh server-side authority for request.sessionID / request.consumer / request.account and
    // request.input (frozen actual input) / request.planId (when present):
    // real principal, credential, non-access policyVersion, authority, authorityExpiresAt (epoch ms),
    // non-empty immutable targets, stable authenticated operationId distinct from grant/session and, for a spending
    // action, exact maxCostUsdMicros (whole USD micros).
    // Return undefined to refuse. Do not read these from plugin options or caller input.
    return grantFor(request)
  },
  // Spending actions also need the trusted independent host measurement capability here:
  // measurementAvailable(request) for exact preflight availability and measure(request) for one complete
  // measurement bound to the exact execution, plan, binding, approved bound and ceiling.
})
// The trusted loader controls the actual registration callback: it resolves the same module copy the plugin bundle
// imports and calls that copy's registrar with the plugin's context, manifest and handlers. There is no install(ctx).
// For a two-copy bundle, call the plugin copy's factory with the host's capability (a plain provider/callback object
// crosses copies); do not put a token or provider on ctx or globalThis:
const registrar = createHostRegistration({
  execution: hostExecution,
  authenticateInvocation(request) {
    // Resolve from authenticated transport/session state, not from request.claimedSessionID/claimedConsumer.
    return authenticatedInvocationFor(request)
  },
})
const registration = await registrar.register(ctx, manifest, handlers, {
  grant: {
    keys: { keys: { host_2026_11: publicKeyPem } },
    audience: "@we-the-rebel-alliance/slack-plugin",
  },
})
```

RPC invocation metadata is host-authenticated before any permission check: the resolved `messageID` from
`authenticateInvocation` (falling back to `msg_rpc` only when the host omits it) is used consistently for the host
principal resolver, permission assertions and their approval source, execution authorization and the handler's call
context. A host execution grant carrying explicit `revoked: true` is refused before preview, commit or direct dispatch
and on the post-approval finalization recheck; a journal persistence throw while recording a dispatched outcome still
returns the bounded reconciliation-only refusal with no retry instruction and preserves the durable dispatched marker.

The capability is never placed in `options`, register wiring, an environment variable, a public symbol or a context
property. `createHostRegistration` is bundle-specific: it closes over the capability privately and performs the actual
registration callback itself. There is no public first-installer method on a context; public `register` never consults
the context for authority, so a fresh context cannot self-elevate and ordinary plugin imports of public `register`
refuse protected execution/RPC calls. A stock OpenCode loader does not provide a trusted capability callback (and has no
authenticated RPC invocation metadata), so stock-host action/RPC routes fail closed; a managed host loader that controls
plugin registration can call the registrar in each loaded copy (including two bundled copies of this library) with the
same host-controlled capability object, whose journal/authorizer methods work across copies. One provider and one
journal are shared by every registered plugin and the host action adapter. When the execution capability is present,
`register` uses its journal and refuses a plugin-supplied `execution.journal` or `execution.path` that differs with
`OPTIONS_INVALID`; without an execution capability every preview, commit and grant-bearing read fails closed with
`PERMISSION_DENIED` before the handler runs (plain reads that create no execution still work). The provider must return
a real principal, credential, policy revision, authority with absolute expiry, immutable non-empty targets and a
host-authenticated stable operation id distinct from the grant/session for direct executions; any weaker or null field
is refused, and authorization is rechecked after approval before dispatch. `executeAct` also passes frozen actual input
and planId to its authenticator and rechecks after approval.

An app's commit may carry that grant: `act` previews with the action's `plans: true` method and commits with exactly
`{ planId }` plus the optional host-signed token for the commit method and that input; without a token on stock
OpenCode the plugin's forced question in the commit session is the confirmation. A plugin never calls `verifyGrant` itself;
`register` verifies the envelope's grant whenever the fourth argument wires the keys and audience; single use is recorded in the durable execution journal. When the host adapter shares the journal, the registered plugin's preview
creates the plan as its durable owner (`"door"`), the adapter joins that exact plan without a duplicate insert, and the
adapter's commit delegates to the plugin door rather than reserving or claiming twice. A plan owned by another
execution route is refused by the plugin commit.

## Input, account and output

The register resolves the account through the `accounts` module before the handler runs:

- `accounts: "optional"` methods take `account` in their input. With one account it may be left out; with more than one,
  leaving it out is `ACCOUNT_REQUIRED`, whose next step lists the aliases. An unknown alias is `ACCOUNT_UNKNOWN`.
- `accounts: "none"` methods refuse an `account` field with `INPUT_INVALID`.
- The handler receives the resolved alias as `call.account`, and the input without the selector.

The input is checked against the handler's schema (`INPUT_INVALID`), the answer against its output schema
(`SCHEMA_VIOLATION`). A plan method's own `secret` is extracted from the protected answer property before normalisation,
including a non-enumerable secret and custom `toJSON()`, so it reaches the commit and public secret echoes are refused
before validation failures or journal persistence; an opted-in direct answer is materialised once as full normalised
JSON for both privacy checking and validation. A handler's answer, for a plan method as for any other, is normalised to
JSON semantics before validation: undefined object properties are omitted, undefined array entries become null, a top-level undefined
becomes null, and a value JSON cannot carry is `SCHEMA_VIOLATION`. A schema with `additionalProperties: false` also
refuses an unknown key. After a second consecutive
`INPUT_INVALID` on the same `(session, method)`, `register` appends a concise `Next step` nudge; it names the shared
`report_friction` tool only when the host's tool list (`ctx.tool.list`) exposes it, and otherwise says to report the
friction to the plugin's maintainers without naming a tool the host may not have (#207). `PERMISSION_DENIED` never
receives any friction nudge. The refused-call telemetry records only `unknown_key_count`, never undeclared key names
(#206).
A method declared `intent: true` adds an optional `intent` string to its input schema and records it strictly in the
`content` class of `plugin.*@1` telemetry. A plugin reuses the
package's output schemas instead of copying them: `STATUS_SCHEMA` from `accounts` for `status`, `PAGE_SCHEMA`
and `LIST_OPTIONS_SCHEMA` from `events` for an events source's `events_list` and its `list_*` scope suggest, and
`PROBE_SCHEMA` for any plugin's `probe` (its `source` is optional, so a plugin with no source uses it too).

A handler may answer `{ content: string, metadata?: object }` when the agent should read hand-written text rather than
the JSON of a value. The tool shows `content` as its text and keeps `metadata` as the tool's metadata, so a host or a
view can read it. The answer is still checked against the method's output schema, and the tool's `output` stays the
whole answer. Only that exact shape is recognised: `content` alone, or `content` and `metadata`, with no other key, and
`metadata`, when it is not undefined, is an object. Every other answer keeps the default text: itself when it is a
string, its JSON otherwise. Over RPC the method answers the same object unchanged.

A `plans: true` method answers the committing `method` and §8's preview fields it carries (`output`, `reaches`,
`changes`, `cost`, `trust`), and any private plan data; it must not answer a `planId` (`PLAN_INVALID`). The register
mints the `planId` itself with 128 random bits as base64url, copies the handler's full answer with `structuredClone`
(so neither the handler nor the public answer can change the stored plan), and publishes only
`{ planId, method, output?, reaches?, changes?, cost?, trust? }`. It never reuses a live id. A stored plan is at most
`PLAN_MAX_BYTES` (64 KB of JSON); an answer a copy cannot carry, or one over the cap, is `PLAN_INVALID` with a next step.
For a spending action, the preview must answer a finite exact positive or zero monetary upper bound in `cost` in whole
USD micros (`{ usd_micros: <non-negative integer> }` or exact `usd` that scales to whole micros); a missing, malformed
or over-ceiling bound is refused before a plan is recorded. The trusted host execution provider must also supply
independent measurement via `measure` and may supply `measurementAvailable`; missing capability or unavailable preflight
measurement refuses before dispatch. The measurement must bind to the exact execution, plan, binding, approved preview
bound, ceiling, attempt and epoch, be complete and exactly total its unique call measurements, and stay within both
bounds. Handler-reported `usage` or `cost` is untrusted data and never authority; top-level `usage` is stripped after
JSON normalization from stored, status, replay and public action output, including legacy rows and `toJSON` or own
`__proto__` payloads, while nested `output.usage` remains provider payload. Missing, incomplete, ambiguous, stale or
mismatched measurement, a non-JSON result, or over-bound measurement records `uncertain`, never `succeeded`, and no
automatic retry runs. Pre-dispatch errors after claim use the fenced non-dispatch failure path; completion and fail
errors are guarded and surfaced deterministically. A direct grant-bearing call to a method linked to a spending action
is refused before the handler.

**Put everything the commit will write into the preview fields the person sees.** `output`, `reaches`, `changes`,
`cost` and `trust` are the confirmation; private plan data is only for what the preview cannot show, such as an opaque
handle the provider issued. The commit must not trust anything the person did not see: a value the person could not
review must not change what the commit writes.

A `commits: "<plan>"` method accepts exactly `{ planId }` from that plan, with no `account`, and receives the plan
handler's full answer as `call.plan`; its answer is checked against the handler's own output schema, and an app's `act`
expects `{ output, trust }` and checks `output` against the action's `output`. The register stores each
plan's account, logical binding, preview digest and expiry (15 minutes, capped by the bound authority) in the durable
execution journal: a commit runs as that account under a fresh authenticated session and principal, and its permission
gate names that account. A changed principal, consumer, account, target, policy or revoked authority requires a new
preview. A `planId` commits through the method its plan named; a repeated commit of a completed `planId` returns the
first stored result idempotently without re-executing, and after a reload the tombstone or stored result stays durable
through the retention window. An in-flight or failed plan is `PLAN_USED`; an uncertain outcome is never retried or
replaced automatically and stays `PLAN_USED` for further commits. A commit reserves the plan before its permission ask
or grant check; a refusal before dispatch releases the reservation, and the handler's start consumes it. A stale
reservation after restart fails without an effect; a started dispatch with no recorded completion becomes `uncertain`.
Once dispatch started, a definitive `dispatched: false` option alone can never clear or downgrade the durable dispatched
marker; the record is always `uncertain`. Only an explicit `nothingWritten: true` mark on the thrown refusal lets a
dispatched call end as `failed` (with its own screened, bounded code, text and next step, and never a second run of the
same plan id). Without that mark, a post-dispatch contract refusal other than `UNAVAILABLE` returns its screened,
bounded code, reason and next step while marking the plan `uncertain`, and `UNAVAILABLE` and unknown post-dispatch
errors return the reconciliation sentence followed by the screened, bounded reason and `RECONCILIATION_NEXT`. The
persisted failure is redacted and bounded, and the plan is never retried automatically. If journal persistence itself
throws while recording the result or failure, every door still returns that bounded reconciliation-only refusal without
retry and leaves the durable dispatched marker for recovery; explicit revocation during the post-approval finalization
recheck refuses before dispatch and releases the reservation. A grant for a commit must
name the plan's account; another account is `ACCOUNT_MISMATCH`. The handler's own input schema is not used for a
commit.

For a direct read execution approved by a grant, the durable lookup uses the host-authenticated stable operation id
plus immutable caller/request identity, not mutable expiry or just the input. Exact input, targets, policy, authority,
credential and caller identity bind the record: reusing the operation id with changed bindings or input/targets is
refused, a revoked binding refuses before new dispatch or successful replay without spending a grant, an uncertain
outcome is never retried or replaced, and a fresh grant for the same operation replays its stored result across
authority/credential expiry renewals. Repeating a direct claim for an executing dispatched or uncertain operation,
even with its original grant, returns `PLAN_USED` with non-retry reconciliation guidance and no fresh-grant advice;
current caller, authority, target, credential, expiry and revocation checks still apply, and another principal sees
only `PERMISSION_DENIED` without operation state or evidence. Planned executing or uncertain commits return the same
reconciliation guidance through tools, RPC and the host adapter. Distinct intentionally approved identical operations need distinct authenticated
operation ids; a missing operation id or one equal to the grant jti/session is refused. On upgrade, legacy direct
records without an operation id are never matched to a new operation; unresolved or completed legacy attempts refuse a
matching new direct dispatch, and existing rows recover honestly from their durable dispatched marker.

For a grantless direct write, a method declared `class: "write"` with neither `plans` nor `commits` may opt in with `operationIdField` naming one optional bounded non-empty string input property. A call that supplies that field carries a stable caller operation id; when it is absent, or the method did not opt in, the call stays keyless and gets a fresh `direct:<random>` record. The caller key never changes the consumer, principal, account, method or authority, and every access, permission ask and denial gate still runs before the journal claim, including on a retry that will replay. With host execution authority the journal identity is derived from the trusted host stable operation id together with the caller key; with `plugin-local` authority the journal identity is an opaque, domain-separated digest derived from the caller key using the contract's digest helper, never the raw caller key, and the full binding scope still scopes it. The caller key is not written into `operation_id`, `intent_json` or recorded failures. The same identity replays a stored succeeded result after restart, refuses an executing or uncertain operation with `PLAN_USED` and reconciliation guidance without dispatch, refuses changed input, observation, authority or targets with `PLAN_INVALID`, refuses changed method or another caller scope with `PERMISSION_DENIED`, and serialises concurrent retries so exactly one caller dispatches. A distinct operation id with identical input dispatches again, and a `writeOnly` input whose keyed digest cannot be compared after restart refuses conservatively with `PLAN_USED`. Prior plugin-local direct records written with a raw caller key are matched through deterministic old and current plan identities and raw or opaque operation matches in both the operation column and `intent_json.operation_id` without redispatch; normal completed legacy successes replay and executing, uncertain or failed legacy attempts remain refused. The plan, operation and intent identity must agree and all redundant intent fields, explicit grant marker and creation timestamp must match canonically; mutated, duplicate, null-first or whitespace-hidden keys, escaped, reordered, noncanonical, missing, invalid, malformed, ambiguous or otherwise inconsistent evidence refuses without dispatch or disclosure. Surviving root identity evidence is recovered conservatively despite overflowing non-identity numbers such as `1e999`, malformed/deep non-identity data, escaped structure, trailing text or a missing final brace, while the damaged evidence itself still refuses rather than replaying as success. The plugin-local caller key is private in free-form output values and computed property names at any nesting depth, checked before schema-validation errors are formed against the single materialised normalised full answer (including reserved `usage`, `toJSON()` output and throwing or changing accessors), and in handler refusal fields including shortfall sign-in keys and arrays, recorded failures and stored replay results, while declared structural keys, invariant fields and prescribed advice stay valid.

A plugin may pass canonical JSON binding context for its direct writes as `wiring.bindingContext`, either a plain JSON object or a function of `{ method, input, account, consumer, sessionID, agent, messageID, door }` returning one (a returned Promise is awaited), or on an individual handler as `bindingContext`. The value must be a plain JSON object before canonicalisation: a Promise, Date or other class instance, cycle, undefined, symbol, bigint or non-finite number is refused with `OPTIONS_INVALID` before dispatch, so distinct async contexts cannot collapse to one digest; a declared reader that returns or resolves to undefined refuses unavailable context with `UNAVAILABLE` instead of dispatching. The contract stores only the digest of that context in the direct operation record and never the raw display strings, screenshot data or sensitive typed text. A changed context on the same operation id refuses with `PLAN_INVALID` before dispatch.

For the opted-in direct write path only, an answer that repeats a `writeOnly` input value, including a value matched through `patternProperties`, recursive `$ref` paths, array `items` or `contains` forms or a short embedded substring, is refused with `SCHEMA_VIOLATION` before it is returned, stored or replayed. Handler failure fields (`what`, `next`, `account` and `shortfall`) carrying such a value are sanitised before storage or display while preserving the refusal code, safe library-authored advice and authority metadata. Output echo detection reads the output schema against the actual value: structural keys and `enum` or `const` scalar invariants from applicable or universal constraints are not private echoes, while inactive or conditional branches are ignored and ambiguous branches, boolean branches, unknown conditions, `contains` schemas and non-prefix array items get no speculative exemptions; only a proven applicable unambiguous branch grants them. A declared boolean, number or integer type alone is not an invariant, so a private numeric or boolean value is still checked; free-form strings, undeclared or computed keys, nested shapes and private object keys from `writeOnly` objects are checked and never persisted. One-character typing with a standard `{ ok: true }` or typed-write result stays valid, while a computed key carrying the input text is refused. Other methods keep their existing writeOnly digest and output behaviour unchanged, so short private input values cannot rewrite ordinary outputs or prescribed decline advice. The manifest and handler schemas are limited to the conservative supported subset documented in [manifest](manifest.md) for a provably optional bounded public operation id; runtime invocation also enforces the declared length bounds.

An operation id is bound to its execution authority source and grant-required mode: a plugin-local success cannot be replayed as host, a signed success cannot be replayed grantlessly, and a signed replay still requires and consumes a fresh single-use grant. Mismatches refuse with `PLAN_INVALID` without replay, disclosure or grant spending.

The journal defaults to the host provider's shared journal when one is installed; in standalone mode it defaults to
`<data root>/opencode/plugin-data/<name>/execution.sqlite`. There is no in-memory fallback. Pass `execution.journal` or
`execution.path` only for standalone/durable storage without an installed provider (a mismatch with the provider journal
is `OPTIONS_INVALID`), and set `execution.recover` to control startup fencing; it defaults true for a journal the
register opens itself and false for a shared provider journal. A grant-backed claim binds its required receipt; dispatch
fails closed if the receipt is missing or expired, and pruning keeps a receipt still referenced by an active record
while never pruning an unresolved `uncertain` record by age. Status requires the bound credential and actor,
credential and authority expiries to match and checks a fresh current clock on every path, including after dispatch; an
expired binding withholds the result. A handler failure is redacted before it is persisted to the journal, and status
returns only bounded failure fields (code at most 64 bytes, reason and next step at most 160 characters).

A method with `effect: deny` is refused before any approval, grant or dispatch on every door, including tool, Code
Mode and the host adapter. A non-read RPC method without a plan (`commits`) is refused with `PERMISSION_DENIED` before
any gate, ask or grant verifier: it needs a preview and planned commit. Agent tool and Code Mode direct non-read
writes without a plan are refused before any gate; the legitimate path through those doors is a preview and planned
commit. Direct read grants remain valid and use the actual input envelope (including optional `account` and `intent`)
for the grant digest and durable caller/request key. A read-class commit, every action commit (even when carried on an optional-confirmation read) and a metered or
billed source read are confirmation-sensitive independently of any local action or preview shortcut: an allow rule
never suffices, an `effect: ask` method asks freshly even on a preview, local effects never weaken a send/delete/write
class or commit rule, and a local action grant still requires confirmation according to its method class and effect
rules. Every action commit carrying a grant is verified under its action rule on RPC. A refused direct mutation runs no
handler and spends no token. Host brokers and raw pass-through MCP tools are not run by this register; their host route
must enforce the same deny, confirmation and duplicate-dispatch rules explicitly.

## Permissions on operations

The one gate asks the method's action `<name>.<method>` on `<alias>:<operation>` for each declared operation, or on
`<alias>:*` when the method declares none. Pass-through MCP tools keep their own `<server>_<tool>` access rules, one
per alias, so a rule for `work` never reaches another alias's tools. A denied or rejected gate is
`PERMISSION_DENIED`.

## Vendor MCP tool guard

`register` installs one shared guard for every declared `mcp:<tool>` and `mcp:*` row, and every undeclared tool on the
plugin's own MCP servers, across every configured account alias (`serverOf`). It adds one
`ctx.permission.hook("evaluate", ...)` and one `ctx.tool.transform`, and never replaces `ctx.permission.hook` or patches
the host context.

- The plugin's `access` level is enforced on the vendor tools even against a user `allow *` rule. Under `read-only`
  every mutating MCP call is refused before it can run or ask. Under `ask-changes` every mutating MCP call asks afresh
  with `metadata: { required: true, input: <bounded redacted summary> }` and no `save`.
- A tool on the plugin's own MCP server that no declared `mcp:<tool>` or `mcp:*` row names follows the default rule:
  under `read-only` it is refused before it can run or ask; under `all` or `ask-changes` it forces a fresh question per
  call with `metadata: { required: true, input: <bounded redacted summary> }` and no `save`.
- A declared `effect: deny` row is enforced inside `evaluate` as `event.effect = "deny"` unconditionally, including a
  declared `mcp:*` row with `effect: "deny"`. A specific `mcp:<tool>` row overrides `mcp:*` for that tool.
- Under `access: all`, a non-action MCP tool whose class is `send`, `share`, `delete`, `admin` or `export`, or a
  non-`read` MCP tool whose operation spends money through a spending action or a metered or billed source, forces one
  fresh question per call through the tool transform: `metadata: { required: true, input: <bounded redacted summary> }`
  and no `save`. A vendor tool declared `read` follows the person's rules also when its source is metered; a plugin that
  wants a question there declares `effect: "ask"`. An ordinary `class: write` tool without a spending operation follows
  the person's rules; its manifest `effect: ask` keeps OpenCode's normal question with its `always` offer, and a user
  `allow *` lets it run. An explicit
  `effect: ask` on a read row still forces a fresh question.
- Every concurrent call receives its own forced question, including calls inside one Code Mode script. The guard
  reference-counts forced scopes per session, action and resources, and each call runs with its own fresh approved
  `call_<uuid>` id so the vendor tool's own internal assertion resolves without a second question. A declined question
  runs nothing for that call and does not block another call's question.
- An explicit local-machine plugin (`plugin.localMachine: true` in the manifest, or `localMachine: true` in register
  wiring) follows the person's rules for ordinary local work and `export`: `export`, `write` and read rows do not
  force. `send`, `share`, `delete`, `admin` and spending tools force a fresh question. The opt-in is never inferred from
  a missing `accounts` block, so accountless plugins such as memory and browse still force their `export` tools too. A
  wiring `localMachine: false` turns the opt-in off.
- An action-backed raw tool asks a fresh forced question every time (including when `localMachine` is true, and never
  offering a saved answer), instead of refusing outright. For a spending tool, the question metadata carries
  `cost: "price unknown"`. `read-only` access and `effect: "deny"` still refuse it. A commit's fresh inner `call_<uuid>`
  registered with `createMcpActionAllowance` still passes without a second question. Pass the allowance through `register`
  wiring as `mcpGuard` or `mcpAllowance`:

```ts
import { createMcpActionAllowance, register } from "@we-the-rebel-alliance/plugin-contract/register"

const allowance = createMcpActionAllowance({
  plugin: manifest.plugin.name,
  aliases: ["default", "work"],
  manifest,
  routes: {
    PostComment: "linear.comment",
  },
})
const registration = await register(ctx, manifest, handlers, { mcpGuard: allowance })
// Inside the commit, before calling the vendor tool through its executor:
const innerId = `call_${randomUUID()}`
const release = allowance.dispatch(innerId, "linear-work_PostComment")
try {
  await tool.execute(input, { ...call, id: innerId })
} finally {
  release()
}
```

A route value can be a guidance sentence or `{ plan, commit }`, as well as a manifest action id string when `manifest`
is supplied. `createMcpActionAllowance` records the allowance in a process-wide shared registry, so inner calls pass
across bundle copies; `register` wiring also accepts `mcpAllowance: allowance`, and `mcpGuard.actions` accepts the
allowance options directly.
- A plugin may pass `classifyMcpCall` on `register` wiring or inside `mcpGuard`:
  `(toolName: string, input: unknown) => MethodClass | { class?: MethodClass; forced?: boolean } | undefined`. The guard
  calls it per call in both the evaluate hook and the tool transform. A `read` classification runs without a forced
  question (normal OpenCode rules still apply); a forced classification asks once and then runs the original tool with a
  fresh approved call id. Browse uses this to make `tabs` list/new, `screenshot`, and `recording` status/stop reads,
  while `tabs` close, uploads, exports, deletions and `eval` ask once.
- While a plugin's own method handler is running, its method allowance scope covers an inner vendor MCP call only when
  it belongs to the same plugin, session and agent, the handler has not settled yet, and the vendor call does not spend.
  If a forced question ran for that very call of the method (never merely allowed by a rule or saved Always), the scope
  covers vendor `read` calls and calls of the method's own class only. Otherwise, the scope covers only vendor reads
  that the manifest does not force. Action-backed raw writes and spending calls still require the commit's explicit
  `createMcpActionAllowance` dispatch token.
- The same forced non-action tool also becomes `ask` inside `evaluate` when a raw `ctx.permission.assert` reaches it
  without the tool transform. On OpenCode 2.6.7 `PermissionEvaluation` has `sessionID`, optional `agent`, `action`,
  `resources`, optional `metadata`, optional `source`, `effect` and optional `message`. The guard can change `effect`
  and `message`, and can mutate an existing `metadata` object in place; it has no `save` field. The transform is
  therefore the path that supplies required metadata and suppresses `save` for every direct and Code Mode tool call.
  A raw assertion that passes no metadata requests no metadata, and a raw assertion that passes `save` keeps it.

The register's own method doors (`tools.ts`) apply the same access levels: `read-only` refuses every mutating method
before the gate; `ask-changes` forces a fresh question for every mutating method; under `all`, `send`, `share`,
`delete`, `admin`, `export` and spending methods force, as do declared plugin methods with `effect: ask` or a
non-`local` action commit effect. A free `plans: true` preview stays free unless it declares `effect: ask`. A raw
vendor `mcp:` `class: write` row with `effect: ask` follows the person's rules and keeps OpenCode's normal question with
`always`.

## Errors

Every failure reads `CODE: What happened. Next step: What to do.` (contract §12):

| Code | When |
|---|---|
| `INPUT_INVALID` | The input is not an object, breaks the handler's schema, or names an account a `none` method cannot take. |
| `SCHEMA_VIOLATION` | The answer breaks the handler's output schema. |
| `PLAN_INVALID` | A plan or commit does not carry the contract's shape, names the wrong committing method, or is unknown/expired. |
| `PLAN_USED` | The plan is already in flight or failed after starting. |
| `ACCOUNT_REQUIRED`, `ACCOUNT_UNKNOWN` | The account cannot be resolved through `accounts`. |
| `PERMISSION_DENIED` | A rule denies the call, an ask is rejected, or a non-read RPC call has no ask or grant. |
| `GRANT_INVALID` | A grant did not verify, for any reason the verifier publishes. |
| `NEEDS_SIGN_IN` | A handler reports a sign-in failure with the contract's own code. |
| `SCOPE_MISSING` | A handler reports a scope the account has not confirmed, with `account` and `shortfall`. |
| `UNAVAILABLE` | Any other handler failure, cut to one line and redacted. |

`register` maps a handler's own refusal (an error with `code`, `next` and `what`, or a `RegisterError`) to itself. A
code the table does not hold is `UNAVAILABLE`. A sign-in failure must use `NEEDS_SIGN_IN`; an older transport's
`AUTH_REQUIRED` is not a contract code and is reported as `UNAVAILABLE`. When a commit handler confirms that the service
refused without writing anything, it passes `{ nothingWritten: true }` to `refusal(code, what, next, { nothingWritten: true })`
(or sets `nothingWritten: true` on the thrown refusal or error). The caller receives the refusal's own code, redacted
text and next step (including for `UNAVAILABLE`), the plan ends as `failed` instead of `uncertain`, the same plan id
never runs a second time, and a new preview works. The mark is kept in memory only and never reaches the caller's answer,
an event or the disk. Without it, a timeout, a broken connection or an unknown error remains `uncertain`.

A `PERMISSION_DENIED` from the register's own gate is final, and its next step says so (P0-4). The register refuses a
declined change, a change that cannot be asked about in this run, a denied method, a session deny and an RPC write with
only an allow rule with the one sentence `DECLINED_NEXT_STEP`:

```text
PERMISSION_DENIED: <what happened>. Next step: The person declined this change, or cannot be asked in this run. Do not ask again, do not try another tool for the same change, and do not look for another way. Tell the person it was not done.
```

There is no second attempt inside a run: a refusal does not name another session, another access level, another tool or
a local address, because nothing in that run can allow the change. An agent that reads an offer of another session treats
it as work and probes for a bypass, so the wording never offers one. A person who wants the change makes it themselves,
in a later run, under a setting they chose. An app that renders the refusal shows the change was not made and stops; it
does not retry the call.

A `SCOPE_MISSING` refusal carries the alias and its shortfall, and `refusalOf` reads both from a thrown error's `data`
(contract §12). The RPC failure's `data` carries them too, so a host acts on the `fix` with no code for the plugin:

```ts
import { refusal, RegisterError } from "@we-the-rebel-alliance/plugin-contract/register"

throw new RegisterError(
  refusal("SCOPE_MISSING", "the work account cannot change calendar events", "Sign in again with write access.", {
    account: "work",
    shortfall: { what: "Google Calendar: change your events", fix: "sign_in", signIn: { access: "write" } },
  }),
)
```

A shortfall's `what` is redacted and cut to one line of 160 characters, and a `fix` outside the four values is dropped.

## Telemetry

Every call through doors 1 and 3 writes one event in the contract's CloudEvents 1.0 envelope (§19), before the door
answers:

| Event | When |
|---|---|
| `plugin.read@1` | a read returned |
| `plugin.plan@1` | a planning call returned a plan |
| `plugin.commit@1` | a commit (including a read-class `commits` method) or another mutating method ran; it also writes `audit.record@1` and enforces spool writability |
| `plugin.refused@1` | the call did not return, with the contract code that refused it |

The event carries the method, its class and effect, the resolved account alias (`unknown` when the call was refused
before it resolved), the consumer, `allowed_by` (`grant`, `ask`, `rule` or `none`), the outcome (`ok` or the code), and
the duration. A `plugin.read@1` also carries the number of events the page returned (zero when the answer has no page).
Provider-reported monetary charges emit 18-field `cost.line@2` records in the same spool, carrying plain `payer` and
`agent` derived from the host-asserted principal (`ctx.principal`); a handler cannot override payer, agent or session.
Plugins cannot supply `payer`, `actor`, `agent`, `on_behalf_of`, `owner`, `project`, `projectRole`, `role`, grant
bindings, `claimsVersion`, trace ids, `org`, `plan`, `app` or `host` in `wiring`; any such key is `OPTIONS_INVALID`.
When the host supplies them, call events carry metadata `agent_id`, `project_id` and `project_role`, and audit rows
carry `agent_id`, `project_id`, `project_role`, `session_id`, `turn_id`, `ask_id`, `grants` and `claims_version`.

Every act and every refusal also writes a chained `audit.record@1` in the same spool. Acts check spool writability before
running the handler and fail closed (`UNAVAILABLE`) when the spool or audit record cannot be written; reads succeed on an
unwritable spool unless `telemetry.failClosed: "all"` is configured.

`register` continues any valid W3C `traceparent` and `tracestate` from the host context (or starts a fresh trace), writes
it onto every spooled record and hands `call.traceparent` and `call.tracestate` to the handler. Subjects carry plain
`agent`, `session`, and host context ids rather than plugin-side hashes, and `register` never writes a tool's input or
answer, provider text, a credential or a grant.

The log is local JSON Lines: `wiring.telemetry.path` when the host gives one, otherwise
`$XDG_DATA_HOME/opencode/plugin-data/<name>/events.jsonl`, or `~/.local/share/opencode/plugin-data/<name>/events.jsonl`
when `XDG_DATA_HOME` is unset. The source names the plugin, `wiring.telemetry.version` (default `unknown`), and optional
`wiring.telemetry.deployment`:

```ts
const registration = await register(ctx, manifest, handlers, {
  telemetry: { path: "/var/lib/slack-plugin/events.jsonl", version: packageVersion, deployment: "work" },
})
```

## OpenCode 2.6.7 types

The register uses only the public plugin context (`@opencode/plugin` 2.6.7): `Plugin.Context.agent`, `.tool`, `.rpc`,
`.session`, `.permission` and `.options` (`dist/promise/plugin.d.ts`); `setup` returns a cleanup function or nothing. The structural declarations in
`src/register/*.ts` keep those types out of the published `.d.ts`; the compile-time checks name the host types. The tool
registration follows `ToolEditor.add` and `Tool.Options.codemode` (`dist/promise/tool.d.ts`,
`@opencode/schema/dist/tool.d.ts`); the RPC registration follows `RpcDomain.register` and `RpcRegistration`
(`dist/promise/rpc.d.ts`, `dist/promise/registration.d.ts`); the permission ask follows `PermissionDomain.assert`
(`dist/promise/permission.d.ts`).

## Exports

| Export | Does |
|---|---|
| `register` | doors 1 to 3 from one handler table, a manifest and the optional grant wiring; the registration carries the bus writer |
| `createMcpActionAllowance`, `McpActionAllowance`, `McpActionAllowanceOptions`, `McpActionRoute`, `McpActionRouteInput`, `McpCallClassification`, `McpCallClassifier`, `McpGuardWiring` | the shared vendor MCP guard action-backed allowance helper, per-call classifier, its route types and its register wiring; `register` installs the guard for declared `mcp:` rows and undeclared tools on the plugin's own MCP servers |
| `createHostRegistration`, `HostRegistration` | bundle-specific factory for a trusted host loader: returns a private registrar closure bound to the host-controlled capability; the loader controls the actual registration callback, with no public context install/plugin option/public symbol/provider access |
| `HostCapability`, `HostInvocationRequest`, `HostInvocationMetadata` | the host-controlled execution provider plus RPC invocation authenticator, its claimed-input request, and the authenticated session/agent/consumer metadata used instead of caller JSON |
| `assertHost`, `hostTestStatus`, `hostInRange`, `missingHostApis`, `HostContext`, `HostTestStatus` | the host gate: required API check, truthful tested/untested status, and the exact supported-release predicate |
| `RegisterContext`, `RegisterWiring`, `Registration`, `GrantWiring`, `ExecutionWiring`, `HostPrincipalSource`, `DirectBindingContext`, `DirectBindingContextCall`, `TelemetryWiring`, `TelemetryFailClosed`, `AllowedBy`, `CallTrace` | the context it takes, host-asserted principal source, grant, execution, direct binding context, telemetry, `mcpGuard` and `mcpAllowance` wiring, call trace state and registration result |
| `methodEntries`, `Door`, `HandlerTable`, `MethodCall`, `MethodEntry`, `MethodHandler` | the handler table and one call's context: `account`, `traceparent`, `tracestate`, `bus`, `unguardedAgents()` and the optional direct write `bindingContext` |
| `COMMIT_INPUT`, `PLAN_OUTPUT`, `PLAN_MAX_BYTES` | the shapes a planning method answers and a commit takes, and the most bytes of JSON a stored plan may take |
| `refusal`, `refusalOf`, `RegisterError`, `Refusal` | a handler's own refusal, in the contract's form |
| `declined`, `DECLINED_NEXT_STEP` | the final `PERMISSION_DENIED` a declined change answers, and its one next-step sentence (P0-4): it never offers another session, tool or address |
