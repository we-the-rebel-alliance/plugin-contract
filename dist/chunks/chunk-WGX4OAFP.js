// @we-the-rebel-alliance/plugin-contract 0.8.3. Built by scripts/build.mjs; do not edit.
import {
  traceHeaders
} from "./chunk-DB4IE4PM.js";
import {
  AUDIENCE_NAME
} from "./chunk-7FXZEOGH.js";
import {
  secretKinds
} from "./chunk-MC5SX2TN.js";

// src/credentials.ts
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

// src/accounts/alias.ts
import { randomBytes } from "node:crypto";
var DEFAULT_ALIAS = "default";
var ALIAS_PATTERN = /^[a-z][a-z0-9]{0,31}$/;
function isAlias(value) {
  return typeof value === "string" && ALIAS_PATTERN.test(value);
}
function aliasProblem(value, where = "the account alias") {
  if (typeof value !== "string") return `${where} must be a string`;
  if (!ALIAS_PATTERN.test(value)) return `${where} must match ${ALIAS_PATTERN.source}: one lowercase letter, then up to 31 lowercase letters or digits`;
  return void 0;
}
function generateAccountAlias(existing) {
  const taken = existing === void 0 ? void 0 : Array.isArray(existing) ? new Set(existing) : existing;
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const candidate = `a${randomBytes(6).toString("hex")}`;
    if (candidate === DEFAULT_ALIAS) continue;
    if (taken !== void 0 && taken.has(candidate)) continue;
    return candidate;
  }
  throw new Error("accounts: could not generate a unique account alias");
}

// src/accounts/names.ts
function accountName(plugin, alias) {
  if (!isAlias(alias)) throw new Error(`accounts: "${alias}" is not an account alias`);
  return alias === DEFAULT_ALIAS ? plugin : `${plugin}-${alias}`;
}
function accountLabel(title, alias) {
  return alias === DEFAULT_ALIAS ? title : `${title} (${alias})`;
}

