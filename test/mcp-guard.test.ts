import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { describe, test } from "node:test"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import { createMcpActionAllowance, type HandlerTable, type MethodHandler } from "../src/register.ts"
import { makeHarness, type MockMcpTool } from "./support/register-context.ts"
import { manifest } from "./support/manifest.ts"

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

let count = 0
const context = (over: Record<string, unknown> = {}) => ({
  sessionID: "s1",
  agent: "build",
  messageID: "msg_1",
  id: `call_demo_${++count}`,
  signal: new AbortController().signal,
  progress: async () => undefined,
  codemode: false,
  ...over,
})

const mcpTool = (name: string, runs?: Map<string, number>, over: Partial<MockMcpTool> = {}): MockMcpTool => {
  const id = `demo_${name}`
  return {
    id,
    name,
    namespace: "demo",
    ...(runs === undefined
      ? {}
      : {
          run: () => {
            runs.set(name, (runs.get(name) ?? 0) + 1)
            return { output: { ok: true }, content: "ok" }
          },
        }),
    ...over,
  }
}

describe("the shared MCP guard: forced questions on non-action tools", () => {
  test("a direct delete asks once with required metadata and no save; no blocks it and yes runs it once", async () => {
    const m = value((v) => {
      v.methods["mcp:delete_item"] = { class: "delete", accounts: "none", effect: "ask" }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("delete_item", runs)], answerAsks: false })
    await h.register(m, handlers)
    const tool = h.tools.get("demo_delete_item")!.tool
    const secret = "ghp_abcdefghijklmnop1234"
    await assert.rejects(tool.execute({ title: `delete ${secret}`, body: "x".repeat(500) }, context()), /Permission denied/)
    assert.equal(runs.get("delete_item") ?? 0, 0, "a refused question runs nothing")
    assert.equal(h.assertions.length, 1, "the wrapper asked once and the original tool never ran")
    const forced = h.assertions[0]!
    assert.equal(forced.action, "demo_delete_item")
    assert.deepEqual(forced.resources, ["*"])
    assert.equal(forced.metadata?.["required"], true)
    assert.equal(forced.save, undefined, "a forced question offers no saved answer")
    const summary = forced.metadata?.["input"] as Record<string, unknown>
    assert.equal(JSON.stringify(summary).includes(secret), false, "the question redacts the secret")
    assert.equal(String(summary["body"]).length <= 600, true, "the question bounds long input")

    h.setAnswerAsks(true)
    const result = await tool.execute({ title: "delete one" }, context())
    assert.deepEqual(result.output, { ok: true })
    assert.equal(runs.get("delete_item"), 1, "after yes the tool runs once")
    const yesForced = h.assertions.filter((assertion) => assertion.metadata?.["required"] === true)
    assert.equal(yesForced.length, 2, "each direct call asks one fresh question")
    assert.equal(yesForced.at(-1)?.save, undefined)
  })

  test("two concurrent Code Mode calls each ask their own question; rejecting one blocks only it and yes runs every approved call", async () => {
    const m = value((v) => {
      v.methods["mcp:delete_item"] = { class: "delete", accounts: "none" }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("delete_item", runs)], holdAsks: true })
    await h.register(m, handlers)
    const tool = h.tools.get("demo_delete_item")!.tool
    const waitPending = async (count: number) => {
      while (h.pending().length < count) await new Promise((resolve) => setTimeout(resolve, 5))
    }
    const one = tool.execute({ n: 1 }, context({ codemode: true, id: "call_cm_one" })).then(() => "ran", () => "refused")
    const two = tool.execute({ n: 2 }, context({ codemode: true, id: "call_cm_two" })).then(() => "ran", () => "refused")
    await waitPending(2)
    assert.equal(h.pending().length, 2, "two concurrent calls ask two separate questions")
    const asks = h.pending()
    assert.equal(asks.every((ask) => ask.metadata?.["required"] === true), true)
    assert.equal(asks.every((ask) => ask.save === undefined), true)
    const inputs = asks.map((ask) => (ask.metadata?.["input"] as Record<string, unknown>)["n"])
    assert.deepEqual([...inputs].sort(), [1, 2], "each question carries its own call's input")
    const askOne = asks.find((ask) => (ask.metadata?.["input"] as Record<string, unknown>)["n"] === 1)!
    await h.ctx.permission.reply!({ sessionID: "s1", requestID: askOne.id, decision: "reject" })
    assert.equal(await one, "refused")
    assert.equal(h.pending().length, 1, "the other question stays pending")
    h.releaseAsks()
    assert.equal(await two, "ran")
    assert.equal(runs.get("delete_item"), 1, "only the approved concurrent call ran")
    assert.equal(h.pending().length, 0)

    const allowed = Promise.all([
      tool.execute({ n: 3 }, context({ codemode: true, id: "call_cm_three" })),
      tool.execute({ n: 4 }, context({ codemode: true, id: "call_cm_four" })),
    ])
    await waitPending(2)
    assert.equal(h.pending().length, 2, "the next concurrent pair asks twice")
    h.releaseAsks()
    const answers = await allowed
    assert.deepEqual(answers.map((answer) => answer.output), [{ ok: true }, { ok: true }])
    assert.equal(runs.get("delete_item"), 3, "after two yes answers both calls run once each")
    assert.equal(h.pending().length, 0)

    const single = tool.execute({ n: 5 }, context({ codemode: true, id: "call_cm_five" }))
    await waitPending(1)
    assert.equal(h.pending().length, 1, "a later call asks again")
    h.releaseAsks()
    assert.deepEqual((await single).output, { ok: true })
  })

  test("Code Mode's rewritten nested source id still forces each question and each fresh approved call runs", async () => {
    const m = value((v) => {
      v.methods["mcp:delete_item"] = { class: "delete", accounts: "none" }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({
      mcpTools: [mcpTool("delete_item", runs)],
      holdAsks: true,
      evaluateSourceParents: { call_nested_one: "call_execute_outer", call_nested_two: "call_execute_outer" },
    })
    await h.register(m, handlers)
    const tool = h.tools.get("demo_delete_item")!.tool
    const both = Promise.all([
      tool.execute({ n: 1 }, context({ codemode: true, id: "call_nested_one" })),
      tool.execute({ n: 2 }, context({ codemode: true, id: "call_nested_two" })),
    ])
    while (h.pending().length < 2) await new Promise((resolve) => setTimeout(resolve, 5))
    assert.equal(h.pending().length, 2, "each concurrent nested call asks its own question")
    h.releaseAsks()
    assert.deepEqual((await both).map((answer) => answer.output), [{ ok: true }, { ok: true }])
    assert.equal(runs.get("delete_item"), 2, "each fresh approved call id is not rewritten, so each inner assert passes")
  })

  test("a raw permission assert on a forced non-action tool asks under allow *, even without the tool transform", async () => {
    const m = value((v) => {
      v.methods["mcp:delete_item"] = { class: "delete", accounts: "none", effect: "ask" }
    })
    const h = makeHarness({ holdAsks: true })
    await h.register(m, handlers)
    const pending = h.ctx.permission.assert({
      sessionID: "s1",
      agent: "build",
      action: "demo_delete_item",
      resources: ["*"],
      metadata: { input: { token: "ghp_raw_secret" } },
      source: { type: "tool", messageID: "msg_raw", id: "call_raw" },
    }).then(() => "ran", () => "refused")
    while (h.pending().length === 0) await new Promise((resolve) => setTimeout(resolve, 5))
    const ask = h.pending()[0]!
    assert.equal(ask.metadata?.["required"], true)
    assert.deepEqual(ask.metadata?.["input"], { token: "[redacted]" })
    await h.ctx.permission.reply!({ sessionID: "s1", requestID: ask.id, decision: "reject" })
    assert.equal(await pending, "refused")
  })
})

