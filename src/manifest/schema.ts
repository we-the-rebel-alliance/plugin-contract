/**
 * The `capabilities` manifest, written once in zod (contract §4). zod is the source of truth inside the package and
 * never leaves it: this module exports the validator, the plain types and the generated JSON Schema.
 *
 * Validation is strict. A key the manifest does not define is an error named by its path, and only `x-<app>` keys are
 * allowed beyond the manifest's own. The rules a schema cannot express alone — the host range, a commit target that
 * plans, one pinned method, a source id in the plugin's namespace, two services with one label — are checked here too,
 * so a consumer needs no second pass.
 */
import * as z from "zod"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { ERROR_CODES, EVENT_KINDS, FACT_TYPES, isEventKindIn } from "../internal/events.ts"
import { inlineOutputSchema, isExtensionOutput, isOutputName } from "../outputs.ts"
import type { Checked, Validator } from "../internal/checked.ts"
import { costSchema, dailyLimitSchema } from "../internal/cost.ts"
import { operationIdFieldNameProblem, operationIdFieldSchemaProblem } from "../internal/operation-id.ts"
import { paramSchemaProblems } from "../internal/param-schema.ts"
import { surrogateProblem } from "../grant/text.ts"
import { canonicalJson, manifestHash } from "./canonical.ts"
import { URL_SCHEMES_MAX, urlSchemeProblem } from "./url-schemes.ts"
import {
  ACTION_EFFECTS,
  ACTION_EVENT_FIELDS,
  ACCOUNT_MECHANISMS,
  AUDIENCE_NAME,
  AUDIENCES_LIMIT,
  DETAIL_FIELDS,
  ERROR_SURFACES,
  EXTENSION_KEY,
  MANIFEST_VERSION,
  MAX_BYTES_DEFAULT,
  MAX_BYTES_LIMIT,
  METHOD_ACCOUNTS,
  METHOD_CLASSES,
  METHOD_EFFECTS,
  OPENCODE_RANGE,
  PLUGIN_NAME,
  SCOPE_KEY_KINDS,
  SERVICE_CAPABILITIES,
  SERVICE_HOST_CAPABILITIES,
  SERVICE_ID_MAX,
  SERVICE_LABEL_MAX,
  SERVICE_NAME_MAX,
  SERVICE_PROTOCOL,
  SOURCE_CATEGORIES,
  SOURCE_SIGNALS,
  TESTED_OPENCODE,
  TOOL_LIST_EVENTS,
  isSharePreview,
  type ActionItem,
  type InstalledManifest,
  type Manifest,
  type MethodItem,
  type SourceItem,
} from "./types.ts"

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** The most characters a name, an operation or a line may take. */
const METHOD_NAME = /^[a-z][a-z0-9_]*$/
const MCP_METHOD_NAME = /^mcp:(?:[A-Za-z0-9][A-Za-z0-9_.-]{0,99}|\*)$/
const SOURCE_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/
/** A source prefix: one or more dotted lowercase segments, such as `gws` or `gws.gmail`. */
const SOURCE_PREFIX = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$/
const SCOPE_KEY = /^[a-z][a-z0-9_]{0,31}$/
const OPERATION = /^[A-Za-z][A-Za-z0-9._-]{0,199}$/
const CONTROL_TEXT = /[\u0000-\u001f\u007f-\u009f]/
/** A short contract sentence or label: non-empty, bounded, no control character and well-formed Unicode. */
const contractText = (max: number, what: string) =>
  z.string().min(1).max(max).refine((value) => !CONTROL_TEXT.test(value) && surrogateProblem(value) === undefined, {
    error: `${what} must be well-formed text without control characters`,
  })
const jsonScalar = (value: unknown): boolean => value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number"
/** Why a JSON value is an empty restriction, or nothing. Mirrors the read policy's runtime rule for defaults. */
function emptyJsonValueProblem(value: unknown, where: string): string | undefined {
  if (typeof value === "string") return value.length === 0 ? `${where} must not be empty` : undefined
  if (Array.isArray(value)) {
    if (value.length === 0) return `${where} must not be empty`
    for (let index = 0; index < value.length; index++) {
      const problem = emptyJsonValueProblem(value[index], `${where}[${index}]`)
      if (problem !== undefined) return problem
    }
    return undefined
  }
  if (plain(value)) {
    const keys = Object.keys(value)
    if (keys.length === 0) return `${where} must not be empty`
    for (const key of keys) {
      const problem = emptyJsonValueProblem(value[key], `${where}.${key}`)
      if (problem !== undefined) return problem
    }
  }
  return undefined
}
const HOST = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/
const SCHEME = /^[a-z][a-z0-9+.-]{0,31}$/
/**
 * An identity service a source's actor ids belong to: one or more lowercase letters, digits or hyphens, starting and
 * ending with a letter or digit. One letter passes, and a trailing hyphen does not. The lookahead refuses the schemes
 * that name an address rather than a service (`mailto`, `tel`, `domain`, `http`, `https`, `urn`, `email`), because
 * Identity would key the tuple on an address and turn the observed address into the subject. It is one pattern, so the
 * published JSON Schema enforces the same rule as `checkManifest`.
 */
const SERVICE_NAME = /^(?!(?:mailto|tel|domain|http|https|urn|email)$)[a-z](?:[a-z0-9-]*[a-z0-9])?$/
const VENDOR_ID = /^[a-z][a-z0-9-]{0,31}$/
const DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/
const ICON_TYPE = /^image\/[a-z0-9][a-z0-9.+-]*$/
const FILE_PATH = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*\.md$/
const CATALOGUE_PATH = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*\.json$/
const SHA256_HEX = /^[0-9a-f]{64}$/
const ERROR_CODE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/
const PROFILE_REF = "#/options/properties/accounts/additionalProperties"

const nonEmpty = (max: number) => z.string().min(1).max(max).regex(/\S/)

const vendor = z
  .strictObject({
    id: z.string().regex(VENDOR_ID, { error: "must be a lowercase vendor id such as google" }),
    name: nonEmpty(80),
    domain: z.string().regex(DOMAIN, { error: "must be a domain such as google.com, with no scheme or path" }),
  })
  .describe("Who makes the provider the plugin talks to.")

const icon = z
  .strictObject({
    src: z.string().min(1).max(200).describe("A path inside the installed package, such as assets/icon.svg."),
    type: z.string().regex(ICON_TYPE, { error: "must be an image MIME type such as image/svg+xml" }),
  })
  .describe("One icon the package ships.")

const host = z.strictObject({
  opencode: z.literal(OPENCODE_RANGE),
  tested: z.array(z.literal(TESTED_OPENCODE)).max(1).describe("Verified stock releases only. Empty pending verification."),
})

const plugin = z
  .strictObject({
    name: z.string().regex(PLUGIN_NAME, { error: "must be 1 to 31 lowercase letters or digits, with no hyphen" }),
    title: nonEmpty(80),
    summary: nonEmpty(300),
    vendor,
    icons: z.array(icon).min(1).describe("At least one icon; a consumer picks the size it needs."),
    host,
    localMachine: z.literal(true).optional().describe("Explicit local-machine opt-in: write and export follow the person's rules, while send, share, delete, admin and spending tools force a fresh question."),
  })
  .describe("The plugin's identity, title, summary, vendor, icons and OpenCode range.")

const ATTRIBUTION_HEADER = /^[A-Za-z][A-Za-z0-9-]{0,63}$/

const accountsAttribution = z
  .strictObject({
    kind: z.enum(["none", "on_behalf_of"]),
    header: z
      .string()
      .regex(ATTRIBUTION_HEADER, { error: "must be an HTTP header name such as X-On-Behalf-Of" })
      .optional(),
  })
  .superRefine((value, context) => {
    if (value.kind === "none" && value.header !== undefined) {
      context.addIssue({ code: "custom", path: ["header"], message: 'cannot declare header when attribution.kind is "none"' })
    }
  })

const accountsInfo = z
  .strictObject({
    via: z.enum(ACCOUNT_MECHANISMS),
    profile: z
      .strictObject({ $ref: z.literal(PROFILE_REF, { error: `must be { "$ref": "${PROFILE_REF}" }` }) })
      .describe("A JSON-Schema $ref to the profile schema in options.")
      .optional(),
    dynamicProfile: z
      .record(z.string(), z.unknown())
      .describe("Optional closed JSON Schema governing runtime-added account profiles (accounts_add), separate from static options.accounts.")
      .optional(),
    owner: z.string().regex(SCHEME, { error: "must be a scheme such as mailto" }),
    attribution: accountsAttribution.optional(),
  })
  .describe("How accounts work. Absent: the plugin signs in to nothing.")

/**
 * A host a plugin calls: the `urlHosts` pattern, and a last label that carries a letter, so `1.2.3.4` is refused as
 * the IPv4 address it is rather than read as a DNS name.
 */
const EGRESS_HOST = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/

