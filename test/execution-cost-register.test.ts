import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"
import { signGrant } from "../src/grant.ts"
import { checkManifest, manifestHash, type Manifest } from "../src/manifest.ts"
import { register, type HandlerTable } from "../src/register.ts"
import {
  authenticatedFromHostExecution,
  executeAct,
  executionStatus,
  openExecutionJournal,
  type AuthenticatedActHost,
  type ExecutionClaimContext,
  type ExecutionJournal,
  type HostExecutionGrant,
  type HostExecutionMeasurement,
} from "../src/execution.ts"
import { makeHarness } from "./support/register-context.ts"
import { installed, manifest } from "./support/manifest.ts"

const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const
const OBJECT = { type: "object", additionalProperties: true } as const
const STATUS = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false } as const

const value = (change: (m: any) => void): Manifest => {
  const checked = checkManifest(manifest(change))
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
}

const pay = value((m) => {
  m.plugin.name = "pay"
  m.methods = {
    status: { class: "read", accounts: "none" },
    plan_spend: { class: "read", plans: true, accounts: "none" },
    commit_spend: { class: "send", commits: "plan_spend", accounts: "none", operations: ["pay.send"] },
  }
  m.sources = []
  m.actions = [
    {
      id: "pay.send",
      title: "Send paid message",
      description: "Send one paid message.",
      reversible: false,
      effects: ["spend"],
      preview: "plan_spend",
      commit: "commit_spend",
      input: { type: "object", properties: { text: { type: "string", title: "Text" } }, required: ["text"], additionalProperties: true },
      output: OBJECT,
    },
  ]
  delete m.accounts
})

const HASH = manifestHash(pay)
const PACKAGE = "@we-the-rebel-alliance/pay-plugin"
const CONSUMER = "build"
const ACCOUNT = "default"
const NOW = 1_800_000_000
const EXPIRY = 4_102_444_800_000

const toolContext = { sessionID: "s1", agent: "build", messageID: "msg_1", id: "call_1", signal: new AbortController().signal, progress: async () => {} }

interface PayState {
  ceiling: number | undefined
  policyVersion: string
  authorityExpiresAt: number
  previewCost: unknown
  previewRemoveCost: boolean
  usage: unknown
  commitCost: unknown
  nonJsonCommit: boolean
  resultKind: "normal" | "toJSONUsage" | "ownProtoUsage"
  measurePresent: boolean
  measureEnabled: boolean
  measureAvailable: boolean
  measureComplete: boolean
  measureCalls: readonly unknown[]
  measureUsage: unknown
  measureOverrides: Record<string, unknown> | undefined
}

