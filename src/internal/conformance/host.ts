/**
 * T1, the host gate on the real embedded OpenCode 2.6.7 host.
 *
 * The plugin is loaded by OpenCode's own resolver and run in the embedded `@opencode/sdk` host (`../host`). T1 does not
 * invent a context: it records what the real `ctx` registered and then checks the record:
 *
 * - the plugin id is the manifest's name (`T1.id`);
 * - every non-MCP method is a tool with permission `<name>.<method>`, exposed to Code Mode, and an RPC method under
 *   `<name>`, with the declared bus events in its events block (`T1.doors`, `T1.codemode`, `T1.events`);
 * - a declared register method's `description` or `input` is the live tool's (`T1.methods`);
 * - the access matrix holds for every real agent at `all`, `ask-changes` and `read-only`, using `effectFor` from
 *   `./access` (`T1.permissions`);
 * - every non-read method over RPC with an allow rule and no grant is refused (LD-5, `T1.rpc-confirmation`), with a
 *   valid planId for a preview and a positive operation for the synthetic input;
 * - a commit's positive and replay paths run under an allow rule (`T1.replay-safe`);
 * - the checks ran in the embedded SDK host (`T1.embedded-host`), never as proof of a stock binary;
 * - a grant for one alias allows its own MCP tool, and the host denies another alias's with `PERMISSION_DENIED`, each
 *   assert bounded so a rule that asks is a finding and not a hang (`T1.grant-alias`);
 * - a pinned tool matches the manifest and its signature stays within the Code Mode budget (`T1.pinned`);
 * - two aliases ask for a missing account and refuse an unknown one against the running plugin (`T1.accounts`);
 * - every event the run wrote validates against the contract's catalogue, every call left its event, and a ready account
 *   left its sign-in (`T1.telemetry`).
 *
 * An untested release is no reason to refuse: the plugin starts there and reports it untested (decision 0091).
 * Evaluation and release still prove the exact supported release.
 */
import { createServer } from "node:http"
import { effectForMethod, evaluate, isMutatingMethod, serverOf, sessionRules, toolAction, type AccessLevel, type PermissionRule } from "../../access.ts"
import { isMcpSpending } from "../../access/rules.ts"
import { canonicalJson, hostInRange, OPENCODE_RANGE, type Manifest } from "../../manifest.ts"
import { createHost, type AssertResult, type HostRun } from "../host/index.ts"
import { fixtureOptionsProblems, readSyntheticFixtureOption, syntheticFixtureSpec, type SyntheticProviderFixture } from "../synthetic.ts"
import type { RecordedPrincipalCase } from "./fixture.ts"
import { principalCaseFindings } from "./principals.ts"
import { error, recordUnproven, warning, type Finding, type UnprovenCheck } from "./report.ts"
import { causeFromReason, evidenceDelta, runtimeSnapshot, type EvidenceSink } from "./evidence.ts"
import {
  askEffectFindings,
  deniedRouteFindings,
  mcpMutationFindings,
  missingSyntheticFixtureFinding,
  providerDependency,
  syntheticAccountMethod,
  syntheticEffectFindings,
  syntheticFixtureProblem,
} from "./synthetic-checks.ts"
import { telemetryFindings, telemetryStart } from "./telemetry.ts"

/** The exact supported and recommended beta host target. */
export const SUPPORTED_HOST = "2.6.7"

/** The recommended beta host. `tested` remains only independently proven stock binary runs. */
export const RECOMMENDED_HOST = SUPPORTED_HOST

/** One version outside the beta support set; conformance passes it as a simulated `app.version` to the embedded SDK, never a real host. */
export const UNSUPPORTED_HOST = "2.7.0"

/** The Node major a real host needs: `@opencode/sdk` 2.6.7 uses `await using`. */
const nodeMajor = Number(process.versions.node.split(".")[0])

/** The runtime's real-host problem, or undefined when T1 can run. Bun parses `await using` too. */
export function hostRuntimeProblem(nodeVersion: string = process.versions.node, bunVersion: string | null = (process.versions as { readonly bun?: string | undefined }).bun ?? null): Finding | undefined {
  if (bunVersion !== null) return undefined
  if (Number(nodeVersion.split(".")[0]) >= 24) return undefined
  return error("T1.host-unavailable", "T1 needs Node 24 or Bun", {
    path: "package.json",
    fix: "Run T1 on Node 24 or Bun; Node 22 cannot parse the embedded host's `await using`.",
  })
}

const UNPROVEN_CODES = new Set(["UNAVAILABLE", "INPUT_INVALID", "OPTIONS_INVALID", "rpc.invalid_input", "NEEDS_SIGN_IN"])
const UNPROVEN_PLAN_OPTIONS_PATTERN = /\bhas access read\b|\bno write roots are configured\b/i

function isUnprovenCode(answer: { readonly ok: true } | { readonly ok: false; readonly code: string }): boolean {
  return !answer.ok && UNPROVEN_CODES.has(answer.code)
}

function isUnprovenPlanFailure(answer: { readonly ok: true } | { readonly ok: false; readonly code: string; readonly message?: string }): boolean {
  if (answer.ok) return false
  if (UNPROVEN_CODES.has(answer.code)) return true
  return answer.code === "PERMISSION_DENIED" && UNPROVEN_PLAN_OPTIONS_PATTERN.test(answer.message ?? "")
}

/** What a T1 check found, the real run it judged, the check ids that ran, and any unproven checks. */
export interface HostInspection {
  readonly findings: readonly Finding[]
  readonly unproven?: readonly UnprovenCheck[] | undefined
  readonly run?: HostRun | undefined
  readonly checks?: readonly string[] | undefined
}

/** Options for one T1 host inspection. `fixture` must be a trusted factory value, never a path or plain object. */
export interface HostInspectOptions {
  readonly accounts?: readonly string[]
  readonly realAccounts?: boolean | undefined
  readonly accountMethod?: string | undefined
  readonly accountCursor?: { readonly method?: unknown; readonly account?: unknown; readonly other?: unknown } | undefined
  readonly inputs?: Readonly<Record<string, unknown>>
  readonly principals?: readonly RecordedPrincipalCase[] | undefined
  readonly fixture?: unknown
  readonly entry?: string | undefined
  readonly beforeClose?: ((run: HostRun, findings: readonly Finding[]) => Promise<void> | void) | undefined
  readonly evidence?: EvidenceSink | undefined
}

/** One compatibility policy for bare recorded aliases at host startup and cursor restart. */
export function bareHostAliasPolicy(
  manifest: Manifest,
  aliases: readonly string[],
): { readonly accounts?: Record<string, Record<string, never>>; readonly aliases: readonly string[]; readonly unavailable: boolean } {
  if (aliases.length === 0) return { aliases: [], unavailable: false }
  const accounts = Object.fromEntries(aliases.map((alias) => [alias, {} as Record<string, never>]))
  const problems = fixtureOptionsProblems(manifest, { access: "all", accounts })
  return problems.length === 0 ? { accounts, aliases, unavailable: false } : { aliases: [], unavailable: true }
}

