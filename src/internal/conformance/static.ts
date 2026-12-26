/**
 * T0, the static gate (standard §0.2, contract §16): no model, no network, no host.
 *
 * - the namespace line (the manifest's `plugin.summary`) is at most 400 characters;
 * - every supported skill is top-level `skills/<id>/SKILL.md` in a visible, non-ignored directory; a symlinked or
 *   non-directory `skills` root, root `.md` files, visible top-level directories without `SKILL.md`, nested skills,
 *   hidden or ignored directories (with or without a `SKILL.md`), symlinks and duplicate ids are refused, while a
 *   nested `SKILL.md` inside a top-level skill is a supporting resource (aligned with evals #65 c7b6358 strict layout,
 *   and stricter than stock 2.6.7 discovery);
 * - every skill file is valid UTF-8 and its YAML front matter parses strictly, its declared `name` is a genuine string
 *   equal to its directory id, its description is a genuine non-empty single line of at most 300 characters, and the
 *   id and name stay in the plugin's namespace (aligned with evals #65 c7b6358 on UTF-8 and non-string fields, and
 *   stricter than stock on name fallback and empty descriptions);
 * - no text names a tool, action, source or operation the manifest does not declare; every supporting skill resource
 *   is scanned, foreign `tools.<namespace>.<name>` paths are refused, and the valid reference forms and examples of
 *   evals #65 c7b6358 are preserved (`references.ts`);
 * - a pinned method has declared evidence, and none is pinned without it;
 * - the contract's `plugin.*`/`account.*` catalogues and any declared `capabilities.telemetry` catalogue validate;
 * - the generated doc sections are current (`docs.ts`).
 */
import { isUtf8 } from "node:buffer"
import { createHash } from "node:crypto"
import { existsSync, lstatSync, readFileSync, realpathSync, readdirSync } from "node:fs"
import { basename, join, relative, resolve, sep } from "node:path"
import type { Manifest } from "../../manifest.ts"
import { ACCOUNT_CATALOGUE, CORE_CATALOGUE, PLUGIN_CATALOGUE, validateBrickCatalogue, type BrickCatalogue } from "../../telemetry.ts"
import { docsFindings } from "./docs.ts"
import { parseStrictFrontmatter, stripOneTerminalLineBreak } from "./frontmatter.ts"
import { manifestReferenceIndex, referenceProblems } from "./references.ts"
import { error, warning, type Finding } from "./report.ts"

export const NAMESPACE_LINE_MAX = 400
export const SKILL_DESCRIPTION_MAX = 300

/** Directory names the stock 2.6.7 SkillScan ignores everywhere. */
const IGNORED_DIRECTORIES = new Set(["node_modules", ".git", ".venv", "venv", "__pycache__"])

export interface Skill {
  readonly file: string
  /** The skill id OpenCode loads from a top-level directory name. */
  readonly id?: string
  /** The name the front matter declares; undefined when absent or not a string. */
  readonly name?: string
  readonly description?: string
  /** The body after the front matter, when it parsed. */
  readonly body?: string
  /** Why the front matter could not be parsed, or undefined when it parsed. */
  readonly problem?: string
}

interface LayoutProblem {
  readonly file: string
  readonly message: string
  readonly fix: string
}

/** One line from a parser error, cut so a malformed skill cannot flood a report. */
function frontmatterProblem(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String(cause)
  return message.split("\n")[0]?.slice(0, 160) ?? "the YAML parser rejected it"
}

function pathKind(path: string): "file" | "directory" | "symlink" | "other" | "missing" {
  try {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink()) return "symlink"
    if (stat.isDirectory()) return "directory"
    if (stat.isFile()) return "file"
    return "other"
  } catch {
    return "missing"
  }
}

function ignoredSkillEntry(entry: string): boolean {
  return entry.startsWith(".") || IGNORED_DIRECTORIES.has(entry)
}

