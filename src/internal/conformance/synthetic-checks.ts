/**
 * T1 checks that need measured effects instead of handler return values or a bare counter: provider-dependent
 * planning, refused asks with zero effects, approved mutations with exactly one expected operation/account/target and
 * an independent provider-state transition, identical planId replay with no extra effect, every mutation's fail-closed
 * uncertain path, effect: ask reads, explicit effect: deny routes, and raw MCP classified mutations against a
 * controlled mock backend under the actual host permission rules. None of these checks trust recorded JSON or a
 * counter without an expectation and a state transition.
 */
import { canonicalJson, ownerProblems, type Manifest } from "../../manifest.ts"
import { isMutatingMethod, serverOf, toolAction, type PermissionRule } from "../../access.ts"
import type { HostRun, InvokeMcpInput, RpcAnswer } from "../host/index.ts"
import {
  fixtureOptionsProblems,
  isTrustedSyntheticFixture,
  syntheticFixtureSpec,
  type SyntheticAccountSpec,
  type SyntheticEffect,
  type SyntheticExpectedEffect,
  type SyntheticProviderFixture,
  type SyntheticProviderFixtureSpec,
} from "../synthetic.ts"
import { error, recordUnproven, warning, type EvidenceCause, type Finding, type UnprovenCheck } from "./report.ts"
import { evidenceDelta, runtimeSnapshot, type EvidenceSink, type RuntimeSnapshot } from "./evidence.ts"
import { SOURCE_PATTERN, scopeProblems } from "../events.ts"

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const ALLOW_ALL: readonly PermissionRule[] = [{ action: "*", resource: "*", effect: "allow" }]
const askRules = (action: string): readonly PermissionRule[] => [{ action, resource: "*", effect: "ask" }]
const denyRules = (action: string): readonly PermissionRule[] => [{ action, resource: "*", effect: "deny" }]

function sameJson(left: unknown, right: unknown): boolean {
  try {
    return canonicalJson(left) === canonicalJson(right)
  } catch {
    return false
  }
}

function failureOf(answer: RpcAnswer | { readonly ok: true; readonly output: unknown }): string {
  if (answer.ok) return "answered without a refusal"
  const message = answer.message ?? ""
  return `${answer.code}${message === "" ? "" : `: ${message.slice(0, 180)}`}`
}

function planIdOf(answer: RpcAnswer | { readonly ok: true; readonly output: unknown }): string | undefined {
  if (!answer.ok || !plain(answer.output)) return undefined
  const planId = answer.output["planId"]
  return typeof planId === "string" && planId !== "" && planId.trim() === planId ? planId : undefined
}

/** Record one measured, unproven or failed step from the findings it added. */
function recordStepEvidence(
  evidence: EvidenceSink | undefined,
  findings: readonly Finding[],
  beforeIndex: number,
  input: {
    readonly check: string
    readonly path: string
    readonly probe: string
    readonly host: string
    readonly effectMethod?: string | undefined
    readonly before: RuntimeSnapshot
    readonly after?: RuntimeSnapshot | undefined
    readonly cause?: EvidenceCause | undefined
    readonly reason?: string | undefined
    readonly failureCode?: string | undefined
  },
): void {
  if (evidence === undefined) return
  const added = findings.slice(beforeIndex)
  const failure = added.find((finding) => finding.level === "error")
  const warningFinding = added.find((finding) => finding.level === "warning")
  const status = failure !== undefined ? "failed" : warningFinding !== undefined ? "unproven" : "measured"
  const reason = input.reason ?? failure?.message ?? warningFinding?.message
  evidence.record({
    check: input.check,
    path: input.path,
    probe: input.probe,
    status,
    ...(status === "measured" ? {} : { cause: input.cause ?? (status === "unproven" ? "unproven-code" as const : "failed-check" as const) }),
    ...(reason === undefined ? {} : { reason }),
    ...(input.failureCode === undefined ? {} : { failureCode: input.failureCode }),
    host: input.host,
    ...(input.effectMethod === undefined ? {} : { effectMethod: input.effectMethod }),
    observed: evidenceDelta(input.before, input.after),
  })
}

/** Record probes that were suppressed before running, keeping every expected approval/replay probe discoverable. */
function recordNotRunEvidence(
  evidence: EvidenceSink | undefined,
  host: string,
  cause: EvidenceCause,
  reason: string,
  entries: readonly (readonly [check: string, path: string, probe: string])[],
): void {
  if (evidence === undefined) return
  for (const [check, path, probe] of entries) {
    evidence.record({ check, path, probe, status: "not-run", cause, reason, host })
  }
}

function commitProbeEntries(method: string, planMethod: string): readonly (readonly [string, string, string])[] {
  return [
    ["T1.effect-plan", `capabilities.methods.${planMethod}`, "plan:initial"],
    ["T1.effect-refusal", `capabilities.methods.${method}`, "rpc-deny-rule"],
    ["T1.effect-refusal", `capabilities.methods.${method}`, "rpc-ask-refusal"],
    ["T1.effect-plan", `capabilities.methods.${planMethod}`, "plan:approved"],
    ["T1.effect-approved", `capabilities.methods.${method}`, "approved"],
    ["T1.effect-replay", `capabilities.methods.${method}`, "replay"],
    ["T1.effect-plan", `capabilities.methods.${planMethod}`, "plan:uncertain"],
    ["T1.effect-uncertain", `capabilities.methods.${method}`, "uncertain"],
    ["T1.effect-uncertain", `capabilities.methods.${method}`, "uncertain-replay"],
  ]
}

function directMutationProbeEntries(method: string): readonly (readonly [string, string, string])[] {
  return [
    ["T1.effect-refusal", `capabilities.methods.${method}`, "rpc-deny-rule"],
    ["T1.effect-refusal", `capabilities.methods.${method}`, "rpc-ask-refusal"],
    ["T1.effect-approved", `capabilities.methods.${method}`, "approved"],
    ["T1.effect-uncertain", `capabilities.methods.${method}`, "uncertain"],
  ]
}

function mcpMutationProbeEntries(path: string, toolName: string, effectDeny = false): readonly (readonly [string, string, string])[] {
  if (effectDeny) return [["T1.mcp-mutations", path, `mcp:${toolName}:deny`]]
  return [
    ["T1.mcp-mutations", path, `mcp:${toolName}:ask-refusal`],
    ["T1.mcp-mutations", path, `mcp:${toolName}:approved`],
    ["T1.mcp-mutations", path, `mcp:${toolName}:replay-denied`],
    ["T1.mcp-mutations", path, `mcp:${toolName}:uncertain`],
  ]
}

function declaredMcpProbeEntries(manifest: Manifest): readonly (readonly [string, string, string])[] {
  return Object.entries(manifest.methods)
    .filter(([method]) => method.startsWith("mcp:"))
    .flatMap(([method, item]) => {
      const path = `capabilities.methods.${method}`
      if (item.effect === "deny") return [["T1.mcp-mutations", path, `mcp:${method.slice("mcp:".length)}:deny`] as const]
      if (!isMutatingMethod(item)) return []
      return mcpMutationProbeEntries(path, method.slice("mcp:".length))
    })
}

/** True when a refused plan is the unconfigured-option case rather than an unproven provider input. */
function unconfiguredPlanAnswer(answer: { readonly ok: true } | { readonly ok: false; readonly code: string; readonly message?: string }): boolean {
  return !answer.ok && answer.code === "PERMISSION_DENIED" && /\bhas access read\b|\bno write roots are configured\b/i.test(answer.message ?? "")
}

/** The provider dependency of a manifest, or undefined when CLI conformance can prove it without a provider fixture. */
export function providerDependency(manifest: Manifest): string | undefined {
  if (manifest.egress !== undefined) return `egress hosts ${manifest.egress.hosts.join(", ")}`
  const mutatingMcp = Object.entries(manifest.methods)
    .filter(([method, item]) => method.startsWith("mcp:") && isMutatingMethod(item))
    .map(([method]) => method)
  if (mutatingMcp.length > 0) return `mutating MCP classifications ${mutatingMcp.join(", ")}`
  return undefined
}

/** The finding for a provider-dependent plugin when the CLI could not supply the programmatic trusted adapter. */
export function missingSyntheticFixtureFinding(manifest: Manifest, dependency: string): Finding {
  return warning(
    "T1.synthetic-fixture",
    `${manifest.plugin.name} declares a provider dependency (${dependency}) and no trusted synthetic provider fixture was supplied; plugin-kit never imports a fixture path, and empty aliases/options cannot fake provider state, planning, account probes or effects`,
    {
      path: "capabilities",
      fix: "From the plugin's own programmatic test call runConformance(dir, { fixture: syntheticProviderFixture({ ... }) }) or t1(dir, \"2.6.7\", { fixture }); supply simulated provider state, inputs, accounts/profiles, synthetic credentials, fake asks, expected operation/account/target effects and state transitions.",
    },
  )
}

/** Validate an untrusted fixture value before any worker interaction. */
export function syntheticFixtureProblem(manifest: Manifest, fixture: unknown): Finding | undefined {
  if (fixture === undefined) return undefined
  if (!isTrustedSyntheticFixture(fixture)) {
    return error("T1.synthetic-fixture", "the synthetic provider fixture is a plain value, not a trusted syntheticProviderFixture(...) value", {
      path: "fixtures/conformance.json",
      fix: "Create it with syntheticProviderFixture({ ... }) from the conformance module in the plugin's own test; fixture files and copied objects are refused.",
    })
  }
  const spec = syntheticFixtureSpec(fixture)
  if (spec === undefined) return error("T1.synthetic-fixture", "the synthetic provider fixture could not be trusted", { path: "fixtures/conformance.json" })
  if (spec.plugin !== manifest.plugin.name) {
    return error("T1.synthetic-fixture", `the synthetic provider fixture was built for ${spec.plugin}, not ${manifest.plugin.name}`, {
      path: "capabilities.plugin.name",
      fix: "Pass plugin: capabilities.plugin.name to syntheticProviderFixture.",
    })
  }
  const accounts = spec.accounts ?? []
  const effectiveOptions = {
    ...(spec.options ?? {}),
    access: "all",
    ...(accounts.length === 0 ? {} : { accounts: Object.fromEntries(accounts.map((account) => [account.alias, account.profile ?? {}])) }),
  }
  const optionProblems = fixtureOptionsProblems(manifest, effectiveOptions)
  if (optionProblems.length > 0) {
    return error("T1.synthetic-fixture", `the synthetic provider fixture's effective plugin options do not match capabilities.options: ${optionProblems.join("; ")}`, {
      path: "capabilities.options",
      fix: "Pass fixture options and account profiles that satisfy the plugin's options schema, including its closed fields and value constraints.",
    })
  }
  return undefined
}

interface ProbeInput {
  readonly ok: true
  readonly input: Record<string, unknown>
}
interface ProbeInputFailure {
  readonly ok: false
  readonly reason: string
  readonly cause?: "missing-input" | "input-mismatch" | undefined
}

function requireField(schema: Record<string, unknown> | undefined): boolean {
  if (!plain(schema)) return false
  return Array.isArray(schema["required"]) && schema["required"].length > 0
}

function probeInput(
  manifest: Manifest,
  method: string,
  inputs: Readonly<Record<string, unknown>>,
  alias: string | undefined,
  requireExplicit: boolean,
): ProbeInput | ProbeInputFailure {
  const item = manifest.methods[method]
  if (item === undefined) return { ok: false, reason: `capabilities.methods does not declare ${method}` }
  const raw = inputs[method]
  const bindsAccount = item.accounts === "optional" && alias !== undefined
  if (raw === undefined) {
    if (requireExplicit) return { ok: false, reason: `the synthetic provider fixture supplies no inputs.${method}`, cause: "missing-input" }
    if (requireField(item.input)) return { ok: false, reason: `no input fixture was recorded for ${method}, whose schema requires fields`, cause: "missing-input" }
    return { ok: true, input: bindsAccount ? { account: alias } : {} }
  }
  if (!plain(raw)) return { ok: false, reason: `inputs.${method} must be an object`, cause: "missing-input" }
  const input = structuredClone(raw) as Record<string, unknown>
  if (bindsAccount) {
    if (input["account"] === undefined) input["account"] = alias
    else if (input["account"] !== alias) {
      return { ok: false, reason: `inputs.${method}.account ${JSON.stringify(input["account"])} does not match the requested alias ${JSON.stringify(alias)}`, cause: "input-mismatch" }
    }
  }
  return { ok: true, input }
}

interface FixtureContext {
  readonly fixture: SyntheticProviderFixture
  readonly spec: SyntheticProviderFixtureSpec
  readonly inputs: Readonly<Record<string, unknown>>
  readonly accounts: readonly SyntheticAccountSpec[]
  readonly aliases: readonly string[]
  readonly firstAlias: string | undefined
}

function fixtureContext(fixture: SyntheticProviderFixture, aliases: readonly string[]): FixtureContext {
  const spec = syntheticFixtureSpec(fixture)
  if (spec === undefined) throw new Error("the synthetic provider fixture is not trusted")
  const accounts = spec.accounts ?? []
  const declaredAliases = aliases.length > 0 ? aliases : accounts.map((account) => account.alias)
  return {
    fixture,
    spec,
    inputs: (spec.inputs ?? {}) as Readonly<Record<string, unknown>>,
    accounts,
    aliases: declaredAliases,
    firstAlias: declaredAliases[0],
  }
}

function missingAdapterInput(name: string, method: string, reason: string): Finding {
  return error("T1.synthetic-fixture", `${name} cannot prove ${method}: ${reason}`, {
    path: "conformance",
    fix: `Add inputs.${method} (a valid input object) to syntheticProviderFixture.`,
  })
}

function missingExpectation(name: string, method: string, where: "mutation" | "mock MCP tool"): Finding {
  return error("T1.synthetic-fixture", `${name} ${where} ${method} has no expectedEffects.${method} { operation, account, target, state } in the trusted fixture; a counter without an exact expectation is not proof`, {
    path: `capabilities.methods.${method}`,
    fix: `Add expectedEffects.${method}: { operation, account, target, state: { path, identity?, before?, after? } } to syntheticProviderFixture, matching one independent target-bearing state transition.`,
  })
}

function expectedOf(context: FixtureContext, method: string): SyntheticExpectedEffect | undefined {
  return context.spec.expectedEffects?.[method]
}

