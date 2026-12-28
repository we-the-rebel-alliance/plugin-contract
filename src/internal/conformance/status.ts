/**
 * The bus events, `status` and `probe` (contract §10, §11, §16).
 *
 * A manifest declares the bus events the plugin emits; the fixture records which ones it emitted, so a declared event
 * nothing emits and an emitted event nothing declares are both findings. The status answer is checked for its shape,
 * its host range against the manifest, one entry per alias, each alias's optional integration or server, every
 * credential it names, and what it cannot do yet. A probe is checked per source by the source checks; status is one
 * answer per plugin.
 */
import { ACCOUNT_STATES, IDENTITY_MAX, REASON_MAX } from "../../accounts.ts"
import { BUS_EVENTS, OPENCODE_RANGE, ownerProblems, type Manifest } from "../../manifest.ts"
import { ERROR_CODES, secretKinds } from "../events.ts"
import { error, warning, type Finding } from "./report.ts"
import { shortfallProblems } from "./shortfalls.ts"
import type { RecordedSource } from "../events-conformance.ts"

/** What a plugin records about its bus and status. */
export interface RecordedEvents {
  readonly emitted?: readonly unknown[] | undefined
  readonly status?: unknown
}

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** The bus events: emitted is declared, declared is emitted, and every name is one §10 defines. */
export function busFindings(manifest: Manifest, recorded: RecordedEvents | undefined, options: { readonly record?: boolean | undefined } = {}): Finding[] {
  const findings: Finding[] = []
  const declared = Object.keys(manifest.events)
  const emitted = (recorded?.emitted ?? []).filter((event): event is string => typeof event === "string")
  if (recorded?.emitted === undefined) {
    if (declared.length > 0) {
      findings.push(
        options.record === true
          ? warning("events.recorded", `${manifest.plugin.name} declares ${declared.join(", ")} and records none`, { path: "fixtures/conformance.json" })
          : error("events.recorded", `${manifest.plugin.name} declares ${declared.join(", ")} and records none: a declared event is one the plugin emits`, {
              path: "fixtures/conformance.json",
              fix: "Emit each declared event in a test and record it, or remove the declaration.",
            }),
      )
    }
    return findings
  }
  for (const event of emitted) {
    if (!(BUS_EVENTS as readonly unknown[]).includes(event)) findings.push(error("events.declared", `the fixture records the bus event ${event}, which §10 does not define`, { path: "fixtures/conformance.json" }))
    else if (!declared.includes(event)) findings.push(error("events.declared", `the plugin emits ${event}, and capabilities.events does not declare it`, { path: `capabilities.events.${event}`, fix: `Add "${event}": {} to capabilities.events.` }))
  }
  for (const event of declared) {
    if (!emitted.includes(event)) findings.push(error("events.emitted", `${manifest.plugin.name} declares ${event} and no recorded test emitted it`, { path: `capabilities.events.${event}`, fix: "Emit it where the contract says it belongs, and record it, or remove the declaration." }))
  }
  return findings
}

/** The status answer's keys. */
const STATUS_KEYS: readonly string[] = ["name", "version", "host", "state", "accounts", "unguardedAgents", "nextStep"]
const ACCOUNT_KEYS: readonly string[] = ["alias", "state", "integrationID", "server", "credentials", "owner", "reason", "shortfalls"]
const ACCOUNT_IDENTITY_KEYS: readonly string[] = ["integrationID", "server"]
const CREDENTIAL_KEYS: readonly string[] = ["credentialID", "active", "email", "workspace", "user"]
const CREDENTIAL_STRING_KEYS: readonly string[] = ["credentialID", "email", "workspace", "user"]
const HOST_KEYS: readonly string[] = ["version", "range", "tested", "note"]

