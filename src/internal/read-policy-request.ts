/**
 * Integration of the frozen v2 read policy into the real read and catalogue paths.
 *
 * Every v2 read requires a trusted server-side `ReadHost.policy` attachment. The request-side policy attachment carries
 * only request choices; the authority resolver and reviewed source metadata are trusted server-side fields. The
 * request is snapshotted at entry before any asynchronous step.
 */
import { consentHash, findSource, type InstalledManifest, type SourceItem } from "../manifest.ts"
import type { Cost } from "../manifest/types.ts"
import type { Grant } from "../access.ts"
import { accountInput } from "./account-input.ts"
import { failure, failureFromError, type ReadFailure } from "./failure.ts"
import { checkReportedUsage, noRetryPaidFailure, UNMEASURED_USAGE_NEXT } from "./read-usage.ts"
import { isOutputName } from "../outputs.ts"
import { pickProblemsForOutput } from "../pick.ts"
import { readInputCollisionProblems } from "./read-policy-input.ts"
import { resolveSince, type ParamsContext } from "../params.ts"
import {
  beginReadPolicy,
  checkCursorRecord,
  compileReadPolicySource,
  verifyCachedRead,
  verifyReadAt,
  type PolicyResult,
  type ReadAuthorityHost,
  type ReadPolicyAttachment,
  type ReadPolicyCheckpoint,
  type ReadPolicyHost,
  type ReadPolicyPlan,
} from "../read-policy.ts"

/** The read request fields the policy bridge reads. */
export interface PolicyReadInput {
  readonly installed: InstalledManifest
  readonly source: string
  readonly grant: Grant
  readonly consumer: string
  readonly policy: ReadPolicyAttachment
  /** Trusted server-side policy attachment from ReadHost.policy. */
  readonly hostPolicy: ReadPolicyHost
  readonly scope?: Readonly<Record<string, readonly string[]>>
  readonly cursor?: string
  readonly since?: string
  readonly limit?: number
  readonly thumbnails?: true
  readonly params?: Readonly<Record<string, unknown>>
  readonly pick?: readonly string[]
  readonly context: ParamsContext
}

/** A snapshotted read call, including optional transport fields. */
export interface PolicyReadCall extends PolicyReadInput {
  readonly traceparent?: string
  readonly tracestate?: string
  readonly signal?: AbortSignal
}

/** A v2 read prepared for dispatch under the current policy plan. */
export interface PreparedPolicyRead {
  readonly plan: ReadPolicyPlan
  readonly source: SourceItem
  readonly input: Record<string, unknown>
  readonly options: { readonly limit?: number; readonly pick?: readonly string[]; readonly thumbnails?: true }
  readonly feed: Record<string, unknown>
}

export type PolicyReadPreparation = { readonly ok: true; readonly value: PreparedPolicyRead } | { readonly ok: false; readonly failure: ReadFailure }

const failed = (code: Parameters<typeof failure>[0], what: string, next: string): PolicyReadPreparation => ({ ok: false, failure: failure(code, what, next) })
const failedSnapshot = (code: Parameters<typeof failure>[0], what: string, next: string): { readonly ok: false; readonly failure: ReadFailure } => ({ ok: false, failure: failure(code, what, next) })

function isPlain(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function snapshotJson<T>(value: T, what: string): { readonly ok: true; readonly value: T } | { readonly ok: false; readonly failure: ReadFailure } {
  try {
    const text = JSON.stringify(value)
    if (text === undefined) return failedSnapshot("SCHEMA_VIOLATION", `${what} is not a JSON value`, "Pass JSON values only.")
    return { ok: true, value: JSON.parse(text) as T }
  } catch {
    return failedSnapshot("SCHEMA_VIOLATION", `${what} cannot be snapshotted as JSON`, "Pass JSON values only.")
  }
}

function freezeJson<T>(value: T): T {
  if (Array.isArray(value)) {
    for (const item of value) freezeJson(item)
    return Object.freeze(value) as T
  }
  if (value !== null && typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) freezeJson(item)
    return Object.freeze(value) as T
  }
  return value
}

/**
 * Capture an isolated, deeply frozen JSON copy of a transport answer immediately when it resolves, before any await
 * lets the transport mutate it or another checkpoint run. Handler and provider JSON is data, never authority.
 */
export function snapshotTransportAnswer(
  value: unknown,
  what: string,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly failure: ReadFailure } {
  const snapshot = snapshotJson(value, what)
  if (!snapshot.ok) return snapshot
  return { ok: true, value: freezeJson(snapshot.value) }
}

