import type { Validator } from "../internal/checked.js";
import { type PseudonymKind, type TelemetrySubject } from "./subject.js";
/** The classes a field may have: metadata, personal data, or content. */
export declare const TELEMETRY_FIELD_CLASSES: readonly ["metadata", "personal", "content"];
export type TelemetryFieldClass = (typeof TELEMETRY_FIELD_CLASSES)[number];
/** The JSON types a brick catalogue field may declare. */
export declare const TELEMETRY_FIELD_TYPES: readonly ["string", "number", "boolean", "object", "array"];
export type TelemetryFieldType = (typeof TELEMETRY_FIELD_TYPES)[number];
/** Collection stages declared on a catalogue entry (decision 0053 §§5, 15). */
export declare const EVENT_STAGES: readonly ["s1", "s2", "s3", "s4"];
export type EventStage = (typeof EVENT_STAGES)[number];
/** Content consent levels carried in `telemetry.content` (decision 0053 §§3, 15). */
export declare const CONTENT_LEVELS: readonly ["none", "metadata", "content"];
export type EventContentLevel = (typeof CONTENT_LEVELS)[number];
/** Every event name the plugin contract itself owns (`plugin.*` and `account.*`). */
export declare const PLUGIN_EVENT_TYPES: readonly ["plugin.read", "plugin.plan", "plugin.commit", "plugin.refused", "account.signed_in", "account.signed_out", "account.needs_sign_in"];
export type PluginEventType = (typeof PLUGIN_EVENT_TYPES)[number];
/** One field declared in a v2 brick catalogue (`telemetry/catalogue.json`). */
export interface BrickCatalogueField {
    readonly pointer: string;
    readonly type: TelemetryFieldType;
    readonly class: TelemetryFieldClass;
    readonly pseudonym?: PseudonymKind | undefined;
    readonly enum?: readonly string[] | undefined;
    readonly pattern?: string | undefined;
}
/** One event entry in a v2 brick catalogue (`telemetry/catalogue.json`). */
export interface BrickCatalogueEvent {
    readonly type: string;
    readonly stage: EventStage;
    readonly public?: boolean | undefined;
    readonly summary?: string | undefined;
    readonly aliases?: readonly string[] | undefined;
    readonly fields: readonly BrickCatalogueField[];
}
/** A v2 brick catalogue document (`format: 1`, decision 0053 §5). */
export interface BrickCatalogue {
    readonly format: 1;
    readonly namespace: string;
    readonly events: readonly BrickCatalogueEvent[];
}
/** One event in the CloudEvents 1.0 envelope (decision 0053 §§3, 16). */
export interface TelemetryEvent {
    readonly specversion: "1.0";
    readonly id: string;
    readonly time: string;
    /** `<name>@<version>`, such as `plugin.read@1`, `audit.record@1`, or `cost.line@2`. */
    readonly type: string;
    /** `plugin://<component>/<version>` or `plugin://<component>/<version>/<deployment>`. */
    readonly source: string;
    /** Plain subject ids before collector pseudonymisation. */
    readonly subjects?: TelemetrySubject | undefined;
    /** W3C traceparent when the work has a trace. */
    readonly traceparent?: string | undefined;
    /** Optional W3C tracestate carried alongside `traceparent`. */
    readonly tracestate?: string | undefined;
    /** Optional consent level recorded in `telemetry.content`. */
    readonly content?: EventContentLevel | undefined;
    /** Event data payload as plain JSON (canonical JSON on the OTLP wire). */
    readonly data: Readonly<Record<string, unknown>>;
}
/** One catalogue or list of catalogues/events passed to `createEvent`, `validateEvent` and `createEventLog`. */
export type TelemetryCatalogue = BrickCatalogue | readonly BrickCatalogue[] | readonly BrickCatalogueEvent[];
/** `<name>@<version>`: lowercase dot-separated segments and a positive integer version. */
export declare const EVENT_TYPE_PATTERN: RegExp;
/** Split `<name>@<version>`. */
export interface ParsedEventType {
    readonly name: string;
    readonly version: number;
}
/** Format a catalogue event type `<name>@<version>`. */
export declare function eventType(name: string, version: number): string;
/** True when `value` matches `<name>@<version>`. */
export declare function isEventType(value: unknown): value is string;
/** Split `<name>@<version>` into `{ name, version }`, or throw a `TypeError`. */
export declare function parseEventType(value: string): ParsedEventType;
/** Flatten any `TelemetryCatalogue` input into its event entries. */
export declare function catalogueEvents(catalogue: TelemetryCatalogue): readonly BrickCatalogueEvent[];
/** Look up one event definition by `<name>@<version>` (or name + version), resolving aliases at that version. */
export declare function catalogueEvent(catalogue: TelemetryCatalogue, typeOrName: string, version?: number): BrickCatalogueEvent | undefined;
/** Validator for v2 brick catalogues (`telemetry/catalogue.json`), published as `dist/schemas/telemetry.catalogue.json`. */
export declare const BRICK_CATALOGUE_SCHEMA: Validator<BrickCatalogue>;
export type BrickCatalogueRule = "schema" | "namespace" | "duplicate" | "pointer" | "denied_key" | "vendor";
export interface BrickCatalogueProblem {
    readonly rule: BrickCatalogueRule;
    readonly path: string;
    readonly message: string;
}
export type BrickCatalogueResult = {
    readonly ok: true;
} | {
    readonly ok: false;
    readonly problems: readonly BrickCatalogueProblem[];
};
/**
 * Validate a v2 brick catalogue (`telemetry/catalogue.json`) against decision 0053 §5:
 * - matches `catalogue.v2` schema (`format: 1`, valid types/stages/pointers/classes);
 * - unique event `type` and unique field `pointer` per event;
 * - non-`core` namespaces own only `<namespace>.*` types;
 * - no vendor or brand words in `namespace`, event `type`, or `summary`;
 * - no denied scrub key declared with `class: "metadata"`.
 */
export declare function validateBrickCatalogue(value: unknown, options?: {
    readonly allowPluginNamespace?: string | undefined;
}): BrickCatalogueResult;
/** The `plugin.*` catalogue shipped in `telemetry/catalogue.json`. */
export declare const PLUGIN_CATALOGUE: BrickCatalogue;
/** The `account.*` catalogue shipped in `telemetry/account.catalogue.json`. */
export declare const ACCOUNT_CATALOGUE: BrickCatalogue;
/** The 17-entry shared core catalogue copied from `telemetry/contract/catalogue/core.v2.json`. */
export declare const CORE_CATALOGUE: BrickCatalogue;
/** The 7 plugin-contract owned event definitions (`plugin.*@1` and `account.*@1`). */
export declare const TELEMETRY_CATALOGUE: readonly BrickCatalogueEvent[];
/** All catalogues a plugin spool validates against by default: `plugin.*`, `account.*`, and `core.*` (`audit.record@1`, `cost.line@2`). */
export declare const CONTRACT_CATALOGUES: readonly BrickCatalogue[];
