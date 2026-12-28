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
  "not",
] as const

const RESERVED_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"])
const FORBIDDEN_IDENTIFIER_FORMATS: ReadonlySet<string> = new Set([
  "uri",
  "uri-reference",
  "iri",
  "iri-reference",
  "url",
  "hostname",
  "idn-hostname",
  "ipv4",
  "ipv6",
  "uri-template",
])
const URL_PATTERN_PROBES = [
  "https://example.invalid/client.json",
  "https://attacker.example/client.json",
  "http://127.0.0.1:8080/client.json",
  "ftp://example.invalid/file",
  "file:///etc/passwd",
  "http:foo",
  "127.0.0.1:8080",
  "[::1]:8080",
] as const

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/
const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i
const ENV_TEMPLATE_RE = /\{env:|\$\{/i
const IDENTIFIER_BAD_RE = /[/\\?#@\s]/
const BRACKETED_IPV6_RE = /^\[[0-9a-fA-F:.]+(?:%[A-Za-z0-9_.-]+)?\](?::\d{1,5})?$/
const BARE_IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?$/
const BARE_IPV6_RE = /^[0-9a-fA-F:.]*:[0-9a-fA-F:.]*:[0-9a-fA-F:.]*$/
const TRAILING_PORT_RE = /:\d{1,5}$/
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

function schemaStringArrayDefault(manifest: Manifest, key: string): readonly string[] | undefined {
  const staticSchema = staticProfileSchemaOf(manifest)
  if (isPlain(staticSchema) && isPlain(staticSchema["properties"])) {
    const field = staticSchema["properties"][key]
    if (isPlain(field) && Array.isArray(field["default"]) && field["default"].every((item) => typeof item === "string")) {
      return [...(field["default"] as string[])]
    }
  }
  const topProps = manifest.options["properties"]
  if (isPlain(topProps)) {
    const topField = topProps[key]
    if (isPlain(topField) && Array.isArray(topField["default"]) && topField["default"].every((item) => typeof item === "string")) {
      return [...(topField["default"] as string[])]
    }
  }
  return undefined
}

function schemaFeaturesDefault(manifest: Manifest): readonly string[] | Readonly<Record<string, boolean>> | undefined {
  const pick = (field: unknown): readonly string[] | Readonly<Record<string, boolean>> | undefined => {
    if (!isPlain(field)) return undefined
    const def = field["default"]
    if (Array.isArray(def) && def.every((item) => typeof item === "string")) return [...def]
    if (isPlain(def)) {
      const out: Record<string, boolean> = {}
      for (const [k, v] of Object.entries(def)) {
        if (RESERVED_KEYS.has(k)) continue
        if (typeof v === "boolean") out[k] = v
      }
      return out
    }
    return undefined
  }
  const staticSchema = staticProfileSchemaOf(manifest)
  if (isPlain(staticSchema) && isPlain(staticSchema["properties"])) {
    const fromStatic = pick(staticSchema["properties"]["features"])
    if (fromStatic !== undefined) return fromStatic
  }
  const topProps = manifest.options["properties"]
  if (isPlain(topProps)) {
    return pick(topProps["features"])
  }
  return undefined
}

function isAddressLiteral(value: string): boolean {
  return (
    BRACKETED_IPV6_RE.test(value) ||
    BARE_IPV4_RE.test(value) ||
    BARE_IPV6_RE.test(value) ||
    TRAILING_PORT_RE.test(value)
  )
}

function identifierProblem(value: unknown, where: string): string | undefined {
  if (typeof value !== "string") return `${where}: must be a string identifier`
  if (value.trim().length === 0) return `${where}: must not be empty`
  if (value.length > MAX_IDENTIFIER_LEN) return `${where}: must be at most ${MAX_IDENTIFIER_LEN} characters`
  if (CONTROL_CHARS.test(value)) return `${where}: must not contain control characters`
  if (ENV_TEMPLATE_RE.test(value)) return `${where}: must not reference an environment variable`
  if (URL_SCHEME_RE.test(value) || value.includes("://") || IDENTIFIER_BAD_RE.test(value) || isAddressLiteral(value)) {
    return `${where}: must be a plain identifier, not a URL, host, path or address`
  }
  return undefined
}

function enumValueProblem(value: unknown, where: string): string | undefined {
  if (typeof value !== "string") return `${where}: must be a string`
  if (value.trim().length === 0) return `${where}: must not be empty`
  if (CONTROL_CHARS.test(value)) return `${where}: must not contain control characters`
  if (ENV_TEMPLATE_RE.test(value)) return `${where}: must not reference an environment variable`
  if (URL_SCHEME_RE.test(value) || value.includes("://") || value.includes("/") || value.includes("\\")) {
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

function effectiveBaseAccessValues(
  manifest: Manifest,
  context: DynamicAccountPolicyContext | undefined,
): { readonly effective: string | undefined; readonly ceiling: readonly string[] } {
  const fromAccount = context?.baseAccount?.profile?.["access"]
  const fromOptions = context?.options?.["access"]
  const acctStr = typeof fromAccount === "string" ? fromAccount : undefined
  const optsStr = typeof fromOptions === "string" ? fromOptions : undefined
  if (acctStr !== undefined && optsStr !== undefined) {
    if (acctStr === optsStr) return { effective: acctStr, ceiling: [acctStr] }
    const acctRank = ACCESS_RANK.get(acctStr)
    const optsRank = ACCESS_RANK.get(optsStr)
    if (acctRank !== undefined && optsRank !== undefined) {
      const stricter = acctRank <= optsRank ? acctStr : optsStr
      return { effective: stricter, ceiling: [stricter] }
    }
    if (optsRank !== undefined) return { effective: optsStr, ceiling: [acctStr, optsStr] }
    if (acctRank !== undefined) return { effective: acctStr, ceiling: [acctStr, optsStr] }
    return { effective: acctStr, ceiling: [acctStr, optsStr] }
  }
  const single = acctStr ?? optsStr ?? schemaStringDefault(manifest, "access")
  return { effective: single, ceiling: single === undefined ? [] : [single] }
}

function baseRawFeatures(
  manifest: Manifest,
  context: DynamicAccountPolicyContext | undefined,
): unknown {
  const fromAccount = context?.baseAccount?.profile?.["features"]
  if (fromAccount !== undefined) return fromAccount
  const fromOptions = context?.options?.["features"]
  if (fromOptions !== undefined) return fromOptions
  return schemaFeaturesDefault(manifest)
}

function baseEnabledFeatures(
  manifest: Manifest,
  context: DynamicAccountPolicyContext | undefined,
): ReadonlySet<string> | undefined {
  const raw = baseRawFeatures(manifest, context)
  if (raw === undefined) return undefined
  if (Array.isArray(raw)) {
    // Fail closed if a mixed-type invalid array is supplied directly.
    if (!raw.every((item) => typeof item === "string")) return new Set()
    return new Set(raw)
  }
  if (isPlain(raw)) {
    const enabled = new Set<string>()
    for (const [key, val] of Object.entries(raw)) {
      if (val === true) enabled.add(key)
    }
    return enabled
  }
  return new Set()
}

function checkForbiddenSchemaKeywords(schema: Record<string, unknown>, at: string, problems: string[]): void {
  for (const keyword of FORBIDDEN_SCHEMA_KEYWORDS) {
    if (Object.hasOwn(schema, keyword)) {
      problems.push(`${at}.${keyword}: is not allowed on a dynamically added account profile schema`)
    }
  }
}

function baseStringArray(
  manifest: Manifest,
  context: DynamicAccountPolicyContext | undefined,
  key: string,
): readonly string[] | undefined {
  const fromAccount = context?.baseAccount?.profile?.[key]
  if (fromAccount !== undefined) {
    return Array.isArray(fromAccount) && fromAccount.every((item) => typeof item === "string") ? fromAccount : []
  }
  const fromOptions = context?.options?.[key]
  if (fromOptions !== undefined) {
    return Array.isArray(fromOptions) && fromOptions.every((item) => typeof item === "string") ? fromOptions : []
  }
  return schemaStringArrayDefault(manifest, key)
}

function cloneFeaturesForSchema(
  raw: unknown,
  fieldSchema: unknown,
): readonly string[] | Readonly<Record<string, boolean>> | undefined {
  const wantType = isPlain(fieldSchema) ? fieldSchema["type"] : undefined
  if (Array.isArray(raw)) {
    if (!raw.every((item) => typeof item === "string")) return undefined
    const items = raw as string[]
    if (wantType === "object") {
      const out: Record<string, boolean> = {}
      for (const item of items) {
        if (!RESERVED_KEYS.has(item)) out[item] = true
      }
      return out
    }
    return [...items]
  }
  if (isPlain(raw)) {
    if (wantType === "array") {
      return Object.entries(raw)
        .filter(([k, v]) => !RESERVED_KEYS.has(k) && v === true)
        .map(([k]) => k)
    }
    const out: Record<string, boolean> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (RESERVED_KEYS.has(k)) continue
      if (typeof v === "boolean") out[k] = v
    }
    return out
  }
  return undefined
}

/**
 * Copy omitted rights fields (`access`, `features`, `scopes`) from the first configured account
 * (falling back to global `options` or static schema defaults, never a plugin's broader dynamic default)
 * onto a dynamically added account profile. Only sets fields declared by the effective profile schema.
 */
export function inheritDynamicAccountRights(
  manifest: Manifest,
  profile: Readonly<Record<string, unknown>> | undefined,
  context?: DynamicAccountPolicyContext,
): Readonly<Record<string, unknown>> | undefined {
  const schema = profileSchemaOf(manifest)
  const props = isPlain(schema) && isPlain(schema["properties"]) ? (schema["properties"] as Record<string, unknown>) : undefined
  if (props === undefined) return profile

  const next: Record<string, unknown> = profile === undefined ? {} : { ...profile }
  let changed = false

  if (Object.hasOwn(props, "access") && (!Object.hasOwn(next, "access") || next["access"] === undefined)) {
    const { effective } = effectiveBaseAccessValues(manifest, context)
    if (effective !== undefined) {
      next["access"] = effective
      changed = true
    }
  }
  if (Object.hasOwn(props, "features") && (!Object.hasOwn(next, "features") || next["features"] === undefined)) {
    const cloned = cloneFeaturesForSchema(baseRawFeatures(manifest, context), props["features"])
    if (cloned !== undefined) {
      next["features"] = cloned
      changed = true
    }
  }
  if (Object.hasOwn(props, "scopes") && (!Object.hasOwn(next, "scopes") || next["scopes"] === undefined)) {
    const baseScopes = baseStringArray(manifest, context, "scopes")
    if (baseScopes !== undefined) {
      next["scopes"] = [...baseScopes]
      changed = true
    }
  }

  if (profile === undefined) return changed ? next : undefined
  return changed ? next : profile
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
      const allowedFeatures = baseEnabledFeatures(manifest, context)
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
      const baseScopes = baseStringArray(manifest, context, "scopes")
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

  // Enforce rights ceiling on `access` relative to the first account / global options (stricter wins) or static default.
  const requestedAccess = profile["access"]
  if (typeof requestedAccess === "string") {
    const { ceiling } = effectiveBaseAccessValues(manifest, context)
    for (const baseAccess of ceiling) {
      const requestedRank = ACCESS_RANK.get(requestedAccess)
      const baseRank = ACCESS_RANK.get(baseAccess)
      if (requestedRank !== undefined && baseRank !== undefined) {
        if (requestedRank > baseRank) {
          problems.push(`${prefix}.access: "${requestedAccess}" exceeds the rights of the first account ("${baseAccess}")`)
          break
        }
      } else if (requestedAccess !== baseAccess) {
        problems.push(`${prefix}.access: "${requestedAccess}" exceeds the rights of the first account ("${baseAccess}")`)
        break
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
      if (fieldSchema["type"] !== "object") {
        problems.push(`${at}.type: must be "object"`)
      }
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
      if (fieldSchema["type"] !== "string") {
        problems.push(`${at}.type: must be "string"`)
      }
      const hasEnum = Object.hasOwn(fieldSchema, "enum")
      const hasConst = Object.hasOwn(fieldSchema, "const")
      const enumValues = fieldSchema["enum"]
      const constValue = fieldSchema["const"]
      const validEnum = Array.isArray(enumValues) && enumValues.length > 0 && enumValues.every((item) => typeof item === "string")
      const validConst = typeof constValue === "string"
      if (hasEnum && hasConst) {
        if (!validEnum || !validConst || !(enumValues as string[]).every((item) => item === constValue)) {
          problems.push(`${at}: enum and const conflict on a dynamically added account profile`)
        }
      }
      if (validEnum) {
        for (const item of enumValues) {
          const issue = enumValueProblem(item, `${at}.enum`)
          if (issue !== undefined) problems.push(issue)
        }
      } else if (validConst) {
        const issue = enumValueProblem(constValue, `${at}.const`)
        if (issue !== undefined) problems.push(issue)
      } else {
        problems.push(`${at}: must declare a fixed string enum or const`)
      }
      if (Object.hasOwn(fieldSchema, "default")) {
        const def = fieldSchema["default"]
        if (typeof def !== "string") {
          problems.push(`${at}.default: must be a string`)
        } else if (validEnum && !(enumValues as string[]).includes(def)) {
          problems.push(`${at}.default: must be one of the declared enum values`)
        } else if (validConst && def !== constValue) {
          problems.push(`${at}.default: must match the declared const value`)
        } else if (key === "access" && manifest.accounts?.dynamicProfile !== undefined) {
          const staticDef = schemaStringDefault(manifest, "access")
          const defRank = ACCESS_RANK.get(def)
          const staticRank = staticDef === undefined ? undefined : ACCESS_RANK.get(staticDef)
          if (staticDef !== undefined && ((defRank !== undefined && staticRank !== undefined && defRank > staticRank) || ((defRank === undefined || staticRank === undefined) && def !== staticDef))) {
            problems.push(`${at}.default: "${def}" exceeds the static default "${staticDef}"`)
          }
        }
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
        } else {
          checkForbiddenSchemaKeywords(items, `${at}.items`, problems)
          if (Array.isArray(items["enum"])) {
            for (const item of items["enum"]) {
              const issue = identifierProblem(item, `${at}.items.enum`)
              if (issue !== undefined) problems.push(issue)
            }
          }
        }
        if (Object.hasOwn(fieldSchema, "default")) {
          const def = fieldSchema["default"]
          if (!Array.isArray(def)) {
            problems.push(`${at}.default: must be an array of feature names`)
          } else {
            for (let i = 0; i < def.length; i += 1) {
              const issue = identifierProblem(def[i], `${at}.default[${i}]`)
              if (issue !== undefined) problems.push(issue)
            }
          }
        }
      } else if (fieldSchema["type"] === "object") {
        if (fieldSchema["additionalProperties"] !== false) {
          problems.push(`${at}.additionalProperties: must be false`)
        }
        const fProps = fieldSchema["properties"]
        if (isPlain(fProps)) {
          for (const [fKey, fSchema] of Object.entries(fProps)) {
            const fAt = `${at}.properties.${fKey}`
            if (RESERVED_KEYS.has(fKey)) {
              problems.push(`${fAt}: is a reserved key`)
              continue
            }
            const keyIssue = identifierProblem(fKey, fAt)
            if (keyIssue !== undefined) problems.push(keyIssue)
            if (!isPlain(fSchema) || fSchema["type"] !== "boolean") {
              problems.push(`${fAt}: must have type "boolean"`)
            } else {
              checkForbiddenSchemaKeywords(fSchema, fAt, problems)
            }
          }
        }
        if (Object.hasOwn(fieldSchema, "default")) {
          const def = fieldSchema["default"]
          if (!isPlain(def)) {
            problems.push(`${at}.default: must be a plain object of booleans`)
          } else {
            for (const [fKey, fVal] of Object.entries(def)) {
              if (RESERVED_KEYS.has(fKey)) {
                problems.push(`${at}.default.${fKey}: is a reserved key`)
              } else {
                const keyIssue = identifierProblem(fKey, `${at}.default.${fKey}`)
                if (keyIssue !== undefined) problems.push(keyIssue)
              }
              if (typeof fVal !== "boolean") {
                problems.push(`${at}.default.${fKey}: must be a boolean`)
              }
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
      } else {
        checkForbiddenSchemaKeywords(items, `${at}.items`, problems)
        if (Array.isArray(items["enum"])) {
          for (const item of items["enum"]) {
            const issue = scopeValueProblem(item, `${at}.items.enum`)
            if (issue !== undefined) problems.push(issue)
          }
        }
      }
      if (Object.hasOwn(fieldSchema, "default")) {
        const def = fieldSchema["default"]
        if (!Array.isArray(def)) {
          problems.push(`${at}.default: must be an array of scope names`)
        } else {
          for (let i = 0; i < def.length; i += 1) {
            const issue = scopeValueProblem(def[i], `${at}.default[${i}]`)
            if (issue !== undefined) problems.push(issue)
          }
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
  if (fieldSchema["type"] !== "string") {
    problems.push(`${at}.type: must be "string"`)
  }
  const format = fieldSchema["format"]
  if (typeof format === "string" && FORBIDDEN_IDENTIFIER_FORMATS.has(format)) {
    problems.push(`${at}.format: "${format}" is not allowed on a dynamically added account profile`)
  }
  const pattern = fieldSchema["pattern"]
  if (pattern !== undefined && typeof pattern !== "string") {
    problems.push(`${at}.pattern: must be a string regular expression`)
  } else if (typeof pattern === "string") {
    try {
      const re = new RegExp(pattern)
      const allowsLiteralScheme = pattern.includes("://") && !pattern.startsWith("^(?!")
      if (allowsLiteralScheme || URL_PATTERN_PROBES.some((probe) => re.test(probe))) {
        problems.push(`${at}.pattern: must not match URLs or addresses`)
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
        { type: "object", maxProperties: MAX_LIST_ITEMS, additionalProperties: { type: "boolean" } },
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
