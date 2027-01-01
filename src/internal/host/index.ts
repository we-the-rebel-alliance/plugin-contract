/**
 * The real embedded OpenCode 2.6.7 SDK host, owned by conformance and used by `plugin-kit`.
 *
 * T1 never invents a host context. It loads the plugin with the real `@opencode/plugin` resolver, puts it in the
 * embedded `@opencode/sdk` host, creates a session, prompts once so the SDK acquires the location's plugin instance,
 * waits for activation, and records what the plugin did through the real `ctx`: tools, the namespace, the RPC
 * registration, agent rules and permission asks. The six behaviours standard §8 lists are handled here:
 *
 * 1. activation is awaited before the first RPC (`activation.ts`);
 * 2. the embedded host never runs automations, and with `allowScheduler` a test can override that (`automation.ts`);
 * 3. `experimental.schedule` is gone; automations go through `ctx.experimental.automation.create` (`automation.ts`);
 * 4. MCP discovery sends `server/discover` first, and a 401 or 403 ends the attempt (`mcp.ts`);
 * 5. a nested Code Mode call has its own id and `codemode: true` (`codemode.ts`);
 * 6. a turn's first tool step can arrive before the turn start (`turn.ts`).
 *
 * `@opencode/sdk` and `@opencode/plugin` are devDependencies of a plugin repository (standard §3). They are imported
 * with a computed specifier at T1 time, not bundled into `dist/`: a plugin's own bundle and this package's `dist/` stay
 * free of runtime dependencies.
 */
import { fork, type ChildProcess } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { toolAction, type PermissionRule } from "../../access.ts"
import type { HostPrincipal } from "../../credentials.ts"
import { canonicalJson, readInstalledManifest, type Manifest } from "../../manifest.ts"
import type { HostRegistration } from "../../register.ts"
import { secretKinds } from "../secrets.ts"
import {
  checkSyntheticStateCredentials,
  cloneSyntheticHostOptions,
  cloneSyntheticJson,
  fixtureOptionsProblems,
  isPlainNativePromise,
  readSyntheticFixtureOption,
  normalizeSyntheticEffect,
  serializeSyntheticFixture,
  SyntheticRuntime,
  SyntheticUncertainError,
  syntheticFixtureSpec,
  type SyntheticAccountSpec,
  type SyntheticAdapterBridge,
  type SyntheticAdapterCallContext,
  type SyntheticAdapterOutcome,
  type SyntheticAsk,
  type SyntheticAskProbe,
  type SyntheticEffect,
  type SyntheticEffectInput,
  type SyntheticExpectedEffect,
  type SyntheticFetchRequest,
  type SyntheticFixtureAdapters,
  type SyntheticMcpCall,
  type SyntheticMcpCallRecord,
  type SyntheticMcpStatus,
  type SyntheticMcpTool,
  type SyntheticPromptRecord,
  type SyntheticProviderContext,
  type SyntheticProviderFixture,
  type SyntheticRequestRecord,
  type SyntheticRuntimeView,
  type SyntheticSerializedFixture,
  validateSyntheticResponseHeaders,
} from "../synthetic.ts"
import { requestActivation, waitForActivation } from "./activation.ts"
import { HostError } from "./errors.ts"

export { waitForActivation, type ActivationOptions } from "./activation.ts"
export { createCodeMode, type CodeModeHarness, type CodeModeSession, type ToolCall, type ToolCallInput, type ToolCallLike } from "./codemode.ts"
export { connectMcpServer, mcpAddress, type McpConnection, type McpProtocol, type McpServerConfig, type McpTransport } from "./mcp.ts"
export { automationApi, createAutomation, runAutomation, type AutomationAction, type AutomationApi, type AutomationClient, type AutomationHost, type AutomationResult, type AutomationRunResult, type AutomationSpec, type AutomationTrigger, type HostKind } from "./automation.ts"
export { TurnLog, type TurnEvent } from "./turn.ts"
export { HostError } from "./errors.ts"

function ownHostOptions(raw: HostOptions): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(raw as object, "options")
  if (descriptor === undefined) return undefined
  if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) {
    throw new Error("SYNTHETIC_FIXTURE_INVALID: host options must be a data property, not a getter or setter")
  }
  return descriptor.value
}

/** The plugin definition OpenCode loads: `Plugin.define({ id, setup })`. */
export interface PluginDefinition {
  readonly id: string
  /** The conformance host may pass its trusted loader callback as a second argument; a stock host passes none. */
  setup(context: unknown, hostRegister?: HostRegistration["register"]): unknown
}

/** One tool the real context registered, as the proxy saw it. */
export interface RecordedTool {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly namespace: string
  readonly permission: string
  readonly input: unknown
  readonly output: unknown
  readonly codemode: boolean | { readonly pinned?: boolean; readonly description?: string; readonly input?: unknown; readonly output?: unknown }
}

/** The real RPC registration, as the proxy saw it. */
export interface RecordedRpc {
  readonly id: string
  readonly methods: readonly string[]
  readonly events: readonly string[]
}

/** One agent's real rules after the plugin's transforms. */
export interface RecordedAgent {
  readonly id: string
  readonly permissions: readonly PermissionRule[]
}

/** One RPC call the run made, and whether it returned or was refused. */
export interface HostCall {
  readonly method: string
  readonly ok: boolean
  /** Which door made the call; older recorded callers may omit it. */
  readonly door?: "rpc" | "tool"
}

/** One permission ask the embedded host actually prompted, and the fake answer used. */
export interface PromptedAsk {
  readonly action: string
  readonly resources: readonly string[]
  readonly decision: "approve" | "deny"
  readonly probe: SyntheticAskProbe
}

/** One raw MCP tool dispatch to the controlled mock backend. */
export interface InvokeMcpInput {
  readonly server: string
  readonly account?: string | undefined
  readonly tool: string
  readonly arguments?: Readonly<Record<string, unknown>> | undefined
  readonly sessionID?: string | undefined
  readonly rules?: readonly PermissionRule[] | undefined
  readonly askProbe?: SyntheticAskProbe | undefined
}

/** What one real-host run recorded. */
export interface HostRun {
  readonly host: "embedded-sdk"
  readonly version: string
  readonly entry?: string | undefined
  readonly definition?: PluginDefinition | undefined
  readonly namespace?: { readonly name: string; readonly description: string } | undefined
  readonly tools: readonly RecordedTool[]
  readonly rpc?: RecordedRpc | undefined
  readonly agents: readonly RecordedAgent[]
  readonly asks: readonly { readonly action: string; readonly resources: readonly string[] }[]
  /** Every RPC call the run made, in order. */
  readonly calls: readonly HostCall[]
  /** Host-asserted principal attached to the host context during this run. */
  readonly principal?: HostPrincipal | undefined
  /** A clean `HOST_UNTESTED` refusal, when the host is outside the plugin's range. */
  readonly refusal?: string | undefined
  /** Any other error `setup` threw, or the host failed with. */
  readonly failure?: string | undefined
  /** The session the host created for activation. */
  readonly sessionID?: string | undefined
  /** Synthetic provider state and measurements, when a trusted fixture was supplied. */
  readonly synthetic?: SyntheticRuntimeView | undefined
  /** The disposable data directory of an isolated worker run, when one was created. */
  readonly dataHome?: string | undefined
  /** Permission asks the embedded host actually prompted during this run. */
  readonly promptedAsks: readonly PromptedAsk[]
  /** Provider fetches refused because no trusted synthetic fixture was supplied. */
  readonly providerRefusals: readonly string[]
  /** Call one RPC method under a session; a refusal is returned, not thrown. */
  call(method: string, input: unknown, options?: { readonly sessionID?: string | undefined; readonly rules?: readonly PermissionRule[] | undefined; readonly askProbe?: SyntheticAskProbe | undefined }): Promise<RpcAnswer>
  /** Invoke a registered tool directly through Door 1 (`codemode: false`) or Door 2 (`codemode: true`). */
  invokeTool(permission: string, input: unknown, options?: { readonly sessionID?: string | undefined; readonly rules?: readonly PermissionRule[] | undefined; readonly codemode?: boolean | undefined; readonly askProbe?: SyntheticAskProbe | undefined }): Promise<RpcAnswer>
  /** Invoke one raw MCP tool against the controlled mock backend under the session's permissions. */
  invokeMcp?(input: InvokeMcpInput): Promise<RpcAnswer>
  /** A session whose rules are exactly `rules`; the plugin's own rules still apply through its agents. */
  session(rules: readonly PermissionRule[]): Promise<string>
  /**
   * Assert one action through the real `ctx.permission.assert` and answer its result: `{ ok: true }` when the host
   * allowed it, or `{ ok: false, code, message }` with the contract code (`PERMISSION_DENIED` for the host's deny and
   * rejection, `UNAVAILABLE` for anything unrecognised). It never throws, so a check can bound its own wait.
   */
  assert(input: { readonly sessionID: string; readonly action: string; readonly resources?: readonly string[] | undefined; readonly askProbe?: SyntheticAskProbe | undefined }): Promise<AssertResult>
  close(): Promise<void>
}

/** One RPC answer or refusal, with the contract code the host reported. */
export type RpcAnswer =
  | { readonly ok: true; readonly output: unknown }
  | { readonly ok: false; readonly code: string; readonly message: string }

/** What one permission assert answered: allowed, or refused with a contract code and the host's line. */
export type AssertResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: string; readonly message: string }

/** The host's own denials: a deny rule and a rejected ask carry no contract code, only the host's tag. */
const HOST_DENIALS = new Set(["Permission.BlockedError", "Permission.DeclinedError", "Permission.CorrectedError"])

/** The code an error object carries itself: its `data.code`, then its `code`, when either is a non-empty string. */
function reportedCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined
  const held = error as { readonly data?: { readonly code?: unknown } | undefined; readonly code?: unknown }
  const data = held.data?.code
  if (typeof data === "string" && data !== "") return data
  return typeof held.code === "string" && held.code !== "" ? held.code : undefined
}

