/**
 * `register`: doors 1–3 from one handler table (contract §9), plus the access rules that decide whether a method runs
 * (contract §6).
 *
 *   export default Plugin.define({
 *     id: "slack",
 *     setup: (ctx) => register(ctx, manifest, handlers),
 *   })
 *
 * `register` validates the handler table against the manifest's `methods`, resolves the accounts once, generates the
 * access rules into every agent, registers one tool per method in the plugin's namespace, registers one RPC id
 * `<name>` that carries the bus events, and returns the registration. It always builds the typed bus writer from that
 * one registration and attaches it to every handler call as `call.bus`, and it returns it as `registration.bus`; a
 * plugin never calls `ctx.rpc.register` itself.
 *
 * A handler's input and answer are checked against its schemas, the account is resolved through `accounts`, provider
 * operations are asserted on `<alias>:<operation>`, and a failure is mapped to contract §12. A non-read method over
 * RPC additionally needs a permission ask or a valid action grant (LD-5); see `./rpc.ts`.
 */
import { randomUUID } from "node:crypto"
import { existsSync } from "node:fs"
import type { Plugin } from "@opencode/plugin"
import { accountsOf, type AccountProfile } from "../accounts.ts"
import { createQuietSurface } from "../accounts/quiet.ts"
import { MANIFEST_SCHEMA, type Manifest } from "../manifest.ts"
import { applyAccess, type AccessContext, type AgentLike } from "../access/agents.ts"
import type { ResourceTokenIntegrationContext } from "../credentials.ts"
import { installRpc, type GrantWiring, type RpcContext } from "./rpc.ts"
import { installTools, type ToolContext } from "./tools.ts"
import { classifyMcpCallOf, installMcpGuard, localMachineOf, type McpActionAllowance, type McpCallClassifier, type McpGuardWiring } from "./mcp-guard.ts"
import { clearPlanSecrets, prepare, type BusReader, type CallEnvironment, type DirectBindingContext, type HostPrincipalSource } from "./invoke.ts"
import type { HandlerTable } from "./handlers.ts"
import { createRegisterTelemetry, type TelemetryWiring } from "./telemetry.ts"
import { defaultExecutionPath, openExecutionJournal, type ExecutionJournal } from "../execution.ts"
import { openUnavailableExecutionJournal } from "../internal/execution/journal.ts"
import { bindingContextProblem } from "../internal/plain-json.ts"
import type { HostCapability, HostExecutionProvider, HostInvocationMetadata, HostInvocationRequest } from "../internal/execution/host.ts"
import { assertPluginName, type Bus } from "../bus.ts"
import { createBus } from "../bus/writer.ts"

export type { HostCapability, HostInvocationMetadata, HostInvocationRequest } from "../internal/execution/host.ts"
export type { DirectBindingContext, DirectBindingContextCall } from "./invoke.ts"

/**
 * A private host-side registrar closure created at construction. It carries the host-controlled capability in its
 * closure and performs the actual registration callback itself; there is no public install-on-context step and public
 * `register` never consults a context, symbol, option or wiring key for authority.
 */
export interface HostRegistration {
  /** The trusted loader invokes this actual registration callback with the plugin's context, manifest and handlers. */
  register(context: RegisterContext, manifest: Manifest, handlers: HandlerTable, wiring?: RegisterWiring): Promise<Registration>
}

/**
 * Bundle-specific registrar factory for a trusted loader. The capability is captured privately in the returned
 * closure; it is never installed on a context or exposed through plugin user configuration. Existing plugin imports of
 * public `register` remain unprivileged and refuse protected calls unless the loader controls this callback explicitly.
 */
