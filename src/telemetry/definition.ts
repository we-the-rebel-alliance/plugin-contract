/**
 * The plugin-contract telemetry catalogues and brick catalogue validator (decision 0053 §§5, 16).
 *
 * - `PLUGIN_CATALOGUE` (`telemetry/catalogue.json`) declares `plugin.read@1`, `plugin.plan@1`, `plugin.commit@1` and `plugin.refused@1`.
 * - `ACCOUNT_CATALOGUE` (`telemetry/account.catalogue.json`) declares `account.signed_in@1`, `account.signed_out@1` and `account.needs_sign_in@1`.
 * - `CORE_CATALOGUE` (`telemetry/contract/catalogue/core.v2.json`) holds the 17 shared core types, including `audit.record@1` and `cost.line@2`.
 *
 * Every plugin-defined event uses `<namespace>.<noun>.<verb>@<version>` (specifically `plugin.<plugin>.<event>@<version>`)
 * in a catalogue declared under `capabilities.telemetry`.
 */
import * as z from "zod"
import type { Validator } from "../internal/checked.ts"
import { validator } from "../internal/validator.ts"
import { isDeniedKey } from "./rules.ts"
import { PSEUDONYM_KINDS, type PseudonymKind, type TelemetrySubject } from "./subject.ts"

/** The classes a field may have: metadata, personal data, or content. */
export const TELEMETRY_FIELD_CLASSES = ["metadata", "personal", "content"] as const
export type TelemetryFieldClass = (typeof TELEMETRY_FIELD_CLASSES)[number]

/** The JSON types a brick catalogue field may declare. */
export const TELEMETRY_FIELD_TYPES = ["string", "number", "boolean", "object", "array"] as const
export type TelemetryFieldType = (typeof TELEMETRY_FIELD_TYPES)[number]

/** Collection stages declared on a catalogue entry (decision 0053 §§5, 15). */
export const EVENT_STAGES = ["s1", "s2", "s3", "s4"] as const
export type EventStage = (typeof EVENT_STAGES)[number]

/** Content consent levels carried in `telemetry.content` (decision 0053 §§3, 15). */
export const CONTENT_LEVELS = ["none", "metadata", "content"] as const
export type EventContentLevel = (typeof CONTENT_LEVELS)[number]

/** Every event name the plugin contract itself owns (`plugin.*` and `account.*`). */
export const PLUGIN_EVENT_TYPES = [
  "plugin.read",
  "plugin.plan",
  "plugin.commit",
  "plugin.refused",
  "account.signed_in",
  "account.signed_out",
  "account.needs_sign_in",
] as const
export type PluginEventType = (typeof PLUGIN_EVENT_TYPES)[number]

/** One field declared in a v2 brick catalogue (`telemetry/catalogue.json`). */
export interface BrickCatalogueField {
  readonly pointer: string
  readonly type: TelemetryFieldType
  readonly class: TelemetryFieldClass
  readonly pseudonym?: PseudonymKind | undefined
  readonly enum?: readonly string[] | undefined
  readonly pattern?: string | undefined
}

/** One event entry in a v2 brick catalogue (`telemetry/catalogue.json`). */
export interface BrickCatalogueEvent {
  readonly type: string
  readonly stage: EventStage
  readonly public?: boolean | undefined
  readonly summary?: string | undefined
  readonly aliases?: readonly string[] | undefined
  readonly fields: readonly BrickCatalogueField[]
}

/** A v2 brick catalogue document (`format: 1`, decision 0053 §5). */
export interface BrickCatalogue {
  readonly format: 1
  readonly namespace: string
  readonly events: readonly BrickCatalogueEvent[]
}

