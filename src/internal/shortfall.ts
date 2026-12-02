/**
 * A shortfall from untrusted data (contract §12): only a well-formed one passes, with its words redacted and cut to one
 * line. A refused call and a read failure share this so a host never sees two shapes of the same thing.
 */
import { redactReason, SHORTFALL_FIXES, type Shortfall, type ShortfallFix } from "../accounts.ts"

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** The shortfall a value describes, or undefined when it is not one the contract defines. */
export function shortfallOf(value: unknown): Shortfall | undefined {
  if (!plain(value)) return undefined
  const what = value["what"]
  const fix = value["fix"]
  if (typeof what !== "string" || what.trim() === "" || !(SHORTFALL_FIXES as readonly unknown[]).includes(fix)) return undefined
  const signIn = value["signIn"]
  if (signIn !== undefined && !plain(signIn)) return undefined
  return { what: redactReason(what), fix: fix as ShortfallFix, ...(signIn === undefined ? {} : { signIn }) }
}
