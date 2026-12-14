/**
 * Validate one telemetry event against a catalogue (decision 0053 §§3, 5, 9, 10, 16).
 *
 * Checks:
 * - the CloudEvents 1.0 envelope (`TELEMETRY_EVENT_SCHEMA`), including `<name>@<version>`, RFC 3339 time, plain subjects and W3C trace context;
 * - membership in the supplied catalogue (defaulting to `CONTRACT_CATALOGUES`: `plugin.*`, `account.*`, `core.*`);
 * - dedicated strict schemas for `audit.record@1` (including SHA-256 hash) and `cost.line@2` (18 fields);
 * - declared field types, required call/account fields, and rejection of undeclared fields;
 * - secret screening across `id`, `source`, `subjects` and `data`, naming only paths and kinds, never secret values.
 */
import type { Checked } from "../internal/checked.ts"
import { secretKinds } from "../internal/secrets.ts"
import { validateAuditRecord } from "./audit.ts"
import { validateCostLine } from "./cost-line.ts"
import {
  catalogueEvent,
  CONTRACT_CATALOGUES,
  type BrickCatalogueEvent,
  type BrickCatalogueField,
  type TelemetryCatalogue,
  type TelemetryEvent,
  type TelemetryFieldType,
} from "./definition.ts"
import { TELEMETRY_EVENT_SCHEMA } from "./schema.ts"

const SECRET_NAME =
  /^(?:(?:api|access|secret|private|signing|session)[_-]?key|apikey|secret|client[_-]?secret|password|passwd|passphrase|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer|authorization|cookie|set[_-]?cookie|credentials?|private[_-]?key)$/i

const REQUIRED_FIELDS: Readonly<Record<string, readonly string[]>> = {
  "plugin.read@1": ["method", "method_class", "effect", "account", "consumer", "allowed_by", "outcome", "duration_ms", "count"],
  "plugin.plan@1": ["method", "method_class", "effect", "account", "consumer", "allowed_by", "outcome", "duration_ms"],
  "plugin.commit@1": ["method", "method_class", "effect", "account", "consumer", "allowed_by", "outcome", "duration_ms"],
  "plugin.refused@1": ["method", "method_class", "effect", "account", "consumer", "allowed_by", "outcome", "duration_ms"],
  "account.signed_in@1": ["account", "state"],
  "account.signed_out@1": ["account", "state"],
  "account.needs_sign_in@1": ["account", "state"],
}

function matchesJsonType(value: unknown, expected: TelemetryFieldType): boolean {
  switch (expected) {
    case "string":
      return typeof value === "string"
    case "number":
      return typeof value === "number" && Number.isFinite(value)
    case "boolean":
      return typeof value === "boolean"
    case "array":
      return Array.isArray(value)
    case "object":
      return typeof value === "object" && value !== null && !Array.isArray(value)
  }
}

function escapePointer(segment: string): string {
  return segment.replaceAll("~", "~0").replaceAll("/", "~1")
}

