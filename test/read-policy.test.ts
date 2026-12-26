import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, test } from "node:test"
import { canonicalJson, checkManifest, consentHash as manifestConsentHash, manifestHash } from "../src/manifest.ts"
import type { Grant } from "../src/access.ts"
import { evaluate, type PermissionRule } from "../src/access.ts"
import {
  beginReadPolicy,
  canonicalSelectionJson,
  checkAuthorityEvidence,
  checkCursorRecord,
  compileReadPolicySource,
  createCursorRecord,
  cursorBindingHash,
  cursorBindingOf,
  resolveReadPolicyParams,
  resolveSelection,
  selectionDigest,
  sourceIsPersonal,
  sourcePolicyProblems,
  verifyCachedRead,
  verifyCursorCommit,
  verifyDirectIngest,
  verifyReadAt,
  type ReadAuthorityBinding,
  type ReadAuthorityHost,
  type ReadAuthorityQuery,
  type ReadAuthorityResult,
  type ReadCursorBinding,
  type ReadCursorRecord,
  type DirectIngestRequest,
  type ReadPolicyPlan,
  type ReadPolicyManifestSource,
  type ReadPolicyScope,
  type ReadPolicySelection,
  type ReadPolicySource,
} from "../src/read-policy.ts"
import { read, type ReadHost, type ReadRequest } from "../src/read.ts"
import { isBrokerRequest, sourceReader, type BrokerAnswer, type BrokerRequest } from "../src/catalog/broker.ts"
import { installed, manifest } from "./support/manifest.ts"

const NOW = new Date("2026-12-22T10:00:00Z")
const H_A = `sha256:${"a".repeat(64)}`
const H_B = `sha256:${"b".repeat(64)}`
const H_C = `sha256:${"c".repeat(64)}`

const baseSource: ReadPolicySource = {
  id: "acme.audit",
  kind: "snapshot",
  method: "list_audit",
  private: false,
  category: "work",
  operations: ["audit.list"],
  cost: { class: "free" },
  output: "list",
}

const channelsScope: ReadPolicyScope = {
  describe: "Channels and labels.",
  keys: [
    { key: "channels", kind: "set", independent: true, dynamic: false, cardinality: { min: 1, max: 4 }, describe: "Channels." },
    { key: "labels", kind: "set", independent: false, dynamic: false, describe: "Labels exact." },
  ],
}

const filesScope: ReadPolicyScope = {
  describe: "Folders, file, query and order.",
  keys: [
    { key: "folders", kind: "set", independent: true, dynamic: true, describe: "Dynamic folders." },
    { key: "file", kind: "scalar", describe: "Exact file id." },
    { key: "query", kind: "opaque", describe: "Exact query." },
    { key: "order", kind: "opaque", describe: "Order-sensitive opaque list." },
  ],
}

const channelsSource: ReadPolicySource = {
  ...baseSource,
  id: "acme.messages",
  kind: "events",
  method: "events_list",
  input: { source: "messages" },
  private: true,
  category: "chat",
  operations: ["messages.list", "messages.get"],
  scope: channelsScope,
}

const filesSource: ReadPolicySource = {
  ...baseSource,
  id: "acme.files",
  method: "list_files",
  private: true,
  category: "file",
  operations: ["files.list"],
  scope: filesScope,
  params: {
    folder: { schema: { type: "array", items: { type: "string" } }, binding: { kind: "scope", key: "folders" } },
    fileId: { schema: { type: "string" }, binding: { kind: "scope", key: "file" } },
    sql: { schema: { type: "string" }, binding: { kind: "scope", key: "query" } },
    search: { schema: { type: "string" }, binding: { kind: "authority", capability: "query:read" } },
    since: { schema: { type: "string" }, relative: true, binding: { kind: "trusted" } },
    me: { schema: { type: "string" }, me: true, binding: { kind: "trusted" } },
  },
}

const selectorSource: ReadPolicySource = {
  ...baseSource,
  id: "acme.selector",
  method: "list_selector",
  input: { source: "audit" },
  params: {
    query: { schema: { type: "string" }, required: true, binding: { kind: "authority", capability: "query:read" } },
    limit: { schema: { type: "integer", minimum: 1 }, default: 25, binding: { kind: "authority", capability: "limit:read" } },
  },
}

const filesGrant: ReadPolicySelection = {
  kind: "restricted",
  values: { folders: ["F1", "F2"], file: "f-001", query: "SELECT 1", order: ["b", "a"] },
}

const context = { now: NOW, timeZone: "UTC", me: "mailto:ana@example.org" }

function evidence(overrides: Record<string, unknown> = {}): ReadAuthorityBinding {
  return {
    principal: "prn_1",
    consumer: "reader.one",
    tenant: "tenant-a",
    destination: { id: "personal-1", kind: "personal" as const, authorized: true },
    bindingId: "bnd_1",
    plugin: "acme",
    package: "@example/acme",
    version: "1.0.0",
    source: "acme.audit",
    account: "work",
    credentialId: "cred_1",
    identity: { issuer: "https://id.example/tenant-a", subject: "quill:Ab:C" },
    manifestHash: H_A,
    consentHash: H_B,
    packageHash: H_C,
    grantId: "grn_1",
    grantRevision: 3,
    selection: { kind: "whole" },
    expiresAt: "2026-12-22T11:00:00Z",
    feedParameters: { feed: "jobs" },
    authorities: ["query:read"],
    ...overrides,
  } as ReadAuthorityBinding
}

function authorityHost(
  results: readonly ReadAuthorityResult[] | ((query: ReadAuthorityQuery, index: number) => ReadAuthorityResult | Promise<ReadAuthorityResult>),
  now: Date | (() => Date) = NOW,
): { readonly host: ReadAuthorityHost; readonly queries: ReadAuthorityQuery[] } {
  const queries: ReadAuthorityQuery[] = []
  let index = 0
  const host: ReadAuthorityHost = {
    ...(typeof now === "function" ? { now } : {}),
    async resolve(query) {
      queries.push(query)
      const result = typeof results === "function" ? await results(query, index) : results[Math.min(index, results.length - 1)]
      index += 1
      if (result === undefined) throw new Error("the test authority has no result")
      return result
    },
  }
  if (typeof now !== "function") {
    const fixed = now
    ;(host as { now?: () => Date }).now = () => fixed
  }
  return { host, queries }
}

const okEvidence = (value: ReadAuthorityBinding = evidence()): ReadAuthorityResult => ({ ok: true, evidence: value })
const policyRequest = (host: ReadAuthorityHost, extra: Record<string, unknown> = {}) => ({
  source: baseSource,
  authority: host,
  plugin: "acme",
  package: "@example/acme",
  version: "1.0.0",
  manifestHash: H_A,
  consentHash: H_B,
  consumer: "reader.one",
  account: "work",
  grantId: "grn_1",
  context,
  ...extra,
})

