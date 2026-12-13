/**
 * OTLP/JSON encoding and decoding for CloudEvents 1.0 records (decision 0053 §3).
 *
 * Matches `telemetry/contract/fixtures/sender/*.json` and `fixtures/wire/*` byte for byte:
 * - `eventName` and `cloudevents.type` carry `<name>@<version>`;
 * - `cloudevents.specversion`, `cloudevents.id`, `cloudevents.source`, `cloudevents.time`;
 * - `traceparent`, `tracestate`, `traceId`, `spanId`, `flags`;
 * - plain subject attributes (`tenant`, `acct`, `org`, `host`, `agent`, `session`, `turn`, `call`, `routine`, `device`);
 * - `telemetry.content` when set;
 * - `body: { stringValue: canonicalJson(event.data) }` and exact `BigInt` `timeUnixNano`.
 */
import { canonicalJson, parseJson } from "./canonical.ts"
import { isEventType, type EventContentLevel, type TelemetryEvent } from "./definition.ts"
import { isTraceparent, isTracestate, parseTraceparent, SUBJECT_KINDS, type SubjectKind } from "./subject.ts"
import { isUnixNanoText, parseTimeToUnixNano } from "./time.ts"

export type OtlpAnyValue =
  | { readonly stringValue: string }
  | { readonly boolValue: boolean }
  | { readonly intValue: string }
  | { readonly doubleValue: number }
  | { readonly arrayValue: { readonly values: readonly OtlpAnyValue[] } }
  | { readonly kvlistValue: { readonly values: readonly OtlpKeyValue[] } }
  | { readonly bytesValue: string }

export interface OtlpKeyValue {
  readonly key: string
  readonly value: OtlpAnyValue
}

export interface OtlpLogRecord {
  readonly timeUnixNano: string
  readonly eventName?: string | undefined
  readonly attributes?: readonly OtlpKeyValue[] | undefined
  readonly body?: OtlpAnyValue | undefined
  readonly traceId?: string | undefined
  readonly spanId?: string | undefined
  readonly flags?: number | undefined
}

export interface OtlpExportLogsServiceRequest {
  readonly resourceLogs: readonly {
    readonly resource?: { readonly attributes?: readonly OtlpKeyValue[] | undefined } | undefined
    readonly scopeLogs: readonly {
      readonly scope?: { readonly name?: string | undefined; readonly version?: string | undefined } | undefined
      readonly logRecords: readonly OtlpLogRecord[]
    }[]
  }[]
}

export interface DecodedOtlpRecord {
  readonly event: TelemetryEvent
  readonly attributes: Readonly<Record<string, unknown>>
}

export type LegacyWireShape = "bare-attributes" | "body-is-type" | "event-dot" | "no-event-name" | "type-dot-v"

const SUBJECT_SET: ReadonlySet<string> = new Set(SUBJECT_KINDS)
const NAME_DOT_V = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+\.v[0-9]+$/

export function attributeMap(attributes: readonly OtlpKeyValue[] | undefined): Map<string, OtlpAnyValue> {
  const map = new Map<string, OtlpAnyValue>()
  for (const attribute of attributes ?? []) {
    if (!map.has(attribute.key)) map.set(attribute.key, attribute.value)
  }
  return map
}

export function textOf(attributes: Map<string, OtlpAnyValue>, key: string): string | undefined {
  const value = attributes.get(key)
  return value !== undefined && "stringValue" in value ? value.stringValue : undefined
}

export function anyValueToJson(value: OtlpAnyValue): unknown {
  if ("stringValue" in value) return value.stringValue
  if ("boolValue" in value) return value.boolValue
  if ("doubleValue" in value) return value.doubleValue
  if ("intValue" in value) {
    const parsed = Number(value.intValue)
    return Number.isSafeInteger(parsed) ? parsed : value.intValue
  }
  if ("bytesValue" in value) return value.bytesValue
  if ("arrayValue" in value) return value.arrayValue.values.map(anyValueToJson)
  if ("kvlistValue" in value) {
    const record: Record<string, unknown> = {}
    for (const entry of value.kvlistValue.values) record[entry.key] = anyValueToJson(entry.value)
    return record
  }
  return null
}

