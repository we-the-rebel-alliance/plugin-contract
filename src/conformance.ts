/**
 * `conformance`: the kit's checks, as one report (contract §16; roadmap 1.11).
 *
 * The package's `conformance` entry exports the whole gate. `plugin-kit` calls these three functions and never
 * re-implements a check:
 *
 *   const report = await runConformance("/path/to/plugin")       // T0, the declaration, recordings, T1
 *   const findings = await t0("/path/to/plugin")                 // static only: files, manifest, docs
 *   const findings = await t1("/path/to/plugin", "2.6.7")        // one host: load, doors, permissions, LD-5
 *
 * A plugin is read from the installed package on disk: its `capabilities` manifest is validated and hashed by
 * `readInstalledManifest`, and its own tests record what it answers under `fixtures/conformance.json`. The report's
 * `ok` is false when any finding is an error; a warning names something the kit could not prove, and `record: true`
 * turns a missing recording into a warning while a plugin is being recorded.
 *
 * The checks are the contract's own, in the order a maintainer reads them: T0 (`static.ts`), the declaration
 * (`declaration.ts`), options (`declaration.ts`), the recorded sources (`internal/events-conformance.ts`), accounts
 * (`accounts.ts`), actions (`actions.ts`), bus events and status (`status.ts`), grants and the RPC confirmation
 * (`grants.ts`), and T1 (`host.ts`). Generated docs are rendered by `docs.ts`; `renderGeneratedDocs` is exported so
 * `plugin-kit docs` writes exactly what T0 compares.
 */
import { realpathSync, statSync } from "node:fs"
import { isAbsolute, relative, resolve, sep } from "node:path"
import { hostInRange, readInstalledManifest, type Manifest } from "./manifest.ts"
import { createHost } from "./internal/host/index.ts"
import { readSyntheticFixtureOption, syntheticFixtureSpec, type SyntheticProviderFixture } from "./internal/synthetic.ts"
import { accountFindings } from "./internal/conformance/accounts.ts"
import { actionFindings } from "./internal/conformance/actions.ts"
import { declarationFindings, optionsFindings } from "./internal/conformance/declaration.ts"
import { readFixture } from "./internal/conformance/fixture.ts"
import { grantFindings, rpcConfirmationFindings } from "./internal/conformance/grants.ts"
import { bareHostAliasPolicy, hostFindings, inspectHost, SUPPORTED_HOST, UNSUPPORTED_HOST } from "./internal/conformance/host.ts"
import { detectLazyDistEntry, lazyStubFindings } from "./internal/conformance/lazy.ts"
import { error, isOk, recordUnproven, warning, type ConformanceReport, type EvidenceOptions, type Finding, type UnprovenCheck } from "./internal/conformance/report.ts"
import { ARCHIVE_DIGEST_PATTERN, EvidenceCollector, recordUnprovenEvidence } from "./internal/conformance/evidence.ts"
import { staticFindings } from "./internal/conformance/static.ts"
import { busFindings, ownerConsistencyFindings, statusFindings } from "./internal/conformance/status.ts"
import { captureEventCursors, replayEventCursors, syntheticFixtureProblem, type CapturedEventCursor } from "./internal/conformance/synthetic-checks.ts"
import { refusalFindings } from "./internal/conformance/shortfalls.ts"
import { resourceTokenFindings, serviceDeclarationFindings } from "./internal/conformance/tokens.ts"
import { detailFindings, eventsFindings, missingServiceFindings, probeFindings, snapshotFindings, suggestFindings } from "./internal/events-conformance.ts"

