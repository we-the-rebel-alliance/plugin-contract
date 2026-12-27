import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, test } from "node:test"
import { createAccountTelemetry } from "../src/accounts.ts"
import { createEventLog, validateEvent, type TelemetryEvent } from "../src/telemetry.ts"
import { manifest } from "./support/manifest.ts"

const temp = mkdtempSync(join(tmpdir(), "plugin-contract-accounts-telemetry-"))
after(() => rmSync(temp, { recursive: true, force: true }))

let logs = 0
const logPath = (): string => join(temp, `events-${++logs}.jsonl`)
const eventsOf = (path: string): TelemetryEvent[] => createEventLog({ path }).read()

describe("accounts: decision 0053 event envelope and plain acct subjects", () => {
  test("sign-in, sign-out and needs-sign-in each append one <name>@1 event with plain subjects.acct", () => {
    const path = logPath()
    const events = createAccountTelemetry(manifest(), { path, version: "1.2.3", deployment: "test" })
    const traceparent = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"

    events.record([{ alias: "work", state: "needs_sign_in", reason: "Not signed in yet." }])
    events.record([{ alias: "work", state: "ready", owner: { id: "mailto:ana@example.com", label: "Ana" } }], { traceparent })
    events.record([{ alias: "work", state: "needs_sign_in", reason: "The session expired." }])

    const written = eventsOf(path)
    assert.deepEqual(
      written.map((event) => event.type),
      ["account.needs_sign_in@1", "account.signed_in@1", "account.signed_out@1"],
    )
    for (const event of written) assert.equal(validateEvent(event).ok, true)

    assert.equal(written[0]!.source, "plugin://demo/1.2.3/test")
    assert.equal(written[0]!.data["account"], "work")
    assert.equal(written[0]!.data["state"], "needs_sign_in")
    assert.equal(written[0]!.data["reason"], "Not signed in yet.")
    assert.equal(written[0]!.subjects, undefined)

    assert.equal(written[1]!.data["state"], "ready")
    assert.equal(Object.hasOwn(written[1]!.data, "reason"), false)
    assert.deepEqual(written[1]!.subjects, { acct: "mailto:ana@example.com" })
    assert.equal(written[1]!.traceparent, traceparent)
    assert.equal(JSON.stringify(written[1]!).includes("Ana"), false, "owner label never reaches the event")

    assert.equal(written[2]!.data["state"], "needs_sign_in")
    assert.equal(written[2]!.data["reason"], "The session expired.")
  })

  test("a reason carrying a secret is screened out, and the event still says the state", () => {
    const path = logPath()
    const events = createAccountTelemetry(manifest(), { path })
    const key = `${["-----BEGIN", "PRIVATE", "KEY-----"].join(" ")}\n${"A".repeat(80)}\n${["-----END", "PRIVATE", "KEY-----"].join(" ")}`

    events.record([{ alias: "work", state: "needs_sign_in", reason: `the provider refused the key ${key}` }])

    const written = eventsOf(path)
    assert.equal(written.length, 1)
    assert.equal(written[0]!.type, "account.needs_sign_in@1")
    assert.equal(validateEvent(written[0]!).ok, true)
    assert.equal(written[0]!.data["reason"], "the provider refused the key [redacted]")
    const logText = readFileSync(path, "utf8")
    assert.equal(logText.includes("BEGIN PRIVATE KEY"), false)
    assert.equal(logText.includes("A".repeat(16)), false)
  })

  test("a token-shaped reason is redacted, not written", () => {
    const path = logPath()
    const events = createAccountTelemetry(manifest(), { path })
    const token = ["ghp", "abcdefghijklmnop1234"].join("_")

    events.record([{ alias: "work", state: "needs_sign_in", reason: `the token ${token} was refused` }])

    const written = eventsOf(path)
    assert.equal(written.length, 1)
    assert.equal(validateEvent(written[0]!).ok, true)
    assert.equal(readFileSync(path, "utf8").includes(token), false)
    assert.match(String(written[0]!.data["reason"]), /…/)
  })

  test("a repeated state writes nothing new, even when its reason changes", () => {
    const path = logPath()
    const events = createAccountTelemetry(manifest(), { path })

    events.record([{ alias: "work", state: "ready" }])
    events.record([{ alias: "work", state: "ready", reason: "still ready" }])
    events.record([{ alias: "work", state: "needs_sign_in", reason: "The session expired." }])
    events.record([{ alias: "work", state: "needs_sign_in", reason: "The provider then refused the refresh." }])

    assert.deepEqual(
      eventsOf(path).map((event) => event.type),
      ["account.signed_in@1", "account.signed_out@1"],
    )
  })

  test("each alias is tracked on its own", () => {
    const path = logPath()
    const events = createAccountTelemetry(manifest(), { path })

    events.record([
      { alias: "work", state: "ready" },
      { alias: "personal", state: "needs_sign_in" },
    ])
    events.record([
      { alias: "work", state: "ready" },
      { alias: "personal", state: "ready" },
    ])

    const written = eventsOf(path)
    assert.deepEqual(
      written.map((event) => [event.data["account"], event.type]),
      [
        ["work", "account.signed_in@1"],
        ["personal", "account.needs_sign_in@1"],
        ["personal", "account.signed_in@1"],
      ],
    )
  })

  test("an error state writes no account event, and a later ready state still signs in", () => {
    const path = logPath()
    const events = createAccountTelemetry(manifest(), { path })

    events.record([{ alias: "work", state: "error", reason: "the provider is unavailable" }])
    assert.deepEqual(eventsOf(path), [])
    events.record([{ alias: "work", state: "ready" }])
    assert.deepEqual(
      eventsOf(path).map((event) => event.type),
      ["account.signed_in@1"],
    )
  })

  test("an error between two states does not replace the remembered sign-in state", () => {
    const path = logPath()
    const events = createAccountTelemetry(manifest(), { path })

    events.record([{ alias: "work", state: "ready" }])
    events.record([{ alias: "work", state: "error", reason: "the provider timed out" }])
    events.record([{ alias: "work", state: "ready" }])
    events.record([{ alias: "work", state: "error", reason: "the provider timed out" }])
    events.record([{ alias: "work", state: "needs_sign_in", reason: "The session expired." }])
    events.record([{ alias: "work", state: "error", reason: "the provider timed out" }])
    events.record([{ alias: "work", state: "ready" }])

    assert.deepEqual(
      eventsOf(path).map((event) => event.type),
      ["account.signed_in@1", "account.signed_out@1", "account.signed_in@1"],
    )
  })

  test("an unwritable log leaves the status answer unchanged", () => {
    const blocked = join(temp, "not-a-directory")
    writeFileSync(blocked, "a file, not a directory")
    const events = createAccountTelemetry(manifest(), { path: join(blocked, "events.jsonl") })

    assert.doesNotThrow(() => events.record([{ alias: "work", state: "ready" }]))
  })
})
