import assert from "node:assert/strict"
import { describe, test } from "node:test"
import {
  accountLabel,
  accountName,
  accountsOf,
  accountStatus,
  accountStatuses,
  aliasProblem,
  aliasesSentence,
  DEFAULT_ALIAS,
  hasAccount,
  IDENTITY_MAX,
  isAlias,
  localIdentity,
  REASON_MAX,
  redactReason,
  registerAccounts,
  resolveAccount,
  resolveActiveConnectionId,
  STATUS_SCHEMA,
  statusAnswer,
} from "../src/accounts.ts"
import { decodeBoundCursor, encodeBoundCursor } from "../src/cursor.ts"
import { checkManifest, EXTENSION_KEY, PLUGIN_NAME, type Manifest } from "../src/manifest.ts"
import { serverOf } from "../src/access.ts"
import { validate } from "../src/register/validate.ts"
import { manifest } from "./support/manifest.ts"

const checkedManifest = (change: (value: any) => void = () => {}): Manifest => {
  const checked = checkManifest(manifest(change))
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
}

describe("aliases", () => {
  test("one lowercase letter, then up to 31 lowercase letters or digits; no underscore", () => {
    for (const alias of ["default", "work", "personal", "a", "a".repeat(32)]) assert.equal(isAlias(alias), true, alias)
    for (const alias of ["Work", "2work", "work-2", "work_2", "work 2", "", "a".repeat(33)]) assert.equal(isAlias(alias), false, alias)
    assert.equal(aliasProblem("work"), undefined)
    assert.match(aliasProblem("work-2") ?? "", /must match/)
    assert.match(aliasProblem(2) ?? "", /must be a string/)
  })

  test("names derive from the plugin's name, and default has none", () => {
    assert.equal(accountName("slack", DEFAULT_ALIAS), "slack")
    assert.equal(accountName("slack", "work"), "slack-work")
    assert.equal(accountLabel("Slack", "work"), "Slack (work)")
    assert.equal(accountLabel("Slack", DEFAULT_ALIAS), "Slack")
    assert.throws(() => accountName("slack", "Work"), /not an account alias/)
  })

  test("a one-letter plugin name derives x and x-work, distinct from an x-work extension key", () => {
    assert.equal(accountName("x", DEFAULT_ALIAS), "x")
    assert.equal(accountName("x", "work"), "x-work")
    assert.deepEqual(serverOf("x", "work", ["work"]), { ok: true, value: "x-work" })
    assert.equal(PLUGIN_NAME.test("x"), true)
    assert.equal(EXTENSION_KEY.test("x-work"), true)
    const value = checkedManifest((m) => {
      m.plugin.name = "x"
      m.sources[0].id = "x.messages"
      m.sources[1].id = "x.channels"
      m.actions[0].id = "x.messages.send"
      m["x-work"] = { placement: "sidebar" }
    })
    assert.deepEqual(value["x-work"], { placement: "sidebar" })
    const plan = accountsOf(value, { accounts: { work: {} } })
    assert.equal(plan.ok, true)
    assert.deepEqual(plan.ok ? plan.value.accounts.map((account) => account.alias) : [], ["work"])
  })
})

describe("accountsOf", () => {
  test("a plugin that signs in to nothing has no accounts", () => {
    const value = checkedManifest((m) => delete m.accounts)
    const plan = accountsOf(value)
    assert.deepEqual(plan.ok, true)
    if (!plan.ok) return
    assert.equal(plan.value.mechanism, undefined)
    assert.deepEqual(plan.value.accounts, [])
  })

  test("with no accounts option there is exactly one default account", () => {
    const plan = accountsOf(checkedManifest())
    assert.equal(plan.ok, true)
    if (!plan.ok) return
    assert.equal(plan.value.mechanism, "integration")
    assert.deepEqual(plan.value.accounts.map((account) => account.alias), ["default"])
    assert.equal(hasAccount(plan.value, "default"), true)
    assert.equal(hasAccount(plan.value, "work"), false)
  })

  test("two aliases keep their order and profiles, checked against the plugin's profile schema", () => {
    const options = { accounts: { work: { region: "eu" }, personal: { region: "us" } } }
    const plan = accountsOf(checkedManifest(), options)
    assert.equal(plan.ok, true)
    if (!plan.ok) return
    assert.deepEqual(plan.value.accounts, [
      { alias: "work", profile: { region: "eu" } },
      { alias: "personal", profile: { region: "us" } },
    ])
  })

  test("refuses an alias that breaks the rule, a profile that breaks the plugin's schema, and a non-object option", () => {
    const value = checkedManifest()
    for (const [options, expected] of [
      [{ accounts: { "work-2": { region: "eu" } } }, /options\.accounts\.work-2/],
      [{ accounts: { Work: { region: "eu" } } }, /options\.accounts\.Work/],
      [{ accounts: { work: "eu" } }, /options\.accounts\.work: must be an object/],
      [{ accounts: { work: { region: 2 } } }, /options\.accounts\.work\.region/],
      [{ accounts: { work: { extra: true } } }, /options\.accounts\.work\.extra/],
      [{ accounts: "work" }, /options\.accounts: must be a map/],
    ] as const) {
      const plan = accountsOf(value, options as Record<string, unknown>)
      assert.equal(plan.ok, false, JSON.stringify(options))
      if (!plan.ok) assert.match(plan.problems.join("; "), expected)
    }
    // An empty map is the one default account.
    const empty = accountsOf(value, { accounts: {} })
    assert.equal(empty.ok, true)
    if (empty.ok) assert.deepEqual(empty.value.accounts.map((account) => account.alias), ["default"])
  })

  test("a local plugin has one default account with the machine's identity", () => {
    const value = checkedManifest((m) => (m.accounts.via = "local"))
    const plan = accountsOf(value, { accounts: { work: { region: "eu" } } })
    assert.equal(plan.ok, false)
    if (!plan.ok) assert.match(plan.problems.join("; "), /one account, named default/)
    const one = accountsOf(value)
    assert.equal(one.ok, true)
    if (!one.ok) return
    assert.equal(one.value.accounts.length, 1)
    assert.match(one.value.accounts[0]!.identity ?? "", /^os-user:.+@.+$/)
    assert.equal(localIdentity({ user: "ana", host: "box" }), "os-user:ana@box")
  })
})

