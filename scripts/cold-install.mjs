// Verifies canonical staged sidecars and installs the raw tarball cold and offline.
//
//   node scripts/cold-install.mjs --lock <staged-dependency.v1 JSON> --assets <staged directory> \
//     --repo <exact reviewed commit checkout> [--bundle <sealed-bundle.v1 JSON>]
//     [--receipt <publication-receipt.v1 JSON>] [--json]
//
// The staged directory must contain the exact assets named by the lock, including canonical release.json and
// SHA256SUMS. release.json must be canonical release.v1 bytes and match the lock's release_manifest_sha256. Optional
// canonical bundle and receipt sidecars are verified against the manifest, the full asset set and the staged bytes.
// The exact reviewed commit is materialized from its regular Git blobs with isolated Git reads. Before any candidate
// module is loaded or npm runs, the tarball's packed file set and bytes are checked against that commit and its
// package.json files list, the standalone conformance module bytes are checked against the deterministic assembly of
// that commit's committed dist conformance modules, and the schema bundle bytes are checked against that commit's
// committed dist schemas. Runtime dependencies, local references and package lifecycle scripts are refused before
// installation. Verified tarball, standalone module and schema bytes are copied to a private ancestor-isolated
// temporary root and checked again before the fresh empty-cache offline npm install and clean-environment runner use
// only those copies. Module resolution is confined to the private root so ancestor node_modules cannot satisfy
// imports. It never uses network or checkout fallback and compares every packed export, the packed schema files,
// the standalone conformance module and the schema bundle with the installed runtime. This helper never seals, signs,
// tags or publishes anything.
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { TextDecoder, isDeepStrictEqual } from "node:util"
import { gunzipSync, inflateRawSync } from "node:zlib"
import { assembleStandaloneModule } from "./standalone-module.mjs"

const ownRoot = join(dirname(fileURLToPath(import.meta.url)), "..")
const release = await import(pathToFileURL(join(ownRoot, "dist", "release.js")).href)
let typescriptParser
try {
  const loaded = await import(pathToFileURL(join(ownRoot, "node_modules", "typescript", "lib", "typescript.js")).href)
  typescriptParser = loaded.default ?? loaded
} catch {
  typescriptParser = undefined
}
const args = process.argv.slice(2)
let lockOption
let assetsOption
let repoOption
let bundleOption
let receiptOption
let json = false
const usageProblems = []
const seenOptions = new Set()

for (let index = 0; index < args.length; index++) {
  const arg = args[index]
  if (arg === "--json") {
    if (seenOptions.has(arg)) usageProblems.push(`${arg} is given more than once`)
    seenOptions.add(arg)
    json = true
    continue
  }
  if (arg === "--lock" || arg === "--assets" || arg === "--repo" || arg === "--bundle" || arg === "--receipt") {
    if (seenOptions.has(arg)) {
      usageProblems.push(`${arg} is given more than once`)
      index += args[index + 1] !== undefined && !args[index + 1].startsWith("--") ? 1 : 0
      continue
    }
    seenOptions.add(arg)
    const value = args[++index]
    if (value === undefined || value.startsWith("--") || value.trim() === "") {
      usageProblems.push(`${arg} needs a non-empty value`)
      continue
    }
    if (arg === "--lock") lockOption = value
    else if (arg === "--assets") assetsOption = value
    else if (arg === "--repo") repoOption = value
    else if (arg === "--bundle") bundleOption = value
    else if (arg === "--receipt") receiptOption = value
    continue
  }
  usageProblems.push(`"${arg}" is not an option`)
}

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

function commandFailure(error) {
  if (error !== null && typeof error === "object") {
    const stderr = "stderr" in error && error.stderr !== undefined && error.stderr !== null ? String(error.stderr).trim() : ""
    const stdout = "stdout" in error && error.stdout !== undefined && error.stdout !== null ? String(error.stdout).trim() : ""
    if (stderr !== "") return stderr
    if (stdout !== "") return stdout
  }
  return error instanceof Error ? error.message : String(error)
}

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

function runIsolatedGit(repoDir, gitArguments, options = {}) {
  return execFileSync("git", ["--no-replace-objects", "-C", repoDir, ...gitArguments], { env: isolatedGitEnvironment(repoDir), stdio: ["ignore", "pipe", "pipe"], ...options })
}

function exactCommitAndTree(repoDir, commit, targetProblems) {
  let commitOk = false
  try {
    const resolved = String(runIsolatedGit(repoDir, ["rev-parse", "--verify", `${commit}^{commit}`], { encoding: "utf8" })).trim()
    if (resolved !== commit) targetProblems.push(`commit ${commit} resolves to ${JSON.stringify(resolved)}, not the exact commit OID`)
    else commitOk = true
  } catch (error) {
    targetProblems.push(`commit ${commit} is not the exact commit in ${repoDir}: ${commandFailure(error)}`)
  }
  if (!commitOk) return false
  try {
    const tree = String(runIsolatedGit(repoDir, ["rev-parse", "--verify", `${commit}^{tree}`], { encoding: "utf8" })).trim()
    if (!/^[0-9a-f]{40}$/.test(tree)) throw new Error(`tree resolved to ${JSON.stringify(tree)}, not a full tree OID`)
    return true
  } catch (error) {
    targetProblems.push(`commit ${commit} has no unambiguous tree in ${repoDir}: ${commandFailure(error)}`)
    return false
  }
}

function materializeExactCommit(repoDir, commit, targetProblems) {
  let listing
  try {
    listing = runIsolatedGit(repoDir, ["ls-tree", "-r", "-z", "--full-tree", commit], { maxBuffer: 64 * 1024 * 1024 })
  } catch (error) {
    targetProblems.push(`the commit tree cannot be listed: ${commandFailure(error)}`)
    return undefined
  }
  let decoded
  try {
    decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(listing)
  } catch (error) {
    targetProblems.push(`the commit tree contains invalid raw UTF-8 filename bytes: ${commandFailure(error)}`)
    return undefined
  }
  const entries = decoded.split("\u0000").filter((entry) => entry !== "")
  if (entries.length === 0) {
    targetProblems.push("the commit tree has no regular files")
    return undefined
  }
  const files = []
  const seen = new Set()
  for (const entry of entries) {
    const separator = entry.indexOf("\t")
    if (separator < 0) {
      targetProblems.push("the commit tree has an ambiguous git ls-tree entry")
      return undefined
    }
    const meta = entry.slice(0, separator).split(" ")
    const path = entry.slice(separator + 1)
    if (meta.length !== 3) {
      targetProblems.push(`the commit tree has ambiguous metadata for ${JSON.stringify(path)}`)
      return undefined
    }
    const [mode, kind, oid] = meta
    if (kind !== "blob" || (mode !== "100644" && mode !== "100755") || !/^[0-9a-f]{40}$/.test(oid)) {
      targetProblems.push(`the commit's ${path} is not a regular Git blob (mode ${JSON.stringify(mode)}, type ${JSON.stringify(kind)})`)
      return undefined
    }
    if (path === "" || path.startsWith("/") || path.includes("\\") || path.includes("\u0000") || path.split("/").some((part) => part === "" || part === "." || part === "..")) {
      targetProblems.push(`the commit tree contains an unsafe path ${JSON.stringify(path)}`)
      return undefined
    }
    if (seen.has(path)) {
      targetProblems.push(`the commit tree contains duplicate path ${JSON.stringify(path)}`)
      return undefined
    }
    seen.add(path)
    files.push({ path, mode, oid })
  }
  const oids = [...new Set(files.map((file) => file.oid))]
  let batch
  try {
    batch = runIsolatedGit(repoDir, ["cat-file", "--batch"], { input: `${oids.join("\n")}\n`, maxBuffer: 512 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] })
  } catch (error) {
    targetProblems.push(`the commit blobs cannot be read: ${commandFailure(error)}`)
    return undefined
  }
  const objects = new Map()
  let offset = 0
  for (const oid of oids) {
    const newline = batch.indexOf(0x0a, offset)
    if (newline < 0) {
      targetProblems.push(`git cat-file returned a truncated header for ${oid}`)
      return undefined
    }
    const header = batch.subarray(offset, newline).toString("utf8")
    const match = /^([0-9a-f]{40}) blob ([0-9]+)$/.exec(header)
    if (match === null || match[1] !== oid) {
      targetProblems.push(`git cat-file returned unexpected object header ${JSON.stringify(header)} for ${oid}`)
      return undefined
    }
    const size = Number(match[2])
    const start = newline + 1
    const end = start + size
    if (!Number.isSafeInteger(size) || end >= batch.length || batch[end] !== 0x0a) {
      targetProblems.push(`git cat-file returned truncated object bytes for ${oid}`)
      return undefined
    }
    objects.set(oid, Buffer.from(batch.subarray(start, end)))
    offset = end + 1
  }
  if (offset !== batch.length) {
    targetProblems.push("git cat-file returned trailing bytes after the requested blobs")
    return undefined
  }
  const result = new Map()
  for (const file of files) {
    const bytes = objects.get(file.oid)
    if (bytes === undefined) {
      targetProblems.push(`git cat-file did not return blob ${file.oid} for ${file.path}`)
      return undefined
    }
    result.set(file.path, { bytes, mode: file.mode })
  }
  return result
}

function decodeTarText(bytes, label) {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
}

function tarNumber(field, label) {
  if (field.length > 0 && (field[0] & 0x80) !== 0) {
    let value = 0
    for (let index = 1; index < field.length; index++) {
      value = value * 256 + field[index]
      if (!Number.isSafeInteger(value)) throw new Error(`${label} does not fit a safe integer`)
    }
    return value
  }
  const text = field.toString("latin1").replace(/\0.*$/, "").trim()
  if (text === "") return 0
  if (!/^[0-7]+$/.test(text)) throw new Error(`${label} is not an octal number`)
  const value = Number.parseInt(text, 8)
  if (!Number.isSafeInteger(value)) throw new Error(`${label} does not fit a safe integer`)
  return value
}

