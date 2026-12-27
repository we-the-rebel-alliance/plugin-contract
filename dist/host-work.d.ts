/** Existing Decisions `beta.6` endpoints, kept unchanged for backwards compatibility. */
export declare const DECISIONS_PRESS_ROUTES: Readonly<{
    capabilities: "/v1/capabilities";
    claim: "/v1/outbox/claim";
    waiting: "/v1/outbox/{id}/waiting";
    receipt: "/v1/outbox/{id}/receipt";
}>;
/** Shared pull-wire endpoints for services adopting the canonical host-work routes directly. */
export declare const HOST_WORK_ROUTES: Readonly<{
    list: "/v1/host-work";
    waiting: "/v1/host-work/{id}/waiting";
    result: "/v1/host-work/{id}/result";
}>;
export declare const HOST_WORK_KINDS: readonly ["read", "act_preview", "act_commit"];
export type HostWorkKind = (typeof HOST_WORK_KINDS)[number];
export declare const HOST_WORK_CONSUMERS: readonly ["decisions", "artifacts"];
export type HostWorkConsumer = (typeof HOST_WORK_CONSUMERS)[number];
export declare const HOST_WORK_ORIGIN_TYPES: readonly ["card", "page"];
export type HostWorkOriginType = (typeof HOST_WORK_ORIGIN_TYPES)[number];
export declare const HOST_WORK_OUTCOMES: readonly ["confirmed", "failed", "declined", "uncertain"];
export type HostWorkOutcome = (typeof HOST_WORK_OUTCOMES)[number];
export declare const HOST_WORK_WAKE_REASONS: readonly ["visit", "user"];
export type HostWorkWakeReason = (typeof HOST_WORK_WAKE_REASONS)[number];
/** RFC 8785 JCS choice object bound into a press proof digest (`pressVersion: 1`). */
export interface PressChoice {
    readonly account: string;
    readonly action: string;
    readonly input: Readonly<Record<string, unknown>>;
    readonly plugin: string;
    readonly pluginVersion: string | null;
}
/**
 * Explicit press-proof claims minted only by the authenticated human HTTP press endpoint.
 *
 * `pressedBy` identifies the authenticated human principal who pressed the card or button (which may differ from
 * `origin.ownerPrincipalId` on a shared card or page; the signer and verifier enforce membership/authority).
 */
export interface PressProofClaims {
    readonly workId: string;
    readonly action: string;
    readonly inputHash: string;
    readonly account: string;
    readonly pressedBy: string;
    readonly iat: number;
    readonly exp: number;
    readonly jti?: string | undefined;
    readonly kid?: string | undefined;
}
/** Trust-root configuration describing how a plugin verifies a server-signed press proof. */
export interface PressProofTrustRoot {
    readonly issuer: string;
    readonly audience: string;
    readonly jwksUrl?: string | undefined;
    readonly pinnedKeys?: readonly {
        readonly kid: string;
        readonly jwk: Readonly<Record<string, unknown>>;
    }[] | undefined;
    readonly maxTtlSec: number;
}
export interface HostWorkOrigin {
    readonly type: HostWorkOriginType;
    readonly id: string;
    readonly ownerPrincipalId: string;
    readonly consentHash?: string | undefined;
}
export interface HostWorkRequest {
    readonly package: string;
    readonly version: string;
    readonly manifestHash?: string | undefined;
    readonly source?: string | undefined;
    readonly action?: string | undefined;
    readonly account: string;
    readonly input?: Readonly<Record<string, unknown>> | undefined;
    readonly planId?: string | undefined;
    readonly scope?: Readonly<Record<string, string | readonly string[]>> | undefined;
    readonly cursor?: string | undefined;
    readonly since?: string | undefined;
    readonly pressProof?: PressProofClaims | undefined;
}
export interface HostWorkEnvelope {
    readonly id: string;
    readonly kind: HostWorkKind;
    readonly consumer: HostWorkConsumer;
    readonly workerId: string;
    readonly attemptCount: number;
    readonly lockedUntil: string;
    readonly origin: HostWorkOrigin;
    readonly request: HostWorkRequest;
    readonly createdAt: string;
    readonly expiresAt: string;
}
export interface HostWorkWaiting {
    readonly id: string;
    readonly workerId: string;
    readonly attemptCount: number;
    readonly lockedUntil: string;
}
export type HostWorkResult = {
    readonly id: string;
    readonly workerId: string;
    readonly attemptCount: number;
    readonly idempotencyKey: string;
    readonly outcome: "confirmed";
    readonly data?: unknown;
    readonly answer?: unknown;
    readonly next?: string | undefined;
} | {
    readonly id: string;
    readonly workerId: string;
    readonly attemptCount: number;
    readonly idempotencyKey: string;
    readonly outcome: "failed";
    readonly code: string;
    readonly message: string;
    readonly next?: string | undefined;
    readonly retryAfterSec?: number | undefined;
} | {
    readonly id: string;
    readonly workerId: string;
    readonly attemptCount: number;
    readonly idempotencyKey: string;
    readonly outcome: "declined";
    readonly reason: string;
    readonly next?: string | undefined;
} | {
    readonly id: string;
    readonly workerId: string;
    readonly attemptCount: number;
    readonly idempotencyKey: string;
    readonly outcome: "uncertain";
    readonly code: string;
    readonly message: string;
    readonly reconcileBy: "holder";
    readonly next?: string | undefined;
};
/**
 * Canonical RFC 8785 JCS JSON string for a {@link PressChoice} over the exact five fields
 * `account`, `action`, `input`, `plugin`, and `pluginVersion` (UTF-16 code-unit key sorting).
 */
