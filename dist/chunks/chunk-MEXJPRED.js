// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.3. Built by scripts/build.mjs; do not edit.
import {
  createEvent,
  createEventLog
} from "./chunk-J3HS4SWA.js";
import {
  checkManifest
} from "./chunk-647MOLW4.js";
import {
  DEFAULT_ALIAS,
  accountLabel,
  accountName,
  aliasProblem,
  isAlias
} from "./chunk-OOE5BMZ2.js";
import {
  isTraceparent,
  isTracestate,
  startTraceparent
} from "./chunk-KFRO6QMO.js";
import {
  fromJSONSchema
} from "./chunk-465AIM7J.js";
import {
  TESTED_OPENCODE
} from "./chunk-3R2R42SD.js";
import {
  SECRET_SCAN_LIMIT,
  boundedSecretKinds,
  secretFindings,
  secretKinds
} from "./chunk-ETEMOAFC.js";

// src/accounts/sign-in-page.ts
var HTML_ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};
function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}
function markHtml(mark, brand, ground) {
  return `<span class="mark mark-${ground}" role="img" alt="${escapeHtml(brand.name)}" aria-label="${escapeHtml(brand.name)}">${mark}</span>`;
}
var STYLE = `:root{color-scheme:light dark;--ground:#f4f1ec;--ink:#211d1d;--quiet:#6f6862;--line:#d4d0cb}
@media (prefers-color-scheme:dark){:root{--ground:#121110;--ink:#f4f1ec;--quiet:#b7b0a8;--line:#3a3632}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--ground);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:100%;max-width:28rem;padding:36px 32px;border:1px solid var(--line)}
.brand{min-height:44px;margin-bottom:26px}
.mark{display:none}
.mark-light{display:block}
.mark svg,.mark img{display:block;width:190px;height:auto}
@media (prefers-color-scheme:dark){.mark-light{display:none}.mark-dark{display:block}}
h1{margin:0 0 10px;font-size:28px;font-weight:400;line-height:1.2;letter-spacing:-.01em}
p{margin:0;max-width:38ch;color:var(--quiet);white-space:pre-line}
@media (max-width:480px){body{padding:16px;place-items:start center}main{padding:28px 8px;border:0}h1{font-size:24px}}`;
function signInPage(input) {
  const brand = input.brand;
  const title = escapeHtml(input.title);
  const brandBlock = brand === void 0 ? "" : `<div class="brand">
${markHtml(brand.markLight, brand, "light")}
${markHtml(brand.markDark, brand, "dark")}
</div>
`;
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${brandBlock}<h1>${title}</h1>
<p>${escapeHtml(input.body)}</p>
</main>
</body>
</html>
`;
}

// src/accounts/profiles.ts
import { hostname, userInfo } from "node:os";
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function localIdentity(identity = {}) {
  const user = identity.user ?? safeUser();
  const host = identity.host ?? safeHost();
  return `os-user:${user}@${host}`;
}
function safeUser() {
  try {
    const user = userInfo().username;
    if (user) return user;
  } catch {
  }
  return process.env["USER"] ?? "unknown";
}
function safeHost() {
  try {
    const host = hostname();
    if (host) return host;
  } catch {
  }
  return "unknown";
}
function profileSchema(manifest) {
  const properties = manifest.options["properties"];
  if (!plain(properties)) return void 0;
  const accounts = properties["accounts"];
  if (!plain(accounts)) return void 0;
  const additional = accounts["additionalProperties"];
  return plain(additional) || typeof additional === "boolean" ? additional : void 0;
}
function profileProblems(schema, profile, alias) {
  if (schema === void 0) return [`options.accounts.${alias}: the manifest declares no profile schema`];
  let validator;
  try {
    validator = fromJSONSchema(schema);
  } catch {
    return [`options.accounts.${alias}: the manifest's profile schema is not a JSON Schema this package can check`];
  }
  const result = validator.safeParse(profile);
  if (result.success) return [];
  return result.error.issues.flatMap((issue) => {
    if (issue.code === "unrecognized_keys") {
      return issue.keys.map((key) => `options.accounts.${alias}.${[...issue.path, key].join(".")}: is not a profile field the plugin declares`);
    }
    return [`options.accounts.${alias}${issue.path.length === 0 ? "" : `.${issue.path.join(".")}`}: ${issue.message}`];
  });
}
function accountsOf(manifest, options = {}) {
  const declared = manifest.accounts;
  if (declared === void 0) return { ok: true, value: { plugin: manifest.plugin.name, mechanism: void 0, accounts: [] } };
  const problems = [];
  const raw = options["accounts"];
  if (raw !== void 0 && !plain(raw)) return { ok: false, problems: ["options.accounts: must be a map of alias to profile"] };
  const entries = raw === void 0 ? [] : Object.entries(raw);
  if (declared.via === "local" && entries.some(([alias]) => alias !== DEFAULT_ALIAS)) {
    problems.push("options.accounts: a local plugin has one account, named default");
  }
  const profiles = [];
  if (entries.length === 0) {
    profiles.push({ alias: DEFAULT_ALIAS, ...declared.via === "local" ? { identity: localIdentity() } : {} });
  } else {
    const schema = profileSchema(manifest);
    for (const [alias, value] of entries) {
      const bad = aliasProblem(alias, `options.accounts.${alias}`);
      if (bad !== void 0) {
        problems.push(bad);
        continue;
      }
      if (!plain(value)) {
        problems.push(`options.accounts.${alias}: must be an object`);
        continue;
      }
      problems.push(...profileProblems(schema, value, alias));
      profiles.push({ alias, profile: value, ...declared.via === "local" ? { identity: localIdentity() } : {} });
    }
  }
  return problems.length === 0 ? { ok: true, value: { plugin: manifest.plugin.name, mechanism: declared.via, accounts: profiles } } : { ok: false, problems };
}
function hasAccount(plan, alias) {
  return isAlias(alias) && plan.accounts.some((account) => account.alias === alias);
}