function snapshotContext(context: unknown): { readonly ok: true; readonly value: ParamsContext } | { readonly ok: false; readonly failure: ReadFailure } {
  if (!isPlain(context)) return failedSnapshot("SCHEMA_VIOLATION", "context must be an object", "Pass the host time, time zone and signed-in account context.")
  const now = context["now"]
  const copiedNow = now instanceof Date ? new Date(now.getTime()) : now
  if (!(copiedNow instanceof Date && Number.isFinite(copiedNow.getTime())) && !(typeof copiedNow === "number" && Number.isFinite(copiedNow))) {
    return failedSnapshot("SCHEMA_VIOLATION", "context.now must be a date or number", "Pass the host time.")
  }
  if (typeof context["timeZone"] !== "string") return failedSnapshot("SCHEMA_VIOLATION", "context.timeZone must be an IANA time zone", "Pass the host time zone.")
  if (context["me"] !== undefined && typeof context["me"] !== "string") return failedSnapshot("SCHEMA_VIOLATION", "context.me must be a string", "Pass the signed-in account owner id.")
  return {
    ok: true,
    value: {
      now: copiedNow,
      timeZone: context["timeZone"],
      ...(context["me"] === undefined ? {} : { me: context["me"] }),
    },
  }
}

function freshHostTime(host: ReadAuthorityHost): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly failure: ReadFailure } {
  let raw: unknown
  if (host.now !== undefined) {
    try {
      raw = typeof host.now === "function" ? host.now() : undefined
    } catch (error) {
      return { ok: false, failure: failureFromError(error) }
    }
  } else {
    raw = Date.now()
  }
  if (raw === undefined) return { ok: false, failure: failure("UNAVAILABLE", "the host has no valid clock", "Supply the authenticated host time.") }
  const millis = raw instanceof Date ? raw.getTime() : raw
  if (typeof millis !== "number" || !Number.isFinite(millis)) return { ok: false, failure: failure("UNAVAILABLE", "the host clock is not a valid time", "Supply the authenticated host time.") }
  return { ok: true, value: millis }
}

const ATTACHMENT_KEYS = new Set(["grantId", "destinationId", "selection", "cursor"])

function validHostPolicy(hostPolicy: unknown): hostPolicy is ReadPolicyHost {
  if (!isPlain(hostPolicy)) return false
  const authority = hostPolicy["authority"]
  if (!isPlain(authority) || typeof authority["resolve"] !== "function") return false
  const metadata = hostPolicy["metadata"]
  return metadata === undefined || typeof metadata === "function" || isPlain(metadata)
}

/**
 * Validate and snapshot a read call at entry, before any asynchronous host or transport step. The request policy
 * attachment carries only request choices; the authority and reviewed metadata come from the trusted host attachment.
 */
