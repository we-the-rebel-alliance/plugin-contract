import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"
import { act, type ActHost, type ActRequest } from "../src/act.ts"
import { digestInput, signGrant, type GrantClaims } from "../src/grant.ts"
import {
  executeAct,
  executionStatus,
  openExecutionJournal,
  parseCostBoundMicros,
  parseHostCostCeiling,
  parseMeasuredAmountMicros,
  parseSpendCostBound,
  parseUnknownUnitCost,
  type AuthenticatedActHost,
  type AuthenticatedExecution,
  type ExecutionBinding,
  type ExecutionJournal,
  type HostExecutionMeasurement,
  type UnknownCost,
} from "../src/execution.ts"
import { checkManifest } from "../src/manifest.ts"
import { installed, manifest } from "./support/manifest.ts"

describe("spending cost parsing in exact USD micros", () => {
  test("bounds accept finite exact positive or zero USD micros and exact USD without rounding", () => {
    assert.deepEqual(parseCostBoundMicros({ usd_micros: 0 }), { ok: true, micros: 0 })
    assert.deepEqual(parseCostBoundMicros({ usd_micros: 100 }), { ok: true, micros: 100 })
    assert.deepEqual(parseCostBoundMicros({ usd: 0.0001 }), { ok: true, micros: 100 })
    assert.deepEqual(parseCostBoundMicros({ usd: 1 }), { ok: true, micros: 1_000_000 })
    assert.deepEqual(parseCostBoundMicros({ usd: 1e-6 }), { ok: true, micros: 1 })
    assert.deepEqual(parseCostBoundMicros({ usd_micros: 5, currency: "USD", kind: "bound" }), { ok: true, micros: 5 })
    assert.deepEqual(parseCostBoundMicros({ usd_micros: 5, kind: "estimate" }), { ok: true, micros: 5 })
    assert.deepEqual(parseCostBoundMicros({ usd_micros: 5, kind: "estimated" }), { ok: true, micros: 5 })

    const rejected: readonly [unknown, string][] = [
      [undefined, "UNAVAILABLE"],
      [null, "UNAVAILABLE"],
      [{}, "UNAVAILABLE"],
      [{ class: "free" }, "SCHEMA_VIOLATION"],
      [{ units: [{ per: "query", count: 1 }] }, "SCHEMA_VIOLATION"],
      [{ credits: 3 }, "SCHEMA_VIOLATION"],
      [{ usd_micros: -1 }, "SCHEMA_VIOLATION"],
      [{ usd_micros: 1.5 }, "SCHEMA_VIOLATION"],
      [{ usd_micros: Number.MAX_SAFE_INTEGER + 1 }, "SCHEMA_VIOLATION"],
      [{ usd_micros: "1" }, "SCHEMA_VIOLATION"],
      [{ usd_micros: 1, usd: 0.000001 }, "SCHEMA_VIOLATION"],
      [{ usd_micros: 1, currency: "EUR" }, "UNAVAILABLE"],
      [{ usd_micros: 1, kind: "measured" }, "SCHEMA_VIOLATION"],
      [{ usd: -1 }, "SCHEMA_VIOLATION"],
      [{ usd: 0.0000001 }, "SCHEMA_VIOLATION"],
      [{ usd: Number.NaN }, "SCHEMA_VIOLATION"],
      [{ usd: Number.POSITIVE_INFINITY }, "SCHEMA_VIOLATION"],
      [{ usd_micros: 1, note: "estimate" }, "SCHEMA_VIOLATION"],
    ]
    for (const [value, code] of rejected) {
      const parsed = parseCostBoundMicros(value)
      assert.equal(parsed.ok, false, `refuses ${JSON.stringify(value)}`)
      if (!parsed.ok) assert.equal(parsed.code, code, `code for ${JSON.stringify(value)}`)
    }
  })

  test("measured amounts parse exact USD micros as data only and never treat unit quotas as USD", () => {
    assert.deepEqual(parseMeasuredAmountMicros({ usd_micros: 0 }), { ok: true, micros: 0 })
    assert.deepEqual(parseMeasuredAmountMicros({ usd_micros: 25, kind: "measured" }), { ok: true, micros: 25 })
    assert.deepEqual(parseMeasuredAmountMicros({ usd: 0.000025 }), { ok: true, micros: 25 })
    assert.deepEqual(parseMeasuredAmountMicros({ cost: { usd_micros: 25 } }), { ok: false, code: "SCHEMA_VIOLATION", what: "the cost carries an unknown field", next: "Pass only usd_micros or usd, optional currency and optional kind." })

    for (const value of [
      undefined,
      null,
      {},
      { output: { saved: true } },
      { cost: { usd_micros: 100 } },
      { usage: { usd_micros: 100 } },
      { class: "free" },
      { units: [{ per: "query", count: 1 }] },
      { usd_micros: 100, kind: "bound" },
      { cost: { usd_micros: 100 }, kind: "measured" },
      { usd_micros: -1 },
      { usd_micros: 1.5 },
    ]) {
      const parsed = parseMeasuredAmountMicros(value)
      assert.equal(parsed.ok, false, `refuses amount ${JSON.stringify(value)}`)
    }
  })

  test("the host cost ceiling is a non-negative whole USD micros integer and unknown refuses", () => {
    assert.deepEqual(parseHostCostCeiling(0), { ok: true, micros: 0 })
    assert.deepEqual(parseHostCostCeiling(1_000_000), { ok: true, micros: 1_000_000 })
    for (const value of [undefined, null, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, "100"]) {
      const parsed = parseHostCostCeiling(value)
      assert.equal(parsed.ok, false, `refuses ceiling ${JSON.stringify(value)}`)
    }
  })

  test("unknown-price unit costs are strict and never lie with zero USD", () => {
    const full: UnknownCost = { kind: "unknown", unit: "credits", limit: 10, estimate: 2, note: "vendor pricing" }
    assert.deepEqual(parseUnknownUnitCost(full), { ok: true, value: full })
    assert.deepEqual(parseUnknownUnitCost({ kind: "unknown", unit: "bytes", limit: 1_000_000 }), {
      ok: true,
      value: { kind: "unknown", unit: "bytes", limit: 1_000_000 },
    })
    assert.deepEqual(parseSpendCostBound(full, { allowUnknown: true }), { ok: true, kind: "unknown", cost: full })
    const exact = parseSpendCostBound({ usd_micros: 100 }, { allowUnknown: true })
    assert.deepEqual(exact, { ok: true, kind: "usd", micros: 100 })

    const malformed: readonly unknown[] = [
      { kind: "unknown" },
      { kind: "unknown", unit: "" },
      { kind: "unknown", unit: "x".repeat(41) },
      { kind: "unknown", unit: "credits", limit: -1 },
      { kind: "unknown", unit: "credits", estimate: Number.NaN },
      { kind: "unknown", unit: "credits", note: "x".repeat(161) },
      { kind: "unknown", unit: "credits", usd_micros: 0 },
      { kind: "unknown", unit: "credits", usd: 0 },
      { kind: "unknown", unit: "credits", currency: "USD" },
      { kind: "unknown", unit: "credits", extra: true },
      { kind: "other", unit: "credits" },
      { unit: "credits" },
      undefined,
      null,
      "credits",
    ]
    for (const value of malformed) {
      const parsed = parseUnknownUnitCost(value)
      assert.equal(parsed.ok, false, `refuses ${JSON.stringify(value)}`)
      if (!parsed.ok) assert.equal(parsed.code, "SCHEMA_VIOLATION")
      const spend = parseSpendCostBound(value, { allowUnknown: true })
      if (value !== undefined && value !== null) {
        assert.equal(spend.ok, false, `spend parser refuses ${JSON.stringify(value)}`)
      }
    }
    const hosted = parseSpendCostBound(full, { allowUnknown: false })
    assert.equal(hosted.ok, false)
    if (!hosted.ok) assert.equal(hosted.code, "UNAVAILABLE")
    const exactThroughBad = parseCostBoundMicros({ kind: "unknown", unit: "credits" })
    assert.equal(exactThroughBad.ok, false)
    if (!exactThroughBad.ok) assert.equal(exactThroughBad.code, "UNAVAILABLE")
    const malformedExact = parseCostBoundMicros({ kind: "unknown", unit: "credits", usd_micros: 0 })
    assert.equal(malformedExact.ok, false)
    if (!malformedExact.ok) assert.equal(malformedExact.code, "SCHEMA_VIOLATION")
  })
})

