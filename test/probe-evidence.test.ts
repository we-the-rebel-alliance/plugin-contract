import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, test } from "node:test"
import { runConformance, syntheticProviderFixture } from "../src/conformance.ts"
import { EvidenceCollector, causeFromReason, recordUnprovenEvidence, type EvidenceSink } from "../src/internal/conformance/evidence.ts"
import type { ProbeEvidence } from "../src/internal/conformance/report.ts"

const here = dirname(fileURLToPath(import.meta.url))
const fixtureDirectory = join(here, "fixtures", "fixture-plugin")

describe("per-probe evidence", () => {
  test("fixture digest is canonical, changes with fixture data, and keeps the recorded file digest", () => {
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
    assert.match(a.entries[0]?.fixture.digest ?? "", /^sha256:[0-9a-f]{64}$/)
    assert.equal(a.entries[0]?.fixture.digest, b.entries[0]?.fixture.digest, "key order does not change the fixture digest")
    assert.notEqual(a.entries[0]?.fixture.digest, c.entries[0]?.fixture.digest, "a different fixture gets a different digest")
    assert.match(a.entries[0]?.fixture.recordedDigest ?? "", /^sha256:[0-9a-f]{64}$/)
    assert.equal(a.entries[0]?.sdk, "2.6.7")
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
    const sink: EvidenceSink = { record: (entry) => fallback.push({ ...entry, fixture: { kind: "none" }, sdk: "2.6.7" } as ProbeEvidence) }
    recordUnprovenEvidence(sink, [
      { id: "T1.replay-safe", path: "capabilities.methods.send_message", probe: "plan", reason: "no fixture", cause: "no-fixture" },
      { id: "T1.rpc-confirmation", path: "capabilities.methods.send_message", probe: "plan", reason: "no fixture", cause: "no-fixture" },
    ])
    assert.equal(fallback.length, 2)
    assert.notEqual(fallback[0]?.check, fallback[1]?.check)
  })

  test("runConformance rejects malformed release evidence metadata", async () => {
    const report = await runConformance(fixtureDirectory, { hosts: [], evidence: { archiveDigest: "sha256:short", ciRun: "bad\nrun" } })
    assert.ok(report.findings.some((finding) => finding.id === "evidence.archiveDigest" && finding.level === "error"))
    assert.ok(report.findings.some((finding) => finding.id === "evidence.ciRun" && finding.level === "error"))
  })
})