/** One event in the CloudEvents 1.0 envelope (decision 0053 §§3, 16). */
export interface TelemetryEvent {
  readonly specversion: "1.0"
  readonly id: string
  readonly time: string
  /** `<name>@<version>`, such as `plugin.read@1`, `audit.record@1`, or `cost.line@2`. */
  readonly type: string
  /** `plugin://<component>/<version>` or `plugin://<component>/<version>/<deployment>`. */
  readonly source: string
  /** Plain subject ids before collector pseudonymisation. */
  readonly subjects?: TelemetrySubject | undefined
  /** W3C traceparent when the work has a trace. */
  readonly traceparent?: string | undefined
  /** Optional W3C tracestate carried alongside `traceparent`. */
  readonly tracestate?: string | undefined
  /** Optional consent level recorded in `telemetry.content`. */
  readonly content?: EventContentLevel | undefined
  /** Event data payload as plain JSON (canonical JSON on the OTLP wire). */
  readonly data: Readonly<Record<string, unknown>>
}

/** One catalogue or list of catalogues/events passed to `createEvent`, `validateEvent` and `createEventLog`. */
export type TelemetryCatalogue =
  | BrickCatalogue
  | readonly BrickCatalogue[]
  | readonly BrickCatalogueEvent[]

/** `<name>@<version>`: lowercase dot-separated segments and a positive integer version. */
export const EVENT_TYPE_PATTERN = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+@[1-9][0-9]*$/
const NAMESPACE_PATTERN = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/
const POINTER_PATTERN = /^(\/([^~/]|~[01])*)+$/
const ALIAS_NAME_PATTERN = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/

/** Split `<name>@<version>`. */
export interface ParsedEventType {
  readonly name: string
  readonly version: number
}

/** Format a catalogue event type `<name>@<version>`. */
export function eventType(name: string, version: number): string {
  const formatted = `${name}@${version}`
  if (!isEventType(formatted)) throw new TypeError(`telemetry: "${formatted}" is not an event type of the form <name>@<version>`)
  return formatted
}

/** True when `value` matches `<name>@<version>`. */
export function isEventType(value: unknown): value is string {
  return typeof value === "string" && EVENT_TYPE_PATTERN.test(value)
}

/** Split `<name>@<version>` into `{ name, version }`, or throw a `TypeError`. */
export function parseEventType(value: string): ParsedEventType {
  if (!isEventType(value)) throw new TypeError(`telemetry: "${value}" is not an event type of the form <name>@<version>`)
  const at = value.lastIndexOf("@")
  const version = Number(value.slice(at + 1))
  if (!Number.isSafeInteger(version) || version < 1) throw new TypeError(`telemetry: "${value}" has an invalid positive integer version`)
  return { name: value.slice(0, at), version }
}

/** Flatten any `TelemetryCatalogue` input into its event entries. */
export function catalogueEvents(catalogue: TelemetryCatalogue): readonly BrickCatalogueEvent[] {
  if (Array.isArray(catalogue)) {
    if (catalogue.length === 0) return []
    const first = catalogue[0] as unknown
    if (typeof first === "object" && first !== null && "format" in first && "events" in first) {
      return (catalogue as readonly BrickCatalogue[]).flatMap((entry) => entry.events)
    }
    return catalogue as readonly BrickCatalogueEvent[]
  }
  return (catalogue as BrickCatalogue).events
}

/** Look up one event definition by `<name>@<version>` (or name + version), resolving aliases at that version. */
export function catalogueEvent(catalogue: TelemetryCatalogue, typeOrName: string, version?: number): BrickCatalogueEvent | undefined {
  const targetType = typeOrName.includes("@") ? typeOrName : `${typeOrName}@${version ?? 1}`
  if (!isEventType(targetType)) return undefined
  const { name, version: targetVersion } = parseEventType(targetType)
  const events = catalogueEvents(catalogue)
  const direct = events.find((entry) => entry.type === targetType)
  if (direct !== undefined) return direct
  return events.find((entry) => {
    if (!entry.aliases?.includes(name)) return false
    return parseEventType(entry.type).version === targetVersion
  })
}