const NOW = 1_800_000_000_000
const NOW_SEC = 1_800_000_000
const spendBinding: ExecutionBinding = {
  package: "@example/execution-plugin",
  plugin: "execution",
  manifest: `sha256:${"1".repeat(64)}`,
  action: "execution.send",
  capability: "execution.send_note",
  previewMethod: "plan_note",
  commitMethod: "send_note",
  consumer: "consumer:notes",
  account: "work",
  principal: { actor: { kind: "person", id: "person:ana" }, onBehalfOf: null },
  tenant: "tenant:one",
  credential: "integration:work",
  policyVersion: "policy:1",
  authority: { access: "all", grantRev: 3 },
  targets: { note: "note-1", revision: "rev-1" },
  effects: ["notify", "spend"],
  maxCostUsdMicros: 1000,
}
const spendInput = { text: "hello", note: "note-1" }
const spendPlan = (cost: unknown = { usd_micros: 100 }, extra: Record<string, unknown> = {}) => ({
  method: "send_note",
  output: { saved: true, id: "note-1" },
  changes: ["Sends one note"],
  cost,
  trust: "untrusted",
  ...extra,
})

function contextOf(binding: ExecutionBinding, overrides: Record<string, unknown> = {}): ExecutionClaimContext {
  const merged = { ...binding, ...overrides } as Record<string, unknown>
  return {
    ...merged,
    authority: merged["authority"] ?? {},
    targets: merged["targets"] ?? {},
  } as unknown as ExecutionClaimContext
}

type ExecutionClaimContext = Parameters<ExecutionJournal["reserve"]>[1]

function grantFor(binding: ExecutionBinding, planId: string, input: unknown, jti: string): GrantClaims {
  return {
    aud: binding.package,
    consumer: binding.consumer,
    capability: binding.capability ?? `${binding.plugin ?? ""}.${binding.commitMethod}`,
    account: binding.account,
    scope: {},
    act: binding.action ?? binding.capability ?? `${binding.plugin ?? ""}.${binding.commitMethod}`,
    digest: digestInput(planId === "direct" ? input : { planId }),
    manifest: binding.manifest,
    iat: NOW_SEC - 60,
    exp: NOW_SEC + 60,
    jti,
    cfm: true,
  }
}

async function withJournal<T>(action: (journal: ExecutionJournal, directory: string) => Promise<T> | T): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-exec-cost-"))
  const journal = openExecutionJournal({ path: join(directory, "cost.sqlite"), now: () => NOW })
  try {
    return await action(journal, directory)
  } finally {
    journal.close()
    await rm(directory, { recursive: true, force: true })
  }
}

async function dispatch(planId: string, journal: ExecutionJournal, binding: ExecutionBinding, jti: string, measurementAvailable = true) {
  const reserved = journal.reserve(planId, contextOf(binding))
  assert.equal(reserved.ok, true, reserved.ok ? "" : reserved.message)
  if (!reserved.ok) throw new Error("reserve failed")
  const claimed = journal.claim(reserved.reservation, { grant: grantFor(binding, planId, spendInput, jti) })
  assert.equal(claimed.ok, true, claimed.ok ? "" : claimed.message)
  if (!claimed.ok || claimed.kind !== "executing") throw new Error("claim failed")
  const begun = journal.beginDispatch(claimed.claim, { measurementAvailable })
  assert.equal(begun.ok, true, begun.ok ? "" : begun.message)
  return claimed.claim
}

function measurementFor(
  journal: ExecutionJournal,
  claim: Parameters<ExecutionJournal["measurementRequest"]>[0],
  calls: readonly Record<string, unknown>[] = [{ id: "call-1", complete: true, usage: { usd_micros: 100 } }],
  usage: Record<string, unknown> = { usd_micros: 100 },
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const request = journal.measurementRequest(claim, "result")
  assert.ok(request.ok, request.ok ? "" : request.message)
  if (!request.ok) throw new Error("measurement request failed")
  const base = { ...request.request } as Record<string, unknown>
  delete base["phase"]
  return { ...base, complete: true, calls, usage, ...overrides }
}

