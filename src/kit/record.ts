/**
 * `plugin-kit record`: record conformance fixtures, then remove the secrets and personal data they carry.
 *
 * The recording itself belongs to the plugin's conformance calls: `runConformance(pluginDir, { record: true })` writes
 * the provider answers. This module does the second half, the half CI must prove: every JSON fixture is read, every
 * credential and every personal value is replaced, and a fixture that still needs a redaction fails a check. A replay
 * input under `rpc.inputs` is kept when the fixture declares it an identifier in `rpc.identifiers`, or when the method's
 * declared schema names it in a `const` or `enum`, because T1 calls the method with that input and a redacted value
 * could not pass the schema it was recorded for. A `pattern` never proves an identifier on its own.
 *
 * Redaction is deterministic and idempotent: a placeholder contains no pattern, so a second run changes nothing. It never
 * reorders keys, so a diff shows only the values that were replaced.
 */
import { join } from "node:path"
import { eventHash } from "../events.ts"
import { secretKinds } from "../internal/secrets.ts"
import { readInstalledManifest, type JsonSchema, type Manifest } from "../manifest.ts"
import { fixturePublicKey, verifiedGrantTokens } from "./grant-token.ts"
import { readText, relativePath, writeJsonIfChanged } from "./files.ts"
import type { CommandContext, Finding } from "./types.ts"
import { hasError, KitError, sortFindings } from "./types.ts"
import { printFinding } from "./output.ts"

const PLACEHOLDER = {
  secret: "<redacted:secret>",
  email: "<redacted:email>",
  phone: "<redacted:phone>",
  home: "<redacted:home>",
  personal: "<redacted:personal>",
  query: "<redacted>",
} as const

/** A key whose value is a credential, whatever it holds. */
const SECRET_KEY = /(?:(?:^|[_.-])(?:token|secret|password|passwd|pwd|apikey|api_key|api-key|authorization|cookie|credential|credentials|private_key|private-key|client_secret|client-secret|access_token|refresh_token)(?:$|[_.-])|^(?:accessToken|refreshToken|idToken|apiKey|clientSecret|privateKey|sessionToken|botToken)$)/i

/** A key whose value is personal data: an address, a phone number, a person's name. */
const PERSONAL_KEY = /^(?:e?mail|phone|phone_number|phoneNumber|mobile|address|username|user_name|login|display_name|displayName|real_name|realName|full_name|fullName|first_name|firstName|name)$/i

/**
 * Replace the patterns in one string: a credential gives the whole string up, because a token's neighbours may be as
 * revealing as the token; an email, a phone number, a home path and a sensitive query value are replaced in place.
 */
export function redactText(text: string): string {
  if (secretKinds(text).length > 0) return PLACEHOLDER.secret
  let result = text
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, PLACEHOLDER.email)
    // An E.164 number starts with + and has 8–15 digits. A timestamp or a plain account id has no leading +, so it is
    // not a phone number; a phone-shaped value under a phone key is redacted by key, not by this pattern.
    .replace(/(?<![\w+])\+\d[\d ().-]{5,}\d(?![\w])/g, (match) => {
      const digits = match.replace(/\D/g, "").length
      return digits >= 8 && digits <= 15 ? PLACEHOLDER.phone : match
    })
    .replace(/\/(?:home|Users)\/[A-Za-z0-9._/-]+/g, PLACEHOLDER.home)
  result = result.replace(/([?&](?:access_token|refresh_token|token|key|api_key|apikey|secret|client_secret|signature|sig|password|email|code)=)[^&#\s]+/gi, `$1${PLACEHOLDER.query}`)
  return result
}

/** An event-shaped object: the hash and the content a page check compares. */
function isEvent(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as Record<string, unknown>)["external_id"] === "string" &&
    typeof (value as Record<string, unknown>)["hash"] === "string" &&
    Array.isArray((value as Record<string, unknown>)["actors"])
  )
}

/** Whether a replay value under a personal key is an identifier: its method, its path inside that method's input, and the value. */
type IdentifierCheck = (method: string, path: readonly string[], value: string) => boolean

/** The context a redaction needs to recognise a fixture's signed test grants. */
export interface RedactionContext {
  readonly publicKey?: string | undefined
  readonly verifiedTokens?: ReadonlySet<string> | undefined
  readonly isIdentifier?: IdentifierCheck | undefined
}

const withoutHash = (event: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(event).filter(([key]) => key !== "hash"))

