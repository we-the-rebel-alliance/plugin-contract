// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.5. Built by scripts/build.mjs; do not edit.
import {
  checkManifest
} from "./chunk-IY5Z5NIB.js";
import {
  ALIAS_PATTERN,
  DEFAULT_ALIAS,
  accountLabel,
  accountName,
  aliasProblem,
  generateAccountAlias,
  isAlias
} from "./chunk-K73L7NWF.js";
import {
  fromJSONSchema
} from "./chunk-7VTTQ5UE.js";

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
function profileProblems(schema, profile, alias, prefix = `options.accounts.${alias}`) {
  if (schema === void 0) return [`${prefix}: the manifest declares no profile schema`];
  let validator;
  try {
    validator = fromJSONSchema(schema);
  } catch {
    return [`${prefix}: the manifest's profile schema is not a JSON Schema this package can check`];
  }
  const result = validator.safeParse(profile);
  if (result.success) return [];
  return result.error.issues.flatMap((issue) => {
    if (issue.code === "unrecognized_keys") {
      return issue.keys.map((key) => `${prefix}.${[...issue.path, key].join(".")}: is not a profile field the plugin declares`);
    }
    return [`${prefix}${issue.path.length === 0 ? "" : `.${issue.path.join(".")}`}: ${issue.message}`];
  });
}
function validateAccountProfile(manifest, profile, alias, prefix) {
  return profileProblems(profileSchema(manifest), profile, alias, prefix);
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
function disableMcpConfig(config) {
  const { enabled: _enabled, ...rest } = config;
  return { ...rest, disabled: true };
}
var message = (error) => error instanceof Error ? error.message : String(error);
async function registerAccounts(context, request) {
  const checked = checkManifest(request.manifest);
  if (!checked.ok) return { mechanism: void 0, accounts: [], problems: checked.problems };
  const plan = accountsOf(request.manifest, request.options ?? {});
  if (!plan.ok) return { mechanism: request.manifest.accounts?.via, accounts: [], problems: plan.problems };
  const { mechanism } = plan.value;
  if (mechanism === void 0) return { mechanism, accounts: [], problems: [] };
  const accounts = [...plan.value.accounts];
  const activeAliases = new Set(accounts.map((account) => account.alias));
  const problems = [];
  if (request.dynamic !== void 0 && request.dynamic.length > 0) {
    if (mechanism === "local") {
      problems.push("accounts: a local plugin has one account, named default");
    } else {
      for (const entry of request.dynamic) {
        if (!isAlias(entry.alias)) {
          problems.push(aliasProblem(entry.alias, `accounts.${String(entry.alias)}`) ?? `accounts.${String(entry.alias)}: is not an account alias`);
          continue;
        }
        if (activeAliases.has(entry.alias)) continue;
        activeAliases.add(entry.alias);
        accounts.push(entry);
      }
    }
  }
  const toRemove = [];
  const seenRemoved = /* @__PURE__ */ new Set();
  if (request.removed !== void 0 && mechanism !== "local") {
    for (const alias of request.removed) {
      if (!isAlias(alias) || activeAliases.has(alias) || seenRemoved.has(alias)) continue;
      seenRemoved.add(alias);
      toRemove.push(alias);
    }
  }
  const registered = accounts.map((account) => ({ alias: account.alias, name: accountName(plan.value.plugin, account.alias) }));
  if (mechanism === "local") return { mechanism, accounts: registered, problems };
  if (mechanism === "integration") {
    if (request.auth === void 0) {
      return { mechanism, accounts: registered, problems: [...problems, "accounts: the integration mechanism needs auth methods for each alias"] };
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
        for (const alias of toRemove) {
          const id = accountName(plan.value.plugin, alias);
          try {
            editor.remove?.(id);
          } catch (error) {
            problems.push(`accounts.${alias}: the integration ${id} could not be removed: ${message(error)}`);
          }
        }
      });
    } catch (error) {
      problems.push(`accounts: the integration transform failed: ${message(error)}`);
    }
    return { mechanism, accounts: registered, problems };
  }
  if (request.server === void 0) {
    return { mechanism, accounts: registered, problems: [...problems, "accounts: the mcp mechanism needs a server config for each alias"] };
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
      for (const alias of toRemove) {
        const name = accountName(plan.value.plugin, alias);
        try {
          editor.remove?.(name);
        } catch (error) {
          problems.push(`accounts.${alias}: the MCP server ${name} could not be removed: ${message(error)}`);
        }
      }
    });
  } catch (error) {
    problems.push(`accounts: the MCP transform failed: ${message(error)}`);
  }
  return { mechanism, accounts: registered, problems };
}

