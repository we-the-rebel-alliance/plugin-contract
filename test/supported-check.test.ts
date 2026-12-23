/**
 * `scripts/supported-check.mjs` against a fake GitHub answer: a row that matches its manifest and Release passes, and a
 * row with one changed cell or a Release without its report fails with the plugin and the cell named. The v2 checker
 * refuses historical declarations, while `--reader historical` runs the real isolated pinned v1 reader for v1 fixtures.
 */
import assert from "node:assert/strict"
import { execFile, execFileSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { supportedCells } from "../src/kit.ts"
import { manifest } from "./support/plugin.ts"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const script = join(root, "scripts", "supported-check.mjs")
const pinnedV1Commit = "06404083bb6a9f201e05c95410afefcbee0ca570"
const pinnedV1Tree = "8d5c2e956391372babe610792abeecfaaa52aa95"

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

interface Target {
  readonly repository: string
  readonly tag: string
}

const acmeTarget: Target = { repository: "acme-plugin", tag: "v0.0.1" }
const glyphTarget: Target = { repository: "glyph-plugin", tag: "v0.0.0" }

/** One fake GitHub answer: the package at its tag, and its Release when the case has one. */
async function withFakeGitHub(
  release: Release | undefined,
  run: (api: string) => Promise<void>,
  packageValue: unknown = pkg,
  target: Target = acmeTarget,
): Promise<void> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "127.0.0.1"}`)
    const send = (status: number, body: string, type = "application/json"): void => {
      response.writeHead(status, { "content-type": type })
      response.end(body)
    }
    if (url.pathname === `/repos/we-the-rebel-alliance/${target.repository}/contents/package.json` && url.searchParams.get("ref") === target.tag) {
      send(200, JSON.stringify({ encoding: "base64", content: Buffer.from(JSON.stringify(packageValue)).toString("base64") }))
      return
    }
    if (url.pathname === `/repos/we-the-rebel-alliance/${target.repository}/releases/tags/${target.tag}` && release !== undefined) {
      const base = `http://${request.headers.host}`
      const assets = []
      if (release.conformance !== undefined) assets.push({ name: "conformance.json", url: `${base}/assets/conformance.json` })
      if (release.sums !== false) assets.push({ name: "SHA256SUMS", url: `${base}/assets/SHA256SUMS` })
      send(200, JSON.stringify({ tag_name: target.tag, assets }))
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

/** One local Git command in a fixture repository. */
function gitFixture(directory: string, args: readonly string[]): string {
  return execFileSync("git", ["--no-replace-objects", ...args], {
    cwd: directory,
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  }).trim()
}

/** The script as CI runs it, with the fake answer in place of api.github.com. */
function runIn(directory: string, scriptPath: string, file: string, api: string, privateFile?: string, extraArgs: readonly string[] = []): Promise<Run> {
  const args = [scriptPath, ...extraArgs, "--matrix", file, "--api", api]
  if (privateFile !== undefined) args.push("--private", privateFile)
  return new Promise((done) => {
    execFile(process.execPath, args, { cwd: directory, env: { ...process.env, GITHUB_TOKEN: "test-token" } }, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === "number" ? error.code : 1
      done({ code, stdout, stderr })
    })
  })
}

function run(file: string, api: string, privateFile?: string, extraArgs: readonly string[] = []): Promise<Run> {
  return runIn(root, script, file, api, privateFile, extraArgs)
}

/** A parentless beta equivalent whose only root commit holds the current scripts and dist. */
function betaRepository(): { directory: string; cleanup: () => void } {
  const directory = mkdtempSync(join(tmpdir(), "supported-check-beta-"))
  try {
    mkdirSync(join(directory, "scripts"), { recursive: true })
    cpSync(join(root, "dist"), join(directory, "dist"), { recursive: true })
    cpSync(join(root, "scripts", "supported-check.mjs"), join(directory, "scripts", "supported-check.mjs"))
    cpSync(join(root, "scripts", "supported-check-historical.mjs"), join(directory, "scripts", "supported-check-historical.mjs"))
    gitFixture(directory, ["init", "-q"])
    gitFixture(directory, ["add", "scripts", "dist"])
    gitFixture(directory, ["-c", "user.name=Supported Check Tests", "-c", "user.email=supported-check@example.invalid", "commit", "-q", "-m", "parentless beta root"])
    return { directory, cleanup: () => rmSync(directory, { recursive: true, force: true }) }
  } catch (error) {
    rmSync(directory, { recursive: true, force: true })
    throw error
  }
}