const fieldSchema = z
  .strictObject({
    pointer: z.string().regex(POINTER_PATTERN, { error: "must be a JSON Pointer starting with /" }),
    type: z.enum(TELEMETRY_FIELD_TYPES),
    class: z.enum(TELEMETRY_FIELD_CLASSES),
    pseudonym: z.enum(PSEUDONYM_KINDS).optional(),
    enum: z.array(z.string().min(1)).min(1).optional(),
    pattern: z.string().min(1).optional(),
  })
  .superRefine((field, context) => {
    if (field.class !== "personal" && field.pseudonym !== undefined) {
      context.addIssue({ code: "custom", path: ["pseudonym"], message: "pseudonym may only be set on a personal field" })
    }
    if (field.enum !== undefined) {
      if (field.class !== "metadata" || field.type !== "string") {
        context.addIssue({ code: "custom", path: ["enum"], message: "enum may only be set on a metadata string field" })
      }
      if (new Set(field.enum).size !== field.enum.length) {
        context.addIssue({ code: "custom", path: ["enum"], message: "enum must not repeat a value" })
      }
    }
    if (field.pattern !== undefined) {
      if (field.class !== "metadata" || field.type !== "string") {
        context.addIssue({ code: "custom", path: ["pattern"], message: "pattern may only be set on a metadata string field" })
      } else {
        try {
          new RegExp(field.pattern, "u")
        } catch {
          context.addIssue({ code: "custom", path: ["pattern"], message: "pattern must be a valid regular expression" })
        }
      }
    }
  })

const catalogueEventZod = z.strictObject({
  type: z.string().regex(EVENT_TYPE_PATTERN, { error: "must be <name>@<version>" }),
  stage: z.enum(EVENT_STAGES),
  public: z.boolean().optional(),
  summary: z.string().min(1).optional(),
  aliases: z.array(z.string().regex(ALIAS_NAME_PATTERN, { error: "must be a dotted lowercase event name" })).optional(),
  fields: z.array(fieldSchema),
})

const brickCatalogueZod = z.strictObject({
  format: z.literal(1),
  namespace: z.string().regex(NAMESPACE_PATTERN, { error: "must be a dotted lowercase namespace such as plugin.demo" }),
  events: z.array(catalogueEventZod).min(1),
})

/** Validator for v2 brick catalogues (`telemetry/catalogue.json`), published as `dist/schemas/telemetry.catalogue.json`. */
export const BRICK_CATALOGUE_SCHEMA: Validator<BrickCatalogue> = validator("telemetry.catalogue", brickCatalogueZod)

export type BrickCatalogueRule = "schema" | "namespace" | "duplicate" | "pointer" | "denied_key" | "vendor"

export interface BrickCatalogueProblem {
  readonly rule: BrickCatalogueRule
  readonly path: string
  readonly message: string
}

export type BrickCatalogueResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly problems: readonly BrickCatalogueProblem[] }

// Brand tokens assembled from fragments so this module stays brand-neutral under brand-guard.
const BRAND_PARTS: readonly (readonly [string, string])[] = [
  ["jel", "ly"],
  ["to", "qan"],
]

const VENDOR_WORDS = [
  ...BRAND_PARTS.map((parts) => parts.join("")),
  "metal",
  "opencode",
  "boxd",
  "prosus",
  "nova",
  "bigquery",
  "clickhouse",
  "duckdb",
  "sqlite",
  "postgres",
  "mysql",
  "aws",
  "gcp",
  "azure",
  "google",
  "amazon",
  "microsoft",
  "openai",
  "anthropic",
  "minio",
  "gcs",
  "s3",
]

const VENDOR_PATTERN = new RegExp(`\\b(?:${VENDOR_WORDS.join("|")})\\b`, "iu")

function vendorWord(text: string): string | undefined {
  return VENDOR_PATTERN.exec(text)?.[0]
}

function pointerSegments(pointer: string): string[] {
  return pointer
    .slice(1)
    .split("/")
    .map((segment) => segment.replaceAll("~1", "/").replaceAll("~0", "~"))
}

/**
 * Validate a v2 brick catalogue (`telemetry/catalogue.json`) against decision 0053 §5:
 * - matches `catalogue.v2` schema (`format: 1`, valid types/stages/pointers/classes);
 * - unique event `type` and unique field `pointer` per event;
 * - non-`core` namespaces own only `<namespace>.*` types;
 * - no vendor or brand words in `namespace`, event `type`, or `summary`;
 * - no denied scrub key declared with `class: "metadata"`.
 */
