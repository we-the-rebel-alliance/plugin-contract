/**
 * Status per account (contract §5 and §11).
 *
 * `status` lists every alias with a `state` of `ready`, `needs_sign_in` or `error`, the alias's OpenCode integration
 * or MCP server, every credential the plugin can read for it, the owner once a probe has answered, and what the account
 * cannot do yet. A failure reason and a shortfall's words are one line of at most 160 characters, redacted: no URL query
 * string, no bearer token, no token-shaped text, no control character. The library never echoes what a provider said.
 *
 * `statusAnswer` assembles the whole answer, so a plugin's `status` handler is a short call to it with the versions,
 * the account states and the problems it already knows: no state kept between `register` and the handler, no shape
 * copied.
 */
import type { UnguardedAgentsResult } from "../access/agents.js";
import { type JsonSchema, type Manifest, type Owner } from "../manifest/types.js";
import type { AccountProfile } from "./profiles.js";
/** What an account can be. */
export declare const ACCOUNT_STATES: readonly ["ready", "needs_sign_in", "error"];
export type AccountState = (typeof ACCOUNT_STATES)[number];
/** Who can allow what an account lacks (contract §12). */
export declare const SHORTFALL_FIXES: readonly ["sign_in", "settings", "provider_admin", "none"];
export type ShortfallFix = (typeof SHORTFALL_FIXES)[number];
/**
 * What an account lacks for one act, and what would allow it (contract §12). `what` is in the person's words, one line
 * of at most 160 characters; `signIn` carries the answers to the plugin's own sign-in that would allow it.
 */
export interface Shortfall {
    /** In the person's words: "Google Calendar: change your events". */
    readonly what: string;
    /** Who can allow it. A host offers a sign-in only for `sign_in`. */
    readonly fix: ShortfallFix;
    /** Answers to the plugin's own sign-in that would allow it, such as `{ access: "write" }`. */
    readonly signIn?: Readonly<Record<string, unknown>> | undefined;
}
/** The most characters an identity value takes (contract §11). */
export declare const IDENTITY_MAX = 320;
/**
 * One credential OpenCode holds for an alias (contract §5 and §11). A host renames it with
 * `credential.update`; `active` says whether OpenCode uses it for that alias.
 */
export interface AccountCredential {
    /** The credential id OpenCode's `credential.update` takes. */
    readonly credentialID: string;
    /** True when OpenCode uses this credential for the alias. At most one credential per alias is active. */
    readonly active: boolean;
    /** The address the provider reports for this credential, when it reports one. */
    readonly email?: string | undefined;
    /** The workspace the provider reports for this credential, when it reports one. */
    readonly workspace?: string | undefined;
    /** The person's name at the provider for this credential, when it reports one. */
    readonly user?: string | undefined;
}
/**
 * The OpenCode and provider identity of an alias (contract §5 and §11). Every field is optional: a plugin reports
 * what it can read, and a host renames every credential it lists with OpenCode's `credential.update`.
 */
export interface AccountIdentity {
    /** The OpenCode integration id, for an `integration` plugin: `<name>` or `<name>-<alias>`. */
    readonly integrationID?: string | undefined;
    /** The MCP server name, for an `mcp` plugin: `<name>` or `<name>-<alias>`. */
    readonly server?: string | undefined;
    /** Every credential OpenCode holds for the alias that the plugin can read; at most one is active. */
    readonly credentials?: readonly AccountCredential[] | undefined;
}
/** One alias's state, as `probe` or the sign-in reports it. */
export interface AccountSignal extends AccountIdentity {
    readonly state: AccountState;
    readonly owner?: Owner | undefined;
    /** Why it is not ready. Cut to one line of 160 characters, and redacted. */
    readonly reason?: string | undefined;
    /** What the account cannot do yet, and what would allow each. */
    readonly shortfalls?: readonly Shortfall[] | undefined;
    /** Declared manifest `source.id` values turned off for this account; omit when empty. */
    readonly disabledSources?: readonly string[] | undefined;
}
/** One alias as status reports it. */
export interface AccountStatus extends AccountIdentity {
    readonly alias: string;
    readonly state: AccountState;
    readonly owner?: Owner | undefined;
    readonly reason?: string | undefined;
    /** What the account cannot do yet, and what would allow each. */
    readonly shortfalls?: readonly Shortfall[] | undefined;
    /** Declared manifest `source.id` values turned off for this account; omit when empty. */
    readonly disabledSources?: readonly string[] | undefined;
}
/** The most characters a reason takes (contract §11). */
export declare const REASON_MAX = 160;
/** A value redacted: URL query values, authorization credentials, token-shaped words, known secrets, and control characters. */
export declare function redactReason(reason: unknown): string;
/** One alias's status: its state, its identity when known, its owner, and a redacted one-line reason when it is not ready. */
export declare function accountStatus(alias: string, signal: AccountSignal | undefined): AccountStatus;
/**
 * Status for every alias the plugin has, in the order the options name them. A signal for an alias the plugin does not
 * have is ignored: status never invents an account.
 */
export declare function accountStatuses(accounts: readonly AccountProfile[], signals?: Readonly<Record<string, AccountSignal | undefined>>): readonly AccountStatus[];
/** The status of a plugin with no accounts: an empty list, never a `default` the person cannot sign in to. */
export declare const NO_ACCOUNTS: readonly AccountStatus[];
/** What `status` knows when it answers: the manifest, the versions, every alias's state, and the agents the rules miss. */
export interface StatusInput {
    readonly manifest: Manifest;
    /** The installed package's version. */
    readonly version: string;
    /** The OpenCode release the plugin runs on: `ctx.app.version`. */
    readonly hostVersion: string;
    /** One entry per alias, in the options' order. */
    readonly accounts: readonly AccountStatus[];
    /** Why the plugin is not ready before any account is asked: a failed registration, an unreadable agent list. */
    readonly problems?: readonly string[] | undefined;
    /** The agents whose own rules are wider than a generated rule: `await call.unguardedAgents()`. */
    readonly unguardedAgents: UnguardedAgentsResult;
}
/** The `status` answer (contract §11), as `STATUS_SCHEMA` describes it. */
export interface StatusAnswer {
    readonly name: string;
    readonly version: string;
    readonly host: {
        readonly version: string;
        readonly range: string;
        readonly tested: readonly string[];
        readonly note?: string | undefined;
    };
    readonly state: AccountState;
    readonly accounts: readonly AccountStatus[];
    readonly unguardedAgents: readonly string[];
    /** One redacted line a person can act on, or null when the plugin is ready. */
    readonly nextStep: string | null;
}
/**
 * The whole `status` answer from what the handler knows: the manifest, the installed and host versions, every alias's
 * state, the problems setup recorded, and what `call.unguardedAgents()` answered. `state` is `error` when there is a
 * problem or an account is in `error`, else `needs_sign_in` when an account is, else `ready`; a failed agent list is
 * one more problem, and its list is empty rather than a zero it did not read. `nextStep` is the first redacted problem,
 * the first error account's redacted reason (or a fallback naming its alias), the sign-in step for the first waiting
 * alias, or null. A handler needs no state of its own: it passes the values it has and answers this.
 */
export declare function statusAnswer(input: StatusInput): StatusAnswer;
/**
 * The JSON Schema of `status` (contract §11): the plugin's identity, the host range it runs on, its state, every alias's
 * state, identity and owner, the agents that lack the generated access rules, and a redacted next step. A plugin reuses
 * this constant for its `status` handler's output instead of copying the shape; `status` is required on every plugin.
 */
export declare const STATUS_SCHEMA: JsonSchema;