describe("the durable journal binds and enforces spending costs", () => {
  test("a spend plan requires a finite exact bound and an exact authenticated host ceiling", async () => {
    await withJournal((journal) => {
      const cases: readonly [string, ExecutionBinding, unknown, string][] = [
        ["missing bound", spendBinding, undefined, "UNAVAILABLE"],
        ["source class instead of money", spendBinding, { class: "free" }, "SCHEMA_VIOLATION"],
        ["unit quota instead of money", spendBinding, { units: [{ per: "query", count: 1 }] }, "SCHEMA_VIOLATION"],
        ["negative bound", spendBinding, { usd_micros: -1 }, "SCHEMA_VIOLATION"],
        ["fractional bound", spendBinding, { usd_micros: 1.5 }, "SCHEMA_VIOLATION"],
        ["bound over ceiling", spendBinding, { usd_micros: 1001 }, "BUDGET_EXCEEDED"],
      ]
      for (const [index, [name, binding, cost, code]] of cases.entries()) {
        const plan = spendPlan(cost)
        if (cost === undefined) delete (plan as { cost?: unknown }).cost
        const recorded = journal.recordPlan({ ...binding, planId: `spend-refuse-${index}`, input: spendInput, plan })
        assert.equal(recorded.ok, false, name)
        if (!recorded.ok) assert.equal(recorded.code, code, name)
      }

      const missingCeiling = { ...spendBinding }
      delete missingCeiling.maxCostUsdMicros
      const refusedCeiling = journal.recordPlan({ ...missingCeiling, planId: "spend-no-ceiling", input: spendInput, plan: spendPlan() })
      assert.equal(refusedCeiling.ok, false)
      if (!refusedCeiling.ok) assert.equal(refusedCeiling.code, "UNAVAILABLE")

      for (const ceiling of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
        const badCeiling = journal.recordPlan({ ...spendBinding, maxCostUsdMicros: ceiling, planId: `spend-bad-ceiling-${String(ceiling)}`, input: spendInput, plan: spendPlan() })
        assert.equal(badCeiling.ok, false)
        if (!badCeiling.ok) assert.equal(badCeiling.code, "SCHEMA_VIOLATION")
      }

      const zero = journal.recordPlan({ ...spendBinding, maxCostUsdMicros: 0, planId: "spend-zero", input: spendInput, plan: spendPlan({ usd_micros: 0 }) })
      assert.equal(zero.ok, true, zero.ok ? "" : zero.message)
      const exactUsd = journal.recordPlan({ ...spendBinding, planId: "spend-exact-usd", input: spendInput, plan: spendPlan({ usd: 0.0001 }) })
      assert.equal(exactUsd.ok, true, exactUsd.ok ? "" : exactUsd.message)
    })
  })

  test("a changed ceiling, policy or expiry refuses before reservation and requires a new review", async () => {
    await withJournal((journal) => {
      assert.equal(journal.recordPlan({ ...spendBinding, planId: "spend-bindings", input: spendInput, plan: spendPlan() }).ok, true)
      for (const [name, override] of [
        ["changed ceiling", { maxCostUsdMicros: 2000 }],
        ["unknown ceiling", { maxCostUsdMicros: undefined }],
        ["changed policy", { policyVersion: "policy:2" }],
        ["changed actor expiry", { actorExpiresAt: NOW + 50_000 }],
        ["changed authority expiry", { authorityExpiresAt: NOW + 70_000 }],
        ["changed credential expiry", { credentialExpiresAt: NOW + 60_000 }],
        ["changed target", { targets: { note: "note-2", revision: "rev-2" } }],
      ] as const) {
        const refused = journal.reserve("spend-bindings", contextOf(spendBinding, override as Record<string, unknown>))
        assert.equal(refused.ok, false, name)
        if (!refused.ok) assert.equal(refused.code, "PLAN_INVALID", name)
      }
      const reserved = journal.reserve("spend-bindings", contextOf(spendBinding))
      assert.equal(reserved.ok, true, reserved.ok ? "" : reserved.message)
    })
  })

  test("only complete, exact host measurements bound to the execution allow success; failures become uncertain", async () => {
    await withJournal(async (journal) => {
      const report = { output: { saved: true }, trust: "untrusted", usage: { usd_micros: 0 } }
      const cases: readonly [string, (claim: Awaited<ReturnType<typeof dispatch>>) => unknown, string][] = [
        ["missing host measurement despite handler report", () => undefined, "UNAVAILABLE"],
        ["plain handler report is not measurement", (claim) => ({ usage: { usd_micros: 100 }, executionId: claim.planId }), "UNAVAILABLE"],
        ["incomplete call", (claim) => measurementFor(journal, claim, [{ id: "call-1", complete: false, usage: { usd_micros: 100 } }]), "UNAVAILABLE"],
        ["empty call list", (claim) => measurementFor(journal, claim, [], { usd_micros: 0 }), "UNAVAILABLE"],
        ["partial measurement flag", (claim) => measurementFor(journal, claim, undefined, undefined, { complete: false }), "UNAVAILABLE"],
        ["ambiguous sum", (claim) => measurementFor(journal, claim, [
          { id: "call-1", complete: true, usage: { usd_micros: 40 } },
          { id: "call-2", complete: true, usage: { usd_micros: 60 } },
        ], { usd_micros: 101 }), "SCHEMA_VIOLATION"],
        ["duplicate call id", (claim) => measurementFor(journal, claim, [
          { id: "call-1", complete: true, usage: { usd_micros: 50 } },
          { id: "call-1", complete: true, usage: { usd_micros: 50 } },
        ], { usd_micros: 100 }), "SCHEMA_VIOLATION"],
        ["stale plan binding", (claim) => measurementFor(journal, claim, undefined, undefined, { planDigest: `sha256:${"9".repeat(64)}` }), "UNAVAILABLE"],
        ["mismatched approved bound", (claim) => measurementFor(journal, claim, undefined, undefined, { approvedCostMicros: 99 }), "UNAVAILABLE"],
        ["ambiguous extra field", (claim) => measurementFor(journal, claim, undefined, undefined, { extra: true }), "SCHEMA_VIOLATION"],
        ["measured over bound despite handler zero", (claim) => measurementFor(journal, claim, [{ id: "call-1", complete: true, usage: { usd_micros: 101 } }], { usd_micros: 101 }), "BUDGET_EXCEEDED"],
        ["measured over ceiling despite handler zero", (claim) => measurementFor(journal, claim, [{ id: "call-1", complete: true, usage: { usd_micros: 1001 } }], { usd_micros: 1001 }), "BUDGET_EXCEEDED"],
      ]
      for (const [index, [name, measurementOf, code]] of cases.entries()) {
        const planId = `spend-usage-${index}`
        assert.equal(journal.recordPlan({ ...spendBinding, planId, input: spendInput, plan: spendPlan() }).ok, true, name)
        const claim = await dispatch(planId, journal, spendBinding, `g-usage-${index}`)
        const measurement = measurementOf(claim)
        const completed = journal.complete(claim, report, measurement === undefined ? {} : { measurement })
        assert.equal(completed.ok, false, name)
        if (!completed.ok) assert.equal(completed.code, code, name)
        const status = journal.status(planId, contextOf(spendBinding))
        assert.ok(status.ok, name)
        if (status.ok) {
          assert.equal(status.status.state, "uncertain", name)
          assert.equal(status.status.result, undefined, name)
        }
        const retry = journal.reserve(planId, contextOf(spendBinding))
        assert.equal(retry.ok, false, `${name}: no automatic retry`)
        if (!retry.ok) assert.equal(retry.code, "PLAN_USED")
        assert.equal(journal.beginDispatch(claim, { measurementAvailable: true }).ok, false, `${name}: old claim is fenced`)
      }

      const unavailableId = "spend-measure-unavailable"
      assert.equal(journal.recordPlan({ ...spendBinding, planId: unavailableId, input: spendInput, plan: spendPlan() }).ok, true)
      const reserved = journal.reserve(unavailableId, contextOf(spendBinding))
      assert.ok(reserved.ok)
      const claimed = journal.claim(reserved.reservation, { grant: grantFor(spendBinding, unavailableId, spendInput, "g-unavailable") })
      assert.ok(claimed.ok && claimed.kind === "executing")
      if (claimed.ok && claimed.kind === "executing") {
        const refused = journal.beginDispatch(claimed.claim, { measurementAvailable: false })
        assert.equal(refused.ok, false)
        if (!refused.ok) assert.equal(refused.code, "UNAVAILABLE")
        const failed = journal.status(unavailableId, contextOf(spendBinding))
        assert.ok(failed.ok && failed.status.state === "failed", "unavailable before dispatch does not become uncertain or dispatch")
      }

      const zeroId = "spend-usage-zero"
      assert.equal(journal.recordPlan({ ...spendBinding, maxCostUsdMicros: 0, planId: zeroId, input: spendInput, plan: spendPlan({ usd_micros: 0 }) }).ok, true)
      const zeroClaim = await dispatch(zeroId, journal, { ...spendBinding, maxCostUsdMicros: 0 }, "g-usage-zero")
      const zeroMeasurement = measurementFor(journal, zeroClaim, [{ id: "call-1", complete: true, usage: { usd_micros: 0 } }], { usd_micros: 0 })
      assert.equal(journal.complete(zeroClaim, report, { measurement: zeroMeasurement }).ok, true)

      const okId = "spend-usage-ok"
      assert.equal(journal.recordPlan({ ...spendBinding, planId: okId, input: spendInput, plan: spendPlan() }).ok, true)
      const okClaim = await dispatch(okId, journal, spendBinding, "g-usage-ok")
      const batch = measurementFor(journal, okClaim, [
        { id: "call-1", complete: true, usage: { usd_micros: 40 } },
        { id: "call-2", complete: true, usage: { usd_micros: 60 } },
      ], { usd_micros: 100 })
      assert.equal(journal.complete(okClaim, report, { measurement: batch }).ok, true, "trusted batch total within bound succeeds despite handler report")
      const status = journal.status(okId, contextOf(spendBinding))
      assert.ok(status.ok && status.status.state === "succeeded")
      const storedResult = status.ok ? (status.status.result as Record<string, unknown>) : undefined
      assert.deepEqual(storedResult, { output: { saved: true }, trust: "untrusted" })
      assert.equal(Object.hasOwn(storedResult ?? {}, "usage"), false, "handler-reported usage is not stored as authoritative spend")

      const nonJsonId = "spend-non-json-result"
      assert.equal(journal.recordPlan({ ...spendBinding, planId: nonJsonId, input: spendInput, plan: spendPlan() }).ok, true)
      const nonJsonClaim = await dispatch(nonJsonId, journal, spendBinding, "g-non-json")
      const nonJsonMeasurement = measurementFor(journal, nonJsonClaim)
      const nonJson = journal.complete(nonJsonClaim, { output: 1n }, { measurement: nonJsonMeasurement })
      assert.equal(nonJson.ok, false)
      if (!nonJson.ok) assert.equal(nonJson.code, "SCHEMA_VIOLATION")
      const nonJsonStatus = journal.status(nonJsonId, contextOf(spendBinding))
      assert.ok(nonJsonStatus.ok, "non-JSON result persists uncertainty under the claim fence")
      if (nonJsonStatus.ok) {
        assert.equal(nonJsonStatus.status.state, "uncertain", "a dispatched non-JSON completion is durable uncertain")
        assert.equal(nonJsonStatus.status.result, undefined)
      }
      assert.equal(journal.complete(nonJsonClaim, report, { measurement: nonJsonMeasurement }).ok, false, "the fenced claim cannot complete again")
      const nonJsonRetry = journal.reserve(nonJsonId, contextOf(spendBinding))
      assert.equal(nonJsonRetry.ok, false)
      if (!nonJsonRetry.ok) assert.equal(nonJsonRetry.code, "PLAN_USED")
    })
  })

  test("throwing validation, toJSON, own __proto__ and legacy usage stay fenced and stripped", async () => {
    await withJournal(async (journal, directory) => {
      const mad = (sql: string, ...params: (string | number | null)[]) => {
        const raw = new DatabaseSync(join(directory, "cost.sqlite"))
        raw.exec("PRAGMA busy_timeout = 5000")
        try {
          raw.prepare(sql).run(...params)
        } finally {
          raw.close()
        }
      }
      const row = (planId: string) => {
        const raw = new DatabaseSync(join(directory, "cost.sqlite"))
        raw.exec("PRAGMA busy_timeout = 5000")
        try {
          return raw.prepare("SELECT state, result_json, result_bytes FROM executions WHERE plan_id = ?").get(planId) as
            | { state: string; result_json: string | null; result_bytes: number | null }
            | undefined
        } finally {
          raw.close()
        }
      }

      const throwId = "spend-validate-throws"
      assert.equal(journal.recordPlan({ ...spendBinding, planId: throwId, input: spendInput, plan: spendPlan() }).ok, true)
      const throwClaim = await dispatch(throwId, journal, spendBinding, "g-validate-throws")
      mad("UPDATE executions SET result_json = ?, result_bytes = ? WHERE plan_id = ?", '{"stale":true}', 14, throwId)
      const throwing = new Proxy({}, { ownKeys() { throw new Error("boom") }, getOwnPropertyDescriptor() { throw new Error("boom") } })
      const thrown = journal.complete(throwClaim, { output: { saved: true }, trust: "untrusted" }, { measurement: throwing })
      assert.equal(thrown.ok, false)
      if (!thrown.ok) assert.equal(thrown.code, "UNAVAILABLE")
      const thrownStatus = journal.status(throwId, contextOf(spendBinding))
      assert.ok(thrownStatus.ok && thrownStatus.status.state === "uncertain", "throwing measurement validation persists uncertain")
      if (thrownStatus.ok) assert.equal(thrownStatus.status.result, undefined)
      const thrownRow = row(throwId)
      assert.equal(thrownRow?.result_json, null)
      assert.equal(thrownRow?.result_bytes, null, "marking uncertain clears result_json and result_bytes together")
      assert.equal(journal.complete(throwClaim, { output: { saved: true }, trust: "untrusted" }).ok, false, "the uncertain claim is fenced against completion")

      const toJsonId = "spend-tojson-usage"
      assert.equal(journal.recordPlan({ ...spendBinding, planId: toJsonId, input: spendInput, plan: spendPlan() }).ok, true)
      const toJsonClaim = await dispatch(toJsonId, journal, spendBinding, "g-tojson-usage")
      const toJsonResult = {
        toJSON() {
          return { output: { saved: true, usage: { provider: "nested-payload" } }, trust: "untrusted", usage: { usd_micros: 0 } }
        },
      }
      assert.equal(journal.complete(toJsonClaim, toJsonResult, { measurement: measurementFor(journal, toJsonClaim) }).ok, true)
      const toJsonStatus = journal.status(toJsonId, contextOf(spendBinding))
      assert.ok(toJsonStatus.ok && toJsonStatus.status.state === "succeeded")
      const toJsonStored = toJsonStatus.ok ? (toJsonStatus.status.result as Record<string, unknown>) : {}
      assert.equal(Object.hasOwn(toJsonStored, "usage"), false, "toJSON cannot smuggle top-level usage")
      assert.deepEqual(toJsonStored, { output: { saved: true, usage: { provider: "nested-payload" } }, trust: "untrusted" })

      const protoId = "spend-own-proto-usage"
      assert.equal(journal.recordPlan({ ...spendBinding, planId: protoId, input: spendInput, plan: spendPlan() }).ok, true)
      const protoClaim = await dispatch(protoId, journal, spendBinding, "g-own-proto")
      const protoResult = JSON.parse('{"output":{"saved":true},"trust":"untrusted","usage":{"usd_micros":0},"__proto__":{"usage":{"usd_micros":0},"polluted":true}}') as Record<string, unknown>
      assert.equal(journal.complete(protoClaim, protoResult, { measurement: measurementFor(journal, protoClaim) }).ok, true)
      const protoStatus = journal.status(protoId, contextOf(spendBinding))
      assert.ok(protoStatus.ok && protoStatus.status.state === "succeeded")
      const protoStored = protoStatus.ok ? (protoStatus.status.result as Record<string, unknown>) : {}
      assert.equal(Object.hasOwn(protoStored, "usage"), false)
      assert.equal(Object.getPrototypeOf(protoStored), Object.prototype)
      assert.equal((protoStored as { usage?: unknown }).usage, undefined)
      assert.equal(({} as { polluted?: unknown }).polluted, undefined)
      assert.equal(Object.hasOwn(protoStored, "__proto__"), true, "own __proto__ data remains a safe own key")

      const legacyId = "spend-legacy-usage"
      assert.equal(journal.recordPlan({ ...spendBinding, planId: legacyId, input: spendInput, plan: spendPlan() }).ok, true)
      const legacyClaim = await dispatch(legacyId, journal, spendBinding, "g-legacy-usage")
      assert.equal(journal.complete(legacyClaim, { output: { saved: true }, trust: "untrusted" }, { measurement: measurementFor(journal, legacyClaim) }).ok, true)
      const legacyJson = '{"output":{"saved":true},"trust":"untrusted","usage":{"usd_micros":0}}'
      mad("UPDATE executions SET result_json = ?, result_bytes = ? WHERE plan_id = ?", legacyJson, Buffer.byteLength(legacyJson), legacyId)
      const legacyStatus = journal.status(legacyId, contextOf(spendBinding))
      assert.ok(legacyStatus.ok && legacyStatus.status.state === "succeeded")
      assert.deepEqual(legacyStatus.ok ? legacyStatus.status.result : undefined, { output: { saved: true }, trust: "untrusted" })
      const legacyReserve = journal.reserve(legacyId, contextOf(spendBinding))
      assert.ok(legacyReserve.ok && legacyReserve.reservation.replay === true)
      assert.deepEqual(legacyReserve.ok ? legacyReserve.reservation.replayedResult : undefined, { output: { saved: true }, trust: "untrusted" })
      const legacyReplay = legacyReserve.ok ? journal.claim(legacyReserve.reservation) : undefined
      assert.ok(legacyReplay?.ok && legacyReplay.kind === "replayed")
      assert.deepEqual(legacyReplay?.ok && legacyReplay.kind === "replayed" ? legacyReplay.result : undefined, { output: { saved: true }, trust: "untrusted" })

      const directBinding: ExecutionBinding & { readonly operationId: string } = { ...spendBinding, operationId: "op:direct-legacy-spend", effects: ["notify"], maxCostUsdMicros: 1000 }
      const directFirst = journal.beginDirect({ ...directBinding, input: spendInput, grant: grantFor(directBinding, "direct", spendInput, "g-direct-legacy-1") })
      assert.ok(directFirst.ok && directFirst.kind === "executing")
      if (directFirst.ok && directFirst.kind === "executing") {
        assert.equal(journal.beginDispatch(directFirst.claim).ok, true)
        assert.equal(journal.complete(directFirst.claim, { done: true }).ok, true)
        const directPlanId = directFirst.claim.planId
        mad("UPDATE executions SET result_json = ?, result_bytes = ? WHERE plan_id = ?", legacyJson, Buffer.byteLength(legacyJson), directPlanId)
        const directReplay = journal.beginDirect({ ...directBinding, input: spendInput, grant: grantFor(directBinding, "direct", spendInput, "g-direct-legacy-2") })
        assert.ok(directReplay.ok && directReplay.kind === "replayed")
        assert.deepEqual(directReplay.ok && directReplay.kind === "replayed" ? directReplay.result : undefined, { output: { saved: true }, trust: "untrusted" })
      }
    })
  })

  test("a direct spending method is refused without consuming its grant", async () => {
    await withJournal(async (journal) => {
      const grant = grantFor(spendBinding, "direct", spendInput, "g-direct-spend")
      const direct = journal.beginDirect({ ...spendBinding, operationId: "op:direct-spend", input: spendInput, grant })
      assert.equal(direct.ok, false)
      if (!direct.ok) assert.equal(direct.code, "PERMISSION_DENIED")
      assert.equal(await journal.grantStore.consume(grant), true, "no grant receipt was spent by the refused direct route")
    })
  })

  test("plugin-local unknown-price spend plans record, reserve, dispatch and complete without host measurement", async () => {
    await withJournal(async (journal) => {
      const localBinding: ExecutionBinding = { ...spendBinding, authoritySource: "plugin-local" }
      delete (localBinding as { maxCostUsdMicros?: unknown }).maxCostUsdMicros
      const cost = { kind: "unknown", unit: "credits", limit: 10, estimate: 2 }
      const planId = "spend-local-unknown"
      const recorded = journal.recordPlan({ ...localBinding, planId, input: spendInput, plan: spendPlan(cost) })
      assert.equal(recorded.ok, true, recorded.ok ? "" : recorded.message)
      const reserved = journal.reserve(planId, contextOf(localBinding))
      assert.equal(reserved.ok, true, reserved.ok ? "" : reserved.message)
      if (!reserved.ok) return
      const signedGrant = grantFor(localBinding, planId, spendInput, "g-local-unknown")
      const refusedGrant = journal.claim(reserved.reservation, { grant: signedGrant })
      assert.equal(refusedGrant.ok, false, "a signed grant keeps the exact USD requirement")
      if (!refusedGrant.ok) assert.equal(refusedGrant.code, "UNAVAILABLE")
      assert.equal(await journal.grantStore.consume(signedGrant), true, "the refused signed-grant claim spends no grant")
      const claimed = journal.claim(reserved.reservation)
      assert.equal(claimed.ok, true, claimed.ok ? "" : claimed.message)
      if (!claimed.ok || claimed.kind !== "executing") return
      const begun = journal.beginDispatch(claimed.claim)
      assert.equal(begun.ok, true, begun.ok ? "" : begun.message)
      const completed = journal.complete(claimed.claim, { output: { saved: true }, trust: "untrusted" })
      assert.equal(completed.ok, true, completed.ok ? "" : completed.message)
      const status = journal.status(planId, contextOf(localBinding))
      assert.ok(status.ok && status.status.state === "succeeded")
      if (status.ok) assert.equal(status.status.authoritySource, "plugin-local")

      for (const [index, bad] of [
        { kind: "unknown" },
        { kind: "unknown", unit: "credits", limit: -1 },
        { kind: "unknown", unit: "credits", usd_micros: 0 },
      ].entries()) {
        const refused = journal.recordPlan({
          ...localBinding,
          planId: `spend-local-malformed-${index}`,
          input: spendInput,
          plan: spendPlan(bad),
        })
        assert.equal(refused.ok, false)
        if (!refused.ok) assert.equal(refused.code, "SCHEMA_VIOLATION")
      }
      const hostUnknown = journal.recordPlan({
        ...spendBinding,
        planId: "spend-host-unknown",
        input: spendInput,
        plan: spendPlan(cost),
      })
      assert.equal(hostUnknown.ok, false)
      if (!hostUnknown.ok) assert.equal(hostUnknown.code, "UNAVAILABLE")
    })
  })
})

