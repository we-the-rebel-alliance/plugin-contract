// Telemetry module tests (decision 0053 §§3, 5, 9, 10, 16):
// CloudEvents 1.0 <name>@<version> envelope, plain subjects, W3C trace context, plugin/account/core catalogues,
// brick catalogue validation, audit.record@1 SHA-256 chains, cost.line@2 18-field lines, and durable fsynced spool.
import assert from "node:assert/strict"
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import {
  ACCOUNT_CATALOGUE,
  AUDIT_RECORD_SCHEMA,
  BRICK_CATALOGUE_SCHEMA,
  canonicalJson,
  catalogueEvents,
  computeAuditHash,
  CONTRACT_CATALOGUES,
  CONTRACT_RULES,
  continueTraceparent,
  CORE_CATALOGUE,
  COST_LINE_FIELDS,
  COST_LINE_SCHEMA,
  createBrickFetch,
  createEvent,
  createEventLog,
  eventType,
  GENESIS_PREV_HASH,
  isUnixNanoText,
  parseTimeToUnixNano,
  PLUGIN_CATALOGUE,
  PLUGIN_EVENT_TYPES,
  sealAuditRecord,
  startTraceparent,
  stripTraceHeaders,
  TELEMETRY_CATALOGUE,
  TELEMETRY_EVENT_SCHEMA,
  traceHeaders,
  unixNanoToTime,
  validateAuditRecord,
  validateBrickCatalogue,
  validateCostLine,
  validateEvent,
  verifyAuditChain,
  type BrickCatalogue,
  type BrickCatalogueEvent,
  type CostLine,
  type TelemetryEvent,
  type TelemetrySubject,
} from "../src/telemetry.ts"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const TRACE_ID = "4bf92f3577b34da6a3ce929d0e0e4736"
const SPAN_ID = "00f067aa0ba902b7"
const TRACEPARENT = `00-${TRACE_ID}-${SPAN_ID}-01`
const TRACESTATE = "congo=t61rcWkgMzE"

const SAMPLE: Readonly<Record<string, unknown>> = {
  method: "events_list",
  method_class: "read",
  effect: "none",
  account: "work",
  consumer: "notes",
  allowed_by: "grant",
  outcome: "ok",
  duration_ms: 42,
  count: 12,
  intent: "read recent messages",
  problem_code: "invalid_type",
  problem_path: "/cursor",
  problem_count: 1,
  unknown_key_count: 2,
  agent_id: "agt_fixture_1",
  project_id: "prj_fixture_1",
  project_role: "edit",
  state: "ready",
  reason: "the provider answered",
}

function source() {
  return { component: "slack", version: "1.2.3", deployment: "work" }
}

function subjects(): TelemetrySubject {
  return {
    acct: "mailto:ana@example.test",
    agent: "build",
    session: "ses_1",
  }
}

function fieldsOf(definition: BrickCatalogueEvent): Record<string, unknown> {
  return Object.fromEntries(
    definition.fields.map((field) => {
      const name = field.pointer.slice(1)
      if (definition.type === "plugin.refused@1" && name === "outcome") return [name, "PERMISSION_DENIED"]
      if (!Object.hasOwn(SAMPLE, name)) throw new Error(`${definition.type}.${name}: missing sample value`)
      return [name, SAMPLE[name]]
    }),
  )
}

function eventOf(definition: BrickCatalogueEvent): TelemetryEvent {
  return createEvent({
    type: definition.type,
    source: source(),
    subjects: subjects(),
    fields: fieldsOf(definition),
    traceparent: TRACEPARENT,
    tracestate: TRACESTATE,
    time: "2026-12-03T16:12:00.123456789Z",
  })
}

