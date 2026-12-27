import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { SourceError } from "../src/events.ts"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import { RegisterError, refusal, register, type HandlerTable, type MethodHandler } from "../src/register.ts"
import { makeHarness } from "./support/register-context.ts"
import { RpcDeclaredFailure } from "./support/rpc-host.ts"
import { manifest } from "./support/manifest.ts"

const demoManifest = ((): Manifest => {
  const checked = checkManifest(manifest(() => {}))
  if (!checked.ok) throw new Error(checked.problems.join("\n"))
  return checked.value
})()

const EMPTY = { type: "object", properties: {}, additionalProperties: false } as const
const OBJECT = { type: "object", additionalProperties: true } as const
const handler = (over: Partial<MethodHandler> = {}): MethodHandler => ({
  description: "A method.",
  input: EMPTY,
  output: OBJECT,
  run: async () => ({}),
  ...over,
})

describe("RPC retryAfterSec forwarding", () => {
  test("preserves valid retryAfterSec from SourceError across refusalOf and RPC failed payload", async () => {
    const h = makeHarness()
    const table: HandlerTable = {
      status: handler({ run: async () => ({ ok: true }) }),
      probe: handler(),
      events_list: handler({
        run: async () => {
          throw new SourceError({ code: "RATE_LIMITED", what: "Too many requests", next: "Wait and try again.", retryAfterSec: 42 })
        },
      }),
      events_detail: handler(),
      list_channels: handler(),
      plan_send: handler(),
      send_message: handler(),
    }
    const reg = await register(h.ctx, demoManifest, table)
    try {
      await assert.rejects(h.rpc.call("demo", "events_list", { sessionID: "s1", input: {} }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        const data = error.data as Record<string, unknown>
        assert.equal(data["code"], "RATE_LIMITED")
        assert.equal(data["retryAfterSec"], 42)
        return true
      })
    } finally {
      await reg.dispose()
    }
  })

  test("preserves retryAfterSec and redacts secrets on authenticated calls for SourceError and RegisterError", async () => {
    const secret = "tok_test_secret_value_123456"
    const authManifest = ((): Manifest => {
      const checked = checkManifest(
        manifest((m) => {
          m.accounts = {
            via: "integration",
            owner: "demo",
            profile: { $ref: "#/options/properties/accounts/additionalProperties" },
          }
          m.options.properties.accounts = {
            type: "object",
            additionalProperties: {
              type: "object",
              properties: {
                credential: {
                  type: "object",
                  properties: { kind: { type: "string" }, value: { type: "string" } },
                  required: ["kind", "value"],
                },
              },
            },
          }
        }),
      )
      if (!checked.ok) throw new Error(checked.problems.join("\n"))
      return checked.value
    })()

    const h = makeHarness({
      options: { access: "all", accounts: { work: { credential: { kind: "pasted", value: secret } } } },
    })
    const table: HandlerTable = {
      status: handler({ run: async () => ({ ok: true }) }),
      probe: handler(),
      events_list: handler({
        run: async () => {
          throw new SourceError({ code: "RATE_LIMITED", what: `Too many requests for ${secret}`, next: "Wait and try again.", retryAfterSec: 17 })
        },
      }),
      events_detail: handler({
        run: async () => {
          throw new RegisterError(
            refusal("RATE_LIMITED", `Rate limited with ${secret}`, `Retry after seeing ${secret}.`, { retryAfterSec: 29 }),
          )
        },
      }),
      list_channels: handler({
        run: async () => {
          throw Object.assign(
            new RegisterError(refusal("RATE_LIMITED", `Rate limited with ${secret}`, `Retry later ${secret}.`)),
            { retryAfterSec: 33 },
          )
        },
      }),
      plan_send: handler({
        run: async () => {
          throw Object.assign(new Error(`RATE_LIMITED: Rate limited with ${secret}. Next step: Wait.`), {
            refusal: { code: "RATE_LIMITED", what: `slow ${secret}`, next: "Wait.", retryAfterSec: 21 },
          })
        },
      }),
      send_message: handler(),
    }
    const reg = await register(h.ctx, authManifest, table)
    try {
      await assert.rejects(h.rpc.call("demo", "events_list", { sessionID: "s1", input: { account: "work" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        const data = error.data as Record<string, unknown>
        assert.equal(data["code"], "RATE_LIMITED")
        assert.equal(data["retryAfterSec"], 17)
        assert.equal(error.message.includes(secret), false)
        return true
      })
      await assert.rejects(h.rpc.call("demo", "events_detail", { sessionID: "s1", input: { account: "work" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        const data = error.data as Record<string, unknown>
        assert.equal(data["code"], "RATE_LIMITED")
        assert.equal(data["retryAfterSec"], 29)
        assert.equal(error.message.includes(secret), false)
        assert.equal(String(data["next"]).includes(secret), false)
        return true
      })
      await assert.rejects(h.rpc.call("demo", "list_channels", { sessionID: "s1", input: { account: "work" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        const data = error.data as Record<string, unknown>
        assert.equal(data["code"], "RATE_LIMITED")
        assert.equal(data["retryAfterSec"], 33)
        assert.equal(error.message.includes(secret), false)
        return true
      })
      await assert.rejects(h.rpc.call("demo", "plan_send", { sessionID: "s1", input: { account: "work" } }), (error: unknown) => {
        assert.ok(error instanceof RpcDeclaredFailure)
        const data = error.data as Record<string, unknown>
        assert.equal(data["code"], "RATE_LIMITED")
        assert.equal(data["retryAfterSec"], 21)
        assert.equal(error.message.includes(secret), false)
        return true
      })
    } finally {
      await reg.dispose()
    }
  })
})
