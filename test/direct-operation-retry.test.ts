import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"
import { digestInput, type GrantClaims } from "../src/grant.ts"
import { canonicalJson, checkManifest, manifestHash, type Manifest } from "../src/manifest.ts"
import { digestValue, openExecutionJournal, type ExecutionBinding } from "../src/execution.ts"
import { DECLINED_NEXT_STEP, methodEntries, type HandlerTable, type MethodHandler } from "../src/register.ts"
import { makeHarness } from "./support/register-context.ts"
import { RpcDeclaredFailure } from "./support/rpc-host.ts"
import { manifest } from "./support/manifest.ts"

const value = (change: (m: any) => void): Manifest => {
  const checked = checkManifest(manifest(change))
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
}

const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const
const OBJECT = { type: "object", additionalProperties: true } as const
const OK = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false } as const
const SENT = { type: "object", properties: { sent: { type: "boolean" } }, required: ["sent"], additionalProperties: false } as const
const DIRECT_INPUT = {
  type: "object",
  properties: {
    operation_id: { title: "Operation id", type: "string", minLength: 1, maxLength: 200 },
    observation_id: { title: "Observation id", type: "string", minLength: 1, maxLength: 200 },
    target: { title: "Target", type: "string", minLength: 1, maxLength: 100 },
    text: { title: "Text", type: "string", maxLength: 200 },
  },
  required: ["target"],
  additionalProperties: false,
} as const

const directManifest = (change: (m: any) => void = () => {}) =>
  value((m) => {
    m.methods.direct_write = {
      class: "write",
      accounts: "none",
      operationIdField: "operation_id",
      input: DIRECT_INPUT,
    }
    change(m)
  })

const handler = (over: Partial<MethodHandler> = {}): MethodHandler => ({
  description: "A method.",
  input: EMPTY,
  output: OBJECT,
  run: async () => ({}),
  ...over,
})

function baseHandlers(direct: Partial<MethodHandler> = {}): HandlerTable {
  return {
    status: handler({ description: "Read the plugin's status.", output: OK, run: async () => ({ ok: true }) }),
    probe: handler({ description: "Read the owner.", run: async () => ({ owner: "owner" }) }),
    events_list: handler({ description: "List events." }),
    events_detail: handler({ description: "Read detail." }),
    list_channels: handler({ description: "List channels." }),
    plan_send: handler({ description: "Dry-run a send.", run: async () => ({ method: "send_message" }) }),
    send_message: handler({ description: "Send a message.", output: SENT, run: async () => ({ sent: true }) }),
    direct_write: handler({
      description: "Direct write.",
      input: DIRECT_INPUT,
      output: OBJECT,
      run: async () => ({ ok: true }),
      ...direct,
    }),
  }
}

const context = (over: Record<string, unknown> = {}) => ({
  sessionID: "s1",
  agent: "build",
  messageID: "msg_1",
  id: "call_1",
  signal: new AbortController().signal,
  progress: async () => {},
  ...over,
})

const localBinding = (over: Partial<ExecutionBinding> = {}): ExecutionBinding => ({
  authoritySource: "plugin-local",
  package: "demo",
  plugin: "demo",
  manifest: `sha256:${"2".repeat(64)}`,
  previewMethod: "direct_write",
  commitMethod: "direct_write",
  capability: "demo.direct_write",
  consumer: "build",
  account: "default",
  principal: null,
  effects: ["irreversible"],
  ...over,
})

