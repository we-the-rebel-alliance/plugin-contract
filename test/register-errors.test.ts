import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { declined, DECLINED_NEXT_STEP, refusal, refusalOf, RegisterError } from "../src/register.ts"
import { isNothingWritten, refuse, refuseDeclined, withFrictionNudge } from "../src/register/errors.ts"

const shortfall = { what: "Google Calendar: change your events", fix: "sign_in" as const, signIn: { access: "write" } }

describe("a declined change (P0-4)", () => {
  test("carries the one final next step, and never offers another session, tool or address", () => {
    const answer = declined("demo.send_message is denied for this session's agent")
    assert.equal(answer.code, "PERMISSION_DENIED")
    assert.equal(answer.next, DECLINED_NEXT_STEP)
    assert.equal(
      answer.message,
      "PERMISSION_DENIED: demo.send_message is denied for this session's agent. Next step: The person declined this change, or cannot be asked in this run. Do not ask again, do not try another tool for the same change, and do not look for another way. Tell the person it was not done.",
    )
    for (const offer of ["session", "agent allows", "allow it", "access level", "ask-changes", "read-only", "port", "localhost", "127.0.0.1"]) {
      assert.equal(answer.next.includes(offer), false, `the next step does not offer "${offer}"`)
    }
  })

  test("says the change was not done, and forbids a second attempt", () => {
    for (const phrase of ["declined this change", "cannot be asked in this run", "Do not ask again", "do not try another tool", "do not look for another way", "Tell the person it was not done"]) {
      assert.ok(DECLINED_NEXT_STEP.includes(phrase), `the one sentence says "${phrase}"`)
    }
  })

  test("refuseDeclined throws the same refusal as a RegisterError", () => {
    assert.throws(
      () => refuseDeclined("demo.send_message is a write and the plugin's access is read-only"),
      (error: unknown) => error instanceof RegisterError && error.refusal.next === DECLINED_NEXT_STEP && error.message.endsWith("Tell the person it was not done."),
    )
  })
})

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