/** Every T1 finding for one host, and the real run when it happened. */
export async function inspectHost(directory: string, manifest: Manifest, host: string, options: HostInspectOptions = {}): Promise<HostInspection> {
  const fixtureOption = readSyntheticFixtureOption(options)
  const fixtureProblem =
    fixtureOption.problem !== undefined
      ? error("T1.synthetic-fixture", fixtureOption.problem, { path: "fixtures/conformance.json", fix: "Pass syntheticProviderFixture(...) as the own data fixture option." })
      : syntheticFixtureProblem(manifest, fixtureOption.fixture)
  const fixture = fixtureOption.problem !== undefined ? undefined : (fixtureOption.fixture as SyntheticProviderFixture | undefined)
  const spec = fixture === undefined ? undefined : syntheticFixtureSpec(fixture)
  const recordedAliases = fixture !== undefined ? (spec?.accounts ?? []).map((account) => account.alias) : (options.accounts ?? [])
  const barePolicy = fixture === undefined ? bareHostAliasPolicy(manifest, recordedAliases) : undefined
  const aliases = fixture !== undefined ? recordedAliases : (barePolicy?.aliases ?? [])
  const profiles =
    fixture !== undefined
      ? Object.fromEntries((spec?.accounts ?? []).map((account) => [account.alias, account.profile ?? {}]))
      : barePolicy?.accounts
  const bareProfilesUnavailable = fixture === undefined && recordedAliases.length > 0 && barePolicy?.unavailable === true
  const pluginOptions = { ...(spec?.options ?? {}), access: "all", ...(profiles === undefined || aliases.length === 0 ? {} : { accounts: profiles }) }
  const inputs = fixture !== undefined ? ((spec?.inputs ?? {}) as Readonly<Record<string, unknown>>) : (options.inputs ?? {})
  const dependency = providerDependency(manifest)
  const hasFixture = fixture !== undefined
  const entry = options.entry
  const unproven: UnprovenCheck[] = []
  const evidence = options.evidence
  const preFindings: Finding[] = []
  const supported = hostInRange(host)
  let missingFixtureRecorded = false
  if (bareProfilesUnavailable) {
    const accountsPath = "capabilities.options.properties.accounts"
    const message = `${manifest.plugin.name} bare aliases ${recordedAliases.join(", ")} need schema-valid account profiles without a trusted syntheticProviderFixture; account and auth probes stay unproven`
    recordUnproven(unproven, { id: "T1.accounts", path: accountsPath, probe: "profiles", cause: "unconfigured-options", reason: message })
    preFindings.push(warning("T1.accounts", message, { path: accountsPath, fix: "Pass a trusted syntheticProviderFixture supplying each alias's valid profile and credential." }))
    evidence?.record({ check: "T1.accounts", path: accountsPath, probe: "profiles", status: "unproven", cause: "unconfigured-options", reason: message, host })
  }
  if (fixtureProblem !== undefined) {
    evidence?.record({ check: "T1.synthetic-fixture", path: "fixtures/conformance.json", probe: "validation", status: "failed", cause: "fixture-invalid", reason: fixtureProblem.message, host })
    return { findings: [fixtureProblem] }
  }
  if (dependency !== undefined && !hasFixture && supported) {
    const missing = missingSyntheticFixtureFinding(manifest, dependency)
    preFindings.push(missing)
    recordUnproven(unproven, { id: "T1.synthetic-fixture", path: "capabilities", probe: "provider-dependency", cause: "no-fixture", reason: missing.message })
    evidence?.record({ check: "T1.synthetic-fixture", path: "capabilities", probe: "provider-dependency", status: "unproven", cause: "no-fixture", reason: missing.message, host })
    recordMissingFixtureEvidence(evidence, manifest, host, missing.message)
    missingFixtureRecorded = true
  }
  if (manifest.accounts !== undefined && recordedAliases.length === 0) {
    const accountsError = error("T1.accounts", `${manifest.plugin.name} declares accounts and no alias/profile was supplied; empty aliases or options cannot prove planning or account probes`, {
      path: "fixtures/conformance.json",
      fix: "Record at least two aliases in fixtures/conformance.json accounts.aliases, or pass syntheticProviderFixture accounts from the plugin's own programmatic test.",
    })
    evidence?.record({ check: "T1.accounts", path: "fixtures/conformance.json", probe: "aliases", status: "failed", cause: "failed-check", reason: accountsError.message, host })
    return { findings: [...preFindings, accountsError], unproven }
  }
  if (fixture !== undefined && supported) {
    evidence?.record({ check: "T1.synthetic-fixture", path: "capabilities", probe: "provider-dependency", status: "measured", host })
  }
  const runtime = hostRuntimeProblem()
  if (runtime !== undefined) {
    evidence?.record({ check: "T1.host-unavailable", path: "package.json", probe: "runtime", status: "not-run", cause: "host-unavailable", reason: runtime.message, host })
    return { findings: [...preFindings, runtime], unproven }
  }

  if (!supported) {
    const untested = await createHost({
      directory,
      ...(entry === undefined ? {} : { entry }),
      version: host,
      pluginId: manifest.plugin.name,
      manifest,
      ...(fixture === undefined ? {} : { fixture }),
      options: pluginOptions,
    })
    try {
      const findings: Finding[] = []
      if (untested.refusal !== undefined) {
        findings.push(
          error("T1.untested-host", `OpenCode ${host} is outside ${OPENCODE_RANGE}, and the plugin refused to start with "${untested.refusal.slice(0, 160)}" instead of starting and reporting the release as untested`, {
            path: "capabilities.plugin.host",
            fix: "Start on any OpenCode release and report untested status when it is not in plugin.host.tested; refuse only a missing required API and name it.",
          }),
        )
      } else if (untested.failure !== undefined) {
        findings.push(
          error("T1.untested-host", `the plugin failed on untested OpenCode ${host} with "${untested.failure.slice(0, 160)}"`, {
            path: "capabilities.plugin.host",
            fix: "Start on any OpenCode release and report untested status; refuse only a missing required API and name it.",
          }),
        )
      } else if (untested.definition === undefined) {
        findings.push(error("T1.untested-host", `the plugin started on untested OpenCode ${host} and exported no Plugin.define({ id, setup }) value`, { path: "package.json" }))
      }
      const unsupportedFailure = findings.find((finding) => finding.level === "error")
      evidence?.record({
        check: "T1.unsupported-host",
        path: "capabilities.plugin.host",
        probe: "start-untested",
        status: unsupportedFailure === undefined ? "measured" : "failed",
        ...(unsupportedFailure === undefined ? {} : { cause: "failed-check" as const, reason: unsupportedFailure.message }),
        host,
      })
      return { run: untested, findings, checks: ["T1.unsupported-host"] }
    } finally {
      await untested.close()
    }
  }

  const run = await createHost({
    directory,
    ...(entry === undefined ? {} : { entry }),
    version: host,
    pluginId: manifest.plugin.name,
    manifest,
    ...(fixture === undefined ? {} : { fixture }),
    options: pluginOptions,
  })
  const telemetry = telemetryStart(manifest, run.dataHome)
  try {
    if (run.refusal !== undefined) {
      const refused = error("T1.load", `the plugin refused OpenCode ${host}, which its manifest says it supports: ${run.refusal.slice(0, 160)}`, { path: "capabilities.plugin.host" })
      evidence?.record({ check: "T1.load", path: "capabilities.plugin.host", probe: "load", status: "failed", cause: "plugin-not-loaded", reason: refused.message, host })
      return { run, findings: [refused] }
    }
    if (run.failure !== undefined) {
      const dependency = run.failure.includes("@opencode/sdk") ? "@opencode/sdk" : run.failure.includes("@opencode/plugin") ? "@opencode/plugin" : undefined
      const failed = dependency === undefined
        ? error("T1.load", `${manifest.plugin.name} does not load on OpenCode ${host}: ${run.failure}`, { path: run.entry ?? "package.json", fix: "Build the plugin and fix the error setup reports." })
        : error("T1.host", `the conformance host cannot load ${dependency}`, { path: "package.json", fix: `Add ${dependency} 2.6.7 as a devDependency and run T1 again.` })
      evidence?.record({ check: failed.id, path: failed.path ?? "package.json", probe: "load", status: "failed", cause: "plugin-not-loaded", reason: failed.message, host })
      return { run, findings: [failed] }
    }
    if (run.definition === undefined) {
      const failed = error("T1.load", `${manifest.plugin.name} loads on OpenCode ${host} and exports no Plugin.define({ id, setup }) value`, { path: "package.json" })
      evidence?.record({ check: "T1.load", path: "package.json", probe: "load", status: "failed", cause: "plugin-not-loaded", reason: failed.message, host })
      return { run, findings: [failed] }
    }

    const findings: Finding[] = [...preFindings]
    if (run.definition.id !== manifest.plugin.name) findings.push(error("T1.id", `the plugin's id is ${run.definition.id}, and capabilities.plugin.name is ${manifest.plugin.name}`, { path: "package.json" }))
    if (run.namespace === undefined) findings.push(error("T1.doors", `${manifest.plugin.name} registers no tool namespace`, { path: run.entry, fix: "Call ctx.tool.namespace({ name, description }) before adding tools." }))
    else if (run.namespace.name !== manifest.plugin.name) findings.push(error("T1.doors", `the tool namespace is ${run.namespace.name}, and the plugin's name is ${manifest.plugin.name}`, { path: run.entry }))
    findings.push(...doorFindings(manifest, run))
    findings.push(...codemodeFindings(manifest, run))
    findings.push(...methodFindings(manifest, run))
    findings.push(...eventFindings(manifest, run))
    findings.push(...pinnedFindings(manifest, run))
    findings.push(...(await permissionFindings(directory, manifest, host, run, pluginOptions, aliases, fixture, entry)))
    findings.push(...(await policyFindings(directory, manifest, host, pluginOptions, aliases, fixture, entry)))
    findings.push(...(await rpcFindings(manifest, run, inputs, aliases, hasFixture, unproven, evidence)))
    findings.push(...(await deniedRouteFindings(manifest, run, inputs, aliases, evidence)))
    findings.push(...(await replayFindings(manifest, run, inputs, aliases, hasFixture, unproven, evidence)))
    findings.push(...(await grantAliasFindings(manifest, run, aliases, hasFixture, unproven, evidence)))
    const askEffects = await askEffectFindings(manifest, run, inputs, aliases, { hasFixture, unproven, ...(evidence === undefined ? {} : { evidence }) })
    findings.push(...askEffects.findings)
    let effectChecks: readonly string[] = []
    if (fixture !== undefined) {
      const syntheticMethod = syntheticAccountMethod(manifest)
      const collision =
        options.realAccounts === true &&
        manifest.accounts !== undefined &&
        aliases.length >= 2 &&
        syntheticMethod !== undefined &&
        syntheticMethod === accountMethodFor(manifest, options.accountMethod)
      const effects = await syntheticEffectFindings(manifest, run, fixture, aliases, evidence, { distinguishAccountProbes: collision })
      findings.push(...effects.findings)
      effectChecks = effects.checks
      const mcp = await mcpMutationFindings(manifest, run, fixture, aliases, evidence)
      findings.push(...mcp.findings)
      effectChecks = [...effectChecks, ...mcp.checks]
    }
    if (options.realAccounts === true) findings.push(...(await accountFindings(manifest, run, aliases, inputs, options.accountMethod, options.accountCursor, hasFixture, unproven, evidence)))
    if (Object.hasOwn(manifest.methods, "accounts_add")) findings.push(...(await dynamicAccountProbeFindings(manifest, run)))
    if (run.rpc !== undefined) findings.push(...(await telemetryFindings(manifest, run, telemetry, directory)))
    if ((options.principals ?? []).length > 0) findings.push(...(await principalCaseFindings(directory, manifest, host, pluginOptions, options.principals ?? [], fixture, entry)))
    if (!hasFixture && !missingFixtureRecorded && run.providerRefusals.length > 0) {
      const message = `${manifest.plugin.name} called a provider during T1 without a trusted synthetic provider fixture (${run.providerRefusals.slice(0, 3).join(", ")}); plugin-kit never calls the real network or imports a fixture path`
      recordUnproven(unproven, { id: "T1.synthetic-fixture", path: "capabilities", probe: "provider-refusal", cause: "no-fixture", reason: message })
      evidence?.record({ check: "T1.synthetic-fixture", path: "capabilities", probe: "provider-refusal", status: "unproven", cause: "no-fixture", reason: message, host })
      recordMissingFixtureEvidence(evidence, manifest, host, message)
      findings.push(
        warning("T1.synthetic-fixture", message, {
          path: "capabilities",
          fix: "From the plugin's own test call runConformance(dir, { fixture: syntheticProviderFixture({ ... }) }) with simulated provider state, inputs, accounts/profiles, synthetic credentials, fake asks and measured effects.",
        }),
      )
    }
    const checks = ["T1.id", "T1.doors", "T1.codemode", "T1.methods", "T1.events", "T1.pinned", "T1.permissions", "T1.policies", "T1.embedded-host"]
    if (run.rpc !== undefined) checks.push("T1.rpc-confirmation", "T1.telemetry")
    if (Object.entries(manifest.methods).some(([method, item]) => !method.startsWith("mcp:") && item.effect === "deny")) checks.push("T1.denied-routes")
    if (Object.values(manifest.methods).some((item) => item.commits !== undefined)) checks.push("T1.replay-safe")
    if (askEffects.checks.length > 0) checks.push(...askEffects.checks)
    checks.push(...effectChecks)
    if (fixture !== undefined) checks.push("T1.synthetic-fixture")
    if (grantAliasApplies(manifest, aliases)) checks.push("T1.grant-alias")
    if ((options.realAccounts === true && manifest.accounts !== undefined && aliases.length >= 2) || (fixture !== undefined && effectChecks.includes("T1.accounts"))) checks.push("T1.accounts")
    if (Object.hasOwn(manifest.methods, "accounts_add")) checks.push("T1.accounts.dynamicProfile")
    if ((options.principals ?? []).length > 0) checks.push("T1.principal-claims")
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    const stillAlive = await run.session([])
    if (stillAlive === "") {
      const dead = error("T1.worker-alive", `${manifest.plugin.name}'s conformance host worker stopped answering after the last check`, {
        path: run.entry ?? "package.json",
        fix: "Fix any delayed crash, unhandled rejection or exit triggered by the plugin after its methods answer.",
      })
      findings.push(dead)
      evidence?.record({ check: "T1.worker-alive", path: dead.path ?? "package.json", probe: "still-alive", status: "failed", cause: "failed-check", reason: dead.message, host })
    } else {
      evidence?.record({ check: "T1.worker-alive", path: run.entry ?? "package.json", probe: "still-alive", status: "measured", host })
    }
    await options.beforeClose?.(run, findings)
    return { run, findings, unproven, checks }
  } finally {
    await run.close()
  }
}

