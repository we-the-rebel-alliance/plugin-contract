import assert from "node:assert/strict"
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import {
  detectLazyDistEntry,
  isLazyStubSource,
  lazyStubFindings,
  verifyGeneratedLazyStub,
} from "../src/internal/conformance/lazy.ts"
import { main } from "../src/kit/cli.ts"
import { buildLazyStubSource, type LazyPluginSpec } from "../src/lazy.ts"
import type { Manifest } from "../src/manifest.ts"

const BASE_SPEC: LazyPluginSpec = {
  name: "notes",
  title: "Notes",
  version: "0.1.0",
  hostRange: "2.6.7",
  testedHosts: ["2.6.7"],
  via: "mcp",
  mcpUrl: "https://mcp.notes.example.test/v1/mcp",
  mcpOAuth: "client",
  mcpOAuthConfig: { scope: "read write" },
}

const TEST_MANIFEST: Manifest = {
  version: 2,
  plugin: {
    name: "notes",
    title: "Notes",
    summary: "Notes test plugin.",
    vendor: { id: "notes", name: "Notes Inc.", domain: "notes.example.test" },
    icons: [{ src: "assets/icon.svg", type: "image/svg+xml" }],
    host: { opencode: "2.6.7", tested: ["2.6.7"] },
  },
  sources: [],
  actions: [],
  events: {},
  methods: {},
  options: { type: "object", properties: {} },
}

