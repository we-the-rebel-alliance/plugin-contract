/**
 * Plain sender subjects and W3C trace propagation (decision 0053 §§3, 8, 12, 16).
 *
 * A sender never hashes or salts subject ids: it sends plain ids under `subjects`, and the deployment's collector
 * keys them. `traceparent` and `tracestate` are continued from the host or started per call, carried onto first-party
 * brick calls, and stripped from calls to external providers.
 */
import { randomBytes } from "node:crypto"

/** Plain sender subject attribute kinds carried on the wire before collector pseudonymisation. */
export const SUBJECT_KINDS = ["tenant", "acct", "org", "host", "agent", "session", "turn", "call", "routine", "device"] as const
export type SubjectKind = (typeof SUBJECT_KINDS)[number]

/** All pseudonym kinds a brick catalogue or collector may key. */
export const PSEUDONYM_KINDS = ["tenant", "acct", "org", "host", "agent", "session", "turn", "call", "routine", "device", "ip", "ref"] as const
export type PseudonymKind = (typeof PSEUDONYM_KINDS)[number]

/** Plain subject ids a plugin or service attaches before collector pseudonymisation. */
export type TelemetrySubject = {
  readonly [K in SubjectKind]?: string | undefined
}

/** A parsed W3C `traceparent`. */
export interface TraceContext {
  readonly traceparent: string
  readonly traceId: string
  readonly spanId: string
  readonly flags: number
}

const TRACEPARENT = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/
const ZERO_TRACE = /^0{32}$/
const ZERO_SPAN = /^0{16}$/
const TRACESTATE_TEXT = /^[\x21-\x7e](?:[\x20-\x7e]{0,510}[\x21-\x7e])?$/

function nonZeroHex(bytes: number): string {
  for (;;) {
    const hex = randomBytes(bytes).toString("hex")
    if (!/^0+$/.test(hex)) return hex
  }
}

/** True when `value` is a valid W3C `traceparent` with non-zero ids and version not `ff`. */
export function isTraceparent(value: unknown): value is string {
  if (typeof value !== "string") return false
  const match = TRACEPARENT.exec(value)
  if (match === null) return false
  const [, version, traceId, spanId] = match
  return version !== "ff" && !ZERO_TRACE.test(traceId!) && !ZERO_SPAN.test(spanId!)
}

/** True when `value` is a non-empty valid W3C `tracestate` header string (printable ASCII, at most 512 bytes). */
export function isTracestate(value: unknown): value is string {
  return typeof value === "string" && TRACESTATE_TEXT.test(value)
}

/** Parse a `traceparent` into its components, or throw a `TypeError`. */
export function parseTraceparent(value: string): TraceContext {
  if (!isTraceparent(value)) throw new TypeError(`telemetry: "${value}" is not a W3C traceparent`)
  const [, , traceId = "", spanId = "", flags = "00"] = TRACEPARENT.exec(value) ?? []
  return { traceparent: value, traceId, spanId, flags: Number.parseInt(flags, 16) }
}

/** Format a W3C `traceparent` from `traceId`, `spanId` and `flags`. */
export function formatTraceparent(traceId: string, spanId: string, flags: number): string {
  const flag = (flags & 0xff).toString(16).padStart(2, "0")
  const value = `00-${traceId}-${spanId}-${flag}`
  if (!isTraceparent(value)) throw new TypeError("telemetry: traceId, spanId or flags are not valid")
  return value
}

/** The trace id of a valid `traceparent`, or undefined when invalid. */
export function traceIdOf(traceparent: string): string | undefined {
  return isTraceparent(traceparent) ? TRACEPARENT.exec(traceparent)?.[2] : undefined
}

/** Mint a fresh root W3C `traceparent` (`00-<32hex>-<16hex>-01`). */
export function startTraceparent(): string {
  return `00-${nonZeroHex(16)}-${nonZeroHex(8)}-01`
}

