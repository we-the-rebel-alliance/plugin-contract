/**
 * Contract rules from `telemetry/contract/rules/contract-rules.v1.json` (decision 0053 §§6, 7, 13):
 * scrub, reduced-lane enforcement, and collector-address validation. Pure functions with zero I/O or DNS calls.
 */
import { isIPv4, isIPv6 } from "node:net"
import { canonicalJson } from "./canonical.ts"

/** Machine-readable contract rules matching `telemetry/contract/rules/contract-rules.v1.json`. */
export interface ContractRules {
  readonly version: 1
  readonly scrub: {
    readonly denied_keys: readonly string[]
    readonly denied_suffix: string
    readonly raw_id_patterns: readonly string[]
    readonly alias_subjects: Readonly<Record<string, string>>
    readonly correlation_keys: readonly string[]
    readonly stripped_span_attributes: readonly string[]
    readonly stripped_span_prefixes: readonly string[]
    readonly allowed_resource_attributes: readonly string[]
    readonly redacted_placeholder: string
  }
  readonly reduced: {
    readonly max_body_bytes: number
    readonly max_depth: number
    readonly max_members: number
    readonly max_array_items: number
    readonly key_pattern: string
    readonly scalar_pattern: string
    readonly max_digit_part_length: number
    readonly max_part_length: number
    readonly redacted_placeholder: string
  }
  readonly collector_address: {
    readonly allowed_schemes: readonly string[]
    readonly metadata_ips: readonly string[]
    readonly link_local_cidrs: readonly string[]
    readonly private_cidrs: readonly string[]
    readonly disallowed_cidrs: readonly string[]
    readonly loopback_hosts: readonly string[]
  }
}

