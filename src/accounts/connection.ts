/**
 * Look up the active host sign-in/connection ID for `(pluginName, account)` through `mcp.list()` ->
 * `integration.connection.active(integrationID)`.
 */
import { serverOf } from "../access.ts"
import { accountName } from "./names.ts"

const MAX_CONNECTION_ID_LENGTH = 512
const DEFAULT_CONNECTION_ID_TIMEOUT_MS = 5_000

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
  if (typeof raw !== "string") return undefined
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_CONNECTION_ID_LENGTH) return undefined
  return hasControlChar(trimmed) ? undefined : trimmed
}

async function withTimeout<T>(work: () => Promise<T>, timeoutMs: number): Promise<T | undefined> {
  const effectiveMs =
    typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs >= 1 ? Math.floor(timeoutMs) : DEFAULT_CONNECTION_ID_TIMEOUT_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  let settled = false
  const guard = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      if (settled) return
      settled = true
      timer = undefined
      resolve(undefined)
    }, effectiveMs)
    if (typeof timer === "object" && timer !== null && "unref" in timer) {
      timer.unref()
    }
  })
  let pending: Promise<T>
  try {
    pending = Promise.resolve(work())
  } catch {
    settled = true
    if (timer !== undefined) clearTimeout(timer)
    return undefined
  }
  pending.catch(() => undefined)
  try {
    return await Promise.race([pending, guard])
  } catch {
    return undefined
  } finally {
    settled = true
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }
}

function extractMcpEntries(raw: unknown): readonly Record<string, unknown>[] {
  const list = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw["data"]) ? raw["data"] : undefined
  if (list === undefined) return []
  return list.filter((entry): entry is Record<string, unknown> => isRecord(entry))
}

function extractConnectionId(raw: unknown): string | undefined {
  if (typeof raw === "string") return normalizeConnectionId(raw)
  if (isRecord(raw) && typeof raw["id"] === "string") return normalizeConnectionId(raw["id"])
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
  if (cleanPlugin === undefined || cleanAccount === undefined) return undefined
  const connectionApi = host.integration?.connection
  if (typeof connectionApi?.active !== "function") return undefined
  const activeFn = connectionApi.active.bind(connectionApi)
  const timeoutMs = options.timeoutMs ?? DEFAULT_CONNECTION_ID_TIMEOUT_MS

  const declaredAliases =
    options.aliases !== undefined && options.aliases.length > 0
      ? options.aliases.map((entry) => entry.trim()).filter((entry) => entry !== "")
      : [cleanAccount]
  const derived = declaredAliases.includes(cleanAccount)
    ? serverOf(cleanPlugin, cleanAccount, declaredAliases)
    : undefined
  const derivedServer = derived?.ok && derived.value !== "" ? derived.value : accountName(cleanPlugin, cleanAccount)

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
    const listed = await withTimeout(() => listFn.call(host.mcp), timeoutMs)
    const entries = extractMcpEntries(listed)
    for (const candidateServer of serverCandidates) {
      const match = entries.find((entry) => entry["name"] === candidateServer)
      if (match !== undefined) {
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
    const activeConn = await withTimeout(() => activeFn(integrationID), timeoutMs)
    const id = extractConnectionId(activeConn)
    if (id !== undefined) return id
  }
  return undefined
}
