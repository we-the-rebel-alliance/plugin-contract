// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.5. Built by scripts/build.mjs; do not edit.
import {
  DYNAMIC_ACCOUNTS_STORAGE_KEY
} from "./chunks/chunk-QMJGTXUG.js";
import "./chunks/chunk-IY5Z5NIB.js";
import "./chunks/chunk-5OYT5IZB.js";
import "./chunks/chunk-ENQJDCAG.js";
import "./chunks/chunk-K73L7NWF.js";
import "./chunks/chunk-KDSCXSZF.js";
import "./chunks/chunk-KW6MTGPI.js";
import "./chunks/chunk-TLI6LSYJ.js";
import "./chunks/chunk-BVCL2PI2.js";
import "./chunks/chunk-4I2DIFY7.js";
import "./chunks/chunk-YSHLZHMF.js";
import "./chunks/chunk-7VTTQ5UE.js";
import "./chunks/chunk-AJP5IFD3.js";
import "./chunks/chunk-IZKZASUD.js";

// src/lazy.ts
var ALIAS_RE = /^[a-z][a-z0-9]*$/;
var FAILED_ERROR_SCHEMA = Object.freeze({
  type: "object",
  properties: { code: { type: "string" }, next: { type: "string" } },
  required: ["code", "next"],
  additionalProperties: false
});
function passSchema(schema) {
  const out = { ...schema };
  Object.defineProperty(out, "~standard", {
    enumerable: false,
    value: {
      version: 1,
      vendor: "plugin-contract",
      validate(value) {
        return { value };
      }
    }
  });
  return out;
}
function statusEnvelopeSchema() {
  return passSchema({
    type: "object",
    properties: {
      sessionID: { type: "string", minLength: 1 },
      input: { type: "object", properties: {}, additionalProperties: false }
    },
    required: ["sessionID", "input"],
    additionalProperties: false
  });
}
function accountRpcEnvelopeSchema() {
  return passSchema({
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
  });
}
function serverOrIntegrationName(pluginName, alias) {
  return alias === "default" ? pluginName : `${pluginName}-${alias}`;
}
function labelFor(title, alias) {
  return alias === "default" ? title : `${title} (${alias})`;
}
function oauthFromOptions(options) {
  const raw = options?.["oauth"];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const rec = raw;
  const out = {};
  const redirectUri = rec["redirectUri"];
  if (typeof redirectUri === "string" && redirectUri.startsWith("https://")) out["redirect_uri"] = redirectUri;
  const clientId = rec["clientId"];
  if (typeof clientId === "string" && clientId.startsWith("https://")) out["client_id"] = clientId;
  return out;
}
function unwrapList(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "object" && raw !== null && Array.isArray(raw["data"])) {
    return raw["data"];
  }
  return [];
}
async function activeAliases(ctx, storageKey) {
  const found = /* @__PURE__ */ new Set();
  const opts = ctx.options?.["accounts"];
  if (typeof opts === "object" && opts !== null && !Array.isArray(opts)) {
    for (const key of Object.keys(opts)) {
      if (ALIAS_RE.test(key)) found.add(key);
    }
  }
  try {
    const stored = await ctx.storage?.get(storageKey);
    if (Array.isArray(stored)) {
      for (const entry of stored) {
        const alias = typeof entry === "object" && entry !== null ? entry["alias"] : void 0;
        if (typeof alias === "string" && ALIAS_RE.test(alias)) found.add(alias);
      }
    }
  } catch {
  }
  if (found.size === 0) found.add("default");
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
  if (typeof config !== "object" || config === null || Array.isArray(config)) return { disabled: true };
  const { enabled: _enabled, ...rest } = config;
  return { ...rest, disabled: true };
}
function createWakeContext(ctx, onRpcHandlers) {
  const wakeHandles = [];
  const pendingMcpEnables = /* @__PURE__ */ new Map();
  let pendingMcpReload = false;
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
      get(target, prop, receiver) {
        if (prop === method) return custom ? custom(orig) : (...args) => track(orig(...args));
        const value = Reflect.get(target, prop, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  };
  const wrappedMcp = ctx.mcp ? new Proxy(ctx.mcp, {
    get(target, prop, receiver) {
      if (prop === "transform") {
        return (callback) => track(
          target.transform((rawEditor) => {
            if (!waking) return callback(rawEditor);
            const editor = rawEditor;
            const proxyEditor = new Proxy(editor, {
              get(edTarget, edProp, edReceiver) {
                if (edProp === "set") {
                  return (name, config) => {
                    if (typeof config === "object" && config !== null && config["disabled"] !== true) {
                      pendingMcpEnables.set(name, { ...config });
                    } else {
                      pendingMcpEnables.delete(name);
                    }
                    return edTarget["set"].call(edTarget, name, dormantMcpConfig(config));
                  };
                }
                if (edProp === "remove") {
                  return (name) => {
                    pendingMcpEnables.delete(name);
                    return edTarget["remove"].call(edTarget, name);
                  };
                }
                const v = Reflect.get(edTarget, edProp, edReceiver);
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
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    }
  }) : void 0;
  const wrappedIntegration = wrapMethod(ctx.integration, "transform");
  const wrappedAgent = wrapMethod(ctx.agent, "transform");
  const wrappedTool = wrapMethod(ctx.tool, "transform");
  const wrappedSkill = wrapMethod(ctx.skill, "transform");
  const wrappedPermission = wrapMethod(ctx.permission, "hook");
  const wrappedRpc = wrapMethod(ctx.rpc, "register", (orig) => (def, handlers) => {
    if (typeof handlers === "object" && handlers !== null) onRpcHandlers(handlers);
    return track(orig(def, handlers));
  });
  const wrappedEvent = wrapMethod(ctx.event, "subscribe");
  const wakeCtx = new Proxy(ctx, {
    get(target, prop, receiver) {
      if (prop === "mcp") return wrappedMcp;
      if (prop === "integration") return wrappedIntegration;
      if (prop === "agent") return wrappedAgent;
      if (prop === "tool") return wrappedTool;
      if (prop === "skill") return wrappedSkill;
      if (prop === "permission") return wrappedPermission;
      if (prop === "rpc") return wrappedRpc;
      if (prop === "event") return wrappedEvent;
      const value = Reflect.get(target, prop, receiver);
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
      while (wakeHandles.length > 0) {
        await disposeHandle(wakeHandles.pop());
      }
    },
    async finalizeMcp() {
      waking = false;
      let deferredHandle;
      if (pendingMcpEnables.size > 0 && ctx.mcp) {
        const snapshot = [...pendingMcpEnables.entries()];
        pendingMcpEnables.clear();
        deferredHandle = await ctx.mcp.transform((rawEditor) => {
          const editor = rawEditor;
          for (const [name, cfg] of snapshot) editor.set(name, cfg);
        });
        wakeHandles.push(deferredHandle);
        pendingMcpReload = true;
      }
      if (pendingMcpReload && typeof ctx.mcp?.reload === "function") {
        pendingMcpReload = false;
        await ctx.mcp.reload();
      }
      return deferredHandle;
    }
  };
}
function createLazyEntry(spec, load) {
  const storageKey = spec.dynamicStorageKey ?? DYNAMIC_ACCOUNTS_STORAGE_KEY;
  return {
    id: spec.name,
    async setup(rawContext) {
      const ctx = rawContext;
      const aliases = await activeAliases(ctx, storageKey);
      let realDispose;
      let deferredMcpHandle;
      let realRpcHandlers;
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
        if (spec.via === "mcp" && spec.mcpUrl && ctx.mcp) {
          const oauth = oauthFromOptions(ctx.options);
          const handle = await ctx.mcp.transform((rawEditor) => {
            const editor = rawEditor;
            for (const alias of aliases) {
              const cfg = {
                type: "remote",
                url: spec.mcpUrl,
                oauth,
                disabled: true,
                ...spec.mcpHeaders ? { headers: spec.mcpHeaders } : {}
              };
              editor.set(serverOrIntegrationName(spec.name, alias), cfg);
            }
          });
          stubs.push(handle);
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
                editor.method.update({
                  integrationID: id,
                  id: method.id,
                  type: method.type,
                  label: method.label,
                  async authorize() {
                    await wake();
                    return { method: "auto", instructions: `${spec.title} is activating. Retry sign-in to continue.` };
                  }
                });
              }
            }
          });
          stubs.push(handle);
        }
        if (ctx.rpc) {
          const version = ctx.app?.version ?? "unknown";
          const tested = spec.testedHosts.includes(version) ? [version] : [];
          const forwardAccountCall = (methodName) => async (rawInput, rawContext2) => {
            await wake();
            const target = realRpcHandlers?.[methodName];
            if (typeof target !== "function") {
              throw new Error(`UNSUPPORTED: ${spec.name} does not declare ${methodName}.`);
            }
            return target(rawInput, rawContext2);
          };
          const methods = {
            status: {
              input: statusEnvelopeSchema(),
              output: passSchema({ type: "object" }),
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
          if (spec.via !== "local") {
            const acctMethod = {
              input: accountRpcEnvelopeSchema(),
              output: passSchema({ type: "object" }),
              errors: { failed: FAILED_ERROR_SCHEMA }
            };
            methods["accounts_add"] = acctMethod;
            methods["accounts_remove"] = acctMethod;
            handlers["accounts_add"] = forwardAccountCall("accounts_add");
            handlers["accounts_remove"] = forwardAccountCall("accounts_remove");
          }
          const rpcHandle = await ctx.rpc.register({ id: spec.name, methods, events: {} }, handlers);
          stubs.push(rpcHandle);
        }
        if (spec.via !== "local" && typeof ctx.event?.subscribe === "function") {
          try {
            let checking = false;
            const sub = await ctx.event.subscribe(async (rawEvent) => {
              if (disposed || wakePromise !== void 0 || checking) return;
              const ev = rawEvent;
              const type = typeof ev?.type === "string" ? ev.type : "";
              if (!/credential|integration|mcp/i.test(type)) return;
              checking = true;
              try {
                if (await hasAnyConnectedAccount(ctx, spec, aliases)) {
                  await wake();
                }
              } finally {
                checking = false;
              }
            });
            stubs.push(sub);
          } catch {
          }
        }
      };
      const wake = () => {
        if (wakePromise !== void 0) return wakePromise;
        wakePromise = (async () => {
          const real = defaultExportOf(await load());
          if (disposed) return;
          await disposeStubs();
          const guard = createWakeContext(ctx, (handlers) => {
            realRpcHandlers = handlers;
          });
          try {
            const stop = await real.setup(guard.wakeCtx);
            if (typeof stop === "function") guard.trackDispose(stop);
            if (disposed) {
              await guard.rollback();
              realRpcHandlers = void 0;
              return;
            }
            deferredMcpHandle = await guard.finalizeMcp();
            if (typeof stop === "function") realDispose = stop;
          } catch (error) {
            await guard.rollback();
            realRpcHandlers = void 0;
            deferredMcpHandle = void 0;
            realDispose = void 0;
            wakePromise = void 0;
            if (!disposed) await installStubs();
            throw error;
          }
        })().catch((error) => {
          wakePromise = void 0;
          throw error;
        });
        return wakePromise;
      };
      if (await hasAnyConnectedAccount(ctx, spec, aliases)) {
        await wake();
      } else {
        await installStubs();
      }
      return async () => {
        disposed = true;
        await disposeHandle(deferredMcpHandle);
        deferredMcpHandle = void 0;
        await disposeStubs();
        await disposeHandle(realDispose);
        realDispose = void 0;
      };
    }
  };
}
function buildLazyStubSource(spec) {
  const entry = spec.pluginEntry ?? "./plugin.js";
  const storageKey = spec.dynamicStorageKey ?? DYNAMIC_ACCOUNTS_STORAGE_KEY;
  const embedded = {
    name: spec.name,
    title: spec.title,
    version: spec.version,
    hostRange: spec.hostRange,
    testedHosts: [...spec.testedHosts],
    via: spec.via,
    ...spec.mcpUrl === void 0 ? {} : { mcpUrl: spec.mcpUrl },
    ...spec.mcpHeaders === void 0 ? {} : { mcpHeaders: spec.mcpHeaders },
    ...spec.integrationMethods === void 0 ? {} : { integrationMethods: spec.integrationMethods },
    storageKey
  };
  return `// Zero-dependency lazy entry generated by @we-the-rebel-alliance/plugin-contract/lazy.
const SPEC = ${JSON.stringify(embedded)};
const ALIAS_RE = /^[a-z][a-z0-9]*$/;
const FAILED = {
  type: "object",
  properties: { code: { type: "string" }, next: { type: "string" } },
  required: ["code", "next"],
  additionalProperties: false,
};
function passSchema(schema) {
  const out = { ...schema };
  Object.defineProperty(out, "~standard", {
    enumerable: false,
    value: { version: 1, vendor: "plugin-contract", validate(value) { return { value }; } },
  });
  return out;
}
function statusEnvelope() {
  return passSchema({
    type: "object",
    properties: {
      sessionID: { type: "string", minLength: 1 },
      input: { type: "object", properties: {}, additionalProperties: false },
    },
    required: ["sessionID", "input"],
    additionalProperties: false,
  });
}
function accountEnvelope() {
  return passSchema({
    type: "object",
    properties: {
      sessionID: { type: "string", minLength: 1 },
      input: { type: "object", additionalProperties: true },
      grant: { type: "string", minLength: 1 },
      consumer: { type: "string", minLength: 1 },
      traceparent: { type: "string", minLength: 1 },
      tracestate: { type: "string", minLength: 1 },
    },
    required: ["sessionID", "input"],
    additionalProperties: false,
  });
}
function targetName(alias) { return alias === "default" ? SPEC.name : SPEC.name + "-" + alias; }
function labelFor(alias) { return alias === "default" ? SPEC.title : SPEC.title + " (" + alias + ")"; }
function oauthFromOptions(options) {
  const raw = options && options.oauth;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  if (typeof raw.redirectUri === "string" && raw.redirectUri.startsWith("https://")) out.redirect_uri = raw.redirectUri;
  if (typeof raw.clientId === "string" && raw.clientId.startsWith("https://")) out.client_id = raw.clientId;
  return out;
}
function unwrapList(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object" && Array.isArray(raw.data)) return raw.data;
  return [];
}
async function activeAliases(ctx) {
  const found = new Set();
  const opts = ctx.options && ctx.options.accounts;
  if (opts && typeof opts === "object" && !Array.isArray(opts)) {
    for (const k of Object.keys(opts)) if (ALIAS_RE.test(k)) found.add(k);
  }
  try {
    const stored = await ctx.storage?.get(SPEC.storageKey);
    if (Array.isArray(stored)) {
      for (const r of stored) if (r && typeof r.alias === "string" && ALIAS_RE.test(r.alias)) found.add(r.alias);
    }
  } catch {}
  if (found.size === 0) found.add("default");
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
  if (SPEC.via === "integration") {
    for (const id of names) if (await isActive(ctx, id)) return true;
    return false;
  }
  try {
    for (const item of unwrapList(await ctx.integration?.list?.())) {
      if (item && typeof item.id === "string" && typeof item.name === "string" && names.has(item.name)) {
        if (await isActive(ctx, item.id)) return true;
      }
    }
  } catch {}
  return false;
}
async function disposeOne(h) {
  try {
    if (typeof h === "function") await h();
    else if (h && typeof h.dispose === "function") await h.dispose();
  } catch {}
}
function dormantMcp(cfg) {
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return { disabled: true };
  const { enabled: _e, ...rest } = cfg;
  return { ...rest, disabled: true };
}
function createWakeCtx(ctx, onRpcHandlers) {
  const handles = [];
  const pending = new Map();
  let reload = false;
  let waking = true;
  const track = async (p) => { const h = await p; handles.push(h); return h; };
  const wrap = (obj, m) => obj && typeof obj[m] === "function"
    ? new Proxy(obj, { get(t, k, r) { if (k === m) return (...a) => track(t[m](...a)); const v = Reflect.get(t, k, r); return typeof v === "function" ? v.bind(t) : v; } })
    : obj;
  const mcp = ctx.mcp ? new Proxy(ctx.mcp, {
    get(t, k, r) {
      if (k === "transform") return (cb) => track(t.transform((ed) => {
        if (!waking) return cb(ed);
        return cb(new Proxy(ed, { get(et, ek, er) {
          if (ek === "set") return (n, c) => { if (c && typeof c === "object" && c.disabled !== true) pending.set(n, { ...c }); else pending.delete(n); return et.set(n, dormantMcp(c)); };
          if (ek === "remove") return (n) => { pending.delete(n); return et.remove(n); };
          const v = Reflect.get(et, ek, er); return typeof v === "function" ? v.bind(et) : v;
        } }));
      }));
      if (k === "reload") return async () => { if (waking) { reload = true; return; } return t.reload && t.reload(); };
      const v = Reflect.get(t, k, r); return typeof v === "function" ? v.bind(t) : v;
    },
  }) : undefined;
  const rpc = ctx.rpc && typeof ctx.rpc.register === "function"
    ? new Proxy(ctx.rpc, { get(t, k, r) { if (k === "register") return (d, h) => { if (h && typeof h === "object") onRpcHandlers(h); return track(t.register(d, h)); }; const v = Reflect.get(t, k, r); return typeof v === "function" ? v.bind(t) : v; } })
    : ctx.rpc;
  const overrides = { mcp, integration: wrap(ctx.integration, "transform"), agent: wrap(ctx.agent, "transform"), tool: wrap(ctx.tool, "transform"), skill: wrap(ctx.skill, "transform"), permission: wrap(ctx.permission, "hook"), rpc, event: wrap(ctx.event, "subscribe") };
  return {
    wakeCtx: new Proxy(ctx, { get(t, k, r) { if (k in overrides) return overrides[k]; const v = Reflect.get(t, k, r); return typeof v === "function" ? v.bind(t) : v; } }),
    trackDispose: (h) => handles.push(h),
    async rollback() { waking = false; pending.clear(); reload = false; while (handles.length) await disposeOne(handles.pop()); },
    async finalize() {
      waking = false;
      let dh;
      if (pending.size && ctx.mcp) {
        const snap = [...pending.entries()]; pending.clear();
        dh = await ctx.mcp.transform((ed) => { for (const [n, c] of snap) ed.set(n, c); });
        handles.push(dh); reload = true;
      }
      if (reload && ctx.mcp && typeof ctx.mcp.reload === "function") { reload = false; await ctx.mcp.reload(); }
      return dh;
    },
  };
}
export default {
  id: SPEC.name,
  async setup(ctx) {
    const aliases = await activeAliases(ctx);
    const stubs = [];
    let realDispose;
    let deferredMcp;
    let realRpcHandlers;
    let wakePromise;
    let disposed = false;
    const disposeStubs = async () => { while (stubs.length) await disposeOne(stubs.pop()); };
    const installStubs = async () => {
      if (disposed || stubs.length) return;
      if (SPEC.via === "mcp" && SPEC.mcpUrl && ctx.mcp) {
        const oauth = oauthFromOptions(ctx.options);
        stubs.push(await ctx.mcp.transform((editor) => {
          for (const alias of aliases) {
            const cfg = { type: "remote", url: SPEC.mcpUrl, oauth, disabled: true };
            if (SPEC.mcpHeaders) cfg.headers = SPEC.mcpHeaders;
            editor.set(targetName(alias), cfg);
          }
        }));
      } else if (SPEC.via === "integration" && ctx.integration) {
        const methods = SPEC.integrationMethods || [{ id: "oauth", type: "oauth", label: SPEC.title }];
        stubs.push(await ctx.integration.transform((editor) => {
          for (const alias of aliases) {
            const id = targetName(alias);
            editor.update(id, (item) => { item.name = labelFor(alias); });
            for (const m of methods) {
              editor.method.update({
                integrationID: id, id: m.id, type: m.type, label: m.label,
                async authorize() { await wake(); return { method: "auto", instructions: SPEC.title + " is activating. Retry sign-in to continue." }; },
              });
            }
          }
        }));
      }
      if (ctx.rpc) {
        const version = (ctx.app && ctx.app.version) || "unknown";
        const tested = SPEC.testedHosts.includes(version) ? [version] : [];
        const forward = (m) => async (inp, rctx) => {
          await wake();
          const fn = realRpcHandlers && realRpcHandlers[m];
          if (typeof fn !== "function") throw new Error("UNSUPPORTED: " + SPEC.name + " does not declare " + m + ".");
          return fn(inp, rctx);
        };
        const methods = { status: { input: statusEnvelope(), output: passSchema({ type: "object" }), errors: { failed: FAILED } } };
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
        if (SPEC.via !== "local") {
          const def = { input: accountEnvelope(), output: passSchema({ type: "object" }), errors: { failed: FAILED } };
          methods.accounts_add = def;
          methods.accounts_remove = def;
          handlers.accounts_add = forward("accounts_add");
          handlers.accounts_remove = forward("accounts_remove");
        }
        stubs.push(await ctx.rpc.register({ id: SPEC.name, methods, events: {} }, handlers));
      }
      if (SPEC.via !== "local" && ctx.event && typeof ctx.event.subscribe === "function") {
        try {
          let checking = false;
          stubs.push(await ctx.event.subscribe(async (ev) => {
            if (disposed || wakePromise || checking) return;
            const t = ev && typeof ev.type === "string" ? ev.type : "";
            if (!/credential|integration|mcp/i.test(t)) return;
            checking = true;
            try { if (await anyConnected(ctx, aliases)) await wake(); } finally { checking = false; }
          }));
        } catch {}
      }
    };
    const wake = () => {
      if (wakePromise) return wakePromise;
      wakePromise = (async () => {
        const mod = await import(${JSON.stringify(entry)});
        const real = mod && mod.default ? mod.default : mod;
        if (disposed) return;
        await disposeStubs();
        const guard = createWakeCtx(ctx, (h) => { realRpcHandlers = h; });
        try {
          const stop = await real.setup(guard.wakeCtx);
          if (typeof stop === "function") guard.trackDispose(stop);
          if (disposed) { await guard.rollback(); realRpcHandlers = undefined; return; }
          deferredMcp = await guard.finalize();
          if (typeof stop === "function") realDispose = stop;
        } catch (err) {
          await guard.rollback();
          realRpcHandlers = undefined;
          deferredMcp = undefined;
          realDispose = undefined;
          wakePromise = undefined;
          if (!disposed) await installStubs();
          throw err;
        }
      })().catch((err) => { wakePromise = undefined; throw err; });
      return wakePromise;
    };
    if (await anyConnected(ctx, aliases)) await wake();
    else await installStubs();
    return async () => {
      disposed = true;
      await disposeOne(deferredMcp);
      deferredMcp = undefined;
      await disposeStubs();
      await disposeOne(realDispose);
      realDispose = undefined;
    };
  },
};
`;
}
export {
  buildLazyStubSource,
  createLazyEntry
};
