/**
 * The shared vendor MCP tool guard on the real stock OpenCode 2.6.7 host.
 *
 * These tests use the embedded `@opencode/sdk` 2.6.7 host, its real `permission` service and its real tool executor.
 * The vendor MCP tools are fake tools registered through `ctx.tool.transform`, each calling its own
 * `ctx.permission.assert` exactly as OpenCode's MCP tool layer does (`save: ["*"]`, `metadata: { input }`). No vendor
 * tool, model or network is contacted.
 */
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { Effect } from "effect"
import { Plugin } from "@opencode/plugin"
import type { PermissionEvaluation as HostPermissionEvaluation } from "@opencode/plugin/promise/permission"
import type { OpenCode as OpenCodeSdk } from "@opencode/sdk"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import { createMcpActionAllowance, register, type HandlerTable, type MethodHandler } from "../src/register.ts"
import type { McpPermissionEvaluation } from "../src/register/mcp-guard.ts"
import { manifest } from "./support/manifest.ts"
import { createTestHostRegistrar } from "./support/host-capability.ts"

// Compile-time proof that the guard reads the exact fields `@opencode/plugin` 2.6.7 exposes.
const hostEvaluationIsAccepted = (event: HostPermissionEvaluation): McpPermissionEvaluation => event
void hostEvaluationIsAccepted

const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const
const OK = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false } as const
const OBJECT = { type: "object", additionalProperties: true } as const

const value = (change: (m: any) => void = () => {}): Manifest => {
  const checked = checkManifest(manifest(change))
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
}

const handler = (over: Partial<MethodHandler> = {}): MethodHandler => ({
  description: "A demo method.",
  input: EMPTY,
  output: OK,
  run: async () => ({ ok: true }),
  ...over,
})