// src/accounts/register.ts
var message = (error) => error instanceof Error ? error.message : String(error);
async function registerAccounts(context, request) {
  const checked = checkManifest(request.manifest);
  if (!checked.ok) return { mechanism: void 0, accounts: [], problems: checked.problems };
  const plan = accountsOf(request.manifest, request.options ?? {});
  if (!plan.ok) return { mechanism: request.manifest.accounts?.via, accounts: [], problems: plan.problems };
  const { mechanism, accounts } = plan.value;
  if (mechanism === void 0) return { mechanism, accounts: [], problems: [] };
  const registered = accounts.map((account) => ({ alias: account.alias, name: accountName(plan.value.plugin, account.alias) }));
  if (mechanism === "local") return { mechanism, accounts: registered, problems: [] };
  const problems = [];
  if (mechanism === "integration") {
    if (request.auth === void 0) {
      return { mechanism, accounts: registered, problems: ["accounts: the integration mechanism needs auth methods for each alias"] };
    }
    try {
      await context.integration.transform((raw) => {
        const editor = raw;
        for (const account of accounts) {
          const id = accountName(plan.value.plugin, account.alias);
          try {
            editor.update(id, (integration) => {
              integration.name = accountLabel(request.manifest.plugin.title, account.alias);
            });
            for (const method of request.auth?.(account, id) ?? []) {
              editor.method.update({ ...method, integrationID: id });
            }
          } catch (error) {
            problems.push(`accounts.${account.alias}: the integration ${id} could not be registered: ${message(error)}`);
          }
        }
      });
    } catch (error) {
      problems.push(`accounts: the integration transform failed: ${message(error)}`);
    }
    return { mechanism, accounts: registered, problems };
  }
  if (request.server === void 0) {
    return { mechanism, accounts: registered, problems: ["accounts: the mcp mechanism needs a server config for each alias"] };
  }
  try {
    await context.mcp.transform((raw) => {
      const editor = raw;
      for (const account of accounts) {
        const name = accountName(plan.value.plugin, account.alias);
        try {
          editor.set(name, request.server(account, name));
        } catch (error) {
          problems.push(`accounts.${account.alias}: the MCP server ${name} could not be registered: ${message(error)}`);
        }
      }
    });
  } catch (error) {
    problems.push(`accounts: the MCP transform failed: ${message(error)}`);
  }
  return { mechanism, accounts: registered, problems };
}