describe("nothingWritten mark", () => {
  test("refusal marks nothingWritten internally without adding a serialisable or own string property", () => {
    const marked = refusal("PERMISSION_DENIED", "external share needs confirmation", "Confirm with the person and pass external: true.", {
      nothingWritten: true,
    })
    assert.equal(isNothingWritten(marked), true)
    assert.equal(Object.hasOwn(marked, "nothingWritten"), false)
    assert.equal(Object.getOwnPropertyNames(marked).includes("nothingWritten"), false)
    assert.equal(Object.keys({ ...marked }).includes("nothingWritten"), false)
    assert.equal(JSON.stringify(marked).includes("nothingWritten"), false)

    const unmarked = refusal("PERMISSION_DENIED", "external share needs confirmation", "Confirm with the person and pass external: true.")
    assert.equal(isNothingWritten(unmarked), false)
    const explicitFalse = refusal("PERMISSION_DENIED", "what", "next", { nothingWritten: false })
    assert.equal(isNothingWritten(explicitFalse), false)
  })

  test("refusalOf preserves an explicit nothingWritten mark on RegisterError and plain errors only when strictly true", () => {
    const own = refusal("PERMISSION_DENIED", "outside org", "Ask the person.", { nothingWritten: true })
    assert.equal(isNothingWritten(refusalOf(new RegisterError(own))!), true)

    const onError = Object.assign(new RegisterError(refusal("PERMISSION_DENIED", "outside org", "Ask the person.")), { nothingWritten: true })
    const readOnError = refusalOf(onError)!
    assert.equal(isNothingWritten(readOnError), true)
    assert.equal(Object.hasOwn(readOnError, "nothingWritten"), false)

    const plainMarked = Object.assign(new Error("UNAVAILABLE: service rejected before writing. Next step: Fix input."), {
      data: { code: "UNAVAILABLE", next: "Fix input.", nothingWritten: true },
    })
    const readPlain = refusalOf(plainMarked)!
    assert.equal(readPlain.code, "UNAVAILABLE")
    assert.equal(isNothingWritten(readPlain), true)
    assert.equal(Object.hasOwn(readPlain, "nothingWritten"), false)

    const plainFalse = Object.assign(new Error("UNAVAILABLE: timeout. Next step: Wait."), {
      data: { code: "UNAVAILABLE", next: "Wait.", nothingWritten: false },
    })
    assert.equal(isNothingWritten(refusalOf(plainFalse)!), false)
    const plainString = Object.assign(new Error("UNAVAILABLE: timeout. Next step: Wait."), {
      data: { code: "UNAVAILABLE", next: "Wait.", nothingWritten: "yes" },
    })
    assert.equal(isNothingWritten(refusalOf(plainString)!), false)
  })

  test("refusal and refusalOf preserve valid retryAfterSec and ignore invalid values", () => {
    const built = refusal("RATE_LIMITED", "too many requests", "Wait and try again.", { retryAfterSec: 45 })
    assert.equal(built.retryAfterSec, 45)
    assert.equal(refusalOf(new RegisterError(built))?.retryAfterSec, 45)

    const onError = Object.assign(new RegisterError(refusal("RATE_LIMITED", "too many requests", "Wait.")), { retryAfterSec: 15 })
    assert.equal(refusalOf(onError)?.retryAfterSec, 15)

    const plainData = Object.assign(new Error("RATE_LIMITED: too many requests. Next step: Wait."), {
      data: { retryAfterSec: 0 },
    })
    assert.equal(refusalOf(plainData)?.retryAfterSec, 0)

    const sourceLike = Object.assign(new Error("RATE_LIMITED: slow down. Next step: Wait."), {
      code: "RATE_LIMITED",
      what: "slow down",
      next: "Wait.",
      retryAfterSec: 30,
    })
    assert.equal(refusalOf(sourceLike)?.retryAfterSec, 30)

    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, "30"]) {
      const err = Object.assign(new Error("RATE_LIMITED: slow. Next step: Wait."), { data: { retryAfterSec: bad } })
      assert.equal(refusalOf(err)?.retryAfterSec, undefined)
    }

    // Preserves NOTHING_WRITTEN when retryAfterSec is attached onto a RegisterError instance.
    const markedWithRetry = Object.assign(
      new RegisterError(refusal("RATE_LIMITED", "slow", "Wait.", { nothingWritten: true })),
      { retryAfterSec: 20 },
    )
    const preserved = refusalOf(markedWithRetry)!
    assert.equal(isNothingWritten(preserved), true)
    assert.equal(preserved.retryAfterSec, 20)

    // Sanitises direct RegisterError instances constructed without refusal().
    const rawDirect = new RegisterError({
      code: "RATE_LIMITED",
      what: "slow",
      next: "Wait.",
      message: "RATE_LIMITED: slow. Next step: Wait.",
      retryAfterSec: -5,
    })
    assert.equal(refusalOf(rawDirect)?.retryAfterSec, undefined)

    // Normalises -0 to 0.
    const negZero = refusal("RATE_LIMITED", "slow", "Wait.", { retryAfterSec: -0 })
    assert.equal(Object.is(negZero.retryAfterSec, 0), true)

    // withFrictionNudge preserves retryAfterSec and nothingWritten on eligible codes and ignores ineligible codes.
    for (const code of ["INPUT_INVALID", "SCHEMA_VIOLATION", "SOURCE_UNKNOWN"] as const) {
      const nudgedHost = withFrictionNudge(
        refusal(code, "bad value", "Check docs.", { retryAfterSec: 12, nothingWritten: true }),
        { hostOffersReportFriction: true },
      )
      assert.equal(nudgedHost.retryAfterSec, 12)
      assert.equal(isNothingWritten(nudgedHost), true)
      assert.match(nudgedHost.next, /report_friction\.$/)

      const nudgedGeneric = withFrictionNudge(refusal(code, "bad value", "Check docs."))
      assert.equal(nudgedGeneric.next.includes("report_friction"), false)
      assert.match(nudgedGeneric.next, /report the friction to the plugin's maintainers\.$/)

      // Idempotent on a second call.
      assert.equal(withFrictionNudge(nudgedHost, { hostOffersReportFriction: true }).next, nudgedHost.next)
    }

    for (const code of ["PERMISSION_DENIED", "UNAVAILABLE", "RATE_LIMITED", "NOT_FOUND", "NEEDS_SIGN_IN", "SCOPE_MISSING", "PLAN_INVALID"] as const) {
      const original = refusal(code, "refused", "Do not retry.")
      assert.equal(withFrictionNudge(original, { hostOffersReportFriction: true }), original)
      assert.equal(withFrictionNudge(original, { hostOffersReportFriction: false }), original)
    }
  })
})
