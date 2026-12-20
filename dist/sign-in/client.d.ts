import type { SignInClient, SignInOptions } from "./types.js";
/**
 * The five-call client. `options.url` is the OpenCode server; `options.directory` names the folder whose engine answers.
 */
export declare function createSignIn(options: SignInOptions): SignInClient;
