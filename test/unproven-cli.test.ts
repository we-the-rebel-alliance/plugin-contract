import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { evaluate, type PermissionRule } from "../src/access.ts"
import { checkManifest } from "../src/manifest.ts"
import type { HostRun } from "../src/internal/host/index.ts"
import { accountFindings, grantAliasFindings, replayFindings, rpcFindings } from "../src/internal/conformance/host.ts"
import { isOk, type UnprovenCheck } from "../src/internal/conformance/report.ts"
import { EvidenceCollector } from "../src/internal/conformance/evidence.ts"
import { askEffectFindings, syntheticEffectFindings } from "../src/internal/conformance/synthetic-checks.ts"
import { syntheticProviderFixture } from "../src/internal/synthetic.ts"

const fixturePluginDirectory = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fixture-plugin")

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
  readonly synthetic?: HostRun["synthetic"]
}): HostRun {
  return {
    host: "embedded-sdk",
    version: "2.6.7",
    rpc: { id: "fixture", methods: Object.keys(MANIFEST.methods), events: [] },
    tools: [],
    agents: [],
    asks: [],
    calls: [],
    promptedAsks: handlers.promptedAsks ?? [],
    providerRefusals: [],
    ...(handlers.synthetic === undefined ? {} : { synthetic: handlers.synthetic }),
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

/** A session-aware stub run: grant fencing follows the real session rules, not a hard-coded alias name. */
function fenceRun(options: { readonly message?: string; readonly onAssert?: (action: string) => void } = {}): HostRun {
  const sessions = new Map<string, readonly PermissionRule[]>()
  let next = 0
  const base = stubRun({})
  return {
    ...base,
    async session(rules: readonly PermissionRule[]) {
      const id = `ses_fence_${++next}`
      sessions.set(id, rules)
      return id
    },
    async assert(input: { readonly sessionID: string; readonly action: string; readonly resources?: readonly string[] }) {
      options.onAssert?.(input.action)
      const rules = sessions.get(input.sessionID) ?? []
      if (evaluate(rules, input.action, "*") !== "allow") return { ok: false, code: "PERMISSION_DENIED", message: "denied" }
      if (options.message === "denied this ask") return { ok: false, code: "PERMISSION_DENIED", message: "denied this ask" }
      return { ok: true }
    },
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
    assert.ok(unconfirmedErrors.some((f) => f.id === "T1.rpc-confirmation" && f.level === "error" && /when a permission ask rule was rejected|under a permission deny rule/.test(f.message)))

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

  test("grantAliasFindings skips deny ops, checks non-denied ops under allow-by-default, and keeps cross-alias leaks as errors", async () => {
    const baseRaw = JSON.parse(readFileSync(new URL("./fixtures/fixture-plugin/package.json", import.meta.url), "utf8")) as { capabilities: Record<string, unknown> }
    const denyOnlyRaw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    denyOnlyRaw.sources = [{ ...denyOnlyRaw.sources[0]!, operations: ["blocked_op"] }]
    denyOnlyRaw.methods["mcp:blocked_op"] = { class: "write", accounts: "optional", operations: ["blocked_op"], effect: "deny" }
    const denyOnly = checkManifest(denyOnlyRaw)
    assert.equal(denyOnly.ok, true, denyOnly.ok ? "" : denyOnly.problems.join("\n"))
    if (!denyOnly.ok) return
    assert.deepEqual(await grantAliasFindings(denyOnly.value, stubRun({}), ["work", "personal"], false, []), [])

    const askOnlyRaw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    askOnlyRaw.sources = [{ ...askOnlyRaw.sources[0]!, operations: ["sensitive_read"] }]
    askOnlyRaw.methods["mcp:sensitive_read"] = { class: "read", accounts: "optional", operations: ["sensitive_read"], effect: "ask" }
    const askOnly = checkManifest(askOnlyRaw)
    assert.equal(askOnly.ok, true, askOnly.ok ? "" : askOnly.problems.join("\n"))
    if (!askOnly.ok) return
    const ownAllowedRun = fenceRun()
    assert.deepEqual(await grantAliasFindings(askOnly.value, ownAllowedRun, ["work", "personal"], false, []), [])
    const leakedRun = {
      ...stubRun({}),
      async assert() {
        return { ok: true }
      },
    } as unknown as HostRun
    const leaked = await grantAliasFindings(askOnly.value, leakedRun, ["work", "personal"], false, [])
    assert.equal(isOk(leaked), false, JSON.stringify(leaked))
  })

  test("grantAliasFindings falls back to mcp:* for deny effects while keeping exact mcp:<op> precedence", async () => {
    const baseRaw = JSON.parse(readFileSync(new URL("./fixtures/fixture-plugin/package.json", import.meta.url), "utf8")) as { capabilities: Record<string, unknown> }

    // Wildcard deny skips an operation with no exact mcp:<op> row.
    const wildDenyRaw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    wildDenyRaw.sources = [{ ...wildDenyRaw.sources[0]!, operations: ["blocked_op"] }]
    wildDenyRaw.methods["mcp:*"] = { class: "write", accounts: "optional", effect: "deny" }
    const wildDeny = checkManifest(wildDenyRaw)
    assert.equal(wildDeny.ok, true, wildDeny.ok ? "" : wildDeny.problems.join("\n"))
    if (!wildDeny.ok) return
    assert.deepEqual(await grantAliasFindings(wildDeny.value, stubRun({}), ["work", "personal"], false, []), [])

    // Exact mcp:<op> overrides mcp:* deny.
    const overrideRaw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    overrideRaw.sources = [{ ...overrideRaw.sources[0]!, operations: ["allowed_op", "blocked_op"] }]
    overrideRaw.methods["mcp:*"] = { class: "write", accounts: "optional", effect: "deny" }
    overrideRaw.methods["mcp:allowed_op"] = { class: "read", accounts: "optional", operations: ["allowed_op"] }
    const override = checkManifest(overrideRaw)
    assert.equal(override.ok, true, override.ok ? "" : override.problems.join("\n"))
    if (!override.ok) return
    const checkedActions: string[] = []
    const overrideRun = fenceRun({ onAssert: (action) => checkedActions.push(action) })
    assert.deepEqual(await grantAliasFindings(override.value, overrideRun, ["work", "personal"], false, []), [])
    assert.equal(checkedActions[0]?.endsWith("_allowed_op"), true, `expected allowed_op first, got ${checkedActions[0]}`)
  })

  test("grantAliasFindings consults mcp:* for ask effects, keeps own ask unproven without a fixture, and prefers non-ask ops", async () => {
    const baseRaw = JSON.parse(readFileSync(new URL("./fixtures/fixture-plugin/package.json", import.meta.url), "utf8")) as { capabilities: Record<string, unknown> }

    const wildAskRaw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    wildAskRaw.sources = [{ ...wildAskRaw.sources[0]!, operations: ["sensitive_read"] }]
    wildAskRaw.methods["mcp:*"] = { class: "read", accounts: "optional", effect: "ask" }
    const wildAsk = checkManifest(wildAskRaw)
    assert.equal(wildAsk.ok, true, wildAsk.ok ? "" : wildAsk.problems.join("\n"))
    if (!wildAsk.ok) return
    const ownAskDeniedRun = fenceRun({ message: "denied this ask" })
    const unproven: UnprovenCheck[] = []
    const ownAskDenied = await grantAliasFindings(wildAsk.value, ownAskDeniedRun, ["work", "personal"], false, unproven)
    assert.equal(isOk(ownAskDenied), true, JSON.stringify(ownAskDenied))
    assert.ok(ownAskDenied.some((finding) => finding.id === "T1.grant-alias" && finding.level === "warning" && /denied this ask|without an approved syntheticProviderFixture ask/.test(finding.message)), JSON.stringify(ownAskDenied))
    assert.ok(unproven.some((entry) => entry.id === "T1.grant-alias" && /own|ask/.test(entry.reason)))
    const withFixture = await grantAliasFindings(wildAsk.value, ownAskDeniedRun, ["work", "personal"], true, [])
    assert.equal(isOk(withFixture), false, JSON.stringify(withFixture))

    // Exact non-ask operation wins over the wildcard ask row.
    const mixedRaw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    mixedRaw.sources = [{ ...mixedRaw.sources[0]!, operations: ["sensitive_read", "safe_read"] }]
    mixedRaw.methods["mcp:*"] = { class: "read", accounts: "optional", effect: "ask" }
    mixedRaw.methods["mcp:safe_read"] = { class: "read", accounts: "optional", operations: ["safe_read"] }
    const mixed = checkManifest(mixedRaw)
    assert.equal(mixed.ok, true, mixed.ok ? "" : mixed.problems.join("\n"))
    if (!mixed.ok) return
    const checkedActions: string[] = []
    const mixedRun = fenceRun({ onAssert: (action) => checkedActions.push(action) })
    const mixedUnproven: UnprovenCheck[] = []
    assert.deepEqual(await grantAliasFindings(mixed.value, mixedRun, ["work", "personal"], false, mixedUnproven), [])
    assert.equal(checkedActions[0]?.endsWith("_safe_read"), true, `expected safe_read first, got ${checkedActions[0]}`)
    assert.deepEqual(mixedUnproven, [])
  })

  test("grantAliasFindings checks metered source ops for alias isolation under allow-by-default", async () => {
    const baseRaw = JSON.parse(readFileSync(new URL("./fixtures/fixture-plugin/package.json", import.meta.url), "utf8")) as { capabilities: { plugin: Record<string, unknown>; sources: Array<Record<string, unknown>>; actions: Array<Record<string, unknown>>; methods: Record<string, Record<string, unknown>> } }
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
    const ownAllowedRun = fenceRun()
    assert.deepEqual(await grantAliasFindings(checked.value, ownAllowedRun, ["work", "personal"], false, []), [])

    // A metered source operation whose own assert asks is unproven without a fixture, not a false error.
    const meteredAskDeniedRun = fenceRun({ message: "denied this ask" })
    const meteredUnproven: UnprovenCheck[] = []
    const meteredWarnings = await grantAliasFindings(checked.value, meteredAskDeniedRun, ["work", "personal"], false, meteredUnproven)
    assert.equal(isOk(meteredWarnings), true, JSON.stringify(meteredWarnings))
    assert.ok(meteredUnproven.some((entry) => entry.id === "T1.grant-alias"))

    // Cross-alias leak on the metered source op must still be an error.
    const leakedRun = {
      ...stubRun({}),
      async assert(input: { action: string }) {
        return input.action.includes("-personal_") ? { ok: true } : { ok: false, code: "PERMISSION_DENIED", message: "denied" }
      },
    } as unknown as HostRun
    const leaked = await grantAliasFindings(checked.value, leakedRun, ["work", "personal"], false, [])
    assert.equal(isOk(leaked), false)
    assert.ok(leaked.some((f) => f.id === "T1.grant-alias" && f.level === "error"))
  })

  test("grantAliasFindings covers every non-ask candidate and every alias as grant holder and every other alias as denied", async () => {
    const baseRaw = JSON.parse(readFileSync(new URL("./fixtures/fixture-plugin/package.json", import.meta.url), "utf8")) as { capabilities: Record<string, unknown> }
    const raw = structuredClone(baseRaw.capabilities) as { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> }
    raw.sources = [{ ...raw.sources[0]!, operations: ["safe_read", "other_read"] }]
    raw.methods["events_list"] = { ...raw.methods["events_list"]!, operations: ["fixture.messages.list", "fixture.users.get", "safe_read", "other_read"] }
    raw.methods["mcp:*"] = { class: "read", accounts: "optional", effect: "ask" }
    raw.methods["mcp:safe_read"] = { class: "read", accounts: "optional", operations: ["safe_read"] }
    raw.methods["mcp:other_read"] = { class: "read", accounts: "optional", operations: ["other_read"] }
    const checked = checkManifest(raw)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    const aliases = ["work", "personal", "third"]
    const actions: string[] = []
    const run = fenceRun({ onAssert: (action) => actions.push(action) })
    const evidence = new EvidenceCollector({ directory: fixturePluginDirectory })
    assert.deepEqual(await grantAliasFindings(checked.value, run, aliases, false, [], evidence), [])
    const own = evidence.entries.filter((entry) => entry.probe.startsWith("own:"))
    const cross = evidence.entries.filter((entry) => entry.probe.startsWith("cross:"))
    assert.equal(own.length, 6, "two operations times three grant holders")
    assert.equal(cross.length, 12, "each holder denies the other two aliases for both operations")
    assert.ok(own.every((entry) => entry.status === "measured"))
    assert.ok(cross.every((entry) => entry.status === "measured"))
    assert.equal(actions.some((action) => action.includes("-third_other_read")), true, "third alias was covered as a target and holder")
  })

  test("replayFindings fails a replay that records a second effect even with an identical answer", async () => {
    const effects: Array<{ readonly operation: string; readonly account: string; readonly target: string }> = []
    const requests: unknown[] = []
    const run = stubRun({
      synthetic: { effects, requests, mcpCalls: [], stateSnapshot: () => "{}" } as unknown as HostRun["synthetic"],
      invokeTool: async (action) => {
        if (action === "fixture.plan_send") return { ok: true, output: { planId: "plan_1", method: "send_message" } }
        if (action === "fixture.send_message") {
          effects.push({ operation: "message.send", account: "work", target: "C1" })
          return { ok: true, output: { seq: 1 } }
        }
        return { ok: false, code: "UNAVAILABLE", message: "not used" }
      },
      call: async () => ({ ok: false, code: "UNAVAILABLE", message: "not used" }),
    })
    const evidence = new EvidenceCollector({ directory: fixturePluginDirectory })
    const findings = await replayFindings(MANIFEST, run, {}, ["work", "personal"], true, [], evidence)
    assert.ok(findings.some((finding) => finding.id === "T1.replay-safe" && /recorded 1 new provider effect\(s\), 0 request\(s\)/.test(finding.message)), findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    const replay = evidence.entries.find((entry) => entry.check === "T1.replay-safe" && entry.probe === "replay")
    assert.equal(replay?.status, "failed")
    assert.equal(replay?.observed?.effects, 1, "the replay probe measures only the second invocation's effects")
  })

  test("askEffectFindings fails promptless approved and tool-denied probes and provider work after denial", async () => {
    const promptless = await askEffectFindings(
      MANIFEST,
      stubRun({
        call: async () => ({ ok: true, output: { secret: "read" } }),
        invokeTool: async () => ({ ok: false, code: "PERMISSION_DENIED", message: "denied" }),
        synthetic: { effects: [], requests: [], mcpCalls: [], stateSnapshot: () => "{}" } as unknown as HostRun["synthetic"],
      }),
      { peek: {} },
      ["work"],
      { hasFixture: false },
    )
    assert.ok(promptless.findings.some((finding) => finding.id === "T1.ask-effects" && /did not prompt the fake person \(approved\)/.test(finding.message)), JSON.stringify(promptless.findings))
    assert.ok(promptless.findings.some((finding) => finding.id === "T1.ask-effects" && /did not prompt the fake person \(denied\) before refusing/.test(finding.message)), JSON.stringify(promptless.findings))

    const state = { changed: false }
    const effects: unknown[] = []
    const requests: unknown[] = []
    const prompts: Array<{ action: string; resources: readonly string[]; decision: "approve" | "deny"; probe: "normal" | "approval" | "refusal" | "repeat" | "uncertain" }> = []
    const run = stubRun({
      promptedAsks: prompts,
      synthetic: {
        effects,
        requests,
        mcpCalls: [],
        stateSnapshot: () => JSON.stringify(state),
      } as unknown as HostRun["synthetic"],
      call: async (_method, _input, options) => {
        const probe = options?.askProbe ?? "normal"
        if (probe === "approval") {
          prompts.push({ action: "fixture.peek", resources: ["*"], decision: "approve", probe: "approval" })
          return { ok: true, output: { secret: "read" } }
        }
        prompts.push({ action: "fixture.peek", resources: ["*"], decision: "deny", probe: "refusal" })
        return { ok: false, code: "PERMISSION_DENIED", message: "denied" }
      },
      invokeTool: async (_action, _input, options) => {
        prompts.push({ action: "fixture.peek", resources: ["*"], decision: "deny", probe: options?.askProbe ?? "normal" })
        effects.push({ operation: "peek", account: "work", target: "secret" })
        requests.push({ url: "https://fixture.example/peek" })
        state.changed = true
        return { ok: false, code: "PERMISSION_DENIED", message: "denied" }
      },
    })
    const working = await askEffectFindings(MANIFEST, run, { peek: {} }, ["work"], { hasFixture: false })
    assert.ok(working.findings.some((finding) => finding.id === "T1.ask-effects" && /ran provider work or changed state after its Code Mode ask was denied/.test(finding.message)), JSON.stringify(working.findings))
    assert.equal(working.findings.some((finding) => /did not prompt/.test(finding.message)), false, "real prompts are accepted")
  })

  test("synthetic account probes require input, bind the requested alias, reject another alias and require account-bearing output", async () => {
    const fixtureFor = (inputs: Record<string, Readonly<Record<string, unknown>>>) => syntheticProviderFixture({ plugin: "fixture", accounts: [{ alias: "work", credential: "synthetic-work" }, { alias: "personal", credential: "synthetic-personal" }], state: {}, inputs })
    const synthetic = { effects: [], requests: [], mcpCalls: [], stateSnapshot: () => "{}", resetState: async () => {}, clearUncertain: () => {}, armUncertain: () => {} } as unknown as HostRun["synthetic"]
    const echoRun = stubRun({
      synthetic,
      call: async (method, input) => {
        if (method !== "probe") return { ok: false, code: "UNAVAILABLE", message: "not used" }
        return { ok: true, output: { account: (input as { readonly account?: string }).account } }
      },
    })
    const accountErrors = async (manifest: typeof MANIFEST, run: HostRun, fixture: ReturnType<typeof syntheticProviderFixture>) => {
      const found = await syntheticEffectFindings(manifest, run, fixture, ["work", "personal"])
      return found.findings.filter((finding) => finding.id === "T1.accounts")
    }
    const missing = await accountErrors(MANIFEST, echoRun, fixtureFor({}))
    assert.ok(missing.length >= 1 && missing.every((finding) => /supplies no inputs\.probe/.test(finding.message)), JSON.stringify(missing))
    const bound = await accountErrors(MANIFEST, echoRun, fixtureFor({ probe: {} }))
    assert.deepEqual(bound, [])
    const wrong = await accountErrors(MANIFEST, echoRun, fixtureFor({ probe: { account: "personal" } }))
    assert.ok(wrong.some((finding) => /does not match the requested alias/.test(finding.message)), JSON.stringify(wrong))
    const accountlessRun = stubRun({ synthetic, call: async () => ({ ok: true, output: { ok: true } }) })
    const accountless = await accountErrors(MANIFEST, accountlessRun, fixtureFor({ probe: {} }))
    assert.ok(accountless.some((finding) => /without.*its own alias/.test(finding.message)), JSON.stringify(accountless))

    const evidence = new EvidenceCollector({ directory: fixturePluginDirectory })
    await syntheticEffectFindings(MANIFEST, echoRun, fixtureFor({}), ["work", "personal"], evidence, { distinguishAccountProbes: true })
    const failedAccounts = evidence.entries.filter((entry) => entry.check === "T1.accounts" && entry.path === "capabilities.methods.probe.accounts")
    assert.deepEqual(failedAccounts.map((entry) => entry.probe).sort(), ["fixture-account:personal", "fixture-account:work"])
    assert.ok(failedAccounts.every((entry) => entry.status === "failed" && entry.cause === "missing-input"))
    const wrongEvidence = new EvidenceCollector({ directory: fixturePluginDirectory })
    await syntheticEffectFindings(MANIFEST, accountlessRun, fixtureFor({ probe: {} }), ["work", "personal"], wrongEvidence, { distinguishAccountProbes: true })
    const wrongAccounts = wrongEvidence.entries.filter((entry) => entry.check === "T1.accounts" && entry.path === "capabilities.methods.probe.accounts")
    assert.deepEqual(wrongAccounts.map((entry) => entry.probe).sort(), ["fixture-account:personal", "fixture-account:work"])
    assert.ok(wrongAccounts.every((entry) => entry.status === "failed" && entry.cause === "failed-check"))
    const sendNotRun = evidence.entries.filter((entry) => entry.path === "capabilities.methods.send_message" && entry.status === "not-run").map((entry) => entry.probe)
    for (const probe of ["rpc-deny-rule", "rpc-ask-refusal", "approved", "replay", "uncertain", "uncertain-replay"]) {
      assert.ok(sendNotRun.includes(probe), `suppressed send_message probe ${probe} stays visible as not-run: ${sendNotRun.join(", ")}`)
    }
    const planNotRun = evidence.entries.filter((entry) => entry.path === "capabilities.methods.plan_send" && entry.status === "not-run").map((entry) => entry.probe)
    assert.ok(planNotRun.includes("plan:initial"), `suppressed plan probe stays visible as not-run: ${planNotRun.join(", ")}`)
  })

  test("missing plans and ask inputs enumerate every blocked probe individually as not-run", async () => {
    const missingPlanRun = stubRun({
      invokeTool: async (action) => (action.startsWith("fixture.plan_") ? { ok: true, output: { method: "send_message" } } : { ok: false, code: "UNAVAILABLE", message: "not used" }),
      call: async (method) => (method.startsWith("plan_") ? { ok: true, output: { method: "send_message" } } : { ok: false, code: "UNAVAILABLE", message: "not used" }),
    })
    const replayEvidence = new EvidenceCollector({ directory: fixturePluginDirectory })
    await replayFindings(MANIFEST, missingPlanRun, {}, ["work", "personal"], true, [], replayEvidence)
    const replayBlocked = replayEvidence.entries
      .filter((entry) => entry.check === "T1.replay-safe" && entry.path === "capabilities.methods.send_message" && entry.status === "not-run")
      .map((entry) => entry.probe)
      .sort()
    assert.deepEqual(replayBlocked, ["commit", "replay"], JSON.stringify(replayBlocked))

    const rpcEvidence = new EvidenceCollector({ directory: fixturePluginDirectory })
    await rpcFindings(MANIFEST, missingPlanRun, {}, ["work", "personal"], true, [], rpcEvidence)
    const rpcBlocked = rpcEvidence.entries
      .filter((entry) => entry.check === "T1.rpc-confirmation" && entry.path === "capabilities.methods.send_message" && entry.status === "not-run")
      .map((entry) => entry.probe)
      .sort()
    assert.deepEqual(rpcBlocked, ["rpc-ask-refusal", "rpc-deny-rule"], JSON.stringify(rpcBlocked))

    const directRun = stubRun({
      invokeTool: async () => ({ ok: false, code: "UNAVAILABLE", message: "positive unavailable" }),
      call: async () => ({ ok: false, code: "UNAVAILABLE", message: "not used" }),
    })
    const directEvidence = new EvidenceCollector({ directory: fixturePluginDirectory })
    const directManifest = (() => {
      const raw = JSON.parse(readFileSync(new URL("./fixtures/fixture-plugin/package.json", import.meta.url), "utf8")) as { capabilities: Record<string, unknown> }
      const cap = structuredClone(raw.capabilities) as { methods: Record<string, Record<string, unknown>> }
      cap.methods["direct_write"] = { class: "write", effect: "ask", accounts: "optional", description: "Direct write.", input: { type: "object", properties: {}, additionalProperties: false } }
      const parsed = checkManifest(cap)
      assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.problems.join("\n"))
      return parsed.ok ? parsed.value : (() => { throw new Error("unreachable") })()
    })()
    await rpcFindings(directManifest, directRun, {}, ["work"], true, [], directEvidence)
    const directBlocked = directEvidence.entries
      .filter((entry) => entry.check === "T1.rpc-confirmation" && entry.path === "capabilities.methods.direct_write" && entry.status === "not-run")
      .map((entry) => entry.probe)
      .sort()
    assert.deepEqual(directBlocked, ["rpc-ask-refusal", "rpc-deny-rule"], JSON.stringify(directBlocked))

    const askEvidence = new EvidenceCollector({ directory: fixturePluginDirectory })
    await askEffectFindings(MANIFEST, stubRun({}), {}, ["work"], { hasFixture: true, evidence: askEvidence })
    const askBlocked = askEvidence.entries
      .filter((entry) => entry.check === "T1.ask-effects" && entry.path === "capabilities.methods.peek" && entry.status === "not-run")
      .map((entry) => entry.probe)
      .sort()
    assert.deepEqual(askBlocked, ["rpc-approved", "rpc-denied", "tool-denied"], JSON.stringify(askBlocked))
    assert.ok(askEvidence.entries.filter((entry) => entry.check === "T1.ask-effects" && entry.path === "capabilities.methods.peek" && entry.status === "not-run").every((entry) => entry.cause === "missing-input"))
  })

  test("structured failure codes are propagated from answers instead of inferred from misleading provider prose", async () => {
    const raw = JSON.parse(readFileSync(new URL("./fixtures/fixture-plugin/package.json", import.meta.url), "utf8")) as { capabilities: Record<string, unknown> }
    const cap = structuredClone(raw.capabilities) as { methods: Record<string, Record<string, unknown>> }
    cap.methods["direct_send"] = { class: "send", effect: "ask", accounts: "optional", description: "Direct send.", input: { type: "object", properties: {}, additionalProperties: false } }
    const parsed = checkManifest(cap)
    assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.problems.join("\n"))
    const manifest = parsed.ok ? parsed.value : (() => { throw new Error("unreachable") })()
    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [{ alias: "work", credential: "synthetic-work" }],
      state: { messages: [] },
      inputs: { plan_send: {}, direct_send: {} },
      expectedEffects: {
        send_message: { operation: "message.send", account: "work", target: "C1", state: { path: ["messages"], identity: { channel: "C1" }, after: { account: "work", channel: "C1" } } },
        direct_send: { operation: "message.send", account: "work", target: "C1", state: { path: ["messages"], identity: { channel: "C1" }, after: { account: "work", channel: "C1" } } },
      },
    })
    const synthetic = { effects: [], requests: [], mcpCalls: [], stateSnapshot: () => "{}", resetState: async () => {}, clearUncertain: () => {}, armUncertain: () => {} } as unknown as HostRun["synthetic"]
    const run = stubRun({
      synthetic,
      invokeTool: async () => ({ ok: false, code: "UNAVAILABLE", message: "provider answered PERMISSION_DENIED after UNAVAILABLE" }),
      call: async (_method, _input, options) =>
        options?.askProbe === "approval"
          ? { ok: false, code: "UNAVAILABLE", message: "provider answered PERMISSION_DENIED after UNAVAILABLE" }
          : { ok: false, code: "PERMISSION_DENIED", message: "denied" },
    })
    const evidence = new EvidenceCollector({ fixture })
    await syntheticEffectFindings(manifest, run, fixture, ["work"], evidence)
    const plan = evidence.entries.find((entry) => entry.check === "T1.effect-plan" && entry.path === "capabilities.methods.plan_send" && entry.probe === "plan:initial")
    assert.equal(plan?.status, "failed")
    assert.equal(plan?.failureCode, "UNAVAILABLE", "measuredPlan propagates planned.code, not a code named in provider prose")
    const direct = evidence.entries.find((entry) => entry.check === "T1.effect-approved" && entry.path === "capabilities.methods.direct_send" && entry.probe === "approved")
    assert.equal(direct?.status, "failed")
    assert.equal(direct?.failureCode, "UNAVAILABLE", "direct approval propagates approved.code, not a code named in provider prose")
  })

  test("accountFindings reports failed cursor issuance with accurate status and cause instead of measured", async () => {
    const run = stubRun({
      call: async (method, input) => {
        const rec = input as { account?: string }
        if (method !== "events_list") return { ok: false, code: "PERMISSION_DENIED", message: "not used" }
        if (rec.account === undefined) return { ok: false, code: "ACCOUNT_REQUIRED", message: "account required" }
        if (rec.account === "nobodyhere") return { ok: false, code: "ACCOUNT_UNKNOWN", message: "unknown" }
        if (rec.account === "work") return { ok: false, code: "UNAVAILABLE", message: "cursor read unavailable" }
        return { ok: true, output: { account: "personal", cursor: "tok_personal", items: [] } }
      },
    })
    const cursor = { method: "events_list", account: "work", other: "personal" }
    const noFixture = new EvidenceCollector({ directory: fixturePluginDirectory })
    const unproven: UnprovenCheck[] = []
    const warnings = await accountFindings(MANIFEST, run, ["work", "personal"], {}, "events_list", cursor, false, unproven, noFixture)
    assert.equal(isOk(warnings), true, JSON.stringify(warnings))
    const issue = noFixture.entries.find((entry) => entry.probe === "cursor-issue:work")
    assert.equal(issue?.status, "unproven")
    assert.equal(issue?.cause, "unproven-code")
    assert.equal(issue?.failureCode, "UNAVAILABLE")
    assert.ok(unproven.some((entry) => entry.probe === "cursor-issue:work" && entry.cause === "unproven-code"))

    const withFixture = new EvidenceCollector({ directory: fixturePluginDirectory })
    const errors = await accountFindings(MANIFEST, run, ["work", "personal"], {}, "events_list", cursor, true, [], withFixture)
    assert.equal(isOk(errors), false, JSON.stringify(errors))
    const failed = withFixture.entries.find((entry) => entry.probe === "cursor-issue:work")
    assert.equal(failed?.status, "failed")
    assert.equal(failed?.failureCode, "UNAVAILABLE")
    assert.ok(errors.some((finding) => finding.id === "T1.accounts" && /read failed/.test(finding.message)))
  })
})
