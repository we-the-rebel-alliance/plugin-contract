/**
 * `plugin-kit check`: everything a pull request needs from the kit.
 *
 * The conformance gate is one `runConformance` call: T0, the declaration and options, the recorded sources and
 * accounts, the bus and status, actions, grants, the RPC confirmation, and T1 on every tested host plus the first
 * unsupported one, the catalogue test included (contract §16). Calling `t0` and `t1` separately would prove only part
 * of it. The kit adds the
 * repository concerns: the required doc files exist, an `AGENTS.md` link into plugin-contract names a page it ships, no
 * committed file carries an app name, a `main` link or a secret, the package is private and publishes to no registry,
 * every local `SHA256SUMS` names bare files, and the kit is not in a runtime build.
 */
import { type SyntheticProviderFixture } from "../internal/synthetic.js";
import type { CommandContext, Finding, ProbeEvidence, UnprovenCheck } from "./types.js";
import type { EvidenceOptions } from "../internal/conformance/report.js";
/** Run the conformance gate and the kit's repository checks: docs, contract links, forbidden text, package rules, sums and bundle. */
export declare function checkPluginDetailed(context: CommandContext, options?: {
    readonly hosts?: readonly string[] | undefined;
    readonly entry?: string | undefined;
    readonly fixture?: SyntheticProviderFixture | undefined;
    readonly evidence?: EvidenceOptions | undefined;
}): Promise<{
    readonly findings: Finding[];
    readonly unproven: readonly UnprovenCheck[];
    readonly evidence: readonly ProbeEvidence[];
}>;
/** Run the conformance gate and the kit's repository checks, returning findings only. */
export declare function checkPlugin(context: CommandContext, options?: {
    readonly hosts?: readonly string[] | undefined;
    readonly entry?: string | undefined;
    readonly fixture?: SyntheticProviderFixture | undefined;
    readonly evidence?: EvidenceOptions | undefined;
}): Promise<Finding[]>;
/** `plugin-kit check`: run the gates and print one report. */
export declare function runCheck(context: CommandContext, options?: {
    readonly hosts?: readonly string[] | undefined;
    readonly entry?: string | undefined;
    readonly fixture?: SyntheticProviderFixture | undefined;
    readonly evidence?: EvidenceOptions | undefined;
}): Promise<number>;
