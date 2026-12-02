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
}
/** A refusal a handler may throw; the register reads its `refusal`. */
export declare class RegisterError extends Error {
    readonly refusal: Refusal;
    constructor(refusal: Refusal);
}
/** Build a refusal, keeping exactly one full stop between its parts. */
export declare function refusal(code: ErrorCode, what: string, next: string, details?: Pick<Refusal, "account" | "shortfall">): Refusal;
/** Throw a refusal. A `SCOPE_MISSING` refusal carries the account and its shortfall. */
export declare function refuse(code: ErrorCode, what: string, next: string, details?: Pick<Refusal, "account" | "shortfall">): never;
/**
 * The refusal an error carries, or undefined for an error with no contract code. A code the table does not hold is left
 * undefined, so the caller's fallback is `UNAVAILABLE`; a sign-in must use the table's `NEEDS_SIGN_IN`.
 */
export declare function refusalOf(error: unknown): Refusal | undefined;
/** The refusal a permission assertion's error maps to: its own contract code, or PERMISSION_DENIED. */
export declare function permissionRefusal(error: unknown, what: string): Refusal;
/** The one-line reason of an unknown failure, redacted and cut to 160 characters. */
export declare function reasonOf(error: unknown): string;
