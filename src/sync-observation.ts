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
const request = z.strictObject({ version, scope: opaque })
const sample = z.union([
  z.strictObject({
    version, state: z.enum(["running", "degraded"]), observedAt: timestamp,
    lastPassAt: timestamp.nullable(), waiting: count, approvals: count, storageFull: z.boolean(),
  }),
  z.strictObject({ version, state: z.enum(["inactive", "uninitialised", "sign_in_required", "unknown"]), observedAt: timestamp }),
])
const snapshot = z.strictObject({ binding: opaque, status: sample })
const response = z.union([sample, z.strictObject({ version, state: z.enum(["unsupported", "unavailable", "stale"]) })])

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

/** Returns no diagnostic details, including on invalid input, revocation or a local read failure. */
export async function observeSync(
  host: SyncObservationHost | undefined, input: unknown, signal: AbortSignal, now: () => number = Date.now,
): Promise<SyncObservation> {
  const unavailable = { version: 1, state: "unavailable" } as const
  if (!host) return { version: 1, state: "unsupported" }
  try {
    const parsed = request.safeParse(input)
    if (!parsed.success || signal.aborted) return unavailable
    const { scope } = parsed.data
    const lease = host.authorise(scope)
    if (!lease) return unavailable
    const { binding, generation } = lease
    if (!opaque.safeParse(binding).success || !Number.isSafeInteger(generation) || generation < 0) return unavailable
    const data = await host.read(binding, SYNC_OBSERVATION_LIMIT, signal)
    if (signal.aborted || data.byteLength > SYNC_OBSERVATION_LIMIT) return unavailable
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data)
    const decoded = snapshot.safeParse(JSON.parse(text))
    if (!decoded.success || decoded.data.binding !== binding || canonicalJson(decoded.data) !== text) return unavailable
    const { status } = decoded.data
    const clock = now()
    if (!Number.isSafeInteger(clock) || status.observedAt > clock ||
        ("lastPassAt" in status && status.lastPassAt !== null && status.lastPassAt > clock)) return unavailable
    const current = host.authorise(scope)
    if (signal.aborted || current?.binding !== binding || current.generation !== generation) return unavailable
    return clock - status.observedAt > SYNC_OBSERVATION_TTL_MS ? { version: 1, state: "stale" } : status
  } catch {
    return unavailable
  }
}
