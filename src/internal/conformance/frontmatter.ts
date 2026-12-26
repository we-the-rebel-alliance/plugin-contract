/**
 * Strict SKILL.md YAML front matter parser, aligned with `we-the-rebel-alliance/evals` #65
 * (`c7b63586daa1621f515ab5e17965903ea6a44ae3:src/pack/skills.mjs`) on js-yaml 3.15.3.
 *
 * The grammar is the stock host's pinned js-yaml `safeLoad` with strict delimiters: a BOM is not stripped, the opening
 * line is exactly `---` followed by LF (CRLF is normalized first), a closing line is exactly `---`, and any other line
 * starting with `---` before it is malformed. The header is handed to js-yaml with its terminal line break intact so
 * folded/literal chomping reads exactly as it does in evals. Callers validate UTF-8 bytes before decoding, and strip
 * exactly one terminal LF from a description when they need a one-line test.
 */
import yaml from "js-yaml"

export class FrontmatterError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "FrontmatterError"
  }
}

/** Exactly one terminal LF is removed; indentation, other line breaks and trailing spaces stay. */
export function stripOneTerminalLineBreak(value: unknown): string {
  return String(value ?? "").replace(/\n$/, "")
}

export interface StrictFrontmatter {
  /** The parsed YAML mapping, with block scalar terminal line breaks intact. */
  readonly fields: Readonly<Record<string, unknown>>
  /** The text after the closing delimiter. */
  readonly body: string
  /** The document with CRLF normalized to LF. */
  readonly raw: string
}

/** Parse strict YAML front matter; throw a {@link FrontmatterError} on malformed delimiters or YAML. */
export function parseStrictFrontmatter(text: string): StrictFrontmatter {
  const original = String(text ?? "")
  const normalized = original.replace(/\r\n/g, "\n")
  if (!normalized.startsWith("---\n")) throw new FrontmatterError("missing YAML frontmatter opening ---")
  const lines = normalized.split("\n")
  let close = -1
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index]!
    if (line === "---") {
      close = index
      break
    }
    if (line.startsWith("---")) throw new FrontmatterError("malformed YAML frontmatter closing ---")
  }
  if (close < 0) throw new FrontmatterError("missing YAML frontmatter closing ---")
  // Keep the line break ending the last frontmatter line so block chomping and trailing blank lines are read exactly
  // as they appear in the file.
  const headerLines = lines.slice(1, close)
  const header = headerLines.length > 0 ? `${headerLines.join("\n")}\n` : ""
  const body = lines.slice(close + 1).join("\n")
  let parsed: unknown
  try {
    parsed = yaml.safeLoad(header, { filename: "frontmatter", schema: yaml.DEFAULT_SAFE_SCHEMA })
  } catch (error) {
    const held = error as { readonly reason?: unknown; readonly message?: unknown } | undefined
    const reason = typeof held?.reason === "string" ? held.reason : typeof held?.message === "string" ? held.message : String(error)
    throw new FrontmatterError(`invalid YAML frontmatter: ${reason}`)
  }
  if (parsed === undefined || parsed === null) return { fields: {}, body, raw: normalized }
  if (typeof parsed !== "object" || Array.isArray(parsed)) throw new FrontmatterError("YAML frontmatter must be a mapping")
  return { fields: parsed as Record<string, unknown>, body, raw: normalized }
}
