/**
 * Runtime-managed dynamic accounts (contract §5).
 *
 * A plugin stores dynamically added accounts under `DYNAMIC_ACCOUNTS_STORAGE_KEY` in `ctx.storage`, merges them after
 * static `options.accounts`, re-registers through `registerAccounts`, and asks the host to reload integrations or MCP
 * servers. Removing a dynamic account drops it from storage and passes it in `removed` so `editor.remove?.(name)`
 * unregisters it without disturbing sibling accounts. Credentials themselves stay owned by OpenCode: a caller deletes
 * credentials separately via `DELETE /api/credential/<id>`.
 */
import { checkManifest, type AccountMechanism, type JsonSchema, type Manifest } from "../manifest.ts"
import { ALIAS_PATTERN, DEFAULT_ALIAS, aliasProblem, generateAccountAlias, isAlias } from "./alias.ts"
import { accountName } from "./names.ts"
import {
  DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA,
  dynamicAccountProfileProblems,
  inheritDynamicAccountRights,
  type DynamicAccountPolicyContext,
} from "./dynamic-policy.ts"
import { accountsOf, validateAccountProfile, type AccountProfile } from "./profiles.ts"
import { registerAccounts, type AccountsContext, type AccountsRegistration, type RegisterAccountsRequest } from "./register.ts"

/** Storage key holding the persisted dynamic account records. */
export const DYNAMIC_ACCOUNTS_STORAGE_KEY = "accounts.dynamic.v1"

/** Minimal storage interface matching OpenCode's `ctx.storage`. */
export interface AccountStorage {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}

/** One persisted dynamic account record. */
export interface DynamicAccountRecord {
  readonly alias: string
  readonly profile?: Readonly<Record<string, unknown>> | undefined
  readonly label?: string | undefined
  readonly ownerId?: string | undefined
  readonly addedAt: string
}

/** Valid dynamic records loaded from storage alongside any problems skipped without throwing. */
export interface LoadedDynamicAccounts {
  readonly records: readonly DynamicAccountRecord[]
  readonly problems: readonly string[]
  /** True when storage could not be read or held a non-array value; callers must not overwrite stored records. */
  readonly unreadable?: boolean | undefined
}

/** Options accepted by `loadDynamicAccounts`. */
export interface LoadDynamicAccountsOptions {
  readonly key?: string | undefined
  readonly staticAliases?: ReadonlySet<string> | readonly string[] | undefined
  /** First configured account, used to cap rights on dynamically added accounts. */
  readonly baseAccount?: AccountProfile | undefined
  /** Plugin options, used to resolve fallback rights defaults when `baseAccount` omits them. */
  readonly options?: Readonly<Record<string, unknown>> | undefined
}

/** Context required by `createDynamicAccountsManager`. */
export interface DynamicAccountsContext extends AccountsContext {
  readonly storage: AccountStorage
}

/** Request configuration for `createDynamicAccountsManager`. */
export interface DynamicAccountsRequest extends Omit<RegisterAccountsRequest, "dynamic" | "removed"> {
  readonly key?: string | undefined
  readonly now?: (() => Date | string) | undefined
}

/** Input accepted by `manager.add`. */
export interface DynamicAccountAddInput {
  readonly alias?: string | undefined
  readonly profile?: Readonly<Record<string, unknown>> | undefined
  readonly label?: string | undefined
  readonly ownerId?: string | undefined
}

/** Input accepted by `manager.remove`. */
export interface DynamicAccountRemoveInput {
  readonly alias: string
}

/** One account entry returned by `manager.list`. */
export interface DynamicAccountEntry {
  readonly source: "static" | "dynamic"
  readonly alias: string
  readonly name: string
  readonly label?: string | undefined
  readonly ownerId?: string | undefined
}

/** Strict RPC output returned by `manager.add` (no `undefined` properties). */
export interface DynamicAccountAddOutput {
  readonly alias: string
  readonly name: string
  readonly addedAt: string
  readonly label?: string | undefined
  readonly ownerId?: string | undefined
  readonly problems: readonly string[]
}

/** Strict RPC output returned by `manager.remove` (no `undefined` properties). */
export interface DynamicAccountRemoveOutput {
  readonly alias: string
  readonly name: string
  readonly removed: true
  readonly problems: readonly string[]
}

