// @we-the-rebel-alliance/plugin-contract 0.0.0-beta. Built by scripts/build.mjs; do not edit.
import {
  BUS_EVENTS,
  assertPluginName,
  busEvents,
  checkBusData,
  holdsSecret,
  serialise
} from "./chunks/chunk-GVJJBCCE.js";
import {
  verifyGrant
} from "./chunks/chunk-5CW3WLJK.js";
import "./chunks/chunk-ESRZ32FY.js";
import {
  shortfallOf
} from "./chunks/chunk-KPKDVC2T.js";
import {
  applyAccess,
  evaluate,
  methodAction,
  unguardedAgents
} from "./chunks/chunk-D4RGZJJ7.js";
import {
  SHORTFALL_FIXES,
  accountsOf,
  defaultEventLogPath,
  redactReason,
  resolveAccount
} from "./chunks/chunk-VV6RAEBH.js";
import {
  createEvent,
  createEventLog
} from "./chunks/chunk-TW3OPT3Q.js";
import {
  DEFAULT_ALIAS,
  PROJECT_ROLES,
  connectorToken,
  resolveCredential,
  resourceToken
} from "./chunks/chunk-7LRTS24T.js";
import {
  continueTraceparent,
  isTraceparent,
  isTracestate,
  startTraceparent
} from "./chunks/chunk-WQKJFZFP.js";
import {
  MANIFEST_SCHEMA,
  manifestHash
} from "./chunks/chunk-UPT5QXMC.js";
import "./chunks/chunk-SRWXWC45.js";
import "./chunks/chunk-LJTGBZTO.js";
import {
  problemsOf
} from "./chunks/chunk-DCENCSYP.js";
import {
  array,
  fromJSONSchema,
  literal,
  looseObject,
  strictObject,
  string,
  unknown
} from "./chunks/chunk-S5NTRWWY.js";
import {
  errorCodeOf
} from "./chunks/chunk-57TLBAIE.js";
import {
  secretKinds
} from "./chunks/chunk-LK5ZUGIF.js";
import {
  MAX_BYTES_DEFAULT,
  hostInRange
} from "./chunks/chunk-3J5WAT7A.js";
import "./chunks/chunk-RCSIRPO7.js";
import "./chunks/chunk-LM4KVT5S.js";

// src/register/rpc.ts
import { randomUUID as randomUUID3 } from "node:crypto";

