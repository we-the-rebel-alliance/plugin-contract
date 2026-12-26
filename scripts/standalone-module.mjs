// Deterministically assembles the standalone conformance module from the package's committed dist/ modules.
//
// The package's `dist/conformance.js` and the chunks it imports are already self-contained ESM built by
// `scripts/build.mjs` (zod is bundled inside them). This helper folds that exact module graph into one ES module with
// Node builtin imports only, without a builder, a dependency tree, ambient node_modules or absolute paths. The same
// committed dist bytes always produce the same standalone bytes, so staging and cold verification can derive the
// expected standalone module independently from the exact reviewed commit.
import { posix } from "node:path"

const ENTRY = "dist/conformance.js"

function parseBindings(text) {
  const bindings = []
  let rest = text.trim()
  if (rest.startsWith("{")) {
    const close = rest.indexOf("}")
    if (close < 0) throw new Error(`unterminated named import clause`)
    if (rest.slice(close + 1).trim() !== "") throw new Error(`unsupported import clause ${JSON.stringify(text)}`)
    for (const part of rest.slice(1, close).split(",").map((value) => value.trim()).filter((value) => value !== "")) {
      const match = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(part)
      if (match === null) throw new Error(`unsupported import binding ${JSON.stringify(part)}`)
      bindings.push({ kind: "named", imported: match[1], local: match[2] ?? match[1] })
    }
    return bindings
  }
  if (rest.startsWith("*")) {
    const match = /^\*\s+as\s+([A-Za-z_$][\w$]*)$/.exec(rest)
    if (match === null) throw new Error(`unsupported namespace import ${JSON.stringify(text)}`)
    bindings.push({ kind: "namespace", local: match[1] })
    return bindings
  }
  const defaultMatch = /^([A-Za-z_$][\w$]*)(?:\s*,\s*(\{[\s\S]*\}))?$/.exec(rest)
  if (defaultMatch === null) throw new Error(`unsupported import clause ${JSON.stringify(text)}`)
  bindings.push({ kind: "default", local: defaultMatch[1] })
  if (defaultMatch[2] !== undefined) bindings.push(...parseBindings(defaultMatch[2]))
  return bindings
}

