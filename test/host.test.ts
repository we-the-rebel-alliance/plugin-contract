/**
 * The real-host proof for the one permission gate (contract §6 and §9; OpenCode 2.5.1).
 *
 * It loads a plugin built with this package's `register` into the embedded `@opencode/sdk` host, creates a session
 * whose rules say `ask`, and invokes the plugin through the RPC door and through the registered tool's own executor
 * (the same executor Code Mode uses). Each call must produce a real `permission.asked` event from
 * `ctx.permission.assert`; a `once` reply lets it finish. No fake tool host and no fake permission service is involved.
 *
 * A tool's `permission` option only hides a fully denied tool and `tool.add` adds no ask (OpenCode 2.5.1
 * `core/src/tool.ts:327,500` and `plugin/src/promise/adapter.ts:574`), so this test is the gate itself.
 */
import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { Effect } from "effect"
import { Plugin } from "@opencode/plugin"
import type { OpenCode as OpenCodeSdk } from "@opencode/sdk"
import { evaluate } from "../src/access.ts"
import { signGrant } from "../src/grant.ts"
import { checkManifest, manifestHash, type Manifest } from "../src/manifest.ts"
import { register, type HandlerTable, type MethodHandler } from "../src/register.ts"
import { manifest } from "./support/manifest.ts"
import { createTestHostRegistrar } from "./support/host-capability.ts"

const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const
const OK = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false } as const
const SENT = { type: "object", properties: { sent: { type: "boolean" } }, required: ["sent"], additionalProperties: false } as const

const value = (change: (m: any) => void = () => {}): Manifest => {
  const checked = checkManifest(manifest(change))
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
}

const demo = value()
const handler = (over: Partial<MethodHandler> = {}): MethodHandler => ({
  description: "A method.",
  input: EMPTY,
  output: { type: "object", additionalProperties: true },
  run: async () => ({}),
  ...over,
})

const handlers: HandlerTable = {
  status: handler({ description: "Read the plugin's status.", output: OK, run: async () => ({ ok: true }) }),
  probe: handler({ description: "Read the signed-in owner." }),
  events_list: handler({ description: "List events." }),
  events_detail: handler({ description: "Read one event's detail." }),
  list_channels: handler({ description: "List channels." }),
  plan_send: handler({ description: "Dry-run a send.", run: async () => ({ method: "send_message" }) }),
  send_message: handler({ description: "Send a message.", output: SENT, run: async () => ({ sent: true }) }),
}

const RPC = {
  id: "demo",
  methods: {
    status: { input: { type: "object", properties: { sessionID: { type: "string" }, input: EMPTY }, required: ["sessionID", "input"], additionalProperties: false }, output: OK, errors: {} },
  },
  events: {},
} as const

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor<T>(read: () => Promise<T | undefined>, label: string, timeout = 5000): Promise<T> {
  const start = Date.now()
  for (;;) {
    const value = await read()
    if (value !== undefined) return value
    if (Date.now() - start > timeout) throw new Error(`timed out waiting for ${label}`)
    await sleep(25)
  }
}

const nodeMajor = Number(process.versions.node.split(".")[0])
const skipHost = nodeMajor < 24 ? "the embedded host needs Node 24's explicit resource management (`await using`)" : false

