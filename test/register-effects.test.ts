import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, test } from "node:test"
import { effectFor } from "../src/access.ts"
import { checkManifest } from "../src/manifest.ts"
import { makeHarness, type Harness } from "./support/register-context.ts"
import type { HandlerTable, MethodHandler } from "../src/register.ts"
import { manifest } from "./support/manifest.ts"

const scratch = mkdtempSync(join(tmpdir(), "register-effects-"))
after(() => rmSync(scratch, { recursive: true, force: true }))

const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const
const OK = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false } as const
const OBJECT = { type: "object", additionalProperties: true } as const

function demoManifest(): ReturnType<typeof checkManifest> extends infer R ? any : never {
  const checked = checkManifest(
    manifest((m: any) => {
      m.methods.ask_read = { class: "read", effect: "ask", accounts: "none", operations: ["demo.messages.get"] }
      m.methods.denied_read = { class: "read", effect: "deny", accounts: "none", operations: ["demo.messages.get"] }
      m.methods.plan_mark_read = { class: "read", plans: true, accounts: "none", operations: ["demo.messages.mark"] }
      m.methods.mark_read = { class: "read", commits: "plan_mark_read", accounts: "none", operations: ["demo.messages.mark"] }
    }),
  )
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  return (checked as { value: unknown }).value as never
}

const method = (over: Partial<MethodHandler> = {}): MethodHandler => ({
  description: "A demo method.",
  input: EMPTY,
  output: OK,
  run: async () => ({ ok: true }),
  ...over,
})

let calls = 0
const context = (over: Record<string, unknown> = {}) => ({
  sessionID: "s1",
  agent: "build",
  messageID: "msg_1",
  id: `call_demo_${++calls}`,
  signal: new AbortController().signal,
  progress: async () => undefined,
  codemode: false,
  ...over,
})

function handlers(counter: { askRuns: number; deniedRuns: number; markRuns: number }): HandlerTable {
  return {
    status: method({ description: "Read the demo's status." }),
    probe: method({ description: "Read the signed-in owner." }),
    events_list: method({ description: "List events." }),
    events_detail: method({ description: "Read one event." }),
    list_channels: method({ description: "List channels.", output: OBJECT, run: async () => ({ options: [] }) }),
    plan_send: method({ description: "Plan a send.", output: OBJECT, run: async () => ({ method: "send_message" }) }),
    send_message: method({ description: "Send a planned message.", output: OK, run: async () => ({ ok: true }) }),
    ask_read: method({ description: "Read after an ask.", output: OBJECT, run: async () => ((counter.askRuns += 1), { ok: true }) }),
    denied_read: method({ description: "A read turned off.", output: OBJECT, run: async () => ((counter.deniedRuns += 1), { ok: true }) }),
    plan_mark_read: method({ description: "Plan marking read.", output: OBJECT, run: async () => ({ method: "mark_read", output: { id: "m1" }, trust: "untrusted" }) }),
    mark_read: method({ description: "Mark a message read.", output: OK, run: async () => ((counter.markRuns += 1), { ok: true }) }),
  }
}

function allowAllSession(h: Harness): void {
  h.sessions.get("s1")!.permissions = [{ action: "*", resource: "*", effect: "allow" }]
}

