// The historical v1 matrix reader used by `supported-check.mjs --reader historical` until #232 replaces the matrix and
// release readers with the beta release protocol.
//
// The reader installs its checker from the local Git object store at the full commit and tree below, into a temporary
// isolated directory. It never downloads historical source and never installs an npm package. The pin must be reachable
// locally, currently through the public tag `v0.0.0-beta` (or a retained branch at the same commit), fetched by ordinary
// branch and tag refspecs. The legacy `allowHistoricalTested` option stays inside that pinned v1 checker; v2
// declarations are refused in both directions.
//
// Cutover API for #232:
//   HISTORICAL_V1_COMMIT, HISTORICAL_V1_TREE: the full immutable Git object IDs of the pinned v1 reader.
//   runHistoricalSupportedCheck(argv): install the pinned reader, run it with the given `--matrix`, `--api` and
//   `--private` arguments, return its exit status, and remove the temporary directory.
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

export const HISTORICAL_V1_COMMIT = "06404083bb6a9f201e05c95410afefcbee0ca570"
export const HISTORICAL_V1_TREE = "8d5c2e956391372babe610792abeecfaaa52aa95"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const OID = /^[0-9a-f]{40}$/
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0" }

/** One local Git command, with object replacement disabled so the pinned identities cannot move. */
function git(args) {
  return execFileSync("git", ["--no-replace-objects", "-C", root, ...args], { env: GIT_ENV, encoding: "utf8" })
}

/** Check that the local Git object store holds exactly the pinned commit and tree, and nowhere else. */
function verifyPinnedReader() {
  if (!OID.test(HISTORICAL_V1_COMMIT) || !OID.test(HISTORICAL_V1_TREE)) {
    throw new Error("the pinned v1 reader identity must be full 40-character lowercase Git object IDs")
  }
  let commitType
  let treeType
  try {
    commitType = git(["cat-file", "-t", HISTORICAL_V1_COMMIT]).trim()
  } catch {
    throw new Error(
      `the pinned v1 commit ${HISTORICAL_V1_COMMIT} is not in the local Git object store; use a full-history checkout (fetch-depth: 0) or keep the exact commit reachable through the retained tag v0.0.0-beta or a retained branch; this checker never downloads historical source`,
    )
  }
  if (commitType !== "commit") {
    throw new Error(`the pinned v1 commit ${HISTORICAL_V1_COMMIT} is not a commit object`)
  }
  try {
    treeType = git(["cat-file", "-t", HISTORICAL_V1_TREE]).trim()
  } catch {
    throw new Error(
      `the pinned v1 tree ${HISTORICAL_V1_TREE} is not in the local Git object store; use a full-history checkout (fetch-depth: 0) or keep the exact commit reachable through the retained tag v0.0.0-beta or a retained branch; this checker never downloads historical source`,
    )
  }
  if (treeType !== "tree") {
    throw new Error(`the pinned v1 tree ${HISTORICAL_V1_TREE} is not a tree object`)
  }
  let commit
  let tree
  try {
    commit = git(["rev-parse", "--verify", `${HISTORICAL_V1_COMMIT}^{commit}`]).trim()
    tree = git(["rev-parse", "--verify", `${HISTORICAL_V1_COMMIT}^{tree}`]).trim()
  } catch {
    throw new Error(
      `the pinned v1 commit ${HISTORICAL_V1_COMMIT} does not resolve to its tree ${HISTORICAL_V1_TREE}; use a full-history checkout (fetch-depth: 0) or keep the exact commit reachable through the retained tag v0.0.0-beta or a retained branch; this checker never downloads historical source`,
    )
  }
  if (commit !== HISTORICAL_V1_COMMIT) {
    throw new Error(`the local commit does not match the pinned v1 commit ${HISTORICAL_V1_COMMIT}`)
  }
  if (tree !== HISTORICAL_V1_TREE) {
    throw new Error(`the local commit ${HISTORICAL_V1_COMMIT} does not have the pinned v1 tree ${HISTORICAL_V1_TREE}`)
  }
}

/** Export the verified v1 tree into a new temporary directory and return its checker path. */
function installPinnedReader() {
  verifyPinnedReader()
  const directory = mkdtempSync(join(tmpdir(), "supported-check-v1-"))
  try {
    const archive = spawnSync(
      "git",
      ["--no-replace-objects", "-C", root, "archive", "--format=tar", HISTORICAL_V1_COMMIT],
      { env: GIT_ENV, maxBuffer: 64 * 1024 * 1024 },
    )
    if (archive.error !== undefined || archive.status !== 0) {
      const reason = archive.stderr?.toString().trim() || archive.error?.message || "git archive failed"
      throw new Error(`could not read the pinned v1 commit ${HISTORICAL_V1_COMMIT}: ${reason}`)
    }
    const extracted = spawnSync("tar", ["-xf", "-", "-C", directory], { input: archive.stdout })
    if (extracted.error !== undefined || extracted.status !== 0) {
      const reason = extracted.stderr?.toString().trim() || extracted.error?.message || "tar failed"
      throw new Error(`could not install the pinned v1 tree ${HISTORICAL_V1_TREE}: ${reason}`)
    }
    const checker = join(directory, "scripts", "supported-check.mjs")
    if (!existsSync(checker)) throw new Error("the pinned v1 tree has no scripts/supported-check.mjs")
    return { directory, checker }
  } catch (error) {
    rmSync(directory, { recursive: true, force: true })
    throw error
  }
}

/** Install and run the pinned v1 historical checker in isolation, then remove the installation. */
export function runHistoricalSupportedCheck(argv = process.argv.slice(2)) {
  const has = (flag) => argv.some((arg) => arg === `--${flag}` || arg.startsWith(`--${flag}=`))
  const args = [...argv]
  if (!has("matrix")) args.push("--matrix", join(root, "SUPPORTED.md"))
  if (!has("private")) args.push("--private", join(root, ".github", "supported-private.json"))
  const installed = installPinnedReader()
  try {
    const child = spawnSync(process.execPath, [installed.checker, ...args], { stdio: "inherit", env: process.env })
    if (child.error !== undefined) {
      console.error(`supported-check historical reader failed to start: ${child.error.message}`)
      return 1
    }
    if (child.signal !== null) {
      console.error(`supported-check historical reader stopped by signal ${child.signal}`)
      return 1
    }
    return child.status ?? 1
  } finally {
    rmSync(installed.directory, { recursive: true, force: true })
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = runHistoricalSupportedCheck(process.argv.slice(2))
  } catch (error) {
    console.error(`supported-check historical reader failed: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
