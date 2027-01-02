// @we-the-rebel-alliance/plugin-contract 0.8.4. Built by scripts/build.mjs; do not edit.
import {
  pick,
  pickProblemsForOutput
} from "./chunk-A3IPJPJU.js";
import {
  UNMEASURED_USAGE_NEXT,
  beginReadPolicy,
  checkCursorRecord,
  checkReportedUsage,
  compileReadPolicySource,
  failure,
  failureFromError,
  noRetryPaidFailure,
  readInputCollisionProblems,
  verifyCachedRead,
  verifyReadAt
} from "./chunk-G4APZZM5.js";
import {
  resolveSince
} from "./chunk-FK26UQGW.js";
import {
  detailRules,
  methodAction,
  probeRules,
  sessionRules
} from "./chunk-E3U7T4CF.js";
import {
  consentHash,
  findMethod,
  findSource,
  maxBytesOf
} from "./chunk-7KGBARF4.js";
import {
  checkOutput,
  isOutputName
} from "./chunk-3EJZFCFL.js";
import {
  DEFAULT_ALIAS
} from "./chunk-OEGEIO4J.js";
import {
  PAGE,
  probeResultProblems,
  resultProblems
} from "./chunk-JPGWPOYA.js";

// src/internal/account-input.ts
function accountInput(installed, account) {
  return installed.manifest.accounts === void 0 ? {} : { account };
}

