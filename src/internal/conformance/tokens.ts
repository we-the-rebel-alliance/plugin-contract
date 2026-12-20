/**
 * T1 checks for project-scoped resource tokens, the recorded claim contract and service declarations (#216, #217, #218).
 *
 * The recordings are the plugin repository's own evidence: each resource-token case names the host broker answer and
 * the expected coded outcome, replayed through both the sealed neutral bridge and the HTTP JSON/SSE broker wire so
 * stream parity is proved. Each service case names a stable agent principal and address name, the host capabilities
 * and the expected ticket outcome, including renewal and clean `HOST_UNTESTED` refusal.
 */
import { DEFAULT_RESOURCE_TOKEN_SYMBOL, resourceToken, type ResourceTokenResult } from "../../credentials.ts"
import { DEFAULT_SERVICE_BRIDGE_SYMBOL, serviceTicket, SERVICE_HOST_CAPABILITIES, SERVICE_PROTOCOL, type HostServiceBridge, type ServiceTicketRequest, type ServiceTicketResult } from "../../service.ts"
import type { Manifest } from "../../manifest.ts"
import type { RecordedResourceTokenCase, RecordedResourceTokens, RecordedServiceCase, RecordedServiceDeclarations } from "./fixture.ts"
import { error, warning, type Finding } from "./report.ts"

const CLAIMS_VERSION = 2
const CLAIM_TYP = /^(?:[a-z][a-z0-9-]*-)?resource\+jwt$/
const ALLOWED_CLAIMS = new Set([
  "iss",
  "aud",
  "sub",
  "jti",
  "iat",
  "exp",
  "hst",
  "ses",
  "agt",
  "on_behalf_of",
  "project",
  "project_role",
  "role",
  "org",
  "org_domain",
  "teams",
  "plan",
  "app",
  "scope",
  "tenancy",
  "rev",
  "cnf",
  "grant_id",
  "grant_rev",
  "grants",
  "cv",
  "src",
  "device_kind",
  "email",
  "email_verified",
  "typ",
])
const REQUIRED_PROJECT_CLAIMS = ["sub", "agt", "on_behalf_of", "project", "project_role", "cv", "grants"]

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

function statusForCode(code: string): number {
  switch (code) {
    case "NEEDS_SIGN_IN":
      return 401
    case "PERMISSION_DENIED":
      return 403
    case "INPUT_INVALID":
      return 400
    case "HOST_UNTESTED":
      return 501
    default:
      return 502
  }
}

function claimFindings(recorded: RecordedResourceTokens | undefined, hasProjectCase: boolean): Finding[] {
  if (recorded === undefined) return []
  const findings: Finding[] = []
  const claims = recorded.claims
  if (claims === undefined) {
    if ((recorded.cases ?? []).length > 0) {
      findings.push(
        error("T1.claim-contract", "the fixture records resourceToken cases without a claims block", {
          path: "fixtures/conformance.json",
          fix: 'Record "resourceToken.claims": { "version": 2, "typ": "resource+jwt", "denyUnknownFields": true, "fields": [...] }.',
        }),
      )
    }
    return findings
  }
  const version = claims.version
  if (!Number.isInteger(version) || (version as number) < 1) {
    findings.push(error("T1.claim-contract", `resourceToken.claims.version is ${JSON.stringify(version)}, not a positive integer claim-contract version`, { path: "fixtures/conformance.json" }))
  } else if (hasProjectCase && (version as number) < CLAIMS_VERSION) {
    findings.push(
      error("T1.claim-contract", `project-scoped resourceToken cases require claim version ${CLAIMS_VERSION}, and the fixture records ${String(version)}`, {
        path: "fixtures/conformance.json",
        fix: "Mint project-scoped tokens with claim version 2 (cv: 2) and record that version.",
      }),
    )
  }
  if (typeof claims.typ !== "string" || !CLAIM_TYP.test(claims.typ)) {
    findings.push(error("T1.claim-contract", `resourceToken.claims.typ is ${JSON.stringify(claims.typ)}, not a resource+jwt token type`, { path: "fixtures/conformance.json" }))
  }
  if (claims.denyUnknownFields !== true) {
    findings.push(
      error("T1.claim-contract", "the fixture does not declare denyUnknownFields: true for the host broker and Identity claim wire", {
        path: "fixtures/conformance.json",
        fix: "Record denyUnknownFields: true, matching the strict broker and mint request bodies.",
      }),
    )
  }
  if (claims.fields !== undefined) {
    if (!Array.isArray(claims.fields) || claims.fields.some((field) => typeof field !== "string" || !ALLOWED_CLAIMS.has(field))) {
      const unknown = Array.isArray(claims.fields) ? claims.fields.filter((field) => typeof field !== "string" || !ALLOWED_CLAIMS.has(field)) : [claims.fields]
      findings.push(error("T1.claim-contract", `resourceToken.claims.fields names fields outside the claim contract: ${unknown.map((field) => JSON.stringify(field)).join(", ")}`, { path: "fixtures/conformance.json" }))
    } else if (new Set(claims.fields).size !== claims.fields.length) {
      findings.push(error("T1.claim-contract", "resourceToken.claims.fields repeats a claim", { path: "fixtures/conformance.json" }))
    } else if (hasProjectCase) {
      const missing = REQUIRED_PROJECT_CLAIMS.filter((field) => !(claims.fields as readonly string[]).includes(field))
      if (missing.length > 0) {
        findings.push(error("T1.claim-contract", `resourceToken.claims.fields omits ${missing.join(", ")}, which project-scoped claims require`, { path: "fixtures/conformance.json" }))
      }
    }
  } else if (hasProjectCase) {
    findings.push(error("T1.claim-contract", "project-scoped resourceToken cases do not list the claim-contract fields", { path: "fixtures/conformance.json" }))
  }
  return findings
}

