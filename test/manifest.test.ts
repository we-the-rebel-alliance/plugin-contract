import assert from "node:assert/strict"
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, test } from "node:test"
import * as z from "zod"
import {
  canonicalJson,
  checkManifest,
  eventUrlAllowed,
  findAction,
  findInstalledPackage,
  findMethod,
  findSource,
  FORBIDDEN_URL_SCHEMES,
  manifestHash,
  manifestProblems,
  MANIFEST_SCHEMA,
  maxBytesOf,
  ownerOrgProblems,
  ownerProblems,
  productOf,
  identityServiceOf,
  readInstalledManifest,
  resolveSourceCategory,
  SOURCE_CATEGORIES,
  sourceCategoryOf,
  thumbnailUrlProblems,
  URL_SCHEME_PATTERN,
  URL_SCHEMES_MAX,
  urlSchemeOf,
  urlSchemeProblem,
} from "../src/manifest.ts"
import { installed, manifest, withChannels } from "./support/manifest.ts"

const problems = (value: unknown): readonly string[] => manifestProblems(value)
const has = (value: unknown, text: string): void => {
  const found = problems(value)
  assert.ok(found.some((problem) => problem.includes(text)), `expected ${JSON.stringify(text)} in:\n${found.join("\n")}`)
}

const scratch = mkdtempSync(join(tmpdir(), "manifest-test-"))
after(() => rmSync(scratch, { recursive: true, force: true }))

/** The first problem of a refused read, or an empty string when it did not refuse. */
function firstProblem(checked: { readonly ok: boolean }): string {
  const value = checked as { ok: boolean; problems?: readonly string[] }
  return value.ok ? "" : (value.problems?.[0] ?? "")
}

