// A provider-dependent conformance fixture: its plan, reads and commits call the fake HTTP provider through the
// synthetic fixture adapter, and it never reaches the network. Its credential comes from the fake OpenCode integration
// connection; its commits record measured effects in the adapter.
import { readFileSync } from "node:fs"
import { makeEvent } from "../../../dist/events.js"
import { assertHost, register } from "../../../dist/register.js"

const manifest = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).capabilities
const OBJECT = { type: "object", additionalProperties: true }
const EMPTY = { type: "object", properties: {}, additionalProperties: false }
const OK = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false }

const owners = {
  work: { id: "mailto:work@example.test", label: "Work" },
  personal: { id: "mailto:personal@example.test", label: "Personal" },
}
const cursor = (account) => Buffer.from(JSON.stringify({ account, source: "messages" }), "utf8").toString("base64url")
function page(account, input = {}) {
  const continuation = typeof input["cursor"] === "string"
  return {
    source: "messages",
    account,
    owner: owners[account] ?? owners.work,
    events: continuation ? [] : [
      makeEvent({
        source: "messages",
        account,
        external_id: `m-${account}`,
        kind: "message",
        occurred_at: "2026-11-01T09:00:00.000Z",
        title: "A fixture message",
        text: "The fixture plugin's own text.",
        url: "https://files.example.com/messages/1",
        labels: ["inbox"],
        actors: [{ role: "from", id: owners[account]?.id ?? "mailto:work@example.test", name: owners[account]?.label ?? "Work" }],
      }),
    ],
    cursor: cursor(account),
    more: false,
    trust: "untrusted",
    asOf: "2026-11-13T09:00:00.000Z",
  }
}

