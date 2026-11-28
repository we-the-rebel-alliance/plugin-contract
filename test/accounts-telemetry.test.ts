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
const field = (event: TelemetryEvent, name: string): unknown => event.data[name]?.value

describe("accounts: the event envelope", () => {
  test("a sign-in, a sign-out and a needs-sign-in each append one valid event of their catalogue type", () => {
    const path = logPath()
    const events = createAccountTelemetry(manifest(), { path, version: "1.2.3", deployment: "test" })

    events.record([{ alias: "work", state: "needs_sign_in", reason: "Not signed in yet." }])
    events.record([{ alias: "work", state: "ready", owner: { id: "mailto:ana@example.com", label: "Ana" } }])
    events.record([{ alias: "work", state: "needs_sign_in", reason: "The session expired." }])

    const written = eventsOf(path)
    assert.deepEqual(written.map((event) => event.type), ["account.needs_sign_in.v1", "account.signed_in.v1", "account.signed_out.v1"])
    for (const event of written) assert.equal(validateEvent(event).ok, true)

    assert.equal(written[0]!.source, "plugin://demo/1.2.3/test")
    assert.equal(field(written[0]!, "account"), "work")
    assert.equal(field(written[0]!, "state"), "needs_sign_in")
    assert.equal(field(written[0]!, "reason"), "Not signed in yet.")
    assert.equal(written[0]!.subject, undefined)

    assert.equal(field(written[1]!, "state"), "ready")
    assert.equal(Object.hasOwn(written[1]!.data, "reason"), false, "a ready account carries no reason")
    assert.match(written[1]!.subject ?? "", /^person=person_[0-9a-f]{32}$/)
    assert.equal((written[1]!.subject ?? "").includes("ana"), false, "the owner id is a pseudonym, never an address")
    assert.equal((written[1]!.subject ?? "").includes("Ana"), false, "the owner label never reaches the event")

    assert.equal(field(written[2]!, "state"), "needs_sign_in")
    assert.equal(field(written[2]!, "reason"), "The session expired.")
  })

  test("a reason carrying a secret is screened out, and the event still says the state", () => {
    const path = logPath()
    const events = createAccountTelemetry(manifest(), { path })
    const key = `-----BEGIN PRIVATE KEY-----\n${"A".repeat(80)}\n-----END PRIVATE KEY-----`

    events.record([{ alias: "work", state: "needs_sign_in", reason: `the provider refused the key ${key}` }])

    const written = eventsOf(path)
    assert.equal(written.length, 1)
    assert.equal(written[0]!.type, "account.needs_sign_in.v1")
    assert.equal(validateEvent(written[0]!).ok, true)
    assert.equal(field(written[0]!, "reason"), "redacted")
    assert.equal(readFileSync(path, "utf8").includes("BEGIN PRIVATE KEY"), false)
  })

  test("a token-shaped reason is redacted, not written", () => {
    const path = logPath()
    const events = createAccountTelemetry(manifest(), { path })
    const token = "ghp_abcdefghijklmnop1234"

    events.record([{ alias: "work", state: "needs_sign_in", reason: `the token ${token} was refused` }])

    const written = eventsOf(path)
    assert.equal(written.length, 1)
    assert.equal(validateEvent(written[0]!).ok, true)
    assert.equal(readFileSync(path, "utf8").includes(token), false)
    assert.match(String(field(written[0]!, "reason")), /…/)
  })

  test("a repeated state writes nothing new, even when its reason changes", () => {
    const path = logPath()
    const events = createAccountTelemetry(manifest(), { path })

    events.record([{ alias: "work", state: "ready" }])
    events.record([{ alias: "work", state: "ready", reason: "still ready" }])
    events.record([{ alias: "work", state: "needs_sign_in", reason: "The session expired." }])
    events.record([{ alias: "work", state: "needs_sign_in", reason: "The provider then refused the refresh." }])

    assert.deepEqual(eventsOf(path).map((event) => event.type), ["account.signed_in.v1", "account.signed_out.v1"])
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
    assert.deepEqual(written.map((event) => [field(event, "account"), event.type]), [
      ["work", "account.signed_in.v1"],
      ["personal", "account.needs_sign_in.v1"],
      ["personal", "account.signed_in.v1"],
    ])
  })

  test("an error state writes no account event, and a later ready state still signs in", () => {
    const path = logPath()
    const events = createAccountTelemetry(manifest(), { path })

    events.record([{ alias: "work", state: "error", reason: "the provider is unavailable" }])
    assert.deepEqual(eventsOf(path), [])
    events.record([{ alias: "work", state: "ready" }])
    assert.deepEqual(eventsOf(path).map((event) => event.type), ["account.signed_in.v1"])
  })

  test("an unwritable log leaves the status answer unchanged", () => {
    const blocked = join(temp, "not-a-directory")
    writeFileSync(blocked, "a file, not a directory")
    const events = createAccountTelemetry(manifest(), { path: join(blocked, "events.jsonl") })

    assert.doesNotThrow(() => events.record([{ alias: "work", state: "ready" }]))
  })
})
