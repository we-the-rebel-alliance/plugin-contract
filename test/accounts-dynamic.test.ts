import assert from "node:assert/strict"
import { describe, test } from "node:test"
import {
  ACCOUNTS_ADD_SCHEMA,
  ACCOUNTS_REMOVE_SCHEMA,
  ALIAS_PATTERN,
  accountStatuses,
  createDynamicAccountsManager,
  DEFAULT_ALIAS,
  DYNAMIC_ACCOUNTS_STORAGE_KEY,
  generateAccountAlias,
  loadDynamicAccounts,
  registerAccounts,
  type AccountsContext,
  type AccountStorage,
  type DynamicAccountsContext,
  type IntegrationEditor,
  type MCPEditor,
} from "../src/accounts.ts"
import { accountFindings, type RecordedAccounts } from "../src/internal/conformance/accounts.ts"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import {
  beginReadPolicy,
  checkAuthorityEvidence,
  checkCursorRecord,
  createCursorRecord,
  cursorBindingHash,
  cursorBindingOf,
  verifyReadAt,
  type ReadAuthorityBinding,
  type ReadAuthorityHost,
  type ReadAuthorityQuery,
  type ReadAuthorityResult,
  type ReadPolicySource,
} from "../src/read-policy.ts"
import type { HandlerTable, MethodHandler } from "../src/register.ts"
import { openUnavailableExecutionJournal } from "../src/internal/execution/journal.ts"
import { execute, prepare, prepareCall, type CallAuthorization } from "../src/register/invoke.ts"
import { installMcpGuard, type McpPermissionEvaluation } from "../src/register/mcp-guard.ts"
import { createRegisterTelemetry } from "../src/register/telemetry.ts"
import { manifest } from "./support/manifest.ts"
import { makeHarness } from "./support/register-context.ts"

const checkedManifest = (change: (value: any) => void = () => {}): Manifest => {
  const checked = checkManifest(manifest(change))
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
}

function makeMemoryStorage(initial?: unknown): AccountStorage & { readonly data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  if (initial !== undefined) data.set(DYNAMIC_ACCOUNTS_STORAGE_KEY, initial)
  return {
    data,
    async get(key) {
      return data.get(key)
    },
    async set(key, value) {
      data.set(key, value)
    },
  }
}

function makeAccountsContext(options: { readonly withRemove?: boolean } = {}) {
  const withRemove = options.withRemove ?? true
  const integrationUpdates: string[] = []
  const integrationRemovals: string[] = []
  const mcpSets: string[] = []
  const mcpRemovals: string[] = []
  let integrationReloads = 0
  let mcpReloads = 0

  const context: AccountsContext = {
    integration: {
      async transform(callback) {
        const editor: IntegrationEditor = {
          update(id, update) {
            const integration = { id, name: id }
            update(integration)
            integrationUpdates.push(id)
          },
          ...(withRemove ? { remove(id: string) { integrationRemovals.push(id) } } : {}),
          method: { update() {} },
        }
        callback(editor)
      },
      async reload() {
        integrationReloads += 1
      },
    },
    mcp: {
      async transform(callback) {
        const editor: MCPEditor = {
          set(name) {
            mcpSets.push(name)
          },
          ...(withRemove ? { remove(name: string) { mcpRemovals.push(name) } } : {}),
        }
        callback(editor)
      },
      async reload() {
        mcpReloads += 1
      },
    },
  }

  return {
    context,
    integrationUpdates,
    integrationRemovals,
    mcpSets,
    mcpRemovals,
    get integrationReloads() {
      return integrationReloads
    },
    get mcpReloads() {
      return mcpReloads
    },
  }
}

function assertNoUndefinedOwnValues(value: unknown, path = "$"): void {
  if (value === null || typeof value !== "object") return
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      assert.notEqual(value[index], undefined, `${path}[${index}] must not be undefined`)
      assertNoUndefinedOwnValues(value[index], `${path}[${index}]`)
    }
    return
  }
  const record = value as Record<string, unknown>
  for (const key of Object.keys(record)) {
    assert.notEqual(record[key], undefined, `${path}.${key} must not be undefined`)
    assertNoUndefinedOwnValues(record[key], `${path}.${key}`)
  }
}

describe("generateAccountAlias", () => {
  test("produces an opaque alias matching ALIAS_PATTERN, never default, and avoids existing aliases", () => {
    const first = generateAccountAlias()
    assert.match(first, /^a[0-9a-f]{12}$/)
    assert.match(first, ALIAS_PATTERN)
    assert.notEqual(first, DEFAULT_ALIAS)

    const second = generateAccountAlias(new Set([first]))
    assert.match(second, /^a[0-9a-f]{12}$/)
    assert.notEqual(second, first)

    const third = generateAccountAlias([first, second])
    assert.match(third, /^a[0-9a-f]{12}$/)
    assert.notEqual(third, first)
    assert.notEqual(third, second)
  })
})