export function snapshotPolicyReadCall(requestInput: PolicyReadCall): { readonly ok: true; readonly value: PolicyReadCall } | { readonly ok: false; readonly failure: ReadFailure } {
  if (!isPlain(requestInput)) return failedSnapshot("PERMISSION_DENIED", "the read has no trusted read policy attachment", "Use the host's current read policy attachment.")
  const rawPolicy = requestInput.policy as unknown
  if (!isPlain(rawPolicy)) {
    return failedSnapshot("PERMISSION_DENIED", "the read has no trusted read policy attachment", "Use the host's current read policy attachment.")
  }
  if (Object.keys(rawPolicy).some((key) => !ATTACHMENT_KEYS.has(key))) {
    return failedSnapshot("PERMISSION_DENIED", "the read policy attachment is forged", "Use only the host's request policy attachment fields.")
  }
  if (typeof rawPolicy["grantId"] !== "string" || rawPolicy["grantId"].length === 0) {
    return failedSnapshot("PERMISSION_DENIED", "the read policy attachment has no grant id", "Use the host's current read policy attachment.")
  }
  if (rawPolicy["destinationId"] !== undefined && (typeof rawPolicy["destinationId"] !== "string" || rawPolicy["destinationId"].length === 0)) {
    return failedSnapshot("SCHEMA_VIOLATION", "policy.destinationId must be a non-empty string", "Pass the authenticated destination id.")
  }
  if (!validHostPolicy(requestInput.hostPolicy)) {
    return failedSnapshot("PERMISSION_DENIED", "the host has no trusted read policy attachment", "Enable current server-side read authority for this route.")
  }
  const installed = snapshotJson(requestInput.installed, "installed manifest")
  if (!installed.ok) return installed
  if (!isPlain(installed.value) || !isPlain((installed.value as Record<string, unknown>)["manifest"])) {
    return failedSnapshot("SCHEMA_VIOLATION", "installed must carry a manifest", "Pass the installed package manifest.")
  }
  const grant = snapshotJson(requestInput.grant, "grant")
  if (!grant.ok) return grant
  if (!isPlain(grant.value)) return failedSnapshot("SCHEMA_VIOLATION", "grant must be an object", "Pass the active grant.")
  const context = snapshotContext(requestInput.context)
  if (!context.ok) return context
  const params = requestInput.params === undefined ? { ok: true as const, value: undefined } : snapshotJson(requestInput.params, "params")
  if (!params.ok) return params
  if (params.value !== undefined && !isPlain(params.value)) return failedSnapshot("SCHEMA_VIOLATION", "params must be an object", "Pass only the params the source declares.")
  const scope = requestInput.scope === undefined ? { ok: true as const, value: undefined } : snapshotJson(requestInput.scope, "scope")
  if (!scope.ok) return scope
  if (requestInput.pick !== undefined && (!Array.isArray(requestInput.pick) || requestInput.pick.some((item) => typeof item !== "string"))) {
    return failedSnapshot("SCHEMA_VIOLATION", "pick must be a list of path strings", "Pass only paths of the source's output schema.")
  }
  const pick = requestInput.pick === undefined ? undefined : [...requestInput.pick]
  let selection: unknown
  if (Object.hasOwn(rawPolicy, "selection") && rawPolicy["selection"] !== undefined) {
    const snapshot = snapshotJson(rawPolicy["selection"], "selection")
    if (!snapshot.ok) return snapshot
    selection = snapshot.value
  }
  let cursor: ReadPolicyAttachment["cursor"] | undefined
  if (Object.hasOwn(rawPolicy, "cursor") && rawPolicy["cursor"] !== undefined) {
    const snapshot = snapshotJson(rawPolicy["cursor"], "cursor")
    if (!snapshot.ok) return snapshot
    if (!isPlain(snapshot.value)) return failedSnapshot("CURSOR_INVALID", "the cursor record must be an object", "Reload the stored cursor record or restart from the beginning.")
    const record = snapshot.value
    if (Object.keys(record).some((key) => key !== "cursor" && key !== "bindingHash" && key !== "expiresAt")) {
      return failedSnapshot("CURSOR_INVALID", "the cursor record carries unknown fields", "Reload the stored cursor record or restart from the beginning.")
    }
    if (typeof record["cursor"] !== "string" || record["cursor"].length === 0 || typeof record["bindingHash"] !== "string" || record["bindingHash"].length === 0) {
      return failedSnapshot("CURSOR_INVALID", "the cursor record is missing its cursor or binding hash", "Reload the stored cursor record or restart from the beginning.")
    }
    if (record["expiresAt"] !== undefined && typeof record["expiresAt"] !== "string") {
      return failedSnapshot("CURSOR_INVALID", "the cursor record expiry must be a date-time string", "Reload the stored cursor record or restart from the beginning.")
    }
    cursor = record as unknown as ReadPolicyAttachment["cursor"]
  }
  const value: PolicyReadCall = {
    installed: installed.value,
    source: requestInput.source,
    grant: grant.value,
    consumer: requestInput.consumer,
    policy: {
      grantId: rawPolicy["grantId"],
      ...(rawPolicy["destinationId"] === undefined ? {} : { destinationId: rawPolicy["destinationId"] as string }),
      ...(selection === undefined ? {} : { selection }),
      ...(cursor === undefined ? {} : { cursor }),
    },
    hostPolicy: requestInput.hostPolicy,
    ...(scope.value === undefined ? {} : { scope: scope.value as NonNullable<PolicyReadInput["scope"]> }),
    ...(requestInput.cursor === undefined ? {} : { cursor: requestInput.cursor }),
    ...(requestInput.since === undefined ? {} : { since: requestInput.since }),
    ...(requestInput.limit === undefined ? {} : { limit: requestInput.limit }),
    ...(requestInput.thumbnails === undefined ? {} : { thumbnails: requestInput.thumbnails }),
    ...(params.value === undefined ? {} : { params: params.value }),
    ...(pick === undefined ? {} : { pick }),
    context: context.value,
    ...(requestInput.traceparent === undefined ? {} : { traceparent: requestInput.traceparent }),
    ...(requestInput.tracestate === undefined ? {} : { tracestate: requestInput.tracestate }),
    ...(requestInput.signal === undefined ? {} : { signal: requestInput.signal }),
  }
  return { ok: true, value }
}

/**
 * Prepare one v2 read: validate the installed source and grant, compile the frozen declaration, resolve current host
 * authority, resolve selection, params and the stored cursor record, and build the method input. Any refusal returns
 * before the host status or provider call.
 */
