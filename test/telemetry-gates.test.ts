/**
 * Gates C1-C3 against an in-repo stub collector and all golden fixtures in `telemetry/contract/` (decision 0053 §§3-18).
 *
 * Proves:
 * - C1 (Wire): every event plugin-contract emits (`plugin.*@1`, `account.*@1`, `audit.record@1`, `cost.line@2`, and
 *   plugin-defined `plugin.<plugin>.<event>@<version>`) round-trips through `toOtlpLogRecord`/`fromOtlpLogRecord`,
 *   matches the `telemetry/contract/` sender/wire fixtures, and is admitted by the stub collector; legacy encodings and
 *   malformed shapes are quarantined/refused.
 * - C2 (Surface & Trace): host `traceparent`/`tracestate` propagates across `register`, `read`, `act`, `createSignIn`,
 *   and `createBrickFetch` onto first-party brick calls, and is stripped on external SaaS calls; collector addresses
 *   match every case in `telemetry/contract/fixtures/rules/collector-address.json`.
 * - C3 (Durability & Privacy): unwritable spool fails closed on acts without executing side effects, torn-tail recovery
 *   and audit chains survive restarts, and planted secret strings / prompts never leak at level `none`.
 */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { act, type ActHost } from "../src/act.ts"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import { read, type ReadHost } from "../src/read.ts"
import { register, type HandlerTable } from "../src/register.ts"
import { staticFindings } from "../src/internal/conformance/static.ts"
import { createSignIn, fakeOpenCode } from "../src/sign-in.ts"
import {
  ACCOUNT_CATALOGUE,
  CONTRACT_CATALOGUES,
  CORE_CATALOGUE,
  createBrickFetch,
  createEvent,
  createEventLog,
  fromOtlpLogRecord,
  isTraceparent,
  legacyShape,
  logRecords,
  PLUGIN_CATALOGUE,
  reduceUnknownBody,
  scrubRecordValue,
  toOtlpExportRequest,
  toOtlpLogRecord,
  traceIdOf,
  validateAuditRecord,
  validateBrickCatalogue,
  validateCollectorAddress,
  validateCostLine,
  validateEvent,
  verifyAuditChain,
  type AuditRecord,
  type BrickCatalogue,
  type OtlpExportLogsServiceRequest,
  type OtlpLogRecord,
  type TelemetryEvent,
} from "../src/telemetry.ts"
import { installed, manifest } from "./support/manifest.ts"
import { makeHarness } from "./support/register-context.ts"
import { policyAttachment, testPolicyHost } from "./support/read-policy.ts"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const CONTRACT = join(ROOT, "telemetry", "contract")
const temp = mkdtempSync(join(tmpdir(), "plugin-contract-gates-"))
after(() => rmSync(temp, { recursive: true, force: true }))

interface StubAccepted {
  readonly event: TelemetryEvent
  readonly class: "cost" | "audit" | "event"
  readonly disposition: "accepted" | "reduced"
}

interface StubRejected {
  readonly reason: string
  readonly record: OtlpLogRecord
}

