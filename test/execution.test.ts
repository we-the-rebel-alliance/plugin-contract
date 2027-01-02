import assert from "node:assert/strict"
import { execFile, spawn } from "node:child_process"
import { generateKeyPairSync } from "node:crypto"
import { readFileSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { DatabaseSync } from "node:sqlite"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { promisify } from "node:util"
import { fileURLToPath, pathToFileURL } from "node:url"
import type { ActRequest } from "../src/act.ts"
import { digestInput, signGrant, type GrantClaims } from "../src/grant.ts"
import {
  confirmationRule,
  type ExecutionBinding,
  type ExecutionClaim,
  type ExecutionJournal,
  type ExecutionReservation,
  executeAct,
  executionStatus,
  type AuthenticatedActHost,
  type AuthenticatedExecution,
  openExecutionJournal,
} from "../src/execution.ts"
import { parseDarwinBootTime, parseDarwinPsStart, processIsAlive } from "../src/internal/execution/journal.ts"
import { installed, manifest } from "./support/manifest.ts"
import { refusal, RegisterError } from "../src/register.ts"
import { canonicalJson, checkManifest } from "../src/manifest.ts"
import { deniedFindings } from "../src/internal/conformance/host.ts"
import type { HostRun } from "../src/internal/host/index.ts"

const execFileAsync = promisify(execFile)
const root = fileURLToPath(new URL("..", import.meta.url))
const journalModule = pathToFileURL(join(root, "src/internal/execution/journal.ts")).href

const baseBinding: ExecutionBinding & { readonly operationId: string } = {
  operationId: "op:base-direct",
  package: "@example/execution-plugin",
  plugin: "execution",
  manifest: `sha256:${"1".repeat(64)}`,
  action: "execution.send",
  capability: "execution.send_note",
  previewMethod: "plan_note",
  commitMethod: "send_note",
  consumer: "consumer:notes",
  account: "work",
  principal: { actor: { kind: "person", id: "person:ana" }, onBehalfOf: null },
  tenant: "tenant:one",
  credential: "integration:work",
  policyVersion: "policy:1",
  authority: { access: "all", grantRev: 3 },
  targets: { note: "note-1", revision: "rev-1" },
  effects: ["notify"],
}

const basePlan = {
  method: "send_note",
  output: { saved: true, id: "note-1" },
  changes: ["Sends one note"],
  cost: { usd_micros: 0 },
  trust: "untrusted",
  providerHandle: "opaque-private",
}

const baseInput = { text: "hello", note: "note-1" }

test("refusal closes only its exact pending reservation and never changes a dispatched execution", async () => {
  const directory = await mkdtemp(join(tmpdir(), "execution-refusal-"))
  const journal = openExecutionJournal({ path: join(directory, "journal.sqlite") })
  const binding = { ...baseBinding, effects: ["local"] }
  const context = contextOf(binding) as never
  const reserve = (planId: string): ExecutionReservation => {
    const result = journal.reserve(planId, context)
    assert.ok(result.ok)
    return result.reservation
  }
  try {
    assert.ok(journal.recordPlan({ ...binding, planId: "refused", input: baseInput, plan: basePlan }).ok)
    const stale = reserve("refused")
    journal.release(stale)
    const current = reserve("refused")
    assert.equal(journal.refuse(stale).ok, false)
    assert.equal(journal.refuse({ ...current, replay: true }).ok, false)
    assert.ok(journal.refuse(current).ok)
    journal.release(current)
    assert.equal(journal.claim(current).ok, false)
    const again = journal.reserve("refused", context)
    assert.ok(!again.ok)
    assert.equal(again.code, "PLAN_USED")

    assert.ok(journal.recordPlan({ ...binding, planId: "dispatched", input: baseInput, plan: basePlan }).ok)
    const pending = reserve("dispatched")
    const claim = journal.claim(pending)
    assert.ok(claim.ok && claim.kind === "executing")
    assert.ok(journal.beginDispatch(claim.claim).ok)
    assert.equal(journal.refuse(pending).ok, false)
    assert.ok(journal.complete(claim.claim, { sent: true }).ok)
    const replay = reserve("dispatched")
    assert.equal(replay.replay, true)
    assert.equal(journal.refuse(replay).ok, false)
    const completed = journal.claim(replay)
    assert.ok(completed.ok && completed.kind === "replayed")
  } finally {
    journal.close()
    await rm(directory, { recursive: true, force: true })
  }
})

function contextOf(binding: ExecutionBinding, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const merged = { ...binding, ...overrides } as Record<string, unknown>
  return {
    ...merged,
    authority: merged["authority"] ?? {},
    targets: merged["targets"] ?? {},
  }
}

function claimsFor(binding: ExecutionBinding, planId: string, input: unknown, raw: Record<string, unknown>): GrantClaims {
  const exp = typeof raw["exp"] === "number" ? raw["exp"] : 1_800_000_060
  const overrides = { ...raw }
  delete overrides["exp"]
  const claims: GrantClaims = {
    aud: binding.package,
    consumer: binding.consumer,
    capability: binding.capability ?? `${binding.plugin ?? ""}.${binding.commitMethod}`,
    account: binding.account,
    scope: {},
    act: binding.action ?? binding.capability ?? `${binding.plugin ?? ""}.${binding.commitMethod}`,
    digest: planId.startsWith("direct:") || planId === "direct" ? digestInput(input) : digestInput({ planId }),
    manifest: binding.manifest,
    iat: exp - 60,
    exp,
    jti: "grant_default",
    cfm: true,
    ...(overrides as Partial<GrantClaims>),
  }
  return claims
}

interface VectorStep {
  readonly op: string
  readonly now?: number
  readonly planId?: string
  readonly context?: Record<string, unknown>
  readonly grant?: Record<string, unknown>
  readonly result?: unknown
  readonly nonJsonResult?: boolean
  readonly toJsonUsage?: boolean
  readonly ownProtoUsage?: boolean
  readonly measurement?: Record<string, unknown>
  readonly measurementAvailable?: boolean
  readonly dispatched?: boolean
  readonly error?: { code?: string; what?: string; next?: string }
  readonly expect?: Record<string, unknown>
}

interface VectorRecord {
  readonly name: string
  readonly planId: string
  readonly binding: ExecutionBinding
  readonly input: unknown
  readonly plan: unknown
  readonly expiresAt?: number
  readonly journal?: { readonly resultMaxBytes?: number; readonly tombstoneMs?: number }
  readonly steps: readonly VectorStep[]
}

function compareExpected(actual: Record<string, unknown>, expected: Record<string, unknown>, where: string): void {
  for (const [key, value] of Object.entries(expected)) {
    assert.deepEqual(actual[key], value, `${where}: ${key}`)
  }
  if (expected["restricted"] === true) assert.equal(actual["result"], undefined, `${where}: a restricted status withholds the result`)
}

async function runJournalVector(vector: VectorRecord, directory: string): Promise<void> {
  let clock = 1_800_000_000_000
  const path = join(directory, "journal.sqlite")
  const options = {
    path,
    now: () => clock,
    ...(vector.journal?.resultMaxBytes === undefined ? {} : { resultMaxBytes: vector.journal.resultMaxBytes }),
    ...(vector.journal?.tombstoneMs === undefined ? {} : { tombstoneMs: vector.journal.tombstoneMs }),
  }
  let journal: ExecutionJournal = openExecutionJournal(options)
  let activePlan = vector.planId
  let reservation: ExecutionReservation | undefined
  let claim: ExecutionClaim | undefined
  try {
    for (const [index, step] of vector.steps.entries()) {
      const where = `${vector.name} step ${index} ${step.op}`
      if (step.now !== undefined) clock = step.now
      if (step.op === "restart") {
        journal.close()
        journal = openExecutionJournal(options)
        // Simulate the old process having ended: its PID and start identity are gone, so recovery may fence its rows.
        const db = new DatabaseSync(path)
        try {
          db.prepare("UPDATE executions SET owner_pid = ?, owner_start = ?, owner_instance = ? WHERE owner_pid = ?").run(2_147_483_646, "dead:process", "dead-instance", process.pid)
        } finally {
          db.close()
        }
        compareExpected({ ok: true }, step.expect ?? {}, where)
        continue
      }
      if (step.op === "record") {
        const planId = step.planId ?? vector.planId
        activePlan = planId
        const answer = journal.recordPlan({
          ...vector.binding,
          planId,
          input: vector.input,
          plan: vector.plan,
          ...(vector.expiresAt === undefined ? {} : { expiresAt: vector.expiresAt }),
        })
        compareExpected({ ok: answer.ok, ...(answer.ok ? {} : { code: answer.code }) }, step.expect ?? {}, where)
        continue
      }
      if (step.op === "reserve") {
        const planId = step.planId ?? activePlan
        const answer = journal.reserve(planId, contextOf(vector.binding, step.context) as never)
        if (answer.ok) {
          activePlan = planId
          reservation = answer.reservation
        }
        compareExpected(
          {
            ok: answer.ok,
            ...(answer.ok ? { replay: answer.reservation.replay } : { code: answer.code }),
          },
          step.expect ?? {},
          where,
        )
        continue
      }
      if (step.op === "claim") {
        const planId = step.planId ?? activePlan
        const grant = step.grant === undefined ? undefined : claimsFor(vector.binding, planId, vector.input, step.grant)
        assert.ok(reservation !== undefined, `${where}: no reservation`)
        const answer = journal.claim(reservation, grant === undefined ? {} : { grant })
        if (answer.ok) {
          if (answer.kind === "executing") {
            claim = answer.claim
            activePlan = answer.claim.planId
          } else {
            activePlan = answer.planId
          }
        }
        compareExpected(
          {
            ok: answer.ok,
            ...(answer.ok ? { kind: answer.kind, ...(answer.kind === "replayed" ? { result: answer.result } : {}) } : { code: answer.code }),
          },
          step.expect ?? {},
          where,
        )
        continue
      }
      if (step.op === "beginDirect") {
        const grant = step.grant === undefined ? undefined : claimsFor(vector.binding, "direct", vector.input, step.grant)
        const answer = journal.beginDirect({ ...vector.binding, operationId: vector.binding.operationId ?? "op:vector-direct", input: vector.input, ...(grant === undefined ? {} : { grant }) })
        if (answer.ok && answer.kind === "executing") {
          claim = answer.claim
          activePlan = answer.claim.planId
        }
        compareExpected(
          {
            ok: answer.ok,
            ...(answer.ok ? { kind: answer.kind } : { code: answer.code }),
          },
          step.expect ?? {},
          where,
        )
        continue
      }
      if (step.op === "beginDispatch") {
        assert.ok(claim !== undefined, `${where}: no claim`)
        const answer = journal.beginDispatch(claim, step.measurementAvailable === undefined ? {} : { measurementAvailable: step.measurementAvailable })
        compareExpected({ ok: answer.ok, ...(answer.ok ? {} : { code: answer.code }) }, step.expect ?? {}, where)
        continue
      }
      if (step.op === "complete" || step.op === "completeOldWorker") {
        assert.ok(claim !== undefined, `${where}: no claim`)
        let measurement: unknown
        if (step.measurement !== undefined) {
          const request = journal.measurementRequest(claim, "result")
          assert.equal(request.ok, true, `${where}: measurement request failed`)
          if (request.ok) {
            const base = { ...request.request } as Record<string, unknown>
            delete base["phase"]
            measurement = { ...base, ...step.measurement }
          }
        }
        let result: unknown = step.result
        if (step.nonJsonResult === true) result = { output: { saved: true }, bad: 1n }
        else if (step.toJsonUsage === true) {
          result = { toJSON: () => ({ output: { saved: true }, trust: "untrusted", usage: { usd_micros: 0 } }) }
        } else if (step.ownProtoUsage === true) {
          result = JSON.parse('{"output":{"saved":true},"trust":"untrusted","usage":{"usd_micros":0},"__proto__":{"usage":{"usd_micros":0},"polluted":true}}')
        }
        const answer = journal.complete(claim, result, measurement === undefined ? {} : { measurement })
        compareExpected({ ok: answer.ok, ...(answer.ok ? {} : { code: answer.code }) }, step.expect ?? {}, where)
        continue
      }
      if (step.op === "setLegacyResult") {
        const planId = step.planId ?? activePlan
        const raw = new DatabaseSync(path)
        raw.exec("PRAGMA busy_timeout = 5000")
        try {
          const legacy = JSON.stringify(step.result)
          raw.prepare("UPDATE executions SET result_json = ?, result_bytes = ? WHERE plan_id = ?").run(legacy, Buffer.byteLength(legacy), planId)
        } finally {
          raw.close()
        }
        compareExpected({ ok: true }, step.expect ?? {}, where)
        continue
      }
      if (step.op === "fail") {
        assert.ok(claim !== undefined, `${where}: no claim`)
        const answer = journal.fail(claim, step.error ?? { what: "failed" }, { dispatched: step.dispatched === true })
        compareExpected({ ok: answer.ok, ...(answer.ok ? {} : { code: answer.code }) }, step.expect ?? {}, where)
        continue
      }
      if (step.op === "recover") {
        const recovered = journal.recover({ now: clock })
        compareExpected(
          {
            ok: true,
            expired: recovered.expired,
            reservationsFenced: recovered.reservationsFenced,
            nonDispatchFailed: recovered.nonDispatchFailed,
            ambiguous: recovered.uncertain,
          },
          step.expect ?? {},
          where,
        )
        continue
      }
      if (step.op === "status") {
        const planId = step.planId === "current" ? activePlan : (step.planId ?? activePlan)
        const answer = journal.status(planId, contextOf(vector.binding, step.context) as never)
        const actual = answer.ok
          ? {
              ok: true,
              state: answer.status.state,
              restricted: answer.status.restricted,
              ...(answer.status.result === undefined ? {} : { result: answer.status.result }),
            }
          : { ok: false, code: answer.code }
        compareExpected(actual, step.expect ?? {}, where)
        continue
      }
      if (step.op === "prune") {
        const pruned = journal.prune({ now: clock })
        compareExpected({ ok: true, records: pruned.records }, step.expect ?? {}, where)
        continue
      }
      if (step.op === "consume") {
        const grant = claimsFor(vector.binding, activePlan, vector.input, step.grant ?? {})
        const consumed = await journal.grantStore.consume(grant)
        compareExpected({ ok: consumed }, step.expect ?? {}, where)
        continue
      }
      throw new Error(`${where}: unknown vector op ${step.op}`)
    }
  } finally {
    journal.close()
  }
}

test("declared execution vectors replay against the durable journal", async () => {
  const fixture = JSON.parse(readFileSync(join(root, "fixtures/v2/execution/vectors.json"), "utf8")) as {
    version: number
    kind: string
    vectors: readonly VectorRecord[]
  }
  assert.equal(fixture.version, 2)
  assert.equal(fixture.kind, "execution-journal")
  assert.ok(fixture.vectors.length >= 10)
  for (const vector of fixture.vectors) {
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-exec-vector-"))
    try {
      await runJournalVector(vector, directory)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }
})

test("concurrent journal connections fence one claimant and one grant token", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-exec-race-"))
  try {
    const path = join(directory, "race.sqlite")
    const now = 1_800_000_000_000
    const journal = openExecutionJournal({ path, now: () => now })
    try {
      assert.equal(journal.recordPlan({ ...baseBinding, planId: "race-plan", input: baseInput, plan: basePlan }).ok, true)
    } finally {
      journal.close()
    }
    const context = contextOf(baseBinding)
    const script = `
      const { openExecutionJournal } = await import(${JSON.stringify(journalModule)})
      const journal = openExecutionJournal({ path: process.env.JOURNAL_PATH, now: () => ${now} })
      const op = process.env.RACE_OP
      let answer
      if (op === "reserve") {
        answer = journal.reserve("race-plan", JSON.parse(process.env.RACE_CONTEXT))
      } else {
        const binding = JSON.parse(process.env.RACE_BINDING)
        const input = JSON.parse(process.env.RACE_INPUT)
        const { digestInput } = await import(${JSON.stringify(pathToFileURL(join(root, "src/grant/input.ts")).href)})
        const grant = { aud: binding.package, consumer: binding.consumer, capability: binding.capability, account: binding.account, scope: {}, act: binding.action, digest: digestInput(input), manifest: binding.manifest, iat: 1799999940, exp: 1800000060, jti: "race-grant-1", cfm: true }
        answer = journal.beginDirect({ ...binding, input, grant })
      }
      journal.close()
      process.stdout.write(JSON.stringify(answer))
    `
    const run = (env: Record<string, string>) =>
      execFileAsync(process.execPath, ["--input-type=module", "-e", script], {
        env: { ...process.env, ...env },
      }).then((result) => JSON.parse(result.stdout) as { ok: boolean; code?: string; kind?: string; next?: string; claim?: { planId: string } })
    const reserveResults = await Promise.all(
      Array.from({ length: 4 }, () =>
        run({
          JOURNAL_PATH: path,
          RACE_OP: "reserve",
          RACE_CONTEXT: JSON.stringify(context),
        }),
      ),
    )
    assert.equal(reserveResults.filter((answer) => answer.ok).length, 1, "exactly one claimant reserves")
    assert.equal(reserveResults.filter((answer) => !answer.ok && answer.code === "PLAN_USED").length, 3)

    const directResults = await Promise.all(
      Array.from({ length: 4 }, () =>
        run({
          JOURNAL_PATH: path,
          RACE_OP: "direct",
          RACE_BINDING: JSON.stringify(baseBinding),
          RACE_INPUT: JSON.stringify(baseInput),
        }),
      ),
    )
    assert.equal(directResults.filter((answer) => answer.ok && answer.kind === "executing").length, 1, "one direct grant token claims once")
    const duplicates = directResults.filter((answer) => !answer.ok)
    assert.equal(duplicates.length, 3)
    for (const answer of duplicates) {
      assert.equal(answer.code, "PLAN_USED", "an in-flight direct operation reconciles instead of advising a fresh grant")
      assert.match(answer.next ?? "", /Reconcile the outcome from the provider/)
      assert.equal(/fresh single-use grant/i.test(answer.next ?? ""), false)
    }

    const check = openExecutionJournal({ path, now: () => now })
    try {
      const claims = claimsFor(baseBinding, "direct", baseInput, { exp: 1_800_000_060, jti: "race-grant-1" })
      assert.equal(await check.grantStore.consume(claims), false, "the single grant receipt is durable")
    } finally {
      check.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("restart fences a prior claimant, preserves uncertain and completed outcomes, and never re-executes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-exec-restart-"))
  try {
    const path = join(directory, "restart.sqlite")
    let clock = 1_800_000_000_000
    const first = openExecutionJournal({ path, now: () => clock, workerId: "worker-a" })
    assert.equal(first.recordPlan({ ...baseBinding, planId: "uncertain-plan", input: baseInput, plan: basePlan }).ok, true)
    const reserved = first.reserve("uncertain-plan", contextOf(baseBinding) as never)
    assert.ok(reserved.ok)
    const grant = claimsFor(baseBinding, "uncertain-plan", baseInput, { exp: 1_800_000_060, jti: "restart-grant-1" })
    const claimed = first.claim(reserved.reservation, { grant })
    assert.ok(claimed.ok && claimed.kind === "executing")
    assert.equal(first.beginDispatch(claimed.claim).ok, true)
    assert.equal(first.recordPlan({ ...baseBinding, planId: "done-plan", input: baseInput, plan: basePlan }).ok, true)
    const doneReserved = first.reserve("done-plan", contextOf(baseBinding) as never)
    assert.ok(doneReserved.ok)
    const doneClaim = first.claim(doneReserved.reservation, { grant: claimsFor(baseBinding, "done-plan", baseInput, { exp: 1_800_000_060, jti: "restart-grant-2" }) })
    assert.ok(doneClaim.ok && doneClaim.kind === "executing")
    assert.equal(first.beginDispatch(doneClaim.claim).ok, true)
    assert.equal(first.complete(doneClaim.claim, { sent: true }).ok, true)
    first.close()
    const ended = new DatabaseSync(path)
    try {
      ended.prepare("UPDATE executions SET owner_pid = ?, owner_start = ?, owner_instance = ? WHERE owner_pid = ?").run(2_147_483_646, "dead:process", "dead-instance", process.pid)
    } finally {
      ended.close()
    }

    const second = openExecutionJournal({ path, now: () => clock, workerId: "worker-b" })
    try {
      const recovered = second.recover()
      assert.equal(recovered.uncertain, 1)
      const status = second.status("uncertain-plan", contextOf(baseBinding) as never)
      assert.ok(status.ok && status.status.state === "uncertain" && status.status.result === undefined)
      assert.equal("code" in second.reserve("uncertain-plan", contextOf(baseBinding) as never) ? (second.reserve("uncertain-plan", contextOf(baseBinding) as never) as { code: string }).code : "", "PLAN_USED")
      // The old worker's claim token is fenced and cannot complete or overwrite the uncertain outcome.
      const oldComplete = second.complete(claimed.claim, { sent: true })
      assert.equal(oldComplete.ok, false)
      if (!oldComplete.ok) assert.equal(oldComplete.code, "PLAN_USED")
      assert.equal(second.beginDispatch(claimed.claim).ok, false)
      // The completed record survives restart and replays its stored result without a handler.
      const doneStatus = second.status("done-plan", contextOf(baseBinding) as never)
      assert.ok(doneStatus.ok && doneStatus.status.state === "succeeded")
      assert.deepEqual(doneStatus.ok ? doneStatus.status.result : undefined, { sent: true })
      const replay = second.reserve("done-plan", contextOf(baseBinding) as never)
      assert.ok(replay.ok && replay.reservation.replay === true)
      const replayClaim = second.claim(replay.reservation, { grant: claimsFor(baseBinding, "done-plan", baseInput, { exp: 1_800_000_060, jti: "restart-grant-3" }) })
      assert.ok(replayClaim.ok && replayClaim.kind === "replayed")
      assert.deepEqual(replayClaim.ok && replayClaim.kind === "replayed" ? replayClaim.result : undefined, { sent: true })
      // Consumed grants stay spent across restart.
      assert.equal(await second.grantStore.consume(claimsFor(baseBinding, "uncertain-plan", baseInput, { exp: 1_800_000_060, jti: "restart-grant-1" })), false)
      assert.equal(await second.grantStore.consume(claimsFor(baseBinding, "done-plan", baseInput, { exp: 1_800_000_060, jti: "restart-grant-2" })), false)
    } finally {
      second.close()
    }

    // A planned record that never reserved also survives restart and executes once with a fresh grant.
    clock = 1_800_000_000_000
    const plannedJournal = openExecutionJournal({ path, now: () => clock })
    try {
      assert.equal(plannedJournal.recordPlan({ ...baseBinding, planId: "planned-plan", input: baseInput, plan: basePlan }).ok, true)
    } finally {
      plannedJournal.close()
    }
    const afterRestart = openExecutionJournal({ path, now: () => clock })
    try {
      const plannedReserve = afterRestart.reserve("planned-plan", contextOf(baseBinding) as never)
      assert.ok(plannedReserve.ok && plannedReserve.reservation.replay === false)
      const plannedClaim = afterRestart.claim(plannedReserve.reservation, { grant: claimsFor(baseBinding, "planned-plan", baseInput, { exp: 1_800_000_060, jti: "restart-grant-4" }) })
      assert.ok(plannedClaim.ok && plannedClaim.kind === "executing")
      assert.equal(afterRestart.beginDispatch(plannedClaim.claim).ok, true)
      assert.equal(afterRestart.complete(plannedClaim.claim, { done: true }).ok, true)
    } finally {
      afterRestart.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("a result lookup is authorised, never runs a handler and withholds the result after revocation", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-exec-status-"))
  try {
    const path = join(directory, "status.sqlite")
    const now = 1_800_000_000_000
    const journal = openExecutionJournal({ path, now: () => now })
    try {
      assert.equal(journal.recordPlan({ ...baseBinding, planId: "status-plan", input: baseInput, plan: basePlan }).ok, true)
      const reserved = journal.reserve("status-plan", contextOf(baseBinding) as never)
      assert.ok(reserved.ok)
      const claimed = journal.claim(reserved.reservation, { grant: claimsFor(baseBinding, "status-plan", baseInput, { exp: 1_800_000_060, jti: "status-grant-1" }) })
      assert.ok(claimed.ok && claimed.kind === "executing")
      assert.equal(journal.beginDispatch(claimed.claim).ok, true)
      const executing = journal.status("status-plan", contextOf(baseBinding) as never)
      assert.ok(executing.ok && executing.status.state === "executing" && executing.status.restricted === false)
      assert.equal(journal.complete(claimed.claim, { done: true }).ok, true)
      const allowed = journal.status("status-plan", contextOf(baseBinding) as never)
      assert.ok(allowed.ok && allowed.status.state === "succeeded" && allowed.status.restricted === false)
      assert.deepEqual(allowed.ok ? allowed.status.result : undefined, { done: true })
      for (const override of [
        { principal: { actor: { kind: "person", id: "person:mallory" } } },
        { consumer: "consumer:other" },
        { account: "personal" },
      ]) {
        const refused = journal.status("status-plan", contextOf(baseBinding, override) as never)
        assert.equal(refused.ok, false)
        if (!refused.ok) assert.equal(refused.code, "PERMISSION_DENIED")
      }
      const revoked = journal.status("status-plan", contextOf(baseBinding, { revoked: true }) as never)
      assert.ok(revoked.ok && revoked.status.restricted === true && revoked.status.result === undefined)
      assert.equal("code" in journal.status("no-such-plan", contextOf(baseBinding) as never), true)
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("the kit refuses every leak of an effect: deny method on RPC or tool route", async () => {
  const checked = checkManifest(
    manifest((m) => {
      m.methods["blocked_write"] = { class: "write", accounts: "none", effect: "deny" }
    }),
  )
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) return
  const run = (reply: { rpc: "deny" | "allow"; tool: "deny" | "allow" }): { host: HostRun; calls: string[] } => {
    const calls: string[] = []
    const host: HostRun = {
      host: "embedded-sdk",
      version: "2.6.7",
      tools: [],
      agents: [],
      asks: [],
      promptedAsks: [],
      providerRefusals: [],
      calls: [],
      rpc: { id: "demo", methods: [], events: [] },
      call: async (method) => {
        calls.push(`rpc:${method}`)
        return reply.rpc === "deny" ? { ok: false, code: "PERMISSION_DENIED", message: "denied" } : { ok: true, output: {} }
      },
      invokeTool: async (permission) => {
        calls.push(`tool:${permission}`)
        return reply.tool === "deny" ? { ok: false, code: "PERMISSION_DENIED", message: "denied" } : { ok: true, output: {} }
      },
      session: async () => "ses_denied",
      assert: async () => ({ ok: true }),
      close: async () => {},
    }
    return { host, calls }
  }
  const clean = run({ rpc: "deny", tool: "deny" })
  assert.deepEqual(await deniedFindings(checked.value, clean.host, {}, ["work"]), [])
  assert.deepEqual(clean.calls.sort(), ["rpc:blocked_write", "tool:demo.blocked_write"])
  const leakyRpc = run({ rpc: "allow", tool: "deny" })
  const rpcFindings = await deniedFindings(checked.value, leakyRpc.host, {}, ["work"])
  assert.equal(rpcFindings.length, 1)
  assert.equal(rpcFindings[0]!.id, "T1.denied-routes")
  assert.match(rpcFindings[0]!.message, /RPC call/)
  const leakyTool = run({ rpc: "deny", tool: "allow" })
  const toolFindings = await deniedFindings(checked.value, leakyTool.host, {}, ["work"])
  assert.equal(toolFindings.length, 1)
  assert.equal(toolFindings[0]!.id, "T1.denied-routes")
  assert.match(toolFindings[0]!.message, /tool call/)
})

test("declared confirmation-policy vectors hold for computed v2 manifests", () => {
  const fixture = JSON.parse(readFileSync(join(root, "fixtures/v2/execution/policy.json"), "utf8")) as {
    version: number
    kind: string
    base: string
    cases: readonly { readonly name: string; readonly method: string; readonly rule: "required" | "optional"; readonly patch?: Record<string, unknown> }[]
  }
  assert.equal(fixture.version, 2)
  assert.equal(fixture.kind, "confirmation-policy")
  const base = JSON.parse(readFileSync(join(root, "fixtures/v2/execution", fixture.base), "utf8")) as Record<string, unknown>
  for (const row of fixture.cases) {
    const candidate = structuredClone(base) as Record<string, unknown>
    for (const [dotted, value] of Object.entries(row.patch ?? {})) {
      const parts = dotted.split(".")
      let current: Record<string, unknown> | unknown[] = candidate
      for (const part of parts.slice(0, -1)) current = (current as Record<string, unknown>)[part] as Record<string, unknown> | unknown[]
      const last = parts[parts.length - 1]!
      if (Array.isArray(current)) current[Number(last)] = value
      else (current as Record<string, unknown>)[last] = value
    }
    const checked = checkManifest(candidate)
    assert.equal(checked.ok, true, `${row.name}: ${checked.ok ? "" : checked.problems.join("; ")}`)
    if (!checked.ok) continue
    assert.equal(confirmationRule(checked.value, row.method), row.rule, row.name)
  }
})

test("confirmation rules classify native, raw, read-class, metered and denied methods", () => {
  const checked = checkManifest(
    manifest((m) => {
      m.methods["metered_query"] = { class: "read", accounts: "none", operations: ["demo.query.run"] }
      m.methods["read_commit_plan"] = { class: "read", accounts: "none", plans: true }
      m.methods["read_commit"] = { class: "read", accounts: "none", commits: "read_commit_plan" }
      m.methods["ask_read"] = { class: "read", accounts: "none", effect: "ask" }
      m.methods["deny_write"] = { class: "write", accounts: "none", effect: "deny" }
      m.methods["mcp:raw_send"] = { class: "send" }
      m.sources.push({
        id: "demo.metered",
        kind: "events",
        category: "work",
        private: true,
        reads: "message",
        operations: ["demo.query.run"],
        method: "metered_query",
        cost: { class: "metered", units: [{ per: "query", usd: 0.01 }] },
      })
    }),
  )
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) return
  assert.equal(confirmationRule(checked.value, "plan_send"), "optional")
  assert.equal(confirmationRule(checked.value, "send_message"), "required")
  assert.equal(confirmationRule(checked.value, "read_commit"), "required")
  assert.equal(confirmationRule(checked.value, "metered_query"), "required")
  assert.equal(confirmationRule(checked.value, "ask_read"), "required")
  assert.equal(confirmationRule(checked.value, "deny_write"), "required")
  assert.equal(confirmationRule(checked.value, "mcp:raw_send"), "required")
  assert.equal(confirmationRule(checked.value, "events_list"), "optional")
  assert.equal(confirmationRule(checked.value, "declared_nowhere"), "required")
})

// ── host-side authenticated adapter ────────────────────────────────────────────────────────────────────────────────

const demo = (() => {
  const checked = checkManifest(
    manifest((m) => {
      m.plugin.name = "demo"
      m.methods = {
        status: { class: "read", accounts: "none" },
        plan_send: { class: "read", plans: true, accounts: "none" },
        send_message: { class: "send", commits: "plan_send", accounts: "none", operations: ["demo.messages.create"] },
      }
      m.sources = []
      m.actions = [
        {
          id: "demo.messages.send",
          title: "Send",
          description: "Send one message.",
          reversible: false,
          effects: ["notify"],
          preview: "plan_send",
          commit: "send_message",
          input: { type: "object", properties: { text: { type: "string", title: "Text" } }, required: ["text"], additionalProperties: false },
          output: { type: "object", properties: { sent: { type: "boolean" } }, required: ["sent"], additionalProperties: false },
        },
      ]
      delete m.accounts
    }),
  )
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
})()
const demoInstalled = installed(demo)
const DEMO_CONSUMER = "consumer:act"
const DEMO_ACCOUNT = "default"
const DEMO_NOW = 1_800_000_000
const authBase: AuthenticatedExecution = {
  operationId: "op:adapter-test",
  package: demoInstalled.package,
  plugin: "demo",
  manifest: demoInstalled.hash,
  action: "demo.messages.send",
  capability: "demo.send_message",
  previewMethod: "plan_send",
  commitMethod: "send_message",
  consumer: DEMO_CONSUMER,
  account: DEMO_ACCOUNT,
  principal: { actor: { kind: "person", id: "person:ana" } },
  effects: ["notify"],
  credential: "credential:work",
  policyVersion: "policy:1",
  authority: { access: "all", grantRev: 1 },
  authorityExpiresAt: 1_800_000_100_000,
  targets: { note: "note-1", revision: "rev-1" },
}

function fakeHost(auth: AuthenticatedExecution | undefined): {
  host: AuthenticatedActHost
  calls: { method: string; sessionID: string; input: Readonly<Record<string, unknown>>; rules: readonly unknown[]; grant?: string; consumer?: string }[]
  sessions: Map<string, AuthenticatedExecution | undefined>
  state: { auth: AuthenticatedExecution | undefined; failCommit: boolean; dispatch: number; plans: number }
} {
  const state = { auth, failCommit: false, dispatch: 0, plans: 0 }
  const sessions = new Map<string, AuthenticatedExecution | undefined>()
  const calls: { method: string; sessionID: string; input: Readonly<Record<string, unknown>>; rules: readonly unknown[]; grant?: string; consumer?: string }[] = []
  let sessionCounter = 0
  const host: AuthenticatedActHost = {
    async openSession({ rules }) {
      const id = `ses_${++sessionCounter}`
      sessions.set(id, state.auth === undefined ? undefined : structuredClone(state.auth))
      return { sessionID: id, close: async () => void sessions.delete(id) }
    },
    async status() {
      return { name: "demo", accounts: [{ alias: DEMO_ACCOUNT }, { alias: "work" }] }
    },
    async authenticate() {
      return state.auth === undefined ? undefined : structuredClone(state.auth)
    },
    async call(request) {
      const auth = sessions.get(request.sessionID)
      if (auth === undefined) throw new Error("UNAVAILABLE: the fenced session has no authenticated context. Next step: authenticate the session.")
      calls.push({
        method: request.method,
        sessionID: request.sessionID,
        input: request.input,
        rules: [],
        ...(request.grant === undefined ? {} : { grant: request.grant }),
        ...(request.consumer === undefined ? {} : { consumer: request.consumer }),
      })
      if (request.method === "plan_send") {
        const planId = `plan_${++state.plans}`
        return {
          trust: "untrusted",
          output: { sent: true },
          changes: ["Sends one note"],
          cost: { class: "free" },
          planId,
          method: "send_message",
        }
      }
      if (request.method === "send_message") {
        if (request.input["planId"] === undefined) throw new Error("PLAN_INVALID: no plan. Next step: preview first.")
        state.dispatch += 1
        if (state.failCommit) throw new Error("UNAVAILABLE: the response was lost after dispatch. Next step: check status.")
        return { trust: "untrusted", output: { sent: true } }
      }
      throw new Error(`UNAVAILABLE: unexpected method ${request.method}. Next step: check the fixture.`)
    },
  }
  return { host, calls, sessions, state }
}

function demoGrant(
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"],
  planId: string,
  overrides: Partial<Parameters<typeof signGrant>[0]> = {},
  jti = `grant_${planId}_${Math.random().toString(36).slice(2)}`,
): string {
  return signGrant({
    key: privateKey,
    kid: "host_test",
    audience: demoInstalled.package,
    consumer: DEMO_CONSUMER,
    capability: "demo.send_message",
    account: DEMO_ACCOUNT,
    act: "demo.messages.send",
    manifest: demoInstalled.hash,
    input: { planId },
    iat: DEMO_NOW,
    exp: DEMO_NOW + 60,
    jti,
    cfm: true,
    ...overrides,
  })
}

function actRequest(overrides: Partial<ActRequest> = {}): ActRequest {
  return {
    installed: demoInstalled,
    action: "demo.messages.send",
    grant: { consumer: DEMO_CONSUMER, action: "demo.messages.send", account: DEMO_ACCOUNT, manifestHash: demoInstalled.hash },
    consumer: DEMO_CONSUMER,
    phase: "preview",
    input: { text: "hello" },
    ...overrides,
  }
}

function commitRequest(planId: string, grantToken: string, overrides: Partial<ActRequest> = {}): ActRequest {
  const base = actRequest()
  return {
    installed: base.installed,
    action: base.action,
    grant: base.grant,
    consumer: base.consumer,
    phase: "commit",
    planId,
    grantToken,
    ...overrides,
  }
}

test("adapter refuses a denied preview or commit method before authentication, approval or dispatch", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-adapter-deny-"))
  try {
    const denied = checkManifest(
      manifest((m) => {
        m.plugin.name = "demo"
        m.methods = {
          status: { class: "read", accounts: "none" },
          plan_send: { class: "read", plans: true, accounts: "none" },
          send_message: { class: "send", commits: "plan_send", accounts: "none", effect: "deny", operations: ["demo.messages.create"] },
        }
        m.sources = []
        m.actions = [
          {
            id: "demo.messages.send",
            title: "Send",
            description: "Send one message.",
            reversible: false,
            effects: ["notify"],
            preview: "plan_send",
            commit: "send_message",
            input: { type: "object", properties: { text: { type: "string", title: "Text" } }, required: ["text"], additionalProperties: false },
            output: { type: "object", properties: { sent: { type: "boolean" } }, required: ["sent"], additionalProperties: false },
          },
        ]
        delete m.accounts
      }),
    )
    assert.equal(denied.ok, true, denied.ok ? "" : denied.problems.join("\n"))
    if (!denied.ok) return
    const deniedInstalled = installed(denied.value)
    const journal = openExecutionJournal({ path: join(directory, "deny.sqlite"), now: () => 1_800_000_000_000 })
    try {
      const grants = { keys: { keys: { host_test: publicKey } }, audience: deniedInstalled.package, now: () => DEMO_NOW }
      const fake = fakeHost(authBase)
      const preview = await executeAct(fake.host, {
        installed: deniedInstalled,
        action: "demo.messages.send",
        grant: { consumer: DEMO_CONSUMER, action: "demo.messages.send", account: DEMO_ACCOUNT, manifestHash: deniedInstalled.hash },
        consumer: DEMO_CONSUMER,
        phase: "preview",
        input: { text: "hello" },
        journal,
        grants,
      })
      assert.equal(preview.ok, false)
      if (!preview.ok) assert.equal(preview.failure.code, "PERMISSION_DENIED")
      const commit = await executeAct(fake.host, {
        installed: deniedInstalled,
        action: "demo.messages.send",
        grant: { consumer: DEMO_CONSUMER, action: "demo.messages.send", account: DEMO_ACCOUNT, manifestHash: deniedInstalled.hash },
        consumer: DEMO_CONSUMER,
        phase: "commit",
        planId: "any-plan",
        grantToken: demoGrant(privateKey, "any-plan", { audience: deniedInstalled.package, manifest: deniedInstalled.hash }),
        journal,
        grants,
      })
      assert.equal(commit.ok, false)
      if (!commit.ok) assert.equal(commit.failure.code, "PERMISSION_DENIED")
      assert.equal(fake.calls.length, 0, "a denied method never opens a host call or asks for approval")
      assert.equal(fake.state.dispatch, 0)
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("the adapter passes frozen actual input and planId to authenticate and rechecks after approval", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-adapter-recheck-"))
  try {
    const journal = openExecutionJournal({ path: join(directory, "recheck.sqlite"), now: () => 1_800_000_000_000 })
    try {
      const grants = { keys: { keys: { host_test: publicKey } }, audience: demoInstalled.package, now: () => DEMO_NOW }
      const fake = fakeHost(authBase)
      const authRequests: Parameters<AuthenticatedActHost["authenticate"]>[0][] = []
      const originalAuthenticate = fake.host.authenticate.bind(fake.host)
      fake.host.authenticate = async (request) => {
        authRequests.push(request)
        return originalAuthenticate(request)
      }
      const originalCall = fake.host.call.bind(fake.host)
      let mutateAfterPreview = false
      fake.host.call = async (request) => {
        const answer = await originalCall(request)
        if (mutateAfterPreview && request.method === "plan_send") {
          fake.state.auth = { ...authBase, targets: { note: "note-2", revision: "rev-2" } }
        }
        return answer
      }
      const preview = await executeAct(fake.host, { ...actRequest(), journal, grants })
      assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
      if (!preview.ok || preview.phase !== "preview") return
      assert.equal(authRequests.length, 2, "preview authenticates before and again after the approval step")
      assert.deepEqual(authRequests[0]!.input, { text: "hello" })
      assert.equal(Object.isFrozen(authRequests[0]!.input), true)
      assert.equal(authRequests[0]!.planId, undefined)
      const planId = preview.preview.planId
      const commit = await executeAct(fake.host, { ...commitRequest(planId, demoGrant(privateKey, planId, {}, "adapter-recheck-1")), journal, grants })
      assert.equal(commit.ok, true, commit.ok ? "" : commit.failure.message)
      const commitAuth = authRequests.slice(2)
      assert.ok(commitAuth.length >= 2)
      for (const request of commitAuth) {
        assert.equal(request.phase, "commit")
        assert.equal(request.planId, planId)
        assert.deepEqual(request.input, { planId })
        assert.equal(Object.isFrozen(request.input), true)
      }
      assert.equal(fake.state.dispatch, 1)

      const changed = fakeHost(authBase)
      authRequests.length = 0
      const changedAuth = changed.host.authenticate.bind(changed.host)
      changed.host.authenticate = async (request) => {
        authRequests.push(request)
        return changedAuth(request)
      }
      const changedCall = changed.host.call.bind(changed.host)
      changed.host.call = async (request) => {
        const answer = await changedCall(request)
        if (request.method === "plan_send") changed.state.auth = { ...authBase, targets: { note: "note-2", revision: "rev-2" } }
        return answer
      }
      const changedJournal = openExecutionJournal({ path: join(directory, "changed.sqlite"), now: () => 1_800_000_000_000 })
      try {
        const refused = await executeAct(changed.host, { ...actRequest(), journal: changedJournal, grants })
        assert.equal(refused.ok, false)
        if (!refused.ok) assert.equal(refused.failure.code, "PLAN_INVALID")
        assert.equal(changed.state.dispatch, 0)
        assert.equal(authRequests.length, 2, "the recheck saw the changed authority before recording the plan")
      } finally {
        changedJournal.close()
      }
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("direct executions use a durable caller/request key, refuse missing grants and replay fresh grants without dispatch", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-direct-key-"))
  try {
    const journal = openExecutionJournal({ path: join(directory, "direct.sqlite"), now: () => 1_800_000_000_000 })
    try {
      const unprotected = journal.beginDirect({ ...baseBinding, input: baseInput })
      assert.equal(unprotected.ok, false)
      if (!unprotected.ok) assert.equal(unprotected.code, "OPTIONS_INVALID")
      const firstGrant = claimsFor(baseBinding, "direct", baseInput, { jti: "direct-key-1" })
      const first = journal.beginDirect({ ...baseBinding, input: baseInput, grant: firstGrant })
      assert.ok(first.ok && first.kind === "executing")
      if (!first.ok || first.kind !== "executing") return
      assert.match(first.claim.planId, /^direct:[A-Za-z0-9_-]{43}$/)
      assert.equal(journal.beginDispatch(first.claim).ok, true)
      assert.equal(journal.complete(first.claim, { done: true }).ok, true)
      const sameGrant = journal.beginDirect({ ...baseBinding, input: baseInput, grant: firstGrant })
      assert.equal(sameGrant.ok, false)
      if (!sameGrant.ok) assert.equal(sameGrant.code, "GRANT_INVALID")
      const freshGrant = claimsFor(baseBinding, "direct", baseInput, { jti: "direct-key-2" })
      const replay = journal.beginDirect({ ...baseBinding, input: baseInput, grant: freshGrant })
      assert.ok(replay.ok && replay.kind === "replayed")
      if (replay.ok && replay.kind === "replayed") {
        assert.equal(replay.planId, first.claim.planId, "the authenticated caller/request key finds the durable execution")
        assert.deepEqual(replay.result, { done: true })
      }
      const status = journal.status(first.claim.planId, contextOf(baseBinding) as never)
      assert.ok(status.ok && status.status.state === "succeeded")
      const otherInput = journal.beginDirect({
        ...baseBinding,
        input: { ...baseInput, text: "different" },
        grant: claimsFor(baseBinding, "direct", { ...baseInput, text: "different" }, { jti: "direct-key-3" }),
      })
      assert.equal(otherInput.ok, false, "the same operation id cannot change its bound input")
      if (!otherInput.ok) assert.equal(otherInput.code, "PLAN_INVALID")
      const distinctBinding: ExecutionBinding & { readonly operationId: string } = { ...baseBinding, operationId: "op:base-distinct" }
      const distinctOperation = journal.beginDirect({
        ...distinctBinding,
        input: { ...baseInput, text: "different" },
        grant: claimsFor(distinctBinding, "direct", { ...baseInput, text: "different" }, { jti: "direct-key-4" }),
      })
      assert.ok(distinctOperation.ok && distinctOperation.kind === "executing")
      if (distinctOperation.ok && distinctOperation.kind === "executing") assert.notEqual(distinctOperation.claim.planId, first.claim.planId)
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("fail honors the durable dispatched marker over contradictory options and never clears uncertainty", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-dispatch-marker-"))
  try {
    const journal = openExecutionJournal({ path: join(directory, "marker.sqlite"), now: () => 1_800_000_000_000 })
    try {
      assert.equal(journal.recordPlan({ ...baseBinding, planId: "marker-plan", input: baseInput, plan: basePlan }).ok, true)
      const reserved = journal.reserve("marker-plan", contextOf(baseBinding) as never)
      assert.ok(reserved.ok)
      if (!reserved.ok) return
      const grant = claimsFor(baseBinding, "marker-plan", baseInput, { jti: "marker-grant" })
      const claimed = journal.claim(reserved.reservation, { grant })
      assert.ok(claimed.ok && claimed.kind === "executing")
      if (!claimed.ok || claimed.kind !== "executing") return
      assert.equal(journal.beginDispatch(claimed.claim).ok, true)
      assert.equal(journal.fail(claimed.claim, { code: "UNAVAILABLE", what: "contradictory non-dispatch claim" }, { dispatched: false }).ok, true)
      const uncertain = journal.status("marker-plan", contextOf(baseBinding) as never)
      assert.ok(uncertain.ok)
      if (!uncertain.ok) return
      assert.equal(uncertain.status.state, "uncertain", "a dispatched marker dominates options.dispatched: false")
      assert.equal(uncertain.status.result, undefined)
      assert.equal(journal.fail(claimed.claim, { code: "UNAVAILABLE", what: "second clear attempt" }, { dispatched: false }).ok, false)
      assert.equal(journal.complete(claimed.claim, { cleared: true }).ok, false)
      const again = journal.status("marker-plan", contextOf(baseBinding) as never)
      assert.ok(again.ok && again.status.state === "uncertain")
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("direct execution ids require a stable operation id, replay across expiry renewal, refuse changed bindings and uncertain duplicates, and separate distinct ids", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-operation-id-"))
  try {
    const base = 1_800_000_000_000
    let clock = base
    const journal = openExecutionJournal({ path: join(directory, "operations.sqlite"), now: () => clock })
    try {
      const initial: ExecutionBinding & { readonly operationId: string } = { ...baseBinding, operationId: "op:stable-1", authorityExpiresAt: base + 10_000 }
      const first = journal.beginDirect({
        ...initial,
        input: baseInput,
        grant: claimsFor(initial, "direct", baseInput, { exp: 1_800_000_060, jti: "op-grant-1" }),
      })
      assert.ok(first.ok && first.kind === "executing")
      if (!first.ok || first.kind !== "executing") return
      const firstPlanId = first.claim.planId
      assert.equal(journal.beginDispatch(first.claim).ok, true)
      assert.equal(journal.complete(first.claim, { done: 1 }).ok, true)

      clock = base + 20_000
      const renewed: ExecutionBinding & { readonly operationId: string } = { ...initial, authorityExpiresAt: base + 100_000 }
      const replayed = journal.beginDirect({
        ...renewed,
        input: baseInput,
        grant: claimsFor(renewed, "direct", baseInput, { exp: 1_800_000_120, jti: "op-grant-2" }),
      })
      assert.ok(replayed.ok && replayed.kind === "replayed", "the same operation id is found across renewed expiry")
      if (replayed.ok && replayed.kind === "replayed") {
        assert.equal(replayed.planId, firstPlanId)
        assert.deepEqual(replayed.result, { done: 1 })
      }

      const changedInput = journal.beginDirect({
        ...renewed,
        input: { ...baseInput, text: "changed" },
        grant: claimsFor(renewed, "direct", { ...baseInput, text: "changed" }, { exp: 1_800_000_120, jti: "op-change-input" }),
      })
      assert.equal(changedInput.ok, false)
      if (!changedInput.ok) assert.equal(changedInput.code, "PLAN_INVALID")

      const changedTargets: ExecutionBinding & { readonly operationId: string } = { ...renewed, targets: { note: "note-2", revision: "rev-2" } }
      const changedTargetsResult = journal.beginDirect({
        ...changedTargets,
        input: baseInput,
        grant: claimsFor(changedTargets, "direct", baseInput, { exp: 1_800_000_120, jti: "op-change-target" }),
      })
      assert.equal(changedTargetsResult.ok, false)
      if (!changedTargetsResult.ok) assert.equal(changedTargetsResult.code, "PLAN_INVALID")

      const changedCaller: ExecutionBinding & { readonly operationId: string } = {
        ...renewed,
        principal: { actor: { kind: "person", id: "person:mallory" } },
      }
      const changedCallerResult = journal.beginDirect({
        ...changedCaller,
        input: baseInput,
        grant: claimsFor(changedCaller, "direct", baseInput, { exp: 1_800_000_120, jti: "op-change-caller" }),
      })
      assert.equal(changedCallerResult.ok, false)
      if (!changedCallerResult.ok) assert.equal(changedCallerResult.code, "PERMISSION_DENIED")

      const shortened: ExecutionBinding & { readonly operationId: string } = { ...initial, authorityExpiresAt: base + 5_000 }
      clock = base + 1_000
      const shortenedResult = journal.beginDirect({
        ...shortened,
        input: baseInput,
        grant: claimsFor(shortened, "direct", baseInput, { exp: 1_800_000_060, jti: "op-shorten-expiry" }),
      })
      assert.equal(shortenedResult.ok, false)
      if (!shortenedResult.ok) assert.equal(shortenedResult.code, "PLAN_INVALID")

      clock = base + 20_000
      const distinct: ExecutionBinding & { readonly operationId: string } = { ...renewed, operationId: "op:stable-2" }
      const second = journal.beginDirect({
        ...distinct,
        input: baseInput,
        grant: claimsFor(distinct, "direct", baseInput, { exp: 1_800_000_120, jti: "op-distinct-grant-1" }),
      })
      assert.ok(second.ok && second.kind === "executing", "a distinct operation id starts a separate approved operation")
      if (!second.ok || second.kind !== "executing") return
      assert.notEqual(second.claim.planId, firstPlanId)
      assert.equal(journal.beginDispatch(second.claim).ok, true)
      assert.equal(journal.fail(second.claim, { code: "UNAVAILABLE", what: "provider response lost" }, { dispatched: false }).ok, true)
      const duplicateUncertain = journal.beginDirect({
        ...distinct,
        input: baseInput,
        grant: claimsFor(distinct, "direct", baseInput, { exp: 1_800_000_120, jti: "op-distinct-grant-2" }),
      })
      assert.equal(duplicateUncertain.ok, false)
      if (!duplicateUncertain.ok) assert.equal(duplicateUncertain.code, "PLAN_USED")
      const stillUncertain = journal.status(second.claim.planId, contextOf(distinct) as never)
      assert.ok(stillUncertain.ok && stillUncertain.status.state === "uncertain")

      const missingOperation = journal.beginDirect({
        ...baseBinding,
        operationId: undefined as never,
        input: baseInput,
        grant: claimsFor(baseBinding, "direct", baseInput, { exp: 1_800_000_120, jti: "op-missing" }),
      })
      assert.equal(missingOperation.ok, false)
      if (!missingOperation.ok) assert.equal(missingOperation.code, "OPTIONS_INVALID")

      const sameAsGrant: ExecutionBinding & { readonly operationId: string } = { ...baseBinding, operationId: "op-equals-grant" }
      const equalsGrant = journal.beginDirect({
        ...sameAsGrant,
        input: baseInput,
        grant: claimsFor(sameAsGrant, "direct", baseInput, { exp: 1_800_000_120, jti: "op-equals-grant" }),
      })
      assert.equal(equalsGrant.ok, false)
      if (!equalsGrant.ok) assert.equal(equalsGrant.code, "GRANT_INVALID")
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("beginDispatch samples clock only after acquiring the SQLite write lock, so a late lock cannot dispatch an expired plan", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-lock-time-"))
  const path = join(directory, "lock.sqlite")
  const locker = new DatabaseSync(path)
  try {
    const expiresAt = Date.now() + 1800
    const journal = openExecutionJournal({ path })
    try {
      assert.equal(journal.recordPlan({ ...baseBinding, planId: "lock-plan", input: baseInput, plan: basePlan, expiresAt }).ok, true)
      const reserved = journal.reserve("lock-plan", contextOf(baseBinding) as never)
      assert.ok(reserved.ok)
      if (!reserved.ok) return
      const grant = claimsFor(baseBinding, "lock-plan", baseInput, { exp: Math.floor((Date.now() + 60_000) / 1000), jti: "lock-grant" })
      const claimed = journal.claim(reserved.reservation, { grant })
      assert.ok(claimed.ok && claimed.kind === "executing")
      if (!claimed.ok || claimed.kind !== "executing") return
      locker.exec("PRAGMA busy_timeout = 5000")
      locker.exec("BEGIN IMMEDIATE")
      const script = `
        const { openExecutionJournal } = await import(${JSON.stringify(journalModule)})
        const journal = openExecutionJournal({ path: process.env.LOCK_JOURNAL })
        const claim = JSON.parse(process.env.LOCK_CLAIM)
        process.stdout.write("CALL\\n")
        const answer = journal.beginDispatch(claim)
        process.stdout.write(JSON.stringify(answer))
        journal.close()
      `
      const child = spawn(process.execPath, ["--input-type=module", "-e", script], {
        env: { ...process.env, LOCK_JOURNAL: path, LOCK_CLAIM: JSON.stringify(claimed.claim) },
        stdio: ["ignore", "pipe", "pipe"],
      })
      let stdout = ""
      let released = false
      const release = () => {
        if (released) return
        released = true
        try {
          locker.exec("COMMIT")
        } catch {
          // The test's child already finished or the lock was already released.
        }
        try {
          locker.close()
        } catch {
          // Closing an already closed locker is harmless.
        }
      }
      const completion = new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
        let stderr = ""
        let timer: ReturnType<typeof setTimeout> | undefined
        child.stdout.on("data", (chunk: Buffer | string) => {
          stdout += String(chunk)
          if (stdout.includes("CALL\n") && timer === undefined) {
            const wait = Math.max(100, expiresAt + 200 - Date.now())
            timer = setTimeout(release, wait)
          }
        })
        child.stderr.on("data", (chunk: Buffer | string) => void (stderr += String(chunk)))
        child.on("close", (code) => {
          if (timer !== undefined) clearTimeout(timer)
          release()
          resolve({ code, stdout, stderr })
        })
      })
      const result = await completion
      assert.equal(result.code, 0, result.stderr)
      const jsonStart = stdout.indexOf("{")
      const answer = JSON.parse(stdout.slice(jsonStart)) as { ok: boolean; code?: string }
      assert.equal(answer.ok, false, "the expired plan must not dispatch after a late lock")
      assert.equal(answer.code, "PLAN_INVALID")
      const status = journal.status("lock-plan", contextOf(baseBinding) as never)
      assert.ok(status.ok && status.status.state === "failed")
    } finally {
      journal.close()
    }
  } finally {
    try {
      locker.close()
    } catch {
      // Already closed by release.
    }
    await rm(directory, { recursive: true, force: true })
  }
})

test("the authenticated adapter runs a preview and commit in distinct fenced sessions and status never dispatches", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-adapter-"))
  try {
    let clock = 1_800_000_000_000
    const journal = openExecutionJournal({ path: join(directory, "host.sqlite"), now: () => clock })
    try {
      const grants = { keys: { keys: { host_test: publicKey } }, audience: demoInstalled.package, now: () => DEMO_NOW }
      const fake = fakeHost(authBase)
      const preview = await executeAct(fake.host, { ...actRequest(), journal, grants })
      assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
      if (!preview.ok || preview.phase !== "preview") return
      assert.equal(fake.calls.filter((call) => call.method === "send_message").length, 0, "preview dispatches nothing")
      const planId = preview.preview.planId
      const previewSession = fake.calls.find((call) => call.method === "plan_send")!.sessionID

      // A new fenced commit session re-authenticates the same logical context.
      const token = demoGrant(privateKey, planId, {}, "adapter-grant-1")
      const commit = await executeAct(fake.host, {
        ...commitRequest(planId, token),
        journal,
        grants,
      })
      assert.equal(commit.ok, true, commit.ok ? "" : commit.failure.message)
      if (!commit.ok || commit.phase !== "commit") return
      assert.deepEqual(commit.result.output, { sent: true })
      const commitSession = fake.calls.find((call) => call.method === "send_message")!.sessionID
      assert.notEqual(commitSession, previewSession, "preview and commit use distinct fenced transport sessions")
      assert.equal(fake.state.dispatch, 1)

      // An authorised status lookup returns the stored result without running the handler.
      const status = await executionStatus(fake.host, { journal, installed: demoInstalled, action: "demo.messages.send", planId, consumer: DEMO_CONSUMER })
      assert.equal(status.ok, true)
      if (!status.ok) return
      assert.equal(status.status.state, "succeeded")
      assert.equal(status.status.restricted, false)
      assert.deepEqual((status.status.result as { output: { sent: boolean } }).output, { sent: true })
      assert.equal(fake.state.dispatch, 1)
      assert.equal(fake.calls.filter((call) => call.method === "send_message").length, 1)

      // A duplicate commit with a fresh grant replays the stored result and never calls the host again.
      const replay = await executeAct(fake.host, {
        ...commitRequest(planId, demoGrant(privateKey, planId, {}, "adapter-grant-2")),
        journal,
        grants,
      })
      assert.equal(replay.ok, true, replay.ok ? "" : replay.failure.message)
      assert.equal(fake.state.dispatch, 1, "a replay dispatches no second time")
      assert.equal(fake.calls.filter((call) => call.method === "send_message").length, 1)

      // Reusing a spent grant token is refused before dispatch.
      const spent = await executeAct(fake.host, {
        ...commitRequest(planId, token),
        journal,
        grants,
      })
      assert.equal(spent.ok, false)
      if (!spent.ok) assert.equal(spent.failure.code, "GRANT_INVALID")
      assert.equal(fake.state.dispatch, 1)

      // Wrong principal status is refused; revoked status returns the state with the result withheld.
      fake.state.auth = { ...authBase, principal: { actor: { kind: "person", id: "person:mallory" } } }
      const wrong = await executionStatus(fake.host, { journal, installed: demoInstalled, action: "demo.messages.send", planId, consumer: DEMO_CONSUMER })
      assert.equal(wrong.ok, false)
      if (!wrong.ok) assert.equal(wrong.code, "PERMISSION_DENIED")
      fake.state.auth = { ...authBase, revoked: true }
      const revoked = await executionStatus(fake.host, { journal, installed: demoInstalled, action: "demo.messages.send", planId, consumer: DEMO_CONSUMER })
      assert.equal(revoked.ok, true)
      if (revoked.ok) {
        assert.equal(revoked.status.restricted, true)
        assert.equal(revoked.status.result, undefined)
        assert.equal(revoked.status.state, "succeeded")
      }
      assert.equal(fake.state.dispatch, 1)
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("the adapter refuses changed caller, consumer, account, target, expiry and missing authentication before dispatch", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-adapter-refuse-"))
  try {
    let clock = 1_800_000_000_000
    const journal = openExecutionJournal({ path: join(directory, "host.sqlite"), now: () => clock })
    try {
      const grants = { keys: { keys: { host_test: publicKey } }, audience: demoInstalled.package, now: () => DEMO_NOW }
      const fake = fakeHost(authBase)
      const preview = await executeAct(fake.host, { ...actRequest(), journal, grants })
      assert.equal(preview.ok, true)
      if (!preview.ok || preview.phase !== "preview") return
      const planId = preview.preview.planId
      const cases: readonly { readonly name: string; readonly change: () => void; readonly code: string; readonly request?: Partial<ActRequest> }[] = [
        { name: "changed caller", change: () => (fake.state.auth = { ...authBase, principal: { actor: { kind: "person", id: "person:mallory" } } }), code: "PERMISSION_DENIED" },
        { name: "revoked caller", change: () => (fake.state.auth = { ...authBase, revoked: true }), code: "PERMISSION_DENIED" },
        { name: "changed target", change: () => (fake.state.auth = { ...authBase, targets: { note: "note-2", revision: "rev-2" } }), code: "PLAN_INVALID" },
        { name: "changed policy", change: () => (fake.state.auth = { ...authBase, policyVersion: "policy:2" }), code: "PLAN_INVALID" },
        { name: "missing authentication", change: () => (fake.state.auth = undefined), code: "PERMISSION_DENIED" },
        { name: "wrong grant account", change: () => (fake.state.auth = authBase), code: "ACCOUNT_MISMATCH", request: { grant: { consumer: DEMO_CONSUMER, action: "demo.messages.send", account: "work", manifestHash: demoInstalled.hash } } },
      ]
      for (const [index, refusal] of cases.entries()) {
        fake.state.auth = authBase
        refusal.change()
        const token = demoGrant(privateKey, planId, refusal.request?.grant?.account === undefined ? {} : { account: refusal.request.grant.account }, `adapter-refuse-${index}`)
        const outcome = await executeAct(fake.host, {
          ...commitRequest(planId, token, refusal.request ?? {}),
          journal,
          grants,
        })
        assert.equal(outcome.ok, false, refusal.name)
        if (!outcome.ok) assert.equal(outcome.failure.code, refusal.code, refusal.name)
        assert.equal(fake.state.dispatch, 0, `${refusal.name} did not dispatch`)
      }
      // Expiry before dispatch also refuses without an effect.
      fake.state.auth = authBase
      clock += 16 * 60_000
      const expiredGrant = demoGrant(privateKey, planId, {}, "adapter-refuse-expired")
      const expired = await executeAct(fake.host, {
        ...commitRequest(planId, expiredGrant),
        journal,
        grants,
      })
      assert.equal(expired.ok, false)
      if (!expired.ok) assert.equal(expired.failure.code, "PLAN_INVALID")
      assert.equal(fake.state.dispatch, 0)

      // No verified grant setup means the commit route is refused.
      clock = 1_800_000_000_000
      const fake2 = fakeHost(authBase)
      const preview2 = await executeAct(fake2.host, { ...actRequest(), journal: openExecutionJournal({ path: join(directory, "host2.sqlite"), now: () => clock }), grants })
      if (preview2.ok && preview2.phase === "preview") {
        const noKeys = await executeAct(fake2.host, {
          ...commitRequest(preview2.preview.planId, demoGrant(privateKey, preview2.preview.planId)),
          journal: openExecutionJournal({ path: join(directory, "host2.sqlite"), now: () => clock }),
          grants: { keys: { keys: {} }, audience: demoInstalled.package, now: () => DEMO_NOW },
        })
        assert.equal(noKeys.ok, false)
        assert.equal(fake2.state.dispatch, 0)
      }
      const unauthenticated = fakeHost(authBase)
      const missing = await executeAct({ ...unauthenticated.host, authenticate: undefined as never }, { ...actRequest(), journal, grants })
      assert.equal(missing.ok, false)
      if (!missing.ok) assert.equal(missing.failure.code, "PERMISSION_DENIED")
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("the adapter records an ambiguous dispatch as uncertain across restart and never retries it", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-adapter-uncertain-"))
  try {
    let clock = 1_800_000_000_000
    const path = join(directory, "host.sqlite")
    const journal = openExecutionJournal({ path, now: () => clock })
    const grants = { keys: { keys: { host_test: publicKey } }, audience: demoInstalled.package, now: () => DEMO_NOW }
    const fake = fakeHost(authBase)
    const preview = await executeAct(fake.host, { ...actRequest(), journal, grants })
    assert.equal(preview.ok, true)
    if (!preview.ok || preview.phase !== "preview") return
    const planId = preview.preview.planId
    fake.state.failCommit = true
    const commit = await executeAct(fake.host, {
      ...commitRequest(planId, demoGrant(privateKey, planId, {}, "adapter-uncertain-1")),
      journal,
      grants,
    })
    assert.equal(commit.ok, false)
    if (!commit.ok) assert.equal(commit.failure.code, "UNAVAILABLE")
    assert.equal(fake.state.dispatch, 1, "the provider was reached before the lost response")
    journal.close()

    const reopened = openExecutionJournal({ path, now: () => clock })
    try {
      const status = await executionStatus(fake.host, { journal: reopened, installed: demoInstalled, action: "demo.messages.send", planId, consumer: DEMO_CONSUMER })
      assert.equal(status.ok, true)
      if (status.ok) {
        assert.equal(status.status.state, "uncertain")
        assert.equal(status.status.result, undefined)
      }
      const recovered = reopened.recover()
      assert.equal(recovered.uncertain, 0, "an already recorded uncertain outcome stays uncertain")
      fake.state.failCommit = false
      const retry = await executeAct(fake.host, {
        ...commitRequest(planId, demoGrant(privateKey, planId, {}, "adapter-uncertain-2")),
        journal: reopened,
        grants,
      })
      assert.equal(retry.ok, false)
      if (!retry.ok) assert.equal(retry.failure.code, "PLAN_USED")
      assert.equal(fake.state.dispatch, 1, "no automatic or manual retry runs under an uncertain plan")
    } finally {
      reopened.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})


test("confirmation rules apply method effect ask and metered sources before preview and local action shortcuts", () => {
  const checked = checkManifest(
    manifest((m) => {
      m.methods = {
        status: { class: "read", accounts: "none" },
        plan_local: { class: "read", plans: true, accounts: "none", effect: "ask", operations: ["demo.local.plan"] },
        local_commit: { class: "send", commits: "plan_local", accounts: "none", effect: "ask", operations: ["demo.local.commit"] },
        plan_metered: { class: "read", plans: true, accounts: "none", operations: ["demo.metered.plan"] },
        metered_commit: { class: "send", commits: "plan_metered", accounts: "none", operations: ["demo.metered.commit"] },
      }
      delete m.accounts
      m.sources = [
        {
          id: "demo.meteredpreview",
          kind: "events",
          category: "work",
          private: true,
          reads: "message",
          method: "plan_metered",
          operations: ["demo.metered.plan"],
          cost: { class: "metered", units: [{ per: "query", usd: 0.01 }] },
        },
      ]
      m.actions = [
        {
          id: "demo.local",
          title: "Local change",
          description: "A local change.",
          reversible: false,
          effects: ["local"],
          preview: "plan_local",
          commit: "local_commit",
          input: { type: "object", properties: { text: { type: "string", title: "Text" } }, additionalProperties: false },
          output: { type: "object" },
        },
      ]
    }),
  )
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) return
  // The old action shortcut returned optional for the local commit; the old preview shortcut returned optional for
  // both the effect ask preview and the metered source preview, before the independent checks ran.
  assert.equal(confirmationRule(checked.value, "plan_local"), "required")
  assert.equal(confirmationRule(checked.value, "local_commit"), "required")
  assert.equal(confirmationRule(checked.value, "plan_metered"), "required")
  const plainLocal = checkManifest(
    manifest((m) => {
      delete m.accounts
      m.methods = {
        status: { class: "read", accounts: "none" },
        plan_local: { class: "read", plans: true, accounts: "none" },
        local_commit: { class: "send", commits: "plan_local", accounts: "none" },
      }
      m.sources = []
      m.actions = [
        {
          id: "demo.local",
          title: "Local change",
          description: "A local change.",
          reversible: false,
          effects: ["local"],
          preview: "plan_local",
          commit: "local_commit",
          input: { type: "object", properties: { text: { type: "string", title: "Text" } }, additionalProperties: false },
          output: { type: "object" },
        },
      ]
    }),
  )
  assert.equal(plainLocal.ok, true, plainLocal.ok ? "" : plainLocal.problems.join("\n"))
  if (plainLocal.ok) assert.equal(confirmationRule(plainLocal.value, "local_commit"), "required", "a local effect never weakens a send-class commit rule")
})

test("a pruned or missing grant receipt never dispatches and uncertainty is preserved", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-exec-receipt-"))
  try {
    const path = join(directory, "receipt.sqlite")
    const base = 1_800_000_000_000
    let clock = base
    const journal = openExecutionJournal({ path, now: () => clock })
    try {
      const plan = (planId: string) => ({ ...baseBinding, planId, input: baseInput, plan: basePlan })
      // The active execution's receipt is expired but referenced: prune must not delete it, and dispatch must fail.
      assert.equal(journal.recordPlan(plan("receipt-pruned-1")).ok, true)
      const reserved = journal.reserve("receipt-pruned-1", contextOf(baseBinding) as never)
      assert.ok(reserved.ok)
      const claimed = journal.claim(reserved.reservation, { grant: claimsFor(baseBinding, "receipt-pruned-1", baseInput, { exp: 1_800_000_060, jti: "g-receipt-pruned-1" }) })
      assert.ok(claimed.ok && claimed.kind === "executing")
      clock = base + 70_000
      const pruned = journal.prune({ now: clock })
      assert.equal(pruned.grants, 0, "an active execution keeps its required grant receipt")
      const blocked = journal.beginDispatch(claimed.claim)
      assert.equal(blocked.ok, false)
      if (!blocked.ok) assert.equal(blocked.code, "PLAN_INVALID")
      const failed = journal.status("receipt-pruned-1", contextOf(baseBinding) as never)
      assert.ok(failed.ok && failed.status.state === "failed")

      // A missing receipt fails closed rather than treating absence as no grant requirement.
      clock = base
      assert.equal(journal.recordPlan(plan("receipt-missing-1")).ok, true)
      const missingReserved = journal.reserve("receipt-missing-1", contextOf(baseBinding) as never)
      assert.ok(missingReserved.ok)
      const missingClaim = journal.claim(missingReserved.reservation, { grant: claimsFor(baseBinding, "receipt-missing-1", baseInput, { exp: 1_800_000_060, jti: "g-receipt-missing-1" }) })
      assert.ok(missingClaim.ok && missingClaim.kind === "executing")
      const raw = new DatabaseSync(path)
      raw.exec("PRAGMA busy_timeout = 5000")
      raw.prepare("DELETE FROM grant_uses WHERE jti = ?").run("g-receipt-missing-1")
      raw.close()
      const missingDispatch = journal.beginDispatch(missingClaim.claim)
      assert.equal(missingDispatch.ok, false)
      if (!missingDispatch.ok) assert.equal(missingDispatch.code, "GRANT_INVALID")
      const missingStatus = journal.status("receipt-missing-1", contextOf(baseBinding) as never)
      assert.ok(missingStatus.ok && missingStatus.status.state === "failed")

      // A failed uncertain dispatch keeps its uncertainty and its receipt through the reconciliation window.
      clock = base
      assert.equal(journal.recordPlan(plan("receipt-uncertain-1")).ok, true)
      const uncertainReserved = journal.reserve("receipt-uncertain-1", contextOf(baseBinding) as never)
      assert.ok(uncertainReserved.ok)
      const uncertainClaim = journal.claim(uncertainReserved.reservation, { grant: claimsFor(baseBinding, "receipt-uncertain-1", baseInput, { exp: 1_800_000_060, jti: "g-receipt-uncertain-1" }) })
      assert.ok(uncertainClaim.ok && uncertainClaim.kind === "executing")
      assert.equal(journal.beginDispatch(uncertainClaim.claim).ok, true)
      assert.equal(journal.fail(uncertainClaim.claim, { code: "UNAVAILABLE", what: "the provider response was lost" }, { dispatched: true }).ok, true)
      clock = base + 70_000
      const kept = journal.prune({ now: clock })
      assert.equal(kept.records, 0)
      assert.equal(kept.grants, 0, "an uncertain record keeps its receipt as evidence")
      const uncertainStatus = journal.status("receipt-uncertain-1", contextOf(baseBinding) as never)
      assert.ok(uncertainStatus.ok && uncertainStatus.status.state === "uncertain")
      // Terminal tombstones may be pruned by age, but an unresolved uncertain record and its receipt are never pruned.
      clock = base + 8 * 24 * 60 * 60_000
      const cleared = journal.prune({ now: clock })
      assert.equal(cleared.records, 2, "only the two resolved tombstones are pruned")
      assert.equal(cleared.grants, 1, "the unreferenced receipt is pruned while the uncertain record keeps its own")
      const retained = journal.status("receipt-uncertain-1", contextOf(baseBinding) as never)
      assert.ok(retained.ok && retained.status.state === "uncertain", "an unresolved uncertain record survives the prune")
      clock = base + 365 * 24 * 60 * 60_000
      const stillHeld = journal.prune({ now: clock })
      assert.equal(stillHeld.records, 0, "uncertain records are never pruned by age")
      assert.equal(stillHeld.grants, 0, "their receipts are retained as evidence")
      assert.equal(journal.reserve("receipt-uncertain-1", contextOf(baseBinding) as never).ok, false)
      assert.equal(journal.reserve("receipt-pruned-1", contextOf(baseBinding) as never).ok, false)
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("status requires the bound credential and expiries and withholds results after actor, credential or authority expiry", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-exec-expiry-"))
  try {
    const path = join(directory, "expiry.sqlite")
    const base = 1_800_000_000_000
    let clock = base
    const journal = openExecutionJournal({ path, now: () => clock })
    try {
      for (const [field, expiry] of [
        ["actorExpiresAt", base + 50_000],
        ["credentialExpiresAt", base + 60_000],
        ["authorityExpiresAt", base + 70_000],
      ] as const) {
        clock = base
        const binding: ExecutionBinding = { ...baseBinding, credential: "credential:work", [field]: expiry }
        const planId = `expiry-${field}`
        assert.equal(journal.recordPlan({ ...binding, planId, input: baseInput, plan: basePlan }).ok, true)
        const reserved = journal.reserve(planId, contextOf(binding) as never)
        assert.ok(reserved.ok)
        const claimed = journal.claim(reserved.reservation, { grant: claimsFor(binding, planId, baseInput, { exp: 1_800_000_060, jti: `g-${field}` }) })
        assert.ok(claimed.ok && claimed.kind === "executing")
        assert.equal(journal.beginDispatch(claimed.claim).ok, true)
        clock = base + 5
        assert.equal(journal.complete(claimed.claim, { done: field }).ok, true)
        const before = journal.status(planId, contextOf(binding) as never)
        assert.ok(before.ok && before.status.restricted === false && before.status.result !== undefined)
        const missingCredential = contextOf(binding) as Record<string, unknown>
        delete missingCredential["credential"]
        const credentialRefusal = journal.status(planId, missingCredential as never)
        assert.equal(credentialRefusal.ok, false)
        if (!credentialRefusal.ok) assert.equal(credentialRefusal.code, "PERMISSION_DENIED")
        const wrongCredential = journal.status(planId, contextOf(binding, { credential: "credential:other" }) as never)
        assert.equal(wrongCredential.ok, false, `${field}: a different credential must not read the result`)
        const missingExpiry = contextOf(binding) as Record<string, unknown>
        delete missingExpiry[field]
        const omitted = journal.status(planId, missingExpiry as never)
        assert.ok(omitted.ok && omitted.status.restricted === true && omitted.status.result === undefined, `${field}: omitting the bound expiry must not release the result`)
        // Fresh current clock applies after dispatch/completion for every bound expiry path.
        clock = expiry + 1
        const after = journal.status(planId, contextOf(binding) as never)
        assert.ok(after.ok && after.status.restricted === true && after.status.result === undefined, `${field}: an expired binding must not release the result`)
        assert.equal(journal.reserve(planId, contextOf(binding) as never).ok, false, `${field}: an expired replay must not release the stored result`)
      }

      // Also after dispatch while executing, before completion.
      clock = base
      const executingBinding: ExecutionBinding = { ...baseBinding, credential: "credential:work", authorityExpiresAt: base + 40_000 }
      assert.equal(journal.recordPlan({ ...executingBinding, planId: "expiry-executing", input: baseInput, plan: basePlan }).ok, true)
      const executingReserve = journal.reserve("expiry-executing", contextOf(executingBinding) as never)
      assert.ok(executingReserve.ok)
      const executingClaim = journal.claim(executingReserve.reservation, { grant: claimsFor(executingBinding, "expiry-executing", baseInput, { exp: 1_800_000_060, jti: "g-executing-expiry" }) })
      assert.ok(executingClaim.ok && executingClaim.kind === "executing")
      assert.equal(journal.beginDispatch(executingClaim.claim).ok, true)
      clock = base + 40_001
      const whileExecuting = journal.status("expiry-executing", contextOf(executingBinding) as never)
      assert.ok(whileExecuting.ok && whileExecuting.status.state === "executing" && whileExecuting.status.restricted === true && whileExecuting.status.result === undefined)
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("joinPlan joins an existing matching plan idempotently without duplicate insert or owner change", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-join-"))
  try {
    const journal = openExecutionJournal({ path: join(directory, "join.sqlite"), now: () => 1_800_000_000_000 })
    try {
      const record = { ...baseBinding, planId: "join-1", input: baseInput, plan: basePlan }
      const first = journal.joinPlan(record, { owner: "host" })
      assert.ok(first.ok && first.joined === false && first.owner === "host")
      const second = journal.joinPlan(record, { owner: "door" })
      assert.ok(second.ok && second.joined === true && second.owner === "host", "an existing plan keeps its authoritative owner")
      assert.equal(journal.planOwner("join-1"), "host")
      const mismatch = journal.joinPlan({ ...record, plan: { ...basePlan, output: { saved: false } } }, { owner: "host" })
      assert.equal(mismatch.ok, false)
      if (!mismatch.ok) assert.equal(mismatch.code, "PLAN_INVALID")
      const duplicate = journal.recordPlan({ ...record, plan: { ...basePlan, providerHandle: "another" } })
      assert.equal(duplicate.ok, false)
      if (!duplicate.ok) assert.equal(duplicate.code, "PLAN_INVALID")
      const status = journal.status("join-1", contextOf(baseBinding) as never)
      assert.ok(status.ok && status.status.state === "planned")
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("the adapter withholds status results after the authenticated actor, credential or authority expiry", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-adapter-expiry-"))
  try {
    const base = 1_800_000_000_000
    let clock = base
    const journal = openExecutionJournal({ path: join(directory, "host.sqlite"), now: () => clock })
    try {
      const auth: AuthenticatedExecution = {
        ...authBase,
        credential: "credential:work",
        actorExpiresAt: base + 50_000,
        credentialExpiresAt: base + 60_000,
        authorityExpiresAt: base + 70_000,
      }
      const grants = { keys: { keys: { host_test: publicKey } }, audience: demoInstalled.package, now: () => DEMO_NOW }
      const fake = fakeHost(auth)
      const preview = await executeAct(fake.host, { ...actRequest(), journal, grants })
      assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
      if (!preview.ok || preview.phase !== "preview") return
      const planId = preview.preview.planId
      const commit = await executeAct(fake.host, { ...commitRequest(planId, demoGrant(privateKey, planId, {}, "adapter-expiry-1")), journal, grants })
      assert.equal(commit.ok, true, commit.ok ? "" : commit.failure.message)
      assert.equal(fake.state.dispatch, 1)
      clock = base + 5
      const current = await executionStatus(fake.host, { journal, installed: demoInstalled, action: "demo.messages.send", planId, consumer: DEMO_CONSUMER })
      assert.equal(current.ok, true)
      if (current.ok) assert.equal(current.status.restricted, false)
      // Missing authoritative credential or expiry binding cannot release the result.
      fake.state.auth = { ...auth, credential: undefined }
      const missingCredential = await executionStatus(fake.host, { journal, installed: demoInstalled, action: "demo.messages.send", planId, consumer: DEMO_CONSUMER })
      assert.equal(missingCredential.ok, false)
      if (!missingCredential.ok) assert.equal(missingCredential.code, "PERMISSION_DENIED")
      fake.state.auth = { ...auth, actorExpiresAt: undefined }
      const missingExpiry = await executionStatus(fake.host, { journal, installed: demoInstalled, action: "demo.messages.send", planId, consumer: DEMO_CONSUMER })
      assert.equal(missingExpiry.ok, true)
      if (missingExpiry.ok) assert.equal(missingExpiry.status.restricted, true)
      // The same fresh authenticated context after its bound expiry cannot release the stored result.
      fake.state.auth = auth
      clock = base + 50_001
      const expired = await executionStatus(fake.host, { journal, installed: demoInstalled, action: "demo.messages.send", planId, consumer: DEMO_CONSUMER })
      assert.equal(expired.ok, true)
      if (expired.ok) {
        assert.equal(expired.status.state, "succeeded")
        assert.equal(expired.status.restricted, true)
        assert.equal(expired.status.result, undefined)
      }
      const replayAfterExpiry = await executeAct(fake.host, { ...commitRequest(planId, demoGrant(privateKey, planId, {}, "adapter-expiry-2")), journal, grants })
      assert.equal(replayAfterExpiry.ok, false)
      assert.equal(fake.state.dispatch, 1)
      const previewAfterExpiry = await executeAct(fake.host, { ...actRequest(), journal, grants })
      assert.equal(previewAfterExpiry.ok, false)
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("opening an older journal migrates operation_id before its index, recovers honestly and refuses unresolved legacy direct attempts", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-migration-"))
  try {
    const path = join(directory, "legacy.sqlite")
    const base = 1_800_000_000_000
    const legacyNonDispatchInput = { text: "second", note: "note-2" }
    const legacyDoneInput = { text: "legacy-done", note: "note-1" }
    const inserted = new DatabaseSync(path)
    try {
      // The pre-operation_id schema (and even the earlier schema without owner or actor/credential expiries) must open
      // and migrate without creating an index before its column exists.
      inserted.exec(`
        CREATE TABLE executions (
          plan_id TEXT PRIMARY KEY,
          package TEXT NOT NULL,
          plugin TEXT,
          manifest TEXT NOT NULL,
          action TEXT,
          capability TEXT,
          preview_method TEXT NOT NULL,
          commit_method TEXT NOT NULL,
          consumer TEXT NOT NULL,
          account TEXT NOT NULL,
          principal_json TEXT NOT NULL,
          tenant TEXT,
          credential TEXT,
          policy_version TEXT,
          authority_json TEXT NOT NULL,
          targets_json TEXT NOT NULL,
          effects_json TEXT NOT NULL,
          input_digest TEXT NOT NULL,
          preview_digest TEXT NOT NULL,
          plan_json TEXT,
          plan_bytes INTEGER NOT NULL DEFAULT 0,
          state TEXT NOT NULL CHECK (state IN ('planned','reserved','executing','succeeded','failed','uncertain')),
          claimant TEXT,
          claim_epoch INTEGER NOT NULL DEFAULT 0,
          dispatched INTEGER NOT NULL DEFAULT 0,
          intent_json TEXT,
          result_json TEXT,
          result_bytes INTEGER,
          failure_json TEXT,
          grant_jti TEXT,
          authority_expires_at INTEGER,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        );
      `)
      const insert = inserted.prepare(
        `INSERT INTO executions (plan_id, package, plugin, manifest, action, capability, preview_method, commit_method, consumer, account, principal_json, tenant, credential, policy_version, authority_json, targets_json, effects_json, input_digest, preview_digest, plan_json, plan_bytes, state, claimant, claim_epoch, dispatched, intent_json, result_json, result_bytes, failure_json, grant_jti, authority_expires_at, created_at, updated_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, 1, ?, NULL, ?, NULL, NULL, NULL, NULL, ?, ?, ?)`,
      )
      const legacy = (planId: string, input: unknown, state: "executing" | "succeeded", dispatched: number, result: unknown = null): void => {
        const digest = digestInput(input)
        insert.run(
          planId,
          baseBinding.package,
          baseBinding.plugin ?? null,
          baseBinding.manifest,
          baseBinding.action ?? null,
          baseBinding.capability ?? null,
          baseBinding.previewMethod,
          baseBinding.commitMethod,
          baseBinding.consumer,
          baseBinding.account,
          canonicalJson(baseBinding.principal),
          baseBinding.tenant ?? null,
          baseBinding.credential ?? null,
          baseBinding.policyVersion ?? null,
          canonicalJson(baseBinding.authority ?? {}),
          canonicalJson(baseBinding.targets ?? {}),
          JSON.stringify(baseBinding.effects),
          digest,
          digest,
          state,
          state === "executing" ? "legacy-worker" : null,
          dispatched,
          result === null ? null : JSON.stringify(result),
          base,
          base,
          base + 15 * 60_000,
        )
      }
      legacy("direct:legacy-uncertain", baseInput, "executing", 1)
      legacy("direct:legacy-nondispatch", legacyNonDispatchInput, "executing", 0)
      legacy("direct:legacy-done", legacyDoneInput, "succeeded", 1, { legacy: true })
    } finally {
      inserted.close()
    }

    const journal = openExecutionJournal({ path, now: () => base })
    try {
      const checked = new DatabaseSync(path)
      try {
        const columns = (checked.prepare("PRAGMA table_info(executions)").all() as unknown as { readonly name: string }[]).map((column) => column.name)
        for (const column of ["operation_id", "owner", "actor_expires_at", "credential_expires_at"]) assert.ok(columns.includes(column), column)
        const index = checked.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'executions_operation_id'").get()
        assert.ok(index, "the operation_id unique index is created after the column migration")
      } finally {
        checked.close()
      }
      const old = journal.status("direct:legacy-uncertain", contextOf(baseBinding) as never)
      assert.ok(old.ok && old.status.state === "executing", "existing rows survive migration")

      const blockedGrant = claimsFor(baseBinding, "direct", baseInput, { exp: 1_800_000_060, jti: "migration-blocked" })
      const blocked = journal.beginDirect({ ...baseBinding, operationId: "op:after-migration", input: baseInput, grant: blockedGrant })
      assert.equal(blocked.ok, false)
      if (!blocked.ok) assert.equal(blocked.code, "PLAN_USED")
      assert.equal(await journal.grantStore.consume(blockedGrant), true, "a refused legacy collision does not spend its grant")

      const recovered = journal.recover({ now: base })
      assert.equal(recovered.nonDispatchFailed, 1)
      assert.equal(recovered.uncertain, 1)
      const legacyUncertain = journal.status("direct:legacy-uncertain", contextOf(baseBinding) as never)
      assert.ok(legacyUncertain.ok && legacyUncertain.status.state === "uncertain")
      const legacyNonDispatch = journal.status("direct:legacy-nondispatch", contextOf(baseBinding) as never)
      assert.ok(legacyNonDispatch.ok && legacyNonDispatch.status.state === "failed")

      const stillBlockedGrant = claimsFor(baseBinding, "direct", baseInput, { exp: 1_800_000_060, jti: "migration-still-blocked" })
      const stillBlocked = journal.beginDirect({ ...baseBinding, operationId: "op:after-migration-2", input: baseInput, grant: stillBlockedGrant })
      assert.equal(stillBlocked.ok, false, "an unresolved legacy attempt stays refused even under a new operation id")
      if (!stillBlocked.ok) assert.equal(stillBlocked.code, "PLAN_USED")
      assert.equal(await journal.grantStore.consume(stillBlockedGrant), true)

      const legacyDone = journal.status("direct:legacy-done", contextOf(baseBinding) as never)
      assert.ok(legacyDone.ok && legacyDone.status.state === "succeeded")
      if (legacyDone.ok) assert.deepEqual(legacyDone.status.result, { legacy: true })
      const doneCollisionGrant = claimsFor(baseBinding, "direct", legacyDoneInput, { exp: 1_800_000_060, jti: "migration-done-collision" })
      const doneCollision = journal.beginDirect({ ...baseBinding, operationId: "op:legacy-done", input: legacyDoneInput, grant: doneCollisionGrant })
      assert.equal(doneCollision.ok, false)
      if (!doneCollision.ok) assert.equal(doneCollision.code, "PLAN_USED")
      assert.equal(await journal.grantStore.consume(doneCollisionGrant), true)

      const freshInput = { text: "fresh", note: "note-1" }
      const fresh = journal.beginDirect({
        ...baseBinding,
        operationId: "op:fresh-after-migration",
        input: freshInput,
        grant: claimsFor(baseBinding, "direct", freshInput, { exp: 1_800_000_060, jti: "migration-fresh" }),
      })
      assert.ok(fresh.ok && fresh.kind === "executing", "an unrelated new operation works after migration")
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("revoked bindings refuse new direct dispatch and successful replay without spending a grant or releasing a result", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-revoked-direct-"))
  try {
    const journal = openExecutionJournal({ path: join(directory, "revoked.sqlite"), now: () => 1_800_000_000_000 })
    try {
      assert.equal(journal.recordPlan({ ...baseBinding, revoked: true, planId: "revoked-plan", input: baseInput, plan: basePlan }).ok, false)
      const initial: ExecutionBinding & { readonly operationId: string } = { ...baseBinding, operationId: "op:revoked-replay" }
      const first = journal.beginDirect({
        ...initial,
        input: baseInput,
        grant: claimsFor(initial, "direct", baseInput, { exp: 1_800_000_060, jti: "revoked-first" }),
      })
      assert.ok(first.ok && first.kind === "executing")
      if (!first.ok || first.kind !== "executing") return
      assert.equal(journal.beginDispatch(first.claim).ok, true)
      assert.equal(journal.complete(first.claim, { done: true }).ok, true)

      const revokedNew: ExecutionBinding & { readonly operationId: string; readonly revoked: true } = { ...baseBinding, operationId: "op:revoked-new", revoked: true }
      const newGrant = claimsFor(revokedNew, "direct", baseInput, { exp: 1_800_000_060, jti: "revoked-new-grant" })
      const revokedDispatch = journal.beginDirect({ ...revokedNew, input: baseInput, grant: newGrant })
      assert.equal(revokedDispatch.ok, false)
      if (!revokedDispatch.ok) assert.equal(revokedDispatch.code, "PERMISSION_DENIED")
      assert.equal(await journal.grantStore.consume(newGrant), true, "a revoked new direct attempt spends no grant")

      const revokedReplay: ExecutionBinding & { readonly operationId: string; readonly revoked: true } = { ...initial, revoked: true }
      const replayGrant = claimsFor(revokedReplay, "direct", baseInput, { exp: 1_800_000_060, jti: "revoked-replay-grant" })
      const revokedReplayResult = journal.beginDirect({ ...revokedReplay, input: baseInput, grant: replayGrant })
      assert.equal(revokedReplayResult.ok, false)
      if (!revokedReplayResult.ok) assert.equal(revokedReplayResult.code, "PERMISSION_DENIED")
      assert.equal(await journal.grantStore.consume(replayGrant), true, "a revoked replay spends no grant")

      const status = journal.status(first.claim.planId, contextOf(initial) as never)
      assert.ok(status.ok && status.status.state === "succeeded")
      if (status.ok) assert.deepEqual(status.status.result, { done: true })
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("adapter post-dispatch persistence throws remain bounded reconciliation refusals and preserve the dispatched marker", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-adapter-persist-"))
  try {
    for (const mode of ["complete-throws", "host-throws"] as const) {
      const path = join(directory, `${mode}.sqlite`)
      const secret = `provider_secret_${mode}`
      const real = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      try {
        const broken: ExecutionJournal = {
          ...real,
          complete() {
            throw new Error(`complete persistence failed with ${secret}`)
          },
          fail() {
            throw new Error(`fail persistence failed with ${secret}`)
          },
          release() {
            throw new Error(`release persistence failed with ${secret}`)
          },
        }
        const grants = { keys: { keys: { host_test: publicKey } }, audience: demoInstalled.package, now: () => DEMO_NOW }
        const fake = fakeHost(authBase)
        const preview = await executeAct(fake.host, { ...actRequest(), journal: broken, grants })
        assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
        if (!preview.ok || preview.phase !== "preview") return
        const planId = preview.preview.planId
        if (mode === "host-throws") fake.state.failCommit = true
        const commit = await executeAct(fake.host, {
          ...commitRequest(planId, demoGrant(privateKey, planId, {}, `adapter-persist-${mode}`)),
          journal: broken,
          grants,
        })
        assert.equal(commit.ok, false, mode)
        if (!commit.ok) {
          const message = commit.failure.message
          assert.equal(commit.failure.code, "UNAVAILABLE", mode)
          assert.equal(message.includes(secret), false, `${mode}: persistence error text is not exposed`)
          assert.equal(message.includes("provider details"), false, mode)
          assert.equal(/try again/i.test(message), false, `${mode}: no retry instruction`)
          assert.match(message, /Reconcile the outcome from the provider/)
          assert.match(message, /authorised status lookup/)
          assert.ok(message.length < 400, `${mode}: bounded refusal`)
        }
        assert.equal(fake.state.dispatch, 1, mode)
        const before = await executionStatus(fake.host, { journal: real, installed: demoInstalled, action: "demo.messages.send", planId, consumer: DEMO_CONSUMER })
        assert.ok(before.ok && before.status.state === "executing", `${mode}: dispatched marker stays durable after fail() throws`)
        real.close()
        const dead = new DatabaseSync(path)
        try {
          dead.prepare("UPDATE executions SET owner_pid = ?, owner_start = ?, owner_instance = ? WHERE owner_pid = ?").run(2_147_483_646, "dead:process", "dead-instance", process.pid)
        } finally {
          dead.close()
        }
        const reopened = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
        try {
          const recovered = reopened.recover()
          assert.equal(recovered.uncertain, 1, mode)
          assert.equal(recovered.nonDispatchFailed, 0, mode)
        } finally {
          reopened.close()
        }
      } finally {
        real.close()
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("repeated direct claims with the same grant reconcile unresolved dispatched operations without disclosing another caller's evidence", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-direct-same-grant-"))
  try {
    const base = 1_800_000_000_000
    let clock = base
    const journal = openExecutionJournal({ path: join(directory, "same-grant.sqlite"), now: () => clock })
    try {
      const binding: ExecutionBinding & { readonly operationId: string; readonly authorityExpiresAt: number } = {
        ...baseBinding,
        operationId: "op:same-grant-unresolved",
        authorityExpiresAt: base + 300_000,
      }
      const grant = claimsFor(binding, "direct", baseInput, { exp: 1_800_000_120, jti: "same-grant-original" })
      const first = journal.beginDirect({ ...binding, input: baseInput, grant })
      assert.ok(first.ok && first.kind === "executing")
      if (!first.ok || first.kind !== "executing") return
      const reconcile = (answer: { readonly ok: boolean; readonly code?: string; readonly what?: string; readonly next?: string }): void => {
        assert.equal(answer.ok, false)
        if (answer.ok) return
        assert.equal(answer.code, "PLAN_USED")
        assert.match(answer.next ?? "", /Reconcile the outcome from the provider/)
        assert.match(answer.next ?? "", /authorised status lookup/)
        assert.equal(/fresh single-use grant|try again/i.test(`${answer.what ?? ""} ${answer.next ?? ""}`), false)
        assert.equal((answer.what ?? "").includes("has already been used"), false)
      }
      reconcile(journal.beginDirect({ ...binding, input: baseInput, grant }) as never)
      assert.equal(journal.beginDispatch(first.claim).ok, true)
      reconcile(journal.beginDirect({ ...binding, input: baseInput, grant }) as never)
      reconcile(
        journal.beginDirect({
          ...binding,
          input: baseInput,
          grant: claimsFor(binding, "direct", baseInput, { exp: 1_800_000_120, jti: "same-grant-fresh-while-executing" }),
        }) as never,
      )

      const otherBinding: ExecutionBinding & { readonly operationId: string; readonly authorityExpiresAt: number } = {
        ...binding,
        principal: { actor: { kind: "person", id: "person:mallory" } },
      }
      const otherGrant = claimsFor(otherBinding, "direct", baseInput, { exp: 1_800_000_120, jti: "other-principal-grant" })
      const hidden = (answer: { readonly ok: boolean; readonly code?: string; readonly what?: string; readonly next?: string }): void => {
        assert.equal(answer.ok, false)
        if (answer.ok) return
        assert.equal(answer.code, "PERMISSION_DENIED")
        assert.equal(/dispatched|uncertain|executing|Reconcile|status lookup/i.test(`${answer.what ?? ""} ${answer.next ?? ""}`), false)
      }
      hidden(journal.beginDirect({ ...otherBinding, input: baseInput, grant: otherGrant }) as never)
      const changedTargets: ExecutionBinding & { readonly operationId: string; readonly authorityExpiresAt: number } = {
        ...binding,
        targets: { note: "note-2", revision: "rev-2" },
      }
      const changed = journal.beginDirect({
        ...changedTargets,
        input: baseInput,
        grant: claimsFor(changedTargets, "direct", baseInput, { exp: 1_800_000_120, jti: "same-grant-changed-target" }),
      })
      assert.equal(changed.ok, false)
      if (!changed.ok) {
        assert.equal(changed.code, "PLAN_INVALID")
        assert.equal(/dispatched|uncertain|executing|Reconcile|status lookup/i.test(`${changed.what} ${changed.next}`), false)
      }

      assert.equal(journal.fail(first.claim, { code: "UNAVAILABLE", what: "provider response lost" }, { dispatched: true }).ok, true)
      reconcile(journal.beginDirect({ ...binding, input: baseInput, grant }) as never)
      reconcile(
        journal.beginDirect({
          ...binding,
          input: baseInput,
          grant: claimsFor(binding, "direct", baseInput, { exp: 1_800_000_120, jti: "same-grant-fresh-while-uncertain" }),
        }) as never,
      )
      hidden(journal.beginDirect({ ...otherBinding, input: baseInput, grant: otherGrant }) as never)

      clock = base + 121_000
      const expired = journal.beginDirect({ ...binding, input: baseInput, grant })
      assert.equal(expired.ok, false)
      if (!expired.ok) {
        assert.equal(expired.code, "GRANT_INVALID")
        assert.match(expired.what, /grant has expired/)
        assert.equal(/Reconcile the outcome from the provider/.test(expired.next), false)
      }
      clock = base

      const doneBinding: ExecutionBinding & { readonly operationId: string; readonly authorityExpiresAt: number } = { ...binding, operationId: "op:same-grant-done" }
      const doneGrant = claimsFor(doneBinding, "direct", baseInput, { exp: 1_800_000_120, jti: "same-grant-done-original" })
      const done = journal.beginDirect({ ...doneBinding, input: baseInput, grant: doneGrant })
      assert.ok(done.ok && done.kind === "executing")
      if (!done.ok || done.kind !== "executing") return
      assert.equal(journal.beginDispatch(done.claim).ok, true)
      assert.equal(journal.complete(done.claim, { done: true }).ok, true)
      const sameSpent = journal.beginDirect({ ...doneBinding, input: baseInput, grant: doneGrant })
      assert.equal(sameSpent.ok, false)
      if (!sameSpent.ok) {
        assert.equal(sameSpent.code, "GRANT_INVALID")
        assert.match(sameSpent.next, /fresh single-use grant/)
      }
      const doneFresh = journal.beginDirect({
        ...doneBinding,
        input: baseInput,
        grant: claimsFor(doneBinding, "direct", baseInput, { exp: 1_800_000_120, jti: "same-grant-done-fresh" }),
      })
      assert.ok(doneFresh.ok && doneFresh.kind === "replayed")
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("public adapter returns non-retry reconciliation for unresolved dispatched plans even with the same original grant", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-adapter-same-grant-"))
  try {
    const clock = 1_800_000_000_000
    const journal = openExecutionJournal({ path: join(directory, "host.sqlite"), now: () => clock })
    try {
      const grants = { keys: { keys: { host_test: publicKey } }, audience: demoInstalled.package, now: () => DEMO_NOW }
      const checkReconcile = (outcome: Awaited<ReturnType<typeof executeAct>>): void => {
        assert.equal(outcome.ok, false)
        if (outcome.ok) return
        assert.equal(outcome.failure.code, "PLAN_USED")
        assert.match(outcome.failure.message, /Reconcile the outcome from the provider/)
        assert.match(outcome.failure.message, /authorised status lookup/)
        assert.equal(/fresh single-use grant|try again/i.test(outcome.failure.message), false)
      }

      const uncertainHost = fakeHost(authBase)
      const preview = await executeAct(uncertainHost.host, { ...actRequest(), journal, grants })
      assert.equal(preview.ok, true)
      if (!preview.ok || preview.phase !== "preview") return
      const uncertainPlan = preview.preview.planId
      uncertainHost.state.failCommit = true
      const original = demoGrant(privateKey, uncertainPlan, {}, "adapter-same-grant-original")
      const failed = await executeAct(uncertainHost.host, { ...commitRequest(uncertainPlan, original), journal, grants })
      assert.equal(failed.ok, false)
      assert.equal(uncertainHost.state.dispatch, 1)
      checkReconcile(await executeAct(uncertainHost.host, { ...commitRequest(uncertainPlan, original), journal, grants }))
      assert.equal(uncertainHost.state.dispatch, 1, "the same original grant never dispatches again")
      uncertainHost.state.auth = { ...authBase, principal: { actor: { kind: "person", id: "person:mallory" } } }
      const hidden = await executeAct(uncertainHost.host, {
        ...commitRequest(uncertainPlan, demoGrant(privateKey, uncertainPlan, {}, "adapter-other-principal")),
        journal,
        grants,
      })
      assert.equal(hidden.ok, false)
      if (!hidden.ok) {
        assert.equal(hidden.failure.code, "PERMISSION_DENIED")
        assert.equal(/dispatched|uncertain|executing|Reconcile|status lookup/i.test(hidden.failure.message), false)
      }

      const executingHost = fakeHost(authBase)
      const executingJournal = openExecutionJournal({ path: join(directory, "executing.sqlite"), now: () => clock })
      try {
        const preview2 = await executeAct(executingHost.host, { ...actRequest(), journal: executingJournal, grants })
        assert.equal(preview2.ok, true)
        if (!preview2.ok || preview2.phase !== "preview") return
        const executingPlan = preview2.preview.planId
        let release!: () => void
        const hold = new Promise<void>((resolve) => {
          release = resolve
        })
        let entered!: () => void
        const enteredPromise = new Promise<void>((resolve) => {
          entered = resolve
        })
        let sendCalls = 0
        const originalCall = executingHost.host.call.bind(executingHost.host)
        executingHost.host.call = async (request) => {
          if (request.method === "send_message") {
            sendCalls += 1
            entered()
            await hold
          }
          return originalCall(request)
        }
        const inFlightToken = demoGrant(privateKey, executingPlan, {}, "adapter-same-grant-in-flight")
        const pending = executeAct(executingHost.host, { ...commitRequest(executingPlan, inFlightToken), journal: executingJournal, grants })
        await enteredPromise
        checkReconcile(await executeAct(executingHost.host, { ...commitRequest(executingPlan, inFlightToken), journal: executingJournal, grants }))
        assert.equal(sendCalls, 1, "the in-flight operation is not dispatched again")
        release()
        const finished = await pending
        assert.equal(finished.ok, true, finished.ok ? "" : finished.failure.message)
        assert.equal(executingHost.state.dispatch, 1)
      } finally {
        executingJournal.close()
      }
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("journal.fail allows failed after dispatch only with explicit nothingWritten: true and not with dispatched: true", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-nothing-written-"))
  try {
    const now = 1_800_000_000_000
    const path = join(directory, "nw.sqlite")
    const journal = openExecutionJournal({ path, now: () => now })
    try {
      assert.equal(journal.now?.(), now, "journal exposes its clock")
      assert.equal(journal.recordPlan({ ...baseBinding, planId: "nw-plan", input: baseInput, plan: basePlan }).ok, true)
      const reserved = journal.reserve("nw-plan", contextOf(baseBinding) as never)
      assert.ok(reserved.ok)
      if (!reserved.ok) return
      const claimed = journal.claim(reserved.reservation, { grant: claimsFor(baseBinding, "nw-plan", baseInput, { jti: "nw-grant" }) })
      assert.ok(claimed.ok && claimed.kind === "executing")
      if (!claimed.ok || claimed.kind !== "executing") return
      assert.equal(journal.beginDispatch(claimed.claim).ok, true)
      assert.equal(
        journal.fail(claimed.claim, { code: "PERMISSION_DENIED", what: "outside org", next: "Confirm external: true." }, { dispatched: false, nothingWritten: true }).ok,
        true,
      )
      const status = journal.status("nw-plan", contextOf(baseBinding) as never)
      assert.ok(status.ok)
      if (!status.ok) return
      assert.equal(status.status.state, "failed")
      assert.equal(status.status.failure?.code, "PERMISSION_DENIED")
      assert.equal(status.status.failure?.reason, "outside org")
      assert.equal(status.status.failure?.next, "Confirm external: true.")
      const db = new DatabaseSync(path)
      try {
        const row = db.prepare("SELECT state, failure_json FROM executions WHERE plan_id = ?").get("nw-plan") as { state: string; failure_json: string }
        assert.equal(row.state, "failed")
        assert.equal(row.failure_json.includes("nothingWritten"), false)
      } finally {
        db.close()
      }

      assert.equal(journal.recordPlan({ ...baseBinding, planId: "nw-contra", input: baseInput, plan: basePlan }).ok, true)
      const reserved2 = journal.reserve("nw-contra", contextOf(baseBinding) as never)
      assert.ok(reserved2.ok)
      if (!reserved2.ok) return
      const claimed2 = journal.claim(reserved2.reservation, { grant: claimsFor(baseBinding, "nw-contra", baseInput, { jti: "nw-grant-2" }) })
      assert.ok(claimed2.ok && claimed2.kind === "executing")
      if (!claimed2.ok || claimed2.kind !== "executing") return
      assert.equal(journal.beginDispatch(claimed2.claim).ok, true)
      assert.equal(
        journal.fail(claimed2.claim, { code: "PERMISSION_DENIED", what: "contradictory", next: "Reconcile." }, { dispatched: true, nothingWritten: true }).ok,
        true,
      )
      const status2 = journal.status("nw-contra", contextOf(baseBinding) as never)
      assert.ok(status2.ok && status2.status.state === "uncertain")
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("executeAct turns a marked nothingWritten refusal into failed while unmarked refusals remain uncertain", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-adapter-nw-"))
  try {
    const clock = 1_800_000_000_000
    const path = join(directory, "adapter.sqlite")
    const journal = openExecutionJournal({ path, now: () => clock })
    try {
      const grants = { keys: { keys: { host_test: publicKey } }, audience: demoInstalled.package, now: () => DEMO_NOW }
      const adapter = fakeHost(authBase)
      const preview = await executeAct(adapter.host, { ...actRequest(), journal, grants })
      assert.equal(preview.ok, true)
      if (!preview.ok || preview.phase !== "preview") return
      const planId = preview.preview.planId
      const originalCall = adapter.host.call.bind(adapter.host)
      adapter.host.call = async (req) => {
        if (req.method === "send_message") {
          adapter.state.dispatch += 1
          throw new RegisterError(refusal("PERMISSION_DENIED", "external share needs confirmation", "Confirm with the person and pass external: true.", { nothingWritten: true }))
        }
        return originalCall(req)
      }
      const failed = await executeAct(adapter.host, { ...commitRequest(planId, demoGrant(privateKey, planId, {}, "nw-adapter-1")), journal, grants })
      assert.equal(failed.ok, false)
      if (!failed.ok) {
        assert.equal(failed.failure.code, "PERMISSION_DENIED")
        assert.match(failed.failure.message, /external share needs confirmation/)
        assert.match(failed.failure.next, /Confirm with the person and pass external: true\./)
        assert.equal(JSON.stringify(failed).includes("nothingWritten"), false)
      }
      const status = await executionStatus(adapter.host, { journal, installed: demoInstalled, action: "demo.messages.send", planId, consumer: DEMO_CONSUMER })
      assert.ok(status.ok && status.status.state === "failed")
      const retry = await executeAct(adapter.host, { ...commitRequest(planId, demoGrant(privateKey, planId, {}, "nw-adapter-2")), journal, grants })
      assert.equal(retry.ok, false)
      if (!retry.ok) assert.equal(retry.failure.code, "PLAN_USED")
      assert.equal(adapter.state.dispatch, 1, "same planId never dispatches twice")

      adapter.host.call = originalCall
      const preview2 = await executeAct(adapter.host, { ...actRequest(), journal, grants })
      assert.equal(preview2.ok, true)
      if (!preview2.ok || preview2.phase !== "preview") return
      const committed = await executeAct(adapter.host, { ...commitRequest(preview2.preview.planId, demoGrant(privateKey, preview2.preview.planId, {}, "nw-adapter-3")), journal, grants })
      assert.equal(committed.ok, true)

      const preview3 = await executeAct(adapter.host, { ...actRequest(), journal, grants })
      assert.equal(preview3.ok, true)
      if (!preview3.ok || preview3.phase !== "preview") return
      adapter.host.call = async (req) => {
        if (req.method === "send_message") {
          throw new RegisterError(refusal("PERMISSION_DENIED", "unmarked refusal", "Check access."))
        }
        return originalCall(req)
      }
      const unmarked = await executeAct(adapter.host, { ...commitRequest(preview3.preview.planId, demoGrant(privateKey, preview3.preview.planId, {}, "nw-adapter-4")), journal, grants })
      assert.equal(unmarked.ok, false)
      if (!unmarked.ok) {
        assert.equal(unmarked.failure.code, "UNAVAILABLE")
        assert.match(unmarked.failure.next, /Do not retry automatically/)
      }
      const unmarkedStatus = await executionStatus(adapter.host, { journal, installed: demoInstalled, action: "demo.messages.send", planId: preview3.preview.planId, consumer: DEMO_CONSUMER })
      assert.ok(unmarkedStatus.ok && unmarkedStatus.status.state === "uncertain")
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("claim returns PLAN_INVALID expired when an expired reservation was already marked failed (issue #241)", async () => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-claim-expired-"))
  try {
    let clock = 1_767_225_600_000
    const journal = openExecutionJournal({ path: join(directory, "plans.sqlite"), now: () => clock, planTtlMs: 1000 })
    try {
      const binding = {
        package: "@example/demo-plugin",
        plugin: "demo",
        manifest: `sha256:${"a".repeat(64)}`,
        action: "demo.messages.send",
        capability: "demo.send_message",
        previewMethod: "plan_send",
        commitMethod: "commit_a",
        consumer: "consumer:demo",
        account: "work",
        principal: null,
        effects: ["notify"] as const,
        planId: "plan_1",
        input: { step: 1 },
        plan: { method: "commit_a", step: 1 },
      }
      assert.equal(journal.recordPlan(binding).ok, true)
      clock += 600
      const res1 = journal.reserve("plan_1", { ...binding, authority: {}, targets: {} })
      assert.ok(res1.ok)
      if (!res1.ok) return
      clock += 600
      const expiredReserve = journal.reserve("plan_1", { ...binding, authority: {}, targets: {} })
      assert.equal(expiredReserve.ok, false)
      if (!expiredReserve.ok) assert.equal(expiredReserve.code, "PLAN_INVALID")
      const expiredClaim = journal.claim(res1.reservation, {})
      assert.equal(expiredClaim.ok, false)
      if (!expiredClaim.ok) {
        assert.equal(expiredClaim.code, "PLAN_INVALID")
        assert.match(expiredClaim.what, /expired/i)
      }

      const binding2 = { ...binding, planId: "plan_2", input: { step: 2 } }
      assert.equal(journal.recordPlan(binding2).ok, true)
      const res2 = journal.reserve("plan_2", { ...binding2, authority: {}, targets: {} })
      assert.ok(res2.ok)
      if (!res2.ok) return
      const res2Claim = journal.claim(res2.reservation, {})
      assert.ok(res2Claim.ok && res2Claim.kind === "executing")
      if (!res2Claim.ok || res2Claim.kind !== "executing") return
      assert.equal(journal.fail(res2Claim.claim, { code: "PERMISSION_DENIED", what: "outside org" }, { dispatched: false }).ok, true)
      const failedClaim = journal.claim(res2.reservation, {})
      assert.equal(failedClaim.ok, false)
      if (!failedClaim.ok) assert.equal(failedClaim.code, "PLAN_USED")
    } finally {
      journal.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("macOS process start identity parsing and PID-reuse detection fence dead owners (issue #243)", () => {
  assert.equal(parseDarwinBootTime("{ sec = 1735500000, usec = 123456 } Mon Dec 30 00:00:00 2026\n"), "1735500000.123456")
  assert.equal(parseDarwinBootTime("   "), undefined)
  assert.equal(parseDarwinPsStart("  Tue Dec 30  10:15:23 2026\n"), "Tue Dec 30 10:15:23 2026")
  assert.equal(parseDarwinPsStart("\n   \n"), undefined)

  const liveStart = "darwin:1735500000.123456:Tue Dec 30 10:15:23 2026"
  const reusedStart = "darwin:1735500000.123456:Tue Dec 30 10:42:00 2026"
  assert.equal(processIsAlive(4242, liveStart, () => liveStart), true)
  assert.equal(processIsAlive(4242, liveStart, () => reusedStart), false, "reused PID with a newer macOS start time is treated as dead")
  assert.equal(processIsAlive(process.pid, liveStart, () => reusedStart), false, "even matching current PID is dead when start time differs")
  assert.equal(processIsAlive(process.pid, liveStart, () => liveStart), true)
})
