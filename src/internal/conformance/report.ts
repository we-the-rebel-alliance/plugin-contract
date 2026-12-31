/**
 * What conformance says, and how it says it.
 *
 * Every finding has a stable id (`T0.namespace-length`, `T1.doors`, `manifest.class`), a level, one sentence, the path
 * it is about and a next step. A report is ok when no finding is an error; a warning names something the kit could
 * not prove, and `record: true` turns a missing recording into a warning while the fixture is being written.
 */

/** One thing conformance found. */
export interface Finding {
  /** A stable id: `T0.namespace-length`, `T1.permissions`, `manifest.class`. */
  readonly id: string
  readonly level: "error" | "warning"
  /** One sentence: what is wrong, in plain English. */
  readonly message: string
  /** The file or manifest path the finding is about. */
  readonly path?: string
  /** What to do next. */
  readonly fix?: string
}

/** One check that could not be proven because no programmatic synthetic provider fixture was supplied. */
export interface UnprovenCheck {
  /** The check id, such as `T1.synthetic-fixture` or `T1.replay-safe`. */
  readonly id: string
  /** One sentence explaining why the check was not proven. */
  readonly reason: string
  /** The file or manifest path the unproven check is about. */
  readonly path?: string
  /** Stable probe label when a check has more than one probe for the same path. */
  readonly probe?: string
  /** Why the probe has no measured evidence, such as `no-fixture` or `unproven-code`. */
  readonly cause?: EvidenceCause | undefined
}

/** Whether a probe was measured, could not be proven, failed, or was not run. */
export type EvidenceStatus = "measured" | "unproven" | "failed" | "not-run"

/** Why a probe has no measured evidence. */
export type EvidenceCause =
  | "no-fixture"
  | "fixture-invalid"
  | "missing-input"
  | "missing-expectation"
  | "unproven-code"
  | "unconfigured-options"
  | "no-host"
  | "host-unavailable"
  | "plugin-not-loaded"
  | "check-not-reached"
  | "no-cursor"
  | "missing-tool"
  | "input-mismatch"
  | "failed-check"

/** The fixture identity behind a probe: proven by a digest, or explicitly unknown. */
export interface EvidenceFixture {
  readonly kind: "synthetic" | "recorded" | "none"
  /** `proven` only when `digest` covers the whole fixture; adapter callbacks are never claimed as proven by data alone. */
  readonly identity: "proven" | "unknown"
  /** Why identity is unknown: adapter behaviour cannot be hashed, digest failed, or no fixture exists. */
  readonly unknownReason?: "adapter-callbacks" | "digest-unavailable" | "no-fixture" | undefined
  /** SHA-256 of the canonical programmatic fixture data (data-only fixtures only), or of the raw recorded fixture file. */
  readonly digest?: string | undefined
  /** SHA-256 of `fixtures/conformance.json` when the file is present beside a synthetic fixture. */
  readonly recordedDigest?: string | undefined
}

/** The exact expected effect a mutation probe checks. */
export interface EvidenceExpectedEffect {
  readonly method: string
  readonly operation: string
  readonly account: string
  readonly target: string
  readonly state: {
    /** Safe structural metadata only: no raw path segments or identity key names can leak private state. */
    readonly pathLength: number
    readonly identityFields: number
    readonly hasBefore: boolean
    readonly hasAfter: boolean
  }
}

/** What a probe observed in the isolated synthetic runtime, as counts and whether provider state changed. */
export interface EvidenceCounts {
  readonly effects: number
  readonly requests: number
  readonly prompts: number
  readonly mcpCalls: number
  readonly rpcCalls: number
  readonly toolCalls: number
  readonly stateChanged: boolean
}

/** One probe's independently discoverable evidence. */
export interface ProbeEvidence {
  /** The stable check id, such as `T1.effect-approved` or `T1.rpc-confirmation`. */
  readonly check: string
  /** The declared path the probe is about, such as `capabilities.methods.send_message`. */
  readonly path?: string | undefined
  /** Stable label that keeps repeated paths distinct, such as `approved`, `rpc-ask-refusal` or `capture:fixture.messages`. */
  readonly probe: string
  readonly status: EvidenceStatus
  readonly cause?: EvidenceCause | undefined
  /** A contract failure code only; never the raw failure message or provider text. */
  readonly failureCode?: string | undefined
  readonly fixture: EvidenceFixture
  readonly host?: string | undefined
  /** The embedded `@opencode/sdk` version the probe ran in. */
  readonly sdk: string
  /** The packed plugin archive digest supplied by the caller, `sha256:...`, when known. */
  readonly archiveDigest?: string | undefined
  /** The CI run identifier or URL supplied by the caller, when known. */
  readonly ciRun?: string | undefined
  readonly expectedEffect?: EvidenceExpectedEffect | undefined
  readonly observed?: EvidenceCounts | undefined
}

/** Optional release metadata attached to every evidence record in a report. */
export interface EvidenceOptions {
  /** SHA-256 of the packed plugin archive: `sha256:` and 64 lowercase hex digits. */
  readonly archiveDigest?: string | undefined
  /** CI run identifier or URL for the report's probes. */
  readonly ciRun?: string | undefined
}

/** The result of `runConformance`. */
export interface ConformanceReport {
  readonly ok: boolean
  /** Checks that could not be proven without a programmatic `syntheticProviderFixture`; `ok: true` means nothing failed. */
  readonly unproven?: readonly UnprovenCheck[] | undefined
  readonly findings: Finding[]
  /** The T1 check ids the run actually performed, such as `T1.grant-alias`. */
  readonly checks?: readonly string[] | undefined
  /** Per-probe evidence, including measured effects, unproven probes and missing evidence by cause. */
  readonly evidence?: readonly ProbeEvidence[] | undefined
}

/** Record one unproven check when the same id, path and reason have not been recorded yet. */
export function recordUnproven(list: UnprovenCheck[], entry: UnprovenCheck): void {
  if (list.some((item) => item.id === entry.id && item.path === entry.path && item.reason === entry.reason)) return
  list.push(entry)
}

/** One finding, with the optional fields left out when they are not given. */
export function finding(id: string, level: Finding["level"], message: string, options: { readonly path?: string | undefined; readonly fix?: string | undefined } = {}): Finding {
  return {
    id,
    level,
    message,
    ...(options.path === undefined ? {} : { path: options.path }),
    ...(options.fix === undefined ? {} : { fix: options.fix }),
  }
}

/** An error finding: the plugin does not conform. */
export const error = (id: string, message: string, options: { readonly path?: string | undefined; readonly fix?: string | undefined } = {}): Finding => finding(id, "error", message, options)

/** A warning: something the kit could not prove. */
export const warning = (id: string, message: string, options: { readonly path?: string | undefined; readonly fix?: string | undefined } = {}): Finding => finding(id, "warning", message, options)

/** A report is ok when no finding is an error. */
export function isOk(findings: readonly Finding[]): boolean {
  return findings.every((entry) => entry.level !== "error")
}
