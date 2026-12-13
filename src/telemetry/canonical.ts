/**
 * Canonical JSON for telemetry payloads and audit chain hashing (decision 0053 §§3, 10).
 *
 * Object keys are sorted by UTF-16 code unit, arrays keep their order, insignificant whitespace is omitted, and
 * non-JSON values (`undefined`, functions, `bigint`, non-finite numbers, class instances and cycles) are refused.
 */

/** Canonical JSON of `value`, matching the telemetry wire contract byte for byte. */
export function canonicalJson(value: unknown): string {
  return write(value, new Set())
}

function write(value: unknown, seen: Set<object>): string {
  if (value === null) return "null"
  switch (typeof value) {
    case "string":
      return JSON.stringify(value)
    case "boolean":
      return value ? "true" : "false"
    case "number":
      if (!Number.isFinite(value)) throw new TypeError(`telemetry: canonical JSON refuses non-finite number ${String(value)}`)
      return Object.is(value, -0) ? "0" : JSON.stringify(value)
    case "object":
      break
    default:
      throw new TypeError(`telemetry: canonical JSON refuses ${typeof value}`)
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new TypeError("telemetry: canonical JSON refuses cycles")
    seen.add(value)
    const items: string[] = []
    for (let index = 0; index < value.length; index += 1) {
      if (!(index in value)) throw new TypeError("telemetry: canonical JSON refuses sparse arrays")
      items.push(write(value[index], seen))
    }
    seen.delete(value)
    return `[${items.join(",")}]`
  }
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError("telemetry: canonical JSON refuses class instances")
  }
  if (seen.has(value)) throw new TypeError("telemetry: canonical JSON refuses cycles")
  seen.add(value)
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  const entries = keys.map((key) => `${JSON.stringify(key)}:${write(record[key], seen)}`)
  seen.delete(value)
  return `{${entries.join(",")}}`
}

/** Parse JSON text, or throw a `TypeError`. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new TypeError("telemetry: body is not valid JSON")
  }
}
