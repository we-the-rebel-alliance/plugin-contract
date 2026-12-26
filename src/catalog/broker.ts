/**
 * The broker side of `catalog`: one request and one answer (contract §9, §14).
 *
 * A broker is a thin layer a host builds over the same library. It adds a persistent cache keyed by the provider
 * identity from `probe` plus `(source, account, scope, params, window)`, per-person budgets and cadence, and an audit
 * line per read with no content. The host holds the grants it drew consent for, and may only narrow them: a cached
 * answer serves a consumer only when that consumer's own grant covers the same source, account and scope, never
 * another person or viewer. It never advances a consumer's cursor and never transforms an answer.
 *
 * **The grant key is `consumer`.** The request names who reads (`consumer`), and `package`, `version` and
 * `manifestHash` describe the source's installed manifest. A broker looks the grant up by consumer, compares the
 * version and hash with its own installed copy, and refuses another declaration with `PERMISSION_DENIED` (issue #8).
 *
 * **The wire shape** is one request and one answer (`BrokerRequest`, `BrokerAnswer`), so any host can offer a broker
 * through its own channel.
 *
 * - `{ offered: false }`: no broker now; the client reads embedded, for this request.
 * - `{ offered: true, ok: true, value }`: `value` is the plugin's answer, untransformed. The client checks it exactly as
 *   an embedded read does (`acceptAnswer`) and applies `pick`, so a broker never needs to be trusted for shape.
 * - `{ offered: true, ok: false, code, message }`: a refusal, read through the error table.
 *
 * **How a broker is offered.** The consumer's own code passes the transport, from a channel it already trusts. Never
 * find one by asking over RPC: an RPC id has no owner in OpenCode, so another plugin could answer in the broker's
 * name.
 */
import { failure, failureFromError, type ReadFailure } from "../internal/failure.ts"
import { preparePolicyRead, settleReadAtDelivery, snapshotPolicyReadCall, snapshotTransportAnswer, verifyPolicyCache, verifyPolicyCheckpoint, type PolicyReadCall } from "../internal/read-policy-request.ts"
import { noRetryPaidFailure } from "../internal/read-usage.ts"
import { acceptAnswer, read, type ReadHost, type ReadOutcome, type ReadRequest } from "../read.ts"
import type { ReadPolicyHost, ReadPolicyPlan, ReadPolicySelection } from "../read-policy.ts"

/** One read, as a consumer asks a host's broker for it. */
export interface BrokerRequest {
  /** The installed package the consumer read its manifest from. */
  readonly package: string
  /** The installed package's version. */
  readonly version: string
  /** The manifest hash the consumer consented under; a broker whose own copy differs refuses with PERMISSION_DENIED. */
  readonly manifestHash: string
  /** Who reads, such as `notes`: the broker's grant key and its audit line. */
  readonly consumer: string
  readonly source: string
  readonly account: string
  /** The fixed source input that selects the source, from the resolved policy plan. */
  readonly sourceInput?: Readonly<Record<string, unknown>>
  /** The active grant id; the host broker resolves and rechecks its current revision itself. */
  readonly grantId: string
  /** The canonical resolved grant/request selection. */
  readonly selection: ReadPolicySelection
  /** The cache partition key; the broker must echo it on a cache hit. */
  readonly cacheKey: string
  /** Exact paid invocation id so the broker can associate its dispatch and measured usage; absent on free reads. */
  readonly invocationId?: string
  /** An events read. `since` is the resolved ISO time, never a raw relative input. */
  readonly cursor?: string
  readonly since?: string
  readonly limit?: number
  readonly thumbnails?: true
  /** A snapshot read: the resolved canonical params. */
  readonly params?: Readonly<Record<string, unknown>>
  /** The selected paths, included in the cache partition. */
  readonly pick?: readonly string[]
}

/** A broker's answer. */
export type BrokerAnswer =
  | { readonly offered: false }
  | { readonly offered: true; readonly ok: true; readonly value: unknown; readonly asOf?: string; readonly cached?: boolean; readonly cacheKey?: string }
  | { readonly offered: true; readonly ok: false; readonly code: string; readonly message: string; readonly next?: string; readonly retryAfterSec?: number }