/** The code `error` maps to: its own, a message in the contract's form, the host's deny, or `UNAVAILABLE`. */
function codeOf(error: unknown): string {
  const reported = reportedCode(error)
  if (reported !== undefined) return reported
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : ""
  const leading = /^([A-Z][A-Z0-9_]*): /.exec(message)?.[1]
  if (leading !== undefined) return leading
  for (const holder of [error, typeof error === "object" && error !== null ? (error as { readonly error?: unknown }).error : undefined]) {
    const tag = typeof holder === "object" && holder !== null ? (holder as { readonly _tag?: unknown })._tag : undefined
    if (typeof tag === "string" && HOST_DENIALS.has(tag)) return "PERMISSION_DENIED"
  }
  return "UNAVAILABLE"
}

/** The one failure shape, with the host's own line: a secret is named by kind and never printed, and a long line is cut. */
export function assertFailure(error: unknown): AssertResult {
  const raw = error instanceof Error ? error.message : String(error)
  const secrets = secretKinds(raw)
  const message = secrets.length === 0 ? raw.slice(0, 300) : `the host's error held a secret (${secrets.join(", ")}), which the kit did not print`
  return { ok: false, code: codeOf(error), message }
}

/** What `createHost` needs. */
export interface HostOptions {
  /** The plugin directory on disk. */
  readonly directory: string
  /** Optional entry file relative to `directory` (for example `dist/plugin.js` when `dist/index.js` is a lazy stub). */
  readonly entry?: string | undefined
  readonly version: string
  readonly pluginId: string
  /** The plugin's options, as a person's configuration would give them. */
  readonly options?: Readonly<Record<string, unknown>> | undefined
  /** The rules of the activation session. Default: none, so the agent's rules decide. */
  readonly sessionRules?: readonly PermissionRule[] | undefined
  /** The agent the activation session names. Default: `build`. */
  readonly agent?: string | undefined
  /** OpenCode `policies` statements configured on the embedded host. */
  readonly policies?: readonly { readonly action: string; readonly resource: string; readonly effect: "allow" | "deny" }[] | undefined
  /** Host-asserted principal attached to `ctx.principal`. Default: conformance agent + person principal. */
  readonly principal?: HostPrincipal | null | undefined
  /** The installed manifest, used to classify raw MCP mock tools; never executed. */
  readonly manifest?: Manifest | undefined
  /** A trusted synthetic provider fixture created by `syntheticProviderFixture`; plain objects are refused. */
  readonly fixture?: SyntheticProviderFixture | undefined
  readonly timeoutMs?: number | undefined
}

const SDK = ["@opencode", "sdk"].join("/")
const PLUGIN_HOST = ["@opencode", "plugin", "host"].join("/")

/** A runtime module loaded from the plugin repository's devDependencies, or undefined when it is absent. */
async function load<T>(specifier: string): Promise<T | undefined> {
  try {
    return (await import(specifier)) as T
  } catch {
    return undefined
  }
}

interface SdkModule {
  readonly OpenCode: { create(options: Record<string, unknown>): Promise<SdkHost> }
}

interface SdkHost {
  readonly sessions: {
    create(input: Record<string, unknown>): Promise<{ readonly id: string }>
    prompt(input: Record<string, unknown>): Promise<unknown>
  }
  readonly plugin: { list(input: Record<string, unknown>): Promise<{ readonly data: readonly { readonly id?: string; readonly state?: { readonly status?: string; readonly error?: string } }[] }> }
  readonly agent: { list(input: Record<string, unknown>): Promise<{ readonly data: readonly { readonly id: string; readonly permissions: readonly PermissionRule[] }[] }> }
  readonly rpc: { call(input: Record<string, unknown>): Promise<{ readonly output?: unknown }> }
  readonly permission?: {
    list(input: { readonly sessionID: string }): Promise<unknown>
    reply(input: { readonly sessionID: string; readonly requestID: string; readonly decision: "once" | "always" | "reject"; readonly message?: string | undefined }): Promise<unknown>
  } | undefined
  close(): Promise<void>
}

interface PluginHostModule {
  resolve(input: { readonly directory: string }): { readonly server?: string | undefined }
  load(entrypoint: string): Promise<unknown>
}

/** The entry the real OpenCode resolver names, or an explicit `overrideEntry` inside `directory` for lazy-split plugins. */
export async function pluginEntry(directory: string, overrideEntry?: string): Promise<{ readonly entry: string; readonly module: unknown }> {
  const host = await load<PluginHostModule>(PLUGIN_HOST)
  if (host === undefined) throw new HostError("HOST_DEPENDENCY", "the conformance host cannot load @opencode/plugin", "install @opencode/plugin 2.6.7 as a devDependency, and run T1 again")
  if (overrideEntry !== undefined) {
    if (overrideEntry.length === 0 || overrideEntry.trim() !== overrideEntry || /[\x00-\x1f\x7f]/.test(overrideEntry) || isAbsolute(overrideEntry)) {
      throw new HostError("HOST_ENTRY", `entry "${overrideEntry}" must be a relative file path inside ${directory}`, "pass a relative path inside the plugin directory, such as dist/plugin.js")
    }
    let realDir: string
    let realTarget: string
    try {
      realDir = realpathSync(directory)
      realTarget = realpathSync(resolve(realDir, overrideEntry))
    } catch {
      throw new HostError("HOST_ENTRY", `entry "${overrideEntry}" does not exist inside ${directory}`, "build the plugin first, or pass the path to its built entry")
    }
    const rel = relative(realDir, realTarget)
    if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new HostError("HOST_ENTRY", `entry "${overrideEntry}" must resolve to a file inside ${directory}`, "pass a relative path inside the plugin directory, such as dist/plugin.js")
    }
    if (!statSync(realTarget).isFile()) {
      throw new HostError("HOST_ENTRY", `entry "${overrideEntry}" is not a regular file at ${realTarget}`, "build the plugin first, or pass the path to its built entry file")
    }
    return { entry: realTarget, module: await host.load(realTarget) }
  }
  const resolved = host.resolve({ directory })
  if (resolved.server === undefined) throw new HostError("HOST_ENTRY", `${directory} has no server entry: package.json maps no ./server or ., and there is no index file`, "add an exports[\"./server\"] entry or an index.js to the plugin")
  return { entry: resolved.server, module: await host.load(resolved.server) }
}

/** The plugin definition a loaded module exports. */
export function definitionOf(module: unknown): PluginDefinition | undefined {
  if (module === null || typeof module !== "object") return undefined
  const record = module as Record<string, unknown>
  const candidate = record["default"] ?? record["plugin"]
  if (candidate === null || typeof candidate !== "object") return undefined
  const definition = candidate as Record<string, unknown>
  if (typeof definition["id"] !== "string" || typeof definition["setup"] !== "function") return undefined
  return definition as unknown as PluginDefinition
}

/** URLs the embedded SDK itself fetches at startup (model catalogue, config and local model server probes), never plugin traffic. */
function isEmbeddedSdkFetch(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.hostname === "opencode.ai" || parsed.hostname.endsWith(".opencode.ai")) return true
    if ((parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") && (parsed.port === "1234" || parsed.port === "11434" || parsed.port === "8000")) return true
  } catch {
    // Not a URL: a plugin call the guard reports normally.
  }
  return false
}

/** The tools the real context registered, from the editor the plugin's transform saw. */
function toolOf(registration: Record<string, unknown>, namespace: string): RecordedTool {
  const options = (registration["options"] ?? {}) as Record<string, unknown>
  const codemode = options["codemode"]
  return {
    id: `${namespace}_${String(registration["name"] ?? "")}`,
    name: String(registration["name"] ?? ""),
    description: String(registration["description"] ?? ""),
    namespace: typeof options["namespace"] === "string" ? options["namespace"] : namespace,
    permission: typeof options["permission"] === "string" ? options["permission"] : "",
    input: registration["input"],
    output: registration["output"],
    codemode: (typeof codemode === "boolean" || (codemode !== null && typeof codemode === "object") ? codemode : false) as RecordedTool["codemode"],
  }
}

/**
 * Run the plugin in the real host inside the disposable worker and record what it registered. The worker entry owns
 * all process-wide state (environment credentials and the fetch/network guards), installs them before importing the
 * plugin, and restores them on every exit path; the parent process never mutates its own globals.
 */
