// @we-the-rebel-alliance/plugin-contract 0.8.4. Built by scripts/build.mjs; do not edit.
import {
  DECLINED_NEXT_STEP,
  FRICTION_NUDGE_CODES,
  PLAN_MAX_BYTES,
  PRIOR_DIRECT_OPERATION_ID,
  RegisterError,
  attachInputProblem,
  authorizeHostExecution,
  bindingContextProblem,
  checkHostMeasurementAvailable,
  confirmationRule,
  declined,
  digestValue,
  effectsForMethod,
  hostPrincipalBinding,
  immutableHostInput,
  inputProblemOf,
  isNothingWritten,
  measureHostExecution,
  openExecutionJournal,
  openUnavailableExecutionJournal,
  permissionRefusal,
  privateEchoInOutput,
  reasonOf,
  refusal,
  refusalOf,
  refuse,
  withFrictionNudge,
  writeOnlyInputValues
} from "./chunks/chunk-ZEKX7M3X.js";
import {
  parseHostCostCeiling,
  spendCostSummary
} from "./chunks/chunk-H2FKL4QB.js";
import {
  BUS_EVENTS,
  assertPluginName,
  busEvents,
  checkBusData,
  holdsSecret,
  serialise
} from "./chunks/chunk-WPYB3MRD.js";
import {
  verifyGrantProof
} from "./chunks/chunk-YY7HMINI.js";
import "./chunks/chunk-VQQMBJLM.js";
import "./chunks/chunk-XKOAA2UF.js";
import "./chunks/chunk-5E4HDGAO.js";
import {
  RECONCILIATION_NEXT,
  shortfallOf
} from "./chunks/chunk-GDK5LUBN.js";
import "./chunks/chunk-GROS6JRZ.js";
import {
  SHORTFALL_FIXES,
  accountProblem,
  accountsOf,
  applyAccess,
  assertHost,
  createQuietSurface,
  defaultEventLogPath,
  defaultExecutionPath,
  evaluate,
  hostTestStatus,
  isMutatingMethod,
  methodAction,
  missingHostApis,
  normalizeToolName,
  operationRule,
  redactReason,
  resolveAccount,
  serverOf,
  toolAction,
  unguardedAgents
} from "./chunks/chunk-KLDYWWE6.js";
import {
  createEvent,
  createEventLog
} from "./chunks/chunk-2HYOMBZT.js";
import {
  MANIFEST_SCHEMA,
  operationIdFieldBounds,
  operationIdFieldSchemaProblem
} from "./chunks/chunk-V3T7KZXA.js";
import "./chunks/chunk-6IW6MCE7.js";
import "./chunks/chunk-D2G3UR3D.js";
import {
  DEFAULT_ALIAS,
  PROJECT_ROLES,
  connectorToken,
  resolveCredential,
  resourceToken
} from "./chunks/chunk-OEGEIO4J.js";
import {
  continueTraceparent,
  isTraceparent,
  isTracestate,
  startTraceparent
} from "./chunks/chunk-L5LIVR7G.js";
import "./chunks/chunk-APLWWAYC.js";
import "./chunks/chunk-LIVEREO5.js";
import {
  METHOD_CLASSES,
  hostInRange
} from "./chunks/chunk-IGIPZYRA.js";
import {
  SECRET_SCAN_LIMIT,
  boundedSecretKinds,
  secretKinds
} from "./chunks/chunk-C5BCA6AI.js";
import "./chunks/chunk-6KQAGICJ.js";
import {
  canonicalJson,
  exactSchemaEvaluatorSupported,
  jsonSchemaNumberEvaluation,
  jsonSchemaSupportProblems,
  manifestHash,
  problemsOf
} from "./chunks/chunk-CNJQ3PVG.js";
import {
  fromJSONSchema
} from "./chunks/chunk-X56YRRWL.js";
import {
  array,
  literal,
  looseObject,
  strictObject,
  string,
  unknown
} from "./chunks/chunk-2UPJXCU7.js";
import "./chunks/chunk-YDSBVU62.js";

// src/register/register.ts
import { randomUUID as randomUUID4 } from "node:crypto";
import { existsSync } from "node:fs";

// src/register/rpc.ts
import { randomUUID as randomUUID2 } from "node:crypto";

// src/register/assertions.ts
async function rejectPendingAsk(context, call) {
  const list = context.permission.list;
  const reply = context.permission.reply;
  if (list === void 0 || reply === void 0) return;
  try {
    const pending = await list({ sessionID: call.sessionID });
    const ask = pending.find((request) => request.source?.id === call.id);
    if (ask !== void 0) await reply({ sessionID: call.sessionID, requestID: ask.id, decision: "reject", message: "The call was cancelled." });
  } catch {
  }
}
function resourcesFor(entry, account) {
  const operations = entry.item.operations ?? [];
  return operations.length === 0 ? [`${account}:*`] : operations.map((operation) => `${account}:${operation}`);
}
function callEffect(name, entry, account, rules) {
  const action = methodAction(name, entry.name);
  let effect = evaluate(rules, action, "*");
  if (effect === "deny") return "deny";
  for (const resource of resourcesFor(entry, account)) {
    const found = evaluate(rules, action, resource);
    if (found === "deny") return "deny";
    if (found === "ask") effect = "ask";
  }
  return effect;
}
var SUMMARY_KEYS = 24;
var SUMMARY_TEXT = 600;
var MORE_NAMES_MAX = 20;
var MORE_TEXT_MAX = 300;
var CHANGES_ITEMS_MAX = 10;
var CHANGES_TOTAL_MAX = 2400;
var REACHES_ITEMS_MAX = 20;
var QUESTION_SCAN_BUDGET = 16384;
var INVISIBLE_CHARS = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]+/g;
var PROTOTYPE_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
var DESTINATION_WORDS = /* @__PURE__ */ new Set([
  "to",
  "cc",
  "bcc",
  "recipient",
  "recipients",
  "email",
  "emails",
  "address",
  "phone",
  "user",
  "users",
  "attendees",
  "guests",
  "audience",
  "people",
  "channel",
  "chat",
  "conversation",
  "thread",
  "team",
  "space",
  "workspace",
  "project",
  "owner",
  "org",
  "organization",
  "repo",
  "repository",
  "branch",
  "ref",
  "url",
  "urls",
  "uri",
  "link",
  "permalink",
  "host",
  "domain",
  "domains",
  "site",
  "endpoint",
  "machine",
  "path",
  "paths",
  "file",
  "files",
  "filename",
  "folder",
  "dir",
  "directory",
  "dest",
  "destination",
  "target",
  "account",
  "id",
  "ids"
]);
function stripInvisible(value) {
  return value.replace(INVISIBLE_CHARS, "");
}
function formatCut(text, maxText, where) {
  if (text.length <= maxText) return text;
  let omitted = text.length;
  let marker = "";
  for (let i = 0; i < 4; i += 1) {
    marker = ` \u2026 (${omitted} of ${text.length} chars omitted; ${where}) \u2026 `;
    if (marker.length >= maxText) return `${text.slice(0, Math.max(0, maxText - 1))}\u2026`;
    const nextOmitted = text.length - (maxText - marker.length);
    if (nextOmitted === omitted) break;
    omitted = nextOmitted;
  }
  const available = maxText - marker.length;
  const headLen = Math.ceil(available / 2);
  const tailLen = available - headLen;
  return `${text.slice(0, headLen)}${marker}${tailLen > 0 ? text.slice(-tailLen) : ""}`;
}
function scanBoundedText(text, budget, maxText, where) {
  if (budget.remaining <= 0) return "[not shown]";
  const headTake = Math.min(text.length, SECRET_SCAN_LIMIT);
  if (budget.remaining < headTake) return "[not shown]";
  const headWindow = text.slice(0, headTake);
  budget.remaining = Math.max(0, budget.remaining - headWindow.length);
  if (boundedSecretKinds(headWindow, SECRET_SCAN_LIMIT).length > 0) return "[redacted]";
  if (text.length <= maxText) return text;
  if (text.length > SECRET_SCAN_LIMIT) {
    const tailWindow = text.slice(text.length - SECRET_SCAN_LIMIT);
    if (budget.remaining < tailWindow.length) return "[not shown]";
    budget.remaining = Math.max(0, budget.remaining - tailWindow.length);
    if (boundedSecretKinds(tailWindow, SECRET_SCAN_LIMIT).length > 0) return "[redacted]";
  }
  return formatCut(text, maxText, where);
}
function summaryText(value, budget, where = "full text in call input") {
  const all = stripInvisible(value).replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();
  return scanBoundedText(all, budget, SUMMARY_TEXT, where);
}
var SENSITIVE_KEY = /secret|token|password|credential/i;
function safeKey(key) {
  return stripInvisible(key).replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 64);
}
function isDestinationKey(cleanKey) {
  const words = cleanKey.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const last = words[words.length - 1];
  if (last === void 0) return false;
  if (DESTINATION_WORDS.has(last)) return true;
  if ((last === "name" || last === "names") && words.length >= 2) {
    const prev = words[words.length - 2];
    return prev !== void 0 && DESTINATION_WORDS.has(prev);
  }
  return false;
}
function freeSlot(target, base) {
  if (!Object.hasOwn(target, base)) return base;
  let index = 2;
  while (Object.hasOwn(target, `${base} (${index})`)) index += 1;
  return `${base} (${index})`;
}
function orderEntries(entries) {
  const accounts = [];
  const primary = [];
  const secondary = [];
  for (const [raw, value] of entries) {
    if (PROTOTYPE_KEYS.has(raw) || value === void 0) continue;
    const clean = safeKey(raw);
    if (PROTOTYPE_KEYS.has(clean)) continue;
    const entry = { raw, clean, value };
    if (clean === "account") accounts.push(entry);
    else if (clean !== "" && isDestinationKey(clean)) primary.push(entry);
    else secondary.push(entry);
  }
  return [...accounts, ...primary, ...secondary];
}
function formatMore(names) {
  const prefix = `and ${names.length} more`;
  const shown = [];
  let length = prefix.length + 2;
  let unlisted = false;
  let clipped = false;
  for (const name of names) {
    if (shown.length >= MORE_NAMES_MAX) {
      unlisted = true;
      break;
    }
    const sep = shown.length === 0 ? 0 : 2;
    if (shown.length > 0 && length + sep + name.length + 3 > MORE_TEXT_MAX) {
      unlisted = true;
      break;
    }
    if (shown.length === 0 && length + name.length > MORE_TEXT_MAX) {
      const cut = `${name.slice(0, Math.max(1, MORE_TEXT_MAX - length - 1))}\u2026`;
      shown.push(cut);
      clipped = true;
      break;
    }
    shown.push(name);
    length += sep + name.length;
  }
  const suffix = unlisted && !clipped ? ", \u2026" : "";
  return `${prefix}: ${shown.join(", ")}${suffix}`;
}
function sanitizeNested(value, depth, budget, where) {
  if (typeof value === "string") return summaryText(value, budget, where);
  if (typeof value === "number") return Number.isFinite(value) ? value : "[redacted]";
  if (typeof value === "boolean" || value === null) return value;
  if (depth >= 3) return "[bounded]";
  if (Array.isArray(value)) {
    const kept = value.slice(0, 4).map((item) => sanitizeNested(item, depth + 1, budget, where));
    if (value.length > 4) kept.push(`\u2026 and ${value.length - 4} more`);
    return kept;
  }
  if (typeof value === "object" && value !== null) {
    const out = {};
    let count = 0;
    let omitted = 0;
    for (const { clean, value: held } of orderEntries(Object.entries(value))) {
      if (clean === "") continue;
      if (count >= 6) {
        omitted += 1;
        continue;
      }
      const slot = freeSlot(out, clean);
      out[slot] = SENSITIVE_KEY.test(clean) ? "[redacted]" : sanitizeNested(held, depth + 1, budget, where);
      count += 1;
    }
    if (omitted > 0) out["more"] = `and ${omitted} more`;
    return out;
  }
  return "[unbounded]";
}
function summaryValue(value, budget, maxText = SUMMARY_TEXT, where = "full text in call input") {
  const safe = sanitizeNested(value, 0, budget, where);
  if (typeof safe === "string" || typeof safe === "number" || typeof safe === "boolean" || safe === null) return safe;
  try {
    const text = JSON.stringify(safe);
    if (text === void 0) return "[unbounded]";
    return scanBoundedText(text, budget, maxText, where);
  } catch {
    return "[unbounded]";
  }
}
function finalizeArraySummary(kept, budget, maxText, where) {
  try {
    const text = JSON.stringify(kept);
    if (text === void 0) return "[unbounded]";
    return scanBoundedText(text, budget, maxText, where);
  } catch {
    return "[unbounded]";
  }
}
function summarizeChanges(changes, budget) {
  const where = "full text in plan preview";
  const kept = [];
  let total = 0;
  for (let index = 0; index < changes.length; index += 1) {
    if (kept.length >= CHANGES_ITEMS_MAX) break;
    const raw = typeof changes[index] === "string" ? changes[index] : JSON.stringify(changes[index]) ?? String(changes[index]);
    const line = summaryText(raw, budget, where);
    if (kept.length > 0 && total + line.length > CHANGES_TOTAL_MAX) break;
    kept.push(line);
    total += line.length;
  }
  const omitted = changes.length - kept.length;
  if (omitted > 0) kept.push(`\u2026 and ${omitted} more`);
  return finalizeArraySummary(kept, budget, CHANGES_TOTAL_MAX, where);
}
function summarizeReaches(reaches, budget) {
  const where = "full text in plan preview";
  if (!Array.isArray(reaches)) return summaryValue(reaches, budget, CHANGES_TOTAL_MAX, where);
  const kept = reaches.slice(0, REACHES_ITEMS_MAX).map((item) => {
    if (typeof item === "string") return summaryText(item, budget, where);
    const safe = sanitizeNested(item, 1, budget, where);
    return typeof safe === "string" ? safe : JSON.stringify(safe);
  });
  const omitted = reaches.length - kept.length;
  if (omitted > 0) kept.push(`\u2026 and ${omitted} more`);
  return finalizeArraySummary(kept, budget, SECRET_SCAN_LIMIT, where);
}
function permissionInputSummary(input, options = {}) {
  const summary = {};
  const budget = { remaining: QUESTION_SCAN_BUDGET };
  const omittedNames = [];
  const add = (cleanKey, value) => {
    const displayKey = cleanKey === "" ? "field" : cleanKey;
    if (Object.keys(summary).length >= SUMMARY_KEYS) {
      omittedNames.push(displayKey);
      return;
    }
    const slot = freeSlot(summary, displayKey);
    if (cleanKey === "" || SENSITIVE_KEY.test(cleanKey)) {
      summary[slot] = "[redacted]";
      return;
    }
    summary[slot] = summaryValue(value, budget);
  };
  const addReserved = (key, value, where = "full text in plan preview") => {
    if (PROTOTYPE_KEYS.has(key)) return;
    const cleanKey = safeKey(key);
    if (PROTOTYPE_KEYS.has(cleanKey)) return;
    summary[cleanKey === "" ? "field" : cleanKey] = SENSITIVE_KEY.test(cleanKey) ? "[redacted]" : summaryValue(value, budget, SUMMARY_TEXT, where);
  };
  if (options.account !== void 0) add("account", options.account);
  const entries = Object.entries(input).filter(([key]) => !(key === "account" && options.account !== void 0));
  for (const { clean, value } of orderEntries(entries)) {
    add(clean, value);
  }
  if (options.plan !== void 0 && typeof options.plan === "object" && options.plan !== null && !Array.isArray(options.plan)) {
    const plan = options.plan;
    const cost = plan["cost"];
    if (cost !== void 0) addReserved("cost", spendCostSummary(cost) ?? cost);
    const reaches = plan["reaches"];
    const hasReaches = reaches !== void 0 && (!Array.isArray(reaches) || reaches.length > 0);
    if (reaches !== void 0) summary["reaches"] = summarizeReaches(reaches, budget);
    const changes = plan["changes"];
    const hasChanges = Array.isArray(changes) && changes.length > 0;
    if (hasChanges) summary["changes"] = summarizeChanges(changes, budget);
    if (!hasReaches && !hasChanges && plan["output"] !== void 0) addReserved("output", plan["output"]);
  }
  if (omittedNames.length > 0) summary["more"] = formatMore(omittedNames);
  return summary;
}
function safeMetadata(metadata) {
  if (metadata === void 0) return {};
  const copy = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (value === void 0 || key === "required" || key === "input" || key === "__proto__" || key === "constructor" || key === "prototype") continue;
    copy[key] = value;
  }
  return copy;
}
async function gate(context, name, entry, call, account, options) {
  const cancelled = () => new RegisterError(refusal("UNAVAILABLE", "the call was cancelled while its permission ask was pending", "Retry the call."));
  const signal = call.signal;
  if (signal?.aborted) throw cancelled();
  const forced = options.forced === true;
  const baseMetadata = safeMetadata(options.metadata);
  const metadata = forced ? { ...baseMetadata, required: true, input: options.input ?? {} } : options.input !== void 0 ? { ...baseMetadata, input: options.input } : options.metadata === void 0 ? void 0 : baseMetadata;
  const pending = context.permission.assert({
    sessionID: call.sessionID,
    ...call.agent === void 0 ? {} : { agent: call.agent },
    action: methodAction(name, entry.name),
    resources: resourcesFor(entry, account),
    // A forced question never offers a saved answer; a normal tool-door ask saves only this method's account pattern.
    ...options.save && !forced ? { save: [`${account}:*`] } : {},
    ...metadata === void 0 ? {} : { metadata },
    ...options.source === void 0 ? {} : { source: options.source }
  });
  pending.catch(() => void 0);
  if (signal === void 0) {
    await pending;
    return;
  }
  let onAbort;
  try {
    await Promise.race([
      pending,
      new Promise((_, reject) => {
        onAbort = () => reject(cancelled());
        signal.addEventListener("abort", onAbort, { once: true });
      })
    ]);
  } catch (error) {
    if (signal.aborted) await rejectPendingAsk(context, call);
    throw error;
  } finally {
    if (onAbort !== void 0) signal.removeEventListener("abort", onAbort);
  }
}