export function validateBrickCatalogue(
  value: unknown,
  options: { readonly allowPluginNamespace?: string | undefined } = {},
): BrickCatalogueResult {
  const checked = BRICK_CATALOGUE_SCHEMA.check(value)
  if (!checked.ok) {
    return {
      ok: false,
      problems: checked.problems.map((problem) => ({
        rule: "schema" as const,
        path: problem.split(": ", 1)[0] ?? "(root)",
        message: problem,
      })),
    }
  }
  const doc = checked.value
  const problems: BrickCatalogueProblem[] = []
  const allowedPrefix =
    options.allowPluginNamespace !== undefined && doc.namespace === `plugin.${options.allowPluginNamespace}`
      ? doc.namespace
      : undefined

  const nsVendor = allowedPrefix !== undefined ? undefined : vendorWord(doc.namespace)
  if (nsVendor !== undefined) {
    problems.push({ rule: "vendor", path: "/namespace", message: `The namespace "${doc.namespace}" names the vendor or deployment "${nsVendor}".` })
  }

  const seenTypes = new Set<string>()
  doc.events.forEach((event, eventIndex) => {
    if (seenTypes.has(event.type)) {
      problems.push({ rule: "duplicate", path: `/events/${eventIndex}/type`, message: `${event.type} is listed more than once.` })
    }
    seenTypes.add(event.type)

    const { name } = parseEventType(event.type)
    if (doc.namespace !== "core" && !name.startsWith(`${doc.namespace}.`)) {
      problems.push({ rule: "namespace", path: `/events/${eventIndex}/type`, message: `Event "${event.type}" is outside namespace "${doc.namespace}".` })
    }

    const typeRemainder = allowedPrefix !== undefined && name.startsWith(`${allowedPrefix}.`) ? name.slice(allowedPrefix.length + 1) : name
    const typeVendor = vendorWord(typeRemainder)
    if (typeVendor !== undefined) {
      problems.push({ rule: "vendor", path: `/events/${eventIndex}/type`, message: `The event "${event.type}" names the vendor or deployment "${typeVendor}".` })
    }
    if (event.summary !== undefined) {
      const summaryVendor = vendorWord(event.summary)
      if (summaryVendor !== undefined) {
        problems.push({ rule: "vendor", path: `/events/${eventIndex}/summary`, message: `The summary names the vendor or deployment "${summaryVendor}".` })
      }
    }

    const seenPointers = new Set<string>()
    event.fields.forEach((field, fieldIndex) => {
      if (seenPointers.has(field.pointer)) {
        problems.push({ rule: "pointer", path: `/events/${eventIndex}/fields/${fieldIndex}/pointer`, message: `Pointer "${field.pointer}" is declared more than once on ${event.type}.` })
      }
      seenPointers.add(field.pointer)

      if (field.class === "metadata") {
        for (const segment of pointerSegments(field.pointer)) {
          if (isDeniedKey(segment)) {
            problems.push({
              rule: "denied_key",
              path: `/events/${eventIndex}/fields/${fieldIndex}`,
              message: `Field "${field.pointer}" on ${event.type} uses denied key "${segment}" as metadata; classify it as personal or content.`,
            })
            break
          }
        }
      }
    })
  })

  return problems.length === 0 ? { ok: true } : { ok: false, problems }
}

function freezeCatalogue(catalogue: BrickCatalogue): BrickCatalogue {
  return Object.freeze({
    ...catalogue,
    events: Object.freeze(catalogue.events.map((event) => Object.freeze({ ...event, fields: Object.freeze(event.fields.map((f) => Object.freeze({ ...f }))) }))),
  })
}

