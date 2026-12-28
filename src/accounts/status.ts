/**
 * Status per account (contract §5 and §11).
 *
 * `status` lists every alias with a `state` of `ready`, `needs_sign_in` or `error`, the alias's OpenCode integration
 * or MCP server, every credential the plugin can read for it, the owner once a probe has answered, and what the account
 * cannot do yet. A failure reason and a shortfall's words are one line of at most 160 characters, redacted: no URL query
 * string, no bearer token, no token-shaped text, no control character. The library never echoes what a provider said.
 *
 * `statusAnswer` assembles the whole answer, so a plugin's `status` handler is a short call to it with the versions,
 * the account states and the problems it already knows: no state kept between `register` and the handler, no shape
 * copied.
 */
import type { UnguardedAgentsResult } from "../access/agents.ts"
import { serverOf } from "../access/rules.ts"
import { boundedSecretKinds, SECRET_SCAN_LIMIT, secretFindings } from "../internal/secrets.ts"
import { TESTED_OPENCODE, type JsonSchema, type Manifest, type Owner } from "../manifest/types.ts"
import { hostTestStatus } from "../register/host.ts"
import { accountLabel } from "./names.ts"
import type { AccountProfile } from "./profiles.ts"

/** What an account can be. */
export const ACCOUNT_STATES = ["ready", "needs_sign_in", "error"] as const
export type AccountState = (typeof ACCOUNT_STATES)[number]

/** Who can allow what an account lacks (contract §12). */
export const SHORTFALL_FIXES = ["sign_in", "settings", "provider_admin", "none"] as const
export type ShortfallFix = (typeof SHORTFALL_FIXES)[number]

/**
 * What an account lacks for one act, and what would allow it (contract §12). `what` is in the person's words, one line
 * of at most 160 characters; `signIn` carries the answers to the plugin's own sign-in that would allow it.
 */
export interface Shortfall {
  /** In the person's words: "Google Calendar: change your events". */
  readonly what: string
  /** Who can allow it. A host offers a sign-in only for `sign_in`. */
  readonly fix: ShortfallFix
  /** Answers to the plugin's own sign-in that would allow it, such as `{ access: "write" }`. */
  readonly signIn?: Readonly<Record<string, unknown>> | undefined
}

/** The most characters an identity value takes (contract §11). */
export const IDENTITY_MAX = 320

/**
 * One credential OpenCode holds for an alias (contract §5 and §11). A host renames it with
 * `credential.update`; `active` says whether OpenCode uses it for that alias.
 */
export interface AccountCredential {
  /** The credential id OpenCode's `credential.update` takes. */
  readonly credentialID: string
  /** True when OpenCode uses this credential for the alias. At most one credential per alias is active. */
  readonly active: boolean
  /** The address the provider reports for this credential, when it reports one. */
  readonly email?: string | undefined
  /** The workspace the provider reports for this credential, when it reports one. */
  readonly workspace?: string | undefined
  /** The person's name at the provider for this credential, when it reports one. */
  readonly user?: string | undefined
}

/**
 * The OpenCode and provider identity of an alias (contract §5 and §11). Every field is optional: a plugin reports
 * what it can read, and a host renames every credential it lists with OpenCode's `credential.update`.
 */
export interface AccountIdentity {
  /** The OpenCode integration id, for an `integration` plugin: `<name>` or `<name>-<alias>`. */
  readonly integrationID?: string | undefined
  /** The MCP server name, for an `mcp` plugin: `<name>` or `<name>-<alias>`. */
  readonly server?: string | undefined
  /** Every credential OpenCode holds for the alias that the plugin can read; at most one is active. */
  readonly credentials?: readonly AccountCredential[] | undefined
}

/** One alias's state, as `probe` or the sign-in reports it. */
export interface AccountSignal extends AccountIdentity {
  readonly state: AccountState
  readonly owner?: Owner | undefined
  /** Why it is not ready. Cut to one line of 160 characters, and redacted. */
  readonly reason?: string | undefined
  /** What the account cannot do yet, and what would allow each. */
  readonly shortfalls?: readonly Shortfall[] | undefined
  /** Declared manifest `source.id` values turned off for this account; omit when empty. */
  readonly disabledSources?: readonly string[] | undefined
}

