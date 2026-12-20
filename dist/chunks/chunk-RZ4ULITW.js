// @we-the-rebel-alliance/plugin-contract 0.0.0-beta. Built by scripts/build.mjs; do not edit.
import {
  paramSchemaProblems
} from "./chunk-SRWXWC45.js";
import {
  inlineOutputSchema,
  isExtensionOutput,
  isOutputName
} from "./chunk-AS3IUVQX.js";
import {
  ERROR_CODES,
  EVENT_KINDS,
  FACT_TYPES,
  URL_SCHEMES_MAX,
  isEventKindIn,
  urlSchemeProblem
} from "./chunk-VJVCF4DZ.js";
import {
  _enum,
  array,
  boolean,
  discriminatedUnion,
  fromJSONSchema,
  literal,
  looseObject,
  number,
  record,
  strictObject,
  string,
  toJSONSchema,
  union,
  unknown
} from "./chunk-S5NTRWWY.js";
import {
  ACCOUNT_MECHANISMS,
  ACTION_EFFECTS,
  AUDIENCES_LIMIT,
  AUDIENCE_NAME,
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
  PLUGIN_NAME,
  SERVICE_CAPABILITIES,
  SERVICE_HOST_CAPABILITIES,
  SERVICE_ID_MAX,
  SERVICE_LABEL_MAX,
  SERVICE_NAME_MAX,
  SERVICE_PROTOCOL,
  SOURCE_CATEGORIES,
  SOURCE_SIGNALS,
  TESTED_OPENCODE,
  TOOL_LIST_EVENTS,
  hostInRange,
  isSharePreview
} from "./chunk-LHSSMKLR.js";

// src/manifest/canonical.ts
import { createHash } from "node:crypto";
function canonicalJson(value) {
  return write(value, /* @__PURE__ */ new Set());
}
function write(value, seen) {
  if (value === null) return "null";
  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) throw new Error("canonical JSON cannot represent a number that is not finite");
      return Object.is(value, -0) ? "0" : JSON.stringify(value);
    case "undefined":
      return "null";
    case "object":
      break;
    default:
      throw new Error(`canonical JSON cannot represent a ${typeof value}`);
  }
  const object = value;
  if (seen.has(object)) throw new Error("canonical JSON cannot represent a cycle");
  seen.add(object);
  try {
    if (Array.isArray(value)) return `[${value.map((item) => write(item, seen)).join(",")}]`;
    const record2 = value;
    const entries = [];
    for (const key of Object.keys(record2).sort()) {
      const item = record2[key];
      if (item === void 0) continue;
      entries.push(`${JSON.stringify(key)}:${write(item, seen)}`);
    }
    return `{${entries.join(",")}}`;
  } finally {
    seen.delete(object);
  }
}
function manifestHash(value) {
  return `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}`;
}

// src/manifest/category.ts
var SOURCE_CATEGORY_TOKENS = {
  email: ["email", "emails", "mail", "mails", "mailbox", "mailboxes", "imap", "smtp"],
  chat: ["chat", "chats", "channel", "channels", "dm", "dms", "messaging"],
  meeting: ["meeting", "meetings", "interview", "interviews", "recording", "recordings", "call", "calls", "transcript", "transcripts"],
  calendar: ["calendar", "calendars", "agenda", "agendas", "schedule", "schedules"],
  session: ["session", "sessions"],
  document: ["doc", "docs", "document", "documents", "page", "pages", "note", "notes", "wiki", "wikis", "envelope", "envelopes"],
  file: ["file", "files", "drive", "drives", "folder", "folders", "attachment", "attachments"],
  web: ["url", "urls", "web", "webpage", "webpages", "site", "sites", "link", "links", "bookmark", "bookmarks"],
  work: ["issue", "issues", "ticket", "tickets", "task", "tasks", "todo", "todos", "crm", "deal", "deals", "pipeline", "pipelines"],
  code: ["code", "repo", "repos", "repository", "repositories", "commit", "commits", "pr", "prs"],
  social: ["social", "post", "posts", "timeline", "timelines"]
};
var READS_CATEGORY = {
  meeting: "meeting",
  session: "session",
  bookmark: "web",
  issue: "work",
  task: "work",
  pr: "code",
  commit: "code",
  doc: "document",
  file: "file"
};
var OUTPUT_CATEGORY = {
  agenda: "calendar",
  links: "web",
  note: "document",
  image: "file"
};
var TOKEN_TO_CATEGORY = (() => {
  const map = /* @__PURE__ */ new Map();
  for (const category of SOURCE_CATEGORIES) {
    for (const token of SOURCE_CATEGORY_TOKENS[category]) {
      map.set(token, category);
    }
  }
  return map;
})();
function isSourceCategory(value) {
  return typeof value === "string" && SOURCE_CATEGORIES.includes(value);
}
function tokensOf(text) {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length > 0);
}
function capabilityTokens(id) {
  const dot = id.indexOf(".");
  if (dot < 0) return [];
  return tokensOf(id.slice(dot + 1));
}
function serviceTokens(service2) {
  if (typeof service2 === "string") return tokensOf(service2);
  if (service2 !== void 0 && typeof service2 === "object") {
    return [...tokensOf(service2.id), ...tokensOf(service2.label)];
  }
  return [];
}
function matchTokens(tokens, via) {
  const found = /* @__PURE__ */ new Set();
  for (const token of tokens) {
    const category = TOKEN_TO_CATEGORY.get(token);
    if (category !== void 0) found.add(category);
  }
  if (found.size === 0) return void 0;
  const candidates = SOURCE_CATEGORIES.filter((category) => found.has(category));
  if (candidates.length === 1) return { ok: true, category: candidates[0], via };
  return { ok: false, reason: "ambiguous", candidates, via };
}
function resolveSourceCategory(source2) {
  if (isSourceCategory(source2.category)) {
    return { ok: true, category: source2.category, via: "declared" };
  }
  if (source2.kind === "events") {
    const fromReads = READS_CATEGORY[source2.reads];
    if (fromReads !== void 0) return { ok: true, category: fromReads, via: "reads" };
  } else {
    const fromOutput = OUTPUT_CATEGORY[source2.output];
    if (fromOutput !== void 0) return { ok: true, category: fromOutput, via: "output" };
  }
  const fromId = matchTokens(capabilityTokens(source2.id), "id");
  if (fromId !== void 0) return fromId;
  const fromService = matchTokens(serviceTokens(source2.service), "service");
  if (fromService !== void 0) return fromService;
  return { ok: false, reason: "unmatched" };
}
function sourceCategoryOf(source2) {
  const resolved = resolveSourceCategory(source2);
  return resolved.ok ? resolved.category : void 0;
}