const withTempJournal = async (run: (path: string, directory: string) => Promise<void> | void): Promise<void> => {
  const directory = await mkdtemp(join(tmpdir(), "plugin-contract-direct-retry-"))
  try {
    await run(join(directory, "execution.sqlite"), directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

const journalFilesContain = (path: string, needle: string): boolean =>
  [path, `${path}-wal`, `${path}-shm`].some((file) => existsSync(file) && readFileSync(file).toString("latin1").includes(needle))

describe("direct write operation identity opt-in", () => {
  test("the manifest accepts operationIdField only on a direct write with a bounded non-empty string input property", () => {
    assert.equal(checkManifest(directManifest()).ok, true)
    const bad = (change: (m: any) => void, needle: string): void => {
      const checked = checkManifest(manifest(change))
      assert.equal(checked.ok, false, needle)
      assert.match(checked.ok ? "" : checked.problems.join("\n"), new RegExp(needle))
    }
    bad((m) => {
      m.methods.read_direct = { class: "read", accounts: "none", operationIdField: "operation_id", input: DIRECT_INPUT }
    }, "only a write method")
    bad((m) => {
      m.methods.plan_send = { class: "read", accounts: "none", plans: true, operationIdField: "operation_id", input: DIRECT_INPUT }
    }, "direct write without plans or commits")
    bad((m) => {
      m.methods.send_message = { class: "send", commits: "plan_send", accounts: "none", operationIdField: "operation_id", input: DIRECT_INPUT }
    }, "only a write method|direct write")
    const OP = { type: "string", minLength: 1, maxLength: 20 }
    const fieldCases: readonly [string, Record<string, unknown>, string][] = [
      ["missing field", { type: "object", properties: { target: { type: "string" } } }, "declare the property"],
      ["wrong type", { type: "object", properties: { operation_id: { type: "number" } } }, 'type "string"'],
      ["unbounded min", { type: "object", properties: { operation_id: { type: "string", maxLength: 20 } } }, "minLength"],
      ["unbounded max", { type: "object", properties: { operation_id: { type: "string", minLength: 1 } } }, "maxLength"],
      ["over 320", { type: "object", properties: { operation_id: { type: "string", minLength: 1, maxLength: 321 } } }, "maxLength"],
      ["writeOnly", { type: "object", properties: { operation_id: { ...OP, writeOnly: true } } }, "writeOnly"],
      ["allOf writeOnly", { type: "object", properties: { operation_id: { ...OP, allOf: [{ writeOnly: true }] } } }, "writeOnly"],
      ["root writeOnly", { type: "object", writeOnly: true, properties: { operation_id: OP } }, "writeOnly"],
      ["root allOf writeOnly", { type: "object", allOf: [{ writeOnly: true }], properties: { operation_id: OP } }, "writeOnly"],
      ["anyOf private variant", { type: "object", properties: { operation_id: { anyOf: [OP, { ...OP, writeOnly: true }] } } }, "writeOnly"],
      ["oneOf private variant", { type: "object", properties: { operation_id: { oneOf: [OP, { ...OP, writeOnly: true }] } } }, "writeOnly"],
      [
        "referenced private property",
        { $defs: { Op: { ...OP, writeOnly: true } }, type: "object", properties: { operation_id: { $ref: "#/$defs/Op" } } },
        "writeOnly",
      ],
      [
        "referenced private root",
        { $defs: { Root: { type: "object", writeOnly: true, properties: { operation_id: OP } } }, $ref: "#/$defs/Root" },
        "writeOnly",
      ],
      ["required root", { type: "object", properties: { operation_id: OP }, required: ["operation_id"] }, "must be optional"],
      ["required allOf wrapper", { type: "object", properties: { operation_id: OP }, allOf: [{ required: ["operation_id"] }] }, "must be optional"],
      ["required anyOf wrapper", { type: "object", properties: { operation_id: OP }, anyOf: [{ required: ["operation_id"] }] }, "must be optional"],
      [
        "required referenced wrapper",
        { $defs: { Required: { required: ["operation_id"] } }, type: "object", allOf: [{ $ref: "#/$defs/Required" }], properties: { operation_id: OP } },
        "must be optional",
      ],
      [
        "matching patternProperties private",
        { type: "object", properties: { operation_id: OP }, patternProperties: { "^operation_": { type: "string", writeOnly: true } } },
        "writeOnly",
      ],
      [
        "matching patternProperties bounded",
        { type: "object", properties: { operation_id: OP }, patternProperties: { "^operation_": OP } },
        "patternProperties",
      ],
      [
        "allOf additionalProperties private",
        { type: "object", properties: { operation_id: OP }, allOf: [{ additionalProperties: { writeOnly: true } }] },
        "writeOnly",
      ],
      [
        "allOf additionalProperties bounded",
        { type: "object", properties: { operation_id: OP }, allOf: [{ additionalProperties: { type: "string" } }] },
        "additionalProperties",
      ],
      ["private property", { type: "object", properties: { operation_id: { ...OP, private: true } } }, "private"],
      ["private property allOf", { type: "object", properties: { operation_id: { ...OP, allOf: [{ private: true }] } } }, "private"],
      ["private property ref", { $defs: { Op: { ...OP, private: true } }, type: "object", properties: { operation_id: { $ref: "#/$defs/Op" } } }, "private"],
      ["alternative bounded and unbounded", { type: "object", properties: { operation_id: { anyOf: [OP, { type: "string" }] } } }, "combinators|anyOf"],
      ["closed minProperties forces key", { type: "object", properties: { operation_id: OP, target: { type: "string" } }, required: ["target"], minProperties: 2, additionalProperties: false }, "minProperties"],
    ]
    for (const [, input, needle] of fieldCases) {
      bad((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input }
      }, needle)
    }
    const referenced = manifest((m) => {
      m.methods.direct_write = {
        class: "write",
        accounts: "none",
        operationIdField: "operation_id",
        input: { $defs: { Op: OP }, type: "object", properties: { operation_id: { $ref: "#/$defs/Op" } } },
      }
    })
    assert.equal(checkManifest(referenced).ok, true, "a referenced bounded optional schema is accepted")
    bad((m) => {
      m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "account", input: { type: "object", properties: { account: { type: "string", minLength: 1, maxLength: 20 } } } }
    }, "must not name the register's account selector")
    bad((m) => {
      m.methods["mcp:write_tool"] = { class: "write", operationIdField: "operation_id", input: DIRECT_INPUT }
    }, "pass-through MCP declaration cannot declare operationIdField")
  })

  test("register refuses a handler input schema that does not declare an optional bounded non-private operation id field", () => {
    const own = directManifest()
    const OP = { type: "string", minLength: 1, maxLength: 20 }
    for (const [input, needle] of [
      [{ type: "object", properties: { target: { type: "string" } } }, /declare the property/],
      [{ type: "object", properties: { operation_id: { type: "string", minLength: 1 } } }, /maxLength/],
      [{ type: "object", properties: { operation_id: { ...OP, writeOnly: true } } }, /writeOnly/],
      [{ type: "object", properties: { operation_id: { ...OP, allOf: [{ writeOnly: true }] } } }, /writeOnly/],
      [{ type: "object", writeOnly: true, properties: { operation_id: OP } }, /writeOnly/],
      [{ $defs: { Op: { ...OP, writeOnly: true } }, type: "object", properties: { operation_id: { $ref: "#/$defs/Op" } } }, /writeOnly/],
      [{ type: "object", properties: { operation_id: OP }, required: ["operation_id"] }, /must be optional/],
      [{ type: "object", properties: { operation_id: OP }, allOf: [{ required: ["operation_id"] }] }, /must be optional/],
      [{ $defs: { Req: { required: ["operation_id"] } }, type: "object", allOf: [{ $ref: "#/$defs/Req" }], properties: { operation_id: OP } }, /must be optional/],
      [{ type: "object", properties: { operation_id: OP }, patternProperties: { "^operation_": { writeOnly: true } } }, /writeOnly/],
      [{ type: "object", properties: { operation_id: { ...OP, private: true } } }, /private/],
      [{ type: "object", properties: { operation_id: { ...OP, allOf: [{ private: true }] } } }, /private/],
      [{ type: "object", properties: { operation_id: OP }, allOf: [{ additionalProperties: { writeOnly: true } }] }, /writeOnly/],
      [{ type: "object", properties: { operation_id: { anyOf: [OP, { type: "string" }] } } }, /plain bounded string|combinators/],
      [{ type: "object", properties: { operation_id: OP, target: { type: "string" } }, required: ["target"], minProperties: 2, additionalProperties: false }, /minProperties/],
    ] as const) {
      assert.throws(
        () => methodEntries(own, baseHandlers({ input: input as Record<string, unknown> })),
        (error: unknown) => error instanceof Error && error.message.startsWith("OPTIONS_INVALID:") && needle.test(error.message),
      )
    }
  })

  test("grantless journal retries replay, refuse changed input/context/authority and keep keyless and distinct operations separate", async () => {
    await withTempJournal(async (path) => {
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      try {
        const binding = localBinding({ operationId: "op-local-1" })
        const input = { operation_id: "op-local-1", target: "button" }
        const bindingContext = { display: "display-secret-value", screenId: "screen-left", controlMode: "wait" }
        const first = journal.beginDirect({ ...binding, input, bindingContext })
        assert.ok(first.ok && first.kind === "executing")
        if (!first.ok || first.kind !== "executing") return
        const planId = first.claim.planId
        assert.match(planId, /^direct:[A-Za-z0-9_-]{43}$/)
        assert.equal(journal.beginDispatch(first.claim).ok, true)
        assert.equal(journal.complete(first.claim, { done: 1 }).ok, true)

        const replay = journal.beginDirect({ ...binding, input, bindingContext })
        assert.ok(replay.ok && replay.kind === "replayed")
        if (replay.ok && replay.kind === "replayed") {
          assert.equal(replay.planId, planId)
          assert.deepEqual(replay.result, { done: 1 })
        }
        const changedInput = journal.beginDirect({ ...binding, input: { ...input, target: "other" }, bindingContext })
        assert.equal(changedInput.ok, false)
        if (!changedInput.ok) assert.equal(changedInput.code, "PLAN_INVALID")
        const changedObservation = journal.beginDirect({ ...binding, input: { ...input, observation_id: "obs-2" }, bindingContext })
        assert.equal(changedObservation.ok, false)
        if (!changedObservation.ok) assert.equal(changedObservation.code, "PLAN_INVALID")
        const changedContext = journal.beginDirect({ ...binding, input, bindingContext: { ...bindingContext, controlMode: "hold" } })
        assert.equal(changedContext.ok, false)
        if (!changedContext.ok) assert.equal(changedContext.code, "PLAN_INVALID")
        const changedTargets = journal.beginDirect({ ...binding, targets: { screen: "other" }, input, bindingContext })
        assert.equal(changedTargets.ok, false)
        if (!changedTargets.ok) assert.equal(changedTargets.code, "PLAN_INVALID")
        const changedAuthority = journal.beginDirect({ ...binding, authority: { policy: "new" }, input, bindingContext })
        assert.equal(changedAuthority.ok, false)
        if (!changedAuthority.ok) assert.equal(changedAuthority.code, "PLAN_INVALID")
        for (const changed of [
          localBinding({ operationId: "op-local-1", consumer: "other" }),
          localBinding({ operationId: "op-local-1", account: "other" }),
          localBinding({ operationId: "op-local-1", principal: { actor: { kind: "person", id: "other" } } }),
        ]) {
          const refused = journal.beginDirect({ ...changed, input, bindingContext })
          assert.equal(refused.ok, false)
          if (!refused.ok) assert.equal(refused.code, "PERMISSION_DENIED")
        }

        const second = journal.beginDirect({ ...localBinding({ operationId: "op-local-2" }), input, bindingContext })
        assert.ok(second.ok && second.kind === "executing")
        if (second.ok && second.kind === "executing") assert.notEqual(second.claim.planId, planId)

        const keyless1 = journal.beginDirect({ ...localBinding(), input })
        const keyless2 = journal.beginDirect({ ...localBinding(), input })
        assert.ok(keyless1.ok && keyless1.kind === "executing" && keyless2.ok && keyless2.kind === "executing")
        if (keyless1.ok && keyless1.kind === "executing" && keyless2.ok && keyless2.kind === "executing") {
          assert.notEqual(keyless1.claim.planId, keyless2.claim.planId)
          assert.match(keyless1.claim.planId, /^direct:/)
        }

        const db = new DatabaseSync(path)
        try {
          const rows = db.prepare("SELECT operation_id, context_digest, input_digest, intent_json, state FROM executions ORDER BY created_at").all() as Record<string, unknown>[]
          const stored = rows.find((row) => row["operation_id"] === "op-local-1")
          assert.ok(stored)
          assert.ok(typeof stored["context_digest"] === "string" && stored["context_digest"].startsWith("sha256:"))
          assert.equal(JSON.stringify(rows).includes("display-secret-value"), false, "the raw binding context is never stored")
          assert.equal(rows.filter((row) => row["operation_id"] === null).length, 2, "keyless calls record a null operation id")
        } finally {
          db.close()
        }
      } finally {
        journal.close()
      }
    })
  })

  test("a writeOnly input is never persisted, replays within the process and refuses conservatively after reopen", async () => {
    await withTempJournal(async (path) => {
      const schema = { type: "object", properties: { operation_id: { type: "string", minLength: 1, maxLength: 200 }, secret: { type: "string", writeOnly: true } } }
      const binding = localBinding({ operationId: "op-secret" })
      const input = { operation_id: "op-secret", secret: "synthetic-secret-value-4711" }
      const bindingContext = { display: "raw-display-name", observation: "raw-observation" }
      const first = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      try {
        const begun = first.beginDirect({ ...binding, input, inputSchema: schema, bindingContext })
        assert.ok(begun.ok && begun.kind === "executing")
        if (!begun.ok || begun.kind !== "executing") return
        assert.equal(first.beginDispatch(begun.claim).ok, true)
        assert.equal(first.complete(begun.claim, { ok: true }).ok, true)
        const db = new DatabaseSync(path)
        try {
          const rows = JSON.stringify([db.prepare("SELECT * FROM executions").all(), db.prepare("SELECT * FROM grant_uses").all()])
          assert.equal(rows.includes("synthetic-secret-value-4711"), false)
          assert.equal(rows.includes("raw-display-name"), false)
        } finally {
          db.close()
        }
        const replay = first.beginDirect({ ...binding, input, inputSchema: schema, bindingContext })
        assert.ok(replay.ok && replay.kind === "replayed")
        const changedInput = first.beginDirect({ ...binding, input: { ...input, secret: "synthetic-secret-other" }, inputSchema: schema, bindingContext })
        assert.equal(changedInput.ok, false)
        if (!changedInput.ok) assert.equal(changedInput.code, "PLAN_INVALID")
      } finally {
        first.close()
      }
      const second = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      try {
        const again = second.beginDirect({ ...binding, input, inputSchema: schema, bindingContext })
        assert.equal(again.ok, false)
        if (!again.ok) assert.equal(again.code, "PLAN_USED")
        const db = new DatabaseSync(path, { readOnly: true })
        try {
          const count = (db.prepare("SELECT COUNT(*) AS count FROM executions").get() as { readonly count: number }).count
          assert.equal(count, 1, "the reopened attempt did not insert a second operation")
        } finally {
          db.close()
        }
      } finally {
        second.close()
      }
    })
  })

  test("an unresolved grantless operation stays blocked across recovery", async () => {
    await withTempJournal(async (path) => {
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      try {
        const binding = localBinding({ operationId: "op-uncertain" })
        const input = { operation_id: "op-uncertain", target: "button" }
        const begun = journal.beginDirect({ ...binding, input })
        assert.ok(begun.ok && begun.kind === "executing")
        if (!begun.ok || begun.kind !== "executing") return
        const planId = begun.claim.planId
        assert.equal(journal.beginDispatch(begun.claim).ok, true)
        const db = new DatabaseSync(path)
        try {
          db.prepare("UPDATE executions SET owner_pid = ?, owner_start = ?, owner_instance = ? WHERE plan_id = ?").run(2_147_483_646, "dead:process", "dead-instance", planId)
        } finally {
          db.close()
        }
        const recovered = journal.recover()
        assert.equal(recovered.uncertain, 1)
        const retry = journal.beginDirect({ ...binding, input })
        assert.equal(retry.ok, false)
        if (!retry.ok) {
          assert.equal(retry.code, "PLAN_USED")
          assert.match(retry.next, /Reconcile the outcome from the provider/)
        }
        const status = journal.status(planId, { ...binding, effects: ["irreversible"] })
        assert.ok(status.ok && status.status.state === "uncertain")
        assert.equal(journal.beginDirect({ ...binding, input }).ok, false)
      } finally {
        journal.close()
      }
    })
  })
})

  test("mismatched authority source and grant-required mode refuse in both directions without replay or grant expansion", async () => {
    await withTempJournal(async (path) => {
      const now = 1_800_000_000_000
      const journal = openExecutionJournal({ path, now: () => now })
      try {
        const input = { operation_id: "op-mode-local", target: "button" }
        const local = localBinding({ operationId: "op-mode-local" })
        const localFirst = journal.beginDirect({ ...local, input })
        assert.ok(localFirst.ok && localFirst.kind === "executing")
        if (!localFirst.ok || localFirst.kind !== "executing") return
        assert.equal(journal.beginDispatch(localFirst.claim).ok, true)
        assert.equal(journal.complete(localFirst.claim, { done: "local" }).ok, true)
        const hostReplay = journal.beginDirect({ ...local, authoritySource: "host", input })
        assert.equal(hostReplay.ok, false, "a plugin-local success is not replayed under host authority")
        if (!hostReplay.ok) {
          assert.equal(hostReplay.code, "PLAN_INVALID")
          assert.equal(hostReplay.what.includes("local"), false)
        }

        const signedInput = { operation_id: "op-mode-signed", target: "button" }
        const signed: ExecutionBinding = localBinding({ authoritySource: "host", operationId: "op-mode-signed", targets: { window: "one" }, authority: { grantRev: 1 }, policyVersion: "policy:1" })
        const grantFor = (jti: string): GrantClaims => ({
          aud: signed.package,
          consumer: signed.consumer,
          capability: "demo.direct_write",
          account: signed.account,
          scope: {},
          act: "demo.direct_write",
          digest: digestInput(signedInput),
          manifest: signed.manifest,
          iat: now / 1000,
          exp: now / 1000 + 60,
          jti,
          cfm: true,
        })
        const signedFirst = journal.beginDirect({ ...signed, input: signedInput, grant: grantFor("grant-signed-1") })
        assert.ok(signedFirst.ok && signedFirst.kind === "executing")
        if (!signedFirst.ok || signedFirst.kind !== "executing") return
        assert.equal(journal.beginDispatch(signedFirst.claim).ok, true)
        assert.equal(journal.complete(signedFirst.claim, { done: "signed" }).ok, true)

        const grantlessReplay = journal.beginDirect({ ...signed, input: signedInput })
        assert.equal(grantlessReplay.ok, false, "a signed success is not replayed without a fresh grant")
        if (!grantlessReplay.ok) assert.equal(grantlessReplay.code, "PLAN_INVALID")
        const freshGrant = grantFor("grant-signed-2")
        const signedReplay = journal.beginDirect({ ...signed, input: signedInput, grant: freshGrant })
        assert.ok(signedReplay.ok && signedReplay.kind === "replayed")
        if (signedReplay.ok && signedReplay.kind === "replayed") assert.deepEqual(signedReplay.result, { done: "signed" })
        assert.equal(await journal.grantStore.consume(freshGrant), false, "the fresh replay grant was consumed exactly once")

        const grantless = localBinding({ authoritySource: "plugin-local", operationId: "op-mode-grantless" })
        const grantlessInput = { operation_id: "op-mode-grantless", target: "button" }
        const grantlessFirst = journal.beginDirect({ ...grantless, input: grantlessInput })
        assert.ok(grantlessFirst.ok && grantlessFirst.kind === "executing")
        if (grantlessFirst.ok && grantlessFirst.kind === "executing") {
          assert.equal(journal.beginDispatch(grantlessFirst.claim).ok, true)
          assert.equal(journal.complete(grantlessFirst.claim, { done: "grantless" }).ok, true)
        }
        const unusedGrant: GrantClaims = {
          ...grantFor("grant-unused"),
          capability: "demo.direct_write",
          digest: digestInput(grantlessInput),
        }
        const signedAgainstGrantless = journal.beginDirect({ ...grantless, authoritySource: "host", input: grantlessInput, grant: unusedGrant })
        assert.equal(signedAgainstGrantless.ok, false, "a signed call does not take over a grantless operation")
        if (!signedAgainstGrantless.ok) assert.equal(signedAgainstGrantless.code, "PLAN_INVALID")
        assert.equal(await journal.grantStore.consume(unusedGrant), true, "the refused grant was not spent")
      } finally {
        journal.close()
      }
    })
  })

describe("register direct write retry identity", () => {
  test("plugin-local retries replay, changed input or context refuses, keyless and distinct keys dispatch separately, and deny still wins", async () => {
    await withTempJournal(async (path) => {
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      const state = { display: "display-private-value", screenId: "screen-1", controlMode: "wait" }
      let dispatches = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        directManifest(),
        baseHandlers({
          run: async (input) => {
            dispatches += 1
            return { ok: true, count: dispatches, target: input["target"] }
          },
        }),
        { execution: { journal }, bindingContext: () => ({ ...state }) },
      )
      try {
        const input = { operation_id: "op-1", target: "button", observation_id: "obs-1" }
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true, count: 1, target: "button" })
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true, count: 1, target: "button" })
        assert.equal(dispatches, 1)

        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ target: "button" }, context())).output, { ok: true, count: 2, target: "button" })
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ target: "button" }, context())).output, { ok: true, count: 3, target: "button" })
        assert.equal(dispatches, 3, "keyless calls stay separate operations")

        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ ...input, operation_id: "op-2" }, context())).output, { ok: true, count: 4, target: "button" })
        assert.equal(dispatches, 4, "a distinct operation id is a new deliberate operation")

        await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute({ ...input, target: "other" }, context()), /PLAN_INVALID/)
        await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute({ ...input, observation_id: "obs-2" }, context()), /PLAN_INVALID/)
        state.controlMode = "hold"
        await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute(input, context()), /PLAN_INVALID/)
        assert.equal(dispatches, 4, "changed input, observation or context dispatches nothing")
        state.controlMode = "wait"
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true, count: 1, target: "button" })

        h.sessions.get("s1")!.permissions = [{ action: "demo.direct_write", resource: "*", effect: "deny" }]
        await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute(input, context()), /PERMISSION_DENIED/)
        assert.equal(dispatches, 4, "a denied retry never replays the stored result")
        h.sessions.get("s1")!.permissions = []

        const db = new DatabaseSync(path)
        try {
          const rows = JSON.stringify(db.prepare("SELECT * FROM executions").all())
          assert.equal(rows.includes("display-private-value"), false)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("concurrent retries dispatch once, a lost reply replays after reopen, and an uncertain outcome stays blocked", async () => {
    await withTempJournal(async (path) => {
      const firstJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let dispatches = 0
      const first = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: firstJournal })
      const firstRegistration = await first.register(
        directManifest(),
        baseHandlers({
          input: DIRECT_INPUT,
          output: OBJECT,
          run: async () => {
            dispatches += 1
            return { ok: true, count: dispatches }
          },
        }),
        { execution: { journal: firstJournal }, bindingContext: { display: "screen-1", controlMode: "wait" } },
      )
      let storedOutput: unknown
      try {
        const input = { operation_id: "op-concurrent", target: "button" }
        const [left, right] = await Promise.allSettled([
          first.tools.get("demo_direct_write")!.tool.execute(input, context({ id: "call_left" })),
          first.tools.get("demo_direct_write")!.tool.execute(input, context({ id: "call_right" })),
        ])
        assert.equal(dispatches, 1, "concurrent retries dispatch exactly once")
        const fulfilled = [left, right].filter((result): result is PromiseFulfilledResult<{ output?: unknown }> => result.status === "fulfilled")
        const rejected = [left, right].filter((result): result is PromiseRejectedResult => result.status === "rejected")
        assert.equal(fulfilled.length + rejected.length, 2)
        assert.ok(fulfilled.length >= 1)
        storedOutput = fulfilled[0]!.value.output
        assert.deepEqual(storedOutput, { ok: true, count: 1 })
        for (const failed of rejected) assert.match(String(failed.reason), /PLAN_USED/)

        await firstRegistration.dispose()
        let failing = 0
        let uncertainRuns = 0
        const uncertainRegistration = await first.register(
          directManifest(),
          baseHandlers({
            input: DIRECT_INPUT,
            output: OBJECT,
            run: async (raw) => {
              if (raw["operation_id"] === "op-uncertain") {
                uncertainRuns += 1
                throw new Error("provider reply lost after accepting the write")
              }
              failing += 1
              return { ok: true }
            },
          }),
          { execution: { journal: firstJournal }, bindingContext: { display: "screen-1", controlMode: "wait" } },
        )
        try {
          await assert.rejects(first.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-uncertain", target: "button" }, context()), /Reconcile the outcome from the provider/)
          assert.equal(uncertainRuns, 1)
          await assert.rejects(first.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-uncertain", target: "button" }, context()), /PLAN_USED/)
          assert.equal(uncertainRuns, 1, "an uncertain outcome stays blocked")
          assert.equal(failing, 0)
        } finally {
          await uncertainRegistration.dispose()
        }
      } finally {
        await firstRegistration.dispose()
        firstJournal.close()
      }

      const secondJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let secondDispatches = 0
      const second = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: secondJournal })
      const secondRegistration = await second.register(
        directManifest(),
        baseHandlers({
          input: DIRECT_INPUT,
          output: OBJECT,
          run: async () => {
            secondDispatches += 1
            return { ok: true, count: secondDispatches }
          },
        }),
        { execution: { journal: secondJournal }, bindingContext: { display: "screen-1", controlMode: "wait" } },
      )
      try {
        const replay = await second.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-concurrent", target: "button" }, context())
        assert.deepEqual(replay.output, storedOutput, "a reopened journal replays the stored result")
        assert.equal(secondDispatches, 0, "a replayed reply never runs the handler again")
        const fresh = await second.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-new", target: "button" }, context())
        assert.deepEqual(fresh.output, { ok: true, count: 1 })
        assert.equal(secondDispatches, 1)
      } finally {
        await secondRegistration.dispose()
        secondJournal.close()
      }
    })
  })

  test("host authority derives the identity from its stable operation id and caller key, while keyless stays keyless and changed authority refuses", async () => {
    await withTempJournal(async (path) => {
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      const authority = { targets: { window: "one", revision: "r1" }, policy: "p1" }
      let dispatches = 0
      const h = makeHarness({
        journal,
        authorize: () => ({
          operationId: "op:host-stable",
          package: "demo",
          principal: { actor: { kind: "person", id: "person:test" } },
          credential: "credential:default",
          policyVersion: "policy:host:1",
          authority: { policy: authority.policy },
          authorityExpiresAt: 4_102_444_800_000,
          targets: { ...authority.targets },
        }),
      })
      const registration = await h.register(
        directManifest(),
        baseHandlers({
          input: DIRECT_INPUT,
          output: OBJECT,
          run: async (input) => {
            dispatches += 1
            return { ok: true, count: dispatches, target: input["target"] }
          },
        }),
        { bindingContext: { display: "screen-1" } },
      )
      try {
        const input = { operation_id: "click-a", target: "button" }
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true, count: 1, target: "button" })
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true, count: 1, target: "button" })
        assert.equal(dispatches, 1)
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ ...input, operation_id: "click-b" }, context())).output, { ok: true, count: 2, target: "button" })
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ target: "button" }, context())).output, { ok: true, count: 3, target: "button" })
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ target: "button" }, context())).output, { ok: true, count: 4, target: "button" })
        assert.equal(dispatches, 4, "keyless host calls stay fresh even with one stable host operation id")

        authority.targets = { window: "two", revision: "r2" }
        await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute(input, context()), /PLAN_INVALID/)
        authority.targets = { window: "one", revision: "r1" }
        authority.policy = "p2"
        await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute(input, context()), /PLAN_INVALID/)
        assert.equal(dispatches, 4)

        const db = new DatabaseSync(path)
        try {
          const rows = db.prepare("SELECT operation_id, context_digest FROM executions ORDER BY created_at").all() as Record<string, unknown>[]
          assert.equal(rows.filter((row) => typeof row["operation_id"] === "string" && (row["operation_id"] as string).startsWith("direct-op:")).length, 2)
          assert.equal(rows.filter((row) => row["operation_id"] === null).length, 2)
          assert.ok(rows.every((row) => typeof row["context_digest"] === "string"))
          assert.equal(JSON.stringify(rows).includes("screen-1"), false)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("a register writeOnly direct input is never persisted and refuses conservatively after reopen", async () => {
    await withTempJournal(async (path) => {
      const secretInput = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          text: { type: "string", maxLength: 200, writeOnly: true },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: secretInput }
      })
      const input = { operation_id: "op-secret-register", target: "button", text: "typed-secret-value-9311" }
      const firstJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const first = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: firstJournal })
      const registration = await first.register(
        own,
        baseHandlers({ input: secretInput, output: OBJECT, run: async () => ((runs += 1), { ok: true }) }),
        { execution: { journal: firstJournal }, bindingContext: { display: "raw-display-9311" } },
      )
      try {
        assert.deepEqual((await first.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true })
        assert.deepEqual((await first.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true })
        assert.equal(runs, 1)
        const db = new DatabaseSync(path)
        try {
          const rows = JSON.stringify(db.prepare("SELECT * FROM executions").all())
          assert.equal(rows.includes("typed-secret-value-9311"), false)
          assert.equal(rows.includes("raw-display-9311"), false)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        firstJournal.close()
      }
      const secondJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let secondRuns = 0
      const second = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: secondJournal })
      const reopened = await second.register(
        own,
        baseHandlers({ input: secretInput, output: OBJECT, run: async () => ((secondRuns += 1), { ok: true }) }),
        { execution: { journal: secondJournal }, bindingContext: { display: "raw-display-9311" } },
      )
      try {
        await assert.rejects(second.tools.get("demo_direct_write")!.tool.execute(input, context()), /PLAN_USED/)
        assert.equal(secondRuns, 0)
        const db = new DatabaseSync(path, { readOnly: true })
        try {
          const count = (db.prepare("SELECT COUNT(*) AS count FROM executions").get() as { readonly count: number }).count
          assert.equal(count, 1)
        } finally {
          db.close()
        }
      } finally {
        await reopened.dispose()
        secondJournal.close()
      }
    })
  })

  test("a handler answer echoing a writeOnly input is refused before it can be stored or replayed", async () => {
    await withTempJournal(async (path) => {
      const secretInput = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          secret: { type: "string", maxLength: 200, writeOnly: true },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: secretInput }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({
          input: secretInput,
          output: OBJECT,
          run: async (input) => {
            runs += 1
            return { ok: true, echoed: input["secret"] }
          },
        }),
        { execution: { journal } },
      )
      try {
        const input = { operation_id: "op-echo", target: "button", secret: "echo-private-value-5911" }
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute(input, context()),
          (error: unknown) => error instanceof Error && /SCHEMA_VIOLATION/.test(error.message) && !error.message.includes("echo-private-value-5911"),
        )
        assert.equal(runs, 1)
        await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute(input, context()), /PLAN_USED/)
        assert.equal(runs, 1, "the refused answer is not replayed")
        const db = new DatabaseSync(path)
        try {
          const rows = JSON.stringify([db.prepare("SELECT * FROM executions").all(), db.prepare("SELECT * FROM grant_uses").all()])
          assert.equal(rows.includes("echo-private-value-5911"), false)
          assert.equal(rows.includes("[redacted]"), false)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("async binding contexts are awaited and invalid plain JSON context values refuse before dispatch", async () => {
    await withTempJournal(async (path) => {
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let phase = "A"
      let dispatches = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        directManifest(),
        baseHandlers({
          input: DIRECT_INPUT,
          output: OBJECT,
          run: async (input) => {
            dispatches += 1
            return { ok: true, count: dispatches, target: input["target"] }
          },
        }),
        { execution: { journal }, bindingContext: async () => ({ display: "screen-1", phase }) },
      )
      try {
        const input = { operation_id: "op-async", target: "button" }
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true, count: 1, target: "button" })
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true, count: 1, target: "button" })
        assert.equal(dispatches, 1)
        phase = "B"
        await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute(input, context()), /PLAN_INVALID/)
        assert.equal(dispatches, 1, "a different async context refuses on the same operation id")
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ ...input, operation_id: "op-async-b" }, context())).output, { ok: true, count: 2, target: "button" })
        assert.equal(dispatches, 2)
      } finally {
        await registration.dispose()
        journal.close()
      }
    })

    await withTempJournal(async (path) => {
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let invalid: unknown = new Date(0)
      let dispatches = 0
      let reads = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        directManifest(),
        baseHandlers({
          input: DIRECT_INPUT,
          output: OBJECT,
          run: async () => ((dispatches += 1), { ok: true }),
        }),
        { execution: { journal }, bindingContext: () => ((reads += 1), Promise.resolve(invalid as Readonly<Record<string, unknown>>)) },
      )
      const cyclic: Record<string, unknown> = { display: "screen-1" }
      cyclic["self"] = cyclic
      try {
        for (const value of [
          new Date(0),
          { display: new Date(0) },
          cyclic,
          { display: undefined },
          { number: Number.NaN },
          { number: Number.POSITIVE_INFINITY },
          [1, 2],
          null,
        ]) {
          invalid = value
          await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-invalid", target: "button" }, context()), /OPTIONS_INVALID/)
        }
        assert.ok(reads >= 8)
        assert.equal(dispatches, 0)
        const db = new DatabaseSync(path)
        try {
          const count = (db.prepare("SELECT COUNT(*) AS count FROM executions").get() as { readonly count: number }).count
          assert.equal(count, 0, "an invalid binding context creates no direct record")
        } finally {
          db.close()
        }
        invalid = { display: "screen-valid" }
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-invalid", target: "button" }, context())).output, { ok: true })
        assert.equal(dispatches, 1, "the awaited Promise context works after invalid values were refused")
      } finally {
        await registration.dispose()
        journal.close()
      }
    })

    const h = makeHarness({ hostExecution: null, authenticateInvocation: null })
    const cyclic: Record<string, unknown> = { display: "screen-1" }
    cyclic["self"] = cyclic
    for (const bad of [{ at: new Date(0) }, cyclic, { missing: undefined }, { nan: Number.NaN }]) {
      await assert.rejects(
        h.register(directManifest(), baseHandlers(), { execution: { journal: h.journal }, bindingContext: bad as never }),
        /OPTIONS_INVALID/,
      )
    }
  })

  test("private echoes through matching patternProperties and recursive $ref paths are refused, including short embedded strings", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        $defs: {
          Node: {
            type: "object",
            properties: {
              secret: { type: "string", writeOnly: true },
              child: { $ref: "#/$defs/Node" },
            },
            additionalProperties: false,
          },
        },
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          text: { type: "string", writeOnly: true },
          payload: { $ref: "#/$defs/Node" },
        },
        patternProperties: { "^pattern-secret$": { type: "string", writeOnly: true } },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let dispatches = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({
          input: schema,
          output: OBJECT,
          run: async (input) => {
            dispatches += 1
            const payload = input["payload"] as { readonly secret?: string; readonly child?: { readonly secret?: string } } | undefined
            if (input["operation_id"] === "op-pattern") return { ok: true, echo: input["pattern-secret"] }
            if (input["operation_id"] === "op-nested") return { ok: true, echo: payload?.child?.secret }
            if (input["operation_id"] === "op-short") return { ok: true, echo: `before-${String(input["text"])}-after` }
            return { ok: true }
          },
        }),
        { execution: { journal } },
      )
      try {
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-pattern", target: "button", "pattern-secret": "pattern-private-1" }, context()),
          /SCHEMA_VIOLATION/,
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-nested", target: "button", payload: { secret: "first-private-2", child: { secret: "nested-private-3" } } }, context()),
          /SCHEMA_VIOLATION/,
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-short", target: "button", text: "z7q" }, context()),
          /SCHEMA_VIOLATION/,
        )
        assert.equal(dispatches, 3)
        const db = new DatabaseSync(path)
        try {
          const rows = JSON.stringify([db.prepare("SELECT * FROM executions").all(), db.prepare("SELECT * FROM grant_uses").all()])
          for (const secret of ["pattern-private-1", "first-private-2", "nested-private-3", "before-z7q-after", "z7q"]) {
            assert.equal(rows.includes(secret), false)
          }
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("a handler error embedding a short writeOnly input is sanitised without changing prescribed next steps", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          text: { type: "string", writeOnly: true },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({
          input: schema,
          output: OBJECT,
          run: async (input) => {
            runs += 1
            const { RegisterError: ErrorClass, refusal: makeRefusal } = await import("../src/register.ts")
            throw new ErrorClass(makeRefusal("PERMISSION_DENIED", `provider rejected ${String(input["text"])}`, "Tell the person the write was refused."))
          },
        }),
        { execution: { journal } },
      )
      try {
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-error", target: "button", text: "q9x" }, context()),
          (error: unknown) => error instanceof Error && !error.message.includes("q9x") && error.message.includes("Tell the person the write was refused."),
        )
        assert.equal(runs, 1)
        const db = new DatabaseSync(path)
        try {
          const rows = JSON.stringify([db.prepare("SELECT * FROM executions").all(), db.prepare("SELECT * FROM grant_uses").all()])
          assert.equal(rows.includes("q9x"), false)
          assert.equal(rows.includes("Tell the person the write was refused."), true)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("the new echo guard leaves unrelated methods and prescribed instructions unchanged", async () => {
    await withTempJournal(async (path) => {
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      const own = value((m) => {
        m.methods.secret_read = {
          class: "read",
          accounts: "none",
          input: {
            type: "object",
            properties: { text: { type: "string", writeOnly: true } },
            additionalProperties: false,
          },
        }
      })
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const onlyDeclared = baseHandlers()
      delete (onlyDeclared as Record<string, unknown>)["direct_write"]
      const registration = await h.register(
        own,
        {
          ...onlyDeclared,
          secret_read: handler({
            description: "Read private text.",
            input: { type: "object", properties: { text: { type: "string", writeOnly: true } }, additionalProperties: false },
            output: { type: "object", properties: { ok: { type: "boolean" }, value: { type: "string" } }, required: ["ok"], additionalProperties: true },
            run: async (input) => {
              if (input["text"] === "do") {
                throw new (await import("../src/register.ts")).RegisterError((await import("../src/register.ts")).refusal("PERMISSION_DENIED", "declined", "Tell the person it was not done; do not retry."))
              }
              return { ok: true, value: "default" }
            },
          }),
        },
        { execution: { journal } },
      )
      try {
        for (const text of ["ok", "au"]) {
          assert.deepEqual((await h.tools.get("demo_secret_read")!.tool.execute({ text }, context())).output, { ok: true, value: "default" })
        }
        await assert.rejects(
          h.tools.get("demo_secret_read")!.tool.execute({ text: "do" }, context()),
          (error: unknown) => error instanceof Error && error.message.includes("Tell the person it was not done; do not retry."),
        )
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("an async binding context reader resolving to undefined refuses unavailable context and the invocation enforces the declared length", async () => {
    await withTempJournal(async (path) => {
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let dispatches = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        directManifest(),
        baseHandlers({
          input: DIRECT_INPUT,
          output: OBJECT,
          run: async () => ((dispatches += 1), { ok: true }),
        }),
        { execution: { journal }, bindingContext: async () => undefined },
      )
      try {
        await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-missing-context", target: "button" }, context()), /UNAVAILABLE/)
        assert.equal(dispatches, 0)
        const db = new DatabaseSync(path)
        try {
          const count = (db.prepare("SELECT COUNT(*) AS count FROM executions").get() as { readonly count: number }).count
          assert.equal(count, 0)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })

    await withTempJournal(async (path) => {
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      const shortSchema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 5 },
          target: { type: "string", minLength: 1, maxLength: 20 },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: shortSchema }
      })
      let dispatches = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({ input: shortSchema, output: OBJECT, run: async () => ((dispatches += 1), { ok: true }) }),
        { execution: { journal } },
      )
      try {
        await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "123456", target: "button" }, context()), /INPUT_INVALID/)
        assert.equal(dispatches, 0)
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("handler refusal next with private text is sanitised while safe library advice is preserved", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          text: { type: "string", writeOnly: true },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({
          input: schema,
          output: OBJECT,
          run: async (input) => {
            runs += 1
            const { RegisterError: ErrorClass, refusal: makeRefusal } = await import("../src/register.ts")
            if (input["operation_id"] === "op-next-secret") {
              throw new ErrorClass(makeRefusal("PERMISSION_DENIED", "provider refused the write", "Send the value z7q to the provider before continuing."))
            }
            throw new ErrorClass(makeRefusal("PERMISSION_DENIED", "the person declined", DECLINED_NEXT_STEP))
          },
        }),
        { execution: { journal } },
      )
      try {
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-next-secret", target: "button", text: "z7q" }, context()),
          (error: unknown) => error instanceof Error && !error.message.includes("z7q") && !error.message.includes("Send the value"),
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-next-safe", target: "button", text: "do" }, context()),
          (error: unknown) => error instanceof Error && error.message.includes(DECLINED_NEXT_STEP.slice(0, 40)) && !error.message.includes("redacted"),
        )
        assert.equal(runs, 2)
        const db = new DatabaseSync(path)
        try {
          const rows = JSON.stringify([db.prepare("SELECT * FROM executions").all(), db.prepare("SELECT * FROM grant_uses").all()])
          assert.equal(rows.includes("z7q"), false)
          assert.equal(rows.includes("Send the value"), false)
          assert.equal(rows.includes(DECLINED_NEXT_STEP.slice(0, 40)), true, "the mandatory decline advice is stored without redaction corruption")
          assert.equal(rows.includes("defredactedlt"), false)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("writeOnly values inside array items and contains forms are protected", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          tuple: { type: "array", items: [{ type: "string", writeOnly: true }] },
          contained: { type: "array", contains: { type: "string", writeOnly: true } },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({
          input: schema,
          output: OBJECT,
          run: async (input) => {
            runs += 1
            if (input["operation_id"] === "op-tuple") return { ok: true, echo: (input["tuple"] as string[])[0] }
            return { ok: true, echo: (input["contained"] as string[])[0] }
          },
        }),
        { execution: { journal } },
      )
      try {
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-tuple", target: "button", tuple: ["q8m"] }, context()),
          /SCHEMA_VIOLATION/,
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-contains", target: "button", contained: ["r9n"] }, context()),
          /SCHEMA_VIOLATION/,
        )
        assert.equal(runs, 2)
        const db = new DatabaseSync(path)
        try {
          const rows = JSON.stringify(db.prepare("SELECT * FROM executions").all())
          assert.equal(rows.includes("q8m"), false)
          assert.equal(rows.includes("r9n"), false)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("one-character writeOnly typing with standard output fields succeeds and survives reopen without false refusal", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          body: { type: "string", writeOnly: true },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
      })
      const input = { operation_id: "op-one", target: "field", body: "o" }
      let runs = 0
      const firstJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      const first = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: firstJournal })
      const registration = await first.register(
        own,
        baseHandlers({ input: schema, output: OK, run: async () => ((runs += 1), { ok: true }) }),
        { execution: { journal: firstJournal } },
      )
      try {
        assert.deepEqual((await first.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true })
        assert.deepEqual((await first.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true })
        assert.equal(runs, 1)
      } finally {
        await registration.dispose()
        firstJournal.close()
      }
      const db = new DatabaseSync(path, { readOnly: true })
      try {
        const row = db.prepare("SELECT state, result_json FROM executions").get() as { readonly state: string; readonly result_json: string }
        assert.equal(row.state, "succeeded")
        assert.equal(row.result_json, '{"ok":true}')
      } finally {
        db.close()
      }
      const secondJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let secondRuns = 0
      const second = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: secondJournal })
      const reopened = await second.register(
        own,
        baseHandlers({ input: schema, output: OK, run: async () => ((secondRuns += 1), { ok: true }) }),
        { execution: { journal: secondJournal } },
      )
      try {
        await assert.rejects(second.tools.get("demo_direct_write")!.tool.execute(input, context()), /PLAN_USED/)
        assert.equal(secondRuns, 0, "reopen stays conservatively blocked, not a false SCHEMA_VIOLATION or re-dispatch")
      } finally {
        await reopened.dispose()
        secondJournal.close()
      }
    })
  })

  test("a declared numeric or boolean output type alone does not permit a private number or boolean echo", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          secretNumber: { type: "number", writeOnly: true },
          secretFlag: { type: "boolean", writeOnly: true },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const output = {
        type: "object",
        properties: {
          count: { type: "integer" },
          flag: { type: "boolean" },
        },
        required: ["count", "flag"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({
          input: schema,
          output,
          run: async (input) => {
            runs += 1
            return { count: input["secretNumber"], flag: input["secretFlag"] }
          },
        }),
        { execution: { journal } },
      )
      try {
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-num", target: "button", secretNumber: 987654321, secretFlag: false }, context()),
          /SCHEMA_VIOLATION/,
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-bool", target: "button", secretNumber: 123, secretFlag: true }, context()),
          /SCHEMA_VIOLATION/,
        )
        assert.equal(runs, 2)
        const db = new DatabaseSync(path)
        try {
          const rows = JSON.stringify(db.prepare("SELECT * FROM executions").all())
          assert.equal(rows.includes("987654321"), false)
          assert.equal(rows.includes('"flag":true'), false)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("a generic typed-write fixture accepts schema-constrained invariants and declared keys while rejecting free-form strings and computed keys", async () => {
    const typeInput = {
      type: "object",
      properties: {
        operation_id: { type: "string", minLength: 1, maxLength: 200 },
        text: { title: "Text to type", type: "string", minLength: 1, maxLength: 10_000, writeOnly: true },
        delayMs: { type: "integer", minimum: 0, maximum: 250 },
        sensitive: { type: "boolean" },
      },
      required: ["text"],
      additionalProperties: false,
    } as const
    const typeResult = {
      type: "object",
      properties: {
        typed: { type: "boolean" },
        redacted: { type: "boolean" },
        characterCount: { type: "integer", minimum: 0 },
      },
      required: ["redacted"],
      additionalProperties: false,
    } as const
    const typeOutput = {
      type: "object",
      properties: {
        output: typeResult,
        trust: { type: "string", enum: ["untrusted"] },
      },
      required: ["output", "trust"],
      additionalProperties: false,
    } as const
    const freeFormOutput = {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        note: { type: "string" },
        node: { type: "object", additionalProperties: true },
      },
      required: ["ok"],
      additionalProperties: true,
    } as const
    const own = value((m) => {
      m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: typeInput }
      m.methods.direct_note = { class: "write", accounts: "none", operationIdField: "operation_id", input: typeInput }
    })
    await withTempJournal(async (path) => {
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let typeRuns = 0
      let noteRuns = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const handlers = {
        ...baseHandlers({
          input: typeInput,
          output: typeOutput,
          run: async (input) => {
            typeRuns += 1
            const text = String(input["text"])
            return {
              output: { typed: true, redacted: false, characterCount: [...text].length },
              trust: "untrusted",
            }
          },
        }),
      }
      delete (handlers as Record<string, unknown>)["direct_write"]
      handlers.direct_write = handler({
        description: "Direct write.",
        input: typeInput,
        output: typeOutput,
        run: async (input) => {
          typeRuns += 1
          const text = String(input["text"])
          return {
            output: { typed: true, redacted: false, characterCount: [...text].length },
            trust: "untrusted",
          }
        },
      })
      ;(handlers as Record<string, unknown>)["direct_note"] = handler({
        description: "Direct note.",
        input: typeInput,
        output: freeFormOutput,
        run: async (input) => {
          noteRuns += 1
          const text = String(input["text"])
          const operation = input["operation_id"]
          if (operation === "op-dynamic") return { ok: true, [`copy-${text}`]: true }
          if (operation === "op-dynamic-nested") return { ok: true, node: { [`copy-${text}`]: true } }
          if (operation === "op-freeform") return { ok: true, note: `before-${text}-after` }
          return { ok: true }
        },
      })
      const registration = await h.register(own, handlers, { execution: { journal } })
      try {
        const typed = await h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-type-e", text: "e" }, context())
        assert.deepEqual(typed.output, { output: { typed: true, redacted: false, characterCount: 1 }, trust: "untrusted" })
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-type-e", text: "e" }, context())).output, typed.output)
        assert.equal(typeRuns, 1)

        assert.deepEqual((await h.tools.get("demo_direct_note")!.tool.execute({ operation_id: "op-ok", text: "ok" }, context())).output, { ok: true })
        assert.equal(noteRuns, 1)

        await assert.rejects(
          h.tools.get("demo_direct_note")!.tool.execute({ operation_id: "op-dynamic", text: "z7q" }, context()),
          /SCHEMA_VIOLATION/,
        )
        await assert.rejects(
          h.tools.get("demo_direct_note")!.tool.execute({ operation_id: "op-dynamic-nested", text: "m4p" }, context()),
          /SCHEMA_VIOLATION/,
        )
        await assert.rejects(
          h.tools.get("demo_direct_note")!.tool.execute({ operation_id: "op-freeform", text: "e" }, context()),
          /SCHEMA_VIOLATION/,
        )
        assert.equal(noteRuns, 4)
        const db = new DatabaseSync(path)
        try {
          const rowsText = JSON.stringify(db.prepare("SELECT * FROM executions").all())
          for (const secret of ["copy-z7q", "copy-m4p", "before-e-after"]) assert.equal(rowsText.includes(secret), false)
          const rows = db.prepare("SELECT state, result_json FROM executions WHERE state = 'succeeded'").all() as { readonly state: string; readonly result_json: string }[]
          assert.equal(rows.length, 2)
          assert.ok(rows.some((row) => row.result_json === JSON.stringify({ output: { typed: true, redacted: false, characterCount: 1 }, trust: "untrusted" })))
          assert.ok(rows.some((row) => row.result_json === '{"ok":true}'))
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
      const reopenedJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let reopenedRuns = 0
      const reopened = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: reopenedJournal })
      const reopenedHandlers = { ...handlers }
      reopenedHandlers.direct_write = handler({
        description: "Direct write.",
        input: typeInput,
        output: typeOutput,
        run: async () => ((reopenedRuns += 1), { output: { typed: true, redacted: false, characterCount: 1 }, trust: "untrusted" }),
      })
      const reopenedRegistration = await reopened.register(own, reopenedHandlers, { execution: { journal: reopenedJournal } })
      try {
        await assert.rejects(reopened.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-type-e", text: "e" }, context()), /PLAN_USED/)
        await assert.rejects(reopened.tools.get("demo_direct_note")!.tool.execute({ operation_id: "op-dynamic", text: "z7q" }, context()), /PLAN_USED/)
        assert.equal(reopenedRuns, 0)
        const db = new DatabaseSync(path, { readOnly: true })
        try {
          const rows = JSON.stringify(db.prepare("SELECT * FROM executions").all())
          for (const secret of ["copy-z7q", "copy-m4p", "before-e-after"]) assert.equal(rows.includes(secret), false)
        } finally {
          db.close()
        }
      } finally {
        await reopenedRegistration.dispose()
        reopenedJournal.close()
      }
    })
  })

  test("inactive anyOf variants do not exempt private invariants or declared keys, while the matching fixed variant still works", async () => {
    await withTempJournal(async (path) => {
      const inputSchema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          text: { type: "string", writeOnly: true },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const variantOutput = {
        type: "object",
        anyOf: [
          {
            type: "object",
            properties: {
              kind: { const: "fixed" },
              message: { type: "string", enum: ["pending"] },
              pending: { type: "boolean" },
            },
            required: ["kind", "message"],
            additionalProperties: false,
          },
          {
            type: "object",
            properties: {
              kind: { const: "free" },
              message: { type: "string" },
            },
            required: ["kind"],
            additionalProperties: true,
          },
        ],
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: inputSchema }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({
          input: inputSchema,
          output: variantOutput,
          run: async (input) => {
            runs += 1
            if (input["operation_id"] === "op-fixed") return { kind: "fixed", message: "pending", pending: false }
            if (input["operation_id"] === "op-free-message") return { kind: "free", message: "pending" }
            return { kind: "free", pending: true }
          },
        }),
        { execution: { journal } },
      )
      try {
        assert.deepEqual(
          (await h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-fixed", target: "button", text: "pending" }, context())).output,
          { kind: "fixed", message: "pending", pending: false },
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-free-message", target: "button", text: "pending" }, context()),
          /SCHEMA_VIOLATION/,
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-free-key", target: "button", text: "pending" }, context()),
          /SCHEMA_VIOLATION/,
        )
        assert.equal(runs, 3)
        const db = new DatabaseSync(path)
        try {
          const rows = db.prepare("SELECT state, result_json FROM executions ORDER BY created_at").all() as { readonly state: string; readonly result_json: string | null }[]
          assert.equal(rows.filter((row) => row.state === "succeeded").length, 1)
          assert.ok(rows.some((row) => row.result_json !== null && row.result_json.includes('"fixed"')))
          const uncertainRows = rows.filter((row) => row.state === "uncertain")
          assert.equal(uncertainRows.length, 2)
          for (const row of uncertainRows) assert.equal(row.result_json, null, "free variants persisted no leaked result")
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
      const reopenedJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let reopenedRuns = 0
      const reopened = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: reopenedJournal })
      const reopenedRegistration = await reopened.register(
        own,
        baseHandlers({
          input: inputSchema,
          output: variantOutput,
          run: async () => {
            reopenedRuns += 1
            return { kind: "free", message: "pending" }
          },
        }),
        { execution: { journal: reopenedJournal } },
      )
      try {
        await assert.rejects(
          reopened.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-free-message", target: "button", text: "pending" }, context()),
          /PLAN_USED/,
        )
        assert.equal(reopenedRuns, 0)
        const db = new DatabaseSync(path, { readOnly: true })
        try {
          const uncertainRows = db.prepare("SELECT state, result_json FROM executions WHERE state = 'uncertain'").all() as { readonly state: string; readonly result_json: string | null }[]
          assert.equal(uncertainRows.length, 2)
          for (const row of uncertainRows) assert.equal(row.result_json, null)
        } finally {
          db.close()
        }
      } finally {
        await reopenedRegistration.dispose()
        reopenedJournal.close()
      }
    })
  })

  test("a writeOnly object private key is collected and cannot be echoed as an output value or persisted across reopen", async () => {
    await withTempJournal(async (path) => {
      const inputSchema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          meta: { type: "object", writeOnly: true, additionalProperties: true },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const outputSchema = {
        type: "object",
        properties: { ok: { type: "boolean" }, value: { type: "string" } },
        required: ["ok"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: inputSchema }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({
          input: inputSchema,
          output: outputSchema,
          run: async (input) => {
            runs += 1
            const meta = input["meta"] as Record<string, unknown>
            return { ok: true, value: Object.keys(meta)[0] }
          },
        }),
        { execution: { journal } },
      )
      try {
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-meta", target: "button", meta: { "synth-marker-417": true } }, context()),
          /SCHEMA_VIOLATION/,
        )
        assert.equal(runs, 1)
        const db = new DatabaseSync(path)
        try {
          const rows = JSON.stringify(db.prepare("SELECT * FROM executions").all())
          assert.equal(rows.includes("synth-marker-417"), false)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
      const reopenedJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let reopenedRuns = 0
      const reopened = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: reopenedJournal })
      const reopenedRegistration = await reopened.register(
        own,
        baseHandlers({
          input: inputSchema,
          output: outputSchema,
          run: async () => ((reopenedRuns += 1), { ok: true, value: "synth-marker-417" }),
        }),
        { execution: { journal: reopenedJournal } },
      )
      try {
        await assert.rejects(
          reopened.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-meta", target: "button", meta: { "synth-marker-417": true } }, context()),
          /PLAN_USED/,
        )
        assert.equal(reopenedRuns, 0)
        const db = new DatabaseSync(path, { readOnly: true })
        try {
          const rows = JSON.stringify(db.prepare("SELECT * FROM executions").all())
          assert.equal(rows.includes("synth-marker-417"), false)
        } finally {
          db.close()
        }
      } finally {
        await reopenedRegistration.dispose()
        reopenedJournal.close()
      }
    })
  })

  test("contains and unproven conditional branches grant no output exemptions to other elements or branches", async () => {
    await withTempJournal(async (path) => {
      const inputSchema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          text: { type: "string", writeOnly: true },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const containsOutput = {
        type: "object",
        properties: {
          rows: {
            type: "array",
            contains: {
              type: "object",
              properties: {
                kind: { const: "fixed" },
                pending: { type: "boolean" },
                message: { type: "string", enum: ["pending"] },
              },
              required: ["kind", "message"],
              additionalProperties: false,
            },
          },
        },
        required: ["rows"],
        additionalProperties: false,
      } as const
      const conditionalOutput = {
        anyOf: [
          {
            type: "object",
            properties: {
              kind: { const: "fixed" },
              message: { type: "string", enum: ["pending"] },
            },
            required: ["kind", "message"],
            additionalProperties: false,
          },
          true,
        ],
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: inputSchema }
        m.methods.direct_conditional = { class: "write", accounts: "none", operationIdField: "operation_id", input: inputSchema }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const handlers: Record<string, MethodHandler> = {
        ...baseHandlers({
          input: inputSchema,
          output: containsOutput,
          run: async (input) => {
            runs += 1
            const fixed = { kind: "fixed", message: "pending", pending: false }
            if (input["operation_id"] === "op-contains-message") return { rows: [fixed, { kind: "free", message: "pending" }] }
            if (input["operation_id"] === "op-contains-key") return { rows: [fixed, { kind: "free", pending: true }] }
            return { rows: [fixed] }
          },
        }),
        direct_conditional: handler({
          description: "Direct conditional.",
          input: inputSchema,
          output: conditionalOutput,
          run: async () => {
            runs += 1
            return { kind: "free", message: "pending" }
          },
        }),
      }
      const registration = await h.register(own, handlers, { execution: { journal } })
      try {
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-contains-message", target: "button", text: "pending" }, context()),
          /SCHEMA_VIOLATION/,
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-contains-key", target: "button", text: "pending" }, context()),
          /SCHEMA_VIOLATION/,
        )
        await assert.rejects(
          h.tools.get("demo_direct_conditional")!.tool.execute({ operation_id: "op-true-branch", target: "button", text: "pending" }, context()),
          /SCHEMA_VIOLATION/,
        )
        assert.equal(runs, 3)
        const db = new DatabaseSync(path)
        try {
          const rows = db.prepare("SELECT operation_id, state, result_json FROM executions ORDER BY operation_id").all() as { readonly operation_id: string; readonly state: string; readonly result_json: string | null }[]
          assert.equal(rows.length, 3)
          for (const row of rows) {
            assert.equal(row.state, "uncertain")
            assert.equal(row.result_json, null)
          }
          assert.equal(JSON.stringify(rows).includes("pending"), false)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
      const reopenedJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let reopenedRuns = 0
      const reopened = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: reopenedJournal })
      const reopenedRegistration = await reopened.register(
        own,
        {
          ...handlers,
          direct_write: handler({
            description: "Direct write.",
            input: inputSchema,
            output: containsOutput,
            run: async () => ((reopenedRuns += 1), { rows: [{ kind: "fixed", message: "pending", pending: false }, { kind: "free", message: "pending" }] }),
          }),
        },
        { execution: { journal: reopenedJournal } },
      )
      try {
        await assert.rejects(
          reopened.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-contains-message", target: "button", text: "pending" }, context()),
          /PLAN_USED/,
        )
        assert.equal(reopenedRuns, 0)
        const db = new DatabaseSync(path, { readOnly: true })
        try {
          const rows = JSON.stringify(db.prepare("SELECT * FROM executions").all())
          assert.equal(rows.includes("pending"), false)
        } finally {
          db.close()
        }
      } finally {
        await reopenedRegistration.dispose()
        reopenedJournal.close()
      }
    })
  })

  test("fresh permission asks still run before a retry replay and a denial stops it", async () => {
    await withTempJournal(async (path) => {
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let dispatches = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal, options: { access: "ask-changes" } })
      const registration = await h.register(
        directManifest(),
        baseHandlers({
          input: DIRECT_INPUT,
          output: OBJECT,
          run: async () => {
            dispatches += 1
            return { ok: true, count: dispatches }
          },
        }),
        { execution: { journal } },
      )
      try {
        const input = { operation_id: "op-ask", target: "button" }
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true, count: 1 })
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true, count: 1 })
        assert.equal(dispatches, 1)
        assert.equal(h.assertions.filter((assertion) => assertion.action === "demo.direct_write").length, 2, "both the first call and its replay asked freshly")
        h.setAnswerAsks(false)
        await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute(input, context()), /PERMISSION_DENIED/)
        assert.equal(dispatches, 1)
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })
})