// src/register/validate.ts
var PLAN_OUTPUT = {
  type: "object",
  properties: {
    planId: { type: "string", minLength: 1 },
    method: { type: "string", minLength: 1 },
    output: {},
    reaches: {
      type: "array",
      maxItems: 20,
      items: {
        type: "object",
        properties: { id: { type: "string", minLength: 1, maxLength: 320 }, label: { type: "string", maxLength: 200 } },
        required: ["id"],
        additionalProperties: false
      }
    },
    changes: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 500 } },
    cost: {},
    trust: { type: "string", enum: ["untrusted"] }
  },
  required: ["planId", "method"],
  additionalProperties: false
};
var COMMIT_INPUT = {
  type: "object",
  properties: { planId: { type: "string", minLength: 1 } },
  required: ["planId"],
  additionalProperties: false
};
var reach = strictObject({ id: string().min(1).max(320), label: string().max(200).optional() });
var planAnswer = looseObject({
  method: string().min(1),
  output: unknown().optional(),
  reaches: array(reach).max(20).optional(),
  changes: array(string().min(1).max(500)).max(20).optional(),
  cost: unknown().optional(),
  trust: literal("untrusted").optional()
});
var commit = strictObject({ planId: string().min(1) });
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function codecOf(schema) {
  try {
    return { ok: true, codec: fromJSONSchema(schema) };
  } catch (error) {
    return { ok: false, problem: error instanceof Error ? error.message : String(error) };
  }
}
function inputSchemaProblems(schema) {
  if (!plain(schema)) return ["the input schema must be an object"];
  if (schema["type"] !== "object") return ['the input schema must have type: "object"'];
  const support = jsonSchemaSupportProblems(schema);
  if (support.length > 0) return support.map((problem) => `the input schema is not a JSON Schema this package can check: ${problem}`);
  const codec = codecOf(schema);
  return codec.ok ? [] : [`the input schema is not a JSON Schema this package can check: ${codec.problem}`];
}
function outputSchemaProblems(schema) {
  if (!plain(schema)) return ["the output schema must be an object"];
  const support = jsonSchemaSupportProblems(schema);
  if (support.length > 0) return support.map((problem) => `the output schema is not a JSON Schema this package can check: ${problem}`);
  const codec = codecOf(schema);
  return codec.ok ? [] : [`the output schema is not a JSON Schema this package can check: ${codec.problem}`];
}
var INVALID_VALUE_ISSUE = {
  code: "invalid_value",
  path: [],
  message: "does not satisfy the schema",
  problem: "the value: does not satisfy the schema"
};
function exactIssueList(issues) {
  return issues.length > 0 ? issues : [INVALID_VALUE_ISSUE];
}
function exactProblem(issues) {
  const list = exactIssueList(issues);
  const first = list[0];
  const pointer = first.path.length === 0 ? "/" : `/${first.path.map((segment) => escapePathSegment(String(segment))).join("/")}`;
  const redacted = Math.max(...list.map((issue) => issue.redactedKeys ?? 0));
  return {
    ok: false,
    problems: list.map((issue) => issue.problem),
    problem: {
      code: first.code,
      path: pointer,
      count: list.length,
      ...redacted > 0 ? { unknownKeyCount: Math.min(UNKNOWN_KEYS_LIMIT, redacted) } : {}
    }
  };
}
function validate(schema, value) {
  const exact = jsonSchemaNumberEvaluation(schema, value);
  if (exact.checked && (exact.issues.length > 0 || !exact.valid)) {
    return { ok: false, problems: exactIssueList(exact.issues).map((issue) => issue.problem) };
  }
  if (exact.checked && exactSchemaEvaluatorSupported(schema)) return { ok: true, value };
  const codec = codecOf(schema);
  if (!codec.ok) return { ok: false, problems: [`the schema is not a JSON Schema this package can check: ${codec.problem}`] };
  const result = codec.codec.safeParse(value);
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, problems: problemsOf(result.error) };
}
var KNOWN_PROBLEM_CODES = /* @__PURE__ */ new Set([
  "invalid_type",
  "too_big",
  "too_small",
  "invalid_format",
  "not_multiple_of",
  "unrecognized_keys",
  "invalid_union",
  "invalid_key",
  "invalid_element",
  "invalid_value",
  "custom"
]);
var UNKNOWN_KEYS_LIMIT = 20;
function escapePathSegment(segment) {
  return segment.replaceAll("~", "~0").replaceAll("/", "~1");
}
function resolvePointer(root, pointer) {
  if (!pointer.startsWith("#/")) return void 0;
  let current = root;
  for (const part of pointer.slice(2).split("/")) {
    if (!plain(current)) return void 0;
    const decoded = part.replaceAll("~1", "/").replaceAll("~0", "~");
    if (!Object.hasOwn(current, decoded)) return void 0;
    current = current[decoded];
  }
  return plain(current) ? current : void 0;
}
function expandSchemas(root, schemas, seen = /* @__PURE__ */ new Set()) {
  const out = [];
  for (const schema of schemas) {
    if (seen.has(schema)) continue;
    seen.add(schema);
    if (typeof schema["$ref"] === "string") {
      const target = resolvePointer(root, schema["$ref"]);
      if (target !== void 0) out.push(...expandSchemas(root, [target], seen));
    }
    let hasComposite = false;
    for (const key of ["allOf", "anyOf", "oneOf"]) {
      const branches = schema[key];
      if (!Array.isArray(branches)) continue;
      hasComposite = true;
      const subSchemas = branches.filter(plain);
      out.push(...expandSchemas(root, subSchemas, seen));
    }
    if (!hasComposite || plain(schema["properties"]) || plain(schema["items"]) || Array.isArray(schema["prefixItems"])) {
      out.push(schema);
    }
  }
  return out;
}
function stepDeclaredProperty(root, current, key) {
  const next = [];
  for (const schema of expandSchemas(root, current)) {
    const props = schema["properties"];
    if (plain(props) && Object.hasOwn(props, key)) {
      const child = props[key];
      if (plain(child)) next.push(child);
    }
  }
  return next;
}
function stepArrayIndex(root, current, index) {
  let matched = false;
  const next = [];
  for (const schema of expandSchemas(root, current)) {
    const isArray = schema["type"] === "array" || Array.isArray(schema["type"]) && schema["type"].includes("array") || plain(schema["items"]) || Array.isArray(schema["prefixItems"]);
    if (!isArray) continue;
    matched = true;
    const prefix = schema["prefixItems"];
    if (Array.isArray(prefix) && index >= 0 && index < prefix.length && plain(prefix[index])) {
      next.push(prefix[index]);
    } else if (plain(schema["items"])) {
      next.push(schema["items"]);
    }
  }
  return { matched, next };
}
function extractInputProblem(schema, issues) {
  let unknownKeyCount = 0;
  const addUnknown = (_raw) => {
    if (unknownKeyCount < UNKNOWN_KEYS_LIMIT) unknownKeyCount += 1;
  };
  let firstPath = "/";
  for (let i = 0; i < issues.length; i += 1) {
    const issue = issues[i];
    const safeSegments = [];
    let current = [schema];
    let stopped = false;
    for (const segment of issue.path) {
      if (typeof segment === "number") {
        const stepped = stepArrayIndex(schema, current, segment);
        if (!stepped.matched) {
          stopped = true;
          break;
        }
        safeSegments.push(String(segment));
        current = stepped.next;
        continue;
      }
      if (typeof segment === "string") {
        const next = stepDeclaredProperty(schema, current, segment);
        if (next.length === 0) {
          addUnknown(segment);
          stopped = true;
          break;
        }
        safeSegments.push(escapePathSegment(segment));
        current = next;
        continue;
      }
      stopped = true;
      break;
    }
    if (!stopped && issue.code === "unrecognized_keys" && "keys" in issue && Array.isArray(issue.keys)) {
      for (const key of issue.keys) {
        if (typeof key === "string") addUnknown(key);
      }
    }
    if (i === 0) {
      firstPath = safeSegments.length === 0 ? "/" : `/${safeSegments.join("/")}`;
    }
  }
  const rawCode = issues[0]?.code ?? "invalid_value";
  const code = KNOWN_PROBLEM_CODES.has(rawCode) ? rawCode : "invalid_value";
  return {
    code,
    path: firstPath,
    count: Math.max(1, issues.length),
    ...unknownKeyCount === 0 ? {} : { unknownKeyCount }
  };
}
function validateWithDetails(schema, value) {
  const exact = jsonSchemaNumberEvaluation(schema, value);
  if (exact.checked && (exact.issues.length > 0 || !exact.valid)) return exactProblem(exact.issues);
  if (exact.checked && exactSchemaEvaluatorSupported(schema)) return { ok: true, value };
  const codec = codecOf(schema);
  if (!codec.ok) {
    return {
      ok: false,
      problems: [`the schema is not a JSON Schema this package can check: ${codec.problem}`],
      problem: { code: "invalid_value", path: "/", count: 1 }
    };
  }
  const result = codec.codec.safeParse(value);
  if (result.success) return { ok: true, value: result.data };
  return {
    ok: false,
    problems: problemsOf(result.error),
    problem: extractInputProblem(schema, result.error.issues)
  };
}
function validatePlanAnswer(value) {
  if (plain(value) && Object.hasOwn(value, "planId")) {
    return { ok: false, problems: ["a plan handler must not answer a planId; the register mints it and adds it to the plan"] };
  }
  const result = planAnswer.safeParse(value);
  return result.success ? { ok: true, value: result.data } : { ok: false, problems: problemsOf(result.error) };
}
function validateCommitInput(value) {
  const result = commit.safeParse(value);
  return result.success ? { ok: true, value: result.data } : { ok: false, problems: problemsOf(result.error), problem: extractInputProblem(COMMIT_INPUT, result.error.issues) };
}
function toolInputSchema(item, handlerInput) {
  if (item.commits !== void 0) return COMMIT_INPUT;
  const base = handlerInput;
  const properties = plain(base["properties"]) ? { ...base["properties"] } : {};
  const required = Array.isArray(base["required"]) ? [...base["required"]] : [];
  const declaresAccount = Object.hasOwn(properties, "account") || required.includes("account");
  if (item.accounts === "optional") {
    if (declaresAccount) throw new Error("register: a method with accounts: optional gets account from the register; remove it from the handler's input schema");
    properties["account"] = { type: "string", description: "The account alias, such as work; omit it when the plugin has one account." };
  } else if (declaresAccount) {
    throw new Error("register: a method with accounts: none cannot take an account; remove account from the handler's input schema");
  }
  const declaresIntent = Object.hasOwn(properties, "intent") || required.includes("intent");
  if (item.intent === true) {
    if (declaresIntent) throw new Error("register: a method with intent: true gets intent from the register; remove it from the handler's input schema");
    properties["intent"] = { type: "string", minLength: 1, maxLength: 200, description: "Short statement of the goal for this escape-hatch call." };
  }
  return { ...base, type: "object", properties, ...required.length === 0 ? {} : { required } };
}

// src/register/handlers.ts
function methodEntries(manifest, handlers) {
  const entries = [];
  for (const [name, item] of Object.entries(manifest.methods)) {
    if (name.startsWith("mcp:")) {
      if (Object.hasOwn(handlers, name)) {
        refuse("OPTIONS_INVALID", `${manifest.plugin.name} declares ${name} as a pass-through MCP method but gives it a handler`, "Leave pass-through MCP tools to the MCP server; register only the plugin's own methods.");
      }
      continue;
    }
    const handler = Object.hasOwn(handlers, name) ? handlers[name] : void 0;
    if (handler === void 0) {
      refuse("UNAVAILABLE", `${manifest.plugin.name}.${name} is declared but has no handler`, `Add the ${name} handler to register's handler table, or remove ${name} from the manifest's methods.`);
    }
    const commit2 = item.plans === true ? Object.entries(manifest.methods).filter(([heldName, held]) => !heldName.startsWith("mcp:") && held.commits === name).map(([heldName]) => heldName) : [];
    if (item.plans === true && commit2.length !== 1) {
      refuse("OPTIONS_INVALID", `${manifest.plugin.name}.${name} is a plan but ${commit2.length === 0 ? "no method commits it" : "more than one method commits it"}`, "Declare exactly one method with commits naming this plan.");
    }
    entries.push({ name, item, handler, ...shapes(manifest.plugin.name, name, item, handler), ...commit2.length === 1 ? { commit: commit2[0] } : {} });
  }
  for (const name of Object.keys(handlers)) {
    if (!Object.hasOwn(manifest.methods, name)) {
      refuse("UNAVAILABLE", `${manifest.plugin.name} has a handler for ${name}, which the manifest does not declare`, `Declare ${name} in the manifest's methods, or remove its handler.`);
    }
  }
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  const previewOwners = /* @__PURE__ */ new Map();
  const commitOwners = /* @__PURE__ */ new Map();
  for (const action of manifest.actions) {
    const preview = byName.get(action.preview);
    const commit2 = byName.get(action.commit);
    if (preview === void 0 || commit2 === void 0) {
      const missing = preview === void 0 ? action.preview : action.commit;
      refuse("OPTIONS_INVALID", `${manifest.plugin.name}.${action.id} references ${missing}, which is not a callable plugin method with a handler`, "Declare the preview and commit methods and give each a handler.");
    }
    if (preview.item.class !== "read" || preview.item.plans !== true) {
      refuse("OPTIONS_INVALID", `${manifest.plugin.name}.${action.id}'s preview ${action.preview} must be a read method with plans: true`, `Declare ${action.preview} as class read with plans: true.`);
    }
    if (commit2.item.commits !== action.preview) {
      refuse("OPTIONS_INVALID", `${manifest.plugin.name}.${action.id}'s commit ${action.commit} must declare commits: "${action.preview}"`, `Declare ${action.commit} with commits naming the action's preview.`);
    }
    if (commit2.item.class === "read") {
      refuse("OPTIONS_INVALID", `${manifest.plugin.name}.${action.id}'s commit ${action.commit} must not be class read`, `Class ${action.commit} by what it does.`);
    }
    if (preview.commit !== action.commit) {
      refuse("OPTIONS_INVALID", `${manifest.plugin.name}.${action.id}'s preview ${action.preview} is committed by ${preview.commit ?? "no method"}, not ${action.commit}`, `Give the preview one commit method, ${action.commit}.`);
    }
    const previewOwner = previewOwners.get(action.preview);
    if (previewOwner !== void 0) {
      refuse("OPTIONS_INVALID", `${manifest.plugin.name}.${action.preview} is the preview of both ${previewOwner} and ${action.id}`, "Give each action its own preview method.");
    }
    previewOwners.set(action.preview, action.id);
    const commitOwner = commitOwners.get(action.commit);
    if (commitOwner !== void 0) {
      refuse("OPTIONS_INVALID", `${manifest.plugin.name}.${action.commit} is the commit of both ${commitOwner} and ${action.id}`, "Give each action its own commit method.");
    }
    commitOwners.set(action.commit, action.id);
  }
  return entries;
}
function shapes(name, method, item, handler) {
  const inputProblems = item.commits === void 0 ? inputSchemaProblems(handler.input) : [];
  if (inputProblems.length > 0) {
    refuse("OPTIONS_INVALID", `${name}.${method}'s input schema is not usable: ${inputProblems.join("; ")}`, "Give the handler a JSON Schema object for its input.");
  }
  if (handler.bindingContext !== void 0 && typeof handler.bindingContext !== "function") {
    const problem = bindingContextProblem(handler.bindingContext);
    if (problem !== void 0) {
      refuse("OPTIONS_INVALID", `${name}.${method}'s bindingContext ${problem}`, "Pass a plain JSON object or a reader function for the direct binding context.");
    }
  }
  if (item.operationIdField !== void 0) {
    const operationIdProblem = operationIdFieldSchemaProblem(handler.input, item.operationIdField);
    if (operationIdProblem !== void 0) {
      refuse(
        "OPTIONS_INVALID",
        `${name}.${method} declares operationIdField "${item.operationIdField}", but ${operationIdProblem}`,
        "Declare an optional bounded non-empty string input property for the operation id field."
      );
    }
  }
  const outputProblems = outputSchemaProblems(handler.output);
  if (outputProblems.length > 0) {
    refuse("OPTIONS_INVALID", `${name}.${method}'s output schema is not usable: ${outputProblems.join("; ")}`, "Give the handler a JSON Schema object for its answer.");
  }
  try {
    return { input: toolInputSchema(item, handler.input), output: item.plans === true ? PLAN_OUTPUT : handler.output };
  } catch (error) {
    refuse("OPTIONS_INVALID", `${name}.${method}: ${error instanceof Error ? error.message : String(error)}`, "Fix the handler's schema.");
  }
}

// src/register/method-allowance.ts
import { AsyncLocalStorage } from "node:async_hooks";
var stripMcp = (operation) => operation.startsWith("mcp:") ? operation.slice("mcp:".length) : operation;
var scopeStorage = new AsyncLocalStorage();
async function runWithMethodAllowance(scope, run) {
  const declaredOperations = /* @__PURE__ */ new Set();
  for (const operation of scope.methodOperations ?? []) {
    declaredOperations.add(normalizeToolName(stripMcp(operation)));
  }
  let fencedOperations;
  if (scope.fencedSourceOperations !== void 0) {
    fencedOperations = /* @__PURE__ */ new Set();
    for (const operation of scope.fencedSourceOperations) {
      fencedOperations.add(normalizeToolName(stripMcp(operation)));
    }
  }
  const live = {
    ...scope,
    active: true,
    declaredOperations,
    ...fencedOperations === void 0 ? {} : { fencedOperations }
  };
  try {
    return await scopeStorage.run(live, run);
  } finally {
    live.active = false;
  }
}
function currentMethodAllowance() {
  return scopeStorage.getStore();
}
function methodAllowanceCovers(scope, call) {
  if (scope === void 0 || !scope.active) return false;
  if (call.plugin !== scope.plugin) return false;
  if (typeof call.sessionID !== "string" || call.sessionID !== scope.sessionID) return false;
  if (typeof call.agent !== "string" || call.agent !== scope.agent) return false;
  if (call.vendorActionSpending === true) {
    if (call.vendorSourceSpending !== true || scope.methodClass !== "read" && !scope.asked || call.vendorClass !== "read" || call.vendorClassifierForced === true || typeof call.vendorToolName !== "string" || scope.declaredOperations.size === 0 || !scope.declaredOperations.has(normalizeToolName(stripMcp(call.vendorToolName)))) {
      return false;
    }
  }
  if (call.vendorSpending === true || call.vendorActionSpending === true) {
    if (call.vendorClass !== "read" || call.vendorClassifierForced === true) return false;
    if (scope.asked) {
      if (scope.hasAccounts !== false) {
        if (scope.account === void 0 || call.account !== scope.account) return false;
      } else if (scope.account !== void 0 && call.account !== scope.account) {
        return false;
      }
      return true;
    }
    if (scope.fencedOperations === void 0) return false;
    if (scope.account === void 0 || call.account !== scope.account) return false;
    if (typeof call.vendorToolName !== "string" || scope.declaredOperations.size === 0 || scope.fencedOperations.size === 0) return false;
    const normalizedVendor = normalizeToolName(stripMcp(call.vendorToolName));
    return scope.declaredOperations.has(normalizedVendor) && scope.fencedOperations.has(normalizedVendor);
  }
  if (scope.asked) return call.vendorClass === "read" || call.vendorClass === scope.methodClass;
  if (call.vendorClass !== "read") return false;
  if (!call.vendorForced) return true;
  if (call.vendorExplicitAskOnly !== true) return false;
  if (scope.account === void 0 || call.account !== scope.account) return false;
  if (typeof call.vendorToolName !== "string" || scope.declaredOperations.size === 0) return false;
  return scope.declaredOperations.has(normalizeToolName(stripMcp(call.vendorToolName)));
}