export function createHostRegistration(capability: HostCapability): HostRegistration {
  if (typeof capability !== "object" || capability === null || Array.isArray(capability)) {
    throw new Error("OPTIONS_INVALID: createHostRegistration needs a host-controlled capability object. Next step: pass { execution, authenticateInvocation } from the trusted loader.")
  }
  const execution = capability.execution
  if (execution !== undefined) {
    if (typeof execution !== "object" || execution === null || typeof (execution as HostExecutionProvider).authorize !== "function" || (execution as HostExecutionProvider).journal === undefined) {
      throw new Error("OPTIONS_INVALID: the host registration execution capability needs a provider with a durable journal and authorize function. Next step: create it with createHostExecution in the host.")
    }
    if (execution.measure !== undefined && typeof execution.measure !== "function") {
      throw new Error("OPTIONS_INVALID: the host execution measurement capability measure must be a function. Next step: supply trusted independent host measurement for spending actions.")
    }
    if (execution.measurementAvailable !== undefined && typeof execution.measurementAvailable !== "function") {
      throw new Error("OPTIONS_INVALID: the host execution measurementAvailable capability must be a function. Next step: supply a boolean preflight availability check for spending actions.")
    }
  }
  const authenticateInvocation = capability.authenticateInvocation
  if (authenticateInvocation !== undefined && typeof authenticateInvocation !== "function") {
    throw new Error("OPTIONS_INVALID: the host registration authenticateInvocation capability must be a function. Next step: authenticate each RPC invocation from host-controlled metadata.")
  }
  if (execution === undefined && authenticateInvocation === undefined) {
    throw new Error("OPTIONS_INVALID: the host registration capability names no execution provider or invocation authenticator. Next step: pass the host-controlled capability from the trusted loader.")
  }
  const checked: HostCapability = Object.freeze({
    ...(execution === undefined
      ? {}
      : {
          execution: Object.freeze({
            journal: execution.journal,
            authorize: execution.authorize.bind(execution),
            ...(execution.measure === undefined ? {} : { measure: execution.measure.bind(execution) }),
            ...(execution.measurementAvailable === undefined ? {} : { measurementAvailable: execution.measurementAvailable.bind(execution) }),
          }),
        }),
    ...(authenticateInvocation === undefined ? {} : { authenticateInvocation: authenticateInvocation.bind(capability) }),
  })
  return Object.freeze({
    register(context: RegisterContext, manifest: Manifest, handlers: HandlerTable, wiring: RegisterWiring = {}): Promise<Registration> {
      return registerWithCapability(context, manifest, handlers, wiring, checked)
    },
  })
}

/** The plugin context the register needs: `ctx`, as OpenCode passes it to `setup`, narrowed structurally. */
export interface RegisterContext {
  /** The plugin's options, from `opencode.json(c)`. */
  readonly options?: Readonly<Record<string, unknown>> | undefined
  readonly agent: AccessContext["agent"] & RpcContext["agent"] & { list(): Promise<{ readonly data: readonly AgentLike[] }> }
  readonly tool: ToolContext["tool"]
  readonly session: RpcContext["session"]
  readonly permission: RpcContext["permission"]
  readonly rpc: RpcContext["rpc"]
  readonly integration?: ResourceTokenIntegrationContext | undefined
  /** Host-asserted principal or per-call resolver supplied by the host; never settable by a plugin. */
  readonly principal?: HostPrincipalSource | undefined
}

/** The durable execution journal wiring: explicit path or shared journal, package name, clock and recovery. */
export interface ExecutionWiring {
  /** A journal opened by the caller (shared with the host adapter or tests); the register does not close it. */
  readonly journal?: ExecutionJournal | undefined
  /** SQLite file path. Default `<data root>/opencode/plugin-data/<name>/execution.sqlite`; never in memory. */
  readonly path?: string | undefined
  /** The package name recorded in each execution binding. Default the grant audience, else the plugin name. */
  readonly package?: string | undefined
  readonly now?: (() => number) | undefined
  readonly planTtlMs?: number | undefined
  readonly resultMaxBytes?: number | undefined
  readonly tombstoneMs?: number | undefined
  readonly workerId?: string | undefined
  /** Fence prior claimants at setup. Default true for a journal the register opens itself. */
  readonly recover?: boolean | undefined
}

