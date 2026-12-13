/**
 * T0, the static gate (standard §0.2, contract §16): no model, no network, no host.
 *
 * - the namespace line (the manifest's `plugin.summary`) is at most 400 characters;
 * - every skill description is at most 300 characters, and a skill's name is in the plugin's namespace;
 * - no text names a tool the plugin does not declare (`tools.<name>.<method>` and `<name>_<method>`);
 * - a pinned method has declared evidence, and none is pinned without it;
 * - the contract's `plugin.*`/`account.*` catalogues and any declared `capabilities.telemetry` catalogue validate;
 * - the generated doc sections are current (`docs.ts`).
 */
import { createHash } from "node:crypto"
import { existsSync, readFileSync, realpathSync, readdirSync, statSync } from "node:fs"
import { join, relative, resolve, sep } from "node:path"
import type { Manifest } from "../../manifest.ts"
import { ACCOUNT_CATALOGUE, CORE_CATALOGUE, PLUGIN_CATALOGUE, validateBrickCatalogue, type BrickCatalogue } from "../../telemetry.ts"
import { docsFindings } from "./docs.ts"
import { error, warning, type Finding } from "./report.ts"

export const NAMESPACE_LINE_MAX = 400
export const SKILL_DESCRIPTION_MAX = 300

export interface Skill {
  readonly file: string
  readonly name?: string
  readonly description?: string
}

function frontMatter(text: string): string | undefined {
  const lines = text.replace(/\r\n/g, "\n").split("\n")
  if (lines[0]?.trim() !== "---") return undefined
  const end = lines.indexOf("---", 1)
  if (end < 0) return undefined
  return lines.slice(1, end).join("\n")
}

function field(text: string, key: string): string | undefined {
  const lines = text.split("\n")
  const at = lines.findIndex((line) => new RegExp(`^${key}\\s*:`).test(line))
  if (at < 0) return undefined
  const first = (lines[at] ?? "").replace(new RegExp(`^${key}\\s*:\\s*`), "").trim()
  const block = ["|", ">", "|-", ">-", "|+", ">+"]
  if (first !== "" && !block.includes(first)) {
    const parts = [unquote(first)]
    for (const line of lines.slice(at + 1)) {
      if (line.trim() === "") continue
      if (!/^\s/.test(line)) break
      parts.push(line.trim())
    }
    return parts.join(" ")
  }
  const body: string[] = []
  for (const line of lines.slice(at + 1)) {
    if (line.trim() !== "" && !/^\s/.test(line)) break
    body.push(line.replace(/^\s{2}/, ""))
  }
  const folded = first.startsWith(">")
  const joined = folded ? body.map((line) => line.trim()).filter((line) => line !== "").join(" ") : body.join("\n").trim()
  return unquote(joined)
}

function unquote(value: string): string {
  const trimmed = value.trim()
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) return trimmed.slice(1, -1)
  return trimmed
}

export function skillsOf(directory: string): Skill[] {
  const root = join(directory, "skills")
  const found: Skill[] = []
  const walk = (at: string): void => {
    for (const entry of readdirSync(at).sort()) {
      const path = join(at, entry)
      if (statSync(path).isDirectory()) {
        walk(path)
        continue
      }
      if (entry !== "SKILL.md") continue
      const text = readFileSync(path, "utf8")
      const matter = frontMatter(text) ?? ""
      const name = field(matter, "name")
      const description = field(matter, "description")
      found.push({ file: relative(directory, path), ...(name === undefined ? {} : { name }), ...(description === undefined ? {} : { description }) })
    }
  }
  if (existsSync(root) && statSync(root).isDirectory()) walk(root)
  return found
}

function proseFiles(directory: string): string[] {
  const found: string[] = []
  for (const entry of ["AGENTS.md", "README.md", "SUPPORTED.md"]) {
    if (existsSync(join(directory, entry))) found.push(entry)
  }
  const docs = join(directory, "docs")
  if (existsSync(docs) && statSync(docs).isDirectory()) {
    const walk = (at: string): void => {
      for (const entry of readdirSync(at).sort()) {
        const path = join(at, entry)
        if (statSync(path).isDirectory()) walk(path)
        else if (entry.endsWith(".md")) found.push(relative(directory, path))
      }
    }
    walk(docs)
  }
  for (const skill of skillsOf(directory)) found.push(skill.file)
  return [...new Set(found)]
}

function namedTools(text: string, plugin: string, underscored: boolean): string[] {
  const named: string[] = []
  const dotted = new RegExp(`tools\\.${plugin}\\.([a-z][a-z0-9_]*)`, "g")
  for (const match of text.matchAll(dotted)) named.push(match[1] ?? "")
  if (underscored) {
    const bare = new RegExp(`\\b${plugin}(?:-[a-z0-9]+)?_([a-z][a-z0-9_]*)`, "g")
    for (const match of text.matchAll(bare)) named.push(match[1] ?? "")
  }
  return named
}