/** One alias as status reports it. */
export interface AccountStatus extends AccountIdentity {
  readonly alias: string
  readonly state: AccountState
  readonly owner?: Owner | undefined
  readonly reason?: string | undefined
  /** What the account cannot do yet, and what would allow each. */
  readonly shortfalls?: readonly Shortfall[] | undefined
  /** Declared manifest `source.id` values turned off for this account; omit when empty. */
  readonly disabledSources?: readonly string[] | undefined
}

/** The most characters a reason takes (contract §11). */
export const REASON_MAX = 160

/** A value redacted: URL query values, authorization credentials, token-shaped words, known secrets, and control characters. */
export function redactReason(reason: unknown): string {
  if (typeof reason !== "string" || reason.length === 0) return "No reason was given."
  const bounded = reason.trimStart().slice(0, SECRET_SCAN_LIMIT)
  let text = bounded
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    // A query string may carry a signature. Keep the key, drop the value.
    .replace(/([?&][^=\s&]+)=[^&\s]*/g, "$1=…")
    // Authorization headers, in their two common forms.
    .replace(/\b(Bearer|Basic)\s+\S+/gi, "$1 …")
    // JWTs and other long token-shaped words.
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, "…")
    .replace(/\b(?:sk|pk|rk|ghp|gho|ghs|xox[abp])[-_][A-Za-z0-9_-]{12,}\b/g, "…")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "…")
  if (text.length === 0) return "No reason was given."
  if (boundedSecretKinds(text).length > 0) {
    const findings = secretFindings(text)
    let cut = text.length
    for (const entry of findings) {
      const site = entry.assignment !== undefined ? entry.assignment.valueIndex : entry.index
      if (site < cut) cut = site
    }
    const prefix = text.slice(0, cut).trimEnd()
    text = prefix.length === 0 ? "[redacted]" : `${prefix} [redacted]`
  }
  if (text.length > REASON_MAX) {
    let end = REASON_MAX - 1
    const code = text.charCodeAt(end - 1)
    if (end > 0 && code >= 0xd800 && code <= 0xdbff) end--
    text = `${text.slice(0, end)}…`
  }
  return text
}

/** One shortfall as status carries it: the person's words redacted and cut to one line. */
function statusShortfall(shortfall: Shortfall): Shortfall {
  return {
    what: redactReason(shortfall.what),
    fix: shortfall.fix,
    ...(shortfall.signIn === undefined ? {} : { signIn: { ...shortfall.signIn } }),
  }
}

/** Without a host, an owner is only the provider's observation: never a verified person and never extra claims. */
function statusOwner(owner: Owner): Owner {
  return {
    id: owner.id,
    label: owner.label,
    ...(owner.verified === false ? { verified: false as const } : {}),
    ...(owner.orgs === undefined
      ? {}
      : { orgs: owner.orgs.map((org) => ({ id: org.id, label: org.label })) }),
  }
}

/** Clean a list of disabled source IDs: trim non-empty bounded values, deduplicate, and omit when empty. */
function statusDisabledSources(disabled: readonly string[] | undefined): readonly string[] | undefined {
  if (disabled === undefined || disabled.length === 0) return undefined
  const seen = new Set<string>()
  for (const item of disabled) {
    if (typeof item !== "string") continue
    const trimmed = item.trim()
    if (trimmed.length === 0 || trimmed.length > IDENTITY_MAX) continue
    if (/[\u0000-\u001f\u007f]/.test(trimmed)) continue
    seen.add(trimmed)
  }
  return seen.size === 0 ? undefined : [...seen]
}

