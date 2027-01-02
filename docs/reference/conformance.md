# Conformance

A plugin proves it keeps the contract by running the conformance kit in its CI and attaching the report to each
release. An app lists a plugin only with a passing report for the pinned version. The kit is the `conformance` module,
and every check lives here: `plugin-kit` calls these functions and never re-implements one.

```js
import { runConformance, t0, t1 } from "@we-the-rebel-alliance/plugin-contract/conformance"

const report = await runConformance("/path/to/the/installed/plugin")
if (!report.ok) for (const finding of report.findings) console.error(finding.id, finding.message, finding.fix)
```

The plugin is read from the installed package on disk: `readInstalledManifest` validates and hashes its `capabilities`
key, and its own tests record what it answers under `fixtures/conformance.json`. Nothing said over RPC is trusted as a
manifest.

## The interface

```ts
runConformance(pluginDir: string, options?: { hosts?: string[]; record?: boolean; fixture?: SyntheticProviderFixture; evidence?: EvidenceOptions }): Promise<ConformanceReport>
t0(pluginDir: string): Promise<Finding[]>
t1(pluginDir: string, host: string, options?: { fixture?: SyntheticProviderFixture }): Promise<Finding[]>

interface ConformanceReport { ok: boolean; unproven?: UnprovenCheck[]; findings: Finding[]; checks?: string[]; evidence?: ProbeEvidence[] }
interface UnprovenCheck { id: string; reason: string; path?: string; probe?: string; cause?: EvidenceCause }
interface Finding { id: string; level: "error" | "warning"; message: string; path?: string; fix?: string }
interface ProbeEvidence {
  check: string; path?: string; probe: string; status: "measured" | "unproven" | "failed" | "not-run"
  cause?: EvidenceCause; failureCode?: string
  fixture: { kind: "synthetic" | "recorded" | "none"; identity: "proven" | "unknown"; unknownReason?: "adapter-callbacks" | "digest-unavailable" | "no-fixture"; digest?: string; recordedDigest?: string }
  host?: string; sdk: string; archiveDigest?: string; ciRun?: string
  expectedEffect?: { method: string; operation: string; account: string; target: string; state: { pathLength: number; identityFields: number; hasBefore: boolean; hasAfter: boolean } }
  observed?: { effects: number; requests: number; prompts: number; mcpCalls: number; rpcCalls: number; toolCalls: number; stateChanged: boolean }
}
interface EvidenceOptions { archiveDigest?: string; ciRun?: string }
```

