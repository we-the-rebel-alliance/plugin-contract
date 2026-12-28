/**
 * `manifest`: the v2 `capabilities` key (contract §4).
 *
 *   const installed = readInstalledManifest("/path/to/node_modules/@scope/plugin", { version: "1.2.3" })
 *   if (installed.ok) installed.value.hash   // "sha256:…": a grant stores it; a changed manifest asks again
 *
 * The manifest is read from the installed package on disk, validated strictly and hashed. Nothing said over RPC is
 * trusted as a manifest. The schema is `MANIFEST_SCHEMA`; `npm run build` writes its JSON Schema to
 * `dist/schemas/capabilities.json`.
 */
export { canonicalJson, manifestHash } from "./manifest/canonical.ts"
export { ownerOrgProblems, ownerProblems, SCHEME_QUALIFIED } from "./manifest/owner.ts"
export { resolveSourceCategory, sourceCategoryOf } from "./manifest/category.ts"
export { identityServiceOf, productOf } from "./manifest/service.ts"
export { hostInRange } from "./manifest/types.ts"
export { hostMatches, thumbnailUrlProblems } from "./manifest/thumbnail.ts"
export { eventUrlAllowed, FORBIDDEN_URL_SCHEMES, URL_SCHEME_PATTERN, URL_SCHEMES_MAX, urlSchemeOf, urlSchemeProblem } from "./manifest/url-schemes.ts"
export {
  checkManifest,
  findAction,
  findInstalledPackage,
  findMethod,
  findSource,
  manifestProblems,
  MANIFEST_SCHEMA,
  maxBytesOf,
  methodAccounts,
  readInstalledManifest,
} from "./manifest/schema.ts"
export {
  ACTION_EFFECTS,
  ACTION_EVENT_FIELDS,
  ACCOUNT_MECHANISMS,
  AUDIENCE_NAME,
  AUDIENCES_LIMIT,
  BUS_EVENTS,
  COST_CLASSES,
  DETAIL_FIELDS,
  ERROR_SURFACES,
  EXTENSION_KEY,
  MANIFEST_VERSION,
  MAX_BYTES_DEFAULT,
  MAX_BYTES_LIMIT,
  METHOD_ACCOUNTS,
  METHOD_CLASSES,
  METHOD_EFFECTS,
  OPENCODE_RANGE,
  OWNER_ORGS_LIMIT,
  PLUGIN_NAME,
  SERVICE_CAPABILITIES,
  SERVICE_HOST_CAPABILITIES,
  SERVICE_ID_MAX,
  SERVICE_LABEL_MAX,
  SERVICE_NAME_MAX,
  SERVICE_PROTOCOL,
  SCOPE_KEY_KINDS,
  SOURCE_CATEGORIES,
  SOURCE_KINDS,
  SOURCE_SIGNALS,
  TESTED_OPENCODE,
  THUMBNAIL_URL_MAX,
  TOOL_LIST_EVENTS,
  isSharePreview,
} from "./manifest/types.ts"
export type {
  ActionAppliesTo,
  ActionEffect,
  ActionEventBinding,
  ActionEventField,
  ActionItem,
  AccountAttribution,
  AccountMechanism,
  AccountsInfo,
  BusEvent,
  Cadence,
  Cost,
  CostClass,
  Detail,
  DetailField,
  Egress,
  ErrorItem,
  ErrorSurface,
  HostRange,
  Icon,
  InstalledManifest,
  JsonSchema,
  Manifest,
  ManifestEvents,
  MethodAccounts,
  MethodClass,
  MethodEffect,
  MethodItem,
  Owner,
  OwnerOrg,
  PluginInfo,
  ParamBinding,
  ParamSpec,
  Price,
  Scope,
  ScopeCardinality,
  ScopeKey,
  ScopeKeyDescriptor,
  ScopeKeyKind,
  Service,
  ServiceCapability,
  ServiceInfo,
  HostServiceCapability,
  SourceCategory,
  SourceCategoryResolution,
  SourceCategoryVia,
  SourceDailyLimit,
  SourceEvents,
  SourceItem,
  SourceKind,
  SourceSignal,
  SourceSnapshot,
  Suggest,
  TelemetryInfo,
  ToolList,
  ToolListEvent,
  Vendor,
} from "./manifest/types.ts"
export { consentProjection, consentHash } from "./manifest/schema.ts"
