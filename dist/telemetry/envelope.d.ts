import { type EventContentLevel, type TelemetryCatalogue, type TelemetryEvent } from "./definition.js";
import { type TelemetrySubject } from "./subject.js";
/** The component, its version, and optional deployment as the envelope's `source` names them. */
export interface TelemetrySource {
    readonly component: string;
    readonly version: string;
    readonly deployment?: string | undefined;
}
/** Input to `createEvent`. */
export interface CreateEventInput {
    /** Event name (such as `plugin.read`) or `<name>@<version>` (`plugin.read@1`). */
    readonly type: string;
    /** Integer event version (defaults to `1` when `type` omits `@<version>`). */
    readonly version?: number | undefined;
    readonly source: TelemetrySource;
    /** Plain subject ids (never pre-hashed by the plugin). */
    readonly subjects?: TelemetrySubject | undefined;
    /** Event data fields matching the catalogue. */
    readonly fields: Readonly<Record<string, unknown>>;
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
    readonly content?: EventContentLevel | undefined;
    readonly id?: string | undefined;
    readonly time?: string | number | Date | undefined;
    /** Catalogue(s) to validate against; `CONTRACT_CATALOGUES` by default. */
    readonly catalogue?: TelemetryCatalogue | undefined;
}
/** Build one valid CloudEvent from a catalogue entry, throwing a `TypeError` on any violation. */
export declare function createEvent(input: CreateEventInput): TelemetryEvent;
