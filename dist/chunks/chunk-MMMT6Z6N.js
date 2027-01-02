// @we-the-rebel-alliance/plugin-contract 0.8.4. Built by scripts/build.mjs; do not edit.
import {
  act,
  parseHostCostCeiling,
  parseMeasuredAmountMicros,
  parseSpendCostBound
} from "./chunk-QZXNC3MT.js";
import {
  verifyGrantProof
} from "./chunk-YY7HMINI.js";
import {
  digestInput
} from "./chunk-VQQMBJLM.js";
import {
  RECONCILIATION_NEXT,
  failure,
  shortfallOf
} from "./chunk-MA77A4FT.js";
import {
  redactReason
} from "./chunk-WFE2H53T.js";
import {
  findAction
} from "./chunk-RW3R2E4F.js";
import {
  errorCodeOf
} from "./chunk-HMXZL5YX.js";
import {
  MAX_BYTES_DEFAULT
} from "./chunk-IGIPZYRA.js";
import {
  canonicalJson
} from "./chunk-IQBLFXNI.js";

// src/internal/execution/journal.ts
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

// src/internal/plain-json.ts
function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function jsonValueProblem(value, seen) {
  if (value === null) return void 0;
  if (typeof value === "string" || typeof value === "boolean") return void 0;
  if (typeof value === "number") return Number.isFinite(value) ? void 0 : "must not contain a non-finite number";
  if (typeof value === "undefined") return "must not contain undefined values";
  if (typeof value !== "object") return `must contain only JSON values, not ${typeof value}`;
  if (seen.has(value)) return "must not contain a cycle";
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) return "must contain only plain arrays";
    if (Object.getOwnPropertySymbols(value).length > 0) return "must not contain symbol keys";
    seen.add(value);
    try {
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.hasOwn(value, index)) return "must not contain sparse arrays";
        const problem = jsonValueProblem(value[index], seen);
        if (problem !== void 0) return problem;
      }
    } finally {
      seen.delete(value);
    }
    return void 0;
  }
  if (!isPlainObject(value)) return "must contain only plain JSON objects and arrays";
  if (Object.getOwnPropertySymbols(value).length > 0) return "must not contain symbol keys";
  seen.add(value);
  try {
    for (const held of Object.values(value)) {
      const problem = jsonValueProblem(held, seen);
      if (problem !== void 0) return problem;
    }
  } finally {
    seen.delete(value);
  }
  return void 0;
}
function bindingContextProblem(value) {
  if (!isPlainObject(value)) return "must be a plain JSON object";
  try {
    return jsonValueProblem(value, /* @__PURE__ */ new Set());
  } catch {
    return "must be readable plain JSON";
  }
}

// src/internal/execution/measurement.ts
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var MAX_MEASUREMENT_CALLS = 4096;
var MAX_CALL_ID = 256;
var MEASUREMENT_KEYS = /* @__PURE__ */ new Set([
  "phase",
  "executionId",
  "planId",
  "bindingDigest",
  "planDigest",
  "previewDigest",
  "approvedCostMicros",
  "maxCostUsdMicros",
  "attempt",
  "epoch",
  "package",
  "manifest",
  "action",
  "capability",
  "consumer",
  "account",
  "complete",
  "calls",
  "usage"
]);
function reject(code, what, next) {
  return { ok: false, code, what, next };
}
function executionFieldMismatch(actual, expected) {
  const fields = [
    "executionId",
    "planId",
    "bindingDigest",
    "planDigest",
    "previewDigest",
    "approvedCostMicros",
    "maxCostUsdMicros",
    "attempt",
    "epoch",
    "package",
    "manifest",
    "capability",
    "consumer",
    "account"
  ];
  for (const field of fields) {
    if (actual[field] !== expected[field]) return field;
  }
  if ((actual["action"] ?? void 0) !== (expected.action ?? void 0)) return "action";
  return void 0;
}
function validateHostMeasurement(value, expected) {
  if (!plain(value)) {
    return reject("UNAVAILABLE", "authoritative host measurement is unavailable", "Have the trusted host measure every provider call for this exact execution.");
  }
  for (const key of Object.keys(value)) {
    if (!MEASUREMENT_KEYS.has(key)) {
      return reject("SCHEMA_VIOLATION", `the host measurement carries an ambiguous field ${JSON.stringify(key)}`, "Supply only the exact execution binding fields, complete calls and one exact usage total.");
    }
  }
  if (value["phase"] !== void 0 && value["phase"] !== "result") {
    return reject("SCHEMA_VIOLATION", "the host measurement phase is not a result measurement", "Respond to a preflight request only with availability; return a result measurement for the final request.");
  }
  const mismatch = executionFieldMismatch(value, expected);
  if (mismatch !== void 0) {
    return reject("UNAVAILABLE", `the host measurement does not match this exact execution (${mismatch})`, "Measure only this exact authenticated execution, plan, binding and approved bound; discard stale or mismatched measurements.");
  }
  if (value["complete"] !== true) {
    return reject("UNAVAILABLE", "the host measurement is incomplete or ambiguous", "Supply one complete measurement for every provider call before marking the execution successful.");
  }
  const rawCalls = value["calls"];
  if (!Array.isArray(rawCalls) || rawCalls.length === 0 || rawCalls.length > MAX_MEASUREMENT_CALLS) {
    return reject("UNAVAILABLE", "the host measurement has no complete call list", "Supply the complete list of provider call measurements, including every call in a batch.");
  }
  const ids = /* @__PURE__ */ new Set();
  let total = 0;
  for (const [index, raw] of rawCalls.entries()) {
    if (!plain(raw)) return reject("SCHEMA_VIOLATION", `the host measurement call ${index} is not an object`, "Supply each call as { id, complete: true, usage }.");
    for (const key of Object.keys(raw)) {
      if (key !== "id" && key !== "complete" && key !== "usage") {
        return reject("SCHEMA_VIOLATION", `the host measurement call ${index} carries an ambiguous field`, "Supply only id, complete and usage for each call.");
      }
    }
    if (raw["complete"] !== true) {
      return reject("UNAVAILABLE", `the host measurement call ${index} is incomplete`, "Supply a complete measurement for every provider call, or record the outcome uncertain.");
    }
    const id = raw["id"];
    if (typeof id !== "string" || id.length === 0 || id.length > MAX_CALL_ID || /[\u0000-\u001f\u007f]/.test(id)) {
      return reject("SCHEMA_VIOLATION", `the host measurement call ${index} has an invalid id`, "Give every measured provider call a unique non-empty id.");
    }
    if (ids.has(id)) {
      return reject("SCHEMA_VIOLATION", `the host measurement repeats call id ${JSON.stringify(id)}`, "Supply each provider call measurement once; do not aggregate ambiguous duplicates.");
    }
    ids.add(id);
    const parsed = parseMeasuredAmountMicros(raw["usage"]);
    if (!parsed.ok) {
      return reject(parsed.code, `host measurement call ${index}: ${parsed.what}`, parsed.next);
    }
    if (!Number.isSafeInteger(total + parsed.micros)) {
      return reject("SCHEMA_VIOLATION", "the host measurement call amounts overflow whole USD micros", "Report complete exact call amounts within the safe integer range.");
    }
    total += parsed.micros;
  }
  const parsedTotal = parseMeasuredAmountMicros(value["usage"]);
  if (!parsedTotal.ok) {
    return reject(parsedTotal.code, `host measurement total: ${parsedTotal.what}`, parsedTotal.next);
  }
  if (parsedTotal.micros !== total) {
    return reject("SCHEMA_VIOLATION", "the host measurement total does not equal the exact sum of its calls", "Supply complete call amounts whose USD micros sum exactly to the total.");
  }
  return { ok: true, micros: total, calls: rawCalls.length };
}
async function checkHostMeasurementAvailable(capability, request) {
  if (capability === void 0 || typeof capability.measure !== "function") {
    return { ok: false, what: "the trusted host measurement capability is unavailable for this spending action", next: "Install a host measurement capability that independently measures every provider call for the exact execution before dispatching spending actions." };
  }
  if (typeof capability.measurementAvailable === "function") {
    try {
      const available = await capability.measurementAvailable({ ...request, phase: "preflight" });
      if (available !== true) {
        return { ok: false, what: "the trusted host measurement is unavailable before dispatch", next: "Configure the host measurement capability for this exact execution, then preview again." };
      }
    } catch {
      return { ok: false, what: "the trusted host measurement availability check failed before dispatch", next: "Fix or configure the host measurement capability, then preview again." };
    }
  }
  return { ok: true };
}
async function measureHostExecution(capability, request) {
  if (capability === void 0 || typeof capability.measure !== "function") return { ok: false };
  try {
    const measurement = await capability.measure({ ...request, phase: "result" });
    if (measurement === void 0 || measurement === null) return { ok: false };
    return { ok: true, measurement };
  } catch {
    return { ok: false };
  }
}