The optional `fixture` is created in a plugin's own programmatic test with `syntheticProviderFixture(...)`; it is the only
accepted trusted synthetic provider adapter (see [Synthetic provider fixture](#synthetic-provider-fixture)). The CLI
never accepts a fixture path or imports fixture code.

`id` is stable (`T0.namespace-length`, `T1.permissions`, `accounts.required`), so CI and a reviewer can tell one finding
from another across releases. `checks` names the T1 checks the run actually performed, such as `T1.grant-alias`, so a
report shows what was proven and not only what failed. `ok: true` means nothing failed (no `error` finding). When no
programmatic `fixture` is supplied, probes that cannot run without one or end with `UNAVAILABLE`, `INPUT_INVALID`,
`OPTIONS_INVALID`, `rpc.invalid_input` or `NEEDS_SIGN_IN` (plus unconfigured-option `plan_*` `PERMISSION_DENIED` refusals matching
`has access read` or `no write roots are configured`) become `warning` findings and are listed in `unproven` right next
to `ok`, each with its reason, and text
output prints how many checks are unproven. `evidence` maps every probe to its check, declared path and stable probe
label, so repeated paths representing different sources, cases or steps stay distinct; each record carries the fixture
identity (`proven` digest for data-only programmatic fixtures and recorded files, or `unknown` with a reason when adapter
callbacks are present and data alone cannot prove them), host, embedded SDK version, optional archive digest and CI run,
expected effect metadata, observed counts and state change, or its status, missing cause and whitelisted failure code.
Raw fixture state values and raw failure messages are never copied into evidence.
Issue `plugin-contract#236` tracks adding programmatic fixtures across all 39 plugins so missing-fixture and unproven
probes become hard errors again. What `plugin-kit check` does not try yet (planned for the next beta): a refusal of a change
at the tool door (only RPC refusal is tried today), an operator `deny` policy for a change (only one method, typically
`status`, is tried), whether two accounts return different answers (probe owners are not compared across accounts),
double writes inside a single commit, a read that
mutates a provider, methods the check never calls (so a crash, network call or change in them is not seen), secrets
constructed into a description at runtime, account checks when `accounts.real` is absent, tools registered beside
`register` (hidden tools sharing a permission or differing tool names across doors), and worker exits delayed more than
one second after the last call. A plugin chooses the code it returns, so an unproven code (`UNAVAILABLE`,
`INPUT_INVALID`, `OPTIONS_INVALID`, `rpc.invalid_input`, `NEEDS_SIGN_IN`) is trusted as unproven. A warning names
something the kit could not prove. `record: true` turns a missing recording into a warning while a fixture is being
written. `hosts` defaults to the exact supported and recommended beta host (`2.6.7`) even when the binary evidence
list is empty. `capabilities.plugin.host.tested` lists only independently proven stock binary runs; these embedded SDK
checks report `T1.embedded-host` and never populate or imply `tested`. When any host is requested, the kit also
simulates the untested version `2.7.0` by passing it as `app.version` to the same embedded 2.6.7 SDK host; it is
not a real 2.7.0 host or stock binary, and proves only that the plugin starts there and reports untested status.
These embedded checks, including synthetic provider fixture proofs, are not a cold stock-binary package proof; keep
that proof separate and leave `tested` empty until a separately recorded real binary run proves it.

`t0` is static: it reads the namespace text recorded in `fixtures/conformance.json`. `runConformance` measures it live
from T1 instead, so the CI gate always uses the registered text. `t1` loads the plugin on one OpenCode release. `runConformance` runs T0, the declaration and its recordings, and
T1. `T1.telemetry` reads the plugin's default event log, `$XDG_DATA_HOME/opencode/plugin-data/<name>/events.jsonl` (or
under `~/.local/share`), and judges only the lines the run appended, so an earlier run does not affect the report.

## T0, the static gate

| Check | Proves |
|---|---|
| `T0.namespace-length` | the namespace text the plugin registers with `ctx.tool.namespace` is one line of at most 400 characters; a live T1 run overrides the recorded fixture text |
| `T0.skill-layout` | skills are visible top-level `skills/<id>/SKILL.md` directories; a missing `skills` root is empty, while a symlinked or non-directory `skills` root, stock-discoverable root `skills/*.md` files, visible top-level directories without `SKILL.md`, nested `skills/<group>/<sub>/SKILL.md` files, hidden or ignored directories (with or without `SKILL.md`), symbolic links and duplicate skill ids are refused. A nested `SKILL.md` inside an accepted top-level skill is a supporting resource, not a second skill. |
| `T0.skill-yaml` | every supported skill is valid UTF-8 and has strict front matter matching evals-65-skills (`c7b6358`) on js-yaml 3.15.3: no BOM strip, exact `---` opening/closing lines (CRLF normalised first), header terminal LF preserved for folded/literal chomping, and genuine string `name`/`description` fields. Stock 2.6.7 skips a numeric description at its frontmatter schema while evals c7b6358 and T0 refuse it as a non-string description. |
| `T0.skill-length` | every skill description is present, non-empty (including an empty folded or literal block, or whitespace-only text) and one line of at most 300 characters after stripping exactly one terminal LF; folded/multiline blocks keep their internal line breaks and escapes as js-yaml reads them |
| `T0.skill-name` | every skill's declared front matter `name` is a string equal to its directory id, and both the directory id and the declared name are `<name>` or `<name>-<topic>` |
| `T0.tools` | no text names a tool, action, source or operation the manifest does not declare: explicit `tools.<name>.<method>` paths, backticked references and `<name>_<method>` tokens are resolved against `capabilities`, except a name in `guestTools`. Foreign `tools.<namespace>.<name>` paths and stale plugin-prefixed names are refused; domains in context (including reserved `.example` domains), typed placeholders, SQL-like parameter suffixes, constants, dotted non-plugin tokens and package/email/path tokens are allowed, preserving the evals #65 reference DSL. |
| `T0.pinned` | a pinned method has session evidence declared in the fixture |
| `T0.telemetry-catalogue` | the contract catalogues and any declared `capabilities.telemetry` brick catalogue (`plugin.<plugin>.*`) validate |
| `T0.docs-*` | every generated doc section matches the manifest |

T0 reads `AGENTS.md`, `README.md`, `SUPPORTED.md`, `docs/**/*.md`, each supported skill's `SKILL.md` description and
body, and every supporting resource file under its skill directory recursively. A nested `references/SKILL.md` inside a
top-level skill is therefore scanned as a resource. A supported skill's `SKILL.md` that is not valid UTF-8 is refused,
not decoded with replacement characters. A file the plugin does not ship is not a T0 finding: the file set belongs to
the kit's `docs` and `forbidden` checks.

T0 matches evals #65 `c7b6358` on the strict layout and parser: only visible top-level `skills/<id>/SKILL.md`
directories are accepted; a symlinked or non-directory `skills` root, hidden or ignored top-level directories even
without `SKILL.md`, visible top-level directories without an ordinary `SKILL.md`, root `skills/*.md`, nested skills and
symbolic links are refused; skill files must be valid UTF-8; non-string `name` and `description` fields and empty,
folded-empty or whitespace-only descriptions are refused, and descriptions keep only one stripped terminal LF. T0 also
refuses duplicate ids across the rejected discovery shapes and keeps scanning supporting resources under an accepted
skill, including a nested `SKILL.md`. Stock OpenCode 2.6.7 still discovers top-level `skills/*.md` files and nested
`SKILL.md` files, stops recursing below a directory that already contains `SKILL.md`, silently ignores hidden and
ignored directories, falls back to the directory name when front matter omits `name`, sanitises some plain-colon YAML,
preserves CRLF content, and skips a numeric description at its frontmatter schema; T0 refuses those stock-only shapes
and non-string fields rather than following them.

## T1, the host gate

| Check | Proves |
|---|---|
| `T1.load` | the package's server entry imports and exports `Plugin.define({ id, setup })` |
| `T1.host` | `@opencode/plugin` and `@opencode/sdk` 2.6.7 are installed as the plugin repository's devDependencies |
| `T1.host-unavailable` | T1 ran on Node 24 or Bun; on Node 22 the embedded host cannot parse `await using`, and this is an error |
| `T1.id` | the plugin's id is `capabilities.plugin.name` |
| `T1.doors` | every non-MCP method has a tool with permission `<name>.<method>` and an RPC method under id `<name>` (hidden extra tools sharing a permission or mismatched tool names are not yet checked) |
| `T1.methods` | on a register method, the declared `description` and `input` are the live agent tool's; `input` is the full tool input, including `account` and a commit's `{ planId }`. Pass-through MCP rows are the vendor's tools, which T1 does not load, so it does not check their claims. |
| `T1.permissions` | the access matrix holds for every real primary agent at `all`, `ask-changes` and `read-only` (a plugin whose methods are all reads has one matrix, so only `all` is run), using the one `effectFor` from `./access` |
| `T1.policies` | an operator OpenCode `policies` `deny` (`{ action: "tool.use", resource: "*", effect: "deny" }`) blocks the probed method (typically `status`) on wired doors and one MCP action even when session rules allow |
| `T1.codemode` | every tool is exposed to Code Mode, and only a declared pinned method is pinned |
| `T1.events` | the one RPC registration carries exactly the manifest's bus events |
| `T1.pinned-budget` | a pinned tool's signature is within about 1,000 tokens |
| `T1.rpc-confirmation` | a mutating method (any non-`read` class, and a `commits` method even when its class is `read`) over RPC with an allow rule and no grant is refused with `PERMISSION_DENIED` (LD-5); a commit is planned first with a valid synthetic input and must answer a non-empty `planId`, and a direct non-read method must succeed under the tool door with that input; with a `fixture`, an unplannable preview or unresolved path is a hard error; without a `fixture`, `UNAVAILABLE`, `INPUT_INVALID`, `OPTIONS_INVALID`, `rpc.invalid_input` and `NEEDS_SIGN_IN` probes (and unconfigured-option `plan_*` `PERMISSION_DENIED` refusals matching `has access read` or `no write roots are configured`) become warnings listed in `unproven`, while missing confirmation or a successful plan lacking a `planId` stays a hard error |
| `T1.ask-effects` | an `effect: ask` read asks through the host gate even when its class is `read` or a session rule says allow; denial refuses with `PERMISSION_DENIED` and zero provider work, approval succeeds, and the tool/Code Mode door asks too |
| `T1.denied-routes` | a method with `effect: deny` answers `PERMISSION_DENIED` on both RPC and the tool/Code Mode door even with an allow-all session, before any gate, handler or provider work |
| `T1.replay-safe` | a commit's positive path succeeds from a valid plan (including a read-class commit), and replaying the completed `planId` commit returns the first result (hidden duplicate side effects returning the same answer are not detected without a fixture); with a `fixture`, a missing plan id or failed first commit is a hard error; without a `fixture`, `UNAVAILABLE`, `INPUT_INVALID`, `OPTIONS_INVALID`, `rpc.invalid_input` and `NEEDS_SIGN_IN` probes (and unconfigured-option `plan_*` `PERMISSION_DENIED` refusals matching `has access read` or `no write roots are configured`) become warnings listed in `unproven`, while divergence or a successful plan lacking a `planId` stays a hard error |
| `T1.synthetic-fixture` | a provider-dependent plugin supplies a trusted programmatic `syntheticProviderFixture`; plain objects, copied fixtures, path names and plugin mismatches are refused as errors; when no `fixture` is supplied (such as bare CLI runs), the missing adapter is recorded as a warning and listed in `unproven` (issue `#236` tracks restoring hard errors once all 39 plugins supply fixtures), and empty aliases/options remain refused as errors; with a `fixture`, every mutation needs an exact `expectedEffects` operation/account/target and independently declared state transition `{ path, identity?, before?, after? }` |
| `T1.effect-plan` | with the synthetic provider, every plan invocation (initial, repeats and uncertain-path plans) answers a valid `planId` without changing provider state or recording an effect |
| `T1.effect-refusal` | an allow rule or a denied synthetic ask refuses a mutation before the provider runs: zero effects, zero provider requests and unchanged state |
| `T1.effect-approved` | an approved mutation records exactly one effect matching the declared operation/account/target and the independently declared target-bearing path/identity before-to-after state transition exactly; existing-entity updates, inserts, deletions and ordered values pass, while a no-op, property reorder, restored value, unrelated counter/literal, extra entry or metadata-only change fails |
| `T1.effect-replay` | an identical `planId` repeat returns the first answer with zero extra effects, requests or state change |
| `T1.effect-uncertain` | every mutation has its own uncertain-fault path: exactly one expected effect and declared before-to-after state transition then fail closed as `UNAVAILABLE`, never retry automatically, and a commit's planId replay refuses `PLAN_USED` with no provider work |
| `T1.mcp-mutations` | against a **controlled mock MCP backend** under the actual host permission rules in the embedded SDK host: unclassified or read-without-ask/deny mutating tools are reported unprotected, missing backends/tools are errors not skips, an `effect: deny` MCP tool refuses through the generated host deny rule with zero calls, a denied ask makes zero backend calls, an approved ask makes one backend call and one exact expected effect with state transition, a denied replay makes no second call, and every protected MCP mutation has its own fail-closed uncertain path. This does not prove a stock host or the vendor's real MCP server |
| `T1.embedded-host` | the T1 checks ran in the embedded SDK host; this is not an observation of a stock binary and does not prove `host.tested` |
| `T1.worker-alive` | after the last check and a 1 s wait, opening one more session on the conformance host worker still answers (catches delayed crashes or exits within that window) |
| `T1.grant-alias` | for every non-ask candidate operation (or every candidate when all are ask), every alias as grant holder allows its own MCP tool, and the host denies every other alias's with exactly `PERMISSION_DENIED`, each assert bounded to 1.5 s so a rule that hangs or returns an unexpected error is a finding; each operation resolves `mcp:<tool>` then `mcp:*` for `effect: "deny"` and `effect: "ask"`, `deny` operations are skipped and non-`ask` operations are preferred; without a `fixture`, an own `effect: "ask"` denial (`denied this ask`) is recorded as a warning in `unproven`, while cross-alias leaks and non-`PERMISSION_DENIED` answers stay hard errors; it runs when the manifest declares `mcp:*` or `mcp:<tool>`, the fixture records two aliases, and a source declares a non-denied bare tool operation |
| `T1.accounts` | with two aliases and `accounts.real`, a missing account is `ACCOUNT_REQUIRED`, an unknown one is `ACCOUNT_UNKNOWN`, a positive probe succeeds for its own alias and unlike another alias, a cursor does not cross accounts, and a failed or missing cursor issuance is a finding (unproven warning without a fixture, hard error with one) instead of silently measured; a plugin declaring accounts with no aliases/options is an error instead of a silent default probe |
| `T1.cursor-persistence` | an eligible events source read returns a non-empty durable cursor that a fresh process accepts with the same account; a missing cursor is a `no-cursor` finding and an in-memory-only cursor is rejected |

Host brokers and raw pass-through MCP tools are outside this repository's `register` door: the host must apply the same
`effect: deny`, fresh confirmation, read-class and metered checks and duplicate-dispatch protection explicitly. The
execution policy vectors and `confirmationRule` are the shared declaration for that join. A trusted loader creates a
private registrar closure with `createHostRegistration(capability)` and controls the actual registration callback
(`registrar.register(ctx, manifest, handlers, wiring)`); there is no public install-on-context authority, and ordinary
public `register` imports or stock hosts cannot acquire the capability from context, options or symbols. Without an
explicit trusted loader join, protected execution calls and RPC fail closed. Stock OpenCode has no trusted-loader
registration callback or authenticated RPC invocation metadata and must document that limitation. See
[execution](execution.md#host-owned-installation-across-many-plugins) for the closure wiring shared with the host action
adapter, including joining two bundled copies.
| `T1.telemetry` | every event the run wrote validates against the contract's and plugin's catalogues (§19), every record carries a valid W3C `traceparent`, every call left its `<name>@1` event, every act and refusal left a verified chained `audit.record@1` whose `actor`, `on_behalf_of` (absent for agent-initiated), `agent_id`, `project_id`, `project_role`, grants and trace ids match the host-asserted principal, `cost.line@2` payer/agent/session/org match, plugin-event metadata matches, a ready account left its `account.signed_in@1` event, and no line carries a secret |
| `T1.principal-claims` | recorded `principals` cases boot the host with person, personal-agent, org-shared-agent, project-scoped and grant-bound principals and run the same derivation checks |
| `T1.claim-contract` | recorded `resourceToken.claims` state a positive claim version (`2` when project claims are used), a `resource+jwt` type, `denyUnknownFields: true` and only published claim names |
| `T1.resource-token-project` | recorded project-scoped `resourceToken` cases replay over the sealed bridge and HTTP JSON/SSE wires with parity, requiring confirmed bound-project tokens and coded refusals with no wider or standalone fallback |
| `T1.service-declarations` | recorded `service.cases` replay stable `agt` + address identity tickets, renewal, identity/project mismatch refusal and clean `HOST_UNTESTED` when a required host capability is absent |
| `T1.unsupported-host` | the simulated release outside `2.6.7` starts and reports untested status; a plugin that refuses it is `T1.untested-host` |

T1 loads the built server entry through OpenCode's own `Plugin.Host.resolve` (`./server`, then `.`; never `main` or
`dist/index.js`) and runs it in the embedded `@opencode/sdk` 2.6.7 host: it creates a session, prompts once so the
plugin instance activates, waits for the plugin list, and records the real `ctx` registrations. It imports no private
OpenCode code. The host harness lives in `src/internal/host/` and is owned by conformance; `plugin-kit` is to import this module rather than carry a copy. It
handles the six 2.4+ behaviours standard §8 lists: activation before the first RPC, the embedded host never running
automations, no `experimental.schedule`, MCP `server/discover` with 401/403 final, nested Code Mode call ids, and a
turn's first tool step arriving before the start. A plugin repository carries `@opencode/plugin` and `@opencode/sdk`
2.6.7 as devDependencies (standard §3); `dist/` still bundles neither. The embedded SDK's own background model
catalogue and local model-server probes are answered locally with a fast 404 and never reach the network. When any
host is requested, `2.7.0` is only a simulated `app.version` passed to this same embedded SDK, not a real release.

## Synthetic provider fixture

A provider-dependent plugin (one declaring `egress` hosts, or mutating MCP rows) cannot prove planning, account probes,
refusals, one-effect commits or uncertain provider failures by returning canned answers or by recording JSON values.
`runConformance` and `t1` therefore accept a trusted adapter created programmatically:

```ts
import { syntheticProviderFixture, runConformance } from "@we-the-rebel-alliance/plugin-contract/conformance"

const report = await runConformance(pluginDir, {
  fixture: syntheticProviderFixture({
    plugin: "acme",
    accounts: [
      { alias: "work", profile: { workspace: "acme" }, credential: "synthetic-acme-work-token" },
      { alias: "personal", profile: { workspace: "home" }, credential: "synthetic-acme-personal-token" },
    ],
    state: { sent: [] },
    inputs: { plan_send: { text: "hello" }, send_message: {}, probe: {} },
    expectedEffects: {
      send_message: {
        operation: "message.send",
        account: "work",
        target: "channel-1",
        state: {
          path: ["sent"],
          identity: { channel: "channel-1" },
          after: { account: "work", channel: "channel-1" },
        },
      },
    },
    fetch: async (request, context) => {
      if (request.url.endsWith("/preview")) return { status: 200, body: { text: "hello" } }
      if (request.url.endsWith("/send")) {
        context.state["sent"].push({ account: context.account, channel: "channel-1" })
        context.recordEffect({ operation: "message.send", target: "channel-1", account: context.account })
        return { status: 200, body: { ok: true } }
      }
      return { status: 404, body: { error: "unknown route" } }
    },
    answerAsk: ({ probe }) => (probe === "refusal" ? "deny" : "approve"),
    uncertain: { method: "send_message" },
  }),
})
```

- Every host run executes in a fresh disposable child process with a minimal environment allowlist (no `NODE_OPTIONS`,
  proxy variables, tokens/credentials or parent `HOME`/`TMP`), plus fresh empty disposable `HOME`, temp and XDG
  directories that are removed after exit. The child owns all process-wide state (synthetic environment credentials,
  fetch wrapper, network-client guards), installs the guards before importing the plugin, and restores/terminates them on
  every exit path; the parent process never mutates its own environment or `fetch`. Parent adapter functions are
  reached only through explicit IPC control messages; command sends treat `send() === false` as backpressure, have a
  bounded response deadline, and treat failed/unknown delivery as uncertain with no automatic re-dispatch. Captured
  `globalThis.fetch` references see the child guard because the plugin is imported fresh after it is installed; other
  network clients (`node:net`, `http`, `https`, `http2`, `tls`, `dgram`, `dns`, `WebSocket`, `child_process`) are
  blocked with `NETWORK_DISABLED` and cannot reach the real network, so a plugin doing provider work through them fails
  qualification instead of leaking a request.
- The factory brands and freezes the value in a private WeakMap; plain objects, spreads/copies, a path string or another
  plugin's fixture are refused with `T1.synthetic-fixture`. Conformance never imports or executes a fixture path.
- `accounts` supply the plugin's own profiles and clearly synthetic credentials (`synthetic-…`; real-looking secrets
  are refused). The child resolves fake OpenCode integration/OAuth connections from them and injects environment
  variables named by a profile's `credential.kind: "env"` only in its own isolated environment.