describe("resolveAccount", () => {
  const two = [{ alias: "work" }, { alias: "personal" }]

  test("with one account, omitting it is fine; with more than one it is ACCOUNT_REQUIRED, listing the aliases", () => {
    assert.deepEqual(resolveAccount([{ alias: "work" }]), { ok: true, alias: "work" })
    const required = resolveAccount(two)
    assert.equal(required.ok, false)
    if (required.ok) return
    assert.equal(required.code, "ACCOUNT_REQUIRED")
    assert.match(required.next, /work/)
    assert.match(required.next, /personal/)
    assert.equal(aliasesSentence(two), "Pass account, one of: work or personal.")
  })

  test("names the alias when it is declared, and ACCOUNT_UNKNOWN when it is not", () => {
    assert.deepEqual(resolveAccount(two, { account: "work" }), { ok: true, alias: "work" })
    const unknown = resolveAccount(two, { account: "family" })
    assert.equal(unknown.ok, false)
    if (unknown.ok) return
    assert.equal(unknown.code, "ACCOUNT_UNKNOWN")
    assert.match(unknown.next, /Pass account, one of: work, personal/)
    const wrongType = resolveAccount(two, { account: 2 })
    assert.equal(wrongType.ok ? "" : wrongType.code, "ACCOUNT_UNKNOWN")
  })

  test("a plugin with no accounts resolves default when none is named, and refuses a named one", () => {
    assert.deepEqual(resolveAccount([]), { ok: true, alias: "default" })
    const named = resolveAccount([], { account: "work" })
    assert.equal(named.ok, false)
    if (!named.ok) assert.match(named.next, /Leave account out/)
  })
})

describe("registerAccounts with a synthetic context", () => {
  type Update = { id: string; name: string | undefined; methods: unknown[] }
  function integrationContext(fail?: (id: string) => boolean) {
    const updates: Update[] = []
    const ctx = {
      integration: {
        async transform(callback: (editor: any) => void) {
          const editor = {
            get: () => undefined,
            update(id: string, update: (ref: { id: string; name: string }) => void) {
              if (fail?.(id)) throw new Error("the host refused it")
              const ref = { id, name: "" }
              update(ref)
              updates.push({ id, name: ref.name, methods: [] })
            },
            method: {
              list: () => [],
              update(input: unknown) {
                updates.at(-1)!.methods.push(input)
              },
              remove: () => {},
            },
          }
          callback(editor)
          return {}
        },
      },
      mcp: { transform: async () => ({}) },
    }
    return { ctx, updates }
  }

  function mcpContext() {
    const servers: { name: string; config: unknown }[] = []
    const ctx = {
      integration: { transform: async () => ({}) },
      mcp: {
        async transform(callback: (editor: any) => void) {
          const editor = {
            list: () => [],
            get: () => undefined,
            set(name: string, config: unknown) {
              servers.push({ name, config })
            },
            update: () => {},
            remove: () => {},
          }
          callback(editor)
          return {}
        },
      },
    }
    return { ctx, servers }
  }

  test("an integration plugin registers one integration per alias, with its auth methods", async () => {
    const { ctx, updates } = integrationContext()
    const result = await registerAccounts(ctx, {
      manifest: checkedManifest(),
      options: { accounts: { work: { region: "eu" }, personal: { region: "us" } } },
      auth: (account, id) => [{ integrationID: id, method: { type: "key", label: `Key for ${account.alias}` } }] as never,
    })
    assert.deepEqual(result.problems, [])
    assert.deepEqual(result.accounts, [
      { alias: "work", name: "demo-work" },
      { alias: "personal", name: "demo-personal" },
    ])
    assert.deepEqual(updates.map((update) => update.id), ["demo-work", "demo-personal"])
    assert.deepEqual(updates.map((update) => update.name), ["Demo (work)", "Demo (personal)"])
    assert.deepEqual(updates[0]!.methods, [{ integrationID: "demo-work", method: { type: "key", label: "Key for work" } }])
  })

  test("the default alias has the plugin's own name, and no alias means exactly one integration", async () => {
    const { ctx, updates } = integrationContext()
    const result = await registerAccounts(ctx, { manifest: checkedManifest(), auth: (_account, id) => [{ integrationID: id, method: { type: "key" } }] as never })
    assert.equal(result.problems.length, 0)
    assert.deepEqual(updates.map((update) => update.id), ["demo"])
    assert.deepEqual(result.accounts, [{ alias: "default", name: "demo" }])
  })

  test("an mcp plugin registers one server per alias with its own config", async () => {
    const { ctx, servers } = mcpContext()
    const result = await registerAccounts(ctx, {
      manifest: checkedManifest((m) => (m.accounts.via = "mcp")),
      options: { accounts: { work: { region: "eu" }, personal: {} } },
      server: (account, name) => ({ type: "remote", url: `https://${name}.example/mcp`, oauth: account.alias }) as never,
    })
    assert.deepEqual(result.problems, [])
    assert.deepEqual(servers.map((server) => server.name), ["demo-work", "demo-personal"])
    assert.deepEqual(servers[1]!.config, { type: "remote", url: "https://demo-personal.example/mcp", oauth: "personal" })
  })

  test("a local plugin registers nothing", async () => {
    let called = 0
    const ctx = {
      integration: {
        async transform() {
          called++
          return {}
        },
      },
      mcp: {
        async transform() {
          called++
          return {}
        },
      },
    }
    const result = await registerAccounts(ctx, { manifest: checkedManifest((m) => (m.accounts.via = "local")) })
    assert.equal(result.problems.length, 0)
    assert.equal(called, 0)
    assert.equal(result.mechanism, "local")
  })

  test("records a failure and never throws, so a transform cannot take the plugin down", async () => {
    const { ctx } = integrationContext((id) => id === "demo-personal")
    const result = await registerAccounts(ctx, {
      manifest: checkedManifest(),
      options: { accounts: { work: {}, personal: {} } },
      auth: (_account, id) => [{ integrationID: id, method: { type: "key" } }] as never,
    })
    assert.deepEqual(result.problems, ["accounts.personal: the integration demo-personal could not be registered: the host refused it"])
  })

  test("an integration plugin with no auth methods is reported, not silently registered", async () => {
    const { ctx, updates } = integrationContext()
    const result = await registerAccounts(ctx, { manifest: checkedManifest() })
    assert.deepEqual(result.problems, ["accounts: the integration mechanism needs auth methods for each alias"])
    assert.equal(updates.length, 0)
  })

  test("an invalid options map is reported before any transform runs", async () => {
    const { ctx, updates } = integrationContext()
    const result = await registerAccounts(ctx, { manifest: checkedManifest(), options: { accounts: "work" } })
    assert.equal(updates.length, 0)
    assert.match(result.problems[0] ?? "", /options\.accounts/)
  })
})