// src/manifest/service.ts
function productOf(source2) {
  return typeof source2.service === "object" ? source2.service : void 0;
}
function identityServiceOf(source2) {
  return typeof source2.service === "string" ? source2.service : void 0;
}

// src/manifest/schema.ts
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var METHOD_NAME = /^[a-z][a-z0-9_]*$/;
var MCP_METHOD_NAME = /^mcp:(?:[A-Za-z0-9][A-Za-z0-9_.-]{0,99}|\*)$/;
var SOURCE_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/;
var SOURCE_PREFIX = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$/;
var SCOPE_KEY = /^[a-z][a-z0-9_]{0,31}$/;
var OPERATION = /^[A-Za-z][A-Za-z0-9._-]{0,199}$/;
var HOST = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
var SCHEME = /^[a-z][a-z0-9+.-]{0,31}$/;
var SERVICE_NAME = /^(?!(?:mailto|tel|domain|http|https|urn|email)$)[a-z](?:[a-z0-9-]*[a-z0-9])?$/;
var VENDOR_ID = /^[a-z][a-z0-9-]{0,31}$/;
var DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
var ICON_TYPE = /^image\/[a-z0-9][a-z0-9.+-]*$/;
var FILE_PATH = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*\.md$/;
var CATALOGUE_PATH = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*\.json$/;
var SHA256_HEX = /^[0-9a-f]{64}$/;
var PRICE_PER = /^[a-z][a-z0-9-]{0,31}$/;
var ERROR_CODE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
var PROFILE_REF = "#/options/properties/accounts/additionalProperties";
var nonEmpty = (max) => string().min(1).max(max);
var vendor = strictObject({
  id: string().regex(VENDOR_ID, { error: "must be a lowercase vendor id such as google" }),
  name: nonEmpty(80),
  domain: string().regex(DOMAIN, { error: "must be a domain such as google.com, with no scheme or path" })
}).describe("Who makes the provider the plugin talks to.");
var icon = strictObject({
  src: string().min(1).max(200).describe("A path inside the installed package, such as assets/icon.svg."),
  type: string().regex(ICON_TYPE, { error: "must be an image MIME type such as image/svg+xml" })
}).describe("One icon the package ships.");
var host = strictObject({
  opencode: literal(OPENCODE_RANGE, { error: `must be exactly "${OPENCODE_RANGE}" in version 1 of the contract` }),
  tested: array(string().min(1).max(40)).min(1).describe(`The OpenCode releases CI ran. It includes ${TESTED_OPENCODE}.`)
}).superRefine((value, context) => {
  if (!value.tested.includes(TESTED_OPENCODE)) context.addIssue({ code: "custom", path: ["tested"], message: `must include ${TESTED_OPENCODE}, the release this contract is tested on` });
  for (const release of value.tested) {
    if (!RELEASE.test(release) || !hostInRange(release)) {
      context.addIssue({ code: "custom", path: ["tested"], message: `must list released OpenCode versions inside ${OPENCODE_RANGE}` });
    }
  }
  if (new Set(value.tested).size !== value.tested.length) context.addIssue({ code: "custom", path: ["tested"], message: "must not repeat a release" });
}).describe("The OpenCode range, and the releases the plugin was tested on.");
var RELEASE = /^\d+\.\d+\.\d+$/;
var HISTORICAL_OPENCODE_RANGES = [">=2.4.5 <2.6.0", ">=2.5.1 <2.6.0", ">=2.4.1 <2.5.0"];
function hostInDeclaredRange(range, version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version));
  if (match === null) return false;
  const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (range === OPENCODE_RANGE) return hostInRange(version);
  if (range === ">=2.4.5 <2.6.0") return major === 2 && minor === 5 && patch >= 1 || major === 2 && minor === 4 && patch >= 5;
  if (range === ">=2.5.1 <2.6.0") return major === 2 && minor === 5 && patch >= 1;
  if (range === ">=2.4.1 <2.5.0") return major === 2 && minor === 4 && patch >= 1;
  return false;
}
var hostHistorical = strictObject({
  opencode: union([
    literal(OPENCODE_RANGE),
    literal(HISTORICAL_OPENCODE_RANGES[0]),
    literal(HISTORICAL_OPENCODE_RANGES[1]),
    literal(HISTORICAL_OPENCODE_RANGES[2])
  ], { error: `must be "${OPENCODE_RANGE}" or a prior contract range` }),
  tested: array(string().min(1).max(40)).min(1).describe("The OpenCode releases CI ran, each inside the declared range.")
}).superRefine((value, context) => {
  for (const release of value.tested) {
    if (!RELEASE.test(release) || !hostInDeclaredRange(value.opencode, release)) {
      context.addIssue({ code: "custom", path: ["tested"], message: `must list released OpenCode versions inside ${value.opencode}` });
    }
  }
  if (new Set(value.tested).size !== value.tested.length) context.addIssue({ code: "custom", path: ["tested"], message: "must not repeat a release" });
}).describe("The OpenCode range, and the releases the plugin was tested on.");
var pluginOn = (hostSchema) => strictObject({
  name: string().regex(PLUGIN_NAME, { error: "must be 1 to 31 lowercase letters or digits, with no hyphen" }),
  title: nonEmpty(80),
  summary: nonEmpty(300),
  vendor,
  icons: array(icon).min(1).describe("At least one icon; a consumer picks the size it needs."),
  host: hostSchema
}).describe("The plugin's identity, title, summary, vendor, icons and OpenCode range.");
var plugin = pluginOn(host);
var pluginHistorical = pluginOn(hostHistorical);
var ATTRIBUTION_HEADER = /^[A-Za-z][A-Za-z0-9-]{0,63}$/;
var accountsAttribution = strictObject({
  kind: _enum(["none", "on_behalf_of"]),
  header: string().regex(ATTRIBUTION_HEADER, { error: "must be an HTTP header name such as X-On-Behalf-Of" }).optional()
}).superRefine((value, context) => {
  if (value.kind === "none" && value.header !== void 0) {
    context.addIssue({ code: "custom", path: ["header"], message: 'cannot declare header when attribution.kind is "none"' });
  }
});
var accountsInfo = strictObject({
  via: _enum(ACCOUNT_MECHANISMS),
  profile: strictObject({ $ref: literal(PROFILE_REF, { error: `must be { "$ref": "${PROFILE_REF}" }` }) }).describe("A JSON-Schema $ref to the profile schema in options.").optional(),
  owner: string().regex(SCHEME, { error: "must be a scheme such as mailto" }),
  attribution: accountsAttribution.optional()
}).describe("How accounts work. Absent: the plugin signs in to nothing.");
var EGRESS_HOST = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
var egressHost = string().min(1).max(253, { error: "must be at most 253 characters, the longest a DNS name may be" }).regex(EGRESS_HOST, {
  error: "must be a lowercase DNS name ending in a name label with a letter, or *. before one for its subdomains, with no scheme, port or path and no IPv4 address"
}).describe("A host the plugin calls.");
var egress = strictObject({
  hosts: array(egressHost).min(1).describe("Every host the plugin's code, or a binary it runs, calls to read or act. Not a host it only displays as a link."),
  authorization: array(egressHost).describe("The authorisation server and token endpoint hosts a sign-in uses. Empty when sign-in is a key.")
}).superRefine((value, context) => {
  for (const field of ["hosts", "authorization"]) {
    if (new Set(value[field]).size !== value[field].length) {
      context.addIssue({ code: "custom", path: [field], message: "must not repeat a host" });
    }
  }
}).describe("The hosts the plugin calls, and the authorisation server a sign-in uses. Absent: it declares none.");
var methodName = string().refine((value) => METHOD_NAME.test(value) || MCP_METHOD_NAME.test(value), {
  error: "must be a method name such as events_list, or mcp:<tool> / mcp:*"
});
var methodItem = strictObject({
  class: _enum(METHOD_CLASSES),
  description: string().min(1).optional().describe("The tool's description. Not on mcp:*, which has no one tool."),
  input: record(string(), unknown()).optional().describe("The tool's input, as JSON Schema 2020-12. Not on mcp:*, which has no one tool."),
  accounts: _enum(METHOD_ACCOUNTS).optional().describe("optional when the method takes an account, none when it does not. Defaults to none."),
  operations: array(string().regex(OPERATION, { error: "must be a provider operation of letters, digits, dots, underscores or hyphens" })).min(1).optional(),
  plans: literal(true).optional().describe("The method dry-runs a change and answers { planId, method }."),
  commits: methodName.optional().describe("The planning method this method commits. It then takes only { planId }."),
  effect: _enum(METHOD_EFFECTS).optional().describe("A narrowing of the access setting: ask or deny, never allow."),
  pinned: literal(true).optional().describe("The one method Code Mode sends on every turn. None by default."),
  intent: literal(true).optional().describe("True for an evidence-gated escape-hatch method that accepts a short intent string.")
}).superRefine((value, context) => {
  if (value.plans === true && value.commits !== void 0) context.addIssue({ code: "custom", path: ["commits"], message: "a method either plans a change or commits one, not both" });
  if (value.commits !== void 0 && value.intent === true) context.addIssue({ code: "custom", path: ["intent"], message: "a commit method takes only { planId } and cannot declare intent" });
  if (value.commits !== void 0 && !METHOD_NAME.test(value.commits)) {
    context.addIssue({ code: "custom", path: ["commits"], message: "must name a declared method" });
  }
  if (value.operations !== void 0 && new Set(value.operations).size !== value.operations.length) {
    context.addIssue({ code: "custom", path: ["operations"], message: "must not repeat an operation" });
  }
}).describe("One callable: a contract method, a plugin tool or a pass-through MCP tool.");
var serviceProduct = strictObject({
  id: string().min(1).max(SERVICE_ID_MAX),
  label: string().min(1).max(SERVICE_LABEL_MAX)
}).describe("A product a person turns on or off, such as Gmail. Sources with the same id are one service with one label.");
var serviceName = string().min(1).max(SERVICE_NAME_MAX, { error: `must be at most ${SERVICE_NAME_MAX} characters` }).regex(SERVICE_NAME, { error: "must be an identity service such as slack or google: lowercase letters, digits and hyphens, starting and ending with a letter or digit, and never an address scheme such as mailto" }).describe("An identity service a source's actor ids belong to, such as slack or google.");
var service = union([serviceName, serviceProduct]).describe("The outside system a source belongs to: a bare identity service name, or the product a person turns on or off.");
var price = strictObject({
  per: string().regex(PRICE_PER, { error: "must be a lowercase word such as post or call" }),
  usd: number().finite().nonnegative()
});
var cost = strictObject({
  class: _enum(COST_CLASSES),
  units: array(price).min(1).optional()
}).superRefine((value, context) => {
  if (value.class === "free" && value.units !== void 0) context.addIssue({ code: "custom", path: ["units"], message: "a free source states no price units" });
  if (value.class !== "free" && value.units === void 0) context.addIssue({ code: "custom", path: ["units"], message: `a ${value.class} source must state its price units` });
}).describe("What one read costs. A billed or metered source states its price units.");
var scope = strictObject({
  keys: array(string().regex(SCOPE_KEY, { error: "must be a lowercase scope key such as channels" })).min(1).describe("The keys a person confirms: labels, channels, repositories."),
  describe: string().min(1).max(200),
  suggest: strictObject({ method: methodName, operations: array(string().regex(OPERATION)).min(1).optional() }).describe("The read-only method that lists the values a person may pick.").optional()
}).superRefine((value, context) => {
  if (new Set(value.keys).size !== value.keys.length) context.addIssue({ code: "custom", path: ["keys"], message: "must not repeat a key" });
}).describe("What a person confirms at consent.");
var cadence = strictObject({
  providerMinMinutes: number().int().positive().optional(),
  suggestMinutes: number().int().positive().optional()
}).describe("The provider's floor between reads, and a suggested cadence, in minutes.");
var detail = strictObject({
  id: string().regex(SOURCE_ID, { error: "must be a dotted, lowercase detail id such as gws.gmail.message" }),
  method: methodName,
  from: array(_enum(DETAIL_FIELDS)).min(1).describe("The event fields the detail's input comes from: identifiers, never the event's prose.")
}).describe("One follow-up read of an event's detail.");
var sourceBase = {
  id: string().regex(SOURCE_ID, { error: "must be a dotted, lowercase source id such as gws.gmail" }),
  category: _enum(SOURCE_CATEGORIES).optional().describe("The semantic category of what the source reads, such as email, chat or document."),
  method: methodName.describe("The declared method that reads this source."),
  input: record(string(), unknown()).optional().describe("The fixed input that selects this source."),
  service: service.optional(),
  operations: array(string().regex(OPERATION, { error: "must be a provider operation" })).min(1).optional(),
  scope: scope.optional(),
  cadence: cadence.optional(),
  signals: array(_enum(SOURCE_SIGNALS)).min(1).optional(),
  private: boolean().optional(),
  cost,
  maxBytes: number().int().positive().max(MAX_BYTES_LIMIT, { error: `must be at most ${MAX_BYTES_LIMIT} (1 MB)` }).optional(),
  details: array(detail).min(1).optional(),
  facts: array(_enum(FACT_TYPES)).min(1).optional(),
  hints: array(string().max(200).regex(FILE_PATH, { error: "must be a relative path in the package ending in .md" })).min(1).optional(),
  urlHosts: array(string().regex(HOST, { error: "must be a lowercase domain, or *. and a domain for its subdomains" })).min(1).optional().describe("The hosts an event's url and thumbnail may point at.")
};
var eventsSource = strictObject({
  ...sourceBase,
  kind: literal("events"),
  reads: string().describe("A core event kind, or x-<name>/<kind>."),
  thumbnails: literal(true).optional().describe("The source can answer an event's thumbnail (#42). Requires urlHosts."),
  urlSchemes: array(string()).min(1).max(URL_SCHEMES_MAX).optional().describe("The schemes besides https that an event's url may use, such as tg.")
}).superRefine((value, context) => {
  if (value.thumbnails === true && value.urlHosts === void 0) context.addIssue({ code: "custom", path: ["thumbnails"], message: "a source that declares thumbnails must declare urlHosts" });
  if (value.signals !== void 0 && new Set(value.signals).size !== value.signals.length) context.addIssue({ code: "custom", path: ["signals"], message: "must not repeat a signal" });
  if (value.details !== void 0 && new Set(value.details.map((entry) => entry.id)).size !== value.details.length) context.addIssue({ code: "custom", path: ["details"], message: "must not repeat a detail id" });
  if (value.urlSchemes !== void 0) {
    for (const [index, scheme] of value.urlSchemes.entries()) {
      const problem = urlSchemeProblem(scheme);
      if (problem !== null) context.addIssue({ code: "custom", path: ["urlSchemes", index], message: problem });
    }
    if (new Set(value.urlSchemes).size !== value.urlSchemes.length) context.addIssue({ code: "custom", path: ["urlSchemes"], message: "must not repeat a scheme" });
  }
}).describe("An events source: append-only items read with a cursor.");
var paramSpec = looseObject({
  relative: boolean().optional().describe("The param resolves a relative time or a window at read time."),
  me: boolean().optional().describe("The param may be $me, the signed-in account."),
  required: union([boolean(), array(string())]).optional().describe("True when every read must supply it; a JSON Schema required list is part of the schema."),
  describe: string().min(1).max(200).optional().describe("The sentence a person reads for this param.")
}).describe("One param: a JSON Schema 2020-12 with optional annotations beside it.");
var snapshotSource = strictObject({
  ...sourceBase,
  kind: literal("snapshot"),
  output: string().describe("A registry output name such as agenda, or x-<namespace>/<name>."),
  outputSchema: record(string(), unknown()).optional().describe("The output's JSON Schema 2020-12 on an x- output, which the registry does not hold. A registry output keeps the registry's schema and refuses the key."),
  params: record(string().min(1), paramSpec).optional().describe("The params a consumer supplies at read time, each with a JSON Schema. Absent: the source takes none.")
}).superRefine((value, context) => {
  const output = value.output;
  if (!isOutputName(output) && !isExtensionOutput(output)) context.addIssue({ code: "custom", path: ["output"], message: `"${output}" is not a registered output and not an x-<namespace>/<name>` });
  if (isOutputName(output) && value.outputSchema !== void 0) {
    context.addIssue({ code: "custom", path: ["outputSchema"], message: `"${output}" is a registry output, so it keeps the registry's schema and the source does not state one` });
  }
  if (isExtensionOutput(output) && value.outputSchema !== void 0) {
    for (const problem of inlineProblems(value.outputSchema)) context.addIssue({ code: "custom", path: ["outputSchema"], message: problem });
  }
  if (value.signals !== void 0 && new Set(value.signals).size !== value.signals.length) context.addIssue({ code: "custom", path: ["signals"], message: "must not repeat a signal" });
  if (value.details !== void 0) context.addIssue({ code: "custom", path: ["details"], message: "only an events source has detail reads" });
}).describe("A snapshot source: the latest state, read on demand.");
var source = discriminatedUnion("kind", [eventsSource, snapshotSource]).describe("A source: an events feed or a snapshot.");
var actionEventBinding = strictObject({
  kind: string().refine((value) => EVENT_KINDS.includes(value) || /^x-[a-z][a-z0-9-]{0,31}\/[a-z][a-z0-9-]{0,31}$/.test(value), {
    error: `must be one of ${EVENT_KINDS.join(", ")}, or x-<plugin>/<kind>`
  }).describe("The event kind that fills the action's input."),
  input: record(string().min(1).max(128), _enum(DETAIL_FIELDS)).refine((value) => Object.keys(value).length > 0, { error: "must name at least one input field" }).describe("The action input's fields, each mapped to the event field it comes from.")
}).describe("An event kind and the action input fields it fills.");
var actionAppliesTo = strictObject({
  sources: array(
    string().max(128).regex(SOURCE_PREFIX, { error: "must be a dotted, lowercase source prefix such as gws.gmail" })
  ).min(1).describe("The source prefixes the action writes to."),
  events: array(actionEventBinding).min(1).optional().describe("The event kinds that fill the action's input.")
}).superRefine((value, context) => {
  if (new Set(value.sources).size !== value.sources.length) context.addIssue({ code: "custom", path: ["sources"], message: "must not repeat a source prefix" });
}).describe("What an action acts on: source prefixes, and optionally how an event fills its input.");
var action = strictObject({
  id: string().regex(SOURCE_ID, { error: "must be a dotted, lowercase action id such as gws.gmail.send" }),
  title: nonEmpty(80).optional().describe("The name a person reads, such as Send reply."),
  description: nonEmpty(500).optional().describe("What the action does, in one sentence."),
  reversible: boolean().optional().describe("True when the action can be undone. Independent of effect."),
  appliesTo: actionAppliesTo.optional(),
  effect: _enum(ACTION_EFFECTS),
  preview: methodName.describe("The declared method that previews the action. It writes nothing."),
  commit: methodName.describe("The declared method that commits the action. A different method from preview."),
  input: record(string(), unknown()).describe("JSON Schema 2020-12 for the caller's input."),
  output: record(string(), unknown()).describe("JSON Schema 2020-12 for the answer's output.")
}).describe("One write an app can offer a person.");
var events = strictObject({
  changed: strictObject({}).optional().describe("The plugin knows a source changed."),
  status: strictObject({}).optional().describe("The plugin's state changed."),
  account: strictObject({}).optional().describe("An account signed in, out, or needs sign-in.")
}).describe("The bus events the plugin emits. Each is declared with an empty object.");
var telemetryField = strictObject({
  catalogue: string().min(1).max(200).regex(CATALOGUE_PATH, { error: "must be a relative JSON path inside the package, such as telemetry/catalogue.json" }).refine((value) => !value.split("/").some((segment) => segment === "." || segment === ".."), {
    error: "must not contain . or .. path segments"
  }).describe("Relative path inside the package to the plugin's brick telemetry catalogue."),
  sha256: string().regex(SHA256_HEX, { error: "must be 64 lower-case hexadecimal digits" }).optional().describe("Optional SHA-256 hex digest of the catalogue file.")
}).describe("Optional telemetry catalogue declaration for plugin.<plugin>.<event>@<version> events.");
var errorItem = strictObject({
  surface: _enum(ERROR_SURFACES),
  meaning: string().min(1).max(200).refine((value) => !/[\u0000-\u001f\u007f]/.test(value), { error: "must be one line of plain text" })
}).describe("One error code the plugin declares beyond the contract's table.");
var errorsField = record(string(), errorItem).superRefine((codes, context) => {
  for (const name of Object.keys(codes)) {
    if (!ERROR_CODE.test(name) || name.length > 40) context.addIssue({ code: "custom", path: [name], message: "must be an upper-case code of at most 40 characters, such as SKILLS_INVALID" });
    else if (ERROR_CODES.includes(name)) context.addIssue({ code: "custom", path: [name], message: "is in the contract's error table already, so the plugin does not declare it" });
  }
}).describe("The plugin's own error codes, beyond the contract's table (\xA712). Absent: the plugin uses only the contract's.");
function jsonSchemaProblems(schema, what) {
  const inline = inlineOutputSchema(schema);
  return inline.check === void 0 ? [`${what} ${inline.problem}`] : [];
}
function inlineProblems(schema) {
  const inline = inlineOutputSchema(schema);
  return inline.check === void 0 ? [inline.problem ?? "must be a JSON Schema object"] : [];
}
function optionProblems(schema) {
  if (!plain(schema)) return [{ path: [], message: "options must be a JSON Schema object" }];
  if (schema["type"] !== "object") return [{ path: ["type"], message: 'options must be a JSON Schema object, with "type": "object"' }];
  const properties = schema["properties"];
  if (!plain(properties)) return [{ path: ["properties"], message: "must be a JSON Schema object with properties, including access" }];
  const problems = [];
  if (!Object.hasOwn(properties, "access")) problems.push({ path: ["properties", "access"], message: "the options schema must include access" });
  else if (!plain(properties["access"]) && typeof properties["access"] !== "boolean") problems.push({ path: ["properties", "access"], message: "must be a JSON Schema object" });
  for (const key of ["access", "accounts", "allowUntestedHost"]) {
    const property = properties[key];
    if (property !== void 0 && !plain(property) && typeof property !== "boolean") problems.push({ path: ["properties", key], message: "must be a JSON Schema object" });
  }
  if (problems.length > 0) return problems;
  try {
    fromJSONSchema(schema);
  } catch (error) {
    const reason = error instanceof Error ? error.message.replace(/\s+/g, " ").slice(0, 200) : "it cannot be read";
    problems.push({ path: [], message: `options must be a JSON Schema 2020-12 object: ${reason}` });
  }
  return problems;
}
var versionField = literal(MANIFEST_VERSION);
var optionsField = record(string(), unknown()).describe("JSON Schema 2020-12 of the plugin's options. It must include access.");
var audiencesField = array(
  string().regex(AUDIENCE_NAME, { error: "must be a lowercase service audience such as artifacts or models" })
).min(1).max(AUDIENCES_LIMIT, { error: `must declare at most ${AUDIENCES_LIMIT} audiences` }).superRefine((values, context) => {
  if (new Set(values).size !== values.length) context.addIssue({ code: "custom", path: [], message: "must not repeat an audience" });
}).describe("Service audiences this plugin requests short-lived resource tokens for via resourceToken(audience). Absent: it requests none.");
var serviceInfoField = strictObject({
  protocol: literal(SERVICE_PROTOCOL, { error: `must be ${SERVICE_PROTOCOL} in version 1 of the contract` }),
  capabilities: array(_enum(SERVICE_CAPABILITIES)).min(1).superRefine((values, context) => {
    if (new Set(values).size !== values.length) context.addIssue({ code: "custom", path: [], message: "must not repeat a capability" });
  }).describe("Host-embedding capabilities this service plugin offers."),
  requires: array(_enum(SERVICE_HOST_CAPABILITIES)).min(1).superRefine((values, context) => {
    if (new Set(values).size !== values.length) context.addIssue({ code: "custom", path: [], message: "must not repeat a host capability" });
  }).optional().describe("Host capabilities this service plugin requires; a host without one refuses with HOST_UNTESTED.")
}).describe("Host-neutral service-embedding declaration. Absent: the plugin is not a host-embedded service plugin.");
var normalizedMCPTool = (tool) => tool.replace(/[^A-Za-z0-9_-]/g, "_").toLowerCase();
var guestToolsField = array(string().regex(METHOD_NAME, { error: "must be a tool name such as done" })).max(64).describe("Tools a plugin's helper adds on another machine, such as the guest's done tool. They are names for T0, not methods this plugin registers.");
var methodsField = record(methodName, methodItem).superRefine((methods, context) => {
  const wildcard = methods["mcp:*"];
  for (const field of ["description", "input", "intent"]) {
    if (wildcard?.[field] === void 0) continue;
    context.addIssue({
      code: "custom",
      path: ["mcp:*", field],
      message: `mcp:* is a wildcard and has no one tool, so it cannot carry a ${field === "description" ? "description" : field === "input" ? "input schema" : "intent flag"}; put it on an mcp:<tool> row`
    });
  }
  const groups = /* @__PURE__ */ new Map();
  for (const name of Object.keys(methods)) {
    if (!name.startsWith("mcp:") || name === "mcp:*") continue;
    const tool = name.slice("mcp:".length);
    const effective = normalizedMCPTool(tool);
    const group = groups.get(effective);
    if (group === void 0) groups.set(effective, [name]);
    else group.push(name);
  }
  for (const [effective, names] of groups) {
    if (names.length < 2) continue;
    for (const name of names) {
      context.addIssue({
        code: "custom",
        path: [name],
        message: `collides with ${names.filter((other) => other !== name).join(", ")}: OpenCode's tool action is ${effective} (punctuation becomes _, and Windows matches case-insensitively)`
      });
    }
  }
}).describe("Every callable, including pass-through MCP tools.");
var sourcesField = array(source);
var actionsField = array(action);
var eventsField = events;
var toolListField = strictObject({
  stable: literal(true).optional().describe("The tool list never changes after the plugin starts."),
  changesOn: array(_enum(TOOL_LIST_EVENTS)).min(1).optional().describe("The closed list of events that change the tool list.")
}).superRefine((value, context) => {
  if (value.stable !== true && value.changesOn === void 0) {
    context.addIssue({ code: "custom", path: [], message: "must declare stable: true, or changesOn with at least one event" });
  }
  if (value.stable === true && value.changesOn !== void 0) {
    context.addIssue({ code: "custom", path: ["changesOn"], message: "a stable tool list names no event" });
  }
  if (value.changesOn !== void 0 && new Set(value.changesOn).size !== value.changesOn.length) {
    context.addIssue({ code: "custom", path: ["changesOn"], message: "must not repeat an event" });
  }
}).describe("Whether the plugin's tool list is stable, or the closed list of events that change it. Absent: a host may list again on any event.");
var fieldsOf = (pluginSchema) => ({
  version: { schema: versionField, required: true },
  plugin: { schema: pluginSchema, required: true },
  accounts: { schema: accountsInfo, required: false },
  audiences: { schema: audiencesField, required: false },
  service: { schema: serviceInfoField, required: false },
  egress: { schema: egress, required: false },
  options: { schema: optionsField, required: true },
  methods: { schema: methodsField, required: true },
  toolList: { schema: toolListField, required: false },
  guestTools: { schema: guestToolsField, required: false },
  sources: { schema: sourcesField, required: true },
  actions: { schema: actionsField, required: true },
  telemetry: { schema: telemetryField, required: false },
  events: { schema: eventsField, required: true },
  errors: { schema: errorsField, required: false }
});
var FIELDS = fieldsOf(plugin);
var top = looseObject({
  version: versionField,
  plugin,
  accounts: accountsInfo.optional(),
  audiences: audiencesField.optional(),
  service: serviceInfoField.optional(),
  egress: egress.optional(),
  options: optionsField,
  methods: methodsField,
  toolList: toolListField.optional(),
  guestTools: guestToolsField.optional(),
  sources: sourcesField,
  actions: actionsField,
  telemetry: telemetryField.optional(),
  events: eventsField,
  errors: errorsField.optional()
});
var asObject = (value) => plain(value) ? value : void 0;
var objectRecord = (value) => asObject(value) ?? {};
var objectList = (value) => Array.isArray(value) ? value.filter(plain) : [];
function crossProblems(value, parsed) {
  const problems = [];
  const issue = (path, message) => problems.push(`capabilities${pathText(path)}: ${message}`);
  const plugin2 = asObject(parsed["plugin"]) ?? asObject(value["plugin"]);
  const name = typeof plugin2?.["name"] === "string" ? plugin2["name"] : void 0;
  const accounts = asObject(parsed["accounts"]) ?? asObject(value["accounts"]);
  const methods = objectRecord(parsed["methods"] ?? value["methods"]);
  if (!Object.hasOwn(methods, "status")) issue(["methods", "status"], "every plugin declares status");
  if (accounts !== void 0 && !Object.hasOwn(methods, "probe")) issue(["methods", "probe"], "a plugin with accounts declares probe");
  if (value["options"] !== void 0) for (const problem of optionProblems(value["options"])) issue(["options", ...problem.path], problem.message);
  if (accounts !== void 0) {
    const options = asObject(value["options"]);
    const properties = options === void 0 ? void 0 : asObject(options["properties"]);
    if (properties === void 0) issue(["options", "properties", "accounts"], "an account-taking plugin declares accounts in its options schema");
    else if (!Object.hasOwn(properties, "accounts")) issue(["options", "properties", "accounts"], "an account-taking plugin declares accounts in its options schema");
    else {
      const accountSchema = asObject(properties["accounts"]);
      if (accountSchema === void 0 || !plain(accountSchema["additionalProperties"])) {
        issue(["options", "properties", "accounts", "additionalProperties"], "must define the profile schema every alias is checked against");
      }
    }
    const profile = asObject(accounts["profile"]);
    if (profile !== void 0 && profile["$ref"] !== PROFILE_REF) issue(["accounts", "profile", "$ref"], `must be "${PROFILE_REF}"`);
  }
  let pinned = 0;
  for (const [methodNameValue, item] of Object.entries(methods)) {
    const record2 = objectRecord(item);
    if (record2["pinned"] === true) pinned++;
    if (record2["input"] !== void 0) for (const problem of jsonSchemaProblems(record2["input"], "input")) issue(["methods", methodNameValue, "input"], problem.replace(/^input: /, ""));
    const commits = record2["commits"];
    if (typeof commits === "string") {
      const target = methods[commits];
      if (target === void 0) issue(["methods", methodNameValue, "commits"], `"${commits}" is not a declared method`);
      else if (objectRecord(target)["plans"] !== true) issue(["methods", methodNameValue, "commits"], `"${commits}" does not declare plans: true`);
      if (commits === methodNameValue) issue(["methods", methodNameValue, "commits"], "a method cannot commit itself");
    }
    const named = methodNameValue.startsWith("mcp:") ? methodNameValue.slice(4) : methodNameValue;
    if (named !== "*") {
      if (/^(?:delete|remove)_/.test(named) && record2["class"] !== "delete") issue(["methods", methodNameValue, "class"], "a delete_* or remove_* method must be class delete");
      if (/^(?:send|post)_/.test(named) && record2["class"] !== "send") issue(["methods", methodNameValue, "class"], "a send_* or post_* method must be class send");
      if (/^share_/.test(named)) {
        const allowed = isSharePreview(methodNameValue) ? record2["class"] === "read" || record2["class"] === "share" : record2["class"] === "share";
        if (!allowed) {
          issue(["methods", methodNameValue, "class"], isSharePreview(methodNameValue) ? "a share_* preview method must be class read or class share" : "a share_* method must be class share");
        }
      }
    }
  }
  if (pinned > 1) issue(["methods"], "at most one method may be pinned");
  const guestTools = Array.isArray(parsed["guestTools"]) ? parsed["guestTools"] : [];
  const seenGuestTools = /* @__PURE__ */ new Set();
  for (const [index, tool] of guestTools.entries()) {
    if (typeof tool !== "string") continue;
    if (seenGuestTools.has(tool)) issue(["guestTools", index], `"${tool}" is declared twice`);
    seenGuestTools.add(tool);
    if (Object.hasOwn(methods, tool)) issue(["guestTools", index], `"${tool}" is also a declared method; a guest tool is not a host method`);
  }
  const sourceIds = /* @__PURE__ */ new Set();
  const serviceLabels = /* @__PURE__ */ new Map();
  for (const [index, item] of objectList(value["sources"]).entries()) {
    const id = item["id"];
    if (typeof id === "string") {
      if (name !== void 0 && id.split(".")[0] !== name) issue(["sources", index, "id"], `must begin with the plugin's name "${name}"`);
      if (sourceIds.has(id)) issue(["sources", index, "id"], `"${id}" is declared twice`);
      sourceIds.add(id);
    }
    const method = item["method"];
    if (typeof method === "string" && methods[method] === void 0) issue(["sources", index, "method"], `"${method}" is not a declared method`);
    const kind = item["kind"];
    if (kind === "events") {
      const reads = item["reads"];
      if (typeof reads === "string" && name !== void 0 && !isEventKindIn(reads, name)) issue(["sources", index, "reads"], `must be one of ${EVENT_KINDS.join(", ")}, or x-${name}/<kind>`);
    } else if (kind === "snapshot") {
      const output = item["output"];
      if (typeof output === "string") {
        if (!isOutputName(output) && !isExtensionOutput(output)) issue(["sources", index, "output"], `"${output}" is not a registered output and not an x-<namespace>/<name>`);
        else if (isExtensionOutput(output) && name !== void 0 && !output.startsWith(`x-${name}/`)) issue(["sources", index, "output"], `an extension output must be in the plugin's namespace, x-${name}/<name>`);
      }
      for (const [param, spec] of Object.entries(objectRecord(item["params"]))) {
        for (const problem of paramSchemaProblems(spec, "param")) issue(["sources", index, "params", param], problem.replace(/^param: /, ""));
      }
    }
    const service2 = asObject(item["service"]);
    if (service2 !== void 0 && typeof service2["id"] === "string" && typeof service2["label"] === "string") {
      const seen = serviceLabels.get(service2["id"]);
      if (seen !== void 0 && seen !== service2["label"]) issue(["sources", index, "service", "label"], `is "${service2["label"]}", and ${service2["id"]} says "${seen}" everywhere else`);
      else serviceLabels.set(service2["id"], service2["label"]);
    }
    const scope2 = asObject(item["scope"]);
    const suggest = scope2 === void 0 ? void 0 : asObject(scope2["suggest"]);
    const suggested = suggest?.["method"];
    if (typeof suggested === "string" && methods[suggested] === void 0) issue(["sources", index, "scope", "suggest", "method"], `"${suggested}" is not a declared method`);
    for (const [detailIndex, entry] of objectList(item["details"]).entries()) {
      const detailMethod = entry["method"];
      if (typeof detailMethod === "string" && methods[detailMethod] === void 0) issue(["sources", index, "details", detailIndex, "method"], `"${detailMethod}" is not a declared method`);
    }
  }
  const actionIds = /* @__PURE__ */ new Set();
  for (const [index, item] of objectList(value["actions"]).entries()) {
    const id = item["id"];
    if (typeof id === "string") {
      if (name !== void 0 && id.split(".")[0] !== name) issue(["actions", index, "id"], `must begin with the plugin's name "${name}"`);
      if (actionIds.has(id)) issue(["actions", index, "id"], `"${id}" is declared twice`);
      actionIds.add(id);
    }
    const preview = item["preview"];
    const commit = item["commit"];
    if (typeof preview === "string" && preview === commit) issue(["actions", index, "commit"], "the commit must be a different method from the preview");
    if (typeof preview === "string" && methods[preview] === void 0) issue(["actions", index, "preview"], `"${preview}" is not a declared method`);
    if (typeof commit === "string" && methods[commit] === void 0) issue(["actions", index, "commit"], `"${commit}" is not a declared method`);
    if (item["input"] !== void 0) for (const problem of jsonSchemaProblems(item["input"], "input")) issue(["actions", index, "input"], problem.replace(/^input: /, ""));
    if (item["output"] !== void 0) for (const problem of jsonSchemaProblems(item["output"], "output")) issue(["actions", index, "output"], problem.replace(/^output: /, ""));
    const appliesTo = asObject(item["appliesTo"]);
    if (appliesTo !== void 0) {
      const declared = objectList(value["sources"]).flatMap((source2) => typeof source2["id"] === "string" ? [source2["id"]] : []);
      const prefixes = appliesTo["sources"];
      if (Array.isArray(prefixes)) {
        for (const [sourceIndex, prefix] of prefixes.entries()) {
          if (typeof prefix !== "string") continue;
          if (!declared.some((source2) => source2 === prefix || source2.startsWith(`${prefix}.`))) {
            issue(["actions", index, "appliesTo", "sources", sourceIndex], `"${prefix}" is not a declared source or a prefix of one`);
          }
        }
      }
    }
  }
  return problems;
}
function pathText(path) {
  return path.map((part) => typeof part === "number" ? `[${part}]` : `.${String(part)}`).join("");
}
function problemsOf(error) {
  const problems = [];
  for (const issue of error.issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) problems.push(`capabilities${pathText([...issue.path, key])}: is not a key the manifest defines; app-only hints use x-<app>`);
      continue;
    }
    problems.push(`capabilities${pathText(issue.path)}: ${issue.message}`);
  }
  return problems;
}
function checkManifest(value, options = {}) {
  if (!plain(value)) return { ok: false, problems: ["capabilities: must be an object"] };
  const fields = options.allowHistoricalTested === true ? fieldsOf(pluginHistorical) : FIELDS;
  const problems = [];
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(fields, key) && !EXTENSION_KEY.test(key)) {
      problems.push(`capabilities.${key}: is not a key the manifest defines; app-only hints use x-<app>`);
    }
  }
  const parsed = {};
  for (const key of Object.keys(value)) if (EXTENSION_KEY.test(key)) parsed[key] = value[key];
  for (const [key, field] of Object.entries(fields)) {
    const raw = value[key];
    if (raw === void 0) {
      if (field.required) problems.push(`capabilities.${key}: Required`);
      continue;
    }
    const result = field.schema.safeParse(raw);
    if (result.success) parsed[key] = result.data;
    else problems.push(...problemsOf(result.error).map((problem) => `capabilities.${key}${problem.slice("capabilities".length)}`));
  }
  problems.push(...crossProblems(value, parsed));
  return problems.length === 0 ? { ok: true, value: parsed } : { ok: false, problems };
}
function manifestProblems(value) {
  const checked = checkManifest(value);
  return checked.ok ? [] : checked.problems;
}
var MANIFEST_SCHEMA = {
  name: "capabilities",
  check: checkManifest,
  parse(value) {
    const checked = checkManifest(value);
    if (checked.ok) return checked.value;
    throw new Error(`capabilities: the manifest breaks the schema:
- ${checked.problems.join("\n- ")}`);
  },
  jsonSchema() {
    const generated = toJSONSchema(top, { target: "draft-2020-12", unrepresentable: "any" });
    return {
      ...generated,
      additionalProperties: false,
      patternProperties: { "^x-[a-z][a-z0-9-]*$": {} }
    };
  }
};
function readInstalledManifest(directory, options = {}) {
  const file = join(directory, "package.json");
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    const reason = error.code === "ENOENT" ? "there is no package.json there" : "its package.json is not JSON";
    return { ok: false, problems: [`no manifest at ${directory}: ${reason}`] };
  }
  if (!plain(pkg)) return { ok: false, problems: [`no manifest at ${directory}: its package.json is not an object`] };
  const { name, version, capabilities } = pkg;
  if (typeof name !== "string" || typeof version !== "string") return { ok: false, problems: [`no manifest at ${directory}: its package.json has no name and version`] };
  if (options.version !== void 0 && options.version !== version) {
    return { ok: false, problems: [`${name} at ${directory} is version ${version}, not the ${options.version} the install names`] };
  }
  if (capabilities === void 0) return { ok: false, problems: [`${name} ${version} declares no manifest (no top-level "capabilities" key)`] };
  const checked = checkManifest(capabilities);
  if (!checked.ok) return { ok: false, problems: checked.problems.map((problem) => `${name} ${version}: ${problem}`) };
  return { ok: true, value: { package: name, version, directory, manifest: checked.value, hash: manifestHash(capabilities) } };
}
function findInstalledPackage(name, from) {
  if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name)) return void 0;
  let directory = from;
  for (; ; ) {
    const candidate = join(directory, "node_modules", ...name.split("/"));
    if (existsSync(join(candidate, "package.json"))) return candidate;
    const parent = dirname(directory);
    if (parent === directory) return void 0;
    directory = parent;
  }
}
function findSource(manifest, id) {
  return manifest.sources.find((source2) => source2.id === id);
}
function findAction(manifest, id) {
  return manifest.actions.find((action2) => action2.id === id);
}
function findMethod(manifest, name) {
  return manifest.methods[name];
}
function methodAccounts(method) {
  return method.accounts ?? "none";
}
function maxBytesOf(source2) {
  return source2.maxBytes ?? MAX_BYTES_DEFAULT;
}

export {
  canonicalJson,
  manifestHash,
  SOURCE_CATEGORY_TOKENS,
  resolveSourceCategory,
  sourceCategoryOf,
  productOf,
  identityServiceOf,
  checkManifest,
  manifestProblems,
  MANIFEST_SCHEMA,
  readInstalledManifest,
  findInstalledPackage,
  findSource,
  findAction,
  findMethod,
  methodAccounts,
  maxBytesOf
};
