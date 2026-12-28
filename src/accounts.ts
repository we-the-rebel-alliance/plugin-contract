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
export type { SignInBrand } from "./accounts/brand.ts"
export { signInPage } from "./accounts/sign-in-page.ts"
export type { SignInPageInput } from "./accounts/sign-in-page.ts"
export { ALIAS_PATTERN, DEFAULT_ALIAS, aliasProblem, generateAccountAlias, isAlias } from "./accounts/alias.ts"
export {
  DYNAMIC_ACCOUNT_PROFILE_FIELDS,
  DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA,
  DYNAMIC_OAUTH_FIELDS,
  dynamicAccountProfileProblems,
  dynamicAccountProfileSchemaProblems,
  inheritDynamicAccountRights,
} from "./accounts/dynamic-policy.ts"
export type { DynamicAccountPolicyContext } from "./accounts/dynamic-policy.ts"
export {
  ACCOUNTS_ADD_SCHEMA,
  ACCOUNTS_REMOVE_SCHEMA,
  DYNAMIC_ACCOUNTS_STORAGE_KEY,
  createDynamicAccountsManager,
  loadDynamicAccounts,
} from "./accounts/dynamic.ts"
export type {
  AccountStorage,
  DynamicAccountAddInput,
  DynamicAccountAddOutput,
  DynamicAccountEntry,
  DynamicAccountErrorCode,
  DynamicAccountRecord,
  DynamicAccountRemoveInput,
  DynamicAccountRemoveOutput,
  DynamicAccountResult,
  DynamicAccountsContext,
  DynamicAccountsManager,
  DynamicAccountsRequest,
  LoadDynamicAccountsOptions,
  LoadedDynamicAccounts,
} from "./accounts/dynamic.ts"
export { accountLabel, accountName } from "./accounts/names.ts"
export { accountsOf, hasAccount, localIdentity } from "./accounts/profiles.ts"
export type { AccountProfile, AccountsPlan } from "./accounts/profiles.ts"
export { disableMcpConfig, registerAccounts } from "./accounts/register.ts"
export type {
  AccountsContext,
  AccountsRegistration,
  IntegrationEditor,
  IntegrationMethodRegistration,
  MCPEditor,
  MCPServerConfig,
  RegisterAccountsRequest,
  RegisteredAccount,
} from "./accounts/register.ts"
export { aliasesSentence, resolveAccount } from "./accounts/resolve.ts"
export type { AccountCode, ResolvedAccount } from "./accounts/resolve.ts"
export { ACCOUNT_STATES, accountStatus, accountStatuses, IDENTITY_MAX, NO_ACCOUNTS, REASON_MAX, redactReason, SHORTFALL_FIXES, STATUS_SCHEMA, statusAnswer } from "./accounts/status.ts"
export type { AccountCredential, AccountIdentity, AccountSignal, AccountState, AccountStatus, Shortfall, ShortfallFix, StatusAnswer, StatusInput } from "./accounts/status.ts"
export { createAccountTelemetry } from "./accounts/telemetry.ts"
export type { AccountEventType, AccountTelemetry, AccountTelemetryTrace, AccountTelemetryWiring } from "./accounts/telemetry.ts"
export { resolveCredential } from "./credentials.ts"
export type { AccountCredentialValue, CredentialSource } from "./credentials.ts"
export { OAUTH_CLIENT_OPTIONS_SCHEMA, oauthClientOptions, openCodeOAuthConfig, registerOAuthClientFromMetadata } from "./accounts/oauth.ts"
export type { OAuthClientConfig, OAuthClientMetadataStorage, OAuthClientOptions, OAuthClientRegistrationRequest, StoredOAuthClientRegistration } from "./accounts/oauth.ts"
export { createQuietSurface, hasConnectedAccount } from "./accounts/quiet.ts"
export type { QuietSurface, QuietSurfaceOptions } from "./accounts/quiet.ts"
export { resolveActiveConnectionId } from "./accounts/connection.ts"
export type { ActiveConnectionHost, ResolveActiveConnectionOptions } from "./accounts/connection.ts"