function brokerPayload(case_: RecordedResourceTokenCase, token: string): Record<string, unknown> | { readonly ok: false; readonly code: string; readonly what: string; readonly next: string } {
  const broker = case_.broker
  if (broker.ok === false || broker.code !== undefined) {
    const code = broker.code ?? "PERMISSION_DENIED"
    return { ok: false, code, what: "the recorded host refused the resource token", next: "Ask the host owner or operator to allow this resource and project membership." }
  }
  const request = case_.request
  const project = broker.project === null ? undefined : (broker.project ?? request.project)
  return {
    accessToken: token,
    expiresAt: broker.expiresAt ?? 1_800_000_600,
    ...(project === undefined ? {} : { project }),
    ...(broker.projectRole === undefined ? {} : { projectRole: broker.projectRole }),
  }
}

function sameOutcome(left: ResourceTokenResult, right: ResourceTokenResult): boolean {
  if (left.ok !== right.ok) return false
  if (left.ok && right.ok) {
    return left.value.project === right.value.project && left.value.projectRole === right.value.projectRole && left.value.expiresAt === right.value.expiresAt
  }
  if (!left.ok && !right.ok) return left.code === right.code
  return false
}

async function replayCase(manifest: Manifest, case_: RecordedResourceTokenCase, index: number, transport: "sealed" | "json" | "sse"): Promise<{ readonly result: ResourceTokenResult; readonly finding?: Finding }> {
  const request = case_.request
  const token = `conformance_token_${index}`
  const label = case_.label ?? `case ${index + 1}`
  const tokenOptions = {
    manifest,
    env: {},
    account: request.account,
    sessionID: request.sessionID,
    project: request.project,
    staticToken: "standalone_wider_token",
  }
  if (transport === "sealed") {
    const store = globalThis as unknown as Record<symbol, unknown>
    const previous = store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)]
    const broker = case_.broker
    store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
      async resourceToken() {
        if (broker.status !== undefined) throw Object.assign(new Error("host refused"), { status: broker.status })
        return brokerPayload(case_, token)
      },
    }
    try {
      return { result: await resourceToken(request.audience, tokenOptions) }
    } finally {
      if (previous === undefined) delete store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)]
      else store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = previous
    }
  }
  let capturedBody: unknown
  let capturedProjectHeader: string | null = null
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    capturedProjectHeader = headers.get("x-opencode-project")
    capturedBody = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined
    const broker = case_.broker
    if (broker.status !== undefined) return new Response(JSON.stringify({ error: "host refused" }), { status: broker.status, headers: { "content-type": "application/json" } })
    if (broker.ok === false || broker.code !== undefined) {
      return new Response(JSON.stringify({ error: "host refused" }), { status: statusForCode(broker.code ?? "PERMISSION_DENIED"), headers: { "content-type": "application/json" } })
    }
    const payload = brokerPayload(case_, token)
    if (transport === "sse") {
      return new Response(`event: token\ndata: ${JSON.stringify(payload)}\n\ndata: [DONE]\n\n`, { status: 200, headers: { "content-type": "text/event-stream" } })
    }
    return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } })
  }) as typeof fetch
  const result = await resourceToken(request.audience, {
    ...tokenOptions,
    endpoint: "http://host.test/v1/auth/resource-tokens",
    fetch: fetchImpl,
  })
  if (plain(capturedBody)) {
    const allowed = ["audience", "account", "sessionID", "project"]
    const keys = Object.keys(capturedBody)
    const unexpected = keys.filter((key) => !allowed.includes(key))
    if (unexpected.length > 0) {
      return { result, finding: error("T1.resource-token-project", `${label} HTTP ${transport} request carries unknown fields: ${unexpected.join(", ")}`, { path: "fixtures/conformance.json" }) }
    }
    if (capturedBody["project"] !== request.project) {
      return { result, finding: error("T1.resource-token-project", `${label} HTTP ${transport} request project ${JSON.stringify(capturedBody["project"])} does not match the requested ${JSON.stringify(request.project)}`, { path: "fixtures/conformance.json" }) }
    }
  }
  if (request.project !== undefined && capturedProjectHeader !== request.project) {
    return { result, finding: error("T1.resource-token-project", `${label} HTTP ${transport} request header x-opencode-project is ${JSON.stringify(capturedProjectHeader)}, not ${JSON.stringify(request.project)}`, { path: "fixtures/conformance.json" }) }
  }
  return { result }
}

