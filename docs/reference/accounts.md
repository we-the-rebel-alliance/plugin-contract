# Accounts

Every plugin that signs in supports several named accounts at once, such as `work` and `personal` (contract §5).
OpenCode owns sign-in and credentials; this module declares the accounts, names them, registers them, resolves the
account of a call and reports status per alias. Nothing here needs a real host: a context with two `transform`
functions is enough.

```ts
import {
  accountsOf,
  registerAccounts,
  resolveAccount,
  accountStatuses,
} from "@we-the-rebel-alliance/plugin-contract/accounts"
```

## Aliases

- Pattern: `^[a-z][a-z0-9]{0,31}$`: one lowercase letter, then up to 31 lowercase letters or digits. No underscore.
- The account with no alias is `default`.
- A hyphen separates the plugin's name from an alias, so an alias itself has none.
- An alias is the last segment of an integration or MCP server name and the first half of a permission resource
  (`work:conversations.history`).

`isAlias(value)`, `aliasProblem(value, where?)`, `generateAccountAlias(existing?)`, and the constants `ALIAS_PATTERN`
and `DEFAULT_ALIAS` are exported. `generateAccountAlias` draws six random bytes to return `"a"` followed by twelve
lowercase hex characters, never `default`, retrying if the candidate is already in `existing`.

## Profiles

`options.accounts` is a map of alias to profile. The profile's schema is the plugin's own: the JSON Schema under
`options.properties.accounts.additionalProperties`, named by `accounts.profile` in the manifest.

```json
{
  "accounts": {
    "via": "integration",
    "profile": { "$ref": "#/options/properties/accounts/additionalProperties" },
    "owner": "mailto"
  },
  "options": {
    "type": "object",
    "properties": {
      "access": { "type": "string", "enum": ["all", "ask-changes", "read-only"], "default": "all" },
      "accounts": {
        "type": "object",
        "additionalProperties": {
          "type": "object",
          "properties": { "region": { "type": "string" } },
          "additionalProperties": false
        }
      }
    }
  }
}
```

```json
{ "accounts": { "work": { "region": "eu" }, "personal": { "region": "us" } } }
```

`accountsOf(manifest, options)` returns:

```ts
{
  plugin: "example",
  mechanism: "integration",
  accounts: [
    { alias: "work", profile: { region: "eu" } },
    { alias: "personal", profile: { region: "us" } }
  ]
}
```

Rules:

- With no `accounts` option there is exactly one `default` account.
- An empty map is also one `default` account.
- A profile is checked against the plugin's schema; a bad profile names its path:
  `options.accounts.work.region: …`.
- An alias that breaks the rule is refused: `options.accounts.Work: …`.
- A plugin that declares no `accounts` in its manifest signs in to nothing: its account set is empty.

## A plugin that signs in to nothing

A plugin with no `accounts` block has no aliases: `accountsOf` answers an empty list and its `status.accounts` is
empty. A method declared `accounts: "optional"` in such a plugin still runs as the implicit `default` account, because
the register resolves no named account to `default`. The consumer side agrees: `read`, `readDetail` and `act` leave
`account` out of the method's input when the installed manifest declares no accounts, so a plugin whose register
refuses the key still reads and acts. The grant, the session fence, the answer check and the audit record name
`default` all the same (contract §5).

## Mechanisms

`accounts.via` chooses where the credentials live.

### `integration`

The plugin holds the credentials. Add **one OpenCode integration per alias**:

| Alias | Integration id |
|---|---|
| `default` | `<plugin>` |
| `work` | `<plugin>-work` |

Each is signed in with `/connect` or `opencode auth login <name>-<alias>`. The plugin registers its auth methods on
each integration; `registerAccounts` passes the alias and the integration id to the plugin's `auth` factory, which
returns the methods (`oauth`, `key`, `command`, `external` or `env`) it wants.

### `mcp`

The vendor's MCP server holds the credentials. Add **one vendor MCP server per alias**, with the same names,
`<plugin>` and `<plugin>-<alias>`. Each has its own OAuth; OpenCode keys MCP OAuth per server. The plugin's `server`
factory returns the server config for each alias.

### `local`

The identity of the machine or OS user: `os-user:<user>@<host>`. There is exactly one account, `default`. `localIdentity({
user?, host? })` builds it; without arguments it reads the OS user and host name. Registration does nothing.

## Names

One rule for every mechanism:

