/**
 * `plugin-kit check`: an `AGENTS.md` link into plugin-contract must name a page the contract ships.
 *
 * The contract's docs move: the standard and the contract now live under `docs/reference/`, and a plugin's `AGENTS.md`
 * keeps the old path until someone notices. The kit knows the pages its own build shipped. `scripts/build.mjs` writes
 * every file under `docs/` into `dist/contract-pages.json`, and a source checkout reads `docs/` itself, so the check
 * never calls the network and keeps no second list to drift.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { readText } from "./files.ts"
import type { Finding } from "./types.ts"

/** The list of pages the build writes beside `dist/kit.js`. */
const PAGES_FILE = "contract-pages.json"

/** A link to a file on a branch of plugin-contract. The path is parsed from the match, at `docs/`. */
const CONTRACT_LINK = /\b(?:https?:\/\/)?(?:www\.)?github\.com\/we-the-rebel-alliance\/plugin-contract\/blob\/[^\s)"'<>\]]+/gi

/** Every file under `root/docs`, as `docs/<path>` with `/` separators, sorted. */
function walkPages(root: string): string[] {
  const found: string[] = []
  const visit = (at: string): void => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name)
      if (entry.isDirectory()) {
        visit(path)
        continue
      }
      if (entry.isFile()) found.push(relative(root, path).split(sep).join("/"))
    }
  }
  visit(join(root, "docs"))
  return found.sort()
}

/** The pages a build wrote, or undefined when the file is missing or not a list of paths. */
function readPages(file: string): readonly string[] | undefined {
  try {
    const value = JSON.parse(readFileSync(file, "utf8")) as unknown
    return Array.isArray(value) && value.every((entry) => typeof entry === "string") ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * The pages the contract ships: the source `docs/` tree when this is a checkout, otherwise the list the build wrote
 * into `dist/`. The module may be bundled into `dist/kit.js` or a chunk, so the search walks up from its own URL.
 */
export function contractPages(): readonly string[] {
  let at = dirname(fileURLToPath(import.meta.url))
  for (let level = 0; level < 5; level++) {
    // A source checkout is the truth even when a stale build sits beside it. The source module is the guard: a plugin
    // also has a docs/ tree, and its pages are not this repository's.
    if (existsSync(join(at, "src", "kit", "contract-links.ts")) && existsSync(join(at, "docs", "reference", "contract.md"))) return walkPages(at)
    for (const file of [join(at, PAGES_FILE), join(at, "dist", PAGES_FILE)]) {
      const pages = readPages(file)
      if (pages !== undefined) return pages
    }
    const parent = dirname(at)
    if (parent === at) break
    at = parent
  }
  return []
}

/** The `docs/...` path a link names, without its query or fragment, or undefined when it names no doc page. */
function linkedPath(link: string): string | undefined {
  const marker = link.toLowerCase().indexOf("/blob/")
  if (marker === -1) return undefined
  const rest = link.slice(marker + "/blob/".length)
  const match = /(?:^|\/)docs\//i.exec(rest)
  if (match === null) return undefined
  const start = match.index + (match[0].startsWith("/") ? 1 : 0)
  const path = rest.slice(start).split(/[?#]/, 1)[0]?.replace(/[.,;:]+$/, "")
  return path === undefined || path === "" ? undefined : path
}

/** The next step for a missing page: the path when its file name exists elsewhere under `docs/`. */
function nextStep(path: string, pages: readonly string[]): string {
  const name = path.slice(path.lastIndexOf("/") + 1)
  const elsewhere = pages.filter((page) => page.slice(page.lastIndexOf("/") + 1) === name)
  if (elsewhere.length === 1) return `Next step: change the link to ${elsewhere[0]}, where the page lives now.`
  if (elsewhere.length > 1) return `Next step: change the link to one of ${elsewhere.join(", ")}.`
  return "Next step: remove the link, or point it at a page the contract ships under docs/."
}

/** Every `AGENTS.md` link to a plugin-contract page the contract does not ship. */
export function contractLinkFindings(dir: string, pages: readonly string[] = contractPages()): Finding[] {
  const text = readText(join(dir, "AGENTS.md"))
  if (text === undefined || pages.length === 0) return []
  const known = new Set(pages)
  const findings: Finding[] = []
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    for (const match of line.matchAll(CONTRACT_LINK)) {
      const path = linkedPath(match[0])
      if (path === undefined || known.has(path)) continue
      findings.push({
        id: "DOCS.contract-link",
        level: "error",
        path: "AGENTS.md",
        message: `line ${index + 1} links to ${path}, which plugin-contract does not ship.`,
        fix: nextStep(path, pages),
      })
    }
  }
  return findings
}
