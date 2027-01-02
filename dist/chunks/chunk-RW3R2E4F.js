// @we-the-rebel-alliance/plugin-contract 0.8.4. Built by scripts/build.mjs; do not edit.
import {
  paramSchemaProblems
} from "./chunk-PX3LYNLV.js";
import {
  inlineOutputSchema,
  isExtensionOutput,
  isOutputName
} from "./chunk-O7GMSOU4.js";
import {
  surrogateProblem
} from "./chunk-APLWWAYC.js";
import {
  ERROR_CODES,
  EVENT_KINDS,
  FACT_TYPES,
  URL_SCHEMES_MAX,
  costSchema,
  dailyLimitSchema,
  isEventKindIn,
  urlSchemeProblem
} from "./chunk-HMXZL5YX.js";
import {
  ACCOUNT_MECHANISMS,
  ACTION_EFFECTS,
  ACTION_EVENT_FIELDS,
  AUDIENCES_LIMIT,
  AUDIENCE_NAME,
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
  SCOPE_KEY_KINDS,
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
  isSharePreview
} from "./chunk-IGIPZYRA.js";
import {
  canonicalJson,
  manifestHash
} from "./chunk-IQBLFXNI.js";
import {
  fromJSONSchema
} from "./chunk-FXZCQFHI.js";
import {
  _enum,
  array,
  boolean,
  discriminatedUnion,
  literal,
  looseObject,
  number,
  record,
  strictObject,
  string,
  toJSONSchema,
  union,
  unknown
} from "./chunk-EZPP4GLM.js";

// src/manifest/category.ts
function resolveSourceCategory(source2) {
  return SOURCE_CATEGORIES.includes(source2.category) ? { ok: true, category: source2.category, via: "declared" } : { ok: false, reason: "unmatched" };
}
function sourceCategoryOf(source2) {
  const resolved = resolveSourceCategory(source2);
  return resolved.ok ? resolved.category : void 0;
}

// src/manifest/service.ts
function productOf(source2) {
  return source2.service;
}
function identityServiceOf(source2) {
  return source2.identityService;
}

// src/manifest/schema.ts
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

