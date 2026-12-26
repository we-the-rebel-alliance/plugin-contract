/**
 * The host gate (contract §4; decision 0091 item 6): a plugin starts on any OpenCode release and reports when the
 * running release is untested.
 *
 *   export default {
 *     id: manifest.plugin.name,
 *     async setup(ctx) {
 *       const host = assertHost(ctx, manifest)
 *       …
 *     },
 *   }
 *
 * `ctx.app.version` is the running OpenCode release; the manifest's `plugin.host.opencode` is the exact supported
 * target and `plugin.host.tested` lists the releases CI proved. A release outside `tested` is not a refusal: the
 * plugin starts, and `hostTestStatus` (and the status answer) says nobody has tested it there. `assertHost` refuses
 * only when an API the contract's register needs on `ctx` is missing, naming every missing API. The range predicate is
 * `hostInRange` in `manifest`, so a plugin and the conformance kit never disagree about which release is supported.
 */
import { hostInRange, type Manifest } from "../manifest.ts"

/** The part of the plugin context the gate reads: the running app's version, the plugin's options and the registration APIs. */
export interface HostContext {
  readonly app: { readonly version: string }
  readonly options?: Readonly<Record<string, unknown>> | undefined
  readonly agent?: {
    readonly list?: unknown
    readonly transform?: unknown
    readonly get?: unknown
  } | undefined
  readonly tool?: { readonly transform?: unknown } | undefined
  readonly session?: { readonly get?: unknown } | undefined
  readonly permission?: {
    readonly assert?: unknown
    readonly hook?: unknown
  } | undefined
  readonly rpc?: { readonly register?: unknown } | undefined
}

/** The truthful host-test state for one running release and one manifest. */
export interface HostTestStatus {
  /** The running OpenCode release (`ctx.app.version`). */
  readonly version: string
  /** The exact supported beta target in the manifest (`plugin.host.opencode`). */
  readonly range: string
  /** The releases the manifest lists as tested (`plugin.host.tested`). */
  readonly testedOn: readonly string[]
  /** True only when this exact running release is in `plugin.host.tested`. */
  readonly tested: boolean
  /** A plain warning when the release is untested, absent when it is tested. */
  readonly note?: string | undefined
}

/** The registration APIs `register` needs on `ctx`, as dotted names a person reads. */
const REQUIRED_APIS: readonly (readonly [string, (context: HostContext) => unknown])[] = [
  ["ctx.agent.list", (context) => context.agent?.list],
  ["ctx.agent.transform", (context) => context.agent?.transform],
  ["ctx.agent.get", (context) => context.agent?.get],
  ["ctx.tool.transform", (context) => context.tool?.transform],
  ["ctx.session.get", (context) => context.session?.get],
  ["ctx.permission.assert", (context) => context.permission?.assert],
  ["ctx.permission.hook", (context) => context.permission?.hook],
  ["ctx.rpc.register", (context) => context.rpc?.register],
]

/** The required registration APIs missing from `context`, in stable order. */
export function missingHostApis(context: HostContext): readonly string[] {
  const missing: string[] = []
  if (typeof context.app?.version !== "string" || context.app.version.trim() === "") missing.push("ctx.app.version")
  // A version-only stub may ask for the host-test state without pretending to be a full registration context.
  const registrationPresent = context.agent !== undefined || context.tool !== undefined || context.session !== undefined || context.permission !== undefined || context.rpc !== undefined
  if (!registrationPresent) return missing
  for (const [name, read] of REQUIRED_APIS) {
    if (typeof read(context) !== "function") missing.push(name)
  }
  return missing
}

/** The truthful host-test state: tested only when the running release is in the manifest's proven list. */
export function hostTestStatus(context: HostContext, manifest: Manifest): HostTestStatus {
  const version = typeof context.app?.version === "string" && context.app.version.trim() !== "" ? context.app.version : "unknown"
  const range = manifest.plugin.host.opencode
  const testedOn = [...manifest.plugin.host.tested]
  const tested = testedOn.some((release) => release === version)
  const note = tested
    ? undefined
    : version === range
      ? `OpenCode ${version} is the supported target for ${manifest.plugin.name}, and has not been recorded as tested yet.`
      : `OpenCode ${version} is untested with ${manifest.plugin.name}; supported target ${range}, tested releases: ${testedOn.length === 0 ? "none" : testedOn.join(", ")}.`
  return { version, range, testedOn, tested, ...(note === undefined ? {} : { note }) }
}

/**
 * Check the required APIs and start on any version. A release outside `tested` returns `tested: false` with a warning
 * note; only a missing required API refuses, and the refusal names every missing API.
 */
export function assertHost(context: HostContext, manifest: Manifest): HostTestStatus {
  const missing = missingHostApis(context)
  if (missing.length > 0) {
    const list = missing.join(", ")
    throw new Error(
      `UNAVAILABLE: ${manifest.plugin.name} needs ${list}, and this OpenCode host does not provide ${missing.length === 1 ? "it" : "them"}. Next step: install an OpenCode release that provides ${list}, or update the plugin.`,
    )
  }
  return hostTestStatus(context, manifest)
}

/** Whether the running version is the exact supported beta target (kept for callers that ask the range question). */
export { hostInRange }