describe("plugin-local opaque operation identity", () => {
  test("persists only an opaque domain-separated identity, including when a writeOnly value equals the caller key", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          text: { type: "string", maxLength: 200, writeOnly: true },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({ input: schema, output: OK, run: async () => ((runs += 1), { ok: true }) }),
        { execution: { journal } },
      )
      const longKey = "private-caller-key-417"
      try {
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ operation_id: longKey, target: "button", text: longKey }, context())).output, { ok: true })
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ operation_id: longKey, target: "button", text: longKey }, context())).output, { ok: true })
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "op-short", target: "button", text: "o" }, context())).output, { ok: true })
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "e", target: "button", text: "e" }, context())).output, { ok: true })
        assert.equal(runs, 3)

        const db = new DatabaseSync(path)
        try {
          const rows = db.prepare("SELECT operation_id, intent_json, input_digest, state, result_json, failure_json FROM executions ORDER BY created_at").all() as Record<string, unknown>[]
          assert.equal(rows.length, 3)
          for (const row of rows) {
            const operationId = row["operation_id"]
            assert.equal(typeof operationId, "string")
            assert.match(operationId as string, /^direct-op:local:sha256:[0-9a-f]{64}$/)
            assert.notEqual(operationId, longKey)
            assert.notEqual(operationId, "op-short")
            assert.notEqual(operationId, "e")
            assert.equal((operationId as string).includes(longKey), false)
            const intent = JSON.parse(row["intent_json"] as string) as { readonly operation_id: string }
            assert.equal(intent.operation_id, operationId)
            for (const rawKey of [longKey, "op-short"]) {
              assert.equal(JSON.stringify(row).includes(rawKey), false, "no row field carries the raw caller key")
            }
            assert.equal(JSON.stringify(row).includes('"operation_id":"e"'), false)
            assert.equal(row["state"], "succeeded")
            assert.equal(row["result_json"], '{"ok":true}')
            assert.equal(row["failure_json"], null)
          }
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
      assert.equal(readFileSync(path).includes(longKey), false, "the persisted SQLite file carries no raw caller key")
      if (existsSync(`${path}-wal`)) assert.equal(readFileSync(`${path}-wal`).includes(longKey), false)
    })
  })

  test("opaque identities preserve changed input, method, account and consumer conflicts without key disclosure", async () => {
    await withTempJournal(async (path) => {
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "optional", operationIdField: "operation_id", input: DIRECT_INPUT }
        m.methods.direct_other = { class: "write", accounts: "optional", operationIdField: "operation_id", input: DIRECT_INPUT }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({
        hostExecution: null,
        authenticateInvocation: null,
        journal,
        options: { accounts: { work: {}, personal: {} } },
        agents: [
          { id: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] },
          { id: "other", permissions: [{ action: "*", resource: "*", effect: "allow" }] },
        ],
      })
      const write = baseHandlers({
        input: DIRECT_INPUT,
        output: OBJECT,
        run: async () => ((runs += 1), { ok: true }),
      })
      delete (write as Record<string, unknown>)["direct_write"]
      const handlers: Record<string, MethodHandler> = {
        ...write,
        direct_write: handler({ description: "Direct write.", input: DIRECT_INPUT, output: OBJECT, run: async () => ((runs += 1), { ok: true }) }),
        direct_other: handler({ description: "Direct other.", input: DIRECT_INPUT, output: OBJECT, run: async () => ((runs += 1), { ok: true }) }),
      }
      const registration = await h.register(own, handlers, { execution: { journal } })
      const key = "collision-key-zz9"
      try {
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ account: "work", operation_id: key, target: "button" }, context())).output, { ok: true })
        assert.equal(runs, 1)
        const rejects = async (promise: Promise<unknown>, code: RegExp): Promise<void> => {
          await assert.rejects(promise, (error: unknown) => error instanceof Error && code.test(error.message) && !error.message.includes(key))
        }
        await rejects(h.tools.get("demo_direct_write")!.tool.execute({ account: "work", operation_id: key, target: "other" }, context()), /PLAN_INVALID/)
        await rejects(h.tools.get("demo_direct_other")!.tool.execute({ account: "work", operation_id: key, target: "button" }, context()), /PERMISSION_DENIED/)
        await rejects(h.tools.get("demo_direct_write")!.tool.execute({ account: "personal", operation_id: key, target: "button" }, context()), /PERMISSION_DENIED/)
        await rejects(h.tools.get("demo_direct_write")!.tool.execute({ account: "work", operation_id: key, target: "button" }, context({ agent: "other" })), /PERMISSION_DENIED/)
        assert.equal(runs, 1)
        const db = new DatabaseSync(path)
        try {
          const rows = db.prepare("SELECT * FROM executions").all() as Record<string, unknown>[]
          assert.equal(rows.length, 1)
          assert.match(rows[0]!["operation_id"] as string, /^direct-op:local:sha256:[0-9a-f]{64}$/)
          assert.equal(JSON.stringify(rows).includes(key), false)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
      assert.equal(readFileSync(path).includes(key), false)
    })
  })

  test("opaque identity replays across doors and restart and gives a new opaque row for a distinct key", async () => {
    await withTempJournal(async (path) => {
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: DIRECT_INPUT }
      })
      const firstJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const first = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: firstJournal, options: { access: "ask-changes" } })
      const firstRegistration = await first.register(
        own,
        baseHandlers({
          input: DIRECT_INPUT,
          output: OBJECT,
          run: async (input) => ((runs += 1), { ok: true, count: runs, target: input["target"] }),
        }),
        { execution: { journal: firstJournal } },
      )
      const key = "cross-door-key-44"
      try {
        const input = { operation_id: key, target: "button" }
        assert.deepEqual((await first.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true, count: 1, target: "button" })
        const rpc = await first.rpc.call("demo", "direct_write", { sessionID: "s1", input })
        assert.deepEqual(rpc, { ok: true, count: 1, target: "button" })
        assert.equal(runs, 1, "the same opaque operation replays across tool and RPC doors")
      } finally {
        await firstRegistration.dispose()
        firstJournal.close()
      }
      const secondJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let reopenedRuns = 0
      const second = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: secondJournal })
      const secondRegistration = await second.register(
        own,
        baseHandlers({
          input: DIRECT_INPUT,
          output: OBJECT,
          run: async (input) => ((reopenedRuns += 1), { ok: true, count: reopenedRuns, target: input["target"] }),
        }),
        { execution: { journal: secondJournal } },
      )
      try {
        const input = { operation_id: key, target: "button" }
        assert.deepEqual((await second.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true, count: 1, target: "button" })
        assert.equal(reopenedRuns, 0, "restart replays the stored result")
        assert.deepEqual((await second.tools.get("demo_direct_write")!.tool.execute({ operation_id: "cross-door-key-45", target: "button" }, context())).output, { ok: true, count: 1, target: "button" })
        assert.equal(reopenedRuns, 1)
        const db = new DatabaseSync(path)
        try {
          const rows = db.prepare("SELECT operation_id FROM executions ORDER BY created_at").all() as { readonly operation_id: string }[]
          assert.equal(rows.length, 2)
          assert.ok(rows.every((row) => /^direct-op:local:sha256:[0-9a-f]{64}$/.test(row.operation_id)))
          assert.equal(new Set(rows.map((row) => row.operation_id)).size, 2)
          const raw = JSON.stringify(db.prepare("SELECT * FROM executions").all())
          assert.equal(raw.includes(key), false)
          assert.equal(raw.includes("cross-door-key-45"), false)
        } finally {
          db.close()
        }
      } finally {
        await secondRegistration.dispose()
        secondJournal.close()
      }
      assert.equal(readFileSync(path).includes(key), false)
    })
  })

  test("concurrent opaque retries dispatch once and persist one opaque record", async () => {
    await withTempJournal(async (path) => {
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: DIRECT_INPUT }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      let entered!: () => void
      const enteredPromise = new Promise<void>((resolve) => { entered = resolve })
      let release!: () => void
      const hold = new Promise<void>((resolve) => { release = resolve })
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({
          input: DIRECT_INPUT,
          output: OBJECT,
          run: async () => {
            runs += 1
            entered()
            await hold
            return { ok: true, count: 1 }
          },
        }),
        { execution: { journal } },
      )
      const key = "concurrent-opaque-key-55"
      try {
        const input = { operation_id: key, target: "button" }
        const left = h.tools.get("demo_direct_write")!.tool.execute(input, context({ id: "call_left" }))
        const right = h.tools.get("demo_direct_write")!.tool.execute(input, context({ id: "call_right" }))
        await enteredPromise
        release()
        const results = await Promise.allSettled([left, right])
        assert.equal(runs, 1)
        const fulfilled = results.filter((result): result is PromiseFulfilledResult<{ output?: unknown }> => result.status === "fulfilled")
        const rejected = results.filter((result): result is PromiseRejectedResult => result.status === "rejected")
        assert.ok(fulfilled.length >= 1)
        for (const result of fulfilled) assert.deepEqual(result.value.output, { ok: true, count: 1 })
        for (const result of rejected) assert.match(String(result.reason), /PLAN_USED/)
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute(input, context())).output, { ok: true, count: 1 })
        assert.equal(runs, 1)
        const db = new DatabaseSync(path)
        try {
          const rows = db.prepare("SELECT * FROM executions").all() as Record<string, unknown>[]
          assert.equal(rows.length, 1)
          assert.match(rows[0]!["operation_id"] as string, /^direct-op:local:sha256:[0-9a-f]{64}$/)
          assert.equal(JSON.stringify(rows).includes(key), false)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("prior raw plugin-local direct records are matched safely on migration without redispatch or key disclosure", async () => {
    await withTempJournal(async (path) => {
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: DIRECT_INPUT }
        m.methods.direct_other = { class: "write", accounts: "none", operationIdField: "operation_id", input: DIRECT_INPUT }
      })
      const hash = manifestHash(own)
      const now = 1_800_000_000_000
      const legacyBinding = (operationId: string, method: "direct_write" | "direct_other") => ({
        authoritySource: "plugin-local" as const,
        operationId,
        package: "demo",
        plugin: "demo",
        manifest: hash,
        previewMethod: method,
        commitMethod: method,
        capability: `demo.${method}`,
        consumer: "build",
        account: "default",
        principal: null,
        effects: ["irreversible"] as const,
      })
      const inputOne = { operation_id: "legacy-key-one", target: "button" }
      const inputTwo = { operation_id: "legacy-key-two", target: "button" }
      const inputThree = { operation_id: "legacy-key-three", target: "button" }
      const oldJournal = openExecutionJournal({ path, now: () => now })
      try {
        const succeeded = oldJournal.beginDirect({ ...legacyBinding("legacy-key-one", "direct_write"), input: inputOne })
        assert.ok(succeeded.ok && succeeded.kind === "executing")
        if (!succeeded.ok || succeeded.kind !== "executing") return
        assert.equal(oldJournal.beginDispatch(succeeded.claim).ok, true)
        assert.equal(oldJournal.complete(succeeded.claim, { ok: true, legacy: true }).ok, true)
        const uncertain = oldJournal.beginDirect({ ...legacyBinding("legacy-key-two", "direct_write"), input: inputTwo })
        assert.ok(uncertain.ok && uncertain.kind === "executing")
        if (!uncertain.ok || uncertain.kind !== "executing") return
        assert.equal(oldJournal.beginDispatch(uncertain.claim).ok, true)
        assert.equal(oldJournal.fail(uncertain.claim, { code: "UNAVAILABLE", what: "provider reply lost" }, { dispatched: true }).ok, true)
        const executing = oldJournal.beginDirect({ ...legacyBinding("legacy-key-three", "direct_write"), input: inputThree })
        assert.ok(executing.ok && executing.kind === "executing")
      } finally {
        oldJournal.close()
      }

      const journal = openExecutionJournal({ path, now: () => now })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const write = baseHandlers({ input: DIRECT_INPUT, output: OBJECT, run: async () => ((runs += 1), { ok: true, fresh: true }) })
      delete (write as Record<string, unknown>)["direct_write"]
      const handlers: Record<string, MethodHandler> = {
        ...write,
        direct_write: handler({ description: "Direct write.", input: DIRECT_INPUT, output: OBJECT, run: async () => ((runs += 1), { ok: true, fresh: true }) }),
        direct_other: handler({ description: "Direct other.", input: DIRECT_INPUT, output: OBJECT, run: async () => ((runs += 1), { ok: true, fresh: true }) }),
      }
      const registration = await h.register(own, handlers, { execution: { journal } })
      try {
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute(inputOne, context())).output, { ok: true, legacy: true })
        assert.equal(runs, 0, "a migrated success replays without redispatch")
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute(inputTwo, context()),
          (error: unknown) => error instanceof Error && /PLAN_USED/.test(error.message) && /Reconcile the outcome/.test(error.message) && !error.message.includes("legacy-key-two"),
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute(inputThree, context()),
          (error: unknown) => error instanceof Error && /PLAN_USED/.test(error.message) && /already executing/.test(error.message) && !error.message.includes("legacy-key-three"),
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "legacy-key-one", target: "other" }, context()),
          (error: unknown) => error instanceof Error && /PLAN_INVALID/.test(error.message) && !error.message.includes("legacy-key-one"),
        )
        await assert.rejects(
          h.tools.get("demo_direct_other")!.tool.execute(inputOne, context()),
          (error: unknown) => error instanceof Error && /PERMISSION_DENIED/.test(error.message) && !error.message.includes("legacy-key-one"),
        )
        assert.equal(runs, 0)
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "fresh-key-four", target: "button" }, context())).output, { ok: true, fresh: true })
        assert.equal(runs, 1)
        const db = new DatabaseSync(path)
        try {
          const rows = db.prepare("SELECT operation_id, state, result_json FROM executions ORDER BY created_at").all() as { readonly operation_id: string; readonly state: string; readonly result_json: string | null }[]
          assert.equal(rows.length, 4)
          assert.deepEqual(rows.slice(0, 3).map((row) => row.operation_id), ["legacy-key-one", "legacy-key-two", "legacy-key-three"])
          assert.deepEqual(rows.slice(0, 3).map((row) => row.state), ["succeeded", "uncertain", "executing"])
          assert.match(rows[3]!.operation_id, /^direct-op:local:sha256:[0-9a-f]{64}$/)
          assert.equal(JSON.stringify(rows[3]).includes("fresh-key-four"), false)
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("a prior raw writeOnly plugin-local record refuses conservatively after restart without new persistence", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          text: { type: "string", maxLength: 200, writeOnly: true },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
      })
      const hash = manifestHash(own)
      const now = 1_800_000_000_000
      const input = { operation_id: "legacy-writeonly-key", target: "button", text: "legacy-secret" }
      const oldJournal = openExecutionJournal({ path, now: () => now })
      try {
        const old = oldJournal.beginDirect({
          authoritySource: "plugin-local",
          operationId: "legacy-writeonly-key",
          package: "demo",
          plugin: "demo",
          manifest: hash,
          previewMethod: "direct_write",
          commitMethod: "direct_write",
          capability: "demo.direct_write",
          consumer: "build",
          account: "default",
          principal: null,
          effects: ["irreversible"],
          input,
          inputSchema: schema,
        })
        assert.ok(old.ok && old.kind === "executing")
        if (!old.ok || old.kind !== "executing") return
        assert.equal(oldJournal.beginDispatch(old.claim).ok, true)
        assert.equal(oldJournal.complete(old.claim, { ok: true }).ok, true)
      } finally {
        oldJournal.close()
      }
      const journal = openExecutionJournal({ path, now: () => now })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({ input: schema, output: OK, run: async () => ((runs += 1), { ok: true }) }),
        { execution: { journal } },
      )
      try {
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute(input, context()),
          (error: unknown) => error instanceof Error && /PLAN_USED/.test(error.message) && !error.message.includes("legacy-writeonly-key") && !error.message.includes("legacy-secret"),
        )
        assert.equal(runs, 0)
        const db = new DatabaseSync(path)
        try {
          const rows = db.prepare("SELECT operation_id, state, result_json FROM executions").all() as { readonly operation_id: string; readonly state: string; readonly result_json: string | null }[]
          assert.equal(rows.length, 1)
          assert.equal(rows[0]!.operation_id, "legacy-writeonly-key")
          assert.equal(rows[0]!.state, "succeeded")
          assert.equal(rows[0]!.result_json, '{"ok":true}')
        } finally {
          db.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })
})


