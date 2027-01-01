import { type SyntheticProviderFixture } from "./internal/synthetic.js";
import { type ConformanceReport, type EvidenceOptions, type Finding } from "./internal/conformance/report.js";
export type { ConformanceReport, EvidenceCause, EvidenceCounts, EvidenceExpectedEffect, EvidenceFixture, EvidenceOptions, EvidenceStatus, Finding, ProbeEvidence, UnprovenCheck, } from "./internal/conformance/report.js";
export { renderGeneratedDocs } from "./internal/conformance/docs.js";
export { isTrustedSyntheticFixture, syntheticProviderFixture, type SyntheticAccountSpec, type SyntheticAsk, type SyntheticAskDecision, type SyntheticAskHandler, type SyntheticAskProbe, type SyntheticEffect, type SyntheticEffectInput, type SyntheticExpectedEffect, type SyntheticStateTransition, type SyntheticFetchRequest, type SyntheticFetchResponse, type SyntheticMcpBackend, type SyntheticMcpCall, type SyntheticMcpCallRecord, type SyntheticMcpStatus, type SyntheticMcpTool, type SyntheticPromptRecord, type SyntheticProviderContext, type SyntheticProviderFixture, type SyntheticProviderFixtureSpec, type SyntheticRequestRecord, type SyntheticRuntimeView, } from "./internal/synthetic.js";
/** What `runConformance` checks that the caller chooses. */
export interface ConformanceOptions {
    /** The OpenCode releases to load the plugin on. Default: the exact beta host. */
    readonly hosts?: readonly string[] | undefined;
    /** While recording: a missing recording is a warning, not an error. */
    readonly record?: boolean | undefined;
    /**
     * Optional entry file relative to the plugin directory for T1 (for example `dist/plugin.js` when `dist/index.js` is
     * a lazy sleeping stub). When omitted and `dist/plugin.js` sits beside a lazy `dist/index.js`, conformance selects
     * `dist/plugin.js` automatically and also checks `dist/index.js`.
     */
    readonly entry?: string | undefined;
    /**
     * The trusted programmatic synthetic provider fixture created by `syntheticProviderFixture`. The CLI cannot supply
     * this and never imports a fixture path; a provider-dependent plugin without it fails T1 clearly.
     */
    readonly fixture?: SyntheticProviderFixture | undefined;
    /**
     * Optional release metadata copied onto every per-probe evidence record: the packed archive digest (`sha256:...`)
     * and the CI run identifier or URL.
     */
    readonly evidence?: EvidenceOptions | undefined;
}
/**
 * T0, the static gate: the namespace line, each skill description, every tool a text names, a pinned method's
 * evidence, and the generated doc sections. No model, no network, no host.
 */
export declare function t0(pluginDir: string): Promise<Finding[]>;
/**
 * T1, the host gate: the plugin loads on `host`, every method is a tool and an RPC method with permission
 * `<name>.<method>`, the access levels hold, a non-read method over RPC without an answered ask is refused, and the
 * events the run wrote pass the catalogue test. An unsupported `host` is expected to refuse cleanly with
 * `HOST_UNTESTED`.
 */
export declare function t1(pluginDir: string, host: string, options?: {
    readonly fixture?: SyntheticProviderFixture | undefined;
    readonly entry?: string | undefined;
}): Promise<Finding[]>;
/**
 * Everything `plugin-kit conformance` runs: T0, the manifest's own declaration and options, every recorded source and
 * account, the bus and status, actions, grants and the RPC confirmation, then T1 on every host the manifest tested and
 * on the first unsupported one.
 */
export declare function runConformance(pluginDir: string, options?: ConformanceOptions): Promise<ConformanceReport>;
