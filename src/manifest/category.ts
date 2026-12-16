/**
 * Deterministic, vendor-neutral classification of a declared source into a semantic `SourceCategory` (contract §7, #197).
 *
 *   sourceCategoryOf(source)          // "email" | "chat" | ... | undefined
 *   resolveSourceCategory(source)     // { ok: true, category, via } | { ok: false, reason, ... }
 *
 * Precedence:
 * 1. Explicit `source.category`, when declared (`via: "declared"`).
 * 2. Unambiguous core event kind in `source.reads` (`via: "reads"`).
 * 3. Unambiguous registry snapshot shape in `source.output` (`via: "output"`).
 * 4. Generic domain words in the capability segment(s) of `source.id` after the first dot (`via: "id"`).
 * 5. Generic domain words in `source.service` (`via: "service"`).
 *
 * No vendor, product or app name appears in the token table. When two categories tie at a token tier, resolution
 * stops and returns `{ ok: false, reason: "ambiguous", candidates, via }` rather than guessing.
 */
import {
  SOURCE_CATEGORIES,
  type SourceCategory,
  type SourceCategoryResolution,
  type SourceItem,
} from "./types.ts"

/**
 * The documented generic domain vocabulary for each `SourceCategory`.
 * Every entry is a pairwise-disjoint, vendor-neutral word; plugin package names and vendor brands never belong here.
 */
export const SOURCE_CATEGORY_TOKENS: Readonly<Record<SourceCategory, readonly string[]>> = {
  email: ["email", "emails", "mail", "mails", "mailbox", "mailboxes", "imap", "smtp"],
  chat: ["chat", "chats", "channel", "channels", "dm", "dms", "messaging"],
  meeting: ["meeting", "meetings", "interview", "interviews", "recording", "recordings", "call", "calls", "transcript", "transcripts"],
  calendar: ["calendar", "calendars", "agenda", "agendas", "schedule", "schedules"],
  session: ["session", "sessions"],
  document: ["doc", "docs", "document", "documents", "page", "pages", "note", "notes", "wiki", "wikis", "envelope", "envelopes"],
  file: ["file", "files", "drive", "drives", "folder", "folders", "attachment", "attachments"],
  web: ["url", "urls", "web", "webpage", "webpages", "site", "sites", "link", "links", "bookmark", "bookmarks"],
  work: ["issue", "issues", "ticket", "tickets", "task", "tasks", "todo", "todos", "crm", "deal", "deals", "pipeline", "pipelines"],
  code: ["code", "repo", "repos", "repository", "repositories", "commit", "commits", "pr", "prs"],
  social: ["social", "post", "posts", "timeline", "timelines"],
}

/** Unambiguous mapping from core event kinds (`source.reads`) to `SourceCategory`. */
const READS_CATEGORY: Readonly<Record<string, SourceCategory>> = {
  meeting: "meeting",
  session: "session",
  bookmark: "web",
  issue: "work",
  task: "work",
  pr: "code",
  commit: "code",
  doc: "document",
  file: "file",
}

/** Unambiguous mapping from registry snapshot outputs (`source.output`) to `SourceCategory`. */
const OUTPUT_CATEGORY: Readonly<Record<string, SourceCategory>> = {
  agenda: "calendar",
  links: "web",
  note: "document",
  image: "file",
}

const TOKEN_TO_CATEGORY: ReadonlyMap<string, SourceCategory> = (() => {
  const map = new Map<string, SourceCategory>()
  for (const category of SOURCE_CATEGORIES) {
    for (const token of SOURCE_CATEGORY_TOKENS[category]) {
      map.set(token, category)
    }
  }
  return map
})()

function isSourceCategory(value: unknown): value is SourceCategory {
  return typeof value === "string" && (SOURCE_CATEGORIES as readonly string[]).includes(value)
}

function tokensOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0)
}

/** The capability segment(s) of a dotted source id (`<plugin>.<capability>`), omitting the plugin name prefix. */
function capabilityTokens(id: string): string[] {
  const dot = id.indexOf(".")
  if (dot < 0) return []
  return tokensOf(id.slice(dot + 1))
}

function serviceTokens(service: SourceItem["service"]): string[] {
  if (typeof service === "string") return tokensOf(service)
  if (service !== undefined && typeof service === "object") {
    return [...tokensOf(service.id), ...tokensOf(service.label)]
  }
  return []
}

function matchTokens(tokens: readonly string[], via: "id" | "service"): SourceCategoryResolution | undefined {
  const found = new Set<SourceCategory>()
  for (const token of tokens) {
    const category = TOKEN_TO_CATEGORY.get(token)
    if (category !== undefined) found.add(category)
  }
  if (found.size === 0) return undefined
  const candidates = SOURCE_CATEGORIES.filter((category) => found.has(category))
  if (candidates.length === 1) return { ok: true, category: candidates[0]!, via }
  return { ok: false, reason: "ambiguous", candidates, via }
}

/**
 * Resolve a source declaration into a canonical `SourceCategory` with provenance (`via`) or a fail-closed failure reason.
 */
export function resolveSourceCategory(source: SourceItem): SourceCategoryResolution {
  if (isSourceCategory(source.category)) {
    return { ok: true, category: source.category, via: "declared" }
  }
  if (source.kind === "events") {
    const fromReads = READS_CATEGORY[source.reads]
    if (fromReads !== undefined) return { ok: true, category: fromReads, via: "reads" }
  } else {
    const fromOutput = OUTPUT_CATEGORY[source.output]
    if (fromOutput !== undefined) return { ok: true, category: fromOutput, via: "output" }
  }
  const fromId = matchTokens(capabilityTokens(source.id), "id")
  if (fromId !== undefined) return fromId
  const fromService = matchTokens(serviceTokens(source.service), "service")
  if (fromService !== undefined) return fromService
  return { ok: false, reason: "unmatched" }
}

/** The canonical `SourceCategory` for a declared source, or `undefined` when unmatched or ambiguous. */
export function sourceCategoryOf(source: SourceItem): SourceCategory | undefined {
  const resolved = resolveSourceCategory(source)
  return resolved.ok ? resolved.category : undefined
}
