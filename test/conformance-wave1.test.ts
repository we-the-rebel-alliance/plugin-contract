/**
 * Seeded failures for the wave 1 conformance checks (#215-#218): principal attribution, project resource tokens,
 * claim contracts and service declarations.
 */
import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import type { HostPrincipal } from "../src/credentials.ts"
import {
  readFixture,
  type RecordedResourceTokenCase,
  type RecordedResourceTokens,
  type RecordedServiceCase,
  type RecordedServiceDeclarations,
} from "../src/internal/conformance/fixture.ts"
import { principalCaseFindings } from "../src/internal/conformance/principals.ts"
import { principalTelemetryFindings } from "../src/internal/conformance/telemetry.ts"
import { resourceTokenFindings, serviceDeclarationFindings } from "../src/internal/conformance/tokens.ts"
import { readInstalledManifest, type Manifest } from "../src/manifest.ts"
import { createEvent, GENESIS_PREV_HASH, sealAuditRecord, startTraceparent, type AuditRecord, type TelemetryEvent } from "../src/telemetry.ts"

const here = dirname(fileURLToPath(import.meta.url))
const fixtureDirectory = join(here, "fixtures", "fixture-plugin")
const SOURCE = { component: "fixture", version: "1.0.0" }
const TRACEPARENT = startTraceparent()

function manifestOf(): Manifest {
  const installed = readInstalledManifest(fixtureDirectory)
  assert.ok(installed.ok, installed.ok ? "" : installed.problems.join("\n"))
  return installed.value.manifest
}

const READ_FIELDS = {
  method: "events_list",
  method_class: "read",
  effect: "none",
  account: "work",
  consumer: "build",
  allowed_by: "rule",
  outcome: "ok",
  duration_ms: 1,
  count: 1,
}

const COST_FIELDS = {
  payer: "acc_asker",
  org: null,
  plan: null,
  app: null,
  service: "fixture",
  meter: "api.read",
  quantity: 1,
  unit_price: 1,
  cost: 1,
  currency: "usd",
  provider: null,
  sub_provider: null,
  model: null,
  price_version: "1.0.0",
  request_id: null,
  host: null,
  agent: "agt_1",
  session: "ses_9",
}

function auditOf(overrides: Record<string, unknown> = {}): TelemetryEvent {
  const row = sealAuditRecord({
    chain: "plugin:fixture",
    seq: 1,
    at: "2026-12-20T12:00:00Z",
    actor: { kind: "agent", id: "agt_1" },
    on_behalf_of: { kind: "person", id: "acc_asker" },
    agent_id: "agt_1",
    project_id: "prj_1",
    project_role: "edit",
    session_id: "ses_9",
    turn_id: "turn_1",
    ask_id: "ask_1",
    grants: [{ grant_id: "grn_1", grant_rev: 1 }],
    claims_version: 2,
    action: "plugin.fixture.events_list",
    resource: { type: "plugin_method", id: "fixture.events_list:work" },
    outcome: "allowed",
    reason: null,
    request_id: "req_12345678",
    prev_hash: GENESIS_PREV_HASH,
    ...overrides,
  } as Parameters<typeof sealAuditRecord>[0]) as AuditRecord
  return createEvent({ type: "audit.record@1", source: SOURCE, traceparent: TRACEPARENT, fields: row as unknown as Record<string, unknown> })
}

function readEvent(overrides: Record<string, unknown> = {}): TelemetryEvent {
  return createEvent({ type: "plugin.read@1", source: SOURCE, traceparent: TRACEPARENT, fields: { ...READ_FIELDS, ...overrides } })
}

function costEvent(overrides: Record<string, unknown> = {}): TelemetryEvent {
  return createEvent({ type: "cost.line@2", source: SOURCE, traceparent: TRACEPARENT, fields: { ...COST_FIELDS, ...overrides } })
}

const ASKER_PRINCIPAL: HostPrincipal = {
  actor: { kind: "agent", id: "agt_1" },
  agent: { kind: "agent", id: "agt_1" },
  onBehalfOf: { kind: "person", id: "acc_asker" },
  owner: { kind: "account", id: "acc_owner" },
  project: "prj_1",
  projectRole: "edit",
  grants: [{ grantId: "grn_1", grantRev: 1 }],
  claimsVersion: 2,
  session: "ses_9",
  turn: "turn_1",
  ask: "ask_1",
}