describe("the shared MCP guard: deny is unconditional and ordinary writes follow the person's rules", () => {
  test("effect: deny refuses under allow *, legacy-style and explicit allow rules, while an ordinary write runs", async () => {
    const m = value((v) => {
      v.methods["mcp:deny_item"] = { class: "delete", accounts: "none", effect: "deny" }
      v.methods["mcp:update_note"] = { class: "write", accounts: "none" }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("deny_item", runs), mcpTool("update_note", runs)] })
    await h.register(m, handlers)
    const choices = [
      [{ action: "*", resource: "*", effect: "allow" }],
      [{ action: "demo_deny_item", resource: "*", effect: "allow" }],
    ] as const
    for (const rules of choices) {
      h.sessions.get("s1")!.permissions = [...rules]
      await assert.rejects(
        h.tools.get("demo_deny_item")!.tool.execute({}, context()),
        /PERMISSION_DENIED|Permission denied|denied/,
      )
      await assert.rejects(
        h.ctx.permission.assert({ sessionID: "s1", agent: "build", action: "demo_deny_item", resources: ["*"] }),
        /Permission denied/,
      )
    }
    assert.equal(runs.get("deny_item") ?? 0, 0)
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const result = await h.tools.get("demo_update_note")!.tool.execute({ text: "hello" }, context())
    assert.deepEqual(result.output, { ok: true })
    assert.equal(runs.get("update_note"), 1, "an ordinary write runs under the person's allow rule")
    assert.equal(h.assertions.filter((assertion) => assertion.metadata?.["required"] === true).length, 0)
  })

  test("mcp:* deny applies to undeclared tools while a specific row overrides the wildcard", async () => {
    const m = value((v) => {
      v.methods["mcp:*"] = { class: "write", accounts: "none", effect: "deny" }
      v.methods["mcp:allowed_read"] = { class: "read", accounts: "none" }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("allowed_read", runs), mcpTool("other_tool", runs)] })
    await h.register(m, handlers)
    assert.deepEqual((await h.tools.get("demo_allowed_read")!.tool.execute({}, context())).output, { ok: true })
    assert.equal(runs.get("allowed_read"), 1)
    await assert.rejects(h.tools.get("demo_other_tool")!.tool.execute({}, context()), /Permission denied|denied/)
    assert.equal(runs.get("other_tool") ?? 0, 0)
  })
})

