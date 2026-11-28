/**
 * A stable pseudonym for an envelope subject, so a raw id never reaches a log (contract §19).
 *
 * The kind is part of the hash, so the same text under `agent` and `person` gives two ids. The result matches the
 * subject schema: `<kind>_` and 32 lowercase hexadecimal characters.
 */
import { createHash } from "node:crypto"

/** The subject kinds the contract names. */
export type PseudonymKind = "agent" | "session" | "person"

/** A stable pseudonym for `value`, prefixed by its kind; an empty value reads as `unknown`. */
export function pseudonym(kind: PseudonymKind, value: string): string {
  const text = value.trim() === "" ? "unknown" : value
  return `${kind}_${createHash("sha256").update(`${kind}\u0000${text}`).digest("hex").slice(0, 32)}`
}