```ts
accountName("slack", "default")  // "slack"
accountName("slack", "work")     // "slack-work"
accountLabel("Slack", "work")    // "Slack (work)"
```

The same name is the integration id or MCP server name, so a person signs in and a tool is permitted under one name.

## Registration

```ts
import type { Plugin } from "@opencode/plugin"
import { accountsOf, registerAccounts } from "@we-the-rebel-alliance/plugin-contract/accounts"

export async function register(ctx: Plugin.Context, manifest: Manifest, options: unknown) {
  const result = await registerAccounts(ctx, {
    manifest,
    options: options as Record<string, unknown>,
    // Integration: the methods this plugin offers on each integration.
    auth: (account, integrationID) => [{ integrationID, method: { type: "key", label: `API key for ${account.alias}` } }],
    // MCP: the server config for each alias.
    server: (account, name) => ({ type: "remote", url: `https://api.example.com/mcp/${name}`, oauth: {} }),
  })
  for (const problem of result.problems) ctx.storage /* or the plugin's own log */ // record it for status
}
```

- `registerAccounts(ctx, request)` takes any context with `integration.transform` and `mcp.transform` (and optional
  `reload` hooks on each; the editors from `@opencode/plugin` 2.6.7 are wider, and the module's structural types are
  assignable to them).
- It registers one integration or MCP server per alias, and the plugin's auth methods for integrations, with the
  integration id filled in.
- Optional `dynamic` profiles are merged after `options.accounts`, with static `options.accounts` winning on duplicate
  aliases. Optional `removed` aliases not in the active merged set are passed to `editor.remove?.(name)` inside the
  transform, never removing active aliases.
- It returns `{ mechanism, accounts: [{ alias, name }], problems }`. A transform that throws is recorded in `problems`
  and never takes the plugin down; a plugin's status shows it.
- `accountsOf` decides the aliases first, so a bad `accounts` option is reported before anything is registered.

## Dynamic accounts

Plugins that support adding or removing accounts at runtime persist them under `DYNAMIC_ACCOUNTS_STORAGE_KEY`
(`"accounts.dynamic.v1"`) in `ctx.storage` via `createDynamicAccountsManager(ctx, request)`:

- `loadDynamicAccounts(storage, manifest, options?)` validates each stored record strictly against `ALIAS_PATTERN`
  (rejecting `default`, prototype keys such as `__proto__`, `constructor` and `prototype`, invalid profiles and
  malformed records) without throwing on corrupt entries, returning `{ records, problems }`.
- `add({ alias?, profile?, label?, ownerId? })` generates an opaque alias when omitted, refuses `local` plugins,
  refuses `default` and duplicates, validates `profile` against the manifest schema, persists to storage, re-registers
  and calls `reload?.()`, and returns strict JSON with no `undefined` properties.
- `remove({ alias })` refuses static `options.accounts` aliases and unknown aliases, deletes the record from storage,
  tracks it in `removed`, and calls `reload?.()` so `editor.remove?.(name)` drops it while sibling accounts stay live.
  Credentials are deleted separately via `DELETE /api/credential/<id>`.
- `list()` returns the merged static and dynamic accounts (`source: "static" | "dynamic"`) with no `undefined` keys.
- `profiles()` returns the live merged `AccountProfile[]` synchronously. Pass `{ getAccounts: () => manager.profiles() }`
  to `register` so `resolveAccount` and credential lookup reflect additions and removals without restarting the plugin.
- `sync()` re-reads storage and runs registration and `reload?.()` with removal tracking. When storage is unreadable or contains invalid records on initial sync, static accounts (and valid sibling dynamic records when storage is readable) are still registered and problems are reported without deleting or overwriting storage; after an initial sync completes (`syncedOnce`), a transient read failure or corrupt entry preserves the live set (and even an initial unreadable sync stays on static-only while storage still has invalid entries) until storage is clean again.
- `ACCOUNTS_ADD_SCHEMA` and `ACCOUNTS_REMOVE_SCHEMA` describe the input shapes with `additionalProperties: false`. `ACCOUNTS_ADD_SCHEMA.properties.profile` enforces a closed allow-list (`DYNAMIC_ACCOUNT_PROFILE_FIELDS`, plus `oauth.clientId` from `DYNAMIC_OAUTH_FIELDS`) and refuses network addresses, hosts, sites, domains, callback URIs, URL-form client IDs, paths, buckets, external CLI profiles, commands, and environment variable references. Plugins whose static `options.accounts` carries operator-only settings can declare a separate closed `capabilities.accounts.dynamicProfile` schema for `accounts_add`.

## Account resolution

Every method declared `accounts: "optional"` takes an `account`.

```ts
resolveAccount(accounts, { account })  // { ok: true, alias: "work" }
```

- With one account, omitting `account` is fine.
- With more than one and none named: `ACCOUNT_REQUIRED`, and the next step lists the aliases:
  `Pass account, one of: work, personal.`
- An alias the plugin does not have: `ACCOUNT_UNKNOWN`, with the same list.
- A plugin with no accounts resolves `default` when none is named, and refuses a named alias.

`aliasesSentence(accounts)` builds the next step. Both codes are part of the contract's error table; a plugin maps
them to the family's `CODE: What happened. Next step: What to do.` form.

## Status

`status` lists each alias, in the order the options name them:

```ts
accountStatuses(accounts, {
  work: {
    state: "ready",
    owner: { id: "mailto:ana@example.com", label: "Ana" },
    integrationID: "example-work",
    credentials: [
      { credentialID: "cred_01", active: true, email: "ana@example.com", workspace: "Harbour", user: "Ana Silva" },
      { credentialID: "cred_02", active: false, email: "ana.personal@example.com", user: "Ana Silva (personal)" },
    ],
    shortfalls: [{ what: "Harbour: change a note", fix: "sign_in", signIn: { access: "write" } }],
  },
  personal: { state: "error", reason: "the provider refused the refresh token" },
})
// [
//   { alias: "work", state: "ready", integrationID: "example-work", credentials: [{ credentialID: "cred_01", active: true, … }, { credentialID: "cred_02", active: false, … }], owner: { … }, shortfalls: [{ what: "Harbour: change a note", fix: "sign_in", signIn: { access: "write" } }] },
//   { alias: "personal", state: "error", reason: "the provider refused the refresh token" }
// ]
```

- `state`: `ready`, `needs_sign_in` or `error`.
- `owner` is present once a probe has answered (`owner.orgs` included).
- `integrationID` names an `integration` alias's integration and `server` an `mcp` alias's server: `<plugin>` or
  `<plugin>-<alias>`.
- `credentials` lists every credential OpenCode holds for the alias that the plugin can read. Each entry has a
  `credentialID`, which is the id OpenCode's `credential.update` takes, and `active`. `email`, `workspace` and `user`
  are the provider's own names for that credential, each optional. Every string is one line of at most 320 characters.
- At most one credential per alias is `active: true`: that is the one OpenCode uses. An `active: false` entry is still
  held, and a host renames it too. If no entry is active, OpenCode uses none. If `credentials` is absent, the plugin
  cannot name any.
- `shortfalls` lists what the account cannot do yet, each as `{ what, fix, signIn? }`. `what` is one line of at most
  160 characters, in the person's words and **redacted** like a reason. `fix` is `sign_in`, `settings`,
  `provider_admin` or `none` (contract §12), and `signIn` carries the answers to the plugin's own sign-in that would
  allow it. An empty list is left out.
- A reason is one line of at most 160 characters and is **redacted** by `redactReason`: URL query values,
  `Bearer`/`Basic` credentials, JWTs and token-shaped words are replaced, and control characters become spaces.
- A signal for an alias the plugin does not have is ignored: status never invents an account.
- `NO_ACCOUNTS` is the empty list for a plugin that signs in to nothing.

### How a host reads the identity

A host calls the plugin's `status` once and reads every credential from `status.accounts[].credentials`. It can then
rename each OpenCode credential with `credential.update`, so the engine, `opencode auth list` and the app all say who
the account is:

```ts
const status = await host.status({ package: packageName })
for (const account of status.accounts) {
  for (const credential of account.credentials ?? []) {
    const label = credential.email ?? credential.user ?? credential.workspace
    if (label !== undefined) {
      await host.credentialUpdate({ credentialID: credential.credentialID, label })
    }
  }
}
```

A plugin reports only the credentials it can read from OpenCode and its provider. Without `credentials` the host
leaves the labels alone; without an email, workspace or user it shows the alias and marks the active credential.

## The whole status answer

`statusAnswer` assembles the answer `STATUS_SCHEMA` describes, so the handler keeps no state of its own:

```ts
import { accountStatuses, statusAnswer } from "@we-the-rebel-alliance/plugin-contract/accounts"

