import assert from "node:assert/strict"
import { execFile, execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { isReleaseVersion, runRelease, tagOf } from "../src/kit/release.ts"
import { KitError } from "../src/kit/types.ts"
import type { CommandContext, ConformanceRunner, Git } from "../src/kit/types.ts"
import { fakeConformance } from "./support/kit.ts"
import { fullPlugin, write } from "./support/plugin.ts"

const realGit: Git = (args, directory) =>
  new Promise((done) => {
    execFile("git", [...args], { cwd: directory, encoding: "utf8" }, (error, stdout, stderr) => {
      done({ code: error === null ? 0 : 1, stdout: stdout ?? "", stderr: stderr ?? "" })
    })
  })

const run = (directory: string, args: readonly string[]): void => {
  execFileSync("git", [...args], { cwd: directory, stdio: "pipe" })
}

const temp = (): { dir: string; cleanup: () => void } => {
  const dir = mkdtempSync(join(tmpdir(), "plugin-kit-release-"))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

interface Repository {
  readonly plugin: ReturnType<typeof fullPlugin>
  readonly origin: { dir: string; cleanup: () => void }
  cleanup(): void
}

/** A plugin directory as a real git repository, committed on master and pushed to a bare origin. */
function repository(version = "0.0.0-beta", options: { readonly changelog?: string } = {}): Repository {
  const plugin = fullPlugin()
  const pkg = JSON.parse(readFileSync(join(plugin.dir, "package.json"), "utf8")) as Record<string, unknown>
  pkg["version"] = version
  writeFileSync(join(plugin.dir, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`)
  write(join(plugin.dir, "CHANGELOG.md"), options.changelog ?? `# Changelog\n\n## [${version}] - 2026-11-24\n\n- Release ${version}.\n`)
  const origin = temp()
  run(origin.dir, ["init", "--bare", "-b", "master"])
  run(plugin.dir, ["init", "-b", "master"])
  run(plugin.dir, ["config", "user.email", "release@example.test"])
  run(plugin.dir, ["config", "user.name", "Release Test"])
  run(plugin.dir, ["add", "-A"])
  run(plugin.dir, ["commit", "-m", "initial"])
  run(plugin.dir, ["remote", "add", "origin", origin.dir])
  run(plugin.dir, ["push", "origin", "master"])
  return { plugin, origin, cleanup: () => { plugin.cleanup(); origin.cleanup() } }
}

const context = (dir: string, json = false): CommandContext & { out: () => string; err: () => string } => {
  let out = ""
  let err = ""
  const runner: ConformanceRunner = fakeConformance()
  return {
    dir,
    json,
    io: { stdout: (text) => (out += text), stderr: (text) => (err += text) },
    conformance: async () => runner,
    git: realGit,
    now: () => new Date("2026-11-24T12:34:56.000Z"),
    out: () => out,
    err: () => err,
  }
}

describe("the release's version line", () => {
  test("only the exact beta 0.0.N-beta line is a release version", () => {
    assert.equal(isReleaseVersion("0.0.0-beta"), true)
    assert.equal(isReleaseVersion("0.0.10-beta"), true)
    assert.equal(isReleaseVersion("0.0.10"), false)
    assert.equal(isReleaseVersion("0.0.01-beta"), false)
    assert.equal(isReleaseVersion("0.1.0-beta"), false)
    assert.equal(isReleaseVersion("1.2.3-rc.1"), false)
    assert.equal(isReleaseVersion("beta-v0.0.0"), false)
    assert.equal(tagOf("0.0.1-beta"), "beta-v0.0.1")
    assert.equal(tagOf("0.0.10-beta"), "beta-v0.0.10")
    assert.throws(() => tagOf("0.0.1"), /KIT_VERSION: "0\.0\.1" is not a beta release version/)
  })

  test("refuses a version outside 0.0.x before touching git", async () => {
    const local = temp()
    try {
      await assert.rejects(runRelease(context(local.dir), "1.2.3-rc.1", { dryRun: false }), /KIT_VERSION: "1\.2\.3-rc\.1" is not a release version\. Next step: /)
    } finally {
      local.cleanup()
    }
  })
})

describe("the release outside a plugin", () => {
  test("refuses a package.json with no capabilities before the check, and runs no conformance", async () => {
    const local = temp()
    try {
      write(join(local.dir, "package.json"), `${JSON.stringify({ name: "not-a-plugin", version: "0.0.1" }, null, 2)}\n`)
      let called = 0
      const answer: CommandContext = {
        dir: local.dir,
        json: false,
        io: { stdout: () => {}, stderr: () => {} },
        conformance: async () => {
          called += 1
          throw new Error("conformance ran outside a plugin")
        },
        git: realGit,
        now: () => new Date("2026-11-24T12:34:56.000Z"),
      }
      const error = await runRelease(answer, "0.0.1-beta", { dryRun: false }).then(
        () => undefined,
        (reason: unknown) => reason,
      )
      assert.ok(error instanceof KitError)
      assert.equal(error.code, "KIT_NOT_A_PLUGIN")
      assert.match(error.message, /not a plugin/)
      assert.match(error.message, /scripts\/stage-release\.mjs/)
      assert.equal(error.message.includes("\n"), false)
      assert.equal(called, 0)
    } finally {
      local.cleanup()
    }
  })
})

describe("the release's preparation and git guards", () => {
  test("tags a clean, level master whose version and changelog are prepared, and pushes nothing", async () => {
    const repo = repository("0.0.0-beta")
    try {
      const before = runGit(repo.plugin.dir, ["rev-parse", "HEAD"])
      const answer = context(repo.plugin.dir)
      assert.equal(await runRelease(answer, "0.0.0-beta", { dryRun: false }), 0)
      assert.match(answer.out(), /release: beta-v0\.0\.0 cut locally; push the tag yourself/)
      assert.equal(runGit(repo.plugin.dir, ["tag", "--list", "beta-v0.0.0"]), "beta-v0.0.0")
      assert.equal(runGit(repo.plugin.dir, ["rev-parse", "HEAD"]), before)
      // The tag is local: the bare origin has no tag and the same single commit.
      assert.equal(runGit(repo.origin.dir, ["tag", "--list"]), "")
      assert.equal(runGit(repo.origin.dir, ["rev-list", "--count", "master"]), "1")
      assert.equal(readFileSync(join(repo.plugin.dir, "CHANGELOG.md"), "utf8"), "# Changelog\n\n## [0.0.0-beta] - 2026-11-24\n\n- Release 0.0.0-beta.\n")
    } finally {
      repo.cleanup()
    }
  })

  test("dry-run writes no tag", async () => {
    const repo = repository("0.0.0-beta")
    try {
      const answer = context(repo.plugin.dir)
      assert.equal(await runRelease(answer, "0.0.0-beta", { dryRun: true }), 0)
      assert.match(answer.out(), /would cut beta-v0\.0\.0; checks and guards passed, no tag written/)
      assert.equal(runGit(repo.plugin.dir, ["tag", "--list"]), "")
    } finally {
      repo.cleanup()
    }
  })

  test("refuses a branch other than master", async () => {
    const repo = repository("0.0.0-beta")
    try {
      run(repo.plugin.dir, ["checkout", "-b", "feature"])
      await assert.rejects(runRelease(context(repo.plugin.dir), "0.0.0-beta", { dryRun: false }), /KIT_RELEASE\.branch: the release runs on feature, not master\. Next step: /)
      assert.equal(runGit(repo.plugin.dir, ["tag", "--list"]), "")
    } finally {
      repo.cleanup()
    }
  })

  test("refuses a dirty tree", async () => {
    const repo = repository("0.0.0-beta")
    try {
      write(join(repo.plugin.dir, "README.md"), `${readFileSync(join(repo.plugin.dir, "README.md"), "utf8")}\nchanged\n`)
      await assert.rejects(runRelease(context(repo.plugin.dir), "0.0.0-beta", { dryRun: false }), /KIT_RELEASE\.dirty: the working tree has uncommitted changes\. Next step: /)
      assert.equal(runGit(repo.plugin.dir, ["tag", "--list"]), "")
    } finally {
      repo.cleanup()
    }
  })

  test("refuses master that is not level with origin/master", async () => {
    const repo = repository("0.0.0-beta")
    try {
      write(join(repo.plugin.dir, "NOTES.md"), "local commit\n")
      run(repo.plugin.dir, ["add", "NOTES.md"])
      run(repo.plugin.dir, ["commit", "-m", "ahead"])
      await assert.rejects(runRelease(context(repo.plugin.dir), "0.0.0-beta", { dryRun: false }), /KIT_RELEASE\.origin: master is not level with origin\/master\. Next step: /)
      assert.equal(runGit(repo.plugin.dir, ["tag", "--list"]), "")
    } finally {
      repo.cleanup()
    }
  })

  test("requires the release version in package.json and its changelog section", async () => {
    const repo = repository("0.0.0-beta")
    try {
      const unprepared = context(repo.plugin.dir)
      assert.equal(await runRelease(unprepared, "0.0.1-beta", { dryRun: false }), 1)
      assert.match(unprepared.err(), /KIT_RELEASE\.version/)
      assert.match(unprepared.err(), /KIT_RELEASE\.changelog/)
      assert.equal(runGit(repo.plugin.dir, ["tag", "--list"]), "")
    } finally {
      repo.cleanup()
    }
  })

  test("a missing changelog is a finding, not a section the kit invents", async () => {
    const repo = repository("0.0.0-beta", { changelog: "# Changelog\n\n## Unreleased\n" })
    try {
      const answer = context(repo.plugin.dir)
      assert.equal(await runRelease(answer, "0.0.0-beta", { dryRun: false }), 1)
      assert.match(answer.err(), /KIT_RELEASE\.changelog CHANGELOG\.md: CHANGELOG\.md has no "## \[0\.0\.0-beta\]" section/)
      assert.match(readFileSync(join(repo.plugin.dir, "CHANGELOG.md"), "utf8"), /Unreleased/)
      assert.equal(runGit(repo.plugin.dir, ["tag", "--list"]), "")
    } finally {
      repo.cleanup()
    }
  })

  test("--json prints the tag and no files", async () => {
    const repo = repository("0.0.0-beta")
    try {
      const answer = context(repo.plugin.dir, true)
      assert.equal(await runRelease(answer, "0.0.0-beta", { dryRun: true }), 0)
      const parsed = JSON.parse(answer.out()) as { tag: string; dryRun: boolean; files?: unknown }
      assert.equal(parsed.tag, "beta-v0.0.0")
      assert.equal(parsed.dryRun, true)
      assert.equal(parsed.files, undefined)
    } finally {
      repo.cleanup()
    }
  })

  test("creates an annotated beta tag and refuses to move or reuse an existing tag", async () => {
    const repo = repository("0.0.0-beta")
    try {
      const answer = context(repo.plugin.dir)
      assert.equal(await runRelease(answer, "0.0.0-beta", { dryRun: false }), 0)
      assert.equal(runGit(repo.plugin.dir, ["cat-file", "-t", "beta-v0.0.0"]), "tag")
      const before = runGit(repo.plugin.dir, ["rev-parse", "beta-v0.0.0"])
      await assert.rejects(runRelease(context(repo.plugin.dir), "0.0.0-beta", { dryRun: false }), /KIT_RELEASE\.tag: tag beta-v0\.0\.0 already exists/)
      assert.equal(runGit(repo.plugin.dir, ["rev-parse", "beta-v0.0.0"]), before)
    } finally {
      repo.cleanup()
    }
  })

  test("reports a lockfile version that contradicts package.json or the changelog", async () => {
    const repo = repository("0.0.0-beta")
    try {
      write(join(repo.plugin.dir, "package-lock.json"), `${JSON.stringify({ name: "@we-the-rebel-alliance/acme-plugin", version: "0.0.1-beta", lockfileVersion: 3, packages: { "": { version: "0.0.1-beta" } } }, null, 2)}\n`)
      const answer = context(repo.plugin.dir)
      assert.equal(await runRelease(answer, "0.0.0-beta", { dryRun: true }), 1)
      assert.match(answer.err(), /KIT_RELEASE\.lockfile/)
      assert.match(answer.err(), /not the release version 0\.0\.0-beta/)
      assert.equal(runGit(repo.plugin.dir, ["tag", "--list"]), "")
    } finally {
      repo.cleanup()
    }
  })
})

/** Run a real git command and return its trimmed stdout. */
function runGit(directory: string, args: readonly string[]): string {
  return execFileSync("git", [...args], { cwd: directory, encoding: "utf8" }).trim()
}
