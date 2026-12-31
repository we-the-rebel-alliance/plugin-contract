import type { TelemetryEvent } from "../telemetry/definition.js";
import { type OtlpExportLogsServiceRequest } from "../telemetry/otlp.js";
import type { CommandContext } from "./types.js";
export declare const DEFAULT_SHIP_BATCH = 100;
export declare const MAX_SHIP_BATCH = 1000;
export declare const DEFAULT_SHIP_INTERVAL_SEC = 30;
export declare const SHIP_STATE_FILENAME = ".ship-state.json";
export type ShipAuthMode = "none" | "bearer-file";
export interface ShipConfigInput {
    readonly dataDir?: string | undefined;
    readonly endpoint?: string | undefined;
    readonly headers?: Readonly<Record<string, string>> | undefined;
    readonly auth?: ShipAuthMode | undefined;
    readonly bearerTokenFile?: string | undefined;
    readonly allowPrivate?: boolean | undefined;
    readonly batchSize?: number | undefined;
    readonly intervalSec?: number | undefined;
    readonly watch?: boolean | undefined;
    readonly dryRun?: boolean | undefined;
    readonly serviceName?: string | undefined;
    readonly env?: Readonly<Record<string, string | undefined>> | undefined;
}
export interface ShipConfig {
    readonly dataDir: string;
    readonly endpoint: string;
    readonly logsUrl: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly auth: ShipAuthMode;
    readonly bearerTokenFile?: string | undefined;
    readonly allowPrivate: boolean;
    readonly batchSize: number;
    readonly intervalSec: number;
    readonly watch: boolean;
    readonly dryRun: boolean;
    readonly serviceName?: string | undefined;
}
export interface ShipFileCursor {
    readonly inode: number;
    readonly size: number;
    readonly offset: number;
}
export interface ShipState {
    readonly version: 1;
    readonly files: Readonly<Record<string, ShipFileCursor>>;
}
export interface ShipFileSummary {
    readonly plugin: string;
    readonly path: string;
    readonly eventsShipped: number;
    readonly eventsSkipped: number;
    readonly batchesSent: number;
    readonly offset: number;
    readonly rotated: boolean;
    readonly error?: string | undefined;
}
export interface ShipSummary {
    readonly ok: boolean;
    readonly endpoint: string;
    readonly dataDir: string;
    readonly dryRun: boolean;
    readonly filesScanned: number;
    readonly eventsShipped: number;
    readonly eventsSkipped: number;
    readonly batchesSent: number;
    readonly files: readonly ShipFileSummary[];
    readonly errors: readonly string[];
}
export interface ShipSpoolsOptions {
    readonly fetch?: typeof globalThis.fetch | undefined;
    readonly resolvedIps?: readonly string[] | undefined;
    readonly signal?: AbortSignal | undefined;
    readonly timeoutMs?: number | undefined;
}
export interface RunShipOptions {
    readonly dataDir?: string | undefined;
    readonly endpoint?: string | undefined;
    readonly batchSize?: number | undefined;
    readonly intervalSec?: number | undefined;
    readonly once?: boolean | undefined;
    readonly watch?: boolean | undefined;
    readonly dryRun?: boolean | undefined;
    readonly env?: Readonly<Record<string, string | undefined>> | undefined;
    readonly shipOptions?: ShipSpoolsOptions | undefined;
}
/** Normalise an OTLP base or logs endpoint URL to target `<endpoint>/v1/logs` without duplicating `/v1/logs`. */
export declare function resolveShipEndpoint(rawEndpoint: string): string;
/** Parse standard `OTEL_EXPORTER_OTLP_HEADERS` (`key=value,key2=value2`) into a safe header map. */
export declare function parseOtlpHeaders(raw: string | undefined): Record<string, string>;
/** Resolve and validate `plugin-kit ship` configuration from CLI options and environment variables. */
export declare function resolveShipConfig(input?: ShipConfigInput): ShipConfig;
/** Read durable per-file byte cursors from `<dataDir>/.ship-state.json`. */
export declare function readShipState(dataDir: string): ShipState;
/** Atomically persist `<dataDir>/.ship-state.json` via temp file + fsync + rename with `0o600` mode. */
export declare function writeShipState(dataDir: string, state: ShipState): void;
/** Encode a batch of `TelemetryEvent`s into a Decision 0053 OTLP/HTTP JSON `ExportLogsServiceRequest`. */
export declare function encodeOtlpLogs(events: readonly TelemetryEvent[], serviceName?: string): OtlpExportLogsServiceRequest;
/**
 * Scan `<dataDir>/<plugin>/events.jsonl`, encode complete Decision 0053 `TelemetryEvent` lines into OTLP/HTTP JSON
 * batches, POST to `<endpoint>/v1/logs`, and durably persist byte cursors per file after each accepted batch.
 */
export declare function shipSpools(config: ShipConfig, options?: ShipSpoolsOptions): Promise<ShipSummary>;
/** Format a `ShipSummary` as concise human-readable text. */
export declare function formatShipSummary(summary: ShipSummary): string;
/** `plugin-kit ship`: ship local plugin telemetry spools to an OTLP/HTTP JSON collector. */
export declare function runShip(context: CommandContext, options?: RunShipOptions): Promise<number>;