function pinnedEvidence(directory: string): Record<string, unknown> {
  try {
    const value = JSON.parse(readFileSync(join(directory, "fixtures", "conformance.json"), "utf8")) as { pinned?: unknown }
    return value.pinned !== null && typeof value.pinned === "object" && !Array.isArray(value.pinned) ? (value.pinned as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Read and validate a plugin's own `capabilities.telemetry` catalogue on disk, returning the parsed catalogue or findings. */
export function loadPluginTelemetryCatalogue(
  directory: string,
  manifest: Manifest,
): { readonly catalogue?: BrickCatalogue | undefined; readonly findings: readonly Finding[] } {
  const findings: Finding[] = []
  for (const [label, builtin] of [
    ["plugin.*", PLUGIN_CATALOGUE],
    ["account.*", ACCOUNT_CATALOGUE],
    ["core.*", CORE_CATALOGUE],
  ] as const) {
    const checked = validateBrickCatalogue(builtin)
    if (!checked.ok) {
      findings.push(
        error("T0.telemetry-catalogue", `the contract's ${label} catalogue failed validation: ${checked.problems.map((p) => p.message).join("; ")}`, {
          path: "telemetry/catalogue.json",
        }),
      )
    }
  }

  const telemetry = manifest.telemetry
  if (telemetry === undefined) return { findings }

  const path = telemetry.catalogue
  const rootReal = realpathSync(directory)
  const target = resolve(rootReal, path)
  if (target !== rootReal && !target.startsWith(`${rootReal}${sep}`)) {
    findings.push(error("T0.telemetry-catalogue", `capabilities.telemetry.catalogue (${path}) escapes the package directory`, { path: "capabilities.telemetry.catalogue" }))
    return { findings }
  }
  if (!existsSync(target)) {
    findings.push(error("T0.telemetry-catalogue", `capabilities.telemetry.catalogue names ${path}, which does not exist`, { path: "capabilities.telemetry.catalogue", fix: `Write the plugin's brick catalogue at ${path}.` }))
    return { findings }
  }
  const targetReal = realpathSync(target)
  if (targetReal !== rootReal && !targetReal.startsWith(`${rootReal}${sep}`)) {
    findings.push(error("T0.telemetry-catalogue", `capabilities.telemetry.catalogue (${path}) resolves outside the package directory`, { path: "capabilities.telemetry.catalogue" }))
    return { findings }
  }

  let bytes: Buffer
  try {
    bytes = readFileSync(targetReal)
  } catch {
    findings.push(error("T0.telemetry-catalogue", `capabilities.telemetry.catalogue (${path}) could not be read`, { path: "capabilities.telemetry.catalogue" }))
    return { findings }
  }

  if (telemetry.sha256 !== undefined) {
    const actualHash = createHash("sha256").update(bytes).digest("hex")
    if (actualHash !== telemetry.sha256) {
      findings.push(
        error("T0.telemetry-catalogue", `${path} has SHA-256 ${actualHash}, which does not match capabilities.telemetry.sha256 (${telemetry.sha256})`, {
          path: "capabilities.telemetry.sha256",
          fix: `Update capabilities.telemetry.sha256 to ${actualHash}.`,
        }),
      )
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(bytes.toString("utf8"))
  } catch {
    findings.push(error("T0.telemetry-catalogue", `${path} is not valid JSON`, { path }))
    return { findings }
  }

  const validated = validateBrickCatalogue(parsed, { allowPluginNamespace: manifest.plugin.name })
  if (!validated.ok) {
    for (const problem of validated.problems) {
      findings.push(error("T0.telemetry-catalogue", `${path} ${problem.path}: ${problem.message}`, { path, fix: "Fix the brick catalogue to match catalogue.v2.schema.json." }))
    }
    return { findings }
  }

  const doc = parsed as BrickCatalogue
  const expectedNamespace = `plugin.${manifest.plugin.name}`
  if (doc.namespace !== expectedNamespace) {
    findings.push(
      error("T0.telemetry-catalogue", `${path} declares namespace "${doc.namespace}", not "${expectedNamespace}" (plugin events must be plugin.${manifest.plugin.name}.<event>@<version>)`, {
        path,
        fix: `Set namespace to "${expectedNamespace}" and prefix every event type with "${expectedNamespace}.".`,
      }),
    )
    return { findings }
  }

  return { catalogue: doc, findings }
}

/** T0: every static gate, one finding each. */
export function staticFindings(directory: string, manifest: Manifest, options: { readonly namespace?: string | undefined; readonly record?: boolean | undefined } = {}): Finding[] {
  const findings: Finding[] = []
  const name = manifest.plugin.name
  const line = options.namespace
  if (line !== undefined) {
    if (line.length > NAMESPACE_LINE_MAX) {
      findings.push(
        error("T0.namespace-length", `the registered namespace line is ${line.length} characters, over the ${NAMESPACE_LINE_MAX}-character budget`, {
          path: "src/index.ts",
          fix: `Cut the namespace description to ${NAMESPACE_LINE_MAX} characters or fewer.`,
        }),
      )
    }
    if (/[\r\n]/.test(line)) findings.push(error("T0.namespace-length", "the registered namespace line is more than one line", { path: "src/index.ts", fix: "Write the namespace description as one line." }))
  } else {
    findings.push(warning("T0.namespace-unmeasured", "the registered namespace line was not measured, because no real host run happened", { fix: "Record the namespace text with plugin-kit record, or run plugin-kit check, whose T1 reading measures it live." }))
  }

  const skills = skillsOf(directory)
  if (skills.length === 0) {
    findings.push(warning("T0.skills-missing", `${name} ships no skills/<name>/SKILL.md`, { path: "skills", fix: `Add skills/${name}/SKILL.md, with a description of at most ${SKILL_DESCRIPTION_MAX} characters.` }))
  }
  for (const skill of skills) {
    const where = skill.name === undefined ? skill.file : `${skill.name} (${skill.file})`
    if (skill.description === undefined) {
      findings.push(error("T0.skill-length", `${where} has no description, and a skill's description is what an agent reads first`, { path: skill.file, fix: "Add a description to the SKILL.md front matter." }))
    } else if (skill.description.length > SKILL_DESCRIPTION_MAX) {
      findings.push(
        error("T0.skill-length", `${where}'s description is ${skill.description.length} characters, over the ${SKILL_DESCRIPTION_MAX}-character budget`, {
          path: skill.file,
          fix: `Cut the description to ${SKILL_DESCRIPTION_MAX} characters or fewer.`,
        }),
      )
    }
    const which = skill.name ?? skill.file.split("/").at(-2) ?? ""
    if (which !== name && !which.startsWith(`${name}-`)) {
      findings.push(error("T0.skill-name", `${where} is outside the namespace ${name}: a skill is ${name} or ${name}-<topic>`, { path: skill.file, fix: `Rename the skill to ${name} or ${name}-<topic>.` }))
    }
  }

  const declared = new Set(Object.keys(manifest.methods).filter((method) => !method.startsWith("mcp:")))
  const mcpWildcard = Object.hasOwn(manifest.methods, "mcp:*")
  const mcpTools = new Set(Object.keys(manifest.methods).filter((method) => method.startsWith("mcp:") && method !== "mcp:*").map((method) => method.slice("mcp:".length)))
  const guestTools = new Set(manifest.guestTools ?? [])
  const known = (method: string): boolean => declared.has(method) || mcpTools.has(method) || mcpWildcard || guestTools.has(method)
  const seen = new Set<string>()
  for (const file of proseFiles(directory)) {
    const text = readFileSync(join(directory, file), "utf8")
    for (const method of namedTools(text, name, file.startsWith("skills/"))) {
      if (known(method)) continue
      if (seen.has(`${file}\u0000${method}`)) continue
      seen.add(`${file}\u0000${method}`)
      findings.push(
        error("T0.tools", `${file} names the tool ${name}_${method}, and capabilities.methods declares no ${method}`, {
          path: file,
          fix: `Name a declared method as tools.${name}.<method>, or declare ${method} in capabilities.methods.`,
        }),
      )
    }
  }
  for (const method of line === undefined ? [] : namedTools(line, name, false)) {
    if (known(method)) continue
    findings.push(error("T0.tools", `the namespace line names the tool ${name}_${method}, which capabilities.methods does not declare`, { path: "src/index.ts" }))
  }

  const evidence = pinnedEvidence(directory)
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (item.pinned !== true) continue
    const reason = evidence[method]
    if (typeof reason === "string" && reason.trim() !== "") continue
    findings.push(
      (options.record === true ? warning : error)("T0.pinned", `${method} is pinned, and nothing declares the session data that shows most sessions call it`, {
        path: "capabilities.methods." + method,
        fix: `Add "pinned": { "${method}": "<the evidence>" } to fixtures/conformance.json, or unpin it.`,
      }),
    )
  }

  findings.push(...loadPluginTelemetryCatalogue(directory, manifest).findings)
  findings.push(...docsFindings(directory, manifest))
  return findings
}