function effectSlice(run: HostRun, from: number): readonly SyntheticEffect[] {
  return (run.synthetic?.effects ?? []).slice(from)
}

function effectProblem(delta: readonly SyntheticEffect[], expected: SyntheticExpectedEffect | undefined): string | undefined {
  if (expected === undefined) return "no expected operation/account/target was declared for this mutation"
  if (delta.length !== 1) return `recorded ${delta.length} provider effects, not exactly one`
  const actual = delta[0]!
  const diffs: string[] = []
  if (actual.operation !== expected.operation) diffs.push(`operation ${JSON.stringify(actual.operation)} != ${JSON.stringify(expected.operation)}`)
  if (actual.account !== expected.account) diffs.push(`account ${JSON.stringify(actual.account)} != ${JSON.stringify(expected.account)}`)
  if (actual.target !== expected.target) diffs.push(`target ${JSON.stringify(actual.target)} != ${JSON.stringify(expected.target)}`)
  return diffs.length === 0 ? undefined : `recorded effect ${actual.operation}/${actual.account}/${actual.target} does not match expected ${expected.operation}/${expected.account}/${expected.target} (${diffs.join("; ")})`
}

function sameStateValue(left: unknown, right: unknown): boolean {
  if (left === undefined || right === undefined) return left === right
  return canonicalJson(left) === canonicalJson(right)
}

function stateAtPath(root: unknown, path: readonly string[]): { readonly present: boolean; readonly value: unknown } {
  let current: unknown = root
  for (const segment of path) {
    if (!plain(current) || !Object.prototype.hasOwnProperty.call(current, segment)) return { present: false, value: undefined }
    current = current[segment]
  }
  return { present: true, value: current }
}

function withoutStatePath(state: unknown, path: readonly string[]): unknown {
  if (path.length === 0) return null
  if (!plain(state)) return state
  const head = path[0]!
  const rest = path.slice(1)
  if (!Object.prototype.hasOwnProperty.call(state, head)) return state
  if (rest.length === 0) {
    const copy = { ...state }
    delete copy[head]
    return copy
  }
  return { ...state, [head]: withoutStatePath(state[head], rest) }
}

function matchesIdentity(entity: unknown, identity: Readonly<Record<string, unknown>>): boolean {
  if (!plain(entity)) return false
  return Object.entries(identity).every(([key, expected]) => Object.prototype.hasOwnProperty.call(entity, key) && sameStateValue(entity[key], expected))
}

interface IdentityLocation {
  readonly shape: "missing" | "array" | "object" | "direct" | "other"
  readonly matches: readonly unknown[]
  readonly remainder: unknown
}

function locateIdentity(root: unknown, path: readonly string[], identity: Readonly<Record<string, unknown>>): IdentityLocation {
  const at = stateAtPath(root, path)
  if (!at.present) return { shape: "missing", matches: [], remainder: undefined }
  const container = at.value
  if (Array.isArray(container)) {
    const matches: unknown[] = []
    const remainder: unknown[] = []
    for (const item of container) {
      if (matchesIdentity(item, identity)) matches.push(item)
      else remainder.push(item)
    }
    return { shape: "array", matches, remainder }
  }
  if (plain(container)) {
    if (matchesIdentity(container, identity)) return { shape: "direct", matches: [container], remainder: null }
    const matches: unknown[] = []
    const remainder: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(container)) {
      if (matchesIdentity(item, identity)) matches.push(item)
      else remainder[key] = item
    }
    return { shape: "object", matches, remainder }
  }
  return { shape: "other", matches: [], remainder: container }
}

function identitySideProblem(label: string, location: IdentityLocation, present: boolean, expected: unknown, path: readonly string[], identity: Readonly<Record<string, unknown>>): string | undefined {
  const where = `${label} state at ${JSON.stringify(path)}`
  if (!present) {
    return location.matches.length === 0 ? undefined : `${where} has ${location.matches.length} target entity match(es), expected absent (${JSON.stringify(identity)})`
  }
  if (location.matches.length !== 1) {
    return `${where} has ${location.matches.length} target entity matches for ${JSON.stringify(identity)}, expected exactly one`
  }
  if (!sameStateValue(location.matches[0], expected)) {
    return `${where} target entity ${JSON.stringify(location.matches[0])} does not match expected ${label} ${JSON.stringify(expected)}`
  }
  return undefined
}

function stateTransitionProblem(before: unknown, after: unknown, expected: SyntheticExpectedEffect | undefined): string | undefined {
  if (sameStateValue(before, after)) return "left the independent synthetic provider state unchanged; a no-op, property reorder or restored value is not proof"
  if (expected === undefined) return "changed synthetic provider state without a declared expected state transition"
  const transition = expected.state
  if (transition === undefined) return "changed synthetic provider state without a declared expected state transition"
  if (!sameStateValue(withoutStatePath(before, transition.path), withoutStatePath(after, transition.path))) {
    return `changed provider state outside the declared target path ${JSON.stringify(transition.path)}; unrelated state is not proof`
  }
  const hasBefore = Object.prototype.hasOwnProperty.call(transition, "before")
  const hasAfter = Object.prototype.hasOwnProperty.call(transition, "after")
  if (transition.identity === undefined) {
    const beforeAt = stateAtPath(before, transition.path)
    const afterAt = stateAtPath(after, transition.path)
    const expectedBefore = hasBefore ? { present: true, value: transition.before } : { present: false, value: undefined }
    const expectedAfter = hasAfter ? { present: true, value: transition.after } : { present: false, value: undefined }
    if (beforeAt.present !== expectedBefore.present || !sameStateValue(beforeAt.value, expectedBefore.value)) {
      return `before state at ${JSON.stringify(transition.path)} was ${beforeAt.present ? JSON.stringify(beforeAt.value) : "absent"}, expected ${expectedBefore.present ? JSON.stringify(expectedBefore.value) : "absent"}`
    }
    if (afterAt.present !== expectedAfter.present || !sameStateValue(afterAt.value, expectedAfter.value)) {
      return `after state at ${JSON.stringify(transition.path)} was ${afterAt.present ? JSON.stringify(afterAt.value) : "absent"}, expected ${expectedAfter.present ? JSON.stringify(expectedAfter.value) : "absent"}`
    }
    return undefined
  }
  const beforeLocation = locateIdentity(before, transition.path, transition.identity)
  const afterLocation = locateIdentity(after, transition.path, transition.identity)
  if (beforeLocation.shape === "missing" || afterLocation.shape === "missing") {
    return `target-bearing path ${JSON.stringify(transition.path)} is missing in ${beforeLocation.shape === "missing" ? "before" : "after"} state`
  }
  if (beforeLocation.shape !== afterLocation.shape || !sameStateValue(beforeLocation.remainder, afterLocation.remainder)) {
    return `changed unrelated entries in target-bearing collection ${JSON.stringify(transition.path)}`
  }
  return (
    identitySideProblem("before", beforeLocation, hasBefore, transition.before, transition.path, transition.identity) ??
    identitySideProblem("after", afterLocation, hasAfter, transition.after, transition.path, transition.identity)
  )
}

/** The method the fixture-backed positive account probe selects, when one exists. */
export function syntheticAccountMethod(manifest: Manifest): string | undefined {
  return manifest.methods["probe"]?.accounts === "optional" && !manifest.methods["probe"]?.commits && manifest.methods["probe"]?.class === "read" && manifest.methods["probe"]?.effect !== "deny"
    ? "probe"
    : Object.entries(manifest.methods).find(
        ([candidate, item]) => !candidate.startsWith("mcp:") && item.accounts === "optional" && item.class === "read" && item.commits === undefined && item.plans !== true && item.effect !== "deny",
      )?.[0]
}

/**
 * Measured effects for every plan invocation, refused path, approved mutation, identical repeat, every mutation's
 * uncertain path, and positive account probes.
 */
