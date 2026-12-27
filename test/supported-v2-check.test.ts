/**
 * `scripts/supported-v2-check.mjs` against synthetic GitHub answers, synthetic canonical sidecars and a local
 * synthetic receipt authority program. The published gate is deliberately not wired into CI while the beta matrix
 * and authoritative receipts are pending; these local tests exercise its refusal and acceptance paths only.
 */
import assert from "node:assert/strict"
import { execFile, execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type ServerResponse } from "node:http"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { SUPPORTED_HEADERS, supportedCells } from "../src/kit.ts"
import { checkReleaseManifest, checkStagedDependency, sha256Hex } from "../src/release.ts"
import { manifest } from "./support/plugin.ts"
import { syntheticReceipt, writeSyntheticRelease } from "./support/release.ts"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const script = join(root, "scripts", "supported-v2-check.mjs")
const OWNER = "we-the-rebel-alliance"
const REPOSITORY = "acme-plugin"
const SOURCE = `${OWNER}/${REPOSITORY}`
const TAG = "beta-v0.0.0"
const VERSION = "0.0.0-beta"
const COMMIT = "1".repeat(40)
const TAG_OBJECT = "2".repeat(40)
const AS_OF = "2026-12-22"
const AUTHORITY_ID = "synthetic-test-verifier"
const AUTHORITY_SCHEMA = "supported-v2-receipt-lookup.v1"
const QUERY_SCHEMA = "supported-v2-receipt-query.v1"
const MAX_ASSET_BYTES = 64 * 1024 * 1024
const PLUGIN_FILES = [
  { name: "acme-plugin-0.0.0-beta.tgz", role: "tarball" as const },
  { name: "conformance.json", role: "conformance" as const, content: JSON.stringify({ command: "check", ok: true, findings: [] }) },
  { name: "coverage.json", role: "coverage" as const, content: '{"synthetic":"coverage"}\n' },
  { name: "evaluation.json", role: "evaluation" as const, content: '{"synthetic":"evaluation"}\n' },
]

const value = manifest({ plugin: { ...manifest().plugin, name: "acme" } })
const pkg = {
  name: `@${OWNER}/${REPOSITORY}`,
  version: VERSION,
  repository: { url: `https://github.com/${SOURCE}` },
  capabilities: value,
}
const cells = supportedCells(value, REPOSITORY, VERSION, { wave: "pilot", status: "supported" })
const plannedCells = supportedCells(value, REPOSITORY, VERSION, { wave: "pilot", status: "planned" })

interface Run {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

interface Fixture {
  readonly manifest: Record<string, unknown>
  readonly assets: Map<string, Buffer>
  readonly receipt: Record<string, unknown>
}

interface Built {
  readonly fixture: Fixture
  readonly packageValue: Record<string, unknown>
  readonly version?: string | undefined
}

function build(overrides: { readonly packageValue?: Record<string, unknown>; readonly tagRefType?: string; readonly annotatedTagName?: string; readonly peeledType?: string; readonly receipt?: Partial<Record<string, unknown>> | undefined; readonly receiptState?: string | undefined; readonly prettyManifest?: boolean | undefined; readonly tamperAsset?: string | undefined; readonly tamperContent?: string | undefined; readonly conformance?: string | undefined; readonly releaseOverride?: Record<string, unknown> | undefined } = {}): Built {
  const workspace = mkdtempSync(join(tmpdir(), "supported-v2-fixture-"))
  const stage = join(workspace, "stage")
  mkdirSync(stage)
  const version = overrides.packageValue?.version ?? VERSION
  const tag = `beta-v0.0.${String(version).match(/^0\.0\.(\d+)-beta$/)?.[1] ?? "0"}`
  const files = PLUGIN_FILES.map((file) => ({ ...file, name: file.name.replace("0.0.0-beta", String(version)), ...(file.role === "conformance" && overrides.conformance !== undefined ? { content: overrides.conformance } : {}) }))
  const staged = writeSyntheticRelease(stage, { repository: SOURCE, profile: "plugin", tag, version: String(version), commit: COMMIT, files })
  const manifestProblems = checkReleaseManifest(staged.manifest)
  assert.deepEqual(manifestProblems, [])
  const assets = new Map<string, Buffer>()
  const receipt = syntheticReceipt(staged, { tagObject: TAG_OBJECT, releaseId: 77, verifiedAt: "2026-12-22T12:00:00Z", verifier: AUTHORITY_ID })
  for (const name of readdirSync(stage).sort()) {
    let bytes = readFileSync(join(stage, name))
    if (name === "release.json" && overrides.prettyManifest) bytes = Buffer.from(`${JSON.stringify(staged.manifest, null, 2)}\n`)
    if (name === overrides.tamperAsset && overrides.tamperContent !== undefined) bytes = Buffer.from(overrides.tamperContent)
    assets.set(name, bytes)
  }
  const finalReceipt = { ...receipt, ...(overrides.receipt ?? {}), ...(overrides.receiptState === undefined ? {} : { state: overrides.receiptState }) }
  const finalFixture: Fixture = {
    manifest: staged.manifest as unknown as Record<string, unknown>,
    assets,
    receipt: finalReceipt,
  }
  rmSync(workspace, { recursive: true, force: true })
  return { fixture: finalFixture, packageValue: overrides.packageValue ?? pkg, ...(version === undefined ? {} : { version: String(version) }) }
}

function buildServerFixture(overrides: Parameters<typeof build>[0] = {}): {
  readonly built: Built
  readonly ids: Map<string, number>
  readonly releaseOverride?: Record<string, unknown> | undefined
  readonly flags: { tagRefType: string; annotatedTagName: string; peeledType: string; prettyManifest?: boolean | undefined; tamperAsset?: string | undefined; tamperContent?: string | undefined; conformance?: string | undefined }
  readonly meta: { readonly releaseId: number; readonly receipt: Record<string, unknown> }
} {
  const built = build(overrides)
  const ids = new Map<string, number>()
  const receipt = built.fixture.receipt as { assets?: { name: string; id: number }[] }
  for (const asset of receipt.assets ?? []) ids.set(asset.name, asset.id)
  return {
    built,
    ids,
    ...(overrides.releaseOverride === undefined ? {} : { releaseOverride: overrides.releaseOverride }),
    flags: {
      tagRefType: overrides.tagRefType ?? "tag",
      annotatedTagName: overrides.annotatedTagName ?? TAG,
      peeledType: overrides.peeledType ?? "commit",
      prettyManifest: overrides.prettyManifest,
      tamperAsset: overrides.tamperAsset,
      tamperContent: overrides.tamperContent,
      conformance: overrides.conformance,
    },
    meta: { releaseId: 77, receipt: built.fixture.receipt },
  }
}

interface FakeAsset {
  readonly id: number
  readonly name: string
  readonly url: string
  readonly size: number
  readonly digest: string
  readonly bytes: Buffer
}

function assetWire(asset: FakeAsset): Record<string, unknown> {
  return { id: asset.id, name: asset.name, url: asset.url, size: asset.size, digest: asset.digest }
}

function bytesForAssetId(server: ReturnType<typeof buildServerFixture>, id: number): Buffer | undefined {
  for (const [name, bytes] of server.built.fixture.assets) {
    if (server.ids.get(name) === id) return bytes
  }
  return undefined
}

interface FakeRouteResponse {
  readonly status?: number | undefined
  readonly statusText?: string | undefined
  readonly headers?: Readonly<Record<string, string>> | undefined
  readonly body?: string | Buffer | undefined
  readonly type?: string | undefined
  readonly stream?: ((response: ServerResponse) => void) | undefined
}

interface FakeGitHubOptions {
  readonly built: Built
  readonly ids: Map<string, number>
  readonly flags: ReturnType<typeof buildServerFixture>["flags"]
  readonly latest?: boolean | undefined
  readonly releaseOverride?: Record<string, unknown> | undefined
  readonly assetBase?: string | undefined
  readonly assetOverride?: ((asset: FakeAsset) => Record<string, unknown>) | undefined
  readonly route?: ((url: URL) => FakeRouteResponse | undefined) | undefined
  readonly redirects?: Readonly<Record<string, string>> | undefined
}

async function withFakeGitHub(options: FakeGitHubOptions, run: (api: string, requests: string[], requestHeaders: Record<string, string | string[] | undefined>[]) => Promise<void>): Promise<void> {
  const { built, ids, flags, releaseOverride } = options
  const requests: string[] = []
  const requestHeaders: Record<string, string | string[] | undefined>[] = []
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "127.0.0.1"}`)
    requests.push(`${url.pathname}${url.search}`)
    requestHeaders.push(request.headers)
    const send = (status: number, body: string | Buffer, type = "application/json"): void => {
      response.writeHead(status, { "content-type": type })
      response.end(body)
    }
    const custom = options.route?.(url)
    if (custom !== undefined) {
      const customHeaders = {
        ...(custom.type === undefined ? {} : { "content-type": custom.type }),
        ...(custom.headers ?? {}),
      }
      if (custom.statusText === undefined) response.writeHead(custom.status ?? 200, customHeaders)
      else response.writeHead(custom.status ?? 200, custom.statusText, customHeaders)
      if (custom.stream !== undefined) custom.stream(response)
      else response.end(custom.body ?? "")
      return
    }
    const tag = TAG
    const base = options.assetBase ?? `http://${request.headers.host}`
    const redirect = options.redirects?.[url.pathname]
    if (redirect !== undefined) {
      response.writeHead(302, { location: redirect })
      response.end()
      return
    }
    if (url.pathname === `/repos/${SOURCE}/releases/latest`) {
      if (options.latest) send(200, JSON.stringify({ tag_name: tag, id: 99, draft: false, prerelease: true, assets: [] }))
      else send(404, JSON.stringify({ message: "Not Found" }))
      return
    }
    if (url.pathname === `/repos/${SOURCE}/git/ref/tags/${encodeURIComponent(tag)}`) {
      send(200, JSON.stringify({ ref: `refs/tags/${tag}`, object: { type: flags.tagRefType, sha: TAG_OBJECT } }))
      return
    }
    if (url.pathname === `/repos/${SOURCE}/git/tags/${TAG_OBJECT}`) {
      send(200, JSON.stringify({ tag: flags.annotatedTagName, object: { type: flags.peeledType, sha: COMMIT } }))
      return
    }
    if (url.pathname === `/repos/${SOURCE}/contents/package.json` && url.searchParams.get("ref") === COMMIT) {
      send(200, JSON.stringify({ encoding: "base64", content: Buffer.from(JSON.stringify(built.packageValue)).toString("base64") }))
      return
    }
    if (url.pathname === `/repos/${SOURCE}/releases/tags/${encodeURIComponent(tag)}`) {
      const assets = [...built.fixture.assets.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, bytes]) => {
          const id = ids.get(name) ?? 1
          const asset: FakeAsset = {
            id,
            name,
            url: `${base}/repos/${SOURCE}/releases/assets/${id}`,
            size: bytes.length,
            digest: `sha256:${sha256Hex(bytes)}`,
            bytes,
          }
          if (options.assetOverride === undefined) return assetWire(asset)
          return options.assetOverride(asset)
        })
      send(
        200,
        JSON.stringify({
          id: 77,
          tag_name: tag,
          draft: false,
          prerelease: true,
          assets,
          ...(releaseOverride ?? {}),
        }),
      )
      return
    }
    const assetMatch = new RegExp(`^/repos/${SOURCE}/releases/assets/(\\d+)$`).exec(url.pathname)
    if (assetMatch !== null) {
      const id = Number(assetMatch[1])
      const found = [...built.fixture.assets.entries()].find(([name]) => ids.get(name) === id)
      if (found !== undefined) send(200, found[1], "application/octet-stream")
      else send(404, JSON.stringify({ message: "Not Found" }))
      return
    }
    send(404, JSON.stringify({ message: "Not Found" }))
  })
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
  const address = server.address()
  assert.ok(address !== null && typeof address === "object")
  try {
    await run(`http://127.0.0.1:${address.port}`, requests, requestHeaders)
  } finally {
    await new Promise<void>((closed) => server.close(() => closed()))
  }
}

