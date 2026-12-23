import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { describe, test } from "node:test"
import { sessionRules } from "../src/access.ts"
import { EVENTS_LIST_INPUT_SCHEMA, eventsListResult, makeEvent, PAGE_SCHEMA } from "../src/events.ts"
import { signGrant } from "../src/grant.ts"
import { manifestHash, checkManifest, type Manifest } from "../src/manifest.ts"
import { assertHost, DECLINED_NEXT_STEP, methodEntries, refusal, RegisterError, register, type HandlerTable, type MethodHandler } from "../src/register.ts"
import { PLAN_MAX_BYTES } from "../src/register/plans.ts"
import { makeRpcHost, RpcDeclaredFailure, RpcFailure } from "./support/rpc-host.ts"
import { agentRules, makeHarness } from "./support/register-context.ts"
import { manifest } from "./support/manifest.ts"

const value = (change: (m: any) => void): Manifest => {
  const checked = checkManifest(manifest(change))
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
}

const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const
const OBJECT = { type: "object", additionalProperties: true } as const
const OK = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false } as const
const SENT = { type: "object", properties: { sent: { type: "boolean" } }, required: ["sent"], additionalProperties: false } as const
const TEXT = {
  type: "object",
  properties: { content: { type: "string" }, metadata: { type: "object", additionalProperties: true } },
  required: ["content"],
  additionalProperties: false,
} as const

const demo = value((m) => {})

const handler = (over: Partial<MethodHandler> = {}): MethodHandler => ({
  description: "A method.",
  input: EMPTY,
  output: OBJECT,
  run: async () => ({}),
  ...over,
})

function handlers(over: Partial<Record<string, MethodHandler>> = {}): HandlerTable {
  return {
    status: handler({ description: "Read the plugin's status.", output: OK, run: async () => ({ ok: true }) }),
    probe: handler({ description: "Read the signed-in owner.", run: async (_input, call) => ({ account: call.account, owner: "owner" }) }),
    events_list: handler({
      description: "List events.",
      input: { type: "object", properties: { cursor: { type: "string" } }, additionalProperties: false },
      run: async (input, call) => ({ account: call.account, cursor: input["cursor"] ?? null }),
    }),
    events_detail: handler({ description: "Read one event's detail." }),
    list_channels: handler({ description: "List channels." }),
    plan_send: handler({ description: "Dry-run a send.", run: async () => ({ method: "send_message" }) }),
    send_message: handler({ description: "Send a message.", output: SENT, run: async () => ({ sent: true }) }),
    ...over,
  }
}

/** Make a plan through RPC and return its id; a commit may only use a plan this instance recorded. */
const planId = async (h: ReturnType<typeof makeHarness>, account?: string): Promise<string> => {
  const result = (await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: account === undefined ? {} : { account } })) as { planId: string }
  return result.planId
}

const context = (over: Record<string, unknown> = {}) => ({
  sessionID: "s1",
  agent: "build",
  messageID: "msg_1",
  id: "call_1",
  signal: new AbortController().signal,
  progress: async () => {},
  ...over,
})

describe("register: the tool table", () => {
  test("one tool per declared method, in the plugin's namespace, with its permission action", async () => {
    const h = makeHarness()
    const registration = await register(h.ctx, demo, handlers())
    const declared = Object.keys(demo.methods).filter((method) => !method.startsWith("mcp:"))
    assert.equal(h.tools.size, declared.length)
    for (const method of declared) {
      const tool = h.tools.get(`demo_${method}`)
      assert.ok(tool, method)
      assert.deepEqual(tool.tool.options, { namespace: "demo", permission: `demo.${method}`, codemode: true })
    }
    assert.deepEqual(h.namespaces, [{ name: "demo", description: demo.plugin.summary }])
    assert.equal(h.rpc.count("demo"), 1, "one RPC registration")
    await registration.dispose()
    assert.equal(h.tools.size, 0)
    assert.equal(h.rpc.count("demo"), 0)
  })

  test("pinned marks the one method Code Mode may send every turn", async () => {
    const own = value((m) => {
      m.methods["search"] = { class: "read", accounts: "none", pinned: true }
    })
    const h = makeHarness()
    await register(h.ctx, own, handlers({ search: handler() }))
    assert.deepEqual(h.tools.get("demo_search")!.tool.options["codemode"], { pinned: true })
    assert.deepEqual(h.tools.get("demo_status")!.tool.options["codemode"], true)
  })

  test("a declared method with no handler, a handler with no declaration, and a handler for mcp:* are refused", async () => {
    await assert.rejects(register(makeHarness().ctx, demo, {} as HandlerTable), /UNAVAILABLE: .*status is declared but has no handler/)
    const extra = handlers({ not_declared: handler() })
    await assert.rejects(register(makeHarness().ctx, demo, extra), /UNAVAILABLE: .*not_declared.*does not declare/)
    const mcp = handlers({ "mcp:*": handler() })
    await assert.rejects(register(makeHarness().ctx, demo, mcp), /OPTIONS_INVALID: .*pass-through MCP method/)
  })

  test("an ambiguous action commit and action references without actual handlers are refused", async () => {
    const duplicate = manifest((m) => {
      m.actions.push({ ...m.actions[0], id: "demo.messages.resend" })
    })
    await assert.rejects(register(makeHarness().ctx, duplicate, handlers()), /capabilities.*each commit belongs to one action/)
    const missingHandler = Object.fromEntries(Object.entries(handlers()).filter(([name]) => name !== "send_message")) as HandlerTable
    assert.throws(() => methodEntries(demo, missingHandler), /UNAVAILABLE: .*send_message is declared but has no handler/)
    const passThrough = manifest((m) => {
      m.actions[0].commit = "mcp:send"
    })
    assert.throws(() => methodEntries(passThrough, handlers()), /OPTIONS_INVALID: .*not a callable plugin method with a handler/)
  })

  test("the handler table is read by own entries only, while a legitimate own constructor entry works", async () => {
    const own = value((m) => {
      m.methods["constructor"] = { class: "read", accounts: "none" }
    })
    assert.throws(() => methodEntries(own, handlers()), /UNAVAILABLE: .*constructor is declared but has no handler/)
    const inherited = Object.create(handlers()) as HandlerTable
    assert.throws(() => methodEntries(demo, inherited), /UNAVAILABLE: .*status is declared but has no handler/)
    const ownConstructor = Object.fromEntries([...Object.entries(handlers()), ["constructor", handler()]]) as HandlerTable
    assert.ok(methodEntries(own, ownConstructor).some((entry) => entry.name === "constructor"))
    const withMcp = value((m) => {
      m.methods["mcp:list_files"] = { class: "read" }
    })
    assert.equal(methodEntries(withMcp, handlers()).some((entry) => entry.name === "mcp:list_files"), false)
    assert.throws(() => methodEntries(withMcp, handlers({ "mcp:list_files": handler() })), /OPTIONS_INVALID: .*pass-through MCP method/)
    await assert.rejects(register(makeHarness().ctx, own, handlers()), /UNAVAILABLE: .*constructor is declared but has no handler/)
  })
})