// src/internal/operation-id.ts
var FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
var OPERATION_ID_FIELD_MAX = 64;
var OPERATION_ID_VALUE_MAX = 320;
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var UNSUPPORTED_PROPERTY_KEYS = /* @__PURE__ */ new Set([
  "$ref",
  "$dynamicRef",
  "allOf",
  "anyOf",
  "oneOf",
  "not",
  "if",
  "then",
  "else",
  "dependentSchemas",
  "dependentRequired",
  "dependencies",
  "properties",
  "patternProperties",
  "additionalProperties",
  "unevaluatedProperties",
  "propertyNames",
  "items",
  "prefixItems",
  "contains"
]);
function operationIdFieldNameProblem(value) {
  if (typeof value !== "string" || !FIELD_NAME.test(value)) {
    return `must be a field name of letters, digits or underscores, at most ${OPERATION_ID_FIELD_MAX} characters`;
  }
  if (value === "account" || value === "intent") return `must not name the register's ${value} selector`;
  return void 0;
}
function resolveRef(root, ref) {
  if (!ref.startsWith("#/")) return void 0;
  let current = root;
  for (const part of ref.slice(2).split("/")) {
    const decoded = part.replaceAll("~1", "/").replaceAll("~0", "~");
    if (!plain(current) || !Object.hasOwn(current, decoded)) return void 0;
    current = current[decoded];
  }
  return plain(current) ? current : void 0;
}
function schemaChildren(node) {
  const out = [];
  for (const key of ["allOf", "anyOf", "oneOf"]) {
    const branches = node[key];
    if (!Array.isArray(branches)) continue;
    for (const branch of branches) if (plain(branch)) out.push({ node: branch, combinator: true });
  }
  for (const key of ["if", "then", "else"]) {
    const branch = node[key];
    if (plain(branch)) out.push({ node: branch, combinator: true });
  }
  const dependent = node["dependentSchemas"];
  if (plain(dependent)) {
    for (const branch of Object.values(dependent)) if (plain(branch)) out.push({ node: branch, combinator: true });
  }
  return out;
}
function rootSchemas(root) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const visit = (current, combinator) => {
    out.push({ node: current, combinator });
    if (typeof current["$ref"] === "string") {
      const target = resolveRef(root, current["$ref"]);
      if (target !== void 0 && !seen.has(current["$ref"])) {
        seen.add(current["$ref"]);
        visit(target, combinator);
      }
    }
    for (const child of schemaChildren(current)) visit(child.node, true);
  };
  visit(root, false);
  return out;
}
function schemaMarksPrivate(root, node, seenObjects = /* @__PURE__ */ new Set(), seenRefs = /* @__PURE__ */ new Set()) {
  if (typeof node !== "object" || node === null) return false;
  if (Array.isArray(node)) {
    if (seenObjects.has(node)) return false;
    seenObjects.add(node);
    return node.some((item) => schemaMarksPrivate(root, item, seenObjects, seenRefs));
  }
  if (!plain(node)) return false;
  if (node["writeOnly"] === true || node["private"] === true) return true;
  if (seenObjects.has(node)) return false;
  seenObjects.add(node);
  if (typeof node["$ref"] === "string") {
    const target = resolveRef(root, node["$ref"]);
    if (target !== void 0 && !seenRefs.has(node["$ref"])) {
      const next = new Set(seenRefs);
      next.add(node["$ref"]);
      if (schemaMarksPrivate(root, target, seenObjects, next)) return true;
    }
  }
  for (const held of Object.values(node)) {
    if (schemaMarksPrivate(root, held, seenObjects, seenRefs)) return true;
  }
  return false;
}
function requiredField(node, field) {
  if (Array.isArray(node["required"]) && node["required"].includes(field)) return true;
  const dependent = node["dependentRequired"];
  if (plain(dependent) && Object.values(dependent).some((held) => Array.isArray(held) && held.includes(field))) return true;
  const legacy = node["dependencies"];
  if (plain(legacy) && Object.values(legacy).some((held) => Array.isArray(held) && held.includes(field))) return true;
  return false;
}
function matchingPatterns(node, field) {
  const patterns = node["patternProperties"];
  if (!plain(patterns)) return [];
  const matched = [];
  for (const [pattern, schema] of Object.entries(patterns)) {
    try {
      if (new RegExp(pattern, "u").test(field)) matched.push({ schema });
    } catch {
      matched.push({ schema, invalid: pattern });
    }
  }
  return matched;
}
function propertyResolver(root, property) {
  const nodes = [];
  const seenRefs = /* @__PURE__ */ new Set();
  let current = property;
  while (current !== void 0) {
    nodes.push(current);
    if (typeof current["$ref"] === "string") {
      if (seenRefs.has(current["$ref"])) return { nodes, problem: "the operation id property schema has a recursive $ref" };
      seenRefs.add(current["$ref"]);
      const target = resolveRef(root, current["$ref"]);
      if (target === void 0) return { nodes, problem: "the operation id property schema references a schema that cannot be resolved" };
      current = target;
      continue;
    }
    current = void 0;
  }
  return { nodes };
}
function propertyBounds(root, property, field) {
  const resolved = propertyResolver(root, property);
  if (resolved.problem !== void 0) return { ok: false, problem: resolved.problem };
  let sawString = false;
  let minLength = 0;
  let maxLength = Number.POSITIVE_INFINITY;
  for (const node of resolved.nodes) {
    for (const key of Object.keys(node)) {
      if (key === "$ref") continue;
      if (UNSUPPORTED_PROPERTY_KEYS.has(key)) {
        return { ok: false, problem: `the input property "${field}" must be one plain bounded string schema without combinators or nested schemas` };
      }
    }
    if (node["writeOnly"] === true || node["private"] === true) return { ok: false, problem: `the input property "${field}" cannot be private or writeOnly: a stable operation id is stored durably` };
    const type = node["type"];
    if (type !== void 0) {
      if (type !== "string") return { ok: false, problem: `the input property "${field}" must have type "string"` };
      sawString = true;
    }
    const min = node["minLength"];
    if (min !== void 0) {
      if (!(typeof min === "number" && Number.isInteger(min) && min >= 1)) return { ok: false, problem: `the input property "${field}" must declare minLength at least 1` };
      minLength = Math.max(minLength, min);
    }
    const max = node["maxLength"];
    if (max !== void 0) {
      if (!(typeof max === "number" && Number.isInteger(max) && max >= 1 && max <= OPERATION_ID_VALUE_MAX)) {
        return { ok: false, problem: `the input property "${field}" must declare maxLength from 1 to ${OPERATION_ID_VALUE_MAX}` };
      }
      maxLength = Math.min(maxLength, max);
    }
  }
  if (!sawString) return { ok: false, problem: `the input property "${field}" must have type "string"` };
  if (minLength < 1) return { ok: false, problem: `the input property "${field}" must declare minLength at least 1` };
  if (!Number.isFinite(maxLength)) return { ok: false, problem: `the input property "${field}" must declare maxLength from ${minLength} to ${OPERATION_ID_VALUE_MAX}` };
  if (maxLength < minLength) return { ok: false, problem: `the input property "${field}" must declare maxLength from ${minLength} to ${OPERATION_ID_VALUE_MAX}` };
  return { ok: true, min: minLength, max: maxLength };
}
function analyzeOperationIdField(schema, field) {
  if (!plain(schema)) return { ok: false, problem: "the input schema must be an object" };
  const roots = rootSchemas(schema);
  for (const { node } of roots) {
    if (node["writeOnly"] === true) return { ok: false, problem: "the input schema cannot be writeOnly while carrying a durable operation id" };
    if (node["private"] === true) return { ok: false, problem: "the input schema cannot be private while carrying a durable operation id" };
    if (requiredField(node, field)) return { ok: false, problem: `the input property "${field}" must be optional; remove it from required` };
    const minProperties = node["minProperties"];
    if (typeof minProperties === "number" && minProperties > 0) {
      return { ok: false, problem: `the input schema cannot use minProperties while carrying an optional "${field}"` };
    }
    const propertyNames = node["propertyNames"];
    if (propertyNames !== void 0 && plain(propertyNames) && schemaMarksPrivate(schema, propertyNames)) {
      return { ok: false, problem: `the input property "${field}" cannot be private or writeOnly: a stable operation id is stored durably` };
    }
  }
  const propertyDeclarations = [];
  for (const { node, combinator } of roots) {
    const properties = node["properties"];
    const declared = plain(properties) && Object.hasOwn(properties, field) ? properties[field] : void 0;
    if (declared !== void 0) {
      if (!plain(declared)) return { ok: false, problem: `the input property "${field}" must be a JSON Schema object` };
      if (schemaMarksPrivate(schema, declared)) return { ok: false, problem: `the input property "${field}" cannot be private or writeOnly: a stable operation id is stored durably` };
      propertyDeclarations.push({ combinator, pattern: false, child: declared });
    }
    const patterns = matchingPatterns(node, field);
    for (const matched of patterns) {
      if (matched.invalid !== void 0) return { ok: false, problem: `the input schema has an invalid patternProperties pattern` };
      if (schemaMarksPrivate(schema, matched.schema)) {
        return { ok: false, problem: `the input property "${field}" cannot be private or writeOnly: a stable operation id is stored durably` };
      }
    }
    if (patterns.length > 0) return { ok: false, problem: `the input property "${field}" cannot be declared or constrained by patternProperties` };
    const covered = declared !== void 0 || patterns.length > 0;
    const additional = node["additionalProperties"];
    if (!covered && plain(additional)) {
      if (schemaMarksPrivate(schema, additional)) {
        return { ok: false, problem: `the input property "${field}" cannot be private or writeOnly: a stable operation id is stored durably` };
      }
      return { ok: false, problem: `the input property "${field}" cannot be constrained by additionalProperties` };
    }
  }
  if (propertyDeclarations.length === 0) return { ok: false, problem: `the input schema must declare the property "${field}"` };
  if (propertyDeclarations.some((entry) => entry.combinator)) {
    return { ok: false, problem: `the input schema must declare "${field}" directly, not through a combinator` };
  }
  if (roots.some((entry) => entry.combinator)) {
    return { ok: false, problem: `the input schema must not use combinators while declaring "${field}"` };
  }
  let min = 1;
  let max = OPERATION_ID_VALUE_MAX;
  for (const declaration of propertyDeclarations) {
    const bounds = propertyBounds(schema, declaration.child, field);
    if (!bounds.ok) return bounds;
    min = Math.max(min, bounds.min);
    max = Math.min(max, bounds.max);
  }
  if (max < min) return { ok: false, problem: `the input property "${field}" must declare maxLength from ${min} to ${OPERATION_ID_VALUE_MAX}` };
  return { ok: true, bounds: { min, max } };
}
function operationIdFieldSchemaProblem(schema, field) {
  const analyzed = analyzeOperationIdField(schema, field);
  return analyzed.ok ? void 0 : analyzed.problem;
}
function operationIdFieldBounds(schema, field) {
  const analyzed = analyzeOperationIdField(schema, field);
  return analyzed.ok ? analyzed.bounds : { min: 1, max: OPERATION_ID_VALUE_MAX };
}

