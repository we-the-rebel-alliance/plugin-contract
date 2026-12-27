import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { disableMcpConfig } from "../src/accounts.ts"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import { type HandlerTable, type MethodHandler } from "../src/register.ts"
import { makeHarness } from "./support/register-context.ts"
import { manifest } from "./support/manifest.ts"

const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const
const OBJECT = { type: "object", additionalProperties: true } as const
const OK = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false } as const
const SENT = { type: "object", properties: { sent: { type: "boolean" } }, required: ["sent"], additionalProperties: false } as const

const demoManifest = (): Manifest => {
  const checked = checkManifest(manifest(() => {}))
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
}

const handler = (over: Partial<MethodHandler> = {}): MethodHandler => ({
  description: "A method.",
  input: EMPTY,
  output: OBJECT,
  run: async () => ({}),
  ...over,
})

function demoHandlers(): HandlerTable {
  return {
    status: handler({ description: "Read the plugin's status.", output: OK, run: async () => ({ ok: true }) }),
    probe: handler({ description: "Read the signed-in owner.", run: async (_input, call) => ({ account: call.account, owner: "owner" }) }),
    events_list: handler({ description: "List events." }),
    events_detail: handler({ description: "Read one event's detail." }),
    list_channels: handler({ description: "List channels." }),
    plan_send: handler({ description: "Dry-run a send.", run: async () => ({ method: "send_message" }) }),
    send_message: handler({ description: "Send a message.", output: SENT, run: async () => ({ sent: true }) }),
  }
}

const toolContext = () => ({ sessionID: "s1", messageID: "m1", agent: "build", abort: new AbortController().signal, metadata: () => {}, ask: async () => {} })