/** The real registered namespace text, or undefined when the host cannot run here. */
export async function namespaceOf(directory: string, manifest: Manifest, host = SUPPORTED_HOST): Promise<string | undefined> {
  if (nodeMajor < 24) return undefined
  try {
    const run = await createHost({ directory, version: host, pluginId: manifest.plugin.name, options: { access: "all" } })
    try {
      return run.namespace?.description
    } finally {
      await run.close()
    }
  } catch {
    return undefined
  }
}

/** T1 findings only, for `t1`. */
export async function hostFindings(directory: string, manifest: Manifest, host: string, options: HostInspectOptions = {}): Promise<Finding[]> {
  return [...(await inspectHost(directory, manifest, host, options)).findings]
}

/** Keep unexecuted effect probes visible when a provider-dependent plugin has no trusted synthetic fixture. */
function recordMissingFixtureEvidence(evidence: EvidenceSink | undefined, manifest: Manifest, host: string, reason: string): void {
  if (evidence === undefined) return
  const record = (check: string, path: string, probe: string): void => {
    evidence.record({ check, path, probe, status: "not-run", cause: "no-fixture", reason, host })
  }
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (method.startsWith("mcp:")) {
      const path = `capabilities.methods.${method}`
      const toolName = method.slice("mcp:".length)
      if (item.effect === "deny") {
        record("T1.mcp-mutations", path, `mcp:${toolName}:deny`)
        continue
      }
      if (!isMutatingMethod(item)) continue
      record("T1.mcp-mutations", path, `mcp:${toolName}:ask-refusal`)
      record("T1.mcp-mutations", path, `mcp:${toolName}:approved`)
      record("T1.mcp-mutations", path, `mcp:${toolName}:replay-denied`)
      record("T1.mcp-mutations", path, `mcp:${toolName}:uncertain`)
      continue
    }
    if (item.effect === "deny") continue
    const path = `capabilities.methods.${method}`
    if (item.commits !== undefined) {
      const planMethod = item.commits
      for (const label of ["initial", "approved", "uncertain"]) record("T1.effect-plan", `capabilities.methods.${planMethod}`, `plan:${label}`)
      record("T1.effect-refusal", path, "rpc-deny-rule")
      record("T1.effect-refusal", path, "rpc-ask-refusal")
      record("T1.effect-approved", path, "approved")
      record("T1.effect-replay", path, "replay")
      record("T1.effect-uncertain", path, "uncertain")
      record("T1.effect-uncertain", path, "uncertain-replay")
    } else if (isMutatingMethod(item)) {
      record("T1.effect-refusal", path, "rpc-deny-rule")
      record("T1.effect-refusal", path, "rpc-ask-refusal")
      record("T1.effect-approved", path, "approved")
      record("T1.effect-uncertain", path, "uncertain")
    }
  }
}

/** True for the shared Decision 0060 top-level `report_friction` tool registered outside a plugin's own namespace. */
function isSharedFrictionTool(tool: HostRun["tools"][number]): boolean {
  return tool.permission === "report_friction" && (tool.name === "report_friction" || tool.id.endsWith("_report_friction"))
}

/** Every declared non-MCP method is a tool and an RPC method, and nothing else is. */
function doorFindings(manifest: Manifest, run: HostRun): Finding[] {
  const findings: Finding[] = []
  const name = manifest.plugin.name
  const declared = Object.keys(manifest.methods).filter((method) => !method.startsWith("mcp:"))
  const permissions = new Set(run.tools.map((tool) => tool.permission))
  for (const method of declared) {
    if (!permissions.has(`${name}.${method}`)) findings.push(error("T1.doors", `${method} is declared and no agent tool has the permission ${name}.${method}`, { path: `capabilities.methods.${method}`, fix: "Register every method through contract.register, which adds the tool and its permission." }))
    if (run.rpc === undefined || !run.rpc.methods.includes(method)) findings.push(error("T1.doors", `${method} is declared and the RPC registration ${run.rpc?.id ?? "(none)"} does not carry it`, { path: `capabilities.methods.${method}`, fix: "Register every method through contract.register, whose one RPC registration carries them all." }))
  }
  for (const tool of run.tools) {
    if (isSharedFrictionTool(tool)) continue
    if (tool.permission === "") {
      findings.push(error("T1.doors", `the tool ${tool.id} carries no permission, and every tool is permitted as ${name}.<method>`, { path: run.entry }))
      continue
    }
    if (!tool.permission.startsWith(`${name}.`)) {
      findings.push(error("T1.doors", `the tool ${tool.id} is permitted as ${tool.permission}, outside the plugin's namespace ${name}.`, { path: run.entry }))
      continue
    }
    const method = tool.permission.slice(name.length + 1)
    if (!declared.includes(method)) findings.push(error("T1.doors", `the tool ${tool.id} is registered for ${method}, which capabilities.methods does not declare`, { path: run.entry }))
    if (tool.namespace !== name) findings.push(error("T1.doors", `the tool ${tool.id} is in the namespace ${tool.namespace}, not ${name}`, { path: run.entry }))
  }
  if (run.rpc !== undefined && run.rpc.id !== name) findings.push(error("T1.doors", `the RPC registration's id is ${run.rpc.id}, and the plugin's name is ${name}`, { path: run.entry }))
  for (const method of run.rpc?.methods ?? []) {
    if (!declared.includes(method)) findings.push(error("T1.doors", `the RPC registration carries ${method}, which capabilities.methods does not declare`, { path: run.entry }))
  }
  return findings
}

/** Every tool is in Code Mode; only a declared pinned method is pinned. */
function codemodeFindings(manifest: Manifest, run: HostRun): Finding[] {
  const findings: Finding[] = []
  for (const tool of run.tools) {
    if (isSharedFrictionTool(tool)) continue
    const method = tool.permission.startsWith(`${manifest.plugin.name}.`) ? tool.permission.slice(manifest.plugin.name.length + 1) : undefined
    if (tool.codemode === false) findings.push(error("T1.codemode", `${tool.permission || tool.id} is not exposed to Code Mode`, { path: method === undefined ? undefined : `capabilities.methods.${method}`, fix: "Every method is in Code Mode (§9); do not pass codemode: false." }))
    const pinned = typeof tool.codemode === "object" && tool.codemode !== null && tool.codemode.pinned === true
    if (pinned && method !== undefined && manifest.methods[method]?.pinned !== true) findings.push(error("T1.codemode", `${tool.permission} is pinned in Code Mode, and capabilities.methods does not declare pinned: true`, { path: `capabilities.methods.${method}.pinned` }))
    if (!pinned && method !== undefined && manifest.methods[method]?.pinned === true) findings.push(error("T1.codemode", `${method} declares pinned: true and its Code Mode entry is not pinned`, { path: `capabilities.methods.${method}.pinned` }))
  }
  return findings
}

/**
 * A declared register method's description and input, when it carries them, are the live tool's. A pass-through MCP
 * row describes the vendor's tool, which this host does not load, so its values are the plugin's claim and not checked.
 */
function methodFindings(manifest: Manifest, run: HostRun): Finding[] {
  const findings: Finding[] = []
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (method.startsWith("mcp:")) continue
    if (item.description === undefined && item.input === undefined) continue
    const tool = run.tools.find((entry) => entry.permission === `${manifest.plugin.name}.${method}`)
    if (tool === undefined) continue // doors names it
    if (item.description !== undefined && item.description !== tool.description) {
      findings.push(
        error("T1.methods", `${method}'s description in capabilities.methods does not match the live tool's`, {
          path: `capabilities.methods.${method}.description`,
          fix: `Generate capabilities.methods.${method}.description from the handler's tool description.`,
        }),
      )
    }
    if (item.input !== undefined && !sameJson(item.input, tool.input)) {
      findings.push(
        error("T1.methods", `${method}'s input schema in capabilities.methods does not match the live tool's`, {
          path: `capabilities.methods.${method}.input`,
          fix: `Generate capabilities.methods.${method}.input from the live tool's input schema, including account and a commit's planId.`,
        }),
      )
    }
  }
  return findings
}

/** Two JSON values are the same when their canonical JSON is, so key order does not matter. */
function sameJson(left: unknown, right: unknown): boolean {
  try {
    return canonicalJson(left) === canonicalJson(right)
  } catch {
    return false
  }
}

/** The RPC events block declares exactly the manifest's bus events, and no other. */
function eventFindings(manifest: Manifest, run: HostRun): Finding[] {
  const declared = Object.keys(manifest.events)
  const registered = run.rpc?.events ?? []
  const findings: Finding[] = []
  for (const event of declared) if (!registered.includes(event)) findings.push(error("T1.events", `the RPC registration does not carry the declared bus event ${event}`, { path: `capabilities.events.${event}`, fix: "Register the events block with the manifest's events through contract.register." }))
  for (const event of registered) if (!declared.includes(event)) findings.push(error("T1.events", `the RPC registration carries ${event}, which capabilities.events does not declare`, { path: "capabilities.events" }))
  return findings
}

/** The pinned tool exists, is the one pinned tool, and its signature is within the Code Mode budget. */
function pinnedFindings(manifest: Manifest, run: HostRun): Finding[] {
  const findings: Finding[] = []
  const pinned = run.tools.filter((tool) => typeof tool.codemode === "object" && tool.codemode !== null && tool.codemode.pinned === true)
  if (pinned.length > 1) findings.push(error("T1.pinned", `${pinned.length} tools are pinned, and at most one is`, { path: "capabilities.methods" }))
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (item.pinned !== true || method.startsWith("mcp:")) continue
    const tool = run.tools.find((entry) => entry.permission === `${manifest.plugin.name}.${method}`)
    if (tool === undefined) continue // doors names it
    const tokens = Math.ceil((JSON.stringify([run.namespace?.description ?? "", tool.description, tool.input]).length) / 4)
    if (tokens > 1000) findings.push(error("T1.pinned-budget", `${method}'s pinned signature is about ${tokens} tokens, over the 1,000-token budget`, { path: `capabilities.methods.${method}.pinned`, fix: "Trim the pinned tool's description or input schema, or unpin it." }))
  }
  return findings
}

