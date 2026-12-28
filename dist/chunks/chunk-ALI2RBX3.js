// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.10. Built by scripts/build.mjs; do not edit.

// src/telemetry/subject.ts
import { randomBytes } from "node:crypto";
var SUBJECT_KINDS = ["tenant", "acct", "org", "host", "agent", "session", "turn", "call", "routine", "device"];
var PSEUDONYM_KINDS = ["tenant", "acct", "org", "host", "agent", "session", "turn", "call", "routine", "device", "ip", "ref"];
var TRACEPARENT = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
var ZERO_TRACE = /^0{32}$/;
var ZERO_SPAN = /^0{16}$/;
var TRACESTATE_TEXT = /^[\x21-\x7e](?:[\x20-\x7e]{0,510}[\x21-\x7e])?$/;
function nonZeroHex(bytes) {
  for (; ; ) {
    const hex = randomBytes(bytes).toString("hex");
    if (!/^0+$/.test(hex)) return hex;
  }
}
function isTraceparent(value) {
  if (typeof value !== "string") return false;
  const match = TRACEPARENT.exec(value);
  if (match === null) return false;
  const [, version, traceId, spanId] = match;
  return version !== "ff" && !ZERO_TRACE.test(traceId) && !ZERO_SPAN.test(spanId);
}
function isTracestate(value) {
  return typeof value === "string" && TRACESTATE_TEXT.test(value);
}
function parseTraceparent(value) {
  if (!isTraceparent(value)) throw new TypeError(`telemetry: "${value}" is not a W3C traceparent`);
  const [, , traceId = "", spanId = "", flags = "00"] = TRACEPARENT.exec(value) ?? [];
  return { traceparent: value, traceId, spanId, flags: Number.parseInt(flags, 16) };
}
function formatTraceparent(traceId, spanId, flags) {
  const flag = (flags & 255).toString(16).padStart(2, "0");
  const value = `00-${traceId}-${spanId}-${flag}`;
  if (!isTraceparent(value)) throw new TypeError("telemetry: traceId, spanId or flags are not valid");
  return value;
}
function traceIdOf(traceparent) {
  return isTraceparent(traceparent) ? TRACEPARENT.exec(traceparent)?.[2] : void 0;
}
function startTraceparent() {
  return `00-${nonZeroHex(16)}-${nonZeroHex(8)}-01`;
}
function continueTraceparent(parent) {
  const parsed = parseTraceparent(parent);
  return formatTraceparent(parsed.traceId, nonZeroHex(8), parsed.flags);
}
function traceHeaders(trace) {
  if (!isTraceparent(trace.traceparent)) return {};
  return {
    traceparent: trace.traceparent,
    ...isTracestate(trace.tracestate) ? { tracestate: trace.tracestate } : {}
  };
}
var STRIPPED_EXTERNAL_HEADERS = ["traceparent", "tracestate", "baggage", "x-request-id"];
function stripTraceHeaders(headers) {
  const result = new Headers(headers);
  for (const name of STRIPPED_EXTERNAL_HEADERS) result.delete(name);
  return result;
}
function hostMatchesPattern(hostname, pattern) {
  const host = hostname.toLowerCase();
  const rule = pattern.toLowerCase().trim();
  if (rule === "") return false;
  if (rule.startsWith("*.")) {
    const suffix = rule.slice(2);
    return host.length > suffix.length + 1 && host.endsWith(`.${suffix}`);
  }
  return host === rule;
}
function isBrickTarget(urlText, origins, hosts) {
  let parsed;
  try {
    parsed = new URL(urlText);
  } catch {
    return false;
  }
  if (origins.some((origin) => {
    try {
      return new URL(origin).origin === parsed.origin;
    } catch {
      return false;
    }
  })) return true;
  return hosts.some((pattern) => hostMatchesPattern(parsed.hostname, pattern));
}
function createBrickFetch(trace, options = {}) {
  const transport = options.fetch ?? globalThis.fetch;
  const origins = options.brickOrigins ?? [];
  const hosts = options.brickHosts ?? [];
  const activeTrace = traceHeaders(trace);
  return async (input, init) => {
    const urlText = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const incomingHeaders = new Headers(input instanceof Request ? input.headers : void 0);
    if (init?.headers !== void 0) {
      new Headers(init.headers).forEach((value, key) => incomingHeaders.set(key, value));
    }
    const headers = stripTraceHeaders(incomingHeaders);
    if (isBrickTarget(urlText, origins, hosts)) {
      if (activeTrace["traceparent"] !== void 0) headers.set("traceparent", activeTrace["traceparent"]);
      if (activeTrace["tracestate"] !== void 0) headers.set("tracestate", activeTrace["tracestate"]);
    }
    if (input instanceof Request) {
      return transport(new Request(input, { ...init, headers }));
    }
    return transport(input, { ...init, headers });
  };
}

export {
  SUBJECT_KINDS,
  PSEUDONYM_KINDS,
  isTraceparent,
  isTracestate,
  parseTraceparent,
  formatTraceparent,
  traceIdOf,
  startTraceparent,
  continueTraceparent,
  traceHeaders,
  stripTraceHeaders,
  createBrickFetch
};
