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

function staticStringValue(root) {
  if (!root || typeof root !== "object") return undefined
  const stack = [{ node: root, phase: 0 }]
  const vals = []
  while (stack.length > 0) {
    const frame = stack.pop()
    const n = frame.node
    if (n.type === "SequenceExpression" && Array.isArray(n.expressions) && n.expressions.length > 0) {
      const last = n.expressions[n.expressions.length - 1]
      if (last && typeof last === "object") {
        stack.push({ node: last, phase: 0 })
        continue
      }
      vals.push(undefined)
      continue
    }
    if (n.type === "Literal") {
      vals.push(typeof n.value === "string" ? n.value : undefined)
      continue
    }
    if (n.type === "TemplateLiteral" && Array.isArray(n.expressions) && n.expressions.length === 0 && Array.isArray(n.quasis) && n.quasis.length === 1) {
      vals.push(typeof n.quasis[0]?.value?.cooked === "string" ? n.quasis[0].value.cooked : undefined)
      continue
    }
    if (n.type === "BinaryExpression" && n.operator === "+") {
      if (frame.phase === 0) {
        if (!n.left || typeof n.left !== "object" || !n.right || typeof n.right !== "object") {
          vals.push(undefined)
          continue
        }
        stack.push({ node: n, phase: 1 })
        stack.push({ node: n.right, phase: 0 })
        stack.push({ node: n.left, phase: 0 })
        continue
      }
      const rightVal = vals.pop()
      const leftVal = vals.pop()
      vals.push(leftVal !== undefined && rightVal !== undefined ? leftVal + rightVal : undefined)
      continue
    }
    vals.push(undefined)
  }
  return vals.length === 1 ? vals[0] : undefined
}

function memberPropName(node) {
  if (!node.property || typeof node.property !== "object") return undefined
  if (!node.computed && node.property.type === "Identifier" && typeof node.property.name === "string") return node.property.name
  if (node.computed) return staticStringValue(node.property)
  return undefined
}

function isRequireCallee(node) {
  if (!node || typeof node !== "object") return false
  const stack = [node]
  const seen = new Set()
  while (stack.length > 0) {
    const cur = stack.pop()
    if (seen.has(cur)) continue
    seen.add(cur)
    switch (cur.type) {
      case "Identifier":
        if (cur.name === "require") return true
        break
      case "MemberExpression": {
        const name = memberPropName(cur)
        if (name === "require") return true
        if ((name === "call" || name === "apply" || name === "bind") && cur.object && typeof cur.object === "object") {
          stack.push(cur.object)
        }
        break
      }
      case "CallExpression":
        if (cur.callee && cur.callee.type === "MemberExpression" && memberPropName(cur.callee) === "bind") {
          stack.push(cur.callee)
        }
        break
      case "ChainExpression":
        if (cur.expression && typeof cur.expression === "object") stack.push(cur.expression)
        break
      case "AwaitExpression":
        if (cur.argument && typeof cur.argument === "object") stack.push(cur.argument)
        break
      case "SequenceExpression":
        if (Array.isArray(cur.expressions) && cur.expressions.length > 0) {
          const last = cur.expressions[cur.expressions.length - 1]
          if (last && typeof last === "object") stack.push(last)
        }
        break
      case "ConditionalExpression":
        if (cur.consequent && typeof cur.consequent === "object") stack.push(cur.consequent)
        if (cur.alternate && typeof cur.alternate === "object") stack.push(cur.alternate)
        break
      case "LogicalExpression":
        if (cur.left && typeof cur.left === "object") stack.push(cur.left)
        if (cur.right && typeof cur.right === "object") stack.push(cur.right)
        break
      case "AssignmentExpression":
        if (cur.operator !== "=" && cur.left && typeof cur.left === "object") stack.push(cur.left)
        if (cur.right && typeof cur.right === "object") stack.push(cur.right)
        break
    }
  }
  return false
}

/** Extract static specifier string(s) passed to a require-like call (handles call/apply/bind). */
function requireCallSpecs(node) {
  const out = []
  const args = Array.isArray(node.arguments) ? node.arguments : []
  const unwrapped = node.callee?.type === "ChainExpression" ? node.callee.expression : node.callee
  const method = unwrapped?.type === "MemberExpression" ? memberPropName(unwrapped) : undefined
  if (method === "call" || method === "bind") {
    const spec = staticStringValue(args[1])
    if (spec !== undefined) out.push(spec)
    return out
  }
  if (method === "apply") {
    const arr = args[1]
    if (arr?.type === "ArrayExpression" && Array.isArray(arr.elements)) {
      const spec = staticStringValue(arr.elements[0])
      if (spec !== undefined) out.push(spec)
    }
    return out
  }
  const spec = staticStringValue(args[0])
  if (spec !== undefined) out.push(spec)
  return out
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
      const spec = staticStringValue(node.source)
      if (spec !== undefined) found.push(spec)
    } else if ((node.type === "CallExpression" || node.type === "NewExpression") && isRequireCallee(node.callee)) {
      for (const spec of requireCallSpecs(node)) found.push(spec)
    } else if (node.type === "TaggedTemplateExpression" && isRequireCallee(node.tag)) {
      const spec = staticStringValue(node.quasi)
      if (spec !== undefined) found.push(spec)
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
