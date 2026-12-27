/**
 * The raw package staging helper and the canonical sidecar cold-install verifier on a real committed copy of this
 * repository and deterministic synthetic release-contract sidecars. The synthetic sidecars are local test fixtures,
 * never a seal, signature, publication receipt or release claim.
 */
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { accessSync, chmodSync, constants, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { after, before, describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { gunzipSync, gzipSync } from "node:zlib"
import { CONTRACT_VERSION } from "../src/index.ts"
import { checkStagedDependency, verifyStagedDirectory } from "../src/release.ts"
import { SCHEMAS } from "../src/schemas.ts"
import { createOwnedOutput, rollbackOwnedOutput, verifyOwnedOutput } from "../scripts/owned-output.mjs"
import { syntheticBundle, syntheticReceipt, writeSyntheticRelease } from "./support/release.ts"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const stageScript = join(root, "scripts", "stage-release.mjs")
const legacyScript = join(root, "scripts", "release.mjs")
const coldScript = join(root, "scripts", "cold-install.mjs")
const REPOSITORY = "we-the-rebel-alliance/plugin-contract"
const TAG = "beta-v0.0.0"
const VERSION = "0.0.0-beta"

const run = (command: string, args: readonly string[], options: { readonly cwd?: string; readonly env?: NodeJS.ProcessEnv } = {}): { readonly code: number; readonly stdout: string; readonly stderr: string } => {
  const result = spawnSync(command, [...args], { cwd: options.cwd ?? root, encoding: "utf8", env: options.env ?? process.env })
  return { code: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" }
}

const isBunRuntime = typeof (process.versions as Record<string, string | undefined>).bun === "string"
const findNodeRunner = (): string | undefined => {
  if (!isBunRuntime) return process.execPath
  for (const directory of (process.env.PATH ?? "").split(delimiter)) {
    if (directory === "") continue
    const candidate = join(directory, process.platform === "win32" ? "node.exe" : "node")
    try {
      if (!statSync(candidate).isFile()) continue
      accessSync(candidate, constants.X_OK)
      const probe = spawnSync(candidate, ["--input-type=module", "-e", "import { registerHooks } from 'node:module'; process.exit(typeof registerHooks === 'function' ? 0 : 3)"], {
        encoding: "utf8",
        env: process.env,
        timeout: 5000,
      })
      if (probe.status === 0) return candidate
    } catch {
      continue
    }
  }
  return undefined
}
const runnerNode = findNodeRunner()
const testWithNodeRunner = (name: string, fn: () => void): void => {
  if (runnerNode === undefined) test(name, { skip: "requires Node registerHooks" }, () => {})
  else test(name, { timeout: 60_000 }, fn)
}

const compareCodePoints = (left: string, right: string): number => {
  const a = Array.from(left, (character) => character.codePointAt(0)!)
  const b = Array.from(right, (character) => character.codePointAt(0)!)
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    if (a[index] !== b[index]) return a[index]! - b[index]!
  }
  return a.length - b.length
}

/** The genuine #31 persisted JSON form: sorted keys, two-space indent, UTF-8 and one final LF newline. */
const canonicalSidecar = (value: unknown): string => {
  const serialize = (item: unknown, depth: number): string => {
    if (item === null) return "null"
    if (typeof item === "string") return JSON.stringify(item)
    if (typeof item === "number") {
      if (!Number.isFinite(item)) throw new Error("canonical fixture cannot contain a non-finite number")
      return JSON.stringify(item)
    }
    if (typeof item === "boolean") return item ? "true" : "false"
    if (Array.isArray(item)) {
      if (item.length === 0) return "[]"
      const inner = "  ".repeat(depth + 1)
      return `[\n${item.map((entry) => `${inner}${serialize(entry, depth + 1)}`).join(",\n")}\n${"  ".repeat(depth)}]`
    }
    if (typeof item === "object") {
      const record = item as Record<string, unknown>
      const keys = Object.keys(record).sort(compareCodePoints)
      if (keys.length === 0) return "{}"
      const inner = "  ".repeat(depth + 1)
      return `{\n${keys.map((key) => `${inner}${JSON.stringify(key)}: ${serialize(record[key], depth + 1)}`).join(",\n")}\n${"  ".repeat(depth)}}`
    }
    throw new Error("canonical fixture cannot contain this value")
  }
  return `${serialize(value, 0)}\n`
}

describe("raw payload staging and canonical cold install", { timeout: 60_000 }, () => {
  let workspace: string
  let repo: string
  let stage: string
  let commit: string
  let lockFile: string
  let bundleFile: string
  let receiptFile: string

  before(() => {
    workspace = mkdtempSync(join(tmpdir(), "plugin-contract-release-scripts-"))
    repo = join(workspace, "repo")
    stage = join(workspace, "stage")
    for (const entry of ["package.json", "package-lock.json", "dist", "src", "bin", "telemetry", "fixtures", "LICENSE", "NOTICE", "README.md", ".gitignore"]) {
      cpSync(join(root, entry), join(repo, entry), { recursive: true })
    }
    const repoPkgPath = join(repo, "package.json")
    const repoPkg = JSON.parse(readFileSync(repoPkgPath, "utf8"))
    repoPkg.version = VERSION
    writeFileSync(repoPkgPath, `${JSON.stringify(repoPkg, null, 2)}\n`)
    const repoLockPath = join(repo, "package-lock.json")
    const repoLock = JSON.parse(readFileSync(repoLockPath, "utf8"))
    repoLock.version = VERSION
    if (repoLock.packages?.[""]) repoLock.packages[""].version = VERSION
    writeFileSync(repoLockPath, `${JSON.stringify(repoLock, null, 2)}\n`)
    writeFileSync(join(repo, ".gitignore"), `${readFileSync(join(repo, ".gitignore"), "utf8")}dist/ignored-build.js\n`)
    writeFileSync(join(repo, "dist", "\uFEFFbom-filename.txt"), Buffer.from([0xef, 0xbb, 0xbf, 0x62, 0x6f, 0x6d, 0x2d, 0x62, 0x79, 0x74, 0x65, 0x73, 0x0a]))
    execFileSync("git", ["init", "-b", "master"], { cwd: repo, stdio: "pipe" })
    execFileSync("git", ["config", "user.email", "release@example.test"], { cwd: repo, stdio: "pipe" })
    execFileSync("git", ["config", "user.name", "Release Test"], { cwd: repo, stdio: "pipe" })
    execFileSync("git", ["add", "-A"], { cwd: repo, stdio: "pipe" })
    execFileSync("git", ["commit", "-m", "candidate"], { cwd: repo, stdio: "pipe" })
    commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim()
    const raw = run(process.execPath, [stageScript, "--root", repo, "--out", stage, "--commit", commit, TAG])
    assert.equal(raw.code, 0, raw.stderr)
  })

  after(() => {
    rmSync(workspace, { recursive: true, force: true })
  })

  let variantCounter = 0
  const sidecarsFor = (directory: string, sidecarCommit: string, label: string) => {
    const names = readdirSync(directory)
    const tarball = names.find((name) => name.endsWith(".tgz"))
    const moduleFile = names.find((name) => name.endsWith(".mjs"))
    const schemaFile = names.find((name) => name.startsWith("plugin-contract-schemas-") && name.endsWith(".json"))
    if (tarball === undefined || moduleFile === undefined || schemaFile === undefined) throw new Error(`incomplete raw stage ${directory}`)
    const synthetic = writeSyntheticRelease(directory, {
      repository: REPOSITORY,
      profile: "contract",
      tag: TAG,
      version: VERSION,
      commit: sidecarCommit,
      files: [
        { name: tarball, role: "tarball" },
        { name: moduleFile, role: "module" },
        { name: schemaFile, role: "schema" },
        { name: "compatibility-vectors.json", role: "vectors", content: '{"synthetic":"vectors"}\n' },
        { name: "consumer-accept.json", role: "acceptance", content: '{"synthetic":"acceptance"}\n' },
        { name: "consumer-reject.json", role: "rejection", content: '{"synthetic":"rejection"}\n' },
      ],
    })
    const lockFile = join(workspace, `${label}.lock.json`)
    writeFileSync(lockFile, `${JSON.stringify(synthetic.lock, null, 2)}\n`)
    const bundle = syntheticBundle(synthetic, { signed: true })
    const bundleFile = join(workspace, `${label}.bundle.json`)
    writeFileSync(bundleFile, canonicalSidecar(bundle))
    const receipt = syntheticReceipt(synthetic, { tagObject: "9".repeat(40) })
    const receiptFile = join(workspace, `${label}.receipt.json`)
    writeFileSync(receiptFile, canonicalSidecar(receipt))
    return { lockFile, bundleFile, receiptFile }
  }

  interface VariantStage {
    readonly commit: string
    readonly stage: string
    readonly lockFile: string
    readonly bundleFile: string
    readonly receiptFile: string
  }

  const withVariantCommit = (label: string, mutate: () => void, body: (context: VariantStage) => void): void => {
    execFileSync("git", ["reset", "--hard", commit], { cwd: repo, stdio: "pipe" })
    execFileSync("git", ["clean", "-fd"], { cwd: repo, stdio: "pipe" })
    try {
      mutate()
      execFileSync("git", ["add", "-A"], { cwd: repo, stdio: "pipe" })
      execFileSync("git", ["commit", "-m", label], { cwd: repo, stdio: "pipe" })
      const variantCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim()
      const variantStage = join(workspace, `variant-stage-${++variantCounter}`)
      const staged = run(process.execPath, [stageScript, "--root", repo, "--out", variantStage, "--commit", variantCommit, TAG])
      assert.equal(staged.code, 0, staged.stderr)
      const sidecars = sidecarsFor(variantStage, variantCommit, `variant-${variantCounter}`)
      body({ commit: variantCommit, stage: variantStage, ...sidecars })
    } finally {
      execFileSync("git", ["reset", "--hard", commit], { cwd: repo, stdio: "pipe" })
      execFileSync("git", ["clean", "-fd"], { cwd: repo, stdio: "pipe" })
    }
  }

  const withIndexVariant = (label: string, content: string | Buffer, body: (context: VariantStage) => void): void => {
    execFileSync("git", ["reset", "--hard", commit], { cwd: repo, stdio: "pipe" })
    execFileSync("git", ["clean", "-fd"], { cwd: repo, stdio: "pipe" })
    try {
      writeFileSync(join(repo, "dist", "index.js"), content)
      execFileSync("git", ["add", "dist/index.js"], { cwd: repo, stdio: "pipe" })
      execFileSync("git", ["commit", "-m", label], { cwd: repo, stdio: "pipe" })
      const variantCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim()
      const raw = freshRawStage(`index-${label}-stage`)
      const tarballName = readdirSync(raw).find((name) => name.endsWith(".tgz"))!
      const tarballPath = join(raw, tarballName)
      const extracted = join(workspace, `index-${label}-extracted`)
      mkdirSync(extracted)
      execFileSync("tar", ["-xzf", tarballPath, "-C", extracted], { stdio: "pipe" })
      writeFileSync(join(extracted, "package", "dist", "index.js"), content)
      execFileSync("tar", ["-czf", tarballPath, "-C", extracted, "package"], { stdio: "pipe", env: { ...process.env, TAR_OPTIONS: "" } })
      const sidecars = sidecarsFor(raw, variantCommit, `index-${label}`)
      body({ commit: variantCommit, stage: raw, ...sidecars })
    } finally {
      execFileSync("git", ["reset", "--hard", commit], { cwd: repo, stdio: "pipe" })
      execFileSync("git", ["clean", "-fd"], { cwd: repo, stdio: "pipe" })
    }
  }

  const freshRawStage = (label: string): string => {
    const raw = join(workspace, label)
    mkdirSync(raw)
    for (const name of readdirSync(stage).filter((name) => name.endsWith(".tgz") || name.endsWith(".mjs") || (name.startsWith("plugin-contract-schemas-") && name.endsWith(".json")))) {
      cpSync(join(stage, name), join(raw, name))
    }
    return raw
  }

  const runWithBlockedNpm = (args: readonly string[], label: string): { readonly answer: ReturnType<typeof run>; readonly npmLog: string } => {
    const fakeBin = join(workspace, `fake-npm-${label}`)
    mkdirSync(fakeBin, { recursive: true })
    const npmLog = join(workspace, `fake-npm-${label}-called.txt`)
    const wrapper = join(fakeBin, "npm")
    writeFileSync(wrapper, `#!/bin/sh\necho "$@" >> ${JSON.stringify(npmLog)}\nexit 97\n`, { mode: 0o755 })
    chmodSync(wrapper, 0o755)
    const answer = run(process.execPath, [coldScript, ...args], {
      env: { ...process.env, PATH: `${fakeBin}${delimiter}${process.env.PATH ?? ""}` },
    })
    return { answer, npmLog }
  }

  test("stages only raw contract payloads and never writes a manifest, sums, signature, lock or receipt", () => {
    const names = readdirSync(stage).sort()
    assert.deepEqual(names, ["plugin-contract-0.0.0-beta.tgz", "plugin-contract-conformance-0.0.0-beta.mjs", "plugin-contract-schemas-0.0.0-beta.json"])
    assert.equal(statSync(stage).mode & 0o777, 0o700, "the new output directory must be private")
    for (const forbidden of ["release.json", "SHA256SUMS", "SHA256SUMS.minisig", "approval.json", "receipt.json", "ledger.json"]) {
      assert.equal(existsSync(join(stage, forbidden)), false, `${forbidden} must not be emitted by the staging helper`)
    }
    const tarballPath = join(stage, "plugin-contract-0.0.0-beta.tgz")
    const listed = execFileSync("tar", ["-tzf", tarballPath], { encoding: "utf8" })
    assert.ok(listed.split("\n").includes("package/dist/\uFEFFbom-filename.txt"), "UTF-8 BOM filename must be preserved")
    assert.deepEqual(
      execFileSync("tar", ["-xOzf", tarballPath, "package/dist/\uFEFFbom-filename.txt"]),
      Buffer.from([0xef, 0xbb, 0xbf, 0x62, 0x6f, 0x6d, 0x2d, 0x62, 0x79, 0x74, 0x65, 0x73, 0x0a]),
      "UTF-8 BOM file content must be preserved byte-for-byte",
    )
    const workflow = readFileSync(join(root, ".github", "workflows", "release.yml"), "utf8")
    assert.equal(workflow.includes("beta-v0.0.*"), false, "no beta tag trigger is installed")
    assert.match(workflow, /-\s+"v\*"/)
    assert.match(workflow, /node scripts\/release\.mjs "\$TAG"/)
    assert.match(workflow, /sha256sum -c SHA256SUMS/)
    assert.equal(workflow.includes("stage-release.mjs"), false)
    const legacy = readFileSync(legacyScript, "utf8")
    assert.match(legacy, /SHA256SUMS/)
    assert.ok(legacy.includes("tag !== `v${pkg.version}`"))
    assert.ok(legacy.includes("npm\", [\"pack\", \"--json\""))
  })

  test("stages deterministic payloads from the materialized exact commit tree, ignoring attributes, TAR_OPTIONS, untracked files, ignored dependencies and ambient paths even with TMPDIR below the repo", () => {
    const clean = new Map(readdirSync(stage).sort().map((name) => [name, readFileSync(join(stage, name))]))
    const contaminated = ["dist/untracked-build.js", "dist/ignored-build.js", "src/untracked-contamination.ts"]
    const ambient = join(workspace, "ambient")
    const tempInsideRepo = join(repo, "tmpdir")
    const attributesFile = join(repo, ".git", "info", "attributes")
    try {
      mkdirSync(dirname(attributesFile), { recursive: true })
      writeFileSync(attributesFile, "* export-ignore\npackage.json -text\n")
      writeFileSync(join(repo, "dist", "untracked-build.js"), "untracked contamination must not enter the tarball\n")
      writeFileSync(join(repo, "dist", "ignored-build.js"), "ignored contamination must not enter the tarball\n")
      writeFileSync(join(repo, "src", "untracked-contamination.ts"), "export const contamination = true\n")
      mkdirSync(join(repo, "node_modules", "esbuild", "lib"), { recursive: true })
      mkdirSync(join(repo, "node_modules", "zod"), { recursive: true })
      writeFileSync(join(repo, "node_modules", "esbuild", "package.json"), '{"version":"999.0.0","name":"esbuild","main":"lib/main.js"}\n')
      writeFileSync(join(repo, "node_modules", "esbuild", "lib", "main.js"), "export const build = () => { throw new Error('tampered ambient builder') }\n")
      writeFileSync(join(repo, "node_modules", "zod", "package.json"), '{"version":"999.0.0","name":"zod","main":"./index.js"}\n')
      writeFileSync(join(repo, "node_modules", "zod", "index.js"), "export const z = { object: () => { throw new Error('tampered ancestor zod') } }\n")
      assert.match(execFileSync("git", ["check-ignore", "dist/ignored-build.js", "node_modules/esbuild/package.json"], { cwd: repo, encoding: "utf8" }), /ignored-build\.js[\s\S]*node_modules\/esbuild\/package\.json/)
      mkdirSync(tempInsideRepo, { recursive: true })
      mkdirSync(join(ambient, "node_modules", "esbuild"), { recursive: true })
      writeFileSync(join(ambient, "node_modules", "esbuild", "package.json"), '{"version":"999.0.0","name":"esbuild"}\n')
      writeFileSync(join(ambient, "fake-esbuild"), "not a builder\n")
      const polluted = join(workspace, "stage-polluted")
      const second = run(process.execPath, [stageScript, "--root", repo, "--out", polluted, "--commit", commit, TAG], {
        env: { ...process.env, NODE_PATH: join(ambient, "node_modules"), ESBUILD_BINARY_PATH: join(ambient, "fake-esbuild"), npm_config_global: "true", TMPDIR: tempInsideRepo, TAR_OPTIONS: "--exclude=*" },
      })
      assert.equal(second.code, 0, second.stderr)
      assert.deepEqual(readdirSync(polluted).sort(), [...clean.keys()].sort())
      for (const [name, bytes] of clean) assert.equal(readFileSync(join(polluted, name)).equals(bytes), true, `${name} must be built from the exact commit tree and locked dependencies`)
      const listing = execFileSync("tar", ["-tzf", join(polluted, "plugin-contract-0.0.0-beta.tgz")], { encoding: "utf8" })
      for (const file of contaminated) assert.equal(listing.includes(file.split("/").at(-1)!), false, `${file} must not be packed`)
      assert.equal(listing.includes("node_modules"), false)
    } finally {
      for (const file of contaminated) rmSync(join(repo, file), { force: true })
      rmSync(join(repo, "node_modules"), { recursive: true, force: true })
      rmSync(tempInsideRepo, { recursive: true, force: true })
      rmSync(attributesFile, { force: true })
    }
  })

  test("reproduces byte-identical raw payloads on another staging run", () => {
    const repeat = join(workspace, "stage-repeat")
    const second = run(process.execPath, [stageScript, "--root", repo, "--out", repeat, "--commit", commit, TAG])
    assert.equal(second.code, 0, second.stderr)
    const clean = readdirSync(stage).sort()
    assert.deepEqual(readdirSync(repeat).sort(), clean)
    for (const name of clean) assert.equal(readFileSync(join(repeat, name)).equals(readFileSync(join(stage, name))), true, `${name} must be deterministic`)
  })

  test("fails on any Git inspection error and sets isolated Git safety variables on every Git path", () => {
    const bin = join(workspace, "fake-git-bin")
    mkdirSync(bin, { recursive: true })
    const realGit = execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim()
    const wrapper = join(bin, "git")
    const log = join(workspace, "git-env.log")
    const writeWrapper = (failSubcommand: string | undefined): void => {
      writeFileSync(
        wrapper,
        `#!/bin/sh
if [ "$1" = "--no-replace-objects" ] && [ "$2" = "-C" ]; then
  sub="$4"
else
  sub="$1"
fi
printf '%s|%s|%s|%s\\n' "$sub" "$GIT_NO_REPLACE_OBJECTS" "$GIT_NO_LAZY_FETCH" "$GIT_CONFIG_GLOBAL" >> ${JSON.stringify(log)}
if [ "$sub" = ${JSON.stringify(failSubcommand ?? "")} ]; then
  echo "simulated git $sub failure" >&2
  exit 1
fi
exec ${JSON.stringify(realGit)} "$@"
`,
        { mode: 0o755 },
      )
      chmodSync(wrapper, 0o755)
    }
    const wrapperEnv = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}` }
    for (const subcommand of ["status", "rev-parse", "ls-tree", "cat-file"]) {
      writeWrapper(subcommand)
      const refused = join(workspace, `git-refused-${subcommand}`)
      const answer = run(process.execPath, [stageScript, "--root", repo, "--out", refused, "--commit", commit, TAG], { env: wrapperEnv })
      assert.equal(answer.code, 1, subcommand)
      assert.match(answer.stderr, new RegExp(`simulated git ${subcommand} failure|git status|git HEAD|commit .*`))
      assert.equal(existsSync(refused), false)
    }
    writeWrapper(undefined)
    const refusedTag = join(workspace, "git-refused-tag")
    const tagAnswer = run(process.execPath, [stageScript, "--root", repo, "--out", refusedTag, "--commit", commit, "v0.0.0"], { env: wrapperEnv })
    assert.equal(tagAnswer.code, 1)
    assert.match(tagAnswer.stderr, /beta-v0\.0\.N/)
    assert.equal(existsSync(refusedTag), false)
    const logged = readFileSync(log, "utf8").trim().split("\n").filter(Boolean)
    assert.ok(logged.length >= 5)
    for (const line of logged) assert.match(line, /\|1\|1\|\/dev\/null$/)
    assert.ok(logged.some((line) => line.startsWith("ls-tree|")))
    assert.ok(logged.some((line) => line.startsWith("cat-file|")))
    assert.ok(logged.some((line) => line.startsWith("status|")))
    assert.ok(logged.some((line) => line.startsWith("rev-parse|")))
  })

  test("rejects Git tree filenames containing invalid raw UTF-8 bytes", () => {
    const invalidRepo = join(workspace, "invalid-utf8-repo")
    mkdirSync(invalidRepo)
    writeFileSync(join(invalidRepo, "package.json"), '{"name":"invalid-bytes","version":"0.0.0-beta"}\n')
    const invalidName = Buffer.concat([Buffer.from(join(invalidRepo, "bad-")), Buffer.from([0xff]), Buffer.from(".txt")])
    writeFileSync(invalidName, "invalid filename bytes\n")
    execFileSync("git", ["init", "-b", "master"], { cwd: invalidRepo, stdio: "pipe" })
    execFileSync("git", ["config", "user.email", "release@example.test"], { cwd: invalidRepo, stdio: "pipe" })
    execFileSync("git", ["config", "user.name", "Release Test"], { cwd: invalidRepo, stdio: "pipe" })
    execFileSync("git", ["add", "-A"], { cwd: invalidRepo, stdio: "pipe" })
    execFileSync("git", ["commit", "-m", "invalid filename"], { cwd: invalidRepo, stdio: "pipe" })
    const invalidCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: invalidRepo, encoding: "utf8" }).trim()
    const refused = join(workspace, "invalid-utf8-out")
    const answer = run(process.execPath, [stageScript, "--root", invalidRepo, "--out", refused, "--commit", invalidCommit, TAG])
    assert.equal(answer.code, 1)
    assert.match(answer.stderr, /invalid raw UTF-8 filename bytes/)
    assert.equal(existsSync(refused), false)
  })

  test("refuses existing outputs, symlinks and unsafe parents without changing prior evidence", () => {
    const evidence = join(workspace, "evidence")
    mkdirSync(evidence)
    const evidenceFile = join(evidence, "prior.txt")
    writeFileSync(evidenceFile, "prior evidence\n")
    const existingFile = join(workspace, "existing-file")
    writeFileSync(existingFile, "keep me\n")
    const existingEmpty = join(workspace, "existing-empty")
    mkdirSync(existingEmpty)
    const outputSymlink = join(workspace, "output-symlink")
    symlinkSync(evidence, outputSymlink)
    const parentTarget = join(workspace, "parent-target")
    mkdirSync(parentTarget)
    const parentSymlink = join(workspace, "parent-symlink")
    symlinkSync(parentTarget, parentSymlink)
    const parentFile = join(workspace, "parent-file")
    writeFileSync(parentFile, "not a directory\n")
    const missingParent = join(workspace, "missing-parent", "new-output")
    const cases: readonly (readonly [string, RegExp])[] = [
      [evidence, /already exists/],
      [existingFile, /already exists/],
      [existingEmpty, /already exists/],
      [outputSymlink, /is a symlink/],
      [join(parentSymlink, "new-output"), /output parent .* is a symlink/],
      [join(parentFile, "new-output"), /output parent .* is not a directory/],
      [missingParent, /output parent .* is missing/],
    ]
    for (const [output, pattern] of cases) {
      const answer = run(process.execPath, [stageScript, "--root", repo, "--out", output, "--commit", commit, TAG])
      assert.equal(answer.code, 1, output)
      assert.match(answer.stderr, pattern)
    }
    assert.equal(readFileSync(evidenceFile, "utf8"), "prior evidence\n")
    assert.equal(readFileSync(existingFile, "utf8"), "keep me\n")
    assert.deepEqual(readdirSync(existingEmpty), [])
    assert.deepEqual(readdirSync(parentTarget), [])
    assert.equal(readFileSync(parentFile, "utf8"), "not a directory\n")
    assert.equal(existsSync(missingParent), false)
  })

  test("owned output verification and rollback preserve in-place changes, raced files and replaced directories", () => {
    const cases = join(workspace, "owned-output-cases")
    mkdirSync(cases)
    const entries = [
      { name: "one.bin", bytes: Buffer.from("one\n") },
      { name: "two.bin", bytes: Buffer.from("two\n") },
      { name: "three.bin", bytes: Buffer.from("three\n") },
    ]
    const names = entries.map((entry) => entry.name)

    const successful = join(cases, "successful")
    const created = createOwnedOutput(successful, entries)
    assert.equal(created.ok, true)
    if (!created.ok) return
    assert.equal(verifyOwnedOutput(successful, created.directoryIdentity, created.ownedFiles, names).ok, true)
    assert.equal(statSync(successful).mode & 0o777, 0o700)
    for (const entry of entries) {
      assert.equal(statSync(join(successful, entry.name)).mode & 0o777, 0o600)
      assert.equal(readFileSync(join(successful, entry.name)).equals(entry.bytes), true)
    }

    const modified = join(cases, "modified")
    const modifiedCreated = createOwnedOutput(modified, entries)
    assert.equal(modifiedCreated.ok, true)
    if (modifiedCreated.ok) {
      const target = join(modified, "two.bin")
      const before = lstatSync(target)
      writeFileSync(target, "changed in place\n")
      assert.equal(lstatSync(target).ino, before.ino)
      assert.equal(verifyOwnedOutput(modified, modifiedCreated.directoryIdentity, modifiedCreated.ownedFiles, names).ok, false)
      rollbackOwnedOutput(modified, modifiedCreated.directoryIdentity, modifiedCreated.ownedFiles)
      assert.equal(readFileSync(target, "utf8"), "changed in place\n")
      assert.equal(existsSync(join(modified, "one.bin")), false)
      assert.equal(existsSync(join(modified, "three.bin")), false)
      assert.equal(existsSync(modified), true)
      assert.equal(readdirSync(modified).some((name) => name.startsWith(".owned-quarantine-")), false)
    }

    const replacedFile = join(cases, "replaced-file")
    const replacedFileCreated = createOwnedOutput(replacedFile, entries)
    assert.equal(replacedFileCreated.ok, true)
    if (replacedFileCreated.ok) {
      const target = join(replacedFile, "two.bin")
      rmSync(target)
      writeFileSync(target, "replacement inode\n")
      assert.equal(verifyOwnedOutput(replacedFile, replacedFileCreated.directoryIdentity, replacedFileCreated.ownedFiles, names).ok, false)
      rollbackOwnedOutput(replacedFile, replacedFileCreated.directoryIdentity, replacedFileCreated.ownedFiles)
      assert.equal(readFileSync(target, "utf8"), "replacement inode\n")
      assert.equal(readdirSync(replacedFile).some((name) => name.startsWith(".owned-quarantine-")), false)
    }

    const raced = join(cases, "raced")
    const racedCreated = createOwnedOutput(raced, entries)
    assert.equal(racedCreated.ok, true)
    if (racedCreated.ok) {
      const extra = join(raced, "raced-unrelated.bin")
      writeFileSync(extra, "raced bytes\n")
      assert.equal(verifyOwnedOutput(raced, racedCreated.directoryIdentity, racedCreated.ownedFiles, names).ok, false)
      rollbackOwnedOutput(raced, racedCreated.directoryIdentity, racedCreated.ownedFiles)
      assert.equal(readFileSync(extra, "utf8"), "raced bytes\n")
      assert.deepEqual(readdirSync(raced), ["raced-unrelated.bin"])
    }

    const replaced = join(cases, "replaced")
    const replacedCreated = createOwnedOutput(replaced, entries)
    assert.equal(replacedCreated.ok, true)
    if (replacedCreated.ok) {
      const parked = join(cases, "replaced-parked")
      renameSync(replaced, parked)
      mkdirSync(replaced)
      writeFileSync(join(replaced, "unrelated.bin"), "keep\n")
      assert.equal(verifyOwnedOutput(replaced, replacedCreated.directoryIdentity, replacedCreated.ownedFiles, names).ok, false)
      rollbackOwnedOutput(replaced, replacedCreated.directoryIdentity, replacedCreated.ownedFiles)
      assert.equal(readFileSync(join(replaced, "unrelated.bin"), "utf8"), "keep\n")
      assert.deepEqual(readdirSync(replaced), ["unrelated.bin"])
      assert.ok(existsSync(join(parked, "one.bin")))
    }

    const modeChanged = join(cases, "mode-changed")
    const modeCreated = createOwnedOutput(modeChanged, entries)
    assert.equal(modeCreated.ok, true)
    if (modeCreated.ok) {
      chmodSync(modeChanged, 0o755)
      assert.equal(verifyOwnedOutput(modeChanged, modeCreated.directoryIdentity, modeCreated.ownedFiles, names).ok, false)
      rollbackOwnedOutput(modeChanged, modeCreated.directoryIdentity, modeCreated.ownedFiles)
      assert.equal(statSync(modeChanged).mode & 0o777, 0o755)
      assert.ok(existsSync(join(modeChanged, "one.bin")))
    }
  })

  test("verifies canonical synthetic sidecars and installs the raw tarball cold and offline", (t) => {
    const files = readdirSync(stage)
    const tarball = files.find((name) => name.endsWith(".tgz"))!
    const moduleFile = files.find((name) => name.endsWith(".mjs"))!
    const schemaFile = files.find((name) => name.endsWith(".json"))!
    const staged = writeSyntheticRelease(stage, {
      repository: REPOSITORY,
      profile: "contract",
      tag: TAG,
      version: VERSION,
      commit,
      files: [
        { name: tarball, role: "tarball" },
        { name: moduleFile, role: "module" },
        { name: schemaFile, role: "schema" },
        { name: "compatibility-vectors.json", role: "vectors", content: '{"synthetic":"vectors"}\n' },
        { name: "consumer-accept.json", role: "acceptance", content: '{"synthetic":"acceptance"}\n' },
        { name: "consumer-reject.json", role: "rejection", content: '{"synthetic":"rejection"}\n' },
      ],
    })
    lockFile = join(workspace, "plugin-contract.lock.json")
    writeFileSync(lockFile, `${JSON.stringify(staged.lock, null, 2)}\n`)
    const bundle = syntheticBundle(staged, { signed: true })
    bundleFile = join(workspace, "sealed-bundle.json")
    writeFileSync(bundleFile, canonicalSidecar(bundle))
    const receipt = syntheticReceipt(staged, { tagObject: "9".repeat(40) })
    receiptFile = join(workspace, "publication-receipt.json")
    writeFileSync(receiptFile, canonicalSidecar(receipt))
    assert.deepEqual(checkStagedDependency(staged.lock), [])
    assert.deepEqual(verifyStagedDirectory(staged.lock, stage), [])
    if (runnerNode === undefined) {
      t.skip("requires Node registerHooks")
      return
    }
    const hostileMarker = join(workspace, "hostile-node-options-loaded.txt")
    const hostilePreload = join(workspace, "hostile-node-options.cjs")
    writeFileSync(
      hostilePreload,
      `const fs = require("node:fs")\nif (!process.argv[1] || !process.argv[1].endsWith("cold-install.mjs")) {\n  fs.writeFileSync(${JSON.stringify(hostileMarker)}, String(process.argv[1] || "unknown"))\n  throw new Error("inherited NODE_OPTIONS reached a cold-install child")\n}\n`,
    )
    mkdirSync(join(workspace, "node_modules", "sentinel"), { recursive: true })
    writeFileSync(join(workspace, "node_modules", "sentinel", "package.json"), '{"name":"sentinel","version":"1.0.0","type":"module","main":"index.js"}\n')
    writeFileSync(join(workspace, "node_modules", "sentinel", "index.js"), "export const sentinel = true\n")
    const result = run(runnerNode!, [coldScript, "--lock", lockFile, "--assets", stage, "--bundle", bundleFile, "--receipt", receiptFile, "--repo", repo, "--json"], {
      env: {
        ...process.env,
        npm_config_registry: "http://127.0.0.1:9",
        npm_config_cache: join(workspace, "unused-outer-cache"),
        NODE_OPTIONS: `--require ${hostilePreload}`,
        NODE_PATH: join(workspace, "node_modules"),
        TMPDIR: workspace,
        TAR_OPTIONS: "--exclude=*",
        npm_config_global: "true",
      },
    })
    assert.equal(result.code, 0, result.stderr || result.stdout)
    assert.equal(existsSync(hostileMarker), false, "cold children must not inherit NODE_OPTIONS")
    const summary = JSON.parse(result.stdout)
    assert.equal(summary.ok, true)
    assert.equal(summary.commit, commit)
    assert.equal(summary.tag, TAG)
    assert.equal(summary.version, VERSION)
    assert.equal(summary.offline, true)
    assert.equal(summary.commitChecked, true)
    assert.equal(summary.schemas, SCHEMAS.length)
    assert.equal(summary.schemaManifestVersion, CONTRACT_VERSION)
    assert.ok(summary.exports.includes("./manifest"))
    assert.ok(summary.exports.includes("./release"))
    assert.ok(summary.exports.includes("./conformance"))
    assert.ok(summary.exports.includes("./schemas"))
    assert.deepEqual(summary.standaloneExports, ["isTrustedSyntheticFixture", "renderGeneratedDocs", "runConformance", "syntheticProviderFixture", "t0", "t1"])
    assert.ok(summary.wildcardExports["./fixtures/v2/*.json"] >= 5)
    assert.ok(summary.wildcardExports["./schemas/*.json"] >= SCHEMAS.length)
    assert.notEqual(summary.installedPackageJson.sha256, summary.tarball.sha256)
    assert.equal(summary.sidecars.releaseJsonSha256, bundle.release_manifest_sha256)
    assert.equal(summary.sidecars.bundleDigest, bundle.bundle_digest)
    assert.equal(summary.sidecars.receiptVerifier, "synthetic-test-verifier")
    assert.equal(summary.provenance.profile, "contract")
    assert.equal(summary.provenance.workflow.repository, "example/workflow")
    assert.equal(summary.provenance.checks.some((check: { category: string }) => check.category === "packed-exports"), true)
  })

  test("refuses a tampered raw payload, a non-canonical manifest, a wrong commit and a quarantined receipt", () => {
    const tampered = join(workspace, "tampered")
    cpSync(stage, tampered, { recursive: true })
    writeFileSync(join(tampered, "compatibility-vectors.json"), "changed\n")
    const bad = run(process.execPath, [coldScript, "--lock", lockFile, "--assets", tampered, "--repo", repo, "--json"])
    assert.equal(bad.code, 1)
    assert.ok(JSON.parse(bad.stdout).problems.some((problem: string) => problem.includes("SHA-256")))

    const pretty = join(workspace, "pretty")
    cpSync(stage, pretty, { recursive: true })
    const manifest = JSON.parse(readFileSync(join(pretty, "release.json"), "utf8"))
    writeFileSync(join(pretty, "release.json"), `${JSON.stringify(manifest, null, 2)}\n`)
    const nonCanonical = run(process.execPath, [coldScript, "--lock", lockFile, "--assets", pretty, "--repo", repo, "--json"])
    assert.equal(nonCanonical.code, 1)
    assert.ok(JSON.parse(nonCanonical.stdout).problems.some((problem: string) => problem.includes("canonical")))

    const wrongLock = join(workspace, "wrong.lock.json")
    const lock = JSON.parse(readFileSync(lockFile, "utf8"))
    writeFileSync(wrongLock, `${JSON.stringify({ ...lock, commit: "f".repeat(40) }, null, 2)}\n`)
    const wrong = run(process.execPath, [coldScript, "--lock", wrongLock, "--assets", stage, "--repo", repo, "--json"])
    assert.equal(wrong.code, 1)
    assert.match(wrong.stdout, /commit|staged file/)

    const quarantined = join(workspace, "quarantined.json")
    const receipt = JSON.parse(readFileSync(receiptFile, "utf8"))
    writeFileSync(quarantined, canonicalSidecar({ ...receipt, state: "quarantined" }))
    const refused = run(process.execPath, [coldScript, "--lock", lockFile, "--assets", stage, "--receipt", quarantined, "--repo", repo, "--json"])
    assert.equal(refused.code, 1)
    assert.match(refused.stdout, /only a verified|quarantined/)
  })

  test("refuses a substituted standalone conformance module even with internally coherent sidecars and never loads it", () => {
    const raw = join(workspace, "substituted-standalone-stage")
    cpSync(stage, raw, { recursive: true })
    const names = readdirSync(raw)
    const moduleName = names.find((name) => name.endsWith(".mjs"))!
    const marker = join(workspace, "substituted-standalone-loaded.txt")
    writeFileSync(
      join(raw, moduleName),
      `import { writeFileSync } from "node:fs"
writeFileSync(${JSON.stringify(marker)}, "loaded")
export function renderGeneratedDocs() { return "" }
export async function runConformance() { return { ok: true } }
export async function t0() { return [] }
export async function t1() { return [] }
`,
    )
    const sidecars = sidecarsFor(raw, commit, "substituted-standalone")
    const answer = run(process.execPath, [coldScript, "--lock", sidecars.lockFile, "--assets", raw, "--bundle", sidecars.bundleFile, "--receipt", sidecars.receiptFile, "--repo", repo, "--json"])
    assert.equal(answer.code, 1)
    const problems = JSON.parse(answer.stdout).problems as readonly string[]
    assert.ok(problems.some((problem) => problem.includes("standalone conformance module bytes are not the deterministic assembly")), answer.stdout)
    assert.equal(existsSync(marker), false, "a substituted standalone module must never be loaded")
  })

  test("refuses a substituted packed payload even when the sidecars are regenerated coherently", () => {
    const raw = join(workspace, "substituted-tarball-stage")
    cpSync(stage, raw, { recursive: true })
    const names = readdirSync(raw)
    const tarballName = names.find((name) => name.endsWith(".tgz"))!
    const tarballPath = join(raw, tarballName)
    const extracted = join(workspace, "substituted-tarball-extracted")
    mkdirSync(extracted)
    execFileSync("tar", ["-xzf", tarballPath, "-C", extracted], { stdio: "pipe" })
    writeFileSync(join(extracted, "package", "README.md"), "substituted internally coherent content\n")
    execFileSync("tar", ["-czf", tarballPath, "-C", extracted, "package"], { stdio: "pipe", env: { ...process.env, TAR_OPTIONS: "" } })
    const sidecars = sidecarsFor(raw, commit, "substituted-tarball")
    const answer = run(process.execPath, [coldScript, "--lock", sidecars.lockFile, "--assets", raw, "--bundle", sidecars.bundleFile, "--receipt", sidecars.receiptFile, "--repo", repo, "--json"])
    assert.equal(answer.code, 1)
    const problems = JSON.parse(answer.stdout).problems as readonly string[]
    assert.ok(problems.some((problem) => problem.includes("tarball's README.md bytes differ from the reviewed commit")), answer.stdout)
  })

  test("requires --repo so the package and standalone bytes are bound to the reviewed commit before loading", () => {
    const answer = run(process.execPath, [coldScript, "--lock", lockFile, "--assets", stage, "--json"])
    assert.equal(answer.code, 1)
    assert.match(answer.stdout, /--repo is required/)
  })

  testWithNodeRunner("refuses mismatched runtime, packed and standalone schema sets after a commit-bound stage", () => {
    withVariantCommit(
      "missing schema",
      () => {
        rmSync(join(repo, "dist", "schemas", "hint.json"))
      },
      (context) => {
        const answer = run(runnerNode!, [coldScript, "--lock", context.lockFile, "--assets", context.stage, "--bundle", context.bundleFile, "--receipt", context.receiptFile, "--repo", repo, "--json"])
        assert.equal(answer.code, 1)
        const problems = JSON.parse(answer.stdout).problems as readonly string[]
        assert.ok(problems.some((problem) => problem.includes("schema") && problem.includes("hint")), answer.stdout)
      },
    )
    withVariantCommit(
      "extra schema",
      () => {
        writeFileSync(join(repo, "dist", "schemas", "extra.schema.json"), "{}\n")
      },
      (context) => {
        const answer = run(runnerNode!, [coldScript, "--lock", context.lockFile, "--assets", context.stage, "--bundle", context.bundleFile, "--receipt", context.receiptFile, "--repo", repo, "--json"])
        assert.equal(answer.code, 1)
        const problems = JSON.parse(answer.stdout).problems as readonly string[]
        assert.ok(problems.some((problem) => problem.includes("schema") && problem.includes("extra.schema")), answer.stdout)
      },
    )
  })

  testWithNodeRunner("refuses wrong conformance exports even when the standalone bytes match the reviewed commit", () => {
    withVariantCommit(
      "wrong conformance exports",
      () => {
        const conformancePath = join(repo, "dist", "conformance.js")
        const original = readFileSync(conformancePath, "utf8")
        const changed = original
          .replace("export {\n", "function bogus() { return true }\nexport {\n")
          .replace("  t1\n};", "  t1,\n  bogus\n};")
        assert.notEqual(changed, original)
        writeFileSync(conformancePath, changed)
      },
      (context) => {
        const answer = run(runnerNode!, [coldScript, "--lock", context.lockFile, "--assets", context.stage, "--bundle", context.bundleFile, "--receipt", context.receiptFile, "--repo", repo, "--json"])
        assert.equal(answer.code, 1)
        const problems = JSON.parse(answer.stdout).problems as readonly string[]
        assert.ok(problems.some((problem) => problem.includes("conformance module exports") && problem.includes("bogus")), answer.stdout)
      },
    )
  })

  test("refuses runtime dependencies with local file references before npm runs", () => {
    let checked = false
    withVariantCommit(
      "local dependency",
      () => {
        const packagePath = join(repo, "package.json")
        const original = JSON.parse(readFileSync(packagePath, "utf8")) as Record<string, unknown>
        original["dependencies"] = { "local-evil": "file:../local-evil" }
        writeFileSync(packagePath, `${JSON.stringify(original, null, 2)}\n`)
      },
      (context) => {
        checked = true
        const fakeBin = join(workspace, "fake-npm-local-dependency")
        mkdirSync(fakeBin, { recursive: true })
        const npmLog = join(workspace, "fake-npm-local-dependency-called.txt")
        const wrapper = join(fakeBin, "npm")
        writeFileSync(wrapper, `#!/bin/sh\necho "$@" >> ${JSON.stringify(npmLog)}\nexit 97\n`, { mode: 0o755 })
        chmodSync(wrapper, 0o755)
        const answer = run(process.execPath, [coldScript, "--lock", context.lockFile, "--assets", context.stage, "--bundle", context.bundleFile, "--receipt", context.receiptFile, "--repo", repo, "--json"], {
          env: { ...process.env, PATH: `${fakeBin}${delimiter}${process.env.PATH ?? ""}` },
        })
        assert.equal(answer.code, 1)
        const problems = JSON.parse(answer.stdout).problems as readonly string[]
        assert.ok(problems.some((problem) => problem.includes("declares dependencies") && problem.includes("local file references")), answer.stdout)
        assert.equal(existsSync(npmLog), false, "npm must not run when runtime dependencies are refused")
      },
    )
    assert.equal(checked, true)
  })

  test("refuses extra package lifecycle scripts before npm runs", () => {
    let checked = false
    withVariantCommit(
      "lifecycle script",
      () => {
        const packagePath = join(repo, "package.json")
        const original = JSON.parse(readFileSync(packagePath, "utf8")) as { scripts: Record<string, string> }
        original.scripts["postinstall"] = "node -e 'process.exit(0)'"
        writeFileSync(packagePath, `${JSON.stringify(original, null, 2)}\n`)
      },
      (context) => {
        checked = true
        const fakeBin = join(workspace, "fake-npm-lifecycle")
        mkdirSync(fakeBin, { recursive: true })
        const npmLog = join(workspace, "fake-npm-lifecycle-called.txt")
        const wrapper = join(fakeBin, "npm")
        writeFileSync(wrapper, `#!/bin/sh\necho "$@" >> ${JSON.stringify(npmLog)}\nexit 97\n`, { mode: 0o755 })
        chmodSync(wrapper, 0o755)
        const answer = run(process.execPath, [coldScript, "--lock", context.lockFile, "--assets", context.stage, "--bundle", context.bundleFile, "--receipt", context.receiptFile, "--repo", repo, "--json"], {
          env: { ...process.env, PATH: `${fakeBin}${delimiter}${process.env.PATH ?? ""}` },
        })
        assert.equal(answer.code, 1)
        const problems = JSON.parse(answer.stdout).problems as readonly string[]
        assert.ok(problems.some((problem) => problem.includes("lifecycle script postinstall")), answer.stdout)
        assert.equal(existsSync(npmLog), false, "npm must not run when package lifecycle scripts are refused")
      },
    )
    assert.equal(checked, true)
  })

  test("refuses file:, link: and local development dependencies before npm runs", () => {
    let checked = false
    withVariantCommit(
      "local development dependencies",
      () => {
        const packagePath = join(repo, "package.json")
        const original = JSON.parse(readFileSync(packagePath, "utf8")) as { devDependencies: Record<string, string> }
        original.devDependencies["local-file"] = "file:../local-file"
        original.devDependencies["local-link"] = "link:../local-link"
        original.devDependencies["local-path"] = "../local-path"
        original.devDependencies["local-git-file"] = "git+file:../local-git-file"
        original.devDependencies["local-npm-file"] = "npm:local-pkg@file:../local-pkg"
        original.devDependencies["local-npm-link"] = "npm:@scope/local-pkg@link:../local-pkg"
        original.devDependencies["local-npm-relative"] = "npm:local-pkg@../local-pkg"
        original.devDependencies["local-tilde-slash"] = "~/local-pkg"
        original.devDependencies["local-absolute"] = "/tmp/local-pkg"
        original.devDependencies["local-npm-file-at"] = "npm:pkg@file:../my@dir"
        original.devDependencies["local-npm-scoped-git-file"] = "npm:@scope/pkg@git+file:///tmp/a@b"
        original.devDependencies["local-npm-relative-at"] = "npm:pkg@../dir@1"
        original.devDependencies["malformed-empty-npm"] = "npm:"
        original.devDependencies["malformed-scoped-npm"] = "npm:@scope"
        original.devDependencies["malformed-empty-spec"] = "npm:pkg@"
        original.devDependencies["drive-relative"] = "C:foo"
        original.devDependencies["loopback-ssh"] = "ssh://localhost/repo.git"
        original.devDependencies["loopback-ssh-v4"] = "ssh://127.0.0.1/repo.git"
        original.devDependencies["loopback-http-v4"] = "http://127.0.0.1:8080/pkg.tgz"
        original.devDependencies["loopback-http-v6"] = "https://[::1]/pkg.tgz"
        original.devDependencies["loopback-mapped-dotted"] = "http://[::ffff:127.0.0.1]/pkg.tgz"
        original.devDependencies["loopback-mapped-hex"] = "http://[::ffff:7f00:1]/pkg.tgz"
        original.devDependencies["loopback-mapped-npm"] = "npm:pkg@http://[::ffff:127.0.0.2]/pkg.tgz"
        original.devDependencies["loopback-zero-v4"] = "http://0.0.0.0/pkg.tgz"
        original.devDependencies["loopback-zero-v6"] = "http://[::]/pkg.tgz"
        original.devDependencies["loopback-zero-v6-long"] = "http://[0:0:0:0:0:0:0:0]/pkg.tgz"
        original.devDependencies["loopback-unparseable-port"] = "http://localhost.:99999/x"
        original.devDependencies["loopback-unparseable-git"] = "git+ssh://127.0.0.2:bad/r"
        original.devDependencies["nonstandard-hex-ipv4"] = "http://0x7f000001/pkg.tgz"
        original.devDependencies["nonstandard-hex-public-ipv4"] = "http://0x08080808/pkg.tgz"
        original.devDependencies["nonstandard-decimal-ipv4"] = "http://2130706433/pkg.tgz"
        original.devDependencies["nonstandard-short-ipv4"] = "http://127.1/pkg.tgz"
        original.devDependencies["nonstandard-octal-ipv4"] = "http://0177.0.0.1/pkg.tgz"
        const backslash = String.fromCharCode(92)
        original.devDependencies["special-http-bare-ipv4"] = "http:127.0.0.1/pkg.tgz"
        original.devDependencies["special-https-bare-localhost"] = "https:localhost/pkg.tgz"
        original.devDependencies["special-http-backslash"] = `http:${backslash}${backslash}127.0.0.1/pkg.tgz`
        original.devDependencies["special-http-one-slash"] = "http:/[::1]/pkg.tgz"
        original.devDependencies["special-http-bad-port"] = "http:localhost:99999/x"
        original.devDependencies["special-npm-bare-http"] = "npm:pkg@http:127.0.0.1/pkg.tgz"
        original.devDependencies["backslash-hex-host"] = `http://0x08080808${backslash}pkg.tgz`
        original.devDependencies["backslash-hex-at-host"] = `http://0x08080808${backslash}@example.com/`
        original.devDependencies["backslash-octal-host"] = `http://010.0.0.1${backslash}pkg.tgz`
        original.devDependencies["tab-hex-host"] = "http://0x08080808\t/pkg.tgz"
        original.devDependencies["lf-hex-host"] = "http://0x08080808\n/pkg.tgz"
        original.devDependencies["cr-hex-host"] = "http://0x08080808\r/pkg.tgz"
        writeFileSync(packagePath, `${JSON.stringify(original, null, 2)}\n`)
      },
      (context) => {
        checked = true
        const { answer, npmLog } = runWithBlockedNpm(
          ["--lock", context.lockFile, "--assets", context.stage, "--bundle", context.bundleFile, "--receipt", context.receiptFile, "--repo", repo, "--json"],
          "local-dev-deps",
        )
        assert.equal(answer.code, 1)
        const problems = JSON.parse(answer.stdout).problems as readonly string[]
        for (const name of [
          "local-file",
          "local-link",
          "local-path",
          "local-git-file",
          "local-npm-file",
          "local-npm-link",
          "local-npm-relative",
          "local-tilde-slash",
          "local-absolute",
          "local-npm-file-at",
          "local-npm-scoped-git-file",
          "local-npm-relative-at",
          "malformed-empty-npm",
          "malformed-scoped-npm",
          "malformed-empty-spec",
          "drive-relative",
          "loopback-ssh",
          "loopback-ssh-v4",
          "loopback-http-v4",
          "loopback-http-v6",
          "loopback-mapped-dotted",
          "loopback-mapped-hex",
          "loopback-mapped-npm",
          "loopback-zero-v4",
          "loopback-zero-v6",
          "loopback-zero-v6-long",
          "loopback-unparseable-port",
          "loopback-unparseable-git",
          "nonstandard-hex-ipv4",
          "nonstandard-hex-public-ipv4",
          "nonstandard-decimal-ipv4",
          "nonstandard-short-ipv4",
          "nonstandard-octal-ipv4",
          "special-http-bare-ipv4",
          "special-https-bare-localhost",
          "special-http-backslash",
          "special-http-one-slash",
          "special-http-bad-port",
          "special-npm-bare-http",
          "backslash-hex-host",
          "backslash-hex-at-host",
          "backslash-octal-host",
          "tab-hex-host",
          "lf-hex-host",
          "cr-hex-host",
        ]) {
          assert.ok(problems.some((problem) => problem.includes("devDependencies entry " + name) && problem.includes("local")), answer.stdout)
        }
        assert.equal(existsSync(npmLog), false, "npm must not run when local development dependencies are refused")
      },
    )
    assert.equal(checked, true)
  })

  test("refuses local dependency overrides before npm runs", () => {
    let checked = false
    withVariantCommit(
      "local overrides",
      () => {
        const packagePath = join(repo, "package.json")
        const original = JSON.parse(readFileSync(packagePath, "utf8")) as { overrides?: Record<string, unknown> }
        original.overrides = {
          "plain": "file:../plain",
          "nested": { "child": "npm:pkg@file:../my@dir", "loop": "http://127.0.0.1/pkg.tgz" },
          "drive": { "x": "C:foo" },
        }
        writeFileSync(packagePath, `${JSON.stringify(original, null, 2)}\n`)
      },
      (context) => {
        checked = true
        const { answer, npmLog } = runWithBlockedNpm(
          ["--lock", context.lockFile, "--assets", context.stage, "--bundle", context.bundleFile, "--receipt", context.receiptFile, "--repo", repo, "--json"],
          "local-overrides",
        )
        assert.equal(answer.code, 1)
        const problems = JSON.parse(answer.stdout).problems as readonly string[]
        for (const path of ["overrides.plain", "overrides.nested.child", "overrides.nested.loop", "overrides.drive.x"]) {
          assert.ok(problems.some((problem) => problem.includes(path) && problem.includes("local")), answer.stdout)
        }
        assert.equal(existsSync(npmLog), false, "npm must not run when local overrides are refused")
      },
    )
    assert.equal(checked, true)
  })

  test("refuses tarballs without two terminal zero blocks or with hidden trailing entries before npm runs", () => {
    const cases: readonly { readonly name: string; readonly mutate: (data: Buffer, firstZero: number) => Buffer; readonly message: RegExp }[] = [
      {
        name: "single-zero-block",
        mutate: (data, firstZero) => data.subarray(0, firstZero + 512),
        message: /two zero blocks/,
      },
      {
        name: "hidden-entry-after-one-zero-block",
        mutate: (data, firstZero) => Buffer.concat([data.subarray(0, firstZero + 512), Buffer.alloc(512, 0x41)]),
        message: /two zero blocks/,
      },
      {
        name: "hidden-entry-after-two-zero-blocks",
        mutate: (data, firstZero) => Buffer.concat([data.subarray(0, firstZero + 1024), Buffer.alloc(512, 0x41)]),
        message: /nonzero or unaligned bytes after the two terminal zero blocks/,
      },
    ]
    for (const testCase of cases) {
      const raw = freshRawStage(`tar-${testCase.name}-stage`)
      const tarballName = readdirSync(raw).find((name) => name.endsWith(".tgz"))!
      const tarballPath = join(raw, tarballName)
      const data = gunzipSync(readFileSync(tarballPath))
      let firstZero = -1
      for (let offset = 0; offset + 512 <= data.length; offset += 512) {
        if (data.subarray(offset, offset + 512).every((byte) => byte === 0)) {
          firstZero = offset
          break
        }
      }
      assert.ok(firstZero >= 0, "the valid tarball has a zero block")
      writeFileSync(tarballPath, gzipSync(testCase.mutate(data, firstZero)))
      const sidecars = sidecarsFor(raw, commit, `tar-${testCase.name}`)
      const { answer, npmLog } = runWithBlockedNpm(
        ["--lock", sidecars.lockFile, "--assets", raw, "--bundle", sidecars.bundleFile, "--receipt", sidecars.receiptFile, "--repo", repo, "--json"],
        `tar-${testCase.name}`,
      )
      assert.equal(answer.code, 1, testCase.name)
      const problems = JSON.parse(answer.stdout).problems as readonly string[]
      assert.ok(problems.some((problem) => problem.includes("tar archive") && testCase.message.test(problem)), answer.stdout)
      assert.equal(existsSync(npmLog), false, `${testCase.name}: npm must not run`)
    }
  })

  test("refuses concatenated gzip members and trailing gzip data before npm runs", () => {
    const cases: readonly { readonly name: string; readonly suffix: Buffer; readonly message: RegExp }[] = [
      { name: "concatenated-gzip-members", suffix: gzipSync(Buffer.from("hidden second gzip member\n")), message: /concatenated gzip members/ },
      { name: "trailing-gzip-data", suffix: Buffer.from("trailing"), message: /trailing data after its single gzip member/ },
    ]
    for (const testCase of cases) {
      const raw = freshRawStage(`gzip-${testCase.name}-stage`)
      const tarballName = readdirSync(raw).find((name) => name.endsWith(".tgz"))!
      const tarballPath = join(raw, tarballName)
      writeFileSync(tarballPath, Buffer.concat([readFileSync(tarballPath), testCase.suffix]))
      const sidecars = sidecarsFor(raw, commit, `gzip-${testCase.name}`)
      const { answer, npmLog } = runWithBlockedNpm(
        ["--lock", sidecars.lockFile, "--assets", raw, "--bundle", sidecars.bundleFile, "--receipt", sidecars.receiptFile, "--repo", repo, "--json"],
        `gzip-${testCase.name}`,
      )
      assert.equal(answer.code, 1, testCase.name)
      const problems = JSON.parse(answer.stdout).problems as readonly string[]
      assert.ok(problems.some((problem) => problem.includes("gzip") && testCase.message.test(problem)), answer.stdout)
      assert.equal(existsSync(npmLog), false, `${testCase.name}: npm must not run`)
    }
  })

  test("refuses spoofed, aliased, reassigned, scoped, comment-decoy, leading-zero and invalid-UTF-8 CONTRACT_VERSION declarations before npm runs", { timeout: 60_000 }, () => {
    const cases: readonly { readonly name: string; readonly content: string | Buffer; readonly message: RegExp }[] = [
      { name: "comment-decoy", content: "// var CONTRACT_VERSION = 2;\n// export { CONTRACT_VERSION };\n", message: /CONTRACT_VERSION/ },
      { name: "string-decoy", content: 'const text = "var CONTRACT_VERSION = 2; export { CONTRACT_VERSION };"\n', message: /CONTRACT_VERSION/ },
      { name: "block-scope", content: "{ var CONTRACT_VERSION = 2; }\nexport { CONTRACT_VERSION };\n", message: /CONTRACT_VERSION/ },
      { name: "leading-zero", content: "var CONTRACT_VERSION = 02;\nexport { CONTRACT_VERSION };\n", message: /not valid JavaScript|leading zeros|CONTRACT_VERSION/ },
      { name: "reassignment", content: "var CONTRACT_VERSION = 2;\nCONTRACT_VERSION = 99;\nexport { CONTRACT_VERSION };\n", message: /mutates CONTRACT_VERSION/ },
      { name: "alias-export", content: "var CONTRACT_VERSION = 99;\nexport { CONTRACT_VERSION as OTHER };\n", message: /CONTRACT_VERSION/ },
      { name: "brace-spoof", content: "export { a };\nvar CONTRACT_VERSION = 99;\nconst o = {};\n", message: /CONTRACT_VERSION/ },
      { name: "different-local-export", content: "var CONTRACT_VERSION = 99;\nconst OTHER = 2;\nexport { OTHER as CONTRACT_VERSION };\n", message: /CONTRACT_VERSION/ },
      {
        name: "parenthesized-eval",
        content: "var CONTRACT_VERSION = 2;\nexport { CONTRACT_VERSION };\n(eval)(\"CONTRACT_VERSION = 99\");\n",
        message: /direct eval/,
      },
      {
        name: "nested-parenthesized-eval",
        content: "var CONTRACT_VERSION = 2;\nexport { CONTRACT_VERSION };\n((eval))(\"CONTRACT_VERSION = 99\");\n",
        message: /direct eval/,
      },
      {
        name: "parenthesized-function",
        content: "var CONTRACT_VERSION = 2;\nexport { CONTRACT_VERSION };\n((Function))(\"return 1\")();\n",
        message: /Function constructor/,
      },
      {
        name: "tagged-template-function",
        content: "var CONTRACT_VERSION = 2;\nexport { CONTRACT_VERSION };\nFunction`return 1`;\n",
        message: /Function constructor/,
      },
      {
        name: "comma-function",
        content: "var CONTRACT_VERSION = 2;\nexport { CONTRACT_VERSION };\n(0, Function)(\"return 1\");\n",
        message: /Function constructor/,
      },
      {
        name: "conditional-function",
        content: "var CONTRACT_VERSION = 2;\nexport { CONTRACT_VERSION };\nconst c = true;\n(c ? Function : (() => {}))(\"return 1\");\n",
        message: /Function constructor/,
      },
      { name: "duplicate-declaration", content: "var CONTRACT_VERSION = 2;\nvar CONTRACT_VERSION = 99;\nexport { CONTRACT_VERSION };\n", message: /CONTRACT_VERSION/ },
      {
        name: "invalid-utf8",
        content: Buffer.concat([Buffer.from("var CONTRACT_VERSION = 2;\nexport { CONTRACT_VERSION };\n// "), Buffer.from([0xff, 0xfe])]),
        message: /not valid UTF-8/,
      },
    ]
    for (const testCase of cases) {
      withIndexVariant(testCase.name, testCase.content, (context) => {
        const { answer, npmLog } = runWithBlockedNpm(
          ["--lock", context.lockFile, "--assets", context.stage, "--bundle", context.bundleFile, "--receipt", context.receiptFile, "--repo", repo, "--json"],
          `index-${testCase.name}`,
        )
        assert.equal(answer.code, 1, testCase.name)
        const problems = JSON.parse(answer.stdout).problems as readonly string[]
        assert.ok(problems.some((problem) => problem.includes("dist/index.js") && testCase.message.test(problem)), answer.stdout)
        assert.equal(existsSync(npmLog), false, `${testCase.name}: npm must not run`)
      })
    }
  })

  test("refuses a schema bundle with a wrong manifestVersion before npm runs", () => {
    const raw = freshRawStage("wrong-manifest-version-stage")
    const schemaName = readdirSync(raw).find((name) => name.startsWith("plugin-contract-schemas-") && name.endsWith(".json"))!
    const schemaPath = join(raw, schemaName)
    const schemaBundle = JSON.parse(readFileSync(schemaPath, "utf8")) as { manifestVersion: unknown }
    schemaBundle.manifestVersion = schemaBundle.manifestVersion === 3 ? 2 : 3
    writeFileSync(schemaPath, `${JSON.stringify(schemaBundle, null, 2)}\n`)
    const sidecars = sidecarsFor(raw, commit, "wrong-manifest-version")
    const { answer, npmLog } = runWithBlockedNpm(
      ["--lock", sidecars.lockFile, "--assets", raw, "--bundle", sidecars.bundleFile, "--receipt", sidecars.receiptFile, "--repo", repo, "--json"],
      "wrong-manifest-version",
    )
    assert.equal(answer.code, 1)
    const problems = JSON.parse(answer.stdout).problems as readonly string[]
    assert.ok(problems.some((problem) => problem.includes("manifestVersion") && problem.includes("CONTRACT_VERSION")), answer.stdout)
    assert.equal(existsSync(npmLog), false, "npm must not run when schema bundle manifestVersion is wrong")
  })

  test("refuses duplicate or noncanonical bundle and receipt JSON before npm runs", () => {
    assert.equal(canonicalSidecar({ z: "café", a: 1 }), '{\n  "a": 1,\n  "z": "café"\n}\n')
    assert.equal(
      canonicalSidecar({ "2": "b", "10": "a", "\uE000": 2, "\u{10000}": 1 }),
      '{\n  "10": "a",\n  "2": "b",\n  "\uE000": 2,\n  "\u{10000}": 1\n}\n',
    )
    const canonicalBundleText = readFileSync(bundleFile, "utf8")
    const canonicalReceiptText = readFileSync(receiptFile, "utf8")
    const duplicateBundle = canonicalBundleText.replace('"schema": "sealed-bundle.v1",', '"schema": "sealed-bundle.v1",\n  "schema": "sealed-bundle.v1",')
    const duplicateReceipt = canonicalReceiptText.replace('"schema": "publication-receipt.v1",', '"schema": "publication-receipt.v1",\n  "schema": "publication-receipt.v1",')
    const loneHighSurrogate = canonicalReceiptText.replace('"verifier": "synthetic-test-verifier"', '"verifier": "bad\\ud800"')
    const loneLowSurrogate = canonicalReceiptText.replace('"verifier": "synthetic-test-verifier"', '"verifier": "bad\\udc00"')
    assert.notEqual(duplicateBundle, canonicalBundleText)
    assert.notEqual(duplicateReceipt, canonicalReceiptText)
    assert.notEqual(loneHighSurrogate, canonicalReceiptText)
    assert.notEqual(loneLowSurrogate, canonicalReceiptText)
    const cases: readonly { readonly name: string; readonly kind: "bundle" | "receipt"; readonly content: string; readonly problem: string }[] = [
      { name: "duplicate-bundle", kind: "bundle", content: duplicateBundle, problem: "duplicate JSON key" },
      { name: "noncanonical-bundle", kind: "bundle", content: `${JSON.stringify(JSON.parse(canonicalBundleText))}\n`, problem: "canonical #31 JSON bytes" },
      { name: "crlf-bundle", kind: "bundle", content: canonicalBundleText.replace(/\n/g, "\r\n"), problem: "canonical #31 JSON bytes" },
      { name: "duplicate-receipt", kind: "receipt", content: duplicateReceipt, problem: "duplicate JSON key" },
      { name: "noncanonical-receipt", kind: "receipt", content: `${JSON.stringify(JSON.parse(canonicalReceiptText))}\n`, problem: "canonical #31 JSON bytes" },
      { name: "lone-high-surrogate-receipt", kind: "receipt", content: loneHighSurrogate, problem: "unpaired high surrogate" },
      { name: "lone-low-surrogate-receipt", kind: "receipt", content: loneLowSurrogate, problem: "unpaired low surrogate" },
    ]
    for (const testCase of cases) {
      const path = join(workspace, `${testCase.name}.json`)
      writeFileSync(path, testCase.content)
      const args =
        testCase.kind === "bundle"
          ? ["--lock", lockFile, "--assets", stage, "--bundle", path, "--repo", repo, "--json"]
          : ["--lock", lockFile, "--assets", stage, "--bundle", bundleFile, "--receipt", path, "--repo", repo, "--json"]
      const { answer, npmLog } = runWithBlockedNpm(args, testCase.name)
      assert.equal(answer.code, 1, testCase.name)
      const problems = JSON.parse(answer.stdout).problems as readonly string[]
      const label = testCase.kind === "bundle" ? "sealed bundle" : "publication receipt"
      assert.ok(problems.some((problem) => problem.includes(label) && problem.includes(testCase.problem)), answer.stdout)
      assert.equal(existsSync(npmLog), false, `${testCase.name}: npm must not run`)
    }
  })

  testWithNodeRunner("disables replace objects for staging and cold-install Git reads", () => {
    const originalPackage = readFileSync(join(repo, "package.json"), "utf8")
    const replaced = join(workspace, "stage-replaced")
    try {
      const changed = JSON.parse(originalPackage) as Record<string, unknown>
      changed["version"] = "0.0.1-beta"
      writeFileSync(join(repo, "package.json"), `${JSON.stringify(changed, null, 2)}\n`)
      execFileSync("git", ["add", "package.json"], { cwd: repo, stdio: "pipe" })
      execFileSync("git", ["commit", "-m", "replacement"], { cwd: repo, stdio: "pipe" })
      const replacement = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim()
      execFileSync("git", ["reset", "--hard", commit], { cwd: repo, stdio: "pipe" })
      execFileSync("git", ["replace", commit, replacement], { cwd: repo, stdio: "pipe" })
      const staged = run(process.execPath, [stageScript, "--root", repo, "--out", replaced, "--commit", commit, TAG])
      assert.equal(staged.code, 0, staged.stderr)
      for (const name of readdirSync(replaced).sort()) {
        assert.equal(readFileSync(join(replaced, name)).equals(readFileSync(join(stage, name))), true, `${name} must ignore replacement refs`)
      }
      const cold = run(runnerNode!, [coldScript, "--lock", lockFile, "--assets", stage, "--bundle", bundleFile, "--receipt", receiptFile, "--repo", repo, "--json"], {
        env: { ...process.env, npm_config_registry: "http://127.0.0.1:9", npm_config_cache: join(workspace, "unused-outer-cache") },
      })
      assert.equal(cold.code, 0, cold.stderr || cold.stdout)
      assert.equal(JSON.parse(cold.stdout).ok, true)
    } finally {
      try {
        execFileSync("git", ["replace", "-d", commit], { cwd: repo, stdio: "pipe" })
      } catch {
        // The replace ref was not always installed.
      }
      execFileSync("git", ["reset", "--hard", commit], { cwd: repo, stdio: "pipe" })
      writeFileSync(join(repo, "package.json"), originalPackage)
      execFileSync("git", ["status", "--porcelain"], { cwd: repo, stdio: "pipe" })
      rmSync(replaced, { recursive: true, force: true })
    }
  })

  test("rejects ambiguous CLI options and Git environment inputs", () => {
    const stageDuplicate = join(workspace, "stage-duplicate")
    const duplicateStage = run(process.execPath, [stageScript, "--root", repo, "--root", repo, "--out", stageDuplicate, "--commit", commit, TAG])
    assert.equal(duplicateStage.code, 1)
    assert.match(duplicateStage.stderr, /--root is given more than once/)
    assert.equal(existsSync(stageDuplicate), false)

    const stageGitEnv = join(workspace, "stage-git-env")
    const gitEnvStage = run(process.execPath, [stageScript, "--root", repo, "--out", stageGitEnv, "--commit", commit, TAG], {
      env: { ...process.env, GIT_DIR: join(workspace, "alternate-git") },
    })
    assert.equal(gitEnvStage.code, 1)
    assert.match(gitEnvStage.stderr, /ambiguous Git environment variables are set \(GIT_DIR\)/)
    assert.equal(existsSync(stageGitEnv), false)

    const coldDuplicate = run(process.execPath, [coldScript, "--lock", lockFile, "--lock", lockFile, "--assets", stage, "--json"])
    assert.equal(coldDuplicate.code, 1)
    assert.match(coldDuplicate.stdout, /--lock is given more than once/)

    const coldGitEnv = run(process.execPath, [coldScript, "--lock", lockFile, "--assets", stage, "--repo", repo, "--json"], {
      env: { ...process.env, GIT_DIR: join(workspace, "alternate-git") },
    })
    assert.equal(coldGitEnv.code, 1)
    assert.match(coldGitEnv.stdout, /ambiguous Git environment variables are set \(GIT_DIR\)/)
  })

  test("refuses a legacy tag alias, a malformed beta alias and a commit that is not the checked-out commit", () => {
    for (const tag of ["v0.0.0", "v0.0.0-beta", "beta-v0.0.00", "0.0.1-beta"]) {
      const refused = run(process.execPath, [stageScript, "--root", repo, "--out", join(workspace, "refused"), "--commit", commit, tag])
      assert.equal(refused.code, 1, tag)
      assert.match(refused.stderr, /beta-v0\.0\.N|tag is/)
    }
    const wrong = run(process.execPath, [stageScript, "--root", repo, "--out", join(workspace, "refused"), "--commit", "f".repeat(40), TAG])
    assert.equal(wrong.code, 1)
    assert.match(wrong.stderr, /not the checked-out commit/)
  })
})