describe("register: input, account and output", () => {
  test("a tool runs its handler and validates the answer", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers())
    const result = await h.tools.get("demo_status")!.tool.execute({}, context())
    assert.deepEqual(result.output, { ok: true })
    assert.equal(result.content, '{"ok":true}')
  })

  test("a handler may answer { content, metadata }: the tool keeps the text and the metadata", async () => {
    const h = makeHarness()
    const answer = { content: "Ana sent two messages.", metadata: { messages: { count: 2 } } }
    await register(
      h.ctx,
      demo,
      handlers({
        events_list: handler({
          input: { type: "object", properties: { cursor: { type: "string" } }, additionalProperties: false },
          output: TEXT,
          run: async (input) => (input["cursor"] === "plain" ? { content: "The inbox is empty." } : answer),
        }),
      }),
    )
    const result = await h.tools.get("demo_events_list")!.tool.execute({}, context())
    assert.deepEqual(result.output, answer, "the method's answer is still the tool's output")
    assert.equal(result.content, "Ana sent two messages.")
    assert.deepEqual(result.metadata, { messages: { count: 2 } })

    const plain = await h.tools.get("demo_events_list")!.tool.execute({ cursor: "plain" }, context())
    assert.deepEqual(plain.output, { content: "The inbox is empty." })
    assert.equal(plain.content, "The inbox is empty.")
    assert.equal(plain.metadata, undefined, "metadata stays optional")
  })

  test("an object that is not exactly { content, metadata } keeps the JSON text", async () => {
    const h = makeHarness()
    const answer = { content: "Ana sent two messages.", label: "inbox" }
    await register(h.ctx, demo, handlers({ events_list: handler({ output: OBJECT, run: async () => answer }) }))
    const result = await h.tools.get("demo_events_list")!.tool.execute({}, context())
    assert.equal(result.content, JSON.stringify(answer))
    assert.equal(result.metadata, undefined)
  })

  test("a refused call never turns a { content, metadata } answer into a tool result", async () => {
    const h = makeHarness()
    let ran = false
    await register(
      h.ctx,
      demo,
      handlers({
        events_list: handler({
          output: TEXT,
          run: async () => {
            ran = true
            return { content: "The handler ran." }
          },
        }),
      }),
    )
    h.sessions.get("s1")!.permissions = [{ action: "demo.events_list", resource: "*", effect: "deny" }]
    await assert.rejects(h.tools.get("demo_events_list")!.tool.execute({}, context()), /PERMISSION_DENIED/)
    assert.equal(ran, false, "the gate refused the call before the handler ran")
  })

  test("the account resolves through accounts; required, unknown and forbidden accounts are contract refusals", async () => {
    const h = makeHarness({ options: { accounts: { work: {}, personal: {} } } })
    await register(h.ctx, demo, handlers())
    await assert.rejects(h.tools.get("demo_events_list")!.tool.execute({}, context()), /ACCOUNT_REQUIRED: .*Next step: Pass account, one of: work, personal\./)
    const result = await h.tools.get("demo_events_list")!.tool.execute({ account: "work" }, context())
    assert.deepEqual(result.output, { account: "work", cursor: null })
    await assert.rejects(h.tools.get("demo_events_list")!.tool.execute({ account: "family" }, context()), /ACCOUNT_UNKNOWN: this plugin has no account "family"/)
    await assert.rejects(h.tools.get("demo_status")!.tool.execute({ account: "work" }, context()), /INPUT_INVALID: status takes no account/)
  })

  test("a method declared accounts none runs as default with two aliases, and takes no account", async () => {
    const h = makeHarness({ options: { accounts: { work: {}, personal: {} } } })
    const own = handlers({ status: handler({ description: "Read the plugin's status.", output: OBJECT, run: async (_input, call) => ({ account: call.account }) }) })
    await register(h.ctx, demo, own)
    const result = await h.tools.get("demo_status")!.tool.execute({}, context())
    assert.deepEqual(result.output, { account: "default" })
    await assert.rejects(h.tools.get("demo_status")!.tool.execute({ account: "work" }, context()), /INPUT_INVALID: status takes no account/)
    await assert.rejects(h.tools.get("demo_events_list")!.tool.execute({}, context()), /ACCOUNT_REQUIRED: .*Next step: Pass account, one of: work, personal\./)
  })

  test("an input outside the handler's schema is INPUT_INVALID", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers())
    await assert.rejects(h.tools.get("demo_events_list")!.tool.execute({ cursor: 7 }, context()), /INPUT_INVALID: .*cursor/)
    await assert.rejects(h.tools.get("demo_events_list")!.tool.execute({ anything: true }, context()), /INPUT_INVALID: .*anything/)
  })

  test("an answer outside the handler's schema is SCHEMA_VIOLATION", async () => {
    const own = value((m) => {
      m.methods["broken"] = { class: "read", accounts: "none" }
    })
    const h = makeHarness()
    await register(h.ctx, own, handlers({ broken: handler({ output: OK, run: async () => ({ ok: "yes" }) }) }))
    await assert.rejects(h.tools.get("demo_broken")!.tool.execute({}, context()), /SCHEMA_VIOLATION: .*ok/)
  })

  test("a plan answer carries the register-minted planId and the preview fields; a commit takes only the planId and no account", async () => {
    const h = makeHarness()
    await register(
      h.ctx,
      demo,
      handlers({
        plan_send: handler({
          run: async () => ({ method: "send_message", output: { text: "hi" }, reaches: [{ id: "person:ana", label: "Ana" }], changes: ["sends one message"], cost: { usd: 0 }, trust: "untrusted" }),
        }),
      }),
    )
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const output = plan.output as Record<string, unknown>
    assert.match(output["planId"] as string, /^[A-Za-z0-9_-]+$/)
    assert.ok(Buffer.from(output["planId"] as string, "base64url").length >= 16, "the register mints at least 128 random bits")
    assert.deepEqual(output, {
      planId: output["planId"],
      method: "send_message",
      output: { text: "hi" },
      reaches: [{ id: "person:ana", label: "Ana" }],
      changes: ["sends one message"],
      cost: { usd: 0 },
      trust: "untrusted",
    })
    const minted = output["planId"] as string
    const sent = await h.tools.get("demo_send_message")!.tool.execute({ planId: minted }, context())
    assert.deepEqual(sent.output, { sent: true })
    await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId: minted, text: "x" }, context()), /PLAN_INVALID: .*only \{ planId \}/)
    await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId: minted, account: "work" }, context()), /PLAN_INVALID: .*takes only \{ planId \}; the grant names the account/)
    await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ text: "x" }, context()), /PLAN_INVALID: .*only \{ planId \}/)
  })

  test("a handler may not mint its own planId; the register mints it and keeps the full answer for call.plan", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers({ plan_send: handler({ run: async () => ({ planId: "plan-1", method: "send_message" }) }) }))
    await assert.rejects(h.tools.get("demo_plan_send")!.tool.execute({}, context()), /PLAN_INVALID: .*must not answer a planId.*mints it/)

    let planned: unknown
    const record = makeHarness()
    await register(
      record.ctx,
      demo,
      handlers({
        plan_send: handler({ run: async () => ({ method: "send_message", note: "private" }) }),
        send_message: handler({ output: SENT, run: async (_input, call) => { planned = call.plan; return { sent: true } } }),
      }),
    )
    const plan = await record.tools.get("demo_plan_send")!.tool.execute({}, context())
    const minted = (plan.output as { planId: string }).planId
    assert.equal(Object.hasOwn(plan.output as object, "note"), false, "private plan data is not published")
    assert.deepEqual((await record.tools.get("demo_send_message")!.tool.execute({ planId: minted }, context())).output, { sent: true })
    assert.deepEqual(planned, { method: "send_message", note: "private" }, "the commit receives the plan handler's full answer as call.plan")
  })

  test("a commit's own input schema is not used: the contract's { planId } is, and replay returns the first result without re-executing", async () => {
    const h = makeHarness()
    let calls = 0
    await register(h.ctx, demo, handlers({ send_message: handler({ input: {}, output: SENT, run: async () => { calls += 1; return { sent: true } } }) }))
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (plan.output as { planId: string }).planId
    assert.deepEqual((await h.tools.get("demo_send_message")!.tool.execute({ planId }, context())).output, { sent: true })
    assert.deepEqual((await h.tools.get("demo_send_message")!.tool.execute({ planId }, context())).output, { sent: true })
    assert.equal(calls, 1)
  })

  test("a commit runs as the plan's account: a deny on personal is not skipped", async () => {
    const h = makeHarness({ options: { accounts: { work: {}, personal: {} } } })
    let sent = 0
    await register(
      h.ctx,
      demo,
      handlers({
        plan_send: handler({ run: async () => ({ method: "send_message" }) }),
        send_message: handler({ output: SENT, run: async () => { sent += 1; return { sent: true } } }),
      }),
    )
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "personal:*", effect: "deny" }]
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({ account: "personal" }, context())
    const planId = (plan.output as { planId: string }).planId
    assert.equal((plan.output as { method: string }).method, "send_message")
    await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId }, context()), /PERMISSION_DENIED/)
    assert.equal(sent, 0, "the commit ran as work and skipped the personal deny")
    // The same plan's account is the account named in the gate, not the first declared alias.
    assert.equal(h.assertions.at(-1)!.resources.join(","), "personal:demo.messages.create")
    // A refusal before the handler releases the reservation, so the same plan can be committed once it is allowed.
    h.sessions.get("s1")!.permissions = []
    assert.deepEqual((await h.tools.get("demo_send_message")!.tool.execute({ planId }, context())).output, { sent: true })
    assert.equal(sent, 1)
  })

  test("a commit refuses an unknown plan", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers())
    await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId: "not-a-plan" }, context()), /PLAN_INVALID: .*no plan/)
  })

  test("a plan replays idempotently, and only through the method its plan named", async () => {
    const own = value((m) => {
      m.methods["plan_archive"] = { class: "read", accounts: "none", plans: true }
      m.methods["archive_message"] = { class: "write", accounts: "none", commits: "plan_archive" }
    })
    const h = makeHarness()
    let sent = 0
    await register(h.ctx, own, handlers({
      plan_send: handler({ run: async () => ({ method: "send_message" }) }),
      plan_archive: handler({ run: async () => ({ method: "archive_message" }) }),
      send_message: handler({ output: SENT, run: async () => { sent += 1; return { sent: true } } }),
      archive_message: handler({ input: EMPTY, output: OBJECT, run: async () => ({ archived: true }) }),
    }))
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const sentPlan = (plan.output as { planId: string }).planId
    await assert.rejects(h.tools.get("demo_archive_message")!.tool.execute({ planId: sentPlan }, context()), /PLAN_INVALID: .*commits send_message/)
    assert.deepEqual((await h.tools.get("demo_send_message")!.tool.execute({ planId: sentPlan }, context())).output, { sent: true })
    assert.deepEqual((await h.tools.get("demo_send_message")!.tool.execute({ planId: sentPlan }, context())).output, { sent: true })
    assert.equal(sent, 1)
  })

  test("a plan is refused when it names a method that does not commit it", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers({ plan_send: handler({ run: async () => ({ method: "status" }) }) }))
    await assert.rejects(h.tools.get("demo_plan_send")!.tool.execute({}, context()), /PLAN_INVALID: .*status.*send_message/)
  })
})