describe("read policy source declaration", () => {
  test("requires explicit classification, category, operations and cost; old missing privacy stays personal", () => {
    assert.deepEqual(sourcePolicyProblems(baseSource), [])
    for (const field of ["private", "category", "operations", "cost"] as const) {
      const broken: Record<string, unknown> = { ...baseSource }
      delete broken[field]
      const problems = sourcePolicyProblems(broken)
      assert.ok(problems.some((problem) => problem.includes(field)), `${field}: ${problems.join("; ")}`)
    }
    assert.equal(sourceIsPersonal({ private: true }), true)
    assert.equal(sourceIsPersonal({}), true)
    assert.equal(sourceIsPersonal({ private: "no" }), true)
    assert.equal(sourceIsPersonal({ private: false }), false)
  })

  test("compiles manifest-declared scope descriptors and keeps bare scope keys exact, never independent", () => {
    const checked = checkManifest(
      manifest((value) => {
        value.sources[0].scope = { keys: ["channels"], describe: "Which channels.", suggest: { method: "list_channels" } }
        value.sources[1].scope = {
          keys: [
            { key: "folders", kind: "set", independent: true, dynamic: false, cardinality: { min: 1, max: 4 }, describe: "Folders to read." },
            { key: "labels", kind: "set", describe: "Labels exact." },
          ],
          describe: "Folders and labels.",
        }
      }),
    )
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    const source = checked.value.sources.find((entry) => entry.id === "demo.messages")!
    const compiled = compileReadPolicySource(source)
    assert.equal(compiled.ok, true, compiled.ok ? "" : compiled.failure.message)
    if (!compiled.ok) return
    assert.equal(compiled.value.scope?.keys[0]?.kind, "set")
    assert.equal(compiled.value.scope?.keys[0]?.independent, false)
    assert.equal(compiled.value.scope?.keys[0]?.dynamic, false)
    assert.equal(compiled.value.private, true)
    assert.equal(compiled.value.category, "chat")
    const restrictedGrant: ReadPolicySelection = { kind: "restricted", values: { channels: ["C1", "C2"] } }
    const wider = resolveSelection(compiled.value.scope, restrictedGrant, { kind: "restricted", values: { channels: ["C1"] } })
    assert.equal(wider.ok ? "ok" : wider.failure.code, "PERMISSION_DENIED")
    const metadataWidened = compileReadPolicySource(source, {
      scope: { describe: "Which channels.", keys: [{ key: "channels", kind: "set", independent: true, describe: "Channels." }] },
    })
    assert.equal(metadataWidened.ok ? "ok" : metadataWidened.failure.code, "SCHEMA_VIOLATION")
    assert.match(metadataWidened.ok ? "" : metadataWidened.failure.message, /cannot add or change/)

    const descriptorSource = checked.value.sources.find((entry) => entry.id === "demo.channels")!
    const declared = compileReadPolicySource(descriptorSource)
    assert.equal(declared.ok, true, declared.ok ? "" : declared.failure.message)
    if (!declared.ok) return
    assert.equal(declared.value.scope?.keys[0]?.independent, true)
    assert.deepEqual(declared.value.scope?.keys[0]?.cardinality, { min: 1, max: 4 })
    const folderGrant: ReadPolicySelection = { kind: "restricted", values: { folders: ["F1", "F2"], labels: ["L1"] } }
    const subset = resolveSelection(declared.value.scope, folderGrant, { kind: "restricted", values: { folders: ["F1"], labels: ["L1"] } })
    assert.equal(subset.ok, true, subset.ok ? "" : subset.failure.message)
    const exactRestatement = compileReadPolicySource(descriptorSource, { scope: declared.value.scope! })
    assert.equal(exactRestatement.ok, true, exactRestatement.ok ? "" : exactRestatement.failure.message)
  })

  test("refuses metadata that adds or changes semantics and manifest sources with missing bindings", () => {
    const checked = checkManifest(
      manifest((value) => {
        value.sources[0].scope = { keys: ["channels"], describe: "Which channels.", suggest: { method: "list_channels" } }
        value.sources[1].params = {
          sql: { type: "string", binding: { kind: "authority", capability: "query:read" } },
          since: { type: "string", relative: true },
        }
      }),
    )
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    const events = checked.value.sources.find((entry) => entry.id === "demo.messages")!
    const snapshot = checked.value.sources.find((entry) => entry.id === "demo.channels")!
    const added = compileReadPolicySource(events, { scope: channelsScope })
    assert.equal(added.ok ? "ok" : added.failure.code, "SCHEMA_VIOLATION")
    const changed = compileReadPolicySource(events, {
      scope: { describe: "Another description.", keys: [{ key: "channels", kind: "set", describe: "Channels." }] },
    })
    assert.equal(changed.ok ? "ok" : changed.failure.code, "SCHEMA_VIOLATION")
    const bound = compileReadPolicySource(snapshot)
    assert.equal(bound.ok, true, bound.ok ? "" : bound.failure.message)
    if (!bound.ok) return
    assert.deepEqual(bound.value.params?.sql?.binding, { kind: "authority", capability: "query:read" })
    assert.deepEqual(bound.value.params?.since?.binding, { kind: "trusted" })
    const exactBinding = compileReadPolicySource(snapshot, { paramBindings: { sql: { kind: "authority", capability: "query:read" } } })
    assert.equal(exactBinding.ok, true, exactBinding.ok ? "" : exactBinding.failure.message)
    const changedBinding = compileReadPolicySource(snapshot, { paramBindings: { sql: { kind: "authority", capability: "query:other" } } })
    assert.equal(changedBinding.ok ? "ok" : changedBinding.failure.code, "SCHEMA_VIOLATION")
    const unboundSource = {
      ...snapshot,
      params: { sql: { type: "string" } },
    } as unknown as ReadPolicyManifestSource
    const unbound = compileReadPolicySource(unboundSource)
    assert.equal(unbound.ok ? "ok" : unbound.failure.code, "SCHEMA_VIOLATION")
    assert.match(unbound.ok ? "" : unbound.failure.message, /binding/)
    const metadataSupplied = compileReadPolicySource(unboundSource, {
      paramBindings: { sql: { kind: "authority", capability: "query:read" } },
    })
    assert.equal(metadataSupplied.ok ? "ok" : metadataSupplied.failure.code, "SCHEMA_VIOLATION")
    assert.match(metadataSupplied.ok ? "" : metadataSupplied.failure.message, /needs a declared binding/)
  })

  test("metadata cannot add or change declarations and ambiguous bindings fail closed", () => {
    const checked = checkManifest(
      manifest((value) => {
        value.sources[0].scope = { keys: ["channels"], describe: "Which channels.", suggest: { method: "list_channels" } }
        value.sources[1].params = {
          sql: { type: "string", binding: { kind: "authority", capability: "query:read" } },
          since: { type: "string", relative: true },
        }
      }),
    )
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    const events = checked.value.sources.find((entry) => entry.id === "demo.messages")!
    const snapshot = checked.value.sources.find((entry) => entry.id === "demo.channels")!
    const compiledEvents = compileReadPolicySource(events)
    assert.equal(compiledEvents.ok, true, compiledEvents.ok ? "" : compiledEvents.failure.message)
    if (!compiledEvents.ok) return
    const noSuggestCheck = checkManifest(
      manifest((value) => {
        value.sources[0].scope = { keys: ["channels"], describe: "Which channels." }
      }),
    )
    assert.equal(noSuggestCheck.ok, true, noSuggestCheck.ok ? "" : noSuggestCheck.problems.join("\n"))
    if (!noSuggestCheck.ok) return
    const noSuggest = noSuggestCheck.value.sources.find((entry) => entry.id === "demo.messages")!
    const addedSuggest = compileReadPolicySource(noSuggest, {
      scope: { describe: "Which channels.", keys: [{ key: "channels", kind: "set", independent: false, dynamic: false, describe: "Which channels." }], suggest: { method: "list_channels" } },
    })
    assert.equal(addedSuggest.ok ? "ok" : addedSuggest.failure.code, "SCHEMA_VIOLATION")
    const changedSuggest = compileReadPolicySource(events, {
      scope: { ...compiledEvents.value.scope!, suggest: { method: "other_read" } },
    })
    assert.equal(changedSuggest.ok ? "ok" : changedSuggest.failure.code, "SCHEMA_VIOLATION")
    const exactScope = compileReadPolicySource(events, { scope: compiledEvents.value.scope })
    assert.equal(exactScope.ok, true, exactScope.ok ? "" : exactScope.failure.message)

    const descriptorSource = {
      ...events,
      scope: { describe: "Which channels.", keys: [{ key: "channels", kind: "set", independent: false, dynamic: false, describe: "Channels." }] },
    } as unknown as ReadPolicyManifestSource
    const widenedDescriptor = compileReadPolicySource(descriptorSource, {
      scope: { describe: "Which channels.", keys: [{ key: "channels", kind: "set", independent: true, describe: "Channels." }] },
    })
    assert.equal(widenedDescriptor.ok ? "ok" : widenedDescriptor.failure.code, "SCHEMA_VIOLATION")
    assert.match(widenedDescriptor.ok ? "" : widenedDescriptor.failure.message, /cannot add or change/)

    const inheritedBindings = Object.create({ sql: { kind: "authority", capability: "query:read" } }) as Record<string, unknown>
    const inherited = compileReadPolicySource(snapshot, { paramBindings: inheritedBindings } as never)
    assert.equal(inherited.ok ? "ok" : inherited.failure.code, "SCHEMA_VIOLATION")
    assert.match(inherited.ok ? "" : inherited.failure.message, /paramBindings must be an object/)
    const extraBindingField = compileReadPolicySource(snapshot, {
      paramBindings: { sql: { kind: "authority", capability: "query:read", key: "channels" } },
    } as never)
    assert.equal(extraBindingField.ok ? "ok" : extraBindingField.failure.code, "SCHEMA_VIOLATION")
    const conflictingSource = {
      ...snapshot,
      params: { since: { type: "string", relative: true, binding: { kind: "authority", capability: "query:read" } } },
    } as unknown as ReadPolicyManifestSource
    const conflictingBinding = compileReadPolicySource(conflictingSource)
    assert.equal(conflictingBinding.ok ? "ok" : conflictingBinding.failure.code, "SCHEMA_VIOLATION")
    assert.match(conflictingBinding.ok ? "" : conflictingBinding.failure.message, /relative\/me annotation/)
    const extraManifestBindingField = {
      ...snapshot,
      params: { sql: { type: "string", binding: { kind: "authority", capability: "query:read", key: "channels" } } },
    } as unknown as ReadPolicyManifestSource
    const strictBinding = compileReadPolicySource(extraManifestBindingField)
    assert.equal(strictBinding.ok ? "ok" : strictBinding.failure.code, "SCHEMA_VIOLATION")
    assert.match(strictBinding.ok ? "" : strictBinding.failure.message, /binding field/)
    const unknownMetadata = compileReadPolicySource(events, { extra: true } as never)
    assert.equal(unknownMetadata.ok ? "ok" : unknownMetadata.failure.code, "SCHEMA_VIOLATION")
    assert.match(unknownMetadata.ok ? "" : unknownMetadata.failure.message, /metadata\.extra/)
    const malformedBindings = compileReadPolicySource(events, { paramBindings: [] } as never)
    assert.equal(malformedBindings.ok ? "ok" : malformedBindings.failure.code, "SCHEMA_VIOLATION")
  })

  test("descriptor defaults must satisfy runtime cardinality and non-empty rules", () => {
    const withScope = (scope: ReadPolicyScope): ReadPolicySource => ({ ...baseSource, scope })
    const invalid: [ReadPolicyScope, RegExp][] = [
      [{ describe: "Channels.", keys: [{ key: "channels", kind: "set", cardinality: { min: 2, max: 4 }, default: ["C1"], describe: "Channels." }] }, /under the declared minimum/],
      [{ describe: "Channels.", keys: [{ key: "channels", kind: "set", cardinality: { min: 1, max: 1 }, default: ["C1", "C2"], describe: "Channels." }] }, /over the declared maximum/],
      [{ describe: "File.", keys: [{ key: "file", kind: "scalar", default: "", describe: "File." }] }, /empty/],
      [{ describe: "Query.", keys: [{ key: "query", kind: "opaque", default: [], describe: "Query." }] }, /must not be empty/],
      [{ describe: "Query.", keys: [{ key: "query", kind: "opaque", default: { q: "" }, describe: "Query." }] }, /must not be empty/],
      [{ describe: "Order.", keys: [{ key: "order", kind: "opaque", cardinality: { min: 2 }, default: ["a"], describe: "Order." }] }, /under the declared minimum/],
    ]
    for (const [scope, expected] of invalid) {
      const problems = sourcePolicyProblems(withScope(scope))
      assert.ok(problems.some((problem) => expected.test(problem)), `${expected}: ${problems.join("; ")}`)
    }
    assert.deepEqual(
      sourcePolicyProblems(withScope({
        describe: "Valid defaults.",
        keys: [
          { key: "channels", kind: "set", cardinality: { min: 1, max: 2 }, default: ["C1"], describe: "Channels." },
          { key: "file", kind: "scalar", default: "f1", describe: "File." },
          { key: "query", kind: "opaque", cardinality: { min: 1, max: 2 }, default: ["x"], describe: "Query." },
        ],
      })),
      [],
    )
  })

  test("scalar string limits, scalar cardinality, opaque cardinality and explicit null semantics are coherent", () => {
    const scalarScope: ReadPolicyScope = { describe: "File.", keys: [{ key: "file", kind: "scalar", describe: "File." }] }
    const scalarGrant = (file: unknown) => ({ kind: "restricted" as const, values: { file } })
    for (const badString of ["a".repeat(201), "a\u0001b", "\ud800"]) {
      assert.equal(callCode(resolveSelection(scalarScope, scalarGrant(badString), undefined)), "SCHEMA_VIOLATION")
      assert.ok(sourcePolicyProblems({ ...baseSource, scope: { describe: "File.", keys: [{ key: "file", kind: "scalar", default: badString, describe: "File." }] } }).length > 0)
    }
    assert.equal(callCode(resolveSelection(scalarScope, scalarGrant("a".repeat(200)), undefined)), "ok")
    assert.equal(callCode(resolveSelection(scalarScope, scalarGrant(null), undefined)), "ok")
    const scalarCardinality: ReadPolicyScope = { describe: "File.", keys: [{ key: "file", kind: "scalar", cardinality: { min: 2 }, describe: "File." }] }
    assert.ok(sourcePolicyProblems({ ...baseSource, scope: scalarCardinality }).some((problem) => problem.includes("not supported on a scalar key")))
    assert.equal(callCode(resolveSelection(scalarCardinality, scalarGrant("f1"), undefined)), "SCHEMA_VIOLATION")
    assert.ok(sourcePolicyProblems({ ...baseSource, scope: { describe: "Labels.", keys: [{ key: "labels", kind: "scalar", default: "ok", cardinality: { min: 2 }, describe: "Labels." }] } }).some((problem) => problem.includes("not supported on a scalar key")))

    const opaqueOrdered: ReadPolicyScope = { describe: "Order.", keys: [{ key: "order", kind: "opaque", cardinality: { min: 2, max: 3 }, describe: "Order." }] }
    const orderGrant = (order: unknown) => ({ kind: "restricted" as const, values: { order } })
    assert.equal(callCode(resolveSelection(opaqueOrdered, orderGrant(["b", "a"]), undefined)), "ok")
    assert.equal(callCode(resolveSelection(opaqueOrdered, orderGrant(["c", "b", "a"]), undefined)), "ok")
    for (const badOrder of ["b", { order: "b" }, null, 1, ["b"], ["a", "b", "c", "d"]]) {
      assert.equal(callCode(resolveSelection(opaqueOrdered, orderGrant(badOrder), undefined)), "SCHEMA_VIOLATION", JSON.stringify(badOrder))
    }
    assert.ok(sourcePolicyProblems({ ...baseSource, scope: { describe: "Order.", keys: [{ key: "order", kind: "opaque", cardinality: { min: 1 }, default: null, describe: "Order." }] } }).some((problem) => problem.includes("must be an array")))
    assert.deepEqual(sourcePolicyProblems({ ...baseSource, scope: { describe: "Order.", keys: [{ key: "order", kind: "opaque", cardinality: { min: 1, max: 2 }, default: ["a"], describe: "Order." }] } }), [])

    const opaquePlain: ReadPolicyScope = { describe: "Query.", keys: [{ key: "query", kind: "opaque", describe: "Query." }] }
    const queryGrant = (query: unknown) => ({ kind: "restricted" as const, values: { query } })
    for (const valid of [null, { q: null }, ["a", null]]) {
      assert.equal(callCode(resolveSelection(opaquePlain, queryGrant(valid), undefined)), "ok", JSON.stringify(valid))
    }
    for (const empty of ["", [], {}, { q: [] }, ["a", ""], { q: {} }, [[""]], { q: { r: [] } }]) {
      assert.equal(callCode(resolveSelection(opaquePlain, queryGrant(empty), undefined)), "SCHEMA_VIOLATION", JSON.stringify(empty))
    }
    assert.ok(sourcePolicyProblems({ ...baseSource, scope: { describe: "Query.", keys: [{ key: "query", kind: "opaque", default: { q: [] }, describe: "Query." }] } }).some((problem) => problem.includes("must not be empty")))
    assert.deepEqual(sourcePolicyProblems({ ...baseSource, scope: { describe: "Query.", keys: [{ key: "query", kind: "opaque", default: null, describe: "Query." }] } }), [])
  })

  test("scalar scope bindings tie exact grant choices to manifest params, and me params require the trusted owner", () => {
    const checked = checkManifest(
      manifest((value) => {
        value.sources[1].scope = {
          describe: "Projects, exact query/project selectors and labels to read.",
          keys: [
            { key: "projects", kind: "set", independent: true, dynamic: false, cardinality: { min: 1, max: 4 }, default: ["P1"], describe: "Project ids to read." },
            { key: "query", kind: "scalar", describe: "The exact SELECT query to run." },
            { key: "project", kind: "scalar", describe: "The exact project id to read." },
            "labels",
          ],
          suggest: { method: "list_channels" },
        }
        value.sources[1].params = {
          sql: { type: "string", maxLength: 10000, required: true, describe: "The SELECT to run.", binding: { kind: "scope", key: "query" } },
          project: { type: "string", required: true, binding: { kind: "scope", key: "project" } },
          location: { type: "string", binding: { kind: "authority", capability: "location.read" } },
          since: { type: "string", relative: true },
          owner: { type: "string", me: true },
        }
      }),
    )
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    const source = checked.value.sources.find((entry) => entry.id === "demo.channels")!
    const compiled = compileReadPolicySource(source)
    assert.equal(compiled.ok, true, compiled.ok ? "" : compiled.failure.message)
    if (!compiled.ok) return
    const selection: ReadPolicySelection = {
      kind: "restricted",
      values: { projects: ["P1"], query: "SELECT 1", project: "proj-1", labels: ["L1"] },
    }
    const resolved = resolveReadPolicyParams(compiled.value, selection, { sql: "SELECT 1", project: "proj-1", owner: "$me" }, context, ["location.read"])
    assert.equal(resolved.ok, true, resolved.ok ? "" : resolved.failure.message)
    if (resolved.ok) assert.deepEqual(resolved.value, { project: "proj-1", sql: "SELECT 1", owner: "mailto:ana@example.org" })
    assert.equal(callCode(resolveReadPolicyParams(compiled.value, selection, { sql: "SELECT 2", project: "proj-1" }, context, ["location.read"])), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(compiled.value, selection, { sql: "SELECT 1", project: "proj-2" }, context, ["location.read"])), "PERMISSION_DENIED")
    const equalOwner = resolveReadPolicyParams(compiled.value, selection, { sql: "SELECT 1", project: "proj-1", owner: "mailto:ana@example.org" }, context, ["location.read"])
    assert.equal(equalOwner.ok, true, equalOwner.ok ? "" : equalOwner.failure.message)
    assert.equal(callCode(resolveReadPolicyParams(compiled.value, selection, { sql: "SELECT 1", project: "proj-1", owner: "mailto:ben@example.org" }, context, ["location.read"])), "SCHEMA_VIOLATION")
    assert.equal(callCode(resolveReadPolicyParams(compiled.value, selection, { sql: "SELECT 1", project: "proj-1", owner: "$me" }, { now: NOW, timeZone: "UTC" }, ["location.read"])), "SCHEMA_VIOLATION")

    const setBound = {
      ...compiled.value,
      params: { ...compiled.value.params, project: { ...compiled.value.params!.project!, binding: { kind: "scope" as const, key: "labels" } } },
    }
    assert.equal(callCode(resolveReadPolicyParams(setBound, { kind: "restricted", values: { projects: ["P1"], query: "SELECT 1", project: "proj-1", labels: ["L1"] } }, { sql: "SELECT 1", project: "proj-1" }, context, ["location.read"])), "SCHEMA_VIOLATION")

    const meDefault = checkManifest(
      manifest((value) => {
        value.sources[1].params = { owner: { type: "string", me: true, default: "$me" } }
      }),
    )
    assert.equal(meDefault.ok, true, meDefault.ok ? "" : meDefault.problems.join("\n"))
    if (meDefault.ok) {
      const meSource = meDefault.value.sources.find((entry) => entry.id === "demo.channels")!
      const meCompiled = compileReadPolicySource(meSource)
      assert.equal(meCompiled.ok, true, meCompiled.ok ? "" : meCompiled.failure.message)
      if (meCompiled.ok) {
        const applied = resolveReadPolicyParams(meCompiled.value, { kind: "whole" }, undefined, context)
        assert.equal(applied.ok, true, applied.ok ? "" : applied.failure.message)
        if (applied.ok) assert.deepEqual(applied.value, { owner: "mailto:ana@example.org" })
      }
    }
    const literalDefault = checkManifest(
      manifest((value) => {
        value.sources[1].params = { owner: { type: "string", me: true, default: "mailto:ana@example.org" } }
      }),
    )
    assert.equal(literalDefault.ok, false)
    if (!literalDefault.ok) assert.ok(literalDefault.problems.some((problem) => problem.includes('must be "$me"')))
    const frozenBad = {
      ...baseSource,
      params: { owner: { schema: { type: "string" }, me: true, default: "mailto:ana@example.org", binding: { kind: "trusted" as const } } },
    }
    assert.ok(sourcePolicyProblems(frozenBad).some((problem) => problem.includes('must be "$me"')))
    assert.equal(callCode(resolveReadPolicyParams(frozenBad, { kind: "whole" }, undefined, context)), "SCHEMA_VIOLATION")
  })

  test("tests the shared v2 fixture hashes against policy evidence without taking display changes as fresh consent only", async () => {
    const capabilities = JSON.parse(readFileSync(new URL("../fixtures/v2/capabilities.json", import.meta.url), "utf8"))
    const rows = JSON.parse(readFileSync(new URL("../fixtures/v2/hashes.json", import.meta.url), "utf8"))
    const checked = checkManifest(capabilities)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    const source = checked.value.sources.find((entry) => entry.id === "glyph.notes")!
    const compiled = compileReadPolicySource(source)
    assert.equal(compiled.ok, true, compiled.ok ? "" : compiled.failure.message)
    if (!compiled.ok) return
    const base = rows.find((row: { name: string }) => row.name === "base")
    const display = rows.find((row: { name: string }) => row.name === "display")
    assert.equal(manifestHash(JSON.parse(base.canonical)), base.manifestHash)
    assert.equal(manifestConsentHash(JSON.parse(base.canonical)), base.consentHash)
    assert.equal(manifestConsentHash(JSON.parse(display.canonical)), display.consentHash)
    assert.notEqual(display.manifestHash, base.manifestHash)
    const query = {
      check: "preflight" as const,
      plugin: "glyph",
      package: "@example/glyph",
      version: "1.0.0",
      manifestHash: base.manifestHash,
      consentHash: base.consentHash,
      consumer: "reader.one",
      source: "glyph.notes",
      account: "work",
      grantId: "grn_glyph",
    }
    const hostEvidence = evidence({
      plugin: "glyph",
      package: "@example/glyph",
      manifestHash: base.manifestHash,
      consentHash: base.consentHash,
      source: "glyph.notes",
      grantId: "grn_glyph",
      destination: { id: "personal-1", kind: "personal" as const, authorized: true },
    })
    const accepted = checkAuthorityEvidence(compiled.value, query, hostEvidence, NOW)
    assert.equal(accepted.ok, true, accepted.ok ? "" : accepted.failure.message)
    const stale = checkAuthorityEvidence(compiled.value, { ...query, manifestHash: display.manifestHash }, hostEvidence, NOW)
    assert.equal(stale.ok ? "ok" : stale.failure.code, "PERMISSION_DENIED")
    const fresh = checkAuthorityEvidence(compiled.value, { ...query, manifestHash: display.manifestHash }, { ...hostEvidence, manifestHash: display.manifestHash }, NOW)
    assert.equal(fresh.ok, true, fresh.ok ? "" : fresh.failure.message)
    const changedConsent = checkAuthorityEvidence(compiled.value, query, { ...hostEvidence, consentHash: rows.find((row: { name: string }) => row.name === "consent").consentHash }, NOW)
    assert.equal(changedConsent.ok ? "ok" : changedConsent.failure.code, "PERMISSION_DENIED")
    const plan = await beginReadPolicy({
      source: compiled.value,
      authority: authorityHost([okEvidence(hostEvidence)]).host,
      plugin: "glyph",
      package: "@example/glyph",
      version: "1.0.0",
      manifestHash: base.manifestHash,
      consentHash: base.consentHash,
      consumer: "reader.one",
      account: "work",
      grantId: "grn_glyph",
      context,
    })
    assert.equal(plan.ok, true, plan.ok ? "" : plan.failure.message)
    if (plan.ok) assert.equal(plan.value.consentHash, base.consentHash)
  })
})