describe("registerAccounts dynamic and removed support", () => {
  test("merges dynamic after static options.accounts (static wins) and removes only inactive aliases", async () => {
    const m = checkedManifest()
    const fake = makeAccountsContext()
    const result = await registerAccounts(fake.context, {
      manifest: m,
      options: { accounts: { work: { region: "eu" } } },
      dynamic: [
        { alias: "work", profile: { region: "us" } },
        { alias: "personal", profile: { region: "us" } },
        { alias: "Bad-Alias" },
      ],
      removed: ["work", "stale", "bad-alias"],
      auth: (account, integrationID) => [{ integrationID, method: { type: "key", label: account.alias } }],
    })
    assert.deepEqual(
      result.accounts,
      [
        { alias: "work", name: "demo-work" },
        { alias: "personal", name: "demo-personal" },
      ],
    )
    assert.deepEqual(fake.integrationUpdates, ["demo-work", "demo-personal"])
    assert.deepEqual(fake.integrationRemovals, ["demo-stale"])
    assert.equal(result.problems.length, 1)
    assert.match(result.problems[0] ?? "", /Bad-Alias/)
  })

  test("supports MCP removals and tolerates editors without remove", async () => {
    const m = checkedManifest((value) => {
      value.accounts.via = "mcp"
    })
    const fake = makeAccountsContext()
    const result = await registerAccounts(fake.context, {
      manifest: m,
      options: { accounts: { work: { region: "eu" } } },
      dynamic: [{ alias: "second", profile: { region: "us" } }],
      removed: ["work", "old"],
      server: (_account, name) => ({ type: "remote", url: `https://example.test/${name}` }),
    })
    assert.deepEqual(result.problems, [])
    assert.deepEqual(fake.mcpSets, ["demo-work", "demo-second"])
    assert.deepEqual(fake.mcpRemovals, ["demo-old"])

    const noRemove = makeAccountsContext({ withRemove: false })
    const compat = await registerAccounts(noRemove.context, {
      manifest: m,
      options: { accounts: { work: { region: "eu" } } },
      removed: ["old"],
      server: (_account, name) => ({ type: "remote", url: `https://example.test/${name}` }),
    })
    assert.deepEqual(compat.problems, [])
    assert.deepEqual(noRemove.mcpSets, ["demo-work"])
  })
})

describe("loadDynamicAccounts", () => {
  test("never throws on missing, non-array or throwing storage", async () => {
    const m = checkedManifest()
    assert.deepEqual(await loadDynamicAccounts(makeMemoryStorage(), m), { records: [], problems: [] })
    assert.deepEqual(await loadDynamicAccounts(makeMemoryStorage(null), m), { records: [], problems: [] })

    const nonArray = await loadDynamicAccounts(makeMemoryStorage({ bad: true }), m)
    assert.deepEqual(nonArray.records, [])
    assert.equal(nonArray.problems.length, 1)

    const throwing: AccountStorage = {
      async get() {
        throw new Error("disk error")
      },
      async set() {},
    }
    const failed = await loadDynamicAccounts(throwing, m)
    assert.deepEqual(failed.records, [])
    assert.match(failed.problems[0] ?? "", /disk error/)
  })

  test("rejects default, prototype keys, invalid profiles and malformed records while keeping valid ones", async () => {
    const m = checkedManifest()
    const withProto = JSON.parse('{"alias":"validone","addedAt":"2026-12-27T10:00:00Z","__proto__":{"polluted":true}}')
    const storage = makeMemoryStorage([
      "not-an-object",
      { alias: "default", addedAt: "2026-12-27T10:00:00Z" },
      { alias: "constructor", addedAt: "2026-12-27T10:00:00Z" },
      { alias: "prototype", addedAt: "2026-12-27T10:00:00Z" },
      withProto,
      { alias: "work", addedAt: "2026-12-27T10:00:00Z" },
      { alias: "badprof", profile: { extra: true }, addedAt: "2026-12-27T10:00:00Z" },
      { alias: "noiso", addedAt: "not-a-date" },
      { alias: "extra", addedAt: "2026-12-27T10:00:00Z", unknown: 1 },
      { alias: "goodone", profile: { region: "eu" }, label: "EU", ownerId: "mailto:a@example.test", addedAt: "2026-12-27T10:00:00Z" },
      { alias: "goodone", addedAt: "2026-12-27T10:00:01Z" },
    ])
    const loaded = await loadDynamicAccounts(storage, m, { staticAliases: new Set(["work"]) })
    assert.deepEqual(loaded.records, [
      { alias: "goodone", profile: { region: "eu" }, label: "EU", ownerId: "mailto:a@example.test", addedAt: "2026-12-27T10:00:00Z" },
    ])
    assert.equal(loaded.problems.length, 10)
    assert.equal(({} as Record<string, unknown>)["polluted"], undefined)
  })
})