describe("the manifest", () => {
  test("a complete manifest validates, and the parsed value keeps its x- keys", () => {
    const value = manifest((m) => {
      m["x-demo"] = { placement: "sidebar" }
    })
    const checked = checkManifest(value)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    assert.equal(checked.value.plugin.name, "demo")
    assert.deepEqual(checked.value["x-demo"], { placement: "sidebar" })
    assert.equal(checked.value.methods.send_message?.class, "send")
  })

  test("refuses a version other than 2, and a plugin name with a hyphen, a capital or 32 characters", () => {
    has(manifest((m) => (m.version = 1)), "capabilities.version")
    has(manifest((m) => (m.plugin.name = "demo-app")), "capabilities.plugin.name")
    has(manifest((m) => (m.plugin.name = "Demo")), "capabilities.plugin.name")
    has(manifest((m) => (m.plugin.name = "a".repeat(32))), "capabilities.plugin.name")
  })

  test("accepts a one-letter plugin name, and keeps x- extension keys separate from account names", () => {
    const value = manifest((m) => {
      m.plugin.name = "x"
      m.sources[0].id = "x.messages"
      m.sources[1].id = "x.channels"
      m.actions[0].id = "x.messages.send"
      m["x-work"] = { placement: "sidebar" }
    })
    assert.deepEqual(problems(value), [])
    const checked = checkManifest(value)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    assert.equal(checked.value.plugin.name, "x")
    assert.deepEqual(checked.value["x-work"], { placement: "sidebar" })
    assert.equal(checked.value.accounts?.via, "integration")
  })

  test("enforces the v0 host range and the tested release (D7)", () => {
    has(manifest((m) => (m.plugin.host.opencode = ">=2.4.1 <2.5.0")), "capabilities.plugin.host.opencode")
    has(manifest((m) => (m.plugin.host.opencode = "^2.6.7")), "capabilities.plugin.host.opencode")
    has(manifest((m) => (m.plugin.host.tested = ["2.5.0"])), "capabilities.plugin.host.tested")
    has(manifest((m) => (m.plugin.host.tested = ["2.6.7", "2.6.7"])), "capabilities.plugin.host.tested")
    has(manifest((m) => (m.plugin.host.tested = ["2.6.7", "2.5.1"])), "capabilities.plugin.host.tested")
    has(manifest((m) => (m.plugin.host.tested = ["2.6.7", "2.6.5"])), "capabilities.plugin.host.tested")
  })

  test("validates accounts.attribution (#172, #186)", () => {
    assert.deepEqual(problems(manifest((m) => (m.accounts.attribution = { kind: "on_behalf_of", header: "X-On-Behalf-Of" }))), [])
    assert.deepEqual(problems(manifest((m) => (m.accounts.attribution = { kind: "none" }))), [])
    has(manifest((m) => (m.accounts.attribution = { kind: "none", header: "X-On-Behalf-Of" })), "capabilities.accounts.attribution.header")
    has(manifest((m) => (m.accounts.attribution = { kind: "on_behalf_of", header: "bad header" })), "capabilities.accounts.attribution.header")
  })

  test("validates declared service audiences", () => {
    assert.deepEqual(problems(manifest((m) => (m.audiences = ["artifacts", "models"]))), [])
    has(manifest((m) => (m.audiences = [])), "capabilities.audiences")
    has(manifest((m) => (m.audiences = ["artifacts", "artifacts"])), "capabilities.audiences")
    has(manifest((m) => (m.audiences = ["Artifacts"])), "capabilities.audiences")
  })


  test("names stray top-level keys by path, and allows only x-<app> beyond the manifest's own", () => {
    has(manifest((m) => (m.jelly = {})), "capabilities.jelly")
    has(manifest((m) => (m["x-Demo"] = {})), "capabilities.x-Demo")
    assert.deepEqual(problems(manifest((m) => (m["x-demo"] = true))), [])
  })

  test("requires one method and validates each method's class and cross-references", () => {
    has(manifest((m) => delete m.methods), "capabilities.methods")
    has(manifest((m) => (m.methods = {})), "capabilities.methods")
    has(manifest((m) => (m.methods.status.class = "destroy")), "capabilities.methods.status.class")
    has(manifest((m) => (m.methods.status.bogus = true)), "capabilities.methods.status.bogus")
    has(manifest((m) => (m.methods.send_message.commits = "no_such_method")), "capabilities.methods.send_message.commits")
    has(manifest((m) => (m.methods.send_message.commits = "status")), "does not declare plans: true")
    has(manifest((m) => (m.methods.status.commits = "status")), "a method cannot commit itself")
    has(manifest((m) => (m.methods.plan_send.commits = "send_message")), "either plans a change or commits one")
    has(manifest((m) => (m.methods.status.accounts = "required")), "capabilities.methods.status.accounts")
    has(manifest((m) => (m.methods.status.effect = "maybe")), "capabilities.methods.status.effect")
    has(manifest((m) => (m.methods.status.effect = "allow")), "capabilities.methods.status.effect")
    has(manifest((m) => (m.methods.status.agent = true)), "capabilities.methods.status.agent")
    has(manifest((m) => (m.methods.status.agent = false)), "capabilities.methods.status.agent")
    has(manifest((m) => (m.methods.status.pinned = false)), "capabilities.methods.status.pinned")
  })

  test("requires own declared method references, read-only reads and plans, and non-read action commits", () => {
    has(manifest((m) => (m.sources[0].method = "constructor")), "capabilities.sources[0].method")
    has(manifest((m) => (m.sources[0].method = "send_message")), "must be class read")
    has(manifest((m) => (m.sources[0].scope.suggest.method = "constructor")), "capabilities.sources[0].scope.suggest.method")
    has(manifest((m) => (m.sources[0].scope.suggest.method = "send_message")), "must be class read")
    has(manifest((m) => (m.sources[0].details[0].method = "constructor")), "capabilities.sources[0].details[0].method")
    has(manifest((m) => (m.sources[0].details[0].method = "send_message")), "must be class read")
    has(manifest((m) => (m.methods.send_message.commits = "constructor")), "is not a declared method")
    has(manifest((m) => (m.methods.plan_send.class = "write")), "a planning method must be class read")
    has(manifest((m) => (m.actions[0].preview = "constructor")), "capabilities.actions[0].preview")
    has(manifest((m) => (m.actions[0].preview = "send_message")), "must name a read method with plans: true")
    has(manifest((m) => (m.actions[0].commit = "constructor")), "capabilities.actions[0].commit")
    has(manifest((m) => (m.methods.send_message.class = "read")), "a commit for an action must not be class read")
    // A metered read pair outside actions stays valid: the plan is a read, and the read-class commit takes a plan.
    const metered = manifest((m) => {
      m.methods.plan_query = { class: "read", plans: true }
      m.methods.run_query = { class: "read", effect: "ask", commits: "plan_query" }
    })
    assert.deepEqual(problems(metered), [])
  })

  test("refuses MCP wildcard and pass-through declarations as action, plan or source gateways", () => {
    has(manifest((m) => { m.sources[0].method = "mcp:*" }), "MCP wildcard, not a callable method")
    has(manifest((m) => { m.methods["mcp:list_files"] = { class: "read" }; m.sources[0].method = "mcp:list_files" }), "pass-through MCP declaration, not a callable method")
    has(manifest((m) => { m.methods["mcp:list_files"] = { class: "read" }; m.sources[0].scope.suggest.method = "mcp:list_files" }), "pass-through MCP declaration")
    has(manifest((m) => { m.methods["mcp:list_files"] = { class: "read" }; m.sources[0].details[0].method = "mcp:list_files" }), "pass-through MCP declaration")
    has(manifest((m) => { m.methods["mcp:list_files"] = { class: "read" }; m.actions[0].preview = "mcp:list_files" }), "pass-through MCP declaration, not a callable method")
    has(manifest((m) => { m.methods["mcp:send"] = { class: "send", commits: "plan_send" }; m.actions[0].commit = "mcp:send" }), "pass-through MCP declaration, not a callable method")
    has(manifest((m) => { delete m.methods.send_message; m.methods["mcp:*"] = { class: "send", commits: "plan_send" }; m.actions[0].commit = "mcp:*" }), "MCP wildcard, not a callable method")
    has(manifest((m) => { m.methods["mcp:*"] = { class: "read", plans: true } }), "pass-through MCP declaration cannot be a plugin plan")
    has(manifest((m) => { m.methods["mcp:list_files"] = { class: "read", plans: true } }), "pass-through MCP declaration cannot be a plugin plan")
    has(manifest((m) => { m.methods["mcp:*"] = { class: "send", commits: "plan_send" } }), "pass-through MCP declaration cannot commit a plugin plan")
    has(manifest((m) => { m.methods["mcp:list_files"] = { class: "send", commits: "plan_send" } }), "pass-through MCP declaration cannot commit a plugin plan")
    const validMcp = manifest((m) => {
      m.methods["mcp:list_files"] = { class: "read", description: "List files.", input: { type: "object", properties: { path: { type: "string", title: "Path" } } } }
      m.methods["mcp:delete_file"] = { class: "delete", effect: "ask", operations: ["files.delete"] }
      m.methods["mcp:*"] = { class: "read", operations: ["files.list"] }
    })
    assert.deepEqual(problems(validMcp), [])
  })

  test("each action preview and commit method has one owner, and its plan has one aligned commit", () => {
    // Two actions cannot claim the same grant-bearing commit or the same preview plan.
    const sharedCommit = manifest((m) => {
      m.actions.push({ ...structuredClone(m.actions[0]), id: "demo.messages.resend" })
    })
    has(sharedCommit, "capabilities.actions[1].commit")
    has(sharedCommit, "each commit belongs to one action")

    const sharedPreview = manifest((m) => {
      m.methods.send_other = { class: "send", commits: "plan_send", accounts: "none" }
      m.actions.push({ ...structuredClone(m.actions[0]), id: "demo.messages.resend", commit: "send_other" })
    })
    has(sharedPreview, "each preview belongs to one action")

    // A plan method has one commit method, and an action commit must be that method.
    const twoCommits = manifest((m) => {
      m.methods.send_other = { class: "send", commits: "plan_send", accounts: "none" }
    })
    has(twoCommits, "capabilities.methods.plan_send")
    has(twoCommits, "a plan has one commit method")

    const extraCommit = manifest((m) => {
      m.methods.send_other = { class: "send", commits: "plan_send", accounts: "none" }
    })
    has(extraCommit, "is committed by more than one method")

    // Distinct actions with their own preview/commit pairs stay valid.
    const distinct = manifest((m) => {
      m.methods.plan_send_other = { class: "read", plans: true, accounts: "none" }
      m.methods.send_other = { class: "send", commits: "plan_send_other", accounts: "none" }
      m.actions.push({ ...structuredClone(m.actions[0]), id: "demo.messages.resend", preview: "plan_send_other", commit: "send_other" })
    })
    assert.deepEqual(problems(distinct), [])
  })

  test("requires plain own JSON values and rejects inherited, exotic or undefined declarations", () => {
    has(manifest((m) => { Object.setPrototypeOf(m.methods, { ...m.methods }) }), "capabilities.methods: must be a plain JSON object")
    has(manifest((m) => {
      const original = m.methods.list_channels
      const item = Object.create({ class: original.class })
      item.accounts = original.accounts
      item.operations = original.operations
      m.methods.list_channels = item
    }), "capabilities.methods.list_channels: must be a plain JSON object")
    const root = manifest()
    const inheritedMethods = root.methods
    delete root.methods
    Object.setPrototypeOf(root, { methods: inheritedMethods })
    has(root, "capabilities: must be a plain JSON object")
    has(manifest((m) => {
      Object.defineProperty(m.methods.list_channels, "class", { get: () => "read", enumerable: true })
    }), "capabilities.methods.list_channels.class: must be an own enumerable data member")
    has(manifest((m) => {
      Object.defineProperty(m.methods.list_channels, "hidden", { value: "x", enumerable: false })
    }), "capabilities.methods.list_channels.hidden: must be an own enumerable data member")
    has(manifest((m) => { m["x-demo"] = new Date(0) }), "capabilities.x-demo: must be a plain JSON object")
    has(manifest((m) => { m["x-demo"] = new Map() }), "capabilities.x-demo: must be a plain JSON object")
    has(manifest((m) => { m["x-demo"] = { nested: undefined } }), "capabilities.x-demo.nested: must be a JSON value")
    has(manifest((m) => {
      const sparse = new Array(2)
      sparse[1] = 1
      m["x-demo"] = sparse
    }), "capabilities.x-demo[0]: must be an own enumerable data member")
    has(manifest((m) => {
      const extra = [1] as unknown as Record<string, unknown>
      extra["extra"] = 2
      m["x-demo"] = extra
    }), "capabilities.x-demo: must be a plain JSON array")
    has(manifest((m) => { m["x-demo"] = { [Symbol("x")]: 1 } }), "capabilities.x-demo: must not have symbol keys")
  })

  test("rejects a reserved __proto__ member and non-finite numbers recursively", () => {
    has(manifest((m) => (m["x-demo"] = { ratio: Number.POSITIVE_INFINITY })), "capabilities.x-demo.ratio: must be a finite number")
    has(manifest((m) => (m["x-demo"] = { list: [Number.NaN] })), "capabilities.x-demo.list[0]: must be a finite number")
    has(manifest((m) => (m["x-demo"] = { value: 1n })), "capabilities.x-demo.value: must be a JSON value")
    has(manifest((m) => (m.sources[0].input = { source: "messages", limit: Number.NEGATIVE_INFINITY })), "capabilities.sources[0].input.limit: must be a finite number")
    const withProto = manifest((m) => {
      m["x-demo"] = JSON.parse('{"__proto__":{"polluted":true},"title":"keep"}')
    })
    has(withProto, "capabilities.x-demo.__proto__: must not use the reserved key")
    assert.equal(({} as Record<string, unknown>)["polluted"], undefined)
    const saved = manifest((m) => {
      m["x-demo"] = { title: "keep", ratio: 0.5 }
      m.sources[0].input = { source: "messages", filters: { label: "inbox" } }
    })
    const checked = checkManifest(saved)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (checked.ok) {
      assert.equal(manifestHash(checked.value), manifestHash(saved))
      assert.equal(canonicalJson(checked.value), canonicalJson(saved))
    }
  })

  test("carries a method's description and live tool input, and refuses a malformed one (#80)", () => {
    const value = manifest((m) => {
      m.methods.status.description = "Read the demo's status."
      m.methods.status.input = { type: "object", properties: {}, additionalProperties: false }
    })
    assert.deepEqual(problems(value), [])
    const checked = checkManifest(value)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (checked.ok) {
      assert.equal(checked.value.methods.status?.description, "Read the demo's status.")
      assert.deepEqual(checked.value.methods.status?.input, { type: "object", properties: {}, additionalProperties: false })
    }
    has(manifest((m) => (m.methods.status.description = "")), "capabilities.methods.status.description")
    has(manifest((m) => (m.methods.status.description = 1)), "capabilities.methods.status.description")
    has(manifest((m) => (m.methods.status.input = "not a schema")), "capabilities.methods.status.input")
    has(manifest((m) => (m.methods.status.input = { type: "nonsense" })), "capabilities.methods.status.input")
  })

  test("lets a named MCP tool carry description and input, and refuses both on the mcp:* wildcard (#80)", () => {
    const named = manifest((m) => {
      m.methods["mcp:getIssue"] = {
        class: "read",
        description: "Read one issue.",
        input: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      }
    })
    assert.deepEqual(problems(named), [])
    has(manifest((m) => (m.methods["mcp:*"].description = "Any pass-through tool.")), "capabilities.methods.mcp:*.description")
    has(manifest((m) => (m.methods["mcp:*"].input = { type: "object" })), "capabilities.methods.mcp:*.input")
  })

  test("checks a method's name against its class (#44, linear#28)", () => {
    has(manifest((m) => (m.methods.delete_message = { class: "write" })), "a delete_* or remove_* method must be class delete")
    has(manifest((m) => (m.methods.remove_message = { class: "read" })), "a delete_* or remove_* method must be class delete")
    has(manifest((m) => (m.methods.send_digest = { class: "write" })), "a send_* or post_* method must be class send")
    has(manifest((m) => (m.methods.post_digest = { class: "read" })), "a send_* or post_* method must be class send")
    has(manifest((m) => (m.methods.share_file = { class: "write" })), "a share_* method must be class share")
    assert.deepEqual(problems(manifest((m) => (m.methods.delete_message = { class: "delete" }))), [])
    assert.deepEqual(problems(manifest((m) => (m.methods.share_file = { class: "share" }))), [])
    // A share preview writes nothing, so it may be class read; a share commit stays class share (memory-plugin 0.1.5).
    assert.deepEqual(problems(manifest((m) => (m.methods.share_preview = { class: "read" }))), [])
    assert.deepEqual(problems(manifest((m) => (m.methods.share_team_preview = { class: "read" }))), [])
    assert.deepEqual(problems(manifest((m) => (m.methods["mcp:share_preview"] = { class: "read" }))), [])
    assert.deepEqual(problems(manifest((m) => (m.methods.share_preview = { class: "share" }))), [], "a preview may also stay class share")
    has(manifest((m) => (m.methods.share_preview = { class: "send" })), "a share_* preview method must be class read or class share")
    has(manifest((m) => (m.methods.share_commit = { class: "read" })), "a share_* method must be class share")
    has(manifest((m) => (m.methods.share_team = { class: "read" })), "a share_* method must be class share")
    has(manifest((m) => (m.methods["mcp:share_commit"] = { class: "read" })), "a share_* method must be class share")
    // A pass-through MCP tool is checked by its tool name too, after `mcp:`.
    has(manifest((m) => (m.methods["mcp:delete_message"] = { class: "read" })), "a delete_* or remove_* method must be class delete")
    assert.deepEqual(problems(manifest((m) => (m.methods["mcp:delete_message"] = { class: "delete" }))), [])
    has(manifest((m) => (m.methods["other:tool"] = { class: "read" })), "capabilities.methods.other:tool")
  })

  test("accepts vendor-cased MCP tool names and refuses malformed ones", () => {
    const jira = manifest((m) => {
      for (const [tool, methodClass] of [
        ["getJiraIssue", "read"],
        ["addOrEditJiraIssueComment", "write"],
        ["searchJiraIssuesUsingJql", "read"],
      ] as const) m.methods[`mcp:${tool}`] = { class: methodClass }
    })
    assert.deepEqual(problems(jira), [])
    has(manifest((m) => (m.methods["mcp:Bad Name"] = { class: "read" })), "capabilities.methods.mcp:Bad Name")
    has(manifest((m) => (m.methods["mcp:-x"] = { class: "read" })), "capabilities.methods.mcp:-x")
  })

  test("refuses MCP tool names that collide after OpenCode's rewrite, or differ only in case", () => {
    const both = problems(manifest((m) => {
      m.methods["mcp:files.delete"] = { class: "delete" }
      m.methods["mcp:files_delete"] = { class: "delete" }
    }))
    assert.ok(both.some((problem) => problem.startsWith("capabilities.methods.mcp:files.delete")), both.join("\n"))
    assert.ok(both.some((problem) => problem.startsWith("capabilities.methods.mcp:files_delete")), both.join("\n"))
    assert.deepEqual(problems(manifest((m) => (m.methods["mcp:files.delete"] = { class: "delete" }))), [])
    assert.deepEqual(problems(manifest((m) => (m.methods["mcp:files_delete"] = { class: "delete" }))), [])
    assert.deepEqual(problems(manifest((m) => (m.methods["mcp:*"] = { class: "read" }))), [])
    const cased = problems(manifest((m) => {
      m.methods["mcp:getIssue"] = { class: "read" }
      m.methods["mcp:GetIssue"] = { class: "read" }
    }))
    assert.ok(cased.some((problem) => problem.startsWith("capabilities.methods.mcp:getIssue") && problem.includes("collides with")), cased.join("\n"))
    assert.ok(cased.some((problem) => problem.startsWith("capabilities.methods.mcp:GetIssue") && problem.includes("collides with")), cased.join("\n"))
  })

  test("allows none or one pinned method, and none by default", () => {
    assert.deepEqual(problems(manifest()), [])
    has(manifest((m) => (m.methods.probe.pinned = true) && (m.methods.status.pinned = true)), "at most one method may be pinned")
    assert.deepEqual(problems(manifest((m) => (m.methods.events_list.pinned = true))), [])
  })

  test("accounts require their option schema, and a profile $ref into it", () => {
    has(manifest((m) => delete m.options.properties.accounts), "capabilities.options.properties.accounts")
    has(manifest((m) => delete m.options.properties.accounts.additionalProperties), "capabilities.options.properties.accounts.additionalProperties")
    has(manifest((m) => (m.accounts.profile.$ref = "#/options/properties/accounts")), "capabilities.accounts.profile.$ref")
    has(manifest((m) => (m.accounts.via = "oauth")), "capabilities.accounts.via")
    has(manifest((m) => (m.accounts.owner = "Mailto")), "capabilities.accounts.owner")
    assert.deepEqual(problems(manifest((m) => delete m.accounts.profile)), [])
  })

  test("options must be a JSON Schema object with access", () => {
    has(manifest((m) => (m.options = {})), "capabilities.options.type")
    has(manifest((m) => (m.options = { type: "string", properties: { access: {} } })), "capabilities.options.type")
    has(manifest((m) => delete m.options.properties.access), "capabilities.options.properties.access")
    has(manifest((m) => (m.options.properties.access = "all")), "capabilities.options.properties.access")
    has(manifest((m) => (m.options = { type: "nonsense" })), "capabilities.options")
  })

  test("sources: one name, a declared method, a kind's own fields, and at most 1 MB", () => {
    has(manifest((m) => (m.sources[0].id = "other.messages")), "capabilities.sources[0].id")
    has(manifest((m) => (m.sources[0].method = "no_such_method")), "capabilities.sources[0].method")
    has(manifest((m) => (m.sources[0].reads = "x-other/kind")), "capabilities.sources[0].reads")
    has(manifest((m) => (m.sources[0].maxBytes = 1_048_577)), "capabilities.sources[0].maxBytes")
    has(manifest((m) => (m.sources[0].cost = { class: "billed" })), "capabilities.sources[0].cost.units")
    has(manifest((m) => (m.sources[1].output = "weather")), "capabilities.sources[1].output")
    has(manifest((m) => (m.sources[1].output = "x-other/list")), "capabilities.sources[1].output")
    has(manifest((m) => (m.sources[1].details = m.sources[0].details)), "capabilities.sources[1].details")
    assert.deepEqual(problems(manifest((m) => (m.sources[1].output = "x-demo/list"))), [])
    assert.deepEqual(problems(manifest((m) => (m.sources[0].maxBytes = 1_048_576))), [])
  })

  test("sources: a snapshot declares params as JSON Schemas with bindings, and an events source declares none", () => {
    const value = manifest((m) => {
      m.sources[1].params = {
        sql: { type: "string", maxLength: 10_000, required: true, describe: "The SELECT to run.", binding: { kind: "authority", capability: "demo.query" } },
        project: { type: "string", binding: { kind: "authority", capability: "demo.project" } },
        location: { type: "string", required: false, binding: { kind: "authority", capability: "demo.location" } },
        since: { type: "string", relative: true },
        owner: { type: "string", me: true },
      }
    })
    assert.deepEqual(problems(value), [])
    const checked = checkManifest(value)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (checked.ok) {
      const source = findSource(checked.value, "demo.channels")
      assert.deepEqual(source?.kind === "snapshot" ? source.params : undefined, value.sources[1].params)
    }
    has(manifest((m) => (m.sources[0].params = { sql: { type: "string", binding: { kind: "authority", capability: "demo.query" } } })), "capabilities.sources[0].params")
    has(manifest((m) => (m.sources[1].params = { sql: "not a schema" })), "capabilities.sources[1].params.sql")
    has(manifest((m) => (m.sources[1].params = { sql: { type: "nonsense", binding: { kind: "authority", capability: "demo.query" } } })), "capabilities.sources[1].params.sql")
    has(manifest((m) => (m.sources[1].params = { sql: { relative: "yes", binding: { kind: "trusted" } } })), "capabilities.sources[1].params.sql.relative")
    has(manifest((m) => (m.sources[1].params = { sql: [] })), "capabilities.sources[1].params.sql")
    assert.deepEqual(problems(manifest((m) => (m.sources[1].params = { query: { type: "object", properties: { q: { type: "string" } }, required: ["q"], additionalProperties: false, binding: { kind: "authority", capability: "demo.query" } } }))), [])
    assert.deepEqual(problems(manifest((m) => (m.sources[1].params = { query: { type: "object", properties: { q: { type: "string" } }, required: true, binding: { kind: "authority", capability: "demo.query" } } }))), [])
    has(manifest((m) => (m.sources[1].params = { sql: { type: "string" } })), "needs a binding")
    has(manifest((m) => (m.sources[1].params = { sql: { type: "string", binding: { kind: "trusted" } } })), "trusted binding requires")
    has(manifest((m) => (m.sources[1].params = { sql: { type: "string", relative: true, binding: { kind: "authority", capability: "demo.query" } } })), "conflicts with relative/me")
    has(manifest((m) => (m.sources[1].params = { sql: { type: "string", binding: { kind: "scope", key: "channels" } } })), "scope key")
    has(manifest((m) => (m.sources[1].params = { sql: { type: "string", binding: { kind: "authority", capability: "demo.query", extra: true } } })), "binding")
    has(manifest((m) => (m.sources[1].params = { owner: { type: "string", me: true, default: "person-a" } })), 'must be "$me"')
    assert.deepEqual(problems(manifest((m) => (m.sources[1].params = { owner: { type: "string", me: true, default: "$me" } }))), [])
  })

  test("sources: scope descriptors are strict and publish exactness, cardinality, defaults and meaning", () => {
    const scopeValue = {
      keys: [
        {
          key: "channels",
          kind: "set",
          independent: true,
          dynamic: false,
          cardinality: { min: 1, max: 4 },
          default: ["C1"],
          describe: "Channels to read.",
        },
        { key: "labels", kind: "set", describe: "Labels to read." },
        "folders",
      ],
      describe: "Channels, labels or folders.",
      suggest: { method: "list_channels", operations: ["demo.channels.list"] },
    }
    const withScope = (change: (scope: any) => void = () => {}): any => manifest((m) => {
      m.sources[0].scope = structuredClone(scopeValue)
      change(m.sources[0].scope)
    })
    const value = withScope()
    assert.deepEqual(problems(value), [])
    const checked = checkManifest(value)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (checked.ok) {
      const source = findSource(checked.value, "demo.messages")
      assert.deepEqual(source?.scope, scopeValue)
    }
    const bad = (change: (scope: any) => void, text: string): void => has(withScope(change), text)
    bad((scope) => (scope.keys[0].extra = true), "scope.keys[0]")
    bad((scope) => delete scope.keys[0].kind, "scope.keys[0].kind")
    bad((scope) => delete scope.keys[0].describe, "scope.keys[0].describe")
    bad((scope) => { scope.keys[1].kind = "scalar"; scope.keys[1].independent = true }, "only declared on a set key")
    bad((scope) => (scope.keys[0].cardinality = { min: 3, max: 1 }), "min is greater than max")
    bad((scope) => (scope.keys[0].cardinality = { min: Number.MAX_SAFE_INTEGER + 1 }), "scope.keys[0]")
    bad((scope) => {
      scope.keys[1] = { key: "labels", kind: "opaque", cardinality: { max: Number.MAX_SAFE_INTEGER + 1 }, describe: "Labels." }
    }, "scope.keys[1]")
    assert.deepEqual(problems(withScope((scope) => (scope.keys[0].cardinality = { max: Number.MAX_SAFE_INTEGER }))), [])
    bad((scope) => (scope.keys[0].default = []), "non-empty list of strings for a set key")
    bad((scope) => (scope.keys[1].default = "not-a-list"), "non-empty list of strings for a set key")
    bad((scope) => { scope.keys[0].cardinality = { min: 2, max: 4 }; scope.keys[0].default = ["C1"] }, "under the declared minimum")
    bad((scope) => { scope.keys[0].cardinality = { min: 1, max: 1 }; scope.keys[0].default = ["C1", "C2"] }, "over the declared maximum")
    bad((scope) => { scope.keys[1] = { key: "labels", kind: "scalar", default: "", describe: "Labels." } }, "must not be empty")
    bad((scope) => { scope.keys[1] = { key: "labels", kind: "opaque", default: [], describe: "Labels." } }, "must not be empty")
    bad((scope) => { scope.keys[1] = { key: "labels", kind: "opaque", default: { q: [] }, describe: "Labels." } }, "must not be empty")
    bad((scope) => { scope.keys[1] = { key: "labels", kind: "opaque", cardinality: { min: 2 }, default: ["A"], describe: "Labels." } }, "under the declared minimum")
    bad((scope) => { scope.keys[1] = { key: "labels", kind: "opaque", cardinality: { min: 1 }, default: "not-an-array", describe: "Labels." } }, "must be an array")
    bad((scope) => { scope.keys[1] = { key: "labels", kind: "opaque", cardinality: { min: 1 }, default: null, describe: "Labels." } }, "must be an array")
    bad((scope) => { scope.keys[1] = { key: "labels", kind: "scalar", cardinality: { min: 2 }, default: "ok", describe: "Labels." } }, "not supported on a scalar key")
    bad((scope) => { scope.keys[1] = { key: "labels", kind: "scalar", default: "a".repeat(201), describe: "Labels." } }, "at most 200")
    bad((scope) => { scope.keys[1] = { key: "labels", kind: "scalar", default: "a\u0001b", describe: "Labels." } }, "well-formed")
    bad((scope) => (scope.keys[0].key = "bad-key"), "lowercase scope key")
    bad((scope) => scope.keys.push("channels"), "declared twice")
    assert.deepEqual(problems(withScope((scope) => { scope.keys[1] = { key: "labels", kind: "scalar", default: "ok", describe: "Labels." } })), [])
    assert.deepEqual(problems(withScope((scope) => { scope.keys[1] = { key: "labels", kind: "scalar", default: null, describe: "Labels." } })), [])
    assert.deepEqual(problems(withScope((scope) => { scope.keys[1] = { key: "labels", kind: "opaque", default: null, describe: "Labels." } })), [])
    assert.deepEqual(problems(withScope((scope) => { scope.keys[1] = { key: "labels", kind: "opaque", default: { q: null }, describe: "Labels." } })), [])
    assert.deepEqual(problems(withScope((scope) => { scope.keys[1] = { key: "labels", kind: "opaque", cardinality: { min: 1, max: 2 }, default: ["A"], describe: "Labels." } })), [])
  })

  test("outputSchema: an x- output carries its schema inline, and a registry output refuses one (#153)", () => {
    const checked = checkManifest(withChannels())
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (checked.ok) {
      const source = findSource(checked.value, "demo.channels")
      assert.equal(source?.kind === "snapshot" ? source.outputSchema?.["type"] : undefined, "object")
    }
    // A registry output keeps its registry schema and refuses the inline one.
    has(manifest((m) => (m.sources[1].outputSchema = { type: "object" })), "capabilities.sources[1].outputSchema")
    // An events source has no output to state a schema for.
    has(manifest((m) => (m.sources[0].outputSchema = { type: "object" })), "capabilities.sources[0].outputSchema")
    // A schema the validator cannot compile is refused, named by its path.
    has(withChannels((m) => (m.sources[1].outputSchema = { type: "nonsense" })), "capabilities.sources[1].outputSchema")
    has(withChannels((m) => (m.sources[1].outputSchema = "not a schema")), "capabilities.sources[1].outputSchema")
    has(withChannels((m) => (m.sources[1].outputSchema = { $ref: "#/$defs/missing" })), "capabilities.sources[1].outputSchema")
    // An x- source that states no schema still passes, as it did under v0.3.0 (D301): the manifest does not refuse it,
    // and its read is unchecked.
    assert.deepEqual(problems(manifest((m) => (m.sources[1].output = "x-demo/list"))), [])
  })

  test("outputSchema is part of the hash, so a changed shape is a change for consent", () => {
    const absent = manifestHash(manifest((m) => (m.sources[1].output = "x-demo/list")))
    const stated = manifestHash(withChannels())
    const changed = manifestHash(withChannels((m) => (m.sources[1].outputSchema.properties.channels.type = "object")))
    assert.equal(new Set([absent, stated, changed]).size, 3)
  })

  test("the published JSON Schema carries outputSchema in the snapshot shape", () => {
    const schema = MANIFEST_SCHEMA.jsonSchema()
    const snapshot = (schema["properties"] as Record<string, any>)["sources"]["items"]["oneOf"][1]
    assert.ok(snapshot["properties"]["outputSchema"])
    const published = z.fromJSONSchema(schema as never)
    assert.equal(published.safeParse(withChannels()).success, true)
    // The published schema carries the field's shape, not the manifest's cross-field rules: the validator refuses a
    // registry output stating one, and an events source carrying it, by path.
    assert.equal(published.safeParse(withChannels((m) => (m.sources[1].outputSchema = "not a schema"))).success, false)
  })

  test("sources: services agree on one label, and ids and detail ids are unique", () => {
    has(manifest((m) => (m.sources[1].service = { id: "demo.chat", label: "Conversation" })), "capabilities.sources[1].service.label")
    has(manifest((m) => (m.sources[1].id = "demo.messages")), '"demo.messages" is declared twice')
    has(manifest((m) => (m.sources[0].details = [m.sources[0].details[0], { ...m.sources[0].details[0] }])), "capabilities.sources[0].details")
    has(manifest((m) => (m.sources[0].details[0].method = "no_such_method")), "capabilities.sources[0].details[0].method")
    has(manifest((m) => (m.sources[0].scope.suggest.method = "no_such_method")), "capabilities.sources[0].scope.suggest.method")
    has(manifest((m) => (m.sources[0].signals = ["bus", "bus"])), "capabilities.sources[0].signals")
    has(manifest((m) => (m.sources[0].facts = ["not-a-fact"])), "capabilities.sources[0].facts")
    has(manifest((m) => (m.sources[0].hints = ["../secret.md"])), "capabilities.sources[0].hints")
    has(manifest((m) => (m.sources[0].service = undefined)), "capabilities.sources[0].service: must be a JSON value")
    assert.deepEqual(problems(manifest((m) => { delete m.sources[0].service })), [])
  })

  test("service: identityService names a provider, and the product form still validates", () => {
    assert.deepEqual(problems(manifest((m) => (m.sources[0].identityService = "demo"))), [])
    assert.deepEqual(problems(manifest((m) => (m.sources[0].identityService = "x"))), [])
    assert.deepEqual(problems(manifest((m) => (m.sources[0].identityService = "google-workspace"))), [])
    assert.deepEqual(problems(manifest((m) => (m.sources[0].service = { id: "demo.chat", label: "Chat" }))), [])
    has(manifest((m) => (m.sources[0].identityService = "Demo")), "capabilities.sources[0].identityService")
    has(manifest((m) => (m.sources[0].identityService = "demo.chat")), "capabilities.sources[0].identityService")
    has(manifest((m) => (m.sources[0].identityService = "demo_chat")), "capabilities.sources[0].identityService")
    has(manifest((m) => (m.sources[0].identityService = "slack-")), "capabilities.sources[0].identityService")
    has(manifest((m) => (m.sources[0].identityService = "")), "capabilities.sources[0].identityService")
    has(manifest((m) => (m.sources[0].identityService = "a".repeat(65))), "capabilities.sources[0].identityService")
    // An address scheme would key Identity on an address and turn the observed address into the subject.
    for (const scheme of ["mailto", "tel", "domain", "http", "https", "urn", "email"]) {
      has(manifest((m) => (m.sources[0].identityService = scheme)), "never an address scheme")
    }
    // A snapshot names the service its owner belongs to too, and carries no actors.
    assert.deepEqual(problems(manifest((m) => (m.sources[1].identityService = "demo"))), [])
  })

  test("productOf and identityServiceOf read independent source fields", () => {
    const source = (change: (m: any) => void): any => manifest(change).sources[0]
    const named = source((m) => (m.sources[0].identityService = "slack"))
    assert.equal(identityServiceOf(named), "slack")
    assert.deepEqual(productOf(named), { id: "demo.chat", label: "Chat" })
    const product = { id: "demo.chat", label: "Chat" }
    const object = source((m) => (m.sources[0].service = product))
    assert.deepEqual(productOf(object), product)
    assert.equal(identityServiceOf(object), undefined)
    const absent = source((m) => delete m.sources[0].service)
    assert.equal(productOf(absent), undefined)
    assert.equal(identityServiceOf(absent), undefined)
  })

  test("the published JSON Schema carries both forms of service in either source shape", () => {
    const schema = MANIFEST_SCHEMA.jsonSchema()
    const sources = (schema["properties"] as Record<string, any>)["sources"]["items"]
    for (const shape of sources["oneOf"]) {
      assert.equal(shape["properties"]["service"]["type"], "object")
    }
    const published = z.fromJSONSchema(schema as never)
    assert.equal(published.safeParse(manifest((m) => (m.sources[0].identityService = "demo"))).success, true)
    assert.equal(published.safeParse(manifest((m) => (m.sources[0].identityService = "demo.chat"))).success, false)
    assert.equal(published.safeParse(manifest((m) => (m.sources[0].identityService = "a".repeat(65)))).success, false)
    // The reserved address schemes are in the published pattern, not only in `checkManifest`.
    const pattern: string = sources["oneOf"][0]["properties"]["identityService"]["pattern"]
    assert.match(pattern, /mailto/)
    assert.equal(published.safeParse(manifest((m) => (m.sources[0].identityService = "mailto"))).success, false)
    assert.equal(published.safeParse(manifest((m) => (m.sources[0].service = { id: "demo.chat", label: "Chat" }))).success, true)
    assert.equal(published.safeParse(manifest((m) => (m.sources[0].service = { id: "demo.chat", label: "Chat", extra: 1 }))).success, false)
  })

  test("source category: required closed enum on either source shape, hashed and in published JSON Schema (#197)", () => {
    for (const category of SOURCE_CATEGORIES) {
      assert.deepEqual(problems(manifest((m) => (m.sources[0].category = category))), [])
      assert.deepEqual(problems(manifest((m) => (m.sources[1].category = category))), [])
    }
    for (const bad of ["gmail", "slack", "custom", "", 42]) {
      has(manifest((m) => (m.sources[0].category = bad)), "capabilities.sources[0].category")
    }
    const without = manifestHash(manifest((m) => delete m.sources[0].category))
    const withEmail = manifestHash(manifest((m) => (m.sources[0].category = "email")))
    const withChat = manifestHash(manifest((m) => (m.sources[0].category = "chat")))
    assert.equal(new Set([without, withEmail, withChat]).size, 3)

    const schema = MANIFEST_SCHEMA.jsonSchema()
    const sources = (schema["properties"] as Record<string, any>)["sources"]["items"]
    for (const shape of sources["oneOf"]) {
      assert.deepEqual(shape["properties"]["category"]["enum"], [...SOURCE_CATEGORIES])
    }
    const published = z.fromJSONSchema(schema as never)
    assert.equal(published.safeParse(manifest((m) => (m.sources[0].category = "email"))).success, true)
    assert.equal(published.safeParse(manifest((m) => (m.sources[0].category = "gmail"))).success, false)
  })

  test("category is never inferred", () => {
    const source = manifest((m) => delete m.sources[0].category).sources[0]
    assert.deepEqual(resolveSourceCategory(source), { ok: false, reason: "unmatched" })
    assert.equal(sourceCategoryOf(source), undefined)
  })

  test("thumbnails: declared only with urlHosts, and only on an events source (#42)", () => {
    has(manifest((m) => delete m.sources[0].urlHosts), "capabilities.sources[0].thumbnails")
    has(manifest((m) => (m.sources[1].thumbnails = true)), "capabilities.sources[1].thumbnails")
    has(manifest((m) => (m.sources[0].thumbnails = false)), "capabilities.sources[0].thumbnails")
    assert.deepEqual(problems(manifest((m) => (m.sources[0].thumbnails = true))), [])
  })

  test("urlSchemes: an events source may declare extra link schemes beyond https (#202)", () => {
    const opted = manifest((m) => (m.sources[0].urlSchemes = ["tg"]))
    assert.deepEqual(problems(opted), [])
    const checked = checkManifest(opted)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (checked.ok) {
      const source = checked.value.sources[0]
      assert.deepEqual(source?.kind === "events" ? source.urlSchemes : undefined, ["tg"])
    }
    assert.deepEqual(problems(manifest()), [])
    has(manifest((m) => (m.sources[0].urlSchemes = [])), "capabilities.sources[0].urlSchemes")
    has(manifest((m) => (m.sources[0].urlSchemes = ["a", "b", "c", "d", "e", "f", "g", "h", "i"])), "capabilities.sources[0].urlSchemes")
    for (const bad of ["TG", "tg:", "tg://"]) {
      has(manifest((m) => (m.sources[0].urlSchemes = [bad])), "capabilities.sources[0].urlSchemes[0]")
    }
    has(manifest((m) => (m.sources[0].urlSchemes = ["https"])), "capabilities.sources[0].urlSchemes[0]: is https, which is always allowed and is not declared")
    has(manifest((m) => (m.sources[0].urlSchemes = ["http"])), "capabilities.sources[0].urlSchemes[0]: is forbidden and can never be declared")
    for (const scheme of FORBIDDEN_URL_SCHEMES) {
      has(manifest((m) => (m.sources[0].urlSchemes = [scheme])), "capabilities.sources[0].urlSchemes[0]")
    }
    has(manifest((m) => (m.sources[0].urlSchemes = ["tg", "tg"])), "capabilities.sources[0].urlSchemes: must not repeat a scheme")
    has(manifest((m) => (m.sources[0].urlSchemes = [1])), "capabilities.sources[0].urlSchemes[0]")
    has(manifest((m) => (m.sources[1].urlSchemes = ["tg"])), "capabilities.sources[1].urlSchemes")
  })

  test("commit naming: plan_<action> then commit_<action> is the convention both names satisfy (P1-3)", () => {
    // The canonical pair: the same <action> in the plan and its commit, which is what every new plugin uses.
    const named = manifest((m) => {
      m.methods.plan_send_invoice = { class: "read", plans: true, accounts: "none" }
      m.methods.commit_send_invoice = { class: "send", commits: "plan_send_invoice", accounts: "none" }
    })
    assert.deepEqual(problems(named), [], "a plan_<action> and commit_<action> pair validates unchanged")
    // The convention is not a rule: a plugin that already ships another commit name keeps it and still validates.
    assert.deepEqual(problems(manifest()), [], "the legacy send_message commit still validates")
    // The manifest carries the pair's shape, so a peer reads the same <action> from both. This is the name check the
    // convention expects, and nothing in manifestProblems enforces it, because that would break a shipped name.
    const isConventional = (plan: string, commit: string): boolean => {
      const prefix = "plan_"
      if (!plan.startsWith(prefix) || !commit.startsWith("commit_")) return false
      return plan.slice(prefix.length) === commit.slice("commit_".length)
    }
    assert.equal(isConventional("plan_send_invoice", "commit_send_invoice"), true)
    assert.equal(isConventional("plan_send_invoice", "send_invoice"), false, "a bare verb is not the commit_ form")
    assert.equal(isConventional("plan_send_invoice", "commit_send_other"), false, "the <action> must match")
  })

  test("actions: two different declared methods, and two JSON Schemas", () => {
    has(manifest((m) => (m.actions[0].id = "other.send")), "capabilities.actions[0].id")
    has(manifest((m) => (m.actions[0].preview = "send_message")), "capabilities.actions[0].commit")
    has(manifest((m) => (m.actions[0].preview = "no_such_method")), "capabilities.actions[0].preview")
    has(manifest((m) => (m.actions[0].commit = "no_such_method")), "capabilities.actions[0].commit")
    has(manifest((m) => (m.actions[0].input = "not a schema")), "capabilities.actions[0].input")
    has(manifest((m) => (m.actions[0].output = { type: "nonsense" })), "capabilities.actions[0].output")
    assert.deepEqual(problems(manifest((m) => (m.actions[0].effects = ["local"]))), [])
  })

  test("action targeting is optional (#159) and event mappings are additive (decision 0091)", () => {
    assert.deepEqual(problems(manifest()), [])
    const value = manifest((m) => {
      m.actions[0].title = "Send the message"
      m.actions[0].description = "Send a message to the channel the person chooses."
      m.actions[0].reversible = false
      m.actions[0].input = {
        type: "object",
        properties: {
          messageId: { type: "string", title: "Message" },
          channel: { type: "string", title: "Channel" },
          replyTo: { type: "string", title: "Reply to" },
          text: { type: "string", title: "Words" },
        },
        additionalProperties: false,
      }
      m.actions[0].appliesTo = {
        sources: ["demo.messages"],
        events: [{ kind: "message", input: { messageId: "external_id", channel: "labels", replyTo: "reply_to" }, promptField: "text" }],
      }
    })
    assert.deepEqual(problems(value), [])
    const checked = checkManifest(value)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    assert.equal(checked.value.actions[0]?.title, "Send the message")
    assert.equal(checked.value.actions[0]?.reversible, false)
    assert.deepEqual(checked.value.actions[0]?.appliesTo?.sources, ["demo.messages"])
    assert.deepEqual(checked.value.actions[0]?.appliesTo?.events?.[0]?.input, { messageId: "external_id", channel: "labels", replyTo: "reply_to" })
    assert.equal(checked.value.actions[0]?.appliesTo?.events?.[0]?.promptField, "text")
    const kinds = manifest((m) => {
      m.actions[0].input = { type: "object", properties: { messageId: { type: "string", title: "Message" }, text: { type: "string", title: "Words" } }, additionalProperties: false }
      m.actions[0].appliesTo = {
        sources: ["demo.messages"],
        events: [{ kinds: ["message", "issue", "pr"], input: { messageId: "external_id" }, promptField: "text" }],
      }
    })
    assert.deepEqual(problems(kinds), [])
    const generic = manifest((m) => {
      m.actions[0].input = { type: "object", properties: { messageId: { type: "string", title: "Message" }, replyTo: { type: "string", title: "Reply to" } }, additionalProperties: false }
      m.actions[0].appliesTo = { sources: ["demo.messages"], events: [{ kind: "event", kinds: ["message"], input: { messageId: "external_id", replyTo: "reply_to" } }] }
    })
    assert.deepEqual(problems(generic), [])
    const kindList = manifest((m) => {
      m.actions[0].input = { type: "object", properties: { messageId: { type: "string", title: "Message" }, text: { type: "string", title: "Words" } }, additionalProperties: false }
      m.actions[0].appliesTo = { sources: ["demo.messages"], events: [{ kind: ["message", "issue"], input: { messageId: "external_id" }, promptField: "text" }] }
    })
    assert.deepEqual(problems(kindList), [])
    const legacyShape = manifest((m) => {
      m.actions[0].appliesTo = { sources: ["demo.messages"], events: [{ kind: "message", input: { messageId: "external_id" } }] }
    })
    assert.deepEqual(problems(legacyShape), [], "an older generic object input schema stays valid")
    const sourceFields = manifest((m) => {
      m.actions[0].input = { type: "object", properties: { messageId: { type: "string", title: "Message" }, source: { type: "string", title: "Source" }, account: { type: "string", title: "Account" }, audience: { type: "string", title: "Audience" }, domains: { type: "string", title: "Domains" } }, additionalProperties: false }
      m.actions[0].appliesTo = { sources: ["demo.messages"], events: [{ kind: "message", input: { messageId: "external_id", source: "source", account: "account", audience: "audience", domains: "domains" } }] }
    })
    assert.deepEqual(problems(sourceFields), [])
    const idsFields = manifest((m) => {
      m.actions[0].input = { type: "object", properties: { owner: { type: "string", title: "Owner" }, repo: { type: "string", title: "Repository" }, number: { type: "number", title: "Number" }, text: { type: "string", title: "Words" } }, additionalProperties: false }
      m.actions[0].appliesTo = { sources: ["demo.messages"], events: [{ kinds: ["issue", "pr"], input: { owner: "ids.owner", repo: "ids.repo", number: "ids.number" }, promptField: "text" }] }
    })
    assert.deepEqual(problems(idsFields), [])
  })

  test("action metadata refuses a malformed title, description, reversible or appliesTo (#159)", () => {
    has(manifest((m) => (m.actions[0].title = "")), "capabilities.actions[0].title")
    has(manifest((m) => (m.actions[0].title = 1)), "capabilities.actions[0].title")
    has(manifest((m) => (m.actions[0].description = "")), "capabilities.actions[0].description")
    has(manifest((m) => (m.actions[0].reversible = "yes")), "capabilities.actions[0].reversible")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: [] })), "capabilities.actions[0].appliesTo.sources")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: ["demo.messages", "demo.messages"] })), "capabilities.actions[0].appliesTo.sources")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: ["other.messages"] })), "capabilities.actions[0].appliesTo.sources[0]")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: "nonsense", input: { messageId: "external_id" } }] })), "capabilities.actions[0].appliesTo.events[0].kind")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: "message", input: {} }] })), "capabilities.actions[0].appliesTo.events[0].input")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: "message", input: { messageId: "title" } }] })), "capabilities.actions[0].appliesTo.events[0].input.messageId")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: ["demo"], events: [{ input: { messageId: "external_id" } }] })), "capabilities.actions[0].appliesTo.events[0].kind")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: ["demo"], events: [{ kinds: [], input: { messageId: "external_id" } }] })), "capabilities.actions[0].appliesTo.events[0].kinds")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: ["demo"], events: [{ kinds: ["message", "message"], input: { messageId: "external_id" } }] })), "capabilities.actions[0].appliesTo.events[0].kinds")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: ["message", "message"], input: { messageId: "external_id" } }] })), "capabilities.actions[0].appliesTo.events[0].kind")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: "message", input: { messageId: "unknown_field" } }] })), "capabilities.actions[0].appliesTo.events[0].input.messageId")
    has(manifest((m) => {
      m.actions[0].input = { type: "object", properties: { text: { type: "string", title: "Words" } }, additionalProperties: false }
      m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: "message", input: { unknown: "external_id" } }] }
    }), "capabilities.actions[0].appliesTo.events[0].input.unknown")
    has(manifest((m) => {
      m.actions[0].input = { type: "object", properties: { messageId: { type: "string", title: "Message" } }, additionalProperties: false }
      m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: "message", input: { messageId: "ids.Bad-Key" } }] }
    }), "capabilities.actions[0].appliesTo.events[0].input.messageId")
    has(manifest((m) => {
      m.actions[0].input = { type: "object", properties: { messageId: { type: "string", title: "Message" } }, additionalProperties: false }
      m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: "message", input: { messageId: "ids." } }] }
    }), "capabilities.actions[0].appliesTo.events[0].input.messageId")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: "message", input: { messageId: "external_id" }, promptField: "missing" }] })), "capabilities.actions[0].appliesTo.events[0].promptField")
    has(manifest((m) => {
      m.actions[0].input = { type: "object", properties: { text: { type: "number", title: "Words" } }, additionalProperties: false }
      m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: "message", input: { messageId: "external_id" }, promptField: "text" }] }
    }), "capabilities.actions[0].appliesTo.events[0].promptField")
    has(manifest((m) => {
      m.actions[0].input = { type: "object", properties: { text: { type: "string", title: "Words" } }, additionalProperties: false }
      m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: "message", input: { text: "external_id" }, promptField: "text" }] }
    }), "capabilities.actions[0].appliesTo.events[0].promptField")
    has(manifest((m) => (m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: "x-other/reminder", input: { messageId: "external_id" } }] })), "capabilities.actions[0].appliesTo.events[0].kind")
    assert.deepEqual(problems(manifest((m) => (m.actions[0].appliesTo = { sources: ["demo"] }))), [])
    assert.deepEqual(
      problems(manifest((m) => {
        m.actions[0].input = { type: "object", properties: { messageId: { type: "string", title: "Message" } }, additionalProperties: false }
        m.actions[0].appliesTo = { sources: ["demo"], events: [{ kind: "x-demo/reminder", input: { messageId: "external_id" } }] }
      })),
      [],
    )
  })

  test("telemetry declares an optional brick catalogue stanza, refusing traversal or invalid digests", () => {
    const valid = manifest((m) => {
      m.telemetry = { catalogue: "telemetry/catalogue.json", sha256: "a".repeat(64) }
    })
    assert.deepEqual(problems(valid), [])
    assert.deepEqual(problems(manifest((m) => (m.telemetry = { catalogue: "telemetry/catalogue.json" }))), [])
    has(manifest((m) => (m.telemetry = { catalogue: "../escape.json" })), "capabilities.telemetry.catalogue")
    has(manifest((m) => (m.telemetry = { catalogue: "telemetry/catalogue.yaml" })), "capabilities.telemetry.catalogue")
    has(manifest((m) => (m.telemetry = { catalogue: "telemetry/catalogue.json", sha256: "bad" })), "capabilities.telemetry.sha256")
  })

  test("events declares only changed, status and account, each an empty object", () => {
    has(manifest((m) => (m.events = { changed: {}, status: {}, account: {}, other: {} })), "capabilities.events.other")
    has(manifest((m) => (m.events.status = { type: "object" })), "capabilities.events.status")
    assert.deepEqual(problems(manifest((m) => (m.events = {}))), [])
  })

  test("reports field errors, stray keys and cross-references in one pass", () => {
    const found = problems(manifest((m) => {
      m.plugin.name = "Bad-Name"
      m.stray = true
      m.sources[0].method = "no_such_method"
    }))
    assert.ok(found.some((problem) => problem.startsWith("capabilities.plugin.name:")), found.join("\n"))
    assert.ok(found.some((problem) => problem.startsWith("capabilities.stray:")), found.join("\n"))
    assert.ok(found.some((problem) => problem.startsWith("capabilities.sources[0].method:")), found.join("\n"))
  })

  test("requires status on every plugin, and probe on every plugin with accounts (§11)", () => {
    has(manifest((m) => delete m.methods.status), "capabilities.methods.status")
    assert.deepEqual(problems(manifest((m) => (m.methods.status = { class: "read" }))), [])
    has(manifest((m) => delete m.methods.probe), "capabilities.methods.probe")
    assert.deepEqual(problems(manifest((m) => { delete m.methods.probe; delete m.accounts })), [])
  })

  test("guest tools are declared names for T0, not host methods", () => {
    assert.deepEqual(problems(manifest((m) => (m.guestTools = ["done"]))), [])
    has(manifest((m) => (m.guestTools = ["Done"])), "capabilities.guestTools[0]")
    has(manifest((m) => (m.guestTools = ["done", "done"])), "declared twice")
    has(manifest((m) => (m.guestTools = ["status"])), "also a declared method")
  })

  test("methods may declare intent: true, except on commits and mcp:*", () => {
    assert.deepEqual(problems(manifest((m) => (m.methods.list_channels.intent = true))), [])
    assert.deepEqual(problems(manifest((m) => (m.methods["mcp:sql"] = { class: "read", intent: true }))), [])
    has(manifest((m) => (m.methods.send_message.intent = true)), "capabilities.methods.send_message.intent")
    has(manifest((m) => (m.methods["mcp:*"] = { class: "read", intent: true })), "capabilities.methods.mcp:*.intent")
  })

  test("every problem names its path from capabilities, and manifestProblems returns them", () => {
    const found = problems(manifest((m) => (m.methods.send_message.class = "nope")))
    assert.ok(found.every((problem) => problem.startsWith("capabilities.")), found.join("\n"))
    assert.match(found[0] ?? "", /^capabilities\.methods\.send_message\.class: /)
  })
})

