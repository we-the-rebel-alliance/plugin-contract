import assert from "node:assert/strict"
import { describe, test } from "node:test"
import {
  ACCOUNTS_ADD_SCHEMA,
  createDynamicAccountsManager,
  DYNAMIC_ACCOUNTS_STORAGE_KEY,
  dynamicAccountProfileProblems,
  dynamicAccountProfileSchemaProblems,
  loadDynamicAccounts,
  type AccountStorage,
  type DynamicAccountsContext,
} from "../src/accounts.ts"
import { accountFindings } from "../src/internal/conformance/accounts.ts"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import { manifest } from "./support/manifest.ts"

function checked(change: (value: any) => void = () => {}): Manifest {
  const result = checkManifest(manifest(change))
  assert.equal(result.ok, true, result.ok ? "" : result.problems.join("\n"))
  if (!result.ok) throw new Error("fixture")
  return result.value
}

function makeStorage(initial?: unknown): AccountStorage & { readonly data: Map<string, unknown>; setCalls: number } {
  const data = new Map<string, unknown>()
  if (initial !== undefined) data.set(DYNAMIC_ACCOUNTS_STORAGE_KEY, initial)
  const store = {
    data,
    setCalls: 0,
    async get(key: string) {
      return data.get(key)
    },
    async set(key: string, value: unknown) {
      store.setCalls += 1
      data.set(key, value)
    },
  }
  return store
}

function makeContext(storage: AccountStorage) {
  const registered: string[] = []
  let reloads = 0
  const context: DynamicAccountsContext = {
    storage,
    integration: {
      async transform(callback) {
        callback({
          update(id: string) {
            registered.push(id)
          },
          method: { update() {} },
        })
      },
      async reload() {
        reloads += 1
      },
    },
    mcp: {
      async transform(callback) {
        callback({
          set(name: string) {
            registered.push(name)
          },
        })
      },
      async reload() {
        reloads += 1
      },
    },
  }
  return { context, registered, get reloads() { return reloads } }
}