function parsePaxHeader(payload, target) {
  let offset = 0
  while (offset < payload.length) {
    let space = offset
    while (space < payload.length && payload[space] !== 0x20) space++
    if (space >= payload.length) throw new Error("pax record has no length separator")
    const lengthText = payload.subarray(offset, space).toString("latin1")
    if (!/^[0-9]+$/.test(lengthText)) throw new Error("pax record length is not decimal")
    const length = Number(lengthText)
    if (!Number.isSafeInteger(length) || length <= space - offset + 1 || offset + length > payload.length) throw new Error("pax record length is invalid")
    const record = payload.subarray(space + 1, offset + length)
    if (record.length === 0 || record[record.length - 1] !== 0x0a) throw new Error("pax record is not newline terminated")
    const content = record.subarray(0, record.length - 1)
    const equals = content.indexOf(0x3d)
    if (equals <= 0) throw new Error("pax record has no key")
    const key = content.subarray(0, equals).toString("latin1")
    const value = decodeTarText(content.subarray(equals + 1), `pax ${key}`)
    target[key] = value
    offset += length
  }
}

function validateSingleGzipMember(tarballBytes, targetProblems) {
  if (tarballBytes.length < 18 || tarballBytes[0] !== 0x1f || tarballBytes[1] !== 0x8b || tarballBytes[2] !== 0x08) {
    targetProblems.push("the tarball is not readable gzip data: missing the gzip header")
    return false
  }
  const flags = tarballBytes[3]
  if ((flags & 0xe0) !== 0) {
    targetProblems.push("the tarball is not readable gzip data: reserved gzip header flags are set")
    return false
  }
  let offset = 10
  try {
    if ((flags & 0x04) !== 0) {
      if (offset + 2 > tarballBytes.length) throw new Error("truncated extra header length")
      const extraLength = tarballBytes.readUInt16LE(offset)
      offset += 2
      if (offset + extraLength > tarballBytes.length) throw new Error("truncated extra header")
      offset += extraLength
    }
    for (const flag of [0x08, 0x10]) {
      if ((flags & flag) === 0) continue
      const nul = tarballBytes.indexOf(0, offset)
      if (nul < 0) throw new Error("unterminated gzip header string")
      offset = nul + 1
    }
    if ((flags & 0x02) !== 0) {
      offset += 2
      if (offset > tarballBytes.length) throw new Error("truncated gzip header checksum")
    }
  } catch (error) {
    targetProblems.push(`the tarball is not readable gzip data: ${commandFailure(error)}`)
    return false
  }
  let inflated
  try {
    inflated = inflateRawSync(tarballBytes.subarray(offset), { info: true })
  } catch (error) {
    targetProblems.push(`the tarball is not readable gzip data: ${commandFailure(error)}`)
    return false
  }
  const consumed = inflated?.engine?.bytesWritten
  if (!Number.isSafeInteger(consumed) || consumed <= 0) {
    targetProblems.push("the tarball gzip member length cannot be verified")
    return false
  }
  const memberEnd = offset + consumed + 8
  if (memberEnd > tarballBytes.length) {
    targetProblems.push("the tarball gzip member is truncated before its checksum and size trailer")
    return false
  }
  if (memberEnd !== tarballBytes.length) {
    const nextIsGzipMember = tarballBytes[memberEnd] === 0x1f && tarballBytes[memberEnd + 1] === 0x8b
    targetProblems.push(nextIsGzipMember ? "the tarball contains concatenated gzip members; exactly one gzip member is required" : "the tarball has trailing data after its single gzip member")
    return false
  }
  return true
}

function readTarGzEntries(tarballBytes, targetProblems) {
  if (!validateSingleGzipMember(tarballBytes, targetProblems)) return undefined
  let data
  try {
    data = gunzipSync(tarballBytes, { rejectGarbageAfterEnd: true })
  } catch (error) {
    targetProblems.push(`the tarball is not readable gzip data: ${commandFailure(error)}`)
    return undefined
  }
  const files = new Map()
  let offset = 0
  let pending = {}
  let global = {}
  let ended = false
  try {
    while (offset + 512 <= data.length) {
      const header = data.subarray(offset, offset + 512)
      if (header.every((byte) => byte === 0)) {
        if (offset + 1024 > data.length || !data.subarray(offset + 512, offset + 1024).every((byte) => byte === 0)) {
          throw new Error("tar archive must end with two zero blocks")
        }
        const remainder = data.subarray(offset + 1024)
        if (remainder.length % 512 !== 0 || !remainder.every((byte) => byte === 0)) {
          throw new Error("tar archive has nonzero or unaligned bytes after the two terminal zero blocks")
        }
        ended = true
        break
      }
      const storedChecksum = tarNumber(header.subarray(148, 156), "tar header checksum")
      let computed = 0
      for (let index = 0; index < 512; index++) computed += index >= 148 && index < 156 ? 0x20 : header[index]
      if (storedChecksum !== computed) throw new Error("tar header checksum does not match")
      const size = tarNumber(header.subarray(124, 136), "tar entry size")
      const type = String.fromCharCode(header[156])
      const payloadStart = offset + 512
      const payloadEnd = payloadStart + size
      if (!Number.isSafeInteger(size) || size < 0 || payloadEnd > data.length) throw new Error("tar entry is truncated")
      const payload = data.subarray(payloadStart, payloadEnd)
      offset = payloadStart + Math.ceil(size / 512) * 512
      if (type === "x" || type === "g") {
        const records = {}
        parsePaxHeader(payload, records)
        if (type === "x") pending = { ...pending, ...records }
        else global = { ...global, ...records }
        continue
      }
      if (type === "L") {
        const text = decodeTarText(payload, "GNU long name").replace(/\0+$/, "")
        pending.path = text
        continue
      }
      if (type === "1" || type === "2") throw new Error("tar contains a link entry; refusing an ambiguous package")
      if (type !== "0" && type !== "\u0000" && type !== "5") throw new Error(`tar contains unsupported entry type ${JSON.stringify(type)}`)
      const nameBytes = header.subarray(0, 100)
      const nul = nameBytes.indexOf(0)
      const nameText = decodeTarText(nul < 0 ? nameBytes : nameBytes.subarray(0, nul), "tar entry name")
      const magic = header.subarray(257, 263).toString("latin1")
      let prefixText = ""
      if (magic === "ustar\0" || magic === "ustar ") {
        const prefixBytes = header.subarray(345, 500)
        const prefixNul = prefixBytes.indexOf(0)
        prefixText = decodeTarText(prefixNul < 0 ? prefixBytes : prefixBytes.subarray(0, prefixNul), "tar entry prefix")
      }
      const path = pending.path ?? global.path ?? (prefixText === "" ? nameText : `${prefixText}/${nameText}`)
      const overrideSize = pending.size ?? global.size
      if (overrideSize !== undefined) {
        if (!/^[0-9]+$/.test(overrideSize)) throw new Error("pax size is not decimal")
        const declared = Number(overrideSize)
        if (declared !== size) throw new Error("pax size differs from the tar header")
      }
      pending = {}
      const rawPath = path.startsWith("./") ? path.slice(2) : path
      if (rawPath === "" || rawPath.startsWith("/") || rawPath.includes("\\") || rawPath.includes("\u0000")) throw new Error(`tar entry path ${JSON.stringify(rawPath)} is unsafe`)
      if (type === "5") {
        if (size !== 0) throw new Error("tar directory entry has content")
        const directoryPath = rawPath.endsWith("/") ? rawPath.slice(0, -1) : rawPath
        if (directoryPath.split("/").some((part) => part === "" || part === "." || part === "..")) throw new Error(`tar entry path ${JSON.stringify(rawPath)} is unsafe`)
        continue
      }
      const parts = rawPath.split("/")
      if (parts.some((part) => part === "" || part === "." || part === "..")) throw new Error(`tar entry path ${JSON.stringify(rawPath)} is unsafe`)
      if (rawPath === "package" || !rawPath.startsWith("package/")) throw new Error(`tar entry ${JSON.stringify(rawPath)} is outside package/`)
      const relativePath = rawPath.slice("package/".length)
      if (relativePath === "" || files.has(relativePath)) throw new Error(`tar entry ${JSON.stringify(rawPath)} is empty or duplicated`)
      files.set(relativePath, Buffer.from(payload))
    }
  } catch (error) {
    targetProblems.push(`the tarball is not a safe tar archive: ${commandFailure(error)}`)
    return undefined
  }
  if (!ended) {
    targetProblems.push("the tarball has no two terminal zero blocks")
    return undefined
  }
  return files
}

function isLoopbackUrlSpecifier(value) {
  const specialScheme = /^(?:https?|wss?|ftp):/i.test(value)
  if (!specialScheme && !/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value)) return false
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    return true
  }
  const authorityMatch = /^[A-Za-z][A-Za-z0-9+.-]*:(?:[\\/]{0,2})([^/?#\\]*)/.exec(value)
  let authority = authorityMatch === null ? "" : authorityMatch[1]
  const at = authority.lastIndexOf("@")
  if (at >= 0) authority = authority.slice(at + 1)
  const bracketed = authority.startsWith("[")
  let rawHost = ""
  if (bracketed) {
    const close = authority.indexOf("]")
    if (close < 0) return true
    const tail = authority.slice(close + 1)
    if (tail !== "" && !/^:[0-9]+$/.test(tail)) return true
    rawHost = authority.slice(1, close)
  } else {
    const colon = authority.lastIndexOf(":")
    if (colon >= 0) {
      const port = authority.slice(colon + 1)
      if (port !== "" && !/^[0-9]+$/.test(port)) return true
      rawHost = authority.slice(0, colon)
    } else {
      rawHost = authority
    }
  }
  if (rawHost === "") return true
  if (!bracketed) {
    const bareHost = rawHost.replace(/\.$/, "").toLowerCase()
    const labels = bareHost.split(".")
    const numericStyle = labels.length > 0 && labels.every((label) => /^(?:0x[0-9a-f]+|[0-9]+)$/.test(label))
    if (numericStyle) {
      const canonicalDecimalIpv4 = /^(?:0|[1-9][0-9]{0,2})(?:\.(?:0|[1-9][0-9]{0,2})){3}$/.test(bareHost)
      if (!canonicalDecimalIpv4) return true
      if (bareHost.split(".").some((part) => Number(part) > 255)) return true
    }
  }
  let hostname = parsed.hostname.toLowerCase()
  if (hostname.startsWith("[") && hostname.endsWith("]")) hostname = hostname.slice(1, -1)
  hostname = hostname.replace(/\.$/, "")
  if (hostname === "") return true
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    /^127\./.test(hostname) ||
    hostname === "0.0.0.0" ||
    hostname === "::" ||
    hostname === "0:0:0:0:0:0:0:0" ||
    hostname === "::1" ||
    hostname === "0:0:0:0:0:0:0:1" ||
    /^::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(hostname) ||
    hostname === "::ffff:0:0" ||
    hostname === "0:0:0:0:0:ffff:0:0"
  )
}

