/**
 * `scripts/supported-check.mjs` against a fake GitHub answer: a row that matches its manifest and Release passes, and a
 * row with one changed cell or a Release without its report fails with the plugin and the cell named.
 */
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { supportedCells } from "../src/kit.ts"
import { manifest } from "./support/plugin.ts"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const script = join(root, "scripts", "supported-check.mjs")

const value = manifest({ plugin: { ...manifest().plugin, name: "acme" } })
const pkg = {
  name: "@we-the-rebel-alliance/acme-plugin",
  version: "0.0.1",
  repository: { url: "https://github.com/we-the-rebel-alliance/acme-plugin" },
  capabilities: value,
}

interface Release {
  readonly conformance?: string | undefined
  readonly sums?: boolean | undefined
}

interface Run {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

/** One fake GitHub answer: the package at its tag, and its Release when the case has one. */
async function withFakeGitHub(release: Release | undefined, run: (api: string) => Promise<void>, packageValue: unknown = pkg): Promise<void> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "127.0.0.1"}`)
    const send = (status: number, body: string, type = "application/json"): void => {
      response.writeHead(status, { "content-type": type })
      response.end(body)
    }
    if (url.pathname === "/repos/we-the-rebel-alliance/acme-plugin/contents/package.json" && url.searchParams.get("ref") === "v0.0.1") {
      send(200, JSON.stringify({ encoding: "base64", content: Buffer.from(JSON.stringify(packageValue)).toString("base64") }))
      return
    }
    if (url.pathname === "/repos/we-the-rebel-alliance/acme-plugin/releases/tags/v0.0.1" && release !== undefined) {
      const base = `http://${request.headers.host}`
      const assets = []
      if (release.conformance !== undefined) assets.push({ name: "conformance.json", url: `${base}/assets/conformance.json` })
      if (release.sums !== false) assets.push({ name: "SHA256SUMS", url: `${base}/assets/SHA256SUMS` })
      send(200, JSON.stringify({ tag_name: "v0.0.1", assets }))
      return
    }
    if (url.pathname === "/assets/conformance.json" && release?.conformance !== undefined) {
      send(200, release.conformance)
      return
    }
    if (url.pathname === "/assets/SHA256SUMS" && release?.sums !== false) {
      send(200, "sums\n", "text/plain")
      return
    }
    send(404, JSON.stringify({ message: "Not Found" }))
  })
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
  const address = server.address()
  assert.ok(address !== null && typeof address === "object")
  try {
    await run(`http://127.0.0.1:${address.port}`)
  } finally {
    await new Promise<void>((closed) => server.close(() => closed()))
  }
}

/** A copy of the matrix with one data-source row, as SUPPORTED.md writes it, and an empty private list. */
function matrix(cells: readonly string[]): { readonly file: string; readonly privateFile: string; cleanup: () => void } {
  const directory = mkdtempSync(join(tmpdir(), "supported-check-"))
  const file = join(directory, "SUPPORTED.md")
  const privateFile = join(directory, "supported-private.json")
  writeFileSync(
    file,
    [
      "# Supported plugins",
      "",
      "## Data sources",
      "",
      "| Plugin | Repository | Tag | Accounts | Sources (kind: reads/output) | Write classes | Signals | Suggested cadence | Wave | Status |",
      "|---|---|---|---|---|---|---|---|---|---|",
      `| ${cells.join(" | ")} |`,
      "",
    ].join("\n"),
  )
  writeFileSync(privateFile, "{}\n")
  return { file, privateFile, cleanup: () => rmSync(directory, { recursive: true, force: true }) }
}

/** A private-repository list, as the workflow's exemption file holds it. */
function privateList(entries: Readonly<Record<string, string>>): { readonly file: string; cleanup: () => void } {
  const directory = mkdtempSync(join(tmpdir(), "supported-private-"))
  const file = join(directory, "supported-private.json")
  writeFileSync(file, `${JSON.stringify(entries, null, 2)}\n`)
  return { file, cleanup: () => rmSync(directory, { recursive: true, force: true }) }
}

/** The script as CI runs it, with the fake answer in place of api.github.com. */
function run(file: string, api: string, privateFile?: string): Promise<Run> {
  const args = [script, "--matrix", file, "--api", api]
  if (privateFile !== undefined) args.push("--private", privateFile)
  return new Promise((done) => {
    execFile(process.execPath, args, { env: { ...process.env, GITHUB_TOKEN: "test-token" } }, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === "number" ? error.code : 1
      done({ code, stdout, stderr })
    })
  })
}

