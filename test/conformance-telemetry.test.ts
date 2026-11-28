import assert from "node:assert/strict"
import { appendFileSync, mkdirSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { defaultEventLogPath } from "../src/internal/data-path.ts"
import { telemetryFindings, telemetryStart } from "../src/internal/conformance/telemetry.ts"
import type { HostRun, RpcAnswer } from "../src/internal/host/index.ts"
import { readInstalledManifest, type Manifest } from "../src/manifest.ts"
import { createEvent } from "../src/telemetry.ts"

const here = dirname(fileURLToPath(import.meta.url))
const fixtureDirectory = join(here, "fixtures", "fixture-plugin")

const SOURCE = { component: "fixture", version: "1.0.0", deployment: "local" }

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

/** A host run that records its calls and answers one status list. */
function stubRun(status: unknown): HostRun {
  const calls: { method: string; ok: boolean }[] = [{ method: "status", ok: true }]
  return {
    host: "embedded-sdk",
    version: "2.4.1",
    tools: [],
    agents: [],
    asks: [],
    calls,
    async call(method: string): Promise<RpcAnswer> {
      calls.push({ method, ok: true })
      return { ok: true, output: status }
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

describe("T1.telemetry: accounts", () => {
  test("a ready account with no sign-in event is refused", async () => {
    const manifest = manifestOf()
    const path = defaultEventLogPath(manifest.plugin.name)
    rmSync(path, { force: true })
    const start = telemetryStart(manifest)
    append(path, createEvent({ type: "plugin.read", source: SOURCE, fields: CALL_DATA }))

    const findings = await telemetryFindings(manifest, stubRun({ accounts: [{ alias: "work", state: "ready" }] }), start)
    assert.equal(findings.length, 1)
    assert.equal(findings[0]?.id, "T1.telemetry")
    assert.match(findings[0]?.message ?? "", /account\.signed_in/)
  })

  test("a ready account with its sign-in event passes", async () => {
    const manifest = manifestOf()
    const path = defaultEventLogPath(manifest.plugin.name)
    rmSync(path, { force: true })
    const start = telemetryStart(manifest)
    append(path, createEvent({ type: "plugin.read", source: SOURCE, fields: CALL_DATA }))
    append(path, createEvent({ type: "account.signed_in", source: SOURCE, fields: { account: "work", state: "ready" } }))

    assert.deepEqual(await telemetryFindings(manifest, stubRun({ accounts: [{ alias: "work", state: "ready" }] }), start), [])
  })
})
