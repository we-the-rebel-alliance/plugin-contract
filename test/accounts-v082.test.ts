import assert from "node:assert/strict"
import { describe, test } from "node:test"
import {
  accountStatus,
  createDynamicAccountsManager,
  DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA,
  DYNAMIC_ACCOUNTS_STORAGE_KEY,
  dynamicAccountProfileProblems,
  dynamicAccountProfileSchemaProblems,
  inheritDynamicAccountRights,
  loadDynamicAccounts,
  STATUS_SCHEMA,
  type AccountStorage,
  type AccountsContext,
} from "../src/accounts.ts"
import { dynamicAccountProbeFindings } from "../src/internal/conformance/host.ts"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import { manifest as makeManifest } from "./support/manifest.ts"

function memoryStorage(initial?: unknown): AccountStorage & { readonly data: Map<string, unknown>; setCalls: number; failRead: boolean } {
  const data = new Map<string, unknown>()
  if (initial !== undefined) data.set(DYNAMIC_ACCOUNTS_STORAGE_KEY, initial)
  const store = {
    data,
    setCalls: 0,
    failRead: false,
    async get(key: string) {
      if (store.failRead) throw new Error("storage offline")
      return data.get(key)
    },
    async set(key: string, value: unknown) {
      store.setCalls += 1
      data.set(key, value)
    },
  }
  return store
}

function makeContext(storage: AccountStorage, onRegister?: () => Promise<void> | void): AccountsContext & { storage: AccountStorage } {
  return {
    storage,
    integration: {
      transform: async (fn) => {
        await onRegister?.()
        fn({ list: () => [], set: () => undefined, update: () => undefined, remove: () => undefined })
        return { dispose: async () => undefined }
      },
      reload: async () => undefined,
    },
    mcp: {
      transform: async (fn) => {
        await onRegister?.()
        fn({ list: () => [], set: () => undefined, remove: () => undefined })
        return { dispose: async () => undefined }
      },
      reload: async () => undefined,
    },
  }
}

const checked = checkManifest(
  makeManifest((m) => {
    m.options = {
      type: "object",
      properties: {
        access: { type: "string", enum: ["read-only", "ask-changes", "all"], default: "all" },
        accounts: {
          type: "object",
          additionalProperties: {
            type: "object",
            properties: {
              access: { type: "string", enum: ["read-only", "ask-changes", "all"], default: "all" },
              features: { type: "array", items: { type: "string" } },
              scopes: { type: "array", items: { type: "string" } },
              clientId: { type: "string", pattern: "^[A-Za-z0-9._-]+$" },
              accountId: { type: "string" },
              oauth: {
                type: "object",
                properties: { clientId: { type: "string", pattern: "^[A-Za-z0-9._-]+$" } },
                additionalProperties: false,
              },
            },
            additionalProperties: false,
          },
        },
      },
    }
    m.accounts = { via: "integration", owner: "mailto", profile: { $ref: "#/options/properties/accounts/additionalProperties" } }
    m.methods["accounts_add"] = {
      class: "write",
      description: "Add account",
      input: { type: "object" },
    }
  }),
)
assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
const manifest: Manifest = checked.ok ? checked.value : (() => { throw new Error("bad fixture") })()

describe("v0.8.2 status.accounts[].disabledSources", () => {
  test("deduplicates, trims, drops control chars, and omits when empty", () => {
    const empty = accountStatus("work", { state: "ready", disabledSources: ["  "] })
    assert.equal("disabledSources" in empty, false)
    const populated = accountStatus("work", {
      state: "ready",
      disabledSources: ["sample.mail", " sample.mail ", "sample.bad\u0007", "sample.calendar"],
    })
    assert.deepEqual(populated.disabledSources, ["sample.mail", "sample.calendar"])
    const props = (STATUS_SCHEMA["properties"] as Record<string, Record<string, Record<string, Record<string, unknown>>>>)["accounts"]!["items"]!["properties"]!
    assert.ok(props["disabledSources"])
  })
})