interface AuthorityFixture {
  readonly file: string
  readonly captureFile: string
  readonly cleanup: () => void
}

function writeAuthority(options: { readonly response?: unknown | undefined; readonly output?: string | undefined; readonly status?: number | undefined } = {}): AuthorityFixture {
  const directory = mkdtempSync(join(tmpdir(), "supported-v2-authority-"))
  const file = join(directory, "authority.mjs")
  const captureFile = join(directory, "capture.json")
  const output = options.output ?? JSON.stringify(options.response)
  const status = options.status ?? 0
  const source = [
    'import { writeFileSync } from "node:fs"',
    'let input = ""',
    'process.stdin.setEncoding("utf8")',
    'for await (const chunk of process.stdin) input += chunk',
    `writeFileSync(${JSON.stringify(captureFile)}, JSON.stringify({ input, env: process.env, cwd: process.cwd() }))`,
    `if (${status} !== 0) process.exit(${status})`,
    `process.stdout.write(${JSON.stringify(output)})`,
  ].join("\n")
  writeFileSync(file, `${source}\n`)
  return { file, captureFile, cleanup: () => rmSync(directory, { recursive: true, force: true }) }
}

function receiptAuthority(receipts: readonly unknown[], overrides: Readonly<Record<string, unknown>> = {}, repository = SOURCE): AuthorityFixture {
  return writeAuthority({
    response: {
      schema: AUTHORITY_SCHEMA,
      authority: AUTHORITY_ID,
      repository,
      withdrawn: false,
      receipts,
      ...overrides,
    },
  })
}

interface MatrixFile {
  readonly file: string
  readonly privateFile: string
  readonly receiptsFile?: string | undefined
  readonly cleanup: () => void
}

function writeMatrixText(text: string, receipts?: readonly Record<string, unknown>[]): MatrixFile {
  const directory = mkdtempSync(join(tmpdir(), "supported-v2-check-"))
  const file = join(directory, "SUPPORTED.md")
  const privateFile = join(directory, "supported-private.json")
  writeFileSync(file, text)
  writeFileSync(privateFile, "{}\n")
  let receiptsFile
  if (receipts !== undefined) {
    receiptsFile = join(directory, "release-receipts.json")
    writeFileSync(receiptsFile, `${JSON.stringify(receipts, null, 2)}\n`)
  }
  return { file, privateFile, ...(receiptsFile === undefined ? {} : { receiptsFile }), cleanup: () => rmSync(directory, { recursive: true, force: true }) }
}

function matrix(rows: readonly (readonly string[])[], receipts?: readonly Record<string, unknown>[]): MatrixFile {
  return writeMatrixText(
    [
      "# Supported plugins",
      "",
      "## Data sources",
      "",
      `| ${SUPPORTED_HEADERS.join(" | ")} |`,
      "|---|---|---|---|---|---|---|---|---|---|",
      ...rows.map((row) => `| ${row.join(" | ")} |`),
      "",
    ].join("\n"),
    receipts,
  )
}

function matrixWithOtherTables(rows: readonly (readonly string[])[], receipts?: readonly Record<string, unknown>[]): MatrixFile {
  return writeMatrixText(
    [
      "# Supported plugins",
      "",
      "## Data sources",
      "",
      `| ${SUPPORTED_HEADERS.join(" | ")} |`,
      "|---|---|---|---|---|---|---|---|---|---|",
      ...rows.map((row) => `| ${row.join(" | ")} |`),
      "",
      "## Built on the company's MCP server",
      "| Plugin | Company | Company's MCP server | Mark |",
      "|---|---|---|---|",
      "| acme | Acme | none | **no server to build on**: our own code |",
      "",
      "## Not on the contract",
      "| Repository (today) | Why |",
      "|---|---|",
      "| `other-plugin` | not a plugin on this standard |",
      "",
    ].join("\n"),
    receipts,
  )
}

function privateList(entries: Readonly<Record<string, string>>): { readonly file: string; cleanup: () => void } {
  const directory = mkdtempSync(join(tmpdir(), "supported-v2-private-"))
  const file = join(directory, "supported-private.json")
  writeFileSync(file, `${JSON.stringify(entries, null, 2)}\n`)
  return { file, cleanup: () => rmSync(directory, { recursive: true, force: true }) }
}

function run(args: readonly string[], mock?: FetchMock): Promise<Run> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GITHUB_TOKEN: "not-a-real-ambient-token",
    GH_TOKEN: "not-a-real-ambient-gh-token",
  }
  return new Promise((done) => {
    execFile(process.execPath, mock === undefined ? [script, ...args] : [mock.file, ...args], { env }, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === "number" ? error.code : 1
      done({ code, stdout, stderr })
    })
  })
}

interface FetchMock {
  readonly file: string
  readonly cleanup: () => void
}

interface SyntheticFetchResponse {
  readonly path: string
  readonly headers: Readonly<Record<string, string>>
  readonly chunks: readonly Buffer[]
  readonly cancelFile: string
}

interface FetchMockOptions {
  readonly origins?: readonly string[] | undefined
  readonly synthetic?: SyntheticFetchResponse | undefined
}

/** Route the simulated default GitHub API and signed asset hosts to a local fixture without any real request. */
function fetchMock(
  target: string,
  allowedHosts: readonly string[] = ["api.github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"],
  options: FetchMockOptions = {},
): FetchMock {
  const directory = mkdtempSync(join(tmpdir(), "supported-v2-fetch-"))
  const file = join(directory, "mock.mjs")
  const origins = [...allowedHosts.map((host) => `https://${host}`), ...(options.origins ?? [])]
  const synthetic =
    options.synthetic === undefined
      ? null
      : {
          path: options.synthetic.path,
          headers: options.synthetic.headers,
          chunks: options.synthetic.chunks.map((chunk) => chunk.toString("base64")),
          cancelFile: options.synthetic.cancelFile,
        }
  const source = [
    'import { writeFileSync } from "node:fs"',
    "const realFetch = globalThis.fetch",
    `const target = new URL(${JSON.stringify(target)})`,
    `const allowedHosts = new Set(${JSON.stringify(allowedHosts)})`,
    `const allowedOrigins = new Set(${JSON.stringify(origins)})`,
    `const synthetic = ${JSON.stringify(synthetic)}`,
    "globalThis.fetch = async (input, init) => {",
    '  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url',
    "  const url = new URL(raw)",
    "  if (url.origin === target.origin) return realFetch(input, init)",
    '  const strictHost = url.protocol === "https:" && allowedHosts.has(url.hostname) && url.port === "" && url.username === "" && url.password === "" && url.hash === ""',
    '  const explicitOrigin = allowedOrigins.has(url.origin) && url.username === "" && url.password === "" && url.hash === ""',
    "  if (!strictHost && !explicitOrigin) {",
    '    throw new Error("test blocked an unexpected external request")',
    "  }",
    "  if (synthetic !== null && url.pathname === synthetic.path) {",
    "    let index = 0",
    "    const stream = new ReadableStream({",
    "      pull(controller) {",
    "        if (index >= synthetic.chunks.length) { controller.close(); return }",
    '        controller.enqueue(Uint8Array.from(Buffer.from(synthetic.chunks[index++], "base64")))',
    "      },",
    "      cancel() {",
    '        writeFileSync(synthetic.cancelFile, JSON.stringify({ index, cancelled: true }))',
    "      },",
    "    })",
    "    return new Response(stream, { status: 200, headers: synthetic.headers })",
    "  }",
    "  return realFetch(new URL(url.pathname + url.search, target), init)",
    "}",
    `await import(${JSON.stringify(pathToFileURL(script).href)})`,
  ].join("\n")
  writeFileSync(file, `${source}\n`)
  return { file, cleanup: () => rmSync(directory, { recursive: true, force: true }) }
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100 && !predicate(); attempt++) await new Promise((resolve) => setTimeout(resolve, 10))
}

function publishedArgs(copy: MatrixFile, api: string, authority?: AuthorityFixture, privateFile?: string, receiptsFile?: string | undefined): string[] {
  return [
    "--matrix",
    copy.file,
    "--private",
    privateFile ?? copy.privateFile,
    "--api",
    api,
    ...((receiptsFile ?? copy.receiptsFile) === undefined ? [] : ["--receipts", receiptsFile ?? copy.receiptsFile!]),
    ...(authority === undefined ? [] : ["--receipt-authority", authority.file, "--receipt-authority-id", AUTHORITY_ID]),
    "--as-of",
    AS_OF,
  ]
}

function captured(value: AuthorityFixture): { readonly input: string; readonly env: Record<string, string | undefined>; readonly cwd: string } {
  return JSON.parse(readFileSync(value.captureFile, "utf8")) as { readonly input: string; readonly env: Record<string, string | undefined>; readonly cwd: string }
}

