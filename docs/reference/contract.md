# The contract, v0

## This repository's contract

What this repository is for, what it is not for, what it publishes, what it consumes and who runs it. The
[repository style](https://github.com/we-the-rebel-alliance/principles/blob/master/how-we-work/repository-style.md#the-contract)
asks every repository to state the same five lines; this page states them in full before the contract the package
publishes.

- **For:** plugin authors, who declare a provider's capability once and reach every door OpenCode offers, and app
  authors, who discover the installed plugins and read or act under a person's grant. It is also for the people who run
  the conformance kit in a plugin's CI.

- **Not for:** a plugin's own provider calls, which live in its `we-the-rebel-alliance/<name>-plugin` repository, with
  a new plugin starting from [`plugin-template`](https://github.com/we-the-rebel-alliance/plugin-template); the OpenCode
  host, whose own repository holds sign-in, permissions, sessions, scheduling and transport; or an app's placement,
  rendering, consent screens, cadence and caches, which each app holds in its own repository. This repository is the
  language between a plugin and an app, not either side of it.

- **Publishes:** a non-draft GitHub Release for each plain `vX.Y.Z` tag matching `X.Y.Z` (Decision 0092), holding:

  - `plugin-contract-<version>.tgz`, the package as `npm pack` makes it, implementing contract v2 and manifest wire
    version 2;
  - `plugin-contract-conformance-<version>.mjs`, the conformance kit as one ES module, at the same package version;
  - `plugin-contract-schemas-<version>.json`, every JSON Schema the package publishes, with `manifestVersion` 2;
  - `SHA256SUMS`, the SHA-256 digest of each payload.

  Nothing is published to npm. A consumer pins the tag, as `github:we-the-rebel-alliance/plugin-contract#v0.8.4` does,
  and the committed `dist/` means that install runs no build. The docs site is published separately to GitHub Pages
  from `master`, not as a release artefact.

- **Consumes:** nothing from another repository at runtime: `dist/` imports only Node built-ins. It bundles zod 4.6.7
  (MIT), pinned in `package-lock.json` by version and integrity digest, and the Public Suffix List (MPL-2.0), vendored
  from <https://publicsuffix.org/list/public_suffix_list.dat> on 2026-11-13 with no version pin. Its build and tests use
  OpenCode's `@opencode/plugin` and `@opencode/sdk` 2.6.7, the host API it targets, pinned exactly in `devDependencies`
  and `package-lock.json` with their integrity digests, and the rest of its toolchain from npm, pinned the same way. Its
  workflows pin every action by commit and actionlint 1.7.12 by version, checked against its release's SHA-256
  checksums.

- **Run by:** the plugins that consume it, each pinning an exact release tag and bundling the runtime modules it
  imports; [`plugin-template`](https://github.com/we-the-rebel-alliance/plugin-template) pins a release tag as the
  starting point. `deploy` runs the plugins, not this package.

### The line in code

From OpenCode it takes the published `@opencode/plugin` and `@opencode/sdk` 2.6.7 host API, and the conformance kit
loads a plugin through OpenCode's own resolver. From a plugin or an app it takes nothing: it imports no host, plugin or
app internals. A plugin or app bundles only the entry points it imports from this package, and `dist/` imports only
Node built-ins.

The rest of this page is the contract the package publishes: the contract between OpenCode plugins and the apps that
use them. It is greenfield at v0: no compatibility shims, no legacy aliases, nothing deprecated. The repository is
`we-the-rebel-alliance/plugin-contract`, with `master` as its default branch, and the runtime is OpenCode `2.6.7`.

**Rollout rule (readers first):** any release that adds a new field to a page or a manifest goes to the plugins that
**read** them first, and only once those readers are published to the plugins that **write** them. Every release note
states explicitly whether it adds such a field.

## 1. Principles

1. **Capability, runtime and experience have separate owners.** The plugin owns what a provider can do. OpenCode owns
   identity, permission, execution, scheduling, transport and notification. Each app owns placement, rendering, consent screens,
   cadence, budgets, caches and cursors. The contract is only the language between plugin and app.
2. **Declare meaning, never placement.** A manifest says what a plugin reads and does, how risky each call is, and which accounts it serves.
   It never names an app. An app-only hint is allowed only as an `x-<app>` key, which every other app ignores and no
   app may require.
3. **One implementation, wired doors.** Every method is written once and exposed through the wired doors (`register` wires agent tool, Code Mode, RPC and bus events; `accounts` wires vendor MCP servers, and OpenCode `2.6.7` handles MCP Events natively) (§9).
4. **Consent is the unit of trust; OpenCode enforces it.** A grant compiles to OpenCode session rules. The plugin's
   `access` option is the ceiling. Hosts and brokers may only narrow.
   - A host shows a person's sign-in choice and may preselect it. It never answers it for them; its own settings answer
     only what identifies the deployment, such as an OAuth client id or a redirect.
   - A host that narrows says so. A call refused because of the host's own options is a `settings` shortfall, never
     "sign in again".
5. **Pull is the truth; push is a nudge.** Cursors and snapshots carry correctness. Bus events, MCP Events and webhooks only
   make things faster.
6. **Many accounts, always.** Every plugin that signs in to a provider supports several named accounts at once (§5).
7. **One name everywhere.** A plugin's `<name>` is its repository, package, namespace, ids, servers and events (§3).
8. **Proven in CI.** Every plugin passes the conformance kit with recorded fixtures before it releases.

## 2. Who owns what

| Concern | Owner | How |
|---|---|---|
| Provider calls, normalising, honest cost, conformance | Plugin | contract library |
| Manifest, data model, outputs, errors, grants, access semantics, accounts model, conformance | Contract | this package |
| Sign-in and credentials | OpenCode | `ctx.integration`; `/api/integration/*`; `Integration.Info.connections`, `credential.switched` |
| Permission enforcement, sessions, risky-call asks, forms | OpenCode | permission rules; `ctx.permission.assert`; `/api/session/{id}/permission/*`, `/api/session/{id}/form/*` |
| Running a call | OpenCode | `ctx.tool` (namespace, permission, `codemode`) |
| Typed API for apps and scripts | OpenCode | `ctx.rpc.register` → `POST /api/rpc/{rpcID}/{method}` |
| Notifying apps | OpenCode | RPC events → `rpc.<rpcID>.<event>` on `/api/event` |
| Scheduling, push into agents | OpenCode | automations (`at`, `every`, `cron`; prompt, code, shell); MCP Events → event automations |
| Plugin state | OpenCode | `ctx.storage` |
| MCP servers, skills, commands | OpenCode | `ctx.mcp.transform`, `ctx.skill`, `ctx.command` |
| OpenCode's own UI | OpenCode | GUI plugins (`Panel`, `SettingsPage`, `Command`, `Slot`) and TUI plugins; optional for a plugin |
| Placement, rendering, consent screens, cadence, cursors, caches, budgets | Each app | its own bindings, keyed by capability ids |

## 3. Names

A plugin has one `<name>`: lowercase letters and digits, 1 to 31 characters, no hyphen (a hyphen separates an account
alias). Everything derives from it. A one-letter name is valid: `x` is a plugin name, and `x-<app>` is a manifest
extension key; the two never share a namespace.

| Thing | Form | Example (`slack`, account `work`) |
|---|---|---|
| Repository | `we-the-rebel-alliance/<name>-plugin` | `slack-plugin` |
| Package | `@we-the-rebel-alliance/<name>-plugin` | |
| Install | `opencode plugin add github:we-the-rebel-alliance/<name>-plugin#beta-v0.0.N` | |
| OpenCode plugin id | `<name>` | `slack` |
| Tool namespace (Code Mode) | `<name>` | `tools.slack.events_list` |
| RPC id | `<name>` | `/api/rpc/slack/events_list` |
| Permission action | `<name>.<method>` | `slack.events_list` |
| Permission resource | `<alias>:<operation>` | `work:conversations.history` |
| Capability id | `<name>.<capability>` | `slack.mentions` |
| Integration (plugin-held credentials) | `<name>` for `default`; `<name>-<alias>` | `gws-work` |
| MCP server (vendor OAuth) | `<name>` for `default`; `<name>-<alias>` | `slack-work` |
| MCP tool permission | `<server>_<tool>` | `slack-work_slack_send_message` |
| Bus events | `rpc.<name>.<event>` | `rpc.slack.changed` |
| Skills | `<name>` or `<name>-<topic>` | `slack-search` |
| Status command | `/<name>` | `/slack` |

## 4. The manifest

One top-level `capabilities` key in the plugin's `package.json`. It is read **from the installed package on disk**,
validated strictly, and hashed (`sha256:` of canonical JSON). A session grant binds the full hash. Compare [consent hashes](manifest.md#canonical-hashing) separately. Nothing said over RPC is trusted as a manifest.

A package may also ship [presentation.v1.json](presentation.md) beside the manifest for connection screens and artwork.
It references manifest icons by index. Updating display copy leaves the grant hash unchanged. The host still checks
the installed package, discovers methods and verifies the selected account. Display metadata has no authority.

```json
"capabilities": {
  "version": 2,
  "plugin": {
    "name": "gws",
    "title": "Google Workspace",
    "summary": "Gmail, Calendar, Drive, Docs and Sheets.",
    "vendor": { "id": "google", "name": "Google", "domain": "google.com" },
    "icons": [{ "src": "assets/icon.svg", "type": "image/svg+xml" }],
    "host": { "opencode": "2.6.7", "tested": [] }
  },
  "accounts": {
    "via": "integration",
    "profile": { "$ref": "#/options/properties/accounts/additionalProperties" },
    "owner": "mailto"
  },
  "egress": {
    "hosts": ["gmail.googleapis.com", "*.googleapis.com"],
    "authorization": ["accounts.google.com", "oauth2.googleapis.com"]
  },
  "options": { "type": "object", "properties": { "access": {}, "accounts": { "type": "object", "additionalProperties": {} } } },
  "methods": {
    "status":      { "class": "read", "accounts": "none",
                     "description": "Read the plugin's state and its accounts.",
                     "input": { "type": "object", "properties": {}, "additionalProperties": false } },
    "probe":       { "class": "read", "accounts": "optional", "operations": ["gmail.users.getProfile"] },
    "events_list": { "class": "read", "accounts": "optional" },
    "plan":        { "class": "read", "plans": true, "accounts": "optional" },
    "send":        { "class": "send", "commits": "plan", "accounts": "optional" },
    "mcp:*":       { "class": "read" }
  },
  "sources": [
    {
      "id": "gws.gmail", "kind": "events", "reads": "message", "method": "events_list", "input": { "source": "gmail" },
      "category": "email", "service": { "id": "gws.gmail", "label": "Gmail" },
      "operations": ["gmail.users.history.list", "gmail.users.messages.get"],
      "cadence": { "suggestMinutes": 2 }, "signals": ["bus"],
      "private": true, "cost": { "class": "free" }, "maxBytes": 262144
    }
  ],
  "actions": [
    { "id": "gws.gmail.send", "title": "Send message", "description": "Send the reviewed message.", "reversible": false, "effects": ["notify"], "preview": "plan", "commit": "send",
      "input": { "type": "object" }, "output": { "type": "object" } }
  ],
  "events": { "changed": {}, "status": {}, "account": {} }
}
```

| Key | Meaning |
|---|---|
| `version` | The manifest's wire version, `2`. Independent of the package's semver. |
| `plugin` | Identity, title, summary, vendor, icons, and the OpenCode range with its tested releases. Replaces the old `opencode` and app-specific keys. |
| `accounts` | How accounts work (§5). Absent: the plugin signs in to nothing. |
| `audiences` | Optional. Up to 16 target audience names (`^[a-z][a-z0-9._-]{0,63}$`) that `call.resourceToken(audience)` may request. |
| `service` | Optional host-neutral service-embedding declaration: `protocol: 1`, declared `capabilities` (`ticket`, `renewal`, `wake`, `delivery`, `narrow`, `announcement`) and optional required host `requires` capabilities (#217). |
| `egress` | Optional. The hosts the plugin calls, and the authorisation server a sign-in uses, for a host to review and later enforce. Absent: the plugin declares none. |
| `options` | JSON Schema of the plugin's options. Titles and descriptions double as form labels. Must include `access`; must include `accounts` when `accounts` is declared; may include `allowUntestedHost`. |
| `methods` | Every callable: contract methods, plugin tools and pass-through MCP tools (`mcp:<tool>` or `mcp:*`) (§6). |
| `toolList` | Optional. `{ "stable": true }` when the tool list never changes, or `{ "changesOn": [...] }` with the closed list of events that do: `sign_in`, `sign_out`, `account_change`, `credential_refresh`. Absent: a host may list again on any event. |
| `sources` | Read capabilities an app can bind to (§7). |
| `actions` | Writes an app can offer a person (§8). |
| `events` | The bus events the plugin emits (§10). |
| `errors` | Optional. The plugin's own error codes, each `{ surface, meaning }` (§12). |
| `guestTools` | Optional. Tools a plugin's helper adds on another machine, such as the boxd guest's `done`: names T0 accepts in the plugin's text, never methods it registers (§16). |
| `x-<app>` | Optional app-only hints. Never required, never read by another app, never read by the conformance kit beyond its name. |

`egress` is a declaration a host reviews; this contract does not enforce it. `hosts` names every endpoint host the
plugin reads from or acts on, including a vendor MCP server, an upload host and any host a bundled binary calls.
`authorization` names the OAuth authorisation server and token endpoint a sign-in uses, including one discovered at
sign-in; it is empty when sign-in is a key. Each entry is a lowercase DNS name of at least two labels, with no scheme,
port or path, and no wildcard except a leading `*.` for subdomains; at most 253 characters, each label at most 63, and
not an IPv4 address. A host shown in an event's link belongs in a source's `urlHosts`, not here; a scheme other than
`https` belongs in the source's `urlSchemes` (see [the manifest](manifest.md#link-schemes)).
[The manifest](manifest.md#egress) gives the full shape and the rules.

## 5. Accounts

Every plugin that signs in supports several named accounts at once, such as `work` and `personal`.

- **Alias:** `^[a-z][a-z0-9]{0,31}$`. The account with no alias is `default`.
- **Profiles:** option `accounts`, a map of alias to profile. The profile's schema is the plugin's (for example gws's
  `mode`, `enabledServices`; elevenlabs's `region`; github's `host`). With no `accounts` option, there is one `default`
  account.
- **Mechanism** (`accounts.via`):
  - `integration`: the plugin holds the credentials. One OpenCode integration per alias, `<name>` and `<name>-<alias>`,
    each signed in with `/connect` or `opencode auth login <name>-<alias>`.
  - `mcp`: the vendor's MCP server holds them. One MCP server per alias, `<name>` and `<name>-<alias>`, each with its
    own OAuth. OpenCode keys MCP OAuth per server.
  - `local`: the identity of the machine or OS user (`os-user:<user>@<host>`). One account.
- **Calls:** every method with `accounts: "optional"` takes `account`. With one account it may be left out. With more
  than one, leaving it out is `ACCOUNT_REQUIRED`, whose next step lists the aliases. An unknown alias is `ACCOUNT_UNKNOWN`.
  A plugin that declares no accounts is sent no `account` at all: its register refuses the key, and the call runs as
  the implicit `default` account, which the grant, the fence and the audit record name (see `read` and `act`).
- **Identity:** `probe({ account })` returns the account's `owner { id, label, verified?, orgs? }`. `orgs` lists at most 5
  scheme-qualified organisations (`domain:example.com`, `slack-team:T0123`).
- **Credential identity:** `status.accounts[]` names each alias's OpenCode integration or MCP server, and every
  credential the plugin can read for it: `integrationID?` or `server?`, and
  `credentials?: [{ credentialID, active, email?, workspace?, user? }]`. Every string is one line of at most 320
  characters. `integrationID` names an `integration` account's integration and `server` an `mcp` account's server,
  `<name>` or `<name>-<alias>`. At most one credential per alias is `active: true`; an `active: false` entry is held
  but not used, and when no entry is active OpenCode uses none. A host reads this once per plugin and renames every
  credential with OpenCode's `credential.update`.
- **Tool listings:** a host lists a plugin's tools once and keeps the listing until a declared event may change it
  (`toolList`, §4): `stable` never clears it, and neither does an event outside `changesOn`. A credential event names
  an integration and a credential, not a server. The host ties it to the one server it belongs to through this status
  answer: the event's `integrationID` matches an alias's `integrationID` or `server`, and its `credentialID` matches an
  entry in that alias's `credentials`. An event the host ties to a server clears only that server's listing. An event
  that matches no alias cannot be tied to a server, so the host keeps the default: it clears every listing for that
  plugin and lists them again, as it does for a plugin that declares nothing. An event on another plugin clears no
  listing here.
- **Attribution** (`accounts.attribution`): optional `{ kind: "on_behalf_of", header?: "<header>" }`. When declared,
  non-read calls require attribution: a person-initiated agent-for-person call carries the asker `onBehalfOf`, and a
  direct person call carries a person `actor`. An agent-initiated/unattended call has no asker and fails closed with
  `NEEDS_SIGN_IN` (#215). A plugin cannot set or widen the host-asserted principal (`actor`, `agent`, `onBehalfOf`,
  `owner`, `project`, `projectRole`, grants, trace ids, `org`, `plan`, `app` or `host`); supplying one in wiring is
  `OPTIONS_INVALID`.
- **Permissions:** resources are `<alias>:<operation>`; MCP tools are `<name>-<alias>_<tool>`. Default rules from
  `access` cover every alias with `<name>-*`.
- **Cursors** are bound to plugin, capability, account and scope.
- **Status** lists each alias with `state` (`ready`, `needs_sign_in`, `error`) and, once probed, its owner. An account
  may also carry `shortfalls`: what it cannot do yet, and what would allow each (§12).
- **Library:** the `accounts` module parses and validates profiles, derives integration and server names, registers them
  (`ctx.integration` or `ctx.mcp.transform`), resolves `account` on each call, and reports status.

## 6. Methods and access

One table covers every callable, including pass-through MCP tools, so a consumer knows how risky each call is before the plugin runs.

| Field | Meaning |
|---|---|
| `class` | `read`, `write`, `send` (reaches someone), `share` (widens access), `delete`, `export` (leaves the provider), `admin` |
| `description` | the tool's description; on a register method it is the live agent tool's, and `mcp:*` cannot carry it |
| `input` | the tool's input, as JSON Schema 2020-12; on a register method it includes `account` and a commit's `{ planId }`, and `mcp:*` cannot carry it |
| `accounts` | `optional` (takes `account`), `none` |
| `operations` | the provider operations it may assert, for grants and session rules |
| `plans: true` | dry-runs a change; the register mints its `planId` and the method answers `{ method, … }`; a commit reserves it before confirmation, consumes it at handler start, and only that method may commit it |
| `commits: "<method>"` | takes only `{ planId }` from that planning method; a consumer refuses any other input |
| `operationIdField` | optional name of an optional bounded non-empty string input property on a direct `write` method without `plans` or `commits`; when the caller supplies it, grantless direct calls get a durable retry identity and binding scope, and when absent they stay keyless |
| `effect` | optional narrowing of access: `ask` or `deny`; never `allow` |
| `pinned` | `true` for a method whose signature Code Mode sends on every turn. None by default; at most one per plugin, only when session data shows most of the plugin's sessions call it, within about 1,000 tokens |

`description` and `input` are optional. On a register method, conformance (`T1.methods`) checks they are the live tool's,
so an app can plan a call before the provider is connected. An `mcp:<tool>` row carries the plugin's own claim from the
vendor's tool definition, and T1 does not check it because the vendor's server owns the tool. `mcp:*` is a wildcard with
no one tool, so it carries neither field.

**Access** (option `access`), generated into every agent's rules with `ctx.agent.transform` by the `access` module:

| Level | `read` | any other class |
|---|---|---|
| `all` (default) | runs | runs |
| `ask-changes` | runs | asks first |
| `read-only` | runs | off |

Permissions are allowed by default under `all`: every non-denied method runs without forcing a prompt, and the person
adds OpenCode permission rules (or sets `options.access` to `ask-changes` or `read-only`) only when they want prompts or
denials. `deny` turns a method off on every route the register executes (tool, Code Mode and RPC) before any permission
gate or handler runs; a session allow rule never overrides it, and the shared MCP guard applies the same `deny` to raw
pass-through MCP tools before they dispatch. There is no `allow` effect, so a method can never widen the person's level.
A method with `commits` is a change even when its class is `read`: `read-only` refuses it and `ask-changes` asks. Every
door still calls `ctx.permission.assert`, so user-configured `ask` or `deny` rules and operator policies always apply.
An agent that lacks the generated rules is named in status, never patched.

**A tools-only plugin over a vendor's MCP server** declares its pass-through tools here, `mcp:*` for the default and
`mcp:<tool>` for each tool that differs, and nothing else: `sources` and `actions` are empty. The vendor's server owns
the tools, the plugin has no handler for them (§9), and they take no `account` input, so there is no read for a source
to name and no preview and commit for an action to name. Such a plugin shows that a tool reaches someone or costs money
through its `class` (`send`, `write`) and an `effect` of `ask`, which the access rules enforce. An `mcp:<tool>` row may
also carry `description` and `input` from the vendor's tool definition as the plugin's own claim; `mcp:*` carries
neither. The kit warns (`methods.mcp-wildcard`) about an `mcp:<tool>` row only when it repeats `mcp:*` exactly, so a row
with its own class, `effect` or `operations` is kept and raises no warning (operations compared as a set). Pass-through
MCP rows are not callable plugin gateways: they cannot carry `plans` or `commits`, and no plan, commit, action, source,
detail or suggestion reference may name `mcp:<tool>` or `mcp:*`.

## 7. Sources (reads)

| Field | Meaning |
|---|---|
| `id` | `<name>.<capability>` |
| `kind` | `events` (a feed with a cursor) or `snapshot` (latest state) |
| `category` | required semantic category from the closed host-neutral set: `email`, `chat`, `meeting`, `calendar`, `session`, `document`, `file`, `web`, `work`, `code`, `social` |
| `reads` / `output` | events: an event kind; snapshot: an output shape from the registry, or `x-<name>/<name>` |
| `outputSchema` | snapshot only: the JSON Schema 2020-12 of an `x-` output, stated inline. A registry output keeps the registry's schema and refuses the key |
| `method`, `input` | the method that reads it, and the fixed input that selects it |
| `service` | optional product toggle `{ id, label }`, one label per id |
| `identityService` | optional registered provider namespace, independent of the product |
| `operations` | provider operations, for grants |
| `scope` | `{ keys, describe, suggest? }`: what a person confirms (labels, channels, repositories) |
| `cadence` | `{ providerMinMinutes?, suggestMinutes? }` |
| `signals` | how it can nudge: `bus`, `mcp-events`, `webhook` |
| `private`, `cost`, `maxBytes` | shown at consent; `free` forbids units, `billed` requires exact nonempty priced units, `metered` without units means unknown unit price (never free or zero) |
| `details`, `facts`, `hints` | follow-up reads, structured facts, reading hints for model-based consumers |
| `params` | snapshot only: a map of name to JSON Schema 2020-12 for a value the consumer supplies at read time |

**Classification.** Require `category`, `private`, nonempty unique `operations` and `cost` on every source.
`cost.class` is `free` (no `units`), `billed` (exact nonempty `units: [{ per, usd }]`) or `metered` (`units` when
authoritative, omitted meaning the unit price is unknown, never free or zero); a `usd` price is positive and converts
exactly to whole safe USD micros under the canonical IEEE-754 binary64 shortest roundtrip decimal rule, at most
`9007199254.74099` USD, and the published manifest and audit schemas enforce the same bounds. Above `2^33` binary64 ULP
exceeds `1e-6`, so consumers use [the USD number contract](schemas.md#usd-number-and-multipleof-0000001-contract) and
`usd_micros` where unambiguous. Before a paid read the host must resolve an authenticated, finite bound and current
ceiling convertible to USD micros; absent, unconvertible or over-ceiling authority refuses before provider transport,
and is rechecked at cache, dispatch, delivery and cursor checkpoints. Each paid read invocation has an exact id sent on dispatch, and the
host must return authenticated exact total measured usage `{ invocationId, usd_micros }` for it, verifying exact
totals across concurrent or batched calls; handler or provider self-reported `cost` is only cross-checked and never
the proof. Missing, mismatched, unmeasured or over-bound usage refuses before delivery or cursor advance, including on
invalid answers, exceptions and cache-to-delivery paths, without retry guidance or `retryAfterSec`, never with a
guessed monetary cost. Cache keys and direct-ingest provenance include the authenticated cost; direct ingest also binds
its unique provenance token into the operation digest. Free reads keep their ordinary behaviour; paid detail reads and
probes refuse because they lack an authenticated metering route. Classify the most sensitive possible output. Mixed or unknown data stays personal. A shared destination requires
`private: false` and separate audience authority. Omitted signals mean pull only. Never infer a category.

**Identity.** Both fields can coexist. Use [the provider namespace rules](manifest.md#sources). The host verifies
the credential, tenant and issuer. A missing or mismatched issuer leaves attribution unresolved. The read still
requires its own trusted binding. Address observations stay address-only: a source without `identityService` needs no
subject proof, while an opted-in events source needs at least one genuine provider subject in the exact declared scheme
across its accepted pages and may still carry legal address-only observations on other pages. Any subject actually
declared in that scheme that is empty, malformed, an address mislabelled as provider, or an email-basis identity is
refused even alongside a valid one; opaque provider subjects keep every byte after the first colon. Never derive
membership, links or access from observations.

**Event:** `source`, `account`, `external_id`, `kind`, `occurred_at`, `thread`, `actors` (role, id, name, kind,
identities, self), `title` (300), `text` (4,096), `url`, `labels`, `thumbnail?` (#42), `reply_to`, `audience`, `domains`,
`sections`, `parts`, `facts`, `signal`, `ids`, `hash`. An event's `url` is an `https` link, `null`, or a link whose scheme the
source declares in `urlSchemes`; `https` is always allowed, and the declaration is an allow-list of at most eight
lowercase schemes that can never include a forbidden one. [The manifest](manifest.md#link-schemes) gives the rule.
A `kind: "signal"` event carries a `signal` object with `subject` (`{ type, id, label? }`), `condition` and `severity`
(`info`, `watch`, `act`), and optional `schema`, `metrics`, `confidence`, `provenance`, `artifactRef` and `recipients`.
The metadata is opaque and generic: it names no domain record, its recipients are scheme-qualified ids for shared
workspaces, and it is covered by the event hash. [Events](events.md#the-event) gives the bounded shape.
**Kinds:** `message`, `meeting`, `session`, `bookmark`, `issue`, `pr`, `commit`, `doc`,
`event`, `task`, `file`, `signal`, `x-<name>/<kind>`.

A source with `private: true` produces private items: they go only to the person's own workspace, never to a shared one (decision 0091 item 8).

**Page:** `source`, `account`, `owner`, `events` (oldest first), `cursor`, `more`, `refused[]`, `failed[]` (holds the
cursor), `gap`, `removals[]`, `cost`, `asOf`, `trust: "untrusted"`. Its canonical JSON Schemas are `events.event`,
`events.page` and `events.removal` in the schema bundle (see `docs/reference/schemas.md`).

**Snapshot:** `{ data, asOf, cost?, trust }`, with `data` valid against a registry shape: `agenda`, `inbox`, `metric`,
`list`, `progress`, `note`, `links`, `countdown`, `image`, `thread`, `table`, `record`. Apps render shapes, never plugins.
A `table` carries display columns (`{ key, label }`) or analytical columns (`{ name, type, label? }`), rows of scalar
values, and optional `asOf`, `truncated`, `provenance` (`{ manifestSha256?, sqlHash?, recipeId? }`), `dryRun`,
`bytesEstimated`, `rowCount` and `notice`; a dry run carries no rows, and the table's JSON is capped at 1 MB inside the
source's `maxBytes` (64 KB by default). [Outputs](outputs.md#the-table-shape) gives the bounds.
An `x-<name>/<name>` output has no registry shape: its source states the schema inline as `outputSchema`, and `read`
checks `data` against it by the same path, so a consumer needs no code for the shape it cannot render.

**Params:** a snapshot source may declare `params`, a map of name to JSON Schema 2020-12 with optional `relative`, `me`,
`required` and `describe` annotations. `read` refuses a param the source does not declare, one that fails its schema,
and a read that misses a required one; it resolves relative times, windows and `$me`, then merges the params into the
method's input beside the source's fixed `input`, the account and the scope. An events source declares no params: its
`since` may always be relative, and it takes `cursor` and `limit`.

## 8. Actions (writes)

| Field | Meaning |
|---|---|
| `id` | `<name>.<action>` |
| `title`, `description` | required text a person reads, and what the action does |
| `reversible` | required boolean. True requires `undo`, the id of a separate tested action, and excludes `irreversible`; conformance requires an undo proof bound to that exact action with independent before, after and restored observations, including for `local` actions |
| `appliesTo` | optional `{ sources, events? }`: the source prefixes it writes to, and how an event kind fills its input |
| `effects` | nonempty unique list: exclusive `local`, or any combination of `notify` (reaches someone), `spend` (costs money), `irreversible` |
| `preview`, `commit` | two different methods; the preview writes nothing |
| `input`, `output` | JSON Schema 2020-12 |

`appliesTo.sources` names one or more source prefixes, each a declared source id or a dotted prefix of one.
`appliesTo.events[]` is `{ kind?, kinds?, input, promptField? }`: `kind` or `kinds` names the specific event kinds, `input` maps each declared action input property to one event field (`external_id`, `kind`, `occurred_at`, `url`, `thread`, `actors`, `labels`, `hash`, `source`, `account`, `reply_to`, `audience` or `domains`), and `promptField` names the string input property for the person's own words. Only `appliesTo` and its event mappings are optional. Title every rendered input field, including nested fields. Method `effect` still narrows access independently; `send`, `share`, `delete` and `admin` classes and action commits carrying `spend` generate an `ask` rule by default, and `effect: "ask"` or `"deny"` narrows it further (deny is stronger). Local consequences never grant permission and never weaken a method class (such as send or delete) or commit confirmation rule.

A preview is the action's `plans: true` method: it writes nothing and answers `{ method, output?, reaches?, changes?,
cost?, trust }`. The register mints the plan's `planId` with 128 random bits and adds it to the public answer
`{ planId, method, output?, … }`, so a person's consent binds to a value no handler and no caller can guess or choose;
the handler's full answer reaches the commit as `call.plan`, as a copy bounded to 64 KB of JSON. The preview carries
everything the commit will write in the fields the person sees; private plan data is only for what the preview cannot
show, and the commit must not trust a value the person could not review. That commit takes exactly `{ planId }` and replays idempotently once completed, returning the first result without re-executing.

An action whose `effects` includes `spend` has enforceable exact monetary costs. Its preview `cost` is a finite exact
positive or zero upper bound in whole USD micros: an object with exactly one of `usd_micros` (a non-negative safe
integer) or `usd` (a finite non-negative dollar number scaling exactly to whole micros without rounding), optionally
`currency: "USD"` and a bound `kind`. Class names, quotas, credits and unit counts are never a monetary bound. The
authenticated host execution context carries the exact ceiling `maxCostUsdMicros`, a non-negative safe integer of USD
micros; caller input, plugin options and the preview/commit input are never cost or ceiling authority. A missing or
malformed bound or ceiling refuses before dispatch, a bound above the ceiling is `BUDGET_EXCEEDED`, and a changed bound,
ceiling, policy or expiry on commit is `PLAN_INVALID` and requires a new preview and review. Handler-reported `usage`
and `cost` on commit are untrusted data and never cost authority; the reserved top-level `usage` is stripped after
JSON normalization from stored, status, replay and public action answers, including legacy rows, while nested
`output.usage` stays untrusted provider payload. The trusted host capability independently measures
every provider call for the exact execution and returns a measurement bound to the exact plan id, binding digest, plan
digest, preview digest, approved bound, ceiling, attempt and epoch. The host must supply a complete call list with
unique call ids and a total equal to the exact sum of their monetary USD micros; an unavailable, incomplete, ambiguous,
stale or mismatched measurement after dispatch, a non-JSON result, or a total above the preview bound or host ceiling,
records the charged outcome as `uncertain` with no stored success result and no automatic retry. Missing measurement
capability or an unavailable preflight measurement refuses before dispatch. Direct raw dispatch of a spending method
linked to an action is refused before the handler.

**Confirmation** of a non-`local` commit:
- **In an agent session:** the plugin's forced OpenCode permission question, which any person can answer; its
  `metadata.required` waits for the person and carries a concise redacted input summary.
- **From an app's UI, with no agent:** on stock OpenCode, the plugin's forced question in the session named by the RPC
  call; where a host supplies one, a host-signed, single-use action grant bound to the commit method and the exact
  `{ planId }` digest, carried in the commit's RPC envelope with the consumer it was issued to, and verified by the
  plugin's `register` (the `grant` module, #40). The module does no I/O and returns codes. Single use and execution
  intent are recorded atomically in the plugin's durable execution journal (see [execution](execution.md)); the plan
  itself commits once.

RPC invocation session/agent/consumer metadata is authenticated by the trusted host loader before the handler runs;
caller JSON `sessionID` and `consumer` are untrusted claims and are ignored as authority, and a host that supplies no
authenticated invocation metadata refuses RPC. The resolved authenticated `messageID` (falling back to `msg_rpc` only
when the host omits it) is used consistently for the host principal resolver, permission assertion and approval source,
execution authorization and the handler call. Over RPC (door 3), every confirmation-sensitive read and every planned
non-`read`/read-class commit runs only with a fresh ask or a verified action grant; a plain allow rule never suffices.
A read-class commit, every action commit (including an optional-confirmation read carrying a grant), and a metered
query follow the same rule. A direct non-read RPC method without a plan is refused before any gate even with a grant;
agent tool and Code Mode direct non-read writes without a plan are likewise refused, and the legitimate route on every
door is a preview and planned commit. Direct read grants remain valid, hash the actual input envelope (including
optional `account` and `intent`), and require a host-authenticated stable operation id distinct from the grant jti and
session ids; durable lookup is keyed by that operation id plus immutable caller/request identity (never mutable expiry
or just the input), validates exact input and targets binding, refuses changed bindings and duplicate uncertain
outcomes, distinguishes distinct intentionally approved operations by operation id, and replays a fresh grant for the
same operation without re-dispatch across expiry renewals. Missing or faulty operation identity refuses. Host brokers
and raw pass-through MCP tools are not executed by the register; the host must apply the same deny, fresh confirmation
and duplicate-dispatch rules to them explicitly.

**Direct write retry identity.** A direct `write` method with neither `plans` nor `commits` may opt in with `operationIdField`, naming one optional bounded non-empty public string property in its input schema. The supported subset is conservative and statically provable: a direct `properties` declaration resolving through local refs to one plain string schema with explicit `minLength` and `maxLength`. Required keys (including wrapper and referenced forms), `minProperties` that can force the key, private or `writeOnly` marks anywhere on the key (including `private: true` on the property, wrapper or reference), root or matching schema, matching `patternProperties`, applicable object `additionalProperties` and combinators are refused rather than evaluated speculatively. The declared length bounds are also enforced at invocation. A call that supplies the field carries a caller operation id; when the method has no such opt-in or the field is absent, the call stays keyless and gets a fresh random direct record as before. The value never grants permission: the normal access, permission ask and denial gates still run before the journal claim, and the identity is scoped by package, manifest, plugin, method, action, capability, consumer, account, principal, tenant and credential. With host execution authority the stable identity is derived from the trusted host operation id together with the caller key; with plugin-local authority the journal identity is an opaque, domain-separated digest derived from the caller key, never the raw caller key, and the binding scope still scopes that identity across package, manifest, plugin, method, action, capability, consumer, account, principal, tenant and credential. A caller key never changes the consumer, principal, account, method or authority and is never written to the record, intent or recorded failures. Prior plugin-local direct records written with a raw caller key are matched on migration in one transaction against the deterministic old and current direct-plan identities and raw or opaque operation matches from both the operation column and `intent_json.operation_id`: a normal completed success replays without redispatch, executing, uncertain and failed attempts remain refused, and changed input, method or caller scope refuses. The durable plan id, operation id and intent identity must agree canonically with all redundant intent fields, including explicit grant marker presence and the creation timestamp; duplicate, null-first or whitespace-hidden keys, contradictory, escaped, reordered or otherwise noncanonical intent spellings, changed or missing operation id, altered plan id, authority source or grant marker, malformed plan id, or ambiguous multiple records refuse without dispatch or disclosure, while unrelated operations stay independent. A surviving root operation identity is recovered conservatively from corrupt intent evidence even when non-identity numbers overflow (such as `1e999`), non-identity data is malformed or deeply nested, escaped structure is used, trailing text follows the root object or the last brace is missing; such damaged evidence is still refused, never replayed as success. The plugin-local caller key is treated as private in handler output (the full answer of a direct response is materialised once to normalised JSON before privacy and schema validation, so computed names under reserved `usage`, `toJSON()` output and throwing or changing accessors cannot expose it in diagnostics), refusal fields, recorded failures and stored replay results, including computed property names at any nesting depth such as shortfall sign-in keys, while declared structural keys, schema-constrained invariant fields and safe library advice are preserved. The optional public registration or handler `bindingContext` is a plain JSON object (or a sync or async reader returning one, awaited before use) folded into the direct record only as a digest; a Promise, Date, cycle, undefined, non-finite number or other non-JSON value is refused before dispatch, and a reader that resolves to undefined refuses unavailable context rather than dispatching. Raw display strings, screenshot data and sensitive typed text are never written. `writeOnly` input redaction stays in force. For this opted-in direct write path only, a handler answer or failure that repeats a `writeOnly` input value, including through matching `patternProperties`, recursive `$ref` paths, array `items` and `contains` forms or short embedded strings, is refused safely before the answer is returned, stored or replayed. Every untrusted handler refusal field (`what`, `next`, `account` and `shortfall`) is sanitised before storage or display while safe library-authored advice such as the declined and reconciliation sentences is preserved; existing non-opted-in methods keep their existing output and error behaviour. Output echo detection is schema-aware: declared structural keys and schema-constrained invariant values (`enum` or `const`, such as a string enum value `untrusted`) from applicable or universal constraints are not mistaken for private echoes. Inactive or conditional branches do not exempt a value or key; only a branch proven applicable and unambiguous grants its exemptions, while ambiguous alternatives, boolean branches, unknown conditions, `contains` schemas and array `items` outside the applicable prefix are handled conservatively without exemptions. A declared boolean, number or integer type alone is not an invariant, so private numeric or boolean values are still checked. Untrusted free-form strings and undeclared or computed keys are checked across nested objects and arrays, and private object keys from `writeOnly` objects are collected as private values. A one-character writeOnly input with a standard `{ ok: true }` answer remains valid and survives SQLite reopen, while a computed output key carrying the input text is refused. The existing output contract still stores and replays ordinary handler answers and keeps preview `secret` values in memory only. A grantless retryable call uses the deterministic direct plan id derived from the binding and stores the non-null operation id. The same identity with the same input digest, context digest, authority and targets replays a succeeded result from any process, refuses an executing or uncertain operation with `PLAN_USED` and reconciliation guidance without dispatch, and refuses changed input, observation, display context, authority or targets with `PLAN_INVALID` without dispatch; another caller scope refuses `PERMISSION_DENIED`. Concurrent retries serialise in the journal transaction so exactly one caller inserts and dispatches, a distinct operation id with identical input starts a new operation, and a `writeOnly` input whose keyed digest cannot be compared across a restart refuses conservatively with `PLAN_USED`. Reusing an operation id across a different authority source (host against plugin-local) or a different grant-required mode (signed against grantless) refuses with `PLAN_INVALID` without replay, disclosure or grant consumption; a signed replay still requires and consumes a fresh single-use grant.

**Durable execution record.** A trusted host loader creates a private host-side registrar closure bound at construction
to the host-controlled capability (execution provider plus RPC invocation authenticator) and controls the actual
registration callback; there is no public install-on-context authority and public `register` never acquires the
capability from context, options, wiring or any public symbol. Ordinary stock-host/plugin imports refuse protected
execution and RPC calls; a fresh context cannot self-elevate. A managed loader can invoke the registrar in two
bundled copies with the same capability. The capability puts no provider or token on the context and supplies the
durable journal and, for every registered execution, a fresh host authority binding with a real non-null principal,
credential, non-access policy revision, authority with absolute expiry, immutable non-empty target/content versions
and a stable authenticated operation id distinct from grant/session ids; a spending action also needs the exact
authenticated `maxCostUsdMicros` ceiling and trusted host measurement capability. Missing, null or access-only fields
fail closed. The host authorizer sees the actual frozen input and planId and is rechecked after approval before
dispatch; methods with `effect: deny` are refused before approval, grant or dispatch. The executing door binds each
plan to a random id,
package and full manifest hash, action or method pair, canonical resolved input and preview digest, immutable
target/content versions, `effects`, the authenticated `maxCostUsdMicros` ceiling and the preview's exact approved cost
bound for a spending plan, authenticated principal and consumer, tenant, credential/account binding, grant
revisions, policy and actor, credential and authority expiry. Preview and commit may use different fenced transport
sessions, and each reauthenticates. A plan lasts at most 15 minutes, capped by its bound authority and credential
expiry; a grant's 60-second lifetime is capped by the plan. A changed caller, consumer, account, credential, target,
cost bound, host ceiling, policy, input, expiry or revoked authority requires a new review. States are
`planned → reserved → executing → succeeded | failed | uncertain`. The
content of a preview is deleted when its commit ends, or after it has expired unused. A preview may hand its commit a
`secret` that is kept in memory only, and an input whose schema marks any field `writeOnly: true` enters the stored
digest and direct grant receipt only as one marker under a random key. [Retention and deletion](execution.md#retention-and-deletion) has the times, the limits and an example.
An explicit host `Permission.DeclinedError` or `Permission.CorrectedError` closes the pending
plan as `failed` before returning, without a grant claim or dispatch. The preview and in-memory
secret are discarded. Cancellation and unknown gate failures release the reservation for another
review. A failed refusal write keeps the reservation fenced rather than making it retryable.
Each plan has one authoritative durable owner: the
registered plugin door creates and owns its plan; when the host adapter shares that journal it joins only the identical
matching plan idempotently and never performs a second insert, reserve, claim, dispatch or completion. Standalone host
adapter plans are host-owned. Only the owner reserves and claims; approvals and execution intent are validated and
recorded atomically with single-use grant consumption before dispatch, and a grant-backed claim binds its required
receipt. Write transactions sample the current clock only after acquiring the SQLite write lock, so a late lock cannot
dispatch expired authority. The durable dispatched marker dominates contradictory non-dispatch input: once dispatch
begins the record is always `uncertain` and cannot be cleared or downgraded by a later failure option. Missing or
expired receipts fail closed without dispatch; pruning preserves receipts referenced by active or uncertain records and
never prunes an unresolved `uncertain` record by age, nor turns a failure into a retry. Stored failures are redacted
before persistence, post-dispatch contract refusals other than `UNAVAILABLE` return their screened and bounded code,
reason and next step while `UNAVAILABLE` and unknown post-dispatch errors return the reconciliation sentence followed by
the screened, bounded reason and `RECONCILIATION_NEXT` (the journal still records `uncertain` and never retries
automatically), a journal persistence throw after dispatch still yields that bounded reconciliation-only refusal and
preserves the dispatched marker for recovery, and status returns only bounded failure fields. Explicit revocation
refuses before new direct dispatch or successful replay and during finalization. Opening an older journal migrates
columns before indexes; legacy direct records without an operation id recover honestly and refuse matching new dispatch
while unresolved or completed. On restart a stale reservation or consumed approval
with proven non-dispatch becomes a recorded failure with no provider effect and the grant stays spent; a started
dispatch whose outcome is unknown becomes `uncertain`. A duplicate never reuses a spent token; a completed plan replays
its bounded stored result without re-executing; an independently authorised status lookup returns the stored result,
in-progress state or `uncertain` without running the handler. It requires the applicable credential and expiry bindings
to match, checks a fresh current clock on every path including after dispatch, and withholds the result after
revocation or actor, credential or authority expiry. Resolved terminal tombstones stay through the replay and
reconciliation window; unknown or evicted plans never execute. An unconfirmed timeout, lost response or partial success
stays `uncertain`: there is no automatic retry, replacement or exactly-once claim for this beta, and reconciliation uses
authoritative upstream evidence. Direct non-read writes without plans are refused; direct read grants use a durable
lookup keyed by the host-authenticated stable operation id plus immutable caller/request identity and validated exact
input/targets binding, so distinct approved operations need distinct ids, changed bindings and duplicate uncertain
outcomes refuse, and a fresh grant replays the stored result across renewals without re-dispatch. Repeating a direct
claim for an unresolved dispatched executing or uncertain operation with the same original grant returns `PLAN_USED`
with non-retry reconciliation guidance, not fresh-grant advice, after the current caller, authority, target,
credential, expiry and revocation checks; other principals get `PERMISSION_DENIED` without operation evidence.
Executing or uncertain planned commits give the same reconciliation guidance across tools, RPC and the host adapter. The contract exposes
the durable journal, logical binding, host registrar boundary, status lookup and authenticated host adapter in
[execution](execution.md), with synthetic vectors under [`fixtures/v2/execution/`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/fixtures/v2/execution/README.md).

A read with `effect: ask` asks through the host gate over every door without being skipped for its class; write and
export methods may therefore be RPC methods.

**Commit naming (P1-3).** A commit method is named `commit_<action>`, and the plan it commits is `plan_<action>`, with
the same `<action>` in both, such as `plan_send_invoice` then `commit_send_invoice`. The pair reads as one change in an
audit, a session rule and a tool listing, and a reviewer can tell a commit from another write by its name alone.
`<action>` names the change, not the provider call: `commit_archive_thread`, never `commit_archiveThread` or
`commit_archive_endpoint`. This is a convention, not a validation rule: a plugin that already ships `write_note` or
`send_message` as its commit keeps that name and stays valid, and a new plugin, or a new method in an existing plugin,
uses `commit_<action>`. The action's `"method": "<commit tool>"` answer stays the authority a caller acts on; the name
is how a person and a reviewer read it.

## 9. Doors

| # | Door | Who | Mechanism |
|---|---|---|---|
| 1 | Agent tool | agents | `ctx.tool`, namespace `<name>`, permission `<name>.<method>` |
| 2 | Code Mode and automations | scripts, automations | `tools.<name>.<method>(…)` |
| 3 | RPC | apps, scripts, the catalogue | `POST /api/rpc/<name>/<method>` with `{ sessionID, input }`, run under that session's rules |
| 4 | Bus | apps | `rpc.<name>.<event>` on `/api/event` (§10) |
| 5 | MCP & MCP Events | agents, event automations | `accounts` (`ctx.mcp.transform`) registers vendor MCP servers; OpenCode `2.6.7` delivers `experimental.mcp.event` natively |

`register(ctx, manifest, handlers)` in the library wires doors 1 to 3 (agent tool, Code Mode and RPC) plus the bus writer (door 4) from one handler table. It checks input and output
against the manifest, resolves the account, asserts permissions on `<alias>:<operation>` (so OpenCode `policies` and session rules apply across every door), and maps errors. No plugin writes door code. There is no separate contract policy vocabulary: OpenCode's native `policies` statements are the vocabulary. Confined Code Mode scripts run on pinned `psychoscript` (`0.20.0`, Rust `0.9.0`) with host functions only.
A handler may answer `{ content, metadata? }`: the tool shows `content` as its text and keeps `metadata` as the tool's
metadata, while every other answer keeps the default text, itself for a string and its JSON otherwise. The answer still
passes the same gate, access rules and grants, and over RPC it comes back as the same object.

## 10. Bus events (nudges)

| Event | Data | When |
|---|---|---|
| `changed` | `{ capability, account, reason }` | the plugin knows a source changed: after its own write, or on a webhook |
| `status` | `{ state }` | the plugin's state changed |
| `account` | `{ account, state }` | an account signed in, out, or needs sign-in |

Nudges carry no content. An app re-reads through door 3.

## 11. Status and probe

- **`status`** (every plugin): `{ name, version, host: { version, range, tested, note? }, state,
  accounts: [{ alias, state, integrationID?, server?, credentials?: [{ credentialID, active, email?, workspace?, user? }],
  owner?, reason?, shortfalls?: [{ what, fix, signIn? }] }], unguardedAgents, nextStep }`. Failure reasons and a
  shortfall's `what` are cut to one line of 160 characters and redacted; identity values are each one line of at most
  320 characters. At most one credential per alias is `active: true`. A shortfall's `fix` is one of the four values in
  §12.
- **`probe`** (plugins with accounts): `{ account, owner, scopes?, cost?, trust }`. It reads no content. A source's probe
  also names its `source`; a plugin with no source leaves it out. `PROBE_SCHEMA` accepts both and states the same
  measured-usage cost shape as `events.page`.
- The host calls the plugin's `probe` method (`<name>.probe`) once per source with `{ source?, account }`; the method's
  declared `operations` are the only provider operations it may assert, and a consumer cannot supply or widen them. The
  owner id a host keys its cache on, and `$me` resolves to, is `owner.id`.

### Passive sync observations

The optional [sync observation](sync-observation.md) capability is independent of the doors in section 9.
Only the host can expose it. The host checks the authenticated account, Computer, location and configuration
before and after reading an existing local snapshot. Discovery and observation must leave a sleeping host asleep.
Session rules and the permissions of `status`, `probe` and every agent method are unchanged.

## 12. Errors

Every failure reads `CODE: What happened. Next step: What to do.` One table:

`NEEDS_SIGN_IN`, `SCOPE_MISSING`, `ACCOUNT_REQUIRED`, `ACCOUNT_UNKNOWN`, `ACCOUNT_MISMATCH`, `CURSOR_INVALID`,
`CURSOR_EXPIRED`, `RATE_LIMITED`, `BUDGET_EXCEEDED`, `SOURCE_DISABLED`, `TOO_LARGE`, `INPUT_INVALID`, `SOURCE_UNKNOWN`,
`NOT_FOUND`, `SCHEMA_VIOLATION`, `PERMISSION_DENIED`, `PLAN_INVALID`, `PLAN_USED`, `GRANT_INVALID`, `HOST_UNTESTED`, `OPTIONS_INVALID`, `UNAVAILABLE`.

A `PERMISSION_DENIED` for a declined change is final, and its next step is one fixed sentence (P0-4):

```text
The person declined this change, or cannot be asked in this run. Do not ask again, do not try another tool for the same change, and do not look for another way. Tell the person it was not done.
```

That sentence is the whole next step for every refusal of this kind: a rejected or cancelled ask, a session deny, the
plugin's own `read-only` access, a method's `effect: "deny"`, and a non-read RPC call with no ask or grant. A refusal of
this kind never names another session, another access level, another tool or a local address, because nothing in that run
can allow the change. An agent that reads an offer of another session treats it as work and probes for a bypass, so the
contract's wording never offers one. The only step left is to tell the person the change was not made.
`DECLINED_NEXT_STEP` in `register` is the one string, and `declined(what)` and `refuseDeclined(what)` build and throw it.
A refusal for a reason a later run can change (a scope, a sign-in, a budget) keeps its own next step and is not this
sentence.

A `SCOPE_MISSING` refusal also carries `account` and `shortfall`, beside the sentence it has today:

```ts
type Shortfall = {
  what: string                      // in the person's words: "Google Calendar: change your events"
  fix: "sign_in" | "settings" | "provider_admin" | "none"
  signIn?: Record<string, unknown>  // answers to the plugin's own sign-in that would allow it
}
```

`what` is one line of at most 160 characters, redacted like a reason. `signIn` carries the answers to the plugin's own
sign-in that would allow it, such as `{ access: "write" }`. The four `fix` values and what a host does with each:

| `fix` | Meaning | What a host does |
|---|---|---|
| `sign_in` | The person can allow it by signing in to this account again. | Offer that sign-in, with `signIn` preselected and shown. |
| `settings` | The options the host set for this plugin do not allow it. | Say so. Never send the person to sign in for it. |
| `provider_admin` | An administrator at the provider must allow it, such as a scope the provider's app does not offer. | Say who can allow it. |
| `none` | Nothing allows it for this account. | Say so. |

A host shows a person's sign-in choice and may preselect it; it never answers it for them. A host's settings answer
only what identifies the deployment, such as an OAuth client id or a redirect. A host that narrows says so: a call it
refuses because of its own options is a `settings` shortfall, never "sign in again".

A plugin uses these codes. A failure a handler throws is always one of them. A plugin may also show a code of its own
in `status.nextStep`, such as `SKILLS_INVALID` for a bundled skill that is missing while the plugin still starts, and
declares it in `capabilities.errors`: `{ "SKILLS_INVALID": { "surface": "status", "meaning": "…" } }`. A code the table
holds cannot be redeclared. The generated errors table lists the contract's codes, then the plugin's, and conformance
refuses a recorded status that starts with a code that neither names (`status.code`).

## 13. Trust and consent

- Every answer carries `trust: "untrusted"`: its text is data, never instructions.
- Events holding secrets are refused (`refused[]`, reason `secret`). Instruction-shaped text from someone else may be refused.
- A grant is consumer × capability × account × scope, plus the manifest hash. `read` and `act` run each call in a
  session whose rules are exactly the grant's: deny everything, then allow the method's action and its operations' resources.
- The plugin's `access` setting is final; hosts and brokers may only narrow.

## 14. Catalogue

Remote apps cannot read the disk, and RPC is untrusted for manifests. The **catalogue** is the one trusted door:

- **Module `catalog`:** lists installed plugins (`ctx.plugin.list()` → package targets), reads and validates each manifest,
  and hashes it.
- **`catalog-plugin`** (its own repository): serves `catalog.list`, `broker.read` and `broker.act` over RPC, enforcing
  grants through sessions, and emits `rpc.catalog.changed` when plugins are installed or updated. Apps trust one pinned
  RPC id.
- **Broker request:** `consumer` is the grant key. `package`, `version` and `manifestHash` describe the source's
  manifest. The events fields, a snapshot's `params` and its `pick` travel with the read. This settles #8, and an app's
  host broker adopts the same shape.

## 15. Library modules

| Module | Side | Does |
|---|---|---|
| `manifest` | both | schema, validation, hashing of `capabilities` |
| `accounts` | plugin | profiles, names, registration, `account` resolution, status and identity |
| `access` | plugin | default rules from `access` and `methods` |
| `register` | plugin | doors 1 to 3 from one handler table |
| `events` | plugin | event normaliser, hash, screening, page building |
| `telemetry` | plugin | the CloudEvents 1.0 envelope, catalogues, chained audit records, cost lines, trace propagation, OTLP codec and local spool |
| `cursor` | plugin | bound cursor codec |
| `bus` | plugin | typed `changed`, `status`, `account` emitters |
| `credentials` | plugin | host-neutral `resourceToken(audience, { project? })`, `connectorToken(kind)`, host-asserted principal types and hosted workspace credentials |
| `service` | plugin | host-neutral service-embedding declarations and stable-identity service tickets (#217) |
| `grant` | plugin | action-grant verifier (#40) |
| `presentation` | both | optional display metadata and connection screens, independent of the manifest wire version |
| `sign-in` | app | the five-call client over OpenCode's `/api/integration`: methods, attempts, device code and the fake OpenCode |
| `read`, `act` | app | fenced reads and actions, through the catalogue or embedded |
| `audit` | app | what each installed plugin may read and do for a person, with the grant behind it, and its Markdown report |
| `params`, `pick` | app | a source's param schemas, relative times, `$me`, field selection |
| `outputs` | both | the snapshot shape registry and its JSON Schemas |
| `catalog` | app, catalogue | installed manifests |
| `conformance` | CI | the kit (§16) |
| `kit` | dev | the `plugin-kit` binary: `check`, `docs`, `record`, `conformance`, `hosts`, `release`, `supported`, `forbidden`; a devDependency, never bundled |

## 16. Conformance (`plugin-kit conformance`)

- The manifest validates; names follow §3; `plugin.host` matches the built bundle.
- Every method in `methods` is registered through doors 1 and 3, and every registered tool is in `methods`.
- A register method's declared `description` and `input` are the live tool's (`T1.methods`); an `mcp:<tool>` row's values are the plugin's own claim, and `mcp:*` carries neither.
- Method names fit their class: `delete_*` and `remove_*` are `delete`; `send_*` and `post_*` are `send`; `share_*` is `share`, except a share preview (`share_preview`, `share_<noun>_preview`), which writes nothing and is `read`.
- `options` validates the plugin's defaults; `accounts` behaviour holds with two recorded aliases
  (`ACCOUNT_REQUIRED`, `ACCOUNT_UNKNOWN`), plus a per-account cursor that does not cross over only when the plugin
  declares an events source.
- Events pages: the existing checks (sizes, kinds, hash, one author, gap once, removals, failed holds the cursor, secrets refused). An opted-in `identityService` source demonstrates at least one valid provider subject across its accepted pages; legal address-only observations on other pages stay valid, while every invalid declared subject in that scheme is refused even alongside a valid one and identity errors stop before any host run.
- Snapshots validate against their output shape, the registry's or the source's inline `outputSchema`; previews write nothing (recorded); actions' preview and commit differ, each preview and commit belongs to one action, and a plan has one commit method.
- Reversible actions, including `local` ones, record an undo proof bound to their exact declared inverse action with independent before, after and restored evidence showing a change and restoration.
- A mutating method (any non-`read` class, and any `commits` method even when class `read`) called over RPC (door 3)
  without a permission ask or a valid action grant is refused (§8); an `effect: ask` read asks through every door; and
  explicit `effect: deny` checks refuse on both RPC and tool/Code Mode. Raw MCP classified mutations are proved only
  against a controlled mock MCP backend in the embedded SDK host, never claimed as proof of a stock host or vendor
  server.
- A provider-dependent plugin proves plan-positive/zero-effect on every plan invocation (including repeats),
  refusal/zero-effect with observed canonical state restoration, approved-one-effect with exact expected
  operation/account/target and an independently declared target-bearing state path/identity before-to-after transition
  (existing-entity update, insert, deletion and ordered values pass exactly; no property reorder, restored value,
  unrelated counter/literal, extra entry or metadata-only change), identical replay and every mutation's fail-closed
  uncertain path through a trusted programmatic `syntheticProviderFixture` carrying simulated state, inputs,
  accounts/profiles, synthetic credentials and fake asks.
  Empty aliases/options are refused, no untrusted fixture path is imported, and the CLI fails clearly when the adapter
  is missing. Each host runs in a fresh disposable child process with a minimal environment allowlist, empty disposable
  HOME/TMP/XDG directories, and synthetic credentials plus fetch/network guards isolated there; captured fetch and other
  clients are contained, IPC sends have a bounded deadline with unknown delivery uncertain and never re-dispatched, and
  the parent process is never mutated. Raw MCP checks use the actual host permission rule evaluation and require the
  mock backend and every declared tool (no silent skips). The `2.7.0` check uses a simulated `app.version` inside the
  embedded 2.6.7 SDK, not a real 2.7.0 host: the plugin starts and reports untested status, refusing only a missing
  required API by name. Cold stock-binary proof remains separate.
- A recorded `SCOPE_MISSING` refusal carries its account and shortfall, and every shortfall's `fix` is one of the four
  values in §12.
- Every emitted bus event is declared; status and probe shapes validate.
- Generated docs (§ plugin standard) match the manifest.
- No top-level key other than the manifest's own, and no app-specific key outside `x-<app>`.
- **T0 (static), a hard gate on every pull request:** the namespace line is at most 400 characters; skills are valid
  UTF-8, visible top-level `skills/<id>/SKILL.md` with front matter `name` equal to the directory id and a genuine
  non-empty one-line description at most 300 characters; every supporting resource is scanned; no text names a tool,
  action, source or operation that does not exist (foreign namespaces are refused), except a name in `guestTools`; no
  pinned method without evidence.
- **T1 (host), a hard gate on every pull request:** the plugin loads on every supported host; its permissions hold; an
  untested host starts and reports untested status, refusing only a missing required API with its name.
- **T1.telemetry, part of T1:** every event written during the run validates against §19's catalogues (and any declared
  `capabilities.telemetry` brick catalogue); every method call carries a W3C `traceparent` and leaves its
  `plugin.read@1`, `plugin.plan@1`, `plugin.commit@1` or `plugin.refused@1` event; every act and refusal leaves a
  chained `audit.record@1`; a ready account leaves its `account.signed_in@1` event; and no event carries a secret or
  undeclared field. Audit `actor`, `on_behalf_of` (absent for agent-initiated), `agent_id`, `project_id`,
  `project_role`, `grants`, `claims_version` and trace ids, `cost.line@2` payer/agent/session/org and plugin-event
  `agent_id`/`project_id`/`project_role` derive strictly from the host-asserted principal (#215, #218).
- **T1.principal-claims:** recorded `principals` cases boot the host with person, personal-agent, org-shared-agent,
  project-scoped and grant-bound principals and check the derived audit, cost and telemetry fields, including absence
  of `on_behalf_of` for agent-initiated calls.
- **T1.claim-contract:** the fixture's claim block states a positive claim version (`2` when project claims are used),
  a `resource+jwt` type, `denyUnknownFields: true` and only claims from the published set.
- **T1.resource-token-project:** recorded project-scoped `resourceToken` cases replay over the sealed bridge and HTTP
  JSON/SSE wires with parity: bound projects return confirmed tokens, unbound/unknown/unauthorised projects refuse and
  never fall back to a wider or standalone token, and claims stay strict.
- **T1.service-declarations:** recorded service ticket cases replay the stable `agt` and address identity, renewal,
  identity/project mismatch refusal and clean `HOST_UNTESTED` refusal when a required host capability is absent.

## 17. Versions and wire compatibility

- **Package:** pin the exact installed release line. OpenCode `2.6.7` is the exact supported and recommended beta host; `tested` stays `[]` pending independently proven stock binary runs, never embedded SDK checks. Unmodified `2.6.7` has the same C3/RPC/storage-CAS limitations as `2.6.6`.
- **Manifest wire version:** `2`. Keep v1 consumers on separate v1 installations. Reject mixed installations before registration. Presentation stays at v1.
- **Credential wire (`resourceToken`):** when `project` is omitted the request and answer are unchanged. When supplied, the strict HTTP body is `{ audience, account, sessionID?, project? }` with header `x-opencode-project`; unknown fields remain errors (`deny_unknown_fields` hosts). JSON and SSE answers parse identically. Hosts deploy in this order: (1) accept and validate `project` and return confirmed `project`/`project_role`; (2) plugins send project requests; (3) once every host in a deployment supports project tokens, host caches key by project. Before step (1), a project request is safely refused (`400`/`403`) and never widens.
- **Claim contract:** token claims are versioned additively. Person-only tokens keep their shape; the wave adds `agt`, optional `on_behalf_of` (asker only), `project`, `project_role`, `grant_id`+`grant_rev` or `grants[{grant_id,grant_rev}]` and `cv: 2`. `role` keeps its org/account meaning. A verifier accepts unknown claims only after its issuer's mint is updated, and strict (`deny_unknown_fields`) token/request schemas roll out together: mint and verify must agree on the version before `cv: 2` tokens are accepted. Services fail closed on unknown restrictive grants or malformed claim combinations.
- **Service embedding:** `service.protocol` is `1`; a host supporting a different protocol or lacking a required host capability answers `HOST_UNTESTED`. Existing service plugins migrate through a host-side adapter that registers the neutral bridge, and may run their standalone mode meanwhile.
- **Contract additions are optional:** a host or app that ignores manifest metadata, icons, sources, actions or event mappings still runs every tool normally; nothing in the contract switches a tool off when an addition is unread.
- **Forward compatibility:** a host ignores a field an event, a page, a removal or an action's metadata carries and its wire version does not define. The published events schemas set `additionalProperties: true` for that reason; a manifest stays strict, so a misspelt key fails where its author can fix it.
- **Migration checklist:** (1) host principal carries `agent`, `onBehalfOf`, `owner`, `project`/`projectRole`, grants and trace ids; (2) plugins feature-detect `host.principal` and fall back to person-only behaviour; (3) hosts expose the project-scoped broker body and confirm project responses; (4) service hosts register `Symbol.for("opencode.plugin.services")` and publish capabilities; (5) run `plugin-kit conformance` with recorded `principals`, `resourceToken` and `service` fixture sections; (6) update pins in companion repositories in the order Identity mint, host broker, plugin-contract, service plugins.
- **Plugins** share the version line: each starts at `0.0.0-beta` with the `beta-v0.0.0` tag in the new org.

## 18. From source-contract v0.3

| v0.3 | v0 of plugin-contract |
|---|---|
| `sources` key, `contractVersion` | `capabilities` key, `version: 2` |
| acts | `actions`, with `methods` carrying `plans` and `commits` (#44) |
| `opencode` and app-specific keys | `capabilities.plugin`, `options`, `methods`; app placement moves into each app |
| `tools-rpc` (`<plugin>.tools`) | `register`, RPC id `<name>` |
| `describe` | diagnostics only; the catalogue serves manifests |
| `acceptV1`, `CONTRACT1_CODES`, `ERROR_ALIASES`, `BROKER_CODE_ALIASES`, `PROPOSED_CODES` | removed |
| `accounts.named`, `accounts.server` | `accounts.via`, profiles, one naming rule |
| App-named hints and routines | generic `hints` for any model-based consumer; routines belong to the consumer |
| `service` (PR #49), `orgs` (#44), `methods` (#44), thumbnail (#42), grant verifier (#40) | built in from v0.0.0 |

## 19. Telemetry

Every plugin captures its events in the one CloudEvents 1.0 envelope, into a local and durable spool first (rule 1.4,
decisions 0005, 0017 and 0053). The `telemetry` module carries the envelope, the `plugin.*` and `account.*` catalogues,
the shared core catalogue, chained `audit.record@1` hashing, 18-field `cost.line@2` validation, trace propagation,
OTLP/JSON encoding, contract rules and the local spool. It captures; only the host exports it.

The envelope is CloudEvents 1.0 (OTLP/JSON `ExportLogsServiceRequest` on the wire):

| Field | Holds |
|---|---|
| `specversion` | `1.0` |
| `id` | a unique id, set once when the record enters the spool |
| `time` | when it happened, as an RFC 3339 instant within signed 64-bit nanoseconds |
| `type` | `<name>@<version>`, such as `plugin.read@1`, `audit.record@1`, `cost.line@2` or `plugin.<plugin>.<event>@<version>` |
| `source` | `plugin://<component>/<version>` or `plugin://<component>/<version>/<deployment>` |
| `subjects` | plain unhashed ids (`tenant`, `acct`, `org`, `host`, `agent`, `session`, `turn`, `call`, `routine`, `device`), keyed by the collector |
| `traceparent` | W3C trace context (`00-<32hex>-<16hex>-<2hex>`), when the work has a trace |
| `tracestate` | optional W3C trace state carried alongside `traceparent` |
| `content` | optional consent level (`none`, `metadata` or `content`) |
| `data` | plain JSON fields matching the catalogue (canonical JSON on OTLP wire) |

Every catalogue entry declares its stage (`s1` to `s4`) and each field's JSON Pointer, JSON type, class (`metadata`,
`personal`, `content`) and optional pseudonym kind. Because `account` is a denied scrub key in the contract rules,
`plugin.*@1` and `account.*@1` declare `/account` as `"class": "personal", "pseudonym": "ref"`. A plugin's own events
use `plugin.<plugin>.<event>@<version>` in a catalogue named under `capabilities.telemetry`; `capabilities.events`
remains the host bus.

| Type | When |
|---|---|
| `plugin.read@1` | a read returned, with the count of events |
| `plugin.plan@1` | a planning call returned a plan, without writing anything |
| `plugin.commit@1` | an act or commit completed |
| `plugin.refused@1` | a call was refused; `outcome` is the contract's error-table code |
| `account.signed_in@1` | an account signed in and became ready |
| `account.signed_out@1` | an account signed out |
| `account.needs_sign_in@1` | an account needs a person to sign in again |
| `audit.record@1` | hash-chained audit row written for every act and refusal |
| `cost.line@2` | 18-field cost line emitted for provider-reported monetary charges |

`register` continues any valid W3C `traceparent` and `tracestate` from the host context (or starts a fresh trace), writes
it onto every spooled record, hands `call.traceparent` and `call.tracestate` to the handler, and lets clients propagate
trace headers to first-party bricks while stripping them on external services (`createBrickFetch`). For every call,
`register` writes `plugin.read@1`, `plugin.plan@1`, `plugin.commit@1` or `plugin.refused@1` with plain `agent`,
`session`, `acct`, `org`, `host` and optional `turn` subjects; when the host supplies them, call events also carry
metadata `agent_id` and `project_role` and personal-with-`ref` `project_id`, never content. For every act and refusal
it appends a chained `audit.record@1` in the same spool, failing closed (`UNAVAILABLE`) before running an act or if
writing its audit record fails. Audit rows derive `actor`, `on_behalf_of`, `agent_id`, `project_id`, `project_role`,
`session_id`, `turn_id`, `ask_id`, `grants` and `claims_version` strictly from `ctx.principal`; `on_behalf_of` is
absent/`null` for agent-initiated calls. Provider-reported monetary charges emit 18-field `cost.line@2` records carrying
plain `payer` and `agent` derived strictly from the host-asserted principal (`ctx.principal`), and handlers cannot
override payer, agent or session. None of these fields can be set by plugin wiring. Reads succeed on an unwritable spool
unless `telemetry.failClosed: "all"` is configured.

`accounts` writes an account's event when the plugin gives its status list to `createAccountTelemetry(...).record`.
A `ready` state writes `account.signed_in@1`; a `needs_sign_in` state after a ready one writes `account.signed_out@1`,
and otherwise `account.needs_sign_in@1`. `data.account`, `data.state` and redacted `data.reason` are carried in `data`,
with plain owner id in `subjects.acct`. A state that has not changed since the last record writes nothing, an `error`
state has no account event, and a log that cannot be written leaves the status answer unchanged.