/** Error codes returned by dynamic account operations. */
export type DynamicAccountErrorCode = "ACCOUNT_INVALID" | "ACCOUNT_DUPLICATE" | "ACCOUNT_UNKNOWN" | "ACCOUNT_STATIC" | "UNSUPPORTED"

/** Result wrapper returned by `add` and `remove`. */
export type DynamicAccountResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: DynamicAccountErrorCode; readonly what: string; readonly next: string }

/** Runtime manager for adding, removing, listing and syncing dynamic accounts. */
export interface DynamicAccountsManager {
  add(input?: DynamicAccountAddInput): Promise<DynamicAccountResult<DynamicAccountAddOutput>>
  remove(input: DynamicAccountRemoveInput): Promise<DynamicAccountResult<DynamicAccountRemoveOutput>>
  list(): Promise<readonly DynamicAccountEntry[]>
  /** Synchronous snapshot of the active merged static and dynamic profiles, suitable for `register(..., { getAccounts })`. */
  profiles(): readonly AccountProfile[]
  sync(): Promise<AccountsRegistration>
}

/** JSON Schema for `accounts_add` input. */
export const ACCOUNTS_ADD_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    alias: {
      type: "string",
      pattern: ALIAS_PATTERN.source,
      description: "Optional account alias: one lowercase letter, then up to 31 lowercase letters or digits (never default).",
    },
    profile: {
      ...DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA,
      description: "Optional account profile matching the contract's closed allow-list and the manifest's profile schema.",
    },
    label: {
      type: "string",
      minLength: 1,
      maxLength: 160,
      description: "Optional display label for the account.",
    },
    ownerId: {
      type: "string",
      minLength: 1,
      maxLength: 320,
      description: "Optional owner identifier associated with the account.",
    },
  },
  additionalProperties: false,
}

/** JSON Schema for `accounts_remove` input. */
export const ACCOUNTS_REMOVE_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    alias: {
      type: "string",
      pattern: ALIAS_PATTERN.source,
      description: "Alias of the dynamic account to remove.",
    },
  },
  required: ["alias"],
  additionalProperties: false,
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"])
const RECORD_KEYS = new Set(["alias", "profile", "label", "ownerId", "addedAt"])
const ADD_KEYS = new Set(["alias", "profile", "label", "ownerId"])
const REMOVE_KEYS = new Set(["alias"])
const LABEL_MAX = 160
const OWNER_ID_MAX = 320
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/

function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0
      if (next < 0xdc00 || next > 0xdfff) return true
      i += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true
    }
  }
  return false
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function hasForbiddenKey(value: unknown, seen = new Set<object>()): boolean {
  if (typeof value !== "object" || value === null) return false
  if (seen.has(value)) return true
  seen.add(value)
  if (Array.isArray(value)) {
    for (const item of value) {
      if (hasForbiddenKey(item, seen)) return true
    }
    return false
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key)) return true
    if (hasForbiddenKey((value as Record<string, unknown>)[key], seen)) return true
  }
  return false
}

function clonePlainJson(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value
  if (Array.isArray(value)) return value.map((item) => clonePlainJson(item))
  const out: Record<string, unknown> = {}
  const record = value as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_KEYS.has(key)) continue
    out[key] = clonePlainJson(record[key])
  }
  return out
}

function isIsoTime(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && Number.isFinite(Date.parse(value))
}

function nonEmptyTextProblem(value: unknown, where: string, max: number): string | undefined {
  if (typeof value !== "string") return `${where} must be a string`
  if (value.trim().length === 0) return `${where} must not be empty`
  if (value.length > max) return `${where} must be at most ${max} characters`
  if (CONTROL_CHARS.test(value) || hasLoneSurrogate(value)) return `${where} must be a single line of valid text with no control characters`
  return undefined
}

function aliasSetOf(input: ReadonlySet<string> | readonly string[] | undefined): ReadonlySet<string> | undefined {
  if (input === undefined) return undefined
  return Array.isArray(input) ? new Set(input) : (input as ReadonlySet<string>)
}

function toProfiles(records: readonly DynamicAccountRecord[]): AccountProfile[] {
  return records.map((record) => ({
    alias: record.alias,
    ...(record.profile === undefined ? {} : { profile: record.profile }),
  }))
}