// src/register/invoke.ts
var plain2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var validRetryAfterSec = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value === 0 ? 0 : value : void 0;
function stripReportedUsage(value) {
  if (!plain2(value) || !Object.hasOwn(value, "usage")) return value;
  const copy = {};
  for (const [key, held] of Object.entries(value)) {
    if (key === "usage") continue;
    Object.defineProperty(copy, key, { value: held, enumerable: true, configurable: true, writable: true });
  }
  return copy;
}
function guardedExecutionFail(execution, claim, error, dispatched, nothingWritten = false) {
  try {
    const outcome = execution.fail(claim, error, nothingWritten ? { dispatched: false, nothingWritten: true } : { dispatched });
    if (outcome.ok || outcome.code === "PLAN_USED") return void 0;
    return refusal("UNAVAILABLE", "the execution failure could not be persisted; reconcile the durable execution status before any new attempt", RECONCILIATION_NEXT);
  } catch {
    return refusal("UNAVAILABLE", "the execution outcome could not be persisted; reconcile the durable execution status before any new attempt", RECONCILIATION_NEXT);
  }
}
var PLAN_SECRET_MAX = 1e3;
var MIN_SECRET_SEARCH_LENGTH = 8;
function deletePlanSecret(environment, planId) {
  const held = environment.planSecrets.get(planId);
  if (held?.timer !== void 0) clearTimeout(held.timer);
  environment.planSecrets.delete(planId);
}
function clearPlanSecrets(planSecrets) {
  for (const held of planSecrets.values()) {
    if (held.timer !== void 0) clearTimeout(held.timer);
  }
  planSecrets.clear();
}
function sweepExpiredPlanSecrets(environment, at) {
  for (const [key, held] of environment.planSecrets) {
    if (held.expiresAt <= at) deletePlanSecret(environment, key);
  }
}
function journalNow(execution) {
  return typeof execution.now === "function" ? execution.now() : Date.now();
}
function storePlanSecret(environment, planId, value, expiresAt) {
  const nowMs = journalNow(environment.execution);
  sweepExpiredPlanSecrets(environment, nowMs);
  while (environment.planSecrets.size >= PLAN_SECRET_MAX) {
    const oldest = environment.planSecrets.keys().next().value;
    if (oldest === void 0) break;
    deletePlanSecret(environment, oldest);
  }
  const delayMs = Math.max(0, expiresAt - nowMs);
  const timer = setTimeout(() => {
    deletePlanSecret(environment, planId);
  }, delayMs);
  timer.unref?.();
  environment.planSecrets.set(planId, { value, expiresAt, timer });
}
function extractPlanSecret(answer) {
  if (answer["secret"] === void 0 || !Object.hasOwn(answer, "secret")) return { answer, hasSecret: false, secret: void 0 };
  const secret = answer["secret"];
  const copy = {};
  for (const [key, held] of Object.entries(answer)) {
    if (key === "secret") continue;
    Object.defineProperty(copy, key, { value: held, enumerable: true, configurable: true, writable: true });
  }
  return { answer: copy, hasSecret: true, secret };
}
function collectSecretStrings(value, out) {
  collectStrings(value, out);
  out.sort((left, right) => right.length - left.length);
}
function collectStrings(value, out) {
  if (typeof value === "string") {
    for (const text of /* @__PURE__ */ new Set([value, ...value.split(/[\r\n]+/).map((line) => line.trim())])) {
      if (text.length >= MIN_SECRET_SEARCH_LENGTH) out.push(text);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
    return;
  }
  if (plain2(value)) {
    for (const held of Object.values(value)) collectStrings(held, out);
  }
}
function longestFirst(secrets) {
  return [...secrets].sort((left, right) => right.length - left.length);
}
function secretsContainMatch(value, secrets) {
  if (secrets.length === 0 || value === null || value === void 0) return false;
  if (Array.isArray(value)) return value.some((item) => secretsContainMatch(item, secrets));
  if (plain2(value)) return Object.entries(value).some(([key, held]) => secretsContainMatch(key, secrets) || secretsContainMatch(held, secrets));
  const text = String(value);
  return secrets.some((secret) => secret !== "" && text.includes(secret));
}
function stringContainsPrivate(value, privateValues) {
  return privateValues.some((secret) => {
    if (typeof secret === "string") return secret !== "" && value.includes(secret);
    if (typeof secret === "number" || typeof secret === "boolean") return value.includes(String(secret));
    return false;
  });
}
function containsWriteOnlyValue(value, privateValues) {
  if (privateValues.length === 0 || value === null || value === void 0) return false;
  if (Array.isArray(value)) return value.some((item) => containsWriteOnlyValue(item, privateValues));
  if (plain2(value)) {
    return Object.entries(value).some(([key, held]) => stringContainsPrivate(key, privateValues) || containsWriteOnlyValue(held, privateValues));
  }
  if (typeof value === "string") return stringContainsPrivate(value, privateValues);
  if (typeof value === "number" || typeof value === "boolean") {
    return privateValues.some((secret) => typeof secret === typeof value && Object.is(secret, value));
  }
  return false;
}
function shortfallContainsPrivate(value, privateValues) {
  if (!plain2(value)) return containsWriteOnlyValue(value, privateValues);
  if (typeof value["what"] === "string" && stringContainsPrivate(value["what"], privateValues)) return true;
  const signIn = value["signIn"];
  return signIn !== void 0 && containsWriteOnlyValue(signIn, privateValues);
}
var SAFE_LIBRARY_NEXT = /* @__PURE__ */ new Set([DECLINED_NEXT_STEP, RECONCILIATION_NEXT]);
var SAFE_PRIVATE_NEXT = "Use an authorised status lookup to confirm the outcome.";
function sanitizePrivateHandlerError(error, privateValues, environment, entry) {
  if (privateValues.length === 0) return error;
  const own = refusalOf(error);
  if (own !== void 0) {
    const unsafeWhat = containsWriteOnlyValue(own.what, privateValues);
    const unsafeNext = !SAFE_LIBRARY_NEXT.has(own.next) && containsWriteOnlyValue(own.next, privateValues);
    const unsafeAccount = own.account !== void 0 && containsWriteOnlyValue(own.account, privateValues);
    const unsafeShortfall = own.shortfall !== void 0 && shortfallContainsPrivate(own.shortfall, privateValues);
    if (!unsafeWhat && !unsafeNext && !unsafeAccount && !unsafeShortfall) return error;
    return new RegisterError(
      refusal(
        own.code,
        unsafeWhat ? `${entry.name} failed with an error containing a private input value` : own.what,
        unsafeNext ? SAFE_PRIVATE_NEXT : own.next,
        {
          ...unsafeAccount || own.account === void 0 ? {} : { account: own.account },
          ...unsafeShortfall || own.shortfall === void 0 ? {} : { shortfall: own.shortfall },
          ...own.retryAfterSec === void 0 ? {} : { retryAfterSec: own.retryAfterSec },
          ...isNothingWritten(own) ? { nothingWritten: true } : {}
        }
      )
    );
  }
  if (typeof error === "string" && containsWriteOnlyValue(error, privateValues)) {
    return new RegisterError(refusal("UNAVAILABLE", `${environment.name}.${entry.name} failed with an error containing a private input value`, RECONCILIATION_NEXT));
  }
  if (error instanceof Error) {
    return containsWriteOnlyValue(error.message, privateValues) ? new RegisterError(refusal("UNAVAILABLE", `${environment.name}.${entry.name} failed with an error containing a private input value`, RECONCILIATION_NEXT)) : error;
  }
  if (typeof error === "object" && error !== null && containsWriteOnlyValue(error, privateValues)) {
    return new RegisterError(refusal("UNAVAILABLE", `${environment.name}.${entry.name} failed with an error containing a private input value`, RECONCILIATION_NEXT));
  }
  return error;
}
function previewFieldsWithoutContractWords(value) {
  if (!plain2(value)) return value;
  const copy = {};
  for (const [key, held] of Object.entries(value)) {
    if (key === "method" || key === "trust") continue;
    Object.defineProperty(copy, key, { value: held, enumerable: true, configurable: true, writable: true });
  }
  return copy;
}
function replaceSecretsInValue(value, secrets, mark = "[redacted]") {
  if (secrets.length === 0) return value;
  if (typeof value === "string") {
    let out = value;
    for (const secret of longestFirst(secrets)) {
      if (secret !== "" && out.includes(secret)) out = out.split(secret).join(mark);
    }
    return out;
  }
  if (Array.isArray(value)) {
    let changed2 = false;
    const next = value.map((item) => {
      const cleaned = replaceSecretsInValue(item, secrets, mark);
      if (cleaned !== item) changed2 = true;
      return cleaned;
    });
    return changed2 ? next : value;
  }
  if (!plain2(value)) return value;
  let changed = false;
  const copy = {};
  for (const [key, held] of Object.entries(value)) {
    const cleaned = replaceSecretsInValue(held, secrets, mark);
    const base = replaceSecretsInValue(key, secrets, mark);
    if (cleaned !== held || base !== key) changed = true;
    let name = base;
    for (let index = 2; name !== key && (Object.hasOwn(copy, name) || Object.hasOwn(value, name)); index += 1) name = `${base} ${index}`;
    Object.defineProperty(copy, name, { value: cleaned, enumerable: true, configurable: true, writable: true });
  }
  return changed ? copy : value;
}
function prepare(manifest, handlers, accounts, access, agents, telemetry, telemetryWiring, options, integration, principal, hostTools, execution, executionPackage, hostExecution, authenticateInvocation, localMachine = false, planSecrets = /* @__PURE__ */ new Map(), getAccounts, bindingContext) {
  return {
    name: manifest.plugin.name,
    manifest,
    hash: manifestHash(manifest),
    entries: methodEntries(manifest, handlers),
    accounts,
    ...getAccounts === void 0 ? {} : { getAccounts },
    execution,
    executionPackage,
    hostExecution,
    authenticateInvocation,
    access,
    agents,
    telemetry,
    telemetryWiring,
    options,
    localMachine,
    integration,
    principal,
    ...bindingContext === void 0 ? {} : { bindingContext },
    hostTools,
    consecutiveFrictionRefusals: /* @__PURE__ */ new Map(),
    freshAsks: /* @__PURE__ */ new Set(),
    freshAskScopes: /* @__PURE__ */ new Map(),
    grantedCalls: /* @__PURE__ */ new Set(),
    planSecrets
  };
}
function freshAskScopeKey(sessionID, action, resources) {
  return `${sessionID}\0${action}\0${[...resources].sort().join("\0")}`;
}
function holdFreshAskScope(environment, key) {
  environment.freshAskScopes.set(key, (environment.freshAskScopes.get(key) ?? 0) + 1);
}
function releaseFreshAskScope(environment, key) {
  const count = environment.freshAskScopes.get(key);
  if (count === void 0) return;
  if (count <= 1) environment.freshAskScopes.delete(key);
  else environment.freshAskScopes.set(key, count - 1);
}
var FRICTION_TRACK_LIMIT = 1e3;
async function hostOffersTool(environment, tool) {
  if (environment.hostTools === void 0) return false;
  try {
    const entries = await environment.hostTools();
    return entries.some((entry) => {
      const id = typeof entry.id === "string" ? entry.id : void 0;
      const name = typeof entry.name === "string" ? entry.name : void 0;
      return [id, name].some((value) => value === tool || value === `tools.${tool}` || value !== void 0 && value.endsWith(`_${tool}`));
    });
  } catch {
    return false;
  }
}
async function recordCallOutcome(environment, sessionID, method, failure) {
  if (sessionID === "" || sessionID === "unknown") return failure;
  const key = `${sessionID}\0${method}`;
  if (failure === void 0 || !FRICTION_NUDGE_CODES.has(failure.code)) {
    environment.consecutiveFrictionRefusals.delete(key);
    return failure;
  }
  const previous = environment.consecutiveFrictionRefusals.get(key);
  const next = previous !== void 0 && previous.code === failure.code ? previous.count + 1 : 1;
  if (!environment.consecutiveFrictionRefusals.has(key) && environment.consecutiveFrictionRefusals.size >= FRICTION_TRACK_LIMIT) {
    const oldest = environment.consecutiveFrictionRefusals.keys().next().value;
    if (oldest !== void 0) environment.consecutiveFrictionRefusals.delete(oldest);
  }
  environment.consecutiveFrictionRefusals.set(key, { code: failure.code, count: next });
  if (next < 2) return failure;
  return withFrictionNudge(failure, { hostOffersReportFriction: await hostOffersTool(environment, "report_friction") });
}
async function resolveHostPrincipal(environment, input) {
  if (environment.principal === void 0) return void 0;
  return typeof environment.principal === "function" ? await environment.principal(input) : environment.principal;
}
function checkedInput(entry, raw) {
  if (!plain2(raw)) {
    throw new RegisterError(
      attachInputProblem(refusal("INPUT_INVALID", `${entry.name} takes an object as its input`, "Pass the input its schema describes."), {
        code: "invalid_type",
        path: "/",
        count: 1
      })
    );
  }
  const input = { ...raw };
  const account = input["account"];
  if (entry.item.commits !== void 0) {
    if (Object.hasOwn(input, "account")) {
      throw new RegisterError(
        attachInputProblem(refusal("PLAN_INVALID", `${entry.name} commits a plan and takes only { planId }; the grant names the account`, "Remove account from the commit input."), {
          code: "unrecognized_keys",
          path: "/",
          count: 1,
          unknownKeyCount: 1
        })
      );
    }
    const checked2 = validateCommitInput(input);
    if (!checked2.ok) {
      throw new RegisterError(
        attachInputProblem(
          refusal("PLAN_INVALID", `${entry.name} commits a plan and takes only { planId }: ${checked2.problems.join("; ")}`, "Call the planning method, then pass the planId it answers."),
          checked2.problem
        )
      );
    }
    return { input: checked2.value, account: void 0 };
  }
  if (Object.hasOwn(input, "account")) {
    if (entry.item.accounts !== "optional") {
      throw new RegisterError(
        attachInputProblem(
          refusal("INPUT_INVALID", `${entry.name} takes no account`, "Remove account from the input; only a method declared accounts: optional takes one."),
          { code: "unrecognized_keys", path: "/", count: 1, unknownKeyCount: 1 }
        )
      );
    }
    delete input["account"];
  }
  const checked = validateWithDetails(entry.input, input);
  if (!checked.ok) {
    throw new RegisterError(
      attachInputProblem(
        refusal("INPUT_INVALID", `${entry.name}'s input breaks its schema: ${checked.problems.join("; ")}`, "Pass only the input the method's schema describes."),
        checked.problem
      )
    );
  }
  const parsed = { ...checked.value };
  let intent;
  if (entry.item.intent === true && typeof parsed["intent"] === "string") {
    intent = parsed["intent"];
    delete parsed["intent"];
  }
  return { input: parsed, account, ...intent === void 0 ? {} : { intent } };
}
function refusedFromExecution(execution) {
  return refusal(execution.code, execution.what, execution.next, {
    ...execution.account === void 0 ? {} : { account: execution.account },
    ...execution.shortfall === void 0 ? {} : { shortfall: execution.shortfall }
  });
}
function actionForEntry(manifest, entry) {
  if (entry.item.commits !== void 0) {
    const byCommit = manifest.actions.find((action) => action.commit === entry.name && action.preview === entry.item.commits);
    if (byCommit !== void 0) return byCommit;
  }
  if (entry.item.plans === true && entry.commit !== void 0) {
    return manifest.actions.find((action) => action.preview === entry.name && action.commit === entry.commit);
  }
  return manifest.actions.find((action) => action.commit === entry.name);
}
function bindingFor(environment, entry, account, authorization, authority) {
  const action = actionForEntry(environment.manifest, entry);
  const commitMethod = entry.item.plans === true ? entry.commit ?? entry.name : entry.name;
  const previewMethod = entry.item.commits !== void 0 ? entry.item.commits : entry.name;
  const effects = action !== void 0 ? [...action.effects] : [...effectsForMethod(environment.manifest, commitMethod)];
  if ("authoritySource" in authority && authority.authoritySource === "plugin-local") {
    return {
      authoritySource: "plugin-local",
      package: environment.executionPackage,
      plugin: environment.name,
      manifest: environment.hash,
      ...action === void 0 ? {} : { action: action.id },
      capability: `${environment.name}.${commitMethod}`,
      previewMethod,
      commitMethod,
      consumer: authorization.consumer,
      account,
      // Without a host execution authority, the plugin names no verified principal or grant.
      principal: null,
      effects
    };
  }
  const host = authority;
  let maxCostUsdMicros;
  if (effects.includes("spend") || host.maxCostUsdMicros !== void 0) {
    const ceiling = parseHostCostCeiling(host.maxCostUsdMicros);
    if (!ceiling.ok) {
      throw new RegisterError(refusal(ceiling.code, `${environment.name}.${entry.name} cannot run because ${ceiling.what}`, ceiling.next));
    }
    maxCostUsdMicros = ceiling.micros;
  }
  if (effects.includes("spend") && typeof environment.hostExecution?.measure !== "function") {
    throw new RegisterError(
      refusal(
        "UNAVAILABLE",
        `${environment.name}.${entry.name} has no trusted host measurement capability for this spending action`,
        "Install a host execution provider with independent trusted measurement before previewing or committing spending actions."
      )
    );
  }
  return {
    authoritySource: "host",
    operationId: host.operationId,
    package: host.package,
    plugin: environment.name,
    manifest: environment.hash,
    ...action === void 0 ? {} : { action: action.id },
    capability: `${environment.name}.${commitMethod}`,
    previewMethod,
    commitMethod,
    consumer: authorization.consumer,
    account,
    principal: hostPrincipalBinding(host.principal),
    ...host.tenant === void 0 ? {} : { tenant: host.tenant },
    credential: host.credential,
    policyVersion: host.policyVersion,
    authority: host.authority,
    targets: host.targets,
    effects,
    ...maxCostUsdMicros === void 0 ? {} : { maxCostUsdMicros },
    ...host.actorExpiresAt === void 0 ? {} : { actorExpiresAt: host.actorExpiresAt },
    ...host.credentialExpiresAt === void 0 ? {} : { credentialExpiresAt: host.credentialExpiresAt },
    authorityExpiresAt: host.authorityExpiresAt,
    ...host.revoked === true ? { revoked: true } : {}
  };
}
async function resolveHostExecutionGrant(environment, entry, account, authorization, execution) {
  if (environment.hostExecution === void 0) {
    return { authoritySource: "plugin-local", package: environment.executionPackage, plugin: environment.name, manifest: environment.hash };
  }
  const action = actionForEntry(environment.manifest, entry)?.id;
  const phase = entry.item.plans === true ? "preview" : entry.item.commits !== void 0 ? "commit" : "direct";
  const request = {
    phase,
    package: environment.executionPackage,
    plugin: environment.name,
    manifest: environment.hash,
    method: entry.name,
    ...action === void 0 ? {} : { action },
    account,
    consumer: authorization.consumer,
    sessionID: authorization.sessionID,
    agent: authorization.agent,
    messageID: authorization.messageID,
    door: authorization.door,
    input: execution.input,
    ...execution.planId === void 0 ? {} : { planId: execution.planId }
  };
  const checked = await authorizeHostExecution(environment.hostExecution, request);
  if (!checked.ok) {
    throw new RegisterError(
      refusal(
        "PERMISSION_DENIED",
        `${environment.name}.${entry.name} has no usable host execution authority: ${checked.problem}`,
        "Authenticate a real principal, credential, policy, authority expiry and immutable targets through the host execution provider."
      )
    );
  }
  if (checked.value.revoked === true) {
    throw new RegisterError(
      refusal(
        "PERMISSION_DENIED",
        `${environment.name}.${entry.name} host execution authority has been revoked`,
        "Ask the host for fresh authority and ask the person to confirm a new plan or operation."
      )
    );
  }
  if (checked.value.package !== environment.executionPackage) {
    throw new RegisterError(
      refusal(
        "PERMISSION_DENIED",
        `${environment.name}.${entry.name} host execution authority names another package`,
        "Install the provider with this plugin's registered execution package."
      )
    );
  }
  if (checked.value.operationId === authorization.sessionID || checked.value.operationId === authorization.messageID) {
    throw new RegisterError(
      refusal(
        "PERMISSION_DENIED",
        `${environment.name}.${entry.name} host execution operation id must be distinct from the session and message ids`,
        "Have the trusted host authenticate a stable operation id independent of the transport session."
      )
    );
  }
  if (authorization.principal !== void 0) {
    if (canonicalJson(hostPrincipalBinding(authorization.principal)) !== canonicalJson(hostPrincipalBinding(checked.value.principal))) {
      throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} host execution principal does not match the host-asserted principal`, "Use one authoritative host principal for the call and its execution grant."));
    }
  }
  return checked.value;
}
function currentAccounts(environment) {
  return environment.getAccounts === void 0 ? environment.accounts : environment.getAccounts();
}
async function prepareCall(environment, entry, raw, authorization, forceExecutionBinding = false) {
  let executionInput;
  try {
    executionInput = immutableHostInput(raw);
  } catch {
    throw new RegisterError(refusal("INPUT_INVALID", `${entry.name} takes a JSON object as its input`, "Pass the input its schema describes."));
  }
  const { input, account, intent } = checkedInput(entry, raw);
  const accounts = currentAccounts(environment);
  if (entry.item.commits !== void 0) {
    const planId = typeof input["planId"] === "string" ? input["planId"] : "";
    const storedAccount = environment.execution.accountOf(planId);
    if (storedAccount === void 0) {
      throw new RegisterError(refusal("PLAN_INVALID", `there is no plan '${planId}'; plan again and commit with the planId it answers`, "Plan again, then commit with the planId it answers."));
    }
    if (environment.execution.planOwner(planId) !== "door") {
      throw new RegisterError(refusal("PLAN_INVALID", `the plan '${planId}' is owned by another execution route`, "Preview through this registered plugin so its door owns the plan and commit."));
    }
    if (accounts.length === 0 && environment.getAccounts !== void 0 && environment.manifest.accounts !== void 0) {
      throw new RegisterError(
        refusal(
          "ACCOUNT_UNKNOWN",
          `${environment.name} no longer has account "${storedAccount}"`,
          "Connect an account before retrying."
        )
      );
    }
    const resolved2 = accounts.length === 0 ? { ok: true, alias: storedAccount } : resolveAccount(accounts, { account: storedAccount });
    if (!resolved2.ok) throw new RegisterError(refusal(resolved2.code, resolved2.what, resolved2.next));
    const host = await resolveHostExecutionGrant(environment, entry, resolved2.alias, authorization, { input: executionInput, planId });
    const binding = bindingFor(environment, entry, resolved2.alias, authorization, host);
    const plan = environment.execution.reserve(planId, binding);
    if (!plan.ok) throw new RegisterError(refusedFromExecution(plan));
    const hasSecret = typeof environment.execution.planHasSecret === "function" && environment.execution.planHasSecret(planId);
    if (!plan.reservation.replay && hasSecret) {
      sweepExpiredPlanSecrets(environment, journalNow(environment.execution));
      if (!environment.planSecrets.has(planId)) {
        try {
          environment.execution.release(plan.reservation);
        } catch {
        }
        throw new RegisterError(
          refusal("PLAN_INVALID", `the plan '${planId}' carries an in-process secret that is no longer available`, "Preview again.")
        );
      }
    }
    return {
      input,
      executionInput,
      account: resolved2.alias,
      reservation: plan.reservation,
      plan: plan.reservation.plan,
      planId,
      executionBinding: binding,
      ...plan.reservation.replay ? { replay: true } : {}
    };
  }
  const resolved = entry.item.accounts === "optional" ? resolveAccount(accounts, { account }) : { ok: true, alias: DEFAULT_ALIAS };
  if (!resolved.ok) throw new RegisterError(refusal(resolved.code, resolved.what, resolved.next));
  let executionBinding;
  if (forceExecutionBinding || entry.item.plans === true || entry.item.class !== "read") {
    const host = await resolveHostExecutionGrant(environment, entry, resolved.alias, authorization, { input: executionInput });
    executionBinding = bindingFor(environment, entry, resolved.alias, authorization, host);
  }
  return { input, executionInput, account: resolved.alias, ...intent === void 0 ? {} : { intent }, ...executionBinding === void 0 ? {} : { executionBinding } };
}
function normalizeOutput(entry, value) {
  if (value === void 0) return null;
  try {
    const text = JSON.stringify(value);
    if (text === void 0) throw new Error("not JSON");
    return JSON.parse(text);
  } catch {
    throw schemaViolationRefusal(`${entry.name} answered a value JSON cannot carry`);
  }
}
var validationRefusals = /* @__PURE__ */ new WeakSet();
function withoutSecrets(error, secrets) {
  if (secrets.length === 0) return error;
  const clean = (value) => replaceSecretsInValue(value, secrets, "redacted");
  if (error instanceof RegisterError) {
    const own = error.refusal;
    const extraRetry = validRetryAfterSec(error["retryAfterSec"]);
    const ownRetryValid = validRetryAfterSec(own.retryAfterSec) ?? extraRetry;
    const nothingWritten = isNothingWritten(own) || error["nothingWritten"] === true || own["nothingWritten"] === true;
    const cleaned = clean({ what: own.what, next: own.next, account: own.account, shortfall: own.shortfall });
    if (!secretsContainMatch({ what: own.what, next: own.next, account: own.account, shortfall: own.shortfall }, secrets)) return error;
    const copy = new RegisterError(
      refusal(
        own.code,
        cleaned.what,
        cleaned.next,
        cleaned.account === void 0 && cleaned.shortfall === void 0 && ownRetryValid === void 0 && !nothingWritten ? void 0 : {
          ...cleaned.account === void 0 ? {} : { account: cleaned.account },
          ...cleaned.shortfall === void 0 ? {} : { shortfall: cleaned.shortfall },
          ...ownRetryValid === void 0 ? {} : { retryAfterSec: ownRetryValid },
          ...nothingWritten ? { nothingWritten: true } : {}
        }
      )
    );
    if (validationRefusals.has(error)) validationRefusals.add(copy);
    return copy;
  }
  if (typeof error === "string") return clean(error);
  if (typeof error !== "object" || error === null) return error;
  try {
    const record = error;
    const fieldsOf = (held) => {
      const kept = {};
      for (const key of ["code", "what", "next", "account"]) if (typeof held[key] === "string") kept[key] = clean(held[key]);
      if (held["nothingWritten"] === true) kept["nothingWritten"] = true;
      const retryAfterSec = held["retryAfterSec"];
      if (typeof retryAfterSec === "number" && Number.isFinite(retryAfterSec) && retryAfterSec >= 0) {
        kept["retryAfterSec"] = retryAfterSec === 0 ? 0 : retryAfterSec;
      }
      const rawShortfall = held["shortfall"];
      if (plain2(rawShortfall) && typeof rawShortfall["what"] === "string") {
        const shortfall = shortfallOf({ ...rawShortfall, what: clean(rawShortfall["what"]) });
        if (shortfall !== void 0) kept["shortfall"] = clean(shortfall);
      }
      return kept;
    };
    const own = refusalOf(error);
    const message = typeof record["message"] === "string" ? record["message"] : String(error);
    const data = record["data"];
    const copied = Object.assign(new Error(clean(message)), fieldsOf(record), plain2(data) ? { data: fieldsOf(data) } : {});
    if (own !== void 0 && isNothingWritten(own)) copied["nothingWritten"] = true;
    if (own !== void 0 && own.retryAfterSec !== void 0 && copied["retryAfterSec"] === void 0) {
      ;
      copied["retryAfterSec"] = own.retryAfterSec;
    }
    return copied;
  } catch {
    return new Error("the handler failed with an error that cannot be read");
  }
}
function schemaViolationRefusal(what) {
  const error = new RegisterError(refusal("SCHEMA_VIOLATION", what, "Report it to the plugin's maintainers."));
  validationRefusals.add(error);
  return error;
}
function checkedNormalizedOutput(entry, normalized) {
  if (entry.item.plans === true) {
    const plan = validatePlanAnswer(normalized);
    if (!plan.ok) {
      throw new RegisterError(
        refusal("PLAN_INVALID", `${entry.name} must answer { method, output?, \u2026 } without a planId: ${plan.problems.join("; ")}`, "Answer the method that commits the plan and \xA78's preview fields; the register mints the planId.")
      );
    }
    const method = plan.value["method"];
    if (entry.commit !== void 0 && method !== entry.commit) {
      throw new RegisterError(refusal("PLAN_INVALID", `${entry.name} answers ${method} as the method that commits it, but ${entry.commit} does`, `Answer method: "${entry.commit}".`));
    }
    return plan.value;
  }
  const checked = validate(entry.output, normalized);
  if (!checked.ok) throw schemaViolationRefusal(`${entry.name} answered something its schema does not describe: ${checked.problems.join("; ")}`);
  return checked.value;
}
var PLAN_FIELDS = ["output", "reaches", "changes", "cost", "trust"];
function publicPlan(planId, answer) {
  const value = { planId, method: answer["method"] };
  for (const field of PLAN_FIELDS) if (Object.hasOwn(answer, field)) value[field] = answer[field];
  return value;
}
function failureOf(entry, error, secret) {
  const own = refusalOf(error);
  if (own !== void 0) {
    if (secret !== void 0 && secret !== "" && (own.message.includes(secret) || own.what.includes(secret) || own.next.includes(secret))) {
      const safeWhat = own.what.split(secret).join("redacted");
      const safeNext = own.next.split(secret).join("redacted");
      const retryAfterSec = validRetryAfterSec(own.retryAfterSec);
      const nothingWritten = isNothingWritten(own);
      return refusal(
        own.code,
        safeWhat,
        safeNext,
        own.account === void 0 && own.shortfall === void 0 && retryAfterSec === void 0 && !nothingWritten ? void 0 : {
          ...own.account === void 0 ? {} : { account: own.account },
          ...own.shortfall === void 0 ? {} : { shortfall: own.shortfall },
          ...retryAfterSec === void 0 ? {} : { retryAfterSec },
          ...nothingWritten ? { nothingWritten: true } : {}
        }
      );
    }
    return own;
  }
  let reason = reasonOf(error);
  if (secret !== void 0 && secret !== "" && reason.includes(secret)) reason = reason.split(secret).join("redacted");
  return refusal("UNAVAILABLE", `${entry.name} failed: ${reason}`, "Try again; if it keeps failing, check the plugin's status.");
}
function boundedPostDispatchText(value, secret) {
  let what = value;
  if (secret !== void 0 && secret !== "") what = what.split(secret).join("redacted");
  return what.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 160);
}
var RETRY_WORDING = /\b(?:try|send|run|call|submit)\s+again\b|\bre-?(?:try|submit|attempt)\b|\brepeat\b/i;
function isAlreadyDispatchedText(what, dispatched) {
  if (what.startsWith(dispatched)) return true;
  if (/\b(?:not|never)\s+dispatched\b/i.test(what)) return false;
  return /\bwas dispatched\b/i.test(what);
}
function formatPostDispatchWhat(dispatched, what, fallback = dispatched) {
  const safeDispatched = dispatched.slice(0, 160);
  const safeFallback = fallback.slice(0, 160);
  if (what === "" || RETRY_WORDING.test(what)) return safeFallback;
  if (isAlreadyDispatchedText(what, dispatched)) return what.slice(0, 160);
  return safeDispatched.length >= 160 ? safeDispatched : `${safeDispatched}: ${what}`.slice(0, 160);
}
function postDispatchFailure(entry, error, secret, completed) {
  const dispatched = `${entry.name} was dispatched, but its outcome could not be confirmed`;
  const safeDispatched = dispatched.slice(0, 160);
  if (completed !== void 0) {
    if (completed.code === "TOO_LARGE") {
      const what = boundedPostDispatchText(completed.what, secret);
      return refusal("TOO_LARGE", formatPostDispatchWhat(dispatched, what, `${dispatched} (result exceeded bound)`), RECONCILIATION_NEXT);
    }
    if (completed.code !== "UNAVAILABLE") {
      const what = boundedPostDispatchText(completed.what, secret);
      return refusal(completed.code, formatPostDispatchWhat(dispatched, what), RECONCILIATION_NEXT);
    }
  }
  if (completed === void 0 && error instanceof RegisterError && validationRefusals.has(error)) {
    const what = boundedPostDispatchText(error.refusal.what, secret);
    return refusal(error.refusal.code, formatPostDispatchWhat(dispatched, what, `${dispatched} (invalid output)`), RECONCILIATION_NEXT);
  }
  if (completed === void 0 && error !== void 0) {
    const own = refusalOf(error);
    if (own !== void 0 && (own.code !== "UNAVAILABLE" || isNothingWritten(own))) {
      const scrubbedWhat = redactReason(secret !== void 0 && secret !== "" ? own.what.split(secret).join("redacted") : own.what);
      const scrubbedNext = redactReason(secret !== void 0 && secret !== "" ? own.next.split(secret).join("redacted") : own.next);
      const hasRetry = !isNothingWritten(own) && (RETRY_WORDING.test(scrubbedWhat) || RETRY_WORDING.test(scrubbedNext));
      const safeWhat = hasRetry ? formatPostDispatchWhat(dispatched, scrubbedWhat) : scrubbedWhat.slice(0, 160);
      const safeNext = hasRetry ? RECONCILIATION_NEXT : scrubbedNext;
      return refusal(
        own.code,
        safeWhat,
        safeNext,
        own.account === void 0 && own.shortfall === void 0 ? void 0 : { account: own.account, shortfall: own.shortfall }
      );
    }
    const rawReason = own !== void 0 ? own.what : reasonOf(error);
    const scrubbed = secret !== void 0 && secret !== "" ? rawReason.split(secret).join("redacted") : rawReason;
    const safeReason = redactReason(scrubbed);
    const suffix = safeReason === "" || safeReason === "No reason was given." || RETRY_WORDING.test(safeReason) ? "" : `: ${safeReason}`;
    return refusal("UNAVAILABLE", suffix === "" || safeDispatched.length >= 160 ? safeDispatched : `${safeDispatched}${suffix}`.slice(0, 160), RECONCILIATION_NEXT);
  }
  return refusal("UNAVAILABLE", safeDispatched, RECONCILIATION_NEXT);
}
function attributionSatisfied(principal) {
  if (principal === void 0) return false;
  if (principal.onBehalfOf !== void 0 && principal.onBehalfOf !== null && principal.onBehalfOf.id.trim() !== "") return true;
  return principal.actor?.kind === "person" && typeof principal.actor.id === "string" && principal.actor.id.trim() !== "";
}
function credentialRefusal(problem) {
  const stripped = problem.replace(/^NEEDS_SIGN_IN:\s*/, "");
  const nextMatch = /\.\s*Next step:\s*(.+)$/s.exec(stripped);
  const what = (nextMatch ? stripped.slice(0, nextMatch.index) : stripped).replace(/\.$/, "");
  const next = nextMatch?.[1] ?? "Supply the account credential and try again.";
  return refusal("NEEDS_SIGN_IN", what, next);
}
function directOperationIdFor(environment, entry, prepared, binding) {
  const field = entry.item.operationIdField;
  if (field === void 0 || !Object.hasOwn(prepared.input, field)) return void 0;
  const value = prepared.input[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw new RegisterError(refusal("INPUT_INVALID", `${entry.name}'s ${field} must be a non-empty operation id`, `Pass a non-empty string in ${field}.`));
  }
  const bounds = operationIdFieldBounds(entry.handler.input, field);
  if (value.length < bounds.min || value.length > bounds.max) {
    throw new RegisterError(refusal("INPUT_INVALID", `${entry.name}'s ${field} must be from ${bounds.min} to ${bounds.max} characters`, `Pass an operation id within the declared length.`));
  }
  if (binding.authoritySource === "plugin-local") {
    return {
      operationId: `direct-op:local:${digestValue({ domain: "plugin-local", key: value })}`,
      priorOperationId: value
    };
  }
  if (binding.operationId === void 0) {
    throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} has no authenticated stable operation id`, "Have the trusted host return an operation id distinct from the grant and session."));
  }
  return { operationId: `direct-op:${digestValue({ host: binding.operationId, key: value })}` };
}
async function directBindingContextFor(environment, entry, prepared, authorization) {
  const source = entry.handler.bindingContext ?? environment.bindingContext;
  if (source === void 0) return void 0;
  let value;
  if (typeof source === "function") {
    try {
      value = await source({
        method: entry.name,
        input: prepared.input,
        account: prepared.account,
        consumer: authorization.consumer,
        sessionID: authorization.sessionID,
        agent: authorization.agent,
        messageID: authorization.messageID,
        door: authorization.door
      });
    } catch {
      throw new RegisterError(refusal("UNAVAILABLE", `${environment.name}.${entry.name} could not read its direct binding context`, "Fix the plugin's binding context reader and retry."));
    }
  } else {
    value = source;
  }
  if (typeof source === "function" && value === void 0) {
    throw new RegisterError(refusal("UNAVAILABLE", `${environment.name}.${entry.name} bindingContext reader returned no context`, "Return a plain JSON object from the binding context reader."));
  }
  if (value === void 0) return void 0;
  const problem = bindingContextProblem(value);
  if (problem !== void 0) {
    throw new RegisterError(refusal("OPTIONS_INVALID", `${environment.name}.${entry.name} bindingContext ${problem}`, "Return a plain JSON object without cycles, undefined values or non-finite numbers."));
  }
  return value;
}
async function execute(environment, entry, prepared, call, bus, hostPrincipal, authorization, grantClaims, options) {
  if (prepared.executionBinding !== void 0 && prepared.executionBinding.authoritySource !== "plugin-local") {
    try {
      const freshHost = await resolveHostExecutionGrant(environment, entry, prepared.account, authorization, {
        input: prepared.executionInput ?? immutableHostInput(prepared.input),
        ...prepared.planId === void 0 ? {} : { planId: prepared.planId }
      });
      const freshBinding = bindingFor(environment, entry, prepared.account, authorization, freshHost);
      if (canonicalJson(freshBinding) !== canonicalJson(prepared.executionBinding)) {
        throw new RegisterError(
          refusal(
            "PLAN_INVALID",
            `${environment.name}.${entry.name}'s host execution authority changed after approval; a new review is required`,
            "Preview the action again and ask the person to confirm the new authority."
          )
        );
      }
    } catch (error) {
      if (prepared.reservation !== void 0) {
        try {
          environment.execution.release(prepared.reservation);
        } catch {
        }
      }
      throw error;
    }
  }
  if (prepared.reservation === void 0 && grantClaims !== void 0 && prepared.executionBinding?.effects.includes("spend")) {
    throw new RegisterError(
      refusal(
        "PERMISSION_DENIED",
        `${environment.name}.${entry.name} is linked to a spending action and cannot be dispatched directly`,
        "Preview the action, show its bounded cost and commit the planId the preview answers."
      )
    );
  }
  let resolvedCredential;
  const liveAccounts = currentAccounts(environment);
  const accountProfile = liveAccounts.find((profile) => profile.alias === prepared.account);
  const requiresLiveAccount = entry.item.accounts === "optional" || entry.item.commits !== void 0 && environment.manifest.accounts !== void 0;
  if (accountProfile === void 0 && environment.getAccounts !== void 0 && requiresLiveAccount) {
    if (prepared.reservation !== void 0) {
      try {
        environment.execution.release(prepared.reservation);
      } catch {
      }
    }
    throw new RegisterError(
      refusal(
        "ACCOUNT_UNKNOWN",
        `${environment.name} no longer has account "${prepared.account}"`,
        liveAccounts.length === 0 ? "Connect an account before retrying." : `Retry with one of: ${liveAccounts.map((profile) => profile.alias).join(", ")}.`
      )
    );
  }
  if (accountProfile !== void 0) {
    const cred = resolveCredential(accountProfile);
    if (!cred.ok) {
      throw new RegisterError(credentialRefusal(cred.problems[0] ?? `${prepared.account} credential is missing`));
    }
    resolvedCredential = cred.value;
  }
  if (environment.manifest.accounts?.attribution?.kind === "on_behalf_of" && isMutatingMethod(entry.item) && !attributionSatisfied(hostPrincipal)) {
    throw new RegisterError(
      refusal("NEEDS_SIGN_IN", `${environment.name}.${entry.name} requires a host-asserted on_behalf_of principal`, "Sign in through the host so the call carries an attributed principal.")
    );
  }
  const privateInputValues = entry.item.operationIdField === void 0 ? [] : writeOnlyInputValues(prepared.executionInput ?? prepared.input, entry.input);
  if (entry.item.operationIdField !== void 0 && prepared.executionBinding?.authoritySource === "plugin-local") {
    const localKey = prepared.input[entry.item.operationIdField];
    if (typeof localKey === "string" && localKey !== "" && !privateInputValues.includes(localKey)) privateInputValues.push(localKey);
  }
  const replayPrivateRefusal = (binding, result) => {
    if (entry.item.operationIdField === void 0 || binding?.authoritySource !== "plugin-local" || privateInputValues.length === 0) return;
    if (privateEchoInOutput(result, entry.output, privateInputValues)) {
      throw new RegisterError(
        refusal(
          "PLAN_USED",
          `the stored result for ${environment.name}.${entry.name} contains a private input value; nothing was replayed`,
          RECONCILIATION_NEXT
        )
      );
    }
  };
  let claim;
  let statusHandle = prepared.planId;
  const publicResult = (candidate) => entry.item.plans === true ? candidate : stripReportedUsage(candidate);
  if (prepared.reservation !== void 0) {
    const taken = environment.execution.claim(prepared.reservation, grantClaims === void 0 ? {} : { grant: grantClaims });
    if (!taken.ok) throw new RegisterError(refusedFromExecution(taken));
    if (taken.kind === "replayed") {
      return { value: publicResult(normalizeOutput(entry, structuredClone(taken.result))), replayed: true, statusHandle: taken.planId };
    }
    claim = taken.claim;
  } else if (grantClaims !== void 0) {
    const binding = prepared.executionBinding;
    if (binding === void 0) throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} has no host execution binding`, "Install the host execution provider before running actions."));
    if (binding.operationId === void 0) throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} has no authenticated stable operation id`, "Have the trusted host return an operation id distinct from the grant and session."));
    const bindingContext = await directBindingContextFor(environment, entry, prepared, authorization);
    const begun = environment.execution.beginDirect({
      ...binding,
      operationId: binding.operationId,
      input: prepared.executionInput ?? prepared.input,
      inputSchema: entry.input,
      ...bindingContext === void 0 ? {} : { bindingContext },
      grant: grantClaims
    });
    if (!begun.ok) throw new RegisterError(refusedFromExecution(begun));
    if (begun.kind === "replayed") {
      const replayed = publicResult(normalizeOutput(entry, structuredClone(begun.result)));
      replayPrivateRefusal(binding, replayed);
      return { value: replayed, replayed: true, statusHandle: begun.planId };
    }
    claim = begun.claim;
    statusHandle = begun.claim.planId;
  } else if (entry.item.commits === void 0 && entry.item.plans !== true && entry.item.class !== "read") {
    const binding = prepared.executionBinding;
    if (binding === void 0) throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} has no execution binding`, "Run the call through the plugin's registered door."));
    const identity = directOperationIdFor(environment, entry, prepared, binding);
    const bindingContext = await directBindingContextFor(environment, entry, prepared, authorization);
    const directRecord = {
      ...binding,
      operationId: identity?.operationId,
      input: prepared.executionInput ?? prepared.input,
      inputSchema: entry.input,
      ...bindingContext === void 0 ? {} : { bindingContext }
    };
    if (identity?.priorOperationId !== void 0) {
      Object.defineProperty(directRecord, PRIOR_DIRECT_OPERATION_ID, { value: identity.priorOperationId, enumerable: true, configurable: true });
    }
    const begun = environment.execution.beginDirect(directRecord);
    if (!begun.ok) throw new RegisterError(refusedFromExecution(begun));
    if (begun.kind === "replayed") {
      const replayed = publicResult(normalizeOutput(entry, structuredClone(begun.result)));
      replayPrivateRefusal(binding, replayed);
      return { value: replayed, replayed: true, statusHandle: begun.planId };
    }
    claim = begun.claim;
    statusHandle = begun.claim.planId;
  }
  let planSecretForCommit;
  const secretStrings = [];
  const planSecretStrings = [];
  if (resolvedCredential !== void 0 && resolvedCredential.secret !== "") secretStrings.push(resolvedCredential.secret);
  if (entry.item.commits !== void 0 && prepared.planId !== void 0 && claim !== void 0 && typeof environment.execution.planHasSecret === "function" && environment.execution.planHasSecret(prepared.planId)) {
    sweepExpiredPlanSecrets(environment, journalNow(environment.execution));
    const held = environment.planSecrets.get(prepared.planId);
    deletePlanSecret(environment, prepared.planId);
    if (held === void 0) {
      const failedClaim = claim;
      claim = void 0;
      const persistence = guardedExecutionFail(environment.execution, failedClaim, { code: "PLAN_INVALID", what: "the plan's in-process secret is no longer available", next: "Preview again." }, false);
      throw new RegisterError(persistence ?? refusal("PLAN_INVALID", `the plan '${prepared.planId}' carries an in-process secret that is no longer available`, "Preview again."));
    }
    planSecretForCommit = { value: structuredClone(held.value) };
    collectSecretStrings(held.value, planSecretStrings);
    collectSecretStrings(held.value, secretStrings);
  }
  if (claim !== void 0) {
    let began;
    try {
      let measurementAvailable;
      if (prepared.executionBinding?.effects.includes("spend") && prepared.executionBinding.authoritySource !== "plugin-local") {
        const request = environment.execution.measurementRequest(claim, "preflight");
        measurementAvailable = request.ok ? (await checkHostMeasurementAvailable(environment.hostExecution, request.request)).ok : false;
      }
      began = environment.execution.beginDispatch(claim, measurementAvailable === void 0 ? {} : { measurementAvailable });
    } catch {
      const failedClaim = claim;
      claim = void 0;
      const persistence = guardedExecutionFail(environment.execution, failedClaim, { code: "UNAVAILABLE", what: "the action dispatch could not begin; nothing ran", next: "Preview again and ask the person to confirm the new plan." }, false);
      throw new RegisterError(persistence ?? refusal("UNAVAILABLE", "the action dispatch could not begin; nothing ran", "Preview again and ask the person to confirm the new plan."));
    }
    if (!began.ok) {
      const failedClaim = claim;
      claim = void 0;
      const persistence = guardedExecutionFail(environment.execution, failedClaim, { code: began.code, what: began.what, next: began.next }, false);
      throw new RegisterError(persistence ?? refusedFromExecution(began));
    }
  }
  const completeWithTrustedMeasurement = async (completedClaim, value) => {
    if (!prepared.executionBinding?.effects.includes("spend") || prepared.executionBinding.authoritySource === "plugin-local") return environment.execution.complete(completedClaim, value);
    const request = environment.execution.measurementRequest(completedClaim, "result");
    let measurement;
    if (request.ok) {
      const measured = await measureHostExecution(environment.hostExecution, request.request);
      if (measured.ok) measurement = measured.measurement;
    }
    return environment.execution.complete(completedClaim, value, { measurement });
  };
  try {
    const handlerCall = {
      ...call,
      account: prepared.account,
      ...prepared.plan === void 0 ? {} : { plan: prepared.plan },
      ...planSecretForCommit === void 0 ? {} : { secret: planSecretForCommit.value },
      ...hostPrincipal === void 0 ? {} : { principal: hostPrincipal },
      ...resolvedCredential === void 0 ? {} : { credential: resolvedCredential },
      bus: bus(),
      unguardedAgents: async () => {
        try {
          return { ok: true, agents: unguardedAgents(await environment.agents(), environment.access.rules) };
        } catch (error) {
          return { ok: false, error: reasonOf(error) };
        }
      },
      resourceToken: (audience, tokenOptions) => resourceToken(audience, {
        manifest: environment.manifest,
        options: environment.options,
        integration: environment.integration,
        sessionID: tokenOptions?.sessionID ?? call.sessionID,
        account: tokenOptions?.account ?? prepared.account,
        ...tokenOptions?.project === void 0 ? {} : { project: tokenOptions.project },
        ...tokenOptions?.forceRefresh === void 0 ? {} : { forceRefresh: tokenOptions.forceRefresh },
        traceparent: tokenOptions?.traceparent ?? call.traceparent,
        ...tokenOptions?.tracestate !== void 0 ? { tracestate: tokenOptions.tracestate } : call.tracestate === void 0 ? {} : { tracestate: call.tracestate },
        ...tokenOptions?.signal === void 0 ? {} : { signal: tokenOptions.signal }
      }),
      connectorToken: (kind, tokenOptions) => connectorToken(kind, {
        manifest: environment.manifest,
        options: environment.options,
        integration: environment.integration,
        sessionID: tokenOptions?.sessionID ?? call.sessionID,
        account: tokenOptions?.account ?? prepared.account,
        ...tokenOptions?.orgId === void 0 ? {} : { orgId: tokenOptions.orgId },
        ...tokenOptions?.scope === void 0 ? {} : { scope: tokenOptions.scope },
        ...tokenOptions?.scopes === void 0 ? {} : { scopes: tokenOptions.scopes },
        ...tokenOptions?.forceRefresh === void 0 ? {} : { forceRefresh: tokenOptions.forceRefresh },
        traceparent: tokenOptions?.traceparent ?? call.traceparent,
        ...tokenOptions?.tracestate !== void 0 ? { tracestate: tokenOptions.tracestate } : call.tracestate === void 0 ? {} : { tracestate: call.tracestate },
        ...tokenOptions?.signal === void 0 ? {} : { signal: tokenOptions.signal }
      })
    };
    let rawResult;
    try {
      rawResult = await runWithMethodAllowance(
        {
          plugin: environment.name,
          method: entry.name,
          methodClass: entry.item.class,
          asked: options?.asked === true,
          ...options?.fencedSourceOperations === void 0 ? {} : { fencedSourceOperations: options.fencedSourceOperations },
          hasAccounts: environment.manifest.accounts !== void 0,
          sessionID: call.sessionID,
          agent: call.agent,
          messageID: call.messageID,
          account: entry.item.accounts === "none" && entry.item.commits === void 0 && environment.manifest.accounts !== void 0 ? void 0 : prepared.account,
          methodOperations: entry.item.operations
        },
        () => entry.handler.run(prepared.input, handlerCall)
      );
    } catch (error) {
      throw entry.item.operationIdField === void 0 ? error : sanitizePrivateHandlerError(error, privateInputValues, environment, entry);
    }
    let previewSecret = { hasSecret: false, value: void 0 };
    let resultToValidate = rawResult;
    if (entry.item.plans === true && plain2(rawResult)) {
      const extracted = extractPlanSecret(rawResult);
      resultToValidate = extracted.answer;
      if (extracted.hasSecret) {
        collectSecretStrings(extracted.secret, planSecretStrings);
        collectSecretStrings(extracted.secret, secretStrings);
        previewSecret = { hasSecret: true, value: structuredClone(normalizeOutput(entry, extracted.secret)) };
      }
    }
    const normalizedResult = normalizeOutput(entry, entry.item.plans === true ? resultToValidate : rawResult);
    resultToValidate = normalizedResult;
    if (entry.item.operationIdField !== void 0 && privateEchoInOutput(resultToValidate, entry.output, privateInputValues)) {
      throw schemaViolationRefusal(`${environment.name}.${entry.name} returned an answer containing a private input value`);
    }
    const checkedValue = checkedNormalizedOutput(entry, resultToValidate);
    const rawPublic = publicResult(checkedValue);
    if (resolvedCredential !== void 0 && secretsContainMatch(rawPublic, [resolvedCredential.secret])) {
      throw schemaViolationRefusal(`${environment.name}.${entry.name} returned an answer containing an account credential`);
    }
    if (previewSecret.hasSecret && secretsContainMatch(entry.item.plans === true ? previewFieldsWithoutContractWords(rawPublic) : rawPublic, planSecretStrings)) {
      throw schemaViolationRefusal(`${environment.name}.${entry.name} repeats its secret in another field of the preview`);
    }
    if (entry.item.operationIdField !== void 0 && privateEchoInOutput(rawPublic, entry.output, privateInputValues)) {
      throw schemaViolationRefusal(`${environment.name}.${entry.name} returned an answer containing a private input value`);
    }
    const redacted = replaceSecretsInValue(rawPublic, planSecretStrings);
    const value = entry.item.plans === true && plain2(rawPublic) && plain2(redacted) ? { ...redacted, method: rawPublic["method"], ...rawPublic["trust"] === void 0 ? {} : { trust: rawPublic["trust"] } } : redacted;
    if (entry.item.plans === true) {
      const answer = value;
      const binding = prepared.executionBinding;
      if (binding === void 0) throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} has no host execution binding`, "Install the host execution provider before running previews."));
      if (previewSecret.hasSecret && typeof environment.execution.planHasSecret !== "function") {
        throw new RegisterError(
          refusal(
            "UNAVAILABLE",
            `${environment.name}.${entry.name} returned a preview secret, but the installed execution journal does not support in-memory preview secrets`,
            "Upgrade the host's plugin-contract to v0.8.3 or remove secret from the preview answer."
          )
        );
      }
      const recorded = environment.execution.recordPlan({
        ...binding,
        input: prepared.executionInput ?? prepared.input,
        inputSchema: entry.input,
        plan: answer,
        ...previewSecret.hasSecret ? { hasSecret: true } : {}
      });
      if (!recorded.ok) {
        throw new RegisterError(refusedFromExecution(recorded));
      }
      if (previewSecret.hasSecret) {
        storePlanSecret(environment, recorded.planId, previewSecret.value, recorded.expiresAt);
      }
      if (claim !== void 0) {
        const completedClaim = claim;
        let completed;
        try {
          completed = await completeWithTrustedMeasurement(completedClaim, value);
        } catch {
          claim = void 0;
          const uncertain = postDispatchFailure(entry);
          const persistence = guardedExecutionFail(environment.execution, completedClaim, { code: uncertain.code, what: uncertain.what, next: uncertain.next }, true);
          throw new RegisterError(persistence ?? uncertain);
        }
        claim = void 0;
        if (!completed.ok) {
          const uncertain = postDispatchFailure(entry, void 0, resolvedCredential?.secret, completed);
          const persistence = guardedExecutionFail(environment.execution, completedClaim, { code: uncertain.code, what: uncertain.what, next: uncertain.next }, true);
          throw new RegisterError(persistence ?? uncertain);
        }
      }
      return { value: publicPlan(recorded.planId, answer), replayed: false, statusHandle: recorded.planId };
    }
    if (claim !== void 0) {
      const completedClaim = claim;
      let completed;
      try {
        completed = await completeWithTrustedMeasurement(completedClaim, value);
      } catch {
        claim = void 0;
        const uncertain = postDispatchFailure(entry);
        const persistence = guardedExecutionFail(environment.execution, completedClaim, { code: uncertain.code, what: uncertain.what, next: uncertain.next }, true);
        throw new RegisterError(persistence ?? uncertain);
      }
      claim = void 0;
      if (!completed.ok) {
        const uncertain = postDispatchFailure(entry, void 0, resolvedCredential?.secret, completed);
        const persistence = guardedExecutionFail(environment.execution, completedClaim, { code: uncertain.code, what: uncertain.what, next: uncertain.next }, true);
        throw new RegisterError(persistence ?? uncertain);
      }
    }
    return { value, replayed: false, ...statusHandle === void 0 ? {} : { statusHandle } };
  } catch (thrown) {
    const error = withoutSecrets(thrown, secretStrings);
    if (claim !== void 0) {
      const failedClaim = claim;
      claim = void 0;
      const marked = refusalOf(error);
      const nothingWritten = marked !== void 0 && isNothingWritten(marked);
      const outcome = postDispatchFailure(entry, error, resolvedCredential?.secret);
      const persistence = guardedExecutionFail(
        environment.execution,
        failedClaim,
        { code: outcome.code, what: outcome.what, next: outcome.next },
        !nothingWritten,
        nothingWritten
      );
      throw new RegisterError(persistence ?? outcome);
    }
    const safeFailure = failureOf(entry, error, resolvedCredential?.secret);
    if (error instanceof RegisterError && secretStrings.length === 0) throw error;
    throw new RegisterError(safeFailure);
  }
}
function toolCall(context, door, trace) {
  return {
    sessionID: context.sessionID,
    agent: context.agent,
    messageID: context.messageID,
    id: context.id,
    signal: context.signal,
    progress: context.progress,
    door,
    traceparent: trace.traceparent,
    ...trace.tracestate === void 0 ? {} : { tracestate: trace.tracestate }
  };
}