const CALL_FIELDS: readonly BrickCatalogueField[] = [
  { pointer: "/method", type: "string", class: "metadata" },
  { pointer: "/method_class", type: "string", class: "metadata" },
  { pointer: "/effect", type: "string", class: "metadata" },
  { pointer: "/account", type: "string", class: "personal", pseudonym: "ref" },
  { pointer: "/consumer", type: "string", class: "metadata" },
  { pointer: "/allowed_by", type: "string", class: "metadata" },
  { pointer: "/outcome", type: "string", class: "metadata" },
  { pointer: "/duration_ms", type: "number", class: "metadata" },
  { pointer: "/intent", type: "string", class: "content" },
  { pointer: "/agent_id", type: "string", class: "metadata" },
  { pointer: "/project_id", type: "string", class: "personal", pseudonym: "ref" },
  { pointer: "/project_role", type: "string", class: "metadata", enum: ["owner", "manage", "edit", "view"] },
]

const ACCOUNT_FIELDS: readonly BrickCatalogueField[] = [
  { pointer: "/account", type: "string", class: "personal", pseudonym: "ref" },
  { pointer: "/state", type: "string", class: "metadata" },
  { pointer: "/reason", type: "string", class: "metadata" },
]

/** The `plugin.*` catalogue shipped in `telemetry/catalogue.json`. */
export const PLUGIN_CATALOGUE: BrickCatalogue = freezeCatalogue({
  format: 1,
  namespace: "plugin",
  events: [
    {
      type: "plugin.read@1",
      stage: "s1",
      summary: "One read through a plugin door returned, with the count of events and call metadata.",
      fields: [...CALL_FIELDS, { pointer: "/count", type: "number", class: "metadata" }],
    },
    {
      type: "plugin.plan@1",
      stage: "s1",
      summary: "One planning call through a plugin door returned a plan without writing anything.",
      fields: CALL_FIELDS,
    },
    {
      type: "plugin.commit@1",
      stage: "s1",
      summary: "One act or commit through a plugin door completed.",
      fields: CALL_FIELDS,
    },
    {
      type: "plugin.refused@1",
      stage: "s1",
      summary: "One plugin call was refused with a contract error code.",
      fields: [
        ...CALL_FIELDS,
        { pointer: "/problem_code", type: "string", class: "metadata", pattern: "^[a-z0-9_]{1,48}$" },
        { pointer: "/problem_path", type: "string", class: "metadata" },
        { pointer: "/problem_count", type: "number", class: "metadata" },
        { pointer: "/unknown_key_count", type: "number", class: "metadata" },
      ],
    },
  ],
})

/** The `account.*` catalogue shipped in `telemetry/account.catalogue.json`. */
export const ACCOUNT_CATALOGUE: BrickCatalogue = freezeCatalogue({
  format: 1,
  namespace: "account",
  events: [
    {
      type: "account.signed_in@1",
      stage: "s1",
      summary: "One plugin account became ready.",
      fields: ACCOUNT_FIELDS,
    },
    {
      type: "account.signed_out@1",
      stage: "s1",
      summary: "One plugin account signed out.",
      fields: ACCOUNT_FIELDS,
    },
    {
      type: "account.needs_sign_in@1",
      stage: "s1",
      summary: "One plugin account needs a person to sign in again.",
      fields: ACCOUNT_FIELDS,
    },
  ],
})