export async function createHostCore(options: HostOptions, synthetic?: SyntheticRuntime): Promise<HostRun> {
  const providerRefusals: string[] = []
  const restoredEnv = new Map<string, string | undefined>()
  let safeHostOptions: Record<string, unknown> | undefined
  try {
    const hostOptions = ownHostOptions(options)
    if (hostOptions !== undefined) safeHostOptions = cloneSyntheticHostOptions(hostOptions)
  } catch (error) {
    return emptyRun(options, undefined, error instanceof Error ? error.message : String(error))
  }
  let installedManifest: Manifest | undefined
  if (synthetic !== undefined || safeHostOptions !== undefined) {
    const installed = installedManifestForHostOptions(options)
    if (!installed.ok) return emptyRun(options, undefined, installed.failure)
    installedManifest = installed.manifest
    const optionProblems = installedOptionProblems(installedManifest, synthetic, safeHostOptions)
    if (optionProblems.length > 0) {
      return emptyRun(options, undefined, `SYNTHETIC_FIXTURE_INVALID: the synthetic fixture's effective plugin options do not match capabilities.options: ${optionProblems.join("; ")}. Next step: pass fixture options that satisfy the plugin's options schema.`)
    }
  }
  const hostManifest = installedManifest ?? options.manifest
  if (synthetic !== undefined) {
    for (const account of synthetic.accounts) {
      if (account.credential === undefined || account.profile === undefined) continue
      const descriptor = account.profile["credential"]
      if (typeof descriptor !== "object" || descriptor === null || Array.isArray(descriptor)) continue
      const kind = (descriptor as Record<string, unknown>)["kind"]
      const name = (descriptor as Record<string, unknown>)["name"]
      if (kind !== "env" || typeof name !== "string" || !/^[A-Z_][A-Z0-9_]*$/.test(name)) continue
      if (!restoredEnv.has(name)) restoredEnv.set(name, process.env[name])
      process.env[name] = account.credential
    }
  }
  const originalFetch = globalThis.fetch
  const fetchWrapper = ((input: unknown, init?: RequestInit) => {
    const target = input instanceof Request ? input.url : input instanceof URL ? input.href : String(input)
    if (isEmbeddedSdkFetch(target)) {
      // The embedded SDK refreshes its model catalogue and probes a few local model servers in the background. The
      // conformance run neither reaches the network nor charges those probes to the plugin; a fast 404 stops its
      // retry loop without changing what the plugin's own provider calls do.
      return Promise.resolve(
        new Response(JSON.stringify({ error: "models catalog and local model probes are unavailable under conformance" }), {
          status: 404,
          headers: { "content-type": "application/json" },
        }),
      )
    }
    if (synthetic !== undefined) return synthetic.handleFetch(input, init)
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase()
    providerRefusals.push(`${method} ${target}`)
    return Promise.reject(
      new Error(
        `UNAVAILABLE: ${options.pluginId} attempted provider fetch ${method} ${target} during conformance without a trusted synthetic provider fixture. Next step: pass syntheticProviderFixture(...) to runConformance/t1 from the plugin's own test; plugin-kit never imports a fixture path.`,
      ),
    )
  }) as typeof fetch
  globalThis.fetch = fetchWrapper
  const restoreHostState = (): void => {
    globalThis.fetch = originalFetch
    for (const [name, original] of restoredEnv) {
      if (original === undefined) delete process.env[name]
      else process.env[name] = original
    }
    restoredEnv.clear()
  }
  const failRun = (entry: string | undefined, failure: string): HostRun => {
    restoreHostState()
    return emptyRun(options, entry, failure)
  }

  let loaded: { readonly entry: string; readonly module: unknown }
  try {
    loaded = await pluginEntry(options.directory, options.entry)
  } catch (cause) {
    return failRun(undefined, cause instanceof Error ? cause.message : String(cause))
  }
  const definition = definitionOf(loaded.module)
  if (definition === undefined) {
    return failRun(loaded.entry, `the server entry exports no Plugin.define({ id, setup }) value`)
  }
  const sdk = await load<SdkModule>(SDK)
  if (sdk === undefined) {
    return failRun(loaded.entry, "the conformance host cannot load @opencode/sdk 2.6.7")
  }

  const tools: RecordedTool[] = []
  const toolExecutors = new Map<string, (input: unknown, context: Record<string, unknown>) => Promise<unknown>>()
  let namespace: { name: string; description: string } | undefined
  let rpc: RecordedRpc | undefined
  let assertAction: ((input: { sessionID: string; action: string; resources: readonly string[] }) => Promise<void>) | undefined
  const asks: { action: string; resources: readonly string[] }[] = []
  const promptedAsks: PromptedAsk[] = []
  const calls: HostCall[] = []
  let setupError: string | undefined
  let setupDone = false
  let pluginOptions: Readonly<Record<string, unknown>> = { ...(synthetic?.options ?? {}), ...(safeHostOptions ?? {}) }
  if (synthetic !== undefined && synthetic.accounts.length > 0 && hostManifest?.accounts !== undefined) {
    pluginOptions = {
      ...pluginOptions,
      accounts: Object.fromEntries(synthetic.accounts.map((account) => [account.alias, account.profile ?? {}])),
    }
  }
  const hostPrincipal: HostPrincipal | undefined =
    options.principal === null
      ? undefined
      : options.principal ?? {
          actor: { kind: "agent", id: options.agent ?? "build" },
          onBehalfOf: { kind: "person", id: "acc_conformance_host" },
        }

  // The conformance host is the trusted loader here: it owns the execution journal, authority resolver and invocation
  // authenticator, and injects only its registrar callback into plugin setup. The plugin setup never mints authority.
  // Load the engine lazily so importing the kit on a non-host command never loads the SQLite execution journal.
  const [{ createHostExecution, openExecutionJournal }, { createHostRegistration }] = await Promise.all([
    import("../../execution.ts"),
    import("../../register.ts"),
  ])
  const executionDirectory = mkdtempSync(join(tmpdir(), "plugin-contract-host-execution-"))
  const executionJournal = openExecutionJournal({ path: join(executionDirectory, "execution.sqlite") })
  const hostExecution = createHostExecution({
    journal: executionJournal,
    authorize(request) {
      if (hostPrincipal === undefined) return undefined
      return {
        operationId: `op:conformance:${request.plugin}:${request.method}:${request.planId ?? request.account}`,
        package: request.package,
        principal: hostPrincipal,
        credential: `credential:${request.account}`,
        policyVersion: "policy:conformance:1",
        authority: { grantRev: 1, scope: "conformance" },
        authorityExpiresAt: 4_102_444_800_000,
        targets: { package: request.package, plugin: request.plugin, account: request.account, resource: request.action ?? "plugin" },
      }
    },
  })
  const conformanceAgent = options.agent ?? "build"
  const hostRegistration = createHostRegistration({
    execution: hostExecution,
    authenticateInvocation(request) {
      return {
        sessionID: request.claimedSessionID,
        agent: conformanceAgent,
        consumer: conformanceAgent,
        messageID: "msg_conformance_rpc",
      }
    },
  })
  let executionClosed = false
  const cleanupExecution = () => {
    if (executionClosed) return
    executionClosed = true
    try {
      executionJournal.close()
    } catch {
      // The journal is disposable; the temp directory cleanup below is what the worker guarantees.
    }
    try {
      rmSync(executionDirectory, { recursive: true, force: true })
    } catch {
      // A leftover per-run temporary directory does not change the conformance answer.
    }
  }

  let host!: SdkHost
  const wrapper: PluginDefinition = {
    id: definition.id,
    async setup(context) {
      const real = context as Record<string, unknown>
      const toolDomain = real["tool"] as { transform(callback: (editor: unknown) => void): Promise<unknown> }
      const permission = real["permission"] as { assert(input: { action: string; resources?: readonly string[] }): Promise<void> }
      const rpcDomain = real["rpc"] as { register(registration: Record<string, unknown>, handlers: Record<string, unknown>): Promise<unknown> }
      const toolProxy = new Proxy(toolDomain, {
        get(toolTarget, field) {
          if (field === "transform") {
            return (callback: (editor: unknown) => void) =>
              toolTarget.transform((editor) => {
                const proxied = new Proxy(editor as Record<string, unknown>, {
                  get(editorTarget, editorField) {
                    if (editorField === "namespace") {
                      return (value: { name: string; description: string }) => {
                        namespace = value
                        return (editorTarget["namespace"] as (value: unknown) => unknown)(value)
                      }
                    }
                    if (editorField === "add") {
                      return (registration: Record<string, unknown>) => {
                        const recorded = toolOf(registration, namespace?.name ?? definition.id)
                        const at = tools.findIndex((tool) => tool.permission === recorded.permission)
                        if (at === -1) tools.push(recorded)
                        else tools[at] = recorded
                        if (typeof registration["execute"] === "function" && recorded.permission !== "") {
                          toolExecutors.set(recorded.permission, registration["execute"] as (input: unknown, context: Record<string, unknown>) => Promise<unknown>)
                        }
                        return (editorTarget["add"] as (value: unknown) => unknown)(registration)
                      }
                    }
                    const value = Reflect.get(editorTarget, editorField)
                    return typeof value === "function" ? value.bind(editorTarget) : value
                  },
                })
                return callback(proxied)
              })
          }
          const value = Reflect.get(toolTarget, field)
          return typeof value === "function" ? value.bind(toolTarget) : value
        },
      })
      const rpcProxy = new Proxy(rpcDomain, {
        get(rpcTarget, field) {
          if (field === "register") {
            return (registration: Record<string, unknown>, handlers: Record<string, unknown>) => {
              rpc = {
                id: String(registration["id"] ?? ""),
                methods: Object.keys((registration["methods"] ?? {}) as Record<string, unknown>),
                events: Object.keys((registration["events"] ?? {}) as Record<string, unknown>),
              }
              return rpcTarget.register(registration, handlers)
            }
          }
          const value = Reflect.get(rpcTarget, field)
          return typeof value === "function" ? value.bind(rpcTarget) : value
        },
      })
      const permissionProxy = new Proxy(permission, {
        get(permissionTarget, field) {
          if (field === "assert") {
            return async (input: { action: string; resources?: readonly string[] }) => {
              asks.push({ action: input.action, resources: input.resources ?? [] })
              return permissionTarget.assert(input)
            }
          }
          const value = Reflect.get(permissionTarget, field)
          return typeof value === "function" ? value.bind(permissionTarget) : value
        },
      })
      assertAction = (input) => (permissionProxy as { assert(value: { sessionID: string; action: string; resources: readonly string[] }): Promise<void> }).assert(input)
      const realIntegration = real["integration"] as Record<string, unknown> | undefined
      const connection = {
        active: async (integrationID: string) => synthetic?.integrationActive(integrationID),
        resolve: async (connectionValue: unknown) => synthetic?.integrationResolve(connectionValue),
        status: async () => undefined,
      }
      const integrationProxy =
        realIntegration === undefined
          ? { connection }
          : new Proxy(realIntegration, {
              get(target, field) {
                if (field === "connection") return connection
                const value = Reflect.get(target, field)
                return typeof value === "function" ? value.bind(target) : value
              },
            })
      const realMcp = real["mcp"] as Record<string, unknown> | undefined
      // Never forward remote MCP server configs to the embedded SDK: conformance loads no vendor MCP server and must
      // not dial one. The recorded configs answer ctx.mcp.list() and feed the controlled mock backend when supplied.
      const registeredMcpServers = synthetic?.mcpServers ?? new Map<string, unknown>()
      const mcpList = () =>
        synthetic !== undefined
          ? { location: { directory: options.directory }, data: synthetic.mcpList().data }
          : { data: [...registeredMcpServers.entries()].map(([name, config]) => ({ name, integrationID: name, config })) }
      const mcpProxy =
        realMcp !== undefined
          ? new Proxy(realMcp, {
              get(target, field) {
                if (field === "transform") {
                  return async (callback: (editor: unknown) => void) => {
                    const added = new Set<string>()
                    const editor = {
                      list: () => [...registeredMcpServers.entries()],
                      get: (name: string) => registeredMcpServers.get(name),
                      set: (name: string, config: unknown) => {
                        registeredMcpServers.set(name, config)
                        added.add(name)
                      },
                      update: (name: string, update: (config: Record<string, unknown>) => void) => {
                        const existing = registeredMcpServers.get(name)
                        if (existing === undefined) return
                        const copy = structuredClone(existing) as Record<string, unknown>
                        update(copy)
                        registeredMcpServers.set(name, copy)
                      },
                      remove: (name: string) => {
                        registeredMcpServers.delete(name)
                        added.delete(name)
                      },
                    }
                    await callback(editor)
                    return {
                      dispose: async () => {
                        for (const name of added) registeredMcpServers.delete(name)
                      },
                    }
                  }
                }
                if (field === "list") return async () => mcpList()
                if (field === "reload") return async () => undefined
                const value = Reflect.get(target, field)
                return typeof value === "function" ? value.bind(target) : value
              },
            })
          : undefined
      const proxy = new Proxy(real, {
        get(target, property) {
          if (property === "options") return pluginOptions
          if (property === "principal" && hostPrincipal !== undefined) return hostPrincipal
          if (property === "tool") return toolProxy
          if (property === "rpc") return rpcProxy
          if (property === "permission") return permissionProxy
          if (property === "integration") return integrationProxy
          if (property === "mcp" && mcpProxy !== undefined) return mcpProxy
          return Reflect.get(target, property)
        },
      })
      try {
        const cleanup = await definition.setup(proxy, hostRegistration.register)
        if (typeof cleanup === "function") return cleanup
        return undefined
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause)
        const secrets = secretKinds(message)
        setupError = secrets.length === 0 ? message.slice(0, 300) : `the plugin's setup error held a secret (${secrets.join(", ")}), which the kit did not print`
        throw cause
      } finally {
        setupDone = true
      }
    },
  }

  try {
    host = await sdk.OpenCode.create({
      plugins: [wrapper],
      config: {
        directory: options.directory,
        ...(options.policies === undefined ? {} : { content: JSON.stringify({ policies: options.policies }) }),
      },
      app: { name: "opencode", version: options.version },
      log: { level: "error", emit: () => undefined },
    })
  } catch (cause) {
    cleanupExecution()
    return failRun(loaded.entry, `the embedded OpenCode host did not start: ${cause instanceof Error ? cause.message : String(cause)}`)
  }
  let sessionID: string | undefined
  try {
    const session = await host.sessions.create({
      location: { directory: options.directory },
      agent: options.agent ?? "build",
      permissions: options.sessionRules ?? [],
    })
    sessionID = session.id
    // A prompt is what makes the SDK acquire the session's plugin instance, without resuming a model turn.
    await requestActivation(host, session.id)
    await waitForActivation({
      isActive: () => setupDone || setupError !== undefined,
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    })
    // The plugin list is the host's own answer; wait for it too when it is available.
    await waitForActivation({
      isActive: async () => {
        const list = await host.plugin.list({ location: { directory: options.directory } }).catch(() => undefined)
        return list?.data.some((entry) => entry.id === definition.id) ?? false
      },
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    }).catch(() => undefined)
  } catch (cause) {
    setupError ??= cause instanceof Error ? cause.message : String(cause)
  }

  const agents = sessionID === undefined ? [] : (await host.agent.list({ location: { directory: options.directory } }).catch(() => ({ data: [] }))).data.map((agent) => ({ id: agent.id, permissions: agent.permissions }))
  const refusal = setupError !== undefined && setupError.startsWith("HOST_UNTESTED:") ? setupError : undefined
  const failure = setupError !== undefined && refusal === undefined ? setupError : undefined

  const withRuntime = async <T>(method: string | undefined, account: string | undefined, action: () => Promise<T>): Promise<T> => {
    if (synthetic === undefined) return action()
    synthetic.beginCall(method, account)
    try {
      return await action()
    } finally {
      synthetic.endCall()
    }
  }
  const withAskResponses = async <T>(askSessionID: string | undefined, probe: SyntheticAskProbe | undefined, action: () => Promise<T>): Promise<T> => {
    const permissions = host.permission
    if (permissions === undefined || askSessionID === undefined || askSessionID === "") return action()
    let done = false
    const seen = new Set<string>()
    const loop = (async () => {
      while (!done) {
        let listed: unknown
        try {
          listed = await permissions.list({ sessionID: askSessionID })
        } catch {
          break
        }
        const rows = Array.isArray(listed)
          ? listed
          : typeof listed === "object" && listed !== null && Array.isArray((listed as { data?: unknown }).data)
            ? ((listed as { data: unknown[] }).data)
            : []
        for (const raw of rows) {
          if (typeof raw !== "object" || raw === null) continue
          const request = raw as { readonly id?: unknown; readonly action?: unknown; readonly resources?: unknown }
          if (typeof request.id !== "string" || seen.has(request.id)) continue
          seen.add(request.id)
          const actionName = typeof request.action === "string" ? request.action : ""
          const resources = Array.isArray(request.resources) ? request.resources.filter((item): item is string => typeof item === "string") : []
          const effectiveProbe = probe ?? "normal"
          let decision: "approve" | "deny"
          if (synthetic !== undefined) decision = await synthetic.decideAsk({ action: actionName, resources }, effectiveProbe)
          else decision = effectiveProbe === "approval" || effectiveProbe === "repeat" || effectiveProbe === "uncertain" ? "approve" : "deny"
          promptedAsks.push({ action: actionName, resources, decision, probe: effectiveProbe })
          try {
            await permissions.reply({
              sessionID: askSessionID,
              requestID: request.id,
              decision: decision === "approve" ? "once" : "reject",
              ...(decision === "deny" ? { message: "The synthetic conformance fixture denied this ask." } : {}),
            })
          } catch {
            // The prompt may already have been removed; the call's own result decides the check.
          }
        }
        if (!done) await new Promise((resolve) => setTimeout(resolve, 2))
      }
    })()
    try {
      return await action()
    } finally {
      done = true
      await loop.catch(() => undefined)
    }
  }
  const accountOfInput = (input: unknown): string | undefined => {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined
    const account = (input as Record<string, unknown>)["account"]
    return typeof account === "string" ? account : undefined
  }

  let closed = false
  return {
    host: "embedded-sdk",
    version: options.version,
    entry: loaded.entry,
    definition,
    ...(namespace === undefined ? {} : { namespace }),
    tools,
    ...(rpc === undefined ? {} : { rpc }),
    agents,
    asks,
    promptedAsks,
    providerRefusals,
    calls,
    ...(synthetic === undefined ? {} : { synthetic }),
    ...(hostPrincipal === undefined ? {} : { principal: hostPrincipal }),
    ...(refusal === undefined ? {} : { refusal }),
    ...(failure === undefined ? {} : { failure }),
    ...(sessionID === undefined ? {} : { sessionID }),
    async call(method, input, callOptions = {}) {
      const id = callOptions.sessionID ?? (await host.sessions.create({ location: { directory: options.directory }, agent: options.agent ?? "build", permissions: callOptions.rules ?? [] })).id
      try {
        const answer = await withRuntime(method, accountOfInput(input), () =>
          withAskResponses(id, callOptions.askProbe, () =>
            host.rpc.call({ rpcID: definition.id, method, input: { sessionID: id, input }, location: { directory: options.directory } }),
          ),
        )
        calls.push({ method, ok: true, door: "rpc" })
        return { ok: true, output: answer?.output }
      } catch (cause) {
        const error = cause as { type?: string; message?: string; data?: { code?: string } }
        const code = error.data?.code ?? error.type ?? "UNAVAILABLE"
        calls.push({ method, ok: false, door: "rpc" })
        return { ok: false, code, message: error.message ?? String(cause) }
      }
    },
    async invokeTool(permission, input, invokeOptions = {}) {
      const executor = toolExecutors.get(permission)
      if (executor === undefined) {
        return { ok: false, code: "UNAVAILABLE", message: `no tool executor registered for ${permission}` }
      }
      const id = invokeOptions.sessionID ?? (await host.sessions.create({ location: { directory: options.directory }, agent: options.agent ?? "build", permissions: invokeOptions.rules ?? [] })).id
      const method = permission.startsWith(`${definition.id}.`) ? permission.slice(definition.id.length + 1) : permission
      try {
        const raw = await withRuntime(method, accountOfInput(input), () =>
          withAskResponses(id, invokeOptions.askProbe, () =>
            executor(input, {
              sessionID: id,
              agent: options.agent ?? "build",
              messageID: "msg_conformance_tool",
              id: `call_conformance_${Date.now()}`,
              signal: new AbortController().signal,
              codemode: invokeOptions.codemode ?? false,
              progress: async () => undefined,
            }),
          ),
        )
        const output = raw !== null && typeof raw === "object" && "output" in raw ? (raw as { output: unknown }).output : raw
        calls.push({ method, ok: true, door: "tool" })
        return { ok: true, output }
      } catch (cause) {
        const failure = assertFailure(cause)
        calls.push({ method, ok: false, door: "tool" })
        return { ok: false, code: failure.ok ? "UNAVAILABLE" : failure.code, message: failure.ok ? "" : failure.message }
      }
    },
    async invokeMcp(input) {
      if (synthetic === undefined || !synthetic.hasMcpBackend) {
        return { ok: false, code: "UNAVAILABLE", message: "no controlled mock MCP backend was supplied in the synthetic provider fixture" }
      }
      const id = input.sessionID ?? (await host.sessions.create({ location: { directory: options.directory }, agent: options.agent ?? "build", permissions: input.rules ?? [] })).id
      const toolSpec = synthetic.mcpTools.find((tool) => tool.name === input.tool)
      if (assertAction === undefined) {
        return { ok: false, code: "UNAVAILABLE", message: "the plugin never reached setup, so the mock MCP path has no permission domain" }
      }
      // The mock host dispatch uses the actual host permission rule evaluation (`ctx.permission.assert` against the
      // agent and session rules), never a manifest lookup that manufactures a denial for the probe.
      const action = toolAction(input.server, input.tool)
      try {
        const assert = assertAction
        await withRuntime(`mcp:${input.tool}`, input.account, () =>
          withAskResponses(id, input.askProbe, () => assert({ sessionID: id, action, resources: ["*"] })),
        )
      } catch (error) {
        const failed = assertFailure(error)
        return { ok: false, code: failed.ok ? "UNAVAILABLE" : failed.code, message: failed.ok ? "" : failed.message }
      }
      try {
        const args = input.arguments ?? toolSpec?.arguments ?? {}
        const output = await withRuntime(`mcp:${input.tool}`, input.account, () =>
          synthetic.invokeMcp({
            server: input.server,
            ...(input.account === undefined ? {} : { account: input.account }),
            tool: input.tool,
            arguments: args,
          }),
        )
        return { ok: true, output }
      } catch (error) {
        const failed = assertFailure(error)
        return { ok: false, code: failed.ok ? "UNAVAILABLE" : failed.code, message: failed.ok ? "" : failed.message }
      }
    },
    async session(rules) {
      const created = await host.sessions.create({ location: { directory: options.directory }, agent: options.agent ?? "build", permissions: rules })
      return created.id
    },
    async assert(input) {
      if (assertAction === undefined) return { ok: false, code: "UNAVAILABLE", message: "the plugin never reached setup, so this run has no permission domain" }
      try {
        const assert = assertAction
        await withRuntime(input.action, undefined, () =>
          withAskResponses(input.sessionID, input.askProbe, () => assert({ sessionID: input.sessionID, action: input.action, resources: input.resources ?? ["*"] })),
        )
        return { ok: true }
      } catch (error) {
        return assertFailure(error)
      }
    },
    async close() {
      if (closed) return
      closed = true
      restoreHostState()
      try {
        await host.close().catch(() => undefined)
      } finally {
        cleanupExecution()
      }
    },
  }
}