const egressHost = z
  .string()
  .min(1)
  .max(253, { error: "must be at most 253 characters, the longest a DNS name may be" })
  .regex(EGRESS_HOST, {
    error: "must be a lowercase DNS name ending in a name label with a letter, or *. before one for its subdomains, with no scheme, port or path and no IPv4 address",
  })
  .describe("A host the plugin calls.")

const egress = z
  .strictObject({
    hosts: z
      .array(egressHost)
      .min(1)
      .describe("Every host the plugin's code, or a binary it runs, calls to read or act. Not a host it only displays as a link."),
    authorization: z
      .array(egressHost)
      .describe("The authorisation server and token endpoint hosts a sign-in uses. Empty when sign-in is a key."),
  })
  .superRefine((value, context) => {
    for (const field of ["hosts", "authorization"] as const) {
      if (new Set(value[field]).size !== value[field].length) {
        context.addIssue({ code: "custom", path: [field], message: "must not repeat a host" })
      }
    }
  })
  .describe("The hosts the plugin calls, and the authorisation server a sign-in uses. Absent: it declares none.")

const methodName = z
  .string()
  .refine((value) => METHOD_NAME.test(value) || MCP_METHOD_NAME.test(value), {
    error: "must be a method name such as events_list, or mcp:<tool> / mcp:*",
  })

const methodItem = z
  .strictObject({
    class: z.enum(METHOD_CLASSES),
    description: z.string().min(1).optional().describe("The tool's description. Not on mcp:*, which has no one tool."),
    input: z.record(z.string(), z.unknown()).optional().describe("The tool's input, as JSON Schema 2020-12. Not on mcp:*, which has no one tool."),
    accounts: z.enum(METHOD_ACCOUNTS).optional().describe("optional when the method takes an account, none when it does not. Defaults to none."),
    operations: z.array(z.string().regex(OPERATION, { error: "must be a provider operation of letters, digits, dots, underscores or hyphens" })).min(1).optional(),
    plans: z.literal(true).optional().describe("The method dry-runs a change and answers { planId, method }."),
    commits: methodName.optional().describe("The planning method this method commits. It then takes only { planId }."),
    operationIdField: z.string().optional().describe("The optional input field that carries a stable caller operation id for a grantless direct write."),
    effect: z.enum(METHOD_EFFECTS).optional().describe("A narrowing of the access setting: ask or deny, never allow."),
    pinned: z.literal(true).optional().describe("The one method Code Mode sends on every turn. None by default."),
    intent: z.literal(true).optional().describe("True for an evidence-gated escape-hatch method that accepts a short intent string."),
  })
  .superRefine((value, context) => {
    if (value.plans === true && value.commits !== undefined) context.addIssue({ code: "custom", path: ["commits"], message: "a method either plans a change or commits one, not both" })
    if (value.commits !== undefined && value.intent === true) context.addIssue({ code: "custom", path: ["intent"], message: "a commit method takes only { planId } and cannot declare intent" })
    if (value.commits !== undefined && !METHOD_NAME.test(value.commits)) {
      context.addIssue({ code: "custom", path: ["commits"], message: "must name a declared method" })
    }
    if (value.operations !== undefined && new Set(value.operations).size !== value.operations.length) {
      context.addIssue({ code: "custom", path: ["operations"], message: "must not repeat an operation" })
    }
    if (value.operationIdField !== undefined) {
      const fieldProblem = operationIdFieldNameProblem(value.operationIdField)
      if (fieldProblem !== undefined) context.addIssue({ code: "custom", path: ["operationIdField"], message: fieldProblem })
      if (value.class !== "write") {
        context.addIssue({ code: "custom", path: ["operationIdField"], message: "only a write method may declare operationIdField" })
      }
      if (value.plans === true || value.commits !== undefined) {
        context.addIssue({ code: "custom", path: ["operationIdField"], message: "a direct write without plans or commits is required for operationIdField" })
      }
      if (fieldProblem === undefined && value.input !== undefined) {
        const schemaProblem = operationIdFieldSchemaProblem(value.input, value.operationIdField)
        if (schemaProblem !== undefined) context.addIssue({ code: "custom", path: ["input"], message: schemaProblem })
      }
    }
  })
  .describe("One callable: a contract method, a plugin tool or a pass-through MCP tool.")

const serviceProduct = z
  .strictObject({
    id: nonEmpty(SERVICE_ID_MAX),
    label: nonEmpty(SERVICE_LABEL_MAX),
  })
  .describe("A product a person turns on or off, such as Gmail. Sources with the same id are one service with one label.")

const serviceName = z
  .string()
  .min(1)
  .max(SERVICE_NAME_MAX, { error: `must be at most ${SERVICE_NAME_MAX} characters` })
  .regex(SERVICE_NAME, { error: "must be an identity service such as slack or google: lowercase letters, digits and hyphens, starting and ending with a letter or digit, and never an address scheme such as mailto" })
  .describe("An identity service a source's actor ids belong to, such as slack or google.")

const cost = costSchema

const scopeKeyName = z.string().regex(SCOPE_KEY, { error: "must be a lowercase scope key such as channels" })
const scopeCardinality = z
  .strictObject({
    min: z.number().int().min(1).optional().describe("The fewest values a restriction may hold."),
    max: z.number().int().min(1).optional().describe("The most values a restriction may hold."),
  })
  .superRefine((value, context) => {
    if (value.min !== undefined && value.max !== undefined && value.min > value.max) {
      context.addIssue({ code: "custom", path: ["min"], message: "min is greater than max" })
    }
  })
  .describe("Published cardinality bounds for a set or array restriction.")
const scopeKeyDescriptor = z
  .strictObject({
    key: scopeKeyName,
    kind: z.enum(SCOPE_KEY_KINDS).describe("set: a list of exact strings; scalar: one JSON scalar; opaque: an exact JSON value."),
    independent: z.boolean().optional().describe("Only on a set: true allows a request subset within the granted set. Default false."),
    dynamic: z.boolean().optional().describe("True when membership can change over time; dynamic dimensions require exact equality. Default false."),
    cardinality: scopeCardinality.optional(),
    default: z.unknown().optional().describe("Published default value. Omission still inherits the grant."),
    describe: contractText(200, "describe"),
  })
  .superRefine((value, context) => {
    if (value.kind !== "set" && value.independent === true) {
      context.addIssue({ code: "custom", path: ["independent"], message: "independent is only declared on a set key" })
    }
    if (value.cardinality !== undefined && value.kind === "scalar") {
      context.addIssue({ code: "custom", path: ["cardinality"], message: "cardinality is not supported on a scalar key" })
    }
    if (value.default !== undefined) {
      const fallback = value.default
      const min = value.cardinality?.min
      const max = value.cardinality?.max
      if (value.kind === "set") {
        if (!Array.isArray(fallback) || fallback.length === 0) {
          context.addIssue({ code: "custom", path: ["default"], message: "default must be a non-empty list of strings for a set key" })
        } else {
          const items: string[] = []
          let valid = true
          for (const [index, item] of fallback.entries()) {
            if (typeof item !== "string" || item.length === 0 || item.length > 200 || CONTROL_TEXT.test(item) || surrogateProblem(item) !== undefined) {
              context.addIssue({ code: "custom", path: ["default", index], message: "default items must be non-empty well-formed strings of at most 200 characters" })
              valid = false
            } else {
              items.push(item)
            }
          }
          if (valid) {
            const count = new Set(items).size
            if (min !== undefined && count < min) context.addIssue({ code: "custom", path: ["default"], message: `default has ${count} values, under the declared minimum ${min}` })
            if (max !== undefined && count > max) context.addIssue({ code: "custom", path: ["default"], message: `default has ${count} values, over the declared maximum ${max}` })
          }
        }
      } else if (value.kind === "scalar") {
        if (!jsonScalar(fallback)) context.addIssue({ code: "custom", path: ["default"], message: "default must be a JSON scalar for a scalar key" })
        else if (typeof fallback === "string") {
          if (fallback.length === 0) context.addIssue({ code: "custom", path: ["default"], message: "default must not be empty for a scalar key" })
          else if (fallback.length > 200 || CONTROL_TEXT.test(fallback) || surrogateProblem(fallback) !== undefined) {
            context.addIssue({ code: "custom", path: ["default"], message: "default must be well-formed text of at most 200 characters for a scalar key" })
          }
        }
      } else if (value.kind === "opaque") {
        const empty = emptyJsonValueProblem(fallback, "default")
        if (empty !== undefined) context.addIssue({ code: "custom", path: ["default"], message: empty })
        if (value.cardinality !== undefined && !Array.isArray(fallback)) {
          context.addIssue({ code: "custom", path: ["default"], message: "default must be an array when an opaque key declares cardinality" })
        }
        if (Array.isArray(fallback)) {
          if (min !== undefined && fallback.length < min) context.addIssue({ code: "custom", path: ["default"], message: `default has ${fallback.length} values, under the declared minimum ${min}` })
          if (max !== undefined && fallback.length > max) context.addIssue({ code: "custom", path: ["default"], message: `default has ${fallback.length} values, over the declared maximum ${max}` })
        }
      }
    }
  })
  .describe("One declared scope key: its normalisation, cardinality, default and meaning.")
