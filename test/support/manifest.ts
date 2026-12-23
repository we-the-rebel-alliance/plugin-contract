/** A valid v2 manifest, and a mutable copy for one test's change. */
import { manifestHash } from "../../src/manifest.ts"

export function manifest(change: (value: any) => void = () => {}): any {
  const value = {
    version: 2,
    plugin: {
      name: "demo",
      title: "Demo",
      summary: "A demo connector, for tests.",
      vendor: { id: "demo", name: "Demo", domain: "demo.example" },
      icons: [{ src: "assets/icon.svg", type: "image/svg+xml" }],
      host: { opencode: "2.6.6", tested: ["2.6.6"] },
    },
    accounts: {
      via: "integration",
      profile: { $ref: "#/options/properties/accounts/additionalProperties" },
      owner: "mailto",
    },
    options: {
      type: "object",
      properties: {
        access: { type: "string", enum: ["all", "ask-changes", "read-only"], default: "all" },
        accounts: {
          type: "object",
          additionalProperties: { type: "object", properties: { region: { type: "string" } }, additionalProperties: false },
        },
        allowUntestedHost: { type: "boolean", default: false },
      },
    },
    methods: {
      status: { class: "read", accounts: "none" },
      probe: { class: "read", accounts: "optional", operations: ["demo.users.get"] },
      events_list: { class: "read", accounts: "optional" },
      events_detail: { class: "read", accounts: "optional", operations: ["demo.messages.get"] },
      list_channels: { class: "read", accounts: "optional", operations: ["demo.channels.list"] },
      plan_send: { class: "read", plans: true, accounts: "optional" },
      send_message: { class: "send", commits: "plan_send", accounts: "optional", operations: ["demo.messages.create"] },
      "mcp:*": { class: "read" },
    },
    sources: [
      {
        id: "demo.messages",
        kind: "events", category: "chat",
        reads: "message",
        method: "events_list",
        input: { source: "messages" },
        service: { id: "demo.chat", label: "Chat" },
        operations: ["demo.messages.list", "demo.messages.get"],
        scope: { keys: ["channels"], describe: "Which channels.", suggest: { method: "list_channels", operations: ["demo.channels.list"] } },
        cadence: { providerMinMinutes: 1, suggestMinutes: 2 },
        signals: ["bus", "mcp-events"],
        private: true,
        cost: { class: "free" },
        maxBytes: 262_144,
        details: [{ id: "demo.messages.thread", method: "events_detail", from: ["thread"] }],
        facts: ["commitment"],
        hints: ["hints/messages.md"],
        urlHosts: ["files.example", "*.cdn.example"],
        thumbnails: true,
      },
      {
        id: "demo.channels",
        kind: "snapshot", category: "chat", private: false,
        output: "list",
        method: "list_channels",
        service: { id: "demo.chat", label: "Chat" },
        operations: ["demo.channels.list"],
        cost: { class: "free" },
      },
    ],
    actions: [
      {
        id: "demo.messages.send",
        effects: ["notify"], title: "Save", description: "Save the changes.", reversible: false,
        preview: "plan_send",
        commit: "send_message",
        input: { type: "object", additionalProperties: true },
        output: { type: "object", additionalProperties: true },
      },
    ],
    events: { changed: {}, status: {}, account: {} },
  }
  change(value)
  return value
}

/** What `readInstalledManifest` returns for `manifest`, with a fixed package and version. */
export function installed(value: any = manifest()): any {
  return { package: "@example/demo", version: "1.0.0", directory: "/tmp/demo", manifest: value, hash: manifestHash(value) }
}

/**
 * The schema a demo snapshot's hand-kept channels answer, stated inline: an `x-` output has no registry schema. It is
 * closed and nested, which no registry output can carry without dropping data (D1494, #153).
 */
export const CHANNELS_SCHEMA = {
  type: "object",
  properties: {
    channels: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          label: { type: "string" },
          members: { type: "array", items: { type: "string" } },
        },
        required: ["id", "label", "members"],
        additionalProperties: false,
      },
    },
    kept: { type: "boolean" },
  },
  required: ["channels", "kept"],
  additionalProperties: false,
} as const

/** A demo manifest whose snapshot keeps its own channels, under an `x-demo/` output with the schema inline. */
export function withChannels(change: (value: any) => void = () => {}): any {
  return manifest((m) => {
    m.sources[1] = {
      id: "demo.channels",
      kind: "snapshot", category: "chat", private: false,
      output: "x-demo/channels",
      outputSchema: structuredClone(CHANNELS_SCHEMA),
      method: "list_channels",
      service: { id: "demo.chat", label: "Chat" },
      operations: ["demo.channels.list"],
      cost: { class: "free" },
    }
    change(m)
  })
}
