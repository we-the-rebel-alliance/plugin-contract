/** Passive, host-owned sync observations. No plugin setup, agent or RPC dispatch. */
import * as z from "zod"
import { validator } from "./internal/validator.ts"
import { canonicalJson } from "./manifest/canonical.ts"

export const SYNC_OBSERVATION_LIMIT = 1024
export const SYNC_OBSERVATION_TTL_MS = 45_000
const opaque = z.string().regex(/^[a-f0-9]{32}$/)
const version = z.literal(1)
const timestamp = z.int().positive().max(8_640_000_000_000_000)
const count = z.int().min(0).max(4_294_967_295)
const discovery = z.strictObject({
  version, scopes: z.array(z.strictObject({ plugin: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/), scope: opaque })).max(64),
}).refine(({ scopes }) => new Set(scopes.map(s => s.plugin)).size === scopes.length &&
  new Set(scopes.map(s => s.scope)).size === scopes.length, "Duplicate plugin or scope")
const request = z.strictObject({ version, scope: opaque })
const active = z.strictObject({
  version, state: z.enum(["running", "degraded", "sign_in_required"]), observedAt: timestamp,
  lastPassAt: timestamp.nullable(), waiting: count, approvals: count, storageFull: z.boolean(),
})
const quiet = z.strictObject({ version, state: z.enum(["inactive", "uninitialised", "unknown"]), observedAt: timestamp })
const sample = z.union([active, quiet])
const snapshot = z.strictObject({ binding: opaque, status: sample })
const ageMs = z.int().min(0).max(SYNC_OBSERVATION_TTL_MS)
const response = z.union([
  active.extend({ ageMs }), quiet.extend({ ageMs }),
  z.strictObject({ version, state: z.enum(["unsupported", "unavailable", "stale"]) }),
])

export const SYNC_OBSERVATION_DISCOVERY_SCHEMA = validator("sync-observation.discovery", discovery)
export const SYNC_OBSERVATION_REQUEST_SCHEMA = validator("sync-observation.request", request)
export const SYNC_OBSERVATION_SNAPSHOT_SCHEMA = validator("sync-observation.snapshot", snapshot)
export const SYNC_OBSERVATION_SCHEMA = validator("sync-observation.response", response)
export type SyncObservation = ReturnType<typeof SYNC_OBSERVATION_SCHEMA.parse>
export type SyncSnapshot = ReturnType<typeof SYNC_OBSERVATION_SNAPSHOT_SCHEMA.parse>

/** Private per-request adapter. The authenticated principal comes from the host connection. */
export interface SyncObservationHost {
  authorise(scope: string): { readonly binding: string; readonly generation: number } | undefined
  read(binding: string, limit: number, signal: AbortSignal): Promise<Uint8Array>
}

async function readOnce(host: SyncObservationHost, binding: string, signal: AbortSignal) {
  const controller = new AbortController()
  const stop = () => controller.abort()
  const deadline = setTimeout(stop, 1_000)
  signal.addEventListener("abort", stop, { once: true })
  try {
    if (signal.aborted) return undefined
    const cancelled = new Promise<undefined>(resolve => {
      controller.signal.addEventListener("abort", () => resolve(undefined), { once: true })
    })
    return await Promise.race([cancelled, host.read(binding, SYNC_OBSERVATION_LIMIT + 1, controller.signal)])
  } finally {
    clearTimeout(deadline)
    signal.removeEventListener("abort", stop)
  }
}

/** Returns no diagnostic details, including on invalid input, revocation or a local read failure. */
export async function observeSync(
  host: SyncObservationHost | undefined, input: unknown, signal: AbortSignal, now: () => number = Date.now,
): Promise<SyncObservation> {
  const unavailable = { version: 1, state: "unavailable" } as const
  if (signal.aborted) return unavailable
  if (!host) return { version: 1, state: "unsupported" }
  try {
    const parsed = request.safeParse(input)
    if (!parsed.success || signal.aborted) return unavailable
    const { scope } = parsed.data
    const lease = host.authorise(scope)
    if (!lease) return unavailable
    const { binding, generation } = lease
    if (binding === scope || !opaque.safeParse(binding).success || !Number.isSafeInteger(generation) || generation < 0) return unavailable
    const data = await readOnce(host, binding, signal)
    if (signal.aborted || !data || data.byteLength > SYNC_OBSERVATION_LIMIT) return unavailable
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data)
    const decoded = snapshot.safeParse(JSON.parse(text))
    if (!decoded.success || decoded.data.binding !== binding || canonicalJson(decoded.data) !== text) return unavailable
    const { status } = decoded.data
    const clock = now()
    if (!Number.isSafeInteger(clock) || status.observedAt > clock ||
        ("lastPassAt" in status && status.lastPassAt !== null && status.lastPassAt > clock)) return unavailable
    const current = host.authorise(scope)
    if (signal.aborted || current?.binding !== binding || current.generation !== generation) return unavailable
    const ageMs = clock - status.observedAt
    return ageMs > SYNC_OBSERVATION_TTL_MS ? { version: 1, state: "stale" } : { ...status, ageMs }
  } catch {
    return unavailable
  }
}