describe("selection resolution", () => {
  test("whole source: omission inherits, explicit whole is allowed, explicit empty is rejected", () => {
    const omitted = resolveSelection(undefined, { kind: "whole" }, undefined)
    assert.equal(omitted.ok, true)
    if (omitted.ok) {
      assert.deepEqual(omitted.value, { kind: "whole" })
      assert.equal(canonicalSelectionJson(omitted.value), '{"kind":"whole"}')
      assert.equal(selectionDigest(omitted.value), `sha256:${createHash('sha256').update('{"kind":"whole"}', "utf8").digest("hex")}`)
    }
    assert.equal((resolveSelection(undefined, { kind: "whole" }, { kind: "whole" }) as { ok: boolean }).ok, true)
    assert.equal(callCode(resolveSelection(undefined, { kind: "whole" }, {})), "SCHEMA_VIOLATION")
    assert.equal(callCode(resolveSelection(undefined, { kind: "whole" }, { kind: "restricted", values: { x: ["1"] } })), "PERMISSION_DENIED")
    assert.equal(callCode(resolveSelection(undefined, { kind: "restricted", values: { x: ["1"] } }, undefined)), "PERMISSION_DENIED")
  })

  test("restricted sets: exact by default, subsets only on declared independent static dimensions", () => {
    const grant: ReadPolicySelection = { kind: "restricted", values: { channels: ["C02", "C01", "C01"], labels: ["B", "A"] } }
    const inherited = resolveSelection(channelsScope, grant, undefined)
    assert.equal(inherited.ok, true)
    if (!inherited.ok) return
    assert.deepEqual(inherited.value, { kind: "restricted", values: { channels: ["C01", "C02"], labels: ["A", "B"] } })
    assert.equal(canonicalSelectionJson(inherited.value), '{"kind":"restricted","values":{"channels":["C01","C02"],"labels":["A","B"]}}')
    assert.equal(
      callCode(resolveSelection(channelsScope, grant, { kind: "restricted", values: { channels: ["C02"], labels: ["A", "B"] } })),
      "ok",
    )
    assert.equal(
      callCode(resolveSelection(channelsScope, grant, { kind: "restricted", values: { channels: ["C03"], labels: ["A"] } })),
      "PERMISSION_DENIED",
    )
    assert.equal(
      callCode(resolveSelection(channelsScope, grant, { kind: "restricted", values: { channels: ["C01"], labels: ["A"] } })),
      "PERMISSION_DENIED",
      "labels are not an independent dimension",
    )
    assert.equal(
      callCode(resolveSelection(channelsScope, grant, { kind: "restricted", values: { channels: ["C01"] } })),
      "PERMISSION_DENIED",
      "lost key is refused",
    )
    assert.equal(
      callCode(resolveSelection(channelsScope, grant, { kind: "restricted", values: { channels: ["C01"], labels: ["A"], extra: ["x"] } })),
      "SCHEMA_VIOLATION",
    )
    assert.equal(
      callCode(resolveSelection(channelsScope, grant, { kind: "restricted", values: {} })),
      "SCHEMA_VIOLATION",
    )
    assert.equal(
      callCode(resolveSelection(channelsScope, grant, { kind: "restricted", values: { channels: [], labels: ["A"] } })),
      "SCHEMA_VIOLATION",
    )
    assert.equal(
      callCode(resolveSelection(channelsScope, grant, { kind: "restricted", values: { channels: "C01", labels: ["A"] } })),
      "SCHEMA_VIOLATION",
    )
    assert.equal(callCode(resolveSelection(channelsScope, grant, { kind: "whole" })), "PERMISSION_DENIED")
    assert.equal(callCode(resolveSelection(undefined, { kind: "whole" }, { kind: "restricted", values: { channels: ["C01"] } })), "PERMISSION_DENIED")
  })

  test("dynamic, opaque, scalar and order-sensitive dimensions require exact equality", () => {
    const grant: ReadPolicySelection = filesGrant
    assert.equal(callCode(resolveSelection(filesScope, grant, { kind: "restricted", values: { ...filesGrant.values, folders: ["F1"] } })), "PERMISSION_DENIED")
    assert.equal(callCode(resolveSelection(filesScope, grant, { kind: "restricted", values: { ...filesGrant.values, folders: ["F2", "F1"] } })), "ok")
    assert.equal(callCode(resolveSelection(filesScope, grant, { kind: "restricted", values: { ...filesGrant.values, file: 7 } })), "PERMISSION_DENIED")
    assert.equal(callCode(resolveSelection(filesScope, grant, { kind: "restricted", values: { ...filesGrant.values, query: "SELECT 2" } })), "PERMISSION_DENIED")
    assert.equal(callCode(resolveSelection(filesScope, grant, { kind: "restricted", values: { ...filesGrant.values, order: ["a", "b"] } })), "PERMISSION_DENIED")
    const identical = resolveSelection(filesScope, grant, {
      kind: "restricted",
      values: { folders: ["F2", "F1"], file: "f-001", query: "SELECT 1", order: ["b", "a"] },
    })
    assert.equal(identical.ok, true)
    if (identical.ok) {
      assert.deepEqual((identical.value as { values: Record<string, unknown> }).values, {
        folders: ["F1", "F2"],
        file: "f-001",
        query: "SELECT 1",
        order: ["b", "a"],
      })
    }
    assert.equal(callCode(resolveSelection(filesScope, { kind: "whole" }, { kind: "restricted", values: filesGrant.values })), "PERMISSION_DENIED")
  })

  test("empty scalar and opaque restrictions are refused in requests, grants and inherited selections", () => {
    assert.equal(callCode(resolveSelection(filesScope, filesGrant, { kind: "restricted", values: { ...filesGrant.values, file: "" } })), "SCHEMA_VIOLATION")
    assert.equal(callCode(resolveSelection(filesScope, filesGrant, { kind: "restricted", values: { ...filesGrant.values, query: [] } })), "SCHEMA_VIOLATION")
    assert.equal(callCode(resolveSelection(filesScope, filesGrant, { kind: "restricted", values: { ...filesGrant.values, query: {} } })), "SCHEMA_VIOLATION")
    assert.equal(callCode(resolveSelection(filesScope, filesGrant, { kind: "restricted", values: { ...filesGrant.values, query: { q: [""] } } })), "SCHEMA_VIOLATION")
    const emptyScopes = [
      { ...filesGrant.values, file: "" },
      { ...filesGrant.values, query: [] },
      { ...filesGrant.values, query: {} },
    ]
    for (const values of emptyScopes) {
      assert.equal(callCode(resolveSelection(filesScope, { kind: "restricted", values }, undefined)), "SCHEMA_VIOLATION")
      assert.equal(callCode(resolveSelection(filesScope, { kind: "restricted", values }, { kind: "restricted", values })), "SCHEMA_VIOLATION")
    }
  })

  test("cardinality, unknown and missing restrictions are refused before any call", () => {
    const tooMany: ReadPolicySelection = { kind: "restricted", values: { channels: ["C1", "C2", "C3", "C4", "C5"], labels: ["A"] } }
    assert.equal(callCode(resolveSelection(channelsScope, tooMany, undefined)), "SCHEMA_VIOLATION")
    assert.equal(callCode(resolveSelection(channelsScope, { kind: "restricted", values: { channels: ["C1"] } }, undefined)), "PERMISSION_DENIED")
    assert.equal(callCode(resolveSelection(channelsScope, { kind: "restricted", values: { channels: ["C1"], labels: ["A"], nope: ["x"] } }, undefined)), "SCHEMA_VIOLATION")
  })
})

describe("read-time params", () => {
  const grant = filesGrant

  test("resolve trusted relative and $me values with host context and constrain scope-bound filters", () => {
    const params = resolveReadPolicyParams(
      filesSource,
      grant,
      { folder: ["F2", "F1"], fileId: "f-001", sql: "SELECT 1", since: "-1d", me: "$me" },
      context,
      [],
    )
    assert.equal(params.ok, true, params.ok ? "" : params.failure.message)
    if (params.ok) {
      assert.deepEqual(params.value, {
        fileId: "f-001",
        folder: ["F1", "F2"],
        me: "mailto:ana@example.org",
        since: "2026-12-21T10:00:00.000Z",
        sql: "SELECT 1",
      })
    }
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, { ...allParams(), folder: ["F1"] }, context)), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, { ...allParams(), fileId: "f-002" }, context)), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, { ...allParams(), sql: "SELECT 2" }, context)), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, { ...allParams(), sql: "SELECT 1 OR 1=1" }, context)), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, { kind: "whole" }, { fileId: "f-001" }, context)), "PERMISSION_DENIED")
    const missing = allParams()
    delete missing.sql
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, missing, context)), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, { ...allParams(), unknown: "x" }, context)), "SCHEMA_VIOLATION")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, { ...allParams(), fileId: 7 }, context)), "SCHEMA_VIOLATION")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, { ...allParams(), fileId: "" }, context)), "SCHEMA_VIOLATION")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, { ...allParams(), sql: "" }, context)), "SCHEMA_VIOLATION")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, { ...allParams(), search: "" }, context, ["query:read"])), "SCHEMA_VIOLATION")
  })

  test("authority-bound params need host-verified capabilities, exact value proof and $me uses host context only", () => {
    const withSearch = { ...allParams(), search: "acme" }
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, withSearch, context, ["query:read"], { search: "acme" })), "ok")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, withSearch, context, ["query:read"])), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, withSearch, context, ["query:read"], { search: "other" })), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, withSearch, context, ["query:read"], { other: "acme" })), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, withSearch, context, ["query:read"], { search: "acme", other: "x" })), "ok")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, withSearch, context, ["query:read"], { search: "acme", query: "SELECT 1" })), "ok")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, withSearch, context, ["other"], { search: "acme" })), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, withSearch, context, ["query:read"], ["acme"] as never)), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, withSearch, context, [])), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, withSearch, context, ["other"])), "PERMISSION_DENIED")
    const noMe = { ...allParams() }
    delete noMe.me
    delete noMe.since
    const resolved = resolveReadPolicyParams(filesSource, grant, noMe, { now: NOW, timeZone: "UTC" })
    assert.equal(resolved.ok, true, resolved.ok ? "" : resolved.failure.message)
    const askedMe = resolveReadPolicyParams(filesSource, grant, { ...noMe, me: "$me" }, context, [])
    assert.equal(askedMe.ok, true)
    if (askedMe.ok) assert.equal(askedMe.value["me"], "mailto:ana@example.org")
    assert.equal(callCode(resolveReadPolicyParams(filesSource, grant, { ...noMe, me: "$me" }, { now: NOW, timeZone: "UTC" })), "SCHEMA_VIOLATION")
  })

  test("a published default is applied and still authorised; missing restrictions are refused", () => {
    const source: ReadPolicySource = {
      ...baseSource,
      id: "acme.projects",
      method: "list_projects",
      scope: { describe: "Project.", keys: [{ key: "project", kind: "scalar", describe: "Project id." }] },
      params: {
        project: { schema: { type: "string" }, default: "p1", binding: { kind: "scope", key: "project" } },
      },
    }
    const selection: ReadPolicySelection = { kind: "restricted", values: { project: "p1" } }
    const applied = resolveReadPolicyParams(source, selection, {}, context)
    assert.equal(applied.ok, true, applied.ok ? "" : applied.failure.message)
    if (applied.ok) assert.deepEqual(applied.value, { project: "p1" })
    const wrong: ReadPolicySource = {
      ...source,
      params: { project: { schema: { type: "string" }, default: "p2", binding: { kind: "scope", key: "project" } } },
    }
    assert.equal(callCode(resolveReadPolicyParams(wrong, selection, {}, context)), "PERMISSION_DENIED")

    const authorityDefault: ReadPolicySource = {
      ...baseSource,
      id: "acme.authority",
      method: "list_authority",
      params: {
        search: { schema: { type: "string" }, default: "acme", binding: { kind: "authority", capability: "query:read" } },
      },
    }
    assert.equal(callCode(resolveReadPolicyParams(authorityDefault, { kind: "whole" }, {}, context, ["query:read"])), "PERMISSION_DENIED")
    assert.equal(callCode(resolveReadPolicyParams(authorityDefault, { kind: "whole" }, {}, context, ["query:read"], { search: "other" })), "PERMISSION_DENIED")
    const defaultApplied = resolveReadPolicyParams(authorityDefault, { kind: "whole" }, {}, context, ["query:read"], { search: "acme" })
    assert.equal(defaultApplied.ok, true, defaultApplied.ok ? "" : defaultApplied.failure.message)
    if (defaultApplied.ok) assert.deepEqual(defaultApplied.value, { search: "acme" })
    assert.equal(callCode(resolveReadPolicyParams(authorityDefault, { kind: "whole" }, {}, context, ["query:read"], {})), "PERMISSION_DENIED")
  })

  test("canonical scope-bound set values including defaults are revalidated against the param schema before authority", async () => {
    const setSource = (defaultChannels?: string[]): ReadPolicySource => ({
      ...baseSource,
      id: "acme.set",
      method: "list_set",
      scope: { describe: "Channels.", keys: [{ key: "channels", kind: "set", independent: true, dynamic: false, describe: "Channels." }] },
      params: {
        channels: {
          schema: { type: "array", items: { type: "string" }, minItems: 2 },
          ...(defaultChannels === undefined ? {} : { default: defaultChannels }),
          binding: { kind: "scope", key: "channels" },
        },
      },
    })
    const selection: ReadPolicySelection = { kind: "restricted", values: { channels: ["a", "b"] } }
    assert.equal(callCode(resolveReadPolicyParams(setSource(), selection, { channels: ["a", "a"] }, context)), "SCHEMA_VIOLATION")
    const supplied = resolveReadPolicyParams(setSource(), selection, { channels: ["b", "a"] }, context)
    assert.equal(supplied.ok, true, supplied.ok ? "" : supplied.failure.message)
    if (supplied.ok) assert.deepEqual(supplied.value, { channels: ["a", "b"] })
    assert.equal(callCode(resolveReadPolicyParams(setSource(["a", "a"]), selection, {}, context)), "SCHEMA_VIOLATION")
    const defaulted = resolveReadPolicyParams(setSource(["b", "a"]), selection, {}, context)
    assert.equal(defaulted.ok, true, defaulted.ok ? "" : defaulted.failure.message)
    if (defaulted.ok) assert.deepEqual(defaulted.value, { channels: ["a", "b"] })
    const overridden = resolveReadPolicyParams(setSource(["a", "a"]), selection, { channels: ["b", "a"] }, context)
    assert.equal(overridden.ok, true, overridden.ok ? "" : overridden.failure.message)

    const refused = authorityHost([okEvidence(evidence({ source: "acme.set", selection, authorities: [] }))])
    const suppliedBad = await beginReadPolicy(policyRequest(refused.host, { source: setSource(), selection, params: { channels: ["a", "a"] } }))
    assert.equal(callCode(suppliedBad), "SCHEMA_VIOLATION")
    assert.equal(refused.queries.length, 0)
    const defaultBadHost = authorityHost([okEvidence(evidence({ source: "acme.set", selection, authorities: [] }))])
    const defaultBad = await beginReadPolicy(policyRequest(defaultBadHost.host, { source: setSource(["a", "a"]), selection }))
    assert.equal(callCode(defaultBad), "SCHEMA_VIOLATION")
    assert.equal(defaultBadHost.queries.length, 0)
    const safeHost = authorityHost([okEvidence(evidence({ source: "acme.set", selection, authorities: [] }))])
    const safe = await beginReadPolicy(policyRequest(safeHost.host, { source: setSource(["b", "a"]), selection }))
    assert.equal(safe.ok, true, safe.ok ? "" : safe.failure.message)
    if (safe.ok) assert.deepEqual(safe.value.params, { channels: ["a", "b"] })
    assert.equal(safeHost.queries.length, 1)
    const directHost = authorityHost([okEvidence(evidence({ source: "acme.set", selection, authorities: [] })), okEvidence(evidence({ source: "acme.set", selection, authorities: [] }))])
    const directBad = await verifyDirectIngest({
      ...policyRequest(directHost.host, { source: setSource(["a", "a"]), selection }),
      provenance: "host-issued-proof-1",
      binding: { bindingId: "bnd_1", grantId: "grn_1", grantRevision: 3, consentHash: H_B },
      page: { source: "audit", account: "work" },
      pageAccount: "work",
    })
    assert.equal(callCode(directBad), "SCHEMA_VIOLATION")
    assert.equal(directHost.queries.length, 0)
  })

  test("params and fixed input may not replace each other, the account, the scope or events feed fields", () => {
    const bad: ReadPolicySource = {
      ...baseSource,
      input: { source: "audit" },
      params: { source: { schema: { type: "string" }, binding: { kind: "authority", capability: "x" } } },
    }
    assert.ok(sourcePolicyProblems(bad).some((problem) => problem.includes("fixed input")))
    const reserved: ReadPolicySource = {
      ...baseSource,
      params: { account: { schema: { type: "string" }, binding: { kind: "authority", capability: "x" } } },
    }
    assert.ok(sourcePolicyProblems(reserved).some((problem) => problem.includes("account")))
    const scopeParam: ReadPolicySource = {
      ...baseSource,
      params: { scope: { schema: { type: "string" }, binding: { kind: "authority", capability: "x" } } },
    }
    assert.ok(sourcePolicyProblems(scopeParam).some((problem) => problem.includes("scope")))
    for (const key of ["account", "scope"] as const) {
      const input: ReadPolicySource = { ...baseSource, input: { [key]: "fixed" } }
      assert.ok(sourcePolicyProblems(input).some((problem) => problem.includes(`source.input.${key}`)), key)
    }
    const defaulted: ReadPolicySource = {
      ...baseSource,
      input: { project: "fixed" },
      scope: { describe: "Project.", keys: [{ key: "project", kind: "scalar", describe: "Project id." }] },
      params: { project: { schema: { type: "string" }, default: "p1", binding: { kind: "scope", key: "project" } } },
    }
    assert.ok(sourcePolicyProblems(defaulted).some((problem) => problem.includes("fixed input")))
  })
})

function allParams(): Record<string, unknown> {
  return { folder: ["F1", "F2"], fileId: "f-001", sql: "SELECT 1" }
}

function callCode(result: { readonly ok: boolean; readonly failure?: { readonly code: string } }): string {
  return result.ok ? "ok" : result.failure!.code
}

