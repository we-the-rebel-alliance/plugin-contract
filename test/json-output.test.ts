/**
 * Tool, Code Mode, plan and RPC answers are JSON-clean: undefined object properties are omitted, undefined array
 * entries become null, a top-level undefined becomes null, and a value JSON cannot carry is a clean refusal.
 */
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import { register, type HandlerTable, type MethodHandler } from "../src/register.ts"
import { RpcDeclaredFailure } from "./support/rpc-host.ts"
import { makeHarness } from "./support/register-context.ts"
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
    probe: handler({ description: "Read the signed-in owner." }),
    events_list: handler({ description: "List events." }),
    events_detail: handler({ description: "Read one event's detail." }),
    list_channels: handler({ description: "List channels." }),
    plan_send: handler({ description: "Dry-run a send.", run: async () => ({ method: "send_message" }) }),
    send_message: handler({ description: "Send a message.", output: SENT, run: async () => ({ sent: true }) }),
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

function assertJsonClean(value: unknown, path = "$"): void {
  assert.notEqual(value, undefined, `${path} is undefined`)
  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      assert.notEqual(entry, undefined, `${path}[${index}] is undefined`)
      assertJsonClean(entry, `${path}[${index}]`)
    })
    return
  }
  if (typeof value !== "object" || value === null) return
  for (const [key, entry] of Object.entries(value)) {
    assert.notEqual(entry, undefined, `${path}.${key} is undefined`)
    assertJsonClean(entry, `${path}.${key}`)
  }
  assert.equal(Object.values(value).includes(undefined), false, `${path} keeps no own undefined values`)
}

