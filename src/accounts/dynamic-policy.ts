/**
 * Closed allow-list policy for runtime-added (dynamic) account profiles.
 *
 * A dynamically added account may declare only a small, fixed set of non-network,
 * non-filesystem, non-environment fields, and may not request broader rights than
 * the plugin's first configured account. Settings that name addresses, hosts,
 * callback URIs, files, buckets, external CLI profiles, commands, or environment
 * variables belong strictly in static host configuration, never in `accounts_add`.
 */
import type { JsonSchema, Manifest } from "../manifest.ts"
import type { AccountProfile } from "./profiles.ts"

/** Closed list of top-level fields allowed inside a runtime-added account `profile`. */
export const DYNAMIC_ACCOUNT_PROFILE_FIELDS = [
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
  "oauth",
] as const

/** Closed list of fields allowed inside `profile.oauth` for a runtime-added account. */
export const DYNAMIC_OAUTH_FIELDS = ["clientId"] as const

const ALLOWED_PROFILE_FIELD_SET: ReadonlySet<string> = new Set(DYNAMIC_ACCOUNT_PROFILE_FIELDS)
const ALLOWED_OAUTH_FIELD_SET: ReadonlySet<string> = new Set(DYNAMIC_OAUTH_FIELDS)
const ENUM_REQUIRED_FIELDS: ReadonlySet<string> = new Set(["access", "mode", "method", "auth", "environment", "region"])
const IDENTIFIER_FIELDS: ReadonlySet<string> = new Set(["accountId", "clientId"])

const ACCESS_RANK: ReadonlyMap<string, number> = new Map([
  ["read", 1],
  ["read-only", 1],
  ["ask-changes", 2],
  ["write", 3],
  ["all", 3],
])

const FORBIDDEN_SCHEMA_KEYWORDS = [
  "patternProperties",
  "unevaluatedProperties",
  "$ref",
  "$defs",
  "definitions",
  "allOf",
  "anyOf",
  "oneOf",
  "if",
  "then",
  "else",
  "dependentSchemas",
  "not",
] as const