function mergeProfiles(staticAccounts: readonly AccountProfile[], dynamicRecords: readonly DynamicAccountRecord[]): readonly AccountProfile[] {
  const merged: AccountProfile[] = [...staticAccounts]
  const seen = new Set(staticAccounts.map((account) => account.alias))
  for (const record of dynamicRecords) {
    if (seen.has(record.alias)) continue
    seen.add(record.alias)
    merged.push({
      alias: record.alias,
      ...(record.profile === undefined ? {} : { profile: record.profile }),
    })
  }
  return merged
}

function timestampOf(now: (() => Date | string) | undefined): string {
  const raw = now === undefined ? new Date() : now()
  if (raw instanceof Date) return raw.toISOString()
  if (typeof raw === "string" && isIsoTime(raw)) return raw
  return new Date().toISOString()
}

/**
 * Load and validate dynamic account records from `storage`. Never throws on corrupt entries: invalid records are
 * skipped and described in `problems`.
 */
export async function loadDynamicAccounts(
  storage: AccountStorage,
  manifest: Manifest,
  options: LoadDynamicAccountsOptions = {},
): Promise<LoadedDynamicAccounts> {
  const key = options.key ?? DYNAMIC_ACCOUNTS_STORAGE_KEY
  let raw: unknown
  try {
    raw = await storage.get(key)
  } catch (error) {
    return { records: [], problems: [`${key}: could not read stored dynamic accounts: ${errorMessage(error)}`], unreadable: true }
  }
  if (raw === undefined || raw === null) return { records: [], problems: [] }
  if (!Array.isArray(raw)) {
    return { records: [], problems: [`${key}: stored dynamic accounts must be an array`], unreadable: true }
  }
  const staticAliases = aliasSetOf(options.staticAliases)
  const seen = new Set<string>()
  const records: DynamicAccountRecord[] = []
  const problems: string[] = []
  for (let index = 0; index < raw.length; index += 1) {
    const entry = raw[index]
    const where = `${key}[${index}]`
    if (!isPlainObject(entry)) {
      problems.push(`${where}: record must be a plain object`)
      continue
    }
    if (hasForbiddenKey(entry)) {
      problems.push(`${where}: record contains a reserved prototype key`)
      continue
    }
    let badKey = false
    for (const field of Object.keys(entry)) {
      if (!RECORD_KEYS.has(field)) {
        problems.push(`${where}.${field}: is not a dynamic account record field`)
        badKey = true
      }
    }
    if (badKey) continue
    if (!Object.hasOwn(entry, "alias")) {
      problems.push(`${where}.alias: is required`)
      continue
    }
    const alias = entry["alias"]
    const aliasIssue = aliasProblem(alias, `${where}.alias`)
    if (aliasIssue !== undefined) {
      problems.push(aliasIssue)
      continue
    }
    if (typeof alias !== "string" || !isAlias(alias)) {
      problems.push(`${where}.alias: must be a valid alias`)
      continue
    }
    if (FORBIDDEN_KEYS.has(alias)) {
      problems.push(`${where}.alias: "${alias}" is a reserved key and cannot be an account alias`)
      continue
    }
    if (alias === DEFAULT_ALIAS) {
      problems.push(`${where}.alias: "${DEFAULT_ALIAS}" is reserved for the default account`)
      continue
    }
    if (staticAliases !== undefined && staticAliases.has(alias)) {
      problems.push(`${where}.alias: "${alias}" duplicates a configured static account`)
      continue
    }
    if (seen.has(alias)) {
      problems.push(`${where}.alias: "${alias}" is stored more than once`)
      continue
    }
    if (!Object.hasOwn(entry, "addedAt") || !isIsoTime(entry["addedAt"])) {
      problems.push(`${where}.addedAt: must be an ISO 8601 date-time string`)
      continue
    }
    const addedAt = entry["addedAt"]
    let label: string | undefined
    if (Object.hasOwn(entry, "label") && entry["label"] !== undefined) {
      const issue = nonEmptyTextProblem(entry["label"], `${where}.label`, LABEL_MAX)
      if (issue !== undefined) {
        problems.push(issue)
        continue
      }
      label = entry["label"] as string
    }
    let ownerId: string | undefined
    if (Object.hasOwn(entry, "ownerId") && entry["ownerId"] !== undefined) {
      const issue = nonEmptyTextProblem(entry["ownerId"], `${where}.ownerId`, OWNER_ID_MAX)
      if (issue !== undefined) {
        problems.push(issue)
        continue
      }
      ownerId = entry["ownerId"] as string
    }
    const policyContext: DynamicAccountPolicyContext = {
      ...(options.baseAccount === undefined ? {} : { baseAccount: options.baseAccount }),
      ...(options.options === undefined ? {} : { options: options.options }),
    }
    let profile: Readonly<Record<string, unknown>> | undefined
    if (Object.hasOwn(entry, "profile") && entry["profile"] !== undefined) {
      const rawProfile = entry["profile"]
      if (!isPlainObject(rawProfile)) {
        problems.push(`${where}.profile: must be a plain object`)
        continue
      }
      if (hasForbiddenKey(rawProfile)) {
        problems.push(`${where}.profile: contains a reserved prototype key`)
        continue
      }
      const policyIssues = dynamicAccountProfileProblems(manifest, rawProfile, `${where}.profile`, policyContext)
      if (policyIssues.length > 0) {
        problems.push(...policyIssues)
        continue
      }
      const inherited = inheritDynamicAccountRights(manifest, rawProfile, policyContext) ?? rawProfile
      const profileIssues = validateAccountProfile(manifest, inherited, alias, `${where}.profile`)
      if (profileIssues.length > 0) {
        problems.push(...profileIssues)
        continue
      }
      profile = clonePlainJson(inherited) as Readonly<Record<string, unknown>>
    } else {
      const inherited = inheritDynamicAccountRights(manifest, undefined, policyContext)
      if (inherited !== undefined) {
        const profileIssues = validateAccountProfile(manifest, inherited, alias, `${where}.profile`)
        if (profileIssues.length > 0) {
          problems.push(...profileIssues)
          continue
        }
        profile = clonePlainJson(inherited) as Readonly<Record<string, unknown>>
      }
    }
    seen.add(alias)
    records.push({
      alias,
      ...(profile === undefined ? {} : { profile }),
      ...(label === undefined ? {} : { label }),
      ...(ownerId === undefined ? {} : { ownerId }),
      addedAt,
    })
  }
  return { records, problems }
}

