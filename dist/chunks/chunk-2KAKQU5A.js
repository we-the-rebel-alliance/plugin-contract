// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.10. Built by scripts/build.mjs; do not edit.
import {
  COST_CLASSES,
  OWNER_ORGS_LIMIT,
  THUMBNAIL_URL_MAX
} from "./chunk-PU4HC2UY.js";
import {
  secretKinds
} from "./chunk-BSCEQHFQ.js";
import {
  MAX_CURSOR_LENGTH,
  canonicalScope
} from "./chunk-A2E56JNN.js";
import {
  array,
  discriminatedUnion,
  literal,
  number,
  strictObject,
  string,
  union
} from "./chunk-TC7K63WA.js";

// src/manifest/owner.ts
var SCHEME_QUALIFIED = /^[a-z][a-z0-9+.-]*:\S+$/;
var line = (value, max, empty = false) => typeof value === "string" && value.length <= max && (empty || value.length > 0) && ![...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
var plainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function ownerOrgProblems(orgs, what = "owner.orgs") {
  if (orgs === void 0) return [];
  if (!Array.isArray(orgs)) return [`${what} must be a list of at most ${OWNER_ORGS_LIMIT} organizations`];
  if (orgs.length > OWNER_ORGS_LIMIT) return [`${what} must name at most ${OWNER_ORGS_LIMIT} organizations`];
  const problems = [];
  const seen = /* @__PURE__ */ new Set();
  for (const [index, org] of orgs.entries()) {
    const at = `${what}[${index}]`;
    if (!plainObject(org)) {
      problems.push(`${at} is not an object`);
      continue;
    }
    for (const key of Object.keys(org)) {
      if (key !== "id" && key !== "label") problems.push(`${at} has the field "${key}", which an organization does not define`);
    }
    const id = org["id"];
    if (typeof id !== "string" || !SCHEME_QUALIFIED.test(id)) problems.push(`${at}.id must be a scheme-qualified id such as domain:example.com or slack-team:T0123`);
    else if (seen.has(id)) problems.push(`${at}.id repeats an organization`);
    else seen.add(id);
    if (!line(org["label"], 200)) problems.push(`${at}.label must be one non-empty line of at most 200 characters`);
  }
  return problems;
}
function ownerProblems(owner, what = "the owner") {
  if (!plainObject(owner)) return [`${what} must be an object with an id and a label`];
  const problems = [];
  for (const key of Object.keys(owner)) {
    if (!["id", "label", "verified", "orgs"].includes(key)) problems.push(`${what} has the field "${key}", which the contract does not define`);
  }
  const id = owner["id"];
  if (typeof id !== "string" || id.length > 320) problems.push(`${what}.id must be 1 to 320 characters`);
  else if (!SCHEME_QUALIFIED.test(id)) problems.push(`${what}.id must be a scheme-qualified id such as mailto:someone@example.com or slack:U0123`);
  if (!line(owner["label"], 200)) problems.push(`${what}.label must be one non-empty line of at most 200 characters`);
  if (owner["verified"] !== void 0 && owner["verified"] !== false) problems.push(`${what}.verified must be false, or left out for an owner the provider named`);
  problems.push(...ownerOrgProblems(owner["orgs"], `${what}.orgs`));
  return problems;
}

// src/manifest/thumbnail.ts
var HOST = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
function hostMatches(host, urlHosts) {
  const wanted = host.toLowerCase();
  return urlHosts.some((entry) => {
    const allowed = entry.toLowerCase();
    if (allowed.startsWith("*.")) {
      const suffix = allowed.slice(1);
      return wanted.length > suffix.length && wanted.endsWith(suffix);
    }
    return wanted === allowed;
  });
}
function thumbnailUrlProblems(url, urlHosts) {
  if (typeof url !== "string" || url.length === 0) return ["must be a non-empty https URL"];
  if (url.length > THUMBNAIL_URL_MAX) return [`must be at most ${THUMBNAIL_URL_MAX} characters`];
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return ["must be an https URL"];
  }
  const problems = [];
  if (parsed.protocol !== "https:") problems.push("must be an https URL");
  if (parsed.username !== "" || parsed.password !== "") problems.push("must not carry user info");
  if (parsed.search !== "") problems.push("must not carry a query string");
  if (parsed.hash !== "") problems.push("must not carry a fragment");
  if (!HOST.test(parsed.hostname)) problems.push("must name a domain");
  else if (!hostMatches(parsed.hostname, urlHosts)) problems.push(`must be on a host the source declares in urlHosts (${urlHosts.join(", ") || "none declared"})`);
  return problems;
}

// src/manifest/url-schemes.ts
var URL_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]{0,31}$/;
var URL_SCHEMES_MAX = 8;
var FORBIDDEN_URL_SCHEMES = Object.freeze([
  "about",
  "afp",
  "applescript",
  "blob",
  "chrome",
  "chrome-devtools",
  "chrome-extension",
  "chrome-search",
  "chrome-untrusted",
  "cifs",
  "content",
  "data",
  "dav",
  "davs",
  "devtools",
  "dict",
  "edge",
  "file",
  "filesystem",
  "ftp",
  "ftps",
  "gopher",
  "hcp",
  "http",
  "intent",
  "itms-services",
  "jar",
  "javascript",
  "jnlp",
  "ldap",
  "ldaps",
  "livescript",
  "mhtml",
  "microsoft-edge",
  "mk",
  "moz-extension",
  "ms-appinstaller",
  "ms-browser-extension",
  "ms-its",
  "ms-msdt",
  "ms-officecmd",
  "ms-search",
  "nfs",
  "rdp",
  "res",
  "resource",
  "rlogin",
  "safari-extension",
  "safari-web-extension",
  "search",
  "search-ms",
  "sftp",
  "shell",
  "shortcuts",
  "smb",
  "ssh",
  "telnet",
  "vbscript",
  "view-source",
  "vnc",
  "vscode",
  "ws",
  "wss"
]);
function urlSchemeProblem(scheme) {
  if (typeof scheme !== "string" || !URL_SCHEME_PATTERN.test(scheme)) {
    return "is not a lowercase scheme name such as tg, with no colon and no slashes";
  }
  if (scheme === "https") return "is https, which is always allowed and is not declared";
  if (FORBIDDEN_URL_SCHEMES.includes(scheme)) return "is forbidden and can never be declared";
  return null;
}
function urlSchemeOf(url) {
  const at = url.indexOf(":");
  if (at <= 0) return null;
  const scheme = url.slice(0, at);
  return /^[A-Za-z][A-Za-z0-9+.-]*$/.test(scheme) ? scheme.toLowerCase() : null;
}
function eventUrlAllowed(url, urlSchemes = [], maxLength = 2048) {
  if (typeof url !== "string" || url.length > maxLength) return false;
  if (/^https:\/\/\S+$/.test(url)) return true;
  if (!/^[\x21-\x7e]+$/.test(url)) return false;
  if (!Array.isArray(urlSchemes)) return false;
  for (const declared of urlSchemes) {
    if (typeof declared !== "string") continue;
    if (!url.startsWith(`${declared}:`) || url.length <= declared.length + 1) continue;
    if (urlSchemeProblem(declared) === null) return true;
  }
  return false;
}

