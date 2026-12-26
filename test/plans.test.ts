import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import {
  mintPlanId,
  openExecutionJournal,
  PLAN_ID_BYTES,
  PLAN_MAX_BYTES,
  type ExecutionBinding,
  type ExecutionJournal,
} from "../src/execution.ts"

const binding: ExecutionBinding = {
  package: "@example/demo-plugin",
  plugin: "demo",
  manifest: `sha256:${"a".repeat(64)}`,
  action: "demo.messages.send",
  capability: "demo.send_message",
  previewMethod: "plan_send",
  commitMethod: "send_message",
  consumer: "consumer:demo",
  account: "work",
  principal: null,
  effects: ["notify"],
}
const answer = { method: "send_message", note: "one" }

async function withJournal(action: (journal: ExecutionJournal, directory: string) => Promise<void> | void, options: { now?: () => number; planTtlMs?: number } = {}): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-plans-"))
  const journal = openExecutionJournal({ path: join(directory, "plans.sqlite"), ...options })
  try {
    await action(journal, directory)
  } finally {
    journal.close()
    await rm(directory, { recursive: true, force: true })
  }
}

function context() {
  return { ...binding, authority: {}, targets: {} }
}

describe("durable plan records", () => {
  test("mints an unguessable id from 16 random bytes and keeps the handler's full answer", async () => {
    const id = mintPlanId()
    assert.match(id, /^[A-Za-z0-9_-]+$/, "a minted id is base64url")
    assert.ok(Buffer.from(id, "base64url").length >= PLAN_ID_BYTES, "a minted id carries at least 128 random bits")
    assert.equal(Buffer.from(id, "base64url").toString("base64url"), id, "the id is canonical base64url")
    await withJournal((journal) => {
      const first = journal.recordPlan({ ...binding, input: { text: "one" }, plan: answer })
      const second = journal.recordPlan({ ...binding, input: { text: "two" }, plan: answer })
      assert.ok(first.ok && second.ok)
      assert.notEqual(first.planId, second.planId)
      const reserved = journal.reserve(first.planId, context())
      assert.ok(reserved.ok)
      assert.deepEqual(reserved.reservation.plan, answer)
    })
  })

  test("a plan is copied when recorded and the size boundary refuses one byte over the cap", async () => {
    await withJournal((journal) => {
      const handlerAnswer = { method: "send_message", output: { text: "hello", to: ["person:ana"] } }
      const recorded = journal.recordPlan({ ...binding, input: {}, plan: handlerAnswer })
      assert.ok(recorded.ok)
      handlerAnswer.output.to.push("person:mallory")
      const reserved = journal.reserve(recorded.planId, context())
      assert.ok(reserved.ok)
      assert.deepEqual(reserved.reservation.plan, { method: "send_message", output: { text: "hello", to: ["person:ana"] } })

      const empty = { method: "send_message", note: "" }
      const emptyBytes = Buffer.byteLength(JSON.stringify(empty))
      const atCap = { method: "send_message", note: "x".repeat(PLAN_MAX_BYTES - emptyBytes) }
      assert.equal(Buffer.byteLength(JSON.stringify(atCap)), PLAN_MAX_BYTES)
      assert.equal(journal.recordPlan({ ...binding, input: {}, plan: atCap }).ok, true)
      const over = { method: "send_message", note: "x".repeat(PLAN_MAX_BYTES - emptyBytes + 1) }
      const refused = journal.recordPlan({ ...binding, input: {}, plan: over })
      assert.equal(refused.ok, false)
      if (!refused.ok) assert.equal(refused.code, "PLAN_INVALID")
    })
  })

  test("expiry before commit and a missing plan are PLAN_INVALID; a duplicate plan id never replaces a live plan", async () => {
    let now = 1000
    await withJournal(
      (journal) => {
        const first = journal.recordPlan({ ...binding, planId: "same", input: {}, plan: answer })
        assert.ok(first.ok)
        const duplicate = journal.recordPlan({ ...binding, planId: "same", input: {}, plan: { method: "send_message", note: "other" } })
        assert.equal(duplicate.ok, false)
        if (!duplicate.ok) assert.equal(duplicate.code, "PLAN_INVALID")
        const reserved = journal.reserve("same", context())
        assert.ok(reserved.ok)
        now = 1051
        const expired = journal.claim(reserved.reservation, {})
        assert.equal(expired.ok, false)
        if (!expired.ok) assert.equal(expired.code, "PLAN_INVALID")
        assert.equal(journal.reserve("no-such-plan", context()).ok, false)
      },
      { now: () => now, planTtlMs: 50 },
    )
  })

  test("a plan answer and input that a copy cannot carry are PLAN_INVALID", async () => {
    await withJournal((journal) => {
      const badPlan = journal.recordPlan({ ...binding, input: {}, plan: { method: "send_message", callback: () => undefined } })
      assert.equal(badPlan.ok, false)
      if (!badPlan.ok) assert.equal(badPlan.code, "SCHEMA_VIOLATION")
      const badInput = journal.recordPlan({ ...binding, input: { callback: () => undefined }, plan: answer })
      assert.equal(badInput.ok, false)
      if (!badInput.ok) assert.equal(badInput.code, "INPUT_INVALID")
    })
  })
})