// src/internal/read-policy-request.ts
var failed = (code, what, next) => ({ ok: false, failure: failure(code, what, next) });
var failedSnapshot = (code, what, next) => ({ ok: false, failure: failure(code, what, next) });
function isPlain(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}
function snapshotJson(value, what) {
  try {
    const text = JSON.stringify(value);
    if (text === void 0) return failedSnapshot("SCHEMA_VIOLATION", `${what} is not a JSON value`, "Pass JSON values only.");
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return failedSnapshot("SCHEMA_VIOLATION", `${what} cannot be snapshotted as JSON`, "Pass JSON values only.");
  }
}
function freezeJson(value) {
  if (Array.isArray(value)) {
    for (const item of value) freezeJson(item);
    return Object.freeze(value);
  }
  if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) freezeJson(item);
    return Object.freeze(value);
  }
  return value;
}
function snapshotTransportAnswer(value, what) {
  const snapshot = snapshotJson(value, what);
  if (!snapshot.ok) return snapshot;
  return { ok: true, value: freezeJson(snapshot.value) };
}
function snapshotContext(context) {
  if (!isPlain(context)) return failedSnapshot("SCHEMA_VIOLATION", "context must be an object", "Pass the host time, time zone and signed-in account context.");
  const now = context["now"];
  const copiedNow = now instanceof Date ? new Date(now.getTime()) : now;
  if (!(copiedNow instanceof Date && Number.isFinite(copiedNow.getTime())) && !(typeof copiedNow === "number" && Number.isFinite(copiedNow))) {
    return failedSnapshot("SCHEMA_VIOLATION", "context.now must be a date or number", "Pass the host time.");
  }
  if (typeof context["timeZone"] !== "string") return failedSnapshot("SCHEMA_VIOLATION", "context.timeZone must be an IANA time zone", "Pass the host time zone.");
  if (context["me"] !== void 0 && typeof context["me"] !== "string") return failedSnapshot("SCHEMA_VIOLATION", "context.me must be a string", "Pass the signed-in account owner id.");
  return {
    ok: true,
    value: {
      now: copiedNow,
      timeZone: context["timeZone"],
      ...context["me"] === void 0 ? {} : { me: context["me"] }
    }
  };
}
function freshHostTime(host) {
  let raw;
  if (host.now !== void 0) {
    try {
      raw = typeof host.now === "function" ? host.now() : void 0;
    } catch (error) {
      return { ok: false, failure: failureFromError(error) };
    }
  } else {
    raw = Date.now();
  }
  if (raw === void 0) return { ok: false, failure: failure("UNAVAILABLE", "the host has no valid clock", "Supply the authenticated host time.") };
  const millis = raw instanceof Date ? raw.getTime() : raw;
  if (typeof millis !== "number" || !Number.isFinite(millis)) return { ok: false, failure: failure("UNAVAILABLE", "the host clock is not a valid time", "Supply the authenticated host time.") };
  return { ok: true, value: millis };
}
var ATTACHMENT_KEYS = /* @__PURE__ */ new Set(["grantId", "destinationId", "selection", "cursor"]);
function validHostPolicy(hostPolicy) {
  if (!isPlain(hostPolicy)) return false;
  const authority = hostPolicy["authority"];
  if (!isPlain(authority) || typeof authority["resolve"] !== "function") return false;
  const metadata = hostPolicy["metadata"];
  return metadata === void 0 || typeof metadata === "function" || isPlain(metadata);
}
function snapshotPolicyReadCall(requestInput) {
  if (!isPlain(requestInput)) return failedSnapshot("PERMISSION_DENIED", "the read has no trusted read policy attachment", "Use the host's current read policy attachment.");
  const rawPolicy = requestInput.policy;
  if (!isPlain(rawPolicy)) {
    return failedSnapshot("PERMISSION_DENIED", "the read has no trusted read policy attachment", "Use the host's current read policy attachment.");
  }
  if (Object.keys(rawPolicy).some((key) => !ATTACHMENT_KEYS.has(key))) {
    return failedSnapshot("PERMISSION_DENIED", "the read policy attachment is forged", "Use only the host's request policy attachment fields.");
  }
  if (typeof rawPolicy["grantId"] !== "string" || rawPolicy["grantId"].length === 0) {
    return failedSnapshot("PERMISSION_DENIED", "the read policy attachment has no grant id", "Use the host's current read policy attachment.");
  }
  if (rawPolicy["destinationId"] !== void 0 && (typeof rawPolicy["destinationId"] !== "string" || rawPolicy["destinationId"].length === 0)) {
    return failedSnapshot("SCHEMA_VIOLATION", "policy.destinationId must be a non-empty string", "Pass the authenticated destination id.");
  }
  if (!validHostPolicy(requestInput.hostPolicy)) {
    return failedSnapshot("PERMISSION_DENIED", "the host has no trusted read policy attachment", "Enable current server-side read authority for this route.");
  }
  const installed = snapshotJson(requestInput.installed, "installed manifest");
  if (!installed.ok) return installed;
  if (!isPlain(installed.value) || !isPlain(installed.value["manifest"])) {
    return failedSnapshot("SCHEMA_VIOLATION", "installed must carry a manifest", "Pass the installed package manifest.");
  }
  const grant = snapshotJson(requestInput.grant, "grant");
  if (!grant.ok) return grant;
  if (!isPlain(grant.value)) return failedSnapshot("SCHEMA_VIOLATION", "grant must be an object", "Pass the active grant.");
  const context = snapshotContext(requestInput.context);
  if (!context.ok) return context;
  const params = requestInput.params === void 0 ? { ok: true, value: void 0 } : snapshotJson(requestInput.params, "params");
  if (!params.ok) return params;
  if (params.value !== void 0 && !isPlain(params.value)) return failedSnapshot("SCHEMA_VIOLATION", "params must be an object", "Pass only the params the source declares.");
  const scope = requestInput.scope === void 0 ? { ok: true, value: void 0 } : snapshotJson(requestInput.scope, "scope");
  if (!scope.ok) return scope;
  if (requestInput.pick !== void 0 && (!Array.isArray(requestInput.pick) || requestInput.pick.some((item) => typeof item !== "string"))) {
    return failedSnapshot("SCHEMA_VIOLATION", "pick must be a list of path strings", "Pass only paths of the source's output schema.");
  }
  const pick2 = requestInput.pick === void 0 ? void 0 : [...requestInput.pick];
  let selection;
  if (Object.hasOwn(rawPolicy, "selection") && rawPolicy["selection"] !== void 0) {
    const snapshot = snapshotJson(rawPolicy["selection"], "selection");
    if (!snapshot.ok) return snapshot;
    selection = snapshot.value;
  }
  let cursor;
  if (Object.hasOwn(rawPolicy, "cursor") && rawPolicy["cursor"] !== void 0) {
    const snapshot = snapshotJson(rawPolicy["cursor"], "cursor");
    if (!snapshot.ok) return snapshot;
    if (!isPlain(snapshot.value)) return failedSnapshot("CURSOR_INVALID", "the cursor record must be an object", "Reload the stored cursor record or restart from the beginning.");
    const record = snapshot.value;
    if (Object.keys(record).some((key) => key !== "cursor" && key !== "bindingHash" && key !== "expiresAt")) {
      return failedSnapshot("CURSOR_INVALID", "the cursor record carries unknown fields", "Reload the stored cursor record or restart from the beginning.");
    }
    if (typeof record["cursor"] !== "string" || record["cursor"].length === 0 || typeof record["bindingHash"] !== "string" || record["bindingHash"].length === 0) {
      return failedSnapshot("CURSOR_INVALID", "the cursor record is missing its cursor or binding hash", "Reload the stored cursor record or restart from the beginning.");
    }
    if (record["expiresAt"] !== void 0 && typeof record["expiresAt"] !== "string") {
      return failedSnapshot("CURSOR_INVALID", "the cursor record expiry must be a date-time string", "Reload the stored cursor record or restart from the beginning.");
    }
    cursor = record;
  }
  const value = {
    installed: installed.value,
    source: requestInput.source,
    grant: grant.value,
    consumer: requestInput.consumer,
    policy: {
      grantId: rawPolicy["grantId"],
      ...rawPolicy["destinationId"] === void 0 ? {} : { destinationId: rawPolicy["destinationId"] },
      ...selection === void 0 ? {} : { selection },
      ...cursor === void 0 ? {} : { cursor }
    },
    hostPolicy: requestInput.hostPolicy,
    ...scope.value === void 0 ? {} : { scope: scope.value },
    ...requestInput.cursor === void 0 ? {} : { cursor: requestInput.cursor },
    ...requestInput.since === void 0 ? {} : { since: requestInput.since },
    ...requestInput.limit === void 0 ? {} : { limit: requestInput.limit },
    ...requestInput.thumbnails === void 0 ? {} : { thumbnails: requestInput.thumbnails },
    ...params.value === void 0 ? {} : { params: params.value },
    ...pick2 === void 0 ? {} : { pick: pick2 },
    context: context.value,
    ...requestInput.traceparent === void 0 ? {} : { traceparent: requestInput.traceparent },
    ...requestInput.tracestate === void 0 ? {} : { tracestate: requestInput.tracestate },
    ...requestInput.signal === void 0 ? {} : { signal: requestInput.signal }
  };
  return { ok: true, value };
}
async function preparePolicyRead(requestInput) {
  const snapshot = snapshotPolicyReadCall(requestInput);
  if (!snapshot.ok) return { ok: false, failure: snapshot.failure };
  const request = snapshot.value;
  const { installed, grant, policy } = request;
  const source = findSource(installed.manifest, request.source);
  if (!source) return failed("UNAVAILABLE", `${installed.package} ${installed.version} declares no source ${request.source}`, "Check the source id against the installed plugin's manifest.");
  if (grant.disabled) return failed("SOURCE_DISABLED", `${source.id} is turned off for ${grant.consumer}`, "Turn the source on again to read it.");
  if (grant.consumer !== request.consumer) return failed("PERMISSION_DENIED", `the grant is ${grant.consumer}'s, not ${request.consumer}'s`, "Ask the person to grant this consumer the source.");
  if (grant.source !== source.id) return failed("PERMISSION_DENIED", `the grant is for ${grant.source}, not ${source.id}`, "Use the grant for the source being read.");
  if (grant.manifestHash !== installed.hash) return failed("PERMISSION_DENIED", `${source.id}'s manifest changed since the person consented`, "Ask the person to review the source and consent again.");
  if (request.scope !== void 0 || grant.scope !== void 0) {
    return failed("SCHEMA_VIOLATION", "a v2 read carries its selection in policy.selection, not scope", "Pass the discriminated whole or restricted selection.");
  }
  let metadata;
  try {
    metadata = typeof request.hostPolicy.metadata === "function" ? request.hostPolicy.metadata(source) : request.hostPolicy.metadata;
  } catch (error) {
    return { ok: false, failure: failureFromError(error) };
  }
  if (metadata !== void 0 && !isPlain(metadata)) {
    return failed("PERMISSION_DENIED", "the host read policy metadata is forged", "Use the host's reviewed read metadata.");
  }
  const compiled = compileReadPolicySource(source, metadata ?? {});
  if (!compiled.ok) return { ok: false, failure: compiled.failure };
  if (source.kind === "events") {
    if (request.params !== void 0 || request.pick !== void 0) return failed("SCHEMA_VIOLATION", "params and pick are for a snapshot source", "Pass cursor, since, limit and thumbnails to an events source.");
    if (request.thumbnails === true && compiled.value.thumbnails !== true && source.thumbnails !== true) {
      return failed("SCHEMA_VIOLATION", `${source.id} does not declare thumbnails`, "Ask for thumbnails only from a source that declares them.");
    }
  } else {
    if (request.cursor !== void 0 || request.since !== void 0 || request.limit !== void 0 || request.thumbnails !== void 0) {
      return failed("SCHEMA_VIOLATION", "cursor, since, limit and thumbnails are for an events source", "Pass params and pick to a snapshot source.");
    }
    if (request.pick !== void 0 && (isOutputName(source.output) || source.outputSchema !== void 0)) {
      const problems = pickProblemsForOutput(source.output, request.pick, source.outputSchema);
      if (problems.length > 0) return failed("SCHEMA_VIOLATION", problems.join("; "), "Pick only paths of the source's output schema.");
    }
  }
  if (request.limit !== void 0 && !(typeof request.limit === "number" && Number.isInteger(request.limit) && request.limit > 0)) {
    return failed("SCHEMA_VIOLATION", "limit must be a positive integer", "Pass a positive limit for an events read.");
  }
  let resolvedSince;
  if (source.kind === "events" && request.since !== void 0) {
    const since = resolveSince(request.since, request.context);
    if (!since.ok) return failed("SCHEMA_VIOLATION", since.problems.join("; "), "Pass since as a relative time such as -7d, or an ISO date-time.");
    resolvedSince = since.value;
  }
  if (request.cursor !== void 0) {
    if (policy.cursor === void 0) return failed("CURSOR_INVALID", "a v2 cursor needs its stored binding record", "Restart the source from the beginning; never reuse an unbound cursor.");
    if (policy.cursor.cursor !== request.cursor) return failed("CURSOR_INVALID", "the stored cursor record does not match the supplied cursor", "Reload the stored cursor record or restart from the beginning.");
  } else if (policy.cursor !== void 0) {
    return failed("SCHEMA_VIOLATION", "a stored cursor record was supplied without a cursor", "Pass the cursor and its stored record together.");
  }
  const feed = {};
  if (resolvedSince !== void 0) feed["since"] = resolvedSince;
  if (request.limit !== void 0) feed["limit"] = request.limit;
  if (request.thumbnails === true) feed["thumbnails"] = true;
  if (request.cursor !== void 0) feed["cursor"] = request.cursor;
  if (request.pick !== void 0) feed["pick"] = [...request.pick];
  const begun = await beginReadPolicy({
    source: compiled.value,
    authority: request.hostPolicy.authority,
    plugin: installed.manifest.plugin.name,
    package: installed.package,
    version: installed.version,
    manifestHash: installed.hash,
    consentHash: consentHash(installed.manifest),
    consumer: request.consumer,
    account: grant.account,
    grantId: policy.grantId,
    ...policy.destinationId === void 0 ? {} : { destinationId: policy.destinationId },
    ...policy.selection === void 0 ? {} : { selection: policy.selection },
    ...request.params === void 0 ? {} : { params: request.params },
    context: request.context,
    feed
  });
  if (!begun.ok) return { ok: false, failure: begun.failure };
  const plan = begun.value;
  if (policy.cursor !== void 0 && request.cursor !== void 0) {
    const clock = freshHostTime(request.hostPolicy.authority);
    if (!clock.ok) return { ok: false, failure: clock.failure };
    const cursor = checkCursorRecord(plan.cursorBinding, policy.cursor, clock.value);
    if (!cursor.ok) return { ok: false, failure: cursor.failure };
  }
  const fixed = cloneJson(compiled.value.input ?? {});
  const collisions = readInputCollisionProblems({ source: compiled.value, params: plan.params, feed });
  if (collisions.length > 0) return failed("SCHEMA_VIOLATION", collisions.join("; "), "Fix the source input or parameter names.");
  const input = { ...fixed, ...accountInput(installed, plan.account) };
  if (plan.selection.kind === "restricted") input["scope"] = cloneJson(plan.selection.values);
  let methodInput;
  if (source.kind === "events") {
    if (resolvedSince !== void 0) input["since"] = resolvedSince;
    if (request.cursor !== void 0) input["cursor"] = request.cursor;
    if (request.limit !== void 0) input["limit"] = request.limit;
    if (request.thumbnails === true) input["thumbnails"] = true;
    methodInput = input;
  } else {
    methodInput = { ...plan.params, ...input };
  }
  return {
    ok: true,
    value: {
      plan,
      source,
      input: methodInput,
      options: {
        ...request.limit === void 0 ? {} : { limit: request.limit },
        ...request.pick === void 0 ? {} : { pick: request.pick },
        ...request.thumbnails === void 0 ? {} : { thumbnails: request.thumbnails }
      },
      feed
    }
  };
}
async function verifyPolicyCheckpoint(authority, plan, checkpoint, _staleNow) {
  return verifyReadAt(authority, plan, checkpoint);
}
async function verifyPolicyCache(authority, plan, cacheKey, _staleNow) {
  return verifyCachedRead(authority, plan, cacheKey);
}
async function settleReadAtDelivery(authority, plan, sourceCost, answer) {
  const delivery = await verifyReadAt(authority, plan, "delivery");
  if (!delivery.ok) {
    return { ok: false, failure: sourceCost.class === "free" ? delivery.failure : noRetryPaidFailure(delivery.failure) };
  }
  if (sourceCost.class === "free") return { ok: true };
  const hostUsage = delivery.value.usage;
  if (hostUsage === void 0) {
    return {
      ok: false,
      failure: failure("SCHEMA_VIOLATION", "the host returned no authenticated measured usage for this exact invocation", UNMEASURED_USAGE_NEXT)
    };
  }
  const reported = checkReportedUsage(sourceCost, isPlain(answer) ? answer["cost"] : void 0, hostUsage.usd_micros);
  if (reported !== void 0) return { ok: false, failure: reported };
  return { ok: true };
}

