/**
 * Decision 0061 Wave 2 L2 concurrent MBT model for `verifyGrant` + `GrantStore.consume` (`src/grant/verify.ts`).
 *
 * Proves:
 * - `assert:single-use-jti`: two concurrent `verifyGrant` calls for the same `jti` accept at most once (`GRANT_REPLAYED` thereafter);
 * - `assert:expiry-enforced`: advancing past `exp + clockSkewSec` before a step begins rejects with `GRANT_EXPIRED`;
 * - `assert:revoked-key-rejected`: revoking the signing `kid` before a step begins rejects with `GRANT_KEY_UNKNOWN`.
 */
import { generateKeyPairSync, type KeyObject } from "node:crypto"
import { assert, choice, host, test, type Choice } from "@anomaly/tear/mbt"
import { signGrant, verifyGrant, type GrantCode, type GrantStore } from "../src/grant.ts"

type Act =
  | { readonly op: "mint"; readonly ttlSec: 5 | 20 }
  | { readonly op: "verify"; readonly grantIndex: number }
  | { readonly op: "revoke" }
  | { readonly op: "advance"; readonly sec: number }

interface Reply {
  readonly ok: boolean
  readonly code?: GrantCode
  readonly jti?: string
}

interface Snap {
  readonly nowSec: number
  readonly revoked: boolean
  readonly grants: readonly { readonly jti: string; readonly exp: number }[]
}

interface App {
  readonly privateKey: KeyObject
  readonly publicKey: KeyObject
  readonly nowSec: () => number
  readonly store: GrantStore
  readonly grants: { readonly jti: string; readonly exp: number; readonly token: string; readonly input: Record<string, unknown> }[]
  revoked: boolean
  seq: number
}

interface State {
  lastStep: number
  nowSecBeforeStep: number
  revokedBeforeStep: boolean
  revokedCommitted: boolean
  revokedInStep: number | null
  readonly accepted: Record<string, number>
}

const AUDIENCE = "@we-the-rebel-alliance/demo-plugin"
const MANIFEST_DIGEST = `sha256:${"b".repeat(64)}`

const appHost = host<App, Act, Reply, Snap>({
  clock: "virtual",
  open(ctx) {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519")
    const spent = new Set<string>()
    const store: GrantStore = {
      async consume(claims) {
        if (ctx.bug === "non-atomic-jti-consume") {
          // Planted mutant: TOCTOU yield between check and insert lets concurrent verifications both succeed.
          const already = spent.has(claims.jti)
          await Promise.resolve()
          if (already) return false
          spent.add(claims.jti)
          return true
        }
        if (spent.has(claims.jti)) return false
        spent.add(claims.jti)
        return true
      },
    }
    return {
      privateKey,
      publicKey,
      nowSec: () => Math.floor(Number(ctx.clock!.nowMs()) / 1000),
      store,
      grants: [],
      revoked: false,
      seq: 0,
    }
  },
  async act(app, a, ctx) {
    if (a.op === "mint") {
      const iat = app.nowSec()
      const exp = iat + a.ttlSec
      const jti = `jti_${++app.seq}`
      const input = { seq: app.seq }
      const token = signGrant({
        key: app.privateKey,
        kid: "host_1",
        audience: AUDIENCE,
        consumer: "agent",
        capability: "demo.send",
        account: "work",
        act: "demo.send",
        input,
        manifest: MANIFEST_DIGEST,
        iat,
        exp,
        jti,
        cfm: true,
      })
      app.grants.push({ jti, exp, token, input })
      return { ok: true, jti }
    }
    if (a.op === "verify") {
      const target = app.grants[a.grantIndex]
      if (target === undefined) return { ok: false, code: "GRANT_MALFORMED" }
      const outcome = await verifyGrant({
        grant: target.token,
        input: target.input,
        act: "demo.send",
        actions: { "demo.send": "required" },
        keys: { keys: { host_1: app.publicKey }, ...(app.revoked ? { revoked: ["host_1"] } : {}) },
        audience: AUDIENCE,
        consumer: "agent",
        capability: "demo.send",
        account: "work",
        manifest: MANIFEST_DIGEST,
        now: app.nowSec(),
        clockSkewSec: 0,
        store: app.store,
      })
      return outcome.ok ? { ok: true, jti: target.jti } : { ok: false, code: outcome.code, jti: target.jti }
    }
    if (a.op === "revoke") {
      app.revoked = true
      return { ok: true }
    }
    ctx.clock!.advanceMs(a.sec * 1000)
    return { ok: true }
  },
  observe(app) {
    return {
      nowSec: app.nowSec(),
      revoked: app.revoked,
      grants: app.grants.map((g) => ({ jti: g.jti, exp: g.exp })),
    }
  },
})

