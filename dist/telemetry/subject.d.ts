/** Plain sender subject attribute kinds carried on the wire before collector pseudonymisation. */
export declare const SUBJECT_KINDS: readonly ["tenant", "acct", "org", "host", "agent", "session", "turn", "call", "routine", "device"];
export type SubjectKind = (typeof SUBJECT_KINDS)[number];
/** All pseudonym kinds a brick catalogue or collector may key. */
export declare const PSEUDONYM_KINDS: readonly ["tenant", "acct", "org", "host", "agent", "session", "turn", "call", "routine", "device", "ip", "ref"];
export type PseudonymKind = (typeof PSEUDONYM_KINDS)[number];
/** Plain subject ids a plugin or service attaches before collector pseudonymisation. */
export type TelemetrySubject = {
    readonly [K in SubjectKind]?: string | undefined;
};
/** A parsed W3C `traceparent`. */
export interface TraceContext {
    readonly traceparent: string;
    readonly traceId: string;
    readonly spanId: string;
    readonly flags: number;
}
/** True when `value` is a valid W3C `traceparent` with non-zero ids and version not `ff`. */
export declare function isTraceparent(value: unknown): value is string;
/** True when `value` is a non-empty valid W3C `tracestate` header string (printable ASCII, at most 512 bytes). */
export declare function isTracestate(value: unknown): value is string;
/** Parse a `traceparent` into its components, or throw a `TypeError`. */
export declare function parseTraceparent(value: string): TraceContext;
/** Format a W3C `traceparent` from `traceId`, `spanId` and `flags`. */
export declare function formatTraceparent(traceId: string, spanId: string, flags: number): string;
/** The trace id of a valid `traceparent`, or undefined when invalid. */
export declare function traceIdOf(traceparent: string): string | undefined;
/** Mint a fresh root W3C `traceparent` (`00-<32hex>-<16hex>-01`). */
export declare function startTraceparent(): string;
/** Continue a valid W3C `traceparent` with a fresh child span id, preserving trace id and flags. */
export declare function continueTraceparent(parent: string): string;
/** Header map for a trace context (`traceparent` and optional `tracestate`); empty if `traceparent` is missing or invalid. */
export declare function traceHeaders(trace: {
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
}): Record<string, string>;
/** Strip first-party trace and correlation headers before calling an external service (decision 0053 §§12, 16). */
export declare function stripTraceHeaders(headers?: ConstructorParameters<typeof Headers>[0]): Headers;
/** Options for `createBrickFetch`. */
export interface BrickFetchOptions {
    /** Exact allowed first-party origins (such as `https://memory.example.test`). */
    readonly brickOrigins?: readonly string[] | undefined;
    /** Allowed first-party hostnames or `*.domain` wildcards. */
    readonly brickHosts?: readonly string[] | undefined;
    /** Underlying fetch implementation (default `globalThis.fetch`). */
    readonly fetch?: typeof fetch | undefined;
}
/**
 * Wrap `fetch` so first-party brick calls carry `traceparent`/`tracestate` and calls to any external service strip
 * `traceparent`, `tracestate`, `baggage` and `x-request-id` (decision 0053 §§12, 16).
 */
export declare function createBrickFetch(trace: {
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
}, options?: BrickFetchOptions): typeof fetch;
