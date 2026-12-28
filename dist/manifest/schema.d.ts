import type { Checked, Validator } from "../internal/checked.js";
import { canonicalJson, manifestHash } from "./canonical.js";
import { MANIFEST_VERSION, type ActionItem, type InstalledManifest, type Manifest, type MethodItem, type SourceItem } from "./types.js";
/** The `capabilities` value checked; problems name their path, such as `capabilities.methods.send.class`. */
export declare function checkManifest(value: unknown): Checked<Manifest>;
/** The manifest's problems, one sentence each; empty when it validates. */
export declare function manifestProblems(value: unknown): readonly string[];
/** The validator a module publishes: zod stays inside the package, and the JSON Schema is generated from it. */
export declare const MANIFEST_SCHEMA: Validator<Manifest>;
/**
 * The manifest of the package installed at `directory`: its package.json's `capabilities`, checked and hashed. With
 * `version`, the package.json must say that version, so a consumer reads the package it believes is installed.
 */
export declare function readInstalledManifest(directory: string, options?: {
    readonly version?: string;
}): Checked<InstalledManifest>;
/**
 * The directory of the package `name` as Node would find it installed from `from`: the nearest
 * `node_modules/<name>/package.json` at or above it. Undefined when none is installed.
 */
export declare function findInstalledPackage(name: string, from: string): string | undefined;
/** A source by id, from a manifest. */
export declare function findSource(manifest: Manifest, id: string): SourceItem | undefined;
/** An action by id, from a manifest. */
export declare function findAction(manifest: Manifest, id: string): ActionItem | undefined;
/** A method by name, from a manifest. */
export declare function findMethod(manifest: Manifest, name: string): MethodItem | undefined;
/** Whether a method takes an account: `optional` or `none`, `none` when it does not say. */
export declare function methodAccounts(method: Pick<MethodItem, "accounts">): "optional" | "none";
/** The most bytes one answer of this source may take: its `maxBytes`, or 64 KB. */
export declare function maxBytesOf(source: {
    readonly maxBytes?: number | undefined;
}): number;
/** Projection version is the retained capabilities.version. Preserve all extensions. */
export declare function consentProjection(capabilities: unknown): {
    plugin: {
        name: string;
        vendor: import("./types.js").Vendor;
        host: import("./types.js").HostRange;
        localMachine?: true | undefined;
    };
    sources: ({
        kind: "events";
        reads: string;
        thumbnails?: true | undefined;
        urlSchemes?: readonly string[] | undefined;
        output?: undefined;
        params?: undefined;
        id: string;
        category: import("./types.js").SourceCategory;
        method: string;
        input?: Readonly<Record<string, unknown>> | undefined;
        identityService?: string | undefined;
        operations: readonly string[];
        scope?: import("./types.js").Scope | undefined;
        cadence?: import("./types.js").Cadence | undefined;
        signals?: readonly import("./types.js").SourceSignal[] | undefined;
        private: boolean;
        cost: import("./types.js").Cost;
        dailyLimit?: import("./types.js").SourceDailyLimit | undefined;
        maxBytes?: number | undefined;
        details?: readonly import("./types.js").Detail[] | undefined;
        facts?: readonly string[] | undefined;
        hints?: readonly string[] | undefined;
        urlHosts?: readonly string[] | undefined;
    } | {
        kind: "snapshot";
        output: string;
        outputSchema?: import("./types.js").JsonSchema | undefined;
        params?: Readonly<Record<string, import("./types.js").ParamSpec>> | undefined;
        reads?: undefined;
        thumbnails?: undefined;
        urlSchemes?: undefined;
        id: string;
        category: import("./types.js").SourceCategory;
        method: string;
        input?: Readonly<Record<string, unknown>> | undefined;
        identityService?: string | undefined;
        operations: readonly string[];
        scope?: import("./types.js").Scope | undefined;
        cadence?: import("./types.js").Cadence | undefined;
        signals?: readonly import("./types.js").SourceSignal[] | undefined;
        private: boolean;
        cost: import("./types.js").Cost;
        dailyLimit?: import("./types.js").SourceDailyLimit | undefined;
        maxBytes?: number | undefined;
        details?: readonly import("./types.js").Detail[] | undefined;
        facts?: readonly string[] | undefined;
        hints?: readonly string[] | undefined;
        urlHosts?: readonly string[] | undefined;
    } | {
        service: {
            id: string;
        };
        kind: "events";
        reads: string;
        thumbnails?: true | undefined;
        urlSchemes?: readonly string[] | undefined;
        output?: undefined;
        params?: undefined;
        id: string;
        category: import("./types.js").SourceCategory;
        method: string;
        input?: Readonly<Record<string, unknown>> | undefined;
        identityService?: string | undefined;
        operations: readonly string[];
        scope?: import("./types.js").Scope | undefined;
        cadence?: import("./types.js").Cadence | undefined;
        signals?: readonly import("./types.js").SourceSignal[] | undefined;
        private: boolean;
        cost: import("./types.js").Cost;
        dailyLimit?: import("./types.js").SourceDailyLimit | undefined;
        maxBytes?: number | undefined;
        details?: readonly import("./types.js").Detail[] | undefined;
        facts?: readonly string[] | undefined;
        hints?: readonly string[] | undefined;
        urlHosts?: readonly string[] | undefined;
    } | {
        service: {
            id: string;
        };
        kind: "snapshot";
        output: string;
        outputSchema?: import("./types.js").JsonSchema | undefined;
        params?: Readonly<Record<string, import("./types.js").ParamSpec>> | undefined;
        reads?: undefined;
        thumbnails?: undefined;
        urlSchemes?: undefined;
        id: string;
        category: import("./types.js").SourceCategory;
        method: string;
        input?: Readonly<Record<string, unknown>> | undefined;
        identityService?: string | undefined;
        operations: readonly string[];
        scope?: import("./types.js").Scope | undefined;
        cadence?: import("./types.js").Cadence | undefined;
        signals?: readonly import("./types.js").SourceSignal[] | undefined;
        private: boolean;
        cost: import("./types.js").Cost;
        dailyLimit?: import("./types.js").SourceDailyLimit | undefined;
        maxBytes?: number | undefined;
        details?: readonly import("./types.js").Detail[] | undefined;
        facts?: readonly string[] | undefined;
        hints?: readonly string[] | undefined;
        urlHosts?: readonly string[] | undefined;
    })[];
    version: typeof MANIFEST_VERSION;
    accounts?: import("./types.js").AccountsInfo | undefined;
    audiences?: readonly string[] | undefined;
    service?: import("./types.js").ServiceInfo | undefined;
    egress?: import("./types.js").Egress | undefined;
    options: import("./types.js").JsonSchema;
    methods: Readonly<Record<string, MethodItem>>;
    toolList?: import("./types.js").ToolList | undefined;
    guestTools?: readonly string[] | undefined;
    actions: readonly ActionItem[];
    telemetry?: import("./types.js").TelemetryInfo | undefined;
    events: import("./types.js").ManifestEvents;
    errors?: Readonly<Record<string, import("./types.js").ErrorItem>> | undefined;
};
export declare function consentHash(capabilities: unknown): string;
export { canonicalJson, manifestHash };