// In the handler factory, which setup builds with the values it already has.
async run(_input, call) {
  return statusAnswer({
    manifest,
    version,                          // the installed package's version
    hostVersion,                      // ctx.app.version, read once in setup
    accounts: accountStatuses(profiles, signals),
    problems,                         // what registering the accounts could not do
    unguardedAgents: await call.unguardedAgents(),
  })
}
```

- `name` and `host` (`{ version, range, tested, note? }`) come from the manifest; `note` says when the running release is untested. Without a host, status carries no verified issuer, person, project or grant; an account owner is an unverified observation.
- `state` is `error` when `problems` is not empty, else `needs_sign_in` when an account is, else `ready`.
- `nextStep` is the first problem, redacted; else the sign-in step for the first `needs_sign_in` alias (`Open /mcps, choose <server> and sign in, or run: opencode mcp auth <server>` for `mcp`, `Open /connect, choose <title> and sign in, or run: opencode auth login <id>` for `integration`, with ` (<alias>)` appended to `<title>` for a non-`default` alias), or the general sign-in sentence for `local`, a manifest without `accounts`, an invalid alias, or a line over 160 characters; else `null`. A plugin that sets its own `nextStep` overrides the returned value.
- `unguardedAgents` comes from the call, which `register` fills from its own registration: no handler reads state
  written after `register` returned.

An agent list that cannot be read is unknown, never zero: `call.unguardedAgents()` answers `{ ok: false, error }` instead
of throwing, and `statusAnswer` appends the error to `problems`, writes `unguardedAgents: []` and says `error`. A status
handler writes no try/catch.

## Events

`accounts` captures each account's sign-in, sign-out and needs-sign-in in the contract's event envelope (contract §19),
into the plugin's local event log. Create one recorder in setup, and give it every status list the plugin reads. The bus
`account` nudge stays separate: emit it with the same alias and state at the same point.

```ts
import { accountStatuses, createAccountTelemetry } from "@we-the-rebel-alliance/plugin-contract/accounts"

