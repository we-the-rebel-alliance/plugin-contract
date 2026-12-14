/**
 * Decision 0061 Wave 2 L1 property-based tests (`@anomaly/tear/pbt/node`) for `plugin-contract`:
 * - `canonicalJson` / `manifestHash`: key-order invariance, `-0` normalisation, undefined handling;
 * - `rulesFor` ordering & `unguardedAgents`: wildcard-before-specific order, monotone narrowing, widening detection;
 * - `verifyGrant` edge cases: single-use replay refusal, single-field claim/digest/scope/key/expiry mismatches;
 * - `cursor` scope hash: permutation invariance, scalar vs list distinction, cross-binding foreign rejection;
 * - `telemetry/rules`: `scrubRecordValue` denied-key/raw-id removal & `validateCollectorAddress` SSRF/CIDR enforcement.
 */
import assert from "node:assert/strict"
import { generateKeyPairSync } from "node:crypto"
import { describe } from "node:test"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/node"
import {
  effectFor,
  rulesFor,
  toolAction,
  unguardedAgents,
  type AccessLevel,
  type AgentLike,
  type PermissionRule,
} from "../src/access.ts"
import { bindingHash, canonicalScope, decodeBoundCursor, encodeBoundCursor } from "../src/cursor.ts"
import { signGrant, verifyGrant, type GrantStore } from "../src/grant.ts"
import { canonicalJson, manifestHash, type Manifest } from "../src/manifest.ts"
import { scrubRecordValue, validateCollectorAddress } from "../src/telemetry.ts"
import { manifest } from "./support/manifest.ts"

const { privateKey, publicKey } = generateKeyPairSync("ed25519")
const MANIFEST_DIGEST = `sha256:${"a".repeat(64)}`
const BASE_NOW = 1_800_000_000

const smallKey = gen.constantFrom("alpha", "beta", "gamma", "delta")
const jsonLeaf = gen.oneOf(
  gen.int({ min: -10, max: 10 }),
  gen.bool(),
  gen.string({ maxLength: 16, charset: "alphanumeric" }),
  gen.constant(null),
)

function shuffleEntries<T>(entries: readonly [string, T][], seedOrder: readonly number[]): [string, T][] {
  return [...entries].sort(([a], [b]) => {
    const ia = seedOrder[a.charCodeAt(0) % seedOrder.length] ?? 0
    const ib = seedOrder[b.charCodeAt(0) % seedOrder.length] ?? 0
    return ia !== ib ? ia - ib : a.localeCompare(b)
  })
}

function permuteObject(value: unknown, order: readonly number[]): unknown {
  if (Array.isArray(value)) return value.map((item) => permuteObject(item, order))
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, permuteObject(v, order)] as [string, unknown])
    return Object.fromEntries(shuffleEntries(entries, order))
  }
  return value
}

describe("L1 PBT: canonicalJson and manifestHash", () => {
  propTest(
    "canonicalJson and manifestHash are invariant under arbitrary nested key permutations",
    property(
      gen.record({
        alpha: jsonLeaf,
        beta: gen.record({ x: jsonLeaf, y: jsonLeaf }),
        gamma: gen.array(gen.record({ k: jsonLeaf, m: jsonLeaf }), { maxLength: 4 }),
      }),
      gen.array(gen.int({ min: 0, max: 100 }), { minLength: 4, maxLength: 8 }),
      (obj, order) => {
        const permuted = permuteObject(obj, order)
        assert.equal(canonicalJson(permuted), canonicalJson(obj))
        assert.equal(manifestHash(permuted), manifestHash(obj))
        assert.match(manifestHash(obj), /^sha256:[0-9a-f]{64}$/)
      },
    ),
  )

  propTest(
    "canonicalJson normalises -0 to 0 and drops undefined object members",
    property(gen.int({ min: -5, max: 5 }), (n) => {
      assert.equal(canonicalJson({ v: -0, omit: undefined, n }), canonicalJson({ n, v: 0 }))
    }),
  )
})

