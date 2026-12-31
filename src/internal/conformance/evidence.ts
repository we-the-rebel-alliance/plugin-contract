/**
 * Per-probe conformance evidence: which fixture, host, SDK, archive and CI run a probe belongs to, what effect it
 * expected and what it actually measured, or why no evidence exists.
 *
 * The collector only records facts the run already measured. It never upgrades an unproven probe to measured and
 * never stores credentials or fixture payloads; fixture identity is a canonical SHA-256 digest.
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { HostRun } from "../host/index.ts"
import { manifestHash } from "../../manifest/canonical.ts"
import { serializeSyntheticFixture, syntheticFixtureSpec, type SyntheticProviderFixture } from "../synthetic.ts"
import type {
  EvidenceCause,
  EvidenceCounts,
  EvidenceExpectedEffect,
  EvidenceFixture,
  EvidenceOptions,
  EvidenceStatus,
  ProbeEvidence,
  UnprovenCheck,
} from "./report.ts"

/** The embedded `@opencode/sdk` version every embedded-host probe runs in. */
export const EMBEDDED_SDK_VERSION = "2.6.7"

/** The exact SHA-256 spelling accepted for a packed archive digest. */
export const ARCHIVE_DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/

/** What a caller passes to align a report with its packed release and CI run. */
export interface EvidenceSink {
  record(entry: EvidenceInput): void
}

/** One probe record before the collector fills the shared fixture, SDK, archive and CI context. */
export interface EvidenceInput {
  readonly check: string
  readonly path?: string | undefined
  readonly probe: string
  readonly status: EvidenceStatus
  readonly cause?: EvidenceCause | undefined
  readonly reason?: string | undefined
  readonly host?: string | undefined
  readonly effectMethod?: string | undefined
  readonly expectedEffect?: EvidenceExpectedEffect | undefined
  readonly observed?: EvidenceCounts | undefined
}

/** The digest of the recorded fixture file, or undefined when there is no readable file. */
export function recordedFixtureDigest(directory: string | undefined): string | undefined {
  if (directory === undefined) return undefined
  try {
    return `sha256:${createHash("sha256").update(readFileSync(join(directory, "fixtures", "conformance.json"))).digest("hex")}`
  } catch {
    return undefined
  }
}

/** The fixture identity for one run: programmatic fixture digest first, recorded file digest second. */
export function evidenceFixture(fixture: SyntheticProviderFixture | undefined, directory?: string): EvidenceFixture {
  const recordedDigest = recordedFixtureDigest(directory)
  if (fixture !== undefined && syntheticFixtureSpec(fixture) !== undefined) {
    let digest: string | undefined
    try {
      digest = manifestHash(serializeSyntheticFixture(fixture).serialized)
    } catch {
      digest = undefined
    }
    return {
      kind: "synthetic",
      ...(digest === undefined ? {} : { digest }),
      ...(recordedDigest === undefined ? {} : { recordedDigest }),
    }
  }
  if (recordedDigest !== undefined) return { kind: "recorded", digest: recordedDigest, recordedDigest }
  return { kind: "none" }
}

/** A snapshot of the observable counters around one probe. */
export interface RuntimeSnapshot {
  readonly hasSynthetic: boolean
  readonly effects: number
  readonly requests: number
  readonly prompts: number
  readonly mcpCalls: number
  readonly rpcCalls: number
  readonly state: string
}

/** Capture the current probe counters from a host run. */
export function runtimeSnapshot(run: HostRun | undefined): RuntimeSnapshot {
  return {
    hasSynthetic: run?.synthetic !== undefined,
    effects: run?.synthetic?.effects.length ?? 0,
    requests: run?.synthetic?.requests.length ?? 0,
    prompts: run?.promptedAsks.length ?? 0,
    mcpCalls: run?.synthetic?.mcpCalls.length ?? 0,
    rpcCalls: run?.calls.length ?? 0,
    state: run?.synthetic?.stateSnapshot() ?? "",
  }
}

/** The measured counts between two snapshots, or undefined when no synthetic runtime was present. */
export function evidenceDelta(before: RuntimeSnapshot | undefined, after: RuntimeSnapshot | undefined): EvidenceCounts | undefined {
  if (before === undefined || after === undefined || !before.hasSynthetic || !after.hasSynthetic) return undefined
  return {
    effects: Math.max(0, after.effects - before.effects),
    requests: Math.max(0, after.requests - before.requests),
    prompts: Math.max(0, after.prompts - before.prompts),
    mcpCalls: Math.max(0, after.mcpCalls - before.mcpCalls),
    rpcCalls: Math.max(0, after.rpcCalls - before.rpcCalls),
    stateChanged: before.state !== after.state,
  }
}