const scopeKey = z.union([scopeKeyName, scopeKeyDescriptor]).describe("A bare scope key name (exact non-independent set) or a strict descriptor.")
const scope = z
  .strictObject({
    keys: z
      .array(scopeKey)
      .min(1)
      .describe("The keys a person confirms: labels, channels, repositories. A bare name is an exact non-independent set."),
    describe: contractText(200, "scope describe"),
    suggest: z
      .strictObject({ method: methodName, operations: z.array(z.string().regex(OPERATION)).min(1).optional() })
      .describe("The read-only method that lists the values a person may pick.")
      .optional(),
  })
  .superRefine((value, context) => {
    const seen = new Set<string>()
    for (const [index, entry] of value.keys.entries()) {
      const key = typeof entry === "string" ? entry : entry.key
      if (seen.has(key)) context.addIssue({ code: "custom", path: ["keys", index], message: `"${key}" is declared twice` })
      seen.add(key)
    }
  })
  .describe("What a person confirms at consent.")

const cadence = z
  .strictObject({
    providerMinMinutes: z.number().int().positive().optional(),
    suggestMinutes: z.number().int().positive().optional(),
  })
  .describe("The provider's floor between reads, and a suggested cadence, in minutes.")

const detail = z
  .strictObject({
    id: z.string().regex(SOURCE_ID, { error: "must be a dotted, lowercase detail id such as gws.gmail.message" }),
    method: methodName,
    from: z.array(z.enum(DETAIL_FIELDS)).min(1).describe("The event fields the detail's input comes from: identifiers, never the event's prose."),
  })
  .describe("One follow-up read of an event's detail.")

const sourceBase = {
  id: z.string().regex(SOURCE_ID, { error: "must be a dotted, lowercase source id such as gws.gmail" }),
  category: z.enum(SOURCE_CATEGORIES).describe("The semantic category of what the source reads, such as email, chat or document."),
  method: methodName.describe("The declared method that reads this source."),
  input: z.record(z.string(), z.unknown()).optional().describe("The fixed input that selects this source."),
  service: serviceProduct.optional(),
  identityService: serviceName.optional(),
  operations: z.array(z.string().regex(OPERATION, { error: "must be a provider operation" })).min(1)
    .refine((ops) => new Set(ops).size === ops.length, "must not repeat an operation")
    .meta({ uniqueItems: true }),
  scope: scope.optional(),
  cadence: cadence.optional(),
  signals: z.array(z.enum(SOURCE_SIGNALS)).min(1).optional(),
  private: z.boolean(),
  cost,
  dailyLimit: dailyLimitSchema.optional(),
  maxBytes: z.number().int().positive().max(MAX_BYTES_LIMIT, { error: `must be at most ${MAX_BYTES_LIMIT} (1 MB)` }).optional(),
  details: z.array(detail).min(1).optional(),
  facts: z.array(z.enum(FACT_TYPES)).min(1).optional(),
  hints: z.array(z.string().max(200).regex(FILE_PATH, { error: "must be a relative path in the package ending in .md" })).min(1).optional(),
  urlHosts: z
    .array(z.string().regex(HOST, { error: "must be a lowercase domain, or *. and a domain for its subdomains" }))
    .min(1)
    .optional()
    .describe("The hosts an event's url and thumbnail may point at."),
}

const eventsSource = z
  .strictObject({
    ...sourceBase,
    kind: z.literal("events"),
    reads: z.string().describe("A core event kind, or x-<name>/<kind>."),
    thumbnails: z.literal(true).optional().describe("The source can answer an event's thumbnail (#42). Requires urlHosts."),
    urlSchemes: z
      .array(z.string())
      .min(1)
      .max(URL_SCHEMES_MAX)
      .optional()
      .describe("The schemes besides https that an event's url may use, such as tg."),
  })
  .superRefine((value, context) => {
    if (value.thumbnails === true && value.urlHosts === undefined) context.addIssue({ code: "custom", path: ["thumbnails"], message: "a source that declares thumbnails must declare urlHosts" })
    if (value.signals !== undefined && new Set(value.signals).size !== value.signals.length) context.addIssue({ code: "custom", path: ["signals"], message: "must not repeat a signal" })
    if (value.details !== undefined && new Set(value.details.map((entry) => entry.id)).size !== value.details.length) context.addIssue({ code: "custom", path: ["details"], message: "must not repeat a detail id" })
    if (value.urlSchemes !== undefined) {
      for (const [index, scheme] of value.urlSchemes.entries()) {
        const problem = urlSchemeProblem(scheme)
        if (problem !== null) context.addIssue({ code: "custom", path: ["urlSchemes", index], message: problem })
      }
      if (new Set(value.urlSchemes).size !== value.urlSchemes.length) context.addIssue({ code: "custom", path: ["urlSchemes"], message: "must not repeat a scheme" })
    }
  })
  .describe("An events source: append-only items read with a cursor.")

const paramBinding = z
  .discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("scope"), key: scopeKeyName.describe("A scope key the source declares.") }),
    z.strictObject({ kind: z.literal("trusted") }),
    z.strictObject({
      kind: z.literal("authority"),
      capability: contractText(100, "capability").describe("The host-verified capability this param requires."),
    }),
  ])
  .describe("How a read-time param is authorised: a granted scope key, trusted host resolution, or a host-verified capability.")
const paramSpec = z
  .looseObject({
    binding: paramBinding.optional().describe("Published binding for this param. Absent only when relative: true or me: true implies trusted."),
    relative: z.boolean().optional().describe("The param resolves a relative time or a window at read time."),
    me: z.boolean().optional().describe("The param may be $me, the signed-in account."),
    required: z.union([z.boolean(), z.array(z.string())]).optional().describe("True when every read must supply it; a JSON Schema required list is part of the schema."),
    describe: contractText(200, "param describe").optional().describe("The sentence a person reads for this param."),
  })
  .describe("One param: a JSON Schema 2020-12 with optional annotations and a binding beside it.")

const snapshotSource = z
  .strictObject({
    ...sourceBase,
    kind: z.literal("snapshot"),
    output: z.string().describe("A registry output name such as agenda, or x-<namespace>/<name>."),
    outputSchema: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("The output's JSON Schema 2020-12 on an x- output, which the registry does not hold. A registry output keeps the registry's schema and refuses the key."),
    params: z
      .record(z.string().min(1), paramSpec)
      .optional()
      .describe("The params a consumer supplies at read time, each with a JSON Schema. Absent: the source takes none."),
  })
  .superRefine((value, context) => {
    const output = value.output
    if (!isOutputName(output) && !isExtensionOutput(output)) context.addIssue({ code: "custom", path: ["output"], message: `"${output}" is not a registered output and not an x-<namespace>/<name>` })
    if (isOutputName(output) && value.outputSchema !== undefined) {
      context.addIssue({ code: "custom", path: ["outputSchema"], message: `"${output}" is a registry output, so it keeps the registry's schema and the source does not state one` })
    }
    if (isExtensionOutput(output) && value.outputSchema !== undefined) {
      for (const problem of inlineProblems(value.outputSchema)) context.addIssue({ code: "custom", path: ["outputSchema"], message: problem })
    }
    if (value.signals !== undefined && new Set(value.signals).size !== value.signals.length) context.addIssue({ code: "custom", path: ["signals"], message: "must not repeat a signal" })
    if (value.details !== undefined) context.addIssue({ code: "custom", path: ["details"], message: "only an events source has detail reads" })
    const scopeKeys = new Set((value.scope?.keys ?? []).map((entry) => (typeof entry === "string" ? entry : entry.key)))
    for (const [name, spec] of Object.entries(value.params ?? {})) {
      const relative = spec.relative === true
      const me = spec.me === true
      const binding = spec.binding
      const rawDefault = (spec as Record<string, unknown>)["default"]
      if (me && Object.hasOwn(spec, "default") && rawDefault !== "$me") {
        context.addIssue({ code: "custom", path: ["params", name, "default"], message: 'a me: true param default must be "$me" so it maps to the trusted signed-in owner' })
      }
      if (binding === undefined) {
        if (!relative && !me) {
          context.addIssue({ code: "custom", path: ["params", name, "binding"], message: "a param needs a binding; only relative: true or me: true implies trusted" })
        }
        continue
      }
      if (binding.kind === "scope") {
        if (!scopeKeys.has(binding.key)) {
          context.addIssue({ code: "custom", path: ["params", name, "binding", "key"], message: "must name a scope key this source declares" })
        }
      } else if (binding.kind === "trusted") {
        if (!relative && !me) {
          context.addIssue({ code: "custom", path: ["params", name, "binding"], message: "a trusted binding requires relative: true or me: true" })
        }
      }
      if ((relative || me) && binding.kind !== "trusted") {
        context.addIssue({ code: "custom", path: ["params", name, "binding"], message: "conflicts with relative/me; a relative or $me param uses the trusted binding" })
      }
    }
  })
  .describe("A snapshot source: the latest state, read on demand.")

