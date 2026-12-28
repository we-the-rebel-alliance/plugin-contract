/**
 * Lazy-split sleeping-stub detection and verification for `plugin-kit check` / `runConformance`.
 *
 * When a plugin splits its bundle into a zero-import sleeping stub (`dist/index.js`) beside its awake bundle
 * (`dist/plugin.js`), T1 runs against `dist/plugin.js` while these checks verify `dist/index.js`:
 *   - byte-exact match against `buildLazyStubSource(spec)` with `SPEC` fields matching `package.json` and the manifest
 *     (`T1.lazy-zero-imports`);
 *   - sleeping `status` RPC reports `state: "needs_sign_in"` with no connected account (`T1.lazy-status`);
 *   - sleeping MCP/integration sign-in fields match the awake entry (`T1.lazy-oauth-parity`).
 */
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { pathToFileURL } from "node:url"
import {
  buildLazyStubSource,
  diffLazySignIn,
  type LazyPluginModule,
  type LazyPluginSpec,
} from "../../lazy.ts"
import type { Manifest } from "../../manifest.ts"
import { SUPPORTED_HOST } from "./host.ts"
import { error, warning, type Finding } from "./report.ts"

const SPEC_LINE_PREFIX = "const SPEC = "
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/

const EMBEDDED_SPEC_KEYS = new Set([
  "name",
  "title",
  "version",
  "hostRange",
  "testedHosts",
  "via",
  "accountsRpc",
  "mcpUrl",
  "mcpOAuth",
  "mcpOAuthConfig",
  "mcpOAuthEnv",
  "mcpHeaders",
  "timeout",
  "websearchDefault",
  "integrationMethods",
  "storageKey",
  "pluginEntry",
])

let importCounter = 0

function isInvalidRelPath(relEntry: string): boolean {
  return (
    relEntry.length === 0 ||
    relEntry.trim() !== relEntry ||
    CONTROL_CHAR_RE.test(relEntry) ||
    isAbsolute(relEntry) ||
    relEntry.split(/[\\/]+/).some((part) => part === "..")
  )
}

function isOutsideDir(realDir: string, realTarget: string): boolean {
  const rel = relative(realDir, realTarget)
  return rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)
}

function pathOrDanglingSymlinkExists(directory: string, relEntry: string): boolean {
  if (CONTROL_CHAR_RE.test(relEntry)) return true
  const rawParts = relEntry.split(/[\\/]+/)
  if (rawParts.some((part) => part === "..")) return true
  const segments = rawParts.filter((part) => part.length > 0 && part !== ".")
  if (segments.length === 0) return true
  let realDir: string
  try {
    realDir = realpathSync(directory)
  } catch {
    return false
  }
  let cur = realDir
  for (let idx = 0; idx < segments.length; idx += 1) {
    const part = segments[idx]!
    cur = resolve(cur, part)
    let ls: ReturnType<typeof lstatSync>
    try {
      ls = lstatSync(cur)
    } catch {
      return false
    }
    if (ls.isSymbolicLink()) {
      try {
        const target = realpathSync(cur)
        if (isOutsideDir(realDir, target)) return true
      } catch {
        // Dangling symlink or symlink loop.
        return true
      }
    }
    if (idx === segments.length - 1) return true
  }
  return false
}

export type LazyStubVerification =
  | { readonly ok: true; readonly spec: LazyPluginSpec; readonly pluginEntry: string }
  | { readonly ok: false; readonly reason: string }

/**
 * Verify that `source` is byte-for-byte identical to `buildLazyStubSource(spec)` for its embedded `const SPEC = ...;` line.
 * Any hand-written stub, extra line, or single-character edit outside the JSON data line is rejected immediately.
 */