/** Continue a valid W3C `traceparent` with a fresh child span id, preserving trace id and flags. */
export function continueTraceparent(parent: string): string {
  const parsed = parseTraceparent(parent)
  return formatTraceparent(parsed.traceId, nonZeroHex(8), parsed.flags)
}

/** Header map for a trace context (`traceparent` and optional `tracestate`); empty if `traceparent` is missing or invalid. */
export function traceHeaders(trace: { readonly traceparent?: string | undefined; readonly tracestate?: string | undefined }): Record<string, string> {
  if (!isTraceparent(trace.traceparent)) return {}
  return {
    traceparent: trace.traceparent,
    ...(isTracestate(trace.tracestate) ? { tracestate: trace.tracestate } : {}),
  }
}

const STRIPPED_EXTERNAL_HEADERS = ["traceparent", "tracestate", "baggage", "x-request-id"] as const

/** Strip first-party trace and correlation headers before calling an external service (decision 0053 §§12, 16). */
export function stripTraceHeaders(headers?: ConstructorParameters<typeof Headers>[0]): Headers {
  const result = new Headers(headers)
  for (const name of STRIPPED_EXTERNAL_HEADERS) result.delete(name)
  return result
}

function hostMatchesPattern(hostname: string, pattern: string): boolean {
  const host = hostname.toLowerCase()
  const rule = pattern.toLowerCase().trim()
  if (rule === "") return false
  if (rule.startsWith("*.")) {
    const suffix = rule.slice(2)
    return host.length > suffix.length + 1 && host.endsWith(`.${suffix}`)
  }
  return host === rule
}

function isBrickTarget(urlText: string, origins: readonly string[], hosts: readonly string[]): boolean {
  let parsed: URL
  try {
    parsed = new URL(urlText)
  } catch {
    return false
  }
  if (origins.some((origin) => {
    try {
      return new URL(origin).origin === parsed.origin
    } catch {
      return false
    }
  })) return true
  return hosts.some((pattern) => hostMatchesPattern(parsed.hostname, pattern))
}

/** Options for `createBrickFetch`. */
export interface BrickFetchOptions {
  /** Exact allowed first-party origins (such as `https://memory.example.test`). */
  readonly brickOrigins?: readonly string[] | undefined
  /** Allowed first-party hostnames or `*.domain` wildcards. */
  readonly brickHosts?: readonly string[] | undefined
  /** Underlying fetch implementation (default `globalThis.fetch`). */
  readonly fetch?: typeof fetch | undefined
}

/**
 * Wrap `fetch` so first-party brick calls carry `traceparent`/`tracestate` and calls to any external service strip
 * `traceparent`, `tracestate`, `baggage` and `x-request-id` (decision 0053 §§12, 16).
 */
export function createBrickFetch(
  trace: { readonly traceparent?: string | undefined; readonly tracestate?: string | undefined },
  options: BrickFetchOptions = {},
): typeof fetch {
  const transport = options.fetch ?? globalThis.fetch
  const origins = options.brickOrigins ?? []
  const hosts = options.brickHosts ?? []
  const activeTrace = traceHeaders(trace)

  return async (input, init) => {
    const urlText = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
    const incomingHeaders = new Headers(input instanceof Request ? input.headers : undefined)
    if (init?.headers !== undefined) {
      new Headers(init.headers).forEach((value, key) => incomingHeaders.set(key, value))
    }
    const headers = stripTraceHeaders(incomingHeaders)
    if (isBrickTarget(urlText, origins, hosts)) {
      if (activeTrace["traceparent"] !== undefined) headers.set("traceparent", activeTrace["traceparent"])
      if (activeTrace["tracestate"] !== undefined) headers.set("tracestate", activeTrace["tracestate"])
    }
    if (input instanceof Request) {
      return transport(new Request(input, { ...init, headers }))
    }
    return transport(input, { ...init, headers })
  }
}
