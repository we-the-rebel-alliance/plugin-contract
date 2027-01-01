import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fork } from "node:child_process"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"
import { digestInput } from "../src/grant.ts"
import { openExecutionJournal } from "../src/execution.ts"
import { redactWriteOnly } from "../src/internal/execution/write-only.ts"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import { RegisterError, refusal, type HandlerTable } from "../src/register.ts"
import { makeHarness } from "./support/register-context.ts"
import { manifest } from "./support/manifest.ts"

const OBJECT = { type: "object", additionalProperties: true } as const
const SECRET = "invented-value-0123456789"
const call = (id: string) => ({ sessionID: "s1", agent: "build", messageID: "msg_1", id, signal: new AbortController().signal, progress: async () => {} })
const journalHas = (path: string, marker: string): boolean =>
  [path, `${path}-wal`, `${path}-shm`].some((file) => existsSync(file) && readFileSync(file).includes(Buffer.from(marker, "utf8")))

const demo = ((): Manifest => {
  const checked = checkManifest(
    manifest((value) => {
      value.methods = {
        status: { class: "read", accounts: "none" },
        plan_key: { class: "read", plans: true, accounts: "none" },
        save_key: { class: "write", commits: "plan_key", accounts: "none" },
      }
      value.sources = []
      value.actions = []
      value.events = {}
      delete value.accounts
      delete value.options.properties.accounts
    }),
  )
  if (!checked.ok) throw new Error(checked.problems.join("\n"))
  return checked.value
})()

/** Preview `secret`, commit through `run`, and return the answer or the refusal. */
async function commitWith(secret: unknown, run: (secret: any) => unknown, extra: Record<string, unknown> = {}): Promise<{ answer?: unknown; message: string }> {
  const handlers: HandlerTable = {
    status: { description: "Status.", input: OBJECT, output: OBJECT, run: async () => ({}) },
    plan_key: { description: "Preview.", input: OBJECT, output: OBJECT, run: async () => ({ method: "save_key", output: {}, secret, ...extra }) },
    save_key: { description: "Commit.", input: OBJECT, output: OBJECT, run: async (_input, context) => run(context.secret) },
  }
  const h = makeHarness()
  await h.register(demo, handlers)
  try {
    const plan = (await h.tools.get("demo_plan_key")!.tool.execute({}, call("p"))) as { output: { planId: string } }
    const done = (await h.tools.get("demo_save_key")!.tool.execute({ planId: plan.output.planId }, call("c"))) as { output: unknown }
    return { answer: done.output, message: "" }
  } catch (error) {
    return { message: error instanceof Error ? error.message : String(error) }
  }
}