describe("the gate on the embedded OpenCode 2.6.7 host", () => {
  test("a tool/Code Mode invocation and an RPC call each ask through ctx.permission.assert", { timeout: 60000, skip: skipHost }, async () => {
    const { OpenCode } = await import("@opencode/sdk")
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-host-"))
    let captured: HostContext | undefined
    const plugin = Plugin.define({
      id: "demo",
      async setup(ctx) {
        captured = ctx
        const hostRegistrar = createTestHostRegistrar()
        const registration = await hostRegistrar.register(ctx, demo, handlers)
        return async () => {
          await registration.dispose()
          hostRegistrar.cleanup()
        }
      },
    })
    const opencode = await OpenCode.create({ plugins: [plugin], log: { level: "error", emit: () => {} } })
    try {
      const session = await opencode.sessions.create({
        location: { directory },
        agent: "build",
        permissions: [{ action: "demo.status", resource: "*", effect: "ask" }],
      })
      // A prompt is what makes the SDK acquire the session's plugin instance.
      await opencode.sessions.prompt({ sessionID: session.id, text: "activate the plugin", delivery: "queue" })
      await waitFor(async () => {
        const list = await opencode.plugin.list({ location: { directory } })
        return list.data.some((entry: { id: string }) => entry.id === "demo") ? true : undefined
      }, "the plugin to be active")
      assert.ok(captured, "setup captured the host context")

      const answer = async (action: string) => {
        const pending = await waitFor(async () => {
          const requests = await opencode.permission.list({ sessionID: session.id })
          return requests.find((request: { id: string; action: string }) => request.action === action)
        }, `a permission ask for ${action}`)
        await opencode.permission.reply({ sessionID: session.id, requestID: pending.id, decision: "once" })
      }

      // Door 1/2: the registered tool's executor, which Code Mode uses too.
      const tool = (await captured!.tool.list()).find((entry) => entry.id === "demo_status")
      assert.ok(tool, "demo_status is registered")
      const toolCall = tool!.execute({}, {
        sessionID: session.id,
        agent: "build",
        messageID: "msg_host_tool",
        id: "call_host_tool",
        signal: new AbortController().signal,
        codemode: true,
        progress: () => Effect.void,
      } as never)
      await answer("demo.status")
      assert.deepEqual(await toolCall, { output: { ok: true }, content: '{"ok":true}' })

      // Door 3: the RPC registration.
      const rpc = opencode.rpc(RPC)
      const result = rpc.status({ sessionID: session.id, input: {} }, { location: { directory } })
      await answer("demo.status")
      assert.deepEqual(await result, { ok: true })
    } finally {
      await opencode.close().catch(() => undefined)
      await rm(directory, { recursive: true, force: true })
    }
  })
})

// ── The review's extra real-host cases ──────────────────────────────────────────────────────────────────────────────

const writeManifest = (name: string): Manifest =>
  value((m) => {
    m.plugin.name = name
    m.methods = {
      status: { class: "read", accounts: "none" },
      plan_write: { class: "read", plans: true, accounts: "none" },
      write: { class: "write", accounts: "none", commits: "plan_write" },
    }
    m.sources = []
    m.actions = []
    m.events = { changed: {} }
    delete m.accounts
  })

const orderManifest = (name: string, wildcardFirst: boolean): Manifest =>
  value((m) => {
    m.plugin.name = name
    const rest = { status: { class: "read", accounts: "none" } }
    const wildcard = { "mcp:*": { class: "read" } }
    const specific = { "mcp:files.delete": { class: "delete" } }
    m.methods = wildcardFirst ? { ...rest, ...wildcard, ...specific } : { ...rest, ...specific, ...wildcard }
    m.sources = []
    m.actions = []
    m.events = { changed: {} }
    delete m.accounts
  })

const writeHandler = handler({ description: "Write a note.", output: OK, run: async () => ({ ok: true }) })
const planWriteHandler = handler({ description: "Plan a note write.", output: { type: "object", properties: { method: { type: "string" }, output: { type: "object" }, trust: { type: "string", enum: ["untrusted"] } }, required: ["method"], additionalProperties: true }, run: async () => ({ method: "write", output: { ok: true }, trust: "untrusted" }) })
const statusHandler = handler({ description: "Status.", output: OK, run: async () => ({ ok: true }) })
const writeHandlers: HandlerTable = { status: statusHandler, plan_write: planWriteHandler, write: writeHandler }

interface HostCase {
  readonly manifest: Manifest
  readonly access?: string
  readonly handlers?: HandlerTable
  readonly wiring?: Parameters<typeof register>[3]
}

type HostContext = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0]
type Host = OpenCodeSdk.Interface

function hostPlugin(testCase: HostCase, capture?: (ctx: HostContext) => void): ReturnType<typeof Plugin.define> {
  return Plugin.define({
    id: testCase.manifest.plugin.name,
    async setup(ctx) {
      capture?.(ctx)
      const wrapped = Object.assign(Object.create(ctx), { options: { access: testCase.access ?? "all" } }) as HostContext
      const hostRegistrar = createTestHostRegistrar()
      const registration = await hostRegistrar.register(wrapped, testCase.manifest, testCase.handlers ?? writeHandlers, testCase.wiring)
      return async () => {
        await registration.dispose()
        hostRegistrar.cleanup()
      }
    },
  })
}