function isLocalDependencySpecifier(specifier) {
  if (typeof specifier !== "string") return true
  if (/[\\\u0000-\u001f\u007f]/.test(specifier)) return true
  const value = specifier.trim()
  if (value === "") return false
  if (isLoopbackUrlSpecifier(value)) return true
  if (/^(?:file|link|portal|workspace|path|git\+file|git:file):/i.test(value)) return true
  if (/^npm:/i.test(value)) {
    const rest = value.slice(4)
    if (rest === "") return true
    let specifierAfterAlias
    if (rest.startsWith("@")) {
      const match = /^(@[A-Za-z0-9][A-Za-z0-9._~-]*\/[A-Za-z0-9][A-Za-z0-9._~-]*)(?:@(.*))?$/s.exec(rest)
      if (match === null) return true
      specifierAfterAlias = match[2]
    } else {
      const separator = rest.indexOf("@")
      const packageName = separator < 0 ? rest : rest.slice(0, separator)
      if (!/^[A-Za-z0-9][A-Za-z0-9._~-]*$/.test(packageName)) return true
      specifierAfterAlias = separator < 0 ? undefined : rest.slice(separator + 1)
    }
    if (specifierAfterAlias === undefined) return false
    if (specifierAfterAlias === "" || specifierAfterAlias.startsWith("@") || /\s/.test(specifierAfterAlias)) return true
    if (isLocalDependencySpecifier(specifierAfterAlias)) return true
    return specifierAfterAlias.includes("@")
  }
  if (value === "~" || value === "." || value === "..") return true
  if (/^~[\\/]/.test(value) || /^\.\.?[\\/]/.test(value)) return true
  if (value.startsWith("/") || value.startsWith("\\")) return true
  return /^[A-Za-z]:/.test(value)
}

function checkRuntimePackageRules(packageJson, targetProblems) {
  const forbiddenDependencyFields = ["dependencies", "optionalDependencies", "peerDependencies", "bundledDependencies", "bundleDependencies", "peerDependenciesMeta"]
  for (const key of forbiddenDependencyFields) {
    if (Object.hasOwn(packageJson, key)) {
      targetProblems.push(`the tarball package.json declares ${key}; runtime dependencies including local file references, file: and link: references are refused before installation`)
    }
  }
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies", "devDependencies"]) {
    if (!Object.hasOwn(packageJson, field) || packageJson[field] === undefined) continue
    const map = packageJson[field]
    if (map === null || typeof map !== "object" || Array.isArray(map)) {
      if (field === "devDependencies") targetProblems.push("the tarball package.json devDependencies field is not an object")
      else targetProblems.push(`the tarball package.json ${field} field is not an object`)
      continue
    }
    for (const name of Object.keys(map).sort()) {
      const specifier = map[name]
      if (isLocalDependencySpecifier(specifier)) {
        targetProblems.push(`the tarball package.json ${field} entry ${name} uses a local file:, link:, git+file:, npm-aliased-local or path dependency reference ${JSON.stringify(specifier)}; local dependencies are refused before installation`)
      }
    }
  }
  if (Object.hasOwn(packageJson, "overrides") && packageJson.overrides !== undefined) {
    const overrides = packageJson.overrides
    if (overrides === null || typeof overrides !== "object" || Array.isArray(overrides)) {
      targetProblems.push("the tarball package.json overrides field is not an object")
    } else {
      const inspectOverrides = (fieldPath, value) => {
        if (typeof value === "string") {
          if (isLocalDependencySpecifier(value)) {
            targetProblems.push(`the tarball package.json ${fieldPath} uses a local file:, link:, git+file:, npm-aliased-local, loopback or path override reference ${JSON.stringify(value)}; local overrides are refused before installation`)
          }
          return
        }
        if (value !== null && typeof value === "object" && !Array.isArray(value)) {
          for (const [key, nested] of Object.entries(value)) inspectOverrides(`${fieldPath}.${key}`, nested)
          return
        }
        targetProblems.push(`the tarball package.json ${fieldPath} is not a string or object`)
      }
      for (const key of Object.keys(overrides).sort()) inspectOverrides(`overrides.${key}`, overrides[key])
    }
  }
  const lifecycleScripts = new Set(["preinstall", "install", "postinstall", "preuninstall", "uninstall", "postuninstall", "prepublish", "prepublishOnly", "prepare", "preprepare", "postprepare", "prepack", "postpack", "preversion", "version", "postversion"])
  if (packageJson.scripts !== undefined) {
    if (packageJson.scripts === null || typeof packageJson.scripts !== "object" || Array.isArray(packageJson.scripts)) {
      targetProblems.push("the tarball package.json scripts field is not an object")
    } else {
      for (const key of Object.keys(packageJson.scripts).sort()) {
        if (lifecycleScripts.has(key)) targetProblems.push(`the tarball package.json declares lifecycle script ${key}; package lifecycle scripts are refused before installation`)
      }
    }
  }
}

function compareJsonKeys(left, right) {
  const a = Array.from(left, (character) => character.codePointAt(0))
  const b = Array.from(right, (character) => character.codePointAt(0))
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    if (a[index] !== b[index]) return a[index] - b[index]
  }
  return a.length - b.length
}

function wellFormedJsonString(text) {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      if (index + 1 >= text.length) throw new Error("unpaired high surrogate in JSON string")
      const next = text.charCodeAt(index + 1)
      if (next < 0xdc00 || next > 0xdfff) throw new Error("unpaired high surrogate in JSON string")
      index++
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new Error("unpaired low surrogate in JSON string")
    }
  }
  return JSON.stringify(text)
}

function serializeCanonicalJson(value, depth = 0) {
  if (value === null) return "null"
  if (typeof value === "string") return wellFormedJsonString(value)
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("canonical JSON cannot represent a non-finite number")
    return JSON.stringify(value)
  }
  if (typeof value === "boolean") return value ? "true" : "false"
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]"
    const inner = "  ".repeat(depth + 1)
    return `[\n${value.map((item) => `${inner}${serializeCanonicalJson(item, depth + 1)}`).join(",\n")}\n${"  ".repeat(depth)}]`
  }
  if (typeof value === "object") {
    const keys = Object.keys(value).sort(compareJsonKeys)
    if (keys.length === 0) return "{}"
    const inner = "  ".repeat(depth + 1)
    const entries = keys.map((key) => `${inner}${wellFormedJsonString(key)}: ${serializeCanonicalJson(value[key], depth + 1)}`)
    return `{\n${entries.join(",\n")}\n${"  ".repeat(depth)}}`
  }
  throw new Error("canonical JSON cannot represent this value")
}

/** The genuine #31 persisted JSON form: sorted keys, two-space indent, UTF-8 literals and one final LF newline. */
function canonicalSidecarBytes(value) {
  return Buffer.from(`${serializeCanonicalJson(value)}\n`, "utf8")
}