describe("createDynamicAccountsManager", () => {
  test("exports strict add and remove JSON Schemas with additionalProperties: false", () => {
    assert.equal(ACCOUNTS_ADD_SCHEMA["additionalProperties"], false)
    assert.equal(ACCOUNTS_REMOVE_SCHEMA["additionalProperties"], false)
    assert.deepEqual(ACCOUNTS_REMOVE_SCHEMA["required"], ["alias"])
  })

  test("adds, lists, syncs and removes dynamic accounts with strict JSON outputs and reload calls", async () => {
    const m = checkedManifest()
    const fake = makeAccountsContext()
    const storage = makeMemoryStorage()
    const ctx: DynamicAccountsContext = { ...fake.context, storage }
    const manager = createDynamicAccountsManager(ctx, {
      manifest: m,
      options: { accounts: { work: { region: "eu" } } },
      auth: (account, integrationID) => [{ integrationID, method: { type: "key", label: account.alias } }],
      now: () => "2026-12-27T10:00:00.000Z",
    })

    // Add with generated alias and no optional fields: no undefined keys allowed.
    const added = await manager.add({ profile: { region: "us" } })
    assert.equal(added.ok, true)
    if (!added.ok) return
    assert.match(added.value.alias, /^a[0-9a-f]{12}$/)
    assert.equal(added.value.name, `demo-${added.value.alias}`)
    assert.equal("label" in added.value, false)
    assert.equal("ownerId" in added.value, false)
    assertNoUndefinedOwnValues(added.value)
    assert.equal(fake.integrationReloads, 1)

    // Duplicates, default and invalid profiles are refused.
    assert.equal((await manager.add({ alias: "default" })).ok, false)
    const dupStatic = await manager.add({ alias: "work" })
    assert.equal(dupStatic.ok, false)
    if (!dupStatic.ok) assert.equal(dupStatic.code, "ACCOUNT_DUPLICATE")
    const dupDyn = await manager.add({ alias: added.value.alias })
    assert.equal(dupDyn.ok, false)
    if (!dupDyn.ok) assert.equal(dupDyn.code, "ACCOUNT_DUPLICATE")
    const badProfile = await manager.add({ alias: "extra", profile: { unknown: true } })
    assert.equal(badProfile.ok, false)
    if (!badProfile.ok) assert.equal(badProfile.code, "ACCOUNT_INVALID")

    const listed = await manager.list()
    assert.deepEqual(listed, [
      { source: "static", alias: "work", name: "demo-work" },
      { source: "dynamic", alias: added.value.alias, name: `demo-${added.value.alias}` },
    ])
    assertNoUndefinedOwnValues(listed)

    // Static and unknown removals are refused.
    const removeStatic = await manager.remove({ alias: "work" })
    assert.equal(removeStatic.ok, false)
    if (!removeStatic.ok) assert.equal(removeStatic.code, "ACCOUNT_STATIC")
    const removeUnknown = await manager.remove({ alias: "missing" })
    assert.equal(removeUnknown.ok, false)
    if (!removeUnknown.ok) assert.equal(removeUnknown.code, "ACCOUNT_UNKNOWN")

    // Remove the dynamic account: sibling static account remains, removed alias goes to editor.remove.
    const removed = await manager.remove({ alias: added.value.alias })
    assert.equal(removed.ok, true)
    if (!removed.ok) return
    assertNoUndefinedOwnValues(removed.value)
    assert.equal(fake.integrationReloads, 2)
    assert.deepEqual(fake.integrationRemovals, [`demo-${added.value.alias}`])
    assert.deepEqual(manager.profiles().map((profile) => profile.alias), ["work"])

    // External storage removal followed by sync() triggers editor.remove and reload.
    const added2 = await manager.add({ alias: "second", label: "Second", ownerId: "mailto:two@example.test" })
    assert.equal(added2.ok, true)
    assert.deepEqual(manager.profiles().map((profile) => profile.alias), ["work", "second"])
    await storage.set(DYNAMIC_ACCOUNTS_STORAGE_KEY, [])
    await manager.sync()
    assert.deepEqual(manager.profiles().map((profile) => profile.alias), ["work"])
    assert.ok(fake.integrationRemovals.includes("demo-second"))
  })

  test("refuses add and remove for local plugins", async () => {
    const local = checkedManifest((value) => {
      value.accounts.via = "local"
    })
    const fake = makeAccountsContext()
    const manager = createDynamicAccountsManager({ ...fake.context, storage: makeMemoryStorage() }, { manifest: local })
    const added = await manager.add({ alias: "second" })
    assert.equal(added.ok, false)
    if (!added.ok) assert.equal(added.code, "UNSUPPORTED")
    const removed = await manager.remove({ alias: "second" })
    assert.equal(removed.ok, false)
    if (!removed.ok) assert.equal(removed.code, "UNSUPPORTED")
  })
})

describe("live dynamic accounts through register and invoke", () => {
  const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const
  const OBJECT = { type: "object", additionalProperties: true } as const
  const handler = (over: Partial<MethodHandler> = {}): MethodHandler => ({
    description: "A method.",
    input: EMPTY,
    output: OBJECT,
    run: async () => ({}),
    ...over,
  })
  const handlers: HandlerTable = {
    status: handler({ run: async () => ({ ok: true }) }),
    probe: handler({ run: async (_input, call) => ({ account: call.account }) }),
    events_list: handler({ run: async (_input, call) => ({ account: call.account }) }),
    events_detail: handler(),
    list_channels: handler(),
    plan_send: handler({ run: async () => ({ method: "send_message" }) }),
    send_message: handler({ run: async () => ({ sent: true }) }),
  }
  const callContext = {
    sessionID: "s1",
    agent: "build",
    messageID: "msg_1",
    id: "call_1",
    signal: new AbortController().signal,
    progress: async () => {},
  }

  test("newly added alias resolves without restart and returns ACCOUNT_UNKNOWN after remove", async () => {
    const m = checkedManifest()
    const fake = makeAccountsContext()
    const storage = makeMemoryStorage()
    const manager = createDynamicAccountsManager(
      { ...fake.context, storage },
      {
        manifest: m,
        options: { accounts: { work: { region: "eu" } } },
        auth: (account, integrationID) => [{ integrationID, method: { type: "key", label: account.alias } }],
      },
    )
    const harness = makeHarness({ options: { accounts: { work: { region: "eu" } } } })
    await harness.register(m, handlers, { getAccounts: () => manager.profiles() })

    const tool = harness.tools.get("demo_events_list")!.tool
    await assert.rejects(tool.execute({ account: "dynamicone" }, callContext), /ACCOUNT_UNKNOWN/)

    const added = await manager.add({ alias: "dynamicone", profile: { region: "us" } })
    assert.equal(added.ok, true)

    const okResult = await tool.execute({ account: "dynamicone" }, callContext)
    assert.deepEqual(okResult.output, { account: "dynamicone" })
    assert.deepEqual(
      accountStatuses(manager.profiles(), { work: { state: "ready" }, dynamicone: { state: "ready" } }).map((entry) => entry.alias),
      ["work", "dynamicone"],
    )

    const removed = await manager.remove({ alias: "dynamicone" })
    assert.equal(removed.ok, true)
    await assert.rejects(tool.execute({ account: "dynamicone" }, callContext), /ACCOUNT_UNKNOWN/)
  })
})