/** The status answer: its shape, its host and aliases, and no secret. */
export function statusFindings(manifest: Manifest, version: string, answer: unknown, aliases: readonly string[]): Finding[] {
  if (!plain(answer)) return [error("status.shape", "the fixture records no status answer", { path: "fixtures/conformance.json" })]
  const findings: Finding[] = []
  for (const key of Object.keys(answer)) if (!STATUS_KEYS.includes(key)) findings.push(error("status.shape", `status carries ${key}, which contract §11 does not define`, { path: "fixtures/conformance.json" }))
  if (answer["name"] !== manifest.plugin.name) findings.push(error("status.name", `status names ${JSON.stringify(answer["name"])}, not ${manifest.plugin.name}`, { path: "fixtures/conformance.json" }))
  if (answer["version"] !== version) findings.push(error("status.version", `status names version ${JSON.stringify(answer["version"])}, not the installed ${version}`, { path: "fixtures/conformance.json" }))
  if (!["ready", "needs_sign_in", "error"].includes(String(answer["state"]))) findings.push(error("status.state", `status is ${JSON.stringify(answer["state"])}, not ready, needs_sign_in or error`, { path: "fixtures/conformance.json" }))
  if (!Array.isArray(answer["unguardedAgents"]) || answer["unguardedAgents"].some((agent) => typeof agent !== "string" || agent.length === 0 || agent.length > 64)) {
    findings.push(error("status.shape", "status.unguardedAgents must be a list of agent names", { path: "fixtures/conformance.json" }))
  }
  if (answer["nextStep"] !== null && answer["nextStep"] !== undefined && (typeof answer["nextStep"] !== "string" || answer["nextStep"].length > 200)) {
    findings.push(error("status.shape", "status.nextStep must be one line of at most 200 characters, or null", { path: "fixtures/conformance.json" }))
  }
  const leading = typeof answer["nextStep"] === "string" ? /^([A-Z][A-Z0-9_]+):/.exec(answer["nextStep"])?.[1] : undefined
  if (leading !== undefined && !(ERROR_CODES as readonly string[]).includes(leading) && !Object.hasOwn(manifest.errors ?? {}, leading)) {
    findings.push(error("status.code", `status.nextStep starts with ${leading}, which is neither in the contract's error table nor declared in capabilities.errors`, { path: "capabilities.errors", fix: `Declare ${leading} in capabilities.errors with surface "status" and its meaning, or use a code from the contract's table.` }))
  }
  const host = answer["host"]
  if (!plain(host)) findings.push(error("status.host", "status.host must be { version, range, tested }", { path: "fixtures/conformance.json" }))
  else {
    for (const key of Object.keys(host)) if (!HOST_KEYS.includes(key)) findings.push(error("status.host", `status.host carries ${key}, which contract §11 does not define`, { path: "fixtures/conformance.json" }))
    if (typeof host["version"] !== "string" || host["version"].length === 0) findings.push(error("status.host", "status.host.version must name the OpenCode release it ran on", { path: "fixtures/conformance.json" }))
    if (host["range"] !== OPENCODE_RANGE) findings.push(error("status.host", `status.host.range is ${JSON.stringify(host["range"])}, and the manifest's is ${OPENCODE_RANGE}`, { path: "fixtures/conformance.json" }))
    if (!Array.isArray(host["tested"]) || JSON.stringify(host["tested"]) !== JSON.stringify(manifest.plugin.host.tested)) findings.push(error("status.host", "status.host.tested must list the releases CI ran", { path: "fixtures/conformance.json" }))
    if (host["note"] !== undefined && (typeof host["note"] !== "string" || host["note"].length === 0 || host["note"].length > 300)) {
      findings.push(error("status.host", "status.host.note must be one non-empty line of at most 300 characters", { path: "fixtures/conformance.json" }))
    }
  }
  const accounts = answer["accounts"]
  if (!Array.isArray(accounts)) findings.push(error("status.accounts", "status.accounts must be a list, one entry per alias", { path: "fixtures/conformance.json" }))
  else {
    const seen = new Set<string>()
    for (const [index, entry] of accounts.entries()) {
      if (!plain(entry)) {
        findings.push(error("status.accounts", `status.accounts[${index}] must be an object with an alias and a state`, { path: "fixtures/conformance.json" }))
        continue
      }
      for (const key of Object.keys(entry)) if (!ACCOUNT_KEYS.includes(key)) findings.push(error("status.accounts", `status.accounts[${index}] carries ${key}, which contract §11 does not define`, { path: "fixtures/conformance.json" }))
      const alias = entry["alias"]
      if (typeof alias !== "string" || !(aliases.length === 0 || aliases.includes(alias))) findings.push(error("status.accounts", `status.accounts[${index}] names ${JSON.stringify(alias)}, which the fixture does not record as an alias`, { path: "fixtures/conformance.json" }))
      else if (seen.has(alias)) findings.push(error("status.accounts", `status lists ${alias} twice`, { path: "fixtures/conformance.json" }))
      else seen.add(alias)
      if (!(ACCOUNT_STATES as readonly unknown[]).includes(entry["state"])) findings.push(error("status.accounts", `status.accounts[${index}].state is ${JSON.stringify(entry["state"])}, not ${ACCOUNT_STATES.join(", ")}`, { path: "fixtures/conformance.json" }))
      for (const key of ACCOUNT_IDENTITY_KEYS) {
        const value = entry[key]
        if (value !== undefined && (typeof value !== "string" || value.length === 0 || value.length > IDENTITY_MAX || /[\u0000-\u001f\u007f]/.test(value))) {
          findings.push(error("status.accounts", `status.accounts[${index}].${key} must be one non-empty line of at most ${IDENTITY_MAX} characters`, { path: "fixtures/conformance.json" }))
        }
      }
      const credentials = entry["credentials"]
      if (credentials !== undefined) {
        if (!Array.isArray(credentials) || credentials.length === 0) {
          findings.push(error("status.accounts", `status.accounts[${index}].credentials must be a non-empty list of the alias's credentials`, { path: "fixtures/conformance.json" }))
        } else {
          const ids = new Set<string>()
          let active = 0
          for (const [position, credential] of credentials.entries()) {
            const at = `status.accounts[${index}].credentials[${position}]`
            if (!plain(credential)) {
              findings.push(error("status.accounts", `${at} must be an object with a credentialID and active`, { path: "fixtures/conformance.json" }))
              continue
            }
            for (const key of Object.keys(credential)) {
              if (!CREDENTIAL_KEYS.includes(key)) findings.push(error("status.accounts", `${at} carries ${key}, which contract §11 does not define`, { path: "fixtures/conformance.json" }))
            }
            for (const key of CREDENTIAL_STRING_KEYS) {
              const value = credential[key]
              if (value === undefined) {
                if (key === "credentialID") findings.push(error("status.accounts", `${at}.credentialID is required`, { path: "fixtures/conformance.json" }))
                continue
              }
              if (typeof value !== "string" || value.length === 0 || value.length > IDENTITY_MAX || /[\u0000-\u001f\u007f]/.test(value)) {
                findings.push(error("status.accounts", `${at}.${key} must be one non-empty line of at most ${IDENTITY_MAX} characters`, { path: "fixtures/conformance.json" }))
              } else if (key === "credentialID") {
                if (ids.has(value)) findings.push(error("status.accounts", `${at}.credentialID repeats ${value}`, { path: "fixtures/conformance.json" }))
                else ids.add(value)
              }
            }
            if (typeof credential["active"] !== "boolean") findings.push(error("status.accounts", `${at}.active must be true or false`, { path: "fixtures/conformance.json" }))
            else if (credential["active"]) active++
          }
          if (active > 1) findings.push(error("status.accounts", `status.accounts[${index}] has ${active} active credentials, and at most one may be active`, { path: "fixtures/conformance.json" }))
        }
      }
      if (entry["reason"] !== undefined && (typeof entry["reason"] !== "string" || entry["reason"].length > REASON_MAX)) {
        findings.push(error("status.accounts", `status.accounts[${index}].reason must be one string of at most ${REASON_MAX} characters`, { path: "fixtures/conformance.json" }))
      }
      const shortfalls = entry["shortfalls"]
      if (shortfalls !== undefined) {
        if (!Array.isArray(shortfalls) || shortfalls.length === 0) {
          findings.push(error("status.shortfalls", `status.accounts[${index}].shortfalls must be a non-empty list of what the account cannot do yet`, { path: "fixtures/conformance.json" }))
        } else {
          for (const [position, shortfall] of shortfalls.entries()) {
            for (const problem of shortfallProblems(shortfall, `status.accounts[${index}].shortfalls[${position}]`)) {
              findings.push(error("status.shortfalls", problem, { path: "fixtures/conformance.json" }))
            }
          }
        }
      }
      if (entry["owner"] !== undefined) findings.push(...ownerProblems(entry["owner"], `status.accounts[${index}].owner`).map((problem) => error("status.accounts", problem, { path: "fixtures/conformance.json" })))
    }
    for (const alias of aliases) if (!seen.has(alias)) findings.push(error("status.accounts", `status lists no account ${alias}, and the fixture records it`, { path: "fixtures/conformance.json" }))
  }
  const secrets = secretKinds(JSON.stringify(answer))
  if (secrets.length > 0) findings.push(error("status.secret", `status carries a secret (${secrets.join(", ")}): status and logs never carry credentials`, { path: "fixtures/conformance.json" }))
  return findings
}