describe("L1 PBT: rulesFor ordering and unguardedAgents", () => {
  const levels = gen.constantFrom<AccessLevel>("all", "ask-changes", "read-only")
  const methodClass = gen.constantFrom<"read" | "write" | "send" | "delete">("read", "write", "send", "delete")
  const methodEffect = gen.constantFrom<undefined | "ask" | "deny">(undefined, "ask", "deny")

  propTest(
    "mcp:* wildcard always precedes specific MCP tool rules regardless of manifest key order",
    property(
      levels,
      methodClass,
      methodEffect,
      methodClass,
      methodEffect,
      gen.bool(),
      (level, wildClass, wildEffect, toolClass, toolEffect, wildFirst) => {
        const specific = { class: toolClass, ...(toolEffect === undefined ? {} : { effect: toolEffect }) }
        const wildcard = { class: wildClass, ...(wildEffect === undefined ? {} : { effect: wildEffect }) }
        const m = manifest((doc) => {
          doc.methods = wildFirst
            ? { status: { class: "read", accounts: "none" }, "mcp:*": wildcard, "mcp:send_note": specific }
            : { "mcp:send_note": specific, status: { class: "read", accounts: "none" }, "mcp:*": wildcard }
        }) as Manifest
        const rules = rulesFor(m, level, ["default", "work"])
        for (const server of ["demo", "demo-work"]) {
          const wildIdx = rules.findIndex((r) => r.action === toolAction(server, "*"))
          const specIdx = rules.findIndex((r) => r.action === toolAction(server, "send_note"))
          assert.ok(wildIdx >= 0 && specIdx > wildIdx, `wildcard (${wildIdx}) must precede specific (${specIdx}) for ${server}`)
        }
        assert.equal(effectFor(specific, level), rules.find((r) => r.action === toolAction("demo", "send_note"))?.effect)
      },
    ),
  )

  propTest(
    "unguardedAgents flags wider agent overrides and ignores equal or narrower rules",
    property(levels, gen.constantFrom<"allow" | "ask" | "deny">("allow", "ask", "deny"), (level, overrideEffect) => {
      const m = manifest((doc) => {
        doc.methods = {
          status: { class: "read", accounts: "none" },
          send_note: { class: "send", accounts: "none", effect: "ask" },
        }
      }) as Manifest
      const generated = rulesFor(m, level)
      const expectedSendEffect = generated.find((r) => r.action === "demo.send_note")!.effect
      const agent: AgentLike = {
        id: "agent-1",
        permissions: [
          { action: "*", resource: "*", effect: "allow" },
          ...generated,
          { action: "demo.send_note", resource: "*", effect: overrideEffect },
        ],
      }
      const rank = { deny: 0, ask: 1, allow: 2 } as const
      const flagged = unguardedAgents([agent], generated)
      if (rank[overrideEffect] > rank[expectedSendEffect]) {
        assert.deepEqual(flagged, ["agent-1"])
      } else {
        assert.deepEqual(flagged, [])
      }
    }),
  )
})

describe("L1 PBT: verifyGrant edge cases", () => {
  const actions = { "demo.send": "required" as const, "demo.draft": "optional" as const }
  const keys = { keys: { host_1: publicKey } }

  propTest(
    "valid grant verifies once and replays fail with GRANT_REPLAYED, while any mutated claim is rejected",
    property(
      smallKey,
      gen.int({ min: 1, max: 30 }),
      gen.constantFrom<"demo.send" | "demo.draft">("demo.send", "demo.draft"),
      gen.bool(),
      async (suffix, ttl, actName, cfm) => {
        const jti = `jti_${suffix}_${ttl}_${actName}`
        const input = { target: suffix, count: ttl }
        const scope = { channels: [suffix] }
        const signed = signGrant({
          key: privateKey,
          kid: "host_1",
          audience: "@we-the-rebel-alliance/demo-plugin",
          consumer: "agent",
          capability: "demo.send_message",
          account: "work",
          scope,
          act: actName,
          input,
          manifest: MANIFEST_DIGEST,
          iat: BASE_NOW,
          exp: BASE_NOW + ttl,
          jti,
          ...(cfm ? { cfm: true } : {}),
        })

        const spent = new Set<string>()
        const store: GrantStore = {
          async consume(claims) {
            if (spent.has(claims.jti)) return false
            spent.add(claims.jti)
            return true
          },
        }
        const req = {
          grant: signed,
          input,
          act: actName,
          actions,
          keys,
          audience: "@we-the-rebel-alliance/demo-plugin",
          consumer: "agent",
          capability: "demo.send_message",
          account: "work",
          scope,
          manifest: MANIFEST_DIGEST,
          now: BASE_NOW,
          store,
        }

        const first = await verifyGrant(req)
        if (actName === "demo.send" && !cfm) {
          assert.equal(first.ok, false)
          if (!first.ok) assert.equal(first.code, "GRANT_CONFIRMATION_REQUIRED")
          return
        }
        assert.equal(first.ok, true)

        const replay = await verifyGrant(req)
        assert.equal(replay.ok, false)
        if (!replay.ok) assert.equal(replay.code, "GRANT_REPLAYED")

        const expired = await verifyGrant({ ...req, now: BASE_NOW + ttl + 10 })
        assert.equal(expired.ok, false)
        if (!expired.ok) assert.equal(expired.code, "GRANT_EXPIRED")

        const badDigest = await verifyGrant({ ...req, input: { ...input, count: ttl + 1 } })
        assert.equal(badDigest.ok, false)
        if (!badDigest.ok) assert.equal(badDigest.code, "GRANT_DIGEST_MISMATCH")

        const badScope = await verifyGrant({ ...req, scope: { channels: ["other"] } })
        assert.equal(badScope.ok, false)
        if (!badScope.ok) assert.equal(badScope.code, "GRANT_SCOPE_MISMATCH")

        const revoked = await verifyGrant({ ...req, keys: { keys: { host_1: publicKey }, revoked: ["host_1"] } })
        assert.equal(revoked.ok, false)
        if (!revoked.ok) assert.equal(revoked.code, "GRANT_KEY_UNKNOWN")
      },
    ),
  )
})