- `options` supply the plugin's own non-secret JSON options to every T1 host run as `ctx.options`, for example an
  HTTPS `.test` endpoint the plugin's manifest declares. They are read from own data descriptors on the fixture spec,
  without inherited or accessor execution, and validated against the plugin's closed `capabilities.options` schema
  (including account profiles) before lazy-entry parity or any host runs, so invalid values cannot execute or import an
  awake plugin.
  Ordinary data-only structures are checked by descriptors before serialization or getters: dates, class instances,
  maps, callable `toJSON` serializers, getters/setters, sparse arrays, extra array keys, non-enumerable fields, symbol
  fields and real-looking string leaves or keys are refused without echoing secrets. Fixture construction reads own data
  descriptors for accounts, profiles, state, inputs, tools and top-level fields before validation, ignoring inherited
  getters and rejecting accessors without invoking them while keeping adapter functions as functions. Valid data is
  cloned and frozen, and included in the fixture digest. Every public entry reads the fixture option once from an own
  data descriptor (for ordinary and callable options objects) before any spread, evidence digest, validation or
  serialization, rejects own or inherited accessors and invalid trusted fixtures with evidence before setup, and reuses
  that single validated fixture throughout. Reserved authority and execution keys (`access`,
  `accounts`, `allowUntestedHost`, `execution`) are refused at every depth in fixture options, and prototype keys
  (`__proto__`, `constructor`, `prototype`) and any `toJSON` key are refused for fixture options and MCP status, while
  ordinary JSON provider state, inputs, profiles and adapter results keep own keys such as these as data without
  mutating prototypes or running serializers or getters.