describe("the shared MCP guard: configured account aliases", () => {
  test("a forced and a denied MCP row apply to every alias through serverOf", async () => {
    const m = value((v) => {
      v.options.properties.accounts.additionalProperties.properties = { region: { type: "string" } }
      v.methods["mcp:delete_item"] = { class: "delete", accounts: "optional" }
      v.methods["mcp:deny_item"] = { class: "write", accounts: "optional", effect: "deny" }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({
      options: { accounts: { work: {}, personal: {} } },
      mcpTools: [
        { id: "demo-work_delete_item", name: "delete_item", namespace: "demo-work", run: () => (runs.set("work", (runs.get("work") ?? 0) + 1), { output: { ok: true }, content: "ok" }) },
        { id: "demo-personal_delete_item", name: "delete_item", namespace: "demo-personal", run: () => (runs.set("personal", (runs.get("personal") ?? 0) + 1), { output: { ok: true }, content: "ok" }) },
        { id: "demo-work_deny_item", name: "deny_item", namespace: "demo-work", run: () => ({ output: { ok: true }, content: "ok" }) },
        { id: "demo-personal_deny_item", name: "deny_item", namespace: "demo-personal", run: () => ({ output: { ok: true }, content: "ok" }) },
      ],
      holdAsks: true,
    })
    await h.register(m, handlers)
    for (const alias of ["work", "personal"]) {
      const tool = h.tools.get(`demo-${alias}_delete_item`)!.tool
      const outcome = tool.execute({}, context({ id: `call_alias_${alias}` })).then(() => "ran")
      while (h.pending().length === 0) await new Promise((resolve) => setTimeout(resolve, 5))
      const ask = h.pending()[0]!
      assert.equal(ask.action, `demo-${alias}_delete_item`)
      assert.equal(ask.metadata?.["required"], true)
      h.releaseAsks()
      assert.equal(await outcome, "ran")
      await assert.rejects(h.tools.get(`demo-${alias}_deny_item`)!.tool.execute({}, context()), /Permission denied|denied/)
    }
    assert.equal(runs.get("work"), 1)
    assert.equal(runs.get("personal"), 1)
  })
})

describe("the shared MCP guard: action-backed raw tools and the allowance helper", () => {
  test("a direct action-backed raw write asks once (no sends nothing, yes sends once), while a commit's fresh inner call runs without asking", async () => {
    const m = value((v) => {
      v.methods["mcp:send_item"] = { class: "send", accounts: "none", effect: "ask", operations: ["send_item"] }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("send_item", runs)], holdAsks: true })
    const allowance = createMcpActionAllowance({
      plugin: "demo",
      aliases: ["default"],
      routes: { send_item: { plan: "plan_send", commit: "send_message" } },
    })
    await h.register(m, handlers, { mcpGuard: allowance })
    const tool = h.tools.get("demo_send_item")!.tool
    const waitAsk = async () => {
      while (h.pending().length === 0) await new Promise((resolve) => setTimeout(resolve, 5))
      return h.pending()[0]!
    }

    const denied = tool.execute({ body: "direct" }, context({ id: "call_direct" })).then(() => "ran", () => "refused")
    const askNo = await waitAsk()
    assert.equal(askNo.metadata?.["required"], true)
    assert.equal(askNo.save, undefined)
    await h.ctx.permission.reply!({ sessionID: "s1", requestID: askNo.id, decision: "reject" })
    assert.equal(await denied, "refused")
    assert.equal(runs.get("send_item") ?? 0, 0, "declining sends nothing")

    const allowed = tool.execute({ body: "direct-yes" }, context({ id: "call_direct_yes" })).then(() => "ran", () => "refused")
    const askYes = await waitAsk()
    assert.equal(askYes.metadata?.["required"], true)
    h.releaseAsks()
    assert.equal(await allowed, "ran")
    assert.equal(runs.get("send_item"), 1, "approving once sends once")

    const innerId = `call_${randomUUID()}`
    const release = allowance.dispatch(innerId, "demo_send_item")
    const inner = await tool.execute({ body: "commit" }, context({ id: innerId }))
    assert.deepEqual(inner.output, { ok: true })
    assert.equal(runs.get("send_item"), 2, "the commit's fresh inner call passes")
    assert.equal(h.pending().length, 0, "the inner call asks no question")
    release()
    const replay = tool.execute({ body: "replay" }, context({ id: innerId })).then(() => "ran", () => "refused")
    const askAgain = await waitAsk()
    await h.ctx.permission.reply!({ sessionID: "s1", requestID: askAgain.id, decision: "reject" })
    assert.equal(await replay, "refused")
    assert.equal(runs.get("send_item"), 2, "after release the same id asks again")
  })

  test("a plugin with no raw-writes hook asks fresh on an action-backed raw tool, while a helper inner call passes without asking", async () => {
    const m = value((v) => {
      v.methods.plan_page_delete = { class: "read", plans: true, accounts: "optional", operations: ["plan_page_delete"] }
      v.methods.commit_page_delete = { class: "delete", commits: "plan_page_delete", accounts: "none", operations: ["notion-delete-pages"] }
      v.methods["mcp:notion-delete-pages"] = { class: "delete", accounts: "none" }
      v.actions = [{
        id: "demo.page-delete",
        effects: ["irreversible"],
        title: "Delete page",
        description: "Delete a page.",
        reversible: false,
        preview: "plan_page_delete",
        commit: "commit_page_delete",
        input: { type: "object", additionalProperties: true },
        output: { type: "object", additionalProperties: true },
      }]
    })
    const runs = new Map<string, number>()
    const h = makeHarness({
      mcpTools: [{
        id: "demo_notion-delete-pages",
        name: "notion-delete-pages",
        namespace: "demo",
        run: () => (runs.set("delete", (runs.get("delete") ?? 0) + 1), { output: { ok: true }, content: "ok" }),
      }],
      holdAsks: true,
    })
    await h.register(m, {
      ...handlers,
      plan_page_delete: handler({
        description: "Plan deleting a page.",
        output: { type: "object", properties: { method: { type: "string" }, trust: { type: "string", enum: ["untrusted"] } }, required: ["method"], additionalProperties: true },
        run: async () => ({ method: "commit_page_delete", trust: "untrusted" }),
      }),
      commit_page_delete: handler({ description: "Delete a page." }),
    })
    const tool = h.tools.get("demo_notion-delete-pages")!.tool
    const waitAsk = async () => {
      while (h.pending().length === 0) await new Promise((resolve) => setTimeout(resolve, 5))
      return h.pending()[0]!
    }
    const directNo = tool.execute({ page: "p1" }, context({ id: "call_direct" })).then(() => "ran", () => "refused")
    const askNo = await waitAsk()
    assert.equal(askNo.metadata?.["required"], true)
    assert.equal(askNo.save, undefined)
    await h.ctx.permission.reply!({ sessionID: "s1", requestID: askNo.id, decision: "reject" })
    assert.equal(await directNo, "refused")
    assert.equal(runs.get("delete") ?? 0, 0, "declining a direct action-backed raw call sends nothing")
    const allowance = createMcpActionAllowance({
      plugin: "demo",
      aliases: ["default"],
      manifest: m,
      routes: { "notion-delete-pages": "demo.page-delete" },
    })
    const innerId = `call_${randomUUID()}`
    const release = allowance.dispatch(innerId, "demo_notion-delete-pages")
    const inner = await tool.execute({ page: "p1" }, context({ id: innerId }))
    assert.deepEqual(inner.output, { ok: true })
    assert.equal(runs.get("delete"), 1, "the commit's fresh inner call allowed by the helper passes")
    assert.equal(h.pending().length, 0)
    release()
    const replay = tool.execute({ page: "p1" }, context({ id: innerId })).then(() => "ran", () => "refused")
    const askAgain = await waitAsk()
    await h.ctx.permission.reply!({ sessionID: "s1", requestID: askAgain.id, decision: "reject" })
    assert.equal(await replay, "refused")
    assert.equal(runs.get("delete"), 1)
  })

  test("register leaves ctx.permission.hook in place and does not install a second hidden hook", async () => {
    const m = value((v) => {
      v.methods["mcp:delete_item"] = { class: "delete", accounts: "none" }
    })
    const h = makeHarness({ mcpTools: [mcpTool("delete_item")] })
    const originalHook = h.ctx.permission.hook
    await h.register(m, handlers)
    assert.equal(h.ctx.permission.hook, originalHook, "the host permission hook method is untouched")
  })

  test("mcpAllowance is accepted as an alias of mcpGuard wiring", async () => {
    const m = value((v) => {
      v.methods["mcp:send_item"] = { class: "send", accounts: "none", effect: "ask", operations: ["send_item"] }
    })
    const runs = new Map<string, number>()
    const allowance = createMcpActionAllowance({ plugin: "demo", aliases: ["default"], routes: { send_item: { plan: "plan_send", commit: "send_message" } } })
    const h = makeHarness({ mcpTools: [mcpTool("send_item", runs)], holdAsks: true })
    await h.register(m, handlers, { mcpAllowance: allowance })
    const tool = h.tools.get("demo_send_item")!.tool
    const direct = tool.execute({}, context({ id: "call_direct" })).then(() => "ran", () => "refused")
    while (h.pending().length === 0) await new Promise((resolve) => setTimeout(resolve, 5))
    await h.ctx.permission.reply!({ sessionID: "s1", requestID: h.pending()[0]!.id, decision: "reject" })
    assert.equal(await direct, "refused")
    const innerId = `call_${randomUUID()}`
    const release = allowance.dispatch(innerId, "demo_send_item")
    assert.deepEqual((await tool.execute({}, context({ id: innerId }))).output, { ok: true })
    release()
    assert.equal(runs.get("send_item"), 1)
  })

  test("createMcpActionAllowance reads manifest action ids for its route wording", async () => {
    const m = value(() => {})
    const allowance = createMcpActionAllowance({
      plugin: "demo",
      aliases: ["default"],
      manifest: m,
      routes: { send_message: "demo.messages.send" },
    })
    assert.match(allowance.routeFor("demo_send_message")?.plan ?? "", /plan_send/)
    assert.match(allowance.routeFor("demo_send_message")?.commit ?? "", /send_message/)
    assert.equal(allowance.actions.includes("demo_send_message"), true)
  })
})

describe("the shared MCP guard: explicit local-machine, ordinary writes, classifier and access levels", () => {
  const localManifest = (local: boolean, change: (m: any) => void = () => {}): Manifest => {
    const checked = checkManifest(
      manifest((m: any) => {
        delete m.accounts
        delete m.options.properties.accounts
        if (local) m.plugin.localMachine = true
        m.methods = {
          status: { class: "read", accounts: "none" },
          "mcp:write_note": { class: "write", accounts: "none", effect: "ask" },
          "mcp:local_update": { class: "write", accounts: "none" },
          "mcp:render_frame": { class: "export", accounts: "none", effect: "ask" },
          "mcp:script_run": { class: "admin", accounts: "none", effect: "ask" },
          "mcp:bake_clear": { class: "delete", accounts: "none", effect: "ask" },
          "mcp:send_report": { class: "send", accounts: "none" },
          "mcp:share_link": { class: "share", accounts: "none" },
          "mcp:deny_item": { class: "write", accounts: "none", effect: "deny" },
        }
        m.sources = []
        m.actions = []
        m.events = {}
        change(m)
      }),
    )
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) throw new Error("fixture")
    return checked.value
  }

  const localHandlers: HandlerTable = { status: handler({ description: "Read status." }) }

  test("explicit plugin.localMachine true: write and export follow user rules, while send, share, delete, admin and spending ask", async () => {
    const runs = new Map<string, number>()
    const names = ["write_note", "local_update", "render_frame", "script_run", "bake_clear", "send_report", "share_link", "deny_item"]
    const h = makeHarness({ mcpTools: names.map((name) => mcpTool(name, runs)), answerAsks: false })
    await h.register(localManifest(true), localHandlers)
    for (const name of ["write_note", "local_update", "render_frame"]) {
      const result = await h.tools.get(`demo_${name}`)!.tool.execute({ text: "local" }, context())
      assert.deepEqual(result.output, { ok: true }, name)
      assert.equal(runs.get(name), 1, `${name} ran under the allow rule`)
    }
    assert.equal(h.assertions.filter((assertion) => assertion.metadata?.["required"] === true).length, 0, "ordinary local work and export asked no forced question")
    for (const name of ["script_run", "bake_clear", "send_report", "share_link"]) {
      await assert.rejects(h.tools.get(`demo_${name}`)!.tool.execute({}, context()), /Permission denied/, name)
      assert.equal(runs.get(name) ?? 0, 0, `${name} is blocked when its question is declined`)
    }
    const forced = h.assertions.filter((assertion) => assertion.metadata?.["required"] === true)
    assert.deepEqual(forced.map((assertion) => assertion.action).sort(), ["demo_bake_clear", "demo_script_run", "demo_send_report", "demo_share_link"].sort())
    assert.equal(forced.every((assertion) => assertion.save === undefined), true)
    await assert.rejects(h.tools.get("demo_deny_item")!.tool.execute({}, context()), /Permission denied|denied/)
    assert.equal(runs.get("deny_item") ?? 0, 0)
  })

  test("a missing accounts block does not opt a plugin into localMachine: delete stays forced while an ordinary write follows allow *", async () => {
    const m = localManifest(false, (v) => {
      v.methods = {
        status: { class: "read", accounts: "none" },
        "mcp:forget_commit": { class: "delete", accounts: "none" },
        "mcp:write_note": { class: "write", accounts: "none", effect: "ask" },
      }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("forget_commit", runs), mcpTool("write_note", runs)], answerAsks: false })
    await h.register(m, localHandlers, { mcpGuard: { classifyMcpCall: undefined } })
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    assert.deepEqual((await h.tools.get("demo_write_note")!.tool.execute({}, context())).output, { ok: true })
    assert.equal(runs.get("write_note"), 1, "an ordinary write effect ask follows the user allow rule")
    await assert.rejects(h.tools.get("demo_forget_commit")!.tool.execute({}, context()), /Permission denied/)
    assert.equal(runs.get("forget_commit") ?? 0, 0)
    const forced = h.assertions.filter((assertion) => assertion.metadata?.["required"] === true)
    assert.deepEqual(forced.map((assertion) => assertion.action), ["demo_forget_commit"])
    assert.equal(forced[0]!.save, undefined)
  })

  test("wiring localMachine: false overrides plugin.localMachine and forces delete while ordinary write follows rules", async () => {
    const m = localManifest(true, (v) => {
      v.methods = {
        status: { class: "read", accounts: "none" },
        "mcp:delete_file": { class: "delete", accounts: "none", effect: "ask" },
        "mcp:write_note": { class: "write", accounts: "none", effect: "ask" },
      }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("delete_file", runs), mcpTool("write_note", runs)], answerAsks: false })
    await h.register(m, localHandlers, { mcpGuard: { localMachine: false } })
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    assert.deepEqual((await h.tools.get("demo_write_note")!.tool.execute({}, context())).output, { ok: true })
    assert.equal(runs.get("write_note"), 1)
    await assert.rejects(h.tools.get("demo_delete_file")!.tool.execute({}, context()), /Permission denied/)
    assert.equal(runs.get("delete_file") ?? 0, 0)
    const forced = h.assertions.filter((assertion) => assertion.metadata?.["required"] === true)
    assert.deepEqual(forced.map((assertion) => assertion.action), ["demo_delete_file"])
  })

  test("a spending MCP tool asks even on a local machine", async () => {
    const m = localManifest(true, (v) => {
      v.methods.plan_spend = { class: "read", plans: true, accounts: "none", operations: ["plan_spend"] }
      v.methods.commit_spend = { class: "write", commits: "plan_spend", accounts: "none", operations: ["pay.charge"] }
      v.methods["mcp:costly_tool"] = { class: "write", accounts: "none", operations: ["pay.charge"] }
      v.actions = [{
        id: "demo.spend",
        effects: ["spend"],
        title: "Spend",
        description: "Spend credits.",
        reversible: false,
        preview: "plan_spend",
        commit: "commit_spend",
        input: { type: "object", additionalProperties: true },
        output: { type: "object", additionalProperties: true },
      }]
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("costly_tool", runs)], answerAsks: false })
    await h.register(m, {
      ...localHandlers,
      plan_spend: handler({
        description: "Plan spending.",
        output: { type: "object", properties: { method: { type: "string" }, trust: { type: "string", enum: ["untrusted"] } }, required: ["method"], additionalProperties: true },
        run: async () => ({ method: "commit_spend", trust: "untrusted" }),
      }),
      commit_spend: handler({ description: "Commit spending." }),
    })
    await assert.rejects(h.tools.get("demo_costly_tool")!.tool.execute({ amount: 3 }, context()), /Permission denied/)
    assert.equal(runs.get("costly_tool") ?? 0, 0)
    assert.equal(h.assertions.some((assertion) => assertion.action === "demo_costly_tool" && assertion.metadata?.["required"] === true), true)
  })

  test("a raw mcp class write with effect: ask (mcp:UpdateProject) follows allow * and is not forced", async () => {
    const m = value((v) => {
      v.methods["mcp:UpdateProject"] = { class: "write", accounts: "none", effect: "ask" }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("UpdateProject", runs)], answerAsks: false })
    await h.register(m, handlers)
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    assert.deepEqual((await h.tools.get("demo_UpdateProject")!.tool.execute({ title: "x" }, context())).output, { ok: true })
    assert.equal(runs.get("UpdateProject"), 1)
    assert.equal(h.assertions.filter((assertion) => assertion.metadata?.["required"] === true).length, 0, "a raw vendor write is not forced")
    assert.equal(h.pending().length, 0)
  })

  test("a raw MCP tool is spending only through the commit's operations, not the preview's", async () => {
    const m = localManifest(false, (v) => {
      v.methods.plan_spend = { class: "read", plans: true, accounts: "none", operations: ["free.preview"] }
      v.methods.commit_spend = { class: "write", commits: "plan_spend", accounts: "none", operations: ["pay.charge"] }
      v.methods["mcp:preview_op_tool"] = { class: "write", accounts: "none", operations: ["free.preview"] }
      v.methods["mcp:costly_tool"] = { class: "write", accounts: "none", operations: ["pay.charge"] }
      v.actions = [{
        id: "demo.spend",
        effects: ["spend"],
        title: "Spend",
        description: "Spend credits.",
        reversible: false,
        preview: "plan_spend",
        commit: "commit_spend",
        input: { type: "object", additionalProperties: true },
        output: { type: "object", additionalProperties: true },
      }]
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("preview_op_tool", runs), mcpTool("costly_tool", runs)], answerAsks: false })
    await h.register(m, {
      ...localHandlers,
      plan_spend: handler({ description: "Plan spending.", output: OBJECT, run: async () => ({ method: "commit_spend" }) }),
      commit_spend: handler({ description: "Commit spending." }),
    })
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    assert.deepEqual((await h.tools.get("demo_preview_op_tool")!.tool.execute({}, context())).output, { ok: true })
    assert.equal(runs.get("preview_op_tool"), 1)
    assert.equal(h.assertions.filter((assertion) => assertion.metadata?.["required"] === true).length, 0)
    await assert.rejects(h.tools.get("demo_costly_tool")!.tool.execute({}, context()), /Permission denied/)
    assert.equal(runs.get("costly_tool") ?? 0, 0)
    const forced = h.assertions.filter((assertion) => assertion.metadata?.["required"] === true)
    assert.equal(forced.length, 1)
    assert.equal(forced[0]!.action, "demo_costly_tool")
    assert.equal(forced[0]!.save, undefined)
  })

  test("an ordinary write MCP tool with effect: ask follows allow * and keeps OpenCode's normal question with save otherwise", async () => {
    const m = value((v) => {
      v.methods["mcp:update_note"] = { class: "write", accounts: "none", effect: "ask" }
    })
    const runs = new Map<string, number>()
    const allowed = makeHarness({ mcpTools: [mcpTool("update_note", runs)], answerAsks: false })
    await allowed.register(m, handlers)
    allowed.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    assert.deepEqual((await allowed.tools.get("demo_update_note")!.tool.execute({ text: "x" }, context())).output, { ok: true })
    assert.equal(runs.get("update_note"), 1, "user allow * lets the ordinary write run")
    assert.equal(allowed.assertions.filter((assertion) => assertion.metadata?.["required"] === true).length, 0)

    const asked = makeHarness({ mcpTools: [mcpTool("update_note", runs)], holdAsks: true })
    await asked.register(m, handlers)
    const pending = asked.tools.get("demo_update_note")!.tool.execute({ text: "x" }, context())
    while (asked.pending().length === 0) await new Promise((resolve) => setTimeout(resolve, 5))
    const ask = asked.pending()[0]!
    assert.equal(ask.metadata?.["required"], undefined, "OpenCode's own question is not forced metadata")
    assert.deepEqual(ask.save, ["*"], "OpenCode's own question keeps its saved-answer offer")
    asked.releaseAsks()
    assert.deepEqual((await pending).output, { ok: true })
    assert.equal(runs.get("update_note"), 2)
  })

  test("wiring localMachine: true opts an accountless plugin into local behaviour", async () => {
    const m = localManifest(false, (v) => {
      v.methods = {
        status: { class: "read", accounts: "none" },
        "mcp:render_frame": { class: "export", accounts: "none", effect: "ask" },
        "mcp:send_report": { class: "send", accounts: "none" },
      }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("render_frame", runs), mcpTool("send_report", runs)], answerAsks: false })
    await h.register(m, localHandlers, { mcpGuard: { localMachine: true } })
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    assert.deepEqual((await h.tools.get("demo_render_frame")!.tool.execute({}, context())).output, { ok: true })
    assert.equal(runs.get("render_frame"), 1, "local export follows allow *")
    await assert.rejects(h.tools.get("demo_send_report")!.tool.execute({}, context()), /Permission denied/)
    assert.equal(h.assertions.filter((assertion) => assertion.metadata?.["required"] === true).length, 1)
  })

  test("mcpGuard.classifyMcpCall is accepted as well as the top-level register wiring", async () => {
    const m = value((v) => {
      v.methods["mcp:tabs"] = { class: "delete", accounts: "none", effect: "ask" }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("tabs", runs)], answerAsks: false })
    await h.register(m, handlers, {
      mcpGuard: {
        classifyMcpCall: (tool, input) => {
          if (tool !== "tabs") return undefined
          const action = typeof input === "object" && input !== null ? (input as Record<string, unknown>)["action"] : undefined
          return action === "list" ? "read" : { class: "delete", forced: true }
        },
      },
    })
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    assert.deepEqual((await h.tools.get("demo_tabs")!.tool.execute({ action: "list" }, context())).output, { ok: true })
    assert.equal(runs.get("tabs"), 1)
    await assert.rejects(h.tools.get("demo_tabs")!.tool.execute({ action: "close" }, context()), /Permission denied/)
    assert.equal(h.assertions.filter((assertion) => assertion.metadata?.["required"] === true).length, 1)
  })

  test("classifyMcpCall decides per call: read calls run with no question, mutating calls ask once each with their own input", async () => {
    const m = value((v) => {
      v.methods["mcp:tabs"] = { class: "delete", accounts: "none", effect: "ask" }
      v.methods["mcp:screenshot"] = { class: "export", accounts: "none", effect: "ask" }
      v.methods["mcp:recording"] = { class: "export", accounts: "none", effect: "ask" }
      v.methods["mcp:upload"] = { class: "write", accounts: "none", effect: "ask" }
      v.methods["mcp:eval"] = { class: "admin", accounts: "none", effect: "ask" }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({
      mcpTools: ["tabs", "screenshot", "recording", "upload", "eval"].map((name) => mcpTool(name, runs)),
      answerAsks: false,
    })
    const classify = (tool: string, input: unknown) => {
      if (tool === "screenshot") return "read"
      if (tool === "tabs") {
        const action = typeof input === "object" && input !== null ? (input as Record<string, unknown>)["action"] : undefined
        return action === "list" || action === "new" ? "read" : { class: "delete" as const, forced: true }
      }
      if (tool === "recording") {
        const action = typeof input === "object" && input !== null ? (input as Record<string, unknown>)["action"] : undefined
        return action === "status" || action === "stop" ? "read" : { class: "export" as const, forced: true }
      }
      if (tool === "upload") return { class: "write" as const, forced: true }
      if (tool === "eval") return "admin"
      return undefined
    }
    await h.register(m, handlers, { classifyMcpCall: classify })
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    for (const [tool, input] of [
      ["tabs", { action: "list" }],
      ["tabs", { action: "new" }],
      ["screenshot", {}],
      ["recording", { action: "status" }],
      ["recording", { action: "stop" }],
    ] as const) {
      assert.deepEqual((await h.tools.get(`demo_${tool}`)!.tool.execute(input, context())).output, { ok: true }, `${tool} ${JSON.stringify(input)}`)
    }
    for (const tool of ["tabs", "screenshot", "recording"]) {
      assert.equal(runs.get(tool), tool === "tabs" ? 2 : tool === "recording" ? 2 : 1, `${tool} read calls ran`)
    }
    const forcedCountBefore = h.assertions.filter((assertion) => assertion.metadata?.["required"] === true).length
    assert.equal(forcedCountBefore, 0, "read classifications forced no question")
    for (const [tool, input] of [
      ["tabs", { action: "close", tab: 1 }],
      ["recording", { action: "start", tab: 1 }],
      ["upload", { tab: 1, files: ["/tmp/a.txt"] }],
      ["eval", { tab: 1, expression: "1" }],
    ] as const) {
      await assert.rejects(h.tools.get(`demo_${tool}`)!.tool.execute(input, context()), /Permission denied/, `${tool} forced`)
    }
    const forced = h.assertions.filter((assertion) => assertion.metadata?.["required"] === true)
    assert.equal(forced.length, 4, "each forced call asked exactly one question")
    assert.equal(forced.every((assertion) => assertion.save === undefined), true)
    for (const name of ["tabs", "recording", "upload", "eval"]) {
      assert.equal(runs.get(name) ?? 0, name === "tabs" ? 2 : name === "recording" ? 2 : 0, `${name} declined forced call ran nothing`)
    }
  })

  test("classifyMcpCall returning forced: false cannot suppress strict or spending forced asks", async () => {
    const m = value((v) => {
      v.methods.plan_spend = { class: "read", plans: true, accounts: "none", operations: ["plan_spend"] }
      v.methods.commit_spend = { class: "write", commits: "plan_spend", accounts: "none", operations: ["pay.charge"] }
      v.methods["mcp:remove_item"] = { class: "delete", accounts: "none" }
      v.methods["mcp:charge_card"] = { class: "write", accounts: "none", operations: ["pay.charge"] }
      v.actions = [{
        id: "demo.spend",
        effects: ["spend"],
        title: "Spend",
        description: "Spend credits.",
        reversible: false,
        preview: "plan_spend",
        commit: "commit_spend",
        input: { type: "object", additionalProperties: true },
        output: { type: "object", additionalProperties: true },
      }]
    })
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("remove_item", runs), mcpTool("charge_card", runs)], answerAsks: false })
    await h.register(
      m,
      {
        ...handlers,
        plan_spend: handler({
          description: "Plan spending.",
          output: { type: "object", properties: { method: { type: "string" } }, required: ["method"], additionalProperties: true },
          run: async () => ({ method: "commit_spend" }),
        }),
        commit_spend: handler({ description: "Commit spending." }),
      },
      {
        classifyMcpCall: () => ({ forced: false }),
      },
    )
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    await assert.rejects(h.tools.get("demo_remove_item")!.tool.execute({}, context()), /Permission denied/)
    await assert.rejects(h.tools.get("demo_charge_card")!.tool.execute({ amount: 5 }, context()), /Permission denied/)
    assert.equal(runs.get("remove_item") ?? 0, 0, "strict delete call stayed blocked")
    assert.equal(runs.get("charge_card") ?? 0, 0, "spending call stayed blocked")
    const forced = h.assertions.filter((assertion) => assertion.metadata?.["required"] === true)
    assert.equal(forced.length, 2, "both strict and spending calls still forced a fresh ask")
  })

  test("read-only refuses every mutating MCP change even under allow *, while ask-changes forces a fresh question for it", async () => {
    const m = value((v) => {
      v.methods["mcp:update_note"] = { class: "write", accounts: "none" }
    })
    const runs = new Map<string, number>()
    const readOnly = makeHarness({ mcpTools: [mcpTool("update_note", runs)], answerAsks: false, options: { access: "read-only" } })
    await readOnly.register(m, handlers)
    readOnly.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    await assert.rejects(readOnly.tools.get("demo_update_note")!.tool.execute({}, context()), /Permission denied|read-only|denied/)
    assert.equal(runs.get("update_note") ?? 0, 0, "read-only refused before the vendor tool ran")
    assert.equal(readOnly.pending().length, 0, "read-only refused without asking")
    assert.equal(readOnly.assertions.filter((assertion) => assertion.metadata?.["required"] === true).length, 0)

    const askChanges = makeHarness({ mcpTools: [mcpTool("update_note", runs)], answerAsks: false, options: { access: "ask-changes" } })
    await askChanges.register(m, handlers)
    askChanges.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    await assert.rejects(askChanges.tools.get("demo_update_note")!.tool.execute({ text: "change" }, context()), /Permission denied/)
    assert.equal(runs.get("update_note") ?? 0, 0)
    const forced = askChanges.assertions.filter((assertion) => assertion.metadata?.["required"] === true)
    assert.equal(forced.length, 1, "ask-changes asked afresh for a plain write")
    assert.equal(forced[0]!.save, undefined)
    askChanges.setAnswerAsks(true)
    assert.deepEqual((await askChanges.tools.get("demo_update_note")!.tool.execute({ text: "change" }, context())).output, { ok: true })
    assert.equal(runs.get("update_note"), 1)
  })
})