// src/read.ts
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
function paidRouteRefusal(source, route) {
  if (source.cost.class === "free") return void 0;
  return failure(
    "BUDGET_EXCEEDED",
    `${source.id} is a paid (${source.cost.class}) source, and no authenticated host cost authority and measured usage are available for ${route}`,
    "Use a paid source read with authenticated host authority, or do not use this paid path."
  );
}
function checkAnswer(source, account, answer) {
  const size = bytes(answer);
  if (size > maxBytesOf(source)) return failure("TOO_LARGE", `${source.id} answered ${size} bytes, over its ${maxBytesOf(source)}`, "Read a smaller window or fewer items.");
  if (!plain(answer)) return failure("SCHEMA_VIOLATION", `${source.id} answered something that is not an object`, "Report it to the plugin's maintainers.");
  if (answer["trust"] !== "untrusted") return failure("SCHEMA_VIOLATION", `${source.id}'s answer is not marked trust: "untrusted"`, "Report it to the plugin's maintainers.");
  if (answer["account"] !== void 0 && answer["account"] !== account) {
    return failure("ACCOUNT_MISMATCH", `${source.id} answered for another account than the one granted`, "Sign the plugin in to the granted account, or ask the person to grant this one.");
  }
  return void 0;
}
async function statusAliases(host, installed) {
  if (host.status === void 0) {
    return { ok: false, failure: failure("UNAVAILABLE", `${installed.package} does not expose its status`, "The host must read the plugin's status before it can fence an account.") };
  }
  let answer;
  try {
    answer = await host.status({ package: installed.package });
  } catch (error) {
    return { ok: false, failure: failureFromError(error) };
  }
  if (!plain(answer) || !Array.isArray(answer["accounts"])) {
    return { ok: false, failure: failure("UNAVAILABLE", `${installed.package}'s status does not list its accounts`, "The host must read the plugin's status before it can fence an account.") };
  }
  const aliases = [];
  for (const account of answer["accounts"]) {
    if (!plain(account) || typeof account["alias"] !== "string" || account["alias"] === "") {
      return { ok: false, failure: failure("UNAVAILABLE", `${installed.package}'s status has an account without an alias`, "The host must read the plugin's status before it can fence an account.") };
    }
    aliases.push(account["alias"]);
  }
  const unique = [...new Set(aliases)];
  if (unique.length === 0 && installed.manifest.accounts !== void 0) {
    return { ok: false, failure: failure("UNAVAILABLE", `${installed.package}'s status lists no accounts`, "The host must read a status with the plugin's declared accounts before it can fence one.") };
  }
  return { ok: true, value: unique.length === 0 ? [DEFAULT_ALIAS] : unique };
}
async function fencedCall(host, rules, call, title, beforeCall) {
  if (!rules.ok) return { ok: false, failure: failure("PERMISSION_DENIED", rules.problems.join("; "), "Fix the source's declaration or the grant."), dispatched: false };
  let session;
  let dispatched = false;
  try {
    session = await host.openSession({ rules: rules.value, title });
    if (beforeCall !== void 0) {
      const checked = await beforeCall();
      if (!checked.ok) return { ...checked, dispatched: false };
    }
    dispatched = true;
    const raw = await host.call({ ...call, sessionID: session.sessionID });
    const captured = snapshotTransportAnswer(raw, "the read answer");
    if (!captured.ok) return { ...captured, dispatched: true };
    return { ok: true, answer: captured.value, dispatched: true };
  } catch (error) {
    return { ok: false, failure: failureFromError(error), dispatched };
  } finally {
    await session?.close().catch(() => void 0);
  }
}
async function readUnderPolicy(host, request) {
  const prepared = await preparePolicyRead({
    installed: request.installed,
    source: request.source,
    grant: request.grant,
    consumer: request.consumer,
    policy: request.policy,
    hostPolicy: request.hostPolicy,
    ...request.scope === void 0 ? {} : { scope: request.scope },
    ...request.cursor === void 0 ? {} : { cursor: request.cursor },
    ...request.since === void 0 ? {} : { since: request.since },
    ...request.limit === void 0 ? {} : { limit: request.limit },
    ...request.thumbnails === void 0 ? {} : { thumbnails: request.thumbnails },
    ...request.params === void 0 ? {} : { params: request.params },
    ...request.pick === void 0 ? {} : { pick: request.pick },
    context: request.context
  });
  if (!prepared.ok) return { ok: false, failure: prepared.failure };
  const { plan, source, input, options } = prepared.value;
  const authority = request.hostPolicy.authority;
  const dispatch = await verifyPolicyCheckpoint(authority, plan, "dispatch");
  if (!dispatch.ok) return { ok: false, failure: dispatch.failure };
  const accounts = await statusAliases(host, request.installed);
  if (!accounts.ok) return { ok: false, failure: accounts.failure };
  const called = await fencedCall(
    host,
    sessionRules(source, request.grant, accounts.value),
    {
      package: request.installed.package,
      method: plan.source.method,
      input,
      ...source.cost.class === "free" ? {} : { invocationId: plan.invocationId },
      ...request.traceparent === void 0 ? {} : { traceparent: request.traceparent },
      ...request.tracestate === void 0 ? {} : { tracestate: request.tracestate },
      ...request.signal ? { signal: request.signal } : {}
    },
    `${request.consumer} reads ${source.id}`,
    async () => {
      const current = await verifyPolicyCheckpoint(authority, plan, "dispatch");
      return current.ok ? { ok: true } : { ok: false, failure: current.failure };
    }
  );
  if (!called.ok) {
    if (source.cost.class !== "free" && called.dispatched) {
      const settled2 = await settleReadAtDelivery(authority, plan, source.cost, void 0);
      if (!settled2.ok) return { ok: false, failure: settled2.failure };
      return { ok: false, failure: noRetryPaidFailure(called.failure) };
    }
    return { ok: false, failure: called.failure };
  }
  const answer = called.answer;
  const accepted = acceptAnswer(source, plan.account, answer, options);
  if (!accepted.ok) {
    if (source.cost.class === "free") return accepted;
    const settled2 = await settleReadAtDelivery(authority, plan, source.cost, answer);
    if (!settled2.ok) return { ok: false, failure: settled2.failure };
    return { ok: false, failure: noRetryPaidFailure(accepted.failure) };
  }
  const settled = await settleReadAtDelivery(authority, plan, source.cost, answer);
  if (!settled.ok) return { ok: false, failure: settled.failure };
  return accepted;
}
async function read(host, requestInput) {
  const hostPolicy = host?.policy;
  const snapshot = snapshotPolicyReadCall({ ...requestInput, hostPolicy });
  if (!snapshot.ok) return { ok: false, failure: snapshot.failure };
  return readUnderPolicy(host, snapshot.value);
}
function acceptAnswer(source, account, answer, options = {}) {
  const problem = checkAnswer(source, account, answer);
  if (problem) return { ok: false, failure: problem };
  const value = answer;
  if (source.kind === "events") {
    const problems = resultProblems(value, options.limit ?? PAGE.max, maxBytesOf(source), {
      ...options.thumbnails === true ? { thumbnails: true } : {},
      ...source.urlHosts === void 0 ? {} : { urlHosts: source.urlHosts },
      ...source.urlSchemes === void 0 ? {} : { urlSchemes: source.urlSchemes }
    });
    if (problems.length > 0) {
      return { ok: false, failure: failure("SCHEMA_VIOLATION", `${source.id}'s page breaks the events contract: ${problems.slice(0, 3).join("; ")}`, "Report it to the plugin's maintainers.") };
    }
    const expectedSource = source.input?.["source"];
    if (typeof expectedSource === "string" && value["source"] !== expectedSource) {
      return { ok: false, failure: failure("SCHEMA_VIOLATION", `${source.id}'s page names source ${JSON.stringify(value["source"])} instead of ${expectedSource}`, "Report it to the plugin's maintainers.") };
    }
    return { ok: true, kind: "events", page: value };
  }
  if (isOutputName(source.output) || source.outputSchema !== void 0) {
    const checked = checkOutput(source.output, value["data"], source.outputSchema);
    if (!checked.ok) return { ok: false, failure: failure("SCHEMA_VIOLATION", `${source.id}'s data breaks the ${source.output} schema: ${checked.problems.slice(0, 3).join("; ")}`, "Report it to the plugin's maintainers.") };
  }
  if (typeof value["asOf"] !== "string" || !Number.isFinite(Date.parse(value["asOf"]))) {
    return { ok: false, failure: failure("SCHEMA_VIOLATION", `${source.id}'s snapshot has no asOf time`, "Report it to the plugin's maintainers.") };
  }
  let picked = value["data"];
  if (options.pick !== void 0) {
    const kept = pick(picked, options.pick);
    picked = kept.ok ? kept.data : {};
  }
  return {
    ok: true,
    kind: "snapshot",
    snapshot: { data: picked, asOf: value["asOf"], ...value["cost"] === void 0 ? {} : { cost: value["cost"] }, trust: "untrusted" }
  };
}
function detailFields(source, detailId, event) {
  const detail = source.details?.find((entry) => entry.id === detailId);
  if (!detail) return { ok: false, problems: [`${source.id} declares no detail read ${detailId}`] };
  const fields = {};
  const problems = [];
  for (const field of detail.from) {
    if (event[field] === void 0 || event[field] === null) problems.push(`the event has no ${field} for ${detailId}`);
    else fields[field] = event[field];
  }
  return problems.length === 0 ? { ok: true, value: fields } : { ok: false, problems };
}
async function readDetail(host, request) {
  const { installed } = request;
  const source = findSource(installed.manifest, request.source);
  if (!source) return { ok: false, failure: failure("UNAVAILABLE", `${installed.package} declares no source ${request.source}`, "Check the source id.") };
  const detail = source.details?.find((entry) => entry.id === request.detail);
  if (!detail) return { ok: false, failure: failure("UNAVAILABLE", `${source.id} declares no detail read ${request.detail}`, "Check the detail id against the source's manifest.") };
  if (!plain(request.event)) {
    return { ok: false, failure: failure("SCHEMA_VIOLATION", `${detail.id} needs an event object`, "Pass the event returned by the source.") };
  }
  const fields = detailFields(source, request.detail, request.event);
  if (!fields.ok) {
    return { ok: false, failure: failure("SCHEMA_VIOLATION", fields.problems.join("; "), "Pass an event carrying every field the detail's from list names.") };
  }
  const hostPolicy = host?.policy;
  if (request.policy === void 0 || hostPolicy === void 0) {
    const paidRefusal = paidRouteRefusal(source, "detail reads");
    if (paidRefusal !== void 0) return { ok: false, failure: paidRefusal };
  }
  const prepared = await preparePolicyRead({
    installed: request.installed,
    source: request.source,
    grant: request.grant,
    consumer: request.consumer,
    policy: request.policy,
    hostPolicy,
    context: request.context ?? { now: /* @__PURE__ */ new Date(), timeZone: "UTC" }
  });
  if (!prepared.ok) return { ok: false, failure: prepared.failure };
  const { plan } = prepared.value;
  const authority = hostPolicy.authority;
  const dispatch = await verifyPolicyCheckpoint(authority, plan, "dispatch");
  if (!dispatch.ok) return { ok: false, failure: dispatch.failure };
  const accounts = await statusAliases(host, request.installed);
  if (!accounts.ok) return { ok: false, failure: accounts.failure };
  const called = await fencedCall(
    host,
    detailRules(source, request.detail, request.grant, accounts.value),
    {
      package: request.installed.package,
      method: detail.method,
      input: { ...fields.value, ...accountInput(request.installed, plan.account) },
      ...source.cost.class === "free" ? {} : { invocationId: plan.invocationId },
      ...request.traceparent === void 0 ? {} : { traceparent: request.traceparent },
      ...request.tracestate === void 0 ? {} : { tracestate: request.tracestate },
      ...request.signal ? { signal: request.signal } : {}
    },
    `${request.consumer} reads ${detail.id}`,
    async () => {
      const current = await verifyPolicyCheckpoint(authority, plan, "dispatch");
      return current.ok ? { ok: true } : { ok: false, failure: current.failure };
    }
  );
  if (!called.ok) {
    if (source.cost.class !== "free" && called.dispatched) {
      const settled2 = await settleReadAtDelivery(authority, plan, source.cost, void 0);
      if (!settled2.ok) return { ok: false, failure: settled2.failure };
      return { ok: false, failure: noRetryPaidFailure(called.failure) };
    }
    return { ok: false, failure: called.failure };
  }
  const answer = called.answer;
  const problem = checkAnswer(source, plan.account, answer);
  if (problem) {
    if (source.cost.class === "free") return { ok: false, failure: problem };
    const settled2 = await settleReadAtDelivery(authority, plan, source.cost, answer);
    if (!settled2.ok) return { ok: false, failure: settled2.failure };
    return { ok: false, failure: noRetryPaidFailure(problem) };
  }
  const settled = await settleReadAtDelivery(authority, plan, source.cost, answer);
  if (!settled.ok) return { ok: false, failure: settled.failure };
  return { ok: true, answer };
}
async function probe(host, request) {
  const source = findSource(request.installed.manifest, request.source);
  if (!source) return { ok: false, failure: failure("UNAVAILABLE", `${request.installed.package} declares no source ${request.source}`, "Check the source id.") };
  const paidRefusal = paidRouteRefusal(source, "probe calls");
  if (paidRefusal !== void 0) return { ok: false, failure: paidRefusal };
  const method = findMethod(request.installed.manifest, "probe");
  if (method === void 0) return { ok: false, failure: failure("PERMISSION_DENIED", `${request.installed.package} declares no probe method`, "Declare probe in the manifest's methods.") };
  const operations = method.operations ?? [];
  const name = typeof source.input?.["source"] === "string" ? { source: source.input["source"] } : {};
  const accounts = await statusAliases(host, request.installed);
  if (!accounts.ok) return { ok: false, failure: accounts.failure };
  const called = await fencedCall(
    host,
    probeRules(source, request.account, operations, methodAction(request.installed.manifest.plugin.name, "probe"), accounts.value),
    {
      package: request.installed.package,
      method: "probe",
      input: { ...name, account: request.account },
      ...request.traceparent === void 0 ? {} : { traceparent: request.traceparent },
      ...request.tracestate === void 0 ? {} : { tracestate: request.tracestate },
      ...request.signal ? { signal: request.signal } : {}
    },
    `probe ${source.id}`
  );
  if (!called.ok) return called;
  const answer = called.answer;
  if (plain(answer) && answer["owner"] === null) {
    return { ok: false, failure: failure("NEEDS_SIGN_IN", `${source.id} is not signed in`, "Sign the plugin in to the account you mean. A probe refuses with NEEDS_SIGN_IN; it never answers owner: null.") };
  }
  if (plain(answer) && typeof answer["account"] === "string" && answer["account"] !== request.account) return { ok: false, failure: failure("ACCOUNT_MISMATCH", `${source.id} is signed in to another account`, "Sign the plugin in to the account you mean.") };
  const problems = probeResultProblems(answer, { ...typeof source.input?.["source"] === "string" ? { source: source.input["source"] } : {}, account: request.account });
  if (problems.length > 0) {
    return { ok: false, failure: failure("SCHEMA_VIOLATION", `${source.id}'s probe answer is not the contract's: ${problems[0]}`, "Report it to the plugin's maintainers.") };
  }
  return { ok: true, answer };
}

export {
  accountInput,
  snapshotTransportAnswer,
  snapshotPolicyReadCall,
  preparePolicyRead,
  verifyPolicyCheckpoint,
  verifyPolicyCache,
  settleReadAtDelivery,
  statusAliases,
  read,
  acceptAnswer,
  detailFields,
  readDetail,
  probe
};