function applyPatches(base: unknown, patches: readonly { readonly path: readonly (string | number)[]; readonly value?: unknown; readonly delete?: boolean }[] = []): any {
  const value = structuredClone(base)
  for (const patch of patches) {
    const path = [...patch.path]
    const key = path.pop()
    if (key === undefined) continue
    const parent = path.reduce((current, part) => current[part as keyof typeof current], value as any)
    if (patch.delete === true) delete parent[key]
    else parent[key] = structuredClone(patch.value)
  }
  return value
}

describe("shared cross-language vectors under fixtures/v2/reads", () => {
  const scopeVectors = JSON.parse(readFileSync(new URL("../fixtures/v2/reads/scope-vectors.json", import.meta.url), "utf8"))
  const authorityVectors = JSON.parse(readFileSync(new URL("../fixtures/v2/reads/authority-vectors.json", import.meta.url), "utf8"))

  test("scope selection and canonical bytes match every shared pass and fail case", () => {
    for (const vector of scopeVectors.selectionCases) {
      const source = scopeVectors.sources[vector.source] as ReadPolicySource
      const result = resolveSelection(source.scope, vector.grant, Object.hasOwn(vector, "request") ? vector.request : undefined)
      assert.equal(result.ok, vector.expect.ok, `${vector.name}: ${result.ok ? "" : result.failure.message}`)
      if (!result.ok || !vector.expect.ok) continue
      assert.deepEqual(result.value, vector.expect.selection, vector.name)
      assert.equal(canonicalSelectionJson(result.value), vector.expect.canonicalJson, vector.name)
      assert.equal(selectionDigest(result.value), vector.expect.digest, vector.name)
    }
  })

  test("param resolution matches every shared pass and fail case", () => {
    for (const vector of scopeVectors.paramCases) {
      const source = scopeVectors.sources[vector.source] as ReadPolicySource
      const context = { ...vector.context, now: new Date(vector.context.now) }
      const result = resolveReadPolicyParams(source, vector.selection, vector.params, context, vector.authorities ?? [], vector.authorisedParams ?? {})
      assert.equal(result.ok, vector.expect.ok, `${vector.name}: ${result.ok ? "" : result.failure.message}`)
      if (result.ok && vector.expect.ok) assert.deepEqual(result.value, vector.expect.params, vector.name)
      if (!result.ok && !vector.expect.ok) assert.equal(result.failure.code, vector.expect.code, vector.name)
    }
  })

  test("source validation and privacy vectors match", () => {
    for (const vector of scopeVectors.sourceValidationCases) {
      const source = applyPatches(scopeVectors.sources[vector.source], vector.mutations)
      const problems = sourcePolicyProblems(source)
      assert.equal(problems.length === 0, vector.valid, `${vector.name}: ${problems.join("; ")}`)
      if (!vector.valid && vector.problem !== undefined) assert.ok(problems.some((problem) => problem.includes(vector.problem)), `${vector.name}: ${problems.join("; ")}`)
    }
    for (const vector of scopeVectors.privacyCases) {
      const source = applyPatches(scopeVectors.sources[vector.source], vector.mutations)
      assert.equal(sourceIsPersonal(source), vector.personal, vector.name)
    }
  })

  test("authority evidence vectors match pass and fail decisions", () => {
    const now = new Date(authorityVectors.now)
    for (const vector of authorityVectors.authorityCases) {
      const source = authorityVectors.sources[vector.source ?? "public"] as ReadPolicySource
      const evidenceValue = Object.hasOwn(vector, "evidenceReplace")
        ? vector.evidenceReplace
        : applyPatches(authorityVectors.evidence, vector.evidencePatch)
      const query = applyPatches(authorityVectors.query, vector.queryPatch)
      const result = checkAuthorityEvidence(source, query, evidenceValue, now)
      assert.equal(result.ok, vector.expect.ok, `${vector.name}: ${result.ok ? "" : result.failure.message}`)
      if (result.ok && vector.expect.ok) {
        if (vector.expect.tenant !== undefined) assert.equal(result.value.tenant, vector.expect.tenant, vector.name)
        if (vector.expect.destination !== undefined) assert.deepEqual(result.value.destination, vector.expect.destination, vector.name)
        if (vector.expect.identity !== undefined) assert.deepEqual(result.value.identity, vector.expect.identity, vector.name)
      }
      if (!result.ok && !vector.expect.ok) assert.equal(result.failure.code, vector.expect.code, vector.name)
    }
  })

  test("cursor binding hashes match every shared case", () => {
    assert.equal(cursorBindingHash(authorityVectors.cursorBinding as ReadCursorBinding), authorityVectors.cursorHash)
    for (const vector of authorityVectors.cursorCases) {
      const binding = applyPatches(authorityVectors.cursorBinding, vector.patch) as ReadCursorBinding
      assert.equal(cursorBindingHash(binding), vector.expectHash, vector.name)
    }
  })
})

describe("authority evidence, destination and privacy", () => {
  const query = {
    check: "preflight" as const,
    plugin: "acme",
    package: "@example/acme",
    version: "1.0.0",
    manifestHash: H_A,
    consumer: "reader.one",
    source: "acme.audit",
    account: "work",
    grantId: "grn_1",
    destinationId: "personal-1",
  }

  test("accepts current verified evidence and preserves identity bytes including colons", () => {
    const checked = checkAuthorityEvidence(baseSource, query, evidence(), NOW)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.failure.message)
    if (!checked.ok) return
    assert.equal(checked.value.identity?.subject, "quill:Ab:C")
    assert.equal(checked.value.tenant, "tenant-a")
    const apiKey = evidence()
    delete (apiKey as { identity?: unknown }).identity
    const noIdentity = checkAuthorityEvidence(baseSource, query, apiKey, NOW)
    assert.equal(noIdentity.ok, true, noIdentity.ok ? "" : noIdentity.failure.message)
    const partial = evidence({ identity: { issuer: "https://id.example/tenant-a" } })
    assert.equal(callCode(checkAuthorityEvidence(baseSource, query, partial, NOW)), "PERMISSION_DENIED")
  })

  test("refuses expired, revoked, disabled, unknown, unauthorised, shared personal and malformed evidence", () => {
    for (const [patch, code] of [
      [{ revoked: true }, "PERMISSION_DENIED"],
      [{ disabled: true }, "SOURCE_DISABLED"],
      [{ expiresAt: "2026-12-22T10:00:00Z" }, "PERMISSION_DENIED"],
      [{ tenant: "" }, "PERMISSION_DENIED"],
      [{ grantRevision: 1.5 }, "PERMISSION_DENIED"],
      [{ grantRevision: Number.MAX_SAFE_INTEGER + 1 }, "PERMISSION_DENIED"],
      [{ destination: { id: "personal-1", kind: "unknown", authorized: true } }, "PERMISSION_DENIED"],
      [{ destination: { id: "personal-1", kind: "personal", authorized: false } }, "PERMISSION_DENIED"],
      [{ destination: { id: "shared-1", kind: "shared", authorized: true } }, "PERMISSION_DENIED"],
      [{ consumer: "reader.two" }, "PERMISSION_DENIED"],
      [{ source: "acme.other" }, "PERMISSION_DENIED"],
      [{ account: "personal" }, "ACCOUNT_MISMATCH"],
      [{ manifestHash: H_B }, "PERMISSION_DENIED"],
      [{ selection: {} }, "SCHEMA_VIOLATION"],
    ] as const) {
      assert.equal(callCode(checkAuthorityEvidence(baseSource, query, evidence(patch), NOW)), code, JSON.stringify(patch))
    }
    const anonymous = evidence()
    delete (anonymous as { principal?: unknown }).principal
    assert.equal(callCode(checkAuthorityEvidence(baseSource, query, anonymous, NOW)), "PERMISSION_DENIED")
    assert.equal(callCode(checkAuthorityEvidence(baseSource, query, null, NOW)), "PERMISSION_DENIED")
  })

  test("shared destination requires explicit non-personal classification and host-verified audiences", () => {
    const publicSource: ReadPolicySource = { ...baseSource, private: false }
    const privateSource: ReadPolicySource = { ...baseSource, private: true }
    const shared = evidence({ destination: { id: "shared-1", kind: "shared", authorized: true, audiences: ["team-a"] } })
    assert.equal(callCode(checkAuthorityEvidence(publicSource, { ...query, destinationId: "shared-1" }, shared, NOW)), "ok")
    assert.equal(callCode(checkAuthorityEvidence(privateSource, { ...query, destinationId: "shared-1" }, shared, NOW)), "PERMISSION_DENIED")
    const noAudience = evidence({ destination: { id: "shared-1", kind: "shared", authorized: true } })
    assert.equal(callCode(checkAuthorityEvidence(publicSource, { ...query, destinationId: "shared-1" }, noAudience, NOW)), "PERMISSION_DENIED")
    const unclassifiedSource = { ...publicSource } as Record<string, unknown>
    delete unclassifiedSource["private"]
    const classified = sourcePolicyProblems(unclassifiedSource)
    assert.ok(classified.some((problem) => problem.includes("private")))
    assert.equal(callCode(checkAuthorityEvidence(unclassifiedSource as never, query, evidence(), NOW)), "SCHEMA_VIOLATION")
  })

  test("evidence must match installed identifiers and expected checkpoint binding", () => {
    const expected = {
      principal: "prn_1",
      consumer: "reader.one",
      tenant: "tenant-a",
      destination: { id: "personal-1", kind: "personal" as const, authorized: true },
      bindingId: "bnd_1",
      plugin: "acme",
      package: "@example/acme",
      version: "1.0.0",
      source: "acme.audit",
      account: "work",
      credentialId: "cred_1",
      identity: { issuer: "https://id.example/tenant-a", subject: "quill:Ab:C" },
      manifestHash: H_A,
      consentHash: H_B,
      packageHash: H_C,
      grantId: "grn_1",
      grantRevision: 3,
      selection: { kind: "whole" as const },
      feedParameters: { feed: "jobs" },
      authorities: ["query:read"],
    }
    const withExpected = { ...query, expected }
    assert.equal(callCode(checkAuthorityEvidence(baseSource, withExpected, evidence(), NOW)), "ok")
    assert.equal(callCode(checkAuthorityEvidence(baseSource, withExpected, evidence({ tenant: "tenant-b" }), NOW)), "PERMISSION_DENIED")
    assert.equal(callCode(checkAuthorityEvidence(baseSource, withExpected, evidence({ bindingId: "bnd_2" }), NOW)), "PERMISSION_DENIED")
    assert.equal(callCode(checkAuthorityEvidence(baseSource, withExpected, evidence({ feedParameters: { feed: "other" } }), NOW)), "PERMISSION_DENIED")
    assert.equal(callCode(checkAuthorityEvidence(baseSource, withExpected, evidence({ authorities: [] }), NOW)), "PERMISSION_DENIED")
    assert.equal(callCode(checkAuthorityEvidence(baseSource, withExpected, evidence({ credentialId: "cred_2" }), NOW)), "PERMISSION_DENIED")
    assert.equal(callCode(checkAuthorityEvidence(baseSource, { ...withExpected, manifestHash: H_B }, evidence(), NOW)), "PERMISSION_DENIED")
  })
})

