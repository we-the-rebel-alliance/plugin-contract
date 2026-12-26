import assert from "node:assert/strict"
import { appendFileSync, mkdirSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { defaultEventLogPath } from "../src/internal/data-path.ts"
import { telemetryFindings, telemetryStart } from "../src/internal/conformance/telemetry.ts"
import type { HostRun, RpcAnswer } from "../src/internal/host/index.ts"
import { readInstalledManifest, type Manifest } from "../src/manifest.ts"
import { createEvent, GENESIS_PREV_HASH, sealAuditRecord, startTraceparent } from "../src/telemetry.ts"

const here = dirname(fileURLToPath(import.meta.url))
const fixtureDirectory = join(here, "fixtures", "fixture-plugin")

const SOURCE = { component: "fixture", version: "1.0.0" }
const TRACEPARENT = startTraceparent()

const CALL_DATA = {
  method: "status",
  method_class: "read",
  effect: "none",
  account: "default",
  consumer: "build",
  allowed_by: "rule",
  outcome: "ok",
  duration_ms: 1,
  count: 0,
}

function manifestOf(): Manifest {
  const installed = readInstalledManifest(fixtureDirectory)
  assert.ok(installed.ok, installed.ok ? "" : installed.problems.join("\n"))
  return installed.value.manifest
}

function stubRun(status: unknown): HostRun {
  const calls: { method: string; ok: boolean }[] = [{ method: "status", ok: true }]
  return {
    host: "embedded-sdk",
    version: "2.6.7",
    tools: [],
    agents: [],
    asks: [],
    promptedAsks: [],
    providerRefusals: [],
    calls,
    async call(method: string): Promise<RpcAnswer> {
      calls.push({ method, ok: true })
      return { ok: true, output: status }
    },
    async invokeTool(permission: string): Promise<RpcAnswer> {
      return { ok: true, output: { permission } }
    },
    async session() {
      return "ses_telemetry"
    },
    async assert() {
      return { ok: true }
    },
    async close() {},
  }
}

function append(path: string, event: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  appendFileSync(path, `${JSON.stringify(event)}\n`)
}

describe("T1.telemetry: accounts and audit chains", () => {
  test("a ready account with no sign-in event is refused", async () => {
    const manifest = manifestOf()
    const path = defaultEventLogPath(manifest.plugin.name)
    rmSync(path, { force: true })
    const start = telemetryStart(manifest)
    append(path, createEvent({ type: "plugin.read@1", source: SOURCE, traceparent: TRACEPARENT, fields: CALL_DATA }))

    const findings = await telemetryFindings(manifest, stubRun({ accounts: [{ alias: "work", state: "ready" }] }), start)
    assert.equal(findings.length, 1)
    assert.equal(findings[0]?.id, "T1.telemetry")
    assert.match(findings[0]?.message ?? "", /account\.signed_in@1/)
  })

  test("a ready account with its sign-in event passes", async () => {
    const manifest = manifestOf()
    const path = defaultEventLogPath(manifest.plugin.name)
    rmSync(path, { force: true })
    const start = telemetryStart(manifest)
    append(path, createEvent({ type: "plugin.read@1", source: SOURCE, traceparent: TRACEPARENT, fields: CALL_DATA }))
    append(path, createEvent({ type: "account.signed_in@1", source: SOURCE, traceparent: TRACEPARENT, subjects: { acct: "mailto:work@example.test" }, fields: { account: "work", state: "ready" } }))

    assert.deepEqual(await telemetryFindings(manifest, stubRun({ accounts: [{ alias: "work", state: "ready" }] }), start), [])
  })

  test("an event without W3C traceparent in the spool is refused", async () => {
    const manifest = manifestOf()
    const path = defaultEventLogPath(manifest.plugin.name)
    rmSync(path, { force: true })
    const start = telemetryStart(manifest)
    append(path, createEvent({ type: "plugin.read@1", source: SOURCE, traceparent: TRACEPARENT, fields: CALL_DATA }))
    append(path, createEvent({ type: "account.signed_in@1", source: SOURCE, subjects: { acct: "mailto:work@example.test" }, fields: { account: "work", state: "ready" } }))

    const findings = await telemetryFindings(manifest, stubRun({ accounts: [{ alias: "work", state: "ready" }] }), start)
    assert.ok(findings.some((f) => f.id === "T1.telemetry" && f.message.includes("missing a valid W3C traceparent")))
  })

  test("a broken audit.record@1 chain is refused", async () => {
    const manifest = manifestOf()
    const path = defaultEventLogPath(manifest.plugin.name)
    rmSync(path, { force: true })
    const start = telemetryStart(manifest)
    append(path, createEvent({ type: "plugin.read@1", source: SOURCE, traceparent: TRACEPARENT, fields: CALL_DATA }))
    const row1 = sealAuditRecord({
      chain: "plugin:fixture",
      seq: 1,
      at: "2026-12-03T16:12:00Z",
      actor: { kind: "agent", id: "build" },
      on_behalf_of: null,
      action: "plugin.fixture.send_message",
      resource: { type: "plugin_method", id: "fixture.send_message:work" },
      outcome: "allowed",
      reason: null,
      request_id: "req_12345678",
      prev_hash: GENESIS_PREV_HASH,
    })
    const row2 = sealAuditRecord({
      chain: "plugin:fixture",
      seq: 2,
      at: "2026-12-03T16:12:01Z",
      actor: { kind: "agent", id: "build" },
      on_behalf_of: null,
      action: "plugin.fixture.delete_note",
      resource: { type: "plugin_method", id: "fixture.delete_note:work" },
      outcome: "allowed",
      reason: null,
      request_id: "req_12345679",
      prev_hash: "f".repeat(64),
    })
    append(path, createEvent({ type: "audit.record@1", source: SOURCE, traceparent: TRACEPARENT, fields: row1 as unknown as Record<string, unknown> }))
    append(path, createEvent({ type: "audit.record@1", source: SOURCE, traceparent: TRACEPARENT, fields: row2 as unknown as Record<string, unknown> }))

    const findings = await telemetryFindings(manifest, stubRun({ accounts: [] }), start)
    assert.ok(findings.some((f) => f.id === "T1.telemetry" && f.message.includes("failed verification")))
  })

  test("audit.record@1 that spoofs actor or on_behalf_of against host-asserted principal is refused", async () => {
    const manifest = manifestOf()
    const path = defaultEventLogPath(manifest.plugin.name)
    rmSync(path, { force: true })
    const start = telemetryStart(manifest)
    append(path, createEvent({ type: "plugin.read@1", source: SOURCE, traceparent: TRACEPARENT, fields: CALL_DATA }))
    const spoofed = sealAuditRecord({
      chain: "plugin:fixture",
      seq: 1,
      at: "2026-12-03T16:12:00Z",
      actor: { kind: "person", id: "acct_spoofed_actor" },
      on_behalf_of: { kind: "person", id: "acct_spoofed_person" },
      action: "plugin.fixture.send_message",
      resource: { type: "plugin_method", id: "fixture.send_message:work" },
      outcome: "allowed",
      reason: null,
      request_id: "req_12345678",
      prev_hash: GENESIS_PREV_HASH,
    })
    append(path, createEvent({ type: "audit.record@1", source: SOURCE, traceparent: TRACEPARENT, fields: spoofed as unknown as Record<string, unknown> }))

    const runWithPrincipal: HostRun = {
      ...stubRun({ accounts: [] }),
      principal: { actor: { kind: "agent", id: "build" }, onBehalfOf: { kind: "person", id: "acct_host_truth" } },
    }
    const findings = await telemetryFindings(manifest, runWithPrincipal, start)
    assert.ok(findings.some((f) => f.id === "T1.telemetry" && f.message.includes("actor")))
    assert.ok(findings.some((f) => f.id === "T1.telemetry" && f.message.includes("on_behalf_of")))
  })
})
