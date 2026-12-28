import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { readFileSync } from "node:fs"
import { checkManifest } from "../src/manifest.ts"
import type { HostRun } from "../src/internal/host/index.ts"
import { accountFindings, grantAliasFindings, replayFindings, rpcFindings } from "../src/internal/conformance/host.ts"
import { isOk, type UnprovenCheck } from "../src/internal/conformance/report.ts"
import { askEffectFindings } from "../src/internal/conformance/synthetic-checks.ts"

const MANIFEST = (() => {
  const pkg = JSON.parse(readFileSync(new URL("./fixtures/fixture-plugin/package.json", import.meta.url), "utf8")) as { capabilities: Record<string, unknown> }
  const raw = structuredClone(pkg.capabilities) as { methods: Record<string, Record<string, unknown>> }
  raw.methods["peek"] = { class: "read", effect: "ask", accounts: "optional", description: "Sensitive read.", input: { type: "object", properties: {} } }
  const parsed = checkManifest(raw)
  assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.problems.join("\n"))
  return parsed.ok ? parsed.value : (() => { throw new Error("unreachable") })()
})()

function stubRun(handlers: {
  readonly call?: HostRun["call"]
  readonly invokeTool?: HostRun["invokeTool"]
  readonly promptedAsks?: HostRun["promptedAsks"]
}): HostRun {
  return {
    rpc: { id: "fixture", methods: Object.keys(MANIFEST.methods), events: [] },
    tools: [],
    calls: [],
    promptedAsks: handlers.promptedAsks ?? [],
    providerRefusals: [],
    async session() {
      return "ses_stub"
    },
    async assert() {
      return { ok: true }
    },
    call: handlers.call ?? (async () => ({ ok: false, code: "PERMISSION_DENIED", message: "denied" })),
    invokeTool: handlers.invokeTool ?? (async () => ({ ok: false, code: "PERMISSION_DENIED", message: "denied" })),
    async close() {},
  } as unknown as HostRun
}

