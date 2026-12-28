/**
 * Runtime-managed dynamic accounts (contract §5).
 *
 * A plugin stores dynamically added accounts under `DYNAMIC_ACCOUNTS_STORAGE_KEY` in `ctx.storage`, merges them after
 * static `options.accounts`, re-registers through `registerAccounts`, and asks the host to reload integrations or MCP
 * servers. Removing a dynamic account drops it from storage and passes it in `removed` so `editor.remove?.(name)`
 * unregisters it without disturbing sibling accounts. Credentials themselves stay owned by OpenCode: a caller deletes
 * credentials separately via `DELETE /api/credential/<id>`.
 */
import { type JsonSchema, type Manifest } from "../manifest.js";
import { type AccountProfile } from "./profiles.js";
import { type AccountsContext, type AccountsRegistration, type RegisterAccountsRequest } from "./register.js";
/** Storage key holding the persisted dynamic account records. */
export declare const DYNAMIC_ACCOUNTS_STORAGE_KEY = "accounts.dynamic.v1";
/** Minimal storage interface matching OpenCode's `ctx.storage`. */
export interface AccountStorage {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
}
/** One persisted dynamic account record. */
export interface DynamicAccountRecord {
    readonly alias: string;
    readonly profile?: Readonly<Record<string, unknown>> | undefined;
    readonly label?: string | undefined;
    readonly ownerId?: string | undefined;
    readonly addedAt: string;
}
/** Valid dynamic records loaded from storage alongside any problems skipped without throwing. */
export interface LoadedDynamicAccounts {
    readonly records: readonly DynamicAccountRecord[];
    readonly problems: readonly string[];
    /** True when storage could not be read or held a non-array value; callers must not overwrite stored records. */
    readonly unreadable?: boolean | undefined;
}
/** Options accepted by `loadDynamicAccounts`. */
export interface LoadDynamicAccountsOptions {
    readonly key?: string | undefined;
    readonly staticAliases?: ReadonlySet<string> | readonly string[] | undefined;
    /** First configured account, used to cap rights on dynamically added accounts. */
    readonly baseAccount?: AccountProfile | undefined;
    /** Plugin options, used to resolve fallback rights defaults when `baseAccount` omits them. */
    readonly options?: Readonly<Record<string, unknown>> | undefined;
}
/** Context required by `createDynamicAccountsManager`. */
export interface DynamicAccountsContext extends AccountsContext {
    readonly storage: AccountStorage;
}
/** Request configuration for `createDynamicAccountsManager`. */
export interface DynamicAccountsRequest extends Omit<RegisterAccountsRequest, "dynamic" | "removed"> {
    readonly key?: string | undefined;
    readonly now?: (() => Date | string) | undefined;
}
/** Input accepted by `manager.add`. */
export interface DynamicAccountAddInput {
    readonly alias?: string | undefined;
    readonly profile?: Readonly<Record<string, unknown>> | undefined;
    readonly label?: string | undefined;
    readonly ownerId?: string | undefined;
}
/** Input accepted by `manager.remove`. */
export interface DynamicAccountRemoveInput {
    readonly alias: string;
}
/** One account entry returned by `manager.list`. */
export interface DynamicAccountEntry {
    readonly source: "static" | "dynamic";
    readonly alias: string;
    readonly name: string;
    readonly label?: string | undefined;
    readonly ownerId?: string | undefined;
}
/** Strict RPC output returned by `manager.add` (no `undefined` properties). */
export interface DynamicAccountAddOutput {
    readonly alias: string;
    readonly name: string;
    readonly addedAt: string;
    readonly label?: string | undefined;
    readonly ownerId?: string | undefined;
    readonly problems: readonly string[];
}
/** Strict RPC output returned by `manager.remove` (no `undefined` properties). */
export interface DynamicAccountRemoveOutput {
    readonly alias: string;
    readonly name: string;
    readonly removed: true;
    readonly problems: readonly string[];
}
/** Error codes returned by dynamic account operations. */
export type DynamicAccountErrorCode = "ACCOUNT_INVALID" | "ACCOUNT_DUPLICATE" | "ACCOUNT_UNKNOWN" | "ACCOUNT_STATIC" | "UNSUPPORTED";
/** Result wrapper returned by `add` and `remove`. */
export type DynamicAccountResult<T> = {
    readonly ok: true;
    readonly value: T;
} | {
    readonly ok: false;
    readonly code: DynamicAccountErrorCode;
    readonly what: string;
    readonly next: string;
};
/** Runtime manager for adding, removing, listing and syncing dynamic accounts. */
export interface DynamicAccountsManager {
    add(input?: DynamicAccountAddInput): Promise<DynamicAccountResult<DynamicAccountAddOutput>>;
    remove(input: DynamicAccountRemoveInput): Promise<DynamicAccountResult<DynamicAccountRemoveOutput>>;
    list(): Promise<readonly DynamicAccountEntry[]>;
    /** Synchronous snapshot of the active merged static and dynamic profiles, suitable for `register(..., { getAccounts })`. */
    profiles(): readonly AccountProfile[];
    sync(): Promise<AccountsRegistration>;
}
/** JSON Schema for `accounts_add` input. */
export declare const ACCOUNTS_ADD_SCHEMA: JsonSchema;
/** JSON Schema for `accounts_remove` input. */
export declare const ACCOUNTS_REMOVE_SCHEMA: JsonSchema;
/**
 * Load and validate dynamic account records from `storage`. Never throws on corrupt entries: invalid records are
 * skipped and described in `problems`.
 */
export declare function loadDynamicAccounts(storage: AccountStorage, manifest: Manifest, options?: LoadDynamicAccountsOptions): Promise<LoadedDynamicAccounts>;
/**
 * Create a manager for dynamically adding, removing, listing and syncing accounts at runtime.
 *
 * Pass `profiles: () => manager.profiles()` via `register(ctx, manifest, handlers, { getAccounts: () => manager.profiles() })`
 * so newly added or removed accounts take effect immediately in `resolveAccount` and status without a restart.
 */
export declare function createDynamicAccountsManager(context: DynamicAccountsContext, request: DynamicAccountsRequest): DynamicAccountsManager;
