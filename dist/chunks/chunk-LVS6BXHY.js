// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.10. Built by scripts/build.mjs; do not edit.
import {
  canonicalJson,
  validator
} from "./chunk-7EOJZZGQ.js";
import {
  _enum,
  array,
  discriminatedUnion,
  literal,
  number,
  object,
  record,
  string,
  union,
  unknown
} from "./chunk-TC7K63WA.js";

// src/host-work.ts
import { createHash } from "node:crypto";
var DECISIONS_PRESS_ROUTES = Object.freeze({
  capabilities: "/v1/capabilities",
  claim: "/v1/outbox/claim",
  waiting: "/v1/outbox/{id}/waiting",
  receipt: "/v1/outbox/{id}/receipt"
});
var HOST_WORK_ROUTES = Object.freeze({
  list: "/v1/host-work",
  waiting: "/v1/host-work/{id}/waiting",
  result: "/v1/host-work/{id}/result"
});
var HOST_WORK_KINDS = ["read", "act_preview", "act_commit"];
var HOST_WORK_CONSUMERS = ["decisions", "artifacts"];
var HOST_WORK_ORIGIN_TYPES = ["card", "page"];
var HOST_WORK_OUTCOMES = ["confirmed", "failed", "declined", "uncertain"];
var HOST_WORK_WAKE_REASONS = ["visit", "user"];
var SHA256_HASH = /^sha256:[0-9a-f]{64}$/;
var ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?Z$/;
var MAX_JCS_DEPTH = 64;
var MAX_JCS_NODES = 1e5;
function hasValidIsoUtc(value) {
  const match = ISO_UTC.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return false;
  const parsed = new Date(ms);
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() + 1 === month && parsed.getUTCDate() === day && parsed.getUTCHours() === hour && parsed.getUTCMinutes() === minute && parsed.getUTCSeconds() === second;
}
function hasLoneSurrogate(text) {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code >= 55296 && code <= 56319) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 56320 && next <= 57343)) return true;
      index++;
    } else if (code >= 56320 && code <= 57343) {
      return true;
    }
  }
  return false;
}
function snapshotStrictJson(value, path, seen, depth, budget) {
  if (depth > MAX_JCS_DEPTH) throw new TypeError(`${path}: nesting depth exceeds ${MAX_JCS_DEPTH}`);
  budget.nodes += 1;
  if (budget.nodes > MAX_JCS_NODES) throw new TypeError(`${path}: JSON node count exceeds ${MAX_JCS_NODES}`);
  if (value === null) return null;
  switch (typeof value) {
    case "boolean":
      return value;
    case "number":
      if (!Number.isFinite(value)) throw new TypeError(`${path}: non-finite numbers are not valid RFC 8785 JCS values`);
      return value === 0 ? 0 : value;
    case "string":
      if (hasLoneSurrogate(value)) throw new TypeError(`${path}: lone UTF-16 surrogates are not valid RFC 8785 JCS strings`);
      return value;
    case "object":
      break;
    default:
      throw new TypeError(`${path}: ${typeof value} is not a valid JSON value`);
  }
  const obj = value;
  if (seen.has(obj)) throw new TypeError(`${path}: cyclic values are not valid JSON`);
  seen.add(obj);
  try {
    if (Array.isArray(value)) {
      if (value.length > MAX_JCS_NODES - budget.nodes) {
        throw new TypeError(`${path}: JSON node count exceeds ${MAX_JCS_NODES}`);
      }
      const out2 = new Array(value.length);
      for (let index = 0; index < value.length; index++) {
        if (!Object.hasOwn(value, index)) throw new TypeError(`${path}[${index}]: sparse arrays are not valid JSON`);
        out2[index] = snapshotStrictJson(value[index], `${path}[${index}]`, seen, depth + 1, budget);
      }
      return out2;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new TypeError(`${path}: only plain objects are valid JSON values`);
    }
    const out = /* @__PURE__ */ Object.create(null);
    for (const key of Object.keys(value)) {
      if (hasLoneSurrogate(key)) throw new TypeError(`${path}.${key}: lone UTF-16 surrogates are not valid JCS keys`);
      out[key] = snapshotStrictJson(value[key], `${path}.${key}`, seen, depth + 1, budget);
    }
    return out;
  } finally {
    seen.delete(obj);
  }
}
function pressChoiceCanonicalJson(choice) {
  if (typeof choice !== "object" || choice === null || Array.isArray(choice)) {
    throw new TypeError("pressChoiceCanonicalJson: choice must be a plain object");
  }
  const choiceProto = Object.getPrototypeOf(choice);
  if (choiceProto !== Object.prototype && choiceProto !== null) {
    throw new TypeError("pressChoiceCanonicalJson: choice must be a plain object");
  }
  const account = choice.account;
  const action = choice.action;
  const input = choice.input;
  const plugin = choice.plugin;
  const pluginVersion = choice.pluginVersion;
  if (typeof account !== "string" || typeof action !== "string" || typeof plugin !== "string") {
    throw new TypeError("pressChoiceCanonicalJson: account, action and plugin must be strings");
  }
  if (pluginVersion !== null && typeof pluginVersion !== "string") {
    throw new TypeError("pressChoiceCanonicalJson: pluginVersion must be a string or null");
  }
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new TypeError("pressChoiceCanonicalJson: input must be a plain object");
  }
  const projected = {
    account,
    action,
    input,
    plugin,
    pluginVersion
  };
  const snapshot = snapshotStrictJson(projected, "choice", /* @__PURE__ */ new Set(), 0, { nodes: 0 });
  return canonicalJson(snapshot);
}
function pressChoiceDigest(choice) {
  const canonical = pressChoiceCanonicalJson(choice);
  return `sha256:${createHash("sha256").update(canonical, "utf8").digest("hex")}`;
}
var isoUtcSchema = string().regex(ISO_UTC, "must be a valid ISO-8601 UTC timestamp").refine(hasValidIsoUtc, "must be a valid calendar ISO-8601 UTC timestamp");
var hashSchema = string().regex(SHA256_HASH, "must be sha256:<64 lowercase hex digits>");
var pressProofSchema = object({
  workId: string().min(1),
  action: string().min(1),
  inputHash: hashSchema,
  account: string().min(1),
  pressedBy: string().min(1),
  iat: number().int().nonnegative(),
  exp: number().int().nonnegative(),
  jti: string().min(1).optional(),
  kid: string().min(1).optional()
}).strict().refine((proof) => proof.exp > proof.iat, "exp must be greater than iat");
var originSchema = object({
  type: _enum(HOST_WORK_ORIGIN_TYPES),
  id: string().min(1),
  ownerPrincipalId: string().min(1),
  consentHash: hashSchema.optional()
}).strict();
var requestSchema = object({
  package: string().min(1),
  version: string().min(1),
  manifestHash: hashSchema.optional(),
  source: string().min(1).optional(),
  action: string().min(1).optional(),
  account: string().min(1),
  input: record(string(), unknown()).optional(),
  planId: string().min(1).optional(),
  scope: record(string(), union([string(), array(string())])).optional(),
  cursor: string().min(1).optional(),
  since: string().min(1).optional(),
  pressProof: pressProofSchema.optional()
}).strict();
var envelopeSchema = object({
  id: string().min(1),
  kind: _enum(HOST_WORK_KINDS),
  consumer: _enum(HOST_WORK_CONSUMERS),
  workerId: string().min(1),
  attemptCount: number().int().min(1),
  lockedUntil: isoUtcSchema,
  origin: originSchema,
  request: requestSchema,
  createdAt: isoUtcSchema,
  expiresAt: isoUtcSchema
}).strict().superRefine((env, ctx) => {
  if (env.kind === "read" && env.request.source === void 0) {
    ctx.addIssue({ code: "custom", path: ["request", "source"], message: "read work requires request.source" });
  }
  if ((env.kind === "act_preview" || env.kind === "act_commit") && env.request.action === void 0) {
    ctx.addIssue({ code: "custom", path: ["request", "action"], message: `${env.kind} work requires request.action` });
  }
  if (env.kind === "act_commit" && env.request.pressProof === void 0) {
    ctx.addIssue({ code: "custom", path: ["request", "pressProof"], message: "act_commit work requires request.pressProof" });
  }
  if (env.kind !== "act_commit" && env.request.pressProof !== void 0) {
    ctx.addIssue({ code: "custom", path: ["request", "pressProof"], message: `request.pressProof is only valid on act_commit work, not ${env.kind}` });
  }
  if (env.request.pressProof !== void 0) {
    if (env.request.pressProof.workId !== env.id) {
      ctx.addIssue({ code: "custom", path: ["request", "pressProof", "workId"], message: "pressProof.workId must match envelope id" });
    }
    if (env.request.action !== void 0 && env.request.pressProof.action !== env.request.action) {
      ctx.addIssue({ code: "custom", path: ["request", "pressProof", "action"], message: "pressProof.action must match request.action" });
    }
    if (env.request.pressProof.account !== env.request.account) {
      ctx.addIssue({ code: "custom", path: ["request", "pressProof", "account"], message: "pressProof.account must match request.account" });
    }
  }
  if (Date.parse(env.expiresAt) <= Date.parse(env.createdAt)) {
    ctx.addIssue({ code: "custom", path: ["expiresAt"], message: "expiresAt must be after createdAt" });
  }
});
var waitingSchema = object({
  id: string().min(1),
  workerId: string().min(1),
  attemptCount: number().int().min(1),
  lockedUntil: isoUtcSchema
}).strict();
var resultBase = {
  id: string().min(1),
  workerId: string().min(1),
  attemptCount: number().int().min(1),
  idempotencyKey: string().min(1)
};
var resultSchema = discriminatedUnion("outcome", [
  object({
    ...resultBase,
    outcome: literal("confirmed"),
    data: unknown().optional(),
    answer: unknown().optional(),
    next: string().min(1).optional()
  }).strict(),
  object({
    ...resultBase,
    outcome: literal("failed"),
    code: string().min(1),
    message: string().min(1),
    next: string().min(1).optional(),
    retryAfterSec: number().finite().nonnegative().optional()
  }).strict(),
  object({
    ...resultBase,
    outcome: literal("declined"),
    reason: string().min(1),
    next: string().min(1).optional()
  }).strict(),
  object({
    ...resultBase,
    outcome: literal("uncertain"),
    code: string().min(1),
    message: string().min(1),
    reconcileBy: literal("holder"),
    next: string().min(1).optional()
  }).strict()
]);
var HOST_WORK_ENVELOPE_SCHEMA = validator("host-work.envelope", envelopeSchema);
var HOST_WORK_WAITING_SCHEMA = validator("host-work.waiting", waitingSchema);
var HOST_WORK_RESULT_SCHEMA = validator("host-work.result", resultSchema);
function isHostWorkEnvelope(value) {
  return envelopeSchema.safeParse(value).success;
}
function isHostWorkWaiting(value) {
  return waitingSchema.safeParse(value).success;
}
function isHostWorkResult(value) {
  return resultSchema.safeParse(value).success;
}

export {
  DECISIONS_PRESS_ROUTES,
  HOST_WORK_ROUTES,
  HOST_WORK_KINDS,
  HOST_WORK_CONSUMERS,
  HOST_WORK_ORIGIN_TYPES,
  HOST_WORK_OUTCOMES,
  HOST_WORK_WAKE_REASONS,
  pressChoiceCanonicalJson,
  pressChoiceDigest,
  HOST_WORK_ENVELOPE_SCHEMA,
  HOST_WORK_WAITING_SCHEMA,
  HOST_WORK_RESULT_SCHEMA,
  isHostWorkEnvelope,
  isHostWorkWaiting,
  isHostWorkResult
};
