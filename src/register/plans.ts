/**
 * The plan store: the register mints every plan id, and a plan executes at most once with replay-safe idempotency
 * (contract §6 and §8, `#186`).
 *
 * A plan is a dry-run; its `planId` is minted here with 16 random bytes, never by the handler, and carried to one
 * commit execution. The account is part of the plan's meaning: a personal plan must not be committed as work just
 * because work is the first declared alias. The committing method is part of it too: a planId for one commit method is
 * refused by another. The store keeps the handler's full answer, copied with `structuredClone` so it shares nothing with
 * the handler's object or the public answer, and bounded to {@link PLAN_MAX_BYTES} of JSON; the commit handler receives
 * the copy as `call.plan`. The store is scoped to one plugin instance and kept in memory; a plan expires after
 * {@link PLAN_TTL_MS}, and a planId from before a reload is unknown to the new instance. Unknown and expired ids are
 * `PLAN_INVALID`; an in-flight commit or a commit that failed after starting is `PLAN_USED`; a repeated commit of a
 * completed `planId` returns a copy of the first result without re-executing the handler.
 *
 * A commit **reserves** the plan synchronously before any permission ask or grant check, so two concurrent commits
 * cannot both run. A refusal before the handler releases the reservation and leaves the plan committable; the handler's
 * start **consumes** it, and recording completion caches the validated output for replay-safe idempotency. A
 * reservation handle carries its own token, so releasing one call can never release another call's work.
 */
import { randomBytes, randomUUID } from "node:crypto"
import { MAX_BYTES_DEFAULT } from "../manifest/types.ts"

/** How long a plan may be committed after it was made (15 minutes). */
export const PLAN_TTL_MS = 15 * 60_000

/** The bytes in every minted plan id: 128 random bits, so a person's consent binds to a value nobody can guess. */
export const PLAN_ID_BYTES = 16

/** The most bytes of JSON one stored plan may take: 64 KB, the manifest's default `maxBytes` and the host's RPC cap. */
export const PLAN_MAX_BYTES = MAX_BYTES_DEFAULT

/** A fresh plan id: 16 random bytes as base64url, the value a commit and its grant are bound to. */
export function mintPlanId(): string {
  return randomBytes(PLAN_ID_BYTES).toString("base64url")
}

/** One plan's account, committing method, the handler's full answer, expiry, reservation/use state and cached commit result. */
interface StoredPlan {
  readonly account: string
  readonly method: string
  readonly answer: unknown
  readonly expires: number
  reserved: string | undefined
  used: boolean
  completed?: { readonly result: unknown } | undefined
}

/** A plan lookup that failed with the contract code the caller reports. */
export interface PlanRefusal {
  readonly ok: false
  readonly code: "PLAN_INVALID" | "PLAN_USED"
  readonly problems: readonly string[]
}

/** A reservation of one plan for one call: the exact handle release and consume use, and the handler's answer. */
export interface PlanReservation {
  readonly planId: string
  readonly method: string
  readonly account: string
  /** The plan handler's full answer, which the commit handler receives as `call.plan`. */
  readonly answer: unknown
  readonly token: string
  /** Present when replaying an already-completed planId; returns without re-executing the handler. */
  readonly replayedResult?: unknown
}

/** A recorded plan's minted id, or why the handler's answer cannot be stored. */
export type PlanRecord = { readonly ok: true; readonly planId: string } | PlanRefusal

/** A live, available plan reserved for one call, or why the id cannot commit. */
export type PlanReserve = { readonly ok: true; readonly reservation: PlanReservation } | PlanRefusal

/** A reservation consumed at handler start: the plan's account and the handler's full answer, or why it is refused. */
export type PlanConsume = { readonly ok: true; readonly account: string; readonly answer: unknown; readonly replayedResult?: unknown } | PlanRefusal

/** The per-instance plan ledger. */
export interface PlanStore {
  /**
   * Keep a copy of the handler's full answer for a new plan and return the unguessable id the register mints for it. A
   * minted id that is already live is never reused: the store mints again. An answer that cannot be copied, or whose
   * JSON is over {@link PLAN_MAX_BYTES}, is refused with `PLAN_INVALID` and nothing is stored.
   */
  record(answer: unknown, account: string, method: string): PlanRecord
  /** Reserve a live, available (or idempotently completed) plan for `method`. Concurrent or failed plans are refused. */
  reserve(planId: string, method: string): PlanReserve
  /** Release a reservation after a refusal before the handler runs. Another call's handle is ignored. */
  release(reservation: PlanReservation): void
  /** Mark a reservation used immediately before its handler runs, answering its account and the plan's answer. */
  consume(reservation: PlanReservation): PlanConsume
  /** Record the validated output of a completed commit so replays return it without re-executing. */
  complete(reservation: PlanReservation, result: unknown): void
  /** The number of live plans, for tests and diagnostics. */
  readonly size: number
}

