// Stages the raw contract payloads exclusively from an isolated materialized tree of one reviewed commit.
//
//   node scripts/stage-release.mjs --dry-run
//   node scripts/stage-release.mjs --commit <full commit OID> --out <new directory> vX.Y.Z
//
// This helper produces only raw payloads:
// - plugin-contract-<version>.tgz: the package as `npm pack` makes it from the exact commit tree;
// - plugin-contract-conformance-<version>.mjs: the conformance kit as one ES module with nothing to install;
// - plugin-contract-schemas-<version>.json: every JSON Schema the package publishes, in one file.
//
// It does not write release.json, SHA256SUMS, a signature, a staged dependency lock, a receipt or a tag. The trusted
// release gate owns the canonical sidecars (staged-dependency.v1, release.v1, sealed-bundle.v1, publication-receipt.v1)
// and the publication path. The pre-cutover release workflow keeps using the separate legacy scripts/release.mjs path;
// this staged preparer is not wired to any tag. Untracked and ignored worktree files are never read: every payload is
// built from the exact commit's normal blob list and raw object bytes materialized into a temporary directory with
// replace objects and lazy fetches disabled; repository attributes and TAR_OPTIONS are not consulted. The standalone
// conformance module is deterministically assembled from the exact commit's committed dist/ modules with no builder,
// dependency tree, ambient node_modules or absolute path, so cold verification can derive the same bytes from the
// reviewed commit. The output path must be a new private directory; an existing path, symlink or unsafe parent is
// refused and never removed.
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { TextDecoder } from "node:util"
import { createOwnedOutput, rollbackOwnedOutput, verifyOwnedOutput } from "./owned-output.mjs"
import { assembleStandaloneModule } from "./standalone-module.mjs"

const ownRoot = join(dirname(fileURLToPath(import.meta.url)), "..")
const args = process.argv.slice(2)
let root = ownRoot
let outOption
let commitOption
let dryRun = false
let tag
const problems = []
const seenOptions = new Set()

function usageFailure(message) {
  console.error(`no release: ${message}`)
  process.exit(1)
}

for (let index = 0; index < args.length; index++) {
  const arg = args[index]
  if (arg === "--dry-run") {
    if (seenOptions.has(arg)) usageFailure(`${arg} is given more than once`)
    seenOptions.add(arg)
    dryRun = true
    continue
  }
  if (arg === "--root" || arg === "--out" || arg === "--commit") {
    if (seenOptions.has(arg)) usageFailure(`${arg} is given more than once`)
    seenOptions.add(arg)
    const value = args[++index]
    if (value === undefined || value.startsWith("--") || value.trim() === "") usageFailure(`${arg} needs a non-empty value`)
    if (arg === "--root") root = resolve(value)
    else if (arg === "--out") outOption = value
    else commitOption = value
    continue
  }
  if (arg.startsWith("--")) usageFailure(`"${arg}" is not an option`)
  if (tag !== undefined) usageFailure(`expected one intended tag, not "${tag}" and "${arg}"`)
  tag = arg
}

const out = outOption === undefined ? join(root, "release") : resolve(process.cwd(), outOption)

const AMBIGUOUS_GIT_ENVIRONMENT = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_COMMON_DIR",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_NAMESPACE",
  "GIT_CEILING_DIRECTORIES",
  "GIT_DISCOVERY_ACROSS_FILESYSTEM",
  "GIT_REPLACE_REF_BASE",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
]

function isolatedGitEnvironment(home) {
  return {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: home,
    TMPDIR: home,
    LANG: "C.UTF-8",
    LC_ALL: "C.UTF-8",
    GIT_OPTIONAL_LOCKS: "0",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_NO_LAZY_FETCH: "1",
    GIT_TERMINAL_PROMPT: "0",
  }
}

function commandFailure(error) {
  if (error !== null && typeof error === "object") {
    const stderr = "stderr" in error && error.stderr !== undefined && error.stderr !== null ? String(error.stderr).trim() : ""
    const stdout = "stdout" in error && error.stdout !== undefined && error.stdout !== null ? String(error.stdout).trim() : ""
    if (stderr !== "") return stderr
    if (stdout !== "") return stdout
  }
  return error instanceof Error ? error.message : String(error)
}