describe("act accepts unknown unit prices without a signed grant", () => {
  test("preview and commit carry the unknown price without a grant, and a signed grant refuses it", async () => {
    const unknownCost = { kind: "unknown", unit: "bytes", limit: 1_000_000 }
    const makeActHost = (reply: (method: string) => unknown): ActHost => ({
      async openSession() {
        return { sessionID: "ses_unknown", close: async () => undefined }
      },
      async status() {
        return { name: "pay", accounts: [] }
      },
      async call({ method }) {
        return reply(method)
      },
    })
    const grant = { consumer: PAY_CONSUMER, action: "pay.messages.send", account: PAY_ACCOUNT, manifestHash: spendInstalled.hash }
    const previewRequest: ActRequest = {
      installed: spendInstalled,
      action: "pay.messages.send",
      grant,
      consumer: PAY_CONSUMER,
      phase: "preview",
      input: { text: "hello" },
    }
    const host = makeActHost((method) =>
      method === "plan_send"
        ? { trust: "untrusted", output: { saved: true }, changes: ["Sends one paid message"], cost: unknownCost, planId: "plan_bytes", method: "send_message" }
        : { trust: "untrusted", output: { saved: true }, cost: unknownCost },
    )
    const preview = await act(host, previewRequest)
    assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
    if (!preview.ok || preview.phase !== "preview") return
    assert.deepEqual(preview.preview.cost, unknownCost)
    assert.equal(preview.preview.planId, "plan_bytes")
    const commitBase = { ...previewRequest, phase: "commit" as const, planId: preview.preview.planId }
    delete (commitBase as { input?: unknown }).input
    const committed = await act(host, commitBase)
    assert.equal(committed.ok, true, committed.ok ? "" : committed.failure.message)
    if (committed.ok && committed.phase === "commit") assert.deepEqual(committed.result.cost, unknownCost)
    const signed = await act(host, { ...commitBase, grantToken: "host-signed" })
    assert.equal(signed.ok, false)
    if (!signed.ok) assert.equal(signed.failure.code, "UNAVAILABLE")
  })
})

