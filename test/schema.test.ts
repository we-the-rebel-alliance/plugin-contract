// The schema bundle: every schema the package publishes, and the facts a plugin derives in code.
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { AUDIT_SCHEMA } from "../src/audit.ts"
import { EVENT_SCHEMA, makeEvent, PAGE_SCHEMA, REMOVAL_SCHEMA } from "../src/events.ts"
import { HINT_SCHEMA } from "../src/hints.ts"
import { MANIFEST_SCHEMA } from "../src/manifest.ts"
import { OUTPUTS } from "../src/outputs.ts"
import { FACT_SCHEMAS } from "../src/internal/schema/facts.ts"
import { SCHEMAS } from "../src/schemas.ts"
import { TELEMETRY_EVENT_SCHEMA } from "../src/telemetry.ts"

describe("the published schema bundle", () => {
  test("every schema has a name a file can carry, and a JSON Schema", () => {
    assert.ok(SCHEMAS.length > 0)
    const names = SCHEMAS.map((schema) => schema.name)
    assert.equal(new Set(names).size, names.length)
    for (const schema of SCHEMAS) {
      assert.match(schema.name, /^[a-z][a-z0-9.-]*$/)
      assert.equal(typeof schema.jsonSchema(), "object")
    }
  })

  test("the manifest, the events, the output shapes, the facts, the hint file, the audit report and the telemetry schemas are the bundle", () => {
    const names = new Set(SCHEMAS.map((schema) => schema.name))
    assert.ok(names.has("events.event"))
    assert.ok(names.has("events.page"))
    assert.ok(names.has("events.removal"))
    assert.ok(names.has(MANIFEST_SCHEMA.name))
    assert.ok(names.has(HINT_SCHEMA.name))
    assert.ok(names.has(AUDIT_SCHEMA.name))
    assert.ok(names.has(TELEMETRY_EVENT_SCHEMA.name))
    assert.ok(names.has("telemetry.audit-record"))
    assert.ok(names.has("telemetry.cost-line"))
    assert.ok(names.has("telemetry.catalogue"))
    for (const output of Object.values(OUTPUTS)) assert.ok(names.has(output.name), output.name)
    for (const fact of Object.values(FACT_SCHEMAS)) assert.ok(names.has(fact.name), fact.name)
    // The old v0.3 `sources` block is gone: capabilities is the one manifest.
    assert.ok(!names.has("sources"))
  })
})

