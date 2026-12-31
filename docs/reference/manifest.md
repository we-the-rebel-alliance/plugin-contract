# The manifest

A plugin declares what it can do in one top-level `capabilities` key in its `package.json` (contract §4). Apps, the
catalogue and the conformance kit read it **from the installed package on disk**, validate it strictly and hash it.
Nothing said over RPC is trusted as a manifest: an RPC id has no owner, so another plugin could answer in its name.

```json
{
  "name": "@we-the-rebel-alliance/example-plugin",
  "version": "0.0.0",
  "capabilities": {
    "version": 2,
    "plugin": {},
    "options": {},
    "methods": {},
    "sources": [],
    "actions": [],
    "events": {}
  }
}
```

`@we-the-rebel-alliance/plugin-contract/manifest` exports the schema, the validator, the hash and the helpers:

```ts
import { checkManifest, manifestHash, readInstalledManifest, findSource } from "@we-the-rebel-alliance/plugin-contract/manifest"

const checked = readInstalledManifest("/path/to/node_modules/@we-the-rebel-alliance/example-plugin", { version: "0.0.0" })
if (checked.ok) {
  checked.value.manifest            // the validated capabilities value
  checked.value.hash                // "sha256:…": a grant stores it, so a changed manifest invalidates the session
  findSource(checked.value.manifest, "example.messages")
}
```

## The shape

Only these keys are the manifest's own. Any other key is refused, except `x-<app>`: an app-only hint that every other
app ignores and no app may require.