export const CONTRACT_RULES: ContractRules = Object.freeze({
  version: 1,
  scrub: Object.freeze({
    denied_keys: Object.freeze([
      "account",
      "account_id",
      "acct",
      "person",
      "user",
      "user_id",
      "end_user",
      "payer",
      "org",
      "org_id",
      "organisation_id",
      "organization_id",
      "tenant",
      "tenant_id",
      "workspace_id",
      "key_id",
      "host",
      "host_id",
      "email",
      "name",
      "ip",
      "user_agent",
    ]),
    denied_suffix: "_id",
    raw_id_patterns: Object.freeze(["^[a-z]{2,8}_[0-9A-Za-z]{16,}$"]),
    alias_subjects: Object.freeze({
      agent_id: "agent_p",
      session_id: "session_p",
      device_id: "device_p",
    }),
    correlation_keys: Object.freeze(["request_id", "trace_id", "span_id", "audit_id"]),
    stripped_span_attributes: Object.freeze([
      "gen_ai.prompt",
      "gen_ai.completion",
      "gen_ai.request.messages",
      "gen_ai.response.text",
      "gen_ai.input.messages",
      "gen_ai.output.messages",
      "gen_ai.system_instructions",
      "gen_ai.tool.call.arguments",
      "gen_ai.tool.call.result",
      "url.full",
      "url.query",
      "http.url",
      "http.target",
      "client.address",
      "net.peer.ip",
      "network.peer.address",
      "user_agent.original",
      "http.user_agent",
    ]),
    stripped_span_prefixes: Object.freeze(["gen_ai.prompt.", "gen_ai.completion."]),
    allowed_resource_attributes: Object.freeze([
      "service.name",
      "service.version",
      "service.namespace",
      "service.instance.id",
      "deployment.environment.name",
      "deployment.environment",
      "telemetry.sdk.name",
      "telemetry.sdk.version",
      "telemetry.sdk.language",
    ]),
    redacted_placeholder: "[redacted]",
  }),
  reduced: Object.freeze({
    max_body_bytes: 16384,
    max_depth: 3,
    max_members: 64,
    max_array_items: 16,
    key_pattern: "^[a-z][a-z0-9_]{0,47}$",
    scalar_pattern: "^[a-z0-9][a-z0-9_.-]{0,47}$",
    max_digit_part_length: 12,
    max_part_length: 16,
    redacted_placeholder: "[redacted]",
  }),
  collector_address: Object.freeze({
    allowed_schemes: Object.freeze(["http", "https"]),
    metadata_ips: Object.freeze(["169.254.169.254", "169.254.170.2", "100.100.100.200", "fd00:ec2::254"]),
    link_local_cidrs: Object.freeze(["169.254.0.0/16", "fe80::/10"]),
    private_cidrs: Object.freeze(["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "fc00::/7"]),
    disallowed_cidrs: Object.freeze(["0.0.0.0/8", "224.0.0.0/4", "240.0.0.0/4", "::/128", "ff00::/8"]),
    loopback_hosts: Object.freeze(["localhost", "127.0.0.1", "::1"]),
  }),
})

const DENIED_KEYS = new Set(CONTRACT_RULES.scrub.denied_keys)
const CORRELATION_KEYS = new Set(CONTRACT_RULES.scrub.correlation_keys)
const ALIAS_SUBJECTS = CONTRACT_RULES.scrub.alias_subjects
const DEFAULT_RAW_ID_REGEXES = CONTRACT_RULES.scrub.raw_id_patterns.map((pattern) => new RegExp(pattern, "u"))
const REDUCED_KEY_RE = new RegExp(CONTRACT_RULES.reduced.key_pattern, "u")
const REDUCED_SCALAR_RE = new RegExp(CONTRACT_RULES.reduced.scalar_pattern, "u")
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu

/** Normalise a key by replacing dots with underscores and lowercasing (decision 0053 §7). */
export function normaliseScrubKey(key: string): string {
  return key.replaceAll(".", "_").toLowerCase()
}

/** True when `key` is a correlation key exempted from denied-key and raw-id stripping. */
export function isCorrelationKey(key: string): boolean {
  return CORRELATION_KEYS.has(normaliseScrubKey(key))
}

/** True when `key` is denied under decision 0053 §7 (after dot-to-underscore normalisation). */
export function isDeniedKey(key: string, rules: ContractRules = CONTRACT_RULES): boolean {
  const norm = normaliseScrubKey(key)
  if (rules.scrub.correlation_keys.includes(norm)) return false
  if (norm in rules.scrub.alias_subjects) return false
  if (rules.scrub.denied_keys.includes(norm)) return true
  if (rules.scrub.denied_suffix !== "" && norm.endsWith(rules.scrub.denied_suffix)) return true
  return false
}

/** True when `value` matches a raw-id pattern from decision 0053 §7. */
export function isRawIdValue(value: string, extraPatterns: readonly string[] = []): boolean {
  for (const re of DEFAULT_RAW_ID_REGEXES) if (re.test(value)) return true
  for (const raw of extraPatterns) if (new RegExp(raw, "u").test(value)) return true
  return false
}

/** Scrub a record body before durable write (decision 0053 §7). */
export function scrubRecordValue(
  value: unknown,
  options: { readonly keyedPointers?: ReadonlySet<string> | undefined; readonly extraRawIdPatterns?: readonly string[] | undefined } = {},
): unknown {
  const keyed = options.keyedPointers ?? new Set<string>()
  const extra = options.extraRawIdPatterns ?? []
  const escapePointer = (segment: string) => segment.replaceAll("~", "~0").replaceAll("/", "~1")

  function walk(node: unknown, pointer: string, keyName: string | undefined): unknown {
    if (node === null || typeof node === "boolean" || typeof node === "number") return node
    if (typeof node === "string") {
      if (keyed.has(pointer)) return node
      if (keyName !== undefined && isCorrelationKey(keyName)) return node
      if (isRawIdValue(node, extra)) return CONTRACT_RULES.scrub.redacted_placeholder
      return node
    }
    if (Array.isArray(node)) return node.map((item, idx) => walk(item, `${pointer}/${idx}`, undefined))
    if (typeof node === "object") {
      const out: Record<string, unknown> = {}
      for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
        const childPointer = `${pointer}/${escapePointer(key)}`
        if (keyed.has(childPointer)) {
          out[key] = val
          continue
        }
        if (isDeniedKey(key)) continue
        out[key] = walk(val, childPointer, key)
      }
      return out
    }
    return node
  }

  return walk(value, "", undefined)
}

/** True when `value` is shaped like an identifier under decision 0053 §6. */
export function isIdentifierShaped(value: string, extraRawIdPatterns: readonly string[] = []): boolean {
  if (UUID_RE.test(value)) return true
  if (isIPv4(value) || isIPv6(value)) return true
  if (isRawIdValue(value, extraRawIdPatterns)) return true
  for (const part of value.split(/[_.-]/u)) {
    if (part.length > CONTRACT_RULES.reduced.max_part_length) return true
    if (part.length >= CONTRACT_RULES.reduced.max_digit_part_length && /[0-9]/u.test(part)) return true
  }
  return false
}

export type ReducedResult =
  | { readonly disposition: "reduced"; readonly body: Record<string, unknown> }
  | { readonly disposition: "quarantined"; readonly reason: string }

/** Reduce an uncatalogued service/host event body under decision 0053 §6. */
export function reduceUnknownBody(
  rawBody: unknown,
  options: { readonly extraRawIdPatterns?: readonly string[] | undefined; readonly rawByteLength?: number | undefined } = {},
): ReducedResult {
  if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
    return { disposition: "quarantined", reason: "reduced_non_object" }
  }
  let byteLength: number
  if (options.rawByteLength !== undefined) {
    byteLength = options.rawByteLength
  } else {
    try {
      byteLength = Buffer.byteLength(canonicalJson(rawBody), "utf8")
    } catch {
      return { disposition: "quarantined", reason: "reduced_non_json" }
    }
  }
  if (byteLength > CONTRACT_RULES.reduced.max_body_bytes) {
    return { disposition: "quarantined", reason: "reduced_body_too_large" }
  }
  const extra = options.extraRawIdPatterns ?? []
  let memberCount = 0

  const reduceScalar = (value: string): string =>
    !REDUCED_SCALAR_RE.test(value) || isIdentifierShaped(value, extra) ? CONTRACT_RULES.reduced.redacted_placeholder : value

  function reduceValue(value: unknown, depth: number): { keep: boolean; value: unknown } {
    if (value === null || typeof value === "boolean") return { keep: true, value }
    if (typeof value === "number") return Number.isFinite(value) ? { keep: true, value } : { keep: false, value: undefined }
    if (typeof value === "string") return { keep: true, value: reduceScalar(value) }
    if (depth >= CONTRACT_RULES.reduced.max_depth) return { keep: false, value: undefined }
    if (Array.isArray(value)) {
      const items: unknown[] = []
      const limit = Math.min(value.length, CONTRACT_RULES.reduced.max_array_items)
      for (let i = 0; i < limit; i += 1) {
        const reduced = reduceValue(value[i], depth + 1)
        if (reduced.keep) items.push(reduced.value)
      }
      return { keep: true, value: items }
    }
    if (typeof value === "object") {
      const out: Record<string, unknown> = {}
      for (const key of Object.keys(value as Record<string, unknown>).sort()) {
        if (!REDUCED_KEY_RE.test(key)) continue
        const norm = normaliseScrubKey(key)
        if (!CORRELATION_KEYS.has(norm) && (DENIED_KEYS.has(norm) || norm in ALIAS_SUBJECTS || norm.endsWith(CONTRACT_RULES.scrub.denied_suffix))) {
          continue
        }
        if (memberCount >= CONTRACT_RULES.reduced.max_members) break
        const reduced = reduceValue((value as Record<string, unknown>)[key], depth + 1)
        if (!reduced.keep) continue
        memberCount += 1
        out[key] = reduced.value
      }
      return { keep: true, value: out }
    }
    return { keep: false, value: undefined }
  }

  const root = reduceValue(rawBody, 0)
  return { disposition: "reduced", body: (root.value as Record<string, unknown>) ?? {} }
}