// src/accounts/dynamic.ts
var DYNAMIC_ACCOUNTS_STORAGE_KEY = "accounts.dynamic.v1";
var ACCOUNTS_ADD_SCHEMA = {
  type: "object",
  properties: {
    alias: {
      type: "string",
      pattern: ALIAS_PATTERN.source,
      description: "Optional account alias: one lowercase letter, then up to 31 lowercase letters or digits (never default)."
    },
    profile: {
      type: "object",
      additionalProperties: true,
      description: "Optional account profile matching the manifest's profile schema."
    },
    label: {
      type: "string",
      minLength: 1,
      maxLength: 160,
      description: "Optional display label for the account."
    },
    ownerId: {
      type: "string",
      minLength: 1,
      maxLength: 320,
      description: "Optional owner identifier associated with the account."
    }
  },
  additionalProperties: false
};
var ACCOUNTS_REMOVE_SCHEMA = {
  type: "object",
  properties: {
    alias: {
      type: "string",
      pattern: ALIAS_PATTERN.source,
      description: "Alias of the dynamic account to remove."
    }
  },
  required: ["alias"],
  additionalProperties: false
};
var FORBIDDEN_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
var RECORD_KEYS = /* @__PURE__ */ new Set(["alias", "profile", "label", "ownerId", "addedAt"]);
var ADD_KEYS = /* @__PURE__ */ new Set(["alias", "profile", "label", "ownerId"]);
var REMOVE_KEYS = /* @__PURE__ */ new Set(["alias"]);
var LABEL_MAX = 160;
var OWNER_ID_MAX = 320;
var CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
function hasLoneSurrogate(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 55296 && code <= 56319) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 56320 || next > 57343) return true;
      i += 1;
    } else if (code >= 56320 && code <= 57343) {
      return true;
    }
  }
  return false;
}
var errorMessage = (error) => error instanceof Error ? error.message : String(error);
function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function hasForbiddenKey(value, seen = /* @__PURE__ */ new Set()) {
  if (typeof value !== "object" || value === null) return false;
  if (seen.has(value)) return true;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      if (hasForbiddenKey(item, seen)) return true;
    }
    return false;
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasForbiddenKey(value[key], seen)) return true;
  }
  return false;
}
function clonePlainJson(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => clonePlainJson(item));
  const out = {};
  const record = value;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    out[key] = clonePlainJson(record[key]);
  }
  return out;
}
function isIsoTime(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && Number.isFinite(Date.parse(value));
}
function nonEmptyTextProblem(value, where, max) {
  if (typeof value !== "string") return `${where} must be a string`;
  if (value.trim().length === 0) return `${where} must not be empty`;
  if (value.length > max) return `${where} must be at most ${max} characters`;
  if (CONTROL_CHARS.test(value) || hasLoneSurrogate(value)) return `${where} must be a single line of valid text with no control characters`;
  return void 0;
}
function aliasSetOf(input) {
  if (input === void 0) return void 0;
  return Array.isArray(input) ? new Set(input) : input;
}
function toProfiles(records) {
  return records.map((record) => ({
    alias: record.alias,
    ...record.profile === void 0 ? {} : { profile: record.profile }
  }));
}
function mergeProfiles(staticAccounts, dynamicRecords) {
  const merged = [...staticAccounts];
  const seen = new Set(staticAccounts.map((account) => account.alias));
  for (const record of dynamicRecords) {
    if (seen.has(record.alias)) continue;
    seen.add(record.alias);
    merged.push({
      alias: record.alias,
      ...record.profile === void 0 ? {} : { profile: record.profile }
    });
  }
  return merged;
}
function timestampOf(now) {
  const raw = now === void 0 ? /* @__PURE__ */ new Date() : now();
  if (raw instanceof Date) return raw.toISOString();
  if (typeof raw === "string" && isIsoTime(raw)) return raw;
  return (/* @__PURE__ */ new Date()).toISOString();
}
async function loadDynamicAccounts(storage, manifest, options = {}) {
  const key = options.key ?? DYNAMIC_ACCOUNTS_STORAGE_KEY;
  let raw;
  try {
    raw = await storage.get(key);
  } catch (error) {
    return { records: [], problems: [`${key}: could not read stored dynamic accounts: ${errorMessage(error)}`], unreadable: true };
  }
  if (raw === void 0 || raw === null) return { records: [], problems: [] };
  if (!Array.isArray(raw)) {
    return { records: [], problems: [`${key}: stored dynamic accounts must be an array`], unreadable: true };
  }
  const staticAliases = aliasSetOf(options.staticAliases);
  const seen = /* @__PURE__ */ new Set();
  const records = [];
  const problems = [];
  for (let index = 0; index < raw.length; index += 1) {
    const entry = raw[index];
    const where = `${key}[${index}]`;
    if (!isPlainObject(entry)) {
      problems.push(`${where}: record must be a plain object`);
      continue;
    }
    if (hasForbiddenKey(entry)) {
      problems.push(`${where}: record contains a reserved prototype key`);
      continue;
    }
    let badKey = false;
    for (const field of Object.keys(entry)) {
      if (!RECORD_KEYS.has(field)) {
        problems.push(`${where}.${field}: is not a dynamic account record field`);
        badKey = true;
      }
    }
    if (badKey) continue;
    if (!Object.hasOwn(entry, "alias")) {
      problems.push(`${where}.alias: is required`);
      continue;
    }
    const alias = entry["alias"];
    const aliasIssue = aliasProblem(alias, `${where}.alias`);
    if (aliasIssue !== void 0) {
      problems.push(aliasIssue);
      continue;
    }
    if (typeof alias !== "string" || !isAlias(alias)) {
      problems.push(`${where}.alias: must be a valid alias`);
      continue;
    }
    if (FORBIDDEN_KEYS.has(alias)) {
      problems.push(`${where}.alias: "${alias}" is a reserved key and cannot be an account alias`);
      continue;
    }
    if (alias === DEFAULT_ALIAS) {
      problems.push(`${where}.alias: "${DEFAULT_ALIAS}" is reserved for the default account`);
      continue;
    }
    if (staticAliases !== void 0 && staticAliases.has(alias)) {
      problems.push(`${where}.alias: "${alias}" duplicates a configured static account`);
      continue;
    }
    if (seen.has(alias)) {
      problems.push(`${where}.alias: "${alias}" is stored more than once`);
      continue;
    }
    if (!Object.hasOwn(entry, "addedAt") || !isIsoTime(entry["addedAt"])) {
      problems.push(`${where}.addedAt: must be an ISO 8601 date-time string`);
      continue;
    }
    const addedAt = entry["addedAt"];
    let label;
    if (Object.hasOwn(entry, "label") && entry["label"] !== void 0) {
      const issue = nonEmptyTextProblem(entry["label"], `${where}.label`, LABEL_MAX);
      if (issue !== void 0) {
        problems.push(issue);
        continue;
      }
      label = entry["label"];
    }
    let ownerId;
    if (Object.hasOwn(entry, "ownerId") && entry["ownerId"] !== void 0) {
      const issue = nonEmptyTextProblem(entry["ownerId"], `${where}.ownerId`, OWNER_ID_MAX);
      if (issue !== void 0) {
        problems.push(issue);
        continue;
      }
      ownerId = entry["ownerId"];
    }
    let profile;
    if (Object.hasOwn(entry, "profile") && entry["profile"] !== void 0) {
      const rawProfile = entry["profile"];
      if (!isPlainObject(rawProfile)) {
        problems.push(`${where}.profile: must be a plain object`);
        continue;
      }
      if (hasForbiddenKey(rawProfile)) {
        problems.push(`${where}.profile: contains a reserved prototype key`);
        continue;
      }
      const profileIssues = validateAccountProfile(manifest, rawProfile, alias, `${where}.profile`);
      if (profileIssues.length > 0) {
        problems.push(...profileIssues);
        continue;
      }
      profile = clonePlainJson(rawProfile);
    }
    seen.add(alias);
    records.push({
      alias,
      ...profile === void 0 ? {} : { profile },
      ...label === void 0 ? {} : { label },
      ...ownerId === void 0 ? {} : { ownerId },
      addedAt
    });
  }
  return { records, problems };
}
function createDynamicAccountsManager(context, request) {
  const key = request.key ?? DYNAMIC_ACCOUNTS_STORAGE_KEY;
  const removed = /* @__PURE__ */ new Set();
  const activeDynamic = /* @__PURE__ */ new Set();
  let liveProfiles = (() => {
    const plan = accountsOf(request.manifest, request.options ?? {});
    return plan.ok ? plan.value.accounts : [];
  })();
  let queue = Promise.resolve();
  const enqueue = (task) => {
    const next = queue.then(task, task);
    queue = next.then(
      () => void 0,
      () => void 0
    );
    return next;
  };
  const registerRequest = (records) => ({
    manifest: request.manifest,
    ...request.options === void 0 ? {} : { options: request.options },
    ...request.auth === void 0 ? {} : { auth: request.auth },
    ...request.server === void 0 ? {} : { server: request.server },
    dynamic: toProfiles(records),
    ...removed.size === 0 ? {} : { removed: [...removed] }
  });
  const reloadHost = async (mechanism, problems) => {
    if (mechanism === "integration") {
      try {
        await context.integration.reload?.();
      } catch (error) {
        problems.push(`accounts: integration reload failed: ${errorMessage(error)}`);
      }
    } else if (mechanism === "mcp") {
      try {
        await context.mcp.reload?.();
      } catch (error) {
        problems.push(`accounts: MCP reload failed: ${errorMessage(error)}`);
      }
    }
  };
  const runAdd = async (input) => {
    const checked = checkManifest(request.manifest);
    if (!checked.ok) {
      return { ok: false, code: "ACCOUNT_INVALID", what: checked.problems.join("; "), next: "Fix the plugin manifest before adding accounts." };
    }
    const plan = accountsOf(request.manifest, request.options ?? {});
    if (!plan.ok) {
      return { ok: false, code: "ACCOUNT_INVALID", what: plan.problems.join("; "), next: "Fix options.accounts before adding dynamic accounts." };
    }
    const { mechanism, plugin, accounts: staticAccounts } = plan.value;
    if (mechanism === "local") {
      return {
        ok: false,
        code: "UNSUPPORTED",
        what: "a local plugin uses the machine's single identity and cannot add dynamic accounts",
        next: "Use the default account."
      };
    }
    if (mechanism === void 0) {
      return {
        ok: false,
        code: "UNSUPPORTED",
        what: "this plugin declares no accounts and cannot add dynamic accounts",
        next: "Declare accounts in the plugin manifest before adding accounts."
      };
    }
    const raw = input === void 0 ? {} : input;
    if (!isPlainObject(raw)) {
      return { ok: false, code: "ACCOUNT_INVALID", what: "account input must be an object", next: "Pass { alias?, profile?, label?, ownerId? }." };
    }
    if (hasForbiddenKey(raw)) {
      return { ok: false, code: "ACCOUNT_INVALID", what: "account input contains a reserved prototype key", next: "Remove reserved keys and try again." };
    }
    for (const field of Object.keys(raw)) {
      if (!ADD_KEYS.has(field)) {
        return { ok: false, code: "ACCOUNT_INVALID", what: `unknown field "${field}" in accounts_add input`, next: "Pass only alias, profile, label and ownerId." };
      }
    }
    const staticAliases = new Set(staticAccounts.map((account) => account.alias));
    const loaded = await loadDynamicAccounts(context.storage, request.manifest, { key, staticAliases });
    if (loaded.unreadable === true || loaded.problems.length > 0) {
      return {
        ok: false,
        code: "ACCOUNT_INVALID",
        what: loaded.problems.join("; "),
        next: "Repair or restore dynamic account storage before adding accounts."
      };
    }
    const existing = /* @__PURE__ */ new Set([...staticAliases, ...loaded.records.map((record2) => record2.alias)]);
    let alias;
    if (Object.hasOwn(raw, "alias") && raw["alias"] !== void 0) {
      const candidate = raw["alias"];
      const issue = aliasProblem(candidate, "alias");
      if (issue !== void 0 || typeof candidate !== "string") {
        return {
          ok: false,
          code: "ACCOUNT_INVALID",
          what: issue ?? "alias must be a valid account alias",
          next: "Use a lowercase letter followed by up to 31 lowercase letters or digits."
        };
      }
      if (FORBIDDEN_KEYS.has(candidate)) {
        return {
          ok: false,
          code: "ACCOUNT_INVALID",
          what: `"${candidate}" is a reserved key and cannot be used as an account alias`,
          next: "Choose a different alias or omit it to generate one."
        };
      }
      if (candidate === DEFAULT_ALIAS) {
        return {
          ok: false,
          code: "ACCOUNT_INVALID",
          what: `"${DEFAULT_ALIAS}" is reserved for the default account`,
          next: "Choose a different alias or omit it to generate one."
        };
      }
      if (existing.has(candidate)) {
        return {
          ok: false,
          code: "ACCOUNT_DUPLICATE",
          what: `account "${candidate}" already exists`,
          next: "Choose a different alias or omit it to generate one."
        };
      }
      alias = candidate;
    } else {
      alias = generateAccountAlias(existing);
    }
    let label;
    if (Object.hasOwn(raw, "label") && raw["label"] !== void 0) {
      const issue = nonEmptyTextProblem(raw["label"], "label", LABEL_MAX);
      if (issue !== void 0) {
        return { ok: false, code: "ACCOUNT_INVALID", what: issue, next: `Pass a non-empty label of at most ${LABEL_MAX} characters.` };
      }
      label = raw["label"];
    }
    let ownerId;
    if (Object.hasOwn(raw, "ownerId") && raw["ownerId"] !== void 0) {
      const issue = nonEmptyTextProblem(raw["ownerId"], "ownerId", OWNER_ID_MAX);
      if (issue !== void 0) {
        return { ok: false, code: "ACCOUNT_INVALID", what: issue, next: `Pass a non-empty ownerId of at most ${OWNER_ID_MAX} characters.` };
      }
      ownerId = raw["ownerId"];
    }
    let profile;
    if (Object.hasOwn(raw, "profile") && raw["profile"] !== void 0) {
      const rawProfile = raw["profile"];
      if (!isPlainObject(rawProfile)) {
        return { ok: false, code: "ACCOUNT_INVALID", what: "profile must be an object", next: "Pass a profile matching the manifest's profile schema." };
      }
      if (hasForbiddenKey(rawProfile)) {
        return { ok: false, code: "ACCOUNT_INVALID", what: "profile contains a reserved prototype key", next: "Remove reserved keys and try again." };
      }
      const profileIssues = validateAccountProfile(request.manifest, rawProfile, alias, `accounts.${alias}.profile`);
      if (profileIssues.length > 0) {
        return { ok: false, code: "ACCOUNT_INVALID", what: profileIssues.join("; "), next: "Fix the profile to match the manifest's profile schema." };
      }
      profile = clonePlainJson(rawProfile);
    }
    const addedAt = timestampOf(request.now);
    const record = {
      alias,
      ...profile === void 0 ? {} : { profile },
      ...label === void 0 ? {} : { label },
      ...ownerId === void 0 ? {} : { ownerId },
      addedAt
    };
    const nextRecords = [...loaded.records, record];
    await context.storage.set(key, nextRecords);
    removed.delete(alias);
    activeDynamic.add(alias);
    liveProfiles = mergeProfiles(staticAccounts, nextRecords);
    const registration = await registerAccounts(context, registerRequest(nextRecords));
    const problems = [...loaded.problems, ...registration.problems];
    await reloadHost(mechanism, problems);
    const name = accountName(plugin, alias);
    return {
      ok: true,
      value: {
        alias,
        name,
        addedAt,
        ...label === void 0 ? {} : { label },
        ...ownerId === void 0 ? {} : { ownerId },
        problems
      }
    };
  };
  const runRemove = async (input) => {
    const checked = checkManifest(request.manifest);
    if (!checked.ok) {
      return { ok: false, code: "ACCOUNT_INVALID", what: checked.problems.join("; "), next: "Fix the plugin manifest before removing accounts." };
    }
    const plan = accountsOf(request.manifest, request.options ?? {});
    if (!plan.ok) {
      return { ok: false, code: "ACCOUNT_INVALID", what: plan.problems.join("; "), next: "Fix options.accounts before removing dynamic accounts." };
    }
    const { mechanism, plugin, accounts: staticAccounts } = plan.value;
    if (mechanism === "local") {
      return {
        ok: false,
        code: "UNSUPPORTED",
        what: "a local plugin uses the machine's single identity and cannot remove dynamic accounts",
        next: "Use the default account."
      };
    }
    if (mechanism === void 0) {
      return {
        ok: false,
        code: "UNSUPPORTED",
        what: "this plugin declares no accounts and cannot remove dynamic accounts",
        next: "Declare accounts in the plugin manifest."
      };
    }
    if (!isPlainObject(input)) {
      return { ok: false, code: "ACCOUNT_INVALID", what: "account input must be an object", next: "Pass { alias }." };
    }
    if (hasForbiddenKey(input)) {
      return { ok: false, code: "ACCOUNT_INVALID", what: "account input contains a reserved prototype key", next: "Remove reserved keys and try again." };
    }
    for (const field of Object.keys(input)) {
      if (!REMOVE_KEYS.has(field)) {
        return { ok: false, code: "ACCOUNT_INVALID", what: `unknown field "${field}" in accounts_remove input`, next: "Pass only alias." };
      }
    }
    if (!Object.hasOwn(input, "alias")) {
      return { ok: false, code: "ACCOUNT_INVALID", what: "alias is required", next: "Pass the alias of the dynamic account to remove." };
    }
    const alias = input["alias"];
    const aliasIssue = aliasProblem(alias, "alias");
    if (aliasIssue !== void 0 || typeof alias !== "string" || FORBIDDEN_KEYS.has(alias)) {
      return { ok: false, code: "ACCOUNT_INVALID", what: aliasIssue ?? "alias is not valid", next: "Pass a valid dynamic account alias." };
    }
    const staticAliases = new Set(staticAccounts.map((account) => account.alias));
    if (staticAliases.has(alias)) {
      return {
        ok: false,
        code: "ACCOUNT_STATIC",
        what: `account "${alias}" is configured in options.accounts and cannot be removed dynamically`,
        next: "Remove it from plugin configuration (options.accounts) instead."
      };
    }
    const loaded = await loadDynamicAccounts(context.storage, request.manifest, { key, staticAliases });
    if (loaded.unreadable === true || loaded.problems.length > 0) {
      return {
        ok: false,
        code: "ACCOUNT_INVALID",
        what: loaded.problems.join("; "),
        next: "Repair or restore dynamic account storage before removing accounts."
      };
    }
    if (!loaded.records.some((record) => record.alias === alias)) {
      return {
        ok: false,
        code: "ACCOUNT_UNKNOWN",
        what: `this plugin has no dynamic account "${alias}"`,
        next: loaded.records.length === 0 ? "Add a dynamic account first." : `Pass one of: ${loaded.records.map((record) => record.alias).join(", ")}.`
      };
    }
    const nextRecords = loaded.records.filter((record) => record.alias !== alias);
    await context.storage.set(key, nextRecords);
    activeDynamic.delete(alias);
    removed.add(alias);
    liveProfiles = mergeProfiles(staticAccounts, nextRecords);
    const registration = await registerAccounts(context, registerRequest(nextRecords));
    const problems = [...loaded.problems, ...registration.problems];
    await reloadHost(mechanism, problems);
    return {
      ok: true,
      value: {
        alias,
        name: accountName(plugin, alias),
        removed: true,
        problems
      }
    };
  };
  const runList = async () => {
    const plan = accountsOf(request.manifest, request.options ?? {});
    if (!plan.ok || plan.value.mechanism === void 0) return [];
    const { mechanism, plugin, accounts: staticAccounts } = plan.value;
    const staticEntries = staticAccounts.map((account) => ({
      source: "static",
      alias: account.alias,
      name: accountName(plugin, account.alias)
    }));
    if (mechanism === "local") return staticEntries;
    const staticAliases = new Set(staticAccounts.map((account) => account.alias));
    const loaded = await loadDynamicAccounts(context.storage, request.manifest, { key, staticAliases });
    const dynamicEntries = loaded.records.map((record) => ({
      source: "dynamic",
      alias: record.alias,
      name: accountName(plugin, record.alias),
      ...record.label === void 0 ? {} : { label: record.label },
      ...record.ownerId === void 0 ? {} : { ownerId: record.ownerId }
    }));
    return [...staticEntries, ...dynamicEntries];
  };
  const runSync = async () => {
    const plan = accountsOf(request.manifest, request.options ?? {});
    if (!plan.ok) {
      return { mechanism: request.manifest.accounts?.via, accounts: [], problems: plan.problems };
    }
    const { mechanism, accounts: staticAccounts } = plan.value;
    if (mechanism === void 0 || mechanism === "local") {
      liveProfiles = [...staticAccounts];
      return registerAccounts(context, {
        manifest: request.manifest,
        ...request.options === void 0 ? {} : { options: request.options },
        ...request.auth === void 0 ? {} : { auth: request.auth },
        ...request.server === void 0 ? {} : { server: request.server }
      });
    }
    const staticAliases = new Set(staticAccounts.map((account) => account.alias));
    const loaded = await loadDynamicAccounts(context.storage, request.manifest, { key, staticAliases });
    if (loaded.unreadable === true || loaded.problems.length > 0) {
      return {
        mechanism,
        accounts: liveProfiles.map((account) => ({ alias: account.alias, name: accountName(plan.value.plugin, account.alias) })),
        problems: [...loaded.problems]
      };
    }
    const currentDynamic = new Set(loaded.records.map((record) => record.alias));
    for (const previous of activeDynamic) {
      if (!currentDynamic.has(previous) && !staticAliases.has(previous)) removed.add(previous);
    }
    activeDynamic.clear();
    for (const alias of currentDynamic) {
      activeDynamic.add(alias);
      removed.delete(alias);
    }
    liveProfiles = mergeProfiles(staticAccounts, loaded.records);
    const registration = await registerAccounts(context, registerRequest(loaded.records));
    const problems = [...loaded.problems, ...registration.problems];
    await reloadHost(registration.mechanism, problems);
    return {
      mechanism: registration.mechanism,
      accounts: registration.accounts,
      problems
    };
  };
  return {
    add: (input) => enqueue(() => runAdd(input)),
    remove: (input) => enqueue(() => runRemove(input)),
    list: () => enqueue(() => runList()),
    profiles: () => liveProfiles,
    sync: () => enqueue(() => runSync())
  };
}

export {
  localIdentity,
  accountsOf,
  hasAccount,
  disableMcpConfig,
  registerAccounts,
  DYNAMIC_ACCOUNTS_STORAGE_KEY,
  ACCOUNTS_ADD_SCHEMA,
  ACCOUNTS_REMOVE_SCHEMA,
  loadDynamicAccounts,
  createDynamicAccountsManager
};
