/**
 * The local readers against the synthetic public release-contract vector corpus. These vectors are test data only;
 * passing them is not a seal, a release claim or a qualification receipt.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import {
  checkBetaPair,
  checkBundle,
  checkDependencyReceipts,
  checkInventory,
  checkReceipt,
  checkReleaseAgainstBundle,
  checkReleaseManifest,
  checkReleaseProfile,
  checkStagedDependency,
  checkVerifiedReceipt,
} from "../src/release.ts"

interface VectorCase {
  readonly id: string
  readonly validator: string
  readonly document: Record<string, unknown>
  readonly context?: Record<string, unknown>
  readonly error_contains?: string
}

interface CorpusFileProvenance {
  readonly file: string
  readonly cases: number
  readonly sha256: string
}

interface Corpus {
  readonly schema: string
  readonly note: string
  readonly provenance: {
    readonly repository: string
    readonly path: string
    readonly commit: string
    readonly positive: CorpusFileProvenance
    readonly negative: CorpusFileProvenance
  }
  readonly positive: readonly VectorCase[]
  readonly negative: readonly VectorCase[]
}

const root = dirname(fileURLToPath(import.meta.url))
const corpus = JSON.parse(readFileSync(join(root, "fixtures", "release", "vectors.json"), "utf8")) as Corpus
const APPLICABLE_VALIDATORS = new Set(["tag-version", "profile", "inventory", "release", "staged-dependency", "bundle", "receipt", "verified-release", "release-bundle", "dependency-receipts"])
const EXPECTED_POSITIVE_VALIDATORS: Readonly<Record<string, number>> = {
  "tag-version": 4,
  profile: 6,
  inventory: 2,
  release: 11,
  "staged-dependency": 1,
  bundle: 1,
  receipt: 1,
  "verified-release": 1,
  "release-bundle": 1,
  "dependency-receipts": 2,
  "plan-tag": 3,
  ledger: 4,
  "ledger-transition": 8,
  cyclonedx: 1,
}
const EXPECTED_NEGATIVE_VALIDATORS: Readonly<Record<string, number>> = {
  "tag-version": 10,
  profile: 4,
  inventory: 22,
  release: 48,
  "staged-dependency": 6,
  bundle: 9,
  receipt: 7,
  "verified-release": 2,
  "release-bundle": 2,
  "dependency-receipts": 10,
  "plan-tag": 13,
  ledger: 28,
  "ledger-transition": 22,
  cyclonedx: 6,
  publication: 2,
}
const EXPECTED_APPLICABLE_POSITIVE = 30
const EXPECTED_APPLICABLE_NEGATIVE = 120
const applicablePositive = corpus.positive.filter((vector) => APPLICABLE_VALIDATORS.has(vector.validator))
const applicableNegative = corpus.negative.filter((vector) => APPLICABLE_VALIDATORS.has(vector.validator))

const countsByValidator = (cases: readonly VectorCase[]): Record<string, number> => {
  const counts: Record<string, number> = {}
  for (const item of cases) counts[item.validator] = (counts[item.validator] ?? 0) + 1
  return counts
}

function problemsOf(vector: VectorCase): string[] {
  const document = vector.document
  const context = vector.context ?? {}
  const asOf = typeof context["as_of"] === "string" ? context["as_of"] : undefined
  switch (vector.validator) {
    case "tag-version":
      return checkBetaPair(document["tag"], document["version"])
    case "profile":
      return checkReleaseProfile(document)
    case "inventory":
      return checkInventory(document)
    case "release":
      return checkReleaseManifest(document, { inventory: context["inventory"], asOf })
    case "staged-dependency":
      return checkStagedDependency(document)
    case "bundle":
      return checkBundle(document, { asOf })
    case "receipt":
      return checkReceipt(document, { bundle: context["bundle"], asOf })
    case "verified-release": {
      const release = document["release"]
      const bundle = document["bundle"]
      const receipt = document["receipt"]
      return [...checkReleaseAgainstBundle(release, bundle, { asOf }), ...checkVerifiedReceipt(receipt, { bundle, asOf })]
    }
    case "release-bundle":
      return checkReleaseAgainstBundle(document["release"], document["bundle"], { asOf })
    case "dependency-receipts":
      return checkDependencyReceipts(document["dependencies"], document["receipts"], { asOf })
    default:
      throw new Error(`the fixture has an unsupported validator ${vector.validator}`)
  }
}

test("the synthetic vector corpus is the exact 46 positive and 191 negative projection with provenance", () => {
  assert.equal(corpus.schema, "release-vectors.v1")
  assert.deepEqual(corpus.provenance, {
    repository: "we-the-rebel-alliance/.github",
    path: "scripts/release-contract/vectors",
    commit: "3a90d06d28023ba90fb2d9c9f1c3c5c11db94402",
    positive: { file: "positive.json", cases: 46, sha256: "d090eba00566aca3ef0ad7aac2d6b3adb11f3bb812eeaff1c2227200f2e378e7" },
    negative: { file: "negative.json", cases: 191, sha256: "828442ebfc81b34b21dbd837cc3fe45fbaf8246da0365da98ddece51c544639c" },
  })
  assert.equal(corpus.positive.length, 46)
  assert.equal(corpus.negative.length, 191)
  assert.deepEqual(countsByValidator(corpus.positive), EXPECTED_POSITIVE_VALIDATORS)
  assert.deepEqual(countsByValidator(corpus.negative), EXPECTED_NEGATIVE_VALIDATORS)
  const ids = new Set<string>()
  for (const vector of [...corpus.positive, ...corpus.negative]) {
    assert.equal(ids.has(vector.id), false, `duplicate corpus id ${vector.id}`)
    ids.add(vector.id)
  }
  const positiveKeys = new Set(["id", "validator", "document", "context"])
  const negativeKeys = new Set(["id", "validator", "document", "context", "error_contains"])
  for (const vector of corpus.positive) {
    assert.ok(Object.keys(vector).every((key) => positiveKeys.has(key)), `unexpected positive field in ${vector.id}`)
    assert.equal(Object.hasOwn(vector, "error_contains"), false, vector.id)
  }
  for (const vector of corpus.negative) {
    assert.ok(Object.keys(vector).every((key) => negativeKeys.has(key)), `unexpected negative field in ${vector.id}`)
    assert.equal(typeof vector.error_contains, "string", vector.id)
    assert.notEqual(vector.error_contains, "", vector.id)
  }
})

test("the applicable validators cover every shared kind and exact count", () => {
  assert.equal(applicablePositive.length, EXPECTED_APPLICABLE_POSITIVE)
  assert.equal(applicableNegative.length, EXPECTED_APPLICABLE_NEGATIVE)
  assert.deepEqual(Object.keys(countsByValidator(applicablePositive)).sort(), [...APPLICABLE_VALIDATORS].sort())
  assert.deepEqual(Object.keys(countsByValidator(applicableNegative)).sort(), [...APPLICABLE_VALIDATORS].sort())
  assert.deepEqual(countsByValidator(applicablePositive), {
    "tag-version": 4,
    profile: 6,
    inventory: 2,
    release: 11,
    "staged-dependency": 1,
    bundle: 1,
    receipt: 1,
    "verified-release": 1,
    "release-bundle": 1,
    "dependency-receipts": 2,
  })
  assert.deepEqual(countsByValidator(applicableNegative), {
    "tag-version": 10,
    profile: 4,
    inventory: 22,
    release: 48,
    "staged-dependency": 6,
    bundle: 9,
    receipt: 7,
    "verified-release": 2,
    "release-bundle": 2,
    "dependency-receipts": 10,
  })
})

test("every applicable positive release-contract vector is accepted", () => {
  for (const vector of applicablePositive) {
    assert.deepEqual(problemsOf(vector), [], vector.id)
  }
})

test("every applicable negative release-contract vector is refused with its stated reason", () => {
  for (const vector of applicableNegative) {
    const problems = problemsOf(vector)
    assert.ok(problems.length > 0, `${vector.id} was accepted`)
    assert.ok(
      problems.some((problem) => problem.includes(vector.error_contains ?? "")),
      `${vector.id} expected ${JSON.stringify(vector.error_contains)}, got ${JSON.stringify(problems)}`,
    )
  }
})
