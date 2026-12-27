import assert from "node:assert/strict"
import { describe, test } from "node:test"
import {
  DECISIONS_PRESS_ROUTES,
  HOST_WORK_ENVELOPE_SCHEMA,
  HOST_WORK_RESULT_SCHEMA,
  HOST_WORK_ROUTES,
  HOST_WORK_WAITING_SCHEMA,
  isHostWorkEnvelope,
  isHostWorkResult,
  isHostWorkWaiting,
  pressChoiceCanonicalJson,
  pressChoiceDigest,
  type PressChoice,
} from "../src/host-work.ts"

const VECTORS: readonly {
  readonly name: string
  readonly choice: PressChoice
  readonly canonical: string
  readonly digest: string
}[] = [
  {
    name: "empty_input",
    choice: { account: "work", action: "acme.noop", input: {}, plugin: "acme", pluginVersion: "1.0.0" },
    canonical: '{"account":"work","action":"acme.noop","input":{},"plugin":"acme","pluginVersion":"1.0.0"}',
    digest: "sha256:f1d1ed613bba92863a5dd47a317643acb25464fd03f381d2fd8cc5d13a99f7fe",
  },
  {
    name: "null_plugin_version",
    choice: { account: "work", action: "acme.reply", input: { body: "Hello" }, plugin: "acme", pluginVersion: null },
    canonical: '{"account":"work","action":"acme.reply","input":{"body":"Hello"},"plugin":"acme","pluginVersion":null}',
    digest: "sha256:ec2d7c9b0752623625bc8079bc0825a89a07ce0a755448eaf3d7c6853e40217d",
  },
  {
    name: "nested_unsorted_objects",
    choice: {
      pluginVersion: "2.3.1",
      plugin: "acme",
      account: "personal",
      action: "acme.ticket.update",
      input: { z: 1, a: { d: true, b: null, c: [{ y: 2, x: 1 }, "item"] }, m: [3, 2, 1] },
    },
    canonical:
      '{"account":"personal","action":"acme.ticket.update","input":{"a":{"b":null,"c":[{"x":1,"y":2},"item"],"d":true},"m":[3,2,1],"z":1},"plugin":"acme","pluginVersion":"2.3.1"}',
    digest: "sha256:c6a7f869745636d08fa1176bcc26ad0ea0fdd231d0276b0984b037886a3f4b7a",
  },
  {
    name: "numbers_and_negative_zero",
    choice: {
      account: "work",
      action: "acme.charge",
      plugin: "acme",
      pluginVersion: "1.2.0",
      input: { zero: 0, negZero: -0, int: 42, neg: -17, frac: 3.14, sci: 333333333.3333333, tiny: 1e-7, huge: 1e21, exactOne: 1 },
    },
    canonical:
      '{"account":"work","action":"acme.charge","input":{"exactOne":1,"frac":3.14,"huge":1e+21,"int":42,"neg":-17,"negZero":0,"sci":333333333.3333333,"tiny":1e-7,"zero":0},"plugin":"acme","pluginVersion":"1.2.0"}',
    digest: "sha256:17688f94fb40806340151682c78a6006c547f3b12d505e2d13d3bc541cb91175",
  },
  {
    name: "non_ascii_text_and_keys",
    choice: {
      account: "work",
      action: "acme.send",
      plugin: "acme",
      pluginVersion: "1.4.0",
      input: {
        "1": "one",
        "€": "euro",
        "\r": "cr",
        ö: "o-umlaut",
        "😀": "emoji",
        "\u0080": "ctrl",
        text: 'café 日本語 🚀 line1\nline2\t"quoted"\\slash',
      },
    },
    canonical:
      '{"account":"work","action":"acme.send","input":{"\\r":"cr","1":"one","text":"café 日本語 🚀 line1\\nline2\\t\\"quoted\\"\\\\slash","\u0080":"ctrl","ö":"o-umlaut","€":"euro","😀":"emoji"},"plugin":"acme","pluginVersion":"1.4.0"}',
    digest: "sha256:92e9aaee9a339b2bce0feb4ef09857a380648dea4a9c37dbb28c71a4d56705c0",
  },
]

describe("pressChoiceDigest (RFC 8785 JCS)", () => {
  test("matches every shared Decisions press-digest vector byte-for-byte", () => {
    for (const vector of VECTORS) {
      assert.equal(pressChoiceCanonicalJson(vector.choice), vector.canonical, vector.name)
      assert.equal(pressChoiceDigest(vector.choice), vector.digest, vector.name)
    }
  })

  test("rejects non-finite numbers, undefined fields and lone surrogates", () => {
    assert.throws(
      () => pressChoiceDigest({ account: "w", action: "a", input: { n: Number.NaN }, plugin: "p", pluginVersion: "1" }),
      /non-finite/,
    )
    assert.throws(
      () => pressChoiceDigest({ account: "w", action: "a", input: { u: undefined }, plugin: "p", pluginVersion: "1" }),
      /undefined/,
    )
    assert.throws(
      () => pressChoiceDigest({ account: "w", action: "a", input: { s: "\ud800" }, plugin: "p", pluginVersion: "1" }),
      /surrogate/,
    )
  })
})