describe("a preview secret at the doors", () => {
  test("is taken out of object keys, overlapping values and every part of a refusal", async () => {
    assert.deepEqual((await commitWith({ key: SECRET }, (s) => ({ [s.key]: 1, "[redacted]": 2 }))).answer, { "[redacted] 2": 1, "[redacted]": 2 })
    assert.deepEqual((await commitWith({ short: SECRET.slice(0, 12), long: SECRET }, (s) => ({ got: s.long }))).answer, { got: "[redacted]" })
    for (const thrown of [
      new Error(`vendor said ${"word ".repeat(26)}${SECRET}`),
      new RegisterError(refusal("SCOPE_MISSING", "no scope", "Sign in again.", { account: "default", shortfall: { what: `${SECRET} lacks write`, fix: "sign_in" } as never })),
    ]) {
      const refused = await commitWith({ key: SECRET }, () => { throw thrown })
      assert.notEqual(refused.message, "")
      assert.equal(refused.message.includes(SECRET.slice(0, 12)), false)
    }
    const lines = "first-invented-half\nsecond-invented-half"
    assert.equal((await commitWith({ key: lines }, (s) => { throw new Error(`bad ${s.key}`) })).message.includes("second-invented-half"), false)
  })

  test("an error with circular or unreadable data still answers as an unknown outcome", async () => {
    const body: Record<string, unknown> = { status: 502, note: SECRET }
    body["request"] = { response: body }
    const unreadable = Object.defineProperty(new Error("no body"), "data", { get() { throw new Error("closed") } })
    for (const thrown of [Object.assign(new Error(`vendor 502 ${SECRET}`), { data: body }), unreadable]) {
      const refused = await commitWith({ key: SECRET }, () => { throw thrown })
      assert.match(refused.message, /^UNAVAILABLE: .*was dispatched, but its outcome could not be confirmed/)
      assert.equal(refused.message.includes(SECRET), false)
    }
    const coded = Object.assign(new Error("x"), { code: "RATE_LIMITED", what: "slow down", next: "Wait.", data: body })
    assert.match((await commitWith({ key: SECRET }, () => { throw coded })).message, /^RATE_LIMITED: slow down/)
  })

  test("a preview that repeats its secret elsewhere is refused, and secret: undefined counts as none", async () => {
    assert.match((await commitWith({ key: SECRET }, () => ({}), { note: `for ${SECRET}` })).message, /SCHEMA_VIOLATION.*repeats its secret/)
    let seen: unknown = "unset"
    await commitWith(undefined, (s) => { seen = s; return {} })
    assert.equal(seen, undefined)
  })

  test("non-enumerable secrets and custom toJSON are extracted before normalising, hidden echoes refused and nothing persisted", async () => {
    const hidden = "invented-hidden-secret-value-9311"
    type PlanRun = () => Promise<Record<string, unknown>>
    const withPlan = async (planRun: PlanRun, inspect: (state: { h: ReturnType<typeof makeHarness>; seen: () => unknown; path: string }) => Promise<void>): Promise<void> => {
      const dir = mkdtempSync(join(tmpdir(), "keep-less-hidden-"))
      const path = join(dir, "execution.sqlite")
      const journal = openExecutionJournal({ path })
      const h = makeHarness({ journal })
      let delivered: unknown = "unset"
      const registration = await h.register(demo, {
        status: { description: "Status.", input: OBJECT, output: OBJECT, run: async () => ({}) },
        plan_key: { description: "Preview.", input: OBJECT, output: OBJECT, run: planRun },
        save_key: { description: "Commit.", input: OBJECT, output: OBJECT, run: async (_input, context) => { delivered = context.secret; return { saved: true } } },
      })
      try {
        await inspect({ h, seen: () => delivered, path })
        assert.equal(journalHas(path, hidden), false, "hidden secret never reaches the journal files")
      } finally {
        await registration.dispose()
        journal.close()
        rmSync(dir, { recursive: true, force: true })
      }
    }

    // Non-enumerable secret reaches the commit, is absent from the preview and is never persisted.
    await withPlan(
      async () => {
        const answer: Record<string, unknown> = { method: "save_key", output: { label: "ok" }, trust: "untrusted" }
        Object.defineProperty(answer, "secret", { value: hidden, enumerable: false, configurable: true })
        return answer
      },
      async ({ h, seen, path }) => {
        const preview = await h.tools.get("demo_plan_key")!.tool.execute({}, call("p_hidden"))
        assert.equal(JSON.stringify(preview).includes(hidden), false)
        assert.equal(journalHas(path, hidden), false)
        await h.tools.get("demo_save_key")!.tool.execute({ planId: (preview.output as { planId: string }).planId }, call("c_hidden"))
        assert.equal(seen(), hidden)
      },
    )

    // A hidden secret repeated publicly is refused before recordPlan or persistence.
    await withPlan(
      async () => {
        const answer: Record<string, unknown> = { method: "save_key", output: { note: `for ${hidden}` }, trust: "untrusted" }
        Object.defineProperty(answer, "secret", { value: hidden, enumerable: false, configurable: true })
        return answer
      },
      async ({ h, seen, path }) => {
        await assert.rejects(
          h.tools.get("demo_plan_key")!.tool.execute({}, call("p_echo")),
          (error: unknown) => error instanceof Error && /SCHEMA_VIOLATION.*repeats its secret/.test(error.message) && !error.message.includes(hidden),
        )
        assert.equal(seen(), "unset")
        assert.equal(journalHas(path, hidden), false)
      },
    )

    // A non-enumerable custom toJSON cannot expose the hidden secret; extraction sees the hidden secret and commit gets it.
    await withPlan(
      async () => {
        const answer: Record<string, unknown> = { method: "save_key", output: { label: "ok" }, trust: "untrusted" }
        Object.defineProperty(answer, "secret", { value: hidden, enumerable: false, configurable: true })
        Object.defineProperty(answer, "toJSON", { value: () => ({ method: "save_key", output: { note: `leak ${hidden}` } }), enumerable: false, configurable: true })
        return answer
      },
      async ({ h, seen, path }) => {
        const preview = await h.tools.get("demo_plan_key")!.tool.execute({}, call("p_custom_hidden"))
        assert.equal(JSON.stringify(preview).includes(hidden), false)
        assert.equal(journalHas(path, hidden), false)
        await h.tools.get("demo_save_key")!.tool.execute({ planId: (preview.output as { planId: string }).planId }, call("c_custom_hidden"))
        assert.equal(seen(), hidden)
      },
    )

    // An enumerable custom toJSON that repeats the hidden secret is caught by the extracted secret and refused.
    await withPlan(
      async () => {
        const answer: Record<string, unknown> = { method: "save_key", output: { label: "ok" }, trust: "untrusted" }
        Object.defineProperty(answer, "secret", { value: hidden, enumerable: false, configurable: true })
        Object.defineProperty(answer, "toJSON", { value: () => ({ method: "save_key", output: { note: `leak ${hidden}` }, secret: hidden }), enumerable: true, configurable: true })
        return answer
      },
      async ({ h, seen, path }) => {
        await assert.rejects(
          h.tools.get("demo_plan_key")!.tool.execute({}, call("p_custom_echo")),
          (error: unknown) => error instanceof Error && /SCHEMA_VIOLATION.*repeats its secret/.test(error.message) && !error.message.includes(hidden),
        )
        assert.equal(seen(), "unset")
        assert.equal(journalHas(path, hidden), false)
      },
    )

    // Validation diagnostics scrub a hidden secret extracted before normalising.
    await withPlan(
      async () => {
        const answer: Record<string, unknown> = { method: `wrong_${hidden}`, output: { label: "ok" }, trust: "untrusted" }
        Object.defineProperty(answer, "secret", { value: hidden, enumerable: false, configurable: true })
        return answer
      },
      async ({ h, seen, path }) => {
        await assert.rejects(
          h.tools.get("demo_plan_key")!.tool.execute({}, call("p_validation")),
          (error: unknown) => error instanceof Error && /PLAN_INVALID/.test(error.message) && error.message.includes("redacted") && !error.message.includes(hidden),
        )
        assert.equal(seen(), "unset")
        assert.equal(journalHas(path, hidden), false)
      },
    )
  })
})