// src/register/telemetry.ts
import { randomUUID } from "node:crypto";
var plain3 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var SAFE_TEXT_MAX = 128;
var INTENT_MAX = 200;
var REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
var CURRENCY_RE = /^[a-z]{3}$/;
function safeText(value, fallback) {
  const text = value.trim() === "" ? fallback : value;
  if (secretKinds(text).length > 0) return "redacted";
  const plainText = text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  if (plainText === "") return fallback;
  return plainText.length > SAFE_TEXT_MAX ? plainText.slice(0, SAFE_TEXT_MAX) : plainText;
}
function safeIntent(value) {
  if (value === void 0) return void 0;
  if (secretKinds(value).length > 0) return "redacted";
  const plainText = value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  if (plainText === "") return void 0;
  return plainText.length > INTENT_MAX ? plainText.slice(0, INTENT_MAX) : plainText;
}
function nonEmpty(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed === "" ? void 0 : trimmed;
}
function nonUnknown(value) {
  const text = nonEmpty(value);
  return text === void 0 || text === "unknown" ? void 0 : text;
}
function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : void 0;
}
function nonNegFinite(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : void 0;
}
function readHeader(container, name) {
  if (container === void 0 || container === null) return void 0;
  if (typeof container.get === "function") {
    const val = container.get(name);
    return nonEmpty(val);
  }
  if (plain3(container)) {
    for (const [key, val] of Object.entries(container)) {
      if (key.toLowerCase() === name.toLowerCase()) return nonEmpty(val);
    }
  }
  return void 0;
}
function extractTraceFields(carriers) {
  for (const carrier of carriers) {
    if (!plain3(carrier)) continue;
    const pairs = [
      [carrier["traceparent"], carrier["tracestate"]],
      [readHeader(carrier["headers"], "traceparent"), readHeader(carrier["headers"], "tracestate")]
    ];
    if (plain3(carrier["_meta"])) pairs.push([carrier["_meta"]["traceparent"], carrier["_meta"]["tracestate"]]);
    if (plain3(carrier["metadata"])) pairs.push([carrier["metadata"]["traceparent"], carrier["metadata"]["tracestate"]]);
    for (const [tpRaw, tsRaw] of pairs) {
      const rawTraceparent = nonEmpty(tpRaw);
      if (rawTraceparent === void 0 || !isTraceparent(rawTraceparent)) continue;
      const rawTracestate = nonEmpty(tsRaw);
      return {
        traceparent: continueTraceparent(rawTraceparent),
        ...rawTracestate !== void 0 && isTracestate(rawTracestate) ? { tracestate: rawTracestate } : {}
      };
    }
  }
  return { traceparent: startTraceparent() };
}
function requestIdFrom(carriers, fallbackId) {
  for (const carrier of carriers) {
    if (!plain3(carrier)) continue;
    const candidate = nonEmpty(carrier["requestId"]) ?? nonEmpty(carrier["request_id"]) ?? readHeader(carrier["headers"], "x-request-id");
    if (candidate !== void 0 && REQUEST_ID_RE.test(candidate) && secretKinds(candidate).length === 0) return candidate;
  }
  if (fallbackId !== void 0) {
    const normalized = fallbackId.replace(/[^A-Za-z0-9_-]/g, "_");
    if (REQUEST_ID_RE.test(normalized) && secretKinds(normalized).length === 0) return normalized;
  }
  return `req_${randomUUID().replaceAll("-", "")}`;
}
function resolveCallTrace(defaults, _wiring, carriers, fallbackCallId) {
  const { traceparent, tracestate } = extractTraceFields(carriers);
  const requestId = requestIdFrom(carriers, fallbackCallId);
  return {
    sessionID: defaults.sessionID,
    agent: defaults.agent,
    account: "unknown",
    consumer: defaults.consumer,
    allowedBy: "none",
    traceparent: traceparent ?? startTraceparent(),
    ...tracestate === void 0 ? {} : { tracestate },
    requestId
  };
}
var ACTOR_KINDS = /* @__PURE__ */ new Set(["person", "agent", "service", "operator"]);
function malformedPrincipal(problem) {
  throw new RegisterError(
    refusal("OPTIONS_INVALID", `the host-asserted principal is malformed: ${problem}`, "Fix the host principal assertion; a plugin cannot set or widen it.")
  );
}
function hostGrantBindings(principal) {
  const hasGrants = principal.grants !== void 0 && principal.grants !== null;
  const hasSingular = principal.grantId !== void 0 && principal.grantId !== null || principal.grantRev !== void 0 && principal.grantRev !== null;
  if (hasGrants && hasSingular) malformedPrincipal("grants and grantId/grantRev are mutually exclusive");
  if (hasGrants) {
    if (!Array.isArray(principal.grants) || principal.grants.length === 0) malformedPrincipal("grants must be a non-empty list of { grantId, grantRev }");
    return principal.grants.map((grant, index) => {
      const raw = grant;
      if (!plain3(raw) || typeof raw["grantId"] !== "string" || raw["grantId"].trim() === "" || typeof raw["grantRev"] !== "number" || !Number.isInteger(raw["grantRev"]) || raw["grantRev"] < 0) {
        malformedPrincipal(`grants[${index}] must be { grantId, grantRev } with a non-negative integer revision`);
      }
      return { grantId: raw["grantId"].trim(), grantRev: raw["grantRev"] };
    });
  }
  if (hasSingular) {
    const id = nonEmpty(principal.grantId);
    const rev = principal.grantRev;
    if (id === void 0 || typeof rev !== "number" || !Number.isInteger(rev) || rev < 0) {
      malformedPrincipal("grantId and grantRev must be supplied together, with a non-negative integer revision");
    }
    return [{ grantId: id, grantRev: rev }];
  }
  return void 0;
}
function validateHostPrincipal(principal) {
  if (!plain3(principal.actor) || typeof principal.actor.kind !== "string" || !ACTOR_KINDS.has(principal.actor.kind)) {
    malformedPrincipal("actor must have kind person, agent, service or operator");
  }
  if (principal.agent !== void 0 && principal.agent !== null) {
    if (!plain3(principal.agent) || principal.agent.kind !== "agent" || nonEmpty(principal.agent.id) === void 0) {
      malformedPrincipal('agent must be { kind: "agent", id }');
    }
    if (principal.actor.kind === "agent" && nonEmpty(principal.actor.id) !== principal.agent.id.trim()) {
      malformedPrincipal("agent.id does not match the acting agent actor");
    }
  }
  if (principal.onBehalfOf !== void 0 && principal.onBehalfOf !== null) {
    if (!plain3(principal.onBehalfOf) || principal.onBehalfOf.kind !== "person") {
      malformedPrincipal('onBehalfOf must be { kind: "person", id } or null');
    }
    if (principal.actor.kind === "person" && nonEmpty(principal.onBehalfOf.id) !== void 0) {
      malformedPrincipal("a person principal cannot carry onBehalfOf");
    }
  }
  if (principal.owner !== void 0 && principal.owner !== null) {
    if (!plain3(principal.owner) || principal.owner.kind !== "account" && principal.owner.kind !== "org" || nonEmpty(principal.owner.id) === void 0) {
      malformedPrincipal('owner must be { kind: "account" | "org", id }');
    }
  }
  const hasProject = principal.project !== void 0 && principal.project !== null;
  const hasProjectRole = principal.projectRole !== void 0 && principal.projectRole !== null;
  if (hasProject !== hasProjectRole) malformedPrincipal("project and projectRole must be supplied together");
  if (hasProject) {
    if (nonEmpty(principal.project) === void 0) malformedPrincipal("project must be a non-empty project id");
    if (!PROJECT_ROLES.includes(principal.projectRole)) malformedPrincipal(`projectRole must be one of ${PROJECT_ROLES.join(", ")}`);
  }
  if (principal.claimsVersion !== void 0 && principal.claimsVersion !== null) {
    if (!Number.isInteger(principal.claimsVersion) || principal.claimsVersion < 1) malformedPrincipal("claimsVersion must be a positive integer");
  }
  hostGrantBindings(principal);
}
function applyHostPrincipal(trace, principal) {
  if (principal === void 0) return;
  validateHostPrincipal(principal);
  if (nonEmpty(principal.actor?.id) !== void 0) {
    trace.actor = { kind: principal.actor.kind, id: safeText(principal.actor.id, "unknown") };
  }
  const agentId = nonEmpty(principal.agent?.id) ?? (principal.actor.kind === "agent" ? nonEmpty(principal.actor.id) : void 0);
  if (agentId !== void 0) trace.agentPrincipal = safeText(agentId, "unknown");
  if (principal.onBehalfOf !== void 0) {
    trace.onBehalfOf = principal.onBehalfOf !== null && nonEmpty(principal.onBehalfOf.id) !== void 0 ? { kind: "person", id: principal.onBehalfOf.id.trim() } : null;
  }
  const owner = principal.owner !== void 0 && principal.owner !== null && nonEmpty(principal.owner.id) !== void 0 ? { kind: principal.owner.kind, id: principal.owner.id.trim() } : void 0;
  if (owner !== void 0) trace.owner = owner;
  const payer = trace.onBehalfOf !== null && trace.onBehalfOf !== void 0 && nonEmpty(trace.onBehalfOf.id) !== void 0 ? trace.onBehalfOf.id.trim() : principal.actor?.kind === "person" && nonEmpty(principal.actor.id) !== void 0 ? principal.actor.id.trim() : owner?.id;
  if (payer !== void 0) trace.payer = payer;
  if (principal.project !== void 0 && principal.project !== null) {
    trace.project = principal.project.trim();
    trace.projectRole = principal.projectRole;
  }
  const grants = hostGrantBindings(principal);
  if (grants !== void 0) trace.grants = grants;
  if (principal.claimsVersion !== void 0 && principal.claimsVersion !== null) trace.claimsVersion = principal.claimsVersion;
  if (principal.session !== void 0 && principal.session !== null && nonEmpty(principal.session) !== void 0) {
    trace.sessionID = safeText(principal.session, trace.sessionID);
  }
  if (principal.turn !== void 0 && principal.turn !== null && nonEmpty(principal.turn) !== void 0) trace.turn = safeText(principal.turn, "unknown");
  if (principal.ask !== void 0 && principal.ask !== null && nonEmpty(principal.ask) !== void 0) trace.ask = safeText(principal.ask, "unknown");
  const org = nonEmpty(principal.org) ?? (owner?.kind === "org" ? owner.id : void 0);
  if (org !== void 0) trace.org = org;
  const plan = nonEmpty(principal.plan);
  if (plan !== void 0) trace.plan = plan;
  const app = nonEmpty(principal.app);
  if (app !== void 0) trace.app = app;
  const host = nonEmpty(principal.host);
  if (host !== void 0) trace.host = host;
}
function countOf(value) {
  return plain3(value) && Array.isArray(value["events"]) ? value["events"].length : 0;
}
function successType(entry) {
  if (entry.item.plans === true) return "plugin.plan";
  return isMutatingMethod(entry.item) ? "plugin.commit" : "plugin.read";
}
function extractCostLines(value, pluginName, vendorId, defaultPriceVersion, trace) {
  if (!plain3(value) || !plain3(value["cost"])) return [];
  const rawCost = value["cost"];
  const baseContext = {
    payer: nonEmpty(trace.payer) ?? null,
    org: nonEmpty(trace.org) ?? null,
    plan: nonEmpty(trace.plan) ?? null,
    app: nonEmpty(trace.app) ?? null,
    host: nonEmpty(trace.host) ?? null,
    agent: nonUnknown(trace.agentPrincipal) ?? nonUnknown(trace.agent) ?? null,
    session: nonUnknown(trace.sessionID) ?? null,
    request_id: nonEmpty(rawCost["request_id"]) ?? nonEmpty(trace.requestId) ?? null
  };
  const defaultProvider = nonEmpty(rawCost["provider"]) ?? (nonEmpty(vendorId) ?? null);
  const defaultCurrency = typeof rawCost["currency"] === "string" && CURRENCY_RE.test(rawCost["currency"]) ? rawCost["currency"] : "usd";
  const defaultVersion = nonEmpty(rawCost["price_version"]) ?? defaultPriceVersion;
  if (Array.isArray(rawCost["lines"]) && rawCost["lines"].length > 0) {
    const out = [];
    for (const item of rawCost["lines"]) {
      if (!plain3(item)) continue;
      const amount = nonNegFinite(item["cost"]) ?? nonNegFinite(item["usd"]);
      const quantity2 = finiteNumber(item["quantity"]);
      const meter2 = nonEmpty(item["meter"]);
      if (amount === void 0 || quantity2 === void 0 || meter2 === void 0) continue;
      const unitPrice2 = item["unit_price"] === null ? null : finiteNumber(item["unit_price"]) ?? (quantity2 > 0 ? amount / quantity2 : null);
      out.push({
        payer: baseContext.payer,
        org: baseContext.org,
        plan: baseContext.plan,
        app: baseContext.app,
        service: nonEmpty(item["service"]) ?? pluginName,
        meter: meter2,
        quantity: quantity2,
        unit_price: unitPrice2,
        cost: amount,
        currency: typeof item["currency"] === "string" && CURRENCY_RE.test(item["currency"]) ? item["currency"] : defaultCurrency,
        provider: nonEmpty(item["provider"]) ?? defaultProvider,
        sub_provider: nonEmpty(item["sub_provider"]) ?? nonEmpty(rawCost["sub_provider"]) ?? null,
        model: nonEmpty(item["model"]) ?? nonEmpty(rawCost["model"]) ?? null,
        price_version: nonEmpty(item["price_version"]) ?? defaultVersion,
        request_id: nonEmpty(item["request_id"]) ?? baseContext.request_id,
        host: baseContext.host,
        agent: baseContext.agent,
        session: baseContext.session
      });
    }
    return out;
  }
  const units = Array.isArray(rawCost["units"]) ? rawCost["units"].filter(plain3) : [];
  if (units.length > 0 && units.every((unit) => nonNegFinite(unit["usd"]) !== void 0 || nonNegFinite(unit["cost"]) !== void 0)) {
    return units.map((unit) => {
      const amount = nonNegFinite(unit["cost"]) ?? nonNegFinite(unit["usd"]);
      const quantity2 = finiteNumber(unit["quantity"]) ?? finiteNumber(unit["count"]) ?? 1;
      const per = nonEmpty(unit["meter"]) ?? nonEmpty(unit["per"]) ?? "provider.charge";
      const unitPrice2 = unit["unit_price"] === null ? null : finiteNumber(unit["unit_price"]) ?? (quantity2 > 0 ? amount / quantity2 : null);
      return {
        ...baseContext,
        service: nonEmpty(rawCost["service"]) ?? pluginName,
        meter: per.includes(".") ? per : `api.${per}`,
        quantity: quantity2,
        unit_price: unitPrice2,
        cost: amount,
        currency: defaultCurrency,
        provider: defaultProvider,
        sub_provider: nonEmpty(rawCost["sub_provider"]) ?? null,
        model: nonEmpty(rawCost["model"]) ?? null,
        price_version: defaultVersion
      };
    });
  }
  const usd = nonNegFinite(rawCost["usd"]) ?? nonNegFinite(rawCost["cost"]);
  if (usd === void 0) return [];
  const quantity = finiteNumber(rawCost["quantity"]) ?? (units.length > 0 ? units.reduce((sum, unit) => sum + (finiteNumber(unit["count"]) ?? finiteNumber(unit["quantity"]) ?? 0), 0) : 1);
  const firstPer = units.length === 1 ? nonEmpty(units[0]["per"]) : void 0;
  const meter = nonEmpty(rawCost["meter"]) ?? (firstPer !== void 0 ? `api.${firstPer}` : "provider.charge");
  const unitPrice = rawCost["unit_price"] === null ? null : finiteNumber(rawCost["unit_price"]) ?? (quantity > 0 ? usd / quantity : null);
  return [
    {
      ...baseContext,
      service: nonEmpty(rawCost["service"]) ?? pluginName,
      meter,
      quantity,
      unit_price: unitPrice,
      cost: usd,
      currency: defaultCurrency,
      provider: defaultProvider,
      sub_provider: nonEmpty(rawCost["sub_provider"]) ?? null,
      model: nonEmpty(rawCost["model"]) ?? null,
      price_version: defaultVersion
    }
  ];
}
function subjectsOf(trace) {
  const out = {};
  if (nonUnknown(trace.agent) !== void 0) out["agent"] = safeText(trace.agent, "agent");
  if (nonUnknown(trace.sessionID) !== void 0) out["session"] = safeText(trace.sessionID, "session");
  if (nonEmpty(trace.payer) !== void 0) out["acct"] = trace.payer.trim();
  if (nonEmpty(trace.org) !== void 0) out["org"] = trace.org.trim();
  if (nonEmpty(trace.host) !== void 0) out["host"] = trace.host.trim();
  if (nonUnknown(trace.turn) !== void 0) out["turn"] = safeText(trace.turn, "turn");
  return Object.keys(out).length === 0 ? void 0 : out;
}
function createRegisterTelemetry(manifest, wiring) {
  const name = manifest.plugin.name;
  const version = safeText(wiring?.version ?? "", "unknown");
  const deployment = wiring?.deployment !== void 0 && wiring.deployment.trim() !== "" ? safeText(wiring.deployment, "") : void 0;
  const failClosed = wiring?.failClosed === "all" ? "all" : "acts";
  const source = {
    component: name,
    version,
    ...deployment === void 0 || deployment === "" ? {} : { deployment }
  };
  const defaultPriceVersion = version !== "unknown" ? version : "provider-reported";
  let log;
  try {
    log = createEventLog({ path: wiring?.path ?? defaultEventLogPath(name) });
  } catch {
    log = void 0;
  }
  return {
    requireWritable(entry) {
      const mustWrite = isMutatingMethod(entry.item) || failClosed === "all";
      if (!mustWrite) return;
      if (log === void 0 || !log.checkWritable()) {
        throw new RegisterError(
          refusal("UNAVAILABLE", `${name}.${entry.name} cannot run because the telemetry spool cannot be written`, "Make the plugin's telemetry spool writable, then try again.")
        );
      }
    },
    record(call) {
      const isAct = isMutatingMethod(call.entry.item);
      const isRefusal = call.outcome !== "ok";
      const mustPersist = isAct && !isRefusal || failClosed === "all";
      if (log === void 0) {
        if (mustPersist) {
          throw new RegisterError(
            refusal("UNAVAILABLE", `${name}.${call.entry.name} could not write its audit record`, "Make the plugin's telemetry spool writable, then try again.")
          );
        }
        return;
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const subjects = subjectsOf(call.trace);
      const traceparent = isTraceparent(call.trace.traceparent) ? call.trace.traceparent : startTraceparent();
      const tracestate = call.trace.tracestate !== void 0 && isTracestate(call.trace.tracestate) ? call.trace.tracestate : void 0;
      let eventWriteOk = true;
      try {
        const type = isRefusal ? "plugin.refused" : successType(call.entry);
        const fields = {
          method: call.entry.name,
          method_class: call.entry.item.class,
          effect: call.entry.item.effect ?? "none",
          account: safeText(call.trace.account, "default"),
          consumer: safeText(call.trace.consumer, "unknown"),
          allowed_by: call.trace.allowedBy,
          outcome: call.outcome,
          duration_ms: Math.max(0, Math.round(call.durationMs))
        };
        const intent = safeIntent(call.trace.intent);
        if (intent !== void 0) fields["intent"] = intent;
        if (nonUnknown(call.trace.agentPrincipal) !== void 0) fields["agent_id"] = safeText(call.trace.agentPrincipal, "unknown");
        if (nonEmpty(call.trace.project) !== void 0) fields["project_id"] = safeText(call.trace.project, "project");
        if (call.trace.projectRole !== void 0) fields["project_role"] = call.trace.projectRole;
        if (type === "plugin.read") fields["count"] = countOf(call.value);
        if (isRefusal && call.problem !== void 0) {
          fields["problem_code"] = call.problem.code;
          fields["problem_path"] = call.problem.path;
          fields["problem_count"] = call.problem.count;
          if (call.problem.unknownKeyCount !== void 0 && call.problem.unknownKeyCount > 0) {
            fields["unknown_key_count"] = call.problem.unknownKeyCount;
          }
        }
        const event = createEvent({
          type,
          version: 1,
          source,
          ...subjects === void 0 ? {} : { subjects },
          traceparent,
          ...tracestate === void 0 ? {} : { tracestate },
          time: now,
          fields
        });
        eventWriteOk = log.append(event).ok;
      } catch {
        eventWriteOk = false;
      }
      if (!isRefusal && call.replayed !== true && call.entry.item.plans !== true) {
        for (const line of extractCostLines(call.value, name, manifest.plugin.vendor.id, defaultPriceVersion, call.trace)) {
          try {
            const costEvent = createEvent({
              type: "cost.line@2",
              source,
              ...subjects === void 0 ? {} : { subjects },
              traceparent,
              ...tracestate === void 0 ? {} : { tracestate },
              time: now,
              fields: line
            });
            const res = log.append(costEvent);
            if (!res.ok) eventWriteOk = false;
          } catch {
            eventWriteOk = false;
          }
        }
      }
      let auditWriteOk = true;
      if (isAct || isRefusal) {
        const auditOutcome = call.outcome === "ok" ? "allowed" : call.outcome === "PERMISSION_DENIED" || call.outcome === "GRANT_INVALID" ? "denied" : "failed";
        const auditRes = log.appendAudit({
          source,
          ...subjects === void 0 ? {} : { subjects },
          traceparent,
          ...tracestate === void 0 ? {} : { tracestate },
          record: {
            chain: `plugin:${name}`,
            at: now,
            actor: call.trace.actor ?? { kind: "agent", id: safeText(call.trace.agent, "unknown") },
            on_behalf_of: call.trace.onBehalfOf ?? null,
            agent_id: nonUnknown(call.trace.agentPrincipal) ?? null,
            project_id: nonEmpty(call.trace.project) ?? null,
            project_role: call.trace.projectRole ?? null,
            session_id: nonUnknown(call.trace.sessionID) ?? null,
            turn_id: nonUnknown(call.trace.turn) ?? null,
            ask_id: nonEmpty(call.trace.ask) ?? null,
            grants: call.trace.grants === void 0 || call.trace.grants.length === 0 ? null : call.trace.grants.map((grant) => ({ grant_id: grant.grantId, grant_rev: grant.grantRev })),
            claims_version: call.trace.claimsVersion ?? null,
            action: `plugin.${name}.${call.entry.name}`,
            resource: { type: "plugin_method", id: `${name}.${call.entry.name}:${safeText(call.trace.account, "default")}` },
            outcome: auditOutcome,
            reason: call.outcome === "ok" ? null : call.outcome,
            request_id: call.trace.requestId ?? null
          }
        });
        auditWriteOk = auditRes.ok;
      }
      if (mustPersist && (!eventWriteOk || !auditWriteOk)) {
        throw new RegisterError(
          refusal("UNAVAILABLE", `${name}.${call.entry.name} could not write its audit record`, "Make the plugin's telemetry spool writable, then try again.")
        );
      }
    }
  };
}

// src/register/rpc.ts
var FAILED = {
  type: "object",
  properties: {
    code: { type: "string" },
    next: { type: "string" },
    retryAfterSec: { type: "number", minimum: 0 },
    account: { type: "string", minLength: 1 },
    shortfall: {
      type: "object",
      properties: {
        what: { type: "string", minLength: 1 },
        fix: { type: "string", enum: [...SHORTFALL_FIXES] },
        signIn: { type: "object", additionalProperties: true }
      },
      required: ["what", "fix"],
      additionalProperties: false
    }
  },
  required: ["code", "next"],
  additionalProperties: false
};
var plain4 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function trustedSchema(source) {
  const schema = { ...source };
  Object.defineProperty(schema, "~standard", {
    enumerable: false,
    value: {
      version: 1,
      vendor: "plugin-contract",
      validate(value) {
        const checked = validate(source, value);
        return checked.ok ? { value: checked.value } : { issues: checked.problems.map((message) => ({ message })) };
      }
    }
  });
  return schema;
}
function strictEnvelope(input) {
  return trustedSchema({
    type: "object",
    properties: {
      sessionID: { type: "string", minLength: 1 },
      input,
      grant: { type: "string", minLength: 1 },
      consumer: { type: "string", minLength: 1 },
      traceparent: { type: "string", minLength: 1 },
      tracestate: { type: "string", minLength: 1 }
    },
    required: ["sessionID", "input"],
    additionalProperties: false
  });
}
function grantAct(environment, entry) {
  const owners = environment.manifest.actions.filter((action) => action.commit === entry.name);
  if (owners.length > 1) {
    throw new RegisterError(
      refusal("OPTIONS_INVALID", `${environment.name} declares more than one action for the commit ${entry.name}`, "Give each action one unambiguous commit method.")
    );
  }
  return owners[0]?.id ?? methodAction(environment.name, entry.name);
}
function requiresExplicitConfirmation(environment, entry) {
  if (entry.item.effect === "ask" || entry.item.effect === "deny") return true;
  return environment.manifest.sources.some(
    (candidate) => candidate.method === entry.name && (candidate.cost.class === "metered" || candidate.cost.class === "billed")
  );
}
function grantActions(environment) {
  const actions = {};
  for (const entry of environment.entries) {
    const rule = requiresExplicitConfirmation(environment, entry) ? "required" : confirmationRule(environment.manifest, entry.name);
    actions[grantAct(environment, entry)] = rule;
  }
  return actions;
}
async function rulesOf(context, sessionID) {
  let info;
  try {
    info = await context.session.get({ sessionID });
  } catch {
    throw new RegisterError(refusal("UNAVAILABLE", `there is no session '${sessionID}' in this location`, "Pass a session that exists, or create one first."));
  }
  if (info.agent === void 0 || info.agent === "") {
    throw new RegisterError(refusal("PERMISSION_DENIED", `session '${sessionID}' names no agent`, "Use a session with an agent, so its rules can decide the call."));
  }
  let agent;
  try {
    agent = await context.agent.get({ agentID: info.agent });
  } catch {
    throw new RegisterError(refusal("PERMISSION_DENIED", `session '${sessionID}' names the agent '${info.agent}', which does not exist in this location`, "Use a session whose agent exists."));
  }
  const sessionRules = [...info.permissions ?? []];
  return { agent: info.agent, rules: [...agent.data.permissions, ...sessionRules], sessionRules };
}
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
var RULE_WILDCARD = /[*?]/;
var NUMERIC_STRING = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
var SPECIAL_NUMERIC_STRING = /^(?:[+-]?(?:infinity|nan)|[+-]?0[xbo][0-9a-f]+)$/i;
function matchSourceForCall(manifest, methodName, input) {
  const candidates = manifest.sources.filter((candidate) => candidate.method === methodName && (candidate.kind === "events" || candidate.kind === "snapshot"));
  const matched = candidates.filter((candidate) => {
    if (candidate.input === void 0) return true;
    for (const [key, expected] of Object.entries(candidate.input)) {
      if (expected === void 0) return false;
      if (!Object.hasOwn(input, key) || input[key] === void 0) return false;
      try {
        if (canonicalJson(input[key]) !== canonicalJson(expected)) return false;
      } catch {
        return false;
      }
    }
    return true;
  });
  if (matched.length <= 1) return matched[0];
  const keySetOf = (source) => source.input === void 0 ? [] : Object.keys(source.input);
  const isStrictSuperset = (more, less) => {
    const moreKeys = new Set(keySetOf(more));
    const lessKeys = keySetOf(less);
    if (moreKeys.size <= lessKeys.length) return false;
    return lessKeys.every((key) => moreKeys.has(key));
  };
  const winners = matched.filter((candidate) => matched.every((other) => other === candidate || isStrictSuperset(candidate, other)));
  return winners.length === 1 ? winners[0] : void 0;
}
function isFencedSourceSession(environment, source, account, sessionRules) {
  if (sessionRules.length < 2) return false;
  if (accountProblem(account) !== void 0) return false;
  const first = sessionRules[0];
  if (first.action !== "*" || first.resource !== "*" || first.effect !== "deny") return false;
  const liveAccounts = environment.getAccounts?.() ?? environment.accounts;
  const aliasSet = new Set(liveAccounts.map((profile) => profile.alias));
  if (environment.manifest.accounts === void 0 && aliasSet.size === 0) aliasSet.add(DEFAULT_ALIAS);
  if (!aliasSet.has(account)) return false;
  const aliases = [...aliasSet];
  const expectedAction = methodAction(environment.name, source.method);
  const allowedOpKeys = /* @__PURE__ */ new Set();
  for (const operation of source.operations ?? []) {
    const rule = operationRule(source, operation, account, aliases);
    if (!rule.ok) return false;
    allowedOpKeys.add(`${rule.value.action}\0${rule.value.resource}`);
  }
  let sawMethodWildcard = false;
  let sawMethodAccount = false;
  let sawOpBound = false;
  for (const rule of sessionRules.slice(1)) {
    if (rule.effect !== "allow") return false;
    if (RULE_WILDCARD.test(rule.action)) return false;
    if (rule.action === expectedAction) {
      if (rule.resource === "*") {
        sawMethodWildcard = true;
        continue;
      }
      if (rule.resource === `${account}:*` || rule.resource === account) {
        sawMethodAccount = true;
        continue;
      }
      return false;
    }
    if (rule.resource !== "*" && RULE_WILDCARD.test(rule.resource)) return false;
    if (allowedOpKeys.has(`${rule.action}\0${rule.resource}`)) {
      sawOpBound = true;
      continue;
    }
    return false;
  }
  if (sawMethodWildcard && sawMethodAccount) return false;
  return sawMethodWildcard && sawOpBound || sawMethodAccount;
}
function isConfiguredLimitValue(value) {
  if (typeof value === "number") return Number.isFinite(value) && value > 0;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) return false;
    if (SPECIAL_NUMERIC_STRING.test(trimmed)) return false;
    if (NUMERIC_STRING.test(trimmed)) {
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) && parsed > 0;
    }
    return true;
  }
  return false;
}
function missingUserDailyLimitFields(options, account, limit) {
  const fields = limit.fields;
  if (fields === void 0 || fields.length === 0) return [];
  const accountsOpt = isPlainObject(options?.["accounts"]) ? options["accounts"] : void 0;
  const acctOpt = accountsOpt !== void 0 && Object.hasOwn(accountsOpt, account) && isPlainObject(accountsOpt[account]) ? accountsOpt[account] : void 0;
  const missing = [];
  for (const field of fields) {
    if (acctOpt !== void 0 && Object.hasOwn(acctOpt, field)) {
      if (!isConfiguredLimitValue(acctOpt[field])) missing.push(field);
      continue;
    }
    const hasTop = options !== void 0 && Object.hasOwn(options, field) && isConfiguredLimitValue(options[field]);
    if (!hasTop) missing.push(field);
  }
  return missing;
}
async function verify(environment, wiring, request, entry, account, consumer) {
  const token = request["grant"];
  if (typeof token !== "string" || token === "") return { ok: false, refusal: refusal("GRANT_INVALID", "the grant is not a token", "Pass the grant the host signed, or use a permission ask."), code: "GRANT_MALFORMED" };
  if (consumer.trim() === "") return { ok: false, refusal: refusal("GRANT_INVALID", "the grant names no consumer", "Pass the consumer the grant was issued to."), code: "GRANT_CLAIMS_INVALID" };
  const checked = await verifyGrantProof({
    grant: token,
    input: request["input"],
    act: grantAct(environment, entry),
    actions: grantActions(environment),
    keys: wiring.keys,
    audience: wiring.audience,
    consumer,
    capability: methodAction(environment.name, entry.name),
    account,
    ...wiring.scope === void 0 ? {} : { scope: wiring.scope },
    manifest: environment.hash,
    now: wiring.now?.() ?? Math.floor(Date.now() / 1e3)
  });
  return checked.ok ? { ok: true, account: checked.claims.account, claims: checked.claims } : { ok: false, refusal: refusal("GRANT_INVALID", checked.reason, "Ask the host to issue a fresh grant for this action and input."), code: checked.code };
}
async function invoke(context, environment, level, entry, wiring, raw, rpc, freshAsks, grantedCalls, bus) {
  let prepared;
  const callUUID = randomUUID2();
  const callID = `rpc:${callUUID}`;
  const trace = resolveCallTrace(
    { sessionID: "unknown", agent: "unknown", consumer: "unknown" },
    environment.telemetryWiring,
    [
      rpc,
      plain4(raw) ? { traceparent: raw["traceparent"], tracestate: raw["tracestate"] } : void 0
    ],
    `rpc_${callUUID}`
  );
  const started = performance.now();
  let recorded = false;
  try {
    if (!plain4(raw)) {
      throw new RegisterError(
        attachInputProblem(refusal("INPUT_INVALID", "the RPC envelope must be an object", `Pass {"sessionID":"<session>","input":<the method's input>}.`), {
          code: "invalid_type",
          path: "/",
          count: 1
        })
      );
    }
    const claimedSessionID = raw["sessionID"];
    if (typeof claimedSessionID !== "string" || claimedSessionID === "") {
      throw new RegisterError(
        attachInputProblem(refusal("INPUT_INVALID", "the RPC envelope needs a sessionID", "Pass the session the call runs as."), {
          code: typeof claimedSessionID !== "string" ? "invalid_type" : "too_small",
          path: "/sessionID",
          count: 1
        })
      );
    }
    const input = raw["input"];
    if (!plain4(input)) {
      throw new RegisterError(
        attachInputProblem(refusal("INPUT_INVALID", "the RPC envelope needs an input object", "Pass the method's input as the envelope's input."), {
          code: "invalid_type",
          path: "/input",
          count: 1
        })
      );
    }
    const authenticateInvocation = environment.authenticateInvocation;
    const claimedConsumer = typeof raw["consumer"] === "string" && raw["consumer"] !== "" ? raw["consumer"] : void 0;
    let sessionID;
    let resolved;
    let consumer;
    let messageID;
    if (authenticateInvocation !== void 0) {
      let authenticated;
      try {
        authenticated = await authenticateInvocation({
          package: environment.executionPackage,
          plugin: environment.name,
          manifest: environment.hash,
          method: entry.name,
          door: "rpc",
          claimedSessionID,
          ...claimedConsumer === void 0 ? {} : { claimedConsumer }
        });
      } catch {
        authenticated = void 0;
      }
      if (authenticated === void 0 || typeof authenticated !== "object" || authenticated === null || typeof authenticated.sessionID !== "string" || authenticated.sessionID.trim() === "" || typeof authenticated.agent !== "string" || authenticated.agent.trim() === "" || typeof authenticated.consumer !== "string" || authenticated.consumer.trim() === "") {
        throw new RegisterError(
          refusal(
            "PERMISSION_DENIED",
            `${environment.name}.${entry.name} has no authenticated RPC invocation`,
            "Authenticate the session, agent and consumer in the trusted host loader before the call."
          )
        );
      }
      if (claimedConsumer !== void 0 && claimedConsumer !== authenticated.consumer) {
        throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} RPC consumer does not match the authenticated invocation`, "Use the consumer the host authenticated."));
      }
      sessionID = authenticated.sessionID;
      resolved = await rulesOf(context, sessionID);
      if (resolved.agent !== authenticated.agent) {
        throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} authenticated agent does not match the session agent`, "Authenticate the session and agent together in the host loader."));
      }
      consumer = authenticated.consumer;
      messageID = typeof authenticated.messageID === "string" && authenticated.messageID.trim() !== "" ? authenticated.messageID : "msg_rpc";
    } else {
      sessionID = claimedSessionID;
      resolved = await rulesOf(context, sessionID);
      consumer = claimedConsumer ?? resolved.agent;
      messageID = "msg_rpc";
    }
    trace.sessionID = sessionID;
    trace.agent = resolved.agent;
    trace.consumer = consumer;
    const hostPrincipal = await resolveHostPrincipal(environment, { sessionID, agent: resolved.agent, messageID });
    applyHostPrincipal(trace, hostPrincipal);
    if (entry.item.effect === "deny") {
      throw new RegisterError(declined(`${environment.name}.${entry.name} is off under the plugin's access setting`));
    }
    const authorization = {
      consumer,
      ...hostPrincipal === void 0 ? {} : { principal: hostPrincipal },
      sessionID,
      agent: resolved.agent,
      messageID,
      door: "rpc"
    };
    const mutating = isMutatingMethod(entry.item);
    const kind = entry.item.commits !== void 0 ? "a commit" : `a ${entry.item.class}`;
    const actionCommit = environment.manifest.actions.some((action) => action.commit === entry.name);
    let fresh = false;
    let granted = false;
    let grantClaims;
    let policyEffect;
    if (mutating && level === "read-only") {
      throw new RegisterError(declined(`${environment.name}.${entry.name} is ${kind} and the plugin's access is read-only`));
    }
    if (raw["grant"] !== void 0) {
      if (wiring === void 0) throw new RegisterError(refusal("GRANT_INVALID", "this plugin has no grant verifier, so it cannot accept a grant", "Use a permission ask in a session, or configure the plugin's grant verifier."));
      prepared = await prepareCall(environment, entry, input, authorization, true);
      trace.account = prepared.account;
      if (prepared.intent !== void 0) trace.intent = prepared.intent;
      const checked = await verify(environment, wiring, raw, entry, prepared.account, authorization.consumer);
      if (!checked.ok) {
        const failure = entry.item.commits !== void 0 && checked.code === "GRANT_ACCOUNT_MISMATCH" ? refusal("ACCOUNT_MISMATCH", "the grant names another account than the plan", "Issue the grant for the account the plan was made for.") : checked.refusal;
        throw new RegisterError(failure);
      }
      grantClaims = checked.claims;
      if (callEffect(environment.name, entry, prepared.account, resolved.rules) === "deny") {
        throw new RegisterError(declined(`${environment.name}.${entry.name} is denied for this session's agent`));
      }
      trace.allowedBy = "grant";
      granted = true;
    } else {
      prepared = await prepareCall(environment, entry, input, authorization);
      trace.account = prepared.account;
      if (prepared.intent !== void 0) trace.intent = prepared.intent;
      const effect = callEffect(environment.name, entry, prepared.account, resolved.rules);
      policyEffect = effect;
      if (effect === "deny") throw new RegisterError(declined(`${environment.name}.${entry.name} is denied for this session's agent`));
      fresh = level === "ask-changes" && mutating;
    }
    if (prepared === void 0) throw new RegisterError(refusal("UNAVAILABLE", "the RPC call prepared no input", "Try again; if it keeps failing, check the plugin's status."));
    let fencedSourceOperations;
    if (!mutating && !actionCommit && entry.item.commits === void 0 && entry.item.plans !== true && raw["grant"] === void 0) {
      const matchedSource = matchSourceForCall(environment.manifest, entry.name, prepared.input);
      if (matchedSource !== void 0 && isFencedSourceSession(environment, matchedSource, prepared.account, resolved.sessionRules)) {
        if (matchedSource.cost.class !== "free" && matchedSource.dailyLimit !== void 0 && "required" in matchedSource.dailyLimit && matchedSource.dailyLimit.required === true) {
          if (matchedSource.dailyLimit.fields === void 0 || matchedSource.dailyLimit.fields.length === 0) {
            throw new RegisterError(
              refusal(
                "PERMISSION_DENIED",
                `Background read refused because ${matchedSource.id} requires a user-configured daily limit before background reads run.`,
                "Declare dailyLimit.fields and have the person configure those settings before enabling background reads."
              )
            );
          }
          const missing = missingUserDailyLimitFields(environment.options, prepared.account, matchedSource.dailyLimit);
          if (missing.length > 0) {
            throw new RegisterError(
              refusal(
                "PERMISSION_DENIED",
                `Background read refused because ${matchedSource.id} requires ${missing.join(", ")} to be set by the person first.`,
                `Set ${missing.join(", ")} in plugin settings for this account before enabling background reads.`
              )
            );
          }
        }
        fresh = false;
        fencedSourceOperations = (matchedSource.operations ?? []).map(String);
      }
    }
    const source = { type: "tool", messageID, id: callID };
    const freshKey = freshAskScopeKey(sessionID, methodAction(environment.name, entry.name), resourcesFor(entry, prepared.account));
    if (fresh) {
      freshAsks.add(callID);
      holdFreshAskScope(environment, freshKey);
    }
    if (granted) grantedCalls.add(callID);
    try {
      await gate(context, environment.name, entry, { sessionID, agent: resolved.agent, messageID, id: callID, signal: rpc.signal }, prepared.account, {
        save: false,
        forced: fresh,
        input: permissionInputSummary(prepared.input, {
          ...prepared.account === "" ? {} : { account: prepared.account },
          ...prepared.plan === void 0 ? {} : { plan: prepared.plan }
        }),
        source
      });
      if (!granted) trace.allowedBy = policyEffect === "ask" || fresh ? "ask" : "rule";
    } catch (error) {
      throw new RegisterError(permissionRefusal(error, `${environment.name}.${entry.name}`));
    } finally {
      if (fresh) {
        freshAsks.delete(callID);
        releaseFreshAskScope(environment, freshKey);
      }
      if (granted) grantedCalls.delete(callID);
    }
    environment.telemetry.requireWritable(entry);
    const id = `rpc:${randomUUID2()}`;
    const { value, replayed } = await execute(
      environment,
      entry,
      prepared,
      {
        sessionID,
        agent: resolved.agent,
        messageID,
        id,
        signal: rpc.signal,
        progress: async () => {
        },
        door: "rpc",
        traceparent: trace.traceparent,
        ...trace.tracestate === void 0 ? {} : { tracestate: trace.tracestate }
      },
      bus,
      hostPrincipal,
      authorization,
      grantClaims,
      { asked: fresh || policyEffect === "ask", ...fencedSourceOperations === void 0 ? {} : { fencedSourceOperations } }
    );
    const answer = value === void 0 ? null : JSON.parse(JSON.stringify(value));
    recorded = true;
    await recordCallOutcome(environment, trace.sessionID, entry.name, void 0);
    environment.telemetry.record({ entry, door: "rpc", trace, outcome: "ok", durationMs: performance.now() - started, value: answer, replayed });
    return answer;
  } catch (error) {
    if (prepared?.reservation !== void 0) {
      try {
        environment.execution.release(prepared.reservation);
      } catch {
      }
    }
    const own = refusalOf(error);
    const rawFailure = own ?? refusal("UNAVAILABLE", "the RPC call failed", RECONCILIATION_NEXT);
    const problem = inputProblemOf(rawFailure);
    const failure = await recordCallOutcome(environment, trace.sessionID, entry.name, rawFailure);
    if (!recorded) {
      try {
        environment.telemetry.record({
          entry,
          door: "rpc",
          trace,
          outcome: failure.code,
          durationMs: performance.now() - started,
          ...problem === void 0 ? {} : { problem }
        });
      } catch {
      }
    }
    return rpc.error("failed", failure.message, {
      code: failure.code,
      next: failure.next,
      ...failure.retryAfterSec === void 0 ? {} : { retryAfterSec: failure.retryAfterSec },
      ...failure.account === void 0 ? {} : { account: failure.account },
      ...failure.shortfall === void 0 ? {} : { shortfall: failure.shortfall }
    });
  }
}
async function installRpc(context, environment, level, wiring, bus) {
  const methods = {};
  const handlers = {};
  const freshAsks = environment.freshAsks;
  const freshAskScopes = environment.freshAskScopes;
  const grantedCalls = environment.grantedCalls;
  for (const entry of environment.entries) {
    methods[entry.name] = { input: strictEnvelope(entry.input), output: trustedSchema(entry.output), errors: { failed: FAILED } };
    handlers[entry.name] = (raw, call) => invoke(context, environment, level, entry, wiring, raw, call, freshAsks, grantedCalls, bus);
  }
  const events = Object.fromEntries(Object.entries(busEvents(environment.name)).filter(([event]) => Object.hasOwn(environment.manifest.events, event)));
  const definition = { id: environment.name, methods, events };
  const hook = await context.permission.hook("evaluate", (event) => {
    if (event.effect === "deny") return;
    const scopeKey = typeof event.sessionID === "string" && typeof event.action === "string" && event.resources !== void 0 ? freshAskScopeKey(event.sessionID, event.action, event.resources) : void 0;
    const fresh = event.source !== void 0 && freshAsks.has(event.source.id) || (scopeKey !== void 0 ? freshAskScopes.has(scopeKey) : freshAskScopes.size > 0);
    if (fresh) {
      event.effect = "ask";
    } else if (event.source !== void 0 && grantedCalls.has(event.source.id)) {
      event.effect = "allow";
    }
  });
  let registration;
  try {
    registration = await context.rpc.register(definition, handlers);
  } catch (error) {
    await hook.dispose().catch(() => void 0);
    throw error;
  }
  return {
    events: registration.events,
    async dispose() {
      await hook.dispose().catch(() => void 0);
      await registration.dispose();
    }
  };
}

