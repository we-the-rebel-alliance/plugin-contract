import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { evaluate, sessionRules } from "../src/access.ts"
import { EVENTS_LIST_INPUT_SCHEMA, eventsListResult, makeEvent, PAGE_SCHEMA } from "../src/events.ts"
import { digestInput, signGrant } from "../src/grant.ts"
import { manifestHash, checkManifest, type Manifest } from "../src/manifest.ts"
import { assertHost, createHostRegistration, DECLINED_NEXT_STEP, hostTestStatus, methodEntries, missingHostApis, refusal, RegisterError, register, type HandlerTable, type MethodHandler } from "../src/register.ts"
import { authenticatedFromHostExecution, executeAct, openExecutionJournal, PLAN_MAX_BYTES, type AuthenticatedActHost, type ExecutionJournal, type HostExecutionRequest } from "../src/execution.ts"
import { makeRpcHost, RpcDeclaredFailure, RpcFailure } from "./support/rpc-host.ts"
import { agentRules, makeHarness } from "./support/register-context.ts"
import { installed, manifest } from "./support/manifest.ts"

const signGrantDigest = (input: unknown): string => digestInput(input)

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
const planId = async (h: ReturnType<typeof makeHarness>, account?: string, consumer?: string): Promise<string> => {
  const result = (await h.rpc.call("demo", "plan_send", {
    sessionID: "s1",
    input: account === undefined ? {} : { account },
    ...(consumer === undefined ? {} : { consumer }),
  })) as { planId: string }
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
    const registration = await h.register( demo, handlers())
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
    await h.register( own, handlers({ search: handler() }))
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
    await h.register( demo, handlers())
    const result = await h.tools.get("demo_status")!.tool.execute({}, context())
    assert.deepEqual(result.output, { ok: true })
    assert.equal(result.content, '{"ok":true}')
  })

  test("a handler may answer { content, metadata }: the tool keeps the text and the metadata", async () => {
    const h = makeHarness()
    const answer = { content: "Ana sent two messages.", metadata: { messages: { count: 2 } } }
    await h.register(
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
    await h.register( demo, handlers({ events_list: handler({ output: OBJECT, run: async () => answer }) }))
    const result = await h.tools.get("demo_events_list")!.tool.execute({}, context())
    assert.equal(result.content, JSON.stringify(answer))
    assert.equal(result.metadata, undefined)
  })

  test("a refused call never turns a { content, metadata } answer into a tool result", async () => {
    const h = makeHarness()
    let ran = false
    await h.register(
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
    await h.register( demo, handlers())
    await assert.rejects(h.tools.get("demo_events_list")!.tool.execute({}, context()), /ACCOUNT_REQUIRED: .*Next step: Pass account, one of: work, personal\./)
    const result = await h.tools.get("demo_events_list")!.tool.execute({ account: "work" }, context())
    assert.deepEqual(result.output, { account: "work", cursor: null })
    await assert.rejects(h.tools.get("demo_events_list")!.tool.execute({ account: "family" }, context()), /ACCOUNT_UNKNOWN: this plugin has no account "family"/)
    await assert.rejects(h.tools.get("demo_status")!.tool.execute({ account: "work" }, context()), /INPUT_INVALID: status takes no account/)
  })

  test("a method declared accounts none runs as default with two aliases, and takes no account", async () => {
    const h = makeHarness({ options: { accounts: { work: {}, personal: {} } } })
    const own = handlers({ status: handler({ description: "Read the plugin's status.", output: OBJECT, run: async (_input, call) => ({ account: call.account }) }) })
    await h.register( demo, own)
    const result = await h.tools.get("demo_status")!.tool.execute({}, context())
    assert.deepEqual(result.output, { account: "default" })
    await assert.rejects(h.tools.get("demo_status")!.tool.execute({ account: "work" }, context()), /INPUT_INVALID: status takes no account/)
    await assert.rejects(h.tools.get("demo_events_list")!.tool.execute({}, context()), /ACCOUNT_REQUIRED: .*Next step: Pass account, one of: work, personal\./)
  })

  test("an input outside the handler's schema is INPUT_INVALID", async () => {
    const h = makeHarness()
    await h.register( demo, handlers())
    await assert.rejects(h.tools.get("demo_events_list")!.tool.execute({ cursor: 7 }, context()), /INPUT_INVALID: .*cursor/)
    await assert.rejects(h.tools.get("demo_events_list")!.tool.execute({ anything: true }, context()), /INPUT_INVALID: .*anything/)
  })

  test("an answer outside the handler's schema is SCHEMA_VIOLATION", async () => {
    const own = value((m) => {
      m.methods["broken"] = { class: "read", accounts: "none" }
    })
    const h = makeHarness()
    await h.register( own, handlers({ broken: handler({ output: OK, run: async () => ({ ok: "yes" }) }) }))
    await assert.rejects(h.tools.get("demo_broken")!.tool.execute({}, context()), /SCHEMA_VIOLATION: .*ok/)
  })

  test("a plan answer carries the register-minted planId and the preview fields; a commit takes only the planId and no account", async () => {
    const h = makeHarness()
    await h.register(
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
    await h.register( demo, handlers({ plan_send: handler({ run: async () => ({ planId: "plan-1", method: "send_message" }) }) }))
    await assert.rejects(h.tools.get("demo_plan_send")!.tool.execute({}, context()), /PLAN_INVALID: .*must not answer a planId.*mints it/)

    let planned: unknown
    const record = makeHarness()
    await record.register(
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
    await h.register( demo, handlers({ send_message: handler({ input: {}, output: SENT, run: async () => { calls += 1; return { sent: true } } }) }))
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (plan.output as { planId: string }).planId
    assert.deepEqual((await h.tools.get("demo_send_message")!.tool.execute({ planId }, context())).output, { sent: true })
    assert.deepEqual((await h.tools.get("demo_send_message")!.tool.execute({ planId }, context())).output, { sent: true })
    assert.equal(calls, 1)
  })

  test("a commit runs as the plan's account: a deny on personal is not skipped", async () => {
    const h = makeHarness({ options: { accounts: { work: {}, personal: {} } } })
    let sent = 0
    await h.register(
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
    await h.register( demo, handlers())
    await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId: "not-a-plan" }, context()), /PLAN_INVALID: .*no plan/)
  })

  test("a plan replays idempotently, and only through the method its plan named", async () => {
    const own = value((m) => {
      m.methods["plan_archive"] = { class: "read", accounts: "none", plans: true }
      m.methods["archive_message"] = { class: "write", accounts: "none", commits: "plan_archive" }
    })
    const h = makeHarness()
    let sent = 0
    await h.register( own, handlers({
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
    await h.register( demo, handlers({ plan_send: handler({ run: async () => ({ method: "status" }) }) }))
    await assert.rejects(h.tools.get("demo_plan_send")!.tool.execute({}, context()), /PLAN_INVALID: .*status.*send_message/)
  })
})

describe("register: error mapping", () => {
  const own = value((m) => {
    for (const name of ["fail_auth", "fail_old", "fail_input", "fail_secret", "fail_plain"]) m.methods[name] = { class: "read", accounts: "none" }
  })

  test("NEEDS_SIGN_IN passes, an unknown code is UNAVAILABLE, and a coded what is redacted", async () => {
    const h = makeHarness()
    await h.register(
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
    await h.register(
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
    await h.register( own, handlers({ sync: handler() }))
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
    assert.equal(evaluate(agentRules(h), "demo-work_list_files"), "allow", "access covers work's MCP server")
    assert.equal(evaluate(agentRules(h), "demo-personal_list_files"), "allow", "access covers personal's MCP server")
  })
})

describe("register: door 3", () => {
  test("one RPC id carries the bus events, and the registration's writer is the one every call reads", async () => {
    const h = makeHarness()
    const registration = await h.register( demo, handlers())
    assert.equal(h.rpc.count("demo"), 1)
    assert.deepEqual(await registration.bus.emit("changed", { capability: "demo.messages", account: "default", reason: "write" }), { ok: true })
    assert.deepEqual(h.rpc.published.map((event) => event.type), ["rpc.demo.changed"])
  })

  test("an event the manifest does not declare is not registered", async () => {
    const onlyChanged = value((m) => {
      m.events = { changed: {} }
    })
    const h = makeHarness()
    const registration = await h.register( onlyChanged, handlers())
    assert.deepEqual(await registration.bus.emit("changed", { capability: "demo.messages", account: "default", reason: "write" }), { ok: true })
    assert.deepEqual(await registration.bus.emit("status", { state: "ready" }), { ok: false, reason: "unavailable" })
  })

  test("a read runs through the one gate, and an RPC gate never saves", async () => {
    const h = makeHarness()
    await h.register( demo, handlers())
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
    await h.register( demo, handlers({ events_list: handler({ output: TEXT, run: async () => answer }) }))
    assert.deepEqual(await h.rpc.call("demo", "events_list", { sessionID: "s1", input: {} }), answer)
  })

  test("read-only still runs a read over RPC", async () => {
    const h = makeHarness({ options: { access: "read-only" } })
    await h.register( demo, handlers())
    assert.deepEqual(await h.rpc.call("demo", "status", { sessionID: "s1", input: {} }), { ok: true })
  })

  test("an effect deny is refused under ask-changes before any confirmation", async () => {
    const own = value((m) => {
      m.methods["send_message"].effect = "deny"
    })
    const h = makeHarness({ options: { access: "ask-changes" } })
    await h.register( own, handlers())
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
      await h.register( demo, handlers())
      h.sessions.get("s1")!.permissions = [...fence(demo)]
      assert.deepEqual(await h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } }), { account: "default", cursor: null })
    })

    test("is refused when the method's effect is deny, whatever the fence allows", async () => {
      const own = value((m) => {
        m.methods["events_list"].effect = "deny"
      })
      let ran = false
      const h = makeHarness()
      await h.register( own, handlers({ events_list: handler({ description: "List events.", run: async () => ((ran = true), {}) }) }))
      h.sessions.get("s1")!.permissions = [...fence(own)]
      await assert.rejects(h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        return true
      })
      assert.equal(ran, false, "the handler never ran")
      assert.equal(h.assertions.length, 0, "the plugin's deny is checked before the session gate")
    })

    test("free source with effect: ask runs in fenced session without asking, while non-fenced RPC still asks", async () => {
      const own = value((m) => {
        delete m.sources[0]!.input
        m.methods["events_list"].effect = "ask"
      })
      const h = makeHarness({ holdAsks: true })
      await h.register(own, handlers())
      // Fenced session: runs without a forced fresh ask.
      h.sessions.get("s1")!.permissions = [...fence(own)]
      assert.deepEqual(await h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } }), { account: "default", cursor: null })
      assert.equal(h.pending().length, 0, "free source in fenced session opens no question")
      // Non-fenced session: still forces a fresh ask.
      h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      const askFree = h.waitForAsk()
      const pending = h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } })
      await askFree
      assert.equal(h.pending().length, 1, "non-fenced RPC call to effect: ask read must still ask")
      h.releaseAsks()
      await pending
    })

    test("metered source without dailyLimit is refused immediately in fenced session (0 asks), while non-fenced still asks", async () => {
      const own = value((m) => {
        delete m.sources[0]!.input
        m.sources[0]!.cost = { class: "metered", units: [{ per: "post", usd: 0.005 }] }
      })
      const h = makeHarness({ holdAsks: true })
      await h.register(own, handlers())
      h.sessions.get("s1")!.permissions = [...fence(own)]
      await assert.rejects(h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        assert.match(error.message, /daily limit/i)
        return true
      })
      assert.equal(h.pending().length, 0, "unbounded metered source in fenced session must never open a 12h question")

      // Non-fenced session still asks interactively as before.
      h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      const askMetered = h.waitForAsk()
      const pending = h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } })
      await askMetered
      assert.equal(h.pending().length, 1, "non-fenced metered read must still ask")
      h.releaseAsks()
      await pending
    })

    test("metered/billed source with default dailyLimit runs in fenced session without asking (events and snapshot)", async () => {
      const own = value((m) => {
        delete m.sources[0]!.input
        m.sources[0]!.cost = { class: "metered", units: [{ per: "post", usd: 0.005 }] }
        m.sources[0]!.dailyLimit = { limit: 60, unit: "post" }
      })
      const h = makeHarness({ holdAsks: true })
      await h.register(own, handlers())
      h.sessions.get("s1")!.permissions = [...fence(own)]
      assert.deepEqual(await h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } }), { account: "default", cursor: null })
      assert.equal(h.pending().length, 0)

      // Snapshot billed source with dailyLimit (like bigquery.saved).
      const snap = value((m) => {
        m.methods["snap_read"] = { class: "read", accounts: "optional", operations: ["demo.snap.read"] }
        m.sources.push({
          ...structuredClone(m.sources[1]!),
          id: "demo.snap",
          operations: ["demo.snap.read"],
          method: "snap_read",
          cost: { class: "billed", units: [{ per: "gib", usd: 0.00625 }] },
          dailyLimit: { limit: 16, unit: "gib" },
        })
      })
      const h2 = makeHarness({ holdAsks: true })
      await h2.register(snap, handlers({ snap_read: handler({ description: "Snapshot.", output: { type: "object", additionalProperties: true }, run: async () => ({ rows: 1 }) }) }))
      const snapFence = sessionRules(snap.sources[2]!, { source: "demo.snap", account: "default" }, ["default"])
      assert.equal(snapFence.ok, true)
      h2.sessions.get("s1")!.permissions = snapFence.ok ? [...snapFence.value] : []
      assert.deepEqual(await h2.rpc.call("demo", "snap_read", { sessionID: "s1", input: { account: "default" } }), { rows: 1 })
      assert.equal(h2.pending().length, 0)
    })

    test("required user dailyLimit refuses immediately when missing, lacks fields, or is overridden to 0, and runs once set", async () => {
      const ownNoFields = value((m) => {
        delete m.sources[0]!.input
        m.sources[0]!.cost = { class: "billed", units: [{ per: "read", usd: 0.1 }] }
        m.sources[0]!.dailyLimit = { required: true, unit: "read" }
      })
      const hNoFields = makeHarness({ holdAsks: true })
      await hNoFields.register(ownNoFields, handlers())
      hNoFields.sessions.get("s1")!.permissions = [...fence(ownNoFields)]
      await assert.rejects(hNoFields.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        assert.match(error.message, /user-configured daily limit/i)
        return true
      })
      assert.equal(hNoFields.pending().length, 0)

      const own = value((m) => {
        delete m.sources[0]!.input
        m.options.properties.readsPerDay = { type: "number" }
        m.options.properties.maxWarehouseSize = { type: "string" }
        m.options.properties.accounts.additionalProperties.properties.readsPerDay = { type: "number" }
        m.options.properties.accounts.additionalProperties.properties.maxWarehouseSize = { type: "string" }
        m.sources[0]!.cost = { class: "billed", units: [{ per: "read", usd: 0.1 }] }
        m.sources[0]!.dailyLimit = { required: true, unit: "read", fields: ["readsPerDay", "maxWarehouseSize"] }
      })
      const hMissing = makeHarness({ holdAsks: true, options: { readsPerDay: 5 } })
      await hMissing.register(own, handlers())
      hMissing.sessions.get("s1")!.permissions = [...fence(own)]
      await assert.rejects(hMissing.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        assert.match(error.message, /maxWarehouseSize/)
        return true
      })
      assert.equal(hMissing.pending().length, 0)

      // Account-level override to 0 blocks even when top-level default is set.
      const hOverride = makeHarness({ holdAsks: true, options: { readsPerDay: 5, maxWarehouseSize: "2X-Small", accounts: { default: { readsPerDay: 0 } } } })
      await hOverride.register(own, handlers())
      hOverride.sessions.get("s1")!.permissions = [...fence(own)]
      await assert.rejects(hOverride.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        assert.match(error.message, /readsPerDay/)
        return true
      })
      assert.equal(hOverride.pending().length, 0)

      // Configured on the account: runs without asking.
      const hOk = makeHarness({ holdAsks: true, options: { accounts: { default: { readsPerDay: 5, maxWarehouseSize: "2X-Small" } } } })
      await hOk.register(own, handlers())
      hOk.sessions.get("s1")!.permissions = [...fence(own)]
      assert.deepEqual(await hOk.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } }), { account: "default", cursor: null })
      assert.equal(hOk.pending().length, 0)
    })

    test("shared method matches source.input, and wrong-account/extra-method/unscoped sessions still ask", async () => {
      const own = value((m) => {
        m.methods["events_list"].input = {
          type: "object",
          properties: { account: { type: "string" }, source: { type: "string" } },
          additionalProperties: true,
        }
        m.sources[0]!.input = { source: "mentions" }
        m.sources[0]!.cost = { class: "metered", units: [{ per: "post", usd: 0.005 }] }
        m.sources[0]!.dailyLimit = { limit: 60, unit: "post" }
        const unbounded = structuredClone(m.sources[0]!)
        unbounded.id = "demo.unbounded"
        unbounded.input = { source: "unbounded" }
        delete unbounded.dailyLimit
        m.sources.push(unbounded)
      })
      const h = makeHarness({ holdAsks: true, options: { accounts: { default: {}, work: {} } } })
      await h.register(own, handlers({
        events_list: handler({
          description: "List events.",
          input: { type: "object", properties: { source: { type: "string" } }, required: ["source"], additionalProperties: false },
          run: async (input) => ({ source: (input as { source: string }).source }),
        }),
      }))
      const mentionsFence = sessionRules(own.sources[0]!, { source: "demo.messages", account: "work" }, ["default", "work"])
      assert.equal(mentionsFence.ok, true)
      h.sessions.get("s1")!.permissions = mentionsFence.ok ? [...mentionsFence.value] : []
      assert.deepEqual(await h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "work", source: "mentions" } }), { source: "mentions" })
      assert.equal(h.pending().length, 0)

      // Unbounded sibling source on the same method is refused immediately.
      await assert.rejects(h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "work", source: "unbounded" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        assert.match(error.message, /demo\.unbounded/)
        return true
      })
      assert.equal(h.pending().length, 0)

      // Extra method in session rules -> NOT a fenced single-method session -> still asks.
      h.sessions.get("s1")!.permissions = [
        ...(mentionsFence.ok ? mentionsFence.value : []),
        { action: "demo.other_method", resource: "*", effect: "allow" },
      ]
      const askExtra = h.waitForAsk()
      const pExtra = h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "work", source: "mentions" } })
      await askExtra
      assert.equal(h.pending().length, 1, "session allowing extra method must still ask")
      h.releaseAsks()
      await pExtra

      // Unscoped method rule without account-bound op rule -> still asks.
      h.sessions.get("s1")!.permissions = [
        { action: "*", resource: "*", effect: "deny" },
        { action: "demo.events_list", resource: "*", effect: "allow" },
      ]
      const askUnscoped = h.waitForAsk()
      const pUnscoped = h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "work", source: "mentions" } })
      await askUnscoped
      assert.equal(h.pending().length, 1, "session missing account binding must still ask")
      h.releaseAsks()
      await pUnscoped

      // Combining resource "*" with account-bound method rule (in either order) -> still asks.
      for (const mixed of [
        [
          { action: "*", resource: "*", effect: "deny" as const },
          { action: "demo.events_list", resource: "*", effect: "allow" as const },
          { action: "demo.events_list", resource: "work:*", effect: "allow" as const },
        ],
        [
          { action: "*", resource: "*", effect: "deny" as const },
          { action: "demo.events_list", resource: "work:*", effect: "allow" as const },
          { action: "demo.events_list", resource: "*", effect: "allow" as const },
        ],
      ]) {
        h.sessions.get("s1")!.permissions = mixed
        const askMixed = h.waitForAsk()
        const pMixed = h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "work", source: "mentions" } })
        await askMixed
        assert.equal(h.pending().length, 1, "combining resource * and account-bound method rule must still ask")
        h.releaseAsks()
        await pMixed
      }

      // Single-char '?' wildcard in action rule -> rejected as non-fenced (asks instead of bypassing).
      h.sessions.get("s1")!.permissions = [
        { action: "*", resource: "*", effect: "deny" },
        { action: "demo.events_lis?", resource: "*", effect: "allow" },
        { action: "demo.read", resource: "work:demo.messages.list", effect: "allow" },
      ]
      const askWild = h.waitForAsk()
      const pWild = h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "work", source: "mentions" } })
      await askWild
      assert.equal(h.pending().length, 1, "? wildcard in action rule must still ask")
      h.releaseAsks()
      await pWild
    })

    test("shared free+metered method still asks when non-fenced, rejects numeric string '0' overrides, and excludes '?' aliases and plans:true", async () => {
      // Shared method with free source listed first and metered source listed second.
      const mixed = value((m) => {
        m.methods["events_list"].input = {
          type: "object",
          properties: { account: { type: "string" }, mode: { type: "string" } },
          additionalProperties: true,
        }
        m.sources[0]!.input = { mode: "free" }
        const paid = structuredClone(m.sources[0]!)
        paid.id = "demo.paid"
        paid.input = { mode: "paid" }
        paid.cost = { class: "metered", units: [{ per: "post", usd: 0.005 }] }
        m.sources.push(paid)
      })
      const hMixed = makeHarness({ holdAsks: true })
      await hMixed.register(mixed, handlers({
        events_list: handler({
          description: "List events.",
          input: { type: "object", properties: { mode: { type: "string" } }, required: ["mode"], additionalProperties: false },
          run: async (input) => ({ mode: (input as { mode: string }).mode }),
        }),
      }))
      hMixed.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      const askPaid = hMixed.waitForAsk()
      const pPaid = hMixed.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default", mode: "paid" } })
      await askPaid
      assert.equal(hMixed.pending().length, 1, "metered sibling listed after free source must still ask when non-fenced")
      hMixed.releaseAsks()
      await pPaid

      // String numeric override "0" / "-1" on required dailyLimit field must refuse immediately.
      const reqStr = value((m) => {
        delete m.sources[0]!.input
        m.options.properties.accounts.additionalProperties.properties.readsPerDay = { type: "string" }
        m.sources[0]!.cost = { class: "billed", units: [{ per: "read", usd: 0.1 }] }
        m.sources[0]!.dailyLimit = { required: true, unit: "read", fields: ["readsPerDay"] }
      })
      for (const badStr of ["0", "0.0", "-1", "  ", "Infinity", "-Infinity", "NaN", "0x10", "0b10", "0o10"]) {
        const hStr = makeHarness({ holdAsks: true, options: { accounts: { default: { readsPerDay: badStr } } } })
        await hStr.register(reqStr, handlers())
        hStr.sessions.get("s1")!.permissions = [...fence(reqStr)]
        await assert.rejects(hStr.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } }), (error: unknown) => {
          assert.ok(error instanceof RpcDeclaredFailure)
          assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
          assert.match(error.message, /readsPerDay/)
          return true
        })
        assert.equal(hStr.pending().length, 0)
      }

      // Account alias containing '?' is rejected at setup, and a '?' wildcard in an op resource rule never qualifies as fenced.
      const qAlias = value((m) => {
        delete m.sources[0]!.input
        m.sources[0]!.cost = { class: "metered", units: [{ per: "post", usd: 0.005 }] }
        m.sources[0]!.dailyLimit = { limit: 60, unit: "post" }
      })
      const hBadAlias = makeHarness({ holdAsks: true, options: { accounts: { "w?rk": {} } } })
      await assert.rejects(hBadAlias.register(qAlias, handlers()), /OPTIONS_INVALID/)

      const hQ = makeHarness({ holdAsks: true, options: { accounts: { work: {} } } })
      await hQ.register(qAlias, handlers())
      hQ.sessions.get("s1")!.permissions = [
        { action: "*", resource: "*", effect: "deny" },
        { action: "demo.events_list", resource: "*", effect: "allow" },
        { action: "demo.read", resource: "w?rk:demo.messages.list", effect: "allow" },
      ]
      const askQ = hQ.waitForAsk()
      const pQ = hQ.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "work" } })
      await askQ
      assert.equal(hQ.pending().length, 1, "? wildcard in op resource rule must never bypass ask")
      hQ.releaseAsks()
      await pQ

      // plans: true source method with effect: ask must still ask in a fenced session.
      const planSrc = value((m) => {
        delete m.sources[0]!.input
        m.methods["events_list"].plans = true
        m.methods["events_list"].effect = "ask"
        m.methods["commit_events"] = { class: "write", commits: "events_list", accounts: "optional" }
        m.actions.push({
          ...structuredClone(m.actions[0]!),
          id: "demo.messages.events",
          preview: "events_list",
          commit: "commit_events",
        })
      })
      const hPlan = makeHarness({ holdAsks: true })
      await hPlan.register(planSrc, handlers({
        events_list: handler({ description: "Plan events.", run: async () => ({ method: "commit_events" }) }),
        commit_events: handler({ description: "Commit events.", run: async () => ({ ok: true }) }),
      }))
      hPlan.sessions.get("s1")!.permissions = [...fence(planSrc)]
      const askPlan = hPlan.waitForAsk()
      const pPlan = hPlan.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "default" } })
      await askPlan
      assert.equal(hPlan.pending().length, 1, "plans: true method with effect: ask must still ask")
      hPlan.releaseAsks()
      await pPlan
    })

    test("dailyLimit schema accepts both valid forms and rejects invalid or unsafe shapes", () => {
      const okDefault = value((m) => {
        m.sources[0]!.dailyLimit = { limit: 60, unit: "post" }
      })
      assert.equal(checkManifest(okDefault).ok, true)

      const okRequired = value((m) => {
        m.sources[0]!.dailyLimit = { required: true, unit: "read", fields: ["readsPerDay", "maxWarehouseSize"] }
      })
      assert.equal(checkManifest(okRequired).ok, true)

      for (const bad of [
        { limit: 0, unit: "post" },
        { limit: -5, unit: "post" },
        { limit: 1.5, unit: "post" },
        { limit: 60, unit: "POST" },
        { limit: 60, unit: "post", extra: true },
        { required: false, unit: "read" },
        { required: true, unit: "read", fields: ["__proto__"] },
        { required: true, unit: "read", fields: ["a", "a"] },
      ]) {
        const broken = checkManifest(
          manifest((m) => {
            ;(m.sources[0] as unknown as Record<string, unknown>)["dailyLimit"] = bad
          }),
        )
        assert.equal(broken.ok, false, `expected dailyLimit ${JSON.stringify(bad)} to be rejected`)
      }
    })
  })

  describe("paid source calling vendor MCP tools (beta.8)", () => {
    const makePaidManifest = (withDailyLimit: boolean): Manifest => {
      const m = value((draft) => {
        draft.plugin.name = "xread"
        draft.accounts = {
          via: "mcp",
          owner: "self",
          attribution: { kind: "none" },
        }
        draft.sources = [
          {
            id: "xread.mentions",
            kind: "events",
            category: "social",
            private: true,
            reads: "message",
            method: "events_list",
            operations: ["get_users_mentions", "other_metered_read", "write_metered_op", "overlap_spend_read"],
            cost: { class: "metered", units: [{ per: "post", usd: 0.005 }] },
            ...(withDailyLimit ? { dailyLimit: { limit: 60, unit: "post" } } : {}),
          },
          {
            id: "xread.free",
            kind: "events",
            category: "social",
            private: true,
            reads: "message",
            method: "free_events",
            operations: ["get_users_mentions"],
            cost: { class: "free" },
          },
          {
            id: "xread.unbounded",
            kind: "events",
            category: "social",
            private: true,
            reads: "message",
            method: "unbounded_events",
            operations: ["other_source_read"],
            cost: { class: "billed", units: [{ per: "call", usd: 0.02 }] },
          },
        ]
        draft.actions = [
          {
            id: "xread.spend",
            title: "Spend credits",
            description: "Calls a spending action op.",
            reversible: false,
            effects: ["spend"],
            preview: "plan_send",
            commit: "send_message",
            input: { type: "object", additionalProperties: false, properties: {} },
            output: { type: "object", additionalProperties: false, properties: { sent: { type: "boolean" } } },
          },
        ]
        draft.methods = {
          status: { class: "read", accounts: "none" },
          read_no_account: { class: "read", effect: "ask", accounts: "none" },
          probe: { class: "read", accounts: "optional", operations: ["get_users_mentions"] },
          events_list: { class: "read", accounts: "optional", operations: ["get_users_mentions", "other_source_read"] },
          free_events: { class: "read", accounts: "optional", operations: ["get_users_mentions"] },
          unbounded_events: { class: "read", accounts: "optional", operations: ["other_source_read"] },
          plan_send: { class: "read", plans: true, accounts: "optional", operations: ["spend_credits", "overlap_spend_read"] },
          send_message: { class: "send", effect: "ask", commits: "plan_send", accounts: "optional", operations: ["spend_credits", "overlap_spend_read"] },
          "mcp:get_users_mentions": { class: "read", accounts: "optional", operations: ["get_users_mentions"] },
          "mcp:other_metered_read": { class: "read", accounts: "optional", operations: ["other_metered_read"] },
          "mcp:other_source_read": { class: "read", accounts: "optional", operations: ["other_source_read"] },
          "mcp:write_metered_op": { class: "write", accounts: "optional", operations: ["write_metered_op"] },
          "mcp:overlap_spend_read": { class: "read", accounts: "optional", operations: ["overlap_spend_read"] },
          "mcp:write_note": { class: "write", effect: "ask", accounts: "optional", operations: ["write_note"] },
          "mcp:spend_credits": { class: "read", accounts: "optional", operations: ["spend_credits"] },
        }
      })
      const checked = checkManifest(m)
      assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
      return checked.ok ? checked.value : m
    }

    const opts = { options: { accounts: { work: {}, personal: {} } } }
    const paidHandlers = (overrides?: Partial<HandlerTable>): HandlerTable => ({
      status: overrides?.status ?? handler({ description: "Read the plugin's status.", output: OK, run: async () => ({ ok: true }) }),
      read_no_account: overrides?.read_no_account ?? handler({ description: "Read without an account.", output: OK, run: async () => ({ ok: true }) }),
      probe: overrides?.probe ?? handler({ description: "Read the signed-in owner.", run: async (_input, call) => ({ account: call.account, owner: "owner" }) }),
      events_list: overrides?.events_list ?? handler({ description: "List mentions.", run: async (_input, call) => ({ account: call.account }) }),
      free_events: overrides?.free_events ?? handler({ description: "List free events.", run: async (_input, call) => ({ account: call.account }) }),
      unbounded_events: overrides?.unbounded_events ?? handler({ description: "List unbounded events.", run: async (_input, call) => ({ account: call.account }) }),
      plan_send: overrides?.plan_send ?? handler({ description: "Dry-run a spend.", run: async () => ({ method: "send_message" }) }),
      send_message: overrides?.send_message ?? handler({ description: "Spend credits.", output: SENT, run: async () => ({ sent: true }) }),
    })
    const fenceWork = (m: Manifest) => {
      const rules = sessionRules(m.sources[0]!, { source: "xread.mentions", account: "work" }, ["work", "personal"])
      assert.equal(rules.ok, true)
      return rules.ok ? rules.value : []
    }

    // Call the vendor MCP tool through the exact permission.assert + evaluateHooks path the host uses.
    const invokeVendor = async (
      h: ReturnType<typeof makeHarness>,
      action: string,
      call: { sessionID: string; agent: string; messageID: string; id: string },
    ): Promise<void> => {
      await h.ctx.permission.assert({
        sessionID: call.sessionID,
        agent: call.agent,
        action,
        resources: ["*"],
        metadata: { input: {} },
        source: { type: "tool", messageID: call.messageID, id: `vendor_${call.id}` },
      })
    }

    test("asked and approved runs inner paid vendor MCP read; asked and refused blocks it", async () => {
      const m = makePaidManifest(false)
      let vendorRan = 0
      const hOk = makeHarness({ answerAsks: true, ...opts })
      await hOk.register(
        m,
        paidHandlers({
          events_list: handler({
            description: "List mentions.",
            run: async (_input, call) => {
              await invokeVendor(hOk, "xread-work_get_users_mentions", call)
              vendorRan++
              return { account: call.account, items: 1 }
            },
          }),
        }),
      )
      hOk.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      const out = await hOk.rpc.call("xread", "events_list", { sessionID: "s1", input: { account: "work" } })
      assert.deepEqual(out, { account: "work", items: 1 })
      assert.equal(vendorRan, 1, "inner paid read runs after outer ask is approved")
      assert.equal(hOk.assertions[0]?.metadata?.["required"], true, "outer call forced a fresh ask")

      // Refused outer ask: inner vendor MCP read never runs.
      let vendorRefusedRan = 0
      const hDeny = makeHarness({ answerAsks: false, ...opts })
      await hDeny.register(
        m,
        paidHandlers({
          events_list: handler({
            description: "List mentions.",
            run: async (_input, call) => {
              await invokeVendor(hDeny, "xread-work_get_users_mentions", call)
              vendorRefusedRan++
              return { account: call.account }
            },
          }),
        }),
      )
      hDeny.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      await assert.rejects(hDeny.rpc.call("xread", "events_list", { sessionID: "s1", input: { account: "work" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        return true
      })
      assert.equal(vendorRefusedRan, 0)
      assert.equal(hDeny.assertions.length, 1, "refused at outer ask before any vendor call")
    })

    test("fenced background read: with dailyLimit runs declared read; without dailyLimit refuses immediately", async () => {
      // With dailyLimit: skips outer ask AND allows declared inner paid vendor read.
      const mWith = makePaidManifest(true)
      let ranWith = 0
      const hWith = makeHarness({ answerAsks: false, ...opts })
      await hWith.register(
        mWith,
        paidHandlers({
          events_list: handler({
            description: "List mentions.",
            run: async (_input, call) => {
              await invokeVendor(hWith, "xread-work_get_users_mentions", call)
              ranWith++
              return { account: call.account, items: 2 }
            },
          }),
        }),
      )
      hWith.sessions.get("s1")!.permissions = [...fenceWork(mWith)]
      const out = await hWith.rpc.call("xread", "events_list", { sessionID: "s1", input: { account: "work" } })
      assert.deepEqual(out, { account: "work", items: 2 })
      assert.equal(ranWith, 1, "declared paid read runs in fenced dailyLimit session without asking")
      assert.equal(hWith.assertions[0]?.metadata?.["required"], undefined, "outer call did not force a fresh ask")
      assert.equal(hWith.assertions.length, 2, "outer and inner vendor tool both ran through permission.assert")

      // Without dailyLimit: refused immediately at outer gate with 0 asks.
      const mWithout = makePaidManifest(false)
      let ranWithout = 0
      const hWithout = makeHarness({ holdAsks: true, ...opts })
      await hWithout.register(
        mWithout,
        paidHandlers({
          events_list: handler({
            description: "List mentions.",
            run: async (_input, call) => {
              await invokeVendor(hWithout, "xread-work_get_users_mentions", call)
              ranWithout++
              return { account: call.account }
            },
          }),
        }),
      )
      hWithout.sessions.get("s1")!.permissions = [...fenceWork(mWithout)]
      await assert.rejects(hWithout.rpc.call("xread", "events_list", { sessionID: "s1", input: { account: "work" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        assert.match((error.data as { message?: string }).message ?? error.message, /daily limit/i)
        return true
      })
      assert.equal(ranWithout, 0)
      assert.equal(hWithout.pending().length, 0)
      assert.equal(hWithout.assertions.length, 0)
    })

    test("blocks another account, undeclared paid read, cross-source paid op, write tool, overlap spend op, free fenced, accounts:none, and classifier overrides", async () => {
      const m = makePaidManifest(true)
      const cases: Array<{
        name: string
        fenced: boolean
        freeSource?: boolean
        access: string
        action: string
        method?: string
        input?: Record<string, unknown>
        classify?: (tool: string) => unknown
      }> = [
        { name: "other account (asked)", fenced: false, access: "all", action: "xread-personal_get_users_mentions" },
        { name: "other account (fenced)", fenced: true, access: "all", action: "xread-personal_get_users_mentions" },
        { name: "undeclared paid read (fenced)", fenced: true, access: "all", action: "xread-work_other_metered_read" },
        { name: "cross-source paid read in method.operations (fenced)", fenced: true, access: "all", action: "xread-work_other_source_read" },
        { name: "write tool in sourceSpendOps (asked, access: all)", fenced: false, access: "all", action: "xread-work_write_metered_op" },
        { name: "write tool in sourceSpendOps (fenced, access: all)", fenced: true, access: "all", action: "xread-work_write_metered_op" },
        { name: "write tool (asked, ask-changes)", fenced: false, access: "ask-changes", action: "xread-work_write_note" },
        { name: "write tool (fenced)", fenced: true, access: "ask-changes", action: "xread-work_write_note" },
        { name: "spending action op (asked)", fenced: false, access: "all", action: "xread-work_spend_credits" },
        { name: "spending action op (fenced)", fenced: true, access: "all", action: "xread-work_spend_credits" },
        { name: "overlapping spend op with classifyMcpCall forced:true (fenced)", fenced: true, access: "all", action: "xread-work_overlap_spend_read", classify: () => ({ class: "read", forced: true }) },
        { name: "overlapping spend op with classifyMcpCall write (asked)", fenced: false, access: "all", action: "xread-work_overlap_spend_read", classify: () => ({ class: "write" }) },
        { name: "free source fenced calling paid read", fenced: true, freeSource: true, access: "all", action: "xread-work_get_users_mentions", method: "free_events" },
        { name: "accounts: none asked method calling paid read", fenced: false, access: "all", action: "xread-work_get_users_mentions", method: "read_no_account", input: {} },
        {
          name: "classifyMcpCall read+forced:true (asked)",
          fenced: false,
          access: "all",
          action: "xread-work_get_users_mentions",
          classify: () => ({ class: "read", forced: true }),
        },
        {
          name: "classifyMcpCall read+forced:true (fenced)",
          fenced: true,
          access: "all",
          action: "xread-work_get_users_mentions",
          classify: () => ({ class: "read", forced: true }),
        },
        {
          name: "classifyMcpCall read->write (asked)",
          fenced: false,
          access: "all",
          action: "xread-work_get_users_mentions",
          classify: () => ({ class: "write" }),
        },
        {
          name: "classifyMcpCall read->write (fenced)",
          fenced: true,
          access: "all",
          action: "xread-work_get_users_mentions",
          classify: () => ({ class: "write" }),
        },
        ...(["send", "share", "delete", "admin", "export"] as const).map((cls) => ({
          name: `classifyMcpCall read->${cls} (asked)`,
          fenced: false,
          access: "all",
          action: "xread-work_get_users_mentions",
          classify: () => ({ class: cls }),
        })),
      ]
      for (const tc of cases) {
        const methodName = tc.method ?? "events_list"
        let ran = 0
        let innerError: unknown
        // Note: on the outer ask (non-fenced), simulate the user approving ONLY the outer ask; inner vendor calls refuse.
        const h = makeHarness({ answerAsks: false, options: { access: tc.access, ...opts.options } })
        if (!tc.fenced) {
          let first = true
          const origAssert = h.ctx.permission.assert.bind(h.ctx.permission)
          h.ctx.permission.assert = async (input) => {
            if (first && input.action === `xread.${methodName}`) {
              first = false
              h.assertions.push({ sessionID: input.sessionID, action: input.action, resources: input.resources, ...(input.metadata === undefined ? {} : { metadata: input.metadata }) })
              return
            }
            return origAssert(input)
          }
        }
        const innerRun = handler({
          description: "Invoke inner vendor tool.",
          run: async (_input, call) => {
            if (tc.fenced) {
              // Simulate a misconfigured/bypassed rule effect AFTER isFencedSourceSession passed so the inner call
              // actually reaches mcp-guard's methodAllowanceCovers() gate instead of stopping at the session deny `*`.
              h.sessions.get("s1")!.permissions = [
                ...(h.sessions.get("s1")!.permissions ?? []),
                { action: tc.action, resource: "*", effect: "allow" },
              ]
            }
            try {
              await invokeVendor(h, tc.action, call)
            } catch (error) {
              innerError = error
              throw error
            }
            ran++
            return methodName === "read_no_account" ? { ok: true } : { account: call.account }
          },
        })
        await h.register(
          m,
          paidHandlers({ [methodName]: innerRun }),
          tc.classify === undefined ? undefined : { classifyMcpCall: tc.classify as never },
        )
        if (tc.fenced) {
          const targetSource = tc.freeSource ? m.sources[1]! : m.sources[0]!
          const fencedRules = sessionRules(targetSource, { source: targetSource.id, account: "work" }, ["work", "personal"])
          assert.equal(fencedRules.ok, true, tc.name)
          h.sessions.get("s1")!.permissions = fencedRules.ok ? [...fencedRules.value] : []
        } else {
          h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
        }
        await assert.rejects(
          h.rpc.call("xread", methodName, { sessionID: "s1", input: tc.input ?? { account: "work" } }),
          (error: unknown) => {
            assert.ok(error instanceof RpcDeclaredFailure, tc.name)
            return true
          },
          `expected ${tc.name} to be refused`,
        )
        assert.equal(ran, 0, `${tc.name} must never execute inner vendor tool`)
        assert.match(String(innerError), /denied|ask|Permission/i, `${tc.name} inner call must fail with permission denial`)
        assert.equal(h.assertions.length, 2, `${tc.name} must pass outer gate and refuse inner vendor tool in mcp-guard`)
        assert.equal(h.assertions[1]?.metadata?.["required"], true, `${tc.name} inner vendor call must stay forced`)
      }

      // Direct raw call to the metered MCP read tool outside any outer method still forces a fresh ask.
      const hDirect = makeHarness({ answerAsks: false, ...opts })
      await hDirect.register(m, paidHandlers())
      hDirect.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      await assert.rejects(
        hDirect.ctx.permission.assert({
          sessionID: "s1",
          agent: "build",
          action: "xread-work_get_users_mentions",
          resources: ["*"],
          metadata: { input: {} },
        }),
        /denied|ask|Permission/i,
        "direct raw call to metered MCP read must still force a fresh ask",
      )
      assert.equal(hDirect.assertions[0]?.metadata?.["required"], true)

      // classifyMcpCall returning { class: "read", forced: false } must still force direct raw calls to paid reads.
      const hDirectReadOverride = makeHarness({ answerAsks: false, ...opts })
      await hDirectReadOverride.register(m, paidHandlers(), {
        classifyMcpCall: (() => ({ class: "read", forced: false })) as never,
      })
      hDirectReadOverride.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      await assert.rejects(
        hDirectReadOverride.ctx.permission.assert({
          sessionID: "s1",
          agent: "build",
          action: "xread-work_get_users_mentions",
          resources: ["*"],
          metadata: { input: {} },
        }),
        /denied|ask|Permission/i,
        "direct raw call with read+forced:false override must still force a fresh ask",
      )
      assert.equal(hDirectReadOverride.assertions[0]?.metadata?.["required"], true)
    })

    test("overlapping read-class op shared by metered source and spend action (x-plugin get_users_me case)", async () => {
      const withOverlapDeclared = (withDailyLimit: boolean): Manifest => {
        const base = makePaidManifest(withDailyLimit)
        return {
          ...base,
          methods: {
            ...base.methods,
            events_list: {
              ...base.methods["events_list"]!,
              operations: [...(base.methods["events_list"]?.operations ?? []), "overlap_spend_read"],
            },
          },
        }
      }
      // 0. Undeclared in events_list.operations: still refused even when source.operations lists it.
      const mUndeclared = makePaidManifest(true)
      const hUndeclared = makeHarness({ answerAsks: false, ...opts })
      await hUndeclared.register(
        mUndeclared,
        paidHandlers({
          events_list: handler({
            description: "List mentions.",
            run: async (_input, call) => {
              await invokeVendor(hUndeclared, "xread-work_overlap_spend_read", call)
              return { account: call.account }
            },
          }),
        }),
      )
      hUndeclared.sessions.get("s1")!.permissions = [...fenceWork(mUndeclared)]
      await assert.rejects(hUndeclared.rpc.call("xread", "events_list", { sessionID: "s1", input: { account: "work" } }), RpcDeclaredFailure)

      // 1. Fenced dailyLimit background read calling shared read-class op: works, 0 asks.
      const mWith = withOverlapDeclared(true)
      let ranWith = 0
      const hWith = makeHarness({ answerAsks: false, ...opts })
      await hWith.register(
        mWith,
        paidHandlers({
          events_list: handler({
            description: "List mentions.",
            run: async (_input, call) => {
              await invokeVendor(hWith, "xread-work_overlap_spend_read", call)
              ranWith++
              return { account: call.account }
            },
          }),
        }),
      )
      hWith.sessions.get("s1")!.permissions = [...fenceWork(mWith)]
      const resWith = await hWith.rpc.call("xread", "events_list", { sessionID: "s1", input: { account: "work" } })
      assert.deepEqual(resWith, { account: "work" })
      assert.equal(ranWith, 1)
      assert.equal(hWith.pending().length, 0)

      // 2. Same without dailyLimit: refused immediately, 0 asks.
      const mWithout = withOverlapDeclared(false)
      let ranWithout = 0
      const hWithout = makeHarness({ holdAsks: true, ...opts })
      await hWithout.register(
        mWithout,
        paidHandlers({
          events_list: handler({
            description: "List mentions.",
            run: async (_input, call) => {
              await invokeVendor(hWithout, "xread-work_overlap_spend_read", call)
              ranWithout++
              return { account: call.account }
            },
          }),
        }),
      )
      hWithout.sessions.get("s1")!.permissions = [...fenceWork(mWithout)]
      await assert.rejects(hWithout.rpc.call("xread", "events_list", { sessionID: "s1", input: { account: "work" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        return true
      })
      assert.equal(ranWithout, 0)
      assert.equal(hWithout.pending().length, 0)

      // 3. Asked outer read calling shared read-class op: works.
      let ranAsked = 0
      const hAsked = makeHarness({ answerAsks: false, ...opts })
      const origAssert = hAsked.ctx.permission.assert.bind(hAsked.ctx.permission)
      let first = true
      hAsked.ctx.permission.assert = async (input) => {
        if (first && input.action === "xread.events_list") {
          first = false
          hAsked.assertions.push({ sessionID: input.sessionID, action: input.action, resources: input.resources, ...(input.metadata === undefined ? {} : { metadata: input.metadata }) })
          return
        }
        return origAssert(input)
      }
      await hAsked.register(
        mWith,
        paidHandlers({
          events_list: handler({
            description: "List mentions.",
            run: async (_input, call) => {
              await invokeVendor(hAsked, "xread-work_overlap_spend_read", call)
              ranAsked++
              return { account: call.account }
            },
          }),
        }),
      )
      hAsked.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      const resAsked = await hAsked.rpc.call("xread", "events_list", { sessionID: "s1", input: { account: "work" } })
      assert.deepEqual(resAsked, { account: "work" })
      assert.equal(ranAsked, 1)

      // 4. Direct raw call to the shared read-class op still forces a fresh ask.
      const hDirect = makeHarness({ answerAsks: false, ...opts })
      await hDirect.register(mWith, paidHandlers())
      hDirect.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      await assert.rejects(
        hDirect.ctx.permission.assert({
          sessionID: "s1",
          agent: "build",
          action: "xread-work_overlap_spend_read",
          resources: ["*"],
          metadata: { input: {} },
        }),
        /denied|ask|Permission/i,
      )
      assert.equal(hDirect.assertions[0]?.metadata?.["required"], true)

      // 5. Action-only spending op on a multi-op mcp:<tool> row that also lists a metered source op stays blocked (fenced & asked).
      const mMultiOpSpend: Manifest = {
        ...mWith,
        methods: {
          ...mWith.methods,
          events_list: {
            ...mWith.methods["events_list"]!,
            operations: [...(mWith.methods["events_list"]?.operations ?? []), "spend_credits"],
          },
          "mcp:spend_credits": {
            class: "read",
            accounts: "optional",
            operations: ["spend_credits", "get_users_mentions"],
          },
        },
      }
      let ranMulti = 0
      const hMultiFenced = makeHarness({ answerAsks: false, ...opts })
      await hMultiFenced.register(
        mMultiOpSpend,
        paidHandlers({
          events_list: handler({
            description: "List mentions.",
            run: async (_input, call) => {
              await invokeVendor(hMultiFenced, "xread-work_spend_credits", call)
              ranMulti++
              return { account: call.account }
            },
          }),
        }),
      )
      hMultiFenced.sessions.get("s1")!.permissions = [...fenceWork(mMultiOpSpend)]
      await assert.rejects(hMultiFenced.rpc.call("xread", "events_list", { sessionID: "s1", input: { account: "work" } }), RpcDeclaredFailure)
      assert.equal(ranMulti, 0)

      const hMultiAsked = makeHarness({ answerAsks: false, ...opts })
      const origMultiAssert = hMultiAsked.ctx.permission.assert.bind(hMultiAsked.ctx.permission)
      let firstMulti = true
      hMultiAsked.ctx.permission.assert = async (input) => {
        if (firstMulti && input.action === "xread.events_list") {
          firstMulti = false
          hMultiAsked.assertions.push({ sessionID: input.sessionID, action: input.action, resources: input.resources, ...(input.metadata === undefined ? {} : { metadata: input.metadata }) })
          return
        }
        return origMultiAssert(input)
      }
      await hMultiAsked.register(
        mMultiOpSpend,
        paidHandlers({
          events_list: handler({
            description: "List mentions.",
            run: async (_input, call) => {
              await invokeVendor(hMultiAsked, "xread-work_spend_credits", call)
              ranMulti++
              return { account: call.account }
            },
          }),
        }),
      )
      hMultiAsked.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      await assert.rejects(hMultiAsked.rpc.call("xread", "events_list", { sessionID: "s1", input: { account: "work" } }), RpcDeclaredFailure)
      assert.equal(ranMulti, 0)

      // 6. Wildcard mcp:* listing a metered source op in item.operations never grants overlap exception to an action-only spending op.
      const { "mcp:spend_credits": _removed, ...withoutExactSpend } = mMultiOpSpend.methods
      const mWildcardSpend: Manifest = {
        ...mMultiOpSpend,
        methods: {
          ...withoutExactSpend,
          "mcp:*": { class: "read", accounts: "optional", operations: ["get_users_mentions"] },
        },
      }
      let ranWild = 0
      const hWild = makeHarness({ answerAsks: false, ...opts })
      await hWild.register(
        mWildcardSpend,
        paidHandlers({
          events_list: handler({
            description: "List mentions.",
            run: async (_input, call) => {
              await invokeVendor(hWild, "xread-work_spend_credits", call)
              ranWild++
              return { account: call.account }
            },
          }),
        }),
      )
      hWild.sessions.get("s1")!.permissions = [...fenceWork(mWildcardSpend)]
      await assert.rejects(hWild.rpc.call("xread", "events_list", { sessionID: "s1", input: { account: "work" } }), RpcDeclaredFailure)
      assert.equal(ranWild, 0)

      // 7. Asked non-read commit method (commit_action) calling declared overlapping read-class op (x-plugin commit_bookmark_add -> get_users_me) succeeds on same account.
      const mWithCommit: Manifest = {
        ...mWith,
        actions: [
          ...mWith.actions,
          {
            id: "xread.bookmark",
            title: "Bookmark item",
            description: "Writes a bookmark after reading owner.",
            reversible: false,
            effects: ["local"],
            preview: "plan_action",
            commit: "commit_action",
            input: { type: "object", additionalProperties: false, properties: {} },
            output: { type: "object", additionalProperties: false, properties: { sent: { type: "boolean" } } },
          },
        ],
        methods: {
          ...mWith.methods,
          plan_action: { class: "read", plans: true, accounts: "optional", operations: ["overlap_spend_read"] },
          commit_action: { class: "write", effect: "ask", commits: "plan_action", accounts: "none", operations: ["spend_credits", "overlap_spend_read"] },
        },
      }
      const mintPlan = async (h: ReturnType<typeof makeHarness>): Promise<string> => {
        const p = (await h.rpc.call("xread", "plan_action", { sessionID: "s1", input: { account: "work" } })) as { planId: string }
        return p.planId
      }
      const commitHandlers = (commitRun: MethodHandler["run"]): HandlerTable => ({
        ...paidHandlers(),
        plan_action: handler({ description: "Dry-run bookmark.", run: async () => ({ method: "commit_action" }) }),
        commit_action: handler({ description: "Commit bookmark.", output: SENT, run: commitRun }),
      })
      const hCommitAsked = makeHarness({ answerAsks: false, ...opts })
      const origCommitAssert = hCommitAsked.ctx.permission.assert.bind(hCommitAsked.ctx.permission)
      let firstCommit = true
      hCommitAsked.ctx.permission.assert = async (input) => {
        if (firstCommit && input.action === "xread.commit_action") {
          firstCommit = false
          hCommitAsked.assertions.push({ sessionID: input.sessionID, action: input.action, resources: input.resources, ...(input.metadata === undefined ? {} : { metadata: input.metadata }) })
          return
        }
        return origCommitAssert(input)
      }
      let ranCommitRead = 0
      await hCommitAsked.register(
        mWithCommit,
        commitHandlers(async (_input, call) => {
          await invokeVendor(hCommitAsked, "xread-work_overlap_spend_read", call)
          ranCommitRead++
          return { sent: true }
        }),
      )
      hCommitAsked.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      const commitPlanId = await mintPlan(hCommitAsked)
      const commitRes = await hCommitAsked.rpc.call("xread", "commit_action", { sessionID: "s1", input: { planId: commitPlanId } })
      assert.deepEqual(commitRes, { sent: true })
      assert.equal(ranCommitRead, 1)

      // 8. Unasked (rule-allowed) non-read method calling overlapping read-class op stays refused.
      const mUnaskedWrite: Manifest = {
        ...mWith,
        methods: {
          ...mWith.methods,
          write_helper: { class: "write", accounts: "optional", operations: ["overlap_spend_read"] },
        },
      }
      let ranCommitUnasked = 0
      const hCommitUnasked = makeHarness({ answerAsks: false, ...opts })
      await hCommitUnasked.register(
        mUnaskedWrite,
        {
          ...paidHandlers(),
          write_helper: handler({
            description: "Unasked write method.",
            output: OK,
            run: async (_input, call) => {
              await invokeVendor(hCommitUnasked, "xread-work_overlap_spend_read", call)
              ranCommitUnasked++
              return { ok: true }
            },
          }),
        },
      )
      hCommitUnasked.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      await assert.rejects(hCommitUnasked.rpc.call("xread", "write_helper", { sessionID: "s1", input: { account: "work" } }), RpcDeclaredFailure)
      assert.equal(ranCommitUnasked, 0)

      // 9. Asked commit method calling action-only spend op (not in sourceSpendOps) stays refused without action allowance.
      let ranCommitSpendOnly = 0
      const hCommitSpendOnly = makeHarness({ answerAsks: false, ...opts })
      const origSpendAssert = hCommitSpendOnly.ctx.permission.assert.bind(hCommitSpendOnly.ctx.permission)
      let firstSpend = true
      hCommitSpendOnly.ctx.permission.assert = async (input) => {
        if (firstSpend && input.action === "xread.commit_action") {
          firstSpend = false
          hCommitSpendOnly.assertions.push({ sessionID: input.sessionID, action: input.action, resources: input.resources, ...(input.metadata === undefined ? {} : { metadata: input.metadata }) })
          return
        }
        return origSpendAssert(input)
      }
      await hCommitSpendOnly.register(
        mWithCommit,
        commitHandlers(async (_input, call) => {
          await invokeVendor(hCommitSpendOnly, "xread-work_spend_credits", call)
          ranCommitSpendOnly++
          return { sent: true }
        }),
      )
      hCommitSpendOnly.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      const spendPlanId = await mintPlan(hCommitSpendOnly)
      await assert.rejects(hCommitSpendOnly.rpc.call("xread", "commit_action", { sessionID: "s1", input: { planId: spendPlanId } }), RpcDeclaredFailure)
      assert.equal(ranCommitSpendOnly, 0)

      // 10. Asked commit method calling overlapping read-class op on a DIFFERENT account stays refused.
      let ranCommitWrongAcct = 0
      const hCommitWrongAcct = makeHarness({ answerAsks: false, ...opts })
      const origWrongAssert = hCommitWrongAcct.ctx.permission.assert.bind(hCommitWrongAcct.ctx.permission)
      let firstWrong = true
      hCommitWrongAcct.ctx.permission.assert = async (input) => {
        if (firstWrong && input.action === "xread.commit_action") {
          firstWrong = false
          hCommitWrongAcct.assertions.push({ sessionID: input.sessionID, action: input.action, resources: input.resources, ...(input.metadata === undefined ? {} : { metadata: input.metadata }) })
          return
        }
        return origWrongAssert(input)
      }
      await hCommitWrongAcct.register(
        mWithCommit,
        commitHandlers(async (_input, call) => {
          await invokeVendor(hCommitWrongAcct, "xread-personal_overlap_spend_read", call)
          ranCommitWrongAcct++
          return { sent: true }
        }),
      )
      hCommitWrongAcct.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      const wrongPlanId = await mintPlan(hCommitWrongAcct)
      await assert.rejects(hCommitWrongAcct.rpc.call("xread", "commit_action", { sessionID: "s1", input: { planId: wrongPlanId } }), RpcDeclaredFailure)
      assert.equal(ranCommitWrongAcct, 0)

      // 11. Multi-op mcp:overlap_spend_read (or mcp:*) listing an action-only spending op (spend_credits) must NOT get sourceSpending: true.
      for (const [label, methodOverrides] of [
        ["mcp:overlap_spend_read", { "mcp:overlap_spend_read": { class: "read" as const, accounts: "optional" as const, operations: ["overlap_spend_read", "spend_credits"] } }],
        [
          "mcp:*",
          {
            "mcp:*": { class: "read" as const, accounts: "optional" as const, operations: ["spend_credits"] },
          },
        ],
      ] as const) {
        const baseMethods = { ...mWith.methods }
        if (label === "mcp:*") delete baseMethods["mcp:overlap_spend_read"]
        const mPoisoned: Manifest = { ...mWith, methods: { ...baseMethods, ...methodOverrides } }
        let ranPoisoned = 0
        const hPoisoned = makeHarness({ answerAsks: false, ...opts })
        await hPoisoned.register(
          mPoisoned,
          paidHandlers({
            events_list: handler({
              description: "List mentions.",
              run: async (_input, call) => {
                await invokeVendor(hPoisoned, "xread-work_overlap_spend_read", call)
                ranPoisoned++
                return { account: call.account }
              },
            }),
          }),
        )
        hPoisoned.sessions.get("s1")!.permissions = [...fenceWork(mPoisoned)]
        await assert.rejects(hPoisoned.rpc.call("xread", "events_list", { sessionID: "s1", input: { account: "work" } }), RpcDeclaredFailure, label)
        assert.equal(ranPoisoned, 0, label)
      }
    })

    test("matchSourceForCall picks unique strict-superset source input and fails closed on incomparable ties", async () => {
      const m = manifest((draft) => {
        draft.plugin.name = "aff"
        draft.accounts = { via: "integration", profile: { $ref: "#/options/properties/accounts/additionalProperties" }, owner: "mailto" }
        draft.events = {}
        draft.actions = []
        draft.sources = [
          {
            id: "aff.meetings",
            kind: "events",
            category: "work",
            private: true,
            reads: "meeting",
            method: "events_list",
            input: { source: "affinity" },
            operations: ["get_meetings"],
            cost: { class: "metered", units: [{ per: "call", usd: 0.01 }] },
            dailyLimit: { limit: 60, unit: "call" },
          },
          {
            id: "aff.companies",
            kind: "snapshot",
            category: "work",
            private: true,
            output: "x-aff/companies",
            method: "events_list",
            input: { source: "affinity", list: "companies" },
            operations: ["get_companies"],
            cost: { class: "metered", units: [{ per: "call", usd: 0.01 }] },
            dailyLimit: { limit: 60, unit: "call" },
          },
          {
            id: "aff.nolimit",
            kind: "snapshot",
            category: "work",
            private: true,
            output: "x-aff/companies",
            method: "events_list",
            input: { source: "affinity", list: "nolimit" },
            operations: ["get_companies"],
            cost: { class: "metered", units: [{ per: "call", usd: 0.01 }] },
          },
          {
            id: "aff.tiea",
            kind: "snapshot",
            category: "work",
            private: true,
            output: "x-aff/companies",
            method: "events_list",
            input: { source: "affinity", a: "1" },
            operations: ["get_companies"],
            cost: { class: "metered", units: [{ per: "call", usd: 0.01 }] },
            dailyLimit: { limit: 60, unit: "call" },
          },
          {
            id: "aff.tieb",
            kind: "snapshot",
            category: "work",
            private: true,
            output: "x-aff/companies",
            method: "events_list",
            input: { source: "affinity", b: "2" },
            operations: ["get_companies"],
            cost: { class: "metered", units: [{ per: "call", usd: 0.01 }] },
            dailyLimit: { limit: 60, unit: "call" },
          },
        ]
        draft.methods = {
          status: { class: "read", accounts: "none" },
          probe: { class: "read", accounts: "optional", operations: ["get_meetings"] },
          events_list: { class: "read", effect: "ask", accounts: "optional", operations: ["get_meetings", "get_companies"] },
        }
      })
      const checked = checkManifest(m)
      assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
      const valid = checked.ok ? checked.value : m
      const h = makeHarness({ answerAsks: false, options: { access: "all", accounts: { work: {} } } })
      await h.register(valid, {
        status: handler({ description: "Status.", output: OK, run: async () => ({ ok: true }) }),
        probe: handler({ description: "Probe.", run: async (_input, call) => ({ account: call.account }) }),
        events_list: handler({
          description: "List.",
          input: {
            type: "object",
            properties: {
              source: { type: "string" },
              list: { type: "string" },
              a: { type: "string" },
              b: { type: "string" },
            },
            additionalProperties: false,
          },
          run: async (input, call) => ({ account: call.account, input }),
        }),
      })
      // 1. Subset { source: "affinity" } matches aff.meetings (no ask).
      const fMeetings = sessionRules(valid.sources[0]!, { source: valid.sources[0]!.id, account: "work" }, ["work"])
      assert.equal(fMeetings.ok, true)
      h.sessions.get("s1")!.permissions = fMeetings.ok ? [...fMeetings.value] : []
      assert.deepEqual(await h.rpc.call("aff", "events_list", { sessionID: "s1", input: { account: "work", source: "affinity" } }), { account: "work", input: { source: "affinity" } })

      // 2. Strict superset { source: "affinity", list: "companies" } matches aff.companies (no ask).
      const fCompanies = sessionRules(valid.sources[1]!, { source: valid.sources[1]!.id, account: "work" }, ["work"])
      assert.equal(fCompanies.ok, true)
      h.sessions.get("s1")!.permissions = fCompanies.ok ? [...fCompanies.value] : []
      assert.deepEqual(await h.rpc.call("aff", "events_list", { sessionID: "s1", input: { account: "work", source: "affinity", list: "companies" } }), { account: "work", input: { source: "affinity", list: "companies" } })

      // 3. Strict superset WITHOUT dailyLimit refuses immediately (never falls back to aff.meetings).
      const fNoLimit = sessionRules(valid.sources[2]!, { source: valid.sources[2]!.id, account: "work" }, ["work"])
      assert.equal(fNoLimit.ok, true)
      h.sessions.get("s1")!.permissions = fNoLimit.ok ? [...fNoLimit.value] : []
      await assert.rejects(h.rpc.call("aff", "events_list", { sessionID: "s1", input: { account: "work", source: "affinity", list: "nolimit" } }), RpcDeclaredFailure)

      // 4. Incomparable tie { source: "affinity", a: "1", b: "2" } fails closed (asks -> refused when answerAsks: false).
      const fTie = sessionRules(valid.sources[3]!, { source: valid.sources[3]!.id, account: "work" }, ["work"])
      assert.equal(fTie.ok, true)
      h.sessions.get("s1")!.permissions = fTie.ok ? [...fTie.value] : []
      await assert.rejects(h.rpc.call("aff", "events_list", { sessionID: "s1", input: { account: "work", source: "affinity", a: "1", b: "2" } }), RpcDeclaredFailure)
    })

    test("accountless plugin (hasAccounts: false) with paid dailyLimit source handles asked and fenced reads", async () => {
      const makeAccountlessPaidManifest = (withDailyLimit: boolean): Manifest => {
        const m = manifest((draft) => {
          draft.plugin.name = "xlocal"
          delete draft.accounts
          delete draft.options.properties.accounts
          draft.events = {}
          draft.sources = [
            {
              id: "xlocal.mentions",
              kind: "events",
              category: "social",
              private: true,
              reads: "message",
              method: "events_list",
              operations: ["get_users_mentions"],
              cost: { class: "metered", units: [{ per: "post", usd: 0.005 }] },
              ...(withDailyLimit ? { dailyLimit: { limit: 60, unit: "post" } } : {}),
            },
          ]
          draft.actions = []
          draft.methods = {
            status: { class: "read", accounts: "none" },
            events_list: { class: "read", accounts: "none", operations: ["get_users_mentions"] },
            "mcp:get_users_mentions": { class: "read", accounts: "none", operations: ["get_users_mentions"] },
          }
        })
        const checked = checkManifest(m)
        assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
        return checked.ok ? checked.value : m
      }

      // Asked and approved on an accountless plugin allows its inner paid read even though events_list declares accounts: "none".
      const mAsk = makeAccountlessPaidManifest(false)
      assert.equal(mAsk.accounts, undefined)
      let askedRan = 0
      const hAsk = makeHarness({ answerAsks: true, options: { access: "all" } })
      await hAsk.register(mAsk, {
        status: handler({ description: "Read the plugin's status.", output: OK, run: async () => ({ ok: true }) }),
        events_list: handler({
          description: "List mentions.",
          run: async (_input, call) => {
            await invokeVendor(hAsk, "xlocal_get_users_mentions", call)
            askedRan++
            return { account: call.account, items: 1 }
          },
        }),
      })
      hAsk.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      const askedOut = await hAsk.rpc.call("xlocal", "events_list", { sessionID: "s1", input: {} })
      assert.deepEqual(askedOut, { account: "default", items: 1 })
      assert.equal(askedRan, 1, "inner paid read runs after outer ask is approved on accountless plugin")
      assert.equal(hAsk.assertions[0]?.metadata?.["required"], true, "outer call forced a fresh ask")
      assert.equal(hAsk.assertions.length, 2, "outer and inner vendor tool both ran through permission.assert")

      // Fenced background read with dailyLimit on an accountless plugin skips the outer ask and allows the declared paid read.
      const mFenced = makeAccountlessPaidManifest(true)
      let fencedRan = 0
      const hFenced = makeHarness({ answerAsks: false, options: { access: "all" } })
      await hFenced.register(mFenced, {
        status: handler({ description: "Read the plugin's status.", output: OK, run: async () => ({ ok: true }) }),
        events_list: handler({
          description: "List mentions.",
          run: async (_input, call) => {
            await invokeVendor(hFenced, "xlocal_get_users_mentions", call)
            fencedRan++
            return { account: call.account, items: 2 }
          },
        }),
      })
      const fencedRules = sessionRules(mFenced.sources[0]!, { source: "xlocal.mentions", account: "default" }, ["default"])
      assert.equal(fencedRules.ok, true)
      hFenced.sessions.get("s1")!.permissions = fencedRules.ok ? [...fencedRules.value] : []
      const fencedOut = await hFenced.rpc.call("xlocal", "events_list", { sessionID: "s1", input: {} })
      assert.deepEqual(fencedOut, { account: "default", items: 2 })
      assert.equal(fencedRan, 1, "declared paid read runs in fenced dailyLimit session on accountless plugin")
      assert.equal(hFenced.assertions[0]?.metadata?.["required"], undefined, "outer call did not force a fresh ask")
      assert.equal(hFenced.assertions.length, 2, "outer and inner vendor tool both ran through permission.assert")

      // Fenced background read without dailyLimit on an accountless plugin still refuses immediately with 0 asks.
      let fencedUnboundedRan = 0
      const hUnbounded = makeHarness({ holdAsks: true, options: { access: "all" } })
      await hUnbounded.register(mAsk, {
        status: handler({ description: "Read the plugin's status.", output: OK, run: async () => ({ ok: true }) }),
        events_list: handler({
          description: "List mentions.",
          run: async (_input, call) => {
            await invokeVendor(hUnbounded, "xlocal_get_users_mentions", call)
            fencedUnboundedRan++
            return { account: call.account }
          },
        }),
      })
      const unboundedRules = sessionRules(mAsk.sources[0]!, { source: "xlocal.mentions", account: "default" }, ["default"])
      assert.equal(unboundedRules.ok, true)
      hUnbounded.sessions.get("s1")!.permissions = unboundedRules.ok ? [...unboundedRules.value] : []
      await assert.rejects(hUnbounded.rpc.call("xlocal", "events_list", { sessionID: "s1", input: {} }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        assert.match((error.data as { message?: string }).message ?? error.message, /daily limit/i)
        return true
      })
      assert.equal(fencedUnboundedRan, 0)
      assert.equal(hUnbounded.pending().length, 0)
      assert.equal(hUnbounded.assertions.length, 0)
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
    await h.register( demo, handlers(), {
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
    await h.register( demo, handlers(), {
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
    const granted = { planId: await planId(h, undefined, "consumer:demo") }
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input: granted, grant: tokenFor(granted), consumer: "consumer:demo" }), { sent: true })
    // A valid grant is a confirmation, not a bypass of a session deny.
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "deny" }]
    const denied = { planId: await planId(h, undefined, "consumer:demo") }
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: denied, grant: tokenFor(denied), consumer: "consumer:demo" }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
      return true
    })

    // A valid grant cannot bypass an operator OpenCode policies deny either (#186).
    const hPolicy = makeHarness({ options: { access: "all" }, policies: [{ action: "tool.use", resource: "*", effect: "deny" }] })
    await hPolicy.register( demo, handlers(), {
      grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", store: { consume: async () => true }, now: () => now },
    })
    // Plan directly via handler-independent minting or read allowed before policy check: test with allow on plan_send by scoping policy to send_message.
    const hScopedPolicy = makeHarness({
      options: { access: "all" },
      policies: [{ action: "tool.use", resource: "demo.send_message:*", effect: "deny" }],
    })
    await hScopedPolicy.register( demo, handlers(), {
      grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", store: { consume: async () => true }, now: () => now },
    })
    const policyPlan = { planId: await planId(hScopedPolicy, undefined, "consumer:demo") }
    await assert.rejects(
      hScopedPolicy.rpc.call("demo", "send_message", { sessionID: "s1", input: policyPlan, grant: tokenFor(policyPlan), consumer: "consumer:demo" }),
      (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        return true
      },
    )
  })

  test("a non-read RPC commit with an allow rule asks freshly, and a denied ask leaves the plan committable", async () => {
    const h = makeHarness({ answerAsks: false })
    await h.register( demo, handlers())
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const input = { planId: await planId(h) }
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal(error.type, "failed")
      assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
      return true
    })
    assert.ok(h.assertions.some((asserted) => asserted.action === "demo.send_message"), "the allow rule did not skip the fresh ask")
    h.setAnswerAsks(true)
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input }), { sent: true })
  })

  test("a declined ask releases the plan", async () => {
    const h = makeHarness({ answerAsks: false })
    await h.register( demo, handlers())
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
    await h.register( demo, handlers())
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
    await h.register( demo, handlers({ send_message: handler({ output: SENT, run: async () => Promise.reject(new Error("the provider failed")) }) }))
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (plan.output as { planId: string }).planId
    await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId }, context()), /UNAVAILABLE/)
    await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId }, context()), (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      assert.match(message, /^PLAN_USED: /)
      assert.match(message, /Reconcile the outcome from the provider/)
      assert.match(message, /authorised status lookup/)
      assert.equal(/fresh single-use grant|try again/i.test(message), false)
      return true
    })
  })

  test("an aborted tool ask releases the plan and the abandoned call never runs the handler", async () => {
    const h = makeHarness({ holdAsks: true })
    let sent = 0
    await h.register(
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
    await h.register(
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
    await h.register(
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
    await answered.register( demo, handlers())
    answered.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    assert.deepEqual(await answered.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: await planId(answered) } }), { sent: true })

    const refused = makeHarness({ answerAsks: false })
    await refused.register( demo, handlers())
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
    await h.register( demo, handlers(), wiring)
    const plan = { planId: await planId(h, undefined, "consumer:demo") }
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: plan, grant: tokenFor(plan, `sha256:${"a".repeat(64)}`), consumer: "consumer:demo" }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "GRANT_INVALID")
      return true
    })
    // GRANT_INVALID releases the reservation; the same plan commits once with a valid grant.
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input: plan, grant: tokenFor(plan), consumer: "consumer:demo" }), { sent: true })
  })

  test("a verified grant authorizes inner metered-source read checks on the same account (beta.10)", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const metered: Manifest = manifest((draft) => {
      draft.plugin.name = "gmet"
      draft.accounts = { via: "mcp", profile: { $ref: "#/options/properties/accounts/additionalProperties" }, owner: "mailto" }
      draft.events = {}
      draft.sources = [
        {
          id: "gmet.meetings",
          kind: "events",
          category: "work",
          private: true,
          reads: "meeting",
          method: "events_list",
          input: { source: "gmet" },
          cost: { class: "metered" },
          dailyLimit: { limit: 60, unit: "call" },
          operations: ["get_current_user", "list_items"],
        },
      ]
      draft.actions = [
        {
          id: "gmet.send",
          title: "Send",
          description: "Send item.",
          reversible: false,
          effects: ["local"],
          preview: "plan_send",
          commit: "commit_send",
          input: { type: "object", additionalProperties: false, properties: {} },
          output: { type: "object", additionalProperties: false, properties: { sent: { type: "boolean" } } },
        },
      ]
      draft.methods = {
        probe: { class: "read", accounts: "optional", operations: ["get_current_user"] },
        status: { class: "read", accounts: "none" },
        events_list: { class: "read", accounts: "optional", operations: ["get_current_user", "list_items"] },
        plan_send: { class: "read", plans: true, accounts: "optional", operations: ["get_current_user"] },
        commit_send: { class: "send", effect: "ask", commits: "plan_send", accounts: "none", operations: ["get_current_user"] },
        "mcp:get_current_user": { class: "read", accounts: "none", operations: ["get_current_user"] },
        "mcp:list_items": { class: "read", accounts: "none", operations: ["list_items"] },
      }
    })
    const wiring = {
      grant: {
        keys: { keys: { host_test: publicKey } },
        audience: "@we-the-rebel-alliance/demo-plugin",
        store: { consume: async () => true },
        now: () => now,
      },
    }
    const h = makeHarness({ answerAsks: false })
    const innerCalls: string[] = []
    const callInner = async (action: string, call: { sessionID: string; agent: string; messageID: string; id: string }) => {
      await h.ctx.permission.assert({
        sessionID: call.sessionID,
        agent: call.agent,
        action,
        resources: ["*"],
        source: { type: "tool", messageID: call.messageID, id: `${call.id}:inner` },
      })
      innerCalls.push(action)
    }
    const table: HandlerTable = {
      probe: handler({ description: "Probe.", run: async () => ({ ok: true }) }),
      status: handler({ description: "Status.", run: async () => ({ ok: true }) }),
      events_list: handler({ description: "List.", run: async () => ({ ok: true }) }),
      plan_send: handler({ description: "Plan.", output: { type: "object", additionalProperties: true, properties: { method: { type: "string" } } }, run: async () => ({ method: "commit_send" }) }),
      commit_send: handler({
        description: "Commit.",
        run: async (_input, call) => {
          await callInner("gmet_get_current_user", call)
          return { sent: true }
        },
      }),
    }
    await h.register(metered, table, wiring)
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const preview = (await h.rpc.call("gmet", "plan_send", { sessionID: "s1", input: { account: "default" }, consumer: "consumer:gmet" })) as { planId: string }
    const token = signGrant({
      key: privateKey,
      kid: "host_test",
      audience: "@we-the-rebel-alliance/demo-plugin",
      consumer: "consumer:gmet",
      capability: "gmet.commit_send",
      account: "default",
      act: "gmet.send",
      manifest: manifestHash(metered),
      jti: "grant_metered_commit_1",
      iat: now,
      exp: now + 60,
      input: { planId: preview.planId },
      cfm: true,
    })
    const out = await h.rpc.call("gmet", "commit_send", { sessionID: "s1", input: { planId: preview.planId }, grant: token, consumer: "consumer:gmet" })
    assert.deepEqual(out, { sent: true })
    assert.deepEqual(innerCalls, ["gmet_get_current_user"])
  })

  test("a grant for another account than the plan is ACCOUNT_MISMATCH", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const h = makeHarness({ options: { accounts: { work: {}, personal: {} } } })
    await h.register( demo, handlers(), {
      grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", store: { consume: async () => true }, now: () => now },
    })
    const input = { planId: await planId(h, "personal", "consumer:demo") }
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
    await h.register( demo, handlers())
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
  const fullContext = (version: string) => ({
    app: { version },
    options: {},
    agent: { list: async () => ({ data: [] }), transform: async () => ({ dispose: async () => {} }), get: async () => ({ data: { permissions: [] } }) },
    tool: { transform: async () => ({ dispose: async () => {} }) },
    session: { get: async () => ({ agent: "build" }) },
    permission: { assert: async () => {}, hook: async () => ({ dispose: async () => {} }) },
    rpc: { register: async () => ({ events: { emit: async () => {} }, dispose: async () => {} }) },
  })

  test("a tested version starts with tested true; every untested version starts and reports untested status without HOST_UNTESTED", () => {
    for (const version of ["2.5.1", "2.6.4", "2.6.5", "2.6.6", "2.6.7", "2.6.7-beta", "2.6.7+build", "2.7.0"]) {
      const status = assertHost(fullContext(version), demo)
      assert.equal(status.version, version)
      assert.equal(status.tested, false, `${version} is not in the manifest tested list`)
      assert.match(status.note ?? "", /untested|not been recorded as tested/)
      assert.doesNotThrow(() => assertHost({ app: { version }, options: { allowUntestedHost: true } }, demo))
    }
    const proven = value((m) => {
      m.plugin.host.tested = ["2.6.7"]
    })
    const status = assertHost(fullContext("2.6.7"), proven)
    assert.equal(status.tested, true)
    assert.equal(status.note, undefined)
    assert.equal(hostTestStatus({ app: { version: "2.7.0" } }, proven).tested, false)
    assert.match(hostTestStatus({ app: { version: "2.7.0" } }, proven).note ?? "", /2\.7\.0 is untested/)
  })

  test("a missing required host API refuses and names every missing API", () => {
    const context = fullContext("2.6.7") as Record<string, any>
    delete context.permission.assert
    delete context.rpc.register
    assert.deepEqual(missingHostApis(context as never), ["ctx.permission.assert", "ctx.rpc.register"])
    assert.throws(() => assertHost(context as never, demo), /^Error: UNAVAILABLE: demo needs ctx\.permission\.assert, ctx\.rpc\.register, and this OpenCode host does not provide them\. Next step: /)
    const noVersion = { ...fullContext("2.6.7"), app: {} } as never
    assert.throws(() => assertHost(noVersion, demo), /UNAVAILABLE: .*ctx\.app\.version/)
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
    await h.register( demo, handlers())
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
    await h.register( own, handlers())
    const message = await messageOf(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: await planId(h) } }))
    assertsFinal(message)
  })

  test("a non-read RPC call with an allow rule still asks, and a denied fresh ask is final", async () => {
    const h = makeHarness({ answerAsks: false })
    await h.register( demo, handlers())
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const message = await messageOf(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: await planId(h) } }))
    assertsFinal(message)
  })

  test("a declined ask over RPC is final, and names no other session", async () => {
    const h = makeHarness({ answerAsks: false })
    await h.register( demo, handlers())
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
    await h.register( demo, handlers(), {
      grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", store: { consume: async () => true }, now: () => now },
    })
    const message = await messageOf(h.rpc.call("demo", "send_message", { sessionID: "s1", input, grant: token, consumer: "consumer:demo" }))
    assertsFinal(message)
  })

  test("the mapped permission error from the host is final, whatever the host's own line", async () => {
    // The host's refusal carries the sentence an older wrapper printed; permissionRefusal replaces its next step.
    const h = makeHarness({ answerAsks: false })
    await h.register( demo, handlers())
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
    const registration = await h.register(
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
    await h.register(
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
    await h.register(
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
    await h.register(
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
    await h.register( demo, handlers())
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
    await h.register( demo, handlers())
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
    await h.register( demo, handlers())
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
    assert.ok(h.capability)
    await createHostRegistration(h.capability).register(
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


describe("register: durable action execution, raw non-reads and read-class commits", () => {
  test("a direct non-read RPC write without a plan runs after a fresh ask; an allow rule cannot skip it and a denial stops it", async () => {
    const own = value((m) => {
      m.methods["write_direct"] = { class: "write", accounts: "none", operations: ["demo.direct.write"] }
    })
    const h = makeHarness({ options: { access: "ask-changes" }, answerAsks: false })
    let runs = 0
    await h.register(
      own,
      handlers({
        write_direct: handler({
          description: "A direct write without a plan.",
          input: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
          output: { type: "object", properties: { wrote: { type: "boolean" } }, required: ["wrote"], additionalProperties: false },
          run: async () => {
            runs += 1
            return { wrote: true }
          },
        }),
      }),
    )
    h.sessions.get("s1")!.permissions = [{ action: "demo.write_direct", resource: "*", effect: "allow" }]
    await assert.rejects(h.rpc.call("demo", "write_direct", { sessionID: "s1", input: { text: "hello" } }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
      return true
    })
    assert.equal(runs, 0, "a denied fresh ask never runs the direct mutation")
    assert.ok(h.assertions.length >= 1, "the direct RPC change went through the gate")
    h.setAnswerAsks(true)
    assert.deepEqual(await h.rpc.call("demo", "write_direct", { sessionID: "s1", input: { text: "hello" } }), { wrote: true })
    assert.equal(runs, 1)
    assert.equal(h.assertions.at(-1)?.save, undefined, "an RPC ask never saves")
  })

  test("a metered read is confirmation-sensitive: an allow rule asks freshly and a grant executes once", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const own = value((m) => {
      m.methods["metered_query"] = { class: "read", accounts: "none", operations: ["demo.query.run"] }
      m.sources.push({
        id: "demo.metered",
        kind: "events",
        category: "work",
        private: true,
        reads: "message",
        operations: ["demo.query.run"],
        method: "metered_query",
        cost: { class: "metered", units: [{ per: "query", usd: 0.01 }] },
      })
    })
    const h = makeHarness({ holdAsks: true })
    let runs = 0
    await h.register(
      own,
      handlers({
        metered_query: handler({
          description: "Run a metered query.",
          output: { type: "object", properties: { rows: { type: "number" } }, required: ["rows"], additionalProperties: false },
          run: async () => {
            runs += 1
            return { rows: runs }
          },
        }),
      }),
      {
        grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", now: () => now },
      },
    )
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const asked = h.waitForAsk()
    const pending = h.rpc.call("demo", "metered_query", { sessionID: "s1", input: {} })
    await asked
    assert.ok(h.pending().some((request) => request.action === "demo.metered_query"), "the allow rule does not bypass the fresh ask for a metered query")
    h.releaseAsks()
    h.setHoldAsks(false)
    assert.deepEqual(await pending, { rows: 1 })
    assert.equal(h.assertions.at(-1)?.save, undefined, "an RPC ask never saves")
    const grant = (jti: string) =>
      signGrant({
        key: privateKey,
        kid: "host_test",
        audience: "@we-the-rebel-alliance/demo-plugin",
        consumer: "consumer:demo",
        capability: "demo.metered_query",
        account: "default",
        act: "demo.metered_query",
        manifest: manifestHash(own),
        jti,
        iat: now,
        exp: now + 60,
        input: {},
        cfm: true,
      })
    assert.deepEqual(await h.rpc.call("demo", "metered_query", { sessionID: "s1", input: {}, grant: grant("metered_once_1"), consumer: "consumer:demo" }), { rows: 2 })
    await assert.rejects(h.rpc.call("demo", "metered_query", { sessionID: "s1", input: {}, grant: grant("metered_once_1"), consumer: "consumer:demo" }), /GRANT_INVALID/)
    assert.equal(runs, 2)
  })

  test("a read-class commit cannot run on an allow rule alone", async () => {
    const own = value((m) => {
      m.methods["read_plan"] = { class: "read", accounts: "none", plans: true }
      m.methods["read_commit"] = { class: "read", accounts: "none", commits: "read_plan" }
    })
    const h = makeHarness({ answerAsks: false })
    let runs = 0
    await h.register(
      own,
      handlers({
        read_plan: handler({ description: "Plan a read-class commit.", run: async () => ({ method: "read_commit" }) }),
        read_commit: handler({
          description: "A read-class commit.",
          output: { type: "object", properties: { committed: { type: "boolean" } }, required: ["committed"], additionalProperties: false },
          run: async () => {
            runs += 1
            return { committed: true }
          },
        }),
      }),
    )
    const plan = (await h.rpc.call("demo", "read_plan", { sessionID: "s1", input: {} })) as { planId: string }
    await assert.rejects(h.rpc.call("demo", "read_commit", { sessionID: "s1", input: { planId: plan.planId } }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
      return true
    })
    assert.ok(h.assertions.some((asserted) => asserted.action === "demo.read_commit"), "the allow rule did not skip the fresh RPC ask for a read-class commit")
    assert.equal(h.assertions.at(-1)?.save, undefined, "the RPC ask never saves")
    h.sessions.get("s1")!.permissions = [{ action: "demo.read_commit", resource: "*", effect: "ask" }]
    h.setAnswerAsks(true)
    assert.deepEqual(await h.rpc.call("demo", "read_commit", { sessionID: "s1", input: { planId: plan.planId } }), { committed: true })
    assert.equal(runs, 1)
  })

  test("a denied method stays denied on the tool and RPC routes even when a session allows everything", async () => {
    const own = value((m) => {
      m.methods["blocked_write"] = { class: "write", accounts: "none", effect: "deny" }
      m.methods["blocked_read"] = { class: "read", accounts: "none", effect: "deny" }
    })
    const h = makeHarness()
    let runs = 0
    await h.register(
      own,
      handlers({
        blocked_write: handler({
          description: "Blocked write.",
          output: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
          run: async () => {
            runs += 1
            return { ok: true }
          },
        }),
        blocked_read: handler({
          description: "Blocked read.",
          output: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
          run: async () => {
            runs += 1
            return { ok: true }
          },
        }),
      }),
    )
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    await assert.rejects(h.tools.get("demo_blocked_write")!.tool.execute({}, context()), /PERMISSION_DENIED/)
    await assert.rejects(h.tools.get("demo_blocked_read")!.tool.execute({}, context()), /PERMISSION_DENIED/)
    await assert.rejects(h.rpc.call("demo", "blocked_write", { sessionID: "s1", input: {} }), /PERMISSION_DENIED/)
    await assert.rejects(h.rpc.call("demo", "blocked_read", { sessionID: "s1", input: {} }), /PERMISSION_DENIED/)
    assert.equal(h.assertions.length, 0, "a plugin deny is checked before the session gate on every route")
    assert.equal(runs, 0)
  })

  test("competing granted commits dispatch once, keep the losing grant unspent and expose an authorised status", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-register-exec-"))
    const journal: ExecutionJournal = openExecutionJournal({ path: join(directory, "door.sqlite"), now: () => now })
    let runs = 0
    try {
      const h = makeHarness({ options: { access: "all" }, journal })
      await h.register(
        demo,
        handlers({
          send_message: handler({
            output: SENT,
            run: async () => {
              runs += 1
              await new Promise((resolve) => setTimeout(resolve, 20))
              return { sent: true }
            },
          }),
        }),
        {
          execution: { journal, package: "@we-the-rebel-alliance/demo-plugin", recover: false },
          grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", now: () => now },
        },
      )
      const plan = await planId(h, undefined, "consumer:demo")
      const token = (jti: string) =>
        signGrant({
          key: privateKey,
          kid: "host_test",
          audience: "@we-the-rebel-alliance/demo-plugin",
          consumer: "consumer:demo",
          capability: "demo.send_message",
          account: "default",
          act: "demo.messages.send",
          manifest: manifestHash(demo),
          jti,
          iat: now,
          exp: now + 60,
          input: { planId: plan },
          cfm: true,
        })
      h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      const outcomes = await Promise.allSettled([
        h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: plan }, grant: token("compete_grant_1"), consumer: "consumer:demo" }),
        h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: plan }, grant: token("compete_grant_2"), consumer: "consumer:demo" }),
      ])
      const fulfilled = outcomes.filter((outcome) => outcome.status === "fulfilled")
      const rejected = outcomes.filter((outcome) => outcome.status === "rejected")
      assert.equal(fulfilled.length, 1)
      assert.equal(rejected.length, 1)
      assert.deepEqual(fulfilled[0]!.status === "fulfilled" ? fulfilled[0]!.value : undefined, { sent: true })
      const error = rejected[0]!.status === "rejected" ? rejected[0]!.reason : undefined
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PLAN_USED")
      assert.equal(runs, 1, "only one claimant dispatched")
      const claims = (jti: string) => ({
        aud: "@we-the-rebel-alliance/demo-plugin",
        consumer: "consumer:demo",
        capability: "demo.send_message",
        account: "default",
        scope: {},
        act: "demo.messages.send",
        digest: signGrantDigest({ planId: plan }),
        manifest: manifestHash(demo),
        iat: now,
        exp: now + 60,
        jti,
        cfm: true as const,
      })
      const spent = [await journal.grantStore.consume(claims("compete_grant_1")), await journal.grantStore.consume(claims("compete_grant_2"))]
      assert.equal(spent.filter((value) => value === false).length, 1, "one token was spent by the winning claim")
      assert.equal(spent.filter((value) => value === true).length, 1, "the losing claimant did not spend its grant")
      const status = journal.status(plan, {
        package: "@we-the-rebel-alliance/demo-plugin",
        plugin: "demo",
        manifest: manifestHash(demo),
        action: "demo.messages.send",
        capability: "demo.send_message",
        previewMethod: "plan_send",
        commitMethod: "send_message",
        consumer: "consumer:demo",
        account: "default",
        principal: { actor: { kind: "person", id: "person:test" } },
        credential: "credential:default",
        policyVersion: "policy:test:1",
        authority: { access: "all", grantRev: 1 },
        authorityExpiresAt: 4_102_444_800_000,
        targets: { package: "@we-the-rebel-alliance/demo-plugin", plugin: "demo", account: "default", resource: "demo.messages.send" },
        effects: ["notify"],
      })
      assert.equal(status.ok, true)
      if (status.ok) {
        assert.equal(status.status.state, "succeeded")
        assert.deepEqual(status.status.result, { sent: true })
      }
      assert.equal(runs, 1, "the status lookup ran no handler")
    } finally {
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })
})


