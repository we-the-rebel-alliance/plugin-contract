import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"
import { openExecutionJournal } from "../src/execution.ts"
import { checkManifest } from "../src/manifest.ts"
import type { HandlerTable } from "../src/register.ts"
import { manifest } from "./support/manifest.ts"
import { makeHarness } from "./support/register-context.ts"

const checked = checkManifest(manifest())
assert.ok(checked.ok)
const definition = checked.value
const context = {
  sessionID: "s1", agent: "build", messageID: "msg_1", id: "call_1",
  signal: new AbortController().signal, progress: async () => {},
}

function decisionHandlers(onSend: () => void): HandlerTable {
  return Object.fromEntries(
    Object.keys(definition.methods).filter((name) => !name.startsWith("mcp:")).map((name) => [name, {
      description: "Synthetic permission lifecycle check.",
      input: { type: "object", additionalProperties: true },
      output: { type: "object", additionalProperties: true },
      run: async () => {
        if (name === "plan_send") return { method: "send_message" }
        if (name === "send_message") onSend()
        return { sent: true }
      },
    }]),
  )
}

for (const door of ["tool", "codemode", "rpc"] as const) {
  for (const tag of ["Permission.DeclinedError", "Permission.CorrectedError", "Permission.CancelledError"]) {
    test(`${door}: ${tag} records the correct pre-dispatch state across reopening`, async () => {
      const root = await mkdtemp(join(tmpdir(), "permission-decision-"))
      const path = join(root, "journal.sqlite")
      const journal = openExecutionJournal({ path })
      const h = makeHarness({ options: { access: "ask-changes" }, journal })
      let sends = 0
      const handlers = decisionHandlers(() => sends++)
      const registration = await h.register(definition, handlers)
      try {
        const plan = await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} }) as { planId: string }
        Object.assign(h.ctx.permission, { assert: async () => {
          throw Object.assign(new Error("synthetic host decision"), { _tag: tag })
        } })
        const call = () => door === "rpc"
          ? h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: plan.planId } })
          : h.tools.get("demo_send_message")!.tool.execute({ planId: plan.planId }, { ...context, codemode: door === "codemode" })
        await assert.rejects(call, /PERMISSION_DENIED/)
        assert.equal(sends, 0)
        const db = new DatabaseSync(path, { readOnly: true })
        const row = db.prepare("SELECT state, dispatched, plan_json, grant_jti FROM executions WHERE plan_id = ?").get(plan.planId)!
        db.close()
        const cancelled = tag === "Permission.CancelledError"
        assert.equal(row["state"], cancelled ? "planned" : "failed")
        assert.equal(row["dispatched"], 0)
        assert.equal(row["grant_jti"], null)
        if (!cancelled) assert.equal(row["plan_json"], null)
        await registration.dispose()
        journal.close()
        const reopened = openExecutionJournal({ path })
        const next = makeHarness({ options: { access: "ask-changes" }, journal: reopened })
        const nextRegistration = await next.register(definition, handlers)
        try {
          const retry = () => door === "rpc"
            ? next.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: plan.planId } })
            : next.tools.get("demo_send_message")!.tool.execute({ planId: plan.planId }, { ...context, codemode: door === "codemode" })
          if (cancelled) {
            await retry()
            assert.equal(sends, 1)
            await retry()
            assert.equal(sends, 1, "completed retries must not repeat the effect")
          } else {
            await assert.rejects(retry, /PLAN_USED/)
            assert.equal(sends, 0)
            assert.equal(next.assertions.length, 0, "a refused plan must not ask again")
          }
        } finally {
          await nextRegistration.dispose()
          reopened.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
        await rm(root, { recursive: true, force: true })
      }
    })
  }

  test(`${door}: a failed refusal write keeps the pending plan fenced`, async () => {
    const root = await mkdtemp(join(tmpdir(), "permission-write-failure-"))
    const path = join(root, "journal.sqlite")
    const journal = openExecutionJournal({ path })
    let sends = 0
    const h = makeHarness({
      options: { access: "ask-changes" },
      journal: { ...journal, refuse: () => { throw new Error("synthetic storage failure") } },
    })
    const registration = await h.register(definition, decisionHandlers(() => sends++))
    try {
      const plan = await h.rpc.call("demo", "plan_send", { sessionID: "s1", input: {} }) as { planId: string }
      const originalAssert = h.ctx.permission.assert
      Object.assign(h.ctx.permission, { assert: async () => {
        throw Object.assign(new Error("synthetic host decision"), { _tag: "Permission.DeclinedError" })
      } })
      const call = () => door === "rpc"
        ? h.rpc.call("demo", "send_message", { sessionID: "s1", input: { planId: plan.planId } })
        : h.tools.get("demo_send_message")!.tool.execute({ planId: plan.planId }, { ...context, codemode: door === "codemode" })
      await assert.rejects(call, /UNAVAILABLE: the declined plan could not be closed/)
      Object.assign(h.ctx.permission, { assert: originalAssert })
      await assert.rejects(call, /PLAN_USED/)
      assert.equal(sends, 0)
      const db = new DatabaseSync(path, { readOnly: true })
      try {
        const row = db.prepare("SELECT state, dispatched, grant_jti FROM executions WHERE plan_id = ?").get(plan.planId)!
        assert.equal(row["state"], "reserved")
        assert.equal(row["dispatched"], 0)
        assert.equal(row["grant_jti"], null)
      } finally {
        db.close()
      }
    } finally {
      await registration.dispose()
      journal.close()
      await rm(root, { recursive: true, force: true })
    }
  })
}
