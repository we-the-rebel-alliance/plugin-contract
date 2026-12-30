// Verifies v2 compatibility rows against canonical staged or published sidecars.
//
//   node scripts/supported-v2-check.mjs --matrix <matrix> --api <api> --receipts <receipts> \
//     --receipt-authority <program> --receipt-authority-id <identity>
//   node scripts/supported-v2-check.mjs --matrix <matrix> --candidate <staged-dependency(s) JSON> --assets <dir>
//
// Published mode requires canonical release.v1 bytes, SHA256SUMS, full asset digests, a presented verified,
// unretracted publication-receipt.v1 and an independently bound current receipt from the caller-controlled authority
// program for every supported row. The presented receipts file is validated as a canonical document set and checked
// against the fetched Release, but it cannot establish current state on its own: the authority program is run out of
// process with a clean environment at each decision, and missing, mismatched, stale, duplicate, contradictory,
// retracted, quarantined or withdrawn current receipts fail closed. It never uses Latest or ambient tokens. Candidate
// mode validates staged rows from canonical staged-dependency.v1 locks and raw sidecars without claiming support.
// This gate is not wired into CI while the beta matrix and authoritative receipts are still to be joined; the legacy
// v1 job keeps its historical checker.
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const kit = await import(pathToFileURL(join(root, "dist", "kit.js")).href)
const manifestModule = await import(pathToFileURL(join(root, "dist", "manifest.js")).href)
const release = await import(pathToFileURL(join(root, "dist", "release.js")).href)
const { KitError } = kit
const { checkManifest } = manifestModule

const OWNER = "we-the-rebel-alliance"
const STATUSES = ["planned", "in progress", "supported", "failing"]
const USAGE = "run node scripts/supported-v2-check.mjs with --matrix, --api, --private, --receipts, --receipt-authority, --receipt-authority-id, --as-of, or --candidate and --assets"
const OPTIONS = ["matrix", "api", "private", "receipts", "candidate", "assets", "as-of", "receipt-authority", "receipt-authority-id"]
// Authority messages frame canonical publication-receipt.v1 documents from the shared release contract; withdrawal
// stays outside the receipt schema instead of extending its canonical state type.
const QUERY_SCHEMA = "supported-v2-receipt-query.v1"
const RESPONSE_SCHEMA = "supported-v2-receipt-lookup.v1"
const SEPARATOR_CELL = /^:?-{3,}:?$/
const REPOSITORY_COMPONENT = /^[a-z0-9._-]+$/
const ASSET_REDIRECT_HOSTS = new Set(["release-assets.githubusercontent.com", "objects.githubusercontent.com"])
const ASSET_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const ASSET_REDIRECT_LIMIT = 3
const MAX_ASSET_BYTES = 64 * 1024 * 1024
const FETCH_TIMEOUT_MS = 60_000

function options(argv) {
  const parsed = {
    matrix: join(root, "SUPPORTED.md"),
    api: "https://api.github.com",
    private: join(root, ".github", "supported-private.json"),
    receipts: join(root, ".github", "release-receipts.json"),
    "as-of": new Date().toISOString().slice(0, 10),
  }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    const pair = new RegExp(`^--(${OPTIONS.join("|")})=(.*)$`).exec(arg)
    if (pair !== null) {
      parsed[pair[1]] = pair[2]
      continue
    }
    const match = new RegExp(`^--(${OPTIONS.join("|")})$`).exec(arg)
    if (match === null) throw new KitError("SUPPORTED.usage", `"${arg}" is not an option`, USAGE)
    const value = argv[++index]
    if (value === undefined || value.startsWith("--")) throw new KitError("SUPPORTED.usage", `--${match[1]} needs a value`, USAGE)
    parsed[match[1]] = value
  }
  return parsed
}

const parsed = options(process.argv.slice(2))
const candidateMode = parsed.candidate !== undefined
if (candidateMode !== (parsed.assets !== undefined)) {
  throw new KitError("SUPPORTED.usage", "candidate mode needs both --candidate <lock.json> and --assets <staged directory>", USAGE)
}
const authorityProgram = parsed["receipt-authority"]
const authorityId = parsed["receipt-authority-id"]
if ((authorityProgram === undefined) !== (authorityId === undefined)) {
  throw new KitError("SUPPORTED.usage", "--receipt-authority and --receipt-authority-id must be given together", USAGE)
}
if (authorityProgram !== undefined && (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(authorityProgram) || authorityProgram.startsWith("file:"))) {
  throw new KitError("SUPPORTED.usage", `--receipt-authority ${JSON.stringify(authorityProgram)} is not a local trusted program path`, USAGE)
}
if (authorityId !== undefined && authorityId.trim() === "") {
  throw new KitError("SUPPORTED.usage", "--receipt-authority-id needs a non-empty trusted identity", USAGE)
}
let apiBase
try {
  apiBase = new URL(parsed.api)
} catch {
  throw new KitError("SUPPORTED.usage", "--api is not a valid URL", USAGE)
}
const defaultGitHubApi =
  apiBase.protocol === "https:" &&
  apiBase.hostname === "api.github.com" &&
  apiBase.port === "" &&
  apiBase.username === "" &&
  apiBase.password === "" &&
  apiBase.pathname === "/" &&
  apiBase.search === "" &&
  apiBase.hash === ""

function privateRows(file) {
  const path = resolve(file)
  if (!existsSync(path)) return {}
  let value
  try {
    value = JSON.parse(readFileSync(path, "utf8"))
  } catch (error) {
    throw new KitError("SUPPORTED.private", `${file} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`, "Fix the private list, then run the check again")
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new KitError("SUPPORTED.private", `${file} is not a JSON object of repository to reason`, "Fix the private list, then run the check again")
  }
  for (const [repository, reason] of Object.entries(value)) {
    if (typeof reason !== "string" || reason.trim() === "") {
      throw new KitError("SUPPORTED.private", `${file} gives ${JSON.stringify(repository)} no reason`, "Give every private repository a reason, then run the check again")
    }
  }
  return value
}

