/**
 * Recorded shortfalls (contract §12 and §16).
 *
 * A `SCOPE_MISSING` refusal carries the account alias and the shortfall beside its sentence, and a status account may
 * list its shortfalls. The kit reads what a plugin's own tests recorded under `refusals`: a `SCOPE_MISSING` without a
 * shortfall, or a `fix` outside the four the contract defines, is a finding. A shortfall names one line of at most 160
 * characters, in the person's words, and carries no secret.
 */
import { REASON_MAX, SHORTFALL_FIXES } from "../../accounts.ts"
import { methodAccounts, type Manifest } from "../../manifest.ts"
import { ERROR_CODES, secretKinds } from "../events.ts"
import { error, type Finding } from "./report.ts"

/** One refusal a plugin's tests recorded: the method, the account when it has one, and what the call lacked. */
export interface RecordedRefusal {
  readonly method?: unknown
  readonly account?: unknown
  readonly code?: unknown
  readonly shortfall?: unknown
}

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const SHORTFALL_KEYS: readonly string[] = ["what", "fix", "signIn"]

/** Every problem with one shortfall's shape, named by its position. */
export function shortfallProblems(value: unknown, where: string): string[] {
  if (!plain(value)) return [`${where} must be an object with what and fix`]
  const problems: string[] = []
  for (const key of Object.keys(value)) if (!SHORTFALL_KEYS.includes(key)) problems.push(`${where} carries ${key}, which contract §12 does not define`)
  const what = value["what"]
  if (typeof what !== "string" || what.trim() === "" || what.length > REASON_MAX || /[\u0000-\u001f\u007f]/.test(what)) {
    problems.push(`${where}.what must be one non-empty line of at most ${REASON_MAX} characters`)
  }
  if (!(SHORTFALL_FIXES as readonly unknown[]).includes(value["fix"])) {
    problems.push(`${where}.fix is ${JSON.stringify(value["fix"])}, not one of ${SHORTFALL_FIXES.join(", ")}`)
  }
  const signIn = value["signIn"]
  if (signIn !== undefined && !plain(signIn)) problems.push(`${where}.signIn must be an object of the plugin's own sign-in answers`)
  return problems
}

/** The recorded refusals: a SCOPE_MISSING carries its account and shortfall, and every fix is one of the four. */
export function refusalFindings(manifest: Manifest, recorded: readonly RecordedRefusal[] | undefined, aliases: readonly string[]): Finding[] {
  const findings: Finding[] = []
  for (const [index, item] of (recorded ?? []).entries()) {
    const where = `refusals[${index}]`
    const code = item.code
    if (typeof code !== "string" || !(ERROR_CODES as readonly string[]).includes(code)) {
      findings.push(error("refusals.code", `${where} answers ${String(code)}, which is not in the contract's error table`, { path: "fixtures/conformance.json" }))
      continue
    }
    if (code !== "SCOPE_MISSING") {
      if (item.shortfall !== undefined) {
        findings.push(error("refusals.code", `${where} carries a shortfall and answers ${code}: a shortfall belongs to SCOPE_MISSING`, { path: "fixtures/conformance.json" }))
      }
      continue
    }
    const method = typeof item.method === "string" ? item.method : ""
    if (manifest.methods[method] === undefined) findings.push(error("refusals.method", `${where} names ${String(item.method)}, which is not a declared method`, { path: "fixtures/conformance.json" }))
    else if (methodAccounts(manifest.methods[method]!) !== "optional") findings.push(error("refusals.method", `${where} names ${method}, which takes no account, so no account's scope can be missing`, { path: `capabilities.methods.${method}.accounts` }))
    if (typeof item.account !== "string" || !aliases.includes(item.account)) {
      findings.push(error("refusals.account", `${where} names ${String(item.account)}, which is not an alias the fixture records`, { path: "fixtures/conformance.json" }))
    }
    if (item.shortfall === undefined) {
      findings.push(
        error("refusals.shortfall", `${where} records SCOPE_MISSING without a shortfall: a host cannot say what the account lacks or what allows it`, {
          path: "fixtures/conformance.json",
          fix: "Record the account and its shortfall { what, fix } beside the refusal.",
        }),
      )
      continue
    }
    const problems = shortfallProblems(item.shortfall, `${where}.shortfall`)
    for (const problem of problems) findings.push(error("refusals.shortfall", problem, { path: "fixtures/conformance.json" }))
    if (problems.length === 0) {
      const secrets = secretKinds(JSON.stringify(item.shortfall))
      if (secrets.length > 0) findings.push(error("refusals.secret", `${where}.shortfall carries a secret (${secrets.join(", ")}): a host shows it to a person`, { path: "fixtures/conformance.json" }))
    }
  }
  return findings
}