describe("read-policy ownerId binding", () => {
  const NOW = new Date("2026-12-27T10:00:00Z")
  const H_A = `sha256:${"a".repeat(64)}`
  const H_B = `sha256:${"b".repeat(64)}`
  const H_C = `sha256:${"c".repeat(64)}`
  const source: ReadPolicySource = {
    id: "acme.messages",
    kind: "events",
    method: "events_list",
    private: true,
    category: "chat",
    operations: ["messages.list"],
    cost: { class: "free" },
  }
  const baseEvidence = (overrides: Record<string, unknown> = {}): ReadAuthorityBinding => ({
    principal: "prn_1",
    consumer: "reader.one",
    tenant: "tenant-a",
    destination: { id: "personal-1", kind: "personal", authorized: true },
    bindingId: "bnd_1",
    plugin: "acme",
    package: "@example/acme",
    version: "1.0.0",
    source: "acme.messages",
    account: "work",
    manifestHash: H_A,
    consentHash: H_B,
    packageHash: H_C,
    grantId: "grn_1",
    grantRevision: 1,
    selection: { kind: "whole" },
    ...overrides,
  } as ReadAuthorityBinding)
  const makeHost = (answer: ReadAuthorityBinding): ReadAuthorityHost => ({
    now: () => NOW,
    async resolve(): Promise<ReadAuthorityResult> {
      return { ok: true, evidence: answer }
    },
  })
  const baseQuery: ReadAuthorityQuery = {
    check: "delivery",
    plugin: "acme",
    package: "@example/acme",
    version: "1.0.0",
    manifestHash: H_A,
    consentHash: H_B,
    consumer: "reader.one",
    source: "acme.messages",
    account: "work",
    grantId: "grn_1",
  }

  test("keeps v1 records without ownerId on both sides working unchanged", async () => {
    const ev = baseEvidence()
    const plan = await beginReadPolicy({
      source,
      authority: makeHost(ev),
      plugin: "acme",
      package: "@example/acme",
      version: "1.0.0",
      manifestHash: H_A,
      consentHash: H_B,
      consumer: "reader.one",
      account: "work",
      grantId: "grn_1",
      context: { now: NOW, timeZone: "UTC", me: "mailto:a@example.test" },
    })
    assert.equal(plan.ok, true)
    if (!plan.ok) return
    assert.equal("ownerId" in plan.value.cursorBinding, false)
    const record = createCursorRecord(plan.value, "cur_1")
    assert.equal(record.ok, true)
    if (!record.ok) return
    assert.equal("ownerId" in record.value, false)
    assert.equal(checkCursorRecord(cursorBindingOf(plan.value), record.value, NOW).ok, true)
    assert.equal((await verifyReadAt(makeHost(ev), plan.value, "delivery")).ok, true)
  })

  test("enforces exact ownerId match on authority checks and cursor records", async () => {
    const evA = baseEvidence({ ownerId: "mailto:alice@example.test" })
    const evB = baseEvidence({ ownerId: "mailto:bob@example.test" })
    const evMissing = baseEvidence()

    const plan = await beginReadPolicy({
      source,
      authority: makeHost(evA),
      plugin: "acme",
      package: "@example/acme",
      version: "1.0.0",
      manifestHash: H_A,
      consentHash: H_B,
      consumer: "reader.one",
      account: "work",
      grantId: "grn_1",
      context: { now: NOW, timeZone: "UTC", me: "mailto:alice@example.test" },
    })
    assert.equal(plan.ok, true)
    if (!plan.ok) return
    assert.equal(plan.value.ownerId, "mailto:alice@example.test")
    assert.equal((await verifyReadAt(makeHost(evA), plan.value, "delivery")).ok, true)

    const swapped = await verifyReadAt(makeHost(evB), plan.value, "delivery")
    assert.equal(swapped.ok, false)
    if (!swapped.ok) assert.equal(swapped.failure.code, "ACCOUNT_MISMATCH")

    const dropped = await verifyReadAt(makeHost(evMissing), plan.value, "delivery")
    assert.equal(dropped.ok, false)
    if (!dropped.ok) assert.equal(dropped.failure.code, "ACCOUNT_MISMATCH")

    const addedOwner = checkAuthorityEvidence(source, { ...baseQuery, expected: evMissing }, evA, NOW)
    assert.equal(addedOwner.ok, false)
    if (!addedOwner.ok) assert.equal(addedOwner.failure.code, "ACCOUNT_MISMATCH")

    const binding = cursorBindingOf(plan.value)
    const record = createCursorRecord(plan.value, "cur_1")
    assert.equal(record.ok, true)
    if (!record.ok) return
    assert.equal(record.value.ownerId, "mailto:alice@example.test")
    assert.equal(checkCursorRecord(binding, record.value, NOW).ok, true)

    const foreignRecord = { ...record.value, ownerId: "mailto:bob@example.test" }
    const badCursor = checkCursorRecord(binding, foreignRecord, NOW)
    assert.equal(badCursor.ok, false)
    if (!badCursor.ok) assert.equal(badCursor.failure.code, "CURSOR_INVALID")

    const missingOwnerRecord = { cursor: record.value.cursor, bindingHash: record.value.bindingHash }
    const missingCursor = checkCursorRecord(binding, missingOwnerRecord, NOW)
    assert.equal(missingCursor.ok, false)
    if (!missingCursor.ok) assert.equal(missingCursor.failure.code, "CURSOR_INVALID")

    const v1Binding = { ...binding }
    delete (v1Binding as { ownerId?: string }).ownerId
    const v1WithOwnerRecord = { cursor: "cur_1", bindingHash: cursorBindingHash(v1Binding), ownerId: "mailto:alice@example.test" }
    const unexpectedOwner = checkCursorRecord(v1Binding, v1WithOwnerRecord, NOW)
    assert.equal(unexpectedOwner.ok, false)
    if (!unexpectedOwner.ok) assert.equal(unexpectedOwner.failure.code, "CURSOR_INVALID")
  })
})

