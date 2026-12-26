import assert from "node:assert/strict"
import { describe, test } from "node:test"
import {
  exactSchemaEvaluatorSupported,
  isExactMultiple,
  jsonSchemaNumberEvaluation,
  jsonSchemaNumberProblems,
  jsonSchemaSupportProblems,
  jsonSchemaValidator,
} from "../src/internal/validator.ts"
import { validate, validateWithDetails } from "../src/register/validate.ts"

describe("exact JSON Schema multipleOf validation", () => {
  test("decimal multipleOf is canonical binary64 exact, not a floating tolerance", () => {
    assert.equal(isExactMultiple(1.0000000000000002, 0.000001), false)
    assert.equal(isExactMultiple(1e-6, 0.000001), true)
    assert.equal(isExactMultiple(1e9, 0.000001), true)
    assert.equal(isExactMultiple(9007199254.7409904, 0.000001), true)
    assert.equal(isExactMultiple(1000000000.0000001, 0.000001), false)
    assert.equal(isExactMultiple(600000000.0000001, 0.000001), false)

    const bounded = { type: "number", minimum: 0, maximum: 9007199254.74099, multipleOf: 0.000001 }
    assert.equal(validate(bounded, 1.0000000000000002).ok, false)
    assert.equal(validate(bounded, 600000000.0000001).ok, false)
    assert.equal(validate(bounded, 1e9).ok, true)
    assert.equal(validate(bounded, 9007199254.7409904).ok, true)
    assert.equal(validate(bounded, 9007199254.7409907).ok, false)
    assert.equal(jsonSchemaNumberProblems(bounded, 600000000.0000001).length, 1)
  })

  test("anyOf and oneOf apply only the matching branch", () => {
    const branchSchema = {
      anyOf: [
        { type: "number", maximum: 1, multipleOf: 0.5 },
        { type: "number", minimum: 2, multipleOf: 1 },
      ],
    }
    assert.deepEqual(jsonSchemaNumberProblems(branchSchema, 0.5), [])
    assert.equal(validate(branchSchema, 0.5).ok, true)
    assert.equal(validate(branchSchema, 2).ok, true)
    assert.ok(jsonSchemaNumberProblems(branchSchema, 2.5).length > 0)
    assert.equal(validate(branchSchema, 2.5).ok, false)

    const exclusiveSchema = {
      oneOf: [
        { type: "number", maximum: 1, multipleOf: 0.5 },
        { type: "number", minimum: 2, multipleOf: 1 },
      ],
    }
    assert.deepEqual(jsonSchemaNumberProblems(exclusiveSchema, 0.5), [])
    assert.equal(validate(exclusiveSchema, 0.5).ok, true)
    assert.equal(validate(exclusiveSchema, 2).ok, true)
    assert.ok(jsonSchemaNumberProblems(exclusiveSchema, 2.5).length > 0)
    assert.equal(validate(exclusiveSchema, 2.5).ok, false)

    // zod's tolerant multipleOf matches branch 1 for 1.0000000000000002; exact decimal does not. The exact branch 2 is
    // the single valid branch, so the oneOf is valid even though tolerant zod reports two matches.
    const tolerantOneOf = {
      oneOf: [
        { type: "number", maximum: 2, multipleOf: 0.000001 },
        { type: "number", minimum: 1.0000000000000002, maximum: 1.0000000000000002 },
      ],
    }
    assert.deepEqual(jsonSchemaNumberProblems(tolerantOneOf, 1.0000000000000002), [])
    assert.equal(validate(tolerantOneOf, 1.0000000000000002).ok, true)
    assert.equal(validateWithDetails(tolerantOneOf, 1.0000000000000002).ok, true)
    assert.equal(jsonSchemaValidator("tolerant-one-of", tolerantOneOf as Record<string, unknown>).check(1.0000000000000002).ok, true)

    // Two exact matches fail closed with a non-empty issue and code.
    const twoMatches = { $defs: { unused: { multipleOf: 0.5 } }, oneOf: [{ type: "number" }, { type: "number" }] }
    const evaluated = jsonSchemaNumberEvaluation(twoMatches, 1.0000000000000002)
    assert.equal(evaluated.checked, true)
    assert.equal(evaluated.valid, false)
    assert.ok(evaluated.issues.length > 0)
    assert.equal(evaluated.issues[0]!.code, "invalid_union")
    assert.equal(validate(twoMatches, 1.0000000000000002).ok, false)
    const matched = validateWithDetails(twoMatches, 1.0000000000000002)
    assert.equal(matched.ok, false)
    if (!matched.ok) {
      assert.equal(matched.problem.code, "invalid_union")
      assert.equal(matched.problem.path, "/")
      assert.ok(matched.problems.length > 0)
    }
  })

  test("not.not, contains and if/else fail closed with issues and paths", () => {
    const notNot = { not: { not: { type: "number", multipleOf: 0.5 } } }
    const evaluated = jsonSchemaNumberEvaluation(notNot, 0.75)
    assert.equal(evaluated.checked, true)
    assert.equal(evaluated.valid, false)
    assert.ok(evaluated.issues.length > 0)
    assert.equal(evaluated.issues[0]!.code, "invalid_value")
    assert.equal(validate(notNot, 0.75).ok, false)
    assert.equal(validate(notNot, 0.5).ok, true)

    const contains = { type: "array", contains: { type: "number", multipleOf: 0.5 } }
    const containsEvaluation = jsonSchemaNumberEvaluation(contains, [0.3])
    assert.equal(containsEvaluation.valid, false)
    assert.ok(containsEvaluation.issues.length > 0)
    assert.equal(validate(contains, [0.3]).ok, false)
    assert.equal(validate(contains, [0.5]).ok, true)

    const conditional = {
      type: "object",
      properties: { x: { type: "number", multipleOf: 0.5 } },
      if: { type: "object", properties: { x: { const: 1 } } },
      then: { type: "object", properties: { x: { type: "number", multipleOf: 0.5 } } },
      else: { type: "object", properties: { x: { type: "string" } } },
    }
    const conditionalEvaluation = jsonSchemaNumberEvaluation(conditional, { x: 2 })
    assert.equal(conditionalEvaluation.valid, false)
    assert.ok(conditionalEvaluation.issues.length > 0)
    const conditionalChecked = validateWithDetails(conditional, { x: 2 })
    assert.equal(conditionalChecked.ok, false)
    if (!conditionalChecked.ok) {
      assert.equal(conditionalChecked.problem.code, "invalid_type")
      assert.equal(conditionalChecked.problem.path, "/x")
    }

    const invalidMultiple = { type: "number", multipleOf: 0 }
    const invalidEvaluation = jsonSchemaNumberEvaluation(invalidMultiple, 1)
    assert.equal(invalidEvaluation.valid, false)
    assert.ok(invalidEvaluation.issues.length > 0)
    assert.equal(validate(invalidMultiple, 1).ok, false)
  })

  test("unsupported keywords, non-fragment references and invalid regexes fail closed", () => {
    const unevaluated = {
      type: "object",
      properties: { x: { type: "number", multipleOf: 0.5 } },
      unevaluatedProperties: false,
    }
    assert.equal(validate(unevaluated, { x: 1.5, y: 2 }).ok, false)
    assert.ok(jsonSchemaNumberProblems(unevaluated, { x: 1.5, y: 2 }).length > 0)
    assert.equal(jsonSchemaValidator("unevaluated", unevaluated as Record<string, unknown>).check({ x: 1.5, y: 2 }).ok, false)

    const unevaluatedItems = { type: "array", items: { type: "number" }, unevaluatedItems: false }
    assert.equal(validate(unevaluatedItems, [1, 2]).ok, false)

    const nonFragmentId = { $id: "https://example.test/schema", type: "number" }
    assert.equal(validate(nonFragmentId, 1).ok, false)
    const nonFragmentRef = { type: "object", properties: { x: { $ref: "other.json#/x" } } }
    assert.equal(validate(nonFragmentRef, { x: 1 }).ok, false)

    const badPattern = { type: "string", pattern: "[" }
    assert.equal(validate(badPattern, "x").ok, false)
    const badPatternChecked = validateWithDetails(badPattern, "x")
    assert.equal(badPatternChecked.ok, false)
    if (!badPatternChecked.ok) assert.ok(badPatternChecked.problems.length > 0)
    const badPatternProperties = { type: "object", patternProperties: { "[": { type: "number", multipleOf: 0.5 } } }
    assert.equal(validate(badPatternProperties, { a: 1 }).ok, false)
  })

  test("allOf applies every branch and reports its exact path", () => {
    const schema = {
      allOf: [
        { type: "number", multipleOf: 0.5 },
        { type: "number", multipleOf: 0.25 },
      ],
    }
    assert.deepEqual(jsonSchemaNumberProblems(schema, 0.5), [])
    const problems = jsonSchemaNumberProblems(schema, 0.375)
    assert.ok(problems.some((problem) => problem.includes("multiple of 0.5")))
  })

  test("$ref and $defs resolve exact constraints and paths", () => {
    const schema = {
      $defs: {
        price: {
          type: "object",
          properties: { usd: { type: "number", multipleOf: 0.01 } },
          required: ["usd"],
          additionalProperties: false,
        },
      },
      type: "object",
      properties: { item: { $ref: "#/$defs/price" } },
      required: ["item"],
    }
    assert.deepEqual(jsonSchemaNumberProblems(schema, { item: { usd: 1.01 } }), [])
    assert.equal(validate(schema, { item: { usd: 1.01 } }).ok, true)
    const problems = jsonSchemaNumberProblems(schema, { item: { usd: 1.005 } })
    assert.deepEqual(problems, ["item.usd: must be a multiple of 0.01"])
    const checked = validateWithDetails(schema, { item: { usd: 1.005 } })
    assert.equal(checked.ok, false)
    if (!checked.ok) {
      assert.equal(checked.problem.code, "not_multiple_of")
      assert.equal(checked.problem.path, "/item/usd")
    }
  })

  test("additionalProperties validates values and redacts caller-supplied keys from paths", () => {
    const schema = {
      type: "object",
      properties: {
        payload: {
          type: "object",
          properties: { fixed: { type: "string" } },
          additionalProperties: { type: "number", multipleOf: 0.01 },
        },
      },
    }
    assert.deepEqual(jsonSchemaNumberProblems(schema, { payload: { fixed: "x", price: 1.01 } }), [])
    assert.equal(validate(schema, { payload: { fixed: "x", price: 1.01 } }).ok, true)
    assert.deepEqual(jsonSchemaNumberProblems(schema, { payload: { fixed: "x", price: 1.005 } }), ["payload: must be a multiple of 0.01"])
    const canary = "CANARY_CALLER_KEY_9911"
    const checked = validateWithDetails(schema, { payload: { fixed: "x", [canary]: 1.005 } })
    assert.equal(checked.ok, false)
    if (!checked.ok) {
      assert.equal(checked.problem.code, "not_multiple_of")
      assert.equal(checked.problem.path, "/payload")
      assert.equal(checked.problem.unknownKeyCount, 1)
      assert.equal(String(checked.problem.path).includes(canary), false)
      assert.equal(checked.problems.join("\n").includes(canary), false)
    }
  })

  test("patternProperties validates matching keys and redacts caller-supplied key names", () => {
    const schema = {
      type: "object",
      patternProperties: { "^n_": { type: "number", multipleOf: 0.1 } },
      additionalProperties: false,
    }
    assert.deepEqual(jsonSchemaNumberProblems(schema, { n_a: 0.3 }), [])
    assert.equal(validate(schema, { n_a: 0.3 }).ok, true)
    const canary = "n_CANARY_CALLER_KEY_9911"
    assert.deepEqual(jsonSchemaNumberProblems(schema, { [canary]: 0.30000000000000004 }), ["the value: must be a multiple of 0.1"])
    const checked = validateWithDetails(schema, { [canary]: 0.30000000000000004 })
    assert.equal(checked.ok, false)
    if (!checked.ok) {
      assert.equal(checked.problem.code, "not_multiple_of")
      assert.equal(checked.problem.path, "/")
      assert.equal(checked.problem.unknownKeyCount, 1)
      assert.equal(String(checked.problem.path).includes(canary), false)
      assert.equal(checked.problems.join("\n").includes(canary), false)
    }
  })

  test("prefixItems validates tuple positions and items validates the rest", () => {
    const schema = {
      type: "array",
      prefixItems: [
        { type: "number", multipleOf: 1 },
        { type: "number", multipleOf: 0.25 },
      ],
      items: { type: "boolean" },
    }
    assert.deepEqual(jsonSchemaNumberProblems(schema, [1, 0.75, true]), [])
    assert.equal(validate(schema, [1, 0.75, true]).ok, true)
    assert.deepEqual(jsonSchemaNumberProblems(schema, [1, 0.7, true]), ["[1]: must be a multiple of 0.25"])
    const checked = validateWithDetails(schema, [1, 0.7, true])
    assert.equal(checked.ok, false)
    if (!checked.ok) {
      assert.equal(checked.problem.code, "not_multiple_of")
      assert.equal(checked.problem.path, "/1")
    }
  })

  test("if/then/else selects the exact branch and condition", () => {
    const schema = {
      type: "object",
      properties: {
        kind: { type: "string" },
        n: { type: "number" },
        usd: { type: "number" },
      },
      required: ["kind", "usd"],
      if: {
        type: "object",
        properties: { kind: { const: "a" }, n: { type: "number", multipleOf: 0.5 } },
        required: ["kind", "n"],
      },
      then: { type: "object", properties: { usd: { type: "number", multipleOf: 0.1 } } },
      else: { type: "object", properties: { usd: { type: "number", multipleOf: 0.2 } } },
    }
    assert.deepEqual(jsonSchemaNumberProblems(schema, { kind: "a", n: 1, usd: 0.3 }), [])
    assert.equal(validate(schema, { kind: "a", n: 1, usd: 0.3 }).ok, true)
    assert.deepEqual(jsonSchemaNumberProblems(schema, { kind: "a", n: 0.75, usd: 0.4 }), [])
    assert.equal(validate(schema, { kind: "a", n: 0.75, usd: 0.4 }).ok, true)
    assert.equal(validate(schema, { kind: "a", n: 1, usd: 0.35 }).ok, false)
    assert.equal(validate(schema, { kind: "a", n: 0.75, usd: 0.3 }).ok, false)
    const checked = validateWithDetails(schema, { kind: "a", n: 0.75, usd: 0.3 })
    assert.equal(checked.ok, false)
    if (!checked.ok) {
      assert.equal(checked.problem.code, "not_multiple_of")
      assert.equal(checked.problem.path, "/usd")
    }
  })

  test("malformed container keywords fail closed across every entry point", () => {
    const schemas: readonly Record<string, unknown>[] = [
      { allOf: "bad", multipleOf: 0.5 },
      { oneOf: { a: { unevaluatedProperties: false } }, multipleOf: 0.5 },
      { anyOf: {}, multipleOf: 0.5 },
      { prefixItems: {}, multipleOf: 0.5 },
      { properties: [], multipleOf: 0.5 },
      { patternProperties: "bad", multipleOf: 0.5 },
      { $defs: [], multipleOf: 0.5 },
      { definitions: null, multipleOf: 0.5 },
      { dependentSchemas: [], multipleOf: 0.5 },
    ]
    for (const schema of schemas) {
      assert.equal(exactSchemaEvaluatorSupported(schema), false, JSON.stringify(schema))
      assert.ok(jsonSchemaSupportProblems(schema).length > 0, JSON.stringify(schema))
      assert.ok(jsonSchemaNumberProblems(schema, 1).length > 0, JSON.stringify(schema))
      assert.equal(validate(schema, 1).ok, false, JSON.stringify(schema))
      const checked = validateWithDetails(schema, 1)
      assert.equal(checked.ok, false, JSON.stringify(schema))
      if (!checked.ok) {
        assert.equal(checked.problem.code, "invalid_value", JSON.stringify(schema))
        assert.equal(checked.problem.path, "/", JSON.stringify(schema))
        assert.ok(checked.problems.length > 0, JSON.stringify(schema))
        assert.ok(checked.problem.count >= 1, JSON.stringify(schema))
      }
      const checkedValidator = jsonSchemaValidator("malformed", schema).check(1)
      assert.equal(checkedValidator.ok, false, JSON.stringify(schema))
      if (!checkedValidator.ok) assert.ok(checkedValidator.problems.length > 0, JSON.stringify(schema))
    }
  })

  test("redactedKeys counts distinct untrusted keys along the path", () => {
    const nested = {
      type: "object",
      patternProperties: {
        "^a": {
          type: "object",
          patternProperties: { "^b": { type: "number", multipleOf: 0.01 } },
        },
      },
    }
    const checked = validateWithDetails(nested, { a1: { b1: 1.005 } })
    assert.equal(checked.ok, false)
    if (!checked.ok) {
      assert.equal(checked.problem.code, "not_multiple_of")
      assert.equal(checked.problem.path, "/")
      assert.equal(checked.problem.unknownKeyCount, 2)
      assert.equal(checked.problems.join("\n").includes("a1"), false)
      assert.equal(checked.problems.join("\n").includes("b1"), false)
    }

    const overlapping = {
      type: "object",
      patternProperties: {
        "^a": { type: "number", multipleOf: 0.5 },
        "1$": { type: "number", multipleOf: 0.25 },
      },
    }
    const overlapChecked = validateWithDetails(overlapping, { a1: 0.3 })
    assert.equal(overlapChecked.ok, false)
    if (!overlapChecked.ok) {
      assert.equal(overlapChecked.problem.unknownKeyCount, 1)
      assert.equal(overlapChecked.problems.join("\n").includes("a1"), false)
    }
  })

  test("nested validation errors preserve pointers and field paths", () => {
    const schema = {
      type: "object",
      properties: {
        outer: {
          type: "array",
          items: {
            type: "object",
            properties: { value: { type: "number", multipleOf: 0.01 } },
            required: ["value"],
          },
        },
      },
    }
    const value = { outer: [{ value: 1 }, { value: 1.005 }] }
    assert.deepEqual(jsonSchemaNumberProblems(schema, value), ["outer[1].value: must be a multiple of 0.01"])
    assert.equal(validate(schema, value).ok, false)
    const checked = validateWithDetails(schema, value)
    assert.equal(checked.ok, false)
    if (!checked.ok) {
      assert.equal(checked.problem.code, "not_multiple_of")
      assert.equal(checked.problem.path, "/outer/1/value")
      assert.equal(checked.problem.count, 1)
      assert.deepEqual(checked.problems, ["outer[1].value: must be a multiple of 0.01"])
    }
  })
})
