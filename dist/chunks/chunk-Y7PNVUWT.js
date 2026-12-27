// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.1. Built by scripts/build.mjs; do not edit.
import {
  PSEUDONYM_KINDS,
  SUBJECT_KINDS,
  isTraceparent,
  isTracestate,
  parseTraceparent
} from "./chunk-FNQBAVJJ.js";
import {
  validator
} from "./chunk-5RTOD32Q.js";
import {
  _enum,
  array,
  boolean,
  json,
  literal,
  number,
  record,
  strictObject,
  string
} from "./chunk-P7A5IKOO.js";
import {
  secretKinds
} from "./chunk-PHDEYVKM.js";

// src/telemetry/canonical.ts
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
      if (!Number.isFinite(value)) throw new TypeError(`telemetry: canonical JSON refuses non-finite number ${String(value)}`);
      return Object.is(value, -0) ? "0" : JSON.stringify(value);
    case "object":
      break;
    default:
      throw new TypeError(`telemetry: canonical JSON refuses ${typeof value}`);
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new TypeError("telemetry: canonical JSON refuses cycles");
    seen.add(value);
    const items = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!(index in value)) throw new TypeError("telemetry: canonical JSON refuses sparse arrays");
      items.push(write(value[index], seen));
    }
    seen.delete(value);
    return `[${items.join(",")}]`;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError("telemetry: canonical JSON refuses class instances");
  }
  if (seen.has(value)) throw new TypeError("telemetry: canonical JSON refuses cycles");
  seen.add(value);
  const record2 = value;
  const keys = Object.keys(record2).sort();
  const entries = keys.map((key) => `${JSON.stringify(key)}:${write(record2[key], seen)}`);
  seen.delete(value);
  return `{${entries.join(",")}}`;
}
function parseJson(text2) {
  try {
    return JSON.parse(text2);
  } catch {
    throw new TypeError("telemetry: body is not valid JSON");
  }
}

// src/telemetry/time.ts
var TIME = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(?:[Zz]|([+-])(\d{2}):(\d{2}))$/;
var NANOS_PER_SECOND = 1000000000n;
var SECONDS_PER_DAY = 86400n;
var NANOS_PER_DAY = SECONDS_PER_DAY * NANOS_PER_SECOND;
var INT64_MIN = -9223372036854775808n;
var INT64_MAX = 9223372036854775807n;
function daysFromCivil(year, month, day) {
  const shifted = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(shifted / 400);
  const yearOfEra = shifted - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}