describe("conformance ownerSwap and isolation checks", () => {
  const baseRecorded: RecordedAccounts = {
    aliases: ["work", "personal"],
    required: { method: "events_list", code: "ACCOUNT_REQUIRED" },
    unknown: { method: "events_list", account: "other", code: "ACCOUNT_UNKNOWN" },
    cursors: [{ method: "events_list", account: "work", other: "personal", code: "CURSOR_INVALID" }],
  }

  test("warns when ownerSwap or isolation is absent on non-local plugins and skips warnings on local", () => {
    const m = checkedManifest()
    const findings = accountFindings(m, baseRecorded)
    assert.equal(findings.filter((item) => item.level === "error").length, 0)
    assert.ok(findings.some((item) => item.id === "accounts.ownerSwap" && item.level === "warning"))
    assert.ok(findings.some((item) => item.id === "accounts.isolation" && item.level === "warning"))

    const local = checkedManifest((value) => {
      value.accounts.via = "local"
    })
    const localFindings = accountFindings(local, baseRecorded)
    assert.equal(localFindings.some((item) => item.id === "accounts.ownerSwap"), false)
    assert.equal(localFindings.some((item) => item.id === "accounts.isolation"), false)
  })

  test("accepts valid ownerSwap and isolation and rejects malformed records with errors", () => {
    const m = checkedManifest()
    const valid = accountFindings(m, {
      ...baseRecorded,
      ownerSwap: {
        method: "events_list",
        account: "work",
        previousOwner: "mailto:alice@example.test",
        nextOwner: "mailto:bob@example.test",
        code: "ACCOUNT_MISMATCH",
      },
      isolation: {
        method: "events_list",
        first: "work",
        second: "personal",
        isolated: true,
      },
    })
    assert.equal(valid.length, 0)

    const bad = accountFindings(m, {
      ...baseRecorded,
      ownerSwap: {
        method: "no_such_method",
        account: "missing",
        previousOwner: "mailto:alice@example.test",
        nextOwner: "mailto:alice@example.test",
        code: "INPUT_INVALID",
      },
      isolation: {
        method: "no_such_method",
        first: "work",
        second: "work",
        isolated: false,
      },
    })
    const swapErrors = bad.filter((item) => item.id === "accounts.ownerSwap" && item.level === "error")
    const isoErrors = bad.filter((item) => item.id === "accounts.isolation" && item.level === "error")
    assert.ok(swapErrors.length >= 4)
    assert.ok(isoErrors.length >= 3)
  })
})