/**
 * An account's `owner.id` agrees across `status.accounts`, `probe(source).owner` and recorded event pages
 * (`cases[].answer.owner`) for the same account and source. A mismatch catches plugins where status reports one owner
 * scheme (such as `mailto:...`) while probe and pages report another.
 */
export function ownerConsistencyFindings(
  status: unknown,
  sources: Readonly<Record<string, RecordedSource>> | undefined,
): Finding[] {
  if (sources === undefined) return []
  const findings: Finding[] = []
  const statusOwners = new Map<string, string>()
  if (plain(status) && Array.isArray(status["accounts"])) {
    for (const entry of status["accounts"]) {
      if (!plain(entry)) continue
      const alias = entry["alias"]
      const owner = entry["owner"]
      if (typeof alias !== "string" || alias === "") continue
      if (plain(owner) && typeof owner["id"] === "string" && owner["id"] !== "") {
        statusOwners.set(alias, owner["id"])
      }
    }
  }
  const ownerIdOf = (answer: unknown): { readonly account: string; readonly ownerId: string } | undefined => {
    if (!plain(answer)) return undefined
    const account = answer["account"]
    const owner = answer["owner"]
    if (typeof account !== "string" || account === "") return undefined
    if (!plain(owner) || typeof owner["id"] !== "string" || owner["id"] === "") return undefined
    return { account, ownerId: owner["id"] }
  }
  for (const [sourceId, recorded] of Object.entries(sources)) {
    if (typeof recorded !== "object" || recorded === null || Array.isArray(recorded)) continue
    const probeOwner = ownerIdOf(recorded.probe?.answer)
    const statusForProbe = probeOwner === undefined ? undefined : statusOwners.get(probeOwner.account)
    if (probeOwner !== undefined && statusForProbe !== undefined && probeOwner.ownerId !== statusForProbe) {
      findings.push(
        error(
          "owner.consistent",
          `${sourceId} probe(${probeOwner.account}).owner.id is ${JSON.stringify(probeOwner.ownerId)}, but status.accounts[${probeOwner.account}].owner.id is ${JSON.stringify(statusForProbe)}`,
          {
            path: "fixtures/conformance.json",
            fix: "Return the same scheme-qualified owner.id from status, probe and events_list for each account.",
          },
        ),
      )
    }
    const pageOwners = new Map<string, { readonly ownerId: string; readonly where: string }>()
    for (const [index, item] of (recorded.cases ?? []).entries()) {
      if (!plain(item) || item.answer === undefined) continue
      const pageOwner = ownerIdOf(item.answer)
      if (pageOwner === undefined) continue
      const where = `events_list(${item.name ?? `case ${index + 1}`})`
      const statusOwner = statusOwners.get(pageOwner.account)
      if (statusOwner !== undefined && pageOwner.ownerId !== statusOwner) {
        findings.push(
          error(
            "owner.consistent",
            `${sourceId} ${where} (${pageOwner.account}) owner.id is ${JSON.stringify(pageOwner.ownerId)}, but status.accounts[${pageOwner.account}].owner.id is ${JSON.stringify(statusOwner)}`,
            {
              path: "fixtures/conformance.json",
              fix: "Return the same scheme-qualified owner.id from status, probe and events_list for each account.",
            },
          ),
        )
      }
      if (probeOwner !== undefined && probeOwner.account === pageOwner.account && pageOwner.ownerId !== probeOwner.ownerId) {
        findings.push(
          error(
            "owner.consistent",
            `${sourceId} ${where} (${pageOwner.account}) owner.id is ${JSON.stringify(pageOwner.ownerId)}, but probe(${probeOwner.account}).owner.id is ${JSON.stringify(probeOwner.ownerId)}`,
            {
              path: "fixtures/conformance.json",
              fix: "Return the same scheme-qualified owner.id from status, probe and events_list for each account.",
            },
          ),
        )
      }
      const prior = pageOwners.get(pageOwner.account)
      if (prior !== undefined && prior.ownerId !== pageOwner.ownerId) {
        findings.push(
          error(
            "owner.consistent",
            `${sourceId} ${where} (${pageOwner.account}) owner.id is ${JSON.stringify(pageOwner.ownerId)}, which disagrees with ${prior.where} (${JSON.stringify(prior.ownerId)})`,
            {
              path: "fixtures/conformance.json",
              fix: "Return the same scheme-qualified owner.id across every page for the same account.",
            },
          ),
        )
      } else if (prior === undefined) {
        pageOwners.set(pageOwner.account, { ownerId: pageOwner.ownerId, where })
      }
    }
  }
  return findings
}
