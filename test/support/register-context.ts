/**
 * A synthetic OpenCode 2.5.1 context for the register's tests: agents, tools, sessions, permission asks and the real
 * RPC host fake from `rpc-host.ts`.
 *
 * It follows the host where the contract depends on it: a tool's effective id is `<namespace>_<tool>` with dots in the
 * namespace turned to underscores, agent rules are the base followed by the session's, and an ask waits for an answer
 * (this fake answers unless the test says otherwise). It is not a second implementation of OpenCode; it is the smallest
 * host whose behaviour the tests assert.
 */
import { createHash, randomUUID } from "node:crypto"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { evaluate, type PermissionRule } from "../../src/access.ts"
import type { HostPrincipal } from "../../src/credentials.ts"
import { createHostExecution, openExecutionJournal, type ExecutionJournal, type HostExecutionProvider, type HostExecutionRequest } from "../../src/execution.ts"
import { createHostRegistration, register, type HostCapability, type HostInvocationRequest, type RegisterContext } from "../../src/register.ts"
import { makeRpcHost, type RpcHost } from "./rpc-host.ts"

export interface TestAgent {
  readonly id: string
  permissions: PermissionRule[]
}

export interface TestSession {
  readonly agent?: string
  permissions?: PermissionRule[]
}

export interface RecordedTool {
  readonly id: string
  readonly tool: {
    readonly name: string
    readonly description: string
    readonly input: Readonly<Record<string, unknown>>
    readonly output: Readonly<Record<string, unknown>>
    readonly options: Readonly<Record<string, unknown>>
    execute(input: unknown, context: unknown): Promise<{ output?: unknown; content?: string; metadata?: Readonly<Record<string, unknown>> }>
  }
}

export interface Assertion {
  readonly sessionID: string
  readonly agent?: string
  readonly action: string
  readonly resources: readonly string[]
  readonly save?: readonly string[]
  readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string }
  readonly metadata?: Readonly<Record<string, unknown>>
}

/** One ask the fake host is holding, as `permission.list` reports it. */
export interface PendingAsk {
  readonly id: string
  readonly sessionID: string
  readonly action: string
  readonly resources: readonly string[]
  readonly save?: readonly string[]
  readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string }
  readonly metadata?: Readonly<Record<string, unknown>>
}

/** One vendor MCP tool already registered on the synthetic host, wrapped by the shared MCP guard. */
export interface MockMcpTool {
  /** The effective tool id and permission action, such as `demo_delete_item`. */
  readonly id: string
  /** The vendor tool name, such as `delete_item`. */
  readonly name: string
  /** The server namespace, such as `demo`; defaults to the prefix of `id`. */
  readonly namespace?: string
  readonly description?: string
  readonly input?: Readonly<Record<string, unknown>>
  readonly output?: Readonly<Record<string, unknown>>
  /** Whether its execute calls `ctx.permission.assert` like a real vendor MCP tool. Default true. */
  readonly assertPermission?: boolean
  /** What its execute returns, after its own permission assertion. */
  readonly run?: (input: unknown, context: unknown) => Promise<unknown> | unknown
}

