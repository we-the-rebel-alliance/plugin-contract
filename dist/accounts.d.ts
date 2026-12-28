/**
 * `accounts`: profiles, names, registration, `account` resolution and status (contract §5).
 *
 *   const plan = accountsOf(manifest, options)            // every alias, its profile, its mechanism
 *   await registerAccounts(ctx, { manifest, options, auth }) // one integration or MCP server per alias
 *   const named = resolveAccount(plan.value.accounts, { account }) // the alias, or ACCOUNT_REQUIRED/UNKNOWN
 *   accountStatuses(plan.value.accounts, signals)        // one entry per alias
 *   statusAnswer({ manifest, version, hostVersion, accounts, unguardedAgents }) // the whole status answer
 *   createAccountTelemetry(manifest, { path }).record(statuses) // sign-in, sign-out and needs-sign-in events
 *   signInPage({ title, body })                          // the one callback page, in the deployment's brand
 *
 * OpenCode holds the credentials; this module only declares and names them. The mechanism is `integration` (the
 * plugin holds them), `mcp` (the vendor's MCP server holds them, with its own OAuth) or `local` (the machine's
 * identity).
 */
export type { SignInBrand } from "./accounts/brand.js";
export { signInPage } from "./accounts/sign-in-page.js";
export type { SignInPageInput } from "./accounts/sign-in-page.js";
export { ALIAS_PATTERN, DEFAULT_ALIAS, aliasProblem, generateAccountAlias, isAlias } from "./accounts/alias.js";
export { DYNAMIC_ACCOUNT_PROFILE_FIELDS, DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA, DYNAMIC_OAUTH_FIELDS, dynamicAccountProfileProblems, dynamicAccountProfileSchemaProblems, inheritDynamicAccountRights, } from "./accounts/dynamic-policy.js";
export type { DynamicAccountPolicyContext } from "./accounts/dynamic-policy.js";
export { ACCOUNTS_ADD_SCHEMA, ACCOUNTS_REMOVE_SCHEMA, DYNAMIC_ACCOUNTS_STORAGE_KEY, createDynamicAccountsManager, loadDynamicAccounts, } from "./accounts/dynamic.js";
export type { AccountStorage, DynamicAccountAddInput, DynamicAccountAddOutput, DynamicAccountEntry, DynamicAccountErrorCode, DynamicAccountRecord, DynamicAccountRemoveInput, DynamicAccountRemoveOutput, DynamicAccountResult, DynamicAccountsContext, DynamicAccountsManager, DynamicAccountsRequest, LoadDynamicAccountsOptions, LoadedDynamicAccounts, } from "./accounts/dynamic.js";
export { accountLabel, accountName } from "./accounts/names.js";
export { accountsOf, hasAccount, localIdentity } from "./accounts/profiles.js";
export type { AccountProfile, AccountsPlan } from "./accounts/profiles.js";
export { disableMcpConfig, registerAccounts } from "./accounts/register.js";
export type { AccountsContext, AccountsRegistration, IntegrationEditor, IntegrationMethodRegistration, MCPEditor, MCPServerConfig, RegisterAccountsRequest, RegisteredAccount, } from "./accounts/register.js";
export { aliasesSentence, resolveAccount } from "./accounts/resolve.js";
export type { AccountCode, ResolvedAccount } from "./accounts/resolve.js";
export { ACCOUNT_STATES, accountStatus, accountStatuses, IDENTITY_MAX, NO_ACCOUNTS, REASON_MAX, redactReason, SHORTFALL_FIXES, STATUS_SCHEMA, statusAnswer } from "./accounts/status.js";
export type { AccountCredential, AccountIdentity, AccountSignal, AccountState, AccountStatus, Shortfall, ShortfallFix, StatusAnswer, StatusInput } from "./accounts/status.js";
export { createAccountTelemetry } from "./accounts/telemetry.js";
export type { AccountEventType, AccountTelemetry, AccountTelemetryTrace, AccountTelemetryWiring } from "./accounts/telemetry.js";
export { resolveCredential } from "./credentials.js";
export type { AccountCredentialValue, CredentialSource } from "./credentials.js";
export { OAUTH_CLIENT_OPTIONS_SCHEMA, oauthClientOptions, openCodeOAuthConfig, registerOAuthClientFromMetadata } from "./accounts/oauth.js";
export type { OAuthClientConfig, OAuthClientMetadataStorage, OAuthClientOptions, OAuthClientRegistrationRequest, StoredOAuthClientRegistration } from "./accounts/oauth.js";
export { createQuietSurface, hasConnectedAccount } from "./accounts/quiet.js";
export type { QuietSurface, QuietSurfaceOptions } from "./accounts/quiet.js";
export { resolveActiveConnectionId } from "./accounts/connection.js";
export type { ActiveConnectionHost, ResolveActiveConnectionOptions } from "./accounts/connection.js";