async function makePayHarness(initial: Partial<PayState> = {}, options: { readonly journal?: ExecutionJournal } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const state: PayState = {
    ceiling: 1000,
    policyVersion: "policy:test:1",
    authorityExpiresAt: EXPIRY,
    previewCost: { usd_micros: 100 },
    previewRemoveCost: false,
    usage: { usd_micros: 0 },
    commitCost: undefined,
    nonJsonCommit: false,
    resultKind: "normal",
    measurePresent: true,
    measureEnabled: true,
    measureAvailable: true,
    measureComplete: true,
    measureCalls: [{ id: "call-1", complete: true, usage: { usd_micros: 100 } }],
    measureUsage: { usd_micros: 100 },
    measureOverrides: undefined,
    ...initial,
  }
  const runs = { preview: 0, dispatch: 0 }
  const h = makeHarness({
    options: { access: "all" },
    ...(options.journal === undefined ? {} : { journal: options.journal }),
    authorize: (request): HostExecutionGrant => {
      const grant = {
        operationId: "op:pay-register-test",
        package: request.package,
        principal: { actor: { kind: "person" as const, id: "person:test" } },
        credential: `credential:${request.account}`,
        policyVersion: state.policyVersion,
        authority: { access: "all", grantRev: 1 },
        authorityExpiresAt: state.authorityExpiresAt,
        targets: { package: request.package, plugin: request.plugin, account: request.account, resource: request.action ?? "plugin" },
      }
      return state.ceiling === undefined ? grant : { ...grant, maxCostUsdMicros: state.ceiling }
    },
    ...(state.measurePresent
      ? {
          measure: async (request: Parameters<NonNullable<import("../src/execution.ts").HostExecutionProvider["measure"]>>[0]) => {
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
          measurementAvailable: async () => state.measureAvailable,
        }
      : {}),
  })
  const handlers: HandlerTable = {
    status: { description: "Read status.", input: EMPTY, output: STATUS, run: async () => ({ ok: true }) },
    plan_spend: {
      description: "Preview a paid send.",
      input: OBJECT,
      output: OBJECT,
      run: async () => {
        runs.preview += 1
        const answer: Record<string, unknown> = { method: "commit_spend", output: { saved: true }, changes: ["Sends one paid message"], trust: "untrusted" }
        if (!state.previewRemoveCost) answer["cost"] = state.previewCost
        return answer
      },
    },
    commit_spend: {
      description: "Send a paid message.",
      input: EMPTY,
      output: OBJECT,
      run: async () => {
        runs.dispatch += 1
        if (state.nonJsonCommit) return { output: { saved: true, bad: 1n }, trust: "untrusted" }
        if (state.resultKind === "toJSONUsage") {
          return {
            toJSON() {
              return { output: { saved: true }, trust: "untrusted", usage: { usd_micros: 0 } }
            },
          }
        }
        if (state.resultKind === "ownProtoUsage") {
          return JSON.parse('{"output":{"saved":true},"trust":"untrusted","usage":{"usd_micros":0},"__proto__":{"usage":{"usd_micros":0},"polluted":true}}')
        }
        const answer: Record<string, unknown> = { output: { saved: true }, trust: "untrusted" }
        if (state.usage !== undefined) answer["usage"] = state.usage
        if (state.commitCost !== undefined) answer["cost"] = state.commitCost
        return answer
      },
    },
  }
  await h.register(pay, handlers, {
    grant: { keys: { keys: { host_test: publicKey } }, audience: PACKAGE, now: () => NOW },
  })
  return { h, state, runs, publicKey, privateKey }
}

function payContext(overrides: Record<string, unknown> = {}): ExecutionClaimContext {
  return {
    package: PACKAGE,
    plugin: "pay",
    manifest: HASH,
    action: "pay.send",
    capability: "pay.commit_spend",
    previewMethod: "plan_spend",
    commitMethod: "commit_spend",
    consumer: CONSUMER,
    account: ACCOUNT,
    principal: { actor: { kind: "person", id: "person:test" } },
    credential: `credential:${ACCOUNT}`,
    policyVersion: "policy:test:1",
    authority: { access: "all", grantRev: 1 },
    targets: { package: PACKAGE, plugin: "pay", account: ACCOUNT, resource: "pay.send" },
    effects: ["spend"],
    maxCostUsdMicros: 1000,
    authorityExpiresAt: EXPIRY,
    ...overrides,
  } as ExecutionClaimContext
}

async function rejectedError(action: Promise<unknown>): Promise<Error> {
  const error = await action.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  assert.ok(error instanceof Error, "the call must be refused")
  return error
}

describe("the register door enforces spending costs with authenticated host context", () => {
  test("missing ceiling refuses before the handler; missing or over-ceiling preview bounds create no plan", async () => {
    const missingMeasure = await makePayHarness({ measurePresent: false })
    const noMeasurement = await rejectedError(missingMeasure.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext))
    assert.match(noMeasurement.message, /UNAVAILABLE: .*trusted host measurement capability/)
    assert.equal(missingMeasure.runs.preview, 0, "missing trusted measurement refuses before the preview handler")

    const missing = await makePayHarness({ ceiling: undefined })
    const refused = await rejectedError(missing.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext))
    assert.match(refused.message, /UNAVAILABLE: .*host cost ceiling is unknown/)
    assert.equal(missing.runs.preview, 0, "missing ceiling refuses before the preview handler")

    const run = await makePayHarness()
    run.state.ceiling = undefined
    const noCeiling = await rejectedError(run.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi", maxCostUsdMicros: 999_999 }, toolContext))
    assert.match(noCeiling.message, /UNAVAILABLE: .*host cost ceiling is unknown/)
    assert.equal(run.runs.preview, 0, "caller input cannot supply the host ceiling")

    run.state.ceiling = 1000
    for (const [name, previewCost, remove, code] of [
      ["missing bound", undefined, true, "UNAVAILABLE"],
      ["source class bound", { class: "free" }, false, "SCHEMA_VIOLATION"],
      ["unit quota bound", { units: [{ per: "query", count: 1 }] }, false, "SCHEMA_VIOLATION"],
      ["over ceiling", { usd_micros: 1001 }, false, "BUDGET_EXCEEDED"],
      ["fractional usd", { usd: 0.0000001 }, false, "SCHEMA_VIOLATION"],
    ] as const) {
      run.state.previewCost = previewCost
      run.state.previewRemoveCost = remove
      const failed = await rejectedError(run.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext))
      assert.match(failed.message, new RegExp(`${code}: `), name)
    }
  })

  test("hosted spend with an unknown unit price still refuses UNAVAILABLE and malformed shapes refuse SCHEMA_VIOLATION", async () => {
    for (const [name, previewCost, code] of [
      ["valid unknown", { kind: "unknown", unit: "credits" }, "UNAVAILABLE"],
      ["missing unit", { kind: "unknown" }, "SCHEMA_VIOLATION"],
      ["negative limit", { kind: "unknown", unit: "credits", limit: -1 }, "SCHEMA_VIOLATION"],
      ["usd_micros mixed in", { kind: "unknown", unit: "credits", usd_micros: 0 }, "SCHEMA_VIOLATION"],
    ] as const) {
      const run = await makePayHarness({ previewCost })
      const failed = await rejectedError(run.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext))
      assert.match(failed.message, new RegExp(`${code}: `), name)
      const raw = new DatabaseSync(run.h.journal.path, { readOnly: true })
      try {
        const row = raw.prepare("SELECT COUNT(*) AS count FROM executions").get() as { readonly count: number }
        assert.equal(row.count, 0, `${name}: no plan is recorded`)
      } finally {
        raw.close()
      }
    }
  })

  test("unhosted spend preview, commit and complete accept an unknown unit price and pass cost summary to permission metadata", async () => {
    const h = makeHarness({ hostExecution: null, authenticateInvocation: null, options: { access: "ask-changes" } })
    let previews = 0
    let dispatches = 0
    const cost = { kind: "unknown", unit: "credits", limit: 10, estimate: 2 }
    const handlers: HandlerTable = {
      status: { description: "Read status.", input: EMPTY, output: STATUS, run: async () => ({ ok: true }) },
      plan_spend: {
        description: "Preview a paid send.",
        input: OBJECT,
        output: OBJECT,
        run: async () => {
          previews += 1
          return { method: "commit_spend", output: { saved: true }, changes: ["Sends one paid message"], cost, trust: "untrusted" }
        },
      },
      commit_spend: {
        description: "Send a paid message.",
        input: EMPTY,
        output: OBJECT,
        run: async () => {
          dispatches += 1
          return { output: { saved: true }, trust: "untrusted" }
        },
      },
    }
    await h.register(pay, handlers, { execution: { journal: h.journal } })
    const previewed = await h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext)
    const planId = (previewed.output as { planId: string }).planId
    assert.equal(typeof planId, "string")
    const committed = await h.tools.get("pay_commit_spend")!.tool.execute({ planId }, toolContext)
    assert.equal(dispatches, 1)
    assert.equal(previews, 1)
    const asserted = h.assertions.at(-1)!
    assert.equal(asserted.metadata?.required, true, "the spend question stays forced")
    assert.equal(asserted.save, undefined, "the spend question never offers a saved answer")
    const input = asserted.metadata?.input as Record<string, unknown>
    assert.equal(typeof input["cost"], "string")
    assert.match(String(input["cost"]), /price unknown/i)
    assert.match(String(input["cost"]), /credits/)
    assert.match(String(input["cost"]), /limit 10/)
    assert.match(String(input["cost"]), /estimate 2/)
    const status = h.journal.status(planId, {
      package: "pay",
      plugin: "pay",
      manifest: HASH,
      action: "pay.send",
      capability: "pay.commit_spend",
      previewMethod: "plan_spend",
      commitMethod: "commit_spend",
      consumer: "build",
      account: ACCOUNT,
      principal: null,
      effects: ["spend"],
    })
    assert.equal(status.ok, true, status.ok ? "" : status.message)
    if (status.ok) {
      assert.equal(status.status.state, "succeeded")
      assert.equal(status.status.authoritySource, "plugin-local")
    }
    const replay = await h.tools.get("pay_commit_spend")!.tool.execute({ planId }, toolContext)
    assert.equal(dispatches, 1, "a completed plan replays without dispatching again")
    assert.deepEqual(replay.output, committed.output)
  })

  test("commit requires trusted complete host measurement within both bounds; failure is uncertain with no retry and replay never dispatches", async () => {
    const unavailable = await makePayHarness({ measureAvailable: false })
    const unavailablePreview = await unavailable.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext)
    const unavailableId = (unavailablePreview.output as { planId: string }).planId
    const unavailableFailed = await rejectedError(unavailable.h.tools.get("pay_commit_spend")!.tool.execute({ planId: unavailableId }, toolContext))
    assert.match(unavailableFailed.message, /UNAVAILABLE: .*trusted host measurement.*unavailable before dispatch/)
    assert.equal(unavailable.runs.dispatch, 0, "unavailable host measurement refuses before the handler")
    const unavailableStatus = unavailable.h.journal.status(unavailableId, payContext())
    assert.ok(unavailableStatus.ok && unavailableStatus.status.state === "failed")

    for (const [name, overrides, code] of [
      ["measure unavailable after dispatch", { measureEnabled: false }, "UNAVAILABLE"],
      ["incomplete measurement flag", { measureComplete: false }, "UNAVAILABLE"],
      ["incomplete call", { measureCalls: [{ id: "call-1", complete: false, usage: { usd_micros: 100 } }] }, "UNAVAILABLE"],
      ["ambiguous sum", { measureCalls: [{ id: "call-1", complete: true, usage: { usd_micros: 40 } }, { id: "call-2", complete: true, usage: { usd_micros: 60 } }], measureUsage: { usd_micros: 101 } }, "SCHEMA_VIOLATION"],
      ["duplicate call ids", { measureCalls: [{ id: "call-1", complete: true, usage: { usd_micros: 50 } }, { id: "call-1", complete: true, usage: { usd_micros: 50 } }] }, "SCHEMA_VIOLATION"],
      ["stale plan binding", { measureOverrides: { planDigest: `sha256:${"9".repeat(64)}` } }, "UNAVAILABLE"],
      ["mismatched approved bound", { measureOverrides: { approvedCostMicros: 99 } }, "UNAVAILABLE"],
      ["measured over bound despite handler zero", { measureCalls: [{ id: "call-1", complete: true, usage: { usd_micros: 101 } }], measureUsage: { usd_micros: 101 } }, "BUDGET_EXCEEDED"],
      ["non-monetary measurement", { measureCalls: [{ id: "call-1", complete: true, usage: { units: [{ per: "query", count: 1 }] } }], measureUsage: { units: [{ per: "query", count: 1 }] } }, "SCHEMA_VIOLATION"],
    ] as const) {
      const run = await makePayHarness({ usage: { usd_micros: 0 }, ...overrides })
      const previewed = await run.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext)
      const id = (previewed.output as { planId: string }).planId
      const failed = await rejectedError(run.h.tools.get("pay_commit_spend")!.tool.execute({ planId: id }, toolContext))
      assert.match(failed.message, new RegExp(`${code}: `), name)
      assert.equal(run.runs.dispatch, 1, `${name}: one dispatch`)
      const status = run.h.journal.status(id, payContext())
      assert.ok(status.ok, name)
      if (status.ok) {
        assert.equal(status.status.state, "uncertain", name)
        assert.equal(status.status.result, undefined, name)
      }
      const retry = await rejectedError(run.h.tools.get("pay_commit_spend")!.tool.execute({ planId: id }, toolContext))
      assert.match(retry.message, /PLAN_USED/, name)
      assert.equal(run.runs.dispatch, 1, `${name}: no automatic retry`)
    }

    const run = await makePayHarness({
      measureCalls: [
        { id: "call-1", complete: true, usage: { usd_micros: 40 } },
        { id: "call-2", complete: true, usage: { usd_micros: 60 } },
      ],
      measureUsage: { usd_micros: 100 },
    })
    const previewed = await run.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext)
    const planId = (previewed.output as { planId: string }).planId
    const committed = await run.h.tools.get("pay_commit_spend")!.tool.execute({ planId }, toolContext)
    assert.equal(Object.hasOwn(committed.output as object, "usage"), false, "the public output never forwards handler-reported usage")
    assert.equal(run.runs.dispatch, 1)
    const status = run.h.journal.status(planId, payContext())
    assert.ok(status.ok && status.status.state === "succeeded")
    if (status.ok) assert.equal(Object.hasOwn(status.status.result as object, "usage"), false)
    const replay = await run.h.tools.get("pay_commit_spend")!.tool.execute({ planId }, toolContext)
    assert.deepEqual(replay.output, committed.output)
    assert.equal(Object.hasOwn(replay.output as object, "usage"), false)
    assert.equal(run.runs.dispatch, 1, "replay dispatches no second time")

    const nonJson = await makePayHarness({ nonJsonCommit: true })
    const nonJsonPreview = await nonJson.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext)
    const nonJsonId = (nonJsonPreview.output as { planId: string }).planId
    const nonJsonFailed = await rejectedError(nonJson.h.tools.get("pay_commit_spend")!.tool.execute({ planId: nonJsonId }, toolContext))
    assert.match(nonJsonFailed.message, /SCHEMA_VIOLATION: /)
    assert.equal(nonJson.runs.dispatch, 1)
    const nonJsonStatus = nonJson.h.journal.status(nonJsonId, payContext())
    assert.ok(nonJsonStatus.ok && nonJsonStatus.status.state === "uncertain", "a dispatched non-JSON completion is durable uncertain")
    if (nonJsonStatus.ok) assert.equal(nonJsonStatus.status.result, undefined)
    const nonJsonRetry = await rejectedError(nonJson.h.tools.get("pay_commit_spend")!.tool.execute({ planId: nonJsonId }, toolContext))
    assert.match(nonJsonRetry.message, /PLAN_USED/)
    assert.equal(nonJson.runs.dispatch, 1, "uncertain non-JSON completion is never retried")
  })

  test("changed ceiling, policy or expiry refuses before the handler and requires a new preview", async () => {
    const run = await makePayHarness()
    const previewed = await run.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext)
    const planId = (previewed.output as { planId: string }).planId
    for (const [name, change, reset] of [
      ["changed ceiling", () => (run.state.ceiling = 2000), () => (run.state.ceiling = 1000)],
      ["unknown ceiling", () => (run.state.ceiling = undefined), () => (run.state.ceiling = 1000)],
      ["changed policy", () => (run.state.policyVersion = "policy:2"), () => (run.state.policyVersion = "policy:test:1")],
      ["changed expiry", () => (run.state.authorityExpiresAt = EXPIRY + 1000), () => (run.state.authorityExpiresAt = EXPIRY)],
    ] as const) {
      change()
      const failed = await rejectedError(run.h.tools.get("pay_commit_spend")!.tool.execute({ planId }, toolContext))
      assert.match(failed.message, name === "unknown ceiling" ? /UNAVAILABLE: / : /PLAN_INVALID: /, name)
      assert.equal(run.runs.dispatch, 0, `${name}: no dispatch`)
      reset()
    }
    const committed = await run.h.tools.get("pay_commit_spend")!.tool.execute({ planId }, toolContext)
    assert.equal(Object.hasOwn(committed.output as object, "usage"), false)
    assert.equal(run.runs.dispatch, 1)
  })

  test("joined adapter and register paths use host measurement, strip handler usage on commit and replay, and never re-dispatch", async () => {
    const run = await makePayHarness({ usage: { usd_micros: 0 } })
    const provider = run.h.hostExecution
    assert.ok(provider, "the harness installs a shared host execution provider")
    if (!provider) return
    const payInstalled = { ...installed(pay), package: PACKAGE }
    let sessions = 0
    const adapterHost: AuthenticatedActHost = {
      ...(provider.measure === undefined ? {} : { measure: provider.measure.bind(provider) }),
      ...(provider.measurementAvailable === undefined ? {} : { measurementAvailable: provider.measurementAvailable.bind(provider) }),
      async openSession() {
        const sessionID = `adapter_${++sessions}`
        run.h.sessions.set(sessionID, { agent: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] })
        return { sessionID, close: async () => void run.h.sessions.delete(sessionID) }
      },
      async status() {
        return { name: "pay", accounts: [{ alias: ACCOUNT }] }
      },
      async authenticate(request) {
        const account = request.account ?? ACCOUNT
        const consumer = request.consumer ?? CONSUMER
        const grant = await provider.authorize({
          phase: request.phase,
          package: PACKAGE,
          plugin: "pay",
          manifest: HASH,
          method: request.method,
          ...(request.action === undefined ? {} : { action: request.action }),
          account,
          consumer,
          sessionID: request.sessionID ?? "s1",
          agent: "build",
          messageID: "msg_rpc",
          door: "rpc",
          input: request.input,
          ...(request.planId === undefined ? {} : { planId: request.planId }),
        })
        if (grant === undefined) return undefined
        return authenticatedFromHostExecution(grant, { installed: payInstalled, action: request.action ?? "pay.send", consumer, account })
      },
      async call(call) {
        return run.h.rpc.call("pay", call.method, {
          sessionID: call.sessionID,
          input: call.input,
          ...(call.grant === undefined ? {} : { grant: call.grant }),
          ...(call.consumer === undefined ? {} : { consumer: call.consumer }),
        })
      },
    }
    const grants = { keys: { keys: { host_test: run.publicKey } }, audience: PACKAGE, now: () => NOW }
    const actGrant = { consumer: CONSUMER, action: "pay.send", account: ACCOUNT, manifestHash: HASH }
    const preview = await executeAct(adapterHost, {
      installed: payInstalled,
      action: "pay.send",
      grant: actGrant,
      consumer: CONSUMER,
      phase: "preview",
      input: { text: "hi" },
      journal: run.h.journal,
      grants,
    })
    assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
    if (!preview.ok || preview.phase !== "preview") return
    const planId = preview.preview.planId
    assert.equal(run.runs.preview, 1)
    assert.equal(run.h.journal.planOwner(planId), "door", "the register door remains the shared plan owner")
    const token = (jti: string) =>
      signGrant({
        key: run.privateKey,
        kid: "host_test",
        audience: PACKAGE,
        consumer: CONSUMER,
        capability: "pay.commit_spend",
        account: ACCOUNT,
        act: "pay.send",
        manifest: HASH,
        input: { planId },
        iat: NOW,
        exp: NOW + 60,
        jti,
        cfm: true,
      })
    const committed = await executeAct(adapterHost, {
      installed: payInstalled,
      action: "pay.send",
      grant: actGrant,
      consumer: CONSUMER,
      phase: "commit",
      planId,
      grantToken: token("g-joined-1"),
      journal: run.h.journal,
      grants,
    })
    assert.equal(committed.ok, true, committed.ok ? "" : committed.failure.message)
    if (committed.ok && committed.phase === "commit") {
      assert.equal(Object.hasOwn(committed.result, "usage"), false, "joined adapter result never forwards handler-reported usage")
    }
    assert.equal(run.runs.dispatch, 1)
    const replay = await executeAct(adapterHost, {
      installed: payInstalled,
      action: "pay.send",
      grant: actGrant,
      consumer: CONSUMER,
      phase: "commit",
      planId,
      grantToken: token("g-joined-2"),
      journal: run.h.journal,
      grants,
    })
    assert.equal(replay.ok, true, replay.ok ? "" : replay.failure.message)
    if (replay.ok && replay.phase === "commit") {
      assert.equal(Object.hasOwn(replay.result, "usage"), false, "joined replay never forwards handler-reported usage")
    }
    assert.equal(run.runs.dispatch, 1, "joined replay dispatches no second handler")
    const status = await executionStatus(adapterHost, { journal: run.h.journal, installed: payInstalled, action: "pay.send", planId, consumer: CONSUMER })
    assert.ok(status.ok && status.status.state === "succeeded")
    if (status.ok) assert.equal(Object.hasOwn(status.status.result as object, "usage"), false)
  })

  test("post-claim preflight, beginDispatch and fail errors are fenced and surfaced deterministically", async () => {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-pay-register-edges-"))
    const real = openExecutionJournal({ path: join(directory, "pay.sqlite") })
    let throwPreflight = false
    let throwBegin = false
    let throwFail = false
    const proxy: ExecutionJournal = {
      ...real,
      measurementRequest(claim, phase) {
        if (throwPreflight && phase === "preflight") throw new Error("preflight boom")
        return real.measurementRequest(claim, phase)
      },
      beginDispatch(claim, options) {
        if (throwBegin) throw new Error("begin boom")
        return real.beginDispatch(claim, options)
      },
      fail(claim, error, options) {
        if (throwFail) throw new Error("fail boom")
        return real.fail(claim, error, options)
      },
    }
    try {
      const run = await makePayHarness({}, { journal: proxy })
      const previewed = await run.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext)
      const preflightId = (previewed.output as { planId: string }).planId
      throwPreflight = true
      const preflightFailed = await rejectedError(run.h.tools.get("pay_commit_spend")!.tool.execute({ planId: preflightId }, toolContext))
      throwPreflight = false
      assert.match(preflightFailed.message, /UNAVAILABLE: .*dispatch could not begin/)
      assert.equal(run.runs.dispatch, 0)
      const preflightStatus = real.status(preflightId, payContext())
      assert.ok(preflightStatus.ok && preflightStatus.status.state === "failed", "preflight throw after claim records non-dispatch failure")

      const secondPreview = await run.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext)
      const beginId = (secondPreview.output as { planId: string }).planId
      throwBegin = true
      const beginFailed = await rejectedError(run.h.tools.get("pay_commit_spend")!.tool.execute({ planId: beginId }, toolContext))
      throwBegin = false
      assert.match(beginFailed.message, /UNAVAILABLE: .*dispatch could not begin/)
      assert.equal(run.runs.dispatch, 0)
      const beginStatus = real.status(beginId, payContext())
      assert.ok(beginStatus.ok && beginStatus.status.state === "failed", "beginDispatch throw after claim records non-dispatch failure")

      run.state.measureEnabled = false
      const thirdPreview = await run.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext)
      const failId = (thirdPreview.output as { planId: string }).planId
      throwFail = true
      const failFailed = await rejectedError(run.h.tools.get("pay_commit_spend")!.tool.execute({ planId: failId }, toolContext))
      throwFail = false
      assert.match(failFailed.message, /UNAVAILABLE: .*could not be persisted/)
      assert.equal(run.runs.dispatch, 1)
      const failStatus = real.status(failId, payContext())
      assert.ok(failStatus.ok && failStatus.status.state === "uncertain", "completion persisted uncertain before the guarded fail threw")
    } finally {
      real.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("toJSON, own __proto__ and legacy handler usage are absent from public, stored and replay output", async () => {
    for (const [name, kind] of [
      ["toJSON", "toJSONUsage"],
      ["own __proto__", "ownProtoUsage"],
    ] as const) {
      const run = await makePayHarness({ resultKind: kind })
      const previewed = await run.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext)
      const planId = (previewed.output as { planId: string }).planId
      const committed = await run.h.tools.get("pay_commit_spend")!.tool.execute({ planId }, toolContext)
      const output = committed.output as Record<string, unknown>
      assert.equal(Object.hasOwn(output, "usage"), false, `${name}: no top-level usage in public output`)
      assert.equal(output["usage"], undefined, `${name}: usage is not inherited either`)
      assert.equal(Object.getPrototypeOf(output), Object.prototype, `${name}: output prototype is not mutated`)
      assert.equal(({} as { polluted?: unknown }).polluted, undefined, `${name}: no prototype pollution`)
      const status = run.h.journal.status(planId, payContext())
      assert.ok(status.ok && status.status.state === "succeeded")
      if (status.ok) assert.equal(Object.hasOwn(status.status.result as object, "usage"), false, `${name}: no stored usage`)
      const replay = await run.h.tools.get("pay_commit_spend")!.tool.execute({ planId }, toolContext)
      assert.equal(Object.hasOwn(replay.output as object, "usage"), false, `${name}: no replay usage`)
      assert.equal(run.runs.dispatch, 1)
    }

    const run = await makePayHarness()
    const previewed = await run.h.tools.get("pay_plan_spend")!.tool.execute({ text: "hi" }, toolContext)
    const planId = (previewed.output as { planId: string }).planId
    await run.h.tools.get("pay_commit_spend")!.tool.execute({ planId }, toolContext)
    const legacyJson = '{"output":{"saved":true},"trust":"untrusted","usage":{"usd_micros":0}}'
    const raw = new DatabaseSync(run.h.journal.path)
    raw.exec("PRAGMA busy_timeout = 5000")
    raw.prepare("UPDATE executions SET result_json = ?, result_bytes = ? WHERE plan_id = ?").run(legacyJson, Buffer.byteLength(legacyJson), planId)
    raw.close()
    const status = run.h.journal.status(planId, payContext())
    assert.ok(status.ok && status.status.state === "succeeded")
    if (status.ok) assert.deepEqual(status.status.result, { output: { saved: true }, trust: "untrusted" })
    const replay = await run.h.tools.get("pay_commit_spend")!.tool.execute({ planId }, toolContext)
    assert.deepEqual(replay.output, { output: { saved: true }, trust: "untrusted" })
    assert.equal(Object.hasOwn(replay.output as object, "usage"), false)
    assert.equal(run.runs.dispatch, 1)
  })

  test("a direct grant-bearing call to a spending method linked to an action refuses before the handler", async () => {
    const run = await makePayHarness()
    const token = signGrant({
      key: run.privateKey,
      kid: "host_test",
      audience: PACKAGE,
      consumer: CONSUMER,
      capability: "pay.plan_spend",
      account: ACCOUNT,
      act: "pay.plan_spend",
      manifest: HASH,
      input: {},
      iat: NOW,
      exp: NOW + 60,
      jti: "g-direct-preview",
      cfm: true,
    })
    const failed = await rejectedError(run.h.rpc.call("pay", "plan_spend", { sessionID: "s1", input: {}, grant: token, consumer: CONSUMER }))
    assert.match(failed.message, /PERMISSION_DENIED: .*spending action.*cannot be dispatched directly/)
    assert.equal(run.runs.preview, 0, "the spending method handler never ran")
  })
})