describe("unproven CLI probes versus hard errors", () => {
  for (const code of ["UNAVAILABLE", "INPUT_INVALID", "OPTIONS_INVALID", "rpc.invalid_input", "NEEDS_SIGN_IN"] as const) {
    test(`without a fixture, ${code} produces warnings and unproven entries (ok: true); with a fixture, it is an error`, async () => {
      const run = stubRun({
        call: async (method, input) => {
          if (method === "events_list") {
            const rec = input as { account?: string }
            if (rec.account === undefined) return { ok: false, code: "ACCOUNT_REQUIRED", message: "account required" }
            if (rec.account === "nobodyhere") return { ok: false, code: "ACCOUNT_UNKNOWN", message: "unknown" }
          }
          return { ok: false, code, message: `simulated ${code}` }
        },
        invokeTool: async () => ({ ok: false, code, message: `simulated ${code}` }),
      })

      const unprovenNoFix: UnprovenCheck[] = []
      const replayNoFix = await replayFindings(MANIFEST, run, {}, ["work", "personal"], false, unprovenNoFix)
      const rpcNoFix = await rpcFindings(MANIFEST, run, {}, ["work", "personal"], false, unprovenNoFix)
      const askNoFix = await askEffectFindings(MANIFEST, run, { peek: {} }, ["work", "personal"], { hasFixture: false, unproven: unprovenNoFix })
      const acctNoFix = await accountFindings(MANIFEST, run, ["work", "personal"], {}, "events_list", undefined, false, unprovenNoFix)
      const allNoFix = [...replayNoFix, ...rpcNoFix, ...askNoFix.findings, ...acctNoFix]
      assert.equal(isOk(allNoFix), true, JSON.stringify(allNoFix))
      assert.ok(allNoFix.every((f) => f.level === "warning"), JSON.stringify(allNoFix))
      for (const id of ["T1.replay-safe", "T1.rpc-confirmation", "T1.ask-effects", "T1.accounts"]) {
        assert.ok(unprovenNoFix.some((u) => u.id === id), `missing unproven ${id}: ${JSON.stringify(unprovenNoFix)}`)
      }

      const unprovenWithFix: UnprovenCheck[] = []
      const replayWithFix = await replayFindings(MANIFEST, run, {}, ["work", "personal"], true, unprovenWithFix)
      const rpcWithFix = await rpcFindings(MANIFEST, run, {}, ["work", "personal"], true, unprovenWithFix)
      const askWithFix = await askEffectFindings(MANIFEST, run, { peek: {} }, ["work", "personal"], { hasFixture: true, unproven: unprovenWithFix })
      const acctWithFix = await accountFindings(MANIFEST, run, ["work", "personal"], {}, "events_list", undefined, true, unprovenWithFix)
      for (const group of [replayWithFix, rpcWithFix, askWithFix.findings, acctWithFix]) {
        assert.equal(isOk(group), false, `fixture mode must fail on ${code}: ${JSON.stringify(group)}`)
      }
      assert.deepEqual(unprovenWithFix, [])
    })
  }

  test("without a fixture, wrong answers remain hard errors", async () => {
    const unproven: UnprovenCheck[] = []
    let replayCount = 0
    const badReplayRun = stubRun({
      invokeTool: async (action) => {
        if (action === "fixture.plan_send") return { ok: true, output: { planId: "plan_1", method: "send_message" } }
        replayCount += 1
        return { ok: true, output: { seq: replayCount } }
      },
    })
    const replayErrors = await replayFindings(MANIFEST, badReplayRun, {}, ["work"], false, unproven)
    assert.equal(isOk(replayErrors), false, JSON.stringify(replayErrors))
    assert.ok(replayErrors.some((f) => f.id === "T1.replay-safe" && f.level === "error" && /different answer/.test(f.message)))

    const missingPlanIdRun = stubRun({
      call: async () => ({ ok: true, output: { method: "send_message" } }),
    })
    const planIdErrors = await rpcFindings(MANIFEST, missingPlanIdRun, {}, ["work"], false, unproven)
    assert.equal(isOk(planIdErrors), false, JSON.stringify(planIdErrors))
    assert.ok(planIdErrors.some((f) => f.id === "T1.rpc-confirmation" && f.level === "error"))

    const unconfiguredPlanUnproven: UnprovenCheck[] = []
    const unconfiguredPlanRun = stubRun({
      call: async () => ({ ok: false, code: "PERMISSION_DENIED", message: 'The account "work" has access read, so the plugin makes no change on it.' }),
      invokeTool: async () => ({ ok: false, code: "PERMISSION_DENIED", message: "plan_export: no write roots are configured for local downloads." }),
    })
    assert.equal(isOk(await replayFindings(MANIFEST, unconfiguredPlanRun, {}, ["work"], false, unconfiguredPlanUnproven)), true)
    assert.equal(isOk(await rpcFindings(MANIFEST, unconfiguredPlanRun, {}, ["work"], false, unconfiguredPlanUnproven)), true)
    assert.ok(unconfiguredPlanUnproven.some((u) => u.id === "T1.replay-safe"))
    assert.ok(unconfiguredPlanUnproven.some((u) => u.id === "T1.rpc-confirmation"))
    assert.equal(isOk(await rpcFindings(MANIFEST, unconfiguredPlanRun, {}, ["work"], true, [])), false)
    const arbitraryDeniedRun = stubRun({
      call: async () => ({ ok: false, code: "PERMISSION_DENIED", message: "unexpected refusal" }),
    })
    assert.equal(isOk(await rpcFindings(MANIFEST, arbitraryDeniedRun, {}, ["work"], false, [])), false)

    const directRaw = JSON.parse(readFileSync(new URL("./fixtures/fixture-plugin/package.json", import.meta.url), "utf8")) as { capabilities: Record<string, unknown> }
    const directCap = structuredClone(directRaw.capabilities) as { methods: Record<string, Record<string, unknown>> }
    directCap.methods["direct_write"] = { class: "write", effect: "ask", accounts: "optional", description: "Direct write.", input: { type: "object", properties: {} } }
    const directParsed = checkManifest(directCap)
    assert.equal(directParsed.ok, true, directParsed.ok ? "" : directParsed.problems.join("\n"))
    if (directParsed.ok) {
      const directBadRefusal = stubRun({
        invokeTool: async (action) => (action === "fixture.direct_write" ? { ok: true, output: { ok: true } } : { ok: false, code: "PERMISSION_DENIED", message: "denied" }),
        call: async (method) => (method === "direct_write" ? { ok: false, code: "UNAVAILABLE", message: "not permission denied" } : { ok: false, code: "PERMISSION_DENIED", message: "denied" }),
      })
      const directErrors = await rpcFindings(directParsed.value, directBadRefusal, {}, ["work"], false, [])
      assert.equal(isOk(directErrors), false, JSON.stringify(directErrors))
      assert.ok(directErrors.some((f) => f.id === "T1.rpc-confirmation" && f.level === "error" && /direct_write.*UNAVAILABLE/.test(f.message)))
    }

    const unconfirmedRpcRun = stubRun({
      call: async (method) => {
        if (method === "plan_send") return { ok: true, output: { planId: "plan_2", method: "send_message" } }
        if (method === "plan_write_note") return { ok: true, output: { planId: "plan_3", method: "write_note" } }
        if (method === "plan_delete_note") return { ok: true, output: { planId: "plan_4", method: "delete_note" } }
        if (method === "plan_share_note") return { ok: true, output: { planId: "plan_5", method: "share_note" } }
        return { ok: true, output: { sent: true } }
      },
    })
    const unconfirmedErrors = await rpcFindings(MANIFEST, unconfirmedRpcRun, {}, ["work"], false, unproven)
    assert.equal(isOk(unconfirmedErrors), false, JSON.stringify(unconfirmedErrors))
    assert.ok(unconfirmedErrors.some((f) => f.id === "T1.rpc-confirmation" && f.level === "error" && /ran with an allow rule/.test(f.message)))

    const leakedAccountRun = stubRun({
      call: async (method, input) => {
        const rec = input as { account?: string; cursor?: string }
        if (method === "events_list" && rec.account === undefined) return { ok: true, output: { items: [] } }
        if (method === "events_list" && rec.account === "nobodyhere") return { ok: false, code: "ACCOUNT_UNKNOWN", message: "unknown" }
        if (method === "events_list" && rec.cursor === "tok_work") return { ok: true, output: { items: ["leaked"] } }
        return { ok: true, output: { cursor: "tok_work", items: [] } }
      },
    })
    const accountErrors = await accountFindings(MANIFEST, leakedAccountRun, ["work", "personal"], {}, "events_list", { method: "events_list", account: "work", other: "personal" }, false, unproven)
    assert.equal(isOk(accountErrors), false, JSON.stringify(accountErrors))
    assert.ok(accountErrors.some((f) => f.id === "T1.accounts" && f.level === "error" && /ACCOUNT_REQUIRED/.test(f.message)))
    assert.ok(accountErrors.some((f) => f.id === "T1.accounts" && f.level === "error" && /CURSOR_INVALID/.test(f.message)))

    const bypassedAskRun = stubRun({
      call: async () => ({ ok: true, output: { secret: "read" } }),
      invokeTool: async () => ({ ok: true, output: { secret: "read" } }),
    })
    const askErrors = await askEffectFindings(MANIFEST, bypassedAskRun, { peek: {} }, ["work"], { hasFixture: false, unproven })
    assert.equal(isOk(askErrors.findings), false, JSON.stringify(askErrors.findings))
    assert.ok(askErrors.findings.some((f) => f.id === "T1.ask-effects" && f.level === "error" && /not PERMISSION_DENIED/.test(f.message)))
  })

  test("grantAliasFindings skips deny ops, prefers non-ask ops, warns on unproven own ask, and keeps cross-alias leaks as errors", async () => {
    const baseRaw = JSON.parse(readFileSync(new URL("./fixtures/fixture-plugin/package.json", import.meta.url), "utf8")) as { capabilities: Record<string, unknown> }
    const denyOnlyRaw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    denyOnlyRaw.sources = [{ ...denyOnlyRaw.sources[0]!, operations: ["blocked_op"] }]
    denyOnlyRaw.methods["mcp:blocked_op"] = { class: "write", accounts: "optional", operations: ["blocked_op"], effect: "deny" }
    const denyOnly = checkManifest(denyOnlyRaw)
    assert.equal(denyOnly.ok, true, denyOnly.ok ? "" : denyOnly.problems.join("\n"))
    if (!denyOnly.ok) return
    assert.deepEqual(await grantAliasFindings(denyOnly.value, stubRun({}), ["work", "personal"], false, []), [])

    const askRaw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    askRaw.sources = [{ ...askRaw.sources[0]!, operations: ["sensitive_read", "plain_read"] }]
    askRaw.methods["mcp:sensitive_read"] = { class: "read", accounts: "optional", operations: ["sensitive_read"], effect: "ask" }
    askRaw.methods["mcp:plain_read"] = { class: "read", accounts: "optional", operations: ["plain_read"] }
    const askPref = checkManifest(askRaw)
    assert.equal(askPref.ok, true, askPref.ok ? "" : askPref.problems.join("\n"))
    if (!askPref.ok) return
    const checkedActions: string[] = []
    const prefRun = {
      ...stubRun({}),
      async assert(input: { action: string }) {
        checkedActions.push(input.action)
        return input.action.includes("-work_") ? { ok: true } : { ok: false, code: "PERMISSION_DENIED", message: "denied" }
      },
    } as unknown as HostRun
    assert.deepEqual(await grantAliasFindings(askPref.value, prefRun, ["work", "personal"], false, []), [])
    assert.equal(checkedActions[0]?.endsWith("_plain_read"), true, `expected plain_read first, got ${checkedActions[0]}`)

    const askOnlyRaw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    askOnlyRaw.sources = [{ ...askOnlyRaw.sources[0]!, operations: ["sensitive_read"] }]
    askOnlyRaw.methods["mcp:sensitive_read"] = { class: "read", accounts: "optional", operations: ["sensitive_read"], effect: "ask" }
    const askOnly = checkManifest(askOnlyRaw)
    assert.equal(askOnly.ok, true, askOnly.ok ? "" : askOnly.problems.join("\n"))
    if (!askOnly.ok) return
    const unproven: UnprovenCheck[] = []
    const declinedOwnRun = {
      ...stubRun({}),
      async assert(input: { action: string }) {
        return input.action.includes("-work_")
          ? { ok: false, code: "PERMISSION_DENIED", message: "The synthetic conformance fixture denied this ask." }
          : { ok: false, code: "PERMISSION_DENIED", message: "denied" }
      },
    } as unknown as HostRun
    const warned = await grantAliasFindings(askOnly.value, declinedOwnRun, ["work", "personal"], false, unproven)
    assert.equal(isOk(warned), true, JSON.stringify(warned))
    assert.ok(unproven.some((u) => u.id === "T1.grant-alias"))
    const leakedRun = {
      ...stubRun({}),
      async assert() {
        return { ok: true }
      },
    } as unknown as HostRun
    const leaked = await grantAliasFindings(askOnly.value, leakedRun, ["work", "personal"], false, [])
    assert.equal(isOk(leaked), false, JSON.stringify(leaked))
  })

  test("grantAliasFindings falls back to mcp:* for deny and ask effects while keeping exact mcp:<op> precedence", async () => {
    const baseRaw = JSON.parse(readFileSync(new URL("./fixtures/fixture-plugin/package.json", import.meta.url), "utf8")) as { capabilities: Record<string, unknown> }

    // Wildcard deny skips an operation with no exact mcp:<op> row.
    const wildDenyRaw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    wildDenyRaw.sources = [{ ...wildDenyRaw.sources[0]!, operations: ["blocked_op"] }]
    wildDenyRaw.methods["mcp:*"] = { class: "write", accounts: "optional", effect: "deny" }
    const wildDeny = checkManifest(wildDenyRaw)
    assert.equal(wildDeny.ok, true, wildDeny.ok ? "" : wildDeny.problems.join("\n"))
    if (!wildDeny.ok) return
    assert.deepEqual(await grantAliasFindings(wildDeny.value, stubRun({}), ["work", "personal"], false, []), [])

    // Wildcard ask marks an operation without an exact row as ask, warning when unproven without a fixture.
    const wildAskRaw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    wildAskRaw.sources = [{ ...wildAskRaw.sources[0]!, operations: ["sensitive_read"] }]
    wildAskRaw.methods["mcp:*"] = { class: "read", accounts: "optional", effect: "ask" }
    const wildAsk = checkManifest(wildAskRaw)
    assert.equal(wildAsk.ok, true, wildAsk.ok ? "" : wildAsk.problems.join("\n"))
    if (!wildAsk.ok) return
    const unproven: UnprovenCheck[] = []
    const declinedOwnRun = {
      ...stubRun({}),
      async assert(input: { action: string }) {
        return input.action.includes("-work_")
          ? { ok: false, code: "PERMISSION_DENIED", message: "The synthetic conformance fixture denied this ask." }
          : { ok: false, code: "PERMISSION_DENIED", message: "denied" }
      },
    } as unknown as HostRun
    const warned = await grantAliasFindings(wildAsk.value, declinedOwnRun, ["work", "personal"], false, unproven)
    assert.equal(isOk(warned), true, JSON.stringify(warned))
    assert.ok(unproven.some((u) => u.id === "T1.grant-alias"))

    // Exact mcp:<op> overrides mcp:* deny.
    const overrideRaw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    overrideRaw.sources = [{ ...overrideRaw.sources[0]!, operations: ["allowed_op", "blocked_op"] }]
    overrideRaw.methods["mcp:*"] = { class: "write", accounts: "optional", effect: "deny" }
    overrideRaw.methods["mcp:allowed_op"] = { class: "read", accounts: "optional", operations: ["allowed_op"] }
    const override = checkManifest(overrideRaw)
    assert.equal(override.ok, true, override.ok ? "" : override.problems.join("\n"))
    if (!override.ok) return
    const checkedActions: string[] = []
    const overrideRun = {
      ...stubRun({}),
      async assert(input: { action: string }) {
        checkedActions.push(input.action)
        return input.action.includes("-work_") ? { ok: true } : { ok: false, code: "PERMISSION_DENIED", message: "denied" }
      },
    } as unknown as HostRun
    assert.deepEqual(await grantAliasFindings(override.value, overrideRun, ["work", "personal"], false, []), [])
    assert.equal(checkedActions[0]?.endsWith("_allowed_op"), true, `expected allowed_op first, got ${checkedActions[0]}`)
  })

  test("grantAliasFindings treats metered/billed source ops and spend-action commit ops as asks (affinity-plugin #83 shape)", async () => {
    const baseRaw = JSON.parse(readFileSync(new URL("./fixtures/fixture-plugin/package.json", import.meta.url), "utf8")) as { capabilities: { plugin: Record<string, unknown>; sources: Array<Record<string, unknown>>; actions: Array<Record<string, unknown>>; methods: Record<string, Record<string, unknown>> } }
    // Exact shape of affinity-plugin PR #83 (94628a1b): metered source with dailyLimit and mcp:get_current_user omitting effect.
    baseRaw.capabilities.plugin["name"] = "affinity"
    baseRaw.capabilities.actions = []
    baseRaw.capabilities.sources = [
      {
        ...baseRaw.capabilities.sources[0]!,
        id: "affinity.meetings",
        cost: { class: "metered" },
        dailyLimit: { limit: 60, unit: "call" },
        operations: ["get_current_user", "get_meetings"],
        input: { source: "affinity" },
      },
      {
        ...baseRaw.capabilities.sources[0]!,
        id: "affinity.companies",
        cost: { class: "metered" },
        dailyLimit: { limit: 60, unit: "call" },
        operations: ["get_current_user", "search_all_companies"],
        input: { source: "affinity", list: "companies" },
      },
    ]
    baseRaw.capabilities.methods["mcp:get_current_user"] = {
      class: "read",
      accounts: "none",
      operations: ["get_current_user"],
    }
    baseRaw.capabilities.methods["mcp:get_meetings"] = {
      class: "read",
      accounts: "none",
      operations: ["get_meetings"],
    }
    baseRaw.capabilities.methods["mcp:search_all_companies"] = {
      class: "read",
      accounts: "none",
      operations: ["search_all_companies"],
    }
    delete baseRaw.capabilities.methods["mcp:*"]
    const checked = checkManifest(baseRaw.capabilities)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    const unproven: UnprovenCheck[] = []
    const declinedOwnRun = {
      ...stubRun({}),
      async assert(input: { action: string }) {
        return input.action.includes("-work_")
          ? { ok: false, code: "PERMISSION_DENIED", message: "The synthetic conformance fixture denied this ask." }
          : { ok: false, code: "PERMISSION_DENIED", message: "denied" }
      },
    } as unknown as HostRun
    const warned = await grantAliasFindings(checked.value, declinedOwnRun, ["work", "personal"], false, unproven)
    assert.equal(isOk(warned), true, JSON.stringify(warned))
    assert.ok(unproven.some((u) => u.id === "T1.grant-alias"))

    // Cross-alias leak on the metered source op must still be an error.
    const leakedRun = {
      ...stubRun({}),
      async assert(input: { action: string }) {
        return input.action.includes("-personal_") ? { ok: true } : { ok: false, code: "PERMISSION_DENIED", message: "The synthetic conformance fixture denied this ask." }
      },
    } as unknown as HostRun
    const leaked = await grantAliasFindings(checked.value, leakedRun, ["work", "personal"], false, [])
    assert.equal(isOk(leaked), false)
    assert.ok(leaked.some((f) => f.id === "T1.grant-alias" && f.level === "error"))

    // Free source sharing an op with a metered source still inherits asks: true.
    const sharedRaw = structuredClone(baseRaw.capabilities)
    sharedRaw.sources = [
      { ...sharedRaw.sources[0]!, id: "affinity.freehint", cost: { class: "free" }, operations: ["get_current_user"], input: { source: "affinity", mode: "free" } },
      { ...sharedRaw.sources[0]!, id: "affinity.metered", cost: { class: "metered" }, dailyLimit: { limit: 10, unit: "call" }, operations: ["get_current_user"], input: { source: "affinity" } },
    ]
    delete sharedRaw.sources[0]!["dailyLimit"]
    const shared = checkManifest(sharedRaw)
    assert.equal(shared.ok, true, shared.ok ? "" : shared.problems.join("\n"))
    if (!shared.ok) return
    const sharedUnproven: UnprovenCheck[] = []
    const sharedWarned = await grantAliasFindings(shared.value, declinedOwnRun, ["work", "personal"], false, sharedUnproven)
    assert.equal(isOk(sharedWarned), true, JSON.stringify(sharedWarned))
    assert.ok(sharedUnproven.some((u) => u.id === "T1.grant-alias"))
  })
})
