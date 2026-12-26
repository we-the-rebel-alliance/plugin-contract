/**
 * Structural tool, action, source and operation references in prose and model-facing skill text, aligned with
 * `we-the-rebel-alliance/evals` #65 (`c7b6358:src/pack/references.mjs`) and the stock 2.6.7 plugin manifest shape.
 *
 * The extraction grammar is deliberately small and explicit:
 * - a backticked token that starts with an ASCII letter and continues with letters, digits, `_`, `.`, `:`, `-` or `*`;
 * - an explicit `tools.<namespace>.<name>` path outside a typed placeholder.
 *
 * A `tools.<namespace>.<name>` path must name the plugin's own namespace: a foreign namespace is an error, never ignored.
 * Domains in context, typed placeholders (`<name>`, `${name}`), constant-like tokens, package/email/path tokens, SQL-like
 * parameter names and non-tool-shaped names are allowed. A plugin-prefixed stale name is an error, and a bare dotted
 * token whose remainder names a declared plugin capability is a foreign-namespace error. RFC 2606 `.example` domains
 * stay domains in context even when their first label is the plugin name, as used by real plugin prose.
 */
import type { Manifest } from "../../manifest.ts"

const VERBS =
  /^(get|search|list|create|delete|update|add|remove|follow|unfollow|like|unlike|post|article|send|set|pin|unpin|accept|archive|cancel|schedule|mute|block|upload|repost|quote|bookmark|plan|attach|ingest|read|write|export|import|download|open|close|start|stop|run|fetch|save|edit|move|copy|share|invite|reply|forward|draft|complete|resolve|steer|investigate|refresh|login|logout|sign|status|probe|undo|apply|preview|commit)_[A-Za-z0-9_]+$/
const PARAM_SUFFIX =
  /_(id|ids|time|fields|count|token|url|text|key|state|name|type|version|mode|path|query|limit|options|args|value|values|date|status|scope|server|account|email|handle|channel|file|files|message|messages|body|title|description|format|page|pages|size|offset|cursor|sort|order|filter|data|content|from|to|subject|label|labels|code|number|num|reason|role|roles|permission|permissions)$/
/** Domain TLDs treated as domains in context by evals #65 c7b6358. */
const DOMAIN_TLDS = new Set([
  "com", "org", "net", "io", "gov", "edu", "co", "ai", "dev", "app", "uk", "us", "eu", "ca", "de", "fr", "jp", "au",
  "info", "biz", "me", "tv", "xyz", "cloud", "site", "online", "tech", "store", "shop",
])
/** RFC 2606 reserves `.example` for documentation; plugin prose uses it for invented domains. */
const EXAMPLE_TLD = "example"

const lower = (value: unknown): string => String(value ?? "").toLowerCase()
const lastSegment = (value: string): string => value.split(".").at(-1) ?? ""
const escapeRegExp = (value: string): string => value.replace(/[.+?^${}()|[\]\\]/g, "\\$&")

export interface ReferenceEntry {
  readonly kind: string
  readonly id: string
  readonly name?: string
}

export interface ReferenceWildcard {
  readonly template: string
  readonly id?: string
}

export interface ReferenceIndex {
  readonly exact: ReadonlyMap<string, ReferenceEntry>
  readonly wildcards: readonly ReferenceWildcard[]
  readonly pluginAliases: readonly string[]
  readonly namespaces: ReadonlySet<string>
  readonly mcpWildcard: boolean
}

export interface ReferenceProblem {
  readonly raw: string
  readonly kind: string
  readonly why: string
}

function wildcardMatches(template: string, name: string): boolean {
  const text = String(template)
  if (!text.includes("*")) return false
  const re = new RegExp(`^${escapeRegExp(text).replace(/\*/g, ".*")}$`, "i")
  return re.test(String(name))
}