function temporary(t: { after(fn: () => void): void }): string {
  const directory = mkdtempSync(join(tmpdir(), "plugin-contract-telemetry-"))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

describe("contract catalogues and golden parity", () => {
  test("shipped telemetry/catalogue.json, telemetry/account.catalogue.json and telemetry/contract/ files match exports", () => {
    const diskPlugin = JSON.parse(readFileSync(join(ROOT, "telemetry", "catalogue.json"), "utf8"))
    const diskAccount = JSON.parse(readFileSync(join(ROOT, "telemetry", "account.catalogue.json"), "utf8"))
    const diskCore = JSON.parse(readFileSync(join(ROOT, "telemetry", "contract", "catalogue", "core.v2.json"), "utf8"))
    const diskRules = JSON.parse(readFileSync(join(ROOT, "telemetry", "contract", "rules", "contract-rules.v1.json"), "utf8"))

    assert.deepEqual(PLUGIN_CATALOGUE, diskPlugin)
    assert.deepEqual(ACCOUNT_CATALOGUE, diskAccount)
    assert.deepEqual(CORE_CATALOGUE, diskCore)
    assert.deepEqual(CONTRACT_RULES, diskRules)
    assert.equal(validateBrickCatalogue(PLUGIN_CATALOGUE).ok, true)
    assert.equal(validateBrickCatalogue(ACCOUNT_CATALOGUE).ok, true)
    assert.equal(validateBrickCatalogue(CORE_CATALOGUE).ok, true)
    assert.equal(BRICK_CATALOGUE_SCHEMA.check(PLUGIN_CATALOGUE).ok, true)
  })

  test("plugin.* and account.* declare account as keyed personal (ref) and match PLUGIN_EVENT_TYPES", () => {
    const names = catalogueEvents(TELEMETRY_CATALOGUE).map((definition) => definition.type.split("@")[0])
    assert.deepEqual(names, [...PLUGIN_EVENT_TYPES])
    for (const def of catalogueEvents(TELEMETRY_CATALOGUE)) {
      assert.match(def.type, /@1$/)
      const accountField = def.fields.find((field) => field.pointer === "/account")
      assert.deepEqual(accountField, { pointer: "/account", type: "string", class: "personal", pseudonym: "ref" })
    }
  })

  test("validates brick catalogues and rejects invalid ones from golden fixtures", () => {
    const validBrick = JSON.parse(readFileSync(join(ROOT, "telemetry", "contract", "fixtures", "catalogue", "v2", "valid-brick.json"), "utf8"))
    assert.deepEqual(validateBrickCatalogue(validBrick), { ok: true })

    const invalidCases: Array<[string, string]> = [
      ["denied-metadata.json", "denied_key"],
      ["duplicate-pointer.json", "pointer"],
      ["pseudonym-on-metadata.json", "schema"],
      ["vendor-namespace.json", "vendor"],
      ["wrong-namespace.json", "namespace"],
    ]
    for (const [file, rule] of invalidCases) {
      const doc = JSON.parse(readFileSync(join(ROOT, "telemetry", "contract", "fixtures", "catalogue", "v2", "invalid", file), "utf8"))
      const res = validateBrickCatalogue(doc)
      assert.equal(res.ok, false, file)
      if (!res.ok) assert.ok(res.problems.some((p) => p.rule === rule), `${file}: ${JSON.stringify(res.problems)}`)
    }

    const vendorNamedPluginCat: BrickCatalogue = {
      format: 1,
      namespace: "plugin.boxd",
      events: [
        {
          type: "plugin.boxd.work_cost@1",
          stage: "s1",
          fields: [{ pointer: "/region", type: "string", class: "metadata" }],
        },
      ],
    }
    assert.equal(validateBrickCatalogue(vendorNamedPluginCat).ok, false)
    assert.equal(validateBrickCatalogue(vendorNamedPluginCat, { allowPluginNamespace: "boxd" }).ok, true)

    for (const name of [
      ["pro", "sus"].join(""),
      ["jel", "ly"].join(""),
      ["to", "qan"].join(""),
    ]) {
      const orgCat: BrickCatalogue = {
        format: 1,
        namespace: name,
        events: [
          {
            type: `${name}.item.created@1`,
            stage: "s1",
            summary: `One ${name} item.`,
            fields: [{ pointer: "/region", type: "string", class: "metadata" }],
          },
        ],
      }
      assert.deepEqual(validateBrickCatalogue(orgCat), { ok: true }, name)
    }
  })
})

describe("CloudEvents 1.0 <name>@<version> envelope and plain subjects", () => {
  test("every plugin.* and account.* event validates with plain subjects and no class wrapper", () => {
    for (const definition of catalogueEvents(TELEMETRY_CATALOGUE)) {
      const event = eventOf(definition)
      assert.equal(event.specversion, "1.0")
      assert.equal(event.type, definition.type)
      assert.equal(event.source, "plugin://slack/1.2.3/work")
      assert.deepEqual(event.subjects, subjects())
      assert.equal(event.traceparent, TRACEPARENT)
      assert.equal(event.tracestate, TRACESTATE)
      assert.equal(event.data["account"], "work")
      assert.deepEqual(validateEvent(event, CONTRACT_CATALOGUES), { ok: true, value: event })
      assert.equal(TELEMETRY_EVENT_SCHEMA.check(event).ok, true, definition.type)
    }
  })

  test("source omits deployment segment when deployment is absent", () => {
    const event = createEvent({
      type: "plugin.plan",
      version: 1,
      source: { component: "slack", version: "1.2.3" },
      subjects: { agent: "build", session: "s1" },
      fields: {
        method: "plan_send",
        method_class: "read",
        effect: "none",
        account: "work",
        consumer: "build",
        allowed_by: "rule",
        outcome: "ok",
        duration_ms: 5,
      },
      traceparent: TRACEPARENT,
    })
    assert.equal(event.source, "plugin://slack/1.2.3")
    assert.equal(event.type, "plugin.plan@1")
  })

  test("validates custom brick catalogue events", () => {
    const customCatalogue: BrickCatalogue = {
      format: 1,
      namespace: "plugin.slack",
      events: [
        {
          type: "plugin.slack.thread_synced@1",
          stage: "s1",
          summary: "One thread synced.",
          fields: [
            { pointer: "/channel_id", type: "string", class: "personal", pseudonym: "ref" },
            { pointer: "/messages", type: "number", class: "metadata" },
          ],
        },
      ],
    }
    assert.deepEqual(validateBrickCatalogue(customCatalogue), { ok: true })
    const event = createEvent({
      type: "plugin.slack.thread_synced@1",
      source: { component: "slack", version: "1.0.0" },
      subjects: { agent: "build", session: "s1" },
      fields: { channel_id: "C123", messages: 8 },
      traceparent: TRACEPARENT,
      catalogue: customCatalogue,
    })
    assert.equal(validateEvent(event, customCatalogue).ok, true)
  })
})

describe("what validateEvent refuses", () => {
  const valid = eventOf(catalogueEvents(TELEMETRY_CATALOGUE)[0]!)

  test("rejects legacy .v1 types and unknown types", () => {
    for (const type of ["plugin.read.v1", "plugin.unknown@1", "plugin.read"]) {
      const checked = validateEvent({ ...valid, type }, CONTRACT_CATALOGUES)
      assert.equal(checked.ok, false, type)
    }
  })

  test("rejects missing required fields and undeclared fields", () => {
    const missing = { ...valid.data }
    delete missing["method"]
    assert.equal(validateEvent({ ...valid, data: missing }).ok, false)

    const extra = { ...valid.data, private_note: "undeclared" }
    const res = validateEvent({ ...valid, data: extra })
    assert.equal(res.ok, false)
    if (!res.ok) assert.match(res.problems.join("\n"), /private_note: is not declared/)
  })

  test("rejects secrets in data or subjects without echoing the secret", () => {
    const token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"
    const resData = validateEvent({ ...valid, data: { ...valid.data, method: token } })
    assert.equal(resData.ok, false)
    if (!resData.ok) {
      assert.match(resData.problems.join("\n"), /holds a token/)
      assert.equal(resData.problems.join("\n").includes(token), false)
    }
    const resSubj = validateEvent({ ...valid, subjects: { agent: token } })
    assert.equal(resSubj.ok, false)
    if (!resSubj.ok) assert.equal(resSubj.problems.join("\n").includes(token), false)
  })

  test("rejects malformed traceparent and tracestate without traceparent", () => {
    for (const traceparent of [
      `00-${TRACE_ID}-${SPAN_ID}-0`,
      `ff-${TRACE_ID}-${SPAN_ID}-01`,
      `00-${"0".repeat(32)}-${SPAN_ID}-01`,
      `00-${TRACE_ID}-${"0".repeat(16)}-01`,
      "bad",
    ]) {
      assert.equal(validateEvent({ ...valid, traceparent }).ok, false, traceparent)
    }
    const noParent: TelemetryEvent = {
      specversion: "1.0",
      id: valid.id,
      time: valid.time,
      type: valid.type,
      source: valid.source,
      tracestate: TRACESTATE,
      data: valid.data,
    }
    assert.equal(validateEvent(noParent).ok, false)
  })
})

describe("trace propagation helpers", () => {
  test("startTraceparent and continueTraceparent produce valid W3C contexts", () => {
    const root = startTraceparent()
    const child = continueTraceparent(TRACEPARENT)
    assert.ok(child.startsWith(`00-${TRACE_ID}-`))
    assert.notEqual(child, TRACEPARENT)
    assert.ok(child.endsWith("-01"))
    assert.notEqual(root, child)
    assert.deepEqual(traceHeaders({ traceparent: child, tracestate: TRACESTATE }), { traceparent: child, tracestate: TRACESTATE })
  })

  test("createBrickFetch injects trace onto brick origins/hosts and strips on external services", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = []
    const stubFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
      const headers = Object.fromEntries(new Headers(init?.headers).entries())
      seen.push({ url, headers })
      return new Response("{}", { status: 200 })
    }
    const wrapped = createBrickFetch(
      { traceparent: TRACEPARENT, tracestate: TRACESTATE },
      { brickOrigins: ["https://memory.internal"], brickHosts: ["*.brick.internal"], fetch: stubFetch },
    )

    await wrapped("https://memory.internal/v1/recall", { headers: { authorization: "Bearer t" } })
    await wrapped("https://sub.brick.internal/v1/decide")
    await wrapped("https://api.external-saas.example/v2/posts", {
      headers: {
        traceparent: TRACEPARENT,
        tracestate: TRACESTATE,
        baggage: "app.id=secret",
        "x-request-id": "req_12345678",
        authorization: "Bearer ext",
      },
    })

    assert.equal(seen[0]!.headers["traceparent"], TRACEPARENT)
    assert.equal(seen[0]!.headers["tracestate"], TRACESTATE)
    assert.equal(seen[0]!.headers["authorization"], "Bearer t")

    assert.equal(seen[1]!.headers["traceparent"], TRACEPARENT)
    assert.equal(seen[2]!.headers["traceparent"], undefined)
    assert.equal(seen[2]!.headers["tracestate"], undefined)
    assert.equal(seen[2]!.headers["baggage"], undefined)
    assert.equal(seen[2]!.headers["x-request-id"], undefined)
    assert.equal(seen[2]!.headers["authorization"], "Bearer ext")

    const stripped = stripTraceHeaders({ traceparent: TRACEPARENT, baggage: "k=v", "X-Request-Id": "req_12345678", accept: "application/json" })
    assert.equal(stripped.get("traceparent"), null)
    assert.equal(stripped.get("baggage"), null)
    assert.equal(stripped.get("x-request-id"), null)
    assert.equal(stripped.get("accept"), "application/json")
  })
})

