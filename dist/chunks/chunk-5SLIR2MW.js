// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.6. Built by scripts/build.mjs; do not edit.
import {
  accessLevel,
  accountsOf,
  aliasesFrom,
  rulesFor,
  serverOf,
  toolAction
} from "./chunk-IP6LDDBV.js";
import {
  findMethod
} from "./chunk-GFRFN3M7.js";

// src/access/fences.ts
var DENY_ALL = { action: "*", resource: "*", effect: "deny" };
var ACCOUNT_PATTERN = /^[^\s*?:\u0000-\u001f\u007f]{1,320}$/;
var WILDCARD = /[*?]/;
function accountProblem(account) {
  if (typeof account !== "string" || !ACCOUNT_PATTERN.test(account)) {
    return "the account must be 1 to 320 characters with no wildcard (* or ?), no colon and no whitespace";
  }
  return void 0;
}
var allow = (action, resource) => ({ action, resource, effect: "allow" });
function namespaceOf(source) {
  return source.id.split(".")[0] ?? source.id;
}
function operationRule(source, operation, account, aliases = [], kind = operation.includes(".") ? "operation" : "tool") {
  if (!aliases.includes(account)) return { ok: false, problems: [`the account alias "${account}" is not one this plugin declares`] };
  const namespace = namespaceOf(source);
  if (kind === "operation") return { ok: true, value: allow(`${namespace}.read`, `${account}:${operation}`) };
  const server = serverOf(namespace, account, aliases);
  if (!server.ok) return { ok: false, problems: server.problems };
  return { ok: true, value: allow(toolAction(server.value, operation), "*") };
}
function fenced(rules) {
  const loose = rules.find((rule) => WILDCARD.test(rule.action) || rule.resource !== "*" && WILDCARD.test(rule.resource));
  if (loose) return { ok: false, problems: [`the rule for ${loose.action} on ${loose.resource} has a wildcard, which would widen the grant`] };
  const seen = /* @__PURE__ */ new Set();
  const unique = rules.filter((rule) => {
    const key = `${rule.action}\0${rule.resource}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { ok: true, value: [DENY_ALL, ...unique] };
}
function methodAction(source) {
  return `${namespaceOf(source)}.${source.method}`;
}
function sessionRules(source, grant, aliases = []) {
  if (grant.source !== source.id) return { ok: false, problems: [`the grant is for ${grant.source}, not ${source.id}`] };
  const problem = accountProblem(grant.account);
  if (problem) return { ok: false, problems: [problem] };
  if (!aliases.includes(grant.account)) return { ok: false, problems: [`the account alias "${grant.account}" is not one this plugin declares`] };
  const method = methodAction(source);
  const operations = source.operations ?? [];
  const checked = operations.map((operation) => operationRule(source, operation, grant.account, aliases));
  const failed = checked.find((rule) => !rule.ok);
  if (failed && !failed.ok) return { ok: false, problems: failed.problems };
  return fenced([allow(method, "*"), ...checked.flatMap((rule) => rule.ok ? [rule.value] : [])]);
}
function actSessionRules(manifest, act, grant, phase, aliases = []) {
  if (grant.action !== act.id) return { ok: false, problems: [`the grant is for ${grant.action}, not ${act.id}`] };
  const problem = accountProblem(grant.account);
  if (problem) return { ok: false, problems: [problem] };
  if (!aliases.includes(grant.account)) return { ok: false, problems: [`the account alias "${grant.account}" is not one this plugin declares`] };
  const method = phase === "preview" ? act.preview : act.commit;
  const declared = findMethod(manifest, method);
  if (declared === void 0) return { ok: false, problems: [`${act.id} names no declared method ${method}`] };
  const action = `${namespaceOf(act)}.${method}`;
  const operations = declared.operations ?? [];
  const checked = operations.map((operation) => operationRule(act, operation, grant.account, aliases));
  const failed = checked.find((rule) => !rule.ok);
  if (failed && !failed.ok) return { ok: false, problems: failed.problems };
  return fenced([allow(action, "*"), ...checked.flatMap((rule) => rule.ok ? [rule.value] : [])]);
}
function detailRules(source, detailId, grant, aliases = []) {
  const detail = source.details?.find((entry) => entry.id === detailId);
  if (detail === void 0) return { ok: false, problems: [`${source.id} declares no detail read ${detailId}`] };
  const rules = sessionRules(source, grant, aliases);
  if (!rules.ok) return rules;
  return fenced([...rules.value.slice(1), allow(`${namespaceOf(source)}.${detail.method}`, "*")]);
}
function probeRules(source, account, identityOperations, probeAction, aliases = []) {
  const problem = accountProblem(account);
  if (problem) return { ok: false, problems: [problem] };
  if (!aliases.includes(account)) return { ok: false, problems: [`the account alias "${account}" is not one this plugin declares`] };
  const method = probeAction ?? methodAction(source);
  const checked = identityOperations.map((operation) => operationRule(source, operation, account, aliases));
  const failed = checked.find((rule) => !rule.ok);
  if (failed && !failed.ok) return { ok: false, problems: failed.problems };
  return fenced([allow(method, "*"), ...checked.flatMap((rule) => rule.ok ? [rule.value] : [])]);
}
function evaluate(rules, action, resource = "*") {
  return rules.findLast((rule) => wildcard(rule.action, action) && wildcard(rule.resource, resource))?.effect ?? "ask";
}
function matches(pattern, value) {
  return wildcard(pattern, value);
}
var wildcard = (pattern, value) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`).test(value);
function grantCovers(grant, request) {
  if (grant.source !== request.source || grant.account !== request.account) return false;
  for (const [key, values] of Object.entries(request.scope ?? {})) {
    const granted = grant.scope?.[key];
    if (!granted || values.some((value) => !granted.includes(value))) return false;
  }
  return true;
}

// src/access/agents.ts
function sameRule(held, rule) {
  return held.action === rule.action && held.resource === rule.resource && held.effect === rule.effect;
}
var EXPLICIT_ACTIONS = ["artifact_publish"];
function hasWildcard(pattern) {
  return pattern.includes("*") || pattern.includes("?");
}
function wildcardIgnoreCase(pattern, value) {
  const collapsed = pattern.replace(/\*+/g, "*");
  const body = collapsed.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${body}$`, "isu").test(value);
}
function matchesAnyPlatform(pattern, value) {
  if (wildcardIgnoreCase(pattern, value)) return true;
  if (pattern.endsWith(" *") && wildcardIgnoreCase(pattern.slice(0, -2), value)) return true;
  return false;
}
function patternsOverlap(left, right) {
  if (left === "*" || right === "*") return true;
  const lw = hasWildcard(left);
  const rw = hasWildcard(right);
  if (!lw && !rw) return left.toLowerCase() === right.toLowerCase() || wildcardIgnoreCase(left, right);
  if (lw && !rw) return matchesAnyPlatform(left, right);
  if (!lw && rw) return matchesAnyPlatform(right, left);
  return true;
}
function isExplicitAction(action) {
  return EXPLICIT_ACTIONS.some((name) => action.toLowerCase() === name || matchesAnyPlatform(action, name));
}
function isRedundantAllow(prior, rule) {
  if (rule.effect !== "allow") return false;
  if (isExplicitAction(rule.action)) return false;
  if (evaluate(prior, rule.action, rule.resource) !== "allow") return false;
  for (const earlier of prior) {
    if (earlier.effect === "allow") continue;
    if (patternsOverlap(earlier.action, rule.action) && patternsOverlap(earlier.resource, rule.resource)) {
      return false;
    }
  }
  return true;
}
function withRules(permissions, additions) {
  const missing = additions.filter((addition) => !permissions.some((held) => sameRule(held, addition)));
  if (missing.length === 0) return [...permissions];
  const base = permissions.findIndex((rule) => rule.action === "*" && rule.resource === "*" && rule.effect === "allow");
  if (base === -1) return [...missing, ...permissions];
  const at = base + 1;
  const prefix = permissions.slice(0, at);
  const suffix = permissions.slice(at);
  const kept = [];
  const keptSoFar = [...prefix];
  for (const rule of missing) {
    if (isRedundantAllow(keptSoFar, rule)) continue;
    kept.push(rule);
    keptSoFar.push(rule);
  }
  return [...prefix, ...kept, ...suffix];
}
var rank = (effect) => effect === "allow" ? 2 : effect === "ask" ? 1 : 0;
var concrete = (action) => action.replaceAll("*", "x").replaceAll("?", "x");
function overridden(agent, rule) {
  const index = agent.permissions.findIndex((held) => sameRule(held, rule));
  const action = concrete(rule.action);
  if (rank(evaluate(agent.permissions, action, rule.resource)) > rank(rule.effect)) return true;
  const own = index === -1 ? agent.permissions : agent.permissions.slice(index + 1);
  for (const later of own) {
    if (rank(later.effect) <= rank(rule.effect)) continue;
    if (later.resource === "*") continue;
    if (matches(later.action, action) || matches(rule.action, concrete(later.action))) return true;
  }
  return false;
}
function unguardedAgents(agents, rules) {
  return agents.filter((agent) => rules.some((rule) => overridden(agent, rule))).map((agent) => agent.id).sort();
}
function aliasesOf(manifest, options) {
  if (manifest.accounts === void 0) return { ok: true, value: ["default"] };
  const plan = accountsOf(manifest, options);
  if (!plan.ok) return plan;
  const aliases = plan.value.accounts.map((account) => account.alias);
  return { ok: true, value: aliases.length === 0 ? aliasesFrom(options) : aliases };
}
async function applyAccess(context, request) {
  const options = request.options ?? {};
  const level = accessLevel(options);
  const aliases = aliasesOf(request.manifest, options);
  const problems = [];
  if (!level.ok) problems.push(...level.problems.map((problem) => `OPTIONS_INVALID: ${problem}. Next step: set access to all, ask-changes or read-only.`));
  if (!aliases.ok) problems.push(...aliases.problems.map((problem) => `OPTIONS_INVALID: ${problem}. Next step: fix the accounts option.`));
  if (!level.ok || !aliases.ok) {
    return { level: "all", aliases: ["default"], rules: [], problems, dispose: async () => {
    } };
  }
  const rules = rulesFor(request.manifest, level.value, aliases.value, request.localMachineMcp);
  let registration;
  try {
    registration = await context.agent.transform((editor) => {
      for (const agent of editor.list()) {
        const updated = withRules(agent.permissions, rules);
        if (updated.length !== agent.permissions.length) editor.update(agent.id, (target) => void (target.permissions = updated));
      }
    });
  } catch (error) {
    problems.push(`UNAVAILABLE: the access rules could not be added to the agents: ${error instanceof Error ? error.message : String(error)}. Next step: check the agent configuration and reload the plugin.`);
  }
  return {
    level: level.value,
    aliases: aliases.value,
    rules,
    problems,
    async dispose() {
      await registration?.dispose().catch(() => void 0);
    }
  };
}

export {
  DENY_ALL,
  ACCOUNT_PATTERN,
  accountProblem,
  namespaceOf,
  operationRule,
  sessionRules,
  actSessionRules,
  detailRules,
  probeRules,
  evaluate,
  grantCovers,
  withRules,
  unguardedAgents,
  applyAccess
};
