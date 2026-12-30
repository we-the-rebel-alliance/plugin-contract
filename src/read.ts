/**
 * `read`: the consumer-side call (design §3). Every project reads a source the same way, with no host required:
 *
 * 1. the manifest comes from the installed package (`readInstalledManifest`), and the grant must be for the same
 *    manifest hash, consumer source, account and scope;
 * 2. `since` and `pick` are resolved and checked before anything is called;
 * 3. the call runs in a session fenced by exactly the grant's rules (`sessionRules`), opened and closed by the host;
 * 4. the answer is checked: its account, `trust: "untrusted"`, its size against `maxBytes`, and a snapshot's `data`
 *    against its output schema; then `pick` keeps only the picked paths.
 *
 * The host reads the plugin's status for its account aliases, then opens a session with given rules and calls the
 * plugin's RPC method in it. Each app implements them over its own OpenCode server. An app keeps its own cursor:
 * `read` returns the page and never stores anything.
 */
import { findMethod, findSource, maxBytesOf, type InstalledManifest, type OwnerOrg, type SourceItem } from "./manifest.ts"
import { DEFAULT_ALIAS } from "./accounts/alias.ts"
import { canonicalScope } from "./cursor.ts"
import { accountInput } from "./internal/account-input.ts"
import type { Checked } from "./internal/checked.ts"
import { PAGE, probeResultProblems, resultProblems } from "./internal/events.ts"
import { failure, failureFromError, type ReadFailure } from "./internal/failure.ts"
import type { ParamsContext } from "./params.ts"
import { detailRules, methodAction, probeRules, sessionRules, type Grant, type PermissionRule } from "./access.ts"
import { pick } from "./pick.ts"
import { checkOutput, isOutputName } from "./outputs.ts"
import type { ReadPolicyAttachment, ReadPolicyHost } from "./read-policy.ts"
import { preparePolicyRead, settleReadAtDelivery, snapshotPolicyReadCall, snapshotTransportAnswer, verifyPolicyCheckpoint, type PolicyReadCall } from "./internal/read-policy-request.ts"
import { noRetryPaidFailure } from "./internal/read-usage.ts"

export type { FailureCode, ReadFailure } from "./internal/failure.ts"

/** What a project's host does for `read`. */
export interface ReadHost {
  /** Trusted server-side read policy attachment: authority resolver and reviewed source metadata. */
  readonly policy: ReadPolicyHost
  /** Opens a session whose rules are exactly `rules`, for one read; `close` ends it. */
  openSession(request: { readonly rules: readonly PermissionRule[]; readonly title: string }): Promise<{ readonly sessionID: string; close(): Promise<void> }>
  /**
   * Reads the installed plugin's `status` answer (contract §11). Its `accounts` supply the aliases a fence may name;
   * the host calls the plugin's status method, never a caller-supplied list. Absent: a fenced call refuses rather than
   * guess the accounts.
   */
  status?(request: { readonly package: string }): Promise<unknown>
  /**
   * Calls a plugin's method in that session: `POST /api/rpc/<plugin id>/<method>` with `{ sessionID, input }`, and for
   * a commit `{ sessionID, input, grant, consumer }` beside them. The host maps the package to its plugin id, from its
   * own record of installed plugins.
   */
  call(request: {
    readonly package: string
    readonly method: string
    readonly sessionID: string
    readonly input: Readonly<Record<string, unknown>>
    /** A host-signed action grant, in the envelope's `grant`: a commit's confirmation. `read` never sets it. */
    readonly grant?: string
    /** The consumer the grant was issued to, in the envelope's `consumer`, beside `grant`. */
    readonly consumer?: string
    /** Optional W3C traceparent propagated onto the brick/plugin RPC call. */
    readonly traceparent?: string
    /** Optional W3C tracestate carried alongside `traceparent`. */
    readonly tracestate?: string
    /** Exact paid read invocation id for trusted transport and usage association; absent on free reads. */
    readonly invocationId?: string
    readonly signal?: AbortSignal
  }): Promise<unknown>
}

