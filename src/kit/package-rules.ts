/**
 * `plugin-kit check`: the repository rules a plugin's package and release files carry.
 *
 * Two checks live here, and neither re-implements conformance:
 *
 * - **Package rules** (repository style, "Zero npm"): `package.json` is `"private": true`, it names no `publishConfig`
 *   or `NPM_TOKEN`, and no workflow or package script runs `npm publish`. A package that must be public is a decision,
 *   not a default.
 * - **`SHA256SUMS`**: every line names a file by its bare name, so `sha256sum -c SHA256SUMS` passes in a download
 *   folder, and every `.minisig` beside it is listed. A local `SHA256SUMS` at the root or under `release/` is checked
 *   when it exists; a generated release folder is not required in a pull request.
 *
 * The findings are `KIT_PACKAGE.*` and `KIT_SUMS.*`.
 */
import { readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { readText, relativePath } from "./files.ts"
import type { PackageJson } from "./plugin.ts"
import type { Finding } from "./types.ts"

/** The output `sha256sum` writes: 64 lowercase hex digits, a space, then a space or `*`, then the file. */
const SUM_LINE = /^([0-9a-f]{64}) [ *](.+)$/

/** A command that publishes to npm, as a workflow or a package script runs it. */
const NPM_PUBLISH = /\bnpm\s+publish\b/

/** A token a workflow would use to authenticate an npm publication. */
const NPM_TOKEN = /\bNPM_TOKEN\b/

/** A `.npmrc` line that authenticates against the npm registry. */
const NPMRC_AUTH = /^\s*(?:\/\/registry\.npmjs\.org\/:_authToken|_authToken)\s*=/m

/** The `.minisig` suffix a release file may carry. */
const MINISIG = ".minisig"

/** Every workflow file under `.github/workflows`, relative to the plugin. */
function workflowFiles(dir: string): string[] {
  try {
    return readdirSync(join(dir, ".github", "workflows"), { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.ya?ml$/i.test(entry.name))
      .map((entry) => join(dir, ".github", "workflows", entry.name))
      .sort()
  } catch {
    return []
  }
}

/** The package rules: `private: true` and nothing that publishes to npm. */
export function packageFindings(dir: string, pkg: PackageJson): Finding[] {
  const findings: Finding[] = []
  if (pkg.private !== true) {
    findings.push({
      id: "KIT_PACKAGE.private",
      level: "error",
      path: "package.json",
      message: 'package.json is not "private": true',
      fix: 'Set "private": true; a plugin publishes a GitHub Release, never an npm package.',
    })
  }
  if (Object.hasOwn(pkg, "publishConfig")) {
    findings.push({
      id: "KIT_PACKAGE.publish-config",
      level: "error",
      path: "package.json",
      message: "package.json carries publishConfig, which exists to publish to a registry",
      fix: "Remove publishConfig; a plugin publishes a GitHub Release, never an npm package.",
    })
  }
  const scripts = typeof pkg.scripts === "object" && pkg.scripts !== null && !Array.isArray(pkg.scripts) ? (pkg.scripts as Record<string, unknown>) : {}
  for (const [name, command] of Object.entries(scripts)) {
    if (typeof command === "string" && NPM_PUBLISH.test(command)) {
      findings.push({
        id: "KIT_PACKAGE.publish",
        level: "error",
        path: "package.json",
        message: `the "${name}" script runs npm publish`,
        fix: "Remove the publish step; a plugin publishes a GitHub Release, never an npm package.",
      })
    }
  }
  const npmrc = readText(join(dir, ".npmrc"))
  if (npmrc !== undefined && NPMRC_AUTH.test(npmrc)) {
    findings.push({
      id: "KIT_PACKAGE.npmrc",
      level: "error",
      path: ".npmrc",
      message: "the .npmrc authenticates against the npm registry",
      fix: "Remove the registry token; a plugin publishes a GitHub Release, never an npm package.",
    })
  }
  for (const file of workflowFiles(dir)) {
    const text = readText(file)
    if (text === undefined) continue
    const path = relativePath(dir, file)
    if (NPM_PUBLISH.test(text)) {
      findings.push({
        id: "KIT_PACKAGE.publish",
        level: "error",
        path,
        message: "the workflow runs npm publish",
        fix: "Remove the publish step; a plugin publishes a GitHub Release, never an npm package.",
      })
    }
    if (NPM_TOKEN.test(text)) {
      findings.push({
        id: "KIT_PACKAGE.npm-token",
        level: "error",
        path,
        message: "the workflow names NPM_TOKEN",
        fix: "Remove it; a plugin publishes a GitHub Release, never an npm package.",
      })
    }
  }
  return findings
}

/** Every `SHA256SUMS` a plugin keeps locally: the root one and the one a release folder holds. */
const SUMS_FILES: readonly string[] = ["SHA256SUMS", join("release", "SHA256SUMS")]

/** The `.minisig` files beside one `SHA256SUMS`, by bare name. */
function minisigFiles(directory: string): string[] {
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(MINISIG))
      .map((entry) => entry.name)
      .sort()
  } catch {
    return []
  }
}

/** The `SHA256SUMS` rules: bare names, no `./`, and every `.minisig` beside it listed. */
export function sumsFindings(dir: string): Finding[] {
  const findings: Finding[] = []
  for (const relative of SUMS_FILES) {
    const file = join(dir, relative)
    const text = readText(file)
    if (text === undefined) continue
    const listed = new Set<string>()
    let entries = 0
    const lines = text.split("\n")
    for (const [index, line] of lines.entries()) {
      if (line === "") continue
      const at = `line ${index + 1}`
      const match = SUM_LINE.exec(line)
      if (match === null) {
        findings.push({
          id: "KIT_SUMS.line",
          level: "error",
          path: relative,
          message: `${at} is not a sha256sum line: 64 lowercase hex digits, two spaces, then the file's bare name`,
          fix: "Write each line as sha256sum writes it, then run sha256sum -c SHA256SUMS in the download folder.",
        })
        continue
      }
      entries += 1
      const name = match[2]!
      if (name.startsWith("./")) {
        findings.push({
          id: "KIT_SUMS.prefix",
          level: "error",
          path: relative,
          message: `${at} names "./${name.slice(2)}", which sha256sum -c cannot find in the download folder`,
          fix: "Write the bare file name, with no ./ prefix.",
        })
        continue
      }
      if (name.includes("/") || name.includes("\\") || name === "." || name === ".." || name.trim() !== name) {
        findings.push({
          id: "KIT_SUMS.name",
          level: "error",
          path: relative,
          message: `${at} names "${name}", not a bare file name in the download folder`,
          fix: "Write the bare file name, with no directory or trailing space.",
        })
        continue
      }
      if (listed.has(name)) {
        findings.push({
          id: "KIT_SUMS.duplicate",
          level: "error",
          path: relative,
          message: `${at} lists "${name}" again`,
          fix: "Name each released file once.",
        })
        continue
      }
      listed.add(name)
    }
    if (entries === 0) {
      findings.push({
        id: "KIT_SUMS.empty",
        level: "error",
        path: relative,
        message: "SHA256SUMS lists no file",
        fix: "List every released file by its bare name.",
      })
    }
    for (const signature of minisigFiles(dirname(file))) {
      if (listed.has(signature)) continue
      findings.push({
        id: "KIT_SUMS.minisig",
        level: "error",
        path: relative,
        message: `${signature} is beside SHA256SUMS and is not listed`,
        fix: "List the signature by its bare name, or do not ship the signature.",
      })
    }
  }
  return findings
}