describe("canonical JSON and the manifest hash", () => {
  test("sorts keys at every depth and keeps arrays in order", () => {
    assert.equal(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] }), '{"a":[2,{"c":4,"d":3}],"b":1}')
    assert.equal(canonicalJson([{ z: 1, a: 2 }]), '[{"a":2,"z":1}]')
    assert.equal(canonicalJson({ b: undefined, a: 1 }), '{"a":1}')
    assert.equal(canonicalJson([undefined, 1]), "[null,1]")
    assert.equal(canonicalJson({ n: -0 }), '{"n":0}')
  })

  test("refuses a value JSON cannot represent", () => {
    assert.throws(() => canonicalJson({ n: Number.NaN }), /not finite/)
    assert.throws(() => canonicalJson({ n: 1n }), /bigint/)
    assert.equal(canonicalJson(undefined as never), "null")
    const cycle: Record<string, unknown> = {}
    cycle["self"] = cycle
    assert.throws(() => canonicalJson(cycle), /cycle/)
  })

  test("does not change with key order, and changes with any value", () => {
    const value = manifest()
    const reordered = JSON.parse(canonicalJson(value))
    assert.equal(manifestHash(reordered), manifestHash(value))
    assert.match(manifestHash(value), /^sha256:[0-9a-f]{64}$/)
    assert.notEqual(manifestHash(manifest((m) => (m.plugin.summary = "Another summary."))), manifestHash(value))
    assert.notEqual(manifestHash(manifest((m) => (m.sources[0].operations.push("demo.messages.delete")))), manifestHash(value))
  })

  test("a complete manifest's hash is pinned, so a change to the fixture is a change to the test", () => {
    assert.equal(manifestHash(manifest()), "sha256:c55b1e320a567108a73ba8f2fb73b96e3d911be5015fed6ccfe2c381ce828444")
  })

  test("hashes a snapshot's params and bindings, so read-time semantics are part of what the person consents to", () => {
    const plain = manifestHash(manifest())
    const withParams = manifestHash(manifest((m) => (m.sources[1].params = { sql: { type: "string", binding: { kind: "authority", capability: "demo.query" } } })))
    const changed = manifestHash(manifest((m) => (m.sources[1].params = { sql: { type: "string", maxLength: 20, binding: { kind: "authority", capability: "demo.query" } } })))
    assert.equal(new Set([plain, withParams, changed]).size, 3)
    const bindingChanged = manifestHash(manifest((m) => (m.sources[1].params = { sql: { type: "string", binding: { kind: "authority", capability: "demo.other" } } })))
    assert.notEqual(bindingChanged, withParams)
  })

  test("hashes scope descriptors, so changing exactness, cardinality or meaning requires consent", () => {
    const base = manifestHash(manifest())
    const descriptor = (change: (scope: any) => void = () => {}) => {
      const value = manifest((m) => {
        m.sources[0].scope = {
          keys: [{ key: "channels", kind: "set", independent: false, dynamic: false, cardinality: { min: 1, max: 4 }, describe: "Channels." }],
          describe: "Which channels.",
        }
        change(m.sources[0].scope)
      })
      assert.deepEqual(problems(value), [])
      return manifestHash(value)
    }
    const exact = descriptor()
    const values = [
      base,
      exact,
      descriptor((scope) => (scope.keys[0].independent = true)),
      descriptor((scope) => (scope.keys[0].dynamic = true)),
      descriptor((scope) => (scope.keys[0].cardinality.max = 5)),
      descriptor((scope) => (scope.keys[0].describe = "Channels to confirm.")),
      descriptor((scope) => (scope.keys[0].default = ["C1"])),
    ]
    assert.equal(new Set(values).size, values.length)
  })

  test("hashes a source's service, so moving one is a change for consent (D11)", () => {
    const bare = manifestHash(manifest((m) => delete m.sources[0].service))
    const gmail = manifestHash(manifest((m) => (m.sources[0].service = { id: "demo.chat", label: "Chat" })))
    const moved = manifestHash(manifest((m) => (m.sources[0].service = { id: "demo.mail", label: "Chat" })))
    const renamed = manifestHash(manifest((m) => (m.sources[0].service = { id: "demo.chat", label: "Conversation" })))
    assert.equal(new Set([bare, gmail, moved, renamed]).size, 4)
  })

  test("hashes a source's identity service, so claiming another one is a change for consent", () => {
    const bare = manifestHash(manifest((m) => delete m.sources[0].service))
    const slack = manifestHash(manifest((m) => (m.sources[0].identityService = "slack")))
    const other = manifestHash(manifest((m) => (m.sources[0].identityService = "google")))
    const product = manifestHash(manifest((m) => (m.sources[0].service = { id: "demo.chat", label: "Chat" })))
    assert.equal(new Set([bare, slack, other, product]).size, 4)
  })
})

