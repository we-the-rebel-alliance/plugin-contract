import assert from "node:assert/strict"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { IDENTITY_MAX, REASON_MAX } from "../src/accounts.ts"
import { evaluate, serverOf, toolAction, type PermissionRule } from "../src/access.ts"
import { runConformance, t0, t1 } from "../src/conformance.ts"
import { checkManifest, readInstalledManifest, type Manifest } from "../src/manifest.ts"
import { eventHash } from "../src/events.ts"
import { staticFindings } from "../src/internal/conformance/static.ts"
import { grantAliasFindings, GRANT_ASSERT_TIMEOUT_MS, hostRuntimeProblem, RECOMMENDED_HOST, SUPPORTED_HOST, UNSUPPORTED_HOST } from "../src/internal/conformance/host.ts"
import { EvidenceCollector } from "../src/internal/conformance/evidence.ts"
import type { AssertResult, HostRun } from "../src/internal/host/index.ts"
import { declarationFindings, optionsFindings } from "../src/internal/conformance/declaration.ts"
import { accountFindings } from "../src/internal/conformance/accounts.ts"
import { actionFindings } from "../src/internal/conformance/actions.ts"
import { busFindings, ownerConsistencyFindings, statusFindings } from "../src/internal/conformance/status.ts"
import { cursorPersistenceFindings } from "../src/internal/conformance/synthetic-checks.ts"
import { refusalFindings } from "../src/internal/conformance/shortfalls.ts"
import { grantFindings, rpcConfirmationFindings } from "../src/internal/conformance/grants.ts"
import { detailFindings, eventsFindings, probeFindings, suggestFindings } from "../src/internal/events-conformance.ts"

const here = dirname(fileURLToPath(import.meta.url))
const fixtureDirectory = join(here, "fixtures", "fixture-plugin")
const root = mkdtempSync(join(tmpdir(), "conformance-"))
after(() => rmSync(root, { recursive: true, force: true }))

let sequence = 0
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const ids = (findings: readonly { id: string }[]): string[] => findings.map((finding) => finding.id)
const errors = (findings: readonly { level: string }[]): unknown[] => findings.filter((finding) => finding.level === "error")
const nodeMajor = Number(process.versions.node.split(".")[0])
const skipHost = nodeMajor < 24 ? "the embedded host needs Node 24's explicit resource management (`await using`)" : false

/** The fixture's manifest and fixture, as the kit reads them. */
function fixture(): { manifest: Manifest; packageName: string; installed: { package: string; manifest: Manifest }; recorded: any } {
  const installed = readInstalledManifest(fixtureDirectory)
  assert.ok(installed.ok, installed.ok ? "" : installed.problems.join("\n"))
  const recorded = JSON.parse(readFileSync(join(fixtureDirectory, "fixtures", "conformance.json"), "utf8"))
  return { manifest: installed.value.manifest, packageName: installed.value.package, installed: installed.value, recorded }
}

/** A writable copy of the fixture plugin. */
function copy(): string {
  const directory = join(root, `fixture-${++sequence}`)
  cpSync(fixtureDirectory, directory, { recursive: true })
  // A fixture copy lives outside the repository: point its dist imports at this worktree's build.
  const entry = join(directory, "index.js")
  writeFileSync(entry, readFileSync(entry, "utf8").replaceAll("../../../dist/", `${join(here, "..", "dist")}/`))
  return directory
}

/** A real plugin entry built from the fixture manifest, for one broken property at a time. */
function writeCustom(directory: string, options: { readonly rules?: boolean; readonly unchecked?: boolean; readonly codemode?: boolean; readonly events?: boolean; readonly hostRange?: boolean; readonly pinned?: boolean; readonly policyBypass?: boolean; readonly id?: string; readonly missingTool?: string; readonly namespace?: string } = {}): void {
  const settings = { rules: true, unchecked: false, codemode: true, events: true, hostRange: true, pinned: true, policyBypass: false, id: "fixture", ...options }
  writeFileSync(
    join(directory, "index.js"),
    `import { readFileSync } from "node:fs"
import { effectFor, withRules } from ${JSON.stringify(join(here, "..", "dist", "access.js"))}
const manifest = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).capabilities
const settings = ${JSON.stringify(settings)}
function inRange(version) { return version === "2.6.7" }
export default {
  id: settings.id,
  async setup(context) {
    if (settings.hostRange && !inRange(context.app.version) && context.options?.allowUntestedHost !== true) throw new Error("HOST_UNTESTED: no. Next step: use 2.6.7.")
    const methods = Object.entries(manifest.methods).filter(([method]) => !method.startsWith("mcp:"))
    await context.tool.transform((tool) => {
      tool.namespace({ name: "fixture", description: settings.namespace ?? manifest.plugin.summary })
      for (const [method, item] of methods) { if (method === settings.missingTool) continue; tool.add({ name: method, description: method, input: { type: "object" }, output: { type: "object" }, options: { namespace: "fixture", permission: "fixture." + method, codemode: settings.codemode ? (item.pinned === true && settings.pinned ? { pinned: true } : true) : false }, execute: async (_input, callCtx) => { if (!settings.policyBypass) await context.permission.assert({ sessionID: callCtx.sessionID, action: "fixture." + method, resources: ["*"] }); return {} } }) }
    })
    await context.rpc.register({ id: "fixture", methods: Object.fromEntries(methods.map(([method]) => [method, { input: { type: "object" }, output: { type: "object" } }])), events: settings.events ? Object.fromEntries(Object.keys(manifest.events).map((event) => [event, { schema: { type: "object" } }])) : {} }, Object.fromEntries(methods.map(([method, item]) => [method, async (input) => { if (!settings.policyBypass && (!settings.unchecked || item.class === "read")) await context.permission.assert({ sessionID: input.sessionID ?? "ses_conformance", action: "fixture." + method, resources: ["*"] }); return { ok: true } }])))
    if (settings.rules) await context.agent.transform((agents) => { for (const agent of agents.list()) agents.update(agent.id, (info) => { const additions = [{ action: "fixture.*", resource: "*", effect: "allow" }]; for (const [method, item] of methods) { const effect = effectFor(item, context.options?.access ?? "all"); if (effect !== "allow") additions.push({ action: "fixture." + method, resource: "*", effect }) } info.permissions = withRules(info.permissions, additions) }) })
  },
}
`,
  )
}

/** A copy of the fixture whose status handler appends one raw line to the default event log. */
function writeTelemetryLine(directory: string, event: unknown): void {
  const entry = join(directory, "index.js")
  let text = readFileSync(entry, "utf8")
  text = text.replace(
    'import { readFileSync } from "node:fs"',
    'import { appendFileSync, mkdirSync, readFileSync } from "node:fs"\nimport { dirname, join } from "node:path"',
  )
  text = text.replace(
    'const manifest = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).capabilities',
    'const manifest = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).capabilities\nconst logPath = join(process.env["XDG_DATA_HOME"] || join(process.env["HOME"] || ".", ".local", "share"), "opencode", "plugin-data", manifest.plugin.name, "events.jsonl")',
  )
  const line = JSON.stringify(event)
  text = text.replace(
    '  status: { description: "Read the fixture\'s status.", input: EMPTY, output: OK, run: async () => ({ ok: true }) },',
    `  status: { description: "Read the fixture's status.", input: EMPTY, output: OK, run: async () => {\n    mkdirSync(dirname(logPath), { recursive: true })\n    appendFileSync(logPath, ${JSON.stringify(line)} + "\\n")\n    return { ok: true }\n  } },`,
  )
  writeFileSync(entry, text)
}

/** One envelope with a call's fields, or one field replaced, for a raw line a plugin should never write. */
function telemetryLine(type: string, data: Record<string, unknown>, id: string): unknown {
  return {
    specversion: "1.0",
    id,
    time: new Date().toISOString(),
    type,
    source: "plugin://fixture/1.0.0",
    traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
    data,
  }
}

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
} as const