/** One alias's status: its state, its identity when known, its owner, and a redacted one-line reason when it is not ready. */
export function accountStatus(alias: string, signal: AccountSignal | undefined): AccountStatus {
  if (signal === undefined) return { alias, state: "needs_sign_in", reason: "Not signed in yet." }
  const disabledSources = statusDisabledSources(signal.disabledSources)
  return {
    alias,
    state: signal.state,
    ...(signal.integrationID === undefined ? {} : { integrationID: signal.integrationID }),
    ...(signal.server === undefined ? {} : { server: signal.server }),
    ...(signal.credentials === undefined || signal.credentials.length === 0
      ? {}
      : {
          credentials: signal.credentials.map((credential) => ({
            credentialID: credential.credentialID,
            active: credential.active,
            ...(credential.email === undefined ? {} : { email: credential.email }),
            ...(credential.workspace === undefined ? {} : { workspace: credential.workspace }),
            ...(credential.user === undefined ? {} : { user: credential.user }),
          })),
        }),
    ...(signal.owner === undefined ? {} : { owner: statusOwner(signal.owner) }),
    ...(signal.state === "ready" || signal.reason === undefined ? {} : { reason: redactReason(signal.reason) }),
    ...(signal.shortfalls === undefined || signal.shortfalls.length === 0 ? {} : { shortfalls: signal.shortfalls.map(statusShortfall) }),
    ...(disabledSources === undefined ? {} : { disabledSources }),
  }
}

/**
 * Status for every alias the plugin has, in the order the options name them. A signal for an alias the plugin does not
 * have is ignored: status never invents an account.
 */
export function accountStatuses(accounts: readonly AccountProfile[], signals: Readonly<Record<string, AccountSignal | undefined>> = {}): readonly AccountStatus[] {
  if (accounts.length === 0) return []
  return accounts.map((account) => accountStatus(account.alias, signals[account.alias]))
}

/** The status of a plugin with no accounts: an empty list, never a `default` the person cannot sign in to. */
export const NO_ACCOUNTS: readonly AccountStatus[] = []

/** What `status` knows when it answers: the manifest, the versions, every alias's state, and the agents the rules miss. */
export interface StatusInput {
  readonly manifest: Manifest
  /** The installed package's version. */
  readonly version: string
  /** The OpenCode release the plugin runs on: `ctx.app.version`. */
  readonly hostVersion: string
  /** One entry per alias, in the options' order. */
  readonly accounts: readonly AccountStatus[]
  /** Why the plugin is not ready before any account is asked: a failed registration, an unreadable agent list. */
  readonly problems?: readonly string[] | undefined
  /** The agents whose own rules are wider than a generated rule: `await call.unguardedAgents()`. */
  readonly unguardedAgents: UnguardedAgentsResult
}

/** The `status` answer (contract §11), as `STATUS_SCHEMA` describes it. */
export interface StatusAnswer {
  readonly name: string
  readonly version: string
  readonly host: { readonly version: string; readonly range: string; readonly tested: readonly string[]; readonly note?: string | undefined }
  readonly state: AccountState
  readonly accounts: readonly AccountStatus[]
  readonly unguardedAgents: readonly string[]
  /** One redacted line a person can act on, or null when the plugin is ready. */
  readonly nextStep: string | null
}

/** The next step a `needs_sign_in` state gives when nothing else is wrong and no specific sign-in can be named. */
const SIGN_IN_NEXT = "Sign in to the account that needs it, then read status again."

/** The sign-in step for the first `needs_sign_in` alias, from the manifest's `accounts` block, or `SIGN_IN_NEXT`. */
function signInNext(manifest: Manifest, accounts: readonly AccountStatus[]): string {
  const waiting = accounts.find((account) => account.state === "needs_sign_in")
  const via = manifest.accounts?.via
  if (waiting === undefined || (via !== "mcp" && via !== "integration")) return SIGN_IN_NEXT
  const aliases = accounts.map((account) => account.alias)
  const derived = serverOf(manifest.plugin.name, waiting.alias, aliases)
  if (!derived.ok || derived.value === "") return SIGN_IN_NEXT
  let text: string
  if (via === "mcp") {
    text = `Open /mcps, choose ${derived.value} and sign in, or run: opencode mcp auth ${derived.value}`
  } else {
    const title = manifest.plugin.title.trim()
    if (title === "") return SIGN_IN_NEXT
    const entry = accountLabel(title, waiting.alias)
    text = `Open /connect, choose ${entry} and sign in, or run: opencode auth login ${derived.value}`
  }
  return text.length <= REASON_MAX && !/[\u0000-\u001f\u007f]/.test(text) ? text : SIGN_IN_NEXT
}

