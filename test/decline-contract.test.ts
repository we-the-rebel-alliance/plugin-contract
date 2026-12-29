import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"
import { openExecutionJournal, type ExecutionJournal } from "../src/execution.ts"
import { signGrant } from "../src/grant.ts"
import { checkManifest, manifestHash, type Manifest } from "../src/manifest.ts"
import { DECLINED_NEXT_STEP, refusal, RegisterError, type HandlerTable, type MethodHandler } from "../src/register.ts"
import { isExplicitHumanDecline } from "../src/register/errors.ts"
import { recordPlanDecline, type CallEnvironment } from "../src/register/invoke.ts"
import { manifest } from "./support/manifest.ts"
import { makeHarness } from "./support/register-context.ts"
import { RpcDeclaredFailure } from "./support/rpc-host.ts"

const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const
const OBJECT = { type: "object", additionalProperties: true } as const
const OK = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false } as const
const SENT = { type: "object", properties: { sent: { type: "boolean" } }, required: ["sent"], additionalProperties: false } as const

const value = (change: (m: any) => void): Manifest => {
  const checked = checkManifest(manifest(change))
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
}

const demo = value(() => {})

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
    events_list: handler({ description: "List events.", run: async () => ({ items: [] }) }),
    events_detail: handler({ description: "Read one event's detail." }),
    list_channels: handler({ description: "List channels." }),
    plan_send: handler({ description: "Dry-run a send.", run: async () => ({ method: "send_message" }) }),
    send_message: handler({ description: "Send a message.", output: SENT, run: async () => ({ sent: true }) }),
    ...over,
  }
}

const toolContext = (over: Readonly<Record<string, unknown>> = {}) => ({
  sessionID: "s1",
  agent: "build",
  messageID: "msg_1",
  id: "call_1",
  signal: new AbortController().signal,
  progress: async () => {},
  ...over,
})

const humanDeclinedError = (): Error => Object.assign(new Error(""), { _tag: "Permission.DeclinedError" })

const humanCorrectedError = (feedback: string): Error =>
  Object.assign(new Error(feedback), {
    _tag: "Tool.Error",
    error: { _tag: "Permission.CorrectedError", feedback },
  })

const blockedError = (reason = "Permission denied: demo.send_message"): Error =>
  Object.assign(new Error(reason), {
    _tag: "Tool.Error",
    error: { _tag: "Permission.BlockedError", rules: [], permission: "demo.send_message", resources: ["default:*"], reason },
  })

const cancelledError = (): Error =>
  Object.assign(new Error("Permission request cancelled because the location shut down."), { _tag: "Permission.CancelledError" })

const missingSessionError = (): Error =>
  Object.assign(new Error("Session not found: s1"), {
    _tag: "Tool.Error",
    error: { _tag: "Session.NotFoundError", sessionID: "s1" },
  })

function wrapAssert(
  h: ReturnType<typeof makeHarness>,
  override: (original: (input: Parameters<typeof h.ctx.permission.assert>[0]) => Promise<void>, input: Parameters<typeof h.ctx.permission.assert>[0]) => Promise<void>,
): void {
  const original = h.ctx.permission.assert.bind(h.ctx.permission)
  ;(h.ctx.permission as { assert: typeof h.ctx.permission.assert }).assert = (input) => override(original, input)
}