// src/register/tools.ts
function textOf(value) {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
function textAnswerOf(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return void 0;
  const answer = value;
  const keys = Object.keys(answer);
  if (!keys.includes("content") || typeof answer["content"] !== "string") return void 0;
  const content = answer["content"];
  if (keys.length === 1) return { content };
  if (keys.length !== 2 || !keys.includes("metadata")) return void 0;
  const metadata = answer["metadata"];
  if (metadata === void 0) return { content };
  if (typeof metadata !== "object" || metadata === null || Array.isArray(metadata)) return void 0;
  return { content, metadata };
}
function codemodeFor(entry) {
  return entry.item.pinned === true ? { pinned: true } : true;
}
function toolRegistrations(environment, context, bus) {
  return environment.entries.map((entry) => ({
    name: entry.name,
    description: entry.handler.description,
    input: entry.input,
    output: entry.output,
    options: { namespace: environment.name, permission: `${environment.name}.${entry.name}`, codemode: codemodeFor(entry) },
    async execute(raw, callContext) {
      let prepared;
      const door = callContext.codemode === true ? "codemode" : "tool";
      const trace = resolveCallTrace(
        {
          sessionID: callContext.sessionID,
          agent: callContext.agent,
          consumer: callContext.agent.trim() === "" ? "unknown" : callContext.agent
        },
        environment.telemetryWiring,
        [callContext],
        callContext.id
      );
      const started = performance.now();
      let effect = "allow";
      let recorded = false;
      try {
        const hostPrincipal = await resolveHostPrincipal(environment, {
          sessionID: callContext.sessionID,
          agent: callContext.agent,
          messageID: callContext.messageID
        });
        applyHostPrincipal(trace, hostPrincipal);
        if (entry.item.effect === "deny") {
          throw new RegisterError(declined(`${environment.name}.${entry.name} is off under the plugin's access setting`));
        }
        const mutatingEntry = isMutatingMethod(entry.item);
        if (environment.access.level === "read-only" && mutatingEntry) {
          const kind = entry.item.commits !== void 0 ? "a commit" : `a ${entry.item.class}`;
          throw new RegisterError(declined(`${environment.name}.${entry.name} is ${kind} and the plugin's access is read-only`));
        }
        const authorization = {
          consumer: trace.consumer,
          ...hostPrincipal === void 0 ? {} : { principal: hostPrincipal },
          sessionID: callContext.sessionID,
          agent: callContext.agent,
          messageID: callContext.messageID,
          door
        };
        prepared = await prepareCall(environment, entry, raw, authorization);
        trace.account = prepared.account;
        if (prepared.intent !== void 0) trace.intent = prepared.intent;
        try {
          const resolved = await rulesOf(context, callContext.sessionID);
          effect = callEffect(environment.name, entry, prepared.account, resolved.rules);
        } catch {
        }
        const forceFreshAsk = environment.access.level === "ask-changes" && mutatingEntry;
        const freshKey = freshAskScopeKey(callContext.sessionID, methodAction(environment.name, entry.name), resourcesFor(entry, prepared.account));
        if (forceFreshAsk) {
          environment.freshAsks.add(callContext.id);
          holdFreshAskScope(environment, freshKey);
        }
        try {
          await gate(context, environment.name, entry, callContext, prepared.account, {
            save: !forceFreshAsk,
            forced: forceFreshAsk,
            input: permissionInputSummary(prepared.input, {
              ...prepared.account === "" ? {} : { account: prepared.account },
              ...prepared.plan === void 0 ? {} : { plan: prepared.plan }
            }),
            source: { type: "tool", messageID: callContext.messageID, id: callContext.id }
          });
        } finally {
          if (forceFreshAsk) {
            environment.freshAsks.delete(callContext.id);
            releaseFreshAskScope(environment, freshKey);
          }
        }
        trace.allowedBy = effect === "ask" || forceFreshAsk ? "ask" : "rule";
        environment.telemetry.requireWritable(entry);
        const { value, replayed } = await execute(environment, entry, prepared, toolCall(callContext, door, trace), bus, hostPrincipal, authorization, void 0, { asked: forceFreshAsk });
        recorded = true;
        await recordCallOutcome(environment, callContext.sessionID, entry.name, void 0);
        environment.telemetry.record({ entry, door, trace, outcome: "ok", durationMs: performance.now() - started, value, replayed });
        const text = textAnswerOf(value);
        return text === void 0 ? { output: value, content: textOf(value) } : { output: value, content: text.content, ...text.metadata === void 0 ? {} : { metadata: text.metadata } };
      } catch (error) {
        if (prepared?.reservation !== void 0) {
          try {
            environment.execution.release(prepared.reservation);
          } catch {
          }
        }
        const rawFailure = error instanceof RegisterError ? error.refusal : permissionRefusal(error, `${environment.name}.${entry.name}`);
        const problem = inputProblemOf(rawFailure);
        const failure = await recordCallOutcome(environment, callContext.sessionID, entry.name, rawFailure);
        if (!recorded) {
          try {
            environment.telemetry.record({
              entry,
              door,
              trace,
              outcome: failure.code,
              durationMs: performance.now() - started,
              ...problem === void 0 ? {} : { problem }
            });
          } catch {
          }
        }
        throw new Error(failure.message);
      }
    }
  }));
}
async function installTools(context, environment, bus) {
  const tools = toolRegistrations(environment, context, bus);
  return await context.tool.transform((raw) => {
    const editor = raw;
    editor.namespace({ name: environment.name, description: environment.manifest.plugin.summary });
    for (const tool of tools) editor.add(tool);
  });
}

// src/register/mcp-guard.ts
import { AsyncLocalStorage as AsyncLocalStorage2 } from "node:async_hooks";
import { randomUUID as randomUUID3 } from "node:crypto";
var RESOURCES = ["*"];
var UNDECLARED_ITEM = { class: "write", accounts: "none" };
var isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var stripMcp2 = (operation) => operation.startsWith("mcp:") ? operation.slice("mcp:".length) : operation;
var cleanSentence = (value) => value.trim().replace(/[.\s]+$/, "");
function forcedScopeOf(sessionID, action, resources = RESOURCES) {
  return `${sessionID ?? ""}\0${action}\0${[...resources].sort().join("\0")}`;
}
function resolveRoute(value, manifest) {
  if (typeof value !== "string") return value;
  if (manifest !== void 0) {
    const action = manifest.actions.find((candidate) => candidate.id === value);
    if (action !== void 0) return { plan: action.preview, commit: action.commit };
  }
  return { guidance: cleanSentence(value) };
}
var SHARED_ALLOWANCES = /* @__PURE__ */ Symbol.for("opencode.plugin-contract.mcp-allowances");
function sharedAllowanceRegistry() {
  const host = globalThis;
  const existing = host[SHARED_ALLOWANCES];
  if (existing !== void 0) return existing;
  const created = { calls: /* @__PURE__ */ new Map() };
  try {
    Object.defineProperty(globalThis, SHARED_ALLOWANCES, { value: created, configurable: true });
  } catch {
    host[SHARED_ALLOWANCES] = created;
  }
  return created;
}
function sharedAllow(callId, action) {
  const calls = sharedAllowanceRegistry().calls;
  const held = calls.get(callId) ?? /* @__PURE__ */ new Map();
  held.set(action, (held.get(action) ?? 0) + 1);
  calls.set(callId, held);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const current = calls.get(callId);
    const count = current?.get(action);
    if (current === void 0 || count === void 0) return;
    if (count > 1) {
      current.set(action, count - 1);
      return;
    }
    current.delete(action);
    if (current.size === 0) calls.delete(callId);
  };
}
function sharedAllows(callId, action) {
  if (callId === void 0 || callId === "") return false;
  return sharedAllowanceRegistry().calls.get(callId)?.has(action) === true;
}
function createMcpActionAllowance(options) {
  const aliases = options.aliases === void 0 || options.aliases.length === 0 ? ["default"] : [...options.aliases];
  const routesByAction = /* @__PURE__ */ new Map();
  const routesByTool = /* @__PURE__ */ new Map();
  const servers = aliases.map((alias) => serverOf(options.plugin, alias, aliases)).filter((server) => server.ok);
  for (const [key, value] of Object.entries(options.routes)) {
    const route = resolveRoute(value, options.manifest);
    routesByTool.set(key, route);
    const isFullAction = servers.some((server) => key.startsWith(`${server.value.replaceAll(".", "_")}_`));
    if (isFullAction) {
      routesByAction.set(key, route);
      continue;
    }
    for (const server of servers) routesByAction.set(toolAction(server.value, key), route);
  }
  return {
    dispatch(callId, action) {
      if (callId === "" || !routesByAction.has(action)) return () => void 0;
      return sharedAllow(callId, action);
    },
    allows(callId, action) {
      return sharedAllows(callId, action);
    },
    routeFor(actionOrTool) {
      return routesByAction.get(actionOrTool) ?? routesByTool.get(actionOrTool);
    },
    actions: [...routesByAction.keys()]
  };
}
var isAllowance = (value) => typeof value === "object" && value !== null && typeof value.allows === "function" && typeof value.dispatch === "function";
function normalizeWiring(wiring) {
  if (wiring === void 0) return {};
  if (isAllowance(wiring)) return { allowance: wiring };
  const held = wiring;
  const allowance = held.actions === void 0 ? void 0 : isAllowance(held.actions) ? held.actions : createMcpActionAllowance(held.actions);
  const localMachine = held.localMachine ?? held.localMachineMcp;
  return {
    ...allowance === void 0 ? {} : { allowance },
    ...localMachine === void 0 ? {} : { localMachine },
    ...held.classifyMcpCall === void 0 ? {} : { classifyMcpCall: held.classifyMcpCall }
  };
}
function guardInstanceWiring(wiring) {
  return wiring?.mcpGuard ?? wiring?.mcpAllowance;
}
function localMachineOf(manifest, wiring) {
  if (typeof wiring?.localMachine === "boolean") return wiring.localMachine;
  const inner = normalizeWiring(guardInstanceWiring(wiring));
  if (typeof inner.localMachine === "boolean") return inner.localMachine;
  return manifest.plugin.localMachine === true;
}
function classifyMcpCallOf(wiring) {
  if (wiring?.classifyMcpCall !== void 0) return wiring.classifyMcpCall;
  return normalizeWiring(guardInstanceWiring(wiring)).classifyMcpCall;
}
function buildModel(manifest, accounts, options) {
  const plugin = manifest.plugin.name;
  const normalized = normalizeWiring(options.wiring);
  const allowance = normalized.allowance;
  const accessLevel = options.accessLevel;
  const classifyMcpCall = options.classifyMcpCall;
  const aliases = manifest.accounts === void 0 ? ["default"] : accounts.map((account) => account.alias);
  const declaredAliases = aliases.length === 0 ? ["default"] : aliases;
  const serverPlaces = [];
  for (const alias of declaredAliases) {
    const server = serverOf(plugin, alias, declaredAliases);
    if (server.ok) serverPlaces.push({ alias, server: server.value, prefix: `${server.value.replaceAll(".", "_")}_` });
  }
  serverPlaces.sort((left, right) => right.prefix.length - left.prefix.length);
  const specific = /* @__PURE__ */ new Map();
  const wildcards = [];
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (!method.startsWith("mcp:")) continue;
    const tool = method.slice("mcp:".length);
    for (const alias of declaredAliases) {
      const server = serverOf(plugin, alias, declaredAliases);
      if (!server.ok) continue;
      const action = toolAction(server.value, tool);
      const row = { method, tool, item, alias, server: server.value };
      if (tool === "*") wildcards.push({ prefix: `${server.value.replaceAll(".", "_")}_`, row });
      else specific.set(action, row);
    }
  }
  const actionSpendOps = /* @__PURE__ */ new Set();
  for (const action of manifest.actions) {
    if (!action.effects.includes("spend")) continue;
    const held = manifest.methods[action.commit];
    for (const operation of held?.operations ?? []) actionSpendOps.add(normalizeToolName(stripMcp2(String(operation))));
  }
  const sourceSpendOps = /* @__PURE__ */ new Set();
  for (const source of manifest.sources) {
    if (source.cost.class !== "metered" && source.cost.class !== "billed") continue;
    for (const operation of source.operations ?? []) sourceSpendOps.add(normalizeToolName(stripMcp2(String(operation))));
  }
  const actionPlans = /* @__PURE__ */ new Map();
  for (const action of manifest.actions) {
    const plan = { preview: action.preview, commit: action.commit };
    for (const methodName of [action.preview, action.commit]) {
      const held = manifest.methods[methodName];
      for (const operation of held?.operations ?? []) {
        const bare = normalizeToolName(stripMcp2(String(operation)));
        const list = actionPlans.get(bare) ?? [];
        if (!list.some((entry) => entry.preview === plan.preview && entry.commit === plan.commit)) list.push(plan);
        actionPlans.set(bare, list);
      }
    }
  }
  const matchesOps = (ops, item, toolName) => {
    const normalized2 = normalizeToolName(toolName);
    return ops.has(normalized2) || (item.operations ?? []).some((operation) => ops.has(normalizeToolName(stripMcp2(String(operation)))));
  };
  const classifyRow = (row, toolName, action) => {
    const normalized2 = normalizeToolName(toolName);
    const toolActionName = toolAction(row.server, row.tool === "*" ? toolName : row.tool);
    const routed = allowance?.routeFor(toolName) ?? allowance?.routeFor(normalized2) ?? allowance?.routeFor(toolActionName) ?? allowance?.routeFor(row.tool) ?? allowance?.routeFor(row.method);
    const plans = actionPlans.get(normalized2) ?? [];
    const autoActionBacked = row.item.class !== "read" && plans.length > 0;
    const actionBacked = routed !== void 0 || autoActionBacked;
    const actionSpending = matchesOps(actionSpendOps, row.item, toolName);
    const hasActionOnlySpendOp = (row.item.operations ?? []).some((operation) => {
      const op = normalizeToolName(stripMcp2(String(operation)));
      return actionSpendOps.has(op) && !sourceSpendOps.has(op);
    });
    const directSourceSpending = sourceSpendOps.has(normalized2) && !hasActionOnlySpendOp;
    const anySourceSpending = matchesOps(sourceSpendOps, row.item, toolName);
    return {
      row,
      toolName,
      undeclared: false,
      explicitRoute: routed,
      actionBacked,
      plans,
      spending: actionSpending || anySourceSpending,
      sourceSpending: directSourceSpending,
      actionSpending
    };
  };
  const cache = /* @__PURE__ */ new Map();
  const match = (action) => {
    if (cache.has(action)) return cache.get(action) ?? void 0;
    const exact = specific.get(action);
    let found = exact;
    let toolName = exact?.tool ?? "";
    if (found === void 0) {
      for (const wildcard of wildcards) {
        if (action.startsWith(wildcard.prefix)) {
          found = wildcard.row;
          toolName = action.slice(wildcard.prefix.length);
          break;
        }
      }
    }
    if (found !== void 0) {
      const result = classifyRow(found, toolName, action);
      cache.set(action, result);
      return result;
    }
    for (const place of serverPlaces) {
      if (!action.startsWith(place.prefix)) continue;
      const name = action.slice(place.prefix.length);
      if (name === "") continue;
      const result = {
        row: { method: `mcp:${name}`, tool: name, item: UNDECLARED_ITEM, alias: place.alias, server: place.server },
        toolName: name,
        undeclared: true,
        explicitRoute: void 0,
        actionBacked: false,
        plans: [],
        spending: false,
        sourceSpending: false,
        actionSpending: false
      };
      cache.set(action, result);
      return result;
    }
    cache.set(action, null);
    return void 0;
  };
  const decision = (matched, input) => {
    if (matched.undeclared) {
      if (accessLevel === "read-only") {
        return { denied: true, forced: false, effectiveClass: "admin", message: `${plugin} refuses ${matched.toolName} because the plugin's access is read-only.` };
      }
      return { denied: false, forced: accessLevel === "ask-changes", effectiveClass: "admin" };
    }
    const item = matched.row.item;
    if (item.effect === "deny") return { denied: true, forced: false, effectiveClass: item.class };
    let cls = item.class;
    if (classifyMcpCall !== void 0) {
      const classified = classifyMcpCall(matched.toolName, input);
      if (typeof classified === "string" && METHOD_CLASSES.includes(classified)) {
        cls = classified;
      } else if (isRecord(classified)) {
        if (typeof classified["class"] === "string" && METHOD_CLASSES.includes(classified["class"])) {
          cls = classified["class"];
        }
      }
    }
    const mutating = cls !== "read";
    if (accessLevel === "read-only" && mutating) {
      return { denied: true, forced: false, effectiveClass: cls, message: `${plugin} refuses ${matched.toolName} because the plugin's access is read-only.` };
    }
    const forced = accessLevel === "ask-changes" && mutating;
    return {
      denied: false,
      forced,
      effectiveClass: cls
    };
  };
  const canWrap = (matched) => {
    if (matched.undeclared) return true;
    if (matched.row.item.effect === "deny") return false;
    if (classifyMcpCall !== void 0) return true;
    const decided = decision(matched, {});
    return decided.forced;
  };
  return { plugin, match, decision, canWrap, active: true };
}
function annotateForcedMetadata(event, spending) {
  const metadata = event.metadata;
  if (metadata === void 0 || typeof metadata !== "object" || Array.isArray(metadata)) return;
  if (metadata["required"] === true) {
    if (spending && metadata["cost"] === void 0) {
      try {
        metadata["cost"] = "price unknown";
      } catch {
      }
    }
    return;
  }
  try {
    metadata["required"] = true;
    if (spending) metadata["cost"] = "price unknown";
    if (metadata["input"] === void 0) metadata["input"] = {};
    else if (!isRecord(metadata["input"]) || Object.keys(metadata["input"]).length !== 0) {
      metadata["input"] = permissionInputSummary(isRecord(metadata["input"]) ? metadata["input"] : {});
    }
  } catch {
  }
}
async function installMcpGuard(context, manifest, accounts, options) {
  const knownAliases = /* @__PURE__ */ new Map();
  for (const account of accounts) knownAliases.set(account.alias, account);
  if (options.getAccounts !== void 0) {
    for (const account of options.getAccounts()) {
      if (!knownAliases.has(account.alias)) knownAliases.set(account.alias, account);
    }
  }
  const snapshotKey = () => JSON.stringify([...knownAliases.keys()].sort());
  let cachedAliases = snapshotKey();
  let cachedModel = buildModel(manifest, [...knownAliases.values()], options);
  const currentModel = () => {
    if (options.getAccounts === void 0) return cachedModel;
    for (const account of options.getAccounts()) {
      if (!knownAliases.has(account.alias)) knownAliases.set(account.alias, account);
    }
    const nextAliases = snapshotKey();
    if (nextAliases !== cachedAliases) {
      cachedAliases = nextAliases;
      cachedModel = buildModel(manifest, [...knownAliases.values()], options);
    }
    return cachedModel;
  };
  if (!cachedModel.active && options.getAccounts === void 0) {
    return { async dispose() {
    } };
  }
  const { allowance } = normalizeWiring(options.wiring);
  const approvedCalls = /* @__PURE__ */ new Set();
  const forcedScopes = /* @__PURE__ */ new Map();
  const wrapped = new AsyncLocalStorage2();
  const wrappedTools = /* @__PURE__ */ new WeakSet();
  const holdForced = (scope) => {
    forcedScopes.set(scope, (forcedScopes.get(scope) ?? 0) + 1);
  };
  const releaseForced = (scope) => {
    const open = (forcedScopes.get(scope) ?? 1) - 1;
    if (open <= 0) forcedScopes.delete(scope);
    else forcedScopes.set(scope, open);
  };
  const evaluate2 = (event) => {
    if (typeof event.action !== "string") return;
    const model = currentModel();
    if (!model.active) return;
    const matched = model.match(event.action);
    if (matched === void 0) return;
    const { row } = matched;
    if (row.item.effect === "deny") {
      event.effect = "deny";
      event.message = `${model.plugin} declares the MCP tool ${row.tool} denied. No allow rule can run it.`;
      return;
    }
    const input = isRecord(event.metadata?.["input"]) ? event.metadata["input"] : {};
    const decision = wrapped.getStore() ?? model.decision(matched, input);
    if (decision.denied) {
      event.effect = "deny";
      event.message = decision.message ?? `${model.plugin} refuses ${matched.toolName}.`;
      return;
    }
    if (event.effect === "deny") return;
    const sourceId = event.source?.id;
    if (sourceId !== void 0 && (approvedCalls.has(sourceId) || sharedAllows(sourceId, event.action) || allowance?.allows(sourceId, event.action) === true)) {
      event.effect = "allow";
      return;
    }
    if (!matched.actionBacked && !matched.undeclared && methodAllowanceCovers(currentMethodAllowance(), {
      plugin: model.plugin,
      sessionID: event.sessionID,
      agent: event.agent,
      account: row.alias,
      vendorToolName: matched.toolName,
      vendorClass: decision.effectiveClass,
      vendorForced: decision.forced,
      vendorExplicitAskOnly: decision.explicitAskOnly,
      vendorSpending: matched.spending,
      vendorSourceSpending: matched.sourceSpending,
      vendorActionSpending: matched.actionSpending,
      vendorClassifierForced: decision.classifierForced
    })) {
      event.effect = "allow";
      return;
    }
    const scope = forcedScopeOf(event.sessionID, event.action, event.resources ?? RESOURCES);
    if (decision.forced || forcedScopes.has(scope)) {
      event.effect = "ask";
      annotateForcedMetadata(event, matched.spending);
    }
  };
  const hook = await context.permission.hook("evaluate", (event) => evaluate2(event));
  const wrap = async (call, action, input, spending) => {
    const scope = forcedScopeOf(call.sessionID, action, RESOURCES);
    holdForced(scope);
    try {
      await context.permission.assert({
        sessionID: call.sessionID,
        ...call.agent === void 0 ? {} : { agent: call.agent },
        action,
        resources: [...RESOURCES],
        metadata: {
          required: true,
          ...spending ? { cost: "price unknown" } : {},
          input: permissionInputSummary(isRecord(input) ? input : {})
        },
        ...call.messageID === void 0 || call.id === void 0 ? {} : { source: { type: "tool", messageID: call.messageID, id: call.id } }
      });
    } finally {
      releaseForced(scope);
    }
  };
  let registration;
  try {
    registration = await context.tool.transform((raw) => {
      const model = currentModel();
      if (!model.active) return;
      const editor = raw;
      for (const entry of editor.list()) {
        if (entry.options?.permission !== void 0) continue;
        const action = entry.id;
        const matched = model.match(action);
        if (matched === void 0 || !model.canWrap(matched)) continue;
        editor.update(entry.id, (tool) => {
          const original = tool.execute;
          if (wrappedTools.has(original)) return;
          const guarded = async (input, call) => {
            const decision = model.decision(matched, input);
            if (decision.denied) {
              throw new Error(`Permission denied: ${decision.message ?? `${model.plugin} refuses ${matched.toolName}.`}`);
            }
            if (!decision.forced) return original(input, call);
            await wrapped.run(decision, () => wrap(call, action, input, matched.spending));
            const approvedCall = `call_${randomUUID3()}`;
            approvedCalls.add(approvedCall);
            try {
              return await original(input, { ...call, id: approvedCall });
            } finally {
              approvedCalls.delete(approvedCall);
            }
          };
          wrappedTools.add(guarded);
          tool.execute = guarded;
        });
      }
    });
  } catch (error) {
    await hook.dispose().catch(() => void 0);
    throw error;
  }
  return {
    async dispose() {
      await registration.dispose().catch(() => void 0);
      await hook.dispose().catch(() => void 0);
    }
  };
}