const spendManifest = (() => {
  const checked = checkManifest(
    manifest((m) => {
      m.plugin.name = "pay"
      m.methods = {
        status: { class: "read", accounts: "none" },
        plan_send: { class: "read", plans: true, accounts: "none" },
        send_message: { class: "send", commits: "plan_send", accounts: "none", operations: ["pay.messages.create"] },
      }
      m.sources = []
      m.actions = [
        {
          id: "pay.messages.send",
          title: "Send",
          description: "Send one paid message.",
          reversible: false,
          effects: ["spend"],
          preview: "plan_send",
          commit: "send_message",
          input: { type: "object", properties: { text: { type: "string", title: "Text" } }, required: ["text"], additionalProperties: true },
          output: { type: "object", properties: { saved: { type: "boolean" } }, required: ["saved"], additionalProperties: true },
        },
      ]
      delete m.accounts
    }),
  )
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
})()
const spendInstalled = installed(spendManifest)
const PAY_CONSUMER = "consumer:pay"
const PAY_ACCOUNT = "default"
const payAuth: AuthenticatedExecution = {
  operationId: "op:pay-adapter-test",
  package: spendInstalled.package,
  plugin: "pay",
  manifest: spendInstalled.hash,
  action: "pay.messages.send",
  capability: "pay.send_message",
  previewMethod: "plan_send",
  commitMethod: "send_message",
  consumer: PAY_CONSUMER,
  account: PAY_ACCOUNT,
  principal: { actor: { kind: "person", id: "person:ana" } },
  effects: ["spend"],
  credential: "credential:pay",
  policyVersion: "policy:1",
  authority: { access: "all", grantRev: 1 },
  authorityExpiresAt: NOW + 100_000,
  targets: { note: "note-1", revision: "rev-1" },
  maxCostUsdMicros: 1000,
}

interface PayState {
  auth: AuthenticatedExecution | undefined
  previewCost: unknown
  removePreviewCost: boolean
  usage: unknown
  cost: unknown
  failCommit: boolean
  nonJsonCommit: boolean
  measurePresent: boolean
  measureEnabled: boolean
  measureAvailable: boolean
  measureComplete: boolean
  measureCalls: readonly unknown[]
  measureUsage: unknown
  measureOverrides: Record<string, unknown> | undefined
}

let nextPayPlan = 0

function payHost(initial: Partial<PayState> = {}): {
  host: AuthenticatedActHost
  state: PayState
  calls: { preview: number; dispatch: number; authenticate: number; status: number }
  sessions: Map<string, AuthenticatedExecution | undefined>
} {
  const state: PayState = {
    auth: structuredClone(payAuth),
    previewCost: { usd_micros: 100 },
    removePreviewCost: false,
    usage: { usd_micros: 0 },
    cost: undefined,
    failCommit: false,
    nonJsonCommit: false,
    measurePresent: true,
    measureEnabled: true,
    measureAvailable: true,
    measureComplete: true,
    measureCalls: [{ id: "call-1", complete: true, usage: { usd_micros: 100 } }],
    measureUsage: { usd_micros: 100 },
    measureOverrides: undefined,
    ...initial,
  }
  const calls = { preview: 0, dispatch: 0, authenticate: 0, status: 0 }
  const sessions = new Map<string, AuthenticatedExecution | undefined>()
  let sessionCounter = 0
  const host: AuthenticatedActHost = {
    async openSession() {
      const sessionID = `ses_${++sessionCounter}`
      sessions.set(sessionID, state.auth === undefined ? undefined : structuredClone(state.auth))
      return { sessionID, close: async () => void sessions.delete(sessionID) }
    },
    async status() {
      calls.status += 1
      return { name: "pay", accounts: [{ alias: PAY_ACCOUNT }] }
    },
    async authenticate() {
      calls.authenticate += 1
      return state.auth === undefined ? undefined : structuredClone(state.auth)
    },
    ...(state.measurePresent
      ? {
          async measure(request: Parameters<NonNullable<AuthenticatedActHost["measure"]>>[0]) {
            if (!state.measureEnabled) return undefined
            const base = { ...request } as Record<string, unknown>
            delete base["phase"]
            return {
              ...base,
              complete: state.measureComplete,
              calls: state.measureCalls,
              usage: state.measureUsage,
              ...(state.measureOverrides ?? {}),
            } as unknown as HostExecutionMeasurement
          },
          async measurementAvailable() {
            return state.measureAvailable
          },
        }
      : {}),
    async call(request) {
      assert.ok(sessions.has(request.sessionID), "the call uses its fenced session")
      if (request.method === "plan_send") {
        calls.preview += 1
        const answer: Record<string, unknown> = {
          trust: "untrusted",
          output: { saved: true },
          changes: ["Sends one paid message"],
          planId: `plan_${++nextPayPlan}`,
          method: "send_message",
        }
        if (!state.removePreviewCost) answer["cost"] = state.previewCost
        return answer
      }
      if (request.method === "send_message") {
        calls.dispatch += 1
        if (state.failCommit) throw new Error("UNAVAILABLE: the commit response was lost. Next step: check status.")
        if (state.nonJsonCommit) return { trust: "untrusted", output: { saved: true, bad: 1n } }
        if (request.input["planId"] === undefined) throw new Error("PLAN_INVALID: no plan. Next step: preview first.")
        const answer: Record<string, unknown> = { trust: "untrusted", output: { saved: true } }
        if (state.usage !== undefined) answer["usage"] = state.usage
        if (state.cost !== undefined) answer["cost"] = state.cost
        return answer
      }
      throw new Error(`UNAVAILABLE: unexpected method ${request.method}. Next step: check the fixture.`)
    },
  }
  return { host, state, calls, sessions }
}

