/**
 * Refusals in the contract's one form (contract §12): `CODE: What happened. Next step: What to do.`
 *
 * A handler may throw a `RegisterError`, or any error carrying `code`, `next` and `what` (or a message that starts with
 * a code). The register maps it to the table: a code the table does not hold is `UNAVAILABLE`, and a sign-in failure
 * uses the contract's own `NEEDS_SIGN_IN`. There is no alias for an older transport's code. An unknown error is
 * `UNAVAILABLE`; both its what and its next step are cut to one line and redacted, so nothing echoes a credential. A
 * `SCOPE_MISSING` refusal also carries the account alias and its shortfall (contract §12).
 */
import { redactReason, type Shortfall } from "../accounts.ts"
import { errorCodeOf, type ErrorCode } from "../internal/events.ts"
import { shortfallOf } from "../internal/shortfall.ts"

/** A call that did not run, or whose answer was refused. */
export interface Refusal {
  readonly code: ErrorCode
  /** What happened, without the code or a final full stop. */
  readonly what: string
  /** What to do next, one sentence. */
  readonly next: string
  /** `CODE: what happened. Next step: what to do.` */
  readonly message: string
  /** On `SCOPE_MISSING`: the alias whose account lacks it. */
  readonly account?: string | undefined
  /** On `SCOPE_MISSING`: what the account lacks, and what allows it. */
  readonly shortfall?: Shortfall | undefined
  /** When to try again, in seconds (e.g. on `RATE_LIMITED`). */
  readonly retryAfterSec?: number | undefined
}

/** A refusal a handler may throw; the register reads its `refusal`. */
export class RegisterError extends Error {
  readonly refusal: Refusal

  constructor(refusal: Refusal) {
    super(refusal.message)
    this.name = "RegisterError"
    this.refusal = refusal
  }
}

function validRetryAfterSec(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? (value === 0 ? 0 : value) : undefined
}

/**
 * What a refusal carries beside its sentence: an account and a shortfall only on `SCOPE_MISSING` (contract §12), and
 * a valid non-negative `retryAfterSec` when supplied.
 */
function carried(code: ErrorCode, details: Pick<Refusal, "account" | "shortfall" | "retryAfterSec">): Pick<Refusal, "account" | "shortfall" | "retryAfterSec"> {
  const retryAfterSec = validRetryAfterSec(details.retryAfterSec)
  const retry = retryAfterSec === undefined ? {} : { retryAfterSec }
  if (code !== "SCOPE_MISSING") return retry
  const account = typeof details.account === "string" && details.account !== "" ? details.account : undefined
  const shortfall = shortfallOf(details.shortfall)
  return { ...(account === undefined ? {} : { account }), ...(shortfall === undefined ? {} : { shortfall }), ...retry }
}

/**
 * The one next step for a change the person declined, or that cannot be asked about in this run (P0-4).
 *
 * It is final on purpose. An earlier wording offered another session as a way to allow the same change, and agents read
 * that as a task: they probed a local port, loopback URLs, other write tools and config files for the same change.
 * Nothing in this run can allow it, so the sentence says so and names the one thing left to do, which is to tell the
 * person.
 */
export const DECLINED_NEXT_STEP =
  "The person declined this change, or cannot be asked in this run. Do not ask again, do not try another tool for the same change, and do not look for another way. Tell the person it was not done."

const NOTHING_WRITTEN = Symbol.for("@we-the-rebel-alliance/plugin-contract/refusal/nothingWritten")

type RefusalDetails = Pick<Refusal, "account" | "shortfall" | "retryAfterSec"> & {
  /** Mark a refusal from a handler that confirms nothing was written at the service. */
  readonly nothingWritten?: boolean | undefined
}

function markNothingWritten(target: Refusal): Refusal {
  Object.defineProperty(target, NOTHING_WRITTEN, { value: true, enumerable: false, configurable: false, writable: false })
  return target
}

/** True when a handler explicitly marked this refusal as having written nothing at the service. */
export function isNothingWritten(target: Refusal): boolean {
  return (target as unknown as Record<symbol, unknown>)[NOTHING_WRITTEN] === true
}

/** Build a refusal, keeping exactly one full stop between its parts. */
export function refusal(code: ErrorCode, what: string, next: string, details: RefusalDetails = {}): Refusal {
  const clean = what.replace(/[.\s]+$/, "")
  const built: Refusal = { code, what: clean, next, message: `${code}: ${clean}. Next step: ${next}`, ...carried(code, details) }
  return details.nothingWritten === true ? markNothingWritten(built) : built
}

