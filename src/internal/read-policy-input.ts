/**
 * Exact collisions between the fixed source input and the read inputs the caller or plan supplies.
 *
 * `source.input` selects the source. It may not replace the account or scope the read supplies, a supplied or
 * defaulted param, or an events feed field applied to the method input. Every read policy entry checks these before
 * asking the host for authority.
 */
import { isPlainObject } from "../grant/text.ts"
import type { ReadPolicySource } from "../read-policy.ts"

/** The exact resolved inputs a policy read will apply beside the fixed source input. */
export interface ReadInputCollisionInput {
  readonly source: ReadPolicySource
  readonly params: Readonly<Record<string, unknown>>
  readonly feed: Readonly<Record<string, unknown>>
}

const RESERVED = new Set(["account", "scope"])
const EVENT_FEED_KEYS = ["since", "cursor", "limit", "thumbnails"] as const

/** Every exact fixed-input collision; empty when the method input can be built without overriding any field. */
export function readInputCollisionProblems(input: ReadInputCollisionInput): string[] {
  const fixed = isPlainObject(input.source.input) ? input.source.input : {}
  const problems: string[] = []
  for (const key of Object.keys(fixed)) {
    if (RESERVED.has(key)) problems.push(`source.input.${key} may not replace the ${key} read input`)
    if (Object.hasOwn(input.params, key)) problems.push(`params.${key} may not replace the fixed read input`)
  }
  for (const key of Object.keys(input.params)) {
    if (RESERVED.has(key)) problems.push(`params.${key} may not replace the ${key} read input`)
  }
  if (input.source.kind === "events") {
    for (const key of EVENT_FEED_KEYS) {
      if (Object.hasOwn(fixed, key) && Object.hasOwn(input.feed, key)) {
        problems.push(`feed.${key} may not replace the fixed read input`)
      }
    }
  }
  return [...new Set(problems)]
}
