/**
 * Recorded host-principal scenarios for T1 (#215, #218).
 *
 * Each case boots the embedded host with one recorded `HostPrincipal` (person, personal agent acting for its owner,
 * org shared agent acting for an asker, agent-initiated/unattended, project-scoped and grant-bound), makes one read and
 * one non-read refusal, and judges the appended events with the same derivation checks as `T1.telemetry`.
 */
import type { HostPrincipal } from "../../credentials.ts"
import type { Manifest } from "../../manifest.ts"
import { CONTRACT_CATALOGUES, type BrickCatalogue, type TelemetryEvent } from "../../telemetry.ts"
import { createHost } from "../host/index.ts"
import type { SyntheticProviderFixture } from "../synthetic.ts"
import type { RecordedPrincipalCase } from "./fixture.ts"
import { error, type Finding } from "./report.ts"
import { loadPluginTelemetryCatalogue } from "./static.ts"
import { principalTelemetryFindings, readSpoolEvents, telemetryStart } from "./telemetry.ts"

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** Check one recorded principal case against the plugin's real host run and spool. */
export async function principalCaseFindings(
  directory: string,
  manifest: Manifest,
  host: string,
  pluginOptions: Readonly<Record<string, unknown>>,
  cases: readonly RecordedPrincipalCase[],
  fixture?: SyntheticProviderFixture,
  pluginEntryPath?: string,
): Promise<Finding[]> {
  const findings: Finding[] = []
  const catalogues: BrickCatalogue[] = [...CONTRACT_CATALOGUES]
  const pluginCatalogue = loadPluginTelemetryCatalogue(directory, manifest)
  if (pluginCatalogue.catalogue !== undefined) catalogues.push(pluginCatalogue.catalogue)
  const nonRead = Object.entries(manifest.methods).find(([method, item]) => (item.class !== "read" || item.commits !== undefined || item.effect === "ask") && !method.startsWith("mcp:"))
  for (const [index, entry] of cases.entries()) {
    const label = entry.label ?? `principal case ${index + 1}`
    if (!plain(entry.principal) || !plain(entry.principal.actor) || typeof entry.principal.actor.kind !== "string" || typeof entry.principal.actor.id !== "string") {
      findings.push(error("T1.principal-claims", `${label} records no well-formed host principal`, { path: "fixtures/conformance.json" }))
      continue
    }
    const principal = entry.principal as HostPrincipal
    const run = await createHost({
      directory,
      ...(pluginEntryPath === undefined ? {} : { entry: pluginEntryPath }),
      version: host,
      pluginId: manifest.plugin.name,
      manifest,
      ...(fixture === undefined ? {} : { fixture }),
      options: pluginOptions,
      principal,
    })
    try {
      const start = telemetryStart(manifest, run.dataHome)
      if (run.refusal !== undefined || run.failure !== undefined) {
        findings.push(
          error("T1.principal-claims", `${label} could not load the plugin under that host principal: ${(run.refusal ?? run.failure ?? "").slice(0, 160)}`, {
            path: "fixtures/conformance.json",
          }),
        )
        continue
      }
      await run.call("status", {})
      if (nonRead !== undefined) {
        await run.call(nonRead[0], nonRead[1].commits === undefined ? {} : { planId: "missing" }, { rules: [{ action: "*", resource: "*", effect: "allow" }], askProbe: "refusal" })
      }
      const read = readSpoolEvents(start, catalogues)
      findings.push(...read.findings.map((finding) => ({ ...finding, id: finding.id === "T1.telemetry" ? "T1.principal-claims" : finding.id })))
      const events: readonly TelemetryEvent[] = read.events
      if (nonRead !== undefined && !events.some((event) => event.type === "audit.record@1")) {
        findings.push(
          error("T1.principal-claims", `${label} made a non-read call under the recorded principal and the spool holds no audit.record@1`, {
            path: "fixtures/conformance.json",
            fix: "Let register write a chained audit.record@1 for every act and refusal under every host principal.",
          }),
        )
      }
      for (const finding of principalTelemetryFindings(manifest, events, principal)) {
        findings.push({ ...finding, id: "T1.principal-claims" })
      }
    } finally {
      await run.close()
    }
  }
  return findings
}
