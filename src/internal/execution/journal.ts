/**
 * The durable execution journal (contract §8, C3): one SQLite file with the plan/execution state machine, the
 * single-use grant ledger and bounded results. It uses only Node's built-in `node:sqlite` API and has no in-memory
 * fallback: an explicit file path is required.
 *
 * States: planned → reserved → executing → succeeded | failed | uncertain. Only one claimant can reserve or claim a
 * plan. Grant single use and execution intent are one transaction. On restart `recover` fences the prior claimant:
 * stale reservations and consumed approvals with no dispatch start become `failed`; started dispatches become
 * `uncertain`. A terminal record is a durable tombstone until explicitly pruned; an unknown or pruned plan is never
 * executable.
 */
import { execFileSync } from "node:child_process"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname } from "node:path"
import { DatabaseSync } from "node:sqlite"
import type { GrantClaims, GrantStore } from "../../grant.ts"
import { digestInput } from "../../grant/input.ts"
import { canonicalJson, MAX_BYTES_DEFAULT, type Manifest } from "../../manifest.ts"
import { failure, RECONCILIATION_NEXT, type ReadFailure } from "../failure.ts"
import { bindingContextProblem } from "../plain-json.ts"
import { parseHostCostCeiling, parseSpendCostBound, type UnknownCost, type UsdMicros } from "./cost.ts"
import { validateHostMeasurement, type HostMeasurementRequest } from "./measurement.ts"
import { redactWriteOnly } from "./write-only.ts"

/** Internal in-memory hint for a plugin-local caller operation id recorded before opaque identity derivation. Never persisted. */
export const PRIOR_DIRECT_OPERATION_ID = Symbol.for("@we-the-rebel-alliance/plugin-contract/prior-direct-operation-id")

/** The plan limit: fifteen minutes, the longest an unanswered preview stays committable. */
export const PLAN_TTL_MS = 15 * 60_000

/** The bytes in every minted plan id: 128 random bits, so consent binds to a value nobody can guess. */
export const PLAN_ID_BYTES = 16

/** The most bytes of JSON a stored plan answer or commit result may take: 64 KB. */
export const PLAN_MAX_BYTES = MAX_BYTES_DEFAULT

/** The most bytes of JSON a stored commit result may take. */
export const RESULT_MAX_BYTES = MAX_BYTES_DEFAULT

/** Parse macOS `sysctl -n kern.boottime` output (`{ sec = 1735500000, usec = 123456 } ...`) into a stable boot token. */
export function parseDarwinBootTime(output: string): string | undefined {
  const sec = /\bsec\s*=\s*(\d+)/.exec(output)?.[1]
  if (sec !== undefined) {
    const usec = /\busec\s*=\s*(\d+)/.exec(output)?.[1] ?? "0"
    return `${sec}.${usec}`
  }
  const trimmed = output.trim().replace(/\s+/g, " ")
  return trimmed === "" ? undefined : trimmed
}

/** Parse macOS `ps -p <pid> -o lstart=` output into a normalised start timestamp token. */
export function parseDarwinPsStart(output: string): string | undefined {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter((line) => line !== "")
  if (lines.length === 0) return undefined
  return lines[lines.length - 1]
}

let cachedDarwinBoot: string | null | undefined

function darwinBootIdentity(): string | undefined {
  if (cachedDarwinBoot !== undefined) return cachedDarwinBoot ?? undefined
  try {
    const raw = execFileSync("sysctl", ["-n", "kern.boottime"], {
      encoding: "utf8",
      timeout: 2_000,
      stdio: ["ignore", "pipe", "ignore"],
    })
    const parsed = parseDarwinBootTime(raw)
    cachedDarwinBoot = parsed ?? null
    return parsed
  } catch {
    cachedDarwinBoot = null
    return undefined
  }
}

/** The process start identity on Linux (`/proc`) or macOS (`ps` + `kern.boottime`), so a reused PID is never mistaken for a live owner. */
function processStartIdentity(pid: number): string | undefined {
  if (!Number.isInteger(pid) || pid <= 0) return undefined
  if (process.platform === "darwin") {
    try {
      const raw = execFileSync("ps", ["-p", String(pid), "-o", "lstart="], {
        encoding: "utf8",
        timeout: 2_000,
        stdio: ["ignore", "pipe", "ignore"],
      })
      const started = parseDarwinPsStart(raw)
      if (started === undefined) return undefined
      const boot = darwinBootIdentity() ?? "darwin"
      return `darwin:${boot}:${started}`
    } catch {
      return undefined
    }
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8")
    const close = stat.lastIndexOf(")")
    if (close === -1) return undefined
    const fields = stat.slice(close + 1).trim().split(/\s+/)
    const starttime = fields[19]
    if (starttime === undefined || starttime === "") return undefined
    const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()
    return `${boot}:${starttime}`
  } catch {
    return undefined
  }
}

const CURRENT_PROCESS_START = processStartIdentity(process.pid) ?? ""