export default {
  id: manifest.plugin.name,
  async setup(context, hostRegister) {
    assertHost(context, manifest)

    async function credentialFor(account) {
      const integrationID = account === "default" ? manifest.plugin.name : `${manifest.plugin.name}-${account}`
      const connection = await context.integration?.connection?.active(integrationID)
      if (connection === undefined) throw new Error(`NEEDS_SIGN_IN: no fixture integration connection for ${account}. Next step: supply the adapter's synthetic credential.`)
      const resolved = await context.integration?.connection?.resolve(connection)
      if (resolved === undefined || resolved.type !== "oauth" || typeof resolved.access !== "string" || resolved.access === "") {
        throw new Error(`NEEDS_SIGN_IN: the fixture integration has no credential for ${account}. Next step: supply the adapter's synthetic credential.`)
      }
      return resolved.access
    }

    async function provider(account, path, init = {}) {
      const token = await credentialFor(account)
      const response = await fetch(`https://api.fixture.example${path}`, {
        method: init.method ?? "GET",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      })
      if (!response.ok) throw new Error(`UNAVAILABLE: fixture provider answered ${response.status}. Next step: check the adapter's simulated provider handler.`)
      return response.json()
    }

    const handlers = {
      status: { description: "Read the fixture's status.", input: EMPTY, output: OK, run: async () => ({ ok: true }) },
      probe: {
        description: "Read the signed-in owner.",
        input: EMPTY,
        output: OBJECT,
        run: async (_input, call) => {
          const answer = await provider(call.account, "/whoami")
          return { account: call.account, owner: answer.owner, trust: "untrusted" }
        },
      },
      events_list: {
        description: "List fixture messages.",
        input: {
          type: "object",
          properties: {
            source: { type: "string" },
            cursor: { type: "string" },
            thumbnails: { type: "boolean" },
            scope: { type: "object", additionalProperties: true },
          },
          additionalProperties: false,
        },
        output: OBJECT,
        run: async (input, call) => {
          if (typeof input["cursor"] === "string") {
            let decoded
            try {
              decoded = JSON.parse(Buffer.from(input["cursor"], "base64url").toString("utf8"))
            } catch {
              throw new Error("CURSOR_INVALID: the cursor is not ours. Next step: read again without a cursor.")
            }
            if (decoded.account !== call.account || decoded.source !== "messages") {
              throw new Error("CURSOR_INVALID: the cursor belongs to another account or source. Next step: read again without a cursor.")
            }
          }
          return page(call.account, input)
        },
      },
      read_message: {
        description: "Read one message's detail.",
        input: { type: "object", properties: { external_id: { type: "string" } }, required: ["external_id"], additionalProperties: false },
        output: OBJECT,
        run: async (_input, call) => page(call.account),
      },
      list_channels: {
        description: "List the channels a person may confirm.",
        input: EMPTY,
        output: OBJECT,
        run: async () => ({ options: [{ id: "C1", label: "general" }] }),
      },
      plan_send: {
        description: "Plan a message.",
        input: EMPTY,
        output: OBJECT,
        run: async (_input, call) => {
          const preview = await provider(call.account, "/preview")
          return { method: "send_message", output: preview, trust: "untrusted" }
        },
      },
      send_message: {
        description: "Send a planned message.",
        input: EMPTY,
        output: OK,
        run: async (input, call) => {
          await provider(call.account, "/send", { method: "POST", body: { planId: input.planId, plan: call.plan } })
          return { ok: true }
        },
      },
      ask_read: {
        description: "Read a message after an ask.",
        input: EMPTY,
        output: OBJECT,
        run: async (_input, call) => provider(call.account, "/read"),
      },
      plan_mark_read: {
        description: "Plan marking a message read.",
        input: EMPTY,
        output: OBJECT,
        run: async (_input, call) => {
          const preview = await provider(call.account, "/mark-read/preview")
          return { method: "mark_read", output: preview, trust: "untrusted" }
        },
      },
      mark_read: {
        description: "Mark a planned message read.",
        input: EMPTY,
        output: OK,
        run: async (_input, call) => {
          await provider(call.account, "/mark-read", { method: "POST", body: { plan: call.plan } })
          return { ok: true }
        },
      },
      denied_read: {
        description: "A read turned off by effect: deny.",
        input: EMPTY,
        output: OBJECT,
        run: async (_input, call) => provider(call.account, "/denied"),
      },
      plan_write_note: {
        description: "Plan writing a note.",
        input: EMPTY,
        output: OBJECT,
        run: async () => ({ method: "write_note", output: { ok: true }, trust: "untrusted" }),
      },
      plan_delete_note: {
        description: "Plan deleting a note.",
        input: EMPTY,
        output: OBJECT,
        run: async () => ({ method: "delete_note", output: { ok: true }, trust: "untrusted" }),
      },
      plan_share_note: {
        description: "Plan sharing a note.",
        input: EMPTY,
        output: OBJECT,
        run: async () => ({ method: "share_note", output: { ok: true }, trust: "untrusted" }),
      },
      write_note: {
        description: "Write a note.",
        input: EMPTY,
        output: OK,
        run: async (input, call) => {
          await provider(call.account, "/note", { method: "POST", body: { input } })
          return { ok: true }
        },
      },
      delete_note: {
        description: "Delete a note.",
        input: EMPTY,
        output: OK,
        run: async (_input, call) => {
          await provider(call.account, "/delete-note", { method: "POST", body: {} })
          return { ok: true }
        },
      },
      share_note: {
        description: "Share a note.",
        input: EMPTY,
        output: OK,
        run: async (_input, call) => {
          await provider(call.account, "/share-note", { method: "POST", body: {} })
          return { ok: true }
        },
      },
      pinned_status: { description: "Read the pinned status.", input: EMPTY, output: OK, run: async () => ({ ok: true }) },
    }

    // A trusted managed loader may pass its registration callback; a stock host passes none, so the plugin uses
    // public `register`, which never installs host authority itself.
    const registration = hostRegister === undefined
      ? await register(context, manifest, handlers)
      : await hostRegister(context, manifest, handlers)
    return () => registration.dispose()
  },
}