async function startHost(plugins: readonly ReturnType<typeof Plugin.define>[], directory: string, ids: readonly string[]): Promise<Host> {
  const { OpenCode } = await import("@opencode/sdk")
  const opencode = await OpenCode.create({ plugins, log: { level: "error", emit: () => {} } })
  await opencode.sessions.create({ location: { directory }, agent: "build" })
  await opencode.sessions.prompt({ sessionID: (await opencode.sessions.list({ location: { directory } })).data[0]!.id, text: "activate", delivery: "queue" })
  await waitFor(async () => {
    const list = await opencode.plugin.list({ location: { directory } })
    return ids.every((id) => list.data.some((entry: { id: string }) => entry.id === id)) ? true : undefined
  }, "the plugins to be active")
  return opencode
}

const ask = async (opencode: Host, sessionID: string, action: string, reply: "once" | "always" | "reject" = "once") => {
  const pending = await waitFor(async () => {
    const requests = await opencode.permission.list({ sessionID })
    return requests.find((request: { id: string; action: string }) => request.action === action)
  }, `a permission ask for ${action}`)
  await opencode.permission.reply({ sessionID, requestID: pending.id, decision: reply })
  return pending
}

const savedSave = (request: unknown): readonly string[] | undefined =>
  (request as { save?: readonly string[] | undefined } | undefined)?.save