/** How a consumer reaches a host's broker: one call, through a channel it trusts. */
export type BrokerTransport = (request: BrokerRequest, signal?: AbortSignal) => Promise<BrokerAnswer>

/** A read's outcome, and how it was made. */
export type ReaderOutcome = ReadOutcome & {
  /** "broker" when the host's broker answered, "embedded" when the read ran here. */
  readonly via: "broker" | "embedded"
  /** True when the broker served the answer from its cache. */
  readonly cached?: boolean
}

/** A consumer's reader. */
export interface SourceReader {
  read(request: ReadRequest): Promise<ReaderOutcome>
}

/**
 * The request a broker receives for a consumer's read. Every resolved value comes from the policy plan: canonical
 * selection, resolved params, resolved since time, thumbnails, pick and the cache partition key. It never carries the
 * manifest, the grant or raw client values.
 */
export function brokerRequest(request: ReadRequest, context: { readonly plan: ReadPolicyPlan }): BrokerRequest {
  const plan = context.plan
  const feed = plain(plan.feed) ? plan.feed : {}
  return {
    package: plan.package,
    version: plan.version,
    manifestHash: plan.manifestHash,
    consumer: plan.consumer,
    source: plan.sourceId,
    account: plan.account,
    sourceInput: plan.sourceInput,
    grantId: plan.grantId,
    selection: plan.selection,
    cacheKey: plan.cacheKey,
    ...(plan.cost === undefined ? {} : { invocationId: plan.invocationId }),
    ...(Object.keys(plan.params).length === 0 ? {} : { params: plan.params }),
    ...(typeof feed["since"] === "string" ? { since: feed["since"] } : {}),
    ...(typeof feed["limit"] === "number" ? { limit: feed["limit"] } : {}),
    ...(feed["thumbnails"] === true ? { thumbnails: true as const } : {}),
    ...(typeof feed["cursor"] === "string" ? { cursor: feed["cursor"] } : {}),
    ...(Array.isArray(feed["pick"]) ? { pick: feed["pick"] as readonly string[] } : {}),
  }
}

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** Every key a broker request may carry; any other is refused. */
const REQUEST_KEYS = new Set([
  "package",
  "version",
  "manifestHash",
  "consumer",
  "source",
  "account",
  "sourceInput",
  "grantId",
  "selection",
  "cacheKey",
  "invocationId",
  "cursor",
  "since",
  "limit",
  "thumbnails",
  "params",
  "pick",
])

function isSelectionShape(value: unknown): value is ReadPolicySelection {
  if (!plain(value)) return false
  if (value["kind"] === "whole") return Object.keys(value).every((key) => key === "kind")
  if (value["kind"] === "restricted") {
    return Object.keys(value).every((key) => key === "kind" || key === "values") && plain(value["values"]) && Object.keys(value["values"]).length > 0
  }
  return false
}

/** True when `answer` has a broker answer's shape. */
export function isBrokerAnswer(answer: unknown): answer is BrokerAnswer {
  if (!plain(answer)) return false
  if (answer["offered"] === false) return Object.keys(answer).length === 1
  if (answer["offered"] !== true) return false
  if (answer["ok"] === true) {
    if (!("value" in answer)) return false
    const allowed = new Set(["offered", "ok", "value", "asOf", "cached", "cacheKey"])
    if (Object.keys(answer).some((key) => !allowed.has(key))) return false
    if (answer["cached"] !== undefined && typeof answer["cached"] !== "boolean") return false
    return answer["cacheKey"] === undefined || typeof answer["cacheKey"] === "string"
  }
  const allowed = new Set(["offered", "ok", "code", "message", "next", "retryAfterSec"])
  if (Object.keys(answer).some((key) => !allowed.has(key))) return false
  if (answer["next"] !== undefined && typeof answer["next"] !== "string") return false
  if (answer["retryAfterSec"] !== undefined && typeof answer["retryAfterSec"] !== "number") return false
  return answer["ok"] === false && typeof answer["code"] === "string" && typeof answer["message"] === "string"
}