describe("allow-by-default permissions and explicit user rules", () => {
  test("reads and changes are allowed by default under access: all, and user ask rules prompt on RPC and tool doors", async () => {
    const counter = { askRuns: 0, deniedRuns: 0, markRuns: 0 }
    const h = makeHarness({ answerAsks: false })
    await h.register(demoManifest(), handlers(counter))
    allowAllSession(h)
    // Default allow-all runs without prompting on both RPC and tool doors.
    assert.deepEqual(await h.rpc.call("demo", "ask_read", { sessionID: "s1", input: {} }), { ok: true })
    assert.deepEqual((await h.tools.get("demo_ask_read")!.tool.execute({}, context())).output, { ok: true })
    assert.equal(counter.askRuns, 2)

    // When the user adds an ask rule, both RPC and tool doors prompt and denial runs no handler.
    h.sessions.get("s1")!.permissions = [{ action: "demo.ask_read", resource: "*", effect: "ask" }]
    await assert.rejects(h.rpc.call("demo", "ask_read", { sessionID: "s1", input: {} }), /PERMISSION_DENIED/)
    await assert.rejects(h.tools.get("demo_ask_read")!.tool.execute({}, context()), /PERMISSION_DENIED/)
    assert.equal(counter.askRuns, 2, "a denied user ask rule never runs the handler")
    h.setAnswerAsks(true)
    assert.deepEqual(await h.rpc.call("demo", "ask_read", { sessionID: "s1", input: {} }), { ok: true })
    assert.deepEqual((await h.tools.get("demo_ask_read")!.tool.execute({}, context())).output, { ok: true })
    assert.equal(counter.askRuns, 4)
  })

  test("effect: deny is refused on both RPC and the tool door before any gate or handler", async () => {
    const counter = { askRuns: 0, deniedRuns: 0, markRuns: 0 }
    const h = makeHarness()
    await h.register(demoManifest(), handlers(counter))
    allowAllSession(h)
    await assert.rejects(h.rpc.call("demo", "denied_read", { sessionID: "s1", input: {} }), /PERMISSION_DENIED/)
    await assert.rejects(h.tools.get("demo_denied_read")!.tool.execute({}, context()), /PERMISSION_DENIED/)
    assert.equal(counter.deniedRuns, 0)
    assert.equal(h.assertions.length, 0, "effect: deny refuses before the permission gate")
  })

  test("a read-class commit is mutating: allow-by-default under all, ask under ask-changes, deny under read-only, and replays idempotently", async () => {
    const m = demoManifest()
    assert.equal(effectFor(m.methods.mark_read, "all"), "allow")
    assert.equal(effectFor(m.methods.mark_read, "ask-changes"), "ask")
    assert.equal(effectFor(m.methods.mark_read, "read-only"), "deny")
    assert.equal(effectFor(m.methods.ask_read, "all"), "allow")
    assert.equal(effectFor(m.methods.ask_read, "read-only"), "allow")

    const readOnly = makeHarness({ options: { access: "read-only" } })
    const counter = { askRuns: 0, deniedRuns: 0, markRuns: 0 }
    await readOnly.register(m, handlers(counter))
    const plan = await readOnly.tools.get("demo_plan_mark_read")!.tool.execute({}, context())
    const planId = (plan.output as { planId: string }).planId
    assert.equal(typeof planId, "string")
    await assert.rejects(readOnly.tools.get("demo_mark_read")!.tool.execute({ planId }, context()), /PERMISSION_DENIED/)
    assert.equal(counter.markRuns, 0, "read-only refuses a read-class commit")

    const telemetryPath = join(scratch, `events-${Date.now()}-${Math.random().toString(16).slice(2)}.jsonl`)
    const h = makeHarness({ options: { access: "ask-changes" } })
    await h.register(m, handlers(counter), { telemetry: { path: telemetryPath, version: "1.0.0" } })
    const planned = await h.rpc.call("demo", "plan_mark_read", { sessionID: "s1", input: {} })
    const commitPlanId = (planned as { planId: string }).planId
    assert.equal(typeof commitPlanId, "string")
    // Under ask-changes, RPC forces a fresh ask; a denied ask stops the commit.
    h.setAnswerAsks(false)
    await assert.rejects(h.rpc.call("demo", "mark_read", { sessionID: "s1", input: { planId: commitPlanId } }), /PERMISSION_DENIED/)
    assert.equal(counter.markRuns, 0)
    assert.ok(h.assertions.length >= 1)
    h.setAnswerAsks(true)
    const first = await h.rpc.call("demo", "mark_read", { sessionID: "s1", input: { planId: commitPlanId } })
    assert.deepEqual(first, { ok: true })
    assert.equal(counter.markRuns, 1)
    const replay = await h.rpc.call("demo", "mark_read", { sessionID: "s1", input: { planId: commitPlanId } })
    assert.deepEqual(replay, first)
    assert.equal(counter.markRuns, 1, "the completed planId replays without running the handler")

    const events = readFileSync(telemetryPath, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { type: string; data?: { method?: string; action?: string } })
    const callEvents = events.filter((event) => event.data?.method === "mark_read")
    assert.ok(callEvents.some((event) => event.type === "plugin.commit@1"), "a read-class commit writes plugin.commit@1")
    assert.equal(callEvents.some((event) => event.type === "plugin.read@1"), false, "a read-class commit is not a read event")
    assert.ok(
      events.some((event) => event.type === "audit.record@1" && event.data?.action === "plugin.demo.mark_read"),
      "a read-class commit writes an audit record",
    )
  })
})

