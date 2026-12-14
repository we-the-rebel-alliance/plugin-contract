import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, test } from "node:test"
import { signGrant } from "../src/grant.ts"
import { manifestHash } from "../src/manifest.ts"
import { register, type HandlerTable, type MethodHandler } from "../src/register.ts"
import { defaultEventLogPath } from "../src/register/telemetry.ts"
import {
  COST_LINE_FIELDS,
  createEventLog,
  GENESIS_PREV_HASH,
  isTraceparent,
  traceIdOf,
  validateCostLine,
  validateEvent,
  verifyAuditChain,
  type AuditRecord,
  type CostLine,
  type TelemetryEvent,
} from "../src/telemetry.ts"
import { manifest } from "./support/manifest.ts"
import { makeHarness } from "./support/register-context.ts"

const temp = mkdtempSync(join(tmpdir(), "plugin-contract-register-telemetry-"))
after(() => rmSync(temp, { recursive: true, force: true }))

const OBJECT = { type: "object", additionalProperties: true } as const
const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const

const demo = (): any => {
  const value = manifest()
  value.methods = {
    status: { class: "read", accounts: "none" },
    events_list: { class: "read", accounts: "optional" },
    plan_send: { class: "read", accounts: "optional", plans: true },
    send_message: { class: "send", accounts: "optional", commits: "plan_send", operations: ["demo.messages.create"] },
    fail: { class: "read", accounts: "none" },
  }
  value.sources = []
  value.actions = []
  value.events = {}
  return value
}

const handler = (over: Partial<MethodHandler> = {}): MethodHandler => ({
  description: "A method.",
  input: EMPTY,
  output: OBJECT,
  run: async () => ({}),
  ...over,
})