/**
 * The whole `status` answer from what the handler knows: the manifest, the installed and host versions, every alias's
 * state, the problems setup recorded, and what `call.unguardedAgents()` answered. `state` is `error` when there is a
 * problem or an account is in `error`, else `needs_sign_in` when an account is, else `ready`; a failed agent list is
 * one more problem, and its list is empty rather than a zero it did not read. `nextStep` is the first redacted problem,
 * the first error account's redacted reason (or a fallback naming its alias), the sign-in step for the first waiting
 * alias, or null. A handler needs no state of its own: it passes the values it has and answers this.
 */
export function statusAnswer(input: StatusInput): StatusAnswer {
  const problems = [...(input.problems ?? [])]
  const unguarded = input.unguardedAgents
  if (!unguarded.ok) problems.push(unguarded.error)
  const needsSignIn = input.accounts.some((account) => account.state === "needs_sign_in")
  const errorAccount = input.accounts.find((account) => account.state === "error")
  const hasError = problems.length > 0 || errorAccount !== undefined
  const hostStatus = hostTestStatus({ app: { version: input.hostVersion } }, input.manifest)
  const errorNext =
    problems.length > 0
      ? redactReason(problems[0])
      : errorAccount === undefined
        ? null
        : errorAccount.reason !== undefined
          ? redactReason(errorAccount.reason)
          : redactReason(`Account "${errorAccount.alias}" reported an error.`)
  return {
    name: input.manifest.plugin.name,
    version: input.version,
    host: {
      version: input.hostVersion,
      range: input.manifest.plugin.host.opencode,
      tested: [...input.manifest.plugin.host.tested],
      ...(hostStatus.note === undefined ? {} : { note: hostStatus.note }),
    },
    state: hasError ? "error" : needsSignIn ? "needs_sign_in" : "ready",
    accounts: [...input.accounts],
    unguardedAgents: unguarded.ok ? [...unguarded.agents] : [],
    nextStep: hasError ? errorNext : needsSignIn ? signInNext(input.manifest, input.accounts) : null,
  }
}

/**
 * The JSON Schema of `status` (contract §11): the plugin's identity, the host range it runs on, its state, every alias's
 * state, identity and owner, the agents that lack the generated access rules, and a redacted next step. A plugin reuses
 * this constant for its `status` handler's output instead of copying the shape; `status` is required on every plugin.
 */
export const STATUS_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    name: { type: "string", minLength: 1 },
    version: { type: "string", minLength: 1 },
    host: {
      type: "object",
      properties: {
        version: { type: "string", minLength: 1 },
        range: { type: "string", minLength: 1 },
        tested: { type: "array", maxItems: 1, items: { type: "string", enum: [TESTED_OPENCODE] } },
        note: { type: "string", minLength: 1, maxLength: 300 },
      },
      required: ["version", "range", "tested"],
      additionalProperties: false,
    },
    state: { type: "string", enum: [...ACCOUNT_STATES] },
    accounts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          alias: { type: "string", minLength: 1 },
          state: { type: "string", enum: [...ACCOUNT_STATES] },
          integrationID: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
          server: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
          credentials: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              properties: {
                credentialID: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
                active: { type: "boolean" },
                email: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
                workspace: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
                user: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
              },
              required: ["credentialID", "active"],
              additionalProperties: false,
            },
          },
          owner: { type: "object", additionalProperties: true },
          reason: { type: "string", maxLength: REASON_MAX },
          shortfalls: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              properties: {
                what: { type: "string", minLength: 1, maxLength: REASON_MAX },
                fix: { type: "string", enum: [...SHORTFALL_FIXES] },
                signIn: { type: "object", additionalProperties: true },
              },
              required: ["what", "fix"],
              additionalProperties: false,
            },
          },
          disabledSources: {
            type: "array",
            minItems: 1,
            uniqueItems: true,
            items: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
          },
        },
        required: ["alias", "state"],
        additionalProperties: false,
      },
    },
    unguardedAgents: { type: "array", items: { type: "string" } },
    nextStep: {},
  },
  required: ["name", "version", "host", "state", "accounts", "unguardedAgents", "nextStep"],
  additionalProperties: false,
}
