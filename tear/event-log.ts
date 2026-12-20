/**
 * Decision 0061 Wave 2 L2 MBT model for `createEventLog` + `audit` (`src/telemetry/log.ts`, `src/telemetry/audit.ts`).
 *
 * Proves:
 * - `assert:audit-never-evicted`: committed `audit.record@1` and `cost.line@2` entries survive bounded compaction and reopens;
 * - `assert:audit-chain-valid`: `verifyAuditChain` passes with monotonic `seq` across torn-tail repairs and reopens;
 * - `assert:spool-bounded`: spool file stays within `maxBytes` (or contains only protected audit/cost/dropped entries) whenever no unrepaired torn tail sits on disk.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { assert, choice, host, test, type Choice } from "@anomaly/tear/mbt"
import {
  COST_LINE_FIELDS,
  createEvent,
  createEventLog,
  verifyAuditChain,
  type AuditRecord,
  type EventLog,
} from "../src/telemetry.ts"

type Act =
  | { readonly op: "appendRead" }
  | { readonly op: "appendAudit" }
  | { readonly op: "appendCost" }
  | { readonly op: "corruptTail" }
  | { readonly op: "reopen" }

interface Reply {
  readonly ok: boolean
  readonly seq?: number
  readonly id?: string
}

interface Snap {
  readonly fileBytes: number
  readonly auditSeqs: readonly number[]
  readonly costIds: readonly string[]
  readonly chainOk: boolean
  readonly readsCount: number
  readonly droppedSeen: boolean
}

interface App {
  readonly path: string
  readonly maxBytes: number
  readonly bug?: string | undefined
  log: EventLog
  seq: number
}

interface State {
  lastStep: number
  corruptInStep: boolean
  wroteInStep: boolean
  tailDirty: boolean
  readonly expectedAudits: number[]
  readonly expectedCosts: string[]
  readonly maxBytes: number
}

const SOURCE = { component: "demo", version: "1.0.0" }
const TRACEPARENT = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
const MAX_BYTES = 3600

function deterministicUuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
}

const appHost = host<App, Act, Reply, Snap>({
  clock: "virtual",
  open(ctx) {
    const dir = join(ctx.dataDir, "spool")
    mkdirSync(dir, { recursive: true })
    const path = join(dir, "events.jsonl")
    const log = createEventLog({ path, maxBytes: MAX_BYTES })
    return {
      path,
      maxBytes: MAX_BYTES,
      bug: ctx.bug,
      log,
      seq: 0,
    }
  },
  close(app) {
    rmSync(join(app.path, ".."), { recursive: true, force: true })
  },
  act(app, a, ctx) {
    const at = new Date(1_767_225_600_000 + Number(ctx.clock!.nowMs())).toISOString()
    if (a.op === "appendRead") {
      const n = ++app.seq
      const event = createEvent({
        id: deterministicUuid(n),
        time: at,
        type: "plugin.read@1",
        source: SOURCE,
        traceparent: TRACEPARENT,
        fields: {
          method: "events_list",
          method_class: "read",
          effect: "none",
          account: "work",
          consumer: "notes",
          allowed_by: "rule",
          outcome: "ok",
          duration_ms: 1,
          count: n,
        },
      })
      const res = app.log.append(event)
      if (app.bug === "drop-audit-on-compaction" && existsSync(app.path)) {
        // Planted mutant: simulates compaction dropping an audit line when compacting above maxBytes.
        const lines = readFileSync(app.path, "utf8").split("\n").filter(Boolean)
        const auditIdx = lines.findIndex((line) => line.includes('"audit.record@1"'))
        if (auditIdx !== -1 && lines.length > 3) {
          lines.splice(auditIdx, 1)
          writeFileSync(app.path, `${lines.join("\n")}\n`)
        }
      }
      return { ok: res.ok, id: event.id }
    }
    if (a.op === "appendAudit") {
      const n = ++app.seq
      const res = app.log.appendAudit({
        id: deterministicUuid(n),
        source: SOURCE,
        traceparent: TRACEPARENT,
        record: {
          chain: "plugin:demo",
          at,
          actor: { kind: "agent", id: "build" },
          on_behalf_of: null,
          action: "plugin.demo.send",
          resource: { type: "plugin_method", id: "demo.send:work" },
          outcome: "allowed",
          reason: null,
          request_id: `req_${String(n).padStart(8, "0")}`,
        },
      })
      if (!res.ok) return { ok: false }
      return { ok: true, seq: res.record.seq, id: res.id }
    }
    if (a.op === "appendCost") {
      const n = ++app.seq
      const id = deterministicUuid(n)
      const fields: Record<string, unknown> = {
        payer: "acct_1",
        org: "org_1",
        plan: "pro",
        app: "notes",
        service: "demo",
        meter: "api.read",
        quantity: 1,
        unit_price: 0.01,
        cost: 0.01,
        currency: "usd",
        provider: "demo",
        sub_provider: null,
        model: null,
        price_version: "1.0.0",
        request_id: `req_${String(n).padStart(8, "0")}`,
        host: "host_1",
        agent: "build",
        session: "ses_1",
      }
      if (Object.keys(fields).length !== COST_LINE_FIELDS.length) throw new Error("cost field mismatch")
      const event = createEvent({ id, time: at, type: "cost.line@2", source: SOURCE, traceparent: TRACEPARENT, fields })
      const res = app.log.append(event)
      if (!res.ok) return { ok: false }
      return { ok: true, id }
    }
    if (a.op === "corruptTail") {
      appendFileSync(app.path, '{"specversion":"1.0","id":"torn')
      return { ok: true }
    }
    app.log = createEventLog({ path: app.path, maxBytes: app.maxBytes })
    return { ok: true }
  },
  observe(app) {
    const events = app.log.read()
    const audits = events.filter((e) => e.type === "audit.record@1").map((e) => e.data as unknown as AuditRecord)
    const costs = events.filter((e) => e.type === "cost.line@2").map((e) => e.id)
    const chainOk = audits.length === 0 || verifyAuditChain(audits).ok
    return {
      fileBytes: existsSync(app.path) ? statSync(app.path).size : 0,
      auditSeqs: audits.map((a) => a.seq),
      costIds: costs,
      chainOk,
      readsCount: events.filter((e) => e.type === "plugin.read@1").length,
      droppedSeen: events.some((e) => e.type === "telemetry.dropped@1"),
    }
  },
})

export default test<Act, State, { spool: typeof appHost }>({
  id: "event-log",
  description: "Bounded spool eviction, audit chain continuity, and torn-tail repair",
  maxSteps: 14,
  concurrency: 2,
  bug: "drop-audit-on-compaction",
  hosts: { spool: appHost },
  state: () => ({
    lastStep: 0,
    corruptInStep: false,
    wroteInStep: false,
    tailDirty: false,
    expectedAudits: [],
    expectedCosts: [],
    maxBytes: MAX_BYTES,
  }),
  choices(w): Choice<Act>[] {
    const snap = w.snapshots.spool
    const list: Choice<Act>[] = [
      choice<Act>({ op: "appendRead" }, 5),
      choice<Act>({ op: "reopen" }),
      choice<Act>({ op: "corruptTail" }),
    ]
    if (snap.auditSeqs.length < 2) list.push(choice<Act>({ op: "appendAudit" }, 2))
    if (snap.costIds.length < 1) list.push(choice<Act>({ op: "appendCost" }))
    return list
  },
  act(w, a) {
    if (w.state.lastStep !== w.step) {
      w.state.lastStep = w.step
      w.state.corruptInStep = false
      w.state.wroteInStep = false
    }
    if (a.op === "corruptTail") {
      w.state.corruptInStep = true
      w.state.tailDirty = true
    } else if (a.op === "appendRead" || a.op === "appendAudit" || a.op === "appendCost") {
      w.state.wroteInStep = true
    }
    w.hosts.spool.send(a)
  },
  reply(w, sent, raw) {
    const r = raw as Reply
    if (!r.ok) return
    if (sent.action.op === "appendAudit" && r.seq !== undefined) w.state.expectedAudits.push(r.seq)
    if (sent.action.op === "appendCost" && r.id !== undefined) w.state.expectedCosts.push(r.id)
    if (w.state.wroteInStep && !w.state.corruptInStep) {
      // An append without a concurrent corruptTail repairs any prior torn tail before writing.
      w.state.tailDirty = false
    }
  },
  check(w) {
    const snap = w.snapshots.spool
    // Source: src/telemetry/log.ts:177-179,307-339 (audit.record@1 and cost.line@2 are never evicted)
    for (const seq of w.state.expectedAudits) {
      assert(snap.auditSeqs.includes(seq), "audit-never-evicted", `audit seq ${seq} missing from ${JSON.stringify(snap.auditSeqs)}`)
    }
    for (const id of w.state.expectedCosts) {
      assert(snap.costIds.includes(id), "audit-never-evicted", `cost line ${id} missing`)
    }
    // Source: src/telemetry/audit.ts (verifyAuditChain holds across torn-tail repair & reopens)
    assert(snap.chainOk, "audit-chain-valid", "audit chain verification failed")
    // Source: src/telemetry/log.ts:264-340 (bounded spool size whenever no unrepaired torn tail sits on disk)
    if (!w.state.tailDirty) {
      assert(
        snap.fileBytes <= w.state.maxBytes || snap.readsCount === 0,
        "spool-bounded",
        `spool ${snap.fileBytes} > ${w.state.maxBytes} with ${snap.readsCount} non-protected reads`,
      )
    }
  },
})
