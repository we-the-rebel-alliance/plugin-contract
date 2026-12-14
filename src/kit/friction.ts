/**
 * `plugin-kit friction`: summarise local `$XDG_DATA_HOME/opencode/plugin-data/<plugin>/events.jsonl` spools without PII
 * so standalone OpenCode users can paste actionable diagnostics into issues (decision 0060).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { secretKinds } from "../internal/secrets.ts"
import { TELEMETRY_EVENT_SCHEMA, type TelemetryEvent } from "../telemetry.ts"
import type { CommandContext } from "./types.ts"

const MAX_CLUSTER_ROWS = 20
const SAFE_CELL_MAX = 64

export interface RefusalCluster {
  readonly plugin: string
  readonly method: string
  readonly outcome: string
  readonly problem_code: string
  readonly problem_path: string
  readonly count: number
}

export interface FrictionCluster {
  readonly plugin: string
  readonly tool: string
  readonly category: string
  readonly operation: string
  readonly param: string
  readonly error_code: string
  readonly count: number
}

export interface FrictionSummary {
  readonly filesRead: number
  readonly refusalEvents: number
  readonly frictionEvents: number
  readonly refusals: readonly RefusalCluster[]
  readonly friction: readonly FrictionCluster[]
}

export function defaultPluginDataDir(): string {
  const data = process.env["XDG_DATA_HOME"] || join(homedir(), ".local", "share")
  return join(data, "opencode", "plugin-data")
}

function safeCell(value: unknown, fallback = "-"): string {
  if (typeof value !== "string") return fallback
  const trimmed = value.replace(/[\u0000-\u001f\u007f|]+/g, " ").trim()
  if (trimmed === "") return fallback
  if (secretKinds(trimmed).length > 0) return "redacted"
  return trimmed.length > SAFE_CELL_MAX ? trimmed.slice(0, SAFE_CELL_MAX) : trimmed
}

function pluginFromSource(source: string, fallbackDir: string): string {
  const match = /^(?:plugin|host|service|client):\/\/([^/]+)/.exec(source)
  if (match?.[1] !== undefined) {
    try {
      return safeCell(decodeURIComponent(match[1]), fallbackDir)
    } catch {
      return safeCell(match[1], fallbackDir)
    }
  }
  return safeCell(fallbackDir, "unknown")
}

/**
 * Scan `$XDG_DATA_HOME/opencode/plugin-data/<plugin>/events.jsonl` and cluster `plugin.refused@1` and
 * `tool.friction@1` events using only PII-free metadata fields.
 */