/**
 * Create a manager for dynamically adding, removing, listing and syncing accounts at runtime.
 *
 * Pass `profiles: () => manager.profiles()` via `register(ctx, manifest, handlers, { getAccounts: () => manager.profiles() })`
 * so newly added or removed accounts take effect immediately in `resolveAccount` and status without a restart.
 */
export function createDynamicAccountsManager(context: DynamicAccountsContext, request: DynamicAccountsRequest): DynamicAccountsManager {
  const key = request.key ?? DYNAMIC_ACCOUNTS_STORAGE_KEY
  const removed = new Set<string>()
  const activeDynamic = new Set<string>()
  let liveProfiles: readonly AccountProfile[] = (() => {
    const plan = accountsOf(request.manifest, request.options ?? {})
    return plan.ok ? plan.value.accounts : []
  })()
  let syncedOnce = false
  let queue: Promise<void> = Promise.resolve()

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task)
    queue = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  const registerRequest = (
    records: readonly DynamicAccountRecord[],
    removedSet: ReadonlySet<string> = removed,
  ): RegisterAccountsRequest => ({
    manifest: request.manifest,
    ...(request.options === undefined ? {} : { options: request.options }),
    ...(request.auth === undefined ? {} : { auth: request.auth }),
    ...(request.server === undefined ? {} : { server: request.server }),
    dynamic: toProfiles(records),
    ...(removedSet.size === 0 ? {} : { removed: [...removedSet] }),
  })

  const reloadHost = async (mechanism: AccountMechanism | undefined, problems: string[]): Promise<void> => {
    if (mechanism === "integration") {
      try {
        await context.integration.reload?.()
      } catch (error) {
        problems.push(`accounts: integration reload failed: ${errorMessage(error)}`)
      }
    } else if (mechanism === "mcp") {
      try {
        await context.mcp.reload?.()
      } catch (error) {
        problems.push(`accounts: MCP reload failed: ${errorMessage(error)}`)
      }
    }
  }

  const runAdd = async (input: DynamicAccountAddInput | undefined): Promise<DynamicAccountResult<DynamicAccountAddOutput>> => {
    const checked = checkManifest(request.manifest)
    if (!checked.ok) {
      return { ok: false, code: "ACCOUNT_INVALID", what: checked.problems.join("; "), next: "Fix the plugin manifest before adding accounts." }
    }
    const plan = accountsOf(request.manifest, request.options ?? {})
    if (!plan.ok) {
      return { ok: false, code: "ACCOUNT_INVALID", what: plan.problems.join("; "), next: "Fix options.accounts before adding dynamic accounts." }
    }
    const { mechanism, plugin, accounts: staticAccounts } = plan.value
    if (mechanism === "local") {
      return {
        ok: false,
        code: "UNSUPPORTED",
        what: "a local plugin uses the machine's single identity and cannot add dynamic accounts",
        next: "Use the default account.",
      }
    }
    if (mechanism === undefined) {
      return {
        ok: false,
        code: "UNSUPPORTED",
        what: "this plugin declares no accounts and cannot add dynamic accounts",
        next: "Declare accounts in the plugin manifest before adding accounts.",
      }
    }
    const raw = input === undefined ? {} : input
    if (!isPlainObject(raw)) {
      return { ok: false, code: "ACCOUNT_INVALID", what: "account input must be an object", next: "Pass { alias?, profile?, label?, ownerId? }." }
    }
    if (hasForbiddenKey(raw)) {
      return { ok: false, code: "ACCOUNT_INVALID", what: "account input contains a reserved prototype key", next: "Remove reserved keys and try again." }
    }
    for (const field of Object.keys(raw)) {
      if (!ADD_KEYS.has(field)) {
        return { ok: false, code: "ACCOUNT_INVALID", what: `unknown field "${field}" in accounts_add input`, next: "Pass only alias, profile, label and ownerId." }
      }
    }
    const staticAliases = new Set(staticAccounts.map((account) => account.alias))
    const baseAccount = staticAccounts[0]
    const loaded = await loadDynamicAccounts(context.storage, request.manifest, {
      key,
      staticAliases,
      ...(baseAccount === undefined ? {} : { baseAccount }),
      ...(request.options === undefined ? {} : { options: request.options }),
    })
    if (loaded.unreadable === true || loaded.problems.length > 0) {
      return {
        ok: false,
        code: "ACCOUNT_INVALID",
        what: loaded.problems.join("; "),
        next: "Repair or restore dynamic account storage before adding accounts.",
      }
    }
    const existing = new Set<string>([...staticAliases, ...loaded.records.map((record) => record.alias)])
    let alias: string
    if (Object.hasOwn(raw, "alias") && raw["alias"] !== undefined) {
      const candidate = raw["alias"]
      const issue = aliasProblem(candidate, "alias")
      if (issue !== undefined || typeof candidate !== "string") {
        return {
          ok: false,
          code: "ACCOUNT_INVALID",
          what: issue ?? "alias must be a valid account alias",
          next: "Use a lowercase letter followed by up to 31 lowercase letters or digits.",
        }
      }
      if (FORBIDDEN_KEYS.has(candidate)) {
        return {
          ok: false,
          code: "ACCOUNT_INVALID",
          what: `"${candidate}" is a reserved key and cannot be used as an account alias`,
          next: "Choose a different alias or omit it to generate one.",
        }
      }
      if (candidate === DEFAULT_ALIAS) {
        return {
          ok: false,
          code: "ACCOUNT_INVALID",
          what: `"${DEFAULT_ALIAS}" is reserved for the default account`,
          next: "Choose a different alias or omit it to generate one.",
        }
      }
      if (existing.has(candidate)) {
        return {
          ok: false,
          code: "ACCOUNT_DUPLICATE",
          what: `account "${candidate}" already exists`,
          next: "Choose a different alias or omit it to generate one.",
        }
      }
      alias = candidate
    } else {
      alias = generateAccountAlias(existing)
    }
    let label: string | undefined
    if (Object.hasOwn(raw, "label") && raw["label"] !== undefined) {
      const issue = nonEmptyTextProblem(raw["label"], "label", LABEL_MAX)
      if (issue !== undefined) {
        return { ok: false, code: "ACCOUNT_INVALID", what: issue, next: `Pass a non-empty label of at most ${LABEL_MAX} characters.` }
      }
      label = raw["label"] as string
    }
    let ownerId: string | undefined
    if (Object.hasOwn(raw, "ownerId") && raw["ownerId"] !== undefined) {
      const issue = nonEmptyTextProblem(raw["ownerId"], "ownerId", OWNER_ID_MAX)
      if (issue !== undefined) {
        return { ok: false, code: "ACCOUNT_INVALID", what: issue, next: `Pass a non-empty ownerId of at most ${OWNER_ID_MAX} characters.` }
      }
      ownerId = raw["ownerId"] as string
    }
    const policyContext: DynamicAccountPolicyContext = {
      ...(baseAccount === undefined ? {} : { baseAccount }),
      ...(request.options === undefined ? {} : { options: request.options }),
    }
    let profile: Readonly<Record<string, unknown>> | undefined
    if (Object.hasOwn(raw, "profile") && raw["profile"] !== undefined) {
      const rawProfile = raw["profile"]
      if (!isPlainObject(rawProfile)) {
        return { ok: false, code: "ACCOUNT_INVALID", what: "profile must be an object", next: "Pass a profile matching the manifest's profile schema." }
      }
      if (hasForbiddenKey(rawProfile)) {
        return { ok: false, code: "ACCOUNT_INVALID", what: "profile contains a reserved prototype key", next: "Remove reserved keys and try again." }
      }
      const policyIssues = dynamicAccountProfileProblems(request.manifest, rawProfile, `accounts.${alias}.profile`, policyContext)
      if (policyIssues.length > 0) {
        return {
          ok: false,
          code: "ACCOUNT_INVALID",
          what: policyIssues.join("; "),
          next: "Keep addresses, hosts, paths, commands and environment variables in host settings; pass only allowed profile fields.",
        }
      }
      const inherited = inheritDynamicAccountRights(request.manifest, rawProfile, policyContext) ?? rawProfile
      const profileIssues = validateAccountProfile(request.manifest, inherited, alias, `accounts.${alias}.profile`)
      if (profileIssues.length > 0) {
        return { ok: false, code: "ACCOUNT_INVALID", what: profileIssues.join("; "), next: "Fix the profile to match the manifest's profile schema." }
      }
      profile = clonePlainJson(inherited) as Readonly<Record<string, unknown>>
    } else {
      const inherited = inheritDynamicAccountRights(request.manifest, undefined, policyContext)
      if (inherited !== undefined) {
        const profileIssues = validateAccountProfile(request.manifest, inherited, alias, `accounts.${alias}.profile`)
        if (profileIssues.length > 0) {
          return { ok: false, code: "ACCOUNT_INVALID", what: profileIssues.join("; "), next: "Fix the profile to match the manifest's profile schema." }
        }
        profile = clonePlainJson(inherited) as Readonly<Record<string, unknown>>
      }
    }
    const addedAt = timestampOf(request.now)
    const record: DynamicAccountRecord = {
      alias,
      ...(profile === undefined ? {} : { profile }),
      ...(label === undefined ? {} : { label }),
      ...(ownerId === undefined ? {} : { ownerId }),
      addedAt,
    }
    const nextRecords = [...loaded.records, record]
    await context.storage.set(key, nextRecords)
    const nextRemoved = new Set(removed)
    nextRemoved.delete(alias)
    const registration = await registerAccounts(context, registerRequest(nextRecords, nextRemoved))
    removed.delete(alias)
    activeDynamic.add(alias)
    liveProfiles = mergeProfiles(staticAccounts, nextRecords)
    syncedOnce = true
    const problems = [...loaded.problems, ...registration.problems]
    await reloadHost(mechanism, problems)
    const name = accountName(plugin, alias)
    return {
      ok: true,
      value: {
        alias,
        name,
        addedAt,
        ...(label === undefined ? {} : { label }),
        ...(ownerId === undefined ? {} : { ownerId }),
        problems,
      },
    }
  }

  const runRemove = async (input: DynamicAccountRemoveInput): Promise<DynamicAccountResult<DynamicAccountRemoveOutput>> => {
    const checked = checkManifest(request.manifest)
    if (!checked.ok) {
      return { ok: false, code: "ACCOUNT_INVALID", what: checked.problems.join("; "), next: "Fix the plugin manifest before removing accounts." }
    }
    const plan = accountsOf(request.manifest, request.options ?? {})
    if (!plan.ok) {
      return { ok: false, code: "ACCOUNT_INVALID", what: plan.problems.join("; "), next: "Fix options.accounts before removing dynamic accounts." }
    }
    const { mechanism, plugin, accounts: staticAccounts } = plan.value
    if (mechanism === "local") {
      return {
        ok: false,
        code: "UNSUPPORTED",
        what: "a local plugin uses the machine's single identity and cannot remove dynamic accounts",
        next: "Use the default account.",
      }
    }
    if (mechanism === undefined) {
      return {
        ok: false,
        code: "UNSUPPORTED",
        what: "this plugin declares no accounts and cannot remove dynamic accounts",
        next: "Declare accounts in the plugin manifest.",
      }
    }
    if (!isPlainObject(input)) {
      return { ok: false, code: "ACCOUNT_INVALID", what: "account input must be an object", next: "Pass { alias }." }
    }
    if (hasForbiddenKey(input)) {
      return { ok: false, code: "ACCOUNT_INVALID", what: "account input contains a reserved prototype key", next: "Remove reserved keys and try again." }
    }
    for (const field of Object.keys(input)) {
      if (!REMOVE_KEYS.has(field)) {
        return { ok: false, code: "ACCOUNT_INVALID", what: `unknown field "${field}" in accounts_remove input`, next: "Pass only alias." }
      }
    }
    if (!Object.hasOwn(input, "alias")) {
      return { ok: false, code: "ACCOUNT_INVALID", what: "alias is required", next: "Pass the alias of the dynamic account to remove." }
    }
    const alias = input["alias"]
    const aliasIssue = aliasProblem(alias, "alias")
    if (aliasIssue !== undefined || typeof alias !== "string" || FORBIDDEN_KEYS.has(alias)) {
      return { ok: false, code: "ACCOUNT_INVALID", what: aliasIssue ?? "alias is not valid", next: "Pass a valid dynamic account alias." }
    }
    const staticAliases = new Set(staticAccounts.map((account) => account.alias))
    if (staticAliases.has(alias)) {
      return {
        ok: false,
        code: "ACCOUNT_STATIC",
        what: `account "${alias}" is configured in options.accounts and cannot be removed dynamically`,
        next: "Remove it from plugin configuration (options.accounts) instead.",
      }
    }
    const baseAccount = staticAccounts[0]
    const loaded = await loadDynamicAccounts(context.storage, request.manifest, {
      key,
      staticAliases,
      ...(baseAccount === undefined ? {} : { baseAccount }),
      ...(request.options === undefined ? {} : { options: request.options }),
    })
    if (loaded.unreadable === true || loaded.problems.length > 0) {
      return {
        ok: false,
        code: "ACCOUNT_INVALID",
        what: loaded.problems.join("; "),
        next: "Repair or restore dynamic account storage before removing accounts.",
      }
    }
    if (!loaded.records.some((record) => record.alias === alias)) {
      return {
        ok: false,
        code: "ACCOUNT_UNKNOWN",
        what: `this plugin has no dynamic account "${alias}"`,
        next: loaded.records.length === 0 ? "Add a dynamic account first." : `Pass one of: ${loaded.records.map((record) => record.alias).join(", ")}.`,
      }
    }
    const nextRecords = loaded.records.filter((record) => record.alias !== alias)
    await context.storage.set(key, nextRecords)
    const nextRemoved = new Set(removed)
    nextRemoved.add(alias)
    const registration = await registerAccounts(context, registerRequest(nextRecords, nextRemoved))
    activeDynamic.delete(alias)
    removed.add(alias)
    liveProfiles = mergeProfiles(staticAccounts, nextRecords)
    syncedOnce = true
    const problems = [...loaded.problems, ...registration.problems]
    await reloadHost(mechanism, problems)
    return {
      ok: true,
      value: {
        alias,
        name: accountName(plugin, alias),
        removed: true,
        problems,
      },
    }
  }

  const runList = async (): Promise<readonly DynamicAccountEntry[]> => {
    const plan = accountsOf(request.manifest, request.options ?? {})
    if (!plan.ok || plan.value.mechanism === undefined) return []
    const { mechanism, plugin, accounts: staticAccounts } = plan.value
    const staticEntries: DynamicAccountEntry[] = staticAccounts.map((account) => ({
      source: "static",
      alias: account.alias,
      name: accountName(plugin, account.alias),
    }))
    if (mechanism === "local") return staticEntries
    const staticAliases = new Set(staticAccounts.map((account) => account.alias))
    const baseAccount = staticAccounts[0]
    const loaded = await loadDynamicAccounts(context.storage, request.manifest, {
      key,
      staticAliases,
      ...(baseAccount === undefined ? {} : { baseAccount }),
      ...(request.options === undefined ? {} : { options: request.options }),
    })
    if ((loaded.unreadable === true || loaded.problems.length > 0) && (syncedOnce || activeDynamic.size > 0)) {
      const preserved: DynamicAccountEntry[] = liveProfiles
        .filter((account) => !staticAliases.has(account.alias))
        .map((account) => ({
          source: "dynamic",
          alias: account.alias,
          name: accountName(plugin, account.alias),
        }))
      return [...staticEntries, ...preserved]
    }
    const dynamicEntries: DynamicAccountEntry[] = loaded.records.map((record) => ({
      source: "dynamic",
      alias: record.alias,
      name: accountName(plugin, record.alias),
      ...(record.label === undefined ? {} : { label: record.label }),
      ...(record.ownerId === undefined ? {} : { ownerId: record.ownerId }),
    }))
    return [...staticEntries, ...dynamicEntries]
  }

  const runSync = async (): Promise<AccountsRegistration> => {
    const plan = accountsOf(request.manifest, request.options ?? {})
    if (!plan.ok) {
      return { mechanism: request.manifest.accounts?.via, accounts: [], problems: plan.problems }
    }
    const { mechanism, accounts: staticAccounts } = plan.value
    if (mechanism === undefined || mechanism === "local") {
      liveProfiles = [...staticAccounts]
      return registerAccounts(context, {
        manifest: request.manifest,
        ...(request.options === undefined ? {} : { options: request.options }),
        ...(request.auth === undefined ? {} : { auth: request.auth }),
        ...(request.server === undefined ? {} : { server: request.server }),
      })
    }
    const staticAliases = new Set(staticAccounts.map((account) => account.alias))
    const baseAccount = staticAccounts[0]
    const loaded = await loadDynamicAccounts(context.storage, request.manifest, {
      key,
      staticAliases,
      ...(baseAccount === undefined ? {} : { baseAccount }),
      ...(request.options === undefined ? {} : { options: request.options }),
    })
    if ((loaded.unreadable === true || loaded.problems.length > 0) && (syncedOnce || activeDynamic.size > 0)) {
      return {
        mechanism,
        accounts: liveProfiles.map((account) => ({ alias: account.alias, name: accountName(plan.value.plugin, account.alias) })),
        problems: [...loaded.problems],
      }
    }
    const nextActive = new Set(activeDynamic)
    const nextRemoved = new Set(removed)
    if (loaded.unreadable !== true) {
      const currentDynamic = new Set(loaded.records.map((record) => record.alias))
      for (const previous of nextActive) {
        if (!currentDynamic.has(previous) && !staticAliases.has(previous)) nextRemoved.add(previous)
      }
      nextActive.clear()
      for (const alias of currentDynamic) {
        nextActive.add(alias)
        nextRemoved.delete(alias)
      }
    }
    const effectiveRecords = loaded.unreadable === true ? [] : loaded.records
    const registration = await registerAccounts(context, registerRequest(effectiveRecords, nextRemoved))
    activeDynamic.clear()
    for (const alias of nextActive) activeDynamic.add(alias)
    removed.clear()
    for (const alias of nextRemoved) removed.add(alias)
    liveProfiles = mergeProfiles(staticAccounts, effectiveRecords)
    syncedOnce = true
    const problems = [...loaded.problems, ...registration.problems]
    await reloadHost(registration.mechanism, problems)
    return {
      mechanism: registration.mechanism,
      accounts: registration.accounts,
      problems,
    }
  }

  return {
    add: (input) => enqueue(() => runAdd(input)),
    remove: (input) => enqueue(() => runRemove(input)),
    list: () => enqueue(() => runList()),
    profiles: () => liveProfiles,
    sync: () => enqueue(() => runSync()),
  }
}