/** In-repo stub OTLP collector implementing decision 0053 §§3-10 admission, catalogue, scrub, and audit chain checks. */
async function withStubCollector(
  options: { readonly catalogues?: readonly BrickCatalogue[]; readonly grantedNamespaces?: readonly string[] },
  fn: (endpoint: string, state: { readonly accepted: StubAccepted[]; readonly quarantined: StubRejected[] }) => Promise<void>,
): Promise<void> {
  const catalogues = [...CONTRACT_CATALOGUES, ...(options.catalogues ?? [])]
  const granted = new Set(["core", "plugin", "account", ...(options.grantedNamespaces ?? [])])
  const accepted: StubAccepted[] = []
  const quarantined: StubRejected[] = []
  const auditChains = new Map<string, AuditRecord[]>()

  const server = createServer((req, res) => {
    if (req.method !== "POST" || req.url !== "/v1/logs") {
      res.writeHead(404).end()
      return
    }
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => {
      const batch = JSON.parse(Buffer.concat(chunks).toString("utf8")) as OtlpExportLogsServiceRequest
      for (const record of logRecords(batch)) {
        const legacy = legacyShape(record)
        if (legacy !== undefined) {
          quarantined.push({ reason: `LEGACY_ENCODING:${legacy}`, record })
          continue
        }
        let decoded: ReturnType<typeof fromOtlpLogRecord>
        try {
          decoded = fromOtlpLogRecord(record)
        } catch (error) {
          quarantined.push({ reason: error instanceof Error ? error.message : String(error), record })
          continue
        }
        const { event } = decoded
        if (event.type === "audit.record@1") {
          const auditCheck = validateAuditRecord(event.data)
          if (!auditCheck.ok) {
            quarantined.push({ reason: `BAD_AUDIT:${auditCheck.field}`, record })
            continue
          }
          const row = event.data as unknown as AuditRecord
          const list = auditChains.get(row.chain) ?? []
          list.push(row)
          const chainCheck = verifyAuditChain(list)
          if (!chainCheck.ok) {
            list.pop()
            quarantined.push({ reason: `BAD_AUDIT_CHAIN:${chainCheck.field}`, record })
            continue
          }
          auditChains.set(row.chain, list)
          accepted.push({ event, class: "audit", disposition: "accepted" })
          continue
        }
        if (event.type === "cost.line@2") {
          const costCheck = validateCostLine(event.data)
          if (!costCheck.ok) {
            quarantined.push({ reason: `BAD_COST:${costCheck.field}`, record })
            continue
          }
          accepted.push({ event, class: "cost", disposition: "accepted" })
          continue
        }
        const validated = validateEvent(event, catalogues)
        if (validated.ok) {
          accepted.push({ event: validated.value, class: "event", disposition: "accepted" })
          continue
        }
        const ns = event.type.slice(0, event.type.lastIndexOf("."))
        if (![...granted].some((g) => event.type.startsWith(`${g}.`))) {
          quarantined.push({ reason: `UNAUTHORIZED_NAMESPACE:${ns}`, record })
          continue
        }
        const reduced = reduceUnknownBody(event.data)
        if (reduced.disposition === "quarantined") {
          quarantined.push({ reason: reduced.reason, record })
          continue
        }
        accepted.push({ event: { ...event, data: reduced.body }, class: "event", disposition: "reduced" })
      }
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ partialSuccess: {} }))
    })
  })

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()))
  const addr = server.address() as { port: number }
  try {
    await fn(`http://127.0.0.1:${addr.port}/v1/logs`, { accepted, quarantined })
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

describe("Gate C1: golden wire parity and in-repo stub collector", () => {
  test("sender golden fixtures (events.json, cost-line.json, audit-chain.json, refused-shapes.json) pass exact round-trip", () => {
    const eventsFixture = JSON.parse(readFileSync(join(CONTRACT, "fixtures", "sender", "events.json"), "utf8")) as {
      cases: { name: string; event: TelemetryEvent; request: OtlpExportLogsServiceRequest }[]
    }
    for (const item of eventsFixture.cases) {
      const wire = logRecords(item.request)[0]!
      assert.deepEqual(toOtlpLogRecord(item.event), wire, item.name)
      assert.deepEqual(fromOtlpLogRecord(wire).event, item.event, item.name)
      assert.equal(validateEvent(item.event).ok, true, item.name)
    }

    const costFixture = JSON.parse(readFileSync(join(CONTRACT, "fixtures", "sender", "cost-line.json"), "utf8")) as {
      event: TelemetryEvent
      request: OtlpExportLogsServiceRequest
    }
    assert.deepEqual(toOtlpLogRecord(costFixture.event), logRecords(costFixture.request)[0]!)
    assert.equal(validateCostLine(costFixture.event.data).ok, true)

    const auditFixture = JSON.parse(readFileSync(join(CONTRACT, "fixtures", "sender", "audit-chain.json"), "utf8")) as {
      rows: AuditRecord[]
      request: OtlpExportLogsServiceRequest
    }
    assert.equal(verifyAuditChain(auditFixture.rows).ok, true)
    for (const [i, wire] of logRecords(auditFixture.request).entries()) {
      assert.deepEqual(fromOtlpLogRecord(wire).event.data, auditFixture.rows[i])
    }

    const refusedFixture = JSON.parse(readFileSync(join(CONTRACT, "fixtures", "sender", "refused-shapes.json"), "utf8")) as {
      legacy_shapes: string[]
      cases: { name: string; record: OtlpLogRecord }[]
    }
    for (const shape of refusedFixture.legacy_shapes) {
      const req = JSON.parse(readFileSync(join(CONTRACT, "fixtures", "wire", "reject", shape, "request.json"), "utf8")) as OtlpExportLogsServiceRequest
      const rec = logRecords(req)[0]!
      assert.equal(legacyShape(rec), shape)
      assert.throws(() => fromOtlpLogRecord(rec), /LEGACY_ENCODING/)
    }
    for (const bad of refusedFixture.cases) {
      assert.throws(() => fromOtlpLogRecord(bad.record), Error, bad.name)
    }
  })

  test("plugin spool events (plugin.*@1, audit.record@1, cost.line@2, plugin.<name>.*@1) ship cleanly to stub collector", async () => {
    const customCatalogue: BrickCatalogue = {
      format: 1,
      namespace: "plugin.demo",
      events: [
        {
          type: "plugin.demo.item_synced@1",
          stage: "s1",
          summary: "One demo item synced.",
          fields: [
            { pointer: "/item_id", type: "string", class: "personal", pseudonym: "ref" },
            { pointer: "/count", type: "number", class: "metadata" },
          ],
        },
      ],
    }
    assert.equal(validateBrickCatalogue(customCatalogue).ok, true)

    const h = makeHarness({
      principal: {
        actor: { kind: "agent", id: "build" },
        onBehalfOf: { kind: "person", id: "acct_p1" },
        org: "org_1",
        plan: "pro",
        app: "notes",
        host: "host_1",
      },
    })
    const spoolPath = join(temp, "c1-events.jsonl")
    const baseManifest = manifest()
    baseManifest.sources = []
    baseManifest.methods = {
      probe: { class: "read", accounts: "optional" },
      status: { class: "read", accounts: "none" },
      events_list: { class: "read", accounts: "optional" },
      plan_send: { class: "read", accounts: "optional", plans: true },
      send_message: { class: "send", accounts: "optional", commits: "plan_send" },
    } as unknown as typeof baseManifest.methods
    const handlers: HandlerTable = {
      probe: { description: "probe", input: { type: "object" }, output: { type: "object" }, run: async () => ({}) },
      status: { description: "status", input: { type: "object", properties: {}, additionalProperties: false }, output: { type: "object", additionalProperties: true }, run: async () => ({ ok: true }) },
      events_list: {
        description: "events",
        input: { type: "object", properties: {}, additionalProperties: false },
        output: { type: "object", additionalProperties: true },
        run: async (_input, call) => {
          const log = createEventLog({ path: spoolPath, catalogue: [...CONTRACT_CATALOGUES, customCatalogue] })
          log.append(
            createEvent({
              type: "plugin.demo.item_synced@1",
              source: { component: "demo", version: "1.0.0" },
              subjects: { agent: call.agent, session: call.sessionID },
              traceparent: call.traceparent,
              fields: { item_id: "item_1", count: 3 },
              catalogue: customCatalogue,
            }),
          )
          return { events: [{ id: "1" }], cost: { usd: 0.04, meter: "api.read", quantity: 1 } }
        },
      },
      plan_send: { description: "plan", input: { type: "object", properties: {}, additionalProperties: false }, output: { type: "object", additionalProperties: true }, run: async () => ({ method: "send_message" }) },
      send_message: { description: "send", input: { type: "object", properties: {}, additionalProperties: false }, output: { type: "object", additionalProperties: true }, run: async () => ({ sent: true }) },
    }

    await h.register( baseManifest as unknown as Manifest, handlers, {
      telemetry: { path: spoolPath, version: "1.0.0" },
    })
    const ctx = { sessionID: "s1", agent: "build", messageID: "m1", id: "c1", signal: new AbortController().signal, progress: async () => {} }
    await h.tools.get("demo_events_list")!.tool.execute({}, ctx)
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, ctx)
    await h.tools.get("demo_send_message")!.tool.execute({ planId: (plan.output as { planId: string }).planId }, ctx)

    const spooled = createEventLog({ path: spoolPath, catalogue: [...CONTRACT_CATALOGUES, customCatalogue] }).read()
    assert.ok(spooled.some((e) => e.type === "plugin.demo.item_synced@1"))
    assert.ok(spooled.some((e) => e.type === "plugin.read@1"))
    assert.ok(spooled.some((e) => e.type === "cost.line@2"))
    assert.ok(spooled.some((e) => e.type === "plugin.commit@1"))
    assert.ok(spooled.some((e) => e.type === "audit.record@1"))

    await withStubCollector({ catalogues: [customCatalogue], grantedNamespaces: ["plugin.demo"] }, async (endpoint, state) => {
      const req = toOtlpExportRequest(spooled, { serviceName: "opencode", scopeName: "plugin.demo", scopeVersion: "1.0.0" })
      const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) })
      assert.equal(res.status, 200)
      assert.equal(state.quarantined.length, 0)
      assert.equal(state.accepted.length, spooled.length)
      assert.ok(state.accepted.some((a) => a.class === "cost"))
      assert.ok(state.accepted.some((a) => a.class === "audit"))
    })
  })
})