describe("readInstalledManifest", () => {
  const write = (name: string, value: unknown): string => {
    const directory = join(scratch, name)
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, "package.json"), typeof value === "string" ? value : JSON.stringify(value))
    return directory
  }

  test("reads capabilities from disk, validates and hashes it", () => {
    const value = manifest()
    const directory = write("demo", { name: "@example/demo", version: "1.0.0", capabilities: value })
    const read = readInstalledManifest(directory)
    assert.equal(read.ok, true, read.ok ? "" : read.problems.join("\n"))
    if (!read.ok) return
    assert.equal(read.value.package, "@example/demo")
    assert.equal(read.value.version, "1.0.0")
    assert.equal(read.value.hash, manifestHash(value))
    assert.equal(read.value.hash, manifestHash(read.value.manifest))
    assert.equal(read.value.manifest.plugin.name, "demo")
  })

  test("refuses a package with a non-finite extension or a __proto__ member without throwing", () => {
    const value = manifest((m) => {
      m["x-demo"] = { ratio: 1 }
    })
    const text = JSON.stringify({ name: "@example/demo", version: "1.0.0", capabilities: value })
    const nonfinite = readInstalledManifest(write("nonfinite", text.replace('"ratio":1', '"ratio":1e999')))
    assert.equal(nonfinite.ok, false)
    assert.match(firstProblem(nonfinite), /capabilities\.x-demo\.ratio: must be a finite number/)
    const plain = manifest((m) => {
      m["x-demo"] = {}
    })
    const protoText = JSON.stringify({ name: "@example/demo", version: "1.0.0", capabilities: plain }).replace('"x-demo":{}', '"x-demo":{"__proto__":{"polluted":true}}')
    const proto = readInstalledManifest(write("proto", protoText))
    assert.equal(proto.ok, false)
    assert.match(firstProblem(proto), /capabilities\.x-demo\.__proto__: must not use the reserved key/)
    assert.equal(({} as Record<string, unknown>)["polluted"], undefined)
  })

  test("refuses another version than the install names, a package with no capabilities, and no package", () => {
    const value = manifest()
    const directory = write("versioned", { name: "@example/demo", version: "1.0.0", capabilities: value })
    assert.match(firstProblem(readInstalledManifest(directory, { version: "9.9.9" })), /is version 1\.0\.0, not the 9\.9\.9/)
    const bare = write("bare", { name: "@example/bare", version: "1.0.0" })
    assert.match(firstProblem(readInstalledManifest(bare)), /declares no manifest/)
    assert.match(firstProblem(readInstalledManifest(join(scratch, "missing"))), /there is no package\.json there/)
    const broken = write("broken", "{ not json")
    assert.match(firstProblem(readInstalledManifest(broken)), /is not JSON/)
    const invalid = write("invalid", { name: "@example/demo", version: "1.0.0", capabilities: manifest((m) => (m.version = 1)) })
    assert.match(firstProblem(readInstalledManifest(invalid)), /@example\/demo 1\.0\.0: capabilities\.version/)
  })

  test("finds a package installed above a directory, as Node would", () => {
    const project = join(scratch, "project")
    const target = join(project, "node_modules", "@example", "demo")
    mkdirSync(target, { recursive: true })
    cpSync(join(scratch, "demo", "package.json"), join(target, "package.json"))
    const deep = join(project, "src", "deep")
    mkdirSync(deep, { recursive: true })
    assert.equal(findInstalledPackage("@example/demo", deep), target)
    assert.equal(findInstalledPackage("@example/none", deep), undefined)
    assert.equal(findInstalledPackage("../escape", deep), undefined)
  })
})