describe("register: error mapping", () => {
  const own = value((m) => {
    for (const name of ["fail_auth", "fail_old", "fail_input", "fail_secret", "fail_plain"]) m.methods[name] = { class: "read", accounts: "none" }
  })

  test("NEEDS_SIGN_IN passes, an unknown code is UNAVAILABLE, and a coded what is redacted", async () => {
    const h = makeHarness()
    await register(
      h.ctx,
      own,
      handlers({
        fail_auth: handler({ run: async () => Promise.reject(new Error("NEEDS_SIGN_IN: the sign-in expired. Next step: Sign in again.")) }),
        fail_old: handler({ run: async () => Promise.reject(new Error("AUTH_REQUIRED: the sign-in expired. Next step: Sign in again.")) }),
        fail_input: handler({ run: async () => Promise.reject(new Error("INPUT_INVALID: the cursor is not ours. Next step: Read from the start.")) }),
        fail_secret: handler({
          run: async () =>
            Promise.reject(Object.assign(new Error("INPUT_INVALID: the token ghp_abcdefghijklmnop1234 is not ours. Next step: Sign in again with https://example.com/cb?code=abcdef."), { code: "INPUT_INVALID", next: "Sign in again with https://example.com/cb?code=abcdef." })),
        }),
        fail_plain: handler({ run: async () => Promise.reject(new Error("the provider fell over")) }),
      }),
    )
    await assert.rejects(h.tools.get("demo_fail_auth")!.tool.execute({}, context()), /^Error: NEEDS_SIGN_IN: the sign-in expired\. Next step: Sign in again\.$/)
    await assert.rejects(h.tools.get("demo_fail_old")!.tool.execute({}, context()), /^Error: UNAVAILABLE: fail_old failed: AUTH_REQUIRED: the sign-in expired\. Next step: /)
    await assert.rejects(h.tools.get("demo_fail_input")!.tool.execute({}, context()), /^Error: INPUT_INVALID: the cursor is not ours\. Next step: Read from the start\.$/)
    await assert.rejects(h.tools.get("demo_fail_secret")!.tool.execute({}, context()), (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      assert.match(message, /^INPUT_INVALID: /)
      assert.equal(message.includes("ghp_abcdefghijklmnop1234"), false)
      assert.equal(message.includes("code=abcdef"), false)
      return true
    })
    await assert.rejects(h.tools.get("demo_fail_plain")!.tool.execute({}, context()), /^Error: UNAVAILABLE: fail_plain failed: the provider fell over\. Next step: /)
  })

  test("a SCOPE_MISSING refusal over RPC carries the account and its shortfall", async () => {
    const h = makeHarness({ options: { accounts: { work: {}, personal: {} } } })
    const shortfall = { what: "Demo: change a channel", fix: "sign_in" as const, signIn: { access: "write" } }
    await register(
      h.ctx,
      demo,
      handlers({
        events_list: handler({
          description: "List events.",
          input: { type: "object", properties: { cursor: { type: "string" } }, additionalProperties: false },
          run: async () =>
            Promise.reject(new RegisterError(refusal("SCOPE_MISSING", "work cannot change a channel", "Sign in again with write access.", { account: "work", shortfall }))),
        }),
      }),
    )
    await assert.rejects(h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "work" } }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.deepEqual(error.data, { code: "SCOPE_MISSING", next: "Sign in again with write access.", account: "work", shortfall })
      return true
    })
  })
})