- `mcpStatus` controls the connection status of each configured synthetic MCP server in `ctx.mcp.list()` using the
  OpenCode 2.6.7 status union: `{ status: "connected" }`, `{ status: "pending" }`, `{ status: "disabled" }`,
  `{ status: "failed", error }` or `{ status: "needs_auth", error }`. Every configured server with no entry reports
  `{ status: "connected" }` even for inherited object names; each entry also carries its `name` and `integrationID`.
  Status data is strict JSON, screened for real-looking leaves and keys, cloned, frozen and part of the fixture digest.
  Worker snapshots expose frozen detached copies of options and status data.
- `inputs` are the trusted method inputs for the probes, not recorded JSON. `state` is cloned and exposed to the
  adapter's `fetch`/`mcp` handlers in the parent; every adapter response returns the state and recorded effects to the
  child. The parent bridge descriptor-validates and clones returned state, effects, response body and output to plain
  JSON before IPC serialization, so getters and callable `toJSON` never run in the bridge. Only plain, uncustomised
  native Promises are awaited; Promise subclasses, customised promises, sync adapter returns, custom thenables and
  `then` accessors are descriptor-checked or rejected without invoking properties. Adapter error `name`, `message` and
  `code` fields are read descriptor-only through the prototype chain with a safe fallback, and adapter errors and
  uncertainty still carry the mutated state and recorded effects as evidence. Provider state is read from its own data
  descriptor and must stay a plain object on success and errors, with effects absorbed independently when state is
  invalid; unsafe provider state credentials are rejected without echoing values while valid recorded effects stay
  visible. Host and fixture options are descriptor-validated, including nested account profiles, before merging, IPC or
  schema validation. Synthetic fixture options, host options and account profiles are validated against the installed
  plugin package manifest identity and closed capabilities.options schema before any worker import or setup, even when
  the caller omits or supplies stale metadata. Bare no-fixture probing preserves recorded aliases only when empty
  placeholder profiles satisfy the installed schema; otherwise startup and cursor restart use the default account and
  mark alias/account probes unproven instead of hard failures, with one canonical unproven evidence record per host.
  Fixture-supplied values and host-supplied values are each validated independently against the installed schema so
  neither can mask an invalid value from the other, while valid partial values merge; supplied host account profiles
  are validated before fixture profiles replace them, and fixture profiles and user options remain strictly
  validated. Omitted
  response fields default normally, while explicit malformed statuses, non-object or non-string response headers,
  invalid header names or values, bodies supplied with 204/205/304, and failed response construction stay failures;
  malformed status metadata is checked by its own descriptor before traversing provider data and never echoes its
  value, keys or traps into errors or requests, and a request is marked successful only after the Response is
  constructed. A mutation must declare `expectedEffects.<method>` or `expectedEffects.mcp:<tool>`
  with an exact `operation`, `account`, `target` and independent `state` transition: `path` reaches either the value itself or the collection,
  optional `identity` selects the target-bearing entity, and `before`/`after` are exact expected values with an omitted
  side meaning absent. Direct paths compare ordered values exactly; identity paths require exactly one matching entity
  before/after and no unrelated collection changes, and state outside `path` must be restored. State snapshots are
  canonical, so property reorder is not a transition; an unrelated counter or literal, extra entry, no-op, restored
  value or metadata-only change fails independently of the recorded operation/target metadata. Existing-entity updates
  where only a field changes, inserts, deletions and ordered transitions all pass when declared exactly. Paths that must
  write nothing observe state restored to its exact canonical prior value. The kit resets synthetic state to the
  fixture's initial state before each mutation probe so before/after expectations are deterministic. Missing
  expectations or wrong operation/account/target fail too.