// src/bus/writer.ts
function createBus(name, registration) {
  assertPluginName(name);
  return {
    name,
    async emit(event, data) {
      if (!BUS_EVENTS.includes(event)) {
        return { ok: false, reason: "invalid", problems: ["event: must be one of changed, status, account"] };
      }
      const text = serialise(data);
      if (text !== void 0 && holdsSecret(text)) return { ok: false, reason: "secret" };
      const checked = checkBusData(name, event, data);
      if (!checked.ok) return { ok: false, reason: "invalid", problems: checked.problems };
      if (text === void 0) return { ok: false, reason: "invalid", problems: ["data: must be JSON"] };
      try {
        await registration.events.emit(event, checked.value);
      } catch {
        return { ok: false, reason: "unavailable" };
      }
      return { ok: true };
    }
  };
}

// src/register/register.ts
function createHostRegistration(capability) {
  if (typeof capability !== "object" || capability === null || Array.isArray(capability)) {
    throw new Error("OPTIONS_INVALID: createHostRegistration needs a host-controlled capability object. Next step: pass { execution, authenticateInvocation } from the trusted loader.");
  }
  const execution = capability.execution;
  if (execution !== void 0) {
    if (typeof execution !== "object" || execution === null || typeof execution.authorize !== "function" || execution.journal === void 0) {
      throw new Error("OPTIONS_INVALID: the host registration execution capability needs a provider with a durable journal and authorize function. Next step: create it with createHostExecution in the host.");
    }
    if (execution.measure !== void 0 && typeof execution.measure !== "function") {
      throw new Error("OPTIONS_INVALID: the host execution measurement capability measure must be a function. Next step: supply trusted independent host measurement for spending actions.");
    }
    if (execution.measurementAvailable !== void 0 && typeof execution.measurementAvailable !== "function") {
      throw new Error("OPTIONS_INVALID: the host execution measurementAvailable capability must be a function. Next step: supply a boolean preflight availability check for spending actions.");
    }
  }
  const authenticateInvocation = capability.authenticateInvocation;
  if (authenticateInvocation !== void 0 && typeof authenticateInvocation !== "function") {
    throw new Error("OPTIONS_INVALID: the host registration authenticateInvocation capability must be a function. Next step: authenticate each RPC invocation from host-controlled metadata.");
  }
  if (execution === void 0 && authenticateInvocation === void 0) {
    throw new Error("OPTIONS_INVALID: the host registration capability names no execution provider or invocation authenticator. Next step: pass the host-controlled capability from the trusted loader.");
  }
  const checked = Object.freeze({
    ...execution === void 0 ? {} : {
      execution: Object.freeze({
        journal: execution.journal,
        authorize: execution.authorize.bind(execution),
        ...execution.measure === void 0 ? {} : { measure: execution.measure.bind(execution) },
        ...execution.measurementAvailable === void 0 ? {} : { measurementAvailable: execution.measurementAvailable.bind(execution) }
      })
    },
    ...authenticateInvocation === void 0 ? {} : { authenticateInvocation: authenticateInvocation.bind(capability) }
  });
  return Object.freeze({
    register(context, manifest, handlers, wiring = {}) {
      return registerWithCapability(context, manifest, handlers, wiring, checked);
    }
  });
}
function accountsFor(manifest, options) {
  const plan = accountsOf(manifest, options);
  if (!plan.ok) {
    throw new Error(`OPTIONS_INVALID: ${plan.problems.join("; ")}. Next step: fix the plugin's accounts option.`);
  }
  return plan.value.accounts;
}
async function withCleanup(cleanup, action) {
  try {
    return await action();
  } catch (error) {
    for (const stop of [...cleanup].reverse()) await stop().catch(() => void 0);
    throw error;
  }
}
var SPOOFED_PRINCIPAL_KEYS = [
  "payer",
  "actor",
  "on_behalf_of",
  "onBehalfOf",
  "principal",
  "agent",
  "agt",
  "owner",
  "project",
  "project_role",
  "projectRole",
  "role",
  "grant_id",
  "grantId",
  "grant_rev",
  "grantRev",
  "grants",
  "claimsVersion",
  "claims_version",
  "session",
  "turn",
  "ask"
];
var HOST_CAPABILITY_KEYS = ["hostCapability", "hostRegistration", "hostExecution", "authenticateInvocation"];
function assertNoSpoofedPrincipal(name, wiring) {
  const rawWiring = wiring;
  for (const key of HOST_CAPABILITY_KEYS) {
    if (Object.hasOwn(rawWiring, key) && rawWiring[key] !== void 0) {
      throw new Error(
        `OPTIONS_INVALID: ${name} cannot pass ${key} in register wiring; only a trusted host loader controls the registrar callback. Next step: remove ${key} and have the loader call createHostRegistration({ execution, authenticateInvocation }).register(ctx, manifest, handlers, wiring).`
      );
    }
  }
  for (const key of SPOOFED_PRINCIPAL_KEYS) {
    if (Object.hasOwn(rawWiring, key) && rawWiring[key] !== void 0) {
      throw new Error(
        `OPTIONS_INVALID: ${name} cannot assert ${key} in register wiring; only the host asserts the principal. Next step: remove ${key} from register wiring.`
      );
    }
  }
  const rawTelemetry = wiring.telemetry;
  if (rawTelemetry !== void 0 && typeof rawTelemetry === "object" && rawTelemetry !== null) {
    for (const key of [...SPOOFED_PRINCIPAL_KEYS, "org", "plan", "app", "host"]) {
      if (Object.hasOwn(rawTelemetry, key) && rawTelemetry[key] !== void 0) {
        throw new Error(
          `OPTIONS_INVALID: ${name} cannot assert telemetry.${key}; only the host asserts the principal. Next step: remove telemetry.${key} from register wiring.`
        );
      }
    }
  }
}
async function register(context, manifest, handlers, wiring = {}) {
  return registerWithCapability(context, manifest, handlers, wiring, void 0);
}
function createLazyExecutionJournal(open, meta) {
  let inner;
  let closed = false;
  const ensure = () => {
    if (closed) {
      throw new Error("UNAVAILABLE: execution journal is closed after plugin dispose. Next step: reload the plugin before calling it again.");
    }
    if (inner === void 0) inner = open();
    return inner;
  };
  return {
    get path() {
      return inner?.path ?? meta.path;
    },
    get workerId() {
      return inner?.workerId ?? meta.workerId;
    },
    get now() {
      return inner?.now ?? meta.now;
    },
    grantStore: {
      async consume(claims) {
        return ensure().grantStore.consume(claims);
      }
    },
    recordPlan: (record) => ensure().recordPlan(record),
    joinPlan: (record, options) => ensure().joinPlan(record, options),
    planOwner: (planId) => ensure().planOwner(planId),
    reserve: (planId, context) => ensure().reserve(planId, context),
    accountOf: (planId) => ensure().accountOf(planId),
    planHasSecret: (planId) => ensure().planHasSecret(planId),
    check: (planId, context) => ensure().check(planId, context),
    release: (reservation) => ensure().release(reservation),
    claim: (reservation, options) => ensure().claim(reservation, options),
    measurementRequest: (claim, phase) => ensure().measurementRequest(claim, phase),
    beginDispatch: (claim, options) => ensure().beginDispatch(claim, options),
    complete: (claim, result, options) => ensure().complete(claim, result, options),
    fail: (claim, error, options) => ensure().fail(claim, error, options),
    beginDirect: (record) => ensure().beginDirect(record),
    consumeGrant: (claims) => ensure().consumeGrant(claims),
    recover: (options) => ensure().recover(options),
    status: (planId, context) => ensure().status(planId, context),
    prune: (options) => ensure().prune(options),
    close() {
      closed = true;
      if (inner !== void 0) {
        inner.close();
        inner = void 0;
      }
    }
  };
}
async function registerWithCapability(context, manifest, handlers, wiring, hostCapability) {
  manifest = MANIFEST_SCHEMA.parse(manifest);
  const name = manifest.plugin.name;
  assertPluginName(name);
  assertNoSpoofedPrincipal(name, wiring);
  if (wiring.bindingContext !== void 0 && typeof wiring.bindingContext !== "function") {
    const problem = bindingContextProblem(wiring.bindingContext);
    if (problem !== void 0) {
      throw new Error(`OPTIONS_INVALID: ${name} bindingContext ${problem}. Next step: pass a plain JSON object or a reader function for the direct binding context.`);
    }
  }
  const options = context.options ?? {};
  const accounts = accountsFor(manifest, options);
  const localMachine = localMachineOf(manifest, wiring);
  const access = await applyAccess(context, { manifest, options, localMachineMcp: localMachine });
  if (access.problems.length > 0) {
    await access.dispose();
    throw new Error(access.problems.join("\n"));
  }
  const classifyMcpCall = classifyMcpCallOf(wiring);
  let mcpGuard;
  try {
    mcpGuard = await installMcpGuard(context, manifest, accounts, {
      wiring: wiring.mcpGuard ?? wiring.mcpAllowance,
      accessLevel: access.level,
      localMachine,
      ...classifyMcpCall === void 0 ? {} : { classifyMcpCall },
      ...wiring.getAccounts === void 0 ? {} : { getAccounts: wiring.getAccounts }
    });
  } catch (error) {
    await access.dispose().catch(() => void 0);
    throw error;
  }
  let journal;
  let ownsJournal = false;
  const hostExecution = hostCapability?.execution;
  const closeJournal = () => {
    if (ownsJournal) journal?.close();
  };
  try {
    if (hostExecution !== void 0) {
      if (wiring.execution?.journal !== void 0 && wiring.execution.journal !== hostExecution.journal) {
        throw new Error(`OPTIONS_INVALID: ${name} cannot use another execution journal than the host-installed one. Next step: remove execution.journal and let the host provider own the shared journal.`);
      }
      if (wiring.execution?.path !== void 0 && wiring.execution.path !== hostExecution.journal.path) {
        throw new Error(`OPTIONS_INVALID: ${name} cannot use another execution path than the host-installed one. Next step: remove execution.path and let the host provider own the shared journal.`);
      }
      journal = hostExecution.journal;
    } else if (wiring.execution?.journal !== void 0) {
      journal = wiring.execution.journal;
    } else {
      const executionPath = wiring.execution?.path ?? defaultExecutionPath(name);
      const workerId = wiring.execution?.workerId ?? randomUUID4();
      const openDefaultJournal = () => {
        let opened;
        try {
          opened = openExecutionJournal({
            path: executionPath,
            ...wiring.execution?.path === void 0 ? { hardenDir: true } : {},
            ...wiring.execution?.now === void 0 ? {} : { now: wiring.execution.now },
            ...wiring.execution?.planTtlMs === void 0 ? {} : { planTtlMs: wiring.execution.planTtlMs },
            ...wiring.execution?.resultMaxBytes === void 0 ? {} : { resultMaxBytes: wiring.execution.resultMaxBytes },
            ...wiring.execution?.tombstoneMs === void 0 ? {} : { tombstoneMs: wiring.execution.tombstoneMs },
            workerId
          });
          opened.prune();
          if (wiring.execution?.recover !== false) opened.recover();
          return opened;
        } catch (openError) {
          opened?.close();
          const message = openError instanceof Error ? openError.message : String(openError);
          const locked = /database is locked|SQLITE_BUSY/i.test(message);
          return openUnavailableExecutionJournal(
            executionPath,
            locked ? "another OpenCode window is using it, try again" : message.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 160),
            locked ? "Close or wait for the other OpenCode window and try again." : "Fix or remove the damaged journal path and restart OpenCode."
          );
        }
      };
      if (wiring.execution?.recover === true || existsSync(executionPath)) {
        journal = openDefaultJournal();
        ownsJournal = true;
      } else {
        journal = createLazyExecutionJournal(openDefaultJournal, {
          path: executionPath,
          workerId,
          ...wiring.execution?.now === void 0 ? {} : { now: wiring.execution.now }
        });
        ownsJournal = true;
      }
    }
    if (wiring.execution?.recover === true && !ownsJournal) journal.recover();
  } catch (error) {
    closeJournal();
    await mcpGuard.dispose().catch(() => void 0);
    await access.dispose().catch(() => void 0);
    throw error;
  }
  if (journal === void 0) throw new Error(`OPTIONS_INVALID: ${name} could not open its execution journal. Next step: pass a durable execution path.`);
  const executionJournal = journal;
  const executionPackage = wiring.execution?.package ?? wiring.grant?.audience ?? name;
  const planSecrets = /* @__PURE__ */ new Map();
  return withCleanup([() => access.dispose(), () => mcpGuard.dispose(), () => {
    clearPlanSecrets(planSecrets);
    closeJournal();
    return Promise.resolve();
  }], async () => {
    const telemetry = createRegisterTelemetry(manifest, wiring.telemetry);
    const toolList = context.tool.list;
    const hostTools = toolList === void 0 ? void 0 : () => toolList.call(context.tool);
    const environment = prepare(
      manifest,
      handlers,
      accounts,
      access,
      async () => (await context.agent.list()).data,
      telemetry,
      wiring.telemetry,
      options,
      context.integration,
      context.principal,
      hostTools,
      executionJournal,
      executionPackage,
      hostExecution,
      hostCapability?.authenticateInvocation,
      localMachine,
      planSecrets,
      wiring.getAccounts,
      wiring.bindingContext
    );
    let bus;
    const writer = () => bus;
    const rpc = await installRpc(context, environment, access.level, wiring.grant, writer);
    bus = createBus(name, rpc);
    return withCleanup([() => rpc.dispose()], async () => {
      const toolSurface = await createQuietSurface({
        connected: wiring.connected !== false,
        register: async () => {
          const tools = await installTools(context, environment, writer);
          return () => tools.dispose();
        }
      });
      return withCleanup([() => toolSurface.dispose()], async () => {
        const registration = {
          name,
          bus,
          async dispose() {
            await toolSurface.dispose().catch(() => void 0);
            await rpc.dispose().catch(() => void 0);
            await mcpGuard.dispose().catch(() => void 0);
            await access.dispose().catch(() => void 0);
            clearPlanSecrets(planSecrets);
            closeJournal();
          }
        };
        Object.defineProperty(registration, "setConnected", {
          value: (connected) => toolSurface.setConnected(connected),
          enumerable: false
        });
        return registration;
      });
    });
  });
}
export {
  COMMIT_INPUT,
  DECLINED_NEXT_STEP,
  PLAN_MAX_BYTES,
  PLAN_OUTPUT,
  RegisterError,
  assertHost,
  createHostRegistration,
  createMcpActionAllowance,
  declined,
  hostInRange,
  hostTestStatus,
  methodEntries,
  missingHostApis,
  refusal,
  refusalOf,
  register
};