const events = createAccountTelemetry(manifest, { path: "/var/lib/example-plugin/events.jsonl", version, deployment: "work" })

events.record(accountStatuses(profiles, signals))
```

- `account.signed_in@1` when an account becomes `ready`.
- `account.signed_out@1` when an account that was `ready` reports `needs_sign_in`.
- `account.needs_sign_in@1` when an account that was not `ready` reports `needs_sign_in`.
- An `error` state has no account event in the catalogue and does not replace the last remembered state: the failure is
  the call's `plugin.refused@1` event, or the status answer. A short error between two `ready` readings writes no
  second `account.signed_in@1`, and `ready`, `error`, `needs_sign_in` writes `account.signed_out@1`.
- A state that has not changed since the last `record` writes nothing, so reading status often adds no noise. Each alias
  is tracked on its own.
- `data.account` is the alias (keyed by the collector as `ref`), `data.state` the new state, and `data.reason` the status
  answer's reason, cut to one line and redacted. A reason that still holds a secret becomes `redacted`; no token, code
  or profile text reaches the log.
- `subjects.acct` carries the plain owner id when the status names an owner (the collector keys it). The owner's label,
  the profile and every credential stay out of the event.
- The log defaults to `$XDG_DATA_HOME/opencode/plugin-data/<name>/events.jsonl` (or
  `~/.local/share/opencode/plugin-data/<name>/events.jsonl`), the same path `register` uses. Pass the same `path` as
  `register`'s `telemetry` wiring to keep one log. A log that cannot be written leaves `record` silent and the status
  answer unchanged.

## Sign-in page

A plugin that serves its own OAuth callback page uses `signInPage` for it: one self-contained HTML document with the
plugin's own title and body, and an optional deployment brand mark. The page makes no external request and carries no
script. The title and body are escaped as text.

```ts
import { signInPage } from "@we-the-rebel-alliance/plugin-contract/accounts"

