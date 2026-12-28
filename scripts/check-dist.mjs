// Checks dist/ as it ships: no install-time dependencies, on Node and on Bun.
//
//   node scripts/check-dist.mjs
//
// - every export's module and declaration exist;
// - every module in dist/ imports only relative paths and `node:` built-ins;
// - every declaration an export reaches imports only relative paths and `node:` built-ins, so a TypeScript consumer
//   needs nothing installed either;
// - every export loads from a copy of the package with no node_modules, on Node and on Bun when Bun is installed.
//   Bun is optional: `npm run check` must pass on a Node-only runner.
import { spawnSync } from "node:child_process"
import { parse } from "acorn"
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { entryPoints, reachableDeclarations, specifiers } from "./entries.mjs"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const dist = join(root, "dist")
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const problems = []

if (!existsSync(dist)) {
  console.error("dist/ is missing: run npm run build")
  process.exit(1)
}

const files = (dir) =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? files(path) : [path]
  })

const allowed = (specifier) => specifier.startsWith("./") || specifier.startsWith("../") || specifier.startsWith("node:")

const entries = entryPoints(pkg, root)
for (const entry of entries) {
  for (const file of [entry.js, entry.types]) if (!existsSync(join(root, file))) problems.push(`${file} is missing: run npm run build`)
}

/** Extract real JS module specifiers via acorn so string literals inside bundled code (e.g. acorn itself) never false-match. */
function jsSpecifiers(text) {
  const found = []
  const ast = parse(text, { ecmaVersion: "latest", sourceType: "module", allowHashBang: true })
  const stack = [ast]
  while (stack.length > 0) {
    const node = stack.pop()
    if (node.type === "ImportDeclaration" || node.type === "ExportAllDeclaration" || node.type === "ExportNamedDeclaration") {
      if (node.source && typeof node.source.value === "string") found.push(node.source.value)
    } else if (node.type === "ImportExpression") {
      if (node.source?.type === "Literal" && typeof node.source.value === "string") found.push(node.source.value)
    } else if (node.type === "CallExpression" && node.callee?.type === "Identifier" && node.callee.name === "require") {
      if (node.arguments?.[0]?.type === "Literal" && typeof node.arguments[0].value === "string") found.push(node.arguments[0].value)
    }
    for (const key of Object.keys(node)) {
      if (key === "type" || key === "start" || key === "end") continue
      const val = node[key]
      if (Array.isArray(val)) {
        for (const item of val) if (item && typeof item === "object" && typeof item.type === "string") stack.push(item)
      } else if (val && typeof val === "object" && typeof val.type === "string") {
        stack.push(val)
      }
    }
  }
  return found
}

for (const file of files(dist).filter((path) => path.endsWith(".js"))) {
  for (const specifier of jsSpecifiers(readFileSync(file, "utf8"))) {
    if (!allowed(specifier)) problems.push(`${relative(root, file)} imports "${specifier}": dist/ may import only Node built-ins (node:...)`)
  }
}

for (const file of reachableDeclarations(pkg, dist)) {
  for (const specifier of specifiers(readFileSync(file, "utf8"))) {
    if (!allowed(specifier)) {
      problems.push(`${relative(root, file)} imports "${specifier}": a published declaration may name only the package's own types and Node's (keep zod inside; export a Validator)`)
    }
  }
}

// Load every export from a bare copy: the package as a consumer installs it, with nothing beside it.
const bare = mkdtempSync(join(tmpdir(), "plugin-contract-"))
try {
  const target = join(bare, "node_modules", ...pkg.name.split("/"))
  cpSync(join(root, "package.json"), join(target, "package.json"))
  cpSync(dist, join(target, "dist"), { recursive: true })
  const script = entries.map((entry) => `await import(${JSON.stringify(entry.key === "." ? pkg.name : `${pkg.name}/${entry.name}`)});`).join("\n")
  const runtimes = [["node", ["--input-type=module", "-e", script]]]
  const bun = spawnSync("bun", ["--version"], { encoding: "utf8" })
  if (bun.status === 0) runtimes.push(["bun", ["-e", script]])
  else console.warn("check-dist: Bun is not installed here, so dist/ was loaded on Node only")
  for (const [command, args] of runtimes) {
    const run = spawnSync(command, args, { cwd: bare, encoding: "utf8" })
    if (run.status !== 0) problems.push(`dist/ does not load on ${command}: ${(run.stderr || run.stdout).trim().split("\n").slice(0, 5).join(" / ")}`)
  }
} finally {
  rmSync(bare, { recursive: true, force: true })
}

if (problems.length > 0) {
  console.error(`dist/ is not what the package promises:\n- ${problems.join("\n- ")}`)
  process.exit(1)
}
console.log(`dist/ ok: ${entries.length} entries load on Node${spawnSync("bun", ["--version"]).status === 0 ? " and Bun" : ""}, importing only Node built-ins`)