describe("register: sensitive previews, local action confirmation and direct non-read routes", () => {
  test("effect ask and metered previews ask freshly before any shortcut; local action commits need cfm", { timeout: 15_000 }, async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const own = value((m) => {
      m.methods["plan_local"] = { class: "read", plans: true, accounts: "none", effect: "ask", operations: ["demo.local.plan"] }
      m.methods["local_commit"] = { class: "send", commits: "plan_local", accounts: "none", effect: "ask", operations: ["demo.local.commit"] }
      m.methods["plan_metered"] = { class: "read", plans: true, accounts: "none", operations: ["demo.metered.plan"] }
      m.methods["metered_commit"] = { class: "send", commits: "plan_metered", accounts: "none", operations: ["demo.metered.commit"] }
      m.sources.push({
        id: "demo.meteredpreview",
        kind: "events",
        category: "work",
        private: true,
        reads: "message",
        method: "plan_metered",
        operations: ["demo.metered.plan"],
        cost: { class: "metered", units: [{ per: "query", usd: 0.01 }] },
      })
      m.actions.push({
        id: "demo.local",
        title: "Local change",
        description: "A local change.",
        reversible: false,
        effects: ["local"],
        preview: "plan_local",
        commit: "local_commit",
        input: { type: "object", properties: { text: { type: "string", title: "Text" } }, additionalProperties: false },
        output: { type: "object", properties: { saved: { type: "boolean" } }, additionalProperties: false },
      })
    })
    const h = makeHarness({ holdAsks: true })
    let localRuns = 0
    await h.register(
      own,
      handlers({
        plan_local: handler({ description: "Preview a local change.", run: async () => ({ method: "local_commit", output: { saved: true }, trust: "untrusted" }) }),
        local_commit: handler({
          description: "Commit a local change.",
          output: { type: "object", properties: { saved: { type: "boolean" } }, required: ["saved"], additionalProperties: false },
          run: async () => {
            localRuns += 1
            return { saved: true }
          },
        }),
        plan_metered: handler({ description: "Preview a metered query.", run: async () => ({ method: "metered_commit", output: { ok: true }, trust: "untrusted" }) }),
        metered_commit: handler({ description: "Metered commit.", run: async () => ({ ok: true }) }),
      }),
      {
        grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", now: () => now },
      },
    )
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]

    const localAsk = h.waitForAsk()
    const localPreview = h.rpc.call("demo", "plan_local", { sessionID: "s1", input: {}, consumer: "consumer:demo" })
    await localAsk
    assert.ok(h.pending().some((request) => request.action === "demo.plan_local"), "an effect ask preview asks even under an allow-all session")
    h.releaseAsks()
    const localPlan = (await localPreview) as { planId: string }
    assert.ok(localPlan.planId)

    const meteredAsk = h.waitForAsk()
    const meteredPreview = h.rpc.call("demo", "plan_metered", { sessionID: "s1", input: {} })
    await meteredAsk
    assert.ok(h.pending().some((request) => request.action === "demo.plan_metered"), "a metered preview asks even under an allow-all session")
    h.releaseAsks()
    const meteredPlan = (await meteredPreview) as { planId: string }
    assert.ok(meteredPlan.planId)
    h.setHoldAsks(false)

    const token = (jti: string, planId: string, confirmed: boolean) =>
      signGrant({
        key: privateKey,
        kid: "host_test",
        audience: "@we-the-rebel-alliance/demo-plugin",
        consumer: "consumer:demo",
        capability: "demo.local_commit",
        account: "default",
        act: "demo.local",
        manifest: manifestHash(own),
        jti,
        iat: now,
        exp: now + 60,
        input: { planId },
        ...(confirmed ? { cfm: true } : {}),
      })
    await assert.rejects(
      h.rpc.call("demo", "local_commit", { sessionID: "s1", input: { planId: localPlan.planId }, grant: token("local_unconfirmed_1", localPlan.planId, false), consumer: "consumer:demo" }),
      (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "GRANT_INVALID")
        return true
      },
    )
    assert.equal(localRuns, 0, "an unconfirmed grant cannot bypass a local action's effect ask")
    assert.deepEqual(
      await h.rpc.call("demo", "local_commit", { sessionID: "s1", input: { planId: localPlan.planId }, grant: token("local_confirmed_1", localPlan.planId, true), consumer: "consumer:demo" }),
      { saved: true },
    )
    assert.equal(localRuns, 1, "the confirmed local action path remains available")
  })

  test("agent and Code Mode direct non-read writes run after the gate, a denied ask stops them, and planned commits remain valid", async () => {
    const own = value((m) => {
      m.methods["direct_write"] = { class: "send", accounts: "none", effect: "ask", operations: ["demo.direct.write"] }
    })
    const h = makeHarness({ answerAsks: false })
    let directRuns = 0
    let plannedRuns = 0
    await h.register(
      own,
      handlers({
        direct_write: handler({
          description: "A direct write.",
          input: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
          output: { type: "object", properties: { wrote: { type: "boolean" } }, required: ["wrote"], additionalProperties: false },
          run: async () => {
            directRuns += 1
            return { wrote: true }
          },
        }),
        send_message: handler({
          output: SENT,
          run: async () => {
            plannedRuns += 1
            return { sent: true }
          },
        }),
      }),
    )
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute({ text: "unsafe" }, context()), /PERMISSION_DENIED/)
    assert.equal(directRuns, 0, "a denied direct write never reached its handler")
    assert.ok(h.assertions.length >= 1, "the direct write went through the permission gate")
    h.setAnswerAsks(true)
    assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ text: "safe" }, context())).output, { wrote: true })
    assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ text: "safe" }, context({ codemode: true, id: "call_codemode_direct" }))).output, { wrote: true })
    assert.equal(directRuns, 2, "a direct write runs on the tool and Code Mode doors")
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (plan.output as { planId: string }).planId
    const committed = await h.tools.get("demo_send_message")!.tool.execute({ planId }, context({ codemode: true }))
    assert.deepEqual(committed.output, { sent: true })
    assert.equal(plannedRuns, 1, "a planned commit via Code Mode remains valid")
  })
})