describe("the fixture plugin, and the real host", () => {
  test("runConformance accepts the fixture", { timeout: 90_000 }, async () => {
    const report = await runConformance(fixtureDirectory)
    if (hostRuntimeProblem() === undefined) {
      assert.deepEqual(errors(report.findings), [])
      assert.equal(report.ok, true)
    } else {
      assert.equal(report.ok, false)
      assert.equal(report.findings.some((finding) => finding.id === "T1.host-unavailable" && finding.level === "error"), true)
    }
  })

  test("a malformed egress block is refused in either list, and the fixture without one conforms", async () => {
    const cases = [
      { field: "hosts", egress: { hosts: ["https://api.example.com"], authorization: [] } },
      { field: "authorization", egress: { hosts: ["api.example.com"], authorization: ["https://accounts.example.com/o/oauth2/token"] } },
    ]
    for (const { field, egress } of cases) {
      const directory = copy()
      const file = join(directory, "package.json")
      const pkg = JSON.parse(readFileSync(file, "utf8"))
      pkg.capabilities.egress = egress
      writeFileSync(file, JSON.stringify(pkg, null, 2))
      const report = await runConformance(directory, { hosts: [] })
      assert.equal(report.ok, false)
      assert.ok(
        report.findings.some((finding) => finding.id === "manifest.invalid" && finding.message.includes(`capabilities.egress.${field}[0]`)),
        report.findings.map((finding) => finding.message).join("\n"),
      )
    }
    const valid = copy()
    const validFile = join(valid, "package.json")
    const validPkg = JSON.parse(readFileSync(validFile, "utf8"))
    validPkg.capabilities.egress = { hosts: ["api.example.com"], authorization: ["accounts.example.com"] }
    writeFileSync(validFile, JSON.stringify(validPkg, null, 2))
    assert.equal((await runConformance(valid, { hosts: [] })).ok, true)
    const installed = readInstalledManifest(fixtureDirectory)
    assert.equal(installed.ok, true, installed.ok ? "" : installed.problems.join("\n"))
    if (installed.ok) assert.equal(installed.value.manifest.egress, undefined)
  })

  test("T1 loads it only on the exact supported/recommended 2.6.7 and cleanly refuses every other release", { skip: skipHost, timeout: 180_000 }, async () => {
    assert.equal(SUPPORTED_HOST, "2.6.7")
    assert.equal(RECOMMENDED_HOST, SUPPORTED_HOST)
    assert.equal(UNSUPPORTED_HOST, "2.7.0")
    assert.deepEqual(await t1(fixtureDirectory, "2.6.7"), [])
    for (const version of ["2.5.1", "2.6.4", "2.6.5", "2.6.6", "2.6.7-beta", "2.6.7+build", "2.7.0"]) {
      assert.deepEqual(await t1(fixtureDirectory, version), [], version)
    }
  })

  test("T1 records embedded-host execution without claiming a stock binary in tested", { timeout: 120_000 }, async () => {
    const report = await runConformance(fixtureDirectory)
    if (hostRuntimeProblem() !== undefined) return
    assert.equal(report.ok, true)
    assert.ok(report.checks?.includes("T1.embedded-host"), "the report names the embedded host observation")
    assert.ok(!report.checks?.includes("T1.binary-host"), "embedded T1 never claims a stock binary observation")
    const installed = readInstalledManifest(fixtureDirectory)
    assert.ok(installed.ok)
    if (installed.ok) assert.deepEqual(installed.value.manifest.plugin.host.tested, [])
  })

  test("status.host.tested must match the manifest's proven list: empty passes, a claim without proof fails", () => {
    const { manifest, recorded } = fixture()
    const status = clone(recorded.events.status)
    assert.deepEqual(statusFindings(manifest, "1.0.0", status, ["work", "personal"]), [])
    status.host.tested = ["2.6.7"]
    assert.ok(ids(statusFindings(manifest, "1.0.0", status, ["work", "personal"])).includes("status.host"))
  })

  test("T1.policies fails when a door bypasses OpenCode policies deny", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, { policyBypass: true })
    assert.ok(ids(await t1(directory, "2.6.7")).includes("T1.policies"))
  })

  test("HostRun.assert answers ok for an allow and PERMISSION_DENIED for the host's own deny", { skip: skipHost, timeout: 60_000 }, async () => {
    const { createHost } = await import("../src/internal/host/index.ts")
    const run = await createHost({ directory: fixtureDirectory, version: "2.6.7", pluginId: "fixture", options: { access: "all" } })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const allowed = await run.session([])
      assert.deepEqual(await run.assert({ sessionID: allowed, action: "fixture.status", resources: ["*"] }), { ok: true })
      // The host's deny carries no contract code of its own: the harness reads its `Permission.BlockedError` as the code.
      const denied = await run.session([{ action: "fixture.status", resource: "*", effect: "deny" }])
      const refused = await run.assert({ sessionID: denied, action: "fixture.status", resources: ["*"] })
      assert.equal(refused.ok, false)
      assert.equal(refused.ok ? "" : refused.code, "PERMISSION_DENIED")
    } finally {
      await run.close()
    }
  })

  test("T1 records the real namespace, tools, Code Mode entries and RPC events", { skip: skipHost, timeout: 90_000 }, async () => {
    const namespace = await import("../src/internal/conformance/host.ts").then((module) => module.namespaceOf(fixtureDirectory, fixture().manifest))
    assert.equal(namespace, fixture().manifest.plugin.summary)
    const inspection = await import("../src/internal/conformance/host.ts").then((module) => module.inspectHost(fixtureDirectory, fixture().manifest, "2.6.7", { accounts: ["work", "personal"], realAccounts: true, inputs: fixture().recorded.rpc.inputs }))
    assert.deepEqual(inspection.findings, [])
    assert.ok(inspection.checks?.includes("T1.policies"), "T1 records T1.policies")
    assert.ok(inspection.checks?.includes("T1.replay-safe"), "T1 records T1.replay-safe")
    assert.ok(inspection.checks?.includes("T1.rpc-confirmation"), "T1 records T1.rpc-confirmation")
    assert.ok(inspection.checks?.includes("T1.embedded-host"), "T1 names its embedded host observation")
    assert.ok(inspection.run?.tools.some((tool) => tool.permission === "fixture.pinned_status" && typeof tool.codemode === "object" && tool.codemode.pinned === true))
    assert.ok(inspection.run?.rpc?.events.includes("changed"))
    const calls = inspection.run?.calls ?? []
    for (const method of ["plan_send", "send_message", "write_note", "delete_note", "share_note"]) {
      assert.ok(calls.some((call) => call.method === method && call.ok), `${method} proved a positive operation`)
    }
    for (const method of ["send_message", "write_note", "delete_note", "share_note"]) {
      assert.ok(calls.some((call) => call.method === method && !call.ok), `${method} proved its negative RPC confirmation`)
    }
  })

  test("a plugin with no permission rules is refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, { rules: false })
    assert.ok(ids(await t1(directory, "2.6.7")).includes("T1.permissions"))
  })

  test("LD-5: a non-read RPC with an allow rule and no grant must be refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, { unchecked: true })
    assert.ok(ids(await t1(directory, "2.6.7")).includes("T1.rpc-confirmation"))
  })

  test("LD-5 direct: an allow rule is not a confirmation even when the handler asks", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, { rules: true, unchecked: false })
    const found = await t1(directory, "2.6.7")
    assert.ok(ids(found).includes("T1.rpc-confirmation"))
  })

  test("an unplannable preview is a hard T1.rpc-confirmation error, never a warning or a skip", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, { rules: true })
    const found = await t1(directory, "2.6.7")
    const confirmation = found.filter((finding) => finding.id === "T1.rpc-confirmation")
    assert.ok(confirmation.some((finding) => finding.level === "error" && /plan|valid planId/.test(finding.message)), JSON.stringify(confirmation))
    assert.equal(confirmation.some((finding) => finding.level === "warning"), false)
  })

  test("a commit that cannot complete its positive operation is a hard replay-safe error", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, { rules: true })
    const found = await t1(directory, "2.6.7")
    assert.ok(found.some((finding) => finding.id === "T1.replay-safe" && finding.level === "error" && /positive operation/.test(finding.message)))
  })

  test("a tool outside Code Mode is refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, { codemode: false })
    assert.ok(ids(await t1(directory, "2.6.7")).includes("T1.codemode"))
  })

  test("a method description that is not the live tool's is refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    const file = join(directory, "package.json")
    const pkg = JSON.parse(readFileSync(file, "utf8"))
    pkg.capabilities.methods.status.description = "Read something else."
    writeFileSync(file, JSON.stringify(pkg, null, 2))
    assert.ok(ids(await t1(directory, "2.6.7")).includes("T1.methods"))
  })

  test("a method input that is not the live tool's is refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    const file = join(directory, "package.json")
    const pkg = JSON.parse(readFileSync(file, "utf8"))
    pkg.capabilities.methods.events_list.input.properties.cursor = { type: "number" }
    writeFileSync(file, JSON.stringify(pkg, null, 2))
    assert.ok(ids(await t1(directory, "2.6.7")).includes("T1.methods"))
  })

  test("an RPC events block that does not match the manifest is refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, { events: false })
    assert.ok(ids(await t1(directory, "2.6.7")).includes("T1.events"))
  })

  test("a plugin that refuses an untested host is refused, and one that starts passes", { skip: skipHost, timeout: 120_000 }, async () => {
    const refusing = copy()
    writeCustom(refusing, { hostRange: true })
    assert.ok(ids(await t1(refusing, "2.7.0")).includes("T1.untested-host"))
    const starting = copy()
    writeCustom(starting, { hostRange: false })
    assert.equal(ids(await t1(starting, "2.7.0")).includes("T1.untested-host"), false)
  })

  test("a pinned entry that is not in the manifest, and a missing pin, are refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, { pinned: false })
    assert.ok(ids(await t1(directory, "2.6.7")).includes("T1.codemode"))
  })

  test("a pinned tool over the token budget is refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    const entry = join(directory, "index.js")
    writeFileSync(entry, readFileSync(entry, "utf8").replace('description: "Read the pinned status."', `description: "${"x".repeat(5000)}"`))
    assert.ok(ids(await t1(directory, "2.6.7")).includes("T1.pinned-budget"))
  })

  test("real account behaviour: a plugin that ignores its two aliases is refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, {})
    assert.ok(ids(await t1(directory, "2.6.7")).includes("T1.accounts"))
  })

  test("a setup error holding a secret is not printed", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeFileSync(join(directory, "index.js"), 'export default { id: "fixture", async setup() { throw new Error("ghp_0123456789abcdefghijklmnopqrstuvwxyz") } }\n')
    const found = await t1(directory, "2.6.7")
    const text = found.map((finding) => finding.message).join("\n")
    assert.ok(ids(found).includes("T1.load"))
    assert.equal(text.includes("ghp_"), false)
  })

  test("a plugin with no server entry does not load", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    rmSync(join(directory, "index.js"))
    assert.ok(ids(await t1(directory, "2.6.7")).includes("T1.load"))
  })

  test("a declared method with no tool is a doors finding", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, { missingTool: "status" })
    const found = await t1(directory, "2.6.7")
    assert.ok(found.some((finding) => finding.id === "T1.doors" && finding.path === "capabilities.methods.status"))
  })

  test("a plugin with the wrong id is refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, { id: "other" })
    assert.ok(ids(await t1(directory, "2.6.7")).includes("T1.id"))
  })

  test("record:true and no fixture is warnings only", async () => {
    const directory = copy()
    rmSync(join(directory, "fixtures"), { recursive: true, force: true })
    const report = await runConformance(directory, { hosts: [], record: true })
    assert.equal(report.ok, true)
    assert.deepEqual(errors(report.findings), [])
  })

  test("hosts: [] skips T1 with a warning", async () => {
    const report = await runConformance(fixtureDirectory, { hosts: [] })
    assert.equal(report.ok, true)
    assert.ok(ids(report.findings).includes("T1.unchecked"))
  })

  test("an identity proof error stops before inspectHost", async () => {
    const directory = copy()
    const file = join(directory, "package.json")
    const pkg = JSON.parse(readFileSync(file, "utf8"))
    pkg.capabilities.sources[0].identityService = "slack"
    writeFileSync(file, JSON.stringify(pkg, null, 2))
    // Were the host run, this missing server entry would be a T1.load finding.
    rmSync(join(directory, "index.js"))
    const report = await runConformance(directory)
    assert.equal(report.ok, false)
    assert.ok(ids(report.findings).includes("sources.service"), report.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.equal(report.findings.some((finding) => finding.id.startsWith("T1.")), false)
  })
})

describe("T1.telemetry: the catalogue test", () => {
  test("the fixture passes it, and the report names it", { timeout: 90_000 }, async () => {
    const report = await runConformance(fixtureDirectory)
    if (hostRuntimeProblem() !== undefined) return
    const telemetry = report.findings.filter((finding) => finding.id === "T1.telemetry")
    assert.deepEqual(telemetry, [])
    assert.ok(report.checks?.includes("T1.telemetry"))
  })

  test("an unknown type written during the run is refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeTelemetryLine(directory, telemetryLine("plugin.unknown@1", {}, `unknown-${++sequence}`))
    const found = await t1(directory, "2.6.7")
    const messages = found.filter((finding) => finding.id === "T1.telemetry").map((finding) => finding.message)
    assert.ok(messages.some((message) => message.includes("not in the catalogue")), messages.join("\n"))
  })

  test("a secret written during the run is refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeTelemetryLine(
      directory,
      telemetryLine("plugin.read@1", { ...CALL_DATA, account: "ghp_0123456789abcdefghijklmnopqrstuvwxyz" }, `secret-${++sequence}`),
    )
    const found = await t1(directory, "2.6.7")
    const messages = found.filter((finding) => finding.id === "T1.telemetry").map((finding) => finding.message)
    assert.ok(messages.some((message) => /secret/.test(message)), messages.join("\n"))
  })

  test("a read with no event is refused", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeCustom(directory, {})
    const found = await t1(directory, "2.6.7")
    const messages = found.filter((finding) => finding.id === "T1.telemetry").map((finding) => finding.message)
    assert.ok(messages.some((message) => message.includes("no plugin.read@1 event")), messages.join("\n"))
  })
})