/** Detect any of the five legacy wire encodings superseded by decision 0053 §3. */
export function legacyShape(record: OtlpLogRecord): LegacyWireShape | undefined {
  const attributes = attributeMap(record.attributes)
  const keys = [...attributes.keys()]
  const eventName = record.eventName ?? ""
  const cloudEventsType = textOf(attributes, "cloudevents.type")
  const bareType = textOf(attributes, "type")
  const eventNameAttr = textOf(attributes, "event.name")
  const hasCloudEvents = keys.some((key) => key.startsWith("cloudevents."))
  const hasEventDot = keys.some((key) => key.startsWith("event.") && key !== "event.name" && key !== "event.domain")
  if (hasEventDot && !hasCloudEvents) return "event-dot"
  if (eventName === "" && bareType !== undefined) return "no-event-name"
  for (const candidate of [eventName, cloudEventsType, eventNameAttr, bareType]) {
    if (candidate !== undefined && NAME_DOT_V.test(candidate)) return "type-dot-v"
  }
  const bodyStr = record.body !== undefined && "stringValue" in record.body ? record.body.stringValue : undefined
  if (cloudEventsType !== undefined && bodyStr === cloudEventsType) return "body-is-type"
  if (keys.includes("specversion") && !hasCloudEvents) return "bare-attributes"
  return undefined
}

/** Encode one `TelemetryEvent` as one OTLP log record (decision 0053 §3). */
export function toOtlpLogRecord(event: TelemetryEvent): OtlpLogRecord {
  if (event.specversion !== "1.0") throw new TypeError(`telemetry: specversion "${String(event.specversion)}" is not "1.0"`)
  for (const field of ["id", "source", "type", "time"] as const) {
    if (typeof event[field] !== "string" || event[field] === "") throw new TypeError(`telemetry: missing ${field}`)
  }
  if (!isEventType(event.type)) throw new TypeError(`telemetry: "${event.type}" is not <name>@<version>`)
  const timeUnixNano = parseTimeToUnixNano(event.time)
  if (timeUnixNano < 0n) throw new TypeError(`telemetry: time "${event.time}" is before the Unix epoch`)

  const trace = event.traceparent === undefined ? undefined : parseTraceparent(event.traceparent)
  if (event.tracestate !== undefined) {
    if (trace === undefined) throw new TypeError("telemetry: tracestate cannot be sent without traceparent")
    if (!isTracestate(event.tracestate)) throw new TypeError("telemetry: tracestate is invalid")
  }

  const attributes: OtlpKeyValue[] = [
    { key: "cloudevents.specversion", value: { stringValue: "1.0" } },
    { key: "cloudevents.id", value: { stringValue: event.id } },
    { key: "cloudevents.source", value: { stringValue: event.source } },
    { key: "cloudevents.type", value: { stringValue: event.type } },
    { key: "cloudevents.time", value: { stringValue: event.time } },
  ]
  if (trace !== undefined) {
    attributes.push({ key: "traceparent", value: { stringValue: trace.traceparent } })
    if (event.tracestate !== undefined) attributes.push({ key: "tracestate", value: { stringValue: event.tracestate } })
  }
  if (event.subjects !== undefined) {
    for (const [kind, value] of Object.entries(event.subjects)) {
      if (!SUBJECT_SET.has(kind)) throw new TypeError(`telemetry: "${kind}" is not a plain subject kind`)
      if (value === undefined) continue
      if (typeof value !== "string" || value === "") throw new TypeError(`telemetry: subjects.${kind} must be non-empty`)
      attributes.push({ key: kind, value: { stringValue: value } })
    }
  }
  if (event.content !== undefined) {
    if (event.content !== "none" && event.content !== "metadata" && event.content !== "content") {
      throw new TypeError(`telemetry: "${String(event.content)}" is not a valid telemetry.content level`)
    }
    attributes.push({ key: "telemetry.content", value: { stringValue: event.content } })
  }
  return {
    timeUnixNano: timeUnixNano.toString(),
    eventName: event.type,
    body: { stringValue: canonicalJson(event.data) },
    attributes,
    ...(trace === undefined ? {} : { traceId: trace.traceId, spanId: trace.spanId, flags: trace.flags }),
  }
}

