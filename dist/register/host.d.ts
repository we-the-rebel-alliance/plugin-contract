/**
 * The host gate (contract §4; decision 0091 item 6): a plugin starts on any OpenCode release and reports when the
 * running release is untested.
 *
 *   export default {
 *     id: manifest.plugin.name,
 *     async setup(ctx) {
 *       const host = assertHost(ctx, manifest)
 *       …
 *     },
 *   }
 *
 * `ctx.app.version` is the running OpenCode release; the manifest's `plugin.host.opencode` is the exact supported
 * target and `plugin.host.tested` lists the releases CI proved. A release outside `tested` is not a refusal: the
 * plugin starts, and `hostTestStatus` (and the status answer) says nobody has tested it there. `assertHost` refuses
 * only when an API the contract's register needs on `ctx` is missing, naming every missing API. The range predicate is
 * `hostInRange` in `manifest`, so a plugin and the conformance kit never disagree about which release is supported.
 */
import { hostInRange, type Manifest } from "../manifest.js";
/** The part of the plugin context the gate reads: the running app's version, the plugin's options and the registration APIs. */
export interface HostContext {
    readonly app: {
        readonly version: string;
    };
    readonly options?: Readonly<Record<string, unknown>> | undefined;
    readonly agent?: {
        readonly list?: unknown;
        readonly transform?: unknown;
        readonly get?: unknown;
    } | undefined;
    readonly tool?: {
        readonly transform?: unknown;
    } | undefined;
    readonly session?: {
        readonly get?: unknown;
    } | undefined;
    readonly permission?: {
        readonly assert?: unknown;
        readonly hook?: unknown;
    } | undefined;
    readonly rpc?: {
        readonly register?: unknown;
    } | undefined;
}
/** The truthful host-test state for one running release and one manifest. */
export interface HostTestStatus {
    /** The running OpenCode release (`ctx.app.version`). */
    readonly version: string;
    /** The exact supported beta target in the manifest (`plugin.host.opencode`). */
    readonly range: string;
    /** The releases the manifest lists as tested (`plugin.host.tested`). */
    readonly testedOn: readonly string[];
    /** True only when this exact running release is in `plugin.host.tested`. */
    readonly tested: boolean;
    /** A plain warning when the release is untested, absent when it is tested. */
    readonly note?: string | undefined;
}
/** The required registration APIs missing from `context`, in stable order. */
export declare function missingHostApis(context: HostContext): readonly string[];
/** The truthful host-test state: tested only when the running release is in the manifest's proven list. */
export declare function hostTestStatus(context: HostContext, manifest: Manifest): HostTestStatus;
/**
 * Check the required APIs and start on any version. A release outside `tested` returns `tested: false` with a warning
 * note; only a missing required API refuses, and the refusal names every missing API.
 */
export declare function assertHost(context: HostContext, manifest: Manifest): HostTestStatus;
/** Whether the running version is the exact supported beta target (kept for callers that ask the range question). */
export { hostInRange };
