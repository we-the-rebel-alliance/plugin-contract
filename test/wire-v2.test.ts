import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { SUPPORTED_CONTRACT_VERSIONS } from "../src/index.ts"
import { canonicalJson, checkManifest, consentHash, consentProjection, manifestHash, readInstalledManifest } from "../src/manifest.ts"
import { register } from "../src/register.ts"
import { registerAccounts } from "../src/accounts.ts"

function fixture(name: string) {
  return JSON.parse(readFileSync(new URL(`../fixtures/v2/${name}.json`, import.meta.url), "utf8"))
}

const NONFINITE = { NaN: Number.NaN, Infinity: Number.POSITIVE_INFINITY, "-Infinity": Number.NEGATIVE_INFINITY } as const

/** Add a member as JSON defines it: `__proto__` is an own key, not a prototype assignment. */
function setMember(target: Record<string, any>, key: string, value: unknown): void {
  if (key === "__proto__") Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true })
  else target[key] = value
}

function candidateFor(vector: any): any {
  const candidate = fixture("capabilities")
  const path = [...vector.path]
  const key = path.pop()
  const parent = path.reduce((value, part) => value[part], candidate)
  if (Object.hasOwn(vector, "nonfinite")) setMember(parent, key, NONFINITE[vector.nonfinite as keyof typeof NONFINITE])
  else if (Object.hasOwn(vector, "value")) setMember(parent, key, vector.value)
  else delete parent[key]
  return candidate
}

test("the v2 reader rejects an installed v1 declaration and mixed fields before any host interaction", async () => {
  const current = fixture("capabilities")
  const legacy = fixture("legacy")
  assert.deepEqual(SUPPORTED_CONTRACT_VERSIONS, [2])
  assert.equal(legacy.version, 1)
  assert.equal(checkManifest(current).ok, true)
  for (const candidate of [legacy, { ...current, version: "2" }, { ...current, version: undefined }, { ...current, version: 3 }, { ...legacy, version: 2 }]) {
    await assert.rejects(register({} as never, candidate, {}), /capabilities/)
    const accounts = await registerAccounts({} as never, { manifest: candidate })
    assert.deepEqual(accounts.accounts, [])
    assert.match(accounts.problems[0]!, /^capabilities/)
  }
})

test("shared declaration vectors", async () => {
  for (const vector of fixture("validation")) {
    const candidate = candidateFor(vector)
    const result = checkManifest(candidate)
    assert.equal(result.ok, vector.valid, vector.name + (result.ok ? "" : ": " + result.problems.join("; ")))
    if (!vector.valid) {
      assert.throws(() => consentHash(candidate), vector.name + " must not have a consent hash")
      if (vector.registration === true) await assert.rejects(register({} as never, candidate, {}), /capabilities/, vector.name)
    } else if (result.ok) {
      assert.equal(manifestHash(result.value), manifestHash(candidate), vector.name + " keeps its full hash")
      assert.equal(canonicalJson(result.value), canonicalJson(candidate), vector.name + " keeps its canonical JSON")
      assert.equal(consentHash(result.value), consentHash(candidate), vector.name + " keeps its consent hash")
    }
  }
})

test("inherited, exotic, undefined and non-callable MCP declarations refuse consent and registration", async () => {
  const fresh = () => fixture("capabilities")
  const wildcardAction = fresh()
  delete wildcardAction.methods.send
  wildcardAction.methods["mcp:*"] = { class: "send", commits: "plan" }
  wildcardAction.actions[0].commit = "mcp:*"
  const concreteAction = fresh()
  delete concreteAction.methods.send
  concreteAction.methods["mcp:send"] = { class: "send", commits: "plan" }
  concreteAction.actions[0].commit = "mcp:send"
  const concreteSource = fresh()
  delete concreteSource.methods.list
  concreteSource.methods["mcp:list"] = { class: "read" }
  concreteSource.sources[0].method = "mcp:list"
  const wildcardSource = fresh()
  delete wildcardSource.methods.list
  wildcardSource.methods["mcp:*"] = { class: "read" }
  wildcardSource.sources[0].method = "mcp:*"
  const concreteDetail = fresh()
  concreteDetail.methods["mcp:list"] = { class: "read" }
  concreteDetail.sources[0] = {
    id: "glyph.notes", kind: "events", category: "document", private: true, reads: "message",
    operations: ["notes.list"], cost: { class: "free" }, method: "list",
    details: [{ id: "glyph.notes.detail", method: "mcp:list", from: ["thread"] }],
  }
  const concreteSuggest = fresh()
  concreteSuggest.methods["mcp:list"] = { class: "read" }
  concreteSuggest.sources[0].scope = { keys: ["channels"], describe: "Channels to read.", suggest: { method: "mcp:list" } }
  const inheritedClass = fresh()
  const original = inheritedClass.methods.list
  const item = Object.create({ class: original.class })
  item.accounts = original.accounts
  item.operations = original.operations
  inheritedClass.methods.list = item
  const inheritedMethods = fresh()
  Object.setPrototypeOf(inheritedMethods.methods, { ...inheritedMethods.methods })
  const undefinedMember = fresh()
  undefinedMember.sources[0].service = undefined
  const exotic = fresh()
  exotic["x-sample"].when = new Date(0)
  const accessor = fresh()
  Object.defineProperty(accessor.methods.list, "class", { get: () => "read", enumerable: true })
  const variants: readonly [string, any][] = [
    ["wildcard MCP action", wildcardAction],
    ["concrete MCP action", concreteAction],
    ["concrete MCP source gateway", concreteSource],
    ["wildcard MCP source gateway", wildcardSource],
    ["concrete MCP detail gateway", concreteDetail],
    ["concrete MCP suggest gateway", concreteSuggest],
    ["inherited method class", inheritedClass],
    ["methods on a prototype", inheritedMethods],
    ["undefined member", undefinedMember],
    ["exotic object member", exotic],
    ["accessor declaration", accessor],
  ]
  for (const [name, candidate] of variants) {
    assert.equal(checkManifest(candidate).ok, false, name)
    assert.throws(() => consentHash(candidate), /capabilities/, name)
    await assert.rejects(register({} as never, candidate, {}), /capabilities/, name)
  }
  const withMcp = fresh()
  withMcp.methods["mcp:list_files"] = { class: "read", description: "List files.", input: { type: "object" } }
  const checked = checkManifest(withMcp)
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("; "))
  if (checked.ok) {
    assert.equal(manifestHash(checked.value), manifestHash(withMcp))
    assert.equal(consentHash(checked.value), consentHash(withMcp))
  }
})

