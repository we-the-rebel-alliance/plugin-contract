/**
 * Refusals in the contract's one form (contract §12): `CODE: What happened. Next step: What to do.`
 *
 * A handler may throw a `RegisterError`, or any error carrying `code`, `next` and `what` (or a message that starts with
 * a code). The register maps it to the table: a code the table does not hold is `UNAVAILABLE`, and a sign-in failure
 * uses the contract's own `NEEDS_SIGN_IN`. There is no alias for an older transport's code. An unknown error is
 * `UNAVAILABLE`; both its what and its next step are cut to one line and redacted, so nothing echoes a credential. A
 * `SCOPE_MISSING` refusal also carries the account alias and its shortfall (contract §12).
 */
import { type Shortfall } from "../accounts.js";
import { type ErrorCode } from "../internal/events.js";
/** A call that did not run, or whose answer was refused. */
export interface Refusal {
    readonly code: ErrorCode;
    /** What happened, without the code or a final full stop. */
    readonly what: string;
    /** What to do next, one sentence. */
    readonly next: string;
    /** `CODE: what happened. Next step: what to do.` */
    readonly message: string;
    /** On `SCOPE_MISSING`: the alias whose account lacks it. */
    readonly account?: string | undefined;
    /** On `SCOPE_MISSING`: what the account lacks, and what allows it. */
    readonly shortfall?: Shortfall | undefined;
    /** When to try again, in seconds (e.g. on `RATE_LIMITED`). */
    readonly retryAfterSec?: number | undefined;
}
/** A refusal a handler may throw; the register reads its `refusal`. */
export declare class RegisterError extends Error {
    readonly refusal: Refusal;
    constructor(refusal: Refusal);
}
/**
 * The one next step for a change the person declined, or that cannot be asked about in this run (P0-4).
 *
 * It is final on purpose. An earlier wording offered another session as a way to allow the same change, and agents read
 * that as a task: they probed a local port, loopback URLs, other write tools and config files for the same change.
 * Nothing in this run can allow it, so the sentence says so and names the one thing left to do, which is to tell the
 * person.
 */
export declare const DECLINED_NEXT_STEP = "The person declined this change, or cannot be asked in this run. Do not ask again, do not try another tool for the same change, and do not look for another way. Tell the person it was not done.";
type RefusalDetails = Pick<Refusal, "account" | "shortfall" | "retryAfterSec"> & {
    /** Mark a refusal from a handler that confirms nothing was written at the service. */
    readonly nothingWritten?: boolean | undefined;
};
/** True when a handler explicitly marked this refusal as having written nothing at the service. */
export declare function isNothingWritten(target: Refusal): boolean;
/** Build a refusal, keeping exactly one full stop between its parts. */
export declare function refusal(code: ErrorCode, what: string, next: string, details?: RefusalDetails): Refusal;
/** A change that will not run in this run: `PERMISSION_DENIED` with the final next step, so no caller looks for a way. */
export declare function declined(what: string): Refusal;
/** The refusal a declined change throws. */
export declare function refuseDeclined(what: string): never;
/** Throw a refusal. A `SCOPE_MISSING` refusal carries the account and its shortfall. */
export declare function refuse(code: ErrorCode, what: string, next: string, details?: RefusalDetails): never;
/**
 * The refusal an error carries, or undefined for an error with no contract code. A code the table does not hold is left
 * undefined, so the caller's fallback is `UNAVAILABLE`; a sign-in must use the table's `NEEDS_SIGN_IN`.
 */
export declare function refusalOf(error: unknown): Refusal | undefined;
/**
 * True when a permission gate rejection is an explicit human decline (`Permission.DeclinedError` or
 * `Permission.CorrectedError`), optionally wrapped inside bounded, cycle-safe `Tool.Error` or untagged
 * `error`/`cause` wrappers. Authoritative non-decline tags, cancellations, interruptions and structured
 * policy/contract codes always win over incidental nested data. Never inspects message strings.
 */
export declare function isExplicitHumanDecline(error: unknown): boolean;
/** A correction is free text. Never parse it as a contract error or copy it to the journal. */
export declare function humanDecline(error: unknown, what: string): Refusal | undefined;
/** The refusal for a permission error other than a confirmed human decision. */
export declare function permissionRefusal(error: unknown, what: string): Refusal;
/** Structured input-validation details carried internally on a `Refusal` for `plugin.refused@1` (decision 0060, #206). */
export interface InputProblem {
    readonly code: string;
    readonly path: string;
    readonly count: number;
    /** Number of undeclared input keys, never their names or values (#206). */
    readonly unknownKeyCount?: number | undefined;
}
/** Attach sanitized Zod/contract validation details to a `Refusal` without changing its public shape. */
export declare function attachInputProblem(target: Refusal, problem: InputProblem): Refusal;
/** Read attached input validation details from a `Refusal`, if any. */
export declare function inputProblemOf(target: Refusal): InputProblem | undefined;
/** Concise (~15-token) friction nudge naming the shared tool, used only when the host offers it (#207). */
export declare const FRICTION_NUDGE = "If the schema or docs are unclear, you may call report_friction.";
/** Generic friction nudge that stands without naming a tool the host may not offer (#207). */
export declare const FRICTION_GENERIC_NUDGE = "If the schema or docs are unclear, report the friction to the plugin's maintainers.";
/**
 * Append the friction nudge to an `INPUT_INVALID` refusal's `Next step`, naming `report_friction` only when the host
 * offers that tool (#207). Never modifies `PERMISSION_DENIED` or any other code.
 */
export declare function withFrictionNudge(target: Refusal, options?: {
    readonly hostOffersReportFriction?: boolean | undefined;
}): Refusal;
/** The one-line reason of an unknown failure, redacted and cut to 160 characters. */
export declare function reasonOf(error: unknown): string;
export {};
