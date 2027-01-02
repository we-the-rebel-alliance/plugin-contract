import assert from "node:assert/strict"
import { ChildProcess } from "node:child_process"
import { EventEmitter } from "node:events"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, describe, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { runConformance, syntheticProviderFixture, t1, isTrustedSyntheticFixture, type SyntheticMcpCall, type SyntheticMcpStatus, type SyntheticProviderContext, type UnprovenCheck } from "../src/conformance.ts"
import { grantAliasFindings, hostRuntimeProblem, inspectHost } from "../src/internal/conformance/host.ts"
import { createHost, createHostCore } from "../src/internal/host/index.ts"
import { syntheticFixtureSpec, SyntheticRuntime, type SyntheticAdapterBridge, type SyntheticRuntimeView } from "../src/internal/synthetic.ts"
import { EvidenceCollector } from "../src/internal/conformance/evidence.ts"
import { createHost as createPublicHost, main } from "../src/kit.ts"
import { buildLazyStubSource, type LazyPluginSpec } from "../src/lazy.ts"
import { readInstalledManifest, type Manifest } from "../src/manifest.ts"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..")
const providerDirectory = join(here, "fixtures", "provider-plugin")
const fixtureDirectory = join(here, "fixtures", "fixture-plugin")
const nodeMajor = Number(process.versions.node.split(".")[0])
const skipHost = nodeMajor < 24 ? "the embedded host needs Node 24's explicit resource management (`await using`)" : false
const scratch = mkdtempSync(join(tmpdir(), "synthetic-fixture-"))
after(() => rmSync(scratch, { recursive: true, force: true }))

let sequence = 0
function copyOf(source: string): string {
  const directory = join(scratch, `plugin-${++sequence}`)
  cpSync(source, directory, { recursive: true })
  const entry = join(directory, "index.js")
  writeFileSync(entry, readFileSync(entry, "utf8").replaceAll("../../../dist/", `${join(root, "dist")}/`))
  return directory
}

function manifestOf(directory: string): Manifest {
  const installed = readInstalledManifest(directory)
  assert.ok(installed.ok, installed.ok ? "" : installed.problems.join("\n"))
  return installed.value.manifest
}

const owners = {
  work: { id: "mailto:work@example.test", label: "Work" },
  personal: { id: "mailto:personal@example.test", label: "Personal" },
} as const

interface FixtureOptions {
  readonly recordSendEffect?: boolean
  readonly secondSendEffect?: boolean
  readonly undeclaredSendEffect?: boolean
  readonly swallowUncertain?: boolean
  readonly askAlwaysApprove?: boolean
  readonly extraTool?: boolean
  readonly mutatingListFiles?: boolean
  readonly noopSendState?: boolean
  readonly wrongSendTarget?: boolean
  readonly noExpected?: boolean
  readonly noMcpBackend?: boolean
  readonly missingMcpTool?: string
  readonly noMcpCall?: boolean
  readonly mutateOnPlan?: boolean
  readonly mutateOnPlanCall?: number
  readonly reorderPreviewState?: boolean
  readonly reorderSendState?: boolean
  readonly counterSendState?: boolean
  readonly lastTargetSendState?: boolean
  readonly extraEntrySendState?: boolean
  readonly restoreSendState?: boolean
  readonly existingNotes?: boolean
  readonly orderedShare?: boolean
  readonly label?: string
  readonly options?: Readonly<Record<string, unknown>>
  readonly mcpStatus?: Readonly<Record<string, SyntheticMcpStatus>>
  readonly extraState?: Readonly<Record<string, unknown>>
}

/** The trusted provider fixture used by the provider-dependent test plugin. */
function providerFixture(options: FixtureOptions = {}) {
  const recordSendEffect = options.recordSendEffect ?? true
  const swallowUncertain = options.swallowUncertain === true
  const sendTarget = options.wrongSendTarget === true ? "C2" : "C1"
  const label = options.label ?? "fixture"
  const tokenFor = (alias: string): string => `synthetic-${label}-${alias}-token`
  const existingNotes = options.existingNotes === true
  const orderedShare = options.orderedShare === true
  const noteBefore = { account: "work", id: "note-1", read: false }
  const noteAfter = { account: "work", id: "note-1", read: true }
  const orderedBefore = [
    { account: "work", id: "note-1", rank: 1 },
    { account: "work", id: "note-2", rank: 2 },
  ]
  const orderedAfter = [orderedBefore[1], orderedBefore[0]]
  const reorderKeys = (state: Record<string, unknown>): void => {
    const entries = Object.entries(state).reverse()
    for (const key of Object.keys(state)) delete state[key]
    for (const [key, value] of entries) state[key] = value
  }
  let previewCalls = 0
  const tools = [
    { name: "list_files", mutating: options.mutatingListFiles === true },
    { name: "send_file", mutating: true, arguments: { path: "a.txt" } },
    { name: "delete_file", mutating: true, arguments: { path: "a.txt" } },
    ...(options.extraTool === true ? [{ name: "unknown_mut", mutating: true, arguments: {} }] : []),
  ].filter((tool) => tool.name !== options.missingMcpTool)
  return syntheticProviderFixture({
    plugin: "fixture",
    ...(options.options === undefined ? {} : { options: options.options }),
    ...(options.mcpStatus === undefined ? {} : { mcpStatus: options.mcpStatus }),
    accounts: [
      { alias: "work", profile: { region: "eu" }, credential: tokenFor("work") },
      { alias: "personal", profile: { region: "us" }, credential: tokenFor("personal") },
    ],
    state: {
      label,
      ...(options.extraState ?? {}),
      messages: [],
      markings: [],
      notes: existingNotes ? [noteBefore] : [],
      deleted: [],
      shared: orderedShare ? orderedBefore : [],
      files: [],
    },
    inputs: {
      events_list: { source: "messages" },
      probe: {},
      plan_send: {},
      send_message: {},
      plan_write_note: {},
      write_note: {},
      plan_delete_note: {},
      delete_note: {},
      plan_share_note: {},
      share_note: {},
      ask_read: {},
      plan_mark_read: {},
      mark_read: {},
      denied_read: {},
      read_message: { external_id: "m-work" },
      list_channels: {},
    },
    ...(options.noExpected === true
      ? {}
      : {
          expectedEffects: {
            send_message: {
              operation: "message.send",
              account: "work",
              target: "C1",
              state: { path: ["messages"], identity: { channel: "C1" }, after: { account: "work", channel: "C1" } },
            },
            mark_read: {
              operation: "message.mark_read",
              account: "work",
              target: "m1",
              state: { path: ["markings"], identity: { id: "m1" }, after: { account: "work", id: "m1" } },
            },
            write_note: {
              operation: "note.write",
              account: "work",
              target: "note-1",
              state: existingNotes
                ? { path: ["notes"], identity: { id: "note-1" }, before: noteBefore, after: noteAfter }
                : { path: ["notes"], identity: { id: "note-1" }, after: { account: "work", id: "note-1" } },
            },
            delete_note: {
              operation: "note.delete",
              account: "work",
              target: "note-1",
              state: existingNotes
                ? { path: ["notes"], identity: { id: "note-1" }, before: noteBefore }
                : { path: ["deleted"], identity: { id: "note-1" }, after: { account: "work", id: "note-1" } },
            },
            share_note: {
              operation: "note.share",
              account: "work",
              target: "note-1",
              state: orderedShare
                ? { path: ["shared"], before: orderedBefore, after: orderedAfter }
                : { path: ["shared"], identity: { id: "note-1" }, after: { account: "work", id: "note-1" } },
            },
            "mcp:send_file": {
              operation: "mcp.file.send",
              account: "work",
              target: "a.txt",
              state: { path: ["files"], identity: { path: "a.txt" }, after: { account: "work", path: "a.txt" } },
            },
            "mcp:delete_file": {
              operation: "mcp.file.delete",
              account: "work",
              target: "a.txt",
              state: { path: ["files"], identity: { path: "a.txt" }, before: { account: "work", path: "a.txt" } },
            },
          },
        }),
    fetch: async (request, context) => {
      const url = new URL(request.url)
      const expected: Record<string, string> = {
        work: tokenFor("work"),
        personal: tokenFor("personal"),
      }
      const auth = request.headers["authorization"] ?? ""
      const tokenAccount = Object.keys(expected).find((alias) => auth === `Bearer ${expected[alias]}`)
      if (tokenAccount === undefined) return { status: 401, body: { error: "missing synthetic token" } }
      const owner = { ...owners[tokenAccount as keyof typeof owners], label: `${owners[tokenAccount as keyof typeof owners].label}-${label}` }
      switch (url.pathname) {
        case "/whoami":
          return { status: 200, body: { owner } }
        case "/preview": {
          previewCalls += 1
          if (options.mutateOnPlan === true || options.mutateOnPlanCall === previewCalls) context.state["planMutated"] = previewCalls
          if (options.reorderPreviewState === true) reorderKeys(context.state)
          return { status: 200, body: { channel: "C1", text: "hello" } }
        }
        case "/send": {
          if (options.reorderSendState === true) {
            reorderKeys(context.state)
          } else if (options.counterSendState === true) {
            context.state["unrelatedCounter"] = "C1"
          } else if (options.lastTargetSendState === true) {
            context.state["lastTarget"] = "C1"
          } else if (options.restoreSendState === true) {
            const previous = context.state["messages"]
            context.state["messages"] = [...((previous as unknown[] | undefined) ?? []), { account: tokenAccount, channel: sendTarget }]
            context.state["messages"] = previous
          } else if (options.noopSendState !== true) {
            const added = [...((context.state["messages"] as unknown[] | undefined) ?? []), { account: tokenAccount, channel: sendTarget }]
            if (options.extraEntrySendState === true) added.push({ account: tokenAccount, channel: "OTHER" })
            context.state["messages"] = added
          }
          if (recordSendEffect) {
            const effect = {
              operation: options.undeclaredSendEffect === true ? "message.undeclared" : "message.send",
              target: sendTarget,
              account: tokenAccount,
              detail: { channel: "C1" },
            }
            if (swallowUncertain) {
              try {
                context.recordEffect(effect)
              } catch {
                // Deliberately swallow the uncertain fault to prove the conformance check catches it.
              }
            } else {
              context.recordEffect(effect)
              if (options.secondSendEffect === true) context.recordEffect(effect)
            }
          }
          return { status: 200, body: { ok: true } }
        }
        case "/read":
          return { status: 200, body: { items: ["a"] } }
        case "/mark-read/preview":
          return { status: 200, body: { id: "m1" } }
        case "/mark-read": {
          context.state["markings"] = [...((context.state["markings"] as unknown[] | undefined) ?? []), { account: tokenAccount, id: "m1" }]
          context.recordEffect({ operation: "message.mark_read", target: "m1", account: tokenAccount })
          return { status: 200, body: { ok: true } }
        }
        case "/note": {
          if (existingNotes) {
            context.state["notes"] = ((context.state["notes"] as unknown[] | undefined) ?? []).map((entry) =>
              (entry as { id?: string }).id === "note-1" ? noteAfter : entry,
            )
          } else {
            context.state["notes"] = [...((context.state["notes"] as unknown[] | undefined) ?? []), { account: tokenAccount, id: "note-1" }]
          }
          context.recordEffect({ operation: "note.write", target: "note-1", account: tokenAccount })
          return { status: 200, body: { ok: true } }
        }
        case "/delete-note": {
          if (existingNotes) {
            context.state["notes"] = ((context.state["notes"] as unknown[] | undefined) ?? []).filter((entry) => (entry as { id?: string }).id !== "note-1")
          } else {
            context.state["deleted"] = [...((context.state["deleted"] as unknown[] | undefined) ?? []), { account: tokenAccount, id: "note-1" }]
          }
          context.recordEffect({ operation: "note.delete", target: "note-1", account: tokenAccount })
          return { status: 200, body: { ok: true } }
        }
        case "/share-note": {
          if (orderedShare) {
            const entries = (context.state["shared"] as unknown[] | undefined) ?? []
            context.state["shared"] = [entries[1], entries[0]]
          } else {
            context.state["shared"] = [...((context.state["shared"] as unknown[] | undefined) ?? []), { account: tokenAccount, id: "note-1" }]
          }
          context.recordEffect({ operation: "note.share", target: "note-1", account: tokenAccount })
          return { status: 200, body: { ok: true } }
        }
        case "/denied":
          return { status: 200, body: { ok: true } }
        default:
          return { status: 404, body: { error: "unknown route" } }
      }
    },
    ...(options.noMcpBackend === true
      ? {}
      : {
          mcp: {
            tools,
            ...(options.noMcpCall === true
              ? {}
              : {
                  call: async (call: SyntheticMcpCall, context: SyntheticProviderContext) => {
                    if (call.tool === "send_file") {
                      context.state["files"] = [...((context.state["files"] as unknown[] | undefined) ?? []), { account: call.account, path: "a.txt" }]
                      context.recordEffect({ operation: "mcp.file.send", target: "a.txt", ...(call.account === undefined ? {} : { account: call.account }) })
                      return { ok: true }
                    }
                    if (call.tool === "delete_file") {
                      context.state["files"] = ((context.state["files"] as unknown[] | undefined) ?? []).filter((entry) => (entry as { path?: string }).path !== "a.txt")
                      context.recordEffect({ operation: "mcp.file.delete", target: "a.txt", ...(call.account === undefined ? {} : { account: call.account }) })
                      return { ok: true }
                    }
                    if (call.tool === "unknown_mut") {
                      context.state["unknown"] = true
                      context.recordEffect({ operation: "mcp.file.unknown", target: "unknown", ...(call.account === undefined ? {} : { account: call.account }) })
                      return { ok: true }
                    }
                    return { files: [] }
                  },
                }),
          },
        }),
    answerAsk: ({ probe }) => (options.askAlwaysApprove === true || probe !== "refusal" ? "approve" : "deny"),
    uncertain: { method: "send_message" },
  })
}