// src/internal/cost.ts
var PRICE_PER = /^[a-z][a-z0-9-]{0,31}$/;
var USD_MICRO_USD = 1e-6;
var MAX_USD_MICROS = Number.MAX_SAFE_INTEGER;
var MAX_USD = 900719925474099e-5;
var USD_NUMBER_CONTRACT = "JSON numbers are IEEE-754 binary64 values checked through their canonical shortest roundtrip decimal string (String(value)), then exact decimal divisibility to a whole safe USD micro amount. At and above 2^33 binary64 ULP exceeds 1e-6, so multipleOf: 0.000001 is not portable across JSON Schema validators (standard Python jsonschema, zod floatSafeRemainder, exact-binary and exact-decimal token parsers disagree); usd_micros is the exact integer alternative for unambiguous values.";
var plainObject2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var positiveExactMicros = (value) => {
  const micros = usdMicrosOf(value);
  return micros !== void 0 && micros > 0;
};
var priceSchema = strictObject({
  per: string().regex(PRICE_PER, { error: "must be a lowercase word such as post or call" }),
  usd: number().finite().positive().max(MAX_USD, { error: `must be at most ${MAX_USD} USD, the largest exact safe USD micro price` }).refine(positiveExactMicros, { error: "must convert exactly to a whole positive USD micro amount" }).meta({ multipleOf: USD_MICRO_USD }).describe(`Positive USD price per unit. ${USD_NUMBER_CONTRACT}`)
}).describe("One price unit: its name and exact positive USD price convertible to whole safe USD micros under the canonical IEEE-754 binary64 roundtrip decimal rule.");
var UNSAFE_FIELD_NAMES = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
var dailyLimitFieldName = string().min(1).max(64).regex(/^(?!(?:constructor|prototype)$)[A-Za-z][A-Za-z0-9_.-]{0,63}$/, { error: "must be a safe plugin setting field name" }).refine((name) => !UNSAFE_FIELD_NAMES.has(name), { error: "must not be an unsafe object key" });
var dailyLimitSchema = union([
  strictObject({
    limit: number().int().positive().max(Number.MAX_SAFE_INTEGER),
    unit: string().regex(PRICE_PER, { error: "must be a lowercase word such as post, call, credit, or gib" })
  }).describe("A configurable default daily limit per account and UTC day."),
  strictObject({
    required: literal(true),
    unit: string().regex(PRICE_PER, { error: "must be a lowercase word such as read, call, or gib" }),
    fields: array(dailyLimitFieldName).min(1).refine((fields) => new Set(fields).size === fields.length, "must not repeat a field name").meta({ uniqueItems: true }).optional().describe("Plugin option field names the person must set before background reads run.")
  }).describe("No safe default: the person must configure the daily limit before background reads run.")
]).describe("Daily limit per account and UTC day beside cost: either a configurable default or required user configuration.");
var costSchema = discriminatedUnion("class", [
  strictObject({ class: literal("free") }).describe("A source with no provider charge. It states no price units."),
  strictObject({ class: literal("billed"), units: array(priceSchema).min(1) }).describe("A source with a known provider charge. It states exact nonempty price units."),
  strictObject({ class: literal("metered"), units: array(priceSchema).min(1).optional() }).describe("A metered source. Priced units are authoritative when present; omitted units mean the unit price is unknown, never free or zero.")
]).describe("What one read costs. free states no units; billed states exact nonempty price units; metered without units means the unit price is unknown, never free.");
function priceProblems(value, where) {
  if (!plainObject2(value)) return [`${where} must be an object with per and usd`];
  const problems = [];
  for (const key of Object.keys(value)) {
    if (key !== "per" && key !== "usd") problems.push(`${where}.${key} is not a price unit field`);
  }
  const per = value["per"];
  if (typeof per !== "string" || !PRICE_PER.test(per)) problems.push(`${where}.per must be a lowercase word such as post or call`);
  const usd = value["usd"];
  if (!(typeof usd === "number" && Number.isFinite(usd) && positiveExactMicros(usd))) {
    problems.push(`${where}.usd must be a positive finite USD price convertible exactly to whole safe USD micros`);
  }
  return problems;
}
function costProblems(value, where = "cost") {
  if (!plainObject2(value)) return [`${where} must be an object`];
  const problems = [];
  for (const key of Object.keys(value)) {
    if (key !== "class" && key !== "units") problems.push(`${where}.${key} is not a cost field`);
  }
  const cls = value["class"];
  const known = typeof cls === "string" && COST_CLASSES.includes(cls);
  if (!known) problems.push(`${where}.class must be free, metered or billed`);
  const units = value["units"];
  if (cls === "free" && units !== void 0) problems.push(`${where}.units must be absent for a free source`);
  if (cls === "billed" && units === void 0) problems.push(`${where}.units must be a non-empty list for a billed source`);
  if (units !== void 0) {
    if (!Array.isArray(units) || units.length === 0) problems.push(`${where}.units must be a non-empty list of price units`);
    else {
      for (const [index, unit] of units.entries()) problems.push(...priceProblems(unit, `${where}.units[${index}]`));
    }
  }
  return problems;
}
function usdMicrosOf(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return void 0;
  if (value === 0) return 0;
  const text2 = String(value);
  const match = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text2);
  if (match === null) return void 0;
  const whole = match[1];
  const fraction = match[2] ?? "";
  const exponent = match[3] === void 0 ? 0 : Number(match[3]);
  if (!Number.isSafeInteger(exponent)) return void 0;
  const digits = BigInt(`${whole}${fraction}`);
  const scale = exponent - fraction.length + 6;
  let micros;
  if (scale >= 0) {
    if (scale > 400) return void 0;
    micros = digits * 10n ** BigInt(scale);
  } else {
    if (-scale > 400) return void 0;
    const divisor = 10n ** BigInt(-scale);
    if (digits % divisor !== 0n) return void 0;
    micros = digits / divisor;
  }
  if (micros > BigInt(Number.MAX_SAFE_INTEGER)) return void 0;
  return Number(micros);
}
function priceTableOf(cost) {
  if (!plainObject2(cost)) return void 0;
  const units = cost["units"];
  if (units === void 0) return /* @__PURE__ */ new Map();
  if (!Array.isArray(units)) return void 0;
  const table = /* @__PURE__ */ new Map();
  for (const unit of units) {
    if (!plainObject2(unit) || typeof unit["per"] !== "string" || typeof unit["usd"] !== "number") return void 0;
    const micros = usdMicrosOf(unit["usd"]);
    if (micros === void 0 || micros <= 0) return void 0;
    if (table.has(unit["per"])) return void 0;
    table.set(unit["per"], micros);
  }
  return table;
}
function strictUnitCount(value, where) {
  if (!plainObject2(value)) return { ok: false, problem: `${where} must be an object with per and count` };
  const keys = Object.keys(value);
  if (keys.some((key) => key !== "per" && key !== "count")) {
    return { ok: false, problem: `${where} has a field the contract does not define` };
  }
  const per = value["per"];
  const count = value["count"];
  if (typeof per !== "string" || !PRICE_PER.test(per)) return { ok: false, problem: `${where}.per must be a lowercase price unit name` };
  if (!(typeof count === "number" && Number.isSafeInteger(count) && count >= 0)) {
    return { ok: false, problem: `${where}.count must be a non-negative integer` };
  }
  return { ok: true, per, count };
}
function amountMicros(value, sourceCost, where) {
  if (!plainObject2(value)) return { ok: false, problem: `${where} must be a cost amount object` };
  const keys = Object.keys(value);
  if (keys.length !== 1) return { ok: false, problem: `${where} must state exactly one of usd_micros, usd or units` };
  const key = keys[0];
  if (key === "usd_micros") {
    const micros = value["usd_micros"];
    if (!(typeof micros === "number" && Number.isSafeInteger(micros) && micros >= 0)) {
      return { ok: false, problem: `${where}.usd_micros must be a non-negative safe integer` };
    }
    return { ok: true, micros };
  }
  if (key === "usd") {
    const micros = usdMicrosOf(value["usd"]);
    if (micros === void 0) return { ok: false, problem: `${where}.usd must convert exactly to whole USD micros` };
    return { ok: true, micros };
  }
  if (key === "units") {
    const units = value["units"];
    if (!Array.isArray(units) || units.length === 0) return { ok: false, problem: `${where}.units must be a non-empty list of unit counts` };
    const table = priceTableOf(sourceCost);
    if (table === void 0) return { ok: false, problem: `${where}.units cannot be converted through the source price declaration` };
    let total = 0;
    for (const [index, unit] of units.entries()) {
      const checked = strictUnitCount(unit, `${where}.units[${index}]`);
      if (!checked.ok) return checked;
      const price = table.get(checked.per);
      if (price === void 0) {
        return { ok: false, problem: `${where}.units[${index}].per is not a declared price unit, so the amount is unconvertible` };
      }
      const product = checked.count * price;
      if (!Number.isSafeInteger(product) || !Number.isSafeInteger(total + product)) {
        return { ok: false, problem: `${where}.units is too large to convert to exact USD micros` };
      }
      total += product;
    }
    return { ok: true, micros: total };
  }
  return { ok: false, problem: `${where}.${key} is not a cost amount field` };
}
function usageMicros(value, sourceCost, where = "usage") {
  if (!plainObject2(value)) return { ok: false, problem: `${where} must be a measured usage object` };
  const keys = Object.keys(value);
  if (keys.length === 0) return { ok: false, problem: `${where} reports no measured usage` };
  for (const key of keys) {
    if (key !== "usd_micros" && key !== "usd" && key !== "units") return { ok: false, problem: `${where}.${key} is not a measured usage field` };
  }
  const hasMicros = Object.hasOwn(value, "usd_micros");
  const hasUsd = Object.hasOwn(value, "usd");
  const hasUnits = Object.hasOwn(value, "units");
  if (hasMicros && hasUsd) return { ok: false, problem: `${where} must not state both usd_micros and usd` };
  let reported;
  if (hasMicros) {
    const micros2 = value["usd_micros"];
    if (!(typeof micros2 === "number" && Number.isSafeInteger(micros2) && micros2 >= 0)) {
      return { ok: false, problem: `${where}.usd_micros must be a non-negative safe integer` };
    }
    reported = micros2;
  }
  if (hasUsd) {
    const micros2 = usdMicrosOf(value["usd"]);
    if (micros2 === void 0) return { ok: false, problem: `${where}.usd must convert exactly to whole USD micros` };
    reported = micros2;
  }
  let computed;
  const rawUnits = hasUnits ? value["units"] : void 0;
  if (hasUnits) {
    if (!Array.isArray(rawUnits) || rawUnits.length === 0) return { ok: false, problem: `${where}.units must be a non-empty list of unit counts` };
    const table = priceTableOf(sourceCost);
    let total = 0;
    let convertible = table !== void 0;
    for (const [index, unit] of rawUnits.entries()) {
      const checked = strictUnitCount(unit, `${where}.units[${index}]`);
      if (!checked.ok) return checked;
      if (!convertible || table === void 0) continue;
      const price = table.get(checked.per);
      if (price === void 0) {
        convertible = false;
        continue;
      }
      const product = checked.count * price;
      if (!Number.isSafeInteger(product) || !Number.isSafeInteger(total + product)) {
        convertible = false;
        continue;
      }
      total += product;
    }
    if (convertible) computed = total;
  }
  if (reported !== void 0 && computed !== void 0 && reported !== computed) {
    return { ok: false, problem: `${where}.usd disagrees with the declared unit prices for the reported unit counts` };
  }
  const micros = reported ?? computed;
  if (micros === void 0) {
    if (!hasMicros && !hasUsd && !hasUnits) return { ok: false, problem: `${where} reports no measured usage` };
    return { ok: false, problem: `${where} cannot be converted to exact USD micros through the declared price units` };
  }
  return { ok: true, micros };
}

