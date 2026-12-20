/**
 * The shapes a sign-in client reads from OpenCode's `/api/integration` routes, and the reasons a sign-in stops.
 *
 * OpenCode owns sign-in: a plugin registers its methods, OpenCode runs an attempt and stores the credential. This module
 * only carries the client's view of that protocol, so no declaration of a plugin changes.
 */
/** One field of an OpenCode sign-in form. The fields are OpenCode's, passed through as it sends them. */
export interface SignInField {
    readonly key: string;
    readonly type: string;
    readonly title?: string;
    readonly description?: string;
    readonly required?: boolean;
    readonly hidden?: boolean;
    readonly default?: unknown;
    readonly placeholder?: string;
    readonly options?: readonly {
        readonly value: string;
        readonly label: string;
        readonly description?: string;
    }[];
    readonly when?: readonly {
        readonly key: string;
        readonly op: "eq" | "neq";
        readonly value: string | number | boolean;
    }[];
    readonly [key: string]: unknown;
}
/**
 * One way to sign in that a person may choose.
 *
 * Only `oauth` and `key` are ways a person completes. OpenCode's `env`, `command` and `external` methods are dropped by
 * the client: `env` reads the engine's environment, and `command` and `external` are not a person's sign-in.
 */
export interface SignInMethod {
    /** The OAuth method id, or `key` for the integration's key method. */
    readonly id: string;
    readonly type: "oauth" | "key";
    readonly label: string;
    readonly form: readonly SignInField[];
}
/** A started OAuth attempt, as OpenCode answered it. */
export interface SignInAttempt {
    readonly integration: string;
    readonly attemptID: string;
    /** The page the person opens. */
    readonly url: string;
    /** OpenCode's or the provider's instructions, as text. */
    readonly instructions: string;
    readonly mode: "auto" | "code";
    /** An `auto` attempt also accepts the redirect URL pasted from a browser that cannot reach the loopback listener. */
    readonly paste: boolean;
    readonly createdAt: number;
    readonly expiresAt: number;
    /** The device code in the instructions or the page's `user_code`, when there is one. */
    readonly deviceCode?: string;
}
/** What starts a sign-in. */
export interface SignInStartRequest {
    readonly integration: string;
    readonly method: SignInMethod;
    /** The answers to the method's form fields. */
    readonly answer?: Readonly<Record<string, unknown>>;
    /** A key method's key. */
    readonly key?: string;
    /** A label for the credential OpenCode stores. */
    readonly label?: string;
    readonly signal?: AbortSignal;
}
/** A key is stored at once; an OAuth method has an attempt to finish. */
export type SignInStart = {
    readonly status: "complete";
} | {
    readonly status: "pending";
    readonly attempt: SignInAttempt;
};
/** Why a sign-in did not finish. */
export declare const SIGN_IN_REASONS: readonly ["NEEDS_SIGN_IN", "expired", "refused", "cancelled"];
export type SignInReason = (typeof SIGN_IN_REASONS)[number];
/** A sign-in that did not start or finish. The text is safe to show: one line, never a credential. */
export interface SignInFailure {
    readonly ok: false;
    readonly reason: SignInReason;
    /** `NEEDS_SIGN_IN: What happened. Next step: …`, or the reason in the same form. */
    readonly message: string;
    /** What to do next, one sentence. */
    readonly next: string;
}
/** A sign-in call's answer. */
export type SignInResult<T> = {
    readonly ok: true;
    readonly value: T;
} | SignInFailure;
/** How a client reaches one OpenCode server. */
export interface SignInOptions {
    /** The server's base URL, such as `http://127.0.0.1:4096`. */
    readonly url: string;
    /** The folder whose engine answers, sent as `location[directory]`. */
    readonly directory?: string;
    /** The fetch to use. Default: the global `fetch`. */
    readonly fetch?: typeof fetch;
    /** How often `wait` asks for an attempt's status. Default: 500 ms. */
    readonly intervalMs?: number;
    /** The clock, in epoch milliseconds. Default: `Date.now`. */
    readonly now?: () => number;
    /** How `wait` pauses between status reads. Default: a timer. */
    readonly sleep?: (ms: number) => Promise<void>;
    /** Optional W3C traceparent propagated onto OpenCode requests. */
    readonly traceparent?: string | undefined;
    /** Optional W3C tracestate carried alongside `traceparent`. */
    readonly tracestate?: string | undefined;
}
/** Options for one wait or submit. */
export interface SignInWaitOptions {
    readonly signal?: AbortSignal;
}
/**
 * One sign-in client over OpenCode's `/api/integration` routes.
 *
 * The five calls are `methods`, `start`, `wait`, `submit` and `cancel`. Every call answers a value; none throws for a
 * refused or malformed answer.
 */
export interface SignInClient {
    /** The integration's methods, main first and key last. `env`, `command` and `external` are never included. */
    methods(integration: string, options?: {
        readonly signal?: AbortSignal;
    }): Promise<SignInResult<readonly SignInMethod[]>>;
    /** Start an OAuth attempt, or store a key. */
    start(request: SignInStartRequest): Promise<SignInResult<SignInStart>>;
    /** Poll an attempt's status until it completes, is refused, expires, or the caller aborts. */
    wait(attempt: SignInAttempt, options?: SignInWaitOptions): Promise<SignInResult<"complete">>;
    /** Submit a code, or the redirect URL an `auto` attempt with `paste` accepts, then wait for its status. */
    submit(attempt: SignInAttempt, code: string, options?: SignInWaitOptions): Promise<SignInResult<"complete">>;
    /** Cancel a pending attempt. An attempt OpenCode has already forgotten is cancelled too. */
    cancel(attempt: SignInAttempt, options?: {
        readonly signal?: AbortSignal;
    }): Promise<SignInResult<undefined>>;
}
