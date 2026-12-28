// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.10. Built by scripts/build.mjs; do not edit.
import {
  ME,
  resolveParams
} from "./chunk-HYNFJDLO.js";
import {
  SHORTFALL_FIXES,
  redactReason
} from "./chunk-ID3XQSNE.js";
import {
  hashProblem,
  isPlainObject,
  surrogateProblem,
  textProblem
} from "./chunk-JWHPR5YH.js";
import {
  ERROR_CODES,
  amountMicros,
  costProblems,
  errorCodeOf,
  usageMicros
} from "./chunk-2KAKQU5A.js";
import {
  MAX_BYTES_LIMIT
} from "./chunk-PU4HC2UY.js";
import {
  MAX_CURSOR_LENGTH
} from "./chunk-A2E56JNN.js";
import {
  canonicalJson
} from "./chunk-7EOJZZGQ.js";

// src/read-policy.ts
import { createHash, randomBytes } from "node:crypto";

// src/internal/shortfall.ts
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function shortfallOf(value) {
  if (!plain(value)) return void 0;
  const what = value["what"];
  const fix = value["fix"];
  if (typeof what !== "string" || what.trim() === "" || !SHORTFALL_FIXES.includes(fix)) return void 0;
  const signIn = value["signIn"];
  if (signIn !== void 0 && !plain(signIn)) return void 0;
  return { what: redactReason(what), fix, ...signIn === void 0 ? {} : { signIn } };
}

// src/internal/failure.ts
var FAILURE_CODES = ERROR_CODES;
var RECONCILIATION_NEXT = "Do not retry automatically. Reconcile the outcome from the provider, then use an authorised status lookup before deciding.";
function failure(code, what, next, retryAfterSec) {
  return {
    code,
    message: `${code}: ${what.replace(/[.\s]+$/, "")}. Next step: ${next}`,
    next,
    ...retryAfterSec === void 0 ? {} : { retryAfterSec }
  };
}
function failureFromError(error) {
  const record = typeof error === "object" && error !== null ? error : {};
  const data = typeof record["data"] === "object" && record["data"] !== null ? record["data"] : {};
  const message = typeof record["message"] === "string" ? record["message"] : String(error);
  const raw = [record["code"], data["code"], /^([A-Z][A-Z_]+):/.exec(message)?.[1]].find((code2) => typeof code2 === "string");
  const canonical = raw === void 0 ? void 0 : errorCodeOf(raw);
  const refusedInput = canonical === "INPUT_INVALID" || canonical === "SOURCE_UNKNOWN" || canonical === "NOT_FOUND";
  const code = canonical !== void 0 && FAILURE_CODES.includes(canonical) ? canonical : void 0;
  const first = message.split(/\r?\n/, 1)[0].slice(0, 300);
  const fallback = refusedInput ? "Check the installed plugin against its manifest; if they match, report it to the plugin's maintainers." : "Try again later; if it keeps failing, check the plugin's status.";
  const next = typeof data["next"] === "string" ? data["next"] : /Next step: (.*)$/.exec(first)?.[1] ?? fallback;
  const what = first.replace(/^[A-Z][A-Z_]+:\s*/, "").replace(/\s*Next step:.*$/, "");
  const retry = typeof record["retryAfterSec"] === "number" ? record["retryAfterSec"] : typeof data["retryAfterSec"] === "number" ? data["retryAfterSec"] : void 0;
  const built = failure(code ?? "UNAVAILABLE", what || "the read failed", next, retry);
  if (built.code !== "SCOPE_MISSING") return built;
  const account = typeof data["account"] === "string" && data["account"] !== "" ? data["account"] : typeof record["account"] === "string" && record["account"] !== "" ? record["account"] : void 0;
  const shortfall = shortfallOf(data["shortfall"] ?? record["shortfall"]);
  return { ...built, ...account === void 0 ? {} : { account }, ...shortfall === void 0 ? {} : { shortfall } };
}

// src/internal/read-policy-input.ts
var RESERVED = /* @__PURE__ */ new Set(["account", "scope"]);
var EVENT_FEED_KEYS = ["since", "cursor", "limit", "thumbnails"];
function readInputCollisionProblems(input) {
  const fixed = isPlainObject(input.source.input) ? input.source.input : {};
  const problems = [];
  for (const key of Object.keys(fixed)) {
    if (RESERVED.has(key)) problems.push(`source.input.${key} may not replace the ${key} read input`);
    if (Object.hasOwn(input.params, key)) problems.push(`params.${key} may not replace the fixed read input`);
  }
  for (const key of Object.keys(input.params)) {
    if (RESERVED.has(key)) problems.push(`params.${key} may not replace the ${key} read input`);
  }
  if (input.source.kind === "events") {
    for (const key of EVENT_FEED_KEYS) {
      if (Object.hasOwn(fixed, key) && Object.hasOwn(input.feed, key)) {
        problems.push(`feed.${key} may not replace the fixed read input`);
      }
    }
  }
  return [...new Set(problems)];
}