function pluginRows(text) {
  const rows = []
  const problems = []
  const fail = (message, fix = "Make every table row exact, complete and unambiguous, then run the check again") => {
    problems.push(new KitError("SUPPORTED.matrix", message, fix).message)
  }
  const splitCells = (line, lineNumber) => {
    const trimmed = line.trim()
    if (!trimmed.startsWith("|")) {
      fail(`line ${lineNumber} is not a pipe table row`)
      return undefined
    }
    if (!trimmed.endsWith("|")) {
      fail(`line ${lineNumber} is a malformed table row: it is missing its trailing pipe`)
      return undefined
    }
    return trimmed.slice(1, -1).split("|").map((cell) => cell.trim())
  }
  const tables = []
  let current = []
  for (const [index, line] of text.split("\n").entries()) {
    const lineNumber = index + 1
    const trimmed = line.trim()
    if (trimmed === "") {
      if (current.length > 0) tables.push(current)
      current = []
      continue
    }
    if (trimmed.startsWith("|")) {
      const cells = splitCells(line, lineNumber)
      current.push({ lineNumber, cells: cells ?? [] })
      continue
    }
    if (trimmed.includes("|")) {
      const suffix = trimmed.endsWith("|") ? "leading pipe" : "leading and trailing pipes"
      fail(`line ${lineNumber} is a malformed table row: it is missing its ${suffix}`)
      if (current.length > 0) tables.push(current)
      current = []
      continue
    }
    if (current.length > 0) tables.push(current)
    current = []
  }
  if (current.length > 0) tables.push(current)

  const pluginHeaderNames = new Set(kit.SUPPORTED_HEADERS)
  const pluginSpecificNames = new Set(kit.SUPPORTED_HEADERS.filter((name) => name !== "Plugin" && name !== "Repository"))
  for (const table of tables) {
    if (table.some((entry) => entry.cells.length === 0)) continue
    const first = table[0]
    const header = first.cells
    if (table.length < 2) {
      fail(`line ${first.lineNumber} starts a table with no header separator row`)
      continue
    }
    const exactPluginHeader = header.length === kit.SUPPORTED_HEADERS.length && header.every((cell, index) => cell === kit.SUPPORTED_HEADERS[index])
    const pluginLike = header.filter((cell) => pluginHeaderNames.has(cell)).length >= 2 || header.some((cell) => pluginSpecificNames.has(cell))
    if (!exactPluginHeader && (header.length === kit.SUPPORTED_HEADERS.length || pluginLike)) {
      fail(`line ${first.lineNumber} has an ambiguous table header ${JSON.stringify(header)}: plugin tables must use the exact ten-cell header ${JSON.stringify(kit.SUPPORTED_HEADERS)}`)
      continue
    }
    const separator = table[1]
    const separatorValid = separator.cells.length === header.length && separator.cells.every((cell) => SEPARATOR_CELL.test(cell))
    if (!separatorValid) {
      fail(`line ${separator.lineNumber} is not a valid separator row for the table header at line ${first.lineNumber}`)
      continue
    }
    if (exactPluginHeader) {
      for (const entry of table.slice(2)) {
        const { lineNumber, cells } = entry
        if (cells.length !== kit.SUPPORTED_HEADERS.length) {
          fail(`line ${lineNumber} is a malformed plugin row: it has ${cells.length} cells, not exactly ${kit.SUPPORTED_HEADERS.length}`)
          continue
        }
        if (cells.every((cell) => SEPARATOR_CELL.test(cell))) {
          fail(`line ${lineNumber} is an unexpected separator row inside the plugin table`)
          continue
        }
        if ((cells[0] === "Plugin" && cells[1] === "Repository") || cells.every((cell, index) => cell === header[index])) {
          fail(`line ${lineNumber} repeats or shadows the plugin table header`)
          continue
        }
        if (cells[0] === "") {
          fail(`line ${lineNumber} omits the required Plugin identity`)
          continue
        }
        if (cells[1] === "") {
          fail(`line ${lineNumber} omits the required Repository identity`)
          continue
        }
        if (cells[2] === "") {
          fail(`line ${lineNumber} omits the required Tag identity`)
          continue
        }
        rows.push(cells)
      }
    } else {
      for (const entry of table.slice(2)) {
        if (entry.cells.length !== header.length) {
          fail(`line ${entry.lineNumber} is a malformed table row: it has ${entry.cells.length} cells, not ${header.length}`)
        } else if (entry.cells.every((cell) => SEPARATOR_CELL.test(cell))) {
          fail(`line ${entry.lineNumber} is an unexpected separator row inside a table`)
        }
      }
    }
  }
  return { rows, problems }
}

function headers(accept) {
  return {
    Accept: accept,
    "Cache-Control": "no-cache",
    "User-Agent": "plugin-contract-v2-supported-check",
  }
}

function apiUrl(url, what) {
  const target = new URL(url, apiBase)
  if (target.origin !== apiBase.origin) {
    throw new KitError("SUPPORTED.fetch", `${what} answered with a URL outside the configured API origin`, "Use only the configured Release API origin, then run the check again")
  }
  return target
}

function canonicalAssetUrl(repository, id) {
  return `${apiBase.origin}/repos/${OWNER}/${repository}/releases/assets/${id}`
}

function assetRedirectTarget(location, what) {
  const refuse = () =>
    new KitError(
      "SUPPORTED.fetch",
      `${what} answered with a redirect outside the allowed signed asset hosts`,
      "Use the canonical GitHub Release asset endpoint and its signed asset redirects only, then run the check again",
    )
  if (typeof location !== "string" || location === "") throw refuse()
  if (location.includes("#") || /[\s\u0000-\u001f\u007f\\]/.test(location)) throw refuse()
  const match = /^https:\/\/(release-assets\.githubusercontent\.com|objects\.githubusercontent\.com)\//.exec(location)
  if (match === null) throw refuse()
  let target
  try {
    target = new URL(location)
  } catch {
    throw refuse()
  }
  if (
    target.protocol !== "https:" ||
    target.hostname !== match[1] ||
    target.port !== "" ||
    target.username !== "" ||
    target.password !== "" ||
    target.hash !== "" ||
    !ASSET_REDIRECT_HOSTS.has(target.hostname)
  ) {
    throw refuse()
  }
  return target
}

async function discardBody(response) {
  if (response.body === null) return
  try {
    await response.body.cancel()
  } catch {
    // The response is already unusable; cancellation failure does not change the refusal.
  }
}