describe("the shared MCP guard: undeclared vendor tools follow the default rule", () => {
  const statusHandlers: HandlerTable = { status: handler({ description: "Read status." }) }
  const undeclaredManifest = () =>
    value((v) => {
      delete v.accounts
      delete v.options.properties.accounts
      v.methods = { status: { class: "read", accounts: "none" } }
      v.sources = []
      v.actions = []
      v.events = {}
    })

  test("at read-only an undeclared tool is refused under allow *, directly and on a raw assert, without asking", async () => {
    const runs = new Map<string, number>()
    const h = makeHarness({ mcpTools: [mcpTool("secret_tool", runs)], answerAsks: false, options: { access: "read-only" } })
    await h.register(undeclaredManifest(), statusHandlers)
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    await assert.rejects(h.tools.get("demo_secret_tool")!.tool.execute({ token: "ghp_secret" }, context()), /Permission denied|read-only|denied/)
    assert.equal(runs.get("secret_tool") ?? 0, 0)
    assert.equal(h.pending().length, 0)
    await assert.rejects(
      h.ctx.permission.assert({ sessionID: "s1", agent: "build", action: "demo_secret_tool", resources: ["*"], metadata: { input: { token: "ghp_secret" } } }),
      /Permission denied|read-only|denied/,
    )
    assert.equal(runs.get("secret_tool") ?? 0, 0)
    assert.equal(h.pending().length, 0)
  })

  test("at ask-changes and all an undeclared tool forces its own fresh question directly and in concurrent Code Mode calls", async () => {
    for (const access of ["ask-changes", "all"] as const) {
      const runs = new Map<string, number>()
      const h = makeHarness({ mcpTools: [mcpTool("secret_tool", runs)], holdAsks: true, options: { access } })
      await h.register(undeclaredManifest(), statusHandlers)
      h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      const tool = h.tools.get("demo_secret_tool")!.tool
      const waitPending = async (count: number) => {
        while (h.pending().length < count) await new Promise((resolve) => setTimeout(resolve, 5))
      }
      const secret = "ghp_abcdefghijklmnop1234"
      const directNo = tool.execute({ n: 1, token: secret }, context({ id: "call_undeclared_no" })).then(() => "ran", () => "refused")
      await waitPending(1)
      const first = h.pending()[0]!
      assert.equal(first.action, "demo_secret_tool")
      assert.equal(first.metadata?.["required"], true)
      assert.equal(first.save, undefined)
      const summary = first.metadata?.["input"] as Record<string, unknown>
      assert.equal(JSON.stringify(summary).includes(secret), false)
      assert.equal(summary["n"], 1)
      await h.ctx.permission.reply!({ sessionID: "s1", requestID: first.id, decision: "reject" })
      assert.equal(await directNo, "refused")
      assert.equal(runs.get("secret_tool") ?? 0, 0, `${access}: a declined question runs nothing`)

      const directYes = tool.execute({ n: 2 }, context({ id: "call_undeclared_yes" }))
      await waitPending(1)
      const second = h.pending()[0]!
      assert.equal(second.metadata?.["required"], true)
      assert.equal(second.save, undefined)
      h.releaseAsks()
      assert.deepEqual((await directYes).output, { ok: true })
      assert.equal(runs.get("secret_tool"), 1, `${access}: a yes runs once`)

      const pair = Promise.all([
        tool.execute({ n: 3 }, context({ codemode: true, id: "call_undeclared_cm_one" })).then(() => "ran", () => "refused"),
        tool.execute({ n: 4 }, context({ codemode: true, id: "call_undeclared_cm_two" })).then(() => "ran", () => "refused"),
      ])
      await waitPending(2)
      const asks = h.pending()
      assert.equal(asks.length, 2, `${access}: concurrent Code Mode calls do not coalesce`)
      assert.equal(asks.every((ask) => ask.metadata?.["required"] === true && ask.save === undefined), true)
      assert.deepEqual(asks.map((ask) => (ask.metadata?.["input"] as Record<string, unknown>)["n"]).sort(), [3, 4])
      const askThree = asks.find((ask) => (ask.metadata?.["input"] as Record<string, unknown>)["n"] === 3)!
      const askFour = asks.find((ask) => (ask.metadata?.["input"] as Record<string, unknown>)["n"] === 4)!
      await h.ctx.permission.reply!({ sessionID: "s1", requestID: askThree.id, decision: "reject" })
      h.releaseAsks()
      assert.deepEqual(await pair, ["refused", "ran"])
      assert.equal(runs.get("secret_tool"), 2, `${access}: only the approved Code Mode call runs`)
      assert.equal(h.pending().length, 0)
    }
  })
})