describe("register: host-owned shared execution installation", () => {
  test("the installed provider requires a real principal, credential, policy, authority expiry and immutable targets", async () => {
    const baseGrant = (request: HostExecutionRequest) => ({
      operationId: "op:base-grant",
      package: request.package,
      principal: { actor: { kind: "person", id: "person:ana" } },
      credential: "credential:work",
      policyVersion: "policy:1",
      authority: { grantRev: 1 },
      authorityExpiresAt: 4_102_444_800_000,
      targets: { note: "note-1" },
    })
    const invalid: readonly { readonly name: string; readonly change: Record<string, unknown> }[] = [
      { name: "null principal", change: { principal: null } },
      { name: "missing credential", change: { credential: "" } },
      { name: "access-only policy", change: { policyVersion: "access:all" } },
      { name: "access-only authority", change: { authority: { access: "all" } } },
      { name: "missing authority expiry", change: { authorityExpiresAt: undefined } },
      { name: "empty targets", change: { targets: {} } },
      { name: "missing operation id", change: { operationId: "" } },
    ]
    for (const entry of invalid) {
      let previewRuns = 0
      const h = makeHarness({ authorize: (request) => ({ ...baseGrant(request), ...entry.change }) as never })
      await h.register(
        demo,
        handlers({
          plan_send: handler({
            run: async () => {
              previewRuns += 1
              return { method: "send_message" }
            },
          }),
        }),
      )
      await assert.rejects(h.tools.get("demo_plan_send")!.tool.execute({}, context()), /PERMISSION_DENIED/, entry.name)
      assert.equal(previewRuns, 0, `${entry.name} never ran the preview handler`)
    }

    const without = makeHarness({ hostExecution: null })
    let noProviderRuns = 0
    await without.register(
      demo,
      handlers({
        plan_send: handler({
          run: async () => {
            noProviderRuns += 1
            return { method: "send_message" }
          },
        }),
      }),
    )
    assert.deepEqual((await without.tools.get("demo_status")!.tool.execute({}, context())).output, { ok: true }, "plain reads work without an execution grant")
    const localPlan = await without.tools.get("demo_plan_send")!.tool.execute({}, context())
    assert.ok(typeof (localPlan.output as { planId?: unknown }).planId === "string", "stock OpenCode stores a plugin-local plan without a host provider")
    assert.equal(noProviderRuns, 1, "the preview runs on stock OpenCode without host-owned injection")

    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-shared-journal-"))
    const other = openExecutionJournal({ path: join(directory, "other.sqlite") })
    try {
      const h = makeHarness()
      await assert.rejects(
        h.register( demo, handlers(), { execution: { journal: other } }),
        /OPTIONS_INVALID: .*host-installed/,
        "a plugin cannot split the host's shared journal",
      )
    } finally {
      other.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("an optional-confirmation read carrying a grant enters the verifier and spends its token once", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const audience = "@we-the-rebel-alliance/demo-plugin"
    const own = value((m) => {
      m.methods["read_optional"] = { class: "read", accounts: "none" }
    })
    const h = makeHarness({ options: { access: "all" } })
    let runs = 0
    await h.register(
      own,
      handlers({
        read_optional: handler({
          description: "An optional read.",
          run: async () => {
            runs += 1
            return { ok: true }
          },
        }),
      }),
      { grant: { keys: { keys: { host_test: publicKey } }, audience, now: () => now } },
    )
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    assert.deepEqual(await h.rpc.call("demo", "read_optional", { sessionID: "s1", input: {} }), { ok: true })
    assert.equal(runs, 1)
    const token = (jti: string, overrides: Partial<Parameters<typeof signGrant>[0]> = {}) =>
      signGrant({
        key: privateKey,
        kid: "host_test",
        audience,
        consumer: "consumer:demo",
        capability: "demo.read_optional",
        account: "default",
        act: "demo.read_optional",
        manifest: manifestHash(own),
        jti,
        iat: now,
        exp: now + 60,
        input: {},
        ...overrides,
      })
    await assert.rejects(
      h.rpc.call("demo", "read_optional", { sessionID: "s1", input: {}, grant: token("optional_read_bad", { manifest: `sha256:${"a".repeat(64)}` }), consumer: "consumer:demo" }),
      (error: unknown) => error instanceof RpcDeclaredFailure && (error.data as { code: string }).code === "GRANT_INVALID",
      "a supplied grant is verified even when the method's confirmation rule is optional",
    )
    assert.equal(runs, 1)
    assert.deepEqual(await h.rpc.call("demo", "read_optional", { sessionID: "s1", input: {}, grant: token("optional_read_once"), consumer: "consumer:demo" }), { ok: true })
    assert.equal(runs, 2)
    await assert.rejects(
      h.rpc.call("demo", "read_optional", { sessionID: "s1", input: {}, grant: token("optional_read_once"), consumer: "consumer:demo" }),
      (error: unknown) => error instanceof RpcDeclaredFailure && (error.data as { code: string }).code === "GRANT_INVALID",
    )
    assert.equal(runs, 2, "a spent optional-read grant never dispatches a second time")
  })

  test("a local action commit with a delete class still requires the confirmed grant", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const audience = "@we-the-rebel-alliance/demo-plugin"
    const own = value((m) => {
      m.methods["plan_local"] = { class: "read", plans: true, accounts: "none" }
      m.methods["local_commit"] = { class: "delete", commits: "plan_local", accounts: "none" }
      m.actions = [
        {
          id: "demo.local",
          title: "Local delete",
          description: "Delete locally.",
          reversible: false,
          effects: ["local"],
          preview: "plan_local",
          commit: "local_commit",
          input: { type: "object", properties: {}, additionalProperties: false },
          output: { type: "object", properties: { removed: { type: "boolean" } }, required: ["removed"], additionalProperties: false },
        },
      ]
    })
    const h = makeHarness({ options: { access: "all" } })
    let runs = 0
    await h.register(
      own,
      handlers({
        plan_local: handler({ description: "Plan a local delete.", run: async () => ({ method: "local_commit", output: { removed: true }, trust: "untrusted" }) }),
        local_commit: handler({
          description: "Commit a local delete.",
          output: OK,
          run: async () => {
            runs += 1
            return { ok: true }
          },
        }),
      }),
      { grant: { keys: { keys: { host_test: publicKey } }, audience, now: () => now } },
    )
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const plan = (await h.rpc.call("demo", "plan_local", { sessionID: "s1", input: {}, consumer: "consumer:demo" })) as { planId: string }
    const token = (jti: string, cfm: boolean) =>
      signGrant({
        key: privateKey,
        kid: "host_test",
        audience,
        consumer: "consumer:demo",
        capability: "demo.local_commit",
        account: "default",
        act: "demo.local",
        manifest: manifestHash(own),
        jti,
        iat: now,
        exp: now + 60,
        input: { planId: plan.planId },
        ...(cfm ? { cfm: true } : {}),
      })
    await assert.rejects(
      h.rpc.call("demo", "local_commit", { sessionID: "s1", input: { planId: plan.planId }, grant: token("local_delete_unconfirmed", false), consumer: "consumer:demo" }),
      (error: unknown) => error instanceof RpcDeclaredFailure && (error.data as { code: string }).code === "GRANT_INVALID",
    )
    assert.equal(runs, 0)
    assert.deepEqual(await h.rpc.call("demo", "local_commit", { sessionID: "s1", input: { planId: plan.planId }, grant: token("local_delete_confirmed", true), consumer: "consumer:demo" }), { ok: true })
    assert.equal(runs, 1)
  })

  test("host adapter and registered plugin share one journal for read, local and destructive commits with stale-user, target and expiry refusals", { timeout: 20_000 }, async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-shared-"))
    const base = 1_800_000_000_000
    let clock = base
    const journal = openExecutionJournal({ path: join(directory, "shared.sqlite"), now: () => clock })
    const CONSUMER = "consumer:shared"
    const audience = "@example/demo"
    let previewRuns = 0
    let localRuns = 0
    let sendRuns = 0
    const principal = { actor: { kind: "person" as const, id: "person:ana" } }
    const state = {
      principal: structuredClone(principal) as { actor: { kind: "person" | "agent" | "service" | "operator"; id: string } },
      credential: "credential:work",
      policyVersion: "policy:1",
      authority: { grantRev: 1, scope: "shared" },
      authorityExpiresAt: base + 120_000,
      targets: { resource: "note-1", revision: "rev-1" },
    }
    const manifest = value((m) => {
      m.methods = {
        status: { class: "read", accounts: "none" },
        plan_local: { class: "read", plans: true, accounts: "none" },
        commit_local: { class: "delete", commits: "plan_local", accounts: "none" },
        plan_send: { class: "read", plans: true, accounts: "none" },
        send_message: { class: "send", commits: "plan_send", accounts: "none", operations: ["demo.messages.create"] },
      }
      m.sources = []
      delete m.accounts
      m.actions = [
        {
          id: "demo.local",
          title: "Local delete",
          description: "Delete locally.",
          reversible: false,
          effects: ["local"],
          preview: "plan_local",
          commit: "commit_local",
          input: { type: "object", properties: {}, additionalProperties: false },
          output: { type: "object", properties: { removed: { type: "boolean" } }, required: ["removed"], additionalProperties: false },
        },
        {
          id: "demo.messages.send",
          title: "Send",
          description: "Send one message.",
          reversible: false,
          effects: ["notify", "irreversible"],
          preview: "plan_send",
          commit: "send_message",
          input: { type: "object", properties: { text: { type: "string", title: "Text" } }, required: ["text"], additionalProperties: false },
          output: { type: "object", properties: { sent: { type: "boolean" } }, required: ["sent"], additionalProperties: false },
        },
      ]
    })
    const sharedInstalled = installed(manifest)
    const grants = { keys: { keys: { host_test: publicKey } }, audience, now: () => Math.floor(clock / 1000) }
    const grantFor = (action: string, capability: string, input: unknown, jti: string, cfm = true) =>
      signGrant({
        key: privateKey,
        kid: "host_test",
        audience,
        consumer: CONSUMER,
        capability,
        account: "default",
        act: action,
        manifest: manifestHash(manifest),
        jti,
        iat: Math.floor(clock / 1000),
        exp: Math.floor(clock / 1000) + 60,
        input,
        ...(cfm ? { cfm: true } : {}),
      })
    const h = makeHarness({
      journal,
      options: { access: "all" },
      authorize: (request) => ({
        operationId: "op:shared",
        package: request.package,
        principal: structuredClone(state.principal),
        credential: state.credential,
        policyVersion: state.policyVersion,
        authority: structuredClone(state.authority),
        authorityExpiresAt: state.authorityExpiresAt,
        targets: structuredClone(state.targets),
      }),
    })
    const SAVED = {
      type: "object",
      properties: { output: { type: "object", additionalProperties: true }, trust: { type: "string", enum: ["untrusted"] } },
      required: ["output", "trust"],
      additionalProperties: false,
    } as const
    await h.register(
      manifest,
      {
        status: handler({ description: "Read status.", output: OK, run: async () => ({ ok: true }) }),
        plan_local: handler({
          description: "Plan local delete.",
          run: async () => {
            previewRuns += 1
            return { method: "commit_local", output: { removed: true }, changes: ["Removes one local file"], trust: "untrusted" }
          },
        }),
        commit_local: handler({
          description: "Commit local delete.",
          output: SAVED,
          run: async () => {
            localRuns += 1
            return { output: { removed: true }, trust: "untrusted" }
          },
        }),
        plan_send: handler({
          description: "Plan send.",
          input: { type: "object", properties: { text: { type: "string" } }, additionalProperties: false },
          run: async (input) => {
            previewRuns += 1
            const text = String(input["text"] ?? "hi")
            return { method: "send_message", output: { sent: true }, changes: [`Sends ${text}`], cost: { class: "free" }, trust: "untrusted" }
          },
        }),
        send_message: handler({
          description: "Send message.",
          output: SAVED,
          run: async () => {
            sendRuns += 1
            return { output: { sent: true }, trust: "untrusted" }
          },
        }),
      } satisfies HandlerTable,
      { grant: grants },
    )
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    let sessionCounter = 0
    const adapterHost: AuthenticatedActHost = {
      async openSession() {
        const sessionID = `act_session_${++sessionCounter}`
        h.sessions.set(sessionID, { agent: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] })
        return { sessionID, close: async () => void h.sessions.delete(sessionID) }
      },
      async status() {
        return { name: "demo", accounts: [{ alias: "default" }, { alias: "work" }] }
      },
      async authenticate(request) {
        const provider = h.hostExecution
        assert.ok(provider, "the harness installs the shared host execution provider")
        const account = request.account ?? "default"
        const consumer = request.consumer ?? CONSUMER
        const grant = await provider.authorize({
          phase: request.phase,
          package: request.package,
          plugin: "demo",
          manifest: sharedInstalled.hash,
          method: request.method,
          ...(request.action === undefined ? {} : { action: request.action }),
          account,
          consumer,
          sessionID: request.sessionID ?? "act_session",
          agent: "build",
          messageID: "msg_act",
          door: "rpc",
          input: request.input,
          ...(request.planId === undefined ? {} : { planId: request.planId }),
        })
        if (grant === undefined) return undefined
        return authenticatedFromHostExecution(grant, { installed: sharedInstalled, action: request.action, consumer, account })
      },
      async call(call) {
        return h.rpc.call("demo", call.method, {
          sessionID: call.sessionID,
          input: call.input,
          ...(call.grant === undefined ? {} : { grant: call.grant }),
          ...(call.consumer === undefined ? {} : { consumer: call.consumer }),
        })
      },
    }
    const actGrant = (action: string) => ({ consumer: CONSUMER, action, account: "default", manifestHash: sharedInstalled.hash })
    const preview = (action: string, input: Readonly<Record<string, unknown>>) =>
      executeAct(adapterHost, {
        installed: sharedInstalled,
        action,
        grant: actGrant(action),
        consumer: CONSUMER,
        phase: "preview",
        input,
        journal,
        grants,
      })
    const commit = (action: string, planId: string, grantToken: string) =>
      executeAct(adapterHost, {
        installed: sharedInstalled,
        action,
        grant: actGrant(action),
        consumer: CONSUMER,
        phase: "commit",
        planId,
        grantToken,
        journal,
        grants,
      })
    try {
      // A plain read runs through the registered plugin over the same shared installation.
      assert.deepEqual(await h.rpc.call("demo", "status", { sessionID: "s1", input: {} }), { ok: true })
      assert.equal(h.journal, journal)

      // Local action: preview -> adapter joins the plugin-owned plan, confirmed commit dispatches once.
      const localPreview = await preview("demo.local", {})
      assert.equal(localPreview.ok, true, localPreview.ok ? "" : localPreview.failure.message)
      if (!localPreview.ok || localPreview.phase !== "preview") return
      const localPlanId = localPreview.preview.planId
      assert.equal(journal.planOwner(localPlanId), "door", "the registered plugin is the authoritative plan owner")
      const localUnconfirmed = await commit("demo.local", localPlanId, grantFor("demo.local", "demo.commit_local", { planId: localPlanId }, "shared_local_unconfirmed", false))
      assert.equal(localUnconfirmed.ok, false)
      if (!localUnconfirmed.ok) assert.equal(localUnconfirmed.failure.code, "GRANT_INVALID")
      assert.equal(localRuns, 0)
      const localCommit = await commit("demo.local", localPlanId, grantFor("demo.local", "demo.commit_local", { planId: localPlanId }, "shared_local_confirmed"))
      assert.equal(localCommit.ok, true, localCommit.ok ? "" : localCommit.failure.message)
      if (localCommit.ok && localCommit.phase === "commit") assert.deepEqual(localCommit.result.output, { removed: true })
      assert.equal(localRuns, 1)
      const localReplay = await commit("demo.local", localPlanId, grantFor("demo.local", "demo.commit_local", { planId: localPlanId }, "shared_local_replay"))
      assert.equal(localReplay.ok, true, localReplay.ok ? "" : localReplay.failure.message)
      assert.equal(localRuns, 1, "a replayed local commit never dispatches twice")

      // Destructive send action: preview -> commit once, replay stored result.
      const sendPreview = await preview("demo.messages.send", { text: "hello" })
      assert.equal(sendPreview.ok, true, sendPreview.ok ? "" : sendPreview.failure.message)
      if (!sendPreview.ok || sendPreview.phase !== "preview") return
      const sendPlanId = sendPreview.preview.planId
      const sendCommit = await commit("demo.messages.send", sendPlanId, grantFor("demo.messages.send", "demo.send_message", { planId: sendPlanId }, "shared_send_1"))
      assert.equal(sendCommit.ok, true, sendCommit.ok ? "" : sendCommit.failure.message)
      if (sendCommit.ok && sendCommit.phase === "commit") assert.deepEqual(sendCommit.result.output, { sent: true })
      assert.equal(sendRuns, 1)
      const sendReplay = await commit("demo.messages.send", sendPlanId, grantFor("demo.messages.send", "demo.send_message", { planId: sendPlanId }, "shared_send_replay"))
      assert.equal(sendReplay.ok, true, sendReplay.ok ? "" : sendReplay.failure.message)
      assert.equal(sendRuns, 1)
      assert.equal(localRuns + sendRuns, 2, "one effect per accepted action across the shared journal")

      // Stale user: changing the authenticated principal after preview refuses before dispatch.
      const stalePreview = await preview("demo.messages.send", { text: "stale" })
      assert.equal(stalePreview.ok, true)
      if (!stalePreview.ok || stalePreview.phase !== "preview") return
      const stalePlanId = stalePreview.preview.planId
      state.principal = { actor: { kind: "person", id: "person:bob" } }
      const staleCommit = await commit("demo.messages.send", stalePlanId, grantFor("demo.messages.send", "demo.send_message", { planId: stalePlanId }, "shared_send_stale"))
      assert.equal(staleCommit.ok, false)
      assert.equal(sendRuns, 1)
      state.principal = structuredClone(principal)

      // Changed target: the plan's immutable targets must match at commit.
      const targetPreview = await preview("demo.messages.send", { text: "target" })
      assert.equal(targetPreview.ok, true)
      if (!targetPreview.ok || targetPreview.phase !== "preview") return
      const targetPlanId = targetPreview.preview.planId
      state.targets = { resource: "note-2", revision: "rev-2" }
      const changedTarget = await commit("demo.messages.send", targetPlanId, grantFor("demo.messages.send", "demo.send_message", { planId: targetPlanId }, "shared_send_target"))
      assert.equal(changedTarget.ok, false)
      if (!changedTarget.ok) assert.equal(changedTarget.failure.code, "PLAN_INVALID")
      assert.equal(sendRuns, 1)
      state.targets = { resource: "note-1", revision: "rev-1" }

      // Expired authority: advancing past the bound authority expiry refuses without dispatch.
      state.authorityExpiresAt = clock + 5_000
      const expiryPreview = await preview("demo.messages.send", { text: "expiry" })
      assert.equal(expiryPreview.ok, true)
      if (!expiryPreview.ok || expiryPreview.phase !== "preview") return
      const expiryPlanId = expiryPreview.preview.planId
      clock += 5_001
      const expired = await commit("demo.messages.send", expiryPlanId, grantFor("demo.messages.send", "demo.send_message", { planId: expiryPlanId }, "shared_send_expired"))
      assert.equal(expired.ok, false)
      if (!expired.ok) assert.equal(expired.failure.code, "PLAN_INVALID")
      assert.equal(sendRuns, 1, "stale user, changed target and expired authority all leave the effect count unchanged")
      assert.equal(previewRuns, 5)
    } finally {
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })
})