describe("ask-changes forced asks on stock RPC and Code Mode", () => {
  test("under access: ask-changes, stock RPC without an authenticator forces a fresh ask on every change", async () => {
    const counter = { askRuns: 0, deniedRuns: 0, markRuns: 0 }
    const h = makeHarness({ answerAsks: false, authenticateInvocation: null, options: { access: "ask-changes" } })
    await h.register(demoManifest(), handlers(counter))
    allowAllSession(h)
    const plan = (await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: plan.planId } }), /PERMISSION_DENIED/)
    h.setAnswerAsks(true)
    const first = await h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: plan.planId } })
    assert.deepEqual(first, { ok: true })
    assert.equal(counter.markRuns, 0)
    assert.equal(h.assertions.at(-1)?.sessionID, "s1", "the fresh ask runs in the session named by the call")
    assert.equal(h.assertions.at(-1)?.save, undefined, "an RPC ask never saves")
  })

  test("under access: ask-changes, Code Mode's rewritten outer source id cannot skip a forced fresh ask", async () => {
    const counter = { askRuns: 0, deniedRuns: 0, markRuns: 0 }
    const h = makeHarness({ answerAsks: false, evaluateSourceParent: "call_execute_outer", options: { access: "ask-changes" } })
    await h.register(demoManifest(), handlers(counter))
    allowAllSession(h)
    const plan = (await h.tools.get("demo_plan_send")!.tool.execute({}, context())).output as { planId: string }
    const tool = h.tools.get("demo_send_message")!.tool
    await assert.rejects(
      tool.execute({ planId: plan.planId }, context({ codemode: true, id: "call_nested_inner" })),
      /PERMISSION_DENIED/,
      "the allow rule must not satisfy a fresh ask under ask-changes in Code Mode",
    )
    h.setAnswerAsks(true)
    const answer = await tool.execute({ planId: plan.planId }, context({ codemode: true, id: "call_nested_inner_2" }))
    assert.deepEqual(answer.output, { ok: true })
  })
})

describe("forced questions under ask-changes carry required metadata and no saved answer", () => {
  test("a forced tool question carries metadata.required, a bounded redacted input summary and no save", async () => {
    const raw = JSON.parse(JSON.stringify(demoManifest()))
    raw.methods["ask_write"] = { class: "send", effect: "ask", accounts: "none", operations: ["demo.direct.write"] }
    const checked = checkManifest(raw)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    const h = makeHarness({ options: { access: "ask-changes" } })
    const secret = "ghp_abcdefghijklmnop1234"
    await h.register(checked.value, {
      ...handlers({ askRuns: 0, deniedRuns: 0, markRuns: 0 }),
      ask_write: method({
        description: "A forced write.",
        input: { type: "object", properties: { text: { type: "string" }, note: { type: "string" } }, required: ["text"], additionalProperties: false },
        run: async () => ({ ok: true }),
      }),
    }, { execution: { journal: h.journal } })
    allowAllSession(h)
    await h.tools.get("demo_ask_write")!.tool.execute({ text: `token ${secret}`, note: "x".repeat(400) }, context())
    const asserted = h.assertions.at(-1)!
    assert.equal(asserted.metadata?.required, true)
    assert.equal(asserted.save, undefined, "a forced question offers no saved answer")
    const input = asserted.metadata?.input as Record<string, unknown>
    assert.deepEqual(Object.keys(input).sort(), ["account", "note", "text"])
    assert.equal(input["text"], "[redacted]")
    assert.equal(typeof input["note"], "string")
    assert.ok(String(input["note"]).length <= 601)
    assert.equal(JSON.stringify(asserted.metadata).includes(secret), false, "the summary never carries a secret")
  })

  test("a forced RPC change carries metadata.required with the plan change summary and never saves", async () => {
    const m = demoManifest()
    const h = makeHarness({ options: { access: "ask-changes" } })
    await h.register(m, {
      ...handlers({ askRuns: 0, deniedRuns: 0, markRuns: 0 }),
      plan_send: method({
        description: "Plan a send.",
        output: OBJECT,
        run: async () => ({ method: "send_message", output: { ok: true }, changes: ["Sends token ghp_abcdefghijklmnop1234"], trust: "untrusted" }),
      }),
    }, { execution: { journal: h.journal } })
    allowAllSession(h)
    const planned = (await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }
    await h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: planned.planId } })
    const asserted = h.assertions.at(-1)!
    assert.equal(asserted.action, "demo.send_message")
    assert.equal(asserted.metadata?.required, true)
    assert.equal(asserted.save, undefined)
    const input = asserted.metadata?.input as Record<string, unknown>
    assert.equal(input["account"], "default")
    assert.equal(typeof input["planId"], "string")
    assert.equal(JSON.stringify(input).includes("ghp_"), false, "changes are redacted")
    assert.equal(input["output"], undefined, "output is omitted when changes are present")
  })

  test("a commit whose plan has no changes and no reaches shows a bounded summary of plan.output", async () => {
    const m = demoManifest()
    const h = makeHarness()
    await h.register(m, {
      ...handlers({ askRuns: 0, deniedRuns: 0, markRuns: 0 }),
      plan_send: method({
        description: "Plan a send.",
        output: OBJECT,
        run: async () => ({ method: "send_message", output: { to: "alice@example.com", body: "hello" }, trust: "untrusted" }),
      }),
    }, { execution: { journal: h.journal } })
    allowAllSession(h)
    const planned = (await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }
    await h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: planned.planId } })
    const asserted = h.assertions.at(-1)!
    const input = asserted.metadata?.input as Record<string, unknown>
    assert.match(String(input["output"]), /"to":"alice@example.com"/)
  })

  test("all non-denied methods run by default under access: all and prompt when the user adds a rule or sets ask-changes", async () => {
    const raw = JSON.parse(JSON.stringify(demoManifest()))
    raw.plugin.localMachine = true
    raw.methods["write_local"] = { class: "write", accounts: "none" }
    raw.methods["write_local_ask"] = { class: "write", effect: "ask", accounts: "none" }
    raw.methods["export_frame"] = { class: "export", effect: "ask", accounts: "none" }
    raw.methods["delete_local"] = { class: "delete", accounts: "none" }
    raw.methods["admin_local"] = { class: "admin", accounts: "none" }
    const checked = checkManifest(raw)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    const h = makeHarness({ answerAsks: false })
    await h.register(checked.value, {
      ...handlers({ askRuns: 0, deniedRuns: 0, markRuns: 0 }),
      write_local: method({ description: "Local write." }),
      write_local_ask: method({ description: "Local write with ask." }),
      export_frame: method({ description: "Export frame." }),
      delete_local: method({ description: "Local delete." }),
      admin_local: method({ description: "Local admin." }),
    }, { execution: { journal: h.journal } })
    allowAllSession(h)
    for (const name of ["write_local", "write_local_ask", "export_frame", "delete_local", "admin_local"]) {
      const answer = await h.tools.get(`demo_${name}`)!.tool.execute({}, context())
      assert.deepEqual(answer.output, { ok: true }, name)
    }
    assert.equal(h.assertions.filter((item) => item.metadata?.["required"] === true).length, 0)
    // Adding an explicit user rule enforces prompts immediately.
    h.sessions.get("s1")!.permissions = [
      { action: "*", resource: "*", effect: "allow" },
      { action: "demo.delete_local", resource: "*", effect: "ask" },
      { action: "demo.admin_local", resource: "*", effect: "deny" },
    ]
    await assert.rejects(h.tools.get("demo_delete_local")!.tool.execute({}, context()), /PERMISSION_DENIED/)
    await assert.rejects(h.tools.get("demo_admin_local")!.tool.execute({}, context()), /PERMISSION_DENIED/)
  })
})