/** One read of a source. */
export interface ReadRequest {
  readonly installed: InstalledManifest
  readonly source: string
  readonly grant: Grant
  /** The consumer reading; must be the grant's. */
  readonly consumer: string
  /** Legacy scope is refused in v2; the discriminated selection travels in `policy.selection`. */
  readonly scope?: Readonly<Record<string, readonly string[]>>
  /**
   * Required v2 policy attachment. Its request choices are checked against the trusted server-side `ReadHost.policy`
   * authority before any transport or provider call. It carries no cost bound, ceiling or approval; those come only
   * from authenticated host authority evidence.
   */
  readonly policy: ReadPolicyAttachment
  /** An events read. */
  readonly cursor?: string
  readonly since?: string
  readonly limit?: number
  /** Ask for each event's `thumbnail` (#42). Only a source that declares `thumbnails` accepts it. */
  readonly thumbnails?: true
  /** A snapshot read: the params the source declares, checked against each param's JSON Schema. */
  readonly params?: Readonly<Record<string, unknown>>
  /** A snapshot read. */
  readonly pick?: readonly string[]
  readonly context: ParamsContext
  /** Optional W3C traceparent propagated onto the host call. */
  readonly traceparent?: string
  /** Optional W3C tracestate carried alongside `traceparent`. */
  readonly tracestate?: string
  readonly signal?: AbortSignal
}

/** An events page, as the plugin answered it (design §2.1). */
export interface EventsPage {
  readonly source: string
  readonly account: string
  readonly owner: { readonly id: string; readonly label?: string }
  readonly events: readonly Readonly<Record<string, unknown>>[]
  readonly cursor: string
  readonly more: boolean
  readonly trust: "untrusted"
  readonly refused?: readonly unknown[]
  readonly failed?: readonly unknown[]
  readonly gap?: { readonly reason: string; readonly since: string }
  /** Provider-reported measured usage; checked within the host bound and ceiling for a paid source before delivery. */
  readonly cost?: unknown
  readonly [key: string]: unknown
}

/** A snapshot, as the plugin answered it, after `pick`. */
export interface Snapshot {
  readonly data: Readonly<Record<string, unknown>>
  readonly asOf: string
  /** Provider-reported measured usage; checked within the host bound and ceiling for a paid source before delivery. */
  readonly cost?: unknown
  readonly trust: "untrusted"
}

export type ReadOutcome =
  | { readonly ok: true; readonly kind: "events"; readonly page: EventsPage }
  | { readonly ok: true; readonly kind: "snapshot"; readonly snapshot: Snapshot }
  | { readonly ok: false; readonly failure: ReadFailure }

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const refused = (code: Parameters<typeof failure>[0], what: string, next: string): ReadOutcome => ({ ok: false, failure: failure(code, what, next) })
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

/** A paid source cannot use a legacy route that has no authenticated cost authority or measured usage verification. */
function paidRouteRefusal(source: SourceItem, route: string): ReadFailure | undefined {
  if (source.cost.class === "free") return undefined
  return failure(
    "BUDGET_EXCEEDED",
    `${source.id} is a paid (${source.cost.class}) source, and no authenticated host cost authority and measured usage are available for ${route}`,
    "Use a paid source read with authenticated host authority, or do not use this paid path.",
  )
}