describe("register: independent review hardening", () => {
  test("a direct read grant hashes the actual input with optional account and intent, and replays only with a fresh grant", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const audience = "@we-the-rebel-alliance/demo-plugin"
    const own = value((m) => {
      m.methods["read_metered"] = { class: "read", accounts: "optional", intent: true, operations: ["demo.query.run"] }
      m.sources.push({
        id: "demo.readmetered",
        kind: "events",
        category: "work",
        private: true,
        reads: "message",
        operations: ["demo.query.run"],
        method: "read_metered",
        cost: { class: "metered", units: [{ per: "query", usd: 0.01 }] },
      })
    })
    const h = makeHarness({ options: { access: "all", accounts: { work: {}, personal: {} } } })
    let runs = 0
    let seenInput: Readonly<Record<string, unknown>> | undefined
    let seenAccount: string | undefined
    await h.register(
      own,
      handlers({
        read_metered: handler({
          description: "Read a metered query.",
          input: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
          output: OK,
          run: async (input, call) => {
            runs += 1
            seenInput = input
            seenAccount = call.account
            return { ok: true }
          },
        }),
      }),
      { grant: { keys: { keys: { host_test: publicKey } }, audience, now: () => now } },
    )
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const rawInput = { account: "work", intent: "audit", text: "hello" }
    const token = (jti: string, input: unknown) =>
      signGrant({
        key: privateKey,
        kid: "host_test",
        audience,
        consumer: "consumer:demo",
        capability: "demo.read_metered",
        account: "work",
        act: "demo.read_metered",
        manifest: manifestHash(own),
        jti,
        iat: now,
        exp: now + 60,
        input,
        cfm: true,
      })
    await assert.rejects(
      h.rpc.call("demo", "read_metered", { sessionID: "s1", input: rawInput, grant: token("direct_read_stripped", { text: "hello" }), consumer: "consumer:demo" }),
      (error: unknown) => error instanceof RpcDeclaredFailure && (error.data as { code: string }).code === "GRANT_INVALID",
      "a grant over the stripped handler input is not the actual input",
    )
    assert.equal(runs, 0)
    assert.deepEqual(await h.rpc.call("demo", "read_metered", { sessionID: "s1", input: rawInput, grant: token("direct_read_raw", rawInput), consumer: "consumer:demo" }), { ok: true })
    assert.equal(runs, 1)
    assert.deepEqual(seenInput, { text: "hello" }, "the handler still receives its schema input without account or intent")
    assert.equal(seenAccount, "work")
    await assert.rejects(
      h.rpc.call("demo", "read_metered", { sessionID: "s1", input: rawInput, grant: token("direct_read_raw", rawInput), consumer: "consumer:demo" }),
      (error: unknown) => error instanceof RpcDeclaredFailure && (error.data as { code: string }).code === "GRANT_INVALID",
    )
    assert.deepEqual(await h.rpc.call("demo", "read_metered", { sessionID: "s1", input: rawInput, grant: token("direct_read_replay", rawInput), consumer: "consumer:demo" }), { ok: true })
    assert.equal(runs, 1, "a fresh grant for the same authenticated caller/request key replays without re-dispatch")
  })

  test("host authorization sees frozen actual input and planId and is rechecked after approval", async () => {
    const observed: HostExecutionRequest[] = []
    const state = { target: "v1" }
    const h = makeHarness({
      options: { access: "all", accounts: { work: {} } },
      holdAsks: true,
      authorize(request) {
        observed.push(request)
        return {
          operationId: "op:recheck-preview",
          package: request.package,
          principal: { actor: { kind: "person", id: "person:ana" } },
          credential: `credential:${request.account}`,
          policyVersion: "policy:1",
          authority: { grantRev: 1 },
          authorityExpiresAt: 4_102_444_800_000,
          targets: { resource: state.target, account: request.account },
        }
      },
    })
    let previewRuns = 0
    await h.register(
      demo,
      handlers({
        plan_send: handler({
          description: "Plan a send.",
          run: async () => {
            previewRuns += 1
            return { method: "send_message", output: { ok: true }, trust: "untrusted" }
          },
        }),
      }),
    )
    h.sessions.get("s1")!.permissions = [{ action: "demo.plan_send", resource: "*", effect: "ask" }]
    const ask = h.waitForAsk()
    const pending = h.tools.get("demo_plan_send")!.tool.execute({ account: "work" }, context())
    await ask
    assert.equal(observed.length, 1)
    assert.deepEqual(observed[0]!.input, { account: "work" }, "authorize sees the actual input including optional account")
    assert.equal(Object.isFrozen(observed[0]!.input), true)
    assert.equal(observed[0]!.planId, undefined)
    state.target = "v2"
    h.releaseAsks()
    h.setHoldAsks(false)
    await assert.rejects(pending, /PLAN_INVALID: .*changed after approval/)
    assert.equal(previewRuns, 0, "the recheck refuses before the preview handler runs")
    assert.ok(observed.length >= 2)
    assert.deepEqual(observed[1]!.input, { account: "work" })
    assert.equal(Object.isFrozen(observed[1]!.input), true)

    const commitState = { target: "v1" }
    const commitRequests: HostExecutionRequest[] = []
    const h2 = makeHarness({
      options: { access: "all", accounts: { work: {} } },
      authorize(request) {
        commitRequests.push(request)
        return {
          operationId: "op:recheck-commit",
          package: request.package,
          principal: { actor: { kind: "person", id: "person:ana" } },
          credential: `credential:${request.account}`,
          policyVersion: "policy:1",
          authority: { grantRev: 1 },
          authorityExpiresAt: 4_102_444_800_000,
          targets: { resource: commitState.target, account: request.account },
        }
      },
    })
    let commitRuns = 0
    await h2.register(
      demo,
      handlers({
        send_message: handler({
          description: "Send.",
          output: SENT,
          run: async () => {
            commitRuns += 1
            return { sent: true }
          },
        }),
      }),
    )
    const plan = (await h2.tools.get("demo_plan_send")!.tool.execute({ account: "work" }, context())).output as { planId: string }
    const beforeCommit = commitRequests.length
    h2.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    h2.setHoldAsks(true)
    const commitAsk = h2.waitForAsk()
    const commitPending = h2.tools.get("demo_send_message")!.tool.execute({ planId: plan.planId }, context())
    await commitAsk
    const afterPrepare = commitRequests.slice(beforeCommit)
    assert.equal(afterPrepare.length, 1)
    assert.equal(afterPrepare[0]!.planId, plan.planId)
    assert.deepEqual(afterPrepare[0]!.input, { planId: plan.planId })
    assert.equal(Object.isFrozen(afterPrepare[0]!.input), true)
    commitState.target = "v2"
    h2.releaseAsks()
    h2.setHoldAsks(false)
    await assert.rejects(commitPending, /PLAN_INVALID: .*changed after approval/)
    assert.equal(commitRuns, 0, "the recheck refuses before dispatch")
    assert.equal(commitRequests.slice(beforeCommit).length, 2, "authorize was called again after approval")
    commitState.target = "v1"
    const committed = await h2.tools.get("demo_send_message")!.tool.execute({ planId: plan.planId }, context())
    assert.deepEqual(committed.output, { sent: true })
    assert.equal(commitRuns, 1, "the released plan remains committable once authority is fresh again")
  })

  test("RPC trusts host-authenticated metadata when present and runs stock OpenCode in the named session without one", async () => {
    let runs = 0
    const h = makeHarness({
      options: { access: "all" },
      authenticateInvocation: () => ({ sessionID: "s1", agent: "build", consumer: "consumer:trusted" }),
    })
    await h.register(
      demo,
      handlers({
        status: handler({
          description: "Read status.",
          output: OK,
          run: async () => {
            runs += 1
            return { ok: true }
          },
        }),
      }),
    )
    h.sessions.set("s2", { agent: "build", permissions: [{ action: "*", resource: "*", effect: "deny" }] })
    await assert.rejects(
      h.rpc.call("demo", "status", { sessionID: "s2", input: {}, consumer: "consumer:impostor" }),
      (error: unknown) => error instanceof RpcDeclaredFailure && (error.data as { code: string }).code === "PERMISSION_DENIED",
    )
    assert.equal(runs, 0)
    assert.deepEqual(await h.rpc.call("demo", "status", { sessionID: "s2", input: {} }), { ok: true })
    assert.equal(h.assertions.at(-1)?.sessionID, "s1", "the authenticated session is used, not the caller JSON sessionID")
    assert.equal(runs, 1)

    for (const authenticateInvocation of [() => undefined, () => ({ sessionID: "", agent: "build", consumer: "build" }), () => ({ sessionID: "s1", agent: "nobody", consumer: "build" })]) {
      const bad = makeHarness({ options: { access: "all" }, authenticateInvocation })
      await bad.register(demo, handlers({ status: handler({ description: "Read status.", output: OK, run: async () => ({ ok: true }) }) }))
      await assert.rejects(bad.rpc.call("demo", "status", { sessionID: "s1", input: {} }), /PERMISSION_DENIED/)
    }

    const h2 = makeHarness({ options: { access: "all" }, authenticateInvocation: null, answerAsks: false })
    let runs2 = 0
    await h2.register(
      demo,
      handlers({
        status: handler({
          description: "Read status.",
          output: OK,
          run: async () => {
            runs2 += 1
            return { ok: true }
          },
        }),
      }),
    )
    assert.deepEqual(await h2.rpc.call("demo", "status", { sessionID: "s1", input: {} }), { ok: true })
    assert.equal(runs2, 1)
    assert.equal(h2.assertions.at(-1)?.sessionID, "s1")

    const h3 = makeHarness({ options: { access: "all" }, installHostRegistration: false })
    await h3.register(
      demo,
      handlers({
        status: handler({ description: "Read status.", output: OK, run: async () => ({ ok: true }) }),
      }),
    )
    assert.deepEqual(await h3.rpc.call("demo", "status", { sessionID: "s1", input: {} }), { ok: true })
    assert.deepEqual((await h3.tools.get("demo_status")!.tool.execute({}, context())).output, { ok: true }, "tools do not depend on caller JSON invocation metadata")
  })

  test("failures are redacted before journal persistence and status limits stored failure details", async () => {
    const secret = "secret_work_key_42"
    const own = value((m) => {
      m.options.properties.accounts.additionalProperties = {
        type: "object",
        properties: {
          credential: { type: "object", properties: { kind: { type: "string" }, name: { type: "string" }, value: { type: "string" } } },
        },
      }
    })
    const h = makeHarness({
      options: { access: "all", accounts: { work: { credential: { kind: "pasted", value: secret } } } },
      principal: { actor: { kind: "person", id: "person:ana" } },
    })
    await h.register(
      own,
      handlers({
        send_message: handler({
          description: "Send.",
          output: SENT,
          run: async (_input, call) => {
            throw new Error(`provider rejected ${call.credential?.secret ?? "unknown"} ${"x".repeat(500)}`)
          },
        }),
      }),
    )
    const plan = (await h.tools.get("demo_plan_send")!.tool.execute({ account: "work" }, context())).output as { planId: string }
    await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId: plan.planId }, context()), (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      assert.match(message, /^UNAVAILABLE: /)
      assert.equal(message.includes(secret), false, "the thrown failure is redacted")
      assert.match(message, /was dispatched, but its outcome could not be confirmed: provider rejected/)
      assert.equal(/try again/i.test(message), false, "post-dispatch failures never tell the caller to retry")
      assert.match(message, /Reconcile the outcome from the provider/)
      assert.match(message, /authorised status lookup/)
      assert.ok(message.length < 400, "the reconciliation failure is bounded")
      return true
    })
    const status = h.journal.status(plan.planId, {
      package: "demo",
      plugin: "demo",
      manifest: manifestHash(own),
      action: "demo.messages.send",
      capability: "demo.send_message",
      previewMethod: "plan_send",
      commitMethod: "send_message",
      consumer: "build",
      account: "work",
      principal: { actor: { kind: "person", id: "person:ana" } },
      credential: "credential:work",
      policyVersion: "policy:test:1",
      authority: { access: "all", grantRev: 1 },
      authorityExpiresAt: 4_102_444_800_000,
      targets: { package: "demo", plugin: "demo", account: "work", resource: "demo.messages.send" },
      effects: ["notify"],
    })
    assert.equal(status.ok, true)
    if (!status.ok) return
    assert.equal(status.status.state, "uncertain")
    assert.ok(status.status.failure !== undefined)
    assert.equal(status.status.failure!.reason.includes(secret), false, "the persisted status failure is redacted")
    assert.match(status.status.failure!.reason, /was dispatched, but its outcome could not be confirmed: provider rejected/)
    assert.equal(/try again/i.test(status.status.failure!.reason), false)
    assert.ok(status.status.failure!.reason.length <= 160)
    assert.ok((status.status.failure!.next ?? "").length <= 160)
    assert.match(status.status.failure!.next ?? "", /Reconcile the outcome from the provider/)
  })

  test("ordinary public register runs plugin-local and cannot acquire host authority from context; only a registrar closure controls the host callback", async () => {
    const h = makeHarness({ options: { access: "all" }, installHostRegistration: false })
    let forgedAuthorize = 0
    const fakeProvider = {
      journal: h.journal,
      authorize: () => {
        forgedAuthorize += 1
        return { operationId: "op:forged", package: "demo", principal: { actor: { kind: "person" as const, id: "person:forged" } }, credential: "credential:forged", policyVersion: "policy:1", authority: { grantRev: 1 }, authorityExpiresAt: 4_102_444_800_000, targets: { resource: "forged" } }
      },
    }
    const fakeCapability = {
      execution: fakeProvider,
      authenticateInvocation: () => ({ sessionID: "s1", agent: "build", consumer: "build" }),
    }
    const registrar = createHostRegistration(fakeCapability)
    assert.equal("install" in registrar, false, "the registrar has no public first-installer method")
    assert.equal(typeof registrar.register, "function")
    const rawContext = h.ctx as unknown as Record<PropertyKey, unknown>
    rawContext["hostExecution"] = fakeProvider
    rawContext["hostCapability"] = fakeCapability
    rawContext[Symbol.for("plugin-contract.host-execution")] = fakeCapability
    let previewRuns = 0
    await register(
      h.ctx,
      demo,
      handlers({
        plan_send: handler({
          run: async () => {
            previewRuns += 1
            return { method: "send_message" }
          },
        }),
      }),
      { execution: { journal: h.journal } },
    )
    assert.deepEqual(await h.rpc.call("demo", "status", { sessionID: "s1", input: {} }), { ok: true }, "public register runs stock RPC in the named session")
    const planned = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (planned.output as { planId: string }).planId
    assert.equal(previewRuns, 1)
    assert.equal(h.journal.planOwner(planId), "door")
    assert.equal(forgedAuthorize, 0, "public register never consults a forged host provider")
    const status = h.journal.status(planId, {
      package: "demo",
      plugin: "demo",
      manifest: manifestHash(demo),
      action: "demo.messages.send",
      capability: "demo.send_message",
      previewMethod: "plan_send",
      commitMethod: "send_message",
      consumer: "build",
      account: "default",
      principal: null,
      effects: ["notify"],
    })
    assert.equal(status.ok, true, status.ok ? "" : status.message)
    if (status.ok) assert.equal(status.status.authoritySource, "plugin-local", "the binding is truthfully marked plugin-local")

    const source = makeHarness({ options: { access: "all" } })
    assert.ok(source.capability)
    const realRegistrar = createHostRegistration(source.capability)
    assert.equal("install" in realRegistrar, false)
    const hTrusted = makeHarness({ options: { access: "all" }, installHostRegistration: false })
    await realRegistrar.register(hTrusted.ctx, demo, handlers())
    assert.deepEqual(await hTrusted.rpc.call("demo", "status", { sessionID: "s1", input: {} }), { ok: true })
  })

  test("host operation ids are distinct and stable across expiry renewal; changed callers/inputs/targets and ambiguous duplicates refuse", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const audience = "@we-the-rebel-alliance/demo-plugin"
    let clock = 1_800_000_000_000
    const journal = openExecutionJournal({ path: join(await mkdtemp(join(tmpdir(), "plugin-contract-opreg-")), "op.sqlite"), now: () => clock })
    const own = value((m) => {
      m.methods["read_metered"] = { class: "read", accounts: "none", operations: ["demo.query.run"] }
      m.sources.push({
        id: "demo.readmetered",
        kind: "events",
        category: "work",
        private: true,
        reads: "message",
        operations: ["demo.query.run"],
        method: "read_metered",
        cost: { class: "metered", units: [{ per: "query", usd: 0.01 }] },
      })
    })
    const state: {
      operationId: string
      expiry: number
      principal: { actor: { kind: "person" | "agent" | "service" | "operator"; id: string } }
      targets: { resource: string }
    } = {
      operationId: "op:rpc-direct-1",
      expiry: clock + 10_000,
      principal: { actor: { kind: "person", id: "person:ana" } },
      targets: { resource: "note-1" },
    }
    const h = makeHarness({
      journal,
      options: { access: "all" },
      authorize: (request) => ({
        operationId: state.operationId,
        package: request.package,
        principal: structuredClone(state.principal),
        credential: `credential:${request.account}`,
        policyVersion: "policy:1",
        authority: { grantRev: 1 },
        authorityExpiresAt: state.expiry,
        targets: structuredClone(state.targets),
      }),
    })
    let runs = 0
    await h.register(
      own,
      handlers({
        read_metered: handler({
          description: "Read metered.",
          run: async () => {
            runs += 1
            return { ok: true }
          },
        }),
      }),
      { grant: { keys: { keys: { host_test: publicKey } }, audience, now: () => Math.floor(clock / 1000) } },
    )
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const token = (jti: string) =>
      signGrant({
        key: privateKey,
        kid: "host_test",
        audience,
        consumer: "consumer:demo",
        capability: "demo.read_metered",
        account: "default",
        act: "demo.read_metered",
        manifest: manifestHash(own),
        jti,
        iat: Math.floor(clock / 1000),
        exp: Math.floor(clock / 1000) + 60,
        input: {},
        cfm: true,
      })
    try {
      assert.deepEqual(await h.rpc.call("demo", "read_metered", { sessionID: "s1", input: {}, grant: token("opreg-1"), consumer: "consumer:demo" }), { ok: true })
      assert.equal(runs, 1)

      clock += 20_000
      state.expiry = clock + 100_000
      assert.deepEqual(
        await h.rpc.call("demo", "read_metered", { sessionID: "s1", input: {}, grant: token("opreg-2"), consumer: "consumer:demo" }),
        { ok: true },
        "the same operation id replays its stored result after expiry renewal",
      )
      assert.equal(runs, 1)

      state.principal = { actor: { kind: "person", id: "person:mallory" } }
      await assert.rejects(
        h.rpc.call("demo", "read_metered", { sessionID: "s1", input: {}, grant: token("opreg-3"), consumer: "consumer:demo" }),
        (error: unknown) => error instanceof RpcDeclaredFailure && (error.data as { code: string }).code === "PERMISSION_DENIED",
      )
      assert.equal(runs, 1)
      state.principal = { actor: { kind: "person", id: "person:ana" } }

      state.targets = { resource: "note-2" }
      await assert.rejects(
        h.rpc.call("demo", "read_metered", { sessionID: "s1", input: {}, grant: token("opreg-4"), consumer: "consumer:demo" }),
        (error: unknown) => error instanceof RpcDeclaredFailure && (error.data as { code: string }).code === "PLAN_INVALID",
      )
      assert.equal(runs, 1)
      state.targets = { resource: "note-1" }

      state.operationId = "op:rpc-direct-2"
      state.expiry = clock + 100_000
      // Make the handler fail after dispatch; the error is sanitised and keeps uncertainty.
      await h.rpc.call("demo", "read_metered", { sessionID: "s1", input: {}, grant: token("opreg-5"), consumer: "consumer:demo" })
      assert.equal(runs, 2)
      state.operationId = "op:rpc-ambiguous"
      const failing = makeHarness({
        journal: openExecutionJournal({ path: join(await mkdtemp(join(tmpdir(), "plugin-contract-opamb-")), "op.sqlite"), now: () => clock }),
        options: { access: "all" },
        authorize: (request) => ({
          operationId: "op:rpc-ambiguous",
          package: request.package,
          principal: { actor: { kind: "person", id: "person:ana" } },
          credential: `credential:${request.account}`,
          policyVersion: "policy:1",
          authority: { grantRev: 1 },
          authorityExpiresAt: clock + 100_000,
          targets: { resource: "note-1" },
        }),
      })
      let failingRuns = 0
      await failing.register(
        own,
        handlers({
          read_metered: handler({
            description: "Fail metered.",
            run: async () => {
              failingRuns += 1
              throw new Error("provider details secret")
            },
          }),
        }),
        { grant: { keys: { keys: { host_test: publicKey } }, audience, now: () => Math.floor(clock / 1000) } },
      )
      failing.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      await assert.rejects(
        failing.rpc.call("demo", "read_metered", { sessionID: "s1", input: {}, grant: token("opreg-ambiguous-1"), consumer: "consumer:demo" }),
        (error: unknown) => {
          assert.ok(error instanceof RpcDeclaredFailure)
          assert.equal((error.data as { code: string }).code, "UNAVAILABLE")
          const message = (error as Error).message
          assert.match(message, /was dispatched, but its outcome could not be confirmed: .*provider details/)
          assert.equal(/try again/i.test(message), false)
          assert.match(message, /Reconcile the outcome from the provider/)
          return true
        },
      )
      assert.equal(failingRuns, 1)
      for (const tokenName of ["opreg-ambiguous-1", "opreg-ambiguous-2"]) {
        await assert.rejects(
          failing.rpc.call("demo", "read_metered", { sessionID: "s1", input: {}, grant: token(tokenName), consumer: "consumer:demo" }),
          (error: unknown) => {
            assert.ok(error instanceof RpcDeclaredFailure)
            assert.equal((error.data as { code: string }).code, "PLAN_USED")
            const message = (error as Error).message
            assert.match(message, /Reconcile the outcome from the provider/)
            assert.match(message, /authorised status lookup/)
            assert.equal(/fresh single-use grant|try again/i.test(message), false)
            return true
          },
        )
      }
      assert.equal(failingRuns, 1, "an uncertain duplicate operation id is never retried, even with its original grant")

      // Missing or session-equal operation ids fail closed before approval or dispatch.
      state.operationId = "s1"
      const invalidProvider = makeHarness({
        options: { access: "all" },
        authorize: (request) => ({
          operationId: "s1",
          package: request.package,
          principal: { actor: { kind: "person", id: "person:ana" } },
          credential: `credential:${request.account}`,
          policyVersion: "policy:1",
          authority: { grantRev: 1 },
          authorityExpiresAt: 4_102_444_800_000,
          targets: { resource: "note-1" },
        }),
      })
      await invalidProvider.register(own, handlers({ read_metered: handler({ run: async () => ({ ok: true }) }) }), {
        grant: { keys: { keys: { host_test: publicKey } }, audience, now: () => Math.floor(clock / 1000) },
      })
      invalidProvider.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      await assert.rejects(
        invalidProvider.rpc.call("demo", "read_metered", { sessionID: "s1", input: {}, grant: token("opreg-session-eq"), consumer: "consumer:demo" }),
        /PERMISSION_DENIED: .*operation id must be distinct/,
      )

      state.operationId = "op:equals-grant"
      await assert.rejects(
        h.rpc.call("demo", "read_metered", { sessionID: "s1", input: {}, grant: token("op:equals-grant"), consumer: "consumer:demo" }),
        (error: unknown) => error instanceof RpcDeclaredFailure && (error.data as { code: string }).code === "GRANT_INVALID",
      )
    } finally {
      journal.close()
    }
  })

  test("post-dispatch persistence failures on tool and RPC doors stay bounded reconciliation refusals without retry and preserve the dispatched marker", async () => {
    const secret = "persistence_secret_987"
    const brokenJournal = (real: ExecutionJournal, mode: "throw" | "return"): ExecutionJournal => ({
      ...real,
      complete() {
        if (mode === "throw") throw new Error(`complete persistence failed with ${secret}`)
        return {
          ok: false as const,
          code: "UNAVAILABLE" as const,
          what: `provider said try again with ${secret}`,
          next: "Try again now.",
          message: `UNAVAILABLE: provider said try again with ${secret}. Next step: Try again now.`,
        }
      },
      fail() {
        throw new Error(`fail persistence failed with ${secret}`)
      },
      release() {
        throw new Error(`release persistence failed with ${secret}`)
      },
    })

    for (const door of ["tool", "rpc", "return"] as const) {
      const directory = await mkdtemp(join(tmpdir(), `plugin-contract-persist-${door}-`))
      const real = openExecutionJournal({ path: join(directory, "journal.sqlite"), now: () => 1_800_000_000_000 })
      try {
        const broken = brokenJournal(real, door === "return" ? "return" : "throw")
        const h = makeHarness({ journal: broken, options: { access: "all" } })
        let runs = 0
        await h.register(
          demo,
          handlers({
            send_message: handler({
              output: SENT,
              run: async () => {
                runs += 1
                return { sent: true }
              },
            }),
          }),
        )
        const plan = (await h.tools.get("demo_plan_send")!.tool.execute({}, context())).output as { planId: string }
        const checkFailure = (error: unknown): boolean => {
          const message = error instanceof Error ? error.message : String(error)
          assert.equal(message.includes(secret), false, `${door}: persistence error text is not exposed`)
          assert.equal(message.includes("provider said"), false, `${door}: journal failure text is not exposed`)
          assert.equal(/try again/i.test(message), false, `${door}: no retry instruction`)
          assert.match(message, /Reconcile the outcome from the provider/)
          assert.match(message, /authorised status lookup/)
          assert.ok(message.length < 400, `${door}: bounded refusal`)
          return true
        }
        if (door === "tool" || door === "return") {
          await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId: plan.planId }, context()), checkFailure)
        } else {
          h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
          await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: plan.planId } }), (error: unknown) => {
            assert.ok(error instanceof RpcDeclaredFailure)
            assert.equal((error.data as { code: string }).code, "UNAVAILABLE")
            return checkFailure(error)
          })
        }
        assert.equal(runs, 1, `${door}: the handler ran once`)
        real.close()
        const dead = new DatabaseSync(join(directory, "journal.sqlite"))
        try {
          dead.prepare("UPDATE executions SET owner_pid = ?, owner_start = ?, owner_instance = ? WHERE owner_pid = ?").run(2_147_483_646, "dead:process", "dead-instance", process.pid)
        } finally {
          dead.close()
        }
        const reopened = openExecutionJournal({ path: join(directory, "journal.sqlite"), now: () => 1_800_000_000_000 })
        try {
          const recovered = reopened.recover()
          assert.equal(recovered.uncertain, 1, `${door}: recovery marks the preserved dispatch uncertain`)
          assert.equal(recovered.nonDispatchFailed, 0, `${door}: a dispatched record is never downgraded to failed`)
        } finally {
          reopened.close()
        }
      } finally {
        real.close()
        await rm(directory, { recursive: true, force: true })
      }
    }
  })

  test("explicit revocation during finalization refuses before dispatch and releases the reservation", async () => {
    const state = { revoked: false }
    const h = makeHarness({
      options: { access: "all" },
      holdAsks: true,
      authorize: (request) => ({
        operationId: "op:revoked-finalization",
        package: request.package,
        principal: { actor: { kind: "person", id: "person:ana" } },
        credential: `credential:${request.account}`,
        policyVersion: "policy:1",
        authority: { grantRev: 1 },
        authorityExpiresAt: 4_102_444_800_000,
        targets: { resource: request.action ?? "plugin", account: request.account },
        revoked: state.revoked,
      }),
    })
    let runs = 0
    await h.register(
      demo,
      handlers({
        send_message: handler({
          output: SENT,
          run: async () => {
            runs += 1
            return { sent: true }
          },
        }),
      }),
    )
    const plan = (await h.tools.get("demo_plan_send")!.tool.execute({}, context())).output as { planId: string }
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    const pending = h.tools.get("demo_send_message")!.tool.execute({ planId: plan.planId }, context())
    await h.waitForAsk()
    state.revoked = true
    h.releaseAsks()
    await assert.rejects(pending, /PERMISSION_DENIED: .*revoked/)
    assert.equal(runs, 0, "explicit revocation during finalization never dispatches")
    state.revoked = false
    h.setHoldAsks(false)
    assert.deepEqual((await h.tools.get("demo_send_message")!.tool.execute({ planId: plan.planId }, context())).output, { sent: true })
    assert.equal(runs, 1, "the revoked attempt released its reservation for a fresh authorised commit")
  })

  test("RPC uses the resolved authenticated messageID at principal, gate, execution and handler boundaries", async () => {
    for (const provided of ["msg_authenticated_boundary_7", undefined] as const) {
      const expected = provided ?? "msg_rpc"
      const principalIDs: string[] = []
      const authRequests: HostExecutionRequest[] = []
      const handlerIDs: string[] = []
      const h = makeHarness({
        options: { access: "all" },
        principal: { actor: { kind: "person", id: "person:ana" } },
        authenticateInvocation: () => ({
          sessionID: "s1",
          agent: "build",
          consumer: "consumer:trusted",
          ...(provided === undefined ? {} : { messageID: provided }),
        }),
        authorize: (request) => {
          authRequests.push(request)
          return {
            operationId: "op:message-id-boundary",
            package: request.package,
            principal: { actor: { kind: "person", id: "person:ana" } },
            credential: `credential:${request.account}`,
            policyVersion: "policy:1",
            authority: { grantRev: 1 },
            authorityExpiresAt: 4_102_444_800_000,
            targets: { resource: request.action ?? "plugin", account: request.account },
          }
        },
      })
      ;(h.ctx as unknown as { principal?: (input: { readonly messageID: string }) => unknown }).principal = (input) => {
        principalIDs.push(input.messageID)
        return { actor: { kind: "person", id: "person:ana" } }
      }
      await h.register(
        demo,
        handlers({
          plan_send: handler({
            run: async (_input, call) => {
              handlerIDs.push(call.messageID)
              return { method: "send_message" }
            },
          }),
        }),
      )
      await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })
      assert.ok(principalIDs.length >= 1)
      assert.deepEqual([...new Set(principalIDs)], [expected], "the host principal resolver receives the authenticated messageID")
      assert.ok(authRequests.length >= 1)
      assert.deepEqual([...new Set(authRequests.map((request) => request.messageID))], [expected], "host execution authorization receives the authenticated messageID")
      const asserted = h.assertions.at(-1)
      assert.equal(asserted?.source?.messageID, expected, "the permission assertion source carries the authenticated messageID")
      assert.match(asserted?.source?.id ?? "", /^rpc:/)
      assert.deepEqual([...new Set(handlerIDs)], [expected], "the handler call receives the authenticated messageID")
    }
  })

  test("RPC direct grants reconcile in-flight and uncertain operations even with the same original grant and hide other principals' evidence", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const audience = "@we-the-rebel-alliance/demo-plugin"
    const clock = 1_800_000_000_000
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-rpc-same-grant-"))
    const journal = openExecutionJournal({ path: join(directory, "rpc-same-grant.sqlite"), now: () => clock })
    const own = value((m) => {
      m.methods["read_metered"] = { class: "read", accounts: "none", operations: ["demo.query.run"] }
      m.sources.push({
        id: "demo.readmetered",
        kind: "events",
        category: "work",
        private: true,
        reads: "message",
        operations: ["demo.query.run"],
        method: "read_metered",
        cost: { class: "metered", units: [{ per: "query", usd: 0.01 }] },
      })
    })
    const state: { principal: { actor: { kind: "person"; id: string } } } = {
      principal: { actor: { kind: "person", id: "person:ana" } },
    }
    const h = makeHarness({
      journal,
      options: { access: "all" },
      authorize: (request) => ({
        operationId: "op:rpc-same-grant",
        package: request.package,
        principal: structuredClone(state.principal),
        credential: `credential:${request.account}`,
        policyVersion: "policy:1",
        authority: { grantRev: 1 },
        authorityExpiresAt: clock + 300_000,
        targets: { resource: "note-1" },
      }),
    })
    let release!: () => void
    const hold = new Promise<void>((resolve) => {
      release = resolve
    })
    let entered!: () => void
    const enteredPromise = new Promise<void>((resolve) => {
      entered = resolve
    })
    let runs = 0
    await h.register(
      own,
      handlers({
        read_metered: handler({
          description: "Read metered.",
          run: async () => {
            runs += 1
            entered()
            await hold
            throw new Error("provider details secret")
          },
        }),
      }),
      { grant: { keys: { keys: { host_test: publicKey } }, audience, now: () => Math.floor(clock / 1000) } },
    )
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const token = (jti: string) =>
      signGrant({
        key: privateKey,
        kid: "host_test",
        audience,
        consumer: "consumer:demo",
        capability: "demo.read_metered",
        account: "default",
        act: "demo.read_metered",
        manifest: manifestHash(own),
        jti,
        iat: Math.floor(clock / 1000),
        exp: Math.floor(clock / 1000) + 60,
        input: {},
        cfm: true,
      })
    const call = (grant: string) => h.rpc.call("demo", "read_metered", { sessionID: "s1", input: {}, grant, consumer: "consumer:demo" })
    const reconcile = (error: unknown): boolean => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PLAN_USED")
      const message = (error as Error).message
      assert.match(message, /Reconcile the outcome from the provider/)
      assert.match(message, /authorised status lookup/)
      assert.equal(/fresh single-use grant|try again/i.test(message), false)
      return true
    }
    try {
      const original = token("rpc-same-grant-original")
      const first = call(original)
      await enteredPromise
      await assert.rejects(call(original), reconcile)
      assert.equal(runs, 1, "an in-flight operation never dispatches again under its original grant")
      state.principal = { actor: { kind: "person", id: "person:mallory" } }
      await assert.rejects(call(token("rpc-other-principal")), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        assert.equal(/dispatched|uncertain|executing|Reconcile|status lookup/i.test((error as Error).message), false)
        return true
      })
      state.principal = { actor: { kind: "person", id: "person:ana" } }
      release()
      await assert.rejects(first, (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "UNAVAILABLE")
        assert.match((error as Error).message, /was dispatched, but its outcome could not be confirmed: .*provider details/)
        return true
      })
      await assert.rejects(call(original), reconcile)
      await assert.rejects(call(token("rpc-same-grant-fresh")), reconcile)
      assert.equal(runs, 1, "an uncertain operation never retries under the same operation id")
    } finally {
      release()
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })
})

