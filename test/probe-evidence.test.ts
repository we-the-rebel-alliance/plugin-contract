import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, test } from "node:test"
import { runConformance, syntheticProviderFixture } from "../src/conformance.ts"
import { EvidenceCollector, causeFromReason, evidenceDelta, failureCodeOf, recordUnprovenEvidence, runtimeSnapshot, type EvidenceSink } from "../src/internal/conformance/evidence.ts"
import type { ProbeEvidence } from "../src/internal/conformance/report.ts"
import type { HostRun } from "../src/internal/host/index.ts"

const here = dirname(fileURLToPath(import.meta.url))
const fixtureDirectory = join(here, "fixtures", "fixture-plugin")

describe("per-probe evidence", () => {
  test("data-only fixture digest is canonical and changes with fixture data", () => {
    const first = syntheticProviderFixture({ plugin: "fixture", accounts: [{ alias: "work", credential: "synthetic-work-token" }], state: { b: 1, a: 2 }, inputs: { status: { x: 1, y: 2 } } })
    const reordered = syntheticProviderFixture({ plugin: "fixture", accounts: [{ alias: "work", credential: "synthetic-work-token" }], state: { a: 2, b: 1 }, inputs: { status: { y: 2, x: 1 } } })
    const changed = syntheticProviderFixture({ plugin: "fixture", accounts: [{ alias: "work", credential: "synthetic-work-token" }], state: { a: 3, b: 1 }, inputs: { status: { y: 2, x: 1 } } })
    const a = new EvidenceCollector({ fixture: first, directory: fixtureDirectory })
    const b = new EvidenceCollector({ fixture: reordered, directory: fixtureDirectory })
    const c = new EvidenceCollector({ fixture: changed, directory: fixtureDirectory })
    a.record({ check: "T1.example", path: "capabilities.methods.status", probe: "one", status: "measured", host: "2.6.7" })
    b.record({ check: "T1.example", path: "capabilities.methods.status", probe: "one", status: "measured", host: "2.6.7" })
    c.record({ check: "T1.example", path: "capabilities.methods.status", probe: "one", status: "measured", host: "2.6.7" })
    assert.equal(a.entries[0]?.fixture.kind, "synthetic")
    assert.equal(a.entries[0]?.fixture.identity, "proven")
    assert.match(a.entries[0]?.fixture.digest ?? "", /^sha256:[0-9a-f]{64}$/)
    assert.equal(a.entries[0]?.fixture.digest, b.entries[0]?.fixture.digest, "key order does not change the fixture digest")
    assert.notEqual(a.entries[0]?.fixture.digest, c.entries[0]?.fixture.digest, "a different fixture gets a different digest")
    assert.match(a.entries[0]?.fixture.recordedDigest ?? "", /^sha256:[0-9a-f]{64}$/)
    assert.equal(a.entries[0]?.sdk, "2.6.7")
  })

  test("fixture options and MCP status change the canonical digest", () => {
    const base = syntheticProviderFixture({
      plugin: "fixture",
      options: { endpoint: "https://api.options.test", nested: { a: 1, b: 2 } },
      mcpStatus: { alpha: { status: "connected" }, beta: { status: "needs_auth", error: "synthetic sign-in" } },
    })
    const reordered = syntheticProviderFixture({
      plugin: "fixture",
      options: { nested: { b: 2, a: 1 }, endpoint: "https://api.options.test" },
      mcpStatus: { beta: { status: "needs_auth", error: "synthetic sign-in" }, alpha: { status: "connected" } },
    })
    const changedOption = syntheticProviderFixture({
      plugin: "fixture",
      options: { endpoint: "https://api.changed.test", nested: { a: 1, b: 2 } },
      mcpStatus: { alpha: { status: "connected" }, beta: { status: "needs_auth", error: "synthetic sign-in" } },
    })
    const changedStatus = syntheticProviderFixture({
      plugin: "fixture",
      options: { endpoint: "https://api.options.test", nested: { a: 1, b: 2 } },
      mcpStatus: { alpha: { status: "connected" }, beta: { status: "failed", error: "synthetic failure" } },
    })
    const digestOf = (fixture: ReturnType<typeof syntheticProviderFixture>): string | undefined => {
      const collector = new EvidenceCollector({ fixture })
      collector.record({ check: "T1.example", path: "capabilities.methods.status", probe: "one", status: "measured", host: "2.6.7" })
      return collector.entries[0]?.fixture.digest
    }
    assert.equal(digestOf(base), digestOf(reordered), "canonical option and status order does not change the digest")
    assert.notEqual(digestOf(base), digestOf(changedOption), "different plugin options change the digest")
    assert.notEqual(digestOf(base), digestOf(changedStatus), "different MCP status changes the digest")
  })

  test("fixtures with adapter callbacks mark identity unknown instead of claiming opposite ask decisions share a digest", () => {
    const approve = syntheticProviderFixture({ plugin: "fixture", accounts: [{ alias: "work", credential: "synthetic-work-token" }], state: {}, answerAsk: () => "approve" })
    const deny = syntheticProviderFixture({ plugin: "fixture", accounts: [{ alias: "work", credential: "synthetic-work-token" }], state: {}, answerAsk: () => "deny" })
    const a = new EvidenceCollector({ fixture: approve })
    const b = new EvidenceCollector({ fixture: deny })
    a.record({ check: "T1.example", path: "capabilities.methods.status", probe: "one", status: "measured", host: "2.6.7" })
    b.record({ check: "T1.example", path: "capabilities.methods.status", probe: "one", status: "measured", host: "2.6.7" })
    for (const entry of [...a.entries, ...b.entries]) {
      assert.equal(entry.fixture.kind, "synthetic")
      assert.equal(entry.fixture.identity, "unknown")
      assert.equal(entry.fixture.unknownReason, "adapter-callbacks")
      assert.equal(entry.fixture.digest, undefined, "adapter behaviour is never claimed as a proven data digest")
    }
  })

  test("evidence whitelists fixture state metadata and failure codes so a private canary never reaches the report", () => {
    const canary = "CANARY_PRIVATE_VALUE_7f3a9c"
    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [{ alias: "work", credential: "synthetic-work-token" }],
      state: { [canary]: { [canary]: canary } },
      inputs: { send: {} },
      expectedEffects: {
        send: {
          operation: "private.op",
          account: "work",
          target: "payload",
          state: { path: ["payload", canary], identity: { [canary]: "payload" }, before: canary, after: "changed" },
        },
      },
    })
    const collector = new EvidenceCollector({ fixture })
    collector.record({
      check: "T1.effect-approved",
      path: "capabilities.methods.send",
      probe: "approved",
      status: "failed",
      cause: "failed-check",
      reason: `UNAVAILABLE: provider echoed ${canary} from state`,
      failureCode: "UNAVAILABLE",
      effectMethod: "send",
      host: "2.6.7",
    })
    const entry = collector.entries[0]
    assert.equal(entry?.failureCode, "UNAVAILABLE")
    assert.equal(Object.hasOwn(entry ?? {}, "reason"), false, "raw failure text is not stored")
    assert.deepEqual(entry?.expectedEffect?.state, { pathLength: 2, identityFields: 1, hasBefore: true, hasAfter: true })
    assert.equal(JSON.stringify(collector.entries).includes(canary), false, "no raw state path/key/value or failure text reaches evidence")
    assert.equal(failureCodeOf("answered UNAVAILABLE, not PERMISSION_DENIED"), "UNAVAILABLE")
    assert.equal(failureCodeOf("the tool answered UNAVAILABLE without a syntheticProviderFixture"), "UNAVAILABLE")
    assert.equal(failureCodeOf("UNAVAILABLE: provider answered PERMISSION_DENIED"), "UNAVAILABLE")
    assert.equal(failureCodeOf("did not answer PERMISSION_DENIED"), undefined)
    const proseOnly = new EvidenceCollector({ fixture })
    proseOnly.record({ check: "T1.effect-approved", path: "capabilities.methods.send", probe: "approved", status: "failed", cause: "failed-check", reason: "UNAVAILABLE: provider answered PERMISSION_DENIED", effectMethod: "send", host: "2.6.7" })
    assert.equal(proseOnly.entries[0]?.failureCode, undefined, "provider-derived prose is never parsed for a failure code")
    const structured = new EvidenceCollector({ fixture })
    structured.record({ check: "T1.effect-approved", path: "capabilities.methods.send", probe: "approved", status: "failed", cause: "failed-check", reason: "UNAVAILABLE: provider answered PERMISSION_DENIED", failureCode: "UNAVAILABLE", effectMethod: "send", host: "2.6.7" })
    assert.equal(structured.entries[0]?.failureCode, "UNAVAILABLE", "the actual structured code is preserved despite misleading provider prose")
  })

  test("RPC and tool calls are measured separately", () => {
    const calls: Array<{ readonly method: string; readonly ok: boolean; readonly door?: "rpc" | "tool" }> = [{ method: "rpc_one", ok: true, door: "rpc" }]
    const run = {
      calls,
      promptedAsks: [],
      synthetic: { effects: [], requests: [], mcpCalls: [], stateSnapshot: () => "{}" },
    } as unknown as HostRun
    const before = runtimeSnapshot(run)
    calls.push({ method: "tool_one", ok: true, door: "tool" }, { method: "rpc_two", ok: false, door: "rpc" })
    const after = runtimeSnapshot(run)
    const delta = evidenceDelta(before, after)
    assert.equal(before.rpcCalls, 1)
    assert.equal(before.toolCalls, 0)
    assert.equal(after.rpcCalls, 2)
    assert.equal(after.toolCalls, 1)
    assert.deepEqual(delta, { effects: 0, requests: 0, prompts: 0, mcpCalls: 0, rpcCalls: 1, toolCalls: 1, stateChanged: false })
  })

  test("missing evidence causes and unproven records stay distinct by check, path and probe", () => {
    assert.equal(causeFromReason("no trusted synthetic provider fixture was supplied"), "no-fixture")
    assert.equal(causeFromReason("the tool answered UNAVAILABLE without a syntheticProviderFixture"), "no-fixture")
    assert.equal(causeFromReason("plan failed because the account has access read"), "unconfigured-options")
    assert.equal(causeFromReason("the synthetic provider fixture supplies no inputs.plan_send"), "missing-input")
    assert.equal(causeFromReason("has no expectedEffects.send_message"), "missing-expectation")
    assert.equal(causeFromReason("ended with UNAVAILABLE", "UNAVAILABLE", true), "unproven-code")
    const collector = new EvidenceCollector({ directory: fixtureDirectory })
    collector.record({ check: "T1.cursor-persistence", path: "capabilities.methods.events_list", probe: "capture:one", status: "not-run", cause: "no-fixture", reason: "no fixture" })
    collector.record({ check: "T1.cursor-persistence", path: "capabilities.methods.events_list", probe: "capture:two", status: "not-run", cause: "no-fixture", reason: "no fixture" })
    assert.equal(collector.entries.length, 2)
    assert.notEqual(collector.entries[0]?.probe, collector.entries[1]?.probe)
    const fallback: ProbeEvidence[] = []
    const sink: EvidenceSink = { record: (entry) => fallback.push({ ...entry, fixture: { kind: "none", identity: "unknown", unknownReason: "no-fixture" }, sdk: "2.6.7" } as ProbeEvidence) }
    recordUnprovenEvidence(sink, [
      { id: "T1.replay-safe", path: "capabilities.methods.send_message", probe: "plan", reason: "no fixture", cause: "no-fixture" },
      { id: "T1.rpc-confirmation", path: "capabilities.methods.send_message", probe: "plan", reason: "no fixture", cause: "no-fixture" },
    ])
    assert.equal(fallback.length, 2)
    assert.notEqual(fallback[0]?.check, fallback[1]?.check)
  })

  test("compiled conformance export exposes fixture options and MCP status validation", async () => {
    const compiled = (await import("../dist/conformance.js")) as typeof import("../src/conformance.ts")
    assert.equal(typeof compiled.syntheticProviderFixture, "function")
    const fixture = compiled.syntheticProviderFixture({
      plugin: "fixture",
      options: { endpoint: "https://api.compiled.test", nested: { retries: 2 } },
      mcpStatus: { alpha: { status: "needs_auth", error: "synthetic sign-in required" } },
    })
    assert.equal(fixture.options["endpoint"], "https://api.compiled.test")
    assert.equal(Object.isFrozen(fixture.options["nested"]), true)
    assert.equal(Object.isFrozen(fixture.mcpStatus["alpha"]), true)
    assert.throws(() => compiled.syntheticProviderFixture({ plugin: "fixture", options: { endpoint: new Date() } as never }), /ordinary JSON object/)
    assert.throws(() => compiled.syntheticProviderFixture({ plugin: "fixture", mcpStatus: { alpha: { status: "failed" } as never } }), /only status and error|error/)
  })

  test("runConformance rejects malformed release evidence metadata", async () => {
    const report = await runConformance(fixtureDirectory, { hosts: [], evidence: { archiveDigest: "sha256:short", ciRun: "bad\nrun" } })
    assert.ok(report.findings.some((finding) => finding.id === "evidence.archiveDigest" && finding.level === "error"))
    assert.ok(report.findings.some((finding) => finding.id === "evidence.ciRun" && finding.level === "error"))
  })
})