describe("audit.record@1, cost.line@2, canonical JSON and exact nanoseconds", () => {
  test("matches golden audit-chain.json hashes and verifies chain", () => {
    const fixture = JSON.parse(readFileSync(join(ROOT, "telemetry", "contract", "fixtures", "sender", "audit-chain.json"), "utf8"))
    assert.equal(verifyAuditChain(fixture.rows).ok, true)
    for (const row of fixture.rows) {
      assert.equal(AUDIT_RECORD_SCHEMA.check(row).ok, true)
      assert.equal(validateAuditRecord(row).ok, true)
      assert.equal(computeAuditHash(row), row.hash)
      const { hash: _h, ...unsealed } = row
      assert.deepEqual(sealAuditRecord(unsealed), row)
    }
    const [r1, r2, r3] = fixture.rows
    assert.equal(verifyAuditChain([r1, r3]).ok, false)
    assert.equal(verifyAuditChain([r1, { ...r2, outcome: "denied" }, r3]).ok, false)
    assert.equal(verifyAuditChain([{ ...r1, prev_hash: "1".repeat(64) }]).ok, false)
    assert.equal(r1.prev_hash, GENESIS_PREV_HASH)
  })

  test("validates 18-field cost.line@2 and rejects negative cost or extra keys", () => {
    assert.equal(COST_LINE_FIELDS.length, 18)
    const fixture = JSON.parse(readFileSync(join(ROOT, "telemetry", "contract", "fixtures", "sender", "cost-line.json"), "utf8"))
    const line = fixture.event.data as CostLine
    assert.equal(COST_LINE_SCHEMA.check(line).ok, true)
    assert.deepEqual(validateCostLine(line), { ok: true, line })
    assert.equal(validateCostLine({ ...line, cost: -0.01 }).ok, false)
    assert.equal(validateCostLine({ ...line, extra: true }).ok, false)
  })

  test("nanosecond precision preserves sub-millisecond digits without float loss", () => {
    const iso = "2026-12-03T16:12:00.123456789Z"
    const nanos = parseTimeToUnixNano(iso)
    assert.equal(nanos.toString(), "1796314320123456789")
    assert.equal(unixNanoToTime(nanos), iso)
    assert.equal(isUnixNanoText("1796314320123456789"), true)
    assert.equal(isUnixNanoText("01796314320123456789"), false)
    assert.equal(canonicalJson({ b: 2, a: 1 }), '{"a":1,"b":2}')
    assert.equal(eventType("plugin.read", 1), "plugin.read@1")
  })
})

