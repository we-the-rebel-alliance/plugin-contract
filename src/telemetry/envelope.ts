/**
 * Build one event in the CloudEvents 1.0 envelope (decision 0053 §§3, 16).
 *
 * `type` is `<name>@<version>` (or `<name>` + `version`), `subjects` carries plain unhashed ids, `traceparent` /
 * `tracestate` carry W3C trace context, and `data` holds plain JSON matching the catalogue.
 */
import { randomUUID } from "node:crypto"
import {
  catalogueEvent,
  CONTRACT_CATALOGUES,
  eventType,
  type EventContentLevel,
  type TelemetryCatalogue,
  type TelemetryEvent,
} from "./definition.ts"
import { isTraceparent, isTracestate, SUBJECT_KINDS, type TelemetrySubject } from "./subject.ts"
import { isEventTime } from "./time.ts"
import { validateEvent } from "./validate.ts"

/** The component, its version, and optional deployment as the envelope's `source` names them. */
export interface TelemetrySource {
  readonly component: string
  readonly version: string
  readonly deployment?: string | undefined
}

/** Input to `createEvent`. */
export interface CreateEventInput {
  /** Event name (such as `plugin.read`) or `<name>@<version>` (`plugin.read@1`). */
  readonly type: string
  /** Integer event version (defaults to `1` when `type` omits `@<version>`). */
  readonly version?: number | undefined
  readonly source: TelemetrySource
  /** Plain subject ids (never pre-hashed by the plugin). */
  readonly subjects?: TelemetrySubject | undefined
  /** Event data fields matching the catalogue. */
  readonly fields: Readonly<Record<string, unknown>>
  readonly traceparent?: string | undefined
  readonly tracestate?: string | undefined
  readonly content?: EventContentLevel | undefined
  readonly id?: string | undefined
  readonly time?: string | number | Date | undefined
  /** Catalogue(s) to validate against; `CONTRACT_CATALOGUES` by default. */
  readonly catalogue?: TelemetryCatalogue | undefined
}

function text(value: unknown, where: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new TypeError(`telemetry: ${where} is not a non-empty string`)
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new TypeError(`telemetry: ${where} carries a control character`)
  return value
}

function sourceString(source: TelemetrySource): string {
  if (typeof source !== "object" || source === null) throw new TypeError("telemetry: source names the component and version")
  const component = encodeURIComponent(text(source.component, "source.component"))
  const version = encodeURIComponent(text(source.version, "source.version"))
  if (source.deployment !== undefined && source.deployment.trim() !== "") {
    return `plugin://${component}/${version}/${encodeURIComponent(text(source.deployment, "source.deployment"))}`
  }
  return `plugin://${component}/${version}`
}

function eventTime(value: string | number | Date | undefined): string {
  if (value === undefined) return new Date().toISOString()
  if (typeof value === "string") {
    if (!isEventTime(value)) throw new TypeError(`telemetry: time "${value}" is not an RFC 3339 instant`)
    return value
  }
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) throw new TypeError("telemetry: time is not a date")
  return date.toISOString()
}

function cleanSubjects(subjects: TelemetrySubject | undefined): TelemetrySubject | undefined {
  if (subjects === undefined) return undefined
  const allowed = new Set<string>(SUBJECT_KINDS)
  const out: Record<string, string> = {}
  let count = 0
  for (const [key, value] of Object.entries(subjects)) {
    if (!allowed.has(key)) throw new TypeError(`telemetry: subjects.${key} is not a valid subject kind`)
    if (value === undefined) continue
    out[key] = text(value, `subjects.${key}`)
    count += 1
  }
  return count === 0 ? undefined : (out as TelemetrySubject)
}

/** Build one valid CloudEvent from a catalogue entry, throwing a `TypeError` on any violation. */
export function createEvent(input: CreateEventInput): TelemetryEvent {
  const catalogue = input.catalogue ?? CONTRACT_CATALOGUES
  const fullType = input.type.includes("@") ? input.type : eventType(input.type, input.version ?? 1)
  const declared = catalogueEvent(catalogue, fullType)
  if (declared === undefined) throw new TypeError(`telemetry: ${fullType} is not in the catalogue`)
  if (typeof input.fields !== "object" || input.fields === null || Array.isArray(input.fields)) {
    throw new TypeError(`telemetry: ${fullType} fields is not an object`)
  }
  if (input.traceparent !== undefined && !isTraceparent(input.traceparent)) {
    throw new TypeError("telemetry: traceparent is not a W3C traceparent")
  }
  if (input.tracestate !== undefined) {
    if (input.traceparent === undefined) throw new TypeError("telemetry: tracestate requires traceparent")
    if (!isTracestate(input.tracestate)) throw new TypeError("telemetry: tracestate is not a valid W3C tracestate")
  }

  const data: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input.fields)) {
    if (value !== undefined) data[key] = value
  }

  const subjects = cleanSubjects(input.subjects)
  const event: TelemetryEvent = {
    specversion: "1.0",
    id: input.id === undefined ? randomUUID() : text(input.id, "id"),
    time: eventTime(input.time),
    type: declared.type,
    source: sourceString(input.source),
    ...(subjects === undefined ? {} : { subjects }),
    ...(input.traceparent === undefined ? {} : { traceparent: input.traceparent }),
    ...(input.tracestate === undefined ? {} : { tracestate: input.tracestate }),
    ...(input.content === undefined ? {} : { content: input.content }),
    data,
  }

  const checked = validateEvent(event, catalogue)
  if (!checked.ok) throw new TypeError(`telemetry: ${declared.type} is not valid:\n- ${checked.problems.join("\n- ")}`)
  return checked.value
}