function adapterContext(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    operationId: payAuth.operationId,
    package: spendInstalled.package,
    plugin: "pay",
    manifest: spendInstalled.hash,
    action: "pay.messages.send",
    capability: "pay.send_message",
    previewMethod: "plan_send",
    commitMethod: "send_message",
    consumer: PAY_CONSUMER,
    account: PAY_ACCOUNT,
    principal: payAuth.principal,
    credential: payAuth.credential,
    policyVersion: payAuth.policyVersion,
    authority: payAuth.authority,
    targets: payAuth.targets,
    effects: ["spend"],
    maxCostUsdMicros: payAuth.maxCostUsdMicros,
    ...(payAuth.actorExpiresAt === undefined ? {} : { actorExpiresAt: payAuth.actorExpiresAt }),
    ...(payAuth.credentialExpiresAt === undefined ? {} : { credentialExpiresAt: payAuth.credentialExpiresAt }),
    authorityExpiresAt: payAuth.authorityExpiresAt,
    ...overrides,
  }
}

function payGrant(privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"], planId: string, jti: string, overrides: Partial<Parameters<typeof signGrant>[0]> = {}): string {
  return signGrant({
    key: privateKey,
    kid: "host_test",
    audience: spendInstalled.package,
    consumer: PAY_CONSUMER,
    capability: "pay.send_message",
    account: PAY_ACCOUNT,
    act: "pay.messages.send",
    manifest: spendInstalled.hash,
    input: { planId },
    iat: NOW_SEC,
    exp: NOW_SEC + 60,
    jti,
    cfm: true,
    ...overrides,
  })
}

function payPreviewRequest(overrides: Partial<ActRequest> = {}): ActRequest {
  return {
    installed: spendInstalled,
    action: "pay.messages.send",
    grant: { consumer: PAY_CONSUMER, action: "pay.messages.send", account: PAY_ACCOUNT, manifestHash: spendInstalled.hash },
    consumer: PAY_CONSUMER,
    phase: "preview",
    input: { text: "hello" },
    ...overrides,
  }
}

function payCommitRequest(planId: string, grantToken: string): ActRequest {
  const request = payPreviewRequest()
  return {
    installed: request.installed,
    action: request.action,
    grant: request.grant,
    consumer: request.consumer,
    phase: "commit",
    planId,
    grantToken,
  }
}

