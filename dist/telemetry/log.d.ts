import { type AuditRecord, type AuditRecordInput } from "./audit.js";
import { type EventContentLevel, type TelemetryCatalogue, type TelemetryEvent } from "./definition.js";
import { type TelemetrySource } from "./envelope.js";
import type { TelemetrySubject } from "./subject.js";
/** Default local spool size cap (256 MiB, per `TELEMETRY_SPOOL_MAX_BYTES`). */
export declare const DEFAULT_SPOOL_MAX_BYTES: number;
/** Where the spool lives and which catalogue(s) it validates against. */
export interface EventLogOptions {
    /** The JSON Lines spool file. Its parent directory is created when missing. */
    readonly path: string;
    /** Catalogue(s) to validate against; `CONTRACT_CATALOGUES` by default. */
    readonly catalogue?: TelemetryCatalogue | undefined;
    /** Hard byte limit for the spool file. Defaults to `TELEMETRY_SPOOL_MAX_BYTES` env var or 256 MiB. */
    readonly maxBytes?: number | undefined;
}
/** Input to `appendAudit`: one unsealed audit entry (its `seq`, `prev_hash` and `hash` are filled by the log). */
export interface AppendAuditInput {
    readonly source: TelemetrySource;
    readonly subjects?: TelemetrySubject | undefined;
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
    readonly content?: EventContentLevel | undefined;
    readonly id?: string | undefined;
    readonly record: Omit<AuditRecordInput, "seq" | "prev_hash">;
}
/** Result of appending an event or audit record. */
export type EventLogAppendResult = {
    readonly ok: true;
    readonly id: string;
} | {
    readonly ok: false;
    readonly reason: "invalid";
    readonly problems: readonly string[];
} | {
    readonly ok: false;
    readonly reason: "unavailable";
};
/** Result of appending a chained audit record. */
export type EventLogAppendAuditResult = {
    readonly ok: true;
    readonly id: string;
    readonly record: AuditRecord;
} | {
    readonly ok: false;
    readonly reason: "invalid";
    readonly problems: readonly string[];
} | {
    readonly ok: false;
    readonly reason: "unavailable";
};
/** A durable local CloudEvents JSON Lines spool. */
export interface EventLog {
    readonly path: string;
    /** True when the spool directory and file can be created and opened for append. */
    checkWritable(): boolean;
    /** Validate and fsync-append one event. Never throws. */
    append(event: unknown): EventLogAppendResult;
    /** Seal and fsync-append one chained `audit.record@1` in the same spool. Never throws. */
    appendAudit(input: AppendAuditInput): EventLogAppendAuditResult;
    /** Read every valid complete line, oldest first. Torn trailing lines are skipped. */
    read(): TelemetryEvent[];
}
/** Create a local durable spool at `options.path`. Throws only if `options.path` is not a string. */
export declare function createEventLog(options: EventLogOptions): EventLog;