function parseModule(id, source) {
  let text = source.replace(/^\uFEFF/, "")
  const dependencies = []
  const builtinUses = []
  const relativeUses = []
  const exportsList = []
  const addSpecifier = (specifier, bindings, statement) => {
    if (specifier.startsWith("node:")) {
      builtinUses.push({ specifier, bindings })
      return
    }
    if (!specifier.startsWith("./") && !specifier.startsWith("../")) {
      throw new Error(`standalone conformance module may import only Node builtins and relative package modules; ${id} imports ${JSON.stringify(specifier)}`)
    }
    const target = posix.normalize(posix.join(posix.dirname(id), specifier))
    if (target === ".." || target.startsWith("../") || target.startsWith("/")) {
      throw new Error(`standalone import ${JSON.stringify(specifier)} in ${id} escapes the package root`)
    }
    dependencies.push(target)
    relativeUses.push({ target, bindings })
  }
  text = text.replace(/^import\s+([\s\S]*?);$/gm, (statement, body) => {
    const trimmed = body.trim()
    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
      if (trimmed.length < 2) throw new Error(`unsupported import statement in ${id}: ${statement}`)
      addSpecifier(trimmed.slice(1, -1), [], statement)
      return ""
    }
    const fromMatch = /^(.+?)\s+from\s+(["'])([^"']+)\2$/s.exec(trimmed)
    if (fromMatch === null) throw new Error(`unsupported import statement in ${id}: ${statement}`)
    const bindings = parseBindings(fromMatch[1])
    addSpecifier(fromMatch[3], bindings, statement)
    return ""
  })
  text = text.replace(/^export\s*\{([\s\S]*?)\};$/gm, (statement, body) => {
    for (const part of body.split(",").map((value) => value.trim()).filter((value) => value !== "")) {
      const match = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(part)
      if (match === null) throw new Error(`unsupported export binding in ${id}: ${JSON.stringify(part)}`)
      exportsList.push({ local: match[1], exported: match[2] ?? match[1] })
    }
    return ""
  })
  if (/^\s*(?:import|export)\b/m.test(text)) throw new Error(`unsupported module syntax remains in ${id}`)
  const seen = new Set()
  for (const entry of exportsList) {
    if (seen.has(entry.exported)) throw new Error(`duplicate export ${JSON.stringify(entry.exported)} in ${id}`)
    seen.add(entry.exported)
  }
  return { id, text, dependencies, builtinUses, relativeUses, exportsList }
}

/** Assemble the exact standalone ES module bytes for a package dist tree. */
export function assembleStandaloneModule({ packageName, version, files }) {
  if (typeof packageName !== "string" || packageName === "" || typeof version !== "string" || version === "") {
    throw new Error("standalone assembly needs a package name and version")
  }
  const sources = new Map()
  for (const [name, value] of files instanceof Map ? files : new Map(Object.entries(files ?? {}))) {
    sources.set(name, Buffer.isBuffer(value) ? value.toString("utf8") : String(value))
  }
  if (!sources.has(ENTRY)) throw new Error(`the package dist is missing ${ENTRY}`)
  const parsed = new Map()
  const parse = (id) => {
    if (parsed.has(id)) return parsed.get(id)
    if (!sources.has(id)) throw new Error(`standalone module ${id} is missing from the package dist`)
    const info = parseModule(id, sources.get(id))
    parsed.set(id, info)
    return info
  }
  parse(ENTRY)
  const order = []
  const state = new Map()
  const visit = (id) => {
    const current = state.get(id)
    if (current === "done") return
    if (current === "visiting") throw new Error(`standalone module graph has a cycle at ${id}`)
    state.set(id, "visiting")
    const info = parse(id)
    for (const dependency of info.dependencies) visit(dependency)
    state.set(id, "done")
    order.push(id)
  }
  visit(ENTRY)
  let prefix = "__pluginContractStandalone"
  while ([...sources.values()].some((source) => source.includes(prefix))) prefix += "_"
  const builtinSpecifiers = []
  for (const id of order) {
    for (const use of parsed.get(id).builtinUses) {
      if (!builtinSpecifiers.includes(use.specifier)) builtinSpecifiers.push(use.specifier)
    }
  }
  const builtinAlias = new Map(builtinSpecifiers.map((specifier, index) => [specifier, `${prefix}Builtin${index}`]))
  const lines = [`// ${packageName} ${version}: the conformance kit. Bundles zod (MIT); see THIRD-PARTY-NOTICES.md in the package.`, "// Deterministically assembled from the committed dist/ modules; do not edit."]
  for (const specifier of builtinSpecifiers) lines.push(`import * as ${builtinAlias.get(specifier)} from ${JSON.stringify(specifier)};`)
  lines.push(`const ${prefix}Modules = Object.create(null);`)
  for (const [index, id] of order.entries()) {
    const info = parsed.get(id)
    const name = `${prefix}Define${index}`
    lines.push(`const ${name} = () => {`)
    for (const use of info.builtinUses) {
      for (const binding of use.bindings) {
        const target = builtinAlias.get(use.specifier)
        if (binding.kind === "namespace") lines.push(`  const ${binding.local} = ${target};`)
        else if (binding.kind === "named") lines.push(`  const { ${binding.imported}: ${binding.local} } = ${target};`)
        else lines.push(`  const ${binding.local} = ${target}.default;`)
      }
    }
    for (const use of info.relativeUses) {
      for (const binding of use.bindings) {
        const target = `(${prefix}Modules[${JSON.stringify(use.target)}])`
        if (binding.kind === "namespace") lines.push(`  const ${binding.local} = ${target};`)
        else if (binding.kind === "named") lines.push(`  const { ${binding.imported}: ${binding.local} } = ${target};`)
        else lines.push(`  const ${binding.local} = ${target}.default;`)
      }
    }
    const body = info.text.replace(/^\n+/, "").trimEnd()
    if (body !== "") lines.push(body)
    if (info.exportsList.length === 0) {
      lines.push("  return {};")
    } else {
      lines.push("  return {")
      for (const entry of info.exportsList) lines.push(`    get ${entry.exported}() { return ${entry.local}; },`)
      lines.push("  };")
    }
    lines.push("};")
    lines.push(`${prefix}Modules[${JSON.stringify(id)}] = ${name}();`)
  }
  const entryExports = parsed.get(ENTRY).exportsList
  if (entryExports.length === 0) throw new Error("the standalone conformance module exports nothing")
  lines.push(`const ${prefix}Entry = ${prefix}Modules[${JSON.stringify(ENTRY)}];`)
  for (const entry of entryExports) lines.push(`export const ${entry.exported} = ${prefix}Entry[${JSON.stringify(entry.exported)}];`)
  return `${lines.join("\n")}\n`
}