export interface HarnessOptions {
  readonly agents?: readonly TestAgent[]
  readonly sessions?: Readonly<Record<string, TestSession>>
  readonly options?: Readonly<Record<string, unknown>>
  /** Host-asserted principal attached to `ctx.principal`. */
  readonly principal?: HostPrincipal
  /** Operator policies evaluated before permission.evaluate hooks, mirroring OpenCode 2.5.1 toolPolicy2. */
  readonly policies?: readonly PermissionRule[]
  /** Whether an ask is answered yes. Default true; a test that proves the refusal sets it false. */
  readonly answerAsks?: boolean
  /** Whether an ask waits for `releaseAsks`. Default false; a test that re-records or aborts while the ask waits sets it true. */
  readonly holdAsks?: boolean
  /** Tools the synthetic host exposes through `ctx.tool.list`; absent when the host exposes no tool list. */
  readonly hostTools?: readonly string[]
  /** Shared durable journal for the installed host execution provider. A fresh synthetic journal is opened by default. */
  readonly journal?: ExecutionJournal
  /** Explicit host execution provider for the trusted harness registrar; `null` leaves it without an execution provider. */
  readonly hostExecution?: HostExecutionProvider | null
  /** Custom authority resolver for the default installed provider. */
  readonly authorize?: HostExecutionProvider["authorize"]
  /** Trusted independent host measurement for spending actions. */
  readonly measure?: HostExecutionProvider["measure"]
  /** Optional preflight availability check for trusted host measurement. */
  readonly measurementAvailable?: HostExecutionProvider["measurementAvailable"]
  /** Host-controlled stable operation id for the default provider. */
  readonly operationId?: string | ((request: HostExecutionRequest) => string)
  /** Custom authenticated RPC invocation resolver; `null` leaves the capability without one. */
  readonly authenticateInvocation?: ((request: HostInvocationRequest) => { readonly sessionID: string; readonly agent: string; readonly consumer: string; readonly messageID?: string | undefined } | undefined | Promise<{ readonly sessionID: string; readonly agent: string; readonly consumer: string; readonly messageID?: string | undefined } | undefined>) | null
  /** Whether the harness uses the trusted registrar callback; false tests ordinary public `register` without a capability. */
  readonly installHostRegistration?: boolean
  /** Simulate OpenCode 2.6.7 Code Mode rewriting evaluate's source id to this enclosing execute call id. */
  readonly evaluateSourceParent?: string
  /** Simulate OpenCode 2.6.7 Code Mode rewriting only nested call ids to their enclosing execute call id. */
  readonly evaluateSourceParents?: Readonly<Record<string, string>>
  /** Vendor MCP tools already registered on the host before `register` runs. */
  readonly mcpTools?: readonly MockMcpTool[]
}

export interface Harness {
  readonly ctx: RegisterContext
  readonly agents: TestAgent[]
  readonly sessions: Map<string, TestSession>
  readonly tools: Map<string, RecordedTool>
  readonly assertions: Assertion[]
  readonly namespaces: { name: string; description: string }[]
  readonly rpc: RpcHost
  readonly journal: ExecutionJournal
  readonly hostExecution: HostExecutionProvider | undefined
  readonly capability: HostCapability | undefined
  /** Trusted-loader-controlled actual registration callback for this harness's capability (or public register when absent). */
  readonly register: (
    manifest: Parameters<typeof register>[1],
    handlers: Parameters<typeof register>[2],
    wiring?: Parameters<typeof register>[3],
  ) => ReturnType<typeof register>
  /** The asks currently waiting for an answer, as `permission.list` reports them. */
  readonly pending: () => readonly PendingAsk[]
  /** Flip whether an ask is answered, for a test that refuses first and retries the same plan. */
  readonly setAnswerAsks: (value: boolean) => void
  /** Resolve the next ask that is entered, for a test that acts while the ask waits. */
  readonly waitForAsk: () => Promise<void>
  /** Answer every held ask. */
  readonly releaseAsks: () => void
  /** Flip whether a later ask waits, so a retry can answer at once. */
  readonly setHoldAsks: (value: boolean) => void
}

const sessionRefusal = (sessionID: string) => Object.assign(new Error(`Session not found: ${sessionID}`), { _tag: "Session.NotFoundError" })
const askRefusal = (action: string, message?: string) => Object.assign(new Error(message === undefined ? `Permission denied: ${action}` : `Permission denied: ${message}`), { _tag: "Tool.Error" })