// src/register/errors.ts
var RegisterError = class extends Error {
  refusal;
  constructor(refusal2) {
    super(refusal2.message);
    this.name = "RegisterError";
    this.refusal = refusal2;
  }
};
function carried(code, details) {
  if (code !== "SCOPE_MISSING") return {};
  const account = typeof details.account === "string" && details.account !== "" ? details.account : void 0;
  const shortfall = shortfallOf(details.shortfall);
  return { ...account === void 0 ? {} : { account }, ...shortfall === void 0 ? {} : { shortfall } };
}
var DECLINED_NEXT_STEP = "The person declined this change, or cannot be asked in this run. Do not ask again, do not try another tool for the same change, and do not look for another way. Tell the person it was not done.";
function refusal(code, what, next, details = {}) {
  const clean = what.replace(/[.\s]+$/, "");
  return { code, what: clean, next, message: `${code}: ${clean}. Next step: ${next}`, ...carried(code, details) };
}
function declined(what) {
  return refusal("PERMISSION_DENIED", what, DECLINED_NEXT_STEP);
}
function refuse(code, what, next, details = {}) {
  throw new RegisterError(refusal(code, what, next, details));
}
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function refusalOf(error) {
  if (error instanceof RegisterError) return error.refusal;
  if (!plain(error) && !(error instanceof Error)) return void 0;
  const record = error;
  const data = plain(record["data"]) ? record["data"] : {};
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
  return refusal(code, redactReason(what), redactReason(step), { ...account === void 0 ? {} : { account }, ...shortfall === void 0 ? {} : { shortfall } });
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
var FRICTION_NUDGE = "If the schema or docs are unclear, you may call report_friction.";
var FRICTION_GENERIC_NUDGE = "If the schema or docs are unclear, report the friction to the plugin's maintainers.";
function withFrictionNudge(target, options = {}) {
  if (target.code !== "INPUT_INVALID") return target;
  const nudge = options.hostOffersReportFriction === true ? FRICTION_NUDGE : FRICTION_GENERIC_NUDGE;
  if (target.next.includes(nudge)) return target;
  const trimmedNext = target.next.trimEnd();
  const separator = trimmedNext === "" ? "" : /[.!?]$/.test(trimmedNext) ? " " : ". ";
  const next = `${trimmedNext}${separator}${nudge}`;
  const updated = refusal(
    target.code,
    target.what,
    next,
    target.account === void 0 && target.shortfall === void 0 ? {} : { account: target.account, shortfall: target.shortfall }
  );
  const problem = inputProblems.get(target);
  if (problem !== void 0) inputProblems.set(updated, problem);
  return updated;
}
function reasonOf(error) {
  return redactReason(error instanceof Error ? error.message : String(error));
}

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
  for (const resource of resourcesFor(entry, account)) {
    const found = evaluate(rules, action, resource);
    if (found === "deny") return "deny";
    if (found === "ask") effect = "ask";
  }
  return effect;
}
async function gate(context, name, entry, call, account, options) {
  const cancelled = () => new RegisterError(refusal("UNAVAILABLE", "the call was cancelled while its permission ask was pending", "Retry the call."));
  const signal = call.signal;
  if (signal?.aborted) throw cancelled();
  const pending = context.permission.assert({
    sessionID: call.sessionID,
    ...call.agent === void 0 ? {} : { agent: call.agent },
    action: methodAction(name, entry.name),
    resources: resourcesFor(entry, account),
    // Save only this method's own action for this account. Never `*`, which would be a project-wide allow.
    ...options.save ? { save: [`${account}:*`] } : {},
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

// src/register/plans.ts
import { randomBytes, randomUUID } from "node:crypto";
var PLAN_TTL_MS = 15 * 6e4;
var PLAN_ID_BYTES = 16;
var PLAN_MAX_BYTES = MAX_BYTES_DEFAULT;
function mintPlanId() {
  return randomBytes(PLAN_ID_BYTES).toString("base64url");
}
function planStore(options = {}) {
  const now = options.now ?? Date.now;
  const ttl = options.ttlMs ?? PLAN_TTL_MS;
  const mint = options.mint ?? mintPlanId;
  const plans = /* @__PURE__ */ new Map();
  const prune = () => {
    const at = now();
    for (const [id, plan] of plans) if (plan.expires <= at) plans.delete(id);
  };
  const same = (plan, reservation) => plan.reserved === reservation.token && (!plan.used || plan.completed !== void 0);
  return {
    record(answer, account, method) {
      prune();
      let stored;
      let text;
      try {
        stored = structuredClone(answer);
        text = JSON.stringify(stored);
      } catch {
        return { ok: false, code: "PLAN_INVALID", problems: ["the plan holds a value a copy cannot carry; a plan answer is plain JSON"] };
      }
      if (text === void 0) return { ok: false, code: "PLAN_INVALID", problems: ["the plan is not JSON; a plan answer is a JSON object"] };
      const bytes = Buffer.byteLength(text);
      if (bytes > PLAN_MAX_BYTES) {
        return { ok: false, code: "PLAN_INVALID", problems: [`the plan is ${bytes} bytes of JSON, over the ${PLAN_MAX_BYTES}-byte limit`] };
      }
      let planId = mint();
      while (plans.has(planId)) planId = mint();
      plans.set(planId, { account, method, answer: stored, expires: now() + ttl, reserved: void 0, used: false });
      return { ok: true, planId };
    },
    reserve(planId, method) {
      prune();
      const plan = plans.get(planId);
      if (plan === void 0) return { ok: false, code: "PLAN_INVALID", problems: [`there is no plan '${planId}'; plan again and commit with the planId it answers`] };
      if (plan.reserved !== void 0 || plan.used && plan.completed === void 0) {
        return { ok: false, code: "PLAN_USED", problems: [`the plan '${planId}' is already reserved or used; plan again to make a new one`] };
      }
      if (plan.method !== method) return { ok: false, code: "PLAN_INVALID", problems: [`the plan '${planId}' commits ${plan.method}, not ${method}`] };
      const reservation = {
        planId,
        method,
        account: plan.account,
        answer: plan.answer,
        token: randomUUID(),
        ...plan.used && plan.completed !== void 0 ? { replayedResult: structuredClone(plan.completed.result) } : {}
      };
      plan.reserved = reservation.token;
      return { ok: true, reservation };
    },
    release(reservation) {
      const plan = plans.get(reservation.planId);
      if (plan !== void 0 && same(plan, reservation)) plan.reserved = void 0;
    },
    consume(reservation) {
      const plan = plans.get(reservation.planId);
      if (plan === void 0) {
        prune();
        return { ok: false, code: "PLAN_INVALID", problems: [`there is no plan '${reservation.planId}'; plan again and commit with the new planId`] };
      }
      if (plan.expires <= now()) {
        plans.delete(reservation.planId);
        return { ok: false, code: "PLAN_INVALID", problems: [`the plan '${reservation.planId}' expired before its handler started; plan again`] };
      }
      prune();
      if (plan.reserved !== reservation.token) return { ok: false, code: "PLAN_USED", problems: [`the plan '${reservation.planId}' is no longer reserved by this call; plan again`] };
      if (plan.used && plan.completed === void 0) return { ok: false, code: "PLAN_USED", problems: [`the plan '${reservation.planId}' was already used; plan again`] };
      plan.used = true;
      plan.reserved = void 0;
      return {
        ok: true,
        account: plan.account,
        answer: plan.answer,
        ...plan.completed !== void 0 ? { replayedResult: structuredClone(plan.completed.result) } : {}
      };
    },
    complete(reservation, result) {
      const plan = plans.get(reservation.planId);
      if (plan !== void 0 && plan.used && plan.completed === void 0) {
        plan.completed = { result: structuredClone(result) };
      }
    },
    get size() {
      prune();
      return plans.size;
    }
  };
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
var plain2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function codecOf(schema) {
  try {
    return { ok: true, codec: fromJSONSchema(schema) };
  } catch (error) {
    return { ok: false, problem: error instanceof Error ? error.message : String(error) };
  }
}
function inputSchemaProblems(schema) {
  if (!plain2(schema)) return ["the input schema must be an object"];
  if (schema["type"] !== "object") return ['the input schema must have type: "object"'];
  const codec = codecOf(schema);
  return codec.ok ? [] : [`the input schema is not a JSON Schema this package can check: ${codec.problem}`];
}
function outputSchemaProblems(schema) {
  if (!plain2(schema)) return ["the output schema must be an object"];
  const codec = codecOf(schema);
  return codec.ok ? [] : [`the output schema is not a JSON Schema this package can check: ${codec.problem}`];
}
function validate(schema, value) {
  const codec = codecOf(schema);
  if (!codec.ok) return { ok: false, problems: [`the schema is not a JSON Schema this package can check: ${codec.problem}`] };
  const result = codec.codec.safeParse(value);
  return result.success ? { ok: true, value: result.data } : { ok: false, problems: problemsOf(result.error) };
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
    if (!plain2(current)) return void 0;
    const decoded = part.replaceAll("~1", "/").replaceAll("~0", "~");
    if (!Object.hasOwn(current, decoded)) return void 0;
    current = current[decoded];
  }
  return plain2(current) ? current : void 0;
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
      const subSchemas = branches.filter(plain2);
      out.push(...expandSchemas(root, subSchemas, seen));
    }
    if (!hasComposite || plain2(schema["properties"]) || plain2(schema["items"]) || Array.isArray(schema["prefixItems"])) {
      out.push(schema);
    }
  }
  return out;
}
function stepDeclaredProperty(root, current, key) {
  const next = [];
  for (const schema of expandSchemas(root, current)) {
    const props = schema["properties"];
    if (plain2(props) && Object.hasOwn(props, key)) {
      const child = props[key];
      if (plain2(child)) next.push(child);
    }
  }
  return next;
}
function stepArrayIndex(root, current, index) {
  let matched = false;
  const next = [];
  for (const schema of expandSchemas(root, current)) {
    const isArray = schema["type"] === "array" || Array.isArray(schema["type"]) && schema["type"].includes("array") || plain2(schema["items"]) || Array.isArray(schema["prefixItems"]);
    if (!isArray) continue;
    matched = true;
    const prefix = schema["prefixItems"];
    if (Array.isArray(prefix) && index >= 0 && index < prefix.length && plain2(prefix[index])) {
      next.push(prefix[index]);
    } else if (plain2(schema["items"])) {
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
  const codec = codecOf(schema);
  if (!codec.ok) {
    return {
      ok: false,
      problems: [`the schema is not a JSON Schema this package can check: ${codec.problem}`],
      problem: { code: "custom", path: "/", count: 1 }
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
  if (plain2(value) && Object.hasOwn(value, "planId")) {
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
  const properties = plain2(base["properties"]) ? { ...base["properties"] } : {};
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
  const inputProblems2 = item.commits === void 0 ? inputSchemaProblems(handler.input) : [];
  if (inputProblems2.length > 0) {
    refuse("OPTIONS_INVALID", `${name}.${method}'s input schema is not usable: ${inputProblems2.join("; ")}`, "Give the handler a JSON Schema object for its input.");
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

// src/register/invoke.ts
var plain3 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function prepare(manifest, handlers, accounts, access, agents, telemetry, telemetryWiring, options, integration, principal, hostTools) {
  return {
    name: manifest.plugin.name,
    manifest,
    hash: manifestHash(manifest),
    entries: methodEntries(manifest, handlers),
    accounts,
    plans: planStore(),
    access,
    agents,
    telemetry,
    telemetryWiring,
    options,
    integration,
    principal,
    hostTools,
    consecutiveInputInvalid: /* @__PURE__ */ new Map()
  };
}
var INPUT_INVALID_TRACK_LIMIT = 1e3;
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
  if (failure === void 0 || failure.code !== "INPUT_INVALID") {
    environment.consecutiveInputInvalid.delete(key);
    return failure;
  }
  const next = (environment.consecutiveInputInvalid.get(key) ?? 0) + 1;
  if (!environment.consecutiveInputInvalid.has(key) && environment.consecutiveInputInvalid.size >= INPUT_INVALID_TRACK_LIMIT) {
    const oldest = environment.consecutiveInputInvalid.keys().next().value;
    if (oldest !== void 0) environment.consecutiveInputInvalid.delete(oldest);
  }
  environment.consecutiveInputInvalid.set(key, next);
  if (next < 2) return failure;
  return withFrictionNudge(failure, { hostOffersReportFriction: await hostOffersTool(environment, "report_friction") });
}
async function resolveHostPrincipal(environment, input) {
  if (environment.principal === void 0) return void 0;
  return typeof environment.principal === "function" ? await environment.principal(input) : environment.principal;
}
function checkedInput(entry, raw) {
  if (!plain3(raw)) {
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
function prepareCall(entry, raw, accounts, plans) {
  const { input, account, intent } = checkedInput(entry, raw);
  if (entry.item.commits !== void 0) {
    const planId = typeof input["planId"] === "string" ? input["planId"] : "";
    const plan = plans.reserve(planId, entry.name);
    if (!plan.ok) throw new RegisterError(refusal(plan.code, plan.problems.join("; "), "Plan again, then commit with the planId it answers."));
    try {
      const resolved2 = accounts.length === 0 ? { ok: true, alias: plan.reservation.account } : resolveAccount(accounts, { account: plan.reservation.account });
      if (!resolved2.ok) throw new RegisterError(refusal("ACCOUNT_UNKNOWN", resolved2.what, resolved2.next));
      return { input, account: resolved2.alias, reservation: plan.reservation, plan: plan.reservation.answer };
    } catch (error) {
      plans.release(plan.reservation);
      throw error;
    }
  }
  const resolved = entry.item.accounts === "optional" ? resolveAccount(accounts, { account }) : { ok: true, alias: DEFAULT_ALIAS };
  if (!resolved.ok) throw new RegisterError(refusal(resolved.code, resolved.what, resolved.next));
  return { input, account: resolved.alias, ...intent === void 0 ? {} : { intent } };
}
function normalizeOutput(entry, value) {
  if (value === void 0) return null;
  try {
    const text = JSON.stringify(value);
    if (text === void 0) throw new Error("not JSON");
    return JSON.parse(text);
  } catch {
    throw new RegisterError(refusal("SCHEMA_VIOLATION", `${entry.name} answered a value JSON cannot carry`, "Report it to the plugin's maintainers."));
  }
}
function checkedOutput(entry, value) {
  const normalized = normalizeOutput(entry, value);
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
  if (!checked.ok) throw new RegisterError(refusal("SCHEMA_VIOLATION", `${entry.name} answered something its schema does not describe: ${checked.problems.join("; ")}`, "Report it to the plugin's maintainers."));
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
    if (secret !== void 0 && secret !== "" && own.message.includes(secret)) {
      const safeWhat = own.what.split(secret).join("redacted");
      return refusal(own.code, safeWhat, own.next, own.account === void 0 && own.shortfall === void 0 ? void 0 : { account: own.account, shortfall: own.shortfall });
    }
    return own;
  }
  let reason = reasonOf(error);
  if (secret !== void 0 && secret !== "" && reason.includes(secret)) reason = reason.split(secret).join("redacted");
  return refusal("UNAVAILABLE", `${entry.name} failed: ${reason}`, "Try again; if it keeps failing, check the plugin's status.");
}
function containsSecretValue(value, secret) {
  if (secret === "") return false;
  try {
    return JSON.stringify(value)?.includes(secret) ?? false;
  } catch {
    return false;
  }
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
async function execute(environment, entry, prepared, call, bus, hostPrincipal) {
  let resolvedCredential;
  const accountProfile = environment.accounts.find((profile) => profile.alias === prepared.account);
  if (accountProfile !== void 0) {
    const cred = resolveCredential(accountProfile);
    if (!cred.ok) {
      throw new RegisterError(credentialRefusal(cred.problems[0] ?? `${prepared.account} credential is missing`));
    }
    resolvedCredential = cred.value;
  }
  if (environment.manifest.accounts?.attribution?.kind === "on_behalf_of" && entry.item.class !== "read" && !attributionSatisfied(hostPrincipal)) {
    throw new RegisterError(
      refusal("NEEDS_SIGN_IN", `${environment.name}.${entry.name} requires a host-asserted on_behalf_of principal`, "Sign in through the host so the call carries an attributed principal.")
    );
  }
  let replayedResult = void 0;
  if (prepared.reservation !== void 0) {
    const taken = environment.plans.consume(prepared.reservation);
    if (!taken.ok) throw new RegisterError(refusal(taken.code, taken.problems.join("; "), "Plan again, then commit with the new planId it answers."));
    replayedResult = taken.replayedResult;
  }
  if (replayedResult !== void 0) {
    return { value: normalizeOutput(entry, structuredClone(replayedResult)), replayed: true };
  }
  try {
    const value = checkedOutput(
      entry,
      await entry.handler.run(prepared.input, {
        ...call,
        account: prepared.account,
        ...prepared.plan === void 0 ? {} : { plan: prepared.plan },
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
      })
    );
    if (resolvedCredential !== void 0 && containsSecretValue(value, resolvedCredential.secret)) {
      throw new RegisterError(refusal("SCHEMA_VIOLATION", `${environment.name}.${entry.name} returned an answer containing an account credential`, "Report it to the plugin's maintainers."));
    }
    if (entry.item.plans === true) {
      const answer = value;
      const recorded = environment.plans.record(answer, prepared.account, entry.commit ?? entry.name);
      if (!recorded.ok) {
        throw new RegisterError(refusal(recorded.code, recorded.problems.join("; "), "Answer a plan a copy can carry, at most 64 KB of JSON; preview everything the commit writes."));
      }
      return { value: publicPlan(recorded.planId, answer), replayed: false };
    }
    if (prepared.reservation !== void 0) {
      environment.plans.complete(prepared.reservation, value);
    }
    return { value, replayed: false };
  } catch (error) {
    if (error instanceof RegisterError && resolvedCredential === void 0) throw error;
    throw new RegisterError(failureOf(entry, error, resolvedCredential?.secret));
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
import { randomUUID as randomUUID2 } from "node:crypto";
var plain4 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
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
  if (plain4(container)) {
    for (const [key, val] of Object.entries(container)) {
      if (key.toLowerCase() === name.toLowerCase()) return nonEmpty(val);
    }
  }
  return void 0;
}
function extractTraceFields(carriers) {
  for (const carrier of carriers) {
    if (!plain4(carrier)) continue;
    const pairs = [
      [carrier["traceparent"], carrier["tracestate"]],
      [readHeader(carrier["headers"], "traceparent"), readHeader(carrier["headers"], "tracestate")]
    ];
    if (plain4(carrier["_meta"])) pairs.push([carrier["_meta"]["traceparent"], carrier["_meta"]["tracestate"]]);
    if (plain4(carrier["metadata"])) pairs.push([carrier["metadata"]["traceparent"], carrier["metadata"]["tracestate"]]);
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
    if (!plain4(carrier)) continue;
    const candidate = nonEmpty(carrier["requestId"]) ?? nonEmpty(carrier["request_id"]) ?? readHeader(carrier["headers"], "x-request-id");
    if (candidate !== void 0 && REQUEST_ID_RE.test(candidate) && secretKinds(candidate).length === 0) return candidate;
  }
  if (fallbackId !== void 0) {
    const normalized = fallbackId.replace(/[^A-Za-z0-9_-]/g, "_");
    if (REQUEST_ID_RE.test(normalized) && secretKinds(normalized).length === 0) return normalized;
  }
  return `req_${randomUUID2().replaceAll("-", "")}`;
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
      if (!plain4(raw) || typeof raw["grantId"] !== "string" || raw["grantId"].trim() === "" || typeof raw["grantRev"] !== "number" || !Number.isInteger(raw["grantRev"]) || raw["grantRev"] < 0) {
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
  if (!plain4(principal.actor) || typeof principal.actor.kind !== "string" || !ACTOR_KINDS.has(principal.actor.kind)) {
    malformedPrincipal("actor must have kind person, agent, service or operator");
  }
  if (principal.agent !== void 0 && principal.agent !== null) {
    if (!plain4(principal.agent) || principal.agent.kind !== "agent" || nonEmpty(principal.agent.id) === void 0) {
      malformedPrincipal('agent must be { kind: "agent", id }');
    }
    if (principal.actor.kind === "agent" && nonEmpty(principal.actor.id) !== principal.agent.id.trim()) {
      malformedPrincipal("agent.id does not match the acting agent actor");
    }
  }
  if (principal.onBehalfOf !== void 0 && principal.onBehalfOf !== null) {
    if (!plain4(principal.onBehalfOf) || principal.onBehalfOf.kind !== "person") {
      malformedPrincipal('onBehalfOf must be { kind: "person", id } or null');
    }
    if (principal.actor.kind === "person" && nonEmpty(principal.onBehalfOf.id) !== void 0) {
      malformedPrincipal("a person principal cannot carry onBehalfOf");
    }
  }
  if (principal.owner !== void 0 && principal.owner !== null) {
    if (!plain4(principal.owner) || principal.owner.kind !== "account" && principal.owner.kind !== "org" || nonEmpty(principal.owner.id) === void 0) {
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
  return plain4(value) && Array.isArray(value["events"]) ? value["events"].length : 0;
}
function successType(entry) {
  if (entry.item.plans === true) return "plugin.plan";
  return entry.item.class === "read" ? "plugin.read" : "plugin.commit";
}
function extractCostLines(value, pluginName, vendorId, defaultPriceVersion, trace) {
  if (!plain4(value) || !plain4(value["cost"])) return [];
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
      if (!plain4(item)) continue;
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
  const units = Array.isArray(rawCost["units"]) ? rawCost["units"].filter(plain4) : [];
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
      const mustWrite = entry.item.class !== "read" || failClosed === "all";
      if (!mustWrite) return;
      if (log === void 0 || !log.checkWritable()) {
        throw new RegisterError(
          refusal("UNAVAILABLE", `${name}.${entry.name} cannot run because the telemetry spool cannot be written`, "Make the plugin's telemetry spool writable, then try again.")
        );
      }
    },
    record(call) {
      const isAct = call.entry.item.class !== "read";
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
var plain5 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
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
function grantActions(environment) {
  const actions = {};
  for (const entry of environment.entries) if (entry.item.class !== "read") actions[grantAct(environment, entry)] = "required";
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
  return { agent: info.agent, rules: [...agent.data.permissions, ...info.permissions ?? []] };
}
async function verify(environment, wiring, request, entry, account) {
  const token = request["grant"];
  if (typeof token !== "string" || token === "") return { ok: false, refusal: refusal("GRANT_INVALID", "the grant is not a token", "Pass the grant the host signed, or use a permission ask."), code: "GRANT_MALFORMED" };
  const consumer = request["consumer"];
  if (typeof consumer !== "string" || consumer === "") return { ok: false, refusal: refusal("GRANT_INVALID", "the grant names no consumer", "Pass the consumer the grant was issued to."), code: "GRANT_CLAIMS_INVALID" };
  const checked = await verifyGrant({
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
    now: wiring.now?.() ?? Math.floor(Date.now() / 1e3),
    store: wiring.store
  });
  return checked.ok ? { ok: true, account: checked.claims.account } : { ok: false, refusal: refusal("GRANT_INVALID", checked.reason, "Ask the host to issue a fresh grant for this action and input."), code: checked.code };
}
async function invoke(context, environment, level, entry, wiring, raw, rpc, freshAsks, grantedCalls, bus) {
  let prepared;
  const callUUID = randomUUID3();
  const callID = `rpc:${callUUID}`;
  const trace = resolveCallTrace(
    { sessionID: "unknown", agent: "unknown", consumer: "unknown" },
    environment.telemetryWiring,
    [
      rpc,
      plain5(raw) ? { traceparent: raw["traceparent"], tracestate: raw["tracestate"] } : void 0
    ],
    `rpc_${callUUID}`
  );
  const started = performance.now();
  let recorded = false;
  try {
    if (!plain5(raw)) {
      throw new RegisterError(
        attachInputProblem(refusal("INPUT_INVALID", "the RPC envelope must be an object", `Pass {"sessionID":"<session>","input":<the method's input>}.`), {
          code: "invalid_type",
          path: "/",
          count: 1
        })
      );
    }
    const sessionID = raw["sessionID"];
    if (typeof sessionID !== "string" || sessionID === "") {
      throw new RegisterError(
        attachInputProblem(refusal("INPUT_INVALID", "the RPC envelope needs a sessionID", "Pass the session the call runs as."), {
          code: typeof sessionID !== "string" ? "invalid_type" : "too_small",
          path: "/sessionID",
          count: 1
        })
      );
    }
    trace.sessionID = sessionID;
    const input = raw["input"];
    if (!plain5(input)) {
      throw new RegisterError(
        attachInputProblem(refusal("INPUT_INVALID", "the RPC envelope needs an input object", "Pass the method's input as the envelope's input."), {
          code: "invalid_type",
          path: "/input",
          count: 1
        })
      );
    }
    const resolved = await rulesOf(context, sessionID);
    trace.agent = resolved.agent;
    trace.consumer = typeof raw["consumer"] === "string" && raw["consumer"] !== "" ? raw["consumer"] : resolved.agent;
    const messageID = "msg_rpc";
    const hostPrincipal = await resolveHostPrincipal(environment, { sessionID, agent: resolved.agent, messageID });
    applyHostPrincipal(trace, hostPrincipal);
    const nonRead = entry.item.class !== "read";
    if (entry.item.effect === "deny") {
      throw new RegisterError(declined(`${environment.name}.${entry.name} is off under the plugin's access setting`));
    }
    let gated = false;
    let fresh = false;
    let granted = false;
    let readAllowedBy = "rule";
    if (nonRead) {
      if (level === "read-only") {
        throw new RegisterError(declined(`${environment.name}.${entry.name} is a ${entry.item.class} and the plugin's access is read-only`));
      }
      if (raw["grant"] !== void 0) {
        if (wiring === void 0) throw new RegisterError(refusal("GRANT_INVALID", "this plugin has no grant verifier, so it cannot accept a grant", "Use a permission ask in a session, or configure the plugin's grant verifier."));
        prepared = prepareCall(entry, input, environment.accounts, environment.plans);
        trace.account = prepared.account;
        if (prepared.intent !== void 0) trace.intent = prepared.intent;
        const checked = await verify(environment, wiring, raw, entry, prepared.account);
        if (!checked.ok) {
          const failure = entry.item.commits !== void 0 && checked.code === "GRANT_ACCOUNT_MISMATCH" ? refusal("ACCOUNT_MISMATCH", "the grant names another account than the plan", "Issue the grant for the account the plan was made for.") : checked.refusal;
          throw new RegisterError(failure);
        }
        if (callEffect(environment.name, entry, prepared.account, resolved.rules) === "deny") {
          throw new RegisterError(declined(`${environment.name}.${entry.name} is denied for this session's agent`));
        }
        trace.allowedBy = "grant";
        granted = true;
      } else {
        prepared = prepareCall(entry, input, environment.accounts, environment.plans);
        trace.account = prepared.account;
        if (prepared.intent !== void 0) trace.intent = prepared.intent;
        const effect = callEffect(environment.name, entry, prepared.account, resolved.rules);
        if (effect === "allow") {
          await gate(context, environment.name, entry, { sessionID, agent: resolved.agent, messageID: "msg_rpc", id: callID, signal: rpc.signal }, prepared.account, { save: false });
          gated = true;
          throw new RegisterError(declined(`${environment.name}.${entry.name} is a ${entry.item.class} and an allow rule is not a confirmation for RPC`));
        }
        fresh = effect === "ask";
      }
    } else {
      prepared = prepareCall(entry, input, environment.accounts, environment.plans);
      trace.account = prepared.account;
      if (prepared.intent !== void 0) trace.intent = prepared.intent;
      readAllowedBy = callEffect(environment.name, entry, prepared.account, resolved.rules) === "ask" ? "ask" : "rule";
    }
    if (prepared === void 0) throw new RegisterError(refusal("UNAVAILABLE", "the RPC call prepared no input", "Try again; if it keeps failing, check the plugin's status."));
    if (!gated) {
      const source = { type: "tool", messageID: "msg_rpc", id: callID };
      if (fresh) freshAsks.add(callID);
      if (granted) grantedCalls.add(callID);
      try {
        await gate(context, environment.name, entry, { sessionID, agent: resolved.agent, messageID: "msg_rpc", id: callID, signal: rpc.signal }, prepared.account, { save: false, source });
        if (!granted) trace.allowedBy = nonRead ? "ask" : readAllowedBy;
      } catch (error) {
        throw new RegisterError(permissionRefusal(error, `${environment.name}.${entry.name}`));
      } finally {
        if (fresh) freshAsks.delete(callID);
        if (granted) grantedCalls.delete(callID);
      }
    }
    environment.telemetry.requireWritable(entry);
    const id = `rpc:${randomUUID3()}`;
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
      hostPrincipal
    );
    const answer = value === void 0 ? null : JSON.parse(JSON.stringify(value));
    recorded = true;
    await recordCallOutcome(environment, trace.sessionID, entry.name, void 0);
    environment.telemetry.record({ entry, door: "rpc", trace, outcome: "ok", durationMs: performance.now() - started, value: answer, replayed });
    return answer;
  } catch (error) {
    if (prepared?.reservation !== void 0) environment.plans.release(prepared.reservation);
    const own = refusalOf(error);
    const rawFailure = own ?? refusal("UNAVAILABLE", "the RPC call failed", "Try again; if it keeps failing, check the plugin's status.");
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
      ...failure.account === void 0 ? {} : { account: failure.account },
      ...failure.shortfall === void 0 ? {} : { shortfall: failure.shortfall }
    });
  }
}
async function installRpc(context, environment, level, wiring, bus) {
  const methods = {};
  const handlers = {};
  const freshAsks = /* @__PURE__ */ new Set();
  const grantedCalls = /* @__PURE__ */ new Set();
  for (const entry of environment.entries) {
    methods[entry.name] = { input: strictEnvelope(entry.input), output: trustedSchema(entry.output), errors: { failed: FAILED } };
    handlers[entry.name] = (raw, call) => invoke(context, environment, level, entry, wiring, raw, call, freshAsks, grantedCalls, bus);
  }
  const events = Object.fromEntries(Object.entries(busEvents(environment.name)).filter(([event]) => Object.hasOwn(environment.manifest.events, event)));
  const definition = { id: environment.name, methods, events };
  const hook = await context.permission.hook("evaluate", (event) => {
    if (event.source === void 0) return;
    if (freshAsks.has(event.source.id) && event.effect !== "deny") event.effect = "ask";
    else if (grantedCalls.has(event.source.id) && event.effect !== "deny") event.effect = "allow";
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
        prepared = prepareCall(entry, raw, environment.accounts, environment.plans);
        trace.account = prepared.account;
        if (prepared.intent !== void 0) trace.intent = prepared.intent;
        try {
          const resolved = await rulesOf(context, callContext.sessionID);
          effect = callEffect(environment.name, entry, prepared.account, resolved.rules);
        } catch {
        }
        await gate(context, environment.name, entry, callContext, prepared.account, {
          save: true,
          source: { type: "tool", messageID: callContext.messageID, id: callContext.id }
        });
        trace.allowedBy = effect === "ask" ? "ask" : "rule";
        environment.telemetry.requireWritable(entry);
        const { value, replayed } = await execute(environment, entry, prepared, toolCall(callContext, door, trace), bus, hostPrincipal);
        recorded = true;
        await recordCallOutcome(environment, callContext.sessionID, entry.name, void 0);
        environment.telemetry.record({ entry, door, trace, outcome: "ok", durationMs: performance.now() - started, value, replayed });
        const text = textAnswerOf(value);
        return text === void 0 ? { output: value, content: textOf(value) } : { output: value, content: text.content, ...text.metadata === void 0 ? {} : { metadata: text.metadata } };
      } catch (error) {
        if (prepared?.reservation !== void 0) environment.plans.release(prepared.reservation);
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
function assertNoSpoofedPrincipal(name, wiring) {
  const rawWiring = wiring;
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
  manifest = MANIFEST_SCHEMA.parse(manifest);
  const name = manifest.plugin.name;
  assertPluginName(name);
  assertNoSpoofedPrincipal(name, wiring);
  const options = context.options ?? {};
  const accounts = accountsFor(manifest, options);
  const access = await applyAccess(context, { manifest, options });
  if (access.problems.length > 0) {
    await access.dispose();
    throw new Error(access.problems.join("\n"));
  }
  return withCleanup([() => access.dispose()], async () => {
    const telemetry = createRegisterTelemetry(manifest, wiring.telemetry);
    const toolList = context.tool.list;
    const hostTools = toolList === void 0 ? void 0 : () => toolList.call(context.tool);
    const environment = prepare(manifest, handlers, accounts, access, async () => (await context.agent.list()).data, telemetry, wiring.telemetry, options, context.integration, context.principal, hostTools);
    let bus;
    const writer = () => bus;
    const rpc = await installRpc(context, environment, access.level, wiring.grant, writer);
    bus = createBus(name, rpc);
    return withCleanup([() => rpc.dispose()], async () => {
      const tools = await installTools(context, environment, writer);
      return {
        name,
        bus,
        async dispose() {
          await rpc.dispose().catch(() => void 0);
          await tools.dispose().catch(() => void 0);
          await access.dispose().catch(() => void 0);
        }
      };
    });
  });
}

// src/register/host.ts
function assertHost(context, manifest) {
  if (hostInRange(context.app.version)) return;
  throw new Error(
    `HOST_UNTESTED: ${manifest.plugin.name} supports ${manifest.plugin.host.opencode}, and OpenCode ${context.app.version} is outside it. Next step: install OpenCode 2.6.6.`
  );
}
export {
  COMMIT_INPUT,
  DECLINED_NEXT_STEP,
  PLAN_MAX_BYTES,
  PLAN_OUTPUT,
  RegisterError,
  assertHost,
  declined,
  methodEntries,
  refusal,
  refusalOf,
  register
};