describe("the helpers the app-facing modules use", () => {
  test("findSource, findAction, findMethod and maxBytesOf", () => {
    const value = manifest()
    const checked = checkManifest(value)
    assert.ok(checked.ok)
    if (!checked.ok) return
    assert.equal(findSource(checked.value, "demo.messages")?.kind, "events")
    assert.equal(findSource(checked.value, "demo.none"), undefined)
    assert.equal(findAction(checked.value, "demo.messages.send")?.effects[0], "notify")
    assert.equal(findAction(checked.value, "demo.none"), undefined)
    assert.equal(findMethod(checked.value, "send_message")?.class, "send")
    assert.equal(findMethod(checked.value, "constructor"), undefined)
    assert.equal(maxBytesOf(findSource(checked.value, "demo.messages")!), 262_144)
    assert.equal(maxBytesOf(findSource(checked.value, "demo.channels")!), 65_536)
  })
})

describe("thumbnail URLs (#42)", () => {
  const hosts = ["files.example", "*.cdn.example"]

  test("accepts an https URL on a declared host, including a wildcard subdomain", () => {
    assert.deepEqual(thumbnailUrlProblems("https://files.example/a/b.png", hosts), [])
    assert.deepEqual(thumbnailUrlProblems("https://img.cdn.example/a.png", hosts), [])
    assert.deepEqual(thumbnailUrlProblems(`https://files.example/${"a".repeat(2_000)}`, hosts), [])
  })

  test("refuses a scheme, a query, a fragment, user info, a foreign host and a long URL", () => {
    assert.match(thumbnailUrlProblems("http://files.example/a.png", hosts).join("; "), /https/)
    assert.match(thumbnailUrlProblems("https://files.example/a.png?token=x", hosts).join("; "), /query string/)
    assert.match(thumbnailUrlProblems("https://files.example/a.png#part", hosts).join("; "), /fragment/)
    assert.match(thumbnailUrlProblems("https://user:pass@files.example/a.png", hosts).join("; "), /user info/)
    assert.match(thumbnailUrlProblems("https://evil.example/a.png", hosts).join("; "), /urlHosts/)
    assert.match(thumbnailUrlProblems(`https://files.example/${"a".repeat(2_048)}`, hosts).join("; "), /2048/)
    assert.match(thumbnailUrlProblems(null, hosts).join("; "), /non-empty https URL/)
    // A wildcard matches a subdomain, not the bare domain.
    assert.match(thumbnailUrlProblems("https://cdn.example/a.png", hosts).join("; "), /urlHosts/)
  })
})