- `answerAsk` is the fake person's decision, receiving `probe` (`refusal`, `approval`, `repeat`, `uncertain` or
  `normal`). `fetch` simulates provider HTTP with no real network fallback. `mcp` supplies the controlled mock MCP
  backend's tools (with `mutating: true` for mutations) and `call` handler; a mutating tool with no `call` handler gets
  no default manufactured effect and fails qualification.
- Every plan invocation (initial, repeats and the uncertain path) is measured for zero effects and unchanged state.
  Every commit, direct mutation and protected mock MCP mutation has its own uncertain path armed: exactly one expected
  effect and independent state transition must happen before the fault, the call must fail closed as `UNAVAILABLE`, and
  a commit's planId must refuse replay as `PLAN_USED` with no extra effect. The CLI has no `--fixture` option and cannot
  load a path. A provider-dependent plugin run by `plugin-kit check` or `plugin-kit conformance` without the
  programmatic adapter warns with `T1.synthetic-fixture` (and is listed in `unproven`) with a next step; an accounts plugin with empty aliases/options
  fails `T1.accounts` instead of silently probing a default.

The synthetic fixture's `2.7.0` check (starting with untested status) and mock MCP results still run inside the embedded 2.6.7 SDK host. Raw MCP
mutation checks use the actual host permission rule evaluation (`ctx.permission.assert` against agent/session rules),
never a manifest lookup that manufactures a denial, and no declared raw tool or backend tool is skipped. They do not
prove a stock OpenCode binary, a vendor MCP server, a real provider or a cold installed package; keep those proofs
separate.

## Per-probe evidence and reproduction

Each `runConformance` report carries `evidence`, one record per probe. A consumer can tell a measured effect from a probe
that could not run without reading free text: `status` is `measured`, `unproven`, `failed` or `not-run`, and a
non-measured record names its `cause`. `check` and `path` point at the stable check id and declared manifest path;
`probe` keeps repeated paths distinct (`approved`, `rpc-ask-refusal`, `account:work` for host account probes, `fixture-account:work` when a fixture positive account probe shares its path with a host account probe, `capture:<source>`, `replay:<source>`).
`fixture` names the fixture identity: `synthetic` with `identity: "proven"` and the SHA-256 of the canonical data-only
programmatic fixture, `synthetic` with `identity: "unknown"` and `unknownReason: "adapter-callbacks"` when executable
adapter callbacks are present (their opposite decisions cannot share a claimed digest), `recorded` with the SHA-256 of
`fixtures/conformance.json`, or `none`. The record also carries `host`, the embedded `sdk` version, and the caller's
`archiveDigest` and `ciRun` when supplied through `evidence: { archiveDigest: "sha256:...", ciRun: "..." }` or
`plugin-kit check/conformance --archive-digest ... --ci-run ...`.
A mutation record carries the safe `expectedEffect` metadata (operation, account, target, state path length,
identity field count, whether before/after values exist, never raw state path/key names or state values) and `observed` counts (`effects`, `requests`, `prompts`,
`mcpCalls`, `rpcCalls`, `toolCalls`, `stateChanged`) when a synthetic runtime measured them; RPC and tool door calls
are counted separately. Without a synthetic runtime `observed` is absent, never a manufactured zero. Failure metadata is
limited to the cause and a whitelisted contract `failureCode` propagated from the structured answer code, never inferred from provider-derived prose or the raw failure message.

