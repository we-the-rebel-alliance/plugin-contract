/**
 * Closed allow-list policy for runtime-added (dynamic) account profiles.
 *
 * A dynamically added account may declare only a small, fixed set of non-network,
 * non-filesystem, non-environment fields, and may not request broader rights than
 * the plugin's first configured account. Settings that name addresses, hosts,
 * callback URIs, files, buckets, external CLI profiles, commands, or environment
 * variables belong strictly in static host configuration, never in `accounts_add`.
 */
import type { JsonSchema, Manifest } from "../manifest.js";
import type { AccountProfile } from "./profiles.js";
/** Closed list of top-level fields allowed inside a runtime-added account `profile`. */
export declare const DYNAMIC_ACCOUNT_PROFILE_FIELDS: readonly ["access", "mode", "method", "auth", "environment", "region", "accountId", "clientId", "attribution", "features", "scopes", "oauth"];
/** Closed list of fields allowed inside `profile.oauth` for a runtime-added account. */
export declare const DYNAMIC_OAUTH_FIELDS: readonly ["clientId"];
/** Context used to enforce that a dynamic account cannot request more rights than the first account. */
export interface DynamicAccountPolicyContext {
    readonly baseAccount?: AccountProfile | undefined;
    readonly options?: Readonly<Record<string, unknown>> | undefined;
}
/**
 * Copy omitted rights fields (`access`, `features`, `scopes`) from the first configured account
 * (falling back to global `options` or static schema defaults, never a plugin's broader dynamic default)
 * onto a dynamically added account profile. Only sets fields declared by the effective profile schema.
 */
export declare function inheritDynamicAccountRights(manifest: Manifest, profile: Readonly<Record<string, unknown>> | undefined, context?: DynamicAccountPolicyContext): Readonly<Record<string, unknown>> | undefined;
/**
 * Validate a runtime-added account `profile` against the contract's closed allow-list
 * and ensure it does not ask for broader rights than the first configured account.
 */
export declare function dynamicAccountProfileProblems(manifest: Manifest, profile: Readonly<Record<string, unknown>>, prefix?: string, context?: DynamicAccountPolicyContext): string[];
/**
 * Inspect the manifest's `options.properties.accounts.additionalProperties` schema for a plugin
 * that declares `accounts_add`, returning plain problem strings whenever it permits fields or
 * value shapes outside the closed allow-list.
 */
export declare function dynamicAccountProfileSchemaProblems(manifest: Manifest): string[];
/** Closed JSON Schema for `profile` inside `ACCOUNTS_ADD_SCHEMA`. */
export declare const DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA: JsonSchema;