describe("plugin-local caller key privacy and legacy evidence", () => {
  test("mutated, malformed, ambiguous and failed legacy records refuse without dispatch or disclosure", async () => {
    await withTempJournal(async (path) => {
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: DIRECT_INPUT }
      })
      const hash = manifestHash(own)
      const now = 1_800_000_000_000
      const bindingOf = (operationId: string) => ({
        authoritySource: "plugin-local" as const,
        operationId,
        package: "demo",
        plugin: "demo",
        manifest: hash,
        previewMethod: "direct_write",
        commitMethod: "direct_write",
        capability: "demo.direct_write",
        consumer: "build",
        account: "default",
        principal: null,
        effects: ["irreversible"] as const,
      })
      const damagedKeys = ["damaged-null-op", "damaged-other-op", "damaged-null-source", "damaged-grant-jti", "damaged-bad-plan", "damaged-new-plan"]
      const ambiguousA = "ambiguous-key"
      const ambiguousB = "ambiguous-other"
      const failedKey = "legacy-failed-key"
      const uncertainAuthorityKey = "legacy-uncertain-authority"
      const oldJournal = openExecutionJournal({ path, now: () => now })
      try {
        for (const key of [...damagedKeys, ambiguousA, ambiguousB]) {
          const input = { operation_id: key, target: "button" }
          const begun = oldJournal.beginDirect({ ...bindingOf(key), input })
          assert.ok(begun.ok && begun.kind === "executing")
          if (!begun.ok || begun.kind !== "executing") return
          assert.equal(oldJournal.beginDispatch(begun.claim).ok, true)
          assert.equal(oldJournal.complete(begun.claim, { ok: true, damaged: true }).ok, true)
        }
        const failed = oldJournal.beginDirect({ ...bindingOf(failedKey), input: { operation_id: failedKey, target: "button" } })
        assert.ok(failed.ok && failed.kind === "executing")
        if (failed.ok && failed.kind === "executing") {
          assert.equal(oldJournal.fail(failed.claim, { code: "UNAVAILABLE", what: "provider failed" }, { dispatched: false }).ok, true)
        }
        const uncertainAuthority = oldJournal.beginDirect({ ...bindingOf(uncertainAuthorityKey), input: { operation_id: uncertainAuthorityKey, target: "button" } })
        assert.ok(uncertainAuthority.ok && uncertainAuthority.kind === "executing")
        if (uncertainAuthority.ok && uncertainAuthority.kind === "executing") {
          assert.equal(oldJournal.beginDispatch(uncertainAuthority.claim).ok, true)
          assert.equal(oldJournal.fail(uncertainAuthority.claim, { code: "UNAVAILABLE", what: "provider reply lost" }, { dispatched: true }).ok, true)
        }
      } finally {
        oldJournal.close()
      }
      const db = new DatabaseSync(path)
      try {
        db.prepare("UPDATE executions SET operation_id = NULL WHERE operation_id = ?").run("damaged-null-op")
        db.prepare("UPDATE executions SET operation_id = ? WHERE operation_id = ?").run("mutated-op-id", "damaged-other-op")
        db.prepare("UPDATE executions SET authority_source = NULL WHERE operation_id = ?").run("damaged-null-source")
        db.prepare("UPDATE executions SET grant_jti = ? WHERE operation_id = ?").run("unexpected-grant", "damaged-grant-jti")
        db.prepare("UPDATE executions SET plan_id = ? WHERE operation_id = ?").run("malformed-plan-id", "damaged-bad-plan")
        db.prepare("UPDATE executions SET plan_id = ? WHERE operation_id = ?").run(`direct:${"A".repeat(43)}`, "damaged-new-plan")
        db.prepare("UPDATE executions SET authority_source = NULL WHERE operation_id = ?").run(uncertainAuthorityKey)
        db.prepare("UPDATE executions SET operation_id = NULL WHERE operation_id = ?").run(ambiguousA)
        db.prepare("UPDATE executions SET operation_id = ? WHERE operation_id = ?").run(ambiguousA, ambiguousB)
      } finally {
        db.close()
      }

      const journal = openExecutionJournal({ path, now: () => now })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({ input: DIRECT_INPUT, output: OBJECT, run: async () => ((runs += 1), { ok: true, fresh: true }) }),
        { execution: { journal } },
      )
      try {
        const inputOf = (operation_id: string) => ({ operation_id, target: "button" })
        for (const key of [...damagedKeys, ambiguousA, uncertainAuthorityKey]) {
          await assert.rejects(
            h.tools.get("demo_direct_write")!.tool.execute(inputOf(key), context()),
            (error: unknown) => error instanceof Error && /PLAN_USED/.test(error.message) && !error.message.includes(key) && !error.message.includes("mutated-op-id") && !error.message.includes("damaged") && !error.message.includes("fresh"),
          )
        }
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute(inputOf(failedKey), context()),
          (error: unknown) => error instanceof Error && /PLAN_USED/.test(error.message) && /already failed/.test(error.message) && !error.message.includes(failedKey),
        )
        assert.equal(runs, 0)
        const checked = new DatabaseSync(path, { readOnly: true })
        try {
          const rows = checked.prepare("SELECT operation_id, state, result_json FROM executions").all() as { readonly operation_id: string | null; readonly state: string; readonly result_json: string | null }[]
          assert.equal(rows.length, 10)
          assert.equal(rows.filter((row) => row.state === "succeeded").length, 8)
          assert.equal(rows.filter((row) => row.state === "failed").length, 1)
          assert.equal(rows.filter((row) => row.state === "uncertain").length, 1)
          assert.ok(rows.every((row) => row.result_json === null || row.result_json.includes('"damaged":true')))
        } finally {
          checked.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("plugin-local caller key is private in free-form output, refusals and persisted rows", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const outputSchema = {
        type: "object",
        properties: { ok: { type: "boolean" }, receipt: { type: "string" } },
        required: ["ok"],
        additionalProperties: true,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({
          input: schema,
          output: outputSchema,
          run: async (input) => {
            runs += 1
            const operation = String(input["operation_id"])
            if (operation === "echo-caller-key-71") return { ok: true, receipt: `accepted ${operation}` }
            if (operation === "refuse-caller-key-72") {
              const { RegisterError: ErrorClass, refusal: makeRefusal } = await import("../src/register.ts")
              throw new ErrorClass(makeRefusal("PERMISSION_DENIED", `provider rejected ${operation}`, `Send ${operation} again.`))
            }
            if (operation === "property-caller-key-73") return { ok: true, [operation]: true }
            if (operation === "do") {
              const { RegisterError: ErrorClass, refusal: makeRefusal } = await import("../src/register.ts")
              throw new ErrorClass(makeRefusal("PERMISSION_DENIED", "the person declined", DECLINED_NEXT_STEP))
            }
            return { ok: true }
          },
        }),
        { execution: { journal } },
      )
      const echoKey = "echo-caller-key-71"
      const refusalKey = "refuse-caller-key-72"
      const propertyKey = "property-caller-key-73"
      try {
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: echoKey, target: "button" }, context()),
          (error: unknown) => error instanceof Error && /SCHEMA_VIOLATION/.test(error.message) && !error.message.includes(echoKey) && !error.message.includes("accepted"),
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: refusalKey, target: "button" }, context()),
          (error: unknown) => error instanceof Error && /PERMISSION_DENIED/.test(error.message) && !error.message.includes(refusalKey) && !error.message.includes("Send "),
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: propertyKey, target: "button" }, context()),
          (error: unknown) => error instanceof Error && /SCHEMA_VIOLATION/.test(error.message) && !error.message.includes(propertyKey),
        )
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "do", target: "button" }, context()),
          (error: unknown) => error instanceof Error && error.message.includes(DECLINED_NEXT_STEP.slice(0, 40)) && !error.message.includes("defredactedlt"),
        )
        for (const key of ["ok", "e"]) {
          assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ operation_id: key, target: "button" }, context())).output, { ok: true })
        }
        assert.equal(runs, 6)
        const checked = new DatabaseSync(path)
        try {
          const rows = checked.prepare("SELECT operation_id, state, result_json, failure_json FROM executions ORDER BY created_at").all() as { readonly operation_id: string; readonly state: string; readonly result_json: string | null; readonly failure_json: string | null }[]
          assert.equal(rows.length, 6)
          for (const row of rows) assert.match(row.operation_id, /^direct-op:local:sha256:[0-9a-f]{64}$/)
          for (const key of [echoKey, refusalKey, propertyKey]) {
            assert.equal(JSON.stringify(rows).includes(key), false)
          }
          assert.equal(rows.filter((row) => row.state === "succeeded").length, 2)
          assert.equal(rows.filter((row) => row.result_json === '{"ok":true}').length, 2)
          assert.equal(JSON.stringify(rows).includes("Send "), false)
          assert.equal(JSON.stringify(rows).includes("defredactedlt"), false)
        } finally {
          checked.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
      assert.equal(readFileSync(path).includes(echoKey), false)
      assert.equal(readFileSync(path).includes(refusalKey), false)
      assert.equal(readFileSync(path).includes(propertyKey), false)
    })
  })

  test("stored replay refuses old key-bearing results while safe invariant fields and single-character outputs pass", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
          text: { type: "string", maxLength: 200, writeOnly: true },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const outputSchema = {
        type: "object",
        properties: { ok: { type: "boolean" }, receipt: { type: "string" } },
        required: ["ok"],
        additionalProperties: false,
      } as const
      const ownTwo = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
        m.methods.direct_typed = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
      })
      const hash = manifestHash(ownTwo)
      const now = 1_800_000_000_000
      const opaqueKey = "opaque-replay-key-81"
      const opaqueOperationId = `direct-op:local:${digestValue({ domain: "plugin-local", key: opaqueKey })}`
      const legacyKey = "legacy-replay-key-82"
      const oldJournal = openExecutionJournal({ path, now: () => now })
      try {
        const opaque = oldJournal.beginDirect({
          authoritySource: "plugin-local",
          operationId: opaqueOperationId,
          package: "demo",
          plugin: "demo",
          manifest: hash,
          previewMethod: "direct_write",
          commitMethod: "direct_write",
          capability: "demo.direct_write",
          consumer: "build",
          account: "default",
          principal: null,
          effects: ["irreversible"],
          input: { operation_id: opaqueKey, target: "button" },
        })
        assert.ok(opaque.ok && opaque.kind === "executing")
        if (opaque.ok && opaque.kind === "executing") {
          assert.equal(oldJournal.beginDispatch(opaque.claim).ok, true)
          assert.equal(oldJournal.complete(opaque.claim, { ok: true, receipt: `old ${opaqueKey}` }).ok, true)
        }
        const legacy = oldJournal.beginDirect({
          authoritySource: "plugin-local",
          operationId: legacyKey,
          package: "demo",
          plugin: "demo",
          manifest: hash,
          previewMethod: "direct_write",
          commitMethod: "direct_write",
          capability: "demo.direct_write",
          consumer: "build",
          account: "default",
          principal: null,
          effects: ["irreversible"],
          input: { operation_id: legacyKey, target: "button" },
        })
        assert.ok(legacy.ok && legacy.kind === "executing")
        if (legacy.ok && legacy.kind === "executing") {
          assert.equal(oldJournal.beginDispatch(legacy.claim).ok, true)
          assert.equal(oldJournal.complete(legacy.claim, { ok: true, receipt: `old ${legacyKey}` }).ok, true)
        }
      } finally {
        oldJournal.close()
      }

      const journal = openExecutionJournal({ path, now: () => now })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const outputWithTrust = {
        type: "object",
        properties: {
          output: {
            type: "object",
            properties: { typed: { type: "boolean" }, redacted: { type: "boolean" }, characterCount: { type: "integer", minimum: 0 } },
            required: ["redacted"],
            additionalProperties: false,
          },
          trust: { type: "string", enum: ["untrusted"] },
        },
        required: ["output", "trust"],
        additionalProperties: false,
      } as const
      const writeHandlers = baseHandlers({
        input: schema,
        output: outputSchema,
        run: async () => ((runs += 1), { ok: true, receipt: "fresh" }),
      })
      const fullHandlers: Record<string, MethodHandler> = {
        ...writeHandlers,
        direct_typed: handler({
          description: "Direct typed.",
          input: schema,
          output: outputWithTrust,
          run: async (input) => {
            runs += 1
            const text = String(input["text"])
            return { output: { typed: true, redacted: false, characterCount: [...text].length }, trust: "untrusted" }
          },
        }),
      }
      const registration = await h.register(ownTwo, fullHandlers, { execution: { journal } })
      try {
        for (const key of [opaqueKey, legacyKey]) {
          await assert.rejects(
            h.tools.get("demo_direct_write")!.tool.execute({ operation_id: key, target: "button" }, context()),
            (error: unknown) => error instanceof Error && /PLAN_USED/.test(error.message) && !error.message.includes(key) && !error.message.includes("old "),
          )
        }
        assert.equal(runs, 0, "a key-bearing stored result is never replayed")
        assert.deepEqual((await h.tools.get("demo_direct_typed")!.tool.execute({ operation_id: "untrusted", target: "field", text: "e" }, context())).output, { output: { typed: true, redacted: false, characterCount: 1 }, trust: "untrusted" })
        assert.equal(runs, 1)
        const checked = new DatabaseSync(path)
        try {
          const rows = checked.prepare("SELECT operation_id, result_json FROM executions ORDER BY created_at").all() as { readonly operation_id: string; readonly result_json: string }[]
          assert.match(rows[0]!.operation_id, /^direct-op:local:sha256:[0-9a-f]{64}$/)
          assert.equal(rows[0]!.result_json.includes(opaqueKey), true)
          assert.match(rows[2]!.operation_id, /^direct-op:local:sha256:[0-9a-f]{64}$/)
          assert.notEqual(rows[2]!.operation_id, "untrusted")
        } finally {
          checked.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })
})