function parseStrictJson(text) {
  let index = 0
  const fail = (message) => {
    throw new Error(`${message} at offset ${index}`)
  }
  const skipWhitespace = () => {
    while (index < text.length && (text[index] === " " || text[index] === "\t" || text[index] === "\n" || text[index] === "\r")) index++
  }
  const parseString = () => {
    if (text[index] !== '"') fail("expected a string")
    index++
    let result = ""
    while (index < text.length) {
      const character = text[index++]
      const code = character.charCodeAt(0)
      if (character === '"') return result
      if (character === "\\") {
        if (index >= text.length) fail("unterminated escape")
        const escaped = text[index++]
        if (escaped === '"') result += '"'
        else if (escaped === "\\") result += "\\"
        else if (escaped === "/") result += "/"
        else if (escaped === "b") result += "\b"
        else if (escaped === "f") result += "\f"
        else if (escaped === "n") result += "\n"
        else if (escaped === "r") result += "\r"
        else if (escaped === "t") result += "\t"
        else if (escaped === "u") {
          if (index + 4 > text.length) fail("invalid unicode escape")
          const hex = text.slice(index, index + 4)
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail("invalid unicode escape")
          const code = Number.parseInt(hex, 16)
          index += 4
          if (code >= 0xd800 && code <= 0xdbff) {
            if (text[index] !== "\\" || text[index + 1] !== "u") fail("unpaired high surrogate")
            if (index + 6 > text.length) fail("unpaired high surrogate")
            const lowHex = text.slice(index + 2, index + 6)
            if (!/^[0-9a-fA-F]{4}$/.test(lowHex)) fail("unpaired high surrogate")
            const low = Number.parseInt(lowHex, 16)
            if (low < 0xdc00 || low > 0xdfff) fail("unpaired high surrogate")
            result += String.fromCharCode(code, low)
            index += 6
          } else if (code >= 0xdc00 && code <= 0xdfff) {
            fail("unpaired low surrogate")
          } else {
            result += String.fromCharCode(code)
          }
        } else fail("invalid escape")
      } else if (code < 0x20) {
        fail("unescaped control character")
      } else {
        result += character
      }
    }
    fail("unterminated string")
  }
  const parseNumber = () => {
    const start = index
    if (text[index] === "-") index++
    if (text[index] === "0") index++
    else {
      if (!/[1-9]/.test(text[index] ?? "")) fail("invalid number")
      while (index < text.length && /[0-9]/.test(text[index])) index++
    }
    if (text[index] === ".") {
      index++
      if (!/[0-9]/.test(text[index] ?? "")) fail("invalid fraction")
      while (index < text.length && /[0-9]/.test(text[index])) index++
    }
    if (text[index] === "e" || text[index] === "E") {
      index++
      if (text[index] === "+" || text[index] === "-") index++
      if (!/[0-9]/.test(text[index] ?? "")) fail("invalid exponent")
      while (index < text.length && /[0-9]/.test(text[index])) index++
    }
    const number = Number(text.slice(start, index))
    if (!Number.isFinite(number)) fail("number is not finite")
    return number
  }
  const parseValue = () => {
    skipWhitespace()
    if (index >= text.length) fail("expected a value")
    const character = text[index]
    if (character === "{") {
      index++
      skipWhitespace()
      const result = {}
      const keys = new Set()
      if (text[index] === "}") {
        index++
        return result
      }
      while (true) {
        skipWhitespace()
        const key = parseString()
        if (keys.has(key)) fail(`duplicate JSON key ${JSON.stringify(key)}`)
        keys.add(key)
        skipWhitespace()
        if (text[index] !== ":") fail("expected ':'")
        index++
        const value = parseValue()
        Object.defineProperty(result, key, { value, enumerable: true, writable: true, configurable: true })
        skipWhitespace()
        if (text[index] === ",") {
          index++
          continue
        }
        if (text[index] === "}") {
          index++
          return result
        }
        fail("expected ',' or '}'")
      }
    }
    if (character === "[") {
      index++
      skipWhitespace()
      const result = []
      if (text[index] === "]") {
        index++
        return result
      }
      while (true) {
        result.push(parseValue())
        skipWhitespace()
        if (text[index] === ",") {
          index++
          continue
        }
        if (text[index] === "]") {
          index++
          return result
        }
        fail("expected ',' or ']'")
      }
    }
    if (character === '"') return parseString()
    if (character === "-" || /[0-9]/.test(character)) return parseNumber()
    for (const [literal, value] of [["true", true], ["false", false], ["null", null]]) {
      if (text.startsWith(literal, index)) {
        index += literal.length
        return value
      }
    }
    fail("unexpected character")
  }
  const value = parseValue()
  skipWhitespace()
  if (index !== text.length) fail("trailing data")
  return value
}

function readCanonicalSidecar(path, label, targetProblems) {
  let raw
  try {
    raw = readFileSync(path)
  } catch (error) {
    targetProblems.push(`${label} is not readable: ${commandFailure(error)}`)
    return undefined
  }
  if (raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf) {
    targetProblems.push(`${label} has a UTF-8 BOM, not canonical #31 JSON bytes`)
    return undefined
  }
  let text
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw)
  } catch (error) {
    targetProblems.push(`${label} is not valid UTF-8: ${commandFailure(error)}`)
    return undefined
  }
  let value
  try {
    value = parseStrictJson(text)
  } catch (error) {
    targetProblems.push(`${label} is not strict duplicate-free JSON: ${error instanceof Error ? error.message : String(error)}`)
    return undefined
  }
  if (!raw.equals(canonicalSidecarBytes(value))) {
    targetProblems.push(`${label} is not canonical #31 JSON bytes: expected sorted object keys, two-space indent, UTF-8 and one final LF newline`)
    return undefined
  }
  return value
}

function readCommitContractVersion(commitFiles, targetProblems) {
  const entry = commitFiles.get("dist/index.js")
  if (entry === undefined) {
    targetProblems.push("the reviewed commit has no dist/index.js to derive CONTRACT_VERSION independently")
    return undefined
  }
  let text
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(entry.bytes)
  } catch (error) {
    targetProblems.push(`the reviewed commit's dist/index.js is not valid UTF-8: ${commandFailure(error)}`)
    return undefined
  }
  if (typescriptParser === undefined) {
    targetProblems.push("the reviewed commit's dist/index.js cannot be parsed: the TypeScript AST parser is unavailable")
    return undefined
  }
  const ts = typescriptParser
  let sourceFile
  try {
    sourceFile = ts.createSourceFile("dist/index.js", text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS)
  } catch (error) {
    targetProblems.push(`the reviewed commit's dist/index.js cannot be parsed: ${commandFailure(error)}`)
    return undefined
  }
  const parseDiagnostics = Array.isArray(sourceFile.parseDiagnostics) ? sourceFile.parseDiagnostics : []
  if (parseDiagnostics.length > 0) {
    const detail = parseDiagnostics
      .map((diagnostic) => (typeof diagnostic.messageText === "string" ? diagnostic.messageText : diagnostic.messageText?.messageText ?? "syntax error"))
      .join("; ")
    targetProblems.push(`the reviewed commit's dist/index.js is not valid JavaScript: ${detail}`)
    return undefined
  }
  const name = "CONTRACT_VERSION"
  const problems = []
  const addProblem = (message) => problems.push(`the reviewed commit's dist/index.js ${message}`)
  const bindingNamesOf = (bindingName) => {
    const names = []
    const visit = (node) => {
      if (ts.isIdentifier(node)) names.push(node.text)
      else if (ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node)) {
        for (const element of node.elements) {
          if (ts.isBindingElement(element)) visit(element.name)
        }
      }
    }
    visit(bindingName)
    return names
  }
  const declarations = []
  const conflicts = []
  const collectBindings = (node) => {
    if (ts.isVariableDeclaration(node)) {
      if (bindingNamesOf(node.name).includes(name)) declarations.push(node)
    } else if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) {
      if (node.name !== undefined && ts.isIdentifier(node.name) && node.name.text === name) conflicts.push("a function binding")
      for (const parameter of node.parameters) {
        if (bindingNamesOf(parameter.name).includes(name)) conflicts.push("a parameter binding")
      }
    } else if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      if (node.name !== undefined && node.name.text === name) conflicts.push("a class binding")
    } else if (ts.isImportClause(node)) {
      if (node.name !== undefined && node.name.text === name) conflicts.push("an import binding")
    } else if (ts.isImportSpecifier(node)) {
      if (node.name.text === name) conflicts.push("an import binding")
    } else if (ts.isImportEqualsDeclaration(node)) {
      if (node.name.text === name) conflicts.push("an import binding")
    } else if (ts.isNamespaceImport(node)) {
      if (node.name.text === name) conflicts.push("an import binding")
    } else if (ts.isCatchClause(node) && node.variableDeclaration !== undefined) {
      if (bindingNamesOf(node.variableDeclaration.name).includes(name)) conflicts.push("a catch binding")
    }
    ts.forEachChild(node, collectBindings)
  }
  ts.forEachChild(sourceFile, collectBindings)
  if (conflicts.length > 0) addProblem(`has a conflicting binding for ${name} (${[...new Set(conflicts)].join(", ")})`)
  if (declarations.length !== 1) {
    addProblem(`must declare ${name} exactly once at top level for an unambiguous contract version; found ${declarations.length} variable declarations`)
  }
  let declaredValue
  let directExport = false
  const declaration = declarations.length === 1 ? declarations[0] : undefined
  if (declaration !== undefined) {
    const list = declaration.parent
    const statement = list?.parent
    const topLevel = statement !== undefined && ts.isVariableStatement(statement) && statement.parent === sourceFile
    if (!topLevel) addProblem(`${name} must be declared by a top-level variable statement`)
    if (!ts.isIdentifier(declaration.name) || declaration.name.text !== name) addProblem(`${name} must be declared as a plain identifier`)
    const modifiers = statement !== undefined && ts.isVariableStatement(statement) ? (statement.modifiers ?? []) : []
    for (const modifier of modifiers) {
      if (modifier.kind === ts.SyntaxKind.ExportKeyword) directExport = true
      else addProblem(`has an unsupported modifier on the ${name} declaration`)
    }
    if (list !== undefined && (list.flags & ts.NodeFlags.Ambient) !== 0) addProblem(`${name} must not be an ambient declaration`)
    const initializer = declaration.initializer
    if (initializer === undefined || !ts.isNumericLiteral(initializer)) {
      addProblem(`${name} must have a canonical decimal integer literal initializer`)
    } else {
      const raw = initializer.getText(sourceFile)
      if (!/^(?:0|[1-9][0-9]*)$/.test(raw)) {
        addProblem(`${name} initializer ${JSON.stringify(raw)} is not a canonical decimal integer without leading zeros`)
      } else {
        const value = Number(raw)
        if (!Number.isSafeInteger(value)) addProblem(`${name} is not a safe integer`)
        else declaredValue = value
      }
    }
  }
  const isReferenceIdentifier = (node) => {
    if (!ts.isIdentifier(node) || node.text !== name) return false
    const parent = node.parent
    if (parent === undefined) return true
    if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
    if (ts.isPropertyAssignment(parent) && parent.name === node) return false
    if (ts.isPropertyDeclaration(parent) && parent.name === node) return false
    if (ts.isPropertySignature(parent) && parent.name === node) return false
    if (ts.isMethodDeclaration(parent) && parent.name === node) return false
    if (ts.isMethodSignature(parent) && parent.name === node) return false
    if (ts.isQualifiedName(parent) && parent.right === node) return false
    if (ts.isBindingElement(parent) && parent.propertyName === node) return false
    if (ts.isLabeledStatement(parent) && parent.label === node) return false
    return true
  }
  const containsReference = (node) => {
    let found = false
    const walk = (current) => {
      if (found) return
      if (ts.isIdentifier(current) && current.text === name && isReferenceIdentifier(current)) {
        found = true
        return
      }
      ts.forEachChild(current, walk)
    }
    walk(node)
    return found
  }
  const assignmentOperators = new Set(
    [
      ts.SyntaxKind.EqualsToken,
      ts.SyntaxKind.PlusEqualsToken,
      ts.SyntaxKind.MinusEqualsToken,
      ts.SyntaxKind.AsteriskEqualsToken,
      ts.SyntaxKind.AsteriskAsteriskEqualsToken,
      ts.SyntaxKind.SlashEqualsToken,
      ts.SyntaxKind.PercentEqualsToken,
      ts.SyntaxKind.LessThanLessThanEqualsToken,
      ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
      ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
      ts.SyntaxKind.AmpersandEqualsToken,
      ts.SyntaxKind.BarEqualsToken,
      ts.SyntaxKind.CaretEqualsToken,
      ts.SyntaxKind.AmpersandAmpersandEqualsToken,
      ts.SyntaxKind.BarBarEqualsToken,
      ts.SyntaxKind.QuestionQuestionEqualsToken,
    ].filter((kind) => kind !== undefined),
  )
  const mutations = new Set()
  const visitMutations = (node) => {
    if (ts.isIdentifier(node) && (node.text === "eval" || node.text === "Function")) {
      mutations.add(node.text === "eval" ? "direct eval" : "Function constructor")
    }
    if (ts.isBinaryExpression(node) && assignmentOperators.has(node.operatorToken.kind) && containsReference(node.left)) mutations.add("assignment")
    if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) && containsReference(node.operand)) {
      mutations.add("update")
    }
    if (ts.isDeleteExpression(node) && containsReference(node.expression)) mutations.add("delete")
    if ((ts.isForInStatement(node) || ts.isForOfStatement(node)) && !ts.isVariableDeclarationList(node.initializer) && containsReference(node.initializer)) mutations.add("loop assignment")
    ts.forEachChild(node, visitMutations)
  }
  visitMutations(sourceFile)
  if (mutations.size > 0) addProblem(`mutates ${name} (${[...mutations].join(", ")})`)
  let exactExportCount = directExport ? 1 : 0
  const exportProblems = new Set()
  const visitExports = (node) => {
    if (ts.isExportDeclaration(node)) {
      if (!node.isTypeOnly) {
        if (node.moduleSpecifier !== undefined) {
          if (node.exportClause === undefined) exportProblems.add("has a star re-export that could provide CONTRACT_VERSION")
          else if (ts.isNamedExports(node.exportClause)) {
            for (const element of node.exportClause.elements) {
              const local = (element.propertyName ?? element.name).text
              if (local === name || element.name.text === name) exportProblems.add(`re-exports ${name} from another module`)
            }
          } else if (ts.isNamespaceExport(node.exportClause) && node.exportClause.name.text === name) {
            exportProblems.add(`re-exports ${name} as a namespace`)
          }
        } else if (node.exportClause === undefined) {
          exportProblems.add("has an ambiguous export declaration")
        } else if (ts.isNamedExports(node.exportClause)) {
          for (const element of node.exportClause.elements) {
            if (element.isTypeOnly) continue
            const local = (element.propertyName ?? element.name).text
            const exported = element.name.text
            if (exported === name) {
              if (local !== name) exportProblems.add(`exports ${name} from a different local binding`)
              else if (element.propertyName !== undefined) exportProblems.add(`exports ${name} through an alias`)
              else exactExportCount++
            } else if (local === name) {
              exportProblems.add(`exports ${name} under an alias ${JSON.stringify(exported)}`)
            }
          }
        } else if (ts.isNamespaceExport(node.exportClause) && node.exportClause.name.text === name) {
          exportProblems.add(`exports ${name} as a namespace`)
        }
      }
    } else if (ts.isExportAssignment(node) && containsReference(node.expression)) {
      exportProblems.add(`exports ${name} as a default expression`)
    }
    ts.forEachChild(node, visitExports)
  }
  visitExports(sourceFile)
  for (const problem of exportProblems) addProblem(problem)
  if (exactExportCount !== 1) addProblem(`must export ${name} exactly once under its own name; found ${exactExportCount} exact exports`)
  if (problems.length > 0) {
    targetProblems.push(...[...new Set(problems)])
    return undefined
  }
  return declaredValue
}