export type AddressResult =
  | { readonly ok: true; readonly category: "loopback" | "private" | "public" }
  | { readonly ok: false; readonly reason: string }

function parseIpv4Int(ip: string): number | undefined {
  if (!isIPv4(ip)) return undefined
  const parts = ip.split(".").map(Number)
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return undefined
  return (((parts[0] ?? 0) << 24) | ((parts[1] ?? 0) << 16) | ((parts[2] ?? 0) << 8) | (parts[3] ?? 0)) >>> 0
}

function parseIpv6Bytes(raw: string): Uint8Array | undefined {
  const ip = raw.startsWith("[") && raw.endsWith("]") ? raw.slice(1, -1) : raw
  const zoneIdx = ip.indexOf("%")
  const clean = zoneIdx >= 0 ? ip.slice(0, zoneIdx) : ip
  if (!isIPv6(clean)) return undefined
  const halves = clean.split("::")
  if (halves.length > 2) return undefined
  const expandPart = (part: string): number[] | undefined => {
    if (part === "") return []
    const tokens = part.split(":")
    const groups: number[] = []
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i] ?? ""
      if (tok.includes(".")) {
        if (i !== tokens.length - 1) return undefined
        const v4 = parseIpv4Int(tok)
        if (v4 === undefined) return undefined
        groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff)
      } else {
        const val = Number.parseInt(tok, 16)
        if (Number.isNaN(val) || val < 0 || val > 0xffff) return undefined
        groups.push(val)
      }
    }
    return groups
  }
  const left = expandPart(halves[0] ?? "")
  if (left === undefined) return undefined
  const right = halves.length === 2 ? expandPart(halves[1] ?? "") : []
  if (right === undefined) return undefined
  const missing = 8 - (left.length + right.length)
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 0)) return undefined
  const groups = [...left, ...new Array<number>(missing).fill(0), ...right]
  const bytes = new Uint8Array(16)
  for (let i = 0; i < 8; i += 1) {
    const g = groups[i] ?? 0
    bytes[i * 2] = (g >>> 8) & 0xff
    bytes[i * 2 + 1] = g & 0xff
  }
  return bytes
}