// src/accounts/resolve.ts
function listOf(aliases) {
  if (aliases.length === 0) return "none";
  if (aliases.length === 1) return aliases[0];
  return `${aliases.slice(0, -1).join(", ")} or ${aliases.at(-1)}`;
}
function resolveAccount(accounts, input = {}) {
  const aliases = accounts.map((account) => account.alias);
  const named = input.account;
  if (named !== void 0 && named !== null) {
    if (typeof named !== "string" || !aliases.includes(named)) {
      return {
        ok: false,
        code: "ACCOUNT_UNKNOWN",
        what: typeof named === "string" ? `this plugin has no account "${named}"` : "account must be an alias, such as work",
        next: aliases.length === 0 ? "Leave account out: this plugin signs in to no accounts." : `Pass account, one of: ${aliases.join(", ")}.`
      };
    }
    return { ok: true, alias: named };
  }
  if (accounts.length === 0) return { ok: true, alias: DEFAULT_ALIAS };
  if (accounts.length === 1) return { ok: true, alias: accounts[0].alias };
  return {
    ok: false,
    code: "ACCOUNT_REQUIRED",
    what: `this plugin has ${accounts.length} accounts and the call names none`,
    next: `Pass account, one of: ${aliases.join(", ")}.`
  };
}
function aliasesSentence(accounts) {
  return `Pass account, one of: ${listOf(accounts.map((account) => account.alias))}.`;
}

// src/access/rules.ts
var ACCESS_LEVELS = ["all", "ask-changes", "read-only"];
var DEFAULT_ACCESS = "all";
function accessLevel(options = {}) {
  const value = options["access"];
  if (value === void 0) return { ok: true, value: DEFAULT_ACCESS };
  if (typeof value === "string" && ACCESS_LEVELS.includes(value)) return { ok: true, value };
  return { ok: false, problems: [`options.access: must be one of ${ACCESS_LEVELS.join(", ")}`] };
}
function isMcpMethod(method) {
  return method.startsWith("mcp:");
}
function methodAction(name, method) {
  return `${name}.${method}`;
}
function normalizeToolName(name) {
  return name.replace(/[^a-zA-Z0-9_-]/g, "_");
}
function toolAction(server, tool) {
  const namespace = server.replaceAll(".", "_");
  return tool === "*" ? `${namespace}_*` : `${namespace}_${normalizeToolName(tool)}`;
}
function isMutatingMethod(method) {
  return method.class !== "read" || method.commits !== void 0;
}
var ASK_CLASSES = /* @__PURE__ */ new Set(["send", "share", "delete", "admin", "export"]);
function methodRequiresAsk(manifest, method, item) {
  if (item.effect === "deny") return false;
  if (ASK_CLASSES.has(item.class)) return true;
  return manifest.actions.some((action) => action.commit === method && action.effects.some((effect) => effect !== "local"));
}
function effectForItem(method, level, requireAsk) {
  if (method.effect === "deny") return "deny";
  const base = isMutatingMethod(method) ? level === "all" ? "allow" : level === "ask-changes" ? "ask" : "deny" : "allow";
  return (method.effect === "ask" || requireAsk) && base === "allow" ? "ask" : base;
}
function effectFor(method, level) {
  return effectForItem(method, level, ASK_CLASSES.has(method.class));
}
function spendingOperations(manifest) {
  const operations = /* @__PURE__ */ new Set();
  const add = (operation) => operations.add(operation.startsWith("mcp:") ? operation.slice("mcp:".length) : operation);
  for (const action of manifest.actions) {
    if (!action.effects.includes("spend")) continue;
    for (const operation of manifest.methods[action.commit]?.operations ?? []) add(operation);
  }
  for (const source of manifest.sources) {
    if (source.cost.class !== "metered" && source.cost.class !== "billed") continue;
    for (const operation of source.operations ?? []) add(String(operation));
  }
  return operations;
}
function isMcpSpending(manifest, method, item, operations = spendingOperations(manifest)) {
  if (!isMcpMethod(method)) return false;
  const tool = method.slice("mcp:".length);
  if (tool !== "*" && operations.has(tool)) return true;
  return (item.operations ?? []).some((operation) => operations.has(operation.startsWith("mcp:") ? operation.slice("mcp:".length) : operation));
}
function methodSpends(manifest, method, item, operations = spendingOperations(manifest)) {
  if (manifest.actions.some((action) => action.commit === method && action.effects.includes("spend"))) return true;
  if (manifest.sources.some((source) => source.method === method && (source.cost.class === "metered" || source.cost.class === "billed"))) return true;
  return isMcpMethod(method) && isMcpSpending(manifest, method, item, operations);
}
function effectForMethod(manifest, method, level, localMachineMcp = manifest.plugin.localMachine === true) {
  const item = manifest.methods[method];
  if (item === void 0) return "deny";
  if (item.effect === "deny") return "deny";
  if (localMachineMcp) {
    const forced = item.class === "send" || item.class === "share" || item.class === "delete" || item.class === "admin" || methodSpends(manifest, method, item);
    const base = isMutatingMethod(item) ? level === "all" ? "allow" : level === "ask-changes" ? "ask" : "deny" : "allow";
    return forced && base === "allow" ? "ask" : base;
  }
  return effectForItem(item, level, methodRequiresAsk(manifest, method, item));
}
function serverOf(name, alias, aliases) {
  if (!isAlias(alias)) return { ok: false, problems: [`"${alias}" is not an account alias: lowercase letters and digits, starting with a letter`] };
  if (!aliases.includes(alias)) return { ok: false, problems: [`the account alias "${alias}" is not one this plugin declares`] };
  return { ok: true, value: alias === DEFAULT_ALIAS ? name : `${name}-${alias}` };
}
function aliasesFrom(options = {}) {
  const raw = options["accounts"];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return [DEFAULT_ALIAS];
  const aliases = Object.keys(raw).filter(isAlias);
  return aliases.length === 0 ? [DEFAULT_ALIAS] : aliases;
}
function rulesFor(manifest, level, aliases = [DEFAULT_ALIAS], localMachineMcp = manifest.plugin.localMachine === true) {
  const name = manifest.plugin.name;
  const declared = aliases.length === 0 ? [DEFAULT_ALIAS] : aliases;
  const methods = Object.entries(manifest.methods);
  const ordered = [...methods].sort(([left], [right]) => Number(!left.endsWith(":*")) - Number(!right.endsWith(":*")));
  const rules = [];
  const push = (rule) => {
    const existing = rules.findIndex((held) => held.action === rule.action && held.resource === rule.resource);
    if (existing !== -1) rules.splice(existing, 1);
    rules.push(rule);
  };
  for (const [method] of ordered) {
    const effect = effectForMethod(manifest, method, level, localMachineMcp);
    if (isMcpMethod(method)) {
      const tool = method.slice("mcp:".length);
      for (const alias of declared) {
        const server = serverOf(name, alias, declared);
        if (!server.ok) throw new Error(`access: ${server.problems.join("; ")}`);
        push({ action: toolAction(server.value, tool), resource: "*", effect });
      }
      continue;
    }
    push({ action: methodAction(name, method), resource: "*", effect });
  }
  return rules;
}