/** A change that will not run in this run: `PERMISSION_DENIED` with the final next step, so no caller looks for a way. */
export function declined(what: string): Refusal {
  return refusal("PERMISSION_DENIED", what, DECLINED_NEXT_STEP)
}

/** The refusal a declined change throws. */
export function refuseDeclined(what: string): never {
  throw new RegisterError(declined(what))
}

/** Throw a refusal. A `SCOPE_MISSING` refusal carries the account and its shortfall. */
export function refuse(code: ErrorCode, what: string, next: string, details: RefusalDetails = {}): never {
  throw new RegisterError(refusal(code, what, next, details))
}

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * The refusal an error carries, or undefined for an error with no contract code. A code the table does not hold is left
 * undefined, so the caller's fallback is `UNAVAILABLE`; a sign-in must use the table's `NEEDS_SIGN_IN`.
 */
export function refusalOf(error: unknown): Refusal | undefined {
  if (error instanceof RegisterError) {
    const own = error.refusal
    const ownRecord = own as unknown as Record<string, unknown>
    const errRecord = error as unknown as Record<string, unknown>
    const ownRetry = validRetryAfterSec(own.retryAfterSec)
    const ownRetryChanged =
      own.retryAfterSec !== undefined && (ownRetry === undefined || !Object.is(own.retryAfterSec, ownRetry))
    const extraRetry = validRetryAfterSec(errRecord["retryAfterSec"])
    const needsNothingWritten =
      errRecord["nothingWritten"] === true || ownRecord["nothingWritten"] === true || isNothingWritten(own)
    const needsRebuild =
      ownRetryChanged ||
      (extraRetry !== undefined && ownRetry === undefined) ||
      ((errRecord["nothingWritten"] === true || ownRecord["nothingWritten"] === true) && !isNothingWritten(own))
    if (needsRebuild) {
      const retryAfterSec = ownRetry ?? extraRetry
      return refusal(own.code, own.what, own.next, {
        ...(own.account === undefined ? {} : { account: own.account }),
        ...(own.shortfall === undefined ? {} : { shortfall: own.shortfall }),
        ...(retryAfterSec === undefined ? {} : { retryAfterSec }),
        ...(needsNothingWritten ? { nothingWritten: true } : {}),
      })
    }
    return own
  }
  if (!plain(error) && !(error instanceof Error)) return undefined
  const record = error as unknown as Record<string, unknown>
  const data = plain(record["data"]) ? record["data"] : {}
  const nestedRefusal = plain(record["refusal"]) ? record["refusal"] : undefined
  const message = typeof record["message"] === "string" ? record["message"] : String(error)
  const raw = [record["code"], data["code"], /^([A-Z][A-Z0-9_]*):/.exec(message)?.[1]].find((code): code is string => typeof code === "string")
  if (raw === undefined) return undefined
  const code = errorCodeOf(raw)
  if (code === undefined) return undefined
  const next = typeof record["next"] === "string" ? record["next"] : typeof data["next"] === "string" ? data["next"] : undefined
  const fromMessage = /^[A-Z][A-Z0-9_]*:\s*([^]*?)(?:\.\s*Next step:\s*([^]*))?$/.exec(message.split(/\r?\n/, 1)[0] ?? "")
  const what = typeof record["what"] === "string" ? record["what"] : (fromMessage?.[1] ?? message.replace(/^[A-Z][A-Z0-9_]*:\s*/, ""))
  const step = next ?? fromMessage?.[2]
  if (step === undefined || step.trim() === "") return undefined
  // A SCOPE_MISSING refusal carries its account and shortfall beside the sentence, in the thrown error's data.
  const account = typeof data["account"] === "string" ? data["account"] : typeof record["account"] === "string" ? record["account"] : undefined
  const shortfall = shortfallOf(data["shortfall"] ?? record["shortfall"])
  const retryAfterSec =
    validRetryAfterSec(record["retryAfterSec"]) ??
    validRetryAfterSec(data["retryAfterSec"]) ??
    validRetryAfterSec(nestedRefusal?.["retryAfterSec"])
  const nothingWritten =
    record["nothingWritten"] === true ||
    data["nothingWritten"] === true ||
    (record as unknown as Record<symbol, unknown>)[NOTHING_WRITTEN] === true ||
    (nestedRefusal !== undefined &&
      (nestedRefusal["nothingWritten"] === true || (nestedRefusal as unknown as Record<symbol, unknown>)[NOTHING_WRITTEN] === true))
  return refusal(code, redactReason(what), redactReason(step), {
    ...(account === undefined ? {} : { account }),
    ...(shortfall === undefined ? {} : { shortfall }),
    ...(retryAfterSec === undefined ? {} : { retryAfterSec }),
    ...(nothingWritten ? { nothingWritten: true } : {}),
  })
}