describe("link schemes (#202)", () => {
  test("the constants hold the scheme rule, the limit of eight and a sorted frozen forbidden list", () => {
    assert.equal(URL_SCHEMES_MAX, 8)
    assert.equal(URL_SCHEME_PATTERN.source, "^[a-z][a-z0-9+.-]{0,31}$")
    assert.equal(Object.isFrozen(FORBIDDEN_URL_SCHEMES), true)
    assert.deepEqual([...FORBIDDEN_URL_SCHEMES].sort(), [...FORBIDDEN_URL_SCHEMES])
    for (const scheme of ["http", "javascript", "data", "file", "vbscript", "blob", "ws", "wss"]) {
      assert.ok(FORBIDDEN_URL_SCHEMES.includes(scheme), scheme)
    }
  })

  test("urlSchemeProblem accepts a lowercase scheme name and explains each refusal", () => {
    assert.equal(urlSchemeProblem("tg"), null)
    for (const bad of [null, 1, {}, "TG", "tg:", "tg://", "t g", "a".repeat(33)]) {
      assert.notEqual(urlSchemeProblem(bad), null, JSON.stringify(bad))
    }
    assert.match(urlSchemeProblem("https") ?? "", /always allowed/)
    assert.match(urlSchemeProblem("https") ?? "", /not declared/)
    assert.match(urlSchemeProblem("javascript") ?? "", /can never be declared/)
    for (const scheme of FORBIDDEN_URL_SCHEMES) assert.match(urlSchemeProblem(scheme) ?? "", /can never be declared/)
  })

  test("urlSchemeOf reads the scheme with no URL parsing", () => {
    assert.equal(urlSchemeOf("tg://user?id=1"), "tg")
    assert.equal(urlSchemeOf("HTTPS://a.example/x"), "https")
    assert.equal(urlSchemeOf("mailto:a@b.example"), "mailto")
    assert.equal(urlSchemeOf("no-colon"), null)
    assert.equal(urlSchemeOf("1tg://x"), null)
    assert.equal(urlSchemeOf(" tg://x"), null)
    assert.equal(urlSchemeOf(""), null)
  })

  test("eventUrlAllowed keeps the old https rule and only declared safe schemes", () => {
    assert.equal(eventUrlAllowed("https://a.example"), true)
    assert.equal(eventUrlAllowed("https://a.example", ["tg"]), true)
    assert.equal(eventUrlAllowed("https://a.example", ["javascript"]), true)
    assert.equal(eventUrlAllowed("https://a.example/\u0001b"), true)
    assert.equal(eventUrlAllowed("https://a.example/\u007f"), true)
    assert.equal(eventUrlAllowed("tg://user?id=1", ["tg"]), true)
    assert.equal(eventUrlAllowed("tg://user?id=1", []), false)
    assert.equal(eventUrlAllowed("tg://user?id=1"), false)
    assert.equal(eventUrlAllowed("TG://user?id=1", ["tg"]), false)
    assert.equal(eventUrlAllowed("tg:", ["tg"]), false)
    assert.equal(eventUrlAllowed("tg://a b", ["tg"]), false)
    assert.equal(eventUrlAllowed("https://a.example/x\ty"), false)
    assert.equal(eventUrlAllowed("https://a.example/x\ny"), false)
    for (const hidden of ["tg://x\u202ey", "tg://x\u200by", "tg://x\u0085y", "tg://x\u00e9y", "tg://x\u0000y"]) {
      assert.equal(eventUrlAllowed(hidden, ["tg"]), false, JSON.stringify(hidden))
    }
    const long = `https://a.example/${"x".repeat(2049 - "https://a.example/".length)}`
    assert.equal(long.length, 2049)
    assert.equal(eventUrlAllowed(long), false)
    const longTg = `tg://${"x".repeat(2049 - "tg://".length)}`
    assert.equal(longTg.length, 2049)
    assert.equal(eventUrlAllowed(longTg, ["tg"]), false)
    assert.equal(eventUrlAllowed("javascript:alert(1)", ["javascript"]), false)
    assert.equal(eventUrlAllowed("http://a.example", ["http"]), false)
    assert.equal(eventUrlAllowed("t:x", "tg" as never), false)
    assert.equal(eventUrlAllowed("tg://x", null as never), false)
    assert.equal(eventUrlAllowed("tgx://a", ["tg"]), false)
    // A tg link with javascript in its payload is still a tg link.
    assert.equal(eventUrlAllowed("tg:javascript:alert(1)", ["tg"]), true)
    assert.equal(eventUrlAllowed("web+x:a", ["web+x"]), true)
    assert.equal(eventUrlAllowed("webxx:a", ["web+x"]), false)
    assert.equal(eventUrlAllowed("tg://x", [1 as never, "tg"]), true)
    for (const bad of [undefined, null, 1, {}, ["tg://x"]]) assert.equal(eventUrlAllowed(bad, ["tg"]), false)
  })
})

