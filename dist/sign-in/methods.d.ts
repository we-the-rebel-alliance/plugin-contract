/**
 * The two rules every app needs before it draws a sign-in: which methods are ways in, in what order, and what device code
 * the instructions carry.
 */
import type { SignInMethod } from "./types.js";
/**
 * The device code in an attempt's instructions, such as `WDJB-MJHT` in "Enter code WDJB-MJHT on GitHub", or undefined.
 *
 * OpenCode has no structured device code; a plugin writes it in the instructions. This is OpenCode's own reading, and
 * the client also takes a `user_code` from the attempt's URL when the page carries one.
 */
export declare function deviceCode(instructions: string): string | undefined;
/**
 * One method a person can complete, or undefined for a method the client does not offer.
 *
 * An OAuth method needs an id and a label. A key method has no id in OpenCode; the client names it `key` and gives it the
 * label the plugin wrote, or "API key" when it wrote none.
 */
export declare function signInMethod(value: unknown): SignInMethod | undefined;
/**
 * The methods in the order a person sees them: OpenCode's own order, except that a key is last. The first method is the
 * main way in and the rest are the other ways. The order is stable, so two equal methods never swap.
 */
export declare function orderMethods(methods: readonly SignInMethod[]): readonly SignInMethod[];