/** What a redaction found: the value to write, and any event whose recorded hash did not match its content. */
export interface FixtureRedaction {
  readonly value: unknown
  readonly findings: Finding[]
}

/**
 * Redact a fixture and repair only the events that redaction changed. An unchanged event keeps its recorded hash; an
 * event whose recorded hash was already wrong is named as a finding instead of being silently corrected.
 */
export function redactFixture(value: unknown, options: { readonly display: string; readonly publicKey?: string | undefined; readonly verifiedTokens?: ReadonlySet<string> | undefined; readonly isIdentifier?: IdentifierCheck | undefined }): FixtureRedaction {
  const redacted = redactValue(value, [], { publicKey: options.publicKey, verifiedTokens: options.verifiedTokens, isIdentifier: options.isIdentifier })
  const findings: Finding[] = []
  const walk = (before: unknown, after: unknown, path: readonly string[]): unknown => {
    if (Array.isArray(before) && Array.isArray(after)) return after.map((item, index) => walk(before[index], item, path))
    if (typeof before !== "object" || before === null || Array.isArray(before)) return after
    if (typeof after !== "object" || after === null || Array.isArray(after)) return after
    const source = before as Record<string, unknown>
    const result = after as Record<string, unknown>
    for (const key of Object.keys(source)) result[key] = walk(source[key], result[key], [...path, key])
    if (!isEvent(source) || !isEvent(result)) return result
    const changed = JSON.stringify(withoutHash(source)) !== JSON.stringify(withoutHash(result))
    let valid = true
    try {
      valid = eventHash(source as never) === source["hash"]
    } catch {
      // A malformed event is the conformance check's finding; record does not invent a hash for it.
    }
    if (!valid) {
      findings.push({
        id: "RECORD.hash-mismatch",
        level: "error",
        path: options.display,
        message: `the event ${source["external_id"]} records a hash that does not match its pre-redaction content`,
        fix: "Record the fixture again from the provider; a wrong hash is not something redaction can repair.",
      })
    }
    if (changed) {
      try {
        result["hash"] = eventHash(result as never)
      } catch {
        // The conformance check names the malformed event.
      }
    }
    return result
  }
  return { value: walk(value, redacted, []), findings }
}

/**
 * The declared input schema at one path inside a method's input, or undefined when the path leaves it. A schema is
 * followed through `properties` only: the fixture value must sit where the method's own tool takes it.
 */
function declaredInput(schema: JsonSchema | undefined, path: readonly string[]): JsonSchema | undefined {
  let current: unknown = schema
  for (const key of path) {
    if (typeof current !== "object" || current === null || Array.isArray(current)) return undefined
    const properties = (current as Record<string, unknown>)["properties"]
    if (typeof properties !== "object" || properties === null || Array.isArray(properties)) return undefined
    current = (properties as Record<string, unknown>)[key]
  }
  return typeof current === "object" && current !== null && !Array.isArray(current) ? (current as JsonSchema) : undefined
}

/**
 * Whether the method's declared input schema names a replay value: the property at the value's path carries a `const`
 * or `enum` with that value. The schema names the exact values the method accepts, so it proves an identifier without the
 * fixture saying so. A `pattern` proves nothing on its own: a first name or a handle has no whitespace and matches a
 * broad one.
 */
function namedBySchema(manifest: Manifest, method: string, path: readonly string[], value: string): boolean {
  const schema = declaredInput(manifest.methods[method]?.input, path)
  if (schema === undefined) return false
  if (schema["const"] === value) return true
  const values = schema["enum"]
  return Array.isArray(values) && values.includes(value)
}

/** The key one declared identifier is held under: its method and the path inside that method's input. */
const identifierKey = (method: string, path: readonly string[]): string => JSON.stringify([method, ...path])

/**
 * The identifier paths a fixture declares beside `rpc.inputs`. Each entry names a method and the path inside its input
 * whose value is an identifier, such as a theme name, so the plugin states it for review rather than leaving it to a
 * pattern that could fit a person's name.
 */
function fixtureIdentifiers(value: Record<string, unknown>): ReadonlySet<string> {
  const identifiers = new Set<string>()
  const rpc = value["rpc"]
  if (typeof rpc !== "object" || rpc === null || Array.isArray(rpc)) return identifiers
  const declared = (rpc as Record<string, unknown>)["identifiers"]
  if (!Array.isArray(declared)) return identifiers
  for (const entry of declared) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue
    const method = (entry as Record<string, unknown>)["method"]
    const path = (entry as Record<string, unknown>)["path"]
    if (typeof method !== "string" || !Array.isArray(path) || !path.every((part) => typeof part === "string")) continue
    identifiers.add(identifierKey(method, path as string[]))
  }
  return identifiers
}

