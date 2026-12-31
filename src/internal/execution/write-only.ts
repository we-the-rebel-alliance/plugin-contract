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
  else {
    for (const [key, held] of Object.entries(value as Record<string, unknown>)) {
      if (key !== "") out.add(key)
      collectLeaves(held, out, seen)
    }
  }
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

const ANNOTATION_KEYS = new Set(["$schema", "$id", "$comment", "title", "description", "default", "examples", "deprecated", "readOnly", "writeOnly", "$defs", "definitions"])
const KNOWN_BRANCH_KEYS = new Set([
  "$ref",
  "type",
  "const",
  "enum",
  "allOf",
  "anyOf",
  "oneOf",
  "properties",
  "required",
  "additionalProperties",
  "patternProperties",
  "minProperties",
  "maxProperties",
])

function typeMatches(type: unknown, value: unknown): boolean {
  const allowed = Array.isArray(type) ? type : [type]
  return allowed.some((entry) => {
    if (entry === "null") return value === null
    if (entry === "array") return Array.isArray(value)
    if (entry === "object") return isRecord(value)
    if (entry === "integer") return typeof value === "number" && Number.isInteger(value)
    if (entry === "number") return typeof value === "number" && Number.isFinite(value)
    return typeof value === entry
  })
}

type BranchState = "no" | "yes" | "unknown"

function branchState(root: Record<string, unknown>, schema: unknown, value: unknown, active = new Set<string>()): BranchState {
  if (schema === true) return "yes"
  if (schema === false) return "no"
  if (!isRecord(schema)) return "unknown"
  let state: BranchState = "yes"
  const merge = (next: BranchState): void => {
    if (next === "no") state = "no"
    else if (next === "unknown" && state !== "no") state = "unknown"
  }
  if (typeof schema["$ref"] === "string") {
    if (active.has(schema["$ref"])) return "unknown"
    const target = resolveRef(root, schema["$ref"])
    if (target === undefined) return "unknown"
    const next = new Set(active)
    next.add(schema["$ref"])
    merge(branchState(root, target, value, next))
  }
  if (schema["type"] !== undefined && !typeMatches(schema["type"], value)) return "no"
  if (schema["const"] !== undefined && !Object.is(schema["const"], value)) return "no"
  if (Array.isArray(schema["enum"]) && !schema["enum"].some((item) => Object.is(item, value))) return "no"
  for (const key of ["allOf"] as const) {
    const branches = schema[key]
    if (!Array.isArray(branches)) continue
    for (const branch of branches) merge(branchState(root, branch, value, new Set(active)))
  }
  for (const key of ["anyOf", "oneOf"] as const) {
    const branches = schema[key]
    if (!Array.isArray(branches)) continue
    const states = branches.map((branch) => branchState(root, branch, value, new Set(active)))
    if (states.includes("no") && states.every((entry) => entry === "no")) return "no"
    if (key === "anyOf") {
      if (states.includes("yes")) {
        // At least one fully evaluated branch matched.
      } else if (states.includes("unknown")) merge("unknown")
      else return "no"
    } else {
      const yes = states.filter((entry) => entry === "yes").length
      const unknown = states.includes("unknown")
      if (yes === 1 && !unknown) {
        // Exactly one fully evaluated branch matched.
      } else if (yes > 1) return "no"
      else merge("unknown")
    }
  }
  if (isRecord(value)) {
    if (Array.isArray(schema["required"])) {
      for (const key of schema["required"]) if (typeof key === "string" && !Object.hasOwn(value, key)) return "no"
    }
    const minProperties = schema["minProperties"]
    if (typeof minProperties === "number" && Object.keys(value).length < minProperties) return "no"
    const maxProperties = schema["maxProperties"]
    if (typeof maxProperties === "number" && Object.keys(value).length > maxProperties) return "no"
    const properties = isRecord(schema["properties"]) ? schema["properties"] : {}
    const patterns = isRecord(schema["patternProperties"]) ? schema["patternProperties"] : {}
    const matchedPatternKeys = new Map<string, Record<string, unknown>[]>()
    for (const [pattern, patternSchema] of Object.entries(patterns)) {
      if (!isRecord(patternSchema)) continue
      for (const key of Object.keys(value)) {
        try {
          if (new RegExp(pattern, "u").test(key)) {
            const list = matchedPatternKeys.get(key) ?? []
            list.push(patternSchema)
            matchedPatternKeys.set(key, list)
          }
        } catch {
          // Invalid patterns cannot match a key.
        }
      }
    }
    for (const [key, held] of Object.entries(value)) {
      if (isRecord(properties) && Object.hasOwn(properties, key)) merge(branchState(root, properties[key], held, new Set(active)))
      for (const patternSchema of matchedPatternKeys.get(key) ?? []) merge(branchState(root, patternSchema, held, new Set(active)))
      const covered = Object.hasOwn(properties, key) || matchedPatternKeys.has(key)
      if (!covered) {
        const additional = schema["additionalProperties"]
        if (additional === false) return "no"
        if (isRecord(additional)) merge(branchState(root, additional, held, new Set(active)))
      }
    }
  }
  for (const key of Object.keys(schema)) {
    if (KNOWN_BRANCH_KEYS.has(key) || ANNOTATION_KEYS.has(key)) continue
    merge("unknown")
  }
  return state
}