describe("register: JSON-safe outputs", () => {
  test("a tool and Code Mode answer omit undefined properties and turn undefined array entries into null", async () => {
    const h = makeHarness()
    const raw = () => ({
      keepNull: null,
      keepFalse: false,
      keepZero: 0,
      keepEmpty: "",
      nested: { keep: "yes", optional: undefined, deeper: { omitted: undefined, value: 2 } },
      list: [1, undefined, { kept: true, dropped: undefined }, "end"],
      optional: undefined,
    })
    const expected = JSON.parse(JSON.stringify(raw()))
    await register(h.ctx, demo, handlers({ probe: handler({ output: OBJECT, run: async () => raw() }) }))
    const tool = await h.tools.get("demo_probe")!.tool.execute({}, context())
    assert.deepEqual(tool.output, expected)
    assertJsonClean(tool.output)
    assert.equal(Object.hasOwn(tool.output as object, "optional"), false)
    assert.equal(tool.content, JSON.stringify(expected))
    const codemode = await h.tools.get("demo_probe")!.tool.execute({}, context({ codemode: true }))
    assert.deepEqual(codemode.output, expected)
    assertJsonClean(codemode.output)
  })

  test("a top-level undefined handler answer becomes null on the tool and RPC doors", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers({ probe: handler({ output: {}, run: async () => undefined }) }))
    const result = await h.tools.get("demo_probe")!.tool.execute({}, context())
    assert.equal(result.output, null)
    assert.equal(result.content, "null")
    assert.equal(await h.rpc.call("demo", "probe", { sessionID: "s1", input: {} }), null)
  })

  test("a plan answer is cleaned before storage, preview and commit replay", async () => {
    const h = makeHarness()
    let planned: unknown
    let commits = 0
    const planRaw = () => ({
      method: "send_message",
      output: { text: "hi", preview: { optional: undefined, kept: "yes" }, tags: ["a", undefined] },
      reaches: [{ id: "person:ana", label: undefined }],
      changes: ["sends one message"],
      cost: { usd: 0, note: undefined },
      trust: "untrusted",
      private: { handle: "abc", optional: undefined },
    })
    const expectedPlan = JSON.parse(JSON.stringify(planRaw()))
    await register(
      h.ctx,
      demo,
      handlers({
        plan_send: handler({ run: async () => planRaw() }),
        send_message: handler({
          output: { type: "object", properties: { sent: { type: "boolean" }, meta: { type: "object", additionalProperties: true } }, required: ["sent"], additionalProperties: false },
          run: async (_input, call) => {
            planned = call.plan
            commits += 1
            return { sent: true, meta: { optional: undefined, kept: "yes" }, optional: undefined }
          },
        }),
      }),
    )
    const plan = await h.tools.get("demo_plan_send")!.tool.execute({}, context())
    const output = plan.output as Record<string, unknown>
    assertJsonClean(output)
    assert.deepEqual(output, {
      planId: output["planId"],
      method: expectedPlan.method,
      output: expectedPlan.output,
      reaches: expectedPlan.reaches,
      changes: expectedPlan.changes,
      cost: expectedPlan.cost,
      trust: expectedPlan.trust,
    })
    const minted = output["planId"] as string
    const commit = await h.tools.get("demo_send_message")!.tool.execute({ planId: minted }, context())
    const expectedCommit = { sent: true, meta: { kept: "yes" } }
    assert.deepEqual(commit.output, expectedCommit)
    assertJsonClean(commit.output)
    assertJsonClean(planned)
    assert.deepEqual(planned, expectedPlan)
    assert.equal(Object.hasOwn(planned as object, "private"), true, "private plan data reaches the commit")
    assert.equal(Object.hasOwn((planned as { private: object }).private, "optional"), false)
    const replay = await h.tools.get("demo_send_message")!.tool.execute({ planId: minted }, context())
    assert.deepEqual(replay.output, expectedCommit)
    assertJsonClean(replay.output)
    assert.equal(commits, 1)

    const rpcPlan = (await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} })) as Record<string, unknown>
    assertJsonClean(rpcPlan)
    assert.deepEqual((rpcPlan["output"] as Record<string, unknown>)["tags"], ["a", null])
  })

  test("a required output property explicitly undefined is a deterministic SCHEMA_VIOLATION", async () => {
    const h = makeHarness()
    await register(h.ctx, demo, handlers({ status: handler({ output: OK, run: async () => ({ ok: undefined }) }) }))
    const refusal = async (): Promise<string> => {
      try {
        await h.tools.get("demo_status")!.tool.execute({}, context())
        return "no refusal"
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    }
    const first = await refusal()
    assert.match(first, /^SCHEMA_VIOLATION: status answered something its schema does not describe/)
    assert.equal(await refusal(), first)
    await assert.rejects(h.rpc.call("demo", "status", { sessionID: "s1", input: {} }), (error: unknown) => {
      assert.ok(error instanceof RpcDeclaredFailure)
      assert.equal(error.type, "failed")
      assert.equal((error.data as { code: string }).code, "SCHEMA_VIOLATION")
      return true
    })
  })

  test("BigInt and cyclic answers refuse cleanly with SCHEMA_VIOLATION on the tool and RPC doors", async () => {
    const cases: readonly [string, () => unknown][] = [
      ["bigint", () => ({ value: 1n })],
      [
        "cyclic",
        () => {
          const loop: Record<string, unknown> = { name: "loop" }
          loop["self"] = loop
          return loop
        },
      ],
    ]
    for (const [name, answer] of cases) {
      const h = makeHarness()
      await register(h.ctx, demo, handlers({ probe: handler({ output: OBJECT, run: async () => answer() }) }))
      await assert.rejects(
        h.tools.get("demo_probe")!.tool.execute({}, context()),
        /SCHEMA_VIOLATION: probe answered a value JSON cannot carry\./,
        `${name} over the tool door`,
      )
      await assert.rejects(
        h.rpc.call("demo", "probe", { sessionID: "s1", input: {} }),
        (error: unknown) => {
          assert.ok(error instanceof RpcDeclaredFailure, name)
          assert.equal(error.type, "failed", name)
          assert.equal((error.data as { code: string }).code, "SCHEMA_VIOLATION", name)
          return true
        },
        `${name} over RPC`,
      )
    }
  })

  test("an RPC answer with nested undefined stays JSON-clean", async () => {
    const h = makeHarness()
    const raw = { keep: null, nested: { value: 1, optional: undefined }, list: [undefined, false, 0, ""], optional: undefined }
    await register(h.ctx, demo, handlers({ probe: handler({ output: OBJECT, run: async () => raw }) }))
    const answer = await h.rpc.call("demo", "probe", { sessionID: "s1", input: {} })
    assert.deepEqual(answer, JSON.parse(JSON.stringify(raw)))
    assertJsonClean(answer)
  })
})
