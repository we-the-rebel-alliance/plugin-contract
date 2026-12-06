import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { main } from "../src/kit.ts"
import { packageFindings, sumsFindings } from "../src/kit/package-rules.ts"
import { fakeConformance } from "./support/kit.ts"
import { fullPlugin, write } from "./support/plugin.ts"

const emptySum = "0".repeat(64)
const sum = (name: string, digest = emptySum): string => `${digest}  ${name}\n`

describe("KIT_PACKAGE", () => {
  test("a private package with no publish path passes", () => {
    const plugin = fullPlugin()
    try {
      assert.deepEqual(packageFindings(plugin.dir, { name: "@we-the-rebel-alliance/acme-plugin", private: true }), [])
    } finally {
      plugin.cleanup()
    }
  })

  test('refuses a package that is not "private": true, or that carries publishConfig', () => {
    const plugin = fullPlugin()
    try {
      assert.deepEqual(packageFindings(plugin.dir, { name: "acme" }).map((finding) => finding.id), ["KIT_PACKAGE.private"])
      assert.deepEqual(packageFindings(plugin.dir, { private: true, publishConfig: { access: "public" } }).map((finding) => finding.id), ["KIT_PACKAGE.publish-config"])
    } finally {
      plugin.cleanup()
    }
  })

  test("refuses npm publish and NPM_TOKEN in a package script, a workflow and a .npmrc", () => {
    const plugin = fullPlugin()
    try {
      const findings = packageFindings(plugin.dir, { private: true, scripts: { release: "npm publish" } })
      assert.deepEqual(findings.map((finding) => [finding.id, finding.path]), [["KIT_PACKAGE.publish", "package.json"]])

      write(join(plugin.dir, ".github", "workflows", "release.yml"), "steps:\n  - run: npm publish --access public\n  - run: echo $NPM_TOKEN\n")
      write(join(plugin.dir, ".npmrc"), "//registry.npmjs.org/:_authToken=${NPM_TOKEN}\n")
      const fromFiles = packageFindings(plugin.dir, { private: true })
      assert.deepEqual(fromFiles.map((finding) => [finding.id, finding.path]).sort(), [
        ["KIT_PACKAGE.npm-token", ".github/workflows/release.yml"],
        ["KIT_PACKAGE.npmrc", ".npmrc"],
        ["KIT_PACKAGE.publish", ".github/workflows/release.yml"],
      ])
    } finally {
      plugin.cleanup()
    }
  })

  test("check fails a plugin whose package is not private, and a plugin that publishes to npm", async () => {
    const plugin = fullPlugin()
    try {
      const file = join(plugin.dir, "package.json")
      const pkg = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>
      write(file, `${JSON.stringify({ ...pkg, private: false, scripts: { release: "npm publish" } }, null, 2)}\n`)
      let stderr = ""
      const code = await main(["check", "--dir", plugin.dir], {
        stdout: () => {},
        stderr: (text) => (stderr += text),
        conformance: async () => fakeConformance(),
      })
      assert.equal(code, 1)
      assert.match(stderr, /ERROR KIT_PACKAGE\.private package\.json/)
      assert.match(stderr, /ERROR KIT_PACKAGE\.publish package\.json/)
    } finally {
      plugin.cleanup()
    }
  })
})

describe("KIT_SUMS", () => {
  test("accepts bare names at the root and under release/", () => {
    const plugin = fullPlugin()
    try {
      write(join(plugin.dir, "SHA256SUMS"), sum("acme-plugin-0.0.0.tgz"))
      write(join(plugin.dir, "release", "SHA256SUMS"), `${sum("acme-plugin-0.0.0.tgz")}${sum("conformance.json")}`)
      assert.deepEqual(sumsFindings(plugin.dir), [])
    } finally {
      plugin.cleanup()
    }
  })

  test("refuses a ./ prefix, a path, a malformed line, a duplicate and an empty file", () => {
    const plugin = fullPlugin()
    try {
      write(join(plugin.dir, "SHA256SUMS"), `${sum("./acme-plugin-0.0.0.tgz")}${sum("release/conformance.json")}not a sum\n${sum("acme-plugin-0.0.0.tgz")}${sum("acme-plugin-0.0.0.tgz")}`)
      assert.deepEqual(sumsFindings(plugin.dir).map((finding) => finding.id), ["KIT_SUMS.prefix", "KIT_SUMS.name", "KIT_SUMS.line", "KIT_SUMS.duplicate"])
      write(join(plugin.dir, "SHA256SUMS"), "")
      assert.deepEqual(sumsFindings(plugin.dir).map((finding) => finding.id), ["KIT_SUMS.empty"])
    } finally {
      plugin.cleanup()
    }
  })

  test("refuses a .minisig that SHA256SUMS does not list, and accepts one that it does", () => {
    const plugin = fullPlugin()
    try {
      write(join(plugin.dir, "release", "SHA256SUMS"), sum("acme-plugin-0.0.0.tgz"))
      write(join(plugin.dir, "release", "SHA256SUMS.minisig"), "untrusted comment: signature\n")
      assert.deepEqual(sumsFindings(plugin.dir).map((finding) => finding.id), ["KIT_SUMS.minisig"])
      write(join(plugin.dir, "release", "SHA256SUMS"), `${sum("acme-plugin-0.0.0.tgz")}${sum("SHA256SUMS.minisig")}`)
      assert.deepEqual(sumsFindings(plugin.dir), [])
    } finally {
      plugin.cleanup()
    }
  })

  test("check fails a release whose SHA256SUMS carries ./", async () => {
    const plugin = fullPlugin()
    try {
      write(join(plugin.dir, "release", "SHA256SUMS"), sum("./acme-plugin-0.0.0.tgz"))
      let stderr = ""
      const code = await main(["check", "--dir", plugin.dir], {
        stdout: () => {},
        stderr: (text) => (stderr += text),
        conformance: async () => fakeConformance(),
      })
      assert.equal(code, 1)
      assert.match(stderr, /ERROR KIT_SUMS\.prefix release\/SHA256SUMS: line 1 names "\.\/acme-plugin-0\.0\.0\.tgz"/)
    } finally {
      plugin.cleanup()
    }
  })
})
