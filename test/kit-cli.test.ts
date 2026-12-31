import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { main } from "../src/kit.ts"
import { fakeConformance, finding } from "./support/kit.ts"
import { fullPlugin, manifest, pluginDir, write } from "./support/plugin.ts"

interface Run {
  readonly code: number
  readonly out: string
  readonly err: string
}

const run = async (args: readonly string[], options: Parameters<typeof main>[1] = {}): Promise<Run> => {
  let out = ""
  let err = ""
  const code = await main(args, { stdout: (text) => (out += text), stderr: (text) => (err += text), ...options })
  return { code, out, err }
}

describe("plugin-kit's command line", () => {
  test("prints the commands for --help, and names the next step for a typo", async () => {
    const help = await run(["--help"])
    assert.equal(help.code, 0)
    for (const command of ["check", "docs", "record", "conformance", "hosts", "release", "supported", "forbidden", "friction", "ship"]) assert.match(help.out, new RegExp(command))
    const typo = await run(["chek"])
    assert.equal(typo.code, 2)
    assert.match(typo.err, /KIT_USAGE: "chek" is not a command\. Next step: /)
  })

  test("check JSON places unproven next to ok and prints the unproven count in text mode", async () => {
    const plugin = fullPlugin()
    const unproven = [{ id: "T1.synthetic-fixture", path: "capabilities", reason: "no syntheticProviderFixture supplied" }]
    const evidence = [{ check: "T1.synthetic-fixture", path: "capabilities", probe: "provider-dependency", status: "unproven" as const, cause: "no-fixture" as const, fixture: { kind: "none" as const, identity: "unknown" as const, unknownReason: "no-fixture" as const }, host: "2.6.7", sdk: "2.6.7" }]
    const fake = fakeConformance({
      report: {
        ok: true,
        unproven,
        evidence,
        findings: [finding({ id: "T1.synthetic-fixture", level: "warning", message: "no syntheticProviderFixture supplied", path: "capabilities" })],
      },
    })
    const conformance = async () => fake
    const json = await run(["check", "--dir", plugin.dir, "--json"], { conformance })
    assert.equal(json.code, 0)
    const parsed = JSON.parse(json.out) as { command: string; ok: boolean; unproven: typeof unproven; evidence: typeof evidence }
    assert.equal(parsed.ok, true)
    assert.deepEqual(parsed.unproven, unproven)
    assert.deepEqual(parsed.evidence, evidence)
    const text = await run(["check", "--dir", plugin.dir], { conformance })
    assert.equal(text.code, 0)
    assert.match(text.out, /check: ok \(1 unproven without syntheticProviderFixture\)/)
  })

  test("hosts prints [2.6.7], as text and as JSON", async () => {
    assert.deepEqual(await run(["hosts"]), { code: 0, out: "[2.6.7]\n", err: "" })
    const json = await run(["hosts", "--json"])
    assert.equal(json.code, 0)
    assert.deepEqual(JSON.parse(json.out), ["2.6.7"])
  })

  test("supported prints the SUPPORTED.md row for the manifest", async () => {
    const plugin = fullPlugin()
    try {
      const answer = await run(["supported", "--dir", plugin.dir])
      assert.equal(answer.code, 0)
      assert.equal(answer.out, "| acme | `acme-plugin` | v0.0.0 | none | acme.feed (events: message) | send | bus | 5 min | none | supported |\n")
      const json = await run(["supported", "--dir", plugin.dir, "--wave", "pilot", "--status", "planned", "--json"])
      assert.equal(json.code, 0)
      const parsed = JSON.parse(json.out) as { headers: string[]; cells: string[]; row: string }
      assert.equal(parsed.headers[2], "Tag")
      assert.equal(parsed.headers.length, 10)
      assert.deepEqual(parsed.cells.slice(8), ["pilot", "planned"])
      assert.match(parsed.row, /\| pilot \| planned \|$/)
    } finally {
      plugin.cleanup()
    }
  })

  test("supported names the plain vX.Y.Z tag from package.json and refuses prerelease or malformed versions", async () => {
    const plugin = fullPlugin()
    try {
      const file = join(plugin.dir, "package.json")
      const pkg = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>
      write(file, `${JSON.stringify({ ...pkg, version: "0.0.42" }, null, 2)}\n`)
      const tagged = await run(["supported", "--dir", plugin.dir, "--json"])
      assert.equal(tagged.code, 0)
      assert.equal((JSON.parse(tagged.out) as { cells: string[] }).cells[2], "v0.0.42")
      write(file, `${JSON.stringify({ ...pkg, version: "1.2.3" }, null, 2)}\n`)
      const higher = await run(["supported", "--dir", plugin.dir, "--json"])
      assert.equal(higher.code, 0)
      assert.equal((JSON.parse(higher.out) as { cells: string[] }).cells[2], "v1.2.3")
      write(file, `${JSON.stringify({ ...pkg, version: "0.0.1-beta" }, null, 2)}\n`)
      const malformed = await run(["supported", "--dir", plugin.dir, "--json"])
      assert.equal(malformed.code, 1)
      assert.match(malformed.out, /"code": "KIT_VERSION"/)
      assert.match(malformed.out, /not a release version/)
      const { version: _version, ...untagged } = pkg
      write(file, `${JSON.stringify(untagged, null, 2)}\n`)
      const missing = await run(["supported", "--dir", plugin.dir, "--json"])
      assert.equal(missing.code, 0)
      assert.equal((JSON.parse(missing.out) as { cells: string[] }).cells[2], "none")
    } finally {
      plugin.cleanup()
    }
  })

  test("supported names an account mechanism, a snapshot source and every write class", async () => {
    const value = manifest({
      accounts: { via: "mcp", owner: "mailto" },
      options: {
        type: "object",
        properties: {
          access: { type: "string" },
          accounts: { type: "object", additionalProperties: { type: "object", properties: { email: { type: "string" } } } },
        },
      },
      methods: {
        status: { class: "read", accounts: "none" },
        probe: { class: "read", accounts: "optional" },
        events_list: { class: "read", accounts: "optional" },
        plan: { class: "read", plans: true, accounts: "optional" },
        send: { class: "send", accounts: "optional", commits: "plan" },
        delete_item: { class: "delete", accounts: "optional" },
        share_item: { class: "share", accounts: "optional" },
      },
      sources: [
        { id: "acme.feed", kind: "events", private: true, category: "work", operations: ["notes.list"], reads: "message", method: "events_list", signals: ["bus", "webhook"], cadence: { suggestMinutes: 10 }, cost: { class: "free" } },
        { id: "acme.inbox", kind: "snapshot", private: true, category: "work", operations: ["notes.list"], output: "x-acme/inbox", method: "status", cost: { class: "free" } },
      ],
    })
    const plugin = pluginDir("acme", value)
    try {
      const answer = await run(["supported", "--dir", plugin.dir, "--json"])
      assert.equal(answer.code, 0)
      const parsed = JSON.parse(answer.out) as { cells: string[] }
      assert.equal(parsed.cells[2], "v0.0.0")
      assert.equal(parsed.cells[3], "mcp")
      assert.equal(parsed.cells[4], "acme.feed (events: message), acme.inbox (snapshot: x-acme/inbox)")
      assert.equal(parsed.cells[5], "send, share, delete")
      assert.equal(parsed.cells[6], "bus, webhook")
      assert.equal(parsed.cells[7], "10 min")
    } finally {
      plugin.cleanup()
    }
  })

  test("supported reads the accounts column from the manifest, not a fixed multi → multi", async () => {
    const { accountsCell } = await import("../src/kit/supported.ts")
    assert.equal(accountsCell(manifest()), "none")
    assert.equal(
      accountsCell(manifest({ accounts: { via: "integration", owner: "mailto", profile: { $ref: "#/options/properties/accounts/additionalProperties" } } })),
      "integration (profile per alias)",
    )
    assert.equal(accountsCell(manifest({ accounts: { via: "mcp", owner: "slack" } })), "mcp")
    assert.equal(accountsCell(manifest({ accounts: { via: "local", owner: "machine" } })), "local")
  })

  test("check runs one runConformance report, not separate T0 and T1 calls", async () => {
    const plugin = fullPlugin()
    try {
      const runner = fakeConformance({ report: { ok: true, findings: [finding({ id: "T0.pinned", level: "warning", message: "no pinned method" })] } })
      const answer = await run(["check", "--dir", plugin.dir], { conformance: async () => runner })
      assert.equal(answer.code, 0)
      assert.deepEqual(runner.calls.run, [{ dir: plugin.dir, options: {} }])
      assert.deepEqual(runner.calls.t0, [])
      assert.deepEqual(runner.calls.t1, [])
      assert.match(answer.out, /check: ok \(0 errors, 1 warning\)/)
    } finally {
      plugin.cleanup()
    }
  })

  test("check passes --host to the one report, and fails its error", async () => {
    const plugin = fullPlugin()
    try {
      const runner = fakeConformance({ report: { ok: false, findings: [finding({ id: "T0.namespace-length", message: "the namespace line is 401 characters" })] } })
      const answer = await run(["check", "--dir", plugin.dir, "--host", "2.4.0"], { conformance: async () => runner })
      assert.equal(answer.code, 1)
      assert.deepEqual(runner.calls.run, [{ dir: plugin.dir, options: { hosts: ["2.4.0"] } }])
      assert.match(answer.err, /ERROR T0\.namespace-length/)
    } finally {
      plugin.cleanup()
    }
  })

  test("check and conformance pass archive digest and CI run evidence options to the one report", async () => {
    const plugin = fullPlugin()
    try {
      const archiveDigest = `sha256:${"b".repeat(64)}`
      const runner = fakeConformance()
      const check = await run(["check", "--dir", plugin.dir, "--archive-digest", archiveDigest, "--ci-run", "https://ci.example.test/runs/9", "--json"], { conformance: async () => runner })
      assert.equal(check.code, 0)
      assert.deepEqual(runner.calls.run.at(-1), { dir: plugin.dir, options: { evidence: { archiveDigest, ciRun: "https://ci.example.test/runs/9" } } })
      const conformance = await run(["conformance", "--dir", plugin.dir, "--archive-digest", archiveDigest, "--ci-run", "run-10", "--json"], { conformance: async () => runner })
      assert.equal(conformance.code, 0)
      assert.deepEqual(runner.calls.run.at(-1), { dir: plugin.dir, options: { evidence: { archiveDigest, ciRun: "run-10" } } })
      const usages = await run(["check", "--dir", plugin.dir, "--archive-digest"], { conformance: async () => runner })
      assert.equal(usages.code, 2)
      assert.match(usages.err, /KIT_USAGE: --archive-digest needs a value/)
    } finally {
      plugin.cleanup()
    }
  })

  test("check fails when runConformance throws, instead of skipping the gate", async () => {
    const plugin = fullPlugin()
    try {
      const runner = fakeConformance()
      runner.runConformance = async () => {
        throw new Error("no host available")
      }
      const answer = await run(["check", "--dir", plugin.dir], { conformance: async () => runner })
      assert.equal(answer.code, 1)
      assert.match(answer.err, /KIT_CONFORMANCE: conformance did not run: no host available/)
    } finally {
      plugin.cleanup()
    }
  })

  test("check keeps the kit docs file set and the forbidden scan around the report", async () => {
    const plugin = fullPlugin()
    try {
      rmSync(join(plugin.dir, "docs", "automations.md"))
      write(join(plugin.dir, "README.md"), `${readFileSync(join(plugin.dir, "README.md"), "utf8")}\nSee https://github.com/we-the-rebel-alliance/acme-plugin/blob/main/docs/guide.md\n`)
      const runner = fakeConformance()
      const answer = await run(["check", "--dir", plugin.dir], { conformance: async () => runner })
      assert.equal(answer.code, 1)
      assert.match(answer.err, /DOCS\.missing-file/)
      assert.match(answer.err, /FORBIDDEN\.main-branch/)
    } finally {
      plugin.cleanup()
    }
  })

  test("docs --check reports drift, docs writes it, and a missing marker fails", async () => {
    const plugin = fullPlugin()
    try {
      const current = await run(["docs", "--check", "--dir", plugin.dir])
      assert.equal(current.code, 0)
      assert.match(current.out, /docs: current/)
      const changed = manifest({ methods: { ...manifest().methods, delete_item: { class: "delete" } } })
      write(join(plugin.dir, "package.json"), `${JSON.stringify({ name: "@we-the-rebel-alliance/acme-plugin", version: "0.0.0", capabilities: changed }, null, 2)}\n`)
      const drift = await run(["docs", "--check", "--dir", plugin.dir])
      assert.equal(drift.code, 1)
      assert.match(drift.err, /T0\.docs-capabilities/)
      const written = await run(["docs", "--dir", plugin.dir])
      assert.equal(written.code, 0)
      assert.match(written.out, /docs: 2 files updated/)
      assert.equal((await run(["docs", "--check", "--dir", plugin.dir])).code, 0)
      write(join(plugin.dir, "docs", "capabilities.md"), "# capabilities\n\nNo markers here.\n")
      const missing = await run(["docs", "--check", "--dir", plugin.dir])
      assert.equal(missing.code, 1)
      assert.match(missing.err, /T0\.docs-capabilities/)
    } finally {
      plugin.cleanup()
    }
  })

  test("conformance passes hosts and record through to the runner, and prints its report", async () => {
    const plugin = fullPlugin()
    try {
      const runner = fakeConformance({ report: { ok: false, findings: [finding({ id: "T1.host", message: "the plugin refused" })] } })
      const answer = await run(["conformance", "--dir", plugin.dir, "--host", "2.6.7", "--record", "--json"], { conformance: async () => runner })
      assert.equal(answer.code, 1)
      assert.deepEqual(runner.calls.run, [{ dir: plugin.dir, options: { hosts: ["2.6.7"], record: true } }])
      assert.equal((JSON.parse(answer.out) as { ok: boolean }).ok, false)
    } finally {
      plugin.cleanup()
    }
  })

  test("conformance without hosts lets the runner choose, and record is omitted when not asked", async () => {
    const plugin = fullPlugin()
    try {
      const runner = fakeConformance()
      const answer = await run(["conformance", "--dir", plugin.dir], { conformance: async () => runner })
      assert.equal(answer.code, 0)
      assert.deepEqual(runner.calls.run, [{ dir: plugin.dir, options: {} }])
      assert.match(answer.out, /conformance: ok \(0 findings\)/)
    } finally {
      plugin.cleanup()
    }
  })

  test("forbidden reports an app name, a main link and a secret with stable ids", async () => {
    const plugin = fullPlugin()
    try {
      const app = (await import("../src/kit/forbidden-apps.ts")).FORBIDDEN_APPS[0]!.name
      const token = `gh${"p_"}${"A1b2C3d4E5f6G7h8"}`
      write(join(plugin.dir, "docs", "guide.md"), `# Guide\n\n${app} reads this.\nhttps://github.com/we-the-rebel-alliance/acme-plugin/tree/main/docs\nSet GH_TOKEN=${token}\n`)
      const answer = await run(["forbidden", "--dir", plugin.dir])
      assert.equal(answer.code, 1)
      assert.match(answer.err, /FORBIDDEN\.app-name/)
      assert.match(answer.err, /FORBIDDEN\.main-branch/)
      assert.match(answer.err, /FORBIDDEN\.secret/)
    } finally {
      plugin.cleanup()
    }
  })

  test("an x-<app> key is allowed: the prefix is the one place a name belongs", async () => {
    const plugin = fullPlugin()
    try {
      const app = (await import("../src/kit/forbidden-apps.ts")).FORBIDDEN_APPS[0]!.name.toLowerCase()
      write(join(plugin.dir, "docs", "hint.md"), `# Hint\n\n\`x-${app}\` is an app-only key.\n`)
      const answer = await run(["forbidden", "--dir", plugin.dir])
      assert.equal(answer.code, 0, answer.err)
    } finally {
      plugin.cleanup()
    }
  })

  test("record no longer takes an alternate fixture path", async () => {
    const answer = await run(["record", "--fixtures", "elsewhere.json"])
    assert.equal(answer.code, 2)
    assert.match(answer.err, /KIT_USAGE: --fixtures is not an option/)
  })

  test("--json prints a KitError as one JSON object on stdout, not a plain line", async () => {
    const missing = await run(["supported", "--dir", "/nonexistent/plugin", "--json"])
    assert.equal(missing.code, 1)
    assert.equal(missing.err, "")
    const parsed = JSON.parse(missing.out) as { ok: boolean; error: { code: string; message: string; next: string } }
    assert.deepEqual({ ok: parsed.ok, code: parsed.error.code, hasNext: parsed.error.next.length > 0 }, { ok: false, code: "KIT_NOT_A_PLUGIN", hasNext: true })
    const version = await run(["release", "0.0.1-beta", "--json"])
    assert.equal(version.code, 1)
    assert.equal(version.err, "")
    assert.equal((JSON.parse(version.out) as { error: { code: string } }).error.code, "KIT_VERSION")
    const usage = await run(["chek", "--json"])
    assert.equal(usage.code, 2)
    assert.equal(usage.err, "")
    assert.equal((JSON.parse(usage.out) as { error: { code: string } }).error.code, "KIT_USAGE")
  })

  test("a plugin without a manifest answers docs with a manifest finding, not a crash", async () => {
    const plugin = pluginDir()
    try {
      write(join(plugin.dir, "package.json"), `${JSON.stringify({ name: "acme-plugin", version: "0.0.0" })}\n`)
      const answer = await run(["docs", "--check", "--dir", plugin.dir])
      assert.equal(answer.code, 1)
      assert.match(answer.err, /DOCS\.manifest/)
    } finally {
      plugin.cleanup()
    }
  })
})