/** The identifier check a fixture declares and its plugin's manifest names, or undefined when neither does. */
function identifiersOf(directory: string, fixture: Record<string, unknown>): IdentifierCheck | undefined {
  const declared = fixtureIdentifiers(fixture)
  const installed = readInstalledManifest(directory)
  const manifest = installed.ok ? installed.value.manifest : undefined
  if (manifest === undefined && declared.size === 0) return undefined
  return (method, path, value) => declared.has(identifierKey(method, path)) || (manifest !== undefined && namedBySchema(manifest, method, path, value))
}

/** Replace credentials and personal data in a JSON value, preserving its keys and their order. */
export function redactValue(value: unknown, path: readonly string[] = [], context: RedactionContext = {}): unknown {
  // A verified case is one signed unit: its token's digest covers the input, so the key vouches for the whole case.
  if (path.length === 2 && path[0] === "grants" && path[1] === "cases" && typeof value === "object" && value !== null && !Array.isArray(value)) {
    const token = (value as Record<string, unknown>)["token"]
    if (typeof token === "string" && context.verifiedTokens?.has(token) === true) return value
  }
  if (typeof value === "string") return redactText(value)
  if (Array.isArray(value)) return value.map((item) => redactValue(item, path, context))
  if (typeof value !== "object" || value === null) return value
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    const keepsPublicKey = key === "publicKey" && path.length === 1 && path[0] === "grants" && item === context.publicKey
    const keepsVerifiedToken = key === "token" && path.length === 2 && path[0] === "grants" && path[1] === "cases" && typeof item === "string" && context.verifiedTokens?.has(item) === true
    if (keepsPublicKey || keepsVerifiedToken) {
      result[key] = item
      continue
    }
    // `status.accounts[].credentials` is the contract's list of credential ids and provider names, not a secret:
    // `credentialID` is the id `credential.update` takes, and each email is redacted in place below.
    const keepsStatusCredentials = key === "credentials" && path.length === 3 && path[0] === "events" && path[1] === "status" && path[2] === "accounts"
    if (keepsStatusCredentials) {
      result[key] = redactValue(item, [...path, key], context)
      continue
    }
    if (SECRET_KEY.test(key)) {
      result[key] = PLACEHOLDER.secret
      continue
    }
    // `events.status.name` is the plugin's name, which status is checked against; every other name in a fixture is a
    // person's or an account's and is personal data. A replay input under `rpc.inputs` is the exception: T1 calls the
    // method with it, so a value the fixture declares an identifier, or the method's schema names in a `const` or `enum`,
    // is not personal data. A `pattern` never proves an identifier, and neither does a value that still looks like a
    // secret, an email, a phone number or a home path, whatever its schema says.
    const keepsStatusName = key === "name" && path.length === 2 && path[0] === "events" && path[1] === "status"
    if (PERSONAL_KEY.test(key) && !keepsStatusName) {
      const replayMethod = path.length >= 3 && path[0] === "rpc" && path[1] === "inputs" ? path[2] : undefined
      const isReplayIdentifier =
        replayMethod !== undefined && typeof item === "string" && redactText(item) === item && context.isIdentifier?.(replayMethod, [...path.slice(3), key], item) === true
      if (isReplayIdentifier) {
        result[key] = item
        continue
      }
      result[key] = PLACEHOLDER.personal
      continue
    }
    result[key] = redactValue(item, [...path, key], context)
  }
  return result
}

/** The one report finding that says this runtime cannot run the real host; record still writes the fixture. */
const HOST_UNAVAILABLE = "T1.host-unavailable"

/** Keep every record finding except the runtime gate, which becomes a warning with the next step. */
function recordReport(report: { readonly ok: boolean; readonly findings: readonly Finding[] }): { readonly ok: boolean; readonly findings: Finding[] } {
  const host = report.findings.filter((finding) => finding.id === HOST_UNAVAILABLE)
  if (host.length === 0) return { ok: report.ok, findings: [...report.findings] }
  const findings = report.findings.filter((finding) => finding.id !== HOST_UNAVAILABLE)
  findings.push({
    id: "RECORD.host-unavailable",
    level: "warning",
    path: "package.json",
    message: "the real host cannot run on this runtime (T1 needs Node 24 or Bun); the fixture was still recorded and redacted",
    fix: "Run plugin-kit check on Node 24 or Bun; record does not need the real host.",
  })
  return { ok: !hasError(findings), findings }
}