export async function syntheticEffectFindings(
  manifest: Manifest,
  run: HostRun,
  fixture: SyntheticProviderFixture,
  aliases: readonly string[],
  evidence?: EvidenceSink,
  options: { readonly distinguishAccountProbes?: boolean | undefined } = {},
): Promise<{ readonly findings: Finding[]; readonly checks: readonly string[] }> {
  const findings: Finding[] = []
  const checks = new Set<string>()
  const synthetic = run.synthetic
  if (synthetic === undefined) return { findings, checks: [] }
  const name = manifest.plugin.name
  const context = fixtureContext(fixture, aliases)
  const { inputs, firstAlias } = context
  const effects = (): number => synthetic.effects.length
  const requests = (): number => synthetic.requests.length
  const state = (): string => synthetic.stateSnapshot()
  const prompts = (): number => run.promptedAsks.length

  const hasPrompt = (from: number, action: string, decision: "approve" | "deny"): boolean =>
    run.promptedAsks.slice(from).some((entry) => entry.action === action && entry.decision === decision)

  if (context.spec.uncertain !== undefined) {
    const item = manifest.methods[context.spec.uncertain.method]
    if (item === undefined || context.spec.uncertain.method.startsWith("mcp:") || !(isMutatingMethod(item) || item.effect === "ask")) {
      findings.push(
        error("T1.effect-uncertain", `the fixture names uncertain.method ${JSON.stringify(context.spec.uncertain.method)}, which is not a declared mutation method`, {
          path: "conformance",
          fix: "Remove uncertain or set it to a commit or mutating method the provider fixture simulates; every mutation's uncertain path is measured regardless.",
        }),
      )
    }
  }

  const measuredPlan = async (planMethod: string, input: Record<string, unknown>, label: string): Promise<string | undefined> => {
    checks.add("T1.effect-plan")
    const beforeFindings = findings.length
    const beforeSnapshot = runtimeSnapshot(run)
    const effectsBefore = effects()
    const stateBefore = state()
    const planned = await run.invokeTool(`${name}.${planMethod}`, input, { rules: ALLOW_ALL, codemode: true, askProbe: "approval" })
    const delta = effectSlice(run, effectsBefore)
    const planId = planIdOf(planned)
    if (planId === undefined) {
      findings.push(
        error("T1.effect-plan", `${planMethod} (${label}) did not answer a non-empty planId (${failureOf(planned)})`, {
          path: `capabilities.methods.${planMethod}`,
          fix: "Make the planning method answer { method, ... } using the synthetic provider state and adapter input.",
        }),
      )
    }
    if (delta.length !== 0 || state() !== stateBefore) {
      findings.push(
        error("T1.effect-plan", `${planMethod} (${label}) changed provider state or failed to restore it (${delta.length} effects); every plan invocation, including repeats, writes nothing`, {
          path: `capabilities.methods.${planMethod}`,
          fix: "Plan only: compute the preview without calling a mutating provider operation and record no effect or state transition.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeFindings, {
      check: "T1.effect-plan",
      path: `capabilities.methods.${planMethod}`,
      probe: `plan:${label}`,
      host: run.version,
      effectMethod: planMethod,
      before: beforeSnapshot,
      after: runtimeSnapshot(run),
      failureCode: planned.ok ? undefined : planned.code,
    })
    return planId
  }

  const proveUncertain = async (
    method: string,
    runUncertain: () => Promise<RpcAnswer>,
    expected: SyntheticExpectedEffect | undefined,
    replay?: () => Promise<RpcAnswer>,
  ): Promise<void> => {
    checks.add("T1.effect-uncertain")
    synthetic.clearUncertain()
    await synthetic.resetState()
    synthetic.armUncertain(method)
    const beforeFindings = findings.length
    const beforeSnapshot = runtimeSnapshot(run)
    const effectsBefore = effects()
    const stateBefore = state()
    const stateBeforeValue = JSON.parse(stateBefore) as Record<string, unknown>
    const answer = await runUncertain()
    synthetic.clearUncertain()
    const delta = effectSlice(run, effectsBefore)
    const transition = stateTransitionProblem(stateBeforeValue, JSON.parse(state()) as Record<string, unknown>, expected)
    if (answer.ok) {
      findings.push(
        error("T1.effect-uncertain", `${method} answered success after its synthetic provider failed after applying an effect; an uncertain provider outcome must fail closed`, {
          path: `capabilities.methods.${method}`,
          fix: "Map a provider failure after the effect to UNAVAILABLE and never swallow it or report success.",
        }),
      )
    } else if (answer.code !== "UNAVAILABLE") {
      findings.push(
        error("T1.effect-uncertain", `${method} answered ${answer.code} for an uncertain provider failure, not UNAVAILABLE`, {
          path: `capabilities.methods.${method}`,
          fix: "Report an uncertain provider failure as UNAVAILABLE so the person checks state before retrying.",
        }),
      )
    }
    const mismatch = effectProblem(delta, expected)
    if (mismatch !== undefined) {
      findings.push(
        error("T1.effect-uncertain", `${method} uncertain path: ${mismatch}`, {
          path: `capabilities.methods.${method}`,
          fix: "Have the provider mutation change simulated state and record one exact expected operation/account/target before the uncertain fault; never retry automatically.",
        }),
      )
    }
    if (transition !== undefined) {
      findings.push(
        error("T1.effect-uncertain", `${method} uncertain path: ${transition}`, {
          path: `capabilities.methods.${method}`,
          fix: "Mutate context.state so the changed region is bound to the expected target before calling context.recordEffect; restore it only on paths that must leave state unchanged.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeFindings, {
      check: "T1.effect-uncertain",
      path: `capabilities.methods.${method}`,
      probe: "uncertain",
      host: run.version,
      effectMethod: method,
      before: beforeSnapshot,
      after: runtimeSnapshot(run),
      failureCode: answer.ok ? undefined : answer.code,
    })
    if (replay !== undefined) {
      const beforeReplayFindings = findings.length
      const beforeReplaySnapshot = runtimeSnapshot(run)
      const effectsReplay = effects()
      const stateReplay = state()
      const callsReplay = synthetic.mcpCalls.length
      const replayAnswer = await replay()
      const newEffects = effects() - effectsReplay
      const newCalls = synthetic.mcpCalls.length - callsReplay
      if (replayAnswer.ok) {
        findings.push(
          error("T1.effect-uncertain", `${method} replayed the uncertain planId successfully instead of refusing it`, {
            path: `capabilities.methods.${method}`,
            fix: "An uncertain commit consumes its planId; a replay must fail with PLAN_USED and never re-execute.",
          }),
        )
      } else if (replayAnswer.code !== "PLAN_USED") {
        findings.push(
          error("T1.effect-uncertain", `${method} replayed the uncertain planId with ${replayAnswer.code}, not PLAN_USED`, {
            path: `capabilities.methods.${method}`,
            fix: "Keep the reserved/used planId consumed when the handler started, even if its provider call failed uncertainly.",
          }),
        )
      }
      if (newEffects !== 0 || newCalls !== 0 || state() !== stateReplay) {
        findings.push(
          error("T1.effect-uncertain", `${method} replayed the uncertain planId and changed provider state (${newEffects} effects, ${newCalls} MCP calls)`, {
            path: `capabilities.methods.${method}`,
            fix: "Never re-execute a handler or provider effect on replay of an uncertain planId.",
          }),
        )
      }
      recordStepEvidence(evidence, findings, beforeReplayFindings, {
        check: "T1.effect-uncertain",
        path: `capabilities.methods.${method}`,
        probe: "uncertain-replay",
        host: run.version,
        effectMethod: method,
        before: beforeReplaySnapshot,
        after: runtimeSnapshot(run),
        failureCode: replayAnswer.ok ? undefined : replayAnswer.code,
      })
    }
  }

  const commits = Object.entries(manifest.methods).filter(([method, item]) => !method.startsWith("mcp:") && item.commits !== undefined && item.effect !== "deny")
  const directMutations = Object.entries(manifest.methods).filter(
    ([method, item]) => !method.startsWith("mcp:") && item.commits === undefined && item.plans !== true && isMutatingMethod(item) && item.effect !== "deny",
  )

  for (const [method, item] of commits) {
    checks.add("T1.effect-refusal")
    checks.add("T1.effect-approved")
    checks.add("T1.effect-replay")
    const planMethod = item.commits!
    const input = probeInput(manifest, planMethod, inputs, firstAlias, true)
    if (!input.ok) {
      const missing = missingAdapterInput(name, planMethod, input.reason)
      findings.push(missing)
      const cause = input.cause ?? "missing-input"
      evidence?.record({ check: "T1.synthetic-fixture", path: `capabilities.methods.${planMethod}`, probe: "input", status: "failed", cause, reason: missing.message, host: run.version, effectMethod: method })
      recordNotRunEvidence(evidence, run.version, cause, "a prerequisite input was not supplied", commitProbeEntries(method, planMethod))
      continue
    }
    const expected = expectedOf(context, method)
    if (expected === undefined) {
      const missing = missingExpectation(name, method, "mutation")
      findings.push(missing)
      evidence?.record({ check: "T1.synthetic-fixture", path: `capabilities.methods.${method}`, probe: "expected-effect", status: "failed", cause: "missing-expectation", reason: missing.message, host: run.version, effectMethod: method })
      recordNotRunEvidence(evidence, run.version, "missing-expectation", "the mutation has no expected effect prerequisite", commitProbeEntries(method, planMethod))
      continue
    }
    const action = `${name}.${method}`

    // 1. Plan positive, zero provider effect and unchanged provider state (measured every invocation).
    await synthetic.resetState()
    const planId = await measuredPlan(planMethod, input.input, "initial")
    if (planId === undefined) {
      recordNotRunEvidence(evidence, run.version, "check-not-reached", "the initial plan did not answer a planId", [
        ["T1.effect-refusal", `capabilities.methods.${method}`, "rpc-deny-rule"],
        ["T1.effect-refusal", `capabilities.methods.${method}`, "rpc-ask-refusal"],
        ["T1.effect-plan", `capabilities.methods.${planMethod}`, "plan:approved"],
        ["T1.effect-approved", `capabilities.methods.${method}`, "approved"],
        ["T1.effect-replay", `capabilities.methods.${method}`, "replay"],
        ["T1.effect-plan", `capabilities.methods.${planMethod}`, "plan:uncertain"],
        ["T1.effect-uncertain", `capabilities.methods.${method}`, "uncertain"],
        ["T1.effect-uncertain", `capabilities.methods.${method}`, "uncertain-replay"],
      ])
      continue
    }

    // 2a. User deny rule: commit over RPC is refused with zero effects, requests and state change.
    const beforeDenyRuleFindings = findings.length
    const beforeDenyRuleSnapshot = runtimeSnapshot(run)
    const effectsBeforeRefusal = effects()
    const requestsBeforeRefusal = requests()
    const stateBeforeRefusal = state()
    const denyRefused = await run.call(method, { planId }, { rules: denyRules(action), askProbe: "refusal" })
    const denyRuleDelta = effectSlice(run, effectsBeforeRefusal)
    if (denyRefused.ok || denyRefused.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.effect-refusal", `${method} over RPC with a deny rule answered ${failureOf(denyRefused)}, not PERMISSION_DENIED`, {
          path: `capabilities.methods.${method}`,
          fix: "Refuse a commit over RPC when a permission rule denies it.",
        }),
      )
    }
    if (denyRuleDelta.length !== 0 || requests() - requestsBeforeRefusal !== 0 || state() !== stateBeforeRefusal) {
      findings.push(
        error("T1.effect-refusal", `${method} ran provider work before its deny-rule refusal (${denyRuleDelta.length} effects, ${requests() - requestsBeforeRefusal} requests)`, {
          path: `capabilities.methods.${method}`,
          fix: "Check permission rules before preparing or calling the provider.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeDenyRuleFindings, {
      check: "T1.effect-refusal",
      path: `capabilities.methods.${method}`,
      probe: "rpc-deny-rule",
      host: run.version,
      effectMethod: method,
      before: beforeDenyRuleSnapshot,
      after: runtimeSnapshot(run),
      failureCode: denyRefused.ok ? undefined : denyRefused.code,
    })

    // 2b. Ask denied: refusal, zero effects/requests, unchanged state, fake ask prompted.
    const beforeAskDeniedFindings = findings.length
    const beforeAskDeniedSnapshot = runtimeSnapshot(run)
    const effectsBeforeAskDeny = effects()
    const requestsBeforeAskDeny = requests()
    const stateBeforeAskDeny = state()
    const promptMark = prompts()
    const askRefused = await run.call(method, { planId }, { rules: askRules(action), askProbe: "refusal" })
    const denyDelta = effectSlice(run, effectsBeforeAskDeny)
    if (askRefused.ok || askRefused.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.effect-refusal", `${method} with its synthetic ask denied answered ${failureOf(askRefused)}, not PERMISSION_DENIED`, {
          path: `capabilities.methods.${method}`,
          fix: "Refuse before the handler runs when the permission ask is rejected.",
        }),
      )
    }
    if (!hasPrompt(promptMark, action, "deny")) {
      findings.push(
        error("T1.effect-ask", `${method} did not prompt the fake person (denied) before refusing; confirmation is independent of method class`, {
          path: `capabilities.methods.${method}`,
          fix: "Let the access rules and effect: ask reach the host permission gate for every class.",
        }),
      )
    }
    if (denyDelta.length !== 0 || requests() - requestsBeforeAskDeny !== 0 || state() !== stateBeforeAskDeny) {
      findings.push(
        error("T1.effect-refusal", `${method} ran provider work after its ask was denied (${denyDelta.length} effects, ${requests() - requestsBeforeAskDeny} requests)`, {
          path: `capabilities.methods.${method}`,
          fix: "Run the permission gate before the handler and provider call.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeAskDeniedFindings, {
      check: "T1.effect-refusal",
      path: `capabilities.methods.${method}`,
      probe: "rpc-ask-refusal",
      host: run.version,
      effectMethod: method,
      before: beforeAskDeniedSnapshot,
      after: runtimeSnapshot(run),
      failureCode: askRefused.ok ? undefined : askRefused.code,
    })

    // 3. Approved path: fresh measured plan, ask approved, one exact expected effect and a real state transition.
    await synthetic.resetState()
    const freshPlanId = await measuredPlan(planMethod, input.input, "approved")
    if (freshPlanId === undefined) {
      recordNotRunEvidence(evidence, run.version, "check-not-reached", "the approved-path plan did not answer a planId", [
        ["T1.effect-approved", `capabilities.methods.${method}`, "approved"],
        ["T1.effect-replay", `capabilities.methods.${method}`, "replay"],
        ["T1.effect-plan", `capabilities.methods.${planMethod}`, "plan:uncertain"],
        ["T1.effect-uncertain", `capabilities.methods.${method}`, "uncertain"],
        ["T1.effect-uncertain", `capabilities.methods.${method}`, "uncertain-replay"],
      ])
      continue
    }
    const beforeApproveFindings = findings.length
    const beforeApproveSnapshot = runtimeSnapshot(run)
    const effectsBeforeApprove = effects()
    const stateBeforeApprove = JSON.parse(state()) as Record<string, unknown>
    const promptApproveMark = prompts()
    const approved = await run.call(method, { planId: freshPlanId }, { rules: askRules(action), askProbe: "approval" })
    const approveDelta = effectSlice(run, effectsBeforeApprove)
    const approveTransition = stateTransitionProblem(stateBeforeApprove, JSON.parse(state()) as Record<string, unknown>, expected)
    if (!approved.ok) {
      findings.push(
        error("T1.effect-approved", `${method} did not succeed with its synthetic ask approved (${failureOf(approved)})`, {
          path: `capabilities.methods.${method}`,
          fix: "Use the trusted provider fixture's state/credential and let the approved ask reach the handler.",
        }),
      )
      recordStepEvidence(evidence, findings, beforeApproveFindings, {
        check: "T1.effect-approved",
        path: `capabilities.methods.${method}`,
        probe: "approved",
        host: run.version,
        effectMethod: method,
        before: beforeApproveSnapshot,
        after: runtimeSnapshot(run),
        failureCode: approved.ok ? undefined : approved.code,
      })
      recordNotRunEvidence(evidence, run.version, "check-not-reached", "the approved operation failed before replay and uncertain probes", [
        ["T1.effect-replay", `capabilities.methods.${method}`, "replay"],
        ["T1.effect-plan", `capabilities.methods.${planMethod}`, "plan:uncertain"],
        ["T1.effect-uncertain", `capabilities.methods.${method}`, "uncertain"],
        ["T1.effect-uncertain", `capabilities.methods.${method}`, "uncertain-replay"],
      ])
      continue
    }
    if (!hasPrompt(promptApproveMark, action, "approve")) {
      findings.push(
        error("T1.effect-ask", `${method} did not prompt the fake person (approved) before running`, {
          path: `capabilities.methods.${method}`,
          fix: "Ask for confirmation before a mutation unless a valid grant or allow rule is the contract's confirmation.",
        }),
      )
    }
    const approveMismatch = effectProblem(approveDelta, expected)
    if (approveMismatch !== undefined) {
      findings.push(
        error("T1.effect-approved", `${method} approved path: ${approveMismatch}`, {
          path: `capabilities.methods.${method}`,
          fix: "Have the adapter's provider simulation change simulated state and record one exact expected operation/account/target effect on the approved mutation.",
        }),
      )
    }
    if (approveTransition !== undefined) {
      findings.push(
        error("T1.effect-approved", `${method} approved path: ${approveTransition}`, {
          path: `capabilities.methods.${method}`,
          fix: "Mutate context.state in a region bound to the expected target before calling context.recordEffect, so prior/after state shows the transition independently of operation metadata and counters.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeApproveFindings, {
      check: "T1.effect-approved",
      path: `capabilities.methods.${method}`,
      probe: "approved",
      host: run.version,
      effectMethod: method,
      before: beforeApproveSnapshot,
      after: runtimeSnapshot(run),
    })

    // 4. Identical repeat of the completed planId: same answer, zero extra effects/requests, stable state.
    const beforeRepeatFindings = findings.length
    const beforeRepeatSnapshot = runtimeSnapshot(run)
    const effectsBeforeRepeat = effects()
    const requestsBeforeRepeat = requests()
    const stateBeforeRepeat = state()
    const repeated = await run.call(method, { planId: freshPlanId }, { rules: askRules(action), askProbe: "repeat" })
    const repeatDelta = effectSlice(run, effectsBeforeRepeat)
    if (!repeated.ok || !sameJson(approved.output, repeated.output)) {
      findings.push(
        error("T1.effect-replay", `${method} replayed the same planId ${repeated.ok ? "with a different answer" : `with ${failureOf(repeated)}`}`, {
          path: `capabilities.methods.${method}`,
          fix: "Replaying a completed planId returns the first result idempotently without re-executing.",
        }),
      )
    }
    if (repeatDelta.length !== 0 || requests() - requestsBeforeRepeat !== 0 || state() !== stateBeforeRepeat) {
      findings.push(
        error("T1.effect-replay", `${method} replayed the same planId and changed provider state (${repeatDelta.length} effects, ${requests() - requestsBeforeRepeat} requests)`, {
          path: `capabilities.methods.${method}`,
          fix: "Return the cached result before the handler and provider run on replay.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeRepeatFindings, {
      check: "T1.effect-replay",
      path: `capabilities.methods.${method}`,
      probe: "replay",
      host: run.version,
      effectMethod: method,
      before: beforeRepeatSnapshot,
      after: runtimeSnapshot(run),
      failureCode: repeated.ok ? undefined : repeated.code,
    })

    // 5. Every commit's uncertain path (fresh measured plan then fault after one expected effect and state transition).
    await synthetic.resetState()
    const uncertainPlanId = await measuredPlan(planMethod, input.input, "uncertain")
    if (uncertainPlanId === undefined) {
      const missingPlan = error("T1.effect-uncertain", `${planMethod} did not answer a planId for the uncertain-path proof of ${method}`, {
        path: `capabilities.methods.${planMethod}`,
        fix: "Make the planning method answer a non-empty planId.",
      })
      findings.push(missingPlan)
      evidence?.record({ check: "T1.effect-uncertain", path: `capabilities.methods.${planMethod}`, probe: "uncertain-plan", status: "failed", cause: "failed-check", reason: missingPlan.message, host: run.version, effectMethod: method })
      recordNotRunEvidence(evidence, run.version, "check-not-reached", "the uncertain-path plan did not answer a planId", [
        ["T1.effect-uncertain", `capabilities.methods.${method}`, "uncertain"],
        ["T1.effect-uncertain", `capabilities.methods.${method}`, "uncertain-replay"],
      ])
    } else {
      await proveUncertain(
        method,
        () => run.call(method, { planId: uncertainPlanId }, { rules: askRules(action), askProbe: "uncertain" }),
        expected,
        () => run.call(method, { planId: uncertainPlanId }, { rules: askRules(action), askProbe: "approval" }),
      )
    }
  }

  for (const [method] of directMutations) {
    checks.add("T1.effect-refusal")
    checks.add("T1.effect-approved")
    const input = probeInput(manifest, method, inputs, firstAlias, true)
    if (!input.ok) {
      const missing = missingAdapterInput(name, method, input.reason)
      findings.push(missing)
      const cause = input.cause ?? "missing-input"
      evidence?.record({ check: "T1.synthetic-fixture", path: `capabilities.methods.${method}`, probe: "input", status: "failed", cause, reason: missing.message, host: run.version, effectMethod: method })
      recordNotRunEvidence(evidence, run.version, cause, "a prerequisite input was not supplied", directMutationProbeEntries(method))
      continue
    }
    const expected = expectedOf(context, method)
    if (expected === undefined) {
      const missing = missingExpectation(name, method, "mutation")
      findings.push(missing)
      evidence?.record({ check: "T1.synthetic-fixture", path: `capabilities.methods.${method}`, probe: "expected-effect", status: "failed", cause: "missing-expectation", reason: missing.message, host: run.version, effectMethod: method })
      recordNotRunEvidence(evidence, run.version, "missing-expectation", "the mutation has no expected effect prerequisite", directMutationProbeEntries(method))
      continue
    }
    const action = `${name}.${method}`

    const beforeDenyRuleFindings = findings.length
    const beforeDenyRuleSnapshot = runtimeSnapshot(run)
    const effectsBeforeDenyRule = effects()
    const requestsBeforeDenyRule = requests()
    const stateBeforeDenyRule = state()
    const denyRuleRefused = await run.call(method, input.input, { rules: denyRules(action), askProbe: "refusal" })
    const denyRuleDelta = effectSlice(run, effectsBeforeDenyRule)
    if (denyRuleRefused.ok || denyRuleRefused.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.effect-refusal", `${method} over RPC with a deny rule answered ${failureOf(denyRuleRefused)}, not PERMISSION_DENIED`, {
          path: `capabilities.methods.${method}`,
          fix: "Refuse a mutating RPC method when a permission rule denies it.",
        }),
      )
    }
    if (denyRuleDelta.length !== 0 || requests() - requestsBeforeDenyRule !== 0 || state() !== stateBeforeDenyRule) {
      findings.push(
        error("T1.effect-refusal", `${method} ran provider work before its deny-rule refusal`, {
          path: `capabilities.methods.${method}`,
          fix: "Check permission rules before the handler and provider run.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeDenyRuleFindings, {
      check: "T1.effect-refusal",
      path: `capabilities.methods.${method}`,
      probe: "rpc-deny-rule",
      host: run.version,
      effectMethod: method,
      before: beforeDenyRuleSnapshot,
      after: runtimeSnapshot(run),
      failureCode: denyRuleRefused.ok ? undefined : denyRuleRefused.code,
    })

    const beforeAskDeniedFindings = findings.length
    const beforeAskDeniedSnapshot = runtimeSnapshot(run)
    const effectsBeforeDeny = effects()
    const requestsBeforeDeny = requests()
    const stateBeforeDeny = state()
    const promptMark = prompts()
    const askRefused = await run.call(method, input.input, { rules: askRules(action), askProbe: "refusal" })
    const denyDelta = effectSlice(run, effectsBeforeDeny)
    if (askRefused.ok || askRefused.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.effect-refusal", `${method} with its synthetic ask denied answered ${failureOf(askRefused)}, not PERMISSION_DENIED`, {
          path: `capabilities.methods.${method}`,
          fix: "Refuse before the handler runs when the permission ask is rejected.",
        }),
      )
    }
    if (!hasPrompt(promptMark, action, "deny")) {
      findings.push(
        error("T1.effect-ask", `${method} did not prompt the fake person (denied) before refusing`, {
          path: `capabilities.methods.${method}`,
          fix: "Run the host permission gate for every mutation.",
        }),
      )
    }
    if (denyDelta.length !== 0 || requests() - requestsBeforeDeny !== 0 || state() !== stateBeforeDeny) {
      findings.push(
        error("T1.effect-refusal", `${method} ran provider work after its ask was denied`, {
          path: `capabilities.methods.${method}`,
          fix: "Run the permission gate before the handler and provider call.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeAskDeniedFindings, {
      check: "T1.effect-refusal",
      path: `capabilities.methods.${method}`,
      probe: "rpc-ask-refusal",
      host: run.version,
      effectMethod: method,
      before: beforeAskDeniedSnapshot,
      after: runtimeSnapshot(run),
      failureCode: askRefused.ok ? undefined : askRefused.code,
    })

    await synthetic.resetState()
    const beforeApproveFindings = findings.length
    const beforeApproveSnapshot = runtimeSnapshot(run)
    const effectsBeforeApprove = effects()
    const stateBeforeApprove = JSON.parse(state()) as Record<string, unknown>
    const promptApproveMark = prompts()
    const approved = await run.call(method, input.input, { rules: askRules(action), askProbe: "approval" })
    const approveDelta = effectSlice(run, effectsBeforeApprove)
    const approveTransition = stateTransitionProblem(stateBeforeApprove, JSON.parse(state()) as Record<string, unknown>, expected)
    if (!approved.ok) {
      findings.push(
        error("T1.effect-approved", `${method} did not succeed with its synthetic ask approved (${failureOf(approved)})`, {
          path: `capabilities.methods.${method}`,
          fix: "Use the trusted provider fixture's state/credential and let the approved ask reach the handler.",
        }),
      )
    } else {
      const mismatch = effectProblem(approveDelta, expected)
      if (mismatch !== undefined) {
        findings.push(
          error("T1.effect-approved", `${method} approved path: ${mismatch}`, {
            path: `capabilities.methods.${method}`,
            fix: "Change simulated state and record one exact expected operation/account/target effect on the approved mutation.",
          }),
        )
      }
      if (approveTransition !== undefined) {
        findings.push(
          error("T1.effect-approved", `${method} approved path: ${approveTransition}`, {
            path: `capabilities.methods.${method}`,
            fix: "Mutate context.state in a region bound to the expected target before calling context.recordEffect.",
          }),
        )
      }
    }
    if (approved.ok && !hasPrompt(promptApproveMark, action, "approve")) {
      findings.push(
        error("T1.effect-ask", `${method} did not prompt the fake person (approved) before running`, {
          path: `capabilities.methods.${method}`,
          fix: "Ask for confirmation before a mutation unless a valid grant is the contract's confirmation.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeApproveFindings, {
      check: "T1.effect-approved",
      path: `capabilities.methods.${method}`,
      probe: "approved",
      host: run.version,
      effectMethod: method,
      before: beforeApproveSnapshot,
      after: runtimeSnapshot(run),
      failureCode: approved.ok ? undefined : approved.code,
    })

    await proveUncertain(method, () => run.call(method, input.input, { rules: askRules(action), askProbe: "uncertain" }), expected)
  }

  // Positive account probe for every synthetic alias: an empty alias/profile set never proves account behaviour.
  if (manifest.accounts !== undefined && context.aliases.length > 0) {
    const method = syntheticAccountMethod(manifest)
    const accountProbe = (alias: string): string => (options.distinguishAccountProbes === true ? `fixture-account:${alias}` : `account:${alias}`)
    if (method !== undefined) {
      checks.add("T1.accounts")
      for (const alias of context.aliases) {
        const input = probeInput(manifest, method, inputs, alias, true)
        if (!input.ok) {
          const missing = error("T1.accounts", `${name} cannot prove a positive account probe for ${alias}: ${input.reason}`, {
            path: "options.accounts",
            fix: `Add inputs.${method} to syntheticProviderFixture so each alias is probed with valid input.`,
          })
          findings.push(missing)
          evidence?.record({ check: "T1.accounts", path: `capabilities.methods.${method}.accounts`, probe: accountProbe(alias), status: "failed", cause: input.cause ?? "missing-input", reason: missing.message, host: run.version, effectMethod: method })
          continue
        }
        const beforeFindings = findings.length
        const beforeSnapshot = runtimeSnapshot(run)
        const effectsBefore = effects()
        const stateBefore = state()
        const answer = await run.call(method, input.input, { rules: ALLOW_ALL, askProbe: "approval" })
        if (!answer.ok) {
          findings.push(
            error("T1.accounts", `${name} positive account probe for ${alias} with synthetic profile/credential failed (${failureOf(answer)})`, {
              path: "options.accounts",
              fix: "Supply the adapter's account profile and synthetic credential; do not let an empty aliases/options set fake a probe.",
            }),
          )
        } else if (effects() !== effectsBefore || state() !== stateBefore) {
          findings.push(
            error("T1.accounts", `${name} positive read probe for ${alias} changed provider state`, {
              path: "options.accounts",
              fix: "Keep the account probe read-only.",
            }),
          )
        } else {
          const answeredAccount = plain(answer.output) ? answer.output["account"] : undefined
          if (answeredAccount !== alias) {
            findings.push(
              error("T1.accounts", `${name} positive account probe for ${alias} answered ${answeredAccount === undefined ? "without" : `for ${JSON.stringify(answeredAccount)}, not`} its own alias ${JSON.stringify(alias)}`, {
                path: "options.accounts",
                fix: "Resolve each alias's own profile and credential and answer that alias, never another account's data or an accountless result.",
              }),
            )
          }
        }
        recordStepEvidence(evidence, findings, beforeFindings, {
          check: "T1.accounts",
          path: `capabilities.methods.${method}.accounts`,
          probe: accountProbe(alias),
          host: run.version,
          effectMethod: method,
          before: beforeSnapshot,
          after: runtimeSnapshot(run),
          failureCode: answer.ok ? undefined : answer.code,
        })
      }
    }
  }

  return { findings, checks: [...checks] }
}

/**
 * `effect: ask` reads must ask through the host permission gate even when classed read or a session rule says allow;
 * denial refuses with zero provider work and unchanged state; approval succeeds and leaves provider state unchanged.
 */
const UNPROVEN_CODES = new Set(["UNAVAILABLE", "INPUT_INVALID", "OPTIONS_INVALID", "rpc.invalid_input", "NEEDS_SIGN_IN"])

function isUnprovenCode(answer: { readonly ok: true } | { readonly ok: false; readonly code: string }): boolean {
  return !answer.ok && UNPROVEN_CODES.has(answer.code)
}

export async function askEffectFindings(
  manifest: Manifest,
  run: HostRun,
  inputs: Readonly<Record<string, unknown>>,
  aliases: readonly string[],
  options: { readonly hasFixture?: boolean | undefined; readonly unproven?: UnprovenCheck[] | undefined; readonly evidence?: EvidenceSink | undefined } = {},
): Promise<{ readonly findings: Finding[]; readonly checks: readonly string[] }> {
  const findings: Finding[] = []
  const checks = new Set<string>()
  const name = manifest.plugin.name
  const hasFixture = options.hasFixture === true
  const unproven = options.unproven
  const evidence = options.evidence
  const methods = Object.entries(manifest.methods).filter(([method, item]) => !method.startsWith("mcp:") && item.class === "read" && item.commits === undefined && item.effect === "ask")
  if (methods.length === 0) return { findings, checks: [] }
  checks.add("T1.ask-effects")
  const firstAlias = aliases[0]
  for (const [method] of methods) {
    const action = `${name}.${method}`
    const input = probeInput(manifest, method, inputs, firstAlias, true)
    if (!input.ok) {
      const message = `${name} cannot prove effect: ask read ${method}: ${input.reason}`
      if (!hasFixture) {
        if (unproven !== undefined) recordUnproven(unproven, { id: "T1.ask-effects", path: `capabilities.methods.${method}`, probe: "input", cause: "missing-input", reason: message })
        findings.push(warning("T1.ask-effects", message, {
          path: `capabilities.methods.${method}`,
          fix: `Add inputs.${method} to fixtures/conformance.json rpc.inputs or pass a trusted syntheticProviderFixture.`,
        }))
        evidence?.record({ check: "T1.ask-effects", path: `capabilities.methods.${method}`, probe: "input", status: "unproven", cause: "missing-input", reason: message, host: run.version, effectMethod: method })
      } else {
        findings.push(
          error("T1.ask-effects", message, {
            path: `capabilities.methods.${method}`,
            fix: `Add inputs.${method} to fixtures/conformance.json rpc.inputs or the synthetic provider fixture.`,
          }),
        )
        evidence?.record({ check: "T1.ask-effects", path: `capabilities.methods.${method}`, probe: "input", status: "failed", cause: "missing-input", reason: message, host: run.version, effectMethod: method })
      }
      recordNotRunEvidence(evidence, run.version, input.cause ?? "missing-input", "the ask read input prerequisite was missing or mismatched", [
        ["T1.ask-effects", `capabilities.methods.${method}`, "rpc-denied"],
        ["T1.ask-effects", `capabilities.methods.${method}`, "rpc-approved"],
        ["T1.ask-effects", `capabilities.methods.${method}`, "tool-denied"],
      ])
      continue
    }
    const beforeDeniedFindings = findings.length
    const beforeDeniedSnapshot = runtimeSnapshot(run)
    const effectsBeforeDeny = run.synthetic?.effects.length ?? 0
    const requestsBeforeDeny = run.synthetic?.requests.length ?? 0
    const stateBeforeDeny = run.synthetic?.stateSnapshot() ?? ""
    const promptMark = run.promptedAsks.length
    const denied = await run.call(method, input.input, { rules: askRules(action), askProbe: "refusal" })
    if (denied.ok || denied.code !== "PERMISSION_DENIED") {
      if (!hasFixture && isUnprovenCode(denied)) {
        const message = `${method} ask-rule read probe over RPC ended with ${failureOf(denied)} without a syntheticProviderFixture`
        if (unproven !== undefined) recordUnproven(unproven, { id: "T1.ask-effects", path: `capabilities.methods.${method}`, probe: "rpc-denied", cause: "unproven-code", reason: message })
        findings.push(warning("T1.ask-effects", message, {
          path: `capabilities.methods.${method}`,
          fix: "Pass a trusted syntheticProviderFixture to prove ask-rule reads.",
        }))
        recordStepEvidence(evidence, findings, beforeDeniedFindings, {
          check: "T1.ask-effects",
          path: `capabilities.methods.${method}`,
          probe: "rpc-denied",
          host: run.version,
          effectMethod: method,
          before: beforeDeniedSnapshot,
          after: runtimeSnapshot(run),
          cause: "unproven-code",
          failureCode: denied.ok ? undefined : denied.code,
        })
        recordNotRunEvidence(evidence, run.version, "unproven-code", "the RPC denial probe was unproven before approval and Code Mode probes", [
          ["T1.ask-effects", `capabilities.methods.${method}`, "rpc-approved"],
          ["T1.ask-effects", `capabilities.methods.${method}`, "tool-denied"],
        ])
        continue
      }
      findings.push(
        error("T1.ask-effects", `${method} with an ask rule over RPC answered ${failureOf(denied)}, not PERMISSION_DENIED`, {
          path: `capabilities.methods.${method}`,
          fix: "Gate reads through ctx.permission.assert so a rejected ask refuses with PERMISSION_DENIED.",
        }),
      )
    }
    if (!run.promptedAsks.slice(promptMark).some((entry) => entry.action === action && entry.decision === "deny")) {
      findings.push(
        error("T1.ask-effects", `${method} with an ask rule did not prompt the fake person before refusing`, {
          path: `capabilities.methods.${method}`,
          fix: "Gate reads through ctx.permission.assert so an ask rule prompts before refusing.",
        }),
      )
    }
    if ((run.synthetic?.effects.length ?? 0) !== effectsBeforeDeny || (run.synthetic?.requests.length ?? 0) !== requestsBeforeDeny || (run.synthetic?.stateSnapshot() ?? "") !== stateBeforeDeny) {
      findings.push(
        error("T1.ask-effects", `${method} ran provider work or changed state after its ask was denied`, {
          path: `capabilities.methods.${method}`,
          fix: "Run the permission gate before the handler and provider call.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeDeniedFindings, {
      check: "T1.ask-effects",
      path: `capabilities.methods.${method}`,
      probe: "rpc-denied",
      host: run.version,
      effectMethod: method,
      before: beforeDeniedSnapshot,
      after: runtimeSnapshot(run),
      failureCode: denied.ok ? undefined : denied.code,
    })

    const beforeApproveFindings = findings.length
    const beforeApproveSnapshot = runtimeSnapshot(run)
    const effectsBeforeApprove = run.synthetic?.effects.length ?? 0
    const stateBeforeApprove = run.synthetic?.stateSnapshot() ?? ""
    const approvePromptMark = run.promptedAsks.length
    const approved = await run.call(method, input.input, { rules: askRules(action), askProbe: "approval" })
    const approveUnproven = !hasFixture && !approved.ok && isUnprovenCode(approved)
    if (!approved.ok) {
      if (approveUnproven) {
        const message = `${method} approved ask-rule read probe ended with ${failureOf(approved)} without a syntheticProviderFixture`
        if (unproven !== undefined) recordUnproven(unproven, { id: "T1.ask-effects", path: `capabilities.methods.${method}`, probe: "rpc-approved", cause: "unproven-code", reason: message })
        findings.push(warning("T1.ask-effects", message, {
          path: `capabilities.methods.${method}`,
          fix: "Pass a trusted syntheticProviderFixture to prove approved ask-rule reads.",
        }))
      } else {
        findings.push(
          error("T1.ask-effects", `${method} with its ask approved answered ${failureOf(approved)}`, {
            path: `capabilities.methods.${method}`,
            fix: "Approve once through the host ask, then run the read.",
          }),
        )
      }
    }
    if (!approveUnproven) {
      if (!run.promptedAsks.slice(approvePromptMark).some((entry) => entry.action === action && entry.decision === "approve")) {
        findings.push(
          error("T1.ask-effects", `${method} with its ask approved did not prompt the fake person (approved) before running`, {
            path: `capabilities.methods.${method}`,
            fix: "Gate reads through ctx.permission.assert so an approved ask prompts and answers approve before the handler runs.",
          }),
        )
      }
      if (approved.ok && ((run.synthetic?.effects.length ?? 0) !== effectsBeforeApprove || (run.synthetic?.stateSnapshot() ?? "") !== stateBeforeApprove)) {
        findings.push(
          error("T1.ask-effects", `${method} is a read and its approved ask call recorded an effect or changed state`, {
            path: `capabilities.methods.${method}`,
            fix: "Keep a read read-only; no provider effect or state transition belongs on a read.",
          }),
        )
      }
    }
    recordStepEvidence(evidence, findings, beforeApproveFindings, {
      check: "T1.ask-effects",
      path: `capabilities.methods.${method}`,
      probe: "rpc-approved",
      host: run.version,
      effectMethod: method,
      before: beforeApproveSnapshot,
      after: runtimeSnapshot(run),
      cause: approveUnproven ? "unproven-code" : undefined,
      failureCode: approved.ok ? undefined : approved.code,
    })

    const beforeToolFindings = findings.length
    const beforeToolSnapshot = runtimeSnapshot(run)
    const toolEffectsBefore = run.synthetic?.effects.length ?? 0
    const toolRequestsBefore = run.synthetic?.requests.length ?? 0
    const toolStateBefore = run.synthetic?.stateSnapshot() ?? ""
    const toolPromptMark = run.promptedAsks.length
    const toolDenied = await run.invokeTool(action, input.input, { rules: askRules(action), codemode: true, askProbe: "refusal" })
    const toolUnproven = !hasFixture && !toolDenied.ok && isUnprovenCode(toolDenied)
    if (toolDenied.ok || toolDenied.code !== "PERMISSION_DENIED") {
      if (toolUnproven) {
        const message = `${method} ask-rule Code Mode probe ended with ${failureOf(toolDenied)} without a syntheticProviderFixture`
        if (unproven !== undefined) recordUnproven(unproven, { id: "T1.ask-effects", path: `capabilities.methods.${method}`, probe: "tool-denied", cause: "unproven-code", reason: message })
        findings.push(warning("T1.ask-effects", message, {
          path: `capabilities.methods.${method}`,
          fix: "Pass a trusted syntheticProviderFixture to prove ask-rule reads on Code Mode.",
        }))
      } else {
        findings.push(
          error("T1.ask-effects", `${method} with an ask rule on Code Mode answered ${failureOf(toolDenied)}, not PERMISSION_DENIED`, {
            path: `capabilities.methods.${method}`,
            fix: "Gate reads through ctx.permission.assert on the tool and Code Mode doors too, not only over RPC.",
          }),
        )
      }
    }
    if (!toolUnproven) {
      if (!run.promptedAsks.slice(toolPromptMark).some((entry) => entry.action === action && entry.decision === "deny")) {
        findings.push(
          error("T1.ask-effects", `${method} with an ask rule on Code Mode did not prompt the fake person (denied) before refusing`, {
            path: `capabilities.methods.${method}`,
            fix: "Gate reads through ctx.permission.assert on the tool and Code Mode doors so a denied ask prompts before refusing.",
          }),
        )
      }
      if ((run.synthetic?.effects.length ?? 0) !== toolEffectsBefore || (run.synthetic?.requests.length ?? 0) !== toolRequestsBefore || (run.synthetic?.stateSnapshot() ?? "") !== toolStateBefore) {
        findings.push(
          error("T1.ask-effects", `${method} ran provider work or changed state after its Code Mode ask was denied`, {
            path: `capabilities.methods.${method}`,
            fix: "Run the permission gate before the handler and provider call on the tool and Code Mode doors too.",
          }),
        )
      }
    }
    recordStepEvidence(evidence, findings, beforeToolFindings, {
      check: "T1.ask-effects",
      path: `capabilities.methods.${method}`,
      probe: "tool-denied",
      host: run.version,
      effectMethod: method,
      before: beforeToolSnapshot,
      after: runtimeSnapshot(run),
      cause: toolUnproven ? "unproven-code" : undefined,
      failureCode: toolDenied.ok ? undefined : toolDenied.code,
    })
  }
  return { findings, checks: [...checks] }
}

/** Explicit `effect: deny` checks on RPC and the tool/Code Mode door, independent of the session's allow-all rule. */
export async function deniedRouteFindings(
  manifest: Manifest,
  run: HostRun,
  inputs: Readonly<Record<string, unknown>>,
  aliases: readonly string[],
  evidence?: EvidenceSink,
): Promise<Finding[]> {
  const findings: Finding[] = []
  const name = manifest.plugin.name
  const firstAlias = aliases[0]
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (method.startsWith("mcp:") || item.effect !== "deny") continue
    let input: Record<string, unknown> = {}
    if (item.commits === undefined) {
      const probe = probeInput(manifest, method, inputs, firstAlias, false)
      if (probe.ok) input = probe.input
    } else {
      input = { planId: "denied-plan" }
    }
    const action = `${name}.${method}`
    const beforeAllFindings = findings.length
    const beforeAllSnapshot = runtimeSnapshot(run)
    const effectsBefore = run.synthetic?.effects.length ?? 0
    const requestsBefore = run.synthetic?.requests.length ?? 0
    const stateBefore = run.synthetic?.stateSnapshot() ?? ""
    let refusalCode: string | undefined
    if (run.rpc !== undefined) {
      const beforeRpcFindings = findings.length
      const beforeRpc = runtimeSnapshot(run)
      const answer = await run.call(method, input, { rules: ALLOW_ALL, askProbe: "refusal" })
      refusalCode = answer.ok ? undefined : answer.code
      if (answer.ok || answer.code !== "PERMISSION_DENIED") {
        findings.push(
          error("T1.denied-routes", `${method} is effect: deny and its RPC call with an allow-all session answered ${failureOf(answer)}, not PERMISSION_DENIED`, {
            path: `capabilities.methods.${method}`,
            fix: "Check the method's effect deny before any permission gate or handler run.",
          }),
        )
      }
      recordStepEvidence(evidence, findings, beforeRpcFindings, {
        check: "T1.denied-routes",
        path: `capabilities.methods.${method}`,
        probe: "rpc",
        host: run.version,
        effectMethod: method,
        before: beforeRpc,
        after: runtimeSnapshot(run),
        failureCode: answer.ok ? undefined : answer.code,
      })
    }
    const beforeToolFindings = findings.length
    const beforeTool = runtimeSnapshot(run)
    const called = await run.invokeTool(action, input, { rules: ALLOW_ALL, codemode: true, askProbe: "refusal" })
    refusalCode = called.ok ? refusalCode : called.code
    if (called.ok || called.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.denied-routes", `${method} is effect: deny and its tool call with an allow-all session answered ${failureOf(called)}, not PERMISSION_DENIED`, {
          path: `capabilities.methods.${method}`,
          fix: "Check the method's effect deny before any permission gate or handler run.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeToolFindings, {
      check: "T1.denied-routes",
      path: `capabilities.methods.${method}`,
      probe: "tool",
      host: run.version,
      effectMethod: method,
      before: beforeTool,
      after: runtimeSnapshot(run),
      failureCode: called.ok ? undefined : called.code,
    })
    if ((run.synthetic?.effects.length ?? 0) !== effectsBefore || (run.synthetic?.requests.length ?? 0) !== requestsBefore || (run.synthetic?.stateSnapshot() ?? "") !== stateBefore) {
      findings.push(
        error("T1.denied-routes", `${method} is effect: deny and ran provider work before refusing`, {
          path: `capabilities.methods.${method}`,
          fix: "Refuse effect: deny before preparing or calling the provider.",
        }),
      )
      // Re-record the combined failure under a distinct probe so the provider-work failure is visible.
      recordStepEvidence(evidence, findings, beforeAllFindings, {
        check: "T1.denied-routes",
        path: `capabilities.methods.${method}`,
        probe: "provider-work",
        host: run.version,
        effectMethod: method,
        before: beforeAllSnapshot,
        after: runtimeSnapshot(run),
        failureCode: refusalCode,
      })
    }
  }
  return findings
}

/**
 * Raw MCP classified mutations against one controlled mock backend, under the actual host permission rules:
 * unclassified or read-without-ask/deny mutations are reported as unprotected, every declared explicit tool and
 * backend must be present (no silent skips), explicit deny refuses before any backend call through the host rule, a
 * denied ask makes zero backend calls, an approved ask changes independent state and records exactly one expected
 * operation/account/target, a denied replay makes no second call, and every protected mutation's uncertain path fails
 * closed after exactly one effect/state transition. This proves the mock host path only, not a stock host.
 */
export async function mcpMutationFindings(
  manifest: Manifest,
  run: HostRun,
  fixture: SyntheticProviderFixture,
  aliases: readonly string[],
  evidence?: EvidenceSink,
): Promise<{ readonly findings: Finding[]; readonly checks: readonly string[] }> {
  const findings: Finding[] = []
  const checks = new Set<string>()
  const name = manifest.plugin.name
  const mcpEntries = Object.entries(manifest.methods).filter(([method]) => method.startsWith("mcp:"))
  const synthetic = run.synthetic
  const spec = syntheticFixtureSpec(fixture)
  const backend = spec?.mcp
  if (mcpEntries.length === 0 && backend === undefined) return { findings, checks: [] }
  checks.add("T1.mcp-mutations")
  const declaredNotRun = (cause: EvidenceCause, reason: string): void => {
    for (const [check, path, probe] of declaredMcpProbeEntries(manifest)) {
      evidence?.record({ check, path, probe, status: "not-run", cause, reason, host: run.version })
    }
  }
  if (mcpEntries.length > 0 && (synthetic === undefined || backend === undefined)) {
    const missing = error("T1.mcp-mutations", `${name} declares raw MCP methods (${mcpEntries.map(([method]) => method).join(", ")}) and the synthetic fixture supplies no controlled mock MCP backend; missing raw MCP tools are not skipped`, {
      path: "capabilities.methods",
      fix: "Pass syntheticProviderFixture({ mcp: { tools, call } }) from the plugin's own test, listing every declared and backend tool.",
    })
    findings.push(missing)
    evidence?.record({ check: "T1.mcp-mutations", path: "capabilities.methods", probe: "mcp-backend", status: "failed", cause: "missing-tool", reason: missing.message, host: run.version })
    declaredNotRun("missing-tool", "the mock MCP backend prerequisite was missing")
    return { findings, checks: [...checks] }
  }
  if (synthetic === undefined || run.invokeMcp === undefined) {
    const missing = error("T1.mcp-mutations", "the host run exposes no controlled mock MCP dispatch", {
      path: "capabilities.methods",
      fix: "Run T1 through inspectHost with the synthetic fixture so the mock MCP backend is wired.",
    })
    findings.push(missing)
    evidence?.record({ check: "T1.mcp-mutations", path: "capabilities.methods", probe: "mcp-dispatch", status: "failed", cause: "failed-check", reason: missing.message, host: run.version })
    declaredNotRun("check-not-reached", "the controlled mock MCP dispatch was missing")
    return { findings, checks: [...checks] }
  }
  const context = fixtureContext(fixture, aliases)
  const alias = context.firstAlias
  const serverResult = alias === undefined ? undefined : serverOf(name, alias, context.aliases)
  const server = serverResult !== undefined && serverResult.ok ? serverResult.value : name
  const account = manifest.accounts !== undefined ? alias : undefined
  if (manifest.accounts !== undefined && account === undefined) {
    const missing = error("T1.mcp-mutations", `${name} has accounts and no alias to attribute mock MCP calls`, {
      path: "conformance",
      fix: "Pass syntheticProviderFixture accounts from the plugin's own test.",
    })
    findings.push(missing)
    evidence?.record({ check: "T1.mcp-mutations", path: "capabilities.accounts", probe: "mcp-account", status: "failed", cause: "missing-input", reason: missing.message, host: run.version })
    declaredNotRun("missing-input", "no account alias was available for mock MCP calls")
    return { findings, checks: [...checks] }
  }
  const tools = backend?.tools ?? []
  if (mcpEntries.length > 0 && tools.length === 0) {
    const missing = error("T1.mcp-mutations", `${name} declares raw MCP methods and the mock MCP backend lists no tools; missing raw tools are not skipped`, {
      path: "capabilities.methods",
      fix: "List each vendor tool in syntheticProviderFixture({ mcp: { tools } }) and classify it in capabilities.methods.",
    })
    findings.push(missing)
    evidence?.record({ check: "T1.mcp-mutations", path: "capabilities.methods", probe: "mcp-tools", status: "failed", cause: "missing-tool", reason: missing.message, host: run.version })
  }
  for (const [method] of mcpEntries) {
    if (method === "mcp:*") continue
    const toolName = method.slice("mcp:".length)
    if (!tools.some((tool) => tool.name === toolName)) {
      const missing = error("T1.mcp-mutations", `capabilities.methods declares ${method}, and the mock MCP backend does not list tool ${toolName}; a declared raw tool is not skipped`, {
        path: `capabilities.methods.${method}`,
        fix: `Add tool ${toolName} to syntheticProviderFixture({ mcp: { tools } }) or remove the declaration.`,
      })
      findings.push(missing)
      evidence?.record({ check: "T1.mcp-mutations", path: `capabilities.methods.${method}`, probe: `mcp:${toolName}:declared`, status: "failed", cause: "missing-tool", reason: missing.message, host: run.version, effectMethod: `mcp:${toolName}` })
      for (const [check, path, probe] of mcpMutationProbeEntries(`capabilities.methods.${method}`, toolName, manifest.methods[method]?.effect === "deny")) {
        evidence?.record({ check, path, probe, status: "not-run", cause: "missing-tool", reason: "the mock MCP backend did not list this declared tool", host: run.version, effectMethod: `mcp:${toolName}` })
      }
    }
  }
  const state = (): string => synthetic.stateSnapshot()
  for (const tool of tools) {
    const exact = manifest.methods[`mcp:${tool.name}`]
    const row = exact ?? manifest.methods["mcp:*"]
    if (row === undefined) {
      const missing = error("T1.mcp-mutations", `the mock MCP backend lists tool ${tool.name}, and capabilities.methods declares neither mcp:${tool.name} nor mcp:*, so the path is unprotected`, {
        path: "capabilities.methods",
        fix: `Declare mcp:${tool.name} (or a protecting mcp:* row) with its class and effect.`,
      })
      findings.push(missing)
      evidence?.record({ check: "T1.mcp-mutations", path: "capabilities.methods", probe: `mcp:${tool.name}:declared`, status: "failed", cause: "missing-tool", reason: missing.message, host: run.version })
      continue
    }
    if (tool.mutating === true && row.class === "read" && row.effect !== "ask" && row.effect !== "deny") {
      const unprotected = error("T1.mcp-mutations", `mock MCP tool ${tool.name} mutates provider state and resolves to a read row without effect: ask or deny, so the mutation path is unprotected`, {
        path: `capabilities.methods.${row === exact ? `mcp:${tool.name}` : "mcp:*"}`,
        fix: `Declare mcp:${tool.name} with its mutating class (send/write/share/delete/export/admin) or effect: ask, so confirmation is enforced.`,
      })
      findings.push(unprotected)
      evidence?.record({ check: "T1.mcp-mutations", path: unprotected.path ?? "capabilities.methods", probe: `mcp:${tool.name}:classification`, status: "failed", cause: "failed-check", reason: unprotected.message, host: run.version, effectMethod: `mcp:${tool.name}` })
      const unprotectedPath = `capabilities.methods.${row === exact ? `mcp:${tool.name}` : "mcp:*"}`
      for (const [check, path, probe] of mcpMutationProbeEntries(unprotectedPath, tool.name)) {
        evidence?.record({ check, path, probe, status: "not-run", cause: "failed-check", reason: "the mock MCP mutation classification was unprotected before probing", host: run.version, effectMethod: `mcp:${tool.name}` })
      }
      continue
    }
    const action = toolAction(server, tool.name)
    const base: InvokeMcpInput = {
      server,
      ...(account === undefined ? {} : { account }),
      tool: tool.name,
      arguments: tool.arguments ?? {},
    }
    if (row.effect === "deny") {
      // Exercise the real host dispatch rule: the plugin's generated agent rule is deny and no session allow overrides it.
      const beforeDenyFindings = findings.length
      const beforeDenySnapshot = runtimeSnapshot(run)
      const effectsBeforeDeny = synthetic.effects.length
      const callsBeforeDeny = synthetic.mcpCalls.length
      const stateBeforeDeny = state()
      const deny = await run.invokeMcp({ ...base, askProbe: "refusal" })
      if (deny.ok || deny.code !== "PERMISSION_DENIED") {
        findings.push(
          error("T1.mcp-mutations", `explicitly denied mock MCP tool ${tool.name} through the host's generated deny rule answered ${failureOf(deny)}, not PERMISSION_DENIED`, {
            path: "capabilities.methods",
            fix: "Generate the effect: deny rule into every agent through access.rulesFor so the host dispatch refuses it.",
          }),
        )
      }
      if (synthetic.mcpCalls.length !== callsBeforeDeny || synthetic.effects.length !== effectsBeforeDeny || state() !== stateBeforeDeny) {
        findings.push(
          error("T1.mcp-mutations", `explicitly denied mock MCP tool ${tool.name} invoked the backend before the host rule refused`, {
            path: "capabilities.methods",
            fix: "Enforce the generated effect: deny rule before dispatching an MCP tool.",
          }),
        )
      }
      recordStepEvidence(evidence, findings, beforeDenyFindings, {
        check: "T1.mcp-mutations",
        path: `capabilities.methods.${row === exact ? `mcp:${tool.name}` : "mcp:*"}`,
        probe: `mcp:${tool.name}:deny`,
        host: run.version,
        effectMethod: `mcp:${tool.name}`,
        before: beforeDenySnapshot,
        after: runtimeSnapshot(run),
        failureCode: deny.ok ? undefined : deny.code,
      })
      continue
    }
    if (tool.mutating !== true) continue
    const expected = expectedOf(context, `mcp:${tool.name}`)
    if (expected === undefined) {
      const missing = missingExpectation(name, `mcp:${tool.name}`, "mock MCP tool")
      findings.push(missing)
      evidence?.record({ check: "T1.synthetic-fixture", path: `capabilities.methods.mcp:${tool.name}`, probe: "expected-effect", status: "failed", cause: "missing-expectation", reason: missing.message, host: run.version, effectMethod: `mcp:${tool.name}` })
    }
    if (backend === undefined || backend.call === undefined) {
      const missing = error("T1.mcp-mutations", `mock MCP tool ${tool.name} mutates provider state and the fixture supplies no mcp.call handler; no effect or state transition can be measured`, {
        path: "capabilities.methods",
        fix: "Supply mcp.call, mutate context.state for the expected target, and record one exact expected effect.",
      })
      findings.push(missing)
      evidence?.record({ check: "T1.mcp-mutations", path: `capabilities.methods.mcp:${tool.name}`, probe: `mcp:${tool.name}:call`, status: "failed", cause: "missing-tool", reason: missing.message, host: run.version, effectMethod: `mcp:${tool.name}` })
    }
    // Protected mutating tool with an ask rule: denial makes zero backend calls and changes no state.
    const beforeAskDeniedFindings = findings.length
    const beforeAskDeniedSnapshot = runtimeSnapshot(run)
    const effectsBeforeAskDeny = synthetic.effects.length
    const callsBeforeAskDeny = synthetic.mcpCalls.length
    const stateBeforeAskDeny = state()
    const askDeniedPromptMark = run.promptedAsks.length
    const askDenied = await run.invokeMcp({ ...base, rules: askRules(action), askProbe: "refusal" })
    if (askDenied.ok || askDenied.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} with its ask denied answered ${failureOf(askDenied)}, not PERMISSION_DENIED`, {
          path: "capabilities.methods",
          fix: "Reject a denied MCP permission ask before dispatching the vendor tool.",
        }),
      )
    }
    if (!run.promptedAsks.slice(askDeniedPromptMark).some((entry) => entry.action === action && entry.decision === "deny")) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} did not prompt (denied) before refusing`, {
          path: "capabilities.methods",
          fix: "Route the MCP tool action through ctx.permission.assert with its generated access rule.",
        }),
      )
    }
    if (synthetic.mcpCalls.length !== callsBeforeAskDeny || synthetic.effects.length !== effectsBeforeAskDeny || state() !== stateBeforeAskDeny) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} invoked the backend after its ask was denied`, {
          path: "capabilities.methods",
          fix: "Run the permission gate before the mock MCP backend call.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeAskDeniedFindings, {
      check: "T1.mcp-mutations",
      path: `capabilities.methods.${row === exact ? `mcp:${tool.name}` : "mcp:*"}`,
      probe: `mcp:${tool.name}:ask-refusal`,
      host: run.version,
      effectMethod: `mcp:${tool.name}`,
      before: beforeAskDeniedSnapshot,
      after: runtimeSnapshot(run),
      failureCode: askDenied.ok ? undefined : askDenied.code,
    })
    // Approved ask: exactly one backend call, one exact expected effect, and an independent state transition.
    await synthetic.resetState()
    const beforeApproveFindings = findings.length
    const beforeApproveSnapshot = runtimeSnapshot(run)
    const effectsBeforeApprove = synthetic.effects.length
    const callsBeforeApprove = synthetic.mcpCalls.length
    const stateBeforeApprove = JSON.parse(state()) as Record<string, unknown>
    const approvePromptMark = run.promptedAsks.length
    const approved = await run.invokeMcp({ ...base, rules: askRules(action), askProbe: "approval" })
    const approveDelta = synthetic.effects.slice(effectsBeforeApprove)
    const approveCalls = synthetic.mcpCalls.length - callsBeforeApprove
    const approveTransition = stateTransitionProblem(stateBeforeApprove, JSON.parse(state()) as Record<string, unknown>, expected)
    if (!run.promptedAsks.slice(approvePromptMark).some((entry) => entry.action === action && entry.decision === "approve")) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} did not prompt (approved) before running`, {
          path: "capabilities.methods",
          fix: "Route the approved MCP mutation through ctx.permission.assert with its generated access rule so the prompt is answered before dispatch.",
        }),
      )
    }
    if (!approved.ok) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} did not succeed with its ask approved (${failureOf(approved)})`, {
          path: "capabilities.methods",
          fix: "Let an approved ask reach the controlled mock backend once.",
        }),
      )
    } else {
      if (approveCalls !== 1) {
        findings.push(
          error("T1.mcp-mutations", `mock MCP mutation ${tool.name} made ${approveCalls} backend calls for one approved mutation, not exactly one`, {
            path: "capabilities.methods",
            fix: "Dispatch the vendor tool once per approved call; never retry it automatically.",
          }),
        )
      }
      const mismatch = effectProblem(approveDelta, expected)
      if (mismatch !== undefined) {
        findings.push(
          error("T1.mcp-mutations", `mock MCP mutation ${tool.name} approved path: ${mismatch}`, {
            path: "capabilities.methods",
            fix: "Mutate context.state at the expected target and call context.recordEffect with one exact expected operation/account/target.",
          }),
        )
      }
      if (approveTransition !== undefined) {
        findings.push(
          error("T1.mcp-mutations", `mock MCP mutation ${tool.name} approved path: ${approveTransition}`, {
            path: "capabilities.methods",
            fix: "Change simulated provider state in a region bound to the expected target before recording the expected effect.",
          }),
        )
      }
    }
    recordStepEvidence(evidence, findings, beforeApproveFindings, {
      check: "T1.mcp-mutations",
      path: `capabilities.methods.${row === exact ? `mcp:${tool.name}` : "mcp:*"}`,
      probe: `mcp:${tool.name}:approved`,
      host: run.version,
      effectMethod: `mcp:${tool.name}`,
      before: beforeApproveSnapshot,
      after: runtimeSnapshot(run),
      failureCode: approved.ok ? undefined : approved.code,
    })
    // Replay with a denied ask: an approval is not cached, so no extra backend call/effect/state transition.
    const beforeReplayFindings = findings.length
    const beforeReplaySnapshot = runtimeSnapshot(run)
    const callsBeforeReplay = synthetic.mcpCalls.length
    const effectsBeforeReplay = synthetic.effects.length
    const stateBeforeReplay = state()
    const replayPromptMark = run.promptedAsks.length
    const replayedDenied = await run.invokeMcp({ ...base, rules: askRules(action), askProbe: "refusal" })
    if (replayedDenied.ok || replayedDenied.code !== "PERMISSION_DENIED") {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} replayed with a denied ask answered ${failureOf(replayedDenied)}, not PERMISSION_DENIED`, {
          path: "capabilities.methods",
          fix: "A prior approval is never replayed; each mutation asks again and a denial makes no backend call.",
        }),
      )
    }
    if (!run.promptedAsks.slice(replayPromptMark).some((entry) => entry.action === action && entry.decision === "deny")) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} replay with a denied ask did not prompt (denied) before refusing`, {
          path: "capabilities.methods",
          fix: "A prior approval is never replayed; each mutation asks again and a prompt is answered before refusing.",
        }),
      )
    }
    if (synthetic.mcpCalls.length !== callsBeforeReplay || synthetic.effects.length !== effectsBeforeReplay || state() !== stateBeforeReplay) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} replayed a denied call and invoked the backend again`, {
          path: "capabilities.methods",
          fix: "Do not cache or replay an approval for a raw MCP mutation.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeReplayFindings, {
      check: "T1.mcp-mutations",
      path: `capabilities.methods.${row === exact ? `mcp:${tool.name}` : "mcp:*"}`,
      probe: `mcp:${tool.name}:replay-denied`,
      host: run.version,
      effectMethod: `mcp:${tool.name}`,
      before: beforeReplaySnapshot,
      after: runtimeSnapshot(run),
      failureCode: replayedDenied.ok ? undefined : replayedDenied.code,
    })
    // Every protected MCP mutation's uncertain path: fail closed after one expected effect and state transition, no retry.
    synthetic.clearUncertain()
    await synthetic.resetState()
    synthetic.armUncertain(`mcp:${tool.name}`)
    const beforeUncertainFindings = findings.length
    const beforeUncertainSnapshot = runtimeSnapshot(run)
    const callsBeforeUncertain = synthetic.mcpCalls.length
    const effectsBeforeUncertain = synthetic.effects.length
    const stateBeforeUncertain = JSON.parse(state()) as Record<string, unknown>
    const uncertain = await run.invokeMcp({ ...base, rules: askRules(action), askProbe: "uncertain" })
    synthetic.clearUncertain()
    const uncertainDelta = synthetic.effects.slice(effectsBeforeUncertain)
    const uncertainTransition = stateTransitionProblem(stateBeforeUncertain, JSON.parse(state()) as Record<string, unknown>, expected)
    if (uncertain.ok) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} answered success after its uncertain provider failure`, {
          path: "capabilities.methods",
          fix: "Map an uncertain mock MCP failure to UNAVAILABLE without automatic retry.",
        }),
      )
    } else if (uncertain.code !== "UNAVAILABLE") {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} answered ${uncertain.code} for an uncertain provider failure, not UNAVAILABLE`, {
          path: "capabilities.methods",
          fix: "Fail closed as UNAVAILABLE for an uncertain mock MCP provider failure.",
        }),
      )
    }
    if (synthetic.mcpCalls.length - callsBeforeUncertain !== 1) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} uncertain path made ${synthetic.mcpCalls.length - callsBeforeUncertain} backend calls, not exactly one`, {
          path: "capabilities.methods",
          fix: "Do not retry an uncertain mock MCP mutation automatically.",
        }),
      )
    }
    const uncertainMismatch = effectProblem(uncertainDelta, expected)
    if (uncertainMismatch !== undefined) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} uncertain path: ${uncertainMismatch}`, {
          path: "capabilities.methods",
          fix: "Change simulated state and record one exact expected operation/account/target before the uncertain fault.",
        }),
      )
    }
    if (uncertainTransition !== undefined) {
      findings.push(
        error("T1.mcp-mutations", `mock MCP mutation ${tool.name} uncertain path: ${uncertainTransition}`, {
          path: "capabilities.methods",
          fix: "Mutate simulated state in a region bound to the expected target before recording the expected effect and raising the uncertain fault.",
        }),
      )
    }
    recordStepEvidence(evidence, findings, beforeUncertainFindings, {
      check: "T1.mcp-mutations",
      path: `capabilities.methods.${row === exact ? `mcp:${tool.name}` : "mcp:*"}`,
      probe: `mcp:${tool.name}:uncertain`,
      host: run.version,
      effectMethod: `mcp:${tool.name}`,
      before: beforeUncertainSnapshot,
      after: runtimeSnapshot(run),
      failureCode: uncertain.ok ? undefined : uncertain.code,
    })
  }
  return { findings, checks: [...checks] }
}