describe("durable intent identity and nested shortfall privacy", () => {
  test("damaged plan or operation columns are found by intent identity for old and current rows across accounts and reopen", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "optional", operationIdField: "operation_id", input: schema }
      })
      const hash = manifestHash(own)
      const now = 1_800_000_000_000
      const legacyBinding = (operationId: string) => ({
        authoritySource: "plugin-local" as const,
        operationId,
        package: "demo",
        plugin: "demo",
        manifest: hash,
        previewMethod: "direct_write",
        commitMethod: "direct_write",
        capability: "demo.direct_write",
        consumer: "build",
        account: "work",
        principal: null,
        effects: ["irreversible"] as const,
      })
      const legacyKeys = ["intent-legacy-null-both", "intent-legacy-intent-changed", "intent-legacy-null-op-account"]
      const currentKeys = ["intent-current-null-both", "intent-current-intent-changed", "intent-current-null-op-account", "intent-current-bad-plan"]
      const oldJournal = openExecutionJournal({ path, now: () => now })
      try {
        for (const key of legacyKeys) {
          const begun = oldJournal.beginDirect({ ...legacyBinding(key), input: { operation_id: key, target: "button" } })
          assert.ok(begun.ok && begun.kind === "executing")
          if (!begun.ok || begun.kind !== "executing") return
          assert.equal(oldJournal.beginDispatch(begun.claim).ok, true)
          assert.equal(oldJournal.complete(begun.claim, { ok: true, legacy: true }).ok, true)
        }
        for (const key of currentKeys) {
          const opaque = `direct-op:local:${digestValue({ domain: "plugin-local", key })}`
          const begun = oldJournal.beginDirect({ ...legacyBinding(opaque), input: { operation_id: key, target: "button" } })
          assert.ok(begun.ok && begun.kind === "executing")
          if (!begun.ok || begun.kind !== "executing") return
          assert.equal(oldJournal.beginDispatch(begun.claim).ok, true)
          assert.equal(oldJournal.complete(begun.claim, { ok: true, current: true }).ok, true)
        }
      } finally {
        oldJournal.close()
      }
      // Mutate each seeded row by its raw or derived operation identity.
      const db2 = new DatabaseSync(path)
      try {
        const mutate = (key: string, opaque: boolean, sql: string, ...params: (string | number | null)[]): void => {
          const operation = opaque ? `direct-op:local:${digestValue({ domain: "plugin-local", key })}` : key
          const row = db2.prepare("SELECT plan_id FROM executions WHERE operation_id = ?").get(operation) as { readonly plan_id: string } | undefined
          assert.ok(row, `seeded row exists for ${key}`)
          db2.prepare(sql).run(...params, row!.plan_id)
        }
        mutate("intent-legacy-null-both", false, "UPDATE executions SET operation_id = NULL, plan_id = ? WHERE plan_id = ?", "damaged-legacy-plan")
        mutate("intent-legacy-intent-changed", false, "UPDATE executions SET intent_json = json_set(intent_json, '$.operation_id', ?) WHERE plan_id = ?", "other-legacy-identity")
        mutate("intent-legacy-null-op-account", false, "UPDATE executions SET operation_id = NULL WHERE plan_id = ?")
        mutate("intent-current-null-both", true, "UPDATE executions SET operation_id = NULL, plan_id = ? WHERE plan_id = ?", "damaged-current-plan")
        mutate("intent-current-intent-changed", true, "UPDATE executions SET intent_json = json_set(intent_json, '$.operation_id', ?) WHERE plan_id = ?", "other-current-identity")
        mutate("intent-current-null-op-account", true, "UPDATE executions SET operation_id = NULL WHERE plan_id = ?")
        mutate("intent-current-bad-plan", true, "UPDATE executions SET plan_id = ? WHERE plan_id = ?", "malformed-current-plan")
      } finally {
        db2.close()
      }

      const journal = openExecutionJournal({ path, now: () => now })
      let runs = 0
      const h = makeHarness({
        hostExecution: null,
        authenticateInvocation: null,
        journal,
        options: { accounts: { work: {}, personal: {} } },
      })
      const registration = await h.register(
        own,
        baseHandlers({ input: schema, output: OBJECT, run: async () => ((runs += 1), { ok: true, fresh: true }) }),
        { execution: { journal } },
      )
      const call = (key: string, account: string) => h.tools.get("demo_direct_write")!.tool.execute({ account, operation_id: key, target: "button" }, context())
      try {
        for (const key of ["intent-legacy-null-both", "intent-legacy-intent-changed", "intent-current-null-both", "intent-current-intent-changed", "intent-current-bad-plan"]) {
          await assert.rejects(call(key, "work"), (error: unknown) =>
            error instanceof Error &&
            /PLAN_USED/.test(error.message) &&
            !error.message.includes(key) &&
            !error.message.includes("legacy") &&
            !error.message.includes("current") &&
            !error.message.includes("fresh") &&
            !error.message.includes("damaged"),
          )
        }
        for (const key of ["intent-legacy-null-op-account", "intent-current-null-op-account"]) {
          await assert.rejects(call(key, "personal"), (error: unknown) => error instanceof Error && /PERMISSION_DENIED/.test(error.message) && !error.message.includes(key))
        }
        assert.equal(runs, 0)
        assert.deepEqual((await call("fresh-independent-key", "work")).output, { ok: true, fresh: true })
        assert.equal(runs, 1, "an independent operation is not blocked by unrelated damaged rows")
        const checked = new DatabaseSync(path, { readOnly: true })
        try {
          const rows = checked.prepare("SELECT operation_id, state, result_json FROM executions ORDER BY created_at").all() as { readonly operation_id: string | null; readonly state: string; readonly result_json: string | null }[]
          assert.equal(rows.length, 8)
          assert.equal(rows.filter((row) => row.state === "succeeded").length, 8)
          assert.equal(rows.filter((row) => row.operation_id === null).length, 4)
          assert.equal(rows.filter((row) => row.result_json !== null && row.result_json.includes("fresh")).length, 1)
          assert.equal(JSON.stringify(rows).includes("fresh-independent-key"), false)
        } finally {
          checked.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("nested computed shortfall signIn property names are sanitised from RPC errors and stored failures", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
      })
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal, options: { access: "ask-changes" } })
      const key = "rpc-shortfall-key-91"
      const registration = await h.register(
        own,
        baseHandlers({
          input: schema,
          output: OBJECT,
          run: async (input) => {
            runs += 1
            const operation = String(input["operation_id"])
            const { RegisterError: ErrorClass, refusal: makeRefusal } = await import("../src/register.ts")
            throw new ErrorClass(
              makeRefusal("SCOPE_MISSING", "work cannot change a channel", "Sign in with write access.", {
                account: "work",
                shortfall: {
                  what: "Demo: change a channel",
                  fix: "sign_in",
                  signIn: {
                    [`url-${operation}`]: "https://example.invalid",
                    nested: { [`url-${operation}`]: true },
                    options: [{ [`url-${operation}`]: true }],
                  },
                },
              }),
            )
          },
        }),
        { execution: { journal } },
      )
      try {
        await assert.rejects(
          h.rpc.call("demo", "direct_write", { sessionID: "s1", input: { operation_id: key, target: "button" } }),
          (error: unknown) => {
            assert.ok(error instanceof RpcDeclaredFailure)
            assert.equal((error.data as { readonly code: string }).code, "SCOPE_MISSING")
            assert.equal(error.message.includes(key), false)
            const data = JSON.stringify(error.data)
            assert.equal(data.includes(key), false)
            assert.equal(data.includes("url-"), false)
            assert.equal(data.includes("shortfall"), false)
            return true
          },
        )
        assert.equal(runs, 1)
        const checked = new DatabaseSync(path)
        try {
          const row = checked.prepare("SELECT state, result_json, failure_json FROM executions").get() as { readonly state: string; readonly result_json: string | null; readonly failure_json: string | null }
          assert.equal(row.state, "uncertain")
          assert.equal(row.result_json, null)
          assert.equal(row.failure_json?.includes(key) ?? false, false)
          assert.equal(row.failure_json?.includes("url-") ?? false, false)
        } finally {
          checked.close()
        }
        await assert.rejects(
          h.rpc.call("demo", "direct_write", { sessionID: "s1", input: { operation_id: key, target: "button" } }),
          (error: unknown) => error instanceof Error && /PLAN_USED/.test(error.message) && !error.message.includes(key),
        )
        assert.equal(runs, 1)
      } finally {
        await registration.dispose()
        journal.close()
      }
      assert.equal(readFileSync(path).includes(key), false)
      assert.equal(readFileSync(path).includes("url-"), false)
    })
  })
})


