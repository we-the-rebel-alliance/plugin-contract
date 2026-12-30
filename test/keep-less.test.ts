import assert from "node:assert/strict"
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"
import { pathToFileURL } from "node:url"
import { digestInput } from "../src/grant/input.ts"
import { digestValue, openExecutionJournal } from "../src/internal/execution/journal.ts"
import { manifestHash, type Manifest } from "../src/manifest.ts"
import { register, refusal, RegisterError, type HandlerTable } from "../src/register.ts"

function tempDir(): { dir: string; path: string; cleanup(): void } {
  const dir = mkdtempSync(join(tmpdir(), "kit-keep-less-"))
  return {
    dir,
    path: join(dir, "execution.sqlite"),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

function journalBytesContain(path: string, marker: string): boolean {
  for (const file of [path, `${path}-wal`, `${path}-shm`]) {
    if (!existsSync(file)) continue
    if (readFileSync(file).includes(Buffer.from(marker, "utf8"))) return true
  }
  return false
}

function testManifest(): Manifest {
  return {
    version: 2,
    plugin: {
      name: "demo",
      title: "Demo",
      summary: "Demo plugin for execution retention tests.",
      vendor: { id: "acme", name: "Acme", domain: "example.test" },
      icons: [{ src: "assets/icon.svg", type: "image/svg+xml" }],
      host: { opencode: "2.6.7", tested: ["2.6.7"] },
    },
    options: {
      type: "object",
      additionalProperties: false,
      properties: { access: { type: "string", enum: ["all", "ask-changes", "read-only"], default: "all" } },
    },
    methods: {
      status: { class: "read", accounts: "none" },
      plan_send: { class: "read", plans: true, accounts: "none" },
      commit_send: { class: "send", commits: "plan_send", effect: "ask", accounts: "none" },
      plan_spend: { class: "read", plans: true, accounts: "none" },
      commit_spend: { class: "write", commits: "plan_spend", effect: "ask", accounts: "none" },
      plan_secret: { class: "read", plans: true, accounts: "none" },
      commit_secret: { class: "write", commits: "plan_secret", effect: "ask", accounts: "none" },
      direct_write: { class: "write", accounts: "none" },
    },
    sources: [],
    actions: [
      { id: "demo.send", title: "Send", description: "Send", reversible: false, effects: ["notify"], preview: "plan_send", commit: "commit_send", input: { type: "object", properties: { body: { type: "string", title: "Body" } } }, output: { type: "object" } },
      { id: "demo.spend", title: "Spend", description: "Spend", reversible: false, effects: ["spend"], preview: "plan_spend", commit: "commit_spend", input: { type: "object", properties: {} }, output: { type: "object" } },
      { id: "demo.secret", title: "Secret", description: "Secret", reversible: false, effects: ["local"], preview: "plan_secret", commit: "commit_secret", input: { type: "object", properties: { nested: { type: "object", title: "Nested", properties: { pin: { type: "string", writeOnly: true, title: "PIN" } } } } }, output: { type: "object" } },
    ],
    events: {},
  } as unknown as Manifest
}

function makeHost() {
  const tools = new Map<string, { execute(input: unknown, ctx: unknown): Promise<{ output: unknown }> }>()
  const asks: unknown[] = []
  const evalHooks: Array<(event: { effect: string; action?: string; resources?: readonly string[]; sessionID?: string; source?: { id: string } }) => void | Promise<void>> = []
  const context = {
    app: { version: "2.6.7" },
    options: { access: "all" },
    agent: {
      async list() { return { data: [] } },
      async transform() { return { async dispose() {} } },
    },
    tool: {
      async transform(fn: (editor: unknown) => void) {
        fn({
          namespace() {},
          list: () => [],
          add(tool: { name: string; execute(input: unknown, ctx: unknown): Promise<{ output: unknown }> }) {
            tools.set(tool.name, tool)
          },
        })
        return { async dispose() {} }
      },
    },
    session: {
      async get(input: { sessionID: string }) { return { id: input.sessionID, metadata: {} } },
    },
    permission: {
      async hook(_name: string, cb: (event: { effect: string }) => void | Promise<void>) {
        evalHooks.push(cb)
        return { async dispose() {} }
      },
      async assert(input: unknown) {
        const ev = { ...(input as Record<string, unknown>), effect: "allow" }
        for (const cb of evalHooks) await cb(ev)
        if (ev.effect === "ask") asks.push(input)
      },
    },
    rpc: {
      async register() {
        return { events: { async emit() {} }, async dispose() {} }
      },
    },
  }
  const callCtx = (id: string) => ({ sessionID: "ses_1", agent: "build", messageID: "msg_1", id, signal: new AbortController().signal, progress: async () => {} })
  return { context, tools, asks, callCtx }
}

function baseHandlers(hooks: {
  sendCount?: () => void
  throwOnSend?: boolean
  secretSeen?: (secret: unknown) => void
  throwWithSecret?: string
  returnSecret?: string
} = {}): HandlerTable {
  return {
    status: {
      description: "Plugin status",
      input: { type: "object", properties: {}, additionalProperties: false },
      output: { type: "object" },
      async run() { return { ok: true } },
    },
    plan_send: {
      description: "Preview send",
      input: { type: "object", properties: { body: { type: "string" } }, required: ["body"], additionalProperties: false },
      output: { type: "object" },
      async run(input) {
        return { method: "commit_send", output: { body: input["body"] }, changes: [`Send ${String(input["body"])}`], trust: "untrusted" }
      },
    },
    commit_send: {
      description: "Commit send",
      input: { type: "object", properties: { planId: { type: "string" } }, required: ["planId"], additionalProperties: false },
      output: { type: "object" },
      async run() {
        hooks.sendCount?.()
        if (hooks.throwOnSend) throw new Error("network dropped")
        return { sent: true }
      },
    },
    plan_spend: {
      description: "Preview unknown spend",
      input: { type: "object", properties: {}, additionalProperties: false },
      output: { type: "object" },
      async run() {
        return { method: "commit_spend", output: { label: "run" }, cost: { kind: "unknown", unit: "credits", note: "depends on usage" }, trust: "untrusted" }
      },
    },
    commit_spend: {
      description: "Commit unknown spend",
      input: { type: "object", properties: { planId: { type: "string" } }, required: ["planId"], additionalProperties: false },
      output: { type: "object" },
      async run() {
        hooks.sendCount?.()
        return { ok: true }
      },
    },
    plan_secret: {
      description: "Preview secret",
      input: {
        type: "object",
        properties: { nested: { type: "object", properties: { pin: { type: "string", writeOnly: true } }, additionalProperties: false } },
        additionalProperties: false,
      },
      output: { type: "object" },
      async run(input) {
        const nested = input["nested"] as { pin?: string } | undefined
        return { method: "commit_secret", output: { label: "pin" }, ...(nested?.pin !== undefined ? { secret: { pin: nested.pin } } : {}) }
      },
    },
    commit_secret: {
      description: "Commit secret",
      input: { type: "object", properties: { planId: { type: "string" } }, required: ["planId"], additionalProperties: false },
      output: { type: "object" },
      async run(_input, call) {
        hooks.secretSeen?.(call.secret)
        if (hooks.throwWithSecret !== undefined) throw new Error(`bad secret ${hooks.throwWithSecret}`)
        if (hooks.returnSecret !== undefined) return { leaked: hooks.returnSecret }
        return { stored: true }
      },
    },
    direct_write: {
      description: "Direct write",
      input: {
        type: "object",
        properties: { nested: { type: "object", properties: { pin: { type: "string", writeOnly: true } }, additionalProperties: false } },
        additionalProperties: false,
      },
      output: { type: "object" },
      async run() { return { ok: true } },
    },
  }
}

describe("execution journal retention and secret handling", () => {
  test("deletes expired unused previews before recover(), clears plan_json on late commit, and removes bytes from sqlite/-wal/-shm", async () => {
    const tmp = tempDir()
    const marker = "EXPIRED_PREVIEW_MARKER_401"
    const lateMarker = "LATE_COMMIT_MARKER_402"
    let nowMs = 1_700_000_000_000
    try {
      const m = testManifest()
      const journal = openExecutionJournal({ path: tmp.path, now: () => nowMs })
      const recorded = journal.recordPlan({
        planId: "plan_old_expired",
        package: "demo",
        manifest: manifestHash(m),
        previewMethod: "plan_send",
        commitMethod: "commit_send",
        consumer: "build",
        account: "default",
        principal: null,
        effects: ["notify"],
        input: { body: marker },
        plan: { method: "commit_send", output: { body: marker } },
      })
      assert.equal(recorded.ok, true)
      journal.close()

      // Move past expiry; startup prune must delete the row before recover() can mark it failed.
      nowMs += 16 * 60_000
      const host = makeHost()
      const reg = await register(host.context as never, m, baseHandlers(), { execution: { path: tmp.path, now: () => nowMs } })
      try {
        const db = new DatabaseSync(tmp.path)
        const row = db.prepare("SELECT state FROM executions WHERE plan_id = ?").get("plan_old_expired")
        db.close()
        assert.equal(row, undefined, "expired unused preview must be deleted, not marked failed")
        assert.equal(journalBytesContain(tmp.path, marker), false)

        // Late commit clears plan_json and removes marker bytes from all journal files.
        const latePlan = (await host.tools.get("plan_send")!.execute({ body: lateMarker }, host.callCtx("p_late"))).output as { planId: string }
        assert.equal(journalBytesContain(tmp.path, lateMarker), true)
        nowMs += 16 * 60_000
        await assert.rejects(() => host.tools.get("commit_send")!.execute({ planId: latePlan.planId }, host.callCtx("c_late")), /PLAN_INVALID.*expired/i)
        const db2 = new DatabaseSync(tmp.path)
        const lateRow = db2.prepare("SELECT state, plan_json, plan_bytes FROM executions WHERE plan_id = ?").get(latePlan.planId) as { state: string; plan_json: string | null; plan_bytes: number }
        db2.close()
        assert.equal(lateRow.state, "failed")
        assert.equal(lateRow.plan_json, null)
        assert.equal(lateRow.plan_bytes, 0)
        assert.equal(journalBytesContain(tmp.path, lateMarker), false)
      } finally {
        await reg.dispose()
      }
    } finally {
      tmp.cleanup()
    }
  })

  test("clears plan_json on succeeded, failed and uncertain plans while keeping replay, status and unknown-cost replay working", async () => {
    const tmp = tempDir()
    const okMarker = "OK_PLAN_MARKER_501"
    const unkMarker = "UNCERTAIN_MARKER_502"
    let sends = 0
    try {
      const m = testManifest()
      const host = makeHost()
      const reg = await register(host.context as never, m, baseHandlers({ sendCount: () => { sends += 1 } }), { execution: { path: tmp.path } })
      try {
        const plan = (await host.tools.get("plan_send")!.execute({ body: okMarker }, host.callCtx("p1"))).output as { planId: string }
        assert.equal(journalBytesContain(tmp.path, okMarker), true)
        const first = (await host.tools.get("commit_send")!.execute({ planId: plan.planId }, host.callCtx("c1"))).output
        const replay = (await host.tools.get("commit_send")!.execute({ planId: plan.planId }, host.callCtx("c2"))).output
        assert.deepEqual(replay, first)
        assert.equal(sends, 1, "repeated commit must not re-run the handler")
        assert.equal(journalBytesContain(tmp.path, okMarker), false)

        // Unknown-cost plugin-local spending action replays cleanly even after plan_json is cleared.
        const spendPlan = (await host.tools.get("plan_spend")!.execute({}, host.callCtx("ps1"))).output as { planId: string }
        await host.tools.get("commit_spend")!.execute({ planId: spendPlan.planId }, host.callCtx("cs1"))
        const spendReplay = (await host.tools.get("commit_spend")!.execute({ planId: spendPlan.planId }, host.callCtx("cs2"))).output
        assert.deepEqual(spendReplay, { ok: true })
        assert.equal(sends, 2)
      } finally {
        await reg.dispose()
      }

      // Uncertain outcome clears plan_json and refuses replay.
      const host2 = makeHost()
      const reg2 = await register(host2.context as never, m, baseHandlers({ throwOnSend: true }), { execution: { path: tmp.path } })
      try {
        const plan = (await host2.tools.get("plan_send")!.execute({ body: unkMarker }, host2.callCtx("p2"))).output as { planId: string }
        await assert.rejects(() => host2.tools.get("commit_send")!.execute({ planId: plan.planId }, host2.callCtx("c3")), /UNAVAILABLE/)
        assert.equal(journalBytesContain(tmp.path, unkMarker), false)
        await assert.rejects(() => host2.tools.get("commit_send")!.execute({ planId: plan.planId }, host2.callCtx("c4")), /PLAN_USED/)
      } finally {
        await reg2.dispose()
      }
      if (existsSync(`${tmp.path}-wal`)) assert.equal(statSync(`${tmp.path}-wal`).size, 0, "WAL truncated on close")

      // Unref'd timer evicts a preview secret promptly at expiry without waiting for another call.
      const timerHost = makeHost()
      const timerReg = await register(timerHost.context as never, m, baseHandlers(), { execution: { path: tmp.path, planTtlMs: 80 } })
      try {
        const p = (await timerHost.tools.get("plan_secret")!.execute({ nested: { pin: "TIMER_EVICT_901" } }, timerHost.callCtx("ps_t"))).output as { planId: string }
        await new Promise((resolve) => setTimeout(resolve, 140))
        await assert.rejects(() => timerHost.tools.get("commit_secret")!.execute({ planId: p.planId }, timerHost.callCtx("cs_t")), /PLAN_INVALID/)
      } finally {
        await timerReg.dispose()
      }
    } finally {
      tmp.cleanup()
    }
  })

  test("uses secure_delete and does not block commits when another window holds a lock", async () => {
    const tmp = tempDir()
    try {
      const m = testManifest()
      const journal = openExecutionJournal({ path: tmp.path })
      const reader = new DatabaseSync(tmp.path)
      try {
        const recorded = journal.recordPlan({
          planId: "plan_lock",
          package: "demo",
          manifest: manifestHash(m),
          previewMethod: "plan_send",
          commitMethod: "commit_send",
          consumer: "build",
          account: "default",
          principal: null,
          effects: ["notify"],
          input: { body: "LOCK_TEST_601" },
          plan: { method: "commit_send", output: { body: "LOCK_TEST_601" } },
        })
        assert.equal(recorded.ok, true)
        reader.exec("BEGIN")
        reader.prepare("SELECT count(*) FROM executions").get()
        const reserved = journal.reserve("plan_lock", { package: "demo", manifest: manifestHash(m), previewMethod: "plan_send", commitMethod: "commit_send", consumer: "build", account: "default", principal: null })
        assert.equal(reserved.ok, true)
        if (!reserved.ok) return
        const claimed = journal.claim(reserved.reservation)
        assert.equal(claimed.ok && claimed.kind === "executing", true)
        if (!claimed.ok || claimed.kind !== "executing") return
        assert.equal(journal.beginDispatch(claimed.claim).ok, true)
        const started = Date.now()
        assert.equal(journal.complete(claimed.claim, { ok: true }).ok, true)
        const elapsed = Date.now() - started
        assert.ok(elapsed < 2_000, `complete() waited ${elapsed}ms for another connection's lock`)
        reader.exec("COMMIT")
        journal.close()
        assert.equal(journalBytesContain(tmp.path, "LOCK_TEST_601"), false, "deleted content is overwritten")
      } finally {
        reader.close()
        journal.close()
      }
    } finally {
      tmp.cleanup()
    }
  })

  test("keeps preview secret in memory only, delivers it once as call.secret, scrubs errors, and refuses after restart", async () => {
    const tmp = tempDir()
    const secret = "SECRET_NEVER_ON_DISK_701"
    const seen: unknown[] = []
    try {
      const m = testManifest()
      const host = makeHost()
      const reg = await register(host.context as never, m, baseHandlers({ secretSeen: (s) => seen.push(s) }), { execution: { path: tmp.path } })
      try {
        const preview = (await host.tools.get("plan_secret")!.execute({ nested: { pin: secret } }, host.callCtx("ps1"))).output as { planId: string }
        assert.equal(JSON.stringify(preview).includes(secret), false, "preview response must not contain secret")
        assert.equal(journalBytesContain(tmp.path, secret), false, "a preview secret stays out of sqlite, -wal and -shm")
        await host.tools.get("commit_secret")!.execute({ planId: preview.planId }, host.callCtx("cs1"))
        assert.deepEqual(seen, [{ pin: secret }])
        assert.equal(journalBytesContain(tmp.path, secret), false)

        // Commit error containing secret is scrubbed.
        const errHost = makeHost()
        const errReg = await register(errHost.context as never, m, baseHandlers({ throwWithSecret: secret }), { execution: { path: tmp.path } })
        try {
          const p = (await errHost.tools.get("plan_secret")!.execute({ nested: { pin: secret } }, errHost.callCtx("ps_e"))).output as { planId: string }
          await assert.rejects(
            () => errHost.tools.get("commit_secret")!.execute({ planId: p.planId }, errHost.callCtx("cs_e")),
            (err: Error) => {
              assert.equal(err.message.includes(secret), false, "secret must be scrubbed from errors")
              assert.match(err.message, /redacted/)
              return true
            },
          )
        } finally {
          await errReg.dispose()
        }

        // Returning a secret of 8+ chars (including newlines and quotes) succeeds with redaction; never becomes uncertain.
        const pemSecret = '-----BEGIN KEY-----\n"line1"\n-----END KEY-----'
        const leakHost = makeHost()
        const leakReg = await register(leakHost.context as never, m, baseHandlers({ returnSecret: pemSecret }), { execution: { path: tmp.path } })
        try {
          const p = (await leakHost.tools.get("plan_secret")!.execute({ nested: { pin: pemSecret } }, leakHost.callCtx("ps_l"))).output as { planId: string }
          const res = (await leakHost.tools.get("commit_secret")!.execute({ planId: p.planId }, leakHost.callCtx("cs_l"))).output as { leaked: string }
          assert.equal(res.leaked, "[redacted]")
          assert.equal(journalBytesContain(tmp.path, "line1"), false)
        } finally {
          await leakReg.dispose()
        }

        // Short strings (< 8 chars) inside secret do not falsely redact unrelated answer fields.
        const shortHost = makeHost()
        const shortReg = await register(shortHost.context as never, m, baseHandlers({ returnSecret: "console" }), { execution: { path: tmp.path } })
        try {
          const p = (await shortHost.tools.get("plan_secret")!.execute({ nested: { pin: "console" } }, shortHost.callCtx("ps_s"))).output as { planId: string }
          const res = (await shortHost.tools.get("commit_secret")!.execute({ planId: p.planId }, shortHost.callCtx("cs_s"))).output as { leaked: string }
          assert.equal(res.leaked, "console")
        } finally {
          await shortReg.dispose()
        }

        // Preview validation failure scrubs secret extracted before validation.
        const badPreviewHost = makeHost()
        const badPreviewHandlers: HandlerTable = {
          ...baseHandlers(),
          plan_secret: {
            description: "Invalid preview with secret",
            input: { type: "object", properties: {}, additionalProperties: false },
            output: { type: "object" },
            async run() {
              return { method: `wrong_${secret}`, secret }
            },
          },
        }
        const badPreviewReg = await register(badPreviewHost.context as never, m, badPreviewHandlers, { execution: { path: tmp.path } })
        try {
          await assert.rejects(
            () => badPreviewHost.tools.get("plan_secret")!.execute({}, badPreviewHost.callCtx("ps_bad")),
            (err: Error) => {
              assert.equal(err.message.includes(secret), false, "validation error must scrub preview secret")
              assert.match(err.message, /redacted/)
              return true
            },
          )
        } finally {
          await badPreviewReg.dispose()
        }
      } finally {
        await reg.dispose()
      }

      // Create a secret plan, restart (new register instance), then commit -> PLAN_INVALID.
      const before = makeHost()
      const regBefore = await register(before.context as never, m, baseHandlers(), { execution: { path: tmp.path } })
      const pending = (await before.tools.get("plan_secret")!.execute({ nested: { pin: secret } }, before.callCtx("ps_r"))).output as { planId: string }
      await regBefore.dispose()

      const after = makeHost()
      const regAfter = await register(after.context as never, m, baseHandlers(), { execution: { path: tmp.path } })
      try {
        await assert.rejects(() => after.tools.get("commit_secret")!.execute({ planId: pending.planId }, after.callCtx("cs_r")), /PLAN_INVALID.*Preview again/i)
      } finally {
        await regAfter.dispose()
      }
    } finally {
      tmp.cleanup()
    }
  })

  test("removes a preview secret of several lines, a long one and an overlapping one from errors, answers and the file", async () => {
    const key = "-----BEGIN KEY-----\nKEY_LINE_ONE_711\nKEY_LINE_TWO_712\n-----END KEY-----"
    const long = `LONG_HEAD_713${" x7".repeat(120)}`
    const pair = { user: "PAIR_USER_714", pair: "PAIR_USER_714:TAIL_715" }
    const cases: readonly [unknown, (secret: never) => unknown, readonly string[]][] = [
      [key, (secret) => { throw new Error(`bad ${String(secret)}`) }, ["KEY_LINE_ONE_711", "KEY_LINE_TWO_712"]],
      [key, (secret) => { throw new RegisterError(refusal("INPUT_INVALID", `bad ${String(secret)}`, "Fix it.")) }, ["KEY_LINE_ONE_711", "KEY_LINE_TWO_712"]],
      [long, (secret) => { throw new Error(`bad ${String(secret)}`) }, ["LONG_HEAD_713"]],
      [pair, (secret: { pair: string }) => ({ said: secret.pair }), ["PAIR_USER_714", "TAIL_715"]],
      ["AS_A_KEY_716", (secret) => ({ [String(secret)]: true }), ["AS_A_KEY_716"]],
    ]
    for (const [secret, commit, marks] of cases) {
      const tmp = tempDir()
      const host = makeHost()
      const base = baseHandlers()
      const reg = await register(host.context as never, testManifest(), {
        ...base,
        plan_secret: { ...base["plan_secret"]!, run: async () => ({ method: "commit_secret", trust: "untrusted", secret }) },
        commit_secret: { ...base["commit_secret"]!, run: async (_input, call) => commit(call.secret as never) },
      }, { execution: { path: tmp.path } })
      try {
        const plan = (await host.tools.get("plan_secret")!.execute({}, host.callCtx("p"))).output as { planId: string }
        const said = await host.tools.get("commit_secret")!.execute({ planId: plan.planId }, host.callCtx("c")).then((answer) => JSON.stringify(answer.output), (error: Error) => error.message)
        for (const mark of marks) {
          assert.equal(said.includes(mark), false, `${mark} in ${said}`)
          assert.equal(journalBytesContain(tmp.path, mark), false, `${mark} in the file`)
        }
      } finally {
        await reg.dispose()
        tmp.cleanup()
      }
    }
  })

  test("a preview keeps its method and trust, and secret: undefined is no secret", async () => {
    const tmp = tempDir()
    const host = makeHost()
    const base = baseHandlers()
    let secret: unknown = { mode: "commit_secret", from: "untrusted" }
    const reg = await register(host.context as never, testManifest(), {
      ...base,
      plan_secret: { ...base["plan_secret"]!, run: async () => ({ method: "commit_secret", trust: "untrusted", secret }) },
      commit_secret: { ...base["commit_secret"]!, run: async (_input, call) => ({ has: Object.hasOwn(call, "secret") }) },
    }, { execution: { path: tmp.path } })
    try {
      const plan = (await host.tools.get("plan_secret")!.execute({}, host.callCtx("p1"))).output as { planId: string; method: string; trust: string }
      assert.deepEqual([plan.method, plan.trust], ["commit_secret", "untrusted"])
      secret = undefined
      const none = (await host.tools.get("plan_secret")!.execute({}, host.callCtx("p2"))).output as { planId: string }
      assert.deepEqual((await host.tools.get("commit_secret")!.execute({ planId: none.planId }, host.callCtx("c2"))).output, { has: false })
    } finally {
      await reg.dispose()
      tmp.cleanup()
    }
  })

  test("redacts writeOnly fields via journal HMAC marker across plans, joinPlan and direct executions", () => {
    const schema = {
      type: "object",
      $defs: { secretLeaf: { type: "string", writeOnly: true } },
      properties: {
        name: { type: "string" },
        nested: {
          type: "object",
          properties: {
            pin: { $ref: "#/$defs/secretLeaf" },
            items: { type: "array", items: { type: "object", properties: { code: { type: "string", writeOnly: true } } } },
          },
        },
      },
    }
    const inputA = { name: "x", nested: { pin: "1111", items: [{ code: "aaaa" }] } }
    const inputB = { name: "x", nested: { pin: "2222", items: [{ code: "bbbb" }] } }

    const tmp = tempDir()
    try {
      const m = testManifest()
      const journal = openExecutionJournal({ path: tmp.path })
      // recordPlan and joinPlan agree on the inputSchema-redacted digest on one journal object.
      const rec = journal.recordPlan({
        planId: "plan_join_secret",
        package: "demo",
        manifest: manifestHash(m),
        previewMethod: "plan_secret",
        commitMethod: "commit_secret",
        consumer: "build",
        account: "default",
        principal: null,
        effects: ["local"],
        input: inputA,
        inputSchema: schema,
        plan: { method: "commit_secret", output: { label: "ok" } },
      })
      assert.equal(rec.ok, true)
      const joined = journal.joinPlan({
        planId: "plan_join_secret",
        package: "demo",
        manifest: manifestHash(m),
        previewMethod: "plan_secret",
        commitMethod: "commit_secret",
        consumer: "build",
        account: "default",
        principal: null,
        effects: ["local"],
        input: inputA,
        inputSchema: schema,
        plan: { method: "commit_secret", output: { label: "ok" } },
      }, { owner: "host" })
      assert.equal(joined.ok, true)

      const d1 = journal.beginDirect({
        authoritySource: "plugin-local",
        package: "demo",
        manifest: manifestHash(m),
        previewMethod: "direct_write",
        commitMethod: "direct_write",
        consumer: "build",
        account: "default",
        principal: null,
        effects: ["local"],
        input: inputA,
        inputSchema: schema,
      })
      const d2 = journal.beginDirect({
        authoritySource: "plugin-local",
        package: "demo",
        manifest: manifestHash(m),
        previewMethod: "direct_write",
        commitMethod: "direct_write",
        consumer: "build",
        account: "default",
        principal: null,
        effects: ["local"],
        input: inputB,
        inputSchema: schema,
      })
      assert.equal(d1.ok && d1.kind === "executing", true)
      assert.equal(d2.ok && d2.kind === "executing", true)
      if (!d1.ok || d1.kind !== "executing" || !d2.ok || d2.kind !== "executing") return
      const db = new DatabaseSync(tmp.path)
      const row1 = db.prepare("SELECT input_digest FROM executions WHERE plan_id = ?").get(d1.claim.planId) as { input_digest: string }
      const row2 = db.prepare("SELECT input_digest FROM executions WHERE plan_id = ?").get(d2.claim.planId) as { input_digest: string }
      db.close()
      assert.notEqual(row1.input_digest, row2.input_digest, "different writeOnly secrets must produce distinct digests")
      assert.notEqual(row1.input_digest, digestValue(inputA))

      // beginDirect with a grant, same operationId and different writeOnly secret refuses with PLAN_INVALID.
      const nowSec = Math.floor(Date.now() / 1000)
      const g1 = journal.beginDirect({
        authoritySource: "host",
        operationId: "op_secret_same",
        package: "demo",
        manifest: manifestHash(m),
        previewMethod: "direct_write",
        commitMethod: "direct_write",
        consumer: "build",
        account: "default",
        principal: { actor: { kind: "person", id: "alice" } },
        credential: "cred_1",
        policyVersion: "pol_1",
        authority: { id: "auth_1" },
        targets: { resource: "r1" },
        authorityExpiresAt: (nowSec + 60) * 1000,
        effects: ["local"],
        input: inputA,
        inputSchema: schema,
        grant: {
          aud: "demo",
          consumer: "build",
          capability: "direct_write",
          account: "default",
          act: "direct_write",
          digest: digestInput(inputA),
          manifest: manifestHash(m),
          scope: {},
          iat: nowSec,
          exp: nowSec + 60,
          jti: "jti_s1",
        },
      })
      assert.equal(g1.ok && g1.kind === "executing", true)
      assert.equal(journalBytesContain(tmp.path, digestInput(inputA)), false, "a receipt holds the digest of a writeOnly input under the journal's key")
      if (g1.ok && g1.kind === "executing") {
        assert.equal(journal.beginDispatch(g1.claim).ok, true)
        assert.equal(journal.complete(g1.claim, { set: 1 }).ok, true)
      }
      const g2 = journal.beginDirect({
        authoritySource: "host",
        operationId: "op_secret_same",
        package: "demo",
        manifest: manifestHash(m),
        previewMethod: "direct_write",
        commitMethod: "direct_write",
        consumer: "build",
        account: "default",
        principal: { actor: { kind: "person", id: "alice" } },
        credential: "cred_1",
        policyVersion: "pol_1",
        authority: { id: "auth_1" },
        targets: { resource: "r1" },
        authorityExpiresAt: (nowSec + 60) * 1000,
        effects: ["local"],
        input: inputB,
        inputSchema: schema,
        grant: {
          aud: "demo",
          consumer: "build",
          capability: "direct_write",
          account: "default",
          act: "direct_write",
          digest: digestInput(inputB),
          manifest: manifestHash(m),
          scope: {},
          iat: nowSec,
          exp: nowSec + 60,
          jti: "jti_s2",
        },
      })
      assert.equal(g2.ok, false, "same operationId with a different writeOnly secret must not replay the first result")
      if (!g2.ok) assert.equal(g2.code, "PLAN_INVALID")
      journal.close()
    } finally {
      tmp.cleanup()
    }
  })

  test("commits a normal plan after restart at 10 minutes asking once, and brings the file to layout version 1", async () => {
    const tmp = tempDir()
    const finishedMarker = "FINISHED_PLAN_MARKER_801"
    let nowMs = 1_700_000_000_000
    let sends = 0
    try {
      const m = testManifest()
      const h1 = makeHost()
      const r1 = await register(h1.context as never, m, baseHandlers(), { execution: { path: tmp.path, now: () => nowMs } })
      const plan = (await h1.tools.get("plan_send")!.execute({ body: "hello" }, h1.callCtx("p1"))).output as { planId: string }
      await r1.dispose()

      // A file at layout version 0, with a finished plan and an unused page.
      const seed = new DatabaseSync(tmp.path)
      seed.exec("PRAGMA secure_delete = OFF")
      seed.prepare("INSERT INTO executions (plan_id, package, manifest, preview_method, commit_method, consumer, account, principal_json, authority_json, targets_json, effects_json, input_digest, preview_digest, plan_json, plan_bytes, state, claim_epoch, dispatched, created_at, updated_at, expires_at) VALUES ('plan_finished', 'demo', ?, 'plan_send', 'commit_send', 'build', 'default', 'null', '{}', '{}', '[\"notify\"]', 'sha256:0', 'sha256:0', ?, ?, 'succeeded', 1, 1, ?, ?, ?)").run(
        manifestHash(m),
        JSON.stringify({ method: "commit_send", output: { body: finishedMarker } }),
        Buffer.byteLength(finishedMarker),
        nowMs,
        nowMs,
        nowMs + 10_000,
      )
      seed.prepare("INSERT INTO executions (plan_id, package, manifest, preview_method, commit_method, consumer, account, principal_json, authority_json, targets_json, effects_json, input_digest, preview_digest, plan_json, plan_bytes, state, claim_epoch, dispatched, created_at, updated_at, expires_at) VALUES ('plan_deleted', 'demo', ?, 'plan_send', 'commit_send', 'build', 'default', 'null', '{}', '{}', '[\"notify\"]', 'sha256:0', 'sha256:0', ?, ?, 'failed', 1, 0, ?, ?, ?)").run(
        manifestHash(m),
        JSON.stringify({ method: "commit_send", output: { body: "UNUSED_PAGE_MARKER_802" } }),
        24,
        nowMs,
        nowMs,
        nowMs + 10_000,
      )
      seed.exec("DELETE FROM executions WHERE plan_id = 'plan_deleted'")
      seed.exec("PRAGMA user_version = 0")
      seed.close()

      nowMs += 10 * 60_000
      const h2 = makeHost()
      const r2 = await register(Object.assign(Object.create(h2.context), { options: { access: "ask-changes" } }) as never, m, baseHandlers({ sendCount: () => { sends += 1 } }), { execution: { path: tmp.path, now: () => nowMs } })
      try {
        await h2.tools.get("commit_send")!.execute({ planId: plan.planId }, h2.callCtx("c1"))
        assert.equal(sends, 1)
        assert.equal(h2.asks.length, 1, "commit after restart must ask once")
        assert.equal(journalBytesContain(tmp.path, finishedMarker), false, "a finished plan holds no content at layout version 1")
        assert.equal(journalBytesContain(tmp.path, "UNUSED_PAGE_MARKER_802"), false, "the file has no unused pages at layout version 1")
        const checkUv = new DatabaseSync(tmp.path)
        assert.equal((checkUv.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 1)
        checkUv.close()
      } finally {
        await r2.dispose()
      }
    } finally {
      tmp.cleanup()
    }
  })

  test("works with a journal without planHasSecret, and joins writeOnly plans across two dist copies", async () => {
    const tmp = tempDir()
    try {
      const m = testManifest()
      // 1. A journal without planHasSecret: normal commits succeed, preview returning secret refuses clearly.
      const real = openExecutionJournal({ path: tmp.path })
      const plainJournal = { ...real } as Record<string, unknown>
      delete plainJournal["planHasSecret"]
      const hostOld = makeHost()
      const regOld = await register(hostOld.context as never, m, baseHandlers(), { execution: { journal: plainJournal as never } })
      try {
        const sendPlan = (await hostOld.tools.get("plan_send")!.execute({ body: "hi" }, hostOld.callCtx("op1"))).output as { planId: string }
        const sent = (await hostOld.tools.get("commit_send")!.execute({ planId: sendPlan.planId }, hostOld.callCtx("oc1"))).output
        assert.deepEqual(sent, { sent: true })
        await assert.rejects(
          () => hostOld.tools.get("plan_secret")!.execute({ nested: { pin: "OLD_JOURNAL_SECRET" } }, hostOld.callCtx("os1")),
          /UNAVAILABLE.*does not support in-memory preview secrets/i,
        )
      } finally {
        await regOld.dispose()
        real.close()
      }

      // 2. Two separate bundled dist/ copies sharing one journal object agree on writeOnly HMAC digests.
      const distSrc = join(process.cwd(), "dist")
      if (!existsSync(distSrc)) return
      const copyA = join(tmp.dir, "copy-a", "dist")
      const copyB = join(tmp.dir, "copy-b", "dist")
      cpSync(distSrc, copyA, { recursive: true })
      cpSync(distSrc, copyB, { recursive: true })
      const execA = (await import(pathToFileURL(join(copyA, "execution.js")).href)) as {
        openExecutionJournal: typeof openExecutionJournal
      }
      const regB = (await import(pathToFileURL(join(copyB, "register.js")).href)) as {
        register: typeof register
      }
      const sharedPath = join(tmp.dir, "shared.sqlite")
      const sharedJournal = execA.openExecutionJournal({ path: sharedPath })
      const actionSchema = {
        type: "object",
        properties: { nested: { type: "object", properties: { pin: { type: "string", writeOnly: true } }, additionalProperties: false } },
        additionalProperties: false,
      }
      const hB = makeHost()
      const rB = await regB.register(hB.context as never, m, baseHandlers(), { execution: { journal: sharedJournal } })
      try {
        const preview = (await hB.tools.get("plan_secret")!.execute({ nested: { pin: "TWO_COPY_PIN_999" } }, hB.callCtx("p_2c"))).output as { planId: string }
        const joined = sharedJournal.joinPlan(
          {
            planId: preview.planId,
            authoritySource: "plugin-local",
            package: "demo",
            plugin: "demo",
            manifest: manifestHash(m),
            action: "demo.secret",
            capability: "demo.commit_secret",
            previewMethod: "plan_secret",
            commitMethod: "commit_secret",
            consumer: "build",
            account: "default",
            principal: null,
            effects: ["local"],
            input: { nested: { pin: "TWO_COPY_PIN_999" } },
            inputSchema: actionSchema,
            plan: { method: "commit_secret", output: { label: "pin" } },
          },
          { owner: "host" },
        )
        assert.equal(joined.ok, true, "copy A joinPlan must match copy B recordPlan writeOnly HMAC digest")
        if (joined.ok) assert.equal(joined.joined, true)
      } finally {
        await rB.dispose()
        sharedJournal.close()
      }
    } finally {
      tmp.cleanup()
    }
  })
})