describe("beta.5 register and account helpers: disableMcpConfig, lazy execution journal, quiet tools, guard order", () => {
  test("disableMcpConfig removes enabled: false and sets disabled: true", () => {
    const cfg = disableMcpConfig({ type: "remote", url: "https://mcp.example/mcp", enabled: false, oauth: { redirect_uri: "https://app.example/connected" } })
    assert.equal(cfg["disabled"], true)
    assert.equal("enabled" in cfg, false)
    assert.equal(cfg["url"], "https://mcp.example/mcp")
    assert.deepEqual(cfg["oauth"], { redirect_uri: "https://app.example/connected" })
  })

  test("register opens execution.sqlite lazily on first execution call, and not at setup or dispose", async () => {
    const dir = await mkdtemp(join(tmpdir(), "plugin-contract-lazy-db-"))
    const dbPath = join(dir, "execution.sqlite")
    try {
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null })
      const reg = await h.register(demoManifest(), demoHandlers(), { execution: { path: dbPath } })
      assert.equal(existsSync(dbPath), false, "setup must not open execution.sqlite eagerly")
      assert.deepEqual(await h.rpc.call("demo", "status", { sessionID: "s1", input: {} }), { ok: true })
      assert.equal(existsSync(dbPath), false, "read-only status must not open execution.sqlite")
      await reg.dispose()
      assert.equal(existsSync(dbPath), false, "disposing an unused plugin must not create execution.sqlite")

      const reg2 = await h.register(demoManifest(), demoHandlers(), { execution: { path: dbPath } })
      assert.equal(existsSync(dbPath), false)
      const planned = await h.tools.get("demo_plan_send")!.tool.execute({}, toolContext())
      assert.equal(typeof (planned.output as { planId?: unknown }).planId, "string")
      assert.equal(existsSync(dbPath), true, "first plan call opens execution.sqlite lazily")
      await reg2.dispose()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("register with recover: true still opens execution.sqlite eagerly", async () => {
    const dir = await mkdtemp(join(tmpdir(), "plugin-contract-eager-db-"))
    const dbPath = join(dir, "execution.sqlite")
    try {
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null })
      const reg = await h.register(demoManifest(), demoHandlers(), { execution: { path: dbPath, recover: true } })
      assert.equal(existsSync(dbPath), true, "explicit recover: true must open eagerly")
      await reg.dispose()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("register with connected: false registers no tools or namespaces until setConnected(true)", async () => {
    const h = makeHarness({ hostExecution: null, authenticateInvocation: null })
    const reg = await h.register(demoManifest(), demoHandlers(), { connected: false })
    assert.equal(h.tools.size, 0, "disconnected plugin must register zero tools")
    assert.deepEqual(await h.rpc.call("demo", "status", { sessionID: "s1", input: {} }), { ok: true })
    await reg.setConnected(true)
    assert.ok(h.tools.size > 0, "setConnected(true) registers tools in the open session")
    await reg.setConnected(false)
    assert.equal(h.tools.size, 0, "setConnected(false) disposes tools cleanly")
    await reg.dispose()
  })

  test("register installs agent rules and MCP guard before RPC and tools, and tears down in reverse", async () => {
    const dir = await mkdtemp(join(tmpdir(), "plugin-contract-guard-order-"))
    const events: string[] = []
    try {
      const m = manifest((draft) => {
        draft.methods["mcp:write_note"] = {
          class: "write",
          effect: "ask",
        }
      })
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null })
      const agentObj = h.ctx.agent as unknown as { transform: (cb: unknown) => Promise<{ dispose(): Promise<void> }> }
      const origAgent = agentObj.transform.bind(agentObj)
      agentObj.transform = async (cb: unknown) => {
        events.push("install:agent")
        const stop = await origAgent(cb)
        return { async dispose() { events.push("dispose:agent"); await stop.dispose() } }
      }
      const permObj = h.ctx.permission as unknown as { hook: (name: string, cb: unknown) => Promise<{ dispose(): Promise<void> }> }
      const origHook = permObj.hook.bind(permObj)
      permObj.hook = async (name: string, cb: unknown) => {
        events.push(`install:perm-hook:${name}`)
        const stop = await origHook(name, cb)
        return { async dispose() { events.push(`dispose:perm-hook:${name}`); await stop.dispose() } }
      }
      const toolObj = h.ctx.tool as unknown as { transform: (cb: unknown) => Promise<{ dispose(): Promise<void> }> }
      const origTool = toolObj.transform.bind(toolObj)
      toolObj.transform = async (cb: unknown) => {
        events.push("install:tool-transform")
        const stop = await origTool(cb)
        return { async dispose() { events.push("dispose:tool-transform"); await stop.dispose() } }
      }
      const rpcObj = h.ctx.rpc as unknown as { register: (def: unknown, handlers: unknown) => Promise<{ events: unknown; dispose(): Promise<void> }> }
      const origRpc = rpcObj.register.bind(rpcObj)
      rpcObj.register = async (def: unknown, handlers: unknown) => {
        events.push("install:rpc")
        const stop = await origRpc(def, handlers)
        return { ...stop, async dispose() { events.push("dispose:rpc"); await stop.dispose() } }
      }
      const reg = await h.register(m, demoHandlers(), { execution: { path: join(dir, "exec.sqlite") } })
      const installs = events.filter((e) => e.startsWith("install:"))
      assert.deepEqual(installs, [
        "install:agent",
        "install:perm-hook:evaluate",
        "install:tool-transform", // mcpGuard wrapper installed BEFORE rpc & plugin tools
        "install:perm-hook:evaluate", // installRpc's hook
        "install:rpc",
        "install:tool-transform", // plugin tools exposed LAST
      ])
      events.length = 0
      await reg.dispose()
      const firstGuardDispose = events.indexOf("dispose:perm-hook:evaluate")
      assert.ok(events.indexOf("dispose:tool-transform") < firstGuardDispose)
      assert.ok(events.indexOf("dispose:rpc") < events.lastIndexOf("dispose:perm-hook:evaluate"))
      assert.ok(events.lastIndexOf("dispose:perm-hook:evaluate") < events.indexOf("dispose:agent"))
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