| Key | Required | Meaning |
|---|---|---|
| `version` | yes | The wire version. Exactly `2`. Independent of the package's semver. |
| `plugin` | yes | Identity, title, summary, vendor, icons, and the OpenCode range with its tested releases. |
| `accounts` | no | How accounts work (§5). Absent: the plugin signs in to nothing. |
| `audiences` | no | Declared `resourceToken(audience)` target services for host credential brokering. |
| `service` | no | Host-neutral service-embedding declaration: protocol, capabilities and required host capabilities (#217). |
| `egress` | no | The hosts the plugin calls, and the authorisation server a sign-in uses (§4). Absent: it declares none. |
| `options` | yes | JSON Schema 2020-12 of the plugin's options. Must include `access`. |
| `methods` | yes | Every callable, including pass-through MCP tools. |
| `toolList` | no | Whether the tool list is stable, or the closed list of events that change it. Absent: a host may list again on any event. |
| `guestTools` | no | Tools a plugin's helper adds on another machine, such as the guest's `done` tool. Names for T0, not methods this plugin registers. |
| `sources` | yes | The reads an app can bind to. May be empty for a tools-only plugin. |
| `actions` | yes | The writes an app can offer a person. May be empty. |
| `telemetry` | no | Optional brick telemetry catalogue (`catalogue`, optional `sha256`) for `plugin.<plugin>.<event>@<version>` events. |
| `events` | yes | The bus events the plugin emits. |
| `errors` | no | The plugin's own error codes, beyond the contract's table (§12). Absent: only the contract's codes. |
| `x-<app>` | no | App-only hints. Never required, never read by another app. |

### `plugin`

```json
{
  "name": "example",
  "title": "Example",
  "summary": "Messages, channels and files.",
  "vendor": { "id": "example", "name": "Example Inc.", "domain": "example.com" },
  "icons": [{ "src": "assets/icon.svg", "type": "image/svg+xml" }],
  "host": { "opencode": "2.6.7", "tested": [] }
}
```

- `name`: 1 to 31 lowercase letters or digits, **no hyphen**. A hyphen separates an account alias, and everything derives
  from the name: repository, package, tool namespace, RPC id, permission actions, capability ids, integrations, MCP
  servers and bus events (contract §3).
- `title`, `summary`: what a person reads.
- `localMachine`: optional `true` only for a plugin whose work runs on the person's own machine. It is never inferred from a missing `accounts` block. Ordinary local tools and `export` then follow the person's own OpenCode rules; `send`, `share`, `delete`, `admin` and spending tools force a fresh question. `register` wiring may also set `localMachine`.
- `vendor`: the provider's stable id, name and main domain. No scheme or path in `domain`.
- `icons`: at least one; `src` is a path inside the installed package.
- `host.opencode`: exactly `2.6.7`, the supported and recommended beta host. `tested` lists only independently proven stock binary runs and is empty pending verification; a release requires that evidence and `tested: ["2.6.7"]`. Embedded SDK checks never fill `tested`. `assertHost` starts on any other version and exposes `hostTestStatus`, whose `tested: false` note says the release is untested; it refuses only a missing required host API and names it.

### `accounts`

```json
{
  "via": "integration",
  "profile": { "$ref": "#/options/properties/accounts/additionalProperties" },
  "owner": "mailto"
}
```

- `via`: `integration` (the plugin holds the credentials), `mcp` (the vendor's MCP server holds them, with its own
  OAuth) or `local` (one account, the machine's identity).
- `profile`: a JSON-Schema `$ref` into `options`, pointing at the profile schema every alias is checked against. Optional.
- `owner`: the scheme a probe's owner id uses, such as `mailto`.
- `attribution`: optional `{ kind: "on_behalf_of", header?: "<header>" }`. When set, non-read calls require a host-asserted `onBehalfOf` principal (`NEEDS_SIGN_IN` otherwise).

When `accounts` is present, `options` must declare `accounts` with an `additionalProperties` schema and must include
`access`. See [accounts](accounts.md).

### `audiences`

An optional array of up to `16` distinct audience names (`^[a-z][a-z0-9._-]{0,63}$`) that the plugin requests via
`call.resourceToken(audience)` (`#185`). `resourceToken` refuses any undeclared audience before contacting the host.
A project request uses the same declared audience and adds `{ project }`; see [credentials](credentials.md#project-scoped-resource-tokens).

### `service`

An optional host-neutral service-embedding declaration for a service plugin (#217). It names no host product:

```json
"service": {
  "protocol": 1,
  "capabilities": ["ticket", "renewal"],
  "requires": ["service.ticket@1", "service.renewal@1"]
}
```

- `protocol`: exactly `1`, the service-embedding protocol version.
- `capabilities`: at least one of `ticket`, `renewal`, `wake`, `delivery`, `narrow` or `announcement`, with no repeats.
- `requires`: optional host capabilities from `service.ticket@1`, `service.renewal@1`, `service.wake@1` and `service.delivery@1`; a host without one refuses with `HOST_UNTESTED`.
- The declaration is part of the manifest hash. See [service](service.md).

### `egress`

An optional declaration of the hosts a plugin contacts, so a host that runs connectors can review one list and later
enforce it (#148). This contract does not enforce the block: a plugin without it still conforms, and declaring a host
does not allow or refuse anything.

```json
"egress": {
  "hosts": ["api.example.com", "*.uploads.example.com"],
  "authorization": ["accounts.example.com", "oauth2.example.com"]
}
```

| Field | Meaning |
|---|---|
| `hosts` | Every host the plugin's code, or a binary it runs, calls at run time to read or act. This includes the vendor's MCP server, an upload host and a host the plugin polls. At least one. |
| `authorization` | The OAuth authorisation server and token endpoint hosts a sign-in uses. They are often discovered at sign-in from the server's metadata rather than fixed in the code, so declare the host the discovery resolves to, and the token endpoint's host when it differs. Empty when sign-in is a key. |

- Each entry is a lowercase DNS name with no scheme, port, path, query, fragment or trailing dot. The only wildcard is
  a leading `*.`, which matches subdomains and not the bare domain.
- A name has at least two labels, so a single-label name such as `localhost` is refused.
- A name is at most 253 characters and each label at most 63. An IPv4 address such as `192.168.0.1` is not a DNS name
  and is refused: a plugin that calls one declares the name that resolves to it.
- A host the plugin only displays as a link is not an endpoint. It belongs in the source's `urlHosts`, which is display
  safety.
- Neither list repeats a host.
- The block is part of the manifest hash, so a changed host list changes what a grant records.

### `options`

```json
{
  "type": "object",
  "properties": {
    "access": { "type": "string", "enum": ["all", "ask-changes", "read-only"], "default": "all" },
    "accounts": { "type": "object", "additionalProperties": { "type": "object", "properties": { "region": { "type": "string" } } } },
    "allowUntestedHost": { "type": "boolean", "default": false }
  }
}
```

A JSON Schema 2020-12 object. It must include `access`; it must include `accounts` when `accounts` is declared; it may
include `allowUntestedHost`. Plugin-specific options follow. Titles and descriptions double as form labels. The
validator also checks that zod can read the schema (`z.fromJSONSchema`), so a consumer never has to interpret a schema
this package cannot.

### `methods`

One table covers every callable, so a consumer knows how risky a call is before the plugin runs.

```json
{
  "status": {
    "class": "read",
    "description": "Read the plugin's state and its accounts.",
    "input": { "type": "object", "properties": {}, "additionalProperties": false },
    "accounts": "none"
  },
  "probe": { "class": "read", "accounts": "optional", "operations": ["example.users.get"] },
  "events_list": { "class": "read", "accounts": "optional" },
  "plan_send": { "class": "read", "plans": true, "accounts": "optional" },
  "send_message": { "class": "send", "commits": "plan_send", "accounts": "optional", "operations": ["example.messages.create"] },
  "mcp:*": { "class": "read" }
}
```

| Field | Meaning |
|---|---|
| `class` | `read`, `write`, `send`, `share`, `delete`, `export` or `admin`. Required. |
| `description` | The tool's description. Optional. On a register method it is the live agent tool's, checked by T1; on an `mcp:<tool>` row it is the plugin's claim from the vendor's tool definition. Not on `mcp:*`. |
| `input` | The tool's input, as JSON Schema 2020-12. Optional. On a register method it is the full live tool input: `account` for a method that takes one, and exactly `{ planId }` for a commit. On an `mcp:<tool>` row it is the plugin's claim. Not on `mcp:*`. |
| `accounts` | `optional` when the method takes an `account`, `none` when it does not. Defaults to `none`. |
| `operations` | The provider operations the method may assert, for grants and session rules. |
| `plans` | `true` for a method that dry-runs a change; the register mints its `planId`, and the plan commits once, only through that method. |
| `commits` | The planning method this method commits. It then takes only `{ planId }`. |
| `operationIdField` | Optional caller operation identity input field for a direct `write` method without `plans` or `commits`; the input schema must declare it as a bounded non-empty string. Absent on a call, the call stays keyless. |
| `effect` | A narrowing of `access`: `ask` or `deny`, never `allow`. |
| `pinned` | `true` for the one method Code Mode sends on every turn. |
| `intent` | `true` for an evidence-gated escape-hatch method (such as SQL, raw HTTP or `script_run`) that accepts a short `intent` string captured only in `content`. |

A method declares `operationIdField` only when it is class `write`, has neither `plans` nor `commits`, and is not a pass-through MCP row. When the manifest carries `input`, that schema and the handler input schema must satisfy the conservative supported subset: the field is declared directly in `properties` and resolves through local refs to one plain string schema with explicit `minLength` at least 1 and `maxLength` at most 320. The field must not be listed in `required`, `dependentRequired`, `dependencies` or `dependentSchemas` at the root or any wrapper/referenced schema; schemas using `minProperties` to force presence, root combinators, matching `patternProperties`, or applicable object `additionalProperties` are refused. It must not be private (`private: true`) or `writeOnly` at the root, property, matching pattern, applicable additional schema, wrapper, variant or referenced schema; a private operation id is refused because the durable value is stored. Pass-through MCP rows cannot declare it.

A plugin fills `description` and `input` from its tool definitions at build time, so an app can show how to call a method
before the provider is connected. On a register method, `T1.methods` checks each declared value against the live tool.
An `mcp:<tool>` row carries the plugin's own claim from the vendor's tool definition; T1 does not load the vendor's
server, so it does not check that claim. `mcp:*` is a wildcard with no one tool, so it carries neither field. Both fields
are optional, and a method without them is unchanged.

Rules:

- `status` is required on every plugin; `probe` is required on every plugin that declares `accounts` (§11).
- A `commits` target is an own declared method that declares `plans: true` and is class `read`, and it is not the method itself. A method cannot both plan and commit. A plan has one commit method. A read-class commit method that commits a read plan stays valid outside actions, for example a metered query pair.
- A source `method`, a detail `method` and `scope.suggest.method` name own declared methods that are class `read`.
- An action `preview` names an own declared class `read` method with `plans: true`, and belongs to one action. An action `commit` names an own declared method that commits that preview and is not class `read`, belongs to one action, and is the preview's only commit method. Method reference lookups never accept a name inherited from `Object.prototype`, and action previews and commits require actual handlers at registration.
- **Commit naming (P1-3):** a commit method is named `commit_<action>`, and the plan it commits is `plan_<action>`, with
  the same `<action>` in both, such as `plan_send_invoice` and `commit_send_invoice`. The pair reads as one change in
  an audit, a session rule and a tool listing, and a reviewer can tell a commit from another write by its name alone.
  `<action>` names the change, not the provider call: `commit_archive_thread`, never `commit_archiveThread` or
  `commit_archive_endpoint`. This is a convention, not a validation rule, so a plugin that already ships `write_note` or
  `send_message` as its commit keeps that name and stays valid; a new plugin, and a new method in an existing plugin, uses
  the `commit_<action>` form. The class rules above still decide the class from the change itself: a method that sends
  someone a message is class `send` whatever its name, and a name never overrides the class.
- At most one method has `pinned: true`. None by default. A pin is allowed only when session data shows most of a
  plugin's sessions call it, and its signature stays within about 1,000 tokens.
- `delete_*` and `remove_*` are class `delete`; `send_*` and `post_*` are class `send`; `share_*` is class `share`
  (contract §16). A share *preview*, however, writes nothing: `share_preview` and `share_<noun>_preview` declare class
  `read`, and every other `share_*` method stays class `share`. The rule applies to contract method names, not to
  `mcp:<tool>`.
- Pass-through MCP tools are declared as `mcp:<tool>` or `mcp:*` and keep the vendor's case (`mcp:getJiraIssue`). Two tool names that normalise to the same effective OpenCode action (`files.delete` and `files_delete`), or that differ only in case (OpenCode's matcher is case-insensitive on Windows), are refused at both names.
- A concrete `mcp:<tool>` row is a reviewed pass-through declaration, separate from a callable plugin method. It carries its class, effect, operations, optional accounts and optional description and input as the plugin's claim from the vendor's tool definition. Pass-through declarations cannot declare `plans` or `commits`, and no plan, commit, action preview or commit, source method, detail method or suggestion method may name one. The wildcard `mcp:*` is a policy row and carries no `description`, `input`, `plans` or `commits`; no gateway reference may name it either.
- `mcp:*` is a wildcard and carries no `description` or `input`; an `mcp:<tool>` row may carry them as the plugin's own claim from the vendor's tool definition, which T1 does not check because the vendor's server owns the tool.
- A tools-only plugin over a vendor's MCP server declares `mcp:*` and `mcp:<tool>` rows, with `sources` and `actions` empty (contract §6). It marks a tool that reaches someone or costs money with its class and `effect: "ask"`. `methods.mcp-wildcard` warns only about a row that has the same class, `effect` and `operations` as `mcp:*`; a row that differs is kept, in either direction, so a plugin's reviewer is the check on a row that lowers a tool's class below `mcp:*`.
- `guestTools` names the tools a plugin's helper adds on another machine, such as the guest's `done` tool. They are not methods this plugin registers: T0 accepts `<plugin>_<guestTool>` in a skill, and the name must not collide with a declared method.

### `toolList`

A host lists a plugin's tools and keeps the listing. When it cannot tell what a credential or server event changed, it
clears the listing and lists again. A plugin that knows declares it once, so the host can skip what cannot have changed
(#142):

```json
"toolList": { "stable": true }
```

```json
"toolList": { "changesOn": ["sign_in", "sign_out"] }
```

| Field | Meaning |
|---|---|
| `stable` | `true`: the list is fixed for the plugin's whole life, and no event changes it. |
| `changesOn` | The closed list of events that change the list: at least one, no repeat. An event outside it never clears the listing. |

The events are:

| Event | When it happens |
|---|---|
| `sign_in` | An account became ready. |
| `sign_out` | An account stopped being ready. |
| `account_change` | An account was added or removed, or an alias's active account changed. |
| `credential_refresh` | The credential behind an account was renewed or replaced. |

- A declaration names `stable` or `changesOn`, never both, and neither is empty.
- An event outside `TOOL_LIST_EVENTS` is refused.
- Absent: a host keeps today's behaviour and may list again on any event.
- A host clears only the listing of the plugin the event belongs to, and, for a credential event the host can tie to
  one server, only that server's listing (contract §5). An event that matches no alias cannot be tied to a server, so
  the host keeps the default: it clears every listing for that plugin and lists them again, as it does for a plugin
  that declares nothing. An event on another plugin never clears this one's listing.
- The declaration is part of the manifest hash, so a change from stable to changing asks the person again.

### `sources`

A source is an events feed with a cursor, or a snapshot of the latest state.

| Field | Kind | Meaning |
|---|---|---|
| `id` | both | `<plugin>.<capability>`, such as `example.messages`. The first segment is the plugin's name. |
| `kind` | both | `events` or `snapshot`. |
| `category` | both | Required semantic category (`email`, `chat`, `meeting`, `calendar`, `session`, `document`, `file`, `web`, `work`, `code`, `social`). Included in `manifestHash`. |
| `method` | both | The declared method that reads it. |
| `input` | both | The fixed input that selects it, such as `{ "source": "messages" }`. |
| `service` | both | Optional product `{ id, label }`. A repeated id has one reviewed label. Omission groups with the plugin. |
| `identityService` | both | Optional registered provider namespace. May coexist with the product. |
| `operations` | both | The provider operations its reads assert. |
| `scope` | both | `{ keys, describe, suggest? }`: what a person confirms. A key is a bare name (exact non-independent set shorthand) or a strict descriptor `{ key, kind, independent?, dynamic?, cardinality?, default?, describe }`. `suggest.method` is a declared read that lists values. |
| `cadence` | both | `{ providerMinMinutes?, suggestMinutes? }`. |
| `signals` | both | How it can nudge: `bus`, `mcp-events`, `webhook`. |
| `private` | both | Everything it reads is personal. Shown at consent. |
| `cost` | both | `{ class: free \| metered \| billed, units? }`. `free` states no `units`; `billed` requires exact nonempty priced `units: [{ per, usd }]`; `metered` accepts priced units or omits `units`, which means the unit price is unknown, never free or zero. Each `usd` price is positive and converts exactly to whole safe USD micros under the canonical IEEE-754 binary64 shortest roundtrip decimal rule, at most `9007199254.74099` USD; see [schemas](schemas.md#usd-number-and-multipleof-0000001-contract). |
| `maxBytes` | both | The most bytes one answer may take: default 64 KB, at most 1 MB. |
| `details` | events | Follow-up reads of one event: `{ id, method, from }`, where `from` names only identifying event fields. |
| `facts` | events | The fact types its events carry. |
| `hints` | events | Hint files the package ships, relative paths ending in `.md`. |
| `urlHosts` | both | The hosts an event's `url` and `thumbnail` may point at. |
| `urlSchemes` | events | The schemes besides `https` that an event's `url` may use, such as `tg`. At most eight lowercase names, no repeats, and never a dangerous scheme such as `http`, `javascript`, `data` or `file`. |
| `reads` | events | A core event kind (`message`, `meeting`, `session`, `bookmark`, `issue`, `pr`, `commit`, `doc`, `event`, `task`, `file`) or `x-<plugin>/<kind>`. |
| `thumbnails` | events | `true` when the source can answer `thumbnail` (#42). Requires `urlHosts`. |
| `output` | snapshot | A registry output name (`agenda`, `inbox`, `metric`, `list`, `progress`, `note`, `links`, `countdown`, `image`, `thread`, `table`, `record`) or `x-<plugin>/<name>`. |
| `outputSchema` | snapshot | The JSON Schema 2020-12 of an `x-` output, stated inline: `read` checks `data` against it. A registry output keeps the registry's schema and refuses the key. |
| `params` | snapshot | The params a consumer supplies at read time: a map of name to JSON Schema 2020-12 with annotations and a strict `binding`. Absent: the source takes none. |

`details[].from` may name `external_id`, `kind`, `occurred_at`, `url`, `thread`, `actors`, `labels` or `hash`. It never
names `title` or `text`, so item text cannot choose what is read next.

A snapshot's `params` is how a store query, a spreadsheet range or any other read-time input reaches the plugin:

```json
"params": {
  "sql": {
    "type": "string", "maxLength": 10000, "required": true, "describe": "The SELECT to run.",
    "binding": { "kind": "scope", "key": "query" }
  },
  "project": {
    "type": "string", "required": true,
    "binding": { "kind": "scope", "key": "project" }
  },
  "location": {
    "type": "string",
    "binding": { "kind": "authority", "capability": "location.read" }
  },
  "since": { "type": "string", "relative": true },
  "owner": { "type": "string", "me": true }
}
```

Each value is a JSON Schema 2020-12 for the value the method receives. Beside it, `relative: true` resolves a relative
time or window, `me: true` allows `$me`, `required: true` makes the param one every read must supply, and `describe` is
the sentence a person reads. Every param publishes a strict `binding`: `scope` names a declared scope key whose
granted restriction constrains the value; `trusted` is allowed only with `relative: true` or `me: true` (and is the
truthful implied binding for those annotations when `binding` is omitted); `authority` requires a host-verified
capability. A param that is neither bound nor annotated with `relative`/`me`, an unknown binding field, a binding to
an undeclared scope key, or a binding that conflicts with `relative`/`me` fails validation. A `scope`-bound param
follows the declared key's kind: a `set` key takes and compares a non-empty list of strings (normalised, and a subset
only when the key is an independent static set), while a string selector such as SQL or a project id binds to a
declared `scalar` key and must equal that key's exact granted choice; scalar binding never infers a subset. For
`me: true`, `$me` maps to the trusted signed-in account owner from host context, a literal value must equal that
owner, and a default must be `"$me"` rather than an arbitrary literal id. `read` refuses a param the source does not
declare, a param that fails its schema, and a read that misses a required one. It then merges the resolved params into
the method's input, where the source's fixed `input`, the account and the scope still win. An events source declares
no `params`: its `since`, `cursor`, `limit` and `thumbnails` are the contract's. See [params](params.md).

A source `scope` key may be a bare name or a strict descriptor object:

```json
"scope": {
  "describe": "Projects, exact query/project selectors and labels to read.",
  "keys": [
    {
      "key": "projects",
      "kind": "set",
      "independent": true,
      "dynamic": false,
      "cardinality": { "min": 1, "max": 4 },
      "default": ["P1"],
      "describe": "Project ids to read."
    },
    { "key": "query", "kind": "scalar", "describe": "The exact SELECT query to run." },
    { "key": "project", "kind": "scalar", "describe": "The exact project id to read." },
    "labels"
  ],
  "suggest": { "method": "list_projects" }
}
```

Descriptors are closed objects: unknown fields are refused. `kind` is `set` (a non-empty list of exact strings),
`scalar` (one JSON scalar) or `opaque` (an order-sensitive exact JSON value). Exact equality is the default for every
dimension; `independent: true` is allowed only on a `set` and explicitly permits a request subset within the grant.
`dynamic: true` means set membership can change over time and still requires exact equality. `cardinality` bounds the
size of a `set` or array restriction; it is unsupported on a `scalar` key (one scalar value), and when declared on an
`opaque` key both the restriction and any published default must be arrays. `default` must match the key kind and
satisfy the same non-empty, cardinality and scalar/opaque rules as a runtime restriction. Scalar strings are at most
200 characters with no control characters, and empty strings, lists, objects and nested empties are refused for opaque
restrictions; explicit `null` and other non-empty scalar values remain valid. `describe` is the key's meaning at
consent. The bare-name shorthand
`"labels"` is precisely the truthful default: `kind: "set"`, `independent: false`, `dynamic: false`, `describe` equal
to the scope sentence, with no invented cardinality or default. An absent `scope` allows whole-source consent only.
Scope descriptors and param bindings are in both `manifestHash` and `consentHash`, so changing exactness, cardinality,
default, meaning, binding kind/capability or key requires fresh consent.

`identityService` uses 1 to 64 lowercase letters, digits or hyphens, with alphanumeric ends. Exclude address
schemes. The host checks the registered mapping, refuses conflicts and verifies the exact configured issuer from
credential-bound evidence. Use the configured authorisation origin only when no explicit issuer is configured.
Workspace-local ids need a verified workspace issuer. An alias, product, callback or plugin probe proves nothing.
Split `provider:subject` at the first colon. Preserve the subject bytes and case. Look up only the exact tuple
`(identityService, verified issuer, subject)`. Unknown providers, unavailable evidence and mismatches leave attribution
unresolved. Addresses stay addresses: a source with no `identityService`, or only the product `service: { id, label }`,
stays address-only, and `mailto:` or `email:` actors never prove a provider subject. Require at least one genuine
provider-subject example in the exact declared scheme across the accepted event-feed recording; legal address-only
observations on other pages stay allowed, while any declared subject in that scheme that is empty, malformed, an
address mislabelled as provider, or an email-basis identity fails even alongside a valid one. Opaque provider subjects
preserve every byte after the first colon, such as `provider:urn:example:123`. A snapshot can identify only a verified
account owner. These fields confer no authority.

Require explicit `category`, boolean `private`, unique nonempty `operations` and `cost`. A `free` cost forbids units,
a `billed` cost requires exact nonempty priced units, and a `metered` cost without units means the unit price is
unknown, never free or zero. Every `usd` price is positive and converts exactly to whole safe USD micros under the
canonical IEEE-754 binary64 shortest roundtrip decimal rule, at most `9007199254.74099` USD; the manifest schema and
published `capabilities.json` enforce the same conditional and exact price bounds. Paid reads also need an enforceable
host bound, current ceiling and measured usage, as [read-policy](read-policy.md) describes. Mixed data stays personal.
`resolveSourceCategory` returns `unmatched` for a missing declaration. `sourceCategoryOf` then returns `undefined`.
Neither helper infers a category. With no `signals` the source is pull only.

A snapshot whose output is an `x-<plugin>/<name>` states the output's JSON Schema 2020-12 inline as `outputSchema`
(D1494). The registry does not hold the shape, so the source carries it: `read` checks the answer's `data` against it
through the same `checkOutput` path as a registry shape, and a `pick` is checked against its paths. A schema the manifest
validator cannot compile is refused at its path, `capabilities.sources[<n>].outputSchema`. A registry output keeps the
registry's schema and refuses the key. Every other field of the source works the same for both, and an `x-` source that
states no schema still passes the manifest check and is read unchecked, as it did before the field existed; stating a
schema is what makes `read` check the data (D301).

```json
{
  "id": "example.channels",
  "kind": "snapshot",
  "output": "x-example/channels",
  "outputSchema": {
    "type": "object",
    "properties": {
      "channels": {
        "type": "array",
        "items": {
          "type": "object",
          "properties": {
            "id": { "type": "string" },
            "label": { "type": "string" },
            "kind": { "type": "string", "enum": ["channel", "direct"] }
          },
          "required": ["id", "label", "kind"],
          "additionalProperties": false
        }
      }
    },
    "required": ["channels"],
    "additionalProperties": false
  },
  "method": "channels_overview",
  "cost": { "class": "free" }
}
```

### `actions`

```json
{
  "id": "example.messages.send",
  "title": "Send message", "description": "Send the reviewed message.", "reversible": false,
  "effects": ["notify"],
  "preview": "plan_send",
  "commit": "send_message",
  "input": { "type": "object" },
  "output": { "type": "object" }
}
```

- `id`: `<plugin>.<action>`.
- `title`, `description` and `reversible` are required. Title every rendered property, including nested form fields.
- `effects` is a nonempty unique list. Use `local` alone or combine `notify`, `spend` and `irreversible`.
  Method `effect: ask|deny` is independent; the kit warns when a `send`, `share`, `delete`, `admin` or `export` method or a non-local action commit lacks `effect: "ask"` (or the stronger `"deny"`). A local action still needs permission.
- A reversible action requires `undo`, another declared action id, and conformance requires a recorded undo proof bound
  to that exact action with independent before, after and restored observations (including for `local` actions). Test
  the inverse action separately. Exclude `irreversible`. Omit `undo` for other actions. `appliesTo` is optional.
- `preview`, `commit`: two **different** declared methods. The preview writes nothing.
- `input`, `output`: JSON Schema 2020-12.

```json
{
  "id": "example.messages.reply",
  "title": "Reply",
  "description": "Reply to a message in the thread.",
  "reversible": false,
  "appliesTo": {
    "sources": ["example.messages"],
    "events": [{ "kind": "message", "input": { "messageId": "external_id" } }]
  },
  "effects": ["notify"],
  "preview": "plan_reply",
  "commit": "send_reply",
  "input": { "type": "object" },
  "output": { "type": "object" }
}
```

`appliesTo.sources` holds one or more source prefixes, each a declared source id or a dotted prefix of one, such as
`example` for `example.messages`. `appliesTo.events[]` is `{ kind?, kinds?, input, promptField? }`. `kind` names one event kind or a list of kinds, and `kinds` names one or more specific kinds (at least one is required); `input` maps each declared action input property to an event field: `external_id`, `kind`, `occurred_at`, `url`, `thread`, `actors`, `labels`, `hash`, `source`, `account`, `reply_to`, `audience`, `domains`, or `ids.<key>` for one key of the event's bounded `ids` identifier map; `promptField` names the string input property that carries the person's own words and cannot also be filled from the event. A mapping to a field the action input schema does not declare, or an `ids.<key>` value that does not match the identifier key rule, fails `checkManifest`.

### `events`

Only `changed`, `status` and `account` are the manifest's bus events (contract §10). Each is declared with an empty
object; the data's shape is the contract's.

```json
{ "changed": {}, "status": {}, "account": {} }
```

### `telemetry`

Optional declaration of a plugin's own brick telemetry catalogue (`decision 0053 §16`) for domain events named
`plugin.<plugin>.<event>@<version>`:

```json
"telemetry": {
  "catalogue": "telemetry/catalogue.json",
  "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
}
```

- `catalogue` is a relative POSIX JSON path inside the installed package (no `..` segments).
- `sha256` is optional (64 lower-case hex digits); when set, conformance verifies the file digest matches.
- The catalogue document must satisfy `catalogue.v2` (`format: 1`), set `namespace` to `"plugin." + plugin.name`, and
  declare every field's pointer, JSON type and class (`metadata`, `personal` with optional `pseudonym`, or `content`).
- `capabilities.events` remains the host bus declaration (`changed`, `status`, `account`) and is separate from telemetry.

### `errors`

A plugin may answer a code outside the contract's table when the answer is not a failure of a call. The usual case is a
code in `status.nextStep`, such as a bundled skill that is missing while the plugin still starts and its tools still
work. The plugin declares each such code, so the generated errors table is complete and conformance can check it.

```json
{
  "SKILLS_INVALID": {
    "surface": "status",
    "meaning": "a bundled skills/<id>/SKILL.md is missing or has invalid frontmatter; the plugin still starts"
  }
}
```

- The key is an upper-case code of at most 40 characters (`A` to `Z`, digits and `_`), and not one the contract's table
  holds already.
- `surface` is where the code is shown. Only `status` exists: a code a handler throws is read as `UNAVAILABLE`, so a
  thrown failure uses the contract's table.
- `meaning` is one line of plain text, at most 200 characters.
- `plugin-kit docs` writes each declared code after the contract's codes in the generated errors table, and the code
  is part of the manifest hash.
- Conformance refuses a recorded `status.nextStep` that starts with a code the table and the manifest both lack
  (`status.code`).

## Validation and error paths

`checkManifest(value)` returns `{ ok: true, value }` or `{ ok: false, problems }` where every problem names its path from
`capabilities`:

```
capabilities.methods.send_message.class: a send_* or post_* method must be class send
capabilities.methods.send_message.commits: "plan_send" does not declare plans: true
capabilities.sources[0].thumbnails: a source that declares thumbnails must declare urlHosts
capabilities.sources[0].urlSchemes[0]: is forbidden and can never be declared
capabilities.options.properties.access: the options schema must include access
capabilities.extra: is not a key the manifest defines; app-only hints use x-<app>
```

`manifestProblems(value)` is the same list, or `[]`. Validation requires plain own JSON data recursively. It refuses
a member named `__proto__`, undefined and non-finite numbers, inherited or exotic objects, getters, non-enumerable or
symbol members and cycles, because object assignment or record parsing would change the value and a non-finite value
cannot be hashed. It also compares the full canonical JSON of the input with the validated value, so every consent,
registration and installed path receives only a manifest whose canonical form and hashes are unchanged. Every accepted
manifest keeps its exact JSON value through validation, so its full and consent hashes equal the hashes of its input.
`readInstalledManifest(directory, { version? })` reads the installed `package.json`, checks the version when one is
named, validates `capabilities` and hashes the declared value. Its problems name the package and version first. A hash
failure or a value that changes on validation returns a problem rather than throwing.

Keep v1 plugins and consumers on separate installed v1 release lines. Each reader accepts only its own numeric
wire version. Reject missing, malformed, unsupported and mixed declarations before registration or consent. Never
coerce a version or retry another reader. The optional presentation sidecar stays at version 1.

## Canonical hashing

The hash is `sha256:` and the hex digest of the **canonical JSON** of `capabilities`:

- object keys are sorted by UTF-16 code unit at every depth;
- arrays keep their order;
- an object member whose value is `undefined` is left out; `undefined` inside an array becomes `null`;
- strings use JSON's escaping; numbers must be finite; `-0` is written `0`.

Use UTF-8 bytes without whitespace, BOM or final newline. Use ECMAScript JSON string escaping and finite number
formatting. `manifestHash` covers the entire capabilities object. `consentProjection` validates v2 and omits only
`plugin.title`, `plugin.summary`, `plugin.icons` and each source product's `service.label`. It retains `version: 2`,
all extensions, product ids, action copy and array order. `consentHash` hashes this projection the same way.
Keep the original consent record. A covered change needs fresh consent. For display changes verify the package and
both projections, invalidate stale sessions, plans, baked data and caches, then issue a new grant on the full hash.
Authority, destination or binding changes require fresh authorisation regardless of the digest.

The package exports `./fixtures/v2/*.json` and `./schemas/*.json`. Start with `capabilities.json`. Each row of
`validation.json` changes one path in a fresh copy. Set `value` if present, otherwise remove the key. Numeric array
indices are decimal strings. `valid` is the expected validator verdict. `legacy.json` is a v1 negative control.
`hashes.json` contains exact canonical full and consent strings and both digests. `identity.json` supplies host
lookup inputs and expected tuples or null. Only `quill` is registered in this synthetic directory.
A tuple is a lookup request only. Run the same JSON in every language.
The generated schema describes structure. Check references, form titles, undo semantics and other cross-field rules
with the validator too.

## Built-in declarations


### `methods`: `plans` and `commits` (#44 item 2)

`plans: true` says the method dry-runs a change. `commits: "<method>"` says this method commits that exact plan, and a
consumer refuses any input but `{ planId }`. The validator checks the target is an own callable method, plans, is class
`read`, and is another method. A pass-through MCP declaration cannot be either side of a plan edge.

### `owner.orgs` (#44 item 2)

A probe address answers `owner: { id, label, verified?, orgs? }`. `orgs` names at most five organisations the provider
says the account belongs to, each `{ id, label }` with a scheme-qualified id (`domain:example.com`,
`slack-team:T0123`). A consumer checks its allow list against the ids; it never parses the owner's own id. `verified:
false` on the owner covers its `orgs` too. `ownerProblems(owner)` and `ownerOrgProblems(orgs)` are exported, and the
probe-answer check uses them.

### `thumbnail` (#42)

An events source may declare `thumbnails: true`, and must then declare `urlHosts`. A read asks for thumbnails with
`thumbnails: true`; only such a source accepts it. An event then carries `thumbnail` when the item has one. It is
never `null`, is left out when not asked for, and stays **outside `eventHash`**: how an item looks is not what it says,
a rotating CDN link does not edit the item, and one item keeps one hash. `thumbnailUrlProblems(url, urlHosts)` checks
that a URL is:

- `https:`, at most 2048 characters;
- free of user info, a query string and a fragment, so it cannot carry a signature or a token;
- on a host that matches one of the source's `urlHosts` (`*.cdn.example` matches subdomains, not the bare domain).

### Link schemes

An events source may declare `urlSchemes`: the schemes besides `https` that an event's `url` may use, such as `tg` for a
chat in Telegram. `https` is always allowed and is not declared. The default does not change: a source that declares no
`urlSchemes` keeps only `https` links, and every undeclared scheme is dropped.

Each entry is a lowercase scheme name matching `URL_SCHEME_PATTERN` (`^[a-z][a-z0-9+.-]{0,31}$`): at most 32
characters, with no colon and no slashes. A source declares at least one and at most eight (`URL_SCHEMES_MAX`), with no
repeats.

An event's link with a declared scheme must start with the scheme exactly as declared, in lowercase (`TG://x` is
dropped); must have at least one character after the colon; must hold printable ASCII only, with anything else
percent-encoded by the plugin; and must be at most 2048 characters.

No source may declare a scheme in `FORBIDDEN_URL_SCHEMES`, because a client that opens one runs code, reads local data,
or reaches a place a link in a feed must never reach: `about`, `afp`, `applescript`, `blob`, `chrome`,
`chrome-devtools`, `chrome-extension`, `chrome-search`, `chrome-untrusted`, `cifs`, `content`, `data`, `dav`, `davs`,
`devtools`, `dict`, `edge`, `file`, `filesystem`, `ftp`, `ftps`, `gopher`, `hcp`, `http`, `intent`, `itms-services`,
`jar`, `javascript`, `jnlp`, `ldap`, `ldaps`, `livescript`, `mhtml`, `microsoft-edge`, `mk`, `moz-extension`,
`ms-appinstaller`, `ms-browser-extension`, `ms-its`, `ms-msdt`, `ms-officecmd`, `ms-search`, `nfs`, `rdp`, `res`,
`resource`, `rlogin`, `safari-extension`, `safari-web-extension`, `search`, `search-ms`, `sftp`, `shell`, `shortcuts`,
`smb`, `ssh`, `telnet`, `vbscript`, `view-source`, `vnc`, `vscode`, `ws` and `wss`. `https` is refused as a
declaration: it is always allowed and is not declared.

A deny-list is never complete. It stops the known dangerous schemes; the consumer's own allow-list is the real control.

`urlHosts` covers `https` links only, so a declared scheme is not bound to a host. A thumbnail and a fact's `url` stay
`https`. `urlSchemeProblem(scheme)` refuses one declared entry, and `eventUrlAllowed(url, urlSchemes)` is the one rule
for an event's `url`.

```json
{
  "id": "example.messages",
  "kind": "events",
  "reads": "message",
  "method": "events_list",
  "cost": { "class": "free" },
  "urlSchemes": ["tg"]
}
```

A consumer decides whether to keep or open such a link; see [the consumer guide](../guides/consumers.md#before-opening-a-link-with-a-declared-scheme).

## A complete example

```json
{
  "version": 2,
  "plugin": {
    "name": "example",
    "title": "Example",
    "summary": "Messages, channels and files.",
    "vendor": { "id": "example", "name": "Example Inc.", "domain": "example.com" },
    "icons": [{ "src": "assets/icon.svg", "type": "image/svg+xml" }],
    "host": { "opencode": "2.6.7", "tested": [] }
  },
  "accounts": {
    "via": "integration",
    "profile": { "$ref": "#/options/properties/accounts/additionalProperties" },
    "owner": "mailto"
  },
  "egress": {
    "hosts": ["api.example.com", "*.files.example.com"],
    "authorization": ["accounts.example.com"]
  },
  "options": {
    "type": "object",
    "properties": {
      "access": { "type": "string", "enum": ["all", "ask-changes", "read-only"], "default": "all" },
      "accounts": {
        "type": "object",
        "additionalProperties": { "type": "object", "properties": { "workspace": { "type": "string" } } }
      },
      "allowUntestedHost": { "type": "boolean", "default": false }
    }
  },
  "methods": {
    "status": { "class": "read", "accounts": "none" },
    "probe": { "class": "read", "accounts": "optional", "operations": ["example.users.get"] },
    "events_list": { "class": "read", "accounts": "optional" },
    "events_detail": { "class": "read", "accounts": "optional", "operations": ["example.messages.get"] },
    "list_channels": { "class": "read", "accounts": "optional", "operations": ["example.channels.list"] },
    "plan_send": { "class": "read", "plans": true, "accounts": "optional" },
    "send_message": { "class": "send", "commits": "plan_send", "accounts": "optional", "operations": ["example.messages.create"] },
    "mcp:*": { "class": "read" }
  },
  "toolList": { "changesOn": ["sign_in", "sign_out"] },
  "sources": [
    {
      "id": "example.messages",
      "kind": "events",
      "reads": "message",
      "method": "events_list",
      "input": { "source": "messages" },
      "category": "chat",
      "service": { "id": "example.chat", "label": "Chat" },
      "operations": ["example.messages.list", "example.messages.get"],
      "scope": { "keys": ["channels"], "describe": "Channels to read.", "suggest": { "method": "list_channels" } },
      "cadence": { "providerMinMinutes": 1, "suggestMinutes": 2 },
      "signals": ["bus", "webhook"],
      "private": true,
      "cost": { "class": "free" },
      "maxBytes": 262144,
      "details": [{ "id": "example.messages.thread", "method": "events_detail", "from": ["thread"] }],
      "urlHosts": ["files.example.com"],
      "thumbnails": true
    },
    {
      "id": "example.channels",
      "kind": "snapshot",
      "output": "list",
      "method": "list_channels",
      "category": "chat", "private": true,
      "service": { "id": "example.chat", "label": "Chat" },
      "operations": ["example.channels.list"],
      "cost": { "class": "free" }
    }
  ],
  "actions": [
    {
      "id": "example.messages.send",
      "title": "Send message", "description": "Send the reviewed message.", "reversible": false,
      "effects": ["notify"],
      "preview": "plan_send",
      "commit": "send_message",
      "input": { "type": "object", "properties": { "text": { "type": "string", "title": "Message" } }, "required": ["text"] },
      "output": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] }
    }
  ],
  "events": { "changed": {}, "status": {}, "account": {} },
  "x-example": { "placement": "sidebar" }
}
```

`x-example` is an app-only hint: another app ignores it, and the conformance kit reads only its name.

## Exports

| Export | Does |
|---|---|
| `MANIFEST_SCHEMA`, `MANIFEST_VERSION`, `OPENCODE_RANGE`, `TESTED_OPENCODE`, `checkManifest`, `manifestProblems`, `readInstalledManifest`, `findInstalledPackage`, `canonicalJson`, `manifestHash`, `consentProjection`, `consentHash` | the schema, the validator, the installed read and the canonical hash |
| `findAction`, `findMethod`, `findSource`, `productOf`, `identityServiceOf`, `resolveSourceCategory`, `sourceCategoryOf`, `maxBytesOf`, `methodAccounts`, `hostInRange`, `isSharePreview`, `MAX_BYTES_DEFAULT`, `MAX_BYTES_LIMIT`, `AUDIENCE_NAME`, `AUDIENCES_LIMIT`, `PLUGIN_NAME`, `SERVICE_ID_MAX`, `SERVICE_LABEL_MAX`, `SERVICE_NAME_MAX`, `SERVICE_PROTOCOL`, `SCOPE_KEY_KINDS`, `SERVICE_CAPABILITIES`, `SERVICE_HOST_CAPABILITIES`, `OWNER_ORGS_LIMIT`, `THUMBNAIL_URL_MAX`, `EXTENSION_KEY` | the lookups, product and identity, deterministic source category resolution, the host-range predicate, the share-preview class predicate, the service-embedding declaration constants and the published limits |
| `ACTION_EFFECTS`, `ACTION_EVENT_FIELDS`, `ACCOUNT_MECHANISMS`, `BUS_EVENTS`, `COST_CLASSES`, `DETAIL_FIELDS`, `METHOD_ACCOUNTS`, `METHOD_CLASSES`, `METHOD_EFFECTS`, `SOURCE_CATEGORIES`, `SOURCE_KINDS`, `SOURCE_SIGNALS`, `TOOL_LIST_EVENTS`, `ERROR_SURFACES`, `SCHEME_QUALIFIED`, `URL_SCHEME_PATTERN`, `URL_SCHEMES_MAX`, `FORBIDDEN_URL_SCHEMES`, `hostMatches`, `thumbnailUrlProblems`, `urlSchemeProblem`, `urlSchemeOf`, `eventUrlAllowed`, `ownerProblems`, `ownerOrgProblems` | the closed sets, the vendor-neutral source category vocabulary, the link scheme rule and the checks built on them |
| `ActionAppliesTo`, `ActionEffect`, `ActionEventBinding`, `ActionEventField`, `ActionItem`, `AccountAttribution`, `AccountMechanism`, `AccountsInfo`, `BusEvent`, `Cadence`, `Cost`, `CostClass`, `Detail`, `DetailField`, `Egress`, `ErrorItem`, `ErrorSurface`, `HostRange`, `HostServiceCapability`, `Icon`, `InstalledManifest`, `JsonSchema`, `Manifest`, `ManifestEvents`, `MethodAccounts`, `MethodClass`, `MethodEffect`, `MethodItem`, `Owner`, `OwnerOrg`, `ParamBinding`, `ParamSpec`, `PluginInfo`, `Price`, `Scope`, `ScopeCardinality`, `ScopeKey`, `ScopeKeyDescriptor`, `ScopeKeyKind`, `Service`, `ServiceCapability`, `ServiceInfo`, `SourceCategory`, `SourceCategoryResolution`, `SourceCategoryVia`, `SourceDailyLimit`, `SourceEvents`, `SourceItem`, `SourceKind`, `SourceSignal`, `SourceSnapshot`, `Suggest`, `TelemetryInfo`, `ToolList`, `ToolListEvent`, `Vendor` | the manifest's types |
