import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { pathToFileURL } from "node:url"
import { DYNAMIC_ACCOUNTS_STORAGE_KEY, disableMcpConfig } from "../src/accounts.ts"
import { buildLazyStubSource, createLazyEntry, type LazyEntryContext } from "../src/lazy.ts"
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
  const listeners: ((ev: unknown) => unknown)[] = []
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
      async subscribe(cb) {
        listeners.push(cb)
        return () => {
          disposed.push("event")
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
    async emit(ev: unknown) {
      for (const fn of listeners) await fn(ev)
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
        oauth: { redirectUri: "https://app.example/connected", clientId: "https://app.example/oauth/client.json", clientSecret: "must-drop" },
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
      client_id: "https://app.example/oauth/client.json",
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

  test("createLazyEntry registers static OAuth methods for via:integration and wakes on authorize()", async () => {
    let loads = 0
    const fake = fakeLazyContext()
    const entry = createLazyEntry(
      {
        name: "gws",
        title: "Google Workspace",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "integration",
      },
      async () => {
        loads += 1
        return { id: "gws", setup: async () => {} }
      },
    )
    await entry.setup(fake.ctx)
    assert.equal(loads, 0)
    assert.equal(fake.integMap.get("gws")?.name, "Google Workspace")
    assert.equal(fake.integMethods.length, 1)
    const authorize = fake.integMethods[0]!["authorize"] as () => Promise<unknown>
    await authorize()
    assert.equal(loads, 1, "authorize() wakes the real integration plugin")
  })

  test("createLazyEntry retries after a transient load() failure before disposing stubs", async () => {
    let attempts = 0
    let setups = 0
    const fake = fakeLazyContext()
    const entry = createLazyEntry(
      {
        name: "gws",
        title: "Google Workspace",
        version: "0.0.0-beta.5",
        hostRange: ">=2.5.1 <3.0.0",
        testedHosts: ["2.6.7"],
        via: "integration",
      },
      async () => {
        attempts += 1
        if (attempts === 1) throw new Error("transient load failure")
        return {
          id: "gws",
          setup: async () => {
            setups += 1
          },
        }
      },
    )
    await entry.setup(fake.ctx)
    const authorize = fake.integMethods[0]!["authorize"] as () => Promise<unknown>
    await assert.rejects(() => authorize(), /transient load failure/)
    await authorize()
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
        mcpUrl: "https://mcp.linear.app/mcp",
      })
      assert.equal(/^\s*import\s/m.test(src), false, "generated stub must have zero static imports")
      assert.ok(Buffer.byteLength(src, "utf8") < 10_000, `generated stub must stay tiny, got ${Buffer.byteLength(src, "utf8")} B`)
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
})
