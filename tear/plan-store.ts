/**
 * Decision 0061 Wave 2 L2 concurrent MBT model for `openExecutionJournal` (`src/internal/execution/journal.ts`).
 *
 * Proves:
 * - `assert:single-active-reservation`: two concurrent `reserve` calls on an uncompleted plan never both succeed;
 * - `assert:single-execution`: a plan executes (`claim` without `replayedResult`) at most once and replays idempotently;
 * - `assert:method-and-account-bound`: wrong method refuses (`PLAN_INVALID`) and account matches the recorded plan;
 * - `assert:ttl-enforced`: advancing past `planTtlMs` before a step begins expires uncompleted plans (`PLAN_INVALID`);
 * - `assert:size-cap-enforced`: plans exceeding `PLAN_MAX_BYTES` (64 KiB) refuse (`PLAN_INVALID`) without storing.
 */
import { mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { assert, choice, host, test, type Choice } from "@anomaly/tear/mbt"
import {
  openExecutionJournal,
  PLAN_MAX_BYTES,
  type ExecutionClaim,
  type ExecutionJournal,
  type ExecutionReservation,
} from "../src/execution.ts"

type Act =
  | { readonly op: "record"; readonly account: "work" | "personal"; readonly method: "commit_a" | "commit_b"; readonly oversized: boolean }
  | { readonly op: "reserve"; readonly slot: 0 | 1; readonly method: "commit_a" | "commit_b" }
  | { readonly op: "consume"; readonly handleIndex: number }
  | { readonly op: "complete"; readonly handleIndex: number }
  | { readonly op: "release"; readonly handleIndex: number }
  | { readonly op: "advance"; readonly ms: number }

interface Reply {
  readonly ok: boolean
  readonly code?: string
  readonly planId?: string
  readonly handle?: string
  readonly account?: string
  readonly replayed?: boolean
  readonly result?: unknown
}

interface Snap {
  readonly size: number
  readonly nowMs: number
  readonly planIds: readonly string[]
  readonly openHandles: readonly string[]
  readonly consumedHandles: readonly string[]
}

interface App {
  readonly dir: string
  readonly journal: ExecutionJournal
  readonly now: () => number
  seq: number
  handleSeq: number
  readonly planIds: string[]
  readonly planMeta: Map<string, { readonly account: "work" | "personal"; readonly method: "commit_a" | "commit_b" }>
  readonly openHandles: Map<string, ExecutionReservation>
  readonly consumedHandles: Map<string, { readonly reservation: ExecutionReservation; readonly claim: ExecutionClaim }>
}

interface PlanOracle {
  readonly account: string
  readonly method: string
  readonly maxExpiresAt: number
  executedCount: number
  completedResult?: unknown
  failed?: boolean
}

interface State {
  lastStep: number
  nowBeforeStep: number
  readonly plans: Record<string, PlanOracle>
  readonly handles: Record<string, { readonly planId: string; readonly replayed: boolean }>
}

const TTL_MS = 1000
const BASE_BINDING = {
  package: "@example/demo-plugin",
  plugin: "demo",
  manifest: `sha256:${"a".repeat(64)}`,
  action: "demo.messages.send",
  capability: "demo.send_message",
  previewMethod: "plan_send",
  consumer: "consumer:demo",
  principal: null,
  effects: ["notify"] as const,
}

const appHost = host<App, Act, Reply, Snap>({
  clock: "virtual",
  open(ctx) {
    const dir = join(ctx.dataDir, "plan-store")
    mkdirSync(dir, { recursive: true })
    let seq = 0
    const now = () => Number(ctx.clock!.nowMs())
    const journal = openExecutionJournal({ path: join(dir, "plans.sqlite"), now, planTtlMs: TTL_MS })
    const planMeta = new Map<string, { readonly account: "work" | "personal"; readonly method: "commit_a" | "commit_b" }>()
    if (ctx.bug === "allow-concurrent-double-consume") {
      // Planted mutant: reserve overlooks an active in-flight reservation while still checking method and account.
      const originalReserve = journal.reserve.bind(journal)
      const activeReserved = new Set<string>()
      ;(journal as { reserve: ExecutionJournal["reserve"] }).reserve = (planId, context) => {
        const meta = planMeta.get(planId)
        const res = originalReserve(planId, context)
        if (!res.ok && res.code === "PLAN_USED" && activeReserved.has(planId) && meta !== undefined && context.commitMethod === meta.method) {
          return {
            ok: true,
            reservation: {
              planId,
              claimant: `bug-${++seq}`,
              epoch: 1,
              account: meta.account,
              plan: { method: meta.method },
              replay: false,
            },
          }
        }
        if (res.ok && !res.reservation.replay) activeReserved.add(planId)
        return res
      }
    }
    return {
      dir,
      journal,
      now,
      seq: 0,
      handleSeq: 0,
      planIds: [],
      planMeta,
      openHandles: new Map(),
      consumedHandles: new Map(),
    }
  },
  close(app) {
    app.journal.close()
    rmSync(app.dir, { recursive: true, force: true })
  },
  async act(app, a, ctx) {
    if (a.op === "record") {
      const seq = ++app.seq
      const payload = a.oversized ? { method: a.method, blob: "x".repeat(PLAN_MAX_BYTES) } : { method: a.method, step: seq }
      const res = app.journal.recordPlan({
        ...BASE_BINDING,
        planId: `plan_${seq}`,
        commitMethod: a.method,
        account: a.account,
        input: { step: seq },
        plan: payload,
      })
      if (!res.ok) return { ok: false, code: res.code }
      app.planIds.push(res.planId)
      app.planMeta.set(res.planId, { account: a.account, method: a.method })
      return { ok: true, planId: res.planId }
    }
    if (a.op === "reserve") {
      const planId = app.planIds[a.slot] ?? "missing"
      const meta = app.planMeta.get(planId)
      const res = app.journal.reserve(planId, {
        ...BASE_BINDING,
        commitMethod: a.method,
        account: meta?.account ?? "work",
        authority: {},
        targets: {},
      })
      if (!res.ok) return { ok: false, code: res.code }
      const handle = `res_${++app.handleSeq}`
      app.openHandles.set(handle, res.reservation)
      return {
        ok: true,
        planId,
        handle,
        account: res.reservation.account,
        replayed: res.reservation.replay,
        ...(res.reservation.replay ? { result: res.reservation.replayedResult } : {}),
      }
    }
    if (a.op === "consume") {
      const keys = [...app.openHandles.keys()]
      const handle = keys[a.handleIndex]
      if (handle === undefined) return { ok: false, code: "PLAN_INVALID" }
      const reservation = app.openHandles.get(handle)!
      const res = app.journal.claim(reservation, {})
      if (!res.ok) {
        if (res.code === "PLAN_INVALID") app.openHandles.delete(handle)
        return { ok: false, code: res.code, planId: reservation.planId, handle }
      }
      app.openHandles.delete(handle)
      if (res.kind === "replayed") {
        return {
          ok: true,
          planId: reservation.planId,
          handle,
          account: reservation.account,
          replayed: true,
          result: res.result,
        }
      }
      const dispatch = app.journal.beginDispatch(res.claim)
      if (!dispatch.ok) {
        return { ok: false, code: dispatch.code, planId: reservation.planId, handle }
      }
      app.consumedHandles.set(handle, { reservation, claim: res.claim })
      return {
        ok: true,
        planId: reservation.planId,
        handle,
        account: res.claim.account,
        replayed: false,
      }
    }
    if (a.op === "complete") {
      const keys = [...app.consumedHandles.keys()]
      const handle = keys[a.handleIndex]
      if (handle === undefined) return { ok: false, code: "PLAN_INVALID" }
      const entry = app.consumedHandles.get(handle)!
      const result = { done: handle, planId: entry.reservation.planId }
      const res = app.journal.complete(entry.claim, result)
      app.consumedHandles.delete(handle)
      if (!res.ok) return { ok: false, code: res.code, planId: entry.reservation.planId, handle }
      return { ok: true, planId: entry.reservation.planId, handle, result }
    }
    if (a.op === "release") {
      const keys = [...app.openHandles.keys()]
      const handle = keys[a.handleIndex]
      if (handle === undefined) return { ok: false, code: "PLAN_INVALID" }
      const reservation = app.openHandles.get(handle)!
      app.journal.release(reservation)
      app.openHandles.delete(handle)
      return { ok: true, planId: reservation.planId, handle }
    }
    await ctx.clock!.advanceMs(a.ms)
    return { ok: true }
  },
  observe(app) {
    return {
      size: app.planIds.length,
      nowMs: app.now(),
      planIds: [...app.planIds],
      openHandles: [...app.openHandles.keys()],
      consumedHandles: [...app.consumedHandles.keys()],
    }
  },
})

export default test<Act, State, { store: typeof appHost }>({
  id: "plan-store",
  description: "Concurrent execution journal reservation, single execution, idempotent replay, TTL, and 64 KiB cap",
  maxSteps: 14,
  concurrency: 2,
  bug: "allow-concurrent-double-consume",
  hosts: { store: appHost },
  state: () => ({ lastStep: 0, nowBeforeStep: 0, plans: {}, handles: {} }),
  choices(w): Choice<Act>[] {
    const snap = w.snapshots.store
    const list: Choice<Act>[] = [
      choice<Act>({ op: "record", account: "work", method: "commit_a", oversized: false }, 2),
      choice<Act>({ op: "record", account: "personal", method: "commit_b", oversized: false }),
      choice<Act>({ op: "record", account: "work", method: "commit_a", oversized: true }),
      choice<Act>({ op: "advance", ms: 600 }),
    ]
    if (snap.planIds.length > 0) {
      list.push(choice<Act>({ op: "reserve", slot: 0, method: "commit_a" }, 3))
      list.push(choice<Act>({ op: "reserve", slot: 0, method: "commit_b" }))
      if (snap.planIds.length > 1) {
        list.push(choice<Act>({ op: "reserve", slot: 1, method: "commit_b" }, 2))
      }
    }
    for (let i = 0; i < snap.openHandles.length; i += 1) {
      list.push(choice<Act>({ op: "consume", handleIndex: i }, 3))
      list.push(choice<Act>({ op: "release", handleIndex: i }))
    }
    for (let i = 0; i < snap.consumedHandles.length; i += 1) {
      list.push(choice<Act>({ op: "complete", handleIndex: i }, 3))
    }
    return list
  },
  act(w, a) {
    if (w.state.lastStep !== w.step) {
      w.state.lastStep = w.step
      w.state.nowBeforeStep = w.snapshots.store.nowMs
    }
    w.hosts.store.send(a)
  },
  reply(w, sent, raw) {
    const r = raw as Reply
    const a = sent.action
    if (a.op === "record") {
      if (a.oversized) {
        // Source: src/internal/execution/journal.ts:1097 (over PLAN_MAX_BYTES refuses PLAN_INVALID)
        assert(!r.ok && r.code === "PLAN_INVALID", "size-cap-enforced", `oversized plan got ${JSON.stringify(r)}`)
        return
      }
      if (r.ok && r.planId !== undefined) {
        w.state.plans[r.planId] = {
          account: a.account,
          method: a.method,
          maxExpiresAt: w.snapshots.store.nowMs + TTL_MS,
          executedCount: 0,
        }
      }
      return
    }
    if (a.op === "reserve") {
      const planId = w.snapshots.store.planIds[a.slot]
      const oracle = planId === undefined ? undefined : w.state.plans[planId]
      if (r.ok && r.handle !== undefined && planId !== undefined && oracle !== undefined) {
        // Source: src/internal/execution/journal.ts:1163-1165 (method binding)
        assert(a.method === oracle.method, "method-and-account-bound", `reserved ${planId} for ${a.method}, expected ${oracle.method}`)
        // Source: src/internal/execution/journal.ts:1166 (account binding)
        assert(r.account === oracle.account, "method-and-account-bound", `account ${r.account} != ${oracle.account}`)
        if (r.replayed) {
          // Source: src/internal/execution/journal.ts:1203-1217 (completed plan replays within tombstone window)
          assert(oracle.completedResult !== undefined, "single-execution", `replayed ${planId} before completion`)
        } else {
          // Source: src/internal/execution/journal.ts:1177-1180 (already-expired plan cannot be reserved)
          assert(w.state.nowBeforeStep < oracle.maxExpiresAt, "ttl-enforced", `expired ${planId} reserved at ${w.state.nowBeforeStep} >= ${oracle.maxExpiresAt}`)
          // Source: src/internal/execution/journal.ts:1189-1195 (single active reservation for uncompleted plan)
          const existingOpen = Object.values(w.state.handles).filter((h) => h.planId === planId && !h.replayed).length
          assert(oracle.completedResult !== undefined || existingOpen === 0, "single-active-reservation", `double reservation on ${planId}`)
        }
        w.state.handles[r.handle] = { planId, replayed: r.replayed === true }
      } else if (!r.ok && oracle !== undefined) {
        if (w.state.nowBeforeStep >= oracle.maxExpiresAt && oracle.completedResult === undefined && oracle.executedCount === 0) {
          // Source: src/internal/execution/journal.ts:1177-1180,1190-1193 (first expired reserve fails the plan PLAN_INVALID; later calls return PLAN_USED)
          if (oracle.failed) {
            assert(r.code === "PLAN_USED" || r.code === "PLAN_INVALID", "ttl-enforced", `failed expired plan returned ${r.code}`)
          } else {
            assert(r.code === "PLAN_INVALID", "ttl-enforced", `expired plan returned ${r.code}`)
          }
          oracle.failed = true
        }
      }
      return
    }
    if (a.op === "consume") {
      if (r.ok && r.handle !== undefined && r.planId !== undefined) {
        const oracle = w.state.plans[r.planId]!
        if (r.replayed) {
          // Source: src/internal/execution/journal.ts:1260-1270 (replayed claim returns stored result)
          assert(oracle.completedResult !== undefined, "single-execution", `replayed ${r.planId} before completion`)
          assert(JSON.stringify(r.result) === JSON.stringify(oracle.completedResult), "single-execution", "replay mismatch")
          delete w.state.handles[r.handle]
        } else {
          // Source: src/internal/execution/journal.ts:1275-1278 (expired reservation refuses PLAN_INVALID)
          assert(w.state.nowBeforeStep < oracle.maxExpiresAt, "ttl-enforced", `consumed expired ${r.planId}`)
          // Source: src/internal/execution/journal.ts:1272-1274,1303-1340 (plan executes at most once)
          oracle.executedCount += 1
          assert(oracle.executedCount === 1, "single-execution", `plan ${r.planId} executed ${oracle.executedCount} times`)
        }
      } else if (!r.ok && r.planId !== undefined) {
        const oracle = w.state.plans[r.planId]
        if (oracle !== undefined && w.state.nowBeforeStep >= oracle.maxExpiresAt && oracle.completedResult === undefined && oracle.executedCount === 0) {
          // Source: src/internal/execution/journal.ts:1272-1278,1334-1337 (already-failed plan returns PLAN_USED; otherwise expired reservation returns PLAN_INVALID)
          if (oracle.failed) {
            assert(r.code === "PLAN_USED" || r.code === "PLAN_INVALID", "ttl-enforced", `expired consume on failed plan returned ${r.code}`)
          } else {
            assert(r.code === "PLAN_INVALID", "ttl-enforced", `expired consume returned ${r.code}`)
          }
          oracle.failed = true
        }
        if ((r.code === "PLAN_INVALID" || r.code === "PLAN_USED") && r.handle !== undefined) {
          delete w.state.handles[r.handle]
        }
      }
      return
    }
    if (a.op === "complete" && r.ok && r.handle !== undefined && r.planId !== undefined) {
      const oracle = w.state.plans[r.planId]!
      if (oracle.completedResult === undefined) oracle.completedResult = r.result
      delete w.state.handles[r.handle]
      return
    }
    if (a.op === "release" && r.ok && r.handle !== undefined) {
      delete w.state.handles[r.handle]
    }
  },
  check(w) {
    for (const [id, oracle] of Object.entries(w.state.plans)) {
      assert(oracle.executedCount <= 1, "single-execution", `${id} executed ${oracle.executedCount} times`)
    }
  },
})
