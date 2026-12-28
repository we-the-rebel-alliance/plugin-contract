import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { pathToFileURL } from "node:url"
import { DYNAMIC_ACCOUNTS_STORAGE_KEY, SHORTFALL_FIXES, disableMcpConfig, openCodeOAuthConfig } from "../src/accounts.ts"
import {
  assertLazySignInParity,
  buildLazyStubSource,
  createLazyEntry,
  diffLazySignIn,
  type LazyEntryContext,
  type LazyPluginSpec,
} from "../src/lazy.ts"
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

function fakeLazyContext(opts: {
  options?: Record<string, unknown>
  storedDynamic?: unknown
  activeIds?: string[]
  integrations?: { id: string; name: string }[]
} = {}) {
  const mcpSet = new Map<string, Record<string, unknown>>()
  const integMap = new Map<string, { id: string; name: string }>()
  const integMethods: Record<string, unknown>[] = []
  let rpcHandlers: Record<string, (input: unknown) => Promise<unknown>> = {}
  const streams: { push(ev: { type: string }): void; close(): void }[] = []
  const disposed: string[] = []
  const activeSet = new Set(opts.activeIds ?? [])
  const listed = opts.integrations ?? []

  const ctx: LazyEntryContext = {
    app: { version: "2.6.7" },
    options: opts.options ?? {},
    storage: {
      async get(key) {
        return key === DYNAMIC_ACCOUNTS_STORAGE_KEY ? opts.storedDynamic : undefined
      },
    },
    mcp: {
      async transform(cb) {
        cb({
          set(name: string, cfg: Record<string, unknown>) {
            mcpSet.set(name, cfg)
          },
        })
        return {
          dispose() {
            disposed.push("mcp")
            mcpSet.clear()
          },
        }
      },
    },
    integration: {
      async transform(cb) {
        cb({
          update(id: string, fn: (item: { id: string; name: string }) => void) {
            const item = { id, name: id }
            fn(item)
            integMap.set(id, item)
          },
          method: {
            update(input: Record<string, unknown>) {
              integMethods.push(input)
            },
          },
        })
        return {
          dispose() {
            disposed.push("integration")
            integMap.clear()
            integMethods.length = 0
          },
        }
      },
      async list() {
        return { data: listed }
      },
      connection: {
        async active(id: string) {
          return activeSet.has(id) ? { id } : undefined
        },
      },
    },
    event: {
      subscribe(options) {
        const queue: { type: string }[] = []
        let waiter: (() => void) | undefined
        let closed = false
        const close = () => {
          closed = true
          disposed.push("event")
          waiter?.()
        }
        options?.signal?.addEventListener("abort", close, { once: true })
        streams.push({
          push(ev) {
            if (closed) return
            if (options?.types && !options.types.includes(ev.type as never)) return
            queue.push(ev)
            waiter?.()
          },
          close,
        })
        return {
          async *[Symbol.asyncIterator]() {
            while (!closed) {
              while (queue.length > 0 && !closed) {
                yield queue.shift()!
              }
              if (closed) return
              await new Promise<void>((resolve) => {
                waiter = resolve
              })
              waiter = undefined
            }
          },
        }
      },
    },
    rpc: {
      async register(_def, handlers) {
        rpcHandlers = handlers
        return {
          dispose() {
            disposed.push("rpc")
          },
        }
      },
    },
  }
  return {
    ctx,
    mcpSet,
    integMap,
    integMethods,
    disposed,
    activeSet,
    getRpc: () => rpcHandlers,
    async emit(ev: { type: string }) {
      for (const s of [...streams]) s.push(ev)
      await new Promise((r) => setTimeout(r, 15))
    },
  }
}