/** Every recorded project-scoped resourceToken case and claim-contract finding (#218). */
export async function resourceTokenFindings(manifest: Manifest, recorded: RecordedResourceTokens | undefined, options: { readonly record?: boolean | undefined } = {}): Promise<Finding[]> {
  const findings: Finding[] = []
  const cases = recorded?.cases ?? []
  const hasProjectCase = cases.some((entry) => entry.request.project !== undefined)
  findings.push(...claimFindings(recorded, hasProjectCase))
  if (recorded === undefined || cases.length === 0) {
    if (manifest.audiences !== undefined && manifest.audiences.length > 0) {
      findings.push(
        options.record === true
          ? warning("resourceToken.recorded", `${manifest.plugin.name} declares audiences and records no project-scoped resourceToken case`, { path: "fixtures/conformance.json" })
          : error("resourceToken.recorded", `${manifest.plugin.name} declares audiences and records no project-scoped resourceToken case`, {
              path: "fixtures/conformance.json",
              fix: "Record bound-project success and unbound/unknown/unauthorised refusal cases, with claim-contract metadata.",
            }),
      )
    }
    return findings
  }
  let success = false
  let refusal = false
  for (const [index, case_] of cases.entries()) {
    const label = case_.label ?? `case ${index + 1}`
    if (case_.expect.ok) success = true
    else refusal = true
    const outcomes: ResourceTokenResult[] = []
    for (const transport of ["sealed", "json", "sse"] as const) {
      const { result, finding } = await replayCase(manifest, case_, index, transport)
      if (finding !== undefined) findings.push(finding)
      outcomes.push(result)
      const ok = result.ok
      if (ok !== case_.expect.ok) {
        findings.push(
          error("T1.resource-token-project", `${label} over ${transport} answered ${ok ? "a token" : result.code}, and the recording expects ${case_.expect.ok ? "a token" : String(case_.expect.code ?? "a refusal")}`, {
            path: "fixtures/conformance.json",
            fix: "Fix the host broker answer, project validation or refusal mapping so the recorded outcome holds on every transport.",
          }),
        )
        continue
      }
      if (!result.ok) {
        if (case_.expect.code !== undefined && result.code !== case_.expect.code) {
          findings.push(error("T1.resource-token-project", `${label} over ${transport} refused with ${result.code}, not the recorded ${case_.expect.code}`, { path: "fixtures/conformance.json" }))
        }
        if (result.message.includes("standalone_wider_token")) {
          findings.push(error("T1.resource-token-project", `${label} over ${transport} leaked the standalone fallback token in a refusal`, { path: "fixtures/conformance.json" }))
        }
        continue
      }
      if (result.value.accessToken === "standalone_wider_token") {
        findings.push(error("T1.resource-token-project", `${label} over ${transport} fell back to the standalone wider token`, { path: "fixtures/conformance.json" }))
      }
      if (case_.request.project !== undefined) {
        if (result.value.project !== (case_.expect.project ?? case_.request.project)) {
          findings.push(error("T1.resource-token-project", `${label} over ${transport} returned project ${JSON.stringify(result.value.project)}, not the requested ${JSON.stringify(case_.request.project)}`, { path: "fixtures/conformance.json" }))
        }
        if (case_.expect.projectRole !== undefined && result.value.projectRole !== case_.expect.projectRole) {
          findings.push(error("T1.resource-token-project", `${label} over ${transport} returned project role ${JSON.stringify(result.value.projectRole)}, not ${JSON.stringify(case_.expect.projectRole)}`, { path: "fixtures/conformance.json" }))
        }
      }
    }
    const [sealed, json, sse] = outcomes
    if (sealed !== undefined && json !== undefined && !sameOutcome(sealed, json)) {
      findings.push(error("T1.resource-token-project", `${label} gives different outcomes over the sealed bridge and HTTP JSON`, { path: "fixtures/conformance.json" }))
    }
    if (json !== undefined && sse !== undefined && !sameOutcome(json, sse)) {
      findings.push(error("T1.resource-token-project", `${label} gives different outcomes over HTTP JSON and HTTP SSE`, { path: "fixtures/conformance.json" }))
    }
  }
  if (!success) findings.push(error("T1.resource-token-project", "no recorded project-scoped resourceToken case succeeds: a refusal-only recording does not prove project tokens mint", { path: "fixtures/conformance.json" }))
  if (!refusal) findings.push(error("T1.resource-token-project", "no recorded project-scoped resourceToken case proves an unbound, unknown or unauthorised project refusal", { path: "fixtures/conformance.json" }))
  return findings
}

