/**
 * Shared rules for a direct write method's opt-in caller operation id field.
 *
 * The manifest names the field, and the method's input schema (on the manifest when carried and on the handler always)
 * must declare it as an optional bounded non-empty string. Absent the field, a call stays keyless. A private field,
 * including one made private through a root-level mark, wrapper, variant or referenced schema, is refused.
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

function resolveRef(root: Record<string, unknown>, ref: string): Record<string, unknown> | undefined {
  if (!ref.startsWith("#/")) return undefined
  let current: unknown = root
  for (const part of ref.slice(2).split("/")) {
    const decoded = part.replaceAll("~1", "/").replaceAll("~0", "~")
    if (!plain(current) || !Object.hasOwn(current, decoded)) return undefined
    current = current[decoded]
  }
  return plain(current) ? current : undefined
}

function schemaChildren(node: Record<string, unknown>): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  for (const key of ["allOf", "anyOf", "oneOf"] as const) {
    const branches = node[key]
    if (!Array.isArray(branches)) continue
    for (const branch of branches) if (plain(branch)) out.push(branch)
  }
  for (const key of ["if", "then", "else"] as const) {
    const branch = node[key]
    if (plain(branch)) out.push(branch)
  }
  const dependent = node["dependentSchemas"]
  if (plain(dependent)) for (const branch of Object.values(dependent)) if (plain(branch)) out.push(branch)
  return out
}

/** The root-applicable schema nodes, following local refs and root wrappers without entering sibling properties. */
function rootSchemas(root: Record<string, unknown>, node: Record<string, unknown> = root, seen = new Set<string>()): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  const visit = (current: Record<string, unknown>): void => {
    out.push(current)
    if (typeof current["$ref"] === "string") {
      const target = resolveRef(root, current["$ref"])
      if (target !== undefined && !seen.has(current["$ref"])) {
        seen.add(current["$ref"])
        visit(target)
      }
    }
    for (const child of schemaChildren(current)) visit(child)
  }
  visit(node)
  return out
}

/** The schema nodes that apply to a property value, following refs and value variants. */
function propertySchemas(root: Record<string, unknown>, node: Record<string, unknown>, seen = new Set<string>()): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  const visit = (current: Record<string, unknown>): void => {
    out.push(current)
    if (typeof current["$ref"] === "string") {
      const target = resolveRef(root, current["$ref"])
      if (target !== undefined && !seen.has(current["$ref"])) {
        seen.add(current["$ref"])
        visit(target)
      }
    }
    for (const child of schemaChildren(current)) visit(child)
  }
  visit(node)
  return out
}

/** Whether any schema node reachable from this property subtree marks the value private. */
function schemaMarksPrivate(root: Record<string, unknown>, node: unknown, seenObjects = new Set<object>(), seenRefs = new Set<string>()): boolean {
  if (typeof node !== "object" || node === null) return false
  if (Array.isArray(node)) {
    if (seenObjects.has(node)) return false
    seenObjects.add(node)
    return node.some((item) => schemaMarksPrivate(root, item, seenObjects, seenRefs))
  }
  if (!plain(node)) return false
  if (node["writeOnly"] === true) return true
  if (seenObjects.has(node)) return false
  seenObjects.add(node)
  if (typeof node["$ref"] === "string") {
    const target = resolveRef(root, node["$ref"])
    if (target !== undefined && !seenRefs.has(node["$ref"])) {
      seenRefs.add(node["$ref"])
      if (schemaMarksPrivate(root, target, seenObjects, seenRefs)) return true
    }
  }
  for (const held of Object.values(node)) {
    if (schemaMarksPrivate(root, held, seenObjects, seenRefs)) return true
  }
  return false
}

function requiredField(node: Record<string, unknown>, field: string): boolean {
  if (Array.isArray(node["required"]) && node["required"].includes(field)) return true
  const dependent = node["dependentRequired"]
  if (plain(dependent) && Object.values(dependent).some((held) => Array.isArray(held) && held.includes(field))) return true
  const legacy = node["dependencies"]
  if (plain(legacy) && Object.values(legacy).some((held) => Array.isArray(held) && held.includes(field))) return true
  return false
}

/** Why `schema` does not declare `field` as an optional bounded non-empty string, or nothing. */
export function operationIdFieldSchemaProblem(schema: unknown, field: string): string | undefined {
  if (!plain(schema)) return "the input schema must be an object"
  const roots = rootSchemas(schema)
  for (const node of roots) {
    if (node["writeOnly"] === true) return "the input schema cannot be writeOnly while carrying a durable operation id"
    if (requiredField(node, field)) return `the input property "${field}" must be optional; remove it from required`
  }
  const properties: Record<string, unknown>[] = []
  for (const node of roots) {
    const declared = node["properties"]
    if (!plain(declared) || !Object.hasOwn(declared, field)) continue
    const property = declared[field]
    if (!plain(property)) return `the input property "${field}" must be a JSON Schema object`
    properties.push(property)
  }
  if (properties.length === 0) return `the input schema must declare the property "${field}"`
  for (const property of properties) {
    if (schemaMarksPrivate(schema, property)) return `the input property "${field}" cannot be private or writeOnly: a stable operation id is stored durably`
  }
  const nodes = properties.flatMap((property) => propertySchemas(schema, property))
  let sawString = false
  let minLength = 0
  let maxLength = Number.POSITIVE_INFINITY
  for (const node of nodes) {
    if (node["writeOnly"] === true) return `the input property "${field}" cannot be private or writeOnly: a stable operation id is stored durably`
    const type = node["type"]
    if (type !== undefined) {
      const allowed = Array.isArray(type) ? type : [type]
      if (allowed.length !== 1 || allowed[0] !== "string") return `the input property "${field}" must have type "string"`
      sawString = true
    }
    const min = node["minLength"]
    if (min !== undefined) {
      if (!(typeof min === "number" && Number.isInteger(min) && min >= 1)) return `the input property "${field}" must declare minLength at least 1`
      minLength = Math.max(minLength, min)
    }
    const max = node["maxLength"]
    if (max !== undefined) {
      if (!(typeof max === "number" && Number.isInteger(max) && max >= 1 && max <= OPERATION_ID_VALUE_MAX)) {
        return `the input property "${field}" must declare maxLength from 1 to ${OPERATION_ID_VALUE_MAX}`
      }
      maxLength = Math.min(maxLength, max)
    }
  }
  if (!sawString) return `the input property "${field}" must have type "string"`
  if (minLength < 1) return `the input property "${field}" must declare minLength at least 1`
  if (!Number.isFinite(maxLength)) return `the input property "${field}" must declare maxLength from ${minLength} to ${OPERATION_ID_VALUE_MAX}`
  if (maxLength < minLength) return `the input property "${field}" must declare maxLength from ${minLength} to ${OPERATION_ID_VALUE_MAX}`
  return undefined
}