/** What a plugin may wire into the register beyond the host context: the action-grant verifier and the event log. */
export interface RegisterWiring {
  readonly grant?: GrantWiring | undefined
  /** The local event log and its source; the host's path when it gives one. */
  readonly telemetry?: TelemetryWiring | undefined
  /** The durable execution journal for plans and actions; default opens the plugin's durable SQLite file. */
  readonly execution?: ExecutionWiring | undefined
  /** Vendor MCP tool guard wiring: action-backed route allowance, local-machine opt-in and per-call classifier. */
  readonly mcpGuard?: McpGuardWiring | McpActionAllowance | undefined
  /** Alias of `mcpGuard`. */
  readonly mcpAllowance?: McpGuardWiring | McpActionAllowance | undefined
  /** Explicit local-machine opt-in; overrides `manifest.plugin.localMachine`. Never inferred from missing accounts. */
  readonly localMachine?: boolean | undefined
  /** Per-call vendor MCP tool classifier, also accepted inside `mcpGuard`. */
  readonly classifyMcpCall?: McpCallClassifier | undefined
  /** Optional live account list reader so runtime-added or removed dynamic accounts apply without a restart. */
  readonly getAccounts?: (() => readonly AccountProfile[]) | undefined
  /** Canonical JSON binding context for direct writes, or a per-call reader; only its digest enters the journal. */
  readonly bindingContext?: DirectBindingContext | undefined
  /**
   * When false, `register` skips tool and Code Mode namespace registration until `registration.setConnected(true)`
   * is called. Defaults to true for backwards compatibility.
   */
  readonly connected?: boolean | undefined
}

/** The live registration: the bus over it, and disposing it removes the tools, the RPC id and the rules. */
export interface Registration {
  readonly name: string
  /** The typed bus writer, built from the one RPC registration; every handler call reads the same writer as `call.bus`. */
  readonly bus: Bus
  /** Activate or deactivate tool and Code Mode namespace registration as connection state changes. */
  setConnected(connected: boolean): Promise<void>
  dispose(): Promise<void>
}

/**
 * The host's context is assignable to this module's: checked at compile time, so a plugin passes `ctx` as it is, and
 * the host types stay out of the published declaration (`npm run check:dist`).
 */
const hostContextIsRegisterContext = (context: Pick<Plugin.Context, "agent" | "tool" | "session" | "permission" | "rpc" | "options" | "integration">): RegisterContext => context
void hostContextIsRegisterContext

/** The accounts the manifest and options declare, refused as `OPTIONS_INVALID` when they cannot be read. */
function accountsFor(manifest: Manifest, options: Readonly<Record<string, unknown>>): readonly AccountProfile[] {
  const plan = accountsOf(manifest, options)
  if (!plan.ok) {
    throw new Error(`OPTIONS_INVALID: ${plan.problems.join("; ")}. Next step: fix the plugin's accounts option.`)
  }
  return plan.value.accounts
}

/** Run `action`, and dispose what already exists when it fails, so a setup error leaves nothing half-registered. */
async function withCleanup<T>(cleanup: readonly (() => Promise<void>)[], action: () => Promise<T>): Promise<T> {
  try {
    return await action()
  } catch (error) {
    for (const stop of [...cleanup].reverse()) await stop().catch(() => undefined)
    throw error
  }
}

const SPOOFED_PRINCIPAL_KEYS = [
  "payer",
  "actor",
  "on_behalf_of",
  "onBehalfOf",
  "principal",
  "agent",
  "agt",
  "owner",
  "project",
  "project_role",
  "projectRole",
  "role",
  "grant_id",
  "grantId",
  "grant_rev",
  "grantRev",
  "grants",
  "claimsVersion",
  "claims_version",
  "session",
  "turn",
  "ask",
] as const

const HOST_CAPABILITY_KEYS = ["hostCapability", "hostRegistration", "hostExecution", "authenticateInvocation"] as const