describe("the plugin-kit package entry", () => {
  test("has a bin, a ./kit export, and an executable shim that loads dist/", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { bin: Record<string, string>; exports: Record<string, unknown>; files: string[] }
    assert.deepEqual(pkg.bin, { "plugin-kit": "./bin/plugin-kit.js" })
    assert.deepEqual(pkg.exports["./kit"], { types: "./dist/kit.d.ts", default: "./dist/kit.js" })
    assert.ok(pkg.files.includes("bin"))
    const bin = new URL("../bin/plugin-kit.js", import.meta.url).pathname
    assert.match(readFileSync(bin, "utf8"), /from "\.\.\/dist\/kit\.js"/)
    assert.notEqual(statSync(bin).mode & 0o111, 0, "bin/plugin-kit.js is executable")
    assert.equal(execFileSync(process.execPath, [bin, "hosts"], { encoding: "utf8" }), "[2.6.7]\n")
  })

  test("friction summarises local plugin.refused@1 and tool.friction@1 spools without PII", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs")
    const { tmpdir } = await import("node:os")
    const dataHome = mkdtempSync(join(tmpdir(), "plugin-kit-friction-"))
    const previous = process.env["XDG_DATA_HOME"]
    process.env["XDG_DATA_HOME"] = dataHome
    try {
      const demoDir = join(dataHome, "opencode", "plugin-data", "demo")
      mkdirSync(demoDir, { recursive: true })
      const lines = [
        JSON.stringify({
          specversion: "1.0",
          id: "00000000-0000-4000-8000-000000000001",
          time: "2026-12-14T10:00:00.000Z",
          type: "plugin.refused@1",
          source: "plugin://demo/0.1.0",
          subjects: { acct: "mailto:secret@example.test", session: "ses_private_1" },
          data: {
            method: "events_list",
            method_class: "read",
            effect: "none",
            account: "work",
            consumer: "build",
            allowed_by: "rule",
            outcome: "INPUT_INVALID",
            duration_ms: 4,
            problem_code: "invalid_type",
            problem_path: "/cursor",
            problem_count: 1,
            unknown_key_count: 1,
          },
        }),
        JSON.stringify({
          specversion: "1.0",
          id: "00000000-0000-4000-8000-000000000002",
          time: "2026-12-14T10:01:00.000Z",
          type: "tool.friction@1",
          source: "plugin://nova/0.1.0",
          subjects: { acct: "mailto:secret@example.test" },
          data: {
            service: "demo",
            plugin: "demo",
            tool: "demo_events_list",
            category: "confusing_schema",
            operation: "search",
            param: "cursor",
            error_code: "INPUT_INVALID",
            note: "CANARY_FREE_TEXT_NOTE",
          },
        }),
      ]
      writeFileSync(join(demoDir, "events.jsonl"), `${lines.join("\n")}\n`)

      const textRes = await run(["friction"])
      assert.equal(textRes.code, 0)
      assert.match(textRes.out, /### Top plugin\.refused@1 clusters/)
      assert.match(textRes.out, /\| demo \| events_list \| INPUT_INVALID \| invalid_type \| \/cursor \| 1 \|/)
      assert.match(textRes.out, /### Top tool\.friction@1 clusters/)
      assert.match(textRes.out, /\| demo \| demo_events_list \| confusing_schema \| search \| cursor \| INPUT_INVALID \| 1 \|/)
      assert.equal(textRes.out.includes("secret@example.test"), false)
      assert.equal(textRes.out.includes("CANARY_PRIVATE_KEY"), false)
      assert.equal(textRes.out.includes("CANARY_FREE_TEXT_NOTE"), false)

      const jsonRes = await run(["friction", "--json"])
      assert.equal(jsonRes.code, 0)
      const parsed = JSON.parse(jsonRes.out) as { filesRead: number; refusals: { count: number }[]; friction: { count: number }[] }
      assert.equal(parsed.filesRead, 1)
      assert.equal(parsed.refusals[0]?.count, 1)
      assert.equal(parsed.friction[0]?.count, 1)
    } finally {
      if (previous === undefined) delete process.env["XDG_DATA_HOME"]
      else process.env["XDG_DATA_HOME"] = previous
      rmSync(dataHome, { recursive: true, force: true })
    }
  })
})
