// Compare two independently installed packages. Resolve only below the supplied package directories.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { realpathSync } from "node:fs"
import { join, resolve, sep } from "node:path"

const name = "@we-the-rebel-alliance/plugin-contract"
function installation(path) {
  const directory = realpathSync(resolve(path))
  const load = createRequire(join(directory, "package.json"))
  return (suffix = "") => {
    const file = load.resolve(name + suffix)
    assert.ok(realpathSync(file).startsWith(directory + sep), `Unexpected resolution for ${name}${suffix}`)
    return load(file)
  }
}

assert.equal(process.argv.length, 4, "Pass the installed v1 and v2 package directories in that order.")
const previous = installation(process.argv[2])
const current = installation(process.argv[3])
const fixture = (key) => current(`/fixtures/v2/${key}.json`)
const pair = [fixture("legacy"), fixture("capabilities")]
for (const [index, load] of [previous, current].entries()) {
  const version = index + 1
  assert.deepEqual(load().SUPPORTED_CONTRACT_VERSIONS, [version])
  const { checkManifest } = load("/manifest")
  for (const candidate of pair) assert.equal(checkManifest(candidate).ok, candidate.version === version)
  for (const bad of [undefined, null, true, String(version), 3]) {
    assert.equal(checkManifest({ ...pair[index], version: bad }).ok, false)
  }
}
assert.equal(current("/schemas/capabilities.json").properties.version.const, 2)
const { consentHash, manifestHash } = current("/manifest")
for (const row of fixture("hashes")) {
  const manifest = JSON.parse(row.canonical)
  assert.equal(manifestHash(manifest), row.manifestHash)
  assert.equal(consentHash(manifest), row.consentHash)
}
console.log("Both installed readers accepted their own wire and rejected the other. Packaged hashes match.")
