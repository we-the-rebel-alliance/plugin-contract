// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.10. Built by scripts/build.mjs; do not edit.
import {
  accountInput,
  statusAliases
} from "./chunk-HHKBMCJS.js";
import {
  failure,
  failureFromError
} from "./chunk-DD4ALU2N.js";
import {
  actSessionRules
} from "./chunk-MPP3MHCE.js";
import {
  findAction,
  findMethod
} from "./chunk-YRTEZMKR.js";
import {
  MAX_BYTES_DEFAULT
} from "./chunk-PU4HC2UY.js";
import {
  problemsOf
} from "./chunk-7EOJZZGQ.js";
import {
  fromJSONSchema
} from "./chunk-LLPJXQ7V.js";

// src/internal/execution/cost.ts
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function reject(code, what, next) {
  return { ok: false, code, what, next };
}
function usdMicrosOf(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return void 0;
  if (value === 0) return 0;
  const text = String(value);
  const match = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text);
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
function parseAmount(value, role) {
  if (!plain(value)) {
    return reject("SCHEMA_VIOLATION", "the cost must be an object with usd_micros or usd", "Pass a monetary USD amount as { usd_micros: <non-negative integer> }.");
  }
  for (const key of Object.keys(value)) {
    if (key !== "usd_micros" && key !== "usd" && key !== "currency" && key !== "kind") {
      return reject("SCHEMA_VIOLATION", "the cost carries an unknown field", "Pass only usd_micros or usd, optional currency and optional kind.");
    }
  }
  if (value["kind"] !== void 0) {
    if (typeof value["kind"] !== "string") return reject("SCHEMA_VIOLATION", "cost.kind must be a string", "Use a cost kind for the required bound or measured role.");
    const kind = value["kind"];
    const valid = role === "bound" ? kind === "bound" || kind === "estimate" || kind === "estimated" : kind === "measured" || kind === "actual" || kind === "usage";
    if (!valid) {
      return reject("SCHEMA_VIOLATION", "cost.kind does not match the required cost semantics", role === "bound" ? "Mark a preview cost as bound, estimate or estimated." : "Mark measured usage as measured, actual or usage.");
    }
  }
  if (value["currency"] !== void 0) {
    if (typeof value["currency"] !== "string") return reject("SCHEMA_VIOLATION", "cost.currency must be a string", "Use currency USD or omit it.");
    if (value["currency"] !== "USD") return reject("UNAVAILABLE", "the cost currency is not supported", "Use an explicit USD cost in whole USD micros.");
  }
  const hasMicros = Object.hasOwn(value, "usd_micros") && value["usd_micros"] !== void 0;
  const hasUsd = Object.hasOwn(value, "usd") && value["usd"] !== void 0;
  if (hasMicros && hasUsd) return reject("SCHEMA_VIOLATION", "the cost must not carry both usd_micros and usd", "State the amount once, in usd_micros or exact usd.");
  if (!hasMicros && !hasUsd) return reject("UNAVAILABLE", "the cost shape is unknown; refusing to continue", "Supply usd_micros or an exact usd amount.");
  if (hasMicros) {
    const micros2 = value["usd_micros"];
    if (typeof micros2 !== "number" || !Number.isSafeInteger(micros2) || micros2 < 0) {
      return reject("SCHEMA_VIOLATION", "cost.usd_micros must be a non-negative whole number of USD micros", "Pass a non-negative safe integer in usd_micros.");
    }
    return { ok: true, micros: micros2 };
  }
  const micros = usdMicrosOf(value["usd"]);
  if (micros === void 0) {
    return reject("SCHEMA_VIOLATION", "cost.usd must convert to a whole number of USD micros without rounding", "Pass a finite non-negative USD amount whose decimal value is exact in USD micros.");
  }
  return { ok: true, micros };
}
var UNKNOWN_COST_KEYS = /* @__PURE__ */ new Set(["kind", "unit", "limit", "estimate", "note"]);
var UNKNOWN_COST_UNIT_MAX = 40;
var UNKNOWN_COST_NOTE_MAX = 160;
function parseUnknownUnitCost(value) {
  if (!plain(value)) {
    return reject("SCHEMA_VIOLATION", "an unknown-price cost must be an object with kind unknown and unit", 'Pass { kind: "unknown", unit: "<unit>" } with optional limit, estimate and note.');
  }
  for (const key of Object.keys(value)) {
    if (key === "usd" || key === "usd_micros") {
      return reject("SCHEMA_VIOLATION", `an unknown-price cost must not carry ${key}`, "Use kind unknown with its unit; never state a USD amount for an unknown price.");
    }
    if (key === "currency") {
      return reject("SCHEMA_VIOLATION", "an unknown-price cost must not carry currency", "Use kind unknown with its unit and omit currency.");
    }
    if (!UNKNOWN_COST_KEYS.has(key)) {
      return reject("SCHEMA_VIOLATION", "the unknown-price cost carries an unknown field", "Pass only kind, unit, optional limit, optional estimate and optional note.");
    }
  }
  if (value["kind"] !== "unknown") {
    return reject("SCHEMA_VIOLATION", 'the unknown-price cost kind must be "unknown"', 'Set kind to "unknown" with a non-empty unit.');
  }
  const unit = value["unit"];
  if (typeof unit !== "string" || unit.length < 1 || unit.length > UNKNOWN_COST_UNIT_MAX || unit.trim() === "" || /[\u0000-\u001f\u007f]/.test(unit)) {
    return reject("SCHEMA_VIOLATION", `cost.unit must be a non-empty string of at most ${UNKNOWN_COST_UNIT_MAX} characters`, "Name the vendor unit such as credits, bytes or minutes.");
  }
  const checked = { kind: "unknown", unit };
  for (const field of ["limit", "estimate"]) {
    const held = value[field];
    if (held === void 0) continue;
    if (typeof held !== "number" || !Number.isFinite(held) || held < 0) {
      return reject("SCHEMA_VIOLATION", `cost.${field} must be a finite non-negative number`, `Pass cost.${field} as a finite non-negative number in the vendor unit.`);
    }
    checked[field] = held;
  }
  const note = value["note"];
  if (note !== void 0) {
    if (typeof note !== "string" || note.length > UNKNOWN_COST_NOTE_MAX) {
      return reject("SCHEMA_VIOLATION", `cost.note must be a string of at most ${UNKNOWN_COST_NOTE_MAX} characters`, "Keep the unknown-price note short.");
    }
    checked.note = note;
  }
  return { ok: true, value: checked };
}
function parseCostBoundMicros(value) {
  if (value === void 0 || value === null) {
    return reject("UNAVAILABLE", "the cost bound is unknown; refusing to continue", "Supply an explicit USD micros upper bound before retrying.");
  }
  if (plain(value) && value["kind"] === "unknown") {
    const unknown = parseUnknownUnitCost(value);
    if (!unknown.ok) return unknown;
    return reject("UNAVAILABLE", "an unknown-price cost is not an exact USD bound; refusing to continue", "Supply an explicit USD micros upper bound before retrying.");
  }
  return parseAmount(value, "bound");
}
function parseSpendCostBound(value, options = {}) {
  if (value === void 0 || value === null) {
    return reject("UNAVAILABLE", "the cost bound is unknown; refusing to continue", "Supply an explicit USD micros upper bound before retrying.");
  }
  if (plain(value) && value["kind"] === "unknown") {
    const unknown = parseUnknownUnitCost(value);
    if (!unknown.ok) return unknown;
    if (options.allowUnknown !== true) {
      return reject("UNAVAILABLE", "an unknown-price cost is not accepted with a host execution authority", "Supply an explicit USD micros upper bound before retrying.");
    }
    return { ok: true, kind: "unknown", cost: unknown.value };
  }
  const exact = parseAmount(value, "bound");
  return exact.ok ? { ok: true, kind: "usd", micros: exact.micros } : exact;
}
function spendCostSummary(value) {
  const unknown = parseUnknownUnitCost(value);
  if (unknown.ok) {
    const parts = [`unit ${unknown.value.unit}`];
    if (unknown.value.limit !== void 0) parts.push(`limit ${unknown.value.limit}`);
    if (unknown.value.estimate !== void 0) parts.push(`estimate ${unknown.value.estimate}`);
    return `price unknown: ${parts.join(", ")}`;
  }
  const exact = parseCostBoundMicros(value);
  if (exact.ok) return `exact USD ${exact.micros} micros`;
  return void 0;
}
function parseMeasuredAmountMicros(value) {
  return parseAmount(value, "measured");
}
function parseHostCostCeiling(value) {
  if (value === void 0 || value === null) {
    return reject("UNAVAILABLE", "the host cost ceiling is unknown; refusing to dispatch", "Authenticate an exact USD micros cost ceiling before this spending action.");
  }
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isSafeInteger(value) || value < 0) {
    return reject("SCHEMA_VIOLATION", "the host cost ceiling must be a non-negative whole number of USD micros", "Authenticate maxCostUsdMicros as a non-negative safe integer.");
  }
  return { ok: true, micros: value };
}

