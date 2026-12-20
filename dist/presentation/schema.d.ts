import type { Validator } from "../internal/checked.js";
/** Static display metadata only. A host discovers methods and grants separately. */
export interface PluginPresentation {
    readonly schemaVersion: 1;
    readonly provider: {
        readonly id: string;
        readonly label: string;
    };
    readonly artwork: readonly {
        readonly iconIndex: number;
        readonly purpose: "plugin" | "provider";
        readonly background: "light" | "dark" | "either";
        readonly size?: number | undefined;
    }[];
    readonly connection?: {
        readonly accountLabel: string;
        readonly instructions: string;
        readonly setup?: {
            readonly kind: "provider_registration";
            readonly audience: "admin";
        } | undefined;
        readonly scopeDescriptions?: Readonly<Record<string, string>> | undefined;
    } | undefined;
}
export declare const PRESENTATION_SCHEMA: Validator<PluginPresentation>;
/** Validate the sidecar against the same package's already checked capabilities. */
export declare function parsePresentation(raw: unknown, capabilities: unknown): PluginPresentation;