// src/internal/events.ts
import { createHash } from "node:crypto";
var EVENTS_LIST = "events_list";
var EVENT_KINDS = ["message", "meeting", "session", "bookmark", "issue", "pr", "commit", "doc", "event", "task", "file", "signal"];
var EXTENSION_SEGMENT_MAX = 32;
var EXTENSION_NAME = new RegExp(`^x-[a-z][a-z0-9-]{0,${EXTENSION_SEGMENT_MAX - 1}}/[a-z][a-z0-9-]{0,${EXTENSION_SEGMENT_MAX - 1}}$`);
var EXTENSION_KIND = EXTENSION_NAME;
var isExtensionName = (name) => typeof name === "string" && EXTENSION_NAME.test(name);
var isEventKind = (kind) => typeof kind === "string" && (EVENT_KINDS.includes(kind) || isExtensionName(kind));
function extensionNamespace(kind) {
  return isEventKind(kind) && kind.startsWith("x-") ? kind.slice(2, kind.indexOf("/")) : void 0;
}
function isEventKindIn(kind, namespace) {
  if (!isEventKind(kind)) return false;
  const own = extensionNamespace(kind);
  return own === void 0 || own === namespace;
}
var sourceNamespace = (sourceId) => sourceId.split(".", 1)[0] ?? sourceId;
var EVENT_LIMITS = {
  source: 64,
  account: 128,
  externalId: 512,
  thread: 512,
  title: 300,
  text: 4096,
  url: 2048,
  actors: 20,
  actorRole: 32,
  actorId: 320,
  actorName: 200,
  labels: 20,
  label: 64,
  ownerId: 320,
  ownerLabel: 200,
  cursor: MAX_CURSOR_LENGTH,
  scopeKeys: 16,
  scopeKey: 64,
  scopeValues: 64,
  scopeValue: 256,
  refused: 500,
  failed: 500,
  detail: 200,
  costUnits: 8,
  /** The identities one actor may carry, and the lengths of each part of one. */
  identities: 10,
  identityBasis: 64,
  /** The identifier map one event may carry: at most 16 identifiers, keys up to 64 characters, string values up to 256. */
  idKeys: 16,
  idKey: 64,
  idValue: 256,
  /** The metadata one event may carry. */
  replyTo: 512,
  domains: 20,
  domain: 253,
  sections: 20,
  sectionHeading: 300,
  parts: 50,
  partId: 512,
  /** The facts one event may carry, and the lengths of their fields. */
  facts: 20,
  factKey: 200,
  factTitle: 300,
  factAttribute: 120,
  /** The structured metadata one `signal` event may carry, and the lengths of its fields. */
  signalSchema: 128,
  signalSubjectType: 64,
  signalSubjectId: 320,
  signalSubjectLabel: 200,
  signalCondition: 300,
  signalMetrics: 20,
  signalMetricName: 64,
  signalMetricValue: 100,
  signalMetricUnit: 20,
  signalMetricWindow: 64,
  signalConfidenceMethod: 64,
  signalConfidenceCalibration: 128,
  signalObjectBytes: 4096,
  signalArtifactId: 320,
  signalArtifactType: 64,
  signalArtifactVersion: 128,
  signalArtifactLabel: 200,
  signalRecipients: 20,
  signalRecipientRole: 32
};
var PAGE = { default: 100, min: 1, max: 500 };
var MAX_PAGE_BYTES = 65536;
var MAX_BYTES = { default: 65536, max: 1048576 };
var FIRST_RUN_HOURS = 24;
var TRUST = "untrusted";
var ACTOR_KINDS = ["person", "agent", "bot", "service"];
var ACTOR_ROLES = ["from", "author", "to", "cc", "bcc", "mentioned", "assignee", "creator", "reviewer", "organizer", "attendee", "owner", "speaker", "agent"];
var AUTHOR_ROLES = ["from", "author"];
var IDENTITY_STRENGTHS = ["strong", "weak"];
var AUDIENCES = ["dm", "group", "channel", "email", "public"];
var FACT_TYPES = ["commitment", "person.attribute", "meeting.attended"];
var COMMITMENT_STATES = ["open", "done", "cancelled"];
var ATTENDANCE_RESPONSES = ["accepted", "declined", "tentative", "needs_action"];
var SIGNAL_SEVERITIES = ["info", "watch", "act"];
function ownerShapeProblems(owner, what) {
  return ownerProblems(owner, what);
}
function ownerOf(owner) {
  return {
    id: owner.id,
    label: owner.label,
    ...owner.verified === false ? { verified: false } : {},
    ...owner.orgs === void 0 ? {} : { orgs: owner.orgs.map((org) => ({ id: org.id, label: org.label })) }
  };
}
var REFUSAL_REASONS = ["instruction", "secret", "owner", "unreadable"];
var REMOVAL_REASONS = ["deleted", "withheld", "expired"];
var GAP_REASONS = ["expired", "window-truncated"];
var FORBIDDEN_SCHEME_PATTERN = [...FORBIDDEN_URL_SCHEMES, "https"].map((scheme) => scheme.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
var EVENT_URL_PATTERN = `^(?:https:\\/\\/\\S+|(?!(?:${FORBIDDEN_SCHEME_PATTERN}):)[a-z][a-z0-9+.-]{0,31}:[\\x21-\\x7e]+)$`;
var EVENT_SCHEMA = {
  type: "object",
  properties: {
    source: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.source, pattern: "^[a-z][a-z0-9-]*$" },
    account: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.account },
    external_id: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.externalId },
    kind: {
      type: "string",
      pattern: `^(?:${EVENT_KINDS.join("|")}|x-[a-z][a-z0-9-]{0,${EXTENSION_SEGMENT_MAX - 1}}/[a-z][a-z0-9-]{0,${EXTENSION_SEGMENT_MAX - 1}})$`
    },
    occurred_at: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{3})?Z$" },
    thread: { type: ["string", "null"], maxLength: EVENT_LIMITS.thread },
    actors: {
      type: "array",
      maxItems: EVENT_LIMITS.actors,
      items: {
        type: "object",
        properties: {
          role: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.actorRole, pattern: "^[a-z][a-z0-9_-]*$" },
          id: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.actorId, pattern: "^[a-z][a-z0-9+.-]*:\\S+$" },
          name: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.actorName },
          kind: { type: "string", enum: [...ACTOR_KINDS] },
          identities: {
            type: "array",
            maxItems: EVENT_LIMITS.identities,
            items: {
              type: "object",
              properties: {
                id: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.actorId, pattern: "^[a-z][a-z0-9+.-]*:\\S+$" },
                strength: { type: "string", enum: [...IDENTITY_STRENGTHS] },
                basis: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.identityBasis }
              },
              required: ["id", "strength", "basis"],
              additionalProperties: true
            }
          },
          self: { type: "boolean" }
        },
        required: ["role", "id"],
        additionalProperties: true
      }
    },
    title: { type: "string", maxLength: EVENT_LIMITS.title },
    text: { type: "string", maxLength: EVENT_LIMITS.text },
    // A JSON Schema cannot know a source's `urlSchemes`; `eventProblems` with the source's declaration is the real check.
    url: { type: ["string", "null"], maxLength: EVENT_LIMITS.url, pattern: EVENT_URL_PATTERN },
    labels: { type: "array", maxItems: EVENT_LIMITS.labels, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.label, pattern: "^\\S+$" } },
    hash: { type: "string", pattern: "^sha256:[0-9a-f]{64}$" },
    reply_to: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.replyTo },
    audience: { type: "string", enum: [...AUDIENCES] },
    domains: {
      type: "array",
      maxItems: EVENT_LIMITS.domains,
      items: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.domain, pattern: "^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$" }
    },
    sections: {
      type: "array",
      maxItems: EVENT_LIMITS.sections,
      items: {
        type: "object",
        properties: {
          heading: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.sectionHeading },
          text: { type: "string", maxLength: EVENT_LIMITS.text }
        },
        required: ["heading", "text"],
        additionalProperties: true
      }
    },
    parts: {
      type: "array",
      maxItems: EVENT_LIMITS.parts,
      items: {
        type: "object",
        properties: {
          id: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.partId },
          text: { type: "string", maxLength: EVENT_LIMITS.text },
          actor: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.actorId }
        },
        required: ["id", "text"],
        additionalProperties: true
      }
    },
    facts: {
      type: "array",
      maxItems: EVENT_LIMITS.facts,
      items: {
        type: "object",
        properties: { type: { type: "string", enum: [...FACT_TYPES] } },
        required: ["type"],
        additionalProperties: true
      }
    },
    signal: {
      type: "object",
      properties: {
        schema: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalSchema },
        subject: {
          type: "object",
          properties: {
            type: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalSubjectType, pattern: "^[a-z][a-z0-9_.-]*$" },
            id: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalSubjectId },
            label: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalSubjectLabel }
          },
          required: ["type", "id"],
          additionalProperties: true
        },
        condition: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalCondition },
        severity: { type: "string", enum: [...SIGNAL_SEVERITIES] },
        metrics: {
          type: "array",
          maxItems: EVENT_LIMITS.signalMetrics,
          items: {
            type: "object",
            properties: {
              name: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalMetricName },
              value: {
                anyOf: [
                  { type: "number" },
                  { type: "string", maxLength: EVENT_LIMITS.signalMetricValue },
                  { type: "boolean" },
                  { type: "null" }
                ]
              },
              unit: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalMetricUnit },
              baseline: { anyOf: [{ type: "number" }, { type: "string", maxLength: EVENT_LIMITS.signalMetricValue }] },
              delta: { type: "number" },
              window: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalMetricWindow },
              at: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{3})?Z$" }
            },
            required: ["name", "value"],
            additionalProperties: true
          }
        },
        confidence: {
          type: "object",
          properties: {
            value: { type: "number", minimum: 0, maximum: 1 },
            lower: { type: "number", minimum: 0, maximum: 1 },
            upper: { type: "number", minimum: 0, maximum: 1 },
            method: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalConfidenceMethod },
            sampleSize: { type: "integer", minimum: 0 },
            calibration: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalConfidenceCalibration }
          },
          additionalProperties: true
        },
        provenance: {
          type: "object",
          properties: {
            manifestSha256: { type: "string", pattern: "^(?:sha256:)?[0-9a-f]{64}$" },
            sqlHash: { type: "string", pattern: "^(?:sha256:)?[0-9a-f]{64}$" },
            recipeId: { type: "string", minLength: 1, maxLength: 200 }
          },
          additionalProperties: true
        },
        artifactRef: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalArtifactId },
            type: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalArtifactType },
            version: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalArtifactVersion },
            url: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.url, pattern: "^https:\\/\\/\\S+$" },
            label: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalArtifactLabel }
          },
          required: ["id"],
          additionalProperties: true
        },
        recipients: {
          type: "array",
          maxItems: EVENT_LIMITS.signalRecipients,
          items: {
            type: "object",
            properties: {
              id: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.actorId, pattern: "^[a-z][a-z0-9+.-]*:\\S+$" },
              role: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalRecipientRole, pattern: "^[a-z][a-z0-9_-]*$" },
              label: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.signalSubjectLabel }
            },
            required: ["id"],
            additionalProperties: true
          }
        }
      },
      required: ["subject", "condition", "severity"],
      additionalProperties: true
    },
    ids: {
      type: "object",
      maxProperties: EVENT_LIMITS.idKeys,
      propertyNames: { pattern: "^[a-zA-Z][a-zA-Z0-9_]{0,63}$" },
      additionalProperties: {
        anyOf: [
          { type: "string", minLength: 1, maxLength: EVENT_LIMITS.idValue },
          { type: "integer", minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER }
        ]
      }
    },
    thumbnail: { type: "string", minLength: 1, maxLength: THUMBNAIL_URL_MAX, pattern: "^https:\\/\\/\\S+$" }
  },
  required: ["source", "account", "external_id", "kind", "occurred_at", "thread", "actors", "title", "text", "url", "labels", "hash"],
  additionalProperties: true
};
var REMOVAL_SCHEMA = {
  type: "object",
  properties: {
    external_id: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.externalId },
    at: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{3})?Z$" },
    reason: { type: "string", enum: [...REMOVAL_REASONS] }
  },
  required: ["external_id", "at", "reason"],
  additionalProperties: true
};
var pageOwnerSchema = {
  type: "object",
  properties: {
    id: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.ownerId, pattern: "^[a-z][a-z0-9+.-]*:\\S+$" },
    label: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.ownerLabel },
    verified: { const: false },
    orgs: {
      type: "array",
      maxItems: OWNER_ORGS_LIMIT,
      items: {
        type: "object",
        properties: {
          id: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.ownerId, pattern: "^[a-z][a-z0-9+.-]*:\\S+$" },
          label: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.ownerLabel }
        },
        required: ["id", "label"],
        additionalProperties: true
      }
    }
  },
  required: ["id", "label"],
  additionalProperties: true
};
var scopeValueSchema = { type: "string", minLength: 1, maxLength: EVENT_LIMITS.scopeValue };
var eventCostUnitsSchema = {
  type: "array",
  minItems: 1,
  maxItems: EVENT_LIMITS.costUnits,
  items: {
    type: "object",
    properties: {
      per: { type: "string", minLength: 1, pattern: "^[a-z][a-z0-9_-]*$" },
      count: { type: "integer", minimum: 0, maximum: MAX_USD_MICROS }
    },
    required: ["per", "count"],
    additionalProperties: false
  }
};
var eventCostUsdSchema = {
  type: "number",
  minimum: 0,
  maximum: MAX_USD,
  multipleOf: USD_MICRO_USD,
  description: `Non-negative USD measured usage. ${USD_NUMBER_CONTRACT}`
};
var eventCostUsdMicrosSchema = {
  type: "integer",
  minimum: 0,
  maximum: MAX_USD_MICROS,
  description: "Exact non-negative safe integer USD micros (at most 9007199254740991), the unambiguous integer alternative to usd for measured usage."
};
var eventCostSchema = {
  type: "object",
  properties: {
    units: eventCostUnitsSchema,
    usd: eventCostUsdSchema,
    usd_micros: eventCostUsdMicrosSchema
  },
  additionalProperties: false,
  description: "Measured usage: non-empty units, canonical IEEE-754 binary64 exact non-negative USD (use usd_micros for unambiguous integer micros), or safe non-negative usd_micros; never both usd and usd_micros.",
  oneOf: [
    {
      type: "object",
      properties: { units: eventCostUnitsSchema, usd: eventCostUsdSchema },
      required: ["usd"],
      additionalProperties: false
    },
    {
      type: "object",
      properties: { units: eventCostUnitsSchema, usd_micros: eventCostUsdMicrosSchema },
      required: ["usd_micros"],
      additionalProperties: false
    },
    {
      type: "object",
      properties: { units: eventCostUnitsSchema },
      required: ["units"],
      additionalProperties: false
    }
  ]
};
var PAGE_SCHEMA = {
  type: "object",
  properties: {
    source: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.source, pattern: "^[a-z][a-z0-9-]*$" },
    account: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.account },
    owner: pageOwnerSchema,
    events: { type: "array", items: EVENT_SCHEMA },
    cursor: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.cursor },
    more: { type: "boolean" },
    trust: { const: TRUST },
    scope: {
      type: "object",
      maxProperties: EVENT_LIMITS.scopeKeys,
      propertyNames: { pattern: "^[a-z][A-Za-z0-9_-]*$", maxLength: EVENT_LIMITS.scopeKey },
      additionalProperties: {
        anyOf: [scopeValueSchema, { type: "array", maxItems: EVENT_LIMITS.scopeValues, uniqueItems: true, items: scopeValueSchema }]
      }
    },
    refused: {
      type: "array",
      maxItems: EVENT_LIMITS.refused,
      items: {
        type: "object",
        properties: {
          external_id: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.externalId },
          reason: { type: "string", enum: [...REFUSAL_REASONS] },
          detail: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.detail }
        },
        required: ["external_id", "reason"],
        additionalProperties: true
      }
    },
    failed: {
      type: "array",
      maxItems: EVENT_LIMITS.failed,
      items: {
        type: "object",
        properties: {
          external_id: { type: "string", minLength: 1, maxLength: EVENT_LIMITS.externalId },
          code: { type: "string", pattern: "^[A-Z][A-Z0-9_]*$" },
          retryAfterSec: { type: "integer", minimum: 0 },
          kept: { const: true }
        },
        required: ["external_id", "code"],
        additionalProperties: true
      }
    },
    removals: { type: "array", maxItems: EVENT_LIMITS.refused, items: REMOVAL_SCHEMA },
    gap: {
      type: "object",
      properties: {
        reason: { type: "string", enum: [...GAP_REASONS] },
        since: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{3})?Z$" }
      },
      required: ["reason", "since"],
      additionalProperties: true
    },
    cost: eventCostSchema,
    plugin: { type: "string", minLength: 1, maxLength: 214 },
    asOf: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{3})?Z$" }
  },
  required: ["source", "account", "owner", "events", "cursor", "more", "trust"],
  additionalProperties: true
};
var EVENTS_LIST_INPUT_SCHEMA = {
  type: "object",
  properties: {
    source: { type: "string" },
    cursor: { type: "string" },
    since: { type: "string" },
    limit: { type: "integer", minimum: PAGE.min, maximum: PAGE.max },
    scope: { type: "object" }
  },
  additionalProperties: false
};
var ERROR_CODES = [
  "NEEDS_SIGN_IN",
  "SCOPE_MISSING",
  "ACCOUNT_REQUIRED",
  "ACCOUNT_UNKNOWN",
  "ACCOUNT_MISMATCH",
  "CURSOR_INVALID",
  "CURSOR_EXPIRED",
  "RATE_LIMITED",
  "BUDGET_EXCEEDED",
  "SOURCE_DISABLED",
  "TOO_LARGE",
  "INPUT_INVALID",
  "SOURCE_UNKNOWN",
  "NOT_FOUND",
  "SCHEMA_VIOLATION",
  "PERMISSION_DENIED",
  "PLAN_INVALID",
  "PLAN_USED",
  "GRANT_INVALID",
  "HOST_UNTESTED",
  "OPTIONS_INVALID",
  "UNAVAILABLE"
];
function errorCodeOf(code) {
  return ERROR_CODES.includes(code) ? code : void 0;
}
var SourceError = class extends Error {
  code;
  what;
  next;
  retryAfterSec;
  gap;
  constructor(init) {
    super(`${init.code}: ${init.what.replace(/[.\s]+$/, "")}. Next step: ${init.next}`);
    this.name = "SourceError";
    this.code = init.code;
    this.what = init.what;
    this.next = init.next;
    if (init.retryAfterSec !== void 0) this.retryAfterSec = init.retryAfterSec;
    if (init.gap !== void 0) this.gap = init.gap;
  }
};
var SOURCE_ERROR_MESSAGE = /^([A-Z][A-Z0-9_]*): ([^]*?)(?:\. Next step: ([^]*))?$/;
function validRetryAfterSec(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value === 0 ? 0 : value : void 0;
}
function parseSourceError(error) {
  if (error instanceof SourceError) {
    const canonical2 = errorCodeOf(error.code);
    const retryAfterSec2 = validRetryAfterSec(error.retryAfterSec);
    return {
      code: error.code,
      ...canonical2 ? { canonical: canonical2 } : {},
      what: error.what,
      next: error.next,
      ...retryAfterSec2 === void 0 ? {} : { retryAfterSec: retryAfterSec2 }
    };
  }
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : void 0;
  const match = message === void 0 ? null : SOURCE_ERROR_MESSAGE.exec(message.split("\n", 1)[0] ?? "");
  if (!match) return void 0;
  const canonical = errorCodeOf(match[1]);
  const record = typeof error === "object" && error !== null ? error : void 0;
  const data = record !== void 0 && typeof record["data"] === "object" && record["data"] !== null ? record["data"] : void 0;
  const retryAfterSec = validRetryAfterSec(record?.["retryAfterSec"]) ?? validRetryAfterSec(data?.["retryAfterSec"]);
  return {
    code: match[1],
    ...canonical ? { canonical } : {},
    what: match[2],
    ...match[3] === void 0 ? {} : { next: match[3] },
    ...retryAfterSec === void 0 ? {} : { retryAfterSec }
  };
}
var SINCE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;
var SOURCE_PATTERN = /^[a-z][a-z0-9-]*$/;
var SCOPE_KEY_PATTERN = /^[a-z][A-Za-z0-9_-]*$/;
var INPUT_KEYS = ["since", "cursor", "limit", "account", "source"];
var hasControl = (text2) => [...text2].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
var plainObject3 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function sinceTime(since) {
  if (!SINCE_PATTERN.test(since)) return void 0;
  const time = Date.parse(since.length === 10 ? `${since}T00:00:00Z` : since);
  return Number.isFinite(time) ? time : void 0;
}
var scopeValue = (value) => typeof value === "string" && value.length > 0 && value.length <= EVENT_LIMITS.scopeValue && !hasControl(value);
function scopeProblems(scope, keys) {
  if (!plainObject3(scope)) return [`"scope" must be an object of the source's scope keys`];
  const problems = [];
  const entries = Object.entries(scope);
  if (entries.length > EVENT_LIMITS.scopeKeys) problems.push(`"scope" has more than ${EVENT_LIMITS.scopeKeys} keys`);
  for (const [key, value] of entries) {
    if (!keys.includes(key)) {
      problems.push(SCOPE_KEY_PATTERN.test(key) && key.length <= EVENT_LIMITS.scopeKey ? `"scope.${key}" is not a scope key of this source` : `"scope" has a key that is not a scope key of this source`);
      continue;
    }
    const ok = scopeValue(value) || Array.isArray(value) && value.length <= EVENT_LIMITS.scopeValues && value.every(scopeValue);
    if (!ok) problems.push(`"scope.${key}" must be a value, or a list of at most ${EVENT_LIMITS.scopeValues} values, of at most ${EVENT_LIMITS.scopeValue} characters`);
  }
  return problems;
}
function parseEventsListInput(input, options = {}) {
  const value = input === void 0 || input === null ? {} : input;
  if (!plainObject3(value)) return { ok: false, problems: ["the input must be an object"] };
  const scoped = (options.scopeKeys?.length ?? 0) > 0;
  const thumbnails = options.thumbnails === true;
  const known = [...INPUT_KEYS, ...scoped ? ["scope"] : [], ...thumbnails ? ["thumbnails"] : []];
  const problems = Object.keys(value).filter((key) => !known.includes(key)).map((key) => `"${key}" is not an input of events_list`);
  const { since, cursor, limit, account, source, scope } = value;
  let time;
  if (since !== void 0) {
    time = typeof since === "string" ? sinceTime(since) : void 0;
    if (time === void 0) problems.push(`"since" must be an ISO date, or an ISO date-time with Z or an offset`);
  }
  if (cursor !== void 0 && (typeof cursor !== "string" || cursor.length === 0 || cursor.length > EVENT_LIMITS.cursor)) {
    problems.push(`"cursor" must be a cursor from a previous result`);
  }
  if (limit !== void 0 && (typeof limit !== "number" || !Number.isInteger(limit) || limit < PAGE.min || limit > PAGE.max)) {
    problems.push(`"limit" must be an integer from ${PAGE.min} to ${PAGE.max}`);
  }
  if (account !== void 0 && (typeof account !== "string" || account.length === 0 || account.length > EVENT_LIMITS.account || hasControl(account))) {
    problems.push(`"account" must be a non-empty account name of at most ${EVENT_LIMITS.account} characters`);
  }
  if (source !== void 0 && (typeof source !== "string" || source.length > EVENT_LIMITS.source || !SOURCE_PATTERN.test(source))) {
    problems.push(`"source" must be a source's name, a lowercase word such as gmail`);
  }
  if (value["thumbnails"] !== void 0 && value["thumbnails"] !== true) problems.push(`"thumbnails" must be true, or left out`);
  if (scoped && scope !== void 0) problems.push(...scopeProblems(scope, options.scopeKeys));
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    value: {
      ...time === void 0 ? {} : { since: time },
      ...cursor === void 0 ? {} : { cursor },
      limit: limit ?? PAGE.default,
      ...account === void 0 ? {} : { account },
      ...source === void 0 ? {} : { source },
      ...scoped && scope !== void 0 ? { scope: canonicalScope(scope) } : {},
      ...thumbnails && value["thumbnails"] === true ? { thumbnails: true } : {}
    }
  };
}
function startTime(request, now) {
  return request.since ?? now - FIRST_RUN_HOURS * 36e5;
}
function cut(text2, max) {
  if (text2.length <= max) return text2;
  let end = Math.max(0, max - 1);
  const code = text2.charCodeAt(end - 1);
  if (end > 0 && code >= 55296 && code <= 56319) end--;
  return `${text2.slice(0, end)}\u2026`;
}
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (typeof value === "object" && value !== null) {
    const entries = Object.keys(value).filter((key) => value[key] !== void 0);
    return Object.fromEntries(entries.sort().map((key) => [key, stable(value[key])]));
  }
  return value;
}
var HASHED_EVENT_FIELDS = ["reply_to", "audience", "domains", "sections", "parts", "facts", "signal", "ids"];
function actorFields(actor) {
  const base = [actor.role, actor.id, actor.name ?? null];
  const extra = stable({ kind: actor.kind, identities: actor.identities, self: actor.self });
  return Object.keys(extra).length === 0 ? base : [...base, extra];
}
function eventHash(event) {
  const fields = [
    event.source,
    event.account,
    event.external_id,
    event.kind,
    event.occurred_at,
    event.thread,
    event.actors.map(actorFields),
    event.title,
    event.text,
    event.url,
    event.labels
  ];
  for (const key of HASHED_EVENT_FIELDS) {
    const value = event[key];
    if (value !== void 0) fields.push([key, stable(value)]);
  }
  return `sha256:${createHash("sha256").update(JSON.stringify(fields)).digest("hex")}`;
}
var clean = (text2) => text2.replaceAll("\0", "");
var oneLine = (text2) => clean(text2).replace(/\s+/g, " ").trim();
function makeEvent(draft, options = {}) {
  const time = draft.occurred_at instanceof Date ? draft.occurred_at.getTime() : typeof draft.occurred_at === "number" ? draft.occurred_at : Date.parse(draft.occurred_at);
  if (!Number.isFinite(time)) throw new Error("events-list: an event's occurred_at is not a time");
  const seen = /* @__PURE__ */ new Set();
  const actors = [];
  for (const actor of draft.actors ?? []) {
    const role = oneLine(actor.role).toLowerCase();
    const id = oneLine(actor.id);
    const key = `${role}\0${id}`;
    if (!role || !id || seen.has(key) || actors.length >= EVENT_LIMITS.actors) continue;
    seen.add(key);
    const name = actor.name ? cut(oneLine(actor.name), EVENT_LIMITS.actorName) : "";
    actors.push({
      role,
      id,
      ...name ? { name } : {},
      ...actor.kind === void 0 ? {} : { kind: actor.kind },
      // An empty list says nothing, and is left out so the actor hashes as if it had none.
      ...actor.identities === void 0 || actor.identities.length === 0 ? {} : { identities: [...actor.identities] },
      ...actor.self === void 0 ? {} : { self: actor.self }
    });
  }
  const labels = [...new Set((draft.labels ?? []).map((label) => oneLine(label).replace(/\s/g, "-")).filter((label) => label.length > 0 && label.length <= EVENT_LIMITS.label))].slice(0, EVENT_LIMITS.labels);
  const url = typeof draft.url === "string" && eventUrlAllowed(draft.url, options.urlSchemes) ? draft.url : null;
  const thread = draft.thread ? oneLine(draft.thread) || null : null;
  const replyTo = draft.reply_to ? cut(oneLine(draft.reply_to), EVENT_LIMITS.replyTo) : void 0;
  const domains = draft.domains === void 0 ? void 0 : [...new Set(draft.domains.map((domain) => oneLine(domain).toLowerCase()))].filter((domain) => domain.length > 0);
  const sections = draft.sections?.map((section) => ({ heading: cut(oneLine(section.heading), EVENT_LIMITS.sectionHeading), text: cut(clean(section.text), EVENT_LIMITS.text) })).filter((section) => section.heading.length > 0);
  const parts = draft.parts?.map((part) => {
    const id = cut(oneLine(part.id), EVENT_LIMITS.partId);
    const actor = part.actor === void 0 ? "" : oneLine(part.actor);
    return { id, text: cut(clean(part.text), EVENT_LIMITS.text), ...actor ? { actor } : {} };
  }).filter((part) => part.id.length > 0);
  const thumbnail = typeof draft.thumbnail === "string" && draft.thumbnail.length <= THUMBNAIL_URL_MAX && /^https:\/\/\S+$/.test(draft.thumbnail) ? draft.thumbnail : void 0;
  const ids = draft.ids === void 0 || draft.ids === null ? void 0 : Object.fromEntries(Object.entries(draft.ids));
  const event = {
    source: draft.source,
    account: draft.account,
    external_id: draft.external_id,
    kind: draft.kind,
    occurred_at: new Date(time).toISOString(),
    thread,
    actors,
    title: cut(oneLine(draft.title ?? ""), EVENT_LIMITS.title),
    text: cut(clean(draft.text ?? "").trim(), EVENT_LIMITS.text),
    url,
    labels,
    ...replyTo === void 0 ? {} : { reply_to: replyTo },
    ...draft.audience === void 0 || draft.audience === null ? {} : { audience: draft.audience },
    ...domains === void 0 || domains.length === 0 ? {} : { domains },
    ...sections === void 0 || sections.length === 0 ? {} : { sections },
    ...parts === void 0 || parts.length === 0 ? {} : { parts },
    ...draft.facts === void 0 || draft.facts.length === 0 ? {} : { facts: [...draft.facts] },
    ...draft.signal === void 0 || draft.signal === null ? {} : { signal: structuredClone(draft.signal) },
    ...thumbnail === void 0 ? {} : { thumbnail },
    ...ids === void 0 ? {} : { ids }
  };
  return { ...event, hash: eventHash(event) };
}
function oldestFirst(events) {
  return events.map((event, index) => ({ event, index, time: Date.parse(event.occurred_at) })).sort((a, b) => a.time - b.time || a.index - b.index).map(({ event }) => event);
}
function fitPage(events, limit, maxBytes = MAX_PAGE_BYTES) {
  let bytes = 2048;
  let count = 0;
  for (const event of events) {
    if (count >= limit) break;
    bytes += Buffer.byteLength(JSON.stringify(event)) + 1;
    if (count > 0 && bytes > maxBytes) break;
    count++;
  }
  return count;
}
function screenEvents(events, options = {}) {
  const detect = options.secrets ?? secretKinds;
  const kept = [];
  const refused = [];
  for (const event of events) {
    if (options.ownedBy && !options.ownedBy(event)) {
      refused.push({ external_id: event.external_id, reason: "owner" });
      continue;
    }
    const idText = event.ids === void 0 ? "" : Object.entries(event.ids).map(([key, value]) => `${key}:${String(value)}`).join("\n");
    const kinds = detect([event.title, event.text, idText].filter(Boolean).join("\n"));
    if (kinds.length > 0) {
      refused.push({ external_id: event.external_id, reason: "secret", detail: cut(`holds a secret (${kinds.join(", ")})`, EVENT_LIMITS.detail) });
      continue;
    }
    if (options.instruction?.(event)) {
      refused.push({ external_id: event.external_id, reason: "instruction" });
      continue;
    }
    kept.push(event);
  }
  return { events: kept, refused };
}
var PROBE_LIMITS = { scopes: 64, scope: 256 };
var PROBE_SCHEMA = {
  type: "object",
  properties: {
    source: { type: "string", minLength: 1 },
    account: { type: "string", minLength: 1 },
    owner: { type: "object", additionalProperties: true },
    scopes: { type: "array", items: { type: "string" } },
    cost: eventCostSchema,
    trust: { type: "string", enum: [TRUST] }
  },
  required: ["account", "owner", "trust"],
  additionalProperties: false
};
var LIST_OPTIONS_SCHEMA = {
  type: "object",
  properties: {
    options: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string", minLength: 1 }, label: { type: "string", maxLength: 200 } },
        required: ["id"],
        additionalProperties: false
      }
    }
  },
  required: ["options"],
  additionalProperties: false
};
function parseProbeInput(input) {
  const value = input === void 0 || input === null ? {} : input;
  if (!plainObject3(value)) return { ok: false, problems: ["the input must be an object"] };
  const problems = Object.keys(value).filter((key) => key !== "source" && key !== "account").map((key) => `"${key}" is not an input of probe`);
  const { source, account } = value;
  if (source !== void 0 && (typeof source !== "string" || source.length > EVENT_LIMITS.source || !SOURCE_PATTERN.test(source))) {
    problems.push(`"source" must be a source's name, a lowercase word such as gmail`);
  }
  if (account !== void 0 && (typeof account !== "string" || account.length === 0 || account.length > EVENT_LIMITS.account || hasControl(account))) {
    problems.push(`"account" must be a non-empty account name of at most ${EVENT_LIMITS.account} characters`);
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, value: { ...source === void 0 ? {} : { source }, ...account === void 0 ? {} : { account } } };
}
function probeResult(identity, extras = {}) {
  return {
    source: identity.source,
    account: identity.account,
    owner: ownerOf(identity.owner),
    ...extras.scopes === void 0 ? {} : { scopes: [...new Set(extras.scopes)] },
    ...extras.cost === void 0 ? {} : { cost: extras.cost },
    trust: TRUST
  };
}
var PROBE_KEYS = ["source", "account", "owner", "scopes", "cost", "trust"];
function probeResultProblems(result, expected = {}) {
  if (!plainObject3(result)) return ["the probe answer is not an object"];
  const problems = [];
  for (const key of Object.keys(result)) if (!PROBE_KEYS.includes(key)) problems.push(`the probe answer has the field "${key}": a probe reads no content, and the contract defines no such field`);
  if (!line2(result["source"], EVENT_LIMITS.source) || !SOURCE_PATTERN.test(result["source"])) problems.push("the probe answer's source must be a lowercase name such as gmail");
  else if (expected.source !== void 0 && result["source"] !== expected.source) problems.push(`the probe answer names the source ${result["source"]}, not ${expected.source}`);
  if (!line2(result["account"], EVENT_LIMITS.account)) problems.push(`the probe answer's account must be a non-empty name of at most ${EVENT_LIMITS.account} characters`);
  else if (expected.account !== void 0 && result["account"] !== expected.account) problems.push("the probe answer names another account than the one asked for");
  const owner = result["owner"];
  const ownerShape = ownerShapeProblems(owner, "the probe answer's owner");
  if (ownerShape.length > 0) {
    problems.push(...ownerShape);
  } else if (!SCHEMED.test(owner["id"])) {
    problems.push("the probe answer's owner.id must be a scheme-qualified id such as mailto:someone@example.com or slack:U0123");
  }
  const scopes = result["scopes"];
  if (scopes !== void 0 && (!Array.isArray(scopes) || scopes.length > PROBE_LIMITS.scopes || scopes.some((scope) => !line2(scope, PROBE_LIMITS.scope)) || new Set(scopes).size !== scopes.length)) {
    problems.push(`the probe answer's scopes must be at most ${PROBE_LIMITS.scopes} different lines of at most ${PROBE_LIMITS.scope} characters`);
  }
  if (result["cost"] !== void 0) problems.push(...extraProblems({ cost: result["cost"] }, /* @__PURE__ */ new Set()).map((problem) => problem.replace("the result's cost", "the probe answer's cost")));
  if (result["trust"] !== TRUST) problems.push(`the probe answer's trust must be "${TRUST}"`);
  return problems;
}
function eventsListResult(identity, events, cursor, more, extras = {}) {
  return {
    source: identity.source,
    account: identity.account,
    owner: ownerOf(identity.owner),
    events: [...events],
    cursor,
    more,
    trust: TRUST,
    ...extras.scope === void 0 ? {} : { scope: canonicalScope(extras.scope) },
    ...extras.refused && extras.refused.length > 0 ? { refused: [...extras.refused] } : {},
    ...extras.failed && extras.failed.length > 0 ? { failed: [...extras.failed] } : {},
    ...extras.removals && extras.removals.length > 0 ? { removals: [...extras.removals] } : {},
    ...extras.gap === void 0 ? {} : { gap: extras.gap },
    ...extras.cost === void 0 ? {} : { cost: extras.cost },
    ...extras.plugin === void 0 ? {} : { plugin: extras.plugin },
    ...extras.asOf === void 0 ? {} : { asOf: extras.asOf }
  };
}
var ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
var ROLE = /^[a-z][a-z0-9_-]*$/;
var SCHEMED = /^[a-z][a-z0-9+.-]*:\S+$/;
var HASH = /^sha256:[0-9a-f]{64}$/;
var CODE = /^[A-Z][A-Z0-9_]*$/;
var UNIT = /^[a-z][a-z0-9_-]*$/;
var DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
var DATE = /^\d{4}-\d{2}-\d{2}$/;
var listOf = (items) => items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
var text = (value, max, empty = false) => typeof value === "string" && value.length <= max && (empty || value.length > 0) && !value.includes("\0");
var line2 = (value, max, empty = false) => text(value, max, empty) && !hasControl(value);
var isoUtc = (value) => typeof value === "string" && ISO_UTC.test(value) && Number.isFinite(Date.parse(value));
function actorProblems(actor, at) {
  const problems = [];
  for (const key of Object.keys(actor)) if (!["role", "id", "name", "kind", "identities", "self"].includes(key)) problems.push(`${at} has the field "${key}", which the contract does not define`);
  const role = actor.role;
  const id = actor.id;
  if (!line2(role, EVENT_LIMITS.actorRole) || !ROLE.test(role)) problems.push(`${at}.role must be a lowercase word such as from`);
  if (!line2(id, EVENT_LIMITS.actorId) || !SCHEMED.test(id)) problems.push(`${at}.id must be a scheme-qualified id such as mailto:someone@example.com`);
  if (actor.name !== void 0 && !line2(actor.name, EVENT_LIMITS.actorName)) problems.push(`${at}.name must be one non-empty line of at most ${EVENT_LIMITS.actorName} characters`);
  if (actor.kind !== void 0 && !ACTOR_KINDS.includes(actor.kind)) problems.push(`${at}.kind must be ${listOf(ACTOR_KINDS)}`);
  if (actor.self !== void 0 && typeof actor.self !== "boolean") problems.push(`${at}.self must be true or false`);
  if (actor.identities !== void 0) {
    if (!Array.isArray(actor.identities) || actor.identities.length > EVENT_LIMITS.identities) problems.push(`${at}.identities must be a list of at most ${EVENT_LIMITS.identities}`);
    else {
      const seen = /* @__PURE__ */ new Set();
      for (const [index, identity] of actor.identities.entries()) {
        const here = `${at}.identities[${index}]`;
        if (!plainObject3(identity)) {
          problems.push(`${here} is not an object`);
          continue;
        }
        for (const key of Object.keys(identity)) if (!["id", "strength", "basis"].includes(key)) problems.push(`${here} has the field "${key}", which the contract does not define`);
        const own = identity.id;
        if (!line2(own, EVENT_LIMITS.actorId) || !SCHEMED.test(own)) problems.push(`${here}.id must be a scheme-qualified id such as mailto:someone@example.com`);
        else if (own === id) problems.push(`${here}.id is the actor's own id: an identity is another id for the same actor`);
        else if (seen.has(own)) problems.push(`${here} repeats an identity`);
        else seen.add(own);
        if (!IDENTITY_STRENGTHS.includes(identity.strength)) problems.push(`${here}.strength must be ${listOf(IDENTITY_STRENGTHS)}`);
        if (!line2(identity.basis, EVENT_LIMITS.identityBasis)) {
          problems.push(`${here}.basis must be one line of at most ${EVENT_LIMITS.identityBasis} characters naming the provider field it came from`);
        }
      }
    }
  }
  return problems;
}
function targetProblems(e, where) {
  const problems = [];
  if (e.reply_to !== void 0 && !line2(e.reply_to, EVENT_LIMITS.replyTo)) {
    problems.push(`${where}.reply_to must be a non-empty id of at most ${EVENT_LIMITS.replyTo} characters`);
  }
  if (e.audience !== void 0 && !AUDIENCES.includes(e.audience)) {
    problems.push(`${where}.audience must be ${listOf(AUDIENCES)}`);
  }
  if (e.domains !== void 0) {
    if (!Array.isArray(e.domains) || e.domains.length > EVENT_LIMITS.domains) problems.push(`${where}.domains must be at most ${EVENT_LIMITS.domains} lowercase domains`);
    else {
      const seen = /* @__PURE__ */ new Set();
      for (const [index, domain] of e.domains.entries()) {
        if (!line2(domain, EVENT_LIMITS.domain) || !DOMAIN.test(domain)) problems.push(`${where}.domains[${index}] must be a lowercase domain such as example.com`);
        else if (seen.has(domain)) problems.push(`${where}.domains repeats a domain`);
        else seen.add(domain);
      }
    }
  }
  return problems;
}
function partProblems(e, where, actorIds) {
  const problems = [];
  if (e.sections !== void 0) {
    if (!Array.isArray(e.sections) || e.sections.length > EVENT_LIMITS.sections) problems.push(`${where}.sections must be a list of at most ${EVENT_LIMITS.sections}`);
    else {
      for (const [index, section] of e.sections.entries()) {
        const at = `${where}.sections[${index}]`;
        if (!plainObject3(section)) {
          problems.push(`${at} is not an object`);
          continue;
        }
        for (const key of Object.keys(section)) if (!["heading", "text"].includes(key)) problems.push(`${at} has the field "${key}", which the contract does not define`);
        if (!line2(section.heading, EVENT_LIMITS.sectionHeading)) problems.push(`${at}.heading must be one line of at most ${EVENT_LIMITS.sectionHeading} characters`);
        if (!text(section.text, EVENT_LIMITS.text, true)) problems.push(`${at}.text must be at most ${EVENT_LIMITS.text} characters`);
      }
    }
  }
  if (e.parts !== void 0) {
    if (!Array.isArray(e.parts) || e.parts.length > EVENT_LIMITS.parts) problems.push(`${where}.parts must be a list of at most ${EVENT_LIMITS.parts}`);
    else {
      const seen = /* @__PURE__ */ new Set();
      for (const [index, part] of e.parts.entries()) {
        const at = `${where}.parts[${index}]`;
        if (!plainObject3(part)) {
          problems.push(`${at} is not an object`);
          continue;
        }
        for (const key of Object.keys(part)) if (!["id", "text", "actor"].includes(key)) problems.push(`${at} has the field "${key}", which the contract does not define`);
        const id = part.id;
        if (!line2(id, EVENT_LIMITS.partId)) problems.push(`${at}.id must be a non-empty id of at most ${EVENT_LIMITS.partId} characters`);
        else if (seen.has(id)) problems.push(`${at}.id repeats a part`);
        else seen.add(id);
        if (!text(part.text, EVENT_LIMITS.text, true)) problems.push(`${at}.text must be at most ${EVENT_LIMITS.text} characters`);
        if (part.actor !== void 0) {
          if (!line2(part.actor, EVENT_LIMITS.actorId)) problems.push(`${at}.actor must be an actor id of the same event`);
          else if (!actorIds.has(part.actor)) problems.push(`${at}.actor is not an actor of the same event`);
        }
      }
    }
  }
  return problems;
}
function factProblems(fact, actors, where = "fact") {
  if (!plainObject3(fact)) return [`${where} is not an object`];
  const type = fact.type;
  if (!FACT_TYPES.includes(type)) return [`${where}.type must be ${listOf(FACT_TYPES)}`];
  const allowed = {
    commitment: ["type", "key", "title", "owner", "counterparty", "due", "state", "url"],
    "person.attribute": ["type", "actor", "org", "team", "role"],
    "meeting.attended": ["type", "actor", "response", "organizer"]
  };
  const problems = [];
  for (const key of Object.keys(fact)) {
    if (!allowed[type].includes(key)) problems.push(`${where} has the field "${key}", which the contract does not define`);
  }
  const reference = (key) => {
    const id = fact[key];
    if (!line2(id, EVENT_LIMITS.actorId)) problems.push(`${where}.${key} must be an actor id of the same event`);
    else if (!actors.has(id)) problems.push(`${where}.${key} is not an actor of the same event`);
  };
  if (type === "commitment") {
    if (!line2(fact.key, EVENT_LIMITS.factKey)) problems.push(`${where}.key must be a stable id of at most ${EVENT_LIMITS.factKey} characters`);
    if (!line2(fact.title, EVENT_LIMITS.factTitle)) problems.push(`${where}.title must be one line of at most ${EVENT_LIMITS.factTitle} characters`);
    reference("owner");
    if (fact.counterparty !== void 0) reference("counterparty");
    if (fact.due !== void 0 && !(typeof fact.due === "string" && DATE.test(fact.due) && Number.isFinite(Date.parse(fact.due)))) problems.push(`${where}.due must be a date such as 2026-11-30`);
    if (!COMMITMENT_STATES.includes(fact.state)) problems.push(`${where}.state must be ${listOf(COMMITMENT_STATES)}`);
    if (fact.url !== void 0 && !(typeof fact.url === "string" && fact.url.length <= EVENT_LIMITS.url && /^https:\/\/\S+$/.test(fact.url))) problems.push(`${where}.url must be an https URL`);
  }
  if (type === "person.attribute") {
    reference("actor");
    if (fact.org === void 0 && fact.team === void 0 && fact.role === void 0) {
      problems.push(`${where} must name org, team or role: a person's attribute comes from structured profile or directory data`);
    }
    for (const key of ["org", "team", "role"]) {
      if (fact[key] !== void 0 && !line2(fact[key], EVENT_LIMITS.factAttribute)) {
        problems.push(`${where}.${key} must be one line of at most ${EVENT_LIMITS.factAttribute} characters`);
      }
    }
  }
  if (type === "meeting.attended") {
    reference("actor");
    if (!ATTENDANCE_RESPONSES.includes(fact.response)) problems.push(`${where}.response must be ${listOf(ATTENDANCE_RESPONSES)}`);
    if (typeof fact.organizer !== "boolean") problems.push(`${where}.organizer must be true or false`);
  }
  return problems;
}
function factsProblems(e, where, actorIds) {
  if (e.facts === void 0) return [];
  if (!Array.isArray(e.facts) || e.facts.length > EVENT_LIMITS.facts) return [`${where}.facts must be a list of at most ${EVENT_LIMITS.facts}`];
  return e.facts.flatMap((fact, index) => factProblems(fact, actorIds, `${where}.facts[${index}]`));
}
function jsonBytes(value) {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}
var SIGNAL_KEYS = ["schema", "subject", "condition", "severity", "metrics", "confidence", "provenance", "artifactRef", "recipients"];
var SIGNAL_METRIC_KEYS = ["name", "value", "unit", "baseline", "delta", "window", "at"];
var SIGNAL_RECIPIENT_KEYS = ["id", "role", "label"];
var SHA256_HASH = /^(?:sha256:)?[0-9a-f]{64}$/;
function signalProblems(signal, where = "signal") {
  if (!plainObject3(signal)) return [`${where} is not an object`];
  const problems = [];
  for (const key of Object.keys(signal)) if (!SIGNAL_KEYS.includes(key)) problems.push(`${where} has the field "${key}", which the contract does not define`);
  if (signal.subject === void 0) problems.push(`${where} has no "subject"`);
  if (signal.condition === void 0) problems.push(`${where} has no "condition"`);
  if (signal.severity === void 0) problems.push(`${where} has no "severity"`);
  if (signal.schema !== void 0 && !line2(signal.schema, EVENT_LIMITS.signalSchema)) {
    problems.push(`${where}.schema must be one non-empty line of at most ${EVENT_LIMITS.signalSchema} characters`);
  }
  if (signal.subject !== void 0) {
    const subject = signal.subject;
    const at = `${where}.subject`;
    if (!plainObject3(subject)) {
      problems.push(`${at} is not an object`);
    } else {
      for (const key of Object.keys(subject)) if (!["type", "id", "label"].includes(key)) problems.push(`${at} has the field "${key}", which the contract does not define`);
      if (!line2(subject.type, EVENT_LIMITS.signalSubjectType) || !/^[a-z][a-z0-9_.-]*$/.test(subject.type)) {
        problems.push(`${at}.type must be a lowercase word of at most ${EVENT_LIMITS.signalSubjectType} characters`);
      }
      if (!line2(subject.id, EVENT_LIMITS.signalSubjectId)) problems.push(`${at}.id must be one non-empty line of at most ${EVENT_LIMITS.signalSubjectId} characters`);
      if (subject.label !== void 0 && !line2(subject.label, EVENT_LIMITS.signalSubjectLabel)) {
        problems.push(`${at}.label must be one non-empty line of at most ${EVENT_LIMITS.signalSubjectLabel} characters`);
      }
    }
  }
  if (signal.condition !== void 0 && !line2(signal.condition, EVENT_LIMITS.signalCondition)) {
    problems.push(`${where}.condition must be one non-empty line of at most ${EVENT_LIMITS.signalCondition} characters`);
  }
  if (signal.severity !== void 0 && !SIGNAL_SEVERITIES.includes(signal.severity)) {
    problems.push(`${where}.severity must be ${listOf(SIGNAL_SEVERITIES)}`);
  }
  if (signal.metrics !== void 0) {
    if (!Array.isArray(signal.metrics) || signal.metrics.length > EVENT_LIMITS.signalMetrics) {
      problems.push(`${where}.metrics must be a list of at most ${EVENT_LIMITS.signalMetrics}`);
    } else {
      for (const [index, metric] of signal.metrics.entries()) {
        const at = `${where}.metrics[${index}]`;
        if (!plainObject3(metric)) {
          problems.push(`${at} is not an object`);
          continue;
        }
        for (const key of Object.keys(metric)) if (!SIGNAL_METRIC_KEYS.includes(key)) problems.push(`${at} has the field "${key}", which the contract does not define`);
        if (!line2(metric.name, EVENT_LIMITS.signalMetricName)) problems.push(`${at}.name must be one non-empty line of at most ${EVENT_LIMITS.signalMetricName} characters`);
        const value = metric.value;
        const scalar = value === null || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value) || line2(value, EVENT_LIMITS.signalMetricValue);
        if (!scalar) problems.push(`${at}.value must be a finite number, a one-line string of at most ${EVENT_LIMITS.signalMetricValue} characters, true, false or null`);
        if (metric.unit !== void 0 && !line2(metric.unit, EVENT_LIMITS.signalMetricUnit)) problems.push(`${at}.unit must be one line of at most ${EVENT_LIMITS.signalMetricUnit} characters`);
        if (metric.baseline !== void 0 && !(typeof metric.baseline === "number" && Number.isFinite(metric.baseline)) && !line2(metric.baseline, EVENT_LIMITS.signalMetricValue)) {
          problems.push(`${at}.baseline must be a finite number or a one-line string of at most ${EVENT_LIMITS.signalMetricValue} characters`);
        }
        if (metric.delta !== void 0 && !(typeof metric.delta === "number" && Number.isFinite(metric.delta))) problems.push(`${at}.delta must be a finite number`);
        if (metric.window !== void 0 && !line2(metric.window, EVENT_LIMITS.signalMetricWindow)) problems.push(`${at}.window must be one line of at most ${EVENT_LIMITS.signalMetricWindow} characters`);
        if (metric.at !== void 0 && !isoUtc(metric.at)) problems.push(`${at}.at must be a UTC ISO date-time ending in Z`);
      }
    }
  }
  if (signal.confidence !== void 0) {
    const confidence = signal.confidence;
    const at = `${where}.confidence`;
    if (!plainObject3(confidence)) {
      problems.push(`${at} is not an object`);
    } else {
      if (jsonBytes(confidence) > EVENT_LIMITS.signalObjectBytes) problems.push(`${at} must be at most ${EVENT_LIMITS.signalObjectBytes} bytes of JSON`);
      for (const key of ["value", "lower", "upper"]) {
        if (confidence[key] !== void 0 && !(typeof confidence[key] === "number" && Number.isFinite(confidence[key]) && confidence[key] >= 0 && confidence[key] <= 1)) {
          problems.push(`${at}.${key} must be a number from 0 to 1`);
        }
      }
      if (typeof confidence.lower === "number" && typeof confidence.upper === "number" && confidence.lower > confidence.upper) {
        problems.push(`${at}.lower must not exceed ${at}.upper`);
      }
      if (typeof confidence.value === "number" && typeof confidence.lower === "number" && confidence.value < confidence.lower) {
        problems.push(`${at}.value must not be below ${at}.lower`);
      }
      if (typeof confidence.value === "number" && typeof confidence.upper === "number" && confidence.value > confidence.upper) {
        problems.push(`${at}.value must not exceed ${at}.upper`);
      }
      if (confidence.method !== void 0 && !line2(confidence.method, EVENT_LIMITS.signalConfidenceMethod)) {
        problems.push(`${at}.method must be one line of at most ${EVENT_LIMITS.signalConfidenceMethod} characters`);
      }
      if (confidence.sampleSize !== void 0 && !(typeof confidence.sampleSize === "number" && Number.isInteger(confidence.sampleSize) && confidence.sampleSize >= 0)) {
        problems.push(`${at}.sampleSize must be a whole number of zero or more`);
      }
      if (confidence.calibration !== void 0 && !line2(confidence.calibration, EVENT_LIMITS.signalConfidenceCalibration)) {
        problems.push(`${at}.calibration must be one line of at most ${EVENT_LIMITS.signalConfidenceCalibration} characters`);
      }
    }
  }
  if (signal.provenance !== void 0) {
    const provenance = signal.provenance;
    const at = `${where}.provenance`;
    if (!plainObject3(provenance)) {
      problems.push(`${at} is not an object`);
    } else {
      if (jsonBytes(provenance) > EVENT_LIMITS.signalObjectBytes) problems.push(`${at} must be at most ${EVENT_LIMITS.signalObjectBytes} bytes of JSON`);
      for (const key of ["manifestSha256", "sqlHash"]) {
        if (provenance[key] !== void 0 && !(typeof provenance[key] === "string" && SHA256_HASH.test(provenance[key]))) {
          problems.push(`${at}.${key} must be 64 lowercase hex digits, optionally prefixed with sha256:`);
        }
      }
      if (provenance.recipeId !== void 0 && !line2(provenance.recipeId, 200)) problems.push(`${at}.recipeId must be one non-empty line of at most 200 characters`);
    }
  }
  if (signal.artifactRef !== void 0) {
    const artifact = signal.artifactRef;
    const at = `${where}.artifactRef`;
    if (!plainObject3(artifact)) {
      problems.push(`${at} is not an object`);
    } else {
      if (jsonBytes(artifact) > EVENT_LIMITS.signalObjectBytes) problems.push(`${at} must be at most ${EVENT_LIMITS.signalObjectBytes} bytes of JSON`);
      if (!line2(artifact.id, EVENT_LIMITS.signalArtifactId)) problems.push(`${at}.id must be one non-empty line of at most ${EVENT_LIMITS.signalArtifactId} characters`);
      if (artifact.type !== void 0 && !line2(artifact.type, EVENT_LIMITS.signalArtifactType)) problems.push(`${at}.type must be one line of at most ${EVENT_LIMITS.signalArtifactType} characters`);
      if (artifact.version !== void 0 && !line2(artifact.version, EVENT_LIMITS.signalArtifactVersion)) problems.push(`${at}.version must be one line of at most ${EVENT_LIMITS.signalArtifactVersion} characters`);
      if (artifact.url !== void 0 && !(typeof artifact.url === "string" && artifact.url.length <= EVENT_LIMITS.url && /^https:\/\/\S+$/.test(artifact.url))) {
        problems.push(`${at}.url must be an https URL`);
      }
      if (artifact.label !== void 0 && !line2(artifact.label, EVENT_LIMITS.signalArtifactLabel)) problems.push(`${at}.label must be one line of at most ${EVENT_LIMITS.signalArtifactLabel} characters`);
    }
  }
  if (signal.recipients !== void 0) {
    if (!Array.isArray(signal.recipients) || signal.recipients.length > EVENT_LIMITS.signalRecipients) {
      problems.push(`${where}.recipients must be a list of at most ${EVENT_LIMITS.signalRecipients}`);
    } else {
      const seen = /* @__PURE__ */ new Set();
      for (const [index, recipient] of signal.recipients.entries()) {
        const at = `${where}.recipients[${index}]`;
        if (!plainObject3(recipient)) {
          problems.push(`${at} is not an object`);
          continue;
        }
        for (const key of Object.keys(recipient)) if (!SIGNAL_RECIPIENT_KEYS.includes(key)) problems.push(`${at} has the field "${key}", which the contract does not define`);
        if (!line2(recipient.id, EVENT_LIMITS.actorId) || !SCHEMED.test(recipient.id)) problems.push(`${at}.id must be a scheme-qualified id such as mailto:someone@example.com or org:reviewer`);
        else if (seen.has(recipient.id)) problems.push(`${at}.id repeats a recipient`);
        else seen.add(recipient.id);
        if (recipient.role !== void 0 && (!line2(recipient.role, EVENT_LIMITS.signalRecipientRole) || !ROLE.test(recipient.role))) {
          problems.push(`${at}.role must be a lowercase word such as reviewer`);
        }
        if (recipient.label !== void 0 && !line2(recipient.label, EVENT_LIMITS.signalSubjectLabel)) {
          problems.push(`${at}.label must be one line of at most ${EVENT_LIMITS.signalSubjectLabel} characters`);
        }
      }
    }
  }
  return problems;
}
var EVENT_KEYS = ["source", "account", "external_id", "kind", "occurred_at", "thread", "actors", "title", "text", "url", "labels", "hash"];
var EVENT_METADATA_KEYS = ["reply_to", "audience", "domains", "sections", "parts", "facts", "signal", "ids"];
var EVENT_ID_KEY = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;
function eventProblems(event, where = "event", options = {}) {
  if (!plainObject3(event)) return [`${where} is not an object`];
  const problems = [];
  const keys = [...EVENT_KEYS, ...EVENT_METADATA_KEYS, ...options.thumbnails === true ? ["thumbnail"] : []];
  for (const key of Object.keys(event)) if (!keys.includes(key)) problems.push(`${where} has the field "${key}", which the contract does not define`);
  for (const key of EVENT_KEYS) if (!Object.hasOwn(event, key)) problems.push(`${where} has no "${key}"`);
  const e = event;
  if (e.thumbnail !== void 0) {
    if (e.thumbnail === null) problems.push(`${where}.thumbnail must be left out, never null`);
    else problems.push(...thumbnailUrlProblems(e.thumbnail, options.urlHosts ?? []).map((problem) => `${where}.thumbnail ${problem}`));
  }
  if (!line2(e.source, EVENT_LIMITS.source) || !SOURCE_PATTERN.test(e.source)) problems.push(`${where}.source must be a lowercase name such as gmail`);
  if (!line2(e.account, EVENT_LIMITS.account)) problems.push(`${where}.account must be a non-empty name of at most ${EVENT_LIMITS.account} characters`);
  if (!line2(e.external_id, EVENT_LIMITS.externalId)) problems.push(`${where}.external_id must be a non-empty id of at most ${EVENT_LIMITS.externalId} characters`);
  if (!isEventKind(e.kind)) problems.push(`${where}.kind must be one of ${EVENT_KINDS.join(", ")}, or x-<plugin>/<kind>`);
  if (!isoUtc(e.occurred_at)) problems.push(`${where}.occurred_at must be a UTC ISO date-time ending in Z`);
  if (e.thread !== null && !line2(e.thread, EVENT_LIMITS.thread)) problems.push(`${where}.thread must be null or a non-empty id of at most ${EVENT_LIMITS.thread} characters`);
  if (!line2(e.title, EVENT_LIMITS.title, true)) problems.push(`${where}.title must be one line of at most ${EVENT_LIMITS.title} characters`);
  if (!text(e.text, EVENT_LIMITS.text, true)) problems.push(`${where}.text must be at most ${EVENT_LIMITS.text} characters`);
  if (e.url !== null && !eventUrlAllowed(e.url, options.urlSchemes)) {
    const declared = options.urlSchemes ?? [];
    problems.push(
      declared.length === 0 ? `${where}.url must be null or an https URL` : `${where}.url must be null, an https URL, or a link with a scheme the source declares in urlSchemes (${declared.join(", ")})`
    );
  }
  if (e.ids !== void 0) {
    if (!plainObject3(e.ids)) problems.push(`${where}.ids must be an object of identifiers`);
    else {
      const entries = Object.entries(e.ids);
      if (entries.length > EVENT_LIMITS.idKeys) problems.push(`${where}.ids must have at most ${EVENT_LIMITS.idKeys} keys`);
      for (const [key, value] of entries) {
        if (!EVENT_ID_KEY.test(key)) {
          problems.push(`${where}.ids has the key ${JSON.stringify(key)}, which must match /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/`);
          continue;
        }
        if (typeof value === "string") {
          if (!line2(value, EVENT_LIMITS.idValue)) problems.push(`${where}.ids.${key} must be a non-empty string of at most ${EVENT_LIMITS.idValue} characters without control characters`);
        } else if (typeof value === "number") {
          if (!Number.isFinite(value) || !Number.isSafeInteger(value)) problems.push(`${where}.ids.${key} must be a finite safe integer`);
        } else {
          problems.push(`${where}.ids.${key} must be a string or a finite safe integer`);
        }
      }
    }
  }
  if (!Array.isArray(e.labels) || e.labels.length > EVENT_LIMITS.labels || e.labels.some((label) => !line2(label, EVENT_LIMITS.label) || /\s/.test(label))) {
    problems.push(`${where}.labels must be at most ${EVENT_LIMITS.labels} labels of at most ${EVENT_LIMITS.label} characters without spaces`);
  } else if (new Set(e.labels).size !== e.labels.length) problems.push(`${where}.labels repeats a label`);
  const actorIds = /* @__PURE__ */ new Set();
  if (!Array.isArray(e.actors) || e.actors.length > EVENT_LIMITS.actors) problems.push(`${where}.actors must be a list of at most ${EVENT_LIMITS.actors}`);
  else {
    const seen = /* @__PURE__ */ new Set();
    for (const [index, actor] of e.actors.entries()) {
      const at = `${where}.actors[${index}]`;
      if (!plainObject3(actor)) {
        problems.push(`${at} is not an object`);
        continue;
      }
      problems.push(...actorProblems(actor, at));
      if (typeof actor.id === "string") actorIds.add(actor.id);
      const key = `${String(actor.role)}\0${String(actor.id)}`;
      if (seen.has(key)) problems.push(`${at} repeats an actor`);
      seen.add(key);
    }
  }
  problems.push(...targetProblems(e, where), ...partProblems(e, where, actorIds), ...factsProblems(e, where, actorIds));
  if (e.signal !== void 0) {
    if (e.kind !== "signal") problems.push(`${where}.signal is only for an event whose kind is signal`);
    problems.push(...signalProblems(e.signal, `${where}.signal`));
  } else if (e.kind === "signal") {
    problems.push(`${where} has kind signal and no signal metadata`);
  }
  if (typeof e.hash !== "string" || !HASH.test(e.hash)) problems.push(`${where}.hash must be sha256: and 64 hex digits`);
  else if (problems.length === 0) {
    const { hash, ...rest } = e;
    if (eventHash(rest) !== hash) problems.push(`${where}.hash is not the eventHash of its fields`);
  }
  return problems;
}
var RESULT_KEYS = ["source", "account", "owner", "events", "cursor", "more", "trust"];
var EXTRA_KEYS = ["scope", "refused", "failed", "removals", "gap", "cost", "plugin", "asOf"];
function removalProblems(result) {
  if (!plainObject3(result) || result["removals"] === void 0) return [];
  const list = result["removals"];
  if (!Array.isArray(list) || list.length > EVENT_LIMITS.refused) return [`the result's removals must be a list of at most ${EVENT_LIMITS.refused}`];
  const problems = [];
  const asOf = isoUtc(result["asOf"]) ? Date.parse(result["asOf"]) : void 0;
  const seen = /* @__PURE__ */ new Set();
  for (const [index, entry] of list.entries()) {
    const at = `removals[${index}]`;
    if (!plainObject3(entry)) {
      problems.push(`${at} is not an object`);
      continue;
    }
    for (const key of Object.keys(entry)) if (!["external_id", "at", "reason"].includes(key)) problems.push(`${at} has the field "${key}", which the contract does not define`);
    const id = entry["external_id"];
    if (!line2(id, EVENT_LIMITS.externalId)) problems.push(`${at}.external_id must be a non-empty id of at most ${EVENT_LIMITS.externalId} characters`);
    else if (seen.has(id)) problems.push("the result's removals lists one event twice");
    else seen.add(id);
    if (!isoUtc(entry["at"])) problems.push(`${at}.at must be a UTC ISO date-time ending in Z`);
    else if (asOf !== void 0 && Date.parse(entry["at"]) > asOf) problems.push(`${at}.at is later than the page's asOf`);
    if (!REMOVAL_REASONS.includes(entry["reason"])) problems.push(`${at}.reason must be one of ${REMOVAL_REASONS.join(", ")}`);
  }
  const failed = result["failed"];
  if (Array.isArray(failed) && failed.some((entry) => plainObject3(entry) && typeof entry["external_id"] === "string" && seen.has(entry["external_id"]))) {
    problems.push("an event is both removed and failed: a removal is final, so nothing is retried");
  }
  return problems;
}
function extraProblems(result, ids) {
  const problems = [];
  if (result["scope"] !== void 0) {
    const scope = result["scope"];
    let canonical = false;
    try {
      canonical = plainObject3(scope) && JSON.stringify(canonicalScope(scope)) === JSON.stringify(scope);
    } catch {
      canonical = false;
    }
    if (!canonical || scopeProblems(scope, Object.keys(scope)).length > 0) problems.push("the result's scope must be a scope in canonical form: keys sorted, each list sorted without repeats");
  }
  const entries = (name, max, check) => {
    const list = result[name];
    if (list === void 0) return;
    if (!Array.isArray(list) || list.length > max) {
      problems.push(`the result's ${name} must be a list of at most ${max}`);
      return;
    }
    for (const [index, entry] of list.entries()) {
      const at = `${name}[${index}]`;
      if (!plainObject3(entry)) {
        problems.push(`${at} is not an object`);
        continue;
      }
      if (!line2(entry["external_id"], EVENT_LIMITS.externalId)) problems.push(`${at}.external_id must be a non-empty id of at most ${EVENT_LIMITS.externalId} characters`);
      else if (ids.has(entry["external_id"])) problems.push(`${at} is also among the result's events`);
      problems.push(...check(entry, at));
    }
  };
  entries("refused", EVENT_LIMITS.refused, (entry, at) => [
    ...Object.keys(entry).filter((key) => !["external_id", "reason", "detail"].includes(key)).map((key) => `${at} has the field "${key}", which the contract does not define`),
    ...REFUSAL_REASONS.includes(entry["reason"]) ? [] : [`${at}.reason must be one of ${REFUSAL_REASONS.join(", ")}`],
    ...entry["detail"] === void 0 || line2(entry["detail"], EVENT_LIMITS.detail) ? [] : [`${at}.detail must be one line of at most ${EVENT_LIMITS.detail} characters`]
  ]);
  entries("failed", EVENT_LIMITS.failed, (entry, at) => [
    ...Object.keys(entry).filter((key) => !["external_id", "code", "retryAfterSec", "kept"].includes(key)).map((key) => `${at} has the field "${key}", which the contract does not define`),
    ...typeof entry["code"] === "string" && CODE.test(entry["code"]) ? [] : [`${at}.code must be an error code such as RATE_LIMITED`],
    ...entry["retryAfterSec"] === void 0 || typeof entry["retryAfterSec"] === "number" && Number.isInteger(entry["retryAfterSec"]) && entry["retryAfterSec"] >= 0 ? [] : [`${at}.retryAfterSec must be a whole number of seconds`],
    ...entry["kept"] === void 0 || entry["kept"] === true ? [] : [`${at}.kept must be true when present`]
  ]);
  for (const name of ["refused", "failed"]) {
    const list = result[name];
    if (Array.isArray(list)) {
      const listed = list.map((entry) => plainObject3(entry) ? entry["external_id"] : void 0);
      if (new Set(listed).size !== listed.length) problems.push(`the result's ${name} lists one event twice`);
    }
  }
  if (Array.isArray(result["refused"]) && Array.isArray(result["failed"])) {
    const refused = new Set(result["refused"].map((entry) => plainObject3(entry) ? entry["external_id"] : void 0));
    if (result["failed"].some((entry) => plainObject3(entry) && refused.has(entry["external_id"]))) problems.push("an event is both refused and failed");
  }
  problems.push(...removalProblems(result));
  if (result["gap"] !== void 0) {
    const gap = result["gap"];
    if (!plainObject3(gap) || Object.keys(gap).some((key) => key !== "reason" && key !== "since") || !GAP_REASONS.includes(gap["reason"]) || !isoUtc(gap["since"])) {
      problems.push(`the result's gap must be { reason: ${GAP_REASONS.join(" or ")}, since: a UTC ISO date-time }`);
    }
  }
  if (result["cost"] !== void 0) {
    const cost = result["cost"];
    const record = plainObject3(cost) ? cost : void 0;
    const keys = record === void 0 ? [] : Object.keys(record);
    const has = (key) => record !== void 0 && Object.hasOwn(record, key);
    const units = record?.["units"];
    const unitsOk = !has("units") || Array.isArray(units) && units.length >= 1 && units.length <= EVENT_LIMITS.costUnits && units.every(
      (unit) => plainObject3(unit) && Object.keys(unit).length === 2 && Object.keys(unit).every((key) => key === "per" || key === "count") && typeof unit["per"] === "string" && UNIT.test(unit["per"]) && typeof unit["count"] === "number" && Number.isSafeInteger(unit["count"]) && unit["count"] >= 0
    );
    const usd = record?.["usd"];
    const usdOk = !has("usd") || typeof usd === "number" && Number.isFinite(usd) && usd >= 0 && usdMicrosOf(usd) !== void 0;
    const usdMicros = record?.["usd_micros"];
    const usdMicrosOk = !has("usd_micros") || typeof usdMicros === "number" && Number.isSafeInteger(usdMicros) && usdMicros >= 0 && usdMicros <= MAX_USD_MICROS;
    if (record === void 0 || !has("units") && !has("usd") && !has("usd_micros") || keys.some((key) => key !== "units" && key !== "usd" && key !== "usd_micros") || !unitsOk || !usdOk || !usdMicrosOk || has("usd") && has("usd_micros")) {
      problems.push(
        "the result's cost must be { units?: [{ per, count }], usd?, usd_micros? } with at least one non-empty measure, whole non-negative safe counts, a non-negative exact-micro usd or safe non-negative usd_micros, and not both usd and usd_micros"
      );
    }
  }
  if (result["plugin"] !== void 0 && !line2(result["plugin"], 214)) problems.push("the result's plugin must be the plugin's package name or id");
  if (result["asOf"] !== void 0 && !isoUtc(result["asOf"])) problems.push("the result's asOf must be a UTC ISO date-time ending in Z");
  return problems;
}
function resultProblems(result, limit = PAGE.max, maxBytes = MAX_PAGE_BYTES, options = {}) {
  if (!plainObject3(result)) return ["the result is not an object"];
  const problems = [];
  for (const key of Object.keys(result)) if (!RESULT_KEYS.includes(key) && !EXTRA_KEYS.includes(key)) problems.push(`the result has the field "${key}", which the contract does not define`);
  const { source, account } = result;
  const named = line2(source, EVENT_LIMITS.source) && SOURCE_PATTERN.test(source);
  if (!named) problems.push("the result's source must be a lowercase name such as gmail");
  if (!line2(account, EVENT_LIMITS.account)) problems.push(`the result's account must be a non-empty name of at most ${EVENT_LIMITS.account} characters`);
  const owner = result["owner"];
  problems.push(...ownerShapeProblems(owner, "the result's owner"));
  const cursor = result["cursor"];
  if (typeof cursor !== "string" || cursor.length === 0 || cursor.length > EVENT_LIMITS.cursor) problems.push(`the result's cursor must be a non-empty string of at most ${EVENT_LIMITS.cursor} characters`);
  if (typeof result["more"] !== "boolean") problems.push("the result's more must be true or false");
  if (result["trust"] !== TRUST) problems.push(`the result's trust must be "${TRUST}"`);
  const events = result["events"];
  if (!Array.isArray(events)) return [...problems, "the result's events must be a list"];
  if (events.length > limit) problems.push(`the result has ${events.length} events, over the limit of ${limit}`);
  for (const [index, event] of events.entries()) {
    problems.push(...eventProblems(event, `events[${index}]`, options));
    if (plainObject3(event) && named && event["source"] !== source) problems.push(`events[${index}] names another source than the result`);
    if (plainObject3(event) && typeof account === "string" && event["account"] !== account) problems.push(`events[${index}] names another account than the result`);
  }
  const times = events.map((event) => Date.parse(plainObject3(event) ? String(event["occurred_at"]) : ""));
  if (times.some((time, index) => index > 0 && time < times[index - 1])) problems.push("the result's events are not oldest first");
  const ids = events.map((event) => plainObject3(event) ? `${String(event["source"])}:${String(event["account"])}:${String(event["external_id"])}` : "");
  if (new Set(ids).size !== ids.length) problems.push("the result lists one event twice");
  problems.push(...extraProblems(result, new Set(events.map((event) => plainObject3(event) ? String(event["external_id"]) : ""))));
  const bytes = Buffer.byteLength(JSON.stringify(result));
  if (bytes > maxBytes) problems.push(`the result is ${bytes} bytes of JSON, over ${maxBytes}`);
  return problems;
}