describe("shared host-work wire schemas", () => {
  test("keeps Decisions beta.6 endpoints intact alongside shared host-work routes", () => {
    assert.deepEqual(DECISIONS_PRESS_ROUTES, {
      capabilities: "/v1/capabilities",
      claim: "/v1/outbox/claim",
      waiting: "/v1/outbox/{id}/waiting",
      receipt: "/v1/outbox/{id}/receipt",
    })
    assert.deepEqual(HOST_WORK_ROUTES, {
      list: "/v1/host-work",
      waiting: "/v1/host-work/{id}/waiting",
      result: "/v1/host-work/{id}/result",
    })
  })

  test("validates read and act_commit envelopes with lease fencing and pressProof matching id", () => {
    const readEnv = {
      id: "wk_1",
      kind: "read",
      consumer: "artifacts",
      workerId: "host_1",
      attemptCount: 1,
      lockedUntil: "2026-12-27T20:00:00Z",
      origin: { type: "page", id: "pg_1", ownerPrincipalId: "prn_1" },
      request: {
        package: "@example/source-plugin",
        version: "0.0.0-beta.1",
        source: "items",
        account: "work",
        since: "2026-12-01T00:00:00Z",
      },
      createdAt: "2026-12-27T19:50:00Z",
      expiresAt: "2026-12-27T20:10:00Z",
    }
    assert.equal(isHostWorkEnvelope(readEnv), true)
    assert.equal(HOST_WORK_ENVELOPE_SCHEMA.check(readEnv).ok, true)

    const digest = pressChoiceDigest(VECTORS[0]!.choice)
    const commitEnv = {
      ...readEnv,
      id: "wk_2",
      kind: "act_commit",
      consumer: "decisions",
      request: {
        package: "@example/source-plugin",
        version: "0.0.0-beta.1",
        action: "acme.noop",
        account: "work",
        input: {},
        pressProof: {
          workId: "wk_2",
          action: "acme.noop",
          inputHash: digest,
          account: "work",
          pressedBy: "prn_1",
          iat: 1_700_000_000,
          exp: 1_700_000_060,
        },
      },
    }
    assert.equal(isHostWorkEnvelope(commitEnv), true)

    const missingProof = {
      ...commitEnv,
      request: { ...commitEnv.request, pressProof: undefined },
    }
    delete (missingProof.request as Record<string, unknown>)["pressProof"]
    assert.equal(isHostWorkEnvelope(missingProof), false)

    const mismatchedWorkId = {
      ...commitEnv,
      request: { ...commitEnv.request, pressProof: { ...commitEnv.request.pressProof, workId: "wk_other" } },
    }
    assert.equal(isHostWorkEnvelope(mismatchedWorkId), false)

    const mismatchedAction = {
      ...commitEnv,
      request: { ...commitEnv.request, pressProof: { ...commitEnv.request.pressProof, action: "acme.other" } },
    }
    assert.equal(isHostWorkEnvelope(mismatchedAction), false)

    const mismatchedAccount = {
      ...commitEnv,
      request: { ...commitEnv.request, pressProof: { ...commitEnv.request.pressProof, account: "personal" } },
    }
    assert.equal(isHostWorkEnvelope(mismatchedAccount), false)

    const proofOnPreview = {
      ...commitEnv,
      kind: "act_preview" as const,
    }
    assert.equal(isHostWorkEnvelope(proofOnPreview), false)

    const rolledDate = {
      ...commitEnv,
      createdAt: "2026-02-31T00:00:00Z",
    }
    assert.equal(isHostWorkEnvelope(rolledDate), false)

    // Getter TOCTOU must not bypass strict RFC 8785 JCS validation.
    let flips = 0
    const flipInput: Record<string, unknown> = {}
    Object.defineProperty(flipInput, "v", {
      enumerable: true,
      get() {
        flips += 1
        return flips === 1 ? "safe" : "\ud800"
      },
    })
    const flipCanonical = pressChoiceCanonicalJson({
      account: "work",
      action: "acme.noop",
      input: flipInput,
      plugin: "acme",
      pluginVersion: "1.0.0",
    })
    assert.equal(flips, 1)
    assert.equal(flipCanonical.includes("safe"), true)

    // Deep nesting exceeds MAX_JCS_DEPTH (64).
    let deep: Record<string, unknown> = { leaf: 1 }
    for (let i = 0; i < 70; i++) deep = { next: deep }
    assert.throws(() =>
      pressChoiceCanonicalJson({
        account: "work",
        action: "acme.noop",
        input: deep,
        plugin: "acme",
        pluginVersion: "1.0.0",
      }),
    )

    // Non-plain choice object is rejected.
    class FakeChoice {
      account = "work"
      action = "acme.noop"
      input = {}
      plugin = "acme"
      pluginVersion = "1.0.0"
    }
    assert.throws(() => pressChoiceCanonicalJson(new FakeChoice()))
  })

  test("validates waiting heartbeat and all four distinct result outcomes", () => {
    const waiting = { id: "wk_1", workerId: "host_1", attemptCount: 2, lockedUntil: "2026-12-27T20:05:00Z" }
    assert.equal(isHostWorkWaiting(waiting), true)
    assert.equal(HOST_WORK_WAITING_SCHEMA.check(waiting).ok, true)
    assert.equal(isHostWorkWaiting({ ...waiting, attemptCount: 0 }), false)

    const base = { id: "wk_1", workerId: "host_1", attemptCount: 1, idempotencyKey: "idem_1" }
    for (const result of [
      { ...base, outcome: "confirmed", data: { ok: true } },
      { ...base, outcome: "failed", code: "RATE_LIMITED", message: "slow down", retryAfterSec: 30 },
      { ...base, outcome: "declined", reason: "Person declined the confirmation." },
      { ...base, outcome: "uncertain", code: "UNAVAILABLE", message: "timeout", reconcileBy: "holder" },
    ]) {
      assert.equal(isHostWorkResult(result), true)
      assert.equal(HOST_WORK_RESULT_SCHEMA.check(result).ok, true)
    }

    assert.equal(isHostWorkResult({ ...base, outcome: "uncertain", code: "UNAVAILABLE", message: "timeout", reconcileBy: "retry" }), false)
    assert.equal(isHostWorkResult({ ...base, outcome: "ok" }), false)
  })
})
