// Checks every plugin row of SUPPORTED.md against its plugin's manifest at the row's tag.
//
//   node scripts/supported-check.mjs
//   node scripts/supported-check.mjs --reader historical
//   GITHUB_TOKEN=... node scripts/supported-check.mjs
//
// By default the script checks v2 manifests strictly with the v2 `checkManifest`. It has no historical mode and
// refuses v1 declarations. `--reader historical` is the temporary bridge for the v1 tags currently in SUPPORTED.md: it
// delegates to `supported-check-historical.mjs`, which installs the pinned v1 reader from local Git objects and runs it
// in isolation. #232 replaces that route with the verified beta release reader.
//
// For each row the script fetches we-the-rebel-alliance/<repository> at the row's tag, rebuilds the row with the kit's
// `supportedCells`, and compares all ten cells. A `supported` row must also have a Release at that tag carrying
// `conformance.json` with `"ok": true` and `SHA256SUMS`. The requests are
// public and read only; `GITHUB_TOKEN` only raises the rate limit. A repository listed in
// `.github/supported-private.json` is private, so the workflow token cannot read it; its row is skipped with a
// `SUPPORTED.private` warning and the reason from that file.
// `--matrix`, `--api` and `--private` point the same check at a copy of the matrix, a fake GitHub answer and a private
// list, which is how the tests run without a network.
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const kit = await import(pathToFileURL(join(root, "dist", "kit.js")).href)
const manifestModule = await import(pathToFileURL(join(root, "dist", "manifest.js")).href)
const { KitError } = kit
const { checkManifest } = manifestModule

const OWNER = "we-the-rebel-alliance"
const STATUSES = ["planned", "in progress", "supported", "failing"]
const USAGE = "run node scripts/supported-check.mjs [--reader v2|historical], or --matrix <copy of SUPPORTED.md> and --private <private list> with the tests"

/** The options the tests need; everything else is fixed by the matrix. */
function options(argv) {
  const parsed = {
    reader: "v2",
    matrix: join(root, "SUPPORTED.md"),
    api: "https://api.github.com",
    private: join(root, ".github", "supported-private.json"),
  }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    const pair = /^--(reader|matrix|api|private)=(.*)$/.exec(arg)
    if (pair !== null) {
      parsed[pair[1]] = pair[2]
      continue
    }
    const match = /^--(reader|matrix|api|private)$/.exec(arg)
    if (match === null) throw new KitError("SUPPORTED.usage", `"${arg}" is not an option`, USAGE)
    const value = argv[++index]
    if (value === undefined || value.startsWith("--")) throw new KitError("SUPPORTED.usage", `--${match[1]} needs a value`, USAGE)
    parsed[match[1]] = value
  }
  if (parsed.reader !== "v2" && parsed.reader !== "historical") {
    throw new KitError("SUPPORTED.usage", `--reader ${JSON.stringify(parsed.reader)} is not "v2" or "historical"`, USAGE)
  }
  return parsed
}

/** The private repositories and the reason each row is exempt, from a JSON object, or none when the file is absent. */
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

/** Every ten-cell plugin row in the matrix, as cells. The other tables under `##` headings have another shape. */
function pluginRows(text) {
  const rows = []
  for (const line of text.split("\n")) {
    if (!line.trimStart().startsWith("|")) continue
    const trimmed = line.trim()
    if (!trimmed.endsWith("|")) continue
    const cells = trimmed.slice(1, -1).split("|").map((cell) => cell.trim())
    if (cells.length !== 10) continue
    if (cells[0] === "Plugin") continue
    if (cells.every((cell) => /^:?-{3,}:?$/.test(cell))) continue
    rows.push(cells)
  }
  return rows
}

/** One GitHub JSON answer, or a `SUPPORTED.fetch` error naming the request. */
async function getJson(url, what) {
  const response = await fetch(new URL(url, parsed.api), { headers: headers("application/vnd.github+json") })
  if (!response.ok) throw new KitError("SUPPORTED.fetch", `${what} answered ${response.status} ${response.statusText}`, `Check that the repository, tag and Release still exist, then run the check again`)
  return response.json()
}

/** One GitHub file answer, or a `SUPPORTED.fetch` error naming the request. */
async function getText(url, accept, what) {
  const response = await fetch(new URL(url, parsed.api), { headers: headers(accept) })
  if (!response.ok) throw new KitError("SUPPORTED.fetch", `${what} answered ${response.status} ${response.statusText}`, `Check that the file is still attached to the Release, then run the check again`)
  return response.text()
}