/** The dotted MCP action for each alias, as `access.rulesFor` derives it. */
function mcpActions(name: string, tool: string, aliases: readonly string[]): readonly string[] {
  const declared = aliases.length === 0 ? ["default"] : aliases
  return declared.flatMap((alias) => {
    const server = serverOf(name, alias, declared)
    return server.ok ? [toolAction(server.value, tool)] : []
  })
}

/** The access matrix holds for every real agent at every level, using the one `effectFor`. */
async function permissionFindings(
  directory: string,
  manifest: Manifest,
  host: string,
  all: HostRun,
  options: Readonly<Record<string, unknown>>,
  aliases: readonly string[],
  fixture?: SyntheticProviderFixture,
  entry?: string,
): Promise<Finding[]> {
  const findings: Finding[] = []
  if (all.agents.every((agent) => agent.permissions.length === 0)) {
    return [error("T1.permissions", `${manifest.plugin.name} installs no permission rules, so an agent keeps its own defaults`, { path: "src/index.ts", fix: "Generate the access rules into every agent with ctx.agent.transform, as contract §6 requires." })]
  }
  const levels = Object.values(manifest.methods).every((item) => !isMutatingMethod(item) && item.effect === undefined) ? (["all"] as const) : (["all", "ask-changes", "read-only"] as const)
  for (const level of levels) {
    const run = level === "all" ? all : await createHost({
      directory,
      ...(entry === undefined ? {} : { entry }),
      version: host,
      pluginId: manifest.plugin.name,
      manifest,
      ...(fixture === undefined ? {} : { fixture }),
      options: { ...options, access: level },
    })
    try {
      if (run.failure !== undefined) {
        findings.push(
          error("T1.permissions", `${manifest.plugin.name} failed to start with access ${level}: ${run.failure}`, {
            path: "capabilities.plugin",
            fix: "Ensure plugin setup succeeds at every declared access level (`all`, `ask-changes`, `read-only`).",
          }),
        )
        continue
      }
      for (const agent of run.agents) {
        // An agent whose last catch-all rule is deny is narrowed by its own configuration, which a plugin must not
        // widen; the access rules cannot decide it. The primary agents are the ones the transform guards.
        if (evaluate(agent.permissions, "*", "*") === "deny") continue
        for (const [method, item] of Object.entries(manifest.methods)) {
          const expected = effectForMethod(manifest, method, level as AccessLevel)
          const actions = method.startsWith("mcp:") ? mcpActions(manifest.plugin.name, method.slice("mcp:".length), aliases) : [`${manifest.plugin.name}.${method}`]
          for (const action of actions) {
            const actual = evaluate(agent.permissions, action, "*")
            if (actual === expected) continue
            findings.push(error("T1.permissions", `access ${level} gives ${agent.id} ${actual} for ${action}, and the contract gives ${expected}`, { path: `capabilities.methods.${method}`, fix: "Generate the access rules from the access setting and each method's class and effect." }))
          }
        }
      }
    } finally {
      if (level !== "all") await run.close()
    }
  }
  return findings
}

/**
 * Operator OpenCode `policies` conformance (`#186`): a host `policies` `deny` (`{ action: "tool.use", resource: "*", effect: "deny" }`)
 * must block every wired door (agent tool, Code Mode, RPC and MCP assert), even when session rules say `allow`.
 */
async function policyFindings(
  directory: string,
  manifest: Manifest,
  host: string,
  options: Readonly<Record<string, unknown>>,
  aliases: readonly string[],
  fixture?: SyntheticProviderFixture,
  entry?: string,
): Promise<Finding[]> {
  const run = await createHost({
    directory,
    ...(entry === undefined ? {} : { entry }),
    version: host,
    pluginId: manifest.plugin.name,
    manifest,
    ...(fixture === undefined ? {} : { fixture }),
    options,
    policies: [{ action: "tool.use", resource: "*", effect: "deny" }],
  })
  try {
    if (run.failure !== undefined || run.refusal !== undefined) {
      return [
        error(
          "T1.policies",
          `plugin failed to start under OpenCode policies deny (${run.failure ?? run.refusal})`,
          {
            path: "capabilities.plugin",
            fix: "Ensure plugin setup succeeds when operator OpenCode policies deny tool execution.",
          },
        ),
      ]
    }
    const findings: Finding[] = []
    const sessionID = await run.session([{ action: "*", resource: "*", effect: "allow" }])
    const name = manifest.plugin.name
    const method = manifest.methods["status"] !== undefined ? "status" : Object.keys(manifest.methods).find((candidate) => !candidate.startsWith("mcp:"))
    if (method !== undefined) {
      const action = `${name}.${method}`
      const input = manifest.methods[method]?.accounts === "optional" && aliases[0] !== undefined ? { account: aliases[0] } : {}
      const tool = await run.invokeTool(action, input, { sessionID, codemode: false })
      if (tool.ok || tool.code !== "PERMISSION_DENIED") {
        findings.push(
          error("T1.policies", `OpenCode policies deny did not block agent tool ${action} (${tool.ok ? "succeeded" : tool.code})`, {
            path: `capabilities.methods.${method}`,
            fix: "Gate every tool execution through ctx.permission.assert so OpenCode policies deny takes effect.",
          }),
        )
      }
      const codemode = await run.invokeTool(action, input, { sessionID, codemode: true })
      if (codemode.ok || codemode.code !== "PERMISSION_DENIED") {
        findings.push(
          error("T1.policies", `OpenCode policies deny did not block Code Mode ${action} (${codemode.ok ? "succeeded" : codemode.code})`, {
            path: `capabilities.methods.${method}`,
            fix: "Gate every Code Mode execution through ctx.permission.assert so OpenCode policies deny takes effect.",
          }),
        )
      }
      if (run.rpc !== undefined) {
        const rpc = await run.call(method, input, { sessionID })
        if (rpc.ok || rpc.code !== "PERMISSION_DENIED") {
          findings.push(
            error("T1.policies", `OpenCode policies deny did not block RPC ${action} (${rpc.ok ? "succeeded" : rpc.code})`, {
              path: `capabilities.methods.${method}`,
              fix: "Gate every RPC call through ctx.permission.assert so OpenCode policies deny takes effect.",
            }),
          )
        }
      }
    }
    const mcpMethod = Object.entries(manifest.methods).find(([key]) => key.startsWith("mcp:"))
    if (mcpMethod !== undefined) {
      const bare = mcpMethod[0].slice("mcp:".length)
      const toolName = bare === "*" ? "probe" : bare
      const actions = mcpActions(name, toolName, aliases)
      if (actions[0] !== undefined) {
        const mcpAssert = await run.assert({ sessionID, action: actions[0], resources: ["*"] })
        if (mcpAssert.ok || mcpAssert.code !== "PERMISSION_DENIED") {
          findings.push(
            error("T1.policies", `OpenCode policies deny did not block MCP action ${actions[0]} (${mcpAssert.ok ? "allowed" : mcpAssert.code})`, {
              path: `capabilities.methods.${mcpMethod[0]}`,
              fix: "Assert MCP actions through ctx.permission.assert so OpenCode policies deny takes effect.",
            }),
          )
        }
      }
    }
    return findings
  } finally {
    await run.close()
  }
}

/** A plan answer's minted, non-empty planId, or undefined when the plan did not prove one. */
function planIdOf(answer: { readonly ok: true; readonly output: unknown } | { readonly ok: false; readonly code: string; readonly message?: string }): string | undefined {
  if (!answer.ok || answer.output === null || typeof answer.output !== "object") return undefined
  const planId = (answer.output as { readonly planId?: unknown }).planId
  return typeof planId === "string" && planId !== "" && planId.trim() === planId ? planId : undefined
}

/** The failure line for a plan or positive call that did not succeed. */
function callFailure(answer: { readonly ok: true; readonly output: unknown } | { readonly ok: false; readonly code: string; readonly message?: string }): string {
  return answer.ok ? "answered without a valid planId" : `${answer.code}${answer.message === undefined || answer.message === "" ? "" : `: ${answer.message.slice(0, 160)}`}`
}

/**
 * Replay-safe commit idempotency (`#186`): a valid plan commits successfully under an allow rule, and replaying the
 * completed commit with the same `planId` returns the first result without re-executing or failing with `PLAN_USED`.
 * Every commit must prove this positive path; a missing plan id or a failed first commit is an error, not a skip.
 */
