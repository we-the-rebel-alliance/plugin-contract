import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"
import { digestInput } from "../src/grant/input.ts"
import { openExecutionJournal } from "../src/internal/execution/journal.ts"
import { redactWriteOnly, WRITE_ONLY_MARKER_PREFIX } from "../src/internal/execution/write-only.ts"

const PIN = { type: "string", writeOnly: true }
const NOW = 1_800_000_000_000
const binding = {
  authoritySource: "host" as const,
  operationId: "op:pin",
  package: "demo",
  plugin: "demo",
  manifest: `sha256:${"0".repeat(64)}`,
  previewMethod: "set_pin",
  commitMethod: "set_pin",
  capability: "demo.set_pin",
  consumer: "app",
  account: "work",
  principal: { actor: { kind: "person", id: "ana" } },
  authorityExpiresAt: NOW + 86_400_000,
  effects: ["notify"] as const,
}
const input = { pin: "4711" }
const inputSchema = { type: "object", properties: { pin: PIN } }
const grant = (jti: string) => ({ aud: "demo", consumer: "app", capability: "demo.set_pin", account: "work", act: "demo.set_pin", digest: digestInput(input), manifest: binding.manifest, scope: {}, iat: NOW / 1000, exp: NOW / 1000 + 60, jti, cfm: true as const })

const withFile = async (run: (path: string) => void | Promise<void>): Promise<void> => {
  const directory = mkdtempSync(join(tmpdir(), "kit-write-only-"))
  try {
    await run(join(directory, "execution.sqlite"))
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

describe("writeOnly inputs and the execution journal", () => {
  test("an input whose schema marks a field anywhere counts only as one keyed marker", () => {
    const key = new Uint8Array(32)
    for (const schema of [
      { properties: { pin: PIN } },
      { $defs: { pin: PIN }, properties: { pin: { $ref: "#/$defs/pin" } } },
      { dependencies: { pin: { properties: { pin: PIN } } } },
      { properties: { list: { type: "array", contains: PIN } } },
      { propertyNames: PIN },
      { patternProperties: { "^\\p{L}$": PIN } },
    ]) {
      const marker = redactWriteOnly(input, schema, key)
      assert.equal(typeof marker === "string" && marker.startsWith(WRITE_ONLY_MARKER_PREFIX), true, JSON.stringify(schema))
      assert.notEqual(marker, redactWriteOnly({ pin: "4712" }, schema, key))
      assert.notEqual(marker, redactWriteOnly(input, schema, new Uint8Array(32).fill(1)))
    }
    assert.equal(redactWriteOnly(input, { properties: { pin: { type: "string" } } }, key), input)
  })

  test("a recursive schema costs no more than its own size", () => {
    const node = { anyOf: [{ properties: { a: { $ref: "#/$defs/node" } } }, { properties: { a: { $ref: "#/$defs/node" }, b: {} } }] }
    let value: unknown = 1
    for (let depth = 0; depth < 200; depth++) value = { a: value }
    const started = performance.now()
    assert.equal(redactWriteOnly(value, { $defs: { node }, $ref: "#/$defs/node" }, new Uint8Array(32)), value)
    assert.ok(performance.now() - started < 200)
  })

  test("a signed direct call stores its input digest under the journal's key, and another journal object never runs it again", async () => {
    await withFile((path) => {
      const first = openExecutionJournal({ path, now: () => NOW })
      const begun = first.beginDirect({ ...binding, input, inputSchema, grant: grant("g1") })
      assert.ok(begun.ok && begun.kind === "executing")
      assert.equal(first.beginDispatch(begun.claim).ok, true)
      const db = new DatabaseSync(path)
      const rows = JSON.stringify([db.prepare("SELECT * FROM grant_uses").all(), db.prepare("SELECT * FROM executions").all()])
      db.close()
      assert.equal(rows.includes(digestInput(input).replace("sha256:", "")), false)
      assert.equal(first.complete(begun.claim, { set: true }).ok, true)
      const replay = first.beginDirect({ ...binding, input, inputSchema, grant: grant("g2") })
      assert.equal(replay.ok && replay.kind, "replayed")
      first.close()
      const second = openExecutionJournal({ path, now: () => NOW })
      const again = second.beginDirect({ ...binding, input, inputSchema, grant: grant("g3") })
      assert.equal(again.ok ? "ran" : again.code, "PLAN_USED")
      second.close()
    })
  })

  test("two processes add the missing column to one file at the same moment", { timeout: 60_000 }, async () => {
    const source = `const { openExecutionJournal } = await import(${JSON.stringify(new URL("../src/internal/execution/journal.ts", import.meta.url).href)}); while (Date.now() < Number(process.argv[2])); openExecutionJournal({ path: process.argv[1] }).close()`
    for (let round = 0; round < 5; round++) {
      await withFile(async (path) => {
        openExecutionJournal({ path }).close()
        const db = new DatabaseSync(path)
        db.exec("ALTER TABLE executions DROP COLUMN has_secret")
        db.exec("PRAGMA user_version = 0")
        db.close()
        const at = String(Date.now() + 1_500)
        const codes = await Promise.all([0, 1, 2].map(() => new Promise((done) => spawn(process.execPath, ["--input-type=module", "-e", source, path, at], { stdio: "ignore" }).on("close", done))))
        assert.deepEqual(codes, [0, 0, 0])
      })
    }
  })
})