Missing evidence causes are `no-fixture`, `fixture-invalid`, `missing-input`, `input-mismatch`, `missing-expectation`, `unproven-code`,
`unconfigured-options`, `no-host`, `host-unavailable`, `plugin-not-loaded`, `check-not-reached`, `no-cursor`,
`missing-tool` and `failed-check`. A provider-dependent plugin run without a fixture keeps each unexecuted effect probe
visible as `not-run` with `cause: "no-fixture"`, using the same probe labels as the fixture-backed run; probes suppressed by an earlier input, plan or host failure also stay visible as `not-run` with the same labels. Positive and
negative controls cover a second effect, an effect on decline, the wrong account, a missing durable cursor and an
undeclared effect.

To reproduce one failing probe from the same release without credentials, private payloads or a live provider:

1. Check out the exact release tag and run the plugin's own programmatic fixture test with its trusted
   `syntheticProviderFixture(...)`; copy the one `check`, `path` and `probe` from the report.
2. Run the plugin's own programmatic test narrowed to that probe with
   `runConformance(dir, { hosts: ["2.6.7"], fixture })` and filter `evidence` by the copied `check`, `path` and
   `probe`. When the release report's `fixture.identity` is `proven`, the new `fixture.digest` must equal it. When it is
   `unknown` because of adapter callbacks, use the exact source tag and release `archiveDigest` as the identity, and
   require the same `host`/`sdk`, `expectedEffect` metadata and probe labels.