const source = z.discriminatedUnion("kind", [eventsSource, snapshotSource]).describe("A source: an events feed or a snapshot.")

const eventKind = z
  .string()
  .refine((value) => (EVENT_KINDS as readonly string[]).includes(value) || /^x-[a-z][a-z0-9-]{0,31}\/[a-z][a-z0-9-]{0,31}$/.test(value), {
    error: `must be one of ${EVENT_KINDS.join(", ")}, or x-<plugin>/<kind>`,
  })
const actionEventField = z.union([
  z.enum(ACTION_EVENT_FIELDS),
  z.string().regex(/^ids\.[a-zA-Z][a-zA-Z0-9_]{0,63}$/, { error: "must be one of the event fields, or ids.<key> with a lowercase or camelCase key of at most 64 characters" }),
])

const actionEventBinding = z
  .strictObject({
    kind: z
      .union([eventKind, z.array(eventKind).min(1).max(32)])
      .optional()
      .describe("The event kind, or a list of specific event kinds, that fills the action's input."),
    kinds: z
      .array(eventKind)
      .min(1)
      .max(32)
      .optional()
      .describe("One or more specific event kinds that fill the action's input."),
    input: z
      .record(z.string().min(1).max(128), actionEventField)
      .refine((value) => Object.keys(value).length > 0, { error: "must name at least one input field" })
      .describe("The action input's fields, each mapped to the event field it comes from."),
    promptField: z
      .string()
      .min(1)
      .max(128)
      .optional()
      .describe("The action input property for the person's own words; it is not filled from the event."),
  })
  .superRefine((value, context) => {
    if (value.kind === undefined && value.kinds === undefined) {
      context.addIssue({ code: "custom", path: ["kind"], message: "must declare kind or kinds" })
    }
    if (Array.isArray(value.kind) && new Set(value.kind).size !== value.kind.length) {
      context.addIssue({ code: "custom", path: ["kind"], message: "must not repeat an event kind" })
    }
    if (value.kinds !== undefined && new Set(value.kinds).size !== value.kinds.length) {
      context.addIssue({ code: "custom", path: ["kinds"], message: "must not repeat an event kind" })
    }
  })
  .describe("An event kind or kinds and the action input fields they fill.")

const actionAppliesTo = z
  .strictObject({
    sources: z
      .array(
        z
          .string()
          .max(128)
          .regex(SOURCE_PREFIX, { error: "must be a dotted, lowercase source prefix such as gws.gmail" }),
      )
      .min(1)
      .describe("The source prefixes the action writes to."),
    events: z.array(actionEventBinding).min(1).optional().describe("The event kinds that fill the action's input."),
  })
  .superRefine((value, context) => {
    if (new Set(value.sources).size !== value.sources.length) context.addIssue({ code: "custom", path: ["sources"], message: "must not repeat a source prefix" })
  })
  .describe("What an action acts on: source prefixes, and optionally how an event fills its input.")

const action = z
  .strictObject({
    id: z.string().regex(SOURCE_ID, { error: "must be a dotted, lowercase action id such as gws.gmail.send" }),
    title: nonEmpty(80).describe("The name a person reads, such as Send reply."),
    description: nonEmpty(500).describe("What the action does, in one sentence."),
    reversible: z.boolean(),
    undo: z.string().regex(SOURCE_ID).optional().describe("The id of a separate undo action."),
    appliesTo: actionAppliesTo.optional(),
    effects: z.union([
      z.array(z.literal("local")).length(1),
      z.array(z.enum(ACTION_EFFECTS).exclude(["local"])).min(1).max(3)
        .refine((items) => new Set(items).size === items.length, "effects must be unique")
        .meta({ uniqueItems: true }),
    ]),
    preview: methodName.describe("The declared method that previews the action. It writes nothing."),
    commit: methodName.describe("The declared method that commits the action. A different method from preview."),
    input: z.record(z.string(), z.unknown()).describe("JSON Schema 2020-12 for the caller's input."),
    output: z.record(z.string(), z.unknown()).describe("JSON Schema 2020-12 for the answer's output."),
  })
  .describe("One write an app can offer a person.")

const events = z
  .strictObject({
    changed: z.strictObject({}).optional().describe("The plugin knows a source changed."),
    status: z.strictObject({}).optional().describe("The plugin's state changed."),
    account: z.strictObject({}).optional().describe("An account signed in, out, or needs sign-in."),
  })
  .describe("The bus events the plugin emits. Each is declared with an empty object.")

const telemetryField = z
  .strictObject({
    catalogue: z
      .string()
      .min(1)
      .max(200)
      .regex(CATALOGUE_PATH, { error: "must be a relative JSON path inside the package, such as telemetry/catalogue.json" })
      .refine((value) => !value.split("/").some((segment) => segment === "." || segment === ".."), {
        error: "must not contain . or .. path segments",
      })
      .describe("Relative path inside the package to the plugin's brick telemetry catalogue."),
    sha256: z
      .string()
      .regex(SHA256_HEX, { error: "must be 64 lower-case hexadecimal digits" })
      .optional()
      .describe("Optional SHA-256 hex digest of the catalogue file."),
  })
  .describe("Optional telemetry catalogue declaration for plugin.<plugin>.<event>@<version> events.")

const errorItem = z
  .strictObject({
    surface: z.enum(ERROR_SURFACES),
    meaning: z
      .string()
      .min(1)
      .max(200)
      .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), { error: "must be one line of plain text" }),
  })
  .describe("One error code the plugin declares beyond the contract's table.")

const errorsField = z
  .record(z.string(), errorItem)
  .superRefine((codes, context) => {
    for (const name of Object.keys(codes)) {
      if (!ERROR_CODE.test(name) || name.length > 40) context.addIssue({ code: "custom", path: [name], message: "must be an upper-case code of at most 40 characters, such as SKILLS_INVALID" })
      else if ((ERROR_CODES as readonly string[]).includes(name)) context.addIssue({ code: "custom", path: [name], message: "is in the contract's error table already, so the plugin does not declare it" })
    }
  })
  .describe("The plugin's own error codes, beyond the contract's table (§12). Absent: the plugin uses only the contract's.")

/** A JSON Schema this package can read, or the problems with it. */
function jsonSchemaProblems(schema: unknown, what: string): string[] {
  const inline = inlineOutputSchema(schema)
  return inline.check === undefined ? [`${what} ${inline.problem}`] : []
}

/** The problems a JSON Schema a source states inline has, as the message under `outputSchema`. */
function inlineProblems(schema: unknown): string[] {
  const inline = inlineOutputSchema(schema)
  return inline.check === undefined ? [inline.problem ?? "must be a JSON Schema object"] : []
}

/** The options schema's own rules: an object, `access`, and the plugin's extras that the manifest promises. */
function optionProblems(schema: unknown): { path: string[]; message: string }[] {
  if (!plain(schema)) return [{ path: [], message: "options must be a JSON Schema object" }]
  if (schema["type"] !== "object") return [{ path: ["type"], message: 'options must be a JSON Schema object, with "type": "object"' }]
  const properties = schema["properties"]
  if (!plain(properties)) return [{ path: ["properties"], message: "must be a JSON Schema object with properties, including access" }]
  const problems: { path: string[]; message: string }[] = []
  if (!Object.hasOwn(properties, "access")) problems.push({ path: ["properties", "access"], message: "the options schema must include access" })
  else if (!plain(properties["access"]) && typeof properties["access"] !== "boolean") problems.push({ path: ["properties", "access"], message: "must be a JSON Schema object" })
  for (const key of ["access", "accounts", "allowUntestedHost"] as const) {
    const property = properties[key]
    if (property !== undefined && !plain(property) && typeof property !== "boolean") problems.push({ path: ["properties", key], message: "must be a JSON Schema object" })
  }
  if (problems.length > 0) return problems
  try {
    z.fromJSONSchema(schema as never)
  } catch (error) {
    const reason = error instanceof Error ? error.message.replace(/\s+/g, " ").slice(0, 200) : "it cannot be read"
    problems.push({ path: [], message: `options must be a JSON Schema 2020-12 object: ${reason}` })
  }
  return problems
}

const versionField = z.literal(MANIFEST_VERSION)
const optionsField = z.record(z.string(), z.unknown()).describe("JSON Schema 2020-12 of the plugin's options. It must include access.")
const audiencesField = z
  .array(
    z
      .string()
      .regex(AUDIENCE_NAME, { error: "must be a lowercase service audience such as artifacts or models" }),
  )
  .min(1)
  .max(AUDIENCES_LIMIT, { error: `must declare at most ${AUDIENCES_LIMIT} audiences` })
  .superRefine((values, context) => {
    if (new Set(values).size !== values.length) context.addIssue({ code: "custom", path: [], message: "must not repeat an audience" })
  })
  .describe("Service audiences this plugin requests short-lived resource tokens for via resourceToken(audience). Absent: it requests none.")