describe("plan checkpoints, cache, cursor and direct ingest", () => {
  test("beginReadPolicy returns a plan; omitted selection inherits and cache keys partition binding, request and viewer", async () => {
    const host = authorityHost([okEvidence()])
    const begun = await beginReadPolicy(policyRequest(host.host, { feed: { limit: 10, since: "2026-12-21T10:00:00.000Z" } }))
    assert.equal(begun.ok, true, begun.ok ? "" : begun.failure.message)
    if (!begun.ok) return
    assert.deepEqual(begun.value.selection, { kind: "whole" })
    assert.equal(host.queries[0]?.check, "preflight")
    const otherTenant = evidence({ tenant: "tenant-b" })
    const otherViewer = evidence({ principal: "prn_2" })
    const otherFeed = evidence({ feedParameters: { feed: "other" } })
    const plans: ReadPolicyPlan[] = [begun.value]
    const baseFeed = { limit: 10, since: "2026-12-21T10:00:00.000Z" }
    for (const [changed, feed] of [
      [otherTenant, baseFeed],
      [otherViewer, baseFeed],
      [otherFeed, baseFeed],
      [evidence(), { limit: 20, since: "2026-12-21T10:00:00.000Z" }],
    ] as const) {
      const next = await beginReadPolicy(policyRequest(authorityHost([okEvidence(changed)]).host, { feed }))
      assert.equal(next.ok, true, next.ok ? "" : next.failure.message)
      if (next.ok) plans.push(next.value)
    }
    const keys = new Set(plans.map((plan) => plan.cacheKey))
    assert.equal(keys.size, plans.length)
    assert.notEqual(begun.value.cursorBindingHash, cursorBindingHash({ ...cursorBindingOf(begun.value), tenant: "tenant-b" }))
  })

  test("verifyReadAt refuses revoked, narrowed or changed authority at dispatch and delivery", async () => {
    const begun = await beginReadPolicy(policyRequest(authorityHost([okEvidence()]).host))
    assert.equal(begun.ok, true, begun.ok ? "" : begun.failure.message)
    if (!begun.ok) return
    const revoked = authorityHost([{ ok: false, code: "PERMISSION_DENIED", what: "the grant was revoked", next: "Ask the person to grant it again." }])
    assert.equal(callCode(await verifyReadAt(revoked.host, begun.value, "dispatch", NOW)), "PERMISSION_DENIED")
    assert.equal(revoked.queries[0]?.check, "dispatch")
    assert.equal(revoked.queries[0]?.expected?.bindingId, "bnd_1")
    const narrowed = authorityHost([okEvidence(evidence({ grantRevision: 4 }))])
    assert.equal(callCode(await verifyReadAt(narrowed.host, begun.value, "delivery", NOW)), "PERMISSION_DENIED")
    const changedAudience = authorityHost([okEvidence(evidence({ destination: { id: "personal-1", kind: "personal", authorized: true, audiences: ["team-a"] } }))])
    assert.equal(callCode(await verifyReadAt(changedAudience.host, begun.value, "delivery", NOW)), "PERMISSION_DENIED")
    const changedAuthority = authorityHost([okEvidence(evidence({ authorities: [] }))])
    assert.equal(callCode(await verifyReadAt(changedAuthority.host, begun.value, "delivery", NOW)), "PERMISSION_DENIED")
    const expired = authorityHost([okEvidence(evidence({ expiresAt: "2026-12-22T09:00:00Z" }))])
    assert.equal(callCode(await verifyReadAt(expired.host, begun.value, "delivery", NOW)), "PERMISSION_DENIED")
  })

  test("cache hit checks its partition and current authority; a mismatched or revoked cache is never served", async () => {
    const begun = await beginReadPolicy(policyRequest(authorityHost([okEvidence()]).host))
    assert.equal(begun.ok, true, begun.ok ? "" : begun.failure.message)
    if (!begun.ok) return
    const host = authorityHost([okEvidence()])
    assert.equal(callCode(await verifyCachedRead(host.host, begun.value, begun.value.cacheKey, NOW)), "ok")
    assert.equal(host.queries[0]?.check, "cache")
    const wrongKey = `sha256:${"f".repeat(64)}`
    const noCall = authorityHost([okEvidence()])
    assert.equal(callCode(await verifyCachedRead(noCall.host, begun.value, wrongKey, NOW)), "PERMISSION_DENIED")
    assert.equal(noCall.queries.length, 0)
    const revoked = authorityHost([{ ok: false, code: "PERMISSION_DENIED", what: "the grant was revoked" }])
    assert.equal(callCode(await verifyCachedRead(revoked.host, begun.value, begun.value.cacheKey, NOW)), "PERMISSION_DENIED")
  })

  test("cursor records are bound to tenant, revision, consent, selection, identity and feed; expiry and foreign records refuse", async () => {
    const begun = await beginReadPolicy(policyRequest(authorityHost([okEvidence()]).host))
    assert.equal(begun.ok, true, begun.ok ? "" : begun.failure.message)
    if (!begun.ok) return
    const plan = begun.value
    const record = createCursorRecord(plan, "opaque-cursor-1", "2026-12-22T12:00:00Z")
    assert.equal(record.ok, true)
    if (!record.ok) return
    const binding = cursorBindingOf(plan)
    assert.equal(callCode(checkCursorRecord(binding, record.value, NOW)), "ok")
    const expired = createCursorRecord(plan, "opaque-cursor-1", "2026-12-22T09:00:00Z")
    assert.equal(expired.ok, true)
    if (expired.ok) {
      const checked = checkCursorRecord(binding, expired.value, NOW)
      assert.equal(callCode(checked), "CURSOR_EXPIRED")
      if (!checked.ok) assert.match(checked.failure.next, /Restart/)
    }
    const foreign = { ...record.value, bindingHash: cursorBindingHash({ ...binding, tenant: "tenant-b" }) }
    assert.equal(callCode(checkCursorRecord(binding, foreign, NOW)), "CURSOR_INVALID")
    const aliasReassigned = { ...binding, credentialId: "cred_2", identity: { issuer: "https://id.example/tenant-a", subject: "quill:Ab:C" } }
    assert.notEqual(cursorBindingHash(binding), cursorBindingHash(aliasReassigned))
    assert.equal(callCode(checkCursorRecord(binding, { ...record.value, bindingHash: cursorBindingHash(aliasReassigned) }, NOW)), "CURSOR_INVALID")
    assert.notEqual(cursorBindingHash(binding), cursorBindingHash({ ...binding, feedParameters: { feed: "other" } }))
    assert.notEqual(cursorBindingHash(binding), cursorBindingHash({ ...binding, grantRevision: 4 }))
    assert.notEqual(cursorBindingHash(binding), cursorBindingHash({ ...binding, consentHash: H_C }))
    assert.notEqual(cursorBindingHash(binding), cursorBindingHash({ ...binding, selection: { kind: "restricted", values: { x: ["1"] } } }))
    assert.notEqual(cursorBindingHash(binding), cursorBindingHash({ ...binding, identity: { issuer: "https://id.example/tenant-a", subject: "quill:ab:C" } }))

    const continuationBegun = await beginReadPolicy(policyRequest(authorityHost([okEvidence()]).host, { feed: { cursor: "opaque-cursor-1" } }))
    assert.equal(continuationBegun.ok, true, continuationBegun.ok ? "" : continuationBegun.failure.message)
    if (!continuationBegun.ok) return
    const continuation = continuationBegun.value
    const otherRecord = createCursorRecord(plan, "other-cursor")
    assert.equal(otherRecord.ok, true)
    if (!otherRecord.ok) return

    // Usable normal paths: first read with explicit nulls, and continuation with plan.feed.cursor exact match.
    const firstHost = authorityHost([okEvidence()])
    const firstCommit = await verifyCursorCommit({ authority: firstHost.host, plan, prior: null, expectedPriorCursor: null, next: record.value })
    assert.equal(firstCommit.ok, true, firstCommit.ok ? "" : firstCommit.failure.message)
    const commitHost = authorityHost([okEvidence()])
    const commit = await verifyCursorCommit({
      authority: commitHost.host,
      plan: continuation,
      prior: record.value,
      expectedPriorCursor: "opaque-cursor-1",
      next: record.value,
    })
    assert.equal(commit.ok, true, commit.ok ? "" : commit.failure.message)
    assert.equal(commitHost.queries[0]?.check, "cursor")

    // Near-positive: caller prior and expectation agree with each other but not with the actual cursor in plan.feed.
    const wrongReadCursor = await verifyCursorCommit({
      authority: authorityHost([okEvidence()]).host,
      plan: continuation,
      prior: otherRecord.value,
      expectedPriorCursor: "other-cursor",
      next: record.value,
    })
    assert.equal(callCode(wrongReadCursor), "CURSOR_INVALID")
    const continuationAsFirst = await verifyCursorCommit({
      authority: authorityHost([okEvidence()]).host,
      plan: continuation,
      prior: null,
      expectedPriorCursor: null,
      next: record.value,
    })
    assert.equal(callCode(continuationAsFirst), "CURSOR_INVALID")
    const firstAsContinuation = await verifyCursorCommit({
      authority: authorityHost([okEvidence()]).host,
      plan,
      prior: record.value,
      expectedPriorCursor: "opaque-cursor-1",
      next: record.value,
    })
    assert.equal(callCode(firstAsContinuation), "CURSOR_INVALID")
    const staleHost = authorityHost([okEvidence()])
    assert.equal(
      callCode(
        await verifyCursorCommit({
          authority: staleHost.host,
          plan: continuation,
          prior: record.value,
          expectedPriorCursor: "older-cursor",
          next: record.value,
        }),
      ),
      "CURSOR_INVALID",
    )
    const missingPrior = await verifyCursorCommit({
      authority: authorityHost([okEvidence()]).host,
      plan: continuation,
      prior: null,
      expectedPriorCursor: "opaque-cursor-1",
      next: record.value,
    })
    assert.equal(callCode(missingPrior), "CURSOR_INVALID")
    const unexpectedPrior = await verifyCursorCommit({
      authority: authorityHost([okEvidence()]).host,
      plan: continuation,
      prior: record.value,
      expectedPriorCursor: null,
      next: record.value,
    })
    assert.equal(callCode(unexpectedPrior), "CURSOR_INVALID")
    const omittedExpected = await verifyCursorCommit({
      authority: authorityHost([okEvidence()]).host,
      plan: continuation,
      prior: record.value,
      next: record.value,
    } as never)
    assert.equal(callCode(omittedExpected), "CURSOR_INVALID")
    const omittedPrior = await verifyCursorCommit({
      authority: authorityHost([okEvidence()]).host,
      plan: continuation,
      expectedPriorCursor: "opaque-cursor-1",
      next: record.value,
    } as never)
    assert.equal(callCode(omittedPrior), "CURSOR_INVALID")
    const revoked = await verifyCursorCommit({
      authority: authorityHost([{ ok: false, code: "PERMISSION_DENIED", what: "the grant was revoked" }]).host,
      plan: continuation,
      prior: record.value,
      expectedPriorCursor: "opaque-cursor-1",
      next: record.value,
    })
    assert.equal(callCode(revoked), "PERMISSION_DENIED")

    // Expiry is rechecked for both prior and next after the final async authority lookup with fresh host time.
    const far = evidence({ expiresAt: "2099-01-01T00:00:00Z" })
    const farBegun = await beginReadPolicy(policyRequest(authorityHost([okEvidence(far)]).host, { feed: { cursor: "opaque-cursor-1" } }))
    assert.equal(farBegun.ok, true, farBegun.ok ? "" : farBegun.failure.message)
    if (!farBegun.ok) return
    const priorExpiring = createCursorRecord(farBegun.value, "opaque-cursor-1", "2026-12-22T10:30:00Z")
    const priorLong = createCursorRecord(farBegun.value, "opaque-cursor-1", "2026-12-22T12:00:00Z")
    const nextExpiring = createCursorRecord(farBegun.value, "opaque-cursor-2", "2026-12-22T10:30:00Z")
    const nextLong = createCursorRecord(farBegun.value, "opaque-cursor-2", "2026-12-22T12:00:00Z")
    assert.equal(priorExpiring.ok && priorLong.ok && nextExpiring.ok && nextLong.ok, true)
    if (!priorExpiring.ok || !priorLong.ok || !nextExpiring.ok || !nextLong.ok) return
    const advancingHost = (): ReadAuthorityHost => {
      let current = Date.parse("2026-12-22T10:00:00Z")
      return {
        now: () => current,
        async resolve() {
          current = Date.parse("2026-12-22T11:00:00Z")
          return okEvidence(far)
        },
      }
    }
    const priorExpiredLate = await verifyCursorCommit({
      authority: advancingHost(),
      plan: farBegun.value,
      prior: priorExpiring.value,
      expectedPriorCursor: "opaque-cursor-1",
      next: nextLong.value,
    })
    assert.equal(callCode(priorExpiredLate), "CURSOR_EXPIRED")
    const nextExpiredLate = await verifyCursorCommit({
      authority: advancingHost(),
      plan: farBegun.value,
      prior: priorLong.value,
      expectedPriorCursor: "opaque-cursor-1",
      next: nextExpiring.value,
    })
    assert.equal(callCode(nextExpiredLate), "CURSOR_EXPIRED")
  })

  test("direct ingest binds provenance to the exact resolved request, subset, feed and page/account digest", async () => {
    const page = { source: "audit", account: "work", events: [], cursor: "c1", more: false, trust: "untrusted" }
    const request = {
      ...policyRequest(authorityHost([okEvidence()]).host),
      provenance: "host-issued-proof-1",
      binding: { bindingId: "bnd_1", grantId: "grn_1", grantRevision: 3, consentHash: H_B },
      page,
      pageAccount: "work",
    }
    const seq = authorityHost([okEvidence(), okEvidence()])
    const valid = await verifyDirectIngest({ ...request, authority: seq.host })
    assert.equal(valid.ok, true, valid.ok ? "" : valid.failure.message)
    if (valid.ok) assert.equal(valid.value.selection.kind, "whole")
    assert.deepEqual(seq.queries.map((entry) => entry.check), ["direct", "direct"])
    const first = seq.queries[0]!
    const second = seq.queries[1]!
    assert.equal(first.binding?.bindingId, "bnd_1")
    assert.deepEqual(second.selection, valid.ok ? valid.value.selection : undefined)
    assert.deepEqual(second.params, valid.ok ? valid.value.params : undefined)
    assert.deepEqual(second.feed, valid.ok ? valid.value.feed : undefined)
    assert.equal(second.bindingHash, valid.ok ? valid.value.cursorBindingHash : undefined)
    assert.equal(second.pageDigest, `sha256:${createHash("sha256").update(canonicalJson(page), "utf8").digest("hex")}`)
    assert.match(second.accountDigest ?? "", /^sha256:[0-9a-f]{64}$/)
    assert.match(second.provenanceDigest ?? "", /^sha256:[0-9a-f]{64}$/)
    assert.equal(second.expected?.bindingId, "bnd_1")

    // A host that verifies the token against its exact page/request digest refuses token reuse for another page.
    const tokenDigests = new Map<string, string>([["host-issued-proof-1", second.provenanceDigest!]])
    const verifier = authorityHost(() => {
      return okEvidence()
    })
    const verifyHost: ReadAuthorityHost = {
      now: () => NOW,
      async resolve(query) {
        verifier.queries.push(query)
        if (query.provenanceDigest !== undefined) {
          const expected = tokenDigests.get(query.provenance ?? "")
          if (expected === undefined || expected !== query.provenanceDigest) {
            return { ok: false, code: "PERMISSION_DENIED", what: "the provenance token is bound to another page or request" }
          }
        }
        return okEvidence()
      },
    }
    assert.equal(callCode(await verifyDirectIngest({ ...request, authority: verifyHost })), "ok")
    const otherPage = { ...page, events: [{ external_id: "e1" }] }
    assert.equal(callCode(await verifyDirectIngest({ ...request, authority: verifyHost, page: otherPage })), "PERMISSION_DENIED")
    assert.equal(callCode(await verifyDirectIngest({ ...request, authority: verifyHost, feed: { limit: 2 } })), "PERMISSION_DENIED")
    const otherParamsRequest = { ...request, authority: verifyHost, params: { extra: "1" } }
    // Unknown param is refused before any second host verification.
    assert.equal(callCode(await verifyDirectIngest(otherParamsRequest as never)), "SCHEMA_VIOLATION")

    const noProof = await verifyDirectIngest({
      ...request,
      authority: authorityHost([{ ok: false, code: "UNAVAILABLE", what: "direct provenance is unavailable", next: "Use the approved read path." }]).host,
    })
    assert.equal(callCode(noProof), "UNAVAILABLE")
    const wrongBinding = await verifyDirectIngest({ ...request, authority: authorityHost([okEvidence()]).host, binding: { ...request.binding, grantRevision: 4 } })
    assert.equal(callCode(wrongBinding), "PERMISSION_DENIED")
    const unsafeBinding = await verifyDirectIngest({
      ...request, authority: authorityHost([okEvidence()]).host,
      binding: { ...request.binding, grantRevision: Number.MAX_SAFE_INTEGER + 1 },
    })
    assert.equal(callCode(unsafeBinding), "SCHEMA_VIOLATION")
    const wrongAccount = await verifyDirectIngest({ ...request, authority: authorityHost([okEvidence()]).host, pageAccount: "personal" })
    assert.equal(callCode(wrongAccount), "ACCOUNT_MISMATCH")
    const pageAccountMismatch = await verifyDirectIngest({ ...request, authority: authorityHost([okEvidence()]).host, page: { ...page, account: "other" } })
    assert.equal(callCode(pageAccountMismatch), "ACCOUNT_MISMATCH")
    const missingPage = { ...request } as Record<string, unknown>
    delete missingPage["page"]
    assert.equal(callCode(await verifyDirectIngest(missingPage as never)), "SCHEMA_VIOLATION")
    const missingBinding = { ...request } as Record<string, unknown>
    delete missingBinding["binding"]
    assert.equal(callCode(await verifyDirectIngest(missingBinding as never)), "SCHEMA_VIOLATION")
    const noHost = { ...request } as Record<string, unknown>
    noHost["authority"] = undefined
    assert.equal(callCode(await verifyDirectIngest(noHost as never)), "UNAVAILABLE")
  })

  test("direct ingest snapshots mutable request values at entry", async () => {
    const page = { source: "audit", account: "work", events: [], cursor: "c1", more: false, trust: "untrusted" }
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const queries: ReadAuthorityQuery[] = []
    const host: ReadAuthorityHost = {
      now: () => NOW,
      async resolve(query) {
        queries.push(query)
        await gate
        return okEvidence()
      },
    }
    const request: DirectIngestRequest = {
      ...policyRequest(host),
      provenance: "host-issued-proof-1",
      binding: { bindingId: "bnd_1", grantId: "grn_1", grantRevision: 3, consentHash: H_B },
      page,
      feed: { limit: 1 },
    } as DirectIngestRequest
    const promise = verifyDirectIngest(request)
    ;(request as { page: unknown }).page = { ...page, events: [{ external_id: "mutated" }] }
    ;(request as { feed?: unknown }).feed = { limit: 99 }
    ;(request as { provenance: string }).provenance = "mutated-proof"
    release()
    const result = await promise
    assert.equal(result.ok, true, result.ok ? "" : result.failure.message)
    assert.equal(queries[0]?.provenance, "host-issued-proof-1")
  })

  test("fresh authority time is used for expiry even when host.now is absent and stale now is supplied", async () => {
    const expired = evidence({ expiresAt: "2000-01-01T00:00:00Z" })
    const host: ReadAuthorityHost = { resolve: async () => okEvidence(expired) }
    const stale = new Date("1999-01-01T00:00:00Z")
    const begun = await beginReadPolicy({
      source: baseSource,
      authority: host,
      plugin: "acme",
      package: "@example/acme",
      version: "1.0.0",
      manifestHash: H_A,
      consentHash: H_B,
      consumer: "reader.one",
      account: "work",
      grantId: "grn_1",
      context: { ...context, now: stale },
    })
    assert.equal(callCode(begun), "PERMISSION_DENIED")
    const future = evidence({ expiresAt: "2099-01-01T00:00:00Z" })
    const begunOk = await beginReadPolicy(policyRequest(authorityHost([okEvidence(future)]).host))
    assert.equal(begunOk.ok, true, begunOk.ok ? "" : begunOk.failure.message)
    if (!begunOk.ok) return
    assert.equal(callCode(await verifyReadAt(host, begunOk.value, "dispatch", stale)), "PERMISSION_DENIED")
    const record = createCursorRecord(begunOk.value, "c1")
    assert.equal(record.ok, true)
    if (!record.ok) return
    const currentForCursor = await verifyCursorCommit({
      authority: host,
      plan: begunOk.value,
      prior: null,
      expectedPriorCursor: null,
      next: record.value,
    })
    assert.equal(callCode(currentForCursor), "PERMISSION_DENIED")
  })

  test("expiry time is sampled after asynchronous authority resolution", async () => {
    const shortLived = evidence({ expiresAt: "2026-12-22T10:00:01Z" })
    let current = Date.parse("2026-12-22T10:00:00Z")
    const advancing: ReadAuthorityHost = {
      now: () => current,
      async resolve() {
        current += 5000
        return okEvidence(shortLived)
      },
    }
    assert.equal(callCode(await beginReadPolicy(policyRequest(advancing))), "PERMISSION_DENIED")
    const begun = await beginReadPolicy(policyRequest(authorityHost([okEvidence(shortLived)]).host))
    assert.equal(begun.ok, true, begun.ok ? "" : begun.failure.message)
    if (!begun.ok) return
    let checkpointNow = Date.parse("2026-12-22T10:00:00Z")
    const checkpointAdvancing: ReadAuthorityHost = {
      now: () => checkpointNow,
      async resolve() {
        checkpointNow += 5000
        return okEvidence(shortLived)
      },
    }
    assert.equal(callCode(await verifyReadAt(checkpointAdvancing, begun.value, "delivery", new Date("2026-12-22T09:00:00Z"))), "PERMISSION_DENIED")
  })

  test("preflight and checkpoints send immutable exact selector values and require explicit exact param proof", async () => {
    const selectorEvidence = evidence({
      source: "acme.selector",
      authorities: ["query:read", "limit:read"],
      authorisedParams: { query: "SELECT 1", limit: 25 },
    })
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const queries: ReadAuthorityQuery[] = []
    const gated: ReadAuthorityHost = {
      now: () => NOW,
      async resolve(query) {
        queries.push(query)
        await gate
        return okEvidence(selectorEvidence)
      },
    }
    const request = policyRequest(gated, {
      source: selectorSource,
      params: { query: "SELECT 1" },
      feed: { since: "2026-12-21T10:00:00.000Z", limit: 10, pick: ["a"] },
    }) as any
    const pending = beginReadPolicy(request)
    request.params.query = "SELECT 2"
    request.feed.limit = 99
    request.feed.pick.push("b")
    release()
    const begun = await pending
    assert.equal(begun.ok, true, begun.ok ? "" : begun.failure.message)
    if (!begun.ok) return
    assert.equal(queries.length, 1)
    assert.deepEqual(queries[0]?.params, { limit: 25, query: "SELECT 1" })
    assert.deepEqual(queries[0]?.selection, { kind: "whole" })
    assert.deepEqual(queries[0]?.feed, { since: "2026-12-21T10:00:00.000Z", limit: 10, pick: ["a"] })
    assert.deepEqual(queries[0]?.sourceInput, { source: "audit" })
    assert.deepEqual(begun.value.params, { limit: 25, query: "SELECT 1" })
    assert.deepEqual(begun.value.feed, { since: "2026-12-21T10:00:00.000Z", limit: 10, pick: ["a"] })
    assert.deepEqual(begun.value.sourceInput, { source: "audit" })
    assert.deepEqual(begun.value.authorisedParams, { query: "SELECT 1", limit: 25 })

    // A host mutating the query it was given cannot change the resolved plan.
    const mutating: ReadAuthorityHost = {
      now: () => NOW,
      async resolve(query) {
        ;(query.params as Record<string, unknown>)["query"] = "SELECT 2"
        ;(query.sourceInput as Record<string, unknown>)["source"] = "other"
        return okEvidence(selectorEvidence)
      },
    }
    const survived = await beginReadPolicy(policyRequest(mutating, { source: selectorSource, params: { query: "SELECT 1" } }))
    assert.equal(survived.ok, true, survived.ok ? "" : survived.failure.message)
    if (survived.ok) {
      assert.deepEqual(survived.value.params, { limit: 25, query: "SELECT 1" })
      assert.deepEqual(survived.value.sourceInput, { source: "audit" })
    }

    for (const [name, nextEvidence] of [
      ["stale capability list without proof", evidence({ source: "acme.selector", authorities: ["query:read", "limit:read"] })],
      ["wrong selector proof value", evidence({ source: "acme.selector", authorities: ["query:read", "limit:read"], authorisedParams: { query: "SELECT 2", limit: 25 } })],
      ["missing defaulted authority param proof", evidence({ source: "acme.selector", authorities: ["query:read", "limit:read"], authorisedParams: { query: "SELECT 1" } })],
      ["proof under another name", evidence({ source: "acme.selector", authorities: ["query:read", "limit:read"], authorisedParams: { query: "SELECT 1", other: 25 } })],
      ["missing capability", evidence({ source: "acme.selector", authorities: ["query:read"], authorisedParams: { query: "SELECT 1", limit: 25 } })],
    ] as const) {
      const host = authorityHost([okEvidence(nextEvidence)])
      const refused = await beginReadPolicy(policyRequest(host.host, { source: selectorSource, params: { query: "SELECT 1" } }))
      assert.equal(callCode(refused), "PERMISSION_DENIED", name)
      assert.equal(host.queries.length, 1, name)
      assert.deepEqual(host.queries[0]?.params, { limit: 25, query: "SELECT 1" }, name)
    }

    const checkpointHost = authorityHost([okEvidence(selectorEvidence)])
    assert.equal(callCode(await verifyReadAt(checkpointHost.host, begun.value, "dispatch")), "ok")
    const checkpointQuery = checkpointHost.queries[0]!
    assert.deepEqual(checkpointQuery.selection, begun.value.selection)
    assert.deepEqual(checkpointQuery.params, begun.value.params)
    assert.deepEqual(checkpointQuery.feed, begun.value.feed)
    assert.deepEqual(checkpointQuery.sourceInput, begun.value.sourceInput)
    assert.deepEqual(checkpointQuery.expected?.authorisedParams, { query: "SELECT 1", limit: 25 })

    for (const [name, nextEvidence] of [
      ["stale capability list at delivery", evidence({ source: "acme.selector", authorities: ["query:read", "limit:read"] })],
      ["different selector at delivery", evidence({ source: "acme.selector", authorities: ["query:read", "limit:read"], authorisedParams: { query: "SELECT 2", limit: 25 } })],
      ["removed capability at dispatch", evidence({ source: "acme.selector", authorities: ["limit:read"], authorisedParams: { query: "SELECT 1", limit: 25 } })],
    ] as const) {
      const host = authorityHost([okEvidence(nextEvidence)])
      assert.equal(callCode(await verifyReadAt(host.host, begun.value, "delivery")), "PERMISSION_DENIED", name)
    }
    const tampered = JSON.parse(JSON.stringify(begun.value)) as ReadPolicyPlan
    ;(tampered.params as Record<string, unknown>)["query"] = "SELECT 2"
    const tamperHost = authorityHost([okEvidence(selectorEvidence)])
    assert.equal(callCode(await verifyReadAt(tamperHost.host, tampered, "dispatch")), "PERMISSION_DENIED")
    assert.equal(tamperHost.queries.length, 0)

    // A source with no supplied or defaulted authority-bound param keeps one preflight call and sends exact values.
    const noAuthorityHost = authorityHost([okEvidence(evidence({ source: "acme.files", selection: filesGrant, authorities: [] }))])
    const noAuthority = await beginReadPolicy(policyRequest(noAuthorityHost.host, {
      source: filesSource,
      selection: filesGrant,
      params: allParams(),
    }))
    assert.equal(noAuthority.ok, true, noAuthority.ok ? "" : noAuthority.failure.message)
    assert.equal(noAuthorityHost.queries.length, 1)
    assert.deepEqual(noAuthorityHost.queries[0]?.params, { fileId: "f-001", folder: ["F1", "F2"], sql: "SELECT 1" })
    assert.deepEqual(noAuthorityHost.queries[0]?.selection, filesGrant)
    assert.deepEqual(noAuthorityHost.queries[0]?.feed, {})
    assert.deepEqual(noAuthorityHost.queries[0]?.sourceInput, {})
  })

  test("direct ingest sends exact selector values to the host and requires exact proof at both checks", async () => {
    const page = { source: "audit", account: "work", events: [], cursor: "c1", more: false, trust: "untrusted" }
    const selectorEvidence = evidence({
      source: "acme.selector",
      authorities: ["query:read", "limit:read"],
      authorisedParams: { query: "SELECT 1", limit: 25 },
    })
    const base = {
      ...policyRequest(authorityHost([okEvidence()]).host, { source: selectorSource, params: { query: "SELECT 1" } }),
      provenance: "host-issued-proof-selector",
      binding: { bindingId: "bnd_1", grantId: "grn_1", grantRevision: 3, consentHash: H_B },
      page,
      pageAccount: "work",
      feed: { limit: 1 },
    }
    const validSeq = authorityHost([okEvidence(selectorEvidence), okEvidence(selectorEvidence)])
    const valid = await verifyDirectIngest({ ...base, authority: validSeq.host })
    assert.equal(valid.ok, true, valid.ok ? "" : valid.failure.message)
    assert.equal(validSeq.queries.length, 2)
    for (const query of validSeq.queries) {
      assert.deepEqual(query.selection, { kind: "whole" })
      assert.deepEqual(query.params, { limit: 25, query: "SELECT 1" })
      assert.deepEqual(query.feed, { limit: 1 })
      assert.deepEqual(query.sourceInput, { source: "audit" })
    }
    assert.deepEqual(validSeq.queries[1]?.expected?.authorisedParams, { query: "SELECT 1", limit: 25 })

    for (const [name, nextEvidence] of [
      ["stale capability list only", evidence({ source: "acme.selector", authorities: ["query:read", "limit:read"] })],
      ["wrong selector proof", evidence({ source: "acme.selector", authorities: ["query:read", "limit:read"], authorisedParams: { query: "SELECT 2", limit: 25 } })],
      ["missing defaulted proof", evidence({ source: "acme.selector", authorities: ["query:read", "limit:read"], authorisedParams: { query: "SELECT 1" } })],
    ] as const) {
      const host = authorityHost([okEvidence(nextEvidence)])
      const refused = await verifyDirectIngest({ ...base, authority: host.host })
      assert.equal(callCode(refused), "PERMISSION_DENIED", name)
      assert.equal(host.queries.length, 1, name)
    }
    const changedSecond = authorityHost([
      okEvidence(selectorEvidence),
      okEvidence(evidence({ source: "acme.selector", authorities: ["query:read", "limit:read"], authorisedParams: { query: "SELECT 1", limit: 26 } })),
    ])
    assert.equal(callCode(await verifyDirectIngest({ ...base, authority: changedSecond.host })), "PERMISSION_DENIED")
    const beforeHost = authorityHost([okEvidence(selectorEvidence)])
    assert.equal(callCode(await verifyDirectIngest({ ...base, authority: beforeHost.host, params: { query: "SELECT 1", extra: "x" } })), "SCHEMA_VIOLATION")
    assert.equal(beforeHost.queries.length, 0)
  })

  test("standalone preflight and direct ingest centralise fixed input collisions before authority lookup", async () => {
    const page = { source: "messages", account: "work", events: [], cursor: "c1", more: false, trust: "untrusted" }
    const eventSource = (fixed: Record<string, unknown>): ReadPolicySource => ({
      ...baseSource,
      id: "acme.events",
      kind: "events",
      method: "events_list",
      input: { source: "messages", ...fixed },
      private: false,
      category: "work",
      operations: ["events.list"],
    })
    const eventEvidence = evidence({ source: "acme.events", selection: { kind: "whole" }, authorities: [] })
    const feedCases: [string, unknown][] = [
      ["since", "2026-12-21T10:00:00.000Z"],
      ["cursor", "c1"],
      ["limit", 5],
      ["thumbnails", true],
    ]
    for (const [key, value] of feedCases) {
      const source = eventSource({ [key]: "fixed" })
      const feed = { [key]: value }
      const preflightHost = authorityHost([okEvidence(eventEvidence)])
      const preflight = await beginReadPolicy(policyRequest(preflightHost.host, { source, feed }))
      assert.equal(callCode(preflight), "SCHEMA_VIOLATION", `preflight ${key}`)
      assert.equal(preflightHost.queries.length, 0, `preflight ${key}`)
      const directHost = authorityHost([okEvidence(eventEvidence), okEvidence(eventEvidence)])
      const direct = await verifyDirectIngest({
        ...policyRequest(directHost.host, { source, feed }),
        provenance: "host-issued-proof-1",
        binding: { bindingId: "bnd_1", grantId: "grn_1", grantRevision: 3, consentHash: H_B },
        page,
        pageAccount: "work",
      })
      assert.equal(callCode(direct), "SCHEMA_VIOLATION", `direct ${key}`)
      assert.equal(directHost.queries.length, 0, `direct ${key}`)
    }

    const snapshotCollisions: [ReadPolicySource, Record<string, unknown>][] = [
      [{ ...baseSource, input: { account: "fixed" } }, {}],
      [{ ...baseSource, input: { scope: "fixed" } }, {}],
      [
        {
          ...baseSource,
          input: { project: "fixed" },
          scope: { describe: "Project.", keys: [{ key: "project", kind: "scalar", describe: "Project id." }] },
          params: { project: { schema: { type: "string" }, default: "p1", binding: { kind: "scope", key: "project" } } },
        },
        {},
      ],
      [
        {
          ...baseSource,
          input: { project: "fixed" },
          scope: { describe: "Project.", keys: [{ key: "project", kind: "scalar", describe: "Project id." }] },
          params: { project: { schema: { type: "string" }, binding: { kind: "scope", key: "project" } } },
        },
        { project: "p1" },
      ],
    ]
    for (const [source, params] of snapshotCollisions) {
      const preflightHost = authorityHost([okEvidence()])
      const preflight = await beginReadPolicy(policyRequest(preflightHost.host, { source, ...(Object.keys(params).length === 0 ? {} : { params }) }))
      assert.equal(callCode(preflight), "SCHEMA_VIOLATION")
      assert.equal(preflightHost.queries.length, 0)
      const directHost = authorityHost([okEvidence(), okEvidence()])
      const direct = await verifyDirectIngest({
        ...policyRequest(directHost.host, { source, ...(Object.keys(params).length === 0 ? {} : { params }) }),
        provenance: "host-issued-proof-1",
        binding: { bindingId: "bnd_1", grantId: "grn_1", grantRevision: 3, consentHash: H_B },
        page: { ...page, account: "work", source: "audit" },
        pageAccount: "work",
      })
      assert.equal(callCode(direct), "SCHEMA_VIOLATION")
      assert.equal(directHost.queries.length, 0)
    }

    const safeSource = eventSource({})
    const safeFeed = { since: "2026-12-21T10:00:00.000Z", cursor: "c1", limit: 5, thumbnails: true }
    const safeHost = authorityHost([okEvidence(eventEvidence)])
    const safePreflight = await beginReadPolicy(policyRequest(safeHost.host, { source: safeSource, feed: safeFeed }))
    assert.equal(safePreflight.ok, true, safePreflight.ok ? "" : safePreflight.failure.message)
    if (safePreflight.ok) assert.deepEqual(safePreflight.value.feed, safeFeed)
    assert.equal(safeHost.queries.length, 1)
    assert.deepEqual(safeHost.queries[0]?.feed, safeFeed)
    assert.deepEqual(safeHost.queries[0]?.sourceInput, { source: "messages" })
    const safeDirectHost = authorityHost([okEvidence(eventEvidence), okEvidence(eventEvidence)])
    const safeDirect = await verifyDirectIngest({
      ...policyRequest(safeDirectHost.host, { source: safeSource, feed: safeFeed }),
      provenance: "host-issued-proof-1",
      binding: { bindingId: "bnd_1", grantId: "grn_1", grantRevision: 3, consentHash: H_B },
      page,
      pageAccount: "work",
    })
    assert.equal(safeDirect.ok, true, safeDirect.ok ? "" : safeDirect.failure.message)
    assert.equal(safeDirectHost.queries.length, 2)
    for (const query of safeDirectHost.queries) {
      assert.deepEqual(query.feed, safeFeed)
      assert.deepEqual(query.sourceInput, { source: "messages" })
    }
  })
})

