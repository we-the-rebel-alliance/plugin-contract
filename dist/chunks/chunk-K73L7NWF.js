// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.5. Built by scripts/build.mjs; do not edit.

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

export {
  DEFAULT_ALIAS,
  ALIAS_PATTERN,
  isAlias,
  aliasProblem,
  generateAccountAlias,
  accountName,
  accountLabel
};