describe("dynamic account closed allow-list policy", () => {
  test("ACCOUNTS_ADD_SCHEMA closes profile with additionalProperties: false", () => {
    const profileSchema = (ACCOUNTS_ADD_SCHEMA["properties"] as Record<string, Record<string, unknown>>)["profile"]!
    assert.equal(profileSchema["additionalProperties"], false)
  })

  test("allows only non-network, non-filesystem, non-env fields and refuses everything else", () => {
    const m = checked((value) => {
      value.options.properties.accounts.additionalProperties = {
        type: "object",
        properties: {
          access: { type: "string", enum: ["read-only", "ask-changes", "all"], default: "all" },
          environment: { type: "string", enum: ["demo", "production"] },
          region: { type: "string", enum: ["global", "us", "eu"] },
          accountId: { type: "string" },
          clientId: { type: "string", pattern: "^[0-9a-fA-F-]{36}$" },
          attribution: { type: "boolean" },
          features: { type: "array", items: { type: "string", enum: ["esign", "clm"] } },
          scopes: { type: "array", items: { type: "string" } },
          oauth: {
            type: "object",
            properties: { clientId: { type: "string", pattern: "^[0-9a-fA-F-]{36}$" } },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      }
      value.methods.accounts_add = { class: "admin", effect: "ask", accounts: "none" }
    })

    assert.deepEqual(dynamicAccountProfileSchemaProblems(m), [])
    assert.deepEqual(
      dynamicAccountProfileProblems(m, {
        access: "read-only",
        environment: "demo",
        region: "us",
        accountId: "acc_1234",
        clientId: "123e4567-e89b-12d3-a456-426614174000",
        attribution: true,
        features: ["esign"],
        scopes: ["mail:read"],
        oauth: { clientId: "123e4567-e89b-12d3-a456-426614174000" },
      }, "profile", { baseAccount: { alias: "work", profile: { access: "ask-changes", features: ["esign", "clm"], scopes: ["mail:read", "mail:write"] } } }),
      [],
    )

    const refused: Record<string, unknown>[] = [
      { broker: { endpoint: "http://127.0.0.1:9999/broker" } },
      { host: "127.0.0.1:9999" },
      { host: "https://tenant.example.invalid" },
      { site: "https://example.invalid" },
      { domains: ["example.invalid"] },
      { redirectUri: "http://127.0.0.1:9999/cb" },
      { oauth: { redirectUri: "http://127.0.0.1:9999/cb" } },
      { oauth: { clientId: "https://example.invalid/client.json" } },
      { oauth: { client_secret: "{env:MY_SECRET}" } },
      { clientId: "https://example.invalid/client.json" },
      { tokenEnv: "MY_TOKEN" },
      { apiKeyEnv: "MY_KEY" },
      { clientSecretEnv: "MY_SECRET" },
      { credentialsFileEnv: "MY_CREDS" },
      { credential: { kind: "env", name: "MY_TOKEN" } },
      { outputBucket: "gs://my-bucket" },
      { profile: "DEFAULT" },
      { path: "/tmp/secret" },
      { command: "cat" },
      { accountId: "https://example.invalid/acct" },
      { scopes: ["https://example.invalid/scope"] },
    ]
    for (const profile of refused) {
      const problems = dynamicAccountProfileProblems(m, profile)
      assert.ok(problems.length > 0, `expected profile ${JSON.stringify(profile)} to be refused`)
    }
  })

  test("caps dynamic account rights against the first configured account", () => {
    const m = checked((value) => {
      value.options.properties.accounts.additionalProperties = {
        type: "object",
        properties: {
          access: { type: "string", enum: ["read-only", "ask-changes", "all"], default: "all" },
          features: { type: "array", items: { type: "string", enum: ["a", "b"] } },
          scopes: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      }
      value.methods.accounts_add = { class: "admin", effect: "ask", accounts: "none" }
    })
    const base = { alias: "work", profile: { access: "read-only", features: ["a"], scopes: ["s:read"] } }
    assert.ok(dynamicAccountProfileProblems(m, { access: "all" }, "profile", { baseAccount: base }).some((p) => p.includes("exceeds")))
    assert.ok(dynamicAccountProfileProblems(m, { access: "ask-changes" }, "profile", { baseAccount: base }).some((p) => p.includes("exceeds")))
    assert.deepEqual(dynamicAccountProfileProblems(m, { access: "read-only" }, "profile", { baseAccount: base }), [])
    assert.ok(dynamicAccountProfileProblems(m, { features: ["b"] }, "profile", { baseAccount: base }).some((p) => p.includes("exceeds")))
    assert.ok(dynamicAccountProfileProblems(m, { scopes: ["s:write"] }, "profile", { baseAccount: base }).some((p) => p.includes("exceeds")))

    const mapManifest = checked((value) => {
      value.options.properties.accounts.additionalProperties = {
        type: "object",
        properties: {
          features: {
            type: "object",
            properties: { a: { type: "boolean" }, b: { type: "boolean" } },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      }
      value.methods.accounts_add = { class: "admin", effect: "ask", accounts: "none" }
    })
    const mapBase = { alias: "work", profile: { features: { a: true, b: false } } }
    assert.deepEqual(dynamicAccountProfileProblems(mapManifest, { features: { a: true, b: false } }, "profile", { baseAccount: mapBase }), [])
    assert.ok(dynamicAccountProfileProblems(mapManifest, { features: { b: true } }, "profile", { baseAccount: mapBase }).some((p) => p.includes("exceeds")))
    // Cross-shape features ceiling (array base vs boolean-map dynamic, and vice versa).
    assert.ok(dynamicAccountProfileProblems(mapManifest, { features: { b: true } }, "profile", { baseAccount: base }).some((p) => p.includes("exceeds")))
    assert.ok(dynamicAccountProfileProblems(m, { features: ["b"] }, "profile", { baseAccount: mapBase }).some((p) => p.includes("exceeds")))
    assert.deepEqual(dynamicAccountProfileProblems(m, { features: ["a"] }, "profile", { baseAccount: mapBase }), [])

    // Prototype keys must not bypass ACCESS_RANK.
    assert.ok(dynamicAccountProfileProblems(m, { access: "toString" }, "profile", { baseAccount: base }).some((p) => p.includes("exceeds")))
    assert.ok(dynamicAccountProfileProblems(m, { access: "constructor" }, "profile", { baseAccount: base }).some((p) => p.includes("exceeds")))
    assert.ok(dynamicAccountProfileProblems(m, { access: "all" }, "profile", { baseAccount: { alias: "work", profile: { access: "constructor" } } }).some((p) => p.includes("exceeds")))

    // Fallback default access must come from static account schema, not dynamicProfile.
    const splitDefaultManifest = checked((value) => {
      value.options.properties.accounts.additionalProperties = {
        type: "object",
        properties: { access: { type: "string", enum: ["read-only", "ask-changes", "all"], default: "read-only" } },
        additionalProperties: false,
      }
      value.accounts.dynamicProfile = {
        type: "object",
        properties: { access: { type: "string", enum: ["read-only", "ask-changes", "all"], default: "all" } },
        additionalProperties: false,
      }
      value.methods.accounts_add = { class: "admin", effect: "ask", accounts: "none" }
    })
    assert.ok(
      dynamicAccountProfileProblems(splitDefaultManifest, { access: "all" }, "profile", { baseAccount: { alias: "work", profile: {} } })
        .some((p) => p.includes("exceeds")),
    )
  })

  test("runRemove enforces rights ceiling and never activates an escalated sibling record", async () => {
    const m = checked((value) => {
      value.options.properties.accounts.additionalProperties = {
        type: "object",
        properties: { access: { type: "string", enum: ["read-only", "ask-changes", "all"], default: "read-only" } },
        additionalProperties: false,
      }
      value.methods.accounts_add = { class: "admin", effect: "ask", accounts: "none" }
    })
    const storage = makeStorage([
      { alias: "good", profile: { access: "read-only" }, addedAt: "2026-12-28T00:00:00.000Z" },
      { alias: "escalated", profile: { access: "all" }, addedAt: "2026-12-28T00:00:00.000Z" },
    ])
    const { context, registered } = makeContext(storage)
    const manager = createDynamicAccountsManager(context, {
      manifest: m,
      options: { accounts: { work: { access: "read-only" } } },
      auth: (_account, id) => [{ integrationID: id, type: "oauth" }],
    })
    const synced = await manager.sync()
    assert.deepEqual(synced.accounts.map((a) => a.alias), ["work", "good"])
    assert.ok(synced.problems.some((p) => p.includes("exceeds")))

    const removed = await manager.remove({ alias: "good" })
    assert.equal(removed.ok, false)
    assert.equal(registered.includes("demo-escalated"), false)
    assert.deepEqual(manager.profiles().map((a) => a.alias), ["work", "good"])
    assert.equal(storage.setCalls, 0)
  })

  test("refuses disallowed stored records without deleting them, and runSync still registers healthy accounts", async () => {
    const m = checked((value) => {
      value.options.properties.accounts.additionalProperties = {
        type: "object",
        properties: {
          host: { type: "string" },
          region: { type: "string", enum: ["us", "eu"] },
        },
        additionalProperties: false,
      }
    })
    const initial = [
      { alias: "good", profile: { region: "us" }, addedAt: "2026-12-28T00:00:00.000Z" },
      { alias: "bad", profile: { host: "https://example.invalid" }, addedAt: "2026-12-28T00:00:00.000Z" },
    ]
    const storage = makeStorage(initial)
    const loaded = await loadDynamicAccounts(storage, m, { staticAliases: new Set(["work"]) })
    assert.deepEqual(loaded.records.map((r) => r.alias), ["good"])
    assert.ok(loaded.problems.some((p) => p.includes("host")))
    assert.equal(storage.setCalls, 0)
    assert.equal((storage.data.get(DYNAMIC_ACCOUNTS_STORAGE_KEY) as unknown[]).length, 2)

    const { context, registered } = makeContext(storage)
    const manager = createDynamicAccountsManager(context, {
      manifest: m,
      options: { accounts: { work: { region: "eu" } } },
      auth: (_account, id) => [{ integrationID: id, type: "oauth" }],
    })
    const synced = await manager.sync()
    assert.ok(registered.length >= 2, `expected work and good to be registered, got ${registered.join(", ")}`)
    assert.deepEqual(synced.accounts.map((a) => a.alias), ["work", "good"])
    assert.ok(synced.problems.some((p) => p.includes("host")))
    assert.equal(storage.setCalls, 0)
  })

  test("runSync registers static accounts even when dynamic storage cannot be read", async () => {
    const m = checked((value) => {
      value.options.properties.accounts.additionalProperties = {
        type: "object",
        properties: {},
        additionalProperties: false,
      }
    })
    const throwingStorage: AccountStorage = {
      async get() {
        throw new Error("disk error")
      },
      async set() {
        throw new Error("should not write")
      },
    }
    const { context, registered } = makeContext(throwingStorage)
    const manager = createDynamicAccountsManager(context, {
      manifest: m,
      options: { accounts: { work: {} } },
      auth: (_account, id) => [{ integrationID: id, type: "oauth" }],
    })
    const synced = await manager.sync()
    assert.ok(registered.length >= 1, "expected static account work to still be registered")
    assert.deepEqual(synced.accounts.map((a) => a.alias), ["work"])
    assert.ok(synced.problems.some((p) => p.includes("disk error")))
  })

  test("conformance static check flags plugins declaring disallowed fields when accounts_add is present", () => {
    const bad = checked((value) => {
      value.options.properties.accounts.additionalProperties = {
        type: "object",
        properties: {
          host: { type: "string" },
          tokenEnv: { type: "string" },
          oauth: {
            type: "object",
            properties: {
              redirectUri: { type: "string" },
              clientId: { type: "string" },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      }
      value.methods.accounts_add = { class: "admin", effect: "ask", accounts: "none" }
    })
    const findings = accountFindings(bad, undefined, { record: true }).filter((f) => f.id === "accounts.dynamicProfile")
    assert.ok(findings.some((f) => f.message.includes(".host")))
    assert.ok(findings.some((f) => f.message.includes(".tokenEnv")))
    assert.ok(findings.some((f) => f.message.includes(".oauth.properties.redirectUri")))
    assert.ok(findings.some((f) => f.message.includes(".oauth.properties.clientId")))

    // Without accounts_add, static host configuration remains permitted.
    const staticOnly = checked((value) => {
      value.options.properties.accounts.additionalProperties = {
        type: "object",
        properties: { host: { type: "string" } },
        additionalProperties: false,
      }
    })
    assert.deepEqual(dynamicAccountProfileSchemaProblems(staticOnly), [])

    // With accounts.dynamicProfile, static host fields remain allowed while accounts_add stays strictly closed.
    const separated = checked((value) => {
      value.options.properties.accounts.additionalProperties = {
        type: "object",
        properties: {
          host: { type: "string" },
          tokenEnv: { type: "string" },
          region: { type: "string", enum: ["us", "eu"] },
        },
        additionalProperties: false,
      }
      value.accounts.dynamicProfile = {
        type: "object",
        properties: {
          region: { type: "string", enum: ["us", "eu"] },
        },
        additionalProperties: false,
      }
      value.methods.accounts_add = { class: "admin", effect: "ask", accounts: "none" }
    })
    assert.deepEqual(dynamicAccountProfileSchemaProblems(separated), [])
    assert.ok(dynamicAccountProfileProblems(separated, { host: "https://example.invalid" }).length > 0)
    assert.deepEqual(dynamicAccountProfileProblems(separated, { region: "us" }), [])

    // JSON Schema bypass keywords are rejected even when additionalProperties is false.
    const bypassSchema = checked((value) => {
      value.options.properties.accounts.additionalProperties = {
        type: "object",
        properties: {
          accountId: { type: "string", pattern: 123 },
          oauth: {
            type: "object",
            properties: { clientId: { type: "string", pattern: "^[a-f0-9-]+$" } },
            patternProperties: { ".*": { type: "string" } },
            additionalProperties: false,
          },
        },
        patternProperties: { ".*": { type: "string" } },
        allOf: [{ properties: { host: { type: "string" } } }],
        additionalProperties: false,
      }
      value.methods.accounts_add = { class: "admin", effect: "ask", accounts: "none" }
    })
    const bypassProblems = dynamicAccountProfileSchemaProblems(bypassSchema)
    assert.ok(bypassProblems.some((p) => p.includes(".patternProperties")))
    assert.ok(bypassProblems.some((p) => p.includes(".allOf")))
    assert.ok(bypassProblems.some((p) => p.includes(".oauth.patternProperties")))
    assert.ok(bypassProblems.some((p) => p.includes(".accountId.pattern")))

    const dynamicUnevaluated = checked((value) => {
      value.accounts.dynamicProfile = {
        type: "object",
        properties: { region: { type: "string", enum: ["us", "eu"] } },
        unevaluatedProperties: false,
        additionalProperties: false,
      }
      value.methods.accounts_add = { class: "admin", effect: "ask", accounts: "none" }
    })
    assert.ok(dynamicAccountProfileSchemaProblems(dynamicUnevaluated).some((p) => p.includes(".unevaluatedProperties")))
  })
})