export function processIsAlive(
  pid: number,
  start: string | null,
  readStart: (pid: number) => string | undefined = processStartIdentity,
): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  if (pid === process.pid) {
    const current = readStart === processStartIdentity ? CURRENT_PROCESS_START : (readStart(pid) ?? "")
    if (start !== null && start !== "" && current !== "" && start !== current) return false
    return true
  }
  const actual = readStart(pid)
  if (actual !== undefined) {
    if (start !== null && start !== "" && actual !== start) return false
    return true
  }
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return typeof error === "object" && error !== null && (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

/** How long terminal records stay as tombstones by default: seven days, the replay and reconciliation window. */
export const DEFAULT_TOMBSTONE_MS = 7 * 24 * 60 * 60_000

/** Every execution state, in the contract's order. */
export const EXECUTION_STATES = ["planned", "reserved", "executing", "succeeded", "failed", "uncertain"] as const
export type ExecutionState = (typeof EXECUTION_STATES)[number]

/** The authoritative durable owner of one plan: the plugin door or the host adapter executing alone. */
export type ExecutionOwner = "door" | "host"

/** Every action consequence in v2. `local` is exclusive. */
export const EXECUTION_EFFECTS = ["local", "notify", "spend", "irreversible"] as const
export type ExecutionEffect = (typeof EXECUTION_EFFECTS)[number]

/** A refusal in the contract's form, with the code and both sentences. */
export interface ExecutionRefusal extends ReadFailure {
  readonly ok: false
  readonly what: string
}

/** A portable canonical JSON digest (`sha256:` and 64 lowercase hex digits). */
export function digestValue(value: unknown): string {
  return `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}`
}

function refuse(code: Parameters<typeof failure>[0], what: string, next: string): ExecutionRefusal {
  const built = failure(code, what, next)
  return { ok: false, code: built.code, what: what.replace(/[.\s]+$/, ""), next: built.next, message: built.message }
}

/** The public preview digest: the fields a person sees, never the register-minted planId or private plan data. */
export function previewDigestOf(answer: Readonly<Record<string, unknown>>): string {
  const publicView: Record<string, unknown> = { method: answer["method"] }
  for (const key of ["output", "reaches", "changes", "cost", "trust"]) if (Object.hasOwn(answer, key)) publicView[key] = answer[key]
  return digestValue(publicView)
}

/** A fresh plan id: 16 random bytes as base64url. */
export function mintPlanId(): string {
  return randomBytes(PLAN_ID_BYTES).toString("base64url")
}

/** The canonical digest of an input value, or an ExecutionRefusal when it is not JSON. */
function inputDigestOf(value: unknown): { ok: true; digest: string; text: string } | ExecutionRefusal {
  try {
    const text = canonicalJson(value ?? {})
    return { ok: true, digest: `sha256:${createHash("sha256").update(text).digest("hex")}`, text }
  } catch {
    return refuse("INPUT_INVALID", "the execution input is not JSON", "Pass a JSON input to the plan.")
  }
}

/** The digest of a direct binding context, or null when none was passed. The raw context is never stored. */
function bindingContextDigestOf(value: unknown): { ok: true; digest: string | null } | ExecutionRefusal {
  if (value === undefined) return { ok: true, digest: null }
  const problem = bindingContextProblem(value)
  if (problem !== undefined) return refuse("SCHEMA_VIOLATION", `the direct binding context ${problem}`, "Pass a plain JSON binding context object.")
  try {
    return { ok: true, digest: `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}` }
  } catch {
    return refuse("SCHEMA_VIOLATION", "the direct binding context is not JSON", "Pass a plain JSON binding context.")
  }
}

function jsonText(value: unknown, what: string): { ok: true; text: string } | ExecutionRefusal {
  try {
    return { ok: true, text: canonicalJson(value ?? null) }
  } catch {
    return refuse("SCHEMA_VIOLATION", `${what} is not JSON`, "Use a plain JSON value for the execution record.")
  }
}

function parseJson(text: string | null): unknown {
  if (text === null) return undefined
  return JSON.parse(text) as unknown
}

/**
 * Strip the reserved top-level `usage` field from a JSON value after serialisation/parsing, never touching a nested
 * `output.usage` provider payload. Own keys, including `__proto__`, are copied with defineProperty so no prototype is
 * mutated, and a handler's `toJSON` cannot smuggle a top-level usage back into durable or public output.
 */
function stripTopLevelUsage(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value
  if (!Object.hasOwn(value, "usage")) return value
  const copy: Record<string, unknown> = {}
  for (const [key, held] of Object.entries(value as Record<string, unknown>)) {
    if (key === "usage") continue
    Object.defineProperty(copy, key, { value: held, enumerable: true, configurable: true, writable: true })
  }
  return copy
}

/** Validate the v2 effects list: non-empty, unique, known, and local exclusive. */
export function checkEffects(effects: unknown): { readonly ok: true; readonly value: readonly ExecutionEffect[] } | ExecutionRefusal {
  if (!Array.isArray(effects) || effects.length === 0) return refuse("OPTIONS_INVALID", "an execution needs a non-empty effects list", "Declare effects as local, notify, spend or irreversible.")
  const seen = new Set<string>()
  for (const effect of effects) {
    if (typeof effect !== "string" || !(EXECUTION_EFFECTS as readonly string[]).includes(effect)) {
      return refuse("OPTIONS_INVALID", `the execution effect ${JSON.stringify(effect)} is not one the contract defines`, "Use local, notify, spend or irreversible.")
    }
    if (seen.has(effect)) return refuse("OPTIONS_INVALID", `the execution effect ${effect} is repeated`, "List each effect once.")
    seen.add(effect)
  }
  if (seen.has("local") && seen.size > 1) return refuse("OPTIONS_INVALID", "local is exclusive and cannot accompany another effect", "Use local alone, or list the non-local effects.")
  return { ok: true, value: effects as readonly ExecutionEffect[] }
}

/** The confirmation rule for one method: whether a person's confirmation (`cfm: true`) is required. */
export type ExecutionConfirmationRule = "required" | "optional"

/** True when a method is denied outright and must be refused before any approval or dispatch. */
export function isDeniedMethod(manifest: Manifest, method: string): boolean {
  return manifest.methods[method]?.effect === "deny"
}

/**
 * Whether a method is confirmation-sensitive on every route: a non-read class, an action commit with a non-local
 * effect, a read-class commit, `effect: ask`, or a metered/billed source read. A preview (`plans: true`) stays a read.
 * A method not declared is refused as requiring confirmation, never treated as safe.
 */
export function confirmationRule(manifest: Manifest, method: string): ExecutionConfirmationRule {
  const item = manifest.methods[method]
  if (item === undefined) return "required"
  // A method's own ask or deny, and a metered or billed source read, apply independently of any action or preview
  // shortcut: neither local effects nor a preview's plans: true bypasses them.
  if (item.effect === "ask" || item.effect === "deny") return "required"
  if (manifest.sources.some((entry) => entry.method === method && (entry.cost.class === "metered" || entry.cost.class === "billed"))) return "required"
  // A local action never weakens its method's class or commit confirmation rule. Only a read that neither commits
  // nor carries an independent effect ask/metered source may be optional.
  if (item.class !== "read") return "required"
  if (item.commits !== undefined) return "required"
  if (manifest.actions.some((entry) => entry.commit === method)) return "required"
  if (item.plans === true) return "optional"
  return "optional"
}

/** The conservative effects list for a method when no action declares it. */
export function effectsForMethod(manifest: Manifest, method: string): readonly ExecutionEffect[] {
  const action = manifest.actions.find((entry) => entry.commit === method || entry.preview === method)
  if (action !== undefined) return [...action.effects]
  const item = manifest.methods[method]
  if (item === undefined) return ["irreversible"]
  if (item.class === "read" && item.commits === undefined) return ["local"]
  if (item.class === "send") return ["notify"]
  return ["irreversible"]
}

/** Whether a binding came from the host's execution authority or the plugin's own stock-OpenCode check. */
export const EXECUTION_AUTHORITY_SOURCES = ["host", "plugin-local"] as const
export type ExecutionAuthoritySource = (typeof EXECUTION_AUTHORITY_SOURCES)[number]

/** The logical authorisation binding of one plan or execution. No secret, token or credential is ever stored. */
export interface ExecutionBinding {
  /** Truthful authority marker: the host's grant (`host`) or the plugin's own stock-OpenCode check (`plugin-local`). */
  readonly authoritySource?: ExecutionAuthoritySource | undefined
  /** Host-authenticated stable operation id, distinct from any grant jti or session id. */
  readonly operationId?: string | undefined
  /** The plugin package name as the host uses it. */
  readonly package: string
  /** The plugin id (`manifest.plugin.name`), when distinct from the package string. */
  readonly plugin?: string | undefined
  /** The full canonical manifest hash. */
  readonly manifest: string
  /** The action id (`<name>.<action>`), when the operation is an action. */
  readonly action?: string | undefined
  /** The method id `<name>.<method>` a grant names, when distinct from the bare method names. */
  readonly capability?: string | undefined
  readonly previewMethod: string
  readonly commitMethod: string
  readonly consumer: string
  readonly account: string
  /** Canonical stable identity of the authenticated principal/asker; session/turn ids are not part of it. */
  readonly principal: unknown
  readonly tenant?: string | undefined
  readonly credential?: string | undefined
  readonly policyVersion?: string | undefined
  readonly authority?: Readonly<Record<string, unknown>> | undefined
  readonly targets?: Readonly<Record<string, unknown>> | undefined
  readonly effects: readonly string[]
  /** Absolute actor or principal expiry in milliseconds, when the host authority has one. */
  readonly actorExpiresAt?: number | undefined
  /** Absolute credential expiry in milliseconds, when the credential binding has one. */
  readonly credentialExpiresAt?: number | undefined
  /** Absolute authority expiry in milliseconds, when the host authority has one. */
  readonly authorityExpiresAt?: number | undefined
  /** True when the caller's fresh authority has been revoked. */
  readonly revoked?: boolean | undefined
  /** Exact host cost ceiling in whole USD micros, from authenticated execution context. */
  readonly maxCostUsdMicros?: UsdMicros | undefined
}

/** The fields a fresh authenticated caller must prove to reserve or inspect an execution. */
export type ExecutionClaimContext = Partial<Omit<ExecutionBinding, "effects" | "revoked">> & Pick<ExecutionBinding, "principal" | "consumer"> & {
  readonly effects?: readonly string[] | undefined
  readonly revoked?: boolean | undefined
}

/** Input to record a new plan. The plan id is minted unless supplied (tests and vectors). */
export interface NewExecutionPlan extends ExecutionBinding {
  readonly planId?: string | undefined
  readonly input: unknown
  /** Optional JSON Schema for `input`; if it marks any field `writeOnly: true`, the whole input enters `input_digest` only under the journal's key. */
  readonly inputSchema?: unknown
  readonly plan: unknown
  /** True when the register holds an in-process `secret` for this plan (the value itself is never stored). */
  readonly hasSecret?: boolean | undefined
  readonly ttlMs?: number | undefined
  readonly expiresAt?: number | undefined
}

/** One fresh reservation of a plan. */
export interface ExecutionReservation {
  readonly planId: string
  readonly claimant: string
  readonly epoch: number
  readonly account: string
  readonly plan: unknown
  readonly replay: boolean
  readonly replayedResult?: unknown
}

/** One claimed execution, after the atomic single-use grant consumption and intent record. */
export interface ExecutionClaim {
  readonly planId: string
  readonly claimant: string
  readonly epoch: number
  readonly account: string
  readonly plan?: unknown | undefined
  readonly effects: readonly string[]
  readonly action?: string | undefined
  readonly capability?: string | undefined
  readonly consumedGrantJti?: string | undefined
}

/** One stored failure. */
export interface ExecutionFailure {
  readonly code?: string | undefined
  readonly reason: string
  readonly next?: string | undefined
  readonly at: number
}

/** What a status lookup answers for the authorised caller. */
export interface ExecutionStatus {
  readonly planId: string
  readonly state: ExecutionState
  readonly account: string
  readonly action?: string | undefined
  readonly capability?: string | undefined
  readonly consumer: string
  readonly effects: readonly string[]
  readonly authoritySource?: ExecutionAuthoritySource | undefined
  readonly result?: unknown
  readonly failure?: ExecutionFailure | undefined
  /** True when authority was revoked or changed, so the stored result is withheld. */
  readonly restricted: boolean
  readonly expiresAt: number
  readonly actorExpiresAt?: number | undefined
  readonly credentialExpiresAt?: number | undefined
  readonly authorityExpiresAt?: number | undefined
  readonly createdAt: number
  readonly updatedAt: number
}

export type ExecutionStatusOutcome =
  | { readonly ok: true; readonly status: ExecutionStatus }
  | ExecutionRefusal

export type ExecutionRecordOutcome =
  | { readonly ok: true; readonly planId: string; readonly expiresAt: number }
  | ExecutionRefusal

export type ExecutionJoinOutcome =
  | { readonly ok: true; readonly planId: string; readonly owner: ExecutionOwner; readonly joined: boolean }
  | ExecutionRefusal

export type ExecutionReserveOutcome =
  | { readonly ok: true; readonly reservation: ExecutionReservation }
  | ExecutionRefusal

export type ExecutionClaimOutcome =
  | { readonly ok: true; readonly kind: "executing"; readonly claim: ExecutionClaim }
  | { readonly ok: true; readonly kind: "replayed"; readonly planId: string; readonly result: unknown }
  | ExecutionRefusal

export type ExecutionOk = { readonly ok: true } | ExecutionRefusal

/** Options for the durable journal. `path` is required and may not be an in-memory database. */
export interface ExecutionJournalOptions {
  readonly path: string
  /** Set the journal directory mode to 0700 even when the directory already exists (default paths and newly created directories). */
  readonly hardenDir?: boolean | undefined
  readonly now?: () => number
  readonly workerId?: string
  readonly planTtlMs?: number
  readonly resultMaxBytes?: number
  readonly tombstoneMs?: number
}

/**
 * Input to claim a direct execution, without a plan. A grant-backed execution needs a host-authenticated stable
 * operation id and a single-use grant; a grantless direct mutation on stock OpenCode or a host authority uses a fresh
 * durable record for that one confirmed call.
 */
export type NewDirectExecution = Omit<ExecutionBinding, "operationId"> & {
  readonly operationId?: string | undefined
  readonly input: unknown
  /** Optional JSON Schema for `input`; if it marks any field `writeOnly: true`, the whole input enters `input_digest` only under the journal's key. */
  readonly inputSchema?: unknown
  /** Optional canonical JSON binding context for a direct write; only its digest is stored, never the raw value. */
  readonly bindingContext?: unknown
  readonly grant?: GrantClaims | undefined
}

/** The durable execution journal. All methods are synchronous transactions over SQLite. */
export interface ExecutionJournal {
  readonly path: string
  readonly workerId: string
  /** The journal's clock in epoch milliseconds, when provided. */
  readonly now?: (() => number) | undefined
  /** The durable single-use grant ledger, as the `grant` module's `GrantStore`. */
  readonly grantStore: GrantStore
  recordPlan(record: NewExecutionPlan): ExecutionRecordOutcome
  /** Join an existing matching plan idempotently, or create it for the given owner when absent. */
  joinPlan(record: NewExecutionPlan, options?: { readonly owner?: ExecutionOwner | undefined }): ExecutionJoinOutcome
  /** The authoritative durable owner of a plan, or undefined when the plan is unknown. */
  planOwner(planId: string): ExecutionOwner | undefined
  reserve(planId: string, context: ExecutionClaimContext): ExecutionReserveOutcome
  /** The stored account alias for a plan, or undefined when the plan is unknown. */
  accountOf(planId: string): string | undefined
  /** True when the plan was recorded with an in-process `secret` (which is never persisted). */
  planHasSecret(planId: string): boolean
  /** Recheck the full fresh binding against a stored plan without changing its state. */
  check(planId: string, context: ExecutionClaimContext): ExecutionOk
  release(reservation: ExecutionReservation): void
  /** Permanently close an exact pending reservation without claiming, consuming a grant or dispatching. */
  refuse(reservation: ExecutionReservation): ExecutionOk
  claim(reservation: ExecutionReservation, options?: { readonly grant?: GrantClaims | undefined }): ExecutionClaimOutcome
  /** Build the exact host measurement request bound to this claim, plan, binding, approved bound and ceiling. */
  measurementRequest(claim: ExecutionClaim, phase?: "preflight" | "result"): { readonly ok: true; readonly request: HostMeasurementRequest } | ExecutionRefusal
  beginDispatch(claim: ExecutionClaim, options?: { readonly measurementAvailable?: boolean | undefined }): ExecutionOk
  complete(claim: ExecutionClaim, result: unknown, options?: { readonly measurement?: unknown }): ExecutionOk
  fail(claim: ExecutionClaim, error: { readonly code?: string | undefined; readonly what?: string | undefined; readonly next?: string | undefined }, options: { readonly dispatched: boolean; readonly nothingWritten?: boolean | undefined }): ExecutionOk
  beginDirect(record: NewDirectExecution): ExecutionClaimOutcome
  /** Consume one grant jti without a plan record; for `verifyGrant`'s `GrantStore` contract. */
  consumeGrant(claims: GrantClaims): boolean
  /** Fence prior claimants on startup: stale reservations fail, started dispatches become uncertain. */
  recover(options?: { readonly now?: number | undefined; readonly planId?: string | undefined }): {
    readonly expired: number
    readonly reservationsFenced: number
    readonly nonDispatchFailed: number
    readonly uncertain: number
  }
  status(planId: string, context: ExecutionClaimContext): ExecutionStatusOutcome
  /** Delete terminal tombstones past the retention window and expired grant receipts. */
  prune(options?: { readonly now?: number | undefined }): { readonly records: number; readonly grants: number }
  close(): void
}

interface Row {
  readonly plan_id: string
  readonly owner: ExecutionOwner
  readonly owner_pid: number | null
  readonly owner_start: string | null
  readonly owner_instance: string | null
  readonly authority_source: string | null
  readonly operation_id: string | null
  readonly package: string
  readonly plugin: string | null
  readonly manifest: string
  readonly action: string | null
  readonly capability: string | null
  readonly preview_method: string
  readonly commit_method: string
  readonly consumer: string
  readonly account: string
  readonly principal_json: string
  readonly tenant: string | null
  readonly credential: string | null
  readonly policy_version: string | null
  readonly authority_json: string
  readonly targets_json: string
  readonly effects_json: string
  readonly max_cost_usd_micros: number | null
  readonly cost_bound_micros: number | null
  readonly input_digest: string
  readonly preview_digest: string
  readonly context_digest: string | null
  readonly plan_json: string | null
  readonly has_secret: number
  readonly state: ExecutionState
  readonly claimant: string | null
  readonly claim_epoch: number
  readonly dispatched: number
  readonly intent_json: string | null
  readonly result_json: string | null
  readonly failure_json: string | null
  readonly grant_jti: string | null
  readonly actor_expires_at: number | null
  readonly credential_expires_at: number | null
  readonly authority_expires_at: number | null
  readonly created_at: number
  readonly updated_at: number
  readonly expires_at: number
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.length > 0
}

function sameJson(left: unknown, right: unknown): boolean {
  try {
    return canonicalJson(left ?? null) === canonicalJson(right ?? null)
  } catch {
    return false
  }
}

/** Whether `context` proves the logical identity bound to `row` (not its authorities or targets). */
function sameIdentity(row: Row, context: ExecutionClaimContext): boolean {
  if (context.package !== row.package) return false
  if ((context.plugin ?? undefined) !== (row.plugin ?? undefined)) return false
  if (context.manifest !== row.manifest) return false
  if ((context.action ?? undefined) !== (row.action ?? undefined)) return false
  if ((context.capability ?? undefined) !== (row.capability ?? undefined)) return false
  if (context.previewMethod !== row.preview_method) return false
  if (context.commitMethod !== row.commit_method) return false
  if (context.consumer !== row.consumer) return false
  if (context.account !== row.account) return false
  if (!sameJson(context.principal, parseJson(row.principal_json))) return false
  if ((context.tenant ?? undefined) !== (row.tenant ?? undefined)) return false
  if ((context.credential ?? undefined) !== (row.credential ?? undefined)) return false
  return true
}

/** Whether the caller's current authority, policy, expiry bindings and targets still match the record. */
function sameAuthority(row: Row, context: ExecutionClaimContext): boolean {
  if (context.revoked === true) return false
  if ((context.actorExpiresAt ?? undefined) !== (row.actor_expires_at ?? undefined)) return false
  if ((context.credentialExpiresAt ?? undefined) !== (row.credential_expires_at ?? undefined)) return false
  if ((context.authorityExpiresAt ?? undefined) !== (row.authority_expires_at ?? undefined)) return false
  if ((context.policyVersion ?? undefined) !== (row.policy_version ?? undefined)) return false
  if (!sameJson(context.authority ?? {}, parseJson(row.authority_json))) return false
  if (!sameJson(context.targets ?? {}, parseJson(row.targets_json))) return false
  if ((context.maxCostUsdMicros ?? undefined) !== (row.max_cost_usd_micros ?? undefined)) return false
  if (context.effects !== undefined && !sameJson([...context.effects], JSON.parse(row.effects_json))) return false
  return true
}

/** True when a bound actor, credential or authority expiry is at or before `at`. */
function bindingExpired(row: Row, at: number): boolean {
  for (const value of [row.actor_expires_at, row.credential_expires_at, row.authority_expires_at]) {
    if (value !== null && value <= at) return true
  }
  return false
}

/** The earliest bound actor, credential or authority expiry, or undefined when none is bound. */
function earliestBindingExpiry(binding: { readonly actorExpiresAt?: number | null | undefined; readonly credentialExpiresAt?: number | null | undefined; readonly authorityExpiresAt?: number | null | undefined }): number | undefined {
  const values = [binding.actorExpiresAt, binding.credentialExpiresAt, binding.authorityExpiresAt].filter((value): value is number => value !== undefined && value !== null)
  return values.length === 0 ? undefined : Math.min(...values)
}

function failureOfRow(row: Row): ExecutionFailure | undefined {
  const raw = parseJson(row.failure_json)
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  const bounded = (value: unknown, max: number): string | undefined => {
    if (typeof value !== "string") return undefined
    const clean = value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max)
    return clean === "" ? undefined : clean
  }
  const code = bounded(record["code"], 64)
  const reason = bounded(record["reason"], 160)
  const next = bounded(record["next"], 160)
  return {
    ...(code === undefined ? {} : { code }),
    reason: reason ?? "the execution did not complete",
    ...(next === undefined ? {} : { next }),
    at: typeof record["at"] === "number" && Number.isFinite(record["at"]) ? record["at"] : row.updated_at,
  }
}

function failureJson(error: { readonly code?: string | undefined; readonly what?: string | undefined; readonly next?: string | undefined }, at: number): string {
  const clean = (value: string, max: number): string => value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max)
  const reason = clean(error.what ?? "the execution failed", 160) || "the execution failed"
  const code = typeof error.code === "string" && error.code !== "" ? clean(error.code, 64) : undefined
  const next = typeof error.next === "string" && error.next !== "" ? clean(error.next, 160) : undefined
  return canonicalJson({
    ...(code === undefined ? {} : { code }),
    reason,
    ...(next === undefined ? {} : { next }),
    at,
  })
}