/** The public tag that retains the pinned v1 commit, where this clone has it. */
const localV1Tag = (() => {
  try {
    return {
      commit: gitFixture(root, ["rev-parse", "--verify", "refs/tags/v0.0.0-beta^{commit}"]),
      tree: gitFixture(root, ["rev-parse", "--verify", "refs/tags/v0.0.0-beta^{tree}"]),
    }
  } catch {
    return undefined
  }
})()

/**
 * A bare remote with two parentless roots: the beta tree on main and, when requested, the actual pinned v1 commit
 * under the ordinary public tag v0.0.0-beta.
 */
function parentlessRemote(options: { readonly withPin?: boolean } = {}): { directory: string; cleanup: () => void } {
  const parent = mkdtempSync(join(tmpdir(), "supported-check-remote-"))
  const remote = join(parent, "remote.git")
  const beta = betaRepository()
  const donorParent = mkdtempSync(join(tmpdir(), "supported-check-donor-"))
  const donor = join(donorParent, "donor.git")
  try {
    gitFixture(parent, ["init", "--bare", "-q", remote])
    gitFixture(beta.directory, ["remote", "add", "origin", pathToFileURL(remote).href])
    gitFixture(beta.directory, ["push", "--quiet", "origin", "HEAD:refs/heads/main"])
    if (options.withPin !== false) {
      gitFixture(donorParent, ["init", "--bare", "-q", donor])
      const sourceObjects = resolve(root, gitFixture(root, ["rev-parse", "--git-path", "objects"]))
      mkdirSync(join(donor, "objects", "info"), { recursive: true })
      writeFileSync(join(donor, "objects", "info", "alternates"), `${sourceObjects}\n`)
      gitFixture(donor, ["-c", "user.name=Supported Check Tests", "-c", "user.email=supported-check@example.invalid", "tag", "-a", "v0.0.0-beta", pinnedV1Commit, "-m", "Retained v1 pin"])
      gitFixture(donor, ["push", "--quiet", pathToFileURL(remote).href, "refs/tags/v0.0.0-beta:refs/tags/v0.0.0-beta"])
    }
    return { directory: remote, cleanup: () => rmSync(parent, { recursive: true, force: true }) }
  } catch (error) {
    rmSync(parent, { recursive: true, force: true })
    throw error
  } finally {
    beta.cleanup()
    rmSync(donorParent, { recursive: true, force: true })
  }
}

/** Fetch ordinary branch and tag refspecs as checkout does, then check out the parentless beta root. */
function checkoutRemote(remote: string): { directory: string; cleanup: () => void } {
  const parent = mkdtempSync(join(tmpdir(), "supported-check-checkout-"))
  const directory = join(parent, "repo")
  try {
    gitFixture(parent, ["init", "-q", directory])
    gitFixture(directory, ["remote", "add", "origin", pathToFileURL(remote).href])
    gitFixture(directory, [
      "fetch", "--quiet", "--prune", "--no-recurse-submodules", "origin",
      "+refs/heads/*:refs/remotes/origin/*",
      "+refs/tags/*:refs/tags/*",
    ])
    gitFixture(directory, ["checkout", "-q", "-B", "main", "origin/main"])
    return { directory, cleanup: () => rmSync(parent, { recursive: true, force: true }) }
  } catch (error) {
    rmSync(parent, { recursive: true, force: true })
    throw error
  }
}

/** A cold shallow clone of a beta repository: only its tip commit is present. */
function shallowClone(source: string): { directory: string; cleanup: () => void } {
  const parent = mkdtempSync(join(tmpdir(), "supported-check-shallow-"))
  const directory = join(parent, "repo")
  try {
    gitFixture(parent, ["clone", "--quiet", "--depth", "1", "--no-local", pathToFileURL(source).href, directory])
    return { directory, cleanup: () => rmSync(parent, { recursive: true, force: true }) }
  } catch (error) {
    rmSync(parent, { recursive: true, force: true })
    throw error
  }
}

const cells = supportedCells(value, "acme-plugin", "0.0.1", { wave: "pilot", status: "supported" })

/** The same package whose manifest was tested on an earlier release inside the range, as a pre-Wave 2 tag declares. */
function historicalPackage(tested: string[]): typeof pkg {
  const changed = manifest({ plugin: { ...manifest().plugin, name: "acme", host: { opencode: ">=2.4.1 <2.5.0" as never, tested: tested as never } } })
  return { ...pkg, capabilities: changed }
}