async function fetchSameOrigin(url, what, accept, fix) {
  const target = apiUrl(url, what)
  let response
  try {
    response = await fetch(target, { headers: headers(accept), redirect: "manual", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  } catch {
    throw new KitError("SUPPORTED.fetch", `${what} could not be fetched`, fix)
  }
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    await discardBody(response)
    throw new KitError("SUPPORTED.fetch", `${what} answered with a redirect; redirects are refused before any follow-up request`, "Use only the configured API origin with no redirects, then run the check again")
  }
  if (!response.ok) {
    await discardBody(response)
    throw new KitError("SUPPORTED.fetch", `${what} answered ${response.status}`, fix)
  }
  return response
}

async function getJson(url, what) {
  const response = await fetchSameOrigin(url, what, "application/vnd.github+json", "Check that the repository, tag and Release still exist, then run the check again")
  try {
    return await response.json()
  } catch {
    await discardBody(response)
    throw new KitError("SUPPORTED.fetch", `${what} answered unreadable JSON`, "Check that the repository, tag and Release still exist, then run the check again")
  }
}

async function getAssetBytes(url, what, expectedSize) {
  const fix = "Check that the Release asset still exists, then run the check again"
  const cap = Math.min(expectedSize, MAX_ASSET_BYTES)
  let current = apiUrl(url, what)
  let redirects = 0
  for (;;) {
    let response
    try {
      response = await fetch(current, { headers: headers("application/octet-stream"), redirect: "manual", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    } catch {
      throw new KitError("SUPPORTED.fetch", `${what} could not be downloaded`, fix)
    }
    if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
      if (!defaultGitHubApi) {
        await discardBody(response)
        throw new KitError("SUPPORTED.fetch", `${what} answered with a redirect; redirects are refused before any follow-up request`, "Use only the configured API origin with no redirects, then run the check again")
      }
      if (response.type === "opaqueredirect" || !ASSET_REDIRECT_STATUSES.has(response.status)) {
        await discardBody(response)
        throw new KitError("SUPPORTED.fetch", `${what} answered with an unsupported redirect status`, "Use the canonical GitHub Release asset endpoint and its signed asset redirects only, then run the check again")
      }
      if (redirects >= ASSET_REDIRECT_LIMIT) {
        await discardBody(response)
        throw new KitError("SUPPORTED.fetch", `${what} answered with more than ${ASSET_REDIRECT_LIMIT} redirects`, "Use the canonical GitHub Release asset endpoint and its signed asset redirects only, then run the check again")
      }
      let target
      try {
        target = assetRedirectTarget(response.headers.get("location"), what)
      } catch (error) {
        await discardBody(response)
        throw error
      }
      await discardBody(response)
      current = target
      redirects++
      continue
    }
    if (!response.ok) {
      await discardBody(response)
      throw new KitError("SUPPORTED.fetch", `${what} answered ${response.status}`, fix)
    }
    const declared = response.headers.get("content-length")
    if (declared !== null) {
      if (!/^(0|[1-9][0-9]*)$/.test(declared) || !Number.isSafeInteger(Number(declared)) || Number(declared) > cap) {
        await discardBody(response)
        throw new KitError("SUPPORTED.fetch", `${what} declared an oversized or invalid Content-Length`, fix)
      }
    }
    if (response.body === null) return Buffer.alloc(0)
    const reader = response.body.getReader()
    const chunks = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > cap || total > expectedSize) {
          throw new KitError("SUPPORTED.fetch", `${what} exceeded the permitted asset byte limit`, fix)
        }
        chunks.push(Buffer.from(value))
      }
    } catch (error) {
      await reader.cancel().catch(() => {})
      if (error instanceof KitError) throw error
      throw new KitError("SUPPORTED.fetch", `${what} could not be read`, fix)
    }
    return Buffer.concat(chunks, total)
  }
}

async function tagCommit(repository, tag) {
  const ref = await getJson(`/repos/${OWNER}/${encodeURIComponent(repository)}/git/ref/tags/${encodeURIComponent(tag)}`, `${repository}'s tag ${tag}`)
  if (ref?.ref !== `refs/tags/${tag}`) throw new KitError("SUPPORTED.tag", `${repository}'s tag ref is ${JSON.stringify(ref?.ref)}, not refs/tags/${tag}`, "Correct the annotated tag, then run the check again")
  const object = ref?.object
  if (object?.type !== "tag" || typeof object.sha !== "string" || !release.COMMIT_OID_PATTERN.test(object.sha)) {
    throw new KitError("SUPPORTED.tag", `${repository}'s tag ${tag} is ${JSON.stringify(object?.type)}, not an annotated tag object`, "Cut and push an annotated release tag, then run the check again")
  }
  const annotated = await getJson(`/repos/${OWNER}/${encodeURIComponent(repository)}/git/tags/${object.sha}`, `${repository}'s tag object ${object.sha}`)
  if (annotated?.tag !== tag) throw new KitError("SUPPORTED.tag", `${repository}'s tag object names ${JSON.stringify(annotated?.tag)}, not ${tag}`, "Correct the annotated release tag, then run the check again")
  const peeled = annotated?.object
  if (peeled?.type !== "commit" || typeof peeled.sha !== "string" || !release.COMMIT_OID_PATTERN.test(peeled.sha)) {
    throw new KitError("SUPPORTED.tag", `${repository}'s annotated tag ${tag} does not peel to a full commit OID`, "Correct the annotated release tag, then run the check again")
  }
  return { commit: peeled.sha, tagObject: object.sha }
}

async function packageAt(repository, commit, tag) {
  const answer = await getJson(`/repos/${OWNER}/${encodeURIComponent(repository)}/contents/package.json?ref=${encodeURIComponent(commit)}`, `${repository}'s package.json at ${commit} (${tag})`)
  if (typeof answer?.content !== "string") throw new KitError("SUPPORTED.fetch", `${repository}'s contents answer at ${commit} has no package.json content`, "Check that package.json is committed at the peeled tag commit, then run the check again")
  const encoding = answer.encoding === undefined ? "base64" : answer.encoding
  try {
    return JSON.parse(Buffer.from(answer.content.replace(/\s/g, ""), encoding).toString("utf8"))
  } catch (error) {
    throw new KitError("SUPPORTED.fetch", `${repository}'s package.json at ${commit} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`, "Fix package.json at the tag, then run the check again")
  }
}

function canonicalRepositorySlug(owner, name) {
  const ownerPattern = /^[a-z0-9](?:[a-z0-9]|-[a-z0-9])*$/
  const namePattern = /^[a-z0-9._-]+$/
  if (typeof owner !== "string" || typeof name !== "string") return undefined
  if (!ownerPattern.test(owner) || !namePattern.test(name) || /^\.+$/.test(name)) return undefined
  return `${owner}/${name}`
}

function repositorySlug(repository) {
  const raw = typeof repository === "string" ? repository : repository?.url
  if (typeof raw !== "string") return undefined
  const trimmed = raw.trim()
  if (trimmed === "" || /\s/.test(trimmed)) return undefined
  const stripSuffix = (value) => value.replace(/\/+$/, "").replace(/\.git$/i, "")
  let owner
  let name
  if (/^github:/i.test(trimmed)) {
    const value = stripSuffix(trimmed.slice("github:".length))
    const pieces = value.split("/")
    if (pieces.length !== 2) return undefined
    ;[owner, name] = pieces
  } else if (/^git@github\.com:/i.test(trimmed)) {
    const value = stripSuffix(trimmed.slice("git@github.com:".length))
    const pieces = value.split("/")
    if (pieces.length !== 2) return undefined
    ;[owner, name] = pieces
  } else {
    let parsed
    try {
      parsed = new URL(trimmed.replace(/^git\+/i, ""))
    } catch {
      return undefined
    }
    if (parsed.hostname !== "github.com" || parsed.port !== "") return undefined
    if (parsed.hash !== "" || parsed.search !== "") return undefined
    if (!["https:", "http:", "git:", "ssh:"].includes(parsed.protocol)) return undefined
    if (parsed.protocol === "ssh:") {
      if (parsed.username !== "git" || parsed.password !== "") return undefined
    } else if (parsed.username !== "" || parsed.password !== "") return undefined
    const value = stripSuffix(parsed.pathname.replace(/^\/+/, "").replace(/\/+$/, ""))
    const pieces = value.split("/")
    if (pieces.length !== 2) return undefined
    ;[owner, name] = pieces
  }
  return canonicalRepositorySlug(owner, name)
}

function loadJsonFile(file, code, label) {
  try {
    return JSON.parse(readFileSync(resolve(file), "utf8"))
  } catch (error) {
    throw new KitError(code, `${label} ${file} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`, "Pass a valid canonical sidecar")
  }
}

const isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value)

function canonicalJsonText(value) {
  const sort = (item) => {
    if (Array.isArray(item)) return item.map(sort)
    if (isPlainObject(item)) {
      const result = {}
      for (const key of Object.keys(item).sort()) result[key] = sort(item[key])
      return result
    }
    return item
  }
  return JSON.stringify(sort(value))
}

function closedFields(value, keys) {
  if (!isPlainObject(value)) return ["expected an object"]
  const problems = []
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) problems.push(`unknown field ${JSON.stringify(key)}`)
  }
  for (const key of keys) {
    if (!Object.hasOwn(value, key)) problems.push(`missing required field ${JSON.stringify(key)}`)
  }
  return problems
}

function readReceipts(file) {
  const path = resolve(file)
  if (!existsSync(path)) return { receipts: [], problems: [] }
  let value
  try {
    value = JSON.parse(readFileSync(path, "utf8"))
  } catch (error) {
    return { receipts: [], problems: [`SUPPORTED.receipt: ${file} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`] }
  }
  let list
  let shapeProblem
  if (Array.isArray(value)) list = value
  else if (isPlainObject(value) && value.schema === release.RECEIPT_SCHEMA) list = [value]
  else if (isPlainObject(value) && Object.keys(value).length === 1 && Array.isArray(value.receipts)) list = value.receipts
  else {
    list = []
    shapeProblem = `SUPPORTED.receipt: ${file} is not a canonical publication-receipt.v1 document or receipt list`
  }
  const problems = shapeProblem === undefined ? [] : [shapeProblem]
  for (const [index, receipt] of list.entries()) {
    const found = release.checkReceipt(receipt, { asOf: parsed["as-of"] })
    if (found.length > 0) problems.push(`SUPPORTED.receipt: presented receipt[${index}]: ${found.join("; ")}`)
  }
  return { receipts: list, problems }
}

function currentReceiptAuthority(plugin, repository, query, asOf) {
  const problems = []
  const fail = (message, fix = "Configure a trusted caller-controlled receipt authority program and identity, then run the check again") => {
    problems.push(new KitError("SUPPORTED.receipt", `${plugin}'s ${message}`, fix).message)
  }
  if (authorityProgram === undefined || authorityId === undefined) {
    fail("current publication receipt cannot be established: static presented receipts alone do not prove current verified unretracted state and no independently bound receipt authority is configured")
    return { receipt: undefined, problems }
  }
  const program = resolve(authorityProgram)
  if (!existsSync(program)) {
    fail(`receipt authority program ${authorityProgram} is missing`)
    return { receipt: undefined, problems }
  }
  const run = spawnSync(process.execPath, [program], {
    input: JSON.stringify(query),
    encoding: "utf8",
    cwd: root,
    env: {},
    timeout: 60_000,
    maxBuffer: 4 * 1024 * 1024,
    shell: false,
  })
  if (run.error !== undefined) {
    fail(`receipt authority program could not be run: ${run.error.message}`)
    return { receipt: undefined, problems }
  }
  if (run.status !== 0) {
    fail(`receipt authority program failed with status ${run.status === null ? String(run.signal ?? "unknown") : run.status}`)
    return { receipt: undefined, problems }
  }
  let response
  try {
    response = JSON.parse(run.stdout)
  } catch (error) {
    fail(`receipt authority answered invalid JSON: ${error instanceof Error ? error.message : String(error)}`)
    return { receipt: undefined, problems }
  }
  const fields = closedFields(response, ["schema", "authority", "repository", "withdrawn", "receipts"])
  for (const problem of fields) fail(`receipt authority response is malformed: ${problem}`)
  if (fields.length > 0) return { receipt: undefined, problems }
  if (response.schema !== RESPONSE_SCHEMA) fail(`receipt authority response schema is ${JSON.stringify(response.schema)}, not ${RESPONSE_SCHEMA}`)
  if (response.authority !== authorityId) {
    fail(`receipt authority identity is ${JSON.stringify(response.authority)}, not the caller-bound ${JSON.stringify(authorityId)}; a false producer is refused`)
  }
  if (response.repository !== `${OWNER}/${repository}`) {
    fail(`receipt authority answered for repository ${JSON.stringify(response.repository)}, not ${OWNER}/${repository}`)
  }
  if (typeof response.withdrawn !== "boolean") fail("receipt authority response withdrawn must be a boolean")
  if (!Array.isArray(response.receipts)) fail("receipt authority response receipts must be a list")
  if (problems.length > 0) return { receipt: undefined, problems }
  if (response.withdrawn) {
    fail(`current publication receipt for ${OWNER}/${repository} ${query.tag} is withdrawn even when an earlier presented receipt was verified`)
    return { receipt: undefined, problems }
  }
  if (response.receipts.length === 0) {
    fail(`current publication receipt for ${OWNER}/${repository} ${query.tag} is missing from the authoritative lookup`)
    return { receipt: undefined, problems }
  }
  let canonical = true
  for (const [index, receipt] of response.receipts.entries()) {
    for (const problem of release.checkReceipt(receipt, { asOf })) {
      fail(`current authoritative receipt[${index}] is not canonical: ${problem}`)
      canonical = false
    }
    if (isPlainObject(receipt) && receipt.repository !== `${OWNER}/${repository}`) {
      fail(`current authoritative receipt[${index}] names repository ${JSON.stringify(receipt.repository)}, not ${OWNER}/${repository}; extra records are refused`)
      canonical = false
    }
  }
  if (response.receipts.length > 1) {
    const unique = new Set(response.receipts.map(canonicalJsonText))
    fail(`current authoritative publication receipts for ${OWNER}/${repository} are ${unique.size < response.receipts.length ? "duplicate" : "contradictory"} records`)
    return { receipt: undefined, problems }
  }
  if (!canonical) return { receipt: undefined, problems }
  const receipt = response.receipts[0]
  for (const field of ["tag", "version", "commit", "tag_object"]) {
    if (receipt[field] !== query[field]) {
      fail(`current authoritative receipt for ${OWNER}/${repository} is stale: ${field} is ${JSON.stringify(receipt[field])}, not ${JSON.stringify(query[field])}`)
    }
  }
  if (receipt.verifier !== authorityId) {
    fail(`current authoritative receipt verifier is ${JSON.stringify(receipt.verifier)}, not the caller-bound authority ${JSON.stringify(authorityId)}; a false producer is refused`)
  }
  return { receipt, problems }
}

