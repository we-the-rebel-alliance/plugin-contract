/**
 * Trusted host measurement for spending executions (contract §8, C3).
 *
 * A handler's output is untrusted and never cost authority. The host capability independently measures every provider
 * call for one exact authenticated execution, binds the measurement to the execution's plan, binding, approved bound
 * and ceiling, and returns complete exactly summed call amounts in whole USD micros. Missing, incomplete, ambiguous,
 * stale or mismatched measurements never mark an execution succeeded.
 */
import { type CostRefusal, type UsdMicros } from "./cost.js";
/** Request for the host's independent measurement of one exact spending execution. */
export interface HostMeasurementRequest {
    readonly phase: "preflight" | "result";
    readonly executionId: string;
    readonly planId: string;
    readonly bindingDigest: string;
    readonly planDigest: string;
    readonly previewDigest: string;
    readonly approvedCostMicros: UsdMicros;
    readonly maxCostUsdMicros: UsdMicros;
    readonly attempt: string;
    readonly epoch: number;
    readonly package: string;
    readonly manifest: string;
    readonly action?: string | undefined;
    readonly capability: string;
    readonly consumer: string;
    readonly account: string;
}
/** One complete provider call measurement supplied by the trusted host. */
export interface HostMeasurementCall {
    readonly id: string;
    readonly complete: true;
    readonly usage: unknown;
}
/** The host's complete, exactly summed measurement for one exact execution. */
export interface HostExecutionMeasurement {
    readonly executionId: string;
    readonly planId: string;
    readonly bindingDigest: string;
    readonly planDigest: string;
    readonly previewDigest: string;
    readonly approvedCostMicros: UsdMicros;
    readonly maxCostUsdMicros: UsdMicros;
    readonly attempt: string;
    readonly epoch: number;
    readonly package: string;
    readonly manifest: string;
    readonly action?: string | undefined;
    readonly capability: string;
    readonly consumer: string;
    readonly account: string;
    readonly complete: true;
    readonly calls: readonly HostMeasurementCall[];
    readonly usage: unknown;
}
/** The trusted host's measurement capability, installed beside the execution provider and adapter host. */
export interface HostMeasurementCapability {
    /** Independent authenticated measurement for the exact execution. Required for spending actions. */
    measure?(request: HostMeasurementRequest): HostExecutionMeasurement | undefined | Promise<HostExecutionMeasurement | undefined>;
    /** Optional preflight availability for the exact execution. Only true allows dispatch. */
    measurementAvailable?(request: HostMeasurementRequest): boolean | undefined | Promise<boolean | undefined>;
}
export interface ValidatedHostMeasurement {
    readonly micros: UsdMicros;
    readonly calls: number;
}
export interface MeasurementCheck {
    readonly ok: boolean;
    readonly what?: string;
    readonly next?: string;
}
/**
 * Validate one host measurement against the exact expected execution request and aggregate every call exactly.
 * The total must equal the exact sum of complete unique call measurements; no partial, duplicate or stale data passes.
 */
export declare function validateHostMeasurement(value: unknown, expected: HostMeasurementRequest): {
    readonly ok: true;
    readonly micros: UsdMicros;
    readonly calls: number;
} | CostRefusal;
/** Validate that the trusted host measurement capability is available before dispatch for one exact execution. */
export declare function checkHostMeasurementAvailable(capability: HostMeasurementCapability | undefined, request: HostMeasurementRequest): Promise<MeasurementCheck>;
/** Ask the trusted host for the final measurement after dispatch; any failure yields no measurement, never a report. */
export declare function measureHostExecution(capability: HostMeasurementCapability | undefined, request: HostMeasurementRequest): Promise<{
    readonly ok: true;
    readonly measurement: unknown;
} | {
    readonly ok: false;
}>;