export function verifyGeneratedLazyStub(source: string): LazyStubVerification {
  const lines = source.split("\n")
  const matches = lines.filter((line) => line.startsWith(SPEC_LINE_PREFIX))
  if (matches.length !== 1) {
    return {
      ok: false,
      reason: matches.length === 0 ? "missing `const SPEC = ...;` line (make it with buildLazyStubSource)" : "multiple `const SPEC = ...;` lines found",
    }
  }
  const specLine = matches[0]!
  if (!specLine.endsWith(";")) {
    return { ok: false, reason: "`const SPEC = ...;` line must end with `;`" }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(specLine.slice(SPEC_LINE_PREFIX.length, -1))
  } catch {
    return { ok: false, reason: "`const SPEC = ...;` line is not valid JSON" }
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "`const SPEC = ...;` must be a JSON object" }
  }
  const raw = parsed as Record<string, unknown>
  for (const key of Object.keys(raw)) {
    if (!EMBEDDED_SPEC_KEYS.has(key)) {
      return { ok: false, reason: `embedded SPEC contains unsupported key ${JSON.stringify(key)}` }
    }
  }
  if (raw["via"] !== "mcp" && raw["via"] !== "integration") {
    return { ok: false, reason: `embedded SPEC via must be "mcp" or "integration" (got ${JSON.stringify(raw["via"])})` }
  }
  if (raw["accountsRpc"] !== undefined && typeof raw["accountsRpc"] !== "boolean") {
    return { ok: false, reason: "embedded SPEC accountsRpc must be a boolean" }
  }
  const { storageKey, pluginEntry, ...rest } = raw
  if (storageKey !== undefined && typeof storageKey !== "string") {
    return { ok: false, reason: "embedded SPEC storageKey must be a string" }
  }
  if (typeof pluginEntry !== "string" || pluginEntry.length === 0) {
    return { ok: false, reason: "embedded SPEC must include pluginEntry (rebuild with plugin-contract beta.7+ buildLazyStubSource)" }
  }
  const reconstructed: LazyPluginSpec = {
    ...(rest as unknown as Omit<LazyPluginSpec, "dynamicStorageKey" | "pluginEntry">),
    ...(storageKey === undefined ? {} : { dynamicStorageKey: storageKey }),
    pluginEntry,
  }
  let expected: string
  try {
    expected = buildLazyStubSource(reconstructed)
  } catch (cause) {
    return { ok: false, reason: `embedded SPEC is invalid: ${cause instanceof Error ? cause.message : String(cause)}` }
  }
  if (source !== expected) {
    return { ok: false, reason: "content does not match buildLazyStubSource output byte-for-byte — make it with buildLazyStubSource" }
  }
  return { ok: true, spec: reconstructed, pluginEntry }
}

/** Return true when `source` matches `buildLazyStubSource(spec)` byte-for-byte. */
export function isLazyStubSource(source: string): boolean {
  return verifyGeneratedLazyStub(source).ok
}

function resolveInsideFile(directory: string, relEntry: string): { readonly ok: true; readonly path: string } | { readonly ok: false; readonly reason: string } {
  if (isInvalidRelPath(relEntry)) {
    return { ok: false, reason: `${relEntry} must be a relative path inside ${directory}` }
  }
  let realDir: string
  let realTarget: string
  try {
    realDir = realpathSync(directory)
    realTarget = realpathSync(resolve(realDir, relEntry))
  } catch {
    return { ok: false, reason: `${relEntry} does not exist inside ${directory}` }
  }
  if (isOutsideDir(realDir, realTarget)) {
    return { ok: false, reason: `${relEntry} resolves outside ${directory}` }
  }
  if (!statSync(realTarget).isFile()) {
    return { ok: false, reason: `${relEntry} is not a regular file` }
  }
  return { ok: true, path: realTarget }
}

/** Return `"dist/plugin.js"` when `directory` contains a split `dist/plugin.js` beside `dist/index.js`. */
export function detectLazyDistEntry(directory: string): string | undefined {
  const pluginRes = resolveInsideFile(directory, "dist/plugin.js")
  if (!pluginRes.ok) return undefined
  if (!pathOrDanglingSymlinkExists(directory, "dist/index.js")) return undefined
  return "dist/plugin.js"
}

/** Return true when `directory/dist/index.js` exists inside `directory` and matches `buildLazyStubSource`. */
export function isLazyIndexFile(directory: string): boolean {
  const indexRes = resolveInsideFile(directory, "dist/index.js")
  if (!indexRes.ok) return false
  try {
    return isLazyStubSource(readFileSync(indexRes.path, "utf8"))
  } catch {
    return false
  }
}

