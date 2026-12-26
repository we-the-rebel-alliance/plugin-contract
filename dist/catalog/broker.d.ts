import { type ReadHost, type ReadOutcome, type ReadRequest } from "../read.js";
import type { ReadPolicyPlan, ReadPolicySelection } from "../read-policy.js";
/** One read, as a consumer asks a host's broker for it. */
export interface BrokerRequest {
    /** The installed package the consumer read its manifest from. */
    readonly package: string;
    /** The installed package's version. */
    readonly version: string;
    /** The manifest hash the consumer consented under; a broker whose own copy differs refuses with PERMISSION_DENIED. */
    readonly manifestHash: string;
    /** Who reads, such as `notes`: the broker's grant key and its audit line. */
    readonly consumer: string;
    readonly source: string;
    readonly account: string;
    /** The fixed source input that selects the source, from the resolved policy plan. */
    readonly sourceInput?: Readonly<Record<string, unknown>>;
    /** The active grant id; the host broker resolves and rechecks its current revision itself. */
    readonly grantId: string;
    /** The canonical resolved grant/request selection. */
    readonly selection: ReadPolicySelection;
    /** The cache partition key; the broker must echo it on a cache hit. */
    readonly cacheKey: string;
    /** Exact paid invocation id so the broker can associate its dispatch and measured usage; absent on free reads. */
    readonly invocationId?: string;
    /** An events read. `since` is the resolved ISO time, never a raw relative input. */
    readonly cursor?: string;
    readonly since?: string;
    readonly limit?: number;
    readonly thumbnails?: true;
    /** A snapshot read: the resolved canonical params. */
    readonly params?: Readonly<Record<string, unknown>>;
    /** The selected paths, included in the cache partition. */
    readonly pick?: readonly string[];
}
/** A broker's answer. */
export type BrokerAnswer = {
    readonly offered: false;
} | {
    readonly offered: true;
    readonly ok: true;
    readonly value: unknown;
    readonly asOf?: string;
    readonly cached?: boolean;
    readonly cacheKey?: string;
} | {
    readonly offered: true;
    readonly ok: false;
    readonly code: string;
    readonly message: string;
    readonly next?: string;
    readonly retryAfterSec?: number;
};
/** How a consumer reaches a host's broker: one call, through a channel it trusts. */
export type BrokerTransport = (request: BrokerRequest, signal?: AbortSignal) => Promise<BrokerAnswer>;
/** A read's outcome, and how it was made. */
export type ReaderOutcome = ReadOutcome & {
    /** "broker" when the host's broker answered, "embedded" when the read ran here. */
    readonly via: "broker" | "embedded";
    /** True when the broker served the answer from its cache. */
    readonly cached?: boolean;
};
/** A consumer's reader. */
export interface SourceReader {
    read(request: ReadRequest): Promise<ReaderOutcome>;
}
/**
 * The request a broker receives for a consumer's read. Every resolved value comes from the policy plan: canonical
 * selection, resolved params, resolved since time, thumbnails, pick and the cache partition key. It never carries the
 * manifest, the grant or raw client values.
 */
export declare function brokerRequest(request: ReadRequest, context: {
    readonly plan: ReadPolicyPlan;
}): BrokerRequest;
/** True when `answer` has a broker answer's shape. */
export declare function isBrokerAnswer(answer: unknown): answer is BrokerAnswer;
/**
 * True when `request` has a broker request's shape, for a broker reading one from an untrusted channel. `consumer` is
 * required and non-empty: it is the grant key, so a request without one cannot be served. `manifestHash` is the
 * contract's `sha256:…` hash, and no key outside the request is allowed.
 */
export declare function isBrokerRequest(request: unknown): request is BrokerRequest;
/**
 * The reader a consumer uses. With a broker transport, each read goes to the broker first, after the pre-call checks
 * an embedded read makes (a relative `since` is the broker's to resolve); it runs embedded when the broker says it is
 * not offered, when the transport fails, or when its answer is not a broker answer. Without one, every read runs
 * embedded over the consumer's own host.
 */
export declare function sourceReader(options: {
    readonly host: ReadHost;
    readonly broker?: BrokerTransport;
}): SourceReader;