export function makeHarness(options: HarnessOptions = {}): Harness {
  const agents: TestAgent[] = (options.agents ?? [{ id: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] }]).map((agent) => ({ id: agent.id, permissions: [...agent.permissions] }))
  const sessions = new Map(Object.entries(options.sessions ?? { s1: { agent: "build" } }))
  type MutableTool = {
    id: string
    name: string
    description: string
    input: Readonly<Record<string, unknown>>
    output: Readonly<Record<string, unknown>>
    options: Readonly<Record<string, unknown>>
    execute(input: unknown, context: unknown): Promise<{ output?: unknown; content?: string; metadata?: Readonly<Record<string, unknown>> }>
  }
  const tools = new Map<string, { id: string; tool: MutableTool }>()
  const assertions: Assertion[] = []
  const namespaces: { name: string; description: string }[] = []
  let answerAsks = options.answerAsks ?? true
  let holdAsks = options.holdAsks ?? false
  const askListeners: (() => void)[] = []
  const heldAsks = new Map<string, { ask: PendingAsk; resolve: () => void; reject: (error: unknown) => void }>()
  let askCount = 0
  const rpc = makeRpcHost()
  type FakePermissionEvent = {
    readonly sessionID: string
    readonly agent?: string | undefined
    readonly action: string
    readonly resources: readonly string[]
    readonly metadata?: Record<string, unknown> | undefined
    readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string } | undefined
    effect: "allow" | "deny" | "ask"
    message?: string | undefined
  }
  const evaluateHooks = new Set<(event: FakePermissionEvent) => void | Promise<void>>()
  const policies = options.policies ?? []

  const rulesFor = (sessionID: string, agentID?: string): readonly PermissionRule[] => {
    const session = sessions.get(sessionID)
    if (session === undefined) throw sessionRefusal(sessionID)
    const agent = agents.find((held) => held.id === (agentID ?? session.agent))
    return [...(agent?.permissions ?? []), ...(session.permissions ?? [])]
  }

  const ctx: RegisterContext = {
    ...(options.options === undefined ? {} : { options: options.options }),
    ...(options.principal === undefined ? {} : { principal: options.principal }),
    agent: {
      async list() {
        return { data: agents.map((agent) => ({ id: agent.id, permissions: [...agent.permissions] })) }
      },
      async transform(callback) {
        callback({
          list: () => agents,
          update(id, update) {
            const agent = agents.find((held) => held.id === id)
            if (agent !== undefined) update(agent as { permissions: PermissionRule[] })
          },
        })
        return { dispose: async () => {} }
      },
      async get(input) {
        const agent = agents.find((held) => held.id === input.agentID)
        if (agent === undefined) throw Object.assign(new Error(`Agent not found: ${input.agentID}`), { _tag: "Agent.NotFoundError" })
        return { data: { permissions: agent.permissions } }
      },
    },
    tool: {
      async transform(callback) {
        const added: string[] = []
        const removed: { id: string; held: { id: string; tool: MutableTool } }[] = []
        let namespace: string | undefined
        callback({
          namespace(value: { readonly name: string; readonly description: string }) {
            namespace = value.name
            namespaces.push(value)
          },
          add(tool: { readonly name: string }) {
            const id = namespace === undefined ? tool.name : `${namespace.replaceAll(".", "_")}_${tool.name}`
            const mutable = tool as unknown as MutableTool
            tools.set(id, { id, tool: mutable })
            added.push(id)
          },
          list: () => [...tools.values()].map((record) => record.tool),
          update(id: string, update: (tool: MutableTool) => void) {
            const record = tools.get(id)
            if (record !== undefined) update(record.tool)
          },
          remove(id: string) {
            const held = tools.get(id)
            if (held !== undefined) {
              removed.push({ id, held })
              tools.delete(id)
            }
          },
        })
        return {
          async dispose() {
            for (const id of added) tools.delete(id)
            for (const held of removed) tools.set(held.id, held.held)
          },
        }
      },
      ...(options.hostTools === undefined ? {} : { async list() { return (options.hostTools ?? []).map((name) => ({ id: name, name })) } }),
    },
    session: {
      async get(input) {
        const session = sessions.get(input.sessionID)
        if (session === undefined) throw sessionRefusal(input.sessionID)
        return session
      },
    },
    permission: {
      async hook(name, callback) {
        if (name !== "evaluate") return { dispose: async () => {} }
        evaluateHooks.add(callback)
        return {
          dispose: async () => {
            evaluateHooks.delete(callback)
          },
        }
      },
      async assert(input) {
        assertions.push({
          sessionID: input.sessionID,
          ...(input.agent === undefined ? {} : { agent: input.agent }),
          action: input.action,
          resources: input.resources,
          ...(input.save === undefined ? {} : { save: input.save }),
          ...(input.source === undefined ? {} : { source: input.source }),
          ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
        })
        const rules = rulesFor(input.sessionID, input.agent)
        let effect: PermissionRule["effect"] = "allow"
        for (const resource of input.resources.length === 0 ? ["*"] : input.resources) {
          const found = evaluate(rules, input.action, resource)
          if (found === "deny") throw askRefusal(input.action)
          if (found === "ask") effect = "ask"
        }
        const policyEffect = policies.reduce<PermissionRule["effect"] | undefined>((acc, rule) => {
          const matchesAction = rule.action === "tool.use" || rule.action === input.action || rule.action === "*"
          const matchesResource = rule.resource === "*" || rule.resource === `${input.action}:*` || rule.resource === `${input.action.replaceAll(".", "_")}:*`
          if (!matchesAction || !matchesResource) return acc
          return rule.effect
        }, undefined)
        if (policyEffect === "deny") {
          for (const listener of askListeners.splice(0)) listener()
          throw askRefusal(input.action)
        }
        const event: FakePermissionEvent = {
          sessionID: input.sessionID,
          ...(input.agent === undefined ? {} : { agent: input.agent }),
          action: input.action,
          resources: input.resources,
          ...(input.metadata === undefined ? {} : { metadata: input.metadata as Record<string, unknown> }),
          effect,
          ...(input.source === undefined
            ? {}
            : {
                source:
                  options.evaluateSourceParent !== undefined
                    ? { type: "tool" as const, messageID: input.source.messageID, id: options.evaluateSourceParent }
                    : options.evaluateSourceParents?.[input.source.id] !== undefined
                      ? { type: "tool" as const, messageID: input.source.messageID, id: options.evaluateSourceParents[input.source.id]! }
                      : input.source,
              }),
        }
        for (const callback of evaluateHooks) await callback(event)
        if (event.effect === "deny") {
          for (const listener of askListeners.splice(0)) listener()
          throw askRefusal(input.action, event.message)
        }
        const settled: PermissionRule["effect"] = policyEffect === "ask" ? "ask" : event.effect
        if (settled === "ask" && !answerAsks) {
          for (const listener of askListeners.splice(0)) listener()
          throw askRefusal(input.action)
        }
        if (settled === "ask" && holdAsks) {
          const ask: PendingAsk = {
            id: `ask_${++askCount}`,
            sessionID: input.sessionID,
            action: input.action,
            resources: input.resources,
            ...(input.save === undefined ? {} : { save: input.save }),
            ...(input.source === undefined ? {} : { source: input.source }),
            ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
          }
          await new Promise<void>((resolve, reject) => {
            heldAsks.set(ask.id, { ask, resolve, reject })
            for (const listener of askListeners.splice(0)) listener()
          })
          return
        }
        for (const listener of askListeners.splice(0)) listener()
      },
      async list(input) {
        return [...heldAsks.values()].map((held) => held.ask).filter((ask) => ask.sessionID === input.sessionID)
      },
      async reply(input) {
        const held = heldAsks.get(input.requestID)
        if (held === undefined) return
        heldAsks.delete(input.requestID)
        if (input.decision === "reject") held.reject(askRefusal(held.ask.action))
        else held.resolve()
      },
    },
    rpc: {
      register: (definition, handlers) => rpc.register(definition as never, handlers as never),
    },
  }

  for (const fixture of options.mcpTools ?? []) {
    const namespace = fixture.namespace ?? fixture.id.slice(0, Math.max(0, fixture.id.lastIndexOf("_")))
    const record: { id: string; tool: MutableTool } = {
      id: fixture.id,
      tool: {
        id: fixture.id,
        name: fixture.name,
        description: fixture.description ?? `Mock MCP tool ${fixture.name}.`,
        input: fixture.input ?? { type: "object", additionalProperties: true },
        output: fixture.output ?? { type: "object", additionalProperties: true },
        options: { namespace, codemode: true },
        async execute(input, call) {
          const context = call as { readonly sessionID: string; readonly agent?: string | undefined; readonly messageID?: string | undefined; readonly id?: string | undefined }
          if (fixture.assertPermission !== false) {
            await ctx.permission.assert({
              sessionID: context.sessionID,
              ...(context.agent === undefined ? {} : { agent: context.agent }),
              action: fixture.id,
              resources: ["*"],
              save: ["*"],
              metadata: { input: input ?? {} },
              source: { type: "tool", messageID: context.messageID ?? "msg_1", id: context.id ?? "call_1" },
            })
          }
          if (fixture.run === undefined) return { output: { ok: true }, content: "ok" }
          const result = await fixture.run(input, call)
          return result === undefined ? { output: { ok: true }, content: "ok" } : (result as { output?: unknown; content?: string; metadata?: Readonly<Record<string, unknown>> })
        },
      },
    }
    tools.set(fixture.id, record)
  }

  const dataRoot = process.env["XDG_DATA_HOME"] ?? tmpdir()
  const supplied = options.hostExecution === undefined ? undefined : options.hostExecution === null ? null : options.hostExecution
  const journal = supplied?.journal ?? options.journal ?? openExecutionJournal({ path: join(dataRoot, "opencode", "test-harness", `${randomUUID()}.sqlite`) })
  const hostPrincipal: HostPrincipal = options.principal ?? { actor: { kind: "person", id: "person:test" } }
  const access = typeof options.options?.["access"] === "string" ? options.options["access"] : "all"
  const hostExecution: HostExecutionProvider | undefined =
    supplied === null
      ? undefined
      : supplied ??
        createHostExecution({
          journal,
          authorize:
            options.authorize ??
            ((request) => {
              const operationId =
                typeof options.operationId === "function"
                  ? options.operationId(request)
                  : options.operationId ??
                    `op:${createHash("sha256")
                      .update(
                        JSON.stringify({
                          package: request.package,
                          plugin: request.plugin,
                          manifest: request.manifest,
                          method: request.method,
                          action: request.action ?? null,
                          account: request.account,
                          consumer: request.consumer,
                          sessionID: request.sessionID,
                          door: request.door,
                          input: request.input,
                          planId: request.planId ?? null,
                        }),
                      )
                      .digest("base64url")}`
              return {
                operationId,
                package: request.package,
                principal: hostPrincipal,
                credential: `credential:${request.account}`,
                policyVersion: "policy:test:1",
                authority: { access, grantRev: 1 },
                authorityExpiresAt: 4_102_444_800_000,
                targets: { package: request.package, plugin: request.plugin, account: request.account, resource: request.action ?? "plugin" },
              }
            }),
          ...(options.measure === undefined ? {} : { measure: options.measure }),
          ...(options.measurementAvailable === undefined ? {} : { measurementAvailable: options.measurementAvailable }),
        })
  const authenticateInvocation =
    options.authenticateInvocation === null
      ? undefined
      : options.authenticateInvocation ??
        ((request: HostInvocationRequest) => {
          const session = sessions.get(request.claimedSessionID)
          const agent = session?.agent ?? "build"
          return { sessionID: request.claimedSessionID, agent, consumer: request.claimedConsumer ?? agent, messageID: "msg_rpc" }
        })
  const capability: HostCapability | undefined =
    options.installHostRegistration === false || (hostExecution === undefined && authenticateInvocation === undefined)
      ? undefined
      : {
          ...(hostExecution === undefined ? {} : { execution: hostExecution }),
          ...(authenticateInvocation === undefined ? {} : { authenticateInvocation }),
        }
  const hostRegistration = capability === undefined ? undefined : createHostRegistration(capability)
  const registerWithHarness: Harness["register"] =
    hostRegistration === undefined
      ? (manifest, handlers, wiring = {}) => register(ctx, manifest, handlers, wiring)
      : (manifest, handlers, wiring = {}) => hostRegistration.register(ctx, manifest, handlers, wiring)

  return {
    ctx,
    agents,
    sessions,
    tools,
    assertions,
    namespaces,
    rpc,
    journal,
    hostExecution,
    capability,
    register: registerWithHarness,
    pending: () => [...heldAsks.values()].map((held) => held.ask),
    setAnswerAsks: (value) => void (answerAsks = value),
    waitForAsk: () => new Promise<void>((resolve) => askListeners.push(resolve)),
    releaseAsks: () => {
      for (const [id, held] of [...heldAsks]) {
        heldAsks.delete(id)
        held.resolve()
      }
    },
    setHoldAsks: (value) => void (holdAsks = value),
  }
}

/** The permission rules the fake agent holds, for a test that checks the generated access. */
export function agentRules(harness: Harness, id = "build"): readonly PermissionRule[] {
  return harness.agents.find((agent) => agent.id === id)?.permissions ?? []
}