/** Serializable synthetic state and measurements updated after every isolated worker command. */
export interface SyntheticWorkerSnapshot {
  readonly plugin: string
  readonly accounts: readonly SyntheticAccountSpec[]
  readonly options: Readonly<Record<string, unknown>>
  readonly inputs: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  readonly expectedEffects: Readonly<Record<string, SyntheticExpectedEffect>>
  readonly mcpStatus: Readonly<Record<string, SyntheticMcpStatus>>
  readonly state: Record<string, unknown>
  readonly effects: readonly SyntheticEffect[]
  readonly requests: readonly SyntheticRequestRecord[]
  readonly prompts: readonly SyntheticPromptRecord[]
  readonly mcpCalls: readonly SyntheticMcpCallRecord[]
  readonly providerErrors: readonly string[]
  readonly mcpTools: readonly SyntheticMcpTool[]
  readonly hasMcpBackend: boolean
}

/** The parent-side snapshot of one isolated host worker. */
export interface HostWorkerSnapshot {
  readonly host: "embedded-sdk"
  readonly version: string
  readonly entry?: string | undefined
  readonly definitionId?: string | undefined
  readonly namespace?: { readonly name: string; readonly description: string } | undefined
  readonly tools: readonly RecordedTool[]
  readonly rpc?: RecordedRpc | undefined
  readonly agents: readonly RecordedAgent[]
  readonly asks: readonly { readonly action: string; readonly resources: readonly string[] }[]
  readonly calls: readonly HostCall[]
  readonly principal?: HostPrincipal | undefined
  readonly refusal?: string | undefined
  readonly failure?: string | undefined
  readonly sessionID?: string | undefined
  readonly promptedAsks: readonly PromptedAsk[]
  readonly providerRefusals: readonly string[]
  readonly synthetic?: SyntheticWorkerSnapshot | undefined
}

