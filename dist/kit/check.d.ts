import type { CommandContext, Finding } from "./types.js";
/** Run the conformance gate and the kit's repository checks: docs, contract links, forbidden text, package rules, sums and bundle. */
export declare function checkPlugin(context: CommandContext, options?: {
    readonly hosts?: readonly string[] | undefined;
}): Promise<Finding[]>;
/** `plugin-kit check`: run the gates and print one report. */
export declare function runCheck(context: CommandContext, options?: {
    readonly hosts?: readonly string[] | undefined;
}): Promise<number>;
