import { createHash } from "node:crypto"
import { lstatSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { manifestHash } from "../manifest.ts"
import { parsePresentation } from "../presentation/schema.ts"
import { readPlugin, requireManifest, type Plugin } from "./plugin.ts"
import type { Finding } from "./types.ts"

const file = "presentation.v1.json"
const subpath = "./" + file
const digest = (data: Buffer) => "sha256:" + createHash("sha256").update(data).digest("hex")

// Only fixed filenames or paths checked by parsePresentation reach this point.
function localFile(dir: string, src: string, maxBytes: number): Buffer {
  let path = dir
  for (const segment of src.split("/")) {
    path = join(path, segment)
    if (lstatSync(path).isSymbolicLink()) throw new Error("Presentation files cannot be links")
  }
  const stat = lstatSync(path)
  if (!stat.isFile() || !stat.size || stat.size > maxBytes) throw new Error("Invalid presentation file or size")
  return readFileSync(path)
}

function validate(plugin: Plugin) {
  const { name, version, exports } = plugin.package
  if (typeof name !== "string" || !name || typeof version !== "string" || !version) throw new Error("Missing package identity")
  if (exports !== undefined && (!exports || typeof exports !== "object" || Reflect.get(exports, subpath) !== subpath ||
      Reflect.get(exports, "./package.json") !== "./package.json")) throw new Error("Missing presentation or package export")
  const manifest = requireManifest(plugin)
  const raw = localFile(plugin.dir, file, 65536)
  const presentation = parsePresentation(JSON.parse(raw.toString("utf8")), manifest)
  const artwork = presentation.artwork.map(art => {
    const { src, type } = manifest.plugin.icons[art.iconIndex]!
    if (exports && !Object.entries(exports).some(([key, path]) => key.startsWith("./") && !key.includes("*") && path === "./" + src)) {
      throw new Error("Missing artwork export")
    }
    const data = localFile(plugin.dir, src, 96 * 1024 - 24)
    if (type === "image/png") {
      if (data.length < 45 || data.toString("hex", 0, 16) !== "89504e470d0a1a0a0000000d49484452" ||
          data.toString("ascii", data.length - 8, data.length - 4) !== "IEND" ||
          data.readUInt32BE(16) !== art.size || data.readUInt32BE(20) !== art.size) {
        throw new Error("Invalid PNG header, dimensions or trailer")
      }
    } else if (!/^\s*<svg[\s>]/i.test(data.toString("utf8"))) {
      throw new Error("Expected an SVG asset")
    }
    return { ...art, src, type, bytes: data.length, hash: digest(data) }
  })
  return { name, version, manifestHash: manifestHash(manifest), presentationHash: digest(raw), presentation, artwork }
}

/** Index an unpacked, immutable package without loading plugin code or returning any SVG markup. */
export function indexPresentation(dir: string) {
  localFile(dir, "package.json", 4 * 1024 * 1024)
  return validate(readPlugin(dir))
}

/** Existing plugins opt in by shipping the sidecar or declaring the subpath. */
export function presentationFindings(plugin: Plugin): Finding[] {
  const exports = plugin.package.exports
  if (!(exports && typeof exports === "object" && Object.hasOwn(exports, subpath)) &&
      !lstatSync(join(plugin.dir, file), { throwIfNoEntry: false })) return []
  try {
    validate(plugin)
    return []
  } catch {
    return [{
      id: "KIT_PRESENTATION", level: "error", path: file,
      message: "Invalid presentation, package exports or referenced artwork",
      fix: "check the sidecar, manifest, exports and local icon files against docs/reference/presentation.md",
    }]
  }
}
