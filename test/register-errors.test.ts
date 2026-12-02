import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { refusal, refusalOf, RegisterError } from "../src/register.ts"
import { refuse } from "../src/register/errors.ts"

const shortfall = { what: "Google Calendar: change your events", fix: "sign_in" as const, signIn: { access: "write" } }

describe("a refusal", () => {
  test("keeps the one sentence, and a SCOPE_MISSING carries the account and its shortfall beside it", () => {
    const answer = refusal("SCOPE_MISSING", "the work account cannot change calendar events.", "Sign in again with write access.", {
      account: "work",
      shortfall,
    })
    assert.deepEqual(answer, {
      code: "SCOPE_MISSING",
      what: "the work account cannot change calendar events",
      next: "Sign in again with write access.",
      message: "SCOPE_MISSING: the work account cannot change calendar events. Next step: Sign in again with write access.",
      account: "work",
      shortfall,
    })
    assert.deepEqual(refusal("SCOPE_MISSING", "what", "next"), {
      code: "SCOPE_MISSING",
      what: "what",
      next: "next",
      message: "SCOPE_MISSING: what. Next step: next",
    })
  })

  test("carries them only on SCOPE_MISSING, and redacts the shortfall's words", () => {
    const other = refusal("PERMISSION_DENIED", "what", "next", { account: "work", shortfall })
    assert.equal(other.account, undefined)
    assert.equal(other.shortfall, undefined)
    const secret = refusal("SCOPE_MISSING", "what", "next", {
      account: "work",
      shortfall: { what: `Google Calendar: read https://api.example/x?token=secret ${"z".repeat(200)}`, fix: "settings" },
    })
    assert.equal(secret.shortfall?.what.includes("secret"), false)
    assert.ok((secret.shortfall?.what.length ?? 0) <= 160)
  })

  test("refuse throws a RegisterError that carries the same refusal", () => {
    assert.throws(
      () => refuse("SCOPE_MISSING", "the work account cannot change calendar events", "Sign in again with write access.", { account: "work", shortfall }),
      (error: unknown) => error instanceof RegisterError && error.refusal.account === "work" && error.refusal.shortfall?.fix === "sign_in",
    )
  })
})

describe("refusalOf", () => {
  test("reads a RegisterError, and a thrown error's data with or without a shortfall", () => {
    const own = refusal("SCOPE_MISSING", "the work account cannot change calendar events", "Sign in again with write access.", { account: "work", shortfall })
    assert.equal(refusalOf(new RegisterError(own)), own)

    const withShortfall = Object.assign(new Error("SCOPE_MISSING: the work account cannot change calendar events. Next step: Sign in again with write access."), {
      data: { code: "SCOPE_MISSING", next: "Sign in again with write access.", account: "work", shortfall },
    })
    assert.deepEqual(refusalOf(withShortfall), own)

    const without = Object.assign(new Error("SCOPE_MISSING: the work account cannot change calendar events. Next step: Sign in again with write access."), {
      data: { code: "SCOPE_MISSING", next: "Sign in again with write access." },
    })
    assert.deepEqual(refusalOf(without), refusal("SCOPE_MISSING", "the work account cannot change calendar events", "Sign in again with write access."))
    assert.equal(refusalOf(without)?.account, undefined)
    assert.equal(refusalOf(without)?.shortfall, undefined)
  })

  test("drops a shortfall whose fix is not one of the four, or that does not belong to SCOPE_MISSING", () => {
    const invalid = Object.assign(new Error("SCOPE_MISSING: cannot read. Next step: Sign in again."), {
      data: { code: "SCOPE_MISSING", next: "Sign in again.", account: "work", shortfall: { what: "Google Calendar: change your events", fix: "retry" } },
    })
    assert.equal(refusalOf(invalid)?.shortfall, undefined)
    const other = Object.assign(new Error("PERMISSION_DENIED: cannot read. Next step: Ask a person."), {
      data: { code: "PERMISSION_DENIED", next: "Ask a person.", account: "work", shortfall },
    })
    assert.equal(refusalOf(other)?.account, undefined)
    assert.equal(refusalOf(other)?.shortfall, undefined)
  })
})