function serviceResponse(case_: RecordedServiceCase, request: ServiceTicketRequest, ticket: string): unknown {
  const broker = case_.broker
  if (broker.ok === false || broker.code !== undefined) {
    return { ok: false, code: broker.code ?? "PERMISSION_DENIED", what: "the recorded host refused the service ticket", next: "Ask the host owner or operator to allow this service address and project membership." }
  }
  const project = broker.project === null ? undefined : (broker.project ?? request.project)
  const service = broker.service ?? request.service
  const name = broker.agentName ?? request.name
  const agent = broker.agent ?? request.agent
  return {
    ticket,
    expiresAt: broker.expiresAt ?? 1_800_000_600,
    service,
    name,
    agent,
    ...(project === undefined ? {} : { project }),
  }
}

async function replayServiceCase(manifest: Manifest, case_: RecordedServiceCase, index: number): Promise<{ readonly results: readonly ServiceTicketResult[]; readonly calls: readonly ServiceTicketRequest[] }> {
  const store = globalThis as unknown as Record<symbol, unknown>
  const previous = store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)]
  const calls: ServiceTicketRequest[] = []
  const baseRequest: ServiceTicketRequest = {
    service: case_.request.service,
    name: case_.request.agentName,
    agent: case_.request.agent,
    ...(case_.request.project === undefined ? {} : { project: case_.request.project }),
    ...(case_.request.scope === undefined ? {} : { scope: case_.request.scope }),
  }
  const make = (current: ServiceTicketRequest): unknown => {
    const broker = case_.broker
    if (broker.status !== undefined) throw Object.assign(new Error("host refused"), { status: broker.status })
    return serviceResponse(case_, current, `conformance_ticket_${calls.length}`)
  }
  const bridge: HostServiceBridge = {
    protocol: case_.host?.protocol ?? SERVICE_PROTOCOL,
    capabilities: case_.host?.capabilities ?? [...SERVICE_HOST_CAPABILITIES],
    async serviceTicket(request) {
      calls.push(request)
      return make(request)
    },
    async renew(request) {
      calls.push(request)
      return make(request)
    },
  }
  store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = bridge
  try {
    const first = await serviceTicket(baseRequest, { manifest, env: {} })
    const results: ServiceTicketResult[] = [first]
    if (case_.renew === true) results.push(await serviceTicket({ ...baseRequest, renew: true }, { manifest, env: {} }))
    return { results, calls }
  } finally {
    if (previous === undefined) delete store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)]
    else store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = previous
  }
}