describe("T0", () => {
  test("the fixture is clean", async () => {
    const found = await t0(fixtureDirectory)
    if (nodeMajor >= 24) assert.deepEqual(found, [])
    else assert.deepEqual(errors(found), [])
  })
  test("the registered namespace line is the one T0 measures, at the 400-character boundary", () => {
    const { manifest } = fixture()
    assert.deepEqual(staticFindings(fixtureDirectory, manifest, { namespace: "x".repeat(400) }), [])
    assert.ok(ids(staticFindings(fixtureDirectory, manifest, { namespace: "x".repeat(401) })).includes("T0.namespace-length"))
    assert.ok(ids(staticFindings(fixtureDirectory, manifest, { namespace: "line one\nline two" })).includes("T0.namespace-length"))
  })
  test("the namespace text loaded on the host overrides the fixture, and a long live name fails T0", { timeout: 180_000 }, async () => {
    const directory = copy()
    writeCustom(directory, { namespace: "x".repeat(401) })
    if (hostRuntimeProblem() !== undefined) return
    const report = await runConformance(directory)
    assert.ok(report.findings.some((finding) => finding.id === "T0.namespace-length" && finding.level === "error"), report.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    const good = copy()
    writeCustom(good, { namespace: "Short fixture namespace." })
    const fixtureFile = join(good, "fixtures", "conformance.json")
    const value = JSON.parse(readFileSync(fixtureFile, "utf8"))
    value.namespace = "x".repeat(401)
    writeFileSync(fixtureFile, JSON.stringify(value))
    const clean = await runConformance(good)
    assert.equal(clean.findings.some((finding) => finding.id === "T0.namespace-length"), false)
  })
  test("folded skill descriptions accept 300 characters after only the terminal break, and refuse 301 or extra lines", () => {
    const directory = copy()
    const file = join(directory, "skills", "fixture", "SKILL.md")
    const rewrite = (front: string): readonly string[] => {
      writeFileSync(file, `---\nname: fixture\n${front}\n---\n\n# Fixture\n`)
      return ids(staticFindings(directory, fixture().manifest, { namespace: "fixture" }))
    }
    assert.equal(rewrite(`description: >\n  ${"x".repeat(300)}`).includes("T0.skill-length"), false)
    assert.equal(rewrite(`description: >\n  ${"x".repeat(301)}`).includes("T0.skill-length"), true)
    assert.equal(rewrite(`description: "${"x".repeat(300)}"`).includes("T0.skill-length"), false)
    assert.equal(rewrite(`description: "${"x".repeat(301)}"`).includes("T0.skill-length"), true)
    assert.equal(rewrite("description: >\n  " + "x".repeat(60) + "\n  " + "y".repeat(60)).includes("T0.skill-length"), false)
    assert.equal(rewrite("description: |\n  first line\n  second line").includes("T0.skill-length"), true)
  })
  test("malformed or missing skill YAML front matter is refused without crashing", () => {
    const directory = copy()
    const file = join(directory, "skills", "fixture", "SKILL.md")
    const malformed = [
      `description: "unterminated`,
      "description: foo: bar",
      "description: [unclosed",
      "name: fixture\nname: duplicate\n" + "description: A fixture skill.",
      "description: >\n  line\n\tbad",
      "description: 42",
      "  description: bad indent",
    ]
    for (const body of malformed) {
      writeFileSync(file, `---\nname: fixture\n${body}\n---\n\n# Fixture\n`)
      const found = staticFindings(directory, fixture().manifest, { namespace: "fixture" })
      assert.ok(found.some((finding) => finding.id === "T0.skill-yaml" && finding.level === "error"), `${body}\n${found.map((finding) => `${finding.id}: ${finding.message}`).join("\n")}`)
    }
    writeFileSync(file, "# No front matter\n")
    assert.ok(ids(staticFindings(directory, fixture().manifest, { namespace: "fixture" })).includes("T0.skill-yaml"))
    writeFileSync(file, "---\nname: fixture\ndescription: A fixture skill.\n")
    assert.ok(ids(staticFindings(directory, fixture().manifest, { namespace: "fixture" })).includes("T0.skill-yaml"))
  })
  test("a skill directory id and declared name must both stay in the plugin namespace", () => {
    const directory = copy()
    const file = join(directory, "skills", "fixture", "SKILL.md")
    writeFileSync(file, "---\nname: fixture\n  description: >\n  Read messages.\n---\n")
    assert.ok(ids(staticFindings(directory, fixture().manifest, { namespace: "fixture" })).includes("T0.skill-yaml"))
    writeFileSync(file, "---\nname: other\ndescription: Read messages.\n---\n")
    assert.ok(ids(staticFindings(directory, fixture().manifest, { namespace: "fixture" })).includes("T0.skill-name"))
    writeFileSync(file, "---\nname: fixture-other\ndescription: Read messages.\n---\n")
    assert.ok(ids(staticFindings(directory, fixture().manifest, { namespace: "fixture" })).includes("T0.skill-name"), "the declared name must also match the directory id")
    mkdirSync(join(directory, "skills", "fixture-other"), { recursive: true })
    writeFileSync(join(directory, "skills", "fixture-other", "SKILL.md"), "---\nname: fixture-other\ndescription: Read messages.\n---\n")
    writeFileSync(file, "---\nname: fixture\ndescription: Read messages.\n---\n")
    assert.equal(ids(staticFindings(directory, fixture().manifest, { namespace: "fixture" })).includes("T0.skill-name"), false)
  })
  test("a text naming an undeclared tool is refused, and a declared mcp: tool is accepted", () => {
    const directory = copy()
    writeFileSync(join(directory, "AGENTS.md"), "Call `tools.fixture.missing_method`, then `fixture_list_files`.\n")
    const found = ids(staticFindings(directory, fixture().manifest, { namespace: "fixture" }))
    assert.ok(found.includes("T0.tools"))
    const good = copy()
    writeFileSync(join(good, "AGENTS.md"), "Call `fixture_list_files`.\n")
    assert.ok(!ids(staticFindings(good, fixture().manifest, { namespace: "fixture" })).includes("T0.tools"))
  })
  test("a declared guest tool is accepted in a skill, and an undeclared one is refused", () => {
    const directory = copy()
    writeFileSync(join(directory, "skills", "fixture", "SKILL.md"), "---\nname: fixture\ndescription: A fixture skill.\n---\nCall `fixture_done`.\n")
    const { manifest } = fixture()
    assert.ok(ids(staticFindings(directory, manifest, { namespace: "fixture" })).includes("T0.tools"))
    const declared = { ...manifest, guestTools: ["done"] }
    assert.ok(!ids(staticFindings(directory, declared, { namespace: "fixture" })).includes("T0.tools"))
  })

  test("a vendor-cased pass-through MCP tool is accepted, and warns only beside mcp:*", () => {
    const { manifest, installed } = fixture()
    const value = clone(manifest) as any
    value.methods["mcp:getJiraIssue"] = { class: "read" }
    const checked = checkManifest(value)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    const found = declarationFindings({ package: installed.package, manifest: checked.value })
    assert.deepEqual(errors(found), [])
  })

  test("a pass-through tool warns beside mcp:* only when it repeats the wildcard, and a different class or effect is kept", () => {
    const { installed } = fixture()
    const rows = (extra: Record<string, unknown>): string[] => {
      const value = clone(installed.manifest) as any
      for (const method of Object.keys(value.methods)) if (method.startsWith("mcp:")) delete value.methods[method]
      Object.assign(value.methods, { "mcp:*": { class: "read" } }, extra)
      return declarationFindings({ ...installed, manifest: value }).filter((finding) => finding.id === "methods.mcp-wildcard").map((finding) => finding.path ?? "")
    }
    assert.deepEqual(rows({ "mcp:search": { class: "read" } }), ["capabilities.methods.mcp:search"])
    assert.deepEqual(rows({ "mcp:crawl": { class: "send", effect: "ask" } }), [])
    assert.deepEqual(rows({ "mcp:research": { class: "read", effect: "ask" } }), [])
    assert.deepEqual(rows({ "mcp:extract": { class: "read", operations: ["extract"] } }), [])
    const wildcardRows = (wildcard: Record<string, unknown>, row: Record<string, unknown>): string[] => {
      const value = clone(installed.manifest) as any
      for (const method of Object.keys(value.methods)) if (method.startsWith("mcp:")) delete value.methods[method]
      Object.assign(value.methods, { "mcp:*": wildcard, "mcp:search": row })
      return declarationFindings({ ...installed, manifest: value }).filter((finding) => finding.id === "methods.mcp-wildcard").map((finding) => finding.path ?? "")
    }
    assert.deepEqual(wildcardRows({ class: "read", operations: ["a", "b"] }, { class: "read", operations: ["b", "a"] }), ["capabilities.methods.mcp:search"])
    assert.deepEqual(wildcardRows({ class: "send" }, { class: "read" }), [])
  })

  test("a pinned method without evidence is refused", () => {
    const directory = copy()
    const fixtureFile = join(directory, "fixtures", "conformance.json")
    const value = JSON.parse(readFileSync(fixtureFile, "utf8"))
    value.pinned = {}
    writeFileSync(fixtureFile, JSON.stringify(value))
    assert.ok(ids(staticFindings(directory, fixture().manifest, { namespace: "fixture" })).includes("T0.pinned"))
  })
  test("generated docs are current, and drift is refused", () => {
    const directory = copy()
    const file = join(directory, "docs", "capabilities.md")
    writeFileSync(file, "# Capabilities\n\n<!-- generated:capabilities -->\nstale\n<!-- /generated:capabilities -->\n")
    assert.ok(ids(staticFindings(directory, fixture().manifest, { namespace: "fixture" })).includes("T0.docs-capabilities"))
  })
})

describe("the declaration", () => {
  test("a write verb in a read method's name is refused, and a riskier class is never downgraded", () => {
    const { installed } = fixture()
    const bad = clone(installed.manifest) as any
    bad.methods.create_note = { class: "read", accounts: "optional" }
    assert.ok(ids(declarationFindings({ ...installed, manifest: bad })).includes("methods.class"))
    const riskier = clone(installed.manifest) as any
    riskier.methods.export_note = { class: "delete", accounts: "optional" }
    assert.ok(!ids(declarationFindings({ ...installed, manifest: riskier })).includes("methods.class"))
  })

  test("a plan must be read, and its commit must name a different method", () => {
    const { installed } = fixture()
    const value = clone(installed.manifest) as any
    value.methods.plan_send.class = "write"
    const found = ids(declarationFindings({ ...installed, manifest: value }))
    assert.ok(found.includes("methods.plans") || found.includes("methods.commits"))
  })

  test("wrong defaults for access and allowUntestedHost are errors", () => {
    const { manifest } = fixture()
    const value = clone(manifest) as any
    value.options.properties.access.default = "ask-changes"
    value.options.properties.allowUntestedHost.default = true
    const found = optionsFindings(value)
    assert.ok(ids(found).includes("options.access-default"))
    assert.ok(ids(found).includes("options.untested-default"))
    assert.ok(errors(found).length >= 2)
  })

  test("a public-suffix or shared urlHost is refused, and so is a *.github.io thumbnail", () => {
    const { installed, manifest } = fixture()
    const value = clone(manifest) as any
    value.sources[0].urlHosts = ["*.github.io", "files.example.com"]
    assert.ok(ids(declarationFindings({ ...installed, manifest: value })).includes("sources.urlHosts"))
  })

  test("an events source's urlSchemes must be lowercase, safe, distinct names (#202)", () => {
    const { installed, manifest } = fixture()
    const found = (urlSchemes: unknown) => {
      const value = clone(manifest) as any
      value.sources[0].urlSchemes = urlSchemes
      return declarationFindings({ ...installed, manifest: value }).filter((finding) => finding.id === "sources.urlSchemes")
    }
    assert.deepEqual(found(["tg"]), [])
    const forbidden = found(["javascript"])
    assert.equal(forbidden.length, 1)
    assert.equal(forbidden[0]!.level, "error")
    assert.equal(forbidden[0]!.path, "capabilities.sources.fixture.messages.urlSchemes")
    assert.match(forbidden[0]!.message, /never be declared/)
    assert.match(forbidden[0]!.fix ?? "", /lowercase scheme name/)
    assert.match(forbidden[0]!.fix ?? "", /tg/)
    assert.match(forbidden[0]!.fix ?? "", /https/)
    const https = found(["https"])
    assert.equal(https.length, 1)
    assert.match(https[0]!.message, /always allowed/)
    for (const bad of [["TG"], ["tg", "tg"], ["a", "b", "c", "d", "e", "f", "g", "h", "i"]]) {
      const findings = found(bad)
      assert.ok(findings.length > 0, JSON.stringify(bad))
      for (const finding of findings) {
        assert.equal(finding.level, "error")
        assert.equal(finding.path, "capabilities.sources.fixture.messages.urlSchemes")
        assert.match(finding.fix ?? "", /lowercase scheme name/)
        assert.match(finding.fix ?? "", /https/)
      }
    }
    for (const notList of ["tg", 42]) {
      const findings = found(notList)
      assert.equal(findings.length, 1, JSON.stringify(notList))
      assert.equal(findings[0]!.level, "error")
      assert.equal(findings[0]!.path, "capabilities.sources.fixture.messages.urlSchemes")
      assert.match(findings[0]!.message, /list of scheme names/)
    }
  })

  test("a snapshot's params are JSON Schemas and do not replace what a read already supplies", () => {
    const { installed } = fixture()
    const value = clone(installed.manifest) as any
    value.sources.push({ id: "fixture.channels", kind: "snapshot", output: "list", method: "list_channels", input: { source: "channels" }, cost: { class: "free" }, params: { sql: { type: "string", binding: { kind: "authority", capability: "query:read" } } } })
    assert.equal(ids(declarationFindings({ ...installed, manifest: value })).includes("sources.params"), false)
    value.sources.at(-1).params = {
      source: { type: "string", binding: { kind: "authority", capability: "query:read" } },
      account: { type: "string", binding: { kind: "authority", capability: "query:read" } },
    }
    assert.equal(declarationFindings({ ...installed, manifest: value }).filter((finding) => finding.id === "sources.params").length, 2)
    value.sources.at(-1).params = { sql: "not a schema" }
    const found = declarationFindings({ ...installed, manifest: value }).filter((finding) => finding.id === "sources.params")
    assert.equal(found.length, 1)
    assert.match(found[0]!.message, /JSON Schema/)
  })

  test("the package name derives from the plugin's name", () => {
    const { installed } = fixture()
    assert.ok(ids(declarationFindings({ ...installed, package: "@example/other-plugin" })).includes("names.package"))
  })

  test("source category: refuses missing classification, and refuses an unknown category (#197)", () => {
    const { installed } = fixture()
    // Fixture declares category: "chat" on fixture.messages, so declarationFindings produces no sources.category finding.
    assert.equal(declarationFindings(installed).some((finding) => finding.id === "sources.category"), false)

    // Removing category on reads: "message" with generic "Messages" label produces an error.
    const uncategorised = clone(installed.manifest) as any
    delete uncategorised.sources[0].category
    const warnFindings = declarationFindings({ ...installed, manifest: uncategorised }).filter((finding) => finding.id === "sources.category")
    assert.equal(warnFindings.length, 1)
    assert.equal(warnFindings[0]!.level, "error")

    // Ambiguous capability tokens produce a warning naming the colliding candidates.
    const ambiguous = clone(installed.manifest) as any
    delete ambiguous.sources[0].category
    ambiguous.sources[0].id = "fixture.mail-chat"
    const ambFindings = declarationFindings({ ...installed, manifest: ambiguous }).filter((finding) => finding.id === "sources.category")
    assert.equal(ambFindings.length, 1)
    assert.equal(ambFindings[0]!.level, "error")
    assert.match(ambFindings[0]!.message, /declared category/)

    // An out-of-enum category passed directly to declarationFindings is an error.
    const invalid = clone(installed.manifest) as any
    invalid.sources[0].category = "gmail"
    const errFindings = declarationFindings({ ...installed, manifest: invalid }).filter((finding) => finding.id === "sources.category")
    assert.equal(errFindings.length, 1)
    assert.equal(errFindings[0]!.level, "error")
  })
})

describe("recorded sources, accounts, status, actions and grants", () => {
  test("the fixture's pages, probe, detail and suggest are clean", () => {
    const { manifest, recorded } = fixture()
    const source = manifest.sources[0]!
    assert.ok(source.kind === "events")
    const entry = recorded.sources["fixture.messages"]
    assert.deepEqual(eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source, recorded: entry }), [])
    assert.deepEqual(probeFindings(source, entry.probe.answer, "work"), [])
    const detail = source.details?.[0]
    assert.ok(detail)
    assert.deepEqual(detailFindings(source, entry.details, "work"), [])
    assert.deepEqual(suggestFindings(source, entry.suggest.answer), [])
  })

  test("a thumbnail on a public suffix, or asked for by a source that did not declare it, is refused", () => {
    const { manifest, recorded } = fixture()
    const source = manifest.sources[0]!
    if (source.kind !== "events") throw new Error("fixture")
    const entry = clone(recorded.sources["fixture.messages"])
    entry.cases[0].answer.events[0].thumbnail = "https://user.github.io/thumb.png"
    const unsafe = clone(manifest) as any
    unsafe.sources[0].urlHosts = ["*.github.io"]
    assert.ok(ids(eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source: unsafe.sources[0], recorded: entry })).includes("pages.thumbnail"))
    const undeclared = clone(manifest) as any
    delete undeclared.sources[0].thumbnails
    const found = eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source: undeclared.sources[0], recorded: entry })
    assert.ok(ids(found).includes("pages.thumbnail"))
  })

  test("a recorded event's url must use a scheme its source declares (#202)", () => {
    const { manifest, recorded } = fixture()
    const source = manifest.sources[0]!
    if (source.kind !== "events") throw new Error("fixture")
    const entry = clone(recorded.sources["fixture.messages"])
    const event = entry.cases[0].answer.events[0]
    event.url = "tg://user?id=1"
    event.hash = eventHash(event)
    const undeclared = eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source, recorded: entry })
    assert.ok(undeclared.some((finding) => finding.level === "error" && finding.id === "pages.shape"))
    const declared = clone(manifest) as any
    declared.sources[0].urlSchemes = ["tg"]
    assert.deepEqual(eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source: declared.sources[0], recorded: entry }), [])
  })

  test("a failed entry holds the cursor, and a secret is refused", () => {
    const { manifest, recorded } = fixture()
    const source = manifest.sources[0]!
    if (source.kind !== "events") throw new Error("fixture")
    const failed = clone(recorded.sources["fixture.messages"])
    failed.cases[0].answer.failed = [{ external_id: "m-missing", code: "RATE_LIMITED" }]
    failed.cases[0].answer.cursor = "other"
    assert.ok(ids(eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source, recorded: failed })).includes("pages.cursor"))
    const secret = clone(recorded.sources["fixture.messages"])
    secret.cases[0].answer.events[0].text = "token ghp_0123456789abcdefghijklmnopqrstuvwxyz"
    assert.ok(ids(eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source, recorded: secret })).includes("pages.secrets") || ids(eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source, recorded: secret })).includes("pages.shape"))
  })

  test("an identity service is proven by an accepted page, in exactly that scheme", () => {
    const { manifest, recorded } = fixture()
    const source = manifest.sources[0]!
    if (source.kind !== "events") throw new Error("fixture")
    const entry = clone(recorded.sources["fixture.messages"])
    const declared = (service: string): any => {
      const value = clone(manifest) as any
      value.sources[0].identityService = service
      return value.sources[0]
    }
    /** The fixture's pages with every first actor moved into `scheme`, and their hashes recomputed. */
    const inScheme = (scheme: string): any => {
      const copy = clone(entry)
      for (const item of copy.cases) {
        for (const event of item.answer?.events ?? []) {
          if (Array.isArray(event.actors) && event.actors[0] !== undefined) event.actors[0].id = `${scheme}:U0123`
          event.hash = eventHash(event)
        }
      }
      return copy
    }
    // The recorded actors are `mailto:` addresses, so a `slack` declaration is not proven by them.
    const missing = eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source: declared("slack"), recorded: entry })
    assert.ok(ids(missing).includes("sources.service"))
    assert.equal(missing[0]!.path, "capabilities.sources.fixture.messages.identityService")
    assert.match(missing[0]!.fix ?? "", /slack:/)
    assert.match(missing[0]!.fix ?? "", /address-only/)
    // A page whose actors carry the scheme proves it, and only the exact scheme does: `slack-team:` is not `slack:`.
    assert.deepEqual(eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source: declared("slack"), recorded: inScheme("slack") }), [])
    const other = eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source: declared("slack"), recorded: inScheme("slack-team") })
    assert.ok(ids(other).includes("sources.service"))
    // An additional identity id in the scheme proves it too; another address-only page is a legal observation.
    const byIdentity = clone(entry)
    const identityEvent = byIdentity.cases[0].answer.events[0]
    identityEvent.actors[0].identities = [{ id: "slack:U0123", strength: "weak", basis: "fixture.profile" }]
    identityEvent.hash = eventHash(identityEvent)
    assert.deepEqual(eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source: declared("slack"), recorded: byIdentity }), [])
    // An event with no actors, or an actor that is not an object, fails pages.shape and cannot satisfy the check.
    const noActors = inScheme("slack")
    for (const item of noActors.cases) delete item.answer.events[0].actors
    const noActorFindings = eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source: declared("slack"), recorded: noActors })
    assert.ok(ids(noActorFindings).includes("pages.shape"))
    assert.ok(ids(noActorFindings).includes("sources.service"))
    const badActor = inScheme("slack")
    for (const item of badActor.cases) item.answer.events[0].actors = ["slack:U0123"]
    assert.ok(ids(eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source: declared("slack"), recorded: badActor })).includes("sources.service"))
    // A malformed page that happens to carry the scheme is not an accepted page.
    const malformed = inScheme("slack")
    for (const item of malformed.cases) item.answer.cursor = 1
    const malformedFindings = eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source: declared("slack"), recorded: malformed })
    assert.ok(ids(malformedFindings).includes("pages.shape"))
    assert.ok(ids(malformedFindings).includes("sources.service"))
    // The product form names no identity service, so it stays address-only and is not checked against an actor scheme.
    assert.deepEqual(eventsFindings({ plugin: "@we-the-rebel-alliance/fixture-plugin", source, recorded: entry }), [])
  })

  test("an identity service needs a genuine subject, rejects invalid declared subjects and permits legal address pages", () => {
    const { manifest, recorded } = fixture()
    const source = manifest.sources[0]!
    if (source.kind !== "events") throw new Error("fixture")
    const entry = clone(recorded.sources["fixture.messages"])
    const declared = (service: string): any => {
      const value = clone(manifest) as any
      value.sources[0].identityService = service
      return value.sources[0]
    }
    const hashPages = (copy: any): any => {
      for (const item of copy.cases) {
        for (const event of item.answer?.events ?? []) event.hash = eventHash(event)
      }
      return copy
    }
    const plugin = "@we-the-rebel-alliance/fixture-plugin"
    // A page with an address scheme or an email address inside the service scheme is not a provider subject.
    for (const actorId of ["slack:mailto:user@example.test", "slack:user@example.test"]) {
      const disguised = clone(entry)
      for (const item of disguised.cases) {
        for (const event of item.answer?.events ?? []) event.actors[0].id = actorId
      }
      hashPages(disguised)
      const found = eventsFindings({ plugin, source: declared("slack"), recorded: disguised })
      assert.ok(ids(found).includes("sources.service"), actorId)
    }
    // One valid provider subject proves the source; legal address-only observations on other pages do not make
    // pagination change conformance, and address-only identities never become identity proof.
    const paginated = clone(entry)
    for (const event of paginated.cases[0].answer.events) event.actors[0].id = "slack:U0123"
    hashPages(paginated)
    assert.deepEqual(eventsFindings({ plugin, source: declared("slack"), recorded: paginated }), [])
    const addressIdentity = clone(entry)
    for (const item of addressIdentity.cases) {
      for (const event of item.answer?.events ?? []) {
        event.actors[0].identities = [{ id: "mailto:guest@example.test", strength: "strong", basis: "fixture.profile" }]
      }
    }
    hashPages(addressIdentity)
    assert.ok(ids(eventsFindings({ plugin, source: declared("slack"), recorded: addressIdentity })).includes("sources.service"))
    // Every declared subject in the scheme must be valid, even beside a valid one: empty, malformed and mislabelled
    // addresses fail on any page.
    for (const actorId of ["slack:", "slack:bad subject", "slack:mailto:user@example.test", "slack:user@example.test"]) {
      const invalidAlongside = clone(paginated)
      for (const event of invalidAlongside.cases[1].answer.events) event.actors[0].id = actorId
      hashPages(invalidAlongside)
      const found = eventsFindings({ plugin, source: declared("slack"), recorded: invalidAlongside })
      assert.ok(ids(found).includes("sources.service"), actorId)
    }
    // An email-basis identity claimed in the declared scheme is an invalid declared subject, even beside a valid one.
    const emailBasis = clone(entry)
    for (const item of emailBasis.cases) {
      for (const event of item.answer?.events ?? []) {
        event.actors[0].identities = [{ id: "slack:U0123", strength: "strong", basis: "slack.profile.email" }]
      }
    }
    hashPages(emailBasis)
    assert.ok(ids(eventsFindings({ plugin, source: declared("slack"), recorded: emailBasis })).includes("sources.service"))
    const emailBasisAlongside = clone(paginated)
    for (const event of emailBasisAlongside.cases[0].answer.events) {
      event.actors[0].identities = [{ id: "slack:U0124", strength: "strong", basis: "slack.profile.email" }]
    }
    hashPages(emailBasisAlongside)
    assert.ok(ids(eventsFindings({ plugin, source: declared("slack"), recorded: emailBasisAlongside })).includes("sources.service"))
    // A non-email additional identity in the exact scheme proves it, opaque provider subjects keep every byte after
    // the first colon, and an empty collection while recording is only a missing-recording warning.
    const identityProof = clone(entry)
    for (const item of identityProof.cases) {
      for (const event of item.answer?.events ?? []) {
        event.actors[0].identities = [{ id: "slack:U0123", strength: "weak", basis: "fixture.profile" }]
      }
    }
    hashPages(identityProof)
    assert.deepEqual(eventsFindings({ plugin, source: declared("slack"), recorded: identityProof }), [])
    const opaque = clone(entry)
    for (const item of opaque.cases) {
      for (const event of item.answer?.events ?? []) event.actors[0].id = "provider:urn:example:123"
    }
    hashPages(opaque)
    assert.deepEqual(eventsFindings({ plugin, source: declared("provider"), recorded: opaque }), [])
    // An address-only actor remains a legitimate observation on a page that also proves a provider subject.
    const mixedActors = clone(entry)
    for (const item of mixedActors.cases) {
      for (const event of item.answer?.events ?? []) {
        event.actors[0].id = "slack:U0123"
        event.actors.push({ role: "to", id: "mailto:guest@example.test", name: "Guest" })
      }
    }
    hashPages(mixedActors)
    assert.deepEqual(eventsFindings({ plugin, source: declared("slack"), recorded: mixedActors }), [])
    const collecting = eventsFindings({ plugin, source: declared("slack"), recorded: {}, record: true })
    assert.equal(errors(collecting).length, 0)
    assert.ok(collecting.some((finding) => finding.id === "pages.recorded" && finding.level === "warning"))
  })

  test("an identity service requires recorded cases and valid subjects on detail pages", async () => {
    const { manifest, recorded } = fixture()
    const source = manifest.sources[0]!
    if (source.kind !== "events") throw new Error("fixture")
    const plugin = "@we-the-rebel-alliance/fixture-plugin"
    const declared = (service: string): any => {
      const value = clone(manifest) as any
      value.sources[0].identityService = service
      return value.sources[0]
    }
    const slack = declared("slack")
    const entry = clone(recorded.sources["fixture.messages"])
    for (const empty of [{}, { cases: [] }]) {
      const found = eventsFindings({ plugin, source: slack, recorded: empty })
      assert.ok(found.some((finding) => finding.level === "error" && finding.id === "sources.service"), JSON.stringify(empty))
    }
    assert.equal(eventsFindings({ plugin, source, recorded: {} }).some((finding) => finding.id === "sources.service"), false)
    // A valid feed page proves the service, so an invalid detail subject is the only reason the detail fails.
    const feedProof = clone(entry)
    for (const item of feedProof.cases) {
      for (const event of item.answer?.events ?? []) event.actors[0].id = "slack:U0123"
      for (const event of item.answer?.events ?? []) event.hash = eventHash(event)
    }
    assert.deepEqual(eventsFindings({ plugin, source: slack, recorded: feedProof }), [])
    const detailsWith = (mutate: (event: any) => void): any => {
      const copy = clone(feedProof)
      const event = copy.details[0].answer.events[0]
      mutate(event)
      event.hash = eventHash(event)
      return copy.details
    }
    for (const id of ["slack:", "slack:mailto:user@example.test", "slack:user@example.test"]) {
      const found = detailFindings(slack, detailsWith((event) => (event.actors[0].id = id)), "work")
      assert.ok(found.some((finding) => finding.level === "error" && finding.id === "sources.service"), id)
    }
    const emailBasis = detailFindings(
      slack,
      detailsWith((event) => {
        event.actors[0].identities = [{ id: "slack:U0124", strength: "strong", basis: "slack.profile.email" }]
      }),
      "work",
    )
    assert.ok(emailBasis.some((finding) => finding.level === "error" && finding.id === "sources.service"))
    // Opaque provider subjects keep every byte after the first colon.
    const provider = declared("provider")
    assert.deepEqual(detailFindings(provider, detailsWith((event) => (event.actors[0].id = "provider:urn:example:123")), "work"), [])
    // An address-only detail observation stays legal when the feed independently proves the service.
    assert.deepEqual(detailFindings(slack, detailsWith((event) => (event.actors[0].id = "mailto:guest@example.test")), "work"), [])
    // A missing recording or empty cases produces sources.service and stops before host access.
    for (const variant of ["missing", "empty"]) {
      const directory = copy()
      const packageFile = join(directory, "package.json")
      const pkg = JSON.parse(readFileSync(packageFile, "utf8"))
      pkg.capabilities.sources[0].identityService = "slack"
      writeFileSync(packageFile, JSON.stringify(pkg, null, 2))
      const fixtureFile = join(directory, "fixtures", "conformance.json")
      const value = JSON.parse(readFileSync(fixtureFile, "utf8"))
      if (variant === "missing") delete value.sources["fixture.messages"]
      else value.sources["fixture.messages"] = { cases: [] }
      writeFileSync(fixtureFile, JSON.stringify(value, null, 2))
      rmSync(join(directory, "index.js"))
      const report = await runConformance(directory)
      assert.equal(report.ok, false, variant)
      assert.ok(ids(report.findings).includes("sources.service"), report.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
      assert.equal(report.findings.some((finding) => finding.id.startsWith("T1.")), false, variant)
    }
    // During recording, missing or empty identity recordings stay warning-only so they can be bootstrapped.
    for (const variant of ["missing", "empty"]) {
      const directory = copy()
      const packageFile = join(directory, "package.json")
      const pkg = JSON.parse(readFileSync(packageFile, "utf8"))
      pkg.capabilities.sources[0].identityService = "slack"
      writeFileSync(packageFile, JSON.stringify(pkg, null, 2))
      const fixtureFile = join(directory, "fixtures", "conformance.json")
      const value = JSON.parse(readFileSync(fixtureFile, "utf8"))
      if (variant === "missing") delete value.sources["fixture.messages"]
      else value.sources["fixture.messages"] = { cases: [] }
      writeFileSync(fixtureFile, JSON.stringify(value, null, 2))
      const report = await runConformance(directory, { hosts: [], record: true })
      assert.equal(errors(report.findings).length, 0, `${variant}: ${report.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n")}`)
      assert.equal(ids(report.findings).includes("sources.service"), false, variant)
    }
    // A valid feed proof does not hide an invalid declared subject on a detail answer page.
    const detailDirectory = copy()
    const packageFile = join(detailDirectory, "package.json")
    const pkg = JSON.parse(readFileSync(packageFile, "utf8"))
    pkg.capabilities.sources[0].identityService = "slack"
    writeFileSync(packageFile, JSON.stringify(pkg, null, 2))
    const fixtureFile = join(detailDirectory, "fixtures", "conformance.json")
    const value = JSON.parse(readFileSync(fixtureFile, "utf8"))
    for (const item of value.sources["fixture.messages"].cases) {
      for (const event of item.answer?.events ?? []) {
        event.actors[0].id = "slack:U0123"
        event.hash = eventHash(event)
      }
    }
    const detailEvent = value.sources["fixture.messages"].details[0].answer.events[0]
    detailEvent.actors[0].id = "slack:mailto:user@example.test"
    detailEvent.hash = eventHash(detailEvent)
    writeFileSync(fixtureFile, JSON.stringify(value, null, 2))
    rmSync(join(detailDirectory, "index.js"))
    const detailReport = await runConformance(detailDirectory)
    assert.equal(detailReport.ok, false)
    assert.ok(ids(detailReport.findings).includes("sources.service"), detailReport.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.equal(detailReport.findings.some((finding) => finding.id.startsWith("T1.")), false)

    // Neither a contradictory refusal nor a stale detail declaration exempts the recorded answer.
    for (const variant of ["detail-refusal", "unknown-detail", "removed-details", "page-refusal"]) {
      const current = clone(value)
      const source = current.sources["fixture.messages"]
      const detail = source.details[0]
      if (variant === "detail-refusal") detail.expect = "PERMISSION_DENIED"
      if (variant === "unknown-detail") detail.id = "unlisted"
      if (variant === "removed-details") {
        const updated = clone(pkg)
        delete updated.capabilities.sources[0].details
        writeFileSync(packageFile, JSON.stringify(updated))
      } else {
        writeFileSync(packageFile, JSON.stringify(pkg))
      }
      if (variant === "page-refusal") {
        source.cases.push({ name: "refused", expect: { refuses: "PERMISSION_DENIED: Out of scope." }, answer: detail.answer })
        source.details = []
      }
      writeFileSync(fixtureFile, JSON.stringify(current))
      const report = await runConformance(detailDirectory)
      assert.ok(ids(report.findings).includes("sources.service"), `${variant}: ${ids(report.findings).join(", ")}`)
      assert.equal(report.findings.some((finding) => finding.id === "sources.service" && finding.message.includes("user@example.test")), false)
      assert.equal(report.findings.some((finding) => finding.id.startsWith("T1.")), false, variant)
      assert.ok(ids(report.findings).includes(variant === "page-refusal" ? "pages.answer" : variant === "detail-refusal" ? "details.answer" : "details.declared"))
    }
  })

  test("one alias, the wrong refusal codes, and no cursor are refused", () => {
    const { manifest, recorded } = fixture()
    const one = clone(recorded.accounts)
    one.aliases = ["work"]
    assert.ok(ids(accountFindings(manifest, one)).includes("accounts.aliases"))
    const wrong = clone(recorded.accounts)
    wrong.required.code = "INPUT_INVALID"
    wrong.unknown.code = "INPUT_INVALID"
    wrong.cursors = []
    const found = ids(accountFindings(manifest, wrong))
    assert.ok(found.includes("accounts.required"))
    assert.ok(found.includes("accounts.unknown"))
    assert.ok(found.includes("accounts.cursors"))
  })

  test("a plugin with no cursor-bearing source is not asked for a cursor", () => {
    const { manifest, recorded } = fixture()
    const without = clone(recorded.accounts)
    without.cursors = []
    // The fixture declares an events source, so the recording must carry a cursor.
    assert.ok(ids(accountFindings(manifest, without)).includes("accounts.cursors"))
    // A plugin with no source has nothing to page.
    const noSources = clone(manifest) as any
    noSources.sources = []
    assert.ok(!ids(accountFindings(noSources, without)).includes("accounts.cursors"))
    const eventHint = accountFindings(manifest, undefined).find((finding) => finding.id === "accounts.recorded")
    const sourceHint = accountFindings(noSources, undefined).find((finding) => finding.id === "accounts.recorded")
    assert.match(eventHint?.fix ?? "", /cursor/)
    assert.equal(sourceHint?.fix?.includes("cursor") ?? false, false)
    // A snapshot returns the latest state, not a page: it has no cursor either.
    const snapshotOnly = clone(manifest) as any
    snapshotOnly.sources = [{ id: "fixture.messages", kind: "snapshot", method: "events_list", output: "agenda", cost: { class: "free" } }]
    assert.ok(!ids(accountFindings(snapshotOnly, without)).includes("accounts.cursors"))
  })

  test("the two-alias rule still refuses a local account with one recorded alias (#154)", () => {
    const { manifest, recorded } = fixture()
    const local = clone(manifest) as any
    local.accounts.via = "local"
    const one = clone(recorded.accounts)
    one.aliases = ["work"]
    one.cursors = []
    const single = ids(accountFindings(local, one))
    assert.ok(single.includes("accounts.aliases"), "a local plugin with one alias is still asked for two")
    assert.ok(!single.includes("accounts.local"), "one alias is not more than a local plugin has")
    // Two aliases keep the two-alias rule satisfied and are refused as a local plugin: no path exempts it, which is
    // why #154 omits `account` rather than declaring a local account.
    assert.ok(ids(accountFindings(local, recorded.accounts)).includes("accounts.local"))
  })

  test("events, status and actions are declared and recorded", () => {
    const { manifest, recorded } = fixture()
    const missing = clone(recorded.events)
    missing.emitted = ["changed"]
    assert.ok(ids(busFindings(manifest, missing)).includes("events.emitted"))
    const status = clone(recorded.events.status)
    status.name = "other"
    status.accounts = []
    assert.ok(ids(statusFindings(manifest, "1.0.0", status, ["work", "personal"])).includes("status.name"))
    const action = clone(recorded.actions)
    action[0].preview = undefined
    assert.ok(ids(actionFindings(manifest, action)).includes("actions.recorded"))
  })

  test("reversible actions need an exact, independent undo proof, including local actions", () => {
    const base = fixture().manifest
    const value = clone(base) as any
    value.methods.plan_remove = { class: "read", plans: true, accounts: "none" }
    value.methods.remove_message = { class: "delete", commits: "plan_remove", accounts: "none" }
    value.actions = [
      {
        id: "fixture.messages.send",
        effects: ["local"],
        title: "Local save",
        description: "Save locally.",
        reversible: true,
        undo: "fixture.messages.remove",
        preview: "plan_send",
        commit: "send_message",
        input: { type: "object" },
        output: { type: "object" },
      },
      {
        id: "fixture.messages.remove",
        effects: ["local"],
        title: "Remove local save",
        description: "Remove the local save.",
        reversible: false,
        preview: "plan_remove",
        commit: "remove_message",
        input: { type: "object" },
        output: { type: "object" },
      },
    ]
    const checked = checkManifest(value)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    const reversible = checked.value
    const proof = {
      id: "fixture.messages.send",
      preview: { answer: { output: {}, trust: "untrusted" } },
      commit: { answer: { ok: true } },
      undo: {
        action: "fixture.messages.remove",
        observer: "events_list",
        input: { source: "messages" },
        before: { messages: ["draft"] },
        after: { messages: ["draft", "saved"] },
        restored: { messages: ["draft"] },
      },
    }
    assert.deepEqual(actionFindings(reversible, [proof]), [])
    // Missing proof on a local reversible action is an error, and a warning while recording.
    const noUndo = clone(proof)
    delete (noUndo as any).undo
    assert.ok(ids(actionFindings(reversible, [noUndo])).includes("actions.undo"))
    const recording = actionFindings(reversible, [noUndo], { record: true })
    assert.equal(errors(recording).length, 0)
    assert.ok(recording.some((finding) => finding.id === "actions.recorded" && finding.level === "warning"))
    // The proof must bind the exact declared inverse and an independent plain read.
    const wrongAction = clone(proof) as any
    wrongAction.undo.action = "fixture.messages.send"
    assert.ok(ids(actionFindings(reversible, [wrongAction])).includes("actions.undo"))
    const wrongObserver = clone(proof) as any
    wrongObserver.undo.observer = "plan_send"
    assert.ok(ids(actionFindings(reversible, [wrongObserver])).includes("actions.undo"))
    const writeObserver = clone(proof) as any
    writeObserver.undo.observer = "write_note"
    assert.ok(ids(actionFindings(reversible, [writeObserver])).includes("actions.undo"))
    // No change after commit, no restoration, or empty evidence is refused.
    const noChange = clone(proof) as any
    noChange.undo.after = clone(proof.undo.before)
    assert.ok(ids(actionFindings(reversible, [noChange])).includes("actions.undo"))
    const notRestored = clone(proof) as any
    notRestored.undo.restored = { messages: ["draft", "saved"] }
    assert.ok(ids(actionFindings(reversible, [notRestored])).includes("actions.undo"))
    const vacuous = clone(proof) as any
    vacuous.undo.before = {}
    vacuous.undo.after = { messages: ["saved"] }
    vacuous.undo.restored = {}
    assert.ok(ids(actionFindings(reversible, [vacuous])).includes("actions.undo"))
    const empty = clone(proof) as any
    empty.undo.before = {}
    empty.undo.after = {}
    empty.undo.restored = {}
    assert.ok(ids(actionFindings(reversible, [empty])).includes("actions.undo"))
    const missingEvidence = clone(proof) as any
    delete missingEvidence.undo.restored
    assert.ok(ids(actionFindings(reversible, [missingEvidence])).includes("actions.undo"))
    // A non-local reversible action needs the same proof in addition to its preview and commit.
    const nonLocal = clone(reversible) as any
    nonLocal.actions[0].effects = ["notify"]
    assert.ok(ids(actionFindings(nonLocal, [noUndo])).includes("actions.undo"))
    assert.deepEqual(actionFindings(nonLocal, [proof]), [])
    // A non-reversible action cannot record an undo proof.
    const plainAction = clone(base) as any
    plainAction.actions[0].effects = ["notify"]
    assert.ok(ids(actionFindings(plainAction, [proof])).includes("actions.undo"))
  })

  test("a code that leads status.nextStep is in the contract's table or declared in capabilities.errors", () => {
    const { manifest, recorded } = fixture()
    const withNext = (nextStep: string | null) => ({ ...clone(recorded.events.status), nextStep })
    const own = "SKILLS_INVALID: A bundled skill is missing. Next step: Reinstall the plugin."
    assert.deepEqual(statusFindings(manifest, "1.0.0", withNext("NEEDS_SIGN_IN: Sign in. Next step: Sign in again."), ["work", "personal"]), [])
    assert.deepEqual(statusFindings(manifest, "1.0.0", withNext("Sign in to the account that needs it."), ["work", "personal"]), [])
    assert.deepEqual(statusFindings(manifest, "1.0.0", withNext(null), ["work", "personal"]), [])
    assert.ok(ids(statusFindings(manifest, "1.0.0", withNext(own), ["work", "personal"])).includes("status.code"))
    const declared = { ...manifest, errors: { SKILLS_INVALID: { surface: "status", meaning: "a bundled skill is missing" } } } as Manifest
    assert.deepEqual(statusFindings(declared, "1.0.0", withNext(own), ["work", "personal"]), [])
  })

  test("a redacted reason on a not-ready account is accepted; an oversized, non-string or unknown field is refused", () => {
    const { manifest, recorded } = fixture()
    const status = clone(recorded.events.status)
    const account = status.accounts.find((entry: { alias: string }) => entry.alias === "work")
    assert.ok(account, "the fixture records the work account")
    account.state = "needs_sign_in"
    account.reason = "The sign-in expired; sign in again."
    assert.deepEqual(statusFindings(manifest, "1.0.0", status, ["work", "personal"]), [])

    const long = clone(status)
    long.accounts.find((entry: { alias: string }) => entry.alias === "work").reason = "x".repeat(REASON_MAX + 1)
    assert.ok(ids(statusFindings(manifest, "1.0.0", long, ["work", "personal"])).includes("status.accounts"))

    const notString = clone(status)
    notString.accounts.find((entry: { alias: string }) => entry.alias === "work").reason = 42
    assert.ok(ids(statusFindings(manifest, "1.0.0", notString, ["work", "personal"])).includes("status.accounts"))

    const unknown = clone(status)
    unknown.accounts.find((entry: { alias: string }) => entry.alias === "work").extra = "x"
    assert.ok(ids(statusFindings(manifest, "1.0.0", unknown, ["work", "personal"])).includes("status.accounts"))
  })

  test("a recorded SCOPE_MISSING carries its account and a shortfall whose fix is one of the four", () => {
    const { manifest, recorded } = fixture()
    const aliases = recorded.accounts.aliases as string[]
    const shortfall = { what: "Fixture: change a message", fix: "sign_in", signIn: { access: "write" } }
    const valid = [{ method: "send_message", account: "work", code: "SCOPE_MISSING", shortfall }]
    assert.deepEqual(refusalFindings(manifest, valid, aliases), [])
    assert.ok(ids(refusalFindings(manifest, [{ ...valid[0], shortfall: undefined }], aliases)).includes("refusals.shortfall"))
    assert.ok(ids(refusalFindings(manifest, [{ ...valid[0], shortfall: { ...shortfall, fix: "retry" } }], aliases)).includes("refusals.shortfall"))
    assert.ok(ids(refusalFindings(manifest, [{ ...valid[0], shortfall: { what: "x".repeat(REASON_MAX + 1), fix: "none" } }], aliases)).includes("refusals.shortfall"))
    assert.ok(ids(refusalFindings(manifest, [{ ...valid[0], account: "nobodyhere" }], aliases)).includes("refusals.account"))
    assert.ok(ids(refusalFindings(manifest, [{ ...valid[0], method: "status" }], aliases)).includes("refusals.method"))
    assert.ok(ids(refusalFindings(manifest, [{ ...valid[0], code: "NOT_A_CODE" }], aliases)).includes("refusals.code"))
    assert.ok(ids(refusalFindings(manifest, [{ ...valid[0], code: "PERMISSION_DENIED" }], aliases)).includes("refusals.code"))
  })

  test("an account may list what it cannot do yet; an empty list or a fix outside the four is refused", () => {
    const { manifest, recorded } = fixture()
    const valid = clone(recorded.events.status)
    const account = valid.accounts.find((entry: { alias: string }) => entry.alias === "work")
    assert.ok(account, "the fixture records the work account")
    account.shortfalls = [{ what: "Fixture: change a message", fix: "sign_in", signIn: { access: "write" } }]
    assert.deepEqual(statusFindings(manifest, "1.0.0", valid, ["work", "personal"]), [])

    const empty = clone(valid)
    empty.accounts.find((entry: { alias: string }) => entry.alias === "work").shortfalls = []
    assert.ok(ids(statusFindings(manifest, "1.0.0", empty, ["work", "personal"])).includes("status.shortfalls"))

    const retry = clone(valid)
    retry.accounts.find((entry: { alias: string }) => entry.alias === "work").shortfalls[0].fix = "retry"
    assert.ok(ids(statusFindings(manifest, "1.0.0", retry, ["work", "personal"])).includes("status.shortfalls"))

    const long = clone(valid)
    long.accounts.find((entry: { alias: string }) => entry.alias === "work").shortfalls[0].what = "x".repeat(REASON_MAX + 1)
    assert.ok(ids(statusFindings(manifest, "1.0.0", long, ["work", "personal"])).includes("status.shortfalls"))
  })

  test("an alias may name every credential it holds, with at most one active", () => {
    const { manifest, recorded } = fixture()
    const status = clone(recorded.events.status)
    const accountOf = (value: any): any => value.accounts.find((entry: { alias: string }) => entry.alias === "work")
    assert.deepEqual(statusFindings(manifest, "1.0.0", status, ["work", "personal"]), [])

    const byServer = clone(status)
    const server = accountOf(byServer)
    delete server.integrationID
    server.server = "fixture-work"
    assert.deepEqual(statusFindings(manifest, "1.0.0", byServer, ["work", "personal"]), [])

    const breaks: readonly (readonly [string, (entry: any) => void])[] = [
      ["an empty credential list", (entry) => (entry.credentials = [])],
      ["a credential list that is not a list", (entry) => (entry.credentials = "cred_01")],
      ["two active credentials", (entry) => (entry.credentials[1].active = true)],
      ["a repeated credential id", (entry) => (entry.credentials[1].credentialID = entry.credentials[0].credentialID)],
      ["a missing credential id", (entry) => delete entry.credentials[0].credentialID],
      ["an empty credential id", (entry) => (entry.credentials[0].credentialID = "")],
      ["a non-string credential id", (entry) => (entry.credentials[0].credentialID = 42)],
      ["a missing active", (entry) => delete entry.credentials[0].active],
      ["a non-boolean active", (entry) => (entry.credentials[0].active = "yes")],
      ["a non-string email", (entry) => (entry.credentials[0].email = false)],
      ["an empty workspace", (entry) => (entry.credentials[0].workspace = "")],
      ["an overlong user", (entry) => (entry.credentials[0].user = "x".repeat(IDENTITY_MAX + 1))],
      ["an unknown credential field", (entry) => (entry.credentials[0].extra = "x")],
      ["an overlong integration id", (entry) => (entry.integrationID = "x".repeat(IDENTITY_MAX + 1))],
      ["a multi-line server", (entry) => {
        delete entry.integrationID
        entry.server = "two\nlines"
      }],
    ]
    for (const [what, change] of breaks) {
      const broken = clone(status)
      change(accountOf(broken))
      assert.ok(ids(statusFindings(manifest, "1.0.0", broken, ["work", "personal"])).includes("status.accounts"), what)
    }
  })

  test("the grant recording verifies, and a missing negative case is refused", async () => {
    const { manifest, recorded } = fixture()
    assert.deepEqual(await grantFindings(manifest, recorded.grants), [])
    const missing = clone(recorded.grants)
    missing.cases = missing.cases.filter((entry: { name: string }) => entry.name !== "replayed")
    assert.ok(ids(await grantFindings(manifest, missing)).includes("grants.cases"))
  })

  test("a recorded non-read RPC refusal carries PERMISSION_DENIED", () => {
    const { manifest } = fixture()
    const found = rpcConfirmationFindings(manifest, { calls: [{ method: "write_note", ask: "denied", expect: { code: "UNAVAILABLE" } }] })
    assert.ok(ids(found).includes("rpc.confirmation"))
  })
})