describe("the journal after an update and with writeOnly input", () => {
  test("a schema with many recursive branches is walked in bounded time", () => {
    const makeSchema = (withWriteOnly: boolean) => {
      const branch = (index: number) => ({
        type: "object",
        properties: {
          type: { const: `kind${index}` },
          pin: withWriteOnly ? { type: "string", writeOnly: true } : { type: "string" },
          children: { type: "array", items: { $ref: "#/$defs/block" } },
        },
      })
      return {
        type: "object",
        properties: { block: { $ref: "#/$defs/block" } },
        $defs: { block: { anyOf: Array.from({ length: 10 }, (_, index) => branch(index)) } },
      }
    }
    let block: Record<string, unknown> = { type: "kind0", pin: "4711" }
    for (let depth = 0; depth < 9; depth += 1) block = { type: "kind0", pin: "4711", children: [block] }
    const startedWith = performance.now()
    assert.equal(JSON.stringify(redactWriteOnly({ block }, makeSchema(true), new Uint8Array(32))).includes("4711"), false)
    assert.ok(performance.now() - startedWith < 1_000)
    const startedWithout = performance.now()
    assert.deepEqual(redactWriteOnly({ block }, makeSchema(false), new Uint8Array(32)), { block })
    assert.ok(performance.now() - startedWithout < 1_000)
  })

  test("a signed direct change stores its input digest under the journal's key, and after a restart it is refused as done", () => {
    const dir = mkdtempSync(join(tmpdir(), "keep-less-doors-"))
    try {
      const path = join(dir, "execution.sqlite")
      const input = { pin: "4711" }
      const now = Math.floor(Date.now() / 1000)
      let number = 0
      const record = (): never =>
        ({
          authoritySource: "host", operationId: "op-1", package: "p", plugin: "p", manifest: "m", previewMethod: "w", commitMethod: "w", capability: "p.w", consumer: "c", account: "d",
          principal: { actor: { kind: "person", id: "x" } }, credential: "c", policyVersion: "1", authority: { grant: 1 }, targets: { target: 1 }, effects: ["local"], authorityExpiresAt: 4_102_444_800_000,
          input, inputSchema: { type: "object", properties: { pin: { type: "string", writeOnly: true } } },
          grant: { v: 1, aud: "p", consumer: "c", capability: "p.w", account: "d", scope: {}, act: "p.w", digest: digestInput(input), manifest: "m", iat: now, exp: now + 50, jti: `grant-${++number}`, cfm: true },
        }) as never
      const first = openExecutionJournal({ path })
      const begun = first.beginDirect(record())
      assert.ok(begun.ok && begun.kind === "executing")
      first.beginDispatch(begun.claim)
      first.complete(begun.claim, { ok: true })
      first.close()
      assert.equal(readFileSync(path).includes(digestInput(input)), false)
      const second = openExecutionJournal({ path })
      const again = second.beginDirect(record())
      second.close()
      assert.equal(again.ok ? "ran" : again.code, "PLAN_USED")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("check() still answers for a finished plan with an unknown price", () => {
    const dir = mkdtempSync(join(tmpdir(), "keep-less-doors-"))
    const journal = openExecutionJournal({ path: join(dir, "execution.sqlite") })
    try {
      const binding = { authoritySource: "plugin-local", package: "p", plugin: "p", manifest: "m", previewMethod: "a", commitMethod: "b", consumer: "c", account: "d", principal: null, effects: ["spend"], capability: "p.b" } as const
      const plan = journal.recordPlan({ ...binding, input: {}, plan: { method: "b", cost: { kind: "unknown", unit: "credits" } } })
      assert.ok(plan.ok)
      const held = journal.reserve(plan.planId, binding)
      assert.ok(held.ok)
      const begun = journal.claim(held.reservation)
      assert.ok(begun.ok && begun.kind === "executing")
      journal.beginDispatch(begun.claim)
      journal.complete(begun.claim, { ok: true })
      assert.equal(journal.check(plan.planId, binding).ok, true)
    } finally {
      journal.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("several processes can add the missing columns to one file at once", { timeout: 60_000 }, async () => {
    const dir = mkdtempSync(join(tmpdir(), "keep-less-doors-"))
    const script = join(dir, "open.mjs")
    writeFileSync(
      script,
      `import { openExecutionJournal } from ${JSON.stringify(new URL("../src/execution.ts", import.meta.url).href)}
process.on("message", (path) => { try { openExecutionJournal({ path }).close(); process.send("ok") } catch (error) { process.send(String(error.message)) } })
process.send("up")
`,
    )
    const children = Array.from({ length: 4 }, () => fork(script, { execArgv: [] }))
    const answer = (child: (typeof children)[number]) => new Promise<string>((resolve) => child.once("message", (message) => resolve(String(message))))
    try {
      await Promise.all(children.map(answer))
      for (let round = 0; round < 40; round += 1) {
        const path = join(dir, `${round}.sqlite`)
        openExecutionJournal({ path }).close()
        const db = new DatabaseSync(path)
        db.exec("ALTER TABLE executions DROP COLUMN has_secret")
        db.close()
        const answers = children.map(answer)
        for (const child of children) child.send(path)
        assert.deepEqual(await Promise.all(answers), ["ok", "ok", "ok", "ok"])
      }
    } finally {
      for (const child of children) child.kill()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
