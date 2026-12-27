import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"
import { openExecutionJournal } from "../src/execution.ts"
import { digestInput } from "../src/grant.ts"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import type { HandlerTable } from "../src/register.ts"
import { manifest } from "./support/manifest.ts"
import { makeHarness } from "./support/register-context.ts"

const OBJECT = { type: "object", additionalProperties: true } as const
const call = (id: string) => ({ sessionID: "s1", agent: "build", messageID: "msg_1", id, signal: new AbortController().signal, progress: async () => {} })

const demo = ((): Manifest => {
  const checked = checkManifest(
    manifest((value) => {
      value.methods = {
        status: { class: "read", accounts: "none" },
        probe: { class: "read", accounts: "optional" },
        plan_note: { class: "read", plans: true, accounts: "optional" },
        save_note: { class: "write", commits: "plan_note", accounts: "optional" },
      }
      value.sources = []
      value.actions = [
        {
          id: "demo.note.save",
          preview: "plan_note",
          commit: "save_note",
          reversible: false,
          effects: ["local"],
          input: {
            type: "object",
            properties: {
              account: { type: "string", title: "Account" },
              text: { type: "string", title: "Text" },
            },
            additionalProperties: false,
          },
          output: { type: "object" },
          title: "Save note",
          description: "Save a note.",
        } as never,
      ]
      value.events = {}
    }),
  )
  if (!checked.ok) throw new Error(checked.problems.join("\n"))
  return checked.value
})()

describe("host-signed previews with an account", () => {
  test("joinPlan matches recordPlan when the preview input carries account", async () => {
    const dir = mkdtempSync(join(tmpdir(), "keep-less-doors-account-"))
    const dbPath = join(dir, "execution.sqlite")
    const journal = openExecutionJournal({ path: dbPath })
    const h = makeHarness({
      journal,
      options: { access: "all", accounts: { work: {} } },
    })
    const handlers: HandlerTable = {
      status: { description: "Status.", input: OBJECT, output: OBJECT, run: async () => ({}) },
      probe: { description: "Probe.", input: OBJECT, output: OBJECT, run: async () => ({ ok: true }) },
      plan_note: {
        description: "Preview.",
        input: { type: "object", properties: { text: { type: "string" } }, additionalProperties: false },
        output: OBJECT,
        run: async () => ({ method: "save_note", output: { ok: true } }),
      },
      save_note: { description: "Commit.", input: OBJECT, output: OBJECT, run: async () => ({ saved: true }) },
    }
    try {
      await h.register(demo, handlers)
      const rawInput = { account: "work", text: "hi" }
      const preview = (await h.tools.get("demo_plan_note")!.tool.execute(rawInput, call("p"))) as {
        output: { planId: string; method: string; output: unknown }
      }
      const db = new DatabaseSync(dbPath)
      const row = db.prepare("SELECT * FROM executions WHERE plan_id = ?").get(preview.output.planId) as Record<string, unknown>
      db.close()
      assert.equal(row["input_digest"], digestInput(rawInput), "recordPlan must digest executionInput including account")
      const joined = journal.joinPlan(
        {
          planId: preview.output.planId,
          authoritySource: String(row["authority_source"]),
          package: String(row["package"]),
          plugin: String(row["plugin"]),
          manifest: String(row["manifest"]),
          action: row["action"] === null ? undefined : String(row["action"]),
          capability: String(row["capability"]),
          previewMethod: String(row["preview_method"]),
          commitMethod: String(row["commit_method"]),
          consumer: String(row["consumer"]),
          account: String(row["account"]),
          principal: JSON.parse(String(row["principal_json"])),
          credential: row["credential"] === null ? undefined : String(row["credential"]),
          policyVersion: row["policy_version"] === null ? undefined : String(row["policy_version"]),
          authority: JSON.parse(String(row["authority_json"])),
          targets: JSON.parse(String(row["targets_json"])),
          effects: JSON.parse(String(row["effects_json"])),
          authorityExpiresAt: row["authority_expires_at"] === null ? undefined : Number(row["authority_expires_at"]),
          input: rawInput,
          plan: { method: "save_note", output: { ok: true } },
        } as never,
        { owner: "host" },
      )
      assert.equal(joined.ok, true, joined.ok ? "" : `${joined.code}: ${joined.what}`)
      if (joined.ok) assert.equal(joined.joined, true)
    } finally {
      journal.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