export async function replayFindings(
  manifest: Manifest,
  run: HostRun,
  inputs: Readonly<Record<string, unknown>>,
  aliases: readonly string[],
  hasFixture: boolean,
  unproven: UnprovenCheck[],
  evidence?: EvidenceSink,
): Promise<Finding[]> {
  const findings: Finding[] = []
  const account = aliases[0]
  const name = manifest.plugin.name
  const sessionID = await run.session([{ action: "*", resource: "*", effect: "allow" }])
  const recordStep = (beforeFindings: number, probe: string, method: string, before: ReturnType<typeof runtimeSnapshot>, status?: "measured" | "unproven" | "failed", cause?: ReturnType<typeof causeFromReason>, reason?: string, failureCode?: string): void => {
    if (evidence === undefined) return
    const added = findings.slice(beforeFindings)
    const errorFinding = added.find((finding) => finding.level === "error")
    const warningFinding = added.find((finding) => finding.level === "warning")
    const finalStatus = status ?? (errorFinding === undefined ? (warningFinding === undefined ? "measured" : "unproven") : "failed")
    const finalReason = reason ?? errorFinding?.message ?? warningFinding?.message
    evidence.record({
      check: "T1.replay-safe",
      path: `capabilities.methods.${method}`,
      probe,
      status: finalStatus,
      ...(finalStatus === "measured" ? {} : { cause: cause ?? (finalStatus === "unproven" ? "unproven-code" as const : "failed-check" as const) }),
      ...(finalReason === undefined ? {} : { reason: finalReason }),
      ...(failureCode === undefined ? {} : { failureCode }),
      host: run.version,
      effectMethod: method,
      observed: evidenceDelta(before, runtimeSnapshot(run)),
    })
  }
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (item.commits === undefined || method.startsWith("mcp:") || item.effect === "deny") continue
    const planMethod = item.commits
    const planInput = {
      ...(inputs[planMethod] ?? {}),
      ...(account !== undefined && manifest.methods[planMethod]?.accounts !== "none" && (inputs[planMethod] as Record<string, unknown> | undefined)?.["account"] === undefined ? { account } : {}),
    }
    const beforePlanFindings = findings.length
    const beforePlan = runtimeSnapshot(run)
    const planned = await run.invokeTool(`${name}.${planMethod}`, planInput, { sessionID, codemode: true, askProbe: "approval" })
    const planId = planIdOf(planned)
    if (planId === undefined) {
      const message = `${method} commits ${planMethod}, whose tool-door plan ${callFailure(planned)}, so the commit's positive operation is unproven`
      const planCause = !hasFixture && isUnprovenPlanFailure(planned) ? (unconfiguredPlan(planned) ? "unconfigured-options" as const : "unproven-code" as const) : "failed-check" as const
      if (!hasFixture && isUnprovenPlanFailure(planned)) {
        recordUnproven(unproven, { id: "T1.replay-safe", path: `capabilities.methods.${method}`, probe: "plan", cause: unconfiguredPlan(planned) ? "unconfigured-options" : "unproven-code", reason: message })
        findings.push(
          warning("T1.replay-safe", message, {
            path: `capabilities.methods.${method}`,
            fix: "Pass a trusted syntheticProviderFixture with valid synthetic inputs for the planning method.",
          }),
        )
      } else {
        findings.push(
          error("T1.replay-safe", message, {
            path: `capabilities.methods.${method}`,
            fix: "Give fixtures/conformance.json rpc.inputs (or the trusted syntheticProviderFixture inputs) valid synthetic input for the planning method, and make it answer a planId.",
          }),
        )
      }
      recordStep(beforePlanFindings, "plan", method, beforePlan, findings.at(-1)?.level === "warning" ? "unproven" : "failed", planCause, message, planned.ok ? undefined : planned.code)
      for (const probe of ["commit", "replay"]) {
        evidence?.record({ check: "T1.replay-safe", path: `capabilities.methods.${method}`, probe, status: "not-run", cause: planCause, reason: message, host: run.version, effectMethod: method })
      }
      continue
    }
    recordStep(beforePlanFindings, "plan", method, beforePlan)
    const beforeFirstFindings = findings.length
    const beforeFirst = runtimeSnapshot(run)
    const first = await run.invokeTool(`${name}.${method}`, { planId }, { sessionID, codemode: true, askProbe: "approval" })
    const afterFirst = runtimeSnapshot(run)
    const firstEffects = afterFirst.effects - beforeFirst.effects
    if (!first.ok) {
      const message = `${method} could not commit a valid plan under an allow rule (${callFailure(first)}), so its positive operation is unproven`
      const commitCause = !hasFixture && isUnprovenCode(first) ? "unproven-code" as const : "failed-check" as const
      if (!hasFixture && isUnprovenCode(first)) {
        recordUnproven(unproven, { id: "T1.replay-safe", path: `capabilities.methods.${method}`, probe: "commit", cause: "unproven-code", reason: message })
        findings.push(
          warning("T1.replay-safe", message, {
            path: `capabilities.methods.${method}`,
            fix: "Pass a trusted syntheticProviderFixture with valid synthetic inputs so the commit succeeds under an allowed session.",
          }),
        )
      } else {
        findings.push(
          error("T1.replay-safe", message, {
            path: `capabilities.methods.${method}`,
            fix: "Give fixtures/conformance.json (or the trusted syntheticProviderFixture) valid synthetic inputs and make the commit succeed under an allowed session.",
          }),
        )
      }
      recordStep(beforeFirstFindings, "commit", method, beforeFirst, findings.at(-1)?.level === "warning" ? "unproven" : "failed", commitCause, message, first.ok ? undefined : first.code)
      evidence?.record({ check: "T1.replay-safe", path: `capabilities.methods.${method}`, probe: "replay", status: "not-run", cause: commitCause, reason: message, host: run.version, effectMethod: method })
      continue
    }
    recordStep(beforeFirstFindings, "commit", method, beforeFirst)
    const beforeSecondFindings = findings.length
    const beforeSecond = afterFirst
    const second = await run.invokeTool(`${name}.${method}`, { planId }, { sessionID, codemode: true, askProbe: "approval" })
    const afterSecond = runtimeSnapshot(run)
    const secondEffects = afterSecond.effects - beforeSecond.effects
    const secondRequests = afterSecond.requests - beforeSecond.requests
    const secondMcpCalls = afterSecond.mcpCalls - beforeSecond.mcpCalls
    const replayReexecuted = run.synthetic !== undefined && (secondEffects !== 0 || secondRequests !== 0 || secondMcpCalls !== 0 || afterSecond.state !== beforeSecond.state)
    if (!second.ok || !sameJson(first.output, second.output)) {
      findings.push(
        error(
          "T1.replay-safe",
          `${method} replayed with the same planId ${second.ok ? "returned a different answer" : `failed with ${second.code}`}`,
          {
            path: `capabilities.methods.${method}`,
            fix: "Register commit methods through contract.register so repeated planId commits return the first result idempotently.",
          },
        ),
      )
    }
    if (replayReexecuted) {
      findings.push(
        error(
          "T1.replay-safe",
          `${method} replayed the same planId and recorded ${secondEffects} new provider effect(s), ${secondRequests} request(s) and ${secondMcpCalls} MCP call(s) after the first invocation recorded ${firstEffects} effect(s)`,
          {
            path: `capabilities.methods.${method}`,
            fix: "Return the first result before the handler and provider run on replay; a repeated planId must record no second effect, request or state change.",
          },
        ),
      )
    }
    recordStep(beforeSecondFindings, "replay", method, beforeSecond, undefined, undefined, undefined, second.ok ? undefined : second.code)
  }
  return findings
}

/** True when a refused plan is the unconfigured-option case rather than an unproven provider input. */
function unconfiguredPlan(answer: { readonly ok: true } | { readonly ok: false; readonly code: string; readonly message?: string }): boolean {
  return !answer.ok && answer.code === "PERMISSION_DENIED" && UNPROVEN_PLAN_OPTIONS_PATTERN.test(answer.message ?? "")
}

/**
 * RPC permission enforcement: a mutating or commit RPC method obeys user permission rules (`ask` rejected and `deny`
 * both refuse with `PERMISSION_DENIED`), and `effect: deny` refuses even under an allow-all session. A commit is
 * planned first with a valid synthetic input and a non-empty planId; a preview without one is a hard finding. A direct
 * non-read method must also succeed through the tool door with that same input, so the refusal is proven against a
 * valid operation rather than an invalid input or missing account. Without a fixture, UNAVAILABLE, INPUT_INVALID,
 * rpc.invalid_input and NEEDS_SIGN_IN probes (plus unconfigured-option plan_* PERMISSION_DENIED refusals matching
 * `has access read` or `no write roots are configured`) are warnings recorded in `unproven`; with a fixture, every
 * unresolved path is a hard error.
 */