describe("pre-validation privacy, raw-index safety and canonical intent evidence", () => {
  test("nested private property names are refused before invalid-output diagnostics can persist or expose them", async () => {
    await withTempJournal(async (path) => {
      const inputSchema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const outputSchema = {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          nested: { type: "object", additionalProperties: { type: "integer" } },
        },
        required: ["ok"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: inputSchema }
      })
      const key = "nested-invalid-key-31"
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({
          input: inputSchema,
          output: outputSchema,
          run: async (input) => ((runs += 1), { ok: true, nested: { [String(input["operation_id"])]: "not-an-integer" } }),
        }),
        { execution: { journal } },
      )
      try {
        await assert.rejects(
          h.tools.get("demo_direct_write")!.tool.execute({ operation_id: key, target: "button" }, context()),
          (error: unknown) =>
            error instanceof Error &&
            /SCHEMA_VIOLATION/.test(error.message) &&
            error.message.includes("private input value") &&
            !error.message.includes(key) &&
            !error.message.includes("nested-invalid"),
        )
        assert.equal(runs, 1)
        const checked = new DatabaseSync(path)
        try {
          const row = checked.prepare("SELECT state, result_json, failure_json FROM executions").get() as { readonly state: string; readonly result_json: string | null; readonly failure_json: string | null }
          assert.equal(row.state, "uncertain")
          assert.equal(row.result_json, null)
          assert.equal(row.failure_json?.includes(key) ?? false, false)
          assert.equal(JSON.stringify(row).includes(key), false)
        } finally {
          checked.close()
        }
        await assert.rejects(h.tools.get("demo_direct_write")!.tool.execute({ operation_id: key, target: "button" }, context()), /PLAN_USED/)
        assert.equal(runs, 1)
      } finally {
        await registration.dispose()
        journal.close()
      }
      assert.equal(readFileSync(path).includes(key), false)
    })
  })

  test("opening an old journal does not create a new durable plaintext copy of raw caller keys", async () => {
    await withTempJournal(async (path) => {
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: DIRECT_INPUT }
      })
      const hash = manifestHash(own)
      const key = "raw-key-no-index-copy-52"
      const oldJournal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      try {
        const begun = oldJournal.beginDirect({
          authoritySource: "plugin-local",
          operationId: key,
          package: "demo",
          plugin: "demo",
          manifest: hash,
          previewMethod: "direct_write",
          commitMethod: "direct_write",
          capability: "demo.direct_write",
          consumer: "build",
          account: "default",
          principal: null,
          effects: ["irreversible"],
          input: { operation_id: key, target: "button" },
        })
        assert.ok(begun.ok && begun.kind === "executing")
        if (begun.ok && begun.kind === "executing") {
          assert.equal(oldJournal.beginDispatch(begun.claim).ok, true)
          assert.equal(oldJournal.complete(begun.claim, { ok: true }).ok, true)
        }
      } finally {
        oldJournal.close()
      }
      // Simulate a prior on-disk layout without the new boolean suspect index and without the old key-bearing index.
      const pre = new DatabaseSync(path)
      try {
        pre.exec("DROP INDEX IF EXISTS executions_suspect_intent")
        pre.exec("DROP INDEX IF EXISTS executions_intent_operation_id")
      } finally {
        pre.close()
      }
      const countKey = (): number => {
        let count = 0
        for (const file of [path, `${path}-wal`, `${path}-shm`]) if (existsSync(file)) count += readFileSync(file).toString("latin1").split(key).length - 1
        return count
      }
      const before = countKey()
      const reopened = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      reopened.close()
      const after = countKey()
      assert.ok(before >= 3)
      assert.equal(after, before, "opening a journal adds no new durable copy of the raw caller key")
      const checked = new DatabaseSync(path, { readOnly: true })
      try {
        const indexes = checked.prepare("PRAGMA index_list(executions)").all() as { readonly name: string }[]
        assert.equal(indexes.some((index) => index.name === "executions_intent_operation_id"), false)
        assert.ok(indexes.some((index) => index.name === "executions_suspect_intent"))
      } finally {
        checked.close()
      }
      const live = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal: live })
      const registration = await h.register(
        own,
        baseHandlers({ input: DIRECT_INPUT, output: OBJECT, run: async () => ((runs += 1), { ok: true, fresh: true }) }),
        { execution: { journal: live } },
      )
      try {
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ operation_id: key, target: "button" }, context())).output, { ok: true })
        assert.equal(runs, 0, "the old success still replays from the indexed legacy identity")
      } finally {
        await registration.dispose()
        live.close()
      }
    })
  })

  test("duplicate, escaped, missing-grant and timestamp-corrupt intent evidence refuses old and current successes", async () => {
    await withTempJournal(async (path) => {
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: DIRECT_INPUT }
      })
      const hash = manifestHash(own)
      const now = 1_800_000_000_000
      const legacyKeys = [
        "intent-dup-legacy-a",
        "intent-dup-legacy-b",
        "intent-escaped-legacy",
        "intent-no-grant-legacy",
        "intent-old-time-legacy",
        "intent-nested-legacy",
        "intent-null-legacy",
        "intent-invalid-legacy",
        "intent-missing-op-legacy",
        "intent-both-changed-legacy",
        "intent-both-changed-dup-legacy",
        "intent-both-changed-escaped-legacy",
      ]
      const currentKeys = [
        "intent-dup-current-a",
        "intent-dup-current-b",
        "intent-no-grant-current",
        "intent-old-time-current",
        "intent-null-current",
        "intent-invalid-current",
        "intent-missing-op-current",
        "intent-both-changed-current",
      ]
      const bindingOf = (operationId: string) => ({
        authoritySource: "plugin-local" as const,
        operationId,
        package: "demo",
        plugin: "demo",
        manifest: hash,
        previewMethod: "direct_write",
        commitMethod: "direct_write",
        capability: "demo.direct_write",
        consumer: "build",
        account: "default",
        principal: null,
        effects: ["irreversible"] as const,
      })
      const oldJournal = openExecutionJournal({ path, now: () => now })
      try {
        for (const key of legacyKeys) {
          const begun = oldJournal.beginDirect({ ...bindingOf(key), input: { operation_id: key, target: "button" } })
          assert.ok(begun.ok && begun.kind === "executing")
          if (!begun.ok || begun.kind !== "executing") return
          assert.equal(oldJournal.beginDispatch(begun.claim).ok, true)
          assert.equal(oldJournal.complete(begun.claim, { ok: true, damaged: true }).ok, true)
        }
        for (const key of currentKeys) {
          const opaque = `direct-op:local:${digestValue({ domain: "plugin-local", key })}`
          const begun = oldJournal.beginDirect({ ...bindingOf(opaque), input: { operation_id: key, target: "button" } })
          assert.ok(begun.ok && begun.kind === "executing")
          if (!begun.ok || begun.kind !== "executing") return
          assert.equal(oldJournal.beginDispatch(begun.claim).ok, true)
          assert.equal(oldJournal.complete(begun.claim, { ok: true, damaged: true }).ok, true)
        }
      } finally {
        oldJournal.close()
      }
      const db = new DatabaseSync(path)
      try {
        const storedOperation = (operation: string): string =>
          currentKeys.includes(operation) ? `direct-op:local:${digestValue({ domain: "plugin-local", key: operation })}` : operation
        const getIntent = (operation: string): { readonly plan_id: string; readonly intent: string } => {
          const row = db.prepare("SELECT plan_id, intent_json FROM executions WHERE operation_id = ?").get(storedOperation(operation)) as { readonly plan_id: string; readonly intent_json: string }
          return { plan_id: row.plan_id, intent: row.intent_json }
        }
        const setIntent = (operation: string, intent: string): void => {
          const row = getIntent(operation)
          db.prepare("UPDATE executions SET intent_json = ? WHERE plan_id = ?").run(intent, row.plan_id)
        }
        for (const [operation, duplicate] of [
          ["intent-dup-legacy-a", "duplicate-value"],
          ["intent-dup-current-a", "duplicate-value"],
          ["intent-dup-legacy-b", "duplicate-same"],
          ["intent-dup-current-b", "duplicate-same"],
        ] as const) {
          const row = getIntent(operation)
          const escaped = JSON.stringify(storedOperation(operation)).slice(1, -1)
          const replacement =
            duplicate === "duplicate-value"
              ? `"operation_id":"different-identity","operation_id":"${escaped}"`
              : `"operation_id":"${escaped}","operation_id":"${escaped}"`
          setIntent(operation, row.intent.replace(`"operation_id":"${escaped}"`, replacement))
        }
        {
          const operation = "intent-escaped-legacy"
          const row = getIntent(operation)
          const escaped = JSON.stringify(storedOperation(operation)).slice(1, -1)
          const alternateKey = '"operation_\\u0069d"'
          setIntent(operation, row.intent.replace(`"operation_id":"${escaped}"`, `${alternateKey}:"different","operation_id":"${escaped}"`))
        }
        for (const operation of ["intent-no-grant-legacy", "intent-no-grant-current"]) {
          const row = getIntent(operation)
          const parsed = JSON.parse(row.intent) as Record<string, unknown>
          delete parsed["grant_jti"]
          setIntent(operation, canonicalJson(parsed))
        }
        for (const operation of ["intent-old-time-legacy", "intent-old-time-current"]) {
          const row = getIntent(operation)
          const parsed = JSON.parse(row.intent) as Record<string, unknown>
          parsed["at"] = Number(parsed["at"]) - 1
          setIntent(operation, canonicalJson(parsed))
        }
        {
          const operation = "intent-nested-legacy"
          const row = getIntent(operation)
          const parsed = JSON.parse(row.intent) as Record<string, unknown>
          parsed["nested"] = { duplicate: 1 }
          const corrupted = canonicalJson(parsed).replace('{"duplicate":1}', '{"duplicate":1,"duplicate":2}')
          setIntent(operation, corrupted)
        }
        for (const operation of ["intent-null-legacy", "intent-null-current"]) {
          const row = getIntent(operation)
          db.prepare("UPDATE executions SET intent_json = NULL WHERE plan_id = ?").run(row.plan_id)
        }
        for (const operation of ["intent-invalid-legacy", "intent-invalid-current"]) {
          const row = getIntent(operation)
          db.prepare("UPDATE executions SET intent_json = ? WHERE plan_id = ?").run("{not valid json", row.plan_id)
        }
        for (const operation of ["intent-missing-op-legacy", "intent-missing-op-current"]) {
          const row = getIntent(operation)
          const parsed = JSON.parse(row.intent) as Record<string, unknown>
          delete parsed["operation_id"]
          setIntent(operation, canonicalJson(parsed))
        }
        for (const [index, operation] of ["intent-both-changed-legacy", "intent-both-changed-current"].entries()) {
          const row = getIntent(operation)
          const changedPlan = `direct:${String(index).padStart(43, "z")}`
          db.prepare("UPDATE executions SET operation_id = ?, plan_id = ? WHERE plan_id = ?").run(`changed-${operation}`, changedPlan, row.plan_id)
        }
        {
          const operation = "intent-both-changed-dup-legacy"
          const row = getIntent(operation)
          const escaped = JSON.stringify(operation).slice(1, -1)
          const changed = "changed-first-identity"
          const intent = row.intent.replace(
            `"operation_id":"${escaped}"`,
            `"operation_id":"${changed}","operation_id":"${escaped}"`,
          )
          const changedPlan = `direct:${"y".repeat(43)}`
          db.prepare("UPDATE executions SET operation_id = ?, plan_id = ?, intent_json = ? WHERE plan_id = ?").run(changed, changedPlan, intent, row.plan_id)
        }
        {
          const operation = "intent-both-changed-escaped-legacy"
          const row = getIntent(operation)
          const escaped = JSON.stringify(operation).slice(1, -1)
          const changed = "changed-escaped-identity"
          const intent = row.intent.replace(
            `"operation_id":"${escaped}"`,
            `"operation_\\u0069d":"${changed}","operation_id":"${escaped}"`,
          )
          const changedPlan = `direct:${"x".repeat(43)}`
          db.prepare("UPDATE executions SET operation_id = ?, plan_id = ?, intent_json = ? WHERE plan_id = ?").run(changed, changedPlan, intent, row.plan_id)
        }
      } finally {
        db.close()
      }

      const journal = openExecutionJournal({ path, now: () => now })
      let runs = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({ input: DIRECT_INPUT, output: OBJECT, run: async () => ((runs += 1), { ok: true, fresh: true }) }),
        { execution: { journal } },
      )
      try {
        for (const key of [...legacyKeys, ...currentKeys]) {
          await assert.rejects(
            h.tools.get("demo_direct_write")!.tool.execute({ operation_id: key, target: "button" }, context()),
            (error: unknown) =>
              error instanceof Error &&
              /PLAN_USED/.test(error.message) &&
              !error.message.includes(key) &&
              !error.message.includes("damaged") &&
              !error.message.includes("fresh"),
          )
        }
        assert.equal(runs, 0)
        assert.deepEqual((await h.tools.get("demo_direct_write")!.tool.execute({ operation_id: "clean-independent-key", target: "button" }, context())).output, { ok: true, fresh: true })
        assert.equal(runs, 1)
        const checked = new DatabaseSync(path, { readOnly: true })
        try {
          const rows = checked.prepare("SELECT operation_id, state, result_json FROM executions").all() as { readonly operation_id: string | null; readonly state: string; readonly result_json: string | null }[]
          assert.equal(rows.length, legacyKeys.length + currentKeys.length + 1)
          assert.equal(rows.filter((row) => row.result_json !== null && row.result_json.includes("fresh")).length, 1)
        } finally {
          checked.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })
})

