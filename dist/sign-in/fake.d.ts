/**
 * A fake OpenCode for an app's sign-in tests, with the routes and the quirks the client is written against.
 *
 * It serves `/api/integration` in memory: an integration's methods, an OAuth attempt's start and status, a code or a
 * pasted redirect, a key, and a cancel. An `auto` attempt stays pending until a test settles it, and an empty `complete`
 * on a pending `auto` attempt answers 500, as OpenCode 2.4.5 does. A test can therefore prove that the client never
 * finishes an automatic attempt with an empty `/complete`.
 *
 * The fake answers the same `{ location, data }` envelope as OpenCode's server, so the client reads it as it reads a
 * real one. Pass `fake.fetch` to `createSignIn({ fetch: fake.fetch })`.
 */
import type { SignInField } from "./types.js";
/** One OAuth method a fake integration offers. */
export interface FakeOAuthMethod {
    readonly type: "oauth";
    readonly id: string;
    readonly label?: string;
    readonly form?: readonly SignInField[];
    /** `auto` starts its own callback; `code` waits for a code. Default: `auto`. */
    readonly mode?: "auto" | "code";
    readonly url?: string;
    readonly instructions?: string;
    /** The code a `code` method accepts, or the redirect a `paste` attempt accepts. Default: any non-empty code. */
    readonly code?: string;
    /** An `auto` attempt that also accepts the redirect URL from a browser as its code. */
    readonly paste?: boolean;
    /** The attempt's lifetime. Default: 10 minutes. */
    readonly expiresInMs?: number;
}
/** One key method a fake integration offers. */
export interface FakeKeyMethod {
    readonly type: "key";
    readonly label?: string;
    readonly form?: readonly SignInField[];
    /** The key the method accepts. Default: any non-empty key. */
    readonly key?: string;
}
/** A method the client lists but does not offer, so a test can prove it is dropped. */
export interface FakeOtherMethod {
    readonly type: "env" | "command" | "external";
    readonly id?: string;
    readonly label?: string;
    readonly names?: readonly string[];
    readonly command?: readonly string[];
    readonly form?: readonly SignInField[];
}
export type FakeMethod = FakeOAuthMethod | FakeKeyMethod | FakeOtherMethod;
/** One integration the fake lists. */
export interface FakeIntegration {
    readonly id: string;
    readonly name?: string;
    readonly methods: readonly FakeMethod[];
}
/** One request the fake answered. */
export interface FakeCall {
    readonly method: string;
    readonly path: string;
    readonly body?: unknown;
}
/** One attempt the fake holds. */
export interface FakeAttempt {
    readonly integration: string;
    readonly attemptID: string;
    readonly methodID: string;
    readonly mode: "auto" | "code";
    readonly paste: boolean;
    readonly status: "pending" | "complete" | "failed" | "expired";
    readonly url: string;
    readonly instructions: string;
    readonly createdAt: number;
    readonly expiresAt: number;
    readonly message?: string;
}
/** How a test settles an attempt. */
export type FakeSettlement = {
    readonly integration: string;
    readonly attemptID: string;
    readonly status: "complete" | "expired";
} | {
    readonly integration: string;
    readonly attemptID: string;
    readonly status: "failed";
    readonly message: string;
};
/** The fake's handle. */
export interface FakeOpenCode {
    /** The address to pass to `createSignIn`; it is never reached because `fetch` answers. */
    readonly url: string;
    /** The fetch to pass to `createSignIn`. */
    readonly fetch: typeof fetch;
    /** Every request the fake answered, in order. */
    readonly calls: readonly FakeCall[];
    /** Add or replace one integration. */
    add(integration: FakeIntegration): void;
    /** Remove one integration. Its attempts stay until they expire or are cancelled. */
    remove(integration: string): void;
    /** Settle one pending attempt. False when the fake does not hold it as pending. */
    settle(settlement: FakeSettlement): boolean;
    /** The attempts the fake holds now. */
    attempts(): readonly FakeAttempt[];
}
/** What a fake starts with. */
export interface FakeOpenCodeOptions {
    readonly integrations?: readonly FakeIntegration[];
}
/** Build a fake OpenCode. */
export declare function fakeOpenCode(options?: FakeOpenCodeOptions): FakeOpenCode;