async function publishedReleaseProblems(plugin, repository, tag, commit, version, tagObject, receipts) {
  const problems = []
  const fail = (id, message, fix) => problems.push(new KitError(id, `${plugin}'s ${message}`, fix).message)
  let released
  try {
    released = await getJson(`/repos/${OWNER}/${encodeURIComponent(repository)}/releases/tags/${encodeURIComponent(tag)}`, `${repository}'s Release at ${tag}`)
  } catch (error) {
    if (error instanceof KitError) fail("SUPPORTED.release", `Release at ${tag} is missing or unreadable: ${error.what}`, `Publish the non-draft Release at ${tag}, then run the check again`)
    else throw error
    return problems
  }
  if (released?.tag_name !== tag) fail("SUPPORTED.release", `Release tag_name is ${JSON.stringify(released?.tag_name)}, not ${tag}`, `Publish the Release for exact tag ${tag}`)
  if (released?.draft !== false) fail("SUPPORTED.release", `Release at ${tag} is a draft, not a published Release`, `Publish the non-draft Release at ${tag}`)
  if (released?.prerelease !== false) fail("SUPPORTED.release", `Release at ${tag} is marked prerelease`, `Publish the Release as a regular non-prerelease Release`)
  if (!release.isSafeReleaseName(String(released?.tag_name ?? "")) && released?.tag_name !== tag) fail("SUPPORTED.release", `Release at ${tag} has a malformed tag identity`, `Correct the Release tag identity`)
  if (!Number.isInteger(released?.id) || released.id < 1) fail("SUPPORTED.release", `Release at ${tag} has no positive Release id`, `Publish the Release through the trusted gate`)
  const assets = released?.assets
  if (!Array.isArray(assets)) {
    fail("SUPPORTED.release", `Release at ${tag} has no asset list`, `Publish the canonical assets at ${tag}`)
    return problems
  }
  const assetMap = new Map()
  const ids = new Set()
  for (const asset of assets) {
    const name = asset?.name
    if (!release.isSafeReleaseName(name)) {
      fail("SUPPORTED.release", `Release at ${tag} has an unsafe asset name ${JSON.stringify(name)}`, `Publish only safe bare asset names`)
      continue
    }
    if (assetMap.has(name)) {
      fail("SUPPORTED.release", `Release at ${tag} lists asset ${name} more than once`, `Publish each asset once`)
      continue
    }
    if (!Number.isSafeInteger(asset?.id) || asset.id < 1 || ids.has(asset.id)) {
      fail("SUPPORTED.release", `Release asset ${name} at ${tag} has a missing, unsafe or duplicate release asset id`, `Use unique positive safe integer Release API asset ids`)
      continue
    }
    ids.add(asset.id)
    assetMap.set(name, asset)
  }
  if (problems.length > 0) return problems
  for (const required of ["release.json", "SHA256SUMS"]) {
    if (!assetMap.has(required)) fail("SUPPORTED.release", `Release at ${tag} has no ${required}`, `Publish ${required} on the Release at ${tag}`)
  }
  if (!assetMap.has("release.json") || !assetMap.has("SHA256SUMS")) return problems
  const files = {}
  const receiptAssets = []
  const contents = new Map()
  for (const [name, asset] of [...assetMap].sort(([a], [b]) => a.localeCompare(b))) {
    const id = asset?.id
    if (!Number.isSafeInteger(id) || id < 1) continue
    const expectedUrl = canonicalAssetUrl(repository, id)
    if (asset?.url !== expectedUrl) {
      fail("SUPPORTED.release", `Release asset ${name} at ${tag} does not have the canonical Release asset API URL for id ${id}`, `Use the canonical Release API asset URL, then publish the Release asset ${name}`)
      continue
    }
    if (!Number.isSafeInteger(asset?.size) || asset.size < 1) {
      fail("SUPPORTED.release", `Release asset ${name} at ${tag} has no positive safe integer size`, `Publish the Release asset ${name} with its canonical size metadata`)
      continue
    }
    if (asset.size > MAX_ASSET_BYTES) {
      fail("SUPPORTED.release", `Release asset ${name} at ${tag} size ${asset.size} exceeds the ${MAX_ASSET_BYTES}-byte asset cap`, `Publish the Release asset ${name} at or below ${MAX_ASSET_BYTES} bytes`)
      continue
    }
    const digestMatch = typeof asset?.digest === "string" ? /^sha256:([0-9a-f]{64})$/.exec(asset.digest) : null
    if (digestMatch === null) {
      fail("SUPPORTED.release", `Release asset ${name} at ${tag} has no canonical sha256: digest`, `Publish the Release asset ${name} with its canonical sha256 digest`)
      continue
    }
    let bytes
    try {
      bytes = await getAssetBytes(expectedUrl, `${plugin}'s ${name} at ${tag}`, asset.size)
    } catch (error) {
      if (error instanceof KitError) problems.push(error.message)
      else throw error
      continue
    }
    const digest = { name, bytes: bytes.length, sha256: release.sha256Hex(bytes) }
    files[name] = digest
    receiptAssets.push({ ...digest, id })
    contents.set(name, bytes)
    if (asset.size !== bytes.length) fail("SUPPORTED.release", `Release asset ${name} is ${bytes.length} bytes, and the Release API says ${asset.size}`, `Re-publish the Release asset ${name}`)
    if (digestMatch[1] !== digest.sha256) fail("SUPPORTED.release", `Release asset ${name} digest ${asset.digest} differs from the downloaded SHA-256 ${digest.sha256}`, `Re-publish the Release asset ${name}`)
  }
  if (problems.length > 0) return problems
  if (files["release.json"] === undefined || files["SHA256SUMS"] === undefined) return problems
  let releaseManifest
  try {
    releaseManifest = JSON.parse(contents.get("release.json").toString("utf8"))
  } catch (error) {
    fail("SUPPORTED.release", `release.json is not readable JSON: ${error instanceof Error ? error.message : String(error)}`, `Publish canonical release.json`)
    return problems
  }
  const canonicalBytes = release.canonicalReleaseBytes(releaseManifest)
  if (!contents.get("release.json").equals(canonicalBytes)) fail("SUPPORTED.release", "release.json is not the canonical UTF-8 release manifest bytes with one final newline", "Seal the canonical release.json bytes before tagging")
  const manifestProblems = release.checkReleaseManifest(releaseManifest, {
    repository: `${OWNER}/${repository}`,
    tag,
    commit,
    profile: "plugin",
    asOf: parsed["as-of"],
  })
  for (const problem of manifestProblems) fail("SUPPORTED.release", `release manifest problem: ${problem}`, "Publish a canonical release.v1 manifest from the trusted gate")
  if (releaseManifest?.version !== version) fail("SUPPORTED.release", `release.json version ${JSON.stringify(releaseManifest?.version)} is not package version ${JSON.stringify(version)}`, "Align the release manifest and package version")
  if (problems.length > 0) return problems
  const pin = {
    schema: release.STAGED_DEPENDENCY_SCHEMA,
    repository: `${OWNER}/${repository}`,
    tag,
    version,
    commit,
    release_manifest_sha256: files["release.json"].sha256,
    assets: Object.values(files).sort((a, b) => a.name.localeCompare(b.name)),
  }
  const sumsText = contents.get("SHA256SUMS")?.toString("utf8")
  for (const problem of release.checkStagedFiles(pin, files, releaseManifest, sumsText, { asOf: parsed["as-of"] })) fail("SUPPORTED.release", problem, "Publish the exact canonical manifest, sums and asset bytes")
  if (releaseManifest?.signing?.disposition === "minisign" && files["SHA256SUMS.minisig"] === undefined) {
    fail("SUPPORTED.release", `release.json declares minisign signing, and the Release at ${tag} has no SHA256SUMS.minisig`, "Publish the detached signature named in the sealed bundle")
  }
  if (contents.has("conformance.json")) {
    let report
    try {
      report = JSON.parse(contents.get("conformance.json").toString("utf8"))
    } catch (error) {
      fail("SUPPORTED.release", `conformance.json is not readable JSON: ${error instanceof Error ? error.message : String(error)}`, "Publish a passing conformance report")
      report = undefined
    }
    if (report !== undefined && (report === null || typeof report !== "object" || report.ok !== true)) {
      const said = report === null || typeof report !== "object" ? "no ok field" : `"ok": ${JSON.stringify(report.ok)}`
      fail("SUPPORTED.release", `conformance.json at ${tag} has ${said}`, "Fix the conformance failure and publish the next patch")
    }
  }
  const checkReceiptBinding = (receipt, label) => {
    const prefix = label === undefined ? "" : `${label}: `
    for (const problem of release.checkVerifiedReceipt(receipt, { asOf: parsed["as-of"] })) fail("SUPPORTED.receipt", `${prefix}${problem}`, "Record a verified, unretracted receipt")
    for (const problem of release.checkDependencyReceipts([pin], [receipt], { asOf: parsed["as-of"] })) fail("SUPPORTED.receipt", `${prefix}${problem}`, "Match the receipt to the exact staged dependency lock")
    const fetchedAssetsByName = new Map(receiptAssets.map((asset) => [asset.name, asset]))
    const recordedAssets = Array.isArray(receipt?.assets) ? receipt.assets : []
    for (const recorded of recordedAssets) {
      if (recorded === null || typeof recorded !== "object" || typeof recorded.name !== "string") continue
      const fetched = fetchedAssetsByName.get(recorded.name)
      if (fetched !== undefined && recorded.id !== fetched.id) {
        fail("SUPPORTED.receipt", `${prefix}receipt asset ${recorded.name} id is ${JSON.stringify(recorded.id)}, not the fetched Release asset id ${fetched.id}`, "Record the Release API asset ids in the receipt")
      }
    }
    const fetchedSignatures = receiptAssets.map((asset) => `${asset.name}\u0000${asset.id}\u0000${asset.bytes}\u0000${asset.sha256}`).sort()
    const recordedSignatures = recordedAssets
      .filter((asset) => asset !== null && typeof asset === "object" && typeof asset.name === "string")
      .map((asset) => `${String(asset.name)}\u0000${String(asset.id)}\u0000${String(asset.bytes)}\u0000${String(asset.sha256)}`)
      .sort()
    if (JSON.stringify(fetchedSignatures) !== JSON.stringify(recordedSignatures)) {
      fail("SUPPORTED.receipt", `${prefix}receipt assets do not match the fetched Release asset ids, byte lengths and digests`, "Record one receipt asset per published Release asset with its exact id, byte length and digest")
    }
    if (receipt?.profile !== "plugin") fail("SUPPORTED.receipt", `${prefix}receipt profile is ${JSON.stringify(receipt?.profile)}, not plugin`, "Fix the receipt profile")
    if (receipt?.tag_object !== tagObject) fail("SUPPORTED.receipt", `${prefix}receipt tag_object is ${JSON.stringify(receipt?.tag_object)}, not ${tagObject}`, "Record the annotated tag object id in the receipt")
    if (receipt?.release?.id !== released.id) fail("SUPPORTED.receipt", `${prefix}receipt release id is ${JSON.stringify(receipt?.release?.id)}, not ${released.id}`, "Record the published Release id in the receipt")
    if (receipt?.manifest_sha256 !== release.sha256Hex(canonicalBytes)) fail("SUPPORTED.receipt", `${prefix}receipt manifest_sha256 is not the canonical release manifest digest`, "Sign the canonical release manifest digest")
  }
  const matching = receipts.filter((receipt) => receipt?.repository === `${OWNER}/${repository}`)
  let presentedReceipt
  if (matching.length === 0) {
    fail("SUPPORTED.receipt", `publication receipt for ${OWNER}/${repository} ${tag} is missing`, "Record a verified, unretracted publication-receipt.v1 matching this Release")
  } else if (matching.length > 1) {
    fail("SUPPORTED.receipt", `publication receipts for ${OWNER}/${repository} collide or duplicate receipt records`, "Keep one canonical receipt per repository")
  } else {
    presentedReceipt = matching[0]
    checkReceiptBinding(presentedReceipt, undefined)
  }
  const query = {
    schema: QUERY_SCHEMA,
    as_of: parsed["as-of"],
    repository: `${OWNER}/${repository}`,
    tag,
    version,
    commit,
    tag_object: tagObject,
    release: { id: released.id, tag, draft: false, prerelease: false, latest: released.latest === true },
    profile: "plugin",
    manifest_sha256: release.sha256Hex(canonicalBytes),
    bundle_digest: release.bundleDigest(receiptAssets),
    assets: [...receiptAssets].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0)),
  }
  const current = currentReceiptAuthority(plugin, repository, query, parsed["as-of"])
  problems.push(...current.problems)
  if (current.receipt !== undefined) {
    checkReceiptBinding(current.receipt, "current authoritative receipt")
    if (presentedReceipt !== undefined && canonicalJsonText(presentedReceipt) !== canonicalJsonText(current.receipt)) {
      fail("SUPPORTED.receipt", `presented publication receipt for ${OWNER}/${repository} ${tag} is stale or contradicts the current authoritative receipt`, "Replace the stale or contradictory presented receipt with the current authoritative publication-receipt.v1")
    }
  }
  return problems
}

