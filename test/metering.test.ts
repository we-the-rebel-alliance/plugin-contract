import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, test } from "node:test"
import type { Grant } from "../src/access.ts"
import { AUDIT_SCHEMA, auditReport, renderAuditReport } from "../src/audit.ts"
import { isBrokerAnswer, isBrokerRequest, sourceReader, type BrokerAnswer, type BrokerRequest } from "../src/catalog/broker.ts"
import { MAX_USD, MAX_USD_MICROS, usageMicros, usdMicrosOf } from "../src/internal/cost.ts"
import { checkManifest, consentHash, MANIFEST_SCHEMA, manifestHash, type InstalledManifest } from "../src/manifest.ts"
import { eventsListResult, PAGE_SCHEMA, PROBE_SCHEMA, probeResultProblems, resultProblems } from "../src/internal/events.ts"
import { noRetryPaidFailure, UNMEASURED_USAGE_NEXT } from "../src/internal/read-usage.ts"
import { validate } from "../src/register/validate.ts"
import { SCHEMAS } from "../src/schemas.ts"
import {
  beginReadPolicy,
  checkAuthorityEvidence,
  compileReadPolicySource,
  createCursorRecord,
  cursorBindingHash,
  sourcePolicyProblems,
  verifyCachedRead,
  verifyCursorCommit,
  verifyDirectIngest,
  verifyReadAt,
  verifyReadUsage,
  type ReadAuthorityBinding,
  type ReadAuthorityHost,
  type ReadAuthorityQuery,
  type ReadAuthorityResult,
  type ReadPolicyPlan,
  type ReadPolicySource,
} from "../src/read-policy.ts"
import { probe, read, readDetail, type ReadHost, type ReadRequest } from "../src/read.ts"
import { installed, manifest } from "./support/manifest.ts"
import { policyAttachment, testPolicyHost } from "./support/read-policy.ts"

const NOW = new Date("2026-12-22T10:00:00Z")
const CONTEXT = { now: NOW, timeZone: "UTC", me: "mailto:ana@example.org" }
const H_A = `sha256:${"a".repeat(64)}`
const H_B = `sha256:${"b".repeat(64)}`
const H_C = `sha256:${"c".repeat(64)}`

const BILLED = { class: "billed" as const, units: [{ per: "call", usd: 0.01 }] }
const METERED_UNKNOWN = { class: "metered" as const }
const COST_AUTHORITY = { bound: { usd_micros: 20_000 }, ceiling: { usd_micros: 50_000 } }

function auditReportWithCost(cost: unknown) {
  return {
    person: "ana@example.org",
    plugins: [
      {
        package: "@example/acme",
        version: "1.0.0",
        manifestHash: H_A,
        access: "all",
        sources: [
          {
            id: "acme.audit",
            method: "list_audit",
            operations: ["audit.list"],
            accounts: "optional",
            private: false,
            cost,
            grants: [],
          },
        ],
        actions: [],
        methods: [],
      },
    ],
    problems: [],
  }
}

function meteringFixture() {
  return JSON.parse(readFileSync(new URL("../fixtures/v2/reads/metering-vectors.json", import.meta.url), "utf8"))
}

function applyPatches(base: unknown, patches: readonly { readonly path: readonly (string | number)[]; readonly value?: unknown; readonly delete?: boolean }[] = []): any {
  const value = structuredClone(base)
  for (const patch of patches) {
    const path = [...patch.path]
    const key = path.pop()
    if (key === undefined) continue
    const parent = path.reduce((current, part) => current[part as keyof typeof current], value as any)
    if (patch.delete === true) delete parent[key]
    else parent[key] = structuredClone(patch.value)
  }
  return value
}

function callCode(result: { readonly ok: boolean; readonly failure?: { readonly code: string } }): string {
  return result.ok ? "ok" : result.failure!.code
}

function paidInstalled(cost: unknown = BILLED, source = 1): InstalledManifest {
  const checked = checkManifest(
    manifest((m) => {
      m.sources[source].cost = structuredClone(cost)
    }),
  )
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return installed(checked.value)
}

function demoEvidence(plugin: InstalledManifest, overrides: Record<string, unknown> = {}): ReadAuthorityBinding {
  const source = plugin.manifest.sources.find((entry: any) => entry.id === "demo.channels") ?? plugin.manifest.sources[0]!
  return {
    principal: "prn_1",
    consumer: "notes.home",
    tenant: "tenant-a",
    destination: { id: "personal-1", kind: "personal" as const, authorized: true },
    bindingId: "bnd_1",
    plugin: "demo",
    package: plugin.package,
    version: plugin.version,
    source: source.id,
    account: "ana@example.com",
    manifestHash: plugin.hash,
    consentHash: consentHash(plugin.manifest),
    packageHash: H_C,
    grantId: "grn_test",
    grantRevision: 3,
    selection: { kind: "whole" as const },
    expiresAt: "2026-12-22T11:00:00Z",
    feedParameters: {},
    authorities: [],
    ...overrides,
  } as ReadAuthorityBinding
}

function sequenceHost(
  evidence: readonly ReadAuthorityBinding[],
  usage: { readonly micros?: number | null; readonly invocationId?: string | null; readonly dispatched?: readonly string[] } = {},
): { readonly host: ReadAuthorityHost; readonly queries: ReadAuthorityQuery[] } {
  const queries: ReadAuthorityQuery[] = []
  const dispatched = new Set(usage.dispatched ?? [])
  const directProofs = new Set<string>()
  let index = 0
  const host: ReadAuthorityHost = {
    now: () => NOW,
    async resolve(query: ReadAuthorityQuery): Promise<ReadAuthorityResult> {
      queries.push(query)
      const base = evidence[Math.min(index, evidence.length - 1)]!
      index += 1
      if (query.check === "dispatch" && query.invocationId !== undefined) dispatched.add(query.invocationId)
      if (query.check === "direct" && typeof query.provenance === "string" && query.provenanceDigest === undefined) {
        directProofs.add(query.provenance)
      }
      if (query.usageInvocationId === undefined || usage.micros === null) return { ok: true, evidence: base }
      if (!dispatched.has(query.usageInvocationId) && !(query.check === "direct" && typeof query.provenance === "string" && directProofs.has(query.provenance))) {
        return { ok: true, evidence: base }
      }
      const invocationId =
        usage.invocationId === undefined || usage.invocationId === null ? query.usageInvocationId : usage.invocationId
      return {
        ok: true,
        evidence: { ...base, usage: { invocationId, usd_micros: usage.micros ?? 10_000 } },
      }
    },
  }
  return { host, queries }
}

function readHost(policy: ReadHost["policy"], answer: unknown, accounts: readonly string[] = ["ana@example.com"]) {
  const calls: { readonly method: string; readonly input: Readonly<Record<string, unknown>> }[] = []
  let statuses = 0
  const host: ReadHost = {
    policy,
    async openSession() {
      return { sessionID: "ses_metering", close: async () => undefined }
    },
    async status() {
      statuses += 1
      return { name: "demo", accounts: accounts.map((alias) => ({ alias })) }
    },
    async call({ method, input }) {
      calls.push({ method, input })
      return answer
    },
  }
  return { host, calls, statuses: () => statuses }
}

const SNAPSHOT_DATA = { items: [{ id: "n1", text: "One" }], editable: false }

function snapshotAnswer(cost?: unknown, extra: Record<string, unknown> = {}) {
  return {
    source: "channels",
    account: "ana@example.com",
    data: SNAPSHOT_DATA,
    asOf: "2026-12-22T09:41:00Z",
    trust: "untrusted",
    ...(cost === undefined ? {} : { cost }),
    ...extra,
  }
}

function requestFor(plugin: InstalledManifest, extra: Partial<ReadRequest> = {}): ReadRequest {
  return {
    installed: plugin,
    source: "demo.channels",
    consumer: "notes.home",
    grant: { consumer: "notes.home", source: "demo.channels", account: "ana@example.com", manifestHash: plugin.hash },
    policy: policyAttachment({ destinationId: "personal-1" }),
    context: CONTEXT,
    ...extra,
  }
}

function findCostContainers(node: unknown, found: any[] = []): any[] {
  if (Array.isArray(node)) {
    for (const item of node) findCostContainers(item, found)
    return found
  }
  if (typeof node !== "object" || node === null) return found
  const record = node as Record<string, any>
  const variants = record["oneOf"] ?? record["anyOf"]
  if (
    Array.isArray(variants) &&
    variants.some((variant: any) => variant?.properties?.class?.const === "free") &&
    variants.some((variant: any) => variant?.properties?.class?.const === "metered")
  ) {
    found.push(record)
  }
  for (const value of Object.values(record)) findCostContainers(value, found)
  return found
}