describe("a probe owner's organizations (#44 item 2)", () => {
  const owner = {
    id: "mailto:ana@example.com",
    label: "Ana",
    orgs: [
      { id: "domain:example.com", label: "example.com" },
      { id: "slack-team:T0123", label: "Example" },
    ],
  }

  test("accepts an owner with at most five scheme-qualified organizations, and verified: false", () => {
    assert.deepEqual(ownerProblems(owner), [])
    assert.deepEqual(ownerProblems({ ...owner, verified: false }), [])
    assert.deepEqual(ownerOrgProblems(undefined), [])
    assert.deepEqual(ownerOrgProblems([]), [])
  })

  test("refuses more than five, an unqualified or repeated id, a stray field and verified: true", () => {
    const many = { id: "mailto:a@example.com", label: "A", orgs: Array.from({ length: 6 }, (_, index) => ({ id: `domain:e${index}.example`, label: `E${index}` })) }
    assert.match(ownerProblems(many).join("; "), /at most 5/)
    assert.match(ownerProblems({ ...owner, orgs: [{ id: "example.com", label: "Example" }] }).join("; "), /scheme-qualified/)
    assert.match(ownerProblems({ ...owner, orgs: [owner.orgs[0], owner.orgs[0]] }).join("; "), /repeats an organization/)
    assert.match(ownerProblems({ ...owner, orgs: [{ id: "domain:example.com", label: "Example", extra: true }] }).join("; "), /does not define/)
    assert.match(ownerProblems({ ...owner, verified: true }).join("; "), /verified must be false/)
    assert.match(ownerProblems({ id: "ana", label: "Ana" }).join("; "), /scheme-qualified/)
  })
})

describe("capabilities.errors", () => {
  const skills = { SKILLS_INVALID: { surface: "status", meaning: "a bundled skills/<id>/SKILL.md is missing or has invalid frontmatter; the plugin still starts" } }

  test("is optional, and a plugin that declares none is unchanged", () => {
    assert.deepEqual(problems(manifest()), [])
    assert.deepEqual(problems(manifest((m) => (m.errors = {}))), [])
  })

  test("accepts a plugin's own code with its surface and meaning", () => {
    const checked = checkManifest(manifest((m) => (m.errors = skills)))
    assert.ok(checked.ok)
    assert.deepEqual(checked.value.errors, skills)
  })

  test("refuses a surface, a meaning or a key the table does not define", () => {
    has(manifest((m) => (m.errors = { SKILLS_INVALID: { surface: "tool", meaning: "x" } })), "capabilities.errors.SKILLS_INVALID.surface")
    has(manifest((m) => (m.errors = { SKILLS_INVALID: { meaning: "x" } })), "capabilities.errors.SKILLS_INVALID.surface")
    has(manifest((m) => (m.errors = { SKILLS_INVALID: { surface: "status" } })), "capabilities.errors.SKILLS_INVALID.meaning")
    has(manifest((m) => (m.errors = { SKILLS_INVALID: { surface: "status", meaning: "" } })), "capabilities.errors.SKILLS_INVALID.meaning")
    has(manifest((m) => (m.errors = { SKILLS_INVALID: { surface: "status", meaning: "two\nlines" } })), "one line of plain text")
    has(manifest((m) => (m.errors = { SKILLS_INVALID: { surface: "status", meaning: "x".repeat(201) } })), "capabilities.errors.SKILLS_INVALID.meaning")
    has(manifest((m) => (m.errors = { SKILLS_INVALID: { surface: "status", meaning: "x", next: "y" } })), "capabilities.errors.SKILLS_INVALID.next")
    has(manifest((m) => (m.errors = [])), "capabilities.errors")
  })

  test("refuses a code that is not upper case, or that the contract's table holds already", () => {
    has(manifest((m) => (m.errors = { skills_invalid: skills.SKILLS_INVALID })), "capabilities.errors.skills_invalid")
    has(manifest((m) => (m.errors = { "SKILLS-INVALID": skills.SKILLS_INVALID })), "capabilities.errors.SKILLS-INVALID")
    has(manifest((m) => (m.errors = { [`A${"B".repeat(40)}`]: skills.SKILLS_INVALID })), "at most 40 characters")
    has(manifest((m) => (m.errors = { UNAVAILABLE: skills.SKILLS_INVALID })), "is in the contract's error table already")
  })

  test("is part of the hash, and the published JSON Schema accepts it", () => {
    assert.notEqual(manifestHash(manifest()), manifestHash(manifest((m) => (m.errors = skills))))
    const schema = MANIFEST_SCHEMA.jsonSchema()
    assert.ok((schema["properties"] as Record<string, unknown>)["errors"])
    assert.equal(z.fromJSONSchema(schema as never).safeParse(manifest((m) => (m.errors = skills))).success, true)
  })
})

