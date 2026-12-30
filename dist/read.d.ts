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
import { type InstalledManifest, type OwnerOrg, type SourceItem } from "./manifest.js";
import type { Checked } from "./internal/checked.js";
import { type ReadFailure } from "./internal/failure.js";
import type { ParamsContext } from "./params.js";
import { type Grant, type PermissionRule } from "./access.js";
import type { ReadPolicyAttachment, ReadPolicyHost } from "./read-policy.js";
export type { FailureCode, ReadFailure } from "./internal/failure.js";
/** What a project's host does for `read`. */
export interface ReadHost {
    /** Trusted server-side read policy attachment: authority resolver and reviewed source metadata. */
    readonly policy: ReadPolicyHost;
    /** Opens a session whose rules are exactly `rules`, for one read; `close` ends it. */
    openSession(request: {
        readonly rules: readonly PermissionRule[];
        readonly title: string;
    }): Promise<{
        readonly sessionID: string;
        close(): Promise<void>;
    }>;
    /**
     * Reads the installed plugin's `status` answer (contract §11). Its `accounts` supply the aliases a fence may name;
     * the host calls the plugin's status method, never a caller-supplied list. Absent: a fenced call refuses rather than
     * guess the accounts.
     */
    status?(request: {
        readonly package: string;
    }): Promise<unknown>;
    /**
     * Calls a plugin's method in that session: `POST /api/rpc/<plugin id>/<method>` with `{ sessionID, input }`, and for
     * a commit `{ sessionID, input, grant, consumer }` beside them. The host maps the package to its plugin id, from its
     * own record of installed plugins.
     */
    call(request: {
        readonly package: string;
        readonly method: string;
        readonly sessionID: string;
        readonly input: Readonly<Record<string, unknown>>;
        /** A host-signed action grant, in the envelope's `grant`: a commit's confirmation. `read` never sets it. */
        readonly grant?: string;
        /** The consumer the grant was issued to, in the envelope's `consumer`, beside `grant`. */
        readonly consumer?: string;
        /** Optional W3C traceparent propagated onto the brick/plugin RPC call. */
        readonly traceparent?: string;
        /** Optional W3C tracestate carried alongside `traceparent`. */
        readonly tracestate?: string;
        /** Exact paid read invocation id for trusted transport and usage association; absent on free reads. */
        readonly invocationId?: string;
        readonly signal?: AbortSignal;
    }): Promise<unknown>;
}
/** One read of a source. */
export interface ReadRequest {
    readonly installed: InstalledManifest;
    readonly source: string;
    readonly grant: Grant;
    /** The consumer reading; must be the grant's. */
    readonly consumer: string;
    /** Legacy scope is refused in v2; the discriminated selection travels in `policy.selection`. */
    readonly scope?: Readonly<Record<string, readonly string[]>>;
    /**
     * Required v2 policy attachment. Its request choices are checked against the trusted server-side `ReadHost.policy`
     * authority before any transport or provider call. It carries no cost bound, ceiling or approval; those come only
     * from authenticated host authority evidence.
     */
    readonly policy: ReadPolicyAttachment;
    /** An events read. */
    readonly cursor?: string;
    readonly since?: string;
    readonly limit?: number;
    /** Ask for each event's `thumbnail` (#42). Only a source that declares `thumbnails` accepts it. */
    readonly thumbnails?: true;
    /** A snapshot read: the params the source declares, checked against each param's JSON Schema. */
    readonly params?: Readonly<Record<string, unknown>>;
    /** A snapshot read. */
    readonly pick?: readonly string[];
    readonly context: ParamsContext;
    /** Optional W3C traceparent propagated onto the host call. */
    readonly traceparent?: string;
    /** Optional W3C tracestate carried alongside `traceparent`. */
    readonly tracestate?: string;
    readonly signal?: AbortSignal;
}
/** An events page, as the plugin answered it (design §2.1). */
export interface EventsPage {
    readonly source: string;
    readonly account: string;
    readonly owner: {
        readonly id: string;
        readonly label?: string;
    };
    readonly events: readonly Readonly<Record<string, unknown>>[];
    readonly cursor: string;
    readonly more: boolean;
    readonly trust: "untrusted";
    readonly refused?: readonly unknown[];
    readonly failed?: readonly unknown[];
    readonly gap?: {
        readonly reason: string;
        readonly since: string;
    };
    /** Provider-reported measured usage; checked within the host bound and ceiling for a paid source before delivery. */
    readonly cost?: unknown;
    readonly [key: string]: unknown;
}
/** A snapshot, as the plugin answered it, after `pick`. */
export interface Snapshot {
    readonly data: Readonly<Record<string, unknown>>;
    readonly asOf: string;
    /** Provider-reported measured usage; checked within the host bound and ceiling for a paid source before delivery. */
    readonly cost?: unknown;
    readonly trust: "untrusted";
}
export type ReadOutcome = {
    readonly ok: true;
    readonly kind: "events";
    readonly page: EventsPage;
} | {
    readonly ok: true;
    readonly kind: "snapshot";
    readonly snapshot: Snapshot;
} | {
    readonly ok: false;
    readonly failure: ReadFailure;
};
/**
 * The aliases a fence may name, from the installed plugin's own `status.accounts` (contract §11). The host reads the
 * status; a caller cannot invent the list. A host without a status reader, or a status without an accounts list, is
 * refused rather than defaulted. A plugin with no accounts has one implicit `default` account.
 */