function civilFromDays(days) {
  const shifted = days + 719468;
  const era = Math.floor(shifted / 146097);
  const dayOfEra = shifted - era * 146097;
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365);
  const year = yearOfEra + era * 400;
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const monthPart = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * monthPart + 2) / 5) + 1;
  const month = monthPart + (monthPart < 10 ? 3 : -9);
  return { year: year + (month <= 2 ? 1 : 0), month, day };
}
function isLeapYear(year) {
  return year % 4 === 0 && year % 100 !== 0 || year % 400 === 0;
}
function daysInMonth(year, month) {
  const lengths = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month - 1] ?? 0;
}
function isEventTime(time) {
  if (typeof time !== "string") return false;
  try {
    parseTimeToUnixNano(time);
    return true;
  } catch {
    return false;
  }
}
function parseTimeToUnixNano(time) {
  if (typeof time !== "string") throw new TypeError("telemetry: time is not text");
  const match = TIME.exec(time);
  if (match === null) throw new TypeError(`telemetry: "${time}" is not an RFC 3339 instant`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const fraction = match[7] ?? "";
  const sign = match[8];
  const offsetHour = Number(match[9] ?? "0");
  const offsetMinute = Number(match[10] ?? "0");
  if (month < 1 || month > 12) throw new TypeError(`telemetry: "${time}" names a month outside 1..12`);
  if (day < 1 || day > daysInMonth(year, month)) throw new TypeError(`telemetry: "${time}" names a non-existent calendar day`);
  if (hour > 23 || minute > 59 || second > 59) throw new TypeError(`telemetry: "${time}" names a non-existent time of day`);
  if (offsetHour > 23 || offsetMinute > 59) throw new TypeError(`telemetry: "${time}" names an invalid offset`);
  const offsetSeconds = sign === void 0 ? 0 : (sign === "-" ? -1 : 1) * (offsetHour * 3600 + offsetMinute * 60);
  const seconds = BigInt(daysFromCivil(year, month, day)) * SECONDS_PER_DAY + BigInt(hour * 3600 + minute * 60 + second - offsetSeconds);
  const nanos = BigInt(fraction.padEnd(9, "0") || "0");
  const total = seconds * NANOS_PER_SECOND + nanos;
  if (total < INT64_MIN || total > INT64_MAX) throw new TypeError(`telemetry: "${time}" exceeds the signed 64-bit nanosecond range`);
  return total;
}
function floorDiv(value, divisor) {
  const quotient = value / divisor;
  return value % divisor < 0n ? quotient - 1n : quotient;
}
function unixNanoToTime(nanos) {
  const days = floorDiv(nanos, NANOS_PER_DAY);
  const rest = nanos - days * NANOS_PER_DAY;
  const seconds = rest / NANOS_PER_SECOND;
  const fraction = rest % NANOS_PER_SECOND;
  const { year, month, day } = civilFromDays(Number(days));
  const hour = Number(seconds / 3600n);
  const minute = Number(seconds % 3600n / 60n);
  const second = Number(seconds % 60n);
  const pad = (value, width) => String(value).padStart(width, "0");
  const fractionText = fraction === 0n ? "" : `.${pad(Number(fraction), 9).replace(/0+$/u, "")}`;
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}T${pad(hour, 2)}:${pad(minute, 2)}:${pad(second, 2)}${fractionText}Z`;
}
function isUnixNanoText(value) {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]*)$/.test(value)) return false;
  return BigInt(value) <= INT64_MAX;
}

// src/telemetry/audit.ts
import { createHash } from "node:crypto";
var GENESIS_PREV_HASH = "0".repeat(64);
var AT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
var ACTION_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
var REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
var HEX64_PATTERN = /^[0-9a-f]{64}$/;
var principalSchema = strictObject({
  kind: _enum(["person", "agent", "service", "operator"]),
  id: string().min(1)
});
var grantBindingSchema = strictObject({
  grant_id: string().min(1),
  grant_rev: number().int().min(0)
});
var auditRecordZod = strictObject({
  chain: string().min(1),
  seq: number().int().min(1),
  at: string().regex(AT_PATTERN, { error: "must be an RFC 3339 UTC timestamp" }).refine(isEventTime, { error: "must be a valid instant" }),
  actor: principalSchema,
  on_behalf_of: principalSchema.nullable().optional(),
  agent_id: string().min(1).nullable().optional(),
  project_id: string().min(1).nullable().optional(),
  project_role: _enum(["owner", "manage", "edit", "view"]).nullable().optional(),
  session_id: string().min(1).nullable().optional(),
  turn_id: string().min(1).nullable().optional(),
  ask_id: string().min(1).nullable().optional(),
  grants: array(grantBindingSchema).nullable().optional(),
  claims_version: number().int().min(1).nullable().optional(),
  action: string().regex(ACTION_PATTERN, { error: "must be a dotted lowercase action such as plugin.demo.send" }),
  resource: strictObject({ type: string().min(1), id: string().min(1) }),
  outcome: _enum(["allowed", "denied", "failed"]),
  reason: string().nullable().optional(),
  request_id: string().regex(REQUEST_ID_PATTERN, { error: "must be 8 to 64 request-id characters" }).nullable().optional(),
  prev_hash: string().regex(HEX64_PATTERN, { error: "must be 64 lower-case hex digits" }),
  hash: string().regex(HEX64_PATTERN, { error: "must be 64 lower-case hex digits" })
});
var AUDIT_RECORD_SCHEMA = validator("telemetry.audit-record", auditRecordZod);
function auditHashInput(record2) {
  const withoutHash = {};
  for (const [key, value] of Object.entries(record2)) {
    if (key === "hash" || value === void 0) continue;
    withoutHash[key] = value;
  }
  return canonicalJson(withoutHash);
}
function computeAuditHash(record2) {
  return createHash("sha256").update(auditHashInput(record2), "utf8").digest("hex");
}
function sealAuditRecord(record2) {
  const hash = computeAuditHash(record2);
  const sealed = { ...record2, hash };
  const result = validateAuditRecord(sealed);
  if (!result.ok) throw new TypeError(`telemetry.audit: ${result.field}: ${result.message}`);
  return sealed;
}
function validateAuditRecord(value) {
  const checked = AUDIT_RECORD_SCHEMA.check(value);
  if (!checked.ok) {
    const first = checked.problems[0] ?? "the audit record does not match its schema";
    const colon = first.indexOf(": ");
    const field = colon > 0 ? first.slice(0, colon).split(".")[0].split("[")[0] : "(root)";
    const message = colon > 0 ? first.slice(colon + 2) : first;
    return { ok: false, field: field === "the value" ? "(root)" : field, message };
  }
  const record2 = checked.value;
  if (record2.seq === 1 && record2.prev_hash !== GENESIS_PREV_HASH) {
    return { ok: false, field: "prev_hash", message: "Sequence 1 must carry 64 zeros as prev_hash." };
  }
  const expected = computeAuditHash(record2);
  if (record2.hash !== expected) {
    return { ok: false, field: "hash", message: `hash mismatch: expected ${expected}, got ${record2.hash}.` };
  }
  return { ok: true };
}
function verifyAuditChain(records) {
  if (records.length === 0) return { ok: false, field: "(root)", message: "Audit chain is empty." };
  let expectedChain;
  let expectedSeq;
  let expectedPrevHash;
  for (let index = 0; index < records.length; index += 1) {
    const record2 = records[index];
    if (record2 === void 0) continue;
    const single = validateAuditRecord(record2);
    if (!single.ok) return { ok: false, field: `[${index}].${single.field}`, message: single.message };
    if (expectedChain === void 0) {
      expectedChain = record2.chain;
      expectedSeq = record2.seq;
      expectedPrevHash = record2.prev_hash;
    } else {
      if (record2.chain !== expectedChain) {
        return { ok: false, field: `[${index}].chain`, message: `chain "${record2.chain}" does not match "${expectedChain}".` };
      }
      if (record2.seq !== expectedSeq) {
        return { ok: false, field: `[${index}].seq`, message: `seq ${record2.seq} is out of sequence; expected ${expectedSeq}.` };
      }
      if (record2.prev_hash !== expectedPrevHash) {
        return { ok: false, field: `[${index}].prev_hash`, message: `prev_hash ${record2.prev_hash} does not match preceding hash ${expectedPrevHash}.` };
      }
    }
    expectedSeq = record2.seq + 1;
    expectedPrevHash = record2.hash;
  }
  return { ok: true };
}

// src/telemetry/cost-line.ts
var COST_LINE_FIELDS = [
  "payer",
  "org",
  "plan",
  "app",
  "service",
  "meter",
  "quantity",
  "unit_price",
  "cost",
  "currency",
  "provider",
  "sub_provider",
  "model",
  "price_version",
  "request_id",
  "host",
  "agent",
  "session"
];
var nonEmptyNullable = string().min(1).nullable().optional();
var costLineZod = strictObject({
  payer: nonEmptyNullable,
  org: nonEmptyNullable,
  plan: nonEmptyNullable,
  app: nonEmptyNullable,
  service: string().min(1),
  meter: string().min(1),
  quantity: number().finite(),
  unit_price: number().finite().nullable().optional(),
  cost: number().finite().min(0),
  currency: string().regex(/^[a-z]{3}$/, { error: "must be three lower-case letters such as usd" }),
  provider: nonEmptyNullable,
  sub_provider: nonEmptyNullable,
  model: nonEmptyNullable,
  price_version: string().min(1),
  request_id: nonEmptyNullable,
  host: nonEmptyNullable,
  agent: nonEmptyNullable,
  session: nonEmptyNullable
});
var COST_LINE_SCHEMA = validator("telemetry.cost-line", costLineZod);
function validateCostLine(value) {
  const checked = COST_LINE_SCHEMA.check(value);
  if (checked.ok) return { ok: true, line: checked.value };
  const first = checked.problems[0] ?? "The cost line does not match the schema.";
  const colon = first.indexOf(": ");
  let field = colon > 0 ? first.slice(0, colon).split(".")[0].split("[")[0] : "(root)";
  const message = colon > 0 ? first.slice(colon + 2) : first;
  if (field === "the value") {
    const reqMatch = /expected \S+, received undefined/.test(message) ? void 0 : /Unrecognized key.*?"([^"]+)"/.exec(message)?.[1];
    field = reqMatch ?? "(root)";
  }
  return { ok: false, field, message };
}

// src/telemetry/rules.ts
import { isIPv4, isIPv6 } from "node:net";
var CONTRACT_RULES = Object.freeze({
  version: 1,
  scrub: Object.freeze({
    denied_keys: Object.freeze([
      "account",
      "account_id",
      "acct",
      "person",
      "user",
      "user_id",
      "end_user",
      "payer",
      "org",
      "org_id",
      "organisation_id",
      "organization_id",
      "tenant",
      "tenant_id",
      "workspace_id",
      "key_id",
      "host",
      "host_id",
      "email",
      "name",
      "ip",
      "user_agent"
    ]),
    denied_suffix: "_id",
    raw_id_patterns: Object.freeze(["^[a-z]{2,8}_[0-9A-Za-z]{16,}$"]),
    alias_subjects: Object.freeze({
      agent_id: "agent_p",
      session_id: "session_p",
      device_id: "device_p"
    }),
    correlation_keys: Object.freeze(["request_id", "trace_id", "span_id", "audit_id"]),
    stripped_span_attributes: Object.freeze([
      "gen_ai.prompt",
      "gen_ai.completion",
      "gen_ai.request.messages",
      "gen_ai.response.text",
      "gen_ai.input.messages",
      "gen_ai.output.messages",
      "gen_ai.system_instructions",
      "gen_ai.tool.call.arguments",
      "gen_ai.tool.call.result",
      "url.full",
      "url.query",
      "http.url",
      "http.target",
      "client.address",
      "net.peer.ip",
      "network.peer.address",
      "user_agent.original",
      "http.user_agent"
    ]),
    stripped_span_prefixes: Object.freeze(["gen_ai.prompt.", "gen_ai.completion."]),
    allowed_resource_attributes: Object.freeze([
      "service.name",
      "service.version",
      "service.namespace",
      "service.instance.id",
      "deployment.environment.name",
      "deployment.environment",
      "telemetry.sdk.name",
      "telemetry.sdk.version",
      "telemetry.sdk.language"
    ]),
    redacted_placeholder: "[redacted]"
  }),
  reduced: Object.freeze({
    max_body_bytes: 16384,
    max_depth: 3,
    max_members: 64,
    max_array_items: 16,
    key_pattern: "^[a-z][a-z0-9_]{0,47}$",
    scalar_pattern: "^[a-z0-9][a-z0-9_.-]{0,47}$",
    max_digit_part_length: 12,
    max_part_length: 16,
    redacted_placeholder: "[redacted]"
  }),
  collector_address: Object.freeze({
    allowed_schemes: Object.freeze(["http", "https"]),
    metadata_ips: Object.freeze(["169.254.169.254", "169.254.170.2", "100.100.100.200", "fd00:ec2::254"]),
    link_local_cidrs: Object.freeze(["169.254.0.0/16", "fe80::/10"]),
    private_cidrs: Object.freeze(["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "fc00::/7"]),
    disallowed_cidrs: Object.freeze(["0.0.0.0/8", "224.0.0.0/4", "240.0.0.0/4", "::/128", "ff00::/8"]),
    loopback_hosts: Object.freeze(["localhost", "127.0.0.1", "::1"])
  })
});
var DENIED_KEYS = new Set(CONTRACT_RULES.scrub.denied_keys);
var CORRELATION_KEYS = new Set(CONTRACT_RULES.scrub.correlation_keys);
var ALIAS_SUBJECTS = CONTRACT_RULES.scrub.alias_subjects;
var DEFAULT_RAW_ID_REGEXES = CONTRACT_RULES.scrub.raw_id_patterns.map((pattern) => new RegExp(pattern, "u"));
var REDUCED_KEY_RE = new RegExp(CONTRACT_RULES.reduced.key_pattern, "u");
var REDUCED_SCALAR_RE = new RegExp(CONTRACT_RULES.reduced.scalar_pattern, "u");
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
function normaliseScrubKey(key) {
  return key.replaceAll(".", "_").toLowerCase();
}
function isCorrelationKey(key) {
  return CORRELATION_KEYS.has(normaliseScrubKey(key));
}
function isDeniedKey(key, rules = CONTRACT_RULES) {
  const norm = normaliseScrubKey(key);
  if (rules.scrub.correlation_keys.includes(norm)) return false;
  if (norm in rules.scrub.alias_subjects) return false;
  if (rules.scrub.denied_keys.includes(norm)) return true;
  if (rules.scrub.denied_suffix !== "" && norm.endsWith(rules.scrub.denied_suffix)) return true;
  return false;
}
function isRawIdValue(value, extraPatterns = []) {
  for (const re of DEFAULT_RAW_ID_REGEXES) if (re.test(value)) return true;
  for (const raw of extraPatterns) if (new RegExp(raw, "u").test(value)) return true;
  return false;
}
function scrubRecordValue(value, options = {}) {
  const keyed = options.keyedPointers ?? /* @__PURE__ */ new Set();
  const extra = options.extraRawIdPatterns ?? [];
  const escapePointer2 = (segment) => segment.replaceAll("~", "~0").replaceAll("/", "~1");
  function walk(node, pointer, keyName) {
    if (node === null || typeof node === "boolean" || typeof node === "number") return node;
    if (typeof node === "string") {
      if (keyed.has(pointer)) return node;
      if (keyName !== void 0 && isCorrelationKey(keyName)) return node;
      if (isRawIdValue(node, extra)) return CONTRACT_RULES.scrub.redacted_placeholder;
      return node;
    }
    if (Array.isArray(node)) return node.map((item, idx) => walk(item, `${pointer}/${idx}`, void 0));
    if (typeof node === "object") {
      const out = {};
      for (const [key, val] of Object.entries(node)) {
        const childPointer = `${pointer}/${escapePointer2(key)}`;
        if (keyed.has(childPointer)) {
          out[key] = val;
          continue;
        }
        if (isDeniedKey(key)) continue;
        out[key] = walk(val, childPointer, key);
      }
      return out;
    }
    return node;
  }
  return walk(value, "", void 0);
}
function isIdentifierShaped(value, extraRawIdPatterns = []) {
  if (UUID_RE.test(value)) return true;
  if (isIPv4(value) || isIPv6(value)) return true;
  if (isRawIdValue(value, extraRawIdPatterns)) return true;
  for (const part of value.split(/[_.-]/u)) {
    if (part.length > CONTRACT_RULES.reduced.max_part_length) return true;
    if (part.length >= CONTRACT_RULES.reduced.max_digit_part_length && /[0-9]/u.test(part)) return true;
  }
  return false;
}
function reduceUnknownBody(rawBody, options = {}) {
  if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
    return { disposition: "quarantined", reason: "reduced_non_object" };
  }
  let byteLength;
  if (options.rawByteLength !== void 0) {
    byteLength = options.rawByteLength;
  } else {
    try {
      byteLength = Buffer.byteLength(canonicalJson(rawBody), "utf8");
    } catch {
      return { disposition: "quarantined", reason: "reduced_non_json" };
    }
  }
  if (byteLength > CONTRACT_RULES.reduced.max_body_bytes) {
    return { disposition: "quarantined", reason: "reduced_body_too_large" };
  }
  const extra = options.extraRawIdPatterns ?? [];
  let memberCount = 0;
  const reduceScalar = (value) => !REDUCED_SCALAR_RE.test(value) || isIdentifierShaped(value, extra) ? CONTRACT_RULES.reduced.redacted_placeholder : value;
  function reduceValue(value, depth) {
    if (value === null || typeof value === "boolean") return { keep: true, value };
    if (typeof value === "number") return Number.isFinite(value) ? { keep: true, value } : { keep: false, value: void 0 };
    if (typeof value === "string") return { keep: true, value: reduceScalar(value) };
    if (depth >= CONTRACT_RULES.reduced.max_depth) return { keep: false, value: void 0 };
    if (Array.isArray(value)) {
      const items = [];
      const limit = Math.min(value.length, CONTRACT_RULES.reduced.max_array_items);
      for (let i = 0; i < limit; i += 1) {
        const reduced = reduceValue(value[i], depth + 1);
        if (reduced.keep) items.push(reduced.value);
      }
      return { keep: true, value: items };
    }
    if (typeof value === "object") {
      const out = {};
      for (const key of Object.keys(value).sort()) {
        if (!REDUCED_KEY_RE.test(key)) continue;
        const norm = normaliseScrubKey(key);
        if (!CORRELATION_KEYS.has(norm) && (DENIED_KEYS.has(norm) || norm in ALIAS_SUBJECTS || norm.endsWith(CONTRACT_RULES.scrub.denied_suffix))) {
          continue;
        }
        if (memberCount >= CONTRACT_RULES.reduced.max_members) break;
        const reduced = reduceValue(value[key], depth + 1);
        if (!reduced.keep) continue;
        memberCount += 1;
        out[key] = reduced.value;
      }
      return { keep: true, value: out };
    }
    return { keep: false, value: void 0 };
  }
  const root = reduceValue(rawBody, 0);
  return { disposition: "reduced", body: root.value ?? {} };
}
function parseIpv4Int(ip) {
  if (!isIPv4(ip)) return void 0;
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return void 0;
  return ((parts[0] ?? 0) << 24 | (parts[1] ?? 0) << 16 | (parts[2] ?? 0) << 8 | (parts[3] ?? 0)) >>> 0;
}
function parseIpv6Bytes(raw) {
  const ip = raw.startsWith("[") && raw.endsWith("]") ? raw.slice(1, -1) : raw;
  const zoneIdx = ip.indexOf("%");
  const clean = zoneIdx >= 0 ? ip.slice(0, zoneIdx) : ip;
  if (!isIPv6(clean)) return void 0;
  const halves = clean.split("::");
  if (halves.length > 2) return void 0;
  const expandPart = (part) => {
    if (part === "") return [];
    const tokens = part.split(":");
    const groups2 = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i] ?? "";
      if (tok.includes(".")) {
        if (i !== tokens.length - 1) return void 0;
        const v4 = parseIpv4Int(tok);
        if (v4 === void 0) return void 0;
        groups2.push(v4 >>> 16 & 65535, v4 & 65535);
      } else {
        const val = Number.parseInt(tok, 16);
        if (Number.isNaN(val) || val < 0 || val > 65535) return void 0;
        groups2.push(val);
      }
    }
    return groups2;
  };
  const left = expandPart(halves[0] ?? "");
  if (left === void 0) return void 0;
  const right = halves.length === 2 ? expandPart(halves[1] ?? "") : [];
  if (right === void 0) return void 0;
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0 || halves.length === 2 && missing < 0) return void 0;
  const groups = [...left, ...new Array(missing).fill(0), ...right];
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i += 1) {
    const g = groups[i] ?? 0;
    bytes[i * 2] = g >>> 8 & 255;
    bytes[i * 2 + 1] = g & 255;
  }
  return bytes;
}
function ipv4FromMappedIpv6(bytes) {
  for (let i = 0; i < 10; i += 1) if (bytes[i] !== 0) return void 0;
  if (bytes[10] === 255 && bytes[11] === 255) return `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
  return void 0;
}
function ipv4InCidr(ipInt, cidr) {
  const [net, prefixText] = cidr.split("/");
  const netInt = net ? parseIpv4Int(net) : void 0;
  const prefix = Number(prefixText);
  if (netInt === void 0 || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const mask = prefix === 0 ? 0 : 4294967295 << 32 - prefix >>> 0;
  return (ipInt & mask) === (netInt & mask);
}
function ipv6InCidr(bytes, cidr) {
  const [net, prefixText] = cidr.split("/");
  const netBytes = net ? parseIpv6Bytes(net) : void 0;
  const prefix = Number(prefixText);
  if (netBytes === void 0 || !Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false;
  const fullBytes = Math.floor(prefix / 8);
  for (let i = 0; i < fullBytes; i += 1) if (bytes[i] !== netBytes[i]) return false;
  const remBits = prefix % 8;
  if (remBits > 0) {
    const mask = 255 << 8 - remBits & 255;
    if (((bytes[fullBytes] ?? 0) & mask) !== ((netBytes[fullBytes] ?? 0) & mask)) return false;
  }
  return true;
}
function canonicalIpv6(bytes) {
  const groups = [];
  for (let i = 0; i < 16; i += 2) groups.push(((bytes[i] ?? 0) << 8 | (bytes[i + 1] ?? 0)).toString(16));
  return groups.join(":");
}
var METADATA_V4 = new Set(CONTRACT_RULES.collector_address.metadata_ips.filter((ip) => isIPv4(ip)));
var METADATA_V6_CANONICAL = new Set(
  CONTRACT_RULES.collector_address.metadata_ips.filter((ip) => isIPv6(ip)).map((ip) => {
    const bytes = parseIpv6Bytes(ip);
    return bytes ? canonicalIpv6(bytes) : ip;
  })
);
function classifyIp(ipText, options) {
  let candidate = ipText.trim();
  if (candidate.startsWith("[") && candidate.endsWith("]")) candidate = candidate.slice(1, -1);
  const v6Bytes = parseIpv6Bytes(candidate);
  if (v6Bytes !== void 0) {
    const mappedV4 = ipv4FromMappedIpv6(v6Bytes);
    if (mappedV4 !== void 0) return classifyIp(mappedV4, options);
    if (METADATA_V6_CANONICAL.has(canonicalIpv6(v6Bytes))) return { ok: false, reason: "metadata_ip_refused" };
    if (CONTRACT_RULES.collector_address.link_local_cidrs.some((c) => c.includes(":") && ipv6InCidr(v6Bytes, c))) return { ok: false, reason: "link_local_refused" };
    if (ipv6InCidr(v6Bytes, "::1/128")) return options.allowLoopback ? { ok: true, category: "loopback" } : { ok: false, reason: "non_localhost_loopback_refused" };
    if (CONTRACT_RULES.collector_address.disallowed_cidrs.some((c) => c.includes(":") && ipv6InCidr(v6Bytes, c))) return { ok: false, reason: "non_public_address_refused" };
    if (CONTRACT_RULES.collector_address.private_cidrs.some((c) => c.includes(":") && ipv6InCidr(v6Bytes, c))) {
      return options.allowPrivate ? { ok: true, category: "private" } : { ok: false, reason: "private_address_requires_TELEMETRY_OTLP_ALLOW_PRIVATE" };
    }
    return options.scheme === "https" ? { ok: true, category: "public" } : { ok: false, reason: "public_http_refused" };
  }
  const v4 = parseIpv4Int(candidate);
  if (v4 === void 0) return { ok: false, reason: "invalid_ip" };
  if (METADATA_V4.has(candidate)) return { ok: false, reason: "metadata_ip_refused" };
  if (CONTRACT_RULES.collector_address.link_local_cidrs.some((c) => !c.includes(":") && ipv4InCidr(v4, c))) return { ok: false, reason: "link_local_refused" };
  if (ipv4InCidr(v4, "127.0.0.0/8")) return options.allowLoopback ? { ok: true, category: "loopback" } : { ok: false, reason: "non_localhost_loopback_refused" };
  if (CONTRACT_RULES.collector_address.disallowed_cidrs.some((c) => !c.includes(":") && ipv4InCidr(v4, c))) return { ok: false, reason: "non_public_address_refused" };
  if (CONTRACT_RULES.collector_address.private_cidrs.some((c) => !c.includes(":") && ipv4InCidr(v4, c))) {
    return options.allowPrivate ? { ok: true, category: "private" } : { ok: false, reason: "private_address_requires_TELEMETRY_OTLP_ALLOW_PRIVATE" };
  }
  return options.scheme === "https" ? { ok: true, category: "public" } : { ok: false, reason: "public_http_refused" };
}
function validateCollectorAddress(rawUrl, options = {}) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  const scheme = parsed.protocol.slice(0, -1).toLowerCase();
  if (!CONTRACT_RULES.collector_address.allowed_schemes.includes(scheme)) return { ok: false, reason: "disallowed_scheme" };
  if (parsed.username !== "" || parsed.password !== "") return { ok: false, reason: "userinfo_refused" };
  if (parsed.hostname === "") return { ok: false, reason: "missing_host" };
  const allowPrivate = options.allowPrivate ?? false;
  const hostLower = parsed.hostname.toLowerCase();
  const bareHost = hostLower.startsWith("[") && hostLower.endsWith("]") ? hostLower.slice(1, -1) : hostLower;
  if (isIPv4(bareHost) || isIPv6(bareHost)) {
    return classifyIp(bareHost, { allowPrivate, scheme, allowLoopback: true });
  }
  const isLocalhost = hostLower === "localhost";
  if (options.resolvedIps !== void 0) {
    if (options.resolvedIps.length === 0) return { ok: false, reason: "no_resolved_addresses" };
    let lastCategory = "public";
    for (const ip of options.resolvedIps) {
      const verdict = classifyIp(ip, { allowPrivate, scheme, allowLoopback: isLocalhost });
      if (!verdict.ok) return verdict;
      if (isLocalhost && verdict.category !== "loopback") return { ok: false, reason: "localhost_non_loopback_refused" };
      lastCategory = verdict.category;
    }
    return { ok: true, category: lastCategory };
  }
  if (isLocalhost) return { ok: true, category: "loopback" };
  if (scheme === "http" && !allowPrivate) return { ok: false, reason: "plain_http_requires_TELEMETRY_OTLP_ALLOW_PRIVATE" };
  return { ok: true, category: scheme === "http" ? "private" : "public" };
}

// src/telemetry/definition.ts
var TELEMETRY_FIELD_CLASSES = ["metadata", "personal", "content"];
var TELEMETRY_FIELD_TYPES = ["string", "number", "boolean", "object", "array"];
var EVENT_STAGES = ["s1", "s2", "s3", "s4"];
var CONTENT_LEVELS = ["none", "metadata", "content"];
var PLUGIN_EVENT_TYPES = [
  "plugin.read",
  "plugin.plan",
  "plugin.commit",
  "plugin.refused",
  "account.signed_in",
  "account.signed_out",
  "account.needs_sign_in"
];
var EVENT_TYPE_PATTERN = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+@[1-9][0-9]*$/;
var NAMESPACE_PATTERN = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/;
var POINTER_PATTERN = /^(\/([^~/]|~[01])*)+$/;
var ALIAS_NAME_PATTERN = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/;
function eventType(name, version) {
  const formatted = `${name}@${version}`;
  if (!isEventType(formatted)) throw new TypeError(`telemetry: "${formatted}" is not an event type of the form <name>@<version>`);
  return formatted;
}
function isEventType(value) {
  return typeof value === "string" && EVENT_TYPE_PATTERN.test(value);
}
function parseEventType(value) {
  if (!isEventType(value)) throw new TypeError(`telemetry: "${value}" is not an event type of the form <name>@<version>`);
  const at = value.lastIndexOf("@");
  const version = Number(value.slice(at + 1));
  if (!Number.isSafeInteger(version) || version < 1) throw new TypeError(`telemetry: "${value}" has an invalid positive integer version`);
  return { name: value.slice(0, at), version };
}
function catalogueEvents(catalogue) {
  if (Array.isArray(catalogue)) {
    if (catalogue.length === 0) return [];
    const first = catalogue[0];
    if (typeof first === "object" && first !== null && "format" in first && "events" in first) {
      return catalogue.flatMap((entry) => entry.events);
    }
    return catalogue;
  }
  return catalogue.events;
}
function catalogueEvent(catalogue, typeOrName, version) {
  const targetType = typeOrName.includes("@") ? typeOrName : `${typeOrName}@${version ?? 1}`;
  if (!isEventType(targetType)) return void 0;
  const { name, version: targetVersion } = parseEventType(targetType);
  const events = catalogueEvents(catalogue);
  const direct = events.find((entry) => entry.type === targetType);
  if (direct !== void 0) return direct;
  return events.find((entry) => {
    if (!entry.aliases?.includes(name)) return false;
    return parseEventType(entry.type).version === targetVersion;
  });
}
var fieldSchema = strictObject({
  pointer: string().regex(POINTER_PATTERN, { error: "must be a JSON Pointer starting with /" }),
  type: _enum(TELEMETRY_FIELD_TYPES),
  class: _enum(TELEMETRY_FIELD_CLASSES),
  pseudonym: _enum(PSEUDONYM_KINDS).optional(),
  enum: array(string().min(1)).min(1).optional(),
  pattern: string().min(1).optional()
}).superRefine((field, context) => {
  if (field.class !== "personal" && field.pseudonym !== void 0) {
    context.addIssue({ code: "custom", path: ["pseudonym"], message: "pseudonym may only be set on a personal field" });
  }
  if (field.enum !== void 0) {
    if (field.class !== "metadata" || field.type !== "string") {
      context.addIssue({ code: "custom", path: ["enum"], message: "enum may only be set on a metadata string field" });
    }
    if (new Set(field.enum).size !== field.enum.length) {
      context.addIssue({ code: "custom", path: ["enum"], message: "enum must not repeat a value" });
    }
  }
  if (field.pattern !== void 0) {
    if (field.class !== "metadata" || field.type !== "string") {
      context.addIssue({ code: "custom", path: ["pattern"], message: "pattern may only be set on a metadata string field" });
    } else {
      try {
        new RegExp(field.pattern, "u");
      } catch {
        context.addIssue({ code: "custom", path: ["pattern"], message: "pattern must be a valid regular expression" });
      }
    }
  }
});
var catalogueEventZod = strictObject({
  type: string().regex(EVENT_TYPE_PATTERN, { error: "must be <name>@<version>" }),
  stage: _enum(EVENT_STAGES),
  public: boolean().optional(),
  summary: string().min(1).optional(),
  aliases: array(string().regex(ALIAS_NAME_PATTERN, { error: "must be a dotted lowercase event name" })).optional(),
  fields: array(fieldSchema)
});
var brickCatalogueZod = strictObject({
  format: literal(1),
  namespace: string().regex(NAMESPACE_PATTERN, { error: "must be a dotted lowercase namespace such as plugin.demo" }),
  events: array(catalogueEventZod).min(1)
});
var BRICK_CATALOGUE_SCHEMA = validator("telemetry.catalogue", brickCatalogueZod);
var BRAND_PARTS = [
  ["jel", "ly"],
  ["to", "qan"]
];
var VENDOR_WORDS = [
  ...BRAND_PARTS.map((parts) => parts.join("")),
  "metal",
  "opencode",
  "boxd",
  "prosus",
  "nova",
  "bigquery",
  "clickhouse",
  "duckdb",
  "sqlite",
  "postgres",
  "mysql",
  "aws",
  "gcp",
  "azure",
  "google",
  "amazon",
  "microsoft",
  "openai",
  "anthropic",
  "minio",
  "gcs",
  "s3"
];
var VENDOR_PATTERN = new RegExp(`\\b(?:${VENDOR_WORDS.join("|")})\\b`, "iu");
function vendorWord(text2) {
  return VENDOR_PATTERN.exec(text2)?.[0];
}
function pointerSegments(pointer) {
  return pointer.slice(1).split("/").map((segment) => segment.replaceAll("~1", "/").replaceAll("~0", "~"));
}
function validateBrickCatalogue(value, options = {}) {
  const checked = BRICK_CATALOGUE_SCHEMA.check(value);
  if (!checked.ok) {
    return {
      ok: false,
      problems: checked.problems.map((problem) => ({
        rule: "schema",
        path: problem.split(": ", 1)[0] ?? "(root)",
        message: problem
      }))
    };
  }
  const doc = checked.value;
  const problems = [];
  const allowedPrefix = options.allowPluginNamespace !== void 0 && doc.namespace === `plugin.${options.allowPluginNamespace}` ? doc.namespace : void 0;
  const nsVendor = allowedPrefix !== void 0 ? void 0 : vendorWord(doc.namespace);
  if (nsVendor !== void 0) {
    problems.push({ rule: "vendor", path: "/namespace", message: `The namespace "${doc.namespace}" names the vendor or deployment "${nsVendor}".` });
  }
  const seenTypes = /* @__PURE__ */ new Set();
  doc.events.forEach((event, eventIndex) => {
    if (seenTypes.has(event.type)) {
      problems.push({ rule: "duplicate", path: `/events/${eventIndex}/type`, message: `${event.type} is listed more than once.` });
    }
    seenTypes.add(event.type);
    const { name } = parseEventType(event.type);
    if (doc.namespace !== "core" && !name.startsWith(`${doc.namespace}.`)) {
      problems.push({ rule: "namespace", path: `/events/${eventIndex}/type`, message: `Event "${event.type}" is outside namespace "${doc.namespace}".` });
    }
    const typeRemainder = allowedPrefix !== void 0 && name.startsWith(`${allowedPrefix}.`) ? name.slice(allowedPrefix.length + 1) : name;
    const typeVendor = vendorWord(typeRemainder);
    if (typeVendor !== void 0) {
      problems.push({ rule: "vendor", path: `/events/${eventIndex}/type`, message: `The event "${event.type}" names the vendor or deployment "${typeVendor}".` });
    }
    if (event.summary !== void 0) {
      const summaryVendor = vendorWord(event.summary);
      if (summaryVendor !== void 0) {
        problems.push({ rule: "vendor", path: `/events/${eventIndex}/summary`, message: `The summary names the vendor or deployment "${summaryVendor}".` });
      }
    }
    const seenPointers = /* @__PURE__ */ new Set();
    event.fields.forEach((field, fieldIndex) => {
      if (seenPointers.has(field.pointer)) {
        problems.push({ rule: "pointer", path: `/events/${eventIndex}/fields/${fieldIndex}/pointer`, message: `Pointer "${field.pointer}" is declared more than once on ${event.type}.` });
      }
      seenPointers.add(field.pointer);
      if (field.class === "metadata") {
        for (const segment of pointerSegments(field.pointer)) {
          if (isDeniedKey(segment)) {
            problems.push({
              rule: "denied_key",
              path: `/events/${eventIndex}/fields/${fieldIndex}`,
              message: `Field "${field.pointer}" on ${event.type} uses denied key "${segment}" as metadata; classify it as personal or content.`
            });
            break;
          }
        }
      }
    });
  });
  return problems.length === 0 ? { ok: true } : { ok: false, problems };
}
function freezeCatalogue(catalogue) {
  return Object.freeze({
    ...catalogue,
    events: Object.freeze(catalogue.events.map((event) => Object.freeze({ ...event, fields: Object.freeze(event.fields.map((f) => Object.freeze({ ...f }))) })))
  });
}
var CALL_FIELDS = [
  { pointer: "/method", type: "string", class: "metadata" },
  { pointer: "/method_class", type: "string", class: "metadata" },
  { pointer: "/effect", type: "string", class: "metadata" },
  { pointer: "/account", type: "string", class: "personal", pseudonym: "ref" },
  { pointer: "/consumer", type: "string", class: "metadata" },
  { pointer: "/allowed_by", type: "string", class: "metadata" },
  { pointer: "/outcome", type: "string", class: "metadata" },
  { pointer: "/duration_ms", type: "number", class: "metadata" },
  { pointer: "/intent", type: "string", class: "content" },
  { pointer: "/agent_id", type: "string", class: "metadata" },
  { pointer: "/project_id", type: "string", class: "personal", pseudonym: "ref" },
  { pointer: "/project_role", type: "string", class: "metadata", enum: ["owner", "manage", "edit", "view"] }
];
var ACCOUNT_FIELDS = [
  { pointer: "/account", type: "string", class: "personal", pseudonym: "ref" },
  { pointer: "/state", type: "string", class: "metadata" },
  { pointer: "/reason", type: "string", class: "metadata" }
];
var PLUGIN_CATALOGUE = freezeCatalogue({
  format: 1,
  namespace: "plugin",
  events: [
    {
      type: "plugin.read@1",
      stage: "s1",
      summary: "One read through a plugin door returned, with the count of events and call metadata.",
      fields: [...CALL_FIELDS, { pointer: "/count", type: "number", class: "metadata" }]
    },
    {
      type: "plugin.plan@1",
      stage: "s1",
      summary: "One planning call through a plugin door returned a plan without writing anything.",
      fields: CALL_FIELDS
    },
    {
      type: "plugin.commit@1",
      stage: "s1",
      summary: "One act or commit through a plugin door completed.",
      fields: CALL_FIELDS
    },
    {
      type: "plugin.refused@1",
      stage: "s1",
      summary: "One plugin call was refused with a contract error code.",
      fields: [
        ...CALL_FIELDS,
        { pointer: "/problem_code", type: "string", class: "metadata", pattern: "^[a-z0-9_]{1,48}$" },
        { pointer: "/problem_path", type: "string", class: "metadata" },
        { pointer: "/problem_count", type: "number", class: "metadata" },
        { pointer: "/unknown_key_count", type: "number", class: "metadata" }
      ]
    }
  ]
});
var ACCOUNT_CATALOGUE = freezeCatalogue({
  format: 1,
  namespace: "account",
  events: [
    {
      type: "account.signed_in@1",
      stage: "s1",
      summary: "One plugin account became ready.",
      fields: ACCOUNT_FIELDS
    },
    {
      type: "account.signed_out@1",
      stage: "s1",
      summary: "One plugin account signed out.",
      fields: ACCOUNT_FIELDS
    },
    {
      type: "account.needs_sign_in@1",
      stage: "s1",
      summary: "One plugin account needs a person to sign in again.",
      fields: ACCOUNT_FIELDS
    }
  ]
});
var CORE_CATALOGUE = freezeCatalogue({
  format: 1,
  namespace: "core",
  events: [
    {
      type: "agent.turn@1",
      stage: "s2",
      public: false,
      aliases: ["turn.used"],
      summary: "One agent turn: the provider and model, the token counts, the latency and the outcome.",
      fields: [
        { pointer: "/provider", type: "string", class: "metadata" },
        { pointer: "/sub_provider", type: "string", class: "metadata" },
        { pointer: "/model", type: "string", class: "metadata" },
        { pointer: "/surface", type: "string", class: "metadata" },
        { pointer: "/outcome", type: "string", class: "metadata" },
        { pointer: "/error_code", type: "string", class: "metadata" },
        { pointer: "/error_class", type: "string", class: "metadata" },
        { pointer: "/duration_ms", type: "number", class: "metadata" },
        { pointer: "/ttft_ms", type: "number", class: "metadata" },
        { pointer: "/tokens", type: "object", class: "metadata" },
        { pointer: "/tokens/input", type: "number", class: "metadata" },
        { pointer: "/tokens/output", type: "number", class: "metadata" },
        { pointer: "/tokens/reasoning", type: "number", class: "metadata" },
        { pointer: "/tokens/cached", type: "number", class: "metadata" },
        { pointer: "/prompt", type: "string", class: "content" },
        { pointer: "/completion", type: "string", class: "content" }
      ]
    },
    {
      type: "audit.record@1",
      stage: "s1",
      public: false,
      summary: "One hash-chained audit record committed with a mutation and stored write-once.",
      fields: [
        { pointer: "/chain", type: "string", class: "metadata" },
        { pointer: "/seq", type: "number", class: "metadata" },
        { pointer: "/at", type: "string", class: "metadata" },
        { pointer: "/actor", type: "object", class: "metadata" },
        { pointer: "/on_behalf_of", type: "object", class: "metadata" },
        { pointer: "/action", type: "string", class: "metadata" },
        { pointer: "/resource", type: "object", class: "metadata" },
        { pointer: "/outcome", type: "string", class: "metadata" },
        { pointer: "/reason", type: "string", class: "metadata" },
        { pointer: "/request_id", type: "string", class: "metadata" },
        { pointer: "/prev_hash", type: "string", class: "metadata" },
        { pointer: "/hash", type: "string", class: "metadata" }
      ]
    },
    {
      type: "audit.recorded@1",
      stage: "s1",
      public: false,
      summary: "One collector-derived audit shadow with pseudonymised actor and no resource identifier.",
      fields: [
        { pointer: "/chain", type: "string", class: "metadata" },
        { pointer: "/seq", type: "number", class: "metadata" },
        { pointer: "/at", type: "string", class: "metadata" },
        { pointer: "/actor_kind", type: "string", class: "metadata" },
        { pointer: "/actor_p", type: "string", class: "metadata" },
        { pointer: "/on_behalf_of_kind", type: "string", class: "metadata" },
        { pointer: "/on_behalf_of_p", type: "string", class: "metadata" },
        { pointer: "/action", type: "string", class: "metadata" },
        { pointer: "/resource_type", type: "string", class: "metadata" },
        { pointer: "/outcome", type: "string", class: "metadata" },
        { pointer: "/reason", type: "string", class: "metadata" },
        { pointer: "/request_id", type: "string", class: "metadata" }
      ]
    },
    {
      type: "auth.pkce_failed@1",
      stage: "s1",
      public: true,
      summary: "One failed PKCE sign-in attempt before a person receives a session.",
      fields: [
        { pointer: "/reason", type: "string", class: "metadata" },
        { pointer: "/surface", type: "string", class: "metadata" }
      ]
    },
    {
      type: "client.boot_failed@1",
      stage: "s1",
      public: true,
      summary: "One client boot failure before authentication or telemetry preferences load.",
      fields: [
        { pointer: "/stage", type: "string", class: "metadata" },
        { pointer: "/error_class", type: "string", class: "metadata" },
        { pointer: "/error_code", type: "string", class: "metadata" },
        { pointer: "/surface", type: "string", class: "metadata" }
      ]
    },
    {
      type: "client.error@1",
      stage: "s1",
      public: true,
      summary: "One client crash or unhandled error report.",
      fields: [
        { pointer: "/error_class", type: "string", class: "metadata" },
        { pointer: "/error_code", type: "string", class: "metadata" },
        { pointer: "/fatal", type: "boolean", class: "metadata" },
        { pointer: "/surface", type: "string", class: "metadata" }
      ]
    },
    {
      type: "client.started@1",
      stage: "s2",
      public: true,
      summary: "One client launch reporting app surface, release, platform and architecture.",
      fields: [
        { pointer: "/app", type: "string", class: "metadata" },
        { pointer: "/surface", type: "string", class: "metadata" },
        { pointer: "/release", type: "string", class: "metadata" },
        { pointer: "/platform", type: "string", class: "metadata" },
        { pointer: "/arch", type: "string", class: "metadata" }
      ]
    },
    {
      type: "client.vitals@1",
      stage: "s3",
      public: true,
      summary: "One client performance measurement such as frame timing or web vital.",
      fields: [
        { pointer: "/metric", type: "string", class: "metadata" },
        { pointer: "/value", type: "number", class: "metadata" },
        { pointer: "/rating", type: "string", class: "metadata" }
      ]
    },
    {
      type: "cost.line@2",
      stage: "s2",
      public: false,
      aliases: ["models.cost"],
      summary: "One cost line: the quantity of one meter, priced once, in one currency, by one provider, under one version of the price list.",
      fields: [
        { pointer: "/payer", type: "string", class: "personal", pseudonym: "acct" },
        { pointer: "/org", type: "string", class: "personal", pseudonym: "org" },
        { pointer: "/plan", type: "string", class: "metadata" },
        { pointer: "/app", type: "string", class: "metadata" },
        { pointer: "/service", type: "string", class: "metadata" },
        { pointer: "/meter", type: "string", class: "metadata" },
        { pointer: "/quantity", type: "number", class: "metadata" },
        { pointer: "/unit_price", type: "number", class: "metadata" },
        { pointer: "/cost", type: "number", class: "metadata" },
        { pointer: "/currency", type: "string", class: "metadata" },
        { pointer: "/provider", type: "string", class: "metadata" },
        { pointer: "/sub_provider", type: "string", class: "metadata" },
        { pointer: "/model", type: "string", class: "metadata" },
        { pointer: "/price_version", type: "string", class: "metadata" },
        { pointer: "/request_id", type: "string", class: "metadata" },
        { pointer: "/host", type: "string", class: "personal", pseudonym: "host" },
        { pointer: "/agent", type: "string", class: "personal", pseudonym: "agent" },
        { pointer: "/session", type: "string", class: "personal", pseudonym: "session" }
      ]
    },
    {
      type: "host.health@1",
      stage: "s1",
      public: false,
      summary: "One periodic host health reading: resource buckets, awake engines, telemetry queue depth and failed flushes.",
      fields: [
        { pointer: "/calls_open", type: "number", class: "metadata" },
        { pointer: "/cpu_pct_bucket", type: "number", class: "metadata" },
        { pointer: "/disk_free_pct_bucket", type: "number", class: "metadata" },
        { pointer: "/engines_awake", type: "number", class: "metadata" },
        { pointer: "/engines_limit", type: "number", class: "metadata" },
        { pointer: "/memory_state", type: "string", class: "metadata" },
        { pointer: "/rss_mb_bucket", type: "number", class: "metadata" },
        { pointer: "/sse_streams", type: "number", class: "metadata" },
        { pointer: "/telemetry_failed_flushes", type: "number", class: "metadata" },
        { pointer: "/telemetry_oldest_s", type: "number", class: "metadata" },
        { pointer: "/telemetry_queue", type: "number", class: "metadata" },
        { pointer: "/turns_without_trace", type: "number", class: "metadata" }
      ]
    },
    {
      type: "host.loop_measured@1",
      stage: "s1",
      public: false,
      summary: "One host event-loop measurement window: the longest block duration and the count of slow blocks.",
      fields: [
        { pointer: "/blocks", type: "object", class: "metadata" },
        { pointer: "/blocks/over_10", type: "number", class: "metadata" },
        { pointer: "/max_ms", type: "number", class: "metadata" }
      ]
    },
    {
      type: "rpc.call@1",
      stage: "s1",
      public: false,
      aliases: ["rpc.called"],
      summary: "One remote procedure call: the method, the arguments and result, the duration, retries and the outcome.",
      fields: [
        { pointer: "/service", type: "string", class: "metadata" },
        { pointer: "/kind", type: "string", class: "metadata" },
        { pointer: "/tool", type: "string", class: "metadata" },
        { pointer: "/method", type: "string", class: "metadata" },
        { pointer: "/outcome", type: "string", class: "metadata" },
        { pointer: "/error_code", type: "string", class: "metadata" },
        { pointer: "/error_class", type: "string", class: "metadata" },
        { pointer: "/duration_ms", type: "number", class: "metadata" },
        { pointer: "/confirmed", type: "boolean", class: "metadata" },
        { pointer: "/retry", type: "boolean", class: "metadata" },
        { pointer: "/retries", type: "number", class: "metadata" },
        { pointer: "/arguments", type: "array", class: "content" },
        { pointer: "/result", type: "object", class: "content" }
      ]
    },
    {
      type: "session.started@1",
      stage: "s2",
      public: false,
      summary: "A person started a session in a product surface.",
      fields: [
        { pointer: "/surface", type: "string", class: "metadata" },
        { pointer: "/platform", type: "string", class: "metadata" },
        { pointer: "/arch", type: "string", class: "metadata" },
        { pointer: "/device_class", type: "string", class: "metadata" }
      ]
    },
    {
      type: "slo.check@1",
      stage: "s1",
      public: false,
      summary: "One service-objective check: the objective, the measured value and whether it was met.",
      fields: [
        { pointer: "/slo", type: "string", class: "metadata" },
        { pointer: "/objective", type: "number", class: "metadata" },
        { pointer: "/value", type: "number", class: "metadata" },
        { pointer: "/good", type: "boolean", class: "metadata" },
        { pointer: "/service", type: "string", class: "metadata" },
        { pointer: "/release", type: "string", class: "metadata" },
        { pointer: "/check_p", type: "string", class: "metadata" }
      ]
    },
    {
      type: "slo.missed@1",
      stage: "s1",
      public: false,
      summary: "One service-objective miss: the objective and the measured value that missed it.",
      fields: [
        { pointer: "/slo", type: "string", class: "metadata" },
        { pointer: "/objective", type: "number", class: "metadata" },
        { pointer: "/value", type: "number", class: "metadata" },
        { pointer: "/service", type: "string", class: "metadata" }
      ]
    },
    {
      type: "telemetry.dropped@1",
      stage: "s1",
      public: false,
      summary: "One drop report: the number of telemetry events dropped before reaching the collector.",
      fields: [
        { pointer: "/count", type: "number", class: "metadata" },
        { pointer: "/reason", type: "string", class: "metadata" }
      ]
    },
    {
      type: "tool.call@1",
      stage: "s1",
      public: false,
      aliases: ["tool.called"],
      summary: "One tool call: the tool, the arguments and result, the duration, confirmations, retries and the outcome.",
      fields: [
        { pointer: "/service", type: "string", class: "metadata" },
        { pointer: "/kind", type: "string", class: "metadata" },
        { pointer: "/tool", type: "string", class: "metadata" },
        { pointer: "/plugin", type: "string", class: "metadata" },
        { pointer: "/outcome", type: "string", class: "metadata" },
        { pointer: "/error_code", type: "string", class: "metadata" },
        { pointer: "/error_class", type: "string", class: "metadata" },
        { pointer: "/duration_ms", type: "number", class: "metadata" },
        { pointer: "/confirmed", type: "boolean", class: "metadata" },
        { pointer: "/retry", type: "boolean", class: "metadata" },
        { pointer: "/retries", type: "number", class: "metadata" },
        { pointer: "/confirmations", type: "number", class: "metadata" },
        { pointer: "/arguments", type: "object", class: "content" },
        { pointer: "/result", type: "string", class: "content" }
      ]
    }
  ]
});
var TELEMETRY_CATALOGUE = Object.freeze([
  ...PLUGIN_CATALOGUE.events,
  ...ACCOUNT_CATALOGUE.events
]);
var CONTRACT_CATALOGUES = Object.freeze([
  PLUGIN_CATALOGUE,
  ACCOUNT_CATALOGUE,
  CORE_CATALOGUE
]);

// src/telemetry/envelope.ts
import { randomUUID } from "node:crypto";

// src/telemetry/schema.ts
var SOURCE = /^(?:plugin|host|service|client):\/\/[^/\s?#]+\/[^/\s?#]+(?:\/[^/\s?#]+)?$/;
var TRACEPARENT = /^[\da-f]{2}-[\da-f]{32}-[\da-f]{16}-[\da-f]{2}$/;
var subjectsSchema = strictObject(
  Object.fromEntries(SUBJECT_KINDS.map((kind) => [kind, string().min(1).refine((v) => !/[\u0000-\u001f\u007f]/.test(v), { error: "must not carry a control character" }).optional()]))
);
var envelope = strictObject({
  specversion: literal("1.0"),
  id: string().min(1).max(200).refine((value) => !/[\u0000-\u001f\u007f]/.test(value), { error: "must not carry a control character" }),
  time: string().refine(isEventTime, { error: "must be an RFC 3339 instant inside the signed 64-bit nanosecond range, such as 2026-12-03T16:12:00.123456789Z" }),
  type: string().regex(EVENT_TYPE_PATTERN, { error: "must be <name>@<version>, such as plugin.read@1" }),
  source: string().regex(SOURCE, { error: "must be plugin://<component>/<version>[/<deployment>]" }),
  subjects: subjectsSchema.optional(),
  traceparent: string().regex(TRACEPARENT, { error: "must be a W3C traceparent" }).refine(isTraceparent, { error: "must name a real trace and span" }).optional(),
  tracestate: string().refine(isTracestate, { error: "must be a valid W3C tracestate string" }).optional(),
  content: _enum(CONTENT_LEVELS).optional(),
  data: record(string(), json())
}).superRefine((value, context) => {
  if (value.tracestate !== void 0 && value.traceparent === void 0) {
    context.addIssue({ code: "custom", path: ["tracestate"], message: "tracestate requires traceparent" });
  }
});
var TELEMETRY_EVENT_SCHEMA = validator("telemetry.event", envelope);

// src/telemetry/validate.ts
var SECRET_NAME = /^(?:(?:api|access|secret|private|signing|session)[_-]?key|apikey|secret|client[_-]?secret|password|passwd|passphrase|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer|authorization|cookie|set[_-]?cookie|credentials?|private[_-]?key)$/i;
var REQUIRED_FIELDS = {
  "plugin.read@1": ["method", "method_class", "effect", "account", "consumer", "allowed_by", "outcome", "duration_ms", "count"],
  "plugin.plan@1": ["method", "method_class", "effect", "account", "consumer", "allowed_by", "outcome", "duration_ms"],
  "plugin.commit@1": ["method", "method_class", "effect", "account", "consumer", "allowed_by", "outcome", "duration_ms"],
  "plugin.refused@1": ["method", "method_class", "effect", "account", "consumer", "allowed_by", "outcome", "duration_ms"],
  "account.signed_in@1": ["account", "state"],
  "account.signed_out@1": ["account", "state"],
  "account.needs_sign_in@1": ["account", "state"]
};
function matchesJsonType(value, expected) {
  switch (expected) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "array":
      return Array.isArray(value);
    case "object":
      return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
function escapePointer(segment) {
  return segment.replaceAll("~", "~0").replaceAll("/", "~1");
}
function validateDeclaredFields(data, declared, problems) {
  const required = REQUIRED_FIELDS[declared.type] ?? [];
  for (const fieldName of required) {
    if (!Object.hasOwn(data, fieldName) || data[fieldName] === void 0) {
      problems.push(`data.${fieldName}: is missing, and ${declared.type} requires it`);
    }
  }
  const byPointer = /* @__PURE__ */ new Map();
  const hasChildren = /* @__PURE__ */ new Set();
  for (const field of declared.fields) {
    byPointer.set(field.pointer, field);
    const parts = field.pointer.slice(1).split("/");
    let prefix = "";
    hasChildren.add("");
    for (let i = 0; i < parts.length - 1; i += 1) {
      prefix += `/${parts[i]}`;
      hasChildren.add(prefix);
    }
  }
  function walk(node, pointer, dotPath) {
    if (pointer !== "") {
      const field = byPointer.get(pointer);
      if (field === void 0) {
        if (!hasChildren.has(pointer)) {
          problems.push(`${dotPath}: is not declared in ${declared.type}`);
          return;
        }
        if (typeof node !== "object" || node === null || Array.isArray(node)) {
          problems.push(`${dotPath}: must be an object`);
          return;
        }
      } else {
        const isRequired = (REQUIRED_FIELDS[declared.type] ?? []).includes(pointer.slice(1));
        if (node === null && !isRequired && (!hasChildren.has(pointer) || field.type === "object")) return;
        if (!matchesJsonType(node, field.type)) {
          problems.push(`${dotPath}: must be ${field.type}`);
          return;
        }
        if (field.type === "string" && typeof node === "string") {
          if (field.enum !== void 0 && !field.enum.includes(node)) {
            problems.push(`${dotPath}: must be one of ${field.enum.join(", ")}`);
            return;
          }
          if (field.pattern !== void 0) {
            try {
              if (!new RegExp(field.pattern, "u").test(node)) {
                problems.push(`${dotPath}: does not match pattern ${field.pattern}`);
                return;
              }
            } catch {
              problems.push(`${dotPath}: field declares an invalid pattern`);
              return;
            }
          }
        }
        if (!hasChildren.has(pointer) || field.type !== "object") return;
      }
    }
    if (typeof node === "object" && node !== null && !Array.isArray(node)) {
      for (const [key, val] of Object.entries(node)) {
        walk(val, `${pointer}/${escapePointer(key)}`, `${dotPath}.${key}`);
      }
    }
  }
  walk(data, "", "data");
}
function secretProblems(event) {
  const problems = [];
  const check = (value, where) => {
    let text2;
    try {
      text2 = JSON.stringify(value);
    } catch {
      problems.push(`${where}: is not JSON`);
      return;
    }
    const kind = secretKinds(text2)[0];
    if (kind !== void 0) problems.push(`${where}: holds a ${kind}, and a secret is never captured`);
  };
  const scanObjectKeys = (node, where) => {
    if (typeof node !== "object" || node === null) return;
    if (Array.isArray(node)) {
      node.forEach((item, index) => scanObjectKeys(item, `${where}[${index}]`));
      return;
    }
    for (const [key, val] of Object.entries(node)) {
      if (SECRET_NAME.test(key)) problems.push(`${where}.${key}: the field name is secret-shaped`);
      scanObjectKeys(val, `${where}.${key}`);
    }
  };
  scanObjectKeys(event.data, "data");
  check(event.data, "data");
  check(event.id, "id");
  check(event.source, "source");
  if (event.subjects !== void 0) {
    for (const [kind, value] of Object.entries(event.subjects)) {
      if (value !== void 0) check(value, `subjects.${kind}`);
    }
  }
  return problems;
}
function validateEvent(event, catalogue = CONTRACT_CATALOGUES) {
  const envelope2 = TELEMETRY_EVENT_SCHEMA.check(event);
  if (!envelope2.ok) return envelope2;
  const parsed = envelope2.value;
  const problems = [];
  const declared = catalogueEvent(catalogue, parsed.type);
  if (declared === void 0) {
    return { ok: false, problems: [`type: "${parsed.type}" is not in the catalogue`] };
  }
  if (declared.type === "audit.record@1") {
    const audit = validateAuditRecord(parsed.data);
    if (!audit.ok) problems.push(`data.${audit.field}: ${audit.message}`);
  } else if (declared.type === "cost.line@2") {
    const cost = validateCostLine(parsed.data);
    if (!cost.ok) problems.push(`data.${cost.field}: ${cost.message}`);
  } else {
    validateDeclaredFields(parsed.data, declared, problems);
  }
  problems.push(...secretProblems(parsed));
  return problems.length === 0 ? { ok: true, value: parsed } : { ok: false, problems };
}

// src/telemetry/envelope.ts
function text(value, where) {
  if (typeof value !== "string" || value.trim() === "") throw new TypeError(`telemetry: ${where} is not a non-empty string`);
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new TypeError(`telemetry: ${where} carries a control character`);
  return value;
}
function sourceString(source) {
  if (typeof source !== "object" || source === null) throw new TypeError("telemetry: source names the component and version");
  const component = encodeURIComponent(text(source.component, "source.component"));
  const version = encodeURIComponent(text(source.version, "source.version"));
  if (source.deployment !== void 0 && source.deployment.trim() !== "") {
    return `plugin://${component}/${version}/${encodeURIComponent(text(source.deployment, "source.deployment"))}`;
  }
  return `plugin://${component}/${version}`;
}
function eventTime(value) {
  if (value === void 0) return (/* @__PURE__ */ new Date()).toISOString();
  if (typeof value === "string") {
    if (!isEventTime(value)) throw new TypeError(`telemetry: time "${value}" is not an RFC 3339 instant`);
    return value;
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError("telemetry: time is not a date");
  return date.toISOString();
}
function cleanSubjects(subjects) {
  if (subjects === void 0) return void 0;
  const allowed = new Set(SUBJECT_KINDS);
  const out = {};
  let count = 0;
  for (const [key, value] of Object.entries(subjects)) {
    if (!allowed.has(key)) throw new TypeError(`telemetry: subjects.${key} is not a valid subject kind`);
    if (value === void 0) continue;
    out[key] = text(value, `subjects.${key}`);
    count += 1;
  }
  return count === 0 ? void 0 : out;
}
function createEvent(input) {
  const catalogue = input.catalogue ?? CONTRACT_CATALOGUES;
  const fullType = input.type.includes("@") ? input.type : eventType(input.type, input.version ?? 1);
  const declared = catalogueEvent(catalogue, fullType);
  if (declared === void 0) throw new TypeError(`telemetry: ${fullType} is not in the catalogue`);
  if (typeof input.fields !== "object" || input.fields === null || Array.isArray(input.fields)) {
    throw new TypeError(`telemetry: ${fullType} fields is not an object`);
  }
  if (input.traceparent !== void 0 && !isTraceparent(input.traceparent)) {
    throw new TypeError("telemetry: traceparent is not a W3C traceparent");
  }
  if (input.tracestate !== void 0) {
    if (input.traceparent === void 0) throw new TypeError("telemetry: tracestate requires traceparent");
    if (!isTracestate(input.tracestate)) throw new TypeError("telemetry: tracestate is not a valid W3C tracestate");
  }
  const data = {};
  for (const [key, value] of Object.entries(input.fields)) {
    if (value !== void 0) data[key] = value;
  }
  const subjects = cleanSubjects(input.subjects);
  const event = {
    specversion: "1.0",
    id: input.id === void 0 ? randomUUID() : text(input.id, "id"),
    time: eventTime(input.time),
    type: declared.type,
    source: sourceString(input.source),
    ...subjects === void 0 ? {} : { subjects },
    ...input.traceparent === void 0 ? {} : { traceparent: input.traceparent },
    ...input.tracestate === void 0 ? {} : { tracestate: input.tracestate },
    ...input.content === void 0 ? {} : { content: input.content },
    data
  };
  const checked = validateEvent(event, catalogue);
  if (!checked.ok) throw new TypeError(`telemetry: ${declared.type} is not valid:
- ${checked.problems.join("\n- ")}`);
  return checked.value;
}

// src/telemetry/log.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import { closeSync, existsSync, fchmodSync, fstatSync, fsyncSync, ftruncateSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { dirname, resolve } from "node:path";
var DEFAULT_SPOOL_MAX_BYTES = 256 * 1024 * 1024;
function syncDirectory(directory) {
  let fd;
  try {
    fd = openSync(directory, "r");
    fsyncSync(fd);
  } catch {
  } finally {
    if (fd !== void 0) {
      try {
        closeSync(fd);
      } catch {
      }
    }
  }
}
function repairTornTail(path) {
  let fd;
  try {
    fd = openSync(path, "r+");
  } catch {
    return;
  }
  try {
    const size = fstatSync(fd).size;
    if (size === 0) return;
    const last = Buffer.alloc(1);
    readSync(fd, last, 0, 1, size - 1);
    if (last[0] === 10) return;
    let end = size;
    let truncate = 0;
    while (end > 0) {
      const start = Math.max(0, end - 64 * 1024);
      const chunk = Buffer.alloc(end - start);
      readSync(fd, chunk, 0, chunk.length, start);
      const found = chunk.lastIndexOf(10);
      if (found !== -1) {
        truncate = start + found + 1;
        break;
      }
      end = start;
    }
    ftruncateSync(fd, truncate);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
function createEventLog(options) {
  if (typeof options?.path !== "string" || options.path.trim() === "") throw new TypeError("telemetry: the event log needs a path");
  const path = resolve(options.path);
  const catalogue = options.catalogue ?? CONTRACT_CATALOGUES;
  const chains = /* @__PURE__ */ new Map();
  let chainsLoaded = false;
  function readAll() {
    try {
      const text2 = readFileSync(path, "utf8");
      const lines = text2.split("\n");
      if (lines.at(-1) === "") lines.pop();
      const events = [];
      for (const line of lines) {
        if (line === "") continue;
        try {
          const value = JSON.parse(line);
          const checked = validateEvent(value, catalogue);
          if (checked.ok) events.push(checked.value);
        } catch {
        }
      }
      return events;
    } catch {
      return [];
    }
  }
  function loadChains() {
    if (chainsLoaded) return;
    chainsLoaded = true;
    for (const event of readAll()) {
      if (event.type !== "audit.record@1") continue;
      const row = event.data;
      const tip = chains.get(row.chain);
      if (tip === void 0 || row.seq > tip.seq) {
        chains.set(row.chain, { seq: row.seq, hash: row.hash });
      }
    }
  }
  function resolveMaxBytes() {
    if (typeof options.maxBytes === "number" && Number.isFinite(options.maxBytes) && options.maxBytes > 0) {
      return Math.floor(options.maxBytes);
    }
    const raw = process.env["TELEMETRY_SPOOL_MAX_BYTES"];
    if (raw !== void 0 && raw.trim() !== "") {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed);
    }
    return DEFAULT_SPOOL_MAX_BYTES;
  }
  function isProtected(type) {
    return type === "audit.record@1" || type === "cost.line@2";
  }
  function isSpoolDroppedEvent(event) {
    return event.type === "telemetry.dropped@1" && event.data["reason"] === "spool_max_bytes";
  }
  function droppedLineFor(source, count) {
    const candidate = {
      specversion: "1.0",
      id: randomUUID2(),
      time: (/* @__PURE__ */ new Date()).toISOString(),
      type: "telemetry.dropped@1",
      source,
      data: { count, reason: "spool_max_bytes" }
    };
    const checked = validateEvent(candidate, catalogue);
    if (!checked.ok) return void 0;
    const line = `${JSON.stringify(checked.value)}
`;
    return { line, bytes: Buffer.byteLength(line, "utf8") };
  }
  function writeAtomic(lines) {
    const tmpPath = `${path}.tmp.${process.pid}.${randomUUID2()}`;
    let fd;
    try {
      const existed = existsSync(path);
      fd = openSync(tmpPath, "w", 384);
      try {
        fchmodSync(fd, 384);
      } catch {
      }
      const bytes = Buffer.from(lines.join(""), "utf8");
      let offset = 0;
      while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset);
      fsyncSync(fd);
      closeSync(fd);
      fd = void 0;
      renameSync(tmpPath, path);
      if (!existed) syncDirectory(dirname(path));
      return true;
    } catch {
      if (fd !== void 0) {
        try {
          closeSync(fd);
        } catch {
        }
      }
      try {
        rmSync(tmpPath, { force: true });
      } catch {
      }
      return false;
    }
  }
  function appendLineDirect(line) {
    const created = !existsSync(path);
    const fd = openSync(path, "a", 384);
    try {
      try {
        fchmodSync(fd, 384);
      } catch {
      }
      const bytes = Buffer.from(line, "utf8");
      let offset = 0;
      while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (created) syncDirectory(dirname(path));
    return true;
  }
  function writeBounded(event, line) {
    try {
      mkdirSync(dirname(path), { recursive: true, mode: 448 });
      repairTornTail(path);
      const maxBytes = resolveMaxBytes();
      const lineBytes = Buffer.byteLength(line, "utf8");
      const currentSize = existsSync(path) ? statSync(path).size : 0;
      if (currentSize + lineBytes <= maxBytes) {
        return appendLineDirect(line);
      }
      const existing = readAll();
      const entries = [];
      let priorDropped = 0;
      for (const item of existing) {
        if (isSpoolDroppedEvent(item)) {
          const prevCount = typeof item.data["count"] === "number" && Number.isFinite(item.data["count"]) ? item.data["count"] : 1;
          priorDropped += prevCount;
          continue;
        }
        const itemLine = `${JSON.stringify(item)}
`;
        entries.push({ index: entries.length, event: item, line: itemLine, bytes: Buffer.byteLength(itemLine, "utf8") });
      }
      const protectedEntries = entries.filter((item) => isProtected(item.event.type));
      const evictableEntries = entries.filter((item) => !isProtected(item.event.type));
      const protectedBytes = protectedEntries.reduce((sum, item) => sum + item.bytes, 0);
      const newIsProtected = isProtected(event.type);
      let keepNew = newIsProtected;
      let newlyDropped = 0;
      if (!newIsProtected) {
        const minMarker = droppedLineFor(event.source, priorDropped + evictableEntries.length + 1);
        const minMarkerBytes = minMarker?.bytes ?? 0;
        if (protectedBytes + lineBytes + minMarkerBytes <= maxBytes || protectedBytes + lineBytes <= maxBytes) {
          keepNew = true;
        } else {
          keepNew = false;
          newlyDropped += 1;
        }
      }
      const keptEvictable = [...evictableEntries];
      let evictableBytes = keptEvictable.reduce((sum, item) => sum + item.bytes, 0);
      const newBytes = keepNew ? lineBytes : 0;
      while (keptEvictable.length > 0) {
        const totalDropped2 = priorDropped + newlyDropped;
        const marker2 = totalDropped2 > 0 ? droppedLineFor(event.source, totalDropped2) : void 0;
        const markerBytes = marker2?.bytes ?? 0;
        if (protectedBytes + evictableBytes + newBytes + markerBytes <= maxBytes) break;
        const oldest = keptEvictable.shift();
        evictableBytes -= oldest.bytes;
        newlyDropped += 1;
      }
      let totalDropped = priorDropped + newlyDropped;
      let marker = totalDropped > 0 ? droppedLineFor(event.source, totalDropped) : void 0;
      if (!newIsProtected && keepNew && marker !== void 0 && protectedBytes + evictableBytes + newBytes + marker.bytes > maxBytes) {
        if (keptEvictable.length === 0) {
          keepNew = false;
          newlyDropped += 1;
          totalDropped = priorDropped + newlyDropped;
          marker = droppedLineFor(event.source, totalDropped);
        }
      }
      const keptSet = new Set(keptEvictable.map((item) => item.index));
      const outLines = [];
      for (const item of entries) {
        if (isProtected(item.event.type) || keptSet.has(item.index)) {
          outLines.push(item.line);
        }
      }
      if (keepNew) outLines.push(line);
      if (marker !== void 0) {
        const currentTotal = outLines.reduce((sum, item) => sum + Buffer.byteLength(item, "utf8"), 0);
        if (currentTotal + marker.bytes <= maxBytes || newIsProtected) {
          if (currentTotal + marker.bytes <= maxBytes) outLines.push(marker.line);
        }
      }
      return writeAtomic(outLines);
    } catch {
      return false;
    }
  }
  return {
    path,
    checkWritable() {
      try {
        mkdirSync(dirname(path), { recursive: true, mode: 448 });
        const fd = openSync(path, "a", 384);
        closeSync(fd);
        return true;
      } catch {
        return false;
      }
    },
    append(event) {
      let checked;
      try {
        checked = validateEvent(event, catalogue);
      } catch {
        return { ok: false, reason: "invalid", problems: ["the event could not be read"] };
      }
      if (!checked.ok) return { ok: false, reason: "invalid", problems: checked.problems };
      let line;
      try {
        line = `${JSON.stringify(checked.value)}
`;
      } catch {
        return { ok: false, reason: "invalid", problems: ["the event is not JSON"] };
      }
      if (!writeBounded(checked.value, line)) return { ok: false, reason: "unavailable" };
      if (checked.value.type === "audit.record@1") {
        loadChains();
        const row = checked.value.data;
        chains.set(row.chain, { seq: row.seq, hash: row.hash });
      }
      return { ok: true, id: checked.value.id };
    },
    appendAudit(input) {
      loadChains();
      const tip = chains.get(input.record.chain);
      const seq = tip === void 0 ? 1 : tip.seq + 1;
      const prevHash = tip === void 0 ? GENESIS_PREV_HASH : tip.hash;
      let sealed;
      let event;
      try {
        sealed = sealAuditRecord({ ...input.record, seq, prev_hash: prevHash });
        event = createEvent({
          type: "audit.record@1",
          source: input.source,
          ...input.subjects === void 0 ? {} : { subjects: input.subjects },
          ...input.traceparent === void 0 ? {} : { traceparent: input.traceparent },
          ...input.tracestate === void 0 ? {} : { tracestate: input.tracestate },
          ...input.content === void 0 ? {} : { content: input.content },
          id: input.id ?? randomUUID2(),
          time: sealed.at,
          fields: sealed,
          catalogue
        });
      } catch (error) {
        return { ok: false, reason: "invalid", problems: [error instanceof Error ? error.message : String(error)] };
      }
      let line;
      try {
        line = `${JSON.stringify(event)}
`;
      } catch {
        return { ok: false, reason: "invalid", problems: ["the audit event is not JSON"] };
      }
      if (!writeBounded(event, line)) return { ok: false, reason: "unavailable" };
      chains.set(sealed.chain, { seq: sealed.seq, hash: sealed.hash });
      return { ok: true, id: event.id, record: sealed };
    },
    read: readAll
  };
}

// src/telemetry/otlp.ts
var SUBJECT_SET = new Set(SUBJECT_KINDS);
var NAME_DOT_V = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+\.v[0-9]+$/;
function attributeMap(attributes) {
  const map = /* @__PURE__ */ new Map();
  for (const attribute of attributes ?? []) {
    if (!map.has(attribute.key)) map.set(attribute.key, attribute.value);
  }
  return map;
}
function textOf(attributes, key) {
  const value = attributes.get(key);
  return value !== void 0 && "stringValue" in value ? value.stringValue : void 0;
}
function anyValueToJson(value) {
  if ("stringValue" in value) return value.stringValue;
  if ("boolValue" in value) return value.boolValue;
  if ("doubleValue" in value) return value.doubleValue;
  if ("intValue" in value) {
    const parsed = Number(value.intValue);
    return Number.isSafeInteger(parsed) ? parsed : value.intValue;
  }
  if ("bytesValue" in value) return value.bytesValue;
  if ("arrayValue" in value) return value.arrayValue.values.map(anyValueToJson);
  if ("kvlistValue" in value) {
    const record2 = {};
    for (const entry of value.kvlistValue.values) record2[entry.key] = anyValueToJson(entry.value);
    return record2;
  }
  return null;
}
function legacyShape(record2) {
  const attributes = attributeMap(record2.attributes);
  const keys = [...attributes.keys()];
  const eventName = record2.eventName ?? "";
  const cloudEventsType = textOf(attributes, "cloudevents.type");
  const bareType = textOf(attributes, "type");
  const eventNameAttr = textOf(attributes, "event.name");
  const hasCloudEvents = keys.some((key) => key.startsWith("cloudevents."));
  const hasEventDot = keys.some((key) => key.startsWith("event.") && key !== "event.name" && key !== "event.domain");
  if (hasEventDot && !hasCloudEvents) return "event-dot";
  if (eventName === "" && bareType !== void 0) return "no-event-name";
  for (const candidate of [eventName, cloudEventsType, eventNameAttr, bareType]) {
    if (candidate !== void 0 && NAME_DOT_V.test(candidate)) return "type-dot-v";
  }
  const bodyStr = record2.body !== void 0 && "stringValue" in record2.body ? record2.body.stringValue : void 0;
  if (cloudEventsType !== void 0 && bodyStr === cloudEventsType) return "body-is-type";
  if (keys.includes("specversion") && !hasCloudEvents) return "bare-attributes";
  return void 0;
}
function toOtlpLogRecord(event) {
  if (event.specversion !== "1.0") throw new TypeError(`telemetry: specversion "${String(event.specversion)}" is not "1.0"`);
  for (const field of ["id", "source", "type", "time"]) {
    if (typeof event[field] !== "string" || event[field] === "") throw new TypeError(`telemetry: missing ${field}`);
  }
  if (!isEventType(event.type)) throw new TypeError(`telemetry: "${event.type}" is not <name>@<version>`);
  const timeUnixNano = parseTimeToUnixNano(event.time);
  if (timeUnixNano < 0n) throw new TypeError(`telemetry: time "${event.time}" is before the Unix epoch`);
  const trace = event.traceparent === void 0 ? void 0 : parseTraceparent(event.traceparent);
  if (event.tracestate !== void 0) {
    if (trace === void 0) throw new TypeError("telemetry: tracestate cannot be sent without traceparent");
    if (!isTracestate(event.tracestate)) throw new TypeError("telemetry: tracestate is invalid");
  }
  const attributes = [
    { key: "cloudevents.specversion", value: { stringValue: "1.0" } },
    { key: "cloudevents.id", value: { stringValue: event.id } },
    { key: "cloudevents.source", value: { stringValue: event.source } },
    { key: "cloudevents.type", value: { stringValue: event.type } },
    { key: "cloudevents.time", value: { stringValue: event.time } }
  ];
  if (trace !== void 0) {
    attributes.push({ key: "traceparent", value: { stringValue: trace.traceparent } });
    if (event.tracestate !== void 0) attributes.push({ key: "tracestate", value: { stringValue: event.tracestate } });
  }
  if (event.subjects !== void 0) {
    for (const [kind, value] of Object.entries(event.subjects)) {
      if (!SUBJECT_SET.has(kind)) throw new TypeError(`telemetry: "${kind}" is not a plain subject kind`);
      if (value === void 0) continue;
      if (typeof value !== "string" || value === "") throw new TypeError(`telemetry: subjects.${kind} must be non-empty`);
      attributes.push({ key: kind, value: { stringValue: value } });
    }
  }
  if (event.content !== void 0) {
    if (event.content !== "none" && event.content !== "metadata" && event.content !== "content") {
      throw new TypeError(`telemetry: "${String(event.content)}" is not a valid telemetry.content level`);
    }
    attributes.push({ key: "telemetry.content", value: { stringValue: event.content } });
  }
  return {
    timeUnixNano: timeUnixNano.toString(),
    eventName: event.type,
    body: { stringValue: canonicalJson(event.data) },
    attributes,
    ...trace === void 0 ? {} : { traceId: trace.traceId, spanId: trace.spanId, flags: trace.flags }
  };
}
function fromOtlpLogRecord(record2) {
  const shape = legacyShape(record2);
  if (shape !== void 0) throw new TypeError(`telemetry: LEGACY_ENCODING (${shape})`);
  if (!record2.timeUnixNano) throw new TypeError("telemetry: MISSING_ATTRIBUTE timeUnixNano");
  if (!record2.eventName) throw new TypeError("telemetry: MISSING_ATTRIBUTE eventName");
  const attributes = attributeMap(record2.attributes);
  for (const key of ["cloudevents.specversion", "cloudevents.id", "cloudevents.source", "cloudevents.type", "cloudevents.time"]) {
    if (textOf(attributes, key) === void 0) throw new TypeError(`telemetry: MISSING_ATTRIBUTE ${key}`);
  }
  if (textOf(attributes, "cloudevents.specversion") !== "1.0") throw new TypeError("telemetry: BAD_TYPE cloudevents.specversion");
  if (textOf(attributes, "cloudevents.type") !== record2.eventName) throw new TypeError("telemetry: BAD_TYPE cloudevents.type");
  if (!isEventType(record2.eventName)) throw new TypeError("telemetry: BAD_TYPE eventName");
  const timeText = textOf(attributes, "cloudevents.time");
  const exact = parseTimeToUnixNano(timeText);
  if (!isUnixNanoText(record2.timeUnixNano) || BigInt(record2.timeUnixNano) !== exact) throw new TypeError("telemetry: BAD_TIME timeUnixNano");
  if (record2.body === void 0 || !("stringValue" in record2.body)) throw new TypeError("telemetry: BAD_BODY body");
  const data = parseJson(record2.body.stringValue);
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new TypeError("telemetry: BAD_BODY body");
  const traceparent = textOf(attributes, "traceparent");
  if (traceparent !== void 0) {
    const trace = parseTraceparent(traceparent);
    if (record2.traceId !== void 0 && record2.traceId !== trace.traceId) throw new TypeError("telemetry: BAD_TYPE traceId");
    if (record2.spanId !== void 0 && record2.spanId !== trace.spanId) throw new TypeError("telemetry: BAD_TYPE spanId");
  } else if (attributes.has("traceparent")) {
    throw new TypeError("telemetry: BAD_TYPE traceparent");
  }
  const tracestate = textOf(attributes, "tracestate");
  if (attributes.has("tracestate")) {
    if (tracestate === void 0 || !isTracestate(tracestate) || traceparent === void 0) throw new TypeError("telemetry: BAD_TYPE tracestate");
  }
  const allAttributes = {};
  for (const [key, value] of attributes) allAttributes[key] = anyValueToJson(value);
  const subjects = {};
  let hasSubjects = false;
  for (const kind of SUBJECT_KINDS) {
    if (!attributes.has(kind)) continue;
    const val = textOf(attributes, kind);
    if (val === void 0 || val === "") throw new TypeError(`telemetry: BAD_TYPE ${kind}`);
    subjects[kind] = val;
    hasSubjects = true;
  }
  let content;
  if (attributes.has("telemetry.content")) {
    const rawContent = textOf(attributes, "telemetry.content");
    if (rawContent !== "none" && rawContent !== "metadata" && rawContent !== "content") {
      throw new TypeError("telemetry: BAD_TYPE telemetry.content");
    }
    content = rawContent;
  }
  return {
    event: {
      specversion: "1.0",
      id: textOf(attributes, "cloudevents.id"),
      source: textOf(attributes, "cloudevents.source"),
      type: record2.eventName,
      time: timeText,
      ...traceparent === void 0 ? {} : { traceparent },
      ...tracestate === void 0 ? {} : { tracestate },
      ...hasSubjects ? { subjects } : {},
      ...content === void 0 ? {} : { content },
      data
    },
    attributes: allAttributes
  };
}
function toOtlpExportRequest(events, resource) {
  return {
    resourceLogs: [
      {
        resource: {
          attributes: [{ key: "service.name", value: { stringValue: resource.serviceName } }]
        },
        scopeLogs: [
          {
            ...resource.scopeName !== void 0 ? {
              scope: {
                name: resource.scopeName,
                ...resource.scopeVersion !== void 0 ? { version: resource.scopeVersion } : {}
              }
            } : {},
            logRecords: events.map(toOtlpLogRecord)
          }
        ]
      }
    ]
  };
}
function logRecords(request) {
  const records = [];
  for (const resourceLog of request.resourceLogs) {
    for (const scopeLog of resourceLog.scopeLogs) records.push(...scopeLog.logRecords);
  }
  return records;
}

export {
  canonicalJson,
  parseJson,
  isEventTime,
  parseTimeToUnixNano,
  unixNanoToTime,
  isUnixNanoText,
  GENESIS_PREV_HASH,
  AUDIT_RECORD_SCHEMA,
  auditHashInput,
  computeAuditHash,
  sealAuditRecord,
  validateAuditRecord,
  verifyAuditChain,
  COST_LINE_FIELDS,
  COST_LINE_SCHEMA,
  validateCostLine,
  CONTRACT_RULES,
  normaliseScrubKey,
  isCorrelationKey,
  isDeniedKey,
  isRawIdValue,
  scrubRecordValue,
  isIdentifierShaped,
  reduceUnknownBody,
  validateCollectorAddress,
  TELEMETRY_FIELD_CLASSES,
  TELEMETRY_FIELD_TYPES,
  EVENT_STAGES,
  CONTENT_LEVELS,
  PLUGIN_EVENT_TYPES,
  EVENT_TYPE_PATTERN,
  eventType,
  isEventType,
  parseEventType,
  catalogueEvents,
  catalogueEvent,
  BRICK_CATALOGUE_SCHEMA,
  validateBrickCatalogue,
  PLUGIN_CATALOGUE,
  ACCOUNT_CATALOGUE,
  CORE_CATALOGUE,
  TELEMETRY_CATALOGUE,
  CONTRACT_CATALOGUES,
  TELEMETRY_EVENT_SCHEMA,
  validateEvent,
  createEvent,
  DEFAULT_SPOOL_MAX_BYTES,
  createEventLog,
  attributeMap,
  textOf,
  legacyShape,
  toOtlpLogRecord,
  fromOtlpLogRecord,
  toOtlpExportRequest,
  logRecords
};