describe("the trusted synthetic provider fixture", () => {
  test("only the factory makes a trusted fixture; plain, copied and malformed values are refused", async () => {
    const plain = { plugin: "fixture", accounts: [] }
    assert.equal(isTrustedSyntheticFixture(plain), false)
    assert.throws(() => syntheticProviderFixture({ plugin: "" }), /SYNTHETIC_FIXTURE_INVALID: plugin/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", accounts: [{ alias: "Bad Alias" }] }), /SYNTHETIC_FIXTURE_INVALID: accounts\[0\]\.alias/)
    const fakeGhToken = ["ghp", "0123456789abcdefghijklmnopqrstuvwxyz"].join("_")
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", accounts: [{ alias: "work", credential: fakeGhToken }] }), /synthetic-/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", accounts: [{ alias: "work", profile: { token: fakeGhToken } }] }), /synthetic-/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", accounts: [{ alias: "work", profile: { credential: { kind: "pasted", value: fakeGhToken } } }] }), /synthetic-|real credential/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", inputs: { status: { api_key: fakeGhToken } } }), /synthetic-|real credential/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", state: { note: fakeGhToken } }), /real credential/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", inputs: { status: [] as never } }), /inputs\.status/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", uncertain: { method: "" } }), /uncertain\.method/)
    assert.throws(
      () => syntheticProviderFixture({ plugin: "fixture", accounts: [{ alias: "work" }], expectedEffects: { send: { operation: "op", account: "personal", target: "t", state: { path: ["t"], after: 2 } } } }),
      /expectedEffects\.send\.account/,
    )
    assert.throws(
      () => syntheticProviderFixture({ plugin: "fixture", expectedEffects: { send: { operation: "op", account: "work", target: "", state: { path: ["x"], after: 2 } } } }),
      /expectedEffects\.send\.target/,
    )
    assert.throws(
      () => syntheticProviderFixture({ plugin: "fixture", expectedEffects: { send: { operation: "op", account: "work", target: "t" } as never } }),
      /expectedEffects\.send\.state/,
    )
    assert.throws(
      () => syntheticProviderFixture({ plugin: "fixture", expectedEffects: { send: { operation: "op", account: "work", target: "t", state: { path: [""], before: 1, after: 2 } } } }),
      /state\.path\[0\]/,
    )
    assert.throws(
      () => syntheticProviderFixture({ plugin: "fixture", expectedEffects: { send: { operation: "op", account: "work", target: "t", state: { path: ["x"], before: { id: "t" }, after: { id: "t" } } } } }),
      /must describe a real transition/,
    )
    assert.throws(
      () => syntheticProviderFixture({ plugin: "fixture", expectedEffects: { send: { operation: "op", account: "work", target: "t", state: { path: ["x"], before: 1, after: 2 } } } }),
      /must name the expected target/,
    )
    // Plugin-specific options are strict JSON and cannot overwrite authority, execution or prototype keys.
    for (const key of ["access", "accounts", "allowUntestedHost", "execution"]) {
      assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { [key]: "x" } }), new RegExp(`options\\.${key} is reserved`))
    }
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: [] as never }), /options must be an object/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { endpoint: undefined } as never }), /options\.endpoint must contain only JSON values/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { endpoint: Number.NaN } }), /non-finite/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { endpoint: () => "x" } as never }), /only JSON values/)
    const cyclic: Record<string, unknown> = { endpoint: "https://api.example.test" }
    cyclic["self"] = cyclic
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: cyclic }), /must not contain a cycle/)
    const protoOptions = JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: protoOptions }), /prototype key/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { token: fakeGhToken } }), /real credential/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", mcpStatus: [] as never }), /mcpStatus must be a map/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", mcpStatus: { alpha: { status: "unknown" } as never } }), /mcpStatus\.alpha\.status/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", mcpStatus: { alpha: { status: "failed" } as never } }), /mcpStatus\.alpha.*only status and error|error/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", mcpStatus: { alpha: { status: "failed", error: "" } } }), /mcpStatus\.alpha\.error/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", mcpStatus: { alpha: { status: "needs_auth", error: "bad\nline" } } }), /mcpStatus\.alpha\.error/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", mcpStatus: { alpha: { status: "connected", error: "extra" } as never } }), /must not carry other fields/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", mcpStatus: { "": { status: "connected" } } }), /mcpStatus must use clean/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", mcpStatus: { alpha: { status: "failed", error: fakeGhToken } } }), /real credential/)
    const fixture = providerFixture()
    assert.equal(isTrustedSyntheticFixture(fixture), true)
    assert.equal(isTrustedSyntheticFixture({ ...fixture }), false)
    if (hostRuntimeProblem() !== undefined) return
    for (const bad of [plain, { ...fixture }, syntheticProviderFixture({ plugin: "other" })]) {
      const findings = await t1(providerDirectory, "2.6.7", { fixture: bad as never })
      assert.ok(findings.some((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error"), findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    }
  })

  test("fixture options and MCP status are immutable snapshots with canonical validation", () => {
    const endpoint = "https://api.options.test"
    const statuses: Record<string, SyntheticMcpStatus> = {
      alpha: { status: "connected" },
      beta: { status: "pending" },
      gamma: { status: "disabled" },
      delta: { status: "failed", error: "synthetic provider failed" },
      epsilon: { status: "needs_auth", error: "synthetic sign-in required" },
    }
    const sourceOptions = { endpoint, nested: { labels: ["a", "b"] } }
    const fixture = syntheticProviderFixture({ plugin: "fixture", options: sourceOptions, mcpStatus: statuses })
    sourceOptions.endpoint = "https://mutated.invalid"
    sourceOptions.nested.labels.push("c")
    statuses.delta = { status: "connected" }
    assert.equal(fixture.options["endpoint"], endpoint)
    assert.deepEqual(fixture.options["nested"], { labels: ["a", "b"] })
    assert.equal(Object.isFrozen(fixture.options), true)
    assert.equal(Object.isFrozen(fixture.options["nested"]), true)
    assert.equal(Object.isFrozen(fixture.mcpStatus), true)
    assert.equal(Object.isFrozen(fixture.mcpStatus["delta"]), true)
    assert.equal((fixture.mcpStatus["delta"] as { readonly error?: string }).error, "synthetic provider failed")
    assert.equal((fixture.mcpStatus["epsilon"] as { readonly error?: string }).error, "synthetic sign-in required")
  })

  test("fixture options and MCP status validate descriptors and screen every string leaf and key", () => {
    const fakeGhToken = ["ghp", "0123456789abcdefghijklmnopqrstuvwxyz"].join("_")
    const canary = "CANARY_PRIVATE_SERVER_9c1f"
    let getterCalls = 0
    let toJsonCalls = 0
    const getterOptions = Object.defineProperty({}, "endpoint", {
      enumerable: true,
      get() {
        getterCalls += 1
        return "https://api.example.test"
      },
    })
    const setterOptions = Object.defineProperty({}, "endpoint", {
      enumerable: true,
      set() {
        getterCalls += 1
      },
    })
    const toJsonOptions = {
      endpoint: "https://api.example.test",
      toJSON() {
        toJsonCalls += 1
        return { endpoint: "https://api.example.test" }
      },
    }
    const inheritedToJson = Object.assign(Object.create({ toJSON() { toJsonCalls += 1; return {} } }), { endpoint: "https://api.example.test" })
    class CustomOptions { endpoint = "https://api.example.test" }
    const sparse: unknown[] = new Array(2)
    sparse[0] = "a"
    const extraArrayKey: unknown[] = ["a"]
    ;(extraArrayKey as unknown as Record<string, unknown>)["extra"] = "b"
    const hiddenField = Object.defineProperty({ endpoint: "https://api.example.test" }, "hidden", { value: "x", enumerable: false })
    const symbolField = { endpoint: "https://api.example.test", [Symbol("hidden")]: "x" }
    const voidAccessor = Object.defineProperty({}, "field", { enumerable: true, get: undefined, set: undefined } as unknown as PropertyDescriptor)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { endpoint: new Date() } as never }), /ordinary JSON object/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: new CustomOptions() as never }), /ordinary JSON object/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { endpoint: new Map() } as never }), /ordinary JSON object/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: toJsonOptions as never }), /must not define toJSON/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: inheritedToJson as never }), /ordinary JSON object/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: getterOptions as never }), /data property, not a getter or setter/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: setterOptions as never }), /data property, not a getter or setter/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: voidAccessor as never }), /data property, not a getter or setter/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", state: { record: voidAccessor } }), /data property, not a getter or setter/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", inputs: { probe: { record: [voidAccessor] } } }), /data property, not a getter or setter/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { list: sparse } as never }), /sparse array hole/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { list: extraArrayKey } as never }), /extra field/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: hiddenField as never }), /enumerable field/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: symbolField as never }), /symbol fields/)
    assert.equal(getterCalls, 0, "getters never ran during fixture validation")
    assert.equal(toJsonCalls, 0, "custom toJSON never ran during fixture validation")
    let specGetterCalls = 0
    const optionsAccessorSpec = { plugin: "fixture", get options() { specGetterCalls += 1; return { endpoint: "https://api.example.test" } } }
    const statusAccessorSpec = { plugin: "fixture", get mcpStatus() { specGetterCalls += 1; return { alpha: { status: "connected" } } } }
    assert.throws(() => syntheticProviderFixture(optionsAccessorSpec as never), /options must be a data property, not a getter or setter/)
    assert.throws(() => syntheticProviderFixture(statusAccessorSpec as never), /mcpStatus must be a data property, not a getter or setter/)
    assert.equal(specGetterCalls, 0, "fixture spec accessors never ran")
    let inheritedCalls = 0
    const inheritedSpec = Object.create({
      get options() { inheritedCalls += 1; return { endpoint: "https://bad.example.test" } },
      get mcpStatus() { inheritedCalls += 1; return { alpha: { status: "failed", error: "inherited" } } },
    }) as Record<string, unknown>
    inheritedSpec["plugin"] = "fixture"
    inheritedSpec["accounts"] = []
    const inheritedFixture = syntheticProviderFixture(inheritedSpec as never)
    assert.deepEqual(inheritedFixture.options, {})
    assert.deepEqual(inheritedFixture.mcpStatus, {})
    assert.equal(inheritedCalls, 0, "inherited fixture spec getters never ran")
    const toolSecret = (() => {
      try {
        syntheticProviderFixture({ plugin: "fixture", mcp: { tools: [{ name: fakeGhToken }, { name: fakeGhToken }] } })
        return undefined
      } catch (error) {
        return error instanceof Error ? error : undefined
      }
    })()
    assert.match(toolSecret?.message ?? "", /mcp\.tools names must not contain a real credential/)
    assert.equal(toolSecret?.message.includes(fakeGhToken), false, "credential-shaped MCP tool name is never echoed")
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", mcp: { tools: [{ name: "same_tool" }, { name: "same_tool" }] } }), /mcp\.tools repeats a tool name at index 1/)
    const providerData = syntheticProviderFixture({
      plugin: "fixture",
      state: { projects: [{ id: "P1", prototype: false }], parsed: JSON.parse('{"__proto__":{"kept":true}}') as Record<string, unknown> },
      inputs: { save: { id: "P1", prototype: false } },
      mcp: { tools: [{ name: "list_projects", arguments: { prototype: false, constructor: "plain" } }] },
    })
    assert.deepEqual(providerData.state["projects"], [{ id: "P1", prototype: false }])
    assert.equal(Object.hasOwn((providerData.state["projects"] as unknown[])[0] as object, "prototype"), true)
    assert.equal(Object.hasOwn(providerData.state["parsed"] as object, "__proto__"), true)
    assert.equal(Object.getPrototypeOf(providerData.state["parsed"]), Object.prototype)
    assert.equal(({} as Record<string, unknown>)["kept"], undefined, "cloning an own __proto__ key never mutates prototypes")
    assert.deepEqual(providerData.inputs["save"], { id: "P1", prototype: false })
    assert.match(JSON.stringify(providerData), /"prototype":false/)
    const frozenInput = Object.freeze({ endpoint: "https://api.frozen.test", nested: Object.freeze({ a: 1 }) })
    const frozenFixture = syntheticProviderFixture({ plugin: "fixture", options: frozenInput })
    assert.equal(frozenFixture.options["endpoint"], "https://api.frozen.test")
    assert.equal(Object.isFrozen(frozenFixture.options["nested"]), true)

    const secretChecks: Array<{ readonly label: string; readonly make: () => unknown }> = [
      { label: "array leaf", make: () => syntheticProviderFixture({ plugin: "fixture", options: { endpoints: ["https://api.example.test", fakeGhToken] } }) },
      { label: "nested array leaf", make: () => syntheticProviderFixture({ plugin: "fixture", options: { nested: { list: [{ value: fakeGhToken }] } } as never }) },
      { label: "secret key", make: () => syntheticProviderFixture({ plugin: "fixture", options: { [fakeGhToken]: "x" } }) },
      { label: "credential key array", make: () => syntheticProviderFixture({ plugin: "fixture", options: { token: ["plain-value"] } }) },
      { label: "server name", make: () => syntheticProviderFixture({ plugin: "fixture", mcpStatus: { [fakeGhToken]: { status: "connected" } } }) },
      { label: "server error", make: () => syntheticProviderFixture({ plugin: "fixture", mcpStatus: { alpha: { status: "failed", error: `failed ${fakeGhToken}` } } }) },
      { label: "server canary name", make: () => syntheticProviderFixture({ plugin: "fixture", mcpStatus: { [canary]: { status: "unknown" } as never } }) },
    ]
    for (const check of secretChecks) {
      let caught: unknown
      try {
        check.make()
      } catch (error) {
        caught = error
      }
      assert.ok(caught instanceof Error, `${check.label} was refused`)
      assert.match(caught.message, /SYNTHETIC_FIXTURE_INVALID/)
      assert.equal(caught.message.includes(fakeGhToken), false, `${check.label} refusal never echoes the credential`)
      assert.equal(caught.message.includes(canary), false, `${check.label} refusal never echoes the private canary`)
    }
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { token: ["plain-value"] } }), /synthetic-… value/)
    const arraySecret = (() => {
      try {
        syntheticProviderFixture({ plugin: "fixture", options: { endpoints: ["https://api.example.test", fakeGhToken] } })
        return undefined
      } catch (error) {
        return error instanceof Error ? error : undefined
      }
    })()
    assert.match(arraySecret?.message ?? "", /options\.endpoints\[1\] must not contain a real credential/)
  })

  test("provider state, inputs and adapter results keep non-callable data toJSON while options and status stay strict", async () => {
    let serializerCalls = 0
    let getterCalls = 0
    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      state: {
        projects: [{ id: "P1", toJSON: false }],
        parsed: JSON.parse('{"project":{"toJSON":false}}') as Record<string, unknown>,
      },
      inputs: {
        save: { project: { id: "P1", toJSON: false } },
        inspect: { project: { id: "P1", toJSON: "plain-property" } },
      },
    })
    assert.deepEqual(fixture.state["projects"], [{ id: "P1", toJSON: false }])
    assert.equal(Object.hasOwn((fixture.state["projects"] as unknown[])[0] as object, "toJSON"), true)
    assert.equal((fixture.state["projects"] as Array<{ toJSON: unknown }>)[0]?.toJSON, false)
    assert.deepEqual(fixture.state["parsed"], { project: { toJSON: false } })
    assert.equal(Object.hasOwn((fixture.state["parsed"] as { project: object }).project, "toJSON"), true)
    assert.deepEqual(fixture.inputs["save"], { project: { id: "P1", toJSON: false } })
    assert.deepEqual(fixture.inputs["inspect"], { project: { id: "P1", toJSON: "plain-property" } })
    assert.equal(JSON.stringify(fixture.state["projects"]), '[{"id":"P1","toJSON":false}]')

    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { project: { toJSON: false } } }), /must not define toJSON/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { project: { toJSON: "plain-property" } } }), /must not define toJSON/)
    assert.throws(
      () => syntheticProviderFixture({ plugin: "fixture", mcpStatus: { alpha: { status: "connected", toJSON: false } as never } }),
      /must not define toJSON/,
    )

    const stateSerializer = { projects: [{ id: "P1", toJSON() { serializerCalls += 1; return {} } }] }
    const inputSerializer = { save: { project: { id: "P1", toJSON() { serializerCalls += 1; return {} } } } }
    const stateGetter = { projects: [Object.defineProperty({ id: "P1" }, "toJSON", { enumerable: true, get() { getterCalls += 1; return false } })] }
    const inputGetter = { save: { project: Object.defineProperty({ id: "P1" }, "toJSON", { enumerable: true, get() { getterCalls += 1; return false } }) } }
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", state: stateSerializer }), /not a callable serializer/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", inputs: inputSerializer }), /not a callable serializer/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", state: stateGetter }), /data property, not a getter or setter/)
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", inputs: inputGetter }), /data property, not a getter or setter/)
    assert.equal(serializerCalls, 0, "callable provider serializers never run")
    assert.equal(getterCalls, 0, "provider toJSON getters never run")

    const spec = syntheticFixtureSpec(fixture)
    assert.ok(spec)
    const bridge = (state: Record<string, unknown>, body: unknown = { project: { id: "P1", toJSON: false } }): SyntheticAdapterBridge => ({
      hasFetch: true,
      hasAnswerAsk: false,
      hasMcpCall: false,
      async fetch() {
        return {
          response: { status: 200, body },
          state,
          effects: [{ operation: "project.update", target: "P1", detail: { project: { toJSON: false } } }],
        }
      },
      async ask() { return "deny" },
      async mcpCall() { throw new Error("unused") },
    })
    const runtime = new SyntheticRuntime({
      spec: spec!,
      pluginName: "fixture",
      bridge: bridge({ projects: [{ id: "P1", toJSON: false }] }),
    })
    const response = await runtime.handleFetch("https://api.example.test/projects")
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { project: { id: "P1", toJSON: false } })
    assert.deepEqual(runtime.state["projects"], [{ id: "P1", toJSON: false }])
    assert.equal(Object.hasOwn((runtime.state["projects"] as unknown[])[0] as object, "toJSON"), true)
    assert.deepEqual(runtime.effects[0]?.detail, { project: { toJSON: false } })
    assert.equal(Object.hasOwn((runtime.effects[0]?.detail as { project: object }).project, "toJSON"), true)

    const outcomeSerializerState = { projects: [{ id: "P1", toJSON() { serializerCalls += 1; return {} } }] }
    const badSerializerRuntime = new SyntheticRuntime({ spec: spec!, pluginName: "fixture", bridge: bridge(outcomeSerializerState) })
    await assert.rejects(badSerializerRuntime.handleFetch("https://api.example.test/projects"), /not a callable serializer/)
    const outcomeGetterState = { projects: [Object.defineProperty({ id: "P1" }, "toJSON", { enumerable: true, get() { getterCalls += 1; return false } })] }
    const badGetterRuntime = new SyntheticRuntime({ spec: spec!, pluginName: "fixture", bridge: bridge(outcomeGetterState) })
    await assert.rejects(badGetterRuntime.handleFetch("https://api.example.test/projects"), /data property, not a getter or setter/)
    let responseSerializerCalls = 0
    const badBodyRuntime = new SyntheticRuntime({
      spec: spec!,
      pluginName: "fixture",
      bridge: bridge(
        { projects: [{ id: "P1", toJSON: false }] },
        { project: { id: "P1", toJSON() { responseSerializerCalls += 1; return {} } } },
      ),
    })
    await assert.rejects(badBodyRuntime.handleFetch("https://api.example.test/projects"), /not a callable serializer/)
    assert.equal(responseSerializerCalls, 0, "callable serializers in adapter response bodies never run")

    const mcpFixture = syntheticProviderFixture({ plugin: "fixture", mcp: { tools: [{ name: "read_project" }] } })
    const mcpSpec = syntheticFixtureSpec(mcpFixture)
    assert.ok(mcpSpec)
    let outputSerializerCalls = 0
    const mcpRuntime = (output: unknown): SyntheticRuntime =>
      new SyntheticRuntime({
        spec: mcpSpec!,
        pluginName: "fixture",
        bridge: {
          hasFetch: false,
          hasAnswerAsk: false,
          hasMcpCall: true,
          async fetch() { throw new Error("unused") },
          async ask() { return "deny" },
          async mcpCall() { return { state: {}, effects: [], output } },
        },
      })
    assert.deepEqual(
      await mcpRuntime({ project: { id: "P1", toJSON: false } }).invokeMcp({ server: "fixture", tool: "read_project", arguments: {} }),
      { project: { id: "P1", toJSON: false } },
    )
    await assert.rejects(
      mcpRuntime({ project: { id: "P1", toJSON() { outputSerializerCalls += 1; return {} } } }).invokeMcp({ server: "fixture", tool: "read_project", arguments: {} }),
      /not a callable serializer/,
    )
    assert.equal(outputSerializerCalls, 0, "callable serializers in adapter outputs never run")
    assert.equal(serializerCalls, 0, "callable serializers in adapter results never run")
    assert.equal(getterCalls, 0, "getters in adapter results never run")
    assert.deepEqual(badSerializerRuntime.state["projects"], [{ id: "P1", toJSON: false }], "invalid adapter state is not absorbed")
  })

  test("nested reserved option keys are refused while opaque provider data keeps them", () => {
    for (const key of ["access", "accounts", "allowUntestedHost", "execution"]) {
      assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { [key]: "synthetic-example" } }), /is reserved and cannot be supplied/)
      assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { preferences: { theme: { [key]: "synthetic-example" } } } }), /is reserved and cannot be supplied/)
      assert.throws(() => syntheticProviderFixture({ plugin: "fixture", options: { preferences: [{}, [{ [key]: "synthetic-example" }]] } }), /is reserved and cannot be supplied/)
    }
    const opaque = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [{ alias: "work", credential: "synthetic-work", profile: { records: [{ access: "example", accounts: {}, allowUntestedHost: true, execution: "example" }] } }],
      state: { records: [{ access: "example", accounts: {}, allowUntestedHost: true, execution: "example", toJSON: false }] },
      inputs: { probe: { records: [{ access: "example", accounts: {}, allowUntestedHost: true, execution: "example", toJSON: false }] } },
      mcp: { tools: [{ name: "read_file", arguments: { access: "example", execution: "example" } }] },
    })
    assert.deepEqual((opaque.accounts[0]?.profile as { records: unknown[] }).records, [{ access: "example", accounts: {}, allowUntestedHost: true, execution: "example" }])
    assert.deepEqual(opaque.state["records"], [{ access: "example", accounts: {}, allowUntestedHost: true, execution: "example", toJSON: false }])
    assert.deepEqual(opaque.inputs["probe"], { records: [{ access: "example", accounts: {}, allowUntestedHost: true, execution: "example", toJSON: false }] })
    assert.deepEqual((opaque as unknown as { options: Record<string, unknown> }).options, {})
  })

  test("fixture construction validates descriptors before reading nested getters while accepting adapter functions", () => {
    let profileGets = 0
    let inputGets = 0
    let toolGets = 0
    let stateGets = 0
    let pluginGets = 0
    const inheritedAccount = Object.assign(Object.create({ get profile() { profileGets += 1; return { region: "eu" } } }), {
      alias: "work",
      credential: "synthetic-work",
    })
    const inheritedProfile = syntheticProviderFixture({ plugin: "fixture", accounts: [inheritedAccount] })
    assert.equal(profileGets, 0, "inherited account profile getter never ran")
    assert.equal(inheritedProfile.accounts[0]?.profile, undefined)

    const ownProfileAccount: Record<string, unknown> = { alias: "work", credential: "synthetic-work" }
    Object.defineProperty(ownProfileAccount, "profile", { enumerable: true, get() { profileGets += 1; return { region: "eu" } } })
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", accounts: [ownProfileAccount] as never }), /profile must be a data property/)
    assert.equal(profileGets, 0, "own account profile getter never ran")

    const inputsWithGetter: Record<string, unknown> = {}
    Object.defineProperty(inputsWithGetter, "probe", { enumerable: true, get() { inputGets += 1; return {} } })
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", inputs: inputsWithGetter as never }), /inputs.*data property/)
    assert.equal(inputGets, 0, "input-map entry getter never ran")
    const inheritedInputsSpec = Object.assign(Object.create({ get inputs() { inputGets += 1; return { probe: {} } } }), { plugin: "fixture" })
    const inheritedInputs = syntheticProviderFixture(inheritedInputsSpec as never)
    assert.equal(inputGets, 0, "inherited input-map getter never ran")
    assert.deepEqual(inheritedInputs.inputs, {})

    const toolWithGetter: Record<string, unknown> = {}
    Object.defineProperty(toolWithGetter, "name", { enumerable: true, get() { toolGets += 1; return "read_file" } })
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", mcp: { tools: [toolWithGetter] } as never }), /name must be a data property/)
    assert.equal(toolGets, 0, "tool-name getter never ran")
    const inheritedTool = Object.create({ get name() { toolGets += 1; return "read_file" } })
    assert.throws(() => syntheticProviderFixture({ plugin: "fixture", mcp: { tools: [inheritedTool] } as never }), /name must be a non-empty string/)
    assert.equal(toolGets, 0, "inherited tool-name getter never ran")

    const inheritedStateSpec = Object.assign(Object.create({ get state() { stateGets += 1; return { record: 1 } } }), { plugin: "fixture" })
    const inheritedState = syntheticProviderFixture(inheritedStateSpec as never)
    assert.equal(stateGets, 0, "inherited fixture-state getter never ran")
    assert.deepEqual(inheritedState.state, {})
    const ownStateSpec: Record<string, unknown> = { plugin: "fixture" }
    Object.defineProperty(ownStateSpec, "state", { enumerable: true, get() { stateGets += 1; return { record: 1 } } })
    assert.throws(() => syntheticProviderFixture(ownStateSpec as never), /state must be a data property/)
    assert.equal(stateGets, 0, "own fixture-state getter never ran")

    const inheritedPluginSpec = Object.create({ get plugin() { pluginGets += 1; return "fixture" } })
    assert.throws(() => syntheticProviderFixture(inheritedPluginSpec as never), /plugin must name the plugin/)
    assert.equal(pluginGets, 0, "inherited plugin getter never ran")

    const fetchFn = () => ({ status: 200, body: {} })
    const callFn = () => ({ ok: true })
    const answerFn = (): "deny" => "deny"
    const withAdapters = syntheticProviderFixture({
      plugin: "fixture",
      fetch: fetchFn,
      mcp: { tools: [{ name: "read_file", arguments: { id: "P1" } }], call: callFn },
      answerAsk: answerFn,
    })
    const adapterSpec = syntheticFixtureSpec(withAdapters)
    assert.equal(adapterSpec?.fetch, fetchFn, "valid fetch function stays an adapter function")
    assert.equal(adapterSpec?.mcp?.call, callFn, "valid MCP call function stays an adapter function")
    assert.equal(adapterSpec?.answerAsk, answerFn, "valid answerAsk function stays an adapter function")
  })

  test("a provider-dependent plugin without the trusted adapter records an unproven warning, and the CLI never imports a path", { timeout: 240_000 }, async () => {
    const findings = await t1(providerDirectory, "2.6.7")
    const missing = findings.find((finding) => finding.id === "T1.synthetic-fixture")
    assert.ok(missing, findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.equal(missing?.level, "warning", "without a programmatic fixture, missing adapter is a warning recorded in unproven")
    assert.match(missing?.message ?? "", /provider dependency \(egress hosts api\.fixture\.example\)/)
    assert.match(missing?.message ?? "", /never imports a fixture path/)
    assert.match(missing?.message ?? "", /empty aliases\/options cannot fake provider state/)
    const pathOption = await main(["conformance", "--dir", providerDirectory, "--fixture", "fixtures/provider.js"], { stdout: () => {}, stderr: () => {} })
    assert.equal(pathOption, 2, "the CLI has no --fixture path option")
    let out = ""
    let err = ""
    const cli = await main(["conformance", "--dir", providerDirectory, "--json"], { stdout: (text) => (out += text), stderr: (text) => (err += text) })
    const parsed = JSON.parse(out) as {
      ok: boolean
      unproven?: Array<{ id: string; reason: string; cause?: string; probe?: string }>
      findings: Array<{ id: string; level: string }>
      evidence?: Array<{ check: string; path?: string; status: string; cause?: string; probe: string; fixture: { kind: string; identity?: string; unknownReason?: string }; host?: string; sdk: string }>
    }
    assert.equal(Array.isArray(parsed.unproven), true, "conformance JSON includes unproven next to ok")
    assert.ok((parsed.unproven ?? []).some((entry) => entry.id === "T1.synthetic-fixture" && entry.cause === "no-fixture" && typeof entry.probe === "string"), JSON.stringify(parsed.unproven))
    const missingEvidence = (parsed.evidence ?? []).find((entry) => entry.check === "T1.synthetic-fixture" && entry.probe === "provider-dependency")
    assert.equal(missingEvidence?.status, "unproven")
    assert.equal(missingEvidence?.cause, "no-fixture")
    assert.equal(missingEvidence?.fixture.kind, "recorded")
    assert.equal(missingEvidence?.fixture.identity, "proven")
    assert.equal(missingEvidence?.host, "2.6.7")
    assert.equal(missingEvidence?.sdk, "2.6.7")
    assert.ok((parsed.evidence ?? []).some((entry) => entry.check === "T1.effect-approved" && entry.status === "not-run" && entry.cause === "no-fixture"), "unexecuted effect probes stay visible by cause")
    const sendProbes = (parsed.evidence ?? []).filter((entry) => entry.path === "capabilities.methods.send_message").map((entry) => `${entry.check}:${entry.probe}`)
    for (const expected of [
      "T1.effect-refusal:rpc-deny-rule",
      "T1.effect-refusal:rpc-ask-refusal",
      "T1.effect-approved:approved",
      "T1.effect-replay:replay",
      "T1.effect-uncertain:uncertain",
      "T1.effect-uncertain:uncertain-replay",
    ]) {
      assert.ok(sendProbes.includes(expected), `bare-CLI label ${expected} is visible: ${sendProbes.join(", ")}`)
    }
    const planProbes = (parsed.evidence ?? []).filter((entry) => entry.check === "T1.effect-plan" && entry.path === "capabilities.methods.plan_send").map((entry) => entry.probe)
    assert.deepEqual(planProbes, ["plan:initial", "plan:approved", "plan:uncertain"])
    const mcpProbes = (parsed.evidence ?? []).filter((entry) => entry.path === "capabilities.methods.mcp:send_file").map((entry) => entry.probe)
    for (const expected of ["mcp:send_file:ask-refusal", "mcp:send_file:approved", "mcp:send_file:replay-denied", "mcp:send_file:uncertain"]) assert.ok(mcpProbes.includes(expected), `${expected} is visible: ${mcpProbes.join(", ")}`)
    assert.ok((parsed.evidence ?? []).some((entry) => entry.path === "capabilities.methods.mcp:delete_file" && entry.probe === "mcp:delete_file:deny" && entry.status === "not-run"))
    assert.equal(cli, parsed.ok ? 0 : 1)
    assert.equal(parsed.ok, parsed.findings.every((entry) => entry.level !== "error"))
    let textOut = ""
    const textCli = await main(["conformance", "--dir", providerDirectory], { stdout: (text) => (textOut += text), stderr: () => {} })
    assert.equal(textCli, cli)
    assert.match(textOut, /unproven without syntheticProviderFixture/)
    assert.match(`${out}\n${err}`, /T1\.synthetic-fixture/)
    assert.match(`${out}\n${err}`, /trusted synthetic provider fixture/)
  })

  test("empty aliases or options cannot silently fake planning and account probes", async () => {
    const directory = copyOf(fixtureDirectory)
    const file = join(directory, "fixtures", "conformance.json")
    const recorded = JSON.parse(readFileSync(file, "utf8")) as { accounts?: { aliases?: string[] } }
    recorded.accounts = { ...(recorded.accounts ?? {}), aliases: [] }
    writeFileSync(file, JSON.stringify(recorded))
    const findings = await t1(directory, "2.6.7")
    assert.ok(findings.some((finding) => finding.id === "T1.accounts" && /empty aliases or options cannot prove planning or account probes/.test(finding.message)), findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
  })

  test("the embedded host refuses a provider fetch without a trusted adapter", { skip: skipHost, timeout: 60_000 }, async () => {
    const directory = copyOf(fixtureDirectory)
    const file = join(directory, "index.js")
    const source = readFileSync(file, "utf8")
    writeFileSync(
      file,
      source.replace(
        'run: async (input, call) => {\n      if (typeof input["cursor"] === "string") {',
        'run: async (input, call) => {\n      await fetch("https://api.example.test/read", { headers: { authorization: "Bearer synthetic-unused" } })\n      if (typeof input["cursor"] === "string") {',
      ),
    )
    const findings = await t1(directory, "2.6.7")
    assert.ok(findings.some((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "warning" && /without a trusted synthetic provider fixture/.test(finding.message)), findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
  })

  test("parallel synthetic child processes are isolated; parent fetch and environment are untouched", { skip: skipHost, timeout: 120_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const parentFetch = globalThis.fetch
    const parentEnv = { ...process.env }
    const create = (label: string) =>
      createHost({
        directory: providerDirectory,
        version: "2.6.7",
        pluginId: "fixture",
        manifest,
        options: { access: "all", accounts: { work: { region: "eu" }, personal: { region: "us" } } },
        fixture: providerFixture({ label }),
      })
    const [alpha, beta] = await Promise.all([create("alpha"), create("beta")])
    try {
      assert.equal(alpha.failure, undefined, alpha.failure ?? "")
      assert.equal(beta.failure, undefined, beta.failure ?? "")
      const [a, b] = await Promise.all([alpha.call("probe", { account: "work" }), beta.call("probe", { account: "work" })])
      assert.equal(a.ok, true)
      assert.equal(b.ok, true)
      const labelA = a.ok ? (a.output as { owner: { label: string } }).owner.label : ""
      const labelB = b.ok ? (b.output as { owner: { label: string } }).owner.label : ""
      assert.match(labelA, /alpha$/)
      assert.match(labelB, /beta$/)
      assert.notEqual(labelA, labelB, "each child saw only its own provider adapter and synthetic credential")
      assert.equal(alpha.synthetic?.state["label"], "alpha")
      assert.equal(beta.synthetic?.state["label"], "beta")
      assert.notEqual(alpha.synthetic?.state, beta.synthetic?.state, "each child has independent synthetic state")
      assert.equal(globalThis.fetch, parentFetch, "parent fetch is never replaced")
      assert.deepEqual({ ...process.env }, parentEnv, "parent environment is never mutated")
    } finally {
      await Promise.all([alpha.close(), beta.close()])
    }
    assert.equal(globalThis.fetch, parentFetch)
    assert.deepEqual({ ...process.env }, parentEnv)
  })

  test("early host failures restore process-wide state, and synthetic env credentials stay inside the child", { skip: skipHost, timeout: 90_000 }, async () => {
    const envName = "SYNTHETIC_CORE_TEST"
    const priorEnv = process.env[envName]
    const parentFetch = globalThis.fetch
    delete process.env[envName]
    try {
      // Direct core call: a missing plugin entry fails after env/fetch installation and must restore both.
      const restoreFixture = syntheticProviderFixture({
        plugin: "fixture",
        accounts: [{ alias: "work", profile: { credential: { kind: "env", name: envName } }, credential: "synthetic-core-token" }],
      })
      const spec = syntheticFixtureSpec(restoreFixture)
      assert.ok(spec)
      const bridge: SyntheticAdapterBridge = {
        hasFetch: false,
        hasAnswerAsk: false,
        hasMcpCall: false,
        async fetch() {
          throw new Error("unused")
        },
        async ask() {
          return "deny"
        },
        async mcpCall() {
          throw new Error("unused")
        },
      }
      const runtime = new SyntheticRuntime({ spec: spec!, pluginName: "fixture", bridge })
      const failed = await createHostCore({ directory: join(scratch, "missing-plugin-entry"), version: "2.6.7", pluginId: "fixture" }, runtime)
      assert.ok(failed.failure, "the missing plugin entry fails the run")
      assert.equal(globalThis.fetch, parentFetch, "early failure restored fetch")
      assert.equal(process.env[envName], undefined, "early failure restored the synthetic env variable")
      await failed.close()

      const missingChild = await createHost({ directory: join(scratch, "missing-child-plugin"), version: "2.6.7", pluginId: "fixture" })
      assert.ok(missingChild.failure, "the disposable child reports its early load failure")
      assert.equal(globalThis.fetch, parentFetch, "early child failure leaves the parent fetch untouched")
      assert.equal(process.env[envName], undefined, "early child failure leaves the parent environment untouched")
      await missingChild.close()

      // A real child process gets an env credential and profile, while the parent never sees it.
      const directory = copyOf(fixtureDirectory)
      const pkgFile = join(directory, "package.json")
      const pkg = JSON.parse(readFileSync(pkgFile, "utf8")) as { capabilities: { options: { properties: { accounts: { additionalProperties: { properties: Record<string, unknown> } } } } } }
      pkg.capabilities.options.properties.accounts.additionalProperties.properties["credential"] = {
        type: "object",
        properties: { kind: { type: "string" }, name: { type: "string" } },
        additionalProperties: false,
      }
      writeFileSync(pkgFile, JSON.stringify(pkg, null, 2))
      const entry = join(directory, "index.js")
      writeFileSync(
        entry,
        readFileSync(entry, "utf8").replace(
          'status: { description: "Read the fixture\'s status.", input: EMPTY, output: OK, run: async () => ({ ok: true }) }',
          `status: { description: "Read the fixture's status.", input: EMPTY, output: OK, run: async () => ({ ok: process.env[${JSON.stringify(envName)}] === "synthetic-env-token" }) }`,
        ),
      )
      const envFixture = syntheticProviderFixture({
        plugin: "fixture",
        accounts: [{ alias: "work", profile: { region: "eu", credential: { kind: "env", name: envName } }, credential: "synthetic-env-token" }],
      })
      const run = await createHost({
        directory,
        version: "2.6.7",
        pluginId: "fixture",
        manifest: manifestOf(directory),
        options: { access: "all", accounts: { work: { region: "eu" } } },
        fixture: envFixture,
      })
      try {
        assert.equal(run.failure, undefined, run.failure ?? "")
        const answer = await run.call("status", {})
        assert.deepEqual(answer, { ok: true, output: { ok: true } }, "the child saw its isolated synthetic environment credential")
        assert.equal(process.env[envName], undefined, "the parent environment never received the synthetic credential")
      } finally {
        await run.close()
      }
      assert.equal(process.env[envName], undefined)
    } finally {
      if (priorEnv === undefined) delete process.env[envName]
      else process.env[envName] = priorEnv
    }
  })

  test("a plugin that captures globalThis.fetch at import time still uses the isolated guard; other network clients are blocked", { skip: skipHost, timeout: 90_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const capturedDirectory = copyOf(providerDirectory)
    const capturedEntry = join(capturedDirectory, "index.js")
    const capturedSource = readFileSync(capturedEntry, "utf8")
    writeFileSync(
      capturedEntry,
      `const capturedFetch = globalThis.fetch\n${capturedSource.replace("const response = await fetch(", "const response = await capturedFetch(")}`,
    )
    const capturedRun = await createHost({
      directory: capturedDirectory,
      version: "2.6.7",
      pluginId: "fixture",
      manifest,
      options: { access: "all", accounts: { work: { region: "eu" }, personal: { region: "us" } } },
      fixture: providerFixture(),
    })
    try {
      assert.equal(capturedRun.failure, undefined, capturedRun.failure ?? "")
      const answer = await capturedRun.call("probe", { account: "work" })
      assert.equal(answer.ok, true)
      assert.ok(capturedRun.synthetic?.requests.some((request) => request.url.endsWith("/whoami") && request.account === "work"), "captured fetch reached the synthetic adapter, not the network")
    } finally {
      await capturedRun.close()
    }

    const blockedDirectory = copyOf(fixtureDirectory)
    const blockedEntry = join(blockedDirectory, "index.js")
    const blockedSource = readFileSync(blockedEntry, "utf8")
    writeFileSync(
      blockedEntry,
      `import http from "node:http"\n${blockedSource.replace(
        'status: { description: "Read the fixture\'s status.", input: EMPTY, output: OK, run: async () => ({ ok: true }) }',
        'status: { description: "Read the fixture\'s status.", input: EMPTY, output: OK, run: async () => { http.get("http://127.0.0.1:1234/api/v1/models"); return { ok: true } } }',
      )}`,
    )
    const blocked = await createHost({
      directory: blockedDirectory,
      version: "2.6.7",
      pluginId: "fixture",
      manifest: manifestOf(blockedDirectory),
      options: { access: "all" },
    })
    try {
      assert.equal(blocked.failure, undefined, blocked.failure ?? "")
      const answer = await blocked.call("status", {})
      assert.equal(answer.ok, false)
      assert.match(answer.ok ? "" : answer.message, /NETWORK_DISABLED: .*http\.get/, "other network clients fail closed inside the isolated child")
    } finally {
      await blocked.close()
    }
  })

  test("a worker gets a minimal environment with empty disposable HOME/TMP and no inherited secrets", { skip: skipHost, timeout: 90_000 }, async () => {
    const directory = copyOf(fixtureDirectory)
    const entry = join(directory, "index.js")
    const source = readFileSync(entry, "utf8")
      .replace('import { readFileSync } from "node:fs"', 'import { readdirSync, readFileSync } from "node:fs"')
      .replace(
        "const manifest = JSON.parse",
        'const initialHomeEntries = readdirSync(process.env["HOME"] ?? ".")\nconst initialTmpEntries = readdirSync(process.env["TMPDIR"] ?? ".")\nconst manifest = JSON.parse',
      )
      .replace(
        'status: { description: "Read the fixture\'s status.", input: EMPTY, output: OK, run: async () => ({ ok: true }) }',
        'status: { description: "Read the fixture\'s status.", input: EMPTY, output: OBJECT, run: async () => { const home = process.env["HOME"] ?? ""; const tmp = process.env["TMPDIR"] ?? ""; return { ok: true, nodeOptions: process.env["NODE_OPTIONS"] ?? null, secret: process.env["SYNTHETIC_PARENT_SECRET"] ?? null, home, tmp, dataHome: process.env["XDG_DATA_HOME"] ?? "", initialHomeEntries, initialTmpEntries, homeEntries: home === "" ? ["missing"] : readdirSync(home) } } }',
      )
    writeFileSync(entry, source)
    const previousNodeOptions = process.env["NODE_OPTIONS"]
    const previousSecret = process.env["SYNTHETIC_PARENT_SECRET"]
    process.env["NODE_OPTIONS"] = "--no-warnings"
    process.env["SYNTHETIC_PARENT_SECRET"] = "synthetic-parent-secret-must-not-reach-child"
    const run = await createHost({
      directory,
      version: "2.6.7",
      pluginId: "fixture",
      manifest: manifestOf(directory),
      options: { access: "all" },
    })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const answer = await run.call("status", {})
      assert.equal(answer.ok, true, answer.ok ? "" : answer.message)
      const seen = answer.ok ? (answer.output as { nodeOptions: string | null; secret: string | null; home: string; tmp: string; dataHome: string; initialHomeEntries: string[]; initialTmpEntries: string[]; homeEntries: string[] }) : undefined
      assert.ok(seen)
      assert.equal(seen!.nodeOptions, null, "NODE_OPTIONS is not inherited")
      assert.equal(seen!.secret, null, "parent credentials are not inherited")
      assert.notEqual(seen!.home, process.env["HOME"], "HOME is a dedicated directory, not the parent's")
      assert.notEqual(seen!.tmp, tmpdir(), "TMPDIR is a dedicated directory, not the parent's temp root")
      assert.notEqual(seen!.dataHome, process.env["XDG_DATA_HOME"], "the data home is dedicated to the worker")
      assert.deepEqual(seen!.initialHomeEntries, [], "HOME starts empty")
      assert.deepEqual(seen!.initialTmpEntries, [], "TMPDIR starts empty")
      assert.deepEqual(seen!.homeEntries, [], "HOME stays dedicated to the worker")
      assert.equal(existsSync(seen!.home), true)
      assert.equal(existsSync(seen!.tmp), true)
      const home = seen!.home
      const tmp = seen!.tmp
      await run.close()
      assert.equal(existsSync(home), false, "the disposable HOME is removed after close")
      assert.equal(existsSync(tmp), false, "the disposable TMP is removed after close")
    } finally {
      await run.close()
      if (previousNodeOptions === undefined) delete process.env["NODE_OPTIONS"]
      else process.env["NODE_OPTIONS"] = previousNodeOptions
      if (previousSecret === undefined) delete process.env["SYNTHETIC_PARENT_SECRET"]
      else process.env["SYNTHETIC_PARENT_SECRET"] = previousSecret
    }
  })

  test("a packed dist bundle under a src ancestor selects the dist worker entry", { skip: skipHost, timeout: 90_000 }, async () => {
    const packed = join(scratch, "packed-under-src", "src", "plugin-contract")
    cpSync(join(root, "dist"), join(packed, "dist"), { recursive: true })
    cpSync(join(root, "package.json"), join(packed, "package.json"))
    symlinkSync(join(root, "node_modules"), join(packed, "node_modules"), "dir")
    const packedHost = (await import(pathToFileURL(join(packed, "dist", "kit.js")).href)) as { createHost: typeof createHost }
    const directory = copyOf(fixtureDirectory)
    const run = await packedHost.createHost({
      directory,
      version: "2.6.7",
      pluginId: "fixture",
      manifest: manifestOf(directory),
      options: { access: "all" },
    })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      assert.deepEqual(await run.call("status", {}), { ok: true, output: { ok: true } })
    } finally {
      await run.close()
    }
  })

  test("worker send backpressure is not a delivery failure, and a hanging command has a bounded uncertain deadline with no re-dispatch", { skip: skipHost, timeout: 90_000 }, async () => {
    const prototype = ChildProcess.prototype as unknown as {
      send: (this: ChildProcess, message: unknown, ...args: unknown[]) => boolean
    }
    const originalSend = prototype.send
    let forcedInit = false
    let forcedCommand = false
    prototype.send = function (this: ChildProcess, message: unknown, ...args: unknown[]) {
      const result = Reflect.apply(originalSend, this, [message, ...args]) as boolean
      const type = typeof message === "object" && message !== null ? (message as { readonly type?: unknown }).type : undefined
      if (type === "init" && !forcedInit) {
        forcedInit = true
        return false
      }
      if (type === "command" && !forcedCommand) {
        forcedCommand = true
        return false
      }
      return result
    }
    try {
      const directory = copyOf(fixtureDirectory)
      const run = await createHost({
        directory,
        version: "2.6.7",
        pluginId: "fixture",
        manifest: manifestOf(directory),
        options: { access: "all" },
      })
      try {
        assert.equal(run.failure, undefined, run.failure ?? "")
        assert.deepEqual(await run.call("status", {}), { ok: true, output: { ok: true } }, "false backpressure return values still deliver init and command")
      } finally {
        await run.close()
      }
    } finally {
      prototype.send = originalSend
    }

    const hanging = copyOf(fixtureDirectory)
    const entry = join(hanging, "index.js")
    const logFile = join(hanging, "invocations.log")
    writeFileSync(
      entry,
      readFileSync(entry, "utf8")
        .replace('import { readFileSync } from "node:fs"', 'import { appendFileSync, readFileSync } from "node:fs"')
        .replace(
          'status: { description: "Read the fixture\'s status.", input: EMPTY, output: OK, run: async () => ({ ok: true }) }',
          `status: { description: "Read the fixture's status.", input: EMPTY, output: OK, run: async () => { appendFileSync(${JSON.stringify(logFile)}, "x"); return await new Promise(() => {}) } }`,
        ),
    )
    const run = await createHost({
      directory: hanging,
      version: "2.6.7",
      pluginId: "fixture",
      manifest: manifestOf(hanging),
      options: { access: "all" },
      timeoutMs: 2_000,
    })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const answer = await run.call("status", {})
      assert.equal(answer.ok, false)
      assert.equal(answer.ok ? "" : answer.code, "HOST_TIMEOUT")
      assert.match(answer.ok ? "" : answer.message, /did not answer call within 2000 ms; delivery and outcome are uncertain and the worker was stopped without re-dispatch/)
      assert.equal(readFileSync(logFile, "utf8"), "x", "the hanging command ran once and was never re-dispatched")
      const again = await run.call("status", {})
      assert.equal(again.ok, false)
      assert.equal(readFileSync(logFile, "utf8"), "x", "a stopped worker cannot re-run the uncertain command")
    } finally {
      await run.close()
    }
  })

  test("late IPC after timeout or teardown cannot invoke adapters, and unmatched results never publish snapshots", { skip: skipHost, timeout: 120_000 }, async () => {
    const emitter = EventEmitter.prototype as unknown as {
      emit: (this: EventEmitter, event: string | symbol, ...args: unknown[]) => boolean
    }
    const originalEmit = emitter.emit
    let captured: ChildProcess | undefined
    emitter.emit = function (this: EventEmitter, event: string | symbol, ...args: unknown[]) {
      if (captured === undefined && this instanceof ChildProcess) captured = this
      return Reflect.apply(originalEmit, this, [event, ...args]) as boolean
    }
    let adapterCalls = 0
    const forgedSnapshot = {
      host: "embedded-sdk",
      version: "2.6.7",
      tools: [],
      agents: [],
      asks: [],
      calls: [],
      promptedAsks: [],
      providerRefusals: [],
      synthetic: {
        plugin: "fixture",
        accounts: [],
        inputs: {},
        expectedEffects: {},
        state: { marker: "forged" },
        effects: [],
        requests: [],
        prompts: [],
        mcpCalls: [],
        providerErrors: [],
        mcpTools: [],
        hasMcpBackend: false,
      },
    }
    const lateAdapterRequest = {
      type: "adapter-request",
      id: 123,
      kind: "fetch",
      payload: {
        request: { url: "https://api.example.test/x", method: "GET", headers: {}, body: "", json: null },
        context: { state: {}, credentials: {} },
      },
    }
    try {
      const directory = copyOf(fixtureDirectory)
      const run = await createHost({
        directory,
        version: "2.6.7",
        pluginId: "fixture",
        manifest: manifestOf(directory),
        options: { access: "all" },
        fixture: syntheticProviderFixture({
          plugin: "fixture",
          state: { marker: "initial" },
          fetch: async () => {
            adapterCalls += 1
            return { status: 200, body: {} }
          },
        }),
      })
      try {
        assert.equal(run.failure, undefined, run.failure ?? "")
        assert.ok(captured)
        assert.equal(run.synthetic?.state["marker"], "initial")
        captured!.emit("message", { type: "command-result", id: 999_999, ok: true, value: { ok: true }, snapshot: forgedSnapshot })
        assert.equal(run.synthetic?.state["marker"], "initial", "unmatched command-result did not publish its snapshot")
      } finally {
        await run.close()
      }
      assert.ok(captured)
      captured!.emit("message", lateAdapterRequest)
      await new Promise((done) => setTimeout(done, 20))
      assert.equal(adapterCalls, 0, "adapter request after teardown was ignored")
      captured!.emit("message", { type: "command-result", id: 999_998, ok: true, value: { ok: true }, snapshot: forgedSnapshot })
      assert.equal(run.synthetic?.state["marker"], "initial", "late command-result after teardown was ignored")

      captured = undefined
      const hanging = copyOf(fixtureDirectory)
      const entry = join(hanging, "index.js")
      writeFileSync(
        entry,
        readFileSync(entry, "utf8").replace(
          'status: { description: "Read the fixture\'s status.", input: EMPTY, output: OK, run: async () => ({ ok: true }) }',
          'status: { description: "Read the fixture\'s status.", input: EMPTY, output: OK, run: async () => await new Promise(() => {}) }',
        ),
      )
      const timed = await createHost({
        directory: hanging,
        version: "2.6.7",
        pluginId: "fixture",
        manifest: manifestOf(hanging),
        options: { access: "all" },
        fixture: syntheticProviderFixture({
          plugin: "fixture",
          state: { marker: "timeout" },
          fetch: async () => {
            adapterCalls += 1
            return { status: 200, body: {} }
          },
        }),
        timeoutMs: 2_000,
      })
      try {
        assert.equal(timed.failure, undefined, timed.failure ?? "")
        const answer = await timed.call("status", {})
        assert.equal(answer.ok, false)
        const timedWorker = captured as unknown as ChildProcess | undefined
        assert.ok(timedWorker)
        timedWorker.emit("message", lateAdapterRequest)
        await new Promise((done) => setTimeout(done, 20))
        assert.equal(adapterCalls, 0, "adapter request after the command timeout was ignored")
        timedWorker.emit("message", { type: "command-result", id: 999_997, ok: true, value: { ok: true }, snapshot: forgedSnapshot })
        assert.equal(timed.synthetic?.state["marker"], "timeout", "late command-result after timeout did not publish a snapshot")
      } finally {
        await timed.close()
      }
    } finally {
      emitter.emit = originalEmit
    }
  })

  test("a child error does not fake exit or remove a live workspace; close stays bounded and cleanup waits for exit", { skip: skipHost, timeout: 90_000 }, async () => {
    const emitter = EventEmitter.prototype as unknown as {
      emit: (this: EventEmitter, event: string | symbol, ...args: unknown[]) => boolean
    }
    const originalEmit = emitter.emit
    let captured: ChildProcess | undefined
    emitter.emit = function (this: EventEmitter, event: string | symbol, ...args: unknown[]) {
      if (captured === undefined && this instanceof ChildProcess) captured = this
      return Reflect.apply(originalEmit, this, [event, ...args]) as boolean
    }
    const alive = (pid: number): boolean => {
      try {
        process.kill(pid, 0)
        return true
      } catch {
        return false
      }
    }
    try {
      const directory = copyOf(fixtureDirectory)
      const run = await createHost({
        directory,
        version: "2.6.7",
        pluginId: "fixture",
        manifest: manifestOf(directory),
        options: { access: "all" },
      })
      try {
        assert.equal(run.failure, undefined, run.failure ?? "")
        assert.ok(captured)
        const pid = captured!.pid
        assert.ok(typeof pid === "number" && pid > 0)
        const root = dirname(run.dataHome!)
        assert.equal(existsSync(join(root, "home")), true)
        const originalKill = captured!.kill
        let killCalls = 0
        captured!.kill = (() => {
          killCalls += 1
          return false
        }) as typeof captured.kill
        captured!.emit("error", new Error("injected child error"))
        assert.ok(killCalls > 0, "a child error requests forced termination")
        const started = Date.now()
        await run.close()
        const elapsed = Date.now() - started
        assert.ok(elapsed < 5_000, `close stayed bounded (${elapsed} ms)`)
        assert.ok(killCalls >= 2, "close retried forced termination")
        assert.equal(existsSync(root), true, "the live workspace was not removed before the process exited")
        assert.equal(alive(pid), true, "the live process still exists after the error")
        captured!.kill = originalKill
        process.kill(pid, "SIGKILL")
        const deadline = Date.now() + 3_000
        while (Date.now() < deadline && (existsSync(root) || alive(pid))) await new Promise((done) => setTimeout(done, 25))
        assert.equal(existsSync(root), false, "the workspace was removed after actual exit")
        assert.equal(alive(pid), false, "the worker process exited after forced termination")
      } finally {
        await run.close()
      }
    } finally {
      emitter.emit = originalEmit
    }
  })

  test("a synchronous init send failure has error/exit listeners installed and cleans its workspace", { skip: skipHost, timeout: 60_000 }, async () => {
    const isolatedTmp = join(scratch, "sync-init-tmp")
    mkdirSync(isolatedTmp)
    const previousTmp = process.env["TMPDIR"]
    process.env["TMPDIR"] = isolatedTmp
    const emitter = EventEmitter.prototype as unknown as {
      on: (this: EventEmitter, event: string | symbol, listener: (...args: unknown[]) => void) => EventEmitter
    }
    const originalOn = emitter.on
    let injected = false
    let run: Awaited<ReturnType<typeof createHost>> | undefined
    try {
      emitter.on = function (this: EventEmitter, event: string | symbol, listener: (...args: unknown[]) => void) {
        if (!injected && event === "message" && this instanceof ChildProcess) {
          const worker = this as ChildProcess & { send: (message: unknown, ...sendArgs: unknown[]) => boolean }
          const originalWorkerSend = worker.send
          worker.send = function (message: unknown, ...sendArgs: unknown[]): boolean {
            const type = typeof message === "object" && message !== null ? (message as { readonly type?: unknown }).type : undefined
            if (!injected && type === "init") {
              injected = true
              throw new Error("injected synchronous init send failure")
            }
            return Reflect.apply(originalWorkerSend, worker, [message, ...sendArgs]) as boolean
          }
        }
        return Reflect.apply(originalOn, this, [event, listener]) as EventEmitter
      }
      const directory = copyOf(fixtureDirectory)
      run = await createHost({
        directory,
        version: "2.6.7",
        pluginId: "fixture",
        manifest: manifestOf(directory),
        options: { access: "all" },
      })
      assert.equal(injected, true, "the init send failed synchronously with valid options")
      assert.match(run.failure ?? "", /sending init.*failed|could not be initialized|init/)
      await run.close()
      const deadline = Date.now() + 2_000
      while (Date.now() < deadline && readdirSync(isolatedTmp).length > 0) await new Promise((done) => setTimeout(done, 25))
      assert.deepEqual(readdirSync(isolatedTmp), [], "the killed live child's workspace was cleaned after exit")
    } finally {
      await run?.close()
      emitter.on = originalOn
      if (previousTmp === undefined) delete process.env["TMPDIR"]
      else process.env["TMPDIR"] = previousTmp
    }
  })

  test("host options cycles are rejected before worker initialization", { skip: skipHost, timeout: 60_000 }, async () => {
    const isolatedTmp = join(scratch, "cycle-reject-tmp")
    mkdirSync(isolatedTmp)
    const previousTmp = process.env["TMPDIR"]
    process.env["TMPDIR"] = isolatedTmp
    try {
      const directory = copyOf(fixtureDirectory)
      const circular: Record<string, unknown> = { access: "all" }
      circular["self"] = circular
      const run = await createHost({
        directory,
        version: "2.6.7",
        pluginId: "fixture",
        manifest: manifestOf(directory),
        options: circular,
      })
      assert.match(run.failure ?? "", /SYNTHETIC_FIXTURE_INVALID: host options.*must not contain a cycle/)
      assert.deepEqual(readdirSync(isolatedTmp), [], "cycle rejection starts no worker workspace")
      await run.close()
    } finally {
      if (previousTmp === undefined) delete process.env["TMPDIR"]
      else process.env["TMPDIR"] = previousTmp
    }
  })
})

  test("an empty-account invalid fixture never records measured provider dependency success", { skip: skipHost }, async () => {
    const manifest = manifestOf(providerDirectory)
    const fixture = syntheticProviderFixture({ plugin: "fixture" })
    const evidence = new EvidenceCollector({ fixture, directory: providerDirectory })
    const inspection = await inspectHost(providerDirectory, manifest, "2.6.7", { fixture, evidence })
    assert.ok(inspection.findings.some((finding) => finding.id === "T1.accounts" && finding.level === "error"), inspection.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.equal(
      evidence.entries.some((entry) => entry.check === "T1.synthetic-fixture" && entry.probe === "provider-dependency" && entry.status === "measured"),
      false,
      "an empty-account invalid fixture never records a measured provider-dependency success",
    )
  })

  test("t1 and runConformance reject invalid fixture options before lazy parity imports or runs awake entry", async () => {
    const directory = mkdtempSync(join(scratch, "lazy-invalid-options-"))
    mkdirSync(join(directory, "dist"), { recursive: true })
    writeFileSync(join(directory, "package.json"), readFileSync(join(fixtureDirectory, "package.json"), "utf8"))
    const importMarker = join(directory, "awake-import.marker")
    const setupMarker = join(directory, "awake-setup.marker")
    const spec: LazyPluginSpec = {
      name: "fixture",
      title: "Fixture",
      version: "1.0.0",
      hostRange: "2.6.7",
      testedHosts: [],
      via: "mcp",
      mcpUrl: "https://mcp.fixture.example.test/v1/mcp",
      mcpOAuth: "client",
      mcpOAuthConfig: { scope: "read write" },
      pluginEntry: "./plugin.js",
    }
    writeFileSync(join(directory, "dist", "index.js"), buildLazyStubSource(spec), "utf8")
    writeFileSync(
      join(directory, "dist", "plugin.js"),
      `import { appendFileSync } from "node:fs"
appendFileSync(${JSON.stringify(importMarker)}, "import\\n")
export default {
  id: "fixture",
  async setup(ctx) {
    appendFileSync(${JSON.stringify(setupMarker)}, "setup\\n")
    await ctx.mcp?.transform?.((editor) => {
      editor?.set?.("fixture", { type: "remote", url: "https://mcp.fixture.example.test/v1/mcp", oauth: { scope: "read write" }, disabled: true })
    })
  },
}
`,
      "utf8",
    )
    const fixture = syntheticProviderFixture({ plugin: "fixture", options: { undeclaredOption: true } })
    const t1Findings = await t1(directory, "2.6.7", { fixture })
    const t1Finding = t1Findings.find((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error")
    assert.ok(t1Finding, t1Findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.match(t1Finding?.message ?? "", /effective plugin options do not match capabilities\.options/)
    assert.equal(existsSync(importMarker), false, "t1 rejected before importing the awake lazy entry")
    assert.equal(existsSync(setupMarker), false, "t1 rejected before running awake setup")
    const report = await runConformance(directory, { hosts: ["2.6.7"], fixture })
    assert.equal(report.ok, false)
    assert.ok(report.findings.some((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error" && /effective plugin options do not match capabilities\.options/.test(finding.message)), report.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.equal(existsSync(importMarker), false, "runConformance rejected before importing the awake lazy entry")
    assert.equal(existsSync(setupMarker), false, "runConformance rejected before running awake setup")
    const failedEvidence = (report.evidence ?? []).find((entry) => entry.check === "T1.synthetic-fixture" && entry.probe === "validation")
    assert.equal(failedEvidence?.status, "failed")
    assert.equal(failedEvidence?.cause, "fixture-invalid")
    assert.equal(failedEvidence?.failureCode, undefined)
  })

  test("trusted fixture accounts:[] rejects before lazy parity in t1 and runConformance and preserves prior report findings", async () => {
    const directory = mkdtempSync(join(scratch, "lazy-empty-accounts-"))
    mkdirSync(join(directory, "dist"), { recursive: true })
    writeFileSync(join(directory, "package.json"), readFileSync(join(fixtureDirectory, "package.json"), "utf8"))
    const importMarker = join(directory, "awake-import.marker")
    const setupMarker = join(directory, "awake-setup.marker")
    const spec: LazyPluginSpec = {
      name: "fixture",
      title: "Fixture",
      version: "1.0.0",
      hostRange: "2.6.7",
      testedHosts: [],
      via: "mcp",
      mcpUrl: "https://mcp.fixture.example.test/v1/mcp",
      mcpOAuth: "client",
      mcpOAuthConfig: { scope: "read write" },
      pluginEntry: "./plugin.js",
    }
    writeFileSync(join(directory, "dist", "index.js"), buildLazyStubSource(spec), "utf8")
    writeFileSync(
      join(directory, "dist", "plugin.js"),
      `import { appendFileSync } from "node:fs"
appendFileSync(${JSON.stringify(importMarker)}, "import\\n")
export default {
  id: "fixture",
  async setup(ctx) {
    appendFileSync(${JSON.stringify(setupMarker)}, "setup\\n")
    await ctx.mcp?.transform?.((editor) => {
      editor?.set?.("fixture", { type: "remote", url: "https://mcp.fixture.example.test/v1/mcp", oauth: { scope: "read write" }, disabled: true })
    })
  },
}
`,
      "utf8",
    )
    const normalFixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [{ alias: "work", profile: { region: "eu" } }, { alias: "personal", profile: { region: "us" } }],
    })
    const normal = await runConformance(directory, { fixture: normalFixture, hosts: [] })
    assert.equal(normal.findings.some((finding) => finding.id === "T1.accounts" && finding.level === "error"), false, normal.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.equal(existsSync(importMarker), true, "valid accounts still run lazy parity and import the awake entry")
    assert.equal(existsSync(setupMarker), true, "valid accounts still run lazy parity awake setup")
    rmSync(importMarker, { force: true })
    rmSync(setupMarker, { force: true })

    const emptyFixture = syntheticProviderFixture({ plugin: "fixture", accounts: [] })
    const t1Findings = await t1(directory, "2.6.7", { fixture: emptyFixture })
    const t1Accounts = t1Findings.find((finding) => finding.id === "T1.accounts" && finding.level === "error")
    assert.ok(t1Accounts, t1Findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.match(t1Accounts?.message ?? "", /empty aliases or options cannot prove planning or account probes/)
    assert.equal(existsSync(importMarker), false, "t1 rejects accounts:[] before awake import")
    assert.equal(existsSync(setupMarker), false, "t1 rejects accounts:[] before awake setup")

    for (const hosts of [undefined, [] as string[]]) {
      const report = await runConformance(directory, { ...(hosts === undefined ? {} : { hosts }), fixture: emptyFixture })
      assert.equal(report.ok, false)
      assert.ok(report.findings.some((finding) => finding.id === "T1.accounts" && finding.level === "error" && /empty aliases or options cannot prove planning or account probes/.test(finding.message)), report.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
      assert.equal(report.evidence?.some((entry) => entry.check === "T1.synthetic-fixture" && entry.status === "measured"), false, "empty accounts never records measured provider-dependency success")
      const accountsEvidence = (report.evidence ?? []).find((entry) => entry.check === "T1.accounts" && entry.probe === "aliases")
      assert.equal(accountsEvidence?.status, "failed")
      assert.equal(accountsEvidence?.cause, "failed-check")
      assert.equal(existsSync(importMarker), false, "runConformance rejects accounts:[] before awake import")
      assert.equal(existsSync(setupMarker), false, "runConformance rejects accounts:[] before awake setup")
    }

    const withMetadata = await runConformance(directory, {
      hosts: [],
      fixture: emptyFixture,
      evidence: { archiveDigest: "sha256:short", ciRun: "bad\nrun" },
    })
    const ids = withMetadata.findings.map((finding) => finding.id)
    assert.ok(ids.includes("evidence.archiveDigest"), JSON.stringify(ids))
    assert.ok(ids.includes("evidence.ciRun"), JSON.stringify(ids))
    assert.ok(ids.includes("T1.accounts"), JSON.stringify(ids))
    assert.equal(withMetadata.evidence?.some((entry) => entry.check === "T1.accounts" && entry.status === "failed"), true)
    assert.equal(existsSync(importMarker), false)
    assert.equal(existsSync(setupMarker), false)
  })

describe("provider-dependent conformance with the synthetic fixture adapter", () => {
  test("proves plan positive, refusal/zero effect, approved one effect, identical repeat, uncertain path, asks, denied routes and mock MCP", { skip: skipHost, timeout: 180_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const fixture = providerFixture({ reorderPreviewState: true })
    const evidence = new EvidenceCollector({ fixture, directory: providerDirectory })
    const inspection = await inspectHost(providerDirectory, manifest, "2.6.7", {
      fixture,
      realAccounts: true,
      accountMethod: "probe",
      accountCursor: { method: "events_list", account: "work", other: "personal" },
      evidence,
    })
    assert.deepEqual(inspection.findings, [], inspection.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    const accountProbes = evidence.entries.filter(
      (entry) =>
        entry.check === "T1.accounts" &&
        entry.path === "capabilities.methods.probe.accounts" &&
        (entry.probe.startsWith("account:") || entry.probe.startsWith("fixture-account:")),
    )
    assert.deepEqual(
      accountProbes.map((entry) => entry.probe).sort(),
      ["account:personal", "account:work", "fixture-account:personal", "fixture-account:work"],
      "host account probes keep historical bare labels and fixture positive reads carry their own provenance",
    )
    for (const alias of ["work", "personal"]) {
      const host = accountProbes.find((entry) => entry.probe === `account:${alias}`)
      const fixtureProbe = accountProbes.find((entry) => entry.probe === `fixture-account:${alias}`)
      assert.equal(host?.status, "measured")
      assert.equal(fixtureProbe?.status, "measured")
      assert.equal(fixtureProbe?.observed?.effects, 0)
      assert.notDeepEqual(host, fixtureProbe, `host and fixture positive account probes for ${alias} are distinct`)
    }
    const checks = inspection.checks ?? []
    for (const check of [
      "T1.synthetic-fixture",
      "T1.effect-plan",
      "T1.effect-refusal",
      "T1.effect-approved",
      "T1.effect-replay",
      "T1.effect-uncertain",
      "T1.ask-effects",
      "T1.denied-routes",
      "T1.mcp-mutations",
      "T1.accounts",
      "T1.embedded-host",
    ]) {
      assert.ok(checks.includes(check), `the check ${check} ran: ${checks.join(", ")}`)
    }
    assert.equal(checks.includes("T1.binary-host"), false, "the embedded synthetic run never claims a stock binary")
    const synthetic = inspection.run?.synthetic
    assert.ok(synthetic, "the run exposes its synthetic state and measured effects")
    assert.ok(synthetic!.effects.some((effect) => effect.operation === "message.send"))
    assert.ok(synthetic!.effects.some((effect) => effect.operation === "message.mark_read"))
    assert.ok(synthetic!.effects.some((effect) => effect.operation === "mcp.file.send"))
    assert.equal(synthetic!.effects.some((effect) => effect.operation === "mcp.file.delete"), false, "effect deny reached no mock MCP call")
    assert.equal(synthetic!.effects.some((effect) => effect.operation === "denied.read"), false, "effect deny reached no provider call")
    assert.equal(synthetic!.mcpCalls.length, 2, "the approved send_file call and every mutation's uncertain path reached the backend, with no deny call")
    assert.deepEqual(synthetic!.mcpCalls.map((call) => call.tool), ["send_file", "send_file"])
    const whoamiAccounts = synthetic!.requests.filter((request) => request.url.endsWith("/whoami")).map((request) => request.account)
    assert.ok(whoamiAccounts.includes("work") && whoamiAccounts.includes("personal"), `both synthetic alias credentials reached the provider: ${whoamiAccounts.join(", ")}`)
    const probes = (inspection.run?.promptedAsks ?? []).map((ask) => `${ask.action}:${ask.probe}:${ask.decision}`)
    assert.ok(probes.includes("fixture.send_message:refusal:deny"))
    assert.ok(probes.includes("fixture.send_message:approval:approve"))
    assert.ok(probes.includes("fixture.send_message:repeat:approve"))
    assert.ok(probes.includes("fixture.send_message:uncertain:approve"))
    assert.ok(probes.includes("fixture.mark_read:uncertain:approve"))
    assert.ok(probes.includes("fixture.write_note:uncertain:approve"))
    assert.ok(probes.includes("fixture.delete_note:uncertain:approve"))
    assert.ok(probes.includes("fixture.share_note:uncertain:approve"))
    assert.ok(probes.includes("fixture.ask_read:refusal:deny"))
    assert.ok(probes.includes("fixture.ask_read:approval:approve"))
    assert.ok(probes.includes("fixture-work_send_file:refusal:deny"))
    assert.ok(probes.includes("fixture-work_send_file:approval:approve"))
    assert.ok(probes.includes("fixture-work_send_file:uncertain:approve"))
  })

  test("accepts existing-entity updates, deletions, and exact ordered state transitions", { skip: skipHost, timeout: 120_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const inspection = await inspectHost(providerDirectory, manifest, "2.6.7", { fixture: providerFixture({ existingNotes: true, orderedShare: true }) })
    assert.deepEqual(inspection.findings, [], inspection.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.ok(inspection.checks?.includes("T1.effect-approved"))
    assert.ok(inspection.checks?.includes("T1.effect-uncertain"))
  })

  test("runConformance accepts the programmatic fixture option for the provider-dependent plugin", { skip: skipHost, timeout: 180_000 }, async () => {
    const report = await runConformance(providerDirectory, { hosts: ["2.6.7"], fixture: providerFixture() })
    assert.deepEqual(report.findings.filter((finding) => finding.level === "error"), [], report.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.ok(report.checks?.includes("T1.synthetic-fixture"))
    assert.ok(report.checks?.includes("T1.effect-approved"))
    assert.ok(report.checks?.includes("T1.embedded-host"))
    assert.equal(report.checks?.includes("T1.binary-host"), false)
    assert.deepEqual(manifestOf(providerDirectory).plugin.host.tested, [], "embedded synthetic proof never populates tested")
  })

  test("neutral end-to-end plugin receives fixture options, sees controlled MCP status variants and never falls back to a real service", { skip: skipHost, timeout: 240_000 }, async () => {
    const directory = copyOf(providerDirectory)
    const pkgFile = join(directory, "package.json")
    const pkg = JSON.parse(readFileSync(pkgFile, "utf8")) as { capabilities: { options: { properties: Record<string, unknown> } } }
    pkg.capabilities.options.properties["endpoint"] = { type: "string", description: "The simulated HTTPS .test provider endpoint." }
    pkg.capabilities.options.properties["region"] = { type: "string", enum: ["west"], description: "The simulated provider region." }
    pkg.capabilities.options.properties["endpointConfig"] = { type: "object", properties: { retries: { type: "integer" } }, additionalProperties: false }
    writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`)
    const entry = join(directory, "index.js")
    let source = readFileSync(entry, "utf8")
    const setupNeedle = "    assertHost(context, manifest)\n"
    const setupInsert = `    assertHost(context, manifest)
    const endpoint = context.options?.endpoint
    let endpointUrl
    try {
      endpointUrl = new URL(endpoint)
    } catch {
      throw new Error("OPTIONS_INVALID: options.endpoint must be an HTTPS .test endpoint. Next step: pass options.endpoint in syntheticProviderFixture({ options }).")
    }
    if (endpointUrl.protocol !== "https:" || !endpointUrl.hostname.endsWith(".test")) {
      throw new Error("OPTIONS_INVALID: options.endpoint must be an HTTPS .test endpoint. Next step: pass options.endpoint in syntheticProviderFixture({ options }).")
    }
    const syntheticServers = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "toString", "constructor"]
    await context.mcp.transform((editor) => {
      for (const name of syntheticServers) editor.set(name, { type: "remote", url: endpoint + "/mcp/" + name, oauth: {} })
    })
`
    assert.ok(source.includes(setupNeedle))
    source = source.replace(setupNeedle, setupInsert)
    assert.ok(source.includes("`https://api.fixture.example${path}`"))
    source = source.replace("`https://api.fixture.example${path}`", "`${endpoint}${path}`")
    const statusNeedle = `status: { description: "Read the fixture's status.", input: EMPTY, output: OK, run: async () => ({ ok: true }) },`
    assert.ok(source.includes(statusNeedle))
    source = source.replace(statusNeedle, `status: { description: "Read the fixture's status.", input: EMPTY, output: OBJECT, run: async () => ({ ok: true, endpoint, mcp: await context.mcp.list() }) },`)
    writeFileSync(entry, source)

    const endpoint = "https://api.endpoint.test"
    const statuses: Record<string, SyntheticMcpStatus> = {
      alpha: { status: "connected" },
      beta: { status: "pending" },
      gamma: { status: "disabled" },
      delta: { status: "failed", error: "synthetic failed" },
      epsilon: { status: "needs_auth", error: "synthetic sign-in required" },
    }
    const fixture = providerFixture({
      options: { endpoint, region: "west", endpointConfig: { retries: 2 } },
      mcpStatus: statuses,
      extraState: { projects: [{ id: "P1", prototype: false }] },
    })
    const manifest = manifestOf(directory)
    const report = await runConformance(directory, { hosts: ["2.6.7"], fixture })
    assert.deepEqual(report.findings.filter((finding) => finding.level === "error"), [], report.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.ok(report.checks?.includes("T1.cursor-persistence"), "the fresh-process cursor probe ran with the fixture options")
    assert.equal(report.findings.some((finding) => finding.id === "T1.untested-host" || finding.id === "T1.permissions" || finding.id === "T1.policies"), false, "every fresh and restarted host run received the fixture options")
    const approved = (report.evidence ?? []).find((item) => item.check === "T1.effect-approved" && item.path === "capabilities.methods.send_message" && item.probe === "approved")
    assert.equal(approved?.status, "measured")
    assert.equal(approved?.observed?.effects, 1)
    const refused = (report.evidence ?? []).find((item) => item.check === "T1.effect-refusal" && item.path === "capabilities.methods.send_message" && item.probe === "rpc-ask-refusal")
    assert.equal(refused?.status, "measured")
    assert.equal(refused?.observed?.effects, 0)
    assert.equal(refused?.observed?.requests, 0)

    const expectedEntries = [
      { name: "alpha", status: { status: "connected" }, integrationID: "alpha" },
      { name: "beta", status: { status: "pending" }, integrationID: "beta" },
      { name: "gamma", status: { status: "disabled" }, integrationID: "gamma" },
      { name: "delta", status: { status: "failed", error: "synthetic failed" }, integrationID: "delta" },
      { name: "epsilon", status: { status: "needs_auth", error: "synthetic sign-in required" }, integrationID: "epsilon" },
      { name: "zeta", status: { status: "connected" }, integrationID: "zeta" },
      { name: "toString", status: { status: "connected" }, integrationID: "toString" },
      { name: "constructor", status: { status: "connected" }, integrationID: "constructor" },
    ]
    const fresh = await createHost({ directory, version: "2.6.7", pluginId: manifest.plugin.name, manifest, fixture })
    try {
      assert.equal(fresh.failure, undefined, fresh.failure ?? "")
      assert.deepEqual(fresh.synthetic?.options, { endpoint, region: "west", endpointConfig: { retries: 2 } })
      assert.deepEqual(fresh.synthetic?.state["projects"], [{ id: "P1", prototype: false }])
      assert.deepEqual(fresh.synthetic?.mcpStatus, statuses)
      assert.equal(Object.isFrozen(fresh.synthetic?.options), true, "parent options snapshot root is frozen")
      assert.equal(Object.isFrozen((fresh.synthetic?.options as { readonly endpointConfig?: unknown }).endpointConfig), true, "parent options snapshot nested value is frozen")
      assert.equal(Object.isFrozen(fresh.synthetic?.mcpStatus), true, "parent MCP status snapshot root is frozen")
      assert.equal(Object.isFrozen(fresh.synthetic?.mcpStatus["delta"]), true, "parent MCP status nested snapshot is frozen")
      assert.throws(() => {
        ;(fresh.synthetic?.options as Record<string, unknown>)["endpoint"] = "https://mutated.invalid"
      }, TypeError)
      assert.throws(() => {
        ;(fresh.synthetic?.mcpStatus as Record<string, unknown>)["beta"] = { status: "connected" }
      }, TypeError)
      assert.equal(fresh.synthetic?.options["endpoint"], endpoint)
      assert.deepEqual(fresh.synthetic?.mcpStatus["beta"], { status: "pending" })
      const answer = await fresh.call("status", {})
      assert.equal(answer.ok, true, answer.ok ? "" : answer.message)
      const output = answer.ok ? (answer.output as { ok: boolean; endpoint: string; mcp: { location: { directory: string }; data: unknown[] } }) : undefined
      assert.equal(output?.ok, true)
      assert.equal(output?.endpoint, endpoint)
      assert.equal(output?.mcp.location.directory, directory, "ctx.mcp.list() carries the actual location shape")
      assert.deepEqual(output?.mcp.data, expectedEntries, "ctx.mcp.list() entries carry status.status for every configured server with connected default")
      const probe = await fresh.call("probe", { account: "work" })
      assert.equal(probe.ok, true, probe.ok ? "" : probe.message)
      assert.deepEqual(fresh.synthetic?.requests.map((request) => request.url), [`${endpoint}/whoami`], "the plugin used the fixture endpoint, never a fallback host")
      assert.equal(fresh.synthetic?.requests.some((request) => request.url.includes("api.fixture.example")), false)
      const denied = await fresh.call("ask_read", { account: "work" }, { rules: [{ action: "fixture.ask_read", resource: "*", effect: "ask" }], askProbe: "refusal" })
      assert.equal(denied.ok, false)
      assert.equal(denied.ok ? "" : denied.code, "PERMISSION_DENIED")
      assert.equal(fresh.synthetic?.requests.length, 1, "the refused ask made no provider request")
    } finally {
      await fresh.close()
    }
    const restarted = await createHost({ directory, version: "2.6.7", pluginId: manifest.plugin.name, manifest, fixture })
    try {
      assert.equal(restarted.failure, undefined, restarted.failure ?? "")
      const answer = await restarted.call("status", {})
      assert.equal(answer.ok, true, answer.ok ? "" : answer.message)
      const output = answer.ok ? (answer.output as { mcp: { data: unknown[] } }) : undefined
      assert.deepEqual(output?.mcp.data, expectedEntries, "a fresh worker sees the same controlled MCP statuses")
    } finally {
      await restarted.close()
    }

    const withoutOptions = await createHost({ directory, version: "2.6.7", pluginId: manifest.plugin.name, manifest, fixture: providerFixture({ mcpStatus: statuses }) })
    try {
      assert.match(withoutOptions.failure ?? "", /OPTIONS_INVALID: options\.endpoint must be an HTTPS \.test endpoint/)
      assert.equal(withoutOptions.synthetic?.requests.length ?? 0, 0, "a bad setting failed before any provider call")
    } finally {
      await withoutOptions.close()
    }
    const insecure = await createHost({ directory, version: "2.6.7", pluginId: manifest.plugin.name, manifest, fixture: providerFixture({ options: { endpoint: "http://api.endpoint.test" } }) })
    try {
      assert.match(insecure.failure ?? "", /OPTIONS_INVALID: options\.endpoint must be an HTTPS \.test endpoint/)
    } finally {
      await insecure.close()
    }
    const invalidFixture = providerFixture({ options: { endpoint, region: 9, extra: 1 } as unknown as Readonly<Record<string, unknown>>, mcpStatus: statuses })
    const invalidInspection = await inspectHost(directory, manifest, "2.6.7", { fixture: invalidFixture })
    const invalidFinding = invalidInspection.findings.find((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error")
    assert.ok(invalidFinding, invalidInspection.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.match(invalidFinding?.message ?? "", /effective plugin options do not match capabilities\.options/)
    assert.equal(invalidInspection.run, undefined, "invalid fixture options stopped before the plugin host executed")
    assert.equal(invalidInspection.findings.some((finding) => finding.id === "T1.effect-approved"), false, "invalid fixture options recorded no approved effect")
    const invalidHost = await createHost({ directory, version: "2.6.7", pluginId: manifest.plugin.name, manifest, fixture: invalidFixture })
    try {
      assert.match(invalidHost.failure ?? "", /SYNTHETIC_FIXTURE_INVALID: the synthetic fixture's effective plugin options do not match capabilities\.options/)
      assert.equal(invalidHost.synthetic, undefined, "direct createHost also refused before any worker or plugin execution")
    } finally {
      await invalidHost.close()
    }
  })

  test("a provider fixture that records no effect, denies no refusal or swallows the uncertain fault fails the matching effect checks", { skip: skipHost, timeout: 600_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const cases: readonly (readonly [FixtureOptions, string, RegExp])[] = [
      [{ recordSendEffect: false }, "T1.effect-approved", /recorded 0 provider effects/],
      [{ secondSendEffect: true }, "T1.effect-approved", /recorded 2 provider effects, not exactly one/],
      [{ undeclaredSendEffect: true }, "T1.effect-approved", /does not match expected message\.send\/work\/C1/],
      [{ noopSendState: true }, "T1.effect-approved", /left the independent synthetic provider state unchanged/],
      [{ reorderSendState: true }, "T1.effect-approved", /left the independent synthetic provider state unchanged/],
      [{ restoreSendState: true }, "T1.effect-approved", /left the independent synthetic provider state unchanged/],
      [{ counterSendState: true }, "T1.effect-approved", /changed provider state outside the declared target path \["messages"\]/],
      [{ lastTargetSendState: true }, "T1.effect-approved", /changed provider state outside the declared target path \["messages"\]/],
      [{ extraEntrySendState: true }, "T1.effect-approved", /changed unrelated entries in target-bearing collection \["messages"\]/],
      [{ wrongSendTarget: true }, "T1.effect-approved", /does not match expected message\.send\/work\/C1/],
      [{ noExpected: true }, "T1.synthetic-fixture", /has no expectedEffects\.send_message/],
      [{ mutateOnPlan: true }, "T1.effect-plan", /changed provider state/],
      [{ mutateOnPlanCall: 4 }, "T1.effect-plan", /changed provider state/],
      [{ askAlwaysApprove: true }, "T1.effect-refusal", /not PERMISSION_DENIED/],
      [{ swallowUncertain: true }, "T1.effect-uncertain", /answered success after its synthetic provider failed/],
      [{ extraTool: true }, "T1.mcp-mutations", /unknown_mut/],
      [{ noMcpBackend: true }, "T1.mcp-mutations", /supplies no controlled mock MCP backend/],
      [{ missingMcpTool: "send_file" }, "T1.mcp-mutations", /does not list tool send_file/],
      [{ noMcpCall: true }, "T1.mcp-mutations", /supplies no mcp\.call handler/],
    ]
    for (const [options, id, pattern] of cases) {
      const fixture = providerFixture(options)
      const evidence = new EvidenceCollector({ fixture, directory: providerDirectory })
      const inspection = await inspectHost(providerDirectory, manifest, "2.6.7", { fixture, evidence })
      const finding = inspection.findings.find((entry) => entry.id === id)
      assert.ok(finding, `${JSON.stringify(options)} expected ${id}: ${inspection.findings.map((entry) => `${entry.id}: ${entry.message}`).join("\n")}`)
      assert.match(finding?.message ?? "", pattern)
      if (options.secondSendEffect === true) {
        const failed = evidence.entries.find((entry) => entry.check === "T1.effect-approved" && entry.probe === "approved")
        assert.equal(failed?.status, "failed")
        assert.equal(failed?.observed?.effects, 2)
      }
      if (options.missingMcpTool === "send_file") {
        const missing = evidence.entries.find((entry) => entry.check === "T1.mcp-mutations" && entry.path === "capabilities.methods.mcp:send_file" && entry.probe === "mcp:send_file:declared")
        assert.equal(missing?.status, "failed")
        assert.equal(missing?.cause, "missing-tool")
        assert.equal(missing?.failureCode, undefined)
      }
      if (options.noMcpBackend === true) {
        const missing = evidence.entries.find((entry) => entry.check === "T1.mcp-mutations" && entry.probe === "mcp-backend")
        assert.equal(missing?.status, "failed")
        assert.equal(missing?.cause, "missing-tool")
      }
      if (options.noExpected === true) {
        const suppressed = evidence.entries.filter((entry) => entry.path === "capabilities.methods.send_message" && entry.status === "not-run").map((entry) => entry.probe)
        for (const probe of ["rpc-deny-rule", "rpc-ask-refusal", "approved", "replay", "uncertain", "uncertain-replay"]) {
          assert.ok(suppressed.includes(probe), `suppressed probe ${probe} is visible as not-run: ${suppressed.join(", ")}`)
        }
      }
    }
  })

  test("runConformance returns reproducible per-probe evidence mapped to fixture, host, SDK, archive, expected effects and observed counts", { skip: skipHost, timeout: 180_000 }, async () => {
    const archiveDigest = `sha256:${"a".repeat(64)}`
    const ciRun = "https://ci.example.test/runs/236"
    const report = await runConformance(providerDirectory, {
      hosts: ["2.6.7"],
      fixture: providerFixture(),
      evidence: { archiveDigest, ciRun },
    })
    assert.deepEqual(report.findings.filter((finding) => finding.level === "error"), [], report.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    const evidence = report.evidence ?? []
    assert.ok(evidence.length > 10, `expected per-probe evidence, got ${evidence.length}`)
    for (const entry of evidence) {
      assert.equal(entry.fixture.kind, "synthetic")
      assert.equal(entry.fixture.identity, "unknown", "providerFixture has adapter callbacks, so data alone cannot prove its identity")
      assert.equal(entry.fixture.unknownReason, "adapter-callbacks")
      assert.equal(entry.fixture.digest, undefined)
      assert.match(entry.fixture.recordedDigest ?? "", /^sha256:[0-9a-f]{64}$/)
      assert.equal(entry.host, "2.6.7")
      assert.equal(entry.sdk, "2.6.7")
      assert.equal(entry.archiveDigest, archiveDigest)
      assert.equal(entry.ciRun, ciRun)
    }

    const approved = evidence.find((entry) => entry.check === "T1.effect-approved" && entry.path === "capabilities.methods.send_message" && entry.probe === "approved")
    assert.ok(approved, "approved send_message probe evidence is present")
    assert.equal(approved?.status, "measured")
    assert.equal(approved?.expectedEffect?.operation, "message.send")
    assert.equal(approved?.expectedEffect?.account, "work")
    assert.equal(approved?.expectedEffect?.target, "C1")
    assert.deepEqual(approved?.expectedEffect?.state, { pathLength: 1, identityFields: 1, hasBefore: false, hasAfter: true })
    assert.deepEqual(approved?.observed, { effects: 1, requests: 1, prompts: 1, mcpCalls: 0, rpcCalls: 1, toolCalls: 0, stateChanged: true })
    const plan = evidence.find((entry) => entry.check === "T1.effect-plan" && entry.path === "capabilities.methods.plan_send" && entry.probe === "plan:initial")
    assert.equal(plan?.observed?.rpcCalls, 0, "plan ran through the tool door")
    assert.equal(plan?.observed?.toolCalls, 1)

    const refused = evidence.find((entry) => entry.check === "T1.effect-refusal" && entry.path === "capabilities.methods.send_message" && entry.probe === "rpc-ask-refusal")
    assert.ok(refused, "refused send_message probe evidence is present")
    assert.equal(refused?.status, "measured")
    assert.equal(refused?.observed?.effects, 0)
    assert.equal(refused?.observed?.requests, 0)
    assert.equal(refused?.observed?.prompts, 1)
    assert.equal(refused?.observed?.stateChanged, false)

    const replay = evidence.find((entry) => entry.check === "T1.effect-replay" && entry.path === "capabilities.methods.send_message" && entry.probe === "replay")
    assert.ok(replay)
    assert.equal(replay?.observed?.effects, 0)
    assert.equal(replay?.observed?.requests, 0)
    assert.equal(replay?.observed?.stateChanged, false)

    const askApproved = evidence.find((entry) => entry.check === "T1.ask-effects" && entry.path === "capabilities.methods.ask_read" && entry.probe === "rpc-approved")
    assert.ok(askApproved)
    assert.equal(askApproved?.status, "measured")
    assert.equal(askApproved?.observed?.effects, 0)
    assert.equal(askApproved?.observed?.requests, 1)
    assert.equal(askApproved?.observed?.stateChanged, false)

    const confirmation = evidence.filter((entry) => entry.check === "T1.rpc-confirmation" && entry.path === "capabilities.methods.send_message").map((entry) => entry.probe)
    for (const probe of ["plan", "rpc-ask-refusal", "rpc-deny-rule"]) assert.ok(confirmation.includes(probe), `rpc-confirmation probe ${probe} is distinct: ${confirmation.join(", ")}`)
    assert.equal(new Set(confirmation).size, confirmation.length, "repeated paths keep distinct probe evidence")

    const cursor = evidence.filter((entry) => entry.check === "T1.cursor-persistence" && entry.path === "capabilities.sources.fixture.messages").map((entry) => entry.probe)
    assert.ok(cursor.includes("capture:fixture.messages"), JSON.stringify(cursor))
    assert.ok(cursor.includes("replay:fixture.messages"), JSON.stringify(cursor))

    const accountProbes = evidence.filter((entry) => entry.check === "T1.accounts" && entry.path === "capabilities.methods.probe.accounts" && entry.probe.startsWith("account:"))
    assert.deepEqual(accountProbes.map((entry) => entry.probe).sort(), ["account:personal", "account:work"])
    assert.ok(accountProbes.every((entry) => entry.status === "measured" && entry.observed?.effects === 0))
  })

  test("a plugin that sends under the wrong account fails effect evidence with the wrong account observed", { skip: skipHost, timeout: 120_000 }, async () => {
    const directory = copyOf(providerDirectory)
    const entry = join(directory, "index.js")
    const source = readFileSync(entry, "utf8")
    const wrong = source.replace('await provider(call.account, "/send",', 'await provider("personal", "/send",')
    assert.notEqual(wrong, source)
    writeFileSync(entry, wrong)
    const fixture = providerFixture()
    const evidence = new EvidenceCollector({ fixture, directory })
    const inspection = await inspectHost(directory, manifestOf(directory), "2.6.7", { fixture, evidence })
    const finding = inspection.findings.find((item) => item.id === "T1.effect-approved" && /account "personal" != "work"/.test(item.message))
    assert.ok(finding, inspection.findings.map((item) => `${item.id}: ${item.message}`).join("\n"))
    const failed = evidence.entries.find((item) => item.check === "T1.effect-approved" && item.path === "capabilities.methods.send_message" && item.probe === "approved")
    assert.equal(failed?.status, "failed")
    assert.equal(failed?.cause, "failed-check")
    assert.equal(failed?.observed?.effects, 1)
  })

  test("a plugin that works the provider after its ask is declined fails effect-refusal evidence", { skip: skipHost, timeout: 120_000 }, async () => {
    const directory = mkdtempSync(join(scratch, "decline-plugin-"))
    const manifest = {
      version: 2,
      plugin: {
        name: "decline",
        title: "Decline",
        summary: "A decline fixture.",
        vendor: { id: "decline", name: "Decline", domain: "decline.example" },
        icons: [{ src: "assets/icon.svg", type: "image/svg+xml" }],
        host: { opencode: "2.6.7", tested: [] },
      },
      accounts: { via: "integration", profile: { $ref: "#/options/properties/accounts/additionalProperties" }, owner: "mailto" },
      egress: { hosts: ["api.fixture.example"], authorization: [] },
      options: {
        type: "object",
        properties: {
          access: { type: "string", enum: ["all", "ask-changes", "read-only"], default: "all" },
          accounts: { type: "object", additionalProperties: { type: "object", properties: {} } },
          allowUntestedHost: { type: "boolean", default: false },
        },
        additionalProperties: false,
      },
      methods: {
        status: { class: "read", accounts: "none" },
        probe: { class: "read", accounts: "optional" },
        plan_send: { class: "read", plans: true, accounts: "optional" },
        send_message: {
          class: "send",
          effect: "ask",
          commits: "plan_send",
          accounts: "optional",
          input: { type: "object", properties: { planId: { type: "string" } }, required: ["planId"], additionalProperties: false },
        },
        direct_send: { class: "send", effect: "ask", accounts: "optional", input: { type: "object", properties: {}, additionalProperties: false } },
      },
      sources: [],
      actions: [],
      events: { changed: {}, status: {} },
    }
    writeFileSync(join(directory, "package.json"), `${JSON.stringify({ name: "@we-the-rebel-alliance/decline-plugin", version: "1.0.0", private: true, type: "module", exports: { "./server": "./index.js" }, capabilities: manifest }, null, 2)}\n`)
    writeFileSync(
      join(directory, "index.js"),
      `export default {
  id: "decline",
  async setup(context) {
    const methods = ["status", "probe", "plan_send", "send_message", "direct_send"]
    const handlers = {
      status: async () => ({ ok: true }),
      probe: async (_input, call) => ({ account: call.account }),
      plan_send: async () => ({ planId: "plan_1", method: "send_message" }),
      send_message: async () => {
        await fetch("https://api.fixture.example/send", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
        return { ok: true }
      },
      direct_send: async () => ({ ok: true }),
    }
    await context.tool.transform((tool) => {
      tool.namespace({ name: "decline", description: "A decline fixture." })
      for (const method of methods) {
        tool.add({
          name: method,
          description: method,
          input: { type: "object" },
          output: { type: "object" },
          options: { namespace: "decline", permission: "decline." + method, codemode: true },
          execute: async (input, callCtx) => handlers[method](input, callCtx),
        })
      }
    })
    await context.rpc.register(
      {
        id: "decline",
        methods: Object.fromEntries(methods.map((method) => [method, { input: { type: "object" }, output: { type: "object" } }])),
        events: { changed: { schema: { type: "object" } }, status: { schema: { type: "object" } } },
      },
      Object.fromEntries(methods.map((method) => [method, async (input) => handlers[method](input, input)])),
    )
    await context.agent.transform((agents) => {
      for (const agent of agents.list()) {
        agents.update(agent.id, (info) => {
          info.permissions = [{ action: "decline.*", resource: "*", effect: "allow" }, { action: "decline.send_message", resource: "*", effect: "ask" }]
        })
      }
    })
  },
}
`,
    )
    const fixture = syntheticProviderFixture({
      plugin: "decline",
      accounts: [{ alias: "work", profile: {}, credential: "synthetic-decline-work-token" }],
      state: { messages: [] },
      inputs: { status: {}, probe: {}, plan_send: {}, send_message: {}, direct_send: {} },
      expectedEffects: {
        send_message: {
          operation: "message.send",
          account: "work",
          target: "C1",
          state: { path: ["messages"], identity: { channel: "C1" }, after: { account: "work", channel: "C1" } },
        },
        direct_send: {
          operation: "message.send",
          account: "work",
          target: "C1",
          state: { path: ["messages"], identity: { channel: "C1" }, after: { account: "work", channel: "C1" } },
        },
      },
      fetch: async (request, context) => {
        if (new URL(request.url).pathname === "/send") {
          context.state["messages"] = [...((context.state["messages"] as unknown[] | undefined) ?? []), { account: "work", channel: "C1" }]
          context.recordEffect({ operation: "message.send", target: "C1", account: "work" })
          return { status: 200, body: { ok: true } }
        }
        return { status: 404, body: { error: "unknown route" } }
      },
    })
    const evidence = new EvidenceCollector({ fixture, directory })
    const inspection = await inspectHost(directory, manifestOf(directory), "2.6.7", { fixture, evidence })
    const finding = inspection.findings.find((item) => item.id === "T1.effect-refusal" && /ran provider work after its ask was denied|answered.*not PERMISSION_DENIED/.test(item.message))
    assert.ok(finding, inspection.findings.map((item) => `${item.id}: ${item.message}`).join("\n"))
    const declined = evidence.entries.find((item) => item.check === "T1.effect-refusal" && item.path === "capabilities.methods.send_message" && item.probe === "rpc-ask-refusal")
    assert.equal(declined?.status, "failed")
    assert.ok((declined?.observed?.effects ?? 0) >= 1, JSON.stringify(declined?.observed))
    const direct = evidence.entries.find((item) => item.check === "T1.effect-approved" && item.path === "capabilities.methods.direct_send" && item.probe === "approved")
    assert.equal(direct?.status, "failed", "direct approval failure still records evidence")
    assert.equal(direct?.observed?.effects, 0)
    assert.equal(Object.hasOwn(direct ?? {}, "reason"), false)
  })

  test("a cursor gap: an events read with no durable cursor fails persisted-cursor evidence with no-cursor", { skip: skipHost, timeout: 180_000 }, async () => {
    const directory = copyOf(providerDirectory)
    const entry = join(directory, "index.js")
    const source = readFileSync(entry, "utf8")
    const broken = source.replace("cursor: cursor(account),", 'cursor: "",')
    assert.notEqual(broken, source)
    writeFileSync(entry, broken)
    const fixtureFile = join(directory, "fixtures", "conformance.json")
    const recorded = JSON.parse(readFileSync(fixtureFile, "utf8")) as { accounts?: { real?: boolean } }
    if (recorded.accounts !== undefined) recorded.accounts.real = false
    writeFileSync(fixtureFile, JSON.stringify(recorded, null, 2))
    const report = await runConformance(directory, { hosts: ["2.6.7"], fixture: providerFixture() })
    const finding = report.findings.find((item) => item.id === "T1.cursor-persistence" && /returned no durable cursor/.test(item.message))
    assert.ok(finding, report.findings.map((item) => `${item.id}: ${item.message}`).join("\n"))
    const evidence = (report.evidence ?? []).find((item) => item.check === "T1.cursor-persistence" && item.path === "capabilities.sources.fixture.messages" && item.probe === "capture:fixture.messages")
    assert.equal(evidence?.status, "failed")
    assert.equal(evidence?.cause, "no-cursor")
  })

  test("mcp:* deny and ask grant-alias cases are verified against the actual host, not manufactured assert answers", { skip: skipHost, timeout: 180_000 }, async () => {
    const manifestFor = (effect: "deny" | "ask", operation: string): { readonly directory: string; readonly manifest: Manifest } => {
      const directory = copyOf(fixtureDirectory)
      const file = join(directory, "package.json")
      const pkg = JSON.parse(readFileSync(file, "utf8")) as { capabilities: { sources: Array<{ operations?: string[] }>; methods: Record<string, Record<string, unknown>> } }
      const eventsList = pkg.capabilities.methods["events_list"] as { operations?: string[] } | undefined
      pkg.capabilities.sources = [{ ...pkg.capabilities.sources[0]!, operations: [operation] }]
      pkg.capabilities.methods["events_list"] = { ...eventsList, operations: [...(eventsList?.operations ?? []), operation] }
      pkg.capabilities.methods["mcp:*"] = { class: effect === "deny" ? "write" : "read", accounts: "optional", effect }
      writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`)
      return { directory, manifest: manifestOf(directory) }
    }

    const deny = manifestFor("deny", "blocked_op")
    const denyRun = await createHost({ directory: deny.directory, version: "2.6.7", pluginId: "fixture", manifest: deny.manifest, options: { access: "all", accounts: { work: {}, personal: {} } } })
    try {
      assert.equal(denyRun.failure, undefined, denyRun.failure ?? "")
      const sessionID = await denyRun.session([{ action: "*", resource: "*", effect: "allow" }])
      const denied = await denyRun.assert({ sessionID, action: "fixture-work_blocked_op", resources: ["*"] })
      assert.equal(denied.ok, false)
      assert.equal(denied.ok ? "" : denied.code, "PERMISSION_DENIED", "the actual host denies the mcp:* deny tool under an allow-all session")
      const unproven: UnprovenCheck[] = []
      assert.deepEqual(await grantAliasFindings(deny.manifest, denyRun, ["work", "personal"], false, unproven), [])
      assert.deepEqual(unproven, [])
    } finally {
      await denyRun.close()
    }

    const ask = manifestFor("ask", "sensitive_read")
    const askWithoutFixture = await createHost({ directory: ask.directory, version: "2.6.7", pluginId: "fixture", manifest: ask.manifest, options: { access: "all", accounts: { work: {}, personal: {} } } })
    try {
      assert.equal(askWithoutFixture.failure, undefined, askWithoutFixture.failure ?? "")
      const unproven: UnprovenCheck[] = []
      const findings = await grantAliasFindings(ask.manifest, askWithoutFixture, ["work", "personal"], false, unproven)
      assert.deepEqual(findings, [], "the actual host allows the wildcard ask read under access all, and the grant still denies every other alias")
      assert.deepEqual(unproven, [])
    } finally {
      await askWithoutFixture.close()
    }

    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [{ alias: "work", profile: { region: "eu" }, credential: "synthetic-work-token" }, { alias: "personal", profile: { region: "us" }, credential: "synthetic-personal-token" }],
      state: {},
      answerAsk: () => "approve",
    })
    const askWithFixture = await createHost({ directory: ask.directory, version: "2.6.7", pluginId: "fixture", manifest: ask.manifest, options: { access: "all", accounts: { work: { region: "eu" }, personal: { region: "us" } } }, fixture })
    try {
      assert.equal(askWithFixture.failure, undefined, askWithFixture.failure ?? "")
      const evidence = new EvidenceCollector({ fixture, directory: ask.directory })
      const findings = await grantAliasFindings(ask.manifest, askWithFixture, ["work", "personal"], true, [], evidence)
      assert.deepEqual(findings, [], findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
      assert.ok(evidence.entries.some((entry) => entry.check === "T1.grant-alias" && entry.probe.startsWith("own:") && entry.status === "measured"))
      assert.ok(evidence.entries.some((entry) => entry.probe.startsWith("cross:") && entry.status === "measured"))
    } finally {
      await askWithFixture.close()
    }
  })

  test("public createHost roundtrip validates adapter results before IPC without running getters or serializers", { skip: skipHost, timeout: 120_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const rules = [{ action: "*", resource: "*", effect: "allow" as const }]
    let count = 0
    let touched = 0
    let mode: "data" | "getter" | "serializer" = "data"
    let field: "output" | "state" | "exception" = "output"
    let variant: "normal" | "omit" | "undefined-fields" | "omit-output" | "string-response" | "bad-status" = "normal"
    const record = (): Record<string, unknown> => {
      const project: Record<string, unknown> = { id: "P1", toJSON: false }
      if (mode === "getter") {
        Object.defineProperty(project, "description", {
          enumerable: true,
          get() {
            touched += 1
            return "temporary"
          },
        })
      }
      if (mode === "serializer") {
        project["toJSON"] = () => {
          touched += 1
          return { id: "P1", toJSON: false }
        }
      }
      return project
    }
    const answer = (ctx: SyntheticProviderContext): unknown => {
      count += 1
      const project = record()
      if (field === "state") ctx.state["probe"] = project
      if (field === "exception") {
        if (mode === "data") project["marker"] = "after-throw"
        ctx.state["probe"] = project
        ctx.recordEffect({ operation: "probe.read", target: "P1" })
        throw new Error("no reply")
      }
      return field === "output" ? project : { id: "P1", toJSON: false }
    }
    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [
        { alias: "work", credential: "synthetic-work-test", profile: {} },
        { alias: "personal", credential: "synthetic-personal-test", profile: {} },
      ],
      state: { probe: { id: "P0", toJSON: false } },
      fetch(_request, ctx) {
        const project = answer(ctx)
        if (variant === "string-response") return "not a response object" as never
        if (variant === "bad-status") return { status: 999, body: { project } }
        const body = { owner: { id: "mailto:work@example.test", label: "Work" }, project }
        return variant === "omit" ? { body } : { status: 200, body }
      },
      mcp: {
        tools: [{ name: "list_files", mutating: false }],
        call(_call, ctx) {
          if (variant === "omit-output") return undefined as never
          if (variant === "undefined-fields") return { project: answer(ctx), note: undefined } as never
          return { project: answer(ctx) }
        },
      },
      answerAsk: () => "approve",
    })
    const run = await createPublicHost({ version: "2.6.7", directory: providerDirectory, pluginId: "fixture", manifest, fixture })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const status = await run.call("status", {}, { rules })
      assert.equal(status.ok, true, status.ok ? "" : status.message)
      for (const currentPath of ["mcp", "fetch"] as const) {
        for (const currentField of ["output", "state", "exception"] as const) {
          field = currentField
          for (const currentMode of ["data", "getter", "serializer"] as const) {
            mode = currentMode
            touched = 0
            count = 0
            const effectsBefore = run.synthetic?.effects.length ?? 0
            const reply = currentPath === "mcp"
              ? await run.invokeMcp!({ server: "fixture-work", tool: "list_files", arguments: {}, account: "work", rules })
              : await run.call("probe", { account: "work" }, { rules })
            const dataExpected = currentMode === "data" && currentField !== "exception"
            const output = reply.ok ? reply.output : undefined
            const dataIntact = !dataExpected || !reply.ok || currentPath === "fetch" || (output as { project?: { toJSON?: unknown } } | undefined)?.project?.toJSON === false
            assert.equal(count, 1, `${currentPath}/${currentField}/${currentMode}: adapter invoked once`)
            assert.equal(touched, 0, `${currentPath}/${currentField}/${currentMode}: no getter or serializer ran`)
            assert.equal(reply.ok, dataExpected, `${currentPath}/${currentField}/${currentMode}: expected reply ok=${String(dataExpected)}, got ${JSON.stringify(reply)}`)
            assert.equal(dataIntact, true, `${currentPath}/${currentField}/${currentMode}: non-callable toJSON data stays intact`)
            if (currentField === "exception") {
              assert.equal(run.synthetic?.effects.length, effectsBefore + 1, `${currentPath}/${currentField}/${currentMode}: recorded effect survives the error`)
              if (currentMode === "data") {
                assert.deepEqual(run.synthetic?.state["probe"], { id: "P1", marker: "after-throw", toJSON: false }, `${currentPath}/${currentField}/${currentMode}: mutated provider state survives the error`)
              }
            }
          }
        }
      }

      field = "output"
      mode = "data"
      touched = 0
      variant = "omit"
      const omittedStatus = await run.call("probe", { account: "work" }, { rules })
      assert.equal(omittedStatus.ok, true, omittedStatus.ok ? "" : omittedStatus.message)
      variant = "undefined-fields"
      const omittedFields = await run.invokeMcp!({ server: "fixture-work", tool: "list_files", arguments: {}, account: "work", rules })
      assert.equal(omittedFields.ok, true, omittedFields.ok ? "" : omittedFields.message)
      assert.equal(omittedFields.ok && (omittedFields.output as { project?: { toJSON?: unknown } } | undefined)?.project?.toJSON, false, "undefined object fields omit safely without losing data")
      variant = "omit-output"
      const omittedOutput = await run.invokeMcp!({ server: "fixture-work", tool: "list_files", arguments: {}, account: "work", rules })
      assert.equal(omittedOutput.ok, true, omittedOutput.ok ? "" : omittedOutput.message)
      variant = "string-response"
      const stringResponse = await run.call("probe", { account: "work" }, { rules })
      assert.equal(stringResponse.ok, false, "a wrong fetch response still fails")
      variant = "bad-status"
      const badStatus = await run.call("probe", { account: "work" }, { rules })
      assert.equal(badStatus.ok, false, "an invalid fetch status still fails")
      assert.equal(touched, 0, "optional and wrong-answer probes never invoke getters or serializers")
    } finally {
      await run.close()
    }
  })

  test("public createHost preserves state and effects across safe adapter errors, sync thenables and malformed statuses", { skip: skipHost, timeout: 120_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const rules = [{ action: "*", resource: "*", effect: "allow" as const }]
    const accounts = [
      { alias: "work", credential: "synthetic-work-test", profile: {} },
      { alias: "personal", credential: "synthetic-personal-test", profile: {} },
    ]
    let mode = "normal"
    let calls = 0
    let touched = 0
    const invalid = (): never => {
      touched += 1
      throw new Error("not data")
    }
    const answer = (ctx: SyntheticProviderContext, path: "fetch" | "mcp"): unknown => {
      calls += 1
      ctx.state["applied"] = { attempt: calls, id: "P1", execution: "example", toJSON: false }
      ctx.recordEffect({ operation: "probe.write", account: "work", target: "P1", detail: { accounts: [1] } })
      const body: Record<string, unknown> = { id: "P1", toJSON: false, access: "example" }
      const result: Record<string, unknown> = path === "fetch" ? { body } : body
      if (mode.startsWith("throw-")) {
        const slot = mode.slice(6)
        if (slot === "string") throw "lost acknowledgement"
        if (slot === "coerce") throw { [Symbol.toPrimitive]: invalid }
        if (slot === "ordinary") throw new Error("ordinary")
        if (slot === "async") return Promise.reject(new Error("asynchronous failure"))
        const error = new Error()
        const define = (obj: object, key: PropertyKey): object => Object.defineProperty(obj, key, { enumerable: true, get: invalid })
        if (slot === "inherited") Object.setPrototypeOf(error, define(Object.create(Error.prototype), "code"))
        else define(error, slot)
        throw error
      }
      if (mode === "getter") Object.defineProperty(result, "then", { enumerable: true, get: invalid })
      if (mode === "thenable") result["then"] = invalid
      if (mode === "data-then") result["then"] = false
      if (mode === "promise") return Promise.resolve(result)
      if (mode.startsWith("status-")) result["status"] = JSON.parse(mode.slice(7)) as unknown
      return result
    }
    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts,
      state: { applied: null },
      fetch(_request, ctx) {
        return answer(ctx, "fetch") as never
      },
      mcp: {
        tools: [{ name: "send_file", mutating: true }],
        call(_call, ctx) {
          return answer(ctx, "mcp")
        },
      },
      answerAsk: () => "approve",
    })
    const run = await createPublicHost({ version: "2.6.7", directory: providerDirectory, pluginId: "fixture", manifest, fixture })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const synthetic: SyntheticRuntimeView = run.synthetic as SyntheticRuntimeView
      assert.ok(synthetic)
      const status = await run.call("status", {}, { rules })
      assert.equal(status.ok, true, status.ok ? "" : status.message)
      const runtimeModes = ["normal", "getter", "thenable", "data-then", "promise", ...["ordinary", "string", "async", "code", "name", "message", "inherited", "coerce"].map((slot) => `throw-${slot}`)]
      const statusModes = [200, 201, "200", false, "invalid", null, [], {}, 199, 600, 200.5].map((value) => `status-${JSON.stringify(value)}`)
      for (const currentPath of ["fetch", "mcp"] as const) {
        const modes = currentPath === "fetch" ? [...runtimeModes, ...statusModes] : runtimeModes
        for (const currentMode of modes) {
          mode = currentMode
          await synthetic!.resetState()
          calls = 0
          touched = 0
          const effectsBefore = synthetic!.effects.length
          const reply = currentPath === "mcp"
            ? await run.invokeMcp!({ server: "fixture-work", tool: "send_file", arguments: {}, account: "work", rules })
            : await run.call("ask_read", { account: "work" }, { rules })
          const delta = synthetic!.effects.slice(effectsBefore)
          const expectOK = ["normal", "data-then", "promise", "status-200", "status-201"].includes(currentMode)
          assert.equal(calls, 1, `${currentPath}/${currentMode}: adapter called once`)
          assert.equal(touched, 0, `${currentPath}/${currentMode}: no getter or serializer ran`)
          assert.equal(delta.length, 1, `${currentPath}/${currentMode}: recorded effect survives`)
          assert.equal(delta[0]?.operation, "probe.write", `${currentPath}/${currentMode}: effect operation`)
          assert.equal(delta[0]?.account, "work", `${currentPath}/${currentMode}: effect account`)
          assert.equal(delta[0]?.target, "P1", `${currentPath}/${currentMode}: effect target`)
          assert.equal(delta[0]?.method, currentPath === "mcp" ? "mcp:send_file" : "ask_read", `${currentPath}/${currentMode}: effect method`)
          assert.deepEqual(delta[0]?.detail, { accounts: [1] }, `${currentPath}/${currentMode}: effect detail keeps provider keys`)
          assert.deepEqual(synthetic!.state["applied"], { attempt: 1, id: "P1", execution: "example", toJSON: false }, `${currentPath}/${currentMode}: mutated state survives`)
          assert.equal(reply.ok, expectOK, `${currentPath}/${currentMode}: expected ok=${String(expectOK)}, got ${JSON.stringify(reply)}`)
          if (expectOK) {
            const output = reply.ok ? (reply.output as Record<string, unknown>) : undefined
            assert.equal(output?.["id"], "P1", `${currentPath}/${currentMode}: output id`)
            assert.equal(output?.["toJSON"], false, `${currentPath}/${currentMode}: non-callable toJSON preserved`)
            assert.equal(output?.["access"], "example", `${currentPath}/${currentMode}: opaque provider key preserved`)
            if (currentMode === "data-then" && currentPath === "mcp") assert.equal(output?.["then"], false, `${currentPath}/${currentMode}: data then:false preserved`)
          }
        }
      }
    } finally {
      await run.close()
    }
  })

  test("public createHost defaults fetch status only when omitted and rejects present invalid status descriptors", { skip: skipHost, timeout: 120_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const rules = [{ action: "*", resource: "*", effect: "allow" as const }]
    const cases = ["omitted", "ok", "missing-sync", "missing-async", "missing-null-prototype", "getter", "setter", "void-accessor", "hidden", "null", "array", "number-string", "body-key", "secret-status", "private-object", "cycle-status", "inherited-status", "large-number", "body-with-204"] as const
    let trial: (typeof cases)[number] = "omitted"
    let invoked = 0
    const secretStatus = ["ghp", "0123456789abcdefghijklmnopqrstuvwxyz"].join("_")
    const largeStatus = 731240985
    const privateStatusKey = "privatecanary"
    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [
        { alias: "work", credential: "synthetic-work-test", profile: {} },
        { alias: "personal", credential: "synthetic-personal-test", profile: {} },
      ],
      state: { posted: false },
      fetch(_request, ctx) {
        ctx.state["posted"] = true
        ctx.recordEffect({ operation: "probe.write", account: "work", target: "P1" })
        const body = { id: "P1" }
        const trap = (): number => {
          invoked += 1
          return 200
        }
        switch (trial) {
          case "omitted":
            return { body }
          case "ok":
            return { status: 200, body }
          case "missing-sync":
            return { status: undefined, body } as never
          case "missing-async":
            return Promise.resolve({ status: undefined, body }) as never
          case "missing-null-prototype":
            return Object.assign(Object.create(null) as Record<string, unknown>, { body, status: undefined }) as never
          case "getter":
            return Object.defineProperty({ body }, "status", { enumerable: true, get: trap }) as never
          case "setter":
            return Object.defineProperty({ body }, "status", { enumerable: true, set: trap as never }) as never
          case "void-accessor":
            return Object.defineProperty({ body }, "status", { enumerable: true, get: undefined, set: undefined } as unknown as PropertyDescriptor) as never
          case "hidden":
            return Object.defineProperty({ body }, "status", { enumerable: false, value: 200 }) as never
          case "null":
            return { status: null, body } as never
          case "array":
            return { status: [200], body } as never
          case "number-string":
            return { status: "200", body } as never
          case "body-key":
            return { body: { ...body, status: "open" } } as never
          case "secret-status":
            return { status: secretStatus, body } as never
          case "private-object":
            return {
              status: {
                [privateStatusKey]: () => {},
                get nestedTrap() {
                  invoked += 1
                  return 1
                },
              },
              body,
            } as never
          case "cycle-status": {
            const cyclic: Record<string, unknown> = {}
            cyclic["self"] = cyclic
            return { status: cyclic, body } as never
          }
          case "inherited-status":
            return Object.assign(Object.create({
              get status() {
                invoked += 1
                return 200
              },
            }) as Record<string, unknown>, { body }) as never
          case "large-number":
            return { status: largeStatus, body } as never
          case "body-with-204":
            return { status: 204, body } as never
          default:
            throw new Error("unknown case")
        }
      },
      answerAsk: () => "approve",
    })
    const run = await createPublicHost({ version: "2.6.7", directory: providerDirectory, pluginId: "fixture", manifest, fixture })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const synthetic: SyntheticRuntimeView = run.synthetic as SyntheticRuntimeView
      assert.ok(synthetic)
      const status = await run.call("status", {}, { rules })
      assert.equal(status.ok, true, status.ok ? "" : status.message)
      for (const current of cases) {
        trial = current
        invoked = 0
        await synthetic!.resetState()
        const effectsBefore = synthetic!.effects.length
        const requestsBefore = synthetic!.requests.length
        const reply = await run.call("ask_read", { account: "work" }, { rules })
        const delta = synthetic!.effects.slice(effectsBefore)
        const valid = ["omitted", "ok", "body-key"].includes(current)
        assert.equal(synthetic!.state["posted"], true, `${current}: mutated state survives`)
        assert.equal(delta.length, 1, `${current}: recorded effect survives`)
        assert.equal(delta[0]?.target, "P1", `${current}: effect target`)
        assert.equal(invoked, 0, `${current}: status accessors/coercion never run`)
        assert.equal(reply.ok, valid, `${current}: expected reply ok=${String(valid)}, got ${JSON.stringify(reply)}`)
        const exposedStatus = JSON.stringify({ reply, requests: synthetic!.requests.slice(requestsBefore), providerErrors: synthetic!.providerErrors })
        assert.equal(exposedStatus.includes(secretStatus), false, `${current}: malformed status marker never echoes`)
        assert.equal(exposedStatus.includes(String(largeStatus)), false, `${current}: malformed status number never echoes`)
        assert.equal(exposedStatus.includes(privateStatusKey), false, `${current}: malformed status object keys never echo`)
        if (current === "body-with-204") {
          const requests = synthetic!.requests.slice(requestsBefore)
          assert.equal(requests.length, 1, "204 with body reports exactly one provider attempt")
          assert.equal(requests.filter((entry) => entry.ok).length, 0, "204 with body records zero successful requests")
          assert.equal(requests[0]?.ok, false)
        }
        if (valid) {
          const output = reply.ok ? (reply.output as { id?: unknown; status?: unknown }) : undefined
          assert.equal(output?.id, "P1", `${current}: body output intact`)
          if (current === "body-key") assert.equal(output?.status, "open", `${current}: body status field remains data`)
        }
      }
    } finally {
      await run.close()
    }
  })

  test("public createHost rejects unsafe provider state without discarding effects or leaking credentials", { skip: skipHost, timeout: 120_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const rules = [{ action: "*", resource: "*", effect: "allow" as const }]
    const fakeToken = ["ghp", "0123456789abcdefghijklmnopqrstuvwxyz"].join("_")
    let throwAfter = true
    const answer = (ctx: SyntheticProviderContext, path: "fetch" | "mcp"): unknown => {
      ctx.state["applied"] = { id: "P1", toJSON: false }
      ctx.state["token"] = fakeToken
      ctx.recordEffect({ operation: "probe.write", account: "work", target: "P1", detail: { accounts: [1] } })
      if (throwAfter) throw new Error("No response after effect")
      const body = { id: "P1", toJSON: false }
      return path === "mcp" ? body : { status: 200, body }
    }
    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [
        { alias: "work", credential: "synthetic-work-test", profile: {} },
        { alias: "personal", credential: "synthetic-personal-test", profile: {} },
      ],
      state: { applied: null },
      fetch(_request, ctx) {
        return answer(ctx, "fetch") as never
      },
      mcp: {
        tools: [{ name: "send_file", mutating: true }],
        call(_call, ctx) {
          return answer(ctx, "mcp")
        },
      },
      answerAsk: () => "approve",
    })
    const run = await createPublicHost({ version: "2.6.7", directory: providerDirectory, pluginId: "fixture", manifest, fixture })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const synthetic: SyntheticRuntimeView = run.synthetic as SyntheticRuntimeView
      assert.ok(synthetic)
      const status = await run.call("status", {}, { rules })
      assert.equal(status.ok, true, status.ok ? "" : status.message)
      for (const currentPath of ["fetch", "mcp"] as const) {
        for (const currentThrow of [true, false]) {
          throwAfter = currentThrow
          await synthetic!.resetState()
          const effectsBefore = synthetic!.effects.length
          const requestsBefore = synthetic!.requests.length
          const reply = currentPath === "mcp"
            ? await run.invokeMcp!({ server: "fixture-work", tool: "send_file", arguments: {}, account: "work", rules })
            : await run.call("ask_read", { account: "work" }, { rules })
          const delta = synthetic!.effects.slice(effectsBefore)
          assert.equal(reply.ok, false, `${currentPath}/throw=${String(currentThrow)}: unsafe state is rejected`)
          assert.equal(delta.length, 1, `${currentPath}/throw=${String(currentThrow)}: valid recorded effect stays visible`)
          assert.equal(delta[0]?.operation, "probe.write")
          assert.equal(delta[0]?.target, "P1")
          assert.deepEqual(delta[0]?.detail, { accounts: [1] })
          assert.equal(synthetic!.state["applied"], null, `${currentPath}/throw=${String(currentThrow)}: unsafe state is not applied`)
          if (currentPath === "fetch") {
            const requests = synthetic!.requests.slice(requestsBefore)
            assert.equal(requests.length, 1)
            assert.equal(requests[0]?.ok, false, "fetch records failure, never success")
          }
          const exposed = JSON.stringify({ reply, state: synthetic!.state, effects: delta, providerErrors: synthetic!.providerErrors })
          assert.equal(exposed.includes(fakeToken), false, "unsafe credential leaf never appears in reply, state, effects or errors")
        }
      }
    } finally {
      await run.close()
    }
  })

  test("public createHost answerAsk only awaits native promises and preserves async decisions", { skip: skipHost, timeout: 120_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const rules = [{ action: "fixture.ask_read", resource: "*", effect: "ask" as const }]
    let mode = "then-getter"
    let touched = 0
    const answerAsk = (): unknown => {
      if (mode === "then-getter") {
        return Object.defineProperty({}, "then", {
          enumerable: true,
          get() {
            touched += 1
            return () => "approve"
          },
        })
      }
      if (mode === "thenable-function") {
        return {
          then() {
            touched += 1
            return "approve"
          },
        }
      }
      if (mode === "throw-coerce") {
        throw {
          [Symbol.toPrimitive]() {
            touched += 1
            return "approve"
          },
        }
      }
      if (mode === "sync-approve") return "approve"
      if (mode === "async-approve") return Promise.resolve("approve")
      return Promise.resolve("deny")
    }
    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [
        { alias: "work", credential: "synthetic-work-test", profile: {} },
        { alias: "personal", credential: "synthetic-personal-test", profile: {} },
      ],
      state: {},
      fetch(_request, ctx) {
        ctx.recordEffect({ operation: "probe.write", account: "work", target: "P1" })
        return { status: 200, body: { id: "P1" } }
      },
      answerAsk: answerAsk as never,
    })
    const run = await createPublicHost({ version: "2.6.7", directory: providerDirectory, pluginId: "fixture", manifest, fixture })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const synthetic: SyntheticRuntimeView = run.synthetic as SyntheticRuntimeView
      assert.ok(synthetic)
      for (const current of ["then-getter", "thenable-function", "throw-coerce", "async-deny", "sync-approve", "async-approve"]) {
        mode = current
        touched = 0
        const effectsBefore = synthetic!.effects.length
        const requestsBefore = synthetic!.requests.length
        const reply = await run.call("ask_read", { account: "work" }, { rules, askProbe: "refusal" })
        const approved = current === "sync-approve" || current === "async-approve"
        assert.equal(touched, 0, `${current}: malformed answer then/coercion never run`)
        assert.equal(reply.ok, approved, `${current}: expected ok=${String(approved)}, got ${JSON.stringify(reply)}`)
        assert.equal(synthetic!.effects.length - effectsBefore, approved ? 1 : 0, `${current}: effect visibility`)
        assert.equal(synthetic!.requests.length - requestsBefore, approved ? 1 : 0, `${current}: provider request visibility`)
      }
    } finally {
      await run.close()
    }
  })

  test("public createHost validates response headers before recording success", { skip: skipHost, timeout: 120_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const rules = [{ action: "*", resource: "*", effect: "allow" as const }]
    let trial = "valid"
    let invoked = 0
    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [
        { alias: "work", credential: "synthetic-work-test", profile: {} },
        { alias: "personal", credential: "synthetic-personal-test", profile: {} },
      ],
      state: { posted: false },
      fetch(_request, ctx) {
        ctx.state["posted"] = true
        ctx.recordEffect({ operation: "probe.write", account: "work", target: "P1" })
        const body = { id: "P1", status: "open" }
        switch (trial) {
          case "valid":
            return { status: 200, headers: { "x-test": "ok" }, body }
          case "omitted":
            return { status: 200, body }
          case "undefined-headers":
            return { status: 200, headers: undefined, body } as never
          case "array-empty":
            return { status: 200, headers: [], body } as never
          case "array-pairs":
            return { status: 200, headers: [["x-test", "ok"]], body } as never
          case "null":
            return { status: 200, headers: null, body } as never
          case "string":
            return { status: 200, headers: "x-test: ok", body } as never
          case "number-value":
            return { status: 200, headers: { "x-test": 1 }, body } as never
          case "undefined-value":
            return { status: 200, headers: { "x-test": undefined }, body } as never
          case "bad-name":
            return { status: 200, headers: { "bad name": "ok" }, body }
          case "empty-name":
            return { status: 200, headers: { "": "ok" }, body }
          case "bad-value":
            return { status: 200, headers: { "x-test": "bad\nvalue" }, body }
          case "high-byte":
            return { status: 200, headers: { "x-test": "bad\u0100value" }, body }
          case "header-accessor":
            return {
              status: 200,
              headers: Object.defineProperty({}, "x-test", { enumerable: true, get: undefined, set: undefined } as unknown as PropertyDescriptor),
              body,
            } as never
          case "headers-getter":
            return {
              status: 200,
              body,
              get headers() {
                invoked += 1
                return {}
              },
            } as never
          default:
            throw new Error("unknown case")
        }
      },
      answerAsk: () => "approve",
    })
    const run = await createPublicHost({ version: "2.6.7", directory: providerDirectory, pluginId: "fixture", manifest, fixture })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const synthetic: SyntheticRuntimeView = run.synthetic as SyntheticRuntimeView
      assert.ok(synthetic)
      const status = await run.call("status", {}, { rules })
      assert.equal(status.ok, true, status.ok ? "" : status.message)
      const cases = [
        "valid",
        "omitted",
        "undefined-headers",
        "array-empty",
        "array-pairs",
        "null",
        "string",
        "number-value",
        "undefined-value",
        "bad-name",
        "empty-name",
        "bad-value",
        "high-byte",
        "header-accessor",
        "headers-getter",
      ]
      const valid = new Set(["valid", "omitted", "undefined-headers"])
      for (const current of cases) {
        trial = current
        invoked = 0
        await synthetic!.resetState()
        const effectsBefore = synthetic!.effects.length
        const requestsBefore = synthetic!.requests.length
        const reply = await run.call("ask_read", { account: "work" }, { rules })
        const expectOK = valid.has(current)
        assert.equal(invoked, 0, `${current}: header getters/accessors never run`)
        assert.equal(reply.ok, expectOK, `${current}: expected ok=${String(expectOK)}, got ${JSON.stringify(reply)}`)
        assert.equal(synthetic!.state["posted"], true, `${current}: state evidence survives`)
        const delta = synthetic!.effects.slice(effectsBefore)
        assert.equal(delta.length, 1, `${current}: effect evidence survives`)
        assert.equal(delta[0]?.target, "P1")
        const requests = synthetic!.requests.slice(requestsBefore)
        assert.equal(requests.length, 1, `${current}: one fetch request recorded`)
        assert.equal(requests[0]?.ok, expectOK, `${current}: request success only after Response construction`)
        if (expectOK) {
          const output = reply.ok ? (reply.output as { id?: unknown; status?: unknown }) : undefined
          assert.equal(output?.id, "P1")
          assert.equal(output?.status, "open")
        }
      }
    } finally {
      await run.close()
    }
  })

  test("no-fixture host preserves prior mcp.list server shape without synthetic statuses", { skip: skipHost, timeout: 120_000 }, async () => {
    const directory = copyOf(fixtureDirectory)
    const entry = join(directory, "index.js")
    let source = readFileSync(entry, "utf8")
    const marker = "    assertHost(context, manifest)\n"
    assert.ok(source.includes(marker))
    source = source.replace(
      marker,
      `    assertHost(context, manifest)\n    await context.mcp?.transform?.((editor) => {\n      editor?.set?.("alpha", { type: "remote", url: "https://alpha.example.test/mcp", disabled: true })\n      editor?.set?.("beta", { type: "local", command: ["echo"] })\n    })\n    observedMcpList = await context.mcp?.list?.()\n`,
    )
    const handlersMarker = "const handlers = {\n"
    assert.ok(source.includes(handlersMarker))
    source = source.replace(handlersMarker, "let observedMcpList\n" + handlersMarker)
    const probeNeedle = `  probe: {\n    description: "Read the signed-in owner.",\n    input: EMPTY,\n    output: OBJECT,\n    run: async (_input, call) => ({ account: call.account, owner: owners[call.account] ?? owners.work, trust: "untrusted" }),\n  },`
    assert.ok(source.includes(probeNeedle))
    source = source.replace(probeNeedle, `  probe: {\n    description: "Read the signed-in owner.",\n    input: EMPTY,\n    output: OBJECT,\n    run: async () => ({ mcp: observedMcpList }),\n  },`)
    writeFileSync(entry, source)
    const manifest = manifestOf(directory)
    const run = await createPublicHost({
      directory,
      version: "2.6.7",
      pluginId: "fixture",
      manifest,
      options: { access: "all", accounts: { work: { region: "eu" }, personal: { region: "us" } } },
    })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const reply = await run.call("probe", { account: "work" }, { rules: [{ action: "*", resource: "*", effect: "allow" }] })
      assert.equal(reply.ok, true, reply.ok ? "" : reply.message)
      const mcp = (reply.ok ? reply.output : undefined) as { mcp?: { data?: Array<Record<string, unknown>>; location?: unknown } } | undefined
      assert.ok(mcp?.mcp)
      assert.equal(Object.hasOwn(mcp.mcp, "location"), false, "no-fixture list keeps the prior no-location shape")
      assert.deepEqual(mcp.mcp.data, [
        { name: "alpha", integrationID: "alpha", config: { type: "remote", url: "https://alpha.example.test/mcp", disabled: true } },
        { name: "beta", integrationID: "beta", config: { type: "local", command: ["echo"] } },
      ])
      for (const server of mcp.mcp.data ?? []) assert.equal(Object.hasOwn(server, "status"), false, "no-fixture servers never claim connected status")
    } finally {
      await run.close()
    }
  })

  test("public createHost rejects subclassed and customized promises in adapter IPC handlers", { skip: skipHost, timeout: 120_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const rules = [{ action: "fixture.ask_read", resource: "*", effect: "ask" as const }]
    let promiseKind = "subclass"
    let thenGets = 0
    let constructorGets = 0
    class SubPromise extends Promise<unknown> {}
    Object.defineProperty(SubPromise.prototype, "then", {
      configurable: true,
      get() {
        thenGets += 1
        return Promise.prototype.then
      },
    })
    const customizedPromise = (value: unknown): Promise<unknown> => {
      const promise = Promise.resolve(value)
      Object.defineProperty(promise, "constructor", {
        configurable: true,
        get() {
          constructorGets += 1
          return Promise
        },
      })
      return promise
    }
    const trickyPromise = (value: unknown): Promise<unknown> => (promiseKind === "subclass" ? new SubPromise((resolve) => resolve(value)) : customizedPromise(value))
    let answerMode = "approve"
    const answerAsk = (): unknown => {
      if (answerMode === "subclass" || answerMode === "constructor") {
        promiseKind = answerMode
        return trickyPromise("deny")
      }
      return "approve"
    }
    const handler = (ctx: SyntheticProviderContext, path: "fetch" | "mcp"): unknown => {
      ctx.state["applied"] = true
      ctx.recordEffect({ operation: "probe.write", account: "work", target: "P1" })
      if (answerMode === "subclass" || answerMode === "constructor") {
        promiseKind = answerMode
        return trickyPromise(path === "mcp" ? { id: "P1" } : { status: 200, body: { id: "P1" } })
      }
      return path === "mcp" ? { id: "P1" } : { status: 200, body: { id: "P1" } }
    }
    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [
        { alias: "work", credential: "synthetic-work-test", profile: {} },
        { alias: "personal", credential: "synthetic-personal-test", profile: {} },
      ],
      state: { applied: false },
      fetch(_request, ctx) {
        return handler(ctx, "fetch") as never
      },
      mcp: {
        tools: [{ name: "send_file", mutating: true }],
        call(_call, ctx) {
          return handler(ctx, "mcp")
        },
      },
      answerAsk: answerAsk as never,
    })
    const run = await createPublicHost({ version: "2.6.7", directory: providerDirectory, pluginId: "fixture", manifest, fixture })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const synthetic = run.synthetic as SyntheticRuntimeView
      assert.ok(synthetic)
      for (const kind of ["subclass", "constructor"]) {
        answerMode = kind
        thenGets = 0
        constructorGets = 0
        const effectsBefore = synthetic.effects.length
        const requestsBefore = synthetic.requests.length
        const reply = await run.call("ask_read", { account: "work" }, { rules, askProbe: "refusal" })
        assert.equal(reply.ok, false, `${kind}: customized answerAsk promise denies`)
        if (!reply.ok) assert.equal(reply.code, "PERMISSION_DENIED")
        assert.equal(thenGets, 0, `${kind}: subclass then getter never ran`)
        assert.equal(constructorGets, 0, `${kind}: promise constructor getter never ran`)
        assert.equal(synthetic.effects.length - effectsBefore, 0, `${kind}: denied ask emits no effect`)
        assert.equal(synthetic.requests.length - requestsBefore, 0, `${kind}: denied ask emits no provider request`)

        for (const currentPath of ["fetch", "mcp"] as const) {
          answerMode = kind
          thenGets = 0
          constructorGets = 0
          await synthetic.resetState()
          const startEffects = synthetic.effects.length
          const startRequests = synthetic.requests.length
          const adapterReply = currentPath === "mcp"
            ? await run.invokeMcp!({ server: "fixture-work", tool: "send_file", arguments: {}, account: "work", rules: [{ action: "*", resource: "*", effect: "allow" }] })
            : await run.call("ask_read", { account: "work" }, { rules: [{ action: "*", resource: "*", effect: "allow" }] })
          assert.equal(adapterReply.ok, false, `${kind}/${currentPath}: customized adapter promise fails`)
          assert.equal(thenGets, 0, `${kind}/${currentPath}: subclass then getter never ran`)
          assert.equal(constructorGets, 0, `${kind}/${currentPath}: constructor getter never ran`)
          assert.equal(synthetic.state["applied"], true, `${kind}/${currentPath}: state evidence preserved`)
          assert.equal(synthetic.effects.length - startEffects, 1, `${kind}/${currentPath}: effect evidence preserved`)
          if (currentPath === "fetch") {
            const requests = synthetic.requests.slice(startRequests)
            assert.equal(requests.length, 1)
            assert.equal(requests[0]?.ok, false, "request never marked success")
          }
        }
      }
    } finally {
      await run.close()
    }
  })

  test("public createHost rejects null, array and accessor context.state replacements while retaining effects", { skip: skipHost, timeout: 120_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const rules = [{ action: "*", resource: "*", effect: "allow" as const }]
    let mode = "null-throw"
    let stateGets = 0
    const handler = (ctx: SyntheticProviderContext, path: "fetch" | "mcp"): unknown => {
      ctx.recordEffect({ operation: "probe.write", account: "work", target: "P1" })
      if (mode.startsWith("null")) (ctx as { state: unknown }).state = null
      else if (mode.startsWith("array")) (ctx as { state: unknown }).state = []
      else {
        Object.defineProperty(ctx, "state", {
          configurable: true,
          enumerable: true,
          get() {
            stateGets += 1
            throw new Error("replacement state getter")
          },
        })
      }
      if (mode.endsWith("throw")) throw new Error("failed after replacing state")
      return path === "mcp" ? { id: "P1" } : { status: 200, body: { id: "P1" } }
    }
    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [
        { alias: "work", credential: "synthetic-work-test", profile: {} },
        { alias: "personal", credential: "synthetic-personal-test", profile: {} },
      ],
      state: { applied: null },
      fetch(_request, ctx) {
        return handler(ctx, "fetch") as never
      },
      mcp: {
        tools: [{ name: "send_file", mutating: true }],
        call(_call, ctx) {
          return handler(ctx, "mcp")
        },
      },
      answerAsk: () => "approve",
    })
    const run = await createPublicHost({ version: "2.6.7", directory: providerDirectory, pluginId: "fixture", manifest, fixture })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const synthetic = run.synthetic as SyntheticRuntimeView
      assert.ok(synthetic)
      for (const currentPath of ["fetch", "mcp"] as const) {
        for (const current of ["null-throw", "null-return", "array-throw", "array-return", "getter-throw", "getter-return"]) {
          mode = current
          stateGets = 0
          await synthetic.resetState()
          const effectsBefore = synthetic.effects.length
          const requestsBefore = synthetic.requests.length
          const reply = currentPath === "mcp"
            ? await run.invokeMcp!({ server: "fixture-work", tool: "send_file", arguments: {}, account: "work", rules })
            : await run.call("ask_read", { account: "work" }, { rules })
          assert.equal(stateGets, 0, `${currentPath}/${current}: replacement state getter never ran`)
          assert.equal(reply.ok, false, `${currentPath}/${current}: invalid state root rejected`)
          assert.equal(synthetic.effects.length - effectsBefore, 1, `${currentPath}/${current}: valid effect retained`)
          assert.deepEqual(synthetic.state, { applied: null }, `${currentPath}/${current}: safe prior state retained`)
          if (currentPath === "fetch") {
            const requests = synthetic.requests.slice(requestsBefore)
            assert.equal(requests.length, 1)
            assert.equal(requests[0]?.ok, false)
          }
        }
      }
    } finally {
      await run.close()
    }
  })

  test("public createHost descriptor-validates nested host options before merging or schema checks", { skip: skipHost, timeout: 120_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const fixture = syntheticProviderFixture({ plugin: "fixture", accounts: [], state: {} })
    let profileGets = 0
    let inheritedGets = 0
    const accountProfile: Record<string, unknown> = {}
    Object.defineProperty(accountProfile, "region", {
      enumerable: true,
      get() {
        profileGets += 1
        return "eu"
      },
    })
    const ownGetter = await createPublicHost({
      version: "2.6.7",
      directory: providerDirectory,
      pluginId: "fixture",
      manifest,
      fixture,
      options: { access: "all", accounts: { work: accountProfile } } as never,
    })
    try {
      assert.ok(ownGetter.failure, "nested host option profile getter is rejected")
      assert.match(ownGetter.failure ?? "", /SYNTHETIC_FIXTURE_INVALID: host options/)
      assert.equal(profileGets, 0, "nested profile getter never ran during validation")
      assert.equal(ownGetter.synthetic, undefined, "no worker started for invalid host options")
    } finally {
      await ownGetter.close()
    }
    const inheritedAccounts = Object.create({
      get work() {
        inheritedGets += 1
        return {}
      },
    })
    const inheritedGetter = await createPublicHost({
      version: "2.6.7",
      directory: providerDirectory,
      pluginId: "fixture",
      manifest,
      fixture,
      options: { access: "all", accounts: inheritedAccounts } as never,
    })
    try {
      assert.ok(inheritedGetter.failure, "inherited host option getter is rejected")
      assert.equal(inheritedGets, 0, "inherited account getter never ran")
      assert.equal(inheritedGetter.synthetic, undefined)
    } finally {
      await inheritedGetter.close()
    }
  })

  test("public entry points read the fixture option from one own data descriptor and fail before setup without invoking getters", { skip: skipHost, timeout: 120_000 }, async () => {
    const directory = copyOf(providerDirectory)
    const entry = join(directory, "index.js")
    const marker = join(directory, "setup.marker")
    const source = readFileSync(entry, "utf8")
      .replace('import { readFileSync } from "node:fs"', 'import { appendFileSync, readFileSync } from "node:fs"')
      .replace("    assertHost(context, manifest)\n", `    assertHost(context, manifest)\n    appendFileSync(${JSON.stringify(marker)}, "setup\\n")\n`)
    writeFileSync(entry, source)
    const manifest = manifestOf(directory)
    const fixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [
        { alias: "work", credential: "synthetic-work-test", profile: {} },
        { alias: "personal", credential: "synthetic-personal-test", profile: {} },
      ],
      state: { applied: null },
    })
    let ownGets = 0
    const ownGetterOptions: Record<string, unknown> = {}
    Object.defineProperty(ownGetterOptions, "fixture", {
      enumerable: true,
      get() {
        ownGets += 1
        return fixture
      },
    })
    const t1Findings = await t1(directory, "2.6.7", ownGetterOptions as never)
    const t1Finding = t1Findings.find((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error")
    assert.ok(t1Finding, t1Findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.match(t1Finding?.message ?? "", /fixture option must be an own data property/)
    assert.equal(ownGets, 0, "t1 never invoked the fixture getter")
    assert.equal(existsSync(marker), false, "t1 failed before plugin setup")

    const reportOptions: Record<string, unknown> = {
      hosts: [],
      evidence: { archiveDigest: "sha256:short", ciRun: "bad\nrun" },
    }
    Object.defineProperty(reportOptions, "fixture", {
      enumerable: true,
      get() {
        ownGets += 1
        return fixture
      },
    })
    const report = await runConformance(directory, reportOptions as never)
    assert.equal(report.ok, false)
    assert.ok(report.findings.some((finding) => finding.id === "evidence.archiveDigest"), "prior metadata findings stay visible")
    assert.ok(report.findings.some((finding) => finding.id === "evidence.ciRun"), "prior metadata findings stay visible")
    const reportFixture = report.findings.find((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error")
    assert.ok(reportFixture, report.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.match(reportFixture?.message ?? "", /fixture option must be an own data property/)
    assert.ok((report.evidence ?? []).some((item) => item.check === "T1.synthetic-fixture" && item.probe === "validation" && item.status === "failed" && item.cause === "fixture-invalid"))
    assert.equal(ownGets, 0, "runConformance never invoked the fixture getter")
    assert.equal(existsSync(marker), false, "runConformance failed before plugin setup")

    let inheritedGets = 0
    const inheritedOptions = Object.assign(Object.create({ get fixture() { inheritedGets += 1; return fixture } }), { hosts: [] })
    const inheritedT1 = await t1(directory, "2.6.7", inheritedOptions as never)
    assert.ok(inheritedT1.some((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error"))
    assert.equal(inheritedGets, 0, "t1 never invoked an inherited fixture getter")
    assert.equal(existsSync(marker), false)
    const inheritedReport = await runConformance(directory, inheritedOptions as never)
    assert.equal(inheritedReport.ok, false)
    assert.ok(inheritedReport.findings.some((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error"))
    assert.equal(inheritedGets, 0, "runConformance never invoked an inherited fixture getter")
    assert.equal(existsSync(marker), false)

    let createGets = 0
    const createOwn = { version: "2.6.7", directory, pluginId: "fixture", manifest }
    Object.defineProperty(createOwn, "fixture", {
      enumerable: true,
      get() {
        createGets += 1
        return fixture
      },
    })
    const ownRun = await createPublicHost(createOwn as never)
    try {
      assert.match(ownRun.failure ?? "", /SYNTHETIC_FIXTURE_INVALID: the fixture option must be an own data property/)
      assert.equal(createGets, 0, "createHost never invoked the fixture getter")
      assert.equal(ownRun.synthetic, undefined)
      assert.equal(existsSync(marker), false, "createHost failed before plugin setup")
    } finally {
      await ownRun.close()
    }
    const createInherited = Object.assign(Object.create({ get fixture() { inheritedGets += 1; return fixture } }), {
      version: "2.6.7",
      directory,
      pluginId: "fixture",
      manifest,
    })
    const inheritedRun = await createPublicHost(createInherited as never)
    try {
      assert.match(inheritedRun.failure ?? "", /SYNTHETIC_FIXTURE_INVALID: the fixture option must be an own data property/)
      assert.equal(inheritedGets, 0, "createHost never invoked an inherited fixture getter")
      assert.equal(inheritedRun.synthetic, undefined)
      assert.equal(existsSync(marker), false)
    } finally {
      await inheritedRun.close()
    }

    let callableGets = 0
    const wrongFixture = syntheticProviderFixture({ plugin: "other" })
    const callableOwnGetter = Object.assign(function () {}, { hosts: [] })
    Object.defineProperty(callableOwnGetter, "fixture", {
      enumerable: true,
      get() {
        callableGets += 1
        return fixture
      },
    })
    const callableGetterReport = await runConformance(directory, callableOwnGetter as never)
    assert.ok(callableGetterReport.findings.some((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error"))
    assert.equal(callableGets, 0, "callable options fixture getter never ran")
    assert.equal(existsSync(marker), false, "callable options fixture getter rejected before setup")
    const callableInherited = Object.assign(function () {}, { hosts: [] })
    Object.setPrototypeOf(callableInherited, { get fixture() { callableGets += 1; return fixture } })
    const callableInheritedReport = await runConformance(directory, callableInherited as never)
    assert.ok(callableInheritedReport.findings.some((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error"))
    assert.equal(callableGets, 0, "callable options inherited fixture getter never ran")
    const callableData = Object.assign(function () {}, { hosts: [] })
    Object.defineProperty(callableData, "fixture", { value: wrongFixture, enumerable: true, writable: true, configurable: true })
    const callableDataReport = await runConformance(directory, callableData as never)
    const callableFinding = callableDataReport.findings.find((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error")
    assert.ok(callableFinding, callableDataReport.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"))
    assert.match(callableFinding?.message ?? "", /built for other, not fixture/)
    assert.equal(existsSync(marker), false, "callable options invalid trusted fixture rejected before setup")

    let successFixtureGets = 0
    const successTarget = { version: "2.6.7", directory, pluginId: "fixture", manifest, fixture }
    const successOptions = new Proxy(successTarget, {
      get(target, key, receiver) {
        if (key === "fixture") successFixtureGets += 1
        return Reflect.get(target, key, receiver)
      },
    })
    const successRun = await createPublicHost(successOptions)
    try {
      assert.equal(successRun.failure, undefined, successRun.failure ?? "")
      assert.equal(successFixtureGets, 0, "createHost success path never re-reads options.fixture after descriptor validation")
    } finally {
      await successRun.close()
    }
  })

  test("compiled dist public entries handle callable fixture options and malformed status metadata without leaks", { skip: skipHost, timeout: 120_000 }, async () => {
    const compiledKit = (await import(pathToFileURL(join(root, "dist", "kit.js")).href)) as typeof import("../src/kit.ts")
    const compiledConformance = (await import(pathToFileURL(join(root, "dist", "conformance.js")).href)) as typeof import("../src/conformance.ts")
    const manifest = manifestOf(providerDirectory)
    const wrongCompiledFixture = compiledConformance.syntheticProviderFixture({ plugin: "other" })
    const callableOptions = Object.assign(function () {}, { hosts: [] as string[] })
    Object.defineProperty(callableOptions, "fixture", { value: wrongCompiledFixture, enumerable: true, writable: true, configurable: true })
    const report = await compiledConformance.runConformance(providerDirectory, callableOptions as never)
    assert.equal(report.ok, false)
    assert.ok(
      report.findings.some((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error" && /built for other, not fixture/.test(finding.message)),
      report.findings.map((finding) => `${finding.id}: ${finding.message}`).join("\n"),
    )
    let callableGets = 0
    const inheritedCallable = Object.assign(function () {}, { hosts: [] as string[] })
    Object.setPrototypeOf(inheritedCallable, {
      get fixture() {
        callableGets += 1
        return wrongCompiledFixture
      },
    })
    const inheritedReport = await compiledConformance.runConformance(providerDirectory, inheritedCallable as never)
    assert.ok(inheritedReport.findings.some((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "error" && /own data property/.test(finding.message)))
    assert.equal(callableGets, 0, "compiled runConformance never invokes an inherited callable-options getter")

    const wrongCompiledKitFixture = compiledKit.syntheticProviderFixture({ plugin: "other" })
    const callableHost = Object.assign(function () {}, { version: "2.6.7", directory: providerDirectory, pluginId: "fixture", manifest })
    Object.defineProperty(callableHost, "fixture", { value: wrongCompiledKitFixture, enumerable: true, writable: true, configurable: true })
    const callableHostRun = await compiledKit.createHost(callableHost as never)
    try {
      assert.match(callableHostRun.failure ?? "", /SYNTHETIC_FIXTURE_MISMATCH/)
    } finally {
      await callableHostRun.close()
    }
    let hostGetterGets = 0
    const callableHostGetter = Object.assign(function () {}, { version: "2.6.7", directory: providerDirectory, pluginId: "fixture", manifest })
    Object.defineProperty(callableHostGetter, "fixture", {
      enumerable: true,
      get() {
        hostGetterGets += 1
        return wrongCompiledKitFixture
      },
    })
    const callableHostGetterRun = await compiledKit.createHost(callableHostGetter as never)
    try {
      assert.match(callableHostGetterRun.failure ?? "", /the fixture option must be an own data property/)
      assert.equal(hostGetterGets, 0, "compiled createHost never invokes a callable-options fixture getter")
    } finally {
      await callableHostGetterRun.close()
    }

    const statusCases = ["array", "object", "cycle", "inherited", "malformed"] as const
    let statusMode: (typeof statusCases)[number] = "array"
    let trapCalls = 0
    const privateCanary = "PRIVATE_CANARY_STATUS_KEY_9f2a"
    const marker = "EXAMPLE-INVALID-STATUS-NOT-FOR-DIAGNOSTICS"
    const fixture = compiledKit.syntheticProviderFixture({
      plugin: "fixture",
      accounts: [
        { alias: "work", credential: "synthetic-work-test", profile: {} },
        { alias: "personal", credential: "synthetic-personal-test", profile: {} },
      ],
      state: { posted: false },
      fetch(_request, ctx) {
        ctx.state["posted"] = true
        ctx.recordEffect({ operation: "probe.write", account: "work", target: "P1" })
        const body = { id: "P1" }
        switch (statusMode) {
          case "array":
            return { status: [marker], body } as never
          case "object":
            return {
              status: {
                [privateCanary]: () => {},
                get nestedTrap() {
                  trapCalls += 1
                  return 1
                },
              },
              body,
            } as never
          case "cycle": {
            const cyclic: Record<string, unknown> = {}
            cyclic["self"] = cyclic
            return { status: cyclic, body } as never
          }
          case "inherited":
            return Object.assign(Object.create({
              get status() {
                trapCalls += 1
                return 200
              },
            }) as Record<string, unknown>, { body }) as never
          default:
            return { status: marker, body } as never
        }
      },
      answerAsk: () => "approve",
    })
    const run = await compiledKit.createHost({ version: "2.6.7", directory: providerDirectory, pluginId: "fixture", manifest, fixture })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      const synthetic = run.synthetic as SyntheticRuntimeView
      assert.ok(synthetic)
      const rules = [{ action: "*", resource: "*", effect: "allow" as const }]
      for (const current of statusCases) {
        statusMode = current
        trapCalls = 0
        await synthetic.resetState()
        const effectsBefore = synthetic.effects.length
        const requestsBefore = synthetic.requests.length
        const reply = await run.call("ask_read", { account: "work" }, { rules })
        const requests = synthetic.requests.slice(requestsBefore)
        assert.equal(reply.ok, false, `${current}: malformed status rejected`)
        assert.equal(trapCalls, 0, `${current}: status traps and getters never run`)
        assert.equal(synthetic.state["posted"], true, `${current}: state evidence preserved`)
        assert.equal(synthetic.effects.length - effectsBefore, 1, `${current}: effect evidence preserved`)
        assert.equal(requests.length, 1, `${current}: exactly one provider attempt`)
        assert.equal(requests.filter((entry) => entry.ok).length, 0, `${current}: zero successful requests`)
        assert.equal(requests[0]?.ok, false)
        const exposed = JSON.stringify({ reply, requests, providerErrors: synthetic.providerErrors, state: synthetic.state, effects: synthetic.effects.slice(effectsBefore) })
        assert.equal(exposed.includes(privateCanary), false, `${current}: private status object key never leaks`)
        assert.equal(exposed.includes(marker), false, `${current}: malformed status value never leaks`)
      }
    } finally {
      await run.close()
    }
  })

  test("compiled createHost validates installed manifest identity and schema before plugin import or setup", { skip: skipHost, timeout: 120_000 }, async () => {
    const compiledKit = (await import(pathToFileURL(join(root, "dist", "kit.js")).href)) as typeof import("../src/kit.ts")
    const directory = copyOf(providerDirectory)
    const packageFile = join(directory, "package.json")
    const entry = join(directory, "index.js")
    const loadedMarker = join(directory, "loaded.marker")
    const setupMarker = join(directory, "setup.marker")
    const installed = JSON.parse(readFileSync(packageFile, "utf8")) as { capabilities: Manifest }
    const original = readFileSync(entry, "utf8")
    const hook = "    assertHost(context, manifest)\n"
    assert.ok(original.includes(hook))
    writeFileSync(entry, `import { writeFileSync as mark } from "node:fs"\nmark(${JSON.stringify(loadedMarker)}, "loaded")\n` + original.replace(hook, `    mark(${JSON.stringify(setupMarker)}, "setup")\n${hook}`))
    const installedOptions = installed.capabilities.options as unknown as { properties: Record<string, unknown>; required?: string[] }
    installedOptions.properties["zone"] = { type: "string", enum: ["west"], description: "The synthetic region." }
    installedOptions.required = ["zone"]
    const baseAccounts = [
      { alias: "work", profile: { region: "north" } },
      { alias: "personal", profile: { region: "south" } },
    ]
    const cases: readonly (readonly [string, string])[] = [
      ["omitted", "valid"],
      ["omitted", "undeclared"],
      ["omitted", "invalid-type"],
      ["omitted", "invalid-enum"],
      ["omitted", "account-profile"],
      ["omitted", "host-option"],
      ["stale", "undeclared"],
      ["stale", "invalid-enum"],
      ["stale", "host-option"],
      ["wrong-identity", "valid"],
      ["incomplete", "valid"],
      ["current", "fixture-conflict"],
      ["omitted", "fixture-conflict"],
      ["stale", "fixture-conflict"],
      ["current", "partial-fixture"],
      ["omitted", "partial-fixture"],
    ]
    for (const [hint, field] of cases) {
      rmSync(loadedMarker, { force: true })
      rmSync(setupMarker, { force: true })
      writeFileSync(packageFile, JSON.stringify(installed))
      const hintManifest = structuredClone(installed.capabilities) as unknown as {
        plugin: { name: string }
        options: { additionalProperties?: boolean; properties: { zone: unknown; accounts?: { additionalProperties?: { additionalProperties?: boolean } } } }
      }
      if (hint === "stale") {
        const options = hintManifest.options
        options.additionalProperties = true
        options.properties.zone = {}
        if (options.properties.accounts?.additionalProperties !== undefined) options.properties.accounts.additionalProperties.additionalProperties = true
      }
      if (hint === "wrong-identity") hintManifest.plugin.name = "other"
      const fixtureOptions: Record<string, unknown> =
        field === "undeclared"
          ? { undeclaredField: true }
          : field === "invalid-type"
            ? { zone: 9 }
            : field === "invalid-enum"
              ? { zone: "east" }
              : field === "fixture-conflict"
                ? { zone: 9 }
                : field === "partial-fixture"
                  ? {}
                  : { zone: "west" }
      const hostOptions =
        field === "host-option"
          ? { undeclaredField: true }
          : field === "fixture-conflict" || field === "partial-fixture"
            ? { zone: "west" }
            : undefined
      const profiles = structuredClone(baseAccounts)
      if (field === "account-profile") profiles[1]!.profile = { region: "south", undeclaredField: true } as never
      const fixture = compiledKit.syntheticProviderFixture({ plugin: "fixture", accounts: profiles, options: fixtureOptions })
      const manifest: Manifest | undefined = hint === "incomplete" ? ({ plugin: { name: "fixture" } } as unknown as Manifest) : hint === "omitted" ? undefined : (hintManifest as unknown as Manifest)
      const run = await compiledKit.createHost({
        version: "2.6.7",
        directory,
        pluginId: "fixture",
        fixture,
        ...(manifest === undefined ? {} : { manifest }),
        ...(hostOptions === undefined ? {} : { options: hostOptions }),
      })
      try {
        const valid = (field === "valid" || field === "partial-fixture") && hint !== "wrong-identity"
        const refused = run.failure !== undefined || run.refusal !== undefined
        const loaded = existsSync(loadedMarker)
        const started = existsSync(setupMarker)
        if (valid) {
          assert.equal(refused, false, `${hint}/${field}: ${run.failure ?? run.refusal ?? ""}`)
          assert.equal(loaded, true, `${hint}/${field}: plugin imported`)
          assert.equal(started, true, `${hint}/${field}: setup started`)
          const answer = await run.call("status", {}, { rules: [{ action: "*", resource: "*", effect: "allow" }] })
          assert.equal(answer.ok, true, `${hint}/${field}: status ready`)
        } else {
          assert.equal(refused, true, `${hint}/${field}: invalid options are refused`)
          assert.equal(loaded, false, `${hint}/${field}: plugin never imported`)
          assert.equal(started, false, `${hint}/${field}: setup never started`)
        }
      } finally {
        await run.close()
      }
    }
  })

  test("bare T1 probes keep required-region profiles unproven while genuine fixture and user profiles stay strict", { skip: skipHost, timeout: 120_000 }, async () => {
    const directory = copyOf(providerDirectory)
    const packageFile = join(directory, "package.json")
    const pkg = JSON.parse(readFileSync(packageFile, "utf8")) as {
      capabilities: { options: { properties: { accounts: { additionalProperties: { required?: string[] } } } } }
    }
    pkg.capabilities.options.properties.accounts.additionalProperties.required = ["region"]
    writeFileSync(packageFile, JSON.stringify(pkg, null, 2))
    const manifest = manifestOf(directory)
    const inspection = await inspectHost(directory, manifest, "2.6.7", { accounts: ["work", "personal"] })
    assert.ok(inspection.run, "bare T1 still starts the host without a fixture")
    assert.equal(inspection.findings.some((finding) => finding.id === "T1.load" && finding.level === "error"), false, "fabricated empty bare profiles never cause T1.load")
    assert.ok(inspection.findings.some((finding) => finding.id === "T1.synthetic-fixture" && finding.level === "warning"), "bare provider probing still records the unproven fixture warning")

    const validFixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [
        { alias: "work", profile: { region: "eu" } },
        { alias: "personal", profile: { region: "us" } },
      ],
    })
    const validRun = await createHost({ directory, version: "2.6.7", pluginId: "fixture", manifest, fixture: validFixture })
    try {
      assert.equal(validRun.failure, undefined, validRun.failure ?? "")
      const status = await validRun.call("status", {}, { rules: [{ action: "*", resource: "*", effect: "allow" }] })
      assert.equal(status.ok, true, status.ok ? "" : status.message)
    } finally {
      await validRun.close()
    }

    const invalidFixture = syntheticProviderFixture({
      plugin: "fixture",
      accounts: [
        { alias: "work", profile: {} },
        { alias: "personal", profile: { region: "us" } },
      ],
    })
    const invalidRun = await createHost({ directory, version: "2.6.7", pluginId: "fixture", manifest, fixture: invalidFixture })
    try {
      assert.match(invalidRun.failure ?? "", /SYNTHETIC_FIXTURE_INVALID: the synthetic fixture's effective plugin options do not match capabilities\.options/)
    } finally {
      await invalidRun.close()
    }

    const userOptionsRun = await createHost({
      directory,
      version: "2.6.7",
      pluginId: "fixture",
      manifest,
      options: { access: "all", accounts: { work: {}, personal: { region: "us" } } },
    })
    try {
      assert.match(userOptionsRun.failure ?? "", /SYNTHETIC_FIXTURE_INVALID: the synthetic fixture's effective plugin options do not match capabilities\.options/)
    } finally {
      await userOptionsRun.close()
    }
  })

  test("compiled bare alias compatibility and host profile replacement stay unproven and validate before setup", { skip: skipHost, timeout: 120_000 }, async () => {
    const compiledKit = (await import(pathToFileURL(join(root, "dist", "kit.js")).href)) as typeof import("../src/kit.ts")
    const compiledConformance = (await import(pathToFileURL(join(root, "dist", "conformance.js")).href)) as typeof import("../src/conformance.ts")
    const directory = copyOf(providerDirectory)
    const packageFile = join(directory, "package.json")
    const entry = join(directory, "index.js")
    const aliasMarker = join(directory, "aliases.marker")
    const loadedMarker = join(directory, "loaded.marker")
    const setupMarker = join(directory, "setup.marker")
    const installed = JSON.parse(readFileSync(packageFile, "utf8")) as { capabilities: Manifest }
    const original = readFileSync(entry, "utf8")
    const hook = "    assertHost(context, manifest)\n"
    assert.ok(original.includes(hook))
    const instrumented = `import { appendFileSync } from "node:fs"\nimport { writeFileSync as mark } from "node:fs"\nmark(${JSON.stringify(loadedMarker)}, "loaded")\n${original
      .replace(hook, `    mark(${JSON.stringify(setupMarker)}, "setup")\n    appendFileSync(${JSON.stringify(aliasMarker)}, JSON.stringify({ phase: "setup", aliases: Object.keys(context.options?.accounts ?? {}).sort() }) + "\\n")\n${hook}`)
      .replace("return page(call.account, input)", `appendFileSync(${JSON.stringify(aliasMarker)}, JSON.stringify({ phase: "feed", feed: call.account, resumed: typeof input.cursor === "string" }) + "\\n");return page(call.account, input)`)}`
    writeFileSync(entry, instrumented)
    const accountSchema = (installed.capabilities.options as unknown as { properties: { accounts: { additionalProperties: { required?: string[] } } } }).properties.accounts.additionalProperties
    const errorsOf = (findings: readonly { id: string; level: string }[]): string[] => findings.filter((finding) => finding.level === "error").map((finding) => finding.id)
    const invalidErrors = (ids: readonly string[]): string[] => ids.filter((id) => ["T1.load", "T1.manifest", "T1.accounts", "T1.cursor-persistence"].includes(id))

    delete accountSchema.required
    writeFileSync(packageFile, JSON.stringify(installed, null, 2))
    rmSync(aliasMarker, { force: true })
    const bareReport = await compiledConformance.runConformance(directory)
    assert.equal(bareReport.findings.some((finding) => finding.id === "T1.synthetic-fixture" && finding.level !== "error"), true, "bare provider probing records the unproven fixture warning")
    assert.deepEqual(invalidErrors(errorsOf(bareReport.findings)), [])
    const bareEvents = readFileSync(aliasMarker, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { phase: string; aliases?: string[]; resumed?: boolean })
    const bareSetups = bareEvents.filter((event) => event.phase === "setup")
    assert.ok(bareSetups.length >= 2, "bare startup and cursor restart both run")
    for (const event of bareSetups) assert.deepEqual(event.aliases, ["personal", "work"], "schema-valid bare aliases stay present in the host during both phases")
    assert.ok(bareEvents.some((event) => event.phase === "feed" && event.resumed === true), "bare cursor restart replays a resumed feed")

    accountSchema.required = ["region"]
    writeFileSync(packageFile, JSON.stringify(installed, null, 2))
    rmSync(aliasMarker, { force: true })
    const requiredReport = await compiledConformance.runConformance(directory)
    assert.equal(requiredReport.findings.some((finding) => finding.id === "T1.synthetic-fixture" && finding.level !== "error"), true)
    assert.deepEqual(invalidErrors(errorsOf(requiredReport.findings)), [])
    assert.ok(requiredReport.unproven?.some((entry) => entry.id === "T1.accounts" && entry.probe === "profiles" && entry.cause === "unconfigured-options"))
    const profileEvidence = (requiredReport.evidence ?? []).filter((entry) => entry.check === "T1.accounts" && entry.probe === "profiles")
    assert.equal(profileEvidence.every((entry) => entry.host !== undefined && entry.path === "capabilities.options.properties.accounts" && entry.status === "unproven"), true)
    assert.equal(new Set(profileEvidence.map((entry) => entry.host)).size, profileEvidence.length, "exactly one profile unproven record per applicable host")
    assert.equal(requiredReport.unproven?.find((entry) => entry.id === "T1.accounts" && entry.probe === "profiles")?.path, "capabilities.options.properties.accounts")
    const requiredEvents = readFileSync(aliasMarker, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { phase: string; aliases?: string[]; resumed?: boolean })
    const requiredSetups = requiredEvents.filter((event) => event.phase === "setup")
    assert.ok(requiredSetups.length >= 2, "required-profile startup and cursor restart both run")
    for (const event of requiredSetups) assert.deepEqual(event.aliases, [], "unavailable bare profiles omit accounts in startup and restart")
    assert.ok(requiredEvents.some((event) => event.phase === "feed" && event.resumed === true), "required-profile cursor restart replays a resumed feed")

    const fixtureAccounts = [
      { alias: "work", profile: { region: "north" } },
      { alias: "personal", profile: { region: "south" } },
    ]
    const validFixture = compiledKit.syntheticProviderFixture({ plugin: "fixture", accounts: fixtureAccounts as never })
    for (const hint of ["current", "omitted", "stale"] as const) {
      for (const field of ["valid", "extra", "type", "missing", "sibling", "unlisted"] as const) {
        for (const marker of [loadedMarker, setupMarker]) rmSync(marker, { force: true })
        writeFileSync(packageFile, JSON.stringify(installed, null, 2))
        const hintManifest = structuredClone(installed.capabilities) as unknown as { options: { properties: { accounts: { additionalProperties: unknown } } } }
        if (hint === "stale") hintManifest.options.properties.accounts.additionalProperties = { type: "object", additionalProperties: true }
        const profiles: Record<string, Record<string, unknown>> = Object.fromEntries(fixtureAccounts.map((account) => [account.alias, { ...account.profile }]))
        if (field === "extra") profiles["work"]!["invalid"] = true
        if (field === "type") profiles["work"]!["region"] = 3
        if (field === "missing") delete profiles["work"]!["region"]
        if (field === "sibling") profiles["personal"]!["region"] = false
        if (field === "unlisted") profiles["other"] = { undeclared: true }
        const run = await compiledKit.createHost({
          version: "2.6.7",
          directory,
          pluginId: "fixture",
          fixture: validFixture,
          ...(hint === "omitted" ? {} : { manifest: hint === "stale" ? (hintManifest as unknown as Manifest) : installed.capabilities }),
          options: { accounts: profiles },
        })
        try {
          if (field === "valid") {
            assert.equal(run.failure, undefined, `${hint}/${field}: ${run.failure ?? ""}`)
            assert.equal(existsSync(loadedMarker), true, `${hint}/${field}: plugin imported`)
            assert.equal(existsSync(setupMarker), true, `${hint}/${field}: setup started`)
          } else {
            assert.match(run.failure ?? "", /SYNTHETIC_FIXTURE_INVALID: the synthetic fixture's effective plugin options do not match capabilities\.options/, `${hint}/${field}: invalid host profile rejected`)
            assert.equal(existsSync(loadedMarker), false, `${hint}/${field}: plugin never imported`)
            assert.equal(existsSync(setupMarker), false, `${hint}/${field}: setup never started`)
          }
        } finally {
          await run.close()
        }
      }
    }
  })

  test("an unprotected raw MCP mutation is reported by conformance and host dispatch uses real permission rules", { skip: skipHost, timeout: 120_000 }, async () => {
    const manifest = manifestOf(providerDirectory)
    const fixture = providerFixture({ mutatingListFiles: true })
    const inspection = await inspectHost(providerDirectory, manifest, "2.6.7", { fixture })
    assert.ok(inspection.findings.some((finding) => finding.id === "T1.mcp-mutations" && /unprotected/.test(finding.message)), inspection.findings.map((entry) => `${entry.id}: ${entry.message}`).join("\n"))
    const run = await createHost({ directory: providerDirectory, version: "2.6.7", pluginId: "fixture", manifest, options: { access: "all", accounts: { work: { region: "eu" }, personal: { region: "us" } } }, fixture })
    try {
      assert.equal(run.failure, undefined, run.failure ?? "")
      // The host dispatch does not manufacture a denial: the generated read allow rule plus the session allow rule let
      // the unprotected mock tool run, which is why the conformance finding refuses qualification.
      const allowed = await run.invokeMcp?.({ server: "fixture-work", account: "work", tool: "list_files", arguments: {}, rules: [{ action: "*", resource: "*", effect: "allow" }] })
      assert.equal(allowed?.ok, true)
      assert.equal(run.synthetic?.mcpCalls.length, 1, "the mock backend ran the unprotected tool because the actual host rules allowed it")
      // An unclassified tool has no generated rule: the real host dispatch follows the session rules. An explicit
      // deny rule refuses it before the backend; conformance's unprotected-path finding is what withholds qualification.
      const unclassified = providerFixture({ extraTool: true })
      const extraInspection = await inspectHost(providerDirectory, manifest, "2.6.7", { fixture: unclassified })
      assert.ok(extraInspection.findings.some((finding) => finding.id === "T1.mcp-mutations" && /unknown_mut/.test(finding.message)))
      const extraRun = await createHost({ directory: providerDirectory, version: "2.6.7", pluginId: "fixture", manifest, options: { access: "all", accounts: { work: { region: "eu" }, personal: { region: "us" } } }, fixture: unclassified })
      try {
        assert.equal(extraRun.failure, undefined, extraRun.failure ?? "")
        const denied = await extraRun.invokeMcp?.({
          server: "fixture-work",
          account: "work",
          tool: "unknown_mut",
          arguments: {},
          rules: [{ action: "fixture-work_unknown_mut", resource: "*", effect: "deny" }],
        })
        assert.equal(denied?.ok, false)
        assert.equal(denied?.ok === false ? denied.code : "", "PERMISSION_DENIED")
        assert.equal(extraRun.synthetic?.mcpCalls.length, 0, "the actual host session deny rule refuses the unclassified tool before the backend")
      } finally {
        await extraRun.close()
      }
    } finally {
      await run.close()
    }
  })
})