describe("canonical suspect fallback and single normalised output privacy", () => {
  test("duplicate null-first and whitespace-hidden intent identities refuse cross-account retries for legacy and opaque rows", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "optional", operationIdField: "operation_id", input: schema }
      })
      const hash = manifestHash(own)
      const now = 1_800_000_000_000
      const bindingOf = (operationId: string) => ({
        authoritySource: "plugin-local" as const,
        operationId,
        package: "demo",
        plugin: "demo",
        manifest: hash,
        previewMethod: "direct_write",
        commitMethod: "direct_write",
        capability: "demo.direct_write",
        consumer: "build",
        account: "work",
        principal: null,
        effects: ["irreversible"] as const,
      })
      const cases = [
        { key: "null-first-legacy-key-77", current: false, kind: "null-first" as const },
        { key: "null-first-current-key-78", current: true, kind: "null-first" as const },
        { key: "whitespace-dup-legacy-key-79", current: false, kind: "whitespace" as const },
        { key: "whitespace-dup-current-key-80", current: true, kind: "whitespace" as const },
      ]
      const storedOperation = (row: (typeof cases)[number]): string =>
        row.current ? `direct-op:local:${digestValue({ domain: "plugin-local", key: row.key })}` : row.key
      const oldJournal = openExecutionJournal({ path, now: () => now })
      try {
        for (const row of cases) {
          const operation = storedOperation(row)
          const begun = oldJournal.beginDirect({ ...bindingOf(operation), input: { operation_id: row.key, target: "button" } })
          assert.ok(begun.ok && begun.kind === "executing")
          if (!begun.ok || begun.kind !== "executing") return
          assert.equal(oldJournal.beginDispatch(begun.claim).ok, true)
          assert.equal(oldJournal.complete(begun.claim, { ok: true, seeded: row.kind }).ok, true)
        }
      } finally {
        oldJournal.close()
      }
      const db = new DatabaseSync(path)
      try {
        for (const row of cases) {
          const operation = storedOperation(row)
          const stored = db.prepare("SELECT plan_id, intent_json FROM executions WHERE operation_id = ?").get(operation) as { readonly plan_id: string; readonly intent_json: string }
          const escaped = JSON.stringify(operation).slice(1, -1)
          if (row.kind === "null-first") {
            const intent = stored.intent_json.replace(`"operation_id":"${escaped}"`, `"operation_id":null,"operation_id":"${escaped}"`)
            db.prepare("UPDATE executions SET operation_id = NULL, intent_json = ? WHERE plan_id = ?").run(intent, stored.plan_id)
          } else {
            const damaged = `damaged-first-${row.key}`
            const intent = stored.intent_json.replace(`"operation_id":"${escaped}"`, `"operation_id" : "${damaged}","operation_id":"${escaped}"`)
            db.prepare("UPDATE executions SET operation_id = ?, intent_json = ? WHERE plan_id = ?").run(damaged, intent, stored.plan_id)
          }
        }
        // Simulate the previous revision's stale partial-index definition; reopening must replace it.
        db.exec("DROP INDEX IF EXISTS executions_suspect_intent")
        db.exec(`CREATE INDEX executions_suspect_intent ON executions(CASE WHEN json_extract(intent_json, '$.operation_id') IS NOT NULL AND (operation_id IS NULL OR operation_id != json_extract(intent_json, '$.operation_id') OR plan_id NOT LIKE 'direct:%' OR length(plan_id) NOT IN (43, 50) OR instr(intent_json, '"operation_id":') = 0 OR length(intent_json) - length(replace(intent_json, '"operation_id":', '')) != length('"operation_id":') OR instr(intent_json, '\\u') > 0) THEN 1 END) WHERE intent_json IS NOT NULL AND json_valid(intent_json)`)
      } finally {
        db.close()
      }

      const journal = openExecutionJournal({ path, now: () => now })
      let dispatches = 0
      const h = makeHarness({
        hostExecution: null,
        authenticateInvocation: null,
        journal,
        options: { accounts: { work: {}, personal: {} } },
      })
      const registration = await h.register(
        own,
        baseHandlers({ input: schema, output: OBJECT, run: async () => ((dispatches += 1), { ok: true, fresh: true }) }),
        { execution: { journal } },
      )
      const call = (key: string, account: string) => h.tools.get("demo_direct_write")!.tool.execute({ account, operation_id: key, target: "button" }, context())
      try {
        for (const row of cases) {
          await assert.rejects(
            call(row.key, "personal"),
            (error: unknown) =>
              error instanceof Error &&
              /PERMISSION_DENIED/.test(error.message) &&
              !error.message.includes(row.key) &&
              !error.message.includes("seeded") &&
              !error.message.includes("fresh"),
          )
          await assert.rejects(
            call(row.key, "work"),
            (error: unknown) =>
              error instanceof Error &&
              /PLAN_USED/.test(error.message) &&
              !error.message.includes(row.key) &&
              !error.message.includes("seeded") &&
              !error.message.includes("fresh"),
          )
        }
        assert.equal(dispatches, 0, "damaged evidence never dispatched on either account")
        const checked = new DatabaseSync(path)
        try {
          const rows = checked.prepare("SELECT state, result_json FROM executions ORDER BY created_at").all() as { readonly state: string; readonly result_json: string | null }[]
          assert.equal(rows.length, cases.length)
          assert.equal(rows.every((row) => row.state === "succeeded"), true)
          assert.equal(rows.filter((row) => row.result_json?.includes("fresh") ?? false).length, 0)
          const indexSql = checked.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'executions_suspect_intent'").get() as { readonly sql: string }
          assert.ok(indexSql.sql.includes("json_object"))
          assert.equal(indexSql.sql.includes("null-first"), false)
          assert.equal(indexSql.sql.includes("whitespace"), false)
        } finally {
          checked.close()
        }
        assert.deepEqual((await call("fresh-independent-personal-key", "personal")).output, { ok: true, fresh: true })
        assert.equal(dispatches, 1, "an unrelated operation remains independent")
        const after = new DatabaseSync(path, { readOnly: true })
        try {
          const rows = after.prepare("SELECT operation_id, state, result_json FROM executions ORDER BY created_at").all() as { readonly operation_id: string | null; readonly state: string; readonly result_json: string | null }[]
          assert.equal(rows.length, cases.length + 1)
          assert.equal(rows.filter((row) => row.result_json?.includes("fresh") ?? false).length, 1)
        } finally {
          after.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("usage, toJSON, throwing and changing accessors are checked before validation on one normalised full output", async () => {
    await withTempJournal(async (path) => {
      const inputSchema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const outputSchema = {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          usage: { type: "object", properties: {}, additionalProperties: { type: "integer" } },
          nested: { type: "object", properties: {}, additionalProperties: { type: "integer" } },
        },
        required: ["ok"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: inputSchema }
      })
      const keyUsage = "usage-nested-invalid-key-81"
      const keyToJson = "toJSON-nested-invalid-key-82"
      const keyChangingGetter = "changing-getter-key-83"
      const keyChangingToJson = "changing-toJSON-key-84"
      const keyThrowingGetter = "throwing-getter-key-85"
      const keyThrowingToJson = "throwing-toJSON-key-86"
      const refusalKeys = [keyUsage, keyToJson, keyThrowingGetter, keyThrowingToJson] as const
      const successKeys = [keyChangingGetter, keyChangingToJson] as const
      let gets = 0
      let toJsonCalls = 0
      let dispatches = 0
      const journal = openExecutionJournal({ path, now: () => 1_800_000_000_000 })
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({
          input: inputSchema,
          output: outputSchema,
          run: async (input) => {
            dispatches += 1
            const key = String(input["operation_id"])
            if (key === keyUsage) return { ok: true, usage: { [key]: "not-an-integer" } }
            if (key === keyToJson) {
              return {
                ok: true,
                toJSON: () => ({ ok: true, nested: { [key]: "not-an-integer" } }),
              }
            }
            if (key === keyChangingGetter) {
              const result: Record<string, unknown> = { ok: true }
              Object.defineProperty(result, "nested", {
                enumerable: true,
                configurable: true,
                get() {
                  gets += 1
                  return gets === 1 ? {} : { [key]: "not-an-integer" }
                },
              })
              return result
            }
            if (key === keyChangingToJson) {
              return {
                toJSON() {
                  toJsonCalls += 1
                  return toJsonCalls === 1 ? { ok: true } : { ok: true, nested: { [key]: "not-an-integer" } }
                },
              }
            }
            if (key === keyThrowingGetter) {
              const result: Record<string, unknown> = { ok: true }
              Object.defineProperty(result, "nested", {
                enumerable: true,
                configurable: true,
                get() {
                  throw new Error(`getter failed with ${key}`)
                },
              })
              return result
            }
            if (key === keyThrowingToJson) {
              return {
                ok: true,
                toJSON() {
                  throw new Error(`toJSON failed with ${key}`)
                },
              }
            }
            return { ok: true }
          },
        }),
        { execution: { journal } },
      )
      const call = (key: string) => h.tools.get("demo_direct_write")!.tool.execute({ operation_id: key, target: "button" }, context())
      const opaque = (key: string): string => `direct-op:local:${digestValue({ domain: "plugin-local", key })}`
      const rowOf = (key: string): { readonly state: string; readonly result_json: string | null; readonly failure_json: string | null } => {
        const checked = new DatabaseSync(path)
        try {
          return checked.prepare("SELECT state, result_json, failure_json FROM executions WHERE operation_id = ?").get(opaque(key)) as { readonly state: string; readonly result_json: string | null; readonly failure_json: string | null }
        } finally {
          checked.close()
        }
      }
      try {
        for (const key of refusalKeys) {
          await assert.rejects(
            call(key),
            (error: unknown) =>
              error instanceof Error &&
              /SCHEMA_VIOLATION/.test(error.message) &&
              !error.message.includes(key) &&
              !error.message.includes("not-an-integer"),
          )
          const row = rowOf(key)
          assert.equal(row.state, "uncertain")
          assert.equal(row.result_json, null)
          assert.equal(row.failure_json?.includes(key) ?? false, false)
          assert.equal(journalFilesContain(path, key), false, `retained journal bytes do not contain ${key}`)
        }
        assert.deepEqual((await call(keyChangingGetter)).output, { ok: true, nested: {} })
        assert.equal(gets, 1, "the changing getter ran once for both privacy and validation")
        assert.deepEqual((await call(keyChangingToJson)).output, { ok: true })
        assert.equal(toJsonCalls, 1, "the changing toJSON ran once for both privacy and validation")
        for (const key of successKeys) {
          const row = rowOf(key)
          assert.equal(row.state, "succeeded")
          assert.equal(row.result_json?.includes(key) ?? false, false)
          assert.equal(row.failure_json, null)
          assert.equal(journalFilesContain(path, key), false)
        }
        assert.equal(dispatches, refusalKeys.length + successKeys.length)
        for (const key of refusalKeys) {
          await assert.rejects(call(key), (error: unknown) => error instanceof Error && /PLAN_USED/.test(error.message) && !error.message.includes(key))
        }
        assert.deepEqual((await call(keyChangingGetter)).output, { ok: true, nested: {} })
        assert.deepEqual((await call(keyChangingToJson)).output, { ok: true })
        assert.equal(dispatches, refusalKeys.length + successKeys.length, "retries and replays dispatched nothing new")
        for (const key of [...refusalKeys, ...successKeys]) assert.equal(journalFilesContain(path, key), false)
      } finally {
        await registration.dispose()
        journal.close()
      }
      for (const key of [...refusalKeys, ...successKeys]) {
        assert.equal(journalFilesContain(path, key), false, `closed journal files do not contain ${key}`)
      }
    })
  })

  test("non-finite, malformed, escaped, trailing and deep non-identity corruption still recovers identities without dispatch", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "optional", operationIdField: "operation_id", input: schema }
      })
      const hash = manifestHash(own)
      const now = 1_800_000_000_000
      const bindingOf = (operationId: string) => ({
        authoritySource: "plugin-local" as const,
        operationId,
        package: "demo",
        plugin: "demo",
        manifest: hash,
        previewMethod: "direct_write",
        commitMethod: "direct_write",
        capability: "demo.direct_write",
        consumer: "build",
        account: "work",
        principal: null,
        effects: ["irreversible"] as const,
      })
      const variants = [
        "overflow-prefix",
        "overflow-suffix",
        "overflow-nested",
        "malformed-number",
        "trailing-text",
        "missing-brace",
        "escaped-structure",
        "deep-nesting",
        "broken-string",
        "broken-unicode",
        "control-string",
        "control-nested",
        "broken-nested",
        "broken-key",
        "lost-colon",
        "extra-comma",
        "broken-prefix",
        "broken-root",
        "escaped-after-damage",
        "broken-prior-id",
        "extra-brace-before-op",
        "extra-brace-after-comma",
        "missing-effects-bracket",
        "wrong-effects-brace",
        "wrong-root-delimiter",
        "trailing-brace",
        "scalar-null-adjacent-op",
        "scalar-question-adjacent-op",
        "scalar-true-adjacent-op",
        "scalar-number-adjacent-op",
        "scalar-invalid-number-adjacent-op",
        "scalar-garbage-adjacent-op",
        "missing-comma-before-op",
      ] as const
      const rows = variants.flatMap((variant, index) =>
        [false, true].map((current) => ({
          variant,
          current,
          key: `corrupt-${variant}-${current ? "current" : "legacy"}-key-${index}`,
        })),
      )
      const storedOperation = (row: (typeof rows)[number]): string =>
        row.current ? `direct-op:local:${digestValue({ domain: "plugin-local", key: row.key })}` : row.key
      const oldJournal = openExecutionJournal({ path, now: () => now })
      try {
        for (const row of rows) {
          const operation = storedOperation(row)
          const begun = oldJournal.beginDirect({ ...bindingOf(operation), input: { operation_id: row.key, target: "button" } })
          assert.ok(begun.ok && begun.kind === "executing")
          if (!begun.ok || begun.kind !== "executing") return
          assert.equal(oldJournal.beginDispatch(begun.claim).ok, true)
          assert.equal(oldJournal.complete(begun.claim, { ok: true, seeded: row.variant }).ok, true)
        }
      } finally {
        oldJournal.close()
      }
      const db = new DatabaseSync(path)
      try {
        for (const row of rows) {
          const operation = storedOperation(row)
          const stored = db.prepare("SELECT plan_id, intent_json FROM executions WHERE operation_id = ?").get(operation) as { readonly plan_id: string; readonly intent_json: string }
          const escaped = JSON.stringify(operation).slice(1, -1)
          const opToken = `"operation_id":"${escaped}"`
          const atToken = `"at":${now}`
          const backslash = String.fromCharCode(92)
          const tail = stored.intent_json.slice(1)
          let intent: string
          switch (row.variant) {
            case "overflow-prefix":
              intent = stored.intent_json.replace(atToken, `"at":1e999`)
              break
            case "overflow-suffix":
              intent = stored.intent_json.replace(opToken, `${opToken},"extra":1e999`)
              break
            case "overflow-nested":
              intent = stored.intent_json.replace(opToken, `"nested":{"inner":[1e999]},${opToken}`)
              break
            case "malformed-number":
              intent = stored.intent_json.replace(atToken, `"at":01`)
              break
            case "trailing-text":
              intent = `${stored.intent_json} trailing text`
              break
            case "missing-brace":
              intent = stored.intent_json.slice(0, -1)
              break
            case "escaped-structure": {
              const escapedKey = `"operation_${backslash}u0069d"`
              const escapedValue = `${backslash}u${operation.charCodeAt(0).toString(16).padStart(4, "0")}${escaped.slice(1)}`
              intent = stored.intent_json.replace(opToken, `${escapedKey}:"${escapedValue}"`)
              break
            }
            case "deep-nesting":
              intent = stored.intent_json.replace('"effects":["irreversible"]', `"effects":[${"[".repeat(2500)}${"]".repeat(2500)}]`)
              break
            case "broken-string":
              intent = `{"capability":"bad${backslash}q",${tail}`
              break
            case "broken-unicode":
              intent = `{"capability":"bad${backslash}u3X40",${tail}`
              break
            case "control-string":
              intent = `{"capability":"a${String.fromCharCode(1)}b",${tail}`
              break
            case "control-nested":
              intent = `{"effects":[{"field":"a${String.fromCharCode(10)}b"}],${tail}`
              break
            case "broken-nested":
              intent = `{"effects":[{"field":"bad${backslash}q"}],${tail}`
              break
            case "broken-key":
              intent = `{"ba${backslash}qd":"here",${tail}`
              break
            case "lost-colon":
              intent = `{"at" 100,${tail}`
              break
            case "extra-comma":
              intent = `{,${tail}`
              break
            case "broken-prefix":
              intent = `!${stored.intent_json}`
              break
            case "broken-root":
              intent = tail
              break
            case "escaped-after-damage":
              intent = `{"effects":["bad${backslash}q"],${tail.replace('"operation_id"', `"operati${backslash}u006fn_id"`)}`
              break
            case "broken-prior-id":
              intent = `{"operation_id":"bad${backslash}q",${tail}`
              break
            case "extra-brace-before-op":
              intent = stored.intent_json.replace(',"operation_id"', '},"operation_id"')
              break
            case "extra-brace-after-comma":
              intent = stored.intent_json.replace('"operation_id"', '}"operation_id"')
              break
            case "missing-effects-bracket":
              intent = stored.intent_json.replace('"effects":["irreversible"]', '"effects":["irreversible"')
              break
            case "wrong-effects-brace":
              intent = stored.intent_json.replace('"effects":["irreversible"]', '"effects":["irreversible"}')
              break
            case "wrong-root-delimiter":
              intent = `${stored.intent_json.slice(0, -1)}]`
              break
            case "trailing-brace":
              intent = `${stored.intent_json}}`
              break
            case "scalar-null-adjacent-op":
              intent = stored.intent_json.replace('"method":"direct_write","operation_id":', '"method":null"operation_id":')
              break
            case "scalar-question-adjacent-op":
              intent = stored.intent_json.replace('"method":"direct_write","operation_id":', '"method":?"operation_id":')
              break
            case "scalar-true-adjacent-op":
              intent = stored.intent_json.replace('"method":"direct_write","operation_id":', '"method":true"operation_id":')
              break
            case "scalar-number-adjacent-op":
              intent = stored.intent_json.replace('"method":"direct_write","operation_id":', '"method":123"operation_id":')
              break
            case "scalar-invalid-number-adjacent-op":
              intent = stored.intent_json.replace('"method":"direct_write","operation_id":', '"method":1.2.3"operation_id":')
              break
            case "scalar-garbage-adjacent-op":
              intent = stored.intent_json.replace('"method":"direct_write","operation_id":', '"method":nullx"operation_id":')
              break
            case "missing-comma-before-op":
              intent = stored.intent_json.replace('"method":"direct_write","operation_id":', '"method":"direct_write""operation_id":')
              break
          }
          if (row.current) {
            db.prepare("UPDATE executions SET operation_id = ?, intent_json = ? WHERE plan_id = ?").run(`damaged-${row.key}`, intent, stored.plan_id)
          } else {
            db.prepare("UPDATE executions SET operation_id = NULL, intent_json = ? WHERE plan_id = ?").run(intent, stored.plan_id)
          }
        }
        // Simulate the previous revision's stale partial index, which missed invalid JSON and non-canonical overflow rows.
        db.exec("DROP INDEX IF EXISTS executions_suspect_intent")
        db.exec("CREATE INDEX executions_suspect_intent ON executions(CASE WHEN 0 THEN 1 END) WHERE intent_json IS NOT NULL AND json_valid(intent_json)")
      } finally {
        db.close()
      }

      const journal = openExecutionJournal({ path, now: () => now })
      let dispatches = 0
      const h = makeHarness({
        hostExecution: null,
        authenticateInvocation: null,
        journal,
        options: { accounts: { work: {}, personal: {} } },
      })
      const registration = await h.register(
        own,
        baseHandlers({ input: schema, output: OBJECT, run: async () => ((dispatches += 1), { ok: true, fresh: true }) }),
        { execution: { journal } },
      )
      const call = (key: string, account: string) => h.tools.get("demo_direct_write")!.tool.execute({ account, operation_id: key, target: "button" }, context())
      try {
        for (const row of rows) {
          await assert.rejects(
            call(row.key, "personal"),
            (error: unknown) =>
              error instanceof Error &&
              /PERMISSION_DENIED/.test(error.message) &&
              !error.message.includes(row.key) &&
              !error.message.includes("seeded") &&
              !error.message.includes("fresh"),
          )
          await assert.rejects(
            call(row.key, "work"),
            (error: unknown) =>
              error instanceof Error &&
              /PLAN_USED/.test(error.message) &&
              !error.message.includes(row.key) &&
              !error.message.includes("seeded") &&
              !error.message.includes("fresh"),
          )
        }
        assert.equal(dispatches, 0, "corrupt non-identity fields never allowed redispatch or replay")
        const checked = new DatabaseSync(path, { readOnly: true })
        try {
          const stored = checked.prepare("SELECT state, result_json FROM executions ORDER BY created_at").all() as { readonly state: string; readonly result_json: string | null }[]
          assert.equal(stored.length, rows.length)
          assert.equal(stored.every((entry) => entry.state === "succeeded"), true)
          assert.equal(stored.filter((entry) => entry.result_json?.includes("fresh") ?? false).length, 0)
        } finally {
          checked.close()
        }
        assert.deepEqual((await call("fresh-independent-corrupt-key", "personal")).output, { ok: true, fresh: true })
        assert.equal(dispatches, 1, "independent operations remain unaffected")
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })

  test("nested metadata operation_id in readable suspect rows does not block independent replay or fresh dispatch", async () => {
    await withTempJournal(async (path) => {
      const schema = {
        type: "object",
        properties: {
          operation_id: { type: "string", minLength: 1, maxLength: 200 },
          target: { type: "string", minLength: 1, maxLength: 100 },
        },
        required: ["target"],
        additionalProperties: false,
      } as const
      const own = value((m) => {
        m.methods.direct_write = { class: "write", accounts: "none", operationIdField: "operation_id", input: schema }
      })
      const hash = manifestHash(own)
      const now = 1_800_000_000_000
      const bindingOf = (operationId: string) => ({
        authoritySource: "plugin-local" as const,
        operationId,
        package: "demo",
        plugin: "demo",
        manifest: hash,
        previewMethod: "direct_write",
        commitMethod: "direct_write",
        capability: "demo.direct_write",
        consumer: "build",
        account: "default",
        principal: null,
        effects: ["irreversible"] as const,
      })
      const forms = [false, true].map((current) => ({
        current,
        label: current ? "current" : "legacy",
        keyA: `nested-replay-target-${current ? "current" : "legacy"}-key-101`,
        keyB: `nested-object-holder-${current ? "current" : "legacy"}-key-102`,
        keyC: `nested-array-holder-${current ? "current" : "legacy"}-key-103`,
        freshKey: `nested-fresh-target-${current ? "current" : "legacy"}-key-104`,
      }))
      const storedOperation = (key: string, current: boolean): string =>
        current ? `direct-op:local:${digestValue({ domain: "plugin-local", key })}` : key
      const oldJournal = openExecutionJournal({ path, now: () => now })
      try {
        for (const form of forms) {
          for (const [key, result] of [
            [form.keyA, { ok: true, which: `replay-${form.label}` }],
            [form.keyB, { ok: true, which: "holder-object" }],
            [form.keyC, { ok: true, which: "holder-array" }],
          ] as const) {
            const operation = storedOperation(key, form.current)
            const begun = oldJournal.beginDirect({ ...bindingOf(operation), input: { operation_id: key, target: "button" } })
            assert.ok(begun.ok && begun.kind === "executing")
            if (!begun.ok || begun.kind !== "executing") return
            assert.equal(oldJournal.beginDispatch(begun.claim).ok, true)
            assert.equal(oldJournal.complete(begun.claim, result).ok, true)
          }
        }
      } finally {
        oldJournal.close()
      }
      const db = new DatabaseSync(path)
      try {
        for (const form of forms) {
          const holderB = storedOperation(form.keyB, form.current)
          const rowB = db.prepare("SELECT plan_id, intent_json FROM executions WHERE operation_id = ?").get(holderB) as { readonly plan_id: string; readonly intent_json: string }
          const targetA = JSON.stringify(storedOperation(form.keyA, form.current))
          const nestedObject = `${rowB.intent_json.slice(0, -1)},"metadata":{"operation_id":${targetA}}}`
          db.prepare("UPDATE executions SET intent_json = ? WHERE plan_id = ?").run(nestedObject, rowB.plan_id)

          const holderC = storedOperation(form.keyC, form.current)
          const rowC = db.prepare("SELECT plan_id, intent_json FROM executions WHERE operation_id = ?").get(holderC) as { readonly plan_id: string; readonly intent_json: string }
          const targetFresh = JSON.stringify(storedOperation(form.freshKey, form.current))
          const nestedArray = `${rowC.intent_json.slice(0, -1)},"metadata":[{"operation_id":${targetFresh}}]}`
          db.prepare("UPDATE executions SET intent_json = ? WHERE plan_id = ?").run(nestedArray, rowC.plan_id)
        }
      } finally {
        db.close()
      }

      const journal = openExecutionJournal({ path, now: () => now })
      let dispatches = 0
      const h = makeHarness({ hostExecution: null, authenticateInvocation: null, journal })
      const registration = await h.register(
        own,
        baseHandlers({ input: schema, output: OBJECT, run: async () => ((dispatches += 1), { ok: true, fresh: true }) }),
        { execution: { journal } },
      )
      const call = (key: string) => h.tools.get("demo_direct_write")!.tool.execute({ operation_id: key, target: "button" }, context())
      try {
        let expectedDispatches = 0
        for (const form of forms) {
          assert.deepEqual((await call(form.keyA)).output, { ok: true, which: `replay-${form.label}` })
          assert.equal(dispatches, expectedDispatches, "independent readable success replayed despite nested metadata")
          await assert.rejects(
            call(form.keyB),
            (error: unknown) =>
              error instanceof Error &&
              /PLAN_USED/.test(error.message) &&
              !error.message.includes(form.keyB) &&
              !error.message.includes("holder-object"),
          )
          assert.equal(dispatches, expectedDispatches, "the row's own damaged identity is still refused, not replayed")
          assert.deepEqual((await call(form.freshKey)).output, { ok: true, fresh: true })
          expectedDispatches += 1
          assert.equal(dispatches, expectedDispatches, "fresh invocation dispatches exactly once per independent form")
        }
        const checked = new DatabaseSync(path, { readOnly: true })
        try {
          const rows = checked.prepare("SELECT state, result_json FROM executions ORDER BY created_at").all() as { readonly state: string; readonly result_json: string | null }[]
          assert.equal(rows.length, forms.length * 3 + forms.length)
          assert.equal(rows.filter((row) => row.result_json?.includes("fresh") ?? false).length, forms.length)
        } finally {
          checked.close()
        }
      } finally {
        await registration.dispose()
        journal.close()
      }
    })
  })
})