describe("the local spool log", () => {
  test("appends catalogue events and chained audit records across reopens", (t) => {
    const path = join(temporary(t), "events.jsonl")
    const log = createEventLog({ path })
    const events = catalogueEvents(TELEMETRY_CATALOGUE).map(eventOf)
    for (const event of events) assert.deepEqual(log.append(event), { ok: true, id: event.id })

    const a1 = log.appendAudit({
      source: source(),
      traceparent: TRACEPARENT,
      record: {
        chain: "plugin:slack",
        at: "2026-12-03T16:12:01.000Z",
        actor: { kind: "agent", id: "build" },
        on_behalf_of: null,
        action: "plugin.slack.send_message",
        resource: { type: "plugin_method", id: "slack.send_message:work" },
        outcome: "allowed",
        reason: null,
        request_id: "req_fixture_0001",
      },
    })
    assert.equal(a1.ok, true)

    // Reopen the log to verify sequence and prev_hash continue across restarts.
    const reopened = createEventLog({ path })
    const a2 = reopened.appendAudit({
      source: source(),
      traceparent: TRACEPARENT,
      record: {
        chain: "plugin:slack",
        at: "2026-12-03T16:12:02.000Z",
        actor: { kind: "agent", id: "build" },
        on_behalf_of: null,
        action: "plugin.slack.send_message",
        resource: { type: "plugin_method", id: "slack.send_message:work" },
        outcome: "denied",
        reason: "PERMISSION_DENIED",
        request_id: "req_fixture_0002",
      },
    })
    assert.equal(a2.ok, true)
    if (a1.ok && a2.ok) {
      assert.equal(a1.record.seq, 1)
      assert.equal(a1.record.prev_hash, GENESIS_PREV_HASH)
      assert.equal(a2.record.seq, 2)
      assert.equal(a2.record.prev_hash, a1.record.hash)
      assert.equal(verifyAuditChain([a1.record, a2.record]).ok, true)
    }

    const readBack = createEventLog({ path }).read()
    assert.equal(readBack.length, events.length + 2)
  })

  test("unwritable path answers unavailable and checkWritable returns false", (t) => {
    const directory = temporary(t)
    const blocker = join(directory, "not-a-directory")
    writeFileSync(blocker, "file")
    const log = createEventLog({ path: join(blocker, "events.jsonl") })
    assert.equal(log.checkWritable(), false)
    assert.deepEqual(log.append(eventOf(catalogueEvents(TELEMETRY_CATALOGUE)[0]!)), { ok: false, reason: "unavailable" })
  })

  test("torn trailing line is skipped and repaired on next append", (t) => {
    const path = join(temporary(t), "events.jsonl")
    const log = createEventLog({ path })
    const first = eventOf(catalogueEvents(TELEMETRY_CATALOGUE)[0]!)
    assert.equal(log.append(first).ok, true)
    appendFileSync(path, '{"specversion":"1.0","id":"torn')

    assert.deepEqual(log.read(), [first])
    const second = eventOf(catalogueEvents(TELEMETRY_CATALOGUE)[1]!)
    assert.equal(log.append(second).ok, true)
    assert.deepEqual(createEventLog({ path }).read(), [first, second])
  })

  test("enforces enum and pattern constraints on metadata string fields in catalogue and validateEvent", () => {
    const constrained: BrickCatalogue = {
      format: 1,
      namespace: "plugin.slack",
      events: [
        {
          type: "plugin.slack.friction_check@1",
          stage: "s2",
          fields: [
            { pointer: "/category", type: "string", class: "metadata", enum: ["confusing_schema", "misleading_error"] },
            { pointer: "/tool", type: "string", class: "metadata", pattern: "^[a-z0-9_]{1,48}$" },
          ],
        },
      ],
    }
    assert.deepEqual(validateBrickCatalogue(constrained), { ok: true })
    const validConstrained = createEvent({
      type: "plugin.slack.friction_check@1",
      source: source(),
      fields: { category: "confusing_schema", tool: "events_list" },
      traceparent: TRACEPARENT,
      catalogue: constrained,
    })
    assert.equal(validateEvent(validConstrained, constrained).ok, true)

    assert.equal(
      validateEvent({ ...validConstrained, data: { category: "arbitrary_canary", tool: "events_list" } }, constrained).ok,
      false,
    )
    assert.equal(
      validateEvent({ ...validConstrained, data: { category: "confusing_schema", tool: "Bad Tool!" } }, constrained).ok,
      false,
    )
    assert.equal(
      validateBrickCatalogue({
        format: 1,
        namespace: "plugin.slack",
        events: [
          {
            type: "plugin.slack.bad@1",
            stage: "s1",
            fields: [{ pointer: "/note", type: "string", class: "content", enum: ["a"] }],
          },
        ],
      }).ok,
      false,
    )
    assert.equal(
      validateBrickCatalogue({
        format: 1,
        namespace: "plugin.slack",
        events: [
          {
            type: "plugin.slack.bad@1",
            stage: "s1",
            fields: [{ pointer: "/tool", type: "string", class: "metadata", pattern: "[" }],
          },
        ],
      }).ok,
      false,
    )
  })

  test("enforces maxBytes spool cap, emits telemetry.dropped@1, and never evicts audit.record@1 or cost.line@2", (t) => {
    const path = join(temporary(t), "bounded.jsonl")
    const costFixture = JSON.parse(readFileSync(join(ROOT, "telemetry", "contract", "fixtures", "sender", "cost-line.json"), "utf8"))
    const log = createEventLog({ path, maxBytes: 2600 })

    const audit = log.appendAudit({
      source: source(),
      traceparent: TRACEPARENT,
      record: {
        chain: "plugin:slack",
        at: "2026-12-03T16:12:01.000Z",
        actor: { kind: "agent", id: "build" },
        on_behalf_of: null,
        action: "plugin.slack.send_message",
        resource: { type: "plugin_method", id: "slack.send_message:work" },
        outcome: "allowed",
        reason: null,
        request_id: "req_bounded_0001",
      },
    })
    assert.equal(audit.ok, true)
    assert.equal(log.append(costFixture.event).ok, true)

    const template = eventOf(catalogueEvents(TELEMETRY_CATALOGUE)[0]!)
    for (let i = 0; i < 12; i += 1) {
      assert.equal(
        log.append({
          ...template,
          id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
          data: { ...template.data, count: i },
        }).ok,
        true,
      )
    }

    const size = readFileSync(path).byteLength
    assert.ok(size <= 2600, `spool size ${size} exceeded 2600`)
    const events = createEventLog({ path, maxBytes: 2600 }).read()
    assert.ok(events.some((e) => e.type === "audit.record@1"), "audit.record@1 is never evicted")
    assert.ok(events.some((e) => e.type === "cost.line@2"), "cost.line@2 is never evicted")
    const dropped = events.filter((e) => e.type === "telemetry.dropped@1")
    assert.equal(dropped.length, 1)
    assert.equal(dropped[0]!.data["reason"], "spool_max_bytes")
    assert.ok(Number(dropped[0]!.data["count"]) >= 1)
  })
})
