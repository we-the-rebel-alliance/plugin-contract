/**
 * Look up the active host sign-in/connection ID for `(pluginName, account)` through `mcp.list()` ->
 * `integration.connection.active(integrationID)`.
 */
import { serverOf } from "../access.ts"
import { isAlias } from "./alias.ts"

const MAX_CONNECTION_ID_LENGTH = 512
const DEFAULT_CONNECTION_ID_TIMEOUT_MS = 5_000
const MAX_CONNECTION_ID_TIMEOUT_MS = 2_147_483_647

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function hasControlChar(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true
  }
  return false
}

function normalizeConnectionId(raw: unknown): string | undefined {
  if (typeof raw !== "string" || hasControlChar(raw)) return undefined
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_CONNECTION_ID_LENGTH) return undefined
  return trimmed
}

type TimedResult<T> = { readonly timedOut: true } | { readonly timedOut: false; readonly value: T | undefined }

async function withTimeout<T>(work: () => Promise<T>, timeoutMs: number): Promise<TimedResult<T>> {
  const effectiveMs =
    typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs >= 1
      ? Math.min(Math.floor(timeoutMs), MAX_CONNECTION_ID_TIMEOUT_MS)
      : DEFAULT_CONNECTION_ID_TIMEOUT_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  let settled = false
  const guard = new Promise<TimedResult<T>>((resolve) => {
    timer = setTimeout(() => {
      if (settled) return
      settled = true
      timer = undefined
      resolve({ timedOut: true })
    }, effectiveMs)
  })
  let pending: Promise<T>
  try {
    pending = Promise.resolve(work())
  } catch {
    settled = true
    if (timer !== undefined) clearTimeout(timer)
    return { timedOut: false, value: undefined }
  }
  pending.catch(() => undefined)
  try {
    return await Promise.race([pending.then((value): TimedResult<T> => ({ timedOut: false, value })), guard])
  } catch {
    return { timedOut: false, value: undefined }
  } finally {
    settled = true
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }
}

function extractMcpEntries(raw: unknown): readonly Record<string, unknown>[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Object.hasOwn(raw, "data") && Array.isArray(raw["data"])
      ? raw["data"]
      : undefined
  if (list === undefined) return []
  return list.filter((entry): entry is Record<string, unknown> => isRecord(entry))
}

function extractConnectionId(raw: unknown): string | undefined {
  if (typeof raw === "string") return normalizeConnectionId(raw)
  if (isRecord(raw) && Object.hasOwn(raw, "id") && typeof raw["id"] === "string") return normalizeConnectionId(raw["id"])
  return undefined
}

/** Minimal host shape needed by `resolveActiveConnectionId`. */
export interface ActiveConnectionHost {
  readonly mcp?: {
    list?(): Promise<unknown>
  } | undefined
  readonly integration?: {
    readonly connection?: {
      active?(integrationID: string): Promise<unknown>
    } | undefined
  } | undefined
}

/** Optional fallback and timeout settings for `resolveActiveConnectionId`. */
export interface ResolveActiveConnectionOptions {
  readonly aliases?: readonly string[] | undefined
  readonly manifestAuthId?: string | undefined
  readonly timeoutMs?: number | undefined
}

/**
 * Look up the active host sign-in/connection ID for `(pluginName, account)` via
 * `host.mcp.list()` (array or `{ data }`) -> `integrationID` -> `host.integration.connection.active(integrationID)`
 * (string or `{ id }`). Falls back to `serverOf`/`manifestAuthId`/`pluginName` when no MCP entry matches.
 * Contains no plugin or service names; times out cleanly and returns `undefined` when unavailable or invalid.
 */
export async function resolveActiveConnectionId(
  host: ActiveConnectionHost,
  pluginName: string,
  account: string,
  options: ResolveActiveConnectionOptions = {},
): Promise<string | undefined> {
  const cleanPlugin = normalizeConnectionId(pluginName)
  const cleanAccount = normalizeConnectionId(account)
  if (cleanPlugin === undefined || cleanAccount === undefined || !isAlias(cleanAccount)) return undefined
  const connectionApi = host.integration?.connection
  if (typeof connectionApi?.active !== "function") return undefined
  const activeFn = connectionApi.active.bind(connectionApi)
  const rawTimeoutMs = options.timeoutMs ?? DEFAULT_CONNECTION_ID_TIMEOUT_MS
  const totalTimeoutMs =
    typeof rawTimeoutMs === "number" && Number.isFinite(rawTimeoutMs) && rawTimeoutMs >= 1
      ? Math.min(Math.floor(rawTimeoutMs), MAX_CONNECTION_ID_TIMEOUT_MS)
      : DEFAULT_CONNECTION_ID_TIMEOUT_MS
  const deadline = Date.now() + totalTimeoutMs
  const remainingMs = (): number => deadline - Date.now()

  if (options.aliases !== undefined && !Array.isArray(options.aliases)) return undefined
  const declaredAliases =
    options.aliases !== undefined
      ? options.aliases
          .filter((entry): entry is string => typeof entry === "string")
          .map((entry) => entry.trim())
          .filter((entry) => entry !== "")
      : [cleanAccount]
  if (!declaredAliases.includes(cleanAccount)) return undefined
  const derived = serverOf(cleanPlugin, cleanAccount, declaredAliases)
  if (!derived.ok || derived.value === "") return undefined
  const derivedServer = derived.value

  const serverCandidates: string[] = []
  const pushServer = (name: string | undefined): void => {
    if (name !== undefined && name !== "" && !serverCandidates.includes(name)) serverCandidates.push(name)
  }
  pushServer(derivedServer)

  const integrationCandidates: string[] = []
  const pushIntegration = (id: unknown): void => {
    const clean = normalizeConnectionId(id)
    if (clean !== undefined && !integrationCandidates.includes(clean)) integrationCandidates.push(clean)
  }

  let matchedMcp = false
  const listFn = host.mcp?.list
  if (typeof listFn === "function") {
    const budget = remainingMs()
    if (budget <= 0) return undefined
    const listed = await withTimeout(() => listFn.call(host.mcp), budget)
    if (listed.timedOut) return undefined
    const entries = extractMcpEntries(listed.value)
    for (const candidateServer of serverCandidates) {
      const match = entries.find((entry) => Object.hasOwn(entry, "name") && entry["name"] === candidateServer)
      if (match !== undefined && Object.hasOwn(match, "integrationID")) {
        const before = integrationCandidates.length
        pushIntegration(match["integrationID"])
        if (integrationCandidates.length > before) {
          matchedMcp = true
          break
        }
      }
    }
  }

  if (!matchedMcp) {
    pushIntegration(derivedServer)
    if (cleanAccount === "default") {
      pushIntegration(options.manifestAuthId)
      pushIntegration(cleanPlugin)
    }
  }

  for (const integrationID of integrationCandidates) {
    const budget = remainingMs()
    if (budget <= 0) return undefined
    const activeConn = await withTimeout(() => activeFn(integrationID), budget)
    if (activeConn.timedOut) return undefined
    const id = extractConnectionId(activeConn.value)
    if (id !== undefined) return id
  }
  return undefined
}