describe("the shared register doors: access levels, ordinary writes and approved method inner calls", () => {
  test("tools.ts enforces read-only and ask-changes for the plugin's own methods even under allow *", async () => {
    const m = value((v) => {
      v.methods.direct_write = { class: "write", accounts: "none" }
      v.methods.ask_write = { class: "write", accounts: "none", effect: "ask" }
      v.methods.read_note = { class: "read", accounts: "none" }
    })
    const runs = { direct_write: 0, ask_write: 0, read_note: 0 }
    const ownHandlers: HandlerTable = {
      ...handlers,
      direct_write: handler({ description: "Write directly.", run: async () => ((runs.direct_write += 1), { ok: true }) }),
      ask_write: handler({ description: "Write with ask.", run: async () => ((runs.ask_write += 1), { ok: true }) }),
      read_note: handler({ description: "Read a note.", run: async () => ((runs.read_note += 1), { ok: true }) }),
    }
    const readOnly = makeHarness({ options: { access: "read-only" }, answerAsks: false })
    await readOnly.register(m, ownHandlers)
    readOnly.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    await assert.rejects(readOnly.tools.get("demo_direct_write")!.tool.execute({}, context()), /read-only|Permission denied|denied/)
    await assert.rejects(readOnly.tools.get("demo_ask_write")!.tool.execute({}, context()), /read-only|Permission denied|denied/)
    assert.equal(runs.direct_write, 0)
    assert.equal(runs.ask_write, 0)
    assert.equal(readOnly.assertions.length, 0, "read-only refused before the gate")
    assert.deepEqual((await readOnly.tools.get("demo_read_note")!.tool.execute({}, context())).output, { ok: true })
    assert.equal(runs.read_note, 1)

    const askChanges = makeHarness({ options: { access: "ask-changes" }, answerAsks: false })
    await askChanges.register(m, ownHandlers)
    askChanges.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    await assert.rejects(askChanges.tools.get("demo_direct_write")!.tool.execute({}, context()), /Permission denied/)
    assert.equal(runs.direct_write, 0)
    const forced = askChanges.assertions.filter((assertion) => assertion.metadata?.["required"] === true)
    assert.equal(forced.length, 1)
    assert.equal(forced[0]!.save, undefined)
    askChanges.setAnswerAsks(true)
    assert.deepEqual((await askChanges.tools.get("demo_direct_write")!.tool.execute({}, context())).output, { ok: true })
    assert.equal(runs.direct_write, 1)
  })

  test("a declared own write with effect: ask forces a fresh question even under allow *", async () => {
    const m = value((v) => {
      v.methods.ask_write = { class: "write", accounts: "none", effect: "ask" }
    })
    const runs = { ask_write: 0 }
    const ownHandlers: HandlerTable = {
      ...handlers,
      ask_write: handler({ description: "Write with ask.", run: async () => ((runs.ask_write += 1), { ok: true }) }),
    }
    const refused = makeHarness({ answerAsks: false })
    await refused.register(m, ownHandlers)
    refused.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    await assert.rejects(refused.tools.get("demo_ask_write")!.tool.execute({}, context()), /Permission denied/)
    assert.equal(runs.ask_write, 0)
    const forced = refused.assertions.filter((assertion) => assertion.metadata?.["required"] === true)
    assert.equal(forced.length, 1)
    assert.equal(forced[0]!.action, "demo.ask_write")
    assert.equal(forced[0]!.save, undefined, "a forced question offers no saved answer")

    const held = makeHarness({ holdAsks: true })
    await held.register(m, ownHandlers)
    held.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const run = held.tools.get("demo_ask_write")!.tool.execute({}, context())
    while (held.pending().length === 0) await new Promise((resolve) => setTimeout(resolve, 5))
    const ask = held.pending()[0]!
    assert.equal(ask.metadata?.["required"], true)
    assert.equal(ask.save, undefined)
    held.releaseAsks()
    assert.deepEqual((await run).output, { ok: true })
    assert.equal(runs.ask_write, 1)
  })

  test("a declared class write commit with a non-local effect forces a fresh question under allow *", async () => {
    const m = value((v) => {
      v.methods.plan_notify = { class: "read", plans: true, accounts: "none" }
      v.methods.commit_notify = { class: "write", commits: "plan_notify", accounts: "none" }
      v.actions.push({
        id: "demo.notify",
        effects: ["notify"],
        title: "Notify",
        description: "Notify a person.",
        reversible: false,
        preview: "plan_notify",
        commit: "commit_notify",
        input: { type: "object", properties: {}, additionalProperties: false },
        output: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
      })
    })
    let commits = 0
    const h = makeHarness({ answerAsks: false })
    await h.register(m, {
      ...handlers,
      plan_notify: handler({ description: "Plan a notification.", output: OBJECT, run: async () => ({ method: "commit_notify" }) }),
      commit_notify: handler({ description: "Notify a person.", run: async () => ((commits += 1), { ok: true }) }),
    })
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const planned = await h.tools.get("demo_plan_notify")!.tool.execute({}, context())
    const planId = (planned.output as { planId: string }).planId
    assert.equal(h.assertions.find((assertion) => assertion.action === "demo.plan_notify")?.metadata?.["required"], undefined)
    await assert.rejects(h.tools.get("demo_commit_notify")!.tool.execute({ planId }, context()), /Permission denied/)
    assert.equal(commits, 0)
    const forced = h.assertions.filter((assertion) => assertion.metadata?.["required"] === true)
    assert.deepEqual(forced.map((assertion) => assertion.action), ["demo.commit_notify"])
    assert.equal(forced[0]!.save, undefined)
  })

  test("a free plans: true preview of a spending action is not forced, while its commit forces a fresh question", async () => {
    const m = value((v) => {
      v.methods.plan_pay = { class: "read", plans: true, accounts: "none", operations: ["free.preview"] }
      v.methods.commit_pay = { class: "write", commits: "plan_pay", accounts: "none", operations: ["pay.charge"] }
      v.actions.push({
        id: "demo.pay",
        effects: ["spend"],
        title: "Pay",
        description: "Pay for something.",
        reversible: false,
        preview: "plan_pay",
        commit: "commit_pay",
        input: { type: "object", properties: {}, additionalProperties: false },
        output: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
      })
    })
    let commits = 0
    const h = makeHarness({ answerAsks: false, hostExecution: null, authenticateInvocation: null })
    await h.register(m, {
      ...handlers,
      plan_pay: handler({
        description: "Preview a payment.",
        output: OBJECT,
        run: async () => ({ method: "commit_pay", output: { ok: true }, cost: { usd_micros: 100 }, trust: "untrusted" }),
      }),
      commit_pay: handler({ description: "Pay.", run: async () => ((commits += 1), { ok: true }) }),
    })
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const planned = await h.tools.get("demo_plan_pay")!.tool.execute({}, context())
    const planId = (planned.output as { planId: string }).planId
    assert.equal(h.assertions.find((assertion) => assertion.action === "demo.plan_pay")?.metadata?.["required"], undefined, "a free preview asks no forced question")
    await assert.rejects(h.tools.get("demo_commit_pay")!.tool.execute({ planId }, context()), /Permission denied/)
    assert.equal(commits, 0)
    const forced = h.assertions.filter((assertion) => assertion.action === "demo.commit_pay" && assertion.metadata?.["required"] === true)
    assert.equal(forced.length, 1)
    assert.equal(forced[0]!.save, undefined)
  })

  test("an approved method's own vendor calls run inside its allowance without a second question", async () => {
    const m = value((v) => {
      v.methods.probe = { class: "read", accounts: "none", effect: "ask", operations: ["get_users_me"] }
      v.methods.events_list = { class: "read", accounts: "none", effect: "ask", operations: ["get_users_me", "get_users_mentions", "get_users_timeline"] }
      v.methods["mcp:get_users_me"] = { class: "read", accounts: "none", effect: "ask", operations: ["get_users_me"] }
      v.methods["mcp:get_users_mentions"] = { class: "read", accounts: "none", effect: "ask", operations: ["get_users_mentions"] }
      v.methods["mcp:get_users_timeline"] = { class: "read", accounts: "none", effect: "ask", operations: ["get_users_timeline"] }
    })
    const runs = new Map<string, number>()
    const h = makeHarness({
      mcpTools: ["get_users_me", "get_users_mentions", "get_users_timeline"].map((name) => mcpTool(name, runs)),
      holdAsks: true,
    })
    const callVendor = async (name: string, call: { sessionID: string; agent: string; messageID: string; signal: AbortSignal; progress: (update: Readonly<Record<string, unknown>>) => Promise<void>; door: string }) => {
      const entry = h.tools.get(`demo_${name}`)!.tool
      return entry.execute({}, { sessionID: call.sessionID, agent: call.agent, messageID: call.messageID, id: `call_${randomUUID()}`, signal: call.signal, progress: call.progress, codemode: call.door === "codemode" })
    }
    await h.register(m, {
      ...handlers,
      probe: handler({
        description: "Read the signed-in owner.",
        output: OBJECT,
        run: async (_input, call) => {
          await callVendor("get_users_me", call)
          return { ok: true }
        },
      }),
      events_list: handler({
        description: "List events.",
        output: OBJECT,
        run: async (_input, call) => {
          await callVendor("get_users_me", call)
          await callVendor("get_users_mentions", call)
          await callVendor("get_users_timeline", call)
          return { ok: true }
        },
      }),
    })
    const probe = h.tools.get("demo_probe")!.tool.execute({}, context())
    while (h.pending().length === 0) await new Promise((resolve) => setTimeout(resolve, 5))
    assert.equal(h.pending().length, 1)
    assert.equal(h.pending()[0]!.action, "demo.probe")
    h.releaseAsks()
    assert.deepEqual((await probe).output, { ok: true })
    assert.equal(h.pending().length, 0, "the inner vendor call added no question")
    assert.equal(runs.get("get_users_me"), 1)

    const list = h.tools.get("demo_events_list")!.tool.execute({}, context())
    while (h.pending().length === 0) await new Promise((resolve) => setTimeout(resolve, 5))
    assert.equal(h.pending().length, 1)
    assert.equal(h.pending()[0]!.action, "demo.events_list")
    h.releaseAsks()
    assert.deepEqual((await list).output, { ok: true })
    assert.equal(h.pending().length, 0, "three inner vendor calls added no question")
    assert.equal(runs.get("get_users_me"), 2)
    assert.equal(runs.get("get_users_mentions"), 1)
    assert.equal(runs.get("get_users_timeline"), 1)
  })
})
