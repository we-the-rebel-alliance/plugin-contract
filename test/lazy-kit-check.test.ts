import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { buildLazyStubSource, type LazyPluginSpec } from "../src/lazy.ts"
import { detectLazyDistEntry, findStaticImports, isLazyStubSource, lazyStubFindings } from "../src/internal/conformance/lazy.ts"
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

      // Broken symlink awakeEntryRel and dangling symlink parent dir emit T1.lazy-oauth-parity error instead of silently skipping.
      await symlink(join(root, "does-not-exist.js"), join(pkgDir, "dist", "broken.js"))
      const brokenFindings = await lazyStubFindings(pkgDir, "dist/broken.js")
      assert.ok(brokenFindings.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))

      await symlink(join(root, "missing-dir"), join(pkgDir, "dist", "broken-dir"))
      const brokenDirFindings = await lazyStubFindings(pkgDir, "dist/broken-dir/plugin.js")
      assert.ok(brokenDirFindings.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))

      // Dangling symlink followed by `..` and live symlink outside dir with missing child both emit error findings.
      const danglingDotDot = await lazyStubFindings(pkgDir, "dist/broken-dir/../missing.js")
      assert.ok(danglingDotDot.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))

      await mkdir(join(root, "outside-live"), { recursive: true })
      await symlink(join(root, "outside-live"), join(pkgDir, "dist", "live-outside-dir"))
      const liveOutsideFindings = await lazyStubFindings(pkgDir, "dist/live-outside-dir/missing.js")
      assert.ok(liveOutsideFindings.some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))

      // Whitespace-only, leading/trailing whitespace, control-char, `.`, `./`, and `..` paths emit explicit error findings.
      assert.ok((await lazyStubFindings(pkgDir, "   ")).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, " dist/plugin.js ")).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js", "   ")).some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js\0.js")).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js", "dist/index.js\0.js")).some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin\n.js")).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, ".")).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "./")).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "dist/plugin.js", ".")).some((f) => f.id === "T1.lazy-zero-imports" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "missing/../outside/evil.js")).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
      assert.ok((await lazyStubFindings(pkgDir, "missing/..")).some((f) => f.id === "T1.lazy-oauth-parity" && f.level === "error"))
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("plugin-kit rejects empty, whitespace-only, surrounding-whitespace, or control-char --entry values with KIT_USAGE exit code 2", async () => {
    for (const args of [
      ["check", "--entry=", "--json"],
      ["check", "--entry", "   ", "--json"],
      ["check", "--entry", " dist/plugin.js ", "--json"],
      ["check", "--entry", "a\nb.js", "--json"],
      ["conformance", "--entry", "a\0b.js", "--json"],
    ]) {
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

  test("acorn AST scanner catches all ES2022+ smuggling cases, fails closed on syntax errors, and rejects non-stubs", () => {
    // Bare backslash and invalid escapes terminate immediately and fail closed instead of hanging or passing silently.
    for (const bad of ["\\", "\\x41", "\\uZZZZ", "\\u{", "\\u{110000}", "\\u12"]) {
      const res = findStaticImports(bad)
      assert.ok(res.length > 0, `expected fail-closed finding on ${JSON.stringify(bad)}`)
      assert.equal(isLazyStubSource(bad), false)
    }

    // Valid ESM smuggling bypasses caught by the acorn AST scanner.
    const mustCatch: readonly string[] = [
      `export {}\n/a'/.test(s); import "./a.js";`,
      `const a = 1; export { a }\n/a'/.test(s); import "./a.js";`,
      `#!/usr/bin/env -S node 'x\nimport "./a.js";\n`,
      `#!/*\nimport "./a.js";\n`,
      `#!/usr/bin/env node \`\nimport "./a.js";\n`,
      `#!/usr/bin/env node "\nrequire("./a.js");\n`,
      `for await (const x of []) {} import "./a.js";\n`,
      `for await (const x of []) {} export * from "./a.js";\n`,
      `for await (const x of []) {}\n/a"/; import "./a.js"; const s = "x";\n`,
      `for await (const x of []) /a"/; require("./a.js"); const s = "x";\n`,
      `const obj = [Object]; class C extends obj[{ a: 1 }.a] {} import "./a.js";\n`,
      `export default class extends [Object][{a:0}.a] {} import "./a.js";\n`,
      `const obj = [Object]; class C extends obj[{ a: 1 }.a] {}\n/a"/; import "./a.js"; const s = "x";\n`,
      `const obj = { "[object Object]": Object }; class C extends obj[\`\${{ a: 1 }}\`] {} import "./a.js";\n`,
      `let of = 10; const x = of / 2; import "./a.js"; const y = 1 / 2;\n`,
      `let of = 4; const a = of / 2; export { a } from "./a.js"; const b = 1 / 2;\n`,
      `let of = 10; const x = of / 2; require("./a.js"); const y = 1 / 2;\n`,
      `for (let of = 10; of / 2 < 5; of--) {} import "./a.js"; const y = 1 / 2;\n`,
      `if (of / 2) {} import "./a.js"; const y = 1 / 2;\n`,
      `const s = \`\${() => {}}\` / 2; import "./a.js"; const z = 1 / 2;\n`,
      `const s = \`\${(() => {})}\` / 2; export * from "./a.js"; const z = 1 / 2;\n`,
      `const s = \`\${() => {}}\` / 2; require("./a.js"); const z = 1 / 2;\n`,
      // do-while ASI without newline (braced, nested, braceless).
      `do {} while (0) import "evil"`,
      `do {} while (0) export { a } from "evil"`,
      `do {} while (0) export * from "evil"`,
      `L: do {} while (0) import "evil"`,
      `do { do {} while (0) } while (0) import "evil"`,
      `do do {} while (0) while (0) import "./a.js"`,
      `L: do do {} while (0) while (0) import "./a.js"`,
      `do ; while (0) import "__probe_evil__";`,
      `do ; while (0) export * from "__probe_evil__";`,
      `do ; while (0) export { a } from "__probe_evil__";`,
      `do if (0) ; while (0) import "__probe_evil__";`,
      `do do {} while (0); while (0) import "__probe_evil__";`,
      `do while (0) ; while (0) import "__probe_evil__";`,
      `a: do ; while (0) import "__probe_evil__";`,
      // Template literal re-entry across multiple `${...}` expressions.
      `const s = \`\${1}\${/'/}\`\nimport "evil"\n//'`,
      `const s = \`\${1}\${/"/}\`\nimport "evil"\n//"`,
      `const s = \`\${a.b}\${/'/}\`\nimport "evil"\n//'`,
      `const s = \`\${"x"}\${/'/}\`\nimport "evil"\n//'`,
      `const s = \`\${f()}\${/'/}\`\nimport "evil"\n//'`,
      `const s = \`\${\`a\${1}\${/'/}\`}\`\nimport "evil"\n//'`,
      `const s = \`\${1}\${/'/} \${require("evil")} '\``,
      // Class declarations, anonymous export default class, keyword property heritage, nested class expression heritage.
      `export default class {} import "./a.js"`,
      `export default class {} export * from "./a.js"`,
      `const a = 1; export default class {} export { a } from "./a.js"`,
      `export default class {} /'/;\nimport "./a.js";\n//'`,
      `export default class {} /'/;\nrequire("./a.js");\n//'`,
      `export default class { m() {} }\n/'/;\nimport "./a.js";\n//'`,
      `export default\nclass {} /'/;\nimport "./a.js";\n//'`,
      `export default /*c*/ class {} /'/;\nimport "./a.js";\n//'`,
      `const obj = { return: class {} }; class A extends obj.return {}\n/'/; import "__probe_evil__"; // '`,
      `const obj = { default: class {} }; export default class extends obj.default {}\n/'/; import "__probe_evil__"; // '`,
      `class A extends class B {}.x {}\n/'/; import "__probe_evil__"; // '`,
      `export default class extends class B {}.x {}\n/'/; import "__probe_evil__"; // '`,
      `class C extends { a: Object }.a {}\n/a"/; import "./a.js"; const s = "x";`,
      `export default class extends { a: Object }.a {}\n/a"/; import "./a.js"; const s = "x";`,
      `export class C extends { a: Object }.a {}\n/a"/; import "./a.js"; const s = "x";`,
      `class C extends { a: Object }?.a {}\n/a"/; import "./a.js"; const s = "x";`,
      `class C extends { 0: Object }[0] {}\n/a"/; import "./a.js"; const s = "x";`,
      `class C extends { a: Object }.a { static { const x = 1; } }\n/a"/; import "./a.js"; const s = "x";`,
      `class C extends { a: 1 }.a {} import "evil"`,
      `class C extends { a: 1 }.a {} export { x } from "evil"`,
      `class C extends class {}.prototype {} import "evil"`,
      `class C extends function() {}.prototype {} import "evil"`,
      `class C extends { a: 1 }\n.a {} import "evil"`,
      // `default`, `extends`, `debugger`, `break`, `continue`, labels, switch case/default, `obj.do`.
      `export default /'/;\nimport "evil";\n//'`,
      `class C extends /'/ {}\nimport "evil"\n//'`,
      `debugger\n/'/; import "__probe_evil__"; // '`,
      `debugger\n/'/; require("__probe_evil__"); // '`,
      `let c=0; while (c++<1) { break\n/'/; require("__probe_evil__"); // '\n }`,
      `let c=0; while (c++<1) { continue\n/'/; require("__probe_evil__"); // '\n }`,
      `a: b: {} /'/; import "__probe_evil__"; // '`,
      `switch (1) { case 1: {} /'/; require("__probe_evil__"); // '\n }`,
      `switch (1) { default: {} /'/; require("__probe_evil__"); // '\n }`,
      `const obj = { do: 1 }; obj.do\n{}\n/'/;\nimport "./a.js";\n//'`,
      // `of` identifier and keyword-property targets inside `for` / `for await` headers.
      `for (of / 2; require("evil") / 2; ) {}`,
      `for (let x = 1 + of / 2, y = require("evil") / 2; ; ) {}`,
      `for (let x = of / 2; require("evil") / 2; ) {}`,
      `let of = 10; for (of / 2; require("evil") / 2; ) {}`,
      `const of = 10; for (let x = of / 2; x < 1; x++) {} import "./a.js"; const y = 1 / 2;`,
      `let of = 10, x; for (x = of / 2; ;) {} import "./a.js"; const y = 1 / 2;`,
      `const of = 10; for (const x of of / 2 ? [] : []) {} import "./a.js"; const y = 1 / 2;`,
      `const of = 10; for await (const x of of / 2 ? [] : []) {} import "./a.js"; const y = 1 / 2;`,
      `const of = 10; for (let x of [of / 2]) {} import "./a.js"; const y = 1 / 2;`,
      `const of = 10; for (const x of of / 2 ? [] : []) {} export { of } from "./a.js"; const y = 1 / 2;`,
      `const of = 10; for (const x of of / 2 ? [] : []) {} require("./a.js"); const y = 1 / 2;`,
      `for (let of of /'/) {}\nimport "__probe_evil__"; // '`,
      `const a = {}; for (a.of of /'/) {}\nimport "__probe_evil__"; // '`,
      `const a = {}; for (a.delete of /'/) {}\nimport "__probe_evil__"; // '`,
      `const a = {}; for (a.in of /'/) { require("__probe_evil__"); } // '`,
      // Tagged template, parenthesized, comma-sequence, computed member, template prop, concat, new, conditional/logical/assignment, and long Unicode-escaped require.
      `require\`evil\``,
      `(require)("__probe_evil__")`,
      `(0, require)("__probe_evil__")`,
      `globalThis["require"]("__probe_evil__")`,
      `globalThis[\`require\`]("__probe_evil__")`,
      `globalThis[\`\\u0072equire\`]("__probe_evil__")`,
      `module[\`require\`]("__probe_evil__")`,
      `globalThis[\`require\`]\`__probe_evil__\``,
      `globalThis["req" + "uire"]("__probe_evil__")`,
      `new require("__probe_evil__")`,
      `new globalThis.require("__probe_evil__")`,
      `new (0, require)("__probe_evil__")`,
      `(true ? require : null)("__probe_evil__")`,
      `(0 || require)("__probe_evil__")`,
      `(null ?? require)("__probe_evil__")`,
      `(true && require)("__probe_evil__")`,
      `(r = require)("__probe_evil__")`,
      `(require ||= noop)("__probe_evil__")`,
      `(require ??= noop)("__probe_evil__")`,
      `(require &&= noop)("__probe_evil__")`,
      `(require ||= noop)\`__probe_evil__\``,
      `async () => (await require)("__probe_evil__")`,
      `async () => new (await require)("__probe_evil__")`,
      `async () => (await require)\`__probe_evil__\``,
      `require.call(null, "__probe_evil__")`,
      `require.apply(null, ["__probe_evil__"])`,
      `require.bind(null)("__probe_evil__")`,
      `globalThis.require.call(null, "__probe_evil__")`,
      `globalThis[\`req\${"u"}ire\`]("__probe_evil__")`,
      `globalThis[true ? "require" : "x"]("__probe_evil__")`,
      `globalThis[false || "require"]("__probe_evil__")`,
      `globalThis[null ?? "require"]("__probe_evil__")`,
      `globalThis[x = "require"]("__probe_evil__")`,
      `require[true ? "call" : "x"](null, "__probe_evil__")`,
      `require[\`ca\${"l"}l\`](null, "__probe_evil__")`,
      `require[false || "bind"](null)("__probe_evil__")`,
      `require[null ?? "apply"](null, ["__probe_evil__"])`,
      `(require?.bind)(null)("__probe_evil__")`,
      `(0, require.bind)(null)("__probe_evil__")`,
      `(await require.bind)(null)("__probe_evil__")`,
      `(true ? require.bind : f)(null)("__probe_evil__")`,
      `(false || require.bind)(null)("__probe_evil__")`,
      `(require.bind ||= f)(null)("__probe_evil__")`,
      `(x = require.bind)(null)("__probe_evil__")`,
      `require.call.call(require, null, "__probe_evil__")`,
      `require.bind.call(require, null)("__probe_evil__")`,
      `require.bind.apply(require, [null, "__probe_evil__"])()`,
      `require.bind.bind(require)(null, "__probe_evil__")()`,
      `require.apply.bind(require, null)(["__probe_evil__"])`,
      `\\u{${"0".repeat(70)}72}equire("__probe_evil__");`,
      // Invalid ESM must fail closed rather than falling back to script mode.
      `return import("./plugin.js")`,
      `with ({}) { import("./plugin.js") }`,
    ]
    for (const src of mustCatch) {
      assert.ok(findStaticImports(src).length > 0, `expected static import finding for: ${src}`)
    }
    assert.equal(isLazyStubSource(`return import("./plugin.js")`), false)
    assert.equal(isLazyStubSource(`with ({}) { import("./plugin.js") }`), false)

    // Valid `for (const x of /a/)` keeps regex mode so `import` inside the regex is NOT a false positive.
    assert.deepEqual(findStaticImports(`for (const x of /a"import '.\\/x';/) {} const y = "z";`), [])

    // Valid non-stub modules must not falsely trigger isLazyStubSource.
    const nonStubs: readonly string[] = [
      `#!/usr/bin/env node "\nconst s = '"; import("./plugin.js"); //';\nexport default { id: "real", setup() {} };\n`,
      `for await (const x of []) {}\n/a"/; const s = '"; import("./plugin.js"); //';\nexport default { id: "real", setup() {} };\n`,
      `class C extends [Object][{ a: 0 }.a] {}\n/a"/; const s = '"; import("./plugin.js"); //';\nexport default { id: "real", setup() {} };\n`,
      `do {} while (0) import "real"; export default { setup: () => import("./plugin.js") }`,
      `const s = \`\${1}\${/'/}\`\nimport "real"\n//'\nexport default { setup: () => import("./plugin.js") }`,
      `class C extends { a: Object }.a {}\n/a"/; const s = '"; import("./plugin.js"); //';\nexport default { id: "real" };\n`,
      `export default /'/;\nimport "real";\n//'\nexport const load = () => import("./plugin.js");`,
      `class C extends /'/ {}\nimport "real"\n//'\nexport default { setup: () => import("./plugin.js") }`,
      `export default class {} import "real"; const load = () => import("./plugin.js");`,
      `debugger\n/'/; const s = 'import("./plugin.js")'; // '`,
      `a: b: {} /'/; const s = 'import("./plugin.js")'; // '`,
      `for (let of of /'/) {} const s = 'import("./plugin.js")'; // '`,
      `const obj = { return: class {} }; class A extends obj.return {}\n/'/; const s = 'import("./plugin.js")'; // '`,
    ]
    for (const src of nonStubs) {
      assert.equal(isLazyStubSource(src), false, `expected non-stub false for: ${src}`)
    }

    // Dynamic import detection handles comments and escaped slashes in `./plugin.js`.
    assert.equal(isLazyStubSource(`export default { setup: () => import("./plugin.js" /* ok */) }`), true)
    assert.equal(isLazyStubSource(`export default { setup: () => import(".\\/plugin.js") }`), true)
    assert.equal(isLazyStubSource(`export default { setup: () => obj.import("./plugin.js") }`), false)

    // Deeply nested template expressions terminate without crashing (fail-closed if parser hits RangeError).
    const deepTpl = "`${".repeat(3000) + "1" + "}`".repeat(3000)
    assert.ok(Array.isArray(findStaticImports(deepTpl)))

    // Repeated unterminated import / export clauses fail closed immediately.
    for (const hostile of [
      "import {x}\n".repeat(8000),
      "import a\n".repeat(8000),
      "export { x\n".repeat(8000),
      "import {x} ".repeat(8000),
    ]) {
      assert.ok(findStaticImports(hostile).length > 0)
    }
  })

  test("buildLazyStubSource rejects ASCII control characters in mcpOAuthConfig strings", () => {
    assert.throws(
      () =>
        buildLazyStubSource({
          ...BASE_SPEC,
          mcpOAuthConfig: { scope: "read\nwrite" },
        }),
      /control characters/,
    )
    assert.throws(
      () =>
        buildLazyStubSource({
          ...BASE_SPEC,
          mcpOAuthConfig: { client_id: "https://app.example.test/\x00client" },
        }),
      /control characters/,
    )
  })
})