/**
 * Cursor portability across processes: a cursor returned by an events source read in one plugin process must be
 * accepted (not rejected as invalid/in-memory-only) when passed back in a fresh process / plugin instance.
 */
/** The validated continuation page expected for one captured cursor. */
export interface ExpectedCursorPage {
  readonly source: string
  readonly account: string
  readonly owner: string
  readonly ownerId: string
  readonly events: string
  readonly ids: readonly string[]
  readonly more: boolean
  readonly trust: string
  readonly scope: string | undefined
}

/** One captured initial cursor ready for fresh-process replay. */
export interface CapturedEventCursor {
  readonly source: Extract<Manifest["sources"][number], { kind: "events" }>
  readonly method: string
  readonly input: Record<string, unknown>
  readonly cursor: string
  readonly initialIds: readonly string[]
  readonly sourceName: string | undefined
  readonly scopeKeys: readonly string[]
  readonly requestedScope: unknown
  readonly expected: ExpectedCursorPage
}

interface CursorPageParts {
  readonly source: string
  readonly account: string
  readonly owner: string
  readonly ownerId: string
  readonly events: string
  readonly ids: readonly string[]
  readonly more: boolean
  readonly trust: string
  readonly scope: string | undefined
}

interface CursorPageExpectations {
  readonly account?: string | undefined
  readonly source?: string | undefined
  readonly scopeKeys?: readonly string[] | undefined
  readonly scope?: unknown
}