/** The headers every request carries: a token when one is set, and never a cached answer. */
function headers(accept) {
  const token = process.env["GITHUB_TOKEN"] ?? process.env["GH_TOKEN"]
  return {
    Accept: accept,
    "Cache-Control": "no-cache",
    "User-Agent": "plugin-contract-supported-check",
    ...(token === undefined || token === "" ? {} : { Authorization: `Bearer ${token}` }),
  }
}

/** The plugin's package.json at its tag, as the GitHub contents API returns it. */
async function packageAt(repository, tag) {
  const answer = await getJson(`/repos/${OWNER}/${encodeURIComponent(repository)}/contents/package.json?ref=${encodeURIComponent(tag)}`, `${repository}'s package.json at ${tag}`)
  if (typeof answer?.content !== "string") throw new KitError("SUPPORTED.fetch", `${repository}'s contents answer at ${tag} has no package.json content`, "Check that package.json is committed at the tag, then run the check again")
  const encoding = answer.encoding === undefined ? "base64" : answer.encoding
  let value
  try {
    value = JSON.parse(Buffer.from(answer.content.replace(/\s/g, ""), encoding).toString("utf8"))
  } catch (error) {
    throw new KitError("SUPPORTED.fetch", `${repository}'s package.json at ${tag} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`, "Fix package.json at the tag, then run the check again")
  }
  return value
}

/** The Release's assets at the tag, or undefined when there is no Release. */
async function assetsAt(repository, tag) {
  const release = await getJson(`/repos/${OWNER}/${encodeURIComponent(repository)}/releases/tags/${encodeURIComponent(tag)}`, `${repository}'s Release at ${tag}`)
  if (!Array.isArray(release?.assets)) throw new KitError("SUPPORTED.release", `${repository}'s Release at ${tag} has no asset list`, "Publish the Release with conformance.json and SHA256SUMS, then run the check again")
  return release.assets
}

/** Every problem a supported row's Release has: the report's answer and the sums' presence. */
async function releaseProblems(plugin, repository, tag) {
  const assets = await assetsAt(repository, tag)
  const problems = []
  const sums = assets.some((asset) => asset?.name === "SHA256SUMS")
  if (!sums) {
    problems.push(new KitError("SUPPORTED.release", `${plugin}'s Release at ${tag} has no SHA256SUMS`, `Publish SHA256SUMS on ${repository}'s Release at ${tag}, then run the check again`).message)
  }
  const report = assets.find((asset) => asset?.name === "conformance.json")
  if (report === undefined) {
    problems.push(new KitError("SUPPORTED.release", `${plugin}'s Release at ${tag} has no conformance.json`, `Publish the conformance report on ${repository}'s Release at ${tag}, then run the check again`).message)
    return problems
  }
  const url = typeof report.url === "string" ? report.url : report.browser_download_url
  if (typeof url !== "string") {
    problems.push(new KitError("SUPPORTED.release", `${plugin}'s conformance.json at ${tag} has no download address`, "Re-publish the Release asset, then run the check again").message)
    return problems
  }
  let answer
  try {
    answer = JSON.parse(await getText(url, "application/octet-stream", `${plugin}'s conformance.json at ${tag}`))
  } catch (error) {
    if (error instanceof KitError) throw error
    problems.push(new KitError("SUPPORTED.release", `${plugin}'s conformance.json at ${tag} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`, `Re-publish the conformance report on ${repository}'s Release at ${tag}, then run the check again`).message)
    return problems
  }
  if (answer === null || typeof answer !== "object" || answer.ok !== true) {
    const said = answer === null || typeof answer !== "object" ? "no ok field" : `"ok": ${JSON.stringify(answer.ok)}`
    problems.push(new KitError("SUPPORTED.release", `${plugin}'s conformance.json at ${tag} has ${said}`, `Fix the conformance failure, publish a passing report at ${tag}, then run the check again`).message)
  }
  return problems
}