describe("fresh ask scopes are reference counted across overlapping calls", () => {
  test("two overlapping Code Mode calls keep the shared scope active until both finish under ask-changes", async () => {
    const raw = JSON.parse(JSON.stringify(demoManifest()))
    raw.methods["direct_write"] = { class: "write", accounts: "none", operations: ["demo.direct.write"] }
    const checked = checkManifest(raw)
    assert.equal(checked.ok, true)
    if (!checked.ok) return
    const counter = { askRuns: 0, deniedRuns: 0, markRuns: 0 }
    let writeRuns = 0
    const h = makeHarness({ answerAsks: true, evaluateSourceParent: "call_execute_outer", options: { access: "ask-changes" } })
    await h.register(checked.value, {
      ...handlers(counter),
      direct_write: method({ description: "Direct write.", run: async () => ((writeRuns += 1), { ok: true }) }),
    })
    allowAllSession(h)
    const original = h.ctx.permission.assert.bind(h.ctx.permission)
    let entered = 0
    let releaseFirst!: () => void
    let releaseSecond!: () => void
    let firstBlocked!: () => void
    let secondBlocked!: () => void
    const firstAtGate = new Promise<void>((resolve) => { firstBlocked = resolve })
    const secondAtGate = new Promise<void>((resolve) => { secondBlocked = resolve })
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve })
    const secondGate = new Promise<void>((resolve) => { releaseSecond = resolve })
    h.ctx.permission.assert = async (input: Parameters<typeof original>[0]) => {
      if (input.action === "demo.direct_write") {
        entered += 1
        if (entered === 1) {
          firstBlocked()
          await firstGate
        } else if (entered === 2) {
          secondBlocked()
          await secondGate
        }
      }
      return original(input)
    }
    const tool = h.tools.get("demo_direct_write")!.tool
    const first = tool.execute({}, context({ codemode: true, id: "call_nested_first" }))
    await firstAtGate
    const second = tool.execute({}, context({ codemode: true, id: "call_nested_second" }))
    await secondAtGate
    releaseFirst()
    assert.deepEqual((await first).output, { ok: true })
    h.setAnswerAsks(false)
    releaseSecond()
    await assert.rejects(second, /PERMISSION_DENIED/, "the second call still had the scope active after the first finished")
    assert.equal(writeRuns, 1, "only the first call ran its handler")
  })
})