const UNATTENDED_PRINCIPAL: HostPrincipal = {
  actor: { kind: "agent", id: "agt_1" },
  owner: { kind: "account", id: "acc_owner" },
  onBehalfOf: null,
  grants: [{ grantId: "grn_1", grantRev: 1 }],
  claimsVersion: 2,
}

describe("T1.principal-claims seeded failures", () => {
  test("correct audit, cost and plugin events pass and mismatches fail with clear fields", () => {
    const manifest = manifestOf()
    const good = [readEvent({ agent_id: "agt_1", project_id: "prj_1", project_role: "edit" }), costEvent(), auditOf()]
    assert.deepEqual(principalTelemetryFindings(manifest, good, ASKER_PRINCIPAL), [])

    const missingObo = principalTelemetryFindings(manifest, [auditOf({ on_behalf_of: null })], ASKER_PRINCIPAL)
    assert.ok(missingObo.some((finding) => finding.message.includes("on_behalf_of")))

    const presentObo = principalTelemetryFindings(manifest, [auditOf({ on_behalf_of: { kind: "person", id: "acc_asker" }, turn_id: null, ask_id: null })], UNATTENDED_PRINCIPAL)
    assert.ok(presentObo.some((finding) => finding.message.includes("on_behalf_of")))

    const mismatchedProject = principalTelemetryFindings(manifest, [auditOf({ project_id: "prj_other", project_role: "view" })], ASKER_PRINCIPAL)
    assert.ok(mismatchedProject.some((finding) => finding.message.includes("project_id")))
    assert.ok(mismatchedProject.some((finding) => finding.message.includes("project_role")))

    const revokedGrant = principalTelemetryFindings(manifest, [auditOf({ grants: [{ grant_id: "grn_1", grant_rev: 2 }] })], ASKER_PRINCIPAL)
    assert.ok(revokedGrant.some((finding) => finding.message.includes("grants")))

    const costMismatch = principalTelemetryFindings(manifest, [costEvent({ payer: "acc_other", agent: "agt_other", session: "ses_other" })], ASKER_PRINCIPAL)
    assert.ok(costMismatch.some((finding) => finding.message.includes("payer")))
    assert.ok(costMismatch.some((finding) => finding.message.includes("agent")))
    assert.ok(costMismatch.some((finding) => finding.message.includes("session")))

    const eventMismatch = principalTelemetryFindings(manifest, [readEvent({ agent_id: "agt_other", project_id: "prj_other", project_role: "view" })], ASKER_PRINCIPAL)
    assert.ok(eventMismatch.some((finding) => finding.message.includes("agent_id")))
    assert.ok(eventMismatch.some((finding) => finding.message.includes("project_id")))
    assert.ok(eventMismatch.some((finding) => finding.message.includes("project_role")))
  })

  test("a malformed principal scenario fails on the real host", async () => {
    const manifest = manifestOf()
    const broken = { actor: { kind: "person", id: "acc_1" }, onBehalfOf: { kind: "person", id: "acc_2" } } as HostPrincipal
    const findings = await principalCaseFindings(fixtureDirectory, manifest, "2.6.6", { access: "all", accounts: { work: {}, personal: {} } }, [{ label: "broken", principal: broken }])
    assert.ok(findings.some((finding) => finding.id === "T1.principal-claims"))
  })
})