// src/credentials.ts
var DEFAULT_RESOURCE_TOKEN_SYMBOL = "opencode.plugin.resourceToken";
var RESOURCE_TOKEN_URL_ENV = "OPENCODE_RESOURCE_TOKEN_URL";
var RESOURCE_TOKEN_AUTH_ENV = "OPENCODE_RESOURCE_TOKEN_AUTH";
var DEFAULT_CONNECTOR_TOKEN_SYMBOL = "opencode.plugin.connectorToken";
var CONNECTOR_TOKEN_URL_ENV = "OPENCODE_CONNECTOR_TOKEN_URL";
var CONNECTOR_TOKEN_AUTH_ENV = "OPENCODE_CONNECTOR_TOKEN_AUTH";
var DEFAULT_SERVICE_READ_SYMBOL = "opencode.plugin.serviceRead";
var SERVICE_READ_URL_ENV = "OPENCODE_SERVICE_READ_URL";
var SERVICE_READ_AUTH_ENV = "OPENCODE_SERVICE_READ_AUTH";
var DEFAULT_TIMEOUT_MS = 1e4;
var MAX_ERROR_TEXT = 200;
var CONNECTOR_KIND = /^[a-z0-9][a-z0-9_-]{0,63}$/;
var PROJECT_ID = /^prj_[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var strictPlain = (value) => {
  if (!plain(value) || value instanceof Error) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};
function sameOriginBrokerToken(env, urlEnvKey, authEnvKey, targetUrl, explicitBrokerToken, isExplicitOverride) {
  const direct = nonEmptyString(explicitBrokerToken);
  if (direct !== void 0) return direct;
  if (!isExplicitOverride) return nonEmptyString(env[authEnvKey]);
  const envEndpoint = nonEmptyString(env[urlEnvKey]);
  if (envEndpoint === void 0) return void 0;
  try {
    return new URL(envEndpoint).origin === targetUrl.origin ? nonEmptyString(env[authEnvKey]) : void 0;
  } catch {
    return void 0;
  }
}
function fail(code, what, next) {
  const cleanWhat = what.replace(/[.\s]+$/u, "");
  return {
    ok: false,
    code,
    what: cleanWhat,
    next,
    message: `${code}: ${cleanWhat}. Next step: ${next}`
  };
}
function safeDetail(raw) {
  const text = typeof raw === "string" ? raw : raw instanceof Error ? raw.message : "";
  const line = text.replace(/[\u0000-\u001f\u007f]+/gu, " ").replace(/\s+/gu, " ").trim();
  if (line === "") return "";
  const secrets = secretKinds(line);
  if (secrets.length > 0) return `(redacted ${secrets.join(", ")})`;
  return line.length <= MAX_ERROR_TEXT ? line : `${line.slice(0, MAX_ERROR_TEXT - 1)}\u2026`;
}
function nonEmptyString(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed === "" ? void 0 : trimmed;
}
function optionValue(options, account, key) {
  if (options === void 0) return void 0;
  const accounts = options["accounts"];
  if (plain(accounts) && plain(accounts[account])) {
    const profileValue = nonEmptyString(accounts[account][key]);
    if (profileValue !== void 0) return profileValue;
  }
  return nonEmptyString(options[key]);
}
function parseTokenPayload(payload, audience, source, nowMs) {
  if (typeof payload === "string") {
    const token = payload.trim();
    if (token === "") return void 0;
    return {
      ok: true,
      value: {
        accessToken: token,
        tokenType: "Bearer",
        audience,
        source
      }
    };
  }
  if (!plain(payload)) return void 0;
  const rawToken = nonEmptyString(payload["accessToken"]) ?? nonEmptyString(payload["access_token"]) ?? nonEmptyString(payload["token"]);
  if (rawToken === void 0) return void 0;
  let expiresAt;
  if (typeof payload["expiresAt"] === "number" && Number.isFinite(payload["expiresAt"])) {
    expiresAt = payload["expiresAt"] > 1e12 ? Math.floor(payload["expiresAt"] / 1e3) : payload["expiresAt"];
  } else if (typeof payload["expires_at"] === "number" && Number.isFinite(payload["expires_at"])) {
    expiresAt = payload["expires_at"] > 1e12 ? Math.floor(payload["expires_at"] / 1e3) : payload["expires_at"];
  } else if (typeof payload["expires_in"] === "number" && Number.isFinite(payload["expires_in"])) {
    expiresAt = Math.floor(nowMs / 1e3) + Math.max(0, Math.floor(payload["expires_in"]));
  }
  const project = nonEmptyString(payload["project"]) ?? nonEmptyString(payload["project_id"]);
  const rawRole = nonEmptyString(payload["projectRole"]) ?? nonEmptyString(payload["project_role"]);
  const projectRole = rawRole !== void 0 && PROJECT_ROLES.includes(rawRole) ? rawRole : void 0;
  return {
    ok: true,
    value: {
      accessToken: rawToken,
      tokenType: "Bearer",
      audience,
      source,
      ...expiresAt === void 0 ? {} : { expiresAt },
      ...project === void 0 ? {} : { project },
      ...projectRole === void 0 ? {} : { projectRole }
    }
  };
}
function projectScopedResult(parsed, audience, project) {
  if (project === void 0) return parsed;
  if (!parsed.ok) return parsed;
  if (parsed.value.project !== project) {
    return fail(
      "PERMISSION_DENIED",
      `the host did not confirm a resource token scoped to project ${project} for ${audience}`,
      "Request the project-scoped token through a host that verifies project membership, or omit project."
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
function readSymbolBridge(name) {
  try {
    const found = globalThis[Symbol.for(name)];
    if (!plain(found)) return void 0;
    if (typeof found["resourceToken"] !== "function" && typeof found["token"] !== "function") return void 0;
    return found;
  } catch {
    return void 0;
  }
}
async function resolveFromEndpoint(endpoint, audience, account, options, isExplicitOverride = false) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return fail("UNAVAILABLE", `the host resource token endpoint is not a valid URL`, "Configure a valid http:// or https:// resource token URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return fail("UNAVAILABLE", `the host resource token endpoint uses unsupported scheme ${url.protocol}`, "Use http:// or https:// for the resource token endpoint.");
  }
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(new Error("timeout")), timeoutMs);
  const signal = options.signal === void 0 ? timeoutController.signal : AbortSignal.any([options.signal, timeoutController.signal]);
  const env = options.env ?? process.env;
  const envEndpoint = nonEmptyString(env[RESOURCE_TOKEN_URL_ENV]);
  const sameEnvOrigin = (() => {
    if (!isExplicitOverride) return true;
    if (envEndpoint === void 0) return false;
    try {
      return new URL(envEndpoint).origin === url.origin;
    } catch {
      return false;
    }
  })();
  const brokerToken = nonEmptyString(options.brokerToken) ?? (sameEnvOrigin ? nonEmptyString(env[RESOURCE_TOKEN_AUTH_ENV]) : void 0);
  const headers = {
    "content-type": "application/json",
    accept: "application/json",
    ...traceHeaders(options)
  };
  if (brokerToken !== void 0) headers["authorization"] = `Bearer ${brokerToken}`;
  if (options.project !== void 0) headers["x-opencode-project"] = options.project;
  try {
    const post = async (includeForceRefresh) => {
      const response2 = await fetchImpl(url.toString(), {
        method: "POST",
        headers,
        body: JSON.stringify({
          audience,
          account,
          ...options.sessionID === void 0 ? {} : { sessionID: options.sessionID },
          ...options.project === void 0 ? {} : { project: options.project },
          ...includeForceRefresh ? { force_refresh: true } : {}
        }),
        redirect: "error",
        signal
      });
      const text = await response2.text().catch(() => "");
      const body2 = parseBrokerBody(text, response2.headers.get("content-type"));
      return { response: response2, body: body2 };
    };
    const wantForceRefresh = options.forceRefresh === true;
    let { response, body } = await post(wantForceRefresh);
    if (wantForceRefresh && response.status === 400) {
      ;
      ({ response, body } = await post(false));
    }
    if (response.status === 401) {
      return fail("NEEDS_SIGN_IN", `the host could not authenticate the request for ${audience}`, "Sign in, then try again.");
    }
    if (response.status === 403 || response.status === 404) {
      const scope = options.project === void 0 ? "" : ` in project ${options.project}`;
      return fail(
        "PERMISSION_DENIED",
        `the host denied a resource token for ${audience}${scope}`,
        options.project === void 0 ? "Ask the host owner or operator to allow this audience." : "Ask the host owner or operator to allow this audience and project membership."
      );
    }
    if (response.status === 400 || response.status === 422) {
      const detail = safeDetail(plain(body) ? body["message"] ?? body["error"] : body);
      return fail(
        "INPUT_INVALID",
        detail === "" ? `the host rejected the resource token request for ${audience}` : `the host rejected the resource token request for ${audience}: ${detail}`,
        "Check the declared audience and project, then try again."
      );
    }
    if (response.status === 429) {
      return fail(
        "RATE_LIMITED",
        `the host rate-limited resource token requests for ${audience}`,
        "Wait briefly, then try again."
      );
    }
    if (response.status < 200 || response.status >= 300) {
      const detail = safeDetail(plain(body) ? body["message"] ?? body["error"] : body);
      return fail(
        "UNAVAILABLE",
        detail === "" ? `the host resource token endpoint answered ${response.status}` : `the host resource token endpoint answered ${response.status}: ${detail}`,
        "Check the host resource token service and try again."
      );
    }
    const parsed = parseTokenPayload(body, audience, "host", Date.now());
    if (parsed === void 0) {
      return fail("UNAVAILABLE", `the host resource token endpoint returned no access token for ${audience}`, "Check the host resource token response format and try again.");
    }
    return projectScopedResult(parsed, audience, options.project);
  } catch (error) {
    if (options.signal?.aborted) {
      return fail("UNAVAILABLE", `the resource token request for ${audience} was cancelled`, "Try again.");
    }
    const detail = safeDetail(error);
    return fail(
      "UNAVAILABLE",
      detail === "" ? `the host resource token endpoint could not be reached` : `the host resource token endpoint could not be reached: ${detail}`,
      "Check that the host resource token service is running, then try again."
    );
  } finally {
    clearTimeout(timer);
  }
}
async function resolveFromBridge(bridge, audience, account, options, source) {
  try {
    let raw;
    if (typeof bridge.resourceToken === "function") {
      raw = await bridge.resourceToken(audience, {
        sessionID: options.sessionID,
        account,
        ...options.project === void 0 ? {} : { project: options.project },
        ...options.forceRefresh === true ? { forceRefresh: true } : {},
        traceparent: options.traceparent,
        tracestate: options.tracestate
      });
    } else if (typeof bridge.token === "function") {
      raw = await bridge.token(audience, {
        session: options.sessionID,
        sessionID: options.sessionID,
        account,
        ...options.project === void 0 ? {} : { project: options.project },
        ...options.forceRefresh === true ? { forceRefresh: true } : {},
        traceparent: options.traceparent,
        tracestate: options.tracestate
      });
    }
    if (plain(raw) && raw["ok"] === false) {
      const status = typeof raw["status"] === "number" ? raw["status"] : void 0;
      const trimmedCode = typeof raw["code"] === "string" ? raw["code"].trim() : "";
      const upperCode = trimmedCode.toUpperCase();
      const lowerCode = trimmedCode.toLowerCase();
      const detail = safeDetail(raw["what"] ?? raw["message"] ?? raw["error"]);
      const rawNext = safeDetail(raw["next"]);
      const defaultNext = options.project === void 0 ? "Sign in, or ask the host to grant this session access." : "Ask the host owner or operator to allow this audience and project membership.";
      const isDeniedCode = upperCode === "PERMISSION_DENIED" || lowerCode === "forbidden" || lowerCode === "access_denied" || lowerCode === "scope_not_allowed" || lowerCode === "principal_disabled" || upperCode === "PROJECT_UNBOUND" || upperCode === "PROJECT_FORBIDDEN";
      if (isDeniedCode || status === 403 || status === 404) {
        return fail("PERMISSION_DENIED", detail === "" ? `the host could not issue a resource token for ${audience}` : detail, rawNext || defaultNext);
      }
      if (upperCode === "INPUT_INVALID" || lowerCode === "invalid_request" || upperCode === "PROJECT_INVALID" || upperCode === "PROJECT_UNKNOWN" || status === 400 || status === 422) {
        return fail("INPUT_INVALID", detail === "" ? `the host could not issue a resource token for ${audience}` : detail, rawNext || defaultNext);
      }
      if (upperCode === "NEEDS_SIGN_IN" || status === 401) {
        return fail("NEEDS_SIGN_IN", detail === "" ? `the host could not issue a resource token for ${audience}` : detail, rawNext || defaultNext);
      }
      if (upperCode === "UNAVAILABLE" || lowerCode === "unavailable" || status !== void 0 && status >= 500) {
        return fail("UNAVAILABLE", detail === "" ? `the host could not issue a resource token for ${audience}` : detail, rawNext || defaultNext);
      }
      if (upperCode === "RATE_LIMITED" || lowerCode === "rate_limited" || upperCode === "OVERLOADED" || lowerCode === "overloaded" || status === 429) {
        return fail("RATE_LIMITED", detail === "" ? `the host rate-limited resource token requests for ${audience}` : detail, rawNext || "Wait briefly, then try again.");
      }
      return fail("NEEDS_SIGN_IN", detail === "" ? `the host could not issue a resource token for ${audience}` : detail, rawNext || defaultNext);
    }
    const parsed = parseTokenPayload(raw, audience, source, Date.now());
    if (parsed !== void 0) return projectScopedResult(parsed, audience, options.project);
    return fail(
      "NEEDS_SIGN_IN",
      `the host could not issue a resource token for ${audience}`,
      "Sign in, or ask the host to grant this session access."
    );
  } catch (error) {
    const status = plain(error) && typeof error["status"] === "number" ? error["status"] : void 0;
    const rawCode = plain(error) && typeof error["code"] === "string" ? error["code"].trim() : "";
    const upper = rawCode.toUpperCase();
    const lower = rawCode.toLowerCase();
    if (status === 403 || status === 404 || upper === "PERMISSION_DENIED" || lower === "forbidden" || lower === "access_denied" || lower === "scope_not_allowed" || lower === "principal_disabled" || upper === "PROJECT_UNBOUND" || upper === "PROJECT_FORBIDDEN") {
      return fail(
        "PERMISSION_DENIED",
        `the host denied a resource token for ${audience}${options.project === void 0 ? "" : ` in project ${options.project}`}`,
        options.project === void 0 ? "Ask your workspace administrator to allow this resource." : "Ask your workspace administrator to allow this audience and project membership."
      );
    }
    if (status === 400 || status === 422 || upper === "INPUT_INVALID" || lower === "invalid_request" || upper === "PROJECT_INVALID" || upper === "PROJECT_UNKNOWN") {
      return fail("INPUT_INVALID", `the host rejected the resource token request for ${audience}`, "Check the declared audience and project, then try again.");
    }
    if (status === 401 || upper === "NEEDS_SIGN_IN") {
      return fail("NEEDS_SIGN_IN", `the host could not authenticate the resource token request for ${audience}`, "Sign in, then try again.");
    }
    if (status !== void 0 && status >= 500 || upper === "UNAVAILABLE" || lower === "unavailable") {
      return fail("UNAVAILABLE", `the host resource token service is unavailable for ${audience}`, "Check the host resource token service and try again.");
    }
    if (status === 429 || upper === "RATE_LIMITED" || lower === "rate_limited" || upper === "OVERLOADED" || lower === "overloaded") {
      return fail("RATE_LIMITED", `the host rate-limited resource token requests for ${audience}`, "Wait briefly, then try again.");
    }
    return fail(
      "NEEDS_SIGN_IN",
      `the host could not issue a resource token for ${audience}`,
      "Sign in, or ask the host to grant this session access."
    );
  }
}
function readTokenFile(filePath) {
  const expanded = filePath.startsWith("~/") ? resolve(homedir(), filePath.slice(2)) : filePath;
  try {
    const raw = readFileSync(expanded, "utf8").trim();
    return raw === "" ? void 0 : raw;
  } catch {
    return void 0;
  }
}
async function resolveFromIntegration(integration, pluginName, account, audience) {
  const integrationID = accountName(pluginName, account);
  let connection;
  try {
    connection = await integration.connection.active(integrationID);
  } catch {
    return void 0;
  }
  if (connection === void 0 || connection === null) return void 0;
  let credential;
  try {
    credential = await integration.connection.resolve(connection);
  } catch {
    return void 0;
  }
  if (!plain(credential)) return void 0;
  if (credential["type"] === "oauth") {
    const access = nonEmptyString(credential["access"]);
    if (access === void 0) return void 0;
    const expires = typeof credential["expires"] === "number" && Number.isFinite(credential["expires"]) ? credential["expires"] : void 0;
    return {
      ok: true,
      value: {
        accessToken: access,
        tokenType: "Bearer",
        audience,
        source: "opencode",
        ...expires === void 0 ? {} : { expiresAt: expires }
      }
    };
  }
  if (credential["type"] === "key") {
    const key = nonEmptyString(credential["key"]);
    if (key === void 0) return void 0;
    return {
      ok: true,
      value: {
        accessToken: key,
        tokenType: "Bearer",
        audience,
        source: "opencode"
      }
    };
  }
  return void 0;
}
async function resourceToken(audience, options = {}) {
  if (typeof audience !== "string" || !AUDIENCE_NAME.test(audience)) {
    return fail(
      "INPUT_INVALID",
      `audience ${JSON.stringify(audience)} is not a valid service audience`,
      "Pass a lowercase service audience such as artifacts or models."
    );
  }
  if (options.manifest !== void 0) {
    const declared = options.manifest.audiences ?? [];
    if (!declared.includes(audience)) {
      return fail(
        "PERMISSION_DENIED",
        `${options.manifest.plugin.name} does not declare audience "${audience}" in capabilities.audiences`,
        `Add "${audience}" to capabilities.audiences in package.json.`
      );
    }
  }
  const project = nonEmptyString(options.project);
  if (options.project !== void 0 && (project === void 0 || !PROJECT_ID.test(project))) {
    return fail(
      "INPUT_INVALID",
      `project ${JSON.stringify(options.project)} is not a valid project id`,
      "Pass a project id such as prj_0123456789abcdef, or omit project."
    );
  }
  if (project !== void 0 && project !== options.project) options = { ...options, project };
  const account = nonEmptyString(options.account) ?? DEFAULT_ALIAS;
  const env = options.env ?? process.env;
  const configuredNeutralSymbol = nonEmptyString(options.accessorSymbol) ?? optionValue(options.options, account, "resourceTokenAccessor");
  const hasConfiguredNeutralBridge = configuredNeutralSymbol !== void 0 && readSymbolBridge(configuredNeutralSymbol) !== void 0;
  const hasDefaultNeutralBridge = readSymbolBridge(DEFAULT_RESOURCE_TOKEN_SYMBOL) !== void 0;
  const hasNeutralBridge = configuredNeutralSymbol !== void 0 ? hasConfiguredNeutralBridge : hasDefaultNeutralBridge;
  const explicitEndpoint = nonEmptyString(options.endpoint) ?? optionValue(options.options, account, "resourceTokenEndpoint");
  const envEndpoint = nonEmptyString(env[RESOURCE_TOKEN_URL_ENV]);
  const brokerToken = nonEmptyString(options.brokerToken) ?? nonEmptyString(env[RESOURCE_TOKEN_AUTH_ENV]);
  const endpoint = explicitEndpoint ?? (envEndpoint !== void 0 && (brokerToken !== void 0 || !hasNeutralBridge) ? envEndpoint : void 0);
  if (endpoint !== void 0) {
    return resolveFromEndpoint(endpoint, audience, account, options, explicitEndpoint !== void 0);
  }
  if (configuredNeutralSymbol !== void 0) {
    const bridge = readSymbolBridge(configuredNeutralSymbol);
    if (bridge === void 0) {
      return fail(
        "NEEDS_SIGN_IN",
        `the configured host resource token accessor is unavailable for ${audience}`,
        "Check that the host registered its resource token bridge, or sign in again."
      );
    }
    return resolveFromBridge(bridge, audience, account, options, "host");
  }
  const defaultNeutralBridge = readSymbolBridge(DEFAULT_RESOURCE_TOKEN_SYMBOL);
  if (defaultNeutralBridge !== void 0) {
    return resolveFromBridge(defaultNeutralBridge, audience, account, options, "host");
  }
  if (project !== void 0) {
    return fail(
      "PERMISSION_DENIED",
      `project-scoped resource tokens for ${audience} need a host credential broker, and standalone OpenCode cannot verify ${project}`,
      "Configure a host resource token broker, or omit project."
    );
  }
  const pluginName = options.manifest?.plugin.name ?? nonEmptyString(options.plugin) ?? audience;
  if (options.integration !== void 0) {
    const fromIntegration = await resolveFromIntegration(options.integration, pluginName, account, audience);
    if (fromIntegration !== void 0) return fromIntegration;
  }
  if (options.oidcToken !== void 0) {
    try {
      const resolved = await options.oidcToken(audience, { account, ...options.sessionID === void 0 ? {} : { sessionID: options.sessionID } });
      const parsed = parseTokenPayload(resolved, audience, "opencode", Date.now());
      if (parsed !== void 0) return parsed;
    } catch (error) {
      const detail = safeDetail(error);
      return fail(
        "NEEDS_SIGN_IN",
        detail === "" ? `sign-in for ${audience} failed` : `sign-in for ${audience} failed: ${detail}`,
        "Run /connect to sign in again."
      );
    }
  }
  const staticToken = nonEmptyString(options.staticToken) ?? optionValue(options.options, account, "token") ?? (() => {
    const file = optionValue(options.options, account, "tokenFile");
    return file === void 0 ? void 0 : readTokenFile(file);
  })();
  if (staticToken !== void 0) {
    return {
      ok: true,
      value: {
        accessToken: staticToken,
        tokenType: "Bearer",
        audience,
        source: "opencode"
      }
    };
  }
  return fail(
    "NEEDS_SIGN_IN",
    `${audience} is not signed in for account ${account}`,
    "Run /connect to sign in, or configure a host resource token accessor."
  );
}
function createResourceTokenAccessor(defaults = {}) {
  return {
    token(audience, callOptions = {}) {
      return resourceToken(audience, { ...defaults, ...callOptions });
    }
  };
}
function connectorScopeString(options) {
  const explicit = nonEmptyString(options.scope);
  if (explicit !== void 0) return explicit;
  if (Array.isArray(options.scopes) && options.scopes.length > 0) {
    const joined = options.scopes.map((item) => item.trim()).filter(Boolean).join(" ");
    return joined === "" ? void 0 : joined;
  }
  return void 0;
}
function connectorBrokerEndpoint(options, account) {
  if (options === void 0) return void 0;
  const accounts = options["accounts"];
  if (plain(accounts) && plain(accounts[account])) {
    const broker = accounts[account]["broker"];
    if (plain(broker)) {
      const endpoint = nonEmptyString(broker["endpoint"]);
      if (endpoint !== void 0) return endpoint;
    }
  }
  return nonEmptyString(options["connectorTokenEndpoint"]);
}
function parseConnectorPayload(payload, kind, source, nowMs) {
  if (typeof payload === "string") {
    const token = payload.trim();
    if (token === "") return void 0;
    return { ok: true, value: { accessToken: token, tokenType: "Bearer", kind, source } };
  }
  if (!plain(payload)) return void 0;
  const rawToken = nonEmptyString(payload["accessToken"]) ?? nonEmptyString(payload["access_token"]) ?? nonEmptyString(payload["token"]);
  if (rawToken === void 0) return void 0;
  const nowSec = Math.floor(nowMs / 1e3);
  let expiresAt;
  let expiresIn;
  if (typeof payload["expiresAt"] === "number" && Number.isFinite(payload["expiresAt"])) {
    expiresAt = payload["expiresAt"] > 1e12 ? Math.floor(payload["expiresAt"] / 1e3) : payload["expiresAt"];
  } else if (typeof payload["expires_at"] === "number" && Number.isFinite(payload["expires_at"])) {
    expiresAt = payload["expires_at"] > 1e12 ? Math.floor(payload["expires_at"] / 1e3) : payload["expires_at"];
  }
  if (typeof payload["expiresIn"] === "number" && Number.isFinite(payload["expiresIn"])) {
    expiresIn = Math.max(0, Math.floor(payload["expiresIn"]));
  } else if (typeof payload["expires_in"] === "number" && Number.isFinite(payload["expires_in"])) {
    expiresIn = Math.max(0, Math.floor(payload["expires_in"]));
  }
  if (expiresAt === void 0 && expiresIn !== void 0) {
    expiresAt = nowSec + expiresIn;
  } else if (expiresAt !== void 0 && expiresIn === void 0) {
    const expiresSec = expiresAt > 1e12 ? Math.floor(expiresAt / 1e3) : expiresAt;
    expiresIn = Math.max(0, Math.floor(expiresSec - nowSec));
  }
  const orgId = nonEmptyString(payload["orgId"]) ?? nonEmptyString(payload["org_id"]);
  const scope = nonEmptyString(payload["scope"]);
  const rawScopes = Array.isArray(payload["grantedScopes"]) ? payload["grantedScopes"] : Array.isArray(payload["scopes"]) ? payload["scopes"] : void 0;
  const grantedScopes = rawScopes !== void 0 ? rawScopes.filter((item) => typeof item === "string" && item.trim() !== "") : scope !== void 0 ? scope.split(/[,\s]+/).map((item) => item.trim()).filter(Boolean) : void 0;
  const email = nonEmptyString(payload["email"]);
  const domain = nonEmptyString(payload["domain"]);
  return {
    ok: true,
    value: {
      accessToken: rawToken,
      tokenType: "Bearer",
      kind,
      source,
      ...expiresAt === void 0 ? {} : { expiresAt },
      ...expiresIn === void 0 ? {} : { expiresIn },
      ...orgId === void 0 ? {} : { orgId },
      ...scope === void 0 ? {} : { scope },
      ...grantedScopes === void 0 ? {} : { grantedScopes },
      ...email === void 0 ? {} : { email },
      ...domain === void 0 ? {} : { domain }
    }
  };
}
function readConnectorBridge(name) {
  try {
    const found = globalThis[Symbol.for(name)];
    if (typeof found === "function") return found;
    if (!plain(found)) return void 0;
    if (typeof found["connectorToken"] !== "function" && typeof found["token"] !== "function") return void 0;
    return found;
  } catch {
    return void 0;
  }
}
function endpointErrorDetail(body) {
  if (plain(body)) {
    const err = safeDetail(body["error"]);
    const msg = safeDetail(body["message"]);
    if (err !== "" && msg !== "" && !msg.toLowerCase().includes(err.toLowerCase())) {
      return safeDetail(`${err}: ${msg}`);
    }
    if (msg !== "") return msg;
    if (err !== "") return err;
    return safeDetail(body["what"]);
  }
  return safeDetail(body);
}
function classifyConnectorError(error, kind, structuredDetail = "", structuredNext = "") {
  const status = plain(error) && typeof error["status"] === "number" ? error["status"] : void 0;
  const codeField = plain(error) && typeof error["code"] === "string" ? error["code"].trim() : void 0;
  const upperCode = codeField?.toUpperCase();
  const lowerCode = codeField?.toLowerCase();
  const notConfiguredWhat = upperCode === "NOT_CONFIGURED" && strictPlain(error) && structuredDetail === "" ? safeDetail(
    nonEmptyString(error["what"]) ?? nonEmptyString(error["message"]) ?? nonEmptyString(error["error"])
  ) : "";
  const effectiveStructured = structuredDetail !== "" ? structuredDetail : notConfiguredWhat;
  const rawDetail = effectiveStructured !== "" ? effectiveStructured : safeDetail(error);
  const lower = rawDetail.toLowerCase();
  const isDeniedCode = upperCode === "PERMISSION_DENIED" || lowerCode === "forbidden" || lowerCode === "access_denied" || lowerCode === "scope_not_allowed" || lowerCode === "principal_disabled";
  const isInputCode = upperCode === "INPUT_INVALID" || lowerCode === "invalid_request";
  const isUnavailableCode = upperCode === "UNAVAILABLE" || lowerCode === "unavailable";
  const isNeedsSignInCode = upperCode === "NEEDS_SIGN_IN";
  const isRateLimitedCode = upperCode === "RATE_LIMITED" || lowerCode === "rate_limited" || upperCode === "OVERLOADED" || lowerCode === "overloaded";
  const prefix = (
    // Consistent precedence with resourceToken and serviceTicket: denial > input > auth > unavailable > rate limit.
    isDeniedCode || status === 403 || status === 404 ? "PERMISSION_DENIED" : isInputCode || status === 400 || status === 422 ? "INPUT_INVALID" : isNeedsSignInCode || status === 401 ? "NEEDS_SIGN_IN" : isUnavailableCode || status !== void 0 && status >= 500 ? "UNAVAILABLE" : isRateLimitedCode || status === 429 ? "RATE_LIMITED" : status !== void 0 ? "NEEDS_SIGN_IN" : rawDetail.startsWith("PERMISSION_DENIED:") ? "PERMISSION_DENIED" : rawDetail.startsWith("INPUT_INVALID:") ? "INPUT_INVALID" : rawDetail.startsWith("NEEDS_SIGN_IN:") ? "NEEDS_SIGN_IN" : rawDetail.startsWith("UNAVAILABLE:") ? "UNAVAILABLE" : rawDetail.startsWith("RATE_LIMITED:") ? "RATE_LIMITED" : lower.includes("forbidden") || lower.includes("scope_not_allowed") || lower.includes("principal_disabled") || /(?:status|http)\s*[:=]?\s*403\b/.test(lower) ? "PERMISSION_DENIED" : lower.includes("unauthorized") || /(?:status|http)\s*[:=]?\s*401\b/.test(lower) ? "NEEDS_SIGN_IN" : lower.includes("invalid") || /(?:status|http)\s*[:=]?\s*400\b/.test(lower) ? "INPUT_INVALID" : lower.includes("unavailable") || lower.includes("timeout") || lower.includes("network") || lower.includes("econn") || /(?:status|http)\s*[:=]?\s*50[23]\b/.test(lower) ? "UNAVAILABLE" : lower.includes("rate_limited") || lower.includes("rate limit") || lower.includes("too many requests") || lower.includes("overloaded") || /(?:status|http)\s*[:=]?\s*429\b|\b429\s+too\s+many\s+requests\b/.test(lower) ? "RATE_LIMITED" : "NEEDS_SIGN_IN"
  );
  const safeWhat = effectiveStructured;
  switch (prefix) {
    case "RATE_LIMITED":
      return fail(
        "RATE_LIMITED",
        safeWhat === "" ? `the host rate-limited connector token requests for ${kind}` : safeWhat,
        structuredNext || "Wait briefly, then try again."
      );
    case "PERMISSION_DENIED":
      return fail(
        "PERMISSION_DENIED",
        safeWhat === "" ? `the host denied a connector token for ${kind}` : safeWhat,
        structuredNext || "Ask your workspace administrator to allow this connector."
      );
    case "INPUT_INVALID":
      return fail(
        "INPUT_INVALID",
        safeWhat === "" ? `the connector token request for ${kind} was invalid` : safeWhat,
        structuredNext || "Check the connector kind and requested scopes."
      );
    case "UNAVAILABLE":
      return fail(
        "UNAVAILABLE",
        safeWhat === "" ? `the host connector token service is unavailable for ${kind}` : safeWhat,
        structuredNext || "Try again; if it keeps failing, check the host connector broker."
      );
    case "NEEDS_SIGN_IN":
      return fail(
        "NEEDS_SIGN_IN",
        safeWhat === "" ? `the host could not issue a connector token for ${kind}` : safeWhat,
        structuredNext || `Authorize ${kind} in your workspace connector settings, then try again.`
      );
  }
}
async function resolveConnectorFromEndpoint(endpoint, kind, account, options, isExplicitOverride = false) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return fail("UNAVAILABLE", `the host connector token endpoint is not a valid URL`, "Configure a valid http:// or https:// connector token URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return fail("UNAVAILABLE", `the host connector token endpoint uses unsupported scheme ${url.protocol}`, "Use http:// or https:// for the connector token endpoint.");
  }
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(new Error("timeout")), timeoutMs);
  const signal = options.signal === void 0 ? timeoutController.signal : AbortSignal.any([options.signal, timeoutController.signal]);
  const env = options.env ?? process.env;
  const brokerToken = sameOriginBrokerToken(
    env,
    CONNECTOR_TOKEN_URL_ENV,
    CONNECTOR_TOKEN_AUTH_ENV,
    url,
    options.brokerToken,
    isExplicitOverride
  );
  const headers = {
    "content-type": "application/json",
    accept: "application/json",
    ...traceHeaders(options)
  };
  if (brokerToken !== void 0) headers["authorization"] = `Bearer ${brokerToken}`;
  const scope = connectorScopeString(options);
  try {
    const response = await fetchImpl(url.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify({
        kind,
        account,
        ...options.orgId === void 0 ? {} : { orgId: options.orgId },
        ...scope === void 0 ? {} : { scope },
        ...options.sessionID === void 0 ? {} : { sessionID: options.sessionID },
        ...options.forceRefresh === true ? { forceRefresh: true } : {}
      }),
      redirect: "error",
      signal
    });
    const text = await response.text().catch(() => "");
    let body = void 0;
    if (text.trim() !== "") {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    if (response.status === 401) {
      if (plain(body) && typeof body["code"] === "string" && body["code"].trim().toUpperCase() === "NOT_CONFIGURED") {
        const detail = safeDetail(body["what"] ?? body["message"] ?? body["error"]);
        if (detail !== "") {
          return fail(
            "NEEDS_SIGN_IN",
            detail,
            safeDetail(body["next"]) || `Ask your workspace administrator to configure ${kind}, then try again.`
          );
        }
      }
      return fail("NEEDS_SIGN_IN", `the host could not authenticate the connector request for ${kind}`, `Authorize ${kind} in your workspace connector settings, then try again.`);
    }
    if (response.status === 403) {
      const detail = endpointErrorDetail(body);
      return fail(
        "PERMISSION_DENIED",
        detail === "" ? `the host denied a connector token for ${kind}` : `the host denied a connector token for ${kind}: ${detail}`,
        "Ask your workspace administrator to allow this connector."
      );
    }
    if (response.status === 400 || response.status === 422) {
      const detail = endpointErrorDetail(body);
      return fail("INPUT_INVALID", detail === "" ? `the host rejected the connector token request for ${kind}` : detail, "Check the connector kind and requested scopes.");
    }
    if (response.status === 429) {
      return fail(
        "RATE_LIMITED",
        `the host rate-limited connector token requests for ${kind}`,
        "Wait briefly, then try again."
      );
    }
    if (response.status < 200 || response.status >= 300) {
      const detail = endpointErrorDetail(body);
      return fail(
        "UNAVAILABLE",
        detail === "" ? `the host connector token endpoint answered ${response.status}` : `the host connector token endpoint answered ${response.status}: ${detail}`,
        "Check the host connector token service and try again."
      );
    }
    const parsed = parseConnectorPayload(body, kind, "host", Date.now());
    if (parsed === void 0) {
      return fail("UNAVAILABLE", `the host connector token endpoint returned no access token for ${kind}`, "Check the host connector token response format and try again.");
    }
    return parsed;
  } catch (error) {
    if (options.signal?.aborted) {
      return fail("UNAVAILABLE", `the connector token request for ${kind} was cancelled`, "Try again.");
    }
    const detail = safeDetail(error);
    return fail(
      "UNAVAILABLE",
      detail === "" ? `the host connector token endpoint could not be reached` : `the host connector token endpoint could not be reached: ${detail}`,
      "Check that the host connector token service is running, then try again."
    );
  } finally {
    clearTimeout(timer);
  }
}
async function resolveConnectorFromBridge(bridge, kind, account, options) {
  const scope = connectorScopeString(options);
  const callInput = {
    ...options.orgId === void 0 ? {} : { orgId: options.orgId },
    ...scope === void 0 ? {} : { scope },
    ...options.scopes === void 0 ? {} : { scopes: options.scopes },
    account,
    ...options.sessionID === void 0 ? {} : { sessionID: options.sessionID },
    ...options.forceRefresh === true ? { forceRefresh: true } : {},
    traceparent: options.traceparent,
    tracestate: options.tracestate
  };
  try {
    let raw;
    if (typeof bridge === "function") {
      raw = await bridge(kind, callInput);
    } else if (typeof bridge.connectorToken === "function") {
      raw = await bridge.connectorToken(kind, callInput);
    } else if (typeof bridge.token === "function") {
      raw = await bridge.token(kind, { ...callInput, session: options.sessionID });
    }
    if (plain(raw) && raw["ok"] === false) {
      const detail = safeDetail(raw["what"] ?? raw["message"] ?? raw["error"]);
      const rawNext = safeDetail(raw["next"]);
      return classifyConnectorError({ code: raw["code"], status: raw["status"] }, kind, detail, rawNext);
    }
    const parsed = parseConnectorPayload(raw, kind, "host", Date.now());
    if (parsed !== void 0) return parsed;
    return fail(
      "NEEDS_SIGN_IN",
      `the host could not issue a connector token for ${kind}`,
      `Authorize ${kind} in your workspace connector settings, then try again.`
    );
  } catch (error) {
    return classifyConnectorError(error, kind);
  }
}
async function connectorToken(kind, options = {}) {
  if (typeof kind !== "string" || !CONNECTOR_KIND.test(kind)) {
    return fail(
      "INPUT_INVALID",
      `connector kind ${JSON.stringify(kind)} is not valid`,
      "Pass a lowercase connector kind such as slack or gws."
    );
  }
  const account = nonEmptyString(options.account) ?? DEFAULT_ALIAS;
  if (!isAlias(account)) {
    return fail(
      "INPUT_INVALID",
      `account ${JSON.stringify(account)} is not valid`,
      "Pass a lowercase account alias such as default or work."
    );
  }
  const env = options.env ?? process.env;
  const explicitEndpoint = nonEmptyString(options.endpoint) ?? connectorBrokerEndpoint(options.options, account);
  const endpoint = explicitEndpoint ?? nonEmptyString(env[CONNECTOR_TOKEN_URL_ENV]);
  if (endpoint !== void 0) {
    return resolveConnectorFromEndpoint(endpoint, kind, account, options, explicitEndpoint !== void 0);
  }
  const configuredSymbol = nonEmptyString(options.accessorSymbol) ?? optionValue(options.options, account, "connectorTokenAccessor");
  if (configuredSymbol !== void 0) {
    const bridge = readConnectorBridge(configuredSymbol);
    if (bridge === void 0) {
      return fail(
        "NEEDS_SIGN_IN",
        `the configured host connector token accessor is unavailable for ${kind}`,
        `Check that the host registered its connector token bridge, or authorize ${kind} in your workspace settings.`
      );
    }
    return resolveConnectorFromBridge(bridge, kind, account, options);
  }
  const defaultBridge = readConnectorBridge(DEFAULT_CONNECTOR_TOKEN_SYMBOL);
  if (defaultBridge !== void 0) {
    return resolveConnectorFromBridge(defaultBridge, kind, account, options);
  }
  const sharedBridge = readConnectorBridge(DEFAULT_RESOURCE_TOKEN_SYMBOL);
  if (sharedBridge !== void 0 && !isFunctionOnly(sharedBridge) && typeof sharedBridge.connectorToken === "function") {
    return resolveConnectorFromBridge(sharedBridge, kind, account, options);
  }
  const pluginName = options.manifest?.plugin.name ?? nonEmptyString(options.plugin) ?? kind;
  if (options.integration !== void 0) {
    const fromIntegration = await resolveFromIntegration(options.integration, pluginName, account, kind);
    if (fromIntegration !== void 0 && fromIntegration.ok) {
      return {
        ok: true,
        value: {
          accessToken: fromIntegration.value.accessToken,
          tokenType: "Bearer",
          kind,
          source: "opencode",
          ...fromIntegration.value.expiresAt === void 0 ? {} : { expiresAt: fromIntegration.value.expiresAt }
        }
      };
    }
  }
  return fail(
    "NEEDS_SIGN_IN",
    `${kind} connector is not authorized for account ${account}`,
    `Authorize ${kind} in your workspace connector settings, or configure a host connector token bridge.`
  );
}
function isFunctionOnly(value) {
  return typeof value === "function";
}
function createConnectorTokenAccessor(defaults = {}) {
  return {
    token(kind, callOptions = {}) {
      return connectorToken(kind, { ...defaults, ...callOptions });
    }
  };
}
var PROJECT_ROLES = ["owner", "manage", "edit", "view"];
var ENV_NAME_RE = /^[A-Z_][A-Z0-9_]*$/;
function resolveCredential(profile, env = process.env) {
  const rawProfile = profile.profile;
  if (!plain(rawProfile)) return { ok: true, value: void 0 };
  const entry = rawProfile["credential"];
  if (entry === void 0) return { ok: true, value: void 0 };
  if (!plain(entry)) {
    return { ok: false, problems: [`options.accounts.${profile.alias}.credential: must be a credential descriptor`] };
  }
  if (entry["kind"] === "env") {
    const name = entry["name"];
    if (typeof name !== "string" || !ENV_NAME_RE.test(name)) {
      return { ok: false, problems: [`options.accounts.${profile.alias}.credential.name: must be an environment variable name such as ASHBY_API_KEY`] };
    }
    const secret = nonEmptyString(env[name]);
    if (secret === void 0) {
      return { ok: false, problems: [`NEEDS_SIGN_IN: ${profile.alias} requires environment variable ${name}. Next step: set ${name} and retry.`] };
    }
    return { ok: true, value: { alias: profile.alias, secret, source: { kind: "env", name } } };
  }
  if (entry["kind"] === "pasted") {
    const secret = nonEmptyString(entry["value"]) ?? nonEmptyString(rawProfile["apiKey"]);
    if (secret === void 0) {
      return { ok: false, problems: [`NEEDS_SIGN_IN: ${profile.alias} has no pasted credential value. Next step: supply the credential and retry.`] };
    }
    return { ok: true, value: { alias: profile.alias, secret, source: { kind: "pasted" } } };
  }
  return { ok: false, problems: [`options.accounts.${profile.alias}.credential.kind: must be "env" or "pasted"`] };
}
var SERVICE_READ_METHOD_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
var SERVICE_READ_MAX_TIMEOUT_MS = 15e3;
var SERVICE_READ_DEFAULT_TIMEOUT_MS = 15e3;
var SERVICE_READ_MAX_PARAM_COUNT = 16;
var SERVICE_READ_MAX_PARAM_KEY = 64;
var SERVICE_READ_MAX_PARAM_VALUE = 1024;
var SERVICE_READ_MAX_RETRY_AFTER = 300;
var SERVICE_READ_RESERVED_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
function serviceReadFail(code, what, next, extra) {
  const cleanWhat = what.replace(/[.\s]+$/u, "");
  return {
    ok: false,
    code,
    ...extra?.status === void 0 ? {} : { status: extra.status },
    ...extra?.retryAfterSeconds === void 0 ? {} : { retryAfterSeconds: extra.retryAfterSeconds },
    what: cleanWhat,
    next,
    message: `${code}: ${cleanWhat}. Next step: ${next}`
  };
}
function clampRetryAfter(raw) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.min(SERVICE_READ_MAX_RETRY_AFTER, Math.max(1, Math.ceil(raw)));
  }
  if (typeof raw === "string" && /^\d+$/.test(raw.trim())) {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(SERVICE_READ_MAX_RETRY_AFTER, Math.max(1, parsed));
    }
  }
  return void 0;
}
function readServiceReadBridge(symbolName) {
  try {
    const found = globalThis[Symbol.for(symbolName)];
    if (typeof found === "function") return found;
    if (plain(found) && typeof found["serviceRead"] === "function") {
      return found;
    }
    return void 0;
  } catch {
    return void 0;
  }
}
function serviceReadExplicitEndpointOf(options, account) {
  return nonEmptyString(options.endpoint) ?? optionValue(options.options, account, "serviceReadEndpoint");
}
function serviceReadEndpointOf(options, account) {
  const env = options.env ?? process.env;
  return serviceReadExplicitEndpointOf(options, account) ?? nonEmptyString(env[SERVICE_READ_URL_ENV]);
}
function serviceReadSymbolOf(options, account) {
  return nonEmptyString(options.accessorSymbol) ?? optionValue(options.options, account, "serviceReadAccessor");
}
function hasServiceRead(options = {}) {
  const account = nonEmptyString(options.account) ?? DEFAULT_ALIAS;
  if (serviceReadEndpointOf(options, account) !== void 0) return true;
  const configuredSymbol = serviceReadSymbolOf(options, account);
  if (configuredSymbol !== void 0) return true;
  if (readServiceReadBridge(DEFAULT_SERVICE_READ_SYMBOL) !== void 0) return true;
  const shared = readServiceReadBridge(DEFAULT_RESOURCE_TOKEN_SYMBOL);
  return shared !== void 0 && typeof shared !== "function" && typeof shared.serviceRead === "function";
}
function parseServiceReadParams(raw) {
  if (raw === void 0) return { ok: true, value: void 0 };
  if (!strictPlain(raw)) {
    return serviceReadFail("INPUT_INVALID", "serviceRead params must be a plain object of string values", "Pass a flat map of string parameters.");
  }
  const entries = Object.entries(raw);
  if (entries.length > SERVICE_READ_MAX_PARAM_COUNT) {
    return serviceReadFail(
      "INPUT_INVALID",
      `serviceRead accepts at most ${SERVICE_READ_MAX_PARAM_COUNT} parameters`,
      "Remove unused parameters and try again."
    );
  }
  for (const ownKey of Object.getOwnPropertyNames(raw)) {
    if (SERVICE_READ_RESERVED_KEYS.has(ownKey)) {
      return serviceReadFail("INPUT_INVALID", "serviceRead parameter key is not valid", "Use short plain parameter names.");
    }
  }
  const clean = {};
  for (const [key, value] of entries) {
    if (SERVICE_READ_RESERVED_KEYS.has(key) || key.length === 0 || key.length > SERVICE_READ_MAX_PARAM_KEY) {
      return serviceReadFail("INPUT_INVALID", "serviceRead parameter key is not valid", "Use short plain parameter names.");
    }
    if (typeof value !== "string" || value.length > SERVICE_READ_MAX_PARAM_VALUE) {
      return serviceReadFail("INPUT_INVALID", `serviceRead parameter "${key}" must be a bounded string`, "Pass string parameter values within the limit.");
    }
    clean[key] = value;
  }
  return { ok: true, value: clean };
}
function classifyServiceReadCode(rawCode, status) {
  const upper = typeof rawCode === "string" ? rawCode.trim().toUpperCase() : void 0;
  if (upper === "PERMISSION_DENIED" || upper === "FORBIDDEN" || upper === "ACCESS_DENIED" || status === 403 || status === 404) {
    return "PERMISSION_DENIED";
  }
  if (upper === "INPUT_INVALID" || upper === "INVALID_REQUEST" || status === 400 || status === 422) {
    return "INPUT_INVALID";
  }
  if (upper === "NEEDS_SIGN_IN" || status === 401) {
    return "NEEDS_SIGN_IN";
  }
  if (upper === "RATE_LIMITED" || upper === "OVERLOADED" || status === 429) {
    return "RATE_LIMITED";
  }
  if (upper === "UNAVAILABLE" || status !== void 0 && status >= 500) {
    return "UNAVAILABLE";
  }
  return "UNAVAILABLE";
}
function parseServiceReadPayload(payload, service, method, fallbackStatus, fallbackRetryAfter) {
  if (plain(payload) && payload["ok"] === true && typeof payload["status"] === "number" && Object.hasOwn(payload, "body")) {
    const retryAfterSeconds = clampRetryAfter(payload["retryAfterSeconds"]) ?? fallbackRetryAfter;
    return {
      ok: true,
      status: payload["status"],
      body: payload["body"],
      ...typeof payload["contentType"] === "string" ? { contentType: payload["contentType"] } : {},
      ...typeof payload["credentialID"] === "string" ? { credentialID: payload["credentialID"] } : {},
      ...typeof payload["credentialRevision"] === "string" ? { credentialRevision: payload["credentialRevision"] } : {},
      ...typeof payload["omittedCount"] === "number" && Number.isFinite(payload["omittedCount"]) && payload["omittedCount"] >= 0 ? { omittedCount: Math.trunc(payload["omittedCount"]) } : {},
      ...retryAfterSeconds === void 0 ? {} : { retryAfterSeconds },
      ...Object.hasOwn(payload, "rateLimit") && payload["rateLimit"] !== void 0 ? { rateLimit: payload["rateLimit"] } : {},
      ...typeof payload["scopes"] === "string" ? { scopes: payload["scopes"] } : {}
    };
  }
  if (plain(payload) && payload["ok"] === false) {
    const status = typeof payload["status"] === "number" ? payload["status"] : fallbackStatus;
    const code = classifyServiceReadCode(payload["code"], status);
    const retryAfterSeconds = clampRetryAfter(payload["retryAfterSeconds"]) ?? fallbackRetryAfter;
    const what = safeDetail(payload["what"] ?? payload["message"] ?? payload["error"]) || `host read proxy refused ${service}.${method}`;
    const next = safeDetail(payload["next"]) || (code === "RATE_LIMITED" ? "Retry after retryAfterSeconds." : code === "PERMISSION_DENIED" ? "Check the service read policy and allowed operations." : code === "NEEDS_SIGN_IN" ? `Authorize ${service} in your workspace connector settings, then try again.` : code === "INPUT_INVALID" ? "Check the service, method and parameters." : "Check the host read proxy and try again.");
    return serviceReadFail(code, what, next, { status, retryAfterSeconds });
  }
  if (fallbackStatus !== void 0 && (fallbackStatus < 200 || fallbackStatus >= 300)) {
    const code = classifyServiceReadCode(void 0, fallbackStatus);
    const detail = endpointErrorDetail(payload);
    return serviceReadFail(
      code,
      detail === "" ? `host read proxy answered ${fallbackStatus} for ${service}.${method}` : detail,
      code === "RATE_LIMITED" ? "Retry after retryAfterSeconds." : "Check the host read proxy and try again.",
      { status: fallbackStatus, retryAfterSeconds: fallbackRetryAfter }
    );
  }
  return serviceReadFail(
    "UNAVAILABLE",
    `host read proxy returned an invalid response for ${service}.${method}`,
    "Check the host read proxy response format and try again.",
    { status: fallbackStatus }
  );
}
async function callServiceReadEndpoint(endpoint, request, options, isExplicitOverride = false) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return serviceReadFail("UNAVAILABLE", "the host read proxy endpoint is not a valid URL", "Configure a valid http:// or https:// read proxy URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return serviceReadFail("UNAVAILABLE", `the host read proxy endpoint uses unsupported scheme ${url.protocol}`, "Use http:// or https:// for the read proxy endpoint.");
  }
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const timeoutMs = request.timeoutMs ?? SERVICE_READ_DEFAULT_TIMEOUT_MS;
  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(new Error("timeout")), timeoutMs);
  const signal = options.signal === void 0 ? timeoutController.signal : AbortSignal.any([options.signal, timeoutController.signal]);
  const env = options.env ?? process.env;
  const brokerToken = sameOriginBrokerToken(
    env,
    SERVICE_READ_URL_ENV,
    SERVICE_READ_AUTH_ENV,
    url,
    options.brokerToken,
    isExplicitOverride
  );
  const headers = {
    "content-type": "application/json",
    accept: "application/json",
    ...traceHeaders(options)
  };
  if (brokerToken !== void 0) headers["authorization"] = `Bearer ${brokerToken}`;
  try {
    const response = await fetchImpl(url.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify(request),
      redirect: "error",
      signal
    });
    const retryAfterHeader = clampRetryAfter(response.headers.get("retry-after") ?? void 0);
    const text = await response.text().catch(() => "");
    let body = void 0;
    if (text.trim() !== "") {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    return parseServiceReadPayload(body, request.service, request.method, response.status, retryAfterHeader);
  } catch (error) {
    if (options.signal?.aborted) {
      return serviceReadFail("UNAVAILABLE", `the serviceRead request for ${request.service}.${request.method} was cancelled`, "Try again.");
    }
    const detail = safeDetail(error);
    return serviceReadFail(
      "UNAVAILABLE",
      detail === "" ? "the host read proxy endpoint could not be reached" : `the host read proxy endpoint could not be reached: ${detail}`,
      "Check that the host read proxy is running, then try again."
    );
  } finally {
    clearTimeout(timer);
  }
}
async function callServiceReadBridge(bridge, request) {
  try {
    const raw = typeof bridge === "function" ? await bridge(request) : await bridge.serviceRead?.(request);
    return parseServiceReadPayload(raw, request.service, request.method);
  } catch (error) {
    const status = plain(error) && typeof error["status"] === "number" ? error["status"] : void 0;
    const rawCode = plain(error) ? error["code"] : void 0;
    const retryAfterSeconds = plain(error) ? clampRetryAfter(error["retryAfterSeconds"]) : void 0;
    const code = classifyServiceReadCode(rawCode, status);
    return serviceReadFail(
      code,
      `host read proxy call failed for ${request.service}.${request.method}`,
      code === "RATE_LIMITED" ? "Retry after retryAfterSeconds." : "Check the host read proxy and try again.",
      { status, retryAfterSeconds }
    );
  }
}
async function serviceRead(service, method, options = {}) {
  if (typeof service !== "string" || !CONNECTOR_KIND.test(service)) {
    return serviceReadFail("INPUT_INVALID", `service ${JSON.stringify(service)} is not valid`, "Pass a lowercase service identifier.");
  }
  if (typeof method !== "string" || !SERVICE_READ_METHOD_RE.test(method) || method.includes("..")) {
    return serviceReadFail("INPUT_INVALID", `method ${JSON.stringify(method)} is not valid`, "Pass an allow-listed read method name.");
  }
  const account = options.account === void 0 ? DEFAULT_ALIAS : nonEmptyString(options.account);
  if (account === void 0 || !isAlias(account)) {
    return serviceReadFail("INPUT_INVALID", `account ${JSON.stringify(options.account)} is not valid`, "Pass a lowercase account alias such as default or work.");
  }
  const checkedParams = parseServiceReadParams(options.params);
  if (!checkedParams.ok) return checkedParams;
  const timeoutMs = options.timeoutMs === void 0 ? void 0 : Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? Math.min(SERVICE_READ_MAX_TIMEOUT_MS, Math.max(1, Math.trunc(options.timeoutMs))) : SERVICE_READ_DEFAULT_TIMEOUT_MS;
  const request = {
    service,
    method,
    ...checkedParams.value === void 0 ? {} : { params: checkedParams.value },
    ...options.account === void 0 ? {} : { account },
    ...options.sessionID === void 0 ? {} : { sessionID: options.sessionID },
    ...timeoutMs === void 0 ? {} : { timeoutMs },
    ...options.traceparent === void 0 ? {} : { traceparent: options.traceparent },
    ...options.tracestate === void 0 ? {} : { tracestate: options.tracestate }
  };
  const explicitEndpoint = serviceReadExplicitEndpointOf(options, account);
  const env = options.env ?? process.env;
  const endpoint = explicitEndpoint ?? nonEmptyString(env[SERVICE_READ_URL_ENV]);
  if (endpoint !== void 0) {
    return callServiceReadEndpoint(endpoint, request, options, explicitEndpoint !== void 0);
  }
  const configuredSymbol = serviceReadSymbolOf(options, account);
  if (configuredSymbol !== void 0) {
    const bridge = readServiceReadBridge(configuredSymbol);
    if (bridge === void 0) {
      return serviceReadFail(
        "UNAVAILABLE",
        `the configured host serviceRead accessor is unavailable for ${service}`,
        "Check that the host registered its serviceRead bridge, then try again."
      );
    }
    return callServiceReadBridge(bridge, request);
  }
  const defaultBridge = readServiceReadBridge(DEFAULT_SERVICE_READ_SYMBOL);
  if (defaultBridge !== void 0) {
    return callServiceReadBridge(defaultBridge, request);
  }
  const sharedBridge = readServiceReadBridge(DEFAULT_RESOURCE_TOKEN_SYMBOL);
  if (sharedBridge !== void 0 && typeof sharedBridge !== "function" && typeof sharedBridge.serviceRead === "function") {
    return callServiceReadBridge(sharedBridge, request);
  }
  return serviceReadFail(
    "UNAVAILABLE",
    `no host serviceRead capability is configured for ${service}`,
    "Configure a host serviceRead endpoint or bridge before calling serviceRead."
  );
}
function createServiceReadAccessor(defaults = {}) {
  return {
    read(service, method, callOptions = {}) {
      return serviceRead(service, method, { ...defaults, ...callOptions });
    }
  };
}

export {
  DEFAULT_ALIAS,
  ALIAS_PATTERN,
  isAlias,
  aliasProblem,
  generateAccountAlias,
  accountName,
  accountLabel,
  DEFAULT_RESOURCE_TOKEN_SYMBOL,
  RESOURCE_TOKEN_URL_ENV,
  RESOURCE_TOKEN_AUTH_ENV,
  DEFAULT_CONNECTOR_TOKEN_SYMBOL,
  CONNECTOR_TOKEN_URL_ENV,
  CONNECTOR_TOKEN_AUTH_ENV,
  DEFAULT_SERVICE_READ_SYMBOL,
  SERVICE_READ_URL_ENV,
  SERVICE_READ_AUTH_ENV,
  resourceToken,
  createResourceTokenAccessor,
  connectorToken,
  createConnectorTokenAccessor,
  PROJECT_ROLES,
  resolveCredential,
  hasServiceRead,
  serviceRead,
  createServiceReadAccessor
};