export default test<Act, State, { verifier: typeof appHost }>({
  id: "verify-grant",
  description: "Concurrent verifyGrant + GrantStore single-use jti enforcement, expiry, and key revocation",
  maxSteps: 12,
  concurrency: 2,
  bug: "non-atomic-jti-consume",
  hosts: { verifier: appHost },
  state: () => ({ lastStep: 0, nowSecBeforeStep: 0, revokedBeforeStep: false, revokedCommitted: false, revokedInStep: null, accepted: {} }),
  choices(w): Choice<Act>[] {
    const snap = w.snapshots.verifier
    const list: Choice<Act>[] = [
      choice<Act>({ op: "mint", ttlSec: 5 }, 2),
      choice<Act>({ op: "mint", ttlSec: 20 }),
      choice<Act>({ op: "advance", sec: 10 }),
    ]
    if (!snap.revoked && snap.grants.length > 0) {
      list.push(choice<Act>({ op: "revoke" }))
    }
    for (let i = 0; i < snap.grants.length; i += 1) {
      list.push(choice<Act>({ op: "verify", grantIndex: i }, 4))
    }
    return list
  },
  act(w, a) {
    if (w.state.lastStep !== w.step) {
      w.state.lastStep = w.step
      w.state.nowSecBeforeStep = w.snapshots.verifier.nowSec
      w.state.revokedBeforeStep = w.state.revokedCommitted
    }
    if (a.op === "revoke") w.state.revokedInStep = w.step
    w.hosts.verifier.send(a)
  },
  reply(w, sent, raw) {
    const r = raw as Reply
    if (sent.action.op === "revoke") {
      w.state.revokedCommitted = true
      return
    }
    if (sent.action.op !== "verify" || r.jti === undefined) return
    const snap = w.snapshots.verifier
    const meta = snap.grants.find((g) => g.jti === r.jti)
    if (r.ok) {
      // Source: src/grant/verify.ts:38-40,348-356 (atomic single-use jti)
      const count = (w.state.accepted[r.jti] ?? 0) + 1
      w.state.accepted[r.jti] = count
      assert(count === 1, "single-use-jti", `jti ${r.jti} accepted ${count} times`)
      assert(!w.state.revokedBeforeStep, "revoked-key-rejected", `revoked key accepted ${r.jti}`)
      if (meta !== undefined) {
        assert(w.state.nowSecBeforeStep < meta.exp, "expiry-enforced", `expired ${r.jti} accepted at ${w.state.nowSecBeforeStep} >= ${meta.exp}`)
      }
    } else if (w.state.revokedBeforeStep) {
      // Source: src/grant/verify.ts:34,274 (revoked kid refused before signature and expiry)
      assert(r.code === "GRANT_KEY_UNKNOWN", "revoked-key-rejected", `expected GRANT_KEY_UNKNOWN, got ${r.code}`)
    } else if (meta !== undefined && w.state.nowSecBeforeStep >= meta.exp) {
      // Source: src/grant/verify.ts:318 (expired grant refused unless concurrent revoke ran first)
      const allowed = w.state.revokedInStep === w.step ? (r.code === "GRANT_EXPIRED" || r.code === "GRANT_KEY_UNKNOWN") : r.code === "GRANT_EXPIRED"
      assert(allowed, "expiry-enforced", `expected GRANT_EXPIRED, got ${r.code}`)
    }
  },
  check(w) {
    for (const [jti, count] of Object.entries(w.state.accepted)) {
      assert(count <= 1, "single-use-jti", `${jti} accepted ${count} times`)
    }
  },
})