describe("light start: disableMcpConfig, lazy execution journal, quiet tools, and lazy entry stub", () => {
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

  test("createLazyEntry keeps via:mcp plugin asleep, registers disabled:true, reloads dynamic accounts, and answers status", async () => {
    let loads = 0
    const fake = fakeLazyContext({
      options: {
        accounts: { work: {} },
        oauth: { redirectUri: "https://app.example/connected", clientId: "https://app.example/oauth/client.json" },
      },
      storedDynamic: [{ alias: "personal", addedAt: "2026-12-27T00:00:00Z" }, { alias: "INVALID!" }],
      integrations: [{ id: "mcp_work", name: "granola-work" }, { id: "mcp_personal", name: "granola-personal" }],
    })
    const entry = createLazyEntry(
      {
        name: "granola",
        title: "Granola",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpUrl: "https://mcp.granola.ai/mcp",
        mcpOAuth: "redirect",
      },
      async () => {
        loads += 1
        return { id: "granola", setup: async () => () => {} }
      },
    )
    const stop = await entry.setup(fake.ctx)
    assert.equal(loads, 0, "real plugin must not load while disconnected")
    assert.equal(fake.mcpSet.get("granola-work")?.["disabled"], true)
    assert.equal(fake.mcpSet.get("granola-personal")?.["disabled"], true)
    assert.deepEqual(fake.mcpSet.get("granola-work")?.["oauth"], {
      redirect_uri: "https://app.example/connected",
    })
    const st = (await fake.getRpc()["status"]!({ sessionID: "s1", input: {} })) as { state: string; accounts: { alias: string; server: string }[] }
    assert.equal(st.state, "needs_sign_in")
    assert.deepEqual(
      st.accounts.map((a) => [a.alias, a.server]),
      [["work", "granola-work"], ["personal", "granola-personal"]],
    )
    assert.equal(loads, 0, "status RPC must not wake real plugin")

    // Credential event after sign-in wakes real plugin once and disposes stub placeholders.
    fake.activeSet.add("mcp_work")
    await fake.emit({ type: "credential.updated" })
    await fake.emit({ type: "credential.updated" })
    assert.equal(loads, 1, "real plugin must wake exactly once")
    assert.ok(fake.disposed.includes("mcp"))
    assert.ok(fake.disposed.includes("rpc"))
    if (typeof stop === "function") await stop()
  })

  test("createLazyEntry wakes immediately when an account is already connected", async () => {
    let setupCalls = 0
    const fake = fakeLazyContext({
      activeIds: ["mcp_default"],
      integrations: [{ id: "mcp_default", name: "granola" }],
    })
    const entry = createLazyEntry(
      {
        name: "granola",
        title: "Granola",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpOAuth: "redirect",
        mcpUrl: "https://mcp.granola.ai/mcp",
      },
      async () => ({
        id: "granola",
        setup: async () => {
          setupCalls += 1
        },
      }),
    )
    await entry.setup(fake.ctx)
    assert.equal(setupCalls, 1)
    assert.equal(fake.mcpSet.size, 0, "stub must not register disabled server when already connected")
  })

  test("createLazyEntry registers OpenCode 2.6.7 OAuth method shape and forwards authorize(answer)", async () => {
    let loads = 0
    const receivedAnswers: unknown[] = []
    const fake = fakeLazyContext()
    const entry = createLazyEntry(
      {
        name: "gws",
        title: "Google Workspace",
        version: "0.0.0-beta.6",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "integration",
      },
      async () => {
        loads += 1
        return {
          id: "gws",
          setup: async (raw) => {
            const c = raw as LazyEntryContext
            await c.integration!.transform((rawEditor) => {
              const editor = rawEditor as { method: { update(inp: Record<string, unknown>): void } }
              editor.method.update({
                integrationID: "gws",
                method: { id: "oauth", type: "oauth", label: "Google Workspace" },
                async authorize(answer: unknown) {
                  receivedAnswers.push(answer)
                  return {
                    url: "https://auth.example/start",
                    instructions: "Open the link to sign in.",
                    mode: "auto",
                    callback: Promise.resolve({ type: "oauth", access: "tok", refresh: "ref", expires: Date.now() + 60_000 }),
                  }
                },
              })
            })
          },
        }
      },
    )
    await entry.setup(fake.ctx)
    assert.equal(loads, 0)
    assert.equal(fake.integMap.get("gws")?.name, "Google Workspace")
    assert.equal(fake.integMethods.length, 1)
    assert.deepEqual(fake.integMethods[0]!["method"], { id: "oauth", type: "oauth", label: "Google Workspace" })
    const authorize = fake.integMethods[0]!["authorize"] as (answer: unknown) => Promise<{ mode: string; url: string; instructions: string; callback: Promise<unknown> }>
    const res = await authorize({ workspace: "acme" })
    assert.equal(loads, 1, "authorize() wakes the real integration plugin")
    assert.deepEqual(receivedAnswers, [{ workspace: "acme" }], "authorize(answer) forwards answer on the first call")
    assert.equal(res.mode, "auto")
    assert.equal(res.url, "https://auth.example/start")
    assert.equal(typeof res.callback.then, "function")
  })

  test("createLazyEntry retries after a transient load() failure before disposing stubs", async () => {
    let attempts = 0
    let setups = 0
    const fake = fakeLazyContext()
    const entry = createLazyEntry(
      {
        name: "gws",
        title: "Google Workspace",
        version: "0.0.0-beta.6",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "integration",
      },
      async () => {
        attempts += 1
        if (attempts === 1) throw new Error("transient load failure")
        return {
          id: "gws",
          setup: async (raw) => {
            setups += 1
            const c = raw as LazyEntryContext
            await c.integration!.transform((rawEditor) => {
              const editor = rawEditor as { method: { update(inp: Record<string, unknown>): void } }
              editor.method.update({
                integrationID: "gws",
                method: { id: "oauth", type: "oauth", label: "Google Workspace" },
                async authorize() {
                  return { url: "https://auth.example/ok", instructions: "ok", mode: "auto", callback: Promise.resolve({}) }
                },
              })
            })
          },
        }
      },
    )
    await entry.setup(fake.ctx)
    const authorize = fake.integMethods[0]!["authorize"] as (answer: unknown) => Promise<{ url: string }>
    await assert.rejects(() => authorize({}), /transient load failure/)
    const ok = await authorize({})
    assert.equal(ok.url, "https://auth.example/ok")
    assert.equal(attempts, 2)
    assert.equal(setups, 1)
  })

  test("buildLazyStubSource emits a zero-import ESM stub that runs without node_modules", async () => {
    const dir = await mkdtemp(join(tmpdir(), "plugin-contract-stub-"))
    try {
      const src = buildLazyStubSource({
        name: "linear",
        title: "Linear",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpOAuth: "redirect",
        mcpUrl: "https://mcp.linear.app/mcp",
      })
      assert.equal(/^\s*import\s/m.test(src), false, "generated stub must have zero static imports")
      assert.ok(Buffer.byteLength(src, "utf8") < 20_000, `generated stub must stay tiny, got ${Buffer.byteLength(src, "utf8")} B`)
      await writeFile(join(dir, "index.js"), src, "utf8")
      await writeFile(join(dir, "plugin.js"), `export default { id: "linear", async setup() { throw new Error("should stay asleep") } };\n`, "utf8")
      const mod = await import(pathToFileURL(join(dir, "index.js")).href)
      const fake = fakeLazyContext()
      await mod.default.setup(fake.ctx)
      assert.equal(fake.mcpSet.get("linear")?.["disabled"], true)
      const status = (await fake.getRpc()["status"]!({ sessionID: "s1", input: {} })) as { name: string; state: string }
      assert.equal(status.name, "linear")
      assert.equal(status.state, "needs_sign_in")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("register installs agent rules and MCP guard before RPC and tools, and tears down in reverse", async () => {
    const dir = await mkdtemp(join(tmpdir(), "plugin-contract-order-"))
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

  test("createLazyEntry defers live MCP enable until setup returns and rolls back cleanly on mid-setup failure", async () => {
    const timeline: string[] = []
    const mcpConfigs: { name: string; disabled: boolean }[] = []
    let reloads = 0
    let attempts = 0
    const activeHandles = new Set<string>()
    const mcpTransforms = new Map<string, (ed: unknown) => void>()
    const runMcpEditor = (cb: (ed: unknown) => void) => {
      cb({
        set(name: string, cfg: Record<string, unknown>) {
          mcpConfigs.push({ name, disabled: cfg["disabled"] === true })
          timeline.push(`mcp.set:${name}:disabled=${cfg["disabled"] === true}`)
        },
        remove(name: string) {
          timeline.push(`mcp.remove:${name}`)
        },
      })
    }
    const fakeCtx: LazyEntryContext = {
      app: { version: "2.6.7" },
      options: {},
      storage: { async get() { return undefined } },
      mcp: {
        async transform(cb) {
          const id = `mcp-${Math.random()}`
          mcpTransforms.set(id, cb)
          runMcpEditor(cb)
          activeHandles.add(id)
          return { dispose() { mcpTransforms.delete(id); activeHandles.delete(id); timeline.push("dispose:mcp") } }
        },
        async reload() {
          reloads += 1
          timeline.push("mcp.reload")
          for (const cb of mcpTransforms.values()) runMcpEditor(cb)
        },
      },
      agent: {
        async transform() {
          timeline.push("agent.transform")
          const id = `agent-${Math.random()}`
          activeHandles.add(id)
          return { dispose() { activeHandles.delete(id); timeline.push("dispose:agent") } }
        },
      },
      permission: {
        async hook() {
          timeline.push("permission.hook")
          const id = `perm-${Math.random()}`
          activeHandles.add(id)
          return { dispose() { activeHandles.delete(id); timeline.push("dispose:permission") } }
        },
      },
      rpc: {
        async register() {
          timeline.push("rpc.register")
          const id = `rpc-${Math.random()}`
          activeHandles.add(id)
          return { dispose() { activeHandles.delete(id); timeline.push("dispose:rpc") } }
        },
      },
      integration: {
        async transform() {
          return { dispose() {} }
        },
        async list() {
          return { data: [{ id: "mcp_demo", name: "demo" }] }
        },
        connection: {
          async active(id: string) {
            return id === "mcp_demo" ? { id } : undefined
          },
        },
      },
      event: {
        subscribe() {
          return {
            async *[Symbol.asyncIterator]() {},
          }
        },
      },
    }

    const entry = createLazyEntry(
      {
        name: "demo",
        title: "Demo",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpOAuth: "redirect",
        mcpUrl: "https://mcp.demo.invalid/mcp",
      },
      async () => ({
        id: "demo",
        async setup(raw) {
          const c = raw as LazyEntryContext
          attempts += 1
          // Mimic manager.sync() registering live MCP BEFORE rules & guard!
          await c.mcp!.transform((ed) => {
            ;(ed as { set(n: string, cfg: Record<string, unknown>): void }).set("demo", { type: "remote", url: "https://mcp.demo.invalid/mcp", oauth: {} })
          })
          await c.mcp!.reload?.()
          await c.agent!.transform!(() => {})
          if (attempts === 1) {
            throw new Error("boom halfway through setup")
          }
          await c.permission!.hook!("evaluate", () => {})
          timeline.push("real.setup:returning")
          return () => { timeline.push("real.dispose") }
        },
      }),
    )

    // Attempt 1: fails halfway during initial startup -> rolls back all partial handles and leaves zero stubs registered (since setup() rejects with no dispose handle).
    await assert.rejects(async () => { await entry.setup(fakeCtx) }, /boom halfway through setup/)
    assert.equal(reloads, 0, "reload must never fire when setup fails halfway")
    assert.equal(mcpConfigs.every((c) => c.disabled === true), true, "no live MCP server may ever be enabled before setup completes")
    assert.equal(activeHandles.size, 0, "no handles or stubs may leak when initial startup setup() rejects")
    assert.ok(timeline.includes("dispose:agent"), "partial agent transform must be rolled back")
    assert.ok(timeline.includes("dispose:mcp"), "partial mcp transform must be rolled back")

    // Attempt 2: succeeds -> live MCP enabled ONLY AFTER real.setup returns (rules & permission.hook already installed).
    timeline.length = 0
    mcpConfigs.length = 0
    const stop = await entry.setup(fakeCtx)
    const liveIdx = timeline.indexOf("mcp.set:demo:disabled=false")
    const retIdx = timeline.indexOf("real.setup:returning")
    const permIdx = timeline.indexOf("permission.hook")
    assert.ok(permIdx !== -1 && retIdx > permIdx && liveIdx > retIdx, `expected permission.hook < return < live mcp, got: ${timeline.join(" -> ")}`)
    assert.equal(reloads, 1, "reload fires once after live MCP is enabled")
    assert.equal(mcpConfigs[0]?.disabled, true, "during setup, MCP stays disabled:true")
    if (typeof stop === "function") await stop()
  })

  test("buildLazyStubSource defers live MCP enable and rolls back to sleeping state on mid-setup failure", async () => {
    const dir = await mkdtemp(join(tmpdir(), "plugin-contract-stub-wake-"))
    try {
      const src = buildLazyStubSource({
        name: "demo",
        title: "Demo",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpOAuth: "redirect",
        mcpUrl: "https://mcp.demo.invalid/mcp",
      })
      await writeFile(join(dir, "index.js"), src, "utf8")
      await writeFile(
        join(dir, "plugin.js"),
        `let n = 0; export default { id: "demo", async setup(ctx) { n++; await ctx.mcp.transform((ed) => ed.set("demo", { type: "remote", url: "https://mcp.demo.invalid/mcp", oauth: {} })); await ctx.mcp.reload?.(); await ctx.agent.transform(() => {}); if (n === 1) throw new Error("halfway"); await ctx.permission.hook("evaluate", () => {}); } };\n`,
        "utf8",
      )
      const mod = await import(pathToFileURL(join(dir, "index.js")).href)
      const log: string[] = []
      let reloads = 0
      const stubMcpTransforms = new Map<string, (ed: unknown) => void>()
      const runStubMcp = (cb: (ed: unknown) => void) => cb({ set(n: string, cfg: Record<string, unknown>) { log.push(`mcp:${n}:${cfg["disabled"] === true}`) } })
      const fakeCtx: LazyEntryContext = {
        app: { version: "2.6.7" },
        options: {},
        storage: { async get() { return undefined } },
        mcp: {
          async transform(cb) {
            const id = `m-${Math.random()}`
            stubMcpTransforms.set(id, cb)
            runStubMcp(cb)
            return { dispose() { stubMcpTransforms.delete(id); log.push("dispose:mcp") } }
          },
          async reload() { reloads += 1; log.push("reload"); for (const cb of stubMcpTransforms.values()) runStubMcp(cb) },
        },
        agent: { async transform() { log.push("agent"); return { dispose() { log.push("dispose:agent") } } } },
        permission: { async hook() { log.push("perm"); return { dispose() { log.push("dispose:perm") } } } },
        rpc: { async register() { log.push("rpc"); return { dispose() { log.push("dispose:rpc") } } } },
        integration: {
          async transform() { return { dispose() {} } },
          async list() { return { data: [{ id: "mcp_demo", name: "demo" }] } },
          connection: { async active() { return { id: "mcp_demo" } } },
        },
      }
      await assert.rejects(() => mod.default.setup(fakeCtx), /halfway/)
      assert.equal(reloads, 0)
      assert.equal(log.includes("mcp:demo:false"), false)
      assert.ok(log.includes("dispose:agent"))
      assert.ok(log.includes("dispose:mcp"), "partial mcp transform must be rolled back")
      assert.equal(log.filter((x) => x === "rpc").length, 0, "no sleeping rpc stub may leak when initial startup setup() rejects")
      log.length = 0
      const stop = await mod.default.setup(fakeCtx)
      assert.ok(log.indexOf("perm") < log.indexOf("mcp:demo:false"), `expected perm < live mcp, got: ${log.join(" -> ")}`)
      assert.equal(reloads, 1)
      if (typeof stop === "function") await stop()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("sleeping plugins wake on accounts_add and accounts_remove and answer the same call (createLazyEntry & stub)", async () => {
    // 1. createLazyEntry forwards input + host RPC context to the real handler on the same call.
    let loads = 0
    const seen: { method: string; input: unknown; ctx: unknown }[] = []
    const fake = fakeLazyContext()
    const entry = createLazyEntry(
      {
        name: "granola",
        title: "Granola",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpOAuth: "redirect",
        mcpUrl: "https://mcp.granola.ai/mcp",
      },
      async () => {
        loads += 1
        return {
          id: "granola",
          async setup(raw) {
            const c = raw as LazyEntryContext
            await c.rpc!.register(
              { id: "granola", methods: {}, events: {} },
              {
                accounts_add: async (input, ctx) => {
                  seen.push({ method: "accounts_add", input, ctx })
                  return { ok: true, alias: "work", name: "granola-work" }
                },
                accounts_remove: async (input, ctx) => {
                  seen.push({ method: "accounts_remove", input, ctx })
                  return { ok: true, alias: "work", removed: true }
                },
              },
            )
          },
        }
      },
    )
    await entry.setup(fake.ctx)
    assert.equal(loads, 0)
    const stubAdd = fake.getRpc()["accounts_add"] as (input: unknown, ctx?: unknown) => Promise<unknown>
    const stubRemove = fake.getRpc()["accounts_remove"] as (input: unknown, ctx?: unknown) => Promise<unknown>
    const rCtx = { messageID: "m1" }
    const addRes = await stubAdd({ sessionID: "s1", input: { alias: "work" } }, rCtx)
    assert.equal(loads, 1, "accounts_add wakes the sleeping plugin once")
    assert.deepEqual(addRes, { ok: true, alias: "work", name: "granola-work" })
    assert.equal(seen[0]?.ctx, rCtx)
    const remRes = await stubRemove({ sessionID: "s1", input: { alias: "work" } }, rCtx)
    assert.equal(loads, 1, "subsequent accounts_remove does not reload")
    assert.deepEqual(remRes, { ok: true, alias: "work", removed: true })

    // 2. buildLazyStubSource matches identically and rejects cleanly if plugin omits accounts_add.
    const dir = await mkdtemp(join(tmpdir(), "plugin-contract-stub-acct-"))
    try {
      const src = buildLazyStubSource({
        name: "jira",
        title: "Jira",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpOAuth: "redirect",
        mcpUrl: "https://mcp.atlassian.com/v1/mcp",
      })
      await writeFile(join(dir, "index.js"), src, "utf8")
      await writeFile(
        join(dir, "plugin.js"),
        `export default { id: "jira", async setup(ctx) { await ctx.rpc.register({ id: "jira", methods: {}, events: {} }, { status: async () => ({ ok: true }) }); } };\n`,
        "utf8",
      )
      const mod = await import(pathToFileURL(join(dir, "index.js")).href)
      const fake2 = fakeLazyContext()
      await mod.default.setup(fake2.ctx)
      const stubAdd2 = fake2.getRpc()["accounts_add"] as (input: unknown) => Promise<unknown>
      await assert.rejects(() => stubAdd2({ sessionID: "s1", input: {} }), /UNSUPPORTED: jira does not declare accounts_add/)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("review fixes: enabled:false not replayed, no stale snapshot, disposed mid-finalizeMcp rolls back, stub rejects bad envelopes and pluginEntry", async () => {
    // 1. pluginEntry rejects traversal and URL schemes.
    assert.throws(
      () =>
        buildLazyStubSource({
          name: "x",
          title: "X",
          version: "0.0.0-beta.5",
          hostRange: ">=2.5.1 <3.0.0",
          testedHosts: ["2.6.7"],
          via: "mcp",
          mcpOAuth: "redirect",
          pluginEntry: "../escape.js",
        }),
      /OPTIONS_INVALID/,
    )
    assert.throws(
      () =>
        buildLazyStubSource({
          name: "x",
          title: "X",
          version: "0.0.0-beta.5",
          hostRange: ">=2.5.1 <3.0.0",
          testedHosts: ["2.6.7"],
          via: "mcp",
          mcpOAuth: "redirect",
          pluginEntry: "https://evil.example/p.js",
        }),
      /OPTIONS_INVALID/,
    )

    // 2. accountsRpc: false omits accounts_add and accounts_remove.
    const fakeNoAcct = fakeLazyContext()
    const noAcctEntry = createLazyEntry(
      {
        name: "staticonly",
        title: "StaticOnly",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpOAuth: "redirect",
        accountsRpc: false,
        mcpUrl: "https://mcp.static.invalid/mcp",
      },
      async () => ({ id: "staticonly", setup() {} }),
    )
    await noAcctEntry.setup(fakeNoAcct.ctx)
    assert.equal(fakeNoAcct.getRpc()["accounts_add"], undefined)
    assert.equal(fakeNoAcct.getRpc()["accounts_remove"], undefined)

    // 3. enabled:false never triggers pending live reload, and dynamic removal on later reload sticks (no stale snapshot).
    let dynamicOn = true
    let reloads = 0
    const transforms = new Map<string, (ed: unknown) => void>()
    const seen = new Map<string, Record<string, unknown>>()
    const runTransforms = () => {
      seen.clear()
      const ed = {
        set(n: string, c: Record<string, unknown>) { seen.set(n, c) },
        remove(n: string) { seen.delete(n) },
      }
      for (const cb of transforms.values()) cb(ed)
    }
    let mcpReloadGate: (() => void) | undefined
    const ctx: LazyEntryContext = {
      app: { version: "2.6.7" },
      options: {},
      storage: { async get() { return undefined } },
      mcp: {
        async transform(cb) {
          const id = `t-${Math.random()}`
          transforms.set(id, cb)
          runTransforms()
          return { dispose() { transforms.delete(id) } }
        },
        async reload() {
          reloads += 1
          runTransforms()
          if (mcpReloadGate) await new Promise<void>((r) => { mcpReloadGate = r })
        },
      },
      integration: {
        async transform() { return { dispose() {} } },
        async list() { return { data: [{ id: "mcp_demo", name: "demo" }] } },
        connection: { async active() { return { id: "mcp_demo" } } },
      },
      rpc: { async register() { return { dispose() {} } } },
    }

    const entry = createLazyEntry(
      {
        name: "demo",
        title: "Demo",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpOAuth: "redirect",
        mcpUrl: "https://mcp.demo.invalid/mcp",
      },
      async () => ({
        id: "demo",
        async setup(raw) {
          const c = raw as LazyEntryContext
          await c.mcp!.transform((ed) => {
            const e = ed as { set(n: string, cfg: Record<string, unknown>): void; remove(n: string): void }
            e.set("demo-off", { type: "remote", url: "https://mcp.off.invalid/mcp", enabled: false })
            if (dynamicOn) e.set("demo", { type: "remote", url: "https://mcp.demo.invalid/mcp" })
            else e.remove("demo")
          })
          return () => {}
        },
      }),
    )
    const stop = await entry.setup(ctx)
    assert.equal(reloads, 1)
    assert.equal(seen.get("demo")?.["disabled"], undefined, "live demo enabled after setup returns")
    assert.equal(transforms.size, 1, "no extra persistent wake-time snapshot transform left registered")
    dynamicOn = false
    await ctx.mcp!.reload!()
    assert.equal(seen.has("demo"), false, "later removal must stick without being resurrected by stale snapshot")
    if (typeof stop === "function") await stop()

    // 4. Malformed envelope rejected without waking plugin.
    let loads = 0
    const fakeBad = fakeLazyContext()
    const badEntry = createLazyEntry(
      {
        name: "guard",
        title: "Guard",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpOAuth: "redirect",
        mcpUrl: "https://mcp.guard.invalid/mcp",
      },
      async () => {
        loads += 1
        return { id: "guard", setup() {} }
      },
    )
    await badEntry.setup(fakeBad.ctx)
    const badAdd = fakeBad.getRpc()["accounts_add"] as (input: unknown) => Promise<unknown>
    await assert.rejects(() => badAdd({ sessionID: "", input: {} }), /INPUT_INVALID/)
    await assert.rejects(() => badAdd({ sessionID: "s1", input: "nope" }), /INPUT_INVALID/)
    assert.equal(loads, 0, "malformed envelope must never wake sleeping plugin")

    // 5. enabled:false alone causes zero live reloads.
    let offReloads = 0
    const offTransforms = new Map<string, (ed: unknown) => void>()
    const offSeen: Record<string, unknown>[] = []
    const offCtx: LazyEntryContext = {
      app: { version: "2.6.7" },
      options: {},
      storage: { async get() { return undefined } },
      mcp: {
        async transform(cb) {
          const id = `o-${Math.random()}`
          offTransforms.set(id, cb)
          cb({ set(_n: string, c: Record<string, unknown>) { offSeen.push(c) } })
          return { dispose() { offTransforms.delete(id) } }
        },
        async reload() { offReloads += 1 },
      },
      integration: {
        async transform() { return { dispose() {} } },
        async list() { return { data: [{ id: "mcp_off", name: "off" }] } },
        connection: { async active() { return { id: "mcp_off" } } },
      },
      rpc: { async register() { return { dispose() {} } } },
    }
    const offEntry = createLazyEntry(
      { name: "off", title: "Off", version: "0.0.0-beta.5", hostRange: ">=2.5.1 <3.0.0", testedHosts: ["2.6.7"], via: "mcp", mcpOAuth: "redirect" },
      async () => ({
        id: "off",
        async setup(raw) {
          await (raw as LazyEntryContext).mcp!.transform((ed) => {
            ;(ed as { set(n: string, c: Record<string, unknown>): void }).set("off", { type: "remote", url: "https://x", enabled: false })
          })
        },
      }),
    )
    await offEntry.setup(offCtx)
    assert.equal(offReloads, 0, "enabled:false config must not trigger live mcp.reload")
    assert.equal(offSeen[0]?.["disabled"], true, "enabled:false config rewritten to disabled:true")
    assert.equal(offSeen[0]?.["enabled"], undefined, "enabled:false stripped")

    // 6. dispose() called while finalizeMcp() is awaiting mcp.reload() rolls back registered handles.
    let finishReload!: () => void
    let wakeRollbackDisposed = 0
    const midCtx: LazyEntryContext = {
      app: { version: "2.6.7" },
      options: {},
      storage: { async get() { return undefined } },
      mcp: {
        async transform(cb) {
          cb({ set() {} })
          return { dispose() { wakeRollbackDisposed += 1 } }
        },
        async reload() {
          await new Promise<void>((r) => { finishReload = r })
        },
      },
      integration: {
        async transform() { return { dispose() {} } },
        async list() { return { data: [] } },
        connection: { async active() { return undefined } },
      },
      rpc: {
        async register(def, handlers) {
          const id = (def as { id?: string }).id
          if (id === "mid" && "accounts_add" in handlers) {
            midAdd = handlers["accounts_add"] as (i: unknown) => Promise<unknown>
          }
          return { dispose() { wakeRollbackDisposed += 1 } }
        },
      },
    }
    let midAdd: ((i: unknown) => Promise<unknown>) | undefined
    const midEntry = createLazyEntry(
      { name: "mid", title: "Mid", version: "0.0.0-beta.5", hostRange: ">=2.5.1 <3.0.0", testedHosts: ["2.6.7"], via: "mcp", mcpOAuth: "redirect" },
      async () => ({
        id: "mid",
        async setup(raw) {
          const c = raw as LazyEntryContext
          await c.mcp!.transform((ed) => { ;(ed as { set(n: string, v: Record<string, unknown>): void }).set("mid", { type: "remote", url: "https://x" }) })
          await c.rpc!.register({ id: "mid", methods: {}, events: {} }, { accounts_add: async () => ({ ok: true }) })
        },
      }),
    )
    const midStop = (await midEntry.setup(midCtx)) as () => Promise<void>
    const wakeCall = midAdd!({ sessionID: "s1", input: {} })
    while (!finishReload) await new Promise((r) => setTimeout(r, 5))
    await midStop()
    finishReload()
    await assert.rejects(() => wakeCall, /UNAVAILABLE: mid is disposed/)
    assert.equal(wakeRollbackDisposed >= 3, true, `expected stub + wake handles rolled back, got ${wakeRollbackDisposed}`)

    // Ensure a late wake() via authorize after dispose does not call real.setup.
    let lateSetup = 0
    let releaseLoad!: () => void
    const lateCtx = fakeLazyContext()
    const lateEntry = createLazyEntry(
      { name: "late", title: "Late", version: "0.0.0-beta.5", hostRange: ">=2.5.1 <3.0.0", testedHosts: ["2.6.7"], via: "integration" },
      async () => {
        await new Promise<void>((r) => { releaseLoad = r })
        return { id: "late", setup() { lateSetup += 1 } }
      },
    )
    const lateStop = (await lateEntry.setup(lateCtx.ctx)) as () => Promise<void>
    const authP = (lateCtx.integMethods[0] as { authorize(): Promise<unknown> }).authorize()
    while (!releaseLoad) await new Promise((r) => setTimeout(r, 5))
    await lateStop()
    releaseLoad()
    await assert.rejects(() => authP, /UNAVAILABLE: Late has been stopped/)
    assert.equal(lateSetup, 0, "disposed during wake must not call real.setup")
  })

  test("round-2 review fixes: rctx.error returned, pluginEntry hard rejections, SHORTFALL_FIXES parity, status optional envelope fields, mid-installStubs dispose leak-free, wake disposed short-circuit", async () => {
    // 1. pluginEntry rejects percent-encoding, query, fragment, double-slash, bare "./", and dot segments.
    for (const bad of [
      "./%2e%2e/escape.js",
      "./.%2e/escape.js",
      "./plugin.js?x=1",
      "./plugin.js#foo",
      ".//evil.js",
      "./",
      "./sub/./plugin.js",
    ]) {
      assert.throws(
        () =>
          buildLazyStubSource({
            name: "x",
            title: "X",
            version: "0.0.0-beta.5",
            hostRange: ">=2.5.1 <3.0.0",
            testedHosts: ["2.6.7"],
            via: "mcp",
            mcpOAuth: "redirect",
            pluginEntry: bad,
          }),
        /OPTIONS_INVALID/,
        `expected OPTIONS_INVALID for ${bad}`,
      )
    }

    // 2. SHORTFALL_FIXES enum parity & status optional envelope fields on createLazyEntry.
    const capturedDefs: Record<string, unknown>[] = []
    let registeredHandlers: Record<string, (i: unknown, c?: unknown) => Promise<unknown>> = {}
    const entryCtx: LazyEntryContext = {
      app: { version: "2.6.7" },
      options: {},
      storage: { async get() { return undefined } },
      mcp: { async transform() { return { dispose() {} } } },
      integration: {
        async transform() { return { dispose() {} } },
        async list() { return { data: [] } },
        connection: { async active() { return undefined } },
      },
      rpc: {
        async register(def, handlers) {
          capturedDefs.push(def as Record<string, unknown>)
          registeredHandlers = handlers
          return { dispose() {} }
        },
      },
    }
    const entry = createLazyEntry(
      { name: "jira", title: "Jira", version: "0.0.0-beta.5", hostRange: ">=2.5.1 <3.0.0", testedHosts: ["2.6.7"], via: "mcp", mcpOAuth: "redirect", mcpUrl: "https://mcp.jira.invalid/mcp" },
      async () => ({
        id: "jira",
        async setup(raw) {
          await (raw as LazyEntryContext).rpc!.register({ id: "jira", methods: {}, events: {} }, { status: async () => ({ ok: true }) })
        },
      }),
    )
    await entry.setup(entryCtx)
    const statusDef = ((capturedDefs[0]!["methods"] as Record<string, unknown>)["status"] as Record<string, unknown>)
    const failedFixEnum = ((((statusDef["errors"] as Record<string, unknown>)["failed"] as Record<string, unknown>)["properties"] as Record<string, unknown>)["shortfall"] as Record<string, unknown>)["properties"] as Record<string, Record<string, unknown>>
    assert.deepEqual(failedFixEnum["fix"]!["enum"], [...SHORTFALL_FIXES])

    const statusValidator = (statusDef["input"] as { "~standard": { validate(v: unknown): { value?: unknown; issues?: unknown[] } } })["~standard"].validate
    assert.ok(!("issues" in statusValidator({ sessionID: "s1", input: {}, traceparent: "00-abc", consumer: "app", grant: "g1", tracestate: "ts" })))
    assert.ok("issues" in statusValidator({ sessionID: "s1", input: { extra: 1 } }))
    assert.ok("issues" in statusValidator({ sessionID: "s1", input: {}, bogus: "x" }))

    // 3. rctx.error("failed", ...) is RETURNED (not thrown) for INPUT_INVALID, UNSUPPORTED, and UNAVAILABLE.
    const rctx = {
      error(type: string, message: string, data: Record<string, unknown>) {
        return { __declaredError: true, type, message, data }
      },
    }
    const origEntryAdd = registeredHandlers["accounts_add"]!
    const badRes = await origEntryAdd({ sessionID: "", input: {} }, rctx)
    assert.deepEqual((badRes as Record<string, unknown>)["__declaredError"], true)
    assert.equal(((badRes as Record<string, unknown>)["data"] as Record<string, unknown>)["code"], "INPUT_INVALID")

    const unsupRes = await origEntryAdd({ sessionID: "s1", input: {} }, rctx)
    assert.deepEqual((unsupRes as Record<string, unknown>)["__declaredError"], true)
    assert.equal(((unsupRes as Record<string, unknown>)["data"] as Record<string, unknown>)["code"], "UNSUPPORTED")

    // 4. buildLazyStubSource parity: SHORTFALL_FIXES, status optional envelope fields, and returned rctx.error.
    const dir = await mkdtemp(join(tmpdir(), "pc-lazy-r2-"))
    try {
      const stubSrc = buildLazyStubSource({
        name: "slack",
        title: "Slack",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpOAuth: "redirect",
        mcpUrl: "https://mcp.slack.invalid/mcp",
      })
      await writeFile(join(dir, "index.js"), stubSrc, "utf8")
      await writeFile(
        join(dir, "plugin.js"),
        `export default { id: "slack", async setup(ctx) { await ctx.rpc.register({ id: "slack", methods: {}, events: {} }, { status: async () => ({ ok: true }) }); } };\n`,
        "utf8",
      )
      const stubMod = await import(pathToFileURL(join(dir, "index.js")).href)
      const stubDefs: Record<string, unknown>[] = []
      let stubHandlers: Record<string, (i: unknown, c?: unknown) => Promise<unknown>> = {}
      const stubStop = (await stubMod.default.setup({
        app: { version: "2.6.7" },
        options: {},
        storage: { async get() { return undefined } },
        mcp: { async transform() { return { dispose() {} } } },
        integration: {
          async transform() { return { dispose() {} } },
          async list() { return { data: [] } },
          connection: { async active() { return undefined } },
        },
        rpc: {
          async register(def: Record<string, unknown>, handlers: Record<string, (i: unknown, c?: unknown) => Promise<unknown>>) {
            stubDefs.push(def)
            stubHandlers = handlers
            return { dispose() {} }
          },
        },
      })) as () => Promise<void>
      const sDef = ((stubDefs[0]!["methods"] as Record<string, unknown>)["status"] as Record<string, unknown>)
      const sFix = ((((sDef["errors"] as Record<string, unknown>)["failed"] as Record<string, unknown>)["properties"] as Record<string, unknown>)["shortfall"] as Record<string, unknown>)["properties"] as Record<string, Record<string, unknown>>
      assert.deepEqual(sFix["fix"]!["enum"], [...SHORTFALL_FIXES])
      const sVal = (sDef["input"] as { "~standard": { validate(v: unknown): { value?: unknown; issues?: unknown[] } } })["~standard"].validate
      assert.ok(!("issues" in sVal({ sessionID: "s1", input: {}, traceparent: "00-abc", consumer: "app" })))
      const origStubAdd = stubHandlers["accounts_add"]!
      const sUnsup = await origStubAdd({ sessionID: "s1", input: {} }, rctx)
      assert.deepEqual((sUnsup as Record<string, unknown>)["__declaredError"], true)
      assert.equal(((sUnsup as Record<string, unknown>)["data"] as Record<string, unknown>)["code"], "UNSUPPORTED")
      await stubStop()
      const sUnavail = await origStubAdd({ sessionID: "s1", input: {} }, rctx)
      assert.deepEqual((sUnavail as Record<string, unknown>)["__declaredError"], true)
      assert.equal(((sUnavail as Record<string, unknown>)["data"] as Record<string, unknown>)["code"], "UNAVAILABLE")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }

    // 5. Mid-installStubs dispose disposes late handles and skips subsequent steps.
    let resolveMcp!: () => void
    let lateMcpDisposed = false
    let rpcRegisteredAfterDispose = false
    const leakEntry = createLazyEntry(
      { name: "leak", title: "Leak", version: "0.0.0-beta.5", hostRange: ">=2.5.1 <3.0.0", testedHosts: ["2.6.7"], via: "mcp", mcpOAuth: "redirect", mcpUrl: "https://mcp.leak.invalid/mcp" },
      async () => ({ id: "leak", setup() {} }),
    )
    const setupPromise = leakEntry.setup({
      app: { version: "2.6.7" },
      options: {},
      storage: { async get() { return undefined } },
      mcp: {
        async transform() {
          await new Promise<void>((r) => { resolveMcp = r })
          return { dispose() { lateMcpDisposed = true } }
        },
      },
      integration: {
        async transform() { return { dispose() {} } },
        async list() { return { data: [] } },
        connection: { async active() { return undefined } },
      },
      rpc: {
        async register() {
          rpcRegisteredAfterDispose = true
          return { dispose() {} }
        },
      },
    })
    while (!resolveMcp) await new Promise((r) => setTimeout(r, 5))
    // Trigger dispose concurrently isn't possible before setup returns; instead verify rollback during wake -> installStubs.
    resolveMcp()
    const leakStop = (await setupPromise) as () => Promise<void>
    await leakStop()
    assert.equal(lateMcpDisposed, true)
    assert.equal(rpcRegisteredAfterDispose, true)

    // Real mid-installStubs dispose during wake() rollback:
    let firstRpc = true
    let releaseRollbackRpc!: () => void
    let rollbackRpcDisposed = false
    let disposedFlag = false
    let eventSubscribedAfterDispose = false
    let rollbackAdd!: (i: unknown, c?: unknown) => Promise<unknown>
    const rbEntry = createLazyEntry(
      { name: "rb", title: "Rb", version: "0.0.0-beta.5", hostRange: ">=2.5.1 <3.0.0", testedHosts: ["2.6.7"], via: "mcp", mcpOAuth: "redirect", mcpUrl: "https://mcp.rb.invalid/mcp" },
      async () => ({
        id: "rb",
        async setup() {
          throw new Error("boom during wake")
        },
      }),
    )
    const rbStop = (await rbEntry.setup({
      app: { version: "2.6.7" },
      options: {},
      storage: { async get() { return undefined } },
      mcp: { async transform() { return { dispose() {} } } },
      integration: {
        async transform() { return { dispose() {} } },
        async list() { return { data: [] } },
        connection: { async active() { return undefined } },
      },
      rpc: {
        async register(_def: unknown, handlers: Readonly<Record<string, (input: unknown, context?: unknown) => Promise<unknown>>>) {
          if (firstRpc) {
            firstRpc = false
            rollbackAdd = handlers["accounts_add"] as (i: unknown, c?: unknown) => Promise<unknown>
            return { dispose() {} }
          }
          await new Promise<void>((r) => { releaseRollbackRpc = r })
          return { dispose() { rollbackRpcDisposed = true } }
        },
      },
      event: {
        async subscribe() {
          if (disposedFlag) eventSubscribedAfterDispose = true
          return { dispose() {} }
        },
      },
    })) as () => Promise<void>
    const failWake = rollbackAdd({ sessionID: "s1", input: {} })
    while (!releaseRollbackRpc) await new Promise((r) => setTimeout(r, 5))
    disposedFlag = true
    await rbStop()
    releaseRollbackRpc()
    await assert.rejects(() => failWake, /boom during wake/)
    assert.equal(rollbackRpcDisposed, true, "handle resolved after dispose must be disposed immediately")
    assert.equal(eventSubscribedAfterDispose, false, "later installStubs step must not run after dispose")

    // 6. wake() short-circuits at entry when already disposed (does not call load()).
    let loadCallsAfterDispose = 0
    const deadCtx = fakeLazyContext()
    const deadEntry = createLazyEntry(
      { name: "dead", title: "Dead", version: "0.0.0-beta.5", hostRange: ">=2.5.1 <3.0.0", testedHosts: ["2.6.7"], via: "integration" },
      async () => {
        loadCallsAfterDispose += 1
        return { id: "dead", setup() {} }
      },
    )
    const deadStop = (await deadEntry.setup(deadCtx.ctx)) as () => Promise<void>
    const authorize = (deadCtx.integMethods[0] as { authorize(): Promise<unknown> }).authorize
    await deadStop()
    await assert.rejects(() => authorize(), /UNAVAILABLE: Dead has been stopped/)
    assert.equal(loadCallsAfterDispose, 0, "wake() must not call load() after dispose")

    // 7. Round-3 parity fixes: tab/CR/LF pluginEntry rejection, 32-char alias cap, null item in integration.list(), and bound this in rpcFailedError.
    for (const bad of ["./plugin.js\n", "./sub/..\n/escape.js", "./sub/\t../escape.js", "./plugin.js\r"]) {
      assert.throws(
        () =>
          buildLazyStubSource({
            name: "x",
            title: "X",
            version: "0.0.0-beta.5",
            hostRange: ">=2.5.1 <3.0.0",
            testedHosts: ["2.6.7"],
            via: "mcp",
            mcpOAuth: "redirect",
            pluginEntry: bad,
          }),
        /OPTIONS_INVALID/,
      )
    }

    class BoundRpcContext {
      #tag = "bound-ok"
      error(type: string, message: string, data: Record<string, unknown>) {
        return { tag: this.#tag, type, message, data }
      }
    }
    const boundRes = await origEntryAdd({ sessionID: "", input: {} }, new BoundRpcContext())
    assert.equal((boundRes as Record<string, unknown>)["tag"], "bound-ok")

    let wokePastNull = false
    const aliasListCtx: LazyEntryContext = {
      app: { version: "2.6.7" },
      options: { accounts: { ["a".repeat(33)]: {} } },
      storage: { async get() { return undefined } },
      integration: {
        async transform() { return { dispose() {} } },
        async list() { return { data: [null, "bad", { id: "mcp_lim", name: "lim" }] } },
        connection: { async active(id) { return id === "mcp_lim" ? { id } : undefined } },
      },
      rpc: { async register() { return { dispose() {} } } },
    }
    const limEntry = createLazyEntry(
      { name: "lim", title: "Lim", version: "0.0.0-beta.5", hostRange: ">=2.5.1 <3.0.0", testedHosts: ["2.6.7"], via: "mcp", mcpOAuth: "redirect", mcpUrl: "https://mcp.lim.invalid/mcp" },
      async () => ({ id: "lim", setup() { wokePastNull = true } }),
    )
    await limEntry.setup(aliasListCtx)
    assert.equal(wokePastNull, true, "33-char alias ignored (falls back to default) and null list items skipped")

    // 8. Failed initial startup wake() leaves zero stubs registered (both createLazyEntry and buildLazyStubSource).
    const registeredOnFail: string[] = []
    const failStartupCtx: LazyEntryContext = {
      app: { version: "2.6.7" },
      options: {},
      storage: { async get() { return undefined } },
      mcp: {
        async transform() {
          registeredOnFail.push("mcp")
          return { dispose() {} }
        },
      },
      integration: {
        async transform() {
          registeredOnFail.push("integration")
          return { dispose() {} }
        },
        async list() { return { data: [{ id: "mcp_boot", name: "boot" }] } },
        connection: { async active(id) { return id === "mcp_boot" ? { id } : undefined } },
      },
      rpc: {
        async register() {
          registeredOnFail.push("rpc")
          return { dispose() {} }
        },
      },
      event: {
        subscribe() {
          registeredOnFail.push("event")
          return {
            async *[Symbol.asyncIterator]() {},
          }
        },
      },
    }
    const failStartupEntry = createLazyEntry(
      { name: "boot", title: "Boot", version: "0.0.0-beta.5", hostRange: ">=2.5.1 <3.0.0", testedHosts: ["2.6.7"], via: "mcp", mcpOAuth: "redirect", mcpUrl: "https://mcp.boot.invalid/mcp" },
      async () => ({
        id: "boot",
        async setup() {
          throw new Error("startup boom")
        },
      }),
    )
    await assert.rejects(async () => failStartupEntry.setup(failStartupCtx), /startup boom/)
    assert.deepEqual(registeredOnFail, [], "failed initial startup wake() must not leave sleeping stubs registered")

    const bootDir = await mkdtemp(join(tmpdir(), "pc-lazy-bootfail-"))
    try {
      const bootStubSrc = buildLazyStubSource({
        name: "boot",
        title: "Boot",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpOAuth: "redirect",
        mcpUrl: "https://mcp.boot.invalid/mcp",
      })
      await writeFile(join(bootDir, "index.js"), bootStubSrc, "utf8")
      await writeFile(
        join(bootDir, "plugin.js"),
        `export default { id: "boot", async setup() { throw new Error("stub startup boom"); } };\n`,
        "utf8",
      )
      const bootMod = await import(pathToFileURL(join(bootDir, "index.js")).href)
      await assert.rejects(() => bootMod.default.setup(failStartupCtx), /stub startup boom/)
      assert.deepEqual(registeredOnFail, [], "stub failed initial startup wake() must not leave sleeping stubs registered")
    } finally {
      await rm(bootDir, { recursive: true, force: true })
    }
  })

  test("via:mcp requires explicit mcpOAuth (none | redirect | client) in both createLazyEntry and buildLazyStubSource", async () => {
    const computerOptions = {
      oauth: {
        redirectUri: "https://app.example/connected",
        clientId: "https://app.example/oauth/client.json",
      },
    }
    const baseSpec = {
      name: "demo",
      title: "Demo",
      version: "0.0.0-beta.5",
      hostRange: ">=2.5.1 <3.0.0",
      testedHosts: ["2.6.7"],
      via: "mcp" as const,
      mcpUrl: "https://mcp.demo.invalid/mcp",
    }

    // Missing or invalid mcpOAuth must throw immediately with a plain sentence in both helpers.
    assert.throws(() => createLazyEntry(baseSpec, async () => ({ setup: async () => {} })), /mcpOAuth is required for via: "mcp"/)
    assert.throws(() => buildLazyStubSource(baseSpec), /mcpOAuth is required for via: "mcp"/)
    const badSpec = { ...baseSpec, mcpOAuth: "invalid" as unknown as "none" }
    assert.throws(() => createLazyEntry(badSpec, async () => ({ setup: async () => {} })), /mcpOAuth is required for via: "mcp"/)
    assert.throws(() => buildLazyStubSource(badSpec), /mcpOAuth is required for via: "mcp"/)

    const expected: readonly (readonly ["none" | "redirect" | "client", Record<string, string>])[] = [
      ["none", {}],
      ["redirect", { redirect_uri: "https://app.example/connected" }],
      ["client", { redirect_uri: "https://app.example/connected", client_id: "https://app.example/oauth/client.json" }],
    ]

    for (const [mode, wantOAuth] of expected) {
      const spec = { ...baseSpec, mcpOAuth: mode }

      // 1. Library helper: createLazyEntry
      const fakeLib = fakeLazyContext({ options: computerOptions })
      const entry = createLazyEntry(spec, async () => ({ id: "demo", setup: async () => () => {} }))
      const stopLib = await entry.setup(fakeLib.ctx)
      assert.deepEqual(fakeLib.mcpSet.get("demo")?.["oauth"], wantOAuth, `createLazyEntry mcpOAuth=${mode}`)
      assert.equal(fakeLib.mcpSet.get("demo")?.["disabled"], true)
      if (typeof stopLib === "function") await stopLib()

      // 2. Generated zero-import entry: buildLazyStubSource
      const dir = await mkdtemp(join(tmpdir(), `pc-lazy-oauth-${mode}-`))
      try {
        await writeFile(join(dir, "index.js"), buildLazyStubSource(spec), "utf8")
        await writeFile(join(dir, "plugin.js"), `export default { id: "demo", async setup() { return () => {}; } };\n`, "utf8")
        const mod = (await import(pathToFileURL(join(dir, "index.js")).href)) as { default: { setup(ctx: unknown): Promise<() => Promise<void>> } }
        const fakeStub = fakeLazyContext({ options: computerOptions })
        const stopStub = await mod.default.setup(fakeStub.ctx)
        assert.deepEqual(fakeStub.mcpSet.get("demo")?.["oauth"], wantOAuth, `buildLazyStubSource mcpOAuth=${mode}`)
        assert.equal(fakeStub.mcpSet.get("demo")?.["disabled"], true)
        await stopStub()
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    }
  })

  test("asleep vs awake parity (mcpOAuth vs openCodeOAuthConfig, integration authorize forwarding) and tsc check on emitted stub", async () => {
    const redirectUri = "https://app.example/connected"
    const clientId = "https://app.example/oauth/client.json"
    const computerOptions = { oauth: { redirectUri, clientId } }

    // Compare sleeping MCP registration field-by-field against awake openCodeOAuthConfig output.
    const parityCases: readonly (readonly ["redirect" | "client", Record<string, string>])[] = [
      ["redirect", openCodeOAuthConfig({ redirectUri }) as unknown as Record<string, string>],
      ["client", openCodeOAuthConfig({ redirectUri, clientId }) as unknown as Record<string, string>],
    ]
    for (const [mode, awakeOAuth] of parityCases) {
      const fake = fakeLazyContext({ options: computerOptions })
      const entry = createLazyEntry(
        { name: "p", title: "P", version: "0.0.0-beta.6", hostRange: ">=2.5.1 <3.0.0", testedHosts: ["2.6.7"], via: "mcp", mcpOAuth: mode, mcpUrl: "https://mcp.p.invalid/mcp" },
        async () => ({ id: "p", setup: async () => {} }),
      )
      const stop = await entry.setup(fake.ctx)
      assert.deepEqual(fake.mcpSet.get("p")?.["oauth"], awakeOAuth, `parity mismatch for mcpOAuth=${mode}`)
      if (typeof stop === "function") await stop()
    }

    // Emitted via:integration stub forwards authorize(answer) and passes real OpenCode 2.6.7 method shape.
    const dir = await mkdtemp(join(tmpdir(), "pc-lazy-stub-tsc-"))
    try {
      const integSrc = buildLazyStubSource({
        name: "notes",
        title: "Notes",
        version: "0.0.0-beta.6",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "integration",
        integrationMethods: [{ id: "oauth", type: "oauth", label: "Sign in with Notes" }],
      })
      await writeFile(join(dir, "index.js"), integSrc, "utf8")
      await writeFile(
        join(dir, "plugin.js"),
        `export default {
  id: "notes",
  async setup(ctx) {
    await ctx.integration.transform((ed) => {
      ed.method.update({
        integrationID: "notes",
        method: { id: "oauth", type: "oauth", label: "Sign in with Notes" },
        async authorize(answer) {
          return { url: "https://auth.notes.invalid", instructions: "ok:" + JSON.stringify(answer), mode: "auto", callback: Promise.resolve({ type: "oauth" }) };
        },
      });
    });
    return () => {};
  },
};\n`,
        "utf8",
      )
      const mod = (await import(pathToFileURL(join(dir, "index.js")).href)) as { default: { setup(ctx: unknown): Promise<() => Promise<void>> } }
      const fake = fakeLazyContext()
      const stop = await mod.default.setup(fake.ctx)
      assert.deepEqual(fake.integMethods[0]!["method"], { id: "oauth", type: "oauth", label: "Sign in with Notes" })
      const auth = fake.integMethods[0]!["authorize"] as (answer: unknown) => Promise<{ url: string; instructions: string; mode: string; callback: Promise<unknown> }>
      const out = await auth({ region: "eu" })
      assert.equal(out.mode, "auto")
      assert.equal(out.url, "https://auth.notes.invalid")
      assert.equal(out.instructions, 'ok:{"region":"eu"}')
      assert.equal(typeof out.callback.then, "function")
      await stop()

      // Typecheck the actual emitted JS stub itself under tsc --checkJs (no synthetic index.d.ts shim).
      const tscBin = join(process.cwd(), "node_modules", ".bin", "tsc")
      if (existsSync(tscBin)) {
        const tsconfig = {
          compilerOptions: {
            noEmit: true,
            allowJs: true,
            checkJs: true,
            strict: false,
            noImplicitThis: true,
            module: "NodeNext",
            moduleResolution: "NodeNext",
            target: "ES2023",
            skipLibCheck: true,
          },
          files: [join(dir, "index.js")],
        }
        await writeFile(join(dir, "tsconfig.json"), JSON.stringify(tsconfig), "utf8")
        execFileSync(tscBin, ["-p", join(dir, "tsconfig.json")], { stdio: "pipe" })
      }
      // Also verify emitted JS itself parses cleanly under Node --check.
      execFileSync(process.execPath, ["--check", join(dir, "index.js")], { stdio: "pipe" })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("mcpOAuthConfig carries the full oauth block (scope, auth_server_metadata_url, callback_port, false) and rejects unknown fields and client_secret", async () => {
    const scope = "read:me read:account offline_access read:jira:agent-interface"
    const dir = await mkdtemp(join(tmpdir(), "plugin-contract-oauth-cfg-"))
    try {
      const spec: LazyPluginSpec = {
        name: "jira",
        title: "Jira",
        version: "0.0.0-beta.7",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpUrl: "https://mcp.atlassian.com/v1/mcp",
        mcpOAuth: "client",
        mcpOAuthConfig: {
          scope,
          auth_server_metadata_url: "https://auth.atlassian.com/.well-known/oauth-authorization-server",
          callback_port: 3456,
        },
      }
      const awakePlugin = {
        id: "jira",
        async setup(raw: unknown) {
          const ctx = raw as LazyEntryContext
          const rawOauth = ctx.options?.["oauth"] as { redirectUri?: string; clientId?: string } | undefined
          await ctx.mcp!.transform((rawEd) => {
            const ed = rawEd as { set(name: string, cfg: Record<string, unknown>): void }
            ed.set("jira", {
              type: "remote",
              url: "https://mcp.atlassian.com/v1/mcp",
              oauth: {
                ...(rawOauth?.redirectUri ? { redirect_uri: rawOauth.redirectUri } : {}),
                ...(rawOauth?.clientId ? { client_id: rawOauth.clientId } : {}),
                scope,
                auth_server_metadata_url: "https://auth.atlassian.com/.well-known/oauth-authorization-server",
                callback_port: 3456,
              },
            })
          })
        },
      }
      const libEntry = createLazyEntry(spec, async () => awakePlugin)
      await writeFile(join(dir, "index.js"), buildLazyStubSource(spec), "utf8")
      const stubMod = await import(pathToFileURL(join(dir, "index.js")).href)

      const withOauth = {
        oauth: {
          redirectUri: "https://app.example.test/connected",
          clientId: "https://app.example.test/oauth/client.json",
        },
      }
      // Parity passes with options.oauth AND without options.oauth (ordinary OpenCode still gets pinned scope!).
      await assertLazySignInParity({ asleepEntry: libEntry, awakeEntry: awakePlugin, options: withOauth, label: "lib+oauth" })
      await assertLazySignInParity({ asleepEntry: stubMod.default, awakeEntry: awakePlugin, options: withOauth, label: "stub+oauth" })
      await assertLazySignInParity({ asleepEntry: libEntry, awakeEntry: awakePlugin, options: undefined, label: "lib+no-oauth" })
      await assertLazySignInParity({ asleepEntry: stubMod.default, awakeEntry: awakePlugin, options: undefined, label: "stub+no-oauth" })

      // mcpOAuthConfig: false emits oauth: false.
      const disabledSpec: LazyPluginSpec = {
        name: "internal",
        title: "Internal",
        version: "0.0.0-beta.7",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "mcp",
        mcpUrl: "https://internal.example.test/mcp",
        mcpOAuth: "none",
        mcpOAuthConfig: false,
      }
      const disabledAwake = {
        id: "internal",
        async setup(raw: unknown) {
          const ctx = raw as LazyEntryContext
          await ctx.mcp!.transform((rawEd) => {
            (rawEd as { set(name: string, cfg: Record<string, unknown>): void }).set("internal", {
              type: "remote",
              url: "https://internal.example.test/mcp",
              oauth: false,
            })
          })
        },
      }
      await assertLazySignInParity({ asleepEntry: createLazyEntry(disabledSpec, async () => disabledAwake), awakeEntry: disabledAwake, label: "oauth:false" })
      await writeFile(join(dir, "disabled.js"), buildLazyStubSource(disabledSpec), "utf8")
      const disabledStub = await import(pathToFileURL(join(dir, "disabled.js")).href)
      await assertLazySignInParity({ asleepEntry: disabledStub.default, awakeEntry: disabledAwake, label: "stub-oauth:false" })

      // Unknown field on LazyPluginSpec throws naming the field.
      assert.throws(
        () => buildLazyStubSource({ ...spec, mcpProtocol: "2026-07-28" } as unknown as LazyPluginSpec),
        /unsupported field "mcpProtocol"/,
      )
      assert.throws(
        () => createLazyEntry({ ...spec, futureFlag: true } as unknown as LazyPluginSpec, async () => awakePlugin),
        /unsupported field "futureFlag"/,
      )
      // Unknown field on mcpOAuthConfig throws naming the field.
      assert.throws(
        () =>
          buildLazyStubSource({
            ...spec,
            mcpOAuthConfig: { scope, resource: "https://api.example.test" },
          } as unknown as LazyPluginSpec),
        /unsupported field "resource"/,
      )
      assert.throws(
        () =>
          createLazyEntry(
            { ...spec, mcpOAuthConfig: { scope, audience: "https://api.example.test" } } as unknown as LazyPluginSpec,
            async () => awakePlugin,
          ),
        /unsupported field "audience"/,
      )
      // client_secret is explicitly forbidden.
      assert.throws(
        () =>
          buildLazyStubSource({
            ...spec,
            mcpOAuthConfig: { client_secret: "nope" },
          } as unknown as LazyPluginSpec),
        /client_secret/,
      )
      // mcpOAuthConfig: false requires mcpOAuth: "none".
      assert.throws(
        () => buildLazyStubSource({ ...disabledSpec, mcpOAuth: "redirect" }),
        /requires mcpOAuth: "none"/,
      )
      // Invalid callback_port and whitespace scope rejected.
      assert.throws(
        () => buildLazyStubSource({ ...spec, mcpOAuthConfig: { callback_port: 70000 } }),
        /callback_port/,
      )
      assert.throws(
        () => buildLazyStubSource({ ...spec, mcpOAuthConfig: { scope: " read write " } }),
        /leading or trailing whitespace/,
      )

      // diffLazySignIn catches missing scope, mismatched auth_server_metadata_url, and missing disabled:true.
      const driftedAwake = {
        id: "jira",
        async setup(raw: unknown) {
          const ctx = raw as LazyEntryContext
          await ctx.mcp!.transform((rawEd) => {
            (rawEd as { set(name: string, cfg: Record<string, unknown>): void }).set("jira", {
              type: "remote",
              url: "https://mcp.atlassian.com/v1/mcp",
              oauth: {
                redirect_uri: withOauth.oauth.redirectUri,
                client_id: withOauth.oauth.clientId,
                scope: "read:me delete:everything",
                auth_server_metadata_url: "https://other.example.test/meta",
              },
            })
          })
        },
      }
      const diffs = await diffLazySignIn({ asleepEntry: libEntry, awakeEntry: driftedAwake, options: withOauth })
      assert.ok(diffs.some((d) => d.includes("oauth.scope")), `expected oauth.scope diff, got: ${diffs.join("; ")}`)
      assert.ok(
        diffs.some((d) => d.includes("oauth.auth_server_metadata_url")),
        `expected oauth.auth_server_metadata_url diff, got: ${diffs.join("; ")}`,
      )
      assert.ok(diffs.some((d) => d.includes("oauth.callback_port")), `expected oauth.callback_port diff, got: ${diffs.join("; ")}`)
      await assert.rejects(
        () => assertLazySignInParity({ asleepEntry: libEntry, awakeEntry: driftedAwake, options: withOauth, label: "jira" }),
        /jira: sleeping sign-in differs from awake registration:/,
      )

      // Dormant awake entry (disableMcpConfig -> disabled: true) passes by default and fails with expectAwakeEnabled: true.
      const dormantAwake = {
        id: "jira",
        async setup(raw: unknown) {
          const ctx = raw as LazyEntryContext
          await ctx.mcp!.transform((rawEd) => {
            (rawEd as { set(name: string, cfg: Record<string, unknown>): void }).set(
              "jira",
              disableMcpConfig({
                type: "remote",
                url: "https://mcp.atlassian.com/v1/mcp",
                oauth: {
                  redirect_uri: withOauth.oauth.redirectUri,
                  client_id: withOauth.oauth.clientId,
                  scope,
                  auth_server_metadata_url: "https://auth.atlassian.com/.well-known/oauth-authorization-server",
                  callback_port: 3456,
                },
              }),
            )
          })
        },
      }
      await assertLazySignInParity({ asleepEntry: libEntry, awakeEntry: dormantAwake, options: withOauth, label: "dormant-ok" })
      await assert.rejects(
        () =>
          assertLazySignInParity({
            asleepEntry: libEntry,
            awakeEntry: dormantAwake,
            options: withOauth,
            expectAwakeEnabled: true,
            label: "dormant-strict",
          }),
        /disabled.*awake=true/,
      )

      // Non-plain objects rejected in mcpOAuthConfig.
      assert.throws(
        () => buildLazyStubSource({ ...spec, mcpOAuthConfig: new Date() as unknown as LazyPluginSpec["mcpOAuthConfig"] }),
        /plain object/,
      )

      // Extra setup() arguments (such as hostRegister in conformance tests) are forwarded by both entry forms.
      const seenExtra: unknown[] = []
      const extraAwake = {
        id: "jira",
        async setup(_raw: unknown, second?: unknown) {
          seenExtra.push(second)
        },
      }
      const marker = { kind: "host-register" }
      const extraDir = await mkdtemp(join(tmpdir(), "plugin-contract-extra-arg-"))
      try {
        await writeFile(join(extraDir, "plugin.js"), "export default { id: 'jira', async setup(_ctx, extra) { globalThis.__pcExtraArg = extra; } };\n", "utf8")
        await writeFile(join(extraDir, "index.js"), buildLazyStubSource({ ...spec, pluginEntry: "./plugin.js" }), "utf8")
        const stubEntry = (await import(pathToFileURL(join(extraDir, "index.js")).href)).default
        const awakeCtx = {
          options: undefined,
          integration: {
            list: async () => ({ data: [{ id: "int_1", name: "jira" }] }),
            connection: { active: async () => ({ id: "int_1" }) },
          },
          mcp: { transform: async () => ({ dispose() {} }), reload: async () => {} },
        }
        const stopLib = await createLazyEntry(spec, async () => extraAwake).setup(awakeCtx, marker)
        if (typeof stopLib === "function") await stopLib()
        assert.equal(seenExtra[0], marker)
        const stopStub = await stubEntry.setup(awakeCtx, marker)
        if (typeof stopStub === "function") await stopStub()
        assert.equal((globalThis as Record<string, unknown>)["__pcExtraArg"], marker)
        delete (globalThis as Record<string, unknown>)["__pcExtraArg"]
      } finally {
        await rm(extraDir, { recursive: true, force: true })
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("activeAliases keeps default alongside dynamic accounts when options.accounts is empty or omitted", async () => {
    const spec: LazyPluginSpec = {
      name: "granola",
      title: "Granola",
      version: "0.0.0-beta.9",
      hostRange: ">=2.6.0 <3",
      testedHosts: ["2.6.7"],
      via: "mcp",
      mcpUrl: "https://mcp.granola.invalid/mcp",
      mcpOAuth: "client",
      dynamicStorageKey: "accounts.dynamic.v1",
    }
    const dir = await mkdtemp(join(tmpdir(), "plugin-contract-lazy-default-dyn-"))
    try {
      await writeFile(join(dir, "plugin.js"), "export default { id: 'granola', async setup() { globalThis.__pcDefaultDynWoke = (globalThis.__pcDefaultDynWoke || 0) + 1; } };\n", "utf8")
      await writeFile(join(dir, "index.js"), buildLazyStubSource({ ...spec, pluginEntry: "./plugin.js" }), "utf8")
      const stubEntry = (await import(pathToFileURL(join(dir, "index.js")).href)).default
      let libWoke = 0
      const makeCtx = () => {
        const activeCalls: string[] = []
        return {
          activeCalls,
          ctx: {
            options: {},
            storage: {
              get: async (key: string) => (key === "accounts.dynamic.v1" ? [{ alias: "work", addedAt: "2026-12-28T00:00:00Z" }] : undefined),
            },
            integration: {
              list: async () => ({
                data: [
                  { id: "int_default", name: "granola" },
                  { id: "int_work", name: "granola-work" },
                ],
              }),
              connection: {
                active: async (id: string) => {
                  activeCalls.push(id)
                  // Only `default` is connected; `work` is signed out.
                  return id === "int_default" ? { id } : undefined
                },
              },
            },
            mcp: { transform: async () => ({ dispose() {} }), reload: async () => {} },
          },
        }
      }

      const libRun = makeCtx()
      const stopLib = await createLazyEntry(spec, async () => ({ id: "granola", async setup() { libWoke++ } })).setup(libRun.ctx)
      if (typeof stopLib === "function") await stopLib()
      assert.equal(libWoke, 1, "createLazyEntry must wake when default is connected even with dynamic account work signed out")
      assert.ok(libRun.activeCalls.includes("int_default"), "createLazyEntry must check default integration")

      delete (globalThis as Record<string, unknown>)["__pcDefaultDynWoke"]
      const stubRun = makeCtx()
      const stopStub = await stubEntry.setup(stubRun.ctx)
      if (typeof stopStub === "function") await stopStub()
      assert.equal((globalThis as Record<string, unknown>)["__pcDefaultDynWoke"], 1, "buildLazyStubSource must wake when default is connected even with dynamic account work signed out")
      assert.ok(stubRun.activeCalls.includes("int_default"), "buildLazyStubSource must check default integration")
      delete (globalThis as Record<string, unknown>)["__pcDefaultDynWoke"]
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("installStubs preserves pre-existing MCP server entries returned by editor.get", async () => {
    const spec: LazyPluginSpec = {
      name: "notion",
      title: "Notion",
      version: "0.0.0-beta.9",
      hostRange: ">=2.6.0 <3",
      testedHosts: ["2.6.7"],
      via: "mcp",
      mcpUrl: "https://mcp.notion.invalid/mcp",
      mcpOAuth: "client",
    }
    const adopted = { type: "remote", url: "https://adopted.notion.invalid/mcp", oauth: false, headers: { Authorization: "Bearer custom" } }
    const makeCtx = () => {
      const servers = new Map<string, Record<string, unknown>>([["notion", { ...adopted }]])
      return {
        servers,
        ctx: {
          options: { accounts: { default: {}, work: {} } },
          integration: { list: async () => ({ data: [] }), connection: { active: async () => undefined } },
          mcp: {
            async transform(cb: (editor: { get(n: string): unknown; set(n: string, v: Record<string, unknown>): void }) => void) {
              cb({
                get: (n) => servers.get(n),
                set: (n, v) => {
                  servers.set(n, v)
                },
              })
              return { dispose() {} }
            },
            reload: async () => {},
          },
        },
      }
    }
    const dir = await mkdtemp(join(tmpdir(), "plugin-contract-lazy-preserve-"))
    try {
      await writeFile(join(dir, "plugin.js"), "export default { id: 'notion', async setup() {} };\n", "utf8")
      await writeFile(join(dir, "index.js"), buildLazyStubSource({ ...spec, pluginEntry: "./plugin.js" }), "utf8")
      const stubEntry = (await import(pathToFileURL(join(dir, "index.js")).href)).default

      const libRun = makeCtx()
      const stopLib = await createLazyEntry(spec, async () => ({ id: "notion", async setup() {} })).setup(libRun.ctx)
      if (typeof stopLib === "function") await stopLib()
      assert.deepEqual(libRun.servers.get("notion"), adopted)
      assert.equal(libRun.servers.get("notion-work")?.["disabled"], true)

      const stubRun = makeCtx()
      const stopStub = await stubEntry.setup(stubRun.ctx)
      if (typeof stopStub === "function") await stopStub()
      assert.deepEqual(stubRun.servers.get("notion"), adopted)
      assert.equal(stubRun.servers.get("notion-work")?.["disabled"], true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("timeout validation, forwarding, cloning, and parity check (createLazyEntry & buildLazyStubSource)", async () => {
    const base: LazyPluginSpec = {
      name: "search",
      title: "Search",
      version: "0.0.0-beta.9",
      hostRange: ">=2.6.0 <3",
      testedHosts: ["2.6.7"],
      via: "mcp",
      mcpUrl: "https://mcp.search.invalid/mcp",
      mcpOAuth: "client",
      timeout: { startup: 30_000, catalog: 60_000, execution: 900_000 },
    }

    const badTimeouts: unknown[] = [
      null,
      [],
      new Date(),
      123,
      { retry: 3 },
      { execution: 0 },
      { execution: -1 },
      { execution: 1.5 },
      { execution: Number.NaN },
      { execution: Number.POSITIVE_INFINITY },
      { execution: Number.MAX_SAFE_INTEGER + 1 },
      { execution: "900000" },
      JSON.parse('{"__proto__": 1}'),
    ]
    for (const bad of badTimeouts) {
      assert.throws(() => createLazyEntry({ ...base, timeout: bad as LazyPluginSpec["timeout"] }, async () => ({ setup() {} })), /timeout/)
      assert.throws(() => buildLazyStubSource({ ...base, timeout: bad as LazyPluginSpec["timeout"] }), /timeout/)
    }
    assert.throws(
      () => createLazyEntry({ name: "x", title: "X", version: "0.0.0-beta.9", hostRange: ">=2.6.0 <3", testedHosts: ["2.6.7"], via: "integration", timeout: { execution: 1000 } }, async () => ({ setup() {} })),
      /only valid for via: "mcp"/,
    )
    assert.throws(
      () => buildLazyStubSource({ name: "x", title: "X", version: "0.0.0-beta.9", hostRange: ">=2.6.0 <3", testedHosts: ["2.6.7"], via: "integration", timeout: { execution: 1000 } }),
      /only valid for via: "mcp"/,
    )

    const dir = await mkdtemp(join(tmpdir(), "pc-lazy-timeout-"))
    try {
      await writeFile(join(dir, "plugin.js"), "export default { id: 'search', async setup() {} };\n", "utf8")
      await writeFile(join(dir, "index.js"), buildLazyStubSource({ ...base, pluginEntry: "./plugin.js" }), "utf8")
      const stubEntry = (await import(pathToFileURL(join(dir, "index.js")).href)).default
      const libEntry = createLazyEntry(base, async () => ({ id: "search", async setup() {} }))

      for (const [label, entry] of [["lib", libEntry], ["stub", stubEntry]] as const) {
        const fake = fakeLazyContext({ options: { accounts: { default: {}, work: {} } } })
        const stop = await entry.setup(fake.ctx)
        const defCfg = fake.mcpSet.get("search")
        const workCfg = fake.mcpSet.get("search-work")
        assert.deepEqual(defCfg?.["timeout"], { startup: 30_000, catalog: 60_000, execution: 900_000 }, `${label} default timeout`)
        assert.deepEqual(workCfg?.["timeout"], { startup: 30_000, catalog: 60_000, execution: 900_000 }, `${label} work timeout`)
        assert.notEqual(defCfg?.["timeout"], base.timeout, `${label} timeout must be cloned`)
        assert.notEqual(defCfg?.["timeout"], workCfg?.["timeout"], `${label} timeout must be cloned per alias`)
        if (typeof stop === "function") await stop()
      }

      // Empty timeout object omits cfg.timeout in both forms.
      const emptySpec: LazyPluginSpec = { ...base, timeout: {} }
      const emptyFake = fakeLazyContext()
      const emptyStop = await createLazyEntry(emptySpec, async () => ({ setup() {} })).setup(emptyFake.ctx)
      assert.equal(emptyFake.mcpSet.get("search")?.["timeout"], undefined)
      if (typeof emptyStop === "function") await emptyStop()

      // diffLazySignIn catches timeout drift.
      const driftedAwake = {
        id: "search",
        async setup(raw: unknown) {
          await (raw as LazyEntryContext).mcp!.transform((ed) => {
            ;(ed as { set(n: string, c: Record<string, unknown>): void }).set("search", {
              type: "remote",
              url: "https://mcp.search.invalid/mcp",
              oauth: {},
              timeout: { startup: 30_000, catalog: 60_000, execution: 120_000 },
            })
          })
        },
      }
      const diffs = await diffLazySignIn({ asleepEntry: libEntry, awakeEntry: driftedAwake, options: {} })
      assert.ok(diffs.some((d) => d.includes("timeout.execution")), `expected timeout.execution diff, got: ${diffs.join("; ")}`)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("OAuth parity: per-alias override, legacy callbackPort, loopback http, clientId-only, mcpOAuthEnv, secret rejection, and static override", async () => {
    const baseSpec: LazyPluginSpec = {
      name: "docs",
      title: "Docs",
      version: "0.0.0-beta.9",
      hostRange: ">=2.6.0 <3",
      testedHosts: ["2.6.7"],
      via: "mcp",
      mcpUrl: "https://mcp.docs.invalid/mcp",
      mcpOAuth: "client",
      mcpOAuthConfig: { scope: "default" },
      mcpOAuthEnv: {
        redirectUri: "PC_TEST_OAUTH_REDIRECT_URI",
        callbackPort: "PC_TEST_OAUTH_CALLBACK_PORT",
      },
    }

    // Validate mcpOAuthEnv strictly in both forms.
    for (const badEnv of ["lowercase", "HAS-DASH", "1STARTS_DIGIT", "", "HAS SPACE"]) {
      assert.throws(() => createLazyEntry({ ...baseSpec, mcpOAuthEnv: { redirectUri: badEnv } }, async () => ({ setup() {} })), /mcpOAuthEnv\.redirectUri/)
      assert.throws(() => buildLazyStubSource({ ...baseSpec, mcpOAuthEnv: { redirectUri: badEnv } }), /mcpOAuthEnv\.redirectUri/)
    }
    assert.throws(() => buildLazyStubSource({ ...baseSpec, mcpOAuthEnv: { clientId: "PC_TEST_CID" } as unknown as LazyPluginSpec["mcpOAuthEnv"] }), /unsupported field "clientId"/)
    assert.throws(
      () => createLazyEntry({ name: "x", title: "X", version: "0.0.0-beta.9", hostRange: ">=2.6.0 <3", testedHosts: ["2.6.7"], via: "integration", mcpOAuthEnv: { redirectUri: "PC_TEST_R" } }, async () => ({ setup() {} })),
      /only valid for via: "mcp"/,
    )

    const dir = await mkdtemp(join(tmpdir(), "pc-lazy-oauth-b9-"))
    const savedRedirect = process.env["PC_TEST_OAUTH_REDIRECT_URI"]
    const savedPort = process.env["PC_TEST_OAUTH_CALLBACK_PORT"]
    try {
      await writeFile(join(dir, "plugin.js"), "export default { id: 'docs', async setup() {} };\n", "utf8")
      await writeFile(join(dir, "index.js"), buildLazyStubSource({ ...baseSpec, pluginEntry: "./plugin.js" }), "utf8")
      const stubEntry = (await import(pathToFileURL(join(dir, "index.js")).href)).default
      const libEntry = createLazyEntry(baseSpec, async () => ({ id: "docs", async setup() {} }))

      const runBoth = async (spec: LazyPluginSpec, options: Record<string, unknown> | undefined, storedDynamic?: unknown) => {
        const fakeOpts = {
          ...(options !== undefined ? { options } : {}),
          ...(storedDynamic !== undefined ? { storedDynamic } : {}),
        }
        const libFake = fakeLazyContext(fakeOpts)
        const libStop = await createLazyEntry(spec, async () => ({ id: spec.name, async setup() {} })).setup(libFake.ctx)
        const libSnap = new Map(libFake.mcpSet)
        if (typeof libStop === "function") await libStop()

        let activeStub = stubEntry
        if (spec !== baseSpec) {
          const fname = `stub-${Math.random().toString(36).slice(2)}.js`
          await writeFile(join(dir, fname), buildLazyStubSource({ ...spec, pluginEntry: "./plugin.js" }), "utf8")
          activeStub = (await import(pathToFileURL(join(dir, fname)).href)).default
        }
        const stubFake = fakeLazyContext(fakeOpts)
        const stubStop = await activeStub.setup(stubFake.ctx)
        const stubSnap = new Map(stubFake.mcpSet)
        if (typeof stubStop === "function") await stubStop()
        return { lib: libSnap, stub: stubSnap }
      }

      // 1. Per-alias override + legacy callbackPort + loopback http + field merge + env fallback.
      process.env["PC_TEST_OAUTH_REDIRECT_URI"] = "http://[::1]:4321/cb"
      process.env["PC_TEST_OAUTH_CALLBACK_PORT"] = "4321"
      const merged = await runBoth(baseSpec, {
        oauth: {
          redirectUri: "https://app.example/connected",
          clientId: "https://app.example/client.json",
          callbackPort: 3000,
        },
        accounts: {
          default: {},
          work: { oauth: { redirectUri: "http://127.0.0.1:4100/callback", callbackPort: 4100 } },
          home: { oauth: { redirectUri: "http://localhost:4200/callback" } },
        },
      })
      for (const [label, set] of [["lib", merged.lib], ["stub", merged.stub]] as const) {
        assert.deepEqual(set.get("docs")?.["oauth"], {
          redirect_uri: "https://app.example/connected",
          client_id: "https://app.example/client.json",
          callback_port: 3000,
          scope: "default",
        }, `${label} default`)
        assert.deepEqual(set.get("docs-work")?.["oauth"], {
          redirect_uri: "http://127.0.0.1:4100/callback",
          client_id: "https://app.example/client.json",
          callback_port: 4100,
          scope: "default",
        }, `${label} work`)
        assert.deepEqual(set.get("docs-home")?.["oauth"], {
          redirect_uri: "http://localhost:4200/callback",
          client_id: "https://app.example/client.json",
          callback_port: 3000,
          scope: "default",
        }, `${label} home`)
      }

      // 2. Env fallback when options.oauth is absent (including IPv6 loopback http://[::1]).
      const envOnly = await runBoth(baseSpec, {})
      for (const [label, set] of [["lib", envOnly.lib], ["stub", envOnly.stub]] as const) {
        assert.deepEqual(set.get("docs")?.["oauth"], {
          redirect_uri: "http://[::1]:4321/cb",
          callback_port: 4321,
          scope: "default",
        }, `${label} env fallback`)
      }

      // 3. Invalid env redirect URI & port ignored.
      for (const badUri of ["http://evil.example/cb", "http://localhost.evil.example/cb", "http://127.0.0.2/cb", "http://user:pass@localhost:3000/cb", "http://localhost:3000/cb?x=1", "http://localhost:3000/cb#frag"]) {
        process.env["PC_TEST_OAUTH_REDIRECT_URI"] = badUri
        process.env["PC_TEST_OAUTH_CALLBACK_PORT"] = "70000"
        const res = await runBoth(baseSpec, {})
        for (const [label, set] of [["lib", res.lib], ["stub", res.stub]] as const) {
          assert.deepEqual(set.get("docs")?.["oauth"], { scope: "default" }, `${label} must reject ${badUri} and port 70000`)
        }
      }

      // 4. Invalid explicit options redirectUri/callbackPort do NOT fall through to valid env vars.
      process.env["PC_TEST_OAUTH_REDIRECT_URI"] = "https://good.example/cb"
      process.env["PC_TEST_OAUTH_CALLBACK_PORT"] = "3456"
      const badExplicit = await runBoth(baseSpec, {
        oauth: { redirectUri: "http://evil.example/cb", callbackPort: 0 },
      })
      for (const [label, set] of [["lib", badExplicit.lib], ["stub", badExplicit.stub]] as const) {
        assert.deepEqual(set.get("docs")?.["oauth"], { scope: "default" }, `${label} invalid explicit values must not fall through to env`)
      }

      // 5. clientId alone works with mcpOAuth: "client" when redirectUri and env are absent.
      delete process.env["PC_TEST_OAUTH_REDIRECT_URI"]
      delete process.env["PC_TEST_OAUTH_CALLBACK_PORT"]
      const cidOnly = await runBoth(baseSpec, {
        oauth: { clientId: "https://app.example/client.json" },
      })
      for (const [label, set] of [["lib", cidOnly.lib], ["stub", cidOnly.stub]] as const) {
        assert.deepEqual(set.get("docs")?.["oauth"], {
          client_id: "https://app.example/client.json",
          scope: "default",
        }, `${label} clientId-only`)
      }

      // 6. Static mcpOAuthConfig overrides runtime options and env vars (pinned scope / redirect_uri / callback_port).
      process.env["PC_TEST_OAUTH_REDIRECT_URI"] = "http://localhost:9999/env"
      process.env["PC_TEST_OAUTH_CALLBACK_PORT"] = "9999"
      const pinnedSpec: LazyPluginSpec = {
        ...baseSpec,
        mcpOAuthConfig: {
          scope: "default",
          redirect_uri: "https://pinned.example/cb",
          callback_port: 1234,
        },
      }
      const pinned = await runBoth(pinnedSpec, {
        oauth: {
          redirectUri: "https://override.example/cb",
          callbackPort: 5678,
          clientId: "https://app.example/client.json",
        },
      })
      for (const [label, set] of [["lib", pinned.lib], ["stub", pinned.stub]] as const) {
        assert.deepEqual(set.get("docs")?.["oauth"], {
          client_id: "https://app.example/client.json",
          scope: "default",
          redirect_uri: "https://pinned.example/cb",
          callback_port: 1234,
        }, `${label} static config must win`)
      }

      // 7. clientSecret and client_secret throw in top-level and per-alias options (including dynamic alias & mcpOAuthConfig: false).
      const secretCases: readonly [string, Record<string, unknown>, unknown?][] = [
        ["top clientSecret", { oauth: { clientSecret: "s" } }],
        ["top client_secret", { oauth: { client_secret: "s" } }],
        ["alias clientSecret", { accounts: { work: { oauth: { clientSecret: "s" } } } }],
        ["alias client_secret", { accounts: { work: { oauth: { client_secret: "s" } } } }],
        ["dynamic alias client_secret", { accounts: { dyn: { oauth: { client_secret: "s" } } } }, [{ alias: "dyn", addedAt: "2026-12-28T00:00:00Z" }]],
      ]
      for (const [label, opts, stored] of secretCases) {
        const expectedRe = label.includes("client_secret") ? /client_secret/ : /clientSecret/
        await assert.rejects(async () => await libEntry.setup(fakeLazyContext({ options: opts, storedDynamic: stored }).ctx), expectedRe, `lib ${label}`)
        await assert.rejects(async () => await stubEntry.setup(fakeLazyContext({ options: opts, storedDynamic: stored }).ctx), expectedRe, `stub ${label}`)
      }
      const noOAuthSpec: LazyPluginSpec = { ...baseSpec, mcpOAuth: "none", mcpOAuthConfig: false, mcpOAuthEnv: undefined }
      await assert.rejects(
        async () => await createLazyEntry(noOAuthSpec, async () => ({ setup() {} })).setup(fakeLazyContext({ options: { oauth: { clientSecret: "s" } } }).ctx),
        /clientSecret/,
      )
      await writeFile(join(dir, "nooauth.js"), buildLazyStubSource({ ...noOAuthSpec, pluginEntry: "./plugin.js" }), "utf8")
      const noOAuthStub = (await import(pathToFileURL(join(dir, "nooauth.js")).href)).default
      await assert.rejects(
        () => noOAuthStub.setup(fakeLazyContext({ options: { oauth: { client_secret: "s" } } }).ctx),
        /client_secret/,
      )
    } finally {
      if (savedRedirect === undefined) delete process.env["PC_TEST_OAUTH_REDIRECT_URI"]
      else process.env["PC_TEST_OAUTH_REDIRECT_URI"] = savedRedirect
      if (savedPort === undefined) delete process.env["PC_TEST_OAUTH_CALLBACK_PORT"]
      else process.env["PC_TEST_OAUTH_CALLBACK_PORT"] = savedPort
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("websearchDefault validates, sets only when unset, preserves false/existing, disposes on wake, and checks parity", async () => {
    const baseSpec: LazyPluginSpec = {
      name: "search",
      title: "Search",
      version: "0.0.0-beta.9",
      hostRange: ">=2.6.0 <3",
      testedHosts: ["2.6.7"],
      via: "mcp",
      mcpUrl: "https://mcp.search.invalid/mcp",
      mcpOAuth: "client",
      websearchDefault: "search",
    }

    for (const bad of ["", "Upper", "1num", "bad_name", "a".repeat(65)]) {
      assert.throws(() => createLazyEntry({ ...baseSpec, websearchDefault: bad }, async () => ({ setup() {} })), /websearchDefault/)
      assert.throws(() => buildLazyStubSource({ ...baseSpec, websearchDefault: bad }), /websearchDefault/)
    }

    const dir = await mkdtemp(join(tmpdir(), "pc-lazy-ws-"))
    try {
      await writeFile(join(dir, "plugin.js"), "export default { id: 'search', async setup() {} };\n", "utf8")
      await writeFile(join(dir, "index.js"), buildLazyStubSource({ ...baseSpec, pluginEntry: "./plugin.js" }), "utf8")
      const stubEntry = (await import(pathToFileURL(join(dir, "index.js")).href)).default
      const libEntry = createLazyEntry(baseSpec, async () => ({ id: "search", async setup() {} }))

      const makeWsCtx = (initial: string | false | undefined) => {
        let current = initial
        let wsDisposed = 0
        const fake = fakeLazyContext()
        const ctx: LazyEntryContext = {
          ...fake.ctx,
          websearch: {
            async transform(cb) {
              cb({
                default: {
                  get: () => current,
                  set: (selection: string | false) => {
                    current = selection
                  },
                },
              })
              return {
                dispose() {
                  wsDisposed += 1
                },
              }
            },
            async reload() {},
          },
        }
        return { fake, ctx, getCurrent: () => current, getDisposed: () => wsDisposed }
      }

      for (const [label, entry] of [["lib", libEntry], ["stub", stubEntry]] as const) {
        // Unset -> sets default, then disposed on wake/stop.
        const unset = makeWsCtx(undefined)
        const stopUnset = await entry.setup(unset.ctx)
        assert.equal(unset.getCurrent(), "search", `${label} sets default when undefined`)
        if (typeof stopUnset === "function") await stopUnset()
        assert.equal(unset.getDisposed(), 1, `${label} disposes websearch handle`)

        // Explicitly disabled (false) -> preserved.
        const disabled = makeWsCtx(false)
        const stopDisabled = await entry.setup(disabled.ctx)
        assert.equal(disabled.getCurrent(), false, `${label} preserves false`)
        if (typeof stopDisabled === "function") await stopDisabled()

        // Existing provider -> preserved.
        const existing = makeWsCtx("other")
        const stopExisting = await entry.setup(existing.ctx)
        assert.equal(existing.getCurrent(), "other", `${label} preserves existing provider`)
        if (typeof stopExisting === "function") await stopExisting()
      }

      // Disposes websearch stub handle on wake via accounts_add.
      const wakeWs = makeWsCtx(undefined)
      const wakeEntry = createLazyEntry(baseSpec, async () => ({
        id: "search",
        async setup(raw) {
          await (raw as LazyEntryContext).rpc!.register({ id: "search", methods: {}, events: {} }, { accounts_add: async () => ({ ok: true }) })
        },
      }))
      const wakeStop = await wakeEntry.setup(wakeWs.ctx)
      assert.equal(wakeWs.getCurrent(), "search")
      await (wakeWs.fake.getRpc()["accounts_add"] as (i: unknown) => Promise<unknown>)({ sessionID: "s1", input: {} })
      assert.equal(wakeWs.getDisposed(), 1, "websearch stub disposed on wake")
      if (typeof wakeStop === "function") await wakeStop()

      // diffLazySignIn catches websearch.default drift.
      const missingWsAwake = {
        id: "search",
        async setup(raw: unknown) {
          await (raw as LazyEntryContext).mcp!.transform((ed) => {
            ;(ed as { set(n: string, c: Record<string, unknown>): void }).set("search", {
              type: "remote",
              url: "https://mcp.search.invalid/mcp",
              oauth: {},
            })
          })
        },
      }
      const wsDiffs = await diffLazySignIn({ asleepEntry: libEntry, awakeEntry: missingWsAwake, options: {} })
      assert.ok(wsDiffs.some((d) => d.includes("websearch.default")), `expected websearch.default diff, got: ${wsDiffs.join("; ")}`)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