const RESERVED_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"])

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/
const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i
const ENV_TEMPLATE_RE = /\{env:|\$\{/i
const IDENTIFIER_BAD_RE = /[/\\?#@\s]/
const SCOPE_BAD_RE = /[/\\?#@\s]|^[a-z][a-z0-9+.-]*:\/\//i
const MAX_IDENTIFIER_LEN = 256
const MAX_SCOPE_LEN = 256
const MAX_LIST_ITEMS = 64

/** Context used to enforce that a dynamic account cannot request more rights than the first account. */
export interface DynamicAccountPolicyContext {
  readonly baseAccount?: AccountProfile | undefined
  readonly options?: Readonly<Record<string, unknown>> | undefined
}

const isPlain = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function staticProfileSchemaOf(manifest: Manifest): unknown {
  const properties = manifest.options["properties"]
  if (!isPlain(properties)) return undefined
  const accounts = properties["accounts"]
  if (!isPlain(accounts)) return undefined
  return accounts["additionalProperties"]
}

function profileSchemaOf(manifest: Manifest): unknown {
  if (manifest.accounts?.dynamicProfile !== undefined) return manifest.accounts.dynamicProfile
  return staticProfileSchemaOf(manifest)
}

function profileSchemaPathOf(manifest: Manifest): string {
  return manifest.accounts?.dynamicProfile !== undefined
    ? "accounts.dynamicProfile"
    : "options.properties.accounts.additionalProperties"
}

function schemaStringDefault(manifest: Manifest, key: string): string | undefined {
  const staticSchema = staticProfileSchemaOf(manifest)
  if (isPlain(staticSchema) && isPlain(staticSchema["properties"])) {
    const field = staticSchema["properties"][key]
    if (isPlain(field) && typeof field["default"] === "string") return field["default"]
  }
  const topProps = manifest.options["properties"]
  if (isPlain(topProps)) {
    const topField = topProps[key]
    if (isPlain(topField) && typeof topField["default"] === "string") return topField["default"]
  }
  return undefined
}

function identifierProblem(value: unknown, where: string): string | undefined {
  if (typeof value !== "string") return `${where}: must be a string identifier`
  if (value.trim().length === 0) return `${where}: must not be empty`
  if (value.length > MAX_IDENTIFIER_LEN) return `${where}: must be at most ${MAX_IDENTIFIER_LEN} characters`
  if (CONTROL_CHARS.test(value)) return `${where}: must not contain control characters`
  if (ENV_TEMPLATE_RE.test(value)) return `${where}: must not reference an environment variable`
  if (URL_SCHEME_RE.test(value) || value.includes("://") || IDENTIFIER_BAD_RE.test(value)) {
    return `${where}: must be a plain identifier, not a URL, host, path or address`
  }
  return undefined
}

function enumValueProblem(value: unknown, where: string): string | undefined {
  if (typeof value !== "string") return `${where}: must be a string`
  if (value.trim().length === 0) return `${where}: must not be empty`
  if (CONTROL_CHARS.test(value)) return `${where}: must not contain control characters`
  if (ENV_TEMPLATE_RE.test(value)) return `${where}: must not reference an environment variable`
  if (value.includes("://") || value.includes("/") || value.includes("\\")) {
    return `${where}: must be a fixed option name, not a URL or path`
  }
  return undefined
}

function scopeValueProblem(value: unknown, where: string): string | undefined {
  if (typeof value !== "string") return `${where}: must be a string`
  if (value.trim().length === 0) return `${where}: must not be empty`
  if (value.length > MAX_SCOPE_LEN) return `${where}: must be at most ${MAX_SCOPE_LEN} characters`
  if (CONTROL_CHARS.test(value)) return `${where}: must not contain control characters`
  if (ENV_TEMPLATE_RE.test(value)) return `${where}: must not reference an environment variable`
  if (SCOPE_BAD_RE.test(value)) return `${where}: must be a plain scope name, not a URL or path`
  return undefined
}

function baseEnabledFeatures(context: DynamicAccountPolicyContext | undefined): ReadonlySet<string> | undefined {
  const raw = context?.baseAccount?.profile?.["features"] ?? context?.options?.["features"]
  if (Array.isArray(raw) && raw.every((item) => typeof item === "string")) {
    return new Set(raw)
  }
  if (isPlain(raw)) {
    const enabled = new Set<string>()
    for (const [key, val] of Object.entries(raw)) {
      if (val === true) enabled.add(key)
    }
    return enabled
  }
  return undefined
}

function checkForbiddenSchemaKeywords(schema: Record<string, unknown>, at: string, problems: string[]): void {
  for (const keyword of FORBIDDEN_SCHEMA_KEYWORDS) {
    if (Object.hasOwn(schema, keyword)) {
      problems.push(`${at}.${keyword}: is not allowed on a dynamically added account profile schema`)
    }
  }
}

function baseStringArray(context: DynamicAccountPolicyContext | undefined, key: string): readonly string[] | undefined {
  const fromAccount = context?.baseAccount?.profile?.[key]
  if (Array.isArray(fromAccount) && fromAccount.every((item) => typeof item === "string")) return fromAccount
  const fromOptions = context?.options?.[key]
  if (Array.isArray(fromOptions) && fromOptions.every((item) => typeof item === "string")) return fromOptions
  return undefined
}

/**
 * Validate a runtime-added account `profile` against the contract's closed allow-list
 * and ensure it does not ask for broader rights than the first configured account.
 */
export function dynamicAccountProfileProblems(
  manifest: Manifest,
  profile: Readonly<Record<string, unknown>>,
  prefix = "profile",
  context?: DynamicAccountPolicyContext,
): string[] {
  const problems: string[] = []
  for (const key of Object.keys(profile)) {
    if (!ALLOWED_PROFILE_FIELD_SET.has(key)) {
      problems.push(`${prefix}.${key}: is not allowed on a dynamically added account`)
      continue
    }
    const value = profile[key]
    if (value === undefined) continue
    if (key === "oauth") {
      if (!isPlain(value)) {
        problems.push(`${prefix}.oauth: must be a plain object`)
        continue
      }
      for (const oauthKey of Object.keys(value)) {
        if (!ALLOWED_OAUTH_FIELD_SET.has(oauthKey)) {
          problems.push(`${prefix}.oauth.${oauthKey}: is not allowed on a dynamically added account`)
          continue
        }
        const oauthValue = value[oauthKey]
        if (oauthValue !== undefined) {
          const issue = identifierProblem(oauthValue, `${prefix}.oauth.${oauthKey}`)
          if (issue !== undefined) problems.push(issue)
        }
      }
      continue
    }
    if (key === "attribution") {
      if (typeof value !== "boolean") problems.push(`${prefix}.attribution: must be a boolean`)
      continue
    }
    if (IDENTIFIER_FIELDS.has(key)) {
      const issue = identifierProblem(value, `${prefix}.${key}`)
      if (issue !== undefined) problems.push(issue)
      continue
    }
    if (ENUM_REQUIRED_FIELDS.has(key)) {
      const issue = enumValueProblem(value, `${prefix}.${key}`)
      if (issue !== undefined) problems.push(issue)
      continue
    }
    if (key === "features") {
      const allowedFeatures = baseEnabledFeatures(context)
      if (Array.isArray(value)) {
        if (value.length > MAX_LIST_ITEMS) {
          problems.push(`${prefix}.features: must contain at most ${MAX_LIST_ITEMS} items`)
          continue
        }
        for (let i = 0; i < value.length; i += 1) {
          const issue = identifierProblem(value[i], `${prefix}.features[${i}]`)
          if (issue !== undefined) problems.push(issue)
        }
        if (allowedFeatures !== undefined) {
          for (const item of value) {
            if (typeof item === "string" && !allowedFeatures.has(item)) {
              problems.push(`${prefix}.features: "${item}" exceeds the features allowed on the first account`)
            }
          }
        }
      } else if (isPlain(value)) {
        const entries = Object.entries(value)
        if (entries.length > MAX_LIST_ITEMS) {
          problems.push(`${prefix}.features: must contain at most ${MAX_LIST_ITEMS} entries`)
          continue
        }
        for (const [featureKey, featureVal] of entries) {
          if (RESERVED_KEYS.has(featureKey)) {
            problems.push(`${prefix}.features.${featureKey}: is a reserved key`)
            continue
          }
          const keyIssue = identifierProblem(featureKey, `${prefix}.features.${featureKey}`)
          if (keyIssue !== undefined) {
            problems.push(keyIssue)
            continue
          }
          if (typeof featureVal !== "boolean") {
            problems.push(`${prefix}.features.${featureKey}: must be a boolean`)
            continue
          }
          if (featureVal && allowedFeatures !== undefined && !allowedFeatures.has(featureKey)) {
            problems.push(`${prefix}.features.${featureKey}: exceeds the features allowed on the first account`)
          }
        }
      } else {
        problems.push(`${prefix}.features: must be an array of feature names or a map of booleans`)
      }
      continue
    }
    if (key === "scopes") {
      if (!Array.isArray(value)) {
        problems.push(`${prefix}.scopes: must be an array of scope names`)
        continue
      }
      if (value.length > MAX_LIST_ITEMS) {
        problems.push(`${prefix}.scopes: must contain at most ${MAX_LIST_ITEMS} items`)
        continue
      }
      for (let i = 0; i < value.length; i += 1) {
        const issue = scopeValueProblem(value[i], `${prefix}.scopes[${i}]`)
        if (issue !== undefined) problems.push(issue)
      }
      const baseScopes = baseStringArray(context, "scopes")
      if (baseScopes !== undefined) {
        const allowed = new Set(baseScopes)
        for (const item of value) {
          if (typeof item === "string" && !allowed.has(item)) {
            problems.push(`${prefix}.scopes: "${item}" exceeds the scopes allowed on the first account`)
          }
        }
      }
    }
  }

  // Enforce rights ceiling on `access` relative to the first account (or plugin default).
  const requestedAccess = profile["access"]
  if (typeof requestedAccess === "string") {
    const fromAccount = context?.baseAccount?.profile?.["access"]
    const fromOptions = context?.options?.["access"]
    const baseAccess =
      typeof fromAccount === "string"
        ? fromAccount
        : typeof fromOptions === "string"
          ? fromOptions
          : schemaStringDefault(manifest, "access")
    if (baseAccess !== undefined) {
      const requestedRank = ACCESS_RANK.get(requestedAccess)
      const baseRank = ACCESS_RANK.get(baseAccess)
      if (requestedRank !== undefined && baseRank !== undefined) {
        if (requestedRank > baseRank) {
          problems.push(`${prefix}.access: "${requestedAccess}" exceeds the rights of the first account ("${baseAccess}")`)
        }
      } else if (requestedAccess !== baseAccess) {
        problems.push(`${prefix}.access: "${requestedAccess}" exceeds the rights of the first account ("${baseAccess}")`)
      }
    }
  }

  return problems
}

/**
 * Inspect the manifest's `options.properties.accounts.additionalProperties` schema for a plugin
 * that declares `accounts_add`, returning plain problem strings whenever it permits fields or
 * value shapes outside the closed allow-list.
 */
export function dynamicAccountProfileSchemaProblems(manifest: Manifest): string[] {
  if (!Object.hasOwn(manifest.methods, "accounts_add")) return []
  const schemaPath = profileSchemaPathOf(manifest)
  const schema = profileSchemaOf(manifest)
  if (schema === false) return []
  if (schema === undefined) {
    return [`${schemaPath}: must declare a closed object schema with additionalProperties: false`]
  }
  if (!isPlain(schema)) {
    return [`${schemaPath}: must be a closed object schema with additionalProperties: false`]
  }
  const problems: string[] = []
  if (schema["type"] !== undefined && schema["type"] !== "object") {
    problems.push(`${schemaPath}.type: must be "object"`)
  }
  if (schema["additionalProperties"] !== false) {
    problems.push(`${schemaPath}.additionalProperties: must be false`)
  }
  checkForbiddenSchemaKeywords(schema, schemaPath, problems)
  const props = schema["properties"]
  if (props !== undefined && !isPlain(props)) {
    problems.push(`${schemaPath}.properties: must be an object`)
    return problems
  }
  const properties = (props ?? {}) as Record<string, unknown>
  for (const [key, fieldSchema] of Object.entries(properties)) {
    const at = `${schemaPath}.properties.${key}`
    if (!ALLOWED_PROFILE_FIELD_SET.has(key)) {
      problems.push(`${at}: is not allowed on a dynamically added account profile`)
      continue
    }
    if (!isPlain(fieldSchema)) {
      problems.push(`${at}: must be a JSON Schema object`)
      continue
    }
    checkForbiddenSchemaKeywords(fieldSchema, at, problems)
    if (key === "oauth") {
      if (fieldSchema["additionalProperties"] !== false) {
        problems.push(`${at}.additionalProperties: must be false`)
      }
      const oauthProps = fieldSchema["properties"]
      if (oauthProps !== undefined && !isPlain(oauthProps)) {
        problems.push(`${at}.properties: must be an object`)
        continue
      }
      for (const [oauthKey, oauthField] of Object.entries((oauthProps ?? {}) as Record<string, unknown>)) {
        const oauthAt = `${at}.properties.${oauthKey}`
        if (!ALLOWED_OAUTH_FIELD_SET.has(oauthKey)) {
          problems.push(`${oauthAt}: is not allowed on a dynamically added account profile`)
          continue
        }
        if (isPlain(oauthField)) checkForbiddenSchemaKeywords(oauthField, oauthAt, problems)
        checkIdentifierSchema(oauthField, oauthAt, true, problems)
      }
      continue
    }
    if (ENUM_REQUIRED_FIELDS.has(key)) {
      const enumValues = fieldSchema["enum"]
      const constValue = fieldSchema["const"]
      if (Array.isArray(enumValues) && enumValues.length > 0 && enumValues.every((item) => typeof item === "string")) {
        for (const item of enumValues) {
          const issue = enumValueProblem(item, `${at}.enum`)
          if (issue !== undefined) problems.push(issue)
        }
      } else if (typeof constValue === "string") {
        const issue = enumValueProblem(constValue, `${at}.const`)
        if (issue !== undefined) problems.push(issue)
      } else {
        problems.push(`${at}: must declare a fixed string enum or const`)
      }
      continue
    }
    if (key === "clientId") {
      checkIdentifierSchema(fieldSchema, at, true, problems)
      continue
    }
    if (key === "accountId") {
      checkIdentifierSchema(fieldSchema, at, false, problems)
      continue
    }
    if (key === "attribution") {
      if (fieldSchema["type"] !== "boolean") problems.push(`${at}.type: must be "boolean"`)
      continue
    }
    if (key === "features") {
      if (fieldSchema["type"] === "array") {
        const items = fieldSchema["items"]
        if (!isPlain(items) || items["type"] !== "string") {
          problems.push(`${at}.items: must declare string items`)
        } else if (Array.isArray(items["enum"])) {
          for (const item of items["enum"]) {
            const issue = identifierProblem(item, `${at}.items.enum`)
            if (issue !== undefined) problems.push(issue)
          }
        }
      } else if (fieldSchema["type"] === "object") {
        if (fieldSchema["additionalProperties"] !== false) {
          problems.push(`${at}.additionalProperties: must be false`)
        }
        const fProps = fieldSchema["properties"]
        if (isPlain(fProps)) {
          for (const [fKey, fSchema] of Object.entries(fProps)) {
            if (!isPlain(fSchema) || fSchema["type"] !== "boolean") {
              problems.push(`${at}.properties.${fKey}: must have type "boolean"`)
            }
          }
        }
      } else {
        problems.push(`${at}: must be an array of strings or a closed object of booleans`)
      }
      continue
    }
    if (key === "scopes") {
      const items = fieldSchema["items"]
      if (fieldSchema["type"] !== "array" || !isPlain(items) || items["type"] !== "string") {
        problems.push(`${at}: must be an array of strings`)
      } else if (Array.isArray(items["enum"])) {
        for (const item of items["enum"]) {
          const issue = scopeValueProblem(item, `${at}.items.enum`)
          if (issue !== undefined) problems.push(issue)
        }
      }
    }
  }
  return problems
}

function checkIdentifierSchema(fieldSchema: unknown, at: string, requireUrlRejectingPattern: boolean, problems: string[]): void {
  if (!isPlain(fieldSchema)) {
    problems.push(`${at}: must be a JSON Schema object`)
    return
  }
  const format = fieldSchema["format"]
  if (format === "uri" || format === "uri-reference" || format === "iri" || format === "url" || format === "hostname") {
    problems.push(`${at}.format: "${String(format)}" is not allowed on a dynamically added account profile`)
  }
  const pattern = fieldSchema["pattern"]
  if (pattern !== undefined && typeof pattern !== "string") {
    problems.push(`${at}.pattern: must be a string regular expression`)
  } else if (typeof pattern === "string") {
    try {
      const re = new RegExp(pattern)
      if (re.test("https://example.invalid/client.json") || re.test("http://127.0.0.1:8080/client.json")) {
        problems.push(`${at}.pattern: must not match URLs`)
      }
    } catch {
      problems.push(`${at}.pattern: is not a valid regular expression`)
    }
  } else if (requireUrlRejectingPattern) {
    problems.push(`${at}.pattern: must constrain the identifier so URLs are rejected`)
  }
}

/** Closed JSON Schema for `profile` inside `ACCOUNTS_ADD_SCHEMA`. */
export const DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA: JsonSchema = {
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
        { type: "object", additionalProperties: { type: "boolean" } },
      ],
    },
    scopes: { type: "array", maxItems: MAX_LIST_ITEMS, items: { type: "string", minLength: 1, maxLength: MAX_SCOPE_LEN } },
    oauth: {
      type: "object",
      properties: {
        clientId: { type: "string", minLength: 1, maxLength: MAX_IDENTIFIER_LEN },
      },
      additionalProperties: false,
    },
  },
  additionalProperties: false,
}