function selectNodesForValue(root: Record<string, unknown>, schema: unknown, value: unknown, refs = new Set<string>()): Record<string, unknown>[] {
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
    const allOf = node["allOf"]
    if (Array.isArray(allOf)) for (const branch of allOf) if (isRecord(branch)) visit(branch, new Set(active))
    for (const key of ["anyOf", "oneOf"] as const) {
      const branches = node[key]
      if (!Array.isArray(branches)) continue
      const states = branches.map((branch) => branchState(root, branch, value))
      const yes = states.filter((entry) => entry === "yes").length
      const proven = yes === 1 && states.every((entry) => entry === "yes" || entry === "no")
      // Grant a branch's exemptions only when it is the one fully proven branch and every other branch is
      // proven not to match. Unknown or multiple matching branches stay conservative without exemptions.
      if (proven) {
        const chosen = branches[states.indexOf("yes")]
        if (isRecord(chosen)) visit(chosen, new Set(active))
      }
    }
    if (isRecord(node["if"])) {
      const condition = branchState(root, node["if"], value)
      if (condition === "yes" && isRecord(node["then"])) visit(node["then"], new Set(active))
      else if (condition === "no" && isRecord(node["else"])) visit(node["else"], new Set(active))
    }
  }
  visit(schema, refs)
  return out
}

function schemaConstrainsScalar(nodes: readonly Record<string, unknown>[], value: unknown): boolean {
  for (const node of nodes) {
    if (node["const"] !== undefined && Object.is(node["const"], value)) return true
    if (Array.isArray(node["enum"]) && node["enum"].some((item) => Object.is(item, value))) return true
  }
  return false
}

function childSchemaNodes(root: Record<string, unknown>, nodes: readonly Record<string, unknown>[], key: string, value: unknown): Record<string, unknown>[] {
  const child: Record<string, unknown>[] = []
  for (const node of nodes) {
    const properties = node["properties"]
    if (isRecord(properties) && Object.hasOwn(properties, key)) child.push(...selectNodesForValue(root, properties[key], value))
    const patterns = node["patternProperties"]
    if (isRecord(patterns)) {
      for (const [pattern, schema] of Object.entries(patterns)) {
        try {
          if (new RegExp(pattern, "u").test(key)) child.push(...selectNodesForValue(root, schema, value))
        } catch {
          // Invalid patterns cannot match a key.
        }
      }
    }
  }
  if (child.length === 0) {
    for (const node of nodes) {
      const additional = node["additionalProperties"]
      if (isRecord(additional)) child.push(...selectNodesForValue(root, additional, value))
    }
  }
  return child
}

function arrayItemSchemaNodes(root: Record<string, unknown>, nodes: readonly Record<string, unknown>[], index: number, value: unknown): Record<string, unknown>[] {
  const child: Record<string, unknown>[] = []
  for (const node of nodes) {
    const prefix = Array.isArray(node["prefixItems"]) ? node["prefixItems"] : []
    if (prefix.length > 0 && index < prefix.length) {
      if (isRecord(prefix[index])) child.push(...selectNodesForValue(root, prefix[index], value))
    } else {
      const items = node["items"]
      if (Array.isArray(items)) {
        const tuple = index < items.length ? items[index] : node["additionalItems"]
        if (isRecord(tuple)) child.push(...selectNodesForValue(root, tuple, value))
      } else if (isRecord(items)) {
        child.push(...selectNodesForValue(root, items, value))
      }
    }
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

function privateEchoAt(root: Record<string, unknown>, value: unknown, schema: unknown, privateValues: readonly unknown[], nodes = selectNodesForValue(root, schema, value)): boolean {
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
    return value.some((item, index) => privateEchoAt(root, item, undefined, privateValues, arrayItemSchemaNodes(root, nodes, index, item)))
  }
  if (!isRecord(value)) return false
  const declared = declaredKeys(nodes)
  for (const [key, held] of Object.entries(value)) {
    if (!declared.has(key) && stringContainsPrivate(key, privateValues)) return true
    if (privateEchoAt(root, held, undefined, privateValues, childSchemaNodes(root, nodes, key, held))) return true
  }
  return false
}

/**
 * Whether a handler output leaks a private input value through an untrusted free-form string or computed key. Structural
 * keys declared by the output schema and values constrained by an applicable or universal enum or const are not treated
 * as echoes. Branch exemptions are granted only when the branch is proven applicable; conditions, boolean branches,
 * `contains` and other conditional schemas get no speculative exemptions. Nested objects and arrays are followed
 * structurally.
 */
export function privateEchoInOutput(value: unknown, schema: unknown, privateValues: readonly unknown[]): boolean {
  if (privateValues.length === 0) return false
  const root = isRecord(schema) ? schema : {}
  return privateEchoAt(root, value, schema, privateValues)
}