function expectedPackedFiles(treeFiles, packageJson, targetProblems) {
  if (!Array.isArray(packageJson.files) || packageJson.files.length === 0) {
    targetProblems.push("the commit package.json has no files array for exact packed content verification")
    return undefined
  }
  const expected = new Set(["package.json"])
  for (const entry of packageJson.files) {
    if (typeof entry !== "string" || entry === "" || entry.startsWith("/") || entry.includes("\\") || entry.includes("\u0000") || /[*?[\]{}!]/.test(entry) || entry.split("/").some((part) => part === "." || part === "..")) {
      targetProblems.push(`the commit package.json files entry ${JSON.stringify(entry)} is not a plain path that can be verified against the commit`)
      return undefined
    }
    const clean = entry.endsWith("/") ? entry.slice(0, -1) : entry
    if (clean === "") {
      targetProblems.push(`the commit package.json files entry ${JSON.stringify(entry)} is not a safe path`)
      return undefined
    }
    let matched = false
    if (treeFiles.has(clean)) {
      expected.add(clean)
      matched = true
    }
    const prefix = `${clean}/`
    for (const path of treeFiles.keys()) {
      if (path.startsWith(prefix)) {
        expected.add(path)
        matched = true
      }
    }
    if (!matched) {
      targetProblems.push(`the commit package.json files entry ${JSON.stringify(entry)} matches no file in the reviewed commit`)
      return undefined
    }
  }
  return expected
}

function cleanExecutionEnvironment(home, extra = {}) {
  return {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: home,
    TMPDIR: home,
    LANG: "C.UTF-8",
    LC_ALL: "C.UTF-8",
    ...extra,
  }
}

function createIsolatedPrivateRoot() {
  const candidates = process.platform === "win32" ? [tmpdir()] : ["/tmp", tmpdir()].filter((value, index, array) => array.indexOf(value) === index)
  for (const base of candidates) {
    let stat
    try {
      stat = lstatSync(base)
    } catch {
      continue
    }
    if (!stat.isDirectory() || stat.isSymbolicLink()) continue
    try {
      const created = mkdtempSync(join(base, "plugin-contract-cold-"))
      chmodSync(created, 0o700)
      return created
    } catch {
      continue
    }
  }
  return undefined
}

function copyVerifiedRegularAsset(sourcePath, destinationDir, expected, label, targetProblems) {
  let stat
  try {
    stat = lstatSync(sourcePath)
  } catch (error) {
    targetProblems.push(`${label} ${expected.name} is unreadable: ${commandFailure(error)}`)
    return undefined
  }
  if (!stat.isFile() || stat.isSymbolicLink()) {
    targetProblems.push(`${label} ${expected.name} is not a regular non-symlink file`)
    return undefined
  }
  let bytes
  try {
    bytes = readFileSync(sourcePath)
  } catch (error) {
    targetProblems.push(`${label} ${expected.name} is unreadable: ${commandFailure(error)}`)
    return undefined
  }
  if (bytes.length !== expected.bytes || release.sha256Hex(bytes) !== expected.sha256) {
    targetProblems.push(`${label} ${expected.name} bytes changed after staged verification`)
    return undefined
  }
  const destination = join(destinationDir, expected.name)
  try {
    writeFileSync(destination, bytes, { flag: "wx", mode: 0o600 })
    chmodSync(destination, 0o600)
    if (!readFileSync(destination).equals(bytes)) throw new Error("private copy bytes differ from the verified asset")
  } catch (error) {
    targetProblems.push(`${label} ${expected.name} cannot be copied to the private verified directory: ${commandFailure(error)}`)
    return undefined
  }
  return destination
}

const output = (problems, summary) => {
  if (json) {
    process.stdout.write(`${JSON.stringify(problems.length === 0 ? { ok: true, ...summary } : { ok: false, problems }, null, 2)}\n`)
  } else if (problems.length > 0) {
    console.error(`cold-install failed:\n${problems.map((problem) => `- ${problem}`).join("\n")}`)
  } else {
    console.log(`cold-install: ${summary.repository} ${summary.tag} at ${summary.commit} installs offline; ${summary.exports.length} exports, ${summary.schemas} schemas match the standalone module and bundle`)
  }
  process.exit(problems.length === 0 ? 0 : 1)
}

if (usageProblems.length > 0) output(usageProblems, {})
if (lockOption === undefined) output(["--lock is required"], {})
if (assetsOption === undefined) output(["--assets is required"], {})
if (repoOption === undefined) output(["--repo is required: the reviewed commit checkout must bind the package and standalone bytes before loading"], {})

const lockPath = resolve(lockOption)
const assetsDir = resolve(assetsOption)
const problems = []
let lock
try {
  lock = JSON.parse(readFileSync(lockPath, "utf8"))
} catch (error) {
  output([`the dependency lock ${lockPath} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`], {})
}
problems.push(...release.checkStagedDependency(lock))
if (problems.length > 0) output([...new Set(problems)], {})

let releaseManifest
try {
  releaseManifest = JSON.parse(readFileSync(join(assetsDir, "release.json"), "utf8"))
} catch (error) {
  output([`staged release.json is not readable JSON: ${error instanceof Error ? error.message : String(error)}`], {})
}
problems.push(...release.verifyStagedDirectory(lock, assetsDir))

let bundle
if (bundleOption !== undefined) {
  bundle = readCanonicalSidecar(resolve(bundleOption), `the sealed bundle ${bundleOption}`, problems)
  if (bundle !== undefined) {
    problems.push(...release.checkReleaseAgainstBundle(releaseManifest, bundle))
    const lockSet = new Set(lock.assets.map((asset) => `${asset.name}\u0000${asset.bytes}\u0000${asset.sha256}`))
    const bundleSet = new Set(Array.isArray(bundle?.files) ? bundle.files.map((asset) => `${asset.name}\u0000${asset.bytes}\u0000${asset.sha256}`) : [])
    if (lockSet.size !== bundleSet.size || [...lockSet].some((item) => !bundleSet.has(item))) {
      problems.push("sealed bundle files do not match the staged dependency assets")
    }
  }
}

