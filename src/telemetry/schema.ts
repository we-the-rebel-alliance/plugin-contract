/**
 * The CloudEvents 1.0 envelope validator for decision 0053 §§3, 16.
 *
 * `TELEMETRY_EVENT_SCHEMA` validates the CloudEvents 1.0 JSON shape: `<name>@<version>` types, RFC 3339 timestamps
 * within int64 nanoseconds, plain subject attributes (`tenant`, `acct`, `org`, `host`, `agent`, `session`, `turn`,
 * `call`, `routine`, `device`), W3C `traceparent` and `tracestate` (which requires `traceparent`), optional
 * `telemetry.content` (`content`), and plain JSON `data`.
 */
import * as z from "zod"
import type { Validator } from "../internal/checked.ts"
import { validator } from "../internal/validator.ts"
import { CONTENT_LEVELS, EVENT_TYPE_PATTERN, type TelemetryEvent } from "./definition.ts"
import { isTraceparent, isTracestate, SUBJECT_KINDS } from "./subject.ts"
import { isEventTime } from "./time.ts"

/** `plugin://<component>/<version>` or `plugin://<component>/<version>/<deployment>`. */
const SOURCE = /^(?:plugin|host|service|client):\/\/[^/\s?#]+\/[^/\s?#]+(?:\/[^/\s?#]+)?$/
const TRACEPARENT = /^[\da-f]{2}-[\da-f]{32}-[\da-f]{16}-[\da-f]{2}$/

const subjectsSchema = z.strictObject(
  Object.fromEntries(SUBJECT_KINDS.map((kind) => [kind, z.string().min(1).refine((v) => !/[\u0000-\u001f\u007f]/.test(v), { error: "must not carry a control character" }).optional()])) as {
    readonly [K in (typeof SUBJECT_KINDS)[number]]: z.ZodOptional<z.ZodString>
  },
)

const envelope = z
  .strictObject({
    specversion: z.literal("1.0"),
    id: z
      .string()
      .min(1)
      .max(200)
      .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), { error: "must not carry a control character" }),
    time: z
      .string()
      .refine(isEventTime, { error: "must be an RFC 3339 instant inside the signed 64-bit nanosecond range, such as 2026-12-03T16:12:00.123456789Z" }),
    type: z.string().regex(EVENT_TYPE_PATTERN, { error: "must be <name>@<version>, such as plugin.read@1" }),
    source: z.string().regex(SOURCE, { error: "must be plugin://<component>/<version>[/<deployment>]" }),
    subjects: subjectsSchema.optional(),
    traceparent: z
      .string()
      .regex(TRACEPARENT, { error: "must be a W3C traceparent" })
      .refine(isTraceparent, { error: "must name a real trace and span" })
      .optional(),
    tracestate: z
      .string()
      .refine(isTracestate, { error: "must be a valid W3C tracestate string" })
      .optional(),
    content: z.enum(CONTENT_LEVELS).optional(),
    data: z.record(z.string(), z.json()),
  })
  .superRefine((value, context) => {
    if (value.tracestate !== undefined && value.traceparent === undefined) {
      context.addIssue({ code: "custom", path: ["tracestate"], message: "tracestate requires traceparent" })
    }
  })

/** Validator for CloudEvents 1.0 spool events, published as `dist/schemas/telemetry.event.json`. */
export const TELEMETRY_EVENT_SCHEMA: Validator<TelemetryEvent> = validator("telemetry.event", envelope)
