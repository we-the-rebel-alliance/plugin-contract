/**
 * Host-neutral service-embedding declarations and ticket lifecycle (#217).
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import { describe, test } from "node:test"
import {
  createServiceTicketAccessor,
  DEFAULT_SERVICE_BRIDGE_SYMBOL,
  SERVICE_HOST_CAPABILITIES,
  SERVICE_PROTOCOL,
  SERVICE_TICKET_AUTH_ENV,
  SERVICE_TICKET_URL_ENV,
  serviceTicket,
  type HostServiceBridge,
  type ServiceTicketRequest,
} from "../src/service.ts"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import { manifest } from "./support/manifest.ts"

function withService(change: (value: any) => void = () => {}): Manifest {
  const checked = checkManifest(
    manifest((m) => {
      m.service = { protocol: SERVICE_PROTOCOL, capabilities: ["ticket", "renewal"], requires: ["service.ticket@1", "service.renewal@1"] }
      change(m)
    }),
  )
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
}

function clearServiceBridges(): void {
  delete (globalThis as unknown as Record<symbol, unknown>)[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)]
  delete (globalThis as unknown as Record<symbol, unknown>)[Symbol.for("custom.service.bridge")]
}

const REQUEST: ServiceTicketRequest = { service: "messaging", name: "assistant", agent: "agt_agent_1" }

describe("manifest service declaration", () => {
  test("accepts a host-neutral declaration and refuses malformed protocol, capabilities or requires", () => {
    assert.equal(withService().service?.protocol, 1)
    const invalid: readonly [string, (value: any) => void][] = [
      ["capabilities.service.protocol", (m) => (m.service.protocol = 2)],
      ["capabilities.service.capabilities", (m) => (m.service.capabilities = [])],
      ["capabilities.service.capabilities", (m) => (m.service.capabilities = ["branded-host-mode"])],
      ["capabilities.service.capabilities", (m) => (m.service.capabilities = ["ticket", "ticket"])],
      ["capabilities.service.requires", (m) => (m.service.requires = ["service.magic@1"])],
      ["capabilities.service.requires", (m) => (m.service.requires = ["service.ticket@1", "service.ticket@1"])],
      ["capabilities.service", (m) => m.service.extra = true],
    ]
    for (const [path, change] of invalid) {
      const checked = checkManifest(manifest((m) => {
        m.service = { protocol: SERVICE_PROTOCOL, capabilities: ["ticket"], requires: ["service.ticket@1"] }
        change(m)
      }))
      assert.equal(checked.ok, false, path)
      if (!checked.ok) assert.ok(checked.problems.some((problem) => problem.startsWith(path)), `${path}: ${checked.problems.join("; ")}`)
    }
    assert.deepEqual([...SERVICE_HOST_CAPABILITIES], ["service.ticket@1", "service.renewal@1", "service.wake@1", "service.delivery@1"])
  })

  test("the new service module names no host brand or legacy symbol", () => {
    const source = readFileSync(new URL("../src/service.ts", import.meta.url), "utf8")
    assert.equal(source.includes(["met", "al.services"].join("")), false)
    assert.equal(/jel{2}y-/i.test(source), false)
  })
})

describe("serviceTicket", () => {
  test("refuses invalid request fields with INPUT_INVALID and a missing host bridge with HOST_UNTESTED", async () => {
    clearServiceBridges()
    const cases: readonly unknown[] = [
      { service: "Bad Service", name: "assistant", agent: "agt_1" },
      { service: "messaging", name: "Bad Name", agent: "agt_1" },
      { service: "messaging", name: "assistant", agent: "acc_not_agent" },
      { service: "messaging", name: "assistant", agent: "agt_1", project: "not-a-project" },
      { service: "messaging", name: "assistant", agent: "agt_1", scope: "   " },
    ]
    for (const request of cases) {
      const result = await serviceTicket(request as ServiceTicketRequest, { env: {} })
      assert.equal(result.ok, false)
      if (!result.ok) {
        assert.equal(result.code, "INPUT_INVALID")
        assert.match(result.message, /^INPUT_INVALID: .*Next step: /)
      }
    }
    const absent = await serviceTicket(REQUEST, { env: {} })
    assert.equal(absent.ok, false)
    if (!absent.ok) {
      assert.equal(absent.code, "HOST_UNTESTED")
      assert.match(absent.message, /^HOST_UNTESTED: .*Next step: /)
    }
  })

  test("resolves a ticket through the neutral bridge, renews the same stable identity and refuses a wider or mismatched ticket", async () => {
    clearServiceBridges()
    const store = globalThis as unknown as Record<symbol, unknown>
    const seen: { method: string; request: ServiceTicketRequest }[] = []
    const bridge: HostServiceBridge = {
      protocol: SERVICE_PROTOCOL,
      capabilities: ["service.ticket@1", "service.renewal@1"],
      async serviceTicket(request) {
        seen.push({ method: "serviceTicket", request })
        return {
          ticket: "st_initial",
          expiresAt: 1_800_000_600,
          service: request.service,
          name: request.name,
          agent: request.agent,
          ...(request.project === undefined ? {} : { project: request.project }),
        }
      },
      async renew(request) {
        seen.push({ method: "renew", request })
        return {
          ticket: "st_renewed",
          expiresAt: 1_800_001_200,
          service: request.service,
          name: request.name,
          agent: request.agent,
          ...(request.project === undefined ? {} : { project: request.project }),
        }
      },
    }
    store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = Object.freeze(bridge)
    try {
      const declared = withService()
      const first = await serviceTicket({ ...REQUEST, project: "prj_team_1", scope: "rooms:read" }, { manifest: declared, env: {} })
      assert.equal(first.ok, true)
      if (first.ok) {
        assert.equal(first.value.ticket, "st_initial")
        assert.equal(first.value.service, "messaging")
        assert.equal(first.value.name, "assistant")
        assert.equal(first.value.agent, "agt_agent_1")
        assert.equal(first.value.project, "prj_team_1")
        assert.equal(first.value.expiresAt, 1_800_000_600)
      }
      assert.equal(seen[0]?.method, "serviceTicket")
      assert.deepEqual(seen[0]?.request, { service: "messaging", name: "assistant", agent: "agt_agent_1", project: "prj_team_1", scope: "rooms:read" })

      const accessor = createServiceTicketAccessor({ ...requestDefaults(declared), ...REQUEST, project: "prj_team_1" })
      const renewed = await accessor.renew()
      assert.equal(renewed.ok, true)
      if (renewed.ok) {
        assert.equal(renewed.value.ticket, "st_renewed")
        assert.equal(renewed.value.project, "prj_team_1")
        assert.equal(renewed.value.expiresAt, 1_800_001_200)
      }
      assert.equal(seen[1]?.method, "renew")
      assert.deepEqual(seen[1]?.request, { service: "messaging", name: "assistant", agent: "agt_agent_1", project: "prj_team_1", renew: true })

      // Missing or mismatched identity/project confirmation is refused.
      store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = {
        protocol: SERVICE_PROTOCOL,
        async serviceTicket(request: ServiceTicketRequest) {
          return { ticket: "st_wrong_agent", service: request.service, name: request.name, agent: "agt_other" }
        },
      }
      const wrongAgent = await serviceTicket(REQUEST, { env: {} })
      assert.equal(wrongAgent.ok, false)
      if (!wrongAgent.ok) assert.equal(wrongAgent.code, "PERMISSION_DENIED")

      store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = {
        protocol: SERVICE_PROTOCOL,
        async serviceTicket() {
          return { ticket: "st_unscoped", service: "messaging", name: "assistant", agent: "agt_agent_1" }
        },
      }
      const missingProject = await serviceTicket({ ...REQUEST, project: "prj_team_1" }, { env: {} })
      assert.equal(missingProject.ok, false)
      if (!missingProject.ok) assert.equal(missingProject.code, "PERMISSION_DENIED")

      // Required host capabilities and protocol are enforced with HOST_UNTESTED.
      store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = { protocol: SERVICE_PROTOCOL, capabilities: ["service.ticket@1"], async serviceTicket() { return "st_unused" } }
      const missingCapability = await serviceTicket(REQUEST, { manifest: declared, env: {} })
      assert.equal(missingCapability.ok, false)
      if (!missingCapability.ok) assert.equal(missingCapability.code, "HOST_UNTESTED")

      store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = { protocol: 9, async serviceTicket() { return "st_unused" } }
      const wrongProtocol = await serviceTicket(REQUEST, { env: {} })
      assert.equal(wrongProtocol.ok, false)
      if (!wrongProtocol.ok) assert.equal(wrongProtocol.code, "HOST_UNTESTED")

      // Structured refusals and thrown codes classify cleanly.
      store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = {
        async serviceTicket() {
          return { ok: false, code: "PERMISSION_DENIED", what: "project is not bound", next: "Bind the project, then try again." }
        },
      }
      const refused = await serviceTicket({ ...REQUEST, project: "prj_team_1" }, { env: {} })
      assert.equal(refused.ok, false)
      if (!refused.ok) {
        assert.equal(refused.code, "PERMISSION_DENIED")
        assert.match(refused.message, /project is not bound/)
      }
      store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = {
        async serviceTicket() {
          throw Object.assign(new Error("forbidden"), { code: "PROJECT_UNBOUND" })
        },
      }
      const thrown = await serviceTicket({ ...REQUEST, project: "prj_team_1" }, { env: {} })
      assert.equal(thrown.ok, false)
      if (!thrown.ok) assert.equal(thrown.code, "PERMISSION_DENIED")

      // A custom neutral bridge symbol works too.
      store[Symbol.for("custom.service.bridge")] = { async ticket() { return { ticket: "st_custom", service: "messaging", name: "assistant", agent: "agt_agent_1" } } }
      const custom = await serviceTicket(REQUEST, { accessorSymbol: "custom.service.bridge", env: {} })
      assert.equal(custom.ok, true)
      if (custom.ok) assert.equal(custom.value.ticket, "st_custom")
    } finally {
      clearServiceBridges()
    }
  })

  test("HTTP broker sends strict JSON/SSE ticket requests with project and classifies refusals", async () => {
    clearServiceBridges()
    const seen: { body: unknown; auth: string | null; traceparent: string | null }[] = []
    let status = 200
    let contentType = "application/json"
    let body: unknown = {}
    const server = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on("data", (chunk: Buffer) => chunks.push(chunk))
      req.on("end", () => {
        seen.push({
          body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
          auth: typeof req.headers["authorization"] === "string" ? req.headers["authorization"] : null,
          traceparent: typeof req.headers["traceparent"] === "string" ? req.headers["traceparent"] : null,
        })
        res.writeHead(status, { "content-type": contentType })
        res.end(typeof body === "string" ? body : JSON.stringify(body))
      })
    })
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
    const address = server.address()
    assert.ok(address !== null && typeof address === "object")
    const endpoint = `http://127.0.0.1:${address.port}/service-tickets`

    try {
      body = { ticket: "st_http", expiresAt: 1_800_000_600, service: "messaging", name: "assistant", agent: "agt_agent_1", project: "prj_team_1" }
      const ok = await serviceTicket(
        { ...REQUEST, project: "prj_team_1", scope: "rooms:read", traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01" },
        { env: { [SERVICE_TICKET_URL_ENV]: endpoint, [SERVICE_TICKET_AUTH_ENV]: "engine_ticket_secret" } },
      )
      assert.equal(ok.ok, true)
      if (ok.ok) {
        assert.equal(ok.value.ticket, "st_http")
        assert.equal(ok.value.project, "prj_team_1")
        assert.equal(ok.value.expiresAt, 1_800_000_600)
      }
      assert.deepEqual(seen[0]?.body, { service: "messaging", name: "assistant", agent: "agt_agent_1", project: "prj_team_1", scope: "rooms:read" })
      assert.equal(seen[0]?.auth, "Bearer engine_ticket_secret")
      assert.equal(seen[0]?.traceparent, "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")

      // SSE parity.
      contentType = "text/event-stream"
      body = `data: ${JSON.stringify({ ticket: "st_sse", service: "messaging", name: "assistant", agent: "agt_agent_1", project: "prj_team_1" })}\n\ndata: [DONE]\n\n`
      const sse = await serviceTicket({ ...REQUEST, project: "prj_team_1" }, { endpoint, env: {} })
      assert.equal(sse.ok, true)
      if (sse.ok) assert.equal(sse.value.ticket, "st_sse")
      assert.equal(Object.hasOwn(seen[1]?.body as Record<string, unknown>, "renew"), false)

      // HTTP refusals.
      contentType = "application/json"
      for (const [code, expected] of [
        [400, "INPUT_INVALID"],
        [422, "INPUT_INVALID"],
        [401, "NEEDS_SIGN_IN"],
        [403, "PERMISSION_DENIED"],
        [404, "PERMISSION_DENIED"],
        [429, "RATE_LIMITED"],
        [501, "HOST_UNTESTED"],
        [502, "UNAVAILABLE"],
      ] as const) {
        status = code
        body = { error: "refused" }
        const refused = await serviceTicket(REQUEST, { endpoint, env: {} })
        assert.equal(refused.ok, false)
        if (!refused.ok) assert.equal(refused.code, expected)
      }
      const store = globalThis as unknown as Record<symbol, unknown>
      store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = {
        serviceTicket: async () => ({ ok: false, code: "RATE_LIMITED", what: "too many tickets" }),
      }
      const rateLimited = await serviceTicket(REQUEST, { env: {} })
      assert.equal(rateLimited.ok, false)
      if (!rateLimited.ok) {
        assert.equal(rateLimited.code, "RATE_LIMITED")
        assert.equal(rateLimited.next, "Wait briefly, then try again.")
      }
      store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = {
        serviceTicket: async () => ({ ok: false, code: "  OVERLOADED  ", status: 429, what: "busy now", next: "Retry in 5s." }),
      }
      const overloaded = await serviceTicket(REQUEST, { env: {} })
      assert.equal(overloaded.ok, false)
      if (!overloaded.ok) {
        assert.equal(overloaded.code, "RATE_LIMITED")
        assert.match(overloaded.message, /busy now/)
        assert.equal(overloaded.next, "Retry in 5s.")
      }
      store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = {
        serviceTicket: async () => ({ ok: false, code: "FORBIDDEN", status: 429, what: "denied" }),
      }
      const deniedOver429 = await serviceTicket(REQUEST, { env: {} })
      assert.equal(deniedOver429.ok, false)
      if (!deniedOver429.ok) assert.equal(deniedOver429.code, "PERMISSION_DENIED")
      store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = {
        serviceTicket: async () => ({ ok: false, code: "RATE_LIMITED", ticket: "st_bad" }),
      }
      const okFalseWithTicket = await serviceTicket(REQUEST, { env: {} })
      assert.equal(okFalseWithTicket.ok, false)
      if (!okFalseWithTicket.ok) assert.equal(okFalseWithTicket.code, "RATE_LIMITED")
      for (const thrown of [
        Object.assign(new Error("rawsecret_svc_abc"), { status: 429 }),
        Object.assign(new Error("rawsecret_svc_abc"), { code: "rate_limited" }),
        Object.assign(new Error("rawsecret_svc_abc"), { code: "overloaded" }),
        { ok: false, code: "rate_limited", what: "rawsecret_svc_abc", next: "rawsecret_svc_next" },
        Object.assign(new Error("rawsecret_svc_abc"), { ok: false, status: 429, what: "rawsecret_svc_abc", next: "rawsecret_svc_next" }),
      ]) {
        store[Symbol.for(DEFAULT_SERVICE_BRIDGE_SYMBOL)] = {
          serviceTicket: async () => {
            throw thrown
          },
        }
        const err = await serviceTicket(REQUEST, { env: {} })
        assert.equal(err.ok, false)
        if (!err.ok) {
          assert.equal(err.code, "RATE_LIMITED")
          assert.equal(err.message.includes("rawsecret_svc_abc"), false)
          assert.equal(err.next.includes("rawsecret_svc_next"), false)
        }
      }
      status = 200
      body = { ticket: "st_unscoped", service: "messaging", name: "assistant", agent: "agt_agent_1" }
      const unconfirmed = await serviceTicket({ ...REQUEST, project: "prj_team_1" }, { endpoint, env: {} })
      assert.equal(unconfirmed.ok, false)
      if (!unconfirmed.ok) assert.equal(unconfirmed.code, "PERMISSION_DENIED")
    } finally {
      clearServiceBridges()
      await new Promise<void>((closed) => server.close(() => closed()))
    }
  })
})

function requestDefaults(declared: Manifest) {
  return { manifest: declared, env: {} }
}