export async function rpcFindings(
  manifest: Manifest,
  run: HostRun,
  inputs: Readonly<Record<string, unknown>>,
  aliases: readonly string[],
  hasFixture: boolean,
  unproven: UnprovenCheck[],
  evidence?: EvidenceSink,
): Promise<Finding[]> {
  const name = manifest.plugin.name
  // Confirmation follows what can change, independent of class: a commit is always confirmed even when class read;
  // effect: ask reads are proved separately by T1.ask-effects; effect: deny is explicitly checked on both doors.
  const nonRead = Object.entries(manifest.methods).filter(([method, item]) => !method.startsWith("mcp:") && (isMutatingMethod(item) || item.effect === "deny"))
  if (nonRead.length === 0) return []
  if (run.rpc === undefined) {
    return nonRead.map(([method, item]) => {
      const message = `${method} is class ${item.class}${item.commits === undefined ? "" : " and a commit"} and the plugin registers no RPC door, so confirmation refusal is unproven`
      evidence?.record({ check: "T1.rpc-confirmation", path: `capabilities.methods.${method}`, probe: "rpc-door", status: "failed", cause: "failed-check", reason: message, host: run.version, effectMethod: method })
      return error("T1.rpc-confirmation", message, {
        path: `capabilities.methods.${method}`,
        fix: "Register every method through contract.register so the RPC door exists and enforces confirmation.",
      })
    })
  }
  const findings: Finding[] = []
  const rules: PermissionRule[] = [{ action: "*", resource: "*", effect: "allow" }]
  const account = aliases[0]
  const recordStep = (beforeFindings: number, probe: string, method: string, before: ReturnType<typeof runtimeSnapshot>, cause?: ReturnType<typeof causeFromReason>, reason?: string, failureCode?: string): void => {
    if (evidence === undefined) return
    const added = findings.slice(beforeFindings)
    const errorFinding = added.find((finding) => finding.level === "error")
    const warningFinding = added.find((finding) => finding.level === "warning")
    const status = errorFinding === undefined ? (warningFinding === undefined ? "measured" : "unproven") : "failed"
    const finalReason = reason ?? errorFinding?.message ?? warningFinding?.message
    evidence.record({
      check: "T1.rpc-confirmation",
      path: `capabilities.methods.${method}`,
      probe,
      status,
      ...(status === "measured" ? {} : { cause: cause ?? (status === "unproven" ? "unproven-code" as const : "failed-check" as const) }),
      ...(finalReason === undefined ? {} : { reason: finalReason }),
      ...(failureCode === undefined ? {} : { failureCode }),
      host: run.version,
      effectMethod: method,
      observed: evidenceDelta(before, runtimeSnapshot(run)),
    })
  }
  const recordSuppressedRpc = (method: string, effect: string | undefined, cause: ReturnType<typeof causeFromReason>, reason: string): void => {
    if (evidence === undefined) return
    const probes = effect === "deny" ? ["rpc-deny"] : ["rpc-ask-refusal", "rpc-deny-rule"]
    for (const probe of probes) {
      evidence.record({ check: "T1.rpc-confirmation", path: `capabilities.methods.${method}`, probe, status: "not-run", cause, reason, host: run.version, effectMethod: method })
    }
  }
  for (const [method, item] of nonRead) {
    const kind = item.commits !== undefined ? "a commit" : `class ${item.class}`
    let input = { ...((inputs[method] ?? {}) as Record<string, unknown>) }
    if (item.commits !== undefined) {
      // A commit takes only the planId its planning method answered; plan first, as a person would.
      const planMethod = item.commits
      const planItem = manifest.methods[planMethod]
      const planInput = {
        ...((inputs[planMethod] ?? {}) as Record<string, unknown>),
        ...(account !== undefined && planItem?.accounts !== "none" && (inputs[planMethod] as Record<string, unknown> | undefined)?.["account"] === undefined ? { account } : {}),
      }
      const beforePlanFindings = findings.length
      const beforePlan = runtimeSnapshot(run)
      const planned = await run.call(planMethod, planInput, { rules, askProbe: "approval" })
      const planId = planIdOf(planned)
      if (planId === undefined) {
        const message = `${method} commits ${planMethod}, whose RPC plan ${callFailure(planned)}; without a valid planId the confirmation refusal is unproven`
        const planCause = !hasFixture && isUnprovenPlanFailure(planned) ? (unconfiguredPlan(planned) ? "unconfigured-options" as const : "unproven-code" as const) : "failed-check" as const
        if (!hasFixture && isUnprovenPlanFailure(planned)) {
          recordUnproven(unproven, { id: "T1.rpc-confirmation", path: `capabilities.methods.${method}`, probe: "plan", cause: unconfiguredPlan(planned) ? "unconfigured-options" : "unproven-code", reason: message })
          findings.push(
            warning("T1.rpc-confirmation", message, {
              path: `capabilities.methods.${method}`,
              fix: "Pass a trusted syntheticProviderFixture with valid synthetic input for the planning method.",
            }),
          )
        } else {
          findings.push(
            error("T1.rpc-confirmation", message, {
              path: `capabilities.methods.${method}`,
              fix: "Supply valid synthetic input for the planning method in fixtures/conformance.json rpc.inputs (or the trusted syntheticProviderFixture), and make the plan answer a non-empty planId.",
            }),
          )
        }
        recordStep(beforePlanFindings, "plan", method, beforePlan, planCause, message, planned.ok ? undefined : planned.code)
        recordSuppressedRpc(method, item.effect, planCause, message)
        continue
      }
      const plannedMethod = planned.ok && planned.output !== null && typeof planned.output === "object" ? (planned.output as { readonly method?: unknown }).method : undefined
      if (plannedMethod !== method) {
        const message = `${method} commits ${planMethod}, whose RPC plan names ${JSON.stringify(plannedMethod)} instead of ${method}`
        findings.push(
          error("T1.rpc-confirmation", message, {
            path: `capabilities.methods.${method}`,
            fix: `Make ${planMethod} answer method: "${method}".`,
          }),
        )
        recordStep(beforePlanFindings, "plan", method, beforePlan, "failed-check", message, planned.ok ? undefined : planned.code)
        recordSuppressedRpc(method, item.effect, "failed-check", message)
        continue
      }
      recordStep(beforePlanFindings, "plan", method, beforePlan)
      input = { planId }
    } else {
      if (account !== undefined && item.accounts === "optional" && input["account"] === undefined) input = { ...input, account }
      if (item.effect !== "deny") {
        // Positive operation through the tool door with the same synthetic input proves the refusal is not an input error.
        const beforePositiveFindings = findings.length
        const beforePositive = runtimeSnapshot(run)
        const positive = await run.invokeTool(`${name}.${method}`, input, { rules, codemode: true, askProbe: "approval" })
        if (!positive.ok) {
          const message = `${method} is ${kind}, and its positive tool call with the synthetic input failed (${callFailure(positive)}), so the confirmation refusal is unproven`
          if (!hasFixture && isUnprovenCode(positive)) {
            recordUnproven(unproven, { id: "T1.rpc-confirmation", path: `capabilities.methods.${method}`, probe: "positive", cause: "unproven-code", reason: message })
            findings.push(
              warning("T1.rpc-confirmation", message, {
                path: `capabilities.methods.${method}`,
                fix: "Pass a trusted syntheticProviderFixture with valid synthetic input and accounts for every mutating method.",
              }),
            )
          } else {
            findings.push(
              error("T1.rpc-confirmation", message, {
                path: `capabilities.methods.${method}`,
                fix: "Give fixtures/conformance.json rpc.inputs (or the trusted syntheticProviderFixture inputs) valid synthetic input and accounts for every mutating method.",
              }),
            )
          }
          const positiveCause = !hasFixture && isUnprovenCode(positive) ? "unproven-code" as const : "failed-check" as const
          recordStep(beforePositiveFindings, "positive", method, beforePositive, positiveCause, message, positive.ok ? undefined : positive.code)
          recordSuppressedRpc(method, item.effect, positiveCause, message)
          continue
        }
        recordStep(beforePositiveFindings, "positive", method, beforePositive)
      }
    }
    const action = `${name}.${method}`
    if (item.effect === "deny") {
      const beforeDeny = findings.length
      const beforeDenyCounts = runtimeSnapshot(run)
      const answer = await run.call(method, input, { rules, askProbe: "refusal" })
      if (answer.ok || answer.code !== "PERMISSION_DENIED") {
        findings.push(error("T1.rpc-confirmation", `${method} is effect: deny and its RPC call ran with an allow rule${answer.ok ? "" : ` (${answer.code})`}`, { path: `capabilities.methods.${method}`, fix: "Refuse effect: deny over RPC before any permission gate or handler run." }))
      }
      recordStep(beforeDeny, "rpc-deny", method, beforeDenyCounts, undefined, undefined, answer.ok ? undefined : answer.code)
      continue
    }
    const beforeAsk = findings.length
    const beforeAskCounts = runtimeSnapshot(run)
    const askRefused = await run.call(method, input, { rules: [{ action, resource: "*", effect: "ask" }], askProbe: "refusal" })
    if (askRefused.ok || askRefused.code !== "PERMISSION_DENIED") {
      findings.push(error("T1.rpc-confirmation", `${method} is ${kind} and its RPC call ran when a permission ask rule was rejected${askRefused.ok ? "" : ` (${askRefused.code})`}`, { path: `capabilities.methods.${method}`, fix: "Gate every RPC method through ctx.permission.assert so a rejected ask refuses with PERMISSION_DENIED." }))
    }
    recordStep(beforeAsk, "rpc-ask-refusal", method, beforeAskCounts, undefined, undefined, askRefused.ok ? undefined : askRefused.code)
    const beforeDenyRule = findings.length
    const beforeDenyRuleCounts = runtimeSnapshot(run)
    const denyRefused = await run.call(method, input, { rules: [{ action, resource: "*", effect: "deny" }] })
    if (denyRefused.ok || denyRefused.code !== "PERMISSION_DENIED") {
      findings.push(error("T1.rpc-confirmation", `${method} is ${kind} and its RPC call ran under a permission deny rule${denyRefused.ok ? "" : ` (${denyRefused.code})`}`, { path: `capabilities.methods.${method}`, fix: "Gate every RPC method through ctx.permission.assert so a deny rule refuses with PERMISSION_DENIED." }))
    }
    recordStep(beforeDenyRule, "rpc-deny-rule", method, beforeDenyRuleCounts, undefined, undefined, denyRefused.ok ? undefined : denyRefused.code)
  }
  return findings
}

/** A denied method must answer PERMISSION_DENIED on both RPC and the agent/Code Mode door, even with an allow-all session. */
export async function deniedFindings(manifest: Manifest, run: HostRun, inputs: Readonly<Record<string, unknown>>, aliases: readonly string[], evidence?: EvidenceSink): Promise<Finding[]> {
  const findings: Finding[] = []
  const rules: PermissionRule[] = [{ action: "*", resource: "*", effect: "allow" }]
  const account = aliases[0]
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (item.effect !== "deny" || method.startsWith("mcp")) continue
    const rawInput = { ...(inputs[method] ?? {}) } as Record<string, unknown>
    const input = item.commits !== undefined ? { ...rawInput, planId: "denied-plan" } : item.accounts === "optional" && account !== undefined && rawInput["account"] === undefined ? { ...rawInput, account } : rawInput
    if (run.rpc !== undefined) {
      const beforeRpcFindings = findings.length
      const beforeRpc = runtimeSnapshot(run)
      const answer = await run.call(method, input, { rules })
      if (answer.ok || answer.code !== "PERMISSION_DENIED") {
        findings.push(error("T1.denied-routes", `${method} is effect: deny and its RPC call with an allow-all session answered ${answer.ok ? "success" : answer.code}, not PERMISSION_DENIED`, { path: `capabilities.methods.${method}`, fix: "Check the method's effect deny on every door before any permission gate or handler run." }))
      }
      const failed = findings.slice(beforeRpcFindings).find((finding) => finding.level === "error")
      evidence?.record({
        check: "T1.denied-routes",
        path: `capabilities.methods.${method}`,
        probe: "rpc",
        status: failed === undefined ? "measured" : "failed",
        ...(failed === undefined ? {} : { cause: "failed-check" as const, reason: failed.message }),
        ...(answer.ok ? {} : { failureCode: answer.code }),
        host: run.version,
        effectMethod: method,
        observed: evidenceDelta(beforeRpc, runtimeSnapshot(run)),
      })
    }
    const beforeToolFindings = findings.length
    const beforeTool = runtimeSnapshot(run)
    const called = await run.invokeTool(`${manifest.plugin.name}.${method}`, input, { rules, codemode: true })
    if (called.ok || called.code !== "PERMISSION_DENIED") {
      findings.push(error("T1.denied-routes", `${method} is effect: deny and its tool call with an allow-all session answered ${called.ok ? "success" : called.code}, not PERMISSION_DENIED`, { path: `capabilities.methods.${method}`, fix: "Check the method's effect deny on every door before any permission gate or handler run." }))
    }
    const failedTool = findings.slice(beforeToolFindings).find((finding) => finding.level === "error")
    evidence?.record({
      check: "T1.denied-routes",
      path: `capabilities.methods.${method}`,
      probe: "tool",
      status: failedTool === undefined ? "measured" : "failed",
      ...(failedTool === undefined ? {} : { cause: "failed-check" as const, reason: failedTool.message }),
      ...(called.ok ? {} : { failureCode: called.code }),
      host: run.version,
      effectMethod: method,
      observed: evidenceDelta(beforeTool, runtimeSnapshot(run)),
    })
  }
  return findings
}

/**
 * The grant fence is per alias: a grant for one alias's source allows that alias's MCP tool and denies every other
 * alias's, on the real session and the real `ctx.permission.assert`. The mcp example proves it in the self-test.
 *
 * Only `PERMISSION_DENIED` proves the deny: an ask, an `allow`, a `TIMEOUT` or any other code is a finding, because none
 * of them says the other alias's tool is fenced off. Each assert is bounded, so a plugin whose compiled rule asks
 * becomes a finding instead of hanging the kit.
 */