const serviceInfoField = z
  .strictObject({
    protocol: z.literal(SERVICE_PROTOCOL, { error: `must be ${SERVICE_PROTOCOL} in version 2 of the contract` }),
    capabilities: z
      .array(z.enum(SERVICE_CAPABILITIES))
      .min(1)
      .superRefine((values, context) => {
        if (new Set(values).size !== values.length) context.addIssue({ code: "custom", path: [], message: "must not repeat a capability" })
      })
      .describe("Host-embedding capabilities this service plugin offers."),
    requires: z
      .array(z.enum(SERVICE_HOST_CAPABILITIES))
      .min(1)
      .superRefine((values, context) => {
        if (new Set(values).size !== values.length) context.addIssue({ code: "custom", path: [], message: "must not repeat a host capability" })
      })
      .optional()
      .describe("Host capabilities this service plugin requires; a host without one refuses with HOST_UNTESTED."),
  })
  .describe("Host-neutral service-embedding declaration. Absent: the plugin is not a host-embedded service plugin.")

/**
 * OpenCode 2.6.7's tool-name normalisation (`core/src/tool/runtime.ts:300`): every character outside letters, digits,
 * `_` and `-` becomes `_`. Two MCP tool names that normalise to the same effective action would collide on the host, so
 * a manifest refuses both, at both declared names. The comparison folds case because OpenCode's permission matcher is
 * case-insensitive on Windows (`core/src/util/wildcard.ts`; the installed `chunks/model-resolver-rv14dqc6.js:17` adds
 * the `i` flag when `process.platform === "win32"`), so names that differ only in case would collide there.
 * `mcp:*` is a wildcard, not a tool name, and is excluded.
 */
const normalizedMCPTool = (tool: string): string => tool.replace(/[^A-Za-z0-9_-]/g, "_").toLowerCase()

const guestToolsField = z
  .array(z.string().regex(METHOD_NAME, { error: "must be a tool name such as done" }))
  .max(64)
  .describe("Tools a plugin's helper adds on another machine, such as the guest's done tool. They are names for T0, not methods this plugin registers.")

const methodsField = z
  .record(methodName, methodItem)
  .superRefine((methods, context) => {
    const wildcard = methods["mcp:*"]
    for (const field of ["description", "input", "intent"] as const) {
      if (wildcard?.[field] === undefined) continue
      context.addIssue({
        code: "custom",
        path: ["mcp:*", field],
        message: `mcp:* is a wildcard and has no one tool, so it cannot carry a ${field === "description" ? "description" : field === "input" ? "input schema" : "intent flag"}; put it on an mcp:<tool> row`,
      })
    }
    const groups = new Map<string, string[]>()
    for (const name of Object.keys(methods)) {
      if (!name.startsWith("mcp:") || name === "mcp:*") continue
      const tool = name.slice("mcp:".length)
      const effective = normalizedMCPTool(tool)
      const group = groups.get(effective)
      if (group === undefined) groups.set(effective, [name])
      else group.push(name)
    }
    for (const [effective, names] of groups) {
      if (names.length < 2) continue
      for (const name of names) {
        context.addIssue({
          code: "custom",
          path: [name],
          message: `collides with ${names.filter((other) => other !== name).join(", ")}: OpenCode's tool action is ${effective} (punctuation becomes _, and Windows matches case-insensitively)`,
        })
      }
    }
  })
  .describe("Every callable, including pass-through MCP tools.")
const sourcesField = z.array(source)
const actionsField = z.array(action)
const eventsField = events

/**
 * Whether the plugin's tool list is stable, or the closed list of events that change it (§4). A host keeps its listing
 * unless one of these events arrives; an event outside `changesOn` never clears it. The two shapes are exclusive:
 * `stable: true` names no event, and a list that changes names at least one.
 */
const toolListField = z
  .strictObject({
    stable: z.literal(true).optional().describe("The tool list never changes after the plugin starts."),
    changesOn: z.array(z.enum(TOOL_LIST_EVENTS)).min(1).optional().describe("The closed list of events that change the tool list."),
  })
  .superRefine((value, context) => {
    if (value.stable !== true && value.changesOn === undefined) {
      context.addIssue({ code: "custom", path: [], message: "must declare stable: true, or changesOn with at least one event" })
    }
    if (value.stable === true && value.changesOn !== undefined) {
      context.addIssue({ code: "custom", path: ["changesOn"], message: "a stable tool list names no event" })
    }
    if (value.changesOn !== undefined && new Set(value.changesOn).size !== value.changesOn.length) {
      context.addIssue({ code: "custom", path: ["changesOn"], message: "must not repeat an event" })
    }
  })
  .describe("Whether the plugin's tool list is stable, or the closed list of events that change it. Absent: a host may list again on any event.")

/** The manifest's own keys, each with its schema and whether it is required. */
const FIELDS = {
  version: { schema: versionField, required: true },
  plugin: { schema: plugin, required: true },
  accounts: { schema: accountsInfo, required: false },
  audiences: { schema: audiencesField, required: false },
  service: { schema: serviceInfoField, required: false },
  egress: { schema: egress, required: false },
  options: { schema: optionsField, required: true },
  methods: { schema: methodsField, required: true },
  toolList: { schema: toolListField, required: false },
  guestTools: { schema: guestToolsField, required: false },
  sources: { schema: sourcesField, required: true },
  actions: { schema: actionsField, required: true },
  telemetry: { schema: telemetryField, required: false },
  events: { schema: eventsField, required: true },
  errors: { schema: errorsField, required: false },
} as const

/** The shape used only to generate the published JSON Schema. Values are checked field by field in `checkManifest`. */
const top = z.looseObject({
  version: versionField,
  plugin,
  accounts: accountsInfo.optional(),
  audiences: audiencesField.optional(),
  service: serviceInfoField.optional(),
  egress: egress.optional(),
  options: optionsField,
  methods: methodsField,
  toolList: toolListField.optional(),
  guestTools: guestToolsField.optional(),
  sources: sourcesField,
  actions: actionsField,
  telemetry: telemetryField.optional(),
  events: eventsField,
  errors: errorsField.optional(),
})

const asObject = (value: unknown): Record<string, unknown> | undefined => (plain(value) ? value : undefined)
const objectRecord = (value: unknown): Record<string, unknown> => asObject(value) ?? {}
const objectList = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(plain) : [])
/**
 * A callable method the manifest declares itself: an ordinary method entry, never a name inherited from
 * Object.prototype and never an `mcp:*` wildcard or `mcp:<tool>` pass-through declaration.
 */
const declaredMethod = (methods: Record<string, unknown>, name: string): Record<string, unknown> | undefined =>
  METHOD_NAME.test(name) && Object.hasOwn(methods, name) ? asObject(methods[name]) : undefined

/**
 * The rules a field's own schema cannot express: keys against paths, and the cross-references between fields. It runs
 * on the raw values, so a bad field elsewhere does not hide a stray key or an undeclared method.
 */