/** Decode one OTLP log record back into a `TelemetryEvent`, refusing legacy encodings or malformed attributes. */
export function fromOtlpLogRecord(record: OtlpLogRecord): DecodedOtlpRecord {
  const shape = legacyShape(record)
  if (shape !== undefined) throw new TypeError(`telemetry: LEGACY_ENCODING (${shape})`)
  if (!record.timeUnixNano) throw new TypeError("telemetry: MISSING_ATTRIBUTE timeUnixNano")
  if (!record.eventName) throw new TypeError("telemetry: MISSING_ATTRIBUTE eventName")

  const attributes = attributeMap(record.attributes)
  for (const key of ["cloudevents.specversion", "cloudevents.id", "cloudevents.source", "cloudevents.type", "cloudevents.time"] as const) {
    if (textOf(attributes, key) === undefined) throw new TypeError(`telemetry: MISSING_ATTRIBUTE ${key}`)
  }
  if (textOf(attributes, "cloudevents.specversion") !== "1.0") throw new TypeError("telemetry: BAD_TYPE cloudevents.specversion")
  if (textOf(attributes, "cloudevents.type") !== record.eventName) throw new TypeError("telemetry: BAD_TYPE cloudevents.type")
  if (!isEventType(record.eventName)) throw new TypeError("telemetry: BAD_TYPE eventName")

  const timeText = textOf(attributes, "cloudevents.time")!
  const exact = parseTimeToUnixNano(timeText)
  if (!isUnixNanoText(record.timeUnixNano) || BigInt(record.timeUnixNano) !== exact) throw new TypeError("telemetry: BAD_TIME timeUnixNano")

  if (record.body === undefined || !("stringValue" in record.body)) throw new TypeError("telemetry: BAD_BODY body")
  const data = parseJson(record.body.stringValue)
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new TypeError("telemetry: BAD_BODY body")

  const traceparent = textOf(attributes, "traceparent")
  if (traceparent !== undefined) {
    const trace = parseTraceparent(traceparent)
    if (record.traceId !== undefined && record.traceId !== trace.traceId) throw new TypeError("telemetry: BAD_TYPE traceId")
    if (record.spanId !== undefined && record.spanId !== trace.spanId) throw new TypeError("telemetry: BAD_TYPE spanId")
  } else if (attributes.has("traceparent")) {
    throw new TypeError("telemetry: BAD_TYPE traceparent")
  }

  const tracestate = textOf(attributes, "tracestate")
  if (attributes.has("tracestate")) {
    if (tracestate === undefined || !isTracestate(tracestate) || traceparent === undefined) throw new TypeError("telemetry: BAD_TYPE tracestate")
  }

  const allAttributes: Record<string, unknown> = {}
  for (const [key, value] of attributes) allAttributes[key] = anyValueToJson(value)

  const subjects: Partial<Record<SubjectKind, string>> = {}
  let hasSubjects = false
  for (const kind of SUBJECT_KINDS) {
    if (!attributes.has(kind)) continue
    const val = textOf(attributes, kind)
    if (val === undefined || val === "") throw new TypeError(`telemetry: BAD_TYPE ${kind}`)
    subjects[kind] = val
    hasSubjects = true
  }

  let content: EventContentLevel | undefined
  if (attributes.has("telemetry.content")) {
    const rawContent = textOf(attributes, "telemetry.content")
    if (rawContent !== "none" && rawContent !== "metadata" && rawContent !== "content") {
      throw new TypeError("telemetry: BAD_TYPE telemetry.content")
    }
    content = rawContent
  }

  return {
    event: {
      specversion: "1.0",
      id: textOf(attributes, "cloudevents.id")!,
      source: textOf(attributes, "cloudevents.source")!,
      type: record.eventName,
      time: timeText,
      ...(traceparent === undefined ? {} : { traceparent }),
      ...(tracestate === undefined ? {} : { tracestate }),
      ...(hasSubjects ? { subjects } : {}),
      ...(content === undefined ? {} : { content }),
      data: data as Readonly<Record<string, unknown>>,
    },
    attributes: allAttributes,
  }
}

/** Package one or more `TelemetryEvent`s into an OTLP/JSON `ExportLogsServiceRequest`. */
export function toOtlpExportRequest(
  events: readonly TelemetryEvent[],
  resource: { readonly serviceName: string; readonly scopeName?: string | undefined; readonly scopeVersion?: string | undefined },
): OtlpExportLogsServiceRequest {
  return {
    resourceLogs: [
      {
        resource: {
          attributes: [{ key: "service.name", value: { stringValue: resource.serviceName } }],
        },
        scopeLogs: [
          {
            ...(resource.scopeName !== undefined
              ? {
                  scope: {
                    name: resource.scopeName,
                    ...(resource.scopeVersion !== undefined ? { version: resource.scopeVersion } : {}),
                  },
                }
              : {}),
            logRecords: events.map(toOtlpLogRecord),
          },
        ],
      },
    ],
  }
}

/** Extract all log records from an OTLP/JSON `ExportLogsServiceRequest`, in order. */
export function logRecords(request: OtlpExportLogsServiceRequest): OtlpLogRecord[] {
  const records: OtlpLogRecord[] = []
  for (const resourceLog of request.resourceLogs) {
    for (const scopeLog of resourceLog.scopeLogs) records.push(...scopeLog.logRecords)
  }
  return records
}
