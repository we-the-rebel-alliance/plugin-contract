import type { PluginPresentation } from "./schema.js";
/** One host-owned connection. The subject identifies the signed-in person, never a credential. */
export interface ConnectionTarget {
    readonly host: string;
    readonly subject: string;
    readonly workspace: string;
    readonly provider: string;
    readonly alias: string;
    readonly attempt: string;
}
export type ConnectionStage = "review" | "waiting" | "received" | "verifying" | "connected" | "cancelled" | "expired" | "failed" | "unavailable" | "ready";
export interface ConnectionBrand {
    readonly name: string;
    /** A six-digit CSS hex colour. */
    readonly accent?: string;
    /** A local PNG data URL supplied by the deployment. */
    readonly icon?: string;
}
export interface ConnectionInput {
    readonly presentation: PluginPresentation;
    readonly stage: ConnectionStage;
    readonly brand?: ConnectionBrand;
    readonly providerIcon?: string;
    /** Background specified by the selected artwork. */
    readonly providerBackground?: "light" | "dark" | "either";
    readonly theme?: "auto" | "light" | "dark";
    /** Host copy only. Do not pass an error message, redirect or instructions from a provider. */
    readonly title?: string;
    readonly body?: string;
    readonly account?: string;
    /** Requested at review time. Replace with the actual grant after a fresh probe. */
    readonly scopes?: readonly string[];
    readonly target?: ConnectionTarget;
    readonly observation?: {
        readonly target: ConnectionTarget;
        readonly state: "ready" | "needs_sign_in" | "error";
        readonly grantedScopes: readonly string[];
    };
}
export interface ConnectionView {
    readonly stage: ConnectionStage;
    readonly title: string;
    readonly body: string;
    readonly provider: string;
    readonly accountLabel?: string;
    readonly account?: string;
    readonly access: readonly {
        readonly scope: string;
        readonly description: string;
    }[];
}
/** A pure model for a native or browser client. A callback alone never confirms a connection. */
export declare function connectionView(input: ConnectionInput): ConnectionView;