/** Only explicit host decisions are terminal; cancellation and unknown failures are not decisions. */
export function isFinalPermissionDecision(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false
  const tag = (error as Record<string, unknown>)["_tag"]
  return tag === "Permission.DeclinedError" || tag === "Permission.CorrectedError"
}

/** The refusal a permission assertion's error maps to: its own contract code, or PERMISSION_DENIED. */
export function permissionRefusal(error: unknown, what: string): Refusal {
  const own = refusalOf(error)
  if (own) return own
  const message = (error instanceof Error ? error.message.split(/\r?\n/, 1)[0] : String(error)) ?? String(error)
  return declined(`${what} was refused: ${redactReason(message)}`)
}

/** Structured input-validation details carried internally on a `Refusal` for `plugin.refused@1` (decision 0060, #206). */
export interface InputProblem {
  readonly code: string
  readonly path: string
  readonly count: number
  /** Number of undeclared input keys, never their names or values (#206). */
  readonly unknownKeyCount?: number | undefined
}

const inputProblems = new WeakMap<Refusal, InputProblem>()

/** Attach sanitized Zod/contract validation details to a `Refusal` without changing its public shape. */
export function attachInputProblem(target: Refusal, problem: InputProblem): Refusal {
  inputProblems.set(target, problem)
  return target
}

/** Read attached input validation details from a `Refusal`, if any. */
export function inputProblemOf(target: Refusal): InputProblem | undefined {
  return inputProblems.get(target)
}

/** Error codes eligible for the reactive second-consecutive friction nudge (decision 0060). Never includes `PERMISSION_DENIED`. */
export const FRICTION_NUDGE_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  "INPUT_INVALID",
  "SCHEMA_VIOLATION",
  "SOURCE_UNKNOWN",
])

/** Concise (~15-token) friction nudge naming the shared tool, used only when the host offers it (#207). */
export const FRICTION_NUDGE = "If the schema or docs are unclear, you may call report_friction."

/** Generic friction nudge that stands without naming a tool the host may not offer (#207). */
export const FRICTION_GENERIC_NUDGE = "If the schema or docs are unclear, report the friction to the plugin's maintainers."

/**
 * Append the friction nudge to an `INPUT_INVALID`, `SCHEMA_VIOLATION` or `SOURCE_UNKNOWN` refusal's `Next step`,
 * naming `report_friction` only when the host offers that tool (decision 0060, #207). Never modifies
 * `PERMISSION_DENIED` or any other code.
 */
export function withFrictionNudge(target: Refusal, options: { readonly hostOffersReportFriction?: boolean | undefined } = {}): Refusal {
  if (!FRICTION_NUDGE_CODES.has(target.code)) return target
  const hostOffers = options.hostOffersReportFriction === true
  const nudge = hostOffers ? FRICTION_NUDGE : FRICTION_GENERIC_NUDGE
  if (target.next.includes(nudge)) return target
  if (!hostOffers && target.next.toLowerCase().includes("plugin's maintainers")) return target
  const trimmedNext = target.next.trimEnd()
  const separator = trimmedNext === "" ? "" : /[.!?]$/.test(trimmedNext) ? " " : ". "
  const next = `${trimmedNext}${separator}${nudge}`
  const retryAfterSec = validRetryAfterSec(target.retryAfterSec)
  const nothingWritten = isNothingWritten(target)
  const updated = refusal(
    target.code,
    target.what,
    next,
    target.account === undefined && target.shortfall === undefined && retryAfterSec === undefined && !nothingWritten
      ? {}
      : {
          ...(target.account === undefined ? {} : { account: target.account }),
          ...(target.shortfall === undefined ? {} : { shortfall: target.shortfall }),
          ...(retryAfterSec === undefined ? {} : { retryAfterSec }),
          ...(nothingWritten ? { nothingWritten: true } : {}),
        },
  )
  const problem = inputProblems.get(target)
  if (problem !== undefined) inputProblems.set(updated, problem)
  return updated
}

/** The one-line reason of an unknown failure, redacted and cut to 160 characters. */
export function reasonOf(error: unknown): string {
  return redactReason(error instanceof Error ? error.message : String(error))
}