export declare function pressChoiceCanonicalJson(choice: PressChoice): string;
/**
 * Compute `sha256:<64 lowercase hex digits>` over the RFC 8785 JCS UTF-8 bytes of a {@link PressChoice}.
 */
export declare function pressChoiceDigest(choice: PressChoice): string;
export declare const HOST_WORK_ENVELOPE_SCHEMA: import("./internal/checked.js").Validator<{
    id: string;
    kind: "read" | "act_preview" | "act_commit";
    consumer: "decisions" | "artifacts";
    workerId: string;
    attemptCount: number;
    lockedUntil: string;
    origin: {
        type: "page" | "card";
        id: string;
        ownerPrincipalId: string;
        consentHash?: string | undefined;
    };
    request: {
        package: string;
        version: string;
        account: string;
        manifestHash?: string | undefined;
        source?: string | undefined;
        action?: string | undefined;
        input?: Record<string, unknown> | undefined;
        planId?: string | undefined;
        scope?: Record<string, string | string[]> | undefined;
        cursor?: string | undefined;
        since?: string | undefined;
        pressProof?: {
            workId: string;
            action: string;
            inputHash: string;
            account: string;
            pressedBy: string;
            iat: number;
            exp: number;
            jti?: string | undefined;
            kid?: string | undefined;
        } | undefined;
    };
    createdAt: string;
    expiresAt: string;
}>;
export declare const HOST_WORK_WAITING_SCHEMA: import("./internal/checked.js").Validator<{
    id: string;
    workerId: string;
    attemptCount: number;
    lockedUntil: string;
}>;
export declare const HOST_WORK_RESULT_SCHEMA: import("./internal/checked.js").Validator<{
    outcome: "confirmed";
    id: string;
    workerId: string;
    attemptCount: number;
    idempotencyKey: string;
    data?: unknown;
    answer?: unknown;
    next?: string | undefined;
} | {
    outcome: "failed";
    code: string;
    message: string;
    id: string;
    workerId: string;
    attemptCount: number;
    idempotencyKey: string;
    next?: string | undefined;
    retryAfterSec?: number | undefined;
} | {
    outcome: "declined";
    reason: string;
    id: string;
    workerId: string;
    attemptCount: number;
    idempotencyKey: string;
    next?: string | undefined;
} | {
    outcome: "uncertain";
    code: string;
    message: string;
    reconcileBy: "holder";
    id: string;
    workerId: string;
    attemptCount: number;
    idempotencyKey: string;
    next?: string | undefined;
}>;
/** True when `value` is a valid {@link HostWorkEnvelope}. */
export declare function isHostWorkEnvelope(value: unknown): value is HostWorkEnvelope;
/** True when `value` is a valid {@link HostWorkWaiting} heartbeat. */
export declare function isHostWorkWaiting(value: unknown): value is HostWorkWaiting;
/** True when `value` is a valid {@link HostWorkResult}. */
export declare function isHostWorkResult(value: unknown): value is HostWorkResult;