function crossProblems(value: Record<string, unknown>, parsed: Record<string, unknown>): string[] {
  const problems: string[] = []
  const issue = (path: (string | number)[], message: string) => problems.push(`capabilities${pathText(path)}: ${message}`)

  const plugin = asObject(parsed["plugin"]) ?? asObject(value["plugin"])
  const name = typeof plugin?.["name"] === "string" ? plugin["name"] : undefined
  const accounts = asObject(parsed["accounts"]) ?? asObject(value["accounts"])
  const methods = objectRecord(parsed["methods"] ?? value["methods"])
  /** Resolve a callable plugin method reference, refusing MCP wildcard and pass-through declarations. */
  const callable = (name: string): { readonly method?: Record<string, unknown>; readonly problem?: string } => {
    if (name.startsWith("mcp:")) {
      const kind = name === "mcp:*" ? "the MCP wildcard" : "a pass-through MCP declaration"
      return { problem: `"${name}" is ${kind}, not a callable method` }
    }
    const method = declaredMethod(methods, name)
    return method === undefined ? { problem: `"${name}" is not a declared method` } : { method }
  }

  // §11: status is every plugin's; probe belongs to every plugin with accounts.
  if (!Object.hasOwn(methods, "status")) issue(["methods", "status"], "every plugin declares status")
  if (accounts !== undefined && !Object.hasOwn(methods, "probe")) issue(["methods", "probe"], "a plugin with accounts declares probe")

  // Every options schema includes access, and accounts when the manifest declares them.
  if (value["options"] !== undefined) for (const problem of optionProblems(value["options"])) issue(["options", ...problem.path], problem.message)
  if (accounts !== undefined) {
    const options = asObject(value["options"])
    const properties = options === undefined ? undefined : asObject(options["properties"])
    if (properties === undefined) issue(["options", "properties", "accounts"], "an account-taking plugin declares accounts in its options schema")
    else if (!Object.hasOwn(properties, "accounts")) issue(["options", "properties", "accounts"], "an account-taking plugin declares accounts in its options schema")
    else {
      const accountSchema = asObject(properties["accounts"])
      if (accountSchema === undefined || !plain(accountSchema["additionalProperties"])) {
        issue(["options", "properties", "accounts", "additionalProperties"], "must define the profile schema every alias is checked against")
      }
    }
    const profile = asObject(accounts["profile"])
    if (profile !== undefined && profile["$ref"] !== PROFILE_REF) issue(["accounts", "profile", "$ref"], `must be "${PROFILE_REF}"`)
  }

  let pinned = 0
  const commitEdges = new Map<string, string[]>()
  for (const [methodNameValue, item] of Object.entries(methods)) {
    const record = objectRecord(item)
    if (methodNameValue.startsWith("mcp:")) {
      if (record["plans"] === true) issue(["methods", methodNameValue, "plans"], "a pass-through MCP declaration cannot be a plugin plan")
      if (record["commits"] !== undefined) issue(["methods", methodNameValue, "commits"], "a pass-through MCP declaration cannot commit a plugin plan")
      if (record["operationIdField"] !== undefined) issue(["methods", methodNameValue, "operationIdField"], "a pass-through MCP declaration cannot declare operationIdField")
    }
    if (record["pinned"] === true) pinned++
    if (record["input"] !== undefined) for (const problem of jsonSchemaProblems(record["input"], "input")) issue(["methods", methodNameValue, "input"], problem.replace(/^input: /, ""))
    if (record["plans"] === true && record["class"] !== "read") issue(["methods", methodNameValue, "class"], "a planning method must be class read")
    const commits = record["commits"]
    if (typeof commits === "string") {
      const target = callable(commits)
      if (target.problem !== undefined) issue(["methods", methodNameValue, "commits"], target.problem)
      else {
        if (target.method!["plans"] !== true) issue(["methods", methodNameValue, "commits"], `"${commits}" does not declare plans: true`)
        if (target.method!["class"] !== "read") issue(["methods", methodNameValue, "commits"], `"${commits}" must be class read`)
      }
      if (commits === methodNameValue) issue(["methods", methodNameValue, "commits"], "a method cannot commit itself")
      else if (!methodNameValue.startsWith("mcp:") && target.problem === undefined && target.method!["plans"] === true) {
        const edges = commitEdges.get(commits) ?? []
        edges.push(methodNameValue)
        commitEdges.set(commits, edges)
      }
    }
    const named = methodNameValue.startsWith("mcp:") ? methodNameValue.slice(4) : methodNameValue
    if (named !== "*") {
      if (/^(?:delete|remove)_/.test(named) && record["class"] !== "delete") issue(["methods", methodNameValue, "class"], "a delete_* or remove_* method must be class delete")
      if (/^(?:send|post)_/.test(named) && record["class"] !== "send") issue(["methods", methodNameValue, "class"], "a send_* or post_* method must be class send")
      // A share preview writes nothing, so it may be class read; every other share_* method widens access and is class share.
      if (/^share_/.test(named)) {
        const allowed = isSharePreview(methodNameValue) ? (record["class"] === "read" || record["class"] === "share") : record["class"] === "share"
        if (!allowed) {
          issue(["methods", methodNameValue, "class"], isSharePreview(methodNameValue) ? "a share_* preview method must be class read or class share" : "a share_* method must be class share")
        }
      }
    }
  }
  if (pinned > 1) issue(["methods"], "at most one method may be pinned")
  for (const [plan, committers] of commitEdges) {
    if (committers.length > 1) issue(["methods", plan], `is committed by more than one method (${committers.join(", ")}): a plan has one commit method`)
  }

  const guestTools = Array.isArray(parsed["guestTools"]) ? parsed["guestTools"] : []
  const seenGuestTools = new Set<string>()
  for (const [index, tool] of guestTools.entries()) {
    if (typeof tool !== "string") continue
    if (seenGuestTools.has(tool)) issue(["guestTools", index], `"${tool}" is declared twice`)
    seenGuestTools.add(tool)
    if (Object.hasOwn(methods, tool)) issue(["guestTools", index], `"${tool}" is also a declared method; a guest tool is not a host method`)
  }

  const sourceIds = new Set<string>()
  const serviceLabels = new Map<string, string>()
  for (const [index, item] of objectList(value["sources"]).entries()) {
    const id = item["id"]
    if (typeof id === "string") {
      if (name !== undefined && id.split(".")[0] !== name) issue(["sources", index, "id"], `must begin with the plugin's name "${name}"`)
      if (sourceIds.has(id)) issue(["sources", index, "id"], `"${id}" is declared twice`)
      sourceIds.add(id)
    }
    const method = item["method"]
    if (typeof method === "string") {
      const declared = callable(method)
      if (declared.problem !== undefined) issue(["sources", index, "method"], declared.problem)
      else if (declared.method!["class"] !== "read") issue(["sources", index, "method"], `"${method}" must be class read`)
    }
    const kind = item["kind"]
    if (kind === "events") {
      const reads = item["reads"]
      if (typeof reads === "string" && name !== undefined && !isEventKindIn(reads, name)) issue(["sources", index, "reads"], `must be one of ${EVENT_KINDS.join(", ")}, or x-${name}/<kind>`)
    } else if (kind === "snapshot") {
      const output = item["output"]
      if (typeof output === "string") {
        if (!isOutputName(output) && !isExtensionOutput(output)) issue(["sources", index, "output"], `"${output}" is not a registered output and not an x-<namespace>/<name>`)
        else if (isExtensionOutput(output) && name !== undefined && !output.startsWith(`x-${name}/`)) issue(["sources", index, "output"], `an extension output must be in the plugin's namespace, x-${name}/<name>`)
      }
      for (const [param, spec] of Object.entries(objectRecord(item["params"]))) {
        for (const problem of paramSchemaProblems(spec, "param")) issue(["sources", index, "params", param], problem.replace(/^param: /, ""))
      }
    }
    const service = asObject(item["service"])
    if (service !== undefined && typeof service["id"] === "string" && typeof service["label"] === "string") {
      const seen = serviceLabels.get(service["id"])
      if (seen !== undefined && seen !== service["label"]) issue(["sources", index, "service", "label"], `is "${service["label"]}", and ${service["id"]} says "${seen}" everywhere else`)
      else serviceLabels.set(service["id"], service["label"])
    }
    const scope = asObject(item["scope"])
    const suggest = scope === undefined ? undefined : asObject(scope["suggest"])
    const suggested = suggest?.["method"]
    if (typeof suggested === "string") {
      const declared = callable(suggested)
      if (declared.problem !== undefined) issue(["sources", index, "scope", "suggest", "method"], declared.problem)
      else if (declared.method!["class"] !== "read") issue(["sources", index, "scope", "suggest", "method"], `"${suggested}" must be class read`)
    }
    for (const [detailIndex, entry] of objectList(item["details"]).entries()) {
      const detailMethod = entry["method"]
      if (typeof detailMethod === "string") {
        const declared = callable(detailMethod)
        if (declared.problem !== undefined) issue(["sources", index, "details", detailIndex, "method"], declared.problem)
        else if (declared.method!["class"] !== "read") issue(["sources", index, "details", detailIndex, "method"], `"${detailMethod}" must be class read`)
      }
    }
  }

  const actionIds = new Set<string>()
  const actionPreviews = new Map<string, string[]>()
  const actionCommits = new Map<string, string[]>()
  const actions = objectList(value["actions"])
  // Follow form fields and composition branches, never arbitrary example or default data.
  function form(schema: unknown, path: (string | number)[], seen = new Set<object>()): void {
    if (!plain(schema) || seen.has(schema)) return
    seen.add(schema)
    for (const [key, field] of Object.entries(objectRecord(schema["properties"]))) {
      const child = [...path, "properties", key]
      const title = objectRecord(field)["title"]
      if (typeof title !== "string" || !title.trim()) issue([...child, "title"], "a rendered field needs a title")
      form(field, child, seen)
    }
    for (const key of ["items", "additionalProperties", "if", "then", "else"]) form(schema[key], [...path, key], seen)
    for (const key of ["allOf", "anyOf", "oneOf", "prefixItems"]) {
      const branches = schema[key]
      if (Array.isArray(branches)) branches.forEach((branch, i) => form(branch, [...path, key, i], seen))
    }
    for (const key of ["$defs", "definitions", "dependentSchemas", "patternProperties"]) {
      for (const [id, branch] of Object.entries(objectRecord(schema[key]))) form(branch, [...path, key, id], seen)
    }
  }
  for (const [index, item] of actions.entries()) {
    const id = item["id"]
    if (typeof id === "string") {
      if (name !== undefined && id.split(".")[0] !== name) issue(["actions", index, "id"], `must begin with the plugin's name "${name}"`)
      if (actionIds.has(id)) issue(["actions", index, "id"], `"${id}" is declared twice`)
      actionIds.add(id)
    }
    const preview = item["preview"]
    const commit = item["commit"]
    const owner = typeof id === "string" ? id : `actions[${index}]`
    if (typeof preview === "string" && preview === commit) issue(["actions", index, "commit"], "the commit must be a different method from the preview")
    if (typeof preview === "string") {
      const method = callable(preview)
      if (method.problem !== undefined) issue(["actions", index, "preview"], method.problem)
      else if (method.method!["class"] !== "read" || method.method!["plans"] !== true) issue(["actions", index, "preview"], "must name a read method with plans: true")
      const owners = actionPreviews.get(preview) ?? []
      owners.push(owner)
      actionPreviews.set(preview, owners)
      if (owners.length > 1) issue(["actions", index, "preview"], `"${preview}" is already the preview method of ${owners.slice(0, -1).join(", ")}, and each preview belongs to one action`)
    }
    if (typeof commit === "string") {
      const method = callable(commit)
      if (method.problem !== undefined) issue(["actions", index, "commit"], method.problem)
      else {
        if (method.method!["commits"] !== preview) issue(["actions", index, "commit"], "must name the declared commit for this preview")
        if (method.method!["class"] === "read") issue(["actions", index, "commit"], "a commit for an action must not be class read")
      }
      const owners = actionCommits.get(commit) ?? []
      owners.push(owner)
      actionCommits.set(commit, owners)
      if (owners.length > 1) issue(["actions", index, "commit"], `"${commit}" is already the commit method of ${owners.slice(0, -1).join(", ")}, and each commit belongs to one action`)
    }
    if (typeof preview === "string" && typeof commit === "string") {
      const committers = commitEdges.get(preview) ?? []
      if (committers.length > 0 && (committers.length !== 1 || committers[0] !== commit)) {
        issue(["actions", index, "commit"], `must be the only method that commits ${preview}`)
      }
    }
    if (item["input"] !== undefined) for (const problem of jsonSchemaProblems(item["input"], "input")) issue(["actions", index, "input"], problem.replace(/^input: /, ""))
    if (item["output"] !== undefined) for (const problem of jsonSchemaProblems(item["output"], "output")) issue(["actions", index, "output"], problem.replace(/^output: /, ""))
    form(item["input"], ["actions", index, "input"])
    const undo = item["undo"]
    if (item["reversible"] === true) {
      if (typeof undo !== "string" || undo === id || !actions.some((other) => other["id"] === undo)) {
        issue(["actions", index, "undo"], "must reference another declared action")
      }
      if (Array.isArray(item["effects"]) && item["effects"].includes("irreversible")) {
        issue(["actions", index, "effects"], "a reversible action cannot be irreversible")
      }
    } else if (undo !== undefined) issue(["actions", index, "undo"], "requires reversible: true")
    const appliesTo = asObject(item["appliesTo"])
    if (appliesTo !== undefined) {
      const declared = objectList(value["sources"]).flatMap((source) => (typeof source["id"] === "string" ? [source["id"]] : []))
      const prefixes = appliesTo["sources"]
      if (Array.isArray(prefixes)) {
        for (const [sourceIndex, prefix] of prefixes.entries()) {
          if (typeof prefix !== "string") continue
          if (!declared.some((source) => source === prefix || source.startsWith(`${prefix}.`))) {
            issue(["actions", index, "appliesTo", "sources", sourceIndex], `"${prefix}" is not a declared source or a prefix of one`)
          }
        }
      }
      const actionInput = asObject(item["input"])
      const inputProperties = actionInput === undefined ? undefined : asObject(actionInput["properties"])
      for (const [eventIndex, binding] of objectList(appliesTo["events"]).entries()) {
        const kinds: string[] = []
        const kind = binding["kind"]
        if (typeof kind === "string") kinds.push(kind)
        else if (Array.isArray(kind)) for (const value of kind) if (typeof value === "string") kinds.push(value)
        if (Array.isArray(binding["kinds"])) for (const value of binding["kinds"]) if (typeof value === "string") kinds.push(value)
        for (const kindValue of kinds) {
          if (kindValue.startsWith("x-") && name !== undefined && !kindValue.startsWith(`x-${name}/`)) {
            issue(["actions", index, "appliesTo", "events", eventIndex, "kind"], `an extension kind must begin with x-${name}/`)
          }
        }
        const mapped = asObject(binding["input"]) ?? {}
        const genericInput = inputProperties === undefined && actionInput?.["additionalProperties"] !== false
        for (const field of Object.keys(mapped)) {
          if (inputProperties !== undefined ? !Object.hasOwn(inputProperties, field) : !genericInput) {
            issue(["actions", index, "appliesTo", "events", eventIndex, "input", field], `"${field}" is not a declared property of the action's input schema`)
          }
        }
        const promptField = binding["promptField"]
        if (typeof promptField === "string") {
          const property = inputProperties === undefined ? undefined : asObject(inputProperties[promptField])
          if (property === undefined) {
            issue(["actions", index, "appliesTo", "events", eventIndex, "promptField"], `"${promptField}" is not a property of the action's input schema`)
          } else {
            const type = property["type"]
            const isString = type === "string" || (Array.isArray(type) && type.includes("string"))
            if (!isString) issue(["actions", index, "appliesTo", "events", eventIndex, "promptField"], `"${promptField}" must be a string input field for the person's own words`)
          }
          if (Object.hasOwn(mapped, promptField)) {
            issue(["actions", index, "appliesTo", "events", eventIndex, "promptField"], `"${promptField}" cannot also be filled from the event`)
          }
        }
      }
    }
  }
  return problems
}