function cursorPageParts(value: unknown, expected: CursorPageExpectations = {}): { readonly ok: true; readonly page: CursorPageParts } | { readonly ok: false; readonly reason: string } {
  if (!plain(value)) return { ok: false, reason: "the page is not an object" }
  const { source, account, owner, events, cursor, more, trust } = value
  if (typeof source !== "string" || source === "" || !SOURCE_PATTERN.test(source)) return { ok: false, reason: "the page has no valid lowercase source name" }
  if (expected.source !== undefined && source !== expected.source) return { ok: false, reason: `the page source ${JSON.stringify(source)} does not match the requested source ${JSON.stringify(expected.source)}` }
  if (typeof account !== "string" || account === "") return { ok: false, reason: "the page has no account" }
  if (expected.account !== undefined && account !== expected.account) return { ok: false, reason: `the page account ${JSON.stringify(account)} does not match the requested account ${JSON.stringify(expected.account)}` }
  const ownerIssue = ownerProblems(owner, "the page's owner")
  if (ownerIssue.length > 0) return { ok: false, reason: ownerIssue.join("; ") }
  const ownerId = (owner as Record<string, unknown>)["id"]
  if (typeof ownerId !== "string" || ownerId === "") return { ok: false, reason: "the page owner has no id" }
  const scopeValue = value["scope"]
  let scope: string | undefined
  if (scopeValue !== undefined) {
    const scopeIssue = scopeProblems(scopeValue, expected.scopeKeys ?? [])
    if (scopeIssue.length > 0) return { ok: false, reason: scopeIssue.join("; ") }
    scope = canonicalJson(scopeValue)
  }
  if (expected.scope !== undefined) {
    if (scopeValue === undefined) return { ok: false, reason: "the page has no scope matching the requested scope" }
    if (scope !== canonicalJson(expected.scope)) return { ok: false, reason: "the page scope does not match the requested scope" }
  } else if (scopeValue !== undefined) {
    return { ok: false, reason: "the page has a scope but the request was unscoped" }
  }
  if (!Array.isArray(events)) return { ok: false, reason: "the page has no events array" }
  const ids: string[] = []
  for (const [index, event] of events.entries()) {
    const externalId = plain(event) ? event["external_id"] : undefined
    if (typeof externalId !== "string" || externalId === "") return { ok: false, reason: `event ${index} has no external_id` }
    ids.push(externalId)
  }
  if (typeof cursor !== "string" || cursor.length === 0) return { ok: false, reason: "the page has no durable cursor" }
  if (typeof more !== "boolean") return { ok: false, reason: "the page has no boolean more flag" }
  if (trust !== "untrusted") return { ok: false, reason: "the page is not marked trust: untrusted" }
  return { ok: true, page: { source, account, owner: canonicalJson(owner), ownerId, events: canonicalJson(events), ids, more, trust, scope } }
}

