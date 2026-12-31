/** What activation needs: a predicate, a bound, and a clock and sleep a test can replace. */
export interface ActivationOptions {
    readonly isActive: () => boolean | Promise<boolean>;
    readonly timeoutMs?: number | undefined;
    readonly pollMs?: number | undefined;
    readonly now?: (() => number) | undefined;
    readonly sleep?: ((ms: number) => Promise<void>) | undefined;
}
/**
 * Queue the activation prompt without resuming a model turn. The session's plugin instance is acquired from the prompt
 * admission; a rejected prompt propagates as a host failure instead of being swallowed.
 */
export declare function requestActivation(host: {
    readonly sessions: {
        prompt(input: Record<string, unknown>): Promise<unknown>;
    };
}, sessionID: string): Promise<void>;
/** Wait until the plugin is active, and refuse at the bound. */
export declare function waitForActivation(options: ActivationOptions): Promise<void>;
