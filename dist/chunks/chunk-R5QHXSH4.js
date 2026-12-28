// @we-the-rebel-alliance/plugin-contract 0.8.2. Built by scripts/build.mjs; do not edit.
import {
  createEvent,
  createEventLog
} from "./chunk-ZV4TRQE7.js";
import {
  checkManifest,
  findMethod
} from "./chunk-PTYDDJRK.js";
import {
  ALIAS_PATTERN,
  DEFAULT_ALIAS,
  accountLabel,
  accountName,
  aliasProblem,
  generateAccountAlias,
  isAlias
} from "./chunk-7ZOCDK2U.js";
import {
  isTraceparent,
  isTracestate,
  startTraceparent
} from "./chunk-OBEHNZ3C.js";
import {
  TESTED_OPENCODE
} from "./chunk-2M65I7LO.js";
import {
  SECRET_SCAN_LIMIT,
  boundedSecretKinds,
  secretFindings,
  secretKinds
} from "./chunk-QHSR2CBL.js";
import {
  fromJSONSchema
} from "./chunk-RAMM3JUY.js";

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

// src/accounts/dynamic-policy.ts
var DYNAMIC_ACCOUNT_PROFILE_FIELDS = [
  "access",
  "mode",
  "method",
  "auth",
  "environment",
  "region",
  "accountId",
  "clientId",
  "attribution",
  "features",
  "scopes",
  "oauth"
];
var DYNAMIC_OAUTH_FIELDS = ["clientId"];
var ALLOWED_PROFILE_FIELD_SET = new Set(DYNAMIC_ACCOUNT_PROFILE_FIELDS);
var ALLOWED_OAUTH_FIELD_SET = new Set(DYNAMIC_OAUTH_FIELDS);
var ENUM_REQUIRED_FIELDS = /* @__PURE__ */ new Set(["access", "mode", "method", "auth", "environment", "region"]);
var IDENTIFIER_FIELDS = /* @__PURE__ */ new Set(["accountId", "clientId"]);
var ACCESS_RANK = /* @__PURE__ */ new Map([
  ["read", 1],
  ["read-only", 1],
  ["ask-changes", 2],
  ["write", 3],
  ["all", 3]
]);
var FORBIDDEN_SCHEMA_KEYWORDS = [
  "patternProperties",
  "unevaluatedProperties",
  "$ref",
  "$defs",
  "definitions",
  "$dynamicRef",
  "$dynamicAnchor",
  "$recursiveRef",
  "$recursiveAnchor",
  "dependencies",
  "allOf",
  "anyOf",
  "oneOf",
  "if",
  "then",
  "else",
  "dependentSchemas",
  "not"
];
var RESERVED_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
var FORBIDDEN_IDENTIFIER_FORMATS = /* @__PURE__ */ new Set([
  "uri",
  "uri-reference",
  "iri",
  "iri-reference",
  "url",
  "hostname",
  "idn-hostname",
  "ipv4",
  "ipv6",
  "uri-template"
]);
var URL_PATTERN_PROBES = [
  "https://example.invalid/client.json",
  "https://attacker.example/client.json",
  "http://127.0.0.1:8080/client.json",
  "ftp://example.invalid/file",
  "file:///etc/passwd",
  "http:foo",
  "127.0.0.1:8080",
  "[::1]:8080"
];
var CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
var URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
var ENV_TEMPLATE_RE = /\{env:|\$\{/i;
var IDENTIFIER_BAD_RE = /[/\\?#@\s]/;
var BRACKETED_IPV6_RE = /^\[[0-9a-fA-F:.]+(?:%[A-Za-z0-9_.-]+)?\](?::\d{1,5})?$/;
var BARE_IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?$/;
var BARE_IPV6_RE = /^[0-9a-fA-F:.]*:[0-9a-fA-F:.]*:[0-9a-fA-F:.]*$/;
var TRAILING_PORT_RE = /:\d{1,5}$/;
var SCOPE_BAD_RE = /[/\\?#@\s]|^[a-z][a-z0-9+.-]*:\/\//i;
var MAX_IDENTIFIER_LEN = 256;
var MAX_SCOPE_LEN = 256;
var MAX_LIST_ITEMS = 64;
var isPlain = (value) => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};
function staticProfileSchemaOf(manifest) {
  const properties = manifest.options["properties"];
  if (!isPlain(properties)) return void 0;
  const accounts = properties["accounts"];
  if (!isPlain(accounts)) return void 0;
  return accounts["additionalProperties"];
}
function profileSchemaOf(manifest) {
  if (manifest.accounts?.dynamicProfile !== void 0) return manifest.accounts.dynamicProfile;
  return staticProfileSchemaOf(manifest);
}
function profileSchemaPathOf(manifest) {
  return manifest.accounts?.dynamicProfile !== void 0 ? "accounts.dynamicProfile" : "options.properties.accounts.additionalProperties";
}
function schemaStringDefault(manifest, key) {
  const staticSchema = staticProfileSchemaOf(manifest);
  if (isPlain(staticSchema) && isPlain(staticSchema["properties"])) {
    const field = staticSchema["properties"][key];
    if (isPlain(field) && typeof field["default"] === "string") return field["default"];
  }
  const topProps = manifest.options["properties"];
  if (isPlain(topProps)) {
    const topField = topProps[key];
    if (isPlain(topField) && typeof topField["default"] === "string") return topField["default"];
  }
  return void 0;
}
function schemaStringArrayDefault(manifest, key) {
  const staticSchema = staticProfileSchemaOf(manifest);
  if (isPlain(staticSchema) && isPlain(staticSchema["properties"])) {
    const field = staticSchema["properties"][key];
    if (isPlain(field) && Array.isArray(field["default"]) && field["default"].every((item) => typeof item === "string")) {
      return [...field["default"]];
    }
  }
  const topProps = manifest.options["properties"];
  if (isPlain(topProps)) {
    const topField = topProps[key];
    if (isPlain(topField) && Array.isArray(topField["default"]) && topField["default"].every((item) => typeof item === "string")) {
      return [...topField["default"]];
    }
  }
  return void 0;
}
function schemaFeaturesDefault(manifest) {
  const pick = (field) => {
    if (!isPlain(field)) return void 0;
    const def = field["default"];
    if (Array.isArray(def) && def.every((item) => typeof item === "string")) return [...def];
    if (isPlain(def)) {
      const out = {};
      for (const [k, v] of Object.entries(def)) {
        if (RESERVED_KEYS.has(k)) continue;
        if (typeof v === "boolean") out[k] = v;
      }
      return out;
    }
    return void 0;
  };
  const staticSchema = staticProfileSchemaOf(manifest);
  if (isPlain(staticSchema) && isPlain(staticSchema["properties"])) {
    const fromStatic = pick(staticSchema["properties"]["features"]);
    if (fromStatic !== void 0) return fromStatic;
  }
  const topProps = manifest.options["properties"];
  if (isPlain(topProps)) {
    return pick(topProps["features"]);
  }
  return void 0;
}
function isAddressLiteral(value) {
  return BRACKETED_IPV6_RE.test(value) || BARE_IPV4_RE.test(value) || BARE_IPV6_RE.test(value) || TRAILING_PORT_RE.test(value);
}
function identifierProblem(value, where) {
  if (typeof value !== "string") return `${where}: must be a string identifier`;
  if (value.trim().length === 0) return `${where}: must not be empty`;
  if (value.length > MAX_IDENTIFIER_LEN) return `${where}: must be at most ${MAX_IDENTIFIER_LEN} characters`;
  if (CONTROL_CHARS.test(value)) return `${where}: must not contain control characters`;
  if (ENV_TEMPLATE_RE.test(value)) return `${where}: must not reference an environment variable`;
  if (URL_SCHEME_RE.test(value) || value.includes("://") || IDENTIFIER_BAD_RE.test(value) || isAddressLiteral(value)) {
    return `${where}: must be a plain identifier, not a URL, host, path or address`;
  }
  return void 0;
}
function enumValueProblem(value, where) {
  if (typeof value !== "string") return `${where}: must be a string`;
  if (value.trim().length === 0) return `${where}: must not be empty`;
  if (CONTROL_CHARS.test(value)) return `${where}: must not contain control characters`;
  if (ENV_TEMPLATE_RE.test(value)) return `${where}: must not reference an environment variable`;
  if (URL_SCHEME_RE.test(value) || value.includes("://") || value.includes("/") || value.includes("\\")) {
    return `${where}: must be a fixed option name, not a URL or path`;
  }
  return void 0;
}
function scopeValueProblem(value, where) {
  if (typeof value !== "string") return `${where}: must be a string`;
  if (value.trim().length === 0) return `${where}: must not be empty`;
  if (value.length > MAX_SCOPE_LEN) return `${where}: must be at most ${MAX_SCOPE_LEN} characters`;
  if (CONTROL_CHARS.test(value)) return `${where}: must not contain control characters`;
  if (ENV_TEMPLATE_RE.test(value)) return `${where}: must not reference an environment variable`;
  if (SCOPE_BAD_RE.test(value)) return `${where}: must be a plain scope name, not a URL or path`;
  return void 0;
}
function effectiveBaseAccessValues(manifest, context) {
  const fromAccount = context?.baseAccount?.profile?.["access"];
  const fromOptions = context?.options?.["access"];
  const acctStr = typeof fromAccount === "string" ? fromAccount : void 0;
  const optsStr = typeof fromOptions === "string" ? fromOptions : void 0;
  if (acctStr !== void 0 && optsStr !== void 0) {
    if (acctStr === optsStr) return { effective: acctStr, ceiling: [acctStr] };
    const acctRank = ACCESS_RANK.get(acctStr);
    const optsRank = ACCESS_RANK.get(optsStr);
    if (acctRank !== void 0 && optsRank !== void 0) {
      const stricter = acctRank <= optsRank ? acctStr : optsStr;
      return { effective: stricter, ceiling: [stricter] };
    }
    if (optsRank !== void 0) return { effective: optsStr, ceiling: [acctStr, optsStr] };
    if (acctRank !== void 0) return { effective: acctStr, ceiling: [acctStr, optsStr] };
    return { effective: acctStr, ceiling: [acctStr, optsStr] };
  }
  const single = acctStr ?? optsStr ?? schemaStringDefault(manifest, "access");
  return { effective: single, ceiling: single === void 0 ? [] : [single] };
}
function baseRawFeatures(manifest, context) {
  const fromAccount = context?.baseAccount?.profile?.["features"];
  if (fromAccount !== void 0) return fromAccount;
  const fromOptions = context?.options?.["features"];
  if (fromOptions !== void 0) return fromOptions;
  return schemaFeaturesDefault(manifest);
}
function baseEnabledFeatures(manifest, context) {
  const raw = baseRawFeatures(manifest, context);
  if (raw === void 0) return void 0;
  if (Array.isArray(raw)) {
    if (!raw.every((item) => typeof item === "string")) return /* @__PURE__ */ new Set();
    return new Set(raw);
  }
  if (isPlain(raw)) {
    const enabled = /* @__PURE__ */ new Set();
    for (const [key, val] of Object.entries(raw)) {
      if (val === true) enabled.add(key);
    }
    return enabled;
  }
  return /* @__PURE__ */ new Set();
}
function checkForbiddenSchemaKeywords(schema, at, problems) {
  for (const keyword of FORBIDDEN_SCHEMA_KEYWORDS) {
    if (Object.hasOwn(schema, keyword)) {
      problems.push(`${at}.${keyword}: is not allowed on a dynamically added account profile schema`);
    }
  }
}
function baseStringArray(manifest, context, key) {
  const fromAccount = context?.baseAccount?.profile?.[key];
  if (fromAccount !== void 0) {
    return Array.isArray(fromAccount) && fromAccount.every((item) => typeof item === "string") ? fromAccount : [];
  }
  const fromOptions = context?.options?.[key];
  if (fromOptions !== void 0) {
    return Array.isArray(fromOptions) && fromOptions.every((item) => typeof item === "string") ? fromOptions : [];
  }
  return schemaStringArrayDefault(manifest, key);
}
function cloneFeaturesForSchema(raw, fieldSchema) {
  const wantType = isPlain(fieldSchema) ? fieldSchema["type"] : void 0;
  if (Array.isArray(raw)) {
    if (!raw.every((item) => typeof item === "string")) return void 0;
    const items = raw;
    if (wantType === "object") {
      const out = {};
      for (const item of items) {
        if (!RESERVED_KEYS.has(item)) out[item] = true;
      }
      return out;
    }
    return [...items];
  }
  if (isPlain(raw)) {
    if (wantType === "array") {
      return Object.entries(raw).filter(([k, v]) => !RESERVED_KEYS.has(k) && v === true).map(([k]) => k);
    }
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (RESERVED_KEYS.has(k)) continue;
      if (typeof v === "boolean") out[k] = v;
    }
    return out;
  }
  return void 0;
}
function inheritDynamicAccountRights(manifest, profile, context) {
  const schema = profileSchemaOf(manifest);
  const props = isPlain(schema) && isPlain(schema["properties"]) ? schema["properties"] : void 0;
  if (props === void 0) return profile;
  const next = profile === void 0 ? {} : { ...profile };
  let changed = false;
  if (Object.hasOwn(props, "access") && (!Object.hasOwn(next, "access") || next["access"] === void 0)) {
    const { effective } = effectiveBaseAccessValues(manifest, context);
    if (effective !== void 0) {
      next["access"] = effective;
      changed = true;
    }
  }
  if (Object.hasOwn(props, "features") && (!Object.hasOwn(next, "features") || next["features"] === void 0)) {
    const cloned = cloneFeaturesForSchema(baseRawFeatures(manifest, context), props["features"]);
    if (cloned !== void 0) {
      next["features"] = cloned;
      changed = true;
    }
  }
  if (Object.hasOwn(props, "scopes") && (!Object.hasOwn(next, "scopes") || next["scopes"] === void 0)) {
    const baseScopes = baseStringArray(manifest, context, "scopes");
    if (baseScopes !== void 0) {
      next["scopes"] = [...baseScopes];
      changed = true;
    }
  }
  if (profile === void 0) return changed ? next : void 0;
  return changed ? next : profile;
}
function dynamicAccountProfileProblems(manifest, profile, prefix = "profile", context) {
  const problems = [];
  for (const key of Object.keys(profile)) {
    if (!ALLOWED_PROFILE_FIELD_SET.has(key)) {
      problems.push(`${prefix}.${key}: is not allowed on a dynamically added account`);
      continue;
    }
    const value = profile[key];
    if (value === void 0) continue;
    if (key === "oauth") {
      if (!isPlain(value)) {
        problems.push(`${prefix}.oauth: must be a plain object`);
        continue;
      }
      for (const oauthKey of Object.keys(value)) {
        if (!ALLOWED_OAUTH_FIELD_SET.has(oauthKey)) {
          problems.push(`${prefix}.oauth.${oauthKey}: is not allowed on a dynamically added account`);
          continue;
        }
        const oauthValue = value[oauthKey];
        if (oauthValue !== void 0) {
          const issue = identifierProblem(oauthValue, `${prefix}.oauth.${oauthKey}`);
          if (issue !== void 0) problems.push(issue);
        }
      }
      continue;
    }
    if (key === "attribution") {
      if (typeof value !== "boolean") problems.push(`${prefix}.attribution: must be a boolean`);
      continue;
    }
    if (IDENTIFIER_FIELDS.has(key)) {
      const issue = identifierProblem(value, `${prefix}.${key}`);
      if (issue !== void 0) problems.push(issue);
      continue;
    }
    if (ENUM_REQUIRED_FIELDS.has(key)) {
      const issue = enumValueProblem(value, `${prefix}.${key}`);
      if (issue !== void 0) problems.push(issue);
      continue;
    }
    if (key === "features") {
      const allowedFeatures = baseEnabledFeatures(manifest, context);
      if (Array.isArray(value)) {
        if (value.length > MAX_LIST_ITEMS) {
          problems.push(`${prefix}.features: must contain at most ${MAX_LIST_ITEMS} items`);
          continue;
        }
        for (let i = 0; i < value.length; i += 1) {
          const issue = identifierProblem(value[i], `${prefix}.features[${i}]`);
          if (issue !== void 0) problems.push(issue);
        }
        if (allowedFeatures !== void 0) {
          for (const item of value) {
            if (typeof item === "string" && !allowedFeatures.has(item)) {
              problems.push(`${prefix}.features: "${item}" exceeds the features allowed on the first account`);
            }
          }
        }
      } else if (isPlain(value)) {
        const entries = Object.entries(value);
        if (entries.length > MAX_LIST_ITEMS) {
          problems.push(`${prefix}.features: must contain at most ${MAX_LIST_ITEMS} entries`);
          continue;
        }
        for (const [featureKey, featureVal] of entries) {
          if (RESERVED_KEYS.has(featureKey)) {
            problems.push(`${prefix}.features.${featureKey}: is a reserved key`);
            continue;
          }
          const keyIssue = identifierProblem(featureKey, `${prefix}.features.${featureKey}`);
          if (keyIssue !== void 0) {
            problems.push(keyIssue);
            continue;
          }
          if (typeof featureVal !== "boolean") {
            problems.push(`${prefix}.features.${featureKey}: must be a boolean`);
            continue;
          }
          if (featureVal && allowedFeatures !== void 0 && !allowedFeatures.has(featureKey)) {
            problems.push(`${prefix}.features.${featureKey}: exceeds the features allowed on the first account`);
          }
        }
      } else {
        problems.push(`${prefix}.features: must be an array of feature names or a map of booleans`);
      }
      continue;
    }
    if (key === "scopes") {
      if (!Array.isArray(value)) {
        problems.push(`${prefix}.scopes: must be an array of scope names`);
        continue;
      }
      if (value.length > MAX_LIST_ITEMS) {
        problems.push(`${prefix}.scopes: must contain at most ${MAX_LIST_ITEMS} items`);
        continue;
      }
      for (let i = 0; i < value.length; i += 1) {
        const issue = scopeValueProblem(value[i], `${prefix}.scopes[${i}]`);
        if (issue !== void 0) problems.push(issue);
      }
      const baseScopes = baseStringArray(manifest, context, "scopes");
      if (baseScopes !== void 0) {
        const allowed = new Set(baseScopes);
        for (const item of value) {
          if (typeof item === "string" && !allowed.has(item)) {
            problems.push(`${prefix}.scopes: "${item}" exceeds the scopes allowed on the first account`);
          }
        }
      }
    }
  }
  const requestedAccess = profile["access"];
  if (typeof requestedAccess === "string") {
    const { ceiling } = effectiveBaseAccessValues(manifest, context);
    for (const baseAccess of ceiling) {
      const requestedRank = ACCESS_RANK.get(requestedAccess);
      const baseRank = ACCESS_RANK.get(baseAccess);
      if (requestedRank !== void 0 && baseRank !== void 0) {
        if (requestedRank > baseRank) {
          problems.push(`${prefix}.access: "${requestedAccess}" exceeds the rights of the first account ("${baseAccess}")`);
          break;
        }
      } else if (requestedAccess !== baseAccess) {
        problems.push(`${prefix}.access: "${requestedAccess}" exceeds the rights of the first account ("${baseAccess}")`);
        break;
      }
    }
  }
  return problems;
}
function dynamicAccountProfileSchemaProblems(manifest) {
  if (!Object.hasOwn(manifest.methods, "accounts_add")) return [];
  const schemaPath = profileSchemaPathOf(manifest);
  const schema = profileSchemaOf(manifest);
  if (schema === false) return [];
  if (schema === void 0) {
    return [`${schemaPath}: must declare a closed object schema with additionalProperties: false`];
  }
  if (!isPlain(schema)) {
    return [`${schemaPath}: must be a closed object schema with additionalProperties: false`];
  }
  const problems = [];
  if (schema["type"] !== void 0 && schema["type"] !== "object") {
    problems.push(`${schemaPath}.type: must be "object"`);
  }
  if (schema["additionalProperties"] !== false) {
    problems.push(`${schemaPath}.additionalProperties: must be false`);
  }
  checkForbiddenSchemaKeywords(schema, schemaPath, problems);
  const props = schema["properties"];
  if (props !== void 0 && !isPlain(props)) {
    problems.push(`${schemaPath}.properties: must be an object`);
    return problems;
  }
  const properties = props ?? {};
  for (const [key, fieldSchema] of Object.entries(properties)) {
    const at = `${schemaPath}.properties.${key}`;
    if (!ALLOWED_PROFILE_FIELD_SET.has(key)) {
      problems.push(`${at}: is not allowed on a dynamically added account profile`);
      continue;
    }
    if (!isPlain(fieldSchema)) {
      problems.push(`${at}: must be a JSON Schema object`);
      continue;
    }
    checkForbiddenSchemaKeywords(fieldSchema, at, problems);
    if (key === "oauth") {
      if (fieldSchema["type"] !== "object") {
        problems.push(`${at}.type: must be "object"`);
      }
      if (fieldSchema["additionalProperties"] !== false) {
        problems.push(`${at}.additionalProperties: must be false`);
      }
      const oauthProps = fieldSchema["properties"];
      if (oauthProps !== void 0 && !isPlain(oauthProps)) {
        problems.push(`${at}.properties: must be an object`);
        continue;
      }
      for (const [oauthKey, oauthField] of Object.entries(oauthProps ?? {})) {
        const oauthAt = `${at}.properties.${oauthKey}`;
        if (!ALLOWED_OAUTH_FIELD_SET.has(oauthKey)) {
          problems.push(`${oauthAt}: is not allowed on a dynamically added account profile`);
          continue;
        }
        if (isPlain(oauthField)) checkForbiddenSchemaKeywords(oauthField, oauthAt, problems);
        checkIdentifierSchema(oauthField, oauthAt, true, problems);
      }
      continue;
    }
    if (ENUM_REQUIRED_FIELDS.has(key)) {
      if (fieldSchema["type"] !== "string") {
        problems.push(`${at}.type: must be "string"`);
      }
      const hasEnum = Object.hasOwn(fieldSchema, "enum");
      const hasConst = Object.hasOwn(fieldSchema, "const");
      const enumValues = fieldSchema["enum"];
      const constValue = fieldSchema["const"];
      const validEnum = Array.isArray(enumValues) && enumValues.length > 0 && enumValues.every((item) => typeof item === "string");
      const validConst = typeof constValue === "string";
      if (hasEnum && hasConst) {
        if (!validEnum || !validConst || !enumValues.every((item) => item === constValue)) {
          problems.push(`${at}: enum and const conflict on a dynamically added account profile`);
        }
      }
      if (validEnum) {
        for (const item of enumValues) {
          const issue = enumValueProblem(item, `${at}.enum`);
          if (issue !== void 0) problems.push(issue);
        }
      } else if (validConst) {
        const issue = enumValueProblem(constValue, `${at}.const`);
        if (issue !== void 0) problems.push(issue);
      } else {
        problems.push(`${at}: must declare a fixed string enum or const`);
      }
      if (Object.hasOwn(fieldSchema, "default")) {
        const def = fieldSchema["default"];
        if (typeof def !== "string") {
          problems.push(`${at}.default: must be a string`);
        } else if (validEnum && !enumValues.includes(def)) {
          problems.push(`${at}.default: must be one of the declared enum values`);
        } else if (validConst && def !== constValue) {
          problems.push(`${at}.default: must match the declared const value`);
        } else if (key === "access" && manifest.accounts?.dynamicProfile !== void 0) {
          const staticDef = schemaStringDefault(manifest, "access");
          const defRank = ACCESS_RANK.get(def);
          const staticRank = staticDef === void 0 ? void 0 : ACCESS_RANK.get(staticDef);
          if (staticDef !== void 0 && (defRank !== void 0 && staticRank !== void 0 && defRank > staticRank || (defRank === void 0 || staticRank === void 0) && def !== staticDef)) {
            problems.push(`${at}.default: "${def}" exceeds the static default "${staticDef}"`);
          }
        }
      }
      continue;
    }
    if (key === "clientId") {
      checkIdentifierSchema(fieldSchema, at, true, problems);
      continue;
    }
    if (key === "accountId") {
      checkIdentifierSchema(fieldSchema, at, false, problems);
      continue;
    }
    if (key === "attribution") {
      if (fieldSchema["type"] !== "boolean") problems.push(`${at}.type: must be "boolean"`);
      continue;
    }
    if (key === "features") {
      if (fieldSchema["type"] === "array") {
        const items = fieldSchema["items"];
        if (!isPlain(items) || items["type"] !== "string") {
          problems.push(`${at}.items: must declare string items`);
        } else {
          checkForbiddenSchemaKeywords(items, `${at}.items`, problems);
          if (Array.isArray(items["enum"])) {
            for (const item of items["enum"]) {
              const issue = identifierProblem(item, `${at}.items.enum`);
              if (issue !== void 0) problems.push(issue);
            }
          }
        }
        if (Object.hasOwn(fieldSchema, "default")) {
          const def = fieldSchema["default"];
          if (!Array.isArray(def)) {
            problems.push(`${at}.default: must be an array of feature names`);
          } else {
            for (let i = 0; i < def.length; i += 1) {
              const issue = identifierProblem(def[i], `${at}.default[${i}]`);
              if (issue !== void 0) problems.push(issue);
            }
          }
        }
      } else if (fieldSchema["type"] === "object") {
        if (fieldSchema["additionalProperties"] !== false) {
          problems.push(`${at}.additionalProperties: must be false`);
        }
        const fProps = fieldSchema["properties"];
        if (isPlain(fProps)) {
          for (const [fKey, fSchema] of Object.entries(fProps)) {
            const fAt = `${at}.properties.${fKey}`;
            if (RESERVED_KEYS.has(fKey)) {
              problems.push(`${fAt}: is a reserved key`);
              continue;
            }
            const keyIssue = identifierProblem(fKey, fAt);
            if (keyIssue !== void 0) problems.push(keyIssue);
            if (!isPlain(fSchema) || fSchema["type"] !== "boolean") {
              problems.push(`${fAt}: must have type "boolean"`);
            } else {
              checkForbiddenSchemaKeywords(fSchema, fAt, problems);
            }
          }
        }
        if (Object.hasOwn(fieldSchema, "default")) {
          const def = fieldSchema["default"];
          if (!isPlain(def)) {
            problems.push(`${at}.default: must be a plain object of booleans`);
          } else {
            for (const [fKey, fVal] of Object.entries(def)) {
              if (RESERVED_KEYS.has(fKey)) {
                problems.push(`${at}.default.${fKey}: is a reserved key`);
              } else {
                const keyIssue = identifierProblem(fKey, `${at}.default.${fKey}`);
                if (keyIssue !== void 0) problems.push(keyIssue);
              }
              if (typeof fVal !== "boolean") {
                problems.push(`${at}.default.${fKey}: must be a boolean`);
              }
            }
          }
        }
      } else {
        problems.push(`${at}: must be an array of strings or a closed object of booleans`);
      }
      continue;
    }
    if (key === "scopes") {
      const items = fieldSchema["items"];
      if (fieldSchema["type"] !== "array" || !isPlain(items) || items["type"] !== "string") {
        problems.push(`${at}: must be an array of strings`);
      } else {
        checkForbiddenSchemaKeywords(items, `${at}.items`, problems);
        if (Array.isArray(items["enum"])) {
          for (const item of items["enum"]) {
            const issue = scopeValueProblem(item, `${at}.items.enum`);
            if (issue !== void 0) problems.push(issue);
          }
        }
      }
      if (Object.hasOwn(fieldSchema, "default")) {
        const def = fieldSchema["default"];
        if (!Array.isArray(def)) {
          problems.push(`${at}.default: must be an array of scope names`);
        } else {
          for (let i = 0; i < def.length; i += 1) {
            const issue = scopeValueProblem(def[i], `${at}.default[${i}]`);
            if (issue !== void 0) problems.push(issue);
          }
        }
      }
    }
  }
  return problems;
}
function checkIdentifierSchema(fieldSchema, at, requireUrlRejectingPattern, problems) {
  if (!isPlain(fieldSchema)) {
    problems.push(`${at}: must be a JSON Schema object`);
    return;
  }
  if (fieldSchema["type"] !== "string") {
    problems.push(`${at}.type: must be "string"`);
  }
  const format = fieldSchema["format"];
  if (typeof format === "string" && FORBIDDEN_IDENTIFIER_FORMATS.has(format)) {
    problems.push(`${at}.format: "${format}" is not allowed on a dynamically added account profile`);
  }
  const pattern = fieldSchema["pattern"];
  if (pattern !== void 0 && typeof pattern !== "string") {
    problems.push(`${at}.pattern: must be a string regular expression`);
  } else if (typeof pattern === "string") {
    try {
      const re = new RegExp(pattern);
      const allowsLiteralScheme = pattern.includes("://") && !pattern.startsWith("^(?!");
      if (allowsLiteralScheme || URL_PATTERN_PROBES.some((probe) => re.test(probe))) {
        problems.push(`${at}.pattern: must not match URLs or addresses`);
      }
    } catch {
      problems.push(`${at}.pattern: is not a valid regular expression`);
    }
  } else if (requireUrlRejectingPattern) {
    problems.push(`${at}.pattern: must constrain the identifier so URLs are rejected`);
  }
}
var DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA = {
  type: "object",
  properties: {
    access: { type: "string", enum: ["read", "read-only", "ask-changes", "write", "all"] },
    mode: { type: "string", minLength: 1, maxLength: 64 },
    method: { type: "string", minLength: 1, maxLength: 64 },
    auth: { type: "string", minLength: 1, maxLength: 64 },
    environment: { type: "string", minLength: 1, maxLength: 64 },
    region: { type: "string", minLength: 1, maxLength: 64 },
    accountId: { type: "string", minLength: 1, maxLength: MAX_IDENTIFIER_LEN },
    clientId: { type: "string", minLength: 1, maxLength: MAX_IDENTIFIER_LEN },
    attribution: { type: "boolean" },
    features: {
      oneOf: [
        { type: "array", maxItems: MAX_LIST_ITEMS, items: { type: "string", minLength: 1, maxLength: MAX_IDENTIFIER_LEN } },
        { type: "object", maxProperties: MAX_LIST_ITEMS, additionalProperties: { type: "boolean" } }
      ]
    },
    scopes: { type: "array", maxItems: MAX_LIST_ITEMS, items: { type: "string", minLength: 1, maxLength: MAX_SCOPE_LEN } },
    oauth: {
      type: "object",
      properties: {
        clientId: { type: "string", minLength: 1, maxLength: MAX_IDENTIFIER_LEN }
      },
      additionalProperties: false
    }
  },
  additionalProperties: false
};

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
  const schema = manifest.accounts?.dynamicProfile ?? profileSchema(manifest);
  return profileProblems(schema, profile, alias, prefix);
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
      ...DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA,
      description: "Optional account profile matching the contract's closed allow-list and the manifest's profile schema."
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
var CONTROL_CHARS2 = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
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
  if (CONTROL_CHARS2.test(value) || hasLoneSurrogate(value)) return `${where} must be a single line of valid text with no control characters`;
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
    const policyContext = {
      ...options.baseAccount === void 0 ? {} : { baseAccount: options.baseAccount },
      ...options.options === void 0 ? {} : { options: options.options }
    };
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
      const policyIssues = dynamicAccountProfileProblems(manifest, rawProfile, `${where}.profile`, policyContext);
      if (policyIssues.length > 0) {
        problems.push(...policyIssues);
        continue;
      }
      const inherited = inheritDynamicAccountRights(manifest, rawProfile, policyContext) ?? rawProfile;
      const profileIssues = validateAccountProfile(manifest, inherited, alias, `${where}.profile`);
      if (profileIssues.length > 0) {
        problems.push(...profileIssues);
        continue;
      }
      profile = clonePlainJson(inherited);
    } else {
      const inherited = inheritDynamicAccountRights(manifest, void 0, policyContext);
      if (inherited !== void 0) {
        const profileIssues = validateAccountProfile(manifest, inherited, alias, `${where}.profile`);
        if (profileIssues.length > 0) {
          problems.push(...profileIssues);
          continue;
        }
        profile = clonePlainJson(inherited);
      }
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
  let syncedOnce = false;
  let queue = Promise.resolve();
  const enqueue = (task) => {
    const next = queue.then(task, task);
    queue = next.then(
      () => void 0,
      () => void 0
    );
    return next;
  };
  const registerRequest = (records, removedSet = removed) => ({
    manifest: request.manifest,
    ...request.options === void 0 ? {} : { options: request.options },
    ...request.auth === void 0 ? {} : { auth: request.auth },
    ...request.server === void 0 ? {} : { server: request.server },
    dynamic: toProfiles(records),
    ...removedSet.size === 0 ? {} : { removed: [...removedSet] }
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
    const baseAccount = staticAccounts[0];
    const loaded = await loadDynamicAccounts(context.storage, request.manifest, {
      key,
      staticAliases,
      ...baseAccount === void 0 ? {} : { baseAccount },
      ...request.options === void 0 ? {} : { options: request.options }
    });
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
    const policyContext = {
      ...baseAccount === void 0 ? {} : { baseAccount },
      ...request.options === void 0 ? {} : { options: request.options }
    };
    let profile;
    if (Object.hasOwn(raw, "profile") && raw["profile"] !== void 0) {
      const rawProfile = raw["profile"];
      if (!isPlainObject(rawProfile)) {
        return { ok: false, code: "ACCOUNT_INVALID", what: "profile must be an object", next: "Pass a profile matching the manifest's profile schema." };
      }
      if (hasForbiddenKey(rawProfile)) {
        return { ok: false, code: "ACCOUNT_INVALID", what: "profile contains a reserved prototype key", next: "Remove reserved keys and try again." };
      }
      const policyIssues = dynamicAccountProfileProblems(request.manifest, rawProfile, `accounts.${alias}.profile`, policyContext);
      if (policyIssues.length > 0) {
        return {
          ok: false,
          code: "ACCOUNT_INVALID",
          what: policyIssues.join("; "),
          next: "Keep addresses, hosts, paths, commands and environment variables in host settings; pass only allowed profile fields."
        };
      }
      const inherited = inheritDynamicAccountRights(request.manifest, rawProfile, policyContext) ?? rawProfile;
      const profileIssues = validateAccountProfile(request.manifest, inherited, alias, `accounts.${alias}.profile`);
      if (profileIssues.length > 0) {
        return { ok: false, code: "ACCOUNT_INVALID", what: profileIssues.join("; "), next: "Fix the profile to match the manifest's profile schema." };
      }
      profile = clonePlainJson(inherited);
    } else {
      const inherited = inheritDynamicAccountRights(request.manifest, void 0, policyContext);
      if (inherited !== void 0) {
        const profileIssues = validateAccountProfile(request.manifest, inherited, alias, `accounts.${alias}.profile`);
        if (profileIssues.length > 0) {
          return { ok: false, code: "ACCOUNT_INVALID", what: profileIssues.join("; "), next: "Fix the profile to match the manifest's profile schema." };
        }
        profile = clonePlainJson(inherited);
      }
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
    const nextRemoved = new Set(removed);
    nextRemoved.delete(alias);
    const registration = await registerAccounts(context, registerRequest(nextRecords, nextRemoved));
    removed.delete(alias);
    activeDynamic.add(alias);
    liveProfiles = mergeProfiles(staticAccounts, nextRecords);
    syncedOnce = true;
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
    const baseAccount = staticAccounts[0];
    const loaded = await loadDynamicAccounts(context.storage, request.manifest, {
      key,
      staticAliases,
      ...baseAccount === void 0 ? {} : { baseAccount },
      ...request.options === void 0 ? {} : { options: request.options }
    });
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
    const nextRemoved = new Set(removed);
    nextRemoved.add(alias);
    const registration = await registerAccounts(context, registerRequest(nextRecords, nextRemoved));
    activeDynamic.delete(alias);
    removed.add(alias);
    liveProfiles = mergeProfiles(staticAccounts, nextRecords);
    syncedOnce = true;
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
    const baseAccount = staticAccounts[0];
    const loaded = await loadDynamicAccounts(context.storage, request.manifest, {
      key,
      staticAliases,
      ...baseAccount === void 0 ? {} : { baseAccount },
      ...request.options === void 0 ? {} : { options: request.options }
    });
    if ((loaded.unreadable === true || loaded.problems.length > 0) && (syncedOnce || activeDynamic.size > 0)) {
      const preserved = liveProfiles.filter((account) => !staticAliases.has(account.alias)).map((account) => ({
        source: "dynamic",
        alias: account.alias,
        name: accountName(plugin, account.alias)
      }));
      return [...staticEntries, ...preserved];
    }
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
    const baseAccount = staticAccounts[0];
    const loaded = await loadDynamicAccounts(context.storage, request.manifest, {
      key,
      staticAliases,
      ...baseAccount === void 0 ? {} : { baseAccount },
      ...request.options === void 0 ? {} : { options: request.options }
    });
    if ((loaded.unreadable === true || loaded.problems.length > 0) && (syncedOnce || activeDynamic.size > 0)) {
      return {
        mechanism,
        accounts: liveProfiles.map((account) => ({ alias: account.alias, name: accountName(plan.value.plugin, account.alias) })),
        problems: [...loaded.problems]
      };
    }
    const nextActive = new Set(activeDynamic);
    const nextRemoved = new Set(removed);
    if (loaded.unreadable !== true) {
      const currentDynamic = new Set(loaded.records.map((record) => record.alias));
      for (const previous of nextActive) {
        if (!currentDynamic.has(previous) && !staticAliases.has(previous)) nextRemoved.add(previous);
      }
      nextActive.clear();
      for (const alias of currentDynamic) {
        nextActive.add(alias);
        nextRemoved.delete(alias);
      }
    }
    const effectiveRecords = loaded.unreadable === true ? [] : loaded.records;
    const registration = await registerAccounts(context, registerRequest(effectiveRecords, nextRemoved));
    activeDynamic.clear();
    for (const alias of nextActive) activeDynamic.add(alias);
    removed.clear();
    for (const alias of nextRemoved) removed.add(alias);
    liveProfiles = mergeProfiles(staticAccounts, effectiveRecords);
    syncedOnce = true;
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
function statusDisabledSources(disabled) {
  if (disabled === void 0 || disabled.length === 0) return void 0;
  const seen = /* @__PURE__ */ new Set();
  for (const item of disabled) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (trimmed.length === 0 || trimmed.length > IDENTITY_MAX) continue;
    if (/[\u0000-\u001f\u007f]/.test(trimmed)) continue;
    seen.add(trimmed);
  }
  return seen.size === 0 ? void 0 : [...seen];
}
function accountStatus(alias, signal) {
  if (signal === void 0) return { alias, state: "needs_sign_in", reason: "Not signed in yet." };
  const disabledSources = statusDisabledSources(signal.disabledSources);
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
    ...signal.shortfalls === void 0 || signal.shortfalls.length === 0 ? {} : { shortfalls: signal.shortfalls.map(statusShortfall) },
    ...disabledSources === void 0 ? {} : { disabledSources }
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
  const errorAccount = input.accounts.find((account) => account.state === "error");
  const hasError = problems.length > 0 || errorAccount !== void 0;
  const hostStatus = hostTestStatus({ app: { version: input.hostVersion } }, input.manifest);
  const errorNext = problems.length > 0 ? redactReason(problems[0]) : errorAccount === void 0 ? null : errorAccount.reason !== void 0 ? redactReason(errorAccount.reason) : redactReason(`Account "${errorAccount.alias}" reported an error.`);
  return {
    name: input.manifest.plugin.name,
    version: input.version,
    host: {
      version: input.hostVersion,
      range: input.manifest.plugin.host.opencode,
      tested: [...input.manifest.plugin.host.tested],
      ...hostStatus.note === void 0 ? {} : { note: hostStatus.note }
    },
    state: hasError ? "error" : needsSignIn ? "needs_sign_in" : "ready",
    accounts: [...input.accounts],
    unguardedAgents: unguarded.ok ? [...unguarded.agents] : [],
    nextStep: hasError ? errorNext : needsSignIn ? signInNext(input.manifest, input.accounts) : null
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
          },
          disabledSources: {
            type: "array",
            minItems: 1,
            uniqueItems: true,
            items: { type: "string", minLength: 1, maxLength: IDENTITY_MAX }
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

// src/accounts/oauth.ts
var OAUTH_CLIENT_OPTIONS_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  properties: {
    clientId: {
      type: "string",
      minLength: 1,
      format: "uri",
      description: "HTTPS Client ID Metadata Document URL (<app>/oauth/client.json). Omit for dynamic registration."
    },
    redirectUri: {
      type: "string",
      minLength: 1,
      format: "uri",
      description: "HTTPS redirect URI (<app>/connected) with no explicit port."
    }
  },
  required: ["redirectUri"]
});
var ALLOWED_KEYS = /* @__PURE__ */ new Set(["clientId", "redirectUri"]);
var FORBIDDEN_SECRET_KEYS = /* @__PURE__ */ new Set(["clientSecret", "client_secret"]);
var FORBIDDEN_PORT_KEYS = /* @__PURE__ */ new Set(["callbackPort", "callback_port", "port"]);
var EXPLICIT_PORT = /^https:\/\/(?:\[[^\]]+\]|[^/?#:]+):(\d*)(?:[/?#]|$)/i;
var CONTROL_OR_SPACE = /[\u0000-\u0020\u007f-\u009f]/;
var LOOPBACK_HOSTS = /* @__PURE__ */ new Set(["127.0.0.1", "[::1]", "::1", "localhost"]);
function isPlainObject2(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function validateHttpsUrl(raw, field, options) {
  if (raw.length === 0 || raw.trim() !== raw) return `${field}: must be a non-empty HTTPS URL without surrounding spaces`;
  if (CONTROL_OR_SPACE.test(raw)) return `${field}: must not contain whitespace or control characters`;
  if (raw.includes("\\")) return `${field}: must not contain backslashes`;
  if (raw.includes("@")) return `${field}: must not include userinfo credentials`;
  if (raw.includes("?")) return `${field}: must not include a query string`;
  if (raw.includes("#")) return `${field}: must not include a fragment`;
  if (!/^https:\/\/[^/]/i.test(raw)) return `${field}: must use https:// followed by a host`;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return `${field}: must be a valid HTTPS URL`;
  }
  if (parsed.protocol !== "https:") return `${field}: must use https://`;
  if (parsed.username !== "" || parsed.password !== "") return `${field}: must not include userinfo credentials`;
  if (parsed.search !== "") return `${field}: must not include a query string`;
  if (parsed.hash !== "") return `${field}: must not include a fragment`;
  if (parsed.hostname === "") return `${field}: must include a host`;
  const portMatch = EXPLICIT_PORT.exec(raw);
  const hasExplicitPort = parsed.port !== "" || portMatch !== null;
  if (options.forbidPort && hasExplicitPort) {
    return `${field}: must not include an explicit port`;
  }
  if (!options.forbidPort && portMatch !== null && portMatch[1] === "") {
    return `${field}: must not include an empty port`;
  }
  if (!options.forbidPort && hasExplicitPort && !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return `${field}: explicit ports are only allowed on loopback hosts`;
  }
  return void 0;
}
function oauthClientOptions(options) {
  if (options === void 0 || !Object.hasOwn(options, "oauth") || options["oauth"] === void 0) {
    return { ok: true, value: void 0 };
  }
  const raw = options["oauth"];
  if (!isPlainObject2(raw)) {
    return { ok: false, problems: ["options.oauth: must be an object with redirectUri and optional clientId"] };
  }
  const problems = [];
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_SECRET_KEYS.has(key)) {
      problems.push(`options.oauth.${key}: client secrets are not supported here; omit client_secret completely for public CIMD clients`);
    } else if (FORBIDDEN_PORT_KEYS.has(key)) {
      problems.push(`options.oauth.${key}: fixed callback ports are not supported; use an HTTPS redirectUri without a port`);
    } else if (!ALLOWED_KEYS.has(key)) {
      problems.push(`options.oauth.${key}: is not a supported OAuth client option`);
    }
  }
  const redirectRaw = raw["redirectUri"];
  const clientIdRaw = raw["clientId"];
  if (typeof redirectRaw !== "string") {
    problems.push("options.oauth.redirectUri: is required and must be an HTTPS URL without a port");
  } else {
    const problem = validateHttpsUrl(redirectRaw, "options.oauth.redirectUri", { forbidPort: true });
    if (problem !== void 0) problems.push(problem);
  }
  if (clientIdRaw !== void 0) {
    if (typeof clientIdRaw !== "string") {
      problems.push("options.oauth.clientId: must be an HTTPS Client ID Metadata Document URL");
    } else {
      const problem = validateHttpsUrl(clientIdRaw, "options.oauth.clientId", { forbidPort: false });
      if (problem !== void 0) problems.push(problem);
    }
  }
  if (problems.length > 0) return { ok: false, problems };
  const redirectUri = redirectRaw;
  const value = clientIdRaw === void 0 ? { redirectUri } : { clientId: clientIdRaw, redirectUri };
  return { ok: true, value };
}
function openCodeOAuthConfig(oauth) {
  const checked = oauthClientOptions({ oauth });
  if (!checked.ok || checked.value === void 0) {
    throw new Error(`OPTIONS_INVALID: ${checked.ok ? "options.oauth is required" : checked.problems.join("; ")}. Next step: fix options.oauth in the plugin configuration.`);
  }
  return checked.value.clientId === void 0 ? { redirect_uri: checked.value.redirectUri } : { client_id: checked.value.clientId, redirect_uri: checked.value.redirectUri };
}
var DEFAULT_DCR_TIMEOUT_MS = 1e4;
var MAX_DCR_RESPONSE_BYTES = 1048576;
var UTF8_ENCODER = new TextEncoder();
async function readResponseTextBounded(res, label, next) {
  if (res.body === null) {
    const text2 = await res.text();
    if (UTF8_ENCODER.encode(text2).byteLength > MAX_DCR_RESPONSE_BYTES) {
      throw new Error(`UNAVAILABLE: ${label} response exceeded ${MAX_DCR_RESPONSE_BYTES} bytes. Next step: ${next}`);
    }
    return text2;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    for (; ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_DCR_RESPONSE_BYTES) {
        await reader.cancel().catch(() => {
        });
        throw new Error(`UNAVAILABLE: ${label} response exceeded ${MAX_DCR_RESPONSE_BYTES} bytes. Next step: ${next}`);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}
async function readJsonResponse(res, label, next) {
  const text = await readResponseTextBounded(res, label, next);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`UNAVAILABLE: ${label} response was not valid JSON. Next step: ${next}`);
  }
}
function combineTimeoutSignal(signal) {
  const timeout = AbortSignal.timeout(DEFAULT_DCR_TIMEOUT_MS);
  return signal === void 0 ? timeout : AbortSignal.any([signal, timeout]);
}
function optionalHttpsField(raw, field) {
  const value = raw[field];
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  if (trimmed.length === 0) return void 0;
  if (validateHttpsUrl(trimmed, field, { forbidPort: false }) !== void 0) return void 0;
  return trimmed;
}
function optionalNonEmptyString(raw, field) {
  const value = raw[field];
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed.length === 0 ? void 0 : trimmed;
}
function matchesStoredRegistration(raw, expected) {
  if (!isPlainObject2(raw)) return false;
  return typeof raw["clientId"] === "string" && raw["clientId"].trim().length > 0 && raw["registrationEndpoint"] === expected.registrationEndpoint && raw["clientMetadataUrl"] === expected.clientMetadataUrl && raw["redirectUri"] === expected.redirectUri;
}
async function registerOAuthClientFromMetadata(request) {
  const checked = oauthClientOptions({ oauth: request.oauth });
  if (!checked.ok || checked.value === void 0) {
    throw new Error(`OPTIONS_INVALID: ${checked.ok ? "options.oauth is required" : checked.problems.join("; ")}. Next step: fix options.oauth in the plugin configuration.`);
  }
  const clientMetadataUrl = checked.value.clientId;
  if (clientMetadataUrl === void 0) {
    throw new Error("OPTIONS_INVALID: options.oauth.clientId is required to register a public client from its metadata document. Next step: configure options.oauth.clientId as an HTTPS URL.");
  }
  const regProblem = validateHttpsUrl(request.registrationEndpoint, "registrationEndpoint", { forbidPort: false });
  if (regProblem !== void 0) {
    throw new Error(`OPTIONS_INVALID: ${regProblem}. Next step: pass the service's HTTPS RFC 7591 registration_endpoint.`);
  }
  const redirectUri = checked.value.redirectUri;
  const key = request.storageKey ?? `oauth.dcr.v1:${request.registrationEndpoint}`;
  const existing = await request.storage.get(key);
  if (matchesStoredRegistration(existing, { registrationEndpoint: request.registrationEndpoint, clientMetadataUrl, redirectUri })) {
    return { client_id: existing.clientId.trim(), redirect_uri: redirectUri };
  }
  const fetchImpl = request.fetch ?? globalThis.fetch;
  const metaRes = await fetchImpl(clientMetadataUrl, {
    headers: { accept: "application/json" },
    redirect: "error",
    signal: combineTimeoutSignal(request.signal)
  });
  if (!metaRes.ok) {
    throw new Error(`UNAVAILABLE: could not fetch OAuth client metadata document (HTTP ${metaRes.status}). Next step: verify options.oauth.clientId is reachable and returns JSON.`);
  }
  const metaBody = await readJsonResponse(
    metaRes,
    "OAuth client metadata document",
    "verify options.oauth.clientId returns valid JSON."
  );
  if (!isPlainObject2(metaBody)) {
    throw new Error("INPUT_INVALID: OAuth client metadata document must be a JSON object. Next step: return a valid metadata document from options.oauth.clientId.");
  }
  const clientName = optionalNonEmptyString(metaBody, "client_name");
  const logoUri = optionalHttpsField(metaBody, "logo_uri");
  const clientUri = optionalHttpsField(metaBody, "client_uri");
  if (clientName === void 0 && logoUri === void 0 && clientUri === void 0) {
    throw new Error("INPUT_INVALID: OAuth client metadata document must include at least one of client_name, logo_uri, or client_uri. Next step: publish client metadata in options.oauth.clientId.");
  }
  const registrationBody = {
    ...clientName === void 0 ? {} : { client_name: clientName },
    ...logoUri === void 0 ? {} : { logo_uri: logoUri },
    ...clientUri === void 0 ? {} : { client_uri: clientUri },
    redirect_uris: [redirectUri],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none"
  };
  const regRes = await fetchImpl(request.registrationEndpoint, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(registrationBody),
    redirect: "error",
    signal: combineTimeoutSignal(request.signal)
  });
  if (!regRes.ok) {
    throw new Error(`UNAVAILABLE: OAuth dynamic client registration failed (HTTP ${regRes.status}). Next step: check the service's registration endpoint and redirect URI policy.`);
  }
  const regData = await readJsonResponse(
    regRes,
    "OAuth dynamic client registration",
    "check the authorization server's RFC 7591 response."
  );
  if (!isPlainObject2(regData) || typeof regData["client_id"] !== "string" || regData["client_id"].trim().length === 0) {
    throw new Error("UNAVAILABLE: OAuth dynamic client registration response omitted client_id. Next step: check the authorization server's RFC 7591 response.");
  }
  const clientId = regData["client_id"].trim();
  const record = {
    clientId,
    registrationEndpoint: request.registrationEndpoint,
    clientMetadataUrl,
    redirectUri,
    registeredAt: new Date((request.now ?? Date.now)()).toISOString()
  };
  await request.storage.set(key, record);
  return { client_id: clientId, redirect_uri: redirectUri };
}

// src/accounts/quiet.ts
function hasConnectedAccount(accounts) {
  return accounts.some((account) => account.state === "ready");
}
async function safeDispose(stop) {
  if (stop === void 0) return;
  try {
    await stop();
  } catch {
  }
}
async function createQuietSurface(options) {
  if (typeof options.register !== "function") {
    throw new TypeError("createQuietSurface: register must be a function");
  }
  let active = false;
  let disposed = false;
  let teardown;
  let queue = Promise.resolve();
  const apply = async (connected) => {
    if (disposed) return;
    if (connected && !active) {
      const result = await options.register();
      if (disposed) {
        if (typeof result === "function") await safeDispose(result);
        return;
      }
      teardown = typeof result === "function" ? result : void 0;
      active = true;
      return;
    }
    if (!connected && active) {
      const stop = teardown;
      teardown = void 0;
      active = false;
      await safeDispose(stop);
    }
  };
  const enqueue = (task) => {
    const next = queue.then(task, task);
    queue = next.catch(() => void 0);
    return next;
  };
  if (options.connected) {
    await enqueue(() => apply(true));
  }
  return {
    get active() {
      return active;
    },
    setConnected(connected) {
      return enqueue(() => apply(Boolean(connected)));
    },
    dispose() {
      return enqueue(async () => {
        if (disposed) return;
        disposed = true;
        const stop = teardown;
        teardown = void 0;
        active = false;
        await safeDispose(stop);
      });
    }
  };
}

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
function methodAction2(source) {
  return `${namespaceOf(source)}.${source.method}`;
}
function sessionRules(source, grant, aliases = []) {
  if (grant.source !== source.id) return { ok: false, problems: [`the grant is for ${grant.source}, not ${source.id}`] };
  const problem = accountProblem(grant.account);
  if (problem) return { ok: false, problems: [problem] };
  if (!aliases.includes(grant.account)) return { ok: false, problems: [`the account alias "${grant.account}" is not one this plugin declares`] };
  const method = methodAction2(source);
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
  const method = probeAction ?? methodAction2(source);
  const checked = identityOperations.map((operation) => operationRule(source, operation, account, aliases));
  const failed = checked.find((rule) => !rule.ok);
  if (failed && !failed.ok) return { ok: false, problems: failed.problems };
  return fenced([allow(method, "*"), ...checked.flatMap((rule) => rule.ok ? [rule.value] : [])]);
}
function statusRules(manifest, aliases = []) {
  const declared = findMethod(manifest, "status");
  if (declared === void 0) return { ok: false, problems: [`${manifest.plugin.name} declares no method status`] };
  for (const alias of aliases) {
    const problem = accountProblem(alias);
    if (problem) return { ok: false, problems: [problem] };
  }
  const source = { id: `${manifest.plugin.name}.status` };
  const action = `${namespaceOf(source)}.status`;
  const operations = declared.operations ?? [];
  const rules = [allow(action, "*")];
  if (aliases.length === 0) {
    if (operations.length === 0) return fenced(rules);
    if (manifest.accounts !== void 0) {
      return { ok: false, problems: [`${manifest.plugin.name}.status declares operations and needs the plugin's account aliases`] };
    }
    const effective = [DEFAULT_ALIAS];
    for (const operation of operations) {
      const checked = operationRule(source, operation, DEFAULT_ALIAS, effective);
      if (!checked.ok) return { ok: false, problems: checked.problems };
      rules.push(checked.value);
    }
    return fenced(rules);
  }
  for (const alias of aliases) {
    for (const operation of operations) {
      const checked = operationRule(source, operation, alias, aliases);
      if (!checked.ok) return { ok: false, problems: checked.problems };
      rules.push(checked.value);
    }
  }
  return fenced(rules);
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

// src/accounts/connection.ts
var MAX_CONNECTION_ID_LENGTH = 512;
var DEFAULT_CONNECTION_ID_TIMEOUT_MS = 5e3;
var MAX_CONNECTION_ID_TIMEOUT_MS = 2147483647;
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function hasControlChar(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code >= 127 && code <= 159) return true;
  }
  return false;
}
function normalizeConnectionId(raw) {
  if (typeof raw !== "string" || hasControlChar(raw)) return void 0;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_CONNECTION_ID_LENGTH) return void 0;
  return trimmed;
}
async function withTimeout(work, timeoutMs) {
  const effectiveMs = typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs >= 1 ? Math.min(Math.floor(timeoutMs), MAX_CONNECTION_ID_TIMEOUT_MS) : DEFAULT_CONNECTION_ID_TIMEOUT_MS;
  let timer;
  let settled = false;
  const guard = new Promise((resolve) => {
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      timer = void 0;
      resolve(void 0);
    }, effectiveMs);
  });
  let pending;
  try {
    pending = Promise.resolve(work());
  } catch {
    settled = true;
    if (timer !== void 0) clearTimeout(timer);
    return void 0;
  }
  pending.catch(() => void 0);
  try {
    return await Promise.race([pending, guard]);
  } catch {
    return void 0;
  } finally {
    settled = true;
    if (timer !== void 0) {
      clearTimeout(timer);
      timer = void 0;
    }
  }
}
function extractMcpEntries(raw) {
  const list = Array.isArray(raw) ? raw : isRecord(raw) && Object.hasOwn(raw, "data") && Array.isArray(raw["data"]) ? raw["data"] : void 0;
  if (list === void 0) return [];
  return list.filter((entry) => isRecord(entry));
}
function extractConnectionId(raw) {
  if (typeof raw === "string") return normalizeConnectionId(raw);
  if (isRecord(raw) && Object.hasOwn(raw, "id") && typeof raw["id"] === "string") return normalizeConnectionId(raw["id"]);
  return void 0;
}
async function resolveActiveConnectionId(host, pluginName, account, options = {}) {
  const cleanPlugin = normalizeConnectionId(pluginName);
  const cleanAccount = normalizeConnectionId(account);
  if (cleanPlugin === void 0 || cleanAccount === void 0 || !isAlias(cleanAccount)) return void 0;
  const connectionApi = host.integration?.connection;
  if (typeof connectionApi?.active !== "function") return void 0;
  const activeFn = connectionApi.active.bind(connectionApi);
  const rawTimeoutMs = options.timeoutMs ?? DEFAULT_CONNECTION_ID_TIMEOUT_MS;
  const totalTimeoutMs = typeof rawTimeoutMs === "number" && Number.isFinite(rawTimeoutMs) && rawTimeoutMs >= 1 ? Math.min(Math.floor(rawTimeoutMs), MAX_CONNECTION_ID_TIMEOUT_MS) : DEFAULT_CONNECTION_ID_TIMEOUT_MS;
  const deadline = Date.now() + totalTimeoutMs;
  const remainingMs = () => deadline - Date.now();
  if (options.aliases !== void 0 && !Array.isArray(options.aliases)) return void 0;
  const declaredAliases = options.aliases !== void 0 ? options.aliases.filter((entry) => typeof entry === "string").map((entry) => entry.trim()).filter((entry) => entry !== "") : [cleanAccount];
  if (!declaredAliases.includes(cleanAccount)) return void 0;
  const derived = serverOf(cleanPlugin, cleanAccount, declaredAliases);
  if (!derived.ok || derived.value === "") return void 0;
  const derivedServer = derived.value;
  const serverCandidates = [];
  const pushServer = (name) => {
    if (name !== void 0 && name !== "" && !serverCandidates.includes(name)) serverCandidates.push(name);
  };
  pushServer(derivedServer);
  const integrationCandidates = [];
  const pushIntegration = (id) => {
    const clean = normalizeConnectionId(id);
    if (clean !== void 0 && !integrationCandidates.includes(clean)) integrationCandidates.push(clean);
  };
  let matchedMcp = false;
  const listFn = host.mcp?.list;
  if (typeof listFn === "function") {
    const budget = remainingMs();
    if (budget <= 0) return void 0;
    const listed = await withTimeout(() => listFn.call(host.mcp), budget);
    const entries = extractMcpEntries(listed);
    for (const candidateServer of serverCandidates) {
      const match = entries.find((entry) => Object.hasOwn(entry, "name") && entry["name"] === candidateServer);
      if (match !== void 0 && Object.hasOwn(match, "integrationID")) {
        const before = integrationCandidates.length;
        pushIntegration(match["integrationID"]);
        if (integrationCandidates.length > before) {
          matchedMcp = true;
          break;
        }
      }
    }
  }
  if (!matchedMcp) {
    pushIntegration(derivedServer);
    if (cleanAccount === "default") {
      pushIntegration(options.manifestAuthId);
      pushIntegration(cleanPlugin);
    }
  }
  for (const integrationID of integrationCandidates) {
    const budget = remainingMs();
    if (budget <= 0) return void 0;
    const activeConn = await withTimeout(() => activeFn(integrationID), budget);
    const id = extractConnectionId(activeConn);
    if (id !== void 0) return id;
  }
  return void 0;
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
  DYNAMIC_ACCOUNT_PROFILE_FIELDS,
  DYNAMIC_OAUTH_FIELDS,
  inheritDynamicAccountRights,
  dynamicAccountProfileProblems,
  dynamicAccountProfileSchemaProblems,
  DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA,
  localIdentity,
  accountsOf,
  hasAccount,
  disableMcpConfig,
  registerAccounts,
  DYNAMIC_ACCOUNTS_STORAGE_KEY,
  ACCOUNTS_ADD_SCHEMA,
  ACCOUNTS_REMOVE_SCHEMA,
  loadDynamicAccounts,
  createDynamicAccountsManager,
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
  createAccountTelemetry,
  OAUTH_CLIENT_OPTIONS_SCHEMA,
  oauthClientOptions,
  openCodeOAuthConfig,
  registerOAuthClientFromMetadata,
  hasConnectedAccount,
  createQuietSurface,
  resolveActiveConnectionId,
  DENY_ALL,
  ACCOUNT_PATTERN,
  accountProblem,
  namespaceOf,
  operationRule,
  sessionRules,
  actSessionRules,
  detailRules,
  probeRules,
  statusRules,
  evaluate,
  grantCovers,
  withRules,
  unguardedAgents,
  applyAccess
};
