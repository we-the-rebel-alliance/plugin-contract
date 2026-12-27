/**
 * The digest form of an input with a `writeOnly: true` field. When the method's JSON Schema marks a field, under any
 * keyword, the whole input enters `input_digest` as one HMAC under the journal's own random key. Two copies of the kit
 * that share one journal object make the same digest.
 */
import { createHmac } from "node:crypto"

export const WRITE_ONLY_MARKER_PREFIX = "[writeOnly:hmac:"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function canonicalForHmac(value: unknown): string {
  if (value === null || value === undefined) return "null"
  if (typeof value === "boolean") return value ? "true" : "false"
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value) : "null"
  if (typeof value === "string") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => canonicalForHmac(item)).join(",")}]`
  if (typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>).sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalForHmac((value as Record<string, unknown>)[key])}`).join(",")}}`
  }
  return JSON.stringify(String(value))
}

function hmacMarker(value: unknown, key: Uint8Array): string {
  const tag = createHmac("sha256", key).update(canonicalForHmac(value), "utf8").digest("hex")
  return `${WRITE_ONLY_MARKER_PREFIX}${tag}]`
}

function marksWriteOnly(node: unknown, seen: Set<object>): boolean {
  if (typeof node !== "object" || node === null || seen.has(node)) return false
  seen.add(node)
  if (Array.isArray(node)) return node.some((item) => marksWriteOnly(item, seen))
  const record = node as Record<string, unknown>
  return record["writeOnly"] === true || Object.values(record).some((held) => marksWriteOnly(held, seen))
}

/** `value` itself when `schema` marks no field `writeOnly: true`; otherwise one HMAC marker for the whole value. */
export function redactWriteOnly(value: unknown, schema: unknown, key: Uint8Array): unknown {
  if (value === undefined || !isRecord(schema) || !marksWriteOnly(schema, new Set())) return value
  return hmacMarker(value, key)
}