describe("register: the per-alias server rule", () => {
  test("the gate names the method action and its operation's account resource, and access covers work's MCP server", async () => {
    const own = value((m) => {
      m.methods["sync"] = { class: "read", accounts: "optional", operations: ["list_files"] }
    })
    const h = makeHarness({ options: { accounts: { work: {}, personal: {} } } })
    await register(h.ctx, own, handlers({ sync: handler() }))
    await h.tools.get("demo_sync")!.tool.execute({ account: "work" }, context())
    assert.deepEqual(h.assertions, [
      {
        sessionID: "s1",
        agent: "build",
        action: "demo.sync",
        resources: ["work:list_files"],
        save: ["work:*"],
        source: { type: "tool", messageID: "msg_1", id: "call_1" },
      },
    ])
    assert.ok(agentRules(h).some((rule) => rule.action === "demo-work_*"), "access covers work's MCP server")
    assert.equal(agentRules(h).some((rule) => rule.action === "demo-personal_*"), true, "access covers personal's MCP server")
  })
})

describe("register: door 3", () => {
  test("one RPC id carries the bus events, and the registration's writer is the one every call reads", async () => {
    const h = makeHarness()
    const registration = await register(h.ctx, demo, handlers())
    assert.equal(h.rpc.count("demo"), 1)
    assert.deepEqual(await registration.bus.emit("changed", { capability: "demo.messages", account: "default", reason: "write" }), { ok: true })
    assert.deepEqual(h.rpc.published.map((event) => event.type), ["rpc.demo.changed"])
  })

  test("an event the manifest does not declare is not registered", async () => {
    const onlyChanged = value((m) => {
      m.events = { changed: {} }
    })
    const h = makeHarness()
    const registration = await register(h.ctx, onlyChanged, handlers())
    assert.deepEqual(await registration.bus.emit("changed", { capability: "demo.messages", account: "default", reason: "write" }), { ok: true })
    assert.deepEqual(await registration.bus.emit("status", { state: "ready" }), { ok: false, reason: "unavailable" })
  })

  test("a read runs through the one gate, and an RPC gate never saves", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers())
    assert.deepEqual(await h.rpc.call("demo", "status", { sessionID: "s1", input: {} }), { ok: true })
    const [asserted] = h.assertions
    assert.equal(asserted?.sessionID, "s1")
    assert.equal(asserted?.agent, "build")
    assert.equal(asserted?.action, "demo.status")
    assert.deepEqual(asserted?.resources, ["default:*"])
    assert.match(asserted?.source?.id ?? "", /^rpc:/, "the read's gate carries the RPC call's id as its source")
    assert.equal(asserted?.save, undefined, "an RPC gate never saves")
  })

  test("over RPC, the method answers the same { content, metadata } object", async () => {
    const h = makeHarness()
    const answer = { content: "Ana sent two messages.", metadata: { messages: { count: 2 } } }
    await register(h.ctx, demo, handlers({ events_list: handler({ output: TEXT, run: async () => answer }) }))
    assert.deepEqual(await h.rpc.call("demo", "events_list", { sessionID: "s1", input: {} }), answer)
  })

  test("read-only still runs a read over RPC", async () => {
    const h = makeHarness({ options: { access: "read-only" } })
    await register(h.ctx, demo, handlers())
    assert.deepEqual(await h.rpc.call("demo", "status", { sessionID: "s1", input: {} }), { ok: true })
  })

  test("an effect deny is refused under ask-changes before any confirmation", async () => {
    const own = value((m) => {
      m.methods["send_message"].effect = "deny"
    })
    const h = makeHarness({ options: { access: "ask-changes" } })
    await register(h.ctx, own, handlers())
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: "p1" } }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
      return true
    })
    assert.equal(h.assertions.length, 0, "the plugin's deny is checked before the session gate")
  })

  describe("a read inside a fenced session", () => {
    const fence = (m: Manifest) => {
      const rules = sessionRules(m.sources[0]!, { source: "demo.messages", account: "default" }, ["default"])
      assert.equal(rules.ok, true)
      return rules.ok ? rules.value : []
    }

    test("runs when the method is on", async () => {
      const h = makeHarness()
      await register(h.ctx, demo, handlers())
      h.sessions.get("s1")!.permissions = [...fence(demo)]
      assert.deepEqual(await h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } }), { account: "default", cursor: null })
    })

    test("is refused when the method's effect is deny, whatever the fence allows", async () => {
      const own = value((m) => {
        m.methods["events_list"].effect = "deny"
      })
      let ran = false
      const h = makeHarness()
      await register(h.ctx, own, handlers({ events_list: handler({ description: "List events.", run: async () => ((ran = true), {}) }) }))
      h.sessions.get("s1")!.permissions = [...fence(own)]
      await assert.rejects(h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        return true
      })
      assert.equal(ran, false, "the handler never ran")
      assert.equal(h.assertions.length, 0, "the plugin's deny is checked before the session gate")
    })
  })

  test("read-only refuses a non-read over RPC even with a valid grant", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const input = { planId: "p1" }
    const token = signGrant({
      key: privateKey,
      kid: "host_test",
      audience: "@we-the-rebel-alliance/demo-plugin",
      consumer: "consumer:demo",
      capability: "demo.send_message",
      account: "default",
      act: "demo.messages.send",
      manifest: manifestHash(demo),
      jti: "grant_read_only_1",
      iat: now,
      exp: now + 60,
      input,
      cfm: true,
    })
    const h = makeHarness({ options: { access: "read-only" } })
    await register(h.ctx, demo, handlers(), {
      grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", store: { consume: async () => true }, now: () => now },
    })
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input, grant: token, consumer: "consumer:demo" }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
      assert.equal((error.data as { next: string }).next, DECLINED_NEXT_STEP)
      return true
    })
  })

  test("ask-changes asks, never saves, and a valid grant is the other confirmation", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    let jti = 0
    const tokenFor = (input: { planId: string }, manifest = manifestHash(demo)) =>
      signGrant({
        key: privateKey,
        kid: "host_test",
        audience: "@we-the-rebel-alliance/demo-plugin",
        consumer: "consumer:demo",
        capability: "demo.send_message",
        account: "default",
        act: "demo.messages.send",
        manifest,
        jti: `grant_ask_changes_${++jti}`,
        iat: now,
        exp: now + 60,
        input,
        cfm: true,
      })
    const h = makeHarness({ options: { access: "ask-changes" } })
    await register(h.ctx, demo, handlers(), {
      grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", store: { consume: async () => true }, now: () => now },
    })
    const first = { planId: await planId(h) }
    const before = h.assertions.length
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input: first }), { sent: true })
    assert.equal(h.assertions.length, before + 1)
    assert.equal(h.assertions.at(-1)!.action, "demo.send_message")
    assert.equal(h.assertions.at(-1)!.save, undefined, "an RPC ask never saves")
    const second = { planId: await planId(h) }
    const beforeSecond = h.assertions.length
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input: second }), { sent: true })
    assert.equal(h.assertions.length, beforeSecond + 1, "the second call asks again, so nothing was saved")
    // A session allow rule appended after the generated ask makes the grant the confirmation, and the gate allows it.
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const granted = { planId: await planId(h) }
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input: granted, grant: tokenFor(granted), consumer: "consumer:demo" }), { sent: true })
    // A valid grant is a confirmation, not a bypass of a session deny.
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "deny" }]
    const denied = { planId: await planId(h) }
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: denied, grant: tokenFor(denied), consumer: "consumer:demo" }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
      return true
    })

    // A valid grant cannot bypass an operator OpenCode policies deny either (#186).
    const hPolicy = makeHarness({ options: { access: "all" }, policies: [{ action: "tool.use", resource: "*", effect: "deny" }] })
    await register(hPolicy.ctx, demo, handlers(), {
      grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", store: { consume: async () => true }, now: () => now },
    })
    // Plan directly via handler-independent minting or read allowed before policy check: test with allow on plan_send by scoping policy to send_message.
    const hScopedPolicy = makeHarness({
      options: { access: "all" },
      policies: [{ action: "tool.use", resource: "demo.send_message:*", effect: "deny" }],
    })
    await register(hScopedPolicy.ctx, demo, handlers(), {
      grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", store: { consume: async () => true }, now: () => now },
    })
    const policyPlan = { planId: await planId(hScopedPolicy) }
    await assert.rejects(
      hScopedPolicy.rpc.call("demo", "send_message", { sessionID: "s1", input: policyPlan, grant: tokenFor(policyPlan), consumer: "consumer:demo" }),
      (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        return true
      },
    )
  })

  test("a non-read with an allow rule and no ask or grant is refused (LD-5), and the plan survives", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers())
    const input = { planId: await planId(h) }
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal(error.type, "failed")
      assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
      return true
    })
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input }), { sent: true })
  })

  test("a declined ask releases the plan", async () => {
    const h = makeHarness({ answerAsks: false })
    await register(h.ctx, demo, handlers())
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    const input = { planId: await planId(h) }
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
      return true
    })
    h.setAnswerAsks(true)
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input }), { sent: true })
  })

  test("two concurrent commits with one planId run exactly one handler", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers())
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    const input = { planId: await planId(h) }
    const [first, second] = await Promise.allSettled([
      h.rpc.call("demo", "send_message", { sessionID: "s1", input }),
      h.rpc.call("demo", "send_message", { sessionID: "s1", input }),
    ])
    const fulfilled = [first, second].filter((result) => result.status === "fulfilled")
    const rejected = [first, second].filter((result) => result.status === "rejected")
    assert.equal(fulfilled.length, 1)
    assert.equal(rejected.length, 1)
    assert.deepEqual(fulfilled[0]!.status === "fulfilled" ? fulfilled[0]!.value : undefined, { sent: true })
    const error = rejected[0]!.status === "rejected" ? rejected[0]!.reason : undefined
    assert.ok(error instanceof RpcDeclaredFailure)
    assert.equal((error.data as { code: string }).code, "PLAN_USED")
  })

  test("a handler that starts and throws uses the plan up", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers({ send_message: handler({ output: SENT, run: async () => Promise.reject(new Error("the provider failed")) }) }))
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (plan.output as { planId: string }).planId
    await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId }, context()), /UNAVAILABLE/)
    await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId }, context()), /PLAN_USED/)
  })

  test("an aborted tool ask releases the plan and the abandoned call never runs the handler", async () => {
    const h = makeHarness({ holdAsks: true })
    let sent = 0
    await register(
      h.ctx,
      demo,
      handlers({
        send_message: handler({
          output: SENT,
          run: async () => {
            sent += 1
            return { sent: true }
          },
        }),
      }),
    )
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (plan.output as { planId: string }).planId
    const controller = new AbortController()
    const asked = h.waitForAsk()
    const abandoned = h.tools.get("demo_send_message")!.tool.execute({ planId }, context({ signal: controller.signal }))
    await asked
    controller.abort()
    await assert.rejects(abandoned, /UNAVAILABLE/)
    assert.equal(sent, 0, "the abandoned call never ran the handler")
    h.releaseAsks()
    h.setHoldAsks(false)
    assert.deepEqual((await h.tools.get("demo_send_message")!.tool.execute({ planId }, context())).output, { sent: true })
    assert.equal(sent, 1)
  })

  test("a second plan while an ask waits mints another id, and each plan commits once", async () => {
    const h = makeHarness({ holdAsks: true })
    let sent = 0
    await register(
      h.ctx,
      demo,
      handlers({
        send_message: handler({
          output: SENT,
          run: async () => {
            sent += 1
            return { sent: true }
          },
        }),
      }),
    )
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    const first = { planId: await planId(h) }
    const asked = h.waitForAsk()
    const pending = h.rpc.call("demo", "send_message", { sessionID: "s1", input: first })
    await asked
    // Another plan while the first commit's ask waits gets its own unguessable id, and does not disturb it.
    const second = { planId: await planId(h) }
    assert.notEqual(second.planId, first.planId, "the register never reuses a live plan id")
    h.releaseAsks()
    assert.deepEqual(await pending, { sent: true })
    assert.equal(sent, 1, "the waiting commit ran its handler once")
    h.setHoldAsks(false)
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input: second }), { sent: true })
    assert.equal(sent, 2)
    h.releaseAsks()
    const replaying = h.rpc.call("demo", "send_message", { sessionID: "s1", input: first })
    assert.deepEqual(await replaying, { sent: true })
    assert.equal(sent, 2, "replaying the first planId over RPC returns the first result without re-executing")
  })

  test("an aborted ask releases the plan and the abandoned call never runs the handler", async () => {
    const h = makeHarness({ holdAsks: true })
    let sent = 0
    await register(
      h.ctx,
      demo,
      handlers({
        send_message: handler({
          output: SENT,
          run: async () => {
            sent += 1
            return { sent: true }
          },
        }),
      }),
    )
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    const input = { planId: await planId(h) }
    const controller = new AbortController()
    const asked = h.waitForAsk()
    const abandoned = h.rpc.call("demo", "send_message", { sessionID: "s1", input }, { signal: controller.signal })
    await asked
    controller.abort()
    await assert.rejects(abandoned, (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "UNAVAILABLE")
      return true
    })
    assert.equal(sent, 0, "the abandoned call never ran the handler")
    h.releaseAsks()
    h.setHoldAsks(false)
    // The abort released the reservation, so the same plan commits once its ask is answered.
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input }), { sent: true })
    assert.equal(sent, 1)
  })

  test("a non-read with a permission ask runs when the ask is answered, and is refused when it is not", async () => {
    const answered = makeHarness()
    await register(answered.ctx, demo, handlers())
    answered.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    assert.deepEqual(await answered.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: await planId(answered) } }), { sent: true })

    const refused = makeHarness({ answerAsks: false })
    await register(refused.ctx, demo, handlers())
    refused.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    await assert.rejects(refused.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: await planId(refused) } }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
      return true
    })
  })

  test("a non-read with a valid action grant runs, and an invalid one is GRANT_INVALID", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    let jti = 0
    const tokenFor = (input: { planId: string }, manifest = manifestHash(demo)) =>
      signGrant({
        key: privateKey,
        kid: "host_test",
        audience: "@we-the-rebel-alliance/demo-plugin",
        consumer: "consumer:demo",
        capability: "demo.send_message",
        account: "default",
        act: "demo.messages.send",
        manifest,
        jti: `grant_test_${++jti}`,
        iat: now,
        exp: now + 60,
        input,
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
    const h = makeHarness()
    await register(h.ctx, demo, handlers(), wiring)
    const plan = { planId: await planId(h) }
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: plan, grant: tokenFor(plan, `sha256:${"a".repeat(64)}`), consumer: "consumer:demo" }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "GRANT_INVALID")
      return true
    })
    // GRANT_INVALID releases the reservation; the same plan commits once with a valid grant.
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input: plan, grant: tokenFor(plan), consumer: "consumer:demo" }), { sent: true })
  })

  test("a grant for another account than the plan is ACCOUNT_MISMATCH", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const h = makeHarness({ options: { accounts: { work: {}, personal: {} } } })
    await register(h.ctx, demo, handlers(), {
      grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", store: { consume: async () => true }, now: () => now },
    })
    const input = { planId: await planId(h, "personal") }
    const tokenFor = (account: string, jti: string) =>
      signGrant({
        key: privateKey,
        kid: "host_test",
        audience: "@we-the-rebel-alliance/demo-plugin",
        consumer: "consumer:demo",
        capability: "demo.send_message",
        account,
        act: "demo.messages.send",
        manifest: manifestHash(demo),
        jti,
        iat: now,
        exp: now + 60,
        input,
        cfm: true,
      })
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input, grant: tokenFor("work", "grant_plan_account_1"), consumer: "consumer:demo" }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "ACCOUNT_MISMATCH")
      return true
    })
    // ACCOUNT_MISMATCH releases the reservation; the same plan commits with the plan's account.
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input, grant: tokenFor("personal", "grant_plan_account_2"), consumer: "consumer:demo" }), { sent: true })
  })

  test("the envelope refuses an unknown key and an invalid input before the handler runs", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers())
    await assert.rejects(h.rpc.call("demo", "status", { sessionID: "s1", input: {}, extra: true }), (error: unknown) => error instanceof RpcFailure && error.type === "rpc.invalid_input")
    await assert.rejects(h.rpc.call("demo", "status", { sessionID: "s1", input: { extra: true } }), (error: unknown) => error instanceof RpcFailure && error.type === "rpc.invalid_input")
    await assert.rejects(h.rpc.call("demo", "status", { sessionID: "missing", input: {} }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "UNAVAILABLE")
      return true
    })
  })
})