export interface HostWorkerInit {
  readonly options: Omit<HostOptions, "fixture">
  readonly synthetic?: SyntheticSerializedFixture | undefined
}

/** Find the package root from a module path in either src/ (tests) or dist/ (shipped). */
function packageRootOf(file: string): string {
  let current = dirname(file)
  for (;;) {
    if (existsSync(join(current, "package.json"))) return current
    const up = dirname(current)
    if (up === current) throw new HostError("HOST_WORKER", "the conformance host cannot locate its worker entry", "reinstall plugin-contract with its dist directory")
    current = up
  }
}

function workerEntryPath(): string {
  const current = fileURLToPath(import.meta.url)
  const root = packageRootOf(current)
  // Decide by the module's path inside its own package, not by any ancestor directory named src: a packed bundle may
  // live under /workspace/src/... while still running from dist/.
  const inSource = relative(root, current).split(sep)[0] === "src"
  const entry = inSource ? join(root, "src", "internal", "host", "worker-entry.ts") : join(root, "dist", "internal", "host", "worker-entry.js")
  if (!existsSync(entry)) throw new HostError("HOST_WORKER", `the conformance host worker entry is missing at ${entry}`, "build plugin-contract with its worker entry")
  return entry
}

/** A dedicated empty workspace for one disposable worker: HOME, temp and XDG roots are never shared with the parent. */
interface WorkerWorkspace {
  readonly root: string
  readonly home: string
  readonly tmp: string
  readonly data: string
  readonly config: string
  readonly cache: string
  readonly state: string
}

function createWorkerWorkspace(): WorkerWorkspace {
  const root = mkdtempSync(join(tmpdir(), "plugin-contract-host-"))
  const home = join(root, "home")
  const tmp = join(root, "tmp")
  const data = join(root, "data")
  const config = join(root, "config")
  const cache = join(root, "cache")
  const state = join(root, "state")
  for (const directory of [home, tmp, data, config, cache, state]) mkdirSync(directory, { recursive: true, mode: 0o700 })
  return { root, home, tmp, data, config, cache, state }
}

/** The minimal worker environment allowlist: no NODE_OPTIONS, proxy variables, tokens or parent HOME/TMP paths. */
function workerEnvironment(workspace: WorkerWorkspace): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const key of ["PATH", "LANG", "LC_ALL", "SystemRoot", "SYSTEMROOT", "ComSpec", "PATHEXT"] as const) {
    const value = process.env[key]
    if (value !== undefined) env[key] = value
  }
  env["HOME"] = workspace.home
  env["TMPDIR"] = workspace.tmp
  env["TMP"] = workspace.tmp
  env["TEMP"] = workspace.tmp
  env["XDG_DATA_HOME"] = workspace.data
  env["XDG_CONFIG_HOME"] = workspace.config
  env["XDG_CACHE_HOME"] = workspace.cache
  env["XDG_STATE_HOME"] = workspace.state
  return env
}