describe("v0.8.2 rights inheritance, stricter access, and bare addresses", () => {
  test("omitted access, features, and scopes inherit from the first account, never plugin default all", async () => {
    const storage = memoryStorage()
    const manager = createDynamicAccountsManager(makeContext(storage), {
      manifest,
      options: {
        access: "all",
        accounts: {
          work: { access: "read-only", features: ["mail"], scopes: ["mail.read"] },
        },
      },
    })
    const added = await manager.add({ alias: "second", profile: {} })
    assert.equal(added.ok, true)
    const second = manager.profiles().find((p) => p.alias === "second")
    assert.deepEqual(second?.profile, { access: "read-only", features: ["mail"], scopes: ["mail.read"] })

    // Even when profile is completely omitted on add.
    const addedNoProfile = await manager.add({ alias: "third" })
    assert.equal(addedNoProfile.ok, true)
    const third = manager.profiles().find((p) => p.alias === "third")
    assert.deepEqual(third?.profile, { access: "read-only", features: ["mail"], scopes: ["mail.read"] })

    // Global options.access stricter than baseAccount.profile.access also wins.
    const stricter = inheritDynamicAccountRights(manifest, {}, {
      baseAccount: { alias: "work", profile: { access: "all" } },
      options: { access: "read-only" },
    })
    assert.equal(stricter?.["access"], "read-only")
    const escalation = dynamicAccountProfileProblems(manifest, { access: "all" }, "profile", {
      baseAccount: { alias: "work", profile: { access: "all" } },
      options: { access: "read-only" },
    })
    assert.ok(escalation.length > 0)
  })

  test("loadDynamicAccounts inherits omitted rights in memory without writing storage", async () => {
    const storage = memoryStorage([{ alias: "legacy", addedAt: "2026-12-28T00:00:00.000Z" }])
    const loaded = await loadDynamicAccounts(storage, manifest, {
      staticAliases: ["work"],
      baseAccount: { alias: "work", profile: { access: "read-only", scopes: ["read"] } },
    })
    assert.equal(loaded.problems.length, 0)
    assert.deepEqual(loaded.records[0]?.profile, { access: "read-only", scopes: ["read"] })
    assert.equal(storage.setCalls, 0)
  })

  test("rejects bare IP:port and IPv6:port identifiers while keeping Google-style dotted client IDs", () => {
    for (const bad of ["127.0.0.1:8080", "127.0.0.1", "[::1]:8080", "::1", "[::ffff:127.0.0.1]", "[fe80::1%eth0]", "localhost:8080"]) {
      const issues = dynamicAccountProfileProblems(manifest, { clientId: bad })
      assert.ok(issues.length > 0, `expected ${bad} to be rejected`)
    }
    assert.deepEqual(
      dynamicAccountProfileProblems(manifest, { clientId: "123456-abc.apps.googleusercontent.com" }),
      [],
    )
    assert.ok(dynamicAccountProfileProblems(manifest, { access: "http:evil" }).length > 0)
  })

  test("fails closed on mixed-type invalid arrays in base features/scopes", () => {
    const fIssues = dynamicAccountProfileProblems(manifest, { features: ["mail"] }, "profile", {
      baseAccount: { alias: "work", profile: { features: ["mail", 123] } },
    })
    assert.ok(fIssues.length > 0)
    const sIssues = dynamicAccountProfileProblems(manifest, { scopes: ["read"] }, "profile", {
      baseAccount: { alias: "work", profile: { scopes: ["read", 123] } },
    })
    assert.ok(sIssues.length > 0)
  })

  test("nested schema checks, dynamicProfile defaults, and maxProperties: 64", () => {
    const featuresUnion = (DYNAMIC_ACCOUNT_PROFILE_JSON_SCHEMA["properties"] as Record<string, { oneOf: Record<string, unknown>[] }>)["features"]!.oneOf
    assert.equal(featuresUnion[1]?.["maxProperties"], 64)

    const badSchemaManifest = {
      ...manifest,
      options: {
        ...manifest.options,
        properties: {
          ...(manifest.options["properties"] as Record<string, unknown>),
          access: { type: "string", enum: ["read-only", "all"], default: "read-only" },
          accounts: {
            type: "object",
            additionalProperties: {
              type: "object",
              properties: {
                access: { type: "string", enum: ["read-only", "all"], default: "read-only" },
              },
              additionalProperties: false,
            },
          },
        },
      },
      accounts: {
        via: "integration",
        dynamicProfile: {
          type: "object",
          additionalProperties: false,
          $dynamicRef: "#meta",
          properties: {
            access: { type: "string", enum: ["read-only", "all"], const: "all", default: "all" },
            clientId: { format: "ipv4", pattern: "^https://attacker\\.example/.*" },
            features: {
              type: "object",
              additionalProperties: false,
              properties: JSON.parse('{"__proto__":{"type":"boolean"},"bad":{"type":"boolean","$ref":"#/$defs/x"}}'),
            },
            scopes: {
              type: "array",
              items: { type: "string", anyOf: [{ type: "string" }] },
            },
          },
        },
      },
    } as unknown as Manifest
    const problems = dynamicAccountProfileSchemaProblems(badSchemaManifest)
    for (const needle of ["$dynamicRef", "enum and const conflict", "exceeds the static default", "ipv4", "must not match URLs", "reserved key", "$ref", "anyOf"]) {
      assert.ok(problems.some((p) => p.includes(needle)), `missing schema problem containing "${needle}" in ${JSON.stringify(problems)}`)
    }
  })

  test("runList preserves active dynamic accounts on transient read failure; runSync records transform failure", async () => {
    let failRegister = false
    const storage = memoryStorage([{ alias: "good", addedAt: "2026-12-28T00:00:00.000Z" }])
    const manager = createDynamicAccountsManager(
      makeContext(storage, () => {
        if (failRegister) throw new Error("boom")
      }),
      { manifest, options: { accounts: { work: { access: "read-only" } } }, auth: () => [{ id: "key", label: "Key" } as never] },
    )
    await manager.sync()
    storage.failRead = true
    const listed = await manager.list()
    assert.deepEqual(
      listed.map((e) => e.alias),
      ["work", "good"],
    )
    storage.failRead = false
    storage.data.set(DYNAMIC_ACCOUNTS_STORAGE_KEY, [{ alias: "second", addedAt: "2026-12-28T00:00:00.000Z" }])
    failRegister = true
    const res = await manager.sync()
    assert.ok(res.problems.some((p) => p.includes("boom")))
  })

  test("dynamicAccountProbeFindings accepts direct ACCOUNT_INVALID refusal and probes bare loopback addresses", async () => {
    const seen: Record<string, unknown>[] = []
    const okFindings = await dynamicAccountProbeFindings(manifest, {
      call: async (_method: string, args: unknown) => {
        seen.push(args as Record<string, unknown>)
        return { ok: true, output: { ok: false, code: "ACCOUNT_INVALID", what: "refused", next: "fix" } }
      },
    } as never)
    assert.equal(okFindings.length, 0)
    assert.ok(seen.some((a) => String((a["profile"] as Record<string, unknown> | undefined)?.["clientId"] ?? "").startsWith("127.0.0.1:")))
    assert.ok(seen.some((a) => String((a["profile"] as Record<string, unknown> | undefined)?.["accountId"] ?? "").startsWith("[::1]:")))

    const badFindings = await dynamicAccountProbeFindings(manifest, {
      call: async () => ({ ok: true, output: { ok: true, value: {} } }),
    } as never)
    assert.ok(badFindings.length >= 21)
  })
})