/**
 * True when `request` has a broker request's shape, for a broker reading one from an untrusted channel. `consumer` is
 * required and non-empty: it is the grant key, so a request without one cannot be served. `manifestHash` is the
 * contract's `sha256:…` hash, and no key outside the request is allowed.
 */
export function isBrokerRequest(request: unknown): request is BrokerRequest {
  if (!plain(request)) return false
  for (const key of Object.keys(request)) if (!REQUEST_KEYS.has(key)) return false
  for (const key of ["package", "version", "consumer", "source", "account", "grantId"] as const) {
    const value = request[key]
    if (typeof value !== "string" || value.length === 0) return false
  }
  const manifestHash = request["manifestHash"]
  if (typeof manifestHash !== "string" || !/^sha256:[0-9a-f]{64}$/.test(manifestHash)) return false
  if (!isSelectionShape(request["selection"])) return false
  const cacheKey = request["cacheKey"]
  if (typeof cacheKey !== "string" || !/^sha256:[0-9a-f]{64}$/.test(cacheKey)) return false
  if (request["invocationId"] !== undefined && (typeof request["invocationId"] !== "string" || request["invocationId"].length === 0 || request["invocationId"].length > 320)) return false
  if (request["cursor"] !== undefined && (typeof request["cursor"] !== "string" || request["cursor"].length === 0)) return false
  if (request["since"] !== undefined && (typeof request["since"] !== "string" || request["since"].length === 0)) return false
  if (request["limit"] !== undefined && !(typeof request["limit"] === "number" && Number.isInteger(request["limit"]) && request["limit"] > 0)) return false
  if (request["thumbnails"] !== undefined && request["thumbnails"] !== true) return false
  if (request["params"] !== undefined && !plain(request["params"])) return false
  if (request["sourceInput"] !== undefined && !plain(request["sourceInput"])) return false
  const pick = request["pick"]
  if (pick !== undefined && !(Array.isArray(pick) && pick.every((value) => typeof value === "string"))) return false
  return true
}

/**
 * The reader a consumer uses. With a broker transport, each read goes to the broker first, after the pre-call checks
 * an embedded read makes (a relative `since` is the broker's to resolve); it runs embedded when the broker says it is
 * not offered, when the transport fails, or when its answer is not a broker answer. Without one, every read runs
 * embedded over the consumer's own host.
 */