/** The adapter functions stay in the parent; the worker requests each one through an explicit control message. */
async function handleAdapterRequest(
  kind: string,
  payload: unknown,
  adapters: SyntheticFixtureAdapters,
  accounts: readonly SyntheticAccountSpec[],
): Promise<unknown> {
  if (!plainPayload(payload)) throw new Error("the worker sent a malformed adapter control")
  if (kind === "ask") {
    const ask = payload["ask"] as SyntheticAsk
    if (adapters.answerAsk === undefined) return "deny"
    try {
      const returned = adapters.answerAsk(ask)
      const decision = isPlainNativePromise(returned) ? await returned : returned
      return decision === "approve" || decision === "deny" ? decision : "deny"
    } catch {
      return "deny"
    }
  }
  const callContext = payload["context"] as SyntheticAdapterCallContext
  const state = callContext.state
  const initialState = cloneSyntheticJson(state, "provider state") as Record<string, unknown>
  const effects: SyntheticEffect[] = []
  let uncertainFired = false
  const recordEffect = (input: SyntheticEffectInput): void => {
    const effect = normalizeSyntheticEffect(input, {
      method: callContext.method,
      account: callContext.account,
      accounts,
      where: "recordEffect",
    })
    effects.push(effect)
    const armed = callContext.armedUncertain
    if (armed !== undefined && (armed === "*" || armed === callContext.method)) {
      uncertainFired = true
      throw new SyntheticUncertainError()
    }
  }
  const context: SyntheticProviderContext = {
    state,
    ...(callContext.method === undefined ? {} : { method: callContext.method }),
    ...(callContext.account === undefined ? {} : { account: callContext.account }),
    credentials: callContext.credentials,
    recordEffect,
  }
  const readContextState = (): Record<string, unknown> => {
    const descriptor = Object.getOwnPropertyDescriptor(context, "state")
    if (descriptor === undefined || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
      throw new Error("SYNTHETIC_FIXTURE_INVALID: provider state must be an own data object, not an accessor. Next step: keep context.state as a plain state object.")
    }
    const raw = descriptor.value
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error("SYNTHETIC_FIXTURE_INVALID: provider state must be a plain object, not null, an array or a primitive. Next step: keep context.state as a plain state object.")
    }
    const cloned = cloneSyntheticJson(raw, "provider state") as Record<string, unknown>
    if (typeof cloned !== "object" || cloned === null || Array.isArray(cloned)) {
      throw new Error("SYNTHETIC_FIXTURE_INVALID: provider state must be a plain object, not null, an array or a primitive. Next step: keep context.state as a plain state object.")
    }
    checkSyntheticStateCredentials(cloned, "provider state")
    return cloned
  }
  const errorOutcome = (error: unknown): SyntheticAdapterOutcome => {
    let outcomeState: Record<string, unknown>
    let stateProblem: unknown
    try {
      outcomeState = readContextState()
    } catch (stateError) {
      outcomeState = initialState
      stateProblem = stateError
    }
    const outcomeEffects = cloneSyntheticJson(effects, "provider effects") as SyntheticEffect[]
    return {
      state: outcomeState,
      effects: outcomeEffects,
      ...(uncertainFired ? { uncertainFired: true } : {}),
      error: serializeAdapterError(stateProblem ?? error),
    }
  }
  const finish = (extra: { readonly response?: unknown; readonly output?: unknown }): SyntheticAdapterOutcome => {
    try {
      if (extra.response !== undefined) validateAdapterResponseFields(extra.response)
      const outcomeState = readContextState()
      const outcomeEffects = cloneSyntheticJson(effects, "provider effects") as SyntheticEffect[]
      const response = extra.response === undefined ? undefined : cloneSyntheticJson(extra.response, "provider response")
      const output = extra.output === undefined ? undefined : cloneSyntheticJson(extra.output, "provider output")
      return {
        state: outcomeState,
        effects: outcomeEffects,
        ...(uncertainFired ? { uncertainFired: true } : {}),
        ...(response === undefined ? {} : { response }),
        ...(output === undefined ? {} : { output }),
      } as SyntheticAdapterOutcome
    } catch (error) {
      return errorOutcome(error)
    }
  }
  try {
    if (kind === "fetch") {
      const request = payload["request"] as SyntheticFetchRequest
      if (adapters.fetch === undefined) throw new Error("UNAVAILABLE: the synthetic provider fixture has no fetch handler. Next step: supply fetch in syntheticProviderFixture.")
      const returned = adapters.fetch(request, context)
      if (isPlainNativePromise(returned)) return finish({ response: await returned })
      return finish({ response: returned })
    }
    if (kind === "mcp-call") {
      const call = payload["call"] as SyntheticMcpCall
      if (adapters.mcpCall === undefined) throw new Error("UNAVAILABLE: the synthetic provider fixture has no mcp.call handler. Next step: supply mcp.call in syntheticProviderFixture.")
      const returned = adapters.mcpCall(call, context)
      if (isPlainNativePromise(returned)) return finish({ output: await returned })
      return finish({ output: returned })
    }
    throw new Error(`the worker sent an unknown adapter control ${kind}`)
  } catch (error) {
    return errorOutcome(error)
  }
}

function validateAdapterResponseFields(response: unknown): void {
  if (typeof response !== "object" || response === null) return
  const statusDescriptor = Object.getOwnPropertyDescriptor(response, "status")
  if (statusDescriptor !== undefined) {
    if (!Object.prototype.hasOwnProperty.call(statusDescriptor, "value")) {
      throw new Error("SYNTHETIC_FIXTURE_INVALID: provider response.status must be a data property, not a getter or setter. Next step: return an HTTP 200-599 status or omit status.")
    }
    const status = statusDescriptor.value
    if (typeof status !== "number" || !Number.isInteger(status) || status < 200 || status > 599) {
      const shown =
        status === undefined
          ? "undefined"
          : status === null
            ? "null"
            : Array.isArray(status)
              ? "an array"
              : typeof status === "object"
                ? "an object"
                : typeof status === "string"
                  ? "a string"
                  : typeof status === "boolean"
                    ? "a boolean"
                    : typeof status === "function"
                      ? "a function"
                      : typeof status === "bigint"
                        ? "a bigint"
                        : typeof status === "symbol"
                          ? "a symbol"
                          : "an invalid value"
      throw new Error(`SYNTHETIC_FIXTURE_INVALID: provider response.status must be an HTTP 200-599 integer, not ${shown}. Next step: return an HTTP 200-599 status or omit status.`)
    }
  }
  const headersDescriptor = Object.getOwnPropertyDescriptor(response, "headers")
  if (headersDescriptor !== undefined) {
    if (!Object.prototype.hasOwnProperty.call(headersDescriptor, "value")) {
      throw new Error("SYNTHETIC_FIXTURE_INVALID: provider response.headers must be a data property, not a getter or setter. Next step: return a plain object of header names to string values or omit headers.")
    }
    validateSyntheticResponseHeaders(headersDescriptor.value, "provider response.headers")
  }
}

function plainPayload(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

type SafeErrorField = { readonly found: boolean; readonly readable: boolean; readonly value?: unknown }

function safeErrorDataField(error: object, key: string): SafeErrorField {
  const seen = new Set<object>()
  let current: object | null = error
  while (current !== null && !seen.has(current)) {
    seen.add(current)
    const descriptor = Object.getOwnPropertyDescriptor(current, key)
    if (descriptor !== undefined) {
      if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) return { found: true, readable: false }
      return { found: true, readable: true, value: descriptor.value }
    }
    current = Object.getPrototypeOf(current)
  }
  return { found: false, readable: false }
}

function safeErrorString(value: unknown): string | undefined {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value)
  return undefined
}

function serializeAdapterError(error: unknown): { readonly name: string; readonly message: string; readonly code?: string | undefined; readonly uncertain?: boolean | undefined } {
  try {
    const object = typeof error === "object" && error !== null
    const nameField = object ? safeErrorDataField(error, "name") : { found: false, readable: false }
    const messageField = object ? safeErrorDataField(error, "message") : { found: false, readable: false }
    const codeField = object ? safeErrorDataField(error, "code") : { found: false, readable: false }
    const name = nameField.readable && typeof nameField.value === "string" && nameField.value !== "" ? nameField.value : "Error"
    let message = messageField.readable ? safeErrorString(messageField.value) : undefined
    if (message === undefined && !object) {
      if (error === null) message = "null"
      else if (error === undefined) message = "undefined"
      else if (typeof error === "symbol") message = String(error)
      else message = safeErrorString(error)
    }
    if (message === undefined) message = "the synthetic provider adapter threw an error that could not be read safely"
    const code = codeField.readable && typeof codeField.value === "string" ? codeField.value : undefined
    const uncertain = (object && error instanceof SyntheticUncertainError) || name === "SyntheticUncertainError"
    return {
      name,
      message: message.slice(0, 500),
      ...(code === undefined ? {} : { code }),
      ...(uncertain ? { uncertain: true } : {}),
    }
  } catch {
    return { name: "Error", message: "the synthetic provider adapter threw an error that could not be read safely" }
  }
}

function frozenSnapshotValue<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value
  if (Array.isArray(value)) return Object.freeze(value.map((item) => frozenSnapshotValue(item))) as T
  const record: Record<string, unknown> = {}
  for (const key of Object.keys(value)) record[key] = frozenSnapshotValue((value as Record<string, unknown>)[key])
  return Object.freeze(record) as T
}

function detachedWorkerSnapshot(raw: HostWorkerSnapshot): HostWorkerSnapshot {
  if (raw.synthetic === undefined) return raw
  return {
    ...raw,
    synthetic: {
      ...raw.synthetic,
      options: frozenSnapshotValue(raw.synthetic.options),
      mcpStatus: frozenSnapshotValue(raw.synthetic.mcpStatus),
    },
  }
}

class RemoteSyntheticView implements SyntheticRuntimeView {
  private readonly read: () => SyntheticWorkerSnapshot
  private readonly control: (name: string, args: readonly unknown[]) => Promise<unknown>

  constructor(read: () => SyntheticWorkerSnapshot, control: (name: string, args: readonly unknown[]) => Promise<unknown>) {
    this.read = read
    this.control = control
  }

  get plugin(): string { return this.read().plugin }
  get accounts(): readonly SyntheticAccountSpec[] { return this.read().accounts }
  get options(): Readonly<Record<string, unknown>> { return this.read().options }
  get inputs(): Readonly<Record<string, Readonly<Record<string, unknown>>>> { return this.read().inputs }
  get expectedEffects(): Readonly<Record<string, SyntheticExpectedEffect>> { return this.read().expectedEffects }
  get mcpStatus(): Readonly<Record<string, SyntheticMcpStatus>> { return this.read().mcpStatus }
  get state(): Record<string, unknown> { return this.read().state }
  get effects(): readonly SyntheticEffect[] { return this.read().effects }
  get requests(): readonly SyntheticRequestRecord[] { return this.read().requests }
  get prompts(): readonly SyntheticPromptRecord[] { return this.read().prompts }
  get mcpCalls(): readonly SyntheticMcpCallRecord[] { return this.read().mcpCalls }
  get providerErrors(): readonly string[] { return this.read().providerErrors }
  get mcpTools(): readonly SyntheticMcpTool[] { return this.read().mcpTools }
  get hasMcpBackend(): boolean { return this.read().hasMcpBackend }
  stateSnapshot(): string { return canonicalJson(this.state) }
  async resetState(): Promise<void> { await this.control("resetState", []) }
  armUncertain(method: string): void { void this.control("armUncertain", [method]).catch(() => undefined) }
  clearUncertain(): void { void this.control("clearUncertain", []).catch(() => undefined) }
}

function installedManifestForHostOptions(options: HostOptions): { readonly ok: true; readonly manifest: Manifest } | { readonly ok: false; readonly failure: string } {
  const installed = readInstalledManifest(options.directory)
  if (!installed.ok) {
    return { ok: false, failure: `HOST_MANIFEST_INVALID: the installed plugin manifest could not be read: ${installed.problems.join("; ")}. Next step: install a valid plugin package manifest.` }
  }
  const manifest = installed.value.manifest
  if (manifest.plugin.name !== options.pluginId) {
    return { ok: false, failure: `SYNTHETIC_FIXTURE_MISMATCH: the installed plugin manifest is for ${manifest.plugin.name}, not ${options.pluginId}. Next step: pass the installed plugin's id.` }
  }
  if (options.manifest !== undefined) {
    const hinted = (options.manifest as unknown as { readonly plugin?: { readonly name?: unknown } | undefined } | undefined)?.plugin?.name
    if (hinted !== manifest.plugin.name) {
      return { ok: false, failure: `HOST_MANIFEST_INVALID: the supplied manifest does not match the installed plugin ${manifest.plugin.name}. Next step: use the installed capabilities manifest or omit manifest.` }
    }
  }
  return { ok: true, manifest }
}

