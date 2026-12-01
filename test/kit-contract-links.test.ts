import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { contractLinkFindings, contractPages } from "../src/kit/contract-links.ts"
import { main } from "../src/kit.ts"
import { fakeConformance } from "./support/kit.ts"
import { fullPlugin, write } from "./support/plugin.ts"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

const link = (path: string, ref = "master"): string => `https://github.com/we-the-rebel-alliance/plugin-contract/blob/${ref}/${path}`

const run = async (args: readonly string[]): Promise<{ readonly code: number; readonly out: string; readonly err: string }> => {
  let out = ""
  let err = ""
  const code = await main(args, {
    stdout: (text) => (out += text),
    stderr: (text) => (err += text),
    conformance: async () => fakeConformance(),
  })
  return { code, out, err }
}

describe("DOCS.contract-link", () => {
  test("check fails the old plugin-standard path with the right path as the next step, and passes the reference page", async () => {
    const plugin = fullPlugin()
    try {
      const agents = join(plugin.dir, "AGENTS.md")
      const text = readFileSync(agents, "utf8")
      write(agents, `${text}\n[the plugin standard](${link("docs/plugin-standard.md")})\n`)
      const failed = await run(["check", "--dir", plugin.dir])
      assert.equal(failed.code, 1)
      assert.match(failed.err, /ERROR DOCS\.contract-link AGENTS\.md: line \d+ links to docs\/plugin-standard\.md/)
      assert.match(failed.err, /docs\/reference\/plugin-standard\.md/)

      write(agents, `${text}\n[the plugin standard](${link("docs/reference/plugin-standard.md")})\n`)
      const passed = await run(["check", "--dir", plugin.dir])
      assert.equal(passed.code, 0)
      assert.doesNotMatch(passed.err, /DOCS\.contract-link/)
    } finally {
      plugin.cleanup()
    }
  })

  test("reads the path after a branch with a slash, ignores a query and a fragment, and leaves other repositories alone", () => {
    const plugin = fullPlugin()
    try {
      write(
        join(plugin.dir, "AGENTS.md"),
        [
          "[the standard](https://github.com/we-the-rebel-alliance/plugin-contract/blob/release/v0.1.1/docs/plugin-standard.md#the-standard)",
          "[the contract](https://github.com/we-the-rebel-alliance/plugin-contract/blob/v0.1.1/docs/reference/contract.md?plain=1)",
          "See https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/docs/reference/contract.md.",
          "[somebody else](https://github.com/other/repository/blob/master/docs/plugin-standard.md)",
          "[the guide](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/AGENTS.md)",
        ].join("\n"),
      )
      const findings = contractLinkFindings(plugin.dir)
      assert.equal(findings.length, 1)
      assert.equal(findings[0]?.path, "AGENTS.md")
      assert.match(findings[0]?.message ?? "", /docs\/plugin-standard\.md, which plugin-contract does not ship/)
      assert.match(findings[0]?.fix ?? "", /^Next step: change the link to docs\/reference\/plugin-standard\.md, where the page lives now\.$/)
    } finally {
      plugin.cleanup()
    }
  })

  test("names every path when a file name appears more than once, and asks for a shipped page when it appears nowhere", () => {
    const pages = ["docs/index.md", "docs/reference/index.md", "docs/reference/contract.md"]
    const plugin = fullPlugin()
    try {
      write(join(plugin.dir, "AGENTS.md"), `[the index](${link("docs/guide/index.md")})\n`)
      const [indexFinding] = contractLinkFindings(plugin.dir, pages)
      assert.match(indexFinding?.fix ?? "", /^Next step: change the link to one of docs\/index\.md, docs\/reference\/index\.md\.$/)

      write(join(plugin.dir, "AGENTS.md"), `[the guide](${link("docs/guide.md")})\n`)
      const [missingFinding] = contractLinkFindings(plugin.dir, pages)
      assert.match(missingFinding?.fix ?? "", /^Next step: remove the link, or point it at a page the contract ships under docs\/\.$/)
    } finally {
      plugin.cleanup()
    }
  })

  test("the built list is the docs tree the contract ships", () => {
    const shipped = JSON.parse(readFileSync(join(root, "dist", "contract-pages.json"), "utf8")) as string[]
    assert.deepEqual(shipped, contractPages())
    assert.ok(shipped.includes("docs/reference/plugin-standard.md"))
    assert.ok(shipped.includes("docs/reference/contract.md"))
    assert.equal(shipped.includes("docs/plugin-standard.md"), false)
  })
})