export {
  SCHEME_QUALIFIED,
  ownerOrgProblems,
  ownerProblems,
  hostMatches,
  thumbnailUrlProblems,
  URL_SCHEME_PATTERN,
  URL_SCHEMES_MAX,
  FORBIDDEN_URL_SCHEMES,
  urlSchemeProblem,
  urlSchemeOf,
  eventUrlAllowed,
  dailyLimitSchema,
  costSchema,
  costProblems,
  amountMicros,
  usageMicros,
  EVENTS_LIST,
  EVENT_KINDS,
  EXTENSION_SEGMENT_MAX,
  EXTENSION_NAME,
  EXTENSION_KIND,
  isExtensionName,
  isEventKind,
  extensionNamespace,
  isEventKindIn,
  sourceNamespace,
  EVENT_LIMITS,
  PAGE,
  MAX_PAGE_BYTES,
  MAX_BYTES,
  FIRST_RUN_HOURS,
  TRUST,
  ACTOR_KINDS,
  ACTOR_ROLES,
  AUTHOR_ROLES,
  IDENTITY_STRENGTHS,
  AUDIENCES,
  FACT_TYPES,
  COMMITMENT_STATES,
  ATTENDANCE_RESPONSES,
  SIGNAL_SEVERITIES,
  REFUSAL_REASONS,
  REMOVAL_REASONS,
  GAP_REASONS,
  EVENT_SCHEMA,
  REMOVAL_SCHEMA,
  PAGE_SCHEMA,
  EVENTS_LIST_INPUT_SCHEMA,
  ERROR_CODES,
  errorCodeOf,
  SourceError,
  parseSourceError,
  SINCE_PATTERN,
  SOURCE_PATTERN,
  SCOPE_KEY_PATTERN,
  sinceTime,
  scopeProblems,
  parseEventsListInput,
  startTime,
  eventHash,
  makeEvent,
  oldestFirst,
  fitPage,
  screenEvents,
  PROBE_LIMITS,
  PROBE_SCHEMA,
  LIST_OPTIONS_SCHEMA,
  parseProbeInput,
  probeResult,
  probeResultProblems,
  eventsListResult,
  factProblems,
  signalProblems,
  eventProblems,
  removalProblems,
  resultProblems
};