function lstatIfExists(path) {
  try {
    return lstatSync(path)
  } catch (error) {
    if (error !== null && typeof error === "object" && "code" in error && error.code === "ENOENT") return undefined
    throw error
  }
}

function checkOutputPath(path, targetProblems) {
  const parent = dirname(path)
  if (parent === path) {
    targetProblems.push(`output ${path} must name a new directory below an existing real parent`)
    return
  }
  const details = parse(parent)
  let current = details.root
  for (const part of parent.slice(details.root.length).split(sep).filter((item) => item !== "")) {
    current = join(current, part)
    let stat
    try {
      stat = lstatSync(current)
    } catch (error) {
      if (error !== null && typeof error === "object" && "code" in error && error.code === "ENOENT") {
        targetProblems.push(`output parent ${current} is missing: create a real parent directory first`)
        return
      }
      targetProblems.push(`cannot inspect output parent ${current}: ${commandFailure(error)}`)
      return
    }
    if (stat.isSymbolicLink()) {
      targetProblems.push(`output parent ${current} is a symlink: refusing an unsafe output parent`)
      return
    }
    if (!stat.isDirectory()) {
      targetProblems.push(`output parent ${current} is not a directory`)
      return
    }
  }
  let existing
  try {
    existing = lstatIfExists(path)
  } catch (error) {
    targetProblems.push(`cannot inspect output ${path}: ${commandFailure(error)}`)
    return
  }
  if (existing !== undefined) {
    if (existing.isSymbolicLink()) targetProblems.push(`output ${path} is a symlink: refusing to reuse or replace it`)
    else targetProblems.push(`output ${path} already exists: choose a new private output directory`)
  }
}

function cleanChildEnvironment() {
  const env = { ...process.env }
  for (const key of ["NODE_PATH", "NODE_OPTIONS", "ESBUILD_BINARY_PATH", "npm_config_global", "npm_config_prefix", "npm_config_local_prefix"]) delete env[key]
  env["npm_config_offline"] = "true"
  env["npm_config_ignore_scripts"] = "true"
  env["npm_config_audit"] = "false"
  env["npm_config_fund"] = "false"
  env["npm_config_update_notifier"] = "false"
  return env
}