const parsed = options(process.argv.slice(2))
if (parsed.reader === "historical") {
  const { runHistoricalSupportedCheck } = await import("./supported-check-historical.mjs")
  try {
    process.exit(runHistoricalSupportedCheck(["--matrix", parsed.matrix, "--api", parsed.api, "--private", parsed.private]))
  } catch (error) {
    console.error(`supported-check historical reader failed: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
const privateRepositories = privateRows(parsed.private)
const problems = []
const warnings = []
const seenPrivate = new Set()
let checked = 0
let supported = 0

const rows = pluginRows(readFileSync(resolve(parsed.matrix), "utf8"))
if (rows.length === 0) throw new KitError("SUPPORTED.matrix", `${parsed.matrix} has no ten-cell plugin rows`, "Check that SUPPORTED.md still has its three plugin tables with the Tag column, then run the check again")

for (const cells of rows) {
  const plugin = cells[0]
  const repositoryCell = /^`([^`]+)`$/.exec(cells[1])
  if (repositoryCell === null) {
    problems.push(new KitError("SUPPORTED.matrix", `${plugin}'s Repository cell is ${JSON.stringify(cells[1])}, not a backticked repository name`, `Correct the Repository cell in SUPPORTED.md, then run the check again`).message)
    continue
  }
  const repository = repositoryCell[1]
  const tag = cells[2]
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
    problems.push(new KitError("SUPPORTED.matrix", `${plugin}'s Tag cell is ${JSON.stringify(tag)}, not a released tag`, `Correct the Tag cell in SUPPORTED.md, then run the check again`).message)
    continue
  }
  const status = cells[9]
  if (!STATUSES.includes(status)) {
    problems.push(new KitError("SUPPORTED.matrix", `${plugin}'s Status cell is ${JSON.stringify(status)}, not one the legend defines`, `Correct the Status cell in SUPPORTED.md, then run the check again`).message)
    continue
  }
  if (Object.hasOwn(privateRepositories, repository)) {
    seenPrivate.add(repository)
    warnings.push(new KitError("SUPPORTED.private", `${plugin}'s repository ${repository} is exempt: ${privateRepositories[repository]}`, `Make ${repository} public and remove it from ${parsed.private} to have its row checked`).message)
    continue
  }
  try {
    const pkg = await packageAt(repository, tag)
    const manifest = checkManifest(pkg?.capabilities)
    if (!manifest.ok) {
      problems.push(new KitError("SUPPORTED.manifest", `${plugin}'s capabilities at ${tag} do not validate: ${manifest.problems.join("; ")}`, `Fix the manifest at ${tag}, then run the check again`).message)
      continue
    }
    const version = typeof pkg.version === "string" ? pkg.version : undefined
    const expected = kit.supportedCells(manifest.value, repository, version, { wave: cells[8], status })
    for (let index = 0; index < cells.length; index++) {
      if (expected[index] === cells[index]) continue
      problems.push(new KitError("SUPPORTED.row", `${plugin}'s ${kit.SUPPORTED_HEADERS[index]} is ${JSON.stringify(cells[index])}, but its manifest at ${tag} makes ${JSON.stringify(expected[index])}`, `Paste the row that plugin-kit supported --wave ${cells[8]} --status ${status} prints for ${repository} at ${tag}, or correct the ${kit.SUPPORTED_HEADERS[index]} cell`).message)
    }
    if (status === "supported") {
      supported++
      problems.push(...(await releaseProblems(plugin, repository, tag)))
    }
    checked++
  } catch (error) {
    if (error instanceof KitError) problems.push(error.message)
    else problems.push(new KitError("SUPPORTED.fetch", `${plugin}'s row could not be read: ${error instanceof Error ? error.message : String(error)}`, `Check that ${repository} is public and has package.json at ${tag}, then run the check again`).message)
  }
}

for (const repository of Object.keys(privateRepositories)) {
  if (seenPrivate.has(repository)) continue
  problems.push(new KitError("SUPPORTED.private", `${repository} is exempt in ${parsed.private}, but SUPPORTED.md has no row for it`, `Remove the stale exemption, then run the check again`).message)
}

if (problems.length > 0) {
  console.error(`supported-check failed:\n${problems.map((problem) => `- ${problem}`).join("\n")}`)
  process.exit(1)
}
if (warnings.length > 0) console.warn(`supported-check warnings:\n${warnings.map((warning) => `- ${warning}`).join("\n")}`)
const exempt = warnings.length === 0 ? "" : `; ${warnings.length} private ${warnings.length === 1 ? "row is" : "rows are"} exempt`
console.log(`supported-check: ${checked} rows match their manifests at their tags; ${supported} supported Releases carry conformance.json with "ok": true and SHA256SUMS${exempt}`)