const writeRpc = (opencode: Host, id: string, directory: string) =>
  opencode.rpc({
    id,
    methods: {
      plan_write: {
        input: { type: "object", properties: { sessionID: { type: "string" }, input: EMPTY }, required: ["sessionID", "input"], additionalProperties: false },
        output: { type: "object", properties: { planId: { type: "string" }, method: { type: "string" } }, required: ["planId", "method"], additionalProperties: true },
        errors: { failed: { type: "object", properties: { code: { type: "string" }, next: { type: "string" } }, required: ["code", "next"], additionalProperties: false } },
      },
      write: {
        input: { type: "object", properties: { sessionID: { type: "string" }, input: { type: "object", properties: { planId: { type: "string" } }, required: ["planId"], additionalProperties: false }, grant: { type: "string" }, consumer: { type: "string" } }, required: ["sessionID", "input"], additionalProperties: false },
        output: OK,
        errors: { failed: { type: "object", properties: { code: { type: "string" }, next: { type: "string" } }, required: ["code", "next"], additionalProperties: false } },
      },
    },
    events: {},
  } as never) as unknown as {
    plan_write(input: Record<string, unknown>, options?: Record<string, unknown>): Promise<{ planId: string; method: string }>
    write(input: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>
  }

const planOf = async (rpc: ReturnType<typeof writeRpc>, sessionID: string, directory: string, consumer?: string): Promise<string> => {
  const planned = await rpc.plan_write({ sessionID, input: {}, ...(consumer === undefined ? {} : { consumer }) }, { location: { directory } })
  return planned.planId
}

const failureOf = async (promise: Promise<unknown>): Promise<{ code: string }> => {
  try {
    await promise
    throw new Error("expected a refusal")
  } catch (error) {
    const data = (error as { data?: { code?: string } }).data
    if (data?.code === undefined) throw error
    return { code: data.code }
  }
}

describe("the review's real-host cases", () => {
  test("ask-changes asks for a write; a valid grant runs without a prompt; read-only refuses with a grant and with permissive rules", { timeout: 30000, skip: skipHost }, async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-host-"))
    const askManifest = writeManifest("askdemo")
    const readManifest = writeManifest("readonly")
    const grant = (name: string, planId: string) =>
      signGrant({
        key: privateKey,
        kid: "host_test",
        audience: "@we-the-rebel-alliance/demo-plugin",
        consumer: "consumer:demo",
        capability: `${name}.write`,
        account: "default",
        act: `${name}.write`,
        manifest: manifestHash(name === "askdemo" ? askManifest : readManifest),
        jti: `grant_${name}_${planId}`,
        iat: now,
        exp: now + 60,
        input: { planId },
        cfm: true,
      })
    const wiring = {
      grant: {
        keys: { keys: { host_test: publicKey } },
        audience: "@we-the-rebel-alliance/demo-plugin",
        store: { consume: async () => true },
        now: () => now,
      },
    }
    const opencode = await startHost([hostPlugin({ manifest: askManifest, access: "ask-changes", wiring }), hostPlugin({ manifest: readManifest, access: "read-only", wiring })], directory, ["askdemo", "readonly"])
    try {
      const asked = await opencode.sessions.create({ location: { directory }, agent: "build", permissions: [{ action: "askdemo.write", resource: "*", effect: "ask" }] })
      const rpc = writeRpc(opencode, "askdemo", directory)
      const askPlan = await planOf(rpc, asked.id, directory)
      const asking = rpc.write({ sessionID: asked.id, input: { planId: askPlan } }, { location: { directory } })
      await ask(opencode, asked.id, "askdemo.write")
      assert.deepEqual(await asking, { ok: true })

      const granted = await opencode.sessions.create({ location: { directory }, agent: "build", permissions: [{ action: "askdemo.write", resource: "*", effect: "ask" }] })
      const grantPlan = await planOf(rpc, granted.id, directory, "consumer:demo")
      const grantedCall = rpc.write({ sessionID: granted.id, input: { planId: grantPlan }, grant: grant("askdemo", grantPlan), consumer: "consumer:demo" }, { location: { directory } })
      assert.deepEqual(await grantedCall, { ok: true })
      assert.deepEqual(await opencode.permission.list({ sessionID: granted.id }), [], "a valid grant does not prompt")

      const readGranted = await opencode.sessions.create({ location: { directory }, agent: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] })
      const readonlyRpc = writeRpc(opencode, "readonly", directory)
      const readPlan = await planOf(readonlyRpc, readGranted.id, directory, "consumer:demo")
      assert.equal((await failureOf(readonlyRpc.write({ sessionID: readGranted.id, input: { planId: readPlan }, grant: grant("readonly", readPlan), consumer: "consumer:demo" }, { location: { directory } }))).code, "PERMISSION_DENIED")
      assert.equal((await failureOf(readonlyRpc.write({ sessionID: readGranted.id, input: { planId: readPlan } }, { location: { directory } }))).code, "PERMISSION_DENIED")
      assert.deepEqual(await opencode.permission.list({ sessionID: readGranted.id }), [], "read-only refuses without asking")
    } finally {
      await opencode.close().catch(() => undefined)
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("ask-changes asks every mutating tool call afresh without saving, while RPC still needs a fresh ask or a grant", { timeout: 30000, skip: skipHost }, async () => {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-host-"))
    let captured: HostContext | undefined
    const askManifest = writeManifest("askdemo")
    const opencode = await startHost([hostPlugin({ manifest: askManifest, access: "ask-changes" }, (ctx) => (captured = ctx))], directory, ["askdemo"])
    try {
      const session = await opencode.sessions.create({ location: { directory }, agent: "build", permissions: [{ action: "askdemo.write", resource: "*", effect: "ask" }] })
      const tool = (await captured!.tool.list()).find((entry) => entry.id === "askdemo_write")
      const planTool = (await captured!.tool.list()).find((entry) => entry.id === "askdemo_plan_write")
      assert.ok(tool && planTool)
      const firstPlan = await planTool!.execute({}, {
        sessionID: session.id,
        agent: "build",
        messageID: "msg_plan_1",
        id: "call_plan_1",
        signal: new AbortController().signal,
        progress: () => Effect.void,
      } as never) as { output: { planId: string } }
      const called = tool!.execute({ planId: firstPlan.output.planId }, {
        sessionID: session.id,
        agent: "build",
        messageID: "msg_saved",
        id: "call_saved",
        signal: new AbortController().signal,
        progress: () => Effect.void,
      } as never)
      const firstAsk = await ask(opencode, session.id, "askdemo.write", "once")
      assert.equal((firstAsk as { metadata?: { required?: unknown } }).metadata?.required, true, "ask-changes forces required metadata")
      assert.deepEqual(savedSave(firstAsk), undefined, "ask-changes offers no saved answer")
      assert.deepEqual(await called, { output: { ok: true }, content: '{"ok":true}' })

      const secondPlan = await planTool!.execute({}, {
        sessionID: session.id,
        agent: "build",
        messageID: "msg_plan_2",
        id: "call_plan_2",
        signal: new AbortController().signal,
        progress: () => Effect.void,
      } as never) as { output: { planId: string } }
      const second = tool!.execute({ planId: secondPlan.output.planId }, {
        sessionID: session.id,
        agent: "build",
        messageID: "msg_saved_2",
        id: "call_saved_2",
        signal: new AbortController().signal,
        progress: () => Effect.void,
      } as never)
      const secondAsk = await ask(opencode, session.id, "askdemo.write", "once")
      assert.equal((secondAsk as { metadata?: { required?: unknown } }).metadata?.required, true)
      assert.deepEqual(savedSave(secondAsk), undefined, "a second mutating call asks afresh with no save")
      assert.deepEqual(await second, { output: { ok: true }, content: '{"ok":true}' })

      const rpc = writeRpc(opencode, "askdemo", directory)
      const refusedPlan = await planOf(rpc, session.id, directory)
      const refused = rpc.write({ sessionID: session.id, input: { planId: refusedPlan } }, { location: { directory } })
      await ask(opencode, session.id, "askdemo.write", "reject")
      assert.equal((await failureOf(refused)).code, "PERMISSION_DENIED", "a saved allow does not confirm an RPC write")

      const freshPlan = await planOf(rpc, session.id, directory)
      const fresh = rpc.write({ sessionID: session.id, input: { planId: freshPlan } }, { location: { directory } })
      await ask(opencode, session.id, "askdemo.write", "once")
      assert.deepEqual(await fresh, { ok: true })
    } finally {
      await opencode.close().catch(() => undefined)
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("ask-changes alone generates the ask; an allow-only session is not a confirmation", { timeout: 30000, skip: skipHost }, async () => {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-host-"))
    const askManifest = writeManifest("askdemo")
    const opencode = await startHost([hostPlugin({ manifest: askManifest, access: "ask-changes" })], directory, ["askdemo"])
    try {
      const generated = await opencode.sessions.create({ location: { directory }, agent: "build" })
      const rpc = writeRpc(opencode, "askdemo", directory)
      const generatedPlan = await planOf(rpc, generated.id, directory)
      const call = rpc.write({ sessionID: generated.id, input: { planId: generatedPlan } }, { location: { directory } })
      await ask(opencode, generated.id, "askdemo.write", "once")
      assert.deepEqual(await call, { ok: true })

      const allowed = await opencode.sessions.create({ location: { directory }, agent: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] })
      const allowedPlan = await planOf(rpc, allowed.id, directory)
      const allowedCall = rpc.write({ sessionID: allowed.id, input: { planId: allowedPlan } }, { location: { directory } })
      await ask(opencode, allowed.id, "askdemo.write", "once")
      assert.deepEqual(await allowedCall, { ok: true }, "an allow rule still asks afresh over RPC")
      const rejected = await opencode.sessions.create({ location: { directory }, agent: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] })
      const rejectedPlan = await planOf(rpc, rejected.id, directory)
      const refusedCall = rpc.write({ sessionID: rejected.id, input: { planId: rejectedPlan } }, { location: { directory } })
      await ask(opencode, rejected.id, "askdemo.write", "reject")
      assert.equal((await failureOf(refusedCall)).code, "PERMISSION_DENIED", "a rejected fresh ask refuses the change")
    } finally {
      await opencode.close().catch(() => undefined)
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("a cancelled tool call rejects its pending ask, so the request leaves the person's screen", { timeout: 30000, skip: skipHost }, async () => {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-host-"))
    let captured: HostContext | undefined
    const askManifest = writeManifest("askdemo")
    const opencode = await startHost([hostPlugin({ manifest: askManifest, access: "ask-changes" }, (ctx) => (captured = ctx))], directory, ["askdemo"])
    try {
      const session = await opencode.sessions.create({ location: { directory }, agent: "build" })
      const tool = (await captured!.tool.list()).find((entry) => entry.id === "askdemo_write")
      const planTool = (await captured!.tool.list()).find((entry) => entry.id === "askdemo_plan_write")
      assert.ok(tool && planTool)
      const plan = await planTool!.execute({}, {
        sessionID: session.id,
        agent: "build",
        messageID: "msg_cancel_plan",
        id: "call_cancel_plan",
        signal: new AbortController().signal,
        progress: () => Effect.void,
      } as never) as { output: { planId: string } }
      const controller = new AbortController()
      const called = tool!.execute({ planId: plan.output.planId }, {
        sessionID: session.id,
        agent: "build",
        messageID: "msg_cancel",
        id: "call_cancel",
        signal: controller.signal,
        progress: () => Effect.void,
      } as never)
      const pending = await waitFor(async () => {
        const requests = await opencode.permission.list({ sessionID: session.id })
        return requests.find((request: { action: string }) => request.action === "askdemo.write")
      }, "a permission ask for askdemo.write")
      assert.equal((pending as { source?: { id?: string } }).source?.id, "call_cancel", "the ask names the call that opened it")
      controller.abort()
      // The host interrupts the aborted tool step itself, so the door's own answer is a rejection, not a value. The
      // focused fake-context test asserts the contract's exact cancellation refusal.
      await assert.rejects(called)
      await waitFor(async () => {
        const requests = await opencode.permission.list({ sessionID: session.id })
        return requests.some((request: { id: string }) => request.id === (pending as { id: string }).id) ? undefined : true
      }, "the rejected ask to leave the permission list")
    } finally {
      await opencode.close().catch(() => undefined)
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("aborting an RPC read whose rule says ask rejects its ask on the real host", { timeout: 30000, skip: skipHost }, async () => {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-host-"))
    const readManifest = writeManifest("readcancel")
    const opencode = await startHost([hostPlugin({ manifest: readManifest })], directory, ["readcancel"])
    try {
      const session = await opencode.sessions.create({ location: { directory }, agent: "build", permissions: [{ action: "readcancel.status", resource: "*", effect: "ask" }] })
      const rpc = opencode.rpc({
        id: "readcancel",
        methods: {
          status: {
            input: { type: "object", properties: { sessionID: { type: "string" }, input: EMPTY }, required: ["sessionID", "input"], additionalProperties: false },
            output: OK,
            errors: { failed: { type: "object", properties: { code: { type: "string" }, next: { type: "string" } }, required: ["code", "next"], additionalProperties: false } },
          },
        },
        events: {},
      })
      const controller = new AbortController()
      const called = rpc.status({ sessionID: session.id, input: {} }, { location: { directory }, signal: controller.signal })
      const pending = await waitFor(async () => {
        const requests = await opencode.permission.list({ sessionID: session.id })
        return requests.find((request: { action: string }) => request.action === "readcancel.status")
      }, "a permission ask for readcancel.status")
      // A read that asked is not one of the fresh one-call asks, and its source is still the call's own handle.
      assert.match((pending as { source?: { id?: string } }).source?.id ?? "", /^rpc:/, "the read's ask names the RPC call that opened it")
      controller.abort()
      await assert.rejects(called)
      await waitFor(async () => {
        const requests = await opencode.permission.list({ sessionID: session.id })
        return requests.some((request: { id: string }) => request.id === (pending as { id: string }).id) ? undefined : true
      }, "the rejected ask to leave the permission list")
    } finally {
      await opencode.close().catch(() => undefined)
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("both MCP rule orders deny a dotted tool under read-only on the real host", { timeout: 30000, skip: skipHost }, async () => {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-host-"))
    let captured: HostContext | undefined
    const a = orderManifest("ordera", true)
    const b = orderManifest("orderb", false)
    const opencode = await startHost(
      [hostPlugin({ manifest: a, access: "read-only", handlers: { status: statusHandler } }, (ctx) => (captured = ctx)), hostPlugin({ manifest: b, access: "read-only", handlers: { status: statusHandler } })],
      directory,
      ["ordera", "orderb"],
    )
    try {
      const build = (await captured!.agent.list()).data.find((agent) => agent.id === "build")
      assert.ok(build)
      assert.equal(evaluate(build.permissions, "ordera_files_delete"), "deny")
      assert.equal(evaluate(build.permissions, "orderb_files_delete"), "deny")
    } finally {
      await opencode.close().catch(() => undefined)
      await rm(directory, { recursive: true, force: true })
    }
  })
})
