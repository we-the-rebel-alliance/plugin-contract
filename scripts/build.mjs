// Builds dist/: one bundled ES module per entry in package.json `exports`, the type declarations, the JSON Schemas and
// the notices of what is bundled. Nothing in dist/ imports anything but Node built-ins (`npm run check:dist`).
//
//   node scripts/build.mjs
//
// Every "./<name>" export is built from src/<name>.ts, and "." from src/index.ts. dist/ is committed, so a tag installs
// with no build; CI fails when it is not what this script makes.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { build } from "esbuild"
import { entryPoints, pruneDeclarations } from "./entries.mjs"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const dist = join(root, "dist")
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

const entries = entryPoints(pkg, root)
const result = await build({
  entryPoints: entries.map((entry) => ({ in: entry.source, out: entry.name })),
  outdir: dist,
  bundle: true,
  splitting: true,
  format: "esm",
  platform: "node",
  target: "node22",
  chunkNames: "chunks/[name]-[hash]",
  legalComments: "none",
  metafile: true,
  logLevel: "warning",
  banner: { js: `// ${pkg.name} ${pkg.version}. Built by scripts/build.mjs; do not edit.` },
})
// The disposable conformance host worker is not a package export, but ships beside dist/ so the packaged host can
// spawn it from a bare install. It is one self-contained ESM file importing only node: built-ins.
const workerResult = await build({
  entryPoints: [join(root, "src", "internal", "host", "worker-entry.ts")],
  outfile: join(dist, "internal", "host", "worker-entry.js"),
  bundle: true,
  splitting: false,
  format: "esm",
  platform: "node",
  target: "node22",
  legalComments: "none",
  metafile: true,
  logLevel: "warning",
  banner: { js: `// ${pkg.name} ${pkg.version}. Built by scripts/build.mjs; do not edit.` },
})

// The notices of every bundled package, from the files esbuild read.
const bundled = new Set()
for (const input of [...Object.keys(result.metafile.inputs), ...Object.keys(workerResult.metafile.inputs)]) {
  const match = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input)
  if (match) bundled.add(match[1])
}
const notices = [...bundled].sort().map((name) => {
  const dir = join(root, "node_modules", name)
  const own = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"))
  const file = ["LICENSE", "LICENSE.md", "LICENSE.txt", "license"].map((candidate) => join(dir, candidate)).find(existsSync)
  if (!file) throw new Error(`build: ${name} is bundled but has no licence file`)
  return `## ${name} ${own.version} (${own.license})\n\n${readFileSync(file, "utf8").trim()}\n`
})
// The package's own bundled data, whose licence is not a package's: the conformance kit carries the Public Suffix List.
const own = join(root, "scripts", "public-suffix-notice.md")
const ownNotice = existsSync(own) ? `${readFileSync(own, "utf8").trimEnd()}\n` : ""
writeFileSync(
  join(dist, "THIRD-PARTY-NOTICES.md"),
  `# Bundled packages\n\ndist/ bundles these packages and this data, so an install needs none of them.\n\n${notices.join("\n")}${ownNotice === "" ? "" : `\n${ownNotice}`}`,
)

// The files under docs/, so the kit can refuse an AGENTS.md link to a contract page that no longer exists. The package
// does not ship docs/, and the check never calls the network, so the list travels beside dist/kit.js.
const pages = []
const visitDocs = (at) => {
  for (const entry of readdirSync(at, { withFileTypes: true })) {
    const path = join(at, entry.name)
    if (entry.isDirectory()) visitDocs(path)
    else if (entry.isFile()) pages.push(relative(root, path).split(sep).join("/"))
  }
}
visitDocs(join(root, "docs"))
writeFileSync(join(dist, "contract-pages.json"), `${JSON.stringify(pages.sort(), null, 2)}\n`)

// The type declarations, then only those an export reaches.
execFileSync(process.execPath, [join(root, "node_modules", "typescript", "bin", "tsc"), "-p", join(root, "tsconfig.build.json")], { stdio: "inherit" })
pruneDeclarations(pkg, dist)

// The JSON Schemas, generated from the zod source of truth.
const { SCHEMAS } = await import(pathToFileURL(join(dist, "schemas.js")).href)
mkdirSync(join(dist, "schemas"), { recursive: true })
for (const schema of SCHEMAS) {
  writeFileSync(join(dist, "schemas", `${schema.name}.json`), `${JSON.stringify(schema.jsonSchema(), null, 2)}\n`)
}

console.log(`built ${entries.length} entries, ${SCHEMAS.length} schemas, bundling ${[...bundled].join(", ") || "nothing"} into ${relative(root, dist)}/`)