describe("capabilities.egress (#148)", () => {
  /**
   * A manifest whose egress block carries `value` in one list and a valid host in the other, so a case can be run
   * against `hosts` and `authorization` alike: both fields take the same entries.
   */
  const egressWith = (field: "hosts" | "authorization", value: unknown): any =>
    manifest((m) =>
      (m.egress = field === "hosts" ? { hosts: [value], authorization: ["accounts.example.com"] } : { hosts: ["api.example.com"], authorization: [value] }),
    )

  test("is optional: absent, a plugin declares no hosts and still conforms", () => {
    assert.deepEqual(problems(manifest()), [])
    const checked = checkManifest(manifest())
    assert.equal(checked.ok, true)
    if (checked.ok) assert.equal(checked.value.egress, undefined)
  })

  test("accepts endpoint hosts and the authorisation server, including a wildcard and an empty authorisation list", () => {
    const label63 = "a".repeat(63)
    const value = manifest((m) => {
      m.egress = {
        hosts: ["api.example.com", "*.uploads.example.com", `${label63}.example.com`],
        authorization: ["accounts.example.com", "oauth2.example.com"],
      }
    })
    const checked = checkManifest(value)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (checked.ok) {
      assert.deepEqual(checked.value.egress, {
        hosts: ["api.example.com", "*.uploads.example.com", `${label63}.example.com`],
        authorization: ["accounts.example.com", "oauth2.example.com"],
      })
    }
    assert.deepEqual(problems(manifest((m) => (m.egress = { hosts: ["api.example.com"], authorization: [] }))), [])
  })

  test("refuses a host with a scheme, a path, a port, a capital or a wildcard outside a leading label", () => {
    const malformed = [
      "https://api.example.com",
      "https://accounts.example.com/o/oauth2/token",
      "api.example.com/path",
      "api.example.com:443",
      "API.example.com",
      "*.*.example.com",
      "api.*.com",
      "*",
      "api.example.com.",
      "api_example.com",
      "",
      `${"a".repeat(64)}.example.com`,
      "1.2.3.4",
      "192.168.0.1",
      `${"a.".repeat(126)}example.com`,
      "localhost",
    ]
    // The two fields take the same entries, so every malformed case is refused in both. A plugin is most likely to get
    // `authorization` wrong, by pasting the discovered token URL rather than its host.
    for (const field of ["hosts", "authorization"] as const) {
      for (const host of malformed) {
        has(egressWith(field, host), `capabilities.egress.${field}[0]`)
      }
    }
    assert.deepEqual(problems(manifest((m) => (m.egress = { hosts: ["api.example.com"], authorization: ["accounts.example.com"] }))), [])
  })

  test("accepts a name of at most 253 characters, and refuses one longer", () => {
    const label = "a".repeat(60)
    const host253 = [label, label, label, label, "example"].join(".")
    assert.ok(host253.length <= 253, `${host253.length}`)
    const tooLong = [label, label, label, label, label, "example"].join(".")
    assert.ok(tooLong.length > 253, `${tooLong.length}`)
    for (const field of ["hosts", "authorization"] as const) {
      assert.deepEqual(problems(egressWith(field, host253)), [])
      has(egressWith(field, tooLong), `capabilities.egress.${field}[0]`)
    }
  })

  test("refuses a missing or empty list, a repeated host and a stray key", () => {
    has(manifest((m) => (m.egress = {})), "capabilities.egress.hosts")
    has(manifest((m) => (m.egress = { hosts: [], authorization: [] })), "capabilities.egress.hosts")
    has(manifest((m) => (m.egress = { hosts: ["api.example.com"] })), "capabilities.egress.authorization")
    has(manifest((m) => (m.egress = { hosts: ["api.example.com", "api.example.com"], authorization: [] })), "must not repeat a host")
    has(manifest((m) => (m.egress = { hosts: ["api.example.com"], authorization: ["accounts.example.com", "accounts.example.com"] })), "must not repeat a host")
    has(manifest((m) => (m.egress = { hosts: ["api.example.com"], authorization: [], extra: true })), "capabilities.egress.extra")
    has(manifest((m) => (m.egress = "api.example.com")), "capabilities.egress")
    has(manifest((m) => (m.egress = { hosts: "api.example.com", authorization: [] })), "capabilities.egress.hosts")
    has(manifest((m) => (m.egress = { hosts: ["api.example.com"], authorization: "accounts.example.com" })), "capabilities.egress.authorization")
  })

  test("refuses an IPv4 address, and still accepts numeric labels before a name label", () => {
    for (const field of ["hosts", "authorization"] as const) {
      for (const entry of ["1.2.3.4", "192.168.0.1", "10.0.0.255", "*.1.2.3.4"]) {
        has(egressWith(field, entry), `capabilities.egress.${field}[0]`)
      }
      assert.deepEqual(problems(egressWith(field, "host.203.0.113.4.example")), [])
    }
  })

  test("is part of the hash, so a changed host list is a change for consent", () => {
    const absent = manifestHash(manifest())
    const api = manifestHash(manifest((m) => (m.egress = { hosts: ["api.example.com"], authorization: [] })))
    const auth = manifestHash(manifest((m) => (m.egress = { hosts: ["api.example.com"], authorization: ["accounts.example.com"] })))
    const added = manifestHash(manifest((m) => (m.egress = { hosts: ["api.example.com", "uploads.example.com"], authorization: [] })))
    assert.equal(new Set([absent, api, auth, added]).size, 4)
  })

  test("the published JSON Schema carries the field and refuses a stray or malformed entry in either list", () => {
    const schema = MANIFEST_SCHEMA.jsonSchema()
    const properties = schema["properties"] as Record<string, unknown>
    assert.ok(properties["egress"])
    const published = z.fromJSONSchema(schema as never)
    const accepts = (value: any): boolean => published.safeParse(value).success
    assert.equal(accepts(manifest((m) => (m.egress = { hosts: ["api.example.com"], authorization: ["accounts.example.com"] }))), true)
    assert.equal(accepts(manifest((m) => (m.egress = { hosts: ["api.example.com"], authorization: [] }))), true)
    for (const field of ["hosts", "authorization"] as const) {
      assert.equal(accepts(egressWith(field, "https://accounts.example.com/o/oauth2/token")), false)
      assert.equal(accepts(egressWith(field, "1.2.3.4")), false)
      assert.equal(accepts(egressWith(field, `${"a".repeat(64)}.example.com`)), false)
    }
    assert.equal(accepts(manifest((m) => (m.egress = { hosts: ["api.example.com"], authorization: [], extra: true }))), false)
  })
})

describe("capabilities.toolList (#142)", () => {
  test("is optional: absent, a host keeps today's behaviour and may list again on any event", () => {
    assert.deepEqual(problems(manifest()), [])
    const checked = checkManifest(manifest())
    assert.equal(checked.ok, true)
    if (checked.ok) assert.equal(checked.value.toolList, undefined)
  })

  test("accepts a stable list, and the closed list of events that change a list", () => {
    const stable = checkManifest(manifest((m) => (m.toolList = { stable: true })))
    assert.equal(stable.ok, true, stable.ok ? "" : stable.problems.join("\n"))
    if (stable.ok) assert.deepEqual(stable.value.toolList, { stable: true })
    const changing = checkManifest(manifest((m) => (m.toolList = { changesOn: ["sign_in", "sign_out", "account_change", "credential_refresh"] })))
    assert.equal(changing.ok, true, changing.ok ? "" : changing.problems.join("\n"))
    if (changing.ok) assert.deepEqual(changing.value.toolList, { changesOn: ["sign_in", "sign_out", "account_change", "credential_refresh"] })
    assert.deepEqual(problems(manifest((m) => (m.toolList = { changesOn: ["credential_refresh"] }))), [])
  })

  test("refuses a declaration that says neither or both, and an event outside the closed list", () => {
    has(manifest((m) => (m.toolList = {})), "capabilities.toolList: must declare stable: true, or changesOn with at least one event")
    has(manifest((m) => (m.toolList = { stable: false })), "capabilities.toolList.stable")
    has(manifest((m) => (m.toolList = { stable: true, changesOn: ["sign_in"] })), "a stable tool list names no event")
    has(manifest((m) => (m.toolList = { changesOn: [] })), "capabilities.toolList.changesOn")
    has(manifest((m) => (m.toolList = { changesOn: ["sign_in", "sign_in"] })), "must not repeat an event")
    has(manifest((m) => (m.toolList = { changesOn: ["sign_in", "sign_off"] })), "capabilities.toolList.changesOn[1]")
    has(manifest((m) => (m.toolList = { changesOn: "sign_in" })), "capabilities.toolList.changesOn")
    has(manifest((m) => (m.toolList = { stable: "yes" })), "capabilities.toolList.stable")
    has(manifest((m) => (m.toolList = { changesOn: ["sign_in"], extra: true })), "capabilities.toolList.extra")
    has(manifest((m) => (m.toolList = [])), "capabilities.toolList")
  })

  test("is part of the hash, so a change from stable to changing is a change for consent", () => {
    const absent = manifestHash(manifest())
    const stable = manifestHash(manifest((m) => (m.toolList = { stable: true })))
    const changing = manifestHash(manifest((m) => (m.toolList = { changesOn: ["sign_in"] })))
    assert.equal(new Set([absent, stable, changing]).size, 3)
  })

  test("the published JSON Schema carries the field and refuses a stray key", () => {
    const schema = MANIFEST_SCHEMA.jsonSchema()
    const properties = schema["properties"] as Record<string, unknown>
    assert.ok(properties["toolList"])
    const published = z.fromJSONSchema(schema as never)
    assert.equal(published.safeParse(manifest((m) => (m.toolList = { stable: true }))).success, true)
    assert.equal(published.safeParse(manifest((m) => (m.toolList = { changesOn: ["sign_in"] }))).success, true)
    assert.equal(published.safeParse(manifest((m) => (m.toolList = { changesOn: ["sign_in"], extra: true }))).success, false)
  })
})

describe("MANIFEST_SCHEMA", () => {
  test("is named capabilities and generates a JSON Schema with every top-level key", () => {
    assert.equal(MANIFEST_SCHEMA.name, "capabilities")
    const schema = MANIFEST_SCHEMA.jsonSchema()
    assert.equal(schema["type"], "object")
    const properties = schema["properties"] as Record<string, unknown>
    for (const key of ["version", "plugin", "accounts", "options", "methods", "toolList", "sources", "actions", "events"]) assert.ok(properties[key], key)
  })

  test("publishes only the manifest's keys and x-<app>, and the JSON Schema itself refuses a stray key", () => {
    const schema = MANIFEST_SCHEMA.jsonSchema()
    assert.equal(schema["additionalProperties"], false)
    assert.deepEqual(schema["patternProperties"], { "^x-[a-z][a-z0-9-]*$": {} })
    const published = z.fromJSONSchema(schema as never)
    assert.equal(published.safeParse(manifest()).success, true)
    assert.equal(published.safeParse(manifest((m) => (m["x-demo"] = { placement: "sidebar" }))).success, true)
    assert.equal(published.safeParse(manifest((m) => (m["stray"] = true))).success, false)
  })

  test("parse throws one error listing every problem", () => {
    assert.throws(() => MANIFEST_SCHEMA.parse(manifest((m) => (m.methods = {}))), /capabilities\.methods/)
  })
})

describe("the installed fixture", () => {
  test("a real manifest hash is what a grant stores", () => {
    const value = installed(manifest())
    assert.equal(value.hash, manifestHash(value.manifest))
  })
})