describe("read helper and broker integration", () => {
  const checked = checkManifest(manifest())
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  const demo = installed(checked.value)
  const ana = "ana@example.com"
  const manifestSource = demo.manifest.sources.find((entry: any) => entry.id === "demo.channels")!
  const demoSource: ReadPolicySource = {
    ...baseSource,
    id: manifestSource.id,
    kind: "snapshot",
    method: manifestSource.method,
    private: manifestSource.private,
    category: manifestSource.category,
    operations: manifestSource.operations,
    cost: manifestSource.cost,
    output: manifestSource.output,
  }
  const demoEvidence = evidence({
    plugin: "demo",
    package: demo.package,
    version: demo.version,
    source: "demo.channels",
    account: ana,
    manifestHash: demo.hash,
    consentHash: manifestConsentHash(demo.manifest),
    packageHash: H_C,
    destination: { id: "personal-1", kind: "personal" as const, authorized: true },
    selection: { kind: "whole" },
    feedParameters: {},
    authorities: [],
  })
  const grant: Grant = { consumer: "reader.one", source: "demo.channels", account: ana, manifestHash: demo.hash }
  const snapshot = { source: "channels", account: ana, data: { items: [{ id: "n1", text: "One" }], editable: false }, asOf: "2026-12-22T09:41:00Z", trust: "untrusted" }

  function hostWith(authority: ReadAuthorityHost, answer: unknown = snapshot, accounts: readonly string[] = [ana], plugin = "demo", metadata?: import("../src/read-policy.ts").ReadPolicyHost["metadata"]) {
    const calls: { method: string; input: Readonly<Record<string, unknown>>; rules: readonly PermissionRule[] }[] = []
    let statuses = 0
    let opens = 0
    let closes = 0
    const sessions = new Map<string, readonly PermissionRule[]>()
    const host: ReadHost = {
      policy: { authority, ...(metadata === undefined ? {} : { metadata }) },
      async openSession({ rules }) {
        opens += 1
        const sessionID = `ses_${sessions.size + 1}`
        sessions.set(sessionID, rules)
        return { sessionID, close: async () => void closes++ }
      },
      async status() {
        statuses += 1
        return { name: "demo", accounts: accounts.map((alias) => ({ alias })) }
      },
      async call({ method, sessionID, input }) {
        const rules = sessions.get(sessionID)!
        calls.push({ method, input, rules })
        assert.equal(evaluate(rules, `${plugin}.${method}`, "*"), "allow")
        return answer
      },
    }
    return { host, calls, statuses: () => statuses, opens: () => opens, closes: () => closes }
  }

  const requestFor = (extra: Partial<ReadRequest> = {}): ReadRequest => ({
    installed: demo,
    source: "demo.channels",
    consumer: "reader.one",
    grant,
    policy: { grantId: "grn_1", destinationId: "personal-1" },
    context,
    ...extra,
  })

  test("a policy read checks preflight, dispatch after setup and delivery and delivers the checked answer", async () => {
    const seq = authorityHost([okEvidence(demoEvidence)])
    const fake = hostWith(seq.host)
    const outcome = await read(fake.host, requestFor())
    assert.equal(outcome.ok, true, outcome.ok ? "" : outcome.failure.message)
    if (outcome.ok && outcome.kind === "snapshot") assert.deepEqual(outcome.snapshot.data, { items: [{ id: "n1", text: "One" }], editable: false })
    assert.equal(fake.calls.length, 1)
    assert.equal(fake.statuses(), 1)
    assert.equal(fake.opens(), 1)
    assert.equal(fake.closes(), 1)
    assert.deepEqual(seq.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch", "delivery"])
  })

  test("preflight and dispatch refusals reach no status or provider call; delivery refusal delivers nothing", async () => {
    const preflight = authorityHost([{ ok: false, code: "PERMISSION_DENIED", what: "the grant was revoked", next: "Ask the person to grant it again." }])
    const noProvider = hostWith(preflight.host)
    const refusedBefore = await read(noProvider.host, requestFor())
    assert.equal(callCode(refusedBefore), "PERMISSION_DENIED")
    assert.equal(noProvider.calls.length, 0)
    assert.equal(noProvider.statuses(), 0)

    const dispatch = authorityHost([okEvidence(demoEvidence), { ok: false, code: "PERMISSION_DENIED", what: "authority expired at dispatch" }])
    const noCall = hostWith(dispatch.host)
    const refusedDispatch = await read(noCall.host, requestFor())
    assert.equal(callCode(refusedDispatch), "PERMISSION_DENIED")
    assert.equal(noCall.calls.length, 0)
    assert.equal(noCall.statuses(), 0)

    const lateDispatch = authorityHost([okEvidence(demoEvidence), okEvidence(demoEvidence), { ok: false, code: "PERMISSION_DENIED", what: "authority expired after session setup" }])
    const noLateCall = hostWith(lateDispatch.host)
    const refusedAfterSetup = await read(noLateCall.host, requestFor())
    assert.equal(callCode(refusedAfterSetup), "PERMISSION_DENIED")
    assert.equal(noLateCall.calls.length, 0)
    assert.equal(noLateCall.statuses(), 1)
    assert.equal(noLateCall.opens(), 1)
    assert.equal(noLateCall.closes(), 1)
    assert.deepEqual(lateDispatch.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch"])

    const delivery = authorityHost([okEvidence(demoEvidence), okEvidence(demoEvidence), okEvidence(demoEvidence), { ok: false, code: "PERMISSION_DENIED", what: "authority revoked before delivery" }])
    const called = hostWith(delivery.host)
    const refusedLate = await read(called.host, requestFor())
    assert.equal(callCode(refusedLate), "PERMISSION_DENIED")
    assert.equal(called.calls.length, 1)
    assert.equal(called.statuses(), 1)
    assert.equal(called.calls[0]?.input["account"], ana)
    assert.deepEqual(delivery.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch", "delivery"])
  })

  test("source policy refuses shared private/unclassified before calling host status or provider", async () => {
    const sharedEvidence = evidence({
      ...demoEvidence,
      destination: { id: "shared-1", kind: "shared", authorized: true, audiences: ["team-a"] },
    })
    const shared = (() => {
      const checkedShared = checkManifest(
        manifest((value) => {
          value.sources[1].private = true
        }),
      )
      assert.equal(checkedShared.ok, true, checkedShared.ok ? "" : checkedShared.problems.join("\n"))
      if (!checkedShared.ok) throw new Error("fixture")
      return installed(checkedShared.value)
    })()
    const authority = authorityHost([okEvidence(sharedEvidence)])
    const fake = hostWith(authority.host)
    const outcome = await read(fake.host, {
      installed: shared,
      source: "demo.channels",
      consumer: "reader.one",
      grant: { ...grant, manifestHash: shared.hash },
      policy: { grantId: "grn_1", destinationId: "shared-1" },
      context,
    })
    assert.equal(callCode(outcome), "PERMISSION_DENIED")
    assert.equal(fake.calls.length, 0)
    assert.equal(fake.statuses(), 0)
  })

  test("a policy read refuses missing or forged policy before transport and snapshots mutable request values at entry", async () => {
    const seq = authorityHost([okEvidence(demoEvidence)])
    const fake = hostWith(seq.host)
    const missing = await read(fake.host, { ...requestFor(), policy: undefined } as never)
    assert.equal(callCode(missing), "PERMISSION_DENIED")
    assert.equal(fake.statuses(), 0)
    assert.equal(fake.opens(), 0)
    assert.equal(fake.calls.length, 0)
    const forged = await read(fake.host, { ...requestFor(), policy: { ...requestFor().policy, authority: authorityHost([okEvidence(demoEvidence)]).host } } as never)
    assert.equal(callCode(forged), "PERMISSION_DENIED")
    assert.equal(fake.calls.length, 0)
    const noHostPolicy = await read({ ...fake.host, policy: undefined } as never, requestFor())
    assert.equal(callCode(noHostPolicy), "PERMISSION_DENIED")
    assert.equal(fake.calls.length, 0)

    const mutable = requestFor({ pick: ["items[].text"] })
    const pending = read(fake.host, mutable)
    ;(mutable as { pick?: readonly string[] }).pick = ["items"]
    ;(mutable as { grant: Grant }).grant = { ...grant, consumer: "other" }
    ;(mutable.policy as { grantId: string }).grantId = "grn_mutated"
    const outcome = await pending
    assert.equal(outcome.ok, true, outcome.ok ? "" : outcome.failure.message)
    if (outcome.ok && outcome.kind === "snapshot") assert.deepEqual(outcome.snapshot.data, { items: [{ text: "One" }] })
    assert.equal(seq.queries[0]?.grantId, "grn_1")
    assert.equal(seq.queries[0]?.consumer, "reader.one")
  })

  test("broker policy reads partition cached results, check cache and delivery, and never fall back on policy refusal", async () => {
    const seen: BrokerRequest[] = []
    const seq = authorityHost([okEvidence(demoEvidence)])
    const fake = hostWith(seq.host)
    const transport = async (request: BrokerRequest): Promise<BrokerAnswer> => {
      seen.push(request)
      assert.equal(isBrokerRequest(request), true)
      return { offered: true, ok: true, value: snapshot, cached: true, cacheKey: request.cacheKey! }
    }
    const reader = sourceReader({ host: fake.host, broker: transport })
    const outcome = await reader.read(requestFor())
    assert.equal(outcome.ok, true, outcome.ok ? "" : outcome.failure.message)
    assert.equal(outcome.via, "broker")
    assert.equal(outcome.cached, true)
    assert.equal(seen[0]?.grantId, "grn_1")
    assert.deepEqual(seen[0]?.selection, { kind: "whole" })
    assert.match(seen[0]?.cacheKey ?? "", /^sha256:[0-9a-f]{64}$/)
    assert.equal(fake.calls.length, 0)
    assert.deepEqual(seq.queries.map((entry) => entry.check), ["preflight", "dispatch", "cache", "delivery"])

    const wrongKeySeq = authorityHost([okEvidence(demoEvidence), okEvidence(demoEvidence)])
    const wrongKey = sourceReader({
      host: hostWith(wrongKeySeq.host).host,
      broker: async () => ({ offered: true, ok: true, value: snapshot, cached: true, cacheKey: `sha256:${"9".repeat(64)}` }),
    })
    const wrong = await wrongKey.read(requestFor())
    assert.equal(callCode(wrong), "PERMISSION_DENIED")
    assert.equal(wrongKeySeq.queries.length, 2)

    const revokedSeq = authorityHost([okEvidence(demoEvidence), okEvidence(demoEvidence), { ok: false, code: "PERMISSION_DENIED", what: "revoked at cache" }])
    const revoked = await sourceReader({
      host: hostWith(revokedSeq.host).host,
      broker: async (request) => ({ offered: true, ok: true, value: snapshot, cached: true, cacheKey: request.cacheKey! }),
    }).read(requestFor())
    assert.equal(callCode(revoked), "PERMISSION_DENIED")
    assert.equal(revokedSeq.queries.map((entry) => entry.check).join(","), "preflight,dispatch,cache")

    const refusalSeq = authorityHost([okEvidence(demoEvidence)])
    const embeddedHost = hostWith(refusalSeq.host)
    const refused = await sourceReader({
      host: embeddedHost.host,
      broker: async () => ({ offered: true, ok: false, code: "PERMISSION_DENIED", message: "PERMISSION_DENIED: the broker refused. Next step: Ask the person." }),
    }).read(requestFor())
    assert.equal(callCode(refused), "PERMISSION_DENIED")
    assert.equal(refused.via, "broker")
    assert.equal(embeddedHost.calls.length, 0)
    assert.equal(embeddedHost.statuses(), 0)

    const throwSeq = authorityHost([okEvidence(demoEvidence)])
    const throwHost = hostWith(throwSeq.host)
    const thrown = await sourceReader({
      host: throwHost.host,
      broker: async () => {
        throw new Error("broker transport failed")
      },
    }).read(requestFor())
    assert.equal(thrown.ok, false)
    assert.equal(thrown.via, "broker")
    assert.equal(throwHost.calls.length, 0)
    assert.equal(throwHost.statuses(), 0)

    const malformedSeq = authorityHost([okEvidence(demoEvidence)])
    const malformedHost = hostWith(malformedSeq.host)
    const malformed = await sourceReader({
      host: malformedHost.host,
      broker: async () => ({ offered: "yes" }) as never,
    }).read(requestFor())
    assert.equal(malformed.ok, false)
    assert.equal(malformed.via, "broker")
    assert.equal(malformedHost.calls.length, 0)
    assert.equal(malformedHost.statuses(), 0)

    const fallbackSeq = authorityHost([okEvidence(demoEvidence), okEvidence(demoEvidence), okEvidence(demoEvidence), okEvidence(demoEvidence), okEvidence(demoEvidence), okEvidence(demoEvidence)])
    const fallbackHost = hostWith(fallbackSeq.host)
    const fallback = await sourceReader({
      host: fallbackHost.host,
      broker: async () => ({ offered: false }),
    }).read(requestFor())
    assert.equal(fallback.ok, true, fallback.ok ? "" : fallback.failure.message)
    assert.equal(fallback.via, "embedded")
    assert.equal(fallbackHost.calls.length, 1)
    assert.equal(fallbackHost.statuses(), 1)
    assert.deepEqual(fallbackSeq.queries.map((entry) => entry.check), ["preflight", "dispatch", "preflight", "dispatch", "dispatch", "delivery"])

    const fallbackRevokedSeq = authorityHost([okEvidence(demoEvidence), okEvidence(demoEvidence), { ok: false, code: "PERMISSION_DENIED", what: "revoked before embedded preflight" }])
    const fallbackRevokedHost = hostWith(fallbackRevokedSeq.host)
    const revokedFallback = await sourceReader({
      host: fallbackRevokedHost.host,
      broker: async () => ({ offered: false }),
    }).read(requestFor())
    assert.equal(callCode(revokedFallback), "PERMISSION_DENIED")
    assert.equal(fallbackRevokedHost.calls.length, 0)
    assert.equal(fallbackRevokedHost.statuses(), 0)
    assert.equal(fallbackRevokedSeq.queries.length, 3)
  })

  test("sourceReader snapshots mutable request values at entry", async () => {
    const seen: BrokerRequest[] = []
    const seq = authorityHost([okEvidence(demoEvidence)])
    const fake = hostWith(seq.host)
    const mutable = requestFor({ pick: ["items[].text"] })
    const reader = sourceReader({
      host: fake.host,
      broker: async (request) => {
        seen.push(request)
        return { offered: true, ok: true, value: snapshot }
      },
    })
    const pending = reader.read(mutable)
    ;(mutable as { pick?: readonly string[] }).pick = ["items"]
    ;(mutable as { grant: Grant }).grant = { ...grant, consumer: "other" }
    ;(mutable.policy as { grantId: string }).grantId = "grn_mutated"
    const outcome = await pending
    assert.equal(outcome.ok, true, outcome.ok ? "" : outcome.failure.message)
    assert.equal(seen[0]?.grantId, "grn_1")
    assert.deepEqual(seen[0]?.pick, ["items[].text"])
    assert.equal(seq.queries[0]?.consumer, "reader.one")
  })

  test("broker transport carries resolved params, since time, selection, thumbnails and pick, and pick partitions cache", async () => {
    const snapshotManifest = checkManifest(
      manifest((value) => {
        value.sources[1].params = {
          sql: { type: "string", binding: { kind: "authority", capability: "q" } },
          owner: { type: "string", me: true },
        }
      }),
    )
    assert.equal(snapshotManifest.ok, true, snapshotManifest.ok ? "" : snapshotManifest.problems.join("\n"))
    if (!snapshotManifest.ok) return
    const custom = installed(snapshotManifest.value)
    const customEvidence = evidence({
      ...demoEvidence,
      manifestHash: custom.hash,
      consentHash: manifestConsentHash(custom.manifest),
      authorities: ["q"],
      authorisedParams: { sql: "SELECT 1" },
    })
    const seen: BrokerRequest[] = []
    const seq = authorityHost([okEvidence(customEvidence)])
    const fake = hostWith(seq.host, snapshot, [ana], "demo")
    const customGrant: Grant = { ...grant, manifestHash: custom.hash }
    const reader = sourceReader({
      host: fake.host,
      broker: async (request) => {
        seen.push(request)
        return { offered: true, ok: true, value: snapshot }
      },
    })
    const first = await reader.read({
      installed: custom,
      source: "demo.channels",
      consumer: "reader.one",
      grant: customGrant,
      policy: { grantId: "grn_1", destinationId: "personal-1", selection: { kind: "whole" } },
      params: { sql: "SELECT 1", owner: "$me" },
      pick: ["items[].text"],
      context,
    })
    assert.equal(first.ok, true, first.ok ? "" : first.failure.message)
    assert.deepEqual(seen[0]?.params, { owner: "mailto:ana@example.org", sql: "SELECT 1" })
    assert.deepEqual(seen[0]?.selection, { kind: "whole" })
    assert.deepEqual(seen[0]?.pick, ["items[].text"])
    const keyOne = seen[0]!.cacheKey
    assert.equal(isBrokerRequest(seen[0]), true)
    const seenTwo: BrokerRequest[] = []
    const seqTwo = authorityHost([okEvidence(customEvidence)])
    const fakeTwo = hostWith(seqTwo.host, snapshot, [ana], "demo")
    const readerTwo = sourceReader({
      host: fakeTwo.host,
      broker: async (request) => {
        seenTwo.push(request)
        return { offered: true, ok: true, value: snapshot }
      },
    })
    const second = await readerTwo.read({
      installed: custom,
      source: "demo.channels",
      consumer: "reader.one",
      grant: customGrant,
      policy: { grantId: "grn_1", destinationId: "personal-1", selection: { kind: "whole" } },
      params: { sql: "SELECT 1", owner: "$me" },
      pick: ["items"],
      context,
    })
    assert.equal(second.ok, true, second.ok ? "" : second.failure.message)
    assert.notEqual(seenTwo[0]?.cacheKey, keyOne)

    const page = { source: "messages", account: ana, owner: { id: `mailto:${ana}`, label: ana }, events: [], cursor: "c1", more: false, trust: "untrusted" }
    const eventEvidence = evidence({
      ...demoEvidence,
      source: "demo.messages",
      selection: { kind: "whole" },
    })
    const eventSeen: BrokerRequest[] = []
    const eventSeq = authorityHost([okEvidence(eventEvidence)])
    const eventFake = hostWith(eventSeq.host, page)
    const eventReader = sourceReader({
      host: eventFake.host,
      broker: async (request) => {
        eventSeen.push(request)
        return { offered: true, ok: true, value: page }
      },
    })
    const eventOutcome = await eventReader.read({
      installed: demo,
      source: "demo.messages",
      consumer: "reader.one",
      grant: { consumer: "reader.one", source: "demo.messages", account: ana, manifestHash: demo.hash },
      policy: { grantId: "grn_1", destinationId: "personal-1", selection: { kind: "whole" } },
      since: "-1d",
      limit: 50,
      thumbnails: true,
      context,
    })
    assert.equal(eventOutcome.ok, true, eventOutcome.ok ? "" : eventOutcome.failure.message)
    assert.equal(eventSeen[0]?.since, "2026-12-21T10:00:00.000Z")
    assert.equal(eventSeen[0]?.limit, 50)
    assert.equal(eventSeen[0]?.thumbnails, true)
    assert.deepEqual(eventSeen[0]?.selection, { kind: "whole" })
    assert.equal(isBrokerRequest(eventSeen[0]), true)
  })

  test("a policy read runs against the shared v2 capabilities and hashes fixture", async () => {
    const capabilities = JSON.parse(readFileSync(new URL("../fixtures/v2/capabilities.json", import.meta.url), "utf8"))
    const rows = JSON.parse(readFileSync(new URL("../fixtures/v2/hashes.json", import.meta.url), "utf8"))
    const base = rows.find((row: { name: string }) => row.name === "base")
    const checkedCapabilities = checkManifest(capabilities)
    assert.equal(checkedCapabilities.ok, true, checkedCapabilities.ok ? "" : checkedCapabilities.problems.join("\n"))
    if (!checkedCapabilities.ok) return
    const glyph = {
      package: "@example/glyph",
      version: "1.0.0",
      directory: "/tmp/glyph",
      manifest: checkedCapabilities.value,
      hash: manifestHash(capabilities),
    }
    assert.equal(glyph.hash, base.manifestHash)
    const glyphSource = glyph.manifest.sources.find((entry: any) => entry.id === "glyph.notes")!
    const glyphPolicySource = compileReadPolicySource(glyphSource)
    assert.equal(glyphPolicySource.ok, true, glyphPolicySource.ok ? "" : glyphPolicySource.failure.message)
    if (!glyphPolicySource.ok) return
    assert.equal(glyphPolicySource.value.private, true)
    assert.equal(glyphPolicySource.value.category, "document")
    const glyphEvidence = evidence({
      plugin: "glyph",
      package: "@example/glyph",
      version: "1.0.0",
      source: "glyph.notes",
      account: "work",
      manifestHash: base.manifestHash,
      consentHash: base.consentHash,
      packageHash: H_C,
      grantId: "grn_glyph",
      destination: { id: "personal-1", kind: "personal" as const, authorized: true },
      selection: { kind: "whole" },
      feedParameters: {},
      authorities: [],
      identity: { issuer: "https://id.example/A", subject: "Ab:C" },
      tenant: "A",
    })
    const glyphGrant: Grant = { consumer: "reader.one", source: "glyph.notes", account: "work", manifestHash: glyph.hash }
    const listAnswer = { source: "notes", account: "work", data: { items: [{ id: "n1", text: "One", done: false }], editable: false }, asOf: "2026-12-22T09:41:00Z", trust: "untrusted" }
    const seq = authorityHost([okEvidence(glyphEvidence)])
    const fake = hostWith(seq.host, listAnswer, ["work"], "glyph")
    const outcome = await read(fake.host, {
      installed: glyph as never,
      source: "glyph.notes",
      consumer: "reader.one",
      grant: glyphGrant,
      policy: { grantId: "grn_glyph", destinationId: "personal-1" },
      context,
    })
    assert.equal(outcome.ok, true, outcome.ok ? "" : outcome.failure.message)
    assert.equal(fake.calls.length, 1)
    assert.equal(fake.calls[0]?.method, "list")
    assert.deepEqual(seq.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch", "delivery"])
  })

  test("read policy rejects legacy scope and accepts a bound cursor only when its record matches the current binding", async () => {
    const authority = authorityHost([okEvidence(demoEvidence)])
    const legacy = await read(hostWith(authority.host).host, requestFor({ scope: { channels: ["C1"] } }))
    assert.equal(callCode(legacy), "SCHEMA_VIOLATION")

    const eventsChecked = checkManifest(manifest())
    assert.equal(eventsChecked.ok, true, eventsChecked.ok ? "" : eventsChecked.problems.join("\n"))
    if (!eventsChecked.ok) return
    const eventsInstalled = installed(eventsChecked.value)
    const eventsSource = eventsInstalled.manifest.sources.find((entry: any) => entry.id === "demo.messages")!
    const eventsPolicySource = compileReadPolicySource(eventsSource)
    assert.equal(eventsPolicySource.ok, true, eventsPolicySource.ok ? "" : eventsPolicySource.failure.message)
    if (!eventsPolicySource.ok) return
    const eventsEvidence = evidence({
      plugin: "demo",
      package: eventsInstalled.package,
      version: eventsInstalled.version,
      source: "demo.messages",
      account: ana,
      manifestHash: eventsInstalled.hash,
      consentHash: manifestConsentHash(eventsInstalled.manifest),
      selection: { kind: "restricted", values: { channels: ["C1"] } },
      feedParameters: {},
      authorities: [],
    })
    const planHost = authorityHost([okEvidence(eventsEvidence)])
    const plan = await beginReadPolicy({
      source: eventsPolicySource.value,
      authority: planHost.host,
      plugin: "demo",
      package: eventsInstalled.package,
      version: eventsInstalled.version,
      manifestHash: eventsInstalled.hash,
      consumer: "reader.one",
      account: ana,
      grantId: "grn_1",
      selection: { kind: "restricted", values: { channels: ["C1"] } },
      context,
      feed: {},
    })
    assert.equal(plan.ok, true, plan.ok ? "" : plan.failure.message)
    if (!plan.ok) return
    const record = createCursorRecord(plan.value, "plugin-cursor-1")
    assert.equal(record.ok, true)
    if (!record.ok) return
    const page = { source: "messages", account: ana, owner: { id: `mailto:${ana}`, label: ana }, events: [], cursor: "plugin-cursor-1", more: false, trust: "untrusted" }
    const eventsGrant: Grant = { consumer: "reader.one", source: "demo.messages", account: ana, manifestHash: eventsInstalled.hash }
    const eventsRequest = (cursorRecord?: typeof record.value): ReadRequest => ({
      installed: eventsInstalled,
      source: "demo.messages",
      consumer: "reader.one",
      grant: eventsGrant,
      policy: {
        grantId: "grn_1",
        destinationId: "personal-1",
        selection: { kind: "restricted", values: { channels: ["C1"] } },
        ...(cursorRecord === undefined ? {} : { cursor: cursorRecord }),
      },
      cursor: "plugin-cursor-1",
      context,
    })
    const eventsMetadata = { scope: eventsPolicySource.value.scope! }
    const okSeq = authorityHost([okEvidence(eventsEvidence)])
    const okFake = hostWith(okSeq.host, page, [ana], "demo", eventsMetadata)
    const good = await read(okFake.host, eventsRequest(record.value))
    assert.equal(good.ok, true, good.ok ? "" : good.failure.message)
    assert.equal(okFake.calls.length, 1)
    const foreignRecord = { ...record.value, bindingHash: cursorBindingHash({ ...plan.value.cursorBinding, tenant: "tenant-b" }) }
    const foreignSeq = authorityHost([okEvidence(eventsEvidence)])
    const foreign = await read(hostWith(foreignSeq.host, page, [ana], "demo", eventsMetadata).host, eventsRequest(foreignRecord))
    assert.equal(callCode(foreign), "CURSOR_INVALID")
    assert.equal(foreignSeq.queries.length, 1)
    const expiredRecord = createCursorRecord(plan.value, "plugin-cursor-1", "2026-12-22T09:00:00Z")
    assert.equal(expiredRecord.ok, true)
    if (expiredRecord.ok) {
      const expiredSeq = authorityHost([okEvidence(eventsEvidence)])
      const expired = await read(hostWith(expiredSeq.host, page, [ana], "demo", eventsMetadata).host, eventsRequest(expiredRecord.value))
      assert.equal(callCode(expired), "CURSOR_EXPIRED")
    }
  })

  test("embedded and broker authority-bound selectors send exact values and refuse stale proof", async () => {
    const selectorManifest = checkManifest(manifest((value) => {
      value.sources[1].input = { source: "channels" }
      value.sources[1].params = {
        query: { type: "string", required: true, binding: { kind: "authority", capability: "query:read" } },
        limit: { type: "integer", minimum: 1, default: 5, binding: { kind: "authority", capability: "limit:read" } },
      }
    }))
    assert.equal(selectorManifest.ok, true, selectorManifest.ok ? "" : selectorManifest.problems.join("\n"))
    if (!selectorManifest.ok) return
    const plugin = installed(selectorManifest.value)
    const selectorGrant: Grant = { consumer: "reader.one", source: "demo.channels", account: ana, manifestHash: plugin.hash }
    const makeEvidence = (authorisedParams?: Readonly<Record<string, unknown>>) =>
      evidence({
        plugin: "demo",
        package: plugin.package,
        version: plugin.version,
        source: "demo.channels",
        account: ana,
        manifestHash: plugin.hash,
        consentHash: manifestConsentHash(plugin.manifest),
        packageHash: H_C,
        destination: { id: "personal-1", kind: "personal" as const, authorized: true },
        selection: { kind: "whole" },
        feedParameters: {},
        authorities: ["query:read", "limit:read"],
        ...(authorisedParams === undefined ? {} : { authorisedParams }),
      })
    const selectorRequest = (params: Readonly<Record<string, unknown>> = { query: "SELECT 1" }): ReadRequest => ({
      installed: plugin,
      source: "demo.channels",
      consumer: "reader.one",
      grant: selectorGrant,
      policy: { grantId: "grn_1", destinationId: "personal-1", selection: { kind: "whole" } },
      params,
      context,
    })
    const assertQueries = (queries: readonly ReadAuthorityQuery[], expectedParams: Record<string, unknown>): void => {
      for (const query of queries) {
        assert.deepEqual(query.selection, { kind: "whole" })
        assert.deepEqual(query.params, expectedParams)
        assert.deepEqual(query.feed, {})
        assert.deepEqual(query.sourceInput, { source: "channels" })
      }
    }

    const embeddedSeq = authorityHost([okEvidence(makeEvidence({ query: "SELECT 1", limit: 5 })), okEvidence(makeEvidence({ query: "SELECT 1", limit: 5 })), okEvidence(makeEvidence({ query: "SELECT 1", limit: 5 })), okEvidence(makeEvidence({ query: "SELECT 1", limit: 5 }))])
    const embeddedFake = hostWith(embeddedSeq.host)
    const embedded = await read(embeddedFake.host, selectorRequest())
    assert.equal(embedded.ok, true, embedded.ok ? "" : embedded.failure.message)
    assert.equal(embeddedFake.calls.length, 1)
    assert.deepEqual(embeddedFake.calls[0]?.input, { source: "channels", account: ana, limit: 5, query: "SELECT 1" })
    assert.deepEqual(embeddedSeq.queries.map((entry) => entry.check), ["preflight", "dispatch", "dispatch", "delivery"])
    assertQueries(embeddedSeq.queries, { limit: 5, query: "SELECT 1" })
    assert.deepEqual(embeddedSeq.queries[3]?.expected?.authorisedParams, { query: "SELECT 1", limit: 5 })

    const staleSeq = authorityHost([okEvidence(makeEvidence())])
    const staleFake = hostWith(staleSeq.host)
    assert.equal(callCode(await read(staleFake.host, selectorRequest())), "PERMISSION_DENIED")
    assert.equal(staleFake.calls.length, 0)
    assert.equal(staleFake.statuses(), 0)
    assert.equal(staleSeq.queries.length, 1)

    const oldProofSeq = authorityHost([okEvidence(makeEvidence({ query: "SELECT 1", limit: 5 }))])
    const changedFake = hostWith(oldProofSeq.host)
    assert.equal(callCode(await read(changedFake.host, selectorRequest({ query: "SELECT 2" }))), "PERMISSION_DENIED")
    assert.equal(changedFake.calls.length, 0)
    assert.equal(changedFake.statuses(), 0)
    assert.deepEqual(oldProofSeq.queries[0]?.params, { limit: 5, query: "SELECT 2" })

    const seen: BrokerRequest[] = []
    const brokerSeq = authorityHost([okEvidence(makeEvidence({ query: "SELECT 1", limit: 5 })), okEvidence(makeEvidence({ query: "SELECT 1", limit: 5 })), okEvidence(makeEvidence({ query: "SELECT 1", limit: 5 })), okEvidence(makeEvidence({ query: "SELECT 1", limit: 5 }))])
    const brokerFake = hostWith(brokerSeq.host)
    const brokerOutcome = await sourceReader({
      host: brokerFake.host,
      broker: async (request) => {
        seen.push(request)
        return { offered: true, ok: true, value: snapshot, cached: true, cacheKey: request.cacheKey! }
      },
    }).read(selectorRequest())
    assert.equal(brokerOutcome.ok, true, brokerOutcome.ok ? "" : brokerOutcome.failure.message)
    assert.equal(brokerOutcome.via, "broker")
    assert.deepEqual(seen[0]?.params, { limit: 5, query: "SELECT 1" })
    assert.deepEqual(seen[0]?.selection, { kind: "whole" })
    assert.deepEqual(seen[0]?.sourceInput, { source: "channels" })
    assert.equal(brokerFake.calls.length, 0)
    assert.deepEqual(brokerSeq.queries.map((entry) => entry.check), ["preflight", "dispatch", "cache", "delivery"])
    assertQueries(brokerSeq.queries, { limit: 5, query: "SELECT 1" })

    const staleCacheSeq = authorityHost([okEvidence(makeEvidence({ query: "SELECT 1", limit: 5 })), okEvidence(makeEvidence({ query: "SELECT 1", limit: 5 })), okEvidence(makeEvidence({ query: "SELECT 2", limit: 5 }))])
    const staleCacheFake = hostWith(staleCacheSeq.host)
    const staleCache = await sourceReader({
      host: staleCacheFake.host,
      broker: async (request) => ({ offered: true, ok: true, value: snapshot, cached: true, cacheKey: request.cacheKey! }),
    }).read(selectorRequest())
    assert.equal(callCode(staleCache), "PERMISSION_DENIED")
    assert.equal(staleCacheFake.calls.length, 0)
    assert.deepEqual(staleCacheSeq.queries.map((entry) => entry.check), ["preflight", "dispatch", "cache"])
  })

  test("fixed input collisions with account, scope, defaulted params or events feed refuse before provider", async () => {
    const collisions = [
      (value: any) => {
        value.sources[1].input = { account: "other" }
      },
      (value: any) => {
        value.sources[1].input = { scope: { channels: ["C1"] } }
      },
      (value: any) => {
        value.sources[1].scope = { describe: "Project.", keys: [{ key: "project", kind: "scalar", describe: "Project id." }] }
        value.sources[1].input = { project: "fixed" }
        value.sources[1].params = { project: { type: "string", default: "p1", binding: { kind: "scope", key: "project" } } }
      },
    ] as const
    for (const change of collisions) {
      const checkedCollision = checkManifest(manifest(change))
      assert.equal(checkedCollision.ok, true, checkedCollision.ok ? "" : checkedCollision.problems.join("\n"))
      if (!checkedCollision.ok) return
      const collision = installed(checkedCollision.value)
      const seq = authorityHost([okEvidence(demoEvidence)])
      const fake = hostWith(seq.host)
      const outcome = await read(fake.host, {
        installed: collision,
        source: "demo.channels",
        consumer: "reader.one",
        grant: { consumer: "reader.one", source: "demo.channels", account: ana, manifestHash: collision.hash },
        policy: { grantId: "grn_1", destinationId: "personal-1" },
        context,
      })
      assert.equal(callCode(outcome), "SCHEMA_VIOLATION")
      assert.equal(fake.calls.length, 0)
      assert.equal(fake.statuses(), 0)
      assert.equal(seq.queries.length, 0)
    }
    const eventsCollision = checkManifest(manifest((value) => {
      value.sources[0].input = { source: "messages", since: "2026-12-01T00:00:00.000Z" }
    }))
    assert.equal(eventsCollision.ok, true, eventsCollision.ok ? "" : eventsCollision.problems.join("\n"))
    if (!eventsCollision.ok) return
    const eventsPlugin = installed(eventsCollision.value)
    const eventsSeq = authorityHost([okEvidence(evidence({
      ...demoEvidence,
      source: "demo.messages",
      manifestHash: eventsPlugin.hash,
      consentHash: manifestConsentHash(eventsPlugin.manifest),
      selection: { kind: "whole" },
      authorities: [],
    }))])
    const eventsFake = hostWith(eventsSeq.host)
    const eventsOutcome = await read(eventsFake.host, {
      installed: eventsPlugin,
      source: "demo.messages",
      consumer: "reader.one",
      grant: { consumer: "reader.one", source: "demo.messages", account: ana, manifestHash: eventsPlugin.hash },
      policy: { grantId: "grn_1", destinationId: "personal-1" },
      since: "-1d",
      context,
    })
    assert.equal(callCode(eventsOutcome), "SCHEMA_VIOLATION")
    assert.equal(eventsFake.calls.length, 0)
    assert.equal(eventsFake.statuses(), 0)
    assert.equal(eventsSeq.queries.length, 0)
    let brokerCalls = 0
    const brokerSeq = authorityHost([okEvidence(demoEvidence)])
    const brokerOutcome = await sourceReader({
      host: hostWith(brokerSeq.host).host,
      broker: async () => {
        brokerCalls += 1
        return { offered: false }
      },
    }).read({
      installed: eventsPlugin,
      source: "demo.messages",
      consumer: "reader.one",
      grant: { consumer: "reader.one", source: "demo.messages", account: ana, manifestHash: eventsPlugin.hash },
      policy: { grantId: "grn_1", destinationId: "personal-1" },
      since: "-1d",
      context,
    })
    assert.equal(callCode(brokerOutcome), "SCHEMA_VIOLATION")
    assert.equal(brokerCalls, 0)
    assert.equal(brokerSeq.queries.length, 0)
    assert.equal(brokerOutcome.via, "embedded")
  })
})