describe("register: the host gate", () => {
  test("a supported host starts; an unsupported one refuses with HOST_UNTESTED even with an override", () => {
    assert.doesNotThrow(() => assertHost({ app: { version: "2.6.6" }, options: {} }, demo))
    for (const version of ["2.5.1", "2.6.5", "2.6.7", "2.6.6-beta", "2.6.6+build", "2.7.0"]) {
      assert.throws(() => assertHost({ app: { version }, options: { allowUntestedHost: true } }, demo), /HOST_UNTESTED/)
    }
  })
})

describe("register: a declined change is final (P0-4)", () => {
  /** The refusal a call answers, as the tool door reports it: the thrown Error's contract sentence. */
  const messageOf = async (call: Promise<unknown>): Promise<string> => {
    try {
      await call
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
    throw new Error("the call was expected to refuse and did not")
  }

  /** The property every declined refusal shares: the one final sentence, and no offer of a bypass. */
  const assertsFinal = (message: string): void => {
    assert.ok(message.includes(DECLINED_NEXT_STEP), `the refusal carries the one final sentence: ${message}`)
    for (const offer of ["session whose agent", "agent allows it", "ask-changes", "allow it", "access level", "localhost", "127.0.0.1"]) {
      assert.equal(message.includes(offer), false, `the refusal never offers "${offer}": ${message}`)
    }
    assert.ok(message.includes("Tell the person it was not done"), "the one step left is to tell the person")
  }

  test("a session deny on the tool door is final", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers())
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const minted = (plan.output as { planId: string }).planId
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "deny" }]
    const message = await messageOf(h.tools.get("demo_send_message")!.tool.execute({ planId: minted }, context()))
    assertsFinal(message)
  })

  test("a method's effect deny over RPC is final", async () => {
    const own = value((m) => {
      m.methods["send_message"].effect = "deny"
    })
    const h = makeHarness({ options: { access: "ask-changes" } })
    await register(h.ctx, own, handlers())
    const message = await messageOf(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: await planId(h) } }))
    assertsFinal(message)
  })

  test("a non-read RPC call with only an allow rule is final", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers())
    const message = await messageOf(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: await planId(h) } }))
    assertsFinal(message)
  })

  test("a declined ask over RPC is final, and names no other session", async () => {
    const h = makeHarness({ answerAsks: false })
    await register(h.ctx, demo, handlers())
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    const message = await messageOf(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: await planId(h) } }))
    assertsFinal(message)
  })

  test("a session deny with a valid grant (read-only plugin) is final", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const input = { planId: "p1" }
    const token = signGrant({
      key: privateKey,
      kid: "host_test",
      audience: "@we-the-rebel-alliance/demo-plugin",
      consumer: "consumer:demo",
      capability: "demo.send_message",
      account: "default",
      act: "demo.messages.send",
      manifest: manifestHash(demo),
      jti: "grant_declined_1",
      iat: now,
      exp: now + 60,
      input,
      cfm: true,
    })
    const h = makeHarness({ options: { access: "read-only" } })
    await register(h.ctx, demo, handlers(), {
      grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", store: { consume: async () => true }, now: () => now },
    })
    const message = await messageOf(h.rpc.call("demo", "send_message", { sessionID: "s1", input, grant: token, consumer: "consumer:demo" }))
    assertsFinal(message)
  })

  test("the mapped permission error from the host is final, whatever the host's own line", async () => {
    // The host's refusal carries the sentence an older wrapper printed; permissionRefusal replaces its next step.
    const h = makeHarness({ answerAsks: false })
    await register(h.ctx, demo, handlers())
    h.sessions.get("s1")!.permissions = [{ action: "demo.events_list", resource: "*", effect: "ask" }]
    const message = await messageOf(h.tools.get("demo_events_list")!.tool.execute({}, context()))
    assertsFinal(message)
  })
})