function effectivePluginOptions(
  spec: { readonly accounts?: readonly SyntheticAccountSpec[] | undefined; readonly options?: Readonly<Record<string, unknown>> | undefined } | undefined,
  safeHostOptions: Record<string, unknown> | undefined,
  manifest: Manifest,
): Record<string, unknown> {
  const effective: Record<string, unknown> = { ...(spec?.options ?? {}), ...(safeHostOptions ?? {}) }
  if (spec !== undefined && manifest.accounts !== undefined && (spec.accounts ?? []).length > 0) {
    effective["accounts"] = Object.fromEntries((spec.accounts ?? []).map((account) => [account.alias, account.profile ?? {}]))
  }
  return effective
}

/** Validate supplied fixture and host values independently before either replaces the other, then validate final effective options. */
function installedOptionProblems(
  manifest: Manifest,
  spec: { readonly accounts?: readonly SyntheticAccountSpec[] | undefined; readonly options?: Readonly<Record<string, unknown>> | undefined } | undefined,
  safeHostOptions: Record<string, unknown> | undefined,
): string[] {
  if (safeHostOptions !== undefined) {
    const hostSuppliedProblems = fixtureOptionsProblems(manifest, { ...(spec?.options ?? {}), ...safeHostOptions })
    if (hostSuppliedProblems.length > 0) return hostSuppliedProblems
  }
  if (spec?.options !== undefined) {
    const fixtureSuppliedProblems = fixtureOptionsProblems(manifest, { ...(safeHostOptions ?? {}), ...spec.options })
    if (fixtureSuppliedProblems.length > 0) return fixtureSuppliedProblems
  }
  return fixtureOptionsProblems(manifest, effectivePluginOptions(spec, safeHostOptions, manifest))
}

function workerHostOptionsWithoutFixture(options: HostOptions): HostOptions {
  const result: Record<string, unknown> = {}
  for (const key of Reflect.ownKeys(options as object)) {
    if (key === "fixture" || typeof key !== "string") continue
    const descriptor = Object.getOwnPropertyDescriptor(options as object, key)
    if (descriptor === undefined || descriptor.enumerable !== true || !Object.prototype.hasOwnProperty.call(descriptor, "value")) continue
    result[key] = descriptor.value
  }
  return result as unknown as HostOptions
}

/**
 * Run one host in a fresh disposable worker. The worker owns all environment/fetch/network state; parent-side adapter
 * functions are explicit control messages, and terminating the worker guarantees cleanup on every early failure.
 */