describe("status per alias", () => {
  const accounts = [{ alias: "work" }, { alias: "personal" }]

  test("reports each alias independently, with its owner once probed", () => {
    const statuses = accountStatuses(accounts, {
      work: { state: "ready", owner: { id: "mailto:ana@example.com", label: "Ana" } },
      personal: { state: "needs_sign_in" },
    })
    assert.deepEqual(statuses, [
      { alias: "work", state: "ready", owner: { id: "mailto:ana@example.com", label: "Ana" } },
      { alias: "personal", state: "needs_sign_in" },
    ])
    assert.deepEqual(accountStatuses([]), [])
  })

  test("carries every credential an alias holds and the provider identity a host renames and shows", () => {
    const statuses = accountStatuses(accounts, {
      work: {
        state: "ready",
        owner: { id: "mailto:ana@example.com", label: "Ana" },
        integrationID: "demo-work",
        credentials: [
          { credentialID: "cred_01", active: true, email: "ana@example.com", workspace: "Harbour", user: "Ana Silva" },
          { credentialID: "cred_02", active: false, email: "ana.personal@example.com", user: "Ana Silva (personal)" },
        ],
      },
      personal: { state: "needs_sign_in", server: "demo-personal", credentials: [{ credentialID: "cred_03", active: true }] },
    })
    assert.deepEqual(statuses, [
      {
        alias: "work",
        state: "ready",
        integrationID: "demo-work",
        credentials: [
          { credentialID: "cred_01", active: true, email: "ana@example.com", workspace: "Harbour", user: "Ana Silva" },
          { credentialID: "cred_02", active: false, email: "ana.personal@example.com", user: "Ana Silva (personal)" },
        ],
        owner: { id: "mailto:ana@example.com", label: "Ana" },
      },
      { alias: "personal", state: "needs_sign_in", server: "demo-personal", credentials: [{ credentialID: "cred_03", active: true }] },
    ])
    assert.deepEqual(accountStatus("work", { state: "ready", credentials: [] }), { alias: "work", state: "ready" })
  })

  test("carries what an account cannot do yet, with its words redacted and cut to one line", () => {
    const status = accountStatus("work", {
      state: "ready",
      shortfalls: [
        { what: "Harbour: read the Research space", fix: "sign_in", signIn: { spaces: ["space-research"] } },
        { what: `Harbour: see https://api.example/x?token=secret ${"z".repeat(200)}`, fix: "settings" },
      ],
    })
    assert.equal(status.state, "ready")
    assert.deepEqual(status.shortfalls?.[0], { what: "Harbour: read the Research space", fix: "sign_in", signIn: { spaces: ["space-research"] } })
    assert.equal(status.shortfalls?.[1]?.fix, "settings")
    assert.equal(status.shortfalls?.[1]?.what.includes("secret"), false)
    assert.ok((status.shortfalls?.[1]?.what.length ?? 0) <= REASON_MAX)
    assert.deepEqual(accountStatus("work", { state: "ready", shortfalls: [] }), { alias: "work", state: "ready" })
  })

  test("an unchecked alias is needs_sign_in; an error carries one redacted line of at most 160 characters", () => {
    assert.deepEqual(accountStatus("work", undefined), { alias: "work", state: "needs_sign_in", reason: "Not signed in yet." })
    assert.deepEqual(accountStatus("work", { state: "ready", reason: "should not show" }), { alias: "work", state: "ready" })
    const redacted = accountStatus("work", {
      state: "error",
      reason: `GET https://api.example/x?token=secret&sig=abc failed\nAuthorization: Bearer sk_live_${"9".repeat(40)} ${"z".repeat(300)}`,
    })
    assert.equal(redacted.state, "error")
    assert.ok(redacted.reason !== undefined)
    assert.equal(redacted.reason.includes("\n"), false)
    assert.equal(redacted.reason.includes("secret"), false)
    assert.equal(redacted.reason.includes("sk_live"), false)
    assert.ok(redacted.reason.length <= 160, redacted.reason)
  })
})

