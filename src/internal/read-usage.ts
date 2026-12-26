/**
 * Cross-checks a handler or provider's self-reported `cost` against host-authenticated exact usage. Self-reported
 * JSON is never proof; when present it must be credible and agree exactly with the host's authenticated total.
 */
import type { Cost } from "../manifest/types.ts"
import { usageMicros } from "./cost.ts"
import { failure, type ReadFailure } from "./failure.ts"

export const UNMEASURED_USAGE_NEXT = "Do not start another paid read automatically; reconcile the provider's measured usage before a new paid read."
export const OVER_BOUND_USAGE_NEXT = "Do not start another paid read automatically; reconcile the provider's measured usage or raise the authorised bound before a new paid read."

const RETRY_GUIDANCE =
  /\b(?:retry\w*|retried|retries|try again|again later|again|once more|wait\s+\d+\s*(?:seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\b|wait and|back[\s-]*off|re-?try\w*|re-?run\w*|re-?read\w*|re-?send\w*|re-?submit(?:t)?\w*|re-?issu\w*|re-?attempt\w*|re-?execut\w*|re-?fresh\w*|refetch\w*|repeat\w*|replay\w*|reissue\w*|reattempt\w*|resubmit(?:t)?\w*|restart\w*|reload\w*|call again|read again|send again|run again|start again|another read|new read|new paid read|run a new|another attempt|retryable)\b/i

/** Why a reported answer cost disagrees with the host-verified total, or undefined when it is absent or agrees. */
export function checkReportedUsage(sourceCost: Cost, reported: unknown, hostVerifiedMicros: number): ReadFailure | undefined {
  if (sourceCost.class === "free" || reported === undefined) return undefined
  const converted = usageMicros(reported, sourceCost, "answer.cost")
  if (!converted.ok) return failure("SCHEMA_VIOLATION", converted.problem, UNMEASURED_USAGE_NEXT)
  if (converted.micros !== hostVerifiedMicros) {
    return failure(
      "SCHEMA_VIOLATION",
      `the answer's reported cost ${converted.micros} micros disagrees with the host-verified measured usage ${hostVerifiedMicros} micros`,
      UNMEASURED_USAGE_NEXT,
    )
  }
  return undefined
}

/**
 * Normalise any post-dispatch paid outcome that might be uncertain. Always removes retry guidance and retryAfterSec,
 * even when the upstream code, message or next step mentions waiting, retrying or repeating the call.
 */
export function noRetryPaidFailure(value: ReadFailure): ReadFailure {
  const raw = value.message.replace(/^[A-Z][A-Z0-9_]*:\s*/, "").replace(/\. Next step:[^]*$/, "")
  const what = raw === "" || RETRY_GUIDANCE.test(raw) ? "the paid read outcome is uncertain" : raw
  return failure(value.code, what, UNMEASURED_USAGE_NEXT)
}