function readSkill(directory: string, id: string, file: string, path: string): Skill {
  const bytes = readFileSync(path)
  if (!isUtf8(bytes)) return { file, id, problem: "SKILL.md must be UTF-8" }
  const text = bytes.toString("utf8")
  let fields: Readonly<Record<string, unknown>>
  let body: string
  try {
    const parsed = parseStrictFrontmatter(text)
    fields = parsed.fields
    body = parsed.body
  } catch (cause) {
    const message = frontmatterProblem(cause)
    const problem = message.startsWith("missing YAML frontmatter") || message.startsWith("malformed YAML frontmatter")
      ? message
      : message.startsWith("YAML frontmatter must be")
        ? message
        : `front matter is not valid YAML: ${message}`
    return { file, id, problem }
  }
  const rawName = fields["name"]
  const rawDescription = fields["description"]
  if (rawName !== undefined && typeof rawName !== "string") {
    return { file, id, problem: "name in front matter must be a string" }
  }
  if (rawDescription !== undefined && typeof rawDescription !== "string") {
    return { file, id, problem: "description in front matter must be a string" }
  }
  // A valid folded block takes one terminal YAML line break. Strip only that one, never internal newlines.
  const description = typeof rawDescription === "string" ? stripOneTerminalLineBreak(rawDescription) : undefined
  return {
    file,
    id,
    ...(typeof rawName === "string" ? { name: rawName } : {}),
    ...(description === undefined ? {} : { description }),
    body,
  }
}

/**
 * Read the supported top-level skills and report layout features stock 2.6.7 or evals c7b6358 would discover
 * differently. Stock scans root `.md` files and nested `SKILL.md` recursively (stopping inside a directory that already
 * has `SKILL.md`), ignores hidden/ignored directories, and keys skills by the containing directory basename. The strict
 * layout matches evals c7b6358: a missing `skills` root is empty, an existing non-directory or symlinked root is an
 * error, and only visible top-level `skills/<id>/SKILL.md` directories are accepted. Hidden or ignored top-level
 * directories are refused even without `SKILL.md`; nested `SKILL.md` under an accepted skill is a resource.
 */
function scanSkills(directory: string): { readonly skills: Skill[]; readonly layout: LayoutProblem[] } {
  const root = join(directory, "skills")
  const skills: Skill[] = []
  const layout: LayoutProblem[] = []
  const candidates = new Map<string, string[]>()
  const addCandidate = (id: string, file: string): void => {
    const files = candidates.get(id)
    if (files === undefined) candidates.set(id, [file])
    else files.push(file)
  }
  const rootKind = pathKind(root)
  if (rootKind === "missing") return { skills, layout }
  if (rootKind !== "directory") {
    layout.push({
      file: "skills",
      message: rootKind === "symlink"
        ? "skills is a symbolic link; it must be an ordinary directory in the package"
        : "skills is not a directory; it must be an ordinary directory in the package",
      fix: "Replace skills with an ordinary directory holding top-level skills/<id>/SKILL.md directories.",
    })
    return { skills, layout }
  }

  const scanNested = (at: string, rel: string): void => {
    let entries: string[]
    try {
      entries = readdirSync(at).sort()
    } catch {
      return
    }
    if (entries.includes("SKILL.md")) {
      const markerKind = pathKind(join(at, "SKILL.md"))
      if (markerKind === "file") {
        const file = `${rel}/SKILL.md`
        const id = basename(at)
        addCandidate(id, file)
        layout.push({
          file,
          message: `${file} is a nested skill; only top-level skills/<id>/SKILL.md is supported`,
          fix: `Move it to skills/${id}/SKILL.md or keep it as a supporting resource inside a top-level skill.`,
        })
        return
      }
      if (markerKind === "symlink") {
        const file = `${rel}/SKILL.md`
        layout.push({
          file,
          message: `${file} is a symbolic link; skills must be ordinary files in the package`,
          fix: "Replace the symbolic link with the skill file it points to.",
        })
        return
      }
    }
    for (const entry of entries) {
      if (entry === "SKILL.md") continue
      const child = join(at, entry)
      const relChild = `${rel}/${entry}`
      const kind = pathKind(child)
      if (kind === "symlink") {
        layout.push({
          file: relChild,
          message: `${relChild} is a symbolic link; skills and their supporting resources must be ordinary files in the package`,
          fix: "Replace the symbolic link with the file or directory it points to.",
        })
        continue
      }
      if (kind === "directory") scanNested(child, relChild)
    }
  }

  for (const entry of readdirSync(root).sort()) {
    const at = join(root, entry)
    const rel = `skills/${entry}`
    const kind = pathKind(at)
    if (kind === "symlink") {
      layout.push({
        file: rel,
        message: `${rel} is a symbolic link; skills and their supporting resources must be ordinary files in the package`,
        fix: "Replace the symbolic link with the file or directory it points to.",
      })
      continue
    }
    if (kind === "file" && entry.endsWith(".md")) {
      const id = entry === "SKILL.md" ? basename(root) : basename(entry, ".md")
      addCandidate(id, rel)
      layout.push({
        file: rel,
        message: `${rel} is a top-level skill file; only skills/<id>/SKILL.md is supported, and stock OpenCode would discover this as a separate skill`,
        fix: `Move the content into skills/${id}/SKILL.md with matching front matter, or remove the file.`,
      })
      continue
    }
    if (kind !== "directory") continue
    if (ignoredSkillEntry(entry)) {
      layout.push({
        file: rel,
        message: `${rel} is a hidden or ignored directory; skills must be top-level and visible`,
        fix: "Move the skill to a visible top-level skills/<id>/SKILL.md directory, or remove the directory.",
      })
      continue
    }
    const skillPath = join(at, "SKILL.md")
    const skillKind = pathKind(skillPath)
    if (skillKind === "file") {
      const file = `${rel}/SKILL.md`
      addCandidate(entry, file)
      skills.push(readSkill(directory, entry, file, skillPath))
      const markSymlinks = (current: string, prefix: string): void => {
        let children: string[]
        try {
          children = readdirSync(current).sort()
        } catch {
          return
        }
        for (const childEntry of children) {
          const childPath = join(current, childEntry)
          const childRel = prefix === "" ? childEntry : `${prefix}/${childEntry}`
          const childKind = pathKind(childPath)
          if (childKind === "symlink") {
            layout.push({
              file: `${file.slice(0, -"SKILL.md".length)}${childRel}`,
              message: `skills/${entry}/${childRel} is a symbolic link; supporting resources must be ordinary files in the package`,
              fix: "Replace the symbolic link with the file or directory it points to.",
            })
          } else if (childKind === "directory") {
            markSymlinks(childPath, childRel)
          }
        }
      }
      markSymlinks(at, "")
      continue
    }
    if (skillKind === "symlink") {
      layout.push({
        file: `${rel}/SKILL.md`,
        message: `${rel}/SKILL.md is a symbolic link; skills must be ordinary files in the package`,
        fix: "Replace the symbolic link with the skill file it points to.",
      })
      continue
    }
    layout.push({
      file: `${rel}/SKILL.md`,
      message: skillKind === "missing"
        ? `${rel}/SKILL.md is missing; only a visible top-level skills/<id>/SKILL.md is supported`
        : `${rel}/SKILL.md is not an ordinary file; only a visible top-level skills/<id>/SKILL.md is supported`,
      fix: `Add ${rel}/SKILL.md as an ordinary file, or remove the directory.`,
    })
    scanNested(at, rel)
  }

  for (const [id, files] of candidates) {
    if (files.length < 2) continue
    layout.push({
      file: files[0] ?? `skills/${id}`,
      message: `duplicate skill id ${JSON.stringify(id)} is discovered from ${files.join(", ")}; stock OpenCode keys skills by id and one would replace the other`,
      fix: `Keep one visible top-level skills/${id}/SKILL.md and turn the other into supporting resources inside it.`,
    })
  }
  layout.sort((a, b) => a.file.localeCompare(b.file) || a.message.localeCompare(b.message))
  return { skills, layout }
}