/** The answer's problems against the contract, as a failure; undefined when it keeps it. */
function checkAnswer(source: SourceItem, account: string, answer: unknown): ReadFailure | undefined {
  const size = bytes(answer)
  if (size > maxBytesOf(source)) return failure("TOO_LARGE", `${source.id} answered ${size} bytes, over its ${maxBytesOf(source)}`, "Read a smaller window or fewer items.")
  if (!plain(answer)) return failure("SCHEMA_VIOLATION", `${source.id} answered something that is not an object`, "Report it to the plugin's maintainers.")
  if (answer["trust"] !== "untrusted") return failure("SCHEMA_VIOLATION", `${source.id}'s answer is not marked trust: "untrusted"`, "Report it to the plugin's maintainers.")
  if (answer["account"] !== undefined && answer["account"] !== account) {
    return failure("ACCOUNT_MISMATCH", `${source.id} answered for another account than the one granted`, "Sign the plugin in to the granted account, or ask the person to grant this one.")
  }
  return undefined
}

/**
 * The aliases a fence may name, from the installed plugin's own `status.accounts` (contract §11). The host reads the
 * status; a caller cannot invent the list. A host without a status reader, or a status without an accounts list, is
 * refused rather than defaulted. A plugin with no accounts has one implicit `default` account.
 */
export async function statusAliases(host: Pick<ReadHost, "status">, installed: InstalledManifest): Promise<{ readonly ok: true; readonly value: readonly string[] } | { readonly ok: false; readonly failure: ReadFailure }> {
  if (host.status === undefined) {
    return { ok: false, failure: failure("UNAVAILABLE", `${installed.package} does not expose its status`, "The host must read the plugin's status before it can fence an account.") }
  }
  let answer: unknown
  try {
    answer = await host.status({ package: installed.package })
  } catch (error) {
    return { ok: false, failure: failureFromError(error) }
  }
  if (!plain(answer) || !Array.isArray(answer["accounts"])) {
    return { ok: false, failure: failure("UNAVAILABLE", `${installed.package}'s status does not list its accounts`, "The host must read the plugin's status before it can fence an account.") }
  }
  const aliases: string[] = []
  for (const account of answer["accounts"]) {
    if (!plain(account) || typeof account["alias"] !== "string" || account["alias"] === "") {
      return { ok: false, failure: failure("UNAVAILABLE", `${installed.package}'s status has an account without an alias`, "The host must read the plugin's status before it can fence an account.") }
    }
    aliases.push(account["alias"])
  }
  const unique = [...new Set(aliases)]
  if (unique.length === 0 && installed.manifest.accounts !== undefined) {
    return { ok: false, failure: failure("UNAVAILABLE", `${installed.package}'s status lists no accounts`, "The host must read a status with the plugin's declared accounts before it can fence one.") }
  }
  return { ok: true, value: unique.length === 0 ? [DEFAULT_ALIAS] : unique }
}

/** Runs one call in a fenced session, and always closes the session. */
async function fencedCall(
  host: ReadHost,
  rules: Checked<readonly PermissionRule[]>,
  call: Omit<Parameters<ReadHost["call"]>[0], "sessionID">,
  title: string,
  beforeCall?: () => Promise<{ readonly ok: true } | { readonly ok: false; readonly failure: ReadFailure }>,
): Promise<
  | { readonly ok: true; readonly answer: unknown; readonly dispatched: true }
  | { readonly ok: false; readonly failure: ReadFailure; readonly dispatched: boolean }
> {
  if (!rules.ok) return { ok: false, failure: failure("PERMISSION_DENIED", rules.problems.join("; "), "Fix the source's declaration or the grant."), dispatched: false }
  let session: Awaited<ReturnType<ReadHost["openSession"]>> | undefined
  let dispatched = false
  try {
    session = await host.openSession({ rules: rules.value, title })
    if (beforeCall !== undefined) {
      const checked = await beforeCall()
      if (!checked.ok) return { ...checked, dispatched: false }
    }
    dispatched = true
    const raw = await host.call({ ...call, sessionID: session.sessionID })
    const captured = snapshotTransportAnswer(raw, "the read answer")
    if (!captured.ok) return { ...captured, dispatched: true }
    return { ok: true, answer: captured.value, dispatched: true }
  } catch (error) {
    return { ok: false, failure: failureFromError(error), dispatched }
  } finally {
    await session?.close().catch(() => undefined)
  }
}