function pathInside(root, candidate) {
  const rel = relative(root, candidate)
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

checkOutputPath(out, problems)
const ambiguousGitEnvironment = AMBIGUOUS_GIT_ENVIRONMENT.filter((key) => typeof process.env[key] === "string" && process.env[key] !== "")
if (ambiguousGitEnvironment.length > 0) {
  problems.push(`ambiguous Git environment variables are set (${ambiguousGitEnvironment.join(", ")}): unset them before staging`)
}

const gitEnv = isolatedGitEnvironment(root)
function runGit(gitArguments, options = {}) {
  return execFileSync("git", ["--no-replace-objects", "-C", root, ...gitArguments], { env: gitEnv, stdio: ["ignore", "pipe", "pipe"], ...options })
}

function parseGitTreeEntries(listing) {
  const entries = String(listing).split("\u0000").filter((entry) => entry !== "")
  if (entries.length === 0) throw new Error("commit tree has no regular files")
  const files = []
  const seen = new Set()
  for (const entry of entries) {
    const separator = entry.indexOf("\t")
    if (separator < 0) throw new Error(`ambiguous git ls-tree entry ${JSON.stringify(entry)}`)
    const meta = entry.slice(0, separator).split(" ")
    const path = entry.slice(separator + 1)
    if (meta.length !== 3) throw new Error(`ambiguous git ls-tree metadata for ${JSON.stringify(path)}`)
    const [mode, kind, oid] = meta
    if (kind !== "blob" || (mode !== "100644" && mode !== "100755") || !/^[0-9a-f]{40}$/.test(oid)) {
      throw new Error(`ambiguous Git tree entry for ${JSON.stringify(path)}: mode ${JSON.stringify(mode)}, type ${JSON.stringify(kind)}`)
    }
    if (path === "" || path.startsWith("/") || path.includes("\\") || path.includes("\u0000")) throw new Error(`unsafe Git tree path ${JSON.stringify(path)}`)
    if (path.split("/").some((part) => part === "" || part === "." || part === "..")) throw new Error(`unsafe Git tree path ${JSON.stringify(path)}`)
    if (seen.has(path)) throw new Error(`duplicate Git tree path ${JSON.stringify(path)}`)
    seen.add(path)
    files.push({ path, mode, oid })
  }
  return files
}

function decodeGitTreeOutput(bytes) {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
  try {
    return decoder.decode(bytes)
  } catch (error) {
    throw new Error(`git ls-tree returned invalid raw UTF-8 filename bytes: ${commandFailure(error)}`)
  }
}

function materializeGitTree(commit, checkout) {
  const listing = decodeGitTreeOutput(runGit(["ls-tree", "-r", "-z", "--full-tree", commit], { maxBuffer: 64 * 1024 * 1024 }))
  const files = parseGitTreeEntries(listing)
  const oids = [...new Set(files.map((file) => file.oid))]
  const batch = runGit(["cat-file", "--batch"], { input: `${oids.join("\n")}\n`, maxBuffer: 512 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] })
  const objects = new Map()
  let offset = 0
  for (const oid of oids) {
    const newline = batch.indexOf(0x0a, offset)
    if (newline < 0) throw new Error(`git cat-file returned a truncated header for ${oid}`)
    const header = batch.subarray(offset, newline).toString("utf8")
    const match = /^([0-9a-f]{40}) blob ([0-9]+)$/.exec(header)
    if (match === null || match[1] !== oid) throw new Error(`git cat-file returned unexpected object header ${JSON.stringify(header)} for ${oid}`)
    const size = Number(match[2])
    const start = newline + 1
    const end = start + size
    if (!Number.isSafeInteger(size) || end >= batch.length || batch[end] !== 0x0a) throw new Error(`git cat-file returned truncated object bytes for ${oid}`)
    objects.set(oid, batch.subarray(start, end))
    offset = end + 1
  }
  if (offset !== batch.length) throw new Error("git cat-file returned trailing bytes after requested blobs")
  for (const file of files) {
    const bytes = objects.get(file.oid)
    if (bytes === undefined) throw new Error(`git cat-file did not return blob ${file.oid} for ${file.path}`)
    const destination = join(checkout, ...file.path.split("/"))
    const parent = dirname(destination)
    if (!pathInside(checkout, parent)) throw new Error(`Git tree path escaped checkout: ${JSON.stringify(file.path)}`)
    mkdirSync(parent, { recursive: true, mode: 0o700 })
    writeFileSync(destination, bytes, { flag: "wx", mode: file.mode === "100755" ? 0o755 : 0o644 })
    chmodSync(destination, file.mode === "100755" ? 0o755 : 0o644)
  }
  return files.length
}

let head
try {
  const resolvedHead = String(runGit(["rev-parse", "--verify", "HEAD^{commit}"], { encoding: "utf8" })).trim()
  if (!/^[0-9a-f]{40}$/.test(resolvedHead)) throw new Error(`HEAD resolved to ${JSON.stringify(resolvedHead)}, not a full commit OID`)
  head = resolvedHead
} catch (error) {
  problems.push(`git HEAD is unreadable in ${root}: ${commandFailure(error)}`)
}
let commit = commitOption
if (commit === undefined && head !== undefined) commit = head
if (commit !== undefined) {
  if (typeof commit !== "string" || !/^[0-9a-f]{40}$/.test(commit)) problems.push(`--commit ${JSON.stringify(commit)} is not a full 40-character lowercase Git commit OID`)
  else {
    if (head !== undefined && commit !== head) problems.push(`--commit ${commit} is not the checked-out commit ${head}`)
    try {
      const resolved = String(runGit(["rev-parse", "--verify", `${commit}^{commit}`], { encoding: "utf8" })).trim()
      if (resolved !== commit) throw new Error(`resolved to ${JSON.stringify(resolved)}, not the exact commit OID ${commit}`)
    } catch (error) {
      problems.push(`commit ${commit} is not the exact commit in ${root}: ${commandFailure(error)}`)
    }
    try {
      const tree = String(runGit(["rev-parse", "--verify", `${commit}^{tree}`], { encoding: "utf8" })).trim()
      if (!/^[0-9a-f]{40}$/.test(tree)) throw new Error(`tree resolved to ${JSON.stringify(tree)}, not a full tree OID`)
    } catch (error) {
      problems.push(`commit ${commit} has no unambiguous tree in ${root}: ${commandFailure(error)}`)
    }
  }
}
try {
  const dirty = String(runGit(["status", "--porcelain", "--untracked-files=no"], { encoding: "utf8" })).trim()
  if (dirty !== "") problems.push("the tracked working tree has uncommitted changes: stage only a reviewed commit")
} catch (error) {
  problems.push(`git status failed in ${root}: ${commandFailure(error)}`)
}
if (problems.length > 0) {
  console.error(`no release: ${problems.join("; ")}`)
  process.exit(1)
}