function unwrapDefault(mod: unknown): LazyPluginModule | undefined {
  if (mod === null || typeof mod !== "object") return undefined
  const record = mod as Record<string, unknown>
  const candidate = record["default"] ?? record["plugin"] ?? record
  if (candidate === null || typeof candidate !== "object") return undefined
  if (typeof (candidate as { setup?: unknown }).setup !== "function") return undefined
  return candidate as LazyPluginModule
}

async function importFresh(filePath: string): Promise<unknown> {
  const mtime = statSync(filePath).mtimeMs
  importCounter += 1
  return import(`${pathToFileURL(filePath).href}?v=${mtime}&n=${importCounter}`)
}

function readPackageVersion(directory: string): string | undefined {
  try {
    const parsed = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as { version?: unknown }
    return typeof parsed.version === "string" ? parsed.version : undefined
  } catch {
    return undefined
  }
}

function checkSpecMetadata(spec: LazyPluginSpec, directory: string, stubRel: string, manifest: Manifest | undefined): Finding[] {
  const findings: Finding[] = []
  const version = readPackageVersion(directory)
  if (version !== undefined && spec.version !== version) {
    findings.push(
      error("T1.lazy-zero-imports", `${stubRel} SPEC.version (${JSON.stringify(spec.version)}) does not match package.json version (${JSON.stringify(version)})`, {
        path: stubRel,
        fix: "Regenerate dist/index.js with buildLazyStubSource using the package.json version.",
      }),
    )
  }
  if (manifest === undefined) return findings
  if (spec.name !== manifest.plugin.name) {
    findings.push(
      error("T1.lazy-zero-imports", `${stubRel} SPEC.name (${JSON.stringify(spec.name)}) does not match manifest plugin.name (${JSON.stringify(manifest.plugin.name)})`, {
        path: stubRel,
        fix: "Regenerate dist/index.js with buildLazyStubSource using manifest.plugin.name.",
      }),
    )
  }
  if (spec.title !== manifest.plugin.title) {
    findings.push(
      error("T1.lazy-zero-imports", `${stubRel} SPEC.title (${JSON.stringify(spec.title)}) does not match manifest plugin.title (${JSON.stringify(manifest.plugin.title)})`, {
        path: stubRel,
        fix: "Regenerate dist/index.js with buildLazyStubSource using manifest.plugin.title.",
      }),
    )
  }
  if (spec.hostRange !== manifest.plugin.host.opencode) {
    findings.push(
      error("T1.lazy-zero-imports", `${stubRel} SPEC.hostRange (${JSON.stringify(spec.hostRange)}) does not match manifest plugin.host.opencode (${JSON.stringify(manifest.plugin.host.opencode)})`, {
        path: stubRel,
        fix: "Regenerate dist/index.js with buildLazyStubSource using manifest.plugin.host.opencode.",
      }),
    )
  }
  const specTested = JSON.stringify(spec.testedHosts)
  const manifestTested = JSON.stringify(manifest.plugin.host.tested)
  if (specTested !== manifestTested) {
    findings.push(
      error("T1.lazy-zero-imports", `${stubRel} SPEC.testedHosts (${specTested}) does not match manifest plugin.host.tested (${manifestTested})`, {
        path: stubRel,
        fix: "Regenerate dist/index.js with buildLazyStubSource using manifest.plugin.host.tested.",
      }),
    )
  }
  return findings
}