export function skillsOf(directory: string): Skill[] {
  return [...scanSkills(directory).skills]
}

/** Files T0 scans as prose besides skill resources: AGENTS.md, README.md, SUPPORTED.md and docs/**\/*.md. */
function proseSources(directory: string, skills: readonly Skill[]): { readonly file: string; readonly text: string }[] {
  const sources: { file: string; text: string }[] = []
  const seen = new Set<string>()
  const add = (file: string, path: string): void => {
    if (seen.has(file)) return
    seen.add(file)
    sources.push({ file, text: readFileSync(path, "utf8") })
  }
  for (const entry of ["AGENTS.md", "README.md", "SUPPORTED.md"]) {
    const path = join(directory, entry)
    if (pathKind(path) === "file") add(entry, path)
  }
  const docs = join(directory, "docs")
  if (pathKind(docs) === "directory") {
    const walk = (at: string): void => {
      for (const entry of readdirSync(at).sort()) {
        const path = join(at, entry)
        const kind = pathKind(path)
        if (kind === "directory") walk(path)
        else if (kind === "file" && entry.endsWith(".md")) add(relative(directory, path).split(sep).join("/"), path)
      }
    }
    walk(docs)
  }
  const addResources = (skillId: string): void => {
    const skillRoot = join(directory, "skills", skillId)
    const walk = (at: string, prefix: string): void => {
      for (const entry of readdirSync(at).sort()) {
        const path = join(at, entry)
        const rel = prefix === "" ? entry : `${prefix}/${entry}`
        const kind = pathKind(path)
        if (kind === "directory") walk(path, rel)
        else if (kind === "file" && rel !== "SKILL.md") add(`skills/${skillId}/${rel}`, path)
        // Symbolic links are refused as T0.skill-layout and never followed or scanned.
      }
    }
    if (pathKind(skillRoot) === "directory") walk(skillRoot, "")
  }
  for (const skill of skills) {
    if (skill.id === undefined) continue
    const path = join(directory, skill.file)
    if (pathKind(path) === "file") add(skill.file, path)
    addResources(skill.id)
  }
  return sources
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

  const inventory = scanSkills(directory)
  const skills = inventory.skills
  if (skills.length === 0) {
    findings.push(warning("T0.skills-missing", `${name} ships no skills/<name>/SKILL.md`, { path: "skills", fix: `Add skills/${name}/SKILL.md, with a description of at most ${SKILL_DESCRIPTION_MAX} characters.` }))
  }
  for (const problem of inventory.layout) {
    findings.push(error("T0.skill-layout", problem.message, { path: problem.file, fix: problem.fix }))
  }
  for (const skill of skills) {
    const where = `${skill.name ?? skill.id ?? skill.file} (${skill.file})`
    if (skill.problem !== undefined) {
      findings.push(
        error("T0.skill-yaml", `${where} ${skill.problem}`, {
          path: skill.file,
          fix: "Write the skill as UTF-8 with valid YAML front matter delimited by --- lines and genuine string name and description fields.",
        }),
      )
      continue
    }
    if (skill.description === undefined) {
      findings.push(error("T0.skill-length", `${where} has no description, and a skill's description is what an agent reads first`, { path: skill.file, fix: "Add a description to the SKILL.md front matter." }))
    } else if (skill.description.trim().length === 0) {
      findings.push(
        error("T0.skill-length", `${where} has an empty description, and a skill's description is what an agent reads first`, {
          path: skill.file,
          fix: "Write a non-empty description, including inside a folded or literal block scalar.",
        }),
      )
    } else if (/[\r\n]/.test(skill.description)) {
      findings.push(
        error("T0.skill-length", `${where}'s description is more than one line, and a skill description must be one line`, {
          path: skill.file,
          fix: "Write the description as a single line or a folded > block scalar.",
        }),
      )
    } else if (skill.description.length > SKILL_DESCRIPTION_MAX) {
      findings.push(
        error("T0.skill-length", `${where}'s description is ${skill.description.length} characters, over the ${SKILL_DESCRIPTION_MAX}-character budget`, {
          path: skill.file,
          fix: `Cut the description to ${SKILL_DESCRIPTION_MAX} characters or fewer.`,
        }),
      )
    }
    const nameProblems: string[] = []
    if (skill.name === undefined) {
      nameProblems.push(`declares no name; its front matter name must equal its directory id ${JSON.stringify(skill.id ?? "")}`)
    } else if (skill.name !== skill.id) {
      nameProblems.push(`declares name ${JSON.stringify(skill.name)}, not its directory id ${JSON.stringify(skill.id ?? "")}`)
    }
    const outside = new Set(
      [skill.id, skill.name]
        .filter((value): value is string => value !== undefined)
        .filter((value) => value !== name && !value.startsWith(`${name}-`)),
    )
    if (outside.size > 0) {
      nameProblems.push(`${[...outside].map((value) => JSON.stringify(value)).join(" and ")} outside the namespace ${name}: a skill is ${name} or ${name}-<topic>`)
    }
    if (nameProblems.length > 0) {
      findings.push(
        error("T0.skill-name", `${where} ${nameProblems.join("; ")}`, {
          path: skill.file,
          fix: `Give the skill directory and front matter name one of ${name} or ${name}-<topic>, with the front matter name equal to the directory id.`,
        }),
      )
    }
  }

  const index = manifestReferenceIndex(manifest)
  const seen = new Set<string>()
  for (const source of proseSources(directory, skills)) {
    for (const problem of referenceProblems(source.text, index)) {
      if (seen.has(`${source.file}\u0000${problem.raw}`)) continue
      seen.add(`${source.file}\u0000${problem.raw}`)
      findings.push(
        error("T0.tools", `${source.file} names ${problem.raw}, which the manifest does not declare: ${problem.why}`, {
          path: source.file,
          fix: `Name a declared method as tools.${name}.<method>, or declare it in capabilities.methods, actions, sources or guestTools.`,
        }),
      )
    }
  }
  if (line !== undefined) {
    for (const problem of referenceProblems(line, index)) {
      findings.push(
        error("T0.tools", `the namespace line names ${problem.raw}, which the manifest does not declare: ${problem.why}`, {
          path: "src/index.ts",
          fix: `Name a declared method as tools.${name}.<method>, or declare it in capabilities.methods.`,
        }),
      )
    }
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