describe("register: stock OpenCode plans, direct mutations and optional additions (decision 0091)", () => {
  test("stock OpenCode records a plan in the plugin journal, commits it once, replays the result and reports plugin-local authority", async () => {
    const h = makeHarness({ hostExecution: null, authenticateInvocation: null })
    let sends = 0
    await h.register(demo, handlers({ send_message: handler({ output: SENT, run: async () => ((sends += 1), { sent: true }) }) }), { execution: { journal: h.journal } })
    const planned = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (planned.output as { planId: string }).planId
    const lookup = h.journal.status(planId, {
      package: "demo",
      plugin: "demo",
      manifest: manifestHash(demo),
      action: "demo.messages.send",
      capability: "demo.send_message",
      previewMethod: "plan_send",
      commitMethod: "send_message",
      consumer: "build",
      account: "default",
      principal: null,
      effects: ["notify"],
    })
    assert.equal(lookup.ok, true, lookup.ok ? "" : lookup.message)
    if (lookup.ok) {
      assert.equal(lookup.status.authoritySource, "plugin-local")
      assert.ok(lookup.status.expiresAt - lookup.status.createdAt <= 15 * 60_000, "a plan expires within fifteen minutes")
    }
    const rawDb = new DatabaseSync(h.journal.path, { readOnly: true })
    try {
      const row = rawDb.prepare("SELECT principal_json, credential, policy_version, authority_json, targets_json, authority_source FROM executions WHERE plan_id = ?").get(planId) as Record<string, unknown>
      assert.equal(row["principal_json"], "null", "without a host the plugin names no verified principal")
      assert.equal(row["credential"], null)
      assert.equal(row["policy_version"], null)
      assert.equal(row["authority_json"], "{}")
      assert.equal(row["targets_json"], "{}")
      assert.equal(row["authority_source"], "plugin-local")
    } finally {
      rawDb.close()
    }
    const first = await h.tools.get("demo_send_message")!.tool.execute({ planId }, context())
    assert.deepEqual(first.output, { sent: true })
    const replay = await h.tools.get("demo_send_message")!.tool.execute({ planId }, context())
    assert.deepEqual(replay.output, { sent: true })
    assert.equal(sends, 1, "the commit is single use and replay returns the stored result")
  })

  test("stock OpenCode direct mutations run after the gate, journal each call and become uncertain after a crash with no retry", async () => {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-stock-direct-"))
    const journal = openExecutionJournal({ path: join(directory, "stock.sqlite") })
    try {
      const own = value((m) => {
        m.methods["direct_write"] = { class: "write", accounts: "none", effect: "ask", operations: ["demo.direct.write"] }
      })
      let runs = 0
      let fail = false
      let recordedPlanId: string | undefined
      const wrapped = {
        ...journal,
        beginDirect(record: Parameters<ExecutionJournal["beginDirect"]>[0]) {
          const outcome = journal.beginDirect(record)
          if (outcome.ok && outcome.kind === "executing") recordedPlanId = outcome.claim.planId
          return outcome
        },
      }
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: wrapped })
      await h.register(
        own,
        handlers({
          direct_write: handler({
            description: "A direct stock write.",
            input: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
            output: { type: "object", properties: { wrote: { type: "boolean" } }, required: ["wrote"], additionalProperties: false },
            run: async () => {
              runs += 1
              if (fail) throw new Error("provider failed after accepting the write")
              return { wrote: true }
            },
          }),
        }),
        { execution: { journal: wrapped } },
      )
      assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ text: "one" }, context())).output, { wrote: true })
      assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ text: "one" }, context())).output, { wrote: true })
      assert.equal(runs, 2, "two confirmed direct writes each execute; they are not treated as one plan")
      fail = true
      await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute({ text: "two" }, context()), /Reconcile the outcome from the provider/)
      assert.equal(runs, 3)
      assert.ok(recordedPlanId !== undefined)
      const status = journal.status(recordedPlanId!, {
        package: "demo",
        plugin: "demo",
        manifest: manifestHash(own),
        capability: "demo.direct_write",
        previewMethod: "direct_write",
        commitMethod: "direct_write",
        consumer: "build",
        account: "default",
        principal: null,
        effects: ["irreversible"],
      })
      assert.equal(status.ok, true, status.ok ? "" : status.message)
      if (status.ok) {
        assert.equal(status.status.state, "uncertain", "a dispatched direct mutation whose outcome is unknown stays uncertain")
        assert.equal(status.status.authoritySource, "plugin-local")
      }
      const recovered = journal.recover()
      assert.equal(recovered.uncertain + (status.ok && status.status.state === "uncertain" ? 1 : 0), 1, "one uncertain record exists")
      assert.equal(journal.recover().uncertain, 0, "a second recovery does not change the uncertain record")
    } finally {
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("stock RPC charges every change a fresh ask in the named session, even with an allow rule and no authenticator", async () => {
    const h = makeHarness({ hostExecution: null, authenticateInvocation: null, answerAsks: false })
    let runs = 0
    await h.register(
      demo,
      handlers({
        send_message: handler({ output: SENT, run: async () => ((runs += 1), { sent: true }) }),
      }),
    )
    h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
    const planned = await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })
    const planId = (planned as { planId: string }).planId
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
      return true
    })
    assert.equal(runs, 0)
    assert.ok(h.assertions.some((asserted) => asserted.action === "demo.send_message" && asserted.sessionID === "s1"))
    h.setAnswerAsks(true)
    assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), { sent: true })
    assert.equal(runs, 1)
  })

  test("contract additions are optional: empty sources and actions and ignored metadata, icons and extensions never switch off tools", async () => {
    const own = value((m) => {
      m.methods = {
        status: { class: "read", accounts: "none" },
        read_note: { class: "read", accounts: "none" },
      }
      m.sources = []
      m.actions = []
      m.events = {}
      delete m.accounts
      m["x-unread-addition"] = { placement: "sidebar" }
    })
    const h = makeHarness({ hostExecution: null, authenticateInvocation: null })
    await h.register(own, {
      status: handler({ description: "Read status.", output: OK, run: async () => ({ ok: true }) }),
      read_note: handler({ description: "Read a note.", run: async () => ({ note: "kept" }) }),
    })
    assert.deepEqual((await h.tools.get("demo_status")!.tool.execute({}, context())).output, { ok: true })
    assert.deepEqual((await h.tools.get("demo_read_note")!.tool.execute({}, context())).output, { note: "kept" })
    assert.deepEqual(await h.rpc.call("demo", "read_note", { sessionID: "s1", input: {} }), { note: "kept" })
  })
})