export type {
  ConformanceReport,
  EvidenceCause,
  EvidenceCounts,
  EvidenceExpectedEffect,
  EvidenceFixture,
  EvidenceOptions,
  EvidenceStatus,
  Finding,
  ProbeEvidence,
  UnprovenCheck,
} from "./internal/conformance/report.ts"
export { renderGeneratedDocs } from "./internal/conformance/docs.ts"
export {
  isTrustedSyntheticFixture,
  syntheticProviderFixture,
  type SyntheticAccountSpec,
  type SyntheticAsk,
  type SyntheticAskDecision,
  type SyntheticAskHandler,
  type SyntheticAskProbe,
  type SyntheticEffect,
  type SyntheticEffectInput,
  type SyntheticExpectedEffect,
  type SyntheticStateTransition,
  type SyntheticFetchRequest,
  type SyntheticFetchResponse,
  type SyntheticMcpBackend,
  type SyntheticMcpCall,
  type SyntheticMcpCallRecord,
  type SyntheticMcpStatus,
  type SyntheticMcpTool,
  type SyntheticPromptRecord,
  type SyntheticProviderContext,
  type SyntheticProviderFixture,
  type SyntheticProviderFixtureSpec,
  type SyntheticRequestRecord,
  type SyntheticRuntimeView,
} from "./internal/synthetic.ts"

/** What `runConformance` checks that the caller chooses. */
export interface ConformanceOptions {
  /** The OpenCode releases to load the plugin on. Default: the exact beta host. */
  readonly hosts?: readonly string[] | undefined
  /** While recording: a missing recording is a warning, not an error. */
  readonly record?: boolean | undefined
  /**
   * Optional entry file relative to the plugin directory for T1 (for example `dist/plugin.js` when `dist/index.js` is
   * a lazy sleeping stub). When omitted and `dist/plugin.js` sits beside a lazy `dist/index.js`, conformance selects
   * `dist/plugin.js` automatically and also checks `dist/index.js`.
   */
  readonly entry?: string | undefined
  /**
   * The trusted programmatic synthetic provider fixture created by `syntheticProviderFixture`. The CLI cannot supply
   * this and never imports a fixture path; a provider-dependent plugin without it fails T1 clearly.
   */
  readonly fixture?: SyntheticProviderFixture | undefined
  /**
   * Optional release metadata copied onto every per-probe evidence record: the packed archive digest (`sha256:...`)
   * and the CI run identifier or URL.
   */
  readonly evidence?: EvidenceOptions | undefined
}

/**
 * T0, the static gate: the namespace line, each skill description, every tool a text names, a pinned method's
 * evidence, and the generated doc sections. No model, no network, no host.
 */
export async function t0(pluginDir: string): Promise<Finding[]> {
  const directory = resolve(pluginDir)
  const installed = readInstalledManifest(directory)
  if (!installed.ok) return installed.problems.map((problem) => error("T0.manifest", problem, { path: "package.json", fix: "Fix capabilities in package.json, then run T0 again." }))
  const namespace = readFixture(directory).fixture?.namespace
  return staticFindings(directory, installed.value.manifest, { ...(namespace === undefined ? {} : { namespace }) })
}

/** Validate an explicit `entry` option so missing, escaping, or invalid paths are never silently ignored. */
function entryOptionProblem(directory: string, entry: string): Finding | undefined {
  if (
    entry.length === 0 ||
    entry.trim() !== entry ||
    /[\x00-\x1f\x7f]/.test(entry) ||
    isAbsolute(entry) ||
    entry.split(/[\\/]+/).some((part) => part === "..")
  ) {
    return error("T1.entry", `entry ${JSON.stringify(entry)} must be a relative file path inside ${directory}`, {
      path: entry,
      fix: "Pass a relative path inside the plugin directory, such as dist/index.js or dist/plugin.js.",
    })
  }
  let realDir: string
  let realTarget: string
  try {
    realDir = realpathSync(directory)
    realTarget = realpathSync(resolve(realDir, entry))
  } catch {
    return error("T1.entry", `entry ${JSON.stringify(entry)} does not exist inside ${directory}`, {
      path: entry,
      fix: "Build the plugin first, or pass the path to an existing built entry file.",
    })
  }
  const rel = relative(realDir, realTarget)
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return error("T1.entry", `entry ${JSON.stringify(entry)} resolves outside ${directory}`, {
      path: entry,
      fix: "Pass a relative path to a regular file inside the plugin directory.",
    })
  }
  if (!statSync(realTarget).isFile()) {
    return error("T1.entry", `entry ${JSON.stringify(entry)} is not a regular file`, {
      path: entry,
      fix: "Pass a relative path to a regular file inside the plugin directory.",
    })
  }
  return undefined
}