function candidateProblems(plugin, repository, cells, pin, assetsRoot, dependencyCount, asOf) {
  const problems = []
  const fail = (id, message, fix) => problems.push(new KitError(id, `${plugin}'s ${message}`, fix).message)
  const status = cells[9]
  if (status === "supported") {
    fail("SUPPORTED.candidate", "candidate row claims supported before a published verified receipt", "Set the candidate row to planned or in progress; a later reviewed update may claim supported with receipts")
    return problems
  }
  if (!release.isReleaseTag(cells[2])) {
    fail("SUPPORTED.tag", `Tag cell is ${JSON.stringify(cells[2])}, not a plain vX.Y.Z tag`, "Use the intended plain vX.Y.Z tag, or omit the row until it is staged")
    return problems
  }
  if (pin === undefined) {
    fail("SUPPORTED.candidate", `candidate lock has no canonical staged-dependency.v1 pin for ${OWNER}/${repository}`, "Add the staged dependency lock for this repository")
    return problems
  }
  const pinProblems = release.checkStagedDependency(pin)
  for (const problem of pinProblems) fail("SUPPORTED.candidate", `staged dependency problem: ${problem}`, "Fix the canonical staged-dependency.v1 document")
  if (problems.length > 0) return problems
  if (pin.repository !== `${OWNER}/${repository}`) {
    fail("SUPPORTED.identity", `candidate pin repository ${JSON.stringify(pin.repository)} does not match row repository ${OWNER}/${repository}`, "Fix the row or lock repository identity")
    return problems
  }
  if (pin.tag !== cells[2]) {
    fail("SUPPORTED.tag", `Tag cell is ${JSON.stringify(cells[2])}, but the staged pin names ${JSON.stringify(pin.tag)}`, "Align the candidate row tag with its staged pin")
    return problems
  }
  const pinDir = dependencyCount > 1 ? join(assetsRoot, repository) : assetsRoot
  for (const problem of release.verifyStagedDirectory(pin, pinDir, { asOf })) fail("SUPPORTED.candidate", `staged pin failed verification: ${problem}`, "Stage the canonical sidecars and raw payloads from the reviewed commit")
  if (problems.length > 0) return problems
  let releaseManifest
  try {
    releaseManifest = JSON.parse(readFileSync(join(pinDir, "release.json"), "utf8"))
  } catch (error) {
    fail("SUPPORTED.candidate", `staged release.json is not readable JSON: ${error instanceof Error ? error.message : String(error)}`, "Stage a canonical release.v1 manifest")
    return problems
  }
  for (const problem of release.checkReleaseManifest(releaseManifest, { repository: `${OWNER}/${repository}`, tag: cells[2], version: pin.version, commit: pin.commit, profile: "plugin", asOf })) {
    fail("SUPPORTED.candidate", `release manifest problem: ${problem}`, "Regenerate canonical release.json")
  }
  if (problems.length > 0) return problems
  const tarballFile = releaseManifest.files.find((file) => file.role === "tarball")
  if (tarballFile === undefined) {
    fail("SUPPORTED.candidate", "release manifest has no tarball payload", "Declare the tarball payload role")
    return problems
  }
  const tar = spawnSync("tar", ["-xOzf", join(pinDir, tarballFile.name), "package/package.json"], { encoding: "utf8" })
  if (tar.status !== 0) {
    fail("SUPPORTED.candidate", `staged tarball ${tarballFile.name} has no readable package/package.json`, "Rebuild the staged tarball from the reviewed commit")
    return problems
  }
  let pkg
  try {
    pkg = JSON.parse(tar.stdout)
  } catch (error) {
    fail("SUPPORTED.candidate", `staged package.json is not readable JSON: ${error instanceof Error ? error.message : String(error)}`, "Rebuild the staged tarball from the reviewed commit")
    return problems
  }
  for (const problem of release.checkReleasePair(cells[2], pkg?.version)) fail("SUPPORTED.version", problem, `Set package.json version to ${release.releaseVersionOf(cells[2])} before staging`)
  const slug = repositorySlug(pkg?.repository)
  if (slug !== `${OWNER}/${repository}`) fail("SUPPORTED.identity", `staged package repository is ${JSON.stringify(slug)}, not ${OWNER}/${repository}`, "Correct the staged package repository or the row repository")
  if (pkg?.version !== releaseManifest.version) fail("SUPPORTED.version", `staged package version ${JSON.stringify(pkg?.version)} differs from release.json version ${JSON.stringify(releaseManifest.version)}`, "Align the staged package and release manifest version")
  if (problems.length > 0) return problems
  const manifest = checkManifest(pkg?.capabilities)
  if (!manifest.ok) {
    fail("SUPPORTED.manifest", `staged capabilities at ${pin.commit} do not validate: ${manifest.problems.join("; ")}`, "Fix the v2 capabilities manifest at the reviewed commit and stage it again")
    return problems
  }
  const expected = kit.supportedCells(manifest.value, repository, pkg.version, { wave: cells[8], status })
  for (let index = 0; index < cells.length; index++) {
    if (expected[index] === cells[index]) continue
    fail("SUPPORTED.row", `${kit.SUPPORTED_HEADERS[index]} is ${JSON.stringify(cells[index])}, but its staged manifest makes ${JSON.stringify(expected[index])}`, `Paste the row plugin-kit supported --wave ${cells[8]} --status ${status} prints for the staged ${repository}`)
  }
  return problems
}

