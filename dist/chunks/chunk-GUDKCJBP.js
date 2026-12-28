// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.10. Built by scripts/build.mjs; do not edit.
import {
  traceHeaders
} from "./chunk-ALI2RBX3.js";
import {
  AUDIENCE_NAME,
  SERVICE_HOST_CAPABILITIES,
  SERVICE_PROTOCOL
} from "./chunk-PU4HC2UY.js";
import {
  secretKinds
} from "./chunk-BSCEQHFQ.js";

// src/service.ts
var DEFAULT_SERVICE_BRIDGE_SYMBOL = "opencode.plugin.services";
var SERVICE_TICKET_URL_ENV = "OPENCODE_SERVICE_TICKET_URL";
var SERVICE_TICKET_AUTH_ENV = "OPENCODE_SERVICE_TICKET_AUTH";
var ADDRESS_NAME = /^[a-z][a-z0-9._-]{0,63}$/;
var AGENT_PRINCIPAL = /^agt_[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
var PROJECT_ID = /^prj_[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
var DEFAULT_TIMEOUT_MS = 1e4;
var MAX_ERROR_TEXT = 200;
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function nonEmptyString(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed === "" ? void 0 : trimmed;
}
function fail(code, what, next) {
  const cleanWhat = what.replace(/[.\s]+$/u, "");
  return { ok: false, code, what: cleanWhat, next, message: `${code}: ${cleanWhat}. Next step: ${next}` };
}
function safeDetail(raw) {
  const text = typeof raw === "string" ? raw : raw instanceof Error ? raw.message : "";
  const line = text.replace(/[\u0000-\u001f\u007f]+/gu, " ").replace(/\s+/gu, " ").trim();
  if (line === "") return "";
  const secrets = secretKinds(line);
  if (secrets.length > 0) return `(redacted ${secrets.join(", ")})`;
  return line.length <= MAX_ERROR_TEXT ? line : `${line.slice(0, MAX_ERROR_TEXT - 1)}\u2026`;
}
function optionValue(options, key) {
  if (options === void 0) return void 0;
  return nonEmptyString(options[key]);
}
function readServiceBridge(name) {
  try {
    const found = globalThis[Symbol.for(name)];
    if (!plain(found)) return void 0;
    if (typeof found["serviceTicket"] !== "function" && typeof found["ticket"] !== "function" && typeof found["renew"] !== "function") return void 0;
    return found;
  } catch {
    return void 0;
  }
}
function requestProblem(request) {
  if (typeof request.service !== "string" || !AUDIENCE_NAME.test(request.service)) return "service must be a lowercase service id such as messaging";
  if (typeof request.name !== "string" || !ADDRESS_NAME.test(request.name)) return "name must be a stable lowercase address name of at most 64 characters";
  if (typeof request.agent !== "string" || !AGENT_PRINCIPAL.test(request.agent)) return "agent must be an agent principal id such as agt_0123456789abcdef";
  if (request.project !== void 0 && (nonEmptyString(request.project) === void 0 || !PROJECT_ID.test(nonEmptyString(request.project)))) return "project must be a project id such as prj_0123456789abcdef";
  if (request.scope !== void 0 && nonEmptyString(request.scope) === void 0) return "scope must be a non-empty string when supplied";
  return void 0;
}
function normalisedRequest(request) {
  const project = nonEmptyString(request.project);
  const scope = nonEmptyString(request.scope);
  return {
    service: request.service.trim(),
    name: request.name.trim(),
    agent: request.agent.trim(),
    ...project === void 0 ? {} : { project },
    ...scope === void 0 ? {} : { scope },
    ...request.renew === true ? { renew: true } : {},
    ...request.traceparent === void 0 ? {} : { traceparent: request.traceparent },
    ...request.tracestate === void 0 ? {} : { tracestate: request.tracestate },
    ...request.signal === void 0 ? {} : { signal: request.signal }
  };
}
function parseTicketPayload(payload, request, nowMs) {
  if (typeof payload === "string") {
    const ticket = payload.trim();
    if (ticket === "") return void 0;
    return { ok: true, value: { ticket, tokenType: "Bearer", service: request.service, name: request.name, agent: request.agent } };
  }
  if (!plain(payload)) return void 0;
  const rawTicket = nonEmptyString(payload["ticket"]) ?? nonEmptyString(payload["accessToken"]) ?? nonEmptyString(payload["access_token"]) ?? nonEmptyString(payload["token"]);
  if (rawTicket === void 0) return void 0;
  let expiresAt;
  if (typeof payload["expiresAt"] === "number" && Number.isFinite(payload["expiresAt"])) {
    expiresAt = payload["expiresAt"] > 1e12 ? Math.floor(payload["expiresAt"] / 1e3) : payload["expiresAt"];
  } else if (typeof payload["expires_at"] === "number" && Number.isFinite(payload["expires_at"])) {
    expiresAt = payload["expires_at"] > 1e12 ? Math.floor(payload["expires_at"] / 1e3) : payload["expires_at"];
  } else if (typeof payload["expires_in"] === "number" && Number.isFinite(payload["expires_in"])) {
    expiresAt = Math.floor(nowMs / 1e3) + Math.max(0, Math.floor(payload["expires_in"]));
  }
  const service = nonEmptyString(payload["service"]);
  const name = nonEmptyString(payload["name"]);
  const agent = nonEmptyString(payload["agent"]);
  const project = nonEmptyString(payload["project"]);
  const scope = nonEmptyString(payload["scope"]);
  return {
    ok: true,
    value: {
      ticket: rawTicket,
      tokenType: "Bearer",
      service: service ?? request.service,
      name: name ?? request.name,
      agent: agent ?? request.agent,
      ...project === void 0 ? {} : { project },
      ...scope === void 0 ? {} : { scope },
      ...expiresAt === void 0 ? {} : { expiresAt }
    }
  };
}
function confirmTicket(parsed, request) {
  if (!parsed.ok) return parsed;
  const value = parsed.value;
  if (value.service !== request.service || value.name !== request.name || value.agent !== request.agent) {
    return fail(
      "PERMISSION_DENIED",
      `the host issued a service ticket for another identity than ${request.service}/${request.name} for ${request.agent}`,
      "Ask the host owner or operator to issue tickets for the declared service address and agent principal."
    );
  }
  if (request.project !== void 0 && value.project !== request.project) {
    return fail(
      "PERMISSION_DENIED",
      `the host did not confirm a service ticket scoped to project ${request.project} for ${request.service}`,
      "Request the project-scoped ticket through a host that verifies project membership, or omit project."
    );
  }
  return parsed;
}
function parseBrokerBody(text, contentType) {
  const trimmed = text.trim();
  if (trimmed === "") return void 0;
  if (contentType !== null && contentType.toLowerCase().includes("text/event-stream")) {
    let last;
    for (const line of text.split(/\r?\n/)) {
      const match = /^data:\s?(.*)$/.exec(line);
      if (match === null) continue;
      const value = match[1].trim();
      if (value !== "" && value !== "[DONE]") last = value;
    }
    if (last === void 0) return void 0;
    try {
      return JSON.parse(last);
    } catch {
      return last;
    }
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
}
function classifyHostError(error, request, fromBridge, allowStructuredDetail = false) {
  const status = plain(error) && typeof error["status"] === "number" ? error["status"] : void 0;
  const rawCode = plain(error) && typeof error["code"] === "string" ? error["code"].trim() : "";
  const upper = rawCode.toUpperCase();
  const lower = rawCode.toLowerCase();
  const isStructuredFailure = allowStructuredDetail && plain(error) && error["ok"] === false;
  const detail = isStructuredFailure ? safeDetail(error["what"] ?? error["message"] ?? error["error"]) : "";
  const rawNext = isStructuredFailure ? safeDetail(error["next"]) : "";
  const defaultNext = "Ask the host owner or operator to allow this service ticket.";
  const isDenied = status === 403 || status === 404 || upper === "PERMISSION_DENIED" || lower === "forbidden" || lower === "access_denied" || lower === "scope_not_allowed" || lower === "principal_disabled" || upper === "PROJECT_UNBOUND" || upper === "PROJECT_FORBIDDEN";
  if (isDenied) {
    return fail(
      "PERMISSION_DENIED",
      detail === "" ? `the host denied a service ticket for ${request.service}` : detail,
      rawNext || (isStructuredFailure ? defaultNext : "Ask the host owner or operator to allow this service address and project membership.")
    );
  }
  if (status === 400 || status === 422 || upper === "INPUT_INVALID" || lower === "invalid_request" || upper === "PROJECT_INVALID" || upper === "PROJECT_UNKNOWN") {
    return fail(
      "INPUT_INVALID",
      detail === "" ? `the host rejected the service ticket request for ${request.service}` : detail,
      rawNext || "Check the service, address name, agent principal and project, then try again."
    );
  }
  if (status === 401 || upper === "NEEDS_SIGN_IN") {
    return fail(
      "NEEDS_SIGN_IN",
      detail === "" ? `the host could not authenticate the service ticket request for ${request.service}` : detail,
      rawNext || "Sign in, then try again."
    );
  }
  if (status === 501 || upper === "HOST_UNTESTED" || upper === "PROTOCOL_UNSUPPORTED") {
    return fail(
      "HOST_UNTESTED",
      detail === "" ? `the host does not support service embedding for ${request.service}` : detail,
      rawNext || "Run this service plugin under a host that embeds it, or use its standalone mode."
    );
  }
  if (status !== void 0 && status >= 500 || upper === "UNAVAILABLE" || lower === "unavailable") {
    return fail(
      "UNAVAILABLE",
      detail === "" ? `the host service ticket service is unavailable for ${request.service}` : detail,
      rawNext || "Check the host service ticket broker and try again."
    );
  }
  if (status === 429 || upper === "RATE_LIMITED" || lower === "rate_limited" || upper === "OVERLOADED" || lower === "overloaded") {
    return fail(
      "RATE_LIMITED",
      detail === "" ? `the host rate-limited service ticket requests for ${request.service}` : detail,
      rawNext || "Wait briefly, then try again."
    );
  }
  if (fromBridge) {
    return fail("PERMISSION_DENIED", `the host denied a service ticket for ${request.service}`, "Ask the host owner or operator to allow this service address and project membership.");
  }
  return fail("UNAVAILABLE", `the host service ticket endpoint could not be reached`, "Check that the host service ticket broker is running, then try again.");
}
async function resolveFromEndpoint(endpoint, request, options) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return fail("UNAVAILABLE", "the host service ticket endpoint is not a valid URL", "Configure a valid http:// or https:// service ticket URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return fail("UNAVAILABLE", `the host service ticket endpoint uses unsupported scheme ${url.protocol}`, "Use http:// or https:// for the service ticket endpoint.");
  }
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(new Error("timeout")), timeoutMs);
  const signal = request.signal === void 0 ? timeoutController.signal : AbortSignal.any([request.signal, timeoutController.signal]);
  const env = options.env ?? process.env;
  const brokerToken = nonEmptyString(options.brokerToken) ?? nonEmptyString(env[SERVICE_TICKET_AUTH_ENV]);
  const headers = {
    "content-type": "application/json",
    accept: "application/json",
    ...traceHeaders(request)
  };
  if (brokerToken !== void 0) headers["authorization"] = `Bearer ${brokerToken}`;
  try {
    const response = await fetchImpl(url.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify({
        service: request.service,
        name: request.name,
        agent: request.agent,
        ...request.project === void 0 ? {} : { project: request.project },
        ...request.scope === void 0 ? {} : { scope: request.scope }
      }),
      redirect: "error",
      signal
    });
    const text = await response.text().catch(() => "");
    const body = parseBrokerBody(text, response.headers.get("content-type"));
    if (response.status < 200 || response.status >= 300) {
      if (response.status === 400 || response.status === 422) {
        const detail2 = safeDetail(plain(body) ? body["message"] ?? body["error"] : body);
        return fail("INPUT_INVALID", detail2 === "" ? `the host rejected the service ticket request for ${request.service}` : `the host rejected the service ticket request for ${request.service}: ${detail2}`, "Check the service, address name, agent principal and project, then try again.");
      }
      if (response.status === 401) return fail("NEEDS_SIGN_IN", `the host could not authenticate the service ticket request for ${request.service}`, "Sign in, then try again.");
      if (response.status === 403 || response.status === 404) {
        return fail("PERMISSION_DENIED", `the host denied a service ticket for ${request.service}${request.project === void 0 ? "" : ` in project ${request.project}`}`, "Ask the host owner or operator to allow this service address and project membership.");
      }
      if (response.status === 429) {
        return fail("RATE_LIMITED", `the host rate-limited service ticket requests for ${request.service}`, "Wait briefly, then try again.");
      }
      if (response.status === 501) return fail("HOST_UNTESTED", `the host does not support service embedding for ${request.service}`, "Run this service plugin under a host that embeds it, or use its standalone mode.");
      const detail = safeDetail(plain(body) ? body["message"] ?? body["error"] : body);
      return fail("UNAVAILABLE", detail === "" ? `the host service ticket endpoint answered ${response.status}` : `the host service ticket endpoint answered ${response.status}: ${detail}`, "Check the host service ticket broker and try again.");
    }
    const parsed = parseTicketPayload(body, request, Date.now());
    if (parsed === void 0) return fail("UNAVAILABLE", `the host service ticket endpoint returned no ticket for ${request.service}`, "Check the host service ticket response format and try again.");
    return confirmTicket(parsed, request);
  } catch (error) {
    if (request.signal?.aborted) return fail("UNAVAILABLE", `the service ticket request for ${request.service} was cancelled`, "Try again.");
    const detail = safeDetail(error);
    return fail("UNAVAILABLE", detail === "" ? "the host service ticket endpoint could not be reached" : `the host service ticket endpoint could not be reached: ${detail}`, "Check that the host service ticket broker is running, then try again.");
  } finally {
    clearTimeout(timer);
  }
}
async function resolveFromBridge(bridge, request, options) {
  try {
    const bridgeCapabilities = typeof bridge.capabilities === "function" ? await bridge.capabilities() : bridge.capabilities;
    if (bridge.protocol !== void 0 && bridge.protocol !== SERVICE_PROTOCOL) {
      return fail("HOST_UNTESTED", `the host service bridge speaks protocol ${String(bridge.protocol)}, and this contract requires ${SERVICE_PROTOCOL}`, "Update the host or the plugin so their service-embedding protocols match.");
    }
    const requires = options.manifest?.service?.requires ?? [];
    if (bridgeCapabilities !== void 0 && requires.length > 0) {
      const supported = new Set(bridgeCapabilities);
      const missing = SERVICE_HOST_CAPABILITIES.filter((capability) => requires.includes(capability) && !supported.has(capability));
      if (missing.length > 0) {
        return fail("HOST_UNTESTED", `the host service bridge lacks required capabilities: ${missing.join(", ")}`, "Run this service plugin under a host that offers those capabilities, or use its standalone mode.");
      }
    }
    let raw;
    if (request.renew === true && typeof bridge.renew === "function") raw = await bridge.renew(request);
    else if (typeof bridge.serviceTicket === "function") raw = await bridge.serviceTicket(request);
    else if (typeof bridge.ticket === "function") raw = await bridge.ticket(request);
    else return fail("HOST_UNTESTED", "the host service bridge offers neither serviceTicket nor ticket", "Run this service plugin under a host that embeds it, or use its standalone mode.");
    if (plain(raw) && raw["ok"] === false) return classifyHostError(raw, request, true, true);
    const parsed = parseTicketPayload(raw, request, Date.now());
    if (parsed === void 0) return classifyHostError(raw, request, true, false);
    return confirmTicket(parsed, request);
  } catch (error) {
    return classifyHostError(error, request, true, false);
  }
}
function endpointOption(options) {
  return optionValue(options, "serviceTicketEndpoint");
}
async function serviceTicket(request, options = {}) {
  if (!plain(request)) return fail("INPUT_INVALID", "the service ticket request must be an object", "Pass { service, name, agent } and optional project or scope.");
  const problem = requestProblem(request);
  if (problem !== void 0) return fail("INPUT_INVALID", problem, "Pass a lowercase service id, a stable address name and an agt_ agent principal.");
  const normalised = normalisedRequest(request);
  const configuredSymbol = nonEmptyString(options.accessorSymbol) ?? optionValue(options.options, "serviceTicketAccessor");
  const endpoint = nonEmptyString(options.endpoint) ?? endpointOption(options.options) ?? nonEmptyString((options.env ?? process.env)[SERVICE_TICKET_URL_ENV]);
  if (endpoint !== void 0) return resolveFromEndpoint(endpoint, normalised, options);
  if (configuredSymbol !== void 0) {
    const bridge = readServiceBridge(configuredSymbol);
    if (bridge === void 0) return fail("HOST_UNTESTED", `the configured host service bridge is unavailable for ${normalised.service}`, "Run this service plugin under a host that embeds it, or use its standalone mode.");
    return resolveFromBridge(bridge, normalised, options);
  }
  const defaultBridge = readServiceBridge(DEFAULT_SERVICE_BRIDGE_SYMBOL);
  if (defaultBridge !== void 0) return resolveFromBridge(defaultBridge, normalised, options);
  return fail("HOST_UNTESTED", `the host does not offer a neutral service ticket bridge for ${normalised.service}`, "Run this service plugin under a host that embeds it, or use its standalone mode.");
}
function createServiceTicketAccessor(defaults = {}) {
  const { service, name, agent, project, scope, ...options } = defaults;
  const requestFor = (overrides = {}) => ({
    service: overrides.service ?? service,
    name: overrides.name ?? name,
    agent: overrides.agent ?? agent,
    ...overrides.project ?? project ? { project: overrides.project ?? project } : {},
    ...overrides.scope ?? scope ? { scope: overrides.scope ?? scope } : {},
    ...overrides.renew === true ? { renew: true } : {},
    ...overrides.traceparent === void 0 ? {} : { traceparent: overrides.traceparent },
    ...overrides.tracestate === void 0 ? {} : { tracestate: overrides.tracestate },
    ...overrides.signal === void 0 ? {} : { signal: overrides.signal }
  });
  return {
    ticket(overrides = {}) {
      return serviceTicket(requestFor(overrides), options);
    },
    renew(overrides = {}) {
      return serviceTicket(requestFor({ ...overrides, renew: true }), options);
    }
  };
}

export {
  DEFAULT_SERVICE_BRIDGE_SYMBOL,
  SERVICE_TICKET_URL_ENV,
  SERVICE_TICKET_AUTH_ENV,
  serviceTicket,
  createServiceTicketAccessor
};