/** The specific T1.accounts refusal for an explicitly supplied trusted fixture with no account aliases. */
function emptyFixtureAccountsFinding(manifest: Manifest, fixture: SyntheticProviderFixture | undefined): Finding | undefined {
  if (fixture === undefined || manifest.accounts === undefined) return undefined
  const spec = syntheticFixtureSpec(fixture)
  if (spec === undefined || (spec.accounts ?? []).length > 0) return undefined
  return error("T1.accounts", `${manifest.plugin.name} declares accounts and no alias/profile was supplied; empty aliases or options cannot prove planning or account probes`, {
    path: "fixtures/conformance.json",
    fix: "Record at least two aliases in fixtures/conformance.json accounts.aliases, or pass syntheticProviderFixture accounts from the plugin's own programmatic test.",
  })
}

/**
 * T1, the host gate: the plugin loads on `host`, every method is a tool and an RPC method with permission
 * `<name>.<method>`, the access levels hold, a non-read method over RPC without an answered ask is refused, and the
 * events the run wrote pass the catalogue test. An unsupported `host` is expected to refuse cleanly with
 * `HOST_UNTESTED`.
 */
export async function t1(pluginDir: string, host: string, options: { readonly fixture?: SyntheticProviderFixture | undefined; readonly entry?: string | undefined } = {}): Promise<Finding[]> {
  const directory = resolve(pluginDir)
  const fixtureOption = readSyntheticFixtureOption(options)
  const installed = readInstalledManifest(directory)
  if (!installed.ok) return installed.problems.map((problem) => error("T1.manifest", problem, { path: "package.json", fix: "Fix capabilities in package.json, then run T1 again." }))
  if (options.entry !== undefined) {
    const entryProblem = entryOptionProblem(directory, options.entry)
    if (entryProblem !== undefined) return [entryProblem]
  }
  if (fixtureOption.problem !== undefined) {
    return [error("T1.synthetic-fixture", fixtureOption.problem, { path: "fixtures/conformance.json", fix: "Pass syntheticProviderFixture(...) as the own data fixture option." })]
  }
  const fixtureValue = fixtureOption.fixture
  const suppliedFixtureProblem = syntheticFixtureProblem(installed.value.manifest, fixtureValue)
  if (suppliedFixtureProblem !== undefined) return [suppliedFixtureProblem]
  const accountsProblem = emptyFixtureAccountsFinding(installed.value.manifest, fixtureValue)
  if (accountsProblem !== undefined) return [accountsProblem]
  const read = readFixture(directory).fixture
  const effectiveEntry = options.entry ?? detectLazyDistEntry(directory)
  const lazyFindings =
    effectiveEntry !== undefined && resolve(directory, effectiveEntry) !== resolve(directory, "dist", "index.js")
      ? await lazyStubFindings(directory, effectiveEntry, "dist/index.js", installed.value.manifest)
      : []
  return [
    ...lazyFindings,
    ...(await hostFindings(directory, installed.value.manifest, host, {
      ...(read?.accounts?.aliases === undefined ? {} : { accounts: read.accounts.aliases }),
      ...(read?.accounts?.real === true ? { realAccounts: true } : {}),
      ...(typeof read?.accounts?.required?.method === "string" ? { accountMethod: read.accounts.required.method } : {}),
      ...(read?.accounts?.cursors?.[0] === undefined ? {} : { accountCursor: read.accounts.cursors[0] }),
      ...(read?.rpc?.inputs === undefined ? {} : { inputs: read.rpc.inputs }),
      ...(read?.principals === undefined ? {} : { principals: read.principals }),
      ...(fixtureValue === undefined ? {} : { fixture: fixtureValue }),
      ...(effectiveEntry === undefined ? {} : { entry: effectiveEntry }),
    })),
    ...(await resourceTokenFindings(installed.value.manifest, read?.resourceToken, {})),
    ...(await serviceDeclarationFindings(installed.value.manifest, read?.service, {})),
  ]
}

/**
 * Everything `plugin-kit conformance` runs: T0, the manifest's own declaration and options, every recorded source and
 * account, the bus and status, actions, grants and the RPC confirmation, then T1 on every host the manifest tested and
 * on the first unsupported one.
 */