let receipt
if (receiptOption !== undefined) {
  receipt = readCanonicalSidecar(resolve(receiptOption), `the publication receipt ${receiptOption}`, problems)
  if (receipt !== undefined) {
    problems.push(...release.checkVerifiedReceipt(receipt, bundle === undefined ? {} : { bundle }))
    problems.push(...release.checkDependencyReceipts([lock], [receipt]))
    if (receipt.profile !== releaseManifest.profile) problems.push(`receipt profile ${JSON.stringify(receipt.profile)} differs from the release manifest profile ${JSON.stringify(releaseManifest.profile)}`)
    if (receipt.manifest_sha256 !== lock.release_manifest_sha256) problems.push("receipt manifest_sha256 differs from the staged dependency release_manifest_sha256")
  }
}
if (problems.length > 0) output([...new Set(problems)], {})

const manifestProblems = release.checkReleaseManifest(releaseManifest, {
  repository: lock.repository,
  tag: lock.tag,
  version: lock.version,
  commit: lock.commit,
})
problems.push(...manifestProblems)
const canonicalBytes = release.canonicalReleaseBytes(releaseManifest)
if (release.sha256Hex(canonicalBytes) !== lock.release_manifest_sha256) problems.push("staged release.json canonical digest differs from the lock")
const tarballs = releaseManifest.files.filter((file) => file.role === "tarball")
const modules = releaseManifest.files.filter((file) => file.role === "module")
const schemaFiles = releaseManifest.files.filter((file) => file.role === "schema")
if (tarballs.length !== 1) problems.push(`the staged release manifest must name exactly one tarball payload, found ${tarballs.length}`)
if (modules.length !== 1) problems.push(`the staged release manifest must name exactly one module payload, found ${modules.length}`)
if (schemaFiles.length !== 1) problems.push(`the staged release manifest must name exactly one schema payload, found ${schemaFiles.length}`)
if (problems.length > 0) output([...new Set(problems)], {})

const tarball = tarballs[0]
const moduleFile = modules[0]
const schemaFile = schemaFiles[0]
const sourceTarballPath = join(assetsDir, tarball.name)
const sourceStandalonePath = join(assetsDir, moduleFile.name)
const sourceSchemaPath = join(assetsDir, schemaFile.name)

const temp = createIsolatedPrivateRoot()
if (temp === undefined) output(["no ancestor-safe private temporary directory is available for cold install"], {})
chmodSync(temp, 0o700)
process.once("exit", () => {
  try {
    rmSync(temp, { recursive: true, force: true })
  } catch {
    // The verified result is what matters; a leftover private directory does not change it.
  }
})
const verifiedAssetsDir = join(temp, "verified")
mkdirSync(verifiedAssetsDir, { mode: 0o700 })
chmodSync(verifiedAssetsDir, 0o700)
const tarballPath = copyVerifiedRegularAsset(sourceTarballPath, verifiedAssetsDir, tarball, "staged tarball", problems)
const standalonePath = copyVerifiedRegularAsset(sourceStandalonePath, verifiedAssetsDir, moduleFile, "staged standalone module", problems)
const schemaPath = copyVerifiedRegularAsset(sourceSchemaPath, verifiedAssetsDir, schemaFile, "staged schema bundle", problems)
if (problems.length > 0 || tarballPath === undefined || standalonePath === undefined || schemaPath === undefined) {
  output([...new Set(problems.length > 0 ? problems : ["verified private asset copies could not be created"])], {})
}