describe("T1.grant-alias: the deny side is exactly PERMISSION_DENIED, and never a hang", () => {
  interface FenceCase {
    readonly operation: string
    readonly byAlias: Readonly<Record<string, string>>
  }
  /** The mcp example's fence: two aliases, each own MCP server, and every non-ask bare operation the grant names. */
  let fence: { manifest: Manifest; aliases: readonly string[]; allowed: string; denied: string; cases: readonly FenceCase[] } | undefined
  function fenceOf(): { manifest: Manifest; aliases: readonly string[]; allowed: string; denied: string; cases: readonly FenceCase[] } {
    if (fence !== undefined) return fence
    const installed = readInstalledManifest(join(here, "..", "examples", "mcp"))
    assert.ok(installed.ok, installed.ok ? "" : installed.problems.join("\n"))
    const manifest = installed.value.manifest
    const aliases = ["work", "personal"] as const
    const sources = manifest.sources.filter((entry) => (entry.operations ?? []).some((operation) => !operation.includes(".")))
    const operations = [...new Set(sources.flatMap((source) => (source.operations ?? []).filter((operation) => !operation.includes(".")).map(String)))]
    assert.ok(operations.length >= 1, "the mcp example declares a source with a bare MCP operation")
    const work = serverOf(manifest.plugin.name, aliases[0], aliases)
    const personal = serverOf(manifest.plugin.name, aliases[1], aliases)
    assert.ok(work.ok && personal.ok)
    const cases = operations
      .filter((operation) => (manifest.methods[`mcp:${operation}`] ?? manifest.methods["mcp:*"])?.effect !== "deny")
      .filter((operation) => (manifest.methods[`mcp:${operation}`] ?? manifest.methods["mcp:*"])?.effect !== "ask")
      .map((operation) => ({
        operation,
        byAlias: { work: toolAction(work.value, operation), personal: toolAction(personal.value, operation) },
      }))
    assert.ok(cases.length >= 1)
    const first = cases[0]!
    fence = { manifest, aliases, allowed: first.byAlias["work"]!, denied: first.byAlias["personal"]!, cases }
    return fence
  }

  /** The host a grant-alias check reads: unique sessions carry the real fence rules into the scripted assert answers. */
  function stubRun(assert: (input: { readonly sessionID: string; readonly action: string; readonly resources?: readonly string[] | undefined }, rules: readonly PermissionRule[]) => AssertResult | Promise<AssertResult>): HostRun {
    const sessions = new Map<string, readonly PermissionRule[]>()
    let next = 0
    return {
      host: "embedded-sdk",
      version: "2.6.7",
      tools: [],
      agents: [],
      asks: [],
      promptedAsks: [],
      providerRefusals: [],
      calls: [],
      call: async () => ({ ok: false, code: "UNAVAILABLE", message: "the stub has no RPC" }),
      invokeTool: async () => ({ ok: false, code: "UNAVAILABLE", message: "the stub has no tool" }),
      session: async (rules) => {
        const id = `ses_grant_alias_${++next}`
        sessions.set(id, rules)
        return id
      },
      assert: async (input) => assert(input, sessions.get(input.sessionID) ?? []),
      close: async () => {},
    }
  }

  test("a leaky host that allows the other alias's tool is a T1.grant-alias error", async () => {
    const { manifest, aliases, cases, denied } = fenceOf()
    const evidence = new EvidenceCollector({ directory: fixtureDirectory })
    const found = await grantAliasFindings(manifest, stubRun(async () => ({ ok: true })), aliases, false, [], evidence)
    assert.equal(found.length, cases.length * aliases.length * (aliases.length - 1))
    assert.ok(found.every((finding) => finding.id === "T1.grant-alias"))
    assert.ok(found.some((finding) => new RegExp(`allows personal's tool ${denied}`).test(finding.message)))
    assert.ok(found.some((finding) => /allows work's tool/.test(finding.message)))
    assert.equal(evidence.entries.filter((entry) => entry.probe.startsWith("cross:") && entry.status === "failed").length, cases.length * aliases.length * (aliases.length - 1))
    assert.equal(evidence.entries.filter((entry) => entry.probe.startsWith("own:") && entry.status === "measured").length, cases.length * aliases.length)
  })

  test("a host that asks never answers: the check reports TIMEOUT after its bound instead of hanging", async () => {
    const { manifest, aliases, cases } = fenceOf()
    const run = stubRun((input, rules) => (evaluate(rules, input.action, "*") === "allow" ? Promise.resolve({ ok: true }) : new Promise<AssertResult>(() => {})))
    const assertTimeoutMs = 20
    const started = Date.now()
    const evidence = new EvidenceCollector({ directory: fixtureDirectory })
    const found = await grantAliasFindings(manifest, run, aliases, false, [], evidence, { assertTimeoutMs })
    const elapsed = Date.now() - started
    assert.equal(found.length, cases.length * aliases.length * (aliases.length - 1))
    assert.ok(found.every((finding) => finding.id === "T1.grant-alias" && /TIMEOUT/.test(finding.message) && new RegExp(`within ${assertTimeoutMs} ms`).test(finding.message)), JSON.stringify(found))
    assert.ok(found.some((finding) => /personal's tool/.test(finding.message)))
    assert.ok(found.some((finding) => /work's tool/.test(finding.message)))
    assert.ok(elapsed >= assertTimeoutMs, `the check waited ${elapsed} ms for the host's bounded answer`)
    assert.ok(elapsed < assertTimeoutMs * (found.length + 2) + 500, `the check did not hang: ${elapsed} ms`)
    assert.equal(evidence.entries.filter((entry) => entry.probe.startsWith("cross:") && entry.status === "failed" && entry.failureCode === "TIMEOUT").length, found.length)
  })

  test("a host that denies the other alias with PERMISSION_DENIED passes", async () => {
    const { manifest, aliases, cases } = fenceOf()
    const run = stubRun(async (input, rules) => (evaluate(rules, input.action, "*") === "allow" ? { ok: true } : { ok: false, code: "PERMISSION_DENIED", message: "Permission denied" }))
    const evidence = new EvidenceCollector({ directory: fixtureDirectory })
    assert.deepEqual(await grantAliasFindings(manifest, run, aliases, false, [], evidence), [])
    assert.equal(evidence.entries.length, cases.length * aliases.length * aliases.length)
    assert.ok(evidence.entries.every((entry) => entry.status === "measured"))
  })

  test("a deny with another code is a finding: only PERMISSION_DENIED proves the fence", async () => {
    const { manifest, aliases, cases } = fenceOf()
    const run = stubRun(async (input, rules) => (evaluate(rules, input.action, "*") === "allow" ? { ok: true } : { ok: false, code: "UNAVAILABLE", message: "the tool failed" }))
    const evidence = new EvidenceCollector({ directory: fixtureDirectory })
    const found = await grantAliasFindings(manifest, run, aliases, false, [], evidence)
    assert.equal(found.length, cases.length * aliases.length * (aliases.length - 1))
    assert.ok(found.every((finding) => finding.id === "T1.grant-alias" && /does not deny .* with PERMISSION_DENIED: the host answered UNAVAILABLE/.test(finding.message)))
    assert.ok(found.some((finding) => /does not deny personal's tool/.test(finding.message)))
    assert.ok(found.some((finding) => /does not deny work's tool/.test(finding.message)))
    const failed = evidence.entries.filter((entry) => entry.probe.startsWith("cross:") && entry.status === "failed")
    assert.equal(failed.length, found.length)
    assert.ok(failed.every((entry) => entry.failureCode === "UNAVAILABLE"))
  })

  test("a host that denies the granted alias's own tool is a finding", async () => {
    const { manifest, aliases, cases } = fenceOf()
    const evidence = new EvidenceCollector({ directory: fixtureDirectory })
    const found = await grantAliasFindings(manifest, stubRun(async () => ({ ok: false, code: "PERMISSION_DENIED", message: "Permission denied" })), aliases, false, [], evidence)
    assert.equal(found.length, cases.length * aliases.length)
    assert.ok(found.every((finding) => finding.id === "T1.grant-alias" && /does not allow its own tool/.test(finding.message)))
    assert.ok(found.some((finding) => /a grant for work/.test(finding.message)))
    assert.ok(found.some((finding) => /a grant for personal/.test(finding.message)))
    assert.equal(evidence.entries.filter((entry) => entry.probe.startsWith("own:") && entry.status === "failed").length, cases.length * aliases.length)
    assert.equal(evidence.entries.filter((entry) => entry.probe.startsWith("cross:") && entry.status === "measured").length, cases.length * aliases.length * (aliases.length - 1))
  })

  test("a single leaking alias pair is reported precisely while each other holder and other alias passes", async () => {
    const { manifest, aliases, cases } = fenceOf()
    const leakCase = cases[0]!
    const leakAction = leakCase.byAlias["personal"]!
    const run = stubRun(async (input, rules) => {
      if (input.action === leakAction) return { ok: true }
      if (evaluate(rules, input.action, "*") !== "allow") return { ok: false, code: "PERMISSION_DENIED", message: "denied" }
      return { ok: true }
    })
    const evidence = new EvidenceCollector({ directory: fixtureDirectory })
    const found = await grantAliasFindings(manifest, run, aliases, false, [], evidence)
    assert.equal(found.length, 1, JSON.stringify(found))
    assert.match(found[0]!.message, new RegExp(`allows personal's tool ${leakAction}`))
    const cross = evidence.entries.filter((entry) => entry.probe.startsWith("cross:"))
    assert.equal(cross.length, cases.length * aliases.length * (aliases.length - 1))
    assert.equal(cross.filter((entry) => entry.status === "failed").length, 1)
    assert.equal(evidence.entries.filter((entry) => entry.probe.startsWith("own:") && entry.status === "measured").length, cases.length * aliases.length)
  })

  test("one alias is no fence to prove: the check asserts nothing", async () => {
    const { manifest } = fenceOf()
    let asserted = 0
    const run = stubRun(async () => {
      asserted++
      return { ok: true }
    })
    assert.deepEqual(await grantAliasFindings(manifest, run, ["work"]), [])
    assert.equal(asserted, 0)
  })
})

describe("beta.9 conformance checks", () => {
  const stubRpcRun = (call: HostRun["call"], onClose: () => void = () => {}): HostRun => ({
    host: "embedded-sdk",
    version: "2.6.7",
    tools: [],
    rpc: { id: "fixture", methods: ["events_list"], events: [] },
    agents: [],
    asks: [],
    promptedAsks: [],
    providerRefusals: [],
    calls: [],
    call,
    invokeTool: async () => ({ ok: false, code: "UNAVAILABLE", message: "the stub has no tool" }),
    session: async () => "ses_cursor",
    assert: async () => ({ ok: true }),
    close: async () => {
      onClose()
    },
  })

  test("eventsFindings reports missing or invalid input.source as a pages.source error", () => {
    const { manifest, recorded } = fixture()
    const entry = recorded.sources["fixture.messages"]
    const plugin = "@we-the-rebel-alliance/fixture-plugin"
    for (const input of [undefined, {}, { source: "Messages" }, { source: "1bad" }, { source: 42 }]) {
      const source = clone(manifest.sources[0]) as Extract<Manifest["sources"][number], { kind: "events" }>
      if (input === undefined) delete (source as { input?: unknown }).input
      else (source as { input?: unknown }).input = input
      const found = eventsFindings({ plugin, source, recorded: entry })
      const hit = found.find((finding) => finding.id === "pages.source" && finding.level === "error")
      assert.ok(hit, JSON.stringify(input))
      assert.equal(hit.path, `capabilities.sources.${source.id}.input`)
    }
    // Missing input.source is still reported when no cases are recorded yet.
    const noInput = clone(manifest.sources[0]) as Extract<Manifest["sources"][number], { kind: "events" }>
    delete (noInput as { input?: unknown }).input
    const emptyFound = eventsFindings({ plugin, source: noInput, recorded: { cases: [] } })
    assert.ok(emptyFound.some((finding) => finding.id === "pages.source" && finding.level === "error"))
  })

  test("eventsFindings requires at least one accepted case without scope", () => {
    const { manifest, recorded } = fixture()
    const source = manifest.sources[0]!
    assert.ok(source.kind === "events")
    const plugin = "@we-the-rebel-alliance/fixture-plugin"
    const scopedOnly = clone(recorded.sources["fixture.messages"])
    for (const item of scopedOnly.cases) {
      item.input = { ...item.input, scope: { channels: ["C1"] } }
    }
    const found = eventsFindings({ plugin, source, recorded: scopedOnly })
    assert.ok(found.some((finding) => finding.id === "pages.unscoped" && finding.level === "error"))

    // A refusal without scope does not prove the source answers unscoped reads.
    const refusedUnscoped = clone(scopedOnly)
    refusedUnscoped.cases.push({ name: "refused", input: { source: "messages", account: "work" }, expect: "INPUT_INVALID", refuses: "INPUT_INVALID: scope required. Next step: pass scope." })
    assert.ok(eventsFindings({ plugin, source, recorded: refusedUnscoped }).some((finding) => finding.id === "pages.unscoped" && finding.level === "error"))

    // An accepted unscoped page alongside scoped pages passes cleanly.
    const mixed = clone(recorded.sources["fixture.messages"])
    mixed.cases[0].input = { ...mixed.cases[0].input, scope: { channels: ["C1"] } }
    assert.equal(eventsFindings({ plugin, source, recorded: mixed }).some((finding) => finding.id === "pages.unscoped"), false)
  })

  test("ownerConsistencyFindings catches owner.id mismatches across status, probe and event pages", () => {
    const { recorded } = fixture()
    assert.deepEqual(ownerConsistencyFindings(recorded.events.status, recorded.sources), [])

    // The databricks.runs mismatch: status reports mailto:... while probe and pages report another owner scheme.
    const databricksLike = clone(recorded)
    databricksLike.sources["fixture.messages"].probe.answer.owner.id = "databricks:workspaceOwner"
    databricksLike.sources["fixture.messages"].cases[0].answer.owner.id = "databricks:workspaceOwner"
    const mismatch = ownerConsistencyFindings(databricksLike.events.status, databricksLike.sources)
    assert.ok(mismatch.length >= 2)
    assert.ok(mismatch.every((finding) => finding.id === "owner.consistent" && finding.level === "error"))
    assert.ok(mismatch.some((finding) => finding.message.includes("probe(work)")))
    assert.ok(mismatch.some((finding) => finding.message.includes("events_list")))

    // Probe vs page mismatch is caught even when status is omitted.
    const probeVsPage = clone(recorded.sources)
    probeVsPage["fixture.messages"].probe.answer.owner.id = "fixture:other"
    const noStatusFindings = ownerConsistencyFindings(undefined, probeVsPage)
    assert.ok(noStatusFindings.some((finding) => finding.id === "owner.consistent" && finding.level === "error" && finding.message.includes("probe(work)")))

    // Two pages for the same account disagreeing on owner.id are caught.
    const pageVsPage = clone(recorded.sources)
    pageVsPage["fixture.messages"].cases.push({
      ...clone(pageVsPage["fixture.messages"].cases[0]),
      name: "second work page",
      answer: {
        ...clone(pageVsPage["fixture.messages"].cases[0].answer),
        owner: { id: "mailto:different@example.test", label: "Different" },
      },
    })
    assert.ok(ownerConsistencyFindings(undefined, pageVsPage).some((finding) => finding.id === "owner.consistent" && finding.level === "error"))
  })

  test("cursorPersistenceFindings verifies cursors survive a fresh plugin instance", async () => {
    const { manifest } = fixture()
    const seenInputs: unknown[] = []
    let firstClosed = 0
    let freshClosed = 0

    // Stateless cursor accepted in a fresh instance passes, and strips input.scope and input.cursor first.
    const durable = await cursorPersistenceFindings(
      manifest,
      () =>
        Promise.resolve(
          stubRpcRun(async (_method, input) => {
            seenInputs.push(input)
            return { ok: true, output: { source: "messages", account: "work", owner: { id: "mailto:work@example.test", label: "Work" }, events: [], cursor: "cur_durable_1", more: false, trust: "untrusted" } }
          }, () => firstClosed++),
        ),
      () =>
        Promise.resolve(
          stubRpcRun(async (_method, input) => {
            const payload = input as Record<string, unknown>
            return payload["cursor"] === "cur_durable_1"
              ? { ok: true, output: { source: "messages", account: "work", owner: { id: "mailto:work@example.test", label: "Work" }, events: [], cursor: "cur_durable_2", more: false, trust: "untrusted" } }
              : { ok: false, code: "CURSOR_INVALID", message: "missing cursor" }
          }, () => freshClosed++),
        ),
      { events_list: { source: "wrong", scope: { channels: ["C1"] }, cursor: "stale" } },
      ["work", "personal"],
      { hasFixture: true },
    )
    assert.deepEqual(durable.findings, [])
    assert.ok(durable.checks.includes("T1.cursor-persistence"))
    assert.equal(firstClosed, 1)
    assert.equal(freshClosed, 1)
    assert.deepEqual(seenInputs[0], { source: "messages", account: "work" })

    // In-memory-only cursor rejected with CURSOR_INVALID in a fresh instance fails even without hasFixture.
    const callerRun = stubRpcRun(async () => ({ ok: true, output: { source: "messages", account: "work", owner: { id: "mailto:work@example.test", label: "Work" }, events: [], cursor: "cur_mem_1", more: false, trust: "untrusted" } }), () => firstClosed++)
    const inMemory = await cursorPersistenceFindings(
      manifest,
      callerRun,
      () =>
        Promise.resolve(
          stubRpcRun(async () => ({ ok: false, code: "CURSOR_INVALID", message: "unknown cursor" }), () => freshClosed++),
        ),
      {},
      ["work", "personal"],
    )
    assert.ok(inMemory.findings.some((finding) => finding.id === "T1.cursor-persistence" && finding.level === "error"))
    assert.equal(firstClosed, 1, "caller-owned first run must not be closed by cursorPersistenceFindings")
    assert.equal(freshClosed, 2)

    // UNAVAILABLE without a synthetic fixture records an unproven warning instead of failing falsely.
    const unproven: { id: string; reason: string; path?: string }[] = []
    const unavailable = await cursorPersistenceFindings(
      manifest,
      stubRpcRun(async () => ({ ok: false, code: "UNAVAILABLE", message: "no fixture" })),
      () => Promise.resolve(stubRpcRun(async () => ({ ok: true, output: {} }))),
      {},
      ["work", "personal"],
      { unproven },
    )
    assert.equal(errors(unavailable.findings).length, 0)
    assert.ok(unavailable.findings.some((finding) => finding.id === "T1.cursor-persistence" && finding.level === "warning"))
    assert.ok(unproven.some((entry) => entry.id === "T1.cursor-persistence"))

    // A fresh process answering {} or an earlier page is not proof of the requested continuation page.
    const continuationPage = (account: string, cursor: string, events: Array<{ readonly external_id: string }>, overrides: { readonly source?: string; readonly owner?: unknown; readonly scope?: unknown } = {}) => ({
      source: overrides.source ?? "messages",
      account,
      owner: overrides.owner ?? { id: `mailto:${account}@example.test`, label: account },
      events,
      cursor,
      more: false,
      trust: "untrusted",
      ...(overrides.scope === undefined ? {} : { scope: overrides.scope }),
    })
    const freshFor = (answer: () => { readonly ok: true; readonly output: unknown }): HostRun =>
      stubRpcRun(async () => answer())
    const firstFor = (initialEvents: Array<{ readonly external_id: string }>, nextEvents: Array<{ readonly external_id: string }>): HostRun =>
      stubRpcRun(async (_method, input) => {
        const payload = input as Record<string, unknown>
        return { ok: true, output: continuationPage("work", "cur_1", typeof payload["cursor"] === "string" ? nextEvents : initialEvents) }
      })
    const empty = await cursorPersistenceFindings(
      manifest,
      firstFor([{ external_id: "m-work" }], []),
      () => Promise.resolve(freshFor(() => ({ ok: true, output: {} }))),
      {},
      ["work", "personal"],
      { hasFixture: true },
    )
    assert.ok(empty.findings.some((finding) => finding.id === "T1.cursor-persistence" && /invalid page/.test(finding.message)), JSON.stringify(empty.findings))
    const overlapped = await cursorPersistenceFindings(
      manifest,
      firstFor([{ external_id: "m-work" }], []),
      () => Promise.resolve(stubRpcRun(async () => ({ ok: true, output: continuationPage("work", "cur_1", [{ external_id: "m-work" }]) }))),
      {},
      ["work", "personal"],
      { hasFixture: true },
    )
    assert.ok(overlapped.findings.some((finding) => finding.id === "T1.cursor-persistence" && /expected continuation|repeated initial-page/.test(finding.message)), JSON.stringify(overlapped.findings))
    const wrongAccount = await cursorPersistenceFindings(
      manifest,
      firstFor([{ external_id: "m-work" }], []),
      () => Promise.resolve(stubRpcRun(async () => ({ ok: true, output: continuationPage("personal", "cur_1", []) }))),
      {},
      ["work", "personal"],
      { hasFixture: true },
    )
    assert.ok(wrongAccount.findings.some((finding) => finding.id === "T1.cursor-persistence" && /does not match the requested account/.test(finding.message)), JSON.stringify(wrongAccount.findings))
    const emptyOwner = await cursorPersistenceFindings(
      manifest,
      stubRpcRun(async () => ({ ok: true, output: continuationPage("work", "cur_1", [{ external_id: "m-work" }], { owner: {} }) })),
      () => Promise.resolve(stubRpcRun(async () => ({ ok: true, output: continuationPage("work", "cur_1", []) }))),
      {},
      ["work", "personal"],
      { hasFixture: true },
    )
    assert.ok(emptyOwner.findings.some((finding) => finding.id === "T1.cursor-persistence" && /owner\.id must be|owner.*must be an object/.test(finding.message)), JSON.stringify(emptyOwner.findings))
    const switchedSourceRun = stubRpcRun(async (_method, input) => {
      const payload = input as Record<string, unknown>
      return {
        ok: true,
        output: continuationPage("work", "cur_1", typeof payload["cursor"] === "string" ? [] : [{ external_id: "m-work" }], typeof payload["cursor"] === "string" ? { source: "other" } : {}),
      }
    })
    const switchedSource = await cursorPersistenceFindings(
      manifest,
      switchedSourceRun,
      () => Promise.resolve(stubRpcRun(async () => ({ ok: true, output: continuationPage("work", "cur_1", []) }))),
      {},
      ["work", "personal"],
      { hasFixture: true },
    )
    assert.ok(switchedSource.findings.some((finding) => finding.id === "T1.cursor-persistence" && /requested source|continuation source/.test(finding.message)), JSON.stringify(switchedSource.findings))
    const switchedScopeRun = stubRpcRun(async (_method, input) => {
      const payload = input as Record<string, unknown>
      return {
        ok: true,
        output: continuationPage("work", "cur_1", typeof payload["cursor"] === "string" ? [] : [{ external_id: "m-work" }], { scope: { channels: [typeof payload["cursor"] === "string" ? "C2" : "C1"] } }),
      }
    })
    const scopedManifest = clone(manifest)
    const scopedSource = scopedManifest.sources.find((source) => source.id === "fixture.messages")
    assert.ok(scopedSource !== undefined)
    if (scopedSource !== undefined) (scopedSource as { input?: Record<string, unknown> }).input = { ...(scopedSource.input ?? {}), scope: { channels: ["C1"] } }
    const switchedScope = await cursorPersistenceFindings(
      scopedManifest,
      switchedScopeRun,
      () => Promise.resolve(stubRpcRun(async () => ({ ok: true, output: continuationPage("work", "cur_1", [], { scope: { channels: ["C1"] } }) }))),
      {},
      ["work", "personal"],
      { hasFixture: true },
    )
    assert.ok(switchedScope.findings.some((finding) => finding.id === "T1.cursor-persistence" && /scope does not match/.test(finding.message)), JSON.stringify(switchedScope.findings))
    const unscopedWithScope = await cursorPersistenceFindings(
      manifest,
      stubRpcRun(async () => ({ ok: true, output: continuationPage("work", "cur_1", [{ external_id: "m-work" }], { scope: { channels: ["C1"] } }) })),
      () => Promise.resolve(stubRpcRun(async () => ({ ok: true, output: continuationPage("work", "cur_1", []) }))),
      {},
      ["work", "personal"],
      { hasFixture: true },
    )
    assert.ok(unscopedWithScope.findings.some((finding) => finding.id === "T1.cursor-persistence" && /page has a scope but the request was unscoped/.test(finding.message)), JSON.stringify(unscopedWithScope.findings))

    // Bare CLI policy: a continuation UNAVAILABLE without a fixture stays an unproven warning, not a hard error.
    const unprovenContinuation: { id: string; reason: string; probe?: string }[] = []
    const continuationUnavailable = await cursorPersistenceFindings(
      manifest,
      stubRpcRun(async (_method, input) => {
        const payload = input as Record<string, unknown>
        return typeof payload["cursor"] === "string"
          ? { ok: false, code: "UNAVAILABLE", message: "provider unavailable on continuation" }
          : { ok: true, output: continuationPage("work", "cur_1", [{ external_id: "m-work" }]) }
      }),
      () => Promise.resolve(stubRpcRun(async () => ({ ok: true, output: continuationPage("work", "cur_1", []) }))),
      {},
      ["work", "personal"],
      { unproven: unprovenContinuation },
    )
    assert.equal(errors(continuationUnavailable.findings).length, 0, JSON.stringify(continuationUnavailable.findings))
    assert.ok(continuationUnavailable.findings.some((finding) => finding.id === "T1.cursor-persistence" && finding.level === "warning" && /continuation failed \(UNAVAILABLE/.test(finding.message)), JSON.stringify(continuationUnavailable.findings))
    assert.ok(unprovenContinuation.some((entry) => entry.id === "T1.cursor-persistence" && entry.probe === "capture:fixture.messages"))

    // A substituted owner.id that stays consistent across both later reads is rejected against the initial page owner.id; the ordinary same-owner path still passes.
    const workOwner = { id: "mailto:work@example.test", label: "Work" }
    const otherOwner = { id: "mailto:someone-else@example.test", label: "Other" }
    const substitutedFirst = stubRpcRun(async (_method, input) => {
      const payload = input as Record<string, unknown>
      const continuation = typeof payload["cursor"] === "string"
      return {
        ok: true,
        output: {
          source: "messages",
          account: "work",
          owner: continuation ? otherOwner : workOwner,
          events: continuation ? [] : [{ external_id: "m-work" }],
          cursor: "cur_1",
          more: false,
          trust: "untrusted",
        },
      }
    })
    const substitutedFresh = stubRpcRun(async () => ({
      ok: true,
      output: { source: "messages", account: "work", owner: otherOwner, events: [], cursor: "cur_1", more: false, trust: "untrusted" },
    }))
    const substitutedEvidence = new EvidenceCollector({ directory: fixtureDirectory })
    const substituted = await cursorPersistenceFindings(
      manifest,
      substitutedFirst,
      () => Promise.resolve(substitutedFresh),
      {},
      ["work", "personal"],
      { hasFixture: true, evidence: substitutedEvidence },
    )
    assert.ok(
      substituted.findings.some(
        (finding) =>
          finding.id === "T1.cursor-persistence" &&
          finding.level === "error" &&
          /owner\.id.*mailto:someone-else@example\.test.*disagrees.*mailto:work@example\.test/.test(finding.message),
      ),
      JSON.stringify(substituted.findings),
    )
    const captureEvidence = substitutedEvidence.entries.find((entry) => entry.check === "T1.cursor-persistence" && entry.probe === "capture:fixture.messages")
    assert.equal(captureEvidence?.status, "failed")
    const replayEvidence = substitutedEvidence.entries.find((entry) => entry.check === "T1.cursor-persistence" && entry.probe === "replay:fixture.messages")
    assert.equal(replayEvidence?.status, "not-run")
    assert.equal(replayEvidence?.cause, "check-not-reached")

    const sameOwnerFirst = stubRpcRun(async (_method, input) => {
      const payload = input as Record<string, unknown>
      const continuation = typeof payload["cursor"] === "string"
      return {
        ok: true,
        output: {
          source: "messages",
          account: "work",
          owner: workOwner,
          events: continuation ? [] : [{ external_id: "m-work" }],
          cursor: "cur_1",
          more: false,
          trust: "untrusted",
        },
      }
    })
    const sameOwnerFresh = stubRpcRun(async () => ({
      ok: true,
      output: { source: "messages", account: "work", owner: workOwner, events: [], cursor: "cur_1", more: false, trust: "untrusted" },
    }))
    const sameOwner = await cursorPersistenceFindings(
      manifest,
      sameOwnerFirst,
      () => Promise.resolve(sameOwnerFresh),
      {},
      ["work", "personal"],
      { hasFixture: true },
    )
    assert.deepEqual(sameOwner.findings, [])
    assert.ok(sameOwner.checks.includes("T1.cursor-persistence"))
  })

  test("runConformance records cursor not-run evidence when an earlier host failure skips cursor checks", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copy()
    writeFileSync(join(directory, "index.js"), 'export default { id: "fixture", async setup() { throw new Error("fixture setup failed") } }\n')
    const report = await runConformance(directory, { hosts: ["2.6.7"] })
    assert.equal(report.ok, false)
    assert.ok(report.findings.some((finding) => finding.id === "T1.load" && finding.level === "error"))
    const cursor = (report.evidence ?? []).filter((entry) => entry.check === "T1.cursor-persistence" && entry.path === "capabilities.sources.fixture.messages")
    assert.deepEqual(cursor.map((entry) => entry.probe).sort(), ["capture:fixture.messages", "replay:fixture.messages"])
    assert.ok(cursor.every((entry) => entry.status === "not-run" && entry.cause === "check-not-reached"), JSON.stringify(cursor))
  })

  test("runConformance and t1 validate explicit entry paths instead of ignoring them", async () => {
    const directory = copy()
    // Missing explicit --entry dist/index.js is reported even with hosts: [].
    const missing = await runConformance(directory, { entry: "dist/index.js", hosts: [] })
    assert.equal(missing.ok, false)
    assert.ok(missing.findings.some((finding) => finding.id === "T1.entry" && finding.level === "error"))

    const t1Missing = await t1(directory, "2.6.7", { entry: "dist/index.js" })
    assert.ok(t1Missing.some((finding) => finding.id === "T1.entry" && finding.level === "error"))

    for (const bad of ["", "   ", "../outside.js", "index.js\n", join(directory, "index.js")]) {
      const report = await runConformance(directory, { entry: bad, hosts: [] })
      assert.equal(report.ok, false, JSON.stringify(bad))
      assert.ok(report.findings.some((finding) => finding.id === "T1.entry" && finding.level === "error"), JSON.stringify(bad))
    }

    // An explicit entry pointing to an existing regular file inside the plugin directory passes validation.
    const valid = await runConformance(directory, { entry: "index.js", hosts: [] })
    assert.equal(valid.ok, true)
    assert.equal(valid.findings.some((finding) => finding.id === "T1.entry"), false)
  })
})
