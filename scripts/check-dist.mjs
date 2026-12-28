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

const MAX_FOLDED_STRINGS = 16

function unionStrings(a, b) {
  if (a.length === 0) return b.length <= MAX_FOLDED_STRINGS ? [...b] : b.slice(0, MAX_FOLDED_STRINGS)
  if (b.length === 0) return a.length <= MAX_FOLDED_STRINGS ? [...a] : a.slice(0, MAX_FOLDED_STRINGS)
  const out = []
  const seen = new Set()
  for (const list of [a, b]) {
    for (const s of list) {
      if (!seen.has(s)) {
        seen.add(s)
        out.push(s)
        if (out.length >= MAX_FOLDED_STRINGS) return out
      }
    }
  }
  return out
}

function concatStrings(a, b) {
  if (a.length === 0 || b.length === 0) return []
  const out = []
  const seen = new Set()
  for (const x of a) {
    for (const y of b) {
      const s = x + y
      if (!seen.has(s)) {
        seen.add(s)
        out.push(s)
        if (out.length >= MAX_FOLDED_STRINGS) return out
      }
    }
  }
  return out
}

function stringChildren(n) {
  switch (n.type) {
    case "ChainExpression":
      return n.expression && typeof n.expression === "object" ? [n.expression] : []
    case "AwaitExpression":
      return n.argument && typeof n.argument === "object" ? [n.argument] : []
    case "SequenceExpression":
      if (Array.isArray(n.expressions) && n.expressions.length > 0) {
        const last = n.expressions[n.expressions.length - 1]
        return last && typeof last === "object" ? [last] : []
      }
      return []
    case "BinaryExpression":
      return n.operator === "+" && n.left && typeof n.left === "object" && n.right && typeof n.right === "object"
        ? [n.left, n.right]
        : []
    case "ConditionalExpression":
      return [n.consequent, n.alternate].filter((c) => Boolean(c && typeof c === "object"))
    case "LogicalExpression":
      return [n.left, n.right].filter((c) => Boolean(c && typeof c === "object"))
    case "AssignmentExpression":
      return n.operator !== "="
        ? [n.left, n.right].filter((c) => Boolean(c && typeof c === "object"))
        : n.right && typeof n.right === "object" ? [n.right] : []
    case "TemplateLiteral":
      return Array.isArray(n.expressions) ? n.expressions.filter((e) => Boolean(e && typeof e === "object")) : []
    default:
      return []
  }
}

function staticStringValues(root, cache) {
  if (!root || typeof root !== "object") return []
  const cached = cache.get(root)
  if (cached !== undefined) return cached
  const stack = [{ node: root, phase: 0 }]
  while (stack.length > 0) {
    const frame = stack.pop()
    const n = frame.node
    if (frame.phase === 0) {
      if (cache.has(n)) continue
      if (n.type === "Literal") {
        cache.set(n, typeof n.value === "string" ? [n.value] : [])
        continue
      }
      const children = stringChildren(n)
      if (children.length === 0) {
        if (n.type === "TemplateLiteral" && Array.isArray(n.quasis) && n.quasis.length === 1) {
          const cooked = n.quasis[0]?.value?.cooked
          cache.set(n, typeof cooked === "string" ? [cooked] : [])
        } else {
          cache.set(n, [])
        }
        continue
      }
      stack.push({ node: n, phase: 1, children })
      for (const child of children) if (!cache.has(child)) stack.push({ node: child, phase: 0 })
      continue
    }
    const children = frame.children
    if (n.type === "BinaryExpression") {
      cache.set(n, concatStrings(cache.get(children[0]) ?? [], cache.get(children[1]) ?? []))
    } else if (n.type === "TemplateLiteral") {
      const quasis = Array.isArray(n.quasis) ? n.quasis : []
      const firstCooked = quasis[0]?.value?.cooked
      if (typeof firstCooked !== "string") {
        cache.set(n, [])
        continue
      }
      let acc = [firstCooked]
      let ok = true
      for (let i = 0; i < children.length; i += 1) {
        const exprVals = cache.get(children[i]) ?? []
        const qCooked = quasis[i + 1]?.value?.cooked
        if (exprVals.length === 0 || typeof qCooked !== "string") {
          ok = false
          break
        }
        acc = concatStrings(concatStrings(acc, exprVals), [qCooked])
      }
      cache.set(n, ok ? acc : [])
    } else if (n.type === "ConditionalExpression" || n.type === "LogicalExpression" || n.type === "AssignmentExpression") {
      let acc = []
      for (const c of children) acc = unionStrings(acc, cache.get(c) ?? [])
      cache.set(n, acc)
    } else {
      cache.set(n, cache.get(children[0]) ?? [])
    }
  }
  return cache.get(root) ?? []
}

function memberPropNames(node, strCache) {
  if (!node.property || typeof node.property !== "object") return []
  if (!node.computed && node.property.type === "Identifier" && typeof node.property.name === "string") return [node.property.name]
  if (node.computed) return staticStringValues(node.property, strCache)
  return []
}

function hasAnyProp(names, targets) {
  for (const name of names) if (targets.includes(name)) return true
  return false
}

