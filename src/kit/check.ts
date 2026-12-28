/**
 * `plugin-kit check`: everything a pull request needs from the kit.
 *
 * The conformance gate is one `runConformance` call: T0, the declaration and options, the recorded sources and
 * accounts, the bus and status, actions, grants, the RPC confirmation, and T1 on every tested host plus the first
 * unsupported one, the catalogue test included (contract §16). Calling `t0` and `t1` separately would prove only part
 * of it. The kit adds the
 * repository concerns: the required doc files exist, an `AGENTS.md` link into plugin-contract names a page it ships, no
 * committed file carries an app name, a `main` link or a secret, the package is private and publishes to no registry,
 * every local `SHA256SUMS` names bare files, and the kit is not in a runtime build.
 */
import type { SyntheticProviderFixture } from "../internal/synthetic.ts"
import { bundledFindings } from "./bundled.ts"
import { contractLinkFindings } from "./contract-links.ts"
import { missingDocFiles } from "./docs.ts"
import { forbiddenFindings } from "./forbidden.ts"
import { packageFindings, sumsFindings } from "./package-rules.ts"
import { presentationFindings } from "./presentation.ts"
import { readPlugin } from "./plugin.ts"
import { print } from "./output.ts"
import type { CommandContext, Finding, UnprovenCheck } from "./types.ts"
import { hasError, sortFindings } from "./types.ts"

/** Run the conformance gate and the kit's repository checks: docs, contract links, forbidden text, package rules, sums and bundle. */
export async function checkPluginDetailed(context: CommandContext, options: { readonly hosts?: readonly string[] | undefined; readonly entry?: string | undefined; readonly fixture?: SyntheticProviderFixture | undefined } = {}): Promise<{ readonly findings: Finding[]; readonly unproven: readonly UnprovenCheck[] }> {
  const plugin = readPlugin(context.dir)
  const hosts = options.hosts === undefined || options.hosts.length === 0 ? [] : [...options.hosts]
  const findings: Finding[] = []
  const unproven: UnprovenCheck[] = []
  try {
    const runner = await context.conformance()
    const report = await runner.runConformance(context.dir, {
      ...(hosts.length === 0 ? {} : { hosts }),
      ...(options.entry === undefined ? {} : { entry: options.entry }),
      ...(options.fixture === undefined ? {} : { fixture: options.fixture }),
    })
    findings.push(...report.findings)
    unproven.push(...(report.unproven ?? []))
  } catch (error) {
    findings.push({
      id: "KIT_CONFORMANCE",
      level: "error",
      message: `conformance did not run: ${error instanceof Error ? error.message : String(error)}`,
      fix: "fix the plugin or the installed plugin-contract, then run plugin-kit check again",
    })
  }
  if (plugin.manifest !== undefined) findings.push(...missingDocFiles(context.dir))
  findings.push(...contractLinkFindings(context.dir))
  findings.push(...forbiddenFindings(context.dir))
  findings.push(...packageFindings(context.dir, plugin.package))
  findings.push(...presentationFindings(plugin))
  findings.push(...sumsFindings(context.dir))
  findings.push(...bundledFindings(context.dir))
  return { findings: sortFindings(findings), unproven }
}

/** Run the conformance gate and the kit's repository checks, returning findings only. */
export async function checkPlugin(context: CommandContext, options: { readonly hosts?: readonly string[] | undefined; readonly entry?: string | undefined; readonly fixture?: SyntheticProviderFixture | undefined } = {}): Promise<Finding[]> {
  return (await checkPluginDetailed(context, options)).findings
}

/** `plugin-kit check`: run the gates and print one report. */
export async function runCheck(context: CommandContext, options: { readonly hosts?: readonly string[] | undefined; readonly entry?: string | undefined; readonly fixture?: SyntheticProviderFixture | undefined } = {}): Promise<number> {
  const { findings, unproven } = await checkPluginDetailed(context, options)
  if (context.json) {
    context.io.stdout(`${JSON.stringify({ command: "check", ok: !hasError(findings), unproven, findings }, null, 2)}\n`)
    return hasError(findings) ? 1 : 0
  }
  const suffix = unproven.length > 0 ? ` (${unproven.length} unproven without syntheticProviderFixture)` : ""
  print(context, findings, `${hasError(findings) ? "check: failed" : "check: ok"}${suffix}`)
  return hasError(findings) ? 1 : 0
}
