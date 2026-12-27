# `act`

The consumer side of a declared write (contract §8). A write is previewed, then committed. The preview writes nothing
and answers a plan id; the commit is the write. It may carry a host-signed action grant that the plugin's `register`
verifies, and on stock OpenCode it carries no grant: the plugin's own forced question in the commit session is the
confirmation. The host reads the plugin's `status` answer (contract §11), and its `status.accounts` supply the
aliases a preview fence may name; a caller cannot invent the list, and unavailable status is refused rather than
defaulted.

## What an act does

1. The act is declared, the grant is this consumer's for the act and the installed manifest hash, and the account
   matches.
2. A **preview** checks the caller's input against the act's input schema, then calls the action's preview method (the
   one declared `plans: true`) with the input, and with `account` only when that method is `accounts: "optional"` and
   the plugin declares accounts. The call runs in a session whose rules are exactly the preview's
   (`actSessionRules(…, "preview", …)`): the preview method and its operations, never the commit. The answer must be
   `trust: "untrusted"`, carry the act's `output` and a non-empty `planId`, and name the act's `commit` method. The
   `planId` is minted by the plugin's `register` with 128 random bits: `act` carries it, and nobody can choose or guess
   it. `reaches` and `changes` are checked for one confirm screen.
3. A **commit** needs the `planId` the preview answered; a missing or empty `planId` is `PERMISSION_DENIED` before any
   call, and a commit that carries `input` is `SCHEMA_VIOLATION`. A supplied `grantToken` must be non-empty and is sent
   as `grant`; when it is absent, stock OpenCode asks the person in the commit session. The session title is
   descriptive, naming the action title, description and optional preview `changes`, and `act` waits for the forced
   question in that session. The commit calls the action's commit method (the one declared `commits: "<preview>"`) with
   exactly `{ planId }`, in the commit's own session fence (`actSessionRules(…, "commit", …)`), and sends `consumer` and
   any supplied `grant` in the RPC envelope. The
   commit's answer is checked like a preview's: `trust`, its size, `output` against the act's output schema, and its
   account. The preview carries the logical `consumer` too, so the door binds it across distinct fenced sessions.
4. For an action whose `effects` contains `"spend"`, a **preview** must answer a finite exact positive or zero monetary
   upper bound in `cost` (`{ usd_micros: <non-negative integer> }`, or exact `usd` scaling to whole micros). A handler's
   commit `usage` or `cost` is untrusted report data, never cost authority; reserved top-level `usage` is stripped after
   JSON normalization from stored, status, replay and public answers, including legacy rows, while nested
   `output.usage` stays provider payload. The executing host and `register` require the host's independent trusted measurement capability bound
   to this exact execution, plan, approved bound and host ceiling; complete measurements must sum every call exactly.
   Missing or unavailable measurement before dispatch refuses; missing, incomplete, ambiguous, stale or mismatched
   measurement after dispatch, or a total over either bound, makes the outcome `uncertain`, with no automatic retry or
   success.

For an executing host that needs fresh per-session authentication, verified grants, a durable execution record and
authorised status lookup, wrap `act` in `executeAct` and `executionStatus` from [execution](execution.md).

The person confirms between the two calls. Where a host signs a grant, it signs with `signGrant` for the act's commit
method, the plugin's package as `audience`, the granted account and the exact `{ planId }` as its input, with
`cfm: true` for a non-`local` effect. `act` does not verify a supplied grant and does not read `cfm`: the plugin's
`register` does both, and a bad, revoked or mismatched grant still refuses. Without a grant, the plugin's forced question
in the commit session is the confirmation. It also
does not touch the plan store; the register spends the plan once, and a `planId` from before a
restart stays valid until it expires, unless its preview answered a `secret`.

A plugin that declares no accounts is sent no `account` on a preview either, even when its preview method says
`accounts: "optional"`: its register refuses an `account` key, and the fence, the grant and the answer still name the
implicit `default` account. A plugin that declares accounts sees no change.

## Exports

| Export | Does |
|---|---|
| `act` | `act(host, request)` previews or commits an act under a grant; never throws for a refusal |
| `ActHost` | the session, status and RPC call parts of a `ReadHost`; an act commit's RPC call may carry a grant |
| `ActRequest` | the action, grant, consumer, `phase`, the preview `input`, and the commit's `planId`, optional `grantToken` and optional `changes` summary |
| `ActAnswer` | `{ trust, output, reaches?, changes?, cost?, account? }`; handler-reported `usage` is untrusted and never part of the public answer |
| `ActPreview` | an `ActAnswer` plus the plan: `{ planId, method }` |
| `ActOutcome` | a preview, a commit, or a failure |
| `ActParty` | who a commit reaches: `{ id, label? }` |
| `ActGrant`, `ActPhase` | the grant and `"preview" \| "commit"`; the grant's `action` names the write |
| `ReadFailure` | the error table's failure, re-exported from `read`; a `SCOPE_MISSING` one carries `account` and `shortfall` |

## Example

```js
import { randomUUID } from "node:crypto"
import { act } from "@we-the-rebel-alliance/plugin-contract/act"
import { signGrant } from "@we-the-rebel-alliance/plugin-contract/grant"

const preview = await act(host, { installed, action: "acme.save", grant, consumer: "notes", phase: "preview", input: { title: "Draft" } })
if (!preview.ok) throw new Error(preview.failure.message)

// The person confirms. The host signs one action grant for the commit method and exactly { planId }.
const planId = preview.preview.planId
const now = Math.floor(Date.now() / 1000)
const grantToken = signGrant({
  key: hostPrivateKey,
  kid: "host_2026_11",
  audience: "@acme/acme-plugin",
  consumer: "notes",
  capability: "acme.save_note",
  account: grant.account,
  act: "acme.save",
  input: { planId },
  manifest: installed.hash,
  iat: now,
  exp: now + 60,
  jti: randomUUID(),
  cfm: true,
})

const commit = await act(host, { installed, action: "acme.save", grant, consumer: "notes", phase: "commit", planId, grantToken })
if (!commit.ok) throw new Error(commit.failure.message)
```

`ActRequest.action` names the write on both calls. A commit without a plan id is refused before any call; on stock
OpenCode a commit with a plan id and no grant waits for the plugin's own question in the commit session. `ActRequest` also accepts optional
`traceparent` and `tracestate` and forwards them through `ActHost.call` on both preview and commit.

## The plan's `method` and the commit's name

A preview answers `{ planId, method, … }`, and `method` is the tool that commits the plan: the consumer never guesses
it. A plugin names that pair `plan_<action>` and `commit_<action>`, with the same `<action>` in both, so the tool the
plan names reads as the same change in a session rule, an audit and a tool listing (P1-3, contract §4 and §8). The
answer's `method` stays the authority: an app calls the method the plan names, never a name it derives from the action,
and a plugin that already ships `write_note` or `send_message` as its commit keeps that name and stays valid. A new
action, and a new commit in an existing plugin, uses `commit_<action>`, such as `plan_send_invoice` then
`commit_send_invoice`.
