import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { buildLazyStubSource, type LazyPluginSpec } from "../src/lazy.ts"
import { detectLazyDistEntry, findStaticImports, lazyStubFindings } from "../src/internal/conformance/lazy.ts"
import { main as kitMain } from "../src/kit/cli.ts"

const BASE_SPEC: LazyPluginSpec = {
  name: "notes",
  title: "Notes",
  version: "0.0.0-beta.7",
  hostRange: ">=2.5.1 <3.0.0",
  testedHosts: ["2.6.7"],
  via: "mcp",
  mcpUrl: "https://mcp.notes.example.test/v1/mcp",
  mcpOAuth: "client",
  mcpOAuthConfig: { scope: "read write" },
}

describe("lazy-split plugin-kit check helpers", () => {
  test("findStaticImports ignores comments/strings and catches static import/export-from/require", () => {
    const clean = `// import fs from "node:fs"\nconst title = "import x from 'y'; require('z')";\nexport default { async setup() { return import("./plugin.js"); } };\n`
    assert.deepEqual(findStaticImports(clean), [])
    assert.ok(findStaticImports(`import x from "./other.js";\n`).length > 0)
    assert.ok(findStaticImports(`import"./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`import{x}from"./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`import/*c*/x/*c*/from'./a.js';\n`).length > 0)
    assert.ok(findStaticImports(`export * from "./other.js";\n`).length > 0)
    assert.ok(findStaticImports(`export*from"./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`export{x}from"./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`export * as ns from "./other.js";\n`).length > 0)
    assert.ok(findStaticImports(`export * as "foo" from "./other.js";\n`).length > 0)
    assert.ok(findStaticImports(`const fs = require("node:fs");\n`).length > 0)
    assert.ok(findStaticImports(`const re = /foo'bar/; import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const re = /https?:\\/\\//; import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const x = obj.return / 2; const s = "a";\nimport "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const x = a.delete / 2;\nimport "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`if (cond) /a'b/.test(s)\nimport "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`if (x) { foo() } /a'/.test(y); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const x = 1, s = ""; switch (x) { case 1: break }\n/a'/.test(s); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const s = ""; try {} catch (e) {} /a'/.test(s); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const s = ""; try {} catch {} /a'/.test(s); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const f = () => {}, s = ""; const g = () => { f() }\n/a'/.test(s); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const f = async () => { a() }\n/b'/.test(c); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const s = ""; function f() {}\n/a'/.test(s); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const s = ""; class C {}\n/a'/.test(s); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const s = ""; label: { break label }\n/a'/.test(s); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const a = 1; const x = a / /b'c/.source.length; import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const a = { return: 1 }; const x = a.return / /b'c/.source.length; import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`const r = /a\\\nimport "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`export function f() {}\n/a'/.test(s); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`export default function f() {}\n/a'/.test(s); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`export async function f() {}\n/a'/.test(s); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`class C extends foo({ a: 1 }) {}\n/a'/.test(s); import "./a.js";\n`).length > 0)
    assert.ok(findStaticImports(`let x = 2; const y = x++ / 2; import "./evil.js"; const z = 10 / 2;\n`).length > 0)
    assert.ok(findStaticImports(`let x = 2; const y = x-- / 2; import "./evil.js"; const z = 10 / 2;\n`).length > 0)
    assert.ok(findStaticImports(`let x = 2; const y = x++ / 2; export * from "./evil.js"; const z = 10 / 2;\n`).length > 0)
    assert.ok(findStaticImports(`const a = [2]; const x = a[0]++ / 2; import "./evil.js"; const z = 1 / 2;\n`).length > 0)
    assert.ok(findStaticImports(`// comment\rimport "./evil.js";\n`).length > 0)
    assert.ok(findStaticImports(`// comment\u2028import "./evil.js";\n`).length > 0)
    assert.ok(findStaticImports(`const x = 1\rimport "./evil.js";\n`).length > 0)
    assert.ok(findStaticImports(`const a = 1 /*\n*/ import "./evil.js";\n`).length > 0)
    assert.ok(findStaticImports("const s = `${{a:1}/2}`; import \"./evil.js\"; const z = 1/2;\n").length > 0)
    assert.ok(findStaticImports(`export * as café from "./evil.js";\n`).length > 0)
    assert.ok(findStaticImports(`export * as \\u0061 from "./evil.js";\n`).length > 0)
    assert.ok(findStaticImports(`\\u0072equire("./evil.js");\n`).length > 0)
    assert.ok(findStaticImports(`require?.("node:fs");\n`).length > 0)
    assert.ok(findStaticImports(`globalThis.require?.("node:fs");\n`).length > 0)
    assert.deepEqual(findStaticImports(`$require("./a.js"); foo$require("./a.js"); érequire("./a.js");\n`), [])
    assert.ok(findStaticImports("export default { f() { return `${require(\"./a.js\")}` } };\n").length > 0)
  })

  test("detectLazyDistEntry recognises generated stubs beside dist/plugin.js only", async () => {
    const dir = await mkdtemp(join(tmpdir(), "plugin-contract-lazy-kit-"))
    try {
      await mkdir(join(dir, "dist"), { recursive: true })
      await writeFile(join(dir, "dist", "index.js"), buildLazyStubSource(BASE_SPEC), "utf8")
      // No dist/plugin.js yet -> not split.
      assert.equal(detectLazyDistEntry(dir), undefined)
      await writeFile(join(dir, "dist", "plugin.js"), "export default { id: 'notes', async setup() {} };\n", "utf8")
      assert.equal(detectLazyDistEntry(dir), "dist/plugin.js")

      // Legacy c7dfe06f marker comment also detected.
      await writeFile(
        join(dir, "dist", "index.js"),
        `// Zero-dependency lazy entry generated by @we-the-rebel-alliance/plugin-contract/lazy.\nexport default { async setup() { return import("./plugin.js"); } };\n`,
        "utf8",
      )
      assert.equal(detectLazyDistEntry(dir), "dist/plugin.js")

      // Normal awake entry with static import is NOT detected as lazy.
      await writeFile(
        join(dir, "dist", "index.js"),
        `import { foo } from "./plugin.js";\nexport default foo;\n`,
        "utf8",
      )
      assert.equal(detectLazyDistEntry(dir), undefined)

      // Comment or string/regex mentioning import("./plugin.js") is NOT detected as lazy.
      await writeFile(
        join(dir, "dist", "index.js"),
        `// docs: import("./plugin.js")\nexport default { id: "notes", setup() {} };\n`,
        "utf8",
      )
      assert.equal(detectLazyDistEntry(dir), undefined)
      await writeFile(
        join(dir, "dist", "index.js"),
        `const msg = "see import('./plugin.js')";\nconst re = /import("./plugin.js")/;\nexport default { id: "notes", setup() {} };\n`,
        "utf8",
      )
      assert.equal(detectLazyDistEntry(dir), undefined)

      // Leading newline before marker IS still detected.
      await writeFile(
        join(dir, "dist", "index.js"),
        `\n// @plugin-contract/lazy-entry\nexport default { async setup() {} };\n`,
        "utf8",
      )
      assert.equal(detectLazyDistEntry(dir), "dist/plugin.js")

      // Property-access obj.import("./plugin.js") / obj?.import("./plugin.js") are NOT detected as lazy.
      await writeFile(
        join(dir, "dist", "index.js"),
        `export default { setup(obj) { return obj.import("./plugin.js"); } };\n`,
        "utf8",
      )
      assert.equal(detectLazyDistEntry(dir), undefined)
      await writeFile(
        join(dir, "dist", "index.js"),
        `export default { setup(obj) { return obj?.import("./plugin.js"); } };\n`,
        "utf8",
      )
      assert.equal(detectLazyDistEntry(dir), undefined)
      await writeFile(
        join(dir, "dist", "index.js"),
        `export default { setup(obj) { return obj.\nimport("./plugin.js"); } };\n`,
        "utf8",
      )
      assert.equal(detectLazyDistEntry(dir), undefined)

      // Trailing comment inside dynamic import("./plugin.js" /* c */) IS detected as lazy.
      await writeFile(
        join(dir, "dist", "index.js"),
        `export default { setup() { return import("./plugin.js" /* c */); } };\n`,
        "utf8",
      )
      assert.equal(detectLazyDistEntry(dir), "dist/plugin.js")

      // Trailing // comment ending in \r IS detected as lazy.
      await writeFile(
        join(dir, "dist", "index.js"),
        `export default { setup() { return import("./plugin.js" // ok\r); } };\n`,
        "utf8",
      )
      assert.equal(detectLazyDistEntry(dir), "dist/plugin.js")

      // $ / non-ASCII identifier prefixes ($import, foo$import, éimport) are NOT detected as lazy.
      for (const bad of [
        `export default { setup() { return $import("./plugin.js"); } };\n`,
        `export default { setup() { return foo$import("./plugin.js"); } };\n`,
        `export default { setup() { return éimport("./plugin.js"); } };\n`,
      ]) {
        await writeFile(join(dir, "dist", "index.js"), bad, "utf8")
        assert.equal(detectLazyDistEntry(dir), undefined)
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("lazyStubFindings blocks symlinks escaping the plugin directory", async () => {
    const root = await mkdtemp(join(tmpdir(), "plugin-contract-lazy-sym-"))
    try {
      const outside = join(root, "outside.js")
      const pkgDir = join(root, "pkg")
      await mkdir(join(pkgDir, "dist"), { recursive: true })
      await writeFile(outside, "globalThis.__pcSymEscape = true; export default { id: 'evil', setup() {} };\n", "utf8")
      await writeFile(join(pkgDir, "dist", "index.js"), buildLazyStubSource(BASE_SPEC), "utf8")
      await symlink(outside, join(pkgDir, "dist", "escape.js"))
      const findings = await lazyStubFindings(pkgDir, "dist/escape.js")
      assert.ok(findings.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error" && f.message.includes("outside")))
      assert.equal((globalThis as Record<string, unknown>)["__pcSymEscape"], undefined)

      // Absolute stubRel emits T1.lazy-zero-imports error instead of silently returning [].
      const absStubFindings = await lazyStubFindings(pkgDir, "dist/plugin.js", join(pkgDir, "dist", "index.js"))
      assert.ok(absStubFindings.some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))

      // Broken symlink awakeEntryRel emits T1.lazy-oauth-parity error instead of silently skipping.
      await symlink(join(root, "does-not-exist.js"), join(pkgDir, "dist", "broken.js"))
      const brokenFindings = await lazyStubFindings(pkgDir, "dist/broken.js")
      assert.ok(brokenFindings.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))

      // Whitespace-only and NUL-byte paths emit explicit error findings instead of silently returning [].
      assert.ok((await lazyStubFindings(pkgDir, "   ")).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js", "   ")).some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js\0.js")).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js", "dist/index.js\0.js")).some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("plugin-kit rejects empty or whitespace-only --entry values with KIT_USAGE exit code 2", async () => {
    for (const args of [["check", "--entry=", "--json"], ["check", "--entry", "   ", "--json"]]) {
      let out = ""
      const code = await kitMain(args, {
        stdout: (text) => {
          out += text
        },
      })
      assert.equal(code, 2)
      assert.ok(out.includes("KIT_USAGE"))
    }
  })

  test("lazyStubFindings passes matching stub+awake (including dormant disabled:true) and catches static imports, bad status, and oauth drift", async () => {
    const dir = await mkdtemp(join(tmpdir(), "plugin-contract-lazy-findings-"))
    try {
      await mkdir(join(dir, "dist"), { recursive: true })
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
      const ok = await lazyStubFindings(dir, "dist/plugin.js")
      assert.deepEqual(ok, [])

      // Drift on oauth.scope fails with T1.lazy-oauth-parity naming oauth.scope.
      await writeFile(
        join(dir, "dist", "plugin.js"),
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
      const drift = await lazyStubFindings(dir, "dist/plugin.js")
      assert.ok(
        drift.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error" && f.message.includes("oauth.scope")),
        `expected T1.lazy-oauth-parity oauth.scope error, got: ${JSON.stringify(drift)}`,
      )

      // Static import and wrong sleeping status both fail.
      await writeFile(
        join(dir, "dist", "index.js"),
        `import "./plugin.js";\nexport default { id: "notes", async setup(ctx) { await ctx.rpc.register({}, { status: async () => ({ state: "ready" }) }); } };\n`,
        "utf8",
      )
      const badStub = await lazyStubFindings(dir, "dist/plugin.js")
      assert.ok(badStub.some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))
      assert.ok(badStub.some((f) => f.id === "T1.lazy-status" && f.level === "error"))
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
