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

function resolveRef(root: Record<string, unknown>, ref: string): Record<string, unknown> | undefined {
  if (!ref.startsWith("#/")) return undefined
  let current: unknown = root
  for (const part of ref.slice(2).split("/")) {
    const decoded = part.replaceAll("~1", "/").replaceAll("~0", "~")
    if (!isRecord(current) || !Object.hasOwn(current, decoded)) return undefined
    current = current[decoded]
  }
  return isRecord(current) ? current : undefined
}

function collectLeaves(value: unknown, out: Set<unknown>, seen = new Set<object>()): void {
  if (value === null) return
  if (typeof value === "string") {
    if (value !== "") out.add(value)
    return
  }
  if (typeof value === "number") {
    if (Number.isFinite(value)) out.add(value)
    return
  }
  if (typeof value === "boolean") {
    out.add(value)
    return
  }
  if (typeof value !== "object") return
  if (seen.has(value)) return
  seen.add(value)
  if (Array.isArray(value)) for (const item of value) collectLeaves(item, out, seen)
  else for (const held of Object.values(value as Record<string, unknown>)) collectLeaves(held, out, seen)
}

/**
 * The scalar values at input paths whose schema marks them `writeOnly: true`, following local refs and value variants.
 * The register uses this to refuse a handler answer that repeats a private input value before it can be stored or replayed.
 */
export function writeOnlyInputValues(value: unknown, schema: unknown): unknown[] {
  if (!isRecord(schema) || !marksWriteOnly(schema, new Set())) return []
  const root = schema
  const out = new Set<unknown>()
  const activeValues = new Set<object>()
  const walk = (current: unknown, node: Record<string, unknown>, refs: Set<string>): void => {
    if (node["writeOnly"] === true) {
      collectLeaves(current, out)
      return
    }
    if (typeof node["$ref"] === "string") {
      const target = resolveRef(root, node["$ref"])
      if (target !== undefined && !refs.has(node["$ref"])) {
        const next = new Set(refs)
        next.add(node["$ref"])
        walk(current, target, next)
      }
    }
    for (const key of ["allOf", "anyOf", "oneOf"] as const) {
      const branches = node[key]
      if (!Array.isArray(branches)) continue
      for (const branch of branches) if (isRecord(branch)) walk(current, branch, new Set(refs))
    }
    if (typeof current !== "object" || current === null) return
    if (activeValues.has(current)) return
    activeValues.add(current)
    try {
      if (Array.isArray(current)) {
        const prefix = Array.isArray(node["prefixItems"]) ? node["prefixItems"] : []
        const tupleItems = Array.isArray(node["items"]) ? node["items"] : undefined
        const singleItems = isRecord(node["items"]) ? (node["items"] as Record<string, unknown>) : undefined
        const additionalItems = isRecord(node["additionalItems"]) ? (node["additionalItems"] as Record<string, unknown>) : undefined
        const contains = isRecord(node["contains"]) ? (node["contains"] as Record<string, unknown>) : undefined
        for (let index = 0; index < current.length; index += 1) {
          let itemSchema: Record<string, unknown> | undefined
          if (isRecord(prefix[index])) itemSchema = prefix[index] as Record<string, unknown>
          else if (tupleItems !== undefined) {
            const tuple = index < tupleItems.length ? tupleItems[index] : undefined
            if (isRecord(tuple)) itemSchema = tuple as Record<string, unknown>
            else if (additionalItems !== undefined) itemSchema = additionalItems
          } else if (singleItems !== undefined) itemSchema = singleItems
          if (itemSchema !== undefined) walk(current[index], itemSchema, new Set())
          if (contains !== undefined) walk(current[index], contains, new Set())
        }
      } else {
        const properties = isRecord(node["properties"]) ? (node["properties"] as Record<string, unknown>) : {}
        const patterns = isRecord(node["patternProperties"]) ? (node["patternProperties"] as Record<string, unknown>) : {}
        const additional = isRecord(node["additionalProperties"]) ? (node["additionalProperties"] as Record<string, unknown>) : undefined
        for (const [key, held] of Object.entries(current as Record<string, unknown>)) {
          const applicable: Record<string, unknown>[] = []
          if (Object.hasOwn(properties, key) && isRecord(properties[key])) applicable.push(properties[key] as Record<string, unknown>)
          for (const [pattern, patternSchema] of Object.entries(patterns)) {
            if (!isRecord(patternSchema)) continue
            try {
              if (new RegExp(pattern, "u").test(key)) applicable.push(patternSchema)
            } catch {
              // An invalid pattern cannot match a key; schema validation reports it elsewhere.
            }
          }
          if (applicable.length === 0 && additional !== undefined) applicable.push(additional)
          for (const child of applicable) walk(held, child, new Set())
        }
      }
    } finally {
      activeValues.delete(current)
    }
  }
  walk(value, root, new Set())
  return [...out]
}

function stringContainsPrivate(value: string, privateValues: readonly unknown[]): boolean {
  return privateValues.some((secret) => {
    if (typeof secret === "string") return secret !== "" && value.includes(secret)
    if (typeof secret === "number" || typeof secret === "boolean") return value.includes(String(secret))
    return false
  })
}

function scalarMatchesPrivate(value: unknown, privateValues: readonly unknown[]): boolean {
  return privateValues.some((secret) => typeof secret === typeof value && Object.is(secret, value))
}

