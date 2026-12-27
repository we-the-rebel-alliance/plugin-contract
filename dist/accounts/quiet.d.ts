/**
 * Quiet-until-connected helpers so plugins with no connected account register no skills or prompt lines, keeping cold
 * start, memory and per-question prompt overhead near zero when many plugins are installed.
 */
import type { AccountStatus } from "./status.js";
/**
 * True when at least one account is in the `ready` state.
 *
 * Plugins should gate skill and prompt registrations on this check so disconnected plugins add no skills or prompt
 * lines.
 */
export declare function hasConnectedAccount(accounts: readonly Pick<AccountStatus, "state">[]): boolean;
export interface QuietSurfaceOptions {
    /** Initial connection state. When false, `register` is not called until `setConnected(true)`. */
    readonly connected: boolean;
    /**
     * Register the plugin's skills or prompt contributions, returning an optional disposer invoked when the plugin
     * disconnects or the surface is disposed. Do not call `setConnected` or `dispose` re-entrantly from inside
     * `register` or its returned disposer.
     */
    readonly register: () => Promise<(() => Promise<void> | void) | void> | (() => Promise<void> | void) | void;
}
export interface QuietSurface {
    /** True while the optional surface is currently registered. */
    readonly active: boolean;
    /**
     * Transition the surface to match the current connection state. Serialised so concurrent calls never double-register
     * or leave a stale registration behind.
     */
    setConnected(connected: boolean): Promise<void>;
    /** Dispose any active registration and prevent future activation. */
    dispose(): Promise<void>;
}
/**
 * Manage optional skills or prompt lines that stay unregistered until at least one account is connected.
 */
export declare function createQuietSurface(options: QuietSurfaceOptions): Promise<QuietSurface>;