/** A historical v1 fixture, read from the shared legacy declaration fixture with its tag's host range. */
const legacy = JSON.parse(readFileSync(join(root, "fixtures", "v2", "legacy.json"), "utf8")) as { plugin: { host: unknown; [key: string]: unknown }; [key: string]: unknown }
const glyphCells = ["glyph", "`glyph-plugin`", "v0.0.0", "none", "none", "write", "none", "none", "pilot", "supported"]

function historicalV1Package(
  host: { readonly opencode: string; readonly tested: readonly string[] } = { opencode: ">=2.4.1 <2.5.0", tested: ["2.4.1"] },
): unknown {
  const capabilities = structuredClone(legacy)
  capabilities.plugin.host = host
  return {
    name: "@we-the-rebel-alliance/glyph-plugin",
    version: "0.0.0",
    repository: { url: "https://github.com/we-the-rebel-alliance/glyph-plugin" },
    capabilities,
  }
}

const historicalArgs = ["--reader", "historical"] as const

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

  test("v2 checker rejects a v1 declaration instead of falling back to history", async () => {
    const copy = matrix(glyphCells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.manifest: glyph's capabilities at v0\.0\.0 do not validate/)
        assert.match(answer.stderr, /capabilities\.version: must be the number 2/)
      }, historicalV1Package(), glyphTarget)
    } finally {
      copy.cleanup()
    }
  })

  test("v2 checker rejects a historical host range even if the cells match", async () => {
    const copy = matrix(cells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /capabilities\.plugin\.host\.opencode/)
      }, historicalPackage(["2.4.1"]))
    } finally {
      copy.cleanup()
    }
  })

  test("v2 checker refuses a tested release outside the range", async () => {
    const copy = matrix(cells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.manifest: acme's capabilities at v0\.0\.1 do not validate/)
        assert.match(answer.stderr, /capabilities\.plugin\.host\.tested/)
      }, historicalPackage(["2.6.0"]))
    } finally {
      copy.cleanup()
    }
  })

  test("v2 checker refuses a tested entry that is not a released version", async () => {
    const copy = matrix(cells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /capabilities\.plugin\.host\.tested/)
      }, historicalPackage(["2.4"]))
    } finally {
      copy.cleanup()
    }
  })

  test("the historical reader pins the full v1 commit and tree identity", async () => {
    const reader = (await import(pathToFileURL(join(root, "scripts", "supported-check-historical.mjs")).href)) as {
      readonly HISTORICAL_V1_COMMIT: string
      readonly HISTORICAL_V1_TREE: string
    }
    assert.equal(reader.HISTORICAL_V1_COMMIT, "06404083bb6a9f201e05c95410afefcbee0ca570")
    assert.equal(reader.HISTORICAL_V1_TREE, "8d5c2e956391372babe610792abeecfaaa52aa95")
  })

  test("the public v0.0.0-beta tag retains the pinned v1 commit where available", { skip: localV1Tag === undefined ? "refs/tags/v0.0.0-beta is not in this clone" : false }, () => {
    assert.deepEqual(localV1Tag, { commit: pinnedV1Commit, tree: pinnedV1Tree })
  })

  test("the isolated historical reader accepts a v1 tag tested on a prior range", async () => {
    const copy = matrix(glyphCells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile, historicalArgs)
        assert.equal(answer.code, 0, answer.stderr)
        assert.equal(answer.stderr, "")
        assert.match(answer.stdout, /supported-check: 1 rows match their manifests at their tags; 1 supported Releases carry conformance\.json with "ok": true and SHA256SUMS/)
      }, historicalV1Package(), glyphTarget)
    } finally {
      copy.cleanup()
    }
  })

  test("the isolated historical reader rejects a tested release outside the historical range", async () => {
    const copy = matrix(glyphCells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile, historicalArgs)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.manifest: glyph's capabilities at v0\.0\.0 do not validate/)
        assert.match(answer.stderr, /capabilities\.plugin\.host\.tested: must list released OpenCode versions inside >=2\.4\.1 <2\.5\.0/)
      }, historicalV1Package({ opencode: ">=2.4.1 <2.5.0", tested: ["2.6.0"] }), glyphTarget)
    } finally {
      copy.cleanup()
    }
  })

  test("the isolated historical reader rejects an unreleased tested entry", async () => {
    const copy = matrix(glyphCells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile, historicalArgs)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.manifest: glyph's capabilities at v0\.0\.0 do not validate/)
        assert.match(answer.stderr, /capabilities\.plugin\.host\.tested: must list released OpenCode versions inside >=2\.4\.1 <2\.5\.0/)
      }, historicalV1Package({ opencode: ">=2.4.1 <2.5.0", tested: ["2.4"] }), glyphTarget)
    } finally {
      copy.cleanup()
    }
  })

  test("the isolated historical reader refuses a v2 declaration", async () => {
    const copy = matrix(cells)
    try {
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await run(copy.file, api, copy.privateFile, historicalArgs)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.manifest: acme's capabilities at v0\.0\.1 do not validate/)
        assert.match(answer.stderr, /capabilities\.version:/)
      })
    } finally {
      copy.cleanup()
    }
  })

  test("a cold shallow checkout fails with an explicit pinned-reader diagnostic", async () => {
    const beta = betaRepository()
    const shallow = shallowClone(beta.directory)
    const copy = matrix(glyphCells)
    try {
      assert.equal(gitFixture(shallow.directory, ["rev-parse", "--is-shallow-repository"]), "true")
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await runIn(shallow.directory, join(shallow.directory, "scripts", "supported-check.mjs"), copy.file, api, copy.privateFile, historicalArgs)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /pinned v1 commit 06404083bb6a9f201e05c95410afefcbee0ca570 is not in the local Git object store/)
        assert.match(answer.stderr, /fetch-depth: 0/)
        assert.match(answer.stderr, /retained tag v0\.0\.0-beta or a retained branch/)
        assert.match(answer.stderr, /never downloads historical source/)
      }, historicalV1Package(), glyphTarget)
    } finally {
      shallow.cleanup()
      beta.cleanup()
      copy.cleanup()
    }
  })

  test("a two-tree parentless remote fetched by ordinary heads and tags refspecs succeeds through v0.0.0-beta", async () => {
    const remote = parentlessRemote()
    const checkout = checkoutRemote(remote.directory)
    const copy = matrix(glyphCells)
    try {
      assert.equal(gitFixture(remote.directory, ["rev-parse", "refs/tags/v0.0.0-beta^{commit}"]), pinnedV1Commit)
      assert.equal(gitFixture(remote.directory, ["rev-parse", "refs/tags/v0.0.0-beta^{tree}"]), pinnedV1Tree)
      assert.notEqual(gitFixture(remote.directory, ["rev-parse", "refs/heads/main^{tree}"]), pinnedV1Tree)
      assert.equal(gitFixture(remote.directory, ["rev-list", "--parents", "-n", "1", "refs/heads/main"]), gitFixture(remote.directory, ["rev-parse", "refs/heads/main"]))
      assert.equal(gitFixture(remote.directory, ["rev-list", "--parents", "-n", "1", "refs/tags/v0.0.0-beta^{commit}"]), pinnedV1Commit)
      assert.equal(gitFixture(checkout.directory, ["rev-parse", "refs/tags/v0.0.0-beta^{commit}"]), pinnedV1Commit)
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await runIn(checkout.directory, join(checkout.directory, "scripts", "supported-check.mjs"), copy.file, api, copy.privateFile, historicalArgs)
        assert.equal(answer.code, 0, answer.stderr)
        assert.equal(answer.stderr, "")
        assert.match(answer.stdout, /supported-check: 1 rows match their manifests at their tags; 1 supported Releases carry conformance\.json with "ok": true and SHA256SUMS/)
      }, historicalV1Package(), glyphTarget)
    } finally {
      checkout.cleanup()
      remote.cleanup()
      copy.cleanup()
    }
  })

  test("the checker fails closed when the ordinary refs do not make the pinned commit reachable", async () => {
    const remote = parentlessRemote({ withPin: false })
    const checkout = checkoutRemote(remote.directory)
    const copy = matrix(glyphCells)
    try {
      assert.equal(gitFixture(checkout.directory, ["rev-parse", "refs/remotes/origin/main"]).length, 40)
      let pinnedPresent = true
      try {
        gitFixture(checkout.directory, ["cat-file", "-e", `${pinnedV1Commit}^{commit}`])
      } catch {
        pinnedPresent = false
      }
      assert.equal(pinnedPresent, false)
      await withFakeGitHub({ conformance: JSON.stringify({ ok: true }) }, async (api) => {
        const answer = await runIn(checkout.directory, join(checkout.directory, "scripts", "supported-check.mjs"), copy.file, api, copy.privateFile, historicalArgs)
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /pinned v1 commit 06404083bb6a9f201e05c95410afefcbee0ca570 is not in the local Git object store/)
        assert.match(answer.stderr, /fetch-depth: 0/)
        assert.match(answer.stderr, /retained tag v0\.0\.0-beta or a retained branch/)
        assert.match(answer.stderr, /never downloads historical source/)
      }, historicalV1Package(), glyphTarget)
    } finally {
      checkout.cleanup()
      remote.cleanup()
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