/** A v2 read under the frozen policy: preflight, dispatch checks, fenced call, answer check, then delivery check. */
async function readUnderPolicy(host: ReadHost, request: PolicyReadCall): Promise<ReadOutcome> {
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
  if (!prepared.ok) return { ok: false, failure: prepared.failure }
  const { plan, source, input, options } = prepared.value
  const authority = request.hostPolicy.authority
  const dispatch = await verifyPolicyCheckpoint(authority, plan, "dispatch")
  if (!dispatch.ok) return { ok: false, failure: dispatch.failure }
  const accounts = await statusAliases(host, request.installed)
  if (!accounts.ok) return { ok: false, failure: accounts.failure }
  const called = await fencedCall(
    host,
    sessionRules(source, request.grant, accounts.value),
    {
      package: request.installed.package,
      method: plan.source.method,
      input,
      ...(source.cost.class === "free" ? {} : { invocationId: plan.invocationId }),
      ...(request.traceparent === undefined ? {} : { traceparent: request.traceparent }),
      ...(request.tracestate === undefined ? {} : { tracestate: request.tracestate }),
      ...(request.signal ? { signal: request.signal } : {}),
    },
    `${request.consumer} reads ${source.id}`,
    async () => {
      const current = await verifyPolicyCheckpoint(authority, plan, "dispatch")
      return current.ok ? { ok: true } : { ok: false, failure: current.failure }
    },
  )
  if (!called.ok) {
    if (source.cost.class !== "free" && called.dispatched) {
      const settled = await settleReadAtDelivery(authority, plan, source.cost, undefined)
      if (!settled.ok) return { ok: false, failure: settled.failure }
      return { ok: false, failure: noRetryPaidFailure(called.failure) }
    }
    return { ok: false, failure: called.failure }
  }
  const answer = called.answer
  const accepted = acceptAnswer(source, plan.account, answer, options)
  if (!accepted.ok) {
    if (source.cost.class === "free") return accepted
    const settled = await settleReadAtDelivery(authority, plan, source.cost, answer)
    if (!settled.ok) return { ok: false, failure: settled.failure }
    return { ok: false, failure: noRetryPaidFailure(accepted.failure) }
  }
  const settled = await settleReadAtDelivery(authority, plan, source.cost, answer)
  if (!settled.ok) return { ok: false, failure: settled.failure }
  return accepted
}

/** Reads a source under a grant, in a session fenced by the grant's rules. Never throws for a refused or failed read. */
export async function read(host: ReadHost, requestInput: ReadRequest): Promise<ReadOutcome> {
  const hostPolicy = (host as { readonly policy?: ReadPolicyHost } | undefined)?.policy
  const snapshot = snapshotPolicyReadCall({ ...requestInput, hostPolicy: hostPolicy as ReadPolicyHost })
  if (!snapshot.ok) return { ok: false, failure: snapshot.failure }
  return readUnderPolicy(host, snapshot.value)
}

/**
 * A source's answer, checked as the contract says and picked: the account, `trust: "untrusted"`, the size against
 * `maxBytes`, an events page's shape or a snapshot's output, then `pick`. The same checks whoever made the call: `read`
 * embedded, or a host's broker (`catalog`), so a broker never needs to be trusted for shape.
 */