describe("register: the bus and the access on every call", () => {
  test("register always returns the writer and gives it to every handler call, with the unguarded agents and no access", async () => {
    const h = makeHarness()
    let seen: unknown
    let fields: readonly string[] = []
    let unguarded: unknown
    const registration = await register(
      h.ctx,
      demo,
      handlers({
        status: handler({
          description: "Read the plugin's status.",
          output: OK,
          run: async (_input, call) => {
            seen = call.bus
            fields = Object.keys(call)
            unguarded = await call.unguardedAgents()
            return { ok: true }
          },
        }),
      }),
    )
    assert.equal(seen, undefined, "no handler ran yet")
    assert.deepEqual(Object.keys(registration).sort(), ["bus", "dispose", "name"], "the registration is the name, the bus and the disposer; the access rules stay internal")
    assert.deepEqual(await registration.bus.emit("changed", { capability: "demo.messages", account: "default", reason: "write" }), { ok: true })
    assert.deepEqual(h.rpc.published.map((event) => event.type), ["rpc.demo.changed"])

    await h.tools.get("demo_status")!.tool.execute({}, context())
    assert.equal(seen, registration.bus, "the tool door attaches the same writer")
    assert.equal(fields.includes("access"), false, "a handler gets no access registration, and so no dispose()")
    assert.deepEqual(unguarded, { ok: true, agents: [] }, "an agent that keeps every generated rule is not named")
    await h.rpc.call("demo", "status", { sessionID: "s1", input: {} })
    assert.equal(seen, registration.bus, "the RPC door attaches the same writer")
  })

  test("an agent whose rules were widened after setup is named by call.unguardedAgents()", async () => {
    const h = makeHarness({ options: { access: "ask-changes" } })
    let unguarded: unknown
    await register(
      h.ctx,
      demo,
      handlers({
        status: handler({
          description: "Read the plugin's status.",
          output: OK,
          run: async (_input, call) => {
            unguarded = await call.unguardedAgents()
            return { ok: true }
          },
        }),
      }),
    )
    // A later config `"*": "allow"` is exactly the widening `unguardedAgents` reports.
    h.agents[0]!.permissions.push({ action: "*", resource: "*", effect: "allow" })
    await h.tools.get("demo_status")!.tool.execute({}, context())
    assert.deepEqual(unguarded, { ok: true, agents: ["build"] })
  })

  test("an agent list the host cannot read is answered, not thrown, as one redacted line", async () => {
    const h = makeHarness()
    const token = `ghp_${"a".repeat(36)}`
    const failing: typeof h.ctx = {
      ...h.ctx,
      agent: {
        ...h.ctx.agent,
        async list() {
          throw new Error(`the agent list is unavailable; the request needed ${token}`)
        },
      },
    }
    let unguarded: unknown
    await register(
      failing,
      demo,
      handlers({
        status: handler({
          description: "Read the plugin's status.",
          output: OK,
          run: async (_input, call) => {
            unguarded = await call.unguardedAgents()
            return { ok: true }
          },
        }),
      }),
    )
    await h.tools.get("demo_status")!.tool.execute({}, context())
    const answer = unguarded as { ok: boolean; error?: string }
    assert.equal(answer.ok, false, "the host's failure is the answer")
    assert.equal(answer.error?.includes(token), false, "the line is redacted of the token")
    assert.match(answer.error ?? "", /^the agent list is unavailable/)
    assert.equal(answer.error?.includes("\n"), false, "one line")
  })
})