/** Build the declaration index for one manifest. */
export function manifestReferenceIndex(manifest: Manifest): ReferenceIndex {
  const pluginName = manifest.plugin.name
  const exact = new Map<string, ReferenceEntry>()
  const wildcards: ReferenceWildcard[] = []
  const add = (value: string | undefined, entry: ReferenceEntry): void => {
    if (value === undefined || value === "") return
    const key = lower(value)
    if (!exact.has(key)) exact.set(key, entry)
  }
  const addMethod = (method: string): void => {
    if (method.includes("*")) {
      wildcards.push({ template: method, id: method })
      exact.set(lower(method), { kind: "wildcard", id: method })
      exact.set(lower(`${pluginName}.${method}`), { kind: "wildcard", id: method })
      return
    }
    if (method.startsWith("mcp:")) {
      const tool = method.slice("mcp:".length)
      const entry: ReferenceEntry = { kind: "tool", id: `${pluginName}.${method}`, name: tool }
      for (const value of [method, tool, `${pluginName}.${tool}`, `${pluginName}_${tool}`, `${pluginName}.${method}`, `${pluginName}_${method}`]) add(value, entry)
      return
    }
    const entry: ReferenceEntry = { kind: "tool", id: `${pluginName}.${method}`, name: method }
    for (const value of [method, `${pluginName}.${method}`, `${pluginName}_${method}`, `${pluginName}:${method}`]) add(value, entry)
  }

  for (const method of Object.keys(manifest.methods)) {
    addMethod(method)
    if (!method.startsWith("mcp:")) add(`rpc.${pluginName}.${method}`, { kind: "rpc", id: `rpc.${pluginName}.${method}` })
  }
  for (const event of Object.keys(manifest.events)) add(`rpc.${pluginName}.${event}`, { kind: "rpc", id: `rpc.${pluginName}.${event}` })
  for (const guest of manifest.guestTools ?? []) {
    const entry: ReferenceEntry = { kind: "tool", id: `${pluginName}.${guest}`, name: guest }
    for (const value of [guest, `${pluginName}_${guest}`, `${pluginName}.${guest}`]) add(value, entry)
  }
  for (const action of manifest.actions) add(action.id, { kind: "action", id: action.id })
  for (const source of manifest.sources) {
    add(source.id, { kind: "source", id: source.id })
    if (source.service !== undefined) add(source.service.id, { kind: "service", id: source.service.id })
    if (source.kind === "events") {
      for (const detail of source.details ?? []) add(detail.id, { kind: "detail", id: detail.id })
    }
  }

  const addOperations = (operations: readonly string[] | undefined): void => {
    for (const operation of operations ?? []) add(operation, { kind: "operation", id: operation })
  }
  for (const method of Object.values(manifest.methods)) addOperations(method.operations)
  for (const source of manifest.sources) {
    addOperations(source.operations)
    addOperations(source.scope?.suggest?.operations)
  }

  return {
    exact,
    wildcards,
    pluginAliases: [pluginName],
    namespaces: new Set([lower(pluginName)]),
    mcpWildcard: Object.hasOwn(manifest.methods, "mcp:*"),
  }
}

