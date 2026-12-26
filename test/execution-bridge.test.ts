import assert from "node:assert/strict"
import { cpSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { checkManifest } from "../src/manifest.ts"
import type { HandlerTable } from "../src/register.ts"
import { makeHarness } from "./support/register-context.ts"
import { manifest } from "./support/manifest.ts"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const
const OK = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false } as const
const SENT = { type: "object", properties: { sent: { type: "boolean" } }, required: ["sent"], additionalProperties: false } as const
const OBJECT = { type: "object", additionalProperties: true } as const

test("two bundled library copies join through the bundle-specific host registration factory without a public symbol", async () => {
  const directory = mkdtempSync(join(tmpdir(), "plugin-contract-two-bundles-"))
  try {
    cpSync(join(root, "dist"), join(directory, "host", "dist"), { recursive: true })
    cpSync(join(root, "dist"), join(directory, "plugin", "dist"), { recursive: true })
    const hostLib = (await import(pathToFileURL(join(directory, "host", "dist", "execution.js")).href)) as typeof import("../src/execution.ts")
    const pluginLib = (await import(pathToFileURL(join(directory, "plugin", "dist", "register.js")).href)) as typeof import("../src/register.ts")

    const journal = hostLib.openExecutionJournal({ path: join(directory, "shared.sqlite") })
    try {
      const provider = hostLib.createHostExecution({
        journal,
        authorize(request) {
          return {
            operationId: `op:bundle:${request.method}:${request.planId ?? "call"}`,
            package: request.package,
            principal: { actor: { kind: "person", id: "person:ana" } },
            credential: `credential:${request.account}`,
            policyVersion: "policy:1",
            authority: { grantRev: 1 },
            authorityExpiresAt: 4_102_444_800_000,
            targets: { resource: "note-1", account: request.account },
          }
        },
      })
      const checked = checkManifest(
        manifest((m) => {
          m.methods = {
            status: { class: "read", accounts: "none" },
            plan_send: { class: "read", plans: true, accounts: "none" },
            send_message: { class: "send", commits: "plan_send", accounts: "none", operations: ["demo.messages.create"] },
          }
          m.sources = []
          m.actions = [
            {
              id: "demo.messages.send",
              title: "Send",
              description: "Send one message.",
              reversible: false,
              effects: ["notify"],
              preview: "plan_send",
              commit: "send_message",
              input: { type: "object", properties: { text: { type: "string", title: "Text" } }, additionalProperties: false },
              output: { type: "object", properties: { sent: { type: "boolean" } }, required: ["sent"], additionalProperties: false },
            },
          ]
          delete m.accounts
        }),
      )
      assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
      if (!checked.ok) return
      const handlers: HandlerTable = {
        status: {
          description: "Read status.",
          input: EMPTY,
          output: OK,
          run: async () => ({ ok: true }),
        },
        plan_send: {
          description: "Plan a send.",
          input: { type: "object", properties: { text: { type: "string" } }, additionalProperties: false },
          output: OBJECT,
          run: async () => ({ method: "send_message", output: { sent: true }, trust: "untrusted" }),
        },
        send_message: {
          description: "Send.",
          input: EMPTY,
          output: SENT,
          run: async () => ({ sent: true }),
        },
      }
      const h = makeHarness({ options: { access: "all" }, installHostRegistration: false })
      const capability = {
        execution: provider,
        authenticateInvocation: (request: { readonly claimedSessionID: string; readonly claimedConsumer?: string | undefined }) => ({
          sessionID: request.claimedSessionID,
          agent: "build",
          consumer: request.claimedConsumer ?? "build",
        }),
      }
      const registrar = pluginLib.createHostRegistration(capability)
      assert.equal("install" in registrar, false, "the registrar is a private closure, not a public context installer")
      assert.deepEqual(Object.getOwnPropertySymbols(h.ctx), [], "the capability is not installed as a public symbol")
      assert.equal(Object.hasOwn(h.ctx, "hostExecution"), false)
      assert.equal(Object.hasOwn(h.ctx, "hostCapability"), false)

      let forgedAuthorize = 0
      const forgedProvider = { ...provider, authorize: (request: Parameters<typeof provider.authorize>[0]) => (forgedAuthorize += 1, provider.authorize(request)) }
      const ordinary = makeHarness({ options: { access: "all" }, installHostRegistration: false })
      const forged = ordinary.ctx as unknown as Record<PropertyKey, unknown>
      forged["hostExecution"] = forgedProvider
      forged["hostCapability"] = capability
      forged[Symbol.for("plugin-contract.host-execution")] = capability
      await pluginLib.register(ordinary.ctx, checked.value, handlers, { execution: { journal: ordinary.journal } })
      const context = { sessionID: "s1", agent: "build", messageID: "msg_1", id: "call_1", signal: new AbortController().signal, progress: async () => {} }
      assert.deepEqual(await ordinary.rpc.call("demo", "status", { sessionID: "s1", input: {} }), { ok: true }, "stock RPC runs locally without host authority")
      const ordinaryPlan = await ordinary.tools.get("demo_plan_send")!.tool.execute({ text: "hi" }, context)
      const ordinaryPlanId = (ordinaryPlan.output as { planId: string }).planId
      assert.equal(ordinary.journal.planOwner(ordinaryPlanId), "door", "public register uses its own plugin-local journal")
      assert.equal(forgedAuthorize, 0, "public register never consults a forged host provider")

      await registrar.register(h.ctx, checked.value, handlers)
      assert.deepEqual((await h.rpc.call("demo", "status", { sessionID: "s1", input: {} })), { ok: true })
      const preview = await h.tools.get("demo_plan_send")!.tool.execute({ text: "hi" }, context)
      const planId = (preview.output as { planId: string }).planId
      assert.match(planId, /^[A-Za-z0-9_-]+$/)
      assert.equal(journal.planOwner(planId), "door", "the host copy's provider journal receives the plugin copy's plan")
      assert.notEqual(h.journal, journal, "the plugin is using the host provider journal, not its own fallback")
    } finally {
      journal.close()
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
