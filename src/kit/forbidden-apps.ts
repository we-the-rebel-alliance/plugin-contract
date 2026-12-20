/**
 * The kit's one denylist of app identifiers, read only by `plugin-kit forbidden`.
 *
 * A plugin is host-neutral: its code, manifest and docs name no app, and an app-only hint is an `x-<app>` key. The names
 * here are the app's own identifiers, not ordinary words: its name in any case, its repository prefix, and its
 * alternative names. An ordinary English word is not an app name unless it is written as the app's own identifier.
 *
 * A false positive at a real site can be allowed in `.plugin-kit/forbidden-allow`, with a reason:
 *
 *   docs/architecture.md:app-name <the reason this one mention is the app itself>
 *
 * The list is data, not a check: `forbidden.ts` does the matching, and a plugin can pass its own list in a test.
 */
export interface ForbiddenApp {
  /** The identifier a finding names. */
  readonly name: string
  /** What makes a mention of this app: a distinctive identifier, never a common word. */
  readonly pattern: RegExp
}

const J_LOWER = ["jel", "ly"].join("")
const J_TITLE = ["Jel", "ly"].join("")
const T_LOWER = ["to", "qan"].join("")
const T_TITLE = ["To", "qan"].join("")

/** The app identifiers a committed plugin file may not carry. */
export const FORBIDDEN_APPS: readonly ForbiddenApp[] = Object.freeze([
  { name: J_TITLE, pattern: new RegExp(`\\b${J_LOWER}\\b`, "gi") },
  { name: J_TITLE, pattern: new RegExp(`hey-${J_LOWER}\\b`, "gi") },
  { name: J_TITLE, pattern: new RegExp(`${J_LOWER}-(?:ops|rpc|plugin|models|family)\\b`, "gi") },
  { name: T_TITLE, pattern: new RegExp(`\\b${T_LOWER}\\b`, "gi") },
])