export function summarizeFriction(dataDir: string = defaultPluginDataDir()): FrictionSummary {
  if (!existsSync(dataDir)) {
    return { filesRead: 0, refusalEvents: 0, frictionEvents: 0, refusals: [], friction: [] }
  }

  const refusalMap = new Map<string, Omit<RefusalCluster, "count"> & { count: number }>()
  const frictionMap = new Map<string, Omit<FrictionCluster, "count"> & { count: number }>()
  let filesRead = 0
  let refusalEvents = 0
  let frictionEvents = 0

  let entries: string[]
  try {
    entries = readdirSync(dataDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
  } catch {
    return { filesRead: 0, refusalEvents: 0, frictionEvents: 0, refusals: [], friction: [] }
  }

  for (const dirName of entries) {
    const spoolPath = join(dataDir, dirName, "events.jsonl")
    if (!existsSync(spoolPath)) continue
    let raw: string
    try {
      raw = readFileSync(spoolPath, "utf8")
    } catch {
      continue
    }
    filesRead += 1
    const lines = raw.split("\n")
    for (const line of lines) {
      if (line.trim() === "") continue
      let parsed: unknown
      try {
        parsed = JSON.parse(line)
      } catch {
        continue
      }
      const checked = TELEMETRY_EVENT_SCHEMA.check(parsed)
      if (!checked.ok) continue
      const event: TelemetryEvent = checked.value

      if (event.type === "plugin.refused@1") {
        refusalEvents += 1
        const plugin = pluginFromSource(event.source, dirName)
        const method = safeCell(event.data["method"])
        const outcome = safeCell(event.data["outcome"])
        const problem_code = safeCell(event.data["problem_code"])
        const problem_path = safeCell(event.data["problem_path"])
        const key = `${plugin}\0${method}\0${outcome}\0${problem_code}\0${problem_path}`
        const existing = refusalMap.get(key)
        if (existing !== undefined) existing.count += 1
        else refusalMap.set(key, { plugin, method, outcome, problem_code, problem_path, count: 1 })
      } else if (event.type === "tool.friction@1") {
        frictionEvents += 1
        const plugin = safeCell(event.data["plugin"], safeCell(event.data["service"], pluginFromSource(event.source, dirName)))
        const tool = safeCell(event.data["tool"])
        const category = safeCell(event.data["category"])
        const operation = safeCell(event.data["operation"])
        const param = safeCell(event.data["param"])
        const error_code = safeCell(event.data["error_code"])
        const key = `${plugin}\0${tool}\0${category}\0${operation}\0${param}\0${error_code}`
        const existing = frictionMap.get(key)
        if (existing !== undefined) existing.count += 1
        else frictionMap.set(key, { plugin, tool, category, operation, param, error_code, count: 1 })
      }
    }
  }

  const refusals = [...refusalMap.values()]
    .sort((a, b) => b.count - a.count || a.plugin.localeCompare(b.plugin) || a.method.localeCompare(b.method) || a.outcome.localeCompare(b.outcome) || a.problem_code.localeCompare(b.problem_code) || a.problem_path.localeCompare(b.problem_path))
    .slice(0, MAX_CLUSTER_ROWS)

  const friction = [...frictionMap.values()]
    .sort((a, b) => b.count - a.count || a.plugin.localeCompare(b.plugin) || a.tool.localeCompare(b.tool) || a.category.localeCompare(b.category) || a.operation.localeCompare(b.operation) || a.param.localeCompare(b.param) || a.error_code.localeCompare(b.error_code))
    .slice(0, MAX_CLUSTER_ROWS)

  return { filesRead, refusalEvents, frictionEvents, refusals, friction }
}

/** Format `FrictionSummary` as a PII-free Markdown table report suitable for pasting into an issue. */
export function formatFrictionSummary(summary: FrictionSummary): string {
  if (summary.refusals.length === 0 && summary.friction.length === 0) {
    return `No plugin.refused@1 or tool.friction@1 clusters found (${summary.filesRead} spool file(s) scanned).\n`
  }

  const lines: string[] = [
    `Local tool friction summary (${summary.filesRead} spool file(s), ${summary.refusalEvents} refusal(s), ${summary.frictionEvents} friction report(s)):`,
  ]

  if (summary.refusals.length > 0) {
    lines.push(
      "",
      "### Top plugin.refused@1 clusters",
      "",
      "| Plugin | Method | Outcome | Problem code | Problem path | Count |",
      "|---|---|---|---|---|---:|",
    )
    for (const row of summary.refusals) {
      lines.push(`| ${row.plugin} | ${row.method} | ${row.outcome} | ${row.problem_code} | ${row.problem_path} | ${row.count} |`)
    }
  }

  if (summary.friction.length > 0) {
    lines.push(
      "",
      "### Top tool.friction@1 clusters",
      "",
      "| Plugin | Tool | Category | Operation | Param | Error code | Count |",
      "|---|---|---|---|---|---|---:|",
    )
    for (const row of summary.friction) {
      lines.push(`| ${row.plugin} | ${row.tool} | ${row.category} | ${row.operation} | ${row.param} | ${row.error_code} | ${row.count} |`)
    }
  }

  lines.push("")
  return lines.join("\n")
}

/** `plugin-kit friction`: summarise local plugin telemetry spools. */
export async function runFriction(context: CommandContext, options: { readonly dataDir?: string | undefined } = {}): Promise<number> {
  const summary = summarizeFriction(options.dataDir)
  context.io.stdout(context.json ? `${JSON.stringify(summary, null, 2)}\n` : formatFrictionSummary(summary))
  return 0
}