export async function preparePolicyRead(requestInput: PolicyReadInput): Promise<PolicyReadPreparation> {
  const snapshot = snapshotPolicyReadCall(requestInput)
  if (!snapshot.ok) return { ok: false, failure: snapshot.failure }
  const request = snapshot.value
  const { installed, grant, policy } = request
  const source = findSource(installed.manifest, request.source)
  if (!source) return failed("UNAVAILABLE", `${installed.package} ${installed.version} declares no source ${request.source}`, "Check the source id against the installed plugin's manifest.")
  if (grant.disabled) return failed("SOURCE_DISABLED", `${source.id} is turned off for ${grant.consumer}`, "Turn the source on again to read it.")
  if (grant.consumer !== request.consumer) return failed("PERMISSION_DENIED", `the grant is ${grant.consumer}'s, not ${request.consumer}'s`, "Ask the person to grant this consumer the source.")
  if (grant.source !== source.id) return failed("PERMISSION_DENIED", `the grant is for ${grant.source}, not ${source.id}`, "Use the grant for the source being read.")
  if (grant.manifestHash !== installed.hash) return failed("PERMISSION_DENIED", `${source.id}'s manifest changed since the person consented`, "Ask the person to review the source and consent again.")
  if (request.scope !== undefined || grant.scope !== undefined) {
    return failed("SCHEMA_VIOLATION", "a v2 read carries its selection in policy.selection, not scope", "Pass the discriminated whole or restricted selection.")
  }
  let metadata
  try {
    metadata = typeof request.hostPolicy.metadata === "function" ? request.hostPolicy.metadata(source) : request.hostPolicy.metadata
  } catch (error) {
    return { ok: false, failure: failureFromError(error) }
  }
  if (metadata !== undefined && !isPlain(metadata)) {
    return failed("PERMISSION_DENIED", "the host read policy metadata is forged", "Use the host's reviewed read metadata.")
  }
  const compiled = compileReadPolicySource(source, metadata ?? {})
  if (!compiled.ok) return { ok: false, failure: compiled.failure }
  if (source.kind === "events") {
    if (request.params !== undefined || request.pick !== undefined) return failed("SCHEMA_VIOLATION", "params and pick are for a snapshot source", "Pass cursor, since, limit and thumbnails to an events source.")
    if (request.thumbnails === true && compiled.value.thumbnails !== true && source.thumbnails !== true) {
      return failed("SCHEMA_VIOLATION", `${source.id} does not declare thumbnails`, "Ask for thumbnails only from a source that declares them.")
    }
  } else {
    if (request.cursor !== undefined || request.since !== undefined || request.limit !== undefined || request.thumbnails !== undefined) {
      return failed("SCHEMA_VIOLATION", "cursor, since, limit and thumbnails are for an events source", "Pass params and pick to a snapshot source.")
    }
    if (request.pick !== undefined && (isOutputName(source.output) || source.outputSchema !== undefined)) {
      const problems = pickProblemsForOutput(source.output, request.pick, source.outputSchema)
      if (problems.length > 0) return failed("SCHEMA_VIOLATION", problems.join("; "), "Pick only paths of the source's output schema.")
    }
  }
  if (request.limit !== undefined && !(typeof request.limit === "number" && Number.isInteger(request.limit) && request.limit > 0)) {
    return failed("SCHEMA_VIOLATION", "limit must be a positive integer", "Pass a positive limit for an events read.")
  }
  let resolvedSince: string | undefined
  if (source.kind === "events" && request.since !== undefined) {
    const since = resolveSince(request.since, request.context)
    if (!since.ok) return failed("SCHEMA_VIOLATION", since.problems.join("; "), "Pass since as a relative time such as -7d, or an ISO date-time.")
    resolvedSince = since.value
  }
  if (request.cursor !== undefined) {
    if (policy.cursor === undefined) return failed("CURSOR_INVALID", "a v2 cursor needs its stored binding record", "Restart the source from the beginning; never reuse an unbound cursor.")
    if (policy.cursor.cursor !== request.cursor) return failed("CURSOR_INVALID", "the stored cursor record does not match the supplied cursor", "Reload the stored cursor record or restart from the beginning.")
  } else if (policy.cursor !== undefined) {
    return failed("SCHEMA_VIOLATION", "a stored cursor record was supplied without a cursor", "Pass the cursor and its stored record together.")
  }
  const feed: Record<string, unknown> = {}
  if (resolvedSince !== undefined) feed["since"] = resolvedSince
  if (request.limit !== undefined) feed["limit"] = request.limit
  if (request.thumbnails === true) feed["thumbnails"] = true
  if (request.cursor !== undefined) feed["cursor"] = request.cursor
  if (request.pick !== undefined) feed["pick"] = [...request.pick]
  const begun = await beginReadPolicy({
    source: compiled.value,
    authority: request.hostPolicy.authority,
    plugin: installed.manifest.plugin.name,
    package: installed.package,
    version: installed.version,
    manifestHash: installed.hash,
    consentHash: consentHash(installed.manifest),
    consumer: request.consumer,
    account: grant.account,
    grantId: policy.grantId,
    ...(policy.destinationId === undefined ? {} : { destinationId: policy.destinationId }),
    ...(policy.selection === undefined ? {} : { selection: policy.selection }),
    ...(request.params === undefined ? {} : { params: request.params }),
    context: request.context,
    feed,
  })
  if (!begun.ok) return { ok: false, failure: begun.failure }
  const plan = begun.value
  if (policy.cursor !== undefined && request.cursor !== undefined) {
    const clock = freshHostTime(request.hostPolicy.authority)
    if (!clock.ok) return { ok: false, failure: clock.failure }
    const cursor = checkCursorRecord(plan.cursorBinding, policy.cursor, clock.value)
    if (!cursor.ok) return { ok: false, failure: cursor.failure }
  }
  const fixed = cloneJson(compiled.value.input ?? {})
  const collisions = readInputCollisionProblems({ source: compiled.value, params: plan.params, feed })
  if (collisions.length > 0) return failed("SCHEMA_VIOLATION", collisions.join("; "), "Fix the source input or parameter names.")
  const input: Record<string, unknown> = { ...fixed, ...accountInput(installed, plan.account) }
  if (plan.selection.kind === "restricted") input["scope"] = cloneJson(plan.selection.values)
  let methodInput: Record<string, unknown>
  if (source.kind === "events") {
    if (resolvedSince !== undefined) input["since"] = resolvedSince
    if (request.cursor !== undefined) input["cursor"] = request.cursor
    if (request.limit !== undefined) input["limit"] = request.limit
    if (request.thumbnails === true) input["thumbnails"] = true
    methodInput = input
  } else {
    methodInput = { ...plan.params, ...input }
  }
  return {
    ok: true,
    value: {
      plan,
      source,
      input: methodInput,
      options: {
        ...(request.limit === undefined ? {} : { limit: request.limit }),
        ...(request.pick === undefined ? {} : { pick: request.pick }),
        ...(request.thumbnails === undefined ? {} : { thumbnails: request.thumbnails }),
      },
      feed,
    },
  }
}