describe("the authenticated action adapter enforces spending costs", () => {
  test("unknown bound or ceiling refuses before any transport or plan creation", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-pay-adapter-refuse-"))
    const journal = openExecutionJournal({ path: join(directory, "pay.sqlite"), now: () => NOW })
    const grants = { keys: { keys: { host_test: publicKey } }, audience: spendInstalled.package, now: () => NOW_SEC }
    try {
      const missingCeiling = payHost({ auth: { ...payAuth, maxCostUsdMicros: undefined } })
      const refusedPreview = await executeAct(missingCeiling.host, { ...payPreviewRequest(), journal, grants })
      assert.equal(refusedPreview.ok, false)
      if (!refusedPreview.ok) assert.equal(refusedPreview.failure.code, "UNAVAILABLE")
      assert.equal(missingCeiling.calls.preview, 0, "missing ceiling refuses before preview transport")
      assert.equal(missingCeiling.calls.dispatch, 0)

      const valid = payHost()
      const preview = await executeAct(valid.host, { ...payPreviewRequest(), journal, grants })
      assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
      if (!preview.ok || preview.phase !== "preview") return
      valid.state.auth = { ...payAuth, maxCostUsdMicros: undefined }
      const refusedCommit = await executeAct(valid.host, { ...payCommitRequest(preview.preview.planId, payGrant(privateKey, preview.preview.planId, "g-missing-ceiling")), journal, grants })
      assert.equal(refusedCommit.ok, false)
      if (!refusedCommit.ok) assert.equal(refusedCommit.failure.code, "UNAVAILABLE")
      assert.equal(valid.calls.dispatch, 0, "missing ceiling refuses before commit transport")

      for (const previewCost of [undefined, { class: "free" }, { usd_micros: -1 }, { usd_micros: 1.5 }, { usd: 0.0000001 }, { usd_micros: 1, usd: 0.000001 }]) {
        const host = payHost({ previewCost, removePreviewCost: previewCost === undefined })
        const outcome = await executeAct(host.host, { ...payPreviewRequest(), journal, grants })
        assert.equal(outcome.ok, false, `refuses preview cost ${JSON.stringify(previewCost)}`)
        assert.equal(host.calls.dispatch, 0)
      }
      const over = payHost({ previewCost: { usd_micros: 1001 } })
      const overOutcome = await executeAct(over.host, { ...payPreviewRequest(), journal, grants })
      assert.equal(overOutcome.ok, false)
      if (!overOutcome.ok) assert.equal(overOutcome.failure.code, "BUDGET_EXCEEDED")
      assert.equal(over.calls.dispatch, 0)

      const noMeasure = payHost({ measurePresent: false })
      const missingMeasure = await executeAct(noMeasure.host, { ...payPreviewRequest(), journal, grants })
      assert.equal(missingMeasure.ok, false)
      if (!missingMeasure.ok) assert.equal(missingMeasure.failure.code, "UNAVAILABLE")
      assert.equal(noMeasure.calls.preview, 0, "missing trusted host measurement refuses before transport")

      const removeMeasure = payHost()
      const measurePreview = await executeAct(removeMeasure.host, { ...payPreviewRequest(), journal, grants })
      assert.equal(measurePreview.ok, true, measurePreview.ok ? "" : measurePreview.failure.message)
      if (measurePreview.ok && measurePreview.phase === "preview") {
        const { measure: _omittedMeasure, measurementAvailable: _omittedAvailable, ...hostWithoutMeasure } = removeMeasure.host
        const missingCommitMeasure = await executeAct(hostWithoutMeasure, {
          ...payCommitRequest(measurePreview.preview.planId, payGrant(privateKey, measurePreview.preview.planId, "g-no-measure-commit")),
          journal,
          grants,
        })
        assert.equal(missingCommitMeasure.ok, false)
        if (!missingCommitMeasure.ok) assert.equal(missingCommitMeasure.failure.code, "UNAVAILABLE")
        assert.equal(removeMeasure.calls.dispatch, 0)
      }
    } finally {
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("bound, ceiling, policy and expiry changes require a new review before dispatch", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-pay-adapter-bind-"))
    const journal = openExecutionJournal({ path: join(directory, "pay.sqlite"), now: () => NOW })
    const grants = { keys: { keys: { host_test: publicKey } }, audience: spendInstalled.package, now: () => NOW_SEC }
    try {
      const authWithExpiry: AuthenticatedExecution = {
        ...payAuth,
        actorExpiresAt: NOW + 40_000,
        credentialExpiresAt: NOW + 50_000,
        authorityExpiresAt: NOW + 60_000,
      }
      const host = payHost({ auth: authWithExpiry })
      const preview = await executeAct(host.host, { ...payPreviewRequest(), journal, grants })
      assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
      if (!preview.ok || preview.phase !== "preview") return
      const planId = preview.preview.planId
      for (const [index, [name, changed]] of ([
        ["changed ceiling", { maxCostUsdMicros: 2000 }],
        ["unknown ceiling", { maxCostUsdMicros: undefined }],
        ["changed policy", { policyVersion: "policy:2" }],
        ["changed actor expiry", { actorExpiresAt: NOW + 41_000 }],
        ["changed credential expiry", { credentialExpiresAt: NOW + 51_000 }],
        ["changed authority expiry", { authorityExpiresAt: NOW + 61_000 }],
        ["changed target", { targets: { note: "note-2", revision: "rev-2" } }],
      ] as const).entries()) {
        const next = { ...authWithExpiry, ...(changed as Partial<AuthenticatedExecution>) } as unknown as Record<string, unknown>
        if ("maxCostUsdMicros" in changed && changed.maxCostUsdMicros === undefined) delete next["maxCostUsdMicros"]
        host.state.auth = next as unknown as AuthenticatedExecution
        const outcome = await executeAct(host.host, { ...payCommitRequest(planId, payGrant(privateKey, planId, `g-bind-${index}`)), journal, grants })
        assert.equal(outcome.ok, false, name)
        if (!outcome.ok) assert.equal(outcome.failure.code, name === "unknown ceiling" ? "UNAVAILABLE" : "PLAN_INVALID", name)
        assert.equal(host.calls.dispatch, 0, `${name}: no dispatch`)
      }
      host.state.auth = authWithExpiry
      const committed = await executeAct(host.host, { ...payCommitRequest(planId, payGrant(privateKey, planId, "g-bind-ok")), journal, grants })
      assert.equal(committed.ok, true, committed.ok ? "" : committed.failure.message)
      assert.equal(host.calls.dispatch, 1)
    } finally {
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("trusted host measurement is required, bound, complete and exact; handler reports are ignored and failures are uncertain", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-pay-adapter-usage-"))
    const journal = openExecutionJournal({ path: join(directory, "pay.sqlite"), now: () => NOW })
    const grants = { keys: { keys: { host_test: publicKey } }, audience: spendInstalled.package, now: () => NOW_SEC }
    try {
      const unavailable = payHost({ measureAvailable: false })
      const unavailablePreview = await executeAct(unavailable.host, { ...payPreviewRequest(), journal, grants })
      assert.equal(unavailablePreview.ok, true, unavailablePreview.ok ? "" : unavailablePreview.failure.message)
      if (unavailablePreview.ok && unavailablePreview.phase === "preview") {
        const refused = await executeAct(unavailable.host, {
          ...payCommitRequest(unavailablePreview.preview.planId, payGrant(privateKey, unavailablePreview.preview.planId, "g-unavailable-preflight")),
          journal,
          grants,
        })
        assert.equal(refused.ok, false)
        if (!refused.ok) assert.equal(refused.failure.code, "UNAVAILABLE")
        assert.equal(unavailable.calls.dispatch, 0, "unavailable host measurement refuses before dispatch")
      }

      const nonJson = payHost({ nonJsonCommit: true })
      const nonJsonPreview = await executeAct(nonJson.host, { ...payPreviewRequest(), journal, grants })
      assert.equal(nonJsonPreview.ok, true, nonJsonPreview.ok ? "" : nonJsonPreview.failure.message)
      if (nonJsonPreview.ok && nonJsonPreview.phase === "preview") {
        const nonJsonId = nonJsonPreview.preview.planId
        const failed = await executeAct(nonJson.host, {
          ...payCommitRequest(nonJsonId, payGrant(privateKey, nonJsonId, "g-non-json-adapter")),
          journal,
          grants,
        })
        assert.equal(failed.ok, false)
        if (!failed.ok) assert.equal(failed.failure.code, "SCHEMA_VIOLATION")
        assert.equal(nonJson.calls.dispatch, 1)
        const status = await executionStatus(nonJson.host, { journal, installed: spendInstalled, action: "pay.messages.send", planId: nonJsonId, consumer: PAY_CONSUMER })
        assert.ok(status.ok && status.status.state === "uncertain", "a dispatched non-JSON completion is durable uncertain")
        if (status.ok) assert.equal(status.status.result, undefined)
        const retry = await executeAct(nonJson.host, {
          ...payCommitRequest(nonJsonId, payGrant(privateKey, nonJsonId, "g-non-json-adapter-retry")),
          journal,
          grants,
        })
        assert.equal(retry.ok, false)
        assert.equal(nonJson.calls.dispatch, 1, "uncertain non-JSON completion is never retried")
      }

      const failing: readonly [string, Partial<PayState>, string][] = [
        ["measure unavailable after dispatch", { measureEnabled: false }, "UNAVAILABLE"],
        ["incomplete measurement flag", { measureComplete: false }, "UNAVAILABLE"],
        ["incomplete call", { measureCalls: [{ id: "call-1", complete: false, usage: { usd_micros: 100 } }] }, "UNAVAILABLE"],
        ["ambiguous sum", { measureCalls: [{ id: "call-1", complete: true, usage: { usd_micros: 40 } }, { id: "call-2", complete: true, usage: { usd_micros: 60 } }], measureUsage: { usd_micros: 101 } }, "SCHEMA_VIOLATION"],
        ["duplicate call ids", { measureCalls: [{ id: "call-1", complete: true, usage: { usd_micros: 50 } }, { id: "call-1", complete: true, usage: { usd_micros: 50 } }] }, "SCHEMA_VIOLATION"],
        ["stale plan binding", { measureOverrides: { planDigest: `sha256:${"9".repeat(64)}` } }, "UNAVAILABLE"],
        ["mismatched approved bound", { measureOverrides: { approvedCostMicros: 99 } }, "UNAVAILABLE"],
        ["measured over bound despite handler zero", { measureCalls: [{ id: "call-1", complete: true, usage: { usd_micros: 101 } }], measureUsage: { usd_micros: 101 } }, "BUDGET_EXCEEDED"],
        ["measured over ceiling despite handler zero", { measureCalls: [{ id: "call-1", complete: true, usage: { usd_micros: 1001 } }], measureUsage: { usd_micros: 1001 } }, "BUDGET_EXCEEDED"],
        ["non-monetary measurement", { measureCalls: [{ id: "call-1", complete: true, usage: { units: [{ per: "query", count: 1 }] } }], measureUsage: { units: [{ per: "query", count: 1 }] } }, "SCHEMA_VIOLATION"],
      ]
      for (const [index, [name, overrides, code]] of failing.entries()) {
        const host = payHost({ usage: { usd_micros: 0 }, ...overrides })
        const preview = await executeAct(host.host, { ...payPreviewRequest(), journal, grants })
        assert.equal(preview.ok, true, `${name}: ${preview.ok ? "" : preview.failure.message}`)
        if (!preview.ok || preview.phase !== "preview") continue
        const planId = preview.preview.planId
        const outcome = await executeAct(host.host, { ...payCommitRequest(planId, payGrant(privateKey, planId, `g-usage-refuse-${index}`)), journal, grants })
        assert.equal(outcome.ok, false, name)
        if (!outcome.ok) assert.equal(outcome.failure.code, code, name)
        assert.equal(host.calls.dispatch, 1, `${name}: one dispatch`)
        const status = await executionStatus(host.host, { journal, installed: spendInstalled, action: "pay.messages.send", planId, consumer: PAY_CONSUMER })
        assert.ok(status.ok, name)
        if (status.ok) {
          assert.equal(status.status.state, "uncertain", name)
          assert.equal(status.status.result, undefined, name)
        }
        const retry = await executeAct(host.host, { ...payCommitRequest(planId, payGrant(privateKey, planId, `g-usage-retry-${index}`)), journal, grants })
        assert.equal(retry.ok, false, `${name}: retry refused`)
        assert.equal(host.calls.dispatch, 1, `${name}: no automatic retry`)
      }

      const host = payHost({
        usage: { usd_micros: 0 },
        measureCalls: [
          { id: "call-1", complete: true, usage: { usd_micros: 40 } },
          { id: "call-2", complete: true, usage: { usd_micros: 60 } },
        ],
        measureUsage: { usd_micros: 100 },
      })
      const preview = await executeAct(host.host, { ...payPreviewRequest(), journal, grants })
      assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
      if (!preview.ok || preview.phase !== "preview") return
      const planId = preview.preview.planId
      const token = payGrant(privateKey, planId, "g-usage-ok")
      const committed = await executeAct(host.host, { ...payCommitRequest(planId, token), journal, grants })
      assert.equal(committed.ok, true, committed.ok ? "" : committed.failure.message)
      if (committed.ok && committed.phase === "commit") {
        assert.equal(Object.hasOwn(committed.result, "usage"), false, "the public answer never forwards handler-reported usage")
      }
      assert.equal(host.calls.dispatch, 1)
      const legacyJson = '{"output":{"saved":true},"trust":"untrusted","usage":{"usd_micros":0}}'
      const raw = new DatabaseSync(join(directory, "pay.sqlite"))
      raw.exec("PRAGMA busy_timeout = 5000")
      raw.prepare("UPDATE executions SET result_json = ?, result_bytes = ? WHERE plan_id = ?").run(legacyJson, Buffer.byteLength(legacyJson), planId)
      raw.close()
      const legacyStatus = await executionStatus(host.host, { journal, installed: spendInstalled, action: "pay.messages.send", planId, consumer: PAY_CONSUMER })
      assert.ok(legacyStatus.ok && legacyStatus.status.state === "succeeded")
      if (legacyStatus.ok) assert.equal(Object.hasOwn(legacyStatus.status.result as object, "usage"), false, "legacy stored usage is stripped from status")
      const replay = await executeAct(host.host, { ...payCommitRequest(planId, payGrant(privateKey, planId, "g-usage-replay")), journal, grants })
      assert.equal(replay.ok, true, replay.ok ? "" : replay.failure.message)
      if (replay.ok && replay.phase === "commit") {
        assert.equal(Object.hasOwn(replay.result, "usage"), false, "a replay never forwards handler-reported usage")
      }
      assert.equal(host.calls.dispatch, 1, "a replay dispatches no second time")

      const exactUsd = payHost({
        previewCost: { usd: 0.0001 },
        measureCalls: [{ id: "call-1", complete: true, usage: { usd: 0.0001 } }],
        measureUsage: { usd: 0.0001 },
      })
      const exactPreview = await executeAct(exactUsd.host, { ...payPreviewRequest(), journal, grants })
      assert.equal(exactPreview.ok, true, exactPreview.ok ? "" : exactPreview.failure.message)
      if (exactPreview.ok && exactPreview.phase === "preview") {
        const exactCommit = await executeAct(exactUsd.host, { ...payCommitRequest(exactPreview.preview.planId, payGrant(privateKey, exactPreview.preview.planId, "g-usage-exact")), journal, grants })
        assert.equal(exactCommit.ok, true, exactCommit.ok ? "" : exactCommit.failure.message)
      }
    } finally {
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("post-claim preflight, beginDispatch and fail errors are fenced or surfaced deterministically", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-pay-adapter-edges-"))
    const journal = openExecutionJournal({ path: join(directory, "pay.sqlite"), now: () => NOW })
    const grants = { keys: { keys: { host_test: publicKey } }, audience: spendInstalled.package, now: () => NOW_SEC }
    let throwPreflight = false
    let throwBegin = false
    let throwFail = false
    let throwComplete = false
    const proxy: ExecutionJournal = {
      ...journal,
      measurementRequest(claim, phase) {
        if (throwPreflight && phase === "preflight") throw new Error("preflight boom")
        if (throwComplete && phase === "result") throw new Error("result boom")
        return journal.measurementRequest(claim, phase)
      },
      beginDispatch(claim, options) {
        if (throwBegin) throw new Error("begin boom")
        return journal.beginDispatch(claim, options)
      },
      fail(claim, error, options) {
        if (throwFail) throw new Error("fail boom")
        return journal.fail(claim, error, options)
      },
      complete(claim, result, options) {
        if (throwComplete) throw new Error("complete boom")
        return journal.complete(claim, result, options)
      },
    }
    const previewFor = async (host: AuthenticatedActHost) => {
      const preview = await executeAct(host, { ...payPreviewRequest(), journal: proxy, grants })
      assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
      if (!preview.ok || preview.phase !== "preview") throw new Error("preview failed")
      return preview.preview.planId
    }
    try {
      const preflightHost = payHost()
      const preflightPlan = await previewFor(preflightHost.host)
      throwPreflight = true
      const preflightOutcome = await executeAct(preflightHost.host, { ...payCommitRequest(preflightPlan, payGrant(privateKey, preflightPlan, "g-edge-preflight")), journal: proxy, grants })
      throwPreflight = false
      assert.equal(preflightOutcome.ok, false)
      if (!preflightOutcome.ok) assert.equal(preflightOutcome.failure.code, "UNAVAILABLE")
      const preflightStatus = journal.status(preflightPlan, adapterContext() as never)
      assert.ok(preflightStatus.ok && preflightStatus.status.state === "failed", "preflight throw after claim records non-dispatch failure")
      assert.equal(preflightHost.calls.dispatch, 0)

      const beginHost = payHost()
      const beginPlan = await previewFor(beginHost.host)
      throwBegin = true
      const beginOutcome = await executeAct(beginHost.host, { ...payCommitRequest(beginPlan, payGrant(privateKey, beginPlan, "g-edge-begin")), journal: proxy, grants })
      throwBegin = false
      assert.equal(beginOutcome.ok, false)
      if (!beginOutcome.ok) assert.equal(beginOutcome.failure.code, "UNAVAILABLE")
      const beginStatus = journal.status(beginPlan, adapterContext() as never)
      assert.ok(beginStatus.ok && beginStatus.status.state === "failed", "beginDispatch throw after claim records non-dispatch failure")
      assert.equal(beginHost.calls.dispatch, 0)

      const failHost = payHost({ measureEnabled: false })
      const failPlan = await previewFor(failHost.host)
      throwFail = true
      const failOutcome = await executeAct(failHost.host, { ...payCommitRequest(failPlan, payGrant(privateKey, failPlan, "g-edge-fail")), journal: proxy, grants })
      throwFail = false
      assert.equal(failOutcome.ok, false, "a throwing journal.fail is surfaced as a deterministic failure")
      if (!failOutcome.ok) {
        assert.equal(failOutcome.failure.code, "UNAVAILABLE")
        assert.match(failOutcome.failure.message, /could not be persisted/)
      }
      const failStatus = await executionStatus(failHost.host, { journal, installed: spendInstalled, action: "pay.messages.send", planId: failPlan, consumer: PAY_CONSUMER })
      assert.ok(failStatus.ok && failStatus.status.state === "uncertain", "completion already persisted uncertain before the guarded fail")
      assert.equal(failHost.calls.dispatch, 1)

      const completeHost = payHost()
      const completePlan = await previewFor(completeHost.host)
      throwComplete = true
      throwFail = true
      const completeOutcome = await executeAct(completeHost.host, { ...payCommitRequest(completePlan, payGrant(privateKey, completePlan, "g-edge-complete")), journal: proxy, grants })
      throwComplete = false
      throwFail = false
      assert.equal(completeOutcome.ok, false)
      if (!completeOutcome.ok) {
        assert.equal(completeOutcome.failure.code, "UNAVAILABLE")
        assert.match(completeOutcome.failure.message, /could not be persisted/)
      }
      assert.equal(completeHost.calls.dispatch, 1)
    } finally {
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("caller input cannot supply or widen the cost bound or host ceiling", async () => {
    const { publicKey } = generateKeyPairSync("ed25519")
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-pay-adapter-input-"))
    const journal = openExecutionJournal({ path: join(directory, "pay.sqlite"), now: () => NOW })
    const grants = { keys: { keys: { host_test: publicKey } }, audience: spendInstalled.package, now: () => NOW_SEC }
    try {
      const host = payHost({ previewCost: { usd_micros: 1001 } })
      const injectedInput = {
        text: "hello",
        cost: { usd_micros: 0 },
        usage: { usd_micros: 0 },
        maxCostUsdMicros: 999_999_999,
        policyVersion: "policy:forged",
        authority: { grantRev: 99 },
      }
      const over = await executeAct(host.host, { ...payPreviewRequest({ input: injectedInput }), journal, grants })
      assert.equal(over.ok, false)
      if (!over.ok) assert.equal(over.failure.code, "BUDGET_EXCEEDED")
      assert.equal(host.calls.dispatch, 0)

      host.state.previewCost = { usd_micros: 100 }
      const preview = await executeAct(host.host, { ...payPreviewRequest({ input: injectedInput }), journal, grants })
      assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
      if (preview.ok && preview.phase === "preview") {
        const recorded = await executionStatus(host.host, { journal, installed: spendInstalled, action: "pay.messages.send", planId: preview.preview.planId, consumer: PAY_CONSUMER })
        assert.ok(recorded.ok && recorded.status.restricted === false)
      }
    } finally {
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })
})