const privateRepositories = privateRows(parsed.private)
const problems = []
const warnings = []
const seenPrivate = new Set()
const seenPlugins = new Map()
const seenRepositories = new Map()
let checked = 0
let supported = 0
let candidateRows = 0
let candidateDependencies

if (candidateMode) {
  const value = loadJsonFile(parsed.candidate, "SUPPORTED.candidate", "candidate lock")
  const isSet = value !== null && typeof value === "object" && !Array.isArray(value) && Array.isArray(value.dependencies)
  if (isSet) {
    for (const key of Object.keys(value)) {
      if (key !== "dependencies") problems.push(`SUPPORTED.candidate: candidate lock set has an unexpected extra field ${JSON.stringify(key)}`)
    }
  }
  candidateDependencies = isSet ? value.dependencies : [value]
  for (const [index, pin] of candidateDependencies.entries()) {
    problems.push(...release.checkStagedDependency(pin, `$.dependencies[${index}]`).map((problem) => `SUPPORTED.candidate: ${problem}`))
  }
  const repositories = new Set()
  for (const pin of candidateDependencies) {
    if (typeof pin?.repository !== "string") continue
    if (repositories.has(pin.repository)) problems.push(`SUPPORTED.candidate: duplicate staged dependency for repository ${JSON.stringify(pin.repository)}`)
    repositories.add(pin.repository)
  }
}

let matrixText
try {
  matrixText = readFileSync(resolve(parsed.matrix), "utf8")
} catch (error) {
  throw new KitError("SUPPORTED.matrix", `${parsed.matrix} is not readable: ${error instanceof Error ? error.message : String(error)}`, "Pass a readable matrix file, then run the check again")
}
const parsedMatrix = pluginRows(matrixText)
problems.push(...parsedMatrix.problems)
if (parsedMatrix.problems.length > 0) {
  console.error(`supported-v2-check failed:\n${problems.map((problem) => `- ${problem}`).join("\n")}`)
  process.exit(1)
}
const rows = parsedMatrix.rows
if (rows.length === 0) throw new KitError("SUPPORTED.matrix", `${parsed.matrix} has no ten-cell plugin rows`, "Check that the matrix has its plugin tables with the Tag column, then run the check again")

const receipts = candidateMode ? { receipts: [], problems: [] } : readReceipts(parsed.receipts)
problems.push(...receipts.problems)
const presentedByRepository = new Map()
for (const [index, receipt] of receipts.receipts.entries()) {
  if (!isPlainObject(receipt) || typeof receipt.repository !== "string") continue
  if (presentedByRepository.has(receipt.repository)) {
    problems.push(new KitError("SUPPORTED.receipt", `presented publication receipts for ${receipt.repository} collide or duplicate receipt records`, "Keep one canonical receipt per repository").message)
    continue
  }
  presentedByRepository.set(receipt.repository, index)
}
const supportedRowRepositories = new Set()
const candidateRowRepositories = new Set()

