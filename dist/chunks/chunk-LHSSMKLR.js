// @we-the-rebel-alliance/plugin-contract 0.0.0-beta. Built by scripts/build.mjs; do not edit.

// src/manifest/types.ts
var MANIFEST_VERSION = 1;
var OPENCODE_RANGE = ">=2.5.1 <2.7.0";
var TESTED_OPENCODE = "2.6.4";
var FLOOR_OPENCODE = "2.5.1";
function hostInRange(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version));
  if (match === null) return false;
  const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return major === 2 && minor === 6 || major === 2 && minor === 5 && patch >= 1;
}
var AUDIENCE_NAME = /^[a-z][a-z0-9._-]{0,63}$/;
var AUDIENCES_LIMIT = 16;
var SERVICE_PROTOCOL = 1;
var SERVICE_CAPABILITIES = ["ticket", "renewal", "wake", "delivery", "narrow", "announcement"];
var SERVICE_HOST_CAPABILITIES = ["service.ticket@1", "service.renewal@1", "service.wake@1", "service.delivery@1"];
var PLUGIN_NAME = /^[a-z0-9]{1,31}$/;
var EXTENSION_KEY = /^x-[a-z][a-z0-9-]*$/;
var METHOD_CLASSES = ["read", "write", "send", "share", "delete", "export", "admin"];
var METHOD_ACCOUNTS = ["optional", "none"];
var METHOD_EFFECTS = ["ask", "deny"];
function isSharePreview(method) {
  const bare = method.startsWith("mcp:") ? method.slice("mcp:".length) : method;
  return /^share_(?:[a-z0-9_]*_)?preview$/.test(bare);
}
var ACCOUNT_MECHANISMS = ["integration", "mcp", "local"];
var SOURCE_KINDS = ["events", "snapshot"];
var SOURCE_CATEGORIES = [
  "email",
  "chat",
  "meeting",
  "calendar",
  "session",
  "document",
  "file",
  "web",
  "work",
  "code",
  "social"
];
var SOURCE_SIGNALS = ["bus", "mcp-events", "webhook"];
var COST_CLASSES = ["free", "metered", "billed"];
var ACTION_EFFECTS = ["local", "notify", "spend", "irreversible"];
var ERROR_SURFACES = ["status"];
var BUS_EVENTS = ["changed", "status", "account"];
var TOOL_LIST_EVENTS = ["sign_in", "sign_out", "account_change", "credential_refresh"];
var MAX_BYTES_LIMIT = 1048576;
var MAX_BYTES_DEFAULT = 65536;
var SERVICE_ID_MAX = 128;
var SERVICE_LABEL_MAX = 64;
var SERVICE_NAME_MAX = 64;
var OWNER_ORGS_LIMIT = 5;
var THUMBNAIL_URL_MAX = 2048;
var DETAIL_FIELDS = ["external_id", "kind", "occurred_at", "url", "thread", "actors", "labels", "hash"];

export {
  MANIFEST_VERSION,
  OPENCODE_RANGE,
  TESTED_OPENCODE,
  FLOOR_OPENCODE,
  hostInRange,
  AUDIENCE_NAME,
  AUDIENCES_LIMIT,
  SERVICE_PROTOCOL,
  SERVICE_CAPABILITIES,
  SERVICE_HOST_CAPABILITIES,
  PLUGIN_NAME,
  EXTENSION_KEY,
  METHOD_CLASSES,
  METHOD_ACCOUNTS,
  METHOD_EFFECTS,
  isSharePreview,
  ACCOUNT_MECHANISMS,
  SOURCE_KINDS,
  SOURCE_CATEGORIES,
  SOURCE_SIGNALS,
  COST_CLASSES,
  ACTION_EFFECTS,
  ERROR_SURFACES,
  BUS_EVENTS,
  TOOL_LIST_EVENTS,
  MAX_BYTES_LIMIT,
  MAX_BYTES_DEFAULT,
  SERVICE_ID_MAX,
  SERVICE_LABEL_MAX,
  SERVICE_NAME_MAX,
  OWNER_ORGS_LIMIT,
  THUMBNAIL_URL_MAX,
  DETAIL_FIELDS
};