describe("statusAnswer", () => {
  const value = checkedManifest()
  const base = { manifest: value, version: "1.2.3", hostVersion: "2.6.7" }

  test("assembles the identity, the host block and every alias, and the answer is what STATUS_SCHEMA describes", () => {
    const answer = statusAnswer({ ...base, accounts: accountStatuses([{ alias: "work" }], { work: { state: "ready", owner: { id: "mailto:ana@example.com", label: "Ana" } } }), unguardedAgents: { ok: true, agents: [] } })
    assert.deepEqual(answer, {
      name: "demo",
      version: "1.2.3",
      host: { version: "2.6.7", range: "2.6.7", tested: [], note: "OpenCode 2.6.7 is the supported target for demo, and has not been recorded as tested yet." },
      state: "ready",
      accounts: [{ alias: "work", state: "ready", owner: { id: "mailto:ana@example.com", label: "Ana" } }],
      unguardedAgents: [],
      nextStep: null,
    })
    const checked = validate(STATUS_SCHEMA, answer)
    assert.deepEqual(checked.ok, true, checked.ok ? "" : checked.problems.join("; "))
  })

  test("without a host, status carries no verified issuer, person, project or grant", () => {
    const owner = { id: "mailto:ana@example.com", label: "Ana", verified: true, issuer: "https://issuer.example", project: "prj_1", grant: "grant_1" } as never
    const answer = statusAnswer({ ...base, accounts: accountStatuses([{ alias: "work" }], { work: { state: "ready", owner } }), unguardedAgents: { ok: true, agents: [] } })
    const forbidden = new Set(["issuer", "principal", "person", "project", "projects", "project_id", "grant", "grants", "verified"])
    const walk = (value: unknown, path: string): void => {
      if (Array.isArray(value)) {
        value.forEach((item, index) => walk(item, `${path}[${index}]`))
        return
      }
      if (typeof value !== "object" || value === null) return
      for (const [key, held] of Object.entries(value as Record<string, unknown>)) {
        assert.equal(forbidden.has(key), false, `${path}.${key} must stay absent/unverified`)
        walk(held, `${path}.${key}`)
      }
    }
    walk(answer, "status")
    assert.deepEqual(answer.accounts[0]?.owner, { id: "mailto:ana@example.com", label: "Ana" })
  })

  test("the schema accepts every credential field and refuses a malformed one", () => {
    const identity = {
      alias: "work",
      state: "ready" as const,
      integrationID: "demo-work",
      server: "demo-work",
      credentials: [
        { credentialID: "cred_01", active: true, email: "ana@example.com", workspace: "Harbour", user: "Ana Silva" },
        { credentialID: "cred_02", active: false, email: "ana.personal@example.com" },
      ],
    }
    const answer = statusAnswer({ ...base, accounts: [identity], unguardedAgents: { ok: true, agents: [] } })
    const checked = validate(STATUS_SCHEMA, answer)
    assert.deepEqual(checked.ok, true, checked.ok ? "" : checked.problems.join("; "))
    for (const change of [
      { integrationID: "" },
      { server: "x".repeat(IDENTITY_MAX + 1) },
      { credentials: [] },
      { credentials: "cred_01" },
      { credentials: [{ credentialID: "cred_01" }] },
      { credentials: [{ credentialID: "", active: true }] },
      { credentials: [{ credentialID: "cred_01", active: "yes" }] },
      { credentials: [{ credentialID: "cred_01", active: true, email: false }] },
      { credentials: [{ credentialID: "cred_01", active: true, workspace: "" }] },
      { credentials: [{ credentialID: "cred_01", active: true, user: "x".repeat(IDENTITY_MAX + 1) }] },
      { credentials: [{ credentialID: "cred_01", active: true, extra: "x" }] },
    ]) {
      assert.equal(validate(STATUS_SCHEMA, { ...answer, accounts: [{ ...identity, ...change }] }).ok, false, JSON.stringify(change))
    }
  })

  test("the schema accepts a shortfall and refuses one outside the four fixes", () => {
    const identity = {
      alias: "work",
      state: "ready" as const,
      shortfalls: [{ what: "Harbour: change the notes", fix: "sign_in" as const, signIn: { access: "write" } }],
    }
    const answer = statusAnswer({ ...base, accounts: [identity], unguardedAgents: { ok: true, agents: [] } })
    const checked = validate(STATUS_SCHEMA, answer)
    assert.deepEqual(checked.ok, true, checked.ok ? "" : checked.problems.join("; "))
    for (const change of [
      { shortfalls: [] },
      { shortfalls: "sign_in" },
      { shortfalls: [{}] },
      { shortfalls: [{ what: "", fix: "sign_in" }] },
      { shortfalls: [{ what: "x".repeat(REASON_MAX + 1), fix: "sign_in" }] },
      { shortfalls: [{ what: "Harbour: change the notes", fix: "retry" }] },
      { shortfalls: [{ what: "Harbour: change the notes", fix: "sign_in", signIn: "write" }] },
      { shortfalls: [{ what: "Harbour: change the notes", fix: "sign_in", extra: true }] },
    ]) {
      assert.equal(validate(STATUS_SCHEMA, { ...answer, accounts: [{ ...identity, ...change }] }).ok, false, JSON.stringify(change))
    }
  })

  test("state is error over needs_sign_in over ready; a problem is the redacted next step", () => {
    const signedOut = statusAnswer({ ...base, accounts: accountStatuses([{ alias: "work" }], { work: { state: "needs_sign_in" } }), unguardedAgents: { ok: true, agents: ["build"] } })
    assert.equal(signedOut.state, "needs_sign_in")
    assert.equal(signedOut.nextStep, "Open /connect, choose Demo (work) and sign in, or run: opencode auth login demo-work")
    assert.deepEqual(signedOut.unguardedAgents, ["build"])

    const token = `sk_live_${"9".repeat(40)}`
    const failed = statusAnswer({ ...base, accounts: [], problems: [`accounts: the key ${token} was refused`], unguardedAgents: { ok: true, agents: [] } })
    assert.equal(failed.state, "error")
    assert.equal(failed.nextStep?.includes("sk_live"), false, "a problem is redacted before it reaches nextStep")
    assert.ok((failed.nextStep?.length ?? 0) <= 160)
    assert.deepEqual(failed.accounts, [], "a plugin with no accounts answers an empty list, never a default")

    const accountErr = statusAnswer({
      ...base,
      accounts: accountStatuses([{ alias: "work" }], { work: { state: "error", reason: `token ${token} expired` } }),
      unguardedAgents: { ok: true, agents: [] },
    })
    assert.equal(accountErr.state, "error")
    assert.equal(accountErr.nextStep?.includes("sk_live"), false)
    assert.ok(accountErr.nextStep !== null && accountErr.nextStep.length > 0)

    const accountErrNoReason = statusAnswer({
      ...base,
      accounts: accountStatuses([{ alias: "work" }], { work: { state: "error" } }),
      unguardedAgents: { ok: true, agents: [] },
    })
    assert.equal(accountErrNoReason.state, "error")
    assert.match(accountErrNoReason.nextStep ?? "", /work/)
  })

  test("needs_sign_in names the first waiting alias's way to sign in, or falls back to the general sentence", () => {
    const fallback = "Sign in to the account that needs it, then read status again."
    const ok = { ok: true, agents: [] } as const

    const integrationDefault = statusAnswer({ ...base, accounts: accountStatuses([{ alias: "default" }], { default: { state: "needs_sign_in" } }), unguardedAgents: ok })
    assert.equal(integrationDefault.nextStep, "Open /connect, choose Demo and sign in, or run: opencode auth login demo")

    const integrationSecond = statusAnswer({
      ...base,
      accounts: accountStatuses([{ alias: "work" }, { alias: "personal" }], { work: { state: "ready" }, personal: { state: "needs_sign_in" } }),
      unguardedAgents: ok,
    })
    assert.equal(integrationSecond.nextStep, "Open /connect, choose Demo (personal) and sign in, or run: opencode auth login demo-personal")

    const integrationFirstOfTwo = statusAnswer({
      ...base,
      accounts: accountStatuses([{ alias: "work" }, { alias: "personal" }], { work: { state: "needs_sign_in" }, personal: { state: "needs_sign_in" } }),
      unguardedAgents: ok,
    })
    assert.equal(integrationFirstOfTwo.nextStep, "Open /connect, choose Demo (work) and sign in, or run: opencode auth login demo-work")

    const mcpManifest = checkedManifest((m) => (m.accounts.via = "mcp"))
    const mcpDefault = statusAnswer({ ...base, manifest: mcpManifest, accounts: accountStatuses([{ alias: "default" }], { default: { state: "needs_sign_in" } }), unguardedAgents: ok })
    assert.equal(mcpDefault.nextStep, "Open /mcps, choose demo and sign in, or run: opencode mcp auth demo")

    const mcpNamed = statusAnswer({ ...base, manifest: mcpManifest, accounts: accountStatuses([{ alias: "work" }], { work: { state: "needs_sign_in" } }), unguardedAgents: ok })
    assert.equal(mcpNamed.nextStep, "Open /mcps, choose demo-work and sign in, or run: opencode mcp auth demo-work")

    const localManifest = checkedManifest((m) => (m.accounts.via = "local"))
    assert.equal(statusAnswer({ ...base, manifest: localManifest, accounts: accountStatuses([{ alias: "default" }], { default: { state: "needs_sign_in" } }), unguardedAgents: ok }).nextStep, fallback)

    const noAccountsManifest = checkedManifest((m) => delete m.accounts)
    assert.equal(statusAnswer({ ...base, manifest: noAccountsManifest, accounts: accountStatuses([{ alias: "work" }], { work: { state: "needs_sign_in" } }), unguardedAgents: ok }).nextStep, fallback)

    assert.equal(statusAnswer({ ...base, accounts: [{ alias: "Bad-Alias", state: "needs_sign_in" }], unguardedAgents: ok }).nextStep, fallback)

    const longest = "a".repeat(32)
    const mcpLong = statusAnswer({ ...base, manifest: mcpManifest, accounts: accountStatuses([{ alias: longest }], { [longest]: { state: "needs_sign_in" } }), unguardedAgents: ok })
    assert.equal(mcpLong.nextStep, `Open /mcps, choose demo-${longest} and sign in, or run: opencode mcp auth demo-${longest}`)
    assert.ok((mcpLong.nextStep?.length ?? 0) <= REASON_MAX)
    assert.equal(validate(STATUS_SCHEMA, mcpLong).ok, true)

    const tenCharMcp = checkedManifest((m) => {
      m.plugin.name = "abcdefghij"
      m.accounts.via = "mcp"
      m.sources[0].id = "abcdefghij.messages"
      m.sources[1].id = "abcdefghij.channels"
      m.actions[0].id = "abcdefghij.messages.send"
    })
    const tenCharAnswer = statusAnswer({ ...base, manifest: tenCharMcp, accounts: accountStatuses([{ alias: longest }], { [longest]: { state: "needs_sign_in" } }), unguardedAgents: ok })
    assert.equal(tenCharAnswer.nextStep, `Open /mcps, choose abcdefghij-${longest} and sign in, or run: opencode mcp auth abcdefghij-${longest}`)
    assert.ok((tenCharAnswer.nextStep?.length ?? 0) <= REASON_MAX)
    assert.equal(validate(STATUS_SCHEMA, tenCharAnswer).ok, true)

    const maxName = "a".repeat(31)
    const maxNameMcp = checkedManifest((m) => {
      m.plugin.name = maxName
      m.accounts.via = "mcp"
      m.sources[0].id = `${maxName}.messages`
      m.sources[1].id = `${maxName}.channels`
      m.actions[0].id = `${maxName}.messages.send`
    })
    const tooLong = statusAnswer({ ...base, manifest: maxNameMcp, accounts: accountStatuses([{ alias: longest }], { [longest]: { state: "needs_sign_in" } }), unguardedAgents: ok })
    assert.equal(tooLong.nextStep, fallback)
    assert.ok((tooLong.nextStep?.length ?? 0) <= REASON_MAX)
    assert.equal(validate(STATUS_SCHEMA, tooLong).ok, true)
  })

  test("an agent list the host could not read makes the state error, with an empty list and the reason as a problem", () => {
    const answer = statusAnswer({ ...base, accounts: [], unguardedAgents: { ok: false, error: "the agent list is unavailable" } })
    assert.equal(answer.state, "error")
    assert.deepEqual(answer.unguardedAgents, [], "an unread list is unknown, never zero")
    assert.equal(answer.nextStep, "the agent list is unavailable")
    const checked = validate(STATUS_SCHEMA, answer)
    assert.deepEqual(checked.ok, true, checked.ok ? "" : checked.problems.join("; "))
  })
})