describe("the published v2 gate", () => {
  test("passes a canonical published plugin release with full assets, verified presented receipt and current authority, never Latest", async () => {
    const server = buildServerFixture()
    const copy = matrix([cells], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    try {
      await withFakeGitHub(server, async (api, requests, requestHeaders) => {
        const answer = await run(publishedArgs(copy, api, authority))
        assert.equal(answer.code, 0, answer.stderr)
        assert.match(answer.stdout, /supported-v2-check: 1 rows match their manifests at their tags; 1 supported Releases match canonical manifest, sums, full asset digests and verified receipts/)
        assert.ok(requests.some((path) => path === `/repos/${SOURCE}/contents/package.json?ref=${COMMIT}`))
        assert.equal(requests.some((path) => path.includes("/releases/latest")), false)
        assert.ok(requestHeaders.every((headers) => headers.authorization === undefined))
        const query = JSON.parse(captured(authority).input) as Record<string, unknown>
        assert.equal(query["schema"], QUERY_SCHEMA)
        assert.equal(query["repository"], SOURCE)
        assert.equal(query["tag"], TAG)
        assert.equal(query["version"], VERSION)
        assert.equal(query["commit"], COMMIT)
        assert.equal(query["tag_object"], TAG_OBJECT)
        assert.equal(query["profile"], "plugin")
        assert.equal(query["manifest_sha256"], server.meta.receipt["manifest_sha256"])
        assert.equal(query["bundle_digest"], server.meta.receipt["bundle_digest"])
        assert.deepEqual(query["release"], { id: 77, tag: TAG, draft: false, prerelease: true, latest: false })
        assert.deepEqual(query["assets"], [...(server.meta.receipt["assets"] as readonly unknown[])].sort((left, right) => {
          const leftName = String((left as { name: string }).name)
          const rightName = String((right as { name: string }).name)
          return leftName < rightName ? -1 : leftName > rightName ? 1 : 0
        }))
        const environment = captured(authority).env
        assert.equal(environment["GITHUB_TOKEN"], undefined)
        assert.equal(environment["GH_TOKEN"], undefined)
      })
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("accepts the exact complete matrix beside non-plugin tables", async () => {
    const server = buildServerFixture()
    const copy = matrixWithOtherTables([cells], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    try {
      await withFakeGitHub(server, async (api) => {
        const answer = await run(publishedArgs(copy, api, authority))
        assert.equal(answer.code, 0, answer.stderr)
      })
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("rejects legacy tags and malformed beta aliases before any fetch", async () => {
    for (const bad of ["v0.0.1", "beta-v0.0.00", "0.0.01-beta", "beta-v0.0.0-beta"]) {
      const server = buildServerFixture()
      const changed = [...cells]
      changed[2] = bad
      const copy = matrix([changed], [server.meta.receipt])
      try {
        await withFakeGitHub(server, async (api, requests) => {
          const answer = await run(publishedArgs(copy, api))
          assert.equal(answer.code, 1, bad)
          assert.match(answer.stderr, /SUPPORTED\.tag: acme's Tag cell is .*not a beta-v0\.0\.N tag/)
          assert.deepEqual(requests, [])
        })
      } finally {
        copy.cleanup()
      }
    }
  })

  test("rejects lightweight, wrong-name and non-commit tags plus package identity and row mismatches", async () => {
    for (const [overrides, pattern] of [
      [{ tagRefType: "commit" }, /not an annotated tag object/],
      [{ annotatedTagName: "beta-v0.0.9" }, /tag object names/],
      [{ peeledType: "blob" }, /does not peel to a full commit OID/],
      [{ packageValue: { ...pkg, version: "0.0.1-beta" } }, /SUPPORTED\.version: acme's tag .*names patch 0/],
      [{ packageValue: { ...pkg, repository: { url: `https://github.com/${OWNER}/other-plugin` } } }, /SUPPORTED\.identity/],
      [{ packageValue: { ...pkg, repository: { url: `https://notgithub.com/${SOURCE}` } } }, /SUPPORTED\.identity/],
      [{ packageValue: { ...pkg, repository: { url: `https://github.com.evil.example/${SOURCE}` } } }, /SUPPORTED\.identity/],
      [{ packageValue: { ...pkg, repository: { url: `https://github.com/${SOURCE}?redirect=1` } } }, /SUPPORTED\.identity/],
      [{ packageValue: { ...pkg, repository: { url: `https://evil.example/https://github.com/${SOURCE}` } } }, /SUPPORTED\.identity/],
      [{ packageValue: { ...pkg, capabilities: { version: 1 } } }, /SUPPORTED\.manifest/],
    ] as const) {
      const server = buildServerFixture(overrides as Parameters<typeof build>[0])
      const copy = matrix([cells], [server.meta.receipt])
      const authority = receiptAuthority([server.meta.receipt])
      try {
        await withFakeGitHub(server, async (api) => {
          const answer = await run(publishedArgs(copy, api, authority))
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, pattern)
        })
      } finally {
        copy.cleanup()
        authority.cleanup()
      }
    }
    const server = buildServerFixture()
    const changed = [...cells]
    changed[7] = "2 min"
    const copy = matrix([changed], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    try {
      await withFakeGitHub(server, async (api) => {
        const answer = await run(publishedArgs(copy, api, authority))
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.row: acme's Suggested cadence is "2 min", but its manifest at beta-v0\.0\.0 makes "5 min"/)
      })
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("accepts canonical exact GitHub repository identities and rejects lookalike hosts and extra URL parts", async () => {
    for (const repositoryUrl of [`github:${SOURCE}`, `git+https://github.com/${SOURCE}.git`, `https://github.com/${SOURCE}`, `git@github.com:${SOURCE}.git`]) {
      const server = buildServerFixture({ packageValue: { ...pkg, repository: { url: repositoryUrl } } })
      const copy = matrix([cells], [server.meta.receipt])
      const authority = receiptAuthority([server.meta.receipt])
      try {
        await withFakeGitHub(server, async (api) => {
          const answer = await run(publishedArgs(copy, api, authority))
          assert.equal(answer.code, 0, `${repositoryUrl}: ${answer.stderr}`)
        })
      } finally {
        copy.cleanup()
        authority.cleanup()
      }
    }
  })

  test("rejects draft, non-prerelease, moved Release tag, non-canonical bytes, altered asset, altered sums and bad conformance", async () => {
    for (const [overrides, pattern] of [
      [{ releaseOverride: { draft: true } }, /is a draft, not a published prerelease/],
      [{ releaseOverride: { prerelease: false } }, /is not a prerelease/],
      [{ releaseOverride: { tag_name: "beta-v0.0.9" } }, /Release tag_name is/],
      [{ prettyManifest: true }, /canonical/],
      [{ tamperAsset: "coverage.json", tamperContent: "changed bytes\n" }, /SHA-256|SHA256SUMS/],
      [{ conformance: JSON.stringify({ command: "check", ok: false, findings: [] }) }, /conformance\.json at beta-v0\.0\.0 has "ok": false/],
    ] as const) {
      const server = buildServerFixture(overrides as Parameters<typeof build>[0])
      const copy = matrix([cells], [server.meta.receipt])
      const authority = receiptAuthority([server.meta.receipt])
      try {
        await withFakeGitHub(server, async (api) => {
          const answer = await run(publishedArgs(copy, api, authority))
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, pattern)
        })
      } finally {
        copy.cleanup()
        authority.cleanup()
      }
    }
  })

  test("rejects an asset download URL outside the configured API origin", async () => {
    const server = buildServerFixture()
    const copy = matrix([cells], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    try {
      await withFakeGitHub({ ...server, assetBase: "https://untrusted.invalid" }, async (api) => {
        const answer = await run(publishedArgs(copy, api, authority))
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /does not have the canonical Release asset API URL/)
        assert.equal(answer.stderr.includes("untrusted.invalid"), false)
      })
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("refuses redirects before any follow-up request on custom APIs, including asset redirects to signed hosts", async () => {
    const server = buildServerFixture()
    const hits: string[] = []
    const untrusted = createServer((request, response) => {
      hits.push(request.url ?? "")
      response.writeHead(200, { "content-type": "application/json" })
      response.end("{}")
    })
    await new Promise<void>((ready) => untrusted.listen(0, "127.0.0.1", ready))
    const address = untrusted.address()
    assert.ok(address !== null && typeof address === "object")
    const location = `http://127.0.0.1:${address.port}/escaped`
    const assetPath = `/repos/${SOURCE}/releases/assets/${server.ids.get("coverage.json")}`
    try {
      for (const path of [`/repos/${SOURCE}/contents/package.json`, assetPath]) {
        const copy = matrix([cells], [server.meta.receipt])
        const authority = receiptAuthority([server.meta.receipt])
        try {
          await withFakeGitHub({ ...server, redirects: { [path]: location } }, async (api, requests) => {
            const answer = await run(publishedArgs(copy, api, authority))
            assert.equal(answer.code, 1)
            assert.match(answer.stderr, /answered with a redirect; redirects are refused before any follow-up request/)
            assert.equal(hits.length, 0)
            assert.ok(requests.length > 0)
          })
        } finally {
          copy.cleanup()
          authority.cleanup()
        }
      }
      const copy = matrix([cells], [server.meta.receipt])
      const authority = receiptAuthority([server.meta.receipt])
      const signedPath = "/signed-should-not-be-requested?signature=SECRET_CUSTOM_SIGNED_URL"
      try {
        await withFakeGitHub({ ...server, redirects: { [assetPath]: `https://release-assets.githubusercontent.com${signedPath}` } }, async (api, requests) => {
          const mock = fetchMock(api, ["release-assets.githubusercontent.com", "objects.githubusercontent.com"])
          try {
            const answer = await run(publishedArgs(copy, api, authority), mock)
            assert.equal(answer.code, 1)
            assert.match(answer.stderr, /answered with a redirect; redirects are refused before any follow-up request/)
            assert.equal(answer.stderr.includes("SECRET_CUSTOM_SIGNED_URL"), false)
            assert.equal(requests.some((path) => path.includes("signed-should-not-be-requested")), false)
          } finally {
            mock.cleanup()
          }
        })
      } finally {
        copy.cleanup()
        authority.cleanup()
      }
    } finally {
      await new Promise<void>((closed) => untrusted.close(() => closed()))
    }
  })

  test("accepts signed multi-hop asset redirects on the default GitHub API with no auth or onward headers", async () => {
    const server = buildServerFixture()
    const copy = matrix([cells], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    try {
      await withFakeGitHub(
        {
          ...server,
          assetBase: "https://api.github.com",
          route: (url) => {
            const initial = new RegExp(`^/repos/${SOURCE}/releases/assets/(\\d+)$`).exec(url.pathname)
            const first = /^\/signed-one\/(\d+)$/.exec(url.pathname)
            const second = /^\/signed-two\/(\d+)$/.exec(url.pathname)
            const third = /^\/signed-three\/(\d+)$/.exec(url.pathname)
            if (initial !== null) {
              const id = Number(initial[1])
              if (bytesForAssetId(server, id) !== undefined) {
                return {
                  status: 302,
                  headers: {
                    location: `https://release-assets.githubusercontent.com/signed-one/${id}?signature=SECRET_POSITIVE_ONE`,
                    "x-onward-secret": "never-forward",
                  },
                }
              }
            }
            if (first !== null) {
              const id = Number(first[1])
              if (bytesForAssetId(server, id) !== undefined) {
                return {
                  status: 302,
                  headers: {
                    location: `https://objects.githubusercontent.com/signed-two/${id}?signature=SECRET_POSITIVE_TWO`,
                    "x-onward-secret": "never-forward",
                  },
                }
              }
            }
            if (second !== null) {
              const id = Number(second[1])
              if (bytesForAssetId(server, id) !== undefined) {
                return { status: 302, headers: { location: `https://release-assets.githubusercontent.com/signed-three/${id}?signature=SECRET_POSITIVE_THREE` } }
              }
            }
            if (third !== null) {
              const bytes = bytesForAssetId(server, Number(third[1]))
              if (bytes !== undefined) return { status: 200, type: "application/octet-stream", body: bytes }
            }
            return undefined
          },
        },
        async (api, requests, requestHeaders) => {
          const mock = fetchMock(api)
          try {
            const answer = await run(publishedArgs(copy, "https://api.github.com", authority), mock)
            assert.equal(answer.code, 0, answer.stderr)
            assert.match(answer.stdout, /supported-v2-check: 1 rows match their manifests at their tags; 1 supported Releases match canonical manifest, sums, full asset digests and verified receipts/)
            for (const prefix of ["/signed-one/", "/signed-two/", "/signed-three/"]) {
              assert.ok(requests.some((request) => request.startsWith(prefix)), prefix)
            }
            assert.equal(requests.some((path) => path.includes("/releases/latest")), false)
            for (const headers of requestHeaders) {
              assert.equal(headers.authorization, undefined)
              assert.equal(headers.cookie, undefined)
              assert.equal(headers["proxy-authorization"], undefined)
              assert.equal(headers.referer, undefined)
              assert.equal(headers["x-onward-secret"], undefined)
            }
            const signedHeaders = requestHeaders.filter((_, index) => requests[index]?.startsWith("/signed-"))
            assert.ok(signedHeaders.length > 0)
            assert.ok(signedHeaders.every((headers) => headers.accept === "application/octet-stream"))
            const query = captured(authority).input
            assert.match(query, new RegExp(server.meta.receipt["bundle_digest"] as string))
          } finally {
            mock.cleanup()
          }
        },
      )
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("accepts 301, 303, 307 and 308 signed asset redirects", async () => {
    const server = buildServerFixture()
    const copy = matrix([cells], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    try {
      await withFakeGitHub(
        {
          ...server,
          assetBase: "https://api.github.com",
          route: (url) => {
            const initial = new RegExp(`^/repos/${SOURCE}/releases/assets/(\\d+)$`).exec(url.pathname)
            if (initial !== null) {
              const id = Number(initial[1])
              if (bytesForAssetId(server, id) !== undefined) {
                const statuses = [301, 303, 307, 308]
                const status = statuses[id % statuses.length]!
                return { status, headers: { location: `https://release-assets.githubusercontent.com/status-${status}/${id}?signature=SECRET_STATUS_${status}` } }
              }
            }
            const redirected = /^\/status-(301|303|307|308)\/(\d+)$/.exec(url.pathname)
            if (redirected !== null) {
              const bytes = bytesForAssetId(server, Number(redirected[2]))
              if (bytes !== undefined) return { status: 200, type: "application/octet-stream", body: bytes }
            }
            return undefined
          },
        },
        async (api, requests) => {
          const mock = fetchMock(api)
          try {
            const answer = await run(publishedArgs(copy, "https://api.github.com", authority), mock)
            assert.equal(answer.code, 0, answer.stderr)
            for (const status of [301, 303, 307, 308]) {
              assert.ok(requests.some((path) => path.startsWith(`/status-${status}/`)), `status ${status}`)
            }
            assert.equal(answer.stderr.includes("SECRET_STATUS_"), false)
          } finally {
            mock.cleanup()
          }
        },
      )
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("follows signed redirects only on the normalized default GitHub API origin", async () => {
    const variants: readonly [string, string][] = [
      ["lookalike host", "https://api.github.com.evil.example"],
      ["trailing dot host", "https://api.github.com."],
      ["plain http", "http://api.github.com"],
      ["non-default port", "https://api.github.com:444"],
      ["path prefix", "https://api.github.com/prefix"],
      ["query", "https://api.github.com/?query=1"],
      ["fragment", "https://api.github.com/#hash"],
    ]
    for (const [label, variant] of variants) {
      const server = buildServerFixture()
      const copy = matrix([cells], [server.meta.receipt])
      const authority = receiptAuthority([server.meta.receipt])
      const base = new URL(variant).origin
      try {
        await withFakeGitHub(
          {
            ...server,
            assetBase: base,
            route: (url) => {
              if (url.pathname.startsWith(`/repos/${SOURCE}/releases/assets/`)) {
                return { status: 302, headers: { location: "https://release-assets.githubusercontent.com/signed-variant?signature=SECRET_VARIANT" } }
              }
              if (url.pathname === "/signed-variant") return { status: 200, type: "application/octet-stream", body: Buffer.from("must not be reached\n") }
              return undefined
            },
          },
          async (api, requests) => {
            const mock = fetchMock(api, [], { origins: [base] })
            try {
              const answer = await run(publishedArgs(copy, variant, authority), mock)
              assert.equal(answer.code, 1, label)
              assert.match(answer.stderr, /answered with a redirect; redirects are refused before any follow-up request/, label)
              assert.equal(answer.stderr.includes("SECRET_VARIANT"), false, label)
              assert.equal(requests.some((path) => path.startsWith("/signed-variant")), false, label)
            } finally {
              mock.cleanup()
            }
          },
        )
      } finally {
        copy.cleanup()
        authority.cleanup()
      }
    }
  })

  test("refuses unsafe signed asset redirect targets, statuses and missing locations without following them or printing URLs", { timeout: 30_000 }, async () => {
    const secret = "SECRET_SIGNED_BOUNDARY"
    const signedAllowed = `https://release-assets.githubusercontent.com/signed-should-not?signature=${secret}`
    const badLocations: readonly [string, string][] = [
      ["plain http", `http://release-assets.githubusercontent.com/signed-should-not?signature=${secret}`],
      ["host suffix", `https://release-assets.githubusercontent.com.evil.example/signed-should-not?signature=${secret}`],
      ["objects host suffix", `https://objects.githubusercontent.com.evil.example/signed-should-not?signature=${secret}`],
      ["host prefix", `https://evil-release-assets.githubusercontent.com/signed-should-not?signature=${secret}`],
      ["trailing dot", `https://release-assets.githubusercontent.com./signed-should-not?signature=${secret}`],
      ["other host", `https://github.com/signed-should-not?signature=${secret}`],
      ["api host", `https://api.github.com/repos/${SOURCE}/releases/assets/1?signature=${secret}`],
      ["userinfo", `https://user:pass@release-assets.githubusercontent.com/signed-should-not?signature=${secret}`],
      ["userinfo at", `https://release-assets.githubusercontent.com@evil.example/signed-should-not?signature=${secret}`],
      ["weird port", `https://release-assets.githubusercontent.com:444/signed-should-not?signature=${secret}`],
      ["explicit default port", `https://release-assets.githubusercontent.com:443/signed-should-not?signature=${secret}`],
      ["ipv6 literal", `https://[::1]/signed-should-not?signature=${secret}`],
      ["fragment", `https://release-assets.githubusercontent.com/signed-should-not?signature=${secret}#fragment`],
      ["empty fragment", `https://release-assets.githubusercontent.com/signed-should-not?signature=${secret}#`],
      ["relative", `/signed-should-not?signature=${secret}`],
      ["protocol relative", `//release-assets.githubusercontent.com/signed-should-not?signature=${secret}`],
      ["backslash", `https://release-assets.githubusercontent.com/signed-should-not\\evil?signature=${secret}`],
    ]
    const runBoundary = async (route: (url: URL) => FakeRouteResponse | undefined, pattern: RegExp): Promise<string[]> => {
      const server = buildServerFixture()
      const copy = matrix([cells], [server.meta.receipt])
      const authority = receiptAuthority([server.meta.receipt])
      let seen: string[] = []
      try {
        await withFakeGitHub({ ...server, assetBase: "https://api.github.com", route }, async (api, requests) => {
          const mock = fetchMock(api)
          try {
            const answer = await run(publishedArgs(copy, "https://api.github.com", authority), mock)
            assert.equal(answer.code, 1)
            assert.match(answer.stderr, pattern)
            assert.equal(answer.stderr.includes(secret), false)
            assert.equal(answer.stderr.includes("test blocked an unexpected external request"), false)
            assert.equal(requests.some((path) => path.includes("signed-should-not")), false)
            seen = requests
          } finally {
            mock.cleanup()
          }
        })
      } finally {
        copy.cleanup()
        authority.cleanup()
      }
      return seen
    }
    const locationRoute = (location: string | undefined, status: number, extraHeaders: Readonly<Record<string, string>> = {}) => (url: URL): FakeRouteResponse | undefined => {
      if (!url.pathname.startsWith(`/repos/${SOURCE}/releases/assets/`)) return undefined
      return { status, headers: { ...(location === undefined ? {} : { location }), ...extraHeaders } }
    }
    for (const [label, location] of badLocations) {
      const requests = await runBoundary(locationRoute(location, 302), /answered with a redirect outside the allowed signed asset hosts/)
      assert.ok(requests.length > 0, label)
    }
    await runBoundary(locationRoute(undefined, 302), /answered with a redirect outside the allowed signed asset hosts/)
    await runBoundary(locationRoute("", 302), /answered with a redirect outside the allowed signed asset hosts/)
    await runBoundary(locationRoute(signedAllowed, 304), /answered with an unsupported redirect status/)
    await runBoundary(locationRoute(signedAllowed, 300), /answered with an unsupported redirect status/)
  })

  test("allows at most three signed asset redirects and refuses a fourth before following it", async () => {
    const server = buildServerFixture()
    const copy = matrix([cells], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    try {
      await withFakeGitHub(
        {
          ...server,
          assetBase: "https://api.github.com",
          route: (url) => {
            const initial = new RegExp(`^/repos/${SOURCE}/releases/assets/(\\d+)$`).exec(url.pathname)
            const hop = /^\/chain-(one|two|three|four)\/(\d+)$/.exec(url.pathname)
            if (initial !== null && bytesForAssetId(server, Number(initial[1])) !== undefined) {
              return { status: 302, headers: { location: `https://release-assets.githubusercontent.com/chain-one/${initial[1]}?signature=SECRET_CHAIN_ONE` } }
            }
            if (hop?.[1] === "one") return { status: 302, headers: { location: `https://objects.githubusercontent.com/chain-two/${hop[2]}?signature=SECRET_CHAIN_TWO` } }
            if (hop?.[1] === "two") return { status: 302, headers: { location: `https://release-assets.githubusercontent.com/chain-three/${hop[2]}?signature=SECRET_CHAIN_THREE` } }
            if (hop?.[1] === "three") return { status: 302, headers: { location: `https://objects.githubusercontent.com/chain-four/${hop[2]}?signature=SECRET_CHAIN_FOUR` } }
            if (hop?.[1] === "four") return { status: 200, type: "application/octet-stream", body: Buffer.from("must not be reached\n") }
            return undefined
          },
        },
        async (api, requests) => {
          const mock = fetchMock(api)
          try {
            const answer = await run(publishedArgs(copy, "https://api.github.com", authority), mock)
            assert.equal(answer.code, 1)
            assert.match(answer.stderr, /answered with more than 3 redirects/)
            assert.equal(answer.stderr.includes("SECRET_CHAIN_FOUR"), false)
            assert.ok(requests.some((path) => path.startsWith("/chain-three/")))
            assert.equal(requests.some((path) => path.startsWith("/chain-four/")), false)
          } finally {
            mock.cleanup()
          }
        },
      )
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("keeps JSON API requests no-redirect on the default GitHub API and never leaks signed URLs from asset errors", async () => {
    const secret = "SECRET_ERROR_SIGNED_URL"
    const jsonPaths = [
      `/repos/${SOURCE}/git/ref/tags/${encodeURIComponent(TAG)}`,
      `/repos/${SOURCE}/git/tags/${TAG_OBJECT}`,
      `/repos/${SOURCE}/contents/package.json`,
      `/repos/${SOURCE}/releases/tags/${encodeURIComponent(TAG)}`,
    ]
    for (const jsonPath of jsonPaths) {
      const server = buildServerFixture()
      const copy = matrix([cells], [server.meta.receipt])
      const authority = receiptAuthority([server.meta.receipt])
      try {
        await withFakeGitHub(
          {
            ...server,
            assetBase: "https://api.github.com",
            route: (url) => {
              if (url.pathname !== jsonPath) return undefined
              return { status: 302, headers: { location: `https://release-assets.githubusercontent.com/signed-should-not?signature=${secret}` } }
            },
          },
          async (api, requests) => {
            const mock = fetchMock(api)
            try {
              const answer = await run(publishedArgs(copy, "https://api.github.com", authority), mock)
              assert.equal(answer.code, 1)
              assert.match(answer.stderr, /answered with a redirect; redirects are refused before any follow-up request/)
              assert.equal(answer.stderr.includes(secret), false)
              assert.equal(requests.some((path) => path.includes("signed-should-not")), false)
            } finally {
              mock.cleanup()
            }
          },
        )
      } finally {
        copy.cleanup()
        authority.cleanup()
      }
    }
    const server = buildServerFixture()
    const copy = matrix([cells], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    try {
      await withFakeGitHub(
        {
          ...server,
          assetBase: "https://api.github.com",
          route: (url) => {
            if (url.pathname.startsWith(`/repos/${SOURCE}/releases/assets/`)) {
              return { status: 302, headers: { location: `https://release-assets.githubusercontent.com/signed-should-not?signature=${secret}` } }
            }
            if (url.pathname === "/signed-should-not") {
              return { status: 404, headers: { "x-signed-url": `https://release-assets.githubusercontent.com/signed-should-not?signature=${secret}` }, body: JSON.stringify({ message: "Not Found" }) }
            }
            return undefined
          },
        },
        async (api, requests) => {
          const mock = fetchMock(api)
          try {
            const answer = await run(publishedArgs(copy, "https://api.github.com", authority), mock)
            assert.equal(answer.code, 1)
            assert.match(answer.stderr, /answered 404\. Next step/)
            assert.equal(answer.stderr.includes(secret), false)
            assert.equal(answer.stderr.includes("release-assets.githubusercontent.com"), false)
            assert.ok(requests.some((path) => path.includes("signed-should-not")))
          } finally {
            mock.cleanup()
          }
        },
      )
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("reports only numeric HTTP status, wraps transport errors without URLs, and ignores untrusted reason phrases", async () => {
    const secret = "SECRET_REASON_PHRASE_URL"
    const server = buildServerFixture()
    const copy = matrix([cells], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    try {
      await withFakeGitHub(
        {
          ...server,
          route: (url) =>
            url.pathname === `/repos/${SOURCE}/releases/tags/${encodeURIComponent(TAG)}`
              ? { status: 404, statusText: `Not Found https://release-assets.githubusercontent.com/signed?signature=${secret}`, body: "{}" }
              : undefined,
        },
        async (api) => {
          const answer = await run(publishedArgs(copy, api, authority))
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, /answered 404\. Next step/)
          assert.equal(answer.stderr.includes(secret), false)
          assert.equal(answer.stderr.includes("Not Found"), false)
        },
      )
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
    const assetServer = buildServerFixture()
    const assetCopy = matrix([cells], [assetServer.meta.receipt])
    const assetAuthority = receiptAuthority([assetServer.meta.receipt])
    try {
      await withFakeGitHub(
        {
          ...assetServer,
          assetBase: "https://api.github.com",
          route: (url) => {
            if (url.pathname.startsWith(`/repos/${SOURCE}/releases/assets/`)) {
              return { status: 302, headers: { location: `https://release-assets.githubusercontent.com/signed-status?signature=${secret}` } }
            }
            if (url.pathname === "/signed-status") {
              return { status: 503, statusText: `Unavailable https://release-assets.githubusercontent.com/signed-status?signature=${secret}`, body: "unavailable" }
            }
            return undefined
          },
        },
        async (api) => {
          const mock = fetchMock(api)
          try {
            const answer = await run(publishedArgs(assetCopy, "https://api.github.com", assetAuthority), mock)
            assert.equal(answer.code, 1)
            assert.match(answer.stderr, /answered 503\. Next step/)
            assert.equal(answer.stderr.includes(secret), false)
            assert.equal(answer.stderr.includes("Unavailable"), false)
          } finally {
            mock.cleanup()
          }
        },
      )
    } finally {
      assetCopy.cleanup()
      assetAuthority.cleanup()
    }
    const unreachable = createServer(() => {})
    await new Promise<void>((ready) => unreachable.listen(0, "127.0.0.1", ready))
    const address = unreachable.address()
    assert.ok(address !== null && typeof address === "object")
    const api = `http://127.0.0.1:${address.port}`
    await new Promise<void>((closed) => unreachable.close(() => closed()))
    const closedCopy = matrix([cells], [server.meta.receipt])
    try {
      const answer = await run(publishedArgs(closedCopy, api))
      assert.equal(answer.code, 1)
      assert.match(answer.stderr, /could not be fetched/)
      assert.equal(answer.stderr.includes(api), false)
      assert.equal(answer.stderr.includes("SECRET"), false)
    } finally {
      closedCopy.cleanup()
    }
  })

  test("binds every asset to its unique safe id and canonical API URL and requires exact size and sha256 metadata", { timeout: 30_000 }, async () => {
    const duplicateId = buildServerFixture().ids.get("SHA256SUMS")!
    const cases: readonly [string, (asset: FakeAsset, wire: Record<string, unknown>) => Record<string, unknown>, RegExp][] = [
      ["url query", (_, wire) => ({ ...wire, url: `${String(wire["url"])}?download=1` }), /does not have the canonical Release asset API URL/],
      ["url fragment", (_, wire) => ({ ...wire, url: `${String(wire["url"])}#fragment` }), /does not have the canonical Release asset API URL/],
      ["url trailing slash", (_, wire) => ({ ...wire, url: `${String(wire["url"])}/` }), /does not have the canonical Release asset API URL/],
      ["url other id", (asset, wire) => ({ ...wire, url: String(wire["url"]).replace(/\/releases\/assets\/\d+$/, `/releases/assets/${asset.id + 100}`) }), /does not have the canonical Release asset API URL/],
      ["url browser download", (_, wire) => ({ ...wire, url: `https://github.com/${SOURCE}/releases/download/${TAG}/coverage.json` }), /does not have the canonical Release asset API URL/],
      ["url relative", (asset, wire) => ({ ...wire, url: `/repos/${SOURCE}/releases/assets/${asset.id}` }), /does not have the canonical Release asset API URL/],
      ["url wrong scheme", (_, wire) => ({ ...wire, url: String(wire["url"]).replace(/^http:/, "https:") }), /does not have the canonical Release asset API URL/],
      ["url missing with browser fallback", (_, wire) => {
        const changed: Record<string, unknown> = { ...wire, browser_download_url: `https://github.com/${SOURCE}/releases/download/${TAG}/coverage.json` }
        delete changed["url"]
        return changed
      }, /does not have the canonical Release asset API URL/],
      ["id missing", (_, wire) => {
        const changed = { ...wire }
        delete changed["id"]
        return changed
      }, /missing, unsafe or duplicate release asset id/],
      ["id zero", (_, wire) => ({ ...wire, id: 0 }), /missing, unsafe or duplicate release asset id/],
      ["id negative", (_, wire) => ({ ...wire, id: -1 }), /missing, unsafe or duplicate release asset id/],
      ["id fractional", (_, wire) => ({ ...wire, id: 1.5 }), /missing, unsafe or duplicate release asset id/],
      ["id string", (_, wire) => ({ ...wire, id: "1" }), /missing, unsafe or duplicate release asset id/],
      ["id unsafe", (_, wire) => ({ ...wire, id: Number.MAX_SAFE_INTEGER + 1 }), /missing, unsafe or duplicate release asset id/],
      ["id duplicate", (asset, wire) => ({ ...wire, id: duplicateId, url: String(wire["url"]).replace(/\/releases\/assets\/\d+$/, `/releases/assets/${duplicateId}`) }), /missing, unsafe or duplicate release asset id/],
      ["size missing", (_, wire) => {
        const changed = { ...wire }
        delete changed["size"]
        return changed
      }, /no positive safe integer size/],
      ["size zero", (_, wire) => ({ ...wire, size: 0 }), /no positive safe integer size/],
      ["size negative", (_, wire) => ({ ...wire, size: -1 }), /no positive safe integer size/],
      ["size fractional", (_, wire) => ({ ...wire, size: 1.5 }), /no positive safe integer size/],
      ["size string", (_, wire) => ({ ...wire, size: "5" }), /no positive safe integer size/],
      ["size unsafe", (_, wire) => ({ ...wire, size: Number.MAX_SAFE_INTEGER + 1 }), /no positive safe integer size/],
      ["size above cap", (_, wire) => ({ ...wire, size: MAX_ASSET_BYTES + 1 }), /exceeds the \d+-byte asset cap/],
      ["size mismatch", (asset, wire) => ({ ...wire, size: asset.size + 1 }), /is \d+ bytes, and the Release API says/],
      ["digest missing", (_, wire) => {
        const changed = { ...wire }
        delete changed["digest"]
        return changed
      }, /no canonical sha256: digest/],
      ["digest null", (_, wire) => ({ ...wire, digest: null }), /no canonical sha256: digest/],
      ["digest uppercase prefix", (asset, wire) => ({ ...wire, digest: `SHA256:${asset.digest.slice("sha256:".length)}` }), /no canonical sha256: digest/],
      ["digest uppercase hex", (asset, wire) => ({ ...wire, digest: `sha256:${asset.digest.slice("sha256:".length).toUpperCase()}` }), /no canonical sha256: digest/],
      ["digest short", (_, wire) => ({ ...wire, digest: "sha256:abc" }), /no canonical sha256: digest/],
      ["digest no prefix", (asset, wire) => ({ ...wire, digest: asset.digest.slice("sha256:".length) }), /no canonical sha256: digest/],
      ["digest mismatch", (asset, wire) => ({ ...wire, digest: `sha256:${"0".repeat(64)}` === asset.digest ? `sha256:${"1".repeat(64)}` : `sha256:${"0".repeat(64)}` }), /differs from the downloaded SHA-256/],
    ]
    for (const [label, mutate, pattern] of cases) {
      const server = buildServerFixture()
      const copy = matrix([cells], [server.meta.receipt])
      const authority = receiptAuthority([server.meta.receipt])
      try {
        await withFakeGitHub(
          {
            ...server,
            assetOverride: (asset) => {
              const wire = assetWire(asset)
              if (asset.name !== "coverage.json") return wire
              return mutate(asset, wire)
            },
          },
          async (api, requests) => {
            const mock = fetchMock(api, [])
            try {
              const answer = await run(publishedArgs(copy, api, authority), mock)
              assert.equal(answer.code, 1, label)
              assert.match(answer.stderr, pattern, label)
              assert.equal(answer.stderr.includes("test blocked an unexpected external request"), false, label)
              assert.ok(requests.length > 0, label)
            } finally {
              mock.cleanup()
            }
          },
        )
      } finally {
        copy.cleanup()
        authority.cleanup()
      }
    }
  })

  test("stops before fetching an asset whose id duplicates an earlier asset id", async () => {
    const server = buildServerFixture()
    const duplicateId = server.ids.get("evaluation.json")!
    const copy = matrix([cells], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    try {
      await withFakeGitHub(
        {
          ...server,
          assetOverride: (asset) => {
            const wire = assetWire(asset)
            if (asset.name !== "coverage.json") return wire
            return {
              ...wire,
              id: duplicateId,
              url: String(wire["url"]).replace(/\/releases\/assets\/\d+$/, `/releases/assets/${duplicateId}`),
            }
          },
        },
        async (api, requests) => {
          const answer = await run(publishedArgs(copy, api, authority))
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, /missing, unsafe or duplicate release asset id/)
          assert.equal(requests.some((path) => path.includes("/releases/assets/")), false)
        },
      )
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("rejects oversized Content-Length before reading and cancels the response body", async () => {
    for (const mode of ["hard cap", "asset size"] as const) {
      const server = buildServerFixture()
      const coverageSize = server.built.fixture.assets.get("coverage.json")!.length
      const coveragePath = `/repos/${SOURCE}/releases/assets/${server.ids.get("coverage.json")}`
      const copy = matrix([cells], [server.meta.receipt])
      const authority = receiptAuthority([server.meta.receipt])
      let closed = false
      const declared = mode === "hard cap" ? MAX_ASSET_BYTES + 1 : coverageSize + 1
      try {
        await withFakeGitHub(
          {
            ...server,
            route: (url) => {
              if (url.pathname !== coveragePath) return undefined
              return {
                status: 200,
                type: "application/octet-stream",
                headers: { "content-length": String(declared) },
                stream: (response) => {
                  const timer = setTimeout(() => {
                    try {
                      response.end()
                    } catch {
                      // The client already cancelled the response.
                    }
                  }, 2000)
                  timer.unref()
                  response.on("error", () => {})
                  response.on("close", () => {
                    closed = true
                    clearTimeout(timer)
                  })
                },
              }
            },
          },
          async (api) => {
            const answer = await run(publishedArgs(copy, api, authority))
            assert.equal(answer.code, 1, mode)
            assert.match(answer.stderr, /declared an oversized or invalid Content-Length/, mode)
            await waitFor(() => closed)
            assert.equal(closed, true, mode)
          },
        )
      } finally {
        copy.cleanup()
        authority.cleanup()
      }
    }
  })

  test("aborts a chunked stream as soon as it exceeds the asset byte limit", async () => {
    const server = buildServerFixture()
    const coverageSize = server.built.fixture.assets.get("coverage.json")!.length
    const coveragePath = `/repos/${SOURCE}/releases/assets/${server.ids.get("coverage.json")}`
    const copy = matrix([cells], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    let closed = false
    try {
      await withFakeGitHub(
        {
          ...server,
          route: (url) => {
            if (url.pathname !== coveragePath) return undefined
            return {
              status: 200,
              type: "application/octet-stream",
              stream: (response) => {
                const timer = setTimeout(() => {
                  try {
                    response.end()
                  } catch {
                    // The client already cancelled the response.
                  }
                }, 2000)
                timer.unref()
                response.on("error", () => {})
                response.on("close", () => {
                  closed = true
                  clearTimeout(timer)
                })
                response.write(Buffer.alloc(coverageSize + 1, 0x61))
              },
            }
          },
        },
        async (api) => {
          const answer = await run(publishedArgs(copy, api, authority))
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, /exceeded the permitted asset byte limit/)
          await waitFor(() => closed)
          assert.equal(closed, true)
        },
      )
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("aborts a response whose lying Content-Length hides an over-limit body stream", async () => {
    const server = buildServerFixture()
    const coverageSize = server.built.fixture.assets.get("coverage.json")!.length
    const coverageId = server.ids.get("coverage.json")!
    const copy = matrix([cells], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    const cancelFile = join(dirname(copy.file), "cancel.json")
    try {
      await withFakeGitHub(
        {
          ...server,
          assetBase: "https://api.github.com",
          route: (url) => {
            if (url.pathname === `/repos/${SOURCE}/releases/assets/${coverageId}`) {
              return { status: 302, headers: { location: "https://release-assets.githubusercontent.com/synthetic-cap?signature=SECRET_LYING_LENGTH" } }
            }
            return undefined
          },
        },
        async (api) => {
          const mock = fetchMock(api, ["api.github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"], {
            synthetic: {
              path: "/synthetic-cap",
              headers: { "content-type": "application/octet-stream", "content-length": String(coverageSize) },
              chunks: [Buffer.alloc(coverageSize + 1, 0x61), Buffer.alloc(1, 0x62)],
              cancelFile,
            },
          })
          try {
            const answer = await run(publishedArgs(copy, "https://api.github.com", authority), mock)
            assert.equal(answer.code, 1)
            assert.match(answer.stderr, /exceeded the permitted asset byte limit/)
            assert.equal(answer.stderr.includes("SECRET_LYING_LENGTH"), false)
            const marker = JSON.parse(readFileSync(cancelFile, "utf8")) as { readonly cancelled: boolean; readonly index: number }
            assert.equal(marker.cancelled, true)
            assert.ok(marker.index >= 1)
          } finally {
            mock.cleanup()
          }
        },
      )
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("rejects a truncated last supported row with both outer pipes missing before any fetch", async () => {
    const server = buildServerFixture()
    const header = `| ${SUPPORTED_HEADERS.join(" | ")} |`
    const separator = "|---|---|---|---|---|---|---|---|---|---|"
    const copy = writeMatrixText([header, separator, `| ${cells.join(" | ")} |`, cells.join(" | "), ""].join("\n"), [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    try {
      await withFakeGitHub(server, async (api, requests) => {
        const answer = await run(publishedArgs(copy, api, authority))
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /line 4 is a malformed table row: it is missing its leading and trailing pipes/)
        assert.deepEqual(requests, [])
      })
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("rejects missing, stale, quarantined and retracted presented receipts and duplicate identity rows", async () => {
    const server = buildServerFixture()
    const receipt = server.meta.receipt
    const shiftedReceipt = {
      ...receipt,
      assets: (receipt["assets"] as { readonly id: number }[]).map((asset, index) => (index === 0 ? { ...asset, id: asset.id + 1000 } : asset)),
    }
    for (const [receipts, pattern] of [
      [undefined, /SUPPORTED\.receipt: acme's publication receipt .*missing/],
      [[{ ...receipt, state: "quarantined" }], /only a verified|quarantined/],
      [[{ ...receipt, state: "retracted" }], /only a verified|retracted/],
      [[{ ...receipt, commit: "3".repeat(40) }], /mismatched commit|stale/],
      [[{ ...receipt, manifest_sha256: "0".repeat(64) }], /does not match the release\.json|mismatched manifest digest/],
      [[shiftedReceipt], /receipt asset .* id .*not the fetched Release asset id/],
      [[receipt, receipt], /collide|duplicate receipt/],
    ] as const) {
      const copy = matrix([cells], receipts)
      const presented = receipts?.[0] as Record<string, unknown> | undefined
      const authority = receiptAuthority([presented ?? receipt])
      try {
        await withFakeGitHub(server, async (api) => {
          const answer = await run(publishedArgs(copy, api, authority))
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, pattern)
        })
      } finally {
        copy.cleanup()
        authority.cleanup()
      }
    }
    const copy = matrix([cells, cells], [receipt])
    const authority = receiptAuthority([receipt])
    try {
      await withFakeGitHub(server, async (api) => {
        const answer = await run(publishedArgs(copy, api, authority))
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.identity: acme's row repeats the plugin name/)
      })
    } finally {
      copy.cleanup()
      authority.cleanup()
    }
  })

  test("rejects a private beta claim and never exempts it, while a planned private row stays exempt", async () => {
    const server = buildServerFixture()
    const copy = matrix([cells], [server.meta.receipt])
    const authority = receiptAuthority([server.meta.receipt])
    const exempt = privateList({ [REPOSITORY]: "the test repository is private" })
    try {
      await withFakeGitHub(server, async (api, requests) => {
        const answer = await run(publishedArgs(copy, api, authority, exempt.file))
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /SUPPORTED\.private: acme's repository acme-plugin is listed as private, but a private exemption cannot cover a supported beta claim/)
        assert.ok(requests.length > 0)
      })
    } finally {
      copy.cleanup()
      authority.cleanup()
      exempt.cleanup()
    }
    const plannedCopy = matrix([plannedCells])
    const plannedExempt = privateList({ [REPOSITORY]: "the test repository is private" })
    try {
      const answer = await run(["--matrix", plannedCopy.file, "--private", plannedExempt.file, "--api", "http://127.0.0.1:9", "--as-of", AS_OF])
      assert.equal(answer.code, 0, answer.stderr)
      assert.match(answer.stderr, /SUPPORTED\.private: acme's repository acme-plugin is exempt: the test repository is private/)
    } finally {
      plannedCopy.cleanup()
      plannedExempt.cleanup()
    }
  })

  test("rejects malformed, truncated, ambiguous and identity-less matrix rows before any fetch", async () => {
    const header = `| ${SUPPORTED_HEADERS.join(" | ")} |`
    const separator = "|---|---|---|---|---|---|---|---|---|---|"
    const row = `| ${cells.join(" | ")} |`
    const alteredHeader = [...SUPPORTED_HEADERS]
    alteredHeader[2] = "Tags"
    const shortHeader = SUPPORTED_HEADERS.slice(0, 9)
    const emptyPlugin = ["", ...cells.slice(1)]
    const emptyRepository = [cells[0], "", ...cells.slice(2)]
    const emptyTag = [cells[0], cells[1], "", ...cells.slice(3)]
    const cases: readonly [string, RegExp][] = [
      [[header.replace(/\|$/, ""), separator, row, ""].join("\n"), /missing its trailing pipe/],
      [[header, separator, row.replace(/\|$/, ""), ""].join("\n"), /missing its trailing pipe/],
      [[header, separator, row.replace(/^\|/, ""), ""].join("\n"), /missing its leading pipe/],
      [[header, separator, row.replace(/^\|/, "").replace(/\|$/, ""), ""].join("\n"), /missing its leading and trailing pipes/],
      [[header, separator, `| ${cells.slice(0, 9).join(" | ")} |`, ""].join("\n"), /malformed plugin row: it has 9 cells/],
      [[header, separator, `| ${[...cells, "extra"].join(" | ")} |`, ""].join("\n"), /malformed plugin row: it has 11 cells/],
      [[`| ${alteredHeader.join(" | ")} |`, separator, row, ""].join("\n"), /ambiguous table header/],
      [[`| ${shortHeader.join(" | ")} |`, "|---|---|---|---|---|---|---|---|---|", row, ""].join("\n"), /ambiguous table header/],
      [[header, row, ""].join("\n"), /not a valid separator row/],
      [[header, separator, "|---|---|---|---|---|---|---|---|---|---|", row, ""].join("\n"), /unexpected separator row/],
      [[header, separator, header, row, ""].join("\n"), /repeats or shadows the plugin table header/],
      [[header, separator, `| ${emptyPlugin.join(" | ")} |`, ""].join("\n"), /omits the required Plugin identity/],
      [[header, separator, `| ${emptyRepository.join(" | ")} |`, ""].join("\n"), /omits the required Repository identity/],
      [[header, separator, `| ${emptyTag.join(" | ")} |`, ""].join("\n"), /omits the required Tag identity/],
      [[header, separator, row, "", "| Repository (today) | Why |", "|---|---|", "| only-one-cell |", ""].join("\n"), /malformed table row: it has 1 cells/],
    ]
    for (const [text, pattern] of cases) {
      const copy = writeMatrixText(text)
      try {
        const answer = await run(["--matrix", copy.file, "--private", copy.privateFile, "--api", "http://127.0.0.1:9", "--as-of", AS_OF])
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, pattern)
      } finally {
        copy.cleanup()
      }
    }
    const upper = [...cells]
    upper[1] = "`Acme_Plugin`"
    const copy = matrix([upper])
    try {
      const answer = await run(["--matrix", copy.file, "--private", copy.privateFile, "--api", "http://127.0.0.1:9", "--as-of", AS_OF])
      assert.equal(answer.code, 1)
      assert.match(answer.stderr, /SUPPORTED\.identity: acme's repository component "Acme_Plugin" is not a canonical lowercase repository name/)
    } finally {
      copy.cleanup()
    }
  })
})

describe("the current receipt authority", () => {
  test("fails closed without an independently bound authority even when a presented receipt is present", async () => {
    const server = buildServerFixture()
    const copy = matrix([cells], [server.meta.receipt])
    try {
      await withFakeGitHub(server, async (api) => {
        const answer = await run(publishedArgs(copy, api, undefined))
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /static presented receipts alone do not prove current verified unretracted state and no independently bound receipt authority is configured/)
        const partial = await run(["--matrix", copy.file, "--private", copy.privateFile, "--api", api, "--receipts", copy.receiptsFile!, "--receipt-authority", join(root, "authority.mjs"), "--as-of", AS_OF])
        assert.equal(partial.code, 1)
        assert.match(partial.stderr, /--receipt-authority and --receipt-authority-id must be given together/)
      })
    } finally {
      copy.cleanup()
    }
  })

  test("rejects missing, withdrawn, retracted, quarantined, stale, mismatched, duplicate, contradictory and extra current receipts", async () => {
    const server = buildServerFixture()
    const receipt = server.meta.receipt
    const copy = matrix([cells], [receipt])
    const cases: readonly [readonly unknown[], Readonly<Record<string, unknown>>, RegExp][] = [
      [[], {}, /current publication receipt .* is missing from the authoritative lookup/],
      [[receipt], { withdrawn: true }, /is withdrawn even when an earlier presented receipt was verified/],
      [[{ ...receipt, state: "retracted" }], {}, /only a verified|retracted/],
      [[{ ...receipt, state: "quarantined" }], {}, /only a verified|quarantined/],
      [[{ ...receipt, tag: "beta-v0.0.9", version: "0.0.9-beta", release: { ...(receipt["release"] as Record<string, unknown>), tag: "beta-v0.0.9" } }], {}, /mismatched tag|mismatched version|stale/],
      [[{ ...receipt, commit: "3".repeat(40) }], {}, /mismatched commit|stale/],
      [[{ ...receipt, manifest_sha256: "0".repeat(64) }], {}, /does not match the release\.json|mismatched manifest digest/],
      [[receipt, receipt], {}, /duplicate/],
      [[receipt, { ...receipt, verified_at: "2026-12-22T13:00:00Z" }], {}, /contradictory/],
      [[{ ...receipt, repository: `${OWNER}/other-plugin` }], {}, /extra records are refused/],
    ]
    for (const [receipts, overrides, pattern] of cases) {
      const authority = receiptAuthority(receipts, overrides)
      try {
        await withFakeGitHub(server, async (api) => {
          const answer = await run(publishedArgs(copy, api, authority))
          assert.equal(answer.code, 1, String(pattern))
          assert.match(answer.stderr, pattern)
        })
      } finally {
        authority.cleanup()
      }
    }
    copy.cleanup()
  })

  test("rejects false producers, malformed authority answers and remote authority URLs", async () => {
    const server = buildServerFixture()
    const receipt = server.meta.receipt
    const copy = matrix([cells], [receipt])
    const authorityCases: (readonly [AuthorityFixture, RegExp])[] = []
    const wrongAuthority = receiptAuthority([receipt], { authority: "other-verifier" })
    authorityCases.push([wrongAuthority, /false producer is refused/])
    const wrongVerifier = receiptAuthority([{ ...receipt, verifier: "other-verifier" }])
    authorityCases.push([wrongVerifier, /false producer is refused/])
    const extraField = receiptAuthority([receipt], { extra: true })
    authorityCases.push([extraField, /malformed: unknown field "extra"/])
    const wrongSchema = receiptAuthority([receipt], { schema: "wrong.v1" })
    authorityCases.push([wrongSchema, /response schema is "wrong\.v1"/])
    const wrongRepository = receiptAuthority([receipt], {}, `${OWNER}/other-plugin`)
    authorityCases.push([wrongRepository, /answered for repository/])
    const invalidJson = writeAuthority({ output: "{not json" })
    authorityCases.push([invalidJson, /answered invalid JSON/])
    const failed = writeAuthority({ status: 3, response: {} })
    authorityCases.push([failed, /failed with status 3/])
    try {
      for (const [authority, pattern] of authorityCases) {
        await withFakeGitHub(server, async (api) => {
          const answer = await run(publishedArgs(copy, api, authority))
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, pattern)
        })
      }
      await withFakeGitHub(server, async (api, requests) => {
        const answer = await run([
          "--matrix",
          copy.file,
          "--private",
          copy.privateFile,
          "--api",
          api,
          "--receipts",
          copy.receiptsFile!,
          "--receipt-authority",
          "https://example.invalid/authority.mjs",
          "--receipt-authority-id",
          AUTHORITY_ID,
          "--as-of",
          AS_OF,
        ])
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /is not a local trusted program path/)
        assert.deepEqual(requests, [])
      })
    } finally {
      for (const [authority] of authorityCases) authority.cleanup()
      copy.cleanup()
    }
  })

  test("rejects stale or contradictory presented receipts and unused or extra presented records", async () => {
    const server = buildServerFixture()
    const receipt = server.meta.receipt
    const baseCopy = matrix([cells], [receipt])
    const authority = receiptAuthority([receipt])
    try {
      const stale = { ...receipt, commit: "3".repeat(40) }
      const staleCopy = matrix([cells], [stale])
      try {
        await withFakeGitHub(server, async (api) => {
          const answer = await run(publishedArgs(staleCopy, api, authority))
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, /mismatched commit|stale|contradicts the current authoritative receipt/)
        })
      } finally {
        staleCopy.cleanup()
      }
      const changedCurrent = receiptAuthority([{ ...receipt, verified_at: "2026-12-22T13:00:00Z" }])
      try {
        await withFakeGitHub(server, async (api) => {
          const answer = await run(publishedArgs(baseCopy, api, changedCurrent))
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, /stale or contradicts the current authoritative receipt/)
        })
      } finally {
        changedCurrent.cleanup()
      }
      const unusedCopy = matrix([cells], [receipt, { ...receipt, repository: `${OWNER}/unused-plugin` }])
      try {
        await withFakeGitHub(server, async (api) => {
          const answer = await run(publishedArgs(unusedCopy, api, authority))
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, /unused or extra: no supported matrix row claims it/)
        })
      } finally {
        unusedCopy.cleanup()
      }
      const extraWrapper = matrix([cells], [receipt])
      try {
        writeFileSync(extraWrapper.receiptsFile!, `${JSON.stringify({ receipts: [receipt], extra: "unexpected" }, null, 2)}\n`)
        await withFakeGitHub(server, async (api) => {
          const answer = await run(publishedArgs(extraWrapper, api, authority))
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, /is not a canonical publication-receipt\.v1 document or receipt list/)
        })
      } finally {
        extraWrapper.cleanup()
      }
      const extraReceiptField = matrix([cells], [{ ...receipt, extra: true }])
      try {
        await withFakeGitHub(server, async (api) => {
          const answer = await run(publishedArgs(extraReceiptField, api, authority))
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, /presented receipt\[0\]: .*unknown field/)
        })
      } finally {
        extraReceiptField.cleanup()
      }
    } finally {
      baseCopy.cleanup()
      authority.cleanup()
    }
  })
})

describe("the staged candidate v2 check", () => {
  function stagedCandidate(overrides: { readonly status?: string | undefined; readonly cellChange?: string | undefined; readonly wrongLockCommit?: boolean | undefined } = {}): { readonly stage: string; readonly lock: string; readonly cleanup: () => void } {
    const rootDir = mkdtempSync(join(tmpdir(), "supported-v2-candidate-"))
    const pkgDir = join(rootDir, "plugin")
    const stage = join(rootDir, "stage")
    mkdirSync(pkgDir)
    mkdirSync(stage)
    const packageValue = { ...pkg, version: VERSION, capabilities: value }
    writeFileSync(join(pkgDir, "package.json"), `${JSON.stringify(packageValue, null, 2)}\n`)
    writeFileSync(join(pkgDir, "index.js"), "export const value = 1\n")
    execFileSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", stage], { cwd: pkgDir, encoding: "utf8" })
    const actualTarball = readdirSync(stage).find((name) => name.endsWith(".tgz"))!
    const staged = writeSyntheticRelease(stage, {
      repository: SOURCE,
      profile: "plugin",
      tag: TAG,
      version: VERSION,
      commit: COMMIT,
      files: [
        { name: actualTarball, role: "tarball" },
        { name: "conformance.json", role: "conformance", content: JSON.stringify({ command: "check", ok: true, findings: [] }) },
        { name: "coverage.json", role: "coverage", content: '{"synthetic":"coverage"}\n' },
        { name: "evaluation.json", role: "evaluation", content: '{"synthetic":"evaluation"}\n' },
      ],
    })
    assert.deepEqual(checkStagedDependency(staged.lock), [])
    const lock = overrides.wrongLockCommit === true ? { ...staged.lock, commit: "4".repeat(40) } : staged.lock
    const lockFile = join(rootDir, "lock.json")
    writeFileSync(lockFile, `${JSON.stringify({ dependencies: [lock] }, null, 2)}\n`)
    const row = supportedCells(value, REPOSITORY, VERSION, { wave: "pilot", status: overrides.status ?? "planned" })
    if (overrides.cellChange !== undefined) row[7] = overrides.cellChange
    return { stage, lock: lockFile, cleanup: () => rmSync(rootDir, { recursive: true, force: true }) }
  }

  test("validates a staged v2 plugin from real raw bytes and canonical sidecars without network, authority or support claim", async () => {
    const candidate = stagedCandidate()
    try {
      const copy = matrix([plannedCells])
      try {
        const answer = await run(["--matrix", copy.file, "--private", copy.privateFile, "--candidate", candidate.lock, "--assets", candidate.stage, "--api", "http://127.0.0.1:9", "--as-of", AS_OF])
        assert.equal(answer.code, 0, answer.stderr)
        assert.match(answer.stdout, /supported-v2-check: 1 candidate rows match their canonical staged pins and manifests; 0 published support claims/)
      } finally {
        copy.cleanup()
      }
    } finally {
      candidate.cleanup()
    }
  })

  test("rejects a truncated last candidate row with both outer pipes missing", async () => {
    const candidate = stagedCandidate()
    const header = `| ${SUPPORTED_HEADERS.join(" | ")} |`
    const separator = "|---|---|---|---|---|---|---|---|---|---|"
    const copy = writeMatrixText([header, separator, `| ${plannedCells.join(" | ")} |`, plannedCells.join(" | "), ""].join("\n"))
    try {
      const answer = await run(["--matrix", copy.file, "--private", copy.privateFile, "--candidate", candidate.lock, "--assets", candidate.stage, "--as-of", AS_OF])
      assert.equal(answer.code, 1)
      assert.match(answer.stderr, /line 4 is a malformed table row: it is missing its leading and trailing pipes/)
    } finally {
      copy.cleanup()
      candidate.cleanup()
    }
  })

  test("rejects unused staged dependencies and extra candidate lock set fields", async () => {
    const candidate = stagedCandidate()
    try {
      const copy = matrix([plannedCells])
      try {
        const lockValue = JSON.parse(readFileSync(candidate.lock, "utf8")) as { readonly dependencies: Record<string, unknown>[] }
        const extra = { ...lockValue.dependencies[0]!, repository: `${OWNER}/extra-plugin` }
        writeFileSync(candidate.lock, `${JSON.stringify({ dependencies: [...lockValue.dependencies, extra] }, null, 2)}\n`)
        const unused = await run(["--matrix", copy.file, "--private", copy.privateFile, "--candidate", candidate.lock, "--assets", candidate.stage, "--as-of", AS_OF])
        assert.equal(unused.code, 1)
        assert.match(unused.stderr, /SUPPORTED\.candidate: staged dependency for repository we-the-rebel-alliance\/extra-plugin is unused or extra/)
        writeFileSync(candidate.lock, `${JSON.stringify({ dependencies: lockValue.dependencies, extra: true }, null, 2)}\n`)
        const extraField = await run(["--matrix", copy.file, "--private", copy.privateFile, "--candidate", candidate.lock, "--assets", candidate.stage, "--as-of", AS_OF])
        assert.equal(extraField.code, 1)
        assert.match(extraField.stderr, /candidate lock set has an unexpected extra field "extra"/)
      } finally {
        copy.cleanup()
      }
    } finally {
      candidate.cleanup()
    }
  })

  test("never exempts a private candidate row and still validates its staged bytes", async () => {
    const candidate = stagedCandidate()
    const exempt = privateList({ [REPOSITORY]: "the test repository is private" })
    try {
      const copy = matrix([plannedCells])
      try {
        const answer = await run(["--matrix", copy.file, "--private", exempt.file, "--candidate", candidate.lock, "--assets", candidate.stage, "--api", "http://127.0.0.1:9", "--as-of", AS_OF])
        assert.equal(answer.code, 0, answer.stderr)
        writeFileSync(join(candidate.stage, "coverage.json"), "tampered\n")
        const refused = await run(["--matrix", copy.file, "--private", exempt.file, "--candidate", candidate.lock, "--assets", candidate.stage, "--api", "http://127.0.0.1:9", "--as-of", AS_OF])
        assert.equal(refused.code, 1)
        assert.match(refused.stderr, /staged pin failed verification:.*SHA-256/)
      } finally {
        copy.cleanup()
      }
    } finally {
      candidate.cleanup()
      exempt.cleanup()
    }
  })

  test("refuses a supported candidate claim, a wrong row cell, a wrong tag and a mismatched lock commit", async () => {
    const changedRow = [...plannedCells]
    changedRow[7] = "2 min"
    const cases: readonly { readonly overrides: Parameters<typeof stagedCandidate>[0]; readonly row?: readonly string[]; readonly pattern: RegExp }[] = [
      { overrides: { status: "supported" }, row: cells, pattern: /SUPPORTED\.candidate: acme's candidate row claims supported/ },
      { overrides: { cellChange: "2 min" }, row: changedRow, pattern: /SUPPORTED\.row: acme's Suggested cadence is "2 min"/ },
      { overrides: { wrongLockCommit: true }, row: plannedCells, pattern: /staged pin failed verification:.*commit/ },
    ]
    for (const entry of cases) {
      const candidate = stagedCandidate(entry.overrides)
      try {
        const copy = matrix([entry.row ?? plannedCells])
        try {
          const answer = await run(["--matrix", copy.file, "--private", copy.privateFile, "--candidate", candidate.lock, "--assets", candidate.stage, "--as-of", AS_OF])
          assert.equal(answer.code, 1)
          assert.match(answer.stderr, entry.pattern)
        } finally {
          copy.cleanup()
        }
      } finally {
        candidate.cleanup()
      }
    }
  })

  test("refuses tampered staged bytes and missing canonical sidecars", async () => {
    const candidate = stagedCandidate()
    try {
      const copy = matrix([plannedCells])
      try {
        writeFileSync(join(candidate.stage, "coverage.json"), "tampered\n")
        const answer = await run(["--matrix", copy.file, "--private", copy.privateFile, "--candidate", candidate.lock, "--assets", candidate.stage, "--as-of", AS_OF])
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /staged pin failed verification:.*SHA-256/)
      } finally {
        copy.cleanup()
      }
    } finally {
      candidate.cleanup()
    }
    const missing = stagedCandidate()
    try {
      const copy = matrix([plannedCells])
      try {
        rmSync(join(missing.stage, "SHA256SUMS"))
        const answer = await run(["--matrix", copy.file, "--private", copy.privateFile, "--candidate", missing.lock, "--assets", missing.stage, "--as-of", AS_OF])
        assert.equal(answer.code, 1)
        assert.match(answer.stderr, /staged pin failed verification:.*missing "SHA256SUMS"/)
      } finally {
        copy.cleanup()
      }
    } finally {
      missing.cleanup()
    }
  })
})