const cells = supportedCells(value, "acme-plugin", "0.0.1", { wave: "pilot", status: "supported" })

/** The same package whose manifest was tested on an earlier release inside the range, as a pre-Wave 2 tag declares. */
function historicalPackage(tested: string[]): typeof pkg {
  const changed = manifest({ plugin: { ...manifest().plugin, name: "acme", host: { opencode: ">=2.4.1 <2.5.0" as never, tested } } })
  return { ...pkg, capabilities: changed }
}

describe("the SUPPORTED.md check", () => {
  test("passes when every cell and the supported Release match the plugin at its tag", async () => {
    const copy = matrix(cells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ command: "check", ok: true, findings: [] }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile)
        assert.equal(answer.code, 0, answer.stderr)
        assert.equal(answer.stderr, "")
        assert.match(answer.stdout, /supported-check: 1 rows match their manifests at their tags; 1 supported Releases carry conformance\.json with "ok": true and SHA256SUMS/)
      })
    } finally {
      copy.cleanup()
    }
  })

  test("fails with the plugin and cell when one cell differs from the manifest", async () => {
    const changed = [...cells]
    changed[7] = "2 min"
    const copy = matrix(changed)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.row: acme's Suggested cadence is "2 min", but its manifest at v0\.0\.1 makes "5 min"/)
      })
    } finally {
      copy.cleanup()
    }
  })

  test("fails with the plugin when the Release has no conformance.json", async () => {
    const copy = matrix(cells)
    try {
      await withFakeGitHub({ sums: true }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.release: acme's Release at v0\.0\.1 has no conformance\.json/)
      })
    } finally {
      copy.cleanup()
    }
  })

  test("fails with the plugin when the Release has no SHA256SUMS", async () => {
    const copy = matrix(cells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }), sums: false }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.release: acme's Release at v0\.0\.1 has no SHA256SUMS/)
      })
    } finally {
      copy.cleanup()
    }
  })

  test("accepts a tag tested on an earlier release inside the range, while the cells still match", async () => {
    const copy = matrix(cells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile)
        assert.equal(answer.code, 0, answer.stderr)
        assert.match(answer.stdout, /supported-check: 1 rows match their manifests at their tags/)
      }, historicalPackage(["2.4.1"]))
    } finally {
      copy.cleanup()
    }
  })

  test("refuses a tested release outside the range even for a historical tag", async () => {
    const copy = matrix(cells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.manifest: acme's capabilities at v0\.0\.1 do not validate/)
        assert.match(answer.stderr, /capabilities\.plugin\.host\.tested: must list released OpenCode versions inside >=2\.4\.1 <2\.5\.0/)
      }, historicalPackage(["2.6.0"]))
    } finally {
      copy.cleanup()
    }
  })

  test("refuses a tested entry that is not a released version even for a historical tag", async () => {
    const copy = matrix(cells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /capabilities\.plugin\.host\.tested: must list released OpenCode versions inside >=2\.4\.1 <2\.5\.0/)
      }, historicalPackage(["2.4"]))
    } finally {
      copy.cleanup()
    }
  })

  test("fails with the plugin when conformance.json is not ok", async () => {    const copy = matrix(cells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ command: "check", ok: false, findings: [] }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.release: acme's conformance\.json at v0\.0\.1 has "ok": false/)
      })
    } finally {
      copy.cleanup()
    }
  })

  test("skips a private repository with its reason, and passes on the public rows", async () => {
    const copy = matrix(cells)
    const exempt = privateList({ "acme-plugin": "the test repository is private" })
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, exempt.file)
        assert.equal(answer.code, 0, answer.stderr)
        assert.match(answer.stderr, /SUPPORTED\.private: acme's repository acme-plugin is exempt: the test repository is private/)
        assert.match(answer.stdout, /supported-check: 0 rows match their manifests at their tags; 0 supported Releases carry conformance\.json with "ok": true and SHA256SUMS; 1 private row is exempt/)
      })
    } finally {
      copy.cleanup()
      exempt.cleanup()
    }
  })

  test("fails when an exemption names a repository with no row", async () => {
    const copy = matrix(cells)
    const exempt = privateList({ "gone-plugin": "the test repository is private" })
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, exempt.file)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.private: gone-plugin is exempt in .*supported-private\.json, but SUPPORTED\.md has no row for it/)
      })
    } finally {
      copy.cleanup()
      exempt.cleanup()
    }
  })
})