describe("redactReason", () => {
  test("drops query values, credentials and token-shaped words", () => {
    assert.equal(redactReason("see https://x.example/a?token=abc&keep=1"), "see https://x.example/a?token=…&keep=…")
    assert.equal(redactReason("Authorization: Bearer abc.def.ghi"), "Authorization: Bearer …")
    assert.equal(redactReason(`token ${"A".repeat(64)} refused`), "token … refused")
    assert.equal(redactReason("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature"), "…")
    assert.equal(redactReason(""), "No reason was given.")
    assert.equal(redactReason(undefined), "No reason was given.")
    assert.equal(redactReason("a\nb\tc"), "a b c")
  })

  test("cuts a long line to 160 characters without splitting a surrogate pair", () => {
    const cut = redactReason("é".repeat(400))
    assert.equal(cut.length, 160)
    assert.ok(cut.endsWith("…"))
    const pairs = redactReason("😀".repeat(200))
    assert.ok(pairs.length <= 160)
    assert.equal(pairs.endsWith("😀…"), true)
  })
})

describe("two accounts, end to end", () => {
  test("independent status, resolution, names, and cursors that do not cross over", () => {
    const plan = accountsOf(checkedManifest(), { accounts: { work: { region: "eu" }, personal: { region: "us" } } })
    assert.equal(plan.ok, true)
    if (!plan.ok) return
    const aliases = plan.value.accounts.map((account) => account.alias)
    assert.deepEqual(aliases, ["work", "personal"])
    assert.deepEqual(aliases.map((alias) => accountName("demo", alias)), ["demo-work", "demo-personal"])
    assert.deepEqual(
      accountStatuses(plan.value.accounts, {
        work: { state: "ready", owner: { id: "mailto:ana@example.com", label: "Ana" } },
        personal: { state: "error", reason: "the provider refused the refresh token" },
      }).map((status) => [status.alias, status.state]),
      [
        ["work", "ready"],
        ["personal", "error"],
      ],
    )
    const work = encodeBoundCursor({ plugin: "demo", source: "messages", account: "work" }, { since: 1 })
    const personal = encodeBoundCursor({ plugin: "demo", source: "messages", account: "personal" }, { since: 2 })
    assert.deepEqual(decodeBoundCursor({ plugin: "demo", source: "messages", account: "work" }, work), { ok: true, state: { since: 1 } })
    assert.deepEqual(decodeBoundCursor({ plugin: "demo", source: "messages", account: "personal" }, personal), { ok: true, state: { since: 2 } })
    assert.deepEqual(decodeBoundCursor({ plugin: "demo", source: "messages", account: "personal" }, work), { ok: false, reason: "foreign" })
    assert.deepEqual(decodeBoundCursor({ plugin: "demo", source: "messages", account: "work" }, personal), { ok: false, reason: "foreign" })
  })
})

