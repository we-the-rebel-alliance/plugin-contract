# The plugin standard

What every `<name>-plugin` repository under `we-the-rebel-alliance` must be. A plugin meets the standard when
`npx plugin-kit check` passes in CI and the definition of done (§12) holds. The kit and the contract live in
`plugin-contract`: the package exports the runtime modules and a `plugin-kit` binary. A new plugin starts from the `plugin-template` repository.

## 0. Rules and owners

These rules and the owner table come from the owner's plugin strategy of 24 November 2026; this section supersedes it for
plugin work.

### 0.1 Who owns each job

One owner per job. A neighbour points to the owner and never claims the job.

| Job | Owner | Neighbours, which must point to the owner |
|---|---|---|
| Find or read past OpenCode sessions | OpenCode's session tools, `opencode.session.search` and `opencode.session.read` (`experimental.sqlite_fts`) | utilities' session stopgaps, for status, spend and exact text only |
| Remember things across sessions and people | a shared recall service (hosted and shared) | a hosted MCP server's recall text; OpenCode's home recall setting stays off |
| Scheduled, recurring or event-triggered work | OpenCode automations | boxd `run` (not the default) |
| Parallel work in OpenCode sessions on other boxd machines | `boxd-plugin` | none |
| A helper on the same machine | the `subagent` tool | the `drive-sessions` skill draft, only if an eval shows it helps |
| Messaging people and their agents | `messaging-plugin` | none |
| A third-party service | that service's connector plugin | boxd `run` |
| Stopgaps for missing OpenCode features | `utilities-plugin` | none |

### 0.2 Rules

1. **Need before code.** A plugin or tool exists only if OpenCode cannot do the job (counting flags we can turn on) and
   an eval shows agents do better with it than without it.
2. **Three kinds.** Connectors to outside services; products with their own backend; stopgaps.
   Stopgaps live only in `utilities-plugin`, each names the OpenCode feature that replaces it, and each is deleted when
   that feature ships.