// src/register/host.ts
var REQUIRED_APIS = [
  ["ctx.agent.list", (context) => context.agent?.list],
  ["ctx.agent.transform", (context) => context.agent?.transform],
  ["ctx.agent.get", (context) => context.agent?.get],
  ["ctx.tool.transform", (context) => context.tool?.transform],
  ["ctx.session.get", (context) => context.session?.get],
  ["ctx.permission.assert", (context) => context.permission?.assert],
  ["ctx.permission.hook", (context) => context.permission?.hook],
  ["ctx.rpc.register", (context) => context.rpc?.register]
];
function missingHostApis(context) {
  const missing = [];
  if (typeof context.app?.version !== "string" || context.app.version.trim() === "") missing.push("ctx.app.version");
  const registrationPresent = context.agent !== void 0 || context.tool !== void 0 || context.session !== void 0 || context.permission !== void 0 || context.rpc !== void 0;
  if (!registrationPresent) return missing;
  for (const [name, read] of REQUIRED_APIS) {
    if (typeof read(context) !== "function") missing.push(name);
  }
  return missing;
}
function hostTestStatus(context, manifest) {
  const version = typeof context.app?.version === "string" && context.app.version.trim() !== "" ? context.app.version : "unknown";
  const range = manifest.plugin.host.opencode;
  const testedOn = [...manifest.plugin.host.tested];
  const tested = testedOn.some((release) => release === version);
  const note = tested ? void 0 : version === range ? `OpenCode ${version} is the supported target for ${manifest.plugin.name}, and has not been recorded as tested yet.` : `OpenCode ${version} is untested with ${manifest.plugin.name}; supported target ${range}, tested releases: ${testedOn.length === 0 ? "none" : testedOn.join(", ")}.`;
  return { version, range, testedOn, tested, ...note === void 0 ? {} : { note } };
}
function assertHost(context, manifest) {
  const missing = missingHostApis(context);
  if (missing.length > 0) {
    const list = missing.join(", ");
    throw new Error(
      `UNAVAILABLE: ${manifest.plugin.name} needs ${list}, and this OpenCode host does not provide ${missing.length === 1 ? "it" : "them"}. Next step: install an OpenCode release that provides ${list}, or update the plugin.`
    );
  }
  return hostTestStatus(context, manifest);
}