export async function createHost(options: HostOptions): Promise<HostRun> {
  let serialized: SyntheticSerializedFixture | undefined
  let adapters: SyntheticFixtureAdapters = {}
  let safeHostOptions: Record<string, unknown> | undefined
  try {
    const hostOptions = ownHostOptions(options)
    if (hostOptions !== undefined) safeHostOptions = cloneSyntheticHostOptions(hostOptions)
  } catch (error) {
    return emptyRun(options, undefined, error instanceof Error ? error.message : String(error))
  }
  const fixtureOption = readSyntheticFixtureOption(options)
  if (fixtureOption.problem !== undefined) {
    return emptyRun(options, undefined, `SYNTHETIC_FIXTURE_INVALID: ${fixtureOption.problem}. Next step: pass syntheticProviderFixture(...) as an own data fixture option.`)
  }
  const fixture = fixtureOption.fixture
  if (fixture !== undefined) {
    const spec = syntheticFixtureSpec(fixture)
    if (spec === undefined) {
      return emptyRun(options, undefined, "SYNTHETIC_FIXTURE_UNTRUSTED: the synthetic provider fixture was not created by syntheticProviderFixture. Next step: pass the factory's return value.")
    }
    if (spec.plugin !== options.pluginId) {
      return emptyRun(options, undefined, `SYNTHETIC_FIXTURE_MISMATCH: the synthetic provider fixture was built for ${spec.plugin}, not ${options.pluginId}. Next step: build it for this plugin.`)
    }
    const bundle = serializeSyntheticFixture(fixture)
    serialized = bundle.serialized
    adapters = bundle.adapters
  }
  let installedManifest: Manifest | undefined
  if (fixture !== undefined || safeHostOptions !== undefined) {
    const installed = installedManifestForHostOptions(options)
    if (!installed.ok) return emptyRun(options, undefined, installed.failure)
    installedManifest = installed.manifest
    const spec = fixture === undefined ? undefined : syntheticFixtureSpec(fixture)
    const optionProblems = installedOptionProblems(installedManifest, spec, safeHostOptions)
    if (optionProblems.length > 0) {
      return emptyRun(options, undefined, `SYNTHETIC_FIXTURE_INVALID: the synthetic fixture's effective plugin options do not match capabilities.options: ${optionProblems.join("; ")}. Next step: pass fixture options that satisfy the plugin's options schema.`)
    }
  }
  let entryPath: string
  try {
    entryPath = workerEntryPath()
  } catch (error) {
    return emptyRun(options, undefined, error instanceof Error ? error.message : String(error))
  }
  const restWorkerOptions = workerHostOptionsWithoutFixture(options)
  const workerOptions = {
    ...restWorkerOptions,
    ...(installedManifest === undefined ? {} : { manifest: installedManifest }),
    ...(safeHostOptions === undefined ? {} : { options: safeHostOptions }),
  }
  const init: HostWorkerInit = { options: workerOptions, ...(serialized === undefined ? {} : { synthetic: serialized }) }
  let workspace: WorkerWorkspace | undefined
  try {
    workspace = createWorkerWorkspace()
  } catch (error) {
    return emptyRun(options, undefined, `HOST_WORKER: the conformance host worker workspace could not be created: ${error instanceof Error ? error.message : String(error)}`)
  }
  let workerRoot: string | undefined = workspace.root
  const workerDataHome = workspace.data
  const cleanupWorkspace = (): void => {
    if (workerRoot === undefined) return
    const root = workerRoot
    workerRoot = undefined
    try {
      rmSync(root, { recursive: true, force: true })
    } catch {
      // The disposable workspace is under the system temp root; an unremovable leftover does not change the answer.
    }
  }
  let worker: ChildProcess
  try {
    // Start from the package's normal Node runtime with an explicit minimal environment. Test-runner loaders,
    // NODE_OPTIONS, proxy/token variables, and the parent's HOME/TMP are never inherited; the child gets fresh empty
    // disposable HOME/TMP/XDG directories instead.
    worker = fork(entryPath, [], {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      execArgv: [],
      env: workerEnvironment(workspace),
    })
  } catch (error) {
    cleanupWorkspace()
    return emptyRun(options, undefined, `HOST_WORKER: the conformance host worker did not start: ${error instanceof Error ? error.message : String(error)}`)
  }
  const accounts = serialized?.accounts ?? []
  let snapshot: HostWorkerSnapshot | undefined
  let syntheticView: RemoteSyntheticView | undefined
  let dead = false
  let closed = false
  let exited = false
  let resolveExit: (() => void) | undefined
  const exitPromise = new Promise<void>((resolve) => {
    resolveExit = resolve
  })
  const markExited = (): void => {
    if (exited) return
    exited = true
    cleanupWorkspace()
    resolveExit?.()
  }
  const killWorker = (): void => {
    if (exited) return
    try {
      worker.kill("SIGKILL")
    } catch {
      // The child may already be gone; the exit event, or the spawn-error path with no pid, finalizes cleanup.
    }
  }
  let commandID = 0
  let tail: Promise<unknown> = Promise.resolve()
  interface PendingCommand {
    readonly resolve: (value: unknown) => void
    readonly reject: (error: Error) => void
    readonly timer: NodeJS.Timeout
  }
  const pending = new Map<number, PendingCommand>()
  const startupMs = Math.max(options.timeoutMs ?? 0, 60_000)
  const responseMs = options.timeoutMs === undefined ? 10_000 : Math.max(options.timeoutMs, 1_000)

  const failPending = (error: Error): void => {
    for (const [id, handler] of pending) {
      pending.delete(id)
      clearTimeout(handler.timer)
      handler.reject(error)
    }
  }
  const stopWorker = (error: Error): void => {
    dead = true
    failPending(error)
    killWorker()
  }

  const sendCommand = <T>(name: string, args: readonly unknown[]): Promise<T> => {
    const next = tail.then(
      () =>
        new Promise<T>((resolve, reject) => {
          if (dead) {
            resolve(unavailableCommand(name) as T)
            return
          }
          const id = ++commandID
          const timer = setTimeout(() => {
            if (!pending.has(id)) return
            stopWorker(
              new Error(
                `HOST_TIMEOUT: the conformance host worker did not answer ${name} within ${responseMs} ms; delivery and outcome are uncertain and the worker was stopped without re-dispatch. Next step: check the plugin for a hanging handler and rerun.`,
              ),
            )
          }, responseMs)
          const failDelivery = (error: unknown): void => {
            if (!pending.has(id)) return
            const failure = error instanceof Error ? error : new Error(String(error))
            stopWorker(
              new Error(
                `HOST_WORKER: sending ${name} to the conformance host worker failed (${failure.message}); delivery and outcome are uncertain and the command was not re-dispatched. Next step: rerun the check.`,
              ),
            )
          }
          pending.set(id, {
            resolve: (value) => resolve(value as T),
            reject,
            timer,
          })
          try {
            if (!worker.connected) throw new Error("the worker IPC channel is closed")
            // child_process send() returns false for backpressure, not delivery failure: the message is still queued.
            // Wait for the response or the bounded deadline; a callback error is treated as uncertain, never re-sent.
            worker.send({ type: "command", id, name, args }, (error) => {
              if (error !== null && error !== undefined) failDelivery(error)
            })
          } catch (error) {
            failDelivery(error)
          }
        }),
    )
    tail = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }
  const control = (name: string, args: readonly unknown[]): Promise<unknown> => sendCommand(name, args)

  return await new Promise<HostRun>((resolve) => {
    let settled = false
    const finishStartup = (run: HostRun): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(run)
    }
    const timer = setTimeout(() => {
      if (settled) return
      dead = true
      failPending(new Error("the conformance host worker timed out during startup"))
      killWorker()
      finishStartup(emptyRun(options, undefined, `HOST_TIMEOUT: the conformance host worker did not become ready within ${startupMs} ms. Next step: check that @opencode/sdk 2.6.7 and the plugin entry are installed.`))
    }, startupMs)

    const buildRun = (): HostRun => {
      const latest = (): HostWorkerSnapshot => {
        if (snapshot === undefined) throw new Error("the conformance host worker has no snapshot")
        return snapshot
      }
      let cachedDefinition: PluginDefinition | undefined
      const definitionOfSnapshot = (): PluginDefinition | undefined => {
        const id = latest().definitionId
        if (id === undefined) return undefined
        if (cachedDefinition === undefined) cachedDefinition = { id, setup: async () => undefined }
        return cachedDefinition
      }
      return {
        get host() {
          return "embedded-sdk" as const
        },
        get version() {
          return latest().version
        },
        get entry() {
          return latest().entry
        },
        get definition() {
          return definitionOfSnapshot()
        },
        get namespace() {
          return latest().namespace
        },
        get tools() {
          return latest().tools
        },
        get rpc() {
          return latest().rpc
        },
        get agents() {
          return latest().agents
        },
        get asks() {
          return latest().asks
        },
        get calls() {
          return latest().calls
        },
        get principal() {
          return latest().principal
        },
        get refusal() {
          return latest().refusal
        },
        get failure() {
          return latest().failure
        },
        get sessionID() {
          return latest().sessionID
        },
        get promptedAsks() {
          return latest().promptedAsks
        },
        get providerRefusals() {
          return latest().providerRefusals
        },
        get dataHome() {
          return workerDataHome
        },
        get synthetic() {
          return syntheticView
        },
        async call(method, input, callOptions = {}) {
          try {
            return await sendCommand<RpcAnswer>("call", [method, input, callOptions])
          } catch (error) {
            return unavailableAnswer(error)
          }
        },
        async invokeTool(permission, input, invokeOptions = {}) {
          try {
            return await sendCommand<RpcAnswer>("invokeTool", [permission, input, invokeOptions])
          } catch (error) {
            return unavailableAnswer(error)
          }
        },
        async invokeMcp(input) {
          try {
            return await sendCommand<RpcAnswer>("invokeMcp", [input])
          } catch (error) {
            return unavailableAnswer(error)
          }
        },
        async session(rules) {
          try {
            return await sendCommand<string>("session", [rules])
          } catch {
            return ""
          }
        },
        async assert(input) {
          try {
            return await sendCommand<AssertResult>("assert", [input])
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            return { ok: false, code: message.startsWith("HOST_TIMEOUT:") ? "HOST_TIMEOUT" : "HOST_WORKER", message }
          }
        },
        async close() {
          if (closed) return
          closed = true
          const closeCommand = dead ? Promise.resolve() : sendCommand("close", []).catch(() => undefined)
          await Promise.race([closeCommand, new Promise<void>((done) => setTimeout(done, 2_000))])
          dead = true
          failPending(new Error("the conformance host worker closed"))
          if (!exited) await Promise.race([exitPromise, new Promise<void>((done) => setTimeout(done, 1_000))])
          if (!exited) {
            killWorker()
            await Promise.race([exitPromise, new Promise<void>((done) => setTimeout(done, 500))])
          }
          // Cleanup happens on actual exit (or a spawn-error with no pid); never remove HOME/TMP under a live child.
        },
      }
    }

    const postWorkerMessage = (message: Record<string, unknown>): void => {
      if (dead || !worker.connected) return
      const fail = (error: unknown): void => {
        const failure = error instanceof Error ? error : new Error(String(error))
        stopWorker(
          new Error(
            `HOST_WORKER: sending a response to the conformance host worker failed (${failure.message}); delivery and outcome are uncertain and the worker was stopped without re-dispatch. Next step: rerun the check.`,
          ),
        )
      }
      try {
        // false means backpressure (the message is queued), not a failed delivery.
        worker.send(message, (error) => {
          if (error !== null && error !== undefined) fail(error)
        })
      } catch (error) {
        fail(error)
      }
    }

    const onMessage = (message: unknown): void => {
      if (dead || !plainPayload(message)) return
      const type = message["type"]
      if (type === "adapter-request") {
        if (closed) return
        const id = message["id"]
        const kind = typeof message["kind"] === "string" ? message["kind"] : ""
        const payload = message["payload"]
        if (id === undefined) return
        void handleAdapterRequest(kind, payload, adapters, accounts)
          .then((value) => {
            postWorkerMessage({ type: "adapter-response", id, ok: true, value })
          })
          .catch((error) => {
            postWorkerMessage({ type: "adapter-response", id, ok: false, error: serializeAdapterError(error) })
          })
        return
      }
      if (type === "ready") {
        if (settled) return
        const next = detachedWorkerSnapshot(message["snapshot"] as HostWorkerSnapshot)
        snapshot = next
        if (next.synthetic !== undefined) {
          const remote = new RemoteSyntheticView(
            () => {
              if (snapshot?.synthetic === undefined) throw new Error("the synthetic provider snapshot is unavailable")
              return snapshot.synthetic
            },
            (name, args) => control(name, args),
          )
          syntheticView = remote
        }
        finishStartup(buildRun())
        return
      }
      if (type === "command-result") {
        const id = typeof message["id"] === "number" ? message["id"] : undefined
        if (id === undefined) return
        const handler = pending.get(id)
        if (handler === undefined) return
        pending.delete(id)
        clearTimeout(handler.timer)
        if (plainPayload(message["snapshot"])) snapshot = detachedWorkerSnapshot(message["snapshot"] as unknown as HostWorkerSnapshot)
        if (message["ok"] === true) handler.resolve(message["value"])
        else {
          const error = plainPayload(message["error"]) ? message["error"] : undefined
          handler.reject(new Error(typeof error?.["message"] === "string" ? error["message"] : "the conformance host worker command failed"))
        }
      }
    }
    worker.on("message", onMessage)
    worker.on("error", (error) => {
      const failure = error instanceof Error ? error : new Error(String(error))
      dead = true
      failPending(failure)
      if (!settled) {
        finishStartup(emptyRun(options, undefined, `HOST_WORKER: the conformance host worker failed: ${failure.message}`))
      }
      if (worker.pid === undefined || worker.exitCode !== null || worker.signalCode !== null) {
        // No process is running (for example a spawn failure): there may be no exit event, so finalize here.
        markExited()
      } else {
        killWorker()
      }
    })
    worker.on("exit", (code) => {
      dead = true
      markExited()
      failPending(new Error(`the conformance host worker exited (${code})`))
      if (!settled) {
        finishStartup(emptyRun(options, undefined, `HOST_WORKER: the conformance host worker exited before ready (${code})`))
      }
    })
    const failInit = (error: unknown): void => {
      const failure = error instanceof Error ? error : new Error(String(error))
      const message = `HOST_WORKER: sending init to the conformance host worker failed (${failure.message}); delivery is uncertain and it was not re-dispatched. Next step: rerun the check.`
      dead = true
      failPending(new Error(message))
      if (!settled) finishStartup(emptyRun(options, undefined, message))
      if (worker.pid === undefined || worker.exitCode !== null || worker.signalCode !== null) markExited()
      else killWorker()
    }
    try {
      if (!worker.connected) throw new Error("the worker IPC channel is closed")
      worker.send({ type: "init", init }, (error) => {
        if (error !== null && error !== undefined) failInit(error)
      })
    } catch (error) {
      failInit(error)
      return
    }
  })
}

function unavailableCommand(name: string): unknown {
  if (name === "session") return ""
  if (name === "assert") return { ok: false, code: "HOST_WORKER", message: "the conformance host worker is not available" }
  if (name === "resetState" || name === "armUncertain" || name === "clearUncertain" || name === "close") return undefined
  return { ok: false, code: "HOST_WORKER", message: "the conformance host worker is not available" }
}

function unavailableAnswer(error: unknown): RpcAnswer {
  const message = error instanceof Error ? error.message : String(error)
  const code = message.startsWith("HOST_TIMEOUT:") ? "HOST_TIMEOUT" : "HOST_WORKER"
  const secrets = secretKinds(message)
  return {
    ok: false,
    code,
    message: secrets.length === 0 ? message.slice(0, 300) : `the host's error held a secret (${secrets.join(", ")}), which the kit did not print`,
  }
}

function emptyRun(options: HostOptions, entry: string | undefined, failure: string): HostRun {
  return {
    host: "embedded-sdk",
    version: options.version,
    ...(entry === undefined ? {} : { entry }),
    tools: [],
    agents: [],
    asks: [],
    promptedAsks: [],
    providerRefusals: [],
    calls: [],
    failure,
    async call() {
      return { ok: false, code: "UNAVAILABLE", message: failure }
    },
    async invokeTool() {
      return { ok: false, code: "UNAVAILABLE", message: failure }
    },
    async invokeMcp() {
      return { ok: false, code: "UNAVAILABLE", message: failure }
    },
    async session() {
      return ""
    },
    async assert() {
      return { ok: false, code: "UNAVAILABLE", message: failure }
    },
    async close() {},
  }
}
