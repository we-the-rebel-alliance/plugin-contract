// @we-the-rebel-alliance/plugin-contract 0.6.0. Built by scripts/build.mjs; do not edit.
import {
  traceHeaders
} from "./chunk-M3MLTHAK.js";
import {
  AUDIENCE_NAME
} from "./chunk-SCC75W7U.js";
import {
  secretKinds
} from "./chunk-4K3SASVI.js";

// src/credentials.ts
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

// src/accounts/alias.ts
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
var LEGACY_IDENTITY_ACCESSOR_SYMBOL = "metal.identity";
var RESOURCE_TOKEN_URL_ENV = "OPENCODE_RESOURCE_TOKEN_URL";
var RESOURCE_TOKEN_AUTH_ENV = "OPENCODE_RESOURCE_TOKEN_AUTH";
var DEFAULT_TIMEOUT_MS = 1e4;
var MAX_ERROR_TEXT = 200;
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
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
function parseTokenPayload(payload, audience, source, nowMs, deprecated) {
  if (typeof payload === "string") {
    const token = payload.trim();
    if (token === "") return void 0;
    return {
      ok: true,
      value: {
        accessToken: token,
        tokenType: "Bearer",
        audience,
        source,
        ...deprecated === true ? { deprecated: true } : {}
      }
    };
  }
  if (!plain(payload)) return void 0;
  const rawToken = nonEmptyString(payload["accessToken"]) ?? nonEmptyString(payload["access_token"]) ?? nonEmptyString(payload["token"]);
  if (rawToken === void 0) return void 0;
  let expiresAt;
  if (typeof payload["expiresAt"] === "number" && Number.isFinite(payload["expiresAt"])) {
    expiresAt = payload["expiresAt"];
  } else if (typeof payload["expires_at"] === "number" && Number.isFinite(payload["expires_at"])) {
    expiresAt = payload["expires_at"];
  } else if (typeof payload["expires_in"] === "number" && Number.isFinite(payload["expires_in"])) {
    expiresAt = Math.floor(nowMs / 1e3) + Math.max(0, Math.floor(payload["expires_in"]));
  }
  return {
    ok: true,
    value: {
      accessToken: rawToken,
      tokenType: "Bearer",
      audience,
      source,
      ...expiresAt === void 0 ? {} : { expiresAt },
      ...deprecated === true ? { deprecated: true } : {}
    }
  };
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
async function resolveFromEndpoint(endpoint, audience, account, options) {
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
  const brokerToken = options.brokerToken ?? nonEmptyString(env[RESOURCE_TOKEN_AUTH_ENV]);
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
      body: JSON.stringify({
        audience,
        account,
        ...options.sessionID === void 0 ? {} : { sessionID: options.sessionID }
      }),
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
      return fail("NEEDS_SIGN_IN", `the host could not authenticate the request for ${audience}`, "Sign in, then try again.");
    }
    if (response.status === 403) {
      return fail("PERMISSION_DENIED", `the host denied a resource token for ${audience}`, "Ask the host owner or operator to allow this audience.");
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
    return parsed;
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
async function resolveFromBridge(bridge, audience, account, options, source, deprecated) {
  try {
    let raw;
    if (typeof bridge.resourceToken === "function") {
      raw = await bridge.resourceToken(audience, {
        sessionID: options.sessionID,
        account,
        traceparent: options.traceparent,
        tracestate: options.tracestate
      });
    } else if (typeof bridge.token === "function") {
      raw = await bridge.token(audience, {
        session: options.sessionID,
        sessionID: options.sessionID,
        account,
        traceparent: options.traceparent,
        tracestate: options.tracestate
      });
    }
    const parsed = parseTokenPayload(raw, audience, source, Date.now(), deprecated);
    if (parsed !== void 0) return parsed;
    return fail(
      "NEEDS_SIGN_IN",
      `the host could not issue a resource token for ${audience}`,
      "Sign in, or ask the host to grant this session access."
    );
  } catch {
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
  const account = nonEmptyString(options.account) ?? DEFAULT_ALIAS;
  const env = options.env ?? process.env;
  const endpoint = nonEmptyString(options.endpoint) ?? optionValue(options.options, account, "resourceTokenEndpoint") ?? nonEmptyString(env[RESOURCE_TOKEN_URL_ENV]);
  if (endpoint !== void 0) {
    return resolveFromEndpoint(endpoint, audience, account, options);
  }
  const configuredNeutralSymbol = nonEmptyString(options.accessorSymbol) ?? optionValue(options.options, account, "resourceTokenAccessor");
  if (configuredNeutralSymbol !== void 0 && configuredNeutralSymbol !== LEGACY_IDENTITY_ACCESSOR_SYMBOL) {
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
  if (options.allowLegacyAlias !== false) {
    const legacyName = optionValue(options.options, account, "identityAccessor") ?? (configuredNeutralSymbol === LEGACY_IDENTITY_ACCESSOR_SYMBOL ? LEGACY_IDENTITY_ACCESSOR_SYMBOL : LEGACY_IDENTITY_ACCESSOR_SYMBOL);
    const legacyBridge = readSymbolBridge(legacyName);
    if (legacyBridge !== void 0) {
      return resolveFromBridge(legacyBridge, audience, account, options, "legacy-alias", true);
    }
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

export {
  DEFAULT_ALIAS,
  ALIAS_PATTERN,
  isAlias,
  aliasProblem,
  accountName,
  accountLabel,
  DEFAULT_RESOURCE_TOKEN_SYMBOL,
  LEGACY_IDENTITY_ACCESSOR_SYMBOL,
  RESOURCE_TOKEN_URL_ENV,
  RESOURCE_TOKEN_AUTH_ENV,
  resourceToken,
  createResourceTokenAccessor,
  resolveCredential
};