// src/internal/execution/write-only.ts
import { createHmac } from "node:crypto";
var WRITE_ONLY_MARKER_PREFIX = "[writeOnly:hmac:";
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function canonicalForHmac(value) {
  if (value === null || value === void 0) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value) : "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalForHmac(item)).join(",")}]`;
  if (typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalForHmac(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(String(value));
}
function hmacMarker(value, key) {
  const tag = createHmac("sha256", key).update(canonicalForHmac(value), "utf8").digest("hex");
  return `${WRITE_ONLY_MARKER_PREFIX}${tag}]`;
}
function marksWriteOnly(node, seen) {
  if (typeof node !== "object" || node === null || seen.has(node)) return false;
  seen.add(node);
  if (Array.isArray(node)) return node.some((item) => marksWriteOnly(item, seen));
  const record = node;
  return record["writeOnly"] === true || Object.values(record).some((held) => marksWriteOnly(held, seen));
}
function redactWriteOnly(value, schema, key) {
  if (value === void 0 || !isRecord(schema) || !marksWriteOnly(schema, /* @__PURE__ */ new Set())) return value;
  return hmacMarker(value, key);
}
function resolveRef(root, ref) {
  if (!ref.startsWith("#/")) return void 0;
  let current = root;
  for (const part of ref.slice(2).split("/")) {
    const decoded = part.replaceAll("~1", "/").replaceAll("~0", "~");
    if (!isRecord(current) || !Object.hasOwn(current, decoded)) return void 0;
    current = current[decoded];
  }
  return isRecord(current) ? current : void 0;
}
function collectLeaves(value, out, seen = /* @__PURE__ */ new Set()) {
  if (value === null) return;
  if (typeof value === "string") {
    if (value !== "") out.add(value);
    return;
  }
  if (typeof value === "number") {
    if (Number.isFinite(value)) out.add(value);
    return;
  }
  if (typeof value === "boolean") {
    out.add(value);
    return;
  }
  if (typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) for (const item of value) collectLeaves(item, out, seen);
  else {
    for (const [key, held] of Object.entries(value)) {
      if (key !== "") out.add(key);
      collectLeaves(held, out, seen);
    }
  }
}
function writeOnlyInputValues(value, schema) {
  if (!isRecord(schema) || !marksWriteOnly(schema, /* @__PURE__ */ new Set())) return [];
  const root = schema;
  const out = /* @__PURE__ */ new Set();
  const activeValues = /* @__PURE__ */ new Set();
  const walk = (current, node, refs) => {
    if (node["writeOnly"] === true) {
      collectLeaves(current, out);
      return;
    }
    if (typeof node["$ref"] === "string") {
      const target = resolveRef(root, node["$ref"]);
      if (target !== void 0 && !refs.has(node["$ref"])) {
        const next = new Set(refs);
        next.add(node["$ref"]);
        walk(current, target, next);
      }
    }
    for (const key of ["allOf", "anyOf", "oneOf"]) {
      const branches = node[key];
      if (!Array.isArray(branches)) continue;
      for (const branch of branches) if (isRecord(branch)) walk(current, branch, new Set(refs));
    }
    if (typeof current !== "object" || current === null) return;
    if (activeValues.has(current)) return;
    activeValues.add(current);
    try {
      if (Array.isArray(current)) {
        const prefix = Array.isArray(node["prefixItems"]) ? node["prefixItems"] : [];
        const tupleItems = Array.isArray(node["items"]) ? node["items"] : void 0;
        const singleItems = isRecord(node["items"]) ? node["items"] : void 0;
        const additionalItems = isRecord(node["additionalItems"]) ? node["additionalItems"] : void 0;
        const contains = isRecord(node["contains"]) ? node["contains"] : void 0;
        for (let index = 0; index < current.length; index += 1) {
          let itemSchema;
          if (isRecord(prefix[index])) itemSchema = prefix[index];
          else if (tupleItems !== void 0) {
            const tuple = index < tupleItems.length ? tupleItems[index] : void 0;
            if (isRecord(tuple)) itemSchema = tuple;
            else if (additionalItems !== void 0) itemSchema = additionalItems;
          } else if (singleItems !== void 0) itemSchema = singleItems;
          if (itemSchema !== void 0) walk(current[index], itemSchema, /* @__PURE__ */ new Set());
          if (contains !== void 0) walk(current[index], contains, /* @__PURE__ */ new Set());
        }
      } else {
        const properties = isRecord(node["properties"]) ? node["properties"] : {};
        const patterns = isRecord(node["patternProperties"]) ? node["patternProperties"] : {};
        const additional = isRecord(node["additionalProperties"]) ? node["additionalProperties"] : void 0;
        for (const [key, held] of Object.entries(current)) {
          const applicable = [];
          if (Object.hasOwn(properties, key) && isRecord(properties[key])) applicable.push(properties[key]);
          for (const [pattern, patternSchema] of Object.entries(patterns)) {
            if (!isRecord(patternSchema)) continue;
            try {
              if (new RegExp(pattern, "u").test(key)) applicable.push(patternSchema);
            } catch {
            }
          }
          if (applicable.length === 0 && additional !== void 0) applicable.push(additional);
          for (const child of applicable) walk(held, child, /* @__PURE__ */ new Set());
        }
      }
    } finally {
      activeValues.delete(current);
    }
  };
  walk(value, root, /* @__PURE__ */ new Set());
  return [...out];
}
function stringContainsPrivate(value, privateValues) {
  return privateValues.some((secret) => {
    if (typeof secret === "string") return secret !== "" && value.includes(secret);
    if (typeof secret === "number" || typeof secret === "boolean") return value.includes(String(secret));
    return false;
  });
}
function scalarMatchesPrivate(value, privateValues) {
  return privateValues.some((secret) => typeof secret === typeof value && Object.is(secret, value));
}
var ANNOTATION_KEYS = /* @__PURE__ */ new Set(["$schema", "$id", "$comment", "title", "description", "default", "examples", "deprecated", "readOnly", "writeOnly", "$defs", "definitions"]);
var KNOWN_BRANCH_KEYS = /* @__PURE__ */ new Set([
  "$ref",
  "type",
  "const",
  "enum",
  "allOf",
  "anyOf",
  "oneOf",
  "properties",
  "required",
  "additionalProperties",
  "patternProperties",
  "minProperties",
  "maxProperties"
]);
function typeMatches(type, value) {
  const allowed = Array.isArray(type) ? type : [type];
  return allowed.some((entry) => {
    if (entry === "null") return value === null;
    if (entry === "array") return Array.isArray(value);
    if (entry === "object") return isRecord(value);
    if (entry === "integer") return typeof value === "number" && Number.isInteger(value);
    if (entry === "number") return typeof value === "number" && Number.isFinite(value);
    return typeof value === entry;
  });
}
function branchState(root, schema, value, active = /* @__PURE__ */ new Set()) {
  if (schema === true) return "yes";
  if (schema === false) return "no";
  if (!isRecord(schema)) return "unknown";
  let state = "yes";
  const merge = (next) => {
    if (next === "no") state = "no";
    else if (next === "unknown" && state !== "no") state = "unknown";
  };
  if (typeof schema["$ref"] === "string") {
    if (active.has(schema["$ref"])) return "unknown";
    const target = resolveRef(root, schema["$ref"]);
    if (target === void 0) return "unknown";
    const next = new Set(active);
    next.add(schema["$ref"]);
    merge(branchState(root, target, value, next));
  }
  if (schema["type"] !== void 0 && !typeMatches(schema["type"], value)) return "no";
  if (schema["const"] !== void 0 && !Object.is(schema["const"], value)) return "no";
  if (Array.isArray(schema["enum"]) && !schema["enum"].some((item) => Object.is(item, value))) return "no";
  for (const key of ["allOf"]) {
    const branches = schema[key];
    if (!Array.isArray(branches)) continue;
    for (const branch of branches) merge(branchState(root, branch, value, new Set(active)));
  }
  for (const key of ["anyOf", "oneOf"]) {
    const branches = schema[key];
    if (!Array.isArray(branches)) continue;
    const states = branches.map((branch) => branchState(root, branch, value, new Set(active)));
    if (states.includes("no") && states.every((entry) => entry === "no")) return "no";
    if (key === "anyOf") {
      if (states.includes("yes")) {
      } else if (states.includes("unknown")) merge("unknown");
      else return "no";
    } else {
      const yes = states.filter((entry) => entry === "yes").length;
      const unknown = states.includes("unknown");
      if (yes === 1 && !unknown) {
      } else if (yes > 1) return "no";
      else merge("unknown");
    }
  }
  if (isRecord(value)) {
    if (Array.isArray(schema["required"])) {
      for (const key of schema["required"]) if (typeof key === "string" && !Object.hasOwn(value, key)) return "no";
    }
    const minProperties = schema["minProperties"];
    if (typeof minProperties === "number" && Object.keys(value).length < minProperties) return "no";
    const maxProperties = schema["maxProperties"];
    if (typeof maxProperties === "number" && Object.keys(value).length > maxProperties) return "no";
    const properties = isRecord(schema["properties"]) ? schema["properties"] : {};
    const patterns = isRecord(schema["patternProperties"]) ? schema["patternProperties"] : {};
    const matchedPatternKeys = /* @__PURE__ */ new Map();
    for (const [pattern, patternSchema] of Object.entries(patterns)) {
      if (!isRecord(patternSchema)) continue;
      for (const key of Object.keys(value)) {
        try {
          if (new RegExp(pattern, "u").test(key)) {
            const list = matchedPatternKeys.get(key) ?? [];
            list.push(patternSchema);
            matchedPatternKeys.set(key, list);
          }
        } catch {
        }
      }
    }
    for (const [key, held] of Object.entries(value)) {
      if (isRecord(properties) && Object.hasOwn(properties, key)) merge(branchState(root, properties[key], held, new Set(active)));
      for (const patternSchema of matchedPatternKeys.get(key) ?? []) merge(branchState(root, patternSchema, held, new Set(active)));
      const covered = Object.hasOwn(properties, key) || matchedPatternKeys.has(key);
      if (!covered) {
        const additional = schema["additionalProperties"];
        if (additional === false) return "no";
        if (isRecord(additional)) merge(branchState(root, additional, held, new Set(active)));
      }
    }
  }
  for (const key of Object.keys(schema)) {
    if (KNOWN_BRANCH_KEYS.has(key) || ANNOTATION_KEYS.has(key)) continue;
    merge("unknown");
  }
  return state;
}
function selectNodesForValue(root, schema, value, refs = /* @__PURE__ */ new Set()) {
  if (!isRecord(schema)) return [];
  const out = [];
  const visit = (node, active) => {
    out.push(node);
    if (typeof node["$ref"] === "string" && !active.has(node["$ref"])) {
      const target = resolveRef(root, node["$ref"]);
      if (target !== void 0) {
        const next = new Set(active);
        next.add(node["$ref"]);
        visit(target, next);
      }
    }
    const allOf = node["allOf"];
    if (Array.isArray(allOf)) {
      for (const branch of allOf) if (isRecord(branch)) visit(branch, new Set(active));
    }
    for (const key of ["anyOf", "oneOf"]) {
      const branches = node[key];
      if (!Array.isArray(branches)) continue;
      const states = branches.map((branch) => branchState(root, branch, value));
      const yes = states.filter((entry) => entry === "yes").length;
      const proven = yes === 1 && states.every((entry) => entry === "yes" || entry === "no");
      if (proven) {
        const chosen = branches[states.indexOf("yes")];
        if (isRecord(chosen)) visit(chosen, new Set(active));
      }
    }
    if (isRecord(node["if"])) {
      const condition = branchState(root, node["if"], value);
      if (condition === "yes" && isRecord(node["then"])) visit(node["then"], new Set(active));
      else if (condition === "no" && isRecord(node["else"])) visit(node["else"], new Set(active));
    }
  };
  visit(schema, refs);
  return out;
}
function schemaConstrainsScalar(nodes, value) {
  for (const node of nodes) {
    if (node["const"] !== void 0 && Object.is(node["const"], value)) return true;
    if (Array.isArray(node["enum"]) && node["enum"].some((item) => Object.is(item, value))) return true;
  }
  return false;
}
function childSchemaNodes(root, nodes, key, value) {
  const child = [];
  for (const node of nodes) {
    const properties = node["properties"];
    if (isRecord(properties) && Object.hasOwn(properties, key)) child.push(...selectNodesForValue(root, properties[key], value));
    const patterns = node["patternProperties"];
    if (isRecord(patterns)) {
      for (const [pattern, schema] of Object.entries(patterns)) {
        try {
          if (new RegExp(pattern, "u").test(key)) child.push(...selectNodesForValue(root, schema, value));
        } catch {
        }
      }
    }
  }
  if (child.length === 0) {
    for (const node of nodes) {
      const additional = node["additionalProperties"];
      if (isRecord(additional)) child.push(...selectNodesForValue(root, additional, value));
    }
  }
  return child;
}
function arrayItemSchemaNodes(root, nodes, index, value) {
  const child = [];
  for (const node of nodes) {
    const prefix = Array.isArray(node["prefixItems"]) ? node["prefixItems"] : [];
    if (prefix.length > 0 && index < prefix.length) {
      if (isRecord(prefix[index])) child.push(...selectNodesForValue(root, prefix[index], value));
    } else {
      const items = node["items"];
      if (Array.isArray(items)) {
        const tuple = index < items.length ? items[index] : node["additionalItems"];
        if (isRecord(tuple)) child.push(...selectNodesForValue(root, tuple, value));
      } else if (isRecord(items)) {
        child.push(...selectNodesForValue(root, items, value));
      }
    }
  }
  return child;
}
function declaredKeys(nodes) {
  const keys = /* @__PURE__ */ new Set();
  for (const node of nodes) {
    const properties = node["properties"];
    if (isRecord(properties)) for (const key of Object.keys(properties)) keys.add(key);
  }
  return keys;
}
function privateEchoAt(root, value, schema, privateValues, nodes = selectNodesForValue(root, schema, value)) {
  if (privateValues.length === 0 || value === null || value === void 0) return false;
  if (typeof value === "string") {
    if (schemaConstrainsScalar(nodes, value)) return false;
    return stringContainsPrivate(value, privateValues);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    if (nodes.length > 0 && schemaConstrainsScalar(nodes, value)) return false;
    return scalarMatchesPrivate(value, privateValues);
  }
  if (Array.isArray(value)) {
    return value.some((item, index) => privateEchoAt(root, item, void 0, privateValues, arrayItemSchemaNodes(root, nodes, index, item)));
  }
  if (!isRecord(value)) return false;
  const declared = declaredKeys(nodes);
  for (const [key, held] of Object.entries(value)) {
    if (!declared.has(key) && stringContainsPrivate(key, privateValues)) return true;
    if (privateEchoAt(root, held, void 0, privateValues, childSchemaNodes(root, nodes, key, held))) return true;
  }
  return false;
}
function privateEchoInOutput(value, schema, privateValues) {
  if (privateValues.length === 0) return false;
  const root = isRecord(schema) ? schema : {};
  return privateEchoAt(root, value, schema, privateValues);
}

// src/internal/execution/journal.ts
var PRIOR_DIRECT_OPERATION_ID = /* @__PURE__ */ Symbol.for("@we-the-rebel-alliance/plugin-contract/prior-direct-operation-id");
var PLAN_TTL_MS = 15 * 6e4;
var PLAN_ID_BYTES = 16;
var PLAN_MAX_BYTES = MAX_BYTES_DEFAULT;
var RESULT_MAX_BYTES = MAX_BYTES_DEFAULT;
function parseDarwinBootTime(output) {
  const sec = /\bsec\s*=\s*(\d+)/.exec(output)?.[1];
  if (sec !== void 0) {
    const usec = /\busec\s*=\s*(\d+)/.exec(output)?.[1] ?? "0";
    return `${sec}.${usec}`;
  }
  const trimmed = output.trim().replace(/\s+/g, " ");
  return trimmed === "" ? void 0 : trimmed;
}
function parseDarwinPsStart(output) {
  const lines = output.split(/\r?\n/).map((line) => line.trim().replace(/\s+/g, " ")).filter((line) => line !== "");
  if (lines.length === 0) return void 0;
  return lines[lines.length - 1];
}
var cachedDarwinBoot;
function darwinBootIdentity() {
  if (cachedDarwinBoot !== void 0) return cachedDarwinBoot ?? void 0;
  try {
    const raw = execFileSync("sysctl", ["-n", "kern.boottime"], {
      encoding: "utf8",
      timeout: 2e3,
      stdio: ["ignore", "pipe", "ignore"]
    });
    const parsed = parseDarwinBootTime(raw);
    cachedDarwinBoot = parsed ?? null;
    return parsed;
  } catch {
    cachedDarwinBoot = null;
    return void 0;
  }
}
function processStartIdentity(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return void 0;
  if (process.platform === "darwin") {
    try {
      const raw = execFileSync("ps", ["-p", String(pid), "-o", "lstart="], {
        encoding: "utf8",
        timeout: 2e3,
        stdio: ["ignore", "pipe", "ignore"]
      });
      const started = parseDarwinPsStart(raw);
      if (started === void 0) return void 0;
      const boot = darwinBootIdentity() ?? "darwin";
      return `darwin:${boot}:${started}`;
    } catch {
      return void 0;
    }
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const close = stat.lastIndexOf(")");
    if (close === -1) return void 0;
    const fields = stat.slice(close + 1).trim().split(/\s+/);
    const starttime = fields[19];
    if (starttime === void 0 || starttime === "") return void 0;
    const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
    return `${boot}:${starttime}`;
  } catch {
    return void 0;
  }
}
var CURRENT_PROCESS_START = processStartIdentity(process.pid) ?? "";
function processIsAlive(pid, start, readStart = processStartIdentity) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) {
    const current = readStart === processStartIdentity ? CURRENT_PROCESS_START : readStart(pid) ?? "";
    if (start !== null && start !== "" && current !== "" && start !== current) return false;
    return true;
  }
  const actual = readStart(pid);
  if (actual !== void 0) {
    if (start !== null && start !== "" && actual !== start) return false;
    return true;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return typeof error === "object" && error !== null && error.code === "EPERM";
  }
}
var DEFAULT_TOMBSTONE_MS = 7 * 24 * 60 * 6e4;
var EXECUTION_STATES = ["planned", "reserved", "executing", "succeeded", "failed", "uncertain"];
var EXECUTION_EFFECTS = ["local", "notify", "spend", "irreversible"];
function digestValue(value) {
  return `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}`;
}
function refuse(code, what, next) {
  const built = failure(code, what, next);
  return { ok: false, code: built.code, what: what.replace(/[.\s]+$/, ""), next: built.next, message: built.message };
}
function previewDigestOf(answer) {
  const publicView = { method: answer["method"] };
  for (const key of ["output", "reaches", "changes", "cost", "trust"]) if (Object.hasOwn(answer, key)) publicView[key] = answer[key];
  return digestValue(publicView);
}
function mintPlanId() {
  return randomBytes(PLAN_ID_BYTES).toString("base64url");
}
function inputDigestOf(value) {
  try {
    const text = canonicalJson(value ?? {});
    return { ok: true, digest: `sha256:${createHash("sha256").update(text).digest("hex")}`, text };
  } catch {
    return refuse("INPUT_INVALID", "the execution input is not JSON", "Pass a JSON input to the plan.");
  }
}
function bindingContextDigestOf(value) {
  if (value === void 0) return { ok: true, digest: null };
  const problem = bindingContextProblem(value);
  if (problem !== void 0) return refuse("SCHEMA_VIOLATION", `the direct binding context ${problem}`, "Pass a plain JSON binding context object.");
  try {
    return { ok: true, digest: `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}` };
  } catch {
    return refuse("SCHEMA_VIOLATION", "the direct binding context is not JSON", "Pass a plain JSON binding context.");
  }
}
function jsonText(value, what) {
  try {
    return { ok: true, text: canonicalJson(value ?? null) };
  } catch {
    return refuse("SCHEMA_VIOLATION", `${what} is not JSON`, "Use a plain JSON value for the execution record.");
  }
}
function parseJson(text) {
  if (text === null) return void 0;
  return JSON.parse(text);
}
function stripTopLevelUsage(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  if (!Object.hasOwn(value, "usage")) return value;
  const copy = {};
  for (const [key, held] of Object.entries(value)) {
    if (key === "usage") continue;
    Object.defineProperty(copy, key, { value: held, enumerable: true, configurable: true, writable: true });
  }
  return copy;
}
function checkEffects(effects) {
  if (!Array.isArray(effects) || effects.length === 0) return refuse("OPTIONS_INVALID", "an execution needs a non-empty effects list", "Declare effects as local, notify, spend or irreversible.");
  const seen = /* @__PURE__ */ new Set();
  for (const effect of effects) {
    if (typeof effect !== "string" || !EXECUTION_EFFECTS.includes(effect)) {
      return refuse("OPTIONS_INVALID", `the execution effect ${JSON.stringify(effect)} is not one the contract defines`, "Use local, notify, spend or irreversible.");
    }
    if (seen.has(effect)) return refuse("OPTIONS_INVALID", `the execution effect ${effect} is repeated`, "List each effect once.");
    seen.add(effect);
  }
  if (seen.has("local") && seen.size > 1) return refuse("OPTIONS_INVALID", "local is exclusive and cannot accompany another effect", "Use local alone, or list the non-local effects.");
  return { ok: true, value: effects };
}
function isDeniedMethod(manifest, method) {
  return manifest.methods[method]?.effect === "deny";
}
function confirmationRule(manifest, method) {
  const item = manifest.methods[method];
  if (item === void 0) return "required";
  if (item.effect === "ask" || item.effect === "deny") return "required";
  if (manifest.sources.some((entry) => entry.method === method && (entry.cost.class === "metered" || entry.cost.class === "billed"))) return "required";
  if (item.class !== "read") return "required";
  if (item.commits !== void 0) return "required";
  if (manifest.actions.some((entry) => entry.commit === method)) return "required";
  if (item.plans === true) return "optional";
  return "optional";
}
function effectsForMethod(manifest, method) {
  const action = manifest.actions.find((entry) => entry.commit === method || entry.preview === method);
  if (action !== void 0) return [...action.effects];
  const item = manifest.methods[method];
  if (item === void 0) return ["irreversible"];
  if (item.class === "read" && item.commits === void 0) return ["local"];
  if (item.class === "send") return ["notify"];
  return ["irreversible"];
}
var EXECUTION_AUTHORITY_SOURCES = ["host", "plugin-local"];
function textOrNull(value) {
  return typeof value === "string" ? value : null;
}
function nonEmpty(value) {
  return typeof value === "string" && value.length > 0;
}
function sameJson(left, right) {
  try {
    return canonicalJson(left ?? null) === canonicalJson(right ?? null);
  } catch {
    return false;
  }
}
function sameIdentity(row, context) {
  if (context.package !== row.package) return false;
  if ((context.plugin ?? void 0) !== (row.plugin ?? void 0)) return false;
  if (context.manifest !== row.manifest) return false;
  if ((context.action ?? void 0) !== (row.action ?? void 0)) return false;
  if ((context.capability ?? void 0) !== (row.capability ?? void 0)) return false;
  if (context.previewMethod !== row.preview_method) return false;
  if (context.commitMethod !== row.commit_method) return false;
  if (context.consumer !== row.consumer) return false;
  if (context.account !== row.account) return false;
  if (!sameJson(context.principal, parseJson(row.principal_json))) return false;
  if ((context.tenant ?? void 0) !== (row.tenant ?? void 0)) return false;
  if ((context.credential ?? void 0) !== (row.credential ?? void 0)) return false;
  return true;
}
function sameAuthority(row, context) {
  if (context.revoked === true) return false;
  if ((context.actorExpiresAt ?? void 0) !== (row.actor_expires_at ?? void 0)) return false;
  if ((context.credentialExpiresAt ?? void 0) !== (row.credential_expires_at ?? void 0)) return false;
  if ((context.authorityExpiresAt ?? void 0) !== (row.authority_expires_at ?? void 0)) return false;
  if ((context.policyVersion ?? void 0) !== (row.policy_version ?? void 0)) return false;
  if (!sameJson(context.authority ?? {}, parseJson(row.authority_json))) return false;
  if (!sameJson(context.targets ?? {}, parseJson(row.targets_json))) return false;
  if ((context.maxCostUsdMicros ?? void 0) !== (row.max_cost_usd_micros ?? void 0)) return false;
  if (context.effects !== void 0 && !sameJson([...context.effects], JSON.parse(row.effects_json))) return false;
  return true;
}
function bindingExpired(row, at) {
  for (const value of [row.actor_expires_at, row.credential_expires_at, row.authority_expires_at]) {
    if (value !== null && value <= at) return true;
  }
  return false;
}
function earliestBindingExpiry(binding) {
  const values = [binding.actorExpiresAt, binding.credentialExpiresAt, binding.authorityExpiresAt].filter((value) => value !== void 0 && value !== null);
  return values.length === 0 ? void 0 : Math.min(...values);
}
function failureOfRow(row) {
  const raw = parseJson(row.failure_json);
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const record = raw;
  const bounded = (value, max) => {
    if (typeof value !== "string") return void 0;
    const clean = value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
    return clean === "" ? void 0 : clean;
  };
  const code = bounded(record["code"], 64);
  const reason = bounded(record["reason"], 160);
  const next = bounded(record["next"], 160);
  return {
    ...code === void 0 ? {} : { code },
    reason: reason ?? "the execution did not complete",
    ...next === void 0 ? {} : { next },
    at: typeof record["at"] === "number" && Number.isFinite(record["at"]) ? record["at"] : row.updated_at
  };
}
function failureJson(error, at) {
  const clean = (value, max) => value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
  const reason = clean(error.what ?? "the execution failed", 160) || "the execution failed";
  const code = typeof error.code === "string" && error.code !== "" ? clean(error.code, 64) : void 0;
  const next = typeof error.next === "string" && error.next !== "" ? clean(error.next, 160) : void 0;
  return canonicalJson({
    ...code === void 0 ? {} : { code },
    reason,
    ...next === void 0 ? {} : { next },
    at
  });
}
function rowToBinding(row, context) {
  return sameIdentity(row, context) && sameAuthority(row, context);
}
var SCHEMA = `
CREATE TABLE IF NOT EXISTS executions (
  plan_id TEXT PRIMARY KEY,
  owner TEXT NOT NULL DEFAULT 'door',
  owner_pid INTEGER,
  owner_start TEXT,
  owner_instance TEXT,
  authority_source TEXT,
  operation_id TEXT,
  package TEXT NOT NULL,
  plugin TEXT,
  manifest TEXT NOT NULL,
  action TEXT,
  capability TEXT,
  preview_method TEXT NOT NULL,
  commit_method TEXT NOT NULL,
  consumer TEXT NOT NULL,
  account TEXT NOT NULL,
  principal_json TEXT NOT NULL,
  tenant TEXT,
  credential TEXT,
  policy_version TEXT,
  authority_json TEXT NOT NULL,
  targets_json TEXT NOT NULL,
  effects_json TEXT NOT NULL,
  max_cost_usd_micros INTEGER,
  cost_bound_micros INTEGER,
  input_digest TEXT NOT NULL,
  preview_digest TEXT NOT NULL,
  context_digest TEXT,
  plan_json TEXT,
  plan_bytes INTEGER NOT NULL DEFAULT 0,
  has_secret INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK (state IN ('planned','reserved','executing','succeeded','failed','uncertain')),
  claimant TEXT,
  claim_epoch INTEGER NOT NULL DEFAULT 0,
  dispatched INTEGER NOT NULL DEFAULT 0,
  intent_json TEXT,
  result_json TEXT,
  result_bytes INTEGER,
  failure_json TEXT,
  grant_jti TEXT,
  actor_expires_at INTEGER,
  credential_expires_at INTEGER,
  authority_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS executions_state ON executions(state);
CREATE TABLE IF NOT EXISTS grant_uses (
  jti TEXT PRIMARY KEY,
  plan_id TEXT,
  kind TEXT NOT NULL,
  claims_json TEXT NOT NULL,
  first_used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
`;
function normalizeBinding(binding) {
  if (binding.authoritySource !== void 0 && !EXECUTION_AUTHORITY_SOURCES.includes(binding.authoritySource)) {
    return refuse("OPTIONS_INVALID", "the execution authority source is not host or plugin-local", "Mark a host grant as host and a stock-OpenCode check as plugin-local.");
  }
  const authoritySource = binding.authoritySource ?? null;
  if (binding.operationId !== void 0 && !nonEmptyText(binding.operationId)) {
    return refuse("OPTIONS_INVALID", "the operation id is not a usable stable identifier", "Use the host-authenticated stable operation id, distinct from the grant and session.");
  }
  if (!nonEmpty(binding.package)) return refuse("OPTIONS_INVALID", "an execution needs its package name", "Bind the installed package in the execution record.");
  if (!nonEmpty(binding.manifest)) return refuse("OPTIONS_INVALID", "an execution needs its manifest hash", "Bind the full manifest hash in the execution record.");
  if (!nonEmpty(binding.previewMethod) || !nonEmpty(binding.commitMethod)) return refuse("OPTIONS_INVALID", "an execution needs its preview and commit methods", "Bind both methods in the execution record.");
  if (!nonEmpty(binding.consumer)) return refuse("OPTIONS_INVALID", "an execution needs its consumer", "Bind the authenticated consumer in the execution record.");
  if (!nonEmpty(binding.account)) return refuse("PERMISSION_DENIED", "an execution needs its account", "Bind the account the person confirmed.");
  const effects = checkEffects(binding.effects);
  if (!effects.ok) return effects;
  const spend = effects.value.includes("spend");
  let maxCostUsdMicros = null;
  if (spend || binding.maxCostUsdMicros !== void 0) {
    if (authoritySource === "plugin-local" && binding.maxCostUsdMicros === void 0) {
      maxCostUsdMicros = null;
    } else {
      const ceiling = parseHostCostCeiling(binding.maxCostUsdMicros);
      if (!ceiling.ok) return refuse(ceiling.code, ceiling.what, ceiling.next);
      maxCostUsdMicros = ceiling.micros;
    }
  }
  const principal = jsonText(binding.principal, "the principal binding");
  if (!principal.ok) return principal;
  const authority = jsonText(binding.authority ?? {}, "the authority binding");
  if (!authority.ok) return authority;
  const targets = jsonText(binding.targets ?? {}, "the target binding");
  if (!targets.ok) return targets;
  for (const [field, value] of [
    ["actor expiry", binding.actorExpiresAt],
    ["credential expiry", binding.credentialExpiresAt],
    ["authority expiry", binding.authorityExpiresAt]
  ]) {
    if (value !== void 0 && (!Number.isFinite(value) || value < 0)) {
      return refuse("OPTIONS_INVALID", `the ${field} is not a time in milliseconds`, "Pass each expiry in epoch milliseconds.");
    }
  }
  return {
    ok: true,
    value: {
      authoritySource,
      operationId: textOrNull(binding.operationId),
      revoked: binding.revoked === true,
      package: binding.package,
      plugin: textOrNull(binding.plugin),
      manifest: binding.manifest,
      action: textOrNull(binding.action),
      capability: textOrNull(binding.capability),
      previewMethod: binding.previewMethod,
      commitMethod: binding.commitMethod,
      consumer: binding.consumer,
      account: binding.account,
      principalText: principal.text,
      tenant: textOrNull(binding.tenant),
      credential: textOrNull(binding.credential),
      policyVersion: textOrNull(binding.policyVersion),
      authorityText: authority.text,
      targetsText: targets.text,
      effects: effects.value,
      maxCostUsdMicros,
      actorExpiresAt: binding.actorExpiresAt ?? null,
      credentialExpiresAt: binding.credentialExpiresAt ?? null,
      authorityExpiresAt: binding.authorityExpiresAt ?? null
    }
  };
}
function planCostBoundMicros(binding, plan) {
  if (!binding.effects.includes("spend")) return { ok: true, costBoundMicros: null };
  const parsed = parseSpendCostBound(plan["cost"], { allowUnknown: binding.authoritySource === "plugin-local" });
  if (!parsed.ok) return refuse(parsed.code, parsed.what, parsed.next);
  if (parsed.kind === "unknown") {
    if (binding.authoritySource !== "plugin-local") {
      return refuse("UNAVAILABLE", "an unknown-price cost is not accepted with a host execution authority", "Supply an explicit USD micros upper bound before retrying.");
    }
    return { ok: true, costBoundMicros: null };
  }
  if (binding.maxCostUsdMicros === null) {
    if (binding.authoritySource === "plugin-local") return { ok: true, costBoundMicros: parsed.micros };
    return refuse("UNAVAILABLE", "the host cost ceiling is unknown; refusing a spending action", "Authenticate an exact USD micros cost ceiling before previewing this action.");
  }
  if (parsed.micros > binding.maxCostUsdMicros) {
    return refuse("BUDGET_EXCEEDED", "the preview cost bound exceeds the host cost ceiling", "Choose a cheaper action or ask the host for a new ceiling; do not retry the same bound.");
  }
  return { ok: true, costBoundMicros: parsed.micros };
}
function bindingOfRow(row) {
  return {
    ...row.authority_source === null ? {} : { authoritySource: row.authority_source },
    ...row.operation_id === null ? {} : { operationId: row.operation_id },
    package: row.package,
    ...row.plugin === null ? {} : { plugin: row.plugin },
    manifest: row.manifest,
    ...row.action === null ? {} : { action: row.action },
    ...row.capability === null ? {} : { capability: row.capability },
    previewMethod: row.preview_method,
    commitMethod: row.commit_method,
    consumer: row.consumer,
    account: row.account,
    principal: parseJson(row.principal_json),
    ...row.tenant === null ? {} : { tenant: row.tenant },
    ...row.credential === null ? {} : { credential: row.credential },
    ...row.policy_version === null ? {} : { policyVersion: row.policy_version },
    authority: parseJson(row.authority_json),
    targets: parseJson(row.targets_json),
    effects: JSON.parse(row.effects_json),
    ...row.max_cost_usd_micros === null ? {} : { maxCostUsdMicros: row.max_cost_usd_micros },
    ...row.actor_expires_at === null ? {} : { actorExpiresAt: row.actor_expires_at },
    ...row.credential_expires_at === null ? {} : { credentialExpiresAt: row.credential_expires_at },
    ...row.authority_expires_at === null ? {} : { authorityExpiresAt: row.authority_expires_at }
  };
}
function measurementRequestOfRow(row, claim, phase) {
  if (row.state !== "executing" || row.claimant !== claim.claimant || row.claim_epoch !== claim.epoch) {
    return refuse("PLAN_USED", `the claim for '${claim.planId}' is stale or fenced`, "Do not measure or dispatch; use an authorised status lookup.");
  }
  const bounds = spendBoundsOfRow(row);
  if (!bounds.ok) return bounds;
  if (!bounds.spend) return refuse("UNAVAILABLE", "only spending actions have trusted host measurements", "Measure trusted costs only for a spending execution.");
  if (!bounds.known) {
    return refuse("UNAVAILABLE", "the plan has no exact USD cost bound for trusted host measurement", "Preview the spending action again with an exact USD micros bound before host measurement.");
  }
  if (row.plan_json === null) return refuse("UNAVAILABLE", "the plan is missing for trusted host measurement", "Preview the spending action again and commit its plan.");
  let plan;
  try {
    plan = parseJson(row.plan_json);
  } catch {
    return refuse("UNAVAILABLE", "the stored plan is malformed for trusted host measurement", "Reconcile the journal and preview the action again.");
  }
  const capability = row.capability ?? `${row.plugin ?? ""}.${row.commit_method}`;
  return {
    ok: true,
    request: {
      phase,
      executionId: row.plan_id,
      planId: row.plan_id,
      bindingDigest: digestValue(bindingOfRow(row)),
      planDigest: digestValue(plan),
      previewDigest: row.preview_digest,
      approvedCostMicros: bounds.bound,
      maxCostUsdMicros: bounds.ceiling,
      attempt: claim.claimant,
      epoch: claim.epoch,
      package: row.package,
      manifest: row.manifest,
      ...row.action === null ? {} : { action: row.action },
      capability,
      consumer: row.consumer,
      account: row.account
    }
  };
}
function spendBoundsOfRow(row, options = {}) {
  let effects;
  try {
    effects = JSON.parse(row.effects_json);
  } catch {
    return refuse("UNAVAILABLE", "the execution effects are malformed; refusing dispatch", "Reconcile the journal and preview a new plan.");
  }
  if (!Array.isArray(effects) || !effects.includes("spend")) {
    return { ok: true, spend: false };
  }
  const unknownAllowed = row.authority_source === "plugin-local" && row.grant_jti === null && options.signedGrant !== true;
  if (row.cost_bound_micros === null) {
    if (unknownAllowed) {
      let plan;
      try {
        plan = parseJson(row.plan_json);
      } catch {
        return refuse("UNAVAILABLE", "the stored plan is malformed; refusing to continue", "Preview the action again with an exact USD micros bound.");
      }
      if (plan !== null && typeof plan === "object" && !Array.isArray(plan)) {
        const parsed = parseSpendCostBound(plan["cost"], { allowUnknown: true });
        if (parsed.ok && parsed.kind === "unknown") return { ok: true, spend: true, known: false, cost: parsed.cost };
        if (!parsed.ok) return refuse(parsed.code, parsed.what, parsed.next);
      }
    }
    return refuse("UNAVAILABLE", "the plan cost bound is unknown; refusing to continue", "Preview the action again with an exact USD micros bound.");
  }
  if (row.authority_source === "plugin-local") {
    return { ok: true, spend: true, known: true, bound: row.cost_bound_micros, ceiling: row.cost_bound_micros };
  }
  if (row.max_cost_usd_micros === null) {
    return refuse("UNAVAILABLE", "the plan cost bound or host ceiling is unknown; refusing to continue", "Preview the action again with an exact USD micros bound and authenticated host ceiling.");
  }
  if (row.cost_bound_micros > row.max_cost_usd_micros) {
    return refuse("BUDGET_EXCEEDED", "the plan cost bound exceeds the host cost ceiling", "Preview the action again with a bound within the current host ceiling.");
  }
  return { ok: true, spend: true, known: true, bound: row.cost_bound_micros, ceiling: row.max_cost_usd_micros };
}
function contextOfNormalized(binding) {
  return {
    ...binding.authoritySource === null ? {} : { authoritySource: binding.authoritySource },
    ...binding.operationId === null ? {} : { operationId: binding.operationId },
    ...binding.revoked ? { revoked: true } : {},
    package: binding.package,
    ...binding.plugin === null ? {} : { plugin: binding.plugin },
    manifest: binding.manifest,
    ...binding.action === null ? {} : { action: binding.action },
    ...binding.capability === null ? {} : { capability: binding.capability },
    previewMethod: binding.previewMethod,
    commitMethod: binding.commitMethod,
    consumer: binding.consumer,
    account: binding.account,
    principal: parseJson(binding.principalText),
    ...binding.tenant === null ? {} : { tenant: binding.tenant },
    ...binding.credential === null ? {} : { credential: binding.credential },
    ...binding.policyVersion === null ? {} : { policyVersion: binding.policyVersion },
    authority: parseJson(binding.authorityText),
    targets: parseJson(binding.targetsText),
    effects: binding.effects,
    ...binding.maxCostUsdMicros === null ? {} : { maxCostUsdMicros: binding.maxCostUsdMicros },
    ...binding.actorExpiresAt === null ? {} : { actorExpiresAt: binding.actorExpiresAt },
    ...binding.credentialExpiresAt === null ? {} : { credentialExpiresAt: binding.credentialExpiresAt },
    ...binding.authorityExpiresAt === null ? {} : { authorityExpiresAt: binding.authorityExpiresAt }
  };
}
function directPlanIdOf(binding) {
  const key = canonicalJson({
    operation_id: binding.operationId,
    package: binding.package,
    plugin: binding.plugin,
    manifest: binding.manifest,
    action: binding.action,
    capability: binding.capability,
    previewMethod: binding.previewMethod,
    commitMethod: binding.commitMethod,
    consumer: binding.consumer,
    account: binding.account,
    principal: binding.principalText,
    tenant: binding.tenant
  });
  return `direct:${createHash("sha256").update(key).digest("base64url")}`;
}
function nonEmptyText(value) {
  return typeof value === "string" && value.trim() !== "" && value.length <= 320 && ![...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}
function renewalCompatible(old, current) {
  if (old === null) return true;
  return current !== null && current >= old;
}
function revokedRefusal() {
  return refuse("PERMISSION_DENIED", "the authority for this execution has been revoked", "Ask the host for fresh authority and a new review.");
}
function matchesLegacyDirectRequest(row, binding, inputDigest) {
  if (row.input_digest !== inputDigest) return false;
  const context = contextOfNormalized(binding);
  if (!sameIdentity(row, context)) return false;
  if ((context.policyVersion ?? void 0) !== (row.policy_version ?? void 0)) return false;
  if (!sameJson(context.authority ?? {}, parseJson(row.authority_json))) return false;
  if (!sameJson(context.targets ?? {}, parseJson(row.targets_json))) return false;
  if ((context.maxCostUsdMicros ?? void 0) !== (row.max_cost_usd_micros ?? void 0)) return false;
  return sameJson([...context.effects ?? []], JSON.parse(row.effects_json));
}
function parseIntentJsonText(text) {
  let index = 0;
  let duplicate = false;
  const rootOperationIds = [];
  const fail = () => {
    throw new Error("invalid JSON");
  };
  const skip = () => {
    while (index < text.length && /\s/.test(text[index])) index += 1;
  };
  const parseString = () => {
    if (text[index] !== '"') fail();
    const start = index;
    index += 1;
    while (index < text.length) {
      const char = text[index];
      if (char === '"') {
        index += 1;
        try {
          return JSON.parse(text.slice(start, index));
        } catch {
          return fail();
        }
      }
      if (char === "\\") {
        index += 1;
        if (index >= text.length) fail();
        const escape = text[index];
        if (escape === "u") {
          index += 1;
          for (let step = 0; step < 4; step += 1) {
            if (!/[0-9a-fA-F]/.test(text[index] ?? "")) fail();
            index += 1;
          }
        } else if ('"\\/bfnrt'.includes(escape)) {
          index += 1;
        } else {
          fail();
        }
        continue;
      }
      if (char.charCodeAt(0) < 32) fail();
      index += 1;
    }
    return fail();
  };
  const parseNumber = () => {
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(index));
    if (match === null) return fail();
    index += match[0].length;
    const held = Number(match[0]);
    if (!Number.isFinite(held)) return fail();
    return held;
  };
  const parseValue = (root) => {
    skip();
    const char = text[index];
    if (char === '"') return parseString();
    if (char === "{") {
      index += 1;
      skip();
      const value = {};
      const seen = /* @__PURE__ */ new Set();
      if (text[index] === "}") {
        index += 1;
        return value;
      }
      for (; ; ) {
        skip();
        if (text[index] !== '"') fail();
        const key = parseString();
        if (seen.has(key)) duplicate = true;
        seen.add(key);
        skip();
        if (text[index] !== ":") fail();
        index += 1;
        const held = parseValue(false);
        if (root && key === "operation_id" && typeof held === "string") rootOperationIds.push(held);
        Object.defineProperty(value, key, { value: held, enumerable: true, configurable: true, writable: true });
        skip();
        if (text[index] === ",") {
          index += 1;
          continue;
        }
        if (text[index] === "}") {
          index += 1;
          break;
        }
        fail();
      }
      return value;
    }
    if (char === "[") {
      index += 1;
      skip();
      const value = [];
      if (text[index] === "]") {
        index += 1;
        return value;
      }
      for (; ; ) {
        value.push(parseValue(false));
        skip();
        if (text[index] === ",") {
          index += 1;
          continue;
        }
        if (text[index] === "]") {
          index += 1;
          break;
        }
        fail();
      }
      return value;
    }
    for (const [token, held] of [["true", true], ["false", false], ["null", null]]) {
      if (text.startsWith(token, index)) {
        index += token.length;
        return held;
      }
    }
    if (char === "-" || char !== void 0 && char >= "0" && char <= "9") return parseNumber();
    return fail();
  };
  try {
    const value = parseValue(true);
    skip();
    if (index !== text.length) return { ok: false };
    return { ok: true, value, duplicate, rootOperationIds };
  } catch {
    return { ok: false };
  }
}
var FALLBACK_KEY_SCAN_LIMIT = 512;
var FALLBACK_VALUE_SCAN_LIMIT = 4096;
function fallbackOperationIds(text) {
  const ids = [];
  let quote = text.indexOf('"');
  while (quote !== -1) {
    const next = text[quote + 1];
    if (next === "o" || next === "\\") {
      const keyEnd = scanIntentStringEnd(text, quote, quote + FALLBACK_KEY_SCAN_LIMIT);
      if (keyEnd !== void 0) {
        let key;
        try {
          key = JSON.parse(text.slice(quote, keyEnd));
        } catch {
          key = void 0;
        }
        if (key === "operation_id") {
          let index = skipIntentWhitespace(text, keyEnd);
          if (text[index] === ":") {
            index = skipIntentWhitespace(text, index + 1);
            if (text[index] === '"') {
              const valueEnd = scanIntentStringEnd(text, index, index + FALLBACK_VALUE_SCAN_LIMIT);
              if (valueEnd !== void 0) {
                try {
                  const held = JSON.parse(text.slice(index, valueEnd));
                  if (typeof held === "string") ids.push(held);
                } catch {
                }
              }
            }
          }
        }
      }
    }
    quote = text.indexOf('"', quote + 1);
  }
  return ids;
}
var DIRECT_INTENT_KEYS = ["at", "operation_id", "method", "capability", "action", "input_digest", "context_digest", "grant_jti", "authority_source", "effects"];
function skipIntentWhitespace(text, index) {
  let held = index;
  while (held < text.length && /\s/.test(text[held])) held += 1;
  return held;
}
function parseIntentStringAt(text, start) {
  if (text[start] !== '"') return { ok: false };
  let index = start + 1;
  while (index < text.length) {
    const char = text[index];
    if (char === '"') {
      index += 1;
      try {
        return { ok: true, value: JSON.parse(text.slice(start, index)), end: index };
      } catch {
        return { ok: false };
      }
    }
    if (char === "\\") {
      index += 1;
      if (index >= text.length) return { ok: false };
      const escape = text[index];
      if (escape === "u") {
        index += 1;
        for (let step = 0; step < 4; step += 1) {
          if (!/[0-9a-fA-F]/.test(text[index] ?? "")) return { ok: false };
          index += 1;
        }
      } else if ('"\\/bfnrt'.includes(escape)) {
        index += 1;
      } else {
        return { ok: false };
      }
      continue;
    }
    if (char.charCodeAt(0) < 32) return { ok: false };
    index += 1;
  }
  return { ok: false };
}
function scanIntentStringEnd(text, start, limit = text.length) {
  if (text[start] !== '"') return void 0;
  let index = start + 1;
  const cap = Math.min(text.length, limit);
  while (index < cap) {
    const char = text[index];
    if (char === '"') return index + 1;
    if (char === "\\") {
      index += 2;
      continue;
    }
    index += 1;
  }
  return void 0;
}
function scanIntentScalar(text, start) {
  let end;
  for (const literal of ["true", "false", "null"]) {
    if (text.startsWith(literal, start)) {
      end = start + literal.length;
      break;
    }
  }
  if (end === void 0) {
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(start));
    if (match !== null) end = start + match[0].length;
  }
  if (end === void 0) return void 0;
  const next = text[end];
  if (next !== void 0 && !/[\s,}\]]/.test(next)) return void 0;
  return end;
}
function skipIntentValue(text, start) {
  let index = skipIntentWhitespace(text, start);
  if (index >= text.length) return { end: index, complete: false };
  const first = text[index];
  if (first === '"') {
    const stringEnd = scanIntentStringEnd(text, index);
    return stringEnd === void 0 ? { end: text.length, complete: false } : { end: stringEnd, complete: true };
  }
  if (first === "{" || first === "[") {
    const stack = [];
    while (index < text.length) {
      const char = text[index];
      if (char === '"') {
        const stringEnd = scanIntentStringEnd(text, index);
        if (stringEnd === void 0) return { end: text.length, complete: false };
        index = stringEnd;
        continue;
      }
      if (char === "{" || char === "[") {
        stack.push(char === "{" ? "}" : "]");
      } else if (char === "}" || char === "]") {
        if (stack.pop() !== char) return { end: text.length, complete: false };
        if (stack.length === 0) return { end: index + 1, complete: true };
      }
      index += 1;
    }
    return { end: text.length, complete: false };
  }
  const scalarEnd = scanIntentScalar(text, index);
  return scalarEnd === void 0 ? { end: index, complete: false } : { end: scalarEnd, complete: true };
}
function rootOperationIdsTolerant(text) {
  const ids = [];
  let index = skipIntentWhitespace(text, 0);
  if (text[index] !== "{") return { ids, traversable: false };
  index += 1;
  let traversable = false;
  while (index <= text.length) {
    index = skipIntentWhitespace(text, index);
    if (index >= text.length) break;
    if (text[index] === "}") {
      index += 1;
      traversable = skipIntentWhitespace(text, index) === text.length;
      break;
    }
    if (text[index] !== '"') break;
    const key = parseIntentStringAt(text, index);
    if (!key.ok) break;
    index = skipIntentWhitespace(text, key.end);
    if (text[index] !== ":") break;
    index = skipIntentWhitespace(text, index + 1);
    if (key.value === "operation_id" && text[index] === '"') {
      const held = parseIntentStringAt(text, index);
      if (held.ok) {
        ids.push(held.value);
        index = held.end;
      } else {
        const skipped = skipIntentValue(text, index);
        index = skipped.end;
        if (!skipped.complete) break;
      }
    } else {
      const skipped = skipIntentValue(text, index);
      index = skipped.end;
      if (!skipped.complete) break;
    }
    index = skipIntentWhitespace(text, index);
    if (text[index] === ",") {
      index += 1;
      const next = skipIntentWhitespace(text, index);
      if (next >= text.length || text[next] === "}") break;
      continue;
    }
    if (text[index] === "}") {
      index += 1;
      traversable = skipIntentWhitespace(text, index) === text.length;
      break;
    }
    break;
  }
  return { ids, traversable };
}
function isStrictJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}
var DIRECT_INTENT_CANONICAL_SQL = `json_object(
  'action', json_extract(intent_json, '$.action'),
  'at', json_extract(intent_json, '$.at'),
  'authority_source', json_extract(intent_json, '$.authority_source'),
  'capability', json_extract(intent_json, '$.capability'),
  'context_digest', json_extract(intent_json, '$.context_digest'),
  'effects', json_extract(intent_json, '$.effects'),
  'grant_jti', json_extract(intent_json, '$.grant_jti'),
  'input_digest', json_extract(intent_json, '$.input_digest'),
  'method', json_extract(intent_json, '$.method'),
  'operation_id', json_extract(intent_json, '$.operation_id')
)`;
var SUSPECT_INTENT_WHERE = "intent_json IS NOT NULL";
var SUSPECT_INTENT_SCOPE = `(json_extract(intent_json, '$.authority_source') IS NOT NULL OR json_extract(intent_json, '$.operation_id') IS NOT NULL OR instr(intent_json, '"operation_id"') > 0 OR instr(intent_json, 'authority_source') > 0 OR instr(intent_json, '\\u') > 0)`;
var SUSPECT_INTENT_EXPRESSION = `CASE WHEN json_valid(intent_json) = 0 THEN 1 WHEN ${SUSPECT_INTENT_SCOPE} AND (operation_id IS NOT json_extract(intent_json, '$.operation_id') OR intent_json != ${DIRECT_INTENT_CANONICAL_SQL}) THEN 1 END`;
var SUSPECT_INTENT_PREDICATE = `${SUSPECT_INTENT_WHERE} AND (${SUSPECT_INTENT_EXPRESSION}) = 1`;
var SUSPECT_INTENT_INDEX_SQL = `CREATE INDEX executions_suspect_intent ON executions(${SUSPECT_INTENT_EXPRESSION}) WHERE ${SUSPECT_INTENT_PREDICATE}`;
var SUSPECT_INTENT_INDEX_CREATE = `CREATE INDEX IF NOT EXISTS executions_suspect_intent ON executions(${SUSPECT_INTENT_EXPRESSION}) WHERE ${SUSPECT_INTENT_PREDICATE}`;
function directIntentMatchesRow(row) {
  if (row.intent_json === null) return false;
  const parsed = parseIntentJsonText(row.intent_json);
  if (!parsed.ok || parsed.duplicate) return false;
  if (parsed.value === null || typeof parsed.value !== "object" || Array.isArray(parsed.value)) return false;
  try {
    if (canonicalJson(parsed.value) !== row.intent_json) return false;
  } catch {
    return false;
  }
  const intent = parsed.value;
  if (Object.keys(intent).length !== DIRECT_INTENT_KEYS.length) return false;
  for (const key of DIRECT_INTENT_KEYS) if (!Object.hasOwn(intent, key)) return false;
  if (typeof intent["operation_id"] !== "string" || intent["operation_id"] !== row.operation_id) return false;
  if (typeof intent["method"] !== "string" || intent["method"] !== row.commit_method) return false;
  if (typeof intent["capability"] !== "string" || intent["capability"] !== (row.capability ?? `${row.plugin ?? ""}.${row.commit_method}`)) return false;
  if (intent["action"] !== row.action) return false;
  if (typeof intent["input_digest"] !== "string" || intent["input_digest"] !== row.input_digest) return false;
  if (intent["context_digest"] !== row.context_digest) return false;
  if (intent["grant_jti"] !== row.grant_jti) return false;
  if (intent["authority_source"] !== row.authority_source) return false;
  if (typeof intent["at"] !== "number" || !Number.isFinite(intent["at"]) || intent["at"] !== row.created_at) return false;
  let effects;
  try {
    effects = JSON.parse(row.effects_json);
  } catch {
    return false;
  }
  return Array.isArray(intent["effects"]) && sameJson(intent["effects"], effects);
}
function hardenJournalPermissions(path, hardenDir) {
  if (process.platform === "win32") return;
  if (hardenDir) {
    const dir = dirname(path);
    try {
      chmodSync(dir, 448);
    } catch (error) {
      const code = error.code;
      if (code !== "ENOENT" && code !== "EPERM") throw error;
    }
  }
  for (const file of [path, `${path}-wal`, `${path}-shm`]) {
    try {
      chmodSync(file, 384);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
}
function openUnavailableExecutionJournal(path, reason, next = "Fix or remove the damaged journal path and restart OpenCode.") {
  const unavailable = () => refuse("UNAVAILABLE", `the execution journal could not be opened: ${reason}`, next);
  return {
    path,
    workerId: "unavailable",
    grantStore: {
      async consume() {
        return false;
      }
    },
    consumeGrant: () => false,
    recordPlan: unavailable,
    joinPlan: unavailable,
    planOwner: () => void 0,
    reserve: unavailable,
    accountOf: () => void 0,
    planHasSecret: () => false,
    check: unavailable,
    release: () => {
    },
    refuse: unavailable,
    claim: unavailable,
    measurementRequest: unavailable,
    beginDispatch: unavailable,
    complete: unavailable,
    fail: unavailable,
    beginDirect: unavailable,
    recover: () => ({ expired: 0, reservationsFenced: 0, nonDispatchFailed: 0, uncertain: 0 }),
    status: unavailable,
    prune: () => ({ records: 0, grants: 0 }),
    close: () => {
    }
  };
}
var LOCK_RETRY_DELAYS_MS = [50, 100, 200, 400, 800];
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
function isDatabaseLocked(error) {
  const message = error instanceof Error ? error.message : String(error);
  return /database is locked|SQLITE_BUSY/i.test(message);
}
function openExecutionJournal(options) {
  const path = options.path;
  if (typeof path !== "string" || path.trim() === "") {
    throw new Error("OPTIONS_INVALID: the execution journal needs a file path. Next step: pass a durable SQLite path; there is no in-memory fallback.");
  }
  if (path === ":memory:" || path.startsWith("file::memory:")) {
    throw new Error("OPTIONS_INVALID: the execution journal cannot be an in-memory database. Next step: pass a durable file path so grants and plans survive a restart.");
  }
  const dir = dirname(path);
  const createdDir = !existsSync(dir);
  mkdirSync(dir, { recursive: true, mode: 448 });
  const hardenDir = createdDir || options.hardenDir === true;
  hardenJournalPermissions(path, hardenDir);
  let db;
  const started = Date.now();
  for (let attempt = 0; ; attempt += 1) {
    try {
      db = new DatabaseSync(path);
      db.exec("PRAGMA busy_timeout = 5000");
      db.exec("PRAGMA journal_mode = WAL");
      db.exec("PRAGMA synchronous = FULL");
      db.exec("PRAGMA secure_delete = ON");
      db.exec(SCHEMA);
      break;
    } catch (error) {
      try {
        db?.close();
      } catch {
      }
      db = void 0;
      if (isDatabaseLocked(error) && attempt < LOCK_RETRY_DELAYS_MS.length && Date.now() - started < 5e3) {
        sleepSync(LOCK_RETRY_DELAYS_MS[attempt]);
        continue;
      }
      throw error;
    }
  }
  hardenJournalPermissions(path, hardenDir);
  const requiredColumns = [
    "actor_expires_at",
    "credential_expires_at",
    "authority_expires_at",
    "max_cost_usd_micros",
    "cost_bound_micros",
    "owner",
    "owner_pid",
    "owner_start",
    "owner_instance",
    "authority_source",
    "operation_id",
    "context_digest",
    "has_secret"
  ];
  const columnsOf = () => new Set(db.prepare("PRAGMA table_info(executions)").all().map((column) => column.name));
  const initialColumns = columnsOf();
  if (requiredColumns.some((column) => !initialColumns.has(column))) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const columns = columnsOf();
      for (const column of ["actor_expires_at", "credential_expires_at", "authority_expires_at", "max_cost_usd_micros", "cost_bound_micros"]) {
        if (!columns.has(column)) db.exec(`ALTER TABLE executions ADD COLUMN ${column} INTEGER`);
      }
      if (!columns.has("owner")) db.exec("ALTER TABLE executions ADD COLUMN owner TEXT NOT NULL DEFAULT 'door'");
      for (const column of ["owner_pid", "owner_start", "owner_instance"]) {
        if (!columns.has(column)) db.exec(`ALTER TABLE executions ADD COLUMN ${column} ${column === "owner_pid" ? "INTEGER" : "TEXT"}`);
      }
      if (!columns.has("authority_source")) db.exec("ALTER TABLE executions ADD COLUMN authority_source TEXT");
      if (!columns.has("operation_id")) db.exec("ALTER TABLE executions ADD COLUMN operation_id TEXT");
      if (!columns.has("context_digest")) db.exec("ALTER TABLE executions ADD COLUMN context_digest TEXT");
      if (!columns.has("has_secret")) db.exec("ALTER TABLE executions ADD COLUMN has_secret INTEGER NOT NULL DEFAULT 0");
      db.exec("COMMIT");
    } catch (error) {
      try {
        db.exec("ROLLBACK");
      } catch {
      }
      db.close();
      throw error;
    }
  }
  db.exec("DROP INDEX IF EXISTS executions_intent_operation_id");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS executions_operation_id ON executions(operation_id) WHERE operation_id IS NOT NULL");
  const existingSuspectIndex = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'executions_suspect_intent'").get();
  if (existingSuspectIndex !== void 0 && existingSuspectIndex.sql !== SUSPECT_INTENT_INDEX_SQL) {
    db.exec("DROP INDEX executions_suspect_intent");
  }
  db.exec(SUSPECT_INTENT_INDEX_CREATE);
  const checkpointTruncate = () => {
    try {
      db.exec("PRAGMA busy_timeout = 0");
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    } catch {
    } finally {
      try {
        db.exec("PRAGMA busy_timeout = 5000");
      } catch {
      }
    }
  };
  const userVersionRow = db.prepare("PRAGMA user_version").get();
  if ((userVersionRow?.user_version ?? 0) < 1) {
    try {
      db.exec("PRAGMA busy_timeout = 0");
      db.exec("UPDATE executions SET plan_json = NULL, plan_bytes = 0 WHERE state IN ('succeeded','failed','uncertain') AND (plan_json IS NOT NULL OR plan_bytes != 0)");
      db.exec("VACUUM");
      db.exec("PRAGMA user_version = 1");
    } catch {
    } finally {
      try {
        db.exec("PRAGMA busy_timeout = 5000");
      } catch {
      }
    }
  }
  checkpointTruncate();
  const now = options.now ?? Date.now;
  const workerId = options.workerId ?? randomUUID();
  const journalInstance = randomUUID();
  const writeOnlyKey = randomBytes(32);
  const planTtlMs = Math.min(options.planTtlMs ?? PLAN_TTL_MS, PLAN_TTL_MS);
  const resultMaxBytes = Math.min(options.resultMaxBytes ?? RESULT_MAX_BYTES, 1048576);
  const tombstoneMs = Math.max(options.tombstoneMs ?? DEFAULT_TOMBSTONE_MS, 0);
  const transaction = (action) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = action();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        db.exec("ROLLBACK");
      } catch {
      }
      throw error;
    }
  };
  const rowOf = (planId) => db.prepare("SELECT * FROM executions WHERE plan_id = ?").get(planId);
  const update = (sql, ...params) => Number(db.prepare(sql).run(...params).changes);
  const insertPlanRow = (planId, owner, binding, costBoundMicros, inputDigest, previewDigest, planText, hasSecret, at, expiresAt) => {
    db.prepare(
      `INSERT INTO executions (plan_id, owner, owner_pid, owner_start, owner_instance, authority_source, package, plugin, manifest, action, capability, preview_method, commit_method, consumer, account, principal_json, tenant, credential, policy_version, authority_json, targets_json, effects_json, max_cost_usd_micros, cost_bound_micros, input_digest, preview_digest, plan_json, plan_bytes, has_secret, state, claim_epoch, created_at, updated_at, expires_at, actor_expires_at, credential_expires_at, authority_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'planned', 0, ?, ?, ?, ?, ?, ?)`
    ).run(
      planId,
      owner,
      process.pid,
      CURRENT_PROCESS_START === "" ? null : CURRENT_PROCESS_START,
      journalInstance,
      binding.authoritySource,
      binding.package,
      binding.plugin,
      binding.manifest,
      binding.action,
      binding.capability,
      binding.previewMethod,
      binding.commitMethod,
      binding.consumer,
      binding.account,
      binding.principalText,
      binding.tenant,
      binding.credential,
      binding.policyVersion,
      binding.authorityText,
      binding.targetsText,
      JSON.stringify(binding.effects),
      binding.maxCostUsdMicros,
      costBoundMicros,
      inputDigest,
      previewDigest,
      planText,
      Buffer.byteLength(planText),
      hasSecret ? 1 : 0,
      at,
      at,
      expiresAt,
      binding.actorExpiresAt,
      binding.credentialExpiresAt,
      binding.authorityExpiresAt
    );
  };
  const insertGrant = (claims, planId, kind, at, digest = claims.digest) => {
    const receipt = {
      aud: claims.aud,
      consumer: claims.consumer,
      capability: claims.capability,
      account: claims.account,
      act: claims.act,
      digest,
      manifest: claims.manifest,
      iat: claims.iat,
      exp: claims.exp,
      jti: claims.jti,
      ...claims.cfm === true ? { cfm: true } : {}
    };
    const changed = Number(db.prepare("INSERT OR IGNORE INTO grant_uses (jti, plan_id, kind, claims_json, first_used_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)").run(claims.jti, planId, kind, canonicalJson(receipt), at, claims.exp * 1e3).changes);
    return changed === 1;
  };
  const insertDirectRow = (planId, binding, operationId, grantJti, inputDigest, contextDigest, claimant, intent, at, expiresAt) => {
    db.prepare(
      `INSERT INTO executions (plan_id, owner_pid, owner_start, owner_instance, authority_source, operation_id, package, plugin, manifest, action, capability, preview_method, commit_method, consumer, account, principal_json, tenant, credential, policy_version, authority_json, targets_json, effects_json, max_cost_usd_micros, cost_bound_micros, input_digest, preview_digest, context_digest, plan_json, plan_bytes, state, claimant, claim_epoch, dispatched, intent_json, grant_jti, created_at, updated_at, expires_at, actor_expires_at, credential_expires_at, authority_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, 'executing', ?, 1, 0, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      planId,
      process.pid,
      CURRENT_PROCESS_START === "" ? null : CURRENT_PROCESS_START,
      journalInstance,
      binding.authoritySource,
      operationId,
      binding.package,
      binding.plugin,
      binding.manifest,
      binding.action,
      binding.capability,
      binding.previewMethod,
      binding.commitMethod,
      binding.consumer,
      binding.account,
      binding.principalText,
      binding.tenant,
      binding.credential,
      binding.policyVersion,
      binding.authorityText,
      binding.targetsText,
      JSON.stringify(binding.effects),
      binding.maxCostUsdMicros,
      null,
      inputDigest,
      inputDigest,
      contextDigest,
      claimant,
      intent,
      grantJti,
      at,
      at,
      expiresAt,
      binding.actorExpiresAt,
      binding.credentialExpiresAt,
      binding.authorityExpiresAt
    );
  };
  const checkGrantForRow = (row, claims, at) => {
    if (claims.aud !== row.package) return refuse("GRANT_INVALID", "the grant is for another audience", "Issue a grant for the installed package.");
    if (claims.consumer !== row.consumer) return refuse("PERMISSION_DENIED", "the grant is for another consumer", "Use the grant issued to this consumer.");
    if (claims.account !== row.account) return refuse("ACCOUNT_MISMATCH", "the grant is for another account than the plan", "Issue the grant for the account the plan was made for.");
    if (claims.manifest !== row.manifest) return refuse("GRANT_INVALID", "the grant is for another manifest", "Ask the host to issue a fresh grant for the installed manifest.");
    const capability = row.capability ?? row.commit_method;
    if (claims.capability !== capability && claims.capability !== `${row.plugin ?? ""}.${row.commit_method}`) {
      return refuse("GRANT_INVALID", "the grant is for another capability", "Ask the host to issue a fresh grant for this method.");
    }
    const expectedAct = row.action ?? capability;
    if (claims.act !== expectedAct) return refuse("GRANT_INVALID", "the grant is for another action", "Ask the host to issue a fresh grant for this action.");
    let expectedDigest;
    try {
      expectedDigest = digestInput({ planId: row.plan_id });
    } catch {
      return refuse("GRANT_INVALID", "the plan input cannot be canonicalised", "Ask the host to issue a fresh grant for this plan.");
    }
    if (claims.digest !== expectedDigest) return refuse("GRANT_INVALID", "the grant is not for this plan", "Ask the host to issue a fresh grant for this plan.");
    if (claims.exp * 1e3 <= at) return refuse("GRANT_INVALID", "the grant has expired", "Ask the host to issue a fresh grant for this action.");
    const effects = JSON.parse(row.effects_json);
    if (!(effects.length === 1 && effects[0] === "local") && claims.cfm !== true) {
      return refuse("GRANT_INVALID", "the grant carries no person's confirmation", "Ask the host to issue a fresh confirmed grant for this action.");
    }
    return void 0;
  };
  const markFailed = (row, at, error) => {
    db.prepare("UPDATE executions SET state = 'failed', claimant = NULL, dispatched = 0, plan_json = NULL, plan_bytes = 0, result_json = NULL, result_bytes = NULL, failure_json = ?, claim_epoch = claim_epoch + 1, updated_at = ? WHERE plan_id = ?").run(failureJson(error, at), at, row.plan_id);
  };
  const isExpiredFailure = (row) => {
    if (row.state !== "failed") return false;
    const failureInfo = failureOfRow(row);
    return failureInfo?.code === "PLAN_INVALID" && /expired/i.test(failureInfo.reason);
  };
  const markUncertain = (row, at, error) => {
    db.prepare("UPDATE executions SET state = 'uncertain', claimant = NULL, plan_json = NULL, plan_bytes = 0, result_json = NULL, result_bytes = NULL, failure_json = ?, claim_epoch = claim_epoch + 1, updated_at = ? WHERE plan_id = ?").run(failureJson(error, at), at, row.plan_id);
  };
  const pruneAt = (at) => {
    const expiredPlans = update("DELETE FROM executions WHERE state IN ('planned','reserved') AND expires_at <= ? AND grant_jti IS NULL", at);
    const records = update("DELETE FROM executions WHERE state IN ('succeeded','failed') AND updated_at + ? <= ?", tombstoneMs, at);
    const cleared = update("UPDATE executions SET plan_json = NULL, plan_bytes = 0 WHERE state IN ('succeeded','failed','uncertain') AND (plan_json IS NOT NULL OR plan_bytes != 0)");
    const grants = update("DELETE FROM grant_uses WHERE expires_at <= ? AND jti NOT IN (SELECT grant_jti FROM executions WHERE grant_jti IS NOT NULL)", at);
    return { records: records + expiredPlans, grants, cleared };
  };
  const storedResultOf = (row) => stripTopLevelUsage(parseJson(row.result_json));
  const claimOfRow = (row, consumedGrantJti) => ({
    planId: row.plan_id,
    claimant: row.claimant ?? "",
    epoch: row.claim_epoch,
    account: row.account,
    ...row.plan_json === null ? {} : { plan: parseJson(row.plan_json) },
    effects: JSON.parse(row.effects_json),
    ...row.action === null ? {} : { action: row.action },
    ...row.capability === null ? {} : { capability: row.capability },
    ...consumedGrantJti === void 0 ? {} : { consumedGrantJti }
  });
  const journal = {
    path,
    workerId,
    now,
    grantStore: {
      async consume(claims) {
        return journal.consumeGrant(claims);
      }
    },
    recordPlan(record) {
      const normalized = normalizeBinding(record);
      if (!normalized.ok) return normalized;
      const binding = normalized.value;
      if (binding.revoked) return revokedRefusal();
      const planId = record.planId ?? mintPlanId();
      if (typeof planId !== "string" || planId.length === 0 || planId.length > 256) return refuse("PLAN_INVALID", "the plan id is not usable", "Use a minted plan id.");
      const input = inputDigestOf(record.inputSchema !== void 0 ? redactWriteOnly(record.input, record.inputSchema, writeOnlyKey) : record.input);
      if (!input.ok) return input;
      const planInfo = jsonText(record.plan, "the plan answer");
      if (!planInfo.ok) return planInfo;
      if (Buffer.byteLength(planInfo.text) > PLAN_MAX_BYTES) return refuse("PLAN_INVALID", `the stored plan is over the ${PLAN_MAX_BYTES}-byte limit`, "Keep the plan answer at most 64 KB of JSON.");
      const planObject = JSON.parse(planInfo.text);
      if (planObject === null || typeof planObject !== "object" || Array.isArray(planObject)) return refuse("PLAN_INVALID", "the plan answer must be a JSON object", "Answer the preview as an object.");
      const previewDigest = previewDigestOf(planObject);
      const costBound = planCostBoundMicros(binding, planObject);
      if (!costBound.ok) return costBound;
      let prunedAny = false;
      const outcome = transaction(() => {
        const at = now();
        const pruned = pruneAt(at);
        prunedAny = pruned.records > 0 || pruned.grants > 0 || pruned.cleared > 0;
        const ttl = Math.min(Math.max(record.ttlMs ?? planTtlMs, 1), PLAN_TTL_MS);
        const requestedExpiry = record.expiresAt ?? at + ttl;
        if (!Number.isFinite(requestedExpiry)) return refuse("PLAN_INVALID", "the plan expiry is not a time in milliseconds", "Pass an expiry in epoch milliseconds.");
        const boundExpiry = earliestBindingExpiry(binding);
        const expiresAt = boundExpiry === void 0 ? Math.min(requestedExpiry, at + PLAN_TTL_MS) : Math.min(requestedExpiry, boundExpiry, at + PLAN_TTL_MS);
        if (expiresAt <= at || boundExpiry !== void 0 && boundExpiry <= at) return refuse("PLAN_INVALID", "the plan expires before it can be committed", "Ask the host for fresh authority and preview again.");
        if (rowOf(planId) !== void 0) return refuse("PLAN_INVALID", `a plan with id '${planId}' already exists`, "Use a fresh planId; never reuse a live or tombstoned id.");
        insertPlanRow(planId, "door", binding, costBound.costBoundMicros, input.digest, previewDigest, planInfo.text, record.hasSecret === true, at, expiresAt);
        return { ok: true, planId, expiresAt };
      });
      if (prunedAny) checkpointTruncate();
      return outcome;
    },
    joinPlan(record, joinOptions = {}) {
      const normalized = normalizeBinding(record);
      if (!normalized.ok) return normalized;
      const binding = normalized.value;
      if (binding.revoked) return revokedRefusal();
      const planId = record.planId ?? mintPlanId();
      if (typeof planId !== "string" || planId.length === 0 || planId.length > 256) return refuse("PLAN_INVALID", "the plan id is not usable", "Use a minted plan id.");
      const input = inputDigestOf(record.inputSchema !== void 0 ? redactWriteOnly(record.input, record.inputSchema, writeOnlyKey) : record.input);
      if (!input.ok) return input;
      const planInfo = jsonText(record.plan, "the plan answer");
      if (!planInfo.ok) return planInfo;
      if (Buffer.byteLength(planInfo.text) > PLAN_MAX_BYTES) return refuse("PLAN_INVALID", `the stored plan is over the ${PLAN_MAX_BYTES}-byte limit`, "Keep the plan answer at most 64 KB of JSON.");
      const planObject = JSON.parse(planInfo.text);
      if (planObject === null || typeof planObject !== "object" || Array.isArray(planObject)) return refuse("PLAN_INVALID", "the plan answer must be a JSON object", "Answer the preview as an object.");
      const previewDigest = previewDigestOf(planObject);
      const costBound = planCostBoundMicros(binding, planObject);
      if (!costBound.ok) return costBound;
      const owner = joinOptions.owner ?? "host";
      return transaction(() => {
        const at = now();
        const ttl = Math.min(Math.max(record.ttlMs ?? planTtlMs, 1), PLAN_TTL_MS);
        const requestedExpiry = record.expiresAt ?? at + ttl;
        if (!Number.isFinite(requestedExpiry)) return refuse("PLAN_INVALID", "the plan expiry is not a time in milliseconds", "Pass an expiry in epoch milliseconds.");
        const boundExpiry = earliestBindingExpiry(binding);
        const expiresAt = boundExpiry === void 0 ? Math.min(requestedExpiry, at + PLAN_TTL_MS) : Math.min(requestedExpiry, boundExpiry, at + PLAN_TTL_MS);
        if (expiresAt <= at || boundExpiry !== void 0 && boundExpiry <= at) return refuse("PLAN_INVALID", "the plan expires before it can be committed", "Ask the host for fresh authority and preview again.");
        const existing = rowOf(planId);
        if (existing !== void 0) {
          const context = contextOfNormalized(binding);
          if (!rowToBinding(existing, context) || existing.input_digest !== input.digest || existing.preview_digest !== previewDigest || existing.cost_bound_micros !== costBound.costBoundMicros) {
            return refuse("PLAN_INVALID", `the existing plan '${planId}' does not match this execution binding`, "Use one host execution authority for preview and commit, or preview again.");
          }
          return { ok: true, planId, owner: existing.owner, joined: true };
        }
        insertPlanRow(planId, owner, binding, costBound.costBoundMicros, input.digest, previewDigest, planInfo.text, record.hasSecret === true, at, expiresAt);
        return { ok: true, planId, owner, joined: false };
      });
    },
    planOwner(planId) {
      const row = rowOf(planId);
      return row?.owner;
    },
    reserve(planId, context) {
      let removedContent = false;
      const outcome = transaction(() => {
        const at = now();
        const row = rowOf(planId);
        if (row === void 0) return refuse("PLAN_INVALID", `there is no plan '${planId}'`, "Plan again and commit with the planId it answers.");
        if (context.commitMethod !== void 0 && context.commitMethod !== row.commit_method) {
          return refuse("PLAN_INVALID", `the plan '${planId}' commits ${row.commit_method}, not ${context.commitMethod}`, "Commit the plan through the method its preview named.");
        }
        if (!sameIdentity(row, context)) return refuse("PERMISSION_DENIED", "this caller, consumer or account does not match the plan", "Ask the same person and consumer to continue this plan.");
        if (context.revoked === true || !sameAuthority(row, context)) return refuse("PLAN_INVALID", "the plan's authority, expiry, policy, cost ceiling or target changed; a new review is required", "Preview the action again and ask the person to confirm the new plan.");
        if (bindingExpired(row, at)) {
          if (row.state === "planned" || row.state === "reserved") {
            markFailed(row, at, { code: "PLAN_INVALID", what: "the plan expired with its bound actor, credential or authority" });
            removedContent = true;
          }
          if (row.state === "planned" || row.state === "reserved" || row.state === "succeeded") {
            return refuse("PLAN_INVALID", `the plan '${planId}' expired with its bound actor, credential or authority`, "Preview the action again and ask the person to confirm the new plan.");
          }
        }
        if (row.state === "planned" || row.state === "reserved" || row.state === "executing") {
          const storedBounds = spendBoundsOfRow(row);
          if (!storedBounds.ok) return storedBounds;
        }
        if (row.state === "planned") {
          if (row.expires_at <= at) {
            markFailed(row, at, { code: "PLAN_INVALID", what: "the plan expired before it was committed" });
            removedContent = true;
            return refuse("PLAN_INVALID", `the plan '${planId}' expired before it was committed`, "Plan again and commit with the new planId.");
          }
          const token = randomUUID();
          const epoch = row.claim_epoch + 1;
          update("UPDATE executions SET state = 'reserved', claimant = ?, claim_epoch = ?, updated_at = ? WHERE plan_id = ? AND state = 'planned'", token, epoch, at, planId);
          return {
            ok: true,
            reservation: { planId, claimant: token, epoch, account: row.account, plan: parseJson(row.plan_json), replay: false }
          };
        }
        if (row.state === "reserved") {
          if (row.expires_at <= at) {
            markFailed(row, at, { code: "PLAN_INVALID", what: "the stale reservation expired before dispatch" });
            removedContent = true;
            return refuse("PLAN_INVALID", `the plan '${planId}' expired`, "Plan again and commit with the new planId.");
          }
          return refuse("PLAN_USED", `the plan '${planId}' is already reserved by another call`, "Wait for the call, or plan again to make a new one.");
        }
        if (row.state === "executing") return refuse("PLAN_USED", `the plan '${planId}' is already executing; do not retry or replace it automatically`, RECONCILIATION_NEXT);
        if (row.state === "uncertain") return refuse("PLAN_USED", `the plan '${planId}' has an uncertain outcome; do not retry or replace it automatically`, RECONCILIATION_NEXT);
        if (row.state === "failed") {
          if (isExpiredFailure(row)) return refuse("PLAN_INVALID", `the plan '${planId}' expired`, "Plan again and commit with the new planId.");
          return refuse("PLAN_USED", `the plan '${planId}' failed before completion`, "Plan again to make a new one; this plan never executes.");
        }
        if (row.state === "succeeded") {
          if (row.updated_at + tombstoneMs <= at) return refuse("PLAN_INVALID", `the plan '${planId}' is no longer retained`, "Plan again; a tombstone that was evicted is never executable.");
          const token = randomUUID();
          return {
            ok: true,
            reservation: {
              planId,
              claimant: token,
              epoch: row.claim_epoch,
              account: row.account,
              plan: parseJson(row.plan_json),
              replay: true,
              replayedResult: storedResultOf(row)
            }
          };
        }
        return refuse("PLAN_INVALID", `the plan '${planId}' cannot be committed`, "Plan again.");
      });
      if (removedContent) checkpointTruncate();
      return outcome;
    },
    accountOf(planId) {
      return rowOf(planId)?.account;
    },
    planHasSecret(planId) {
      return rowOf(planId)?.has_secret === 1;
    },
    measurementRequest(claim, phase = "result") {
      const row = rowOf(claim.planId);
      if (row === void 0) return refuse("PLAN_INVALID", `there is no plan '${claim.planId}'`, "Use an authorised status lookup.");
      return measurementRequestOfRow(row, claim, phase);
    },
    check(planId, context) {
      const row = rowOf(planId);
      if (row === void 0) return refuse("PLAN_INVALID", `there is no plan '${planId}'`, "Plan again and commit with the planId it answers.");
      if (!sameIdentity(row, context)) return refuse("PERMISSION_DENIED", "this caller, consumer, account or credential does not match the plan", "Ask the same person, consumer and authority to continue this plan.");
      if (context.revoked === true || !sameAuthority(row, context)) {
        return refuse("PLAN_INVALID", "the plan's authority, expiry, policy, cost ceiling or target changed; a new review is required", "Preview the action again and ask the person to confirm the new plan.");
      }
      if (bindingExpired(row, now())) return refuse("PLAN_INVALID", `the plan '${planId}' expired with its bound actor, credential or authority`, "Preview the action again and ask the person to confirm the new plan.");
      if (row.state === "planned" || row.state === "reserved" || row.state === "executing") {
        const storedBounds = spendBoundsOfRow(row);
        if (!storedBounds.ok) return storedBounds;
      }
      return { ok: true };
    },
    release(reservation) {
      if (reservation.replay) return;
      transaction(() => {
        const at = now();
        const row = rowOf(reservation.planId);
        if (row === void 0) return;
        if (row.state !== "reserved" || row.claimant !== reservation.claimant || row.claim_epoch !== reservation.epoch) return;
        update("UPDATE executions SET state = 'planned', claimant = NULL, claim_epoch = claim_epoch + 1, updated_at = ? WHERE plan_id = ? AND state = 'reserved' AND claimant = ? AND claim_epoch = ?", at, reservation.planId, reservation.claimant, reservation.epoch);
      });
    },
    refuse(reservation) {
      const outcome = transaction(() => {
        const at = now();
        const row = rowOf(reservation.planId);
        if (row === void 0) return refuse("PLAN_INVALID", "the plan is no longer available", "Preview again if the person wants a different action.");
        if (reservation.replay || row.state !== "reserved" || row.dispatched !== 0 || row.claimant !== reservation.claimant || row.claim_epoch !== reservation.epoch) {
          return refuse("PLAN_USED", "the reservation is stale or no longer pending", "Use an authorised status lookup.");
        }
        markFailed(row, at, {
          code: "PERMISSION_DENIED",
          what: "the person declined or corrected the pending action",
          next: "Do not repeat this plan. Ask the person what they would like to do instead."
        });
        return { ok: true };
      });
      if (outcome.ok) checkpointTruncate();
      return outcome;
    },
    claim(reservation, claimOptions = {}) {
      const grant = claimOptions.grant;
      let removedContent = false;
      const outcome = transaction(() => {
        const at = now();
        const row = rowOf(reservation.planId);
        if (row === void 0) return refuse("PLAN_INVALID", `there is no plan '${reservation.planId}'`, "Plan again and commit with the planId it answers.");
        if (reservation.replay) {
          if (row.state !== "succeeded") return refuse("PLAN_USED", `the plan '${reservation.planId}' is no longer completed`, "Use an authorised status lookup.");
          if (bindingExpired(row, at)) {
            return refuse("PLAN_INVALID", `the plan '${reservation.planId}' expired with its bound actor, credential or authority`, "Preview the action again and ask the person to confirm the new plan.");
          }
          if (grant !== void 0) {
            const problem = checkGrantForRow(row, grant, at);
            if (problem !== void 0) return problem;
            if (!insertGrant(grant, row.plan_id, "replay", at)) return refuse("GRANT_INVALID", "the grant has already been used", "Ask the host to issue a fresh single-use grant.");
          }
          if (row.result_json === null) {
            return refuse("PLAN_USED", "the execution already succeeded, but its result was too large to keep for replay; nothing ran again", "Read or reconcile the result from the provider; do not repeat the change.");
          }
          return { ok: true, kind: "replayed", planId: row.plan_id, result: storedResultOf(row) };
        }
        const storedBounds = spendBoundsOfRow(row, { signedGrant: grant !== void 0 });
        if (!storedBounds.ok) return storedBounds;
        if (row.state !== "reserved" || row.claimant !== reservation.claimant || row.claim_epoch !== reservation.epoch) {
          if (isExpiredFailure(row)) {
            return refuse("PLAN_INVALID", `the plan '${reservation.planId}' expired`, "Plan again and commit with the new planId.");
          }
          return refuse("PLAN_USED", `the reservation for '${reservation.planId}' is stale or fenced`, "Plan again; an abandoned reservation never dispatches.");
        }
        if (bindingExpired(row, at) || row.expires_at <= at) {
          markFailed(row, at, { code: "PLAN_INVALID", what: "the plan expired with its bound actor, credential or authority before execution intent" });
          removedContent = true;
          return refuse("PLAN_INVALID", `the plan '${reservation.planId}' expired before execution intent`, "Plan again and ask the person to confirm the new plan.");
        }
        if (grant !== void 0) {
          const problem = checkGrantForRow(row, grant, at);
          if (problem !== void 0) return problem;
          if (!insertGrant(grant, row.plan_id, "plan", at)) return refuse("GRANT_INVALID", "the grant has already been used", "Ask the host to issue a fresh single-use grant.");
        }
        const epoch = row.claim_epoch + 1;
        const intent = canonicalJson({
          at,
          method: row.commit_method,
          capability: row.capability ?? `${row.plugin ?? ""}.${row.commit_method}`,
          action: row.action,
          input_digest: row.input_digest,
          preview_digest: row.preview_digest,
          grant_jti: grant?.jti ?? null,
          effects: JSON.parse(row.effects_json),
          cost_bound_micros: row.cost_bound_micros,
          max_cost_usd_micros: row.max_cost_usd_micros
        });
        db.prepare("UPDATE executions SET state = 'executing', claim_epoch = ?, dispatched = 0, intent_json = ?, grant_jti = ?, failure_json = NULL, updated_at = ? WHERE plan_id = ?").run(epoch, intent, grant?.jti ?? null, at, row.plan_id);
        const claimed = rowOf(row.plan_id);
        return { ok: true, kind: "executing", claim: claimOfRow(claimed, grant?.jti) };
      });
      if (removedContent) checkpointTruncate();
      return outcome;
    },
    beginDispatch(claim, options2 = {}) {
      let removedContent = false;
      const outcome = transaction(() => {
        const at = now();
        const row = rowOf(claim.planId);
        if (row === void 0) return refuse("PLAN_INVALID", `there is no plan '${claim.planId}'`, "Use an authorised status lookup.");
        if (row.state !== "executing" || row.claimant !== claim.claimant || row.claim_epoch !== claim.epoch || row.dispatched !== 0) {
          return refuse("PLAN_USED", `the claim for '${claim.planId}' is stale or already fenced`, "Do not dispatch; use an authorised status lookup.");
        }
        if (bindingExpired(row, at)) {
          markFailed(row, at, { code: "PLAN_INVALID", what: "the bound actor, credential or authority expired before dispatch" });
          removedContent = true;
          return refuse("PLAN_INVALID", `the plan '${claim.planId}' expired with its bound actor, credential or authority before dispatch; nothing ran`, "Preview again and ask the person to confirm the new plan.");
        }
        const storedBounds = spendBoundsOfRow(row);
        if (!storedBounds.ok) {
          markFailed(row, at, { code: storedBounds.code, what: storedBounds.what });
          removedContent = true;
          return refuse(storedBounds.code, `${storedBounds.what}; nothing ran`, storedBounds.next);
        }
        if (storedBounds.spend && row.authority_source !== "plugin-local" && options2.measurementAvailable !== true) {
          markFailed(row, at, { code: "UNAVAILABLE", what: "trusted host measurement is unavailable before dispatch" });
          removedContent = true;
          return refuse("UNAVAILABLE", `the trusted host measurement for '${claim.planId}' is unavailable before dispatch; nothing ran`, "Configure the host measurement capability for this exact execution, then preview again.");
        }
        if (row.grant_jti !== null) {
          const grantUse = db.prepare("SELECT expires_at FROM grant_uses WHERE jti = ?").get(row.grant_jti);
          if (grantUse === void 0) {
            markFailed(row, at, { code: "GRANT_INVALID", what: "the required grant receipt is missing before dispatch" });
            removedContent = true;
            return refuse("GRANT_INVALID", `the required grant receipt for '${claim.planId}' is missing before dispatch; nothing ran`, "Reconcile the journal and ask the host for a fresh grant before a new plan.");
          }
          if (row.expires_at <= at || grantUse.expires_at <= at) {
            markFailed(row, at, { code: "PLAN_INVALID", what: "the plan or its grant expired before dispatch" });
            removedContent = true;
            return refuse("PLAN_INVALID", `the plan '${claim.planId}' or its grant expired before dispatch; nothing ran`, "Preview again and ask the person to confirm the new plan and grant.");
          }
        } else if (row.expires_at <= at) {
          markFailed(row, at, { code: "PLAN_INVALID", what: "the plan expired before dispatch" });
          removedContent = true;
          return refuse("PLAN_INVALID", `the plan '${claim.planId}' expired before dispatch; nothing ran`, "Preview again and ask the person to confirm the new plan.");
        }
        update("UPDATE executions SET dispatched = 1, updated_at = ? WHERE plan_id = ? AND state = 'executing' AND claimant = ? AND claim_epoch = ?", at, claim.planId, claim.claimant, claim.epoch);
        return { ok: true };
      });
      if (removedContent) checkpointTruncate();
      return outcome;
    },
    complete(claim, result, options2 = {}) {
      let removedContent = false;
      const outcome = transaction(() => {
        const at = now();
        const row = rowOf(claim.planId);
        if (row === void 0) return refuse("PLAN_INVALID", `there is no plan '${claim.planId}'`, "Use an authorised status lookup.");
        if (row.state !== "executing" || row.claimant !== claim.claimant || row.claim_epoch !== claim.epoch || row.dispatched !== 1) {
          return refuse("PLAN_USED", `the claim for '${claim.planId}' was fenced before completion`, "The stored outcome is authoritative; use an authorised status lookup.");
        }
        const storedBounds = spendBoundsOfRow(row);
        if (!storedBounds.ok) {
          markUncertain(row, at, { code: storedBounds.code, what: storedBounds.what, next: storedBounds.next });
          removedContent = true;
          return refuse(storedBounds.code, `${storedBounds.what}; outcome uncertain`, storedBounds.next);
        }
        let text = "";
        let bytes = 0;
        try {
          const raw = result === void 0 ? null : result;
          const serialized = JSON.stringify(raw);
          if (serialized === void 0) throw new Error("undefined");
          const normalized = JSON.parse(serialized);
          const visible = stripTopLevelUsage(normalized);
          const stored = JSON.stringify(visible);
          if (stored === void 0) throw new Error("undefined");
          text = stored;
          bytes = Buffer.byteLength(text);
        } catch {
          markUncertain(row, at, { code: "SCHEMA_VIOLATION", what: "the execution result is not JSON" });
          removedContent = true;
          return refuse("SCHEMA_VIOLATION", "the execution result is not JSON; outcome uncertain", "Reconcile the outcome from the provider; do not retry automatically.");
        }
        const oversized = bytes > resultMaxBytes;
        if (storedBounds.spend && storedBounds.known && row.authority_source !== "plugin-local") {
          let request;
          try {
            request = measurementRequestOfRow(row, claim, "result");
          } catch {
            markUncertain(row, at, { code: "UNAVAILABLE", what: "the trusted host measurement request could not be built; outcome uncertain" });
            removedContent = true;
            return refuse("UNAVAILABLE", "the trusted host measurement request could not be built; outcome uncertain", "Reconcile the outcome from the provider; do not retry automatically.");
          }
          if (!request.ok) {
            markUncertain(row, at, { code: request.code, what: request.what, next: request.next });
            removedContent = true;
            return refuse(request.code, `${request.what}; outcome uncertain`, request.next);
          }
          let measured;
          try {
            measured = validateHostMeasurement(options2.measurement, request.request);
          } catch {
            markUncertain(row, at, { code: "UNAVAILABLE", what: "the trusted host measurement could not be validated; outcome uncertain" });
            removedContent = true;
            return refuse("UNAVAILABLE", "the trusted host measurement could not be validated; outcome uncertain", "Reconcile the outcome from the provider; do not retry automatically.");
          }
          if (!measured.ok) {
            markUncertain(row, at, { code: measured.code, what: measured.what, next: measured.next });
            removedContent = true;
            return refuse(measured.code, `${measured.what}; outcome uncertain`, measured.next);
          }
          if (measured.micros > storedBounds.bound) {
            markUncertain(row, at, { code: "BUDGET_EXCEEDED", what: "the trusted host measured usage exceeds the approved cost bound; outcome uncertain" });
            removedContent = true;
            return refuse("BUDGET_EXCEEDED", "the trusted host measured usage exceeds the approved cost bound; outcome uncertain", "Review a new bound before any new attempt; do not retry this plan.");
          }
          if (measured.micros > storedBounds.ceiling) {
            markUncertain(row, at, { code: "BUDGET_EXCEEDED", what: "the trusted host measured usage exceeds the host cost ceiling; outcome uncertain" });
            removedContent = true;
            return refuse("BUDGET_EXCEEDED", "the trusted host measured usage exceeds the host cost ceiling; outcome uncertain", "Review a new ceiling before any new attempt; do not retry this plan.");
          }
        }
        update("UPDATE executions SET state = 'succeeded', plan_json = NULL, plan_bytes = 0, result_json = ?, result_bytes = ?, failure_json = NULL, claimant = NULL, updated_at = ? WHERE plan_id = ?", oversized ? null : text, bytes, at, claim.planId);
        removedContent = true;
        return { ok: true };
      });
      if (removedContent) checkpointTruncate();
      return outcome;
    },
    fail(claim, error, options2) {
      let removedContent = false;
      const outcome = transaction(() => {
        const at = now();
        const row = rowOf(claim.planId);
        if (row === void 0) return refuse("PLAN_INVALID", `there is no plan '${claim.planId}'`, "Use an authorised status lookup.");
        if (row.state !== "executing" || row.claimant !== claim.claimant || row.claim_epoch !== claim.epoch) {
          return refuse("PLAN_USED", `the claim for '${claim.planId}' was already fenced`, "The stored outcome is authoritative; use an authorised status lookup.");
        }
        if (options2.nothingWritten === true && !options2.dispatched) markFailed(row, at, error);
        else if (row.dispatched === 1 || options2.dispatched) markUncertain(row, at, error);
        else markFailed(row, at, error);
        removedContent = true;
        return { ok: true };
      });
      if (removedContent) checkpointTruncate();
      return outcome;
    },
    beginDirect(record) {
      const normalized = normalizeBinding(record);
      if (!normalized.ok) return normalized;
      const binding = normalized.value;
      if (binding.revoked) return revokedRefusal();
      if (binding.effects.includes("spend")) {
        return refuse("PERMISSION_DENIED", "a spending action cannot be dispatched directly; preview and confirm the plan", "Preview the action, show its bounded cost and commit the planId the preview answers.");
      }
      const digestableInput = record.inputSchema !== void 0 ? redactWriteOnly(record.input, record.inputSchema, writeOnlyKey) : record.input;
      const input = inputDigestOf(digestableInput);
      if (!input.ok) return input;
      const context = bindingContextDigestOf(record.bindingContext);
      if (!context.ok) return context;
      const priorCandidate = record[PRIOR_DIRECT_OPERATION_ID];
      const priorOperationId = nonEmptyText(priorCandidate) ? priorCandidate : void 0;
      const grant = record.grant;
      const grantless = grant === void 0;
      if (grantless && binding.authoritySource === null) {
        return refuse("OPTIONS_INVALID", "a direct execution needs a single-use grant", "Use a host-signed action grant or planned commit, or run on stock OpenCode where ctx.permission.assert confirms the change.");
      }
      if (!grantless && binding.operationId === null) {
        return refuse("OPTIONS_INVALID", "a direct execution needs a host-authenticated stable operation id", "Have the trusted host return a stable operation id distinct from the grant and session.");
      }
      if (!grantless && binding.operationId === grant.jti) {
        return refuse("GRANT_INVALID", "the operation id must be distinct from the grant", "Have the host issue a stable operation id that is not the grant jti.");
      }
      const retryableGrantless = grantless && binding.operationId !== null;
      const operationId = grantless ? retryableGrantless ? binding.operationId : null : binding.operationId;
      const planId = grantless && !retryableGrantless ? `direct:${randomUUID()}` : directPlanIdOf(binding);
      return transaction(() => {
        const at = now();
        if (grantless && !retryableGrantless) {
          const boundExpiry2 = earliestBindingExpiry(binding);
          const expiresAt2 = boundExpiry2 === void 0 ? at + PLAN_TTL_MS : Math.min(boundExpiry2, at + PLAN_TTL_MS);
          if (expiresAt2 <= at) return refuse("PLAN_INVALID", "the bound authority or credential expires before execution", "Ask the host for fresh authority.");
          const claimant2 = randomUUID();
          const intent2 = canonicalJson({
            at,
            operation_id: null,
            method: binding.commitMethod,
            capability: binding.capability ?? `${binding.plugin ?? ""}.${binding.commitMethod}`,
            action: binding.action ?? null,
            input_digest: input.digest,
            context_digest: context.digest,
            grant_jti: null,
            authority_source: binding.authoritySource,
            effects: binding.effects
          });
          insertDirectRow(planId, binding, null, null, input.digest, context.digest, claimant2, intent2, at, expiresAt2);
          return { ok: true, kind: "executing", claim: claimOfRow(rowOf(planId)) };
        }
        const boundExpiry = earliestBindingExpiry(binding);
        const expiresAt = boundExpiry === void 0 ? at + PLAN_TTL_MS : Math.min(boundExpiry, at + PLAN_TTL_MS);
        if (expiresAt <= at || boundExpiry !== void 0 && boundExpiry <= at) return refuse("PLAN_INVALID", "the bound authority or credential expires before execution", "Ask the host for fresh authority.");
        if (grant !== void 0) {
          if (grant.exp * 1e3 <= at) return refuse("GRANT_INVALID", "the grant has expired", "Ask the host to issue a fresh single-use grant.");
          if (grant.aud !== binding.package) return refuse("GRANT_INVALID", "the grant is for another audience", "Issue a grant for the installed package.");
          if (grant.consumer !== binding.consumer) return refuse("PERMISSION_DENIED", "the grant is for another consumer", "Use the grant issued to this consumer.");
          if (grant.account !== binding.account) return refuse("ACCOUNT_MISMATCH", "the grant is for another account", "Issue the grant for the confirmed account.");
          if (grant.manifest !== binding.manifest) return refuse("GRANT_INVALID", "the grant is for another manifest", "Issue a fresh grant for the installed manifest.");
          const capability = binding.capability ?? binding.commitMethod;
          if (grant.capability !== capability) return refuse("GRANT_INVALID", "the grant is for another capability", "Issue a fresh grant for this method.");
          const expectedAct = binding.action ?? capability;
          if (grant.act !== expectedAct) return refuse("GRANT_INVALID", "the grant is for another action", "Issue a fresh grant for this action.");
          let digest;
          try {
            digest = digestInput(record.input);
          } catch {
            return refuse("GRANT_INVALID", "the input cannot be canonicalised", "Use a JSON input this grant can cover.");
          }
          if (grant.digest !== digest) return refuse("GRANT_INVALID", "the grant is not for this input", "Issue a fresh grant for the exact input.");
          if (!(binding.effects.length === 1 && binding.effects[0] === "local") && grant.cfm !== true) {
            return refuse("GRANT_INVALID", "the grant carries no person's confirmation", "Ask the host to issue a fresh confirmed grant for this action.");
          }
        }
        const legacyCandidates = db.prepare("SELECT * FROM executions WHERE operation_id IS NULL AND authority_source IS NULL AND plan_id LIKE 'direct:%' AND state IN ('executing','uncertain','succeeded') AND input_digest = ?").all(input.digest);
        if (legacyCandidates.some((row) => matchesLegacyDirectRequest(row, binding, input.digest))) {
          return refuse(
            "PLAN_USED",
            "an earlier direct execution for this caller and request predates stable operation ids and cannot be matched safely to this operation",
            "Reconcile or inspect the earlier direct record with its original plan id; do not retry it under a new operation id."
          );
        }
        const legacyPlanId = priorOperationId === void 0 ? void 0 : directPlanIdOf({ ...binding, operationId: priorOperationId });
        const expectedPlanIds = /* @__PURE__ */ new Set([planId]);
        if (legacyPlanId !== void 0) expectedPlanIds.add(legacyPlanId);
        const expectedOperationIds = /* @__PURE__ */ new Set([operationId]);
        if (priorOperationId !== void 0) expectedOperationIds.add(priorOperationId);
        const candidateClauses = [];
        const candidateParams = [];
        for (const expectedPlanId of expectedPlanIds) {
          candidateClauses.push("plan_id = ?");
          candidateParams.push(expectedPlanId);
        }
        for (const expectedOperationId of expectedOperationIds) {
          candidateClauses.push("operation_id = ?");
          candidateParams.push(expectedOperationId);
        }
        const candidateMap = /* @__PURE__ */ new Map();
        for (const row of db.prepare(`SELECT * FROM executions WHERE ${candidateClauses.join(" OR ")}`).all(...candidateParams)) {
          candidateMap.set(row.plan_id, row);
        }
        if (priorOperationId !== void 0) {
          const hasSuspect = db.prepare(`SELECT 1 FROM executions WHERE ${SUSPECT_INTENT_PREDICATE} LIMIT 1`).get();
          if (hasSuspect !== void 0) {
            const suspectRows = db.prepare(`SELECT * FROM executions WHERE ${SUSPECT_INTENT_PREDICATE}`).all();
            for (const row of suspectRows) {
              if (row.intent_json === null) continue;
              const recovered = rootOperationIdsTolerant(row.intent_json);
              const recoveredMatch = recovered.ids.some((held) => expectedOperationIds.has(held));
              const rootOnly = isStrictJson(row.intent_json);
              const matches = recoveredMatch || !rootOnly && fallbackOperationIds(row.intent_json).some((held) => expectedOperationIds.has(held));
              if (matches) candidateMap.set(row.plan_id, row);
            }
          }
        }
        const candidates = [...candidateMap.values()];
        if (candidates.length > 1) {
          return refuse(
            "PLAN_USED",
            "earlier direct records for this operation are ambiguous and cannot be matched safely; nothing ran again",
            "Reconcile or inspect the earlier direct records with their original plan ids; do not retry this operation under a new id."
          );
        }
        const existing = candidates[0];
        if (existing !== void 0) {
          const claimContext = contextOfNormalized(binding);
          if (!sameIdentity(existing, claimContext)) {
            return refuse("PERMISSION_DENIED", "this operation id is already bound to another authenticated caller or request identity", "Use the original caller identity, or obtain a distinct operation id for a new operation.");
          }
          const intentConsistent = directIntentMatchesRow(existing);
          const currentEvidence = intentConsistent && existing.plan_id === planId && existing.operation_id === operationId;
          const legacyEvidence = intentConsistent && priorOperationId !== void 0 && legacyPlanId !== void 0 && existing.plan_id === legacyPlanId && existing.operation_id === priorOperationId;
          if (!currentEvidence && !legacyEvidence) {
            return refuse(
              "PLAN_USED",
              "earlier direct records for this operation have inconsistent evidence and cannot be matched safely; nothing ran again",
              "Reconcile or inspect the earlier direct records with their original plan ids; do not retry this operation under a new id."
            );
          }
          if (legacyEvidence && (existing.authority_source !== "plugin-local" || existing.grant_jti !== null || grant !== void 0)) {
            return refuse(
              "PLAN_USED",
              "earlier direct records for this operation have inconsistent evidence and cannot be matched safely; nothing ran again",
              "Reconcile or inspect the earlier direct records with their original plan ids; do not retry this operation under a new id."
            );
          }
          if ((existing.authority_source ?? null) !== binding.authoritySource) {
            return refuse("PLAN_INVALID", "this operation id is already bound to another execution authority source", "Use the original authority source, or obtain a distinct operation id for a new operation.");
          }
          const existingNeedsGrant = existing.grant_jti !== null;
          if (existingNeedsGrant !== (grant !== void 0)) {
            return refuse(
              "PLAN_INVALID",
              existingNeedsGrant ? "this operation id was recorded with a single-use grant and cannot be replayed without a fresh grant" : "this operation id was recorded without a single-use grant",
              "Use the original confirmation mode, or obtain a distinct operation id for a new operation."
            );
          }
          if (digestableInput !== record.input && existing.input_digest !== input.digest && existing.owner_instance !== journalInstance) {
            if (existing.state === "failed") {
              return refuse("PLAN_USED", `the direct operation '${binding.operationId}' already failed before anything was sent, and its writeOnly input cannot be compared in this process`, "Use a distinct authenticated operation id for a new approved operation.");
            }
            return refuse("PLAN_USED", `the direct operation '${binding.operationId}' is already ${existing.state}, and its writeOnly input cannot be compared in this process; nothing ran again`, RECONCILIATION_NEXT);
          }
          if ((claimContext.policyVersion ?? void 0) !== (existing.policy_version ?? void 0) || (claimContext.maxCostUsdMicros ?? void 0) !== (existing.max_cost_usd_micros ?? void 0) || (existing.context_digest ?? null) !== context.digest || !sameJson(claimContext.authority ?? {}, parseJson(existing.authority_json)) || !sameJson(claimContext.targets ?? {}, parseJson(existing.targets_json)) || claimContext.effects !== void 0 && !sameJson([...claimContext.effects], JSON.parse(existing.effects_json)) || existing.input_digest !== input.digest) {
            return refuse("PLAN_INVALID", "this operation id is already bound to a different input, target, policy, authority or context", "Use the original approved input, context and immutable targets, or obtain a distinct operation id for a new operation.");
          }
          if (!renewalCompatible(existing.actor_expires_at, binding.actorExpiresAt) || !renewalCompatible(existing.credential_expires_at, binding.credentialExpiresAt) || !renewalCompatible(existing.authority_expires_at, binding.authorityExpiresAt)) {
            return refuse("PLAN_INVALID", "this operation id's bound expiry was removed or shortened instead of renewed", "Renew each bound expiry or obtain a distinct operation id for a new operation.");
          }
          if (existing.state === "succeeded") {
            if (grant !== void 0) {
              if (existing.grant_jti === grant.jti) return refuse("GRANT_INVALID", "the grant has already been used", "Ask the host to issue a fresh single-use grant.");
              if (!insertGrant(grant, existing.plan_id, "replay", at, input.digest)) return refuse("GRANT_INVALID", "the grant has already been used", "Ask the host to issue a fresh single-use grant.");
            }
            if (existing.result_json === null) {
              return refuse("PLAN_USED", "the execution already succeeded, but its result was too large to keep for replay; nothing ran again", "Read or reconcile the result from the provider; do not repeat the change.");
            }
            return { ok: true, kind: "replayed", planId: existing.plan_id, result: storedResultOf(existing) };
          }
          if (existing.state === "uncertain") {
            return refuse("PLAN_USED", `the direct operation '${binding.operationId}' has an uncertain outcome; do not retry or replace it automatically`, RECONCILIATION_NEXT);
          }
          if (existing.state === "failed") {
            return refuse("PLAN_USED", `the direct operation '${binding.operationId}' already failed`, "Use a distinct authenticated operation id for a new approved operation.");
          }
          if (existing.state === "executing") {
            const what = existing.dispatched === 1 ? `the direct operation '${binding.operationId}' was dispatched and its outcome is not yet confirmed; do not retry or replace it automatically` : `the direct operation '${binding.operationId}' is already executing; do not retry or replace it automatically`;
            return refuse("PLAN_USED", what, RECONCILIATION_NEXT);
          }
          return refuse("PLAN_USED", `the direct operation '${binding.operationId}' is already ${existing.state}; do not retry it automatically`, RECONCILIATION_NEXT);
        }
        if (grant !== void 0) {
          if (!insertGrant(grant, planId, "direct", at, input.digest)) return refuse("GRANT_INVALID", "the grant has already been used", "Ask the host to issue a fresh single-use grant.");
        }
        const claimant = randomUUID();
        const intent = canonicalJson({
          at,
          operation_id: binding.operationId,
          method: binding.commitMethod,
          capability: binding.capability ?? `${binding.plugin ?? ""}.${binding.commitMethod}`,
          action: binding.action ?? null,
          input_digest: input.digest,
          context_digest: context.digest,
          grant_jti: grant?.jti ?? null,
          authority_source: binding.authoritySource,
          effects: binding.effects
        });
        insertDirectRow(planId, binding, binding.operationId, grant?.jti ?? null, input.digest, context.digest, claimant, intent, at, expiresAt);
        return { ok: true, kind: "executing", claim: claimOfRow(rowOf(planId), grant?.jti) };
      });
    },
    consumeGrant(claims) {
      return transaction(() => {
        const at = now();
        if (!Number.isFinite(claims.exp) || claims.exp * 1e3 <= at) return false;
        return insertGrant(claims, null, "grant", at);
      });
    },
    recover(recoveryOptions = {}) {
      const only = recoveryOptions.planId;
      const outcome = transaction(() => {
        const at = recoveryOptions.now ?? now();
        const rows = only === void 0 ? db.prepare("SELECT * FROM executions WHERE state IN ('planned','reserved','executing')").all() : db.prepare("SELECT * FROM executions WHERE plan_id = ?").all(only);
        let expired = 0;
        let reservationsFenced = 0;
        let nonDispatchFailed = 0;
        let uncertain = 0;
        for (const row of rows) {
          if (row.owner_pid !== null && processIsAlive(row.owner_pid, row.owner_start)) continue;
          if (row.state === "planned") {
            if (row.expires_at <= at) {
              markFailed(row, at, { code: "PLAN_INVALID", what: "the plan expired before it was committed" });
              expired += 1;
            }
          } else if (row.state === "reserved") {
            markFailed(row, at, { code: "PLAN_INVALID", what: "a stale reservation was fenced before dispatch" });
            reservationsFenced += 1;
          } else if (row.state === "executing") {
            if (row.dispatched === 0) {
              markFailed(row, at, { code: "PLAN_INVALID", what: "a consumed approval was fenced with proven non-dispatch" });
              nonDispatchFailed += 1;
            } else {
              markUncertain(row, at, { code: "PLAN_INVALID", what: "the dispatch outcome is unknown after restart" });
              uncertain += 1;
            }
          }
        }
        return { expired, reservationsFenced, nonDispatchFailed, uncertain };
      });
      if (outcome.expired + outcome.reservationsFenced + outcome.nonDispatchFailed + outcome.uncertain > 0) checkpointTruncate();
      return outcome;
    },
    status(planId, context) {
      let removedContent = false;
      const outcome = transaction(() => {
        const at = now();
        const row = rowOf(planId);
        if (row === void 0) return refuse("PLAN_INVALID", `there is no execution '${planId}'`, "Check the planId; an unknown or evicted plan is never executable.");
        if (typeof context.consumer !== "string" || context.consumer !== row.consumer || typeof context.account !== "string" || context.account !== row.account || (context.credential ?? void 0) !== (row.credential ?? void 0)) {
          return refuse("PERMISSION_DENIED", "this principal, consumer or account may not read this execution", "Use the principal that started the execution.");
        }
        if (!sameIdentity(row, context)) return refuse("PERMISSION_DENIED", "this principal, consumer or account may not read this execution", "Use the principal that started the execution.");
        if (row.state === "planned" && row.expires_at <= at) {
          markFailed(row, at, { code: "PLAN_INVALID", what: "the plan expired before it was committed" });
          removedContent = true;
        } else if (row.state === "reserved" && row.expires_at <= at) {
          markFailed(row, at, { code: "PLAN_INVALID", what: "the stale reservation expired before dispatch" });
          removedContent = true;
        }
        const current = rowOf(planId);
        const restricted = context.revoked === true || !sameAuthority(current, context) || bindingExpired(current, at);
        const failureInfo = failureOfRow(current);
        return {
          ok: true,
          status: {
            planId: current.plan_id,
            state: current.state,
            account: current.account,
            ...current.action === null ? {} : { action: current.action },
            ...current.capability === null ? {} : { capability: current.capability },
            consumer: current.consumer,
            effects: JSON.parse(current.effects_json),
            ...current.authority_source === null ? {} : { authoritySource: current.authority_source },
            ...restricted || current.result_json === null ? {} : { result: storedResultOf(current) },
            ...failureInfo === void 0 ? {} : { failure: failureInfo },
            restricted,
            expiresAt: current.expires_at,
            ...current.actor_expires_at === null ? {} : { actorExpiresAt: current.actor_expires_at },
            ...current.credential_expires_at === null ? {} : { credentialExpiresAt: current.credential_expires_at },
            ...current.authority_expires_at === null ? {} : { authorityExpiresAt: current.authority_expires_at },
            createdAt: current.created_at,
            updatedAt: current.updated_at
          }
        };
      });
      if (removedContent) checkpointTruncate();
      return outcome;
    },
    prune(pruneOptions = {}) {
      const pruned = transaction(() => pruneAt(pruneOptions.now ?? now()));
      if (pruned.records > 0 || pruned.grants > 0 || pruned.cleared > 0) checkpointTruncate();
      return { records: pruned.records, grants: pruned.grants };
    },
    close() {
      checkpointTruncate();
      try {
        db.close();
      } catch {
      }
    }
  };
  return journal;
}

// src/register/errors.ts
var RegisterError = class extends Error {
  refusal;
  constructor(refusal2) {
    super(refusal2.message);
    this.name = "RegisterError";
    this.refusal = refusal2;
  }
};
function validRetryAfterSec(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value === 0 ? 0 : value : void 0;
}
function carried(code, details) {
  const retryAfterSec = validRetryAfterSec(details.retryAfterSec);
  const retry = retryAfterSec === void 0 ? {} : { retryAfterSec };
  if (code !== "SCOPE_MISSING") return retry;
  const account = typeof details.account === "string" && details.account !== "" ? details.account : void 0;
  const shortfall = shortfallOf(details.shortfall);
  return { ...account === void 0 ? {} : { account }, ...shortfall === void 0 ? {} : { shortfall }, ...retry };
}
var DECLINED_NEXT_STEP = "The person declined this change, or cannot be asked in this run. Do not ask again, do not try another tool for the same change, and do not look for another way. Tell the person it was not done.";
var NOTHING_WRITTEN = /* @__PURE__ */ Symbol.for("@we-the-rebel-alliance/plugin-contract/refusal/nothingWritten");
function markNothingWritten(target) {
  Object.defineProperty(target, NOTHING_WRITTEN, { value: true, enumerable: false, configurable: false, writable: false });
  return target;
}
function isNothingWritten(target) {
  return target[NOTHING_WRITTEN] === true;
}
function refusal(code, what, next, details = {}) {
  const clean = what.replace(/[.\s]+$/, "");
  const built = { code, what: clean, next, message: `${code}: ${clean}. Next step: ${next}`, ...carried(code, details) };
  return details.nothingWritten === true ? markNothingWritten(built) : built;
}
function declined(what) {
  return refusal("PERMISSION_DENIED", what, DECLINED_NEXT_STEP);
}
function refuse2(code, what, next, details = {}) {
  throw new RegisterError(refusal(code, what, next, details));
}
var plain2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function refusalOf(error) {
  if (error instanceof RegisterError) {
    const own = error.refusal;
    const ownRecord = own;
    const errRecord = error;
    const ownRetry = validRetryAfterSec(own.retryAfterSec);
    const ownRetryChanged = own.retryAfterSec !== void 0 && (ownRetry === void 0 || !Object.is(own.retryAfterSec, ownRetry));
    const extraRetry = validRetryAfterSec(errRecord["retryAfterSec"]);
    const needsNothingWritten = errRecord["nothingWritten"] === true || ownRecord["nothingWritten"] === true || isNothingWritten(own);
    const needsRebuild = ownRetryChanged || extraRetry !== void 0 && ownRetry === void 0 || (errRecord["nothingWritten"] === true || ownRecord["nothingWritten"] === true) && !isNothingWritten(own);
    if (needsRebuild) {
      const retryAfterSec2 = ownRetry ?? extraRetry;
      return refusal(own.code, own.what, own.next, {
        ...own.account === void 0 ? {} : { account: own.account },
        ...own.shortfall === void 0 ? {} : { shortfall: own.shortfall },
        ...retryAfterSec2 === void 0 ? {} : { retryAfterSec: retryAfterSec2 },
        ...needsNothingWritten ? { nothingWritten: true } : {}
      });
    }
    return own;
  }
  if (!plain2(error) && !(error instanceof Error)) return void 0;
  const record = error;
  const data = plain2(record["data"]) ? record["data"] : {};
  const nestedRefusal = plain2(record["refusal"]) ? record["refusal"] : void 0;
  const message = typeof record["message"] === "string" ? record["message"] : String(error);
  const raw = [record["code"], data["code"], /^([A-Z][A-Z0-9_]*):/.exec(message)?.[1]].find((code2) => typeof code2 === "string");
  if (raw === void 0) return void 0;
  const code = errorCodeOf(raw);
  if (code === void 0) return void 0;
  const next = typeof record["next"] === "string" ? record["next"] : typeof data["next"] === "string" ? data["next"] : void 0;
  const fromMessage = /^[A-Z][A-Z0-9_]*:\s*([^]*?)(?:\.\s*Next step:\s*([^]*))?$/.exec(message.split(/\r?\n/, 1)[0] ?? "");
  const what = typeof record["what"] === "string" ? record["what"] : fromMessage?.[1] ?? message.replace(/^[A-Z][A-Z0-9_]*:\s*/, "");
  const step = next ?? fromMessage?.[2];
  if (step === void 0 || step.trim() === "") return void 0;
  const account = typeof data["account"] === "string" ? data["account"] : typeof record["account"] === "string" ? record["account"] : void 0;
  const shortfall = shortfallOf(data["shortfall"] ?? record["shortfall"]);
  const retryAfterSec = validRetryAfterSec(record["retryAfterSec"]) ?? validRetryAfterSec(data["retryAfterSec"]) ?? validRetryAfterSec(nestedRefusal?.["retryAfterSec"]);
  const nothingWritten = record["nothingWritten"] === true || data["nothingWritten"] === true || record[NOTHING_WRITTEN] === true || nestedRefusal !== void 0 && (nestedRefusal["nothingWritten"] === true || nestedRefusal[NOTHING_WRITTEN] === true);
  return refusal(code, redactReason(what), redactReason(step), {
    ...account === void 0 ? {} : { account },
    ...shortfall === void 0 ? {} : { shortfall },
    ...retryAfterSec === void 0 ? {} : { retryAfterSec },
    ...nothingWritten ? { nothingWritten: true } : {}
  });
}
function isFinalPermissionDecision(error) {
  if (typeof error !== "object" || error === null) return false;
  const tag = error["_tag"];
  return tag === "Permission.DeclinedError" || tag === "Permission.CorrectedError";
}
function permissionRefusal(error, what) {
  const own = refusalOf(error);
  if (own) return own;
  const message = (error instanceof Error ? error.message.split(/\r?\n/, 1)[0] : String(error)) ?? String(error);
  return declined(`${what} was refused: ${redactReason(message)}`);
}
var inputProblems = /* @__PURE__ */ new WeakMap();
function attachInputProblem(target, problem) {
  inputProblems.set(target, problem);
  return target;
}
function inputProblemOf(target) {
  return inputProblems.get(target);
}
var FRICTION_NUDGE_CODES = /* @__PURE__ */ new Set([
  "INPUT_INVALID",
  "SCHEMA_VIOLATION",
  "SOURCE_UNKNOWN"
]);
var FRICTION_NUDGE = "If the schema or docs are unclear, you may call report_friction.";
var FRICTION_GENERIC_NUDGE = "If the schema or docs are unclear, report the friction to the plugin's maintainers.";
function withFrictionNudge(target, options = {}) {
  if (!FRICTION_NUDGE_CODES.has(target.code)) return target;
  const hostOffers = options.hostOffersReportFriction === true;
  const nudge = hostOffers ? FRICTION_NUDGE : FRICTION_GENERIC_NUDGE;
  if (target.next.includes(nudge)) return target;
  if (!hostOffers && target.next.toLowerCase().includes("plugin's maintainers")) return target;
  const trimmedNext = target.next.trimEnd();
  const separator = trimmedNext === "" ? "" : /[.!?]$/.test(trimmedNext) ? " " : ". ";
  const next = `${trimmedNext}${separator}${nudge}`;
  const retryAfterSec = validRetryAfterSec(target.retryAfterSec);
  const nothingWritten = isNothingWritten(target);
  const updated = refusal(
    target.code,
    target.what,
    next,
    target.account === void 0 && target.shortfall === void 0 && retryAfterSec === void 0 && !nothingWritten ? {} : {
      ...target.account === void 0 ? {} : { account: target.account },
      ...target.shortfall === void 0 ? {} : { shortfall: target.shortfall },
      ...retryAfterSec === void 0 ? {} : { retryAfterSec },
      ...nothingWritten ? { nothingWritten: true } : {}
    }
  );
  const problem = inputProblems.get(target);
  if (problem !== void 0) inputProblems.set(updated, problem);
  return updated;
}
function reasonOf(error) {
  return redactReason(error instanceof Error ? error.message : String(error));
}

// src/internal/execution/host.ts
var ACTOR_KINDS = /* @__PURE__ */ new Set(["person", "agent", "service", "operator"]);
var plain3 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function nonEmptyText2(value) {
  return typeof value === "string" && value.trim() !== "" && value.length <= 320 && ![...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}
function hostPrincipalBinding(principal) {
  if (principal === null || principal === void 0) return null;
  const keep = ["actor", "agent", "onBehalfOf", "owner", "project", "projectRole", "grantId", "grantRev", "grants", "claimsVersion", "org", "plan", "app", "host"];
  const copy = {};
  for (const key of keep) {
    const value = principal[key];
    if (value === void 0) continue;
    copy[key] = Array.isArray(value) ? [...value].map((entry) => ({ ...entry })).sort((a, b) => canonicalJson(a).localeCompare(canonicalJson(b))) : value;
  }
  return copy;
}
function immutableJson(value, what) {
  try {
    const text = canonicalJson(value);
    const parsed = JSON.parse(text);
    const freeze = (item) => {
      if (Array.isArray(item)) return Object.freeze(item.map(freeze));
      if (item !== null && typeof item === "object") {
        for (const [key, held] of Object.entries(item)) item[key] = freeze(held);
        return Object.freeze(item);
      }
      return item;
    };
    return { ok: true, value: freeze(parsed) };
  } catch {
    return { ok: false, problem: `${what} is not JSON` };
  }
}
function boundedExpiry(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}
function validateHostExecutionGrant(input) {
  if (!plain3(input)) return { ok: false, problem: "the host execution grant is not an object" };
  if (!nonEmptyText2(input["operationId"])) return { ok: false, problem: "the host execution grant has no authenticated stable operation id" };
  if (!nonEmptyText2(input["package"])) return { ok: false, problem: "the host execution grant names no package" };
  const principal = input["principal"];
  if (!plain3(principal)) return { ok: false, problem: "the host execution grant has no authenticated principal" };
  const actor = principal["actor"];
  if (!plain3(actor) || !nonEmptyText2(actor["id"]) || typeof actor["kind"] !== "string" || !ACTOR_KINDS.has(actor["kind"])) {
    return { ok: false, problem: "the host execution principal has no real actor id and kind" };
  }
  if (!nonEmptyText2(input["credential"])) return { ok: false, problem: "the host execution grant has no credential binding" };
  const policyVersion = input["policyVersion"];
  if (!nonEmptyText2(policyVersion)) return { ok: false, problem: "the host execution grant has no policy revision" };
  if (policyVersion === "access" || policyVersion.startsWith("access:")) {
    return { ok: false, problem: "the host execution policy cannot be the plugin's access level" };
  }
  const authority = input["authority"];
  if (!plain3(authority)) return { ok: false, problem: "the host execution grant has no authority binding" };
  const authorityKeys = Object.keys(authority);
  if (authorityKeys.length === 0 || authorityKeys.length === 1 && authorityKeys[0] === "access") {
    return { ok: false, problem: "the host execution authority cannot be empty or access-only" };
  }
  if (!boundedExpiry(input["authorityExpiresAt"])) return { ok: false, problem: "the host execution grant has no authority expiry" };
  if (input["actorExpiresAt"] !== void 0 && !boundedExpiry(input["actorExpiresAt"])) return { ok: false, problem: "the host execution actor expiry is not a time in milliseconds" };
  if (input["credentialExpiresAt"] !== void 0 && !boundedExpiry(input["credentialExpiresAt"])) return { ok: false, problem: "the host execution credential expiry is not a time in milliseconds" };
  const targets = input["targets"];
  if (!plain3(targets) || Object.keys(targets).length === 0) return { ok: false, problem: "the host execution grant has no immutable targets" };
  if (input["tenant"] !== void 0 && !nonEmptyText2(input["tenant"])) return { ok: false, problem: "the host execution tenant is not a non-empty binding" };
  const ceiling = input["maxCostUsdMicros"];
  if (ceiling !== void 0 && !(typeof ceiling === "number" && Number.isFinite(ceiling) && Number.isSafeInteger(ceiling) && ceiling >= 0)) {
    return { ok: false, problem: "the host execution cost ceiling must be a non-negative whole number of USD micros" };
  }
  if (input["revoked"] !== void 0 && typeof input["revoked"] !== "boolean") return { ok: false, problem: "the host execution revocation flag is not a boolean" };
  const normalPrincipal = immutableJson(hostPrincipalBinding(principal), "the host execution principal");
  if (!normalPrincipal.ok) return { ok: false, problem: normalPrincipal.problem };
  const normalAuthority = immutableJson(authority, "the host execution authority");
  if (!normalAuthority.ok) return { ok: false, problem: normalAuthority.problem };
  const normalTargets = immutableJson(targets, "the host execution targets");
  if (!normalTargets.ok) return { ok: false, problem: normalTargets.problem };
  const value = {
    operationId: input["operationId"],
    package: input["package"],
    principal: normalPrincipal.value,
    credential: input["credential"],
    policyVersion,
    authority: normalAuthority.value,
    authorityExpiresAt: input["authorityExpiresAt"],
    ...input["actorExpiresAt"] === void 0 ? {} : { actorExpiresAt: input["actorExpiresAt"] },
    ...input["credentialExpiresAt"] === void 0 ? {} : { credentialExpiresAt: input["credentialExpiresAt"] },
    targets: normalTargets.value,
    ...input["tenant"] === void 0 ? {} : { tenant: input["tenant"] },
    ...ceiling === void 0 ? {} : { maxCostUsdMicros: ceiling },
    ...input["revoked"] === void 0 ? {} : { revoked: input["revoked"] }
  };
  return { ok: true, value: Object.freeze(value) };
}
function createHostExecution(provider) {
  if (!plain3(provider) || typeof provider.authorize !== "function" || provider.journal === void 0) {
    throw new Error("OPTIONS_INVALID: a host execution provider needs a durable journal and an authorize function. Next step: create it with openExecutionJournal and the host authority resolver.");
  }
  if (provider.measure !== void 0 && typeof provider.measure !== "function") {
    throw new Error("OPTIONS_INVALID: the host measurement capability measure must be a function. Next step: supply trusted independent measurement for spending actions.");
  }
  if (provider.measurementAvailable !== void 0 && typeof provider.measurementAvailable !== "function") {
    throw new Error("OPTIONS_INVALID: the host measurement capability measurementAvailable must be a function. Next step: supply a boolean preflight availability check for spending actions.");
  }
  const journal = provider.journal;
  const authorize = provider.authorize.bind(provider);
  const measure = provider.measure?.bind(provider);
  const measurementAvailable = provider.measurementAvailable?.bind(provider);
  return Object.freeze({
    journal,
    authorize,
    ...measure === void 0 ? {} : { measure },
    ...measurementAvailable === void 0 ? {} : { measurementAvailable }
  });
}
function immutableHostInput(value) {
  if (!plain3(value)) return Object.freeze({});
  const parsed = JSON.parse(canonicalJson(value));
  const freeze = (item) => {
    if (Array.isArray(item)) return Object.freeze(item.map(freeze));
    if (item !== null && typeof item === "object") {
      for (const [key, held] of Object.entries(item)) item[key] = freeze(held);
      return Object.freeze(item);
    }
    return item;
  };
  return freeze(parsed);
}
async function authorizeHostExecution(provider, request) {
  let grant;
  try {
    grant = await provider.authorize(request);
  } catch {
    return { ok: false, problem: "the host execution authority failed to answer" };
  }
  if (grant === void 0) return { ok: false, problem: "the host execution authority refused this call" };
  return validateHostExecutionGrant(grant);
}

// src/internal/execution/adapter.ts
function errorWith(failureValue) {
  return Object.assign(new Error(failureValue.message), {
    code: failureValue.code,
    next: failureValue.next,
    ...failureValue.account === void 0 ? {} : { account: failureValue.account },
    ...failureValue.shortfall === void 0 ? {} : { shortfall: failureValue.shortfall }
  });
}
function refusalToFailure(refusal2) {
  return { code: refusal2.code, message: refusal2.message, next: refusal2.next, ...refusal2.retryAfterSec === void 0 ? {} : { retryAfterSec: refusal2.retryAfterSec } };
}
function guardedFail(journal, claim, error, dispatched, nothingWritten = false) {
  try {
    const outcome = journal.fail(claim, error, nothingWritten ? { dispatched: false, nothingWritten: true } : { dispatched });
    if (outcome.ok || outcome.code === "PLAN_USED") return void 0;
    return failure("UNAVAILABLE", "the execution failure could not be persisted; reconcile the durable execution status before any new attempt", RECONCILIATION_NEXT);
  } catch {
    return failure("UNAVAILABLE", "the execution outcome could not be persisted; reconcile the durable execution status before any new attempt", RECONCILIATION_NEXT);
  }
}
function stripStoredUsage(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  if (!Object.hasOwn(value, "usage")) return value;
  const copy = {};
  for (const [key, held] of Object.entries(value)) {
    if (key === "usage") continue;
    Object.defineProperty(copy, key, { value: held, enumerable: true, configurable: true, writable: true });
  }
  return copy;
}
function failureWhat(failureValue) {
  return failureValue.message.replace(/^[A-Z_]+:\s*/, "").replace(/\.\s*Next step:[\s\S]*$/, "");
}
function boundedText(value) {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 160);
}
function safeRelease(journal, reservation) {
  try {
    journal.release(reservation);
  } catch {
  }
}
function safeMarkUncertain(journal, claim, failureValue) {
  return guardedFail(journal, claim, { code: failureValue.code, what: failureWhat(failureValue), next: failureValue.next }, true);
}
function postDispatchFailure(declared, error) {
  if (error !== void 0) {
    const own = refusalOf(error);
    if (own !== void 0 && isNothingWritten(own)) {
      const built = failure(own.code, redactReason(own.what), redactReason(own.next));
      return own.code === "SCOPE_MISSING" && (own.account !== void 0 || own.shortfall !== void 0) ? {
        ...built,
        ...own.account === void 0 ? {} : { account: own.account },
        ...own.shortfall === void 0 ? {} : { shortfall: own.shortfall }
      } : built;
    }
  }
  return failure("UNAVAILABLE", `${declared.id} was dispatched, but its outcome could not be confirmed`, RECONCILIATION_NEXT);
}
var POST_DISPATCH_RETRY_WORDING = /\b(?:try|send|run|call|submit)\s+again\b|\bre-?(?:try|submit|attempt)\b|\brepeat\b/i;
function isAlreadyDispatchedText(what, dispatched) {
  if (what.startsWith(dispatched)) return true;
  if (/\b(?:not|never)\s+dispatched\b/i.test(what)) return false;
  return /\bwas dispatched\b/i.test(what);
}
function formatPostDispatchWhat(dispatched, what, fallback = dispatched) {
  const safeDispatched = dispatched.slice(0, 160);
  const safeFallback = fallback.slice(0, 160);
  if (what === "" || POST_DISPATCH_RETRY_WORDING.test(what)) return safeFallback;
  if (isAlreadyDispatchedText(what, dispatched)) return what.slice(0, 160);
  return safeDispatched.length >= 160 ? safeDispatched : `${safeDispatched}: ${what}`.slice(0, 160);
}
function postDispatchCompletedFailure(declared, completed) {
  const dispatched = `${declared.id} was dispatched, but its outcome could not be confirmed`;
  if (completed.code === "TOO_LARGE") {
    const what2 = boundedText(completed.what ?? "");
    return failure("TOO_LARGE", formatPostDispatchWhat(dispatched, what2, `${dispatched} (result exceeded bound)`), RECONCILIATION_NEXT);
  }
  if (completed.code === "UNAVAILABLE") return postDispatchFailure(declared);
  const what = boundedText(completed.what ?? "");
  return failure(completed.code, formatPostDispatchWhat(dispatched, what), RECONCILIATION_NEXT);
}
function contextOf(binding) {
  return {
    package: binding.package,
    ...binding.plugin === void 0 ? {} : { plugin: binding.plugin },
    manifest: binding.manifest,
    ...binding.action === void 0 ? {} : { action: binding.action },
    ...binding.capability === void 0 ? {} : { capability: binding.capability },
    previewMethod: binding.previewMethod,
    commitMethod: binding.commitMethod,
    consumer: binding.consumer,
    account: binding.account,
    principal: binding.principal,
    ...binding.tenant === void 0 ? {} : { tenant: binding.tenant },
    ...binding.credential === void 0 ? {} : { credential: binding.credential },
    ...binding.policyVersion === void 0 ? {} : { policyVersion: binding.policyVersion },
    authority: binding.authority ?? {},
    targets: binding.targets ?? {},
    effects: binding.effects,
    ...binding.maxCostUsdMicros === void 0 ? {} : { maxCostUsdMicros: binding.maxCostUsdMicros },
    ...binding.actorExpiresAt === void 0 ? {} : { actorExpiresAt: binding.actorExpiresAt },
    ...binding.credentialExpiresAt === void 0 ? {} : { credentialExpiresAt: binding.credentialExpiresAt },
    ...binding.authorityExpiresAt === void 0 ? {} : { authorityExpiresAt: binding.authorityExpiresAt },
    ...binding.revoked === void 0 ? {} : { revoked: binding.revoked }
  };
}
function bindingFromAuth(auth, installed, actionId, phase) {
  const declared = findAction(installed.manifest, actionId);
  if (declared === void 0) {
    return { ok: false, failure: failure("UNAVAILABLE", `${installed.package} ${installed.version} declares no act ${actionId}`, "Check the act id against the installed plugin's manifest.") };
  }
  if (typeof auth.consumer !== "string" || auth.consumer === "" || typeof auth.account !== "string" || auth.account === "") {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated context names no consumer or account", "Authenticate the consumer and account before this action.") };
  }
  const checkedGrant = validateHostExecutionGrant({
    operationId: auth.operationId,
    package: auth.package,
    principal: auth.principal,
    credential: auth.credential,
    policyVersion: auth.policyVersion,
    authority: auth.authority,
    authorityExpiresAt: auth.authorityExpiresAt,
    ...auth.actorExpiresAt === void 0 ? {} : { actorExpiresAt: auth.actorExpiresAt },
    ...auth.credentialExpiresAt === void 0 ? {} : { credentialExpiresAt: auth.credentialExpiresAt },
    targets: auth.targets,
    ...auth.tenant === void 0 ? {} : { tenant: auth.tenant },
    ...auth.maxCostUsdMicros === void 0 ? {} : { maxCostUsdMicros: auth.maxCostUsdMicros },
    ...auth.revoked === void 0 ? {} : { revoked: auth.revoked }
  });
  if (!checkedGrant.ok) {
    return { ok: false, failure: failure("PERMISSION_DENIED", `the authenticated context is incomplete: ${checkedGrant.problem}`, "Authenticate the principal, credential, policy, authority expiry and immutable targets before this action.") };
  }
  const grant = checkedGrant.value;
  if (declared.effects.includes("spend") && auth.maxCostUsdMicros === void 0) {
    return { ok: false, failure: failure("UNAVAILABLE", "the host cost ceiling is unknown; refusing this spending action", "Authenticate an exact USD micros cost ceiling in the host execution context before previewing or committing a spending action.") };
  }
  if (auth.package !== installed.package) {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated package does not match the installed package", "Authenticate the installed package's own host context.") };
  }
  if (auth.manifest !== installed.hash) {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated manifest does not match the installed manifest", "Ask the person to review and consent to the installed manifest.") };
  }
  if (auth.action !== declared.id) {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated context is for another action", "Authenticate the action being previewed or committed.") };
  }
  if (phase === "preview" && auth.previewMethod !== void 0 && auth.previewMethod !== declared.preview) {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated context is for another preview method", "Authenticate the action's preview method.") };
  }
  if ((phase === "commit" || phase === "status") && auth.commitMethod !== void 0 && auth.commitMethod !== declared.commit) {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated context is for another commit method", "Authenticate the action's commit method.") };
  }
  if (auth.revoked === true && phase !== "status") {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authority for this action has been revoked", "Ask the person to review and confirm the action again.") };
  }
  const effects = auth.effects ?? declared.effects;
  if (!sameEffects(effects, declared.effects)) {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated effects do not match the declared action", "Authenticate the action's declared effects.") };
  }
  const plugin = auth.plugin ?? installed.manifest.plugin.name;
  const binding = {
    operationId: grant.operationId,
    package: grant.package,
    plugin,
    manifest: auth.manifest,
    action: declared.id,
    capability: auth.capability ?? `${installed.manifest.plugin.name}.${declared.commit}`,
    previewMethod: auth.previewMethod ?? declared.preview,
    commitMethod: auth.commitMethod ?? declared.commit,
    consumer: auth.consumer,
    account: auth.account,
    principal: hostPrincipalBinding(grant.principal),
    ...grant.tenant === void 0 ? {} : { tenant: grant.tenant },
    credential: grant.credential,
    policyVersion: grant.policyVersion,
    authority: grant.authority,
    targets: grant.targets,
    effects: [...effects],
    ...grant.actorExpiresAt === void 0 ? {} : { actorExpiresAt: grant.actorExpiresAt },
    ...grant.credentialExpiresAt === void 0 ? {} : { credentialExpiresAt: grant.credentialExpiresAt },
    authorityExpiresAt: grant.authorityExpiresAt,
    ...auth.revoked === void 0 ? {} : { revoked: auth.revoked }
  };
  return { ok: true, binding: { ...binding, ...grant.maxCostUsdMicros === void 0 ? {} : { maxCostUsdMicros: grant.maxCostUsdMicros } } };
}
function sameEffects(left, right) {
  return left.length === right.length && [...left].sort().join("\0") === [...right].sort().join("\0");
}
function authenticatedFromHostExecution(input, request) {
  const checked = validateHostExecutionGrant(input);
  if (!checked.ok) return void 0;
  const grant = checked.value;
  const declared = findAction(request.installed.manifest, request.action);
  if (declared === void 0) return void 0;
  return {
    operationId: grant.operationId,
    package: grant.package,
    plugin: request.installed.manifest.plugin.name,
    manifest: request.installed.hash,
    action: declared.id,
    capability: `${request.installed.manifest.plugin.name}.${declared.commit}`,
    previewMethod: declared.preview,
    commitMethod: declared.commit,
    consumer: request.consumer,
    account: request.account,
    principal: hostPrincipalBinding(grant.principal),
    ...grant.tenant === void 0 ? {} : { tenant: grant.tenant },
    credential: grant.credential,
    policyVersion: grant.policyVersion,
    authority: grant.authority,
    targets: grant.targets,
    effects: [...declared.effects],
    ...grant.actorExpiresAt === void 0 ? {} : { actorExpiresAt: grant.actorExpiresAt },
    ...grant.credentialExpiresAt === void 0 ? {} : { credentialExpiresAt: grant.credentialExpiresAt },
    authorityExpiresAt: grant.authorityExpiresAt,
    ...grant.maxCostUsdMicros === void 0 ? {} : { maxCostUsdMicros: grant.maxCostUsdMicros },
    ...grant.revoked === void 0 ? {} : { revoked: grant.revoked }
  };
}
function authMatchesRequest(auth, request) {
  if (request.sessionID !== void 0 && auth.operationId === request.sessionID) {
    return failure("PERMISSION_DENIED", "the authenticated operation id must be distinct from the session id", "Authenticate a stable operation id independent of the transport session.");
  }
  if (request.consumer !== void 0 && auth.consumer !== request.consumer) {
    return failure("PERMISSION_DENIED", "the authenticated consumer does not match this call", "Use the consumer the host authenticated.");
  }
  if (request.account !== void 0 && auth.account !== request.account) {
    return failure("ACCOUNT_MISMATCH", "the authenticated account does not match this call", "Use the account the host authenticated.");
  }
  return void 0;
}
function publicPreviewOf(preview) {
  return {
    method: preview.method,
    ...preview.output === void 0 ? {} : { output: preview.output },
    ...preview.reaches === void 0 ? {} : { reaches: preview.reaches },
    ...preview.changes === void 0 ? {} : { changes: preview.changes },
    ...preview.cost === void 0 ? {} : { cost: preview.cost },
    trust: preview.trust
  };
}
function answerFromStored(result) {
  if (result !== null && typeof result === "object" && !Array.isArray(result)) {
    const record = result;
    if (record["trust"] === "untrusted" && Object.hasOwn(record, "output")) return stripStoredUsage(structuredClone(record));
  }
  return { trust: "untrusted", output: result };
}
async function verifyToken(request, installed, auth, planId) {
  const declared = findAction(installed.manifest, request.action);
  if (declared === void 0) return { ok: false, failure: failure("UNAVAILABLE", `${installed.package} declares no act ${request.action}`, "Check the act id against the installed manifest.") };
  const now = request.grants.now?.() ?? Date.now() / 1e3;
  const outcome = await verifyGrantProof({
    grant: request.grantToken ?? "",
    input: { planId },
    act: declared.id,
    actions: { [declared.id]: confirmationRule(installed.manifest, declared.commit) },
    keys: request.grants.keys,
    audience: request.grants.audience ?? auth.package,
    consumer: request.consumer,
    capability: `${installed.manifest.plugin.name}.${declared.commit}`,
    account: request.grant.account,
    manifest: installed.hash,
    now,
    ...request.grants.clockSkewSec === void 0 ? {} : { clockSkewSec: request.grants.clockSkewSec },
    ...request.grants.maxLifetimeSec === void 0 ? {} : { maxLifetimeSec: request.grants.maxLifetimeSec }
  });
  if (!outcome.ok) {
    return {
      ok: false,
      failure: failure("GRANT_INVALID", outcome.reason, "Ask the host to issue a fresh single-use action grant for this plan.")
    };
  }
  return { ok: true, claims: outcome.claims };
}
async function executeAct(host, request) {
  if (typeof host.authenticate !== "function") {
    return {
      ok: false,
      failure: failure("PERMISSION_DENIED", "the host has no authenticated context source, so the action route is disabled", "Connect a verified server-side authority before running actions.")
    };
  }
  const { installed, action, grant, consumer, phase, journal } = request;
  const declared = findAction(installed.manifest, action);
  if (declared === void 0) {
    return { ok: false, failure: failure("UNAVAILABLE", `${installed.package} ${installed.version} declares no act ${action}`, "Check the act id against the installed plugin's manifest.") };
  }
  if (isDeniedMethod(installed.manifest, declared.preview) || isDeniedMethod(installed.manifest, declared.commit)) {
    return {
      ok: false,
      failure: failure("PERMISSION_DENIED", `${declared.id} is off under the plugin's access setting`, "Enable the action's methods under the plugin's access setting before approving it.")
    };
  }
  if (declared.effects.includes("spend") && typeof host.measure !== "function") {
    return {
      ok: false,
      failure: failure("UNAVAILABLE", "the trusted host measurement capability is unavailable for this spending action", "Install an independent authenticated host measurement capability before previewing or committing spending actions.")
    };
  }
  if (phase === "preview") {
    let authenticated;
    let actualInput = immutableHostInput(request.input ?? {});
    const wrapped2 = {
      openSession: host.openSession.bind(host),
      ...host.status === void 0 ? {} : { status: host.status.bind(host) },
      async call(call) {
        const callInput = immutableHostInput(call.input);
        actualInput = callInput;
        const authRequest = {
          phase: "preview",
          package: call.package,
          action,
          method: call.method,
          sessionID: call.sessionID,
          consumer,
          account: grant.account,
          input: callInput
        };
        const auth = await host.authenticate(authRequest);
        if (auth === void 0) {
          throw errorWith(failure("PERMISSION_DENIED", "the host could not authenticate this preview session", "Sign in with a verified principal before previewing."));
        }
        const mismatch = authMatchesRequest(auth, { consumer, account: grant.account, sessionID: call.sessionID });
        if (mismatch !== void 0) throw errorWith(mismatch);
        const checked = bindingFromAuth(auth, installed, action, "preview");
        if (!checked.ok) throw errorWith(checked.failure);
        const delivered = await host.call(call);
        const freshAuth = await host.authenticate(authRequest);
        if (freshAuth === void 0) {
          throw errorWith(failure("PERMISSION_DENIED", "the host could not reauthenticate this preview after approval", "Sign in with a verified principal before previewing."));
        }
        const freshMismatch = authMatchesRequest(freshAuth, { consumer, account: grant.account, sessionID: call.sessionID });
        if (freshMismatch !== void 0) throw errorWith(freshMismatch);
        const rechecked = bindingFromAuth(freshAuth, installed, action, "preview");
        if (!rechecked.ok) throw errorWith(rechecked.failure);
        if (canonicalJson(rechecked.binding) !== canonicalJson(checked.binding)) {
          throw errorWith(failure("PLAN_INVALID", "the host execution authority changed after preview approval; a new review is required", "Preview the action again and ask the person to confirm the new authority."));
        }
        authenticated = freshAuth;
        return delivered;
      }
    };
    const outcome2 = await act(wrapped2, request);
    if (outcome2.ok && outcome2.phase === "preview") {
      if (authenticated === void 0) {
        return { ok: false, failure: failure("PERMISSION_DENIED", "the preview did not carry a fresh authenticated context", "Authenticate the preview session.") };
      }
      const checked = bindingFromAuth(authenticated, installed, action, "preview");
      if (!checked.ok) return { ok: false, failure: checked.failure };
      const plan = publicPreviewOf(outcome2.preview);
      const actionInputSchema = installed.manifest.actions.find((entry) => entry.id === action)?.input;
      const recorded = journal.joinPlan({
        ...checked.binding,
        planId: outcome2.preview.planId,
        input: actualInput,
        ...actionInputSchema === void 0 ? {} : { inputSchema: actionInputSchema },
        plan
      }, { owner: "host" });
      if (!recorded.ok) return { ok: false, failure: refusalToFailure(recorded) };
      return outcome2;
    }
    return outcome2;
  }
  const requestedPlanId = typeof request.planId === "string" && request.planId !== "" ? request.planId : void 0;
  const planOwner = requestedPlanId === void 0 ? void 0 : journal.planOwner(requestedPlanId);
  const delegated = planOwner === "door";
  let reservation;
  let claim;
  let replay = false;
  let dispatched = false;
  let storedReplay;
  const wrapped = {
    openSession: host.openSession.bind(host),
    ...host.status === void 0 ? {} : { status: host.status.bind(host) },
    async call(call) {
      const callInput = immutableHostInput(call.input);
      const planId = typeof call.input["planId"] === "string" ? call.input["planId"] : "";
      const authRequest = {
        phase: "commit",
        package: call.package,
        action,
        method: call.method,
        sessionID: call.sessionID,
        consumer: call.consumer,
        account: grant.account,
        input: callInput,
        ...planId === "" ? {} : { planId }
      };
      const auth = await host.authenticate(authRequest);
      if (auth === void 0) {
        const denied = failure("PERMISSION_DENIED", "the host could not authenticate this commit session", "Re-authenticate before committing; a preview session cannot authorise a commit.");
        throw errorWith(denied);
      }
      const mismatch = authMatchesRequest(auth, { consumer: call.consumer, account: grant.account, sessionID: call.sessionID });
      if (mismatch !== void 0) throw errorWith(mismatch);
      const checked = bindingFromAuth(auth, installed, action, "commit");
      if (!checked.ok) throw errorWith(checked.failure);
      if (planId === "") {
        const invalid = failure("PLAN_INVALID", "the commit carries no planId", "Pass the planId the preview answered.");
        throw errorWith(invalid);
      }
      const reauthenticate = async () => {
        const freshAuth = await host.authenticate(authRequest);
        if (freshAuth === void 0) {
          throw errorWith(failure("PERMISSION_DENIED", "the host could not reauthenticate this commit after approval", "Re-authenticate before committing; a preview session cannot authorise a commit."));
        }
        const freshMismatch = authMatchesRequest(freshAuth, { consumer: call.consumer, account: grant.account, sessionID: call.sessionID });
        if (freshMismatch !== void 0) throw errorWith(freshMismatch);
        const rechecked = bindingFromAuth(freshAuth, installed, action, "commit");
        if (!rechecked.ok) throw errorWith(rechecked.failure);
        if (canonicalJson(rechecked.binding) !== canonicalJson(checked.binding)) {
          throw errorWith(failure("PLAN_INVALID", "the host execution authority changed after approval; a new review is required", "Preview the action again and ask the person to confirm the new authority."));
        }
      };
      const context = contextOf(checked.binding);
      if (delegated) {
        const checkedPlan = journal.check(planId, context);
        if (!checkedPlan.ok) throw errorWith(refusalToFailure(checkedPlan));
        const verified2 = await verifyToken(request, installed, auth, planId);
        if (!verified2.ok) throw errorWith(verified2.failure);
        await reauthenticate();
        return host.call(call);
      }
      const reserved = journal.reserve(planId, context);
      if (!reserved.ok) {
        throw errorWith(refusalToFailure(reserved));
      }
      reservation = reserved.reservation;
      const verified = await verifyToken(request, installed, auth, planId);
      if (!verified.ok) {
        safeRelease(journal, reservation);
        reservation = void 0;
        throw errorWith(verified.failure);
      }
      try {
        await reauthenticate();
      } catch (error) {
        safeRelease(journal, reservation);
        reservation = void 0;
        throw error;
      }
      const claimed = journal.claim(reservation, { grant: verified.claims });
      if (!claimed.ok) {
        safeRelease(journal, reservation);
        reservation = void 0;
        throw errorWith(refusalToFailure(claimed));
      }
      if (claimed.kind === "replayed") {
        replay = true;
        storedReplay = claimed.result;
        return answerFromStored(claimed.result);
      }
      claim = claimed.claim;
      let began;
      try {
        let measurementAvailable;
        if (checked.binding.effects.includes("spend")) {
          const request2 = journal.measurementRequest(claim, "preflight");
          measurementAvailable = request2.ok ? (await checkHostMeasurementAvailable(host, request2.request)).ok : false;
        }
        began = journal.beginDispatch(claim, measurementAvailable === void 0 ? {} : { measurementAvailable });
      } catch {
        const failedClaim = claim;
        claim = void 0;
        const refused = guardedFail(journal, failedClaim, { code: "UNAVAILABLE", what: "the action dispatch could not begin; nothing ran", next: "Preview again and ask the person to confirm the new plan." }, false);
        throw errorWith(refused ?? failure("UNAVAILABLE", "the action dispatch could not begin; nothing ran", "Preview again and ask the person to confirm the new plan."));
      }
      if (!began.ok) {
        const failedClaim = claim;
        claim = void 0;
        const refused = guardedFail(journal, failedClaim, { code: began.code, what: began.what, next: began.next }, false);
        throw errorWith(refused ?? refusalToFailure(began));
      }
      dispatched = true;
      try {
        return await host.call(call);
      } catch (error) {
        if (claim !== void 0) {
          const failedClaim = claim;
          claim = void 0;
          const own = refusalOf(error);
          const nothingWritten = own !== void 0 && isNothingWritten(own);
          const outcome2 = postDispatchFailure(declared, error);
          const persisted = nothingWritten ? guardedFail(journal, failedClaim, { code: outcome2.code, what: failureWhat(outcome2), next: outcome2.next }, false, true) : safeMarkUncertain(journal, failedClaim, outcome2);
          throw errorWith(persisted ?? outcome2);
        }
        throw error;
      }
    }
  };
  const outcome = await act(wrapped, request);
  if (delegated) return outcome;
  if (outcome.ok && outcome.phase === "commit") {
    if (replay) return { ok: true, phase: "commit", result: answerOfActAnswer(answerFromStored(storedReplay)) };
    if (claim !== void 0) {
      const completedClaim = claim;
      let completed;
      try {
        let measurement;
        if (declared.effects.includes("spend")) {
          const request2 = journal.measurementRequest(completedClaim, "result");
          if (request2.ok) {
            const measured = await measureHostExecution(host, request2.request);
            if (measured.ok) measurement = measured.measurement;
          }
        }
        completed = journal.complete(completedClaim, outcome.result, measurement === void 0 ? {} : { measurement });
      } catch {
        claim = void 0;
        const uncertain = postDispatchFailure(declared);
        const persisted = safeMarkUncertain(journal, completedClaim, uncertain);
        return { ok: false, failure: persisted ?? uncertain };
      }
      claim = void 0;
      if (!completed.ok) {
        const uncertain = postDispatchCompletedFailure(declared, completed);
        const persisted = safeMarkUncertain(journal, completedClaim, uncertain);
        return { ok: false, failure: persisted ?? uncertain };
      }
    }
    return outcome;
  }
  if (!outcome.ok) {
    if (claim !== void 0) {
      const failedClaim = claim;
      claim = void 0;
      if (dispatched) {
        const uncertain = postDispatchCompletedFailure(declared, outcome.failure);
        const persisted = safeMarkUncertain(journal, failedClaim, uncertain);
        return { ok: false, failure: persisted ?? uncertain };
      }
      const refused = guardedFail(journal, failedClaim, { code: outcome.failure.code, what: failureWhat(outcome.failure), next: outcome.failure.next }, false);
      if (refused !== void 0) return { ok: false, failure: refused };
      return outcome;
    }
    if (reservation !== void 0 && !replay) {
      safeRelease(journal, reservation);
    }
  }
  return outcome;
}
function answerOfActAnswer(answer) {
  return {
    trust: "untrusted",
    output: answer["output"],
    ...answer["reaches"] === void 0 ? {} : { reaches: answer["reaches"] },
    ...answer["changes"] === void 0 ? {} : { changes: answer["changes"] },
    ...answer["cost"] === void 0 ? {} : { cost: answer["cost"] },
    ...answer["account"] === void 0 ? {} : { account: answer["account"] }
  };
}
async function executionStatus(host, request) {
  if (typeof host.authenticate !== "function") {
    return {
      ok: false,
      code: "PERMISSION_DENIED",
      what: "the host has no authenticated context source, so status lookup is disabled",
      next: "Connect a verified server-side authority before looking up an execution.",
      message: "PERMISSION_DENIED: the host has no authenticated context source, so status lookup is disabled. Next step: Connect a verified server-side authority before looking up an execution."
    };
  }
  const declared = findAction(request.installed.manifest, request.action);
  if (declared === void 0) {
    return {
      ok: false,
      code: "UNAVAILABLE",
      what: `${request.installed.package} declares no act ${request.action}`,
      next: "Check the act id against the installed manifest.",
      message: `UNAVAILABLE: ${request.installed.package} declares no act ${request.action}. Next step: Check the act id against the installed manifest.`
    };
  }
  const auth = await host.authenticate({
    phase: "status",
    package: request.installed.package,
    action: request.action,
    method: declared.commit,
    ...request.consumer === void 0 ? {} : { consumer: request.consumer },
    input: immutableHostInput({ planId: request.planId }),
    planId: request.planId
  });
  const refused = (code, what, next) => {
    const built = failure(code, what, next);
    return { ok: false, code: built.code, what, next: built.next, message: built.message };
  };
  if (auth === void 0) return refused("PERMISSION_DENIED", "the host could not authenticate this status lookup", "Sign in with the principal that started the execution.");
  const mismatch = authMatchesRequest(auth, { consumer: request.consumer });
  if (mismatch !== void 0) return refused("PERMISSION_DENIED", mismatch.message, mismatch.next);
  const checked = bindingFromAuth(auth, request.installed, request.action, "status");
  if (!checked.ok) return refused(checked.failure.code === "PERMISSION_DENIED" ? "PERMISSION_DENIED" : "UNAVAILABLE", checked.failure.message, checked.failure.next);
  return request.journal.status(request.planId, contextOf(checked.binding));
}