export function acceptAnswer(source: SourceItem, account: string, answer: unknown, options: { readonly limit?: number; readonly pick?: readonly string[]; readonly thumbnails?: true } = {}): ReadOutcome {
  const problem = checkAnswer(source, account, answer)
  if (problem) return { ok: false, failure: problem }
  const value = answer as Record<string, unknown>
  if (source.kind === "events") {
    // The page against the events contract with §2.1's additions, under the source's maxBytes (checked above), and the
    // limit the read asked for.
    const problems = resultProblems(value, options.limit ?? PAGE.max, maxBytesOf(source), {
      ...(options.thumbnails === true ? { thumbnails: true } : {}),
      ...(source.urlHosts === undefined ? {} : { urlHosts: source.urlHosts }),
      ...(source.urlSchemes === undefined ? {} : { urlSchemes: source.urlSchemes }),
    })
    if (problems.length > 0) {
      return { ok: false, failure: failure("SCHEMA_VIOLATION", `${source.id}'s page breaks the events contract: ${problems.slice(0, 3).join("; ")}`, "Report it to the plugin's maintainers.") }
    }
    const expectedSource = source.input?.["source"]
    if (typeof expectedSource === "string" && value["source"] !== expectedSource) {
      return { ok: false, failure: failure("SCHEMA_VIOLATION", `${source.id}'s page names source ${JSON.stringify(value["source"])} instead of ${expectedSource}`, "Report it to the plugin's maintainers.") }
    }
    return { ok: true, kind: "events", page: value as EventsPage }
  }
  if (isOutputName(source.output) || source.outputSchema !== undefined) {
    // A registry output keeps its registry schema; an x- output is checked against the source's inline outputSchema.
    // An x- source that states no schema is read unchecked, as it was before the field existed (D301).
    const checked = checkOutput(source.output, value["data"], source.outputSchema)
    if (!checked.ok) return { ok: false, failure: failure("SCHEMA_VIOLATION", `${source.id}'s data breaks the ${source.output} schema: ${checked.problems.slice(0, 3).join("; ")}`, "Report it to the plugin's maintainers.") }
  }
  if (typeof value["asOf"] !== "string" || !Number.isFinite(Date.parse(value["asOf"]))) {
    return { ok: false, failure: failure("SCHEMA_VIOLATION", `${source.id}'s snapshot has no asOf time`, "Report it to the plugin's maintainers.") }
  }
  let picked = value["data"] as Record<string, unknown>
  if (options.pick !== undefined) {
    const kept = pick(picked, options.pick)
    picked = kept.ok ? kept.data : {}
  }
  return {
    ok: true,
    kind: "snapshot",
    snapshot: { data: picked, asOf: value["asOf"], ...(value["cost"] === undefined ? {} : { cost: value["cost"] }), trust: "untrusted" },
  }
}

/** A detail read of one event (design §2.2 `details`). */
export interface DetailRequest {
  readonly installed: InstalledManifest
  readonly source: string
  readonly detail: string
  readonly grant: Grant
  readonly consumer: string
  /** Required v2 policy attachment checked against `ReadHost.policy` before any transport or provider call. */
  readonly policy: ReadPolicyAttachment
  /** The event the detail is read for, as the source listed it. Inputs come only from its API fields. */
  readonly event: Readonly<Record<string, unknown>>
  /** Host time and account context for policy evaluation; defaults to current UTC time when absent. */
  readonly context?: ParamsContext
  readonly traceparent?: string
  readonly tracestate?: string
  readonly signal?: AbortSignal
}

/**
 * The detail's `fields`: exactly the event fields its `from` names, taken from the event as the source listed it, and
 * nothing else. An event's `title` and `text` are never among them, so item text cannot choose what is read next.
 */
export function detailFields(source: SourceItem, detailId: string, event: Readonly<Record<string, unknown>>): Checked<Record<string, unknown>> {
  const detail = source.details?.find((entry) => entry.id === detailId)
  if (!detail) return { ok: false, problems: [`${source.id} declares no detail read ${detailId}`] }
  const fields: Record<string, unknown> = {}
  const problems: string[] = []
  for (const field of detail.from) {
    if (event[field] === undefined || event[field] === null) problems.push(`the event has no ${field} for ${detailId}`)
    else fields[field] = event[field]
  }
  return problems.length === 0 ? { ok: true, value: fields } : { ok: false, problems }
}