async function checkLazyStatus(stub: LazyPluginModule, stubRel: string): Promise<Finding[]> {
  let statusHandler: ((input: unknown, rctx: unknown) => Promise<unknown>) | undefined
  const noopHandle = { dispose: async () => undefined }
  const ctx = {
    app: { version: SUPPORTED_HOST },
    options: undefined,
    storage: {
      get: async () => undefined,
      set: async () => undefined,
      delete: async () => undefined,
      list: async () => [],
    },
    mcp: {
      transform: async () => noopHandle,
    },
    integration: {
      transform: async () => noopHandle,
    },
    websearch: {
      transform: async () => noopHandle,
      reload: async () => undefined,
    },
    event: {
      subscribe: () => ({
        async *[Symbol.asyncIterator]() {
          // Never yields while checking sleeping status.
        },
      }),
    },
    rpc: {
      register: async (_def: unknown, handlers: Record<string, unknown>) => {
        if (typeof handlers["status"] === "function") {
          statusHandler = handlers["status"] as (input: unknown, rctx: unknown) => Promise<unknown>
        }
        return noopHandle
      },
    },
  }
  await stub.setup(ctx)
  if (statusHandler === undefined) {
    return [
      error("T1.lazy-status", `${stubRel} did not register an RPC status handler while asleep`, {
        path: stubRel,
        fix: "Generate dist/index.js with buildLazyStubSource so sleeping status answers needs_sign_in without waking.",
      }),
    ]
  }
  let capturedError: { code: string; message: string } | undefined
  const rctx = {
    ok: (value: unknown) => ({ ok: true, value }),
    error: (code: string, message: string) => {
      capturedError = { code, message }
      return { ok: false, error: { code, message } }
    },
  }
  const response = await statusHandler({ sessionID: "conformance-lazy-status", input: {} }, rctx)
  if (capturedError !== undefined) {
    return [
      error("T1.lazy-status", `${stubRel} sleeping status returned error ${capturedError.code}: ${capturedError.message}`, {
        path: stubRel,
        fix: "Ensure sleeping status accepts a valid StatusEnvelope and reports state: \"needs_sign_in\".",
      }),
    ]
  }
  const value = (response as { readonly value?: unknown } | undefined)?.value ?? response
  const state = (value as { readonly state?: unknown } | undefined)?.state
  if (state !== "needs_sign_in") {
    return [
      error("T1.lazy-status", `${stubRel} sleeping status reported state ${JSON.stringify(state)}, expected "needs_sign_in"`, {
        path: stubRel,
        fix: "Ensure the sleeping stub reports state: \"needs_sign_in\" when no account is connected.",
      }),
    ]
  }
  return []
}