const temp = mkdtempSync(join(tmpdir(), "plugin-contract-stage-"))
let failed = false
try {
  const checkout = join(temp, "checkout")
  mkdirSync(checkout, { mode: 0o700 })
  chmodSync(checkout, 0o700)
  try {
    materializeGitTree(commit, checkout)
  } catch (error) {
    problems.push(`cannot materialize the exact commit tree ${commit}: ${commandFailure(error)}`)
  }

  let pkg
  let lock
  let index
  let releaseModule
  if (problems.length === 0) {
    if (existsSync(join(checkout, "node_modules"))) problems.push("the materialized exact commit tree contains node_modules: refusing unverified build dependencies")
    try {
      pkg = JSON.parse(readFileSync(join(checkout, "package.json"), "utf8"))
    } catch (error) {
      problems.push(`package.json in the commit is not readable JSON: ${commandFailure(error)}`)
    }
    try {
      lock = JSON.parse(readFileSync(join(checkout, "package-lock.json"), "utf8"))
    } catch (error) {
      problems.push(`package-lock.json is missing or unreadable in the commit: locked build dependencies cannot be verified (${commandFailure(error)})`)
    }
    const indexPath = join(checkout, "dist", "index.js")
    const releasePath = join(checkout, "dist", "release.js")
    if (!existsSync(indexPath)) problems.push("dist/index.js is missing in the commit: stage only a built commit")
    else {
      try {
        index = await import(pathToFileURL(indexPath).href)
      } catch (error) {
        problems.push(`dist/index.js in the commit cannot be loaded: ${commandFailure(error)}`)
      }
    }
    if (!existsSync(releasePath)) problems.push("dist/release.js is missing in the commit: stage only a built commit")
    else {
      try {
        releaseModule = await import(pathToFileURL(releasePath).href)
      } catch (error) {
        problems.push(`dist/release.js in the commit cannot be loaded: ${commandFailure(error)}`)
      }
    }
  }

  if (problems.length === 0) {
    if (pkg === null || typeof pkg !== "object" || Array.isArray(pkg)) problems.push("package.json in the commit is not an object")
    if (lock === null || typeof lock !== "object" || Array.isArray(lock) || lock.packages === null || typeof lock.packages !== "object" || Array.isArray(lock.packages)) {
      problems.push("package-lock.json in the commit has no packages map")
    } else if (pkg !== null && typeof pkg === "object" && !Array.isArray(pkg) && (lock.name !== pkg.name || lock.version !== pkg.version)) {
      problems.push("package-lock.json name and version do not match package.json in the commit")
    }
  }
  if (problems.length === 0 && pkg !== null && typeof pkg === "object") {
    const parsed = releaseModule?.parseReleaseVersion(pkg.version)
    if (parsed === undefined) problems.push(`package.json version ${JSON.stringify(pkg.version)} is not a plain release version X.Y.Z`)
    const intendedTag = parsed?.tag
    if (tag !== undefined && releaseModule !== undefined) {
      if (!releaseModule.isReleaseTag(tag)) problems.push(`the tag ${JSON.stringify(tag)} is not vX.Y.Z`)
      else if (intendedTag !== undefined && tag !== intendedTag) problems.push(`the tag is ${tag}, and package.json says version ${pkg.version}: tag ${intendedTag}`)
    }
  }
  if (problems.length === 0 && !existsSync(join(checkout, "src", "conformance.ts"))) {
    problems.push("src/conformance.ts is missing in the commit, so there is no conformance kit to attach")
  }

  if (problems.length === 0) {
    const stageDir = join(temp, "stage")
    mkdirSync(stageDir, { mode: 0o700 })
    chmodSync(stageDir, 0o700)
    const base = "plugin-contract"
    const tarball = `${base}-${pkg.version}.tgz`
    const standalone = `${base}-conformance-${pkg.version}.mjs`
    const schemaBundle = `${base}-schemas-${pkg.version}.json`
    try {
      // The package, as npm packs the materialized exact commit tree. Scripts do not run and the worktree is never read.
      const packed = JSON.parse(execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--json", "--pack-destination", stageDir], { cwd: checkout, encoding: "utf8", env: cleanChildEnvironment(), stdio: ["ignore", "pipe", "pipe"] }))[0]
      renameSync(join(stageDir, packed.filename), join(stageDir, tarball))

      // The conformance kit, one file, deterministically assembled from the exact commit's committed dist modules.
      // No builder, dependency tree, ambient node_modules or absolute path enters the bytes.
      const distFiles = new Map()
      const collectDist = (directory) => {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
          const path = join(directory, entry.name)
          if (entry.isDirectory()) collectDist(path)
          else if (entry.isFile() && entry.name.endsWith(".js")) distFiles.set(relative(checkout, path).split(sep).join("/"), readFileSync(path))
        }
      }
      collectDist(join(checkout, "dist"))
      writeFileSync(join(stageDir, standalone), assembleStandaloneModule({ packageName: pkg.name, version: pkg.version, files: distFiles }))

      // Every schema, one file, from the same exact commit.
      const schemaDir = join(checkout, "dist", "schemas")
      const schemas = Object.fromEntries(
        (existsSync(schemaDir) ? readdirSync(schemaDir) : [])
          .filter((file) => file.endsWith(".json"))
          .sort()
          .map((file) => [file.slice(0, -".json".length), JSON.parse(readFileSync(join(schemaDir, file), "utf8"))]),
      )
      writeFileSync(
        join(stageDir, schemaBundle),
        `${JSON.stringify({ package: pkg.name, version: pkg.version, manifestVersion: index.CONTRACT_VERSION, schemas }, null, 2)}\n`,
      )

      // Raw payload digests are printed for review only. They are not a seal, a sums file or a publication receipt.
      const lines = [tarball, standalone, schemaBundle]
        .sort()
        .map((name) => `${releaseModule.sha256Hex(readFileSync(join(stageDir, name)))}  ${name}`)

      const outputProblems = []
      checkOutputPath(out, outputProblems)
      if (outputProblems.length > 0) problems.push(...outputProblems)
      else {
        const outputEntries = [tarball, standalone, schemaBundle].map((name) => ({ name, bytes: readFileSync(join(stageDir, name)) }))
        const created = createOwnedOutput(out, outputEntries)
        let outputReady = false
        if (!created.ok) {
          problems.push(`cannot create new private output ${out}: ${commandFailure(created.error)}`)
        } else {
          const verified = verifyOwnedOutput(out, created.directoryIdentity, created.ownedFiles, [tarball, standalone, schemaBundle])
          if (!verified.ok) {
            rollbackOwnedOutput(out, created.directoryIdentity, created.ownedFiles)
            problems.push(`cannot create new private output ${out}: ${commandFailure(verified.error)}`)
          } else {
            outputReady = true
          }
        }
        if (outputReady) {
          console.log(`staged raw payloads ${dryRun ? "(dry run) " : ""}for ${pkg.version} at ${commit} from its exact materialized commit tree; no manifest, seal, signature, lock or receipt written:\n${lines.join("\n")}`)
        }
      }
    } catch (error) {
      problems.push(`staging payloads failed: ${commandFailure(error)}`)
    }
  }
  if (problems.length > 0) {
    console.error(`no release: ${problems.join("; ")}`)
    failed = true
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
if (failed) process.exit(1)