function handlers(over: Partial<Record<string, MethodHandler>> = {}): HandlerTable {
  return {
    status: handler({ run: async () => ({ ok: true }) }),
    events_list: handler({
      input: { type: "object", properties: { cursor: { type: "string" } }, additionalProperties: false },
      run: async (_input, call) => ({ account: call.account, events: [{ external_id: "one" }, { external_id: "two" }], cost: { usd: 0.25 } }),
    }),
    plan_send: handler({ run: async () => ({ method: "send_message", output: { text: "provider secret text" } }) }),
    send_message: handler({ run: async () => ({ sent: true }) }),
    fail: handler({ run: async () => Promise.reject(new Error("INPUT_INVALID: the token ghp_abcdefghijklmnop1234 is not ours. Next step: Sign in again.")) }),
    ...over,
  }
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

let logCount = 0
const logPath = (): string => join(temp, `events-${++logCount}.jsonl`)
const eventsOf = (path: string): TelemetryEvent[] => createEventLog({ path }).read()

describe("register: decision 0053 spool events, trace propagation, audit chains, and cost lines", () => {
  test("read, plan, and commit emit <name>@1 with plain subjects, traceparent, chained audit.record@1, and 18-field cost.line@2", async () => {
    const h = makeHarness({
      principal: {
        actor: { kind: "agent", id: "build" },
        onBehalfOf: { kind: "person", id: "acct_payer_1" },
        org: "org_1",
        plan: "pro",
        app: "notes",
        host: "host_1",
      },
    })
    const path = logPath()
    await register(h.ctx, demo(), handlers(), {
      telemetry: { path, version: "1.2.3", deployment: "test" },
    })

    const input = { cursor: "ghp_abcdefghijklmnop1234" }
    const read = await h.tools.get("demo_events_list")!.tool.execute(input, context())
    assert.deepEqual(read.output, { account: "default", events: [{ external_id: "one" }, { external_id: "two" }], cost: { usd: 0.25 } })
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (plan.output as { planId: string }).planId
    assert.deepEqual((await h.tools.get("demo_send_message")!.tool.execute({ planId }, context())).output, { sent: true })

    const events = eventsOf(path)
    assert.deepEqual(
      events.map((event) => event.type),
      ["plugin.read@1", "cost.line@2", "plugin.plan@1", "plugin.commit@1", "audit.record@1"],
    )
    for (const event of events) {
      assert.equal(validateEvent(event).ok, true)
      assert.equal(isTraceparent(event.traceparent), true)
    }

    const [readEvent, costEvent, planEvent, commitEvent, auditEvent] = events as [TelemetryEvent, TelemetryEvent, TelemetryEvent, TelemetryEvent, TelemetryEvent]
    assert.equal(readEvent.source, "plugin://demo/1.2.3/test")
    assert.equal(readEvent.data["method"], "events_list")
    assert.equal(readEvent.data["method_class"], "read")
    assert.equal(readEvent.data["effect"], "none")
    assert.equal(readEvent.data["account"], "default")
    assert.equal(readEvent.data["consumer"], "build")
    assert.equal(readEvent.data["allowed_by"], "rule")
    assert.equal(readEvent.data["outcome"], "ok")
    assert.equal(readEvent.data["count"], 2)
    assert.equal(Object.hasOwn(readEvent.data, "cost_usd"), false)
    assert.deepEqual(readEvent.subjects, { agent: "build", session: "s1", acct: "acct_payer_1", org: "org_1", host: "host_1" })

    // 18-field cost.line@2 with plain payer from host context
    const costData = costEvent.data as unknown as CostLine
    assert.equal(Object.keys(costData).length, COST_LINE_FIELDS.length)
    assert.equal(validateCostLine(costData).ok, true)
    assert.equal(costData.payer, "acct_payer_1")
    assert.equal(costData.org, "org_1")
    assert.equal(costData.plan, "pro")
    assert.equal(costData.app, "notes")
    assert.equal(costData.service, "demo")
    assert.equal(costData.cost, 0.25)
    assert.equal(costData.currency, "usd")
    assert.equal(costData.agent, "build")
    assert.equal(costData.session, "s1")

    assert.equal(planEvent.data["method"], "plan_send")
    assert.equal(Object.hasOwn(planEvent.data, "count"), false)

    assert.equal(commitEvent.data["method"], "send_message")
    assert.equal(commitEvent.data["method_class"], "send")
    assert.equal(commitEvent.data["outcome"], "ok")

    const audit = auditEvent.data as unknown as AuditRecord
    assert.equal(audit.chain, "plugin:demo")
    assert.equal(audit.seq, 1)
    assert.equal(audit.prev_hash, GENESIS_PREV_HASH)
    assert.equal(audit.action, "plugin.demo.send_message")
    assert.equal(audit.outcome, "allowed")
    assert.equal(audit.reason, null)
    assert.deepEqual(audit.actor, { kind: "agent", id: "build" })
    assert.deepEqual(audit.on_behalf_of, { kind: "person", id: "acct_payer_1" })
    assert.equal(verifyAuditChain([audit]).ok, true)

    const text = readFileSync(path, "utf8")
    assert.equal(text.includes("ghp_abcdefghijklmnop1234"), false)
    assert.equal(text.includes("provider secret text"), false)
  })

  test("continues host traceparent and tracestate onto MethodCall and all emitted events", async () => {
    const h = makeHarness()
    const path = logPath()
    const hostTraceId = "4bf92f3577b34da6a3ce929d0e0e4736"
    const hostTraceparent = `00-${hostTraceId}-00f067aa0ba902b7-01`
    const hostTracestate = "vendor=abc"
    let seenTraceparent = ""
    let seenTracestate: string | undefined

    await register(
      h.ctx,
      demo(),
      handlers({
        status: handler({
          run: async (_input, call) => {
            seenTraceparent = call.traceparent
            seenTracestate = call.tracestate
            return { ok: true }
          },
        }),
      }),
      { telemetry: { path } },
    )

    await h.tools.get("demo_status")!.tool.execute({}, context({ traceparent: hostTraceparent, tracestate: hostTracestate }))
    assert.equal(isTraceparent(seenTraceparent), true)
    assert.equal(traceIdOf(seenTraceparent), hostTraceId)
    assert.notEqual(seenTraceparent, hostTraceparent)
    assert.equal(seenTracestate, hostTracestate)

    const toolEvent = eventsOf(path)[0]!
    assert.equal(toolEvent.traceparent, seenTraceparent)
    assert.equal(toolEvent.tracestate, hostTracestate)

    // RPC door also continues traceparent/tracestate from envelope
    await h.rpc.call("demo", "status", { sessionID: "s1", input: {}, traceparent: hostTraceparent, tracestate: hostTracestate })
    assert.equal(traceIdOf(seenTraceparent), hostTraceId)
    assert.equal(seenTracestate, hostTracestate)
    const rpcEvent = eventsOf(path)[1]!
    assert.equal(rpcEvent.traceparent, seenTraceparent)
    assert.equal(rpcEvent.tracestate, hostTracestate)
  })

  test("refusals write plugin.refused@1 and chained audit.record@1 across tool and RPC doors", async () => {
    const h = makeHarness()
    const path = logPath()
    await register(h.ctx, demo(), handlers(), { telemetry: { path } })

    await assert.rejects(h.tools.get("demo_events_list")!.tool.execute({ account: "missing" }, context()), /ACCOUNT_UNKNOWN/)
    await assert.rejects(h.tools.get("demo_fail")!.tool.execute({}, context()), /INPUT_INVALID: .*Next step: Sign in again\./)
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: "missing" } }))

    const events = eventsOf(path)
    assert.deepEqual(
      events.map((e) => e.type),
      ["plugin.refused@1", "audit.record@1", "plugin.refused@1", "audit.record@1", "plugin.refused@1", "audit.record@1"],
    )
    const audits = events.filter((e) => e.type === "audit.record@1").map((e) => e.data as unknown as AuditRecord)
    assert.equal(verifyAuditChain(audits).ok, true)
    assert.deepEqual(
      audits.map((a) => [a.seq, a.outcome, a.reason]),
      [
        [1, "failed", "ACCOUNT_UNKNOWN"],
        [2, "failed", "INPUT_INVALID"],
        [3, "failed", "PLAN_INVALID"],
      ],
    )
    assert.equal(readFileSync(path, "utf8").includes("ghp_abcdefghijklmnop1234"), false)
  })

  test("unwritable spool refuses acts before running handler and allows reads unless failClosed is all", async () => {
    const h = makeHarness()
    const blocked = join(temp, "not-a-directory")
    writeFileSync(blocked, "a file, not a directory")
    const path = join(blocked, "events.jsonl")
    let actCalled = false
    await register(
      h.ctx,
      demo(),
      handlers({
        send_message: handler({
          run: async () => {
            actCalled = true
            return { sent: true }
          },
        }),
      }),
      { telemetry: { path } },
    )

    // Read succeeds on unwritable spool by default
    const readResult = await h.tools.get("demo_events_list")!.tool.execute({}, context())
    assert.deepEqual(readResult.output, { account: "default", events: [{ external_id: "one" }, { external_id: "two" }], cost: { usd: 0.25 } })
    assert.equal(existsSync(path), false)

    // Act fails closed BEFORE handler runs
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (plan.output as { planId: string }).planId
    await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId }, context()), /UNAVAILABLE: .*telemetry spool cannot be written/)
    assert.equal(actCalled, false, "handler must not execute when audit spool is unwritable")

    // With failClosed: "all", reads are refused too
    const hStrict = makeHarness()
    await register(hStrict.ctx, demo(), handlers(), { telemetry: { path, failClosed: "all" } })
    await assert.rejects(hStrict.tools.get("demo_status")!.tool.execute({}, context()), /UNAVAILABLE: .*telemetry spool cannot be written/)

    // Read-only spool file made unwritable mid-run refuses acts cleanly too
    const roDir = mkdtempSync(join(temp, "ro-spool-"))
    const roPath = join(roDir, "events.jsonl")
    const hMid = makeHarness()
    let roCalled = false
    await register(
      hMid.ctx,
      demo(),
      handlers({
        send_message: handler({
          run: async () => {
            roCalled = true
            return { sent: true }
          },
        }),
      }),
      { telemetry: { path: roPath } },
    )
    const p2 = await hMid.tools.get("demo_plan_send")!.tool.execute({}, context())
    const p2Id = (p2.output as { planId: string }).planId
    chmodSync(roPath, 0o400)
    try {
      await assert.rejects(hMid.tools.get("demo_send_message")!.tool.execute({ planId: p2Id }, context()), /UNAVAILABLE: /)
      assert.equal(roCalled, false)
    } finally {
      chmodSync(roPath, 0o600)
    }
  })

  test("permission ask and host-signed grant are named in allowed_by and audited", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519")
    const now = 1_800_000_000
    const own = demo()
    const granted = makeHarness({ options: { access: "ask-changes" } })
    const grantedPath = logPath()
    await register(granted.ctx, own, handlers(), {
      telemetry: { path: grantedPath },
      grant: {
        keys: { keys: { host_test: publicKey } },
        audience: "@we-the-rebel-alliance/demo-plugin",
        store: { consume: async () => true },
        now: () => now,
      },
    })
    const plan = (await granted.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }
    const input = { planId: plan.planId }
    const token = signGrant({
      key: privateKey,
      kid: "host_test",
      audience: "@we-the-rebel-alliance/demo-plugin",
      consumer: "consumer:demo",
      capability: "demo.send_message",
      account: "default",
      act: "demo.send_message",
      manifest: manifestHash(own),
      jti: "grant_register_telemetry_1",
      iat: now,
      exp: now + 60,
      input,
      cfm: true,
    })
    assert.deepEqual(await granted.rpc.call("demo", "send_message", { sessionID: "s1", input, grant: token, consumer: "consumer:demo" }), { sent: true })
    const events = eventsOf(grantedPath)
    const grantedCommit = events.find((event) => event.type === "plugin.commit@1")!
    assert.equal(grantedCommit.data["allowed_by"], "grant")
    assert.equal(grantedCommit.data["consumer"], "consumer:demo")
    const audit = events.find((event) => event.type === "audit.record@1")!.data as unknown as AuditRecord
    assert.equal(audit.outcome, "allowed")
  })

  test("the default log is under the plugin's data directory", async () => {
    const previous = process.env["XDG_DATA_HOME"]
    process.env["XDG_DATA_HOME"] = temp
    try {
      assert.equal(defaultEventLogPath("demo"), join(temp, "opencode", "plugin-data", "demo", "events.jsonl"))
      const h = makeHarness()
      await register(h.ctx, demo(), handlers())
      await h.tools.get("demo_status")!.tool.execute({}, context())
    const events = eventsOf(defaultEventLogPath("demo"))
      assert.equal(events.length, 1)
      assert.equal(events[0]!.type, "plugin.read@1")
    } finally {
      if (previous === undefined) delete process.env["XDG_DATA_HOME"]
      else process.env["XDG_DATA_HOME"] = previous
    }
  })

  test("dry-run plans: true preview does not emit cost.line@2 and trace/requestId carriers isolate safely", async () => {
    const h = makeHarness({
      principal: { actor: { kind: "agent", id: "build" }, onBehalfOf: { kind: "person", id: "acct_1" } },
    })
    const path = logPath()
    await register(
      h.ctx,
      demo(),
      handlers({
        plan_send: handler({
          run: async () => ({ method: "send_message", output: { text: "dry-run" }, cost: { usd: 0.75 } }),
        }),
        send_message: handler({
          run: async () => ({ sent: true, cost: { usd: 0.75 } }),
        }),
      }),
      { telemetry: { path, version: "1.2.3" } },
    )

    const validTrace = "00-abcdef0123456789abcdef0123456789-1111222233334444-01"
    const plan = await h.tools.get("demo_plan_send")!.tool.execute(
      {},
      context({
        traceparent: "not-a-trace",
        tracestate: "stale=from-invalid",
        _meta: {
          traceparent: validTrace,
          tracestate: "good=1",
          requestId: "ghp_secretLookAlike1234567890abcdefghij",
        },
      }),
    )
    const planId = (plan.output as { planId: string }).planId
    await h.tools.get("demo_send_message")!.tool.execute(
      { planId },
      context({ traceparent: validTrace, headers: { "x-request-id": "ghp_secretLookAlike1234567890abcdefghij" } }),
    )

    const events = eventsOf(path)
    assert.deepEqual(
      events.map((e) => e.type),
      ["plugin.plan@1", "plugin.commit@1", "cost.line@2", "audit.record@1"],
    )
    assert.equal(traceIdOf(events[0]!.traceparent!), "abcdef0123456789abcdef0123456789")
    assert.equal(events[0]!.tracestate, "good=1")
    const audit = events[3]!.data as unknown as AuditRecord
    assert.match(audit.request_id ?? "", /^req_/)
  })

  test("refuses plugin-supplied payer, actor or on_behalf_of in register wiring and ignores handler-supplied cost payer", async () => {
    const h = makeHarness({
      principal: { actor: { kind: "agent", id: "build" }, onBehalfOf: { kind: "person", id: "acct_real_host" } },
    })
    const path = logPath()
    await assert.rejects(
      register(h.ctx, demo(), handlers(), { telemetry: { path, payer: "acct_spoofed" } } as never),
      /OPTIONS_INVALID: .*cannot assert telemetry\.payer/,
    )
    await assert.rejects(
      register(h.ctx, demo(), handlers(), { principal: { actor: { kind: "person", id: "spoof" } } } as never),
      /OPTIONS_INVALID: .*cannot assert principal/,
    )
    await register(
      h.ctx,
      demo(),
      handlers({
        events_list: handler({
          run: async (_input, call) => {
            assert.deepEqual(call.principal?.onBehalfOf, { kind: "person", id: "acct_real_host" })
            return {
              account: "default",
              events: [],
              cost: { lines: [{ payer: "acct_spoofed_by_handler", meter: "api.read", quantity: 1, cost: 0.1 }] },
            }
          },
        }),
      }),
      { telemetry: { path, version: "1.2.3" } },
    )
    await h.tools.get("demo_events_list")!.tool.execute({}, context())
    const costEvent = eventsOf(path).find((e) => e.type === "cost.line@2")
    assert.ok(costEvent)
    assert.equal((costEvent.data as { payer?: unknown }).payer, "acct_real_host")
  })

  test("idempotent replay of a completed commit does not duplicate cost.line@2 charges", async () => {
    const h = makeHarness({
      principal: { actor: { kind: "agent", id: "build" }, onBehalfOf: { kind: "person", id: "acct_real_host" } },
    })
    const path = logPath()
    await register(
      h.ctx,
      demo(),
      handlers({
        send_message: handler({
          output: { type: "object", additionalProperties: true },
          run: async () => ({ sent: true, cost: { usd: 0.42 } }),
        }),
      }),
      { telemetry: { path, version: "1.2.3" } },
    )
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (plan.output as { planId: string }).planId
    const first = await h.tools.get("demo_send_message")!.tool.execute({ planId }, context())
    const second = await h.tools.get("demo_send_message")!.tool.execute({ planId }, context())
    assert.deepEqual(second.output, first.output)
    const events = eventsOf(path)
    assert.equal(events.filter((e) => e.type === "plugin.commit@1").length, 2)
    assert.equal(events.filter((e) => e.type === "audit.record@1").length, 2)
    assert.equal(events.filter((e) => e.type === "cost.line@2").length, 1, "replaying a completed commit must not emit a duplicate cost.line@2")
  })

  test("enriches plugin.refused@1 with schema-declared problem_path and isolates undeclared canary keys into content-only unknown_keys", async () => {
    const h = makeHarness()
    const path = logPath()
    const own = demo()
    own.methods["query"] = { class: "read", accounts: "none" }
    await register(
      h.ctx,
      own,
      handlers({
        query: handler({
          input: {
            type: "object",
            properties: {
              filter: {
                type: "object",
                properties: { status: { type: "string" } },
                additionalProperties: {
                  type: "object",
                  properties: { decoy: { type: "string" } },
                },
              },
            },
            additionalProperties: false,
          },
          run: async () => ({ ok: true }),
        }),
      }),
      { telemetry: { path, version: "1.2.3" } },
    )

    const canary = "CANARY_AGENT_KEY_9911"
    await assert.rejects(
      h.tools.get("demo_query")!.tool.execute({ filter: { [canary]: { decoy: 123 } }, ghp_abcdefghijklmnopqrstuvwxyz0123456789: 1 }, context()),
      /INPUT_INVALID/,
    )

    const refused = eventsOf(path).filter((e) => e.type === "plugin.refused@1").at(-1)!
    assert.ok(refused)
    assert.equal(refused.data["problem_code"], "invalid_type")
    assert.equal(refused.data["problem_path"], "/filter")
    assert.equal(typeof refused.data["problem_count"], "number")
    assert.ok(Number(refused.data["problem_count"]) >= 2)
    assert.equal(String(refused.data["problem_path"]).includes(canary), false, "undeclared canary key must never reach metadata problem_path")
    const unknownKeys = refused.data["unknown_keys"] as string[]
    assert.ok(Array.isArray(unknownKeys))
    assert.ok(unknownKeys.includes(canary))
    assert.ok(unknownKeys.includes("redacted"))
  })

  test("appends report_friction nudge only after second consecutive INPUT_INVALID and never on PERMISSION_DENIED", async () => {
    const h = makeHarness()
    const path = logPath()
    const own = demo()
    own.methods["send_direct"] = { class: "send", accounts: "none", effect: "deny" }
    await register(
      h.ctx,
      own,
      handlers({
        send_direct: handler({ run: async () => ({ sent: true }) }),
      }),
      { telemetry: { path, version: "1.2.3" } },
    )

    // 1st INPUT_INVALID on s1 -> no nudge
    await assert.rejects(
      h.tools.get("demo_events_list")!.tool.execute({ cursor: 1 }, context({ sessionID: "s1" })),
      (err: unknown) => err instanceof Error && err.message.startsWith("INPUT_INVALID:") && !err.message.includes("report_friction"),
    )
    // 2nd consecutive INPUT_INVALID on (s1, events_list) -> includes concise report_friction nudge
    await assert.rejects(
      h.tools.get("demo_events_list")!.tool.execute({ cursor: 2 }, context({ sessionID: "s1" })),
      (err: unknown) => err instanceof Error && err.message.startsWith("INPUT_INVALID:") && err.message.includes("report_friction"),
    )
    // Separate session s2 starts fresh -> no nudge on 1st failure
    await assert.rejects(
      h.tools.get("demo_events_list")!.tool.execute({ cursor: 3 }, context({ sessionID: "s2" })),
      (err: unknown) => err instanceof Error && err.message.startsWith("INPUT_INVALID:") && !err.message.includes("report_friction"),
    )
    // Success on s1 resets consecutive counter
    await h.tools.get("demo_events_list")!.tool.execute({ cursor: "ok" }, context({ sessionID: "s1" }))
    await assert.rejects(
      h.tools.get("demo_events_list")!.tool.execute({ cursor: 4 }, context({ sessionID: "s1" })),
      (err: unknown) => err instanceof Error && err.message.startsWith("INPUT_INVALID:") && !err.message.includes("report_friction"),
    )

    // PERMISSION_DENIED never receives a friction nudge even when repeated
    for (let i = 0; i < 3; i += 1) {
      await assert.rejects(
        h.tools.get("demo_send_direct")!.tool.execute({}, context({ sessionID: "s1" })),
        (err: unknown) =>
          err instanceof Error &&
          err.message.startsWith("PERMISSION_DENIED:") &&
          !err.message.includes("report_friction") &&
          err.message.endsWith("Tell the person it was not done."),
      )
    }
  })

  test("intent: true adds optional intent stripped from handler input and captured as content-class telemetry", async () => {
    const h = makeHarness()
    const path = logPath()
    const own = demo()
    own.methods["raw_query"] = { class: "read", accounts: "none", intent: true }
    let seenInput: Record<string, unknown> | undefined
    await register(
      h.ctx,
      own,
      handlers({
        raw_query: handler({
          input: { type: "object", properties: { sql: { type: "string" } }, required: ["sql"], additionalProperties: false },
          run: async (input) => {
            seenInput = input
            return { rows: [] }
          },
        }),
      }),
      { telemetry: { path, version: "1.2.3" } },
    )

    const tool = h.tools.get("demo_raw_query")!.tool
    assert.ok((tool.input["properties"] as Record<string, unknown>)["intent"])
    await tool.execute({ sql: "SELECT 1", intent: "Verify row count" }, context())
    assert.deepEqual(seenInput, { sql: "SELECT 1" })

    const readEvent = eventsOf(path).find((e) => e.type === "plugin.read@1")!
    assert.equal(readEvent.data["intent"], "Verify row count")
  })
})