function rowToBinding(row: Row, context: ExecutionClaimContext): boolean {
  return sameIdentity(row, context) && sameAuthority(row, context)
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS executions (
  plan_id TEXT PRIMARY KEY,
  owner TEXT NOT NULL DEFAULT 'door',
  owner_pid INTEGER,
  owner_start TEXT,
  owner_instance TEXT,
  authority_source TEXT,
  operation_id TEXT,
  package TEXT NOT NULL,
  plugin TEXT,
  manifest TEXT NOT NULL,
  action TEXT,
  capability TEXT,
  preview_method TEXT NOT NULL,
  commit_method TEXT NOT NULL,
  consumer TEXT NOT NULL,
  account TEXT NOT NULL,
  principal_json TEXT NOT NULL,
  tenant TEXT,
  credential TEXT,
  policy_version TEXT,
  authority_json TEXT NOT NULL,
  targets_json TEXT NOT NULL,
  effects_json TEXT NOT NULL,
  max_cost_usd_micros INTEGER,
  cost_bound_micros INTEGER,
  input_digest TEXT NOT NULL,
  preview_digest TEXT NOT NULL,
  context_digest TEXT,
  plan_json TEXT,
  plan_bytes INTEGER NOT NULL DEFAULT 0,
  has_secret INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK (state IN ('planned','reserved','executing','succeeded','failed','uncertain')),
  claimant TEXT,
  claim_epoch INTEGER NOT NULL DEFAULT 0,
  dispatched INTEGER NOT NULL DEFAULT 0,
  intent_json TEXT,
  result_json TEXT,
  result_bytes INTEGER,
  failure_json TEXT,
  grant_jti TEXT,
  actor_expires_at INTEGER,
  credential_expires_at INTEGER,
  authority_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS executions_state ON executions(state);
CREATE TABLE IF NOT EXISTS grant_uses (
  jti TEXT PRIMARY KEY,
  plan_id TEXT,
  kind TEXT NOT NULL,
  claims_json TEXT NOT NULL,
  first_used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
`

interface NormalizedRecord {
  readonly planId: string
  readonly authoritySource: ExecutionAuthoritySource | null
  readonly operationId: string | null
  readonly revoked: boolean
  readonly package: string
  readonly plugin: string | null
  readonly manifest: string
  readonly action: string | null
  readonly capability: string | null
  readonly previewMethod: string
  readonly commitMethod: string
  readonly consumer: string
  readonly account: string
  readonly principalText: string
  readonly tenant: string | null
  readonly credential: string | null
  readonly policyVersion: string | null
  readonly authorityText: string
  readonly targetsText: string
  readonly effects: readonly ExecutionEffect[]
  readonly maxCostUsdMicros: number | null
  readonly costBoundMicros: number | null
  readonly inputDigest: string
  readonly previewDigest: string
  readonly planText: string | null
  readonly planBytes: number
  readonly expiresAt: number
  readonly actorExpiresAt: number | null
  readonly credentialExpiresAt: number | null
  readonly authorityExpiresAt: number | null
}

function normalizeBinding(binding: ExecutionBinding): { ok: true; value: NormalizedBinding } | ExecutionRefusal {
  if (binding.authoritySource !== undefined && !(EXECUTION_AUTHORITY_SOURCES as readonly string[]).includes(binding.authoritySource)) {
    return refuse("OPTIONS_INVALID", "the execution authority source is not host or plugin-local", "Mark a host grant as host and a stock-OpenCode check as plugin-local.")
  }
  const authoritySource = binding.authoritySource ?? null
  if (binding.operationId !== undefined && !nonEmptyText(binding.operationId)) {
    return refuse("OPTIONS_INVALID", "the operation id is not a usable stable identifier", "Use the host-authenticated stable operation id, distinct from the grant and session.")
  }
  if (!nonEmpty(binding.package)) return refuse("OPTIONS_INVALID", "an execution needs its package name", "Bind the installed package in the execution record.")
  if (!nonEmpty(binding.manifest)) return refuse("OPTIONS_INVALID", "an execution needs its manifest hash", "Bind the full manifest hash in the execution record.")
  if (!nonEmpty(binding.previewMethod) || !nonEmpty(binding.commitMethod)) return refuse("OPTIONS_INVALID", "an execution needs its preview and commit methods", "Bind both methods in the execution record.")
  if (!nonEmpty(binding.consumer)) return refuse("OPTIONS_INVALID", "an execution needs its consumer", "Bind the authenticated consumer in the execution record.")
  if (!nonEmpty(binding.account)) return refuse("PERMISSION_DENIED", "an execution needs its account", "Bind the account the person confirmed.")
  const effects = checkEffects(binding.effects)
  if (!effects.ok) return effects
  const spend = effects.value.includes("spend")
  let maxCostUsdMicros: number | null = null
  if (spend || binding.maxCostUsdMicros !== undefined) {
    if (authoritySource === "plugin-local" && binding.maxCostUsdMicros === undefined) {
      maxCostUsdMicros = null
    } else {
      const ceiling = parseHostCostCeiling(binding.maxCostUsdMicros)
      if (!ceiling.ok) return refuse(ceiling.code, ceiling.what, ceiling.next)
      maxCostUsdMicros = ceiling.micros
    }
  }
  const principal = jsonText(binding.principal, "the principal binding")
  if (!principal.ok) return principal
  const authority = jsonText(binding.authority ?? {}, "the authority binding")
  if (!authority.ok) return authority
  const targets = jsonText(binding.targets ?? {}, "the target binding")
  if (!targets.ok) return targets
  for (const [field, value] of [
    ["actor expiry", binding.actorExpiresAt],
    ["credential expiry", binding.credentialExpiresAt],
    ["authority expiry", binding.authorityExpiresAt],
  ] as const) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      return refuse("OPTIONS_INVALID", `the ${field} is not a time in milliseconds`, "Pass each expiry in epoch milliseconds.")
    }
  }
  return {
    ok: true,
    value: {
      authoritySource,
      operationId: textOrNull(binding.operationId),
      revoked: binding.revoked === true,
      package: binding.package,
      plugin: textOrNull(binding.plugin),
      manifest: binding.manifest,
      action: textOrNull(binding.action),
      capability: textOrNull(binding.capability),
      previewMethod: binding.previewMethod,
      commitMethod: binding.commitMethod,
      consumer: binding.consumer,
      account: binding.account,
      principalText: principal.text,
      tenant: textOrNull(binding.tenant),
      credential: textOrNull(binding.credential),
      policyVersion: textOrNull(binding.policyVersion),
      authorityText: authority.text,
      targetsText: targets.text,
      effects: effects.value,
      maxCostUsdMicros,
      actorExpiresAt: binding.actorExpiresAt ?? null,
      credentialExpiresAt: binding.credentialExpiresAt ?? null,
      authorityExpiresAt: binding.authorityExpiresAt ?? null,
    },
  }
}

type NormalizedBinding = Omit<NormalizedRecord, "planId" | "costBoundMicros" | "inputDigest" | "previewDigest" | "planText" | "planBytes" | "expiresAt">

/** The preview's exact USD micros upper bound, or a plugin-local unknown price in vendor units, checked against a host ceiling. */
function planCostBoundMicros(binding: NormalizedBinding, plan: Record<string, unknown>): { readonly ok: true; readonly costBoundMicros: number | null } | ExecutionRefusal {
  if (!binding.effects.includes("spend")) return { ok: true, costBoundMicros: null }
  const parsed = parseSpendCostBound(plan["cost"], { allowUnknown: binding.authoritySource === "plugin-local" })
  if (!parsed.ok) return refuse(parsed.code, parsed.what, parsed.next)
  if (parsed.kind === "unknown") {
    if (binding.authoritySource !== "plugin-local") {
      return refuse("UNAVAILABLE", "an unknown-price cost is not accepted with a host execution authority", "Supply an explicit USD micros upper bound before retrying.")
    }
    return { ok: true, costBoundMicros: null }
  }
  if (binding.maxCostUsdMicros === null) {
    if (binding.authoritySource === "plugin-local") return { ok: true, costBoundMicros: parsed.micros }
    return refuse("UNAVAILABLE", "the host cost ceiling is unknown; refusing a spending action", "Authenticate an exact USD micros cost ceiling before previewing this action.")
  }
  if (parsed.micros > binding.maxCostUsdMicros) {
    return refuse("BUDGET_EXCEEDED", "the preview cost bound exceeds the host cost ceiling", "Choose a cheaper action or ask the host for a new ceiling; do not retry the same bound.")
  }
  return { ok: true, costBoundMicros: parsed.micros }
}

/** The stored bound and ceiling of an execution, or a refusal before dispatch or completion. */
function bindingOfRow(row: Row): ExecutionBinding {
  return {
    ...(row.authority_source === null ? {} : { authoritySource: row.authority_source as ExecutionAuthoritySource }),
    ...(row.operation_id === null ? {} : { operationId: row.operation_id }),
    package: row.package,
    ...(row.plugin === null ? {} : { plugin: row.plugin }),
    manifest: row.manifest,
    ...(row.action === null ? {} : { action: row.action }),
    ...(row.capability === null ? {} : { capability: row.capability }),
    previewMethod: row.preview_method,
    commitMethod: row.commit_method,
    consumer: row.consumer,
    account: row.account,
    principal: parseJson(row.principal_json),
    ...(row.tenant === null ? {} : { tenant: row.tenant }),
    ...(row.credential === null ? {} : { credential: row.credential }),
    ...(row.policy_version === null ? {} : { policyVersion: row.policy_version }),
    authority: parseJson(row.authority_json) as Readonly<Record<string, unknown>>,
    targets: parseJson(row.targets_json) as Readonly<Record<string, unknown>>,
    effects: JSON.parse(row.effects_json) as ExecutionEffect[],
    ...(row.max_cost_usd_micros === null ? {} : { maxCostUsdMicros: row.max_cost_usd_micros }),
    ...(row.actor_expires_at === null ? {} : { actorExpiresAt: row.actor_expires_at }),
    ...(row.credential_expires_at === null ? {} : { credentialExpiresAt: row.credential_expires_at }),
    ...(row.authority_expires_at === null ? {} : { authorityExpiresAt: row.authority_expires_at }),
  }
}

function measurementRequestOfRow(row: Row, claim: ExecutionClaim, phase: "preflight" | "result"): { readonly ok: true; readonly request: HostMeasurementRequest } | ExecutionRefusal {
  if (row.state !== "executing" || row.claimant !== claim.claimant || row.claim_epoch !== claim.epoch) {
    return refuse("PLAN_USED", `the claim for '${claim.planId}' is stale or fenced`, "Do not measure or dispatch; use an authorised status lookup.")
  }
  const bounds = spendBoundsOfRow(row)
  if (!bounds.ok) return bounds
  if (!bounds.spend) return refuse("UNAVAILABLE", "only spending actions have trusted host measurements", "Measure trusted costs only for a spending execution.")
  if (!bounds.known) {
    return refuse("UNAVAILABLE", "the plan has no exact USD cost bound for trusted host measurement", "Preview the spending action again with an exact USD micros bound before host measurement.")
  }
  if (row.plan_json === null) return refuse("UNAVAILABLE", "the plan is missing for trusted host measurement", "Preview the spending action again and commit its plan.")
  let plan: unknown
  try {
    plan = parseJson(row.plan_json)
  } catch {
    return refuse("UNAVAILABLE", "the stored plan is malformed for trusted host measurement", "Reconcile the journal and preview the action again.")
  }
  const capability = row.capability ?? `${row.plugin ?? ""}.${row.commit_method}`
  return {
    ok: true,
    request: {
      phase,
      executionId: row.plan_id,
      planId: row.plan_id,
      bindingDigest: digestValue(bindingOfRow(row)),
      planDigest: digestValue(plan),
      previewDigest: row.preview_digest,
      approvedCostMicros: bounds.bound,
      maxCostUsdMicros: bounds.ceiling,
      attempt: claim.claimant,
      epoch: claim.epoch,
      package: row.package,
      manifest: row.manifest,
      ...(row.action === null ? {} : { action: row.action }),
      capability,
      consumer: row.consumer,
      account: row.account,
    },
  }
}

type SpendBounds =
  | { readonly ok: true; readonly spend: false }
  | { readonly ok: true; readonly spend: true; readonly known: true; readonly bound: number; readonly ceiling: number }
  | { readonly ok: true; readonly spend: true; readonly known: false; readonly cost: UnknownCost }

function spendBoundsOfRow(row: Row, options: { readonly signedGrant?: boolean } = {}): SpendBounds | ExecutionRefusal {
  let effects: unknown
  try {
    effects = JSON.parse(row.effects_json)
  } catch {
    return refuse("UNAVAILABLE", "the execution effects are malformed; refusing dispatch", "Reconcile the journal and preview a new plan.")
  }
  if (!Array.isArray(effects) || !effects.includes("spend")) {
    return { ok: true, spend: false }
  }
  const unknownAllowed = row.authority_source === "plugin-local" && row.grant_jti === null && options.signedGrant !== true
  if (row.cost_bound_micros === null) {
    if (unknownAllowed) {
      let plan: unknown
      try {
        plan = parseJson(row.plan_json)
      } catch {
        return refuse("UNAVAILABLE", "the stored plan is malformed; refusing to continue", "Preview the action again with an exact USD micros bound.")
      }
      if (plan !== null && typeof plan === "object" && !Array.isArray(plan)) {
        const parsed = parseSpendCostBound((plan as Record<string, unknown>)["cost"], { allowUnknown: true })
        if (parsed.ok && parsed.kind === "unknown") return { ok: true, spend: true, known: false, cost: parsed.cost }
        if (!parsed.ok) return refuse(parsed.code, parsed.what, parsed.next)
      }
    }
    return refuse("UNAVAILABLE", "the plan cost bound is unknown; refusing to continue", "Preview the action again with an exact USD micros bound.")
  }
  if (row.authority_source === "plugin-local") {
    return { ok: true, spend: true, known: true, bound: row.cost_bound_micros, ceiling: row.cost_bound_micros }
  }
  if (row.max_cost_usd_micros === null) {
    return refuse("UNAVAILABLE", "the plan cost bound or host ceiling is unknown; refusing to continue", "Preview the action again with an exact USD micros bound and authenticated host ceiling.")
  }
  if (row.cost_bound_micros > row.max_cost_usd_micros) {
    return refuse("BUDGET_EXCEEDED", "the plan cost bound exceeds the host cost ceiling", "Preview the action again with a bound within the current host ceiling.")
  }
  return { ok: true, spend: true, known: true, bound: row.cost_bound_micros, ceiling: row.max_cost_usd_micros }
}

function contextOfNormalized(binding: NormalizedBinding): ExecutionClaimContext {
  return {
    ...(binding.authoritySource === null ? {} : { authoritySource: binding.authoritySource }),
    ...(binding.operationId === null ? {} : { operationId: binding.operationId }),
    ...(binding.revoked ? { revoked: true } : {}),
    package: binding.package,
    ...(binding.plugin === null ? {} : { plugin: binding.plugin }),
    manifest: binding.manifest,
    ...(binding.action === null ? {} : { action: binding.action }),
    ...(binding.capability === null ? {} : { capability: binding.capability }),
    previewMethod: binding.previewMethod,
    commitMethod: binding.commitMethod,
    consumer: binding.consumer,
    account: binding.account,
    principal: parseJson(binding.principalText),
    ...(binding.tenant === null ? {} : { tenant: binding.tenant }),
    ...(binding.credential === null ? {} : { credential: binding.credential }),
    ...(binding.policyVersion === null ? {} : { policyVersion: binding.policyVersion }),
    authority: parseJson(binding.authorityText) as Readonly<Record<string, unknown>>,
    targets: parseJson(binding.targetsText) as Readonly<Record<string, unknown>>,
    effects: binding.effects,
    ...(binding.maxCostUsdMicros === null ? {} : { maxCostUsdMicros: binding.maxCostUsdMicros }),
    ...(binding.actorExpiresAt === null ? {} : { actorExpiresAt: binding.actorExpiresAt }),
    ...(binding.credentialExpiresAt === null ? {} : { credentialExpiresAt: binding.credentialExpiresAt }),
    ...(binding.authorityExpiresAt === null ? {} : { authorityExpiresAt: binding.authorityExpiresAt }),
  }
}

function directPlanIdOf(binding: NormalizedBinding): string {
  const key = canonicalJson({
    operation_id: binding.operationId,
    package: binding.package,
    plugin: binding.plugin,
    manifest: binding.manifest,
    action: binding.action,
    capability: binding.capability,
    previewMethod: binding.previewMethod,
    commitMethod: binding.commitMethod,
    consumer: binding.consumer,
    account: binding.account,
    principal: binding.principalText,
    tenant: binding.tenant,
  })
  return `direct:${createHash("sha256").update(key).digest("base64url")}`
}

function nonEmptyText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= 320 && ![...value].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f)
}

function renewalCompatible(old: number | null, current: number | null): boolean {
  if (old === null) return true
  return current !== null && current >= old
}

function revokedRefusal(): ExecutionRefusal {
  return refuse("PERMISSION_DENIED", "the authority for this execution has been revoked", "Ask the host for fresh authority and a new review.")
}

/**
 * A direct record written before stable operation ids existed has `operation_id = NULL`. It cannot be matched by the
 * authenticated operation-id lookup, so a matching unresolved or completed legacy attempt must refuse a new dispatch
 * rather than silently execute the same caller/request again. Expiries are ignored here so a renewal cannot bypass it.
 */
function matchesLegacyDirectRequest(row: Row, binding: NormalizedBinding, inputDigest: string): boolean {
  if (row.input_digest !== inputDigest) return false
  const context = contextOfNormalized(binding)
  if (!sameIdentity(row, context)) return false
  if ((context.policyVersion ?? undefined) !== (row.policy_version ?? undefined)) return false
  if (!sameJson(context.authority ?? {}, parseJson(row.authority_json))) return false
  if (!sameJson(context.targets ?? {}, parseJson(row.targets_json))) return false
  if ((context.maxCostUsdMicros ?? undefined) !== (row.max_cost_usd_micros ?? undefined)) return false
  return sameJson([...(context.effects ?? [])], JSON.parse(row.effects_json))
}

interface ParsedIntentJson {
  readonly ok: true
  readonly value: unknown
  readonly duplicate: boolean
  readonly rootOperationIds: readonly string[]
}

/** Strict JSON tokenizer/parser for durable intent evidence, noting duplicate decoded keys and root operation ids. */
function parseIntentJsonText(text: string): ParsedIntentJson | { readonly ok: false } {
  let index = 0
  let duplicate = false
  const rootOperationIds: string[] = []
  const fail = (): never => {
    throw new Error("invalid JSON")
  }
  const skip = (): void => {
    while (index < text.length && /\s/.test(text[index]!)) index += 1
  }
  const parseString = (): string => {
    if (text[index] !== '"') fail()
    const start = index
    index += 1
    while (index < text.length) {
      const char = text[index]!
      if (char === '"') {
        index += 1
        try {
          return JSON.parse(text.slice(start, index)) as string
        } catch {
          return fail()
        }
      }
      if (char === "\\") {
        index += 1
        if (index >= text.length) fail()
        const escape = text[index]!
        if (escape === "u") {
          index += 1
          for (let step = 0; step < 4; step += 1) {
            if (!/[0-9a-fA-F]/.test(text[index] ?? "")) fail()
            index += 1
          }
        } else if ('"\\/bfnrt'.includes(escape)) {
          index += 1
        } else {
          fail()
        }
        continue
      }
      if (char.charCodeAt(0) < 0x20) fail()
      index += 1
    }
    return fail()
  }
  const parseNumber = (): number => {
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(index))
    if (match === null) return fail()
    index += match[0].length
    const held = Number(match[0])
    if (!Number.isFinite(held)) return fail()
    return held
  }
  const parseValue = (root: boolean): unknown => {
    skip()
    const char = text[index]
    if (char === '"') return parseString()
    if (char === "{") {
      index += 1
      skip()
      const value: Record<string, unknown> = {}
      const seen = new Set<string>()
      if (text[index] === "}") {
        index += 1
        return value
      }
      for (;;) {
        skip()
        if (text[index] !== '"') fail()
        const key = parseString()
        if (seen.has(key)) duplicate = true
        seen.add(key)
        skip()
        if (text[index] !== ":") fail()
        index += 1
        const held = parseValue(false)
        if (root && key === "operation_id" && typeof held === "string") rootOperationIds.push(held)
        Object.defineProperty(value, key, { value: held, enumerable: true, configurable: true, writable: true })
        skip()
        if (text[index] === ",") {
          index += 1
          continue
        }
        if (text[index] === "}") {
          index += 1
          break
        }
        fail()
      }
      return value
    }
    if (char === "[") {
      index += 1
      skip()
      const value: unknown[] = []
      if (text[index] === "]") {
        index += 1
        return value
      }
      for (;;) {
        value.push(parseValue(false))
        skip()
        if (text[index] === ",") {
          index += 1
          continue
        }
        if (text[index] === "]") {
          index += 1
          break
        }
        fail()
      }
      return value
    }
    for (const [token, held] of [["true", true], ["false", false], ["null", null]] as const) {
      if (text.startsWith(token, index)) {
        index += token.length
        return held
      }
    }
    if (char === "-" || (char !== undefined && char >= "0" && char <= "9")) return parseNumber()
    return fail()
  }
  try {
    const value = parseValue(true)
    skip()
    if (index !== text.length) return { ok: false }
    return { ok: true, value, duplicate, rootOperationIds }
  } catch {
    return { ok: false }
  }
}

const FALLBACK_KEY_SCAN_LIMIT = 512
const FALLBACK_VALUE_SCAN_LIMIT = 4096

/**
 * Conservative bounded fallback for corrupt intent text whose root structure cannot be traversed: find an intact
 * decoded `operation_id` key followed by a colon and a valid JSON string value anywhere in the text. It only checks
 * quote tokens starting like the key and caps token scanning, so it remains linear and never guesses a value.
 */
function fallbackOperationIds(text: string): string[] {
  const ids: string[] = []
  let quote = text.indexOf('"')
  while (quote !== -1) {
    const next = text[quote + 1]
    if (next === "o" || next === "\\") {
      const keyEnd = scanIntentStringEnd(text, quote, quote + FALLBACK_KEY_SCAN_LIMIT)
      if (keyEnd !== undefined) {
        let key: unknown
        try {
          key = JSON.parse(text.slice(quote, keyEnd))
        } catch {
          key = undefined
        }
        if (key === "operation_id") {
          let index = skipIntentWhitespace(text, keyEnd)
          if (text[index] === ":") {
            index = skipIntentWhitespace(text, index + 1)
            if (text[index] === '"') {
              const valueEnd = scanIntentStringEnd(text, index, index + FALLBACK_VALUE_SCAN_LIMIT)
              if (valueEnd !== undefined) {
                try {
                  const held = JSON.parse(text.slice(index, valueEnd)) as unknown
                  if (typeof held === "string") ids.push(held)
                } catch {
                  // An unreadable string value cannot identify the operation safely.
                }
              }
            }
          }
        }
      }
    }
    quote = text.indexOf('"', quote + 1)
  }
  return ids
}

const DIRECT_INTENT_KEYS = ["at", "operation_id", "method", "capability", "action", "input_digest", "context_digest", "grant_jti", "authority_source", "effects"] as const

function skipIntentWhitespace(text: string, index: number): number {
  let held = index
  while (held < text.length && /\s/.test(text[held]!)) held += 1
  return held
}

function parseIntentStringAt(text: string, start: number): { readonly ok: true; readonly value: string; readonly end: number } | { readonly ok: false } {
  if (text[start] !== '"') return { ok: false }
  let index = start + 1
  while (index < text.length) {
    const char = text[index]!
    if (char === '"') {
      index += 1
      try {
        return { ok: true, value: JSON.parse(text.slice(start, index)) as string, end: index }
      } catch {
        return { ok: false }
      }
    }
    if (char === "\\") {
      index += 1
      if (index >= text.length) return { ok: false }
      const escape = text[index]!
      if (escape === "u") {
        index += 1
        for (let step = 0; step < 4; step += 1) {
          if (!/[0-9a-fA-F]/.test(text[index] ?? "")) return { ok: false }
          index += 1
        }
      } else if ('"\\/bfnrt'.includes(escape)) {
        index += 1
      } else {
        return { ok: false }
      }
      continue
    }
    if (char.charCodeAt(0) < 0x20) return { ok: false }
    index += 1
  }
  return { ok: false }
}

/** Find a quote-delimited token end leniently, allowing raw controls and unknown escapes; undefined when unclosed or past `limit`. */
function scanIntentStringEnd(text: string, start: number, limit = text.length): number | undefined {
  if (text[start] !== '"') return undefined
  let index = start + 1
  const cap = Math.min(text.length, limit)
  while (index < cap) {
    const char = text[index]!
    if (char === '"') return index + 1
    if (char === "\\") {
      index += 2
      continue
    }
    index += 1
  }
  return undefined
}

interface SkippedIntentValue {
  readonly end: number
  readonly complete: boolean
}

/** Scan one JSON scalar token with strict JSON grammar and boundary; undefined if malformed or adjacent to another token. */
function scanIntentScalar(text: string, start: number): number | undefined {
  let end: number | undefined
  for (const literal of ["true", "false", "null"] as const) {
    if (text.startsWith(literal, start)) {
      end = start + literal.length
      break
    }
  }
  if (end === undefined) {
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(start))
    if (match !== null) end = start + match[0].length
  }
  if (end === undefined) return undefined
  const next = text[end]
  if (next !== undefined && !/[\s,}\]]/.test(next)) return undefined
  return end
}

/** Skip one JSON value tolerantly, without recursion, finite-number limits or valid-string requirements; used only to find surviving identities. */
function skipIntentValue(text: string, start: number): SkippedIntentValue {
  let index = skipIntentWhitespace(text, start)
  if (index >= text.length) return { end: index, complete: false }
  const first = text[index]!
  if (first === '"') {
    const stringEnd = scanIntentStringEnd(text, index)
    return stringEnd === undefined ? { end: text.length, complete: false } : { end: stringEnd, complete: true }
  }
  if (first === "{" || first === "[") {
    const stack: string[] = []
    while (index < text.length) {
      const char = text[index]!
      if (char === '"') {
        const stringEnd = scanIntentStringEnd(text, index)
        if (stringEnd === undefined) return { end: text.length, complete: false }
        index = stringEnd
        continue
      }
      if (char === "{" || char === "[") {
        stack.push(char === "{" ? "}" : "]")
      } else if (char === "}" || char === "]") {
        if (stack.pop() !== char) return { end: text.length, complete: false }
        if (stack.length === 0) return { end: index + 1, complete: true }
      }
      index += 1
    }
    return { end: text.length, complete: false }
  }
  const scalarEnd = scanIntentScalar(text, index)
  return scalarEnd === undefined ? { end: index, complete: false } : { end: scalarEnd, complete: true }
}

interface RootIntentScan {
  readonly ids: readonly string[]
  readonly traversable: boolean
}

/**
 * Extract decoded root-level `operation_id` string values from durable intent text without requiring any other field,
 * number, tail byte or nesting depth to be valid JSON. It follows root member syntax iteratively with matching
 * delimiters and skips nested non-identity values without scanning their keys. `traversable` is true only when the
 * complete root object (through its matching brace and any trailing whitespace) was consumed and no member was
 * skipped incompletely; otherwise the caller may try the bounded raw fallback.
 */
function rootOperationIdsTolerant(text: string): RootIntentScan {
  const ids: string[] = []
  let index = skipIntentWhitespace(text, 0)
  if (text[index] !== "{") return { ids, traversable: false }
  index += 1
  let traversable = false
  while (index <= text.length) {
    index = skipIntentWhitespace(text, index)
    if (index >= text.length) break
    if (text[index] === "}") {
      index += 1
      traversable = skipIntentWhitespace(text, index) === text.length
      break
    }
    if (text[index] !== '"') break
    const key = parseIntentStringAt(text, index)
    if (!key.ok) break
    index = skipIntentWhitespace(text, key.end)
    if (text[index] !== ":") break
    index = skipIntentWhitespace(text, index + 1)
    if (key.value === "operation_id" && text[index] === '"') {
      const held = parseIntentStringAt(text, index)
      if (held.ok) {
        ids.push(held.value)
        index = held.end
      } else {
        const skipped = skipIntentValue(text, index)
        index = skipped.end
        if (!skipped.complete) break
      }
    } else {
      const skipped = skipIntentValue(text, index)
      index = skipped.end
      if (!skipped.complete) break
    }
    index = skipIntentWhitespace(text, index)
    if (text[index] === ",") {
      index += 1
      const next = skipIntentWhitespace(text, index)
      if (next >= text.length || text[next] === "}") break
      continue
    }
    if (text[index] === "}") {
      index += 1
      traversable = skipIntentWhitespace(text, index) === text.length
      break
    }
    break
  }
  return { ids, traversable }
}

function isStrictJson(text: string): boolean {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/**
 * Canonical SQL representation of a direct intent object: the exact sorted key order and compact JSON that
 * `canonicalJson` writes. Comparing durable text against this rebuilt value detects duplicate keys, alternate
 * escapes, arbitrary whitespace, missing/extra fields and reordered members without storing an operation id in the
 * index. The partial index stores only the constant 1 for suspect rows, never a raw or opaque caller key.
 */
const DIRECT_INTENT_CANONICAL_SQL = `json_object(
  'action', json_extract(intent_json, '$.action'),
  'at', json_extract(intent_json, '$.at'),
  'authority_source', json_extract(intent_json, '$.authority_source'),
  'capability', json_extract(intent_json, '$.capability'),
  'context_digest', json_extract(intent_json, '$.context_digest'),
  'effects', json_extract(intent_json, '$.effects'),
  'grant_jti', json_extract(intent_json, '$.grant_jti'),
  'input_digest', json_extract(intent_json, '$.input_digest'),
  'method', json_extract(intent_json, '$.method'),
  'operation_id', json_extract(intent_json, '$.operation_id')
)`
const SUSPECT_INTENT_WHERE = "intent_json IS NOT NULL"
const SUSPECT_INTENT_SCOPE = `(json_extract(intent_json, '$.authority_source') IS NOT NULL OR json_extract(intent_json, '$.operation_id') IS NOT NULL OR instr(intent_json, '"operation_id"') > 0 OR instr(intent_json, 'authority_source') > 0 OR instr(intent_json, '\\u') > 0)`
const SUSPECT_INTENT_EXPRESSION = `CASE WHEN json_valid(intent_json) = 0 THEN 1 WHEN ${SUSPECT_INTENT_SCOPE} AND (operation_id IS NOT json_extract(intent_json, '$.operation_id') OR intent_json != ${DIRECT_INTENT_CANONICAL_SQL}) THEN 1 END`
const SUSPECT_INTENT_PREDICATE = `${SUSPECT_INTENT_WHERE} AND (${SUSPECT_INTENT_EXPRESSION}) = 1`
const SUSPECT_INTENT_INDEX_SQL = `CREATE INDEX executions_suspect_intent ON executions(${SUSPECT_INTENT_EXPRESSION}) WHERE ${SUSPECT_INTENT_PREDICATE}`
const SUSPECT_INTENT_INDEX_CREATE = `CREATE INDEX IF NOT EXISTS executions_suspect_intent ON executions(${SUSPECT_INTENT_EXPRESSION}) WHERE ${SUSPECT_INTENT_PREDICATE}`

/** Whether a direct row's durable intent JSON agrees canonically with every redundant row binding it stores. */
function directIntentMatchesRow(row: Row): boolean {
  if (row.intent_json === null) return false
  const parsed = parseIntentJsonText(row.intent_json)
  if (!parsed.ok || parsed.duplicate) return false
  if (parsed.value === null || typeof parsed.value !== "object" || Array.isArray(parsed.value)) return false
  try {
    if (canonicalJson(parsed.value) !== row.intent_json) return false
  } catch {
    return false
  }
  const intent = parsed.value as Record<string, unknown>
  if (Object.keys(intent).length !== DIRECT_INTENT_KEYS.length) return false
  for (const key of DIRECT_INTENT_KEYS) if (!Object.hasOwn(intent, key)) return false
  if (typeof intent["operation_id"] !== "string" || intent["operation_id"] !== row.operation_id) return false
  if (typeof intent["method"] !== "string" || intent["method"] !== row.commit_method) return false
  if (typeof intent["capability"] !== "string" || intent["capability"] !== (row.capability ?? `${row.plugin ?? ""}.${row.commit_method}`)) return false
  if (intent["action"] !== row.action) return false
  if (typeof intent["input_digest"] !== "string" || intent["input_digest"] !== row.input_digest) return false
  if (intent["context_digest"] !== row.context_digest) return false
  if (intent["grant_jti"] !== row.grant_jti) return false
  if (intent["authority_source"] !== row.authority_source) return false
  if (typeof intent["at"] !== "number" || !Number.isFinite(intent["at"]) || intent["at"] !== row.created_at) return false
  let effects: unknown
  try {
    effects = JSON.parse(row.effects_json)
  } catch {
    return false
  }
  return Array.isArray(intent["effects"]) && sameJson(intent["effects"], effects)
}

/** Open the durable execution journal at `path`. Creates its parent directory and schema. */
function hardenJournalPermissions(path: string, hardenDir: boolean): void {
  if (process.platform === "win32") return
  if (hardenDir) {
    const dir = dirname(path)
    try {
      chmodSync(dir, 0o700)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== "ENOENT" && code !== "EPERM") throw error
    }
  }
  for (const file of [path, `${path}-wal`, `${path}-shm`]) {
    try {
      chmodSync(file, 0o600)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    }
  }
}

export function openUnavailableExecutionJournal(
  path: string,
  reason: string,
  next = "Fix or remove the damaged journal path and restart OpenCode.",
): ExecutionJournal {
  const unavailable = () => refuse("UNAVAILABLE", `the execution journal could not be opened: ${reason}`, next)
  return {
    path,
    workerId: "unavailable",
    grantStore: {
      async consume() {
        return false
      },
    },
    consumeGrant: () => false,
    recordPlan: unavailable,
    joinPlan: unavailable,
    planOwner: () => undefined,
    reserve: unavailable,
    accountOf: () => undefined,
    planHasSecret: () => false,
    check: unavailable,
    release: () => {},
    refuse: unavailable,
    claim: unavailable,
    measurementRequest: unavailable,
    beginDispatch: unavailable,
    complete: unavailable,
    fail: unavailable,
    beginDirect: unavailable,
    recover: () => ({ expired: 0, reservationsFenced: 0, nonDispatchFailed: 0, uncertain: 0 }),
    status: unavailable,
    prune: () => ({ records: 0, grants: 0 }),
    close: () => {},
  }
}

const LOCK_RETRY_DELAYS_MS = [50, 100, 200, 400, 800] as const

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function isDatabaseLocked(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /database is locked|SQLITE_BUSY/i.test(message)
}

export function openExecutionJournal(options: ExecutionJournalOptions): ExecutionJournal {
  const path = options.path
  if (typeof path !== "string" || path.trim() === "") {
    throw new Error("OPTIONS_INVALID: the execution journal needs a file path. Next step: pass a durable SQLite path; there is no in-memory fallback.")
  }
  if (path === ":memory:" || path.startsWith("file::memory:")) {
    throw new Error("OPTIONS_INVALID: the execution journal cannot be an in-memory database. Next step: pass a durable file path so grants and plans survive a restart.")
  }
  const dir = dirname(path)
  const createdDir = !existsSync(dir)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const hardenDir = createdDir || options.hardenDir === true
  hardenJournalPermissions(path, hardenDir)
  let db: DatabaseSync | undefined
  const started = Date.now()
  for (let attempt = 0; ; attempt += 1) {
    try {
      db = new DatabaseSync(path)
      db.exec("PRAGMA busy_timeout = 5000")
      db.exec("PRAGMA journal_mode = WAL")
      db.exec("PRAGMA synchronous = FULL")
      db.exec("PRAGMA secure_delete = ON")
      db.exec(SCHEMA)
      break
    } catch (error) {
      try {
        db?.close()
      } catch {
        // ignore close error during retry/failure
      }
      db = undefined
      if (isDatabaseLocked(error) && attempt < LOCK_RETRY_DELAYS_MS.length && Date.now() - started < 5_000) {
        sleepSync(LOCK_RETRY_DELAYS_MS[attempt]!)
        continue
      }
      throw error
    }
  }
  hardenJournalPermissions(path, hardenDir)
  const requiredColumns = [
    "actor_expires_at",
    "credential_expires_at",
    "authority_expires_at",
    "max_cost_usd_micros",
    "cost_bound_micros",
    "owner",
    "owner_pid",
    "owner_start",
    "owner_instance",
    "authority_source",
    "operation_id",
    "context_digest",
    "has_secret",
  ]
  const columnsOf = (): Set<string> => new Set((db.prepare("PRAGMA table_info(executions)").all() as unknown as { readonly name: string }[]).map((column) => column.name))
  const initialColumns = columnsOf()
  if (requiredColumns.some((column) => !initialColumns.has(column))) {
    // Two windows may open a file without these columns at the same moment: only the one that holds the write lock adds the columns.
    db.exec("BEGIN IMMEDIATE")
    try {
      const columns = columnsOf()
      for (const column of ["actor_expires_at", "credential_expires_at", "authority_expires_at", "max_cost_usd_micros", "cost_bound_micros"]) {
        if (!columns.has(column)) db.exec(`ALTER TABLE executions ADD COLUMN ${column} INTEGER`)
      }
      if (!columns.has("owner")) db.exec("ALTER TABLE executions ADD COLUMN owner TEXT NOT NULL DEFAULT 'door'")
      for (const column of ["owner_pid", "owner_start", "owner_instance"]) {
        if (!columns.has(column)) db.exec(`ALTER TABLE executions ADD COLUMN ${column} ${column === "owner_pid" ? "INTEGER" : "TEXT"}`)
      }
      if (!columns.has("authority_source")) db.exec("ALTER TABLE executions ADD COLUMN authority_source TEXT")
      if (!columns.has("operation_id")) db.exec("ALTER TABLE executions ADD COLUMN operation_id TEXT")
      if (!columns.has("context_digest")) db.exec("ALTER TABLE executions ADD COLUMN context_digest TEXT")
      if (!columns.has("has_secret")) db.exec("ALTER TABLE executions ADD COLUMN has_secret INTEGER NOT NULL DEFAULT 0")
      db.exec("COMMIT")
    } catch (error) {
      try {
        db.exec("ROLLBACK")
      } catch {
        // The original error is the answer.
      }
      db.close()
      throw error
    }
  }
  db.exec("DROP INDEX IF EXISTS executions_intent_operation_id")
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS executions_operation_id ON executions(operation_id) WHERE operation_id IS NOT NULL")
  const existingSuspectIndex = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'executions_suspect_intent'").get() as { readonly sql?: string | null } | undefined
  if (existingSuspectIndex !== undefined && existingSuspectIndex.sql !== SUSPECT_INTENT_INDEX_SQL) {
    db.exec("DROP INDEX executions_suspect_intent")
  }
  db.exec(SUSPECT_INTENT_INDEX_CREATE)
  const checkpointTruncate = (): void => {
    try {
      db.exec("PRAGMA busy_timeout = 0")
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)")
    } catch {
      // Another OpenCode window may hold a lock; never wait or fail the operation.
    } finally {
      try {
        db.exec("PRAGMA busy_timeout = 5000")
      } catch {
        // Closing or already closed.
      }
    }
  }
  const userVersionRow = db.prepare("PRAGMA user_version").get() as { readonly user_version?: number } | undefined
  if ((userVersionRow?.user_version ?? 0) < 1) {
    // Bring the file to layout version 1: finished plans hold no content, and the file has no unused pages.
    // Another window may hold a lock. The version then stays 0, and the next start tries again.
    try {
      db.exec("PRAGMA busy_timeout = 0")
      db.exec("UPDATE executions SET plan_json = NULL, plan_bytes = 0 WHERE state IN ('succeeded','failed','uncertain') AND (plan_json IS NOT NULL OR plan_bytes != 0)")
      db.exec("VACUUM")
      db.exec("PRAGMA user_version = 1")
    } catch {
      // Another OpenCode window is using the file; retry VACUUM on the next startup.
    } finally {
      try {
        db.exec("PRAGMA busy_timeout = 5000")
      } catch {
        // Closing or already closed.
      }
    }
  }
  checkpointTruncate()
  const now = options.now ?? Date.now
  const workerId = options.workerId ?? randomUUID()
  const journalInstance = randomUUID()
  // One random HMAC key per opened journal object, so bundled kit copies sharing this journal agree on writeOnly digests.
  const writeOnlyKey = randomBytes(32)
  const planTtlMs = Math.min(options.planTtlMs ?? PLAN_TTL_MS, PLAN_TTL_MS)
  const resultMaxBytes = Math.min(options.resultMaxBytes ?? RESULT_MAX_BYTES, 1_048_576)
  const tombstoneMs = Math.max(options.tombstoneMs ?? DEFAULT_TOMBSTONE_MS, 0)

  const transaction = <T>(action: () => T): T => {
    db.exec("BEGIN IMMEDIATE")
    try {
      const result = action()
      db.exec("COMMIT")
      return result
    } catch (error) {
      try {
        db.exec("ROLLBACK")
      } catch {
        // A failed rollback leaves the original error as the answer.
      }
      throw error
    }
  }

  const rowOf = (planId: string): Row | undefined => db.prepare("SELECT * FROM executions WHERE plan_id = ?").get(planId) as unknown as Row | undefined
  const update = (sql: string, ...params: (string | number | null)[]): number => Number(db.prepare(sql).run(...params).changes)
  const insertPlanRow = (planId: string, owner: ExecutionOwner, binding: NormalizedBinding, costBoundMicros: number | null, inputDigest: string, previewDigest: string, planText: string, hasSecret: boolean, at: number, expiresAt: number): void => {
    db.prepare(
      `INSERT INTO executions (plan_id, owner, owner_pid, owner_start, owner_instance, authority_source, package, plugin, manifest, action, capability, preview_method, commit_method, consumer, account, principal_json, tenant, credential, policy_version, authority_json, targets_json, effects_json, max_cost_usd_micros, cost_bound_micros, input_digest, preview_digest, plan_json, plan_bytes, has_secret, state, claim_epoch, created_at, updated_at, expires_at, actor_expires_at, credential_expires_at, authority_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'planned', 0, ?, ?, ?, ?, ?, ?)`,
    ).run(
      planId,
      owner,
      process.pid,
      CURRENT_PROCESS_START === "" ? null : CURRENT_PROCESS_START,
      journalInstance,
      binding.authoritySource,
      binding.package,
      binding.plugin,
      binding.manifest,
      binding.action,
      binding.capability,
      binding.previewMethod,
      binding.commitMethod,
      binding.consumer,
      binding.account,
      binding.principalText,
      binding.tenant,
      binding.credential,
      binding.policyVersion,
      binding.authorityText,
      binding.targetsText,
      JSON.stringify(binding.effects),
      binding.maxCostUsdMicros,
      costBoundMicros,
      inputDigest,
      previewDigest,
      planText,
      Buffer.byteLength(planText),
      hasSecret ? 1 : 0,
      at,
      at,
      expiresAt,
      binding.actorExpiresAt,
      binding.credentialExpiresAt,
      binding.authorityExpiresAt,
    )
  }
  const insertGrant = (claims: GrantClaims, planId: string | null, kind: string, at: number, digest = claims.digest): boolean => {
    const receipt = {
      aud: claims.aud,
      consumer: claims.consumer,
      capability: claims.capability,
      account: claims.account,
      act: claims.act,
      digest,
      manifest: claims.manifest,
      iat: claims.iat,
      exp: claims.exp,
      jti: claims.jti,
      ...(claims.cfm === true ? { cfm: true } : {}),
    }
    const changed = Number(db
      .prepare("INSERT OR IGNORE INTO grant_uses (jti, plan_id, kind, claims_json, first_used_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(claims.jti, planId, kind, canonicalJson(receipt), at, claims.exp * 1000).changes)
    return changed === 1
  }
  const insertDirectRow = (
    planId: string,
    binding: NormalizedBinding,
    operationId: string | null,
    grantJti: string | null,
    inputDigest: string,
    contextDigest: string | null,
    claimant: string,
    intent: string,
    at: number,
    expiresAt: number,
  ): void => {
    db.prepare(
      `INSERT INTO executions (plan_id, owner_pid, owner_start, owner_instance, authority_source, operation_id, package, plugin, manifest, action, capability, preview_method, commit_method, consumer, account, principal_json, tenant, credential, policy_version, authority_json, targets_json, effects_json, max_cost_usd_micros, cost_bound_micros, input_digest, preview_digest, context_digest, plan_json, plan_bytes, state, claimant, claim_epoch, dispatched, intent_json, grant_jti, created_at, updated_at, expires_at, actor_expires_at, credential_expires_at, authority_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, 'executing', ?, 1, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      planId,
      process.pid,
      CURRENT_PROCESS_START === "" ? null : CURRENT_PROCESS_START,
      journalInstance,
      binding.authoritySource,
      operationId,
      binding.package,
      binding.plugin,
      binding.manifest,
      binding.action,
      binding.capability,
      binding.previewMethod,
      binding.commitMethod,
      binding.consumer,
      binding.account,
      binding.principalText,
      binding.tenant,
      binding.credential,
      binding.policyVersion,
      binding.authorityText,
      binding.targetsText,
      JSON.stringify(binding.effects),
      binding.maxCostUsdMicros,
      null,
      inputDigest,
      inputDigest,
      contextDigest,
      claimant,
      intent,
      grantJti,
      at,
      at,
      expiresAt,
      binding.actorExpiresAt,
      binding.credentialExpiresAt,
      binding.authorityExpiresAt,
    )
  }
  const checkGrantForRow = (row: Row, claims: GrantClaims, at: number): ExecutionRefusal | undefined => {
    if (claims.aud !== row.package) return refuse("GRANT_INVALID", "the grant is for another audience", "Issue a grant for the installed package.")
    if (claims.consumer !== row.consumer) return refuse("PERMISSION_DENIED", "the grant is for another consumer", "Use the grant issued to this consumer.")
    if (claims.account !== row.account) return refuse("ACCOUNT_MISMATCH", "the grant is for another account than the plan", "Issue the grant for the account the plan was made for.")
    if (claims.manifest !== row.manifest) return refuse("GRANT_INVALID", "the grant is for another manifest", "Ask the host to issue a fresh grant for the installed manifest.")
    const capability = row.capability ?? row.commit_method
    if (claims.capability !== capability && claims.capability !== `${row.plugin ?? ""}.${row.commit_method}`) {
      return refuse("GRANT_INVALID", "the grant is for another capability", "Ask the host to issue a fresh grant for this method.")
    }
    const expectedAct = row.action ?? capability
    if (claims.act !== expectedAct) return refuse("GRANT_INVALID", "the grant is for another action", "Ask the host to issue a fresh grant for this action.")
    let expectedDigest: string
    try {
      expectedDigest = digestInput({ planId: row.plan_id })
    } catch {
      return refuse("GRANT_INVALID", "the plan input cannot be canonicalised", "Ask the host to issue a fresh grant for this plan.")
    }
    if (claims.digest !== expectedDigest) return refuse("GRANT_INVALID", "the grant is not for this plan", "Ask the host to issue a fresh grant for this plan.")
    if (claims.exp * 1000 <= at) return refuse("GRANT_INVALID", "the grant has expired", "Ask the host to issue a fresh grant for this action.")
    const effects = JSON.parse(row.effects_json) as string[]
    if (!(effects.length === 1 && effects[0] === "local") && claims.cfm !== true) {
      return refuse("GRANT_INVALID", "the grant carries no person's confirmation", "Ask the host to issue a fresh confirmed grant for this action.")
    }
    return undefined
  }
  const markFailed = (row: Row, at: number, error: { readonly code?: string | undefined; readonly what?: string | undefined; readonly next?: string | undefined }): void => {
    db.prepare("UPDATE executions SET state = 'failed', claimant = NULL, dispatched = 0, plan_json = NULL, plan_bytes = 0, result_json = NULL, result_bytes = NULL, failure_json = ?, claim_epoch = claim_epoch + 1, updated_at = ? WHERE plan_id = ?")
      .run(failureJson(error, at), at, row.plan_id)
  }
  const isExpiredFailure = (row: Row): boolean => {
    if (row.state !== "failed") return false
    const failureInfo = failureOfRow(row)
    return failureInfo?.code === "PLAN_INVALID" && /expired/i.test(failureInfo.reason)
  }
  const markUncertain = (row: Row, at: number, error: { readonly code?: string | undefined; readonly what?: string | undefined; readonly next?: string | undefined }): void => {
    db.prepare("UPDATE executions SET state = 'uncertain', claimant = NULL, plan_json = NULL, plan_bytes = 0, result_json = NULL, result_bytes = NULL, failure_json = ?, claim_epoch = claim_epoch + 1, updated_at = ? WHERE plan_id = ?")
      .run(failureJson(error, at), at, row.plan_id)
  }
  const pruneAt = (at: number): { readonly records: number; readonly grants: number; readonly cleared: number } => {
    const expiredPlans = update("DELETE FROM executions WHERE state IN ('planned','reserved') AND expires_at <= ? AND grant_jti IS NULL", at)
    const records = update("DELETE FROM executions WHERE state IN ('succeeded','failed') AND updated_at + ? <= ?", tombstoneMs, at)
    const cleared = update("UPDATE executions SET plan_json = NULL, plan_bytes = 0 WHERE state IN ('succeeded','failed','uncertain') AND (plan_json IS NOT NULL OR plan_bytes != 0)")
    const grants = update("DELETE FROM grant_uses WHERE expires_at <= ? AND jti NOT IN (SELECT grant_jti FROM executions WHERE grant_jti IS NOT NULL)", at)
    return { records: records + expiredPlans, grants, cleared }
  }
  const storedResultOf = (row: Row): unknown => stripTopLevelUsage(parseJson(row.result_json))
  const claimOfRow = (row: Row, consumedGrantJti?: string): ExecutionClaim => ({
    planId: row.plan_id,
    claimant: row.claimant ?? "",
    epoch: row.claim_epoch,
    account: row.account,
    ...(row.plan_json === null ? {} : { plan: parseJson(row.plan_json) }),
    effects: JSON.parse(row.effects_json) as ExecutionEffect[],
    ...(row.action === null ? {} : { action: row.action }),
    ...(row.capability === null ? {} : { capability: row.capability }),
    ...(consumedGrantJti === undefined ? {} : { consumedGrantJti }),
  })

  const journal: ExecutionJournal = {
    path,
    workerId,
    now,
    grantStore: {
      async consume(claims: GrantClaims) {
        return journal.consumeGrant(claims)
      },
    },
    recordPlan(record: NewExecutionPlan): ExecutionRecordOutcome {
      const normalized = normalizeBinding(record)
      if (!normalized.ok) return normalized
      const binding = normalized.value
      if (binding.revoked) return revokedRefusal()
      const planId = record.planId ?? mintPlanId()
      if (typeof planId !== "string" || planId.length === 0 || planId.length > 256) return refuse("PLAN_INVALID", "the plan id is not usable", "Use a minted plan id.")
      const input = inputDigestOf(record.inputSchema !== undefined ? redactWriteOnly(record.input, record.inputSchema, writeOnlyKey) : record.input)
      if (!input.ok) return input
      const planInfo = jsonText(record.plan, "the plan answer")
      if (!planInfo.ok) return planInfo
      if (Buffer.byteLength(planInfo.text) > PLAN_MAX_BYTES) return refuse("PLAN_INVALID", `the stored plan is over the ${PLAN_MAX_BYTES}-byte limit`, "Keep the plan answer at most 64 KB of JSON.")
      const planObject = JSON.parse(planInfo.text) as unknown
      if (planObject === null || typeof planObject !== "object" || Array.isArray(planObject)) return refuse("PLAN_INVALID", "the plan answer must be a JSON object", "Answer the preview as an object.")
      const previewDigest = previewDigestOf(planObject as Record<string, unknown>)
      const costBound = planCostBoundMicros(binding, planObject as Record<string, unknown>)
      if (!costBound.ok) return costBound
      let prunedAny = false
      const outcome = transaction(() => {
        const at = now()
        const pruned = pruneAt(at)
        prunedAny = pruned.records > 0 || pruned.grants > 0 || pruned.cleared > 0
        const ttl = Math.min(Math.max(record.ttlMs ?? planTtlMs, 1), PLAN_TTL_MS)
        const requestedExpiry = record.expiresAt ?? at + ttl
        if (!Number.isFinite(requestedExpiry)) return refuse("PLAN_INVALID", "the plan expiry is not a time in milliseconds", "Pass an expiry in epoch milliseconds.")
        const boundExpiry = earliestBindingExpiry(binding)
        const expiresAt = boundExpiry === undefined ? Math.min(requestedExpiry, at + PLAN_TTL_MS) : Math.min(requestedExpiry, boundExpiry, at + PLAN_TTL_MS)
        if (expiresAt <= at || (boundExpiry !== undefined && boundExpiry <= at)) return refuse("PLAN_INVALID", "the plan expires before it can be committed", "Ask the host for fresh authority and preview again.")
        if (rowOf(planId) !== undefined) return refuse("PLAN_INVALID", `a plan with id '${planId}' already exists`, "Use a fresh planId; never reuse a live or tombstoned id.")
        insertPlanRow(planId, "door", binding, costBound.costBoundMicros, input.digest, previewDigest, planInfo.text, record.hasSecret === true, at, expiresAt)
        return { ok: true as const, planId, expiresAt }
      })
      if (prunedAny) checkpointTruncate()
      return outcome
    },
    joinPlan(record: NewExecutionPlan, joinOptions: { readonly owner?: ExecutionOwner | undefined } = {}): ExecutionJoinOutcome {
      const normalized = normalizeBinding(record)
      if (!normalized.ok) return normalized
      const binding = normalized.value
      if (binding.revoked) return revokedRefusal()
      const planId = record.planId ?? mintPlanId()
      if (typeof planId !== "string" || planId.length === 0 || planId.length > 256) return refuse("PLAN_INVALID", "the plan id is not usable", "Use a minted plan id.")
      const input = inputDigestOf(record.inputSchema !== undefined ? redactWriteOnly(record.input, record.inputSchema, writeOnlyKey) : record.input)
      if (!input.ok) return input
      const planInfo = jsonText(record.plan, "the plan answer")
      if (!planInfo.ok) return planInfo
      if (Buffer.byteLength(planInfo.text) > PLAN_MAX_BYTES) return refuse("PLAN_INVALID", `the stored plan is over the ${PLAN_MAX_BYTES}-byte limit`, "Keep the plan answer at most 64 KB of JSON.")
      const planObject = JSON.parse(planInfo.text) as unknown
      if (planObject === null || typeof planObject !== "object" || Array.isArray(planObject)) return refuse("PLAN_INVALID", "the plan answer must be a JSON object", "Answer the preview as an object.")
      const previewDigest = previewDigestOf(planObject as Record<string, unknown>)
      const costBound = planCostBoundMicros(binding, planObject as Record<string, unknown>)
      if (!costBound.ok) return costBound
      const owner = joinOptions.owner ?? "host"
      return transaction(() => {
        const at = now()
        const ttl = Math.min(Math.max(record.ttlMs ?? planTtlMs, 1), PLAN_TTL_MS)
        const requestedExpiry = record.expiresAt ?? at + ttl
        if (!Number.isFinite(requestedExpiry)) return refuse("PLAN_INVALID", "the plan expiry is not a time in milliseconds", "Pass an expiry in epoch milliseconds.")
        const boundExpiry = earliestBindingExpiry(binding)
        const expiresAt = boundExpiry === undefined ? Math.min(requestedExpiry, at + PLAN_TTL_MS) : Math.min(requestedExpiry, boundExpiry, at + PLAN_TTL_MS)
        if (expiresAt <= at || (boundExpiry !== undefined && boundExpiry <= at)) return refuse("PLAN_INVALID", "the plan expires before it can be committed", "Ask the host for fresh authority and preview again.")
        const existing = rowOf(planId)
        if (existing !== undefined) {
          const context = contextOfNormalized(binding)
          if (!rowToBinding(existing, context) || existing.input_digest !== input.digest || existing.preview_digest !== previewDigest || existing.cost_bound_micros !== costBound.costBoundMicros) {
            return refuse("PLAN_INVALID", `the existing plan '${planId}' does not match this execution binding`, "Use one host execution authority for preview and commit, or preview again.")
          }
          return { ok: true as const, planId, owner: existing.owner, joined: true }
        }
        insertPlanRow(planId, owner, binding, costBound.costBoundMicros, input.digest, previewDigest, planInfo.text, record.hasSecret === true, at, expiresAt)
        return { ok: true as const, planId, owner, joined: false }
      })
    },
    planOwner(planId: string): ExecutionOwner | undefined {
      const row = rowOf(planId)
      return row?.owner
    },
    reserve(planId: string, context: ExecutionClaimContext): ExecutionReserveOutcome {
      let removedContent = false
      const outcome = transaction((): ExecutionReserveOutcome => {
        const at = now()
        const row = rowOf(planId)
        if (row === undefined) return refuse("PLAN_INVALID", `there is no plan '${planId}'`, "Plan again and commit with the planId it answers.")
        if (context.commitMethod !== undefined && context.commitMethod !== row.commit_method) {
          return refuse("PLAN_INVALID", `the plan '${planId}' commits ${row.commit_method}, not ${context.commitMethod}`, "Commit the plan through the method its preview named.")
        }
        if (!sameIdentity(row, context)) return refuse("PERMISSION_DENIED", "this caller, consumer or account does not match the plan", "Ask the same person and consumer to continue this plan.")
        if (context.revoked === true || !sameAuthority(row, context)) return refuse("PLAN_INVALID", "the plan's authority, expiry, policy, cost ceiling or target changed; a new review is required", "Preview the action again and ask the person to confirm the new plan.")
        if (bindingExpired(row, at)) {
          if (row.state === "planned" || row.state === "reserved") {
            markFailed(row, at, { code: "PLAN_INVALID", what: "the plan expired with its bound actor, credential or authority" })
            removedContent = true
          }
          if (row.state === "planned" || row.state === "reserved" || row.state === "succeeded") {
            return refuse("PLAN_INVALID", `the plan '${planId}' expired with its bound actor, credential or authority`, "Preview the action again and ask the person to confirm the new plan.")
          }
        }
        if (row.state === "planned" || row.state === "reserved" || row.state === "executing") {
          const storedBounds = spendBoundsOfRow(row)
          if (!storedBounds.ok) return storedBounds
        }
        if (row.state === "planned") {
          if (row.expires_at <= at) {
            markFailed(row, at, { code: "PLAN_INVALID", what: "the plan expired before it was committed" })
            removedContent = true
            return refuse("PLAN_INVALID", `the plan '${planId}' expired before it was committed`, "Plan again and commit with the new planId.")
          }
          const token = randomUUID()
          const epoch = row.claim_epoch + 1
          update("UPDATE executions SET state = 'reserved', claimant = ?, claim_epoch = ?, updated_at = ? WHERE plan_id = ? AND state = 'planned'", token, epoch, at, planId)
          return {
            ok: true,
            reservation: { planId, claimant: token, epoch, account: row.account, plan: parseJson(row.plan_json), replay: false },
          }
        }
        if (row.state === "reserved") {
          if (row.expires_at <= at) {
            markFailed(row, at, { code: "PLAN_INVALID", what: "the stale reservation expired before dispatch" })
            removedContent = true
            return refuse("PLAN_INVALID", `the plan '${planId}' expired`, "Plan again and commit with the new planId.")
          }
          return refuse("PLAN_USED", `the plan '${planId}' is already reserved by another call`, "Wait for the call, or plan again to make a new one.")
        }
        if (row.state === "executing") return refuse("PLAN_USED", `the plan '${planId}' is already executing; do not retry or replace it automatically`, RECONCILIATION_NEXT)
        if (row.state === "uncertain") return refuse("PLAN_USED", `the plan '${planId}' has an uncertain outcome; do not retry or replace it automatically`, RECONCILIATION_NEXT)
        if (row.state === "failed") {
          if (isExpiredFailure(row)) return refuse("PLAN_INVALID", `the plan '${planId}' expired`, "Plan again and commit with the new planId.")
          return refuse("PLAN_USED", `the plan '${planId}' failed before completion`, "Plan again to make a new one; this plan never executes.")
        }
        if (row.state === "succeeded") {
          if (row.updated_at + tombstoneMs <= at) return refuse("PLAN_INVALID", `the plan '${planId}' is no longer retained`, "Plan again; a tombstone that was evicted is never executable.")
          const token = randomUUID()
          return {
            ok: true,
            reservation: {
              planId,
              claimant: token,
              epoch: row.claim_epoch,
              account: row.account,
              plan: parseJson(row.plan_json),
              replay: true,
              replayedResult: storedResultOf(row),
            },
          }
        }
        return refuse("PLAN_INVALID", `the plan '${planId}' cannot be committed`, "Plan again.")
      })
      if (removedContent) checkpointTruncate()
      return outcome
    },
    accountOf(planId: string): string | undefined {
      return rowOf(planId)?.account
    },
    planHasSecret(planId: string): boolean {
      return rowOf(planId)?.has_secret === 1
    },
    measurementRequest(claim: ExecutionClaim, phase: "preflight" | "result" = "result") {
      const row = rowOf(claim.planId)
      if (row === undefined) return refuse("PLAN_INVALID", `there is no plan '${claim.planId}'`, "Use an authorised status lookup.")
      return measurementRequestOfRow(row, claim, phase)
    },
    check(planId: string, context: ExecutionClaimContext): ExecutionOk {
      const row = rowOf(planId)
      if (row === undefined) return refuse("PLAN_INVALID", `there is no plan '${planId}'`, "Plan again and commit with the planId it answers.")
      if (!sameIdentity(row, context)) return refuse("PERMISSION_DENIED", "this caller, consumer, account or credential does not match the plan", "Ask the same person, consumer and authority to continue this plan.")
      if (context.revoked === true || !sameAuthority(row, context)) {
        return refuse("PLAN_INVALID", "the plan's authority, expiry, policy, cost ceiling or target changed; a new review is required", "Preview the action again and ask the person to confirm the new plan.")
      }
      if (bindingExpired(row, now())) return refuse("PLAN_INVALID", `the plan '${planId}' expired with its bound actor, credential or authority`, "Preview the action again and ask the person to confirm the new plan.")
      if (row.state === "planned" || row.state === "reserved" || row.state === "executing") {
        const storedBounds = spendBoundsOfRow(row)
        if (!storedBounds.ok) return storedBounds
      }
      return { ok: true as const }
    },
    release(reservation: ExecutionReservation): void {
      if (reservation.replay) return
      transaction(() => {
        const at = now()
        const row = rowOf(reservation.planId)
        if (row === undefined) return
        if (row.state !== "reserved" || row.claimant !== reservation.claimant || row.claim_epoch !== reservation.epoch) return
        update("UPDATE executions SET state = 'planned', claimant = NULL, claim_epoch = claim_epoch + 1, updated_at = ? WHERE plan_id = ? AND state = 'reserved' AND claimant = ? AND claim_epoch = ?", at, reservation.planId, reservation.claimant, reservation.epoch)
      })
    },
    refuse(reservation: ExecutionReservation): ExecutionOk {
      const outcome = transaction((): ExecutionOk => {
        const at = now()
        const row = rowOf(reservation.planId)
        if (row === undefined) return refuse("PLAN_INVALID", "the plan is no longer available", "Preview again if the person wants a different action.")
        if (reservation.replay || row.state !== "reserved" || row.dispatched !== 0 ||
          row.claimant !== reservation.claimant || row.claim_epoch !== reservation.epoch) {
          return refuse("PLAN_USED", "the reservation is stale or no longer pending", "Use an authorised status lookup.")
        }
        markFailed(row, at, {
          code: "PERMISSION_DENIED",
          what: "the person declined or corrected the pending action",
          next: "Do not repeat this plan. Ask the person what they would like to do instead.",
        })
        return { ok: true }
      })
      if (outcome.ok) checkpointTruncate()
      return outcome
    },
    claim(reservation: ExecutionReservation, claimOptions: { readonly grant?: GrantClaims | undefined } = {}): ExecutionClaimOutcome {
      const grant = claimOptions.grant
      let removedContent = false
      const outcome = transaction((): ExecutionClaimOutcome => {
        const at = now()
        const row = rowOf(reservation.planId)
        if (row === undefined) return refuse("PLAN_INVALID", `there is no plan '${reservation.planId}'`, "Plan again and commit with the planId it answers.")
        if (reservation.replay) {
          if (row.state !== "succeeded") return refuse("PLAN_USED", `the plan '${reservation.planId}' is no longer completed`, "Use an authorised status lookup.")
          if (bindingExpired(row, at)) {
            return refuse("PLAN_INVALID", `the plan '${reservation.planId}' expired with its bound actor, credential or authority`, "Preview the action again and ask the person to confirm the new plan.")
          }
          if (grant !== undefined) {
            const problem = checkGrantForRow(row, grant, at)
            if (problem !== undefined) return problem
            if (!insertGrant(grant, row.plan_id, "replay", at)) return refuse("GRANT_INVALID", "the grant has already been used", "Ask the host to issue a fresh single-use grant.")
          }
          if (row.result_json === null) {
            return refuse("PLAN_USED", "the execution already succeeded, but its result was too large to keep for replay; nothing ran again", "Read or reconcile the result from the provider; do not repeat the change.")
          }
          return { ok: true, kind: "replayed", planId: row.plan_id, result: storedResultOf(row) }
        }
        const storedBounds = spendBoundsOfRow(row, { signedGrant: grant !== undefined })
        if (!storedBounds.ok) return storedBounds
        if (row.state !== "reserved" || row.claimant !== reservation.claimant || row.claim_epoch !== reservation.epoch) {
          if (isExpiredFailure(row)) {
            return refuse("PLAN_INVALID", `the plan '${reservation.planId}' expired`, "Plan again and commit with the new planId.")
          }
          return refuse("PLAN_USED", `the reservation for '${reservation.planId}' is stale or fenced`, "Plan again; an abandoned reservation never dispatches.")
        }
        if (bindingExpired(row, at) || row.expires_at <= at) {
          markFailed(row, at, { code: "PLAN_INVALID", what: "the plan expired with its bound actor, credential or authority before execution intent" })
          removedContent = true
          return refuse("PLAN_INVALID", `the plan '${reservation.planId}' expired before execution intent`, "Plan again and ask the person to confirm the new plan.")
        }
        if (grant !== undefined) {
          const problem = checkGrantForRow(row, grant, at)
          if (problem !== undefined) return problem
          if (!insertGrant(grant, row.plan_id, "plan", at)) return refuse("GRANT_INVALID", "the grant has already been used", "Ask the host to issue a fresh single-use grant.")
        }
        const epoch = row.claim_epoch + 1
        const intent = canonicalJson({
          at,
          method: row.commit_method,
          capability: row.capability ?? `${row.plugin ?? ""}.${row.commit_method}`,
          action: row.action,
          input_digest: row.input_digest,
          preview_digest: row.preview_digest,
          grant_jti: grant?.jti ?? null,
          effects: JSON.parse(row.effects_json),
          cost_bound_micros: row.cost_bound_micros,
          max_cost_usd_micros: row.max_cost_usd_micros,
        })
        db.prepare("UPDATE executions SET state = 'executing', claim_epoch = ?, dispatched = 0, intent_json = ?, grant_jti = ?, failure_json = NULL, updated_at = ? WHERE plan_id = ?")
          .run(epoch, intent, grant?.jti ?? null, at, row.plan_id)
        const claimed = rowOf(row.plan_id)!
        return { ok: true, kind: "executing", claim: claimOfRow(claimed, grant?.jti) }
      })
      if (removedContent) checkpointTruncate()
      return outcome
    },
    beginDispatch(claim: ExecutionClaim, options: { readonly measurementAvailable?: boolean | undefined } = {}): ExecutionOk {
      let removedContent = false
      const outcome = transaction((): ExecutionOk => {
        const at = now()
        const row = rowOf(claim.planId)
        if (row === undefined) return refuse("PLAN_INVALID", `there is no plan '${claim.planId}'`, "Use an authorised status lookup.")
        if (row.state !== "executing" || row.claimant !== claim.claimant || row.claim_epoch !== claim.epoch || row.dispatched !== 0) {
          return refuse("PLAN_USED", `the claim for '${claim.planId}' is stale or already fenced`, "Do not dispatch; use an authorised status lookup.")
        }
        if (bindingExpired(row, at)) {
          markFailed(row, at, { code: "PLAN_INVALID", what: "the bound actor, credential or authority expired before dispatch" })
          removedContent = true
          return refuse("PLAN_INVALID", `the plan '${claim.planId}' expired with its bound actor, credential or authority before dispatch; nothing ran`, "Preview again and ask the person to confirm the new plan.")
        }
        const storedBounds = spendBoundsOfRow(row)
        if (!storedBounds.ok) {
          markFailed(row, at, { code: storedBounds.code, what: storedBounds.what })
          removedContent = true
          return refuse(storedBounds.code, `${storedBounds.what}; nothing ran`, storedBounds.next)
        }
        if (storedBounds.spend && row.authority_source !== "plugin-local" && options.measurementAvailable !== true) {
          markFailed(row, at, { code: "UNAVAILABLE", what: "trusted host measurement is unavailable before dispatch" })
          removedContent = true
          return refuse("UNAVAILABLE", `the trusted host measurement for '${claim.planId}' is unavailable before dispatch; nothing ran`, "Configure the host measurement capability for this exact execution, then preview again.")
        }
        if (row.grant_jti !== null) {
          const grantUse = db.prepare("SELECT expires_at FROM grant_uses WHERE jti = ?").get(row.grant_jti) as unknown as { readonly expires_at: number } | undefined
          if (grantUse === undefined) {
            markFailed(row, at, { code: "GRANT_INVALID", what: "the required grant receipt is missing before dispatch" })
            removedContent = true
            return refuse("GRANT_INVALID", `the required grant receipt for '${claim.planId}' is missing before dispatch; nothing ran`, "Reconcile the journal and ask the host for a fresh grant before a new plan.")
          }
          if (row.expires_at <= at || grantUse.expires_at <= at) {
            markFailed(row, at, { code: "PLAN_INVALID", what: "the plan or its grant expired before dispatch" })
            removedContent = true
            return refuse("PLAN_INVALID", `the plan '${claim.planId}' or its grant expired before dispatch; nothing ran`, "Preview again and ask the person to confirm the new plan and grant.")
          }
        } else if (row.expires_at <= at) {
          markFailed(row, at, { code: "PLAN_INVALID", what: "the plan expired before dispatch" })
          removedContent = true
          return refuse("PLAN_INVALID", `the plan '${claim.planId}' expired before dispatch; nothing ran`, "Preview again and ask the person to confirm the new plan.")
        }
        update("UPDATE executions SET dispatched = 1, updated_at = ? WHERE plan_id = ? AND state = 'executing' AND claimant = ? AND claim_epoch = ?", at, claim.planId, claim.claimant, claim.epoch)
        return { ok: true as const }
      })
      if (removedContent) checkpointTruncate()
      return outcome
    },
    complete(claim: ExecutionClaim, result: unknown, options: { readonly measurement?: unknown } = {}): ExecutionOk {
      let removedContent = false
      const outcome = transaction((): ExecutionOk => {
        const at = now()
        const row = rowOf(claim.planId)
        if (row === undefined) return refuse("PLAN_INVALID", `there is no plan '${claim.planId}'`, "Use an authorised status lookup.")
        if (row.state !== "executing" || row.claimant !== claim.claimant || row.claim_epoch !== claim.epoch || row.dispatched !== 1) {
          return refuse("PLAN_USED", `the claim for '${claim.planId}' was fenced before completion`, "The stored outcome is authoritative; use an authorised status lookup.")
        }
        const storedBounds = spendBoundsOfRow(row)
        if (!storedBounds.ok) {
          markUncertain(row, at, { code: storedBounds.code, what: storedBounds.what, next: storedBounds.next })
          removedContent = true
          return refuse(storedBounds.code, `${storedBounds.what}; outcome uncertain`, storedBounds.next)
        }
        let text = ""
        let bytes = 0
        try {
          const raw = result === undefined ? null : result
          const serialized = JSON.stringify(raw)
          if (serialized === undefined) throw new Error("undefined")
          const normalized = JSON.parse(serialized) as unknown
          const visible = stripTopLevelUsage(normalized)
          const stored = JSON.stringify(visible)
          if (stored === undefined) throw new Error("undefined")
          text = stored
          bytes = Buffer.byteLength(text)
        } catch {
          markUncertain(row, at, { code: "SCHEMA_VIOLATION", what: "the execution result is not JSON" })
          removedContent = true
          return refuse("SCHEMA_VIOLATION", "the execution result is not JSON; outcome uncertain", "Reconcile the outcome from the provider; do not retry automatically.")
        }
        const oversized = bytes > resultMaxBytes
        if (storedBounds.spend && storedBounds.known && row.authority_source !== "plugin-local") {
          let request: ReturnType<typeof measurementRequestOfRow>
          try {
            request = measurementRequestOfRow(row, claim, "result")
          } catch {
            markUncertain(row, at, { code: "UNAVAILABLE", what: "the trusted host measurement request could not be built; outcome uncertain" })
            removedContent = true
            return refuse("UNAVAILABLE", "the trusted host measurement request could not be built; outcome uncertain", "Reconcile the outcome from the provider; do not retry automatically.")
          }
          if (!request.ok) {
            markUncertain(row, at, { code: request.code, what: request.what, next: request.next })
            removedContent = true
            return refuse(request.code, `${request.what}; outcome uncertain`, request.next)
          }
          let measured: ReturnType<typeof validateHostMeasurement>
          try {
            measured = validateHostMeasurement(options.measurement, request.request)
          } catch {
            markUncertain(row, at, { code: "UNAVAILABLE", what: "the trusted host measurement could not be validated; outcome uncertain" })
            removedContent = true
            return refuse("UNAVAILABLE", "the trusted host measurement could not be validated; outcome uncertain", "Reconcile the outcome from the provider; do not retry automatically.")
          }
          if (!measured.ok) {
            markUncertain(row, at, { code: measured.code, what: measured.what, next: measured.next })
            removedContent = true
            return refuse(measured.code, `${measured.what}; outcome uncertain`, measured.next)
          }
          if (measured.micros > storedBounds.bound) {
            markUncertain(row, at, { code: "BUDGET_EXCEEDED", what: "the trusted host measured usage exceeds the approved cost bound; outcome uncertain" })
            removedContent = true
            return refuse("BUDGET_EXCEEDED", "the trusted host measured usage exceeds the approved cost bound; outcome uncertain", "Review a new bound before any new attempt; do not retry this plan.")
          }
          if (measured.micros > storedBounds.ceiling) {
            markUncertain(row, at, { code: "BUDGET_EXCEEDED", what: "the trusted host measured usage exceeds the host cost ceiling; outcome uncertain" })
            removedContent = true
            return refuse("BUDGET_EXCEEDED", "the trusted host measured usage exceeds the host cost ceiling; outcome uncertain", "Review a new ceiling before any new attempt; do not retry this plan.")
          }
        }
        update("UPDATE executions SET state = 'succeeded', plan_json = NULL, plan_bytes = 0, result_json = ?, result_bytes = ?, failure_json = NULL, claimant = NULL, updated_at = ? WHERE plan_id = ?", oversized ? null : text, bytes, at, claim.planId)
        removedContent = true
        return { ok: true as const }
      })
      if (removedContent) checkpointTruncate()
      return outcome
    },
    fail(claim: ExecutionClaim, error, options): ExecutionOk {
      let removedContent = false
      const outcome = transaction((): ExecutionOk => {
        const at = now()
        const row = rowOf(claim.planId)
        if (row === undefined) return refuse("PLAN_INVALID", `there is no plan '${claim.planId}'`, "Use an authorised status lookup.")
        if (row.state !== "executing" || row.claimant !== claim.claimant || row.claim_epoch !== claim.epoch) {
          return refuse("PLAN_USED", `the claim for '${claim.planId}' was already fenced`, "The stored outcome is authoritative; use an authorised status lookup.")
        }
        // An explicit nothingWritten confirmation allows a dispatched call to end as failed; otherwise the durable
        // dispatched marker dominates any contradictory dispatched: false option.
        if (options.nothingWritten === true && !options.dispatched) markFailed(row, at, error)
        else if (row.dispatched === 1 || options.dispatched) markUncertain(row, at, error)
        else markFailed(row, at, error)
        removedContent = true
        return { ok: true as const }
      })
      if (removedContent) checkpointTruncate()
      return outcome
    },
    beginDirect(record: NewDirectExecution): ExecutionClaimOutcome {
      const normalized = normalizeBinding(record)
      if (!normalized.ok) return normalized
      const binding = normalized.value
      // Explicit revocation refuses before any new dispatch, grant consumption or successful replay.
      if (binding.revoked) return revokedRefusal()
      if (binding.effects.includes("spend")) {
        return refuse("PERMISSION_DENIED", "a spending action cannot be dispatched directly; preview and confirm the plan", "Preview the action, show its bounded cost and commit the planId the preview answers.")
      }
      const digestableInput = record.inputSchema !== undefined ? redactWriteOnly(record.input, record.inputSchema, writeOnlyKey) : record.input
      const input = inputDigestOf(digestableInput)
      if (!input.ok) return input
      const context = bindingContextDigestOf(record.bindingContext)
      if (!context.ok) return context
      const priorCandidate = (record as unknown as Record<symbol, unknown>)[PRIOR_DIRECT_OPERATION_ID]
      const priorOperationId = nonEmptyText(priorCandidate) ? priorCandidate : undefined
      const grant = record.grant
      const grantless = grant === undefined
      if (grantless && binding.authoritySource === null) {
        return refuse("OPTIONS_INVALID", "a direct execution needs a single-use grant", "Use a host-signed action grant or planned commit, or run on stock OpenCode where ctx.permission.assert confirms the change.")
      }
      if (!grantless && binding.operationId === null) {
        return refuse("OPTIONS_INVALID", "a direct execution needs a host-authenticated stable operation id", "Have the trusted host return a stable operation id distinct from the grant and session.")
      }
      if (!grantless && binding.operationId === grant.jti) {
        return refuse("GRANT_INVALID", "the operation id must be distinct from the grant", "Have the host issue a stable operation id that is not the grant jti.")
      }
      const retryableGrantless = grantless && binding.operationId !== null
      const operationId = grantless ? (retryableGrantless ? binding.operationId : null) : binding.operationId
      const planId = grantless && !retryableGrantless ? `direct:${randomUUID()}` : directPlanIdOf(binding)
      return transaction(() => {
        const at = now()
        if (grantless && !retryableGrantless) {
          const boundExpiry = earliestBindingExpiry(binding)
          const expiresAt = boundExpiry === undefined ? at + PLAN_TTL_MS : Math.min(boundExpiry, at + PLAN_TTL_MS)
          if (expiresAt <= at) return refuse("PLAN_INVALID", "the bound authority or credential expires before execution", "Ask the host for fresh authority.")
          const claimant = randomUUID()
          const intent = canonicalJson({
            at,
            operation_id: null,
            method: binding.commitMethod,
            capability: binding.capability ?? `${binding.plugin ?? ""}.${binding.commitMethod}`,
            action: binding.action ?? null,
            input_digest: input.digest,
            context_digest: context.digest,
            grant_jti: null,
            authority_source: binding.authoritySource,
            effects: binding.effects,
          })
          insertDirectRow(planId, binding, null, null, input.digest, context.digest, claimant, intent, at, expiresAt)
          return { ok: true, kind: "executing", claim: claimOfRow(rowOf(planId)!) }
        }
        const boundExpiry = earliestBindingExpiry(binding)
        const expiresAt = boundExpiry === undefined ? at + PLAN_TTL_MS : Math.min(boundExpiry, at + PLAN_TTL_MS)
        if (expiresAt <= at || (boundExpiry !== undefined && boundExpiry <= at)) return refuse("PLAN_INVALID", "the bound authority or credential expires before execution", "Ask the host for fresh authority.")
        if (grant !== undefined) {
          if (grant.exp * 1000 <= at) return refuse("GRANT_INVALID", "the grant has expired", "Ask the host to issue a fresh single-use grant.")
          if (grant.aud !== binding.package) return refuse("GRANT_INVALID", "the grant is for another audience", "Issue a grant for the installed package.")
          if (grant.consumer !== binding.consumer) return refuse("PERMISSION_DENIED", "the grant is for another consumer", "Use the grant issued to this consumer.")
          if (grant.account !== binding.account) return refuse("ACCOUNT_MISMATCH", "the grant is for another account", "Issue the grant for the confirmed account.")
          if (grant.manifest !== binding.manifest) return refuse("GRANT_INVALID", "the grant is for another manifest", "Issue a fresh grant for the installed manifest.")
          const capability = binding.capability ?? binding.commitMethod
          if (grant.capability !== capability) return refuse("GRANT_INVALID", "the grant is for another capability", "Issue a fresh grant for this method.")
          const expectedAct = binding.action ?? capability
          if (grant.act !== expectedAct) return refuse("GRANT_INVALID", "the grant is for another action", "Issue a fresh grant for this action.")
          let digest: string
          try {
            digest = digestInput(record.input)
          } catch {
            return refuse("GRANT_INVALID", "the input cannot be canonicalised", "Use a JSON input this grant can cover.")
          }
          if (grant.digest !== digest) return refuse("GRANT_INVALID", "the grant is not for this input", "Issue a fresh grant for the exact input.")
          if (!(binding.effects.length === 1 && binding.effects[0] === "local") && grant.cfm !== true) {
            return refuse("GRANT_INVALID", "the grant carries no person's confirmation", "Ask the host to issue a fresh confirmed grant for this action.")
          }
        }
        const legacyCandidates = db
          .prepare("SELECT * FROM executions WHERE operation_id IS NULL AND authority_source IS NULL AND plan_id LIKE 'direct:%' AND state IN ('executing','uncertain','succeeded') AND input_digest = ?")
          .all(input.digest) as unknown as Row[]
        if (legacyCandidates.some((row) => matchesLegacyDirectRequest(row, binding, input.digest))) {
          return refuse(
            "PLAN_USED",
            "an earlier direct execution for this caller and request predates stable operation ids and cannot be matched safely to this operation",
            "Reconcile or inspect the earlier direct record with its original plan id; do not retry it under a new operation id.",
          )
        }
        const legacyPlanId = priorOperationId === undefined ? undefined : directPlanIdOf({ ...binding, operationId: priorOperationId })
        const expectedPlanIds = new Set<string>([planId])
        if (legacyPlanId !== undefined) expectedPlanIds.add(legacyPlanId)
        const expectedOperationIds = new Set<string>([operationId as string])
        if (priorOperationId !== undefined) expectedOperationIds.add(priorOperationId)
        const candidateClauses: string[] = []
        const candidateParams: string[] = []
        for (const expectedPlanId of expectedPlanIds) {
          candidateClauses.push("plan_id = ?")
          candidateParams.push(expectedPlanId)
        }
        for (const expectedOperationId of expectedOperationIds) {
          candidateClauses.push("operation_id = ?")
          candidateParams.push(expectedOperationId)
        }
        const candidateMap = new Map<string, Row>()
        for (const row of db.prepare(`SELECT * FROM executions WHERE ${candidateClauses.join(" OR ")}`).all(...candidateParams) as unknown as Row[]) {
          candidateMap.set(row.plan_id, row)
        }
        if (priorOperationId !== undefined) {
          const hasSuspect = db.prepare(`SELECT 1 FROM executions WHERE ${SUSPECT_INTENT_PREDICATE} LIMIT 1`).get()
          if (hasSuspect !== undefined) {
            const suspectRows = db.prepare(`SELECT * FROM executions WHERE ${SUSPECT_INTENT_PREDICATE}`).all() as unknown as Row[]
            for (const row of suspectRows) {
              if (row.intent_json === null) continue
              const recovered = rootOperationIdsTolerant(row.intent_json)
              const recoveredMatch = recovered.ids.some((held) => expectedOperationIds.has(held))
              const rootOnly = isStrictJson(row.intent_json)
              const matches =
                recoveredMatch ||
                (!rootOnly && fallbackOperationIds(row.intent_json).some((held) => expectedOperationIds.has(held)))
              if (matches) candidateMap.set(row.plan_id, row)
            }
          }
        }
        const candidates = [...candidateMap.values()]
        if (candidates.length > 1) {
          return refuse(
            "PLAN_USED",
            "earlier direct records for this operation are ambiguous and cannot be matched safely; nothing ran again",
            "Reconcile or inspect the earlier direct records with their original plan ids; do not retry this operation under a new id.",
          )
        }
        const existing = candidates[0]
        if (existing !== undefined) {
          const claimContext = contextOfNormalized(binding)
          if (!sameIdentity(existing, claimContext)) {
            return refuse("PERMISSION_DENIED", "this operation id is already bound to another authenticated caller or request identity", "Use the original caller identity, or obtain a distinct operation id for a new operation.")
          }
          const intentConsistent = directIntentMatchesRow(existing)
          const currentEvidence = intentConsistent && existing.plan_id === planId && existing.operation_id === operationId
          const legacyEvidence =
            intentConsistent &&
            priorOperationId !== undefined &&
            legacyPlanId !== undefined &&
            existing.plan_id === legacyPlanId &&
            existing.operation_id === priorOperationId
          if (!currentEvidence && !legacyEvidence) {
            return refuse(
              "PLAN_USED",
              "earlier direct records for this operation have inconsistent evidence and cannot be matched safely; nothing ran again",
              "Reconcile or inspect the earlier direct records with their original plan ids; do not retry this operation under a new id.",
            )
          }
          if (legacyEvidence && (existing.authority_source !== "plugin-local" || existing.grant_jti !== null || grant !== undefined)) {
            return refuse(
              "PLAN_USED",
              "earlier direct records for this operation have inconsistent evidence and cannot be matched safely; nothing ran again",
              "Reconcile or inspect the earlier direct records with their original plan ids; do not retry this operation under a new id.",
            )
          }
          if ((existing.authority_source ?? null) !== binding.authoritySource) {
            return refuse("PLAN_INVALID", "this operation id is already bound to another execution authority source", "Use the original authority source, or obtain a distinct operation id for a new operation.")
          }
          const existingNeedsGrant = existing.grant_jti !== null
          if (existingNeedsGrant !== (grant !== undefined)) {
            return refuse(
              "PLAN_INVALID",
              existingNeedsGrant
                ? "this operation id was recorded with a single-use grant and cannot be replayed without a fresh grant"
                : "this operation id was recorded without a single-use grant",
              "Use the original confirmation mode, or obtain a distinct operation id for a new operation.",
            )
          }
          if (digestableInput !== record.input && existing.input_digest !== input.digest && existing.owner_instance !== journalInstance) {
            // The digest key lives as long as the journal object, so an input recorded by another one cannot be compared.
            if (existing.state === "failed") {
              return refuse("PLAN_USED", `the direct operation '${binding.operationId}' already failed before anything was sent, and its writeOnly input cannot be compared in this process`, "Use a distinct authenticated operation id for a new approved operation.")
            }
            return refuse("PLAN_USED", `the direct operation '${binding.operationId}' is already ${existing.state}, and its writeOnly input cannot be compared in this process; nothing ran again`, RECONCILIATION_NEXT)
          }
          if (
            (claimContext.policyVersion ?? undefined) !== (existing.policy_version ?? undefined) ||
            (claimContext.maxCostUsdMicros ?? undefined) !== (existing.max_cost_usd_micros ?? undefined) ||
            (existing.context_digest ?? null) !== context.digest ||
            !sameJson(claimContext.authority ?? {}, parseJson(existing.authority_json)) ||
            !sameJson(claimContext.targets ?? {}, parseJson(existing.targets_json)) ||
            (claimContext.effects !== undefined && !sameJson([...claimContext.effects], JSON.parse(existing.effects_json))) ||
            existing.input_digest !== input.digest
          ) {
            return refuse("PLAN_INVALID", "this operation id is already bound to a different input, target, policy, authority or context", "Use the original approved input, context and immutable targets, or obtain a distinct operation id for a new operation.")
          }
          if (
            !renewalCompatible(existing.actor_expires_at, binding.actorExpiresAt) ||
            !renewalCompatible(existing.credential_expires_at, binding.credentialExpiresAt) ||
            !renewalCompatible(existing.authority_expires_at, binding.authorityExpiresAt)
          ) {
            return refuse("PLAN_INVALID", "this operation id's bound expiry was removed or shortened instead of renewed", "Renew each bound expiry or obtain a distinct operation id for a new operation.")
          }
          if (existing.state === "succeeded") {
            if (grant !== undefined) {
              if (existing.grant_jti === grant.jti) return refuse("GRANT_INVALID", "the grant has already been used", "Ask the host to issue a fresh single-use grant.")
              if (!insertGrant(grant, existing.plan_id, "replay", at, input.digest)) return refuse("GRANT_INVALID", "the grant has already been used", "Ask the host to issue a fresh single-use grant.")
            }
            if (existing.result_json === null) {
              return refuse("PLAN_USED", "the execution already succeeded, but its result was too large to keep for replay; nothing ran again", "Read or reconcile the result from the provider; do not repeat the change.")
            }
            return { ok: true, kind: "replayed", planId: existing.plan_id, result: storedResultOf(existing) }
          }
          if (existing.state === "uncertain") {
            return refuse("PLAN_USED", `the direct operation '${binding.operationId}' has an uncertain outcome; do not retry or replace it automatically`, RECONCILIATION_NEXT)
          }
          if (existing.state === "failed") {
            return refuse("PLAN_USED", `the direct operation '${binding.operationId}' already failed`, "Use a distinct authenticated operation id for a new approved operation.")
          }
          if (existing.state === "executing") {
            const what =
              existing.dispatched === 1
                ? `the direct operation '${binding.operationId}' was dispatched and its outcome is not yet confirmed; do not retry or replace it automatically`
                : `the direct operation '${binding.operationId}' is already executing; do not retry or replace it automatically`
            return refuse("PLAN_USED", what, RECONCILIATION_NEXT)
          }
          return refuse("PLAN_USED", `the direct operation '${binding.operationId}' is already ${existing.state}; do not retry it automatically`, RECONCILIATION_NEXT)
        }
        if (grant !== undefined) {
          if (!insertGrant(grant, planId, "direct", at, input.digest)) return refuse("GRANT_INVALID", "the grant has already been used", "Ask the host to issue a fresh single-use grant.")
        }
        const claimant = randomUUID()
        const intent = canonicalJson({
          at,
          operation_id: binding.operationId,
          method: binding.commitMethod,
          capability: binding.capability ?? `${binding.plugin ?? ""}.${binding.commitMethod}`,
          action: binding.action ?? null,
          input_digest: input.digest,
          context_digest: context.digest,
          grant_jti: grant?.jti ?? null,
          authority_source: binding.authoritySource,
          effects: binding.effects,
        })
        insertDirectRow(planId, binding, binding.operationId, grant?.jti ?? null, input.digest, context.digest, claimant, intent, at, expiresAt)
        return { ok: true, kind: "executing", claim: claimOfRow(rowOf(planId)!, grant?.jti) }
      })
    },
    consumeGrant(claims: GrantClaims): boolean {
      return transaction(() => {
        const at = now()
        if (!Number.isFinite(claims.exp) || claims.exp * 1000 <= at) return false
        return insertGrant(claims, null, "grant", at)
      })
    },
    recover(recoveryOptions = {}) {
      const only = recoveryOptions.planId
      const outcome = transaction(() => {
        const at = recoveryOptions.now ?? now()
        const rows = (only === undefined ? db.prepare("SELECT * FROM executions WHERE state IN ('planned','reserved','executing')").all() : db.prepare("SELECT * FROM executions WHERE plan_id = ?").all(only)) as unknown as Row[]
        let expired = 0
        let reservationsFenced = 0
        let nonDispatchFailed = 0
        let uncertain = 0
        for (const row of rows) {
          // Never fence a record owned by a process that is still alive, this process included. Only a genuinely
          // gone owner (or a legacy row without owner identity) is recovered.
          if (row.owner_pid !== null && processIsAlive(row.owner_pid, row.owner_start)) continue
          if (row.state === "planned") {
            if (row.expires_at <= at) {
              markFailed(row, at, { code: "PLAN_INVALID", what: "the plan expired before it was committed" })
              expired += 1
            }
          } else if (row.state === "reserved") {
            markFailed(row, at, { code: "PLAN_INVALID", what: "a stale reservation was fenced before dispatch" })
            reservationsFenced += 1
          } else if (row.state === "executing") {
            if (row.dispatched === 0) {
              markFailed(row, at, { code: "PLAN_INVALID", what: "a consumed approval was fenced with proven non-dispatch" })
              nonDispatchFailed += 1
            } else {
              markUncertain(row, at, { code: "PLAN_INVALID", what: "the dispatch outcome is unknown after restart" })
              uncertain += 1
            }
          }
        }
        return { expired, reservationsFenced, nonDispatchFailed, uncertain }
      })
      if (outcome.expired + outcome.reservationsFenced + outcome.nonDispatchFailed + outcome.uncertain > 0) checkpointTruncate()
      return outcome
    },
    status(planId: string, context: ExecutionClaimContext): ExecutionStatusOutcome {
      let removedContent = false
      const outcome = transaction((): ExecutionStatusOutcome => {
        const at = now()
        const row = rowOf(planId)
        if (row === undefined) return refuse("PLAN_INVALID", `there is no execution '${planId}'`, "Check the planId; an unknown or evicted plan is never executable.")
        if (typeof context.consumer !== "string" || context.consumer !== row.consumer || typeof context.account !== "string" || context.account !== row.account || (context.credential ?? undefined) !== (row.credential ?? undefined)) {
          return refuse("PERMISSION_DENIED", "this principal, consumer or account may not read this execution", "Use the principal that started the execution.")
        }
        if (!sameIdentity(row, context)) return refuse("PERMISSION_DENIED", "this principal, consumer or account may not read this execution", "Use the principal that started the execution.")
        if (row.state === "planned" && row.expires_at <= at) {
          markFailed(row, at, { code: "PLAN_INVALID", what: "the plan expired before it was committed" })
          removedContent = true
        } else if (row.state === "reserved" && row.expires_at <= at) {
          markFailed(row, at, { code: "PLAN_INVALID", what: "the stale reservation expired before dispatch" })
          removedContent = true
        }
        const current = rowOf(planId)!
        const restricted = context.revoked === true || !sameAuthority(current, context) || bindingExpired(current, at)
        const failureInfo = failureOfRow(current)
        return {
          ok: true as const,
          status: {
            planId: current.plan_id,
            state: current.state,
            account: current.account,
            ...(current.action === null ? {} : { action: current.action }),
            ...(current.capability === null ? {} : { capability: current.capability }),
            consumer: current.consumer,
            effects: JSON.parse(current.effects_json) as ExecutionEffect[],
            ...(current.authority_source === null ? {} : { authoritySource: current.authority_source as ExecutionAuthoritySource }),
            ...(restricted || current.result_json === null ? {} : { result: storedResultOf(current) }),
            ...(failureInfo === undefined ? {} : { failure: failureInfo }),
            restricted,
            expiresAt: current.expires_at,
            ...(current.actor_expires_at === null ? {} : { actorExpiresAt: current.actor_expires_at }),
            ...(current.credential_expires_at === null ? {} : { credentialExpiresAt: current.credential_expires_at }),
            ...(current.authority_expires_at === null ? {} : { authorityExpiresAt: current.authority_expires_at }),
            createdAt: current.created_at,
            updatedAt: current.updated_at,
          },
        }
      })
      if (removedContent) checkpointTruncate()
      return outcome
    },
    prune(pruneOptions = {}) {
      const pruned = transaction(() => pruneAt(pruneOptions.now ?? now()))
      if (pruned.records > 0 || pruned.grants > 0 || pruned.cleared > 0) checkpointTruncate()
      return { records: pruned.records, grants: pruned.grants }
    },
    close(): void {
      checkpointTruncate()
      try {
        db.close()
      } catch {
        // Closing an already closed journal is harmless to a disposer.
      }
    },
  }
  return journal
}