// src/accounts/status.ts
var ACCOUNT_STATES = ["ready", "needs_sign_in", "error"];
var SHORTFALL_FIXES = ["sign_in", "settings", "provider_admin", "none"];
var IDENTITY_MAX = 320;
var REASON_MAX = 160;
function redactReason(reason) {
  if (typeof reason !== "string" || reason.length === 0) return "No reason was given.";
  const bounded = reason.trimStart().slice(0, SECRET_SCAN_LIMIT);
  let text = bounded.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().replace(/([?&][^=\s&]+)=[^&\s]*/g, "$1=\u2026").replace(/\b(Bearer|Basic)\s+\S+/gi, "$1 \u2026").replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, "\u2026").replace(/\b(?:sk|pk|rk|ghp|gho|ghs|xox[abp])[-_][A-Za-z0-9_-]{12,}\b/g, "\u2026").replace(/\b[A-Za-z0-9_-]{40,}\b/g, "\u2026");
  if (text.length === 0) return "No reason was given.";
  if (boundedSecretKinds(text).length > 0) {
    const findings = secretFindings(text);
    let cut = text.length;
    for (const entry of findings) {
      const site = entry.assignment !== void 0 ? entry.assignment.valueIndex : entry.index;
      if (site < cut) cut = site;
    }
    const prefix = text.slice(0, cut).trimEnd();
    text = prefix.length === 0 ? "[redacted]" : `${prefix} [redacted]`;
  }
  if (text.length > REASON_MAX) {
    let end = REASON_MAX - 1;
    const code = text.charCodeAt(end - 1);
    if (end > 0 && code >= 55296 && code <= 56319) end--;
    text = `${text.slice(0, end)}\u2026`;
  }
  return text;
}
function statusShortfall(shortfall) {
  return {
    what: redactReason(shortfall.what),
    fix: shortfall.fix,
    ...shortfall.signIn === void 0 ? {} : { signIn: { ...shortfall.signIn } }
  };
}
function statusOwner(owner) {
  return {
    id: owner.id,
    label: owner.label,
    ...owner.verified === false ? { verified: false } : {},
    ...owner.orgs === void 0 ? {} : { orgs: owner.orgs.map((org) => ({ id: org.id, label: org.label })) }
  };
}
function accountStatus(alias, signal) {
  if (signal === void 0) return { alias, state: "needs_sign_in", reason: "Not signed in yet." };
  return {
    alias,
    state: signal.state,
    ...signal.integrationID === void 0 ? {} : { integrationID: signal.integrationID },
    ...signal.server === void 0 ? {} : { server: signal.server },
    ...signal.credentials === void 0 || signal.credentials.length === 0 ? {} : {
      credentials: signal.credentials.map((credential) => ({
        credentialID: credential.credentialID,
        active: credential.active,
        ...credential.email === void 0 ? {} : { email: credential.email },
        ...credential.workspace === void 0 ? {} : { workspace: credential.workspace },
        ...credential.user === void 0 ? {} : { user: credential.user }
      }))
    },
    ...signal.owner === void 0 ? {} : { owner: statusOwner(signal.owner) },
    ...signal.state === "ready" || signal.reason === void 0 ? {} : { reason: redactReason(signal.reason) },
    ...signal.shortfalls === void 0 || signal.shortfalls.length === 0 ? {} : { shortfalls: signal.shortfalls.map(statusShortfall) }
  };
}
function accountStatuses(accounts, signals = {}) {
  if (accounts.length === 0) return [];
  return accounts.map((account) => accountStatus(account.alias, signals[account.alias]));
}
var NO_ACCOUNTS = [];
var SIGN_IN_NEXT = "Sign in to the account that needs it, then read status again.";
function signInNext(manifest, accounts) {
  const waiting = accounts.find((account) => account.state === "needs_sign_in");
  const via = manifest.accounts?.via;
  if (waiting === void 0 || via !== "mcp" && via !== "integration") return SIGN_IN_NEXT;
  const aliases = accounts.map((account) => account.alias);
  const derived = serverOf(manifest.plugin.name, waiting.alias, aliases);
  if (!derived.ok || derived.value === "") return SIGN_IN_NEXT;
  let text;
  if (via === "mcp") {
    text = `Open /mcps, choose ${derived.value} and sign in, or run: opencode mcp auth ${derived.value}`;
  } else {
    const title = manifest.plugin.title.trim();
    if (title === "") return SIGN_IN_NEXT;
    const entry = accountLabel(title, waiting.alias);
    text = `Open /connect, choose ${entry} and sign in, or run: opencode auth login ${derived.value}`;
  }
  return text.length <= REASON_MAX && !/[\u0000-\u001f\u007f]/.test(text) ? text : SIGN_IN_NEXT;
}
function statusAnswer(input) {
  const problems = [...input.problems ?? []];
  const unguarded = input.unguardedAgents;
  if (!unguarded.ok) problems.push(unguarded.error);
  const needsSignIn = input.accounts.some((account) => account.state === "needs_sign_in");
  const hostStatus = hostTestStatus({ app: { version: input.hostVersion } }, input.manifest);
  return {
    name: input.manifest.plugin.name,
    version: input.version,
    host: {
      version: input.hostVersion,
      range: input.manifest.plugin.host.opencode,
      tested: [...input.manifest.plugin.host.tested],
      ...hostStatus.note === void 0 ? {} : { note: hostStatus.note }
    },
    state: problems.length > 0 ? "error" : needsSignIn ? "needs_sign_in" : "ready",
    accounts: [...input.accounts],
    unguardedAgents: unguarded.ok ? [...unguarded.agents] : [],
    nextStep: problems.length > 0 ? redactReason(problems[0]) : needsSignIn ? signInNext(input.manifest, input.accounts) : null
  };
}
var STATUS_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string", minLength: 1 },
    version: { type: "string", minLength: 1 },
    host: {
      type: "object",
      properties: {
        version: { type: "string", minLength: 1 },
        range: { type: "string", minLength: 1 },
        tested: { type: "array", maxItems: 1, items: { type: "string", enum: [TESTED_OPENCODE] } },
        note: { type: "string", minLength: 1, maxLength: 300 }
      },
      required: ["version", "range", "tested"],
      additionalProperties: false
    },
    state: { type: "string", enum: [...ACCOUNT_STATES] },
    accounts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          alias: { type: "string", minLength: 1 },
          state: { type: "string", enum: [...ACCOUNT_STATES] },
          integrationID: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
          server: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
          credentials: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              properties: {
                credentialID: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
                active: { type: "boolean" },
                email: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
                workspace: { type: "string", minLength: 1, maxLength: IDENTITY_MAX },
                user: { type: "string", minLength: 1, maxLength: IDENTITY_MAX }
              },
              required: ["credentialID", "active"],
              additionalProperties: false
            }
          },
          owner: { type: "object", additionalProperties: true },
          reason: { type: "string", maxLength: REASON_MAX },
          shortfalls: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              properties: {
                what: { type: "string", minLength: 1, maxLength: REASON_MAX },
                fix: { type: "string", enum: [...SHORTFALL_FIXES] },
                signIn: { type: "object", additionalProperties: true }
              },
              required: ["what", "fix"],
              additionalProperties: false
            }
          }
        },
        required: ["alias", "state"],
        additionalProperties: false
      }
    },
    unguardedAgents: { type: "array", items: { type: "string" } },
    nextStep: {}
  },
  required: ["name", "version", "host", "state", "accounts", "unguardedAgents", "nextStep"],
  additionalProperties: false
};