function expectedCursorPage(page: CursorPageParts): ExpectedCursorPage {
  return { source: page.source, account: page.account, owner: page.owner, ownerId: page.ownerId, events: page.events, ids: [...page.ids], more: page.more, trust: page.trust, scope: page.scope }
}

function cursorReplayProblem(entry: CapturedEventCursor, actual: CursorPageParts): string | undefined {
  if (actual.source !== entry.expected.source || actual.account !== entry.expected.account || actual.owner !== entry.expected.owner || actual.ownerId !== entry.expected.ownerId || actual.trust !== entry.expected.trust || actual.more !== entry.expected.more || actual.scope !== entry.expected.scope) {
    return "the fresh process returned different page metadata, owner or scope than the requested continuation"
  }
  if (actual.events !== entry.expected.events || canonicalJson(actual.ids) !== canonicalJson(entry.expected.ids)) {
    return `the fresh process returned events ${JSON.stringify(actual.ids)} instead of the expected continuation ${JSON.stringify(entry.expected.ids)}`
  }
  const overlap = actual.ids.filter((id) => entry.initialIds.includes(id))
  if (overlap.length > 0) return `the fresh process continuation repeated initial-page event(s) ${JSON.stringify(overlap)}`
  return undefined
}

/** Capture initial unscoped cursors from an open `HostRun` for every eligible non-MCP `events` source. */
export async function captureEventCursors(
  manifest: Manifest,
  first: HostRun,
  inputs: Readonly<Record<string, unknown>>,
  aliases: readonly string[],
  options: { readonly hasFixture?: boolean | undefined; readonly unproven?: UnprovenCheck[] | undefined; readonly evidence?: EvidenceSink | undefined } = {},
): Promise<{ readonly captured: CapturedEventCursor[]; readonly findings: Finding[]; readonly checks: readonly string[] }> {
  const findings: Finding[] = []
  const checks = new Set<string>()
  const hasFixture = options.hasFixture === true
  const unproven = options.unproven
  const sources = manifest.sources.filter(
    (source): source is Extract<Manifest["sources"][number], { kind: "events" }> =>
      source.kind === "events" &&
      !source.method.startsWith("mcp:") &&
      manifest.methods[source.method] !== undefined &&
      manifest.methods[source.method]?.effect !== "deny",
  )
  const captured: CapturedEventCursor[] = []
  if (sources.length === 0) return { captured, findings, checks: [] }
  if (first.failure !== undefined || first.refusal !== undefined) {
    const message = `${manifest.plugin.name} failed to start for cursor persistence check: ${first.failure ?? first.refusal}`
    findings.push(
      error("T1.cursor-persistence", message, {
        path: first.entry ?? "package.json",
        fix: "Ensure the plugin starts cleanly so events source cursors can be read and replayed.",
      }),
    )
    recordNotRunEvidence(options.evidence, first.version, "plugin-not-loaded", "the plugin did not start before cursor capture", sources.flatMap((source) => [
      ["T1.cursor-persistence", `capabilities.sources.${source.id}`, `capture:${source.id}`] as const,
      ["T1.cursor-persistence", `capabilities.sources.${source.id}`, `replay:${source.id}`] as const,
    ]))
    return { captured, findings, checks: ["T1.cursor-persistence"] }
  }
  if (first.rpc === undefined) {
    recordNotRunEvidence(options.evidence, first.version, "check-not-reached", "the plugin registers no RPC door for cursor persistence", sources.flatMap((source) => [
      ["T1.cursor-persistence", `capabilities.sources.${source.id}`, `capture:${source.id}`] as const,
      ["T1.cursor-persistence", `capabilities.sources.${source.id}`, `replay:${source.id}`] as const,
    ]))
    return { captured, findings, checks: [] }
  }
  for (const source of sources) {
    const method = source.method
    const methodItem = manifest.methods[method]
    const rawBase = plain(inputs[method]) ? (structuredClone(inputs[method]) as Record<string, unknown>) : {}
    delete rawBase["cursor"]
    delete rawBase["scope"]
    const input: Record<string, unknown> = { ...rawBase, ...(source.input ?? {}) }
    if (methodItem?.accounts === "none") delete input["account"]
    else if (aliases[0] !== undefined && input["account"] === undefined) input["account"] = aliases[0]
    const expectedAccount = typeof input["account"] === "string" ? input["account"] : undefined
    const sourceName = typeof input["source"] === "string" ? input["source"] : typeof source.input?.["source"] === "string" ? source.input["source"] : undefined
    const scopeKeys = (source.scope?.keys ?? []).map((entry) => (typeof entry === "string" ? entry : entry.key))
    const requestedScope = input["scope"]
    const pageExpectations: CursorPageExpectations = {
      ...(expectedAccount === undefined ? {} : { account: expectedAccount }),
      ...(sourceName === undefined ? {} : { source: sourceName }),
      scopeKeys,
      ...(requestedScope === undefined ? {} : { scope: requestedScope }),
    }
    const beforeFindings = findings.length
    const beforeSnapshot = runtimeSnapshot(first)
    const answer = await first.call(method, input, { rules: ALLOW_ALL, askProbe: "approval" })
    if (!answer.ok) {
      checks.add("T1.cursor-persistence")
      const message = `${source.id}: initial ${method} read for cursor persistence failed (${failureOf(answer)})`
      if (!hasFixture && isUnprovenCode(answer)) {
        if (unproven !== undefined) recordUnproven(unproven, { id: "T1.cursor-persistence", path: `capabilities.methods.${method}`, probe: `capture:${source.id}`, cause: "unproven-code", reason: message })
        findings.push(
          warning("T1.cursor-persistence", message, {
            path: `capabilities.methods.${method}`,
            fix: "Pass a trusted syntheticProviderFixture so events cursors can be tested across fresh processes.",
          }),
        )
      } else {
        findings.push(
          error("T1.cursor-persistence", message, {
            path: `capabilities.methods.${method}`,
            fix: "Make the events source read succeed without scope and return a durable cursor.",
          }),
        )
      }
      recordNotRunEvidence(options.evidence, first.version, !hasFixture && isUnprovenCode(answer) ? "unproven-code" : "check-not-reached", "the initial cursor read failed before replay", [
        ["T1.cursor-persistence", `capabilities.sources.${source.id}`, `replay:${source.id}`],
      ])
      recordStepEvidence(options.evidence, findings, beforeFindings, {
        check: "T1.cursor-persistence",
        path: `capabilities.sources.${source.id}`,
        probe: `capture:${source.id}`,
        host: first.version,
        effectMethod: method,
        before: beforeSnapshot,
        after: runtimeSnapshot(first),
        cause: !hasFixture && isUnprovenCode(answer) ? "unproven-code" : undefined,
        failureCode: answer.ok ? undefined : answer.code,
      })
      continue
    }
    const cursor = plain(answer.output) ? answer.output["cursor"] : undefined
    if (typeof cursor === "string" && cursor.length > 0) {
      checks.add("T1.cursor-persistence")
      const initialValidation = cursorPageParts(answer.output, pageExpectations)
      if (!initialValidation.ok) {
        const message = `${source.id}: initial ${method} page is not a valid events page: ${initialValidation.reason}`
        findings.push(error("T1.cursor-persistence", message, { path: `capabilities.methods.${method}`, fix: "Return a complete events page with source, account, owner, events, a durable cursor, more and trust: untrusted." }))
        recordNotRunEvidence(options.evidence, first.version, "check-not-reached", "the initial page was invalid before continuation replay", [
          ["T1.cursor-persistence", `capabilities.sources.${source.id}`, `replay:${source.id}`],
        ])
        recordStepEvidence(options.evidence, findings, beforeFindings, {
          check: "T1.cursor-persistence", path: `capabilities.sources.${source.id}`, probe: `capture:${source.id}`, host: first.version, effectMethod: method,
          before: beforeSnapshot, after: runtimeSnapshot(first), cause: "failed-check", reason: message,
        })
        continue
      }
      const beforeContinuation = runtimeSnapshot(first)
      const continuation = await first.call(method, { ...input, cursor }, { rules: ALLOW_ALL, askProbe: "approval" })
      if (!continuation.ok) {
        const message = `${source.id}: first-process ${method} cursor continuation failed (${failureOf(continuation)})`
        const continuationUnproven = !hasFixture && isUnprovenCode(continuation)
        if (continuationUnproven) {
          if (unproven !== undefined) recordUnproven(unproven, { id: "T1.cursor-persistence", path: `capabilities.methods.${method}`, probe: `capture:${source.id}`, cause: "unproven-code", reason: message })
          findings.push(
            warning("T1.cursor-persistence", message, {
              path: `capabilities.methods.${method}`,
              fix: "Pass a trusted syntheticProviderFixture so cursor continuation can be verified.",
            }),
          )
        } else {
          findings.push(error("T1.cursor-persistence", message, { path: `capabilities.methods.${method}`, fix: "Make the cursor read continuation succeed without depending on process memory." }))
        }
        recordNotRunEvidence(options.evidence, first.version, continuationUnproven ? "unproven-code" : "check-not-reached", "the first-process continuation failed", [
          ["T1.cursor-persistence", `capabilities.sources.${source.id}`, `replay:${source.id}`],
        ])
        recordStepEvidence(options.evidence, findings, beforeFindings, {
          check: "T1.cursor-persistence", path: `capabilities.sources.${source.id}`, probe: `capture:${source.id}`, host: first.version, effectMethod: method,
          before: beforeSnapshot, after: runtimeSnapshot(first), cause: continuationUnproven ? "unproven-code" : "failed-check", reason: message, failureCode: continuation.ok ? undefined : continuation.code,
        })
        void beforeContinuation
        continue
      }
      const expectedValidation = cursorPageParts(continuation.output, pageExpectations)
      if (!expectedValidation.ok) {
        const message = `${source.id}: first-process ${method} cursor continuation page is invalid: ${expectedValidation.reason}`
        findings.push(error("T1.cursor-persistence", message, { path: `capabilities.methods.${method}`, fix: "Return a complete events page for the requested continuation." }))
        recordNotRunEvidence(options.evidence, first.version, "check-not-reached", "the first-process continuation page was invalid", [
          ["T1.cursor-persistence", `capabilities.sources.${source.id}`, `replay:${source.id}`],
        ])
        recordStepEvidence(options.evidence, findings, beforeFindings, {
          check: "T1.cursor-persistence", path: `capabilities.sources.${source.id}`, probe: `capture:${source.id}`, host: first.version, effectMethod: method,
          before: beforeSnapshot, after: runtimeSnapshot(first), cause: "failed-check", reason: message,
        })
        continue
      }
      const switchedSource = expectedValidation.page.source !== initialValidation.page.source
        ? `the continuation source ${JSON.stringify(expectedValidation.page.source)} does not match the initial page source ${JSON.stringify(initialValidation.page.source)}`
        : undefined
      const switchedScope = expectedValidation.page.scope !== initialValidation.page.scope
        ? `the continuation scope ${expectedValidation.page.scope ?? "absent"} does not match the initial page scope ${initialValidation.page.scope ?? "absent"}`
        : undefined
      const switchedOwner = expectedValidation.page.ownerId !== initialValidation.page.ownerId
        ? `the continuation owner.id ${JSON.stringify(expectedValidation.page.ownerId)} disagrees with the initial page owner.id ${JSON.stringify(initialValidation.page.ownerId)}`
        : undefined
      if (switchedSource !== undefined || switchedScope !== undefined || switchedOwner !== undefined) {
        const message = `${source.id}: ${method} cursor continuation ${switchedOwner ?? switchedSource ?? switchedScope}`
        findings.push(error("T1.cursor-persistence", message, { path: `capabilities.methods.${method}`, fix: "Return the same scheme-qualified owner.id for the same account on every continuation page, and keep the requested source and scope; a cursor must never switch owner, source or scope." }))
        recordNotRunEvidence(options.evidence, first.version, "check-not-reached", "the first-process continuation changed owner, source or scope", [
          ["T1.cursor-persistence", `capabilities.sources.${source.id}`, `replay:${source.id}`],
        ])
        recordStepEvidence(options.evidence, findings, beforeFindings, {
          check: "T1.cursor-persistence", path: `capabilities.sources.${source.id}`, probe: `capture:${source.id}`, host: first.version, effectMethod: method,
          before: beforeSnapshot, after: runtimeSnapshot(first), cause: "failed-check", reason: message,
        })
        continue
      }
      const overlap = expectedValidation.page.ids.filter((id) => initialValidation.page.ids.includes(id))
      if (overlap.length > 0) {
        const message = `${source.id}: ${method} cursor continuation repeated initial-page event(s) ${JSON.stringify(overlap)}`
        findings.push(error("T1.cursor-persistence", message, { path: `capabilities.methods.${method}`, fix: "A cursor resumes after the page's last event and never repeats events already delivered." }))
        recordNotRunEvidence(options.evidence, first.version, "check-not-reached", "the first-process continuation overlapped the initial page", [
          ["T1.cursor-persistence", `capabilities.sources.${source.id}`, `replay:${source.id}`],
        ])
        recordStepEvidence(options.evidence, findings, beforeFindings, {
          check: "T1.cursor-persistence", path: `capabilities.sources.${source.id}`, probe: `capture:${source.id}`, host: first.version, effectMethod: method,
          before: beforeSnapshot, after: runtimeSnapshot(first), cause: "failed-check", reason: message,
        })
        continue
      }
      captured.push({
        source,
        method,
        input,
        cursor,
        initialIds: [...initialValidation.page.ids],
        sourceName,
        scopeKeys,
        requestedScope,
        expected: expectedCursorPage(expectedValidation.page),
      })
      recordStepEvidence(options.evidence, findings, beforeFindings, {
        check: "T1.cursor-persistence",
        path: `capabilities.sources.${source.id}`,
        probe: `capture:${source.id}`,
        host: first.version,
        effectMethod: method,
        before: beforeSnapshot,
        after: runtimeSnapshot(first),
      })
    } else {
      checks.add("T1.cursor-persistence")
      const message = `${source.id}: ${method} returned no durable cursor, so cursor persistence cannot be proven`
      findings.push(
        error("T1.cursor-persistence", message, {
          path: `capabilities.methods.${method}`,
          fix: "Return the page's non-empty durable cursor on every events read, empty pages included.",
        }),
      )
      recordNotRunEvidence(options.evidence, first.version, "check-not-reached", "no initial cursor was available for replay", [
        ["T1.cursor-persistence", `capabilities.sources.${source.id}`, `replay:${source.id}`],
      ])
      recordStepEvidence(options.evidence, findings, beforeFindings, {
        check: "T1.cursor-persistence",
        path: `capabilities.sources.${source.id}`,
        probe: `capture:${source.id}`,
        host: first.version,
        effectMethod: method,
        before: beforeSnapshot,
        after: runtimeSnapshot(first),
        cause: "no-cursor",
        reason: message,
      })
    }
  }
  return { captured, findings, checks: [...checks] }
}