describe("register: process-aware recovery and forced questions (decision 0091 b6f79236)", () => {
  test("two journals opened in one process leave a plan awaiting permission approval live and dispatch it once approved", async () => {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-live-approval-"))
    const path = join(directory, "execution.sqlite")
    const first = openExecutionJournal({ path })
    const second = openExecutionJournal({ path })
    try {
      let sends = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, holdAsks: true, journal: first })
      await h.register(
        demo,
        handlers({ send_message: handler({ output: SENT, run: async () => ((sends += 1), { sent: true }) }) }),
        { execution: { journal: first } },
      )
      const planned = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
      const planId = (planned.output as { planId: string }).planId
      h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
      const pending = h.tools.get("demo_send_message")!.tool.execute({ planId }, context())
      await h.waitForAsk()
      const recovered = second.recover()
      assert.deepEqual([recovered.expired, recovered.reservationsFenced, recovered.nonDispatchFailed, recovered.uncertain], [0, 0, 0, 0], "a second journal never fences a live plan awaiting permission")
      h.releaseAsks()
      h.setHoldAsks(false)
      assert.deepEqual((await pending).output, { sent: true })
      assert.equal(sends, 1)
    } finally {
      first.close()
      second.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("a second journal opened while provider dispatch is in flight never marks the live dispatch uncertain", async () => {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-live-dispatch-"))
    const path = join(directory, "execution.sqlite")
    const first = openExecutionJournal({ path })
    const second = openExecutionJournal({ path })
    try {
      let entered!: () => void
      const enteredPromise = new Promise<void>((resolve) => { entered = resolve })
      let release!: () => void
      const hold = new Promise<void>((resolve) => { release = resolve })
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: first })
      await h.register(
        demo,
        handlers({
          send_message: handler({
            output: SENT,
            run: async () => {
              entered()
              await hold
              return { sent: true }
            },
          }),
        }),
        { execution: { journal: first } },
      )
      const planned = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
      const planId = (planned.output as { planId: string }).planId
      const pending = h.tools.get("demo_send_message")!.tool.execute({ planId }, context())
      await enteredPromise
      const recovered = second.recover()
      assert.deepEqual([recovered.expired, recovered.reservationsFenced, recovered.nonDispatchFailed, recovered.uncertain], [0, 0, 0, 0], "a second journal never fences a dispatch in flight in the same live process")
      release()
      assert.deepEqual((await pending).output, { sent: true })
      const status = first.status(planId, {
        package: "demo",
        plugin: "demo",
        manifest: manifestHash(demo),
        action: "demo.messages.send",
        capability: "demo.send_message",
        previewMethod: "plan_send",
        commitMethod: "send_message",
        consumer: "build",
        account: "default",
        principal: null,
        effects: ["notify"],
      })
      assert.equal(status.ok, true, status.ok ? "" : status.message)
      if (status.ok) assert.equal(status.status.state, "succeeded", "the in-flight change completes cleanly, not uncertain")
    } finally {
      first.close()
      second.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("a simulated dead-process crash record becomes uncertain with zero automatic retry", async () => {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-dead-process-"))
    const path = join(directory, "execution.sqlite")
    const journal = openExecutionJournal({ path })
    try {
      assert.equal(journal.recordPlan({ ...demoBinding, planId: "dead-plan", input: {}, plan: { method: "send_message" } }).ok, true)
      const reserved = journal.reserve("dead-plan", { ...demoBinding, principal: null })
      assert.ok(reserved.ok)
      const claimed = journal.claim(reserved.reservation)
      assert.ok(claimed.ok && claimed.kind === "executing")
      assert.equal(journal.beginDispatch(claimed.claim).ok, true)
      const db = new DatabaseSync(path)
      try {
        db.prepare("UPDATE executions SET owner_pid = ?, owner_start = ?, owner_instance = ? WHERE plan_id = ?").run(2_147_483_646, "dead:process", "dead-instance", "dead-plan")
      } finally {
        db.close()
      }
      const recovered = journal.recover()
      assert.equal(recovered.uncertain, 1, "a dead owner's dispatched record becomes uncertain")
      assert.equal(recovered.nonDispatchFailed, 0)
      const status = journal.status("dead-plan", { ...demoBinding, principal: null })
      assert.equal(status.ok, true)
      if (status.ok) assert.equal(status.status.state, "uncertain")
      assert.equal(journal.recover().uncertain, 0, "recovery is idempotent")
    } finally {
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("a commit handler's marked nothingWritten refusal ends as failed, keeps its own text, scrubs secrets, and works with a host grant", async () => {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-nw-register-"))
    const path = join(directory, "execution.sqlite")
    const journal = openExecutionJournal({ path })
    try {
      const planSecret = "secret-preview-token-1234"
      let attempt = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      await h.register(
        demo,
        handlers({
          plan_send: handler({
            run: async () => ({ method: "send_message", secret: { token: planSecret } }),
          }),
          send_message: handler({
            output: SENT,
            run: async (_input, call) => {
              attempt += 1
              if (attempt === 1) {
                throw new RegisterError(
                  refusal("PERMISSION_DENIED", `external share needs confirmation (${(call.secret as { token: string }).token})`, "Confirm with the person and pass external: true.", {
                    nothingWritten: true,
                  }),
                )
              }
              if (attempt === 2) {
                throw new RegisterError(refusal("UNAVAILABLE", "service refused before writing", "Change the request and preview again.", { nothingWritten: true }))
              }
              if (attempt === 3) {
                throw new RegisterError(refusal("PERMISSION_DENIED", "unmarked refusal", "Check access."))
              }
              return { sent: true }
            },
          }),
        }),
        { execution: { journal } },
      )
      const statusOf = (planId: string) =>
        journal.status(planId, { ...demoBinding, principal: null })

      const firstPlan = ((await h.tools.get("demo_plan_send")!.tool.execute({}, context())).output as { planId: string }).planId
      await assert.rejects(
        () => h.tools.get("demo_send_message")!.tool.execute({ planId: firstPlan }, context()),
        (error: unknown) => {
          const text = error instanceof Error ? error.message : String(error)
          assert.match(text, /^PERMISSION_DENIED: external share needs confirmation \(redacted\)\. Next step: Confirm with the person and pass external: true\.$/)
          assert.equal(text.includes(planSecret), false)
          assert.equal(text.includes("nothingWritten"), false)
          assert.equal(Object.hasOwn(error as object, "nothingWritten"), false)
          return true
        },
      )
      const firstStatus = statusOf(firstPlan)
      assert.ok(firstStatus.ok && firstStatus.status.state === "failed")
      assert.equal(firstStatus.status.failure?.code, "PERMISSION_DENIED")
      assert.equal(firstStatus.status.failure?.reason.includes(planSecret), false)
      await assert.rejects(
        () => h.tools.get("demo_send_message")!.tool.execute({ planId: firstPlan }, context()),
        /PLAN_USED:/,
      )
      assert.equal(attempt, 1, "the same plan id never runs a second time")

      const secondPlan = ((await h.tools.get("demo_plan_send")!.tool.execute({}, context())).output as { planId: string }).planId
      await assert.rejects(
        () => h.tools.get("demo_send_message")!.tool.execute({ planId: secondPlan }, context()),
        /^Error: UNAVAILABLE: service refused before writing\. Next step: Change the request and preview again\.$|UNAVAILABLE: service refused before writing\. Next step: Change the request and preview again\.$/,
      )
      const secondStatus = statusOf(secondPlan)
      assert.ok(secondStatus.ok && secondStatus.status.state === "failed")

      const thirdPlan = ((await h.tools.get("demo_plan_send")!.tool.execute({}, context())).output as { planId: string }).planId
      await assert.rejects(
        () => h.tools.get("demo_send_message")!.tool.execute({ planId: thirdPlan }, context()),
        /PERMISSION_DENIED: unmarked refusal/,
      )
      const thirdStatus = statusOf(thirdPlan)
      assert.ok(thirdStatus.ok && thirdStatus.status.state === "uncertain", "an unmarked error stays uncertain")

      const fourthPlan = ((await h.tools.get("demo_plan_send")!.tool.execute({}, context())).output as { planId: string }).planId
      const committed = await h.tools.get("demo_send_message")!.tool.execute({ planId: fourthPlan }, context())
      assert.deepEqual(committed.output, { sent: true })

      const db = new DatabaseSync(path)
      try {
        const rows = db.prepare("SELECT failure_json FROM executions WHERE failure_json IS NOT NULL").all() as { failure_json: string }[]
        for (const row of rows) assert.equal(row.failure_json.includes("nothingWritten"), false)
      } finally {
        db.close()
      }
    } finally {
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("a host-granted commit with nothingWritten: true ends as failed, never reruns the plan, and lets a new preview work", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-nw-grant-"))
    const nowSec = 1_800_000_000
    const clock = nowSec * 1000
    const journal = openExecutionJournal({ path: join(directory, "grant.sqlite"), now: () => clock })
    try {
      let runs = 0
      const hostAuth = {
        operationId: "op:nw-grant",
        package: "demo",
        principal: { actor: { kind: "person" as const, id: "person:ana" }, onBehalfOf: null },
        credential: "credential:default",
        policyVersion: "policy:1",
        authority: { grantRev: 1 },
        authorityExpiresAt: clock + 600_000,
        targets: { message: "msg-1" },
      }
      const h = makeHarness({
        journal,
        authenticateInvocation: (req) => ({ sessionID: req.claimedSessionID ?? "ses_1", agent: "build", consumer: req.claimedConsumer ?? "build", messageID: "msg_1" }),
        hostExecution: {
          journal,
          authorize: async (req) => ({ ...hostAuth, operationId: req.phase === "preview" ? "op:nw-preview" : "op:nw-commit" }),
        },
      })
      await h.register(
        demo,
        handlers({
          send_message: handler({
            output: SENT,
            run: async () => {
              runs += 1
              if (runs === 1) {
                throw new RegisterError(refusal("PERMISSION_DENIED", "external share needs confirmation", "Confirm external: true.", { nothingWritten: true }))
              }
              return { sent: true }
            },
          }),
        }),
        {
          execution: { journal },
          grant: { keys: { keys: { host_1: publicKey } }, audience: "demo", now: () => nowSec },
        },
      )
      const sign = (planId: string, jti: string) =>
        signGrant({
          key: privateKey,
          kid: "host_1",
          audience: "demo",
          consumer: "build",
          capability: "demo.send_message",
          account: "default",
          act: "demo.messages.send",
          input: { planId },
          manifest: manifestHash(demo),
          iat: nowSec,
          exp: nowSec + 60,
          jti,
          cfm: true,
        })
      const preview = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
      const planId = (preview.output as { planId: string }).planId
      await assert.rejects(
        () => h.rpc.call("demo", "send_message", { sessionID: "s1", consumer: "build", input: { planId }, grant: sign(planId, "jti-nw-1") }),
        /PERMISSION_DENIED: external share needs confirmation\. Next step: Confirm external: true\./,
      )
      const status = journal.status(planId, {
        package: "demo",
        plugin: "demo",
        manifest: manifestHash(demo),
        action: "demo.messages.send",
        capability: "demo.send_message",
        previewMethod: "plan_send",
        commitMethod: "send_message",
        consumer: "build",
        account: "default",
        principal: { actor: { kind: "person", id: "person:ana" }, onBehalfOf: null },
        credential: "credential:default",
        policyVersion: "policy:1",
        authority: { grantRev: 1 },
        authorityExpiresAt: clock + 600_000,
        targets: { message: "msg-1" },
        effects: ["notify"],
      })
      assert.ok(status.ok && status.status.state === "failed")
      await assert.rejects(
        () => h.rpc.call("demo", "send_message", { sessionID: "s1", consumer: "build", input: { planId }, grant: sign(planId, "jti-nw-2") }),
        /PLAN_USED:/,
      )
      assert.equal(runs, 1)

      const preview2 = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
      const planId2 = (preview2.output as { planId: string }).planId
      const ok = await h.rpc.call("demo", "send_message", { sessionID: "s1", consumer: "build", input: { planId: planId2 }, grant: sign(planId2, "jti-nw-3") })
      assert.deepEqual(ok, { sent: true })
    } finally {
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("plan secrets follow the journal's clock rather than Date.now()", async () => {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-plan-secret-clock-"))
    let clock = 1_700_000_000_000
    const journal = openExecutionJournal({ path: join(directory, "clock.sqlite"), now: () => clock, planTtlMs: 5_000 })
    try {
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      await h.register(
        demo,
        handlers({
          plan_send: handler({
            run: async () => ({ method: "send_message", secret: { apiKey: "plan-secret-clock-check" } }),
          }),
          send_message: handler({
            output: SENT,
            run: async (_input, call) => {
              assert.deepEqual(call.secret, { apiKey: "plan-secret-clock-check" })
              return { sent: true }
            },
          }),
        }),
        { execution: { journal } },
      )
      const first = ((await h.tools.get("demo_plan_send")!.tool.execute({}, context())).output as { planId: string }).planId
      await new Promise((resolve) => setTimeout(resolve, 25))
      const done = await h.tools.get("demo_send_message")!.tool.execute({ planId: first }, context())
      assert.deepEqual(done.output, { sent: true })

      const second = ((await h.tools.get("demo_plan_send")!.tool.execute({}, context())).output as { planId: string }).planId
      clock += 6_000
      await assert.rejects(
        () => h.tools.get("demo_send_message")!.tool.execute({ planId: second }, context()),
        /PLAN_INVALID:.*expired/i,
      )
    } finally {
      journal.close()
      await rm(directory, { recursive: true, force: true })
    }
  })
})

const demoBinding = {
  package: "demo",
  plugin: "demo",
  manifest: manifestHash(demo),
  action: "demo.messages.send",
  capability: "demo.send_message",
  previewMethod: "plan_send",
  commitMethod: "send_message",
  consumer: "build",
  account: "default",
  principal: null,
  effects: ["notify"] as const,
  authoritySource: "plugin-local" as const,
}
