import assert from "node:assert/strict"
import { test } from "node:test"
import { canonicalJson } from "../src/manifest/canonical.ts"
import { observeSync, SYNC_OBSERVATION_DISCOVERY_SCHEMA, SYNC_OBSERVATION_SCHEMA, type SyncObservationHost } from "../src/sync-observation.ts"

const now = 1_798_900_000_000
const scope = "1".repeat(32)
const binding = "2".repeat(32)
const input = { version: 1, scope }
const status = { version: 1, state: "running", observedAt: now, lastPassAt: now - 80_000, waiting: 4, approvals: 2, storageFull: true }
const bytes = (value: unknown) => Buffer.from(canonicalJson(value))
const snapshot = bytes({ binding, status })
const signal = new AbortController().signal
const host: SyncObservationHost = {
  authorise: () => ({ binding, generation: 1 }),
  read: async () => snapshot,
}

test("discovery is bounded and contains no private binding", () => {
  const entry = { plugin: "files", scope }
  const valid = (scopes: unknown[]) => SYNC_OBSERVATION_DISCOVERY_SCHEMA.check({ version: 1, scopes }).ok
  assert.ok(valid([entry]))
  assert.ok(!valid([{ ...entry, binding }]))
  assert.ok(!valid([entry, { ...entry, plugin: "other" }]))
  assert.ok(!valid([entry, { ...entry, scope: "b".repeat(32) }]))
  assert.ok(!valid(Array(65).fill(entry)))
})

test("requires host authority before any read and accepts only a configured opaque scope", async () => {
  let reads = 0
  const observed = { ...host, read: async () => { reads++; return snapshot } }
  assert.deepEqual(await observeSync(undefined, input, signal), { version: 1, state: "unsupported" })
  for (const data of [null, {}, { ...input, version: 2 }, { ...input, scope: "/private" },
    ...["owner", "account", "sessionID", "reason", "folder"].map(key => ({ ...input, [key]: "x" }))]) {
    assert.equal((await observeSync(observed, data, signal)).state, "unavailable")
  }
  assert.equal((await observeSync({ ...observed, authorise: () => undefined }, input, signal)).state, "unavailable")
  assert.equal(reads, 0)
})

test("returns only aggregate data and keeps concurrent quota and approval holds", async () => {
  const result = await observeSync(host, input, signal, () => now)
  assert.deepEqual(result, { ...status, ageMs: 0 })
  assert.equal(SYNC_OBSERVATION_SCHEMA.check({ ...result, pid: 3 }).ok, false)
  assert.deepEqual(await observeSync(host, input, signal, () => now + 45_000), { ...status, ageMs: 45_000 })
  assert.deepEqual(await observeSync(host, input, signal, () => now + 45_001), { version: 1, state: "stale" })
  assert.equal((await observeSync(host, input, signal, () => now - 1)).state, "unavailable")
})

test("rejects malformed, oversized, mixed-scope and non-canonical snapshots without echoing details", async () => {
  for (const raw of [Buffer.alloc(1025), Buffer.from("{"), Buffer.from('{"binding":"other",' + snapshot.toString().slice(1)),
    bytes({ binding: scope, status }), bytes({ binding, status, path: "/secret" }),
    ...[{ approvals: -1 }, { waiting: 1.2 }, { waiting: 2 ** 32 }, { lastPassAt: now + 1 },
      { error: "secret" }, { state: "other" }, { observedAt: 0 }].map(patch => bytes({ binding, status: { ...status, ...patch } }))]) {
    assert.deepEqual(await observeSync({ ...host, read: async () => raw }, input, signal, () => now), { version: 1, state: "unavailable" })
  }
  assert.deepEqual(await observeSync({ ...host, read: async () => { throw Error("secret") } }, input, signal), { version: 1, state: "unavailable" })
})

test("rechecks the original authority after reading even if the host mutates a reused lease", async () => {
  for (const change of [{ generation: 2 }, { binding: scope }, undefined]) {
    let lease: { binding: string; generation: number } | undefined = { binding, generation: 1 }
    const changing = {
      authorise: () => lease,
      read: async () => {
        if (change) Object.assign(lease!, change)
        else lease = undefined
        return snapshot
      },
    }
    assert.equal((await observeSync(changing, input, signal, () => now)).state, "unavailable")
  }
})

test("cancellation prevents reads and suppresses late replies", async () => {
  const abort = new AbortController()
  let reads = 0
  const stopping = { ...host, read: async () => { reads++; abort.abort(); return snapshot } }
  for (let i = 0; i < 2; i++) {
    assert.equal((await observeSync(stopping, input, abort.signal, () => now)).state, "unavailable")
  }
  assert.equal(reads, 1)
})

test("cancellation and the deadline settle stalled reads and signal shutdown", async () => {
  for (const cancel of [true, false]) {
    const abort = new AbortController()
    let stopped = false
    const read: SyncObservationHost["read"] = async (_, limit, pending) => {
      assert.equal(limit, 1025)
      pending.addEventListener("abort", () => { stopped = true })
      return new Promise(() => {})
    }
    const result = observeSync({ ...host, read }, input, abort.signal)
    if (cancel) abort.abort()
    assert.equal((await result).state, "unavailable")
    assert.equal(stopped, true)
  }
})

test("an old producer cannot publish into another Computer or replacement configuration", async () => {
  for (const other of ["3".repeat(32), "4".repeat(32)]) {
    const replacement = { ...host, authorise: () => ({ binding: other, generation: 1 }) }
    assert.equal((await observeSync(replacement, input, signal, () => now)).state, "unavailable")
  }
})

test("passive reads preserve non-running states and expose only the two host operations", async () => {
  for (const state of ["inactive", "uninitialised", "unknown", "sign_in_required", "degraded"]) {
    const value = ["degraded", "sign_in_required"].includes(state) ? { ...status, state, lastPassAt: null } : { version: 1, state, observedAt: now }
    const calls: string[] = []
    const adapter = new Proxy({ ...host, read: async () => bytes({ binding, status: value }) }, {
      get(target, key, receiver) {
        calls.push(String(key))
        return Reflect.get(target, key, receiver)
      },
    })
    assert.deepEqual(await observeSync(adapter, input, signal, () => now), { ...value, ageMs: 0 })
    assert.deepEqual(calls, ["authorise", "read", "authorise"])
  }
})