describe("register: plan safety", () => {
  test("a recorded plan is copied: mutating the handler's or the public answer does not change call.plan", async () => {
    const h = makeHarness()
    let handled: { method: string; output: { text: string; to: string[] } } | undefined
    let planned: unknown
    await register(
      h.ctx,
      demo,
      handlers({
        plan_send: handler({
          run: async () => {
            handled = { method: "send_message", output: { text: "hello", to: ["person:ana"] } }
            return handled
          },
        }),
        send_message: handler({
          output: SENT,
          run: async (_input, call) => {
            planned = call.plan
            return { sent: true }
          },
        }),
      }),
    )
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const output = plan.output as { planId: string; output: { text: string; to: string[] } }
    output.output.text = "tampered public answer"
    handled!.output.to.push("person:mallory")
    assert.deepEqual((await h.tools.get("demo_send_message")!.tool.execute({ planId: output.planId }, context())).output, { sent: true })
    assert.deepEqual(planned, { method: "send_message", output: { text: "hello", to: ["person:ana"] } })
  })

  test("a plan over the size cap is PLAN_INVALID and never reaches a commit", async () => {
    const h = makeHarness()
    await register(
      h.ctx,
      demo,
      handlers({
        plan_send: handler({ run: async () => ({ method: "send_message", note: "x".repeat(PLAN_MAX_BYTES) }) }),
        send_message: handler({ output: SENT, run: async () => ({ sent: true }) }),
      }),
    )
    await assert.rejects(h.tools.get("demo_plan_send")!.tool.execute({}, context()), new RegExp(`PLAN_INVALID: .*over the ${PLAN_MAX_BYTES}-byte limit`))
  })
})