for (const cells of rows) {
  const plugin = cells[0]
  const repositoryCell = /^`([^`]+)`$/.exec(cells[1])
  if (repositoryCell === null) {
    problems.push(new KitError("SUPPORTED.matrix", `${plugin}'s Repository cell is ${JSON.stringify(cells[1])}, not a backticked repository name`, "Correct the Repository cell, then run the check again").message)
    continue
  }
  const repository = repositoryCell[1]
  if (!REPOSITORY_COMPONENT.test(repository) || /^\.+$/.test(repository)) {
    problems.push(new KitError("SUPPORTED.identity", `${plugin}'s repository component ${JSON.stringify(repository)} is not a canonical lowercase repository name`, "Use the canonical repository component, then run the check again").message)
    continue
  }
  if (seenPlugins.has(plugin)) problems.push(new KitError("SUPPORTED.identity", `${plugin}'s row repeats the plugin name of another row`, `Merge the duplicate ${plugin} row`).message)
  else seenPlugins.set(plugin, repository)
  if (seenRepositories.has(repository)) problems.push(new KitError("SUPPORTED.identity", `${plugin}'s repository ${repository} is already named by the ${seenRepositories.get(repository)} row`, "Give each plugin one row and repository").message)
  else seenRepositories.set(repository, plugin)
  const tag = cells[2]
  if (!release.isReleaseTag(tag)) {
    problems.push(new KitError("SUPPORTED.tag", `${plugin}'s Tag cell is ${JSON.stringify(tag)}, not a plain vX.Y.Z tag`, "Use the exact plain vX.Y.Z tag from package.json; prerelease and beta tags are not read").message)
    continue
  }
  const status = cells[9]
  if (!STATUSES.includes(status)) {
    problems.push(new KitError("SUPPORTED.matrix", `${plugin}'s Status cell is ${JSON.stringify(status)}, not one the legend defines`, "Correct the Status cell, then run the check again").message)
    continue
  }
  if (status === "supported") supportedRowRepositories.add(`${OWNER}/${repository}`)
  if (Object.hasOwn(privateRepositories, repository)) {
    seenPrivate.add(repository)
    if (candidateMode) {
      // A candidate row is validated from offline staged bytes and is never exempted by a private list entry.
    } else if (status === "supported") {
      problems.push(new KitError("SUPPORTED.private", `${plugin}'s repository ${repository} is listed as private, but a private exemption cannot cover a supported claim: ${privateRepositories[repository]}`, `Make ${repository} public and remove it from ${parsed.private} to have its supported claim checked, then run the check again`).message)
    } else {
      warnings.push(new KitError("SUPPORTED.private", `${plugin}'s repository ${repository} is exempt: ${privateRepositories[repository]}`, `Make ${repository} public and remove it from ${parsed.private} to have its row checked`).message)
      continue
    }
  }
  if (candidateMode) {
    candidateRows++
    candidateRowRepositories.add(`${OWNER}/${repository}`)
    const pin = candidateDependencies.find((entry) => entry?.repository === `${OWNER}/${repository}`)
    problems.push(...candidateProblems(plugin, repository, cells, pin, resolve(parsed.assets), candidateDependencies.length, parsed["as-of"]))
    continue
  }
  try {
    const { commit, tagObject } = await tagCommit(repository, tag)
    const pkg = await packageAt(repository, commit, tag)
    const version = pkg?.version
    const pair = release.checkReleasePair(tag, version)
    if (pair.length > 0) {
      problems.push(new KitError("SUPPORTED.version", `${plugin}'s ${pair.join("; ")}`, `Set package.json version to ${release.releaseVersionOf(tag)} at the tagged commit, then run the check again`).message)
      continue
    }
    const slug = repositorySlug(pkg?.repository)
    if (slug !== `${OWNER}/${repository}`) {
      problems.push(new KitError("SUPPORTED.identity", `${plugin}'s package.json repository at ${commit} is ${JSON.stringify(slug)}, not ${OWNER}/${repository}`, "Correct the package identity or the matrix row, then run the check again").message)
      continue
    }
    const manifest = checkManifest(pkg?.capabilities)
    if (!manifest.ok) {
      problems.push(new KitError("SUPPORTED.manifest", `${plugin}'s capabilities at ${tag} do not validate: ${manifest.problems.join("; ")}`, `Fix the manifest at ${tag}, then run the check again`).message)
      continue
    }
    const expected = kit.supportedCells(manifest.value, repository, version, { wave: cells[8], status })
    for (let index = 0; index < cells.length; index++) {
      if (expected[index] === cells[index]) continue
      problems.push(new KitError("SUPPORTED.row", `${plugin}'s ${kit.SUPPORTED_HEADERS[index]} is ${JSON.stringify(cells[index])}, but its manifest at ${tag} makes ${JSON.stringify(expected[index])}`, `Paste the row that plugin-kit supported --wave ${cells[8]} --status ${status} prints for ${repository} at ${tag}, or correct the ${kit.SUPPORTED_HEADERS[index]} cell`).message)
    }
    if (status === "supported") {
      supported++
      problems.push(...(await publishedReleaseProblems(plugin, repository, tag, commit, version, tagObject, receipts.receipts)))
    }
    checked++
  } catch (error) {
    if (error instanceof KitError) problems.push(error.message)
    else problems.push(new KitError("SUPPORTED.fetch", `${plugin}'s row could not be read: ${error instanceof Error ? error.message : String(error)}`, `Check that ${repository} is public and has package.json at ${tag}, then run the check again`).message)
  }
}

for (const [repository, index] of presentedByRepository) {
  if (supportedRowRepositories.has(repository)) continue
  problems.push(new KitError("SUPPORTED.receipt", `presented receipt[${index}] for ${repository} is unused or extra: no supported matrix row claims it`, "Keep receipts only for supported rows, then run the check again").message)
}

if (candidateMode) {
  for (const pin of candidateDependencies) {
    if (typeof pin?.repository !== "string") continue
    if (candidateRowRepositories.has(pin.repository)) continue
    problems.push(new KitError("SUPPORTED.candidate", `staged dependency for repository ${pin.repository} is unused or extra: no candidate row claims it`, "Keep staged dependencies only for candidate rows, then run the check again").message)
  }
}

for (const repository of Object.keys(privateRepositories)) {
  if (seenPrivate.has(repository)) continue
  problems.push(new KitError("SUPPORTED.private", `${repository} is exempt in ${parsed.private}, but the matrix has no row for it`, "Remove the stale exemption, then run the check again").message)
}

if (problems.length > 0) {
  console.error(`supported-v2-check failed:\n${problems.map((problem) => `- ${problem}`).join("\n")}`)
  process.exit(1)
}
if (warnings.length > 0) console.warn(`supported-v2-check warnings:\n${warnings.map((warning) => `- ${warning}`).join("\n")}`)
const exempt = warnings.length === 0 ? "" : `; ${warnings.length} private ${warnings.length === 1 ? "row is" : "rows are"} exempt`
if (candidateMode) {
  console.log(`supported-v2-check: ${candidateRows} candidate rows match their canonical staged pins and manifests; 0 published support claims${exempt}`)
} else {
  console.log(`supported-v2-check: ${checked} rows match their manifests at their tags; ${supported} supported Releases match canonical manifest, sums, full asset digests and verified receipts${exempt}`)
}
