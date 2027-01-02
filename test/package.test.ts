import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, test } from "node:test"
import { CONTRACT_VERSION, SUPPORTED_CONTRACT_VERSIONS } from "../src/index.ts"
import { PSYCHOSCRIPT_PIN } from "../src/internal/host/codemode.ts"
import { validator } from "../src/internal/validator.ts"
import * as z from "zod"

describe("the package", () => {
  test("is @we-the-rebel-alliance/plugin-contract at 0.8.5 and exports passive sync observations alongside the host modules", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
    assert.equal(pkg.name, "@we-the-rebel-alliance/plugin-contract")
    assert.equal(pkg.version, "0.8.5")
    assert.deepEqual(pkg.exports["./sync-observation"], { types: "./dist/sync-observation.d.ts", default: "./dist/sync-observation.js" })
    assert.equal(pkg.repository.url, "git+https://github.com/we-the-rebel-alliance/plugin-contract.git")
    assert.deepEqual(pkg.exports["./outputs"], { types: "./dist/outputs.d.ts", default: "./dist/outputs.js" })
    assert.deepEqual(pkg.exports["./catalog"], { types: "./dist/catalog.d.ts", default: "./dist/catalog.js" })
    assert.deepEqual(pkg.exports["./credentials"], { types: "./dist/credentials.d.ts", default: "./dist/credentials.js" })
    assert.deepEqual(pkg.exports["./presentation"], { types: "./dist/presentation.d.ts", default: "./dist/presentation.js" })
    assert.deepEqual(pkg.exports["./service"], { types: "./dist/service.d.ts", default: "./dist/service.js" })
    assert.deepEqual(pkg.exports["./host-work"], { types: "./dist/host-work.d.ts", default: "./dist/host-work.js" })
    assert.equal(pkg.exports["./registry"], undefined)
    assert.equal(pkg.exports["./list"], undefined)
    assert.equal(pkg.exports["./broker-client"], undefined)
  })

  test("pins Psychoscript 0.20.0 matching OpenCode 2.6.7 @opencode/codemode", () => {
    const psycho = JSON.parse(readFileSync(new URL("../node_modules/psychoscript/package.json", import.meta.url), "utf8"))
    const codemode = JSON.parse(readFileSync(new URL("../node_modules/@opencode/codemode/package.json", import.meta.url), "utf8"))
    assert.equal(psycho.version, PSYCHOSCRIPT_PIN.npm)
    assert.equal(codemode.dependencies.psychoscript, PSYCHOSCRIPT_PIN.npm)
  })

  test("implements contract version 2 and reads it", () => {
    assert.equal(CONTRACT_VERSION, 2)
    assert.ok(SUPPORTED_CONTRACT_VERSIONS.includes(CONTRACT_VERSION))
  })

  test("depends on nothing at run time", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
    assert.equal(pkg.dependencies, undefined)
    assert.equal(pkg.peerDependencies, undefined)
    assert.equal(pkg.optionalDependencies, undefined)
  })

  test("resolves no cross-spawn below 7.1.0, past GHSA-ghv9-86vm-4v8m", () => {
    const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8")) as {
      packages?: Record<string, { version?: string }>
    }
    const versions = Object.entries(lock.packages ?? {})
      .filter(([path]) => path === "node_modules/cross-spawn" || path.endsWith("/node_modules/cross-spawn"))
      .map(([, entry]) => entry.version)
    assert.ok(versions.length > 0, "the lockfile still resolves cross-spawn")
    for (const version of versions) {
      const [major = 0, minor = 0] = (version ?? "").split(".").map(Number)
      assert.ok(major > 7 || (major === 7 && minor >= 1), `cross-spawn ${version ?? ""} is below the fixed 7.1.0`)
    }
  })
})

describe("a validator", () => {
  const point = validator("point", z.object({ x: z.number(), label: z.string().optional() }).strict())

  test("parses a valid value", () => {
    assert.deepEqual(point.check({ x: 1 }), { ok: true, value: { x: 1 } })
    assert.deepEqual(point.parse({ x: 2, label: "two" }), { x: 2, label: "two" })
  })

  test("names every problem by its path", () => {
    const checked = point.check({ x: "one", y: 2 })
    assert.equal(checked.ok, false)
    if (checked.ok) return
    assert.ok(checked.problems.some((problem) => problem.startsWith("x: ")))
    assert.ok(checked.problems.some((problem) => problem.includes("y")))
    assert.throws(() => point.parse({}), /point: the value breaks the schema/)
  })

  test("generates JSON Schema", () => {
    const schema = point.jsonSchema()
    assert.equal(schema["type"], "object")
    assert.deepEqual(schema["required"], ["x"])
    assert.equal(schema["additionalProperties"], false)
  })
})