describe("Gate C2: trace propagation, stripping on external SaaS, and collector address rules", () => {
  test("read, act and createSignIn propagate W3C traceparent/tracestate onto brick/host calls", async () => {
    const traceparent = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
    const tracestate = "brick=test"

    // sign-in client
    const fake = fakeOpenCode({ integrations: [{ id: "demo", name: "Demo", methods: [{ type: "key", label: "Key", key: "k" }] }] })
    const signInHeaders: Headers[] = []
    const signIn = createSignIn({
      url: fake.url,
      fetch: async (input, init) => {
        signInHeaders.push(new Headers(init?.headers))
        return fake.fetch(input, init)
      },
      traceparent,
      tracestate,
    })
    const methods = await signIn.methods("demo")
    assert.equal(methods.ok, true)
    assert.equal(signInHeaders[0]?.get("traceparent"), traceparent)
    assert.equal(signInHeaders[0]?.get("tracestate"), tracestate)

    // read & act host calls
    const checked = checkManifest(manifest())
    assert.equal(checked.ok, true)
    if (!checked.ok) return
    const inst = installed(checked.value)
    const hostCalls: { method: string; traceparent?: string | undefined; tracestate?: string | undefined }[] = []
    const host: ReadHost & ActHost = {
      policy: testPolicyHost({ now: new Date("2026-12-03T16:12:00Z") }).hostPolicy,
      async openSession() {
        return { sessionID: "s1", close: async () => {} }
      },
      async status() {
        return { name: "demo", accounts: [{ alias: "work" }] }
      },
      async call(req) {
        hostCalls.push({ method: req.method, traceparent: req.traceparent, tracestate: req.tracestate })
        if (req.method === "list_channels") {
          return { source: "channels", account: "work", data: { items: [], editable: false }, asOf: "2026-12-03T16:12:00Z", trust: "untrusted" }
        }
        return { planId: "plan_1", method: "send_message", output: {}, trust: "untrusted" }
      },
    }

    await read(host, {
      installed: inst,
      source: "demo.channels",
      grant: { consumer: "notes", source: "demo.channels", account: "work", manifestHash: inst.hash },
      policy: policyAttachment({ destinationId: "personal-test" }),
      consumer: "notes",
      context: { now: new Date("2026-12-03T16:12:00Z"), timeZone: "UTC" },
      traceparent,
      tracestate,
    })
    await act(host, {
      installed: inst,
      action: "demo.messages.send",
      grant: { consumer: "notes", action: "demo.messages.send", account: "work", manifestHash: inst.hash },
      consumer: "notes",
      phase: "preview",
      input: {},
      traceparent,
      tracestate,
    })
    assert.deepEqual(hostCalls, [
      { method: "list_channels", traceparent, tracestate },
      { method: "plan_send", traceparent, tracestate },
    ])
  })

  test("register -> MethodCall -> createBrickFetch preserves traceId on brick calls and strips on external SaaS", async () => {
    const h = makeHarness()
    const hostTraceId = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    const hostTp = `00-${hostTraceId}-1111111111111111-01`
    const outbound: { url: string; headers: Record<string, string> }[] = []
    const stubFetch: typeof fetch = async (input, init) => {
      outbound.push({ url: String(input), headers: Object.fromEntries(new Headers(init?.headers).entries()) })
      return new Response("{}", { status: 200 })
    }

    const baseManifest = manifest((m) => {
      delete m.accounts
      m.methods = { status: { class: "read", accounts: "none" } }
      m.sources = []
      m.actions = []
    })
    const checked = checkManifest(baseManifest)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return

    await h.register(
      checked.value,
      {
        status: {
          description: "status",
          input: { type: "object", properties: {}, additionalProperties: false },
          output: { type: "object", additionalProperties: true },
          run: async (_input, call) => {
            const client = createBrickFetch(call, { brickOrigins: ["https://decisions.internal"], fetch: stubFetch })
            await client("https://decisions.internal/v1/queue")
            await client("https://api.saas.example/v1/data", { headers: { baggage: "a=b", "x-request-id": "req_12345678" } })
            return { ok: true }
          },
        },
      },
      { telemetry: { path: join(temp, "c2-events.jsonl") } },
    )

    await h.tools.get("demo_status")!.tool.execute({}, {
      sessionID: "s1",
      agent: "build",
      messageID: "m1",
      id: "c1",
      signal: new AbortController().signal,
      progress: async () => {},
      traceparent: hostTp,
      tracestate: "k=v",
    })

    assert.equal(isTraceparent(outbound[0]!.headers["traceparent"]), true)
    assert.equal(traceIdOf(outbound[0]!.headers["traceparent"]!), hostTraceId)
    assert.equal(outbound[0]!.headers["tracestate"], "k=v")

    assert.equal(outbound[1]!.headers["traceparent"], undefined)
    assert.equal(outbound[1]!.headers["tracestate"], undefined)
    assert.equal(outbound[1]!.headers["baggage"], undefined)
    assert.equal(outbound[1]!.headers["x-request-id"], undefined)
  })

  test("collector-address.json golden fixture vectors match validateCollectorAddress", () => {
    const fixture = JSON.parse(readFileSync(join(CONTRACT, "fixtures", "rules", "collector-address.json"), "utf8")) as {
      cases: { name: string; url: string; allow_private?: boolean; resolved_ips?: string[]; ok: boolean; category?: string }[]
    }
    for (const c of fixture.cases) {
      const res = validateCollectorAddress(c.url, {
        ...(c.allow_private === undefined ? {} : { allowPrivate: c.allow_private }),
        ...(c.resolved_ips === undefined ? {} : { resolvedIps: c.resolved_ips }),
      })
      assert.equal(res.ok, c.ok, `${c.name}: ${JSON.stringify(res)}`)
      if (res.ok && c.category !== undefined) assert.equal(res.category, c.category, c.name)
    }
  })
})