// src/internal/read-usage.ts
var UNMEASURED_USAGE_NEXT = "Do not start another paid read automatically; reconcile the provider's measured usage before a new paid read.";
var OVER_BOUND_USAGE_NEXT = "Do not start another paid read automatically; reconcile the provider's measured usage or raise the authorised bound before a new paid read.";
var RETRY_GUIDANCE = /\b(?:retry\w*|retried|retries|try again|again later|again|once more|wait\s+\d+\s*(?:seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\b|wait and|back[\s-]*off|re-?try\w*|re-?run\w*|re-?read\w*|re-?send\w*|re-?submit(?:t)?\w*|re-?issu\w*|re-?attempt\w*|re-?execut\w*|re-?fresh\w*|refetch\w*|repeat\w*|replay\w*|reissue\w*|reattempt\w*|resubmit(?:t)?\w*|restart\w*|reload\w*|call again|read again|send again|run again|start again|another read|new read|new paid read|run a new|another attempt|retryable)\b/i;
function checkReportedUsage(sourceCost, reported, hostVerifiedMicros) {
  if (sourceCost.class === "free" || reported === void 0) return void 0;
  const converted = usageMicros(reported, sourceCost, "answer.cost");
  if (!converted.ok) return failure("SCHEMA_VIOLATION", converted.problem, UNMEASURED_USAGE_NEXT);
  if (converted.micros !== hostVerifiedMicros) {
    return failure(
      "SCHEMA_VIOLATION",
      `the answer's reported cost ${converted.micros} micros disagrees with the host-verified measured usage ${hostVerifiedMicros} micros`,
      UNMEASURED_USAGE_NEXT
    );
  }
  return void 0;
}
function noRetryPaidFailure(value) {
  const raw = value.message.replace(/^[A-Z][A-Z0-9_]*:\s*/, "").replace(/\. Next step:[^]*$/, "");
  const what = raw === "" || RETRY_GUIDANCE.test(raw) ? "the paid read outcome is uncertain" : raw;
  return failure(value.code, what, UNMEASURED_USAGE_NEXT);
}

// src/read-policy.ts
var READ_POLICY_VERSION = 2;
var READ_POLICY_CURSOR_VERSION = 1;
var READ_POLICY_CACHE_VERSION = 1;
var MAX_JSON_DEPTH = 32;
var SCOPE_KEY = /^[a-z][a-z0-9_]{0,31}$/;
var SOURCE_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/;
var METHOD_NAME = /^(?:[a-z][a-z0-9_]*|mcp:(?:[A-Za-z0-9][A-Za-z0-9_.-]{0,99}|\*))$/;
var OPERATION = /^[A-Za-z][A-Za-z0-9._-]{0,199}$/;
var RESERVED_PARAMS = /* @__PURE__ */ new Set(["account", "scope"]);
var ok = (value) => ({ ok: true, value });
var refuse = (code, what, next) => ({ ok: false, failure: failure(code, what, next) });
function sourceIsPersonal(source) {
  return source.private !== false;
}
var keyOrder = (left, right) => left < right ? -1 : left > right ? 1 : 0;
function compileReadPolicySource(source, metadata = {}) {
  if (!isPlainObject(source)) return refuse("SCHEMA_VIOLATION", "the manifest source must be an object", "Fix the source declaration.");
  if (!isPlainObject(metadata)) return refuse("SCHEMA_VIOLATION", "the read-policy metadata must be an object", "Pass only an exact restatement of manifest scope and paramBindings, if any.");
  const meta = metadata;
  for (const key of Object.keys(meta)) {
    if (key !== "scope" && key !== "paramBindings") {
      return refuse("SCHEMA_VIOLATION", `read-policy metadata.${key} is not a metadata field`, "Pass only an exact restatement of manifest scope and paramBindings, if any.");
    }
  }
  if (meta.paramBindings !== void 0 && !isPlainObject(meta.paramBindings)) {
    return refuse("SCHEMA_VIOLATION", "read-policy metadata.paramBindings must be an object", "Restate only the manifest's declared param bindings.");
  }
  if (!Array.isArray(source.operations)) return refuse("SCHEMA_VIOLATION", "source.operations must be a non-empty list", "Fix the source declaration.");
  const costIssues = costProblems(source.cost, "source.cost");
  if (costIssues.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(costIssues), "Fix the source cost declaration.");
  if (source.input !== void 0 && !isPlainObject(source.input)) return refuse("SCHEMA_VIOLATION", "source.input must be an object", "Fix the source declaration.");
  if (source.params !== void 0 && !isPlainObject(source.params)) return refuse("SCHEMA_VIOLATION", "source.params must be an object", "Fix the source declaration.");
  const scope = source.scope;
  let compiledScope;
  if (scope !== void 0) {
    if (!isPlainObject(scope) || !Array.isArray(scope.keys) || scope.keys.length === 0) {
      return refuse("SCHEMA_VIOLATION", "source.scope must declare keys and describe", "Fix the source declaration.");
    }
    const declaredKeys = scope.keys.map((entry) => typeof entry === "string" ? entry : isPlainObject(entry) && typeof entry.key === "string" ? entry.key : void 0);
    if (declaredKeys.some((key) => key === void 0)) return refuse("SCHEMA_VIOLATION", "source.scope keys must be names or key descriptors", "Fix the source declaration.");
    const keySet = new Set(declaredKeys);
    if (keySet.size !== declaredKeys.length) return refuse("SCHEMA_VIOLATION", "source.scope repeats a key", "Declare each source scope key once.");
    const keys = [];
    for (const entry of scope.keys) {
      if (typeof entry === "string") {
        keys.push({ key: entry, kind: "set", independent: false, dynamic: false, describe: scope.describe });
      } else {
        keys.push(structuredClone(entry));
      }
    }
    compiledScope = { describe: scope.describe, keys, ...scope.suggest === void 0 ? {} : { suggest: scope.suggest } };
    const scopeIssue = scopeProblems(compiledScope);
    if (scopeIssue.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(scopeIssue), "Fix the source scope declaration.");
  }
  if (meta.scope !== void 0) {
    if (compiledScope === void 0) {
      return refuse("SCHEMA_VIOLATION", "scope metadata cannot add a scope the manifest does not declare", "Declare the scope in the manifest before reading it.");
    }
    const problems = scopeProblems(meta.scope);
    if (problems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(problems), "Fix the scope metadata.");
    if (canonicalJson(meta.scope) !== canonicalJson(compiledScope)) {
      return refuse("SCHEMA_VIOLATION", "scope metadata cannot add or change manifest-declared scope semantics", "Declare scope descriptors in the manifest instead of metadata.");
    }
  }
  return compileWith(source, compiledScope, meta);
}
function compileWith(source, scope, metadata) {
  const params = {};
  const bindings = metadata.paramBindings ?? {};
  const declaredParams = source.params ?? {};
  for (const key of Object.keys(bindings)) {
    if (!Object.hasOwn(declaredParams, key)) return refuse("SCHEMA_VIOLATION", `param binding ${key} is not declared by the manifest`, "Bind only params the manifest declares.");
  }
  for (const [name, spec] of Object.entries(declaredParams)) {
    if (!isPlainObject(spec)) return refuse("SCHEMA_VIOLATION", `params.${name} must be a JSON Schema object`, "Fix the source declaration.");
    if (spec["relative"] !== void 0 && typeof spec["relative"] !== "boolean") {
      return refuse("SCHEMA_VIOLATION", `params.${name}.relative must be a boolean`, "Fix the source declaration.");
    }
    if (spec["me"] !== void 0 && typeof spec["me"] !== "boolean") {
      return refuse("SCHEMA_VIOLATION", `params.${name}.me must be a boolean`, "Fix the source declaration.");
    }
    if (spec["describe"] !== void 0 && typeof spec["describe"] !== "string") {
      return refuse("SCHEMA_VIOLATION", `params.${name}.describe must be a string`, "Fix the source declaration.");
    }
    const schema = { ...spec };
    const relative = spec["relative"] === true;
    const me = spec["me"] === true;
    const required = spec["required"];
    const describe = typeof spec["describe"] === "string" ? spec["describe"] : void 0;
    delete schema["binding"];
    delete schema["relative"];
    delete schema["me"];
    delete schema["describe"];
    if (typeof required === "boolean") delete schema["required"];
    const trustedAnnotation = relative || me;
    const hasDeclaredBinding = Object.hasOwn(spec, "binding") && spec["binding"] !== void 0;
    const declaredBinding = hasDeclaredBinding ? spec["binding"] : void 0;
    if (hasDeclaredBinding && !isPlainObject(declaredBinding)) {
      return refuse("SCHEMA_VIOLATION", `params.${name}.binding must be an object`, "Declare one scope, trusted or authority binding.");
    }
    if (hasDeclaredBinding && trustedAnnotation && declaredBinding["kind"] !== "trusted") {
      return refuse("SCHEMA_VIOLATION", `params.${name} has both a manifest relative/me annotation and a different binding`, "Use one unambiguous binding: trusted for relative or $me params.");
    }
    const binding = hasDeclaredBinding ? declaredBinding : trustedAnnotation ? { kind: "trusted" } : void 0;
    if (binding === void 0) {
      return refuse("SCHEMA_VIOLATION", `params.${name} needs a declared binding in the manifest`, "Declare a scope, trusted or authority binding in the manifest, or relative: true / me: true for trusted.");
    }
    if (Object.hasOwn(bindings, name)) {
      const metadataBinding = bindings[name];
      if (!isPlainObject(metadataBinding) || canonicalJson(metadataBinding) !== canonicalJson(binding)) {
        return refuse("SCHEMA_VIOLATION", `param metadata cannot add or change the manifest binding for params.${name}`, "Declare the param binding in the manifest; metadata may only repeat it exactly.");
      }
    }
    params[name] = {
      schema,
      ...relative ? { relative: true } : {},
      ...me ? { me: true } : {},
      ...required === void 0 ? {} : { required },
      ...describe === void 0 ? {} : { describe },
      ...spec["default"] === void 0 ? {} : { default: cloneJson(spec["default"]) },
      binding
    };
  }
  const compiled = {
    id: source.id,
    kind: source.kind,
    method: source.method,
    ...source.input === void 0 ? {} : { input: cloneJson(source.input) },
    private: source.private,
    category: source.category,
    operations: [...source.operations],
    cost: cloneJson(source.cost),
    ...source.maxBytes === void 0 ? {} : { maxBytes: source.maxBytes },
    ...scope === void 0 ? {} : { scope },
    ...Object.keys(params).length === 0 ? {} : { params },
    ...source.signals === void 0 ? {} : { signals: [...source.signals] },
    ...source.reads === void 0 ? {} : { reads: source.reads },
    ...source.output === void 0 ? {} : { output: source.output },
    ...source.thumbnails === void 0 ? {} : { thumbnails: source.thumbnails },
    ...source.details === void 0 ? {} : { details: source.details.map((detail) => ({ id: detail.id, method: detail.method })) }
  };
  const problems = sourcePolicyProblems(compiled);
  if (problems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(problems), "Fix the source declaration.");
  return ok(compiled);
}
function joinProblems(problems) {
  return problems.slice(0, 4).join("; ");
}
function isScalar(value) {
  return value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value);
}
function jsonProblems(value, where, depth = 0) {
  if (depth > MAX_JSON_DEPTH) return [`${where} nests too deeply`];
  if (value === null) return [];
  if (typeof value === "string") {
    const surrogate = surrogateProblem(value);
    return surrogate === void 0 ? [] : [`${where} ${surrogate}`];
  }
  if (typeof value === "boolean") return [];
  if (typeof value === "number") return Number.isFinite(value) ? [] : [`${where} is not a finite number`];
  if (Array.isArray(value)) {
    if (Object.getOwnPropertySymbols(value).length > 0) return [`${where} holds a symbol key`];
    const keys = Object.keys(value);
    if (keys.length !== value.length) return [`${where} is sparse`];
    const problems2 = [];
    for (let index = 0; index < value.length; index += 1) problems2.push(...jsonProblems(value[index], `${where}[${index}]`, depth + 1));
    return problems2;
  }
  if (!isPlainObject(value)) return [`${where} is not a JSON value`];
  if (Object.getOwnPropertySymbols(value).length > 0) return [`${where} holds a symbol key`];
  const problems = [];
  for (const key of Object.keys(value)) {
    if (key === "__proto__") {
      problems.push(`${where} holds a reserved key`);
      continue;
    }
    const surrogate = surrogateProblem(key);
    if (surrogate !== void 0) problems.push(`${where} key ${surrogate}`);
    problems.push(...jsonProblems(value[key], `${where}.${key}`, depth + 1));
  }
  return problems;
}
function cloneJson(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => cloneJson(item));
  const record = value;
  const out = {};
  for (const key of Object.keys(record).sort()) out[key] = cloneJson(record[key]);
  return out;
}
function cloneObject(value) {
  if (value === void 0) return {};
  return cloneJson(value);
}
function jsonResult(value, what) {
  const problems = jsonProblems(value, what);
  if (problems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(problems), "Pass JSON values only.");
  return ok(cloneJson(value));
}
function scopeStringProblem(value, what) {
  if (typeof value !== "string") return `${what} must be a string`;
  if (value.length === 0) return `${what} must not be empty`;
  if (value.length > 200) return `${what} is over 200 characters`;
  if (/[\u0000-\u001f\u007f-\u009f]/.test(value)) return `${what} holds a control character`;
  const surrogate = surrogateProblem(value);
  if (surrogate !== void 0) return `${what} ${surrogate}`;
  return void 0;
}
function isIsoTime(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && Number.isFinite(Date.parse(value));
}
function authorityClock(host, _staleNow) {
  let raw;
  if (host?.now !== void 0) {
    try {
      raw = typeof host.now === "function" ? host.now() : void 0;
    } catch (error) {
      return { ok: false, failure: failureFromError(error) };
    }
  } else {
    raw = Date.now();
  }
  if (raw === void 0) return refuse("UNAVAILABLE", "the host has no valid clock", "Supply the authenticated host time.");
  const millis = raw instanceof Date ? raw.getTime() : raw;
  if (typeof millis !== "number" || !Number.isFinite(millis)) return refuse("UNAVAILABLE", "the host clock is not a valid time", "Supply the authenticated host time.");
  return ok(millis);
}
function snapshotJson(value, what) {
  try {
    const text = JSON.stringify(value);
    if (text === void 0) return refuse("SCHEMA_VIOLATION", `${what} is not a JSON value`, "Pass JSON values only.");
    return ok(JSON.parse(text));
  } catch {
    return refuse("SCHEMA_VIOLATION", `${what} cannot be snapshotted as JSON`, "Pass JSON values only.");
  }
}
function snapshotContext(context) {
  return {
    now: context.now instanceof Date ? new Date(context.now.getTime()) : context.now,
    timeZone: context.timeZone,
    ...context.me === void 0 ? {} : { me: context.me }
  };
}
function scopeKeyProblems(rule, index) {
  const where = `scope.keys[${index}]`;
  if (!isPlainObject(rule)) return [`${where} must be an object`];
  const allowed = /* @__PURE__ */ new Set(["key", "kind", "independent", "dynamic", "cardinality", "default", "describe"]);
  const problems = [];
  for (const key of Object.keys(rule)) if (!allowed.has(key)) problems.push(`${where}.${key} is not a scope key field`);
  if (typeof rule["key"] !== "string" || !SCOPE_KEY.test(rule["key"])) problems.push(`${where}.key must be a lowercase scope key such as channels`);
  if (rule["kind"] !== "set" && rule["kind"] !== "scalar" && rule["kind"] !== "opaque") problems.push(`${where}.kind must be set, scalar or opaque`);
  if (rule["kind"] !== "set" && rule["independent"] !== void 0 && rule["independent"] !== false) problems.push(`${where}.independent is only declared on a set key`);
  if (rule["independent"] !== void 0 && typeof rule["independent"] !== "boolean") problems.push(`${where}.independent must be a boolean`);
  if (rule["dynamic"] !== void 0 && typeof rule["dynamic"] !== "boolean") problems.push(`${where}.dynamic must be a boolean`);
  const describe = textProblem(rule["describe"], `${where}.describe`, 200);
  if (describe !== void 0) problems.push(describe);
  const cardinality = rule["cardinality"];
  if (cardinality !== void 0) {
    if (rule["kind"] === "scalar") problems.push(`${where}.cardinality is not supported on a scalar key`);
    if (!isPlainObject(cardinality)) problems.push(`${where}.cardinality must be an object`);
    else {
      for (const key of Object.keys(cardinality)) if (key !== "min" && key !== "max") problems.push(`${where}.cardinality.${key} is not a cardinality field`);
      for (const key of ["min", "max"]) {
        const value = cardinality[key];
        if (value !== void 0 && !(typeof value === "number" && Number.isSafeInteger(value) && value >= 1)) problems.push(`${where}.cardinality.${key} must be a positive integer within the safe range`);
      }
      if (typeof cardinality["min"] === "number" && typeof cardinality["max"] === "number" && cardinality["min"] > cardinality["max"]) {
        problems.push(`${where}.cardinality.min is greater than max`);
      }
    }
  }
  if (rule["default"] !== void 0) {
    const defaultValue = rule["default"];
    problems.push(...jsonProblems(defaultValue, `${where}.default`));
    const cardinalityValue = isPlainObject(cardinality) ? cardinality : void 0;
    const min = cardinalityValue !== void 0 && typeof cardinalityValue["min"] === "number" ? cardinalityValue["min"] : void 0;
    const max = cardinalityValue !== void 0 && typeof cardinalityValue["max"] === "number" ? cardinalityValue["max"] : void 0;
    if (rule["kind"] === "set") {
      if (!Array.isArray(defaultValue) || defaultValue.length === 0) problems.push(`${where}.default must be a non-empty list of strings for a set key`);
      else {
        const items = [];
        for (const [index2, item] of defaultValue.entries()) {
          const problem = scopeStringProblem(item, `${where}.default item`);
          if (problem !== void 0) problems.push(problem);
          else items.push(item);
        }
        const count = new Set(items).size;
        if (min !== void 0 && count < min) problems.push(`${where}.default has ${count} values, under the declared minimum ${min}`);
        if (max !== void 0 && count > max) problems.push(`${where}.default has ${count} values, over the declared maximum ${max}`);
      }
    } else if (rule["kind"] === "scalar") {
      if (!isScalar(defaultValue)) problems.push(`${where}.default must be a JSON scalar for a scalar key`);
      else if (typeof defaultValue === "string") {
        const problem = scopeStringProblem(defaultValue, `${where}.default`);
        if (problem !== void 0) problems.push(problem);
      }
    } else if (rule["kind"] === "opaque") {
      const empty = emptyValueProblem(defaultValue, `${where}.default`);
      if (empty !== void 0) problems.push(empty);
      if (cardinality !== void 0 && !Array.isArray(defaultValue)) problems.push(`${where}.default must be an array when an opaque key declares cardinality`);
      if (Array.isArray(defaultValue)) {
        if (min !== void 0 && defaultValue.length < min) problems.push(`${where}.default has ${defaultValue.length} values, under the declared minimum ${min}`);
        if (max !== void 0 && defaultValue.length > max) problems.push(`${where}.default has ${defaultValue.length} values, over the declared maximum ${max}`);
      }
    }
  }
  return problems;
}
function scopeProblems(scope) {
  if (scope === void 0) return [];
  if (!isPlainObject(scope)) return ["scope must be an object"];
  const problems = [];
  const allowed = /* @__PURE__ */ new Set(["keys", "describe", "suggest"]);
  for (const key of Object.keys(scope)) if (!allowed.has(key)) problems.push(`scope.${key} is not a scope field`);
  const describe = textProblem(scope["describe"], "scope.describe", 200);
  if (describe !== void 0) problems.push(describe);
  if (!Array.isArray(scope["keys"]) || scope["keys"].length === 0) problems.push("scope.keys must be a non-empty list");
  else {
    const seen = /* @__PURE__ */ new Set();
    for (const [index, rule] of scope["keys"].entries()) {
      problems.push(...scopeKeyProblems(rule, index));
      if (isPlainObject(rule) && typeof rule["key"] === "string") {
        if (seen.has(rule["key"])) problems.push(`scope.keys[${index}].key "${rule["key"]}" is declared twice`);
        seen.add(rule["key"]);
      }
    }
  }
  const suggest = scope["suggest"];
  if (suggest !== void 0) {
    if (!isPlainObject(suggest)) problems.push("scope.suggest must be an object");
    else {
      for (const key of Object.keys(suggest)) if (key !== "method" && key !== "operations") problems.push(`scope.suggest.${key} is not a suggest field`);
      if (typeof suggest["method"] !== "string" || !METHOD_NAME.test(suggest["method"])) problems.push("scope.suggest.method must be a declared method name");
      if (suggest["operations"] !== void 0) {
        if (!Array.isArray(suggest["operations"]) || suggest["operations"].length === 0) problems.push("scope.suggest.operations must be a non-empty list");
        else for (const operation of suggest["operations"]) if (typeof operation !== "string" || !OPERATION.test(operation)) problems.push("scope.suggest.operations must name provider operations");
      }
    }
  }
  return problems;
}
function paramProblems(name, param, scope) {
  const where = `params.${name}`;
  if (!isPlainObject(param)) return [`${where} must be an object`];
  const problems = [];
  const allowed = /* @__PURE__ */ new Set(["schema", "relative", "me", "required", "describe", "default", "binding"]);
  for (const key of Object.keys(param)) if (!allowed.has(key)) problems.push(`${where}.${key} is not a param field`);
  if (!isPlainObject(param["schema"])) problems.push(`${where}.schema must be a JSON Schema object`);
  for (const key of ["relative", "me"]) if (param[key] !== void 0 && typeof param[key] !== "boolean") problems.push(`${where}.${key} must be a boolean`);
  if (param["required"] !== void 0) {
    if (typeof param["required"] === "boolean") {
    } else if (!Array.isArray(param["required"]) || param["required"].some((item) => typeof item !== "string")) {
      problems.push(`${where}.required must be a boolean or a list of strings`);
    }
  }
  if (param["describe"] !== void 0) {
    const describe = textProblem(param["describe"], `${where}.describe`, 200);
    if (describe !== void 0) problems.push(describe);
  }
  if (param["default"] !== void 0) {
    problems.push(...jsonProblems(param["default"], `${where}.default`));
    if (param["me"] === true && param["default"] !== ME) {
      problems.push(`${where}.default for a me: true param must be "${ME}" so it maps to the trusted signed-in owner`);
    }
  }
  if (RESERVED_PARAMS.has(name)) problems.push(`${where} may not replace the ${name} read input`);
  const binding = param["binding"];
  if (!isPlainObject(binding)) {
    problems.push(`${where}.binding must be declared`);
    return problems;
  }
  const bindingKeys = (allowed2) => {
    for (const key of Object.keys(binding)) {
      if (!allowed2.has(key)) problems.push(`${where}.binding.${key} is not a ${String(binding["kind"])} binding field`);
    }
  };
  if (binding["kind"] === "scope") {
    bindingKeys(/* @__PURE__ */ new Set(["kind", "key"]));
    if (typeof binding["key"] !== "string" || !isPlainObject(scope) || !Array.isArray(scope["keys"]) || !scope["keys"].some((rule) => isPlainObject(rule) && rule["key"] === binding["key"])) {
      problems.push(`${where}.binding.key must name a declared scope key`);
    }
  } else if (binding["kind"] === "trusted") {
    bindingKeys(/* @__PURE__ */ new Set(["kind"]));
    if (param["relative"] !== true && param["me"] !== true) problems.push(`${where}.binding kind trusted requires relative: true or me: true`);
  } else if (binding["kind"] === "authority") {
    bindingKeys(/* @__PURE__ */ new Set(["kind", "capability"]));
    const capability = textProblem(binding["capability"], `${where}.binding.capability`, 100);
    if (capability !== void 0) problems.push(capability);
  } else {
    problems.push(`${where}.binding.kind must be scope, trusted or authority`);
  }
  if ((binding["kind"] === "scope" || binding["kind"] === "authority") && (param["relative"] === true || param["me"] === true)) {
    problems.push(`${where}.binding conflicts with relative/me; a relative or $me param uses the trusted binding`);
  }
  return problems;
}
function sourcePolicyProblems(source) {
  if (!isPlainObject(source)) return ["source must be an object"];
  const problems = [];
  if (typeof source["id"] !== "string" || !SOURCE_ID.test(source["id"])) problems.push("source.id must be a dotted lowercase id");
  if (source["kind"] !== "events" && source["kind"] !== "snapshot") problems.push("source.kind must be events or snapshot");
  if (typeof source["method"] !== "string" || !METHOD_NAME.test(source["method"])) problems.push("source.method must be a declared method name");
  if (source["private"] !== true && source["private"] !== false) problems.push("source.private must be true or false in v2");
  const category = textProblem(source["category"], "source.category", 64);
  if (category !== void 0) problems.push(category);
  if (!Array.isArray(source["operations"]) || source["operations"].length === 0) problems.push("source.operations must be a non-empty list in v2");
  else {
    const seen = /* @__PURE__ */ new Set();
    for (const operation of source["operations"]) {
      if (typeof operation !== "string" || !OPERATION.test(operation)) problems.push("source.operations must name provider operations");
      else if (seen.has(operation)) problems.push(`source.operations repeats ${operation}`);
      seen.add(operation);
    }
  }
  problems.push(...costProblems(source["cost"], "source.cost"));
  if (source["maxBytes"] !== void 0 && !(typeof source["maxBytes"] === "number" && Number.isInteger(source["maxBytes"]) && source["maxBytes"] >= 1 && source["maxBytes"] <= MAX_BYTES_LIMIT)) {
    problems.push(`source.maxBytes must be an integer from 1 to ${MAX_BYTES_LIMIT}`);
  }
  if (source["input"] !== void 0) {
    if (!isPlainObject(source["input"])) problems.push("source.input must be an object");
    else {
      problems.push(...jsonProblems(source["input"], "source.input"));
      for (const key of Object.keys(source["input"])) {
        if (RESERVED_PARAMS.has(key)) problems.push(`source.input.${key} may not replace the ${key} read input`);
      }
    }
  }
  const scope = source["scope"];
  problems.push(...scopeProblems(scope));
  const scopeKeys = isPlainObject(scope) && Array.isArray(scope["keys"]) ? scope["keys"] : [];
  const params = source["params"];
  if (params !== void 0) {
    if (source["kind"] === "events") problems.push("an events source declares no params");
    else if (!isPlainObject(params)) problems.push("source.params must be an object");
    else {
      for (const [name, param] of Object.entries(params)) {
        if (name.length === 0) problems.push("source.params has an empty param name");
        problems.push(...paramProblems(name, param, scope));
        if (isPlainObject(source["input"]) && Object.hasOwn(source["input"], name)) problems.push(`params.${name} may not replace the source fixed input`);
      }
    }
  }
  if (source["details"] !== void 0) {
    if (source["kind"] !== "events") problems.push("only an events source has details");
    else if (!Array.isArray(source["details"])) problems.push("source.details must be a list");
    else {
      const seen = /* @__PURE__ */ new Set();
      for (const [index, detail] of source["details"].entries()) {
        if (!isPlainObject(detail) || typeof detail["id"] !== "string" || typeof detail["method"] !== "string") problems.push(`source.details[${index}] must declare id and method`);
        else {
          if (seen.has(detail["id"])) problems.push(`source.details[${index}].id is declared twice`);
          seen.add(detail["id"]);
          if (!METHOD_NAME.test(detail["method"])) problems.push(`source.details[${index}].method must be a method name`);
        }
      }
    }
  }
  if (source["signals"] !== void 0 && (!Array.isArray(source["signals"]) || source["signals"].some((signal) => typeof signal !== "string" || signal === ""))) {
    problems.push("source.signals must be a list of signal names");
  }
  if (source["reads"] !== void 0 && typeof source["reads"] !== "string") problems.push("source.reads must be a string");
  if (source["output"] !== void 0 && typeof source["output"] !== "string") problems.push("source.output must be a string");
  if (source["thumbnails"] !== void 0 && source["thumbnails"] !== true) problems.push("source.thumbnails must be true when declared");
  for (const [index, rule] of scopeKeys.entries()) if (!isPlainObject(rule)) problems.push(`scope.keys[${index}] must be a key descriptor`);
  return problems;
}
function scopeRuleOf(scope, key) {
  return scope?.keys.find((rule) => rule.key === key);
}
function normalizeSetValue(rule, value, where) {
  if (!Array.isArray(value)) return refuse("SCHEMA_VIOLATION", `${where} must be a non-empty list of strings`, "Pass a list of exact values for this set.");
  if (value.length === 0) return refuse("SCHEMA_VIOLATION", `${where} must not be empty`, "Pass at least one value, or omit the whole selection to inherit the grant.");
  const items = [];
  for (const item of value) {
    const problem = scopeStringProblem(item, `${where} item`);
    if (problem !== void 0) return refuse("SCHEMA_VIOLATION", problem, "Pass exact non-empty strings.");
    items.push(item);
  }
  const normalized = [...new Set(items)].sort();
  const min = rule.cardinality?.min;
  const max = rule.cardinality?.max;
  if (min !== void 0 && normalized.length < min) return refuse("SCHEMA_VIOLATION", `${where} has ${normalized.length} values, under the declared minimum ${min}`, "Pass between the declared cardinality bounds.");
  if (max !== void 0 && normalized.length > max) return refuse("SCHEMA_VIOLATION", `${where} has ${normalized.length} values, over the declared maximum ${max}`, "Pass between the declared cardinality bounds.");
  return ok(normalized);
}
function emptyValueProblem(value, where) {
  if (typeof value === "string") return value.length === 0 ? `${where} must not be empty` : void 0;
  if (Array.isArray(value)) {
    if (value.length === 0) return `${where} must not be empty`;
    for (let index = 0; index < value.length; index += 1) {
      const problem = emptyValueProblem(value[index], `${where}[${index}]`);
      if (problem !== void 0) return problem;
    }
    return void 0;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (keys.length === 0) return `${where} must not be empty`;
    for (const key of keys) {
      const problem = emptyValueProblem(value[key], `${where}.${key}`);
      if (problem !== void 0) return problem;
    }
  }
  return void 0;
}
function normalizeScopeValue(rule, value, where) {
  if (rule.kind === "set") return normalizeSetValue(rule, value, where);
  if (rule.kind === "scalar") {
    if (rule.cardinality !== void 0) return refuse("SCHEMA_VIOLATION", `${where} does not support cardinality on a scalar key`, "Declare cardinality only on a set or array restriction.");
    if (!isScalar(value)) return refuse("SCHEMA_VIOLATION", `${where} must be a JSON scalar`, "Preserve the scalar type the source declares.");
    if (typeof value === "string") {
      const problem = scopeStringProblem(value, where);
      if (problem !== void 0) return refuse("SCHEMA_VIOLATION", problem, "Pass a non-empty well-formed scalar string of at most 200 characters without controls.");
    }
    return ok(value);
  }
  const checked = jsonResult(value, where);
  if (!checked.ok) return checked;
  const empty = emptyValueProblem(checked.value, where);
  if (empty !== void 0) return refuse("SCHEMA_VIOLATION", empty, "Pass a non-empty opaque restriction, or omit the selection to inherit the grant.");
  if (rule.cardinality !== void 0 && !Array.isArray(checked.value)) {
    return refuse("SCHEMA_VIOLATION", `${where} must be an array because its scope key declares cardinality`, "Pass an array restriction, or omit the selection to inherit the grant.");
  }
  if (Array.isArray(checked.value)) {
    const min = rule.cardinality?.min;
    const max = rule.cardinality?.max;
    if (min !== void 0 && checked.value.length < min) return refuse("SCHEMA_VIOLATION", `${where} has ${checked.value.length} values, under the declared minimum ${min}`, "Pass between the declared cardinality bounds.");
    if (max !== void 0 && checked.value.length > max) return refuse("SCHEMA_VIOLATION", `${where} has ${checked.value.length} values, over the declared maximum ${max}`, "Pass between the declared cardinality bounds.");
  }
  return ok(checked.value);
}
function selectionShape(raw) {
  if (raw === void 0) return ok(void 0);
  if (!isPlainObject(raw)) return refuse("SCHEMA_VIOLATION", 'selection must be { kind: "whole" } or { kind: "restricted", values }', "Omit the selection to inherit the grant, or pass a discriminated selection.");
  if (raw["kind"] === "whole") {
    if (Object.keys(raw).some((key) => key !== "kind")) return refuse("SCHEMA_VIOLATION", "a whole selection carries no other fields", 'Pass { kind: "whole" }.');
    return ok({ kind: "whole" });
  }
  if (raw["kind"] === "restricted") {
    if (Object.keys(raw).some((key) => key !== "kind" && key !== "values")) return refuse("SCHEMA_VIOLATION", "a restricted selection carries only kind and values", 'Pass { kind: "restricted", values }.');
    if (!isPlainObject(raw["values"])) return refuse("SCHEMA_VIOLATION", "a restricted selection must carry a values object", "Pass the declared restrictions.");
    if (Object.keys(raw["values"]).length === 0) return refuse("SCHEMA_VIOLATION", "an explicit restricted selection must not be empty", "Omit the selection to inherit the grant.");
    return ok({ kind: "restricted", values: raw["values"] });
  }
  return refuse("SCHEMA_VIOLATION", "selection must declare kind whole or restricted", "Omit the selection to inherit the grant, or pass a discriminated selection.");
}
function canonicalGrantSelection(scope, raw) {
  const shape = selectionShape(raw);
  if (!shape.ok) return shape;
  if (shape.value === void 0) return refuse("SCHEMA_VIOLATION", "the grant selection must be declared", "Persist a whole or restricted grant selection.");
  if (shape.value.kind === "whole") {
    return ok({ kind: "whole" });
  }
  if (scope === void 0) return refuse("PERMISSION_DENIED", "the source declares no scope descriptor, so only whole-source consent is possible", "Ask the person for whole-source consent, or update the source declaration.");
  const problems = scopeProblems(scope);
  if (problems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(problems), "Fix the source scope declaration.");
  const values = shape.value.values;
  const keys = Object.keys(values);
  if (keys.length === 0) return refuse("SCHEMA_VIOLATION", "an explicit restricted selection must not be empty", "Pass the declared restrictions.");
  const declared = new Set(scope.keys.map((rule) => rule.key));
  const out = {};
  for (const key of keys) {
    if (!declared.has(key)) return refuse("SCHEMA_VIOLATION", `selection key ${key} is not declared by the source`, "Pass only declared scope keys.");
  }
  for (const rule of [...scope.keys].sort((a, b) => keyOrder(a.key, b.key))) {
    if (!Object.hasOwn(values, rule.key)) return refuse("PERMISSION_DENIED", `restricted selection is missing the declared key ${rule.key}`, "Confirm every restriction the source declares.");
    const normalized = normalizeScopeValue(rule, values[rule.key], `selection.${rule.key}`);
    if (!normalized.ok) return normalized;
    out[rule.key] = normalized.value;
  }
  return ok({ kind: "restricted", values: out });
}
function sameJson(left, right) {
  return canonicalJson(left) === canonicalJson(right);
}
function resolveSelection(scope, grant, requested) {
  if (scope !== void 0) {
    const scopeIssue = scopeProblems(scope);
    if (scopeIssue.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(scopeIssue), "Fix the source scope declaration.");
  }
  const grantSelection = canonicalGrantSelection(scope, grant);
  if (!grantSelection.ok) return grantSelection;
  if (requested === void 0) return ok(grantSelection.value);
  const requestShape = selectionShape(requested);
  if (!requestShape.ok) return requestShape;
  const request = requestShape.value;
  if (request.kind === "whole") {
    if (grantSelection.value.kind === "whole") return ok({ kind: "whole" });
    return refuse("PERMISSION_DENIED", "the grant is restricted, so an explicit whole selection asks for more than the person granted", "Read within the granted restriction, or ask the person to widen it.");
  }
  if (grantSelection.value.kind === "whole") {
    if (scope === void 0) return refuse("PERMISSION_DENIED", "the source declares no filters and the grant is whole-source", "Pass no selection for the whole source.");
    return refuse("PERMISSION_DENIED", "the grant is whole-source, so a restricted request has no matching restriction to compare", "Omit the selection to inherit the whole-source grant.");
  }
  const granted = grantSelection.value.values;
  const requestedValues = request.values;
  if (scope === void 0) return refuse("PERMISSION_DENIED", "the source declares no filters", "Pass no selection for the whole source.");
  const ruleMap = new Map(scope.keys.map((rule) => [rule.key, rule]));
  for (const key of Object.keys(requestedValues)) {
    if (!ruleMap.has(key)) return refuse("SCHEMA_VIOLATION", `selection key ${key} is not declared by the source`, "Pass only declared scope keys.");
    if (!Object.hasOwn(granted, key)) return refuse("SCHEMA_VIOLATION", `selection key ${key} is not in the grant`, "Pass only granted scope keys.");
  }
  for (const key of Object.keys(granted)) {
    if (!Object.hasOwn(requestedValues, key)) return refuse("PERMISSION_DENIED", `the read dropped the granted restriction ${key}`, "Keep every restriction or omit the selection to inherit the grant.");
  }
  const out = {};
  for (const rule of [...scope.keys].sort((a, b) => keyOrder(a.key, b.key))) {
    const normalized = normalizeScopeValue(rule, requestedValues[rule.key], `selection.${rule.key}`);
    if (!normalized.ok) return normalized;
    const grantValue = granted[rule.key];
    if (rule.kind === "set") {
      const asked = normalized.value;
      const held = grantValue;
      if (rule.dynamic === true || rule.independent !== true) {
        if (!sameJson(asked, held)) {
          return refuse("PERMISSION_DENIED", `selection.${rule.key} must equal the granted value${rule.dynamic === true ? " because its membership is dynamic" : ""}`, "Use the exact granted values, or ask the person to widen the grant.");
        }
      } else if (asked.some((value) => !held.includes(value))) {
        return refuse("PERMISSION_DENIED", `selection.${rule.key} asks for a value outside the grant`, "Read only within the granted set, or ask the person to widen it.");
      }
    } else if (!sameJson(normalized.value, grantValue)) {
      return refuse("PERMISSION_DENIED", `selection.${rule.key} does not equal the granted filter`, "Use the exact granted query or ordering value.");
    }
    out[rule.key] = normalized.value;
  }
  return ok({ kind: "restricted", values: out });
}
function canonicalSelectionJson(selection) {
  return canonicalJson(selection);
}
function selectionDigest(selection) {
  return `sha256:${createHash("sha256").update(canonicalSelectionJson(selection), "utf8").digest("hex")}`;
}
function authorizeParamValue(rule, selectionValue, value, where) {
  const normalized = normalizeScopeValue(rule, value, where);
  if (!normalized.ok) return normalized;
  if (rule.kind === "set") {
    const asked = normalized.value;
    const held = selectionValue;
    if (rule.dynamic === true || rule.independent !== true) {
      if (!sameJson(asked, held)) return refuse("PERMISSION_DENIED", `${where} must equal the granted restriction for ${rule.key}`, "Use the exact granted values.");
    } else if (asked.some((item) => !held.includes(item))) {
      return refuse("PERMISSION_DENIED", `${where} asks for a value outside the granted restriction for ${rule.key}`, "Use only granted values.");
    }
  } else if (!sameJson(normalized.value, selectionValue)) {
    return refuse("PERMISSION_DENIED", `${where} does not equal the granted filter for ${rule.key}`, "Use the exact granted query or ordering value.");
  }
  return normalized;
}
function resolveParamValues(source, requested, context) {
  const sourceProblems = sourcePolicyProblems(source);
  if (sourceProblems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(sourceProblems), "Fix the source declaration.");
  if (source.kind === "events") {
    if (requested !== void 0) return refuse("SCHEMA_VIOLATION", "params are for a snapshot source", "Pass cursor, since, limit and thumbnails to an events source.");
    return ok({});
  }
  const declared = source.params ?? {};
  const specs = {};
  for (const [name, param] of Object.entries(declared)) {
    specs[name] = {
      ...param.schema,
      ...param.relative === void 0 ? {} : { relative: param.relative },
      ...param.me === void 0 ? {} : { me: param.me },
      ...param.required === void 0 ? {} : { required: param.required },
      ...param.describe === void 0 ? {} : { describe: param.describe }
    };
  }
  let effective = requested;
  if (requested === void 0 || isPlainObject(requested)) {
    const base = requested === void 0 ? {} : { ...requested };
    let added = false;
    for (const [name, param] of Object.entries(declared)) {
      if (!Object.hasOwn(base, name) && param.default !== void 0) {
        base[name] = param.default;
        added = true;
      }
    }
    if (requested === void 0 && !added) effective = void 0;
    else effective = base;
  }
  const resolved = resolveParams(specs, effective, context);
  if (!resolved.ok) return refuse("SCHEMA_VIOLATION", resolved.problems.join("; "), "Pass only the params the source declares, each matching its schema.");
  const values = { ...resolved.value };
  for (const [name, param] of Object.entries(declared)) {
    if (param.binding.kind === "scope" && Object.hasOwn(values, name)) {
      const rule = scopeRuleOf(source.scope, param.binding.key);
      if (rule === void 0) return refuse("SCHEMA_VIOLATION", `params.${name} names undeclared scope key ${param.binding.key}`, "Fix the source declaration.");
      const normalized = normalizeScopeValue(rule, values[name], `params.${name}`);
      if (!normalized.ok) return normalized;
      values[name] = normalized.value;
    }
  }
  let exact = values;
  if (Object.keys(values).length > 0) {
    const canonical = resolveParams(specs, values, context);
    if (!canonical.ok) return refuse("SCHEMA_VIOLATION", canonical.problems.join("; "), "Pass only the params the source declares, each matching its schema.");
    exact = canonical.value;
  }
  const out = {};
  for (const key of Object.keys(exact).sort(keyOrder)) {
    const checked = jsonResult(exact[key], `params.${key}`);
    if (!checked.ok) return checked;
    const empty = emptyValueProblem(checked.value, `params.${key}`);
    if (empty !== void 0) return refuse("SCHEMA_VIOLATION", empty, "Pass a non-empty param value, or omit the optional param.");
    out[key] = checked.value;
  }
  return ok(out);
}
function checkParamBindings(source, selection, values, authorities, authorisedParams) {
  if (!isPlainObject(authorisedParams)) {
    return refuse("PERMISSION_DENIED", "the host param authorisations must be an object", "Resolve current host param authorisations.");
  }
  const declared = source.params ?? {};
  const out = { ...values };
  for (const [name, param] of Object.entries(declared)) {
    const binding = param.binding;
    if (binding.kind === "scope") {
      if (selection.kind !== "restricted") {
        return refuse("PERMISSION_DENIED", `params.${name} is bound to scope key ${binding.key}, which needs a restricted grant`, "Ask the person for a restricted grant for this filter.");
      }
      const rule = scopeRuleOf(source.scope, binding.key);
      if (rule === void 0) return refuse("SCHEMA_VIOLATION", `params.${name} names undeclared scope key ${binding.key}`, "Fix the source declaration.");
      if (!Object.hasOwn(selection.values, binding.key)) return refuse("PERMISSION_DENIED", `params.${name} needs the granted restriction ${binding.key}`, "Read within the granted restriction.");
      if (!Object.hasOwn(values, name)) return refuse("PERMISSION_DENIED", `params.${name} is a restricted filter and must be supplied`, "Pass the granted value for this parameter.");
      const checked = authorizeParamValue(rule, selection.values[binding.key], values[name], `params.${name}`);
      if (!checked.ok) return checked;
      out[name] = checked.value;
    } else if (binding.kind === "authority") {
      if (!Object.hasOwn(values, name)) continue;
      if (!authorities.includes(binding.capability)) {
        return refuse("PERMISSION_DENIED", `params.${name} needs the host-verified capability ${binding.capability}`, "Ask the host for the separately authorised capability.");
      }
      if (!Object.hasOwn(authorisedParams, name)) {
        return refuse("PERMISSION_DENIED", `params.${name} needs explicit host authorisation for its exact value`, "Ask the host to authorise this exact parameter value.");
      }
      if (!sameJson(authorisedParams[name], values[name])) {
        return refuse("PERMISSION_DENIED", `params.${name} does not match the host-verified authorisation for its exact value`, "Ask the host to authorise this exact parameter value.");
      }
    }
  }
  return ok(out);
}
function resolveReadPolicyParams(source, selection, requested, context, authorities = [], authorisedParams = {}) {
  const values = resolveParamValues(source, requested, context);
  if (!values.ok) return values;
  if (source.kind === "events") return ok({});
  return checkParamBindings(source, selection, values.value, authorities, authorisedParams);
}
function validateDestination(destination, source) {
  if (!isPlainObject(destination)) return refuse("PERMISSION_DENIED", "the host returned no authenticated destination", "Choose a destination the host can authenticate.");
  const id = textProblem(destination["id"], "destination.id", 200);
  if (id !== void 0) return refuse("PERMISSION_DENIED", id, "Choose a known destination.");
  if (destination["kind"] !== "personal" && destination["kind"] !== "shared" && destination["kind"] !== "unknown") {
    return refuse("PERMISSION_DENIED", "the destination kind is not personal, shared or unknown", "Choose a known destination.");
  }
  if (typeof destination["authorized"] !== "boolean") return refuse("PERMISSION_DENIED", "the destination has no authenticated authorization", "Choose an authorised destination.");
  let audiences;
  if (destination["audiences"] !== void 0) {
    if (!Array.isArray(destination["audiences"])) return refuse("PERMISSION_DENIED", "the destination audiences are not a list", "Choose a destination with verified audience authority.");
    const list = [];
    for (const value of destination["audiences"]) {
      const problem = scopeStringProblem(value, "destination audience");
      if (problem !== void 0) return refuse("PERMISSION_DENIED", problem, "Choose a destination with verified audience authority.");
      if (!list.includes(value)) list.push(value);
    }
    audiences = list.sort();
  }
  const normalized = {
    id: destination["id"],
    kind: destination["kind"],
    authorized: destination["authorized"],
    ...audiences === void 0 ? {} : { audiences }
  };
  if (normalized.kind === "unknown") return refuse("PERMISSION_DENIED", "the destination is unknown", "Choose a personal destination or an authorised shared destination.");
  if (!normalized.authorized) return refuse("PERMISSION_DENIED", "the destination is not authorised for this principal", "Choose a destination the host authorises.");
  if (normalized.kind === "shared") {
    if (sourceIsPersonal(source)) {
      return refuse("PERMISSION_DENIED", "a shared destination requires an explicit non-personal source classification", "Keep personal or unclassified data in a personal destination.");
    }
    if (normalized.audiences === void 0 || normalized.audiences.length === 0) {
      return refuse("PERMISSION_DENIED", "a shared destination requires host-verified audience authority", "Ask the host for an applicable audience grant, or use a personal destination.");
    }
  }
  return ok(normalized);
}
var UNMEASURED_NEXT = UNMEASURED_USAGE_NEXT;
var OVER_BOUND_NEXT = OVER_BOUND_USAGE_NEXT;
function normalizeCostAuthority(source, raw) {
  if (source.cost.class === "free") return ok(void 0);
  if (!isPlainObject(raw)) {
    return refuse("BUDGET_EXCEEDED", "the paid source has no authenticated host-authorised cost bound and ceiling", "Have the host authorise a finite bound convertible to USD within its current ceiling before reading.");
  }
  if (Object.keys(raw).some((key) => key !== "bound" && key !== "ceiling") || !Object.hasOwn(raw, "bound") || !Object.hasOwn(raw, "ceiling")) {
    return refuse("BUDGET_EXCEEDED", "the host cost authority must state exactly a bound and a ceiling", "Have the host resolve the current bound and ceiling for this paid read.");
  }
  const bound = amountMicros(raw["bound"], source.cost, "authority.cost.bound");
  if (!bound.ok) return refuse("BUDGET_EXCEEDED", bound.problem, "Have the host authorise a finite bound convertible to exact USD micros before reading.");
  const ceiling = amountMicros(raw["ceiling"], source.cost, "authority.cost.ceiling");
  if (!ceiling.ok) return refuse("BUDGET_EXCEEDED", ceiling.problem, "Have the host resolve a finite current ceiling convertible to exact USD micros before reading.");
  if (bound.micros <= 0) {
    return refuse("BUDGET_EXCEEDED", "the authorised cost bound must be positive for a paid source", "Have the host authorise a positive finite bound for this paid read.");
  }
  if (bound.micros > ceiling.micros) {
    return refuse("BUDGET_EXCEEDED", `the authorised cost bound ${bound.micros} micros exceeds the current ceiling ${ceiling.micros} micros`, "Lower the authorised bound, raise the current ceiling, or do not read.");
  }
  return ok({ bound: { usd_micros: bound.micros }, ceiling: { usd_micros: ceiling.micros } });
}
function normalizeAuthenticatedUsage(raw, invocationId, costAuthority, source) {
  if (!isPlainObject(raw)) {
    return refuse("SCHEMA_VIOLATION", "the host returned no authenticated measured usage for this exact invocation", UNMEASURED_NEXT);
  }
  const keys = Object.keys(raw);
  if (keys.length !== 2 || !Object.hasOwn(raw, "invocationId") || !Object.hasOwn(raw, "usd_micros")) {
    return refuse("SCHEMA_VIOLATION", "host measured usage must state exactly invocationId and usd_micros", UNMEASURED_NEXT);
  }
  const idProblem = textProblem(raw["invocationId"], "authority.usage.invocationId", 320);
  if (idProblem !== void 0) return refuse("SCHEMA_VIOLATION", idProblem, UNMEASURED_NEXT);
  if (raw["invocationId"] !== invocationId) {
    return refuse("SCHEMA_VIOLATION", "the host authenticated measured usage for another invocation", UNMEASURED_NEXT);
  }
  const micros = raw["usd_micros"];
  if (!(typeof micros === "number" && Number.isSafeInteger(micros) && micros >= 0)) {
    return refuse("SCHEMA_VIOLATION", "host measured usage usd_micros must be a non-negative safe integer", UNMEASURED_NEXT);
  }
  const bound = amountMicros(costAuthority.bound, source.cost, "authority.cost.bound");
  if (!bound.ok) return refuse("BUDGET_EXCEEDED", bound.problem, "Have the host resolve an exact authorised bound and ceiling before reading.");
  const ceiling = amountMicros(costAuthority.ceiling, source.cost, "authority.cost.ceiling");
  if (!ceiling.ok) return refuse("BUDGET_EXCEEDED", ceiling.problem, "Have the host resolve an exact authorised bound and ceiling before reading.");
  if (micros > bound.micros) {
    return refuse("BUDGET_EXCEEDED", `the host-verified measured usage ${micros} micros exceeds the authorised bound ${bound.micros} micros`, OVER_BOUND_NEXT);
  }
  if (micros > ceiling.micros) {
    return refuse("BUDGET_EXCEEDED", `the host-verified measured usage ${micros} micros exceeds the current ceiling ${ceiling.micros} micros`, OVER_BOUND_NEXT);
  }
  return ok({ invocationId, usd_micros: micros });
}
function verifyReadUsage(planInput, usage) {
  if (!isPlainObject(planInput)) return refuse("SCHEMA_VIOLATION", "the read usage check needs a read policy plan", "Preflight the read with current host authority.");
  const source = planInput.source;
  const sourceIssues = sourcePolicyProblems(source);
  if (sourceIssues.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(sourceIssues), "Fix the source declaration before checking usage.");
  const checkedSource = source;
  if (checkedSource.cost.class === "free") return ok({ usd_micros: 0 });
  const rawCost = planInput.cost;
  if (!isPlainObject(rawCost) || Object.keys(rawCost).some((key) => key !== "bound" && key !== "ceiling")) {
    return refuse("BUDGET_EXCEEDED", "the paid read plan has no enforceable cost bound and ceiling", "Preflight the read with a current host-authorised bound and current ceiling.");
  }
  const bound = amountMicros(rawCost["bound"], checkedSource.cost, "plan.cost.bound");
  if (!bound.ok) return refuse("BUDGET_EXCEEDED", bound.problem, "Preflight the read with a host-authorised bound convertible to exact USD micros.");
  const ceiling = amountMicros(rawCost["ceiling"], checkedSource.cost, "plan.cost.ceiling");
  if (!ceiling.ok) return refuse("BUDGET_EXCEEDED", ceiling.problem, "Preflight the read with a current ceiling convertible to exact USD micros.");
  if (bound.micros <= 0) return refuse("BUDGET_EXCEEDED", "the paid read plan has no positive authorised cost bound", "Preflight the read with a positive host-authorised bound.");
  if (bound.micros > ceiling.micros) {
    return refuse("BUDGET_EXCEEDED", "the paid read plan's authorised bound exceeds its current ceiling", "Preflight the read with a bound within the current ceiling.");
  }
  const invocationId = planInput.invocationId;
  if (typeof invocationId !== "string" || invocationId.length === 0 || invocationId.length > 320) {
    return refuse("SCHEMA_VIOLATION", "the paid read plan has no exact invocation id", "Preflight the read with current host authority.");
  }
  if (!isPlainObject(usage) || Object.keys(usage).length !== 2 || !Object.hasOwn(usage, "invocationId") || !Object.hasOwn(usage, "usd_micros")) {
    return refuse("SCHEMA_VIOLATION", "measured usage must be host-authenticated { invocationId, usd_micros } evidence, not self-reported cost JSON", UNMEASURED_NEXT);
  }
  const idProblem = textProblem(usage["invocationId"], "usage.invocationId", 320);
  if (idProblem !== void 0) return refuse("SCHEMA_VIOLATION", idProblem, UNMEASURED_NEXT);
  if (usage["invocationId"] !== invocationId) {
    return refuse("SCHEMA_VIOLATION", "the host authenticated measured usage for another invocation", UNMEASURED_NEXT);
  }
  const micros = usage["usd_micros"];
  if (!(typeof micros === "number" && Number.isSafeInteger(micros) && micros >= 0)) {
    return refuse("SCHEMA_VIOLATION", "measured usage usd_micros must be a non-negative safe integer", UNMEASURED_NEXT);
  }
  if (micros > bound.micros) {
    return refuse("BUDGET_EXCEEDED", `the host-verified measured usage ${micros} micros exceeds the authorised bound ${bound.micros} micros`, OVER_BOUND_NEXT);
  }
  if (micros > ceiling.micros) {
    return refuse("BUDGET_EXCEEDED", `the host-verified measured usage ${micros} micros exceeds the current ceiling ${ceiling.micros} micros`, OVER_BOUND_NEXT);
  }
  return ok({ usd_micros: micros });
}
function checkAuthorityEvidence(source, query, evidence, now) {
  const sourceProblems = sourcePolicyProblems(source);
  if (sourceProblems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(sourceProblems), "Fix the source declaration.");
  const postDispatchPaid = source.cost.class !== "free" && query.usageInvocationId !== void 0;
  const wrap = (value) => postDispatchPaid && !value.ok ? { ok: false, failure: noRetryPaidFailure(value.failure) } : value;
  const reject = (code, what, next) => wrap({ ok: false, failure: failure(code, what, next) });
  const millis = now instanceof Date ? now.getTime() : now;
  if (typeof millis !== "number" || !Number.isFinite(millis)) return reject("UNAVAILABLE", "the authority check has no valid time", "Supply the authenticated host time.");
  if (!isPlainObject(evidence)) return reject("PERMISSION_DENIED", "the host returned no verified read authority", "Enable current host read authority for this route.");
  for (const field of ["principal", "consumer", "tenant", "bindingId", "plugin", "package", "version", "source", "account", "grantId"]) {
    const problem = textProblem(evidence[field], `authority.${field}`, 320);
    if (problem !== void 0) return reject("PERMISSION_DENIED", problem, "Resolve current host read authority.");
  }
  for (const field of ["manifestHash", "consentHash", "packageHash"]) {
    const problem = hashProblem(evidence[field], `authority.${field}`);
    if (problem !== void 0) return reject("PERMISSION_DENIED", problem, "Resolve current host read authority.");
  }
  const revision = evidence["grantRevision"];
  if (!(typeof revision === "number" && Number.isSafeInteger(revision) && revision >= 0)) {
    return reject("PERMISSION_DENIED", "authority.grantRevision must be a non-negative integer within the safe range", "Resolve current host read authority.");
  }
  if (evidence["credentialId"] !== void 0) {
    const problem = textProblem(evidence["credentialId"], "authority.credentialId", 320);
    if (problem !== void 0) return reject("PERMISSION_DENIED", problem, "Resolve current host credential binding.");
  }
  if (evidence["ownerId"] !== void 0) {
    const problem = textProblem(evidence["ownerId"], "authority.ownerId", 320);
    if (problem !== void 0) return reject("PERMISSION_DENIED", problem, "Resolve current host owner binding.");
  }
  let identity;
  if (evidence["identity"] !== void 0) {
    if (!isPlainObject(evidence["identity"])) return reject("PERMISSION_DENIED", "authority.identity must be an issuer and subject pair", "Resolve current host identity evidence.");
    const issuer = textProblem(evidence["identity"]["issuer"], "authority.identity.issuer", 512);
    const subject = textProblem(evidence["identity"]["subject"], "authority.identity.subject", 1024);
    if (issuer !== void 0 || subject !== void 0) {
      return reject("PERMISSION_DENIED", issuer ?? subject ?? "authority.identity is incomplete", "Resolve both verified issuer and subject, or neither.");
    }
    identity = { issuer: evidence["identity"]["issuer"], subject: evidence["identity"]["subject"] };
  }
  if (evidence["revoked"] === true) return reject("PERMISSION_DENIED", "the grant has been revoked", "Ask the person to grant the source again.");
  if (evidence["disabled"] === true) return reject("SOURCE_DISABLED", "the source is turned off for this consumer", "Turn the source on again to read it.");
  if (evidence["expiresAt"] !== void 0) {
    if (!isIsoTime(evidence["expiresAt"])) return reject("PERMISSION_DENIED", "authority.expiresAt is not an ISO date-time", "Resolve current host read authority.");
    if (Date.parse(evidence["expiresAt"]) <= millis) return reject("PERMISSION_DENIED", "the grant has expired", "Ask the person to grant the source again.");
  }
  const destination = validateDestination(evidence["destination"], source);
  if (!destination.ok) return wrap(destination);
  const selection = canonicalGrantSelection(source.scope, evidence["selection"]);
  if (!selection.ok) return wrap(selection);
  let feedParameters;
  if (evidence["feedParameters"] !== void 0) {
    if (!isPlainObject(evidence["feedParameters"])) return reject("PERMISSION_DENIED", "authority.feedParameters must be an object", "Resolve current host feed binding.");
    const checked = jsonResult(evidence["feedParameters"], "authority.feedParameters");
    if (!checked.ok) return wrap(checked);
    feedParameters = checked.value;
  }
  let authorities;
  if (evidence["authorities"] !== void 0) {
    if (!Array.isArray(evidence["authorities"])) return reject("PERMISSION_DENIED", "authority.authorities must be a list", "Resolve current host capabilities.");
    const list = [];
    for (const value of evidence["authorities"]) {
      const problem = scopeStringProblem(value, "authority capability");
      if (problem !== void 0) return reject("PERMISSION_DENIED", problem, "Resolve current host capabilities.");
      if (!list.includes(value)) list.push(value);
    }
    authorities = list.sort();
  }
  let authorisedParams;
  if (evidence["authorisedParams"] !== void 0) {
    if (!isPlainObject(evidence["authorisedParams"])) {
      return reject("PERMISSION_DENIED", "authority.authorisedParams must be an object keyed by param name", "Resolve current host param authorisations.");
    }
    const problems = jsonProblems(evidence["authorisedParams"], "authority.authorisedParams");
    if (problems.length > 0) return reject("PERMISSION_DENIED", joinProblems(problems), "Resolve current host param authorisations.");
    authorisedParams = cloneJson(evidence["authorisedParams"]);
  }
  if (evidence["plugin"] !== query.plugin || evidence["package"] !== query.package || evidence["version"] !== query.version) {
    return reject("PERMISSION_DENIED", "the host authority evidence is for another package", "Resolve authority for the installed package.");
  }
  if (evidence["consumer"] !== query.consumer) return reject("PERMISSION_DENIED", "the host authority evidence is for another consumer", "Ask the person to grant this consumer the source.");
  if (evidence["source"] !== query.source) return reject("PERMISSION_DENIED", "the host authority evidence is for another source", "Resolve authority for the source being read.");
  if (evidence["account"] !== query.account) return reject("ACCOUNT_MISMATCH", "the host authority evidence is for another account", "Sign in to the granted account or ask the person to grant this one.");
  if (evidence["grantId"] !== query.grantId) return reject("PERMISSION_DENIED", "the host authority evidence is for another grant", "Use the active grant revision.");
  if (evidence["manifestHash"] !== query.manifestHash) return reject("PERMISSION_DENIED", "the installed manifest does not match the current consent", "Ask the person to review the source and consent again.");
  if (query.consentHash !== void 0 && evidence["consentHash"] !== query.consentHash) {
    return reject("PERMISSION_DENIED", "the installed manifest consent projection changed", "Ask the person to review the source and consent again.");
  }
  if (query.destinationId !== void 0 && destination.value.id !== query.destinationId) {
    return reject("PERMISSION_DENIED", "the host authority evidence is for another destination", "Choose the destination that was authorised.");
  }
  const costAuthority = normalizeCostAuthority(source, evidence["cost"]);
  if (!costAuthority.ok) return wrap(costAuthority);
  let authenticatedUsage;
  if (query.usageInvocationId !== void 0) {
    if (costAuthority.value === void 0) {
      return reject("SCHEMA_VIOLATION", "a free source has no paid measured usage to authenticate", "Do not request host usage verification for a free source.");
    }
    const usage = normalizeAuthenticatedUsage(evidence["usage"], query.usageInvocationId, costAuthority.value, source);
    if (!usage.ok) return wrap(usage);
    authenticatedUsage = usage.value;
  }
  const normalized = {
    principal: evidence["principal"],
    consumer: evidence["consumer"],
    tenant: evidence["tenant"],
    destination: destination.value,
    bindingId: evidence["bindingId"],
    plugin: evidence["plugin"],
    package: evidence["package"],
    version: evidence["version"],
    source: evidence["source"],
    account: evidence["account"],
    ...evidence["credentialId"] === void 0 ? {} : { credentialId: evidence["credentialId"] },
    ...evidence["ownerId"] === void 0 ? {} : { ownerId: evidence["ownerId"] },
    ...identity === void 0 ? {} : { identity },
    manifestHash: evidence["manifestHash"],
    consentHash: evidence["consentHash"],
    packageHash: evidence["packageHash"],
    grantId: evidence["grantId"],
    grantRevision: revision,
    selection: selection.value,
    ...costAuthority.value === void 0 ? {} : { cost: costAuthority.value },
    ...authenticatedUsage === void 0 ? {} : { usage: authenticatedUsage },
    ...evidence["expiresAt"] === void 0 ? {} : { expiresAt: evidence["expiresAt"] },
    ...evidence["revoked"] === true ? { revoked: true } : {},
    ...evidence["disabled"] === true ? { disabled: true } : {},
    ...feedParameters === void 0 ? {} : { feedParameters },
    ...authorities === void 0 ? {} : { authorities },
    ...authorisedParams === void 0 ? {} : { authorisedParams }
  };
  if (query.expected !== void 0) {
    const expected = query.expected;
    const mismatches = [
      ["principal", normalized.principal !== expected.principal],
      ["consumer", normalized.consumer !== expected.consumer],
      ["tenant", normalized.tenant !== expected.tenant],
      ["destination", !sameJson(normalized.destination, expected.destination)],
      ["bindingId", normalized.bindingId !== expected.bindingId],
      ["plugin", normalized.plugin !== expected.plugin],
      ["package", normalized.package !== expected.package],
      ["version", normalized.version !== expected.version],
      ["source", normalized.source !== expected.source],
      ["account", normalized.account !== expected.account],
      ["credentialId", (normalized.credentialId ?? null) !== (expected.credentialId ?? null)],
      ["ownerId", (normalized.ownerId ?? null) !== (expected.ownerId ?? null)],
      ["identity", !sameJson(normalized.identity ?? null, expected.identity ?? null)],
      ["manifestHash", normalized.manifestHash !== expected.manifestHash],
      ["consentHash", normalized.consentHash !== expected.consentHash],
      ["packageHash", normalized.packageHash !== expected.packageHash],
      ["grantId", normalized.grantId !== expected.grantId],
      ["grantRevision", normalized.grantRevision !== expected.grantRevision],
      ["selection", !sameJson(normalized.selection, expected.selection)],
      ["cost", !sameJson(normalized.cost ?? null, expected.cost ?? null)],
      ["feedParameters", !sameJson(normalized.feedParameters ?? {}, expected.feedParameters ?? {})],
      ["authorities", !sameJson(normalized.authorities ?? [], expected.authorities ?? [])],
      ["authorisedParams", !sameJson(normalized.authorisedParams ?? {}, expected.authorisedParams ?? {})]
    ];
    const changed = mismatches.find(([, bad]) => bad);
    if (changed !== void 0) {
      if (changed[0] === "account") return reject("ACCOUNT_MISMATCH", "the active account binding changed during the read", "Restart the read under the current account and grant.");
      if (changed[0] === "ownerId") return reject("ACCOUNT_MISMATCH", "the account owner changed during the read", "Restart the read under the current account and grant.");
      if (changed[0] === "cost") return reject("BUDGET_EXCEEDED", "the current cost bound or ceiling changed since preflight", "Re-read the source under the current authorised cost bound and ceiling.");
      return reject("PERMISSION_DENIED", `the current authority changed (${changed[0]}) since preflight`, "Re-read the source under the current grant.");
    }
  }
  return ok(normalized);
}
async function askHost(host, query) {
  const hostRefuse = (value) => ({
    ok: false,
    failure: query.usageInvocationId === void 0 ? value : noRetryPaidFailure(value)
  });
  if (host === void 0 || typeof host.resolve !== "function") {
    return hostRefuse(failure("UNAVAILABLE", "the host has no read authority resolver", "Enable current host read authority for this route."));
  }
  let result;
  try {
    result = await host.resolve(query);
  } catch (error) {
    return hostRefuse(failureFromError(error));
  }
  if (!isPlainObject(result)) {
    return hostRefuse(failure("UNAVAILABLE", "the host read authority resolver returned no result", "Enable current host read authority for this route."));
  }
  if (result["ok"] === true) {
    const evidenceSnapshot = snapshotJson(result["evidence"], "authority evidence");
    if (!evidenceSnapshot.ok) return hostRefuse(evidenceSnapshot.failure);
    return ok(evidenceSnapshot.value);
  }
  if (result["ok"] !== false) {
    return hostRefuse(failure("UNAVAILABLE", "the host read authority resolver returned an invalid result", "Enable current host read authority for this route."));
  }
  const rawCode = typeof result["code"] === "string" ? errorCodeOf(result["code"]) : void 0;
  const code = rawCode ?? "PERMISSION_DENIED";
  const what = typeof result["what"] === "string" && result["what"].length > 0 ? result["what"] : "the host refused the read authority";
  const next = typeof result["next"] === "string" && result["next"].length > 0 ? result["next"] : "Resolve current host read authority.";
  return hostRefuse(failure(code, what, next));
}
function expectationOf(plan) {
  const expected = {
    principal: plan.principal,
    consumer: plan.consumer,
    tenant: plan.tenant,
    destination: plan.destination,
    bindingId: plan.bindingId,
    plugin: plan.plugin,
    package: plan.package,
    version: plan.version,
    source: plan.sourceId,
    account: plan.account,
    ...plan.credentialId === void 0 ? {} : { credentialId: plan.credentialId },
    ...plan.ownerId === void 0 ? {} : { ownerId: plan.ownerId },
    ...plan.identity === void 0 ? {} : { identity: plan.identity },
    manifestHash: plan.manifestHash,
    consentHash: plan.consentHash,
    packageHash: plan.packageHash,
    grantId: plan.grantId,
    grantRevision: plan.grantRevision,
    selection: plan.grantSelection,
    ...plan.cost === void 0 ? {} : { cost: plan.cost },
    feedParameters: plan.feedParameters,
    authorities: plan.authorities,
    authorisedParams: plan.authorisedParams
  };
  return cloneJson(expected);
}
function cursorBindingFrom(plan) {
  return {
    policyVersion: READ_POLICY_VERSION,
    cursorVersion: READ_POLICY_CURSOR_VERSION,
    bindingId: plan.bindingId,
    grantId: plan.grantId,
    grantRevision: plan.grantRevision,
    consentHash: plan.consentHash,
    manifestHash: plan.manifestHash,
    packageHash: plan.packageHash,
    plugin: plan.plugin,
    package: plan.package,
    version: plan.version,
    source: plan.sourceId,
    account: plan.account,
    ...plan.credentialId === void 0 ? {} : { credentialId: plan.credentialId },
    ...plan.ownerId === void 0 ? {} : { ownerId: plan.ownerId },
    ...plan.identity === void 0 ? {} : { identity: plan.identity },
    principal: plan.principal,
    consumer: plan.consumer,
    tenant: plan.tenant,
    destinationId: plan.destination.id,
    selection: plan.selection,
    feedParameters: plan.feedParameters,
    sourceInput: plan.sourceInput
  };
}
function sha256Hash(value) {
  return `sha256:${createHash("sha256").update(canonicalJson(value), "utf8").digest("hex")}`;
}
function assemblePlan(input) {
  const { source, evidence, selection, grantSelection, params, feed, sourceInput, now } = input;
  const feedParameters = cloneObject(evidence.feedParameters);
  const authorities = [...evidence.authorities ?? []];
  const authorisedParams = cloneObject(evidence.authorisedParams);
  const base = {
    policyVersion: READ_POLICY_VERSION,
    source,
    plugin: evidence.plugin,
    invocationId: `inv_${randomBytes(16).toString("hex")}`,
    package: evidence.package,
    version: evidence.version,
    manifestHash: evidence.manifestHash,
    consentHash: evidence.consentHash,
    packageHash: evidence.packageHash,
    principal: evidence.principal,
    consumer: evidence.consumer,
    tenant: evidence.tenant,
    destination: evidence.destination,
    bindingId: evidence.bindingId,
    sourceId: source.id,
    account: evidence.account,
    ...evidence.credentialId === void 0 ? {} : { credentialId: evidence.credentialId },
    ...evidence.ownerId === void 0 ? {} : { ownerId: evidence.ownerId },
    ...evidence.identity === void 0 ? {} : { identity: evidence.identity },
    grantId: evidence.grantId,
    grantRevision: evidence.grantRevision,
    grantSelection,
    selection,
    ...evidence.cost === void 0 ? {} : { cost: evidence.cost },
    params,
    feed,
    feedParameters,
    sourceInput,
    authorities,
    authorisedParams,
    ...evidence.expiresAt === void 0 ? {} : { expiresAt: evidence.expiresAt },
    issuedAt: new Date(now).toISOString()
  };
  const cursorBinding = cursorBindingFrom(base);
  const cursorBindingHash2 = sha256Hash(cursorBinding);
  const requestDigest = sha256Hash({ selection, params, feed });
  const cacheKey = sha256Hash({
    version: READ_POLICY_CACHE_VERSION,
    binding: cursorBinding,
    ...base.cost === void 0 ? {} : { cost: base.cost },
    params,
    feed
  });
  return { ...base, cacheKey, cursorBinding, cursorBindingHash: cursorBindingHash2, requestDigest };
}
async function beginReadPolicy(requestInput) {
  if (!isPlainObject(requestInput)) return refuse("SCHEMA_VIOLATION", "the read policy request must be an object", "Pass the frozen read policy request.");
  if (!isPlainObject(requestInput.context)) return refuse("SCHEMA_VIOLATION", "the read policy request needs the trusted host params context", "Pass the host time, time zone and signed-in account context.");
  const authority = requestInput.authority;
  const sourceSnapshot = snapshotJson(requestInput.source, "source");
  if (!sourceSnapshot.ok) return sourceSnapshot;
  const selectionSnapshot = requestInput.selection === void 0 ? ok(void 0) : snapshotJson(requestInput.selection, "selection");
  if (!selectionSnapshot.ok) return selectionSnapshot;
  const paramsSnapshot = requestInput.params === void 0 ? ok(void 0) : snapshotJson(requestInput.params, "params");
  if (!paramsSnapshot.ok) return paramsSnapshot;
  const feedSnapshot = requestInput.feed === void 0 ? ok(void 0) : snapshotJson(requestInput.feed, "feed");
  if (!feedSnapshot.ok) return feedSnapshot;
  const request = {
    ...requestInput,
    authority,
    source: sourceSnapshot.value,
    context: snapshotContext(requestInput.context),
    ...selectionSnapshot.value === void 0 ? {} : { selection: selectionSnapshot.value },
    ...paramsSnapshot.value === void 0 ? {} : { params: paramsSnapshot.value },
    ...feedSnapshot.value === void 0 ? {} : { feed: feedSnapshot.value }
  };
  const sourceProblems = sourcePolicyProblems(request.source);
  if (sourceProblems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(sourceProblems), "Fix the source declaration before reading.");
  const source = request.source;
  for (const field of ["plugin", "package", "version", "manifestHash", "consumer", "account", "grantId"]) {
    const problem = textProblem(request[field], field, 320);
    if (problem !== void 0) return refuse("SCHEMA_VIOLATION", problem, "Pass the installed package and grant identifiers.");
  }
  if (hashProblem(request.manifestHash, "manifestHash") !== void 0) return refuse("SCHEMA_VIOLATION", "manifestHash must be a sha256 hash", "Pass the installed manifest hash.");
  const shape = selectionShape(request.selection);
  if (!shape.ok) return shape;
  if (request.feed !== void 0) {
    if (!isPlainObject(request.feed)) return refuse("SCHEMA_VIOLATION", "feed must be an object", "Pass resolved request fields only.");
    const feedProblems = jsonProblems(request.feed, "feed");
    if (feedProblems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(feedProblems), "Pass resolved request fields only.");
  }
  const preflightParams = resolveParamValues(source, request.params, request.context);
  if (!preflightParams.ok) return preflightParams;
  const preflightCollisions = readInputCollisionProblems({ source, params: preflightParams.value, feed: cloneObject(request.feed) });
  if (preflightCollisions.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(preflightCollisions), "Fix the source input or parameter names.");
  let preflightSelection;
  if (request.selection !== void 0) {
    const canonical = canonicalGrantSelection(source.scope, request.selection);
    if (!canonical.ok) return canonical;
    preflightSelection = canonical.value;
  } else if (source.scope === void 0) {
    preflightSelection = { kind: "whole" };
  }
  const query = {
    check: "preflight",
    plugin: request.plugin,
    package: request.package,
    version: request.version,
    manifestHash: request.manifestHash,
    ...request.consentHash === void 0 ? {} : { consentHash: request.consentHash },
    consumer: request.consumer,
    source: source.id,
    account: request.account,
    grantId: request.grantId,
    ...request.destinationId === void 0 ? {} : { destinationId: request.destinationId },
    ...preflightSelection === void 0 ? {} : { selection: cloneJson(preflightSelection) },
    params: cloneJson(preflightParams.value),
    feed: cloneObject(request.feed),
    sourceInput: cloneObject(source.input)
  };
  const asked = await askHost(authority, query);
  if (!asked.ok) return asked;
  const clock = authorityClock(authority);
  if (!clock.ok) return clock;
  const checked = checkAuthorityEvidence(source, query, asked.value, clock.value);
  if (!checked.ok) return checked;
  const evidence = checked.value;
  const resolvedSelection = resolveSelection(source.scope, evidence.selection, request.selection);
  if (!resolvedSelection.ok) return resolvedSelection;
  if (preflightSelection !== void 0 && !sameJson(resolvedSelection.value, preflightSelection)) {
    return refuse("PERMISSION_DENIED", "the resolved selection does not match the value the host authorised", "Re-read within the current grant.");
  }
  const resolvedParams = resolveReadPolicyParams(source, resolvedSelection.value, request.params, request.context, evidence.authorities ?? [], evidence.authorisedParams ?? {});
  if (!resolvedParams.ok) return resolvedParams;
  if (!sameJson(resolvedParams.value, preflightParams.value)) {
    return refuse("PERMISSION_DENIED", "the resolved params do not match the values the host authorised", "Re-read under the current host authorisation.");
  }
  const feed = cloneObject(request.feed);
  const sourceInput = cloneObject(source.input);
  return ok(
    assemblePlan({
      source,
      evidence,
      selection: resolvedSelection.value,
      grantSelection: evidence.selection,
      params: resolvedParams.value,
      feed,
      sourceInput,
      now: clock.value
    })
  );
}
function planIntegrityProblem(plan) {
  const recomputed = cursorBindingFrom(plan);
  if (!sameJson(recomputed, plan.cursorBinding)) return "the read plan cursor binding does not match its fields";
  if (cursorBindingHash(plan.cursorBinding) !== plan.cursorBindingHash) return "the read plan cursor binding hash does not match its fields";
  if (sha256Hash({ selection: plan.selection, params: plan.params, feed: plan.feed }) !== plan.requestDigest) {
    return "the read plan request digest does not match its fields";
  }
  if (sha256Hash({
    version: READ_POLICY_CACHE_VERSION,
    binding: plan.cursorBinding,
    ...plan.cost === void 0 ? {} : { cost: plan.cost },
    params: plan.params,
    feed: plan.feed
  }) !== plan.cacheKey) {
    return "the read plan cache key does not match its fields";
  }
  return void 0;
}
async function verifyReadAt(host, planInput, checkpoint, _staleNow) {
  if (!isPlainObject(planInput)) return refuse("PERMISSION_DENIED", "the read has no current policy plan", "Preflight the read with current host authority.");
  const snapshot = snapshotJson(planInput, "plan");
  if (!snapshot.ok) return snapshot;
  const plan = snapshot.value;
  const sourceIssues = isPlainObject(plan.source) ? sourcePolicyProblems(plan.source) : ["source must be an object"];
  const paid = sourceIssues.length === 0 && plan.source.cost.class !== "free";
  const usageRequired = paid && (checkpoint === "cache" || checkpoint === "delivery" || checkpoint === "cursor");
  const postFailure = (failed) => paid ? { ok: false, failure: noRetryPaidFailure(failed) } : { ok: false, failure: failed };
  if (paid && (typeof plan.invocationId !== "string" || plan.invocationId.length === 0 || plan.invocationId.length > 320)) {
    return postFailure(failure("SCHEMA_VIOLATION", "the paid read plan has no exact invocation id", "Preflight the read with current host authority."));
  }
  const integrity = planIntegrityProblem(plan);
  if (integrity !== void 0) return postFailure(failure("PERMISSION_DENIED", integrity, "Preflight the read again under current host authority."));
  const collisions = readInputCollisionProblems({ source: plan.source, params: plan.params, feed: plan.feed });
  if (collisions.length > 0) return postFailure(failure("SCHEMA_VIOLATION", joinProblems(collisions), "Fix the source input or parameter names."));
  const expected = expectationOf(plan);
  const query = {
    check: checkpoint,
    plugin: plan.plugin,
    package: plan.package,
    version: plan.version,
    manifestHash: plan.manifestHash,
    consentHash: plan.consentHash,
    consumer: plan.consumer,
    source: plan.sourceId,
    account: plan.account,
    grantId: plan.grantId,
    destinationId: plan.destination.id,
    ...paid ? { invocationId: plan.invocationId } : {},
    ...usageRequired ? { usageInvocationId: plan.invocationId } : {},
    expected: cloneJson(expected),
    cacheKey: plan.cacheKey,
    selection: cloneJson(plan.selection),
    params: cloneJson(plan.params),
    feed: cloneJson(plan.feed),
    sourceInput: cloneJson(plan.sourceInput)
  };
  const hostQuery = { ...query, expected: cloneJson(expected) };
  const asked = await askHost(host, hostQuery);
  if (!asked.ok) return postFailure(asked.failure);
  const clock = authorityClock(host);
  if (!clock.ok) return postFailure(clock.failure);
  const checked = checkAuthorityEvidence(plan.source, query, asked.value, clock.value);
  if (!checked.ok) return postFailure(checked.failure);
  const evidence = checked.value;
  if ((evidence.expiresAt ?? "") !== (plan.expiresAt ?? "")) {
    return postFailure(failure("PERMISSION_DENIED", "the grant expiry changed since preflight", "Re-read the source under the current grant."));
  }
  if (!sameJson(evidence.destination, plan.destination)) {
    return postFailure(failure("PERMISSION_DENIED", "the destination authority changed during the read", "Re-read under the current destination authorisation."));
  }
  if (!sameJson(evidence.selection, plan.grantSelection)) {
    return postFailure(failure("PERMISSION_DENIED", "the grant selection changed since preflight", "Re-read the source under the current grant."));
  }
  const reResolved = resolveSelection(plan.source.scope, evidence.selection, plan.selection);
  if (!reResolved.ok) return postFailure(reResolved.failure);
  if (!sameJson(reResolved.value, plan.selection)) {
    return postFailure(failure("PERMISSION_DENIED", "the read selection no longer matches the current grant", "Re-read within the current grant."));
  }
  const bindings = checkParamBindings(plan.source, plan.selection, plan.params, evidence.authorities ?? [], evidence.authorisedParams ?? {});
  if (!bindings.ok) return postFailure(bindings.failure);
  if (!sameJson(bindings.value, plan.params)) {
    return postFailure(failure("PERMISSION_DENIED", "the read params no longer match the resolved plan values", "Re-read under the current host authorisation."));
  }
  const { usage: _priorUsage, ...withoutUsage } = plan;
  return ok(evidence.usage === void 0 ? withoutUsage : { ...withoutUsage, usage: evidence.usage });
}
async function verifyCachedRead(host, plan, cachedKey, _staleNow) {
  if (cachedKey !== plan.cacheKey) {
    const sourceIssues = isPlainObject(plan) && isPlainObject(plan.source) ? sourcePolicyProblems(plan.source) : ["source must be an object"];
    const paid = sourceIssues.length === 0 && plan.source.cost.class !== "free";
    const failed = failure("PERMISSION_DENIED", "the cached result belongs to another binding, request or viewer", "Read again within the current binding and request.");
    return { ok: false, failure: paid ? noRetryPaidFailure(failed) : failed };
  }
  return verifyReadAt(host, plan, "cache");
}
function cursorBindingOf(plan) {
  return plan.cursorBinding;
}
function cursorBindingHash(binding) {
  return sha256Hash(binding);
}
function createCursorRecord(plan, cursor, expiresAt) {
  if (typeof cursor !== "string" || cursor.length === 0) return refuse("CURSOR_INVALID", "the plugin cursor must be a non-empty string", "Restart the source from the beginning.");
  if (cursor.length > MAX_CURSOR_LENGTH) return refuse("CURSOR_INVALID", `the plugin cursor is over ${MAX_CURSOR_LENGTH} characters`, "Restart the source from the beginning.");
  if (expiresAt !== void 0 && !isIsoTime(expiresAt)) return refuse("CURSOR_INVALID", "the cursor expiry is not an ISO date-time", "Restart the source from the beginning.");
  return ok({
    cursor,
    bindingHash: cursorBindingHash(cursorBindingOf(plan)),
    ...plan.ownerId === void 0 ? {} : { ownerId: plan.ownerId },
    ...expiresAt === void 0 ? {} : { expiresAt }
  });
}
function checkCursorRecord(binding, record, now) {
  if (!isPlainObject(record)) return refuse("CURSOR_INVALID", "the cursor record is missing", "Restart the source from the beginning; do not reuse an unbound cursor.");
  if (typeof record["cursor"] !== "string" || record["cursor"].length === 0 || record["cursor"].length > MAX_CURSOR_LENGTH) {
    return refuse("CURSOR_INVALID", "the opaque cursor is malformed", "Restart the source from the beginning.");
  }
  if (record["ownerId"] !== void 0) {
    const problem = textProblem(record["ownerId"], "cursor.ownerId", 320);
    if (problem !== void 0) return refuse("CURSOR_INVALID", problem, "Restart the source from the beginning.");
  }
  if ((binding.ownerId ?? null) !== (record["ownerId"] ?? null)) {
    return refuse("CURSOR_INVALID", "the cursor belongs to another account owner", "Restart the source from the beginning; never reuse a cursor across owners.");
  }
  if (record["bindingHash"] !== cursorBindingHash(binding)) {
    return refuse("CURSOR_INVALID", "the cursor belongs to another binding, account, tenant, selection or feed", "Restart the source from the beginning; never reuse a foreign cursor.");
  }
  if (record["expiresAt"] !== void 0 && !isIsoTime(record["expiresAt"])) {
    return refuse("CURSOR_INVALID", "the cursor expiry is not an ISO date-time", "Restart the source from the beginning.");
  }
  const millis = now instanceof Date ? now.getTime() : now;
  if (!(typeof millis === "number" && Number.isFinite(millis))) return refuse("UNAVAILABLE", "the cursor check has no valid time", "Supply the authenticated host time.");
  if (record["expiresAt"] !== void 0 && Date.parse(record["expiresAt"]) <= millis) {
    return refuse("CURSOR_EXPIRED", "the cursor has expired", "Restart the source from the beginning; do not reuse the expired cursor.");
  }
  return ok({
    cursor: record["cursor"],
    bindingHash: record["bindingHash"],
    ...record["ownerId"] === void 0 ? {} : { ownerId: record["ownerId"] },
    ...record["expiresAt"] === void 0 ? {} : { expiresAt: record["expiresAt"] }
  });
}
async function verifyCursorCommit(requestInput) {
  if (!isPlainObject(requestInput)) return refuse("CURSOR_INVALID", "the cursor commit request is missing", "Pass the plan, prior and next cursor records and the expected prior cursor.");
  if (!Object.hasOwn(requestInput, "expectedPriorCursor") || requestInput.expectedPriorCursor === void 0) {
    return refuse("CURSOR_INVALID", "the expected prior cursor is mandatory", "Pass the stored prior cursor, or null for a first read.");
  }
  if (!Object.hasOwn(requestInput, "prior") || requestInput.prior === void 0) {
    return refuse("CURSOR_INVALID", "the prior cursor record is mandatory", "Pass the stored prior cursor record, or null for a first read.");
  }
  const authority = requestInput.authority;
  const planSnapshot = snapshotJson(requestInput.plan, "plan");
  if (!planSnapshot.ok) return planSnapshot;
  const priorSnapshot = requestInput.prior === null ? ok(null) : snapshotJson(requestInput.prior, "prior cursor record");
  if (!priorSnapshot.ok) return priorSnapshot;
  const nextSnapshot = snapshotJson(requestInput.next, "next cursor record");
  if (!nextSnapshot.ok) return nextSnapshot;
  const plan = planSnapshot.value;
  const sourceIssues = isPlainObject(plan.source) ? sourcePolicyProblems(plan.source) : ["source must be an object"];
  const paid = sourceIssues.length === 0 && plan.source.cost.class !== "free";
  const cursorFailure = (failed) => paid ? { ok: false, failure: noRetryPaidFailure(failed) } : { ok: false, failure: failed };
  const cursorRefuse = (code, what, next2) => cursorFailure(failure(code, what, next2));
  const binding = cursorBindingOf(plan);
  if (plan.cursorBindingHash !== cursorBindingHash(binding)) {
    return cursorRefuse("PERMISSION_DENIED", "the read plan cursor binding is inconsistent", "Preflight the read again under current host authority.");
  }
  const feed = isPlainObject(plan.feed) ? plan.feed : {};
  const hasReadCursor = Object.hasOwn(feed, "cursor") && feed["cursor"] !== void 0;
  const readCursorValue = hasReadCursor ? feed["cursor"] : null;
  if (readCursorValue !== null && (typeof readCursorValue !== "string" || readCursorValue.length === 0 || readCursorValue.length > MAX_CURSOR_LENGTH)) {
    return cursorRefuse("CURSOR_INVALID", "the plan's original read cursor is malformed", "Reload the read plan and retry from the beginning.");
  }
  const readCursor = readCursorValue;
  const clock = authorityClock(authority);
  if (!clock.ok) return cursorFailure(clock.failure);
  const expected = requestInput.expectedPriorCursor;
  if (expected !== null && (typeof expected !== "string" || expected.length === 0)) {
    return cursorRefuse("CURSOR_INVALID", "the expected prior cursor must be a non-empty string or null", "Pass the stored prior cursor, or null for a first read.");
  }
  if (expected !== readCursor) {
    return cursorRefuse("CURSOR_INVALID", "the expected prior cursor does not match the cursor the read actually used", "Pass the original read cursor, or null for a first read.");
  }
  const priorInput = priorSnapshot.value;
  if (readCursor === null) {
    if (priorInput !== null) {
      return cursorRefuse("CURSOR_INVALID", "a prior cursor record was supplied for a first read that used no cursor", "Reload the current cursor and retry; do not advance past an unexpected cursor.");
    }
  } else {
    if (priorInput === null) {
      return cursorRefuse("CURSOR_INVALID", "the prior cursor record is missing for the cursor the read used", "Reload the stored cursor before committing; restart from the beginning if none exists.");
    }
    const prior = checkCursorRecord(binding, priorInput, clock.value);
    if (!prior.ok) return cursorFailure(prior.failure);
    if (prior.value.cursor !== readCursor) {
      return cursorRefuse("CURSOR_INVALID", "the prior cursor does not match the cursor the read actually used", "Reload the current cursor and retry; do not advance past an unexpected cursor.");
    }
  }
  const next = checkCursorRecord(binding, nextSnapshot.value, clock.value);
  if (!next.ok) return cursorFailure(next.failure);
  const current = await verifyReadAt(authority, plan, "cursor");
  if (!current.ok) return cursorFailure(current.failure);
  const usageCheck = verifyReadUsage(current.value, current.value.usage);
  if (!usageCheck.ok) return cursorFailure(usageCheck.failure);
  const finalClock = authorityClock(authority);
  if (!finalClock.ok) return cursorFailure(finalClock.failure);
  if (priorInput !== null) {
    const priorAfter = checkCursorRecord(binding, priorInput, finalClock.value);
    if (!priorAfter.ok) return cursorFailure(priorAfter.failure);
    if (priorAfter.value.cursor !== readCursor) {
      return cursorRefuse("CURSOR_INVALID", "the prior cursor does not match the cursor the read actually used", "Reload the current cursor and retry; do not advance past an unexpected cursor.");
    }
  }
  const nextAfter = checkCursorRecord(binding, nextSnapshot.value, finalClock.value);
  if (!nextAfter.ok) return cursorFailure(nextAfter.failure);
  return ok(nextAfter.value);
}
async function verifyDirectIngest(requestInput) {
  if (!isPlainObject(requestInput)) return refuse("SCHEMA_VIOLATION", "the direct ingest request must be an object", "Pass the frozen read policy request.");
  if (!isPlainObject(requestInput.context)) return refuse("SCHEMA_VIOLATION", "the direct ingest request needs the trusted host params context", "Pass the host time, time zone and signed-in account context.");
  const authority = requestInput.authority;
  const sourceSnapshot = snapshotJson(requestInput.source, "source");
  if (!sourceSnapshot.ok) return sourceSnapshot;
  const bindingSnapshot = snapshotJson(requestInput.binding, "binding");
  if (!bindingSnapshot.ok) return bindingSnapshot;
  const paramsSnapshot = requestInput.params === void 0 ? ok(void 0) : snapshotJson(requestInput.params, "params");
  if (!paramsSnapshot.ok) return paramsSnapshot;
  const feedSnapshot = requestInput.feed === void 0 ? ok(void 0) : snapshotJson(requestInput.feed, "feed");
  if (!feedSnapshot.ok) return feedSnapshot;
  if (!Object.hasOwn(requestInput, "page") || requestInput.page === void 0) {
    return refuse("SCHEMA_VIOLATION", "direct ingest requires the actual page being ingested", "Pass the exact page and its account.");
  }
  const pageSnapshot = snapshotJson(requestInput.page, "page");
  if (!pageSnapshot.ok) return pageSnapshot;
  if (!isPlainObject(pageSnapshot.value)) return refuse("SCHEMA_VIOLATION", "the direct page must be a JSON object", "Pass the page the plugin returned.");
  const page = pageSnapshot.value;
  const context = snapshotContext(requestInput.context);
  const source = sourceSnapshot.value;
  const binding = bindingSnapshot.value;
  const provenance = requestInput["provenance"];
  const sourceProblems = sourcePolicyProblems(source);
  if (sourceProblems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(sourceProblems), "Fix the source declaration before ingesting.");
  for (const field of ["plugin", "package", "version", "manifestHash", "consumer", "account", "grantId"]) {
    const problem = textProblem(requestInput[field], field, 1024);
    if (problem !== void 0) return refuse("SCHEMA_VIOLATION", problem, "Pass the approved binding and host-verified provenance.");
  }
  const provenanceProblem = textProblem(provenance, "provenance", 1024);
  if (provenanceProblem !== void 0) return refuse("SCHEMA_VIOLATION", provenanceProblem, "Pass the approved binding and host-verified provenance.");
  if (hashProblem(requestInput.manifestHash, "manifestHash") !== void 0) return refuse("SCHEMA_VIOLATION", "manifestHash must be a sha256 hash", "Pass the installed manifest hash.");
  if (!isPlainObject(binding)) return refuse("SCHEMA_VIOLATION", "direct ingest must name its persisted binding", "Pass the stored binding id, grant revision and consent hash.");
  for (const field of ["bindingId", "grantId", "consentHash"]) {
    const problem = textProblem(binding[field], `binding.${field}`, 320);
    if (problem !== void 0) return refuse("SCHEMA_VIOLATION", problem, "Pass the stored binding fields.");
  }
  if (hashProblem(binding.consentHash, "binding.consentHash") !== void 0) return refuse("SCHEMA_VIOLATION", "binding.consentHash must be a sha256 hash", "Pass the stored consent hash.");
  if (!(typeof binding.grantRevision === "number" && Number.isSafeInteger(binding.grantRevision) && binding.grantRevision >= 0)) {
    return refuse("SCHEMA_VIOLATION", "binding.grantRevision must be a non-negative integer within the safe range", "Pass the stored grant revision.");
  }
  const selectionShapeResult = binding.selection === void 0 ? ok(void 0) : selectionShape(binding.selection);
  if (!selectionShapeResult.ok) return selectionShapeResult;
  if (feedSnapshot.value !== void 0) {
    if (!isPlainObject(feedSnapshot.value)) return refuse("SCHEMA_VIOLATION", "feed must be an object", "Pass resolved request fields only.");
    const feedProblems = jsonProblems(feedSnapshot.value, "feed");
    if (feedProblems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(feedProblems), "Pass resolved request fields only.");
  }
  const pageAccountValue = page["account"];
  if (pageAccountValue !== void 0 && (typeof pageAccountValue !== "string" || pageAccountValue.length === 0)) {
    return refuse("SCHEMA_VIOLATION", "the direct page account must be a non-empty string", "Pass the page the plugin returned.");
  }
  if (requestInput.pageAccount !== void 0 && (typeof requestInput.pageAccount !== "string" || requestInput.pageAccount.length === 0)) {
    return refuse("SCHEMA_VIOLATION", "the page account must be a non-empty string", "Pass the approved account alias.");
  }
  if (typeof pageAccountValue === "string" && requestInput.pageAccount !== void 0 && pageAccountValue !== requestInput.pageAccount) {
    return refuse("ACCOUNT_MISMATCH", "the direct page names two different accounts", "Ingest only pages from the verified account binding.");
  }
  const assertedAccount = typeof pageAccountValue === "string" ? pageAccountValue : requestInput.pageAccount;
  if (assertedAccount === void 0) return refuse("ACCOUNT_MISMATCH", "the direct page names no account", "Ingest only pages from the verified account binding.");
  const preflightParams = resolveParamValues(source, paramsSnapshot.value, context);
  if (!preflightParams.ok) return preflightParams;
  const preflightCollisions = readInputCollisionProblems({ source, params: preflightParams.value, feed: cloneObject(feedSnapshot.value) });
  if (preflightCollisions.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(preflightCollisions), "Fix the source input or parameter names.");
  let preflightSelection;
  if (binding.selection !== void 0) {
    const canonical = canonicalGrantSelection(source.scope, binding.selection);
    if (!canonical.ok) return canonical;
    preflightSelection = canonical.value;
  } else if (source.scope === void 0) {
    preflightSelection = { kind: "whole" };
  }
  const postFailure = (failed) => source.cost.class === "free" ? { ok: false, failure: failed } : { ok: false, failure: noRetryPaidFailure(failed) };
  const baseQuery = {
    check: "direct",
    plugin: requestInput.plugin,
    package: requestInput.package,
    version: requestInput.version,
    manifestHash: requestInput.manifestHash,
    ...requestInput.consentHash === void 0 ? {} : { consentHash: requestInput.consentHash },
    consumer: requestInput.consumer,
    source: source.id,
    account: requestInput.account,
    grantId: requestInput.grantId,
    provenance,
    binding: {
      bindingId: binding.bindingId,
      grantId: binding.grantId,
      grantRevision: binding.grantRevision,
      consentHash: binding.consentHash
    },
    ...requestInput.destinationId === void 0 ? {} : { destinationId: requestInput.destinationId },
    ...preflightSelection === void 0 ? {} : { selection: cloneJson(preflightSelection) },
    params: cloneJson(preflightParams.value),
    feed: cloneObject(feedSnapshot.value),
    sourceInput: cloneObject(source.input)
  };
  const asked = await askHost(authority, baseQuery);
  if (!asked.ok) return postFailure(asked.failure);
  const clock = authorityClock(authority);
  if (!clock.ok) return postFailure(clock.failure);
  const checked = checkAuthorityEvidence(source, baseQuery, asked.value, clock.value);
  if (!checked.ok) return postFailure(checked.failure);
  const evidence = checked.value;
  if (evidence.bindingId !== binding.bindingId || evidence.grantId !== binding.grantId || evidence.grantRevision !== binding.grantRevision || evidence.consentHash !== binding.consentHash) {
    return postFailure(failure("PERMISSION_DENIED", "the host provenance does not match the active binding revision and consent", "Use the approved read binding or run a new read."));
  }
  if (assertedAccount !== evidence.account) {
    return postFailure(failure("ACCOUNT_MISMATCH", "the direct page names another account than the verified binding", "Ingest only pages from the approved account binding."));
  }
  const resolvedSelection = resolveSelection(source.scope, evidence.selection, binding.selection);
  if (!resolvedSelection.ok) return postFailure(resolvedSelection.failure);
  if (preflightSelection !== void 0 && !sameJson(resolvedSelection.value, preflightSelection)) {
    return postFailure(failure("PERMISSION_DENIED", "the resolved direct selection does not match the value the host authorised", "Run a new read under the current grant."));
  }
  const resolvedParams = resolveReadPolicyParams(source, resolvedSelection.value, paramsSnapshot.value, context, evidence.authorities ?? [], evidence.authorisedParams ?? {});
  if (!resolvedParams.ok) return postFailure(resolvedParams.failure);
  if (!sameJson(resolvedParams.value, preflightParams.value)) {
    return postFailure(failure("PERMISSION_DENIED", "the resolved direct params do not match the values the host authorised", "Run a new read under the current host authorisation."));
  }
  const feed = cloneObject(feedSnapshot.value);
  const sourceInput = cloneObject(source.input);
  const candidate = assemblePlan({
    source,
    evidence,
    selection: resolvedSelection.value,
    grantSelection: evidence.selection,
    params: resolvedParams.value,
    feed,
    sourceInput,
    now: clock.value
  });
  const pageDigest = sha256Hash(page);
  const accountDigest = sha256Hash({ account: evidence.account });
  const provenanceDigest = sha256Hash({
    provenance,
    bindingId: evidence.bindingId,
    grantId: evidence.grantId,
    grantRevision: evidence.grantRevision,
    consentHash: evidence.consentHash,
    plugin: evidence.plugin,
    package: evidence.package,
    version: evidence.version,
    source: source.id,
    account: evidence.account,
    selection: candidate.selection,
    params: candidate.params,
    feed: candidate.feed,
    sourceInput: candidate.sourceInput,
    ...candidate.cost === void 0 ? {} : { cost: candidate.cost },
    bindingHash: candidate.cursorBindingHash,
    pageDigest,
    accountDigest
  });
  const directPlan = { ...candidate, invocationId: provenanceDigest };
  const expected = expectationOf(directPlan);
  const verifyQuery = {
    ...baseQuery,
    selection: cloneJson(directPlan.selection),
    params: cloneJson(directPlan.params),
    feed: cloneJson(directPlan.feed),
    sourceInput: cloneJson(directPlan.sourceInput),
    bindingHash: directPlan.cursorBindingHash,
    pageDigest,
    accountDigest,
    invocationId: provenanceDigest,
    ...source.cost.class === "free" ? {} : { usageInvocationId: provenanceDigest },
    provenanceDigest,
    expected: cloneJson(expected)
  };
  const hostVerifyQuery = { ...verifyQuery, expected: cloneJson(expected) };
  const verified = await askHost(authority, hostVerifyQuery);
  if (!verified.ok) return postFailure(verified.failure);
  const clock2 = authorityClock(authority);
  if (!clock2.ok) return postFailure(clock2.failure);
  const checked2 = checkAuthorityEvidence(source, verifyQuery, verified.value, clock2.value);
  if (!checked2.ok) return postFailure(checked2.failure);
  if ((checked2.value.expiresAt ?? "") !== (directPlan.expiresAt ?? "")) {
    return postFailure(failure("PERMISSION_DENIED", "the grant expiry changed during direct ingest verification", "Run a new read under the current grant."));
  }
  const bindings = checkParamBindings(source, directPlan.selection, directPlan.params, checked2.value.authorities ?? [], checked2.value.authorisedParams ?? {});
  if (!bindings.ok) return postFailure(bindings.failure);
  if (!sameJson(bindings.value, directPlan.params)) {
    return postFailure(failure("PERMISSION_DENIED", "the direct params no longer match the verified plan values", "Run a new read under the current host authorisation."));
  }
  if (source.cost.class !== "free") {
    const hostUsage = checked2.value.usage;
    const usageCheck = verifyReadUsage(directPlan, hostUsage);
    if (!usageCheck.ok) return postFailure(usageCheck.failure);
    const reported = checkReportedUsage(source.cost, page["cost"], hostUsage.usd_micros);
    if (reported !== void 0) return postFailure(reported);
  }
  return ok(directPlan);
}

export {
  shortfallOf,
  RECONCILIATION_NEXT,
  failure,
  failureFromError,
  UNMEASURED_USAGE_NEXT,
  checkReportedUsage,
  noRetryPaidFailure,
  readInputCollisionProblems,
  READ_POLICY_VERSION,
  READ_POLICY_CURSOR_VERSION,
  READ_POLICY_CACHE_VERSION,
  sourceIsPersonal,
  compileReadPolicySource,
  sourcePolicyProblems,
  resolveSelection,
  canonicalSelectionJson,
  selectionDigest,
  resolveReadPolicyParams,
  verifyReadUsage,
  checkAuthorityEvidence,
  beginReadPolicy,
  verifyReadAt,
  verifyCachedRead,
  cursorBindingOf,
  cursorBindingHash,
  createCursorRecord,
  checkCursorRecord,
  verifyCursorCommit,
  verifyDirectIngest
};