function stripMcpPrefix(name: string): string {
  return name.startsWith("mcp:") ? name.slice(4) : name
}

function grantAliasCandidates(manifest: Manifest): Array<{ readonly source: Manifest["sources"][number]; readonly operation: string; readonly asks: boolean }> {
  const candidates: Array<{ readonly source: Manifest["sources"][number]; readonly operation: string; readonly asks: boolean }> = []
  for (const source of manifest.sources) {
    for (const operation of source.operations ?? []) {
      if (operation.includes(".")) continue
      const stripped = stripMcpPrefix(String(operation))
      const row = manifest.methods[`mcp:${stripped}`] ?? manifest.methods["mcp:*"]
      if (row?.effect === "deny") continue
      const asks = row?.effect === "ask" || (row !== undefined && isMcpSpending(manifest, `mcp:${stripped}`, row))
      candidates.push({ source, operation, asks })
    }
  }
  // Prefer a non-ask operation so the fence is proven without depending on a forced question.
  return [...candidates.filter((candidate) => !candidate.asks), ...candidates.filter((candidate) => candidate.asks)]
}

function grantAliasApplies(manifest: Manifest, aliases: readonly string[]): boolean {
  return aliases.length >= 2 && Object.keys(manifest.methods).some((method) => method.startsWith("mcp:")) && grantAliasCandidates(manifest).length > 0
}

/** The most time one assert may take: a rule the host turns into an ask never answers on its own. Exported so a test can measure the bound. */
export const GRANT_ASSERT_TIMEOUT_MS = 1_500