function schemaNodesFor(root: Record<string, unknown>, schema: unknown, refs = new Set<string>()): Record<string, unknown>[] {
  if (!isRecord(schema)) return []
  const out: Record<string, unknown>[] = []
  const visit = (node: Record<string, unknown>, active: Set<string>): void => {
    out.push(node)
    if (typeof node["$ref"] === "string" && !active.has(node["$ref"])) {
      const target = resolveRef(root, node["$ref"])
      if (target !== undefined) {
        const next = new Set(active)
        next.add(node["$ref"])
        visit(target, next)
      }
    }
    for (const key of ["allOf", "anyOf", "oneOf"] as const) {
      const branches = node[key]
      if (!Array.isArray(branches)) continue
      for (const branch of branches) if (isRecord(branch)) visit(branch, new Set(active))
    }
    for (const key of ["if", "then", "else"] as const) {
      const branch = node[key]
      if (isRecord(branch)) visit(branch, new Set(active))
    }
  }
  visit(schema, refs)
  return out
}

function schemaConstrainsScalar(nodes: readonly Record<string, unknown>[], value: unknown): boolean {
  for (const node of nodes) {
    if (node["const"] !== undefined && Object.is(node["const"], value)) return true
    if (Array.isArray(node["enum"]) && node["enum"].some((item) => Object.is(item, value))) return true
    const type = node["type"]
    if (typeof value === "boolean" && (type === "boolean" || (Array.isArray(type) && type.includes("boolean")))) return true
    if (typeof value === "number" && (type === "number" || type === "integer" || (Array.isArray(type) && (type.includes("number") || type.includes("integer"))))) return true
  }
  return false
}

function childSchemaNodes(root: Record<string, unknown>, nodes: readonly Record<string, unknown>[], key: string): Record<string, unknown>[] {
  const child: Record<string, unknown>[] = []
  for (const node of nodes) {
    const properties = node["properties"]
    if (isRecord(properties) && Object.hasOwn(properties, key)) child.push(...schemaNodesFor(root, properties[key]))
    const patterns = node["patternProperties"]
    if (isRecord(patterns)) {
      for (const [pattern, schema] of Object.entries(patterns)) {
        try {
          if (new RegExp(pattern, "u").test(key)) child.push(...schemaNodesFor(root, schema))
        } catch {
          // Invalid patterns cannot match a key.
        }
      }
    }
  }
  if (child.length === 0) {
    for (const node of nodes) {
      const additional = node["additionalProperties"]
      if (isRecord(additional)) child.push(...schemaNodesFor(root, additional))
    }
  }
  return child
}

function arrayItemSchemaNodes(root: Record<string, unknown>, nodes: readonly Record<string, unknown>[], index: number): Record<string, unknown>[] {
  const child: Record<string, unknown>[] = []
  for (const node of nodes) {
    const prefix = Array.isArray(node["prefixItems"]) ? node["prefixItems"] : []
    if (isRecord(prefix[index])) child.push(...schemaNodesFor(root, prefix[index]))
    const items = node["items"]
    if (Array.isArray(items)) {
      const tuple = index < items.length ? items[index] : node["additionalItems"]
      if (isRecord(tuple)) child.push(...schemaNodesFor(root, tuple))
    } else if (isRecord(items)) {
      child.push(...schemaNodesFor(root, items))
    }
    if (isRecord(node["contains"])) child.push(...schemaNodesFor(root, node["contains"]))
  }
  return child
}

function declaredKeys(nodes: readonly Record<string, unknown>[]): Set<string> {
  const keys = new Set<string>()
  for (const node of nodes) {
    const properties = node["properties"]
    if (isRecord(properties)) for (const key of Object.keys(properties)) keys.add(key)
  }
  return keys
}

function privateEchoAt(root: Record<string, unknown>, value: unknown, schema: unknown, privateValues: readonly unknown[], nodes = schemaNodesFor(root, schema)): boolean {
  if (privateValues.length === 0 || value === null || value === undefined) return false
  if (typeof value === "string") {
    if (schemaConstrainsScalar(nodes, value)) return false
    return stringContainsPrivate(value, privateValues)
  }
  if (typeof value === "number" || typeof value === "boolean") {
    if (nodes.length > 0 && schemaConstrainsScalar(nodes, value)) return false
    return scalarMatchesPrivate(value, privateValues)
  }
  if (Array.isArray(value)) {
    return value.some((item, index) => privateEchoAt(root, item, undefined, privateValues, arrayItemSchemaNodes(root, nodes, index)))
  }
  if (!isRecord(value)) return false
  const declared = declaredKeys(nodes)
  for (const [key, held] of Object.entries(value)) {
    if (!declared.has(key) && stringContainsPrivate(key, privateValues)) return true
    if (privateEchoAt(root, held, undefined, privateValues, childSchemaNodes(root, nodes, key))) return true
  }
  return false
}

/**
 * Whether a handler output leaks a private input value through an untrusted free-form string or computed key. Structural
 * keys declared by the output schema and scalar values constrained by the schema (enum, const or declared primitive
 * type) are not treated as echoes; nested objects and arrays are followed structurally.
 */
export function privateEchoInOutput(value: unknown, schema: unknown, privateValues: readonly unknown[]): boolean {
  if (privateValues.length === 0) return false
  const root = isRecord(schema) ? schema : {}
  return privateEchoAt(root, value, schema, privateValues)
}