function assertNoSpoofedPrincipal(name: string, wiring: RegisterWiring): void {
  const rawWiring = wiring as unknown as Record<string, unknown>
  for (const key of HOST_CAPABILITY_KEYS) {
    if (Object.hasOwn(rawWiring, key) && rawWiring[key] !== undefined) {
      throw new Error(
        `OPTIONS_INVALID: ${name} cannot pass ${key} in register wiring; only a trusted host loader controls the registrar callback. Next step: remove ${key} and have the loader call createHostRegistration({ execution, authenticateInvocation }).register(ctx, manifest, handlers, wiring).`,
      )
    }
  }
  for (const key of SPOOFED_PRINCIPAL_KEYS) {
    if (Object.hasOwn(rawWiring, key) && rawWiring[key] !== undefined) {
      throw new Error(
        `OPTIONS_INVALID: ${name} cannot assert ${key} in register wiring; only the host asserts the principal. Next step: remove ${key} from register wiring.`,
      )
    }
  }
  const rawTelemetry = wiring.telemetry as unknown as Record<string, unknown> | undefined
  if (rawTelemetry !== undefined && typeof rawTelemetry === "object" && rawTelemetry !== null) {
    for (const key of [...SPOOFED_PRINCIPAL_KEYS, "org", "plan", "app", "host"]) {
      if (Object.hasOwn(rawTelemetry, key) && rawTelemetry[key] !== undefined) {
        throw new Error(
          `OPTIONS_INVALID: ${name} cannot assert telemetry.${key}; only the host asserts the principal. Next step: remove telemetry.${key} from register wiring.`,
        )
      }
    }
  }
}

/**
 * Wire the plugin's methods through doors 1–3 and generate its access rules.
 *
 * The table and the manifest must name the same methods; a declared method without a handler is refused at setup, as
 * is a handler the manifest does not declare. The returned registration always carries the bus writer, built from the
 * one RPC registration, and every handler call carries it as `call.bus`.
 */
export async function register(context: RegisterContext, manifest: Manifest, handlers: HandlerTable, wiring: RegisterWiring = {}): Promise<Registration> {
  return registerWithCapability(context, manifest, handlers, wiring, undefined)
}

function createLazyExecutionJournal(
  open: () => ExecutionJournal,
  meta: { readonly path: string; readonly workerId: string; readonly now?: (() => number) | undefined },
): ExecutionJournal {
  let inner: ExecutionJournal | undefined
  let closed = false
  const ensure = (): ExecutionJournal => {
    if (closed) {
      throw new Error("UNAVAILABLE: execution journal is closed after plugin dispose. Next step: reload the plugin before calling it again.")
    }
    if (inner === undefined) inner = open()
    return inner
  }
  return {
    get path() {
      return inner?.path ?? meta.path
    },
    get workerId() {
      return inner?.workerId ?? meta.workerId
    },
    get now() {
      return inner?.now ?? meta.now
    },
    grantStore: {
      async consume(claims) {
        return ensure().grantStore.consume(claims)
      },
    },
    recordPlan: (record) => ensure().recordPlan(record),
    joinPlan: (record, options) => ensure().joinPlan(record, options),
    planOwner: (planId) => ensure().planOwner(planId),
    reserve: (planId, context) => ensure().reserve(planId, context),
    accountOf: (planId) => ensure().accountOf(planId),
    planHasSecret: (planId) => ensure().planHasSecret(planId),
    check: (planId, context) => ensure().check(planId, context),
    release: (reservation) => ensure().release(reservation),
    refuse: (reservation) => ensure().refuse(reservation),
    claim: (reservation, options) => ensure().claim(reservation, options),
    measurementRequest: (claim, phase) => ensure().measurementRequest(claim, phase),
    beginDispatch: (claim, options) => ensure().beginDispatch(claim, options),
    complete: (claim, result, options) => ensure().complete(claim, result, options),
    fail: (claim, error, options) => ensure().fail(claim, error, options),
    beginDirect: (record) => ensure().beginDirect(record),
    consumeGrant: (claims) => ensure().consumeGrant(claims),
    recover: (options) => ensure().recover(options),
    status: (planId, context) => ensure().status(planId, context),
    prune: (options) => ensure().prune(options),
    close() {
      closed = true
      if (inner !== undefined) {
        inner.close()
        inner = undefined
      }
    },
  }
}

