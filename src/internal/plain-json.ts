/**
 * Plain JSON validation for durable binding context: an object with ordinary JSON values only, never a Promise,
 * Date, class instance, cycle, undefined, symbol, bigint or non-finite number.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function jsonValueProblem(value: unknown, seen: Set<object>): string | undefined {
  if (value === null) return undefined
  if (typeof value === "string" || typeof value === "boolean") return undefined
  if (typeof value === "number") return Number.isFinite(value) ? undefined : "must not contain a non-finite number"
  if (typeof value === "undefined") return "must not contain undefined values"
  if (typeof value !== "object") return `must contain only JSON values, not ${typeof value}`
  if (seen.has(value)) return "must not contain a cycle"
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) return "must contain only plain arrays"
    if (Object.getOwnPropertySymbols(value).length > 0) return "must not contain symbol keys"
    seen.add(value)
    try {
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.hasOwn(value, index)) return "must not contain sparse arrays"
        const problem = jsonValueProblem(value[index], seen)
        if (problem !== undefined) return problem
      }
    } finally {
      seen.delete(value)
    }
    return undefined
  }
  if (!isPlainObject(value)) return "must contain only plain JSON objects and arrays"
  if (Object.getOwnPropertySymbols(value).length > 0) return "must not contain symbol keys"
  seen.add(value)
  try {
    for (const held of Object.values(value)) {
      const problem = jsonValueProblem(held, seen)
      if (problem !== undefined) return problem
    }
  } finally {
    seen.delete(value)
  }
  return undefined
}

/** Why `value` is not a plain JSON object, or nothing. */
export function bindingContextProblem(value: unknown): string | undefined {
  if (!isPlainObject(value)) return "must be a plain JSON object"
  try {
    return jsonValueProblem(value, new Set())
  } catch {
    return "must be readable plain JSON"
  }
}
