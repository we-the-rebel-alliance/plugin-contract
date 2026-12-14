import type { CommandContext } from "./types.js";
export interface RefusalCluster {
    readonly plugin: string;
    readonly method: string;
    readonly outcome: string;
    readonly problem_code: string;
    readonly problem_path: string;
    readonly count: number;
}
export interface FrictionCluster {
    readonly plugin: string;
    readonly tool: string;
    readonly category: string;
    readonly operation: string;
    readonly param: string;
    readonly error_code: string;
    readonly count: number;
}
export interface FrictionSummary {
    readonly filesRead: number;
    readonly refusalEvents: number;
    readonly frictionEvents: number;
    readonly refusals: readonly RefusalCluster[];
    readonly friction: readonly FrictionCluster[];
}
export declare function defaultPluginDataDir(): string;
/**
 * Scan `$XDG_DATA_HOME/opencode/plugin-data/<plugin>/events.jsonl` and cluster `plugin.refused@1` and
 * `tool.friction@1` events using only PII-free metadata fields.
 */
export declare function summarizeFriction(dataDir?: string): FrictionSummary;
/** Format `FrictionSummary` as a PII-free Markdown table report suitable for pasting into an issue. */
export declare function formatFrictionSummary(summary: FrictionSummary): string;
/** `plugin-kit friction`: summarise local plugin telemetry spools. */
export declare function runFriction(context: CommandContext, options?: {
    readonly dataDir?: string | undefined;
}): Promise<number>;
