import type { Manifest } from "../manifest.js";
import { type AccountStatus } from "./status.js";
/** The three account events the contract's catalogue declares. */
export type AccountEventType = "account.signed_in" | "account.signed_out" | "account.needs_sign_in";
/** Optional trace context carried by an account status transition call. */
export interface AccountTelemetryTrace {
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
}
/** The log path, and the source's version and deployment, as `register`'s telemetry wiring names them. */
export interface AccountTelemetryWiring {
    /** The JSON Lines log. Default: the plugin's data directory under the host's data root. */
    readonly path?: string | undefined;
    /** The component version in the event's source. Default: `unknown`. */
    readonly version?: string | undefined;
    /** The deployment in the event's source, when explicitly configured. */
    readonly deployment?: string | undefined;
}
/** The recorder one plugin holds: give it every status list, and it writes the changes. */
export interface AccountTelemetry {
    record(statuses: readonly AccountStatus[], trace?: AccountTelemetryTrace): void;
}
/**
 * Build the account recorder for one plugin. The log is created once; a path it cannot use leaves account telemetry
 * off, and no status answer fails because of it.
 */
export declare function createAccountTelemetry(manifest: Manifest, wiring?: AccountTelemetryWiring): AccountTelemetry;