/** A path as a person reads it: `.methods.send.class`, `[2].id`, or nothing for the root. */
function pathText(path: readonly PropertyKey[]): string {
  return path.map((part) => (typeof part === "number" ? `[${part}]` : `.${String(part)}`)).join("")
}

/**
 * Problems with raw manifest values that JSON parsing, validation or canonical hashing would refuse or change:
 * a non-finite number, a non-JSON scalar or undefined, a cycle, an inherited or exotic declaration, a getter or
 * non-enumerable member, or a member named `__proto__`. A JSON file can spell `1e999` and parse it as `Infinity`,
 * and an own `__proto__` member is dropped by object assignment and record parsing. The manifest accepts only
 * plain own JSON data, and rejects everything else recursively before zod or a hash sees the value.
 */
function rawValueProblems(value: unknown, path: (string | number)[] = [], active = new Set<object>()): string[] {
  if (value === undefined) return [`capabilities${pathText(path)}: must be a JSON value`]
  if (value === null) return []
  const kind = typeof value
  if (kind === "string" || kind === "boolean") return []
  if (kind === "number") {
    return Number.isFinite(value) ? [] : [`capabilities${pathText(path)}: must be a finite number`]
  }
  if (kind !== "object") return [`capabilities${pathText(path)}: must be a JSON value`]
  if (active.has(value)) return [`capabilities${pathText(path)}: must not contain a cycle`]
  const at = `capabilities${pathText(path)}`
  active.add(value)
  const problems: string[] = []
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) return [`${at}: must be a plain JSON array`]
      for (const key in value) {
        if (!Object.hasOwn(value, key)) return [`${at}: must not inherit members from a prototype`]
      }
      for (const key of Reflect.ownKeys(value)) {
        if (key === "length") continue
        if (typeof key !== "string" || !/^(?:0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length) {
          return [`${at}: must be a plain JSON array`]
        }
      }
      for (let index = 0; index < value.length; index++) {
        const item = Object.getOwnPropertyDescriptor(value, String(index))
        if (item === undefined || !("value" in item) || !item.enumerable) {
          problems.push(`${at}[${index}]: must be an own enumerable data member`)
          continue
        }
        problems.push(...rawValueProblems(item.value, [...path, index], active))
      }
      return problems
    }
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) return [`${at}: must be a plain JSON object`]
    for (const key in value) {
      if (!Object.hasOwn(value, key)) {
        problems.push(`${at}: must not inherit members from a prototype`)
        break
      }
    }
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") {
        problems.push(`${at}: must not have symbol keys`)
        continue
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (descriptor === undefined || !("value" in descriptor) || !descriptor.enumerable) {
        problems.push(`${at}${pathText([key])}: must be an own enumerable data member`)
        continue
      }
      if (key === "__proto__") {
        problems.push(`${at}${pathText([key])}: must not use the reserved key "__proto__"`)
        continue
      }
      problems.push(...rawValueProblems(descriptor.value, [...path, key], active))
    }
    return problems
  } finally {
    active.delete(value)
  }
}

