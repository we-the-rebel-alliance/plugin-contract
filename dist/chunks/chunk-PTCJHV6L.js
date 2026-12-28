// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.10. Built by scripts/build.mjs; do not edit.

// src/lazy.ts
var DEFAULT_DYNAMIC_ACCOUNTS_STORAGE_KEY = "accounts.dynamic.v1";
var WAKE_EVENT_TYPES = ["credential.updated", "credential.switched", "integration.updated", "mcp.status.changed"];
var VALID_MCP_OAUTH_MODES = ["none", "redirect", "client"];
var KNOWN_MCP_OAUTH_KEYS = /* @__PURE__ */ new Set([
  "client_id",
  "scope",
  "callback_port",
  "redirect_uri",
  "auth_server_metadata_url"
]);
var KNOWN_MCP_TIMEOUT_KEYS = /* @__PURE__ */ new Set(["startup", "catalog", "execution"]);
var KNOWN_MCP_OAUTH_ENV_KEYS = /* @__PURE__ */ new Set(["redirectUri", "callbackPort"]);
var ENV_VAR_NAME_RE = /^[A-Z_][A-Z0-9_]*$/;
var WEBSEARCH_DEFAULT_RE = /^[a-z][a-z0-9-]{0,63}$/;
var LOOPBACK_HOSTS = /* @__PURE__ */ new Set(["localhost", "127.0.0.1", "[::1]"]);
var CONTROL_OR_SPACE_RE = /[\u0000-\u0020\u007f-\u009f]/;
var FORBIDDEN_OAUTH_SECRET_KEYS = ["clientSecret", "client_secret"];
var KNOWN_LAZY_SPEC_KEYS = /* @__PURE__ */ new Set([
  "name",
  "title",
  "version",
  "hostRange",
  "testedHosts",
  "via",
  "mcpUrl",
  "mcpOAuth",
  "mcpOAuthConfig",
  "mcpOAuthEnv",
  "mcpHeaders",
  "timeout",
  "websearchDefault",
  "integrationMethods",
  "pluginEntry",
  "dynamicStorageKey",
  "accountsRpc"
]);
var ALIAS_RE = /^[a-z][a-z0-9]{0,31}$/;
var ENVELOPE_OPT_KEYS = ["grant", "consumer", "traceparent", "tracestate"];
var ALLOWED_ENVELOPE_KEYS = /* @__PURE__ */ new Set(["sessionID", "input", ...ENVELOPE_OPT_KEYS]);
var SHORTFALL_FIX_ENUM = Object.freeze(["sign_in", "settings", "provider_admin", "none"]);
var FAILED_ERROR_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    code: { type: "string" },
    next: { type: "string" },
    retryAfterSec: { type: "number", minimum: 0 },
    account: { type: "string", minLength: 1 },
    shortfall: {
      type: "object",
      properties: {
        what: { type: "string", minLength: 1 },
        fix: { type: "string", enum: SHORTFALL_FIX_ENUM },
        signIn: { type: "object", additionalProperties: true }
      },
      required: ["what", "fix"],
      additionalProperties: false
    }
  },
  required: ["code", "next"],
  additionalProperties: false
});
function isObjectLike(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isPlainRecord(value) {
  if (!isObjectLike(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function withStandardValidator(schema, validate) {
  const out = { ...schema };
  Object.defineProperty(out, "~standard", {
    enumerable: false,
    value: { version: 1, vendor: "plugin-contract", validate }
  });
  return out;
}
function validateEnvelope(value, emptyInput) {
  if (!isPlainRecord(value)) return { issues: [{ message: "expected RPC envelope object" }] };
  const sessionID = value["sessionID"];
  if (typeof sessionID !== "string" || sessionID.length === 0) {
    return { issues: [{ message: "sessionID must be a non-empty string" }] };
  }
  const input = value["input"];
  if (!isPlainRecord(input)) {
    return { issues: [{ message: "input must be an object" }] };
  }
  for (const key of Object.keys(value)) {
    if (!ALLOWED_ENVELOPE_KEYS.has(key)) {
      return { issues: [{ message: `unexpected field "${key}" in RPC envelope` }] };
    }
  }
  for (const key of ENVELOPE_OPT_KEYS) {
    const v = value[key];
    if (v !== void 0 && (typeof v !== "string" || v.length === 0)) {
      return { issues: [{ message: `${key} must be a non-empty string` }] };
    }
  }
  if (emptyInput && Object.keys(input).length > 0) {
    return { issues: [{ message: "status input must be empty" }] };
  }
  return { value };
}
function statusEnvelopeSchema() {
  return withStandardValidator(
    {
      type: "object",
      properties: {
        sessionID: { type: "string", minLength: 1 },
        input: { type: "object", properties: {}, additionalProperties: false },
        grant: { type: "string", minLength: 1 },
        consumer: { type: "string", minLength: 1 },
        traceparent: { type: "string", minLength: 1 },
        tracestate: { type: "string", minLength: 1 }
      },
      required: ["sessionID", "input"],
      additionalProperties: false
    },
    (value) => validateEnvelope(value, true)
  );
}
function accountRpcEnvelopeSchema() {
  return withStandardValidator(
    {
      type: "object",
      properties: {
        sessionID: { type: "string", minLength: 1 },
        input: { type: "object", additionalProperties: true },
        grant: { type: "string", minLength: 1 },
        consumer: { type: "string", minLength: 1 },
        traceparent: { type: "string", minLength: 1 },
        tracestate: { type: "string", minLength: 1 }
      },
      required: ["sessionID", "input"],
      additionalProperties: false
    },
    (value) => validateEnvelope(value, false)
  );
}
function objectOutputSchema() {
  return withStandardValidator(
    { type: "object" },
    (value) => isPlainRecord(value) ? { value } : { issues: [{ message: "expected object output" }] }
  );
}
function serverOrIntegrationName(pluginName, alias) {
  return alias === "default" ? pluginName : `${pluginName}-${alias}`;
}
function labelFor(title, alias) {
  return alias === "default" ? title : `${title} (${alias})`;
}
function validateMcpOAuthMode(spec) {
  if (spec.via === "mcp") {
    if (spec.mcpOAuth === void 0 || !VALID_MCP_OAUTH_MODES.includes(spec.mcpOAuth)) {
      throw new Error(
        `LazyPluginSpec.mcpOAuth is required for via: "mcp" plugins and must be "none", "redirect", or "client" (got ${JSON.stringify(spec.mcpOAuth)}). Choose the mode that matches what the awake plugin passes to OpenCode.`
      );
    }
    return spec.mcpOAuth;
  }
  if (spec.mcpOAuth !== void 0 && !VALID_MCP_OAUTH_MODES.includes(spec.mcpOAuth)) {
    throw new Error(
      `LazyPluginSpec.mcpOAuth must be "none", "redirect", or "client" when provided (got ${JSON.stringify(spec.mcpOAuth)}).`
    );
  }
  return spec.mcpOAuth;
}
var UNSAFE_SPEC_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
function assertSafeNestedObject(value, label) {
  if (!isPlainRecord(value)) {
    throw new Error(`${label} must be a plain object.`);
  }
  const check = (node, path) => {
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) check(node[i], `${path}[${i}]`);
      return;
    }
    if (!isPlainRecord(node)) return;
    for (const key of Object.keys(node)) {
      if (UNSAFE_SPEC_KEYS.has(key)) {
        throw new Error(`${path} does not allow key ${JSON.stringify(key)}.`);
      }
      check(node[key], `${path}.${key}`);
    }
  };
  check(value, label);
}
function validateLazySpecKeys(spec) {
  if (!isPlainRecord(spec)) {
    throw new Error("LazyPluginSpec must be a plain object.");
  }
  for (const key of Object.keys(spec)) {
    if (!KNOWN_LAZY_SPEC_KEYS.has(key)) {
      throw new Error(
        `LazyPluginSpec contains unsupported field ${JSON.stringify(key)}. Add support to plugin-contract/lazy before sleeping this plugin.`
      );
    }
  }
  if (spec.via !== "mcp" && spec.via !== "integration") {
    throw new Error(`LazyPluginSpec.via must be "mcp" or "integration" (got ${JSON.stringify(spec.via)}).`);
  }
  if (spec.accountsRpc !== void 0 && typeof spec.accountsRpc !== "boolean") {
    throw new Error(`LazyPluginSpec.accountsRpc must be a boolean when provided (got ${JSON.stringify(spec.accountsRpc)}).`);
  }
  if (spec.mcpHeaders !== void 0) {
    assertSafeNestedObject(spec.mcpHeaders, "LazyPluginSpec.mcpHeaders");
    for (const [k, v] of Object.entries(spec.mcpHeaders)) {
      if (typeof v !== "string") {
        throw new Error(`LazyPluginSpec.mcpHeaders.${k} must be a string (got ${JSON.stringify(v)}).`);
      }
    }
  }
  if (spec.integrationMethods !== void 0) {
    if (!Array.isArray(spec.integrationMethods)) {
      throw new Error("LazyPluginSpec.integrationMethods must be an array.");
    }
    for (let i = 0; i < spec.integrationMethods.length; i += 1) {
      assertSafeNestedObject(spec.integrationMethods[i], `LazyPluginSpec.integrationMethods[${i}]`);
    }
  }
}
function validateMcpOAuthConfig(spec, mcpOAuth) {
  const cfg = spec.mcpOAuthConfig;
  if (cfg === void 0) return void 0;
  if (spec.via !== "mcp") {
    throw new Error(`LazyPluginSpec.mcpOAuthConfig is only valid for via: "mcp" plugins (got via: ${JSON.stringify(spec.via)}).`);
  }
  if (cfg === false) {
    if (mcpOAuth !== "none") {
      throw new Error(
        `LazyPluginSpec.mcpOAuthConfig: false requires mcpOAuth: "none" (got ${JSON.stringify(mcpOAuth)}).`
      );
    }
    return false;
  }
  if (!isPlainRecord(cfg)) {
    throw new Error("LazyPluginSpec.mcpOAuthConfig must be a plain object or false.");
  }
  const out = {};
  for (const key of Object.keys(cfg)) {
    if (key === "client_secret") {
      throw new Error(
        `LazyPluginSpec.mcpOAuthConfig does not allow field "client_secret" because sleeping stubs must never embed secrets.`
      );
    }
    if (!KNOWN_MCP_OAUTH_KEYS.has(key)) {
      throw new Error(
        `LazyPluginSpec.mcpOAuthConfig contains unsupported field ${JSON.stringify(key)}. Add support to plugin-contract/lazy before sleeping this plugin.`
      );
    }
    const value = cfg[key];
    if (value === void 0) continue;
    if (key === "callback_port") {
      if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 65535) {
        throw new Error(
          `LazyPluginSpec.mcpOAuthConfig.callback_port must be an integer between 1 and 65535 (got ${JSON.stringify(value)}).`
        );
      }
      out[key] = value;
      continue;
    }
    if (typeof value !== "string" || value.length === 0 || value.trim() !== value || /[\x00-\x1f\x7f]/.test(value)) {
      throw new Error(
        `LazyPluginSpec.mcpOAuthConfig.${key} must be a non-empty string with no leading or trailing whitespace or control characters (got ${JSON.stringify(value)}).`
      );
    }
    out[key] = value;
  }
  return out;
}
function validateMcpTimeout(spec) {
  const timeout = spec.timeout;
  if (timeout === void 0) return void 0;
  if (spec.via !== "mcp") {
    throw new Error(`LazyPluginSpec.timeout is only valid for via: "mcp" plugins (got via: ${JSON.stringify(spec.via)}).`);
  }
  if (!isPlainRecord(timeout)) {
    throw new Error("LazyPluginSpec.timeout must be a plain object.");
  }
  const out = {};
  for (const key of Object.keys(timeout)) {
    if (!KNOWN_MCP_TIMEOUT_KEYS.has(key)) {
      throw new Error(`LazyPluginSpec.timeout contains unsupported field ${JSON.stringify(key)}.`);
    }
    const value = timeout[key];
    if (value === void 0) continue;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`LazyPluginSpec.timeout.${key} must be a positive safe integer (got ${JSON.stringify(value)}).`);
    }
    out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : void 0;
}
function validateMcpOAuthEnv(spec) {
  const envSpec = spec.mcpOAuthEnv;
  if (envSpec === void 0) return void 0;
  if (spec.via !== "mcp") {
    throw new Error(`LazyPluginSpec.mcpOAuthEnv is only valid for via: "mcp" plugins (got via: ${JSON.stringify(spec.via)}).`);
  }
  if (!isPlainRecord(envSpec)) {
    throw new Error("LazyPluginSpec.mcpOAuthEnv must be a plain object.");
  }
  const out = {};
  for (const key of Object.keys(envSpec)) {
    if (!KNOWN_MCP_OAUTH_ENV_KEYS.has(key)) {
      throw new Error(`LazyPluginSpec.mcpOAuthEnv contains unsupported field ${JSON.stringify(key)}.`);
    }
    const value = envSpec[key];
    if (value === void 0) continue;
    if (typeof value !== "string" || !ENV_VAR_NAME_RE.test(value)) {
      throw new Error(
        `LazyPluginSpec.mcpOAuthEnv.${key} must be a valid environment variable name matching /^[A-Z_][A-Z0-9_]*$/ (got ${JSON.stringify(value)}).`
      );
    }
    out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : void 0;
}
function validateWebsearchDefault(spec) {
  const value = spec.websearchDefault;
  if (value === void 0) return void 0;
  if (typeof value !== "string" || !WEBSEARCH_DEFAULT_RE.test(value)) {
    throw new Error(
      `LazyPluginSpec.websearchDefault must match /^[a-z][a-z0-9-]{0,63}$/ (got ${JSON.stringify(value)}).`
    );
  }
  return value;
}
function assertNoOAuthSecret(raw, label) {
  if (!isPlainRecord(raw)) return;
  for (const key of FORBIDDEN_OAUTH_SECRET_KEYS) {
    if (Object.hasOwn(raw, key) && raw[key] !== void 0) {
      throw new Error(
        `OPTIONS_INVALID: ${label}.${key} is forbidden in sleeping stubs because secrets must never be forwarded.`
      );
    }
  }
}
function isValidRedirectUri(raw) {
  if (raw.length === 0 || raw.trim() !== raw) return false;
  if (CONTROL_OR_SPACE_RE.test(raw) || raw.includes("\\") || raw.includes("@") || raw.includes("?") || raw.includes("#")) {
    return false;
  }
  if (!/^https?:\/\/[^/]/i.test(raw)) return false;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.username !== "" || parsed.password !== "" || parsed.search !== "" || parsed.hash !== "" || parsed.hostname === "") {
    return false;
  }
  if (parsed.protocol === "https:") return true;
  if (parsed.protocol === "http:") return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  return false;
}
function readEnvString(name) {
  if (name === void 0) return void 0;
  const env = globalThis.process?.env;
  if (!env) return void 0;
  const raw = env[name];
  return typeof raw === "string" && raw.length > 0 ? raw : void 0;
}
function parseEnvPort(raw) {
  if (raw === void 0 || !/^\d+$/.test(raw)) return void 0;
  const port = Number(raw);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : void 0;
}
function oauthFromOptions(options, alias, mode, staticConfig, envSpec) {
  const topOauth = options?.["oauth"];
  assertNoOAuthSecret(topOauth, "options.oauth");
  const accounts = options?.["accounts"];
  const aliasEntry = isPlainRecord(accounts) && Object.hasOwn(accounts, alias) ? accounts[alias] : void 0;
  const aliasOauth = isPlainRecord(aliasEntry) ? aliasEntry["oauth"] : void 0;
  assertNoOAuthSecret(aliasOauth, `options.accounts.${alias}.oauth`);
  if (staticConfig === false) return false;
  const out = {};
  const pickField = (key) => {
    if (isPlainRecord(aliasOauth) && Object.hasOwn(aliasOauth, key) && aliasOauth[key] !== void 0) {
      return aliasOauth[key];
    }
    if (isPlainRecord(topOauth) && Object.hasOwn(topOauth, key) && topOauth[key] !== void 0) {
      return topOauth[key];
    }
    return void 0;
  };
  if (mode !== "none" && mode !== void 0) {
    const redirectCandidate = pickField("redirectUri");
    const redirectUri = redirectCandidate !== void 0 ? redirectCandidate : readEnvString(envSpec?.redirectUri);
    if (typeof redirectUri === "string" && isValidRedirectUri(redirectUri)) out["redirect_uri"] = redirectUri;
    const portCandidate = pickField("callbackPort");
    const port = portCandidate !== void 0 ? portCandidate : parseEnvPort(readEnvString(envSpec?.callbackPort));
    if (typeof port === "number" && Number.isInteger(port) && port >= 1 && port <= 65535) {
      out["callback_port"] = port;
    }
    if (mode === "client") {
      const clientId = pickField("clientId");
      if (typeof clientId === "string" && clientId.startsWith("https://")) out["client_id"] = clientId;
    }
  }
  if (staticConfig !== void 0) {
    for (const [k, v] of Object.entries(staticConfig)) {
      if (v !== void 0) out[k] = v;
    }
  }
  return out;
}
function unwrapList(raw) {
  if (Array.isArray(raw)) return raw;
  if (isObjectLike(raw) && Array.isArray(raw["data"])) return raw["data"];
  return [];
}
async function activeAliases(ctx, storageKey) {
  const found = /* @__PURE__ */ new Set();
  const opts = ctx.options?.["accounts"];
  if (isPlainRecord(opts)) {
    for (const key of Object.keys(opts)) {
      if (ALIAS_RE.test(key)) found.add(key);
    }
  }
  if (found.size === 0) found.add("default");
  try {
    const stored = await ctx.storage?.get(storageKey);
    if (Array.isArray(stored)) {
      for (const entry of stored) {
        const alias = isPlainRecord(entry) ? entry["alias"] : void 0;
        if (typeof alias === "string" && ALIAS_RE.test(alias)) found.add(alias);
      }
    }
  } catch {
  }
  return [...found];
}
async function isActiveConnection(ctx, id) {
  const active = ctx.integration?.connection?.active;
  if (typeof active !== "function") return false;
  try {
    const res = await active.call(ctx.integration?.connection, id);
    if (res === void 0 || res === null || res === false) return false;
    if (typeof res === "object" && "ok" in res && res.ok === false) return false;
    return true;
  } catch {
    return false;
  }
}
async function hasAnyConnectedAccount(ctx, spec, aliases) {
  if (spec.via === "local") return false;
  const names = new Set(aliases.map((alias) => serverOrIntegrationName(spec.name, alias)));
  if (spec.via === "integration") {
    for (const id of names) {
      if (await isActiveConnection(ctx, id)) return true;
    }
    return false;
  }
  try {
    const listed = unwrapList(await ctx.integration?.list?.());
    for (const item of listed) {
      if (!isPlainRecord(item)) continue;
      const id = item["id"];
      const itemName = item["name"];
      if (typeof id === "string" && typeof itemName === "string" && names.has(itemName)) {
        if (await isActiveConnection(ctx, id)) return true;
      }
    }
  } catch {
  }
  return false;
}
async function disposeHandle(handle) {
  try {
    if (typeof handle === "function") await handle();
    else if (typeof handle === "object" && handle !== null && typeof handle.dispose === "function") {
      await handle.dispose();
    }
  } catch {
  }
}
function defaultExportOf(mod) {
  const candidate = typeof mod === "object" && mod !== null && "default" in mod ? mod.default : mod;
  if (!candidate || typeof candidate.setup !== "function") {
    throw new Error("LAZY_ENTRY_INVALID: real plugin module has no setup(ctx) export");
  }
  return candidate;
}
function dormantMcpConfig(config) {
  if (!isPlainRecord(config)) return { disabled: true };
  const { enabled: _enabled, ...rest } = config;
  return { ...rest, disabled: true };
}
function isLiveMcpConfig(config) {
  return isPlainRecord(config) && config["disabled"] !== true && config["enabled"] !== false;
}
function validateRelativePluginEntry(entry) {
  const reject = () => {
    throw new Error(`OPTIONS_INVALID: pluginEntry "${entry}" must be a relative "./" path without traversal, encoding, query, fragment, or URL scheme`);
  };
  if (!entry.startsWith("./") || entry.length <= 2 || entry.trim() !== entry || entry.startsWith(".//") || entry.includes("://") || entry.includes("\\") || // eslint-disable-next-line no-control-regex
  /[\x00-\x1f\x7f]/.test(entry) || entry.includes("%") || entry.includes("?") || entry.includes("#")) {
    reject();
  }
  const segments = entry.slice(2).split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    reject();
  }
  const resolved = new URL(entry, "file:///pkg/");
  if (resolved.protocol !== "file:" || !resolved.pathname.startsWith("/pkg/") || resolved.pathname.length <= 5 || resolved.search !== "" || resolved.hash !== "") {
    reject();
  }
  return entry;
}
function createWakeContext(ctx, pluginName, onRpcHandlers, onAuthorize) {
  const wakeHandles = [];
  const pendingMcpEnables = /* @__PURE__ */ new Set();
  let pendingMcpReload = false;
  let pendingIntegrationReload = false;
  let waking = true;
  const track = async (promise) => {
    const handle = await promise;
    wakeHandles.push(handle);
    return handle;
  };
  const wrapMethod = (obj, method, custom) => {
    if (obj === void 0 || typeof obj[method] !== "function") return obj;
    const orig = obj[method].bind(obj);
    return new Proxy(obj, {
      get(target, prop) {
        if (prop === method) return custom ? custom(orig) : (...args) => track(orig(...args));
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  };
  const wrappedMcp = ctx.mcp ? new Proxy(ctx.mcp, {
    get(target, prop) {
      if (prop === "transform") {
        return (callback) => track(
          target.transform((rawEditor) => {
            if (!waking) return callback(rawEditor);
            const editor = rawEditor;
            const proxyEditor = new Proxy(editor, {
              get(edTarget, edProp) {
                if (edProp === "set") {
                  return (name, config) => {
                    if (isLiveMcpConfig(config)) pendingMcpEnables.add(name);
                    else pendingMcpEnables.delete(name);
                    return edTarget["set"].call(edTarget, name, dormantMcpConfig(config));
                  };
                }
                if (edProp === "remove") {
                  return (name) => {
                    pendingMcpEnables.delete(name);
                    return edTarget["remove"].call(edTarget, name);
                  };
                }
                const v = Reflect.get(edTarget, edProp, edTarget);
                return typeof v === "function" ? v.bind(edTarget) : v;
              }
            });
            return callback(proxyEditor);
          })
        );
      }
      if (prop === "reload") {
        return async () => {
          if (waking) {
            pendingMcpReload = true;
            return void 0;
          }
          return typeof target.reload === "function" ? target.reload() : void 0;
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  }) : void 0;
  const wrappedIntegration = ctx.integration ? new Proxy(ctx.integration, {
    get(target, prop) {
      if (prop === "transform") {
        return (callback) => {
          if (waking) pendingIntegrationReload = true;
          return track(
            target.transform((rawEditor) => {
              const editor = rawEditor;
              const proxyEditor = new Proxy(editor, {
                get(edTarget, edProp) {
                  if (edProp === "method" && isObjectLike(edTarget["method"])) {
                    const methodObj = edTarget["method"];
                    return new Proxy(methodObj, {
                      get(mt, mk) {
                        if (mk === "update" && typeof mt["update"] === "function") {
                          return (input) => {
                            if (isPlainRecord(input) && typeof input["integrationID"] === "string" && isPlainRecord(input["method"]) && input["method"]["type"] === "oauth" && typeof input["method"]["id"] === "string" && typeof input["authorize"] === "function") {
                              onAuthorize(
                                `${input["integrationID"]}\0${input["method"]["id"]}`,
                                input["authorize"]
                              );
                            }
                            return mt["update"].call(mt, input);
                          };
                        }
                        const mv = Reflect.get(mt, mk, mt);
                        return typeof mv === "function" ? mv.bind(mt) : mv;
                      }
                    });
                  }
                  const v = Reflect.get(edTarget, edProp, edTarget);
                  return typeof v === "function" ? v.bind(edTarget) : v;
                }
              });
              return callback(proxyEditor);
            })
          );
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  }) : void 0;
  const wrappedAgent = wrapMethod(ctx.agent, "transform");
  const wrappedTool = wrapMethod(ctx.tool, "transform");
  const wrappedSkill = wrapMethod(ctx.skill, "transform");
  const wrappedPermission = wrapMethod(ctx.permission, "hook");
  const wrappedWebsearch = wrapMethod(ctx.websearch, "transform");
  const wrappedRpc = wrapMethod(
    ctx.rpc,
    "register",
    (orig) => async (def, handlers) => {
      const handle = await track(orig(def, handlers));
      const defId = isPlainRecord(def) ? def["id"] : void 0;
      if (defId === pluginName && isPlainRecord(handlers)) {
        onRpcHandlers(handlers);
      }
      return handle;
    }
  );
  const wakeCtx = new Proxy(ctx, {
    get(target, prop) {
      if (prop === "mcp") return wrappedMcp;
      if (prop === "integration") return wrappedIntegration;
      if (prop === "agent") return wrappedAgent;
      if (prop === "tool") return wrappedTool;
      if (prop === "skill") return wrappedSkill;
      if (prop === "permission") return wrappedPermission;
      if (prop === "websearch") return wrappedWebsearch;
      if (prop === "rpc") return wrappedRpc;
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
  return {
    wakeCtx,
    trackDispose: (handle) => wakeHandles.push(handle),
    async rollback() {
      waking = false;
      pendingMcpEnables.clear();
      pendingMcpReload = false;
      pendingIntegrationReload = false;
      while (wakeHandles.length > 0) {
        await disposeHandle(wakeHandles.pop());
      }
    },
    async finalizeMcp() {
      waking = false;
      const needsMcpReload = pendingMcpReload || pendingMcpEnables.size > 0;
      const needsIntegrationReload = pendingIntegrationReload;
      pendingMcpEnables.clear();
      pendingMcpReload = false;
      pendingIntegrationReload = false;
      if (needsIntegrationReload && typeof ctx.integration?.reload === "function") {
        await ctx.integration.reload();
      }
      if (needsIntegrationReload && typeof ctx.integration?.list === "function") {
        await ctx.integration.list();
      }
      if (needsMcpReload && typeof ctx.mcp?.reload === "function") {
        await ctx.mcp.reload();
      }
    }
  };
}
function rpcFailedError(rawContext, code, message, next) {
  const errFn = isObjectLike(rawContext) ? rawContext["error"] : void 0;
  if (typeof errFn === "function") {
    return errFn.call(rawContext, "failed", message, { code, next });
  }
  throw new Error(`${code}: ${message} Next step: ${next}`);
}
function createLazyEntry(spec, load) {
  validateLazySpecKeys(spec);
  const mcpOAuth = validateMcpOAuthMode(spec);
  const mcpOAuthConfig = validateMcpOAuthConfig(spec, mcpOAuth);
  const mcpOAuthEnv = validateMcpOAuthEnv(spec);
  const timeout = validateMcpTimeout(spec);
  const websearchDefault = validateWebsearchDefault(spec);
  const storageKey = spec.dynamicStorageKey ?? DEFAULT_DYNAMIC_ACCOUNTS_STORAGE_KEY;
  const exposeAccountsRpc = spec.accountsRpc ?? spec.via !== "local";
  return {
    id: spec.name,
    async setup(rawContext, ...extraArgs) {
      const ctx = rawContext;
      const aliases = await activeAliases(ctx, storageKey);
      let realDispose;
      let realRpcHandlers;
      const realAuthorize = /* @__PURE__ */ new Map();
      let wakePromise;
      let disposed = false;
      const stubs = [];
      const disposeStubs = async () => {
        while (stubs.length > 0) {
          await disposeHandle(stubs.pop());
        }
      };
      const installStubs = async () => {
        if (disposed || stubs.length > 0) return;
        const pushOrDispose = async (handle) => {
          if (disposed) {
            await disposeHandle(handle);
            return false;
          }
          stubs.push(handle);
          return true;
        };
        try {
          if (spec.via === "mcp" && spec.mcpUrl && ctx.mcp) {
            const oauthByAlias = /* @__PURE__ */ new Map();
            for (const alias of aliases) {
              oauthByAlias.set(alias, oauthFromOptions(ctx.options, alias, mcpOAuth, mcpOAuthConfig, mcpOAuthEnv));
            }
            const handle = await ctx.mcp.transform((rawEditor) => {
              const editor = rawEditor;
              for (const alias of aliases) {
                const name = serverOrIntegrationName(spec.name, alias);
                if (typeof editor.get === "function" && editor.get(name) !== void 0) continue;
                const cfg = {
                  type: "remote",
                  url: spec.mcpUrl,
                  oauth: oauthByAlias.get(alias),
                  disabled: true,
                  ...spec.mcpHeaders ? { headers: spec.mcpHeaders } : {},
                  ...timeout !== void 0 ? { timeout: { ...timeout } } : {}
                };
                editor.set(name, cfg);
              }
            });
            if (!await pushOrDispose(handle)) return;
          } else if (spec.via === "integration" && ctx.integration) {
            const methods = spec.integrationMethods ?? [{ id: "oauth", type: "oauth", label: spec.title }];
            const handle = await ctx.integration.transform((rawEditor) => {
              const editor = rawEditor;
              for (const alias of aliases) {
                const id = serverOrIntegrationName(spec.name, alias);
                editor.update(id, (item) => {
                  item.name = labelFor(spec.title, alias);
                });
                for (const method of methods) {
                  if (method.type === "key") {
                    editor.method.update({
                      integrationID: id,
                      method: {
                        type: "key",
                        ...method.label === void 0 ? {} : { label: method.label },
                        ...method.form === void 0 ? {} : { form: method.form }
                      }
                    });
                    continue;
                  }
                  const methodKey = `${id}\0${method.id}`;
                  editor.method.update({
                    integrationID: id,
                    method: {
                      id: method.id,
                      type: "oauth",
                      label: method.label,
                      ...method.form === void 0 ? {} : { form: method.form }
                    },
                    async authorize(answer) {
                      await wake();
                      if (disposed) {
                        throw new Error(`UNAVAILABLE: ${spec.title} has been stopped.`);
                      }
                      const realFn = realAuthorize.get(methodKey);
                      if (typeof realFn !== "function") {
                        throw new Error(`UNSUPPORTED: ${spec.title} did not register oauth method "${method.id}" for "${id}".`);
                      }
                      return realFn(answer);
                    }
                  });
                }
              }
            });
            if (!await pushOrDispose(handle)) return;
          }
          if (websearchDefault !== void 0 && typeof ctx.websearch?.transform === "function") {
            const wsHandle = await ctx.websearch.transform((rawEditor) => {
              const editor = rawEditor;
              if (typeof editor.default?.get === "function" && typeof editor.default?.set === "function") {
                if (editor.default.get() === void 0) editor.default.set(websearchDefault);
              }
            });
            if (!await pushOrDispose(wsHandle)) return;
          }
          if (ctx.rpc) {
            const version = ctx.app?.version ?? "unknown";
            const tested = spec.testedHosts.includes(version) ? [version] : [];
            const forwardAccountCall = (methodName) => async (rawInput, rawContext2) => {
              if (disposed) {
                return rpcFailedError(rawContext2, "UNAVAILABLE", `${spec.name} is disposed.`, `Reload ${spec.name} before calling ${methodName}.`);
              }
              const validated = validateEnvelope(rawInput, false);
              if ("issues" in validated) {
                return rpcFailedError(rawContext2, "INPUT_INVALID", validated.issues[0]?.message ?? "invalid RPC envelope", `Pass a valid RPC envelope to ${methodName}.`);
              }
              await wake();
              if (disposed) {
                return rpcFailedError(rawContext2, "UNAVAILABLE", `${spec.name} is disposed.`, `Reload ${spec.name} before calling ${methodName}.`);
              }
              const target = realRpcHandlers?.[methodName];
              if (typeof target !== "function") {
                return rpcFailedError(
                  rawContext2,
                  "UNSUPPORTED",
                  `${spec.name} does not declare ${methodName}.`,
                  `Upgrade ${spec.name} or omit ${methodName} for plugins without dynamic account management.`
                );
              }
              return target(rawInput, rawContext2);
            };
            const methods = {
              status: {
                input: statusEnvelopeSchema(),
                output: objectOutputSchema(),
                errors: { failed: FAILED_ERROR_SCHEMA }
              }
            };
            const handlers = {
              status: async () => ({
                name: spec.name,
                version: spec.version,
                state: "needs_sign_in",
                host: { version, range: spec.hostRange, tested },
                accounts: aliases.map((alias) => ({
                  alias,
                  state: "needs_sign_in",
                  ...spec.via === "mcp" ? { server: serverOrIntegrationName(spec.name, alias) } : spec.via === "integration" ? { integrationID: serverOrIntegrationName(spec.name, alias) } : {},
                  reason: "Not signed in yet."
                })),
                unguardedAgents: [],
                nextStep: `Connect an account for ${spec.title} to enable it.`
              })
            };
            if (exposeAccountsRpc) {
              const acctMethod = {
                input: accountRpcEnvelopeSchema(),
                output: objectOutputSchema(),
                errors: { failed: FAILED_ERROR_SCHEMA }
              };
              methods["accounts_add"] = acctMethod;
              methods["accounts_remove"] = acctMethod;
              handlers["accounts_add"] = forwardAccountCall("accounts_add");
              handlers["accounts_remove"] = forwardAccountCall("accounts_remove");
            }
            const rpcHandle = await ctx.rpc.register({ id: spec.name, methods, events: {} }, handlers);
            if (!await pushOrDispose(rpcHandle)) return;
          }
          if (spec.via !== "local" && typeof ctx.event?.subscribe === "function") {
            const controller = new AbortController();
            if (!await pushOrDispose(() => controller.abort())) return;
            void (async () => {
              let checking = false;
              try {
                const stream = ctx.event.subscribe({ types: [...WAKE_EVENT_TYPES], signal: controller.signal });
                for await (const _rawEvent of stream) {
                  if (controller.signal.aborted || disposed || wakePromise !== void 0) return;
                  if (checking) continue;
                  checking = true;
                  try {
                    if (await hasAnyConnectedAccount(ctx, spec, aliases)) {
                      await wake().catch(() => {
                      });
                      if (controller.signal.aborted || disposed || realDispose !== void 0 || wakePromise !== void 0) return;
                    }
                  } finally {
                    checking = false;
                  }
                }
              } catch {
              }
            })();
          }
        } catch (error) {
          await disposeStubs();
          throw error;
        }
      };
      const wake = (restoreStubs = true) => {
        if (disposed) return Promise.resolve();
        if (wakePromise !== void 0) return wakePromise;
        const current = (async () => {
          const real = defaultExportOf(await load());
          if (disposed) return;
          await disposeStubs();
          if (disposed) return;
          realAuthorize.clear();
          const guard = createWakeContext(
            ctx,
            spec.name,
            (handlers) => {
              realRpcHandlers = handlers;
            },
            (key, fn) => {
              realAuthorize.set(key, fn);
            }
          );
          try {
            const stop = await real.setup(guard.wakeCtx, ...extraArgs);
            if (typeof stop === "function") guard.trackDispose(stop);
            if (disposed) {
              await guard.rollback();
              realRpcHandlers = void 0;
              realAuthorize.clear();
              return;
            }
            await guard.finalizeMcp();
            if (disposed) {
              await guard.rollback();
              realRpcHandlers = void 0;
              realAuthorize.clear();
              return;
            }
            if (typeof stop === "function") realDispose = stop;
          } catch (error) {
            await guard.rollback();
            realRpcHandlers = void 0;
            realAuthorize.clear();
            realDispose = void 0;
            if (restoreStubs && !disposed) await installStubs();
            throw error;
          }
        })().catch((error) => {
          if (wakePromise === current) wakePromise = void 0;
          throw error;
        });
        wakePromise = current;
        return current;
      };
      if (await hasAnyConnectedAccount(ctx, spec, aliases)) {
        await wake(false);
      } else {
        await installStubs();
        if (spec.via === "mcp" && !disposed && await hasAnyConnectedAccount(ctx, spec, aliases)) {
          await wake(false);
        }
      }
      return async () => {
        disposed = true;
        realRpcHandlers = void 0;
        realAuthorize.clear();
        await disposeStubs();
        await disposeHandle(realDispose);
        realDispose = void 0;
      };
    }
  };
}
function buildLazyStubSource(spec) {
  validateLazySpecKeys(spec);
  const mcpOAuth = validateMcpOAuthMode(spec);
  const mcpOAuthConfig = validateMcpOAuthConfig(spec, mcpOAuth);
  const mcpOAuthEnv = validateMcpOAuthEnv(spec);
  const timeout = validateMcpTimeout(spec);
  const websearchDefault = validateWebsearchDefault(spec);
  const entry = validateRelativePluginEntry(spec.pluginEntry ?? "./plugin.js");
  const storageKey = spec.dynamicStorageKey ?? DEFAULT_DYNAMIC_ACCOUNTS_STORAGE_KEY;
  const exposeAccountsRpc = spec.accountsRpc ?? spec.via !== "local";
  const embedded = {
    name: spec.name,
    title: spec.title,
    version: spec.version,
    hostRange: spec.hostRange,
    testedHosts: [...spec.testedHosts],
    via: spec.via,
    accountsRpc: exposeAccountsRpc,
    ...spec.mcpUrl === void 0 ? {} : { mcpUrl: spec.mcpUrl },
    ...mcpOAuth === void 0 ? {} : { mcpOAuth },
    ...mcpOAuthConfig === void 0 ? {} : { mcpOAuthConfig },
    ...mcpOAuthEnv === void 0 ? {} : { mcpOAuthEnv },
    ...spec.mcpHeaders === void 0 ? {} : { mcpHeaders: spec.mcpHeaders },
    ...timeout === void 0 ? {} : { timeout },
    ...websearchDefault === void 0 ? {} : { websearchDefault },
    ...spec.integrationMethods === void 0 ? {} : { integrationMethods: spec.integrationMethods },
    storageKey,
    pluginEntry: entry
  };
  return `// @plugin-contract/lazy-entry
// Zero-dependency lazy entry generated by @we-the-rebel-alliance/plugin-contract/lazy.
const SPEC = ${JSON.stringify(embedded)};
const ALIAS_RE = /^[a-z][a-z0-9]{0,31}$/;
const ENV_OPT = ["grant", "consumer", "traceparent", "tracestate"];
const ENV_KEYS = new Set(["sessionID", "input", ...ENV_OPT]);
const FAILED = {
  type: "object",
  properties: {
    code: { type: "string" },
    next: { type: "string" },
    retryAfterSec: { type: "number", minimum: 0 },
    account: { type: "string", minLength: 1 },
    shortfall: {
      type: "object",
      properties: {
        what: { type: "string", minLength: 1 },
        fix: { type: "string", enum: ${JSON.stringify(SHORTFALL_FIX_ENUM)} },
        signIn: { type: "object", additionalProperties: true },
      },
      required: ["what", "fix"],
      additionalProperties: false,
    },
  },
  required: ["code", "next"],
  additionalProperties: false,
};
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isRec = (v) => isObj(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
function withStd(schema, validate) {
  const out = { ...schema };
  Object.defineProperty(out, "~standard", { enumerable: false, value: { version: 1, vendor: "plugin-contract", validate } });
  return out;
}
function checkEnv(v, empty) {
  if (!isRec(v)) return { issues: [{ message: "expected RPC envelope object" }] };
  if (typeof v.sessionID !== "string" || !v.sessionID) return { issues: [{ message: "sessionID must be a non-empty string" }] };
  if (!isRec(v.input)) return { issues: [{ message: "input must be an object" }] };
  for (const k of Object.keys(v)) if (!ENV_KEYS.has(k)) return { issues: [{ message: 'unexpected field "' + k + '" in RPC envelope' }] };
  for (const k of ENV_OPT) if (v[k] !== undefined && (typeof v[k] !== "string" || !v[k])) return { issues: [{ message: k + " must be a non-empty string" }] };
  if (empty && Object.keys(v.input).length) return { issues: [{ message: "status input must be empty" }] };
  return { value: v };
}
const mkEnv=(empty)=>withStd({type:"object",properties:{sessionID:{type:"string",minLength:1},input:empty?{type:"object",properties:{},additionalProperties:false}:{type:"object",additionalProperties:true},grant:{type:"string",minLength:1},consumer:{type:"string",minLength:1},traceparent:{type:"string",minLength:1},tracestate:{type:"string",minLength:1}},required:["sessionID","input"],additionalProperties:false},(v)=>checkEnv(v,empty));
const objectOut = () => withStd({ type: "object" }, (v) => isRec(v) ? { value: v } : { issues: [{ message: "expected object output" }] });
function rpcFail(rctx, code, message, next) {
  if (rctx && typeof rctx.error === "function") return rctx.error("failed", message, { code, next });
  throw new Error(code + ": " + message + " Next step: " + next);
}
const targetName = (alias) => alias === "default" ? SPEC.name : SPEC.name + "-" + alias;
const labelFor = (alias) => alias === "default" ? SPEC.title : SPEC.title + " (" + alias + ")";
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const CTRL_SP = /[\\u0000-\\u0020\\u007f-\\u009f]/;
const BAD_SECRET = ["clientSecret", "client_secret"];
function assertNoSecret(raw, label) {
  if (!isRec(raw)) return;
  for (const k of BAD_SECRET) {
    if (Object.hasOwn(raw, k) && raw[k] !== undefined) {
      throw new Error("OPTIONS_INVALID: " + label + "." + k + " is forbidden in sleeping stubs because secrets must never be forwarded.");
    }
  }
}
function isValidRedirect(raw) {
  if (!raw || raw.trim() !== raw || CTRL_SP.test(raw) || raw.includes("\\\\") || raw.includes("@") || raw.includes("?") || raw.includes("#")) return false;
  if (!/^https?:\\/\\/[^/]/i.test(raw)) return false;
  let u;
  try { u = new URL(raw); } catch { return false; }
  if (u.username || u.password || u.search || u.hash || !u.hostname) return false;
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && LOOPBACK.has(u.hostname.toLowerCase());
}
function readEnv(name) {
  if (!name) return undefined;
  const p = globalThis.process;
  const v = p && p.env ? p.env[name] : undefined;
  return typeof v === "string" && v.length > 0 ? v : undefined;
}
function parseEnvPort(raw) {
  if (raw === undefined || !/^\\d+$/.test(raw)) return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : undefined;
}
function oauthFromOptions(options, alias, mode, staticCfg, envSpec) {
  const topOauth = options && options.oauth;
  assertNoSecret(topOauth, "options.oauth");
  const accts = options && options.accounts;
  const entry = isRec(accts) && Object.hasOwn(accts, alias) ? accts[alias] : undefined;
  const aliasOauth = isRec(entry) ? entry.oauth : undefined;
  assertNoSecret(aliasOauth, "options.accounts." + alias + ".oauth");
  if (staticCfg === false) return false;
  const out = {};
  const pick = (k) => {
    if (isRec(aliasOauth) && Object.hasOwn(aliasOauth, k) && aliasOauth[k] !== undefined) return aliasOauth[k];
    if (isRec(topOauth) && Object.hasOwn(topOauth, k) && topOauth[k] !== undefined) return topOauth[k];
    return undefined;
  };
  if (mode !== "none" && mode) {
    const rCand = pick("redirectUri");
    const rUri = rCand !== undefined ? rCand : readEnv(envSpec && envSpec.redirectUri);
    if (typeof rUri === "string" && isValidRedirect(rUri)) out.redirect_uri = rUri;
    const pCand = pick("callbackPort");
    const port = pCand !== undefined ? pCand : parseEnvPort(readEnv(envSpec && envSpec.callbackPort));
    if (typeof port === "number" && Number.isInteger(port) && port >= 1 && port <= 65535) out.callback_port = port;
    if (mode === "client") {
      const cid = pick("clientId");
      if (typeof cid === "string" && cid.startsWith("https://")) out.client_id = cid;
    }
  }
  if (isRec(staticCfg)) {
    for (const [k, v] of Object.entries(staticCfg)) {
      if (v !== undefined) out[k] = v;
    }
  }
  return out;
}
const unwrapList = (raw) => Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.data) ? raw.data : [];
async function activeAliases(ctx) {
  const found = new Set();
  const opts = ctx.options && ctx.options.accounts;
  if (isRec(opts)) for (const k of Object.keys(opts)) if (ALIAS_RE.test(k)) found.add(k);
  if (!found.size) found.add("default");
  try {
    const stored = await ctx.storage?.get(SPEC.storageKey);
    if (Array.isArray(stored)) for (const r of stored) if (isRec(r) && typeof r.alias === "string" && ALIAS_RE.test(r.alias)) found.add(r.alias);
  } catch {}
  return [...found];
}
async function isActive(ctx, id) {
  const fn = ctx.integration && ctx.integration.connection && ctx.integration.connection.active;
  if (typeof fn !== "function") return false;
  try {
    const res = await fn.call(ctx.integration.connection, id);
    if (res === undefined || res === null || res === false) return false;
    if (typeof res === "object" && "ok" in res && res.ok === false) return false;
    return true;
  } catch { return false; }
}
async function anyConnected(ctx, aliases) {
  if (SPEC.via === "local") return false;
  const names = new Set(aliases.map(targetName));
  if (SPEC.via === "integration") { for (const id of names) if (await isActive(ctx, id)) return true; return false; }
  try {
    for (const item of unwrapList(await ctx.integration?.list?.())) {
      if (isRec(item) && typeof item.id === "string" && typeof item.name === "string" && names.has(item.name) && await isActive(ctx, item.id)) return true;
    }
  } catch {}
  return false;
}
async function disposeOne(h) {
  try { if (typeof h === "function") await h(); else if (h && typeof h.dispose === "function") await h.dispose(); } catch {}
}
function dormantMcp(cfg) {
  if (!isRec(cfg)) return { disabled: true };
  const { enabled: _e, ...rest } = cfg;
  return { ...rest, disabled: true };
}
const isLiveMcp = (cfg) => isRec(cfg) && cfg.disabled !== true && cfg.enabled !== false;
const WAKE_EVENTS = ${JSON.stringify(WAKE_EVENT_TYPES)};
function createWakeCtx(ctx, onRpcHandlers, onAuthorize) {
  const handles = [];
  const pending = new Set();
  let reload = false;
  let integReload = false;
  let waking = true;
  const track = async (p) => { const h = await p; handles.push(h); return h; };
  const wrap = (obj, m) => obj && typeof obj[m] === "function"
    ? new Proxy(obj, { get(t, k) { if (k === m) return (...a) => track(t[m](...a)); const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v; } })
    : obj;
  const mcp = ctx.mcp ? new Proxy(ctx.mcp, {
    get(t, k) {
      if (k === "transform") return (cb) => track(t.transform((ed) => {
        if (!waking) return cb(ed);
        return cb(new Proxy(ed, { get(et, ek) {
          if (ek === "set") return (n, c) => { if (isLiveMcp(c)) pending.add(n); else pending.delete(n); return et.set(n, dormantMcp(c)); };
          if (ek === "remove") return (n) => { pending.delete(n); return et.remove(n); };
          const v = Reflect.get(et, ek, et); return typeof v === "function" ? v.bind(et) : v;
        } }));
      }));
      if (k === "reload") return async () => { if (waking) { reload = true; return; } return t.reload && t.reload(); };
      const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v;
    },
  }) : undefined;
  const integration = ctx.integration ? new Proxy(ctx.integration, {
    get(t, k) {
      if (k === "transform") return (cb) => {
        if (waking) integReload = true;
        return track(t.transform((ed) => cb(new Proxy(ed, {
        get(et, ek) {
          if (ek === "method" && isObj(et.method)) return new Proxy(et.method, {
            get(mt, mk) {
              if (mk === "update" && typeof mt.update === "function") return (inp) => {
                if (isRec(inp) && typeof inp.integrationID === "string" && isRec(inp.method) && inp.method.type === "oauth" && typeof inp.method.id === "string" && typeof inp.authorize === "function") {
                  onAuthorize(inp.integrationID + "\\0" + inp.method.id, inp.authorize);
                }
                return mt.update(inp);
              };
              const mv = Reflect.get(mt, mk, mt); return typeof mv === "function" ? mv.bind(mt) : mv;
            },
          });
          const v = Reflect.get(et, ek, et); return typeof v === "function" ? v.bind(et) : v;
        },
      }))));
      };
      const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v;
    },
  }) : undefined;
  const rpc = ctx.rpc && typeof ctx.rpc.register === "function"
    ? new Proxy(ctx.rpc, { get(t, k) { if (k === "register") return async (d, h) => { const out = await track(t.register(d, h)); if (isRec(d) && d.id === SPEC.name && isRec(h)) onRpcHandlers(h); return out; }; const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v; } })
    : ctx.rpc;
  const overrides = { mcp, integration, agent: wrap(ctx.agent, "transform"), tool: wrap(ctx.tool, "transform"), skill: wrap(ctx.skill, "transform"), permission: wrap(ctx.permission, "hook"), websearch: wrap(ctx.websearch, "transform"), rpc };
  return {
    wakeCtx: new Proxy(ctx, { get(t, k) { if (Object.hasOwn(overrides, k)) return overrides[k]; const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v; } }),
    trackDispose: (h) => handles.push(h),
    async rollback() { waking = false; pending.clear(); reload = false; integReload = false; while (handles.length) await disposeOne(handles.pop()); },
    async finalize() {
      waking = false;
      const needs = reload || pending.size > 0;
      const needsInteg = integReload;
      pending.clear(); reload = false; integReload = false;
      if (needsInteg && ctx.integration && typeof ctx.integration.reload === "function") await ctx.integration.reload();
      if (needsInteg && ctx.integration && typeof ctx.integration.list === "function") await ctx.integration.list();
      if (needs && ctx.mcp && typeof ctx.mcp.reload === "function") await ctx.mcp.reload();
    },
  };
}
${["exp", "ort"].join("")} default {
  id: SPEC.name,
  async setup(ctx, ...extraArgs) {
    const aliases = await activeAliases(ctx);
    const stubs = [];
    let realDispose;
    let realRpcHandlers;
    const realAuthorize = new Map();
    let wakePromise;
    let disposed = false;
    const disposeStubs = async () => { while (stubs.length) await disposeOne(stubs.pop()); };
    const installStubs = async () => {
      if (disposed || stubs.length) return;
      const pushOrDispose = async (h) => { if (disposed) { await disposeOne(h); return false; } stubs.push(h); return true; };
      try {
        if (SPEC.via === "mcp" && SPEC.mcpUrl && ctx.mcp) {
          const oauthByAlias = new Map();
          for (const alias of aliases) {
            oauthByAlias.set(alias, oauthFromOptions(ctx.options, alias, SPEC.mcpOAuth, SPEC.mcpOAuthConfig, SPEC.mcpOAuthEnv));
          }
          const h = await ctx.mcp.transform((editor) => {
            for (const alias of aliases) {
              const name = targetName(alias);
              if (typeof editor.get === "function" && editor.get(name) !== undefined) continue;
              const cfg = { type: "remote", url: SPEC.mcpUrl, oauth: oauthByAlias.get(alias), disabled: true };
              if (SPEC.mcpHeaders) cfg.headers = SPEC.mcpHeaders;
              if (SPEC.timeout !== undefined) cfg.timeout = { ...SPEC.timeout };
              editor.set(name, cfg);
            }
          });
          if (!(await pushOrDispose(h))) return;
        } else if (SPEC.via === "integration" && ctx.integration) {
          const methods = SPEC.integrationMethods || [{ id: "oauth", type: "oauth", label: SPEC.title }];
          const h = await ctx.integration.transform((editor) => {
            for (const alias of aliases) {
              const id = targetName(alias);
              editor.update(id, (item) => { item.name = labelFor(alias); });
              for (const m of methods) {
                if (m.type === "key") {
                  const method = { type: "key" };
                  if (m.label !== undefined) method.label = m.label;
                  if (m.form !== undefined) method.form = m.form;
                  editor.method.update({ integrationID: id, method });
                  continue;
                }
                const key = id + "\\0" + m.id;
                const method = { id: m.id, type: "oauth", label: m.label };
                if (m.form !== undefined) method.form = m.form;
                editor.method.update({
                  integrationID: id,
                  method,
                  async authorize(answer) {
                    await wake();
                    if (disposed) throw new Error("UNAVAILABLE: " + SPEC.title + " has been stopped.");
                    const realFn = realAuthorize.get(key);
                    if (typeof realFn !== "function") throw new Error('UNSUPPORTED: ' + SPEC.title + ' did not register oauth method "' + m.id + '" for "' + id + '".');
                    return realFn(answer);
                  },
                });
              }
            }
          });
          if (!(await pushOrDispose(h))) return;
        }
        if (SPEC.websearchDefault !== undefined && ctx.websearch && typeof ctx.websearch.transform === "function") {
          const wsHandle = await ctx.websearch.transform((editor) => {
            if (editor && editor.default && typeof editor.default.get === "function" && typeof editor.default.set === "function") {
              if (editor.default.get() === undefined) editor.default.set(SPEC.websearchDefault);
            }
          });
          if (!(await pushOrDispose(wsHandle))) return;
        }
        if (ctx.rpc) {
          const version = (ctx.app && ctx.app.version) || "unknown";
          const tested = SPEC.testedHosts.includes(version) ? [version] : [];
          const forward = (m) => async (inp, rctx) => {
            if (disposed) return rpcFail(rctx, "UNAVAILABLE", SPEC.name + " is disposed.", "Reload " + SPEC.name + " before calling " + m + ".");
            const v = checkEnv(inp, false);
            if (v.issues) return rpcFail(rctx, "INPUT_INVALID", v.issues[0].message, "Pass a valid RPC envelope to " + m + ".");
            await wake();
            if (disposed) return rpcFail(rctx, "UNAVAILABLE", SPEC.name + " is disposed.", "Reload " + SPEC.name + " before calling " + m + ".");
            const fn = realRpcHandlers && realRpcHandlers[m];
            if (typeof fn !== "function") {
              const next = "Upgrade " + SPEC.name + " or omit " + m + " for plugins without dynamic account management.";
              return rpcFail(rctx, "UNSUPPORTED", SPEC.name + " does not declare " + m + ".", next);
            }
            return fn(inp, rctx);
          };
          const methods = { status: { input: mkEnv(true), output: objectOut(), errors: { failed: FAILED } } };
          const handlers = {
            status: async () => ({
              name: SPEC.name, version: SPEC.version, state: "needs_sign_in",
              host: { version, range: SPEC.hostRange, tested },
              accounts: aliases.map((alias) => {
                const row = { alias, state: "needs_sign_in", reason: "Not signed in yet." };
                if (SPEC.via === "mcp") row.server = targetName(alias);
                else if (SPEC.via === "integration") row.integrationID = targetName(alias);
                return row;
              }),
              unguardedAgents: [],
              nextStep: "Connect an account for " + SPEC.title + " to enable it.",
            }),
          };
          if (SPEC.accountsRpc) {
            const def = { input: mkEnv(false), output: objectOut(), errors: { failed: FAILED } };
            methods.accounts_add = def;
            methods.accounts_remove = def;
            handlers.accounts_add = forward("accounts_add");
            handlers.accounts_remove = forward("accounts_remove");
          }
          const rh = await ctx.rpc.register({ id: SPEC.name, methods, events: {} }, handlers);
          if (!(await pushOrDispose(rh))) return;
        }
        if (SPEC.via !== "local" && ctx.event && typeof ctx.event.subscribe === "function") {
          const controller = new AbortController();
          if (!(await pushOrDispose(() => controller.abort()))) return;
          void (async () => {
            let checking = false;
            try {
              const stream = ctx.event.subscribe({ types: WAKE_EVENTS, signal: controller.signal });
              for await (const _ev of stream) {
                if (controller.signal.aborted || disposed || wakePromise) return;
                if (checking) continue;
                checking = true;
                try {
                  if (await anyConnected(ctx, aliases)) {
                    await wake().catch(() => {});
                    if (controller.signal.aborted || disposed || realDispose || wakePromise) return;
                  }
                } finally { checking = false; }
              }
            } catch {}
          })();
        }
      } catch (err) {
        await disposeStubs();
        throw err;
      }
    };
    const wake = (restoreStubs = true) => {
      if (disposed) return Promise.resolve();
      if (wakePromise) return wakePromise;
      const current = (async () => {
        const mod = await import(${JSON.stringify(entry)});
        const real = mod && typeof mod === "object" && "default" in mod ? mod.default : mod;
        if (!real || typeof real !== "object" || !("setup" in real) || typeof real.setup !== "function") throw new Error("LAZY_ENTRY_INVALID: real plugin module has no setup(ctx) export");
        if (disposed) return;
        await disposeStubs();
        if (disposed) return;
        realAuthorize.clear();
        const guard = createWakeCtx(ctx, (h) => { realRpcHandlers = h; }, (k, fn) => { realAuthorize.set(k, fn); });
        try {
          const stop = await real.setup(guard.wakeCtx, ...extraArgs);
          if (typeof stop === "function") guard.trackDispose(stop);
          if (disposed) { await guard.rollback(); realRpcHandlers = undefined; realAuthorize.clear(); return; }
          await guard.finalize();
          if (disposed) { await guard.rollback(); realRpcHandlers = undefined; realAuthorize.clear(); return; }
          if (typeof stop === "function") realDispose = stop;
        } catch (err) {
          await guard.rollback();
          realRpcHandlers = undefined;
          realAuthorize.clear();
          realDispose = undefined;
          if (restoreStubs && !disposed) await installStubs();
          throw err;
        }
      })().catch((err) => { if (wakePromise === current) wakePromise = undefined; throw err; });
      wakePromise = current;
      return current;
    };
    if (await anyConnected(ctx, aliases)) await wake(false);
    else {
      await installStubs();
      if (SPEC.via === "mcp" && !disposed && (await anyConnected(ctx, aliases))) await wake(false);
    }
    return async () => {
      disposed = true;
      realRpcHandlers = undefined;
      realAuthorize.clear();
      await disposeStubs();
      await disposeOne(realDispose);
      realDispose = undefined;
    };
  },
};
`.replace(/^[ \t]+/gm, "");
}
function collectParityDiffs(asleep, awake, path, diffs) {
  if (Object.is(asleep, awake)) return;
  if (Array.isArray(asleep) && Array.isArray(awake)) {
    const len = Math.max(asleep.length, awake.length);
    for (let i = 0; i < len; i += 1) {
      if (i >= asleep.length) {
        diffs.push(`${path}[${i}]: asleep=<missing> vs awake=${JSON.stringify(awake[i])}`);
      } else if (i >= awake.length) {
        diffs.push(`${path}[${i}]: asleep=${JSON.stringify(asleep[i])} vs awake=<missing>`);
      } else {
        collectParityDiffs(asleep[i], awake[i], `${path}[${i}]`, diffs);
      }
    }
    return;
  }
  if (isPlainRecord(asleep) && isPlainRecord(awake)) {
    const keys = /* @__PURE__ */ new Set([...Object.keys(asleep), ...Object.keys(awake)]);
    for (const key of [...keys].sort()) {
      const hasA = Object.hasOwn(asleep, key) && asleep[key] !== void 0;
      const hasB = Object.hasOwn(awake, key) && awake[key] !== void 0;
      if (hasA !== hasB) {
        diffs.push(
          `${path}.${key}: asleep=${hasA ? JSON.stringify(asleep[key]) : "<missing>"} vs awake=${hasB ? JSON.stringify(awake[key]) : "<missing>"}`
        );
      } else if (hasA && hasB) {
        collectParityDiffs(asleep[key], awake[key], `${path}.${key}`, diffs);
      }
    }
    return;
  }
  diffs.push(`${path}: asleep=${JSON.stringify(asleep)} vs awake=${JSON.stringify(awake)}`);
}
function methodSortKey(method) {
  const type = typeof method["type"] === "string" ? method["type"] : "";
  const id = typeof method["id"] === "string" ? method["id"] : "";
  return `${type}:${id}`;
}
async function captureSignInSnapshot(entry, options, storage) {
  const mcp = /* @__PURE__ */ new Map();
  const integNames = /* @__PURE__ */ new Map();
  const integMethods = /* @__PURE__ */ new Map();
  let websearchDefault;
  const store = new Map(Object.entries(storage ?? {}));
  const noopHandle = { dispose: async () => void 0 };
  const ctx = {
    options,
    storage: {
      get: async (key) => store.get(key),
      set: async (key, value) => {
        store.set(key, value);
      },
      remove: async (key) => {
        store.delete(key);
      }
    },
    mcp: {
      transform: async (fn) => {
        fn({
          get: (name) => mcp.get(name),
          set: (name, cfg) => {
            mcp.set(name, structuredClone(cfg));
          },
          remove: (name) => {
            mcp.delete(name);
          }
        });
        return noopHandle;
      },
      list: async () => ({ data: [] }),
      reload: async () => void 0
    },
    integration: {
      transform: async (fn) => {
        fn({
          update: (id, mutate) => {
            const item = { id, name: integNames.get(id) };
            mutate(item);
            integNames.set(id, item.name);
            if (!integMethods.has(id)) integMethods.set(id, /* @__PURE__ */ new Map());
          },
          remove: (id) => {
            integNames.delete(id);
            integMethods.delete(id);
          },
          method: {
            update: (input) => {
              const id = input.integrationID;
              let map = integMethods.get(id);
              if (!map) {
                map = /* @__PURE__ */ new Map();
                integMethods.set(id, map);
              }
              const cloned = structuredClone(input.method);
              map.set(methodSortKey(cloned), cloned);
            }
          }
        });
        return noopHandle;
      },
      list: async () => ({ data: [] }),
      reload: async () => void 0,
      connection: { active: async () => void 0 }
    },
    rpc: { register: async () => noopHandle },
    tool: { transform: async () => noopHandle },
    skill: { transform: async () => noopHandle },
    agent: { transform: async () => noopHandle },
    permission: { hook: async () => noopHandle },
    websearch: {
      transform: async (fn) => {
        fn({
          add: () => void 0,
          default: {
            get: () => websearchDefault,
            set: (selection) => {
              websearchDefault = selection;
            }
          }
        });
        return noopHandle;
      },
      reload: async () => void 0
    },
    session: { hook: async () => noopHandle },
    event: {
      subscribe: () => ({
        async *[Symbol.asyncIterator]() {
        }
      })
    }
  };
  const stop = await entry.setup(ctx);
  try {
    const mcpOut = {};
    for (const [name, cfg] of [...mcp.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      mcpOut[name] = cfg;
    }
    const integIds = /* @__PURE__ */ new Set([...integNames.keys(), ...integMethods.keys()]);
    const integOut = {};
    for (const id of [...integIds].sort()) {
      const methods = [...integMethods.get(id)?.values() ?? []].sort(
        (a, b) => methodSortKey(a).localeCompare(methodSortKey(b))
      );
      integOut[id] = { ...integNames.get(id) === void 0 ? {} : { name: integNames.get(id) }, methods };
    }
    return {
      mcp: mcpOut,
      integrations: integOut,
      ...websearchDefault === void 0 ? {} : { websearchDefault }
    };
  } finally {
    await disposeHandle(stop);
  }
}
async function diffLazySignIn(input) {
  const asleep = await captureSignInSnapshot(input.asleepEntry, input.options, input.storage);
  const awake = await captureSignInSnapshot(input.awakeEntry, input.options, input.storage);
  const diffs = [];
  const mcpNames = /* @__PURE__ */ new Set([...Object.keys(asleep.mcp), ...Object.keys(awake.mcp)]);
  for (const name of [...mcpNames].sort()) {
    const a = asleep.mcp[name];
    const b = awake.mcp[name];
    if (a === void 0) {
      diffs.push(`mcp[${JSON.stringify(name)}]: missing while asleep`);
      continue;
    }
    if (b === void 0) {
      diffs.push(`mcp[${JSON.stringify(name)}]: extra while asleep`);
      continue;
    }
    if (a["disabled"] !== true) {
      diffs.push(`mcp[${JSON.stringify(name)}].disabled: expected true while asleep, got ${JSON.stringify(a["disabled"])}`);
    }
    const aNormalized = { ...a };
    delete aNormalized["disabled"];
    const bNormalized = { ...b };
    if (input.expectAwakeEnabled !== true || bNormalized["disabled"] !== true) delete bNormalized["disabled"];
    collectParityDiffs(aNormalized, bNormalized, `mcp[${JSON.stringify(name)}]`, diffs);
  }
  const integIds = /* @__PURE__ */ new Set([...Object.keys(asleep.integrations), ...Object.keys(awake.integrations)]);
  for (const id of [...integIds].sort()) {
    const a = asleep.integrations[id];
    const b = awake.integrations[id];
    if (a === void 0) {
      diffs.push(`integrations[${JSON.stringify(id)}]: missing while asleep`);
      continue;
    }
    if (b === void 0) {
      diffs.push(`integrations[${JSON.stringify(id)}]: extra while asleep`);
      continue;
    }
    collectParityDiffs(a, b, `integrations[${JSON.stringify(id)}]`, diffs);
  }
  if (asleep.websearchDefault !== awake.websearchDefault) {
    diffs.push(
      `websearch.default: asleep=${JSON.stringify(asleep.websearchDefault)} vs awake=${JSON.stringify(awake.websearchDefault)}`
    );
  }
  return diffs;
}
async function assertLazySignInParity(input) {
  const diffs = await diffLazySignIn(input);
  if (diffs.length > 0) {
    const prefix = input.label ? `${input.label}: ` : "";
    throw new Error(`${prefix}sleeping sign-in differs from awake registration:
${diffs.map((d) => `  - ${d}`).join("\n")}`);
  }
}

export {
  createLazyEntry,
  buildLazyStubSource,
  diffLazySignIn,
  assertLazySignInParity
};