describe("source cost declarations", () => {
  const vectors = meteringFixture()

  test("shared metering vectors cover compilation, manifest, audit and read policy identically", () => {
    for (const vector of vectors.sourceCases) {
      const source = applyPatches(vectors.sources[vector.source], vector.mutations) as ReadPolicySource
      const problems = sourcePolicyProblems(source)
      assert.equal(problems.length === 0, vector.expectValid, `${vector.name}: ${problems.join("; ")}`)
      if (!vector.expectValid && vector.problem !== undefined) {
        assert.ok(problems.some((problem) => problem.toLowerCase().includes(vector.problem.toLowerCase())), `${vector.name}: ${problems.join("; ")}`)
      }
      const compiled = compileReadPolicySource(source as never)
      assert.equal(compiled.ok, vector.expectValid, `${vector.name}: ${compiled.ok ? "" : compiled.failure.message}`)
      if (!compiled.ok) assert.equal(compiled.failure.code, "SCHEMA_VIOLATION", vector.name)

      const candidate = manifest((m) => {
        m.sources[0].cost = structuredClone(source.cost)
        m.sources[1].cost = structuredClone(source.cost)
      })
      const checked = checkManifest(candidate)
      assert.equal(checked.ok, vector.expectValid, `${vector.name}: ${checked.ok ? "" : checked.problems.join("; ")}`)
      const schemaChecked = MANIFEST_SCHEMA.check(candidate)
      assert.equal(schemaChecked.ok, vector.expectValid, `${vector.name}: ${schemaChecked.ok ? "" : schemaChecked.problems.join("; ")}`)
    }
  })

  test("published manifest and audit JSON Schemas carry the same conditional cost branches", () => {
    for (const schema of [MANIFEST_SCHEMA.jsonSchema(), AUDIT_SCHEMA.jsonSchema()]) {
      const containers = findCostContainers(schema)
      assert.ok(containers.length > 0)
      for (const container of containers) {
        const variants = container["oneOf"] ?? container["anyOf"]
        const byClass = new Map(variants.map((variant: any) => [variant.properties.class.const, variant]))
        const free = byClass.get("free") as any
        const billed = byClass.get("billed") as any
        const metered = byClass.get("metered") as any
        assert.ok(free && billed && metered)
        assert.equal(free.additionalProperties, false)
        assert.equal(billed.additionalProperties, false)
        assert.equal(metered.additionalProperties, false)
        assert.ok(billed.required.includes("units"))
        assert.equal(free.required.includes("units"), false)
        assert.equal(metered.required.includes("units"), false)
        assert.ok(metered.properties.units.minItems === 1)
        assert.ok(billed.properties.units.minItems === 1)
        const price = billed.properties.units.items.properties.usd
        assert.equal(price.exclusiveMinimum, 0)
        assert.equal(price.maximum, MAX_USD)
        assert.equal(price.multipleOf, 0.000001)
        assert.match(String(price.description), /binary64/)
        assert.match(String(price.description), /usd_micros/)
        assert.equal(metered.properties.units.items.properties.usd.maximum, MAX_USD)
        assert.equal(metered.properties.units.items.properties.usd.multipleOf, 0.000001)
        assert.match(String(metered.properties.units.items.properties.usd.description), /binary64/)
      }
    }
  })

  test("shared schema vectors agree across runtime validation and the actual published JSON Schemas", () => {
    const publishedCapabilities = JSON.parse(readFileSync(new URL("../dist/schemas/capabilities.json", import.meta.url), "utf8"))
    const publishedAudit = JSON.parse(readFileSync(new URL("../dist/schemas/audit.json", import.meta.url), "utf8"))
    const publishedEventsPage = JSON.parse(readFileSync(new URL("../dist/schemas/events.page.json", import.meta.url), "utf8")) as any
    assert.deepEqual(publishedCapabilities, MANIFEST_SCHEMA.jsonSchema())
    assert.deepEqual(publishedAudit, AUDIT_SCHEMA.jsonSchema())
    assert.deepEqual(publishedEventsPage, PAGE_SCHEMA)
    const pageCost = (publishedEventsPage as any).properties.cost
    assert.equal(pageCost.properties.usd.multipleOf, 0.000001)
    assert.equal(pageCost.properties.usd.maximum, MAX_USD)
    assert.equal(pageCost.properties.usd_micros.maximum, MAX_USD_MICROS)
    assert.match(String(pageCost.properties.usd.description), /binary64/)
    assert.match(String(pageCost.properties.usd.description), /usd_micros/)
    assert.match(String(pageCost.description), /binary64/)

    for (const vector of vectors.schemaCases.prices) {
      const cost = { class: "billed", units: [{ per: "call", usd: vector.usd }] }
      const candidate = manifest((m) => {
        m.sources[0].cost = structuredClone(cost)
        m.sources[1].cost = structuredClone(cost)
      })
      const checked = checkManifest(candidate)
      assert.equal(checked.ok, vector.valid, `${vector.name} checkManifest: ${checked.ok ? "" : checked.problems.join("; ")}`)
      assert.equal(MANIFEST_SCHEMA.check(candidate).ok, vector.valid, `${vector.name} manifest validator`)
      const viaPublishedManifest = validate(publishedCapabilities, candidate)
      assert.equal(viaPublishedManifest.ok, vector.valid, `${vector.name} capabilities.json: ${viaPublishedManifest.ok ? "" : viaPublishedManifest.problems.join("; ")}`)

      const report = auditReportWithCost(cost)
      assert.equal(AUDIT_SCHEMA.check(report).ok, vector.valid, `${vector.name} audit validator`)
      const viaPublishedAudit = validate(publishedAudit, report)
      assert.equal(viaPublishedAudit.ok, vector.valid, `${vector.name} audit.json: ${viaPublishedAudit.ok ? "" : viaPublishedAudit.problems.join("; ")}`)
    }

    for (const vector of vectors.sourceCases) {
      const source = applyPatches(vectors.sources[vector.source], vector.mutations)
      const report = auditReportWithCost(source.cost)
      assert.equal(AUDIT_SCHEMA.check(report).ok, vector.expectValid, `${vector.name} audit validator`)
      const viaPublishedAudit = validate(publishedAudit, report)
      assert.equal(viaPublishedAudit.ok, vector.expectValid, `${vector.name} audit.json: ${viaPublishedAudit.ok ? "" : viaPublishedAudit.problems.join("; ")}`)
    }

    const identity = { source: "messages", account: "ana", owner: { id: "mailto:ana@example.org", label: "Ana" } }
    const pageSchema = SCHEMAS.find((schema) => schema.name === "events.page")
    assert.ok(pageSchema)
    for (const vector of vectors.schemaCases.usageCosts) {
      const page = eventsListResult(identity, [], "c1", false, { cost: vector.cost as never })
      const problems = resultProblems(page)
      assert.equal(problems.length === 0, vector.valid, `${vector.name} resultProblems: ${problems.join("; ")}`)
      assert.equal(validate(publishedEventsPage, page).ok, vector.valid, `${vector.name} events.page.json`)
      assert.equal(validate(PAGE_SCHEMA, page).ok, vector.valid, `${vector.name} PAGE_SCHEMA`)
      assert.equal(pageSchema.check(page).ok, vector.valid, `${vector.name} bundle`)

      const probe = { source: "messages", account: "ana", owner: { id: "mailto:ana@example.org", label: "Ana" }, cost: vector.cost, trust: "untrusted" }
      assert.equal(probeResultProblems(probe).length === 0, vector.valid, `${vector.name} probeResultProblems`)
      assert.equal(validate(PROBE_SCHEMA, probe).ok, vector.valid, `${vector.name} PROBE_SCHEMA`)
    }
  })

  test("USD micro conversion boundaries are exact and safe", () => {
    assert.equal(usdMicrosOf(0), 0)
    assert.equal(usdMicrosOf(-0), 0)
    assert.equal(usdMicrosOf(0.000001), 1)
    assert.equal(usdMicrosOf(1e-6), 1)
    assert.equal(usdMicrosOf(1e9), 1_000_000_000_000_000)
    assert.equal(usdMicrosOf(MAX_USD), 9007199254740990)
    assert.equal(usdMicrosOf(9007199254.7409904), 9007199254740990)
    assert.equal(usdMicrosOf(9007199254.7409907), undefined)
    assert.equal(usdMicrosOf(1000000000.0000001), undefined)
    assert.equal(MAX_USD_MICROS, Number.MAX_SAFE_INTEGER)
    for (const refused of [-0.01, 0.0000001, 1.2345678, 1.0000000000000002, 9007199254.740992, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(usdMicrosOf(refused), undefined, String(refused))
    }
  })

  test("explicit own undefined usd fields are refused by measured usage conversion", () => {
    const source = BILLED
    const refused = [
      { usd: undefined },
      { usd: undefined, usd_micros: 10_000 },
      { usd_micros: undefined, usd: 0.01 },
      { units: undefined, usd: 0.01 },
    ]
    for (const usage of refused) {
      const checked = usageMicros(usage, source, "usage")
      assert.equal(checked.ok, false, JSON.stringify(Object.keys(usage)))
    }
  })

  test("metered without units is not free in audit or read policy; invalid classes and units disagreeing with schemas are refused", () => {
    const plugin = paidInstalled(METERED_UNKNOWN)
    const report = auditReport({ person: "ana@example.org", plugins: [plugin] })
    const source = report.plugins[0]!.sources.find((entry) => entry.id === "demo.channels")!
    assert.deepEqual(source.cost, { class: "metered" })
    assert.equal(AUDIT_SCHEMA.check(report).ok, true)
    assert.match(renderAuditReport(report), /metered: unit price unknown/)

    const badFree = structuredClone(report) as any
    badFree.plugins[0].sources.find((entry: any) => entry.id === "demo.channels").cost = { class: "free", units: [{ per: "call", usd: 0.01 }] }
    assert.equal(AUDIT_SCHEMA.check(badFree).ok, false)
    const badBilled = structuredClone(report) as any
    badBilled.plugins[0].sources.find((entry: any) => entry.id === "demo.channels").cost = { class: "billed" }
    assert.equal(AUDIT_SCHEMA.check(badBilled).ok, false)
    const meteredPriced = structuredClone(badBilled) as any
    meteredPriced.plugins[0].sources.find((entry: any) => entry.id === "demo.channels").cost = { class: "metered", units: [{ per: "call", usd: 0.01 }] }
    assert.equal(AUDIT_SCHEMA.check(meteredPriced).ok, true)
  })

  test("a manifest price unit must convert exactly to whole USD micros", () => {
    const checked = checkManifest(manifest((m) => (m.sources[0].cost = { class: "billed", units: [{ per: "call", usd: 0.0000001 }] })))
    assert.equal(checked.ok, false)
    if (!checked.ok) assert.ok(checked.problems.some((problem) => problem.includes("usd")))
  })

  test("events page cost accepts declared unit counts or one exact USD measure", () => {
    const identity = { source: "messages", account: "ana", owner: { id: "mailto:ana@example.org", label: "Ana" } }
    const problems = (cost: unknown) => resultProblems(eventsListResult(identity, [], "c1", false, { cost: cost as never }))
    const schemaProblems = (cost: unknown) => validate(PAGE_SCHEMA, eventsListResult(identity, [], "c1", false, { cost: cost as never }))
    assert.deepEqual(problems({ units: [{ per: "call", count: 1 }] }), [])
    assert.deepEqual(problems({ usd_micros: 10_000 }), [])
    assert.deepEqual(problems({ usd: 0.01 }), [])
    assert.deepEqual(problems({ units: [{ per: "call", count: 1 }], usd: 0.01 }), [])
    assert.notDeepEqual(problems({}), [])
    assert.notDeepEqual(problems({ usd_micros: 10_000, usd: 0.01 }), [])
    assert.notDeepEqual(problems({ usd_micros: -1 }), [])
    for (const bad of [
      {},
      { usd_micros: 10_000, usd: 0.01 },
      { usd_micros: 9007199254740992 },
      { usd_micros: -1 },
      { usd: 1.0000000000000002 },
      { usd: 9007199254.740992 },
      { usd: 1.2345678 },
      { usd: 0.01, currency: "USD" },
      { units: [], usd: 0.01 },
      { units: [] },
      { units: [{ per: "call", count: 1, extra: true }] },
      { units: [{ per: "call", count: 9007199254740992 }] },
    ]) {
      assert.notDeepEqual(problems(bad), [], JSON.stringify(bad))
      assert.equal(schemaProblems(bad).ok, false, JSON.stringify(bad))
    }
  })
})

describe("paid read authority and measured usage", () => {
  const vectors = meteringFixture()
  const baseQuery = vectors.query
  const baseEvidence = vectors.evidence

  test("shared authority vectors require a convertible host bound and current ceiling", () => {
    for (const vector of vectors.authorityCases) {
      const source = vectors.sources[vector.source] as ReadPolicySource
      const evidenceValue = applyPatches(baseEvidence, vector.evidencePatch)
      const query = applyPatches(baseQuery, vector.queryPatch)
      const result = checkAuthorityEvidence(source, query, evidenceValue, new Date(vectors.now))
      assert.equal(result.ok, vector.expect.ok, `${vector.name}: ${result.ok ? "" : result.failure.message}`)
      if (result.ok && vector.expect.ok) {
        if (vector.expect.cost !== undefined) assert.deepEqual(result.value.cost, vector.expect.cost, vector.name)
        if (vector.expect.cost === undefined) assert.equal(result.value.cost, undefined, vector.name)
      }
      if (!result.ok && !vector.expect.ok) assert.equal(result.failure.code, vector.expect.code, vector.name)
    }
  })

  test("shared usage vectors require host-authenticated exact usage for the invocation within bound and ceiling", () => {
    for (const vector of vectors.usageCases) {
      const source = vectors.sources[vector.source] as ReadPolicySource
      const plan = {
        source,
        invocationId: vectors.invocationId,
        ...(vector.cost === undefined
          ? {}
          : {
              cost: {
                bound: { usd_micros: vector.cost.boundMicros },
                ceiling: { usd_micros: vector.cost.ceilingMicros },
              },
            }),
      } as Pick<ReadPolicyPlan, "source" | "cost"> & { readonly invocationId: string }
      const result = verifyReadUsage(plan, Object.hasOwn(vector, "usage") ? vector.usage : undefined)
      assert.equal(result.ok, vector.expect.ok, `${vector.name}: ${result.ok ? "" : result.failure.message}`)
      if (result.ok && vector.expect.ok) assert.equal(result.value.usd_micros, vector.expect.usd_micros, vector.name)
      if (!result.ok && !vector.expect.ok) {
        assert.equal(result.failure.code, vector.expect.code, vector.name)
        assert.doesNotMatch(result.failure.next, /try again/i, vector.name)
      }
    }
  })

  test("missing, unconvertible and over-ceiling bounds refuse at preflight, dispatch, cache and delivery", async () => {
    const source = vectors.sources.billed as ReadPolicySource
    const base = {
      source,
      authority: undefined as unknown as ReadAuthorityHost,
      plugin: "acme",
      package: "@example/acme",
      version: "1.0.0",
      manifestHash: H_A,
      consentHash: H_B,
      consumer: "reader.one",
      account: "work",
      grantId: "grn_1",
      context: CONTEXT,
    }
    const evidenceFor = (cost?: unknown): ReadAuthorityBinding => {
      const value = structuredClone(baseEvidence) as Record<string, unknown>
      if (cost !== undefined) value["cost"] = cost
      else delete value["cost"]
      return value as unknown as ReadAuthorityBinding
    }
    const run = async (cost: unknown, check: "preflight" | "dispatch" | "cache" | "delivery" = "preflight") => {
      let evidence = evidenceFor(cost)
      const queries: ReadAuthorityQuery[] = []
      const authority: ReadAuthorityHost = {
        now: () => NOW,
        async resolve(query) {
          queries.push(query)
          return { ok: true, evidence }
        },
      }
      if (check === "preflight") return { result: await beginReadPolicy({ ...base, authority }), queries }
      const begun = await beginReadPolicy({ ...base, authority: { now: () => NOW, async resolve() { return { ok: true, evidence: evidenceFor(COST_AUTHORITY) } } } })
      assert.equal(begun.ok, true)
      if (!begun.ok) return { result: begun, queries }
      if (check === "cache") return { result: await verifyCachedRead(authority, begun.value, begun.value.cacheKey), queries }
      return { result: await verifyReadAt(authority, begun.value, check), queries }
    }
    for (const [cost, name] of [
      [undefined, "absent"],
      [{ bound: { usd_micros: 20_000 } }, "no ceiling"],
      [{ bound: { usd_micros: 20_000 }, ceiling: { usd_micros: 10_000 } }, "bound over ceiling"],
      [{ bound: { usd: 0.0000001 }, ceiling: { usd_micros: 50_000 } }, "unconvertible decimal"],
      [{ bound: { units: [{ per: "credit", count: 1 }] }, ceiling: { usd_micros: 50_000 } }, "unconvertible unit"],
    ] as const) {
      const preflight = await run(cost)
      assert.equal(callCode(preflight.result), "BUDGET_EXCEEDED", name)
      for (const checkpoint of ["dispatch", "cache", "delivery"] as const) {
        // Preflight succeeded with a valid bound; later checkpoints see the changed or absent cost authority.
        const changed = await run(cost, checkpoint)
        assert.equal(callCode(changed.result), "BUDGET_EXCEEDED", `${name} at ${checkpoint}`)
      }
    }
    // A changed ceiling at cache or dispatch also refuses with the current ceiling error.
    const lowered = { bound: { usd_micros: 20_000 }, ceiling: { usd_micros: 15_000 } }
    for (const checkpoint of ["dispatch", "cache", "delivery"] as const) {
      const result = await run(lowered, checkpoint)
      assert.equal(callCode(result.result), "BUDGET_EXCEEDED", `lowered ceiling at ${checkpoint}`)
    }
  })

  test("cursor commit requires host-authenticated measured usage for the invocation and refuses without advancing", async () => {
    const source = vectors.sources.billed as ReadPolicySource
    const query = baseQuery
    const evidence = { ...(baseEvidence as ReadAuthorityBinding), cost: COST_AUTHORITY }
    const authority = sequenceHost([evidence])
    const begun = await beginReadPolicy({
      source,
      authority: authority.host,
      plugin: query.plugin,
      package: query.package,
      version: query.version,
      manifestHash: query.manifestHash,
      consentHash: query.consentHash,
      consumer: query.consumer,
      account: query.account,
      grantId: query.grantId,
      context: CONTEXT,
    })
    assert.equal(begun.ok, true, begun.ok ? "" : begun.failure.message)
    if (!begun.ok) return
    const plan = begun.value
    assert.deepEqual(plan.cost, { bound: { usd_micros: 20_000 }, ceiling: { usd_micros: 50_000 } })
    const next = createCursorRecord(plan, "cursor-next", "2026-12-22T12:00:00Z")
    assert.equal(next.ok, true)
    if (!next.ok) return

    const okHost = sequenceHost([evidence], { dispatched: [plan.invocationId] })
    const valid = await verifyCursorCommit({
      authority: okHost.host,
      plan,
      prior: null,
      expectedPriorCursor: null,
      next: next.value,
    })
    assert.equal(valid.ok, true, valid.ok ? "" : valid.failure.message)
    assert.equal(okHost.queries[0]?.check, "cursor")
    assert.equal(okHost.queries[0]?.usageInvocationId, plan.invocationId)

    for (const [usage, expected, name] of [
      [{ micros: null }, "SCHEMA_VIOLATION", "absent host usage"],
      [{ micros: 20_001 }, "BUDGET_EXCEEDED", "over-bound host usage"],
      [{ micros: 10_000, invocationId: "inv_other" }, "SCHEMA_VIOLATION", "wrong invocation"],
    ] as const) {
      const host = sequenceHost([evidence], { ...usage, dispatched: [plan.invocationId] })
      const refused = await verifyCursorCommit({
        authority: host.host,
        plan,
        prior: null,
        expectedPriorCursor: null,
        next: next.value,
      })
      assert.equal(callCode(refused), expected, name)
      if (!refused.ok) assert.match(refused.failure.next, /^Do not start another paid read automatically/)
    }
    const selfReported = await verifyCursorCommit({
      authority: sequenceHost([evidence], { micros: null, dispatched: [plan.invocationId] }).host,
      plan,
      prior: null,
      expectedPriorCursor: null,
      next: next.value,
      usage: { invocationId: plan.invocationId, usd_micros: 1 },
    } as never)
    assert.equal(callCode(selfReported), "SCHEMA_VIOLATION")
  })

  test("direct ingest requires host-authenticated exact usage bound to cost and provenance", async () => {
    const source = vectors.sources.billed as ReadPolicySource
    const evidence = { ...(baseEvidence as ReadAuthorityBinding), cost: COST_AUTHORITY }
    const page = { source: "audit", account: "work", events: [], cursor: "c1", more: false, trust: "untrusted", cost: { usd_micros: 10_000 } }
    const request = {
      source,
      authority: undefined as unknown as ReadAuthorityHost,
      plugin: baseQuery.plugin,
      package: baseQuery.package,
      version: baseQuery.version,
      manifestHash: baseQuery.manifestHash,
      consentHash: baseQuery.consentHash,
      consumer: baseQuery.consumer,
      account: baseQuery.account,
      grantId: baseQuery.grantId,
      destinationId: baseQuery.destinationId,
      context: CONTEXT,
      provenance: "host-issued-proof-1",
      binding: { bindingId: "bnd_1", grantId: "grn_1", grantRevision: 3, consentHash: H_B },
      page,
      pageAccount: "work",
    }
    const okSeq = sequenceHost([evidence, evidence])
    const valid = await verifyDirectIngest({ ...request, authority: okSeq.host })
    assert.equal(valid.ok, true, valid.ok ? "" : valid.failure.message)
    if (valid.ok) assert.equal(valid.value.invocationId, okSeq.queries[1]?.usageInvocationId)
    assert.equal(okSeq.queries[1]?.usageInvocationId, okSeq.queries[1]?.provenanceDigest)

    const secondEvidence = { ...(baseEvidence as ReadAuthorityBinding), cost: { bound: { usd_micros: 30_000 }, ceiling: { usd_micros: 50_000 } } }
    const secondSeq = sequenceHost([secondEvidence, secondEvidence])
    const second = await verifyDirectIngest({ ...request, authority: secondSeq.host })
    assert.equal(second.ok, true, second.ok ? "" : second.failure.message)
    assert.notEqual(okSeq.queries[1]?.provenanceDigest, secondSeq.queries[1]?.provenanceDigest, "authenticated cost participates in direct provenance")
    const tokenSeq = sequenceHost([evidence, evidence])
    const otherToken = await verifyDirectIngest({ ...request, provenance: "host-issued-proof-2", authority: tokenSeq.host })
    assert.equal(otherToken.ok, true, otherToken.ok ? "" : otherToken.failure.message)
    assert.notEqual(okSeq.queries[1]?.provenanceDigest, tokenSeq.queries[1]?.provenanceDigest, "the provenance token participates in the direct content and operation id")

    const mutableRequest = { ...request, authority: undefined as unknown as ReadAuthorityHost }
    const mutableSeq = sequenceHost([evidence, evidence])
    const captured: ReadAuthorityQuery[] = []
    const mutatingAuthority: ReadAuthorityHost = {
      now: () => NOW,
      async resolve(query) {
        captured.push(query)
        if (mutableRequest.provenance === "host-issued-proof-1") mutableRequest.provenance = "mutated-proof"
        return mutableSeq.host.resolve(query)
      },
    }
    const snapshotted = await verifyDirectIngest({ ...mutableRequest, authority: mutatingAuthority })
    assert.equal(snapshotted.ok, true, snapshotted.ok ? "" : snapshotted.failure.message)
    assert.equal(captured[0]?.provenance, "host-issued-proof-1")
    assert.equal(captured[1]?.provenance, "host-issued-proof-1")
    assert.equal(captured[1]?.provenanceDigest, okSeq.queries[1]?.provenanceDigest, "the digest uses the snapshotted provenance, not the post-await request value")

    const noReportedCost = await verifyDirectIngest({ ...request, page: { ...page, cost: undefined }, authority: sequenceHost([evidence, evidence]).host })
    assert.equal(noReportedCost.ok, true, noReportedCost.ok ? "" : noReportedCost.failure.message)
    const mismatch = await verifyDirectIngest({ ...request, page: { ...page, cost: { usd_micros: 9_000 } }, authority: sequenceHost([evidence, evidence]).host })
    assert.equal(callCode(mismatch), "SCHEMA_VIOLATION")
    const missingHostProof = await verifyDirectIngest({ ...request, authority: sequenceHost([evidence, evidence], { micros: null }).host })
    assert.equal(callCode(missingHostProof), "SCHEMA_VIOLATION")
    const overBound = await verifyDirectIngest({ ...request, authority: sequenceHost([evidence, evidence], { micros: 20_001 }).host })
    assert.equal(callCode(overBound), "BUDGET_EXCEEDED")
    const wrongInvocation = await verifyDirectIngest({ ...request, authority: sequenceHost([evidence, evidence], { micros: 10_000, invocationId: "inv_other" }).host })
    assert.equal(callCode(wrongInvocation), "SCHEMA_VIOLATION")
    const changedExpiry = { ...evidence, expiresAt: "2026-12-22T12:00:00Z" }
    const expiryOutcome = await verifyDirectIngest({ ...request, authority: sequenceHost([evidence, changedExpiry]).host })
    assert.equal(callCode(expiryOutcome), "PERMISSION_DENIED")
    if (!expiryOutcome.ok) {
      assert.match(expiryOutcome.failure.next, /^Do not start another paid read automatically/)
      assert.doesNotMatch(expiryOutcome.failure.message, /run a new read|re-read|retry|try again|again/i)
      assert.equal(expiryOutcome.failure.retryAfterSec, undefined)
    }
  })

  test("paid cursor commit wraps clock failures without retry guidance", async () => {
    const source = vectors.sources.billed as ReadPolicySource
    const evidence = { ...(baseEvidence as ReadAuthorityBinding), cost: COST_AUTHORITY }
    const planAuthority = sequenceHost([evidence])
    const begun = await beginReadPolicy({
      source,
      authority: planAuthority.host,
      plugin: baseQuery.plugin,
      package: baseQuery.package,
      version: baseQuery.version,
      manifestHash: baseQuery.manifestHash,
      consentHash: baseQuery.consentHash,
      consumer: baseQuery.consumer,
      account: baseQuery.account,
      grantId: baseQuery.grantId,
      context: CONTEXT,
    })
    assert.equal(begun.ok, true, begun.ok ? "" : begun.failure.message)
    if (!begun.ok) return
    const plan = begun.value
    const next = createCursorRecord(plan, "cursor-next", "2026-12-22T12:00:00Z")
    assert.equal(next.ok, true)
    if (!next.ok) return
    const clockError = () =>
      Object.assign(new Error("UNAVAILABLE: host clock failed. Next step: Wait 30s and retry."), {
        data: { code: "UNAVAILABLE", next: "Wait 30s and retry", retryAfterSec: 30 },
      })
    for (const failAt of [1, 3] as const) {
      const sequence = sequenceHost([evidence], { dispatched: [plan.invocationId] })
      let nowCalls = 0
      const authority: ReadAuthorityHost = {
        now() {
          nowCalls += 1
          if (nowCalls === failAt) throw clockError()
          return NOW
        },
        async resolve(query) {
          return sequence.host.resolve(query)
        },
      }
      const outcome = await verifyCursorCommit({ authority, plan, prior: null, expectedPriorCursor: null, next: next.value })
      assert.equal(callCode(outcome), "UNAVAILABLE", `clock failure ${failAt}`)
      if (!outcome.ok) {
        assert.equal(outcome.failure.retryAfterSec, undefined, `clock failure ${failAt}`)
        assert.match(outcome.failure.next, /^Do not start another paid read automatically/, `clock failure ${failAt}`)
        assert.doesNotMatch(outcome.failure.message, /wait|retry|try again|again/i, `clock failure ${failAt}`)
      }
    }
  })

  test("direct checkAuthorityEvidence paid post-dispatch failures use one safe non-retry next", () => {
    const source = vectors.sources.billed as ReadPolicySource
    const query = { ...baseQuery, usageInvocationId: "inv_test" }
    const valid = {
      ...(baseEvidence as ReadAuthorityBinding),
      cost: COST_AUTHORITY,
      usage: { invocationId: "inv_test", usd_micros: 10_000 },
    }
    assert.equal(checkAuthorityEvidence(source, query, valid, new Date(vectors.now)).ok, true)
    const cases: [string, unknown, string][] = [
      ["null evidence", null, "PERMISSION_DENIED"],
      ["missing principal", { ...valid, principal: undefined }, "PERMISSION_DENIED"],
      ["revoked", { ...valid, revoked: true }, "PERMISSION_DENIED"],
      ["expired", { ...valid, expiresAt: "2026-12-22T09:00:00Z" }, "PERMISSION_DENIED"],
      ["bad destination", { ...valid, destination: { id: "personal-1", kind: "unknown", authorized: true } }, "PERMISSION_DENIED"],
      ["bad selection", { ...valid, selection: {} }, "SCHEMA_VIOLATION"],
      ["missing cost", { ...valid, cost: undefined }, "BUDGET_EXCEEDED"],
      ["missing usage", { ...valid, usage: undefined }, "SCHEMA_VIOLATION"],
      ["over-bound usage", { ...valid, usage: { invocationId: "inv_test", usd_micros: 20_001 } }, "BUDGET_EXCEEDED"],
    ]
    for (const [name, evidence, code] of cases) {
      const result = checkAuthorityEvidence(source, query, evidence, new Date(vectors.now))
      assert.equal(callCode(result), code, name)
      if (!result.ok) {
        assert.match(result.failure.next, /^Do not start another paid read automatically/, name)
        assert.doesNotMatch(result.failure.message, /retry|try again|again|re-read|wait/i, name)
        assert.equal(result.failure.retryAfterSec, undefined, name)
      }
    }
  })

  test("paid verifyReadAt wraps resolver failures, missing invocation ids and cache-key mismatch", async () => {
    const source = vectors.sources.billed as ReadPolicySource
    const evidence = { ...(baseEvidence as ReadAuthorityBinding), cost: COST_AUTHORITY }
    const planAuthority = sequenceHost([evidence])
    const begun = await beginReadPolicy({
      source,
      authority: planAuthority.host,
      plugin: baseQuery.plugin,
      package: baseQuery.package,
      version: baseQuery.version,
      manifestHash: baseQuery.manifestHash,
      consentHash: baseQuery.consentHash,
      consumer: baseQuery.consumer,
      account: baseQuery.account,
      grantId: baseQuery.grantId,
      context: CONTEXT,
    })
    assert.equal(begun.ok, true, begun.ok ? "" : begun.failure.message)
    if (!begun.ok) return
    const plan = begun.value
    const badPlan = { ...plan } as Record<string, unknown>
    delete badPlan["invocationId"]
    for (const checkpoint of ["dispatch", "delivery"] as const) {
      const missing = await verifyReadAt(sequenceHost([evidence]).host, badPlan as never, checkpoint)
      assert.equal(callCode(missing), "SCHEMA_VIOLATION", checkpoint)
      if (!missing.ok) {
        assert.match(missing.failure.next, /^Do not start another paid read automatically/, checkpoint)
        assert.doesNotMatch(missing.failure.message, /retry|try again|again|re-read|wait/i, checkpoint)
      }
    }
    const hosts: [string, ReadAuthorityHost][] = [
      ["no resolver", {} as never],
      ["null result", { now: () => NOW, resolve: async () => null as never }],
      ["missing evidence", { now: () => NOW, resolve: async () => ({ ok: true, evidence: undefined }) as never }],
      ["invalid result", { now: () => NOW, resolve: async () => ({ ok: "maybe" }) as never }],
      [
        "retry refusal",
        {
          now: () => NOW,
          resolve: async () =>
            ({ ok: false, code: "UNAVAILABLE", what: "host failed", next: "Wait 2 minutes and retry", retryAfterSec: 20 }) as never,
        },
      ],
    ]
    for (const [name, host] of hosts) {
      const result = await verifyReadAt(host, plan, "delivery")
      assert.equal(result.ok, false, name)
      if (!result.ok) {
        assert.match(result.failure.next, /^Do not start another paid read automatically/, name)
        assert.doesNotMatch(result.failure.message, /retry|try again|again|re-read|wait/i, name)
        assert.equal(result.failure.retryAfterSec, undefined, name)
      }
    }
    const wrongKey = await verifyCachedRead(
      sequenceHost([evidence], { dispatched: [plan.invocationId] }).host,
      plan,
      `sha256:${"f".repeat(64)}`,
    )
    assert.equal(callCode(wrongKey), "PERMISSION_DENIED")
    if (!wrongKey.ok) {
      assert.match(wrongKey.failure.next, /^Do not start another paid read automatically/)
      assert.doesNotMatch(wrongKey.failure.message, /read again|retry|try again|again|wait/i)
    }
  })

  test("paid post-dispatch authority changes are routed through noRetryPaidFailure", async () => {
    const source = vectors.sources.billed as ReadPolicySource
    const evidence = { ...(baseEvidence as ReadAuthorityBinding), cost: COST_AUTHORITY }
    const planAuthority = sequenceHost([evidence])
    const begun = await beginReadPolicy({
      source,
      authority: planAuthority.host,
      plugin: baseQuery.plugin,
      package: baseQuery.package,
      version: baseQuery.version,
      manifestHash: baseQuery.manifestHash,
      consentHash: baseQuery.consentHash,
      consumer: baseQuery.consumer,
      account: baseQuery.account,
      grantId: baseQuery.grantId,
      context: CONTEXT,
    })
    assert.equal(begun.ok, true, begun.ok ? "" : begun.failure.message)
    if (!begun.ok) return
    const changedEvidence = { ...evidence, cost: { bound: { usd_micros: 30_000 }, ceiling: { usd_micros: 50_000 } } }
    const changed = await verifyReadAt(
      sequenceHost([changedEvidence], { dispatched: [begun.value.invocationId] }).host,
      begun.value,
      "delivery",
    )
    assert.equal(callCode(changed), "BUDGET_EXCEEDED")
    if (!changed.ok) {
      assert.match(changed.failure.next, /^Do not start another paid read automatically/)
      assert.doesNotMatch(changed.failure.message, /re-read|retry|try again|again|wait/i)
      assert.equal(changed.failure.retryAfterSec, undefined)
    }
  })

  test("all retry-guidance wordings are replaced with one safe post-dispatch next step", () => {
    for (const wording of [
      "Re-read the source under the current grant.",
      "Re-reading the source may help.",
      "Restart the read under the current account and grant.",
      "Restarting the source is suggested.",
      "Run a new read under the current grant.",
      "Repeat the call.",
      "Repeating the request is safe.",
      "Replay the request.",
      "Replaying the request is allowed.",
      "Reissue the token.",
      "Reissuing the token is allowed.",
      "Reattempt the operation.",
      "Reattempting may succeed.",
      "Resubmit the request.",
      "Resubmitting the request is safe.",
      "Re-submitting the request is safe.",
      "Re-executing the call is safe.",
      "Refetching the page is allowed.",
      "Call again later.",
      "Read again later.",
      "Send again later.",
      "Once more, send the request.",
      "Wait 30s and try again.",
      "Wait 10 seconds.",
      "Wait 2 secs.",
      "Wait 5 s.",
      "Wait 3 minutes.",
      "Wait 4 mins.",
      "Wait 2 m.",
      "Wait 1 hour.",
      "Wait 2 hours.",
      "The operation is retryable.",
      "Try again later.",
      "The dispatch was retried.",
      "Retries remain.",
    ]) {
      const result = noRetryPaidFailure({
        code: "UNAVAILABLE",
        message: `UNAVAILABLE: ${wording} Next step: ${wording}`,
        next: wording,
        retryAfterSec: 45,
    })
      assert.equal(result.retryAfterSec, undefined, wording)
      assert.equal(result.next, UNMEASURED_USAGE_NEXT, wording)
      assert.doesNotMatch(result.message, /re-?read|restart|new read|repeat|replay|reissue|re-?attempt|reattempt|resubmit|re-?submit|again|wait\s*\d|retry|try again/i, wording)
    }
  })
})

describe("read and broker metering integration", () => {
  test("a paid read needs host bound and ceiling before provider, then host-authenticated exact usage before delivery", async () => {
    const plugin = paidInstalled()
    const validPolicy = testPolicyHost({ overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] } })
    const okFake = readHost(validPolicy.hostPolicy, snapshotAnswer({ usd_micros: 10_000 }))
    const ok = await read(okFake.host, requestFor(plugin))
    assert.equal(ok.ok, true, ok.ok ? "" : ok.failure.message)
    assert.equal(okFake.calls.length, 1)
    assert.equal(okFake.statuses(), 1)
    assert.deepEqual(validPolicy.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch", "delivery"])
    assert.equal(validPolicy.queries.at(-1)?.usageInvocationId !== undefined, true)
    assert.equal(validPolicy.queries.filter((entry) => entry.check === "dispatch").every((entry) => typeof entry.invocationId === "string"), true)

    const noAuthority = testPolicyHost()
    const beforeProvider = readHost(noAuthority.hostPolicy, snapshotAnswer({ usd_micros: 10_000 }))
    const refusedBefore = await read(beforeProvider.host, requestFor(plugin))
    assert.equal(callCode(refusedBefore), "BUDGET_EXCEEDED")
    assert.equal(beforeProvider.calls.length, 0)
    assert.equal(beforeProvider.statuses(), 0)

    for (const [options, answer, expected, name] of [
      [{ usageMicros: null }, snapshotAnswer({ usd_micros: 10_000 }), "SCHEMA_VIOLATION", "missing host usage proof"],
      [{ usageMicros: 20_001 }, snapshotAnswer({ usd_micros: 20_001 }), "BUDGET_EXCEEDED", "host usage over bound"],
      [{ usageInvocationId: "inv_other" }, snapshotAnswer({ usd_micros: 10_000 }), "SCHEMA_VIOLATION", "host usage wrong invocation"],
      [{ usageMicros: 10_000 }, snapshotAnswer({ usd_micros: 9_000 }), "SCHEMA_VIOLATION", "self-report disagrees"],
      [{ usageMicros: 10_000 }, snapshotAnswer({ units: [{ per: "credit", count: 1 }] }), "SCHEMA_VIOLATION", "self-report unconvertible"],
    ] as const) {
      const policy = testPolicyHost({ overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] }, ...options })
      const fake = readHost(policy.hostPolicy, answer)
      const outcome = await read(fake.host, requestFor(plugin))
      assert.equal(callCode(outcome), expected, name)
      if (!outcome.ok) assert.doesNotMatch(outcome.failure.next, /try again/i, name)
      assert.equal(fake.calls.length, 1, name)
      assert.deepEqual(policy.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch", "delivery"], name)
    }

    // Host-authenticated usage is the proof; an absent or agreeing self-report does not decide it, and agreeing unit
    // counts still convert exactly for the cross-check.
    const absentAnswerCost = await read(
      readHost(testPolicyHost({ overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] } }).hostPolicy, snapshotAnswer()).host,
      requestFor(plugin),
    )
    assert.equal(absentAnswerCost.ok, true, absentAnswerCost.ok ? "" : absentAnswerCost.failure.message)
    const agreeingUnits = await read(
      readHost(testPolicyHost({ overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] } }).hostPolicy, snapshotAnswer({ units: [{ per: "call", count: 1 }], usd: 0.01 })).host,
      requestFor(plugin),
    )
    assert.equal(agreeingUnits.ok, true, agreeingUnits.ok ? "" : agreeingUnits.failure.message)

    // A request policy attachment cannot approve or widen its own bound.
    for (const forged of [{ cost: COST_AUTHORITY }, { bound: { usd_micros: 1 } }, { ceiling: { usd_micros: 999_999 } }]) {
      const policy = testPolicyHost({ overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] } })
      const fake = readHost(policy.hostPolicy, snapshotAnswer({ usd_micros: 10_000 }))
      const outcome = await read(fake.host, requestFor(plugin, { policy: { ...policyAttachment({ destinationId: "personal-1" }), ...forged } as never }))
      assert.equal(callCode(outcome), "PERMISSION_DENIED")
      assert.equal(fake.calls.length, 0)
      assert.equal(fake.statuses(), 0)
    }
  })

  test("paid detail and probe routes refuse without any status or provider call", async () => {
    const plugin = paidInstalled(BILLED, 0)
    const policy = testPolicyHost({ overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] } })
    const fake = readHost(policy.hostPolicy, {})
    const grant: Grant = { consumer: "notes.home", source: "demo.messages", account: "ana@example.com", manifestHash: plugin.hash }
    const detail = await readDetail(fake.host, {
      installed: plugin,
      source: "demo.messages",
      detail: "demo.messages.thread",
      consumer: "notes.home",
      grant,
      policy: undefined as never,
      event: { account: "ana@example.com", external_id: "m1", thread: "T1" },
    })
    assert.equal(callCode(detail), "BUDGET_EXCEEDED")
    const probed = await probe(fake.host, { installed: plugin, source: "demo.messages", account: "ana@example.com" })
    assert.equal(callCode(probed), "BUDGET_EXCEEDED")
    assert.equal(fake.calls.length, 0)
    assert.equal(fake.statuses(), 0)
    assert.equal(policy.queries.length, 0)
  })

  test("a paid read refuses at dispatch when the current ceiling no longer covers the bound", async () => {
    const plugin = paidInstalled()
    const evidence = demoEvidence(plugin, { cost: COST_AUTHORITY })
    const lowered = demoEvidence(plugin, { cost: { bound: { usd_micros: 20_000 }, ceiling: { usd_micros: 15_000 } } })
    const seq = sequenceHost([evidence, lowered])
    const fake = readHost({ authority: seq.host }, snapshotAnswer({ usd_micros: 10_000 }))
    const outcome = await read(fake.host, requestFor(plugin))
    assert.equal(callCode(outcome), "BUDGET_EXCEEDED")
    assert.equal(fake.calls.length, 0)
    assert.equal(fake.statuses(), 0)
    assert.deepEqual(seq.queries.map((entry) => entry.check), ["preflight", "dispatch"])
  })

  test("a paid broker cache hit rechecks current authority and host-authenticated usage before delivery", async () => {
    const plugin = paidInstalled()
    const evidence = demoEvidence(plugin, { cost: COST_AUTHORITY })
    const seen: BrokerRequest[] = []
    const seq = sequenceHost([evidence])
    const fake = readHost({ authority: seq.host }, snapshotAnswer())
    const transport = async (request: BrokerRequest): Promise<BrokerAnswer> => {
      seen.push(request)
      return { offered: true, ok: true, value: snapshotAnswer({ usd_micros: 10_000 }), cached: true, cacheKey: request.cacheKey! }
    }
    const outcome = await sourceReader({ host: fake.host, broker: transport }).read(requestFor(plugin))
    assert.equal(outcome.ok, true, outcome.ok ? "" : outcome.failure.message)
    assert.equal(outcome.via, "broker")
    assert.equal(outcome.cached, true)
    assert.equal(isBrokerAnswer({ offered: true, ok: true, value: snapshotAnswer({ usd_micros: 10_000 }), cached: true, cacheKey: seen[0]!.cacheKey! }), true)
    assert.deepEqual(seq.queries.map((entry) => entry.check), ["preflight", "dispatch", "cache", "delivery"])
    const brokerDispatch = seq.queries.find((entry) => entry.check === "dispatch")
    assert.equal(typeof seen[0]?.invocationId, "string")
    assert.equal(seen[0]?.invocationId, brokerDispatch?.invocationId)
    assert.equal(isBrokerRequest({ ...seen[0]!, invocationId: "" }), false)
    assert.equal(fake.calls.length, 0)

    const lowered = demoEvidence(plugin, { cost: { bound: { usd_micros: 20_000 }, ceiling: { usd_micros: 15_000 } } })
    const cacheSeq = sequenceHost([evidence, evidence, lowered])
    const cacheFake = readHost({ authority: cacheSeq.host }, snapshotAnswer())
    const cacheRefused = await sourceReader({
      host: cacheFake.host,
      broker: async (request) => ({ offered: true, ok: true, value: snapshotAnswer({ usd_micros: 10_000 }), cached: true, cacheKey: request.cacheKey! }),
    }).read(requestFor(plugin))
    assert.equal(callCode(cacheRefused), "BUDGET_EXCEEDED")
    assert.deepEqual(cacheSeq.queries.map((entry) => entry.check), ["preflight", "dispatch", "cache", "delivery"])

    const noUsageSeq = sequenceHost([evidence], { micros: null })
    const noUsageFake = readHost({ authority: noUsageSeq.host }, snapshotAnswer())
    const noUsage = await sourceReader({
      host: noUsageFake.host,
      broker: async (request) => ({ offered: true, ok: true, value: snapshotAnswer({ usd_micros: 10_000 }), cached: true, cacheKey: request.cacheKey! }),
    }).read(requestFor(plugin))
    assert.equal(callCode(noUsage), "SCHEMA_VIOLATION")
    assert.deepEqual(noUsageSeq.queries.map((entry) => entry.check), ["preflight", "dispatch", "cache", "delivery"])

    const mismatchSeq = sequenceHost([evidence])
    const mismatchFake = readHost({ authority: mismatchSeq.host }, snapshotAnswer())
    const mismatch = await sourceReader({
      host: mismatchFake.host,
      broker: async (request) => ({ offered: true, ok: true, value: snapshotAnswer({ usd_micros: 9_000 }), cached: true, cacheKey: request.cacheKey! }),
    }).read(requestFor(plugin))
    assert.equal(callCode(mismatch), "SCHEMA_VIOLATION")
    assert.doesNotMatch(mismatch.ok ? "" : mismatch.failure.next, /try again/i)
  })

  test("mutable transport answers are captured and isolated before async checkpoints", async () => {
    const plugin = paidInstalled()
    const original = snapshotAnswer({ usd_micros: 10_000 })
    const mutableReadAnswer = structuredClone(original)
    const readPolicy = testPolicyHost({
      overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] },
      resolve(query) {
        if (query.check === "delivery") {
          mutableReadAnswer.data = { items: [{ id: "mutated" }] } as never
          mutableReadAnswer.cost = { usd_micros: 1 }
        }
        return undefined
      },
    })
    const readFake = readHost(readPolicy.hostPolicy, mutableReadAnswer)
    const readOutcome = await read(readFake.host, requestFor(plugin))
    assert.equal(readOutcome.ok, true, readOutcome.ok ? "" : readOutcome.failure.message)
    if (readOutcome.ok && readOutcome.kind === "snapshot") {
      assert.deepEqual(readOutcome.snapshot.data, SNAPSHOT_DATA)
      assert.deepEqual(readOutcome.snapshot.cost, { usd_micros: 10_000 })
      assert.equal(Object.isFrozen(readOutcome.snapshot.data), true)
    }

    const mutableBrokerValue = snapshotAnswer({ usd_micros: 10_000 })
    const brokerPolicy = testPolicyHost({
      overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] },
      resolve(query) {
        if (query.check === "cache" || query.check === "delivery") {
          mutableBrokerValue.data = { items: [{ id: "mutated" }] } as never
          mutableBrokerValue.cost = { usd_micros: 1 }
        }
        return undefined
      },
    })
    const brokerFake = readHost(brokerPolicy.hostPolicy, snapshotAnswer())
    const brokerOutcome = await sourceReader({
      host: brokerFake.host,
      broker: async (request) => ({ offered: true, ok: true, value: mutableBrokerValue, cached: true, cacheKey: request.cacheKey! }),
    }).read(requestFor(plugin))
    assert.equal(brokerOutcome.ok, true, brokerOutcome.ok ? "" : brokerOutcome.failure.message)
    if (brokerOutcome.ok && brokerOutcome.kind === "snapshot") {
      assert.deepEqual(brokerOutcome.snapshot.data, SNAPSHOT_DATA)
      assert.deepEqual(brokerOutcome.snapshot.cost, { usd_micros: 10_000 })
    }
  })

  test("an invalid paid broker response does not recommend retrying after dispatch", async () => {
    const plugin = paidInstalled()
    const evidence = demoEvidence(plugin, { cost: COST_AUTHORITY })
    const seq = sequenceHost([evidence])
    const fake = readHost({ authority: seq.host }, snapshotAnswer())
    const outcome = await sourceReader({
      host: fake.host,
      broker: async () => ({ offered: "yes" }) as never,
    }).read(requestFor(plugin))
    assert.equal(callCode(outcome), "UNAVAILABLE")
    assert.doesNotMatch(outcome.ok ? "" : outcome.failure.next, /retry|try again|wait/i)
    assert.equal(outcome.ok ? undefined : outcome.failure.retryAfterSec, undefined)
    assert.deepEqual(seq.queries.map((entry) => entry.check), ["preflight", "dispatch", "delivery"])
  })

  test("cache partitions and direct provenance bind the authenticated cost authority", async () => {
    const vectorData = meteringFixture()
    const source = vectorData.sources.billed as ReadPolicySource
    const base = { ...(vectorData.evidence as ReadAuthorityBinding), cost: COST_AUTHORITY }
    const other = { ...(vectorData.evidence as ReadAuthorityBinding), cost: { bound: { usd_micros: 30_000 }, ceiling: { usd_micros: 50_000 } } }
    const query = vectorData.query
    const begin = async (evidence: ReadAuthorityBinding) => {
      const authority = sequenceHost([evidence])
      const result = await beginReadPolicy({
        source,
        authority: authority.host,
        plugin: query.plugin,
        package: query.package,
        version: query.version,
        manifestHash: query.manifestHash,
        consentHash: query.consentHash,
        consumer: query.consumer,
        account: query.account,
        grantId: query.grantId,
        context: CONTEXT,
      })
      assert.equal(result.ok, true, result.ok ? "" : result.failure.message)
      if (!result.ok) throw new Error("plan")
      return result.value
    }
    const planA = await begin(base)
    const planB = await begin(other)
    assert.notEqual(planA.invocationId, planB.invocationId, "each paid read invocation has an exact distinct id")
    assert.notEqual(planA.cacheKey, planB.cacheKey, "authenticated cost partitions the cache")
    const cacheHost = sequenceHost([base])
    assert.equal(callCode(await verifyCachedRead(cacheHost.host, planB, planA.cacheKey)), "PERMISSION_DENIED")
    assert.equal(cacheHost.queries.length, 0)

    // Mutating the expected cost object handed to the resolver cannot change the plan or the checked expectation.
    const evidence = { ...(vectorData.evidence as ReadAuthorityBinding), cost: COST_AUTHORITY }
    const queries: ReadAuthorityQuery[] = []
    const mutating: ReadAuthorityHost = {
      now: () => NOW,
      async resolve(queryValue) {
        queries.push(queryValue)
        if (queryValue.expected?.cost !== undefined) {
          const expectedCost = queryValue.expected.cost as unknown as Record<string, unknown>
          expectedCost["bound"] = { usd_micros: 999_999 }
          expectedCost["ceiling"] = { usd_micros: 999_999 }
        }
        return {
          ok: true,
          evidence: {
            ...evidence,
            ...(queryValue.usageInvocationId === undefined
              ? {}
              : { usage: { invocationId: queryValue.usageInvocationId, usd_micros: 10_000 } }),
          },
        }
      },
    }
    const begun = await beginReadPolicy({
      source,
      authority: mutating,
      plugin: query.plugin,
      package: query.package,
      version: query.version,
      manifestHash: query.manifestHash,
      consentHash: query.consentHash,
      consumer: query.consumer,
      account: query.account,
      grantId: query.grantId,
      context: CONTEXT,
    })
    assert.equal(begun.ok, true, begun.ok ? "" : begun.failure.message)
    if (!begun.ok) return
    const originalCost = structuredClone(begun.value.cost)
    const dispatch = await verifyReadAt(mutating, begun.value, "dispatch")
    assert.equal(dispatch.ok, true, dispatch.ok ? "" : dispatch.failure.message)
    assert.deepEqual(begun.value.cost, originalCost)
  })

  test("concurrent identical paid reads receive distinct dispatch ids and non-echo transport usage", async () => {
    const plugin = paidInstalled()
    const evidence = demoEvidence(plugin, { cost: COST_AUTHORITY })
    const dispatchQueries: string[] = []
    const callInvocations: string[] = []
    const usageByInvocation = new Map<string, number>()
    const costs = [10_000, 20_001]
    let callIndex = 0
    const authority: ReadAuthorityHost = {
      now: () => NOW,
      async resolve(query) {
        if (query.check === "dispatch") {
          if (typeof query.invocationId !== "string" || query.invocationId.length === 0) {
            return { ok: false, code: "UNAVAILABLE" as const, what: "dispatch did not receive an invocation id", next: "Fix transport association." }
          }
          dispatchQueries.push(query.invocationId)
        }
        let usage: { invocationId: string; usd_micros: number } | undefined
        if (query.usageInvocationId !== undefined) {
          const micros = usageByInvocation.get(query.usageInvocationId)
          if (micros === undefined) {
            return { ok: false, code: "SCHEMA_VIOLATION" as const, what: "no dispatched usage recorded for this invocation", next: "Do not start another paid read automatically." }
          }
          usage = { invocationId: query.usageInvocationId, usd_micros: micros }
        }
        return { ok: true, evidence: { ...evidence, ...(usage === undefined ? {} : { usage }) } }
      },
    }
    const host: ReadHost = {
      policy: { authority },
      async openSession() {
        return { sessionID: `ses_${Math.random()}`, close: async () => undefined }
      },
      async status() {
        return { name: "demo", accounts: [{ alias: "ana@example.com" }] }
      },
      async call(request) {
        if (typeof request.invocationId !== "string" || request.invocationId.length === 0) throw new Error("transport call lacks an invocation id")
        callInvocations.push(request.invocationId)
        const micros = costs[callIndex] ?? 10_000
        callIndex += 1
        usageByInvocation.set(request.invocationId, micros)
        return snapshotAnswer({ usd_micros: micros })
      },
    }
    const outcomes = await Promise.all([read(host, requestFor(plugin)), read(host, requestFor(plugin))])
    assert.equal(callInvocations.length, 2)
    assert.equal(new Set(callInvocations).size, 2)
    assert.deepEqual(new Set(dispatchQueries), new Set(callInvocations))
    assert.equal(outcomes.filter((outcome) => outcome.ok).length, 1)
    assert.equal(outcomes.filter((outcome) => !outcome.ok && outcome.failure.code === "BUDGET_EXCEEDED").length, 1)
  })

  test("paid settlement and consistency run on invalid answers, exceptions and delivery resolver failures", async () => {
    const plugin = paidInstalled()
    const invalid = snapshotAnswer({ usd_micros: 10_000 }, { trust: "trusted" })
    const overPolicy = testPolicyHost({ overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] }, usageMicros: 20_001 })
    const overFake = readHost(overPolicy.hostPolicy, invalid)
    const overOutcome = await read(overFake.host, requestFor(plugin))
    assert.equal(callCode(overOutcome), "BUDGET_EXCEEDED")
    assert.equal(overFake.calls.length, 1)
    assert.deepEqual(overPolicy.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch", "delivery"])

    const mismatchPolicy = testPolicyHost({ overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] } })
    const mismatchFake = readHost(mismatchPolicy.hostPolicy, snapshotAnswer({ usd_micros: 9_000 }, { trust: "trusted" }))
    const mismatchOutcome = await read(mismatchFake.host, requestFor(plugin))
    assert.equal(callCode(mismatchOutcome), "SCHEMA_VIOLATION")
    assert.deepEqual(mismatchPolicy.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch", "delivery"])

    const acceptedPolicy = testPolicyHost({ overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] } })
    const acceptedFake = readHost(acceptedPolicy.hostPolicy, snapshotAnswer({ usd_micros: 10_000 }, { trust: "trusted" }))
    const acceptedOutcome = await read(acceptedFake.host, requestFor(plugin))
    assert.equal(callCode(acceptedOutcome), "SCHEMA_VIOLATION")
    if (!acceptedOutcome.ok) {
      assert.match(acceptedOutcome.failure.next, /^Do not start another paid read automatically/)
      assert.doesNotMatch(acceptedOutcome.failure.message, /retry|try again|again|re-read|wait/i)
      assert.equal(acceptedOutcome.failure.retryAfterSec, undefined)
    }
    assert.deepEqual(acceptedPolicy.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch", "delivery"])

    const errorPolicy = testPolicyHost({ overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] } })
    const baseHost = readHost(errorPolicy.hostPolicy, snapshotAnswer({ usd_micros: 10_000 }))
    const throwingHost: ReadHost = {
      ...baseHost.host,
      async call() {
        throw Object.assign(new Error("UNAVAILABLE: provider failed after dispatch. Next step: Try again later."), {
          data: { code: "UNAVAILABLE", next: "Try again later", retryAfterSec: 30 },
        })
      },
    }
    const thrown = await read(throwingHost, requestFor(plugin))
    assert.equal(callCode(thrown), "UNAVAILABLE")
    if (!thrown.ok) {
      assert.equal(thrown.failure.retryAfterSec, undefined)
      assert.doesNotMatch(thrown.failure.message, /retry|try again|wait/i)
      assert.doesNotMatch(thrown.failure.next, /retry|try again|wait/i)
    }
    assert.deepEqual(errorPolicy.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch", "delivery"])

    const resolverPolicy = testPolicyHost({
      overrides: { cost: COST_AUTHORITY as ReadAuthorityBinding["cost"] },
      resolve(query) {
        if (query.check === "delivery") {
          throw Object.assign(new Error("UNAVAILABLE: delivery resolver failed. Next step: Wait and retry."), {
            data: { code: "UNAVAILABLE", next: "Wait and retry later", retryAfterSec: 60 },
          })
        }
        return undefined
      },
    })
    const resolverOutcome = await read(
      readHost(resolverPolicy.hostPolicy, snapshotAnswer({ usd_micros: 10_000 })).host,
      requestFor(plugin),
    )
    assert.equal(callCode(resolverOutcome), "UNAVAILABLE")
    if (!resolverOutcome.ok) {
      assert.equal(resolverOutcome.failure.retryAfterSec, undefined)
      assert.doesNotMatch(resolverOutcome.failure.message, /retry|try again|wait/i)
      assert.doesNotMatch(resolverOutcome.failure.next, /retry|try again|wait/i)
    }
    assert.deepEqual(resolverPolicy.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch", "delivery"])
  })

  test("paid broker settlement runs on invalid answers, exceptions and cache to delivery", async () => {
    const plugin = paidInstalled()
    const evidence = demoEvidence(plugin, { cost: COST_AUTHORITY })
    const overSeq = sequenceHost([evidence], { micros: 20_001 })
    const overOutcome = await sourceReader({
      host: readHost({ authority: overSeq.host }, snapshotAnswer()).host,
      broker: async () => ({ offered: "yes" }) as never,
    }).read(requestFor(plugin))
    assert.equal(callCode(overOutcome), "BUDGET_EXCEEDED")
    assert.deepEqual(overSeq.queries.map((entry) => entry.check), ["preflight", "dispatch", "delivery"])

    const errorSeq = sequenceHost([evidence])
    const errorOutcome = await sourceReader({
      host: readHost({ authority: errorSeq.host }, snapshotAnswer()).host,
      broker: async () => {
        throw Object.assign(new Error("UNAVAILABLE: broker failed. Next step: Try again later."), {
          data: { code: "UNAVAILABLE", next: "Try again later", retryAfterSec: 45 },
        })
      },
    }).read(requestFor(plugin))
    assert.equal(callCode(errorOutcome), "UNAVAILABLE")
    if (!errorOutcome.ok) {
      assert.equal(errorOutcome.failure.retryAfterSec, undefined)
      assert.doesNotMatch(errorOutcome.failure.message, /retry|try again|wait/i)
      assert.doesNotMatch(errorOutcome.failure.next, /retry|try again|wait/i)
    }
    assert.deepEqual(errorSeq.queries.map((entry) => entry.check), ["preflight", "dispatch", "delivery"])

    const cacheSeq = sequenceHost([evidence])
    const cachedOutcome = await sourceReader({
      host: readHost({ authority: cacheSeq.host }, snapshotAnswer()).host,
      broker: async (request) => ({
        offered: true,
        ok: true,
        value: snapshotAnswer({ usd_micros: 9_000 }, { trust: "trusted" }),
        cached: true,
        cacheKey: request.cacheKey!,
      }),
    }).read(requestFor(plugin))
    assert.equal(callCode(cachedOutcome), "SCHEMA_VIOLATION")
    assert.deepEqual(cacheSeq.queries.map((entry) => entry.check), ["preflight", "dispatch", "cache", "delivery"])

    const acceptedSeq = sequenceHost([evidence])
    const acceptedOutcome = await sourceReader({
      host: readHost({ authority: acceptedSeq.host }, snapshotAnswer()).host,
      broker: async (request) => ({
        offered: true,
        ok: true,
        value: snapshotAnswer({ usd_micros: 10_000 }, { trust: "trusted" }),
        cached: true,
        cacheKey: request.cacheKey!,
      }),
    }).read(requestFor(plugin))
    assert.equal(callCode(acceptedOutcome), "SCHEMA_VIOLATION")
    if (!acceptedOutcome.ok) {
      assert.match(acceptedOutcome.failure.next, /^Do not start another paid read automatically/)
      assert.doesNotMatch(acceptedOutcome.failure.message, /retry|try again|again|re-read|wait/i)
      assert.equal(acceptedOutcome.failure.retryAfterSec, undefined)
    }
    assert.deepEqual(acceptedSeq.queries.map((entry) => entry.check), ["preflight", "dispatch", "cache", "delivery"])
  })

  test("paid broker cache authority refusals still settle delivery and cross-check reported cost", async () => {
    const plugin = paidInstalled()
    const evidence = demoEvidence(plugin, { cost: COST_AUTHORITY })
    const run = async (answerCost: number) => {
      const base = sequenceHost([evidence])
      const checks: string[] = []
      const authority: ReadAuthorityHost = {
        now: () => NOW,
        async resolve(query) {
          checks.push(query.check)
          if (query.check === "cache") {
            return { ok: false, code: "PERMISSION_DENIED", what: "cache authority expired", next: "Re-read the source under the current grant." }
          }
          return base.host.resolve(query)
        },
      }
      const outcome = await sourceReader({
        host: readHost({ authority }, snapshotAnswer()).host,
        broker: async (request) => ({
          offered: true,
          ok: true,
          value: snapshotAnswer({ usd_micros: answerCost }),
          cached: true,
          cacheKey: request.cacheKey!,
        }),
      }).read(requestFor(plugin))
      return { outcome, checks }
    }
    const matching = await run(10_000)
    assert.equal(callCode(matching.outcome), "PERMISSION_DENIED")
    assert.deepEqual(matching.checks, ["preflight", "dispatch", "cache", "delivery"])
    if (!matching.outcome.ok) {
      assert.match(matching.outcome.failure.next, /^Do not start another paid read automatically/)
      assert.doesNotMatch(matching.outcome.failure.message, /re-read|retry|try again|again|wait/i)
      assert.equal(matching.outcome.failure.retryAfterSec, undefined)
    }
    const mismatch = await run(9_000)
    assert.equal(callCode(mismatch.outcome), "SCHEMA_VIOLATION")
    assert.deepEqual(mismatch.checks, ["preflight", "dispatch", "cache", "delivery"])
  })

  test("ordinary free reads keep working without cost authority or measured usage", async () => {
    const checked = checkManifest(manifest())
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    const plugin = installed(checked.value)
    const policy = testPolicyHost()
    const fake = readHost(policy.hostPolicy, snapshotAnswer())
    const outcome = await read(fake.host, requestFor(plugin))
    assert.equal(outcome.ok, true, outcome.ok ? "" : outcome.failure.message)
    assert.equal(fake.calls.length, 1)
    assert.deepEqual(policy.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch", "delivery"])
  })
})