function calleeChildren(cur, strCache) {
  switch (cur.type) {
    case "MemberExpression": {
      const names = memberPropNames(cur, strCache)
      return hasAnyProp(names, ["call", "apply", "bind"]) && cur.object && typeof cur.object === "object"
        ? [cur.object]
        : []
    }
    case "CallExpression": {
      if (!cur.callee || typeof cur.callee !== "object") return []
      const found = []
      const walk = [cur.callee]
      const seen = new Set()
      while (walk.length > 0) {
        const w = walk.pop()
        if (seen.has(w)) continue
        seen.add(w)
        switch (w.type) {
          case "MemberExpression":
            if (hasAnyProp(memberPropNames(w, strCache), ["bind", "call", "apply"]) && w.object && typeof w.object === "object") {
              found.push(w.object)
            }
            break
          case "ChainExpression":
            if (w.expression && typeof w.expression === "object") walk.push(w.expression)
            break
          case "AwaitExpression":
            if (w.argument && typeof w.argument === "object") walk.push(w.argument)
            break
          case "SequenceExpression":
            if (Array.isArray(w.expressions) && w.expressions.length > 0 && w.expressions[w.expressions.length - 1]) {
              walk.push(w.expressions[w.expressions.length - 1])
            }
            break
          case "ConditionalExpression":
            if (w.consequent && typeof w.consequent === "object") walk.push(w.consequent)
            if (w.alternate && typeof w.alternate === "object") walk.push(w.alternate)
            break
          case "LogicalExpression":
            if (w.left && typeof w.left === "object") walk.push(w.left)
            if (w.right && typeof w.right === "object") walk.push(w.right)
            break
          case "AssignmentExpression":
            if (w.operator !== "=" && w.left && typeof w.left === "object") walk.push(w.left)
            if (w.right && typeof w.right === "object") walk.push(w.right)
            break
        }
      }
      return found
    }
    case "ChainExpression":
      return cur.expression && typeof cur.expression === "object" ? [cur.expression] : []
    case "AwaitExpression":
      return cur.argument && typeof cur.argument === "object" ? [cur.argument] : []
    case "SequenceExpression":
      if (Array.isArray(cur.expressions) && cur.expressions.length > 0 && cur.expressions[cur.expressions.length - 1]) {
        return [cur.expressions[cur.expressions.length - 1]]
      }
      return []
    case "ConditionalExpression":
      return [cur.consequent, cur.alternate].filter((c) => Boolean(c && typeof c === "object"))
    case "LogicalExpression":
      return [cur.left, cur.right].filter((c) => Boolean(c && typeof c === "object"))
    case "AssignmentExpression":
      return cur.operator !== "="
        ? [cur.left, cur.right].filter((c) => Boolean(c && typeof c === "object"))
        : cur.right && typeof cur.right === "object" ? [cur.right] : []
    default:
      return []
  }
}

function isRequireCallee(node, strCache, reqCache) {
  if (!node || typeof node !== "object") return false
  const cached = reqCache.get(node)
  if (cached !== undefined) return cached
  const stack = [{ node, phase: 0 }]
  while (stack.length > 0) {
    const frame = stack.pop()
    const cur = frame.node
    if (frame.phase === 0) {
      if (reqCache.has(cur)) continue
      if (cur.type === "Identifier") {
        reqCache.set(cur, cur.name === "require")
        continue
      }
      if (cur.type === "MemberExpression" && memberPropNames(cur, strCache).includes("require")) {
        reqCache.set(cur, true)
        continue
      }
      const children = calleeChildren(cur, strCache)
      if (children.length === 0) {
        reqCache.set(cur, false)
        continue
      }
      stack.push({ node: cur, phase: 1, children })
      for (const child of children) if (!reqCache.has(child)) stack.push({ node: child, phase: 0 })
      continue
    }
    reqCache.set(cur, frame.children.some((c) => reqCache.get(c) === true))
  }
  return reqCache.get(node) === true
}

/** Collect static string specifiers passed to a require-like call (including wrapped/chained call/apply/bind). */
function requireCallSpecs(node, strCache) {
  const out = []
  const args = Array.isArray(node.arguments) ? node.arguments : []
  const work = [...args]
  while (work.length > 0) {
    const arg = work.pop()
    if (!arg || typeof arg !== "object") continue
    if (arg.type === "ArrayExpression" && Array.isArray(arg.elements)) {
      for (const el of arg.elements) if (el) work.push(el)
      continue
    }
    for (const s of staticStringValues(arg, strCache)) {
      if (s.length > 0) out.push(s)
    }
  }
  return out
}

/** Extract real JS module specifiers via acorn so string literals inside bundled code (e.g. acorn itself) never false-match. */
function jsSpecifiers(text) {
  const found = []
  const ast = parse(text, { ecmaVersion: "latest", sourceType: "module", allowHashBang: true })
  const strCache = new Map()
  const reqCache = new Map()
  const stack = [ast]
  while (stack.length > 0) {
    const node = stack.pop()
    if (node.type === "ImportDeclaration" || node.type === "ExportAllDeclaration" || node.type === "ExportNamedDeclaration") {
      if (node.source && typeof node.source.value === "string") found.push(node.source.value)
    } else if (node.type === "ImportExpression") {
      for (const spec of staticStringValues(node.source, strCache)) found.push(spec)
    } else if ((node.type === "CallExpression" || node.type === "NewExpression") && isRequireCallee(node.callee, strCache, reqCache)) {
      for (const spec of requireCallSpecs(node, strCache)) found.push(spec)
    } else if (node.type === "TaggedTemplateExpression" && isRequireCallee(node.tag, strCache, reqCache)) {
      for (const spec of staticStringValues(node.quasi, strCache)) found.push(spec)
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