function validateDeclaredFields(data: Readonly<Record<string, unknown>>, declared: BrickCatalogueEvent, problems: string[]): void {
  const required = REQUIRED_FIELDS[declared.type] ?? []
  for (const fieldName of required) {
    if (!Object.hasOwn(data, fieldName) || data[fieldName] === undefined) {
      problems.push(`data.${fieldName}: is missing, and ${declared.type} requires it`)
    }
  }

  const byPointer = new Map<string, BrickCatalogueField>()
  const hasChildren = new Set<string>()
  for (const field of declared.fields) {
    byPointer.set(field.pointer, field)
    const parts = field.pointer.slice(1).split("/")
    let prefix = ""
    hasChildren.add("")
    for (let i = 0; i < parts.length - 1; i += 1) {
      prefix += `/${parts[i]}`
      hasChildren.add(prefix)
    }
  }

  function walk(node: unknown, pointer: string, dotPath: string): void {
    if (pointer !== "") {
      const field = byPointer.get(pointer)
      if (field === undefined) {
        if (!hasChildren.has(pointer)) {
          problems.push(`${dotPath}: is not declared in ${declared.type}`)
          return
        }
        if (typeof node !== "object" || node === null || Array.isArray(node)) {
          problems.push(`${dotPath}: must be an object`)
          return
        }
      } else {
        const isRequired = (REQUIRED_FIELDS[declared.type] ?? []).includes(pointer.slice(1))
        if (node === null && !isRequired && (!hasChildren.has(pointer) || field.type === "object")) return
        if (!matchesJsonType(node, field.type)) {
          problems.push(`${dotPath}: must be ${field.type}`)
          return
        }
        if (field.type === "string" && typeof node === "string") {
          if (field.enum !== undefined && !field.enum.includes(node)) {
            problems.push(`${dotPath}: must be one of ${field.enum.join(", ")}`)
            return
          }
          if (field.pattern !== undefined) {
            try {
              if (!new RegExp(field.pattern, "u").test(node)) {
                problems.push(`${dotPath}: does not match pattern ${field.pattern}`)
                return
              }
            } catch {
              problems.push(`${dotPath}: field declares an invalid pattern`)
              return
            }
          }
        }
        if (!hasChildren.has(pointer) || field.type !== "object") return
      }
    }

    if (typeof node === "object" && node !== null && !Array.isArray(node)) {
      for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
        walk(val, `${pointer}/${escapePointer(key)}`, `${dotPath}.${key}`)
      }
    }
  }

  walk(data, "", "data")
}

function secretProblems(event: TelemetryEvent): string[] {
  const problems: string[] = []
  const check = (value: unknown, where: string): void => {
    let text: string
    try {
      text = JSON.stringify(value)
    } catch {
      problems.push(`${where}: is not JSON`)
      return
    }
    const kind = secretKinds(text)[0]
    if (kind !== undefined) problems.push(`${where}: holds a ${kind}, and a secret is never captured`)
  }
  const scanObjectKeys = (node: unknown, where: string): void => {
    if (typeof node !== "object" || node === null) return
    if (Array.isArray(node)) {
      node.forEach((item, index) => scanObjectKeys(item, `${where}[${index}]`))
      return
    }
    for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
      if (SECRET_NAME.test(key)) problems.push(`${where}.${key}: the field name is secret-shaped`)
      scanObjectKeys(val, `${where}.${key}`)
    }
  }
  scanObjectKeys(event.data, "data")
  check(event.data, "data")
  check(event.id, "id")
  check(event.source, "source")
  if (event.subjects !== undefined) {
    for (const [kind, value] of Object.entries(event.subjects)) {
      if (value !== undefined) check(value, `subjects.${kind}`)
    }
  }
  return problems
}

/**
 * Validate one telemetry event against `catalogue` (`CONTRACT_CATALOGUES` by default).
 * Returns `{ ok: true, value }` or `{ ok: false, problems }` without throwing.
 */
export function validateEvent(event: unknown, catalogue: TelemetryCatalogue = CONTRACT_CATALOGUES): Checked<TelemetryEvent> {
  const envelope = TELEMETRY_EVENT_SCHEMA.check(event)
  if (!envelope.ok) return envelope
  const parsed = envelope.value
  const problems: string[] = []

  const declared = catalogueEvent(catalogue, parsed.type)
  if (declared === undefined) {
    return { ok: false, problems: [`type: "${parsed.type}" is not in the catalogue`] }
  }

  if (declared.type === "audit.record@1") {
    const audit = validateAuditRecord(parsed.data)
    if (!audit.ok) problems.push(`data.${audit.field}: ${audit.message}`)
  } else if (declared.type === "cost.line@2") {
    const cost = validateCostLine(parsed.data)
    if (!cost.ok) problems.push(`data.${cost.field}: ${cost.message}`)
  } else {
    validateDeclaredFields(parsed.data, declared, problems)
  }

  problems.push(...secretProblems(parsed))
  return problems.length === 0 ? { ok: true, value: parsed } : { ok: false, problems }
}