export declare function statusAliases(host: Pick<ReadHost, "status">, installed: InstalledManifest): Promise<{
    readonly ok: true;
    readonly value: readonly string[];
} | {
    readonly ok: false;
    readonly failure: ReadFailure;
}>;
/** Reads a source under a grant, in a session fenced by the grant's rules. Never throws for a refused or failed read. */
export declare function read(host: ReadHost, requestInput: ReadRequest): Promise<ReadOutcome>;
/**
 * A source's answer, checked as the contract says and picked: the account, `trust: "untrusted"`, the size against
 * `maxBytes`, an events page's shape or a snapshot's output, then `pick`. The same checks whoever made the call: `read`
 * embedded, or a host's broker (`catalog`), so a broker never needs to be trusted for shape.
 */
export declare function acceptAnswer(source: SourceItem, account: string, answer: unknown, options?: {
    readonly limit?: number;
    readonly pick?: readonly string[];
    readonly thumbnails?: true;
}): ReadOutcome;
/** A detail read of one event (design §2.2 `details`). */
export interface DetailRequest {
    readonly installed: InstalledManifest;
    readonly source: string;
    readonly detail: string;
    readonly grant: Grant;
    readonly consumer: string;
    /** Required v2 policy attachment checked against `ReadHost.policy` before any transport or provider call. */
    readonly policy: ReadPolicyAttachment;
    /** The event the detail is read for, as the source listed it. Inputs come only from its API fields. */
    readonly event: Readonly<Record<string, unknown>>;
    /** Host time and account context for policy evaluation; defaults to current UTC time when absent. */
    readonly context?: ParamsContext;
    readonly traceparent?: string;
    readonly tracestate?: string;
    readonly signal?: AbortSignal;
}
/**
 * The detail's `fields`: exactly the event fields its `from` names, taken from the event as the source listed it, and
 * nothing else. An event's `title` and `text` are never among them, so item text cannot choose what is read next.
 */
export declare function detailFields(source: SourceItem, detailId: string, event: Readonly<Record<string, unknown>>): Checked<Record<string, unknown>>;
/**
 * Reads one event detail under `ReadHost.policy`: checks policy authority at preflight, dispatch and delivery, fences
 * the session with `detailRules`, and forwards only the fields `detail.from` declares on `request.event`.
 */
export declare function readDetail(host: ReadHost, request: DetailRequest): Promise<{
    readonly ok: true;
    readonly answer: unknown;
} | {
    readonly ok: false;
    readonly failure: ReadFailure;
}>;
/** What `probe` answers: the signed-in owner and the scopes the provider sign-in holds. It reads no content. */
export interface ProbeAnswer {
    readonly source: string;
    readonly account: string;
    /**
     * The signed-in owner. `verified: false` marks an owner the provider does not confirm (#30, item 13), and `orgs`
     * carries the organizations the provider reports (#44 item 2), at most five.
     */
    readonly owner: {
        readonly id: string;
        readonly label: string;
        readonly verified?: false;
        readonly orgs?: readonly OwnerOrg[];
    };
    readonly scopes?: readonly string[];
    readonly cost?: unknown;
    readonly trust: "untrusted";
}
/**
 * Probes a source for an account, in a session fenced by the plugin's `methods.probe` action and the provider
 * operations that method declares. The descriptor is the only source of those operations: a caller cannot supply or
 * widen them. The source's own method action fences a read; `probe` adds no content. The call is `probe` with
 * `{ source?, account }`, and the answer's owner id is `owner.id`.
 */
export declare function probe(host: ReadHost, request: {
    readonly installed: InstalledManifest;
    readonly source: string;
    readonly account: string;
    readonly traceparent?: string;
    readonly tracestate?: string;
    readonly signal?: AbortSignal;
}): Promise<{
    readonly ok: true;
    readonly answer: ProbeAnswer;
} | {
    readonly ok: false;
    readonly failure: ReadFailure;
}>;