async function registerWithCapability(
  context: RegisterContext,
  manifest: Manifest,
  handlers: HandlerTable,
  wiring: RegisterWiring,
  hostCapability: HostCapability | undefined,
): Promise<Registration> {
  manifest = MANIFEST_SCHEMA.parse(manifest)
  const name = manifest.plugin.name
  assertPluginName(name)
  assertNoSpoofedPrincipal(name, wiring)
  if (wiring.bindingContext !== undefined && typeof wiring.bindingContext !== "function") {
    const problem = bindingContextProblem(wiring.bindingContext)
    if (problem !== undefined) {
      throw new Error(`OPTIONS_INVALID: ${name} bindingContext ${problem}. Next step: pass a plain JSON object or a reader function for the direct binding context.`)
    }
  }
  const options = context.options ?? {}
  const accounts = accountsFor(manifest, options)
  const localMachine = localMachineOf(manifest, wiring)
  const access = await applyAccess(context, { manifest, options, localMachineMcp: localMachine })
  if (access.problems.length > 0) {
    await access.dispose()
    throw new Error(access.problems.join("\n"))
  }
  // Install the vendor MCP guard immediately after the agent rules and before opening the journal, registering RPC,
  // or exposing tools, so no tool can run between setup steps without its rules and guard in place.
  const classifyMcpCall = classifyMcpCallOf(wiring)
  let mcpGuard: { dispose(): Promise<void> }
  try {
    mcpGuard = await installMcpGuard(context, manifest, accounts, {
      wiring: wiring.mcpGuard ?? wiring.mcpAllowance,
      accessLevel: access.level,
      localMachine,
      ...(classifyMcpCall === undefined ? {} : { classifyMcpCall }),
      ...(wiring.getAccounts === undefined ? {} : { getAccounts: wiring.getAccounts }),
    })
  } catch (error) {
    await access.dispose().catch(() => undefined)
    throw error
  }
  let journal: ExecutionJournal | undefined
  let ownsJournal = false
  const hostExecution: HostExecutionProvider | undefined = hostCapability?.execution
  const closeJournal = () => {
    if (ownsJournal) journal?.close()
  }
  try {
    if (hostExecution !== undefined) {
      if (wiring.execution?.journal !== undefined && wiring.execution.journal !== hostExecution.journal) {
        throw new Error(`OPTIONS_INVALID: ${name} cannot use another execution journal than the host-installed one. Next step: remove execution.journal and let the host provider own the shared journal.`)
      }
      if (wiring.execution?.path !== undefined && wiring.execution.path !== hostExecution.journal.path) {
        throw new Error(`OPTIONS_INVALID: ${name} cannot use another execution path than the host-installed one. Next step: remove execution.path and let the host provider own the shared journal.`)
      }
      journal = hostExecution.journal
    } else if (wiring.execution?.journal !== undefined) {
      journal = wiring.execution.journal
    } else {
      const executionPath = wiring.execution?.path ?? defaultExecutionPath(name)
      const workerId = wiring.execution?.workerId ?? randomUUID()
      const openDefaultJournal = (): ExecutionJournal => {
        let opened: ExecutionJournal | undefined
        try {
          opened = openExecutionJournal({
            path: executionPath,
            ...(wiring.execution?.path === undefined ? { hardenDir: true } : {}),
            ...(wiring.execution?.now === undefined ? {} : { now: wiring.execution.now }),
            ...(wiring.execution?.planTtlMs === undefined ? {} : { planTtlMs: wiring.execution.planTtlMs }),
            ...(wiring.execution?.resultMaxBytes === undefined ? {} : { resultMaxBytes: wiring.execution.resultMaxBytes }),
            ...(wiring.execution?.tombstoneMs === undefined ? {} : { tombstoneMs: wiring.execution.tombstoneMs }),
            workerId,
          })
          opened.prune()
          if (wiring.execution?.recover !== false) opened.recover()
          return opened
        } catch (openError) {
          opened?.close()
          const message = openError instanceof Error ? openError.message : String(openError)
          const locked = /database is locked|SQLITE_BUSY/i.test(message)
          return openUnavailableExecutionJournal(
            executionPath,
            locked
              ? "another OpenCode window is using it, try again"
              : message.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 160),
            locked
              ? "Close or wait for the other OpenCode window and try again."
              : "Fix or remove the damaged journal path and restart OpenCode.",
          )
        }
      }
      if (wiring.execution?.recover === true || existsSync(executionPath)) {
        journal = openDefaultJournal()
        ownsJournal = true
      } else {
        journal = createLazyExecutionJournal(openDefaultJournal, {
          path: executionPath,
          workerId,
          ...(wiring.execution?.now === undefined ? {} : { now: wiring.execution.now }),
        })
        ownsJournal = true
      }
    }
    if (wiring.execution?.recover === true && !ownsJournal) journal.recover()
  } catch (error) {
    closeJournal()
    await mcpGuard.dispose().catch(() => undefined)
    await access.dispose().catch(() => undefined)
    throw error
  }
  if (journal === undefined) throw new Error(`OPTIONS_INVALID: ${name} could not open its execution journal. Next step: pass a durable execution path.`)
  const executionJournal = journal
  const executionPackage = wiring.execution?.package ?? wiring.grant?.audience ?? name
  const planSecrets = new Map<string, { readonly value: unknown; readonly expiresAt: number; readonly timer?: ReturnType<typeof setTimeout> | undefined }>()
  return withCleanup([() => access.dispose(), () => mcpGuard.dispose(), () => { clearPlanSecrets(planSecrets); closeJournal(); return Promise.resolve() }], async () => {
    const telemetry = createRegisterTelemetry(manifest, wiring.telemetry)
    const toolList = context.tool.list
    const hostTools = toolList === undefined ? undefined : () => toolList.call(context.tool)
    const environment: CallEnvironment = prepare(
      manifest,
      handlers,
      accounts,
      access,
      async () => (await context.agent.list()).data,
      telemetry,
      wiring.telemetry,
      options,
      context.integration,
      context.principal,
      hostTools,
      executionJournal,
      executionPackage,
      hostExecution,
      hostCapability?.authenticateInvocation,
      localMachine,
      planSecrets,
      wiring.getAccounts,
      wiring.bindingContext,
    )
    // The RPC registration comes first: the bus wraps its events emitter, and every door reads the one writer. The
    // reader is filled before `register` returns, and no door can run before `setup` returns.
    let bus!: Bus
    const writer: BusReader = () => bus
    const rpc = await installRpc(context, environment, access.level, wiring.grant, writer)
    bus = createBus(name, rpc)
    return withCleanup([() => rpc.dispose()], async () => {
      const toolSurface = await createQuietSurface({
        connected: wiring.connected !== false,
        register: async () => {
          const tools = await installTools(context, environment, writer)
          return () => tools.dispose()
        },
      })
      return withCleanup([() => toolSurface.dispose()], async () => {
        const registration = {
          name,
          bus,
          async dispose() {
            // Remove tools and RPC before the guard and rules so no call can run unguarded during shutdown.
            await toolSurface.dispose().catch(() => undefined)
            await rpc.dispose().catch(() => undefined)
            await mcpGuard.dispose().catch(() => undefined)
            await access.dispose().catch(() => undefined)
            clearPlanSecrets(planSecrets)
            closeJournal()
          },
        } as Registration
        // Preserve the existing enumerable shape (`bus`, `dispose`, `name`) for callers inspecting registration keys.
        Object.defineProperty(registration, "setConnected", {
          value: (connected: boolean) => toolSurface.setConnected(connected),
          enumerable: false,
        })
        return registration
      })
    })
  })
}