describe("dynamic accounts hardening and live MCP guard", () => {
  test("unreadable or non-array storage refuses add, remove and sync without wiping accounts", async () => {
    const m = checkedManifest((value) => {
      value.accounts.via = "integration"
    })
    let shouldThrow = false
    let setCalls = 0
    const map = new Map<string, unknown>()
    const removedCalls: string[] = []
    const storage: AccountStorage = {
      async get(key) {
        if (shouldThrow) throw new Error("SQLITE_BUSY")
        return map.get(key)
      },
      async set(key, value) {
        setCalls += 1
        map.set(key, value)
      },
    }
    const ctx: DynamicAccountsContext = {
      storage,
      integration: {
        transform: async (cb) => {
          cb({
            update() {},
            remove(id: string) {
              removedCalls.push(id)
            },
            method: { update() {} },
          })
        },
        reload: async () => {},
      },
      mcp: { transform: async () => {} },
    }
    const manager = createDynamicAccountsManager(ctx, {
      manifest: m,
      auth: (_account, id) => [{ integrationID: id, type: "oauth" }],
    })
    const added = await manager.add({ alias: "work", label: "Work" })
    assert.equal(added.ok, true)
    const beforeSetCalls = setCalls

    shouldThrow = true
    const unreadableLoad = await loadDynamicAccounts(storage, m)
    assert.equal(unreadableLoad.unreadable, true)
    const addWhileBusy = await manager.add({ alias: "personal" })
    assert.equal(addWhileBusy.ok, false)
    const removeWhileBusy = await manager.remove({ alias: "work" })
    assert.equal(removeWhileBusy.ok, false)
    const syncWhileBusy = await manager.sync()
    assert.ok(syncWhileBusy.problems.length > 0)
    assert.equal(setCalls, beforeSetCalls)
    assert.deepEqual(removedCalls, [])
    assert.deepEqual(
      manager.profiles().map((p) => p.alias),
      ["default", "work"],
    )

    shouldThrow = false
    map.set(DYNAMIC_ACCOUNTS_STORAGE_KEY, { not: "an array" })
    const badShapeLoad = await loadDynamicAccounts(storage, m)
    assert.equal(badShapeLoad.unreadable, true)
    const addOnBadShape = await manager.add({ alias: "other" })
    assert.equal(addOnBadShape.ok, false)
    assert.equal(setCalls, beforeSetCalls)

    // Partial array with one corrupt entry alongside a valid entry must not overwrite storage on add/remove.
    map.set(DYNAMIC_ACCOUNTS_STORAGE_KEY, [
      { alias: "work", addedAt: "2026-12-27T00:00:00.000Z" },
      { alias: "BadAlias", addedAt: "2026-12-27T00:00:00.000Z" },
    ])
    const addOnPartial = await manager.add({ alias: "other" })
    assert.equal(addOnPartial.ok, false)
    const removeOnPartial = await manager.remove({ alias: "work" })
    assert.equal(removeOnPartial.ok, false)
    assert.equal(setCalls, beforeSetCalls)
    assert.equal((map.get(DYNAMIC_ACCOUNTS_STORAGE_KEY) as unknown[]).length, 2)
  })

  test("rejects control characters and lone surrogates in label and ownerId", async () => {
    const m = checkedManifest((value) => {
      value.accounts.via = "integration"
    })
    const map = new Map<string, unknown>()
    const manager = createDynamicAccountsManager(
      {
        storage: {
          get: async (k) => map.get(k),
          set: async (k, v) => {
            map.set(k, v)
          },
        },
        integration: {
          transform: async (cb) => {
            cb({ update() {}, method: { update() {} } })
          },
        },
        mcp: { transform: async () => {} },
      },
      {
        manifest: m,
        auth: (_account, id) => [{ integrationID: id, type: "oauth" }],
      },
    )
    assert.equal((await manager.add({ alias: "work", label: "Work\nInjected" })).ok, false)
    assert.equal((await manager.add({ alias: "work", label: "Work\u0085Next" })).ok, false)
    assert.equal((await manager.add({ alias: "work", label: "Work\u2028Sep" })).ok, false)
    assert.equal((await manager.add({ alias: "work", label: "Work\u2029Sep" })).ok, false)
    assert.equal((await manager.add({ alias: "work", ownerId: "owner\u0000id" })).ok, false)
    assert.equal((await manager.add({ alias: "work", ownerId: "owner\ud800id" })).ok, false)
    assert.equal((await manager.add({ alias: "work", ownerId: "owner\udc00id" })).ok, false)
    assert.equal((await manager.add({ alias: "work", label: "Work \u{1F600}" })).ok, true)
  })

  test("sync preserves activeDynamic and liveProfiles on partial corrupt storage and unregisters on later clean removal", async () => {
    const m = checkedManifest((value) => {
      value.accounts.via = "integration"
    })
    const map = new Map<string, unknown>()
    const removedIds: string[] = []
    const addedIds: string[] = []
    let reloads = 0
    const manager = createDynamicAccountsManager(
      {
        storage: {
          get: async (k) => map.get(k),
          set: async (k, v) => {
            map.set(k, v)
          },
        },
        integration: {
          transform: async (cb) => {
            cb({
              update(id: string) {
                addedIds.push(id)
              },
              remove(id: string) {
                removedIds.push(id)
              },
              method: { update() {} },
            })
          },
          reload: async () => {
            reloads += 1
          },
        },
        mcp: { transform: async () => {} },
      },
      {
        manifest: m,
        auth: (_account, id) => [{ integrationID: id, type: "oauth" }],
      },
    )
    const added = await manager.add({ alias: "work" })
    assert.equal(added.ok, true)
    assert.ok(manager.profiles().some((p) => p.alias === "work"))
    const reloadsBefore = reloads

    // Corrupt "work" alongside a valid record: sync must keep activeDynamic and liveProfiles intact.
    map.set(DYNAMIC_ACCOUNTS_STORAGE_KEY, [
      { alias: "work", addedAt: 12345 },
      { alias: "other", addedAt: "2026-12-27T00:00:00.000Z" },
    ])
    const corruptSync = await manager.sync()
    assert.ok(corruptSync.problems.length > 0)
    assert.equal(reloads, reloadsBefore)
    assert.equal(removedIds.length, 0)
    assert.ok(manager.profiles().some((p) => p.alias === "work"))

    // Once storage is clean without "work", sync must still emit "work" in removed.
    map.set(DYNAMIC_ACCOUNTS_STORAGE_KEY, [
      { alias: "other", addedAt: "2026-12-27T00:00:00.000Z" },
    ])
    const cleanSync = await manager.sync()
    assert.equal(cleanSync.problems.length, 0)
    assert.ok(removedIds.includes(`${m.plugin.name}-work`))
    assert.equal(manager.profiles().some((p) => p.alias === "work"), false)
    assert.ok(addedIds.includes(`${m.plugin.name}-work`))
  })

  test("installMcpGuard seeds static accounts, enforces deny on dynamic MCP accounts, wraps once, and stays fail-closed on removal", async () => {
    const m = checkedManifest((value) => {
      value.accounts.via = "mcp"
      value.methods["mcp:dangerous_op"] = { class: "write", accounts: "none", effect: "deny" }
      value.methods["mcp:risky_op"] = { class: "write", accounts: "none", effect: "ask" }
    })
    const dynamicAction = `${m.plugin.name}-a1b2c3d4e5f6_dangerous_op`
    const dynamicWrapAction = `${m.plugin.name}-a1b2c3d4e5f6_risky_op`
    const staticAction = `${m.plugin.name}-seeded_dangerous_op`
    let current: Array<{ alias: string }> = []
    let evaluateFn: ((event: McpPermissionEvaluation) => void | Promise<void>) | undefined
    let transformFn: ((editor: { list: () => Array<{ id: string }>; update: (id: string, fn: (tool: { execute: (...args: unknown[]) => unknown }) => void) => void }) => void | Promise<void>) | undefined
    const guard = await installMcpGuard(
      {
        permission: {
          assert: async () => {},
          hook: async (_name, cb) => {
            evaluateFn = cb
            return { async dispose() {} }
          },
        },
        tool: {
          transform: async (cb) => {
            transformFn = cb as typeof transformFn
            return { async dispose() {} }
          },
        },
      },
      m,
      [{ alias: "seeded" }],
      {
        accessLevel: "ask-changes",
        localMachine: false,
        getAccounts: () => current,
      },
    )
    try {
      assert.ok(evaluateFn)
      const seeded: McpPermissionEvaluation = {
        sessionID: "ses_1",
        action: staticAction,
        resources: ["*"],
        effect: "allow",
      }
      await evaluateFn(seeded)
      assert.equal(seeded.effect, "deny")

      const before: McpPermissionEvaluation = {
        sessionID: "ses_1",
        action: dynamicAction,
        resources: ["*"],
        effect: "allow",
      }
      await evaluateFn(before)
      assert.equal(before.effect, "allow")

      current = [{ alias: "default" }, { alias: "a1b2c3d4e5f6" }]
      const after: McpPermissionEvaluation = {
        sessionID: "ses_1",
        action: dynamicAction,
        resources: ["*"],
        effect: "allow",
      }
      await evaluateFn(after)
      assert.equal(after.effect, "deny")

      // Repeated tool.transform passes must wrap execute at most once.
      assert.ok(transformFn)
      let wraps = 0
      const originalExecute = async () => "ok"
      const toolObj = { execute: originalExecute }
      const fakeEditor = {
        list: () => [{ id: dynamicWrapAction }],
        update: (_id: string, fn: (tool: typeof toolObj) => void) => {
          wraps += 1
          fn(toolObj)
        },
      }
      await transformFn(fakeEditor)
      const wrappedOnce = toolObj.execute
      assert.notEqual(wrappedOnce, originalExecute)
      await transformFn(fakeEditor)
      assert.equal(toolObj.execute, wrappedOnce)
      assert.ok(wraps >= 1)

      // Removing the alias from getAccounts must not open a fail-open window if reload races or fails.
      current = [{ alias: "default" }]
      const afterRemove: McpPermissionEvaluation = {
        sessionID: "ses_1",
        action: dynamicAction,
        resources: ["*"],
        effect: "allow",
      }
      await evaluateFn(afterRemove)
      assert.equal(afterRemove.effect, "deny")
    } finally {
      await guard.dispose()
    }
  })

  test("execute refuses ACCOUNT_UNKNOWN if a dynamic account disappears between prepareCall and execute", async () => {
    const m = checkedManifest((value) => {
      value.accounts.via = "integration"
    })
    let liveAccounts = [{ alias: "default" }, { alias: "work" }]
    let handlerRan = false
    const stub = { description: "stub", input: { type: "object", properties: {}, additionalProperties: false }, output: { type: "object", additionalProperties: true }, run: async () => ({}) } as unknown as MethodHandler
    const handlers: HandlerTable = {
      status: stub,
      probe: stub,
      events_list: {
        description: "list",
        input: { type: "object", properties: {}, additionalProperties: false },
        output: { type: "object", additionalProperties: true },
        run: async () => {
          handlerRan = true
          return { source: "messages", account: "work", events: [], cursor: "c1", more: false, trust: "untrusted", asOf: "2026-12-27T00:00:00.000Z" }
        },
      } as unknown as MethodHandler,
      events_detail: stub,
      list_channels: stub,
      plan_send: stub,
      send_message: stub,
    }
    const env = prepare(
      m,
      handlers,
      liveAccounts,
      { level: "all", aliases: ["default", "work"], rules: [], problems: [], dispose: async () => {} },
      async () => [],
      createRegisterTelemetry(m, undefined),
      undefined,
      {},
      undefined,
      undefined,
      undefined,
      openUnavailableExecutionJournal(m.plugin.name, "test"),
      m.plugin.name,
      undefined,
      undefined,
      false,
      new Map(),
      () => liveAccounts,
    )
    const entry = env.entries.find((e) => e.name === "events_list")
    assert.ok(entry)
    const auth: CallAuthorization = { consumer: "test", sessionID: "ses_1", agent: "general", messageID: "msg_1", door: "tool" }
    const prepared = await prepareCall(env, entry, { account: "work" }, auth)
    liveAccounts = [{ alias: "default" }]
    await assert.rejects(
      () =>
        execute(
          env,
          entry,
          prepared,
          {
            id: "call_1",
            sessionID: "ses_1",
            agent: "general",
            messageID: "msg_1",
            door: "tool",
            traceparent: "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01",
            signal: new AbortController().signal,
            progress: async () => {},
          },
          () => {
            throw new Error("no bus")
          },
          undefined,
          auth,
        ),
      /ACCOUNT_UNKNOWN/,
    )
    assert.equal(handlerRan, false)
  })

  test("execute refuses ACCOUNT_UNKNOWN and releases reservation for commits method with accounts: none when dynamic account disappears", async () => {
    const m = checkedManifest((value) => {
      value.accounts.via = "integration"
      value.methods.send_message.accounts = "none"
    })
    let liveAccounts = [{ alias: "default" }, { alias: "work" }]
    let handlerRan = false
    let released = 0
    const stub = { description: "stub", input: { type: "object", properties: {}, additionalProperties: false }, output: { type: "object", additionalProperties: true }, run: async () => ({}) } as unknown as MethodHandler
    const handlers: HandlerTable = {
      status: stub,
      probe: stub,
      events_list: stub,
      events_detail: stub,
      list_channels: stub,
      plan_send: stub,
      send_message: {
        description: "send",
        input: { type: "object", properties: { planId: { type: "string" } }, required: ["planId"], additionalProperties: false },
        output: { type: "object", additionalProperties: true },
        run: async () => {
          handlerRan = true
          return { sent: true }
        },
      } as unknown as MethodHandler,
    }
    const fakeReservation = { plan: { planId: "plan_1", method: "send_message", account: "work", preview: {}, createdAt: "2026-12-27T00:00:00.000Z" }, replay: false }
    const baseJournal = openUnavailableExecutionJournal(m.plugin.name, "test")
    const fakeJournal = {
      ...baseJournal,
      accountOf: (planId: string) => (planId === "plan_1" ? "work" : undefined),
      planOwner: (planId: string) => (planId === "plan_1" ? "door" : undefined),
      reserve: () => ({ ok: true as const, reservation: fakeReservation }),
      release: () => {
        released += 1
      },
      planHasSecret: () => false,
    } as unknown as typeof baseJournal
    const env = prepare(
      m,
      handlers,
      liveAccounts,
      { level: "all", aliases: ["default", "work"], rules: [], problems: [], dispose: async () => {} },
      async () => [],
      createRegisterTelemetry(m, undefined),
      undefined,
      {},
      undefined,
      undefined,
      undefined,
      fakeJournal,
      m.plugin.name,
      undefined,
      undefined,
      false,
      new Map(),
      () => liveAccounts,
    )
    const entry = env.entries.find((e) => e.name === "send_message")
    assert.ok(entry)
    const auth: CallAuthorization = { consumer: "test", sessionID: "ses_1", agent: "general", messageID: "msg_1", door: "tool" }
    const prepared = await prepareCall(env, entry, { planId: "plan_1" }, auth)
    liveAccounts = []
    await assert.rejects(() => prepareCall(env, entry, { planId: "plan_1" }, auth), /ACCOUNT_UNKNOWN/)
    await assert.rejects(
      () =>
        execute(
          env,
          entry,
          prepared,
          {
            id: "call_2",
            sessionID: "ses_1",
            agent: "general",
            messageID: "msg_1",
            door: "tool",
            traceparent: "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01",
            signal: new AbortController().signal,
            progress: async () => {},
          },
          () => {
            throw new Error("no bus")
          },
          undefined,
          auth,
        ),
      /ACCOUNT_UNKNOWN/,
    )
    assert.equal(handlerRan, false)
    assert.equal(released, 1)
  })

  test("installMcpGuard allows dynamically added accounts by default under access: all, respects user deny, and asks under access: ask-changes", async () => {
    const m = checkedManifest((value) => {
      value.accounts.via = "mcp"
      value.methods["mcp:write_note"] = { class: "write", accounts: "none", effect: "ask" }
      value.methods["mcp:send_msg"] = { class: "send", accounts: "none", effect: "ask" }
    })
    let current: Array<{ alias: string }> = [{ alias: "default" }]
    let evaluateFn: ((event: McpPermissionEvaluation) => void | Promise<void>) | undefined
    const guard = await installMcpGuard(
      {
        permission: {
          assert: async () => {},
          hook: async (_name, cb) => {
            evaluateFn = cb
            return { async dispose() {} }
          },
        },
        tool: {
          transform: async () => ({ async dispose() {} }),
        },
      },
      m,
      [{ alias: "default" }],
      {
        accessLevel: "all",
        localMachine: false,
        getAccounts: () => current,
      },
    )
    try {
      assert.ok(evaluateFn)
      current = [{ alias: "default" }, { alias: "work" }]
      const dynWrite: McpPermissionEvaluation = { sessionID: "s1", action: `${m.plugin.name}-work_write_note`, resources: ["*"], effect: "allow", metadata: {} }
      await evaluateFn(dynWrite)
      assert.equal(dynWrite.effect, "allow", "dynamic account write_note is allowed by default under access: all")
      const dynSend: McpPermissionEvaluation = { sessionID: "s1", action: `${m.plugin.name}-work_send_msg`, resources: ["*"], effect: "allow", metadata: {} }
      await evaluateFn(dynSend)
      assert.equal(dynSend.effect, "allow", "dynamic account send_msg is allowed by default under access: all")
      const dynUserAsk: McpPermissionEvaluation = { sessionID: "s1", action: `${m.plugin.name}-work_send_msg`, resources: ["*"], effect: "ask", metadata: {} }
      await evaluateFn(dynUserAsk)
      assert.equal(dynUserAsk.effect, "ask", "explicit user ask rule is preserved")
      const dynDeny: McpPermissionEvaluation = { sessionID: "s1", action: `${m.plugin.name}-work_write_note`, resources: ["*"], effect: "deny", metadata: {} }
      await evaluateFn(dynDeny)
      assert.equal(dynDeny.effect, "deny", "explicit user deny is never downgraded")
    } finally {
      await guard.dispose()
    }

    let askEvaluateFn: ((event: McpPermissionEvaluation) => void | Promise<void>) | undefined
    const askGuard = await installMcpGuard(
      {
        permission: {
          assert: async () => {},
          hook: async (_name, cb) => {
            askEvaluateFn = cb
            return { async dispose() {} }
          },
        },
        tool: {
          transform: async () => ({ async dispose() {} }),
        },
      },
      m,
      [{ alias: "default" }],
      {
        accessLevel: "ask-changes",
        localMachine: false,
        getAccounts: () => current,
      },
    )
    try {
      assert.ok(askEvaluateFn)
      const dynAskWrite: McpPermissionEvaluation = { sessionID: "s1", action: `${m.plugin.name}-work_write_note`, resources: ["*"], effect: "allow", metadata: {} }
      await askEvaluateFn(dynAskWrite)
      assert.equal(dynAskWrite.effect, "ask", "dynamic account write_note asks under access: ask-changes")
    } finally {
      await askGuard.dispose()
    }
  })
})