export function sourceReader(options: { readonly host: ReadHost; readonly broker?: BrokerTransport }): SourceReader {
  const { host, broker } = options
  const embedded = async (request: PolicyReadCall): Promise<ReaderOutcome> => ({ ...(await read(host, request as ReadRequest)), via: "embedded" })
  const policyFailure = (error: ReturnType<typeof failure>, via: "broker" | "embedded" = "broker"): ReaderOutcome => ({ ok: false, failure: error, via })

  const readThroughPolicy = async (request: PolicyReadCall, transport: BrokerTransport): Promise<ReaderOutcome> => {
    const authority = request.hostPolicy.authority
    const prepared = await preparePolicyRead({
      installed: request.installed,
      source: request.source,
      grant: request.grant,
      consumer: request.consumer,
      policy: request.policy,
      hostPolicy: request.hostPolicy,
      ...(request.scope === undefined ? {} : { scope: request.scope }),
      ...(request.cursor === undefined ? {} : { cursor: request.cursor }),
      ...(request.since === undefined ? {} : { since: request.since }),
      ...(request.limit === undefined ? {} : { limit: request.limit }),
      ...(request.thumbnails === undefined ? {} : { thumbnails: request.thumbnails }),
      ...(request.params === undefined ? {} : { params: request.params }),
      ...(request.pick === undefined ? {} : { pick: request.pick }),
      context: request.context,
    })
    if (!prepared.ok) return { ok: false, failure: prepared.failure, via: "embedded" }
    const { plan, source, options: acceptedOptions } = prepared.value
    const dispatch = await verifyPolicyCheckpoint(authority, plan, "dispatch")
    if (!dispatch.ok) return { ok: false, failure: dispatch.failure, via: "embedded" }
    const settleFailure = async (value: ReadFailure, answerValue: unknown, cachedValue?: boolean): Promise<ReaderOutcome> => {
      if (source.cost.class === "free") {
        return { ...policyFailure(value), ...(cachedValue === undefined ? {} : { cached: cachedValue }) }
      }
      const settled = await settleReadAtDelivery(authority, plan, source.cost, answerValue)
      if (!settled.ok) return { ...policyFailure(settled.failure), ...(cachedValue === undefined ? {} : { cached: cachedValue }) }
      return { ...policyFailure(noRetryPaidFailure(value)), ...(cachedValue === undefined ? {} : { cached: cachedValue }) }
    }
    let rawAnswer: unknown
    try {
      rawAnswer = await transport(brokerRequest(request as ReadRequest, { plan }), request.signal)
    } catch (error) {
      return settleFailure(failureFromError(error), undefined)
    }
    const captured = snapshotTransportAnswer(rawAnswer, "the broker answer")
    if (!captured.ok) {
      return settleFailure(failure("UNAVAILABLE", "the broker answered a value that could not be isolated", "Do not start another paid read automatically; inspect the broker response and status before a new read."), undefined)
    }
    const answer = captured.value
    if (!isBrokerAnswer(answer)) {
      return settleFailure(failure("UNAVAILABLE", "the broker answered something that is not a broker answer", "Do not start another paid read automatically; inspect the broker response and status before a new read."), undefined)
    }
    if (answer.offered === false) {
      // Explicit broker unavailability before any dispatch is the only case that may read embedded, with fresh checks.
      return embedded(request)
    }
    if (!answer.ok) {
      const refusal = failureFromError({
        code: answer.code,
        message: answer.message,
        data: { ...(answer.next === undefined ? {} : { next: answer.next }), ...(answer.retryAfterSec === undefined ? {} : { retryAfterSec: answer.retryAfterSec }) },
      })
      return settleFailure(refusal, undefined)
    }
    const cached: boolean | undefined = answer.cached === true ? true : answer.cached === false ? false : undefined
    if (answer.cached === true) {
      if (answer.cacheKey !== plan.cacheKey) {
        return settleFailure(failure("PERMISSION_DENIED", "the cached result belongs to another binding, request or viewer", "Read again within the current binding and request."), answer.value, cached)
      }
      const hit = await verifyPolicyCache(authority, plan, answer.cacheKey)
      if (!hit.ok) return settleFailure(hit.failure, answer.value, cached)
    }
    const accepted = acceptAnswer(source, plan.account, answer.value, acceptedOptions)
    if (!accepted.ok && source.cost.class === "free") {
      return { ...accepted, via: "broker", ...(cached === undefined ? {} : { cached }) }
    }
    const settled = await settleReadAtDelivery(authority, plan, source.cost, answer.value)
    if (!settled.ok) return { ...policyFailure(settled.failure), ...(cached === undefined ? {} : { cached }) }
    if (!accepted.ok) return { ...policyFailure(noRetryPaidFailure(accepted.failure)), ...(cached === undefined ? {} : { cached }) }
    return { ...accepted, via: "broker", ...(cached === undefined ? {} : { cached }) }
  }

  return {
    async read(requestInput) {
      const hostPolicy = (host as { readonly policy?: ReadPolicyHost } | undefined)?.policy
      const snapshot = snapshotPolicyReadCall({ ...requestInput, hostPolicy: hostPolicy as ReadPolicyHost })
      if (!snapshot.ok) return { ok: false, failure: snapshot.failure, via: "embedded" }
      if (broker === undefined) return embedded(snapshot.value)
      return readThroughPolicy(snapshot.value, broker)
    },
  }
}