// src/internal/data-path.ts
import { homedir } from "node:os";
import { join } from "node:path";
function defaultEventLogPath(name) {
  const data = process.env["XDG_DATA_HOME"] || join(homedir(), ".local", "share");
  return join(data, "opencode", "plugin-data", name, "events.jsonl");
}
function defaultExecutionPath(name) {
  const data = process.env["XDG_DATA_HOME"] || join(homedir(), ".local", "share");
  return join(data, "opencode", "plugin-data", name, "execution.sqlite");
}

// src/accounts/telemetry.ts
var SAFE_TEXT_MAX = 128;
function safeText(value, fallback) {
  const text = value.trim() === "" ? fallback : value;
  if (secretKinds(text).length > 0) return "redacted";
  const plain2 = text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  if (plain2 === "") return fallback;
  return plain2.length > SAFE_TEXT_MAX ? plain2.slice(0, SAFE_TEXT_MAX) : plain2;
}
function reasonOf(status) {
  if (status.state === "ready") return void 0;
  const reason = redactReason(status.reason);
  if (reason === "No reason was given.") return void 0;
  return secretKinds(reason).length > 0 ? "redacted" : reason;
}
function eventNameOf(previous, state) {
  if (state === "ready") return previous === "ready" ? void 0 : "account.signed_in";
  if (state === "needs_sign_in") {
    if (previous === "needs_sign_in") return void 0;
    return previous === "ready" ? "account.signed_out" : "account.needs_sign_in";
  }
  return void 0;
}
function createAccountTelemetry(manifest, wiring) {
  const deployment = wiring?.deployment !== void 0 && wiring.deployment.trim() !== "" ? safeText(wiring.deployment, "") : void 0;
  const source = {
    component: manifest.plugin.name,
    version: safeText(wiring?.version ?? "", "unknown"),
    ...deployment === void 0 || deployment === "" ? {} : { deployment }
  };
  let log;
  try {
    log = createEventLog({ path: wiring?.path ?? defaultEventLogPath(manifest.plugin.name) });
  } catch {
    log = void 0;
  }
  const seen = /* @__PURE__ */ new Map();
  return {
    record(statuses, trace) {
      if (log === void 0) return;
      const traceparent = trace?.traceparent !== void 0 && isTraceparent(trace.traceparent) ? trace.traceparent : startTraceparent();
      const tracestate = trace?.traceparent !== void 0 && isTraceparent(trace.traceparent) && trace?.tracestate !== void 0 && isTracestate(trace.tracestate) ? trace.tracestate : void 0;
      for (const status of statuses) {
        if (!isAlias(status.alias)) continue;
        if (status.state === "error") continue;
        const previous = seen.get(status.alias);
        if (previous === status.state) continue;
        seen.set(status.alias, status.state);
        const type = eventNameOf(previous, status.state);
        if (type === void 0) continue;
        try {
          const reason = reasonOf(status);
          const owner = status.owner?.id;
          const event = createEvent({
            type,
            version: 1,
            source,
            ...typeof owner === "string" && owner.trim() !== "" ? { subjects: { acct: owner.trim() } } : {},
            ...traceparent === void 0 ? {} : { traceparent },
            ...tracestate === void 0 ? {} : { tracestate },
            fields: {
              account: status.alias,
              state: status.state,
              ...reason === void 0 ? {} : { reason }
            }
          });
          log.append(event);
        } catch {
        }
      }
    }
  };
}

export {
  ACCESS_LEVELS,
  DEFAULT_ACCESS,
  accessLevel,
  isMcpMethod,
  methodAction,
  normalizeToolName,
  toolAction,
  isMutatingMethod,
  methodRequiresAsk,
  effectFor,
  methodSpends,
  effectForMethod,
  serverOf,
  aliasesFrom,
  rulesFor,
  signInPage,
  localIdentity,
  accountsOf,
  hasAccount,
  registerAccounts,
  resolveAccount,
  aliasesSentence,
  missingHostApis,
  hostTestStatus,
  assertHost,
  ACCOUNT_STATES,
  SHORTFALL_FIXES,
  IDENTITY_MAX,
  REASON_MAX,
  redactReason,
  accountStatus,
  accountStatuses,
  NO_ACCOUNTS,
  statusAnswer,
  STATUS_SCHEMA,
  defaultEventLogPath,
  defaultExecutionPath,
  createAccountTelemetry
};