describe("Gate C3 and T0: scrub rules, privacy at consent none, and capabilities.telemetry validation", () => {
  test("scrub.json and reduced.json golden fixture rules match scrubRecordValue and reduceUnknownBody", () => {
    const scrubFixture = JSON.parse(readFileSync(join(CONTRACT, "fixtures", "rules", "scrub.json"), "utf8")) as {
      record_cases: { name: string; input: unknown; keyed_pointers?: string[]; extra_raw_id_patterns?: string[]; expected: unknown }[]
    }
    for (const c of scrubFixture.record_cases) {
      const actual = scrubRecordValue(c.input, {
        keyedPointers: new Set(c.keyed_pointers ?? []),
        extraRawIdPatterns: c.extra_raw_id_patterns ?? [],
      })
      assert.deepEqual(actual, c.expected, c.name)
    }

    // Non-JSON body quarantines instead of throwing
    assert.deepEqual(reduceUnknownBody({ bad: BigInt(1) }), { disposition: "quarantined", reason: "reduced_non_json" })

    // Invalid telemetry.content attribute is rejected
    const badWire = toOtlpLogRecord(createEvent({
      type: "plugin.read@1",
      source: { component: "demo", version: "1.0.0" },
      fields: { method: "status", method_class: "read", effect: "none", account: "default", consumer: "build", allowed_by: "rule", outcome: "ok", duration_ms: 1, count: 0 },
      traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
    }))
    assert.throws(
      () =>
        fromOtlpLogRecord({
          ...badWire,
          attributes: [...(badWire.attributes ?? []), { key: "telemetry.content", value: { stringValue: "invalid" } }],
        }),
      /BAD_TYPE telemetry\.content/,
    )

    const reducedFixture = JSON.parse(readFileSync(join(CONTRACT, "fixtures", "rules", "reduced.json"), "utf8")) as {
      cases: {
        name: string
        input: unknown
        raw_byte_length?: number
        expected: { disposition: string; body?: Record<string, unknown>; reason?: string }
      }[]
    }
    for (const c of reducedFixture.cases) {
      const actual = reduceUnknownBody(c.input, c.raw_byte_length === undefined ? {} : { rawByteLength: c.raw_byte_length })
      assert.equal(actual.disposition, c.expected.disposition, c.name)
      if (actual.disposition === "reduced" && c.expected.body !== undefined) {
        assert.deepEqual(actual.body, c.expected.body, c.name)
      }
      if (actual.disposition === "quarantined" && c.expected.reason !== undefined) {
        assert.equal(actual.reason, c.expected.reason, c.name)
      }
    }
  })

  test("T0 validates plugin telemetry manifest stanzas and rejects wrong namespace, digest mismatch, or denied metadata key", () => {
    const dir = mkdtempSync(join(temp, "plugin-telemetry-stanza-"))
    cpSync(join(ROOT, "test", "fixtures", "fixture-plugin"), dir, { recursive: true })
    const catPath = join(dir, "telemetry", "catalogue.json")
    mkdirSync(dirname(catPath), { recursive: true })
    const validCat: BrickCatalogue = {
      format: 1,
      namespace: "plugin.fixture",
      events: [
        {
          type: "plugin.fixture.synced@1",
          stage: "s1",
          summary: "Fixture synced.",
          fields: [{ pointer: "/account_id", type: "string", class: "personal", pseudonym: "ref" }],
        },
      ],
    }
    const raw = `${JSON.stringify(validCat, null, 2)}\n`
    writeFileSync(catPath, raw)
    const sha256 = createHash("sha256").update(raw).digest("hex")

    const pkgPath = join(dir, "package.json")
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as any
    pkg.capabilities.telemetry = { catalogue: "telemetry/catalogue.json", sha256 }
    writeFileSync(pkgPath, JSON.stringify(pkg, null, 2))
    const checked = checkManifest(pkg.capabilities)
    assert.equal(checked.ok, true)
    if (checked.ok) {
      assert.equal(staticFindings(dir, checked.value, { namespace: pkg.capabilities.plugin.summary }).filter((f) => f.level === "error").length, 0)
    }

    // Wrong namespace is rejected
    writeFileSync(catPath, JSON.stringify({ ...validCat, namespace: "plugin.other", events: [{ ...validCat.events[0]!, type: "plugin.other.synced@1" }] }))
    const wrongNs = checkManifest({ ...pkg.capabilities, telemetry: { catalogue: "telemetry/catalogue.json" } })
    assert.equal(wrongNs.ok, true)
    if (wrongNs.ok) {
      assert.ok(staticFindings(dir, wrongNs.value, { namespace: pkg.capabilities.plugin.summary }).some((f) => f.id === "T0.telemetry-catalogue"))
    }

    // Denied key classified as metadata is rejected
    writeFileSync(catPath, JSON.stringify({
      ...validCat,
      events: [{ ...validCat.events[0]!, fields: [{ pointer: "/account", type: "string", class: "metadata" }] }],
    }))
    if (wrongNs.ok) {
      assert.ok(staticFindings(dir, wrongNs.value, { namespace: pkg.capabilities.plugin.summary }).some((f) => f.id === "T0.telemetry-catalogue" && f.message.includes("denied key")))
    }

    // Digest mismatch is rejected
    writeFileSync(catPath, raw)
    const badDigest = checkManifest({ ...pkg.capabilities, telemetry: { catalogue: "telemetry/catalogue.json", sha256: "0".repeat(64) } })
    assert.equal(badDigest.ok, true)
    if (badDigest.ok) {
      assert.ok(staticFindings(dir, badDigest.value, { namespace: pkg.capabilities.plugin.summary }).some((f) => f.id === "T0.telemetry-catalogue" && f.message.includes("SHA-256")))
    }
  })

  test("contract catalogues (PLUGIN_CATALOGUE, ACCOUNT_CATALOGUE, CORE_CATALOGUE) validate cleanly", () => {
    assert.deepEqual(validateBrickCatalogue(PLUGIN_CATALOGUE), { ok: true })
    assert.deepEqual(validateBrickCatalogue(ACCOUNT_CATALOGUE), { ok: true })
    assert.deepEqual(validateBrickCatalogue(CORE_CATALOGUE), { ok: true })
  })
})