describe("resolveActiveConnectionId", () => {
  test("reads mcp.list() integrationID then integration.connection.active(id)", async () => {
    const host = {
      mcp: {
        list: async () => ({
          data: [
            { name: "fixture", integrationID: "int-default" },
            { name: "fixture-work", integrationID: "int-work" },
            { name: "fixture-bad", integrationID: "int-bad" },
          ],
        }),
      },
      integration: {
        connection: {
          active: async (id: string) => {
            if (id === "int-default") return { id: "cred_default" }
            if (id === "int-work") return { id: "cred_work" }
            return { id: "bad\u0000id" }
          },
        },
      },
    }
    assert.equal(await resolveActiveConnectionId(host, "fixture", "default"), "cred_default")
    assert.equal(await resolveActiveConnectionId(host, "fixture", "work"), "cred_work")
    assert.equal(await resolveActiveConnectionId(host, "fixture", "bad"), undefined)
    assert.equal(await resolveActiveConnectionId(host, "fixture", "missing"), undefined)
  })

  test("returns undefined on invalid inputs, missing host methods, long IDs, or thrown errors", async () => {
    assert.equal(await resolveActiveConnectionId({}, "fixture", "default"), undefined)
    assert.equal(await resolveActiveConnectionId({ mcp: { list: async () => { throw new Error("boom") } }, integration: { connection: { active: async () => ({ id: "c1" }) } } }, "fixture", "default"), "c1")
    assert.equal(await resolveActiveConnectionId({ mcp: { list: async () => { throw new Error("boom") } }, integration: { connection: { active: async () => { throw new Error("boom") } } } }, "fixture", "default"), undefined)
    assert.equal(await resolveActiveConnectionId({ mcp: { list: async () => ({ data: [{ name: "fixture", integrationID: "int_1" }] }) }, integration: { connection: { active: async () => ({ id: "x".repeat(513) }) } } }, "fixture", "default"), undefined)
    assert.equal(await resolveActiveConnectionId({ mcp: { list: async () => ({ data: [{ name: "fixture", integrationID: "int_1" }] }) }, integration: { connection: { active: async () => ({ id: "c1" }) } } }, "fix\u0000ture", "default"), undefined)
  })

  test("accepts array mcp.list(), string connection.active(), manifestAuthId fallback, and timeout", async () => {
    const arrayHost = {
      mcp: { list: async () => [{ name: "fixture-work", integrationID: "int-work" }] },
      integration: { connection: { active: async (id: string) => (id === "int-work" ? "conn_work" : undefined) } },
    }
    assert.equal(await resolveActiveConnectionId(arrayHost, "fixture", "work", { aliases: ["default", "work"] }), "conn_work")
    const fallbackHost = {
      mcp: { list: async () => [] },
      integration: { connection: { active: async (id: string) => (id === "auth-fixture" ? { id: "conn_fb" } : undefined) } },
    }
    assert.equal(await resolveActiveConnectionId(fallbackHost, "fixture", "default", { manifestAuthId: "auth-fixture" }), "conn_fb")
    assert.equal(await resolveActiveConnectionId(fallbackHost, "fixture", "work", { manifestAuthId: "auth-fixture" }), undefined)
    // Non-default alias must never fall back to the default plugin's integrationID.
    const isolatedHost = {
      mcp: { list: async () => [{ name: "fixture", integrationID: "int-default" }] },
      integration: { connection: { active: async (id: string) => (id === "fixture" || id === "int-default" ? "conn_default" : undefined) } },
    }
    assert.equal(await resolveActiveConnectionId(isolatedHost, "fixture", "work", { aliases: ["default", "work"] }), undefined)
    const slowHost = {
      mcp: { list: async () => new Promise(() => {}) },
      integration: { connection: { active: async () => new Promise(() => {}) } },
    }
    assert.equal(await resolveActiveConnectionId(slowHost, "fixture", "default", { timeoutMs: 20 }), undefined)

    // Invalid alias strings return undefined instead of throwing via accountName().
    for (const badAlias of ["ana@example.com", "WORK", "bad_alias", "../x"]) {
      assert.equal(await resolveActiveConnectionId(fallbackHost, "fixture", badAlias), undefined)
    }

    // Explicit non-empty options.aliases excludes default from falling back to manifestAuthId/pluginName.
    assert.equal(
      await resolveActiveConnectionId(fallbackHost, "fixture", "default", { aliases: ["work"], manifestAuthId: "auth-fixture" }),
      undefined,
    )

    // Inherited prototype fields on host payloads are ignored.
    const protoList = Object.create({ data: [{ name: "fixture", integrationID: "int-default" }] })
    const protoActive = Object.create({ id: "conn_proto" })
    const protoHost = {
      mcp: { list: async () => protoList },
      integration: { connection: { active: async () => protoActive } },
    }
    assert.equal(await resolveActiveConnectionId(protoHost, "fixture", "default"), undefined)

    // Shared timeout budget bounds total wall time across list() + fallback active() probes.
    let activeCalls = 0
    const budgetHost = {
      mcp: { list: async () => new Promise<unknown>((resolve) => setTimeout(() => resolve([]), 35)) },
      integration: {
        connection: {
          active: async () => {
            activeCalls += 1
            return new Promise<unknown>(() => {})
          },
        },
      },
    }
    assert.equal(
      await resolveActiveConnectionId(budgetHost, "fixture", "default", { manifestAuthId: "auth-fixture", timeoutMs: 20 }),
      undefined,
    )
    assert.equal(activeCalls, 0)

    // Non-string alias entries are skipped without throwing; explicit empty aliases returns undefined; huge timeout clamps cleanly.
    assert.equal(
      await resolveActiveConnectionId(fallbackHost, "fixture", "default", { aliases: [null as unknown as string, "default"], manifestAuthId: "auth-fixture" }),
      "conn_fb",
    )
    assert.equal(
      await resolveActiveConnectionId(fallbackHost, "fixture", "default", { aliases: [null as unknown as string], manifestAuthId: "auth-fixture" }),
      undefined,
    )
    assert.equal(
      await resolveActiveConnectionId(fallbackHost, "fixture", "default", { aliases: [], manifestAuthId: "auth-fixture" }),
      undefined,
    )
    assert.equal(
      await resolveActiveConnectionId(fallbackHost, "fixture", "default", { manifestAuthId: "auth-fixture", timeoutMs: 1e20 }),
      "conn_fb",
    )
    assert.equal(await resolveActiveConnectionId(fallbackHost, "fixture\n", "default", { manifestAuthId: "auth-fixture" }), undefined)
    assert.equal(await resolveActiveConnectionId(fallbackHost, "fixture", "default\n", { manifestAuthId: "auth-fixture" }), undefined)
    assert.equal(
      await resolveActiveConnectionId(fallbackHost, "fixture", "default", { aliases: "default" as unknown as readonly string[], manifestAuthId: "auth-fixture" }),
      undefined,
    )
  })

  test("an early timeout guard stops list and active work without spending leftover budget, while genuine fallbacks remain", async () => {
    const realSetTimeout = globalThis.setTimeout
    const realClearTimeout = globalThis.clearTimeout
    const realNow = Date.now
    let now = 1_000
    let nextId = 1
    const timers = new Map<number, { readonly cb: () => void; readonly delay: number }>()
    const microtasks = async (): Promise<void> => {
      for (let index = 0; index < 20; index += 1) await Promise.resolve()
    }
    try {
      Date.now = () => now
      globalThis.setTimeout = ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
        const id = nextId
        nextId += 1
        timers.set(id, { cb: () => callback(...args), delay: typeof delay === "number" ? delay : 0 })
        return id as unknown as ReturnType<typeof setTimeout>
      }) as typeof setTimeout
      globalThis.clearTimeout = ((handle: unknown) => {
        timers.delete(handle as number)
      }) as typeof clearTimeout

      let earlyActiveCalls = 0
      const earlyList = resolveActiveConnectionId(
        {
          mcp: { list: () => new Promise<unknown>(() => {}) },
          integration: { connection: { active: async () => { earlyActiveCalls += 1; return { id: "late" } } } },
        },
        "fixture",
        "default",
        { manifestAuthId: "auth-fixture", timeoutMs: 100 },
      )
      await microtasks()
      const listTimer = [...timers.values()][0]
      assert.ok(listTimer)
      assert.equal(listTimer?.delay, 100, "list receives the whole timeout budget")
      now += 30
      listTimer?.cb()
      assert.equal(await earlyList, undefined)
      assert.equal(earlyActiveCalls, 0, "a fired list guard stops before fallback active")

      timers.clear()
      let sharedActiveCalls = 0
      const activeIds: string[] = []
      let resolveList!: (value: unknown) => void
      const shared = resolveActiveConnectionId(
        {
          mcp: { list: () => new Promise<unknown>((resolve) => { resolveList = resolve }) },
          integration: {
            connection: {
              active: async (id: string) => {
                sharedActiveCalls += 1
                activeIds.push(id)
                return new Promise<unknown>(() => {})
              },
            },
          },
        },
        "fixture",
        "default",
        { manifestAuthId: "auth-fixture", timeoutMs: 100 },
      )
      await microtasks()
      const listGuard = [...timers.values()][0]
      assert.ok(listGuard)
      assert.equal(listGuard?.delay, 100)
      now += 40
      resolveList([])
      await microtasks()
      assert.equal(sharedActiveCalls, 1)
      const activeGuard = [...timers.values()][0]
      assert.ok(activeGuard)
      assert.equal(activeGuard?.delay, 60, "active receives only the remaining shared budget")
      now += 10
      activeGuard?.cb()
      assert.equal(await shared, undefined)
      assert.equal(sharedActiveCalls, 1, "a fired active guard stops before another integration candidate")
      assert.equal(activeIds.length, 1)
    } finally {
      Date.now = realNow
      globalThis.setTimeout = realSetTimeout
      globalThis.clearTimeout = realClearTimeout
    }

    const emptyFallback = {
      mcp: { list: async () => [] },
      integration: { connection: { active: async (id: string) => (id === "auth-fixture" ? { id: "conn_fb" } : undefined) } },
    }
    assert.equal(await resolveActiveConnectionId(emptyFallback, "fixture", "default", { manifestAuthId: "auth-fixture", timeoutMs: 100 }), "conn_fb")
    const thrownList = {
      mcp: { list: async () => { throw new Error("boom") } },
      integration: { connection: { active: async () => ({ id: "conn_throw_list" }) } },
    }
    assert.equal(await resolveActiveConnectionId(thrownList, "fixture", "default", { manifestAuthId: "auth-fixture", timeoutMs: 100 }), "conn_throw_list")
    const thrownActive = {
      mcp: { list: async () => [] },
      integration: {
        connection: {
          active: async (id: string) => {
            if (id === "fixture") throw new Error("boom")
            return id === "auth-fixture" ? { id: "conn_throw_active" } : undefined
          },
        },
      },
    }
    assert.equal(await resolveActiveConnectionId(thrownActive, "fixture", "default", { manifestAuthId: "auth-fixture", timeoutMs: 100 }), "conn_throw_active")
  })
})