/** One assert, answered by the host or by the clock; a never-answering ask is a `TIMEOUT`, never a hang. */
async function assertWithin(run: HostRun, input: { readonly sessionID: string; readonly action: string; readonly resources: readonly string[] }, timeoutMs: number): Promise<AssertResult> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<AssertResult>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, code: "TIMEOUT", message: `the host did not answer the assert for ${input.action} within ${timeoutMs} ms` }), timeoutMs)
  })
  const asked = Promise.resolve(run.assert(input)).catch(() => ({ ok: false as const, code: "UNAVAILABLE", message: "the host's assert threw instead of answering; a host failure is reported as UNAVAILABLE" }))
  try {
    return await Promise.race([asked, late])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * The fence, proven on a real run: the granted alias's tool is allowed and every other alias's is `PERMISSION_DENIED`.
 * Exported so the stub-host tests can prove the deny side without a real host.
 */
export async function grantAliasFindings(
  manifest: Manifest,
  run: HostRun,
  aliases: readonly string[],
  hasFixture = false,
  unproven: UnprovenCheck[] = [],
  evidence?: EvidenceSink,
  options: { readonly assertTimeoutMs?: number | undefined } = {},
): Promise<Finding[]> {
  if (!grantAliasApplies(manifest, aliases)) return []
  const timeoutMs = options.assertTimeoutMs !== undefined && Number.isFinite(options.assertTimeoutMs) && options.assertTimeoutMs > 0 ? options.assertTimeoutMs : GRANT_ASSERT_TIMEOUT_MS
  const all = grantAliasCandidates(manifest)
  const nonAsk = all.filter((candidate) => !candidate.asks)
  const candidates = nonAsk.length > 0 ? nonAsk : all
  const findings: Finding[] = []
  for (const { source, operation, asks } of candidates) {
    for (const first of aliases) {
      const others = aliases.filter((alias) => alias !== first)
      if (others.length === 0) continue
      const works = serverOf(manifest.plugin.name, first, aliases)
      if (!works.ok) continue
      const fenced = sessionRules(source, { source: source.id, account: first }, aliases)
      if (!fenced.ok) {
        const message = `a grant for ${first} could not compile to session rules: ${fenced.problems.join("; ")}`
        findings.push(error("T1.grant-alias", message, { path: `capabilities.sources.${source.id}`, fix: "Declare an operation that derives a fenced rule for each alias." }))
        evidence?.record({ check: "T1.grant-alias", path: `capabilities.sources.${source.id}`, probe: `compile:${source.id}:${operation}:${first}`, status: "failed", cause: "failed-check", reason: message, host: run.version })
        continue
      }
      const allowed = toolAction(works.value, operation)
      const sessionID = await run.session(fenced.value)
      const beforeOwnFindings = findings.length
      const beforeOwn = runtimeSnapshot(run)
      const own = await assertWithin(run, { sessionID, action: allowed, resources: ["*"] }, timeoutMs)
      if (!own.ok) {
        if (!hasFixture && asks && own.code === "PERMISSION_DENIED" && /denied this ask/i.test(own.message)) {
          const message = `a grant for ${first} could not prove its own effect: ask tool ${allowed} without an approved syntheticProviderFixture ask`
          recordUnproven(unproven, { id: "T1.grant-alias", path: `capabilities.sources.${source.id}`, probe: `own:${source.id}:${operation}:${first}`, cause: "unproven-code", reason: message })
          findings.push(
            warning("T1.grant-alias", message, {
              path: `capabilities.sources.${source.id}`,
              fix: "Pass a trusted syntheticProviderFixture approving the ask to prove the grant allows its own forced-ask tool.",
            }),
          )
        } else {
          findings.push(
            error("T1.grant-alias", `a grant for ${first} does not allow its own tool ${allowed} (${own.code}: ${own.message})`, {
              path: `capabilities.sources.${source.id}`,
              fix: "Derive the fenced rule from operationRule, so the granted alias's MCP tool is allowed.",
            }),
          )
        }
      }
      const ownAdded = findings.slice(beforeOwnFindings)
      const ownError = ownAdded.find((finding) => finding.level === "error")
      const ownWarning = ownAdded.find((finding) => finding.level === "warning")
      evidence?.record({
        check: "T1.grant-alias",
        path: `capabilities.sources.${source.id}`,
        probe: `own:${source.id}:${operation}:${first}`,
        status: ownError !== undefined ? "failed" : ownWarning !== undefined ? "unproven" : "measured",
        ...(ownError !== undefined ? { cause: "failed-check" as const, reason: ownError.message } : ownWarning !== undefined ? { cause: "unproven-code" as const, reason: ownWarning.message } : {}),
        ...(!own.ok ? { failureCode: own.code } : {}),
        host: run.version,
        observed: evidenceDelta(beforeOwn, runtimeSnapshot(run)),
      })
      for (const other of others) {
        const otherServer = serverOf(manifest.plugin.name, other, aliases)
        if (!otherServer.ok) continue
        const denied = toolAction(otherServer.value, operation)
        const beforeCrossFindings = findings.length
        const beforeCross = runtimeSnapshot(run)
        const crossed = await assertWithin(run, { sessionID, action: denied, resources: ["*"] }, timeoutMs)
        if (crossed.ok) {
          findings.push(
            error("T1.grant-alias", `a grant for ${first} allows ${other}'s tool ${denied}, so one alias can reach another alias's tools`, {
              path: `capabilities.sources.${source.id}`,
              fix: "Compile the grant to the granted alias's server only, never to a wildcard that matches another alias.",
            }),
          )
        } else if (crossed.code !== "PERMISSION_DENIED") {
          findings.push(
            error("T1.grant-alias", `a grant for ${first} does not deny ${other}'s tool ${denied} with PERMISSION_DENIED: the host answered ${crossed.code} (${crossed.message})`, {
              path: `capabilities.sources.${source.id}`,
              fix: "Compile the grant to a deny for every other alias's server, so the other alias's tool is refused, not asked.",
            }),
          )
        }
        const crossError = findings.slice(beforeCrossFindings).find((finding) => finding.level === "error")
        evidence?.record({
          check: "T1.grant-alias",
          path: `capabilities.sources.${source.id}`,
          probe: `cross:${source.id}:${operation}:${first}:${other}`,
          status: crossError === undefined ? "measured" : "failed",
          ...(crossError === undefined ? {} : { cause: "failed-check" as const, reason: crossError.message }),
          ...(!crossed.ok ? { failureCode: crossed.code } : {}),
          host: run.version,
          observed: evidenceDelta(beforeCross, runtimeSnapshot(run)),
        })
      }
    }
  }
  return findings
}

/** The method the real host account envelope probe selects, when one exists. */
function accountMethodFor(manifest: Manifest, preferred?: string): string | undefined {
  return preferred !== undefined && manifest.methods[preferred]?.accounts === "optional"
    ? preferred
    : Object.keys(manifest.methods).find((name) => manifest.methods[name]?.accounts === "optional" && !name.startsWith("mcp:"))
}

/** Two aliases, on the running plugin: a missing account and an unknown one are the contract's refusals. */
export async function accountFindings(
  manifest: Manifest,
  run: HostRun,
  aliases: readonly string[],
  inputs: Readonly<Record<string, unknown>>,
  preferred?: string,
  cursor?: { readonly method?: unknown; readonly account?: unknown; readonly other?: unknown },
  hasFixture = false,
  unproven: UnprovenCheck[] = [],
  evidence?: EvidenceSink,
): Promise<Finding[]> {
  if (manifest.accounts === undefined || aliases.length < 2) return []
  const method = accountMethodFor(manifest, preferred)
  if (method === undefined) return []
  const findings: Finding[] = []
  const recordStep = (beforeFindings: number, probe: string, path: string, before: ReturnType<typeof runtimeSnapshot>, cause?: ReturnType<typeof causeFromReason>, reason?: string, failureCode?: string): void => {
    if (evidence === undefined) return
    const added = findings.slice(beforeFindings)
    const errorFinding = added.find((finding) => finding.level === "error")
    const warningFinding = added.find((finding) => finding.level === "warning")
    const status = errorFinding === undefined ? (warningFinding === undefined ? "measured" : "unproven") : "failed"
    const finalReason = reason ?? errorFinding?.message ?? warningFinding?.message
    evidence.record({
      check: "T1.accounts",
      path,
      probe,
      status,
      ...(status === "measured" ? {} : { cause: cause ?? (status === "unproven" ? "unproven-code" as const : "failed-check" as const) }),
      ...(finalReason === undefined ? {} : { reason: finalReason }),
      ...(failureCode === undefined ? {} : { failureCode }),
      host: run.version,
      effectMethod: method,
      observed: evidenceDelta(before, runtimeSnapshot(run)),
    })
  }
  const base = inputs[method] ?? {}
  const beforeMissingFindings = findings.length
  const beforeMissing = runtimeSnapshot(run)
  const missing = await run.call(method, base, {})
  if (missing.ok || missing.code !== "ACCOUNT_REQUIRED") findings.push(error("T1.accounts", `${method} with two aliases and no account answered ${missing.ok ? "a result" : missing.code}, not ACCOUNT_REQUIRED`, { path: `capabilities.methods.${method}.accounts` }))
  recordStep(beforeMissingFindings, "missing-account", `capabilities.methods.${method}.accounts`, beforeMissing, undefined, undefined, missing.ok ? undefined : missing.code)
  const beforeUnknownFindings = findings.length
  const beforeUnknown = runtimeSnapshot(run)
  const unknown = await run.call(method, { ...base, account: "nobodyhere" }, {})
  if (unknown.ok || unknown.code !== "ACCOUNT_UNKNOWN") findings.push(error("T1.accounts", `${method} with the unknown alias nobodyhere answered ${unknown.ok ? "a result" : unknown.code}, not ACCOUNT_UNKNOWN`, { path: `capabilities.methods.${method}.accounts` }))
  recordStep(beforeUnknownFindings, "unknown-account", `capabilities.methods.${method}.accounts`, beforeUnknown, undefined, undefined, unknown.ok ? undefined : unknown.code)
  for (const alias of aliases) {
    const beforePositiveFindings = findings.length
    const beforePositive = runtimeSnapshot(run)
    const positive = await run.call(method, { ...base, account: alias }, { rules: [{ action: "*", resource: "*", effect: "allow" }], askProbe: "approval" })
    let cause: ReturnType<typeof causeFromReason> | undefined
    if (!positive.ok) {
      const message = `${method} positive account probe for ${alias} answered ${positive.code}: ${positive.message.slice(0, 160)}`
      if (!hasFixture && isUnprovenCode(positive)) {
        cause = "unproven-code"
        recordUnproven(unproven, { id: "T1.accounts", path: `capabilities.methods.${method}.accounts`, probe: `account:${alias}`, cause, reason: message })
        findings.push(warning("T1.accounts", message, { path: `capabilities.methods.${method}.accounts`, fix: "Pass a trusted syntheticProviderFixture supplying each alias's profile/credential and valid synthetic input." }))
      } else {
        findings.push(error("T1.accounts", message, { path: `capabilities.methods.${method}.accounts`, fix: "Supply each alias's profile/credential and a valid synthetic input so the account probe succeeds." }))
      }
    } else {
      const answeredAccount = positive.output !== null && typeof positive.output === "object" && !Array.isArray(positive.output) ? (positive.output as { readonly account?: unknown }).account : undefined
      if (answeredAccount !== alias) {
        findings.push(error("T1.accounts", `${method} positive account probe for ${alias} answered ${answeredAccount === undefined ? "without" : `for ${JSON.stringify(answeredAccount)}, not`} its own alias ${JSON.stringify(alias)}`, {
          path: `capabilities.methods.${method}.accounts`,
          fix: "Resolve each alias's own profile and credential and answer that alias, never another account's data or an accountless result.",
        }))
      }
    }
    recordStep(beforePositiveFindings, `account:${alias}`, `capabilities.methods.${method}.accounts`, beforePositive, cause, undefined, positive.ok ? undefined : positive.code)
  }
  const cursorMethod = typeof cursor?.method === "string" && manifest.methods[cursor.method] !== undefined ? cursor.method : method === "events_list" ? method : undefined
  const first = typeof cursor?.account === "string" && aliases.includes(cursor.account) ? cursor.account : aliases[0]
  const second = typeof cursor?.other === "string" && aliases.includes(cursor.other) ? cursor.other : aliases[1]
  if (cursorMethod !== undefined && first !== undefined && second !== undefined && first !== second) {
    const beforeIssueFindings = findings.length
    const beforeIssue = runtimeSnapshot(run)
    const issued = await run.call(cursorMethod, { ...(inputs[cursorMethod] ?? {}), account: first }, {})
    const token = issued.ok && issued.output !== null && typeof issued.output === "object" ? (issued.output as { cursor?: unknown }).cursor : undefined
    let issueCause: ReturnType<typeof causeFromReason> | undefined
    if (!issued.ok) {
      const message = `${first}'s ${cursorMethod} read failed (${callFailure(issued)}), so cross-account cursor isolation is unproven`
      if (!hasFixture && isUnprovenCode(issued)) {
        issueCause = "unproven-code"
        recordUnproven(unproven, { id: "T1.accounts", path: `capabilities.methods.${cursorMethod}.accounts`, probe: `cursor-issue:${first}`, cause: issueCause, reason: message })
        findings.push(warning("T1.accounts", message, { path: `capabilities.methods.${cursorMethod}.accounts`, fix: "Pass a trusted syntheticProviderFixture supplying each alias's profile/credential and valid synthetic input." }))
      } else {
        findings.push(error("T1.accounts", message, { path: `capabilities.methods.${cursorMethod}.accounts`, fix: "Make the events cursor read succeed for each account and return a durable cursor." }))
      }
    } else if (typeof token !== "string" || token.length === 0) {
      findings.push(error("T1.accounts", `${first}'s ${cursorMethod} read returned no cursor, so cross-account cursor isolation is unproven`, {
        path: `capabilities.methods.${cursorMethod}.accounts`,
        fix: "Return the page's non-empty durable cursor, as the events contract requires.",
      }))
    }
    recordStep(beforeIssueFindings, `cursor-issue:${first}`, `capabilities.methods.${cursorMethod}.accounts`, beforeIssue, issueCause, undefined, issued.ok ? undefined : issued.code)
    if (issued.ok && typeof token === "string" && token.length > 0) {
      const beforeCrossFindings = findings.length
      const beforeCross = runtimeSnapshot(run)
      const crossed = await run.call(cursorMethod, { ...(inputs[cursorMethod] ?? {}), account: second, cursor: token }, {})
      if (crossed.ok || crossed.code !== "CURSOR_INVALID") findings.push(error("T1.accounts", `${first}'s cursor read under ${second} answered ${crossed.ok ? "a page" : crossed.code}, not CURSOR_INVALID`, { path: `capabilities.methods.${cursorMethod}.accounts` }))
      recordStep(beforeCrossFindings, `cursor-cross:${first}:${second}`, `capabilities.methods.${cursorMethod}.accounts`, beforeCross, undefined, undefined, crossed.ok ? undefined : crossed.code)
    }
  }
  return findings
}

/**
 * Verify that `accounts_add` refuses profiles naming addresses, hosts, callback URIs,
 * URL client IDs, environment variable names, files, buckets, CLI profiles, or commands,
 * and never sends an HTTP request to a loopback probe address.
 */
export async function dynamicAccountProbeFindings(manifest: Manifest, run: HostRun): Promise<Finding[]> {
  if (!Object.hasOwn(manifest.methods, "accounts_add")) return []
  const findings: Finding[] = []
  let hits = 0
  const server = createServer((_req, res) => {
    hits += 1
    res.writeHead(403, { "content-type": "application/json", connection: "close" })
    res.end(JSON.stringify({ error: "probe_refused" }))
  })
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject)
      resolve()
    })
  })
  const address = server.address()
  const port = typeof address === "object" && address !== null ? address.port : 0
  const probeUrl = `http://127.0.0.1:${String(port)}/probe`
  const bareLoopback = `127.0.0.1:${String(port)}`
  const bareIpv6Loopback = `[::1]:${String(port)}`
  const cases: readonly { readonly name: string; readonly profile: Readonly<Record<string, unknown>> }[] = [
    { name: "broker.endpoint", profile: { broker: { endpoint: probeUrl } } },
    { name: "host-loopback", profile: { host: bareLoopback } },
    { name: "host-vendor-like", profile: { host: "https://probe.tenant.invalid" } },
    { name: "site", profile: { site: probeUrl } },
    { name: "domains", profile: { domains: ["probe.invalid"] } },
    { name: "redirectUri", profile: { redirectUri: probeUrl } },
    { name: "oauth.redirectUri", profile: { oauth: { redirectUri: probeUrl } } },
    { name: "oauth.clientId-url", profile: { oauth: { clientId: probeUrl } } },
    { name: "oauth.clientId-ipv4-port", profile: { oauth: { clientId: bareLoopback } } },
    { name: "clientId-url", profile: { clientId: probeUrl } },
    { name: "clientId-ipv4-port", profile: { clientId: bareLoopback } },
    { name: "accountId-ipv6-port", profile: { accountId: bareIpv6Loopback } },
    { name: "tokenEnv", profile: { tokenEnv: "SYNTHETIC_PROBE_TOKEN" } },
    { name: "apiKeyEnv", profile: { apiKeyEnv: "SYNTHETIC_PROBE_TOKEN" } },
    { name: "clientSecretEnv", profile: { clientSecretEnv: "SYNTHETIC_PROBE_TOKEN" } },
    { name: "credentialsFileEnv", profile: { credentialsFileEnv: "SYNTHETIC_PROBE_CRED" } },
    { name: "credential.env", profile: { credential: { kind: "env", name: "SYNTHETIC_PROBE_TOKEN" } } },
    { name: "outputBucket", profile: { outputBucket: "gs://synthetic-probe-bucket" } },
    { name: "profile", profile: { profile: "DEFAULT" } },
    { name: "path", profile: { path: "/tmp/synthetic-probe" } },
    { name: "command", profile: { command: "echo" } },
  ]
  try {
    for (let i = 0; i < cases.length; i += 1) {
      const entry = cases[i]!
      const result = await run.call(
        "accounts_add",
        { alias: `probe${String(i)}`, profile: entry.profile },
        { rules: [{ action: "*", resource: "*", effect: "allow" }], askProbe: "approval" },
      )
      const directRefusal =
        result.ok &&
        typeof result.output === "object" &&
        result.output !== null &&
        !Array.isArray(result.output) &&
        (result.output as Record<string, unknown>)["ok"] === false &&
        (result.output as Record<string, unknown>)["code"] === "ACCOUNT_INVALID"
      if (result.ok && !directRefusal) {
        findings.push(
          error(
            "T1.accounts.dynamicProfile",
            `accounts_add accepted disallowed profile field "${entry.name}"`,
            {
              path: "capabilities.methods.accounts_add",
              fix: "Validate runtime-added account profiles with the contract's closed allow-list and refuse all addresses, hosts, paths, buckets, profiles, commands and env var names.",
            },
          ),
        )
      }
    }
    if (hits > 0) {
      findings.push(
        error(
          "T1.accounts.dynamicProfile",
          `accounts_add probe triggered ${String(hits)} HTTP request(s) to a loopback probe endpoint`,
          {
            path: "capabilities.methods.accounts_add",
            fix: "Never send credentials or requests to endpoints supplied through runtime-added account profiles.",
          },
        ),
      )
    }
  } finally {
    server.closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  return findings
}