// src/act.ts
var plain2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var refused = (code, what, next) => ({ ok: false, failure: failure(code, what, next) });
var bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
var CONFIRM_LIMIT = 20;
function schemaProblems(schema, data) {
  let checked;
  try {
    checked = fromJSONSchema(schema).safeParse(data);
  } catch {
    return ["the act's schema is not a JSON Schema this package can check"];
  }
  return checked.success ? [] : problemsOf(checked.error).slice(0, 3);
}
function confirmProblems(answer) {
  const problems = [];
  const reaches = answer["reaches"];
  if (reaches !== void 0) {
    if (!Array.isArray(reaches) || reaches.length > CONFIRM_LIMIT) {
      problems.push(`reaches must be a list of at most ${CONFIRM_LIMIT}`);
    } else {
      for (const [index, party] of reaches.entries()) {
        if (!plain2(party) || typeof party["id"] !== "string" || party["id"].length === 0 || party["id"].length > 320) {
          problems.push(`reaches[${index}].id must be 1 to 320 characters`);
        } else if (party["label"] !== void 0 && (typeof party["label"] !== "string" || party["label"].length > 200)) {
          problems.push(`reaches[${index}].label must be at most 200 characters`);
        }
      }
    }
  }
  const changes = answer["changes"];
  if (changes !== void 0) {
    if (!Array.isArray(changes) || changes.length > CONFIRM_LIMIT || changes.some((change) => typeof change !== "string" || change.length === 0 || change.length > 500)) {
      problems.push(`changes must be a list of at most ${CONFIRM_LIMIT} sentences, each 1 to 500 characters`);
    }
  }
  return problems;
}
function checkAnswer(act2, account, answer, phase, allowUnknownCost) {
  let size;
  try {
    size = bytes(answer);
  } catch {
    return failure("SCHEMA_VIOLATION", `${act2.id} answered a value that is not JSON`, "Report it to the plugin's maintainers.");
  }
  const limit = MAX_BYTES_DEFAULT;
  if (size > limit) return failure("TOO_LARGE", `${act2.id} answered ${size} bytes, over its ${limit}`, "Ask the plugin to answer a smaller preview.");
  if (!plain2(answer)) return failure("SCHEMA_VIOLATION", `${act2.id} answered something that is not an object`, "Report it to the plugin's maintainers.");
  if (answer["trust"] !== "untrusted") return failure("SCHEMA_VIOLATION", `${act2.id}'s answer is not marked trust: "untrusted"`, "Report it to the plugin's maintainers.");
  if (answer["account"] !== void 0 && answer["account"] !== account) {
    return failure("ACCOUNT_MISMATCH", `${act2.id} answered for another account than the one granted`, "Sign the plugin in to the granted account, or ask the person to grant this one.");
  }
  if (!Object.hasOwn(answer, "output")) return failure("SCHEMA_VIOLATION", `${act2.id}'s answer has no output`, "Report it to the plugin's maintainers.");
  const output = schemaProblems(act2.output, answer["output"]);
  if (output.length > 0) return failure("SCHEMA_VIOLATION", `${act2.id}'s output breaks its schema: ${output.join("; ")}`, "Report it to the plugin's maintainers.");
  const confirm = confirmProblems(answer);
  if (confirm.length > 0) return failure("SCHEMA_VIOLATION", `${act2.id}'s answer cannot be shown: ${confirm.join("; ")}`, "Report it to the plugin's maintainers.");
  if (act2.effects.includes("spend") && (phase === "preview" || answer["cost"] !== void 0)) {
    const bound = parseSpendCostBound(answer["cost"], { allowUnknown: allowUnknownCost });
    if (!bound.ok) return failure(bound.code, bound.what, bound.next);
  }
  return void 0;
}
function planProblems(act2, answer) {
  const planId = answer["planId"];
  if (typeof planId !== "string" || planId.length === 0) {
    return failure("SCHEMA_VIOLATION", `${act2.id}'s preview answered no planId`, "Report it to the plugin's maintainers.");
  }
  const method = answer["method"];
  if (method !== act2.commit) {
    return failure(
      "SCHEMA_VIOLATION",
      `${act2.id}'s preview names ${typeof method === "string" ? `"${method}"` : "no method"} as the method that commits it, and ${act2.commit} does`,
      "Report it to the plugin's maintainers."
    );
  }
  return void 0;
}
function answerOf(value) {
  return {
    trust: "untrusted",
    output: value["output"],
    ...value["reaches"] === void 0 ? {} : { reaches: value["reaches"] },
    ...value["changes"] === void 0 ? {} : { changes: value["changes"] },
    ...value["cost"] === void 0 ? {} : { cost: value["cost"] },
    ...value["account"] === void 0 ? {} : { account: value["account"] }
  };
}
async function fencedCall(host, rules, call, title) {
  if (!rules.ok) return { ok: false, failure: failure("PERMISSION_DENIED", rules.problems.join("; "), "Fix the act's declaration or the grant.") };
  let session;
  try {
    session = await host.openSession({ rules: rules.value, title });
    return { ok: true, answer: await host.call({ ...call, sessionID: session.sessionID }) };
  } catch (error) {
    return { ok: false, failure: failureFromError(error) };
  } finally {
    await session?.close().catch(() => void 0);
  }
}
function commitValues(act2, request) {
  if (request.input !== void 0) {
    return { failure: failure("SCHEMA_VIOLATION", `a commit of ${act2.id} takes only { planId }, and this request carries input`, "Pass the planId the preview answered; the grant names the input when one is supplied.") };
  }
  const { planId, grantToken } = request;
  if (typeof planId !== "string" || planId.length === 0) {
    return {
      failure: failure(
        "PERMISSION_DENIED",
        `committing ${act2.id} needs the planId its preview answered`,
        "Preview the act, ask the person, then commit with the planId the preview answered."
      )
    };
  }
  if (grantToken !== void 0 && (typeof grantToken !== "string" || grantToken.length === 0)) {
    return {
      failure: failure(
        "GRANT_INVALID",
        `a supplied grant for ${act2.id} must be a non-empty host-signed action grant`,
        "Pass the grant the host signed, or omit grantToken so the plugin's own permission question asks the person."
      )
    };
  }
  return { planId, ...grantToken === void 0 ? {} : { grantToken } };
}
function actSessionTitle(act2, verb, changes) {
  const summary = changes !== void 0 && changes.length > 0 ? changes.join("; ") : act2.description;
  const text = `${verb} ${act2.id}: ${act2.title}. ${summary}`.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return text.length <= 240 ? text : `${text.slice(0, 239)}\u2026`;
}
async function act(host, request) {
  const { installed, grant } = request;
  const declared = findAction(installed.manifest, request.action);
  if (!declared) return refused("UNAVAILABLE", `${installed.package} ${installed.version} declares no act ${request.action}`, "Check the act id against the installed plugin's manifest.");
  if (request.phase !== "preview" && request.phase !== "commit") {
    return refused("SCHEMA_VIOLATION", "an act is previewed or committed", "Pass phase preview or commit.");
  }
  if (grant.disabled) return refused("SOURCE_DISABLED", `${declared.id} is turned off for ${grant.consumer}`, "Turn the act on again to preview or commit it.");
  if (grant.consumer !== request.consumer) return refused("PERMISSION_DENIED", `the grant is ${grant.consumer}'s, not ${request.consumer}'s`, "Ask the person to grant this consumer the act.");
  if (grant.action !== declared.id) return refused("PERMISSION_DENIED", `the grant is for ${grant.action}, not ${declared.id}`, "Use the grant for this act.");
  if (grant.manifestHash !== installed.hash) {
    return refused("PERMISSION_DENIED", `${declared.id}'s manifest changed since the person consented`, "Ask the person to review the action and consent again.");
  }
  const preview = findMethod(installed.manifest, declared.preview);
  const commit = findMethod(installed.manifest, declared.commit);
  if (preview === void 0 || commit === void 0) {
    const missing = preview === void 0 ? declared.preview : declared.commit;
    return refused("UNAVAILABLE", `${installed.package} ${installed.version} declares no method ${missing} for ${declared.id}`, "Check the act's declaration against the installed plugin's manifest.");
  }
  if (request.phase === "preview" && preview.plans !== true) {
    return refused("PLAN_INVALID", `${declared.id}'s preview method ${declared.preview} is not declared plans: true`, `Declare ${declared.preview} with plans: true so it answers the planId that commits the act.`);
  }
  if (request.phase === "commit") {
    const values = commitValues(declared, request);
    if ("failure" in values) return { ok: false, failure: values.failure };
    const accounts2 = await statusAliases(host, installed);
    if (!accounts2.ok) return { ok: false, failure: accounts2.failure };
    const called2 = await fencedCall(
      host,
      actSessionRules(installed.manifest, declared, grant, "commit", accounts2.value),
      {
        package: installed.package,
        method: declared.commit,
        input: { planId: values.planId },
        ...values.grantToken === void 0 ? {} : { grant: values.grantToken },
        consumer: request.consumer,
        ...request.traceparent === void 0 ? {} : { traceparent: request.traceparent },
        ...request.tracestate === void 0 ? {} : { tracestate: request.tracestate },
        ...request.signal ? { signal: request.signal } : {}
      },
      actSessionTitle(declared, "Commits", request.changes)
    );
    if (!called2.ok) return { ok: false, failure: called2.failure };
    const problem2 = checkAnswer(declared, grant.account, called2.answer, "commit", request.grantToken === void 0);
    if (problem2) return { ok: false, failure: problem2 };
    return { ok: true, phase: "commit", result: answerOf(called2.answer) };
  }
  if (request.input !== void 0 && !plain2(request.input)) {
    return refused("SCHEMA_VIOLATION", "an act's input must be an object", "Pass the input the act's schema describes.");
  }
  const inputProblems = schemaProblems(declared.input, request.input ?? {});
  if (inputProblems.length > 0) return refused("SCHEMA_VIOLATION", inputProblems.join("; "), "Pass only the input the act's schema describes.");
  const accounts = await statusAliases(host, installed);
  if (!accounts.ok) return { ok: false, failure: accounts.failure };
  const called = await fencedCall(
    host,
    actSessionRules(installed.manifest, declared, grant, "preview", accounts.value),
    {
      package: installed.package,
      method: declared.preview,
      // The logical consumer is bound across the preview and commit sessions; the door binds it to the plan.
      consumer: request.consumer,
      // A plugin that declares no accounts is sent no `account` (#154); one that takes an account gets the granted one.
      input: { ...request.input ?? {}, ...preview.accounts === "optional" ? accountInput(installed, grant.account) : {} },
      ...request.traceparent === void 0 ? {} : { traceparent: request.traceparent },
      ...request.tracestate === void 0 ? {} : { tracestate: request.tracestate },
      ...request.signal ? { signal: request.signal } : {}
    },
    actSessionTitle(declared, "Previews")
  );
  if (!called.ok) return { ok: false, failure: called.failure };
  const problem = checkAnswer(declared, grant.account, called.answer, "preview", request.grantToken === void 0);
  if (problem) return { ok: false, failure: problem };
  const answer = called.answer;
  const plan = planProblems(declared, answer);
  if (plan) return { ok: false, failure: plan };
  return { ok: true, phase: "preview", preview: { ...answerOf(answer), planId: answer["planId"], method: answer["method"] } };
}

export {
  parseUnknownUnitCost,
  parseCostBoundMicros,
  parseSpendCostBound,
  spendCostSummary,
  parseMeasuredAmountMicros,
  parseHostCostCeiling,
  act
};