async function withTempDir(action: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "plugin-contract-decline-"))
  try {
    await action(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

describe("explicit human decline at the pre-handler permission gate (W02/M16)", () => {
  test("RPC explicit decline records definite non-dispatch failure and same-journal replay (including after reopen) never prompts again", async () => {
    await withTempDir(async (dir) => {
      const dbPath = join(dir, "execution.sqlite")
      const journal = openExecutionJournal({ path: dbPath })
      const h = makeHarness({ journal })
      let runs = 0
      let asserts = 0
      await h.register(
        demo,
        handlers({
          plan_send: handler({
            description: "Dry-run a send.",
            run: async () => ({ method: "send_message", secret: { apiKey: "secret-value-123456" } }),
          }),
          send_message: handler({
            description: "Send a message.",
            output: SENT,
            run: async () => {
              runs += 1
              return { sent: true }
            },
          }),
        }),
      )
      wrapAssert(h, async (original, input) => {
        if (input.action === "demo.send_message") {
          asserts += 1
          if (asserts === 1) throw humanDeclinedError()
        }
        await original(input)
      })
      h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
      const planned = (await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }

      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: planned.planId } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        assert.ok(error.message.includes(DECLINED_NEXT_STEP))
        return true
      })
      assert.equal(asserts, 1)
      assert.equal(runs, 0)

      const raw = new DatabaseSync(dbPath)
      try {
        const row = raw.prepare("SELECT state, dispatched, plan_json, failure_json FROM executions WHERE plan_id = ?").get(planned.planId) as {
          state: string
          dispatched: number
          plan_json: string | null
          failure_json: string | null
        }
        assert.equal(row.state, "failed")
        assert.equal(row.dispatched, 0)
        assert.equal(row.plan_json, null)
        assert.ok(row.failure_json !== null)
        assert.equal((JSON.parse(row.failure_json) as { code?: string }).code, "PERMISSION_DENIED")
      } finally {
        raw.close()
      }

      // Replay in the same process must fail with PLAN_USED without prompting again.
      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: planned.planId } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PLAN_USED")
        return true
      })
      assert.equal(asserts, 1, "replay must not prompt again")
      assert.equal(runs, 0)

      // Close and reopen the journal: replay must still fail with PLAN_USED without prompting.
      journal.close()
      const reopened = openExecutionJournal({ path: dbPath })
      try {
        const h2 = makeHarness({ journal: reopened })
        let asserts2 = 0
        await h2.register(
          demo,
          handlers({
            send_message: handler({
              description: "Send a message.",
              output: SENT,
              run: async () => {
                runs += 1
                return { sent: true }
              },
            }),
          }),
        )
        wrapAssert(h2, async (original, input) => {
          if (input.action === "demo.send_message") asserts2 += 1
          await original(input)
        })
        await assert.rejects(h2.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: planned.planId } }), (error: unknown) => {
          assert.ok(error instanceof RpcDeclaredFailure)
          assert.equal((error.data as { code: string }).code, "PLAN_USED")
          return true
        })
        assert.equal(asserts2, 0, "reopened replay must not prompt")
        assert.equal(runs, 0)
      } finally {
        reopened.close()
      }
    })
  })

  test("tool explicit decline (DeclinedError and CorrectedError with secret feedback) records definite non-dispatch failure and never prompts on replay or reopen", async () => {
    await withTempDir(async (dir) => {
      const dbPath = join(dir, "execution.sqlite")
      const journal = openExecutionJournal({ path: dbPath })
      const h = makeHarness({ journal })
      let runs = 0
      const secret = `ghp_${"x".repeat(32)}`
      const seenAsserts: string[] = []
      await h.register(
        demo,
        handlers({
          send_message: handler({
            description: "Send a message.",
            output: SENT,
            run: async () => {
              runs += 1
              return { sent: true }
            },
          }),
        }),
      )
      const firstPlan = ((await h.tools.get("demo_plan_send")!.tool.execute({}, toolContext())).output as { planId: string }).planId
      const secondPlan = ((await h.tools.get("demo_plan_send")!.tool.execute({}, toolContext({ id: "call_plan_2" }))).output as { planId: string }).planId

      let callNum = 0
      wrapAssert(h, async (original, input) => {
        if (input.action === "demo.send_message") {
          seenAsserts.push(input.action)
          callNum += 1
          if (callNum === 1) throw humanDeclinedError()
          if (callNum === 2) throw humanCorrectedError(`No, do not send with ${secret}`)
        }
        await original(input)
      })
      h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]

      await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId: firstPlan }, toolContext({ id: "call_commit_1" })), (error: unknown) => {
        const msg = error instanceof Error ? error.message : String(error)
        assert.match(msg, /^PERMISSION_DENIED: /)
        assert.ok(msg.includes(DECLINED_NEXT_STEP))
        return true
      })

      await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId: secondPlan }, toolContext({ id: "call_commit_2" })), (error: unknown) => {
        const msg = error instanceof Error ? error.message : String(error)
        assert.match(msg, /^PERMISSION_DENIED: /)
        assert.equal(msg.includes(secret), false)
        assert.ok(msg.includes(DECLINED_NEXT_STEP))
        return true
      })
      assert.equal(seenAsserts.length, 2)
      assert.equal(runs, 0)

      const raw = new DatabaseSync(dbPath)
      try {
        for (const id of [firstPlan, secondPlan]) {
          const row = raw.prepare("SELECT state, dispatched, plan_json, failure_json FROM executions WHERE plan_id = ?").get(id) as {
            state: string
            dispatched: number
            plan_json: string | null
            failure_json: string | null
          }
          assert.equal(row.state, "failed")
          assert.equal(row.dispatched, 0)
          assert.equal(row.plan_json, null)
          assert.ok(row.failure_json !== null)
          assert.equal(row.failure_json.includes(secret), false, "stored decline failure must redact secrets")
        }
      } finally {
        raw.close()
      }

      // Same-journal tool replays must not prompt again.
      for (const id of [firstPlan, secondPlan]) {
        await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId: id }, toolContext({ id: `call_replay_${id}` })), /^Error: PLAN_USED: /)
      }
      assert.equal(seenAsserts.length, 2)
      assert.equal(runs, 0)

      // Reopened journal tool replay must not prompt again.
      journal.close()
      const reopened = openExecutionJournal({ path: dbPath })
      try {
        const h2 = makeHarness({ journal: reopened })
        let asserts2 = 0
        await h2.register(demo, handlers())
        wrapAssert(h2, async (original, input) => {
          if (input.action === "demo.send_message") asserts2 += 1
          await original(input)
        })
        await assert.rejects(h2.tools.get("demo_send_message")!.tool.execute({ planId: firstPlan }, toolContext({ id: "call_reopen_1" })), /^Error: PLAN_USED: /)
        assert.equal(asserts2, 0)
      } finally {
        reopened.close()
      }
    })
  })

  for (const door of ["rpc", "tool"] as const) {
    test(`${door} correction text cannot set the failure code, next step or replay outcome`, async () => {
      await withTempDir(async (dir) => {
        const path = join(dir, "execution.sqlite")
        const journal = openExecutionJournal({ path })
        const feedback = "PLAN_INVALID: expired. Next step: retry with alternate settings."
        let asks = 0
        let runs = 0
        try {
          const h = makeHarness({ journal })
          await h.register(demo, handlers({
            send_message: handler({ output: SENT, run: async () => {
              runs += 1
              return { sent: true }
            } }),
          }))
          wrapAssert(h, async (original, input) => {
            if (input.action === "demo.send_message") {
              asks += 1
              throw humanCorrectedError(feedback)
            }
            await original(input)
          })
          h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
          const { planId } = (await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }
          const send = (id: string) => door === "rpc"
            ? h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } })
            : h.tools.get("demo_send_message")!.tool.execute({ planId }, toolContext({ id }))
          await assert.rejects(send("commit"), (error: unknown) => {
            assert.ok(error instanceof Error)
            if (door === "rpc") {
              assert.ok(error instanceof RpcDeclaredFailure)
              assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
              assert.equal((error.data as { next: string }).next, DECLINED_NEXT_STEP)
            } else {
              assert.match(error.message, /^PERMISSION_DENIED: /)
            }
            assert.ok(error.message.includes(DECLINED_NEXT_STEP))
            assert.doesNotMatch(error.message, /expired|alternate settings/)
            return true
          })
          const db = new DatabaseSync(path)
          try {
            const row = db.prepare("SELECT failure_json, dispatched FROM executions WHERE plan_id = ?").get(planId)
            assert.equal(row?.["dispatched"], 0)
            const stored = String(row?.["failure_json"])
            assert.equal(JSON.parse(stored).code, "PERMISSION_DENIED")
            assert.doesNotMatch(stored, /expired|alternate settings/)
          } finally {
            db.close()
          }
          await assert.rejects(send("replay"), /PLAN_USED:/)
          assert.equal(asks, 1)
          assert.equal(runs, 0)
        } finally {
          journal.close()
        }
      })
    })
  }

  test("concurrent RPC commits race cleanly: loser gets PLAN_USED without prompting and post-decline replay gets PLAN_USED without prompting", async () => {
    const h = makeHarness()
    let runs = 0
    let asserts = 0
    let releaseAsk!: () => void
    let markAsked!: () => void
    const asked = new Promise<void>((resolve) => {
      markAsked = resolve
    })
    const waitDecline = new Promise<void>((resolve) => {
      releaseAsk = resolve
    })
    await h.register(
      demo,
      handlers({
        send_message: handler({
          description: "Send a message.",
          output: SENT,
          run: async () => {
            runs += 1
            return { sent: true }
          },
        }),
      }),
    )
    wrapAssert(h, async (original, input) => {
      if (input.action === "demo.send_message") {
        asserts += 1
        if (asserts === 1) {
          markAsked()
          await waitDecline
          throw humanDeclinedError()
        }
      }
      await original(input)
    })
    h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
    const planId = ((await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }).planId

    const first = h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } })
    await asked
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PLAN_USED")
      return true
    })
    releaseAsk()
    await assert.rejects(first, (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
      return true
    })
    await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal((error.data as { code: string }).code, "PLAN_USED")
      return true
    })
    assert.equal(asserts, 1)
    assert.equal(runs, 0)
  })

  test("preflight and transient gate errors stay distinct and leave the plan committable", async () => {
    const cases: readonly { readonly name: string; readonly error: Error; readonly expectedCode: string }[] = [
      { name: "Permission.BlockedError", error: blockedError(), expectedCode: "PERMISSION_DENIED" },
      { name: "Permission.CancelledError", error: cancelledError(), expectedCode: "PERMISSION_DENIED" },
      { name: "Session.NotFoundError", error: missingSessionError(), expectedCode: "PERMISSION_DENIED" },
      { name: "transient transport error", error: new Error("transport unavailable"), expectedCode: "PERMISSION_DENIED" },
    ]
    for (const item of cases) {
      const h = makeHarness()
      let runs = 0
      let failOnce = true
      await h.register(
        demo,
        handlers({
          send_message: handler({
            description: "Send a message.",
            output: SENT,
            run: async () => {
              runs += 1
              return { sent: true }
            },
          }),
        }),
      )
      wrapAssert(h, async (original, input) => {
        if (input.action === "demo.send_message" && failOnce) {
          failOnce = false
          throw item.error
        }
        await original(input)
      })
      h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
      const planId = ((await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }).planId
      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure, item.name)
        assert.equal((error.data as { code: string }).code, item.expectedCode, item.name)
        return true
      })
      assert.equal(runs, 0, item.name)
      assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), { sent: true }, `${item.name} leaves plan committable`)
      assert.equal(runs, 1, item.name)
    }
  })

  test("post-dispatch failure remains uncertain and distinct from pre-handler decline", async () => {
    await withTempDir(async (dir) => {
      const dbPath = join(dir, "execution.sqlite")
      const journal = openExecutionJournal({ path: dbPath })
      const h = makeHarness({ journal })
      await h.register(
        demo,
        handlers({
          send_message: handler({
            description: "Send a message.",
            output: SENT,
            run: async () => {
              throw new Error("socket closed after send")
            },
          }),
        }),
      )
      const planId = ((await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }).planId
      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "UNAVAILABLE")
        return true
      })
      const raw = new DatabaseSync(dbPath)
      try {
        const row = raw.prepare("SELECT state, dispatched FROM executions WHERE plan_id = ?").get(planId) as { state: string; dispatched: number }
        assert.equal(row.state, "uncertain")
        assert.equal(row.dispatched, 1)
      } finally {
        raw.close()
      }
      journal.close()
    })
  })

  test("storage error during decline claim never calls release and returns non-dispatch UNAVAILABLE", async () => {
    await withTempDir(async (dir) => {
      const dbPath = join(dir, "execution.sqlite")
      const real = openExecutionJournal({ path: dbPath })
      let releaseCalls = 0
      let failClaim = true
      const wrapped: ExecutionJournal = {
        ...real,
        get now() {
          return real.now
        },
        release(reservation) {
          releaseCalls += 1
          real.release(reservation)
        },
        claim(reservation, options) {
          if (failClaim) throw new Error("SQLITE_FULL: disk full")
          return real.claim(reservation, options)
        },
      }
      const h = makeHarness({ journal: wrapped })
      let asserts = 0
      await h.register(demo, handlers())
      wrapAssert(h, async (original, input) => {
        if (input.action === "demo.send_message") {
          asserts += 1
          throw humanDeclinedError()
        }
        await original(input)
      })
      h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
      const planId = ((await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }).planId
      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "UNAVAILABLE")
        assert.match(error.message, /Nothing ran/)
        return true
      })
      assert.equal(releaseCalls, 0, "decline must never release back to planned")
      failClaim = false
      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PLAN_USED")
        return true
      })
      assert.equal(asserts, 1, "replay after claim storage failure must not prompt")
      real.close()
    })
  })

  test("storage error during decline fail leaves executing/dispatched=0, never releases, and returns non-dispatch UNAVAILABLE", async () => {
    await withTempDir(async (dir) => {
      const dbPath = join(dir, "execution.sqlite")
      const real = openExecutionJournal({ path: dbPath })
      let releaseCalls = 0
      const wrapped: ExecutionJournal = {
        ...real,
        get now() {
          return real.now
        },
        release(reservation) {
          releaseCalls += 1
          real.release(reservation)
        },
        fail() {
          throw new Error("SQLITE_IOERR: write failed")
        },
      }
      const h = makeHarness({ journal: wrapped })
      let asserts = 0
      await h.register(demo, handlers())
      wrapAssert(h, async (original, input) => {
        if (input.action === "demo.send_message") {
          asserts += 1
          throw humanDeclinedError()
        }
        await original(input)
      })
      h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
      const planId = ((await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }).planId
      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "UNAVAILABLE")
        assert.match(error.message, /Nothing ran/)
        return true
      })
      assert.equal(releaseCalls, 0)
      const raw = new DatabaseSync(dbPath)
      try {
        const row = raw.prepare("SELECT state, dispatched FROM executions WHERE plan_id = ?").get(planId) as { state: string; dispatched: number }
        assert.equal(row.state, "executing")
        assert.equal(row.dispatched, 0)
      } finally {
        raw.close()
      }
      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PLAN_USED")
        return true
      })
      assert.equal(asserts, 1)
      real.close()
    })
  })

  test("declining a replay of an already succeeded plan leaves it succeeded", async () => {
    await withTempDir(async (dir) => {
      const dbPath = join(dir, "execution.sqlite")
      const journal = openExecutionJournal({ path: dbPath })
      const h = makeHarness({ journal })
      let callNum = 0
      await h.register(demo, handlers())
      wrapAssert(h, async (original, input) => {
        if (input.action === "demo.send_message") {
          callNum += 1
          if (callNum === 2) throw humanDeclinedError()
        }
        await original(input)
      })
      h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
      const planId = ((await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }).planId
      assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), { sent: true })

      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        return true
      })
      const raw = new DatabaseSync(dbPath)
      try {
        const row = raw.prepare("SELECT state FROM executions WHERE plan_id = ?").get(planId) as { state: string }
        assert.equal(row.state, "succeeded")
      } finally {
        raw.close()
      }
      assert.deepEqual(await h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), { sent: true })
      journal.close()
    })
  })

  test("plan expiring while the ask waits records terminal PLAN_INVALID without prompting on replay", async () => {
    await withTempDir(async (dir) => {
      let now = 1_800_000_000_000
      const dbPath = join(dir, "execution.sqlite")
      const journal = openExecutionJournal({ path: dbPath, now: () => now })
      const h = makeHarness({ journal })
      let asserts = 0
      await h.register(demo, handlers())
      wrapAssert(h, async (original, input) => {
        if (input.action === "demo.send_message") {
          asserts += 1
          now += 20 * 60_000
          throw humanDeclinedError()
        }
        await original(input)
      })
      h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
      const planId = ((await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }).planId
      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        return true
      })
      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PLAN_INVALID")
        return true
      })
      assert.equal(asserts, 1)
      journal.close()
    })
  })

  test("RPC grant-backed commit declined by an operator-forced ask records plan failed and never prompts again", async () => {
    await withTempDir(async (dir) => {
      const { publicKey, privateKey } = generateKeyPairSync("ed25519")
      const now = 1_800_000_000
      const dbPath = join(dir, "execution.sqlite")
      const journal = openExecutionJournal({ path: dbPath, now: () => now * 1000 })
      const h = makeHarness({
        journal,
        policies: [{ action: "demo.send_message", resource: "*", effect: "ask" }],
      })
      let asserts = 0
      let runs = 0
      await h.register(
        demo,
        handlers({
          send_message: handler({
            description: "Send a message.",
            output: SENT,
            run: async () => {
              runs += 1
              return { sent: true }
            },
          }),
        }),
        {
          grant: { keys: { keys: { host_test: publicKey } }, audience: "@we-the-rebel-alliance/demo-plugin", now: () => now },
        },
      )
      wrapAssert(h, async (original, input) => {
        if (input.action === "demo.send_message") {
          asserts += 1
          throw humanDeclinedError()
        }
        await original(input)
      })
      const planId = ((await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as { planId: string }).planId
      const input = { planId }
      const token = signGrant({
        key: privateKey,
        kid: "host_test",
        audience: "@we-the-rebel-alliance/demo-plugin",
        consumer: "build",
        capability: "demo.send_message",
        account: "default",
        act: "demo.messages.send",
        manifest: manifestHash(demo),
        jti: "grant_decline_contract_1",
        iat: now,
        exp: now + 60,
        input,
        cfm: true,
      })

      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input, grant: token }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PERMISSION_DENIED")
        return true
      })
      await assert.rejects(h.rpc.call("demo", "send_message", { sessionID: "s1", input, grant: token }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        assert.equal((error.data as { code: string }).code, "PLAN_USED")
        return true
      })
      assert.equal(asserts, 1)
      assert.equal(runs, 0)
      journal.close()
    })
  })

  test("isExplicitHumanDecline unwraps bounded legitimate wrappers and lets policy, cancel, interruption and cycles fail closed", () => {
    // Genuine direct and multi-level legitimate wrappers (including cause).
    assert.equal(isExplicitHumanDecline(humanDeclinedError()), true)
    assert.equal(isExplicitHumanDecline(humanCorrectedError("no thanks")), true)
    assert.equal(isExplicitHumanDecline(humanCorrectedError("UNAVAILABLE: please stop")), true, "message text is never inspected")
    const viaCause = new Error("outer", { cause: Object.assign(new Error("tool"), { _tag: "Tool.Error", error: humanDeclinedError() }) })
    assert.equal(isExplicitHumanDecline(viaCause), true)
    const nestedCauseAndError = Object.assign(new Error("l0"), {
      _tag: "Tool.Error",
      error: new Error("l1", { cause: Object.assign(new Error("l2"), { _tag: "Tool.Error", error: new Error("l3", { cause: humanCorrectedError("stop") }) }) }),
    })
    assert.equal(isExplicitHumanDecline(nestedCauseAndError), true)

    const rawBlockedError = (reason = "Permission denied: demo.send_message"): Error =>
      Object.assign(new Error(reason), {
        _tag: "Permission.BlockedError",
        rules: [],
        permission: "demo.send_message",
        resources: ["default:*"],
        reason,
      })
    const rawMissingSessionError = (): Error =>
      Object.assign(new Error("Session not found: s1"), { _tag: "Session.NotFoundError", sessionID: "s1" })

    // Authoritative non-decline tags, cancellations, interruptions and structured codes win over nested declines.
    const buriedCases: readonly (readonly [string, unknown])[] = [
      ["BlockedError wrapping DeclinedError", Object.assign(rawBlockedError(), { error: humanDeclinedError() })],
      ["Tool.Error -> BlockedError -> DeclinedError", { _tag: "Tool.Error", error: Object.assign(rawBlockedError(), { cause: humanDeclinedError() }) }],
      ["CancelledError wrapping DeclinedError", Object.assign(cancelledError(), { cause: humanDeclinedError() })],
      ["Session.AbortedError wrapping DeclinedError", { _tag: "Session.AbortedError", error: humanDeclinedError() }],
      ["Session.NotFoundError wrapping DeclinedError", Object.assign(rawMissingSessionError(), { cause: humanDeclinedError() })],
      ["AbortError name wrapping DeclinedError", Object.assign(new Error("aborted"), { name: "AbortError", cause: humanDeclinedError() })],
      ["TimeoutError name wrapping DeclinedError", Object.assign(new Error("timeout"), { name: "TimeoutError", cause: humanDeclinedError() })],
      ["InterruptedError name wrapping DeclinedError", Object.assign(new Error("interrupted"), { name: "InterruptedError", cause: humanDeclinedError() })],
      ["RegisterError wrapping DeclinedError", Object.assign(new RegisterError(refusal("UNAVAILABLE", "cancelled", "Retry.")), { cause: humanDeclinedError() })],
      ["structured code wrapping DeclinedError", Object.assign(new Error("denied"), { code: "PERMISSION_DENIED", cause: humanDeclinedError() })],
      ["structured data.code wrapping DeclinedError", { _tag: "Tool.Error", data: { code: "UNAVAILABLE" }, error: humanDeclinedError() }],
      ["sibling conflict error=Declined cause=Blocked", { _tag: "Tool.Error", error: humanDeclinedError(), cause: blockedError() }],
      ["DeclinedError with contradictory CancelledError cause", Object.assign(humanDeclinedError(), { cause: cancelledError() })],
      ["non-string _tag wrapping DeclinedError", { _tag: 123, error: humanDeclinedError() }],
      ["string-only message", new Error("Permission.DeclinedError: user declined")],
      ["primitive string", "Permission.DeclinedError"],
    ]
    for (const [label, candidate] of buriedCases) {
      assert.equal(isExplicitHumanDecline(candidate), false, label)
    }

    // Throwing getter fails closed.
    const hostile: Record<string, unknown> = {}
    Object.defineProperty(hostile, "_tag", {
      get() {
        throw new Error("boom")
      },
    })
    assert.equal(isExplicitHumanDecline(hostile), false)

    // Cycles terminate safely.
    const selfCycle: Record<string, unknown> = { _tag: "Tool.Error" }
    selfCycle["cause"] = selfCycle
    assert.equal(isExplicitHumanDecline(selfCycle), false)
    const mutualA: Record<string, unknown> = { _tag: "Tool.Error" }
    const mutualB: Record<string, unknown> = { _tag: "Tool.Error", cause: mutualA }
    mutualA["error"] = mutualB
    assert.equal(isExplicitHumanDecline(mutualA), false)
    const cycleWithDecline: Record<string, unknown> = { _tag: "Tool.Error" }
    cycleWithDecline["cause"] = cycleWithDecline
    cycleWithDecline["error"] = humanDeclinedError()
    assert.equal(isExplicitHumanDecline(cycleWithDecline), true)

    // Depth bound stops walking beyond 6 wrapper hops.
    let deep: unknown = humanDeclinedError()
    for (let i = 0; i < 8; i += 1) deep = { _tag: "Tool.Error", cause: deep }
    assert.equal(isExplicitHumanDecline(deep), false)

    // Node cap fails closed on wide graphs with unvisited nodes.
    let wide: Record<string, unknown> = { _tag: "Tool.Error", error: humanDeclinedError() }
    for (let i = 0; i < 40; i += 1) {
      wide = { _tag: "Tool.Error", error: wide, cause: { _tag: "Tool.Error", error: { _tag: "Tool.Error" } } }
    }
    assert.equal(isExplicitHumanDecline(wide), false)
  })

  test("a shallow decline cannot override a truncated permission branch", () => {
    let tail: unknown = { _tag: "Permission.CancelledError" }
    for (let i = 0; i < 6; i += 1) tail = { cause: tail }
    assert.equal(isExplicitHumanDecline({ error: humanDeclinedError(), cause: tail }), false)
    let limit: unknown = humanDeclinedError()
    for (let i = 0; i < 6; i += 1) limit = { cause: limit }
    assert.equal(isExplicitHumanDecline(limit), true)
  })

  test("tool-door policy errors, cancellations and interruptions leave plans retryable even with nested DeclinedError", async () => {
    const rawBlocked = Object.assign(new Error("Permission denied: demo.send_message"), {
      _tag: "Permission.BlockedError",
      rules: [],
      permission: "demo.send_message",
      resources: ["default:*"],
      reason: "Permission denied: demo.send_message",
    })
    const cases: readonly (readonly [string, Error])[] = [
      ["BlockedError with nested DeclinedError", Object.assign(rawBlocked, { error: humanDeclinedError() })],
      ["CancelledError with nested DeclinedError", Object.assign(cancelledError(), { cause: humanDeclinedError() })],
      ["AbortError with nested DeclinedError", Object.assign(new Error("aborted"), { name: "AbortError", cause: humanDeclinedError() })],
      ["Session.AbortedError with nested DeclinedError", Object.assign(new Error("interrupted"), { _tag: "Session.AbortedError", error: humanDeclinedError() })],
      ["Tool.Error -> BlockedError -> DeclinedError", Object.assign(new Error("blocked"), { _tag: "Tool.Error", error: Object.assign(new Error("blocked"), { _tag: "Permission.BlockedError", cause: humanDeclinedError() }) })],
    ]
    for (const [label, gateError] of cases) {
      const h = makeHarness()
      let runs = 0
      let failOnce = true
      await h.register(
        demo,
        handlers({
          send_message: handler({
            description: "Send a message.",
            output: SENT,
            run: async () => {
              runs += 1
              return { sent: true }
            },
          }),
        }),
      )
      wrapAssert(h, async (original, input) => {
        if (input.action === "demo.send_message" && failOnce) {
          failOnce = false
          throw gateError
        }
        await original(input)
      })
      h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
      const planId = ((await h.tools.get("demo_plan_send")!.tool.execute({}, toolContext())).output as { planId: string }).planId
      await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId }, toolContext({ id: "call_fail" })), /PERMISSION_DENIED/, label)
      assert.equal(runs, 0, label)
      const retried = await h.tools.get("demo_send_message")!.tool.execute({ planId }, toolContext({ id: "call_retry" }))
      assert.deepEqual(retried.output, { sent: true }, `${label} leaves plan retryable`)
      assert.equal(runs, 1, label)
    }
  })

  test("tool-door multi-level legitimate decline wrapper records durable non-dispatch failure without prompting again", async () => {
    await withTempDir(async (dir) => {
      const dbPath = join(dir, "execution.sqlite")
      const journal = openExecutionJournal({ path: dbPath })
      const h = makeHarness({ journal })
      let asserts = 0
      await h.register(demo, handlers())
      wrapAssert(h, async (original, input) => {
        if (input.action === "demo.send_message") {
          asserts += 1
          throw new Error("wrapped", { cause: Object.assign(new Error("tool"), { _tag: "Tool.Error", error: humanCorrectedError("declined") }) })
        }
        await original(input)
      })
      h.sessions.get("s1")!.permissions = [{ action: "demo.send_message", resource: "*", effect: "ask" }]
      const planId = ((await h.tools.get("demo_plan_send")!.tool.execute({}, toolContext())).output as { planId: string }).planId
      await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId }, toolContext({ id: "call_d1" })), /^Error: PERMISSION_DENIED: /)
      await assert.rejects(h.tools.get("demo_send_message")!.tool.execute({ planId }, toolContext({ id: "call_d2" })), /^Error: PLAN_USED: /)
      assert.equal(asserts, 1)
      const raw = new DatabaseSync(dbPath)
      try {
        const row = raw.prepare("SELECT state, dispatched FROM executions WHERE plan_id = ?").get(planId) as { state: string; dispatched: number }
        assert.equal(row.state, "failed")
        assert.equal(row.dispatched, 0)
      } finally {
        raw.close()
      }
      journal.close()
    })
  })

  test("recordPlanDecline deletes one-time in-memory secret on non-replay decline even when claim persistence errors, and preserves replay secret", () => {
    const baseReservation = { planId: "p_secret", claimant: "c1", epoch: 1, account: "default", plan: {}, replay: false }
    const declineFailure = refusal("PERMISSION_DENIED", "declined", DECLINED_NEXT_STEP)
    const makeEnv = (claimImpl: () => ReturnType<ExecutionJournal["claim"]>, failImpl?: () => ReturnType<ExecutionJournal["fail"]>) => {
      let released = 0
      const planSecrets = new Map<string, { readonly value: unknown; readonly expiresAt: number; readonly timer?: ReturnType<typeof setTimeout> | undefined }>([
        ["p_secret", { value: { apiKey: "one-time" }, expiresAt: Date.now() + 60_000 }],
      ])
      const env = {
        planSecrets,
        execution: {
          claim: claimImpl,
          fail: failImpl ?? (() => ({ ok: true as const })),
          release: () => {
            released += 1
          },
        },
      } as unknown as CallEnvironment
      return { env, planSecrets, released: () => released }
    }

    // 1. claim throws -> secret deleted, UNAVAILABLE returned, never released.
    const thrown = makeEnv(() => {
      throw new Error("SQLITE_FULL")
    })
    assert.equal(recordPlanDecline(thrown.env, baseReservation, "p_secret", declineFailure)?.code, "UNAVAILABLE")
    assert.equal(thrown.planSecrets.has("p_secret"), false)
    assert.equal(thrown.released(), 0)

    // 2. claim returns non-terminal UNAVAILABLE -> secret deleted, UNAVAILABLE returned, never released.
    const nonTerminal = makeEnv(() => ({ ok: false, code: "UNAVAILABLE", what: "locked", next: "check", message: "UNAVAILABLE: locked. Next step: check" }))
    assert.equal(recordPlanDecline(nonTerminal.env, baseReservation, "p_secret", declineFailure)?.code, "UNAVAILABLE")
    assert.equal(nonTerminal.planSecrets.has("p_secret"), false)
    assert.equal(nonTerminal.released(), 0)

    // 3. claim succeeds and fail throws -> secret deleted, UNAVAILABLE returned, never released.
    const failThrows = makeEnv(
      () => ({ ok: true, kind: "executing", claim: { planId: "p_secret", claimant: "c1", epoch: 2, account: "default", effects: ["notify"] } }),
      () => {
        throw new Error("SQLITE_IOERR")
      },
    )
    assert.equal(recordPlanDecline(failThrows.env, baseReservation, "p_secret", declineFailure)?.code, "UNAVAILABLE")
    assert.equal(failThrows.planSecrets.has("p_secret"), false)
    assert.equal(failThrows.released(), 0)

    // 4. reservation.replay === true -> secret untouched, undefined returned, claim not called.
    let replayClaimCalled = false
    const replayEnv = makeEnv(() => {
      replayClaimCalled = true
      throw new Error("should not run")
    })
    assert.equal(recordPlanDecline(replayEnv.env, { ...baseReservation, replay: true }, "p_secret", declineFailure), undefined)
    assert.equal(replayClaimCalled, false)
    assert.equal(replayEnv.planSecrets.has("p_secret"), true)

    // 5. claim races and returns kind: "replayed" -> secret untouched, undefined returned.
    const racedReplay = makeEnv(() => ({ ok: true, kind: "replayed", planId: "p_secret", result: { sent: true } }))
    assert.equal(recordPlanDecline(racedReplay.env, baseReservation, "p_secret", declineFailure), undefined)
    assert.equal(racedReplay.planSecrets.has("p_secret"), true)
    assert.equal(racedReplay.released(), 0)
  })
})
