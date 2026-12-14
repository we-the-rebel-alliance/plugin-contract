/**
 * Decision 0061 Wave 2 L2 concurrent MBT model for `planStore` (`src/register/plans.ts`).
 *
 * Proves:
 * - `assert:single-active-reservation`: two concurrent `reserve` calls on an uncompleted plan never both succeed;
 * - `assert:single-execution`: a plan executes (`consume` without `replayedResult`) at most once and replays idempotently;
 * - `assert:method-and-account-bound`: wrong method refuses (`PLAN_INVALID`) and account matches the recorded plan;
 * - `assert:ttl-enforced`: advancing past `ttlMs` before a step begins expires plans (`PLAN_INVALID`);
 * - `assert:size-cap-enforced`: plans exceeding `PLAN_MAX_BYTES` (64 KiB) refuse (`PLAN_INVALID`) without storing.
 */
import { assert, choice, host, test, type Choice } from "@anomaly/tear/mbt"
import { PLAN_MAX_BYTES, planStore, type PlanReservation, type PlanStore } from "../src/register/plans.ts"

type Act =
  | { readonly op: "record"; readonly account: "work" | "personal"; readonly method: "commit_a" | "commit_b"; readonly oversized: boolean }
  | { readonly op: "reserve"; readonly slot: 0 | 1; readonly method: "commit_a" | "commit_b" }
  | { readonly op: "consume"; readonly handleIndex: number }
  | { readonly op: "complete"; readonly handleIndex: number }
  | { readonly op: "release"; readonly handleIndex: number }
  | { readonly op: "advance"; readonly ms: number }

interface Reply {
  readonly ok: boolean
  readonly code?: "PLAN_INVALID" | "PLAN_USED"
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
  readonly store: PlanStore
  readonly now: () => number
  seq: number
  handleSeq: number
  readonly planIds: string[]
  readonly openHandles: Map<string, PlanReservation>
  readonly consumedHandles: Map<string, { readonly reservation: PlanReservation; readonly replayed: boolean }>
}

interface PlanOracle {
  readonly account: string
  readonly method: string
  readonly maxExpiresAt: number
  executedCount: number
  completedResult?: unknown
}

interface State {
  lastStep: number
  nowBeforeStep: number
  readonly plans: Record<string, PlanOracle>
  readonly handles: Record<string, { readonly planId: string; readonly replayed: boolean }>
}

const TTL_MS = 1000

const appHost = host<App, Act, Reply, Snap>({
  clock: "virtual",
  open(ctx) {
    let seq = 0
    const now = () => Number(ctx.clock!.nowMs())
    const store = planStore({ now, ttlMs: TTL_MS, mint: () => `plan_${++seq}` })
    const recorded = new Map<string, { readonly account: string; readonly method: string }>()
    if (ctx.bug === "allow-concurrent-double-consume") {
      // Planted mutant: reserve overlooks an active in-flight reservation while still checking method and account.
      const originalRecord = store.record.bind(store)
      const originalReserve = store.reserve.bind(store)
      const activeReserved = new Set<string>()
      ;(store as { record: PlanStore["record"] }).record = (answer, account, method) => {
        const res = originalRecord(answer, account, method)
        if (res.ok) recorded.set(res.planId, { account, method })
        return res
      }
      ;(store as { reserve: PlanStore["reserve"] }).reserve = (planId, method) => {
        const meta = recorded.get(planId)
        if (activeReserved.has(planId) && meta !== undefined && meta.method === method) {
          return {
            ok: true,
            reservation: { planId, method, account: meta.account, answer: { method }, token: `bug-${++seq}` },
          }
        }
        const res = originalReserve(planId, method)
        if (res.ok) activeReserved.add(planId)
        return res
      }
    }
    return {
      store,
      now,
      seq: 0,
      handleSeq: 0,
      planIds: [],
      openHandles: new Map(),
      consumedHandles: new Map(),
    }
  },
  async act(app, a, ctx) {
    if (a.op === "record") {
      const payload = a.oversized ? { method: a.method, blob: "x".repeat(PLAN_MAX_BYTES) } : { method: a.method, step: ++app.seq }
      const res = app.store.record(payload, a.account, a.method)
      if (!res.ok) return { ok: false, code: res.code }
      app.planIds.push(res.planId)
      return { ok: true, planId: res.planId }
    }
    if (a.op === "reserve") {
      const planId = app.planIds[a.slot] ?? "missing"
      const res = app.store.reserve(planId, a.method)
      if (!res.ok) return { ok: false, code: res.code }
      const handle = `res_${++app.handleSeq}`
      app.openHandles.set(handle, res.reservation)
      return {
        ok: true,
        planId,
        handle,
        account: res.reservation.account,
        replayed: res.reservation.replayedResult !== undefined,
        ...(res.reservation.replayedResult !== undefined ? { result: res.reservation.replayedResult } : {}),
      }
    }
    if (a.op === "consume") {
      const keys = [...app.openHandles.keys()]
      const handle = keys[a.handleIndex]
      if (handle === undefined) return { ok: false, code: "PLAN_INVALID" }
      const reservation = app.openHandles.get(handle)!
      const res = app.store.consume(reservation)
      if (!res.ok) {
        if (res.code === "PLAN_INVALID") app.openHandles.delete(handle)
        return { ok: false, code: res.code, planId: reservation.planId, handle }
      }
      app.openHandles.delete(handle)
      const replayed = res.replayedResult !== undefined
      app.consumedHandles.set(handle, { reservation, replayed })
      return {
        ok: true,
        planId: reservation.planId,
        handle,
        account: res.account,
        replayed,
        ...(replayed ? { result: res.replayedResult } : {}),
      }
    }
    if (a.op === "complete") {
      const keys = [...app.consumedHandles.keys()]
      const handle = keys[a.handleIndex]
      if (handle === undefined) return { ok: false, code: "PLAN_INVALID" }
      const entry = app.consumedHandles.get(handle)!
      const result = { done: handle, planId: entry.reservation.planId }
      app.store.complete(entry.reservation, result)
      app.consumedHandles.delete(handle)
      return { ok: true, planId: entry.reservation.planId, handle, result }
    }
    if (a.op === "release") {
      const keys = [...app.openHandles.keys()]
      const handle = keys[a.handleIndex]
      if (handle === undefined) return { ok: false, code: "PLAN_INVALID" }
      const reservation = app.openHandles.get(handle)!
      app.store.release(reservation)
      app.openHandles.delete(handle)
      return { ok: true, planId: reservation.planId, handle }
    }
    await ctx.clock!.advanceMs(a.ms)
    return { ok: true }
  },
  observe(app) {
    return {
      size: app.store.size,
      nowMs: app.now(),
      planIds: [...app.planIds],
      openHandles: [...app.openHandles.keys()],
      consumedHandles: [...app.consumedHandles.keys()],
    }
  },
})