/** Every recorded service declaration and ticket lifecycle finding (#218). */
export async function serviceDeclarationFindings(manifest: Manifest, recorded: RecordedServiceDeclarations | undefined, options: { readonly record?: boolean | undefined } = {}): Promise<Finding[]> {
  const findings: Finding[] = []
  const cases = recorded?.cases ?? []
  if (manifest.service === undefined && recorded === undefined) return findings
  if (cases.length === 0) {
    if (manifest.service !== undefined) {
      findings.push(
        options.record === true
          ? warning("service.recorded", `${manifest.plugin.name} declares service embedding and records no service ticket case`, { path: "fixtures/conformance.json" })
          : error("service.recorded", `${manifest.plugin.name} declares service embedding and records no service ticket case`, {
              path: "fixtures/conformance.json",
              fix: "Record ticket, renewal and unsupported-host refusal cases under service.cases.",
            }),
      )
    }
    return findings
  }
  if (manifest.service === undefined) {
    findings.push(error("service.declared", "the fixture records service ticket cases and capabilities.service does not declare service embedding", { path: "capabilities.service" }))
  }
  let success = false
  let refusal = false
  let renewal = false
  for (const [index, case_] of cases.entries()) {
    const label = case_.label ?? `case ${index + 1}`
    if (case_.expect.ok) success = true
    else refusal = true
    if (case_.renew === true) renewal = true
    const { results, calls } = await replayServiceCase(manifest, case_, index)
    const first = results[0]!
    if (first.ok !== case_.expect.ok) {
      findings.push(
        error("T1.service-declarations", `${label} answered ${first.ok ? "a ticket" : first.code}, and the recording expects ${case_.expect.ok ? "a ticket" : String(case_.expect.code ?? "a refusal")}`, {
          path: "fixtures/conformance.json",
          fix: "Fix the service declaration, ticket identity checks or host-capability refusal.",
        }),
      )
      continue
    }
    if (!first.ok) {
      if (case_.expect.code !== undefined && first.code !== case_.expect.code) {
        findings.push(error("T1.service-declarations", `${label} refused with ${first.code}, not the recorded ${case_.expect.code}`, { path: "fixtures/conformance.json" }))
      }
      if (!first.message.startsWith(`${first.code}: `) || !first.message.includes("Next step: ")) {
        findings.push(error("T1.service-declarations", `${label} refusal does not keep the contract sentence form`, { path: "fixtures/conformance.json" }))
      }
    } else {
      if (first.value.service !== case_.request.service || first.value.name !== case_.request.agentName || first.value.agent !== case_.request.agent) {
        findings.push(error("T1.service-declarations", `${label} issued a ticket for another stable identity than ${case_.request.service}/${case_.request.agentName}`, { path: "fixtures/conformance.json" }))
      }
      if (case_.request.project !== undefined && first.value.project !== (case_.expect.project ?? case_.request.project)) {
        findings.push(error("T1.service-declarations", `${label} returned project ${JSON.stringify(first.value.project)}, not the requested ${JSON.stringify(case_.request.project)}`, { path: "fixtures/conformance.json" }))
      }
      if (case_.expect.expiresAt !== undefined && first.value.expiresAt !== case_.expect.expiresAt) {
        findings.push(error("T1.service-declarations", `${label} returned expiresAt ${JSON.stringify(first.value.expiresAt)}, not ${JSON.stringify(case_.expect.expiresAt)}`, { path: "fixtures/conformance.json" }))
      }
    }
    if (case_.renew === true) {
      const second = results[1]
      if (second === undefined || !second.ok) {
        findings.push(error("T1.service-declarations", `${label} renewal did not issue a fresh ticket`, { path: "fixtures/conformance.json" }))
      } else if (calls.length < 2) {
        findings.push(error("T1.service-declarations", `${label} renewal did not call the host bridge again`, { path: "fixtures/conformance.json" }))
      } else {
        const [firstCall, secondCall] = calls
        if (
          firstCall === undefined ||
          secondCall === undefined ||
          firstCall.service !== secondCall.service ||
          firstCall.name !== secondCall.name ||
          firstCall.agent !== secondCall.agent ||
          firstCall.project !== secondCall.project ||
          secondCall.renew !== true
        ) {
          findings.push(error("T1.service-declarations", `${label} renewal changed the stable agent/address identity instead of requesting the same one`, { path: "fixtures/conformance.json" }))
        }
        if (first.ok && second.value.ticket === first.value.ticket) {
          findings.push(error("T1.service-declarations", `${label} renewal returned the same ticket instead of a fresh one`, { path: "fixtures/conformance.json" }))
        }
      }
    }
  }
  if (!success) findings.push(error("T1.service-declarations", "no recorded service ticket case succeeds", { path: "fixtures/conformance.json" }))
  if (!refusal) findings.push(error("T1.service-declarations", "no recorded service ticket case proves a refusal", { path: "fixtures/conformance.json" }))
  if (manifest.service?.capabilities.includes("renewal") === true && !renewal) {
    findings.push(error("T1.service-declarations", "the service declaration includes renewal and no recorded case proves automatic renewal", { path: "fixtures/conformance.json" }))
  }
  if ((manifest.service?.requires ?? []).length > 0 && !cases.some((case_) => case_.expect.code === "HOST_UNTESTED")) {
    findings.push(error("T1.service-declarations", "the service declaration requires host capabilities and no recorded case proves HOST_UNTESTED when the host lacks one", { path: "fixtures/conformance.json" }))
  }
  return findings
}