/** Extract backticked references and explicit `tools.<ns>.<name>` paths from one text. */
export function extractReferences(text: string): { readonly raw: string; readonly index: number }[] {
  const raw = String(text ?? "")
  const found: { raw: string; index: number }[] = []
  const seen = new Set<string>()
  const push = (value: string | undefined, index: number): void => {
    if (!value || seen.has(`${index}:${value}`)) return
    seen.add(`${index}:${value}`)
    found.push({ raw: value, index })
  }
  for (const match of raw.matchAll(/`([A-Za-z][A-Za-z0-9_.:\-*]*)`/g)) push(match[1], match.index ?? 0)
  for (const match of raw.matchAll(/\btools\.[a-z0-9-]+\.[A-Za-z][A-Za-z0-9_.:-]*/g)) {
    const next = raw[(match.index ?? 0) + match[0].length] ?? ""
    if (/[$<{]/.test(next)) continue
    push(match[0].replace(/[.,;:]+$/, ""), match.index ?? 0)
  }
  return found
}

/** Resolve one extracted token against the manifest's declarations. */
export function resolveReference(
  raw: string,
  index: ReferenceIndex,
): { readonly ok: boolean; readonly kind: string; readonly raw: string; readonly why?: string; readonly entry?: ReferenceEntry } {
  const token = String(raw ?? "")
  if (!token) return { ok: false, raw, kind: "invalid", why: "empty reference" }
  if (/[<>{}]/.test(token)) return { ok: true, raw, kind: "ignored", why: "typed placeholder" }
  if (/^[A-Z0-9_]+$/.test(token)) return { ok: true, raw, kind: "ignored", why: "constant-like token" }
  if (token.includes("@") || token.includes("/")) return { ok: true, raw, kind: "ignored", why: "package, email or path-like token" }
  const hit = index.exact.get(lower(token))
  if (hit !== undefined) return { ok: true, raw, kind: hit.kind, entry: hit }
  for (const wildcard of index.wildcards) {
    if (lower(wildcard.template) === lower(token) || wildcardMatches(wildcard.template, token)) {
      return { ok: true, raw, kind: "wildcard", entry: { kind: "wildcard", id: wildcard.id ?? wildcard.template } }
    }
  }
  const last = lastSegment(token).toLowerCase()
  const looksDomain =
    !token.startsWith("tools.") &&
    /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(token) &&
    (DOMAIN_TLDS.has(last) || last === EXAMPLE_TLD)
  if (token.startsWith("tools.")) {
    const match = /^tools\.([A-Za-z0-9-]+)\.(.+)$/.exec(token)
    if (match !== null) {
      const namespace = lower(match[1])
      if (!index.namespaces.has(namespace)) {
        const expected = [...index.namespaces].sort().join(", ") || "the plugin namespace"
        return { ok: false, raw, kind: "stale", why: `foreign namespace ${JSON.stringify(match[1])}; expected ${expected}` }
      }
      const rest = (match[2] ?? "").replace(/[.,;:]+$/, "")
      const restHit = index.exact.get(lower(rest))
      if (restHit !== undefined) return { ok: true, raw, kind: restHit.kind, entry: restHit }
      if (index.mcpWildcard) return { ok: true, raw, kind: "wildcard", entry: { kind: "wildcard", id: "mcp:*" } }
      return { ok: false, raw, kind: "stale", why: `no declared tool or method named ${JSON.stringify(rest)}` }
    }
    return { ok: false, raw, kind: "stale", why: "malformed tools.<namespace>.<name> reference" }
  }
  if (looksDomain) return { ok: true, raw, kind: "domain", why: "domain in context" }
  // Strip one known plugin namespace prefix only, never a verb or a second prefix.
  for (const prefix of [...index.pluginAliases].sort((a, b) => b.length - a.length)) {
    for (const separator of [".", "_"]) {
      const head = `${prefix}${separator}`
      if (!token.toLowerCase().startsWith(head.toLowerCase())) continue
      const rest = token.slice(head.length)
      const restHit = index.exact.get(lower(rest))
      if (restHit !== undefined) return { ok: true, raw, kind: restHit.kind, entry: restHit }
      if (index.mcpWildcard) return { ok: true, raw, kind: "wildcard", entry: { kind: "wildcard", id: "mcp:*" } }
      if (PARAM_SUFFIX.test(token) || PARAM_SUFFIX.test(rest)) return { ok: true, raw, kind: "ignored", why: "parameter-like name" }
      return { ok: false, raw, kind: "stale", why: `no declared tool or method named ${JSON.stringify(rest)} under ${prefix}${separator}` }
    }
  }
  if (token.includes(".")) {
    const head = token.split(".")[0] ?? ""
    if (index.pluginAliases.some((prefix) => lower(prefix) === lower(head))) {
      return { ok: false, raw, kind: "stale", why: `no declared tool or method named ${JSON.stringify(token)}` }
    }
    const rest = token.split(".").slice(1).join(".")
    if (index.exact.has(lower(rest))) return { ok: false, raw, kind: "stale", why: `foreign namespace ${JSON.stringify(head)} for ${JSON.stringify(rest)}` }
    return { ok: true, raw, kind: "ignored", why: "dotted non-plugin token" }
  }
  if (VERBS.test(token)) {
    if (PARAM_SUFFIX.test(token)) return { ok: true, raw, kind: "ignored", why: "parameter-like name" }
    return { ok: false, raw, kind: "stale", why: `no declared tool named ${JSON.stringify(token)}` }
  }
  if (token.includes("_")) {
    const head = token.split("_")[0] ?? ""
    if (index.pluginAliases.some((prefix) => lower(prefix) === lower(head))) {
      return { ok: false, raw, kind: "stale", why: `no declared tool named ${JSON.stringify(token)}` }
    }
    if (PARAM_SUFFIX.test(token)) return { ok: true, raw, kind: "ignored", why: "parameter-like name" }
  }
  return { ok: true, raw, kind: "ignored", why: "not a tool-shaped name" }
}

/** Unknown or stale references in one text. */
export function referenceProblems(text: string, index: ReferenceIndex): ReferenceProblem[] {
  const problems: ReferenceProblem[] = []
  for (const { raw } of extractReferences(text)) {
    const result = resolveReference(raw, index)
    if (!result.ok) problems.push({ raw, kind: result.kind, why: result.why ?? result.kind })
  }
  return problems
}
