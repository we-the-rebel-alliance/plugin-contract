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

`assertHost(ctx, manifest)` reads `ctx.app.version` and the manifest's `plugin.host.opencode` range and refuses an
untested release with `HOST_UNTESTED` and a next step (`hostInRange` is the one predicate). Only a supported host returns. Call it first in `setup`, before registering anything, so an untested host
leaves no half-wired plugin behind.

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
| `output` | The answer's JSON Schema. A `plans` method answers `{ method, … }`; the register mints the `planId` and the door publishes `PLAN_OUTPUT`. |
| `run(input, call)` | The work. `call` carries the session, agent, message id, call id, signal, progress, resolved `account`, `principal`, `bus`, `unguardedAgents()` and door. |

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

Every call passes one gate, `ctx.permission.assert`, once (OpenCode 2.6.6 `PermissionDomain.assert`,
`@opencode/plugin/dist/promise/permission.d.ts`). A tool's `permission` option only hides a fully denied tool and
`tool.add` adds no ask, so the register calls the gate itself for every door. A **read** runs when the rules
allow it, or asks when they say `ask`; a `deny` refuses it. The plugin's own `access` level is final: a method
whose `effect` is `deny` is refused with `PERMISSION_DENIED` over RPC, a read too, even in a fenced session that
allows it; under `read-only` a non-read RPC call is refused even with a grant; under `ask-changes` or `all` it
needs an ask or a valid grant. An `allow` rule is not a confirmation. RPC asks never save: an answer applies to
that one call. A call's `signal` cancels a pending ask: the gate rejects the request it opened (found by the
call's source id, which every RPC ask carries) so nothing stays on the person's screen, refuses at once, and a
commit releases its plan instead of holding it until expiry.

A **non-read** method over RPC needs one of contract §8's two confirmations (LD-5):

- a permission ask: a rule resolves to `ask`, the gate prompts; a client answers and the call proceeds or is refused;
  or
- a host-signed action grant in the envelope, with the consumer it was issued to:

  ```json
  { "sessionID": "<session>", "input": { "planId": "<id>" }, "grant": "<compact token>", "consumer": "<consumer>" }
  ```

  The register verifies it with `verifyGrant` (`./grant`): audience, consumer, capability `<name>.<method>`, the
  action the method commits (or the method itself when it commits no action), account, manifest hash, exact input
  digest, time window, `cfm`, and single use through the plugin's durable store.

A non-read over RPC with only an allow rule is `PERMISSION_DENIED`, and its next step is final (see below). A
saved "Always allow" from a tool door never confirms an RPC write: the register forces a fresh one-call ask (the
`evaluate` hook turns a saved allow back into `ask`), or a valid grant is the confirmation. A tool door saves only
`<account>:*` for its own method action, never a project-wide `*`.

The plugin passes the verifier's wiring to `register` as its fourth argument:

```ts
register(ctx, manifest, handlers, {
  grant: {
    keys: { keys: { host_2026_11: publicKeyPem } },
    audience: "@we-the-rebel-alliance/slack-plugin",
    store: { consume: (claims) => storage.claim(claims.jti) },
  },
})
```

An app's commit carries that grant: `act` previews with the action's `plans: true` method and commits with exactly
`{ planId }` plus the host-signed token for the commit method and that input. A plugin never calls `verifyGrant` itself;
`register` verifies the envelope's grant whenever the fourth argument wires the keys, the audience and the store.

## Input, account and output

The register resolves the account through the `accounts` module before the handler runs:

- `accounts: "optional"` methods take `account` in their input. With one account it may be left out; with more than one,
  leaving it out is `ACCOUNT_REQUIRED`, whose next step lists the aliases. An unknown alias is `ACCOUNT_UNKNOWN`.
- `accounts: "none"` methods refuse an `account` field with `INPUT_INVALID`.
- The handler receives the resolved alias as `call.account`, and the input without the selector.

The input is checked against the handler's schema (`INPUT_INVALID`), the answer against its output schema
(`SCHEMA_VIOLATION`). A handler's answer, for a plan method as for any other, is normalised to JSON semantics before
validation: undefined object properties are omitted, undefined array entries become null, a top-level undefined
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

**Put everything the commit will write into the preview fields the person sees.** `output`, `reaches`, `changes`,
`cost` and `trust` are the confirmation; private plan data is only for what the preview cannot show, such as an opaque
handle the provider issued. The commit must not trust anything the person did not see: a value the person could not
review must not change what the commit writes.

A `commits: "<plan>"` method accepts exactly `{ planId }` from that plan, with no `account`, and receives the plan
handler's full answer as `call.plan`; its answer is checked against the handler's own output schema, and an app's `act`
expects `{ output, trust }` and checks `output` against the action's `output`. The register stores each
plan's account (and expiry, 15 minutes) in the plugin instance: a commit runs as that account, and its permission gate
names that account. A `planId` commits through the method its plan named, and a repeated commit of a completed `planId`
returns the first result idempotently without re-executing (`PLAN_USED` applies only while a commit is in flight or
failed after starting); another method is `PLAN_INVALID`. A commit reserves the plan before its permission ask or
grant check; a refusal releases it, and the handler's start consumes it, so a failed handler still uses the plan. A
handler starts only when its reservation still holds a live plan; an expired plan refuses the call (`PLAN_INVALID`) and
the handler does not run. An unknown or expired `planId` is `PLAN_INVALID`, and a `planId` from before a reload is
unknown to the new plugin instance. A grant for a commit must name the plan's account; another account is
`ACCOUNT_MISMATCH`. The handler's own input schema is not used for a commit.

## Permissions on operations

The one gate asks the method's action `<name>.<method>` on `<alias>:<operation>` for each declared operation, or on
`<alias>:*` when the method declares none. Pass-through MCP tools keep their own `<server>_<tool>` access rules, one
per alias, so a rule for `work` never reaches another alias's tools. A denied or rejected gate is
`PERMISSION_DENIED`.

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
`AUTH_REQUIRED` is not a contract code and is reported as `UNAVAILABLE`.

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
| `plugin.commit@1` | a commit, or another non-read method, ran |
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

## OpenCode 2.6.6 types

The register uses only the public plugin context (`@opencode/plugin` 2.6.6): `Plugin.Context.agent`, `.tool`, `.rpc`,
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
| `assertHost`, `HostContext` | the host gate: `ctx.app.version` against the manifest's range, refusing `HOST_UNTESTED` |
| `RegisterContext`, `RegisterWiring`, `Registration`, `GrantWiring`, `HostPrincipalSource`, `TelemetryWiring`, `TelemetryFailClosed`, `AllowedBy`, `CallTrace` | the context it takes, host-asserted principal source, grant and telemetry wiring, call trace state and registration result |
| `methodEntries`, `Door`, `HandlerTable`, `MethodCall`, `MethodEntry`, `MethodHandler` | the handler table and one call's context: `account`, `traceparent`, `tracestate`, `bus` and `unguardedAgents()` |
| `COMMIT_INPUT`, `PLAN_OUTPUT`, `PLAN_MAX_BYTES` | the shapes a planning method answers and a commit takes, and the most bytes of JSON a stored plan may take |
| `refusal`, `refusalOf`, `RegisterError`, `Refusal` | a handler's own refusal, in the contract's form |
| `declined`, `DECLINED_NEXT_STEP` | the final `PERMISSION_DENIED` a declined change answers, and its one next-step sentence (P0-4): it never offers another session, tool or address |