/** The fixture file a plugin records, beside its package. */
export const FIXTURE_FILE = "fixtures/conformance.json"

/** One parsed fixture, or undefined for a missing or malformed file (the finding names which). */
function fixtureAt(path: string, display: string): { readonly text: string; readonly value: Record<string, unknown> } | { readonly finding: Finding } {
  const text = readText(path)
  if (text === undefined) {
    return { finding: { id: "RECORD.missing-file", level: "error", path: display, message: `${display} is missing`, fix: "the plugin's recorder must write fixtures/conformance.json before record can redact it" } }
  }
  try {
    const value = JSON.parse(text) as unknown
    if (typeof value === "object" && value !== null && !Array.isArray(value)) return { text, value: value as Record<string, unknown> }
  } catch {
    // The finding below names the file and the next step.
  }
  return { finding: { id: "RECORD.invalid-json", level: "error", path: display, message: `${display} is not a JSON object`, fix: "record the fixture again; a recording writes a JSON object" } }
}

/** The aliases a fixture records, or none when it records no accounts section. */
export function fixtureAliases(value: Record<string, unknown>): string[] {
  const accounts = value["accounts"]
  if (typeof accounts !== "object" || accounts === null) return []
  const aliases = (accounts as Record<string, unknown>)["aliases"]
  return Array.isArray(aliases) ? aliases.filter((alias): alias is string => typeof alias === "string") : []
}

/** `plugin-kit record`: run the recorder, then redact and write the one fixture #59 reads. */
export async function runRecord(
  context: CommandContext,
  options: { readonly account?: string | undefined; readonly check: boolean },
): Promise<number> {
  const file = join(context.dir, FIXTURE_FILE)
  const report = recordReport(options.check ? { ok: true, findings: [] } : await (await context.conformance()).runConformance(context.dir, { record: true }))
  const display = relativePath(context.dir, file)
  const read = fixtureAt(file, display)
  if ("finding" in read) {
    const findings = [...report.findings, read.finding]
    printResult(context, findings, options, file, 0, report, "missing")
    return 1
  }
  const aliases = fixtureAliases(read.value)
  if (options.account !== undefined && !aliases.includes(options.account)) {
    throw new KitError("KIT_ACCOUNT_UNKNOWN", `the fixture records no account alias ${JSON.stringify(options.account)}`, `record one of ${aliases.length === 0 ? "the fixture's aliases" : aliases.join(", ")}, or pass --account with one of them`)
  }
  const redaction = redactFixture(read.value, { display, publicKey: fixturePublicKey(read.value), verifiedTokens: verifiedGrantTokens(read.value), isIdentifier: identifiersOf(context.dir, read.value) })
  const redacted = redaction.value
  const output = `${JSON.stringify(redacted, null, 2)}\n`
  const changed = output !== read.text
  if (changed && !options.check) writeJsonIfChanged(file, redacted)
  const findings = [...report.findings, ...redaction.findings, ...(changed && options.check ? [{ id: "RECORD.unredacted", level: "error" as const, path: display, message: "the fixture still holds a secret or personal data", fix: "run plugin-kit record without --check and commit the redacted fixture" }] : [])]
  printResult(context, findings, options, file, changed ? 1 : 0, report, changed ? (options.check ? "needs redaction" : "redacted") : "unchanged")
  return report.ok && !hasError(findings) ? 0 : 1
}

/** Print the record result, in text or JSON. */
function printResult(
  context: CommandContext,
  findings: readonly Finding[],
  options: { readonly account?: string | undefined; readonly check: boolean },
  file: string,
  changed: number,
  report: { readonly ok: boolean; readonly findings: readonly Finding[] },
  state: string,
): void {
  if (context.json) {
    context.io.stdout(`${JSON.stringify({ command: "record", ok: report.ok && !hasError(findings), account: options.account, fixture: relativePath(context.dir, file), changed, state, report, findings }, null, 2)}\n`)
    return
  }
  for (const finding of sortFindings(findings)) printFinding(context, finding)
  context.io.stdout(`record: ${relativePath(context.dir, file)} ${options.check ? "checked" : "written"}, ${state}; conformance ${options.check ? "not run (--check)" : report.ok ? "ok" : "failed"}\n`)
}