describe("lazy-split plugin-kit check helpers", () => {
  test("verifyGeneratedLazyStub matches buildLazyStubSource byte-for-byte and rejects every edit outside SPEC", () => {
    const specs: Record<string, LazyPluginSpec> = {
      client: BASE_SPEC,
      headers: { ...BASE_SPEC, mcpHeaders: { "x-a": "b" }, dynamicStorageKey: "other.v2", pluginEntry: "./plugin.js" },
      beta9: {
        ...BASE_SPEC,
        timeout: { startup: 30_000, catalog: 60_000, execution: 900_000 },
        mcpOAuthEnv: { redirectUri: "EXAMPLE_REDIRECT_URI", callbackPort: "EXAMPLE_CALLBACK_PORT" },
        websearchDefault: "notes-search",
      },
      integration: {
        name: "notes",
        title: "Notes",
        version: "0.1.0",
        hostRange: "2.6.7",
        testedHosts: ["2.6.7"],
        via: "integration",
        integrationMethods: [{ id: "oauth", type: "oauth", label: "Sign in" }, { type: "key", label: "Key" }],
        accountsRpc: false,
      },
    }
    for (const [label, spec] of Object.entries(specs)) {
      const source = buildLazyStubSource(spec)
      const ok = verifyGeneratedLazyStub(source)
      assert.equal(ok.ok, true, `${label}: expected generated stub to verify: ${ok.ok ? "" : ok.reason}`)
      assert.equal(isLazyStubSource(source), true)
      if (ok.ok) assert.equal(ok.pluginEntry, spec.pluginEntry ?? "./plugin.js")

      // Flipping a single character anywhere outside `const SPEC = ...;` must fail immediately.
      const from = source.indexOf("const SPEC = ")
      const to = source.indexOf("\n", from)
      assert.ok(from >= 0 && to > from)
      for (const idx of [0, from - 1, to, Math.floor((to + source.length) / 2), source.length - 1]) {
        const flipped = `${source.slice(0, idx)}${source[idx] === "~" ? "!" : "~"}${source.slice(idx + 1)}`
        const res = verifyGeneratedLazyStub(flipped)
        assert.equal(res.ok, false, `${label}: edit at index ${idx} must fail verification`)
      }
      // Appending even one extra newline or comment must fail.
      assert.equal(verifyGeneratedLazyStub(`${source}\n`).ok, false)
      assert.equal(verifyGeneratedLazyStub(`${source}// extra\n`).ok, false)
    }

    // Hand-written stubs, missing/duplicate SPEC lines, invalid JSON, unknown keys, missing pluginEntry, and key collisions fail.
    const handWritten = `export default { id: "notes", async setup(ctx) { await import("./plugin.js"); } };\n`
    assert.equal(verifyGeneratedLazyStub(handWritten).ok, false)
    const valid = buildLazyStubSource(BASE_SPEC)
    const specLine = valid.split("\n").find((l) => l.startsWith("const SPEC = "))!
    assert.equal(verifyGeneratedLazyStub(`${valid}${specLine}\n`).ok, false)
    assert.equal(verifyGeneratedLazyStub(valid.replace(specLine, "const SPEC = {bad};")).ok, false)
    assert.equal(verifyGeneratedLazyStub(valid.replace(specLine, "const SPEC = [];")).ok, false)
    const parsed = JSON.parse(specLine.slice("const SPEC = ".length, -1)) as Record<string, unknown>
    assert.equal(verifyGeneratedLazyStub(valid.replace(specLine, `const SPEC = ${JSON.stringify({ ...parsed, extra: 1 })};`)).ok, false)
    assert.equal(verifyGeneratedLazyStub(valid.replace(specLine, `const SPEC = ${JSON.stringify({ ...parsed, dynamicStorageKey: "x" })};`)).ok, false)
    const withoutEntry = { ...parsed }
    delete withoutEntry["pluginEntry"]
    assert.equal(verifyGeneratedLazyStub(valid.replace(specLine, `const SPEC = ${JSON.stringify(withoutEntry)};`)).ok, false)
  })

  test("detectLazyDistEntry recognises split dist/plugin.js beside dist/index.js only", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pc-lazy-detect-"))
    try {
      await mkdir(join(dir, "dist"), { recursive: true })
      await writeFile(join(dir, "dist", "index.js"), `export default { id: "solo", setup() {} };\n`, "utf8")
      assert.equal(detectLazyDistEntry(dir), undefined)

      await writeFile(join(dir, "dist", "plugin.js"), `export default { id: "solo", setup() {} };\n`, "utf8")
      // Even a hand-written dist/index.js beside dist/plugin.js triggers detection so T1 rejects it.
      assert.equal(detectLazyDistEntry(dir), "dist/plugin.js")

      await writeFile(join(dir, "dist", "index.js"), buildLazyStubSource(BASE_SPEC), "utf8")
      assert.equal(detectLazyDistEntry(dir), "dist/plugin.js")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("lazyStubFindings blocks symlinks escaping the plugin directory", async () => {
    const root = await mkdtemp(join(tmpdir(), "pc-lazy-sym-"))
    try {
      const pkgDir = join(root, "pkg")
      const outsideDir = join(root, "outside")
      await mkdir(join(pkgDir, "dist"), { recursive: true })
      await mkdir(outsideDir, { recursive: true })
      const outsideIndex = join(outsideDir, "index.js")
      const outsidePlugin = join(outsideDir, "plugin.js")
      await writeFile(outsideIndex, buildLazyStubSource(BASE_SPEC), "utf8")
      await writeFile(outsidePlugin, `export default { id: "notes", async setup() {} };\n`, "utf8")

      await symlink(outsideIndex, join(pkgDir, "dist", "index.js"))
      await writeFile(join(pkgDir, "dist", "plugin.js"), `export default { id: "notes", async setup() {} };\n`, "utf8")
      const badIndex = await lazyStubFindings(pkgDir, "dist/plugin.js", "dist/index.js", TEST_MANIFEST)
      assert.ok(badIndex.some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))

      await rm(join(pkgDir, "dist", "index.js"))
      await writeFile(join(pkgDir, "dist", "index.js"), buildLazyStubSource(BASE_SPEC), "utf8")
      await rm(join(pkgDir, "dist", "plugin.js"))
      await symlink(outsidePlugin, join(pkgDir, "dist", "plugin.js"))
      const badPlugin = await lazyStubFindings(pkgDir, "dist/plugin.js", "dist/index.js", TEST_MANIFEST)
      assert.ok(badPlugin.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))

      const trav = await lazyStubFindings(pkgDir, "../outside/plugin.js", "dist/index.js", TEST_MANIFEST)
      assert.ok(trav.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))

      const absFindings = await lazyStubFindings(pkgDir, outsidePlugin, "dist/index.js", TEST_MANIFEST)
      assert.ok(absFindings.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))

      const absStubFindings = await lazyStubFindings(pkgDir, "dist/plugin.js", outsideIndex, TEST_MANIFEST)
      assert.ok(absStubFindings.some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))

      await rm(join(pkgDir, "dist", "plugin.js"))
      await symlink(join(pkgDir, "dist", "missing.js"), join(pkgDir, "dist", "plugin.js"))
      const dangling = await lazyStubFindings(pkgDir, "dist/plugin.js", "dist/index.js", TEST_MANIFEST)
      assert.ok(dangling.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))

      const loopA = join(pkgDir, "dist", "loop-a.js")
      const loopB = join(pkgDir, "dist", "loop-b.js")
      await symlink(loopB, loopA)
      await symlink(loopA, loopB)
      const loopFindings = await lazyStubFindings(pkgDir, "dist/loop-a.js", "dist/index.js", TEST_MANIFEST)
      assert.ok(loopFindings.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))

      const dirEntry = await lazyStubFindings(pkgDir, "dist", "dist/index.js", TEST_MANIFEST)
      assert.ok(dirEntry.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))

      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js", "   ", TEST_MANIFEST)).some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js\n", "dist/index.js", TEST_MANIFEST)).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js", "dist/index.js\0.js", TEST_MANIFEST)).some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js", ".", TEST_MANIFEST)).some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js", "./", TEST_MANIFEST)).some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js", "dist/../dist/index.js", TEST_MANIFEST)).some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))

      await symlink(outsideDir, join(pkgDir, "escape-dir"))
      assert.ok((await lazyStubFindings(pkgDir, "escape-dir/plugin.js", "dist/index.js", TEST_MANIFEST)).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js", "escape-dir/index.js", TEST_MANIFEST)).some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))

      await symlink(join(pkgDir, "dist", "missing-dir"), join(pkgDir, "dangling-dir"))
      assert.ok((await lazyStubFindings(pkgDir, "dangling-dir/../dist/plugin.js", "dist/index.js", TEST_MANIFEST)).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("plugin-kit rejects empty, whitespace-only, surrounding-whitespace, or control-char --entry values with KIT_USAGE exit code 2", async () => {
    for (const bad of ["", "   ", " dist/plugin.js", "dist/plugin.js ", "dist/plugin.js\n", "dist/plugin.js\0", "--json"]) {
      let stdout = ""
      let stderr = ""
      const code = await main(["check", ".", "--entry", bad, "--json"], {
        stdout: (text: string) => {
          stdout += text
        },
        stderr: (text: string) => {
          stderr += text
        },
      })
      assert.equal(code, 2, `expected exit code 2 for --entry ${JSON.stringify(bad)}, got ${code} (stdout=${stdout} stderr=${stderr})`)
      assert.match(`${stdout}${stderr}`, /KIT_USAGE/)
    }
  })

  test("lazyStubFindings passes matching generated stub+awake and catches metadata drift, oauth drift, pluginEntry mismatch, and hand-written stubs", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pc-lazy-check-"))
    try {
      await mkdir(join(dir, "dist"), { recursive: true })
      await writeFile(join(dir, "package.json"), JSON.stringify({ name: "notes-plugin", version: "0.1.0" }), "utf8")
      await writeFile(join(dir, "dist", "index.js"), buildLazyStubSource(BASE_SPEC), "utf8")
      await writeFile(
        join(dir, "dist", "plugin.js"),
        `export default {
          id: "notes",
          async setup(ctx) {
            await ctx.mcp.transform((ed) => {
              ed.set("notes", { type: "remote", url: "https://mcp.notes.example.test/v1/mcp", oauth: { scope: "read write" }, disabled: true });
            });
          },
        };\n`,
        "utf8",
      )
      const ok = await lazyStubFindings(dir, "dist/plugin.js", "dist/index.js", TEST_MANIFEST)
      assert.deepEqual(ok, [])

      // Drift on oauth.scope fails with T1.lazy-oauth-parity naming oauth.scope.
      // Use a separate temp directory because Bun ignores query-string cache busters on file:// imports.
      const driftDir = await mkdtemp(join(tmpdir(), "pc-lazy-drift-"))
      try {
        await mkdir(join(driftDir, "dist"), { recursive: true })
        await writeFile(join(driftDir, "package.json"), JSON.stringify({ name: "notes-plugin", version: "0.1.0" }), "utf8")
        await writeFile(join(driftDir, "dist", "index.js"), buildLazyStubSource(BASE_SPEC), "utf8")
        await writeFile(
          join(driftDir, "dist", "plugin.js"),
          `export default {
            id: "notes",
            async setup(ctx) {
              await ctx.mcp.transform((ed) => {
                ed.set("notes", { type: "remote", url: "https://mcp.notes.example.test/v1/mcp", oauth: { scope: "read write delete" }, disabled: true });
              });
            },
          };\n`,
          "utf8",
        )
        const drift = await lazyStubFindings(driftDir, "dist/plugin.js", "dist/index.js", TEST_MANIFEST)
        assert.ok(
          drift.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error" && f.message.includes("oauth.scope")),
          `expected T1.lazy-oauth-parity oauth.scope error, got: ${JSON.stringify(drift)}`,
        )
      } finally {
        await rm(driftDir, { recursive: true, force: true })
      }

      // Verify SPEC metadata mismatches fail closed.
      await writeFile(join(dir, "dist", "other.js"), `export default { id: "notes", async setup() {} };\n`, "utf8")
      const metaCases: Array<[string, LazyPluginSpec]> = [
        ["name", { ...BASE_SPEC, name: "other" }],
        ["title", { ...BASE_SPEC, title: "Other" }],
        ["version", { ...BASE_SPEC, version: "9.9.9" }],
        ["hostRange", { ...BASE_SPEC, hostRange: "9.9.9" }],
        ["testedHosts", { ...BASE_SPEC, testedHosts: ["9.9.9"] }],
        ["pluginEntry", { ...BASE_SPEC, pluginEntry: "./other.js" }],
      ]
      for (const [field, spec] of metaCases) {
        await writeFile(join(dir, "dist", "index.js"), buildLazyStubSource(spec), "utf8")
        const findings = await lazyStubFindings(dir, "dist/plugin.js", "dist/index.js", TEST_MANIFEST)
        assert.ok(
          findings.some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error" && f.message.includes(field)),
          `expected ${field} mismatch error, got: ${JSON.stringify(findings)}`,
        )
      }

      // Hand-written sleeping stub fails closed without executing.
      await writeFile(
        join(dir, "dist", "index.js"),
        `// @plugin-contract/lazy-entry\nthrow new Error("stub must not execute");\n`,
        "utf8",
      )
      const hand = await lazyStubFindings(dir, "dist/plugin.js", "dist/index.js", TEST_MANIFEST)
      assert.ok(hand.some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))
      assert.ok(!hand.some((f) => f.id === "T1.lazy-status"))
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("buildLazyStubSource rejects ASCII control characters in mcpOAuthConfig strings", () => {
    for (const bad of ["read\nwrite", "read\rwrite", "read\x00write", "read\twrite", "read\x7fwrite"]) {
      assert.throws(
        () =>
          buildLazyStubSource({
            name: "notes",
            title: "Notes",
            version: "0.1.0",
            hostRange: "2.6.7",
            testedHosts: ["2.6.7"],
            via: "mcp",
            mcpUrl: "https://mcp.notes.example.test/v1/mcp",
            mcpOAuth: "client",
            mcpOAuthConfig: { scope: bad },
          }),
        /control characters/,
      )
    }
  })

  test("lazyStubFindings passes a valid via: integration lazy-split plugin", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pc-lazy-integ-"))
    try {
      await mkdir(join(dir, "dist"), { recursive: true })
      await writeFile(join(dir, "package.json"), JSON.stringify({ name: "notes-plugin", version: "0.1.0" }), "utf8")
      const integSpec: LazyPluginSpec = {
        name: "notes",
        title: "Notes",
        version: "0.1.0",
        hostRange: "2.6.7",
        testedHosts: ["2.6.7"],
        via: "integration",
        integrationMethods: [{ id: "oauth", type: "oauth", label: "Sign in" }],
      }
      await writeFile(join(dir, "dist", "index.js"), buildLazyStubSource(integSpec), "utf8")
      await writeFile(
        join(dir, "dist", "plugin.js"),
        `export default {
          id: "notes",
          async setup(ctx) {
            await ctx.integration.transform((ed) => {
              ed.update("notes", (item) => { item.name = "Notes"; });
              ed.method.update({
                integrationID: "notes",
                method: { id: "oauth", type: "oauth", label: "Sign in" },
                async authorize() { return { ok: true }; },
              });
            });
          },
        };
`,
        "utf8",
      )
      const findings = await lazyStubFindings(dir, "dist/plugin.js", "dist/index.js", TEST_MANIFEST)
      assert.deepEqual(findings, [])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("verifyGeneratedLazyStub and buildLazyStubSource reject unsafe nested keys, invalid via/accountsRpc, and padded pluginEntry", () => {
    const valid = buildLazyStubSource(BASE_SPEC)
    const specLine = valid.split("\n").find((l) => l.startsWith("const SPEC = "))!
    const parsed = JSON.parse(specLine.slice("const SPEC = ".length, -1)) as Record<string, unknown>

    const protoHeaders = valid.replace(specLine, `const SPEC = ${JSON.stringify({ ...parsed, mcpHeaders: JSON.parse('{"__proto__":{"evil":"1"}}') })};`)
    assert.equal(verifyGeneratedLazyStub(protoHeaders).ok, false)

    const protoNested = valid.replace(
      specLine,
      `const SPEC = ${JSON.stringify({ ...parsed, via: "integration", integrationMethods: [JSON.parse('{"id":"oauth","nested":{"__proto__":{"evil":"1"}}}')] })};`,
    )
    assert.equal(verifyGeneratedLazyStub(protoNested).ok, false)

    const badVia = valid.replace(specLine, `const SPEC = ${JSON.stringify({ ...parsed, via: "bogus" })};`)
    assert.equal(verifyGeneratedLazyStub(badVia).ok, false)

    const badAccountsRpc = valid.replace(specLine, `const SPEC = ${JSON.stringify({ ...parsed, accountsRpc: "false" })};`)
    assert.equal(verifyGeneratedLazyStub(badAccountsRpc).ok, false)

    const badTimeout = valid.replace(specLine, `const SPEC = ${JSON.stringify({ ...parsed, timeout: { execution: -1 } })};`)
    assert.equal(verifyGeneratedLazyStub(badTimeout).ok, false)

    const emptyTimeout = valid.replace(specLine, `const SPEC = ${JSON.stringify({ ...parsed, timeout: {} })};`)
    assert.equal(verifyGeneratedLazyStub(emptyTimeout).ok, false)

    const badOAuthEnv = valid.replace(specLine, `const SPEC = ${JSON.stringify({ ...parsed, mcpOAuthEnv: { redirectUri: "lowercase" } })};`)
    assert.equal(verifyGeneratedLazyStub(badOAuthEnv).ok, false)

    const emptyOAuthEnv = valid.replace(specLine, `const SPEC = ${JSON.stringify({ ...parsed, mcpOAuthEnv: {} })};`)
    assert.equal(verifyGeneratedLazyStub(emptyOAuthEnv).ok, false)

    const badWebsearch = valid.replace(specLine, `const SPEC = ${JSON.stringify({ ...parsed, websearchDefault: "Bad!" })};`)
    assert.equal(verifyGeneratedLazyStub(badWebsearch).ok, false)

    assert.throws(() => buildLazyStubSource({ ...BASE_SPEC, pluginEntry: "./plugin.js " }), /pluginEntry/)
  })

  test("lazyStubFindings passes matching timeout and websearchDefault and catches drift", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pc-lazy-b9-ok-"))
    const driftDir = await mkdtemp(join(tmpdir(), "pc-lazy-b9-drift-"))
    try {
      const spec: LazyPluginSpec = {
        ...BASE_SPEC,
        timeout: { execution: 900_000 },
        mcpOAuthEnv: { redirectUri: "EXAMPLE_REDIRECT_URI", callbackPort: "EXAMPLE_CALLBACK_PORT" },
        websearchDefault: "notes",
      }
      await mkdir(join(dir, "dist"), { recursive: true })
      await writeFile(join(dir, "package.json"), JSON.stringify({ name: "notes-plugin", version: "0.1.0" }), "utf8")
      await writeFile(join(dir, "dist", "index.js"), buildLazyStubSource(spec), "utf8")
      await writeFile(
        join(dir, "dist", "plugin.js"),
        `export default {
          id: "notes",
          async setup(ctx) {
            await ctx.mcp.transform((ed) => {
              ed.set("notes", { type: "remote", url: "https://mcp.notes.example.test/v1/mcp", oauth: { scope: "read write" }, timeout: { execution: 900000 }, disabled: true });
            });
            await ctx.websearch.transform((ed) => {
              if (ed.default.get() === undefined) ed.default.set("notes");
            });
          },
        };\n`,
        "utf8",
      )
      assert.deepEqual(await lazyStubFindings(dir, "dist/plugin.js", "dist/index.js", TEST_MANIFEST), [])

      await mkdir(join(driftDir, "dist"), { recursive: true })
      await writeFile(join(driftDir, "package.json"), JSON.stringify({ name: "notes-plugin", version: "0.1.0" }), "utf8")
      await writeFile(join(driftDir, "dist", "index.js"), buildLazyStubSource(spec), "utf8")
      await writeFile(
        join(driftDir, "dist", "plugin.js"),
        `export default {
          id: "notes",
          async setup(ctx) {
            await ctx.mcp.transform((ed) => {
              ed.set("notes", { type: "remote", url: "https://mcp.notes.example.test/v1/mcp", oauth: { scope: "read write" }, timeout: { execution: 120000 }, disabled: true });
            });
          },
        };\n`,
        "utf8",
      )
      const drift = await lazyStubFindings(driftDir, "dist/plugin.js", "dist/index.js", TEST_MANIFEST)
      assert.ok(drift.some((f) => f.id === "T1.lazy-oauth-parity" && f.message.includes("timeout.execution")))
      assert.ok(drift.some((f) => f.id === "T1.lazy-oauth-parity" && f.message.includes("websearch.default")))
    } finally {
      await rm(dir, { recursive: true, force: true })
      await rm(driftDir, { recursive: true, force: true })
    }
  })
})