function ipv4FromMappedIpv6(bytes: Uint8Array): string | undefined {
  for (let i = 0; i < 10; i += 1) if (bytes[i] !== 0) return undefined
  if (bytes[10] === 0xff && bytes[11] === 0xff) return `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`
  return undefined
}

function ipv4InCidr(ipInt: number, cidr: string): boolean {
  const [net, prefixText] = cidr.split("/")
  const netInt = net ? parseIpv4Int(net) : undefined
  const prefix = Number(prefixText)
  if (netInt === undefined || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  return (ipInt & mask) === (netInt & mask)
}

function ipv6InCidr(bytes: Uint8Array, cidr: string): boolean {
  const [net, prefixText] = cidr.split("/")
  const netBytes = net ? parseIpv6Bytes(net) : undefined
  const prefix = Number(prefixText)
  if (netBytes === undefined || !Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false
  const fullBytes = Math.floor(prefix / 8)
  for (let i = 0; i < fullBytes; i += 1) if (bytes[i] !== netBytes[i]) return false
  const remBits = prefix % 8
  if (remBits > 0) {
    const mask = (0xff << (8 - remBits)) & 0xff
    if (((bytes[fullBytes] ?? 0) & mask) !== ((netBytes[fullBytes] ?? 0) & mask)) return false
  }
  return true
}

function canonicalIpv6(bytes: Uint8Array): string {
  const groups: string[] = []
  for (let i = 0; i < 16; i += 2) groups.push((((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0)).toString(16))
  return groups.join(":")
}

const METADATA_V4 = new Set(CONTRACT_RULES.collector_address.metadata_ips.filter((ip) => isIPv4(ip)))
const METADATA_V6_CANONICAL = new Set(
  CONTRACT_RULES.collector_address.metadata_ips
    .filter((ip) => isIPv6(ip))
    .map((ip) => {
      const bytes = parseIpv6Bytes(ip)
      return bytes ? canonicalIpv6(bytes) : ip
    }),
)

function classifyIp(ipText: string, options: { readonly allowPrivate: boolean; readonly scheme: "http" | "https"; readonly allowLoopback: boolean }): AddressResult {
  let candidate = ipText.trim()
  if (candidate.startsWith("[") && candidate.endsWith("]")) candidate = candidate.slice(1, -1)
  const v6Bytes = parseIpv6Bytes(candidate)
  if (v6Bytes !== undefined) {
    const mappedV4 = ipv4FromMappedIpv6(v6Bytes)
    if (mappedV4 !== undefined) return classifyIp(mappedV4, options)
    if (METADATA_V6_CANONICAL.has(canonicalIpv6(v6Bytes))) return { ok: false, reason: "metadata_ip_refused" }
    if (CONTRACT_RULES.collector_address.link_local_cidrs.some((c) => c.includes(":") && ipv6InCidr(v6Bytes, c))) return { ok: false, reason: "link_local_refused" }
    if (ipv6InCidr(v6Bytes, "::1/128")) return options.allowLoopback ? { ok: true, category: "loopback" } : { ok: false, reason: "non_localhost_loopback_refused" }
    if (CONTRACT_RULES.collector_address.disallowed_cidrs.some((c) => c.includes(":") && ipv6InCidr(v6Bytes, c))) return { ok: false, reason: "non_public_address_refused" }
    if (CONTRACT_RULES.collector_address.private_cidrs.some((c) => c.includes(":") && ipv6InCidr(v6Bytes, c))) {
      return options.allowPrivate ? { ok: true, category: "private" } : { ok: false, reason: "private_address_requires_TELEMETRY_OTLP_ALLOW_PRIVATE" }
    }
    return options.scheme === "https" ? { ok: true, category: "public" } : { ok: false, reason: "public_http_refused" }
  }
  const v4 = parseIpv4Int(candidate)
  if (v4 === undefined) return { ok: false, reason: "invalid_ip" }
  if (METADATA_V4.has(candidate)) return { ok: false, reason: "metadata_ip_refused" }
  if (CONTRACT_RULES.collector_address.link_local_cidrs.some((c) => !c.includes(":") && ipv4InCidr(v4, c))) return { ok: false, reason: "link_local_refused" }
  if (ipv4InCidr(v4, "127.0.0.0/8")) return options.allowLoopback ? { ok: true, category: "loopback" } : { ok: false, reason: "non_localhost_loopback_refused" }
  if (CONTRACT_RULES.collector_address.disallowed_cidrs.some((c) => !c.includes(":") && ipv4InCidr(v4, c))) return { ok: false, reason: "non_public_address_refused" }
  if (CONTRACT_RULES.collector_address.private_cidrs.some((c) => !c.includes(":") && ipv4InCidr(v4, c))) {
    return options.allowPrivate ? { ok: true, category: "private" } : { ok: false, reason: "private_address_requires_TELEMETRY_OTLP_ALLOW_PRIVATE" }
  }
  return options.scheme === "https" ? { ok: true, category: "public" } : { ok: false, reason: "public_http_refused" }
}

/** Validate a collector endpoint against decision 0053 §13. */
export function validateCollectorAddress(
  rawUrl: string,
  options: { readonly allowPrivate?: boolean | undefined; readonly resolvedIps?: readonly string[] | undefined } = {},
): AddressResult {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return { ok: false, reason: "invalid_url" }
  }
  const scheme = parsed.protocol.slice(0, -1).toLowerCase()
  if (!CONTRACT_RULES.collector_address.allowed_schemes.includes(scheme)) return { ok: false, reason: "disallowed_scheme" }
  if (parsed.username !== "" || parsed.password !== "") return { ok: false, reason: "userinfo_refused" }
  if (parsed.hostname === "") return { ok: false, reason: "missing_host" }
  const allowPrivate = options.allowPrivate ?? false
  const hostLower = parsed.hostname.toLowerCase()
  const bareHost = hostLower.startsWith("[") && hostLower.endsWith("]") ? hostLower.slice(1, -1) : hostLower
  if (isIPv4(bareHost) || isIPv6(bareHost)) {
    return classifyIp(bareHost, { allowPrivate, scheme: scheme as "http" | "https", allowLoopback: true })
  }
  const isLocalhost = hostLower === "localhost"
  if (options.resolvedIps !== undefined) {
    if (options.resolvedIps.length === 0) return { ok: false, reason: "no_resolved_addresses" }
    let lastCategory: "loopback" | "private" | "public" = "public"
    for (const ip of options.resolvedIps) {
      const verdict = classifyIp(ip, { allowPrivate, scheme: scheme as "http" | "https", allowLoopback: isLocalhost })
      if (!verdict.ok) return verdict
      if (isLocalhost && verdict.category !== "loopback") return { ok: false, reason: "localhost_non_loopback_refused" }
      lastCategory = verdict.category
    }
    return { ok: true, category: lastCategory }
  }
  if (isLocalhost) return { ok: true, category: "loopback" }
  if (scheme === "http" && !allowPrivate) return { ok: false, reason: "plain_http_requires_TELEMETRY_OTLP_ALLOW_PRIVATE" }
  return { ok: true, category: scheme === "http" ? "private" : "public" }
}