/** Recheck current host authority for a policy plan at a checkpoint. */
export async function verifyPolicyCheckpoint(
  authority: ReadAuthorityHost,
  plan: ReadPolicyPlan,
  checkpoint: Exclude<ReadPolicyCheckpoint, "preflight" | "direct">,
  _staleNow?: Date | number,
): Promise<PolicyResult<ReadPolicyPlan>> {
  return verifyReadAt(authority, plan, checkpoint)
}

/** Recheck a cached broker or app result's partition and current host authority. */
export async function verifyPolicyCache(
  authority: ReadAuthorityHost,
  plan: ReadPolicyPlan,
  cacheKey: string,
  _staleNow?: Date | number,
): Promise<PolicyResult<ReadPolicyPlan>> {
  return verifyCachedRead(authority, plan, cacheKey)
}

/**
 * Finish a dispatched read at delivery: always recheck current authority and, for a paid source, require and
 * cross-check host-authenticated exact usage even when the answer was invalid or the call threw. Uncertain paid
 * failures carry no retry guidance or retryAfterSec.
 */
export async function settleReadAtDelivery(
  authority: ReadAuthorityHost,
  plan: ReadPolicyPlan,
  sourceCost: Cost,
  answer: unknown,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly failure: ReadFailure }> {
  const delivery = await verifyReadAt(authority, plan, "delivery")
  if (!delivery.ok) {
    return { ok: false, failure: sourceCost.class === "free" ? delivery.failure : noRetryPaidFailure(delivery.failure) }
  }
  if (sourceCost.class === "free") return { ok: true }
  const hostUsage = delivery.value.usage
  if (hostUsage === undefined) {
    return {
      ok: false,
      failure: failure("SCHEMA_VIOLATION", "the host returned no authenticated measured usage for this exact invocation", UNMEASURED_USAGE_NEXT),
    }
  }
  const reported = checkReportedUsage(sourceCost, isPlain(answer) ? answer["cost"] : undefined, hostUsage.usd_micros)
  if (reported !== undefined) return { ok: false, failure: reported }
  return { ok: true }
}
