/**
 * `plugin-kit supported`: the `SUPPORTED.md` row for this plugin.
 *
 * The matrix lives in plugin-contract, not in the plugin, so the kit prints the row a maintainer pastes there. Every
 * cell but `Wave` and `Status` comes from the plugin: the repository and the tag, the account mechanism, the sources
 * with their kind and read or output, the write classes, the signals and the suggested cadence. The two that are a
 * programme's decision rather than the plugin's are flags, with `none` and `supported` as their defaults.
 */
import type { Manifest } from "../manifest.ts"
import { cadence, list } from "./format.ts"
import { readPlugin, requireManifest } from "./plugin.ts"
import { tagOf } from "./release.ts"
import type { CommandContext } from "./types.ts"

/** The write classes a SUPPORTED.md row names, in the contract's order. */
export function writeClasses(manifest: Manifest): string[] {
  const order = ["write", "send", "share", "delete", "export", "admin"]
  const found = new Set<string>(Object.values(manifest.methods).map((method) => method.class))
  return order.filter((value) => found.has(value))
}

/** The columns of the data-source table in SUPPORTED.md, in its order. */
export const SUPPORTED_HEADERS: readonly string[] = ["Plugin", "Repository", "Tag", "Accounts", "Sources (kind: reads/output)", "Write classes", "Signals", "Suggested cadence", "Wave", "Status"]

/**
 * The released tag a row names: `beta-v0.0.N` for an exact beta version, and `none` when it has no version. The frozen
 * historical v1 matrix keeps `v<semver>` for its legacy rows; a v2 row never uses that spelling.
 */
export function tagCell(version: string | undefined): string {
  if (version === undefined) return "none"
  if (/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version)) return `v${version}`
  return tagOf(version)
}

/** The row's cells, for a test and for the JSON answer. */
export function supportedCells(
  manifest: Manifest,
  repository: string,
  version: string | undefined,
  options: { readonly wave?: string | undefined; readonly status?: string | undefined } = {},
): string[] {
  const accounts = accountsCell(manifest)
  const sources =
    manifest.sources.length === 0
      ? "none"
      : manifest.sources
          .map((source) => `${source.id} (${source.kind}: ${source.kind === "events" ? source.reads : source.output})`)
          .join(", ")
  const signals = [...new Set(manifest.sources.flatMap((source) => source.signals ?? []))].sort()
  const minutes = manifest.sources
    .map((source) => source.cadence?.suggestMinutes)
    .filter((value): value is number => value !== undefined)
  const cadenceCell = minutes.length === 0 ? "none" : cadence(Math.min(...minutes))
  return [manifest.plugin.name, `\`${repository}\``, tagCell(version), accounts, sources, list(writeClasses(manifest), String), list(signals, String), cadenceCell, options.wave ?? "none", options.status ?? "supported"]
}

/** The accounts column, read from the manifest: the mechanism, and whether it profiles each alias. */
export function accountsCell(manifest: Manifest): string {
  const info = manifest.accounts
  if (info === undefined) return "none"
  return info.profile === undefined ? info.via : `${info.via} (profile per alias)`
}

/** The row as SUPPORTED.md writes it. */
export function supportedRow(
  manifest: Manifest,
  repository: string,
  version: string | undefined,
  options: { readonly wave?: string | undefined; readonly status?: string | undefined } = {},
): string {
  return `| ${supportedCells(manifest, repository, version, options).join(" | ")} |`
}

/** `plugin-kit supported`: print the row. */
export async function runSupported(context: CommandContext, options: { readonly wave?: string | undefined; readonly status?: string | undefined } = {}): Promise<number> {
  const plugin = readPlugin(context.dir)
  const manifest = requireManifest(plugin)
  const version = typeof plugin.package.version === "string" ? plugin.package.version : undefined
  if (context.json) {
    context.io.stdout(`${JSON.stringify({ headers: SUPPORTED_HEADERS, cells: supportedCells(manifest, plugin.repository, version, options), row: supportedRow(manifest, plugin.repository, version, options) }, null, 2)}\n`)
  } else {
    context.io.stdout(`${supportedRow(manifest, plugin.repository, version, options)}\n`)
  }
  return 0
}
