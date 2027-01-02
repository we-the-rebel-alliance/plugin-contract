// @we-the-rebel-alliance/plugin-contract 0.8.4. Built by scripts/build.mjs; do not edit.
import {
  exactSchemaEvaluatorSupported,
  jsonSchemaNumberEvaluation,
  jsonSchemaSupportProblems,
  problemsOf
} from "./chunk-IQBLFXNI.js";
import {
  fromJSONSchema
} from "./chunk-FXZCQFHI.js";
import {
  array,
  literal,
  looseObject,
  strictObject,
  string,
  unknown
} from "./chunk-EZPP4GLM.js";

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

export {
  PLAN_OUTPUT,
  COMMIT_INPUT,
  inputSchemaProblems,
  outputSchemaProblems,
  validate,
  validateWithDetails,
  validatePlanAnswer,
  validateCommitInput,
  toolInputSchema
};
