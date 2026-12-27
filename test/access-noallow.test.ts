import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { unguardedAgents, withRules, type AgentLike } from "../src/access/agents.ts"
import { DENY_ALL, evaluate, type PermissionRule } from "../src/access/fences.ts"

const EXPLICIT_ACTIONS = new Set(["artifact_publish"])

/** OpenCode 2.6.7 policy evaluation: explicitActions are never allowed by a wildcard `*` rule. */
function evalOpenCode(rules: readonly PermissionRule[], action: string, resource = "*"): PermissionRule["effect"] {
  const match = rules.findLast((rule) => {
    const re = (p: string) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`)
    return re(rule.action).test(action) && re(rule.resource).test(resource)
  })
  if (!match) return "ask"
  if (match.effect === "allow" && match.action === "*" && EXPLICIT_ACTIONS.has(action)) return "ask"
  return match.effect
}

/** Reference uncompacted withRules from before beta.6. */
function oldWithRules(permissions: readonly PermissionRule[], additions: readonly PermissionRule[]): PermissionRule[] {
  const same = (a: PermissionRule, b: PermissionRule) => a.action === b.action && a.resource === b.resource && a.effect === b.effect
  const missing = additions.filter((addition) => !permissions.some((held) => same(held, addition)))
  if (missing.length === 0) return [...permissions]
  const base = permissions.findIndex((rule) => rule.action === "*" && rule.resource === "*" && rule.effect === "allow")
  const at = base + 1
  return [...permissions.slice(0, at), ...missing, ...permissions.slice(at)]
}

const BASE_ALLOW: readonly PermissionRule[] = [
  { action: "*", resource: "*", effect: "allow" },
  { action: "read", resource: "*.env", effect: "ask" },
]

describe("withRules redundant-allow elimination (zero wildcards)", () => {
  test("never drops an allow rule for OpenCode explicitActions (artifact_publish)", () => {
    const additions: PermissionRule[] = [
      { action: "artifact_publish", resource: "*", effect: "allow" },
      { action: "artifact_read", resource: "*", effect: "allow" },
      { action: "artifact_delete", resource: "*", effect: "ask" },
    ]
    const next = withRules(BASE_ALLOW, additions)
    assert.equal(next.some((r) => r.action === "artifact_publish" && r.effect === "allow"), true)
    assert.equal(next.some((r) => r.action === "artifact_read"), false)
    assert.equal(next.some((r) => r.action === "artifact_delete" && r.effect === "ask"), true)
    assert.equal(evalOpenCode(next, "artifact_publish", "*"), "allow")
    assert.equal(evalOpenCode(next, "artifact_read", "*"), "allow")
    assert.equal(evalOpenCode(next, "artifact_delete", "*"), "ask")
  })

  test("preserves exact decisions across prefix-similar plugin names and both insertion orders", () => {
    const pluginA: PermissionRule[] = [
      { action: "foo.read", resource: "*", effect: "allow" },
      { action: "foo.write", resource: "*", effect: "ask" },
      { action: "foo_bar_list", resource: "*", effect: "allow" },
    ]
    const pluginB: PermissionRule[] = [
      { action: "foo-bar.read", resource: "*", effect: "allow" },
      { action: "foo-bar.send", resource: "*", effect: "ask" },
      { action: "foo_*", resource: "*", effect: "deny" },
      { action: "foo_get", resource: "*", effect: "allow" },
    ]
    const actions = ["foo.read", "foo.write", "foo.unlisted", "foo_bar_list", "foo-bar.read", "foo-bar.send", "foo_get", "foo_other", "other.op"]
    for (const [first, second] of [[pluginA, pluginB], [pluginB, pluginA]] as const) {
      const oldRules = oldWithRules(oldWithRules(BASE_ALLOW, first), second)
      const newRules = withRules(withRules(BASE_ALLOW, first), second)
      for (const action of actions) {
        const oldEff = evalOpenCode(oldRules, action, "*")
        const newEff = evalOpenCode(newRules, action, "*")
        const rank = (e: PermissionRule["effect"]) => (e === "allow" ? 2 : e === "ask" ? 1 : 0)
        // Never wider than old; in this case strictly equal or narrower (if wildcard deny lands in front of allow).
        assert.ok(rank(newEff) <= rank(oldEff), `action=${action}: new=${newEff} must never widen old=${oldEff}`)
        if (!action.startsWith("foo_")) {
          assert.equal(newEff, oldEff, `non-overlapping action=${action} must match identically`)
        }
      }
      // unguardedAgents must be identical for every agent shape.
      const agents: AgentLike[] = [
        { id: "build", permissions: newRules },
        { id: "build-old", permissions: oldRules },
        { id: "wide", permissions: [...newRules, { action: "*", resource: "*", effect: "allow" }] },
        { id: "strict", permissions: [{ action: "*", resource: "*", effect: "deny" }] },
      ]
      const combined = [...first, ...second]
      assert.deepEqual(unguardedAgents([agents[0]!], combined), unguardedAgents([agents[1]!], combined))
      assert.deepEqual(unguardedAgents([agents[2]!], combined), unguardedAgents([{ id: "wide", permissions: [...oldRules, { action: "*", resource: "*", effect: "allow" }] }], combined))
    }
  })

  test("keeps every allow rule when base *: allow is absent, and matches opencode.json tail overrides", () => {
    const additions: PermissionRule[] = [
      { action: "slack.list", resource: "*", effect: "allow" },
      { action: "slack.send", resource: "*", effect: "ask" },
    ]
    for (const base of [[], [{ action: "*", resource: "*", effect: "ask" as const }], [{ action: "*", resource: "*", effect: "deny" as const }]]) {
      const oldRules = oldWithRules(base, additions)
      const newRules = withRules(base, additions)
      assert.deepEqual(newRules, oldRules)
    }
    // Live opencode.json overrides appended after transform produce identical outcomes for allow/ask/deny.
    for (const tail of [
      [{ action: "*", resource: "*", effect: "allow" as const }],
      [{ action: "*", resource: "*", effect: "ask" as const }],
      [{ action: "*", resource: "*", effect: "deny" as const }],
    ]) {
      const oldFinal = [...oldWithRules(BASE_ALLOW, additions), ...tail]
      const newFinal = [...withRules(BASE_ALLOW, additions), ...tail]
      for (const action of ["slack.list", "slack.send", "slack.future", "artifact_publish"]) {
        assert.equal(evalOpenCode(newFinal, action, "*"), evalOpenCode(oldFinal, action, "*"))
      }
    }
  })

  test("preserves exact decisions for single-account / operation resources and overlapping non-allow rules", () => {
    const additions: PermissionRule[] = [
      { action: "messaging.read", resource: "person:*", effect: "ask" },
      { action: "messaging.read", resource: "*", effect: "allow" },
      { action: "gws.read", resource: "work:conversations.history", effect: "allow" },
      { action: "docusign_*", resource: "*", effect: "deny" },
      { action: "docusign_getAccount", resource: "*", effect: "allow" },
    ]
    const oldRules = oldWithRules(BASE_ALLOW, additions)
    const newRules = withRules(BASE_ALLOW, additions)
    for (const [action, resource] of [
      ["messaging.read", "person:alice"],
      ["messaging.read", "channel:general"],
      ["messaging.read", "*"],
      ["gws.read", "work:conversations.history"],
      ["gws.read", "personal:conversations.history"],
      ["docusign_getAccount", "*"],
      ["docusign_deleteEnvelope", "*"],
    ] as const) {
      assert.equal(evaluate(newRules, action, resource), evaluate(oldRules, action, resource), `${action} on ${resource}`)
    }
    // Non-overlapping allow on work:conversations.history was safely dropped; overlapping allows were kept.
    assert.equal(newRules.some((r) => r.action === "gws.read" && r.resource === "work:conversations.history"), false)
    assert.equal(newRules.some((r) => r.action === "docusign_getAccount" && r.effect === "allow"), true)
    assert.equal(newRules.some((r) => r.action === "messaging.read" && r.resource === "*" && r.effect === "allow"), true)
  })

  test("preserves explicitActions and overlapping non-allow rules across Windows case-insensitive and trailing ' *' matching", () => {
    const evalWin32 = (rules: readonly PermissionRule[], action: string, resource = "*"): PermissionRule["effect"] => {
      const match = rules.findLast((rule) => {
        const hit = (p: string, v: string) => {
          const mk = (s: string) => new RegExp(`^${s.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "i")
          return mk(p).test(v) || (p.endsWith(" *") && mk(p.slice(0, -2)).test(v))
        }
        return hit(rule.action, action) && hit(rule.resource, resource)
      })
      if (!match) return "ask"
      if (match.effect === "allow" && match.action === "*" && EXPLICIT_ACTIONS.has(action.toLowerCase())) return "ask"
      return match.effect
    }
    const additions: PermissionRule[] = [
      { action: "ARTIFACT_PUBLISH", resource: "*", effect: "allow" },
      { action: "Artifact_*", resource: "*", effect: "allow" },
      { action: "ARTIFACT_PUBLIS?", resource: "*", effect: "allow" },
      { action: "Foo.bar", resource: "*", effect: "deny" },
      { action: "foo.bar", resource: "*", effect: "allow" },
      { action: "baz.read", resource: "Work:*", effect: "deny" },
      { action: "baz.read", resource: "work:123", effect: "allow" },
      { action: "bash", resource: "git status *", effect: "deny" },
      { action: "bash", resource: "git status", effect: "allow" },
      { action: "a\nb", resource: "*", effect: "deny" },
      { action: "a*b", resource: "*", effect: "allow" },
      { action: "c\nd", resource: "*", effect: "deny" },
      { action: "c?d", resource: "*", effect: "allow" },
      { action: "artifact_publi\u017fh", resource: "*", effect: "allow" },
      { action: "foo_\u212a", resource: "*", effect: "deny" },
      { action: "foo_k*", resource: "*", effect: "allow" },
      { action: "safe.read", resource: "work:123", effect: "allow" },
    ]
    const oldRules = oldWithRules(BASE_ALLOW, additions)
    const newRules = withRules(BASE_ALLOW, additions)
    assert.equal(newRules.some((r) => r.action === "ARTIFACT_PUBLISH" && r.effect === "allow"), true)
    assert.equal(newRules.some((r) => r.action === "Artifact_*" && r.effect === "allow"), true)
    assert.equal(newRules.some((r) => r.action === "ARTIFACT_PUBLIS?" && r.effect === "allow"), true)
    assert.equal(newRules.some((r) => r.action === "foo.bar" && r.effect === "allow"), true)
    assert.equal(newRules.some((r) => r.action === "baz.read" && r.resource === "work:123" && r.effect === "allow"), true)
    assert.equal(newRules.some((r) => r.action === "bash" && r.resource === "git status" && r.effect === "allow"), true)
    assert.equal(newRules.some((r) => r.action === "a*b" && r.effect === "allow"), true, "dotAll newline overlap must keep allow")
    assert.equal(newRules.some((r) => r.action === "c?d" && r.effect === "allow"), true, "dotAll ? newline overlap must keep allow")
    assert.equal(newRules.some((r) => r.action === "artifact_publi\u017fh" && r.effect === "allow"), true, "Unicode /iu explicitAction must keep allow")
    assert.equal(newRules.some((r) => r.action === "foo_k*" && r.effect === "allow"), true, "Unicode /iu wildcard overlap must keep allow")
    assert.equal(newRules.some((r) => r.action === "safe.read"), false)
    for (const [action, resource] of [
      ["artifact_publish", "*"],
      ["ARTIFACT_PUBLISH", "*"],
      ["foo.bar", "*"],
      ["Foo.bar", "*"],
      ["baz.read", "work:123"],
      ["baz.read", "Work:456"],
      ["bash", "git status"],
      ["bash", "git status --short"],
      ["safe.read", "work:123"],
    ] as const) {
      assert.equal(evalWin32(newRules, action, resource), evalWin32(oldRules, action, resource), `win32 ${action} on ${resource}`)
    }
  })

  test("preserves exact decisions for fenced session rules and unattended automation", () => {
    const additions: PermissionRule[] = [
      { action: "slack.read", resource: "work:conversations.history", effect: "allow" },
      { action: "slack.send", resource: "work:chat.postMessage", effect: "ask" },
      { action: "slack.delete", resource: "work:chat.delete", effect: "deny" },
      { action: "artifact_publish", resource: "*", effect: "allow" },
    ]
    // Fenced session rules start with DENY_ALL, so every explicit allow rule must remain intact.
    const fencedOld = oldWithRules([DENY_ALL], additions)
    const fencedNew = withRules([DENY_ALL], additions)
    assert.deepEqual(fencedNew, fencedOld)
    for (const [action, resource] of [
      ["slack.read", "work:conversations.history"],
      ["slack.read", "personal:conversations.history"],
      ["slack.send", "work:chat.postMessage"],
      ["slack.delete", "work:chat.delete"],
      ["artifact_publish", "*"],
    ] as const) {
      assert.equal(evalOpenCode(fencedNew, action, resource), evalOpenCode(fencedOld, action, resource))
    }
    // Unattended automation (no human to answer `ask`) sees identical allow/refuse decisions, whether global base allows or asks.
    for (const autoBase of [
      [{ action: "*", resource: "*", effect: "allow" as const }],
      [{ action: "*", resource: "*", effect: "ask" as const }],
    ]) {
      const oldAuto = oldWithRules(autoBase, additions)
      const newAuto = withRules(autoBase, additions)
      const runsUnattended = (rules: readonly PermissionRule[], a: string, r: string) => evalOpenCode(rules, a, r) === "allow"
      for (const [action, resource] of [
        ["slack.read", "work:conversations.history"],
        ["slack.send", "work:chat.postMessage"],
        ["slack.delete", "work:chat.delete"],
        ["slack.future", "*"],
        ["artifact_publish", "*"],
      ] as const) {
        assert.equal(runsUnattended(newAuto, action, resource), runsUnattended(oldAuto, action, resource), `${action} on ${resource}`)
      }
    }
  })
})