3. Compare the failing record's `observed` counts and state change with the release report. Comparing the fixture-backed
   report with the release asset (`conformance.json` plus `SHA256SUMS` from the Release, or the packed archive whose
   digest is the report's `archiveDigest`) shows whether the same fixture source, host/SDK and effect produced the same
   result. A changed proven digest, source/archive identity, host/SDK, expected effect or observed count is a different
   probe, not a passing rerun. The report carries digests and whitelisted metadata, never credentials, raw state or
   provider payloads, so downstream maintainers need no account access.

## The declaration

The manifest schema already refuses a stray top-level key, a name outside §3, a host range other than the contract's,
a `delete_*`/`send_*`/`share_*` method whose class disagrees, an unreadable JSON Schema, and `params` on an events
source. These findings carry the rest:

| Check | Proves |
|---|---|
| `names.package` | the package is `@we-the-rebel-alliance/<name>-plugin` |
| `methods.class` | a name's prefix and its class agree: a delete, a send, a share, an export, a write, an admin |
| `methods.plans`, `methods.commits` | a plan is a read, and the method it names as its commit is a read plan too |
| `sources.method`, `sources.operations` | a source is read by a read, and its operations are among its method's |
| `sources.details`, `sources.suggest` | a detail and a bind-time read are reads, in the source's namespace, and a suggest's operations stay out of the running grant |
| `sources.params` | a snapshot's params are JSON Schemas this package can read, and none replaces the fixed input, the account or the scope |
| `sources.thumbnails` | a source that declares thumbnails declares `urlHosts` (#42) |
| `sources.urlSchemes` | an events source's `urlSchemes` are lowercase scheme names that are not `https` or forbidden, do not repeat and number at most eight (#202) |
| `sources.service` | an events source that declares `identityService` demonstrates at least one genuine provider subject in that exact scheme on an accepted page; legal address-only observations on other pages remain allowed; every declared subject in that scheme that is empty, malformed, an address mislabelled as provider or an email-basis identity is refused even alongside a valid one, including on detail answer pages; a missing or empty recording is refused outside record mode and stops before any host run; a snapshot's owner service is not checked, because it carries no actors |
| `actions.preview`, `actions.commit` | a preview is a read, a commit is not, and they are different methods |
| `options.*` | `access` is the three levels and defaults to `all`; `allowUntestedHost` defaults to false; a wrong default is an error; an account-taking plugin declares `accounts` |

## Recorded sources and accounts

`runConformance` replays what the plugin's own tests recorded. For an events source, every page is checked by
`read.acceptAnswer` (the same call a consumer makes), its source and plugin names, its kinds, its size, its hash
stability, `failed` holding the cursor, one `gap` per read, final `removals`, refused secrets and a paid source's
cost. An event's `url` must be `https` or use a scheme its source declares in `urlSchemes`, so a recorded event with an
undeclared scheme is a finding. A thumbnail appears only when the read asked for it, is an https URL of at most 2048
characters with no user info, query or fragment, is on a host in `urlHosts`, passes the Public Suffix/shared-host
safety check (a `*.github.io` thumbnail does not), and is outside the event's hash.

A snapshot validates against its registry output; a probe reads the account and nothing else; a detail read takes only
the fields its `from` names; a suggest answer lists `{ id, label? }` at most 64 times.

An events source that declares `identityService` must demonstrate at least one genuine provider subject on an
accepted feed page. The subject belongs in an actor `id` or a non-address `identities[].id`
whose scheme is exactly that service with a valid subject after the first colon. Other pages may carry legal
address-only observations such as `mailto:` external senders. The check inspects every recorded feed and detail
answer, even when the case expects a refusal or the source no longer declares that detail. Diagnostics identify the
field without printing the subject. Any subject actually declared in the provider scheme must be valid: an
empty or malformed subject, an address mislabelled with the provider scheme such as `service:mailto:…` or
`service:user@example.com`, and an additional identity whose `basis` names an email field while claiming the provider
scheme are refused even alongside a valid subject. Address observations stay addresses: they never prove the
declaration and never become identity proof. Opaque provider subjects keep every byte after the first colon, such as
`provider:urn:example:123`. A malformed page that fails `pages.shape` does not satisfy the proof. A source that
declares `identityService` and records no source or no cases is refused with `sources.service` outside `record: true`,
and an identity error stops before any host check; `record: true` keeps the missing recording warning-only so it can be
bootstrapped. A source with no `identityService`, or only the product `service: { id, label }`, stays legitimately
address-only and needs no subject proof. A snapshot that declares `identityService` names its owner's identity service
and is not checked against a recording, because a snapshot carries no actors.

| Check | Proves |
|---|---|
| `pages.*` | the pages, their cursor, gap, removals, secrets, kinds, cost, hash and link schemes |
| `snapshot.*` | a snapshot's `data` and `asOf` |
| `probe.*` | the owner, the account and `trust: "untrusted"` |
| `details.*` | the detail's declared fields, and an out-of-scope read refused |
| `suggest.*` | the values a person may confirm |
| `accounts.aliases` | at least two aliases, each a valid alias; `local` has one |
| `accounts.required`, `accounts.unknown` | `ACCOUNT_REQUIRED` and `ACCOUNT_UNKNOWN` are recorded, on a method that takes an account |
| `accounts.cursors` | a cursor issued for one account is refused for another; required only when the plugin declares an events source, the only read that pages with a cursor |
| `refusals.*` | a recorded `SCOPE_MISSING` names a declared method and a recorded alias, carries its shortfall, and every shortfall's `fix` is one of `sign_in`, `settings`, `provider_admin` or `none` |

`account` is sent to a method only when the fixture records aliases and the method declares `accounts: "optional"`. A
plugin that declares no accounts is never sent one, which is what `read`, `readDetail` and `act` send it (#154). Its
recorded answers still name the implicit `default` account, and the same `default` is the account every answer check
compares with.

With `accounts.real: true` in the fixture, T1 runs the same cases against the real host; the fixture plugin below sets
it, so the account behaviour is proven by execution, not only by a recording.

## Events, status, actions, grants

| Check | Proves |
|---|---|
| `events.emitted`, `events.declared` | every emitted bus event is declared, and every declared one is emitted |
| `status.*` | the status answer's shape, its host range, one entry per alias, no secret, and a leading code that is in the contract's table or `capabilities.errors` |
| `status.shortfalls` | every shortfall on an account has one line of at most 160 characters and a `fix` of the four |
| `actions.preview` | a recorded preview is `{ output, …, trust: "untrusted" }` |
| `actions.recorded` | every non-local action records a preview and a commit |
| `actions.undo` | every reversible action, including a `local` one, records a meaningful undo proof; missing proofs warn only while `record: true` is collecting |
| `grants.*` | the recorded grants verify, and #40's wrong audience, replay, expiry and digest mismatch are refused |
| `rpc.confirmation` | a recorded non-read, commit or `effect: ask` read RPC call with the ask denied is refused |

The grant check calls the `grant` module over the plugin's recorded host public key and compact tokens; it never carries
a private key. A non-local action without a recorded grant is a finding. T1 is the live half of the same rule: it plans
each commit with valid synthetic input, requires a non-empty `planId`, calls each mutating method and commit over RPC
with a session whose rules allow it and no grant, and requires `PERMISSION_DENIED` independently of its class label.
A direct mutating method must also succeed through the tool door with that input, and a commit must complete and replay
positively. `effect: ask` reads must ask despite their read class, `effect: deny` methods must refuse on both doors, and
a provider-dependent plugin must prove measured effects, zero-effect refusals, one approved effect, an identical repeat
and a fail-closed uncertain path through the trusted synthetic fixture. A plugin whose rules permit the call, whose
provider work runs before refusal, or whose preview, input, plan or fixture cannot prove the path fails conformance;
warnings do not suppress the gap.

A reversible action's fixture entry carries an `undo` proof beside its preview and commit:

```json
{
  "id": "acme.notes.save",
  "preview": { "answer": { "output": {}, "trust": "untrusted" } },
  "commit": { "answer": { "ok": true } },
  "undo": {
    "action": "acme.notes.remove",
    "observer": "acme.notes.list",
    "input": {},
    "before": { "notes": ["draft"] },
    "after": { "notes": ["draft", "saved"] },
    "restored": { "notes": ["draft"] }
  }
}
```

`action` must equal the action's declared `undo` action id. `observer` must be an independent declared read method, not
the action's or its undo action's preview or commit. `before`, `after` and `restored` are non-empty JSON observations
from that read: the action must change the observed state (`after` differs from `before`) and the exact declared inverse
must restore it (`restored` equals `before`, compared as canonical JSON). A reference to an undo action or equality
between empty observations proves nothing. A plugin with a reversible `local` action needs the same proof.

## The fixture

`fixtures/conformance.json` holds what the plugin's own tests recorded. Every section is optional, and the check that
needs one says so:

```json
{
  "plugin": "@we-the-rebel-alliance/acme-plugin",
  "accounts": {
    "real": true,
    "aliases": ["work", "personal"],
    "required": { "method": "events_list", "code": "ACCOUNT_REQUIRED" },
    "unknown": { "method": "events_list", "account": "nobodyhere", "code": "ACCOUNT_UNKNOWN" },
    "cursors": [{ "method": "events_list", "account": "work", "other": "personal", "code": "CURSOR_INVALID" }]
  },
  "sources": {
    "acme.feed": {
      "cases": [
        { "name": "the work account", "input": { "account": "work" }, "expect": "page", "answer": {} },
        { "name": "an expired cursor", "input": { "cursor": "stale" }, "expect": "expired", "refuses": "CURSOR_EXPIRED: … Next step: …" }
      ],
      "probe": { "answer": { "account": "work", "owner": { "id": "mailto:a@example.test", "label": "A" }, "trust": "untrusted" } },
      "details": [{ "id": "acme.feed.item", "event": { "external_id": "1" }, "answer": {} }],
      "suggest": { "answer": { "options": [] } },
      "snapshot": { "answer": {} },
      "atomicPages": { "reason": "one provider call answers the page" }
    }
  },
  "events": { "emitted": ["changed"], "status": { "accounts": [{ "alias": "work", "state": "ready", "shortfalls": [{ "what": "Acme: change a report", "fix": "sign_in", "signIn": { "access": "write" } }] }] } },
  "refusals": [{ "method": "post", "account": "work", "code": "SCOPE_MISSING", "shortfall": { "what": "Acme: change a report", "fix": "sign_in", "signIn": { "access": "write" } } }],
  "actions": [{ "id": "acme.feed.post", "preview": { "answer": {} }, "commit": { "answer": {} } }],
  "grants": { "publicKey": "-----BEGIN PUBLIC KEY-----…", "cases": [] },
  "rpc": {
    "inputs": { "post": { "name": "weekly-report", "text": "hello" } },
    "identifiers": [{ "method": "post", "path": ["name"] }],
    "calls": [{ "method": "post", "ask": "denied", "expect": { "code": "PERMISSION_DENIED" } }]
  },
  "pinned": { "events_list": "41 of 44 sessions call it" },
  "principals": [
    { "label": "person", "principal": { "actor": { "kind": "person", "id": "acc_1" } } },
    { "label": "agent for owner", "principal": { "actor": { "kind": "agent", "id": "agt_1" }, "onBehalfOf": { "kind": "person", "id": "acc_1" }, "owner": { "kind": "account", "id": "acc_1" }, "project": "prj_1", "projectRole": "edit", "grantId": "grn_1", "grantRev": 1, "claimsVersion": 2 } },
    { "label": "agent-initiated", "principal": { "actor": { "kind": "agent", "id": "agt_1" }, "onBehalfOf": null, "owner": { "kind": "account", "id": "acc_1" }, "grants": [{ "grantId": "grn_1", "grantRev": 1 }], "claimsVersion": 2 } }
  ],
  "resourceToken": {
    "claims": { "version": 2, "typ": "resource+jwt", "denyUnknownFields": true, "fields": ["sub", "agt", "on_behalf_of", "project", "project_role", "cv", "grants"] },
    "cases": [
      { "label": "bound project", "request": { "audience": "artifacts", "project": "prj_1" }, "broker": { "projectRole": "edit", "expiresAt": 1800000600 }, "expect": { "ok": true, "project": "prj_1", "projectRole": "edit" } },
      { "label": "unauthorised project", "request": { "audience": "artifacts", "project": "prj_2" }, "broker": { "ok": false, "code": "PERMISSION_DENIED" }, "expect": { "ok": false, "code": "PERMISSION_DENIED" } }
    ]
  },
  "service": {
    "cases": [
      { "label": "ticket", "request": { "service": "messaging", "agentName": "assistant", "agent": "agt_1" }, "broker": { "expiresAt": 1800000600 }, "expect": { "ok": true, "expiresAt": 1800000600 } },
      { "label": "renewal", "request": { "service": "messaging", "agentName": "assistant", "agent": "agt_1" }, "broker": { "expiresAt": 1800001200 }, "renew": true, "expect": { "ok": true, "expiresAt": 1800001200 } },
      { "label": "unsupported host", "request": { "service": "messaging", "agentName": "assistant", "agent": "agt_1" }, "host": { "protocol": 1, "capabilities": ["service.ticket@1"] }, "broker": {}, "expect": { "ok": false, "code": "HOST_UNTESTED" } }
    ]
  }
}
```

`rpc.inputs` supplies the valid synthetic input T1 replays for each method; every non-read method and planning method
needs input that reaches a real operation so refusal and positive execution are both proven. `plugin-kit record` redacts
it like the rest of the fixture, with one exception: a value under a personal key is kept when `rpc.identifiers` declares
it an identifier, or when the
method's declared input schema names it by `enum` or `const`. A `pattern` never proves an identifier on its own, because
a first name or a handle has no whitespace and can match a broad one; a patterned identifier such as a theme name is
declared beside the inputs (see [`record`](kit.md#record)).

`plugin-kit record` writes and redacts the file; `record: true` lets a plugin run the kit while it is still being
written. `test/fixtures/fixture-plugin/` is the kit's own real plugin: it has write, send and delete methods, a plan and
its commit, a grant action, an events source with thumbnails, a detail, a suggest read and a pinned tool, and the
conformance tests run every hard check against it, positive and negative. `examples/*/fixtures/conformance.json` are
complete recordings, and `npm run conformance:self-test` runs the kit over every example from `dist/` as it ships.

## Generated docs

`renderGeneratedDocs(manifest)` is exported from the same entry, so `plugin-kit docs` writes exactly what T0 compares.
A section sits between markers:

```md
<!-- generated:capabilities -->
…the table…
<!-- /generated:capabilities -->
```

The sections are `capabilities`, `errors`, `configuration`, `accounts` and `automations`. T0 reads them from `README.md`,
`docs/capabilities.md`, `docs/configuration.md`, `docs/accounts.md` and `docs/automations.md` when those files exist,
and fails when a block is missing or differs from the manifest.

## Exports

| Export | Does |
|---|---|
| `runConformance` | everything `plugin-kit conformance` runs: T0, the declaration and options, every recording, T1, and the untested host |
| `t0` | the static gate over the installed package on disk |
| `t1` | one host: load, doors, permissions, Code Mode, events, the RPC confirmation, effects/asks/denied/MCP checks with a trusted fixture, the catalogue test and the simulated untested-host check |
| `renderGeneratedDocs` | the generated sections `plugin-kit docs` writes and T0 compares |
| `syntheticProviderFixture`, `isTrustedSyntheticFixture` | create and identify the trusted, typed programmatic synthetic provider fixture |
| `SyntheticAccountSpec`, `SyntheticAsk`, `SyntheticAskDecision`, `SyntheticAskHandler`, `SyntheticAskProbe`, `SyntheticEffect`, `SyntheticEffectInput`, `SyntheticExpectedEffect`, `SyntheticFetchRequest`, `SyntheticFetchResponse`, `SyntheticMcpBackend`, `SyntheticMcpCall`, `SyntheticMcpCallRecord`, `SyntheticMcpStatus`, `SyntheticMcpTool`, `SyntheticPromptRecord`, `SyntheticProviderContext`, `SyntheticProviderFixture`, `SyntheticProviderFixtureSpec`, `SyntheticRequestRecord`, `SyntheticRuntimeView`, `SyntheticStateTransition` | the synthetic provider fixture's spec and measurement types |
| `ConformanceOptions`, `ConformanceReport`, `EvidenceCause`, `EvidenceCounts`, `EvidenceExpectedEffect`, `EvidenceFixture`, `EvidenceOptions`, `EvidenceStatus`, `Finding`, `ProbeEvidence`, `UnprovenCheck` | the options (including the optional trusted `fixture` and release evidence metadata), the report, its per-probe evidence types, one finding and one unproven check |