const html = signInPage({
  title: "Waiting for Google sign-in",
  body: "Finish the sign-in in the tab that opened, then come back here.",
})
```

By default `signInPage` renders a neutral, unbranded page with no product name or mark, so the contract and plugin
bundles stay brand-neutral. A deployment passes its own brand through `brand`, with its name and two inline SVG marks
(one for a light ground and one for a dark ground, chosen by `prefers-color-scheme`), each carrying the brand's name as
its `alt` and `aria-label`:

```ts
signInPage({ title, body, brand: { name, markLight, markDark } })
```

A brand's marks are markup from the deployment's own profile, so they are drawn as given; they are not provider text.
The page names no product beyond the brand it is given.

## Two accounts, end to end

The two aliases keep independent names, profiles, statuses, resolutions and cursors.

```ts
const plan = accountsOf(manifest, { accounts: { work: { region: "eu" }, personal: { region: "us" } } })
// plan.value.accounts → work, personal

await registerAccounts(ctx, {
  manifest,
  options: { accounts: { work: { region: "eu" }, personal: { region: "us" } } },
  auth: (account, integrationID) => [{ integrationID, method: { type: "key", label: account.alias } }],
})
// integrations: "example-work", "example-personal"

resolveAccount(plan.value.accounts, {})                  // ACCOUNT_REQUIRED → "Pass account, one of: work, personal."
resolveAccount(plan.value.accounts, { account: "work" }) // { ok: true, alias: "work" }
resolveAccount(plan.value.accounts, { account: "team" }) // ACCOUNT_UNKNOWN

accountStatuses(plan.value.accounts, {
  work: { state: "ready" },
  personal: { state: "needs_sign_in" },
})
// [{ alias: "work", state: "ready" }, { alias: "personal", state: "needs_sign_in" }]
```

Cursors are bound to plugin, source, account and scope (contract §5). A cursor from `work` is refused as foreign by
`personal`:

```ts
import { encodeBoundCursor, decodeBoundCursor } from "@we-the-rebel-alliance/plugin-contract/cursor"

const work = encodeBoundCursor({ plugin: "example", source: "messages", account: "work" }, { since: 1 })
decodeBoundCursor({ plugin: "example", source: "messages", account: "personal" }, work)
// { ok: false, reason: "foreign" }
```

## Common OAuth client options

Plugins that authenticate through an external app redirect (`<app>/connected`) and, for public Client ID Metadata
Document (CIMD) clients, a metadata URL (`<app>/oauth/client.json`) read those values from `options.oauth`:

```ts
import { oauthClientOptions, openCodeOAuthConfig } from "@we-the-rebel-alliance/plugin-contract/accounts"

const checked = oauthClientOptions(ctx.options)
if (checked.ok && checked.value) {
  const oauth = openCodeOAuthConfig(checked.value) // { client_id?, redirect_uri }
}
```

- `redirectUri` must use `https://` with no explicit port, userinfo, query string, or fragment.
- `clientId` (optional; omit for dynamic client registration) must use `https://` with no userinfo, query string, or
  fragment; explicit ports are allowed only on loopback hosts (`localhost`, `127.0.0.1`, `[::1]`).
- Client secrets (`clientSecret`, `client_secret`) and fixed callback ports (`callbackPort`, `callback_port`, `port`)
  are refused so public CIMD clients always omit `client_secret` completely (never an empty string).

## Quiet until connected

Plugins with no `ready` account should register no optional skills or prompt lines so cold start, memory, and
per-question prompt overhead stay near zero when many plugins are installed:

```ts
import { createQuietSurface, hasConnectedAccount } from "@we-the-rebel-alliance/plugin-contract/accounts"

const surface = await createQuietSurface({
  connected: hasConnectedAccount(accounts),
  register: async () => {
    const skill = await registerSkill()
    return () => skill.dispose()
  },
})
```

`setConnected(boolean)` transitions are serialised so concurrent updates never double-register or leak a disposer.

## Exports