/** A plan store over a clock and a minter a test can replace; the real minter is {@link mintPlanId}. */
export function planStore(options: { readonly now?: () => number; readonly ttlMs?: number; readonly mint?: () => string } = {}): PlanStore {
  const now = options.now ?? Date.now
  const ttl = options.ttlMs ?? PLAN_TTL_MS
  const mint = options.mint ?? mintPlanId
  const plans = new Map<string, StoredPlan>()
  const prune = () => {
    const at = now()
    for (const [id, plan] of plans) if (plan.expires <= at) plans.delete(id)
  }
  const same = (plan: StoredPlan, reservation: PlanReservation): boolean => plan.reserved === reservation.token && (!plan.used || plan.completed !== undefined)
  return {
    record(answer, account, method) {
      prune()
      let stored: unknown
      let text: string | undefined
      try {
        stored = structuredClone(answer)
        text = JSON.stringify(stored)
      } catch {
        return { ok: false, code: "PLAN_INVALID", problems: ["the plan holds a value a copy cannot carry; a plan answer is plain JSON"] }
      }
      if (text === undefined) return { ok: false, code: "PLAN_INVALID", problems: ["the plan is not JSON; a plan answer is a JSON object"] }
      const bytes = Buffer.byteLength(text)
      if (bytes > PLAN_MAX_BYTES) {
        return { ok: false, code: "PLAN_INVALID", problems: [`the plan is ${bytes} bytes of JSON, over the ${PLAN_MAX_BYTES}-byte limit`] }
      }
      let planId = mint()
      // 128 random bits never collide in practice; a store whose minter repeats itself must not replace a live plan.
      while (plans.has(planId)) planId = mint()
      plans.set(planId, { account, method, answer: stored, expires: now() + ttl, reserved: undefined, used: false })
      return { ok: true, planId }
    },
    reserve(planId, method) {
      prune()
      const plan = plans.get(planId)
      if (plan === undefined) return { ok: false, code: "PLAN_INVALID", problems: [`there is no plan '${planId}'; plan again and commit with the planId it answers`] }
      if (plan.reserved !== undefined || (plan.used && plan.completed === undefined)) {
        return { ok: false, code: "PLAN_USED", problems: [`the plan '${planId}' is already reserved or used; plan again to make a new one`] }
      }
      if (plan.method !== method) return { ok: false, code: "PLAN_INVALID", problems: [`the plan '${planId}' commits ${plan.method}, not ${method}`] }
      const reservation: PlanReservation = {
        planId,
        method,
        account: plan.account,
        answer: plan.answer,
        token: randomUUID(),
        ...(plan.used && plan.completed !== undefined ? { replayedResult: structuredClone(plan.completed.result) } : {}),
      }
      plan.reserved = reservation.token
      return { ok: true, reservation }
    },
    release(reservation) {
      const plan = plans.get(reservation.planId)
      if (plan !== undefined && same(plan, reservation)) plan.reserved = undefined
    },
    consume(reservation) {
      const plan = plans.get(reservation.planId)
      if (plan === undefined) {
        prune()
        return { ok: false, code: "PLAN_INVALID", problems: [`there is no plan '${reservation.planId}'; plan again and commit with the new planId`] }
      }
      if (plan.expires <= now()) {
        plans.delete(reservation.planId)
        return { ok: false, code: "PLAN_INVALID", problems: [`the plan '${reservation.planId}' expired before its handler started; plan again`] }
      }
      prune()
      if (plan.reserved !== reservation.token) return { ok: false, code: "PLAN_USED", problems: [`the plan '${reservation.planId}' is no longer reserved by this call; plan again`] }
      if (plan.used && plan.completed === undefined) return { ok: false, code: "PLAN_USED", problems: [`the plan '${reservation.planId}' was already used; plan again`] }
      plan.used = true
      plan.reserved = undefined
      return {
        ok: true,
        account: plan.account,
        answer: plan.answer,
        ...(plan.completed !== undefined ? { replayedResult: structuredClone(plan.completed.result) } : {}),
      }
    },
    complete(reservation, result) {
      const plan = plans.get(reservation.planId)
      if (plan !== undefined && plan.used && plan.completed === undefined) {
        plan.completed = { result: structuredClone(result) }
      }
    },
    get size() {
      prune()
      return plans.size
    },
  }
}