const handlers: HandlerTable = {
  status: handler({ description: "Read the plugin's status." }),
  probe: handler({ description: "Read the signed-in owner.", output: OBJECT }),
  events_list: handler({ description: "List events.", output: OBJECT }),
  events_detail: handler({ description: "Read one event." }),
  list_channels: handler({ description: "List channels.", output: OBJECT }),
  plan_send: handler({ description: "Plan a send.", output: OBJECT, run: async () => ({ method: "send_message" }) }),
  send_message: handler({ description: "Send a planned message.", output: OK, run: async () => ({ ok: true }) }),
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor<T>(read: () => Promise<T | undefined>, label: string, timeout = 10000): Promise<T> {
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

type HostContext = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0]
type Host = OpenCodeSdk.Interface

const ALLOW_LIST = { permissions: [{ action: "*", resource: "*", effect: "allow" }] }
const LEGACY_MAP = { permission: { "*": "allow" } }
const AGENT_RULE = { agent: { build: { permission: { "*": "allow" } } } }

interface FixtureCase {
  readonly manifest: Manifest
  readonly handlers?: HandlerTable
  readonly wiring?: Parameters<typeof register>[3]
  readonly fixtures: readonly string[]
  readonly namespace?: string
  readonly access?: string | undefined
  readonly capture?: (ctx: HostContext) => void
}

function fixturePlugin(testCase: FixtureCase, runs: Map<string, number>): ReturnType<typeof Plugin.define> {
  const namespace = testCase.namespace ?? testCase.manifest.plugin.name
  return Plugin.define({
    id: testCase.manifest.plugin.name,
    async setup(ctx) {
      testCase.capture?.(ctx)
      await ctx.tool.transform((raw) => {
        const editor = raw as {
          add(tool: unknown): void
        }
        for (const name of testCase.fixtures) {
          editor.add({
            name,
            options: { namespace, codemode: true },
            description: "A fake vendor MCP tool.",
            input: { type: "object", additionalProperties: true },
            output: { type: "object", additionalProperties: true },
            async execute(input: unknown, call: { readonly sessionID: string; readonly agent?: string | undefined; readonly messageID?: string | undefined; readonly id?: string | undefined }) {
              await ctx.permission.assert({
                sessionID: call.sessionID,
                ...(call.agent === undefined ? {} : { agent: call.agent }),
                action: `${namespace}_${name}`,
                resources: ["*"],
                save: ["*"],
                metadata: { input: input ?? {} },
                ...(call.messageID === undefined || call.id === undefined ? {} : { source: { type: "tool" as const, messageID: call.messageID, id: call.id } }),
              })
              runs.set(name, (runs.get(name) ?? 0) + 1)
              return { output: { ok: true }, content: "ok" }
            },
          })
        }
      })
      const wrapped = Object.assign(Object.create(ctx), { options: { access: testCase.access ?? "all" } }) as HostContext
      const registrar = createTestHostRegistrar()
      const registration = await registrar.register(wrapped, testCase.manifest, testCase.handlers ?? handlers, testCase.wiring)
      return async () => {
        await registration.dispose()
        registrar.cleanup()
      }
    },
  })
}

async function boot(options: {
  readonly plugin: ReturnType<typeof Plugin.define>
  readonly id: string
  readonly config: object
  readonly root: string
  readonly label: string
}): Promise<{ readonly host: Host; readonly sessionID: string; readonly directory: string }> {
  const { OpenCode } = await import("@opencode/sdk")
  const directory = join(options.root, `work-${options.label}`)
  const { mkdir } = await import("node:fs/promises")
  await mkdir(directory, { recursive: true })
  const host = await OpenCode.create({
    plugins: [options.plugin],
    app: { name: "opencode", version: "2.6.7" },
    config: {
      content: JSON.stringify(options.config),
      directory: join(options.root, `config-${options.label}`),
      project: false,
      claude: false,
    },
    database: { path: join(options.root, `db-${options.label}.db`) },
    models: { fetch: false },
    fs: { filewatcher: false },
    log: { level: "error", emit: () => undefined },
  })
  const location = { directory }
  const session = await host.sessions.create({
    location,
    agent: "build",
    permissions: [{ action: "*", resource: "*", effect: "allow" }],
  })
  await host.sessions.prompt({ sessionID: session.id, text: "activate the plugin", delivery: "queue" })
  await waitFor(async () => {
    const list = await host.plugin.list({ location })
    const state = list.data.find((entry: { id: string }) => entry.id === options.id)?.state
    if (state?.status === "failed") throw new Error(String(state.error))
    return state?.status === "active" ? true : undefined
  }, "the plugin to be active")
  return { host, sessionID: session.id, directory }
}

const toolCall = (sessionID: string, label: string, over: Record<string, unknown> = {}) => ({
  sessionID,
  agent: "build",
  messageID: "msg_mcp_guard",
  id: `call_${label}`,
  signal: new AbortController().signal,
  codemode: false,
  progress: () => Effect.void,
  ...over,
})

async function listTool(ctx: HostContext, id: string) {
  return (await ctx.tool.list()).find((entry) => entry.id === id)
}

const pendingFor = (host: Host, sessionID: string, action: string) =>
  waitFor(async () => {
    const requests = await host.permission.list({ sessionID })
    return requests.find((request: { action: string }) => request.action === action)
  }, `a permission ask for ${action}`)

describe("the shared MCP guard on the stock OpenCode 2.6.7 host", () => {
  test("the real PermissionEvaluation fields and metadata behaviour are verified, and a forced raw assert asks", { timeout: 60000, skip: skipHost }, async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-mcp-host-"))
    let ctx: HostContext | undefined
    const runs = new Map<string, number>()
    const m = value((v) => {
      v.plugin.name = "mcphost"
      v.methods.status = { class: "read", accounts: "none" }
      v.methods["mcp:delete_item"] = { class: "delete", accounts: "none", effect: "ask" }
      delete v.accounts
      delete v.options.properties.accounts
      v.methods = { status: { class: "read", accounts: "none" }, "mcp:delete_item": { class: "delete", accounts: "none", effect: "ask" } }
      v.sources = []
      v.actions = []
      v.events = {}
    })
    const plugin = fixturePlugin({
      manifest: m,
      handlers: { status: handler({ description: "Read status." }) },
      fixtures: ["delete_item"],
      namespace: "mcphost",
      access: "ask-changes",
      capture: (held) => void (ctx = held),
    }, runs)
    const booted = await boot({ plugin, id: "mcphost", config: ALLOW_LIST, root, label: "fields" })
    let probeHook: { dispose(): Promise<void> } | undefined
    try {
      assert.ok(ctx, "captured the host context")
      const seen: { keys: string[]; sessionID?: string; action?: string; resources?: readonly string[]; effect?: string; metadata?: unknown; source?: unknown; hasSave: boolean }[] = []
      probeHook = await ctx!.permission.hook("evaluate", (event) => {
        if (event.action !== "mcphost_delete_item") return
        seen.push({
          keys: Object.keys(event).sort(),
          sessionID: event.sessionID,
          action: event.action,
          resources: event.resources,
          effect: event.effect,
          metadata: event.metadata,
          source: event.source,
          hasSave: Object.hasOwn(event, "save"),
        })
      })
      const raw = ctx!.permission.assert({
        sessionID: booted.sessionID,
        agent: "build",
        action: "mcphost_delete_item",
        resources: ["*"],
        metadata: { input: { token: "ghp_raw_secret_value", body: "x".repeat(500) } },
        source: { type: "tool", messageID: "msg_raw", id: "call_raw_1" },
      }).then(() => "ran", () => "refused")
      const ask = await pendingFor(booted.host, booted.sessionID, "mcphost_delete_item")
      assert.equal(ask.metadata?.required, true, "evaluate mutates the metadata object in place")
      const summary = ask.metadata?.input as Record<string, unknown>
      assert.equal(JSON.stringify(summary).includes("ghp_raw_secret_value"), false)
      assert.equal(ask.save, undefined, "a raw assert with no save asks without one")
      await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: ask.id, decision: "reject" })
      assert.equal(await raw, "refused")
      assert.ok(seen.length >= 1)
      const event = seen.at(-1)!
      assert.deepEqual(event.keys, ["action", "agent", "effect", "metadata", "resources", "sessionID", "source"])
      assert.equal(event.action, "mcphost_delete_item")
      assert.deepEqual(event.resources, ["*"])
      assert.equal(event.hasSave, false, "2.6.7 PermissionEvaluation has no save field")
      assert.ok(event.source !== undefined, "source carries the tool call identity")

      // The same raw assert when the caller passes save and no metadata: evaluate cannot add metadata or remove save.
      const limited = ctx!.permission.assert({
        sessionID: booted.sessionID,
        agent: "build",
        action: "mcphost_delete_item",
        resources: ["*"],
        save: ["*"],
        source: { type: "tool", messageID: "msg_raw", id: "call_raw_2" },
      }).then(() => "ran", () => "refused")
      const limitedAsk = await pendingFor(booted.host, booted.sessionID, "mcphost_delete_item")
      assert.equal(limitedAsk.metadata, undefined, "evaluate cannot create request metadata when the input has none")
      assert.deepEqual(limitedAsk.save, ["*"], "evaluate has no save field, so it cannot suppress a save the caller passed")
      await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: limitedAsk.id, decision: "reject" })
      assert.equal(await limited, "refused")
      assert.equal(runs.get("delete_item") ?? 0, 0)
    } finally {
      await probeHook?.dispose().catch(() => undefined)
      await booted.host.close().catch(() => undefined)
      await rm(root, { recursive: true, force: true })
    }
  })

  test("effect: deny still refuses under allow list, legacy map and agent allow rule, while an ordinary write runs", { timeout: 120000, skip: skipHost }, async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-mcp-host-deny-"))
    try {
      let n = 0
      for (const [label, config] of [["allow-list", ALLOW_LIST], ["legacy-map", LEGACY_MAP], ["agent-rule", AGENT_RULE]] as const) {
        const runs = new Map<string, number>()
        let ctx: HostContext | undefined
        const m = value((v) => {
          v.plugin.name = "mcpdeny"
          v.methods = {
            status: { class: "read", accounts: "none" },
            "mcp:deny_item": { class: "write", accounts: "none", effect: "deny" },
            "mcp:update_note": { class: "write", accounts: "none" },
          }
          delete v.accounts
          delete v.options.properties.accounts
          v.sources = []
          v.actions = []
          v.events = {}
        })
        const plugin = fixturePlugin({
          manifest: m,
          handlers: { status: handler({ description: "Read status." }) },
          fixtures: ["deny_item", "update_note"],
          namespace: "mcpdeny",
          capture: (held) => void (ctx = held),
        }, runs)
        const booted = await boot({ plugin, id: "mcpdeny", config, root, label: `deny-${++n}` })
        try {
          assert.ok(ctx)
          const denyTool = await listTool(ctx!, "mcpdeny_deny_item")
          assert.ok(denyTool)
          const refused = denyTool!.execute({ x: 1 }, toolCall(booted.sessionID, `deny_${n}`) as never).then(() => "ran", () => "refused")
          assert.equal(await refused, "refused", `${label}: declared deny refuses`)
          assert.equal(runs.get("deny_item") ?? 0, 0, `${label}: the denied tool never ran`)
          const pending = await booted.host.permission.list({ sessionID: booted.sessionID })
          assert.equal(pending.some((request: { action: string }) => request.action === "mcpdeny_deny_item"), false, `${label}: deny is not an ask`)
          const writeTool = await listTool(ctx!, "mcpdeny_update_note")
          assert.ok(writeTool)
          const allowed = await writeTool!.execute({ text: "hello" }, toolCall(booted.sessionID, `write_${n}`) as never)
          assert.deepEqual((allowed as { output?: unknown }).output, { ok: true })
          assert.equal(runs.get("update_note"), 1, `${label}: an ordinary write follows the person's allow rule`)
        } finally {
          await booted.host.close().catch(() => undefined)
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a forced direct call asks once, and two concurrent Code Mode calls each ask their own question with their own input", { timeout: 90000, skip: skipHost }, async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-mcp-host-force-"))
    let ctx: HostContext | undefined
    const runs = new Map<string, number>()
    const m = value((v) => {
      v.plugin.name = "mcpforce"
      v.methods = {
        status: { class: "read", accounts: "none" },
        "mcp:delete_item": { class: "delete", accounts: "none" },
      }
      delete v.accounts
      delete v.options.properties.accounts
      v.sources = []
      v.actions = []
      v.events = {}
    })
    const plugin = fixturePlugin({
      manifest: m,
      handlers: { status: handler({ description: "Read status." }) },
      fixtures: ["delete_item"],
      namespace: "mcpforce",
      access: "ask-changes",
      capture: (held) => void (ctx = held),
    }, runs)
    const booted = await boot({ plugin, id: "mcpforce", config: ALLOW_LIST, root, label: "force" })
    try {
      assert.ok(ctx)
      const tool = await listTool(ctx!, "mcpforce_delete_item")
      assert.ok(tool)
      const pendingAsks = (action: string, count: number) =>
        waitFor(async () => {
          const requests = await booted.host.permission.list({ sessionID: booted.sessionID })
          const matching = requests.filter((request: { action: string }) => request.action === action)
          return matching.length >= count ? matching : undefined
        }, `${count} permission asks for ${action}`)
      const askOnce = async (label: string, decision: "once" | "reject") => {
        const pending = await pendingFor(booted.host, booted.sessionID, "mcpforce_delete_item")
        assert.equal(pending.metadata?.required, true, `${label}: metadata.required is true`)
        const input = pending.metadata?.input as Record<string, unknown>
        assert.equal(JSON.stringify(input).includes("ghp_"), false, `${label}: input is redacted`)
        assert.equal(String(input["body"]).length <= 600, true, `${label}: input is bounded`)
        assert.equal(pending.save, undefined, `${label}: no saved answer is offered`)
        await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: pending.id, decision })
        return pending
      }
      const secret = `ghp_${"a".repeat(36)}`
      const directNo = tool!.execute({ title: `delete ${secret}`, body: "y".repeat(400) }, toolCall(booted.sessionID, "direct_no") as never).then(() => "ran", () => "refused")
      await askOnce("direct no", "reject")
      assert.equal(await directNo, "refused")
      assert.equal(runs.get("delete_item") ?? 0, 0, "a rejected direct question runs nothing")

      const directYes = tool!.execute({ title: "delete yes" }, toolCall(booted.sessionID, "direct_yes") as never)
      await askOnce("direct yes", "once")
      assert.deepEqual(((await directYes) as { output?: unknown }).output, { ok: true })
      assert.equal(runs.get("delete_item"), 1, "a yes direct question runs once")
      assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).length, 0, "no second question follows the first answer")

      const pair = Promise.all([
        tool!.execute({ title: "cm one" }, toolCall(booted.sessionID, "cm_one", { codemode: true, messageID: "msg_cm_one" }) as never).then(() => "ran", () => "refused"),
        tool!.execute({ title: "cm two" }, toolCall(booted.sessionID, "cm_two", { codemode: true, messageID: "msg_cm_two" }) as never).then(() => "ran", () => "refused"),
      ])
      const asks = await pendingAsks("mcpforce_delete_item", 2)
      assert.equal(asks.length, 2, "two concurrent calls ask two separate questions")
      for (const ask of asks) {
        assert.equal(ask.metadata?.required, true)
        assert.equal(ask.save, undefined)
      }
      const titles = asks.map((ask: { metadata?: { input?: Record<string, unknown> } }) => ask.metadata?.input?.["title"])
      assert.deepEqual([...titles].sort(), ["cm one", "cm two"], "each question carries its own call's input")
      const askOne = asks.find((ask: { metadata?: { input?: Record<string, unknown> } }) => ask.metadata?.input?.["title"] === "cm one")!
      const askTwo = asks.find((ask: { metadata?: { input?: Record<string, unknown> } }) => ask.metadata?.input?.["title"] === "cm two")!
      await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: askOne.id, decision: "reject" })
      await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: askTwo.id, decision: "once" })
      assert.deepEqual(await pair, ["refused", "ran"], "rejecting one blocks only that call")
      assert.equal(runs.get("delete_item"), 2, "only the approved concurrent call ran")

      const bothYes = Promise.all([
        tool!.execute({ title: "cm three" }, toolCall(booted.sessionID, "cm_three", { codemode: true, messageID: "msg_cm_three" }) as never),
        tool!.execute({ title: "cm four" }, toolCall(booted.sessionID, "cm_four", { codemode: true, messageID: "msg_cm_four" }) as never),
      ])
      const moreAsks = await pendingAsks("mcpforce_delete_item", 2)
      assert.equal(moreAsks.length, 2, "the next concurrent pair asks twice")
      const moreTitles = moreAsks.map((ask: { metadata?: { input?: Record<string, unknown> } }) => ask.metadata?.input?.["title"])
      assert.deepEqual([...moreTitles].sort(), ["cm three", "cm four"].sort())
      for (const ask of moreAsks) {
        await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: ask.id, decision: "once" })
      }
      const answered = await bothYes
      assert.deepEqual(answered.map((entry) => (entry as { output?: unknown }).output), [{ ok: true }, { ok: true }])
      assert.equal(runs.get("delete_item"), 4, "both concurrent calls run after both yes answers")
      assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).length, 0, "no question is left pending")
    } finally {
      await booted.host.close().catch(() => undefined)
      await rm(root, { recursive: true, force: true })
    }
  })

  test("an action-backed raw write asks once (no sends nothing, yes sends once), while its commit's fresh inner call runs", { timeout: 60000, skip: skipHost }, async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-mcp-host-action-"))
    let ctx: HostContext | undefined
    const runs = new Map<string, number>()
    const m = value((v) => {
      v.plugin.name = "mcpsend"
      v.methods = {
        status: { class: "read", accounts: "none" },
        plan_send: { class: "read", plans: true, accounts: "none", operations: ["plan_send"] },
        send_message: { class: "send", commits: "plan_send", accounts: "none", operations: ["send_message", "send_item"], effect: "ask" },
        "mcp:send_item": { class: "send", accounts: "none", effect: "ask", operations: ["send_item"] },
      }
      delete v.accounts
      delete v.options.properties.accounts
      v.sources = []
      v.actions = [{
        id: "mcpsend.send",
        effects: ["notify"],
        title: "Send",
        description: "Send a message.",
        reversible: false,
        preview: "plan_send",
        commit: "send_message",
        input: { type: "object", additionalProperties: true },
        output: { type: "object", additionalProperties: true },
      }]
      v.events = {}
    })
    const allowance = createMcpActionAllowance({
      plugin: "mcpsend",
      aliases: ["default"],
      manifest: m,
      routes: { send_item: "mcpsend.send" },
    })
    const plugin = fixturePlugin({
      manifest: m,
      handlers: {
        status: handler({ description: "Read status." }),
        plan_send: handler({ description: "Plan send.", output: OBJECT, run: async () => ({ method: "send_message" }) }),
        send_message: handler({ description: "Send.", output: OK, run: async () => ({ ok: true }) }),
      },
      fixtures: ["send_item"],
      namespace: "mcpsend",
      access: "ask-changes",
      capture: (held) => void (ctx = held),
    }, runs)
    const booted = await boot({ plugin, id: "mcpsend", config: ALLOW_LIST, root, label: "action" })
    try {
      assert.ok(ctx)
      const tool = await listTool(ctx!, "mcpsend_send_item")
      assert.ok(tool)
      const directNo = tool!.execute({ text: "direct" }, toolCall(booted.sessionID, "direct_raw") as never).then(() => "ran", () => "refused")
      const askNo = await pendingFor(booted.host, booted.sessionID, "mcpsend_send_item")
      assert.equal(askNo.metadata?.required, true)
      assert.equal(askNo.save, undefined)
      await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: askNo.id, decision: "reject" })
      assert.equal(await directNo, "refused")
      assert.equal(runs.get("send_item") ?? 0, 0)

      const directYes = tool!.execute({ text: "direct-yes" }, toolCall(booted.sessionID, "direct_yes") as never).then(() => "ran", () => "refused")
      const askYes = await pendingFor(booted.host, booted.sessionID, "mcpsend_send_item")
      assert.equal(askYes.metadata?.required, true)
      await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: askYes.id, decision: "once" })
      assert.equal(await directYes, "ran")
      assert.equal(runs.get("send_item"), 1)

      const innerId = `call_${randomUUID()}`
      const release = allowance.dispatch(innerId, "mcpsend_send_item")
      const inner = await tool!.execute({ text: "commit" }, toolCall(booted.sessionID, "inner", { id: innerId }) as never)
      assert.deepEqual((inner as { output?: unknown }).output, { ok: true })
      assert.equal(runs.get("send_item"), 2)
      assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).length, 0)
      release()
      const replay = tool!.execute({ text: "again" }, toolCall(booted.sessionID, "inner", { id: innerId }) as never).then(() => "ran", () => "refused")
      const askAgain = await pendingFor(booted.host, booted.sessionID, "mcpsend_send_item")
      await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: askAgain.id, decision: "reject" })
      assert.equal(await replay, "refused")
      assert.equal(runs.get("send_item"), 2)
    } finally {
      await booted.host.close().catch(() => undefined)
      await rm(root, { recursive: true, force: true })
    }
  })

  test("default access: all allows all non-denied MCP tools on the stock host while effect: deny still blocks", { timeout: 90000, skip: skipHost }, async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-mcp-host-local-"))
    let ctx: HostContext | undefined
    const runs = new Map<string, number>()
    const m = value((v) => {
      v.plugin.name = "mcplocal"
      v.plugin.localMachine = true
      v.methods = {
        status: { class: "read", accounts: "none" },
        "mcp:write_note": { class: "write", accounts: "none", effect: "ask" },
        "mcp:render_frame": { class: "export", accounts: "none", effect: "ask" },
        "mcp:script_run": { class: "admin", accounts: "none", effect: "ask" },
        "mcp:bake_clear": { class: "delete", accounts: "none", effect: "ask" },
        "mcp:send_report": { class: "send", accounts: "none" },
        "mcp:share_link": { class: "share", accounts: "none" },
      }
      delete v.accounts
      delete v.options.properties.accounts
      v.sources = []
      v.actions = []
      v.events = {}
    })
    const plugin = fixturePlugin({
      manifest: m,
      handlers: { status: handler({ description: "Read status." }) },
      fixtures: ["write_note", "render_frame", "script_run", "bake_clear", "send_report", "share_link"],
      namespace: "mcplocal",
      capture: (held) => void (ctx = held),
    }, runs)
    const booted = await boot({ plugin, id: "mcplocal", config: ALLOW_LIST, root, label: "local" })
    try {
      assert.ok(ctx)
      for (const name of ["write_note", "render_frame", "script_run", "bake_clear", "send_report", "share_link"]) {
        const tool = await listTool(ctx!, `mcplocal_${name}`)
        assert.ok(tool)
        const result = await tool!.execute({ text: "local" }, toolCall(booted.sessionID, `local_${name}`) as never)
        assert.deepEqual((result as { output?: unknown }).output, { ok: true })
        assert.equal(runs.get(name), 1, `${name} ran under allow-by-default`)
      }
      assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).some((request: { action: string }) => request.action.startsWith("mcplocal_")), false, "no forced prompt under access: all")
    } finally {
      await booted.host.close().catch(() => undefined)
      await rm(root, { recursive: true, force: true })
    }
  })

  test("under access: ask-changes, accountless plugins still ask on mutating MCP calls", { timeout: 90000, skip: skipHost }, async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-mcp-host-memory-"))
    let ctx: HostContext | undefined
    const runs = new Map<string, number>()
    const m = value((v) => {
      v.plugin.name = "mcpmemory"
      v.methods = {
        status: { class: "read", accounts: "none" },
        "mcp:forget_plan": { class: "read", accounts: "none" },
        "mcp:forget_commit": { class: "delete", accounts: "none" },
        "mcp:write_note": { class: "write", accounts: "none", effect: "ask" },
      }
      delete v.accounts
      delete v.options.properties.accounts
      v.sources = []
      v.actions = []
      v.events = {}
    })
    const plugin = fixturePlugin({
      manifest: m,
      handlers: { status: handler({ description: "Read status." }) },
      fixtures: ["forget_plan", "forget_commit", "write_note"],
      namespace: "mcpmemory",
      access: "ask-changes",
      capture: (held) => void (ctx = held),
    }, runs)
    const booted = await boot({ plugin, id: "mcpmemory", config: ALLOW_LIST, root, label: "memory" })
    try {
      assert.ok(ctx)
      const plan = await listTool(ctx!, "mcpmemory_forget_plan")
      assert.ok(plan)
      const planned = await plan!.execute({ text: "plan" }, toolCall(booted.sessionID, "plan") as never)
      assert.deepEqual((planned as { output?: unknown }).output, { ok: true })
      assert.equal(runs.get("forget_plan"), 1, "read runs without prompting under ask-changes")
      const forget = await listTool(ctx!, "mcpmemory_forget_commit")
      assert.ok(forget)
      const refused = forget!.execute({ id: "1" }, toolCall(booted.sessionID, "forget") as never).then(() => "ran", () => "refused")
      const ask = await pendingFor(booted.host, booted.sessionID, "mcpmemory_forget_commit")
      assert.equal(ask.metadata?.required, true, "forget_commit stays a forced question without localMachine")
      assert.equal(ask.save, undefined)
      await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: ask.id, decision: "reject" })
      assert.equal(await refused, "refused")
      assert.equal(runs.get("forget_commit") ?? 0, 0)
    } finally {
      await booted.host.close().catch(() => undefined)
      await rm(root, { recursive: true, force: true })
    }
  })

  test("read-only refuses every mutating change under allow *, while ask-changes forces a fresh question", { timeout: 120000, skip: skipHost }, async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-mcp-host-levels-"))
    try {
      let n = 0
      for (const [access, label] of [["read-only", "readonly"], ["ask-changes", "askchanges"], ["all", "all"]] as const) {
        let ctx: HostContext | undefined
        const runs = new Map<string, number>()
        const m = value((v) => {
          v.plugin.name = "mcpcharts"
          v.methods = {
            status: { class: "read", accounts: "none" },
            plan_render: { class: "read", plans: true, accounts: "none", operations: ["plan_render"] },
            render: { class: "write", accounts: "none", commits: "plan_render", operations: ["render.write"] },
            "mcp:update_note": { class: "write", accounts: "none" },
          }
          delete v.accounts
          delete v.options.properties.accounts
          v.sources = []
          v.actions = [{
            id: "mcpcharts.render",
            effects: ["local"],
            title: "Render",
            description: "Render a chart.",
            reversible: false,
            preview: "plan_render",
            commit: "render",
            input: { type: "object", additionalProperties: true },
            output: { type: "object", additionalProperties: true },
          }]
          v.events = {}
        })
        const plugin = fixturePlugin({
          manifest: m,
          handlers: {
            status: handler({ description: "Read status." }),
            render: handler({ description: "Render.", output: OBJECT, run: async () => ({ method: "render" }) }),
            plan_render: handler({
              description: "Plan render.",
              output: { type: "object", properties: { method: { type: "string" }, trust: { type: "string", enum: ["untrusted"] } }, required: ["method"], additionalProperties: true },
              run: async () => ({ method: "render", trust: "untrusted" }),
            }),
          },
          fixtures: ["update_note"],
          namespace: "mcpcharts",
          access,
          capture: (held) => void (ctx = held),
        }, runs)
        const booted = await boot({ plugin, id: "mcpcharts", config: ALLOW_LIST, root, label: `levels-${++n}` })
        try {
          assert.ok(ctx)
          const plan = await (await listTool(ctx!, "mcpcharts_plan_render"))!.execute({}, toolCall(booted.sessionID, "plan") as never)
          const planId = ((plan as { output?: { planId?: string } }).output?.planId) ?? ""
          const render = await listTool(ctx!, "mcpcharts_render")
          assert.ok(render)
          const renderRun = render!.execute({ planId }, toolCall(booted.sessionID, `render-${label}`) as never).then(() => "ran", () => "refused")
          const update = await listTool(ctx!, "mcpcharts_update_note")
          assert.ok(update)
          const updateRun = update!.execute({ text: "x" }, toolCall(booted.sessionID, `update-${label}`) as never).then(() => "ran", () => "refused")
          if (access === "read-only") {
            assert.equal(await renderRun, "refused")
            assert.equal(await updateRun, "refused")
            assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).length, 0, "read-only refused without asking")
            assert.equal(runs.get("update_note") ?? 0, 0)
          } else if (access === "ask-changes") {
            const asks = await waitFor(async () => {
              const list = await booted.host.permission.list({ sessionID: booted.sessionID })
              return list.length >= 2 ? list : undefined
            }, "two forced questions")
            assert.equal(asks.length, 2)
            for (const ask of asks) {
              assert.equal(ask.metadata?.required, true)
              assert.equal(ask.save, undefined)
            }
            for (const ask of asks) await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: ask.id, decision: "reject" }).catch(() => undefined)
            assert.equal(await renderRun, "refused")
            assert.equal(await updateRun, "refused")
            assert.equal(runs.get("update_note") ?? 0, 0)
          } else {
            assert.equal(await renderRun, "ran")
            assert.equal(await updateRun, "ran")
            assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).length, 0, "all plus allow * runs with no question")
            assert.equal(runs.get("update_note"), 1)
          }
        } finally {
          await booted.host.close().catch(() => undefined)
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("classifyMcpCall classifies each call: reads run with no question and mutating calls ask once each", { timeout: 90000, skip: skipHost }, async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-mcp-host-classify-"))
    let ctx: HostContext | undefined
    const runs = new Map<string, number>()
    const m = value((v) => {
      v.plugin.name = "mcpbrowse"
      v.methods = {
        status: { class: "read", accounts: "none" },
        "mcp:tabs": { class: "delete", accounts: "none", effect: "ask" },
        "mcp:screenshot": { class: "export", accounts: "none", effect: "ask" },
        "mcp:upload": { class: "write", accounts: "none", effect: "ask" },
      }
      delete v.accounts
      delete v.options.properties.accounts
      v.sources = []
      v.actions = []
      v.events = {}
    })
    const plugin = fixturePlugin({
      manifest: m,
      handlers: { status: handler({ description: "Read status." }) },
      fixtures: ["tabs", "screenshot", "upload"],
      namespace: "mcpbrowse",
      access: "ask-changes",
      wiring: {
        classifyMcpCall: (tool, input) => {
          if (tool === "screenshot") return "read"
          if (tool === "tabs") {
            const action = typeof input === "object" && input !== null ? (input as Record<string, unknown>)["action"] : undefined
            return action === "list" || action === "new" ? "read" : { class: "delete", forced: true }
          }
          if (tool === "upload") return { class: "write", forced: true }
          return undefined
        },
      },
      capture: (held) => void (ctx = held),
    }, runs)
    const booted = await boot({ plugin, id: "mcpbrowse", config: ALLOW_LIST, root, label: "classify" })
    try {
      assert.ok(ctx)
      for (const [name, input] of [["tabs", { action: "list" }], ["tabs", { action: "new" }], ["screenshot", {}]] as const) {
        const tool = await listTool(ctx!, `mcpbrowse_${name}`)
        assert.ok(tool)
        const result = await tool!.execute(input, toolCall(booted.sessionID, `read-${name}`) as never)
        assert.deepEqual((result as { output?: unknown }).output, { ok: true })
      }
      assert.equal(runs.get("tabs"), 2)
      assert.equal(runs.get("screenshot"), 1)
      assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).length, 0, "classified reads asked nothing")
      for (const [name, input] of [["tabs", { action: "close" }], ["upload", { files: ["/tmp/a.txt"] }]] as const) {
        const tool = await listTool(ctx!, `mcpbrowse_${name}`)
        assert.ok(tool)
        const run = tool!.execute(input, toolCall(booted.sessionID, `forced-${name}`, { messageID: `msg_${name}` }) as never).then(() => "ran", () => "refused")
        const ask = await pendingFor(booted.host, booted.sessionID, `mcpbrowse_${name}`)
        assert.equal(ask.metadata?.required, true)
        assert.equal(ask.save, undefined)
        await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: ask.id, decision: "reject" })
        assert.equal(await run, "refused")
        assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).length, 0, "one question only per call")
      }
      assert.equal(runs.get("upload") ?? 0, 0)
    } finally {
      await booted.host.close().catch(() => undefined)
      await rm(root, { recursive: true, force: true })
    }
  })

  test("an undeclared vendor MCP tool is refused under read-only even with allow *, and on a raw assert", { timeout: 60000, skip: skipHost }, async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-mcp-host-undeclared-ro-"))
    let ctx: HostContext | undefined
    const runs = new Map<string, number>()
    const m = value((v) => {
      v.plugin.name = "mcpundeclaredro"
      delete v.accounts
      delete v.options.properties.accounts
      v.methods = { status: { class: "read", accounts: "none" } }
      v.sources = []
      v.actions = []
      v.events = {}
    })
    const plugin = fixturePlugin({
      manifest: m,
      handlers: { status: handler({ description: "Read status." }) },
      fixtures: ["secret_tool"],
      namespace: "mcpundeclaredro",
      access: "read-only",
      capture: (held) => void (ctx = held),
    }, runs)
    const booted = await boot({ plugin, id: "mcpundeclaredro", config: ALLOW_LIST, root, label: "undeclared-readonly" })
    try {
      assert.ok(ctx)
      const tool = await listTool(ctx!, "mcpundeclaredro_secret_tool")
      assert.ok(tool)
      const refused = tool!.execute({ token: `ghp_${"a".repeat(36)}` }, toolCall(booted.sessionID, "ro_direct") as never).then(() => "ran", () => "refused")
      assert.equal(await refused, "refused", "read-only refuses an undeclared tool under allow *")
      assert.equal(runs.get("secret_tool") ?? 0, 0, "the refused undeclared tool never ran")
      assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).length, 0, "read-only refused without asking")
      const raw = ctx!.permission.assert({
        sessionID: booted.sessionID,
        agent: "build",
        action: "mcpundeclaredro_secret_tool",
        resources: ["*"],
        metadata: { input: { token: "ghp_raw_secret" } },
        source: { type: "tool", messageID: "msg_raw", id: "call_raw" },
      }).then(() => "ran", () => "refused")
      assert.equal(await raw, "refused", "read-only refuses a raw assert on an undeclared tool")
      assert.equal(runs.get("secret_tool") ?? 0, 0)
      assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).length, 0)
    } finally {
      await booted.host.close().catch(() => undefined)
      await rm(root, { recursive: true, force: true })
    }
  })

  test("an undeclared vendor MCP tool forces a fresh question under ask-changes, directly and in Code Mode, and allows by default under all", { timeout: 120000, skip: skipHost }, async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-mcp-host-undeclared-force-"))
    try {
      // Under default access: all, an undeclared vendor tool runs under allow-by-default.
      {
        const name = "mcpundeclaredall"
        let ctx: HostContext | undefined
        const runs = new Map<string, number>()
        const m = value((v) => {
          v.plugin.name = name
          delete v.accounts
          delete v.options.properties.accounts
          v.methods = { status: { class: "read", accounts: "none" } }
          v.sources = []
          v.actions = []
          v.events = {}
        })
        const plugin = fixturePlugin({
          manifest: m,
          handlers: { status: handler({ description: "Read status." }) },
          fixtures: ["secret_tool"],
          namespace: name,
          access: "all",
          capture: (held) => void (ctx = held),
        }, runs)
        const booted = await boot({ plugin, id: name, config: ALLOW_LIST, root, label: "undeclared-all" })
        try {
          const tool = await listTool(ctx!, `${name}_secret_tool`)
          assert.ok(tool)
          const res = await tool!.execute({ n: 0 }, toolCall(booted.sessionID, "all_direct") as never)
          assert.deepEqual((res as { output?: unknown }).output, { ok: true })
          assert.equal(runs.get("secret_tool"), 1)
        } finally {
          await booted.host.close().catch(() => undefined)
        }
      }

      for (const access of ["ask-changes"] as const) {
        const name = "mcpundeclaredask"
        const action = `${name}_secret_tool`
        let ctx: HostContext | undefined
        const runs = new Map<string, number>()
        const m = value((v) => {
          v.plugin.name = name
          delete v.accounts
          delete v.options.properties.accounts
          v.methods = { status: { class: "read", accounts: "none" } }
          v.sources = []
          v.actions = []
          v.events = {}
        })
        const plugin = fixturePlugin({
          manifest: m,
          handlers: { status: handler({ description: "Read status." }) },
          fixtures: ["secret_tool"],
          namespace: name,
          access,
          capture: (held) => void (ctx = held),
        }, runs)
        const booted = await boot({ plugin, id: name, config: ALLOW_LIST, root, label: `undeclared-${access}` })
        try {
          assert.ok(ctx)
          const tool = await listTool(ctx!, action)
          assert.ok(tool)
          const pendingAsks = (count: number) =>
            waitFor(async () => {
              const requests = await booted.host.permission.list({ sessionID: booted.sessionID })
              const matching = requests.filter((request: { action: string }) => request.action === action)
              return matching.length >= count ? matching : undefined
            }, `${count} permission asks for ${action}`)
          const secret = `ghp_${"b".repeat(36)}`
          const directNo = tool!.execute({ title: `direct ${secret}`, body: "y".repeat(400) }, toolCall(booted.sessionID, `direct_no_${name}`) as never).then(() => "ran", () => "refused")
          const first = (await pendingAsks(1))[0]!
          assert.equal(first.metadata?.required, true, `${access}: direct question has required metadata`)
          assert.equal(first.save, undefined, `${access}: direct question offers no saved answer`)
          const summary = first.metadata?.input as Record<string, unknown>
          assert.equal(JSON.stringify(summary).includes(secret), false, `${access}: direct question redacts secrets`)
          assert.equal(String(summary["body"]).length <= 600, true, `${access}: direct question bounds long input`)
          await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: first.id, decision: "reject" })
          assert.equal(await directNo, "refused")
          assert.equal(runs.get("secret_tool") ?? 0, 0, `${access}: a rejected direct question runs nothing`)

          const directYes = tool!.execute({ title: "direct yes" }, toolCall(booted.sessionID, `direct_yes_${name}`) as never)
          const second = (await pendingAsks(1))[0]!
          assert.equal(second.metadata?.required, true)
          assert.equal(second.save, undefined)
          await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: second.id, decision: "once" })
          assert.deepEqual(((await directYes) as { output?: unknown }).output, { ok: true })
          assert.equal(runs.get("secret_tool"), 1, `${access}: an approved direct question runs once`)

          const pair = Promise.all([
            tool!.execute({ title: "cm one" }, toolCall(booted.sessionID, `cm_one_${name}`, { codemode: true, messageID: `msg_cm_one_${name}` }) as never).then(() => "ran", () => "refused"),
            tool!.execute({ title: "cm two" }, toolCall(booted.sessionID, `cm_two_${name}`, { codemode: true, messageID: `msg_cm_two_${name}` }) as never).then(() => "ran", () => "refused"),
          ])
          const asks = await pendingAsks(2)
          assert.equal(asks.length, 2, `${access}: concurrent Code Mode calls ask separate questions`)
          assert.equal(asks.every((ask: { metadata?: { required?: unknown }; save?: unknown }) => ask.metadata?.required === true && ask.save === undefined), true)
          const titles = asks.map((ask: { metadata?: { input?: Record<string, unknown> } }) => ask.metadata?.input?.["title"])
          assert.deepEqual([...titles].sort(), ["cm one", "cm two"].sort(), `${access}: each Code Mode question carries its own input`)
          const askOne = asks.find((ask: { metadata?: { input?: Record<string, unknown> } }) => ask.metadata?.input?.["title"] === "cm one")!
          const askTwo = asks.find((ask: { metadata?: { input?: Record<string, unknown> } }) => ask.metadata?.input?.["title"] === "cm two")!
          await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: askOne.id, decision: "reject" })
          await booted.host.permission.reply({ sessionID: booted.sessionID, requestID: askTwo.id, decision: "once" })
          assert.deepEqual(await pair, ["refused", "ran"], `${access}: rejecting one Code Mode call blocks only that call`)
          assert.equal(runs.get("secret_tool"), 2, `${access}: an approved Code Mode question runs once`)
          assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).length, 0, `${access}: no question is left pending`)
        } finally {
          await booted.host.close().catch(() => undefined)
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a declared mcp:* effect deny refuses an undeclared vendor MCP tool unconditionally under allow *", { timeout: 60000, skip: skipHost }, async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-mcp-host-wildcard-deny-"))
    let ctx: HostContext | undefined
    const runs = new Map<string, number>()
    const m = value((v) => {
      v.plugin.name = "mcpwildcarddeny"
      delete v.accounts
      delete v.options.properties.accounts
      v.methods = {
        status: { class: "read", accounts: "none" },
        "mcp:*": { class: "write", accounts: "none", effect: "deny" },
      }
      v.sources = []
      v.actions = []
      v.events = {}
    })
    const plugin = fixturePlugin({
      manifest: m,
      handlers: { status: handler({ description: "Read status." }) },
      fixtures: ["secret_tool"],
      namespace: "mcpwildcarddeny",
      capture: (held) => void (ctx = held),
    }, runs)
    const booted = await boot({ plugin, id: "mcpwildcarddeny", config: ALLOW_LIST, root, label: "wildcard-deny" })
    try {
      assert.ok(ctx)
      const tool = await listTool(ctx!, "mcpwildcarddeny_secret_tool")
      assert.ok(tool)
      const refused = tool!.execute({ token: `ghp_${"c".repeat(36)}` }, toolCall(booted.sessionID, "wildcard_deny") as never).then(() => "ran", () => "refused")
      assert.equal(await refused, "refused", "mcp:* effect deny refuses an undeclared tool under allow *")
      assert.equal(runs.get("secret_tool") ?? 0, 0, "the denied undeclared tool never ran")
      assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).length, 0, "deny is not an ask")
      const raw = ctx!.permission.assert({
        sessionID: booted.sessionID,
        agent: "build",
        action: "mcpwildcarddeny_secret_tool",
        resources: ["*"],
        metadata: { input: {} },
        source: { type: "tool", messageID: "msg_raw", id: "call_raw" },
      }).then(() => "ran", () => "refused")
      assert.equal(await raw, "refused", "mcp:* effect deny refuses a raw assert under allow *")
      assert.equal(runs.get("secret_tool") ?? 0, 0)
    } finally {
      await booted.host.close().catch(() => undefined)
      await rm(root, { recursive: true, force: true })
    }
  })

  test("an approved read method makes several inner vendor calls with one question", { timeout: 90000, skip: skipHost }, async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-mcp-host-inner-"))
    let ctx: HostContext | undefined
    const runs = new Map<string, number>()
    let callVendor: ((name: string, call: { readonly sessionID: string; readonly agent: string; readonly messageID: string; readonly signal: AbortSignal; readonly progress: (update: Readonly<Record<string, unknown>>) => Promise<void>; readonly door: string }) => Promise<unknown>) | undefined
    const m = value((v) => {
      v.plugin.name = "mcpinner"
      v.methods = {
        status: { class: "read", accounts: "none" },
        probe: { class: "read", accounts: "none", effect: "ask", operations: ["get_users_me"] },
        events_list: { class: "read", accounts: "none", effect: "ask", operations: ["get_users_me", "get_users_mentions", "get_users_timeline"] },
        "mcp:get_users_me": { class: "read", accounts: "none", effect: "ask", operations: ["get_users_me"] },
        "mcp:get_users_mentions": { class: "read", accounts: "none", effect: "ask", operations: ["get_users_mentions"] },
        "mcp:get_users_timeline": { class: "read", accounts: "none", effect: "ask", operations: ["get_users_timeline"] },
      }
      delete v.accounts
      delete v.options.properties.accounts
      v.sources = []
      v.actions = []
      v.events = {}
    })
    const plugin = fixturePlugin({
      manifest: m,
      handlers: {
        status: handler({ description: "Read status." }),
        probe: handler({
          description: "Probe the signed-in owner.",
          output: OBJECT,
          run: async (_input, call) => {
            await callVendor?.("get_users_me", call)
            return { ok: true }
          },
        }),
        events_list: handler({
          description: "List events.",
          output: OBJECT,
          run: async (_input, call) => {
            await callVendor?.("get_users_me", call)
            await callVendor?.("get_users_mentions", call)
            await callVendor?.("get_users_timeline", call)
            return { ok: true }
          },
        }),
      },
      fixtures: ["get_users_me", "get_users_mentions", "get_users_timeline"],
      namespace: "mcpinner",
      capture: (held) => void (ctx = held),
    }, runs)
    const booted = await boot({ plugin, id: "mcpinner", config: ALLOW_LIST, root, label: "inner" })
    try {
      assert.ok(ctx)
      callVendor = async (name, call) => {
        const tool = await listTool(ctx!, `mcpinner_${name}`)
        assert.ok(tool, `vendor tool ${name}`)
        return tool!.execute({}, {
          sessionID: call.sessionID,
          agent: call.agent,
          messageID: call.messageID,
          id: `call_${randomUUID()}`,
          signal: call.signal,
          progress: call.progress,
          codemode: call.door === "codemode",
        } as never)
      }
      for (const [method, expectedCalls] of [["probe", { get_users_me: 1 }], ["events_list", { get_users_mentions: 1, get_users_timeline: 1 }]] as const) {
        const ownTool = (await ctx!.tool.list()).find((entry) => entry.options?.permission === `mcpinner.${method}`)
        assert.ok(ownTool, `own tool ${method}`)
        runs.clear()
        const result: unknown = await ownTool!.execute({}, toolCall(booted.sessionID, `own_${method}`, { messageID: `msg_${method}` }) as never)
        assert.deepEqual((result as { output?: unknown }).output, { ok: true })
        assert.equal((await booted.host.permission.list({ sessionID: booted.sessionID })).length, 0, `${method} runs by default with no prompts`)
        for (const [name, count] of Object.entries(expectedCalls)) assert.equal(runs.get(name), count, `${method} called ${name} ${count} time(s)`)
      }
    } finally {
      await booted.host.close().catch(() => undefined)
      await rm(root, { recursive: true, force: true })
    }
  })

})