export {
  bindingContextProblem,
  checkHostMeasurementAvailable,
  measureHostExecution,
  writeOnlyInputValues,
  privateEchoInOutput,
  PRIOR_DIRECT_OPERATION_ID,
  PLAN_TTL_MS,
  PLAN_ID_BYTES,
  PLAN_MAX_BYTES,
  RESULT_MAX_BYTES,
  DEFAULT_TOMBSTONE_MS,
  EXECUTION_STATES,
  EXECUTION_EFFECTS,
  digestValue,
  previewDigestOf,
  mintPlanId,
  checkEffects,
  confirmationRule,
  effectsForMethod,
  EXECUTION_AUTHORITY_SOURCES,
  openUnavailableExecutionJournal,
  openExecutionJournal,
  RegisterError,
  DECLINED_NEXT_STEP,
  isNothingWritten,
  refusal,
  declined,
  refuse2 as refuse,
  refusalOf,
  isFinalPermissionDecision,
  permissionRefusal,
  attachInputProblem,
  inputProblemOf,
  FRICTION_NUDGE_CODES,
  withFrictionNudge,
  reasonOf,
  hostPrincipalBinding,
  createHostExecution,
  immutableHostInput,
  authorizeHostExecution,
  authenticatedFromHostExecution,
  executeAct,
  executionStatus
};
