export declare const SYNC_OBSERVATION_LIMIT = 1024;
export declare const SYNC_OBSERVATION_TTL_MS = 45000;
export declare const SYNC_OBSERVATION_DISCOVERY_SCHEMA: import("./internal/checked.js").Validator<{
    version: 1;
    scopes: {
        plugin: string;
        scope: string;
    }[];
}>;
export declare const SYNC_OBSERVATION_REQUEST_SCHEMA: import("./internal/checked.js").Validator<{
    version: 1;
    scope: string;
}>;
export declare const SYNC_OBSERVATION_SNAPSHOT_SCHEMA: import("./internal/checked.js").Validator<{
    binding: string;
    status: {
        version: 1;
        state: "running" | "degraded" | "sign_in_required";
        observedAt: number;
        lastPassAt: number | null;
        waiting: number;
        approvals: number;
        storageFull: boolean;
    } | {
        version: 1;
        state: "unknown" | "inactive" | "uninitialised";
        observedAt: number;
    };
}>;
export declare const SYNC_OBSERVATION_SCHEMA: import("./internal/checked.js").Validator<{
    version: 1;
    state: "running" | "degraded" | "sign_in_required";
    observedAt: number;
    lastPassAt: number | null;
    waiting: number;
    approvals: number;
    storageFull: boolean;
    ageMs: number;
} | {
    version: 1;
    state: "unknown" | "inactive" | "uninitialised";
    observedAt: number;
    ageMs: number;
} | {
    version: 1;
    state: "unavailable" | "stale" | "unsupported";
}>;
export type SyncObservation = ReturnType<typeof SYNC_OBSERVATION_SCHEMA.parse>;
export type SyncSnapshot = ReturnType<typeof SYNC_OBSERVATION_SNAPSHOT_SCHEMA.parse>;
/** Private per-request adapter. The authenticated principal comes from the host connection. */
export interface SyncObservationHost {
    authorise(scope: string): {
        readonly binding: string;
        readonly generation: number;
    } | undefined;
    read(binding: string, limit: number, signal: AbortSignal): Promise<Uint8Array>;
}
/** Returns no diagnostic details, including on invalid input, revocation or a local read failure. */
export declare function observeSync(host: SyncObservationHost | undefined, input: unknown, signal: AbortSignal, now?: () => number): Promise<SyncObservation>;