describe("the events schemas", () => {
  /** One event, as `makeEvent` normalises it, with the actor identities decisions#78 ingests. */
  const event = makeEvent({
    source: "acme",
    account: "work",
    external_id: "message-1",
    kind: "message",
    occurred_at: "2026-12-06T09:00:00.000Z",
    thread: "thread-1",
    actors: [
      {
        role: "from",
        id: "mailto:ana@example.test",
        name: "Ana",
        kind: "person",
        identities: [{ id: "slack:U0123", strength: "strong", basis: "slack.profile.email" }],
      },
    ],
    title: "A message",
    text: "The message's text.",
    url: "https://example.test/messages/1",
    labels: ["inbox"],
  })

  test("the event schema carries actor identities and tolerates a field a later wire version adds", () => {
    const schema = SCHEMAS.find((candidate) => candidate.name === "events.event")
    assert.ok(schema)
    assert.deepEqual(schema.check(event), { ok: true, value: event })
    assert.equal(schema.check({ ...event, "x-future": { added: true } }).ok, true)
    const { identities: _identities, ...withoutIdentities } = event.actors[0]!
    assert.equal(schema.check({ ...event, actors: [withoutIdentities] }).ok, true)
    assert.equal(schema.check({ ...event, kind: "x-acme/reminder" }).ok, true)
    assert.equal(schema.check({ ...event, kind: "nonsense" }).ok, false)
    assert.equal(schema.check({ ...event, hash: "sha256:not-a-hash" }).ok, false)
    assert.equal(schema.check({ ...event, actors: [{ role: "from" }] }).ok, false)
  })

  test("the page schema names its events and removals, and the removal schema is canonical", () => {
    const page = {
      source: "acme",
      account: "work",
      owner: { id: "mailto:ana@example.test", label: "Ana" },
      events: [event],
      cursor: "cursor-1",
      more: false,
      trust: "untrusted",
      removals: [{ external_id: "message-0", at: "2026-12-06T09:01:00.000Z", reason: "deleted" }],
    }
    const schema = SCHEMAS.find((candidate) => candidate.name === "events.page")
    assert.ok(schema)
    assert.equal(schema.check(page).ok, true)
    assert.equal(schema.check({ ...page, "x-future": true }).ok, true)
    assert.equal(schema.check({ ...page, removals: [{ external_id: "message-0", at: "2026-12-06T09:01:00.000Z", reason: "later" }] }).ok, false)
    const removal = SCHEMAS.find((candidate) => candidate.name === "events.removal")
    assert.ok(removal)
    assert.equal(removal.check(page.removals[0]).ok, true)
    assert.equal(removal.check({ external_id: "message-0", at: "not a time", reason: "deleted" }).ok, false)
  })

  test("the event schema accepts structured signal metadata and refuses malformed signal events (#209)", () => {
    const signal = makeEvent({
      source: "acme",
      account: "work",
      external_id: "signal-1",
      kind: "signal",
      occurred_at: "2026-12-06T09:00:00.000Z",
      title: "Threshold crossed",
      text: "A measure moved outside its expected range.",
      signal: {
        schema: "signal@1",
        subject: { type: "metric", id: "urn:metric:latency", label: "Latency" },
        condition: "threshold-crossed",
        severity: "watch",
        metrics: [{ name: "value", value: 1.2, unit: "s", baseline: 1, delta: 0.2, window: "7d", at: "2026-12-06T09:00:00.000Z" }],
        confidence: { value: 0.9, lower: 0.8, upper: 0.95, method: "beta-binomial", sampleSize: 60, calibration: "platt" },
        provenance: { manifestSha256: "a".repeat(64), sqlHash: "b".repeat(64), recipeId: "weekly" },
        artifactRef: { id: "art_1", type: "report", version: "v1", url: "https://example.test/a", label: "Evidence" },
        recipients: [{ id: "org:reviewer-one", role: "reviewer" }],
      },
    })
    const schema = SCHEMAS.find((candidate) => candidate.name === "events.event")
    assert.ok(schema)
    assert.equal(schema.check(signal).ok, true)
    assert.equal(schema.check({ ...signal, signal: { ...signal.signal!, severity: "critical" } }).ok, false)
    assert.equal(schema.check({ ...signal, signal: { ...signal.signal!, subject: { type: "metric" } } }).ok, false)
    assert.equal(schema.check({ ...signal, signal: { ...signal.signal!, recipients: [{ id: "not-schemed" }] } }).ok, false)
    assert.equal(schema.check({ ...signal, kind: "message" }).ok, true)
  })

  test("the table output schema publishes its analytical fields and accepts them through the bundle (#209)", () => {
    const schema = SCHEMAS.find((candidate) => candidate.name === "output.table")
    assert.ok(schema)
    const table = {
      columns: [
        { name: "dimension", type: "string" },
        { name: "measure", type: "number", label: "Measure" },
      ],
      rows: [{ dimension: "a", measure: 1 }],
      asOf: "2026-12-18T12:00:00Z",
      truncated: false,
      provenance: { manifestSha256: "a".repeat(64), sqlHash: "b".repeat(64), recipeId: "weekly" },
      dryRun: false,
      bytesEstimated: 1024,
      rowCount: 1,
      notice: "Complete.",
    }
    assert.equal(schema.check(table).ok, true)
    assert.equal(schema.check({ ...table, columns: [{ name: "dimension", type: "unknown" }] }).ok, false)
    assert.equal(schema.check({ ...table, provenance: { recipeId: "" } }).ok, false)
    assert.equal(schema.check({ ...table, dryRun: true }).ok, false)
  })

  test("the exported constants are the schemas the bundle publishes", () => {
    assert.deepEqual(SCHEMAS.find((schema) => schema.name === "events.event")?.jsonSchema(), EVENT_SCHEMA)
    assert.deepEqual(SCHEMAS.find((schema) => schema.name === "events.page")?.jsonSchema(), PAGE_SCHEMA)
    assert.deepEqual(SCHEMAS.find((schema) => schema.name === "events.removal")?.jsonSchema(), REMOVAL_SCHEMA)
  })

  test("the event schema's url pattern accepts declared schemes and refuses forbidden schemes (#202)", () => {
    const properties = EVENT_SCHEMA.properties as Record<string, Record<string, unknown>>
    const pattern = properties["url"]!["pattern"] as string
    const accepts = new RegExp(pattern)
    assert.match("https://a.example/x", accepts)
    assert.match("https://a.example/\u0001b", accepts)
    assert.match("tg://user?id=1", accepts)
    for (const refused of [
      "http://a.example",
      "javascript:alert(1)",
      "data:text/html,x",
      "file:///etc/passwd",
      "vbscript:x",
      "blob:x",
      "JavaScript:alert(1)",
      "tg:",
      "tg://a b",
      "tg://x\u202ey",
    ]) {
      assert.doesNotMatch(refused, accepts, refused)
    }
    assert.equal(new RegExp(pattern).test("https://a.example/x"), true)
    assert.equal(new RegExp(pattern).test("tg://user?id=1"), true)
    assert.equal(new RegExp(pattern).test("http://a.example"), false)
  })
})

describe("the core facts", () => {
  test("the three types are declared, in the order the contract lists them", () => {
    assert.deepEqual(Object.keys(FACT_SCHEMAS), ["commitment", "person.attribute", "meeting.attended"])
  })

  test("a commitment fact's url stays https (#202)", () => {
    const fact = { type: "commitment", key: "k", title: "Send the report", owner: "slack:U01", state: "open", url: "https://example.test/x" }
    assert.equal(FACT_SCHEMAS.commitment.check(fact).ok, true)
    assert.equal(FACT_SCHEMAS.commitment.check({ ...fact, url: "tg://user?id=1" }).ok, false)
  })

  test("a well-formed fact of each type validates, and a wrong one is refused", () => {
    assert.deepEqual(FACT_SCHEMAS.commitment.check({ type: "commitment", key: "k", title: "Send the report", owner: "slack:U01", state: "open" }), {
      ok: true,
      value: { type: "commitment", key: "k", title: "Send the report", owner: "slack:U01", state: "open" },
    })
    assert.equal(FACT_SCHEMAS.commitment.check({ type: "commitment", key: "k", title: "t", owner: "slack:U01", state: "later" }).ok, false)
    assert.equal(FACT_SCHEMAS["person.attribute"].check({ type: "person.attribute", actor: "slack:U01" }).ok, false)
    assert.equal(FACT_SCHEMAS["person.attribute"].check({ type: "person.attribute", actor: "slack:U01", team: "search" }).ok, true)
    assert.equal(FACT_SCHEMAS["meeting.attended"].check({ type: "meeting.attended", actor: "slack:U01", response: "accepted", organizer: false }).ok, true)
    assert.equal(FACT_SCHEMAS["meeting.attended"].check({ type: "meeting.attended", actor: "slack:U01", response: "maybe", organizer: false }).ok, false)
  })
})
