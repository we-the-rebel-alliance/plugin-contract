import { type TelemetryEvent } from "./definition.js";
export type OtlpAnyValue = {
    readonly stringValue: string;
} | {
    readonly boolValue: boolean;
} | {
    readonly intValue: string;
} | {
    readonly doubleValue: number;
} | {
    readonly arrayValue: {
        readonly values: readonly OtlpAnyValue[];
    };
} | {
    readonly kvlistValue: {
        readonly values: readonly OtlpKeyValue[];
    };
} | {
    readonly bytesValue: string;
};
export interface OtlpKeyValue {
    readonly key: string;
    readonly value: OtlpAnyValue;
}
export interface OtlpLogRecord {
    readonly timeUnixNano: string;
    readonly eventName?: string | undefined;
    readonly attributes?: readonly OtlpKeyValue[] | undefined;
    readonly body?: OtlpAnyValue | undefined;
    readonly traceId?: string | undefined;
    readonly spanId?: string | undefined;
    readonly flags?: number | undefined;
}
export interface OtlpExportLogsServiceRequest {
    readonly resourceLogs: readonly {
        readonly resource?: {
            readonly attributes?: readonly OtlpKeyValue[] | undefined;
        } | undefined;
        readonly scopeLogs: readonly {
            readonly scope?: {
                readonly name?: string | undefined;
                readonly version?: string | undefined;
            } | undefined;
            readonly logRecords: readonly OtlpLogRecord[];
        }[];
    }[];
}
export interface DecodedOtlpRecord {
    readonly event: TelemetryEvent;
    readonly attributes: Readonly<Record<string, unknown>>;
}
export type LegacyWireShape = "bare-attributes" | "body-is-type" | "event-dot" | "no-event-name" | "type-dot-v";
export declare function attributeMap(attributes: readonly OtlpKeyValue[] | undefined): Map<string, OtlpAnyValue>;
export declare function textOf(attributes: Map<string, OtlpAnyValue>, key: string): string | undefined;
export declare function anyValueToJson(value: OtlpAnyValue): unknown;
/** Detect any of the five legacy wire encodings superseded by decision 0053 §3. */
export declare function legacyShape(record: OtlpLogRecord): LegacyWireShape | undefined;
/** Encode one `TelemetryEvent` as one OTLP log record (decision 0053 §3). */
export declare function toOtlpLogRecord(event: TelemetryEvent): OtlpLogRecord;
/** Decode one OTLP log record back into a `TelemetryEvent`, refusing legacy encodings or malformed attributes. */
export declare function fromOtlpLogRecord(record: OtlpLogRecord): DecodedOtlpRecord;
/** Package one or more `TelemetryEvent`s into an OTLP/JSON `ExportLogsServiceRequest`. */
export declare function toOtlpExportRequest(events: readonly TelemetryEvent[], resource: {
    readonly serviceName: string;
    readonly scopeName?: string | undefined;
    readonly scopeVersion?: string | undefined;
}): OtlpExportLogsServiceRequest;
/** Extract all log records from an OTLP/JSON `ExportLogsServiceRequest`, in order. */
export declare function logRecords(request: OtlpExportLogsServiceRequest): OtlpLogRecord[];