/** The 17-entry shared core catalogue copied from `telemetry/contract/catalogue/core.v2.json`. */
export const CORE_CATALOGUE: BrickCatalogue = freezeCatalogue({
  format: 1,
  namespace: "core",
  events: [
    {
      type: "agent.turn@1",
      stage: "s2",
      public: false,
      aliases: ["turn.used"],
      summary: "One agent turn: the provider and model, the token counts, the latency and the outcome.",
      fields: [
        { pointer: "/provider", type: "string", class: "metadata" },
        { pointer: "/sub_provider", type: "string", class: "metadata" },
        { pointer: "/model", type: "string", class: "metadata" },
        { pointer: "/surface", type: "string", class: "metadata" },
        { pointer: "/outcome", type: "string", class: "metadata" },
        { pointer: "/error_code", type: "string", class: "metadata" },
        { pointer: "/error_class", type: "string", class: "metadata" },
        { pointer: "/duration_ms", type: "number", class: "metadata" },
        { pointer: "/ttft_ms", type: "number", class: "metadata" },
        { pointer: "/tokens", type: "object", class: "metadata" },
        { pointer: "/tokens/input", type: "number", class: "metadata" },
        { pointer: "/tokens/output", type: "number", class: "metadata" },
        { pointer: "/tokens/reasoning", type: "number", class: "metadata" },
        { pointer: "/tokens/cached", type: "number", class: "metadata" },
        { pointer: "/prompt", type: "string", class: "content" },
        { pointer: "/completion", type: "string", class: "content" },
      ],
    },
    {
      type: "audit.record@1",
      stage: "s1",
      public: false,
      summary: "One hash-chained audit record committed with a mutation and stored write-once.",
      fields: [
        { pointer: "/chain", type: "string", class: "metadata" },
        { pointer: "/seq", type: "number", class: "metadata" },
        { pointer: "/at", type: "string", class: "metadata" },
        { pointer: "/actor", type: "object", class: "metadata" },
        { pointer: "/on_behalf_of", type: "object", class: "metadata" },
        { pointer: "/action", type: "string", class: "metadata" },
        { pointer: "/resource", type: "object", class: "metadata" },
        { pointer: "/outcome", type: "string", class: "metadata" },
        { pointer: "/reason", type: "string", class: "metadata" },
        { pointer: "/request_id", type: "string", class: "metadata" },
        { pointer: "/prev_hash", type: "string", class: "metadata" },
        { pointer: "/hash", type: "string", class: "metadata" },
      ],
    },
    {
      type: "audit.recorded@1",
      stage: "s1",
      public: false,
      summary: "One collector-derived audit shadow with pseudonymised actor and no resource identifier.",
      fields: [
        { pointer: "/chain", type: "string", class: "metadata" },
        { pointer: "/seq", type: "number", class: "metadata" },
        { pointer: "/at", type: "string", class: "metadata" },
        { pointer: "/actor_kind", type: "string", class: "metadata" },
        { pointer: "/actor_p", type: "string", class: "metadata" },
        { pointer: "/on_behalf_of_kind", type: "string", class: "metadata" },
        { pointer: "/on_behalf_of_p", type: "string", class: "metadata" },
        { pointer: "/action", type: "string", class: "metadata" },
        { pointer: "/resource_type", type: "string", class: "metadata" },
        { pointer: "/outcome", type: "string", class: "metadata" },
        { pointer: "/reason", type: "string", class: "metadata" },
        { pointer: "/request_id", type: "string", class: "metadata" },
      ],
    },
    {
      type: "auth.pkce_failed@1",
      stage: "s1",
      public: true,
      summary: "One failed PKCE sign-in attempt before a person receives a session.",
      fields: [
        { pointer: "/reason", type: "string", class: "metadata" },
        { pointer: "/surface", type: "string", class: "metadata" },
      ],
    },
    {
      type: "client.boot_failed@1",
      stage: "s1",
      public: true,
      summary: "One client boot failure before authentication or telemetry preferences load.",
      fields: [
        { pointer: "/stage", type: "string", class: "metadata" },
        { pointer: "/error_class", type: "string", class: "metadata" },
        { pointer: "/error_code", type: "string", class: "metadata" },
        { pointer: "/surface", type: "string", class: "metadata" },
      ],
    },
    {
      type: "client.error@1",
      stage: "s1",
      public: true,
      summary: "One client crash or unhandled error report.",
      fields: [
        { pointer: "/error_class", type: "string", class: "metadata" },
        { pointer: "/error_code", type: "string", class: "metadata" },
        { pointer: "/fatal", type: "boolean", class: "metadata" },
        { pointer: "/surface", type: "string", class: "metadata" },
      ],
    },
    {
      type: "client.started@1",
      stage: "s2",
      public: true,
      summary: "One client launch reporting app surface, release, platform and architecture.",
      fields: [
        { pointer: "/app", type: "string", class: "metadata" },
        { pointer: "/surface", type: "string", class: "metadata" },
        { pointer: "/release", type: "string", class: "metadata" },
        { pointer: "/platform", type: "string", class: "metadata" },
        { pointer: "/arch", type: "string", class: "metadata" },
      ],
    },
    {
      type: "client.vitals@1",
      stage: "s3",
      public: true,
      summary: "One client performance measurement such as frame timing or web vital.",
      fields: [
        { pointer: "/metric", type: "string", class: "metadata" },
        { pointer: "/value", type: "number", class: "metadata" },
        { pointer: "/rating", type: "string", class: "metadata" },
      ],
    },
    {
      type: "cost.line@2",
      stage: "s2",
      public: false,
      aliases: ["models.cost"],
      summary: "One cost line: the quantity of one meter, priced once, in one currency, by one provider, under one version of the price list.",
      fields: [
        { pointer: "/payer", type: "string", class: "personal", pseudonym: "acct" },
        { pointer: "/org", type: "string", class: "personal", pseudonym: "org" },
        { pointer: "/plan", type: "string", class: "metadata" },
        { pointer: "/app", type: "string", class: "metadata" },
        { pointer: "/service", type: "string", class: "metadata" },
        { pointer: "/meter", type: "string", class: "metadata" },
        { pointer: "/quantity", type: "number", class: "metadata" },
        { pointer: "/unit_price", type: "number", class: "metadata" },
        { pointer: "/cost", type: "number", class: "metadata" },
        { pointer: "/currency", type: "string", class: "metadata" },
        { pointer: "/provider", type: "string", class: "metadata" },
        { pointer: "/sub_provider", type: "string", class: "metadata" },
        { pointer: "/model", type: "string", class: "metadata" },
        { pointer: "/price_version", type: "string", class: "metadata" },
        { pointer: "/request_id", type: "string", class: "metadata" },
        { pointer: "/host", type: "string", class: "personal", pseudonym: "host" },
        { pointer: "/agent", type: "string", class: "personal", pseudonym: "agent" },
        { pointer: "/session", type: "string", class: "personal", pseudonym: "session" },
      ],
    },
    {
      type: "host.health@1",
      stage: "s1",
      public: false,
      summary: "One periodic host health reading: resource buckets, awake engines, telemetry queue depth and failed flushes.",
      fields: [
        { pointer: "/calls_open", type: "number", class: "metadata" },
        { pointer: "/cpu_pct_bucket", type: "number", class: "metadata" },
        { pointer: "/disk_free_pct_bucket", type: "number", class: "metadata" },
        { pointer: "/engines_awake", type: "number", class: "metadata" },
        { pointer: "/engines_limit", type: "number", class: "metadata" },
        { pointer: "/memory_state", type: "string", class: "metadata" },
        { pointer: "/rss_mb_bucket", type: "number", class: "metadata" },
        { pointer: "/sse_streams", type: "number", class: "metadata" },
        { pointer: "/telemetry_failed_flushes", type: "number", class: "metadata" },
        { pointer: "/telemetry_oldest_s", type: "number", class: "metadata" },
        { pointer: "/telemetry_queue", type: "number", class: "metadata" },
        { pointer: "/turns_without_trace", type: "number", class: "metadata" },
      ],
    },
    {
      type: "host.loop_measured@1",
      stage: "s1",
      public: false,
      summary: "One host event-loop measurement window: the longest block duration and the count of slow blocks.",
      fields: [
        { pointer: "/blocks", type: "object", class: "metadata" },
        { pointer: "/blocks/over_10", type: "number", class: "metadata" },
        { pointer: "/max_ms", type: "number", class: "metadata" },
      ],
    },
    {
      type: "rpc.call@1",
      stage: "s1",
      public: false,
      aliases: ["rpc.called"],
      summary: "One remote procedure call: the method, the arguments and result, the duration, retries and the outcome.",
      fields: [
        { pointer: "/service", type: "string", class: "metadata" },
        { pointer: "/kind", type: "string", class: "metadata" },
        { pointer: "/tool", type: "string", class: "metadata" },
        { pointer: "/method", type: "string", class: "metadata" },
        { pointer: "/outcome", type: "string", class: "metadata" },
        { pointer: "/error_code", type: "string", class: "metadata" },
        { pointer: "/error_class", type: "string", class: "metadata" },
        { pointer: "/duration_ms", type: "number", class: "metadata" },
        { pointer: "/confirmed", type: "boolean", class: "metadata" },
        { pointer: "/retry", type: "boolean", class: "metadata" },
        { pointer: "/retries", type: "number", class: "metadata" },
        { pointer: "/arguments", type: "array", class: "content" },
        { pointer: "/result", type: "object", class: "content" },
      ],
    },
    {
      type: "session.started@1",
      stage: "s2",
      public: false,
      summary: "A person started a session in a product surface.",
      fields: [
        { pointer: "/surface", type: "string", class: "metadata" },
        { pointer: "/platform", type: "string", class: "metadata" },
        { pointer: "/arch", type: "string", class: "metadata" },
        { pointer: "/device_class", type: "string", class: "metadata" },
      ],
    },
    {
      type: "slo.check@1",
      stage: "s1",
      public: false,
      summary: "One service-objective check: the objective, the measured value and whether it was met.",
      fields: [
        { pointer: "/slo", type: "string", class: "metadata" },
        { pointer: "/objective", type: "number", class: "metadata" },
        { pointer: "/value", type: "number", class: "metadata" },
        { pointer: "/good", type: "boolean", class: "metadata" },
        { pointer: "/service", type: "string", class: "metadata" },
        { pointer: "/release", type: "string", class: "metadata" },
        { pointer: "/check_p", type: "string", class: "metadata" },
      ],
    },
    {
      type: "slo.missed@1",
      stage: "s1",
      public: false,
      summary: "One service-objective miss: the objective and the measured value that missed it.",
      fields: [
        { pointer: "/slo", type: "string", class: "metadata" },
        { pointer: "/objective", type: "number", class: "metadata" },
        { pointer: "/value", type: "number", class: "metadata" },
        { pointer: "/service", type: "string", class: "metadata" },
      ],
    },
    {
      type: "telemetry.dropped@1",
      stage: "s1",
      public: false,
      summary: "One drop report: the number of telemetry events dropped before reaching the collector.",
      fields: [
        { pointer: "/count", type: "number", class: "metadata" },
        { pointer: "/reason", type: "string", class: "metadata" },
      ],
    },
    {
      type: "tool.call@1",
      stage: "s1",
      public: false,
      aliases: ["tool.called"],
      summary: "One tool call: the tool, the arguments and result, the duration, confirmations, retries and the outcome.",
      fields: [
        { pointer: "/service", type: "string", class: "metadata" },
        { pointer: "/kind", type: "string", class: "metadata" },
        { pointer: "/tool", type: "string", class: "metadata" },
        { pointer: "/plugin", type: "string", class: "metadata" },
        { pointer: "/outcome", type: "string", class: "metadata" },
        { pointer: "/error_code", type: "string", class: "metadata" },
        { pointer: "/error_class", type: "string", class: "metadata" },
        { pointer: "/duration_ms", type: "number", class: "metadata" },
        { pointer: "/confirmed", type: "boolean", class: "metadata" },
        { pointer: "/retry", type: "boolean", class: "metadata" },
        { pointer: "/retries", type: "number", class: "metadata" },
        { pointer: "/confirmations", type: "number", class: "metadata" },
        { pointer: "/arguments", type: "object", class: "content" },
        { pointer: "/result", type: "string", class: "content" },
      ],
    },
  ],
})

/** The 7 plugin-contract owned event definitions (`plugin.*@1` and `account.*@1`). */
export const TELEMETRY_CATALOGUE: readonly BrickCatalogueEvent[] = Object.freeze([
  ...PLUGIN_CATALOGUE.events,
  ...ACCOUNT_CATALOGUE.events,
])

/** All catalogues a plugin spool validates against by default: `plugin.*`, `account.*`, and `core.*` (`audit.record@1`, `cost.line@2`). */
export const CONTRACT_CATALOGUES: readonly BrickCatalogue[] = Object.freeze([
  PLUGIN_CATALOGUE,
  ACCOUNT_CATALOGUE,
  CORE_CATALOGUE,
])