test("full and consent golden bytes, UTF-16 ordering and exact projection exclusions", () => {
  const vectors = fixture("hashes")
  for (const vector of vectors) {
    const value = JSON.parse(vector.canonical)
    const original = structuredClone(value)
    assert.equal(canonicalJson(value), vector.canonical)
    assert.equal(manifestHash(value), vector.manifestHash)
    assert.equal(canonicalJson(consentProjection(value)), vector.consentCanonical)
    assert.equal(consentHash(value), vector.consentHash)
    assert.deepEqual(value, original)
    const checked = checkManifest(value)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("; "))
    if (checked.ok) {
      assert.equal(canonicalJson(checked.value), vector.canonical)
      assert.equal(manifestHash(checked.value), vector.manifestHash)
      assert.equal(canonicalJson(consentProjection(checked.value)), vector.consentCanonical)
      assert.equal(consentHash(checked.value), vector.consentHash)
    }
  }
  const [base, display, changed] = vectors
  assert.deepEqual(JSON.parse(base.canonical), fixture("capabilities"))
  assert.notEqual(display.manifestHash, base.manifestHash)
  assert.equal(display.consentHash, base.consentHash)
  assert.notEqual(changed.consentHash, base.consentHash)
  for (const change of [
    (m: any) => m["x-sample"].title = "Other",
    (m: any) => m.sources[0].service.id = "glyph.other",
    (m: any) => m.sources[0].identityService = "other",
    (m: any) => m.sources[0].private = false,
    (m: any) => m.actions[0].title = "Different",
    (m: any) => m.methods.send.effect = "deny",
    (m: any) => m.sources[0].scope.keys[0].independent = false,
    (m: any) => m.sources[0].scope.keys[0].dynamic = false,
    (m: any) => m.sources[0].scope.keys[0].cardinality.max = 5,
    (m: any) => m.sources[0].scope.keys[0].describe = "Changed folder meaning.",
    (m: any) => m.sources[0].scope.keys[1] = { key: "labels", kind: "set", independent: true, describe: "Labels." },
    (m: any) => m.sources[0].params.folder.binding.capability = "notes.other",
    (m: any) => m.sources[0].params.query.binding.capability = "notes.other",
  ]) {
    const candidate = fixture("capabilities")
    change(candidate)
    assert.notEqual(consentHash(candidate), base.consentHash)
  }
})

test("the installed capabilities fixture validates and keeps one full and consent hash", () => {
  const raw = fixture("capabilities")
  const directory = mkdtempSync(join(tmpdir(), "wire-v2-installed-"))
  try {
    writeFileSync(join(directory, "package.json"), JSON.stringify({ name: "@we-the-rebel-alliance/glyph-plugin", version: "0.0.0", capabilities: raw }))
    const read = readInstalledManifest(directory)
    assert.equal(read.ok, true, read.ok ? "" : read.problems.join("; "))
    if (!read.ok) return
    assert.equal(read.value.hash, manifestHash(raw))
    assert.equal(read.value.hash, manifestHash(read.value.manifest))
    assert.equal(consentHash(read.value.manifest), consentHash(raw))
    const source = read.value.manifest.sources[0] as { readonly scope?: { readonly keys: readonly unknown[] }; readonly params?: Record<string, { readonly binding?: { readonly kind: string } }> }
    assert.equal((source.scope?.keys[0] as { readonly independent?: boolean }).independent, true)
    assert.equal(source.params?.["folder"]?.binding?.kind, "authority")
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("identity vectors preserve exact host evidence and split only the first colon", () => {
  const vectors = fixture("identity")
  for (const row of vectors) {
    const colon = row.actor.indexOf(":")
    const subject = row.actor.slice(colon + 1)
    const lookup = row.identityService === "quill" && row.verifiedIssuer === row.expectedIssuer && row.actor.slice(0, colon) === row.identityService && subject
      ? [row.identityService, row.verifiedIssuer, subject] : null
    assert.deepEqual(lookup, row.lookup, row.name)
  }
  assert.equal(vectors[0].alias, vectors[1].alias)
  assert.notDeepEqual(vectors[0].lookup, vectors[1].lookup)
})