describe("register: a cancelled call rejects its ask", () => {
  test("aborting a tool call rejects the pending request it opened, by its source id", async () => {
    const h = makeHarness({ holdAsks: true })
    await register(h.ctx, demo, handlers())
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (plan.output as { planId: string }).planId
    const controller = new AbortController()
    const asked = h.waitForAsk()
    const abandoned = h.tools.get("demo_send_message")!.tool.execute({ planId }, context({ signal: controller.signal }))
    await asked
    const pending = h.pending()
    assert.equal(pending.length, 1)
    assert.equal(pending[0]!.source?.id, "call_1", "the ask names the call that opened it")
    controller.abort()
    await assert.rejects(abandoned, /UNAVAILABLE: the call was cancelled while its permission ask was pending/)
    assert.deepEqual(h.pending(), [], "the stale ask was rejected, so nothing stays on the person's screen")
  })

  test("aborting an RPC call rejects the pending request it opened", async () => {
    const h = makeHarness({ holdAsks: true })
    await register(h.ctx, demo, handlers())
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    const input = { planId: await planId(h) }
    const controller = new AbortController()
    const asked = h.waitForAsk()
    const abandoned = h.rpc.call("demo", "send_message", { sessionID: "s1", input }, { signal: controller.signal })
    await asked
    const pending = h.pending()
    assert.equal(pending.length, 1)
    assert.match(pending[0]!.source?.id ?? "", /^rpc:/)
    controller.abort()
    await assert.rejects(abandoned, /the call was cancelled while its permission ask was pending/)
    assert.deepEqual(h.pending(), [])
  })

  test("aborting an RPC read that asked rejects its ask too: every ask carries the RPC call's id", async () => {
    const h = makeHarness({ holdAsks: true })
    await register(h.ctx, demo, handlers())
    // A read the session's rules turn into an ask is not a fresh one-call ask; its source is still the call's handle.
    h.sessions.get("s1")!.permissions = [{ action: "demo.status", resource: "*", effect: "ask" }]
    const controller = new AbortController()
    const asked = h.waitForAsk()
    const abandoned = h.rpc.call("demo", "status", { sessionID: "s1", input: {} }, { signal: controller.signal })
    await asked
    const pending = h.pending()
    assert.equal(pending.length, 1)
    assert.match(pending[0]!.source?.id ?? "", /^rpc:/, "the read's ask names the RPC call that opened it")
    controller.abort()
    await assert.rejects(abandoned, /the call was cancelled while its permission ask was pending/)
    assert.deepEqual(h.pending(), [], "the stale ask was rejected, so nothing stays on the person's screen")
  })
})

describe("register: trusted RPC output schemas (#162)", () => {
  test("events_list with PAGE_SCHEMA succeeds over RPC without mutating PAGE_SCHEMA", async () => {
    const h = makeHarness()
    const event = makeEvent({
      source: "messages",
      account: "default",
      external_id: "msg-1",
      kind: "message",
      occurred_at: "2026-12-07T10:00:00.000Z",
      actors: [{ role: "from", id: "mailto:ana@example.test", name: "Ana" }],
      text: "Hello over RPC",
    })
    const page = eventsListResult(
      { source: "messages", account: "default", owner: { id: "mailto:ana@example.test", label: "Ana" } },
      [event],
      "cursor-1",
      false,
    )
    let registeredOutput: unknown
    const originalRegister = h.ctx.rpc.register.bind(h.ctx.rpc)
    const capturing: typeof h.ctx = {
      ...h.ctx,
      rpc: {
        async register(definition, rpcHandlers) {
          registeredOutput = (definition as { methods: Record<string, { output: unknown }> }).methods["events_list"]?.output
          return originalRegister(definition, rpcHandlers)
        },
      },
    }
    await register(
      capturing,
      demo,
      handlers({
        events_list: handler({
          description: "List events.",
          input: EVENTS_LIST_INPUT_SCHEMA,
          output: PAGE_SCHEMA,
          run: async () => page,
        }),
      }),
    )
    assert.equal(Object.prototype.hasOwnProperty.call(PAGE_SCHEMA, "~standard"), false, "PAGE_SCHEMA itself is never mutated")
    assert.ok(registeredOutput !== null && typeof registeredOutput === "object" && "~standard" in registeredOutput, "the registered RPC output schema carries a Standard Schema validator")
    const answer = await h.rpc.call("demo", "events_list", { sessionID: "s1", input: { source: "messages" } })
    assert.deepEqual(answer, page)
    const standard = (registeredOutput as { "~standard": { validate(value: unknown): { value?: unknown; issues?: readonly { message: string }[] } } })["~standard"]
    const rejected = standard.validate({ ...page, source: "INVALID SOURCE!" })
    assert.ok(rejected.issues !== undefined && rejected.issues.length > 0, "the Standard Schema validator still enforces PAGE_SCHEMA patterns")
  })
})