export async function runConformance(pluginDir: string, options: ConformanceOptions = {}): Promise<ConformanceReport> {
  const directory = resolve(pluginDir)
  const fixtureOption = readSyntheticFixtureOption(options)
  const installed = readInstalledManifest(directory)
  if (!installed.ok) {
    return { ok: false, findings: installed.problems.map((problem) => error("manifest.invalid", problem, { path: "package.json", fix: "Fix capabilities in package.json." })) }
  }
  const { manifest, package: packageName, version } = installed.value
  const findings: Finding[] = []
  const unproven: UnprovenCheck[] = []
  const checks = new Set<string>()
  const record = options.record === true
  const archiveDigestValid = options.evidence?.archiveDigest !== undefined && ARCHIVE_DIGEST_PATTERN.test(options.evidence.archiveDigest)
  if (options.evidence?.archiveDigest !== undefined && !archiveDigestValid) {
    findings.push(
      error("evidence.archiveDigest", `archiveDigest ${JSON.stringify(options.evidence.archiveDigest)} is not sha256: followed by 64 lowercase hex digits`, {
        path: "conformance",
        fix: 'Pass evidence: { archiveDigest: "sha256:<64 hex>" } for the packed plugin archive.',
      }),
    )
  }
  const ciRunValid = options.evidence?.ciRun !== undefined && options.evidence.ciRun.trim() !== "" && !/[\x00-\x1f\x7f]/.test(options.evidence.ciRun)
  if (options.evidence?.ciRun !== undefined && !ciRunValid) {
    findings.push(
      error("evidence.ciRun", "ciRun must be a non-empty CI run identifier or URL without control characters", {
        path: "conformance",
        fix: 'Pass evidence: { ciRun: "<run id or URL>" } for this CI run.',
      }),
    )
  }
  const fixtureValue = fixtureOption.problem === undefined ? fixtureOption.fixture : undefined
  const evidence = new EvidenceCollector({
    fixture: fixtureValue,
    directory,
    options: {
      ...(archiveDigestValid ? { archiveDigest: options.evidence?.archiveDigest } : {}),
      ...(ciRunValid ? { ciRun: options.evidence?.ciRun } : {}),
    },
  })
  if (fixtureOption.problem !== undefined) {
    findings.push(error("T1.synthetic-fixture", fixtureOption.problem, { path: "fixtures/conformance.json", fix: "Pass syntheticProviderFixture(...) as the own data fixture option." }))
    evidence.record({ check: "T1.synthetic-fixture", path: "fixtures/conformance.json", probe: "validation", status: "failed", cause: "fixture-invalid", reason: fixtureOption.problem })
    return { ok: false, findings, unproven: [], evidence: evidence.entries }
  }
  const suppliedFixtureProblem = syntheticFixtureProblem(manifest, fixtureValue)
  if (suppliedFixtureProblem !== undefined) {
    findings.push(suppliedFixtureProblem)
    evidence.record({ check: "T1.synthetic-fixture", path: "fixtures/conformance.json", probe: "validation", status: "failed", cause: "fixture-invalid", reason: suppliedFixtureProblem.message })
    return { ok: false, findings, unproven: [], evidence: evidence.entries }
  }
  const accountsProblem = emptyFixtureAccountsFinding(manifest, fixtureValue)
  if (accountsProblem !== undefined) {
    findings.push(accountsProblem)
    evidence.record({ check: "T1.accounts", path: "fixtures/conformance.json", probe: "aliases", status: "failed", cause: "failed-check", reason: accountsProblem.message })
    return { ok: false, findings, unproven: [], evidence: evidence.entries }
  }

  findings.push(...declarationFindings(installed.value))
  findings.push(...optionsFindings(manifest))

  const read = readFixture(directory)
  const fixture = read.fixture
  if (read.problem !== undefined) {
    findings.push(error("fixture.read", read.problem, { path: "fixtures/conformance.json", fix: "Fix the JSON, then run conformance again." }))
    evidence.record({ check: "fixture.read", path: "fixtures/conformance.json", probe: "read", status: "failed", cause: "fixture-invalid", reason: read.problem })
  } else if (fixture?.plugin !== undefined && fixture.plugin !== packageName) {
    const mismatch = `the fixture was recorded for ${fixture.plugin}, not ${packageName}`
    findings.push(error("fixture.plugin", mismatch, { path: "fixtures/conformance.json" }))
    evidence.record({ check: "fixture.plugin", path: "fixtures/conformance.json", probe: "plugin", status: "failed", cause: "fixture-invalid", reason: mismatch })
  }
  const aliases = fixture?.accounts?.aliases ?? []
  const account = aliases[0] ?? "default"

  for (const source of manifest.sources) {
    const recorded = fixture?.sources?.[source.id]
    if (recorded === undefined) {
      findings.push(
        record
          ? warning("sources.recorded", `${source.id} records no answer yet`, { path: "fixtures/conformance.json" })
          : error("sources.recorded", `${source.id} records no answer, so nothing shows what its read returns`, {
              path: "fixtures/conformance.json",
              fix: "Record it with plugin-kit record.",
            }),
      )
      if (!record) findings.push(...missingServiceFindings(source))
      continue
    }
    if (source.kind === "events") {
      findings.push(...eventsFindings({ plugin: packageName, source, recorded, record }))
      if (recorded.details !== undefined && recorded.details.length > 0) {
        findings.push(...detailFindings(source, recorded.details, account))
      } else if (source.details !== undefined && source.details.length > 0) {
        findings.push(record ? warning("details.recorded", `${source.id} declares detail reads and records none`, { path: "fixtures/conformance.json" }) : error("details.recorded", `${source.id} declares detail reads and records none`, { path: "fixtures/conformance.json", fix: "Record one read inside the scope, and one outside it." }))
      }
      if (source.scope?.suggest !== undefined) {
        if (recorded.suggest?.answer === undefined) {
          findings.push(record ? warning("suggest.recorded", `${source.id} declares a suggest read and records no answer`, { path: "fixtures/conformance.json" }) : error("suggest.recorded", `${source.id} declares a suggest read and records no answer`, { path: "fixtures/conformance.json" }))
        } else {
          findings.push(...suggestFindings(source, recorded.suggest.answer))
        }
      }
    } else {
      if (recorded.snapshot?.answer === undefined) {
        findings.push(record ? warning("snapshot.recorded", `${source.id} records no snapshot answer`, { path: "fixtures/conformance.json" }) : error("snapshot.recorded", `${source.id} records no snapshot answer`, { path: "fixtures/conformance.json", fix: "Record one snapshot with plugin-kit record." }))
      } else {
        findings.push(...snapshotFindings(source, recorded.snapshot.answer, account))
      }
    }
    if (recorded.probe?.answer !== undefined) findings.push(...probeFindings(source, recorded.probe.answer, undefined))
  }

  if (manifest.accounts !== undefined) {
    const missing = manifest.sources.filter((source) => fixture?.sources?.[source.id]?.probe?.answer === undefined)
    if (missing.length > 0) {
      findings.push(
        record
          ? warning("probe.recorded", `${missing.map((source) => source.id).join(", ")} record no probe answer`, { path: "fixtures/conformance.json" })
          : error("probe.recorded", `${missing.map((source) => source.id).join(", ")} record no probe answer, and a plugin with accounts declares probe`, {
              path: "fixtures/conformance.json",
              fix: "Record probe for each account alias.",
            }),
      )
    }
  }

  findings.push(...accountFindings(manifest, fixture?.accounts, { record }))
  findings.push(...refusalFindings(manifest, fixture?.refusals, aliases))
  findings.push(...busFindings(manifest, fixture?.events, { record }))
  if (fixture?.events?.status === undefined) {
    findings.push(record ? warning("status.recorded", `${packageName} records no status answer`, { path: "fixtures/conformance.json" }) : error("status.recorded", `${packageName} records no status answer`, { path: "fixtures/conformance.json", fix: "Record status from one account." }))
  } else {
    findings.push(...statusFindings(manifest, version, fixture.events.status, aliases))
  }
  findings.push(...ownerConsistencyFindings(fixture?.events?.status, fixture?.sources))
  findings.push(...actionFindings(manifest, fixture?.actions, { record }))
  findings.push(...(await grantFindings(manifest, fixture?.grants, { record })))
  findings.push(...rpcConfirmationFindings(manifest, fixture?.rpc, { record }))
  findings.push(...(await resourceTokenFindings(manifest, fixture?.resourceToken, { record })))
  findings.push(...(await serviceDeclarationFindings(manifest, fixture?.service, { record })))
  if (fixture?.resourceToken !== undefined) checks.add("T1.claim-contract")
  if (manifest.audiences !== undefined || fixture?.resourceToken !== undefined) checks.add("T1.resource-token-project")
  if (manifest.service !== undefined || fixture?.service !== undefined) checks.add("T1.service-declarations")

  const hosts = options.hosts ?? [SUPPORTED_HOST]
  const entryProblem = options.entry !== undefined ? entryOptionProblem(directory, options.entry) : undefined
  let namespace: string | undefined
  if (entryProblem !== undefined) {
    findings.push(entryProblem)
    evidence.record({ check: "T1.entry", path: entryProblem.path ?? "conformance", probe: "entry", status: "failed", cause: "failed-check", reason: entryProblem.message })
  } else {
    const effectiveEntry = options.entry ?? detectLazyDistEntry(directory)
    const barePolicy = fixtureValue === undefined ? bareHostAliasPolicy(manifest, aliases) : undefined
    if (effectiveEntry !== undefined && resolve(directory, effectiveEntry) !== resolve(directory, "dist", "index.js")) {
      findings.push(...(await lazyStubFindings(directory, effectiveEntry, "dist/index.js", manifest)))
      checks.add("T1.lazy-stub")
    }
    if (hosts.length === 0) {
      const unchecked = "no host was run, so the doors, permissions and LD-5 were not proven"
      findings.push(warning("T1.unchecked", unchecked, { fix: "Pass hosts: [\"2.6.7\"], or run plugin-kit hosts." }))
      evidence.record({ check: "T1.unchecked", path: "capabilities", probe: "host", status: "not-run", cause: "no-host", reason: unchecked })
    }
    const identityRefused = findings.some((finding) => finding.level === "error" && finding.id === "sources.service")
    if (identityRefused) {
      evidence.record({ check: "T1.host", path: "capabilities", probe: "not-reached", status: "not-run", cause: "check-not-reached", reason: "an earlier identity proof error stopped before the host run" })
    }
    const cursorSources = manifest.sources.filter(
      (source): source is Extract<Manifest["sources"][number], { kind: "events" }> =>
        source.kind === "events" &&
        !source.method.startsWith("mcp:") &&
        manifest.methods[source.method] !== undefined &&
        manifest.methods[source.method]?.effect !== "deny",
    )
    const cursorEligible = !identityRefused && cursorSources.length > 0
    let cursorChecked = false
    if (!identityRefused) {
      for (const host of hosts) {
        let capturedCursors: {
          readonly captured: readonly CapturedEventCursor[]
          readonly findings: readonly Finding[]
          readonly checks: readonly string[]
        } | undefined
        const spec = fixtureValue === undefined ? undefined : syntheticFixtureSpec(fixtureValue)
        const hostAliases = fixtureValue !== undefined ? (spec?.accounts ?? []).map((entry) => entry.alias) : (barePolicy?.aliases ?? aliases)
        const hostInputs = fixtureValue !== undefined ? ((spec?.inputs ?? {}) as Readonly<Record<string, unknown>>) : (fixture?.rpc?.inputs ?? {})
        const inspection = await inspectHost(directory, manifest, host, {
          ...(aliases.length === 0 ? {} : { accounts: aliases }),
          ...(fixture?.accounts?.real === true ? { realAccounts: true } : {}),
          ...(typeof fixture?.accounts?.required?.method === "string" ? { accountMethod: fixture.accounts.required.method } : {}),
          ...(fixture?.accounts?.cursors?.[0] === undefined ? {} : { accountCursor: fixture.accounts.cursors[0] }),
          ...(fixture?.rpc?.inputs === undefined ? {} : { inputs: fixture.rpc.inputs }),
          ...(fixture?.principals === undefined ? {} : { principals: fixture.principals }),
          ...(fixtureValue === undefined ? {} : { fixture: fixtureValue }),
          ...(effectiveEntry === undefined ? {} : { entry: effectiveEntry }),
          evidence,
          beforeClose: async (run, runFindings) => {
            if (
              cursorChecked ||
              !cursorEligible ||
              !hostInRange(host) ||
              run.failure !== undefined ||
              run.refusal !== undefined ||
              run.rpc === undefined ||
              runFindings.some((finding) => finding.level === "error")
            ) {
              return
            }
            cursorChecked = true
            capturedCursors = await captureEventCursors(manifest, run, hostInputs, hostAliases, {
              hasFixture: fixtureValue !== undefined,
              unproven,
              evidence,
            })
          },
        })
        findings.push(...inspection.findings)
        for (const entry of inspection.unproven ?? []) recordUnproven(unproven, entry)
        for (const check of inspection.checks ?? []) checks.add(check)
        if (namespace === undefined && inspection.run?.namespace !== undefined) namespace = inspection.run.namespace.description
        if (capturedCursors !== undefined) {
          findings.push(...capturedCursors.findings)
          for (const check of capturedCursors.checks) checks.add(check)
          if (capturedCursors.captured.length > 0) {
            const hostProfiles =
              fixtureValue !== undefined
                ? Object.fromEntries((spec?.accounts ?? []).map((entry) => [entry.alias, entry.profile ?? {}]))
                : barePolicy?.accounts
            const hostPluginOptions = { access: "all", ...(hostProfiles === undefined || hostAliases.length === 0 ? {} : { accounts: hostProfiles }) }
            const replay = await replayEventCursors(
              manifest,
              capturedCursors.captured,
              () =>
                createHost({
                  directory,
                  ...(effectiveEntry === undefined ? {} : { entry: effectiveEntry }),
                  version: host,
                  pluginId: manifest.plugin.name,
                  manifest,
                  ...(fixtureValue === undefined ? {} : { fixture: fixtureValue }),
                  options: hostPluginOptions,
                }),
              { hasFixture: fixtureValue !== undefined, unproven, evidence },
            )
            findings.push(...replay.findings)
          }
        }
      }
      if (hosts.length > 0 && !hosts.includes(UNSUPPORTED_HOST)) {
        findings.push(
          ...(await hostFindings(directory, manifest, UNSUPPORTED_HOST, {
            ...(aliases.length === 0 ? {} : { accounts: aliases }),
            ...(fixtureValue === undefined ? {} : { fixture: fixtureValue }),
            ...(effectiveEntry === undefined ? {} : { entry: effectiveEntry }),
          })),
        )
      }
    }
    if (cursorSources.length > 0 && !cursorChecked) {
      const cause = identityRefused ? "check-not-reached" as const : hosts.length === 0 ? "no-host" as const : "check-not-reached" as const
      const reason = identityRefused
        ? "an earlier identity proof error stopped before the host run, so cursor persistence was not checked"
        : hosts.length === 0
          ? "no host was run, so cursor persistence was not checked"
          : "an earlier host or check failure prevented cursor persistence from running"
      for (const source of cursorSources) {
        for (const probe of [`capture:${source.id}`, `replay:${source.id}`]) {
          evidence.record({ check: "T1.cursor-persistence", path: `capabilities.sources.${source.id}`, probe, status: "not-run", cause, reason })
        }
      }
    }
  }
  const recordedNamespace = namespace ?? fixture?.namespace
  findings.unshift(...staticFindings(directory, manifest, { ...(recordedNamespace === undefined ? {} : { namespace: recordedNamespace }), record }))
  const missingUnproven = unproven.filter(
    (entry) => !evidence.entries.some((recorded) => recorded.check === entry.id && (entry.path === undefined || recorded.path === entry.path)),
  )
  recordUnprovenEvidence(evidence, missingUnproven, fixtureValue !== undefined)

  return { ok: isOk(findings), unproven, findings, evidence: evidence.entries, ...(checks.size === 0 ? {} : { checks: [...checks] }) }
}
