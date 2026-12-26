import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, test } from "node:test"
import { signGrant } from "../src/grant.ts"
import type { HostPrincipal } from "../src/credentials.ts"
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
    probe: { class: "read", accounts: "optional" },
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
    probe: handler(),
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
    await h.register( demo(), handlers(), {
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

  test("derives actor, on_behalf_of, agent, project, grants and cost payer strictly from each HostPrincipal shape (#215)", async () => {
    const cases: readonly { readonly name: string; readonly principal: HostPrincipal; readonly payer: string | null; readonly agent: string | null }[] = [
      {
        name: "person",
        principal: { actor: { kind: "person", id: "acc_person_1" } },
        payer: "acc_person_1",
        agent: null,
      },
      {
        name: "personal agent for owner",
        principal: {
          actor: { kind: "agent", id: "agt_personal_1" },
          onBehalfOf: { kind: "person", id: "acc_owner_1" },
          owner: { kind: "account", id: "acc_owner_1" },
          project: "prj_personal_1",
          projectRole: "edit",
          grantId: "grn_personal_1",
          grantRev: 3,
          claimsVersion: 2,
          turn: "turn_1",
          ask: "ask_1",
        },
        payer: "acc_owner_1",
        agent: "agt_personal_1",
      },
      {
        name: "org shared agent for asker with multiple grants",
        principal: {
          actor: { kind: "agent", id: "agt_shared_1" },
          agent: { kind: "agent", id: "agt_shared_1" },
          onBehalfOf: { kind: "person", id: "acc_asker_2" },
          owner: { kind: "org", id: "org_team_1" },
          project: "prj_team_9",
          projectRole: "manage",
          grants: [
            { grantId: "grn_a", grantRev: 1 },
            { grantId: "grn_b", grantRev: 4 },
          ],
          claimsVersion: 2,
          session: "ses_host_9",
          turn: "turn_9",
        },
        payer: "acc_asker_2",
        agent: "agt_shared_1",
      },
      {
        name: "agent-initiated unattended",
        principal: {
          actor: { kind: "agent", id: "agt_personal_1" },
          onBehalfOf: null,
          owner: { kind: "account", id: "acc_owner_1" },
          grants: [{ grantId: "grn_routine", grantRev: 2 }],
          claimsVersion: 2,
        },
        payer: "acc_owner_1",
        agent: "agt_personal_1",
      },
    ]
    for (const entry of cases) {
      const h = makeHarness({ principal: entry.principal })
      const path = logPath()
      await h.register( demo(), handlers(), { telemetry: { path, version: "1.2.3" } })
      await h.tools.get("demo_events_list")!.tool.execute({}, context({ sessionID: "s1" }))
      const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context({ sessionID: "s1" }))
      const planId = (plan.output as { planId: string }).planId
      await h.tools.get("demo_send_message")!.tool.execute({ planId }, context({ sessionID: "s1" }))

      const events = eventsOf(path)
      const read = events.find((event) => event.type === "plugin.read@1")!
      const cost = events.find((event) => event.type === "cost.line@2")!.data as unknown as CostLine
      const audit = events.find((event) => event.type === "audit.record@1")!.data as unknown as AuditRecord
      const expectedAgent = entry.agent
      const expectedObo = entry.principal.onBehalfOf !== null && entry.principal.onBehalfOf !== undefined ? entry.principal.onBehalfOf : null
      const expectedProject = entry.principal.project ?? null
      const expectedRole = entry.principal.projectRole ?? null

      assert.equal(audit.actor.kind, entry.principal.actor.kind, entry.name)
      assert.equal(audit.actor.id, entry.principal.actor.id, entry.name)
      assert.deepEqual(audit.on_behalf_of ?? null, expectedObo, entry.name)
      assert.equal(audit.agent_id ?? null, expectedAgent, entry.name)
      assert.equal(audit.project_id ?? null, expectedProject, entry.name)
      assert.equal(audit.project_role ?? null, expectedRole, entry.name)
      assert.equal(audit.session_id ?? null, entry.principal.session ?? "s1", entry.name)
      assert.equal(audit.turn_id ?? null, entry.principal.turn ?? null, entry.name)
      assert.equal(audit.ask_id ?? null, entry.principal.ask ?? null, entry.name)
      assert.equal(audit.claims_version ?? null, entry.principal.claimsVersion ?? null, entry.name)
      const expectedGrants =
        entry.principal.grants !== undefined && entry.principal.grants !== null
          ? entry.principal.grants.map((grant) => ({ grant_id: grant.grantId, grant_rev: grant.grantRev }))
          : entry.principal.grantId !== undefined
            ? [{ grant_id: entry.principal.grantId, grant_rev: entry.principal.grantRev }]
            : null
      assert.deepEqual(audit.grants ?? null, expectedGrants, entry.name)

      assert.equal(cost.payer, entry.payer, entry.name)
      assert.equal(cost.agent, expectedAgent ?? "build", entry.name)
      assert.equal(cost.session, entry.principal.session ?? "s1", entry.name)
      assert.equal(cost.org ?? null, entry.principal.org ?? (entry.principal.owner?.kind === "org" ? entry.principal.owner.id : null), entry.name)

      assert.equal(read.data["agent_id"] ?? null, expectedAgent, entry.name)
      assert.equal(read.data["project_id"] ?? null, expectedProject, entry.name)
      assert.equal(read.data["project_role"] ?? null, expectedRole, entry.name)
      assert.equal(read.subjects?.["acct"], entry.payer ?? undefined, entry.name)
      assert.equal(read.subjects?.["turn"], entry.principal.turn ?? undefined, entry.name)
      const serialised = readFileSync(path, "utf8")
      assert.equal(serialised.includes("prj_unrelated"), false, entry.name)
    }
  })

  test("refuses malformed or mismatched host principal fields and all plugin settable claim/grant fields (#215)", async () => {
    const malformed: readonly unknown[] = [
      { actor: { kind: "person", id: "acc_1" }, onBehalfOf: { kind: "person", id: "acc_other" } },
      { actor: { kind: "agent", id: "agt_1" }, agent: { kind: "agent", id: "agt_2" } },
      { actor: { kind: "agent", id: "agt_1" }, project: "prj_1" },
      { actor: { kind: "agent", id: "agt_1" }, projectRole: "edit" },
      { actor: { kind: "agent", id: "agt_1" }, project: "prj_1", projectRole: "superuser" },
      { actor: { kind: "agent", id: "agt_1" }, grantId: "grn_1" },
      { actor: { kind: "agent", id: "agt_1" }, grants: [{ grantId: "grn_1", grantRev: 1 }], grantId: "grn_2", grantRev: 2 },
      { actor: { kind: "agent", id: "agt_1" }, owner: { kind: "team", id: "tm_1" } },
    ]
    for (const principal of malformed) {
      const h = makeHarness({ principal: principal as HostPrincipal })
      const path = logPath()
      await h.register( demo(), handlers(), { telemetry: { path, version: "1.2.3" } })
      await assert.rejects(
        h.tools.get("demo_events_list")!.tool.execute({}, context({ sessionID: "s1" })),
        (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error)
          return message.startsWith("OPTIONS_INVALID:") && message.includes("host-asserted principal is malformed")
        },
      )
    }

    const h = makeHarness()
    const path = logPath()
    const spoofKeys: readonly [string, unknown][] = [
      ["payer", "acct_spoof"],
      ["actor", { kind: "person", id: "acc_spoof" }],
      ["on_behalf_of", "acc_spoof"],
      ["onBehalfOf", { kind: "person", id: "acc_spoof" }],
      ["principal", { actor: { kind: "person", id: "acc_spoof" } }],
      ["agent", { kind: "agent", id: "agt_spoof" }],
      ["agt", "agt_spoof"],
      ["owner", { kind: "account", id: "acc_spoof" }],
      ["project", "prj_spoof"],
      ["project_role", "owner"],
      ["projectRole", "owner"],
      ["role", "owner"],
      ["grant_id", "grn_spoof"],
      ["grantId", "grn_spoof"],
      ["grant_rev", 1],
      ["grantRev", 1],
      ["grants", [{ grantId: "grn_spoof", grantRev: 1 }]],
      ["claimsVersion", 2],
      ["claims_version", 2],
      ["session", "ses_spoof"],
      ["turn", "turn_spoof"],
      ["ask", "ask_spoof"],
    ]
    for (const [key, value] of spoofKeys) {
      await assert.rejects(
        h.register( demo(), handlers(), { [key]: value, telemetry: { path } } as never),
        /OPTIONS_INVALID: .*cannot assert /,
      )
      await assert.rejects(
        h.register( demo(), handlers(), { telemetry: { path, [key]: value } } as never),
        /OPTIONS_INVALID: .*cannot assert telemetry\./,
      )
    }
  })

  test("attribution on_behalf_of passes for person-initiated agent-for-person, passes direct person, and fails closed for agent-initiated (#215)", async () => {
    const attributed = manifest((m: any) => {
      m.accounts.attribution = { kind: "on_behalf_of" }
    })
    const handlersFor = (): HandlerTable => ({
      status: handler({ run: async () => ({ ok: true }) }),
      probe: handler({ run: async () => ({ ok: true }) }),
      events_list: handler({ run: async () => ({ ok: true }) }),
      events_detail: handler({ run: async () => ({ ok: true }) }),
      list_channels: handler({ run: async () => ({ ok: true }) }),
      plan_send: handler({ run: async () => ({ method: "send_message" }) }),
      send_message: handler({ run: async () => ({ sent: true }) }),
    })
    const send = async (principal: HostPrincipal | undefined) => {
      const h = makeHarness({ ...(principal === undefined ? {} : { principal }), options: { access: "all" } })
      await h.register( attributed, handlersFor(), { telemetry: { path: logPath(), version: "1.2.3" } })
      const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context({ sessionID: "s1" }))
      const planId = (plan.output as { planId: string }).planId
      return h.tools.get("demo_send_message")!.tool.execute({ planId }, context({ sessionID: "s1" }))
    }
    assert.deepEqual((await send({ actor: { kind: "agent", id: "agt_1" }, onBehalfOf: { kind: "person", id: "acc_asker" } })).output, { sent: true })
    assert.deepEqual((await send({ actor: { kind: "person", id: "acc_direct" } })).output, { sent: true })
    await assert.rejects(send({ actor: { kind: "agent", id: "agt_1" }, onBehalfOf: null }), /NEEDS_SIGN_IN: .*on_behalf_of/)
    await assert.rejects(send(undefined), /NEEDS_SIGN_IN: .*on_behalf_of/)
  })

  test("continues host traceparent and tracestate onto MethodCall and all emitted events", async () => {
    const h = makeHarness()
    const path = logPath()
    const hostTraceId = "4bf92f3577b34da6a3ce929d0e0e4736"
    const hostTraceparent = `00-${hostTraceId}-00f067aa0ba902b7-01`
    const hostTracestate = "vendor=abc"
    let seenTraceparent = ""
    let seenTracestate: string | undefined

    await h.register(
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
    await h.register( demo(), handlers(), { telemetry: { path } })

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
    await h.register(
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
    await hStrict.register( demo(), handlers(), { telemetry: { path, failClosed: "all" } })
    await assert.rejects(hStrict.tools.get("demo_status")!.tool.execute({}, context()), /UNAVAILABLE: .*telemetry spool cannot be written/)

    // Read-only spool file made unwritable mid-run refuses acts cleanly too
    const roDir = mkdtempSync(join(temp, "ro-spool-"))
    const roPath = join(roDir, "events.jsonl")
    const hMid = makeHarness()
    let roCalled = false
    await hMid.register(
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
    await granted.register( own, handlers(), {
      telemetry: { path: grantedPath },
      grant: {
        keys: { keys: { host_test: publicKey } },
        audience: "@we-the-rebel-alliance/demo-plugin",
        store: { consume: async () => true },
        now: () => now,
      },
    })
    const plan = (await granted.rpc.call("demo", "plan_send", { sessionID: "s1", input: {}, consumer: "consumer:demo" })) as { planId: string }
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
      await h.register( demo(), handlers())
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
    await h.register(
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
      h.register( demo(), handlers(), { telemetry: { path, payer: "acct_spoofed" } } as never),
      /OPTIONS_INVALID: .*cannot assert telemetry\.payer/,
    )
    await assert.rejects(
      h.register( demo(), handlers(), { principal: { actor: { kind: "person", id: "spoof" } } } as never),
      /OPTIONS_INVALID: .*cannot assert principal/,
    )
    await h.register(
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
    await h.register(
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

  test("enriches plugin.refused@1 with problem_path and records only a count of undeclared keys, never their names (#206)", async () => {
    const h = makeHarness()
    const path = logPath()
    const own = demo()
    own.methods["query"] = { class: "read", accounts: "none" }
    await h.register(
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
    const secretKey = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"
    await assert.rejects(
      h.tools.get("demo_query")!.tool.execute({ filter: { [canary]: { decoy: 123 } }, [secretKey]: 1 }, context()),
      /INPUT_INVALID/,
    )

    const refused = eventsOf(path).filter((e) => e.type === "plugin.refused@1").at(-1)!
    assert.ok(refused)
    assert.equal(refused.data["problem_code"], "invalid_type")
    assert.equal(refused.data["problem_path"], "/filter")
    assert.equal(typeof refused.data["problem_count"], "number")
    assert.ok(Number(refused.data["problem_count"]) >= 2)
    assert.equal(String(refused.data["problem_path"]).includes(canary), false, "undeclared canary key must never reach metadata problem_path")
    assert.equal(Object.hasOwn(refused.data, "unknown_keys"), false)
    assert.equal(refused.data["unknown_key_count"], 2)
    const spoolText = readFileSync(path, "utf8")
    assert.equal(spoolText.includes(canary), false, "undeclared key names are never stored as typed")
    assert.equal(spoolText.includes(secretKey), false, "secret-shaped undeclared key names are never stored")
  })

  test("appends report_friction nudge only after second consecutive INPUT_INVALID when the host exposes the tool (#207)", async () => {
    const h = makeHarness({ hostTools: ["report_friction"] })
    const path = logPath()
    const own = demo()
    own.methods["send_direct"] = { class: "send", accounts: "none", effect: "deny" }
    await h.register(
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

  test("uses generic friction wording when the host lacks report_friction or exposes no tool list (#207)", async () => {
    for (const hostTools of [undefined, ["demo_status"]] as const) {
      const h = makeHarness(hostTools === undefined ? {} : { hostTools })
      const path = logPath()
      await h.register( demo(), handlers(), { telemetry: { path, version: "1.2.3" } })
      await assert.rejects(
        h.tools.get("demo_events_list")!.tool.execute({ cursor: 1 }, context({ sessionID: "s1" })),
        (err: unknown) => err instanceof Error && err.message.startsWith("INPUT_INVALID:") && !err.message.includes("report_friction"),
      )
      await assert.rejects(
        h.tools.get("demo_events_list")!.tool.execute({ cursor: 2 }, context({ sessionID: "s1" })),
        (err: unknown) =>
          err instanceof Error &&
          err.message.startsWith("INPUT_INVALID:") &&
          err.message.endsWith("If the schema or docs are unclear, report the friction to the plugin's maintainers.") &&
          !err.message.includes("report_friction"),
      )
    }
  })

  test("intent: true adds optional intent stripped from handler input and captured as content-class telemetry", async () => {
    const h = makeHarness()
    const path = logPath()
    const own = demo()
    own.methods["raw_query"] = { class: "read", accounts: "none", intent: true }
    let seenInput: Record<string, unknown> | undefined
    await h.register(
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

describe("unhosted audit records stay unverified (decision 0091)", () => {
  test("without a host or host-asserted principal, audit records and call events claim no verified issuer, person, project or grant", async () => {
    const h = makeHarness({ hostExecution: null, authenticateInvocation: null })
    const path = logPath()
    await h.register(demo(), handlers(), {
      telemetry: { path, version: "1.0.0" },
      execution: { journal: h.journal },
    })
    const planned = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const planId = (planned.output as { planId: string }).planId
    await h.tools.get("demo_send_message")!.tool.execute({ planId }, context())
    const events = eventsOf(path)
    const audit = events.find((event) => event.type === "audit.record@1")!.data as unknown as AuditRecord
    assert.equal(audit.actor.kind, "agent", "the fallback actor is the runtime agent, never a verified person")
    assert.notEqual(audit.actor.kind, "person")
    assert.equal(audit.on_behalf_of, null)
    assert.equal(audit.agent_id, null)
    assert.equal(audit.project_id, null)
    assert.equal(audit.project_role, null)
    assert.equal(audit.grants, null)
    assert.equal(audit.claims_version, null)
    assert.equal(Object.hasOwn(audit as object, "issuer"), false)
    for (const event of events) {
      assert.equal(Object.hasOwn(event.data as object, "issuer"), false)
      if (event.type === "audit.record@1") continue
      const fields = event.data as Record<string, unknown>
      for (const key of ["issuer", "issuer_verified", "principal", "person", "project_id", "project_role", "grants"]) {
        assert.equal(Object.hasOwn(fields, key), false, `${event.type} must not claim ${key} without a host`)
      }
    }
    assert.equal(JSON.stringify(events).includes('"verified":true'), false)
  })
})