// src/manifest/schema.ts
var plain2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var METHOD_NAME = /^[a-z][a-z0-9_]*$/;
var MCP_METHOD_NAME = /^mcp:(?:[A-Za-z0-9][A-Za-z0-9_.-]{0,99}|\*)$/;
var SOURCE_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/;
var SOURCE_PREFIX = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$/;
var SCOPE_KEY = /^[a-z][a-z0-9_]{0,31}$/;
var OPERATION = /^[A-Za-z][A-Za-z0-9._-]{0,199}$/;
var CONTROL_TEXT = /[\u0000-\u001f\u007f-\u009f]/;
var contractText = (max, what) => string().min(1).max(max).refine((value) => !CONTROL_TEXT.test(value) && surrogateProblem(value) === void 0, {
  error: `${what} must be well-formed text without control characters`
});
var jsonScalar = (value) => value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number";
function emptyJsonValueProblem(value, where) {
  if (typeof value === "string") return value.length === 0 ? `${where} must not be empty` : void 0;
  if (Array.isArray(value)) {
    if (value.length === 0) return `${where} must not be empty`;
    for (let index = 0; index < value.length; index++) {
      const problem = emptyJsonValueProblem(value[index], `${where}[${index}]`);
      if (problem !== void 0) return problem;
    }
    return void 0;
  }
  if (plain2(value)) {
    const keys = Object.keys(value);
    if (keys.length === 0) return `${where} must not be empty`;
    for (const key of keys) {
      const problem = emptyJsonValueProblem(value[key], `${where}.${key}`);
      if (problem !== void 0) return problem;
    }
  }
  return void 0;
}
var HOST = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
var SCHEME = /^[a-z][a-z0-9+.-]{0,31}$/;
var SERVICE_NAME = /^(?!(?:mailto|tel|domain|http|https|urn|email)$)[a-z](?:[a-z0-9-]*[a-z0-9])?$/;
var VENDOR_ID = /^[a-z][a-z0-9-]{0,31}$/;
var DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
var ICON_TYPE = /^image\/[a-z0-9][a-z0-9.+-]*$/;
var FILE_PATH = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*\.md$/;
var CATALOGUE_PATH = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*\.json$/;
var SHA256_HEX = /^[0-9a-f]{64}$/;
var ERROR_CODE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
var PROFILE_REF = "#/options/properties/accounts/additionalProperties";
var nonEmpty = (max) => string().min(1).max(max).regex(/\S/);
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
  opencode: literal(OPENCODE_RANGE),
  tested: array(literal(TESTED_OPENCODE)).max(1).describe("Verified stock releases only. Empty pending verification.")
});
var plugin = strictObject({
  name: string().regex(PLUGIN_NAME, { error: "must be 1 to 31 lowercase letters or digits, with no hyphen" }),
  title: nonEmpty(80),
  summary: nonEmpty(300),
  vendor,
  icons: array(icon).min(1).describe("At least one icon; a consumer picks the size it needs."),
  host,
  localMachine: literal(true).optional().describe("Explicit local-machine opt-in: write and export follow the person's rules, while send, share, delete, admin and spending tools force a fresh question.")
}).describe("The plugin's identity, title, summary, vendor, icons and OpenCode range.");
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
  dynamicProfile: record(string(), unknown()).describe("Optional closed JSON Schema governing runtime-added account profiles (accounts_add), separate from static options.accounts.").optional(),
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
  operationIdField: string().optional().describe("The optional input field that carries a stable caller operation id for a grantless direct write."),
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
  if (value.operationIdField !== void 0) {
    const fieldProblem = operationIdFieldNameProblem(value.operationIdField);
    if (fieldProblem !== void 0) context.addIssue({ code: "custom", path: ["operationIdField"], message: fieldProblem });
    if (value.class !== "write") {
      context.addIssue({ code: "custom", path: ["operationIdField"], message: "only a write method may declare operationIdField" });
    }
    if (value.plans === true || value.commits !== void 0) {
      context.addIssue({ code: "custom", path: ["operationIdField"], message: "a direct write without plans or commits is required for operationIdField" });
    }
    if (fieldProblem === void 0 && value.input !== void 0) {
      const schemaProblem = operationIdFieldSchemaProblem(value.input, value.operationIdField);
      if (schemaProblem !== void 0) context.addIssue({ code: "custom", path: ["input"], message: schemaProblem });
    }
  }
}).describe("One callable: a contract method, a plugin tool or a pass-through MCP tool.");
var serviceProduct = strictObject({
  id: nonEmpty(SERVICE_ID_MAX),
  label: nonEmpty(SERVICE_LABEL_MAX)
}).describe("A product a person turns on or off, such as Gmail. Sources with the same id are one service with one label.");
var serviceName = string().min(1).max(SERVICE_NAME_MAX, { error: `must be at most ${SERVICE_NAME_MAX} characters` }).regex(SERVICE_NAME, { error: "must be an identity service such as slack or google: lowercase letters, digits and hyphens, starting and ending with a letter or digit, and never an address scheme such as mailto" }).describe("An identity service a source's actor ids belong to, such as slack or google.");
var cost = costSchema;
var scopeKeyName = string().regex(SCOPE_KEY, { error: "must be a lowercase scope key such as channels" });
var scopeCardinality = strictObject({
  min: number().int().min(1).optional().describe("The fewest values a restriction may hold."),
  max: number().int().min(1).optional().describe("The most values a restriction may hold.")
}).superRefine((value, context) => {
  if (value.min !== void 0 && value.max !== void 0 && value.min > value.max) {
    context.addIssue({ code: "custom", path: ["min"], message: "min is greater than max" });
  }
}).describe("Published cardinality bounds for a set or array restriction.");
var scopeKeyDescriptor = strictObject({
  key: scopeKeyName,
  kind: _enum(SCOPE_KEY_KINDS).describe("set: a list of exact strings; scalar: one JSON scalar; opaque: an exact JSON value."),
  independent: boolean().optional().describe("Only on a set: true allows a request subset within the granted set. Default false."),
  dynamic: boolean().optional().describe("True when membership can change over time; dynamic dimensions require exact equality. Default false."),
  cardinality: scopeCardinality.optional(),
  default: unknown().optional().describe("Published default value. Omission still inherits the grant."),
  describe: contractText(200, "describe")
}).superRefine((value, context) => {
  if (value.kind !== "set" && value.independent === true) {
    context.addIssue({ code: "custom", path: ["independent"], message: "independent is only declared on a set key" });
  }
  if (value.cardinality !== void 0 && value.kind === "scalar") {
    context.addIssue({ code: "custom", path: ["cardinality"], message: "cardinality is not supported on a scalar key" });
  }
  if (value.default !== void 0) {
    const fallback = value.default;
    const min = value.cardinality?.min;
    const max = value.cardinality?.max;
    if (value.kind === "set") {
      if (!Array.isArray(fallback) || fallback.length === 0) {
        context.addIssue({ code: "custom", path: ["default"], message: "default must be a non-empty list of strings for a set key" });
      } else {
        const items = [];
        let valid = true;
        for (const [index, item] of fallback.entries()) {
          if (typeof item !== "string" || item.length === 0 || item.length > 200 || CONTROL_TEXT.test(item) || surrogateProblem(item) !== void 0) {
            context.addIssue({ code: "custom", path: ["default", index], message: "default items must be non-empty well-formed strings of at most 200 characters" });
            valid = false;
          } else {
            items.push(item);
          }
        }
        if (valid) {
          const count = new Set(items).size;
          if (min !== void 0 && count < min) context.addIssue({ code: "custom", path: ["default"], message: `default has ${count} values, under the declared minimum ${min}` });
          if (max !== void 0 && count > max) context.addIssue({ code: "custom", path: ["default"], message: `default has ${count} values, over the declared maximum ${max}` });
        }
      }
    } else if (value.kind === "scalar") {
      if (!jsonScalar(fallback)) context.addIssue({ code: "custom", path: ["default"], message: "default must be a JSON scalar for a scalar key" });
      else if (typeof fallback === "string") {
        if (fallback.length === 0) context.addIssue({ code: "custom", path: ["default"], message: "default must not be empty for a scalar key" });
        else if (fallback.length > 200 || CONTROL_TEXT.test(fallback) || surrogateProblem(fallback) !== void 0) {
          context.addIssue({ code: "custom", path: ["default"], message: "default must be well-formed text of at most 200 characters for a scalar key" });
        }
      }
    } else if (value.kind === "opaque") {
      const empty = emptyJsonValueProblem(fallback, "default");
      if (empty !== void 0) context.addIssue({ code: "custom", path: ["default"], message: empty });
      if (value.cardinality !== void 0 && !Array.isArray(fallback)) {
        context.addIssue({ code: "custom", path: ["default"], message: "default must be an array when an opaque key declares cardinality" });
      }
      if (Array.isArray(fallback)) {
        if (min !== void 0 && fallback.length < min) context.addIssue({ code: "custom", path: ["default"], message: `default has ${fallback.length} values, under the declared minimum ${min}` });
        if (max !== void 0 && fallback.length > max) context.addIssue({ code: "custom", path: ["default"], message: `default has ${fallback.length} values, over the declared maximum ${max}` });
      }
    }
  }
}).describe("One declared scope key: its normalisation, cardinality, default and meaning.");
var scopeKey = union([scopeKeyName, scopeKeyDescriptor]).describe("A bare scope key name (exact non-independent set) or a strict descriptor.");
var scope = strictObject({
  keys: array(scopeKey).min(1).describe("The keys a person confirms: labels, channels, repositories. A bare name is an exact non-independent set."),
  describe: contractText(200, "scope describe"),
  suggest: strictObject({ method: methodName, operations: array(string().regex(OPERATION)).min(1).optional() }).describe("The read-only method that lists the values a person may pick.").optional()
}).superRefine((value, context) => {
  const seen = /* @__PURE__ */ new Set();
  for (const [index, entry] of value.keys.entries()) {
    const key = typeof entry === "string" ? entry : entry.key;
    if (seen.has(key)) context.addIssue({ code: "custom", path: ["keys", index], message: `"${key}" is declared twice` });
    seen.add(key);
  }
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
  category: _enum(SOURCE_CATEGORIES).describe("The semantic category of what the source reads, such as email, chat or document."),
  method: methodName.describe("The declared method that reads this source."),
  input: record(string(), unknown()).optional().describe("The fixed input that selects this source."),
  service: serviceProduct.optional(),
  identityService: serviceName.optional(),
  operations: array(string().regex(OPERATION, { error: "must be a provider operation" })).min(1).refine((ops) => new Set(ops).size === ops.length, "must not repeat an operation").meta({ uniqueItems: true }),
  scope: scope.optional(),
  cadence: cadence.optional(),
  signals: array(_enum(SOURCE_SIGNALS)).min(1).optional(),
  private: boolean(),
  cost,
  dailyLimit: dailyLimitSchema.optional(),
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
var paramBinding = discriminatedUnion("kind", [
  strictObject({ kind: literal("scope"), key: scopeKeyName.describe("A scope key the source declares.") }),
  strictObject({ kind: literal("trusted") }),
  strictObject({
    kind: literal("authority"),
    capability: contractText(100, "capability").describe("The host-verified capability this param requires.")
  })
]).describe("How a read-time param is authorised: a granted scope key, trusted host resolution, or a host-verified capability.");
var paramSpec = looseObject({
  binding: paramBinding.optional().describe("Published binding for this param. Absent only when relative: true or me: true implies trusted."),
  relative: boolean().optional().describe("The param resolves a relative time or a window at read time."),
  me: boolean().optional().describe("The param may be $me, the signed-in account."),
  required: union([boolean(), array(string())]).optional().describe("True when every read must supply it; a JSON Schema required list is part of the schema."),
  describe: contractText(200, "param describe").optional().describe("The sentence a person reads for this param.")
}).describe("One param: a JSON Schema 2020-12 with optional annotations and a binding beside it.");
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
  const scopeKeys = new Set((value.scope?.keys ?? []).map((entry) => typeof entry === "string" ? entry : entry.key));
  for (const [name, spec] of Object.entries(value.params ?? {})) {
    const relative = spec.relative === true;
    const me = spec.me === true;
    const binding = spec.binding;
    const rawDefault = spec["default"];
    if (me && Object.hasOwn(spec, "default") && rawDefault !== "$me") {
      context.addIssue({ code: "custom", path: ["params", name, "default"], message: 'a me: true param default must be "$me" so it maps to the trusted signed-in owner' });
    }
    if (binding === void 0) {
      if (!relative && !me) {
        context.addIssue({ code: "custom", path: ["params", name, "binding"], message: "a param needs a binding; only relative: true or me: true implies trusted" });
      }
      continue;
    }
    if (binding.kind === "scope") {
      if (!scopeKeys.has(binding.key)) {
        context.addIssue({ code: "custom", path: ["params", name, "binding", "key"], message: "must name a scope key this source declares" });
      }
    } else if (binding.kind === "trusted") {
      if (!relative && !me) {
        context.addIssue({ code: "custom", path: ["params", name, "binding"], message: "a trusted binding requires relative: true or me: true" });
      }
    }
    if ((relative || me) && binding.kind !== "trusted") {
      context.addIssue({ code: "custom", path: ["params", name, "binding"], message: "conflicts with relative/me; a relative or $me param uses the trusted binding" });
    }
  }
}).describe("A snapshot source: the latest state, read on demand.");
var source = discriminatedUnion("kind", [eventsSource, snapshotSource]).describe("A source: an events feed or a snapshot.");
var eventKind = string().refine((value) => EVENT_KINDS.includes(value) || /^x-[a-z][a-z0-9-]{0,31}\/[a-z][a-z0-9-]{0,31}$/.test(value), {
  error: `must be one of ${EVENT_KINDS.join(", ")}, or x-<plugin>/<kind>`
});
var actionEventField = union([
  _enum(ACTION_EVENT_FIELDS),
  string().regex(/^ids\.[a-zA-Z][a-zA-Z0-9_]{0,63}$/, { error: "must be one of the event fields, or ids.<key> with a lowercase or camelCase key of at most 64 characters" })
]);
var actionEventBinding = strictObject({
  kind: union([eventKind, array(eventKind).min(1).max(32)]).optional().describe("The event kind, or a list of specific event kinds, that fills the action's input."),
  kinds: array(eventKind).min(1).max(32).optional().describe("One or more specific event kinds that fill the action's input."),
  input: record(string().min(1).max(128), actionEventField).refine((value) => Object.keys(value).length > 0, { error: "must name at least one input field" }).describe("The action input's fields, each mapped to the event field it comes from."),
  promptField: string().min(1).max(128).optional().describe("The action input property for the person's own words; it is not filled from the event.")
}).superRefine((value, context) => {
  if (value.kind === void 0 && value.kinds === void 0) {
    context.addIssue({ code: "custom", path: ["kind"], message: "must declare kind or kinds" });
  }
  if (Array.isArray(value.kind) && new Set(value.kind).size !== value.kind.length) {
    context.addIssue({ code: "custom", path: ["kind"], message: "must not repeat an event kind" });
  }
  if (value.kinds !== void 0 && new Set(value.kinds).size !== value.kinds.length) {
    context.addIssue({ code: "custom", path: ["kinds"], message: "must not repeat an event kind" });
  }
}).describe("An event kind or kinds and the action input fields they fill.");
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
  title: nonEmpty(80).describe("The name a person reads, such as Send reply."),
  description: nonEmpty(500).describe("What the action does, in one sentence."),
  reversible: boolean(),
  undo: string().regex(SOURCE_ID).optional().describe("The id of a separate undo action."),
  appliesTo: actionAppliesTo.optional(),
  effects: union([
    array(literal("local")).length(1),
    array(_enum(ACTION_EFFECTS).exclude(["local"])).min(1).max(3).refine((items) => new Set(items).size === items.length, "effects must be unique").meta({ uniqueItems: true })
  ]),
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
  if (!plain2(schema)) return [{ path: [], message: "options must be a JSON Schema object" }];
  if (schema["type"] !== "object") return [{ path: ["type"], message: 'options must be a JSON Schema object, with "type": "object"' }];
  const properties = schema["properties"];
  if (!plain2(properties)) return [{ path: ["properties"], message: "must be a JSON Schema object with properties, including access" }];
  const problems = [];
  if (!Object.hasOwn(properties, "access")) problems.push({ path: ["properties", "access"], message: "the options schema must include access" });
  else if (!plain2(properties["access"]) && typeof properties["access"] !== "boolean") problems.push({ path: ["properties", "access"], message: "must be a JSON Schema object" });
  for (const key of ["access", "accounts", "allowUntestedHost"]) {
    const property = properties[key];
    if (property !== void 0 && !plain2(property) && typeof property !== "boolean") problems.push({ path: ["properties", key], message: "must be a JSON Schema object" });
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
  protocol: literal(SERVICE_PROTOCOL, { error: `must be ${SERVICE_PROTOCOL} in version 2 of the contract` }),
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
var FIELDS = {
  version: { schema: versionField, required: true },
  plugin: { schema: plugin, required: true },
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
};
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
var asObject = (value) => plain2(value) ? value : void 0;
var objectRecord = (value) => asObject(value) ?? {};
var objectList = (value) => Array.isArray(value) ? value.filter(plain2) : [];
var declaredMethod = (methods, name) => METHOD_NAME.test(name) && Object.hasOwn(methods, name) ? asObject(methods[name]) : void 0;
function crossProblems(value, parsed) {
  const problems = [];
  const issue = (path, message) => problems.push(`capabilities${pathText(path)}: ${message}`);
  const plugin2 = asObject(parsed["plugin"]) ?? asObject(value["plugin"]);
  const name = typeof plugin2?.["name"] === "string" ? plugin2["name"] : void 0;
  const accounts = asObject(parsed["accounts"]) ?? asObject(value["accounts"]);
  const methods = objectRecord(parsed["methods"] ?? value["methods"]);
  const callable = (name2) => {
    if (name2.startsWith("mcp:")) {
      const kind = name2 === "mcp:*" ? "the MCP wildcard" : "a pass-through MCP declaration";
      return { problem: `"${name2}" is ${kind}, not a callable method` };
    }
    const method = declaredMethod(methods, name2);
    return method === void 0 ? { problem: `"${name2}" is not a declared method` } : { method };
  };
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
      if (accountSchema === void 0 || !plain2(accountSchema["additionalProperties"])) {
        issue(["options", "properties", "accounts", "additionalProperties"], "must define the profile schema every alias is checked against");
      }
    }
    const profile = asObject(accounts["profile"]);
    if (profile !== void 0 && profile["$ref"] !== PROFILE_REF) issue(["accounts", "profile", "$ref"], `must be "${PROFILE_REF}"`);
  }
  let pinned = 0;
  const commitEdges = /* @__PURE__ */ new Map();
  for (const [methodNameValue, item] of Object.entries(methods)) {
    const record2 = objectRecord(item);
    if (methodNameValue.startsWith("mcp:")) {
      if (record2["plans"] === true) issue(["methods", methodNameValue, "plans"], "a pass-through MCP declaration cannot be a plugin plan");
      if (record2["commits"] !== void 0) issue(["methods", methodNameValue, "commits"], "a pass-through MCP declaration cannot commit a plugin plan");
      if (record2["operationIdField"] !== void 0) issue(["methods", methodNameValue, "operationIdField"], "a pass-through MCP declaration cannot declare operationIdField");
    }
    if (record2["pinned"] === true) pinned++;
    if (record2["input"] !== void 0) for (const problem of jsonSchemaProblems(record2["input"], "input")) issue(["methods", methodNameValue, "input"], problem.replace(/^input: /, ""));
    if (record2["plans"] === true && record2["class"] !== "read") issue(["methods", methodNameValue, "class"], "a planning method must be class read");
    const commits = record2["commits"];
    if (typeof commits === "string") {
      const target = callable(commits);
      if (target.problem !== void 0) issue(["methods", methodNameValue, "commits"], target.problem);
      else {
        if (target.method["plans"] !== true) issue(["methods", methodNameValue, "commits"], `"${commits}" does not declare plans: true`);
        if (target.method["class"] !== "read") issue(["methods", methodNameValue, "commits"], `"${commits}" must be class read`);
      }
      if (commits === methodNameValue) issue(["methods", methodNameValue, "commits"], "a method cannot commit itself");
      else if (!methodNameValue.startsWith("mcp:") && target.problem === void 0 && target.method["plans"] === true) {
        const edges = commitEdges.get(commits) ?? [];
        edges.push(methodNameValue);
        commitEdges.set(commits, edges);
      }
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
  for (const [plan, committers] of commitEdges) {
    if (committers.length > 1) issue(["methods", plan], `is committed by more than one method (${committers.join(", ")}): a plan has one commit method`);
  }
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
    if (typeof method === "string") {
      const declared = callable(method);
      if (declared.problem !== void 0) issue(["sources", index, "method"], declared.problem);
      else if (declared.method["class"] !== "read") issue(["sources", index, "method"], `"${method}" must be class read`);
    }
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
    const service = asObject(item["service"]);
    if (service !== void 0 && typeof service["id"] === "string" && typeof service["label"] === "string") {
      const seen = serviceLabels.get(service["id"]);
      if (seen !== void 0 && seen !== service["label"]) issue(["sources", index, "service", "label"], `is "${service["label"]}", and ${service["id"]} says "${seen}" everywhere else`);
      else serviceLabels.set(service["id"], service["label"]);
    }
    const scope2 = asObject(item["scope"]);
    const suggest = scope2 === void 0 ? void 0 : asObject(scope2["suggest"]);
    const suggested = suggest?.["method"];
    if (typeof suggested === "string") {
      const declared = callable(suggested);
      if (declared.problem !== void 0) issue(["sources", index, "scope", "suggest", "method"], declared.problem);
      else if (declared.method["class"] !== "read") issue(["sources", index, "scope", "suggest", "method"], `"${suggested}" must be class read`);
    }
    for (const [detailIndex, entry] of objectList(item["details"]).entries()) {
      const detailMethod = entry["method"];
      if (typeof detailMethod === "string") {
        const declared = callable(detailMethod);
        if (declared.problem !== void 0) issue(["sources", index, "details", detailIndex, "method"], declared.problem);
        else if (declared.method["class"] !== "read") issue(["sources", index, "details", detailIndex, "method"], `"${detailMethod}" must be class read`);
      }
    }
  }
  const actionIds = /* @__PURE__ */ new Set();
  const actionPreviews = /* @__PURE__ */ new Map();
  const actionCommits = /* @__PURE__ */ new Map();
  const actions = objectList(value["actions"]);
  function form(schema, path, seen = /* @__PURE__ */ new Set()) {
    if (!plain2(schema) || seen.has(schema)) return;
    seen.add(schema);
    for (const [key, field] of Object.entries(objectRecord(schema["properties"]))) {
      const child = [...path, "properties", key];
      const title = objectRecord(field)["title"];
      if (typeof title !== "string" || !title.trim()) issue([...child, "title"], "a rendered field needs a title");
      form(field, child, seen);
    }
    for (const key of ["items", "additionalProperties", "if", "then", "else"]) form(schema[key], [...path, key], seen);
    for (const key of ["allOf", "anyOf", "oneOf", "prefixItems"]) {
      const branches = schema[key];
      if (Array.isArray(branches)) branches.forEach((branch, i) => form(branch, [...path, key, i], seen));
    }
    for (const key of ["$defs", "definitions", "dependentSchemas", "patternProperties"]) {
      for (const [id, branch] of Object.entries(objectRecord(schema[key]))) form(branch, [...path, key, id], seen);
    }
  }
  for (const [index, item] of actions.entries()) {
    const id = item["id"];
    if (typeof id === "string") {
      if (name !== void 0 && id.split(".")[0] !== name) issue(["actions", index, "id"], `must begin with the plugin's name "${name}"`);
      if (actionIds.has(id)) issue(["actions", index, "id"], `"${id}" is declared twice`);
      actionIds.add(id);
    }
    const preview = item["preview"];
    const commit = item["commit"];
    const owner = typeof id === "string" ? id : `actions[${index}]`;
    if (typeof preview === "string" && preview === commit) issue(["actions", index, "commit"], "the commit must be a different method from the preview");
    if (typeof preview === "string") {
      const method = callable(preview);
      if (method.problem !== void 0) issue(["actions", index, "preview"], method.problem);
      else if (method.method["class"] !== "read" || method.method["plans"] !== true) issue(["actions", index, "preview"], "must name a read method with plans: true");
      const owners = actionPreviews.get(preview) ?? [];
      owners.push(owner);
      actionPreviews.set(preview, owners);
      if (owners.length > 1) issue(["actions", index, "preview"], `"${preview}" is already the preview method of ${owners.slice(0, -1).join(", ")}, and each preview belongs to one action`);
    }
    if (typeof commit === "string") {
      const method = callable(commit);
      if (method.problem !== void 0) issue(["actions", index, "commit"], method.problem);
      else {
        if (method.method["commits"] !== preview) issue(["actions", index, "commit"], "must name the declared commit for this preview");
        if (method.method["class"] === "read") issue(["actions", index, "commit"], "a commit for an action must not be class read");
      }
      const owners = actionCommits.get(commit) ?? [];
      owners.push(owner);
      actionCommits.set(commit, owners);
      if (owners.length > 1) issue(["actions", index, "commit"], `"${commit}" is already the commit method of ${owners.slice(0, -1).join(", ")}, and each commit belongs to one action`);
    }
    if (typeof preview === "string" && typeof commit === "string") {
      const committers = commitEdges.get(preview) ?? [];
      if (committers.length > 0 && (committers.length !== 1 || committers[0] !== commit)) {
        issue(["actions", index, "commit"], `must be the only method that commits ${preview}`);
      }
    }
    if (item["input"] !== void 0) for (const problem of jsonSchemaProblems(item["input"], "input")) issue(["actions", index, "input"], problem.replace(/^input: /, ""));
    if (item["output"] !== void 0) for (const problem of jsonSchemaProblems(item["output"], "output")) issue(["actions", index, "output"], problem.replace(/^output: /, ""));
    form(item["input"], ["actions", index, "input"]);
    const undo = item["undo"];
    if (item["reversible"] === true) {
      if (typeof undo !== "string" || undo === id || !actions.some((other) => other["id"] === undo)) {
        issue(["actions", index, "undo"], "must reference another declared action");
      }
      if (Array.isArray(item["effects"]) && item["effects"].includes("irreversible")) {
        issue(["actions", index, "effects"], "a reversible action cannot be irreversible");
      }
    } else if (undo !== void 0) issue(["actions", index, "undo"], "requires reversible: true");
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
      const actionInput = asObject(item["input"]);
      const inputProperties = actionInput === void 0 ? void 0 : asObject(actionInput["properties"]);
      for (const [eventIndex, binding] of objectList(appliesTo["events"]).entries()) {
        const kinds = [];
        const kind = binding["kind"];
        if (typeof kind === "string") kinds.push(kind);
        else if (Array.isArray(kind)) {
          for (const value2 of kind) if (typeof value2 === "string") kinds.push(value2);
        }
        if (Array.isArray(binding["kinds"])) {
          for (const value2 of binding["kinds"]) if (typeof value2 === "string") kinds.push(value2);
        }
        for (const kindValue of kinds) {
          if (kindValue.startsWith("x-") && name !== void 0 && !kindValue.startsWith(`x-${name}/`)) {
            issue(["actions", index, "appliesTo", "events", eventIndex, "kind"], `an extension kind must begin with x-${name}/`);
          }
        }
        const mapped = asObject(binding["input"]) ?? {};
        const genericInput = inputProperties === void 0 && actionInput?.["additionalProperties"] !== false;
        for (const field of Object.keys(mapped)) {
          if (inputProperties !== void 0 ? !Object.hasOwn(inputProperties, field) : !genericInput) {
            issue(["actions", index, "appliesTo", "events", eventIndex, "input", field], `"${field}" is not a declared property of the action's input schema`);
          }
        }
        const promptField = binding["promptField"];
        if (typeof promptField === "string") {
          const property = inputProperties === void 0 ? void 0 : asObject(inputProperties[promptField]);
          if (property === void 0) {
            issue(["actions", index, "appliesTo", "events", eventIndex, "promptField"], `"${promptField}" is not a property of the action's input schema`);
          } else {
            const type = property["type"];
            const isString = type === "string" || Array.isArray(type) && type.includes("string");
            if (!isString) issue(["actions", index, "appliesTo", "events", eventIndex, "promptField"], `"${promptField}" must be a string input field for the person's own words`);
          }
          if (Object.hasOwn(mapped, promptField)) {
            issue(["actions", index, "appliesTo", "events", eventIndex, "promptField"], `"${promptField}" cannot also be filled from the event`);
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
function rawValueProblems(value, path = [], active = /* @__PURE__ */ new Set()) {
  if (value === void 0) return [`capabilities${pathText(path)}: must be a JSON value`];
  if (value === null) return [];
  const kind = typeof value;
  if (kind === "string" || kind === "boolean") return [];
  if (kind === "number") {
    return Number.isFinite(value) ? [] : [`capabilities${pathText(path)}: must be a finite number`];
  }
  if (kind !== "object") return [`capabilities${pathText(path)}: must be a JSON value`];
  if (active.has(value)) return [`capabilities${pathText(path)}: must not contain a cycle`];
  const at = `capabilities${pathText(path)}`;
  active.add(value);
  const problems = [];
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) return [`${at}: must be a plain JSON array`];
      for (const key in value) {
        if (!Object.hasOwn(value, key)) return [`${at}: must not inherit members from a prototype`];
      }
      for (const key of Reflect.ownKeys(value)) {
        if (key === "length") continue;
        if (typeof key !== "string" || !/^(?:0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length) {
          return [`${at}: must be a plain JSON array`];
        }
      }
      for (let index = 0; index < value.length; index++) {
        const item = Object.getOwnPropertyDescriptor(value, String(index));
        if (item === void 0 || !("value" in item) || !item.enumerable) {
          problems.push(`${at}[${index}]: must be an own enumerable data member`);
          continue;
        }
        problems.push(...rawValueProblems(item.value, [...path, index], active));
      }
      return problems;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return [`${at}: must be a plain JSON object`];
    for (const key in value) {
      if (!Object.hasOwn(value, key)) {
        problems.push(`${at}: must not inherit members from a prototype`);
        break;
      }
    }
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") {
        problems.push(`${at}: must not have symbol keys`);
        continue;
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === void 0 || !("value" in descriptor) || !descriptor.enumerable) {
        problems.push(`${at}${pathText([key])}: must be an own enumerable data member`);
        continue;
      }
      if (key === "__proto__") {
        problems.push(`${at}${pathText([key])}: must not use the reserved key "__proto__"`);
        continue;
      }
      problems.push(...rawValueProblems(descriptor.value, [...path, key], active));
    }
    return problems;
  } finally {
    active.delete(value);
  }
}
function problemsOf(error) {
  const problems = [];
  const collect = (issues, base) => {
    for (const issue of issues) {
      if (issue.code === "unrecognized_keys") {
        for (const key of issue.keys) problems.push(`capabilities${pathText([...base, ...issue.path, key])}: is not a key the manifest defines; app-only hints use x-<app>`);
        continue;
      }
      if (issue.code === "invalid_union" && Array.isArray(issue.errors)) {
        const branches = issue.errors.map((branch) => {
          const list = branch;
          const deepest = list.reduce((max, nested) => Math.max(max, nested.path.length + (nested.code === "unrecognized_keys" ? 1 : 0)), 0);
          const specific = list.some((nested) => nested.code !== "invalid_type" && nested.code !== "invalid_union");
          return { list, score: deepest * 2 + (specific ? 1 : 0) };
        });
        const best = branches.reduce((found, branch) => branch.score > found.score ? branch : found, { list: [], score: -1 });
        if (best.list.length > 0 && best.score > 0) {
          collect(best.list, [...base, ...issue.path]);
          continue;
        }
      }
      problems.push(`capabilities${pathText([...base, ...issue.path])}: ${issue.message}`);
    }
  };
  collect(error.issues, []);
  return problems;
}
function checkManifest(value) {
  if (!plain2(value)) return { ok: false, problems: ["capabilities: must be an object"] };
  let rawProblems;
  try {
    rawProblems = rawValueProblems(value);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "it is not a plain JSON value";
    return { ok: false, problems: [`capabilities: must be a plain JSON value: ${reason}`] };
  }
  if (rawProblems.length > 0) return { ok: false, problems: rawProblems };
  if (!Object.hasOwn(value, "version") || value["version"] !== MANIFEST_VERSION) {
    return { ok: false, problems: [`capabilities.version: must be the number ${MANIFEST_VERSION}`] };
  }
  const fields = FIELDS;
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
  if (problems.length === 0) {
    try {
      if (canonicalJson(value) !== canonicalJson(parsed)) {
        problems.push("capabilities: validation changed the manifest value, so its canonical form must match the input exactly");
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : "it cannot be represented as canonical JSON";
      problems.push(`capabilities: validation could not compare the manifest value: ${reason}`);
    }
  }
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
  if (!plain2(pkg)) return { ok: false, problems: [`no manifest at ${directory}: its package.json is not an object`] };
  const { name, version, capabilities } = pkg;
  if (typeof name !== "string" || typeof version !== "string") return { ok: false, problems: [`no manifest at ${directory}: its package.json has no name and version`] };
  if (options.version !== void 0 && options.version !== version) {
    return { ok: false, problems: [`${name} at ${directory} is version ${version}, not the ${options.version} the install names`] };
  }
  if (capabilities === void 0) return { ok: false, problems: [`${name} ${version} declares no manifest (no top-level "capabilities" key)`] };
  const checked = checkManifest(capabilities);
  if (!checked.ok) return { ok: false, problems: checked.problems.map((problem) => `${name} ${version}: ${problem}`) };
  let hash;
  try {
    const rawHash = manifestHash(capabilities);
    if (rawHash !== manifestHash(checked.value)) {
      return { ok: false, problems: [`${name} ${version}: capabilities changed when validated, so the installed hash would not match the manifest`] };
    }
    hash = rawHash;
  } catch (error) {
    const reason = error instanceof Error ? error.message : "it cannot be hashed";
    return { ok: false, problems: [`${name} ${version}: capabilities cannot be hashed: ${reason}`] };
  }
  return { ok: true, value: { package: name, version, directory, manifest: checked.value, hash } };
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
  return Object.hasOwn(manifest.methods, name) ? manifest.methods[name] : void 0;
}
function methodAccounts(method) {
  return method.accounts ?? "none";
}
function maxBytesOf(source2) {
  return source2.maxBytes ?? MAX_BYTES_DEFAULT;
}
function consentProjection(capabilities) {
  const manifest = MANIFEST_SCHEMA.parse(capabilities);
  const { plugin: plugin2, sources, ...rest } = manifest;
  const { title, summary, icons, ...identity } = plugin2;
  return {
    ...rest,
    plugin: identity,
    sources: sources.map(({ service, ...source2 }) => {
      if (!service) return source2;
      const { label, ...product } = service;
      return { ...source2, service: product };
    })
  };
}
function consentHash(capabilities) {
  return manifestHash(consentProjection(capabilities));
}

export {
  resolveSourceCategory,
  sourceCategoryOf,
  productOf,
  identityServiceOf,
  operationIdFieldSchemaProblem,
  operationIdFieldBounds,
  checkManifest,
  manifestProblems,
  MANIFEST_SCHEMA,
  readInstalledManifest,
  findInstalledPackage,
  findSource,
  findAction,
  findMethod,
  methodAccounts,
  maxBytesOf,
  consentProjection,
  consentHash
};