/** The manifest's problems from a zod error, paths rooted at `capabilities`. */
function problemsOf(error: z.ZodError): string[] {
  const problems: string[] = []
  const collect = (issues: readonly z.core.$ZodIssue[], base: readonly PropertyKey[]): void => {
    for (const issue of issues) {
      if (issue.code === "unrecognized_keys") {
        for (const key of issue.keys) problems.push(`capabilities${pathText([...base, ...issue.path, key])}: is not a key the manifest defines; app-only hints use x-<app>`)
        continue
      }
      if (issue.code === "invalid_union" && Array.isArray(issue.errors)) {
        const branches = issue.errors.map((branch) => {
          const list = branch as readonly z.core.$ZodIssue[]
          const deepest = list.reduce((max, nested) => Math.max(max, nested.path.length + (nested.code === "unrecognized_keys" ? 1 : 0)), 0)
          const specific = list.some((nested) => nested.code !== "invalid_type" && nested.code !== "invalid_union")
          return { list, score: deepest * 2 + (specific ? 1 : 0) }
        })
        const best = branches.reduce((found, branch) => (branch.score > found.score ? branch : found), { list: [] as readonly z.core.$ZodIssue[], score: -1 })
        if (best.list.length > 0 && best.score > 0) {
          collect(best.list, [...base, ...issue.path])
          continue
        }
      }
      problems.push(`capabilities${pathText([...base, ...issue.path])}: ${issue.message}`)
    }
  }
  collect(error.issues, [])
  return problems
}

/** The `capabilities` value checked; problems name their path, such as `capabilities.methods.send.class`. */
export function checkManifest(value: unknown): Checked<Manifest> {
  if (!plain(value)) return { ok: false, problems: ["capabilities: must be an object"] }
  let rawProblems: string[]
  try {
    rawProblems = rawValueProblems(value)
  } catch (error) {
    const reason = error instanceof Error ? error.message : "it is not a plain JSON value"
    return { ok: false, problems: [`capabilities: must be a plain JSON value: ${reason}`] }
  }
  if (rawProblems.length > 0) return { ok: false, problems: rawProblems }
  if (!Object.hasOwn(value, "version") || value["version"] !== MANIFEST_VERSION) {
    return { ok: false, problems: [`capabilities.version: must be the number ${MANIFEST_VERSION}`] }
  }
  const fields: Record<string, { readonly schema: z.ZodType; readonly required: boolean }> = FIELDS
  const problems: string[] = []
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(fields, key) && !EXTENSION_KEY.test(key)) {
      problems.push(`capabilities.${key}: is not a key the manifest defines; app-only hints use x-<app>`)
    }
  }
  const parsed: Record<string, unknown> = {}
  for (const key of Object.keys(value)) if (EXTENSION_KEY.test(key)) parsed[key] = value[key]
  for (const [key, field] of Object.entries(fields)) {
    const raw = value[key]
    if (raw === undefined) {
      if (field.required) problems.push(`capabilities.${key}: Required`)
      continue
    }
    const result = field.schema.safeParse(raw)
    if (result.success) parsed[key] = result.data
    else problems.push(...problemsOf(result.error).map((problem) => `capabilities.${key}${problem.slice("capabilities".length)}`))
  }
  problems.push(...crossProblems(value, parsed))
  if (problems.length === 0) {
    try {
      if (canonicalJson(value) !== canonicalJson(parsed)) {
        problems.push("capabilities: validation changed the manifest value, so its canonical form must match the input exactly")
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : "it cannot be represented as canonical JSON"
      problems.push(`capabilities: validation could not compare the manifest value: ${reason}`)
    }
  }
  return problems.length === 0 ? { ok: true, value: parsed as unknown as Manifest } : { ok: false, problems }
}

/** The manifest's problems, one sentence each; empty when it validates. */
export function manifestProblems(value: unknown): readonly string[] {
  const checked = checkManifest(value)
  return checked.ok ? [] : checked.problems
}

/** The validator a module publishes: zod stays inside the package, and the JSON Schema is generated from it. */
export const MANIFEST_SCHEMA: Validator<Manifest> = {
  name: "capabilities",
  check: checkManifest,
  parse(value) {
    const checked = checkManifest(value)
    if (checked.ok) return checked.value
    throw new Error(`capabilities: the manifest breaks the schema:\n- ${checked.problems.join("\n- ")}`)
  },
  jsonSchema() {
    // zod cannot express a key pattern that is the only allowed unknown key, so the published schema is corrected
    // here: the manifest's own keys are the properties, only x-<app> may be added, and nothing else. The zod validator
    // above remains the source of truth for values.
    const generated = z.toJSONSchema(top, { target: "draft-2020-12", unrepresentable: "any" }) as Record<string, unknown>
    return {
      ...generated,
      additionalProperties: false,
      patternProperties: { "^x-[a-z][a-z0-9-]*$": {} },
    }
  },
}

/**
 * The manifest of the package installed at `directory`: its package.json's `capabilities`, checked and hashed. With
 * `version`, the package.json must say that version, so a consumer reads the package it believes is installed.
 */
export function readInstalledManifest(directory: string, options: { readonly version?: string } = {}): Checked<InstalledManifest> {
  const file = join(directory, "package.json")
  let pkg: unknown
  try {
    pkg = JSON.parse(readFileSync(file, "utf8"))
  } catch (error) {
    const reason = (error as NodeJS.ErrnoException).code === "ENOENT" ? "there is no package.json there" : "its package.json is not JSON"
    return { ok: false, problems: [`no manifest at ${directory}: ${reason}`] }
  }
  if (!plain(pkg)) return { ok: false, problems: [`no manifest at ${directory}: its package.json is not an object`] }
  const { name, version, capabilities } = pkg
  if (typeof name !== "string" || typeof version !== "string") return { ok: false, problems: [`no manifest at ${directory}: its package.json has no name and version`] }
  if (options.version !== undefined && options.version !== version) {
    return { ok: false, problems: [`${name} at ${directory} is version ${version}, not the ${options.version} the install names`] }
  }
  if (capabilities === undefined) return { ok: false, problems: [`${name} ${version} declares no manifest (no top-level "capabilities" key)`] }
  const checked = checkManifest(capabilities)
  if (!checked.ok) return { ok: false, problems: checked.problems.map((problem) => `${name} ${version}: ${problem}`) }
  let hash: string
  try {
    const rawHash = manifestHash(capabilities)
    if (rawHash !== manifestHash(checked.value)) {
      return { ok: false, problems: [`${name} ${version}: capabilities changed when validated, so the installed hash would not match the manifest`] }
    }
    hash = rawHash
  } catch (error) {
    const reason = error instanceof Error ? error.message : "it cannot be hashed"
    return { ok: false, problems: [`${name} ${version}: capabilities cannot be hashed: ${reason}`] }
  }
  return { ok: true, value: { package: name, version, directory, manifest: checked.value, hash } }
}

/**
 * The directory of the package `name` as Node would find it installed from `from`: the nearest
 * `node_modules/<name>/package.json` at or above it. Undefined when none is installed.
 */
export function findInstalledPackage(name: string, from: string): string | undefined {
  if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name)) return undefined
  let directory = from
  for (;;) {
    const candidate = join(directory, "node_modules", ...name.split("/"))
    if (existsSync(join(candidate, "package.json"))) return candidate
    const parent = dirname(directory)
    if (parent === directory) return undefined
    directory = parent
  }
}

/** A source by id, from a manifest. */
export function findSource(manifest: Manifest, id: string): SourceItem | undefined {
  return manifest.sources.find((source) => source.id === id)
}

/** An action by id, from a manifest. */
export function findAction(manifest: Manifest, id: string): ActionItem | undefined {
  return manifest.actions.find((action) => action.id === id)
}

/** A method by name, from a manifest. */
export function findMethod(manifest: Manifest, name: string): MethodItem | undefined {
  return Object.hasOwn(manifest.methods, name) ? manifest.methods[name] : undefined
}

/** Whether a method takes an account: `optional` or `none`, `none` when it does not say. */
export function methodAccounts(method: Pick<MethodItem, "accounts">): "optional" | "none" {
  return method.accounts ?? "none"
}

/** The most bytes one answer of this source may take: its `maxBytes`, or 64 KB. */
export function maxBytesOf(source: { readonly maxBytes?: number | undefined }): number {
  return source.maxBytes ?? MAX_BYTES_DEFAULT
}

/** Projection version is the retained capabilities.version. Preserve all extensions. */
export function consentProjection(capabilities: unknown) {
  const manifest = MANIFEST_SCHEMA.parse(capabilities)
  const { plugin, sources, ...rest } = manifest
  const { title, summary, icons, ...identity } = plugin
  return {
    ...rest,
    plugin: identity,
    sources: sources.map(({ service, ...source }) => {
      if (!service) return source
      const { label, ...product } = service
      return { ...source, service: product }
    }),
  }
}

export function consentHash(capabilities: unknown): string {
  return manifestHash(consentProjection(capabilities))
}

export { canonicalJson, manifestHash }