export default test<Act, State, { store: typeof appHost }>({
  id: "plan-store",
  description: "Concurrent planStore reservation, single execution, idempotent replay, TTL, and 64 KiB cap",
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
        // Source: src/register/plans.ts:120-122 (over PLAN_MAX_BYTES refuses PLAN_INVALID)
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
        // Source: src/register/plans.ts:132 (already-expired plan cannot be reserved)
        assert(w.state.nowBeforeStep < oracle.maxExpiresAt, "ttl-enforced", `expired ${planId} reserved at ${w.state.nowBeforeStep} >= ${oracle.maxExpiresAt}`)
        // Source: src/register/plans.ts:136 (method binding)
        assert(a.method === oracle.method, "method-and-account-bound", `reserved ${planId} for ${a.method}, expected ${oracle.method}`)
        assert(r.account === oracle.account, "method-and-account-bound", `account ${r.account} != ${oracle.account}`)
        // Source: src/register/plans.ts:133-134 (single active reservation for uncompleted plan)
        const existingOpen = Object.values(w.state.handles).filter((h) => h.planId === planId && !h.replayed).length
        assert(oracle.completedResult !== undefined || existingOpen === 0, "single-active-reservation", `double reservation on ${planId}`)
        w.state.handles[r.handle] = { planId, replayed: r.replayed === true }
      } else if (!r.ok && oracle !== undefined) {
        if (w.state.nowBeforeStep >= oracle.maxExpiresAt) {
          // Source: src/register/plans.ts:102-105,132 (expired plan before step refuses PLAN_INVALID)
          assert(r.code === "PLAN_INVALID", "ttl-enforced", `expired plan returned ${r.code}`)
        }
      }
      return
    }
    if (a.op === "consume") {
      if (r.ok && r.handle !== undefined && r.planId !== undefined) {
        const oracle = w.state.plans[r.planId]!
        assert(w.state.nowBeforeStep < oracle.maxExpiresAt, "ttl-enforced", `consumed expired ${r.planId}`)
        if (r.replayed) {
          assert(oracle.completedResult !== undefined, "single-execution", `replayed ${r.planId} before completion`)
          assert(JSON.stringify(r.result) === JSON.stringify(oracle.completedResult), "single-execution", "replay mismatch")
        } else {
          // Source: src/register/plans.ts:152-173 (plan executes at most once)
          oracle.executedCount += 1
          assert(oracle.executedCount === 1, "single-execution", `plan ${r.planId} executed ${oracle.executedCount} times`)
        }
      } else if (!r.ok && r.planId !== undefined) {
        const oracle = w.state.plans[r.planId]
        if (oracle !== undefined && w.state.nowBeforeStep >= oracle.maxExpiresAt) {
          // Source: src/register/plans.ts:158-161 (expired reservation refuses PLAN_INVALID)
          assert(r.code === "PLAN_INVALID", "ttl-enforced", `expired consume returned ${r.code}`)
        }
        if (r.code === "PLAN_INVALID" && r.handle !== undefined) {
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