let tarballPackage
let commitVersion
const repoDir = resolve(repoOption)
const ambiguousGitEnvironment = AMBIGUOUS_GIT_ENVIRONMENT.filter((key) => typeof process.env[key] === "string" && process.env[key] !== "")
if (ambiguousGitEnvironment.length > 0) {
  problems.push(`ambiguous Git environment variables are set (${ambiguousGitEnvironment.join(", ")}): unset them before cold-install verification`)
} else if (exactCommitAndTree(repoDir, lock.commit, problems)) {
  const commitFiles = materializeExactCommit(repoDir, lock.commit, problems)
  if (commitFiles !== undefined) {
    commitVersion = readCommitContractVersion(commitFiles, problems)
    const packageEntry = commitFiles.get("package.json")
    if (packageEntry === undefined) {
      problems.push("the reviewed commit has no package.json")
    } else {
      try {
        tarballPackage = JSON.parse(packageEntry.bytes.toString("utf8"))
      } catch (error) {
        problems.push(`the commit's package.json is not readable JSON: ${commandFailure(error)}`)
      }
      if (tarballPackage === null || typeof tarballPackage !== "object" || Array.isArray(tarballPackage)) {
        problems.push("the commit's package.json is not an object")
      } else {
        try {
          const sourceEntry = commitFiles.get(releaseManifest.version_source.file)
          if (sourceEntry === undefined) {
            problems.push(`the commit's ${releaseManifest.version_source.file} is missing`)
          } else {
            const sourceText = sourceEntry.bytes.toString("utf8")
            let sourceValue
            if (releaseManifest.version_source.file.endsWith(".json")) sourceValue = JSON.parse(sourceText)
            else sourceValue = sourceText.trim()
            let field = sourceValue
            for (const part of releaseManifest.version_source.field.split(".")) {
              if (field === null || typeof field !== "object" || !Object.hasOwn(field, part)) {
                field = undefined
                break
              }
              field = field[part]
            }
            if (field !== releaseManifest.version) problems.push(`the commit's ${releaseManifest.version_source.file} field ${releaseManifest.version_source.field} is ${JSON.stringify(field)}, not release.json version ${JSON.stringify(releaseManifest.version)}`)
          }
        } catch (error) {
          problems.push(`the commit's ${releaseManifest.version_source.file} is unreadable: ${commandFailure(error)}`)
        }
        if (tarballPackage.version !== releaseManifest.version) problems.push(`the tarball package version ${JSON.stringify(tarballPackage.version)} differs from release.json version ${JSON.stringify(releaseManifest.version)}`)
        if (typeof tarballPackage.name !== "string" || tarballPackage.name.length === 0) problems.push("the tarball package.json has no package name")
        const commitLockEntry = commitFiles.get("package-lock.json")
        if (commitLockEntry === undefined) {
          problems.push("the reviewed commit has no package-lock.json for trusted dependency pins")
        } else {
          try {
            const commitLock = JSON.parse(commitLockEntry.bytes.toString("utf8"))
            if (commitLock === null || typeof commitLock !== "object" || Array.isArray(commitLock) || commitLock.packages === null || typeof commitLock.packages !== "object" || Array.isArray(commitLock.packages)) {
              problems.push("the reviewed commit's package-lock.json has no packages map")
            } else if (commitLock.name !== tarballPackage.name || commitLock.version !== tarballPackage.version) {
              problems.push("the reviewed commit's package-lock.json name or version does not match package.json")
            }
          } catch (error) {
            problems.push(`the reviewed commit's package-lock.json is not readable JSON: ${commandFailure(error)}`)
          }
        }
        const tarballBytes = readFileSync(tarballPath)
        const tarFiles = readTarGzEntries(tarballBytes, problems)
        if (tarFiles !== undefined) {
          const packedManifest = tarFiles.get("package.json")
          if (packedManifest === undefined) {
            problems.push("the tarball has no package/package.json")
          } else {
            if (!packedManifest.equals(packageEntry.bytes)) {
              problems.push("the tarball package.json bytes differ from the reviewed commit's package.json")
            }
            try {
              const packedPackage = JSON.parse(packedManifest.toString("utf8"))
              if (packedPackage === null || typeof packedPackage !== "object" || Array.isArray(packedPackage)) {
                problems.push("the tarball package.json is not an object")
              } else {
                checkRuntimePackageRules(packedPackage, problems)
              }
            } catch (error) {
              problems.push(`the tarball package.json is not readable JSON: ${commandFailure(error)}`)
            }
          }
          const expectedFiles = expectedPackedFiles(commitFiles, tarballPackage, problems)
          if (expectedFiles !== undefined) {
            const packedNames = [...tarFiles.keys()].sort()
            const expectedNames = [...expectedFiles].sort()
            for (const name of expectedNames) {
              const packed = tarFiles.get(name)
              if (packed === undefined) {
                problems.push(`the tarball is missing ${name} from the reviewed commit`)
                continue
              }
              const committed = commitFiles.get(name)
              if (committed === undefined || !packed.equals(committed.bytes)) {
                problems.push(`the tarball's ${name} bytes differ from the reviewed commit`)
              }
            }
            for (const name of packedNames) {
              if (!expectedFiles.has(name)) problems.push(`the tarball contains unexpected packed file ${name} not in the reviewed commit`)
            }
          }
        }
        checkRuntimePackageRules(tarballPackage, problems)
        if (typeof tarballPackage.name === "string" && tarballPackage.name.length > 0 && typeof tarballPackage.version === "string" && tarballPackage.version.length > 0) {
          try {
            const distFiles = new Map(
              [...commitFiles.entries()].filter(([path]) => path.startsWith("dist/") && path.endsWith(".js")).map(([path, entry]) => [path, entry.bytes]),
            )
            const expectedStandalone = assembleStandaloneModule({ packageName: tarballPackage.name, version: tarballPackage.version, files: distFiles })
            const sealedStandalone = readFileSync(standalonePath)
            if (!sealedStandalone.equals(Buffer.from(expectedStandalone, "utf8"))) {
              problems.push("the staged standalone conformance module bytes are not the deterministic assembly of the reviewed commit's dist conformance modules")
            }
          } catch (error) {
            problems.push(`the reviewed commit's dist conformance modules cannot be deterministically assembled: ${commandFailure(error)}`)
          }
          try {
            const schemaBundleText = readFileSync(schemaPath, "utf8")
            const schemaBundle = JSON.parse(schemaBundleText)
            if (schemaBundle === null || typeof schemaBundle !== "object" || Array.isArray(schemaBundle)) {
              problems.push("the staged schema bundle is not a JSON object")
            } else {
              const keys = Object.keys(schemaBundle).sort()
              if (!isDeepStrictEqual(keys, ["manifestVersion", "package", "schemas", "version"])) {
                problems.push(`the staged schema bundle has unexpected top-level keys ${JSON.stringify(keys)}`)
              }
              if (schemaBundle.package !== tarballPackage.name) problems.push(`the schema bundle package is ${JSON.stringify(schemaBundle.package)}, not ${JSON.stringify(tarballPackage.name)}`)
              if (schemaBundle.version !== tarballPackage.version) problems.push(`the schema bundle version is ${JSON.stringify(schemaBundle.version)}, not ${JSON.stringify(tarballPackage.version)}`)
              const commitSchemaPaths = [...commitFiles.keys()].filter((path) => path.startsWith("dist/schemas/")).sort()
              const commitSchemas = {}
              for (const path of commitSchemaPaths) {
                const relative = path.slice("dist/schemas/".length)
                if (relative.includes("/") || !relative.endsWith(".json") || relative === ".json") {
                  problems.push(`the reviewed commit has an unexpected schema path ${path}`)
                  continue
                }
                try {
                  commitSchemas[relative.slice(0, -".json".length)] = JSON.parse(commitFiles.get(path).bytes.toString("utf8"))
                } catch (error) {
                  problems.push(`the reviewed commit's schema ${path} is not readable JSON: ${commandFailure(error)}`)
                }
              }
              const bundleSchemas = schemaBundle.schemas !== null && typeof schemaBundle.schemas === "object" && !Array.isArray(schemaBundle.schemas) ? schemaBundle.schemas : {}
              if (!isDeepStrictEqual(bundleSchemas, commitSchemas)) {
                problems.push("the staged schema bundle schemas differ from the reviewed commit's dist schemas")
              }
              if (commitVersion !== undefined && schemaBundle.manifestVersion !== commitVersion) {
                problems.push(`the staged schema bundle manifestVersion is ${JSON.stringify(schemaBundle.manifestVersion)}, not the reviewed commit's CONTRACT_VERSION ${commitVersion}`)
              }
              if (commitVersion !== undefined) {
                const expectedSchemaText = `${JSON.stringify({ package: tarballPackage.name, version: tarballPackage.version, manifestVersion: commitVersion, schemas: commitSchemas }, null, 2)}\n`
                if (schemaBundleText !== expectedSchemaText) {
                  problems.push("the staged schema bundle bytes are not canonical for the reviewed commit's dist schemas and CONTRACT_VERSION")
                }
              }
            }
          } catch (error) {
            problems.push(`the staged schema bundle is not readable JSON: ${commandFailure(error)}`)
          }
        }
      }
    }
  }
}
if (problems.length > 0) output([...new Set(problems)], {})
try {
  const installDir = join(temp, "install")
  const cacheDir = join(temp, "npm-cache")
  const userNpmrc = join(temp, "empty-user.npmrc")
  const globalNpmrc = join(temp, "empty-global.npmrc")
  mkdirSync(installDir, { mode: 0o700 })
  mkdirSync(cacheDir, { mode: 0o700 })
  writeFileSync(userNpmrc, "", { flag: "wx", mode: 0o600 })
  writeFileSync(globalNpmrc, "", { flag: "wx", mode: 0o600 })
  const npmEnvironment = cleanExecutionEnvironment(temp, {
    npm_config_offline: "true",
    npm_config_registry: "http://127.0.0.1:9",
    npm_config_ignore_scripts: "true",
    npm_config_audit: "false",
    npm_config_fund: "false",
    npm_config_update_notifier: "false",
    npm_config_global: "false",
    npm_config_prefix: installDir,
    npm_config_cache: cacheDir,
    npm_config_userconfig: userNpmrc,
    npm_config_globalconfig: globalNpmrc,
  })
  try {
    execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", "--cache", cacheDir, "--prefix", installDir, tarballPath], {
      cwd: installDir,
      stdio: "pipe",
      env: npmEnvironment,
    })
  } catch (error) {
    const detail = error && typeof error === "object" && "stderr" in error ? String(error.stderr).trim() : error instanceof Error ? error.message : String(error)
    output([`cold npm install of ${tarball.name} failed offline: ${detail}`], {})
  }

  const installedDir = join(installDir, "node_modules", ...tarballPackage.name.split("/"))
  const installedPackageFile = join(installedDir, "package.json")
  if (!existsSync(installedPackageFile)) output([`the cold install did not create ${installedDir}`], {})
  const installedPackage = JSON.parse(readFileSync(installedPackageFile, "utf8"))
  if (installedPackage.name !== tarballPackage.name || installedPackage.version !== tarballPackage.version) {
    problems.push(`the installed package is ${installedPackage.name}@${installedPackage.version}, not ${tarballPackage.name}@${tarballPackage.version}`)
  }
  for (const key of ["dependencies", "optionalDependencies", "peerDependencies", "bundledDependencies", "bundleDependencies", "peerDependenciesMeta"]) {
    if (Object.hasOwn(installedPackage, key)) problems.push(`the installed package declares ${key}, and the contract release must install with no runtime dependencies`)
  }

  const runnerPath = join(installDir, "check-installed.mjs")
  writeFileSync(
    runnerPath,
    `import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs"
import { isAbsolute, join, relative, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { registerHooks } from "node:module"

const packageName = ${JSON.stringify(installedPackage.name)}
const packageFile = ${JSON.stringify(installedPackageFile)}
const installedDir = ${JSON.stringify(installedDir)}
const standalonePath = ${JSON.stringify(standalonePath)}
const schemaPath = ${JSON.stringify(schemaPath)}
const expectedManifestVersion = ${JSON.stringify(commitVersion)}
const privateRoot = ${JSON.stringify(realpathSync(temp))}
const standaloneRealPath = realpathSync(standalonePath)
function canonicalFilePath(value) {
  if (typeof value !== "string") return undefined
  let url
  try {
    url = new URL(value)
  } catch {
    return undefined
  }
  if (url.protocol !== "file:") return undefined
  url.search = ""
  url.hash = ""
  try {
    return realpathSync(fileURLToPath(url))
  } catch {
    return undefined
  }
}
function pathInsidePrivate(value) {
  const rel = relative(privateRoot, value)
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel))
}
if (typeof registerHooks !== "function") throw new Error("module isolation requires node:module registerHooks")
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("node:")) return nextResolve(specifier, context)
    const resolved = nextResolve(specifier, context)
    if (typeof resolved.url !== "string" || !resolved.url.startsWith("file:")) {
      throw new Error("module resolution escaped private root for " + JSON.stringify(specifier))
    }
    const candidate = canonicalFilePath(resolved.url)
    if (candidate === undefined || !pathInsidePrivate(candidate)) {
      throw new Error("module resolution escaped private root for " + JSON.stringify(specifier))
    }
    const parentPath = canonicalFilePath(context.parentURL)
    if (parentPath === standaloneRealPath && candidate !== standaloneRealPath) {
      throw new Error("standalone module resolution is restricted to Node builtins and itself; refused " + JSON.stringify(specifier))
    }
    return resolved
  },
})
const pkg = JSON.parse(readFileSync(packageFile, "utf8"))
const problems = []
const loaded = {}
const exportedFunctions = {}
const missingTypes = []
function filesUnder(directory) {
  const found = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) found.push(...filesUnder(path))
    else if (entry.isFile()) found.push(path)
  }
  return found.sort()
}
for (const [key, target] of Object.entries(pkg.exports ?? {})) {
  if (key === "./package.json") continue
  if (key.includes("*")) continue
  const specifier = key === "." ? packageName : packageName + key.slice(1)
  const module = await import(specifier)
  loaded[key] = Object.keys(module).sort()
  exportedFunctions[key] = Object.fromEntries(Object.entries(module).filter(([, value]) => typeof value === "function").map(([name]) => [name, true]))
  if (typeof target === "object" && target !== null) {
    for (const field of ["types", "default"]) {
      if (typeof target[field] === "string" && !existsSync(join(installedDir, target[field]))) missingTypes.push(key + " " + field + " " + target[field])
    }
  }
}
const wildcard = {}
for (const [key, target] of Object.entries(pkg.exports ?? {})) {
  if (!key.includes("*")) continue
  const targetText = typeof target === "string" ? target : target?.default
  if (typeof targetText !== "string") { problems.push("wildcard export " + key + " has no target"); continue }
  const prefix = targetText.slice(0, targetText.indexOf("*")).replace(/^\\.\\//, "")
  const suffix = targetText.slice(targetText.indexOf("*") + 1)
  const root = join(installedDir, prefix)
  const matched = existsSync(root)
    ? filesUnder(root).filter((file) => file.endsWith(suffix)).map((file) => relative(installedDir, file).split("\\\\").join("/"))
    : []
  if (matched.length === 0) problems.push("wildcard export " + key + " matched no file")
  for (const file of matched) {
    if (file.endsWith(".json")) JSON.parse(readFileSync(join(installedDir, file), "utf8"))
  }
  wildcard[key] = matched.length
}
const standalone = await import(pathToFileURL(standalonePath).href)
const standaloneKeys = Object.keys(standalone).sort()
const standaloneFunctions = Object.fromEntries(Object.entries(standalone).filter(([, value]) => typeof value === "function").map(([name]) => [name, true]))
const schemasModule = await import(packageName + "/schemas")
const schemaBundleText = readFileSync(schemaPath, "utf8")
let bundle = {}
try {
  bundle = JSON.parse(schemaBundleText)
} catch (error) {
  problems.push("the staged schema bundle is not readable JSON: " + String(error))
}
const runtimeSchemas = Array.isArray(schemasModule.SCHEMAS) ? schemasModule.SCHEMAS : []
if (!Array.isArray(schemasModule.SCHEMAS)) problems.push("the packed ./schemas module does not export a SCHEMAS array")
const schemaRecords = []
for (const schema of runtimeSchemas) {
  if (schema === null || typeof schema !== "object" || typeof schema.name !== "string" || schema.name === "" || typeof schema.jsonSchema !== "function") {
    problems.push("the packed ./schemas module has an invalid schema entry")
    continue
  }
  try {
    schemaRecords.push({ name: schema.name, json: schema.jsonSchema() })
  } catch (error) {
    problems.push("schema " + schema.name + " jsonSchema failed: " + String(error))
  }
}
const schemaNames = schemaRecords.map((record) => record.name).sort()
if (new Set(schemaNames).size !== schemaNames.length) problems.push("the packed ./schemas module exports duplicate schema names")
const runtimeByName = new Map(schemaRecords.map((record) => [record.name, record.json]))
const schemaTarget = typeof pkg.exports?.["./schemas/*.json"] === "string" ? pkg.exports["./schemas/*.json"] : pkg.exports?.["./schemas/*.json"]?.default
let packedSchemaDirectory
let packedSuffix = ""
if (typeof schemaTarget !== "string") {
  problems.push("the installed package has no ./schemas/*.json export")
} else {
  const star = schemaTarget.indexOf("*")
  const prefixText = star < 0 ? "" : schemaTarget.slice(0, star).replace(/^\\.\\//, "")
  packedSuffix = star < 0 ? "" : schemaTarget.slice(star + 1)
  if (star < 0 || !prefixText.endsWith("/") || packedSuffix !== ".json") problems.push("the installed package ./schemas/*.json export has an unexpected target")
  else packedSchemaDirectory = join(installedDir, prefixText)
}
const packedSchemaNames = []
const packedSchemaFiles = new Map()
if (packedSchemaDirectory !== undefined) {
  const schemaDirectory = packedSchemaDirectory
  if (!existsSync(schemaDirectory)) problems.push("the installed package has no packed schema directory")
  else {
    for (const file of filesUnder(schemaDirectory)) {
      const rel = relative(schemaDirectory, file).split("\\\\").join("/")
      if (!rel.endsWith(".json") || rel === ".json") {
        problems.push("the installed package has an unexpected file under its packed schema directory: " + rel)
        continue
      }
      const name = rel.slice(0, -".json".length)
      packedSchemaNames.push(name)
      packedSchemaFiles.set(name, { file, rel })
    }
    packedSchemaNames.sort()
  }
}
const bundleSchemas = bundle !== null && typeof bundle === "object" && !Array.isArray(bundle) && bundle.schemas !== null && typeof bundle.schemas === "object" && !Array.isArray(bundle.schemas) ? bundle.schemas : {}
const bundleNames = Object.keys(bundleSchemas).sort()
if (!isDeepStrictEqual(schemaNames, bundleNames)) problems.push("schema bundle names differ from runtime SCHEMAS: " + JSON.stringify({ schemaNames, bundleNames }))
if (!isDeepStrictEqual(schemaNames, packedSchemaNames)) problems.push("packed schema files differ from runtime SCHEMAS: " + JSON.stringify({ schemaNames, packedSchemaNames }))
for (const record of schemaRecords) {
  const declared = bundleSchemas[record.name]
  if (!isDeepStrictEqual(record.json, declared)) problems.push("schema bundle content differs for " + record.name)
  const packed = packedSchemaFiles.get(record.name)
  if (packed === undefined) continue
  let packedText
  let packedJson
  try {
    packedText = readFileSync(packed.file, "utf8")
    packedJson = JSON.parse(packedText)
  } catch (error) {
    problems.push("packed schema " + packed.rel + " is not readable JSON: " + String(error))
    continue
  }
  if (!isDeepStrictEqual(record.json, packedJson)) problems.push("packed schema content differs from runtime SCHEMAS for " + record.name)
  if (packedText !== JSON.stringify(record.json, null, 2) + "\\n") problems.push("packed schema bytes are not the canonical runtime schema for " + record.name)
}
const root = await import(packageName)
if (root.CONTRACT_VERSION !== expectedManifestVersion) problems.push("installed package CONTRACT_VERSION " + JSON.stringify(root.CONTRACT_VERSION) + " differs from the reviewed commit expected " + JSON.stringify(expectedManifestVersion))
if (bundle.manifestVersion !== expectedManifestVersion) problems.push("schema bundle manifestVersion " + JSON.stringify(bundle.manifestVersion) + " differs from the reviewed commit expected " + JSON.stringify(expectedManifestVersion))
const expectedBundle = { package: packageName, version: pkg.version, manifestVersion: expectedManifestVersion, schemas: Object.fromEntries(schemaNames.map((name) => [name, runtimeByName.get(name)])) }
if (schemaBundleText !== JSON.stringify(expectedBundle, null, 2) + "\\n") problems.push("schema bundle bytes are not the canonical runtime schema set")
console.log(JSON.stringify({
  problems,
  loaded,
  exportedFunctions,
  missingTypes,
  wildcard,
  standaloneKeys,
  standaloneFunctions,
  bundlePackage: bundle.package,
  bundleVersion: bundle.version,
  bundleManifestVersion: bundle.manifestVersion,
  contractVersion: root.CONTRACT_VERSION,
  supportedVersions: root.SUPPORTED_CONTRACT_VERSIONS,
  schemaNames,
  schemaCount: schemaNames.length,
}))
`,
  )
  let checked
  try {
    checked = JSON.parse(execFileSync(process.execPath, [runnerPath], { cwd: installDir, encoding: "utf8", env: cleanExecutionEnvironment(temp), stdio: ["ignore", "pipe", "pipe"] }))
  } catch (error) {
    output([`cold-installed package check failed: ${commandFailure(error)}`], {})
  }
  problems.push(...checked.problems)
  for (const missing of checked.missingTypes) problems.push(`installed package is missing declared file ${missing}`)
  if (Object.keys(checked.loaded).length === 0) problems.push("the installed package exposes no module exports")
  const conformanceKeys = checked.loaded["./conformance"] ?? []
  const expectedConformanceExports = ["isTrustedSyntheticFixture", "renderGeneratedDocs", "runConformance", "syntheticProviderFixture", "t0", "t1"]
  if (!isDeepStrictEqual(checked.standaloneKeys, expectedConformanceExports)) {
    problems.push(`the standalone conformance module exports ${JSON.stringify(checked.standaloneKeys)}, not the exact conformance exports ${JSON.stringify(expectedConformanceExports)}`)
  }
  if (!isDeepStrictEqual(conformanceKeys, expectedConformanceExports)) {
    problems.push(`the packed ./conformance module exports ${JSON.stringify(conformanceKeys)}, not the exact conformance exports ${JSON.stringify(expectedConformanceExports)}`)
  }
  if (JSON.stringify(conformanceKeys) !== JSON.stringify(checked.standaloneKeys)) {
    problems.push(`the standalone conformance module exports ${JSON.stringify(checked.standaloneKeys)}, and the packed ./conformance exports ${JSON.stringify(conformanceKeys)}`)
  }
  for (const name of expectedConformanceExports) {
    if (checked.standaloneFunctions[name] !== true) problems.push(`the standalone conformance module does not export function ${name}`)
    if (checked.exportedFunctions["./conformance"]?.[name] !== true) problems.push(`the packed ./conformance module does not export function ${name}`)
  }
  if (checked.bundlePackage !== installedPackage.name) problems.push(`the schema bundle package is ${JSON.stringify(checked.bundlePackage)}, not ${installedPackage.name}`)
  if (checked.bundleVersion !== installedPackage.version) problems.push(`the schema bundle version is ${JSON.stringify(checked.bundleVersion)}, not ${installedPackage.version}`)
  if (checked.bundleManifestVersion !== checked.contractVersion) problems.push(`the schema bundle manifestVersion is ${JSON.stringify(checked.bundleManifestVersion)}, not CONTRACT_VERSION ${JSON.stringify(checked.contractVersion)}`)
  if (!Array.isArray(checked.supportedVersions) || !checked.supportedVersions.includes(checked.contractVersion)) problems.push("the installed package does not list its own CONTRACT_VERSION in SUPPORTED_CONTRACT_VERSIONS")
  const installedBytes = readFileSync(installedPackageFile)
  const summary = {
    repository: lock.repository,
    tag: lock.tag,
    commit: lock.commit,
    version: installedPackage.version,
    tarball: { name: tarball.name, bytes: tarball.bytes, sha256: tarball.sha256 },
    installedPackageJson: { bytes: installedBytes.length, sha256: release.sha256Hex(installedBytes) },
    exports: Object.keys(checked.loaded).sort(),
    standaloneExports: checked.standaloneKeys,
    wildcardExports: checked.wildcard,
    schemas: checked.schemaCount,
    schemaManifestVersion: checked.bundleManifestVersion,
    commitChecked: repoOption !== undefined,
    offline: true,
    sidecars: {
      releaseJsonSha256: lock.release_manifest_sha256,
      bundleDigest: bundle !== undefined ? bundle.bundle_digest : null,
      receiptVerifier: receipt !== undefined ? receipt.verifier : null,
      receiptVerifiedAt: receipt !== undefined ? receipt.verified_at : null,
    },
    provenance: {
      profile: releaseManifest.profile,
      workflow: releaseManifest.workflow,
      version_source: releaseManifest.version_source,
      build: releaseManifest.build,
      checks: releaseManifest.checks,
      signing: releaseManifest.signing,
    },
  }
  if (problems.length > 0) output([...new Set(problems)], {})
  output([], summary)
} finally {
  rmSync(temp, { recursive: true, force: true })
}