3. **One owner per job,** from the table above. A description names a neighbouring owner in one clause ("Not for X:
   use Y"), and only where agents could mix them up.
4. **A fixed-context budget:**
   - the namespace line is at most 400 characters;
   - each skill description is a non-empty one line of at most 300 characters;
   - no pinned tools by default: at most one per plugin (contract §6), and only when session data shows most of that
     plugin's sessions call it;
   - no files in config `instructions`, and no doc that asks for one;
   - no per-request hooks. The only exception in the family is one product's own protocol (at most 1,600 characters),
     and that product is not on this standard. A cost line belongs in the plugin's `status`, not in a hook.
5. **Hosted MCP server instructions belong to the connector.** OpenCode cannot drop or replace a server's own text. If
   it claims a job another owner has, or asks the agent to act unprompted, the connector counters it in its own
   namespace line. Nothing is filed upstream (OD-15).
6. **Nothing outside a plugin names its tools.** No `AGENTS.md` line, config instruction file or skill outside the plugin
   points at its tools, so nothing is left behind when the plugin is off or cannot start.
7. **Supported OpenCode versions are tested.** T1 passes on every supported host, including the one in use, before a
   release; an untested host starts and reports untested status, refusing only a missing required API by name.
8. **Gates.** These are hard gates in `plugin-kit conformance`, on every pull request:
   - **T0 (static):** namespace line ≤400 characters; each skill is valid UTF-8 at top-level
     `skills/<id>/SKILL.md`, with front matter `name` equal to the directory id and a non-empty one-line description
     ≤300 characters, and every supporting resource is scanned; no text names a tool, action, source or operation that
     does not exist, except a name in `guestTools`; no pinned tool without evidence.
   - **T1 (host):** the plugin loads on every supported host; its permissions hold; an untested host starts and reports
     untested status, refusing only a missing required API by name; and its events pass the catalogue test
     (`T1.telemetry`). Confirmation is independent of method class
     (`effect: ask` reads ask, read-class commits are commits, `effect: deny` refuses on every door), and a
     provider-dependent plugin proves measured effects and refusals through the trusted programmatic
     `syntheticProviderFixture` adapter; the CLI never imports a fixture path, so its absence records a `T1.synthetic-fixture` warning in `unproven` (issue `#236` tracks restoring hard errors once all 39 plugins supply fixtures).
     The `2.7.0` check run by conformance uses a simulated `app.version` inside the embedded 2.6.7 SDK, not a real 2.7.0
     host, and embedded checks (including the controlled mock MCP backend) do not replace a cold stock-binary proof.

   The live cross-plugin routing pack is **not a gate yet**. `opencode-evals` is out of scope for this programme, and
   its preventive HALT of 21 November (a live eval made a real paid call without asking) stays until its containment
   fix lands. A gate that cannot run is not a gate. The routing pack becomes a release gate when the HALT is lifted.

## 1. Repository

| Item | Standard |
|---|---|
| Name | `we-the-rebel-alliance/<name>-plugin`, public, MIT |
| Default branch | `master`, protected by an org ruleset: PRs only, required check `ci`, linear history |
| Owners | `CODEOWNERS`: the plugin's maintainer plus the contract maintainers for `package.json`, `AGENTS.md` and `docs/` |
| Topics | `opencode-plugin`, `plugin-contract`, `<vendor>` |
| Releases | annotated monotonic plain `vX.Y.Z` tags from a plain `X.Y.Z` version (Decision 0092), built in CI by `plugin-kit release` |
| Issues | labels from the org's label set; `plugin-contract` issues are filed in the contract repository |

## 2. Layout

```
<name>-plugin/
  package.json            name, version, exports, files, capabilities (the manifest), devDependencies only
  src/
    index.ts              Plugin.define({ id: "<name>", setup }) → contract.register(ctx, manifest, handlers)
    handlers/             one file per method: events_list, probe, plan/commit, …; pure where possible
    provider/             the provider client: MCP calls, API or CLI; the only place a URL or binary is named
    accounts.ts           the profile schema and credential wiring, through contract `accounts`
    tui.ts                optional; status dialog only
  skills/<name>/SKILL.md  plus skills/<name>-<topic>/SKILL.md as needed
  test/
    unit/                 handlers and provider mapping
    conformance/          recorded fixtures per account (at least two aliases for plugins with accounts)
    host/                 the built bundle in OpenCode, for each tested release
  docs/                   §6
  assets/                 icon.svg, icon-128.png, icon-256.png
  AGENTS.md  README.md  CHANGELOG.md  CONTRIBUTING.md  LICENSE
  .github/workflows/ci.yml, release.yml   thin wrappers around plugin-kit
```

There are no copied scripts. `scripts/` exists only for something truly specific to the plugin, such as gws's native binary
fetch, and the kit checks that none of it duplicates the kit.

## 3. package.json

```json
{
  "name": "@we-the-rebel-alliance/<name>-plugin",
  "version": "0.0.0",
  "type": "module",
  "exports": { "./server": "./dist/index.js", "./tui": "./dist/tui.js" },
  "files": ["dist", "skills", "assets", "README.md", "LICENSE"],
  "repository": "github:we-the-rebel-alliance/<name>-plugin",
  "capabilities": { "version": 2, "plugin": {}, "accounts": {}, "options": {}, "methods": {}, "sources": [], "actions": [], "events": {} },
  "devDependencies": {
    "@opencode/plugin": "2.6.7", "@opencode/sdk": "2.6.7", "@opencode/client": "2.6.7",
    "@we-the-rebel-alliance/plugin-contract": "github:we-the-rebel-alliance/plugin-contract#v0.8.4",
    "typescript": "…", "vitest": "…", "esbuild": "…", "@biomejs/biome": "…"
  }
}
```

- No `dependencies`, `peerDependencies` or lifecycle scripts. The bundle is self-contained: `dist/index.js` (and
  `dist/tui.js`), built with esbuild, with only host modules and Node built-ins left external.
- No app-specific, `sources` or `opencode` keys. Everything an app needs is in `capabilities`.

## 4. Runtime rules

1. **Public API only:** `@opencode/plugin` 2.6.7. The kit's `forbidden` check bans internal APIs. One documented
   exception: utilities' `utilities_sessions_grep` stopgap reads OpenCode's SQLite database over a read-only connection,
   refuses cleanly on an unknown schema, keeps a pinned host range, and is deleted when OpenCode ships exact-text search.
2. **Host range:** `capabilities.plugin.host.opencode` is `2.6.7`. Leave `tested` empty (`[]`) pending stock binary
   verification. Require that evidence and `tested: ["2.6.7"]` for release. Unmodified `2.6.7` has the same
   C3/RPC/storage-CAS limitations as `2.6.6`. An embedded SDK version string is insufficient; conformance's `2.7.0`
   start-and-report-untested check is a simulated `app.version` inside the embedded 2.6.7 SDK, not a real 2.7.0 host. The plugin starts on every other
   host and reports it untested; it refuses only a missing required API and names it.
3. **One `register` call** wires every method through doors 1 to 3. Handlers never touch tools, RPC or permissions directly.
4. **Accounts** through the contract's `accounts` module: profiles in `options.accounts`, names per contract §3, `account` on
   every method that takes one, and `status` names every credential and the provider identity it can read for each alias
   (contract §5).
5. **Access** through the contract's `access` module: default rules after each agent's base allow; agents that lack them
   are named in status, never patched.
6. **Writes:** plan, then commit (`plans` and `commits` in `methods`), or an `actions` preview and commit. Non-local commits are
   confirmed by an OpenCode ask, or by a host-signed action grant verified by the contract's `grant` module. Name the pair
   `plan_<action>` and `commit_<action>`, with the same `<action>`, so the same change reads the same in an audit, a session
   rule and a tool listing (P1-3, contract §4). A commit that already ships under another name stays valid; a new one uses
   `commit_<action>`.
7. **Nudges:** emit `changed` after any write the plugin makes, and on any webhook or push it receives.
8. **Errors:** `CODE: What happened. Next step: What to do.`, from the contract's table. A plugin uses the contract's
   codes. A code that only `status` shows is declared in `capabilities.errors`; no other code is.
9. **Untrusted data:** every answer is marked `trust: "untrusted"`; events are screened for secrets. Status and logs never
   carry credentials, URL query strings or tokens: reasons are redacted and cut to 160 characters.
10. **Transforms** are cheap, synchronous and never throw. Failures are recorded for status.
11. **Greenfield:** no compatibility shims, legacy paths, deprecated aliases or dead code. Delete rather than deprecate.
12. **One endpoint string:** the provider's URL or binary is named once, in `src/provider/`.
13. **Code Mode pin budget:** no method is pinned by default. At most one may be (`pinned: true` in `methods`), only when
    session data shows most of the plugin's sessions call it, and its signature with the namespace guidance stays within
    about 1,000 tokens; every other method is found with `search({ namespace })`. Pinned signatures are sent on every
    turn. The kit measures it.
14. **No per-request hooks** (§0.2 rule 4). Cost and fleet state are read through `status`.

## 5. Options

Every plugin's `options` schema has:

| Option | Type | Default | Meaning |
|---|---|---|---|
| `access` | `all` \| `ask-changes` \| `read-only` | `all` | how much the plugin's methods may do (contract §6) |
| `accounts` | map of alias → profile | one `default` account | plugins with accounts only |
| `allowUntestedHost` | boolean | `false` | reserved, cannot override the beta host check |

Plugin-specific options follow, each with a title, description and default. The kit generates the configuration doc from
the schema and checks that the defaults validate.

## 6. Documentation

All docs are written fresh for the current release, in plain English, for two readers: a person installing the plugin, and an agent
working in the repository. Sections marked *generated* are written by `plugin-kit docs` from the manifest between markers,
and CI fails when they drift.

| File | Contents |
|---|---|
| `README.md` | what it does (one paragraph); install; sign in (one account, then several); access levels; capabilities table *(generated)*; errors table *(generated)*; links to docs |
| `AGENTS.md` | the agent guide, from `AGENTS.template.md` in plugin-contract |
| `docs/capabilities.md` | sources, actions, methods with class and operations, bus events *(generated)*, plus a hand-written note per capability |
| `docs/accounts.md` | the mechanism (integration or MCP), profile fields *(generated)*, sign-in per alias, how to pick an account in a call |
| `docs/configuration.md` | the options *(generated)* and examples |
| `docs/architecture.md` or `docs/development/architecture.md` | layers, the provider client, what is cached, which OpenCode APIs are used; either path is accepted |
| `docs/automations.md` | the timer recipe for each events source, using `tools.<name>.events_list` with a cursor in state, and the suggested cadence *(generated)* |
| `docs/security.md` | what leaves the machine, scopes requested, redaction, the plan/commit flow |
| `CHANGELOG.md` | starts at `0.0.0`; one section per release, written by `plugin-kit release` |
| `CONTRIBUTING.md` | short; points at the plugin standard and the kit commands |

The org's default `SECURITY.md`, issue forms and pull request template come from
[`we-the-rebel-alliance/.github`](https://github.com/we-the-rebel-alliance/.github); a plugin does not copy them.
There is no doc about any one app. App guides live in each app's own repository.

## 7. Skills

- At least one skill: `skills/<name>/SKILL.md`, which says when to use the plugin, how to pick an account, the access levels,
  and the errors' next steps. Where `<name>` collides with a skill the plugin does not own, the main skill is
  `<name>-<topic>` instead (boxd's is `boxd-sessions`, because the boxd VM ships its own `boxd` skill).
- More skills only for distinct workflows (`<name>-search`, `<name>-triage`).
- Skills are visible top-level `skills/<id>/SKILL.md` directories. The front matter `name` must be a genuine string
  equal to `<id>` and `<id>` must be `<name>` or `<name>-<topic>`. Root `skills/<name>.md`, visible top-level
  directories without `SKILL.md`, nested skills, hidden or ignored directories (with or without `SKILL.md`), duplicate
  ids and symbolic links, including a symlinked `skills` root, are refused. A nested `SKILL.md` inside an accepted skill
  is a supporting resource and is scanned with the skill.
- A skill file must be valid UTF-8. Its description must be a genuine non-empty string of one line and at most 300
  characters; an empty folded or literal block is refused. The strict YAML parser and stricter layout are intentional
  and documented in [`conformance`](conformance.md#t0-the-static-gate).
- Skills name tools as `tools.<name>.<method>` and never hard-code an account. Backticked references and every
  supporting resource are checked: foreign namespaces and stale plugin-prefixed names fail, while declared tools,
  actions, sources, operations, guest tools, domains (including reserved `.example` domains) and typed placeholders
  remain valid.

## 8. Tests

| Suite | What it proves |
|---|---|
| unit | handlers, provider mapping, accounts resolution, error mapping |
| conformance | the contract kit against recorded fixtures for at least two accounts, with the T0 and T1 gates (§0.2 rule 8) |
| host | the built bundle loads on stock OpenCode 2.6.7; the methods show up as tools, Code Mode entries and RPC; access rules are generated; status validates. Record `capabilities.plugin.host.tested: ["2.6.7"]` only after installing the packed tarball into stock OpenCode 2.6.7 (`opencode plugin add` + `opencode plugin list` + live tool/RPC smoke check). Embedded SDK harness tests, `syntheticProviderFixture` measured-effect checks and the controlled mock MCP backend do not prove the stock binary or fill `tested` |
| pack | the packed tarball installs with `opencode plugin add` from a local path and starts; keep this cold package proof separate from embedded conformance |

Fixtures are recorded from real accounts with `plugin-kit record`, which redacts them before commit. A
provider-dependent plugin's programmatic tests also pass a trusted `syntheticProviderFixture` with simulated provider
state, method inputs, accounts/profiles, clearly synthetic credentials, a fake ask answer, exact `expectedEffects`
operation/account/target and independently declared target-bearing path/identity before-to-after state transitions for
every mutation; existing-entity updates, inserts, deletions and ordered values are checked exactly, while a no-op,
property reorder, restored value, unrelated counter/literal, extra entry or metadata-only change is not proof, and
no-effect paths observe exact state restoration. The CLI never accepts a fixture path and fails clearly when the adapter
is missing. The conformance report carries per-probe `evidence`: the fixture identity (proven digest or explicit unknown
for adapter callbacks), host, SDK, optional archive digest and CI run, safe expected-effect metadata, observed counts
or missing cause and whitelisted failure code, with distinct probe labels for repeated paths, so a reviewer can
reproduce a failing probe without credentials or a live provider. Host checks run in a fresh disposable
child process with a minimal environment allowlist and empty
disposable HOME/TMP/XDG directories, so synthetic credentials, fetch guards and network-client isolation never overlap
parent or parallel runs; other network clients are blocked and cannot qualify.

**The host harness and OpenCode 2.6.7.** `plugin-kit`'s host harness handles the host behaviour established since
the 2.4 migration (`work/plan/HANDOFF-PLUGINS-2026-11-24.md` §3) and carried forward on OpenCode `2.6.7`:

1. Plugins load in the background: wait, with a bound, for the plugin to be active before the first RPC.
2. The embedded `@opencode/sdk` host never runs automations; only `@opencode/server` starts the scheduler. Tests that
   need a scheduled run use the server host or a scheduler override.
3. `experimental.schedule` is gone; automations live under `/api/experimental/automation`, including `run` at
   `/api/experimental/automation/:automationID/run`.
4. MCP servers with no `protocol` are probed with `server/discover` first, and a 401 ends the attempt (no `initialize`
   follows).
5. Nested Code Mode calls carry their own call id and `codemode: true`.
6. A turn's first tool step can arrive before the turn start.

## 9. CI and release

- `ci.yml`: `npx plugin-kit check` runs lint (biome), typecheck, build, unit, conformance (with T0 and T1), host
  (matrix over `tested`), pack, docs drift, forbidden APIs, and manifest/name checks, on every pull request.
- `release.yml`: pushing a `v*` tag triggers the release workflow (`scripts/release.mjs` in `plugin-contract`, or the
  shared reusable workflow in plugin repositories). Native binaries (gws) carry provenance.

## 10. Security

- Least scopes per profile; the scopes requested are listed in `docs/security.md`.
- No secret in config, docs, fixtures or logs. Headless profiles name environment variables, never values.
- Untrusted content is never followed as instructions, never echoed into status, and never used to pick a tool or a recipient.

### 10.1 The registration connector class

When a plugin may use it. All of these must hold:

1. The provider's protocol needs the value inside the plugin process, and a short-lived access token cannot stand in for it.
2. The kind is one the decision record names. Today that is `telegram` only. A plugin never asks for another plugin's kind.
3. The plugin runs on a managed host whose broker answers the class. A plugin never asks a person for a value the deployment supplies, and never asks the broker for a value the person supplies.

How a plugin holds it:

- Read it through `connectorToken` only, when it is needed, and keep it in memory only. Never write the value the broker returned to disk, a cache, a fixture or OpenCode's credential store. A person's own registration, which the broker does not supply, is the one that OpenCode's credential store holds.
- Never log it. Never put it, or any part or hash of it, in `status`, `probe`, an error message, an event, a tool answer, telemetry, an audit record or a test.
- `status` says only whether a registration is present and whether it is the deployment's or the person's own, and a fixed problem code when it is missing or malformed.
- Never pass it to a model, a skill or a hint, and never send it anywhere but the provider it belongs to.
- Treat it like the session it unlocks: provider text never changes how it is used.

The class and its wire shape are provisional until the identity service settles them; see [Provisional](credentials.md#provisional).

## 11. AGENTS.md

From `AGENTS.template.md`, kept current with the code. The kit checks that its required sections exist.

## 12. Definition of done

- [ ] Repository renamed and transferred, protected, with CODEOWNERS and topics.
- [ ] `capabilities` manifest complete; no app-specific, `sources` or `opencode` key.
- [ ] Accounts: several aliases at once, each signed in separately; `ACCOUNT_REQUIRED` and `ACCOUNT_UNKNOWN` behave.
- [ ] Every method reachable as a tool, in Code Mode, and over RPC; nothing RPC-only.
- [ ] `methods` classifies every tool, including pass-through MCP tools.
- [ ] Access levels verified in host tests.
- [ ] `changed` emitted after writes; status and probe validate.
- [ ] No dead code, compatibility paths or app-specific code.
- [ ] Docs, skills and AGENTS.md written fresh; generated sections match.
- [ ] T0 and T1 pass, including the catalogue test `T1.telemetry`: within the fixed-context budget, no pinned method
  without evidence, no per-request hook.
- [ ] `plugin-kit check` green; clean monotonic `vX.Y.Z` release per Decision 0092 published with `SHA256SUMS` and `conformance.json`, and `host.tested: ["2.6.7"]` recorded once verified on stock OpenCode `2.6.7`.
- [ ] Listed in plugin-contract's `SUPPORTED.md` at the matching version.

