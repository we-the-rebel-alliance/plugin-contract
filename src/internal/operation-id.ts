/**
 * Shared rules for a direct write method's opt-in caller operation id field.
 *
 * The manifest names the field, and the method's input schema (on the manifest when carried and on the handler always)
 * must declare it as a bounded non-empty string. Absent the field, a call stays keyless.
 */
const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/
export const OPERATION_ID_FIELD_MAX = 64
export const OPERATION_ID_VALUE_MAX = 320

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** Why the field name itself is unusable, or nothing. */
export function operationIdFieldNameProblem(value: unknown): string | undefined {
  if (typeof value !== "string" || !FIELD_NAME.test(value)) {
    return `must be a field name of letters, digits or underscores, at most ${OPERATION_ID_FIELD_MAX} characters`
  }
  if (value === "account" || value === "intent") return `must not name the register's ${value} selector`
  return undefined
}

/** Why `schema` does not declare `field` as a bounded non-empty string, or nothing. */
export function operationIdFieldSchemaProblem(schema: unknown, field: string): string | undefined {
  if (!plain(schema)) return "the input schema must be an object"
  const properties = schema["properties"]
  if (!plain(properties) || !Object.hasOwn(properties, field)) return `the input schema must declare the property "${field}"`
  const property = properties[field]
  if (!plain(property)) return `the input property "${field}" must be a JSON Schema object`
  if (property["writeOnly"] === true) return `the input property "${field}" cannot be writeOnly: a stable operation id is stored durably`
  if (property["type"] !== "string") return `the input property "${field}" must have type "string"`
  const min = property["minLength"]
  const max = property["maxLength"]
  if (!(typeof min === "number" && Number.isInteger(min) && min >= 1)) return `the input property "${field}" must declare minLength at least 1`
  if (!(typeof max === "number" && Number.isInteger(max) && max >= min && max <= OPERATION_ID_VALUE_MAX)) {
    return `the input property "${field}" must declare maxLength from ${min} to ${OPERATION_ID_VALUE_MAX}`
  }
  return undefined
}