/**
 * Reads one event detail under `ReadHost.policy`: checks policy authority at preflight, dispatch and delivery, fences
 * the session with `detailRules`, and forwards only the fields `detail.from` declares on `request.event`.
 */
export async function readDetail(host: ReadHost, request: DetailRequest): Promise<{ readonly ok: true; readonly answer: unknown } | { readonly ok: false; readonly failure: ReadFailure }> {
  const { installed } = request
  const source = findSource(installed.manifest, request.source)
  if (!source) return { ok: false, failure: failure("UNAVAILABLE", `${installed.package} declares no source ${request.source}`, "Check the source id.") }
  const detail = source.details?.find((entry) => entry.id === request.detail)
  if (!detail) return { ok: false, failure: failure("UNAVAILABLE", `${source.id} declares no detail read ${request.detail}`, "Check the detail id against the source's manifest.") }
  if (!plain(request.event)) {
    return { ok: false, failure: failure("SCHEMA_VIOLATION", `${detail.id} needs an event object`, "Pass the event returned by the source.") }
  }
  const fields = detailFields(source, request.detail, request.event)
  if (!fields.ok) {
    return { ok: false, failure: failure("SCHEMA_VIOLATION", fields.problems.join("; "), "Pass an event carrying every field the detail's from list names.") }
  }
  const hostPolicy = (host as { readonly policy?: ReadPolicyHost } | undefined)?.policy
  if (request.policy === undefined || hostPolicy === undefined) {
    const paidRefusal = paidRouteRefusal(source, "detail reads")
    if (paidRefusal !== undefined) return { ok: false, failure: paidRefusal }
  }
  const prepared = await preparePolicyRead({
    installed: request.installed,
    source: request.source,
    grant: request.grant,
    consumer: request.consumer,
    policy: request.policy,
    hostPolicy: hostPolicy as ReadPolicyHost,
    context: request.context ?? { now: new Date(), timeZone: "UTC" },
  })
  if (!prepared.ok) return { ok: false, failure: prepared.failure }
  const { plan } = prepared.value
  const authority = (hostPolicy as ReadPolicyHost).authority
  const dispatch = await verifyPolicyCheckpoint(authority, plan, "dispatch")
  if (!dispatch.ok) return { ok: false, failure: dispatch.failure }
  const accounts = await statusAliases(host, request.installed)
  if (!accounts.ok) return { ok: false, failure: accounts.failure }
  const called = await fencedCall(
    host,
    detailRules(source, request.detail, request.grant, accounts.value),
    {
      package: request.installed.package,
      method: detail.method,
      input: { ...fields.value, ...accountInput(request.installed, plan.account) },
      ...(source.cost.class === "free" ? {} : { invocationId: plan.invocationId }),
      ...(request.traceparent === undefined ? {} : { traceparent: request.traceparent }),
      ...(request.tracestate === undefined ? {} : { tracestate: request.tracestate }),
      ...(request.signal ? { signal: request.signal } : {}),
    },
    `${request.consumer} reads ${detail.id}`,
    async () => {
      const current = await verifyPolicyCheckpoint(authority, plan, "dispatch")
      return current.ok ? { ok: true } : { ok: false, failure: current.failure }
    },
  )
  if (!called.ok) {
    if (source.cost.class !== "free" && called.dispatched) {
      const settled = await settleReadAtDelivery(authority, plan, source.cost, undefined)
      if (!settled.ok) return { ok: false, failure: settled.failure }
      return { ok: false, failure: noRetryPaidFailure(called.failure) }
    }
    return { ok: false, failure: called.failure }
  }
  const answer = called.answer
  const problem = checkAnswer(source, plan.account, answer)
  if (problem) {
    if (source.cost.class === "free") return { ok: false, failure: problem }
    const settled = await settleReadAtDelivery(authority, plan, source.cost, answer)
    if (!settled.ok) return { ok: false, failure: settled.failure }
    return { ok: false, failure: noRetryPaidFailure(problem) }
  }
  const settled = await settleReadAtDelivery(authority, plan, source.cost, answer)
  if (!settled.ok) return { ok: false, failure: settled.failure }
  return { ok: true, answer }
}