| Export | Does |
|---|---|
| `ALIAS_PATTERN`, `DEFAULT_ALIAS`, `isAlias`, `aliasProblem`, `generateAccountAlias` | the alias rule, the `default` name and opaque alias generation |
| `accountName`, `accountLabel` | the integration or MCP server name and the label a person reads |
| `accountsOf`, `hasAccount`, `localIdentity`, `AccountProfile`, `AccountsPlan` | read the profiles, build the plan, and name the machine's identity |
| `disableMcpConfig`, `registerAccounts`, `AccountsContext`, `AccountsRegistration`, `IntegrationEditor`, `IntegrationMethodRegistration`, `MCPEditor`, `MCPServerConfig`, `RegisterAccountsRequest`, `RegisteredAccount` | mark disconnected MCP servers dormant (`disabled: true`) and register one integration or MCP server per alias, with optional dynamic merging, removals and reload hooks |
| `DYNAMIC_ACCOUNTS_STORAGE_KEY`, `loadDynamicAccounts`, `createDynamicAccountsManager`, `ACCOUNTS_ADD_SCHEMA`, `ACCOUNTS_REMOVE_SCHEMA` | persist, validate, add, remove, list and sync dynamic accounts at runtime |
| `DYNAMIC_ACCOUNT_PROFILE_FIELDS`, `DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA`, `DYNAMIC_OAUTH_FIELDS`, `dynamicAccountProfileProblems`, `dynamicAccountProfileSchemaProblems`, `inheritDynamicAccountRights`, `DynamicAccountPolicyContext` | closed allow-list policy, rights inheritance and ceiling checks, and manifest schema validation for runtime-added account profiles (`DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA` is the broad envelope for `ACCOUNTS_ADD_SCHEMA` and cannot be copied verbatim into `capabilities.accounts.dynamicProfile`, because it uses `oneOf` for `features` and omits concrete enums and patterns) |
| `AccountStorage`, `DynamicAccountRecord`, `LoadedDynamicAccounts`, `LoadDynamicAccountsOptions`, `DynamicAccountsContext`, `DynamicAccountsRequest`, `DynamicAccountAddInput`, `DynamicAccountRemoveInput`, `DynamicAccountEntry`, `DynamicAccountAddOutput`, `DynamicAccountRemoveOutput`, `DynamicAccountErrorCode`, `DynamicAccountResult`, `DynamicAccountsManager` | types for runtime-managed dynamic accounts |
| `resolveAccount`, `aliasesSentence`, `AccountCode`, `ResolvedAccount` | resolve the `account` of a call, and write its next step |
| `ACCOUNT_STATES`, `accountStatus`, `accountStatuses`, `IDENTITY_MAX`, `NO_ACCOUNTS`, `REASON_MAX`, `redactReason`, `STATUS_SCHEMA`, `AccountCredential`, `AccountIdentity`, `AccountSignal`, `AccountState`, `AccountStatus` | status per alias, with every credential it names, a redacted reason and its owner, and the JSON Schema of the `status` answer |
| `SHORTFALL_FIXES`, `Shortfall`, `ShortfallFix` | what an account cannot do yet, what would allow it, and the four `fix` values (`sign_in`, `settings`, `provider_admin`, `none`) |
| `statusAnswer`, `StatusInput`, `StatusAnswer` | the whole `status` answer from the manifest, the versions, the account states, the problems and the unguarded agents |
| `signInPage`, `SignInPageInput`, `SignInBrand` | one self-contained callback page (neutral by default, or in the deployment's brand), its input, and its brand shape |
| `createAccountTelemetry`, `AccountTelemetry`, `AccountTelemetryTrace`, `AccountTelemetryWiring`, `AccountEventType` | capture sign-in, sign-out and needs-sign-in in the event envelope, with one event per changed alias |
| `resolveCredential`, `AccountCredentialValue`, `CredentialSource` | resolve an alias's hosted workspace credential (`env` or `pasted`) cleanly without storing secrets in manifests |
| `OAUTH_CLIENT_OPTIONS_SCHEMA`, `oauthClientOptions`, `openCodeOAuthConfig`, `OAuthClientOptions`, `OAuthClientConfig` | validate `options.oauth` (`redirectUri` without a port, optional CIMD `clientId`) and emit OpenCode's MCP `oauth` config with no secret or callback port |
| `registerOAuthClientFromMetadata`, `OAuthClientMetadataStorage`, `OAuthClientRegistrationRequest`, `StoredOAuthClientRegistration` | fetch `client_name`, `logo_uri`, and `client_uri` from `options.oauth.clientId`, register once at an RFC 7591 endpoint without storing any secret, and return `{ client_id, redirect_uri }` |
| `hasConnectedAccount`, `createQuietSurface`, `QuietSurfaceOptions`, `QuietSurface` | gate optional skill and prompt registrations so disconnected plugins stay quiet until an account is `ready` |
| `resolveActiveConnectionId`, `ActiveConnectionHost`, `ResolveActiveConnectionOptions` | look up the active host sign-in/connection ID for `(pluginName, account)` via `mcp.list()` (array or `{ data }`) and `integration.connection.active()` (string or `{ id }`) with fallbacks and timeout |