describe("L1 PBT: cursor scope hash and encoding", () => {
  propTest(
    "canonicalScope and bindingHash are invariant under key/list order and deduplication, and distinct for scalar vs list",
    property(
      gen.array(gen.constantFrom("c1", "c2", "c3"), { minLength: 1, maxLength: 5 }),
      gen.constantFrom("default", "work"),
      (channels, account) => {
        const reversed = [...channels].reverse()
        const s1 = { channels, extra: "z" }
        const s2 = { extra: "z", channels: reversed }
        assert.deepEqual(canonicalScope(s1), canonicalScope(s2))
        const b1 = { plugin: "demo", source: "messages", account, scope: s1 }
        const b2 = { plugin: "demo", source: "messages", account, scope: s2 }
        assert.equal(bindingHash(b1), bindingHash(b2))

        const scalar = { plugin: "demo", source: "messages", account, scope: { channels: channels[0]! } }
        const listOne = { plugin: "demo", source: "messages", account, scope: { channels: [channels[0]!] } }
        assert.notEqual(bindingHash(scalar), bindingHash(listOne))

        const encoded = encodeBoundCursor(b1, { offset: channels.length })
        assert.deepEqual(decodeBoundCursor(b2, encoded), { ok: true, state: { offset: channels.length } })
        assert.deepEqual(decodeBoundCursor({ ...b1, source: "other" }, encoded), { ok: false, reason: "foreign" })
      },
    ),
  )
})

describe("L1 PBT: telemetry scrubbing and SSRF CIDR checks", () => {
  propTest(
    "scrubRecordValue drops denied keys regardless of dot/case form and redacts raw id values unless keyed",
    property(
      gen.constantFrom("account", "Account", "user.id", "user_id", "tenant_id", "session_id", "custom_id"),
      gen.string({ minLength: 16, maxLength: 24, charset: "alphanumeric" }),
      (deniedKey, suffix) => {
        const rawId = `usr_${suffix}`
        const scrubbed = scrubRecordValue({
          [deniedKey]: "sensitive",
          note: rawId,
          request_id: "req_12345678",
          count: 3,
        }) as Record<string, unknown>

        if (deniedKey.toLowerCase().replaceAll(".", "_") === "session_id") {
          assert.equal(Object.hasOwn(scrubbed, deniedKey), true)
        } else {
          assert.equal(Object.hasOwn(scrubbed, deniedKey), false)
        }
        assert.equal(scrubbed["note"], "[redacted]")
        assert.equal(scrubbed["request_id"], "req_12345678")
      },
    ),
  )

  propTest(
    "validateCollectorAddress blocks metadata, link-local, multicast and public plain HTTP addresses",
    property(
      gen.int({ min: 1, max: 254 }),
      gen.int({ min: 1, max: 254 }),
      gen.constantFrom("169.254.169.254", "169.254.170.2", "100.100.100.200"),
      (a, b, metaIp) => {
        assert.equal(validateCollectorAddress(`http://${metaIp}/v1/logs`).ok, false)
        assert.equal(validateCollectorAddress(`https://169.254.${a}.${b}/v1/logs`, { allowPrivate: true }).ok, false)
        assert.equal(validateCollectorAddress(`https://224.0.${a}.${b}/v1/logs`, { allowPrivate: true }).ok, false)
        assert.equal(validateCollectorAddress(`http://collector-${a}-${b}.example.com/v1/logs`).ok, false)
        assert.equal(validateCollectorAddress("https://10.0.1.5/v1/logs", { allowPrivate: false }).ok, false)
        assert.equal(validateCollectorAddress("https://10.0.1.5/v1/logs", { allowPrivate: true }).ok, true)
      },
    ),
  )
})