/** Run the lazy sleeping-stub checks (`T1.lazy-zero-imports`, `T1.lazy-status`, `T1.lazy-oauth-parity`). */
export async function lazyStubFindings(
  directory: string,
  awakeEntryRel: string,
  stubRel = "dist/index.js",
  manifest?: Manifest,
): Promise<Finding[]> {
  const findings: Finding[] = []
  const stubCheck = resolveInsideFile(directory, stubRel)
  if (!stubCheck.ok) {
    if (isInvalidRelPath(stubRel) || pathOrDanglingSymlinkExists(directory, stubRel)) {
      findings.push(
        error("T1.lazy-zero-imports", `${stubRel} is not a valid file inside the plugin directory: ${stubCheck.reason}`, {
          path: stubRel,
          fix: "Generate dist/index.js with buildLazyStubSource as a regular file inside the plugin directory.",
        }),
      )
    }
    return findings
  }
  const stubPath = stubCheck.path
  let source: string
  try {
    source = readFileSync(stubPath, "utf8")
  } catch (cause) {
    return [
      error("T1.lazy-zero-imports", `could not read ${stubRel}: ${cause instanceof Error ? cause.message : String(cause)}`, {
        path: stubRel,
        fix: "Ensure dist/index.js is a readable regular file generated by buildLazyStubSource.",
      }),
    ]
  }
  const verified = verifyGeneratedLazyStub(source)
  if (!verified.ok) {
    findings.push(
      error("T1.lazy-zero-imports", `${stubRel}: ${verified.reason}`, {
        path: stubRel,
        fix: "Generate dist/index.js with buildLazyStubSource so the awake bundle loads only after sign-in.",
      }),
    )
    return findings
  }

  findings.push(...checkSpecMetadata(verified.spec, directory, stubRel, manifest))

  const awakeCheck = resolveInsideFile(directory, awakeEntryRel)
  if (!awakeCheck.ok) {
    if (isInvalidRelPath(awakeEntryRel) || pathOrDanglingSymlinkExists(directory, awakeEntryRel)) {
      findings.push(
        error("T1.lazy-oauth-parity", `${awakeEntryRel} is not a valid file inside the plugin directory: ${awakeCheck.reason}`, {
          path: awakeEntryRel,
          fix: "Pass a relative path to a regular file inside the plugin directory, such as dist/plugin.js.",
        }),
      )
    }
    return findings
  }

  const targetFromStub = resolve(dirname(stubPath), verified.pluginEntry)
  let realTargetFromStub: string
  try {
    realTargetFromStub = realpathSync(targetFromStub)
  } catch {
    findings.push(
      error("T1.lazy-zero-imports", `${stubRel} SPEC.pluginEntry (${JSON.stringify(verified.pluginEntry)}) does not resolve to an existing file`, {
        path: stubRel,
        fix: `Set SPEC.pluginEntry to match ${awakeEntryRel} (typically "./plugin.js").`,
      }),
    )
    return findings
  }
  if (realTargetFromStub !== awakeCheck.path) {
    findings.push(
      error("T1.lazy-zero-imports", `${stubRel} SPEC.pluginEntry (${JSON.stringify(verified.pluginEntry)}) does not match awake entry ${awakeEntryRel}`, {
        path: stubRel,
        fix: `Regenerate dist/index.js with buildLazyStubSource pointing at ${awakeEntryRel}.`,
      }),
    )
    return findings
  }

  let stubModule: LazyPluginModule | undefined
  try {
    stubModule = unwrapDefault(await importFresh(stubPath))
  } catch (cause) {
    findings.push(
      error("T1.lazy-status", `${stubRel} failed to import: ${cause instanceof Error ? cause.message : String(cause)}`, {
        path: stubRel,
        fix: "Rebuild dist/index.js with buildLazyStubSource.",
      }),
    )
    return findings
  }
  if (stubModule === undefined) {
    findings.push(
      error("T1.lazy-status", `${stubRel} exports no { setup } plugin entry`, {
        path: stubRel,
        fix: "Generate dist/index.js with buildLazyStubSource.",
      }),
    )
    return findings
  }

  try {
    findings.push(...(await checkLazyStatus(stubModule, stubRel)))
  } catch (cause) {
    findings.push(
      error("T1.lazy-status", `${stubRel} sleeping setup/status threw: ${cause instanceof Error ? cause.message : String(cause)}`, {
        path: stubRel,
        fix: "Fix the sleeping stub so setup() and status succeed with no connected account.",
      }),
    )
  }

  let awakeModule: LazyPluginModule | undefined
  try {
    awakeModule = unwrapDefault(await importFresh(awakeCheck.path))
  } catch (cause) {
    findings.push(
      warning("T1.lazy-oauth-parity", `could not import ${awakeEntryRel} for sleeping parity check: ${cause instanceof Error ? cause.message : String(cause)}`, {
        path: awakeEntryRel,
        fix: "Run assertLazySignInParity in the plugin's own test suite to verify sleeping vs awake sign-in parity.",
      }),
    )
    return findings
  }
  if (awakeModule === undefined) {
    findings.push(
      error("T1.lazy-oauth-parity", `${awakeEntryRel} exports no { setup } plugin entry`, {
        path: awakeEntryRel,
        fix: "Build the awake bundle with default { id, setup } export.",
      }),
    )
    return findings
  }
  try {
    const diffs = await diffLazySignIn({ asleepEntry: stubModule, awakeEntry: awakeModule, options: undefined })
    for (const diff of diffs) {
      findings.push(
        error("T1.lazy-oauth-parity", `sleeping sign-in differs from ${awakeEntryRel}: ${diff}`, {
          path: stubRel,
          fix: "Pass the exact awake oauth/method fields (for example mcpOAuthConfig) to buildLazyStubSource and assert parity with assertLazySignInParity.",
        }),
      )
    }
  } catch (cause) {
    findings.push(
      warning("T1.lazy-oauth-parity", `could not run sleeping sign-in parity against ${awakeEntryRel} with empty options: ${cause instanceof Error ? cause.message : String(cause)}`, {
        path: awakeEntryRel,
        fix: "Call assertLazySignInParity({ asleepEntry, awakeEntry, options }) in the plugin's own test suite with the plugin's options.",
      }),
    )
  }
  return findings
}