describe("T1.resource-token-project and T1.claim-contract seeded failures", () => {
  test("the recorded fixture passes, and broken claims or outcomes fail", async () => {
    const manifest = manifestOf()
    const fixture = readFixture(fixtureDirectory).fixture
    assert.ok(fixture?.resourceToken !== undefined)
    assert.deepEqual(await resourceTokenFindings(manifest, fixture.resourceToken), [])

    const base = structuredClone(fixture.resourceToken) as any
    const brokenVersion: RecordedResourceTokens = { ...structuredClone(base), claims: { ...base.claims, version: 1 } }
    assert.ok((await resourceTokenFindings(manifest, brokenVersion)).some((finding) => finding.id === "T1.claim-contract"))

    const brokenTyp: RecordedResourceTokens = { ...structuredClone(base), claims: { ...base.claims, typ: "JWT" } }
    assert.ok((await resourceTokenFindings(manifest, brokenTyp)).some((finding) => finding.id === "T1.claim-contract"))

    const looseFields: RecordedResourceTokens = { ...structuredClone(base), claims: { ...base.claims, denyUnknownFields: false } }
    assert.ok((await resourceTokenFindings(manifest, looseFields)).some((finding) => finding.id === "T1.claim-contract"))

    const unknownClaim: RecordedResourceTokens = { ...structuredClone(base), claims: { ...base.claims, fields: [...((base.claims?.fields as readonly string[] | undefined) ?? []), "password"] } }
    assert.ok((await resourceTokenFindings(manifest, unknownClaim)).some((finding) => finding.id === "T1.claim-contract"))

    const wrongExpectation = structuredClone(base)
    wrongExpectation.cases = wrongExpectation.cases?.map((entry: RecordedResourceTokenCase, index: number) => (index === 0 ? { ...entry, broker: { ...entry.broker, ok: false, code: "PERMISSION_DENIED" } } : entry))
    assert.ok((await resourceTokenFindings(manifest, wrongExpectation)).some((finding) => finding.id === "T1.resource-token-project"))

    // A wider, unconfirmed token expected as success fails closed because the contract refuses it.
    const widerExpectation = structuredClone(base)
    widerExpectation.cases = widerExpectation.cases?.map((entry: RecordedResourceTokenCase, index: number) => (index === 1 ? { ...entry, expect: { ok: true, project: entry.request.project ?? "prj_fixture_team_1" } } : entry))
    assert.ok((await resourceTokenFindings(manifest, widerExpectation)).some((finding) => finding.id === "T1.resource-token-project"))

    const noRefusal: RecordedResourceTokens = { ...structuredClone(base), cases: base.cases?.filter((entry: RecordedResourceTokenCase) => entry.expect.ok) }
    assert.ok((await resourceTokenFindings(manifest, noRefusal)).some((finding) => finding.id === "T1.resource-token-project"))
  })
})

describe("T1.service-declarations seeded failures", () => {
  test("the recorded fixture passes, and broken identity, renewal or unsupported-host cases fail", async () => {
    const manifest = manifestOf()
    const fixture = readFixture(fixtureDirectory).fixture
    assert.ok(fixture?.service !== undefined)
    assert.deepEqual(await serviceDeclarationFindings(manifest, fixture.service), [])

    const base = structuredClone(fixture.service) as any
    const wrongAgent = structuredClone(base)
    wrongAgent.cases = wrongAgent.cases?.map((entry: RecordedServiceCase, index: number) => (index === 0 ? { ...entry, broker: { ...entry.broker, agent: "agt_other" } } : entry))
    assert.ok((await serviceDeclarationFindings(manifest, wrongAgent)).some((finding) => finding.id === "T1.service-declarations"))

    const noRenewal: RecordedServiceDeclarations = { ...structuredClone(base), cases: base.cases?.filter((entry: RecordedServiceCase) => entry.renew !== true) }
    assert.ok((await serviceDeclarationFindings(manifest, noRenewal)).some((finding) => finding.message.includes("renewal")))

    const noUnsupported: RecordedServiceDeclarations = { ...structuredClone(base), cases: base.cases?.filter((entry: RecordedServiceCase) => entry.expect.code !== "HOST_UNTESTED") }
    assert.ok((await serviceDeclarationFindings(manifest, noUnsupported)).some((finding) => finding.message.includes("HOST_UNTESTED")))

    const unsupportedExpectedOk = structuredClone(base)
    unsupportedExpectedOk.cases = unsupportedExpectedOk.cases?.map((entry: RecordedServiceCase) =>
      entry.expect.code === "HOST_UNTESTED" ? { ...entry, expect: { ok: true, expiresAt: 1800000600 } } : entry,
    )
    assert.ok((await serviceDeclarationFindings(manifest, unsupportedExpectedOk)).some((finding) => finding.id === "T1.service-declarations"))
  })
})