/** What `probe` answers: the signed-in owner and the scopes the provider sign-in holds. It reads no content. */
export interface ProbeAnswer {
  readonly source: string
  readonly account: string
  /**
   * The signed-in owner. `verified: false` marks an owner the provider does not confirm (#30, item 13), and `orgs`
   * carries the organizations the provider reports (#44 item 2), at most five.
   */
  readonly owner: { readonly id: string; readonly label: string; readonly verified?: false; readonly orgs?: readonly OwnerOrg[] }
  readonly scopes?: readonly string[]
  readonly cost?: unknown
  readonly trust: "untrusted"
}

/**
 * Probes a source for an account, in a session fenced by the plugin's `methods.probe` action and the provider
 * operations that method declares. The descriptor is the only source of those operations: a caller cannot supply or
 * widen them. The source's own method action fences a read; `probe` adds no content. The call is `probe` with
 * `{ source?, account }`, and the answer's owner id is `owner.id`.
 */
export async function probe(host: ReadHost, request: { readonly installed: InstalledManifest; readonly source: string; readonly account: string; readonly traceparent?: string; readonly tracestate?: string; readonly signal?: AbortSignal }): Promise<{ readonly ok: true; readonly answer: ProbeAnswer } | { readonly ok: false; readonly failure: ReadFailure }> {
  const source = findSource(request.installed.manifest, request.source)
  if (!source) return { ok: false, failure: failure("UNAVAILABLE", `${request.installed.package} declares no source ${request.source}`, "Check the source id.") }
  const paidRefusal = paidRouteRefusal(source, "probe calls")
  if (paidRefusal !== undefined) return { ok: false, failure: paidRefusal }
  const method = findMethod(request.installed.manifest, "probe")
  if (method === undefined) return { ok: false, failure: failure("PERMISSION_DENIED", `${request.installed.package} declares no probe method`, "Declare probe in the manifest's methods.") }
  const operations = method.operations ?? []
  const name = typeof source.input?.["source"] === "string" ? { source: source.input["source"] } : {}
  const accounts = await statusAliases(host, request.installed)
  if (!accounts.ok) return { ok: false, failure: accounts.failure }
  const called = await fencedCall(
    host,
    probeRules(source, request.account, operations, methodAction(request.installed.manifest.plugin.name, "probe"), accounts.value),
    {
      package: request.installed.package,
      method: "probe",
      input: { ...name, account: request.account },
      ...(request.traceparent === undefined ? {} : { traceparent: request.traceparent }),
      ...(request.tracestate === undefined ? {} : { tracestate: request.tracestate }),
      ...(request.signal ? { signal: request.signal } : {}),
    },
    `probe ${source.id}`,
  )
  if (!called.ok) return called
  const answer = called.answer
  if (plain(answer) && answer["owner"] === null) {
    return { ok: false, failure: failure("NEEDS_SIGN_IN", `${source.id} is not signed in`, "Sign the plugin in to the account you mean. A probe refuses with NEEDS_SIGN_IN; it never answers owner: null.") }
  }
  if (plain(answer) && typeof answer["account"] === "string" && answer["account"] !== request.account) return { ok: false, failure: failure("ACCOUNT_MISMATCH", `${source.id} is signed in to another account`, "Sign the plugin in to the account you mean.") }
  const problems = probeResultProblems(answer, { ...(typeof source.input?.["source"] === "string" ? { source: source.input["source"] } : {}), account: request.account })
  if (problems.length > 0) {
    return { ok: false, failure: failure("SCHEMA_VIOLATION", `${source.id}'s probe answer is not the contract's: ${problems[0]}`, "Report it to the plugin's maintainers.") }
  }
  return { ok: true, answer: answer as unknown as ProbeAnswer }
}