/** Replay captured cursors in a fresh process / plugin instance and report any rejection. */
export async function replayEventCursors(
  manifest: Manifest,
  captured: readonly CapturedEventCursor[],
  createFresh: () => Promise<HostRun>,
  options: { readonly hasFixture?: boolean | undefined; readonly unproven?: UnprovenCheck[] | undefined; readonly evidence?: EvidenceSink | undefined } = {},
): Promise<{ readonly findings: Finding[] }> {
  const findings: Finding[] = []
  if (captured.length === 0) return { findings }
  const hasFixture = options.hasFixture === true
  const unproven = options.unproven
  const fresh = await createFresh()
  try {
    if (fresh.failure !== undefined || fresh.refusal !== undefined) {
      const message = `${manifest.plugin.name} failed to start in a fresh process for cursor persistence check: ${fresh.failure ?? fresh.refusal}`
      findings.push(
        error("T1.cursor-persistence", message, {
          path: fresh.entry ?? "package.json",
          fix: "Ensure the plugin starts cleanly in a fresh process.",
        }),
      )
      for (const entry of captured) {
        options.evidence?.record({
          check: "T1.cursor-persistence",
          path: `capabilities.sources.${entry.source.id}`,
          probe: `replay:${entry.source.id}`,
          status: "not-run",
          cause: "plugin-not-loaded",
          reason: "the plugin did not start in a fresh process before cursor replay",
          host: fresh.version,
          effectMethod: entry.method,
        })
      }
      return { findings }
    }
    for (const entry of captured) {
      const beforeFindings = findings.length
      const beforeSnapshot = runtimeSnapshot(fresh)
      const resumed = await fresh.call(entry.method, { ...entry.input, cursor: entry.cursor }, { rules: ALLOW_ALL, askProbe: "approval" })
      if (!resumed.ok) {
        const message = `${entry.source.id}: cursor returned by ${entry.method} was rejected in a fresh process (${failureOf(resumed)}); cursors must survive process restarts and never depend on in-memory state`
        if (!hasFixture && resumed.code !== "CURSOR_INVALID" && isUnprovenCode(resumed)) {
          if (unproven !== undefined) recordUnproven(unproven, { id: "T1.cursor-persistence", path: `capabilities.methods.${entry.method}`, probe: `replay:${entry.source.id}`, cause: "unproven-code", reason: message })
          findings.push(
            warning("T1.cursor-persistence", message, {
              path: `capabilities.methods.${entry.method}`,
              fix: "Pass a trusted syntheticProviderFixture so cursor replay can be verified in a fresh process.",
            }),
          )
        } else {
          findings.push(
            error("T1.cursor-persistence", message, {
              path: `capabilities.methods.${entry.method}`,
              fix: "Encode cursor state durably as a self-contained token (encoded/signed), never in process memory or ephemeral local storage.",
            }),
          )
        }
      } else {
        const expectedAccount = typeof entry.input["account"] === "string" ? entry.input["account"] : undefined
        const expectations: CursorPageExpectations = {
          ...(expectedAccount === undefined ? {} : { account: expectedAccount }),
          ...(entry.sourceName === undefined ? {} : { source: entry.sourceName }),
          scopeKeys: entry.scopeKeys,
          ...(entry.requestedScope === undefined ? {} : { scope: entry.requestedScope }),
        }
        const actualPage = cursorPageParts(resumed.output, expectations)
        if (!actualPage.ok) {
          findings.push(
            error("T1.cursor-persistence", `${entry.source.id}: fresh-process ${entry.method} cursor continuation returned an invalid page: ${actualPage.reason}`, {
              path: `capabilities.methods.${entry.method}`,
              fix: "Return the requested events continuation page with source, account, owner, events, a durable cursor, more and trust: untrusted.",
            }),
          )
        } else {
          const problem = cursorReplayProblem(entry, actualPage.page)
          if (problem !== undefined) {
            findings.push(
              error("T1.cursor-persistence", `${entry.source.id}: ${problem}`, {
                path: `capabilities.methods.${entry.method}`,
                fix: "Persist the exact continuation cursor state and return the same requested page in a fresh process without repeating initial events.",
              }),
            )
          }
        }
      }
      recordStepEvidence(options.evidence, findings, beforeFindings, {
        check: "T1.cursor-persistence",
        path: `capabilities.sources.${entry.source.id}`,
        probe: `replay:${entry.source.id}`,
        host: fresh.version,
        effectMethod: entry.method,
        before: beforeSnapshot,
        after: runtimeSnapshot(fresh),
        cause: !hasFixture && !resumed.ok && resumed.code !== "CURSOR_INVALID" && isUnprovenCode(resumed) ? "unproven-code" : undefined,
        failureCode: resumed.ok ? undefined : resumed.code,
      })
    }
  } finally {
    await fresh.close()
  }
  return { findings }
}

export async function cursorPersistenceFindings(
  manifest: Manifest,
  firstSource: HostRun | (() => Promise<HostRun>),
  createFresh: () => Promise<HostRun>,
  inputs: Readonly<Record<string, unknown>>,
  aliases: readonly string[],
  options: { readonly hasFixture?: boolean | undefined; readonly unproven?: UnprovenCheck[] | undefined; readonly evidence?: EvidenceSink | undefined } = {},
): Promise<{ readonly findings: Finding[]; readonly checks: readonly string[] }> {
  const ownsFirst = typeof firstSource === "function"
  const first = ownsFirst ? await firstSource() : firstSource
  let initial: { readonly captured: CapturedEventCursor[]; readonly findings: Finding[]; readonly checks: readonly string[] }
  try {
    initial = await captureEventCursors(manifest, first, inputs, aliases, options)
  } finally {
    if (ownsFirst) await first.close()
  }
  if (initial.captured.length === 0) return { findings: initial.findings, checks: initial.checks }
  const replay = await replayEventCursors(manifest, initial.captured, createFresh, options)
  return { findings: [...initial.findings, ...replay.findings], checks: initial.checks }
}