function expectedEffectFor(fixture: SyntheticProviderFixture | undefined, method: string): EvidenceExpectedEffect | undefined {
  const spec = fixture === undefined ? undefined : syntheticFixtureSpec(fixture)
  const expected = spec?.expectedEffects?.[method]
  if (expected === undefined) return undefined
  return {
    method,
    operation: expected.operation,
    account: expected.account,
    target: expected.target,
    state: expected.state,
  }
}

/** Collect per-probe evidence for one conformance report. */
export class EvidenceCollector implements EvidenceSink {
  readonly entries: ProbeEvidence[] = []
  private readonly fixture: EvidenceFixture
  private readonly fixtureValue: SyntheticProviderFixture | undefined
  private readonly archiveDigest: string | undefined
  private readonly ciRun: string | undefined

  constructor(context: { readonly fixture?: SyntheticProviderFixture | undefined; readonly directory?: string | undefined; readonly options?: EvidenceOptions | undefined }) {
    this.fixtureValue = context.fixture
    this.fixture = evidenceFixture(context.fixture, context.directory)
    this.archiveDigest = context.options?.archiveDigest
    this.ciRun = context.options?.ciRun
  }

  expectedEffect(method: string): EvidenceExpectedEffect | undefined {
    return expectedEffectFor(this.fixtureValue, method)
  }

  /** Record one probe with the run's shared fixture, SDK and release metadata. */
  record(entry: EvidenceInput): void {
    const expected = entry.expectedEffect ?? (entry.effectMethod === undefined ? undefined : this.expectedEffect(entry.effectMethod))
    const value: ProbeEvidence = {
      check: entry.check,
      ...(entry.path === undefined ? {} : { path: entry.path }),
      probe: entry.probe,
      status: entry.status,
      ...(entry.cause === undefined ? {} : { cause: entry.cause }),
      ...(entry.reason === undefined ? {} : { reason: entry.reason }),
      fixture: this.fixture,
      ...(entry.host === undefined ? {} : { host: entry.host }),
      sdk: EMBEDDED_SDK_VERSION,
      ...(this.archiveDigest === undefined ? {} : { archiveDigest: this.archiveDigest }),
      ...(this.ciRun === undefined ? {} : { ciRun: this.ciRun }),
      ...(expected === undefined ? {} : { expectedEffect: expected }),
      ...(entry.observed === undefined ? {} : { observed: entry.observed }),
    }
    this.entries.push(value)
  }
}

/** The missing-evidence cause inferred from a probe's failure code or reason. */
export function causeFromReason(reason: string, code?: string, hasFixture = false): EvidenceCause {
  if (!hasFixture && /without (a )?(trusted )?(syntheticProviderFixture|fixture)|no trusted synthetic provider fixture|never imports a fixture path|Pass a trusted syntheticProviderFixture/i.test(reason)) return "no-fixture"
  if (/has access read|no write roots are configured/i.test(reason)) return "unconfigured-options"
  if (/supplies no inputs\.|no input fixture was recorded|missing input/i.test(reason)) return "missing-input"
  if (/no expectedEffects\.|no expected operation\/account\/target|missing expectation/i.test(reason)) return "missing-expectation"
  if (code !== undefined && ["UNAVAILABLE", "INPUT_INVALID", "OPTIONS_INVALID", "rpc.invalid_input", "NEEDS_SIGN_IN"].includes(code)) return "unproven-code"
  if (code === "PERMISSION_DENIED" || /UNAVAILABLE|INPUT_INVALID|OPTIONS_INVALID|rpc\.invalid_input|NEEDS_SIGN_IN/.test(reason)) return "unproven-code"
  return "failed-check"
}

/** Record one recorded-unproven entry when no richer probe record already covers its check and path. */
export function recordUnprovenEvidence(evidence: EvidenceSink | undefined, unproven: readonly UnprovenCheck[], hasFixture = false): void {
  if (evidence === undefined) return
  for (const entry of unproven) {
    evidence.record({
      check: entry.id,
      ...(entry.path === undefined ? {} : { path: entry.path }),
      probe: entry.probe ?? "unproven",
      status: "unproven",
      cause: entry.cause ?? causeFromReason(entry.reason, undefined, hasFixture),
      reason: entry.reason,
    })
  }
}
