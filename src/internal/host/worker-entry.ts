/**
 * The disposable child process that runs one isolated OpenCode host. All process-wide environment/fetch/network state
 * lives here, is installed before the plugin is imported, and is restored by the core on every exit path; the parent
 * process keeps only explicit IPC controls and its trusted adapter callbacks. A fresh process also guarantees that
 * captured fetch references and other network clients cannot see a parent wrapper or reach the real network.
 */
import childProcess from "node:child_process"
import dgram from "node:dgram"
import dns from "node:dns"
import http from "node:http"
import http2 from "node:http2"
import https from "node:https"
import net from "node:net"
import tls from "node:tls"
import {
  SyntheticRuntime,
  type SyntheticAdapterBridge,
  type SyntheticAdapterCallContext,
  type SyntheticAdapterOutcome,
  type SyntheticAsk,
  type SyntheticAskDecision,
  type SyntheticFetchRequest,
  type SyntheticMcpCall,
  type SyntheticProviderFixtureSpec,
} from "../synthetic.ts"
import {
  createHostCore,
  type HostRun,
  type HostWorkerInit,
  type HostWorkerSnapshot,
} from "./index.ts"

if (typeof process.send !== "function") throw new Error("the conformance host worker must run as an IPC child process")

/** Block every network client except the explicit synthetic fetch control; captured references are blocked too. */
function installNetworkIsolation(): void {
  const denied = (what: string) => (): never => {
    throw new Error(
      `NETWORK_DISABLED: the conformance host worker blocks ${what} outside the trusted synthetic provider fetch. Next step: use the syntheticProviderFixture fetch adapter; other network clients cannot be qualified.`,
    )
  }
  const raw = (value: unknown): Record<string, unknown> => value as Record<string, unknown>
  raw(net.Socket.prototype)["connect"] = denied("net.Socket.connect")
  raw(net)["connect"] = denied("net.connect")
  raw(net)["createConnection"] = denied("net.createConnection")
  raw(tls)["connect"] = denied("tls.connect")
  raw(http)["request"] = denied("http.request")
  raw(http)["get"] = denied("http.get")
  raw(https)["request"] = denied("https.request")
  raw(https)["get"] = denied("https.get")
  raw(http2)["connect"] = denied("http2.connect")
  raw(dgram)["createSocket"] = denied("dgram.createSocket")
  raw(dgram.Socket.prototype)["send"] = denied("dgram.Socket.send")
  raw(dgram.Socket.prototype)["bind"] = denied("dgram.Socket.bind")
  raw(dgram.Socket.prototype)["connect"] = denied("dgram.Socket.connect")
  raw(dns)["lookup"] = denied("dns.lookup")
  raw(dns)["resolve"] = denied("dns.resolve")
  for (const key of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"]) raw(childProcess)[key] = denied(`child_process.${key}`)
  const global = globalThis as unknown as Record<string, unknown>
  global["WebSocket"] = class BlockedWebSocket {
    constructor() {
      denied("WebSocket")()
    }
  }
}

installNetworkIsolation()

function send(message: unknown, callback?: () => void): void {
  try {
    process.send!(message, () => callback?.())
  } catch {
    // The parent may already have disconnected; the process is disposable.
    callback?.()
  }
}

let nextAdapterID = 0
const adapterPending = new Map<number, { readonly resolve: (value: unknown) => void; readonly reject: (error: Error) => void }>()

function callParent(kind: string, payload: Record<string, unknown>): Promise<unknown> {
  const id = ++nextAdapterID
  return new Promise<unknown>((resolve, reject) => {
    adapterPending.set(id, { resolve, reject })
    send({ type: "adapter-request", id, kind, payload })
  })
}

let runtime: SyntheticRuntime | undefined
let run: HostRun | undefined
let startupFailure: string | undefined
let initialised = false
let initResolve: ((value: HostWorkerInit) => void) | undefined
const initPromise = new Promise<HostWorkerInit>((resolve) => {
  initResolve = resolve
})
let queue: Promise<void> = Promise.resolve()
const enqueue = (task: () => Promise<void>): void => {
  queue = queue.then(task).catch(() => undefined)
}

function snapshotOf(): HostWorkerSnapshot {
  if (run === undefined) {
    return {
      host: "embedded-sdk",
      version: "",
      tools: [],
      agents: [],
      asks: [],
      calls: [],
      promptedAsks: [],
      providerRefusals: [],
      failure: startupFailure ?? "HOST_WORKER: the conformance host worker produced no host run",
    }
  }
  const definitionId = run.definition?.id
  const synthetic =
    runtime === undefined
      ? undefined
      : {
          plugin: runtime.plugin,
          accounts: runtime.accounts,
          options: runtime.options,
          inputs: runtime.inputs,
          expectedEffects: runtime.expectedEffects,
          mcpStatus: runtime.mcpStatus,
          state: runtime.state,
          effects: runtime.effects,
          requests: runtime.requests,
          prompts: runtime.prompts,
          mcpCalls: runtime.mcpCalls,
          providerErrors: runtime.providerErrors,
          mcpTools: runtime.mcpTools,
          hasMcpBackend: runtime.hasMcpBackend,
        }
  return {
    host: run.host,
    version: run.version,
    ...(run.entry === undefined ? {} : { entry: run.entry }),
    ...(definitionId === undefined ? {} : { definitionId }),
    ...(run.namespace === undefined ? {} : { namespace: run.namespace }),
    tools: run.tools,
    ...(run.rpc === undefined ? {} : { rpc: run.rpc }),
    agents: run.agents,
    asks: run.asks,
    calls: run.calls,
    ...(run.principal === undefined ? {} : { principal: run.principal }),
    ...(run.refusal === undefined ? {} : { refusal: run.refusal }),
    ...(run.failure === undefined ? {} : { failure: run.failure }),
    ...(run.sessionID === undefined ? {} : { sessionID: run.sessionID }),
    promptedAsks: run.promptedAsks,
    providerRefusals: run.providerRefusals,
    ...(synthetic === undefined ? {} : { synthetic }),
  }
}

function serializeError(error: unknown): { readonly name: string; readonly message: string; readonly code?: string } {
  const name = error instanceof Error ? error.name : "Error"
  const message = error instanceof Error ? error.message : String(error)
  const code = typeof error === "object" && error !== null && typeof (error as { readonly code?: unknown }).code === "string" ? (error as { readonly code: string }).code : undefined
  return { name, message: message.slice(0, 500), ...(code === undefined ? {} : { code }) }
}

async function handleMessage(message: unknown): Promise<void> {
  if (typeof message !== "object" || message === null) return
  const raw = message as Record<string, unknown>
  if (raw["type"] === "adapter-response") {
    const id = typeof raw["id"] === "number" ? raw["id"] : undefined
    if (id === undefined) return
    const pending = adapterPending.get(id)
    if (pending === undefined) return
    adapterPending.delete(id)
    if (raw["ok"] === true) pending.resolve(raw["value"])
    else {
      const error = typeof raw["error"] === "object" && raw["error"] !== null ? (raw["error"] as Record<string, unknown>) : {}
      const failure = new Error(typeof error["message"] === "string" ? error["message"] : "adapter control failed")
      if (typeof error["name"] === "string") failure.name = error["name"]
      if (typeof error["code"] === "string") (failure as Error & { code?: string }).code = error["code"]
      pending.reject(failure)
    }
    return
  }
  if (raw["type"] === "init") {
    initResolve?.(raw["init"] as HostWorkerInit)
    return
  }
  if (raw["type"] === "command") {
    const id = typeof raw["id"] === "number" ? raw["id"] : 0
    const name = typeof raw["name"] === "string" ? raw["name"] : ""
    const args = Array.isArray(raw["args"]) ? (raw["args"] as unknown[]) : []
    enqueue(async () => {
      try {
        if (!initialised || run === undefined) throw new Error(startupFailure ?? "the conformance host worker is unavailable")
        let value: unknown
        if (name === "call") value = await run.call(args[0] as string, args[1], args[2] as never)
        else if (name === "invokeTool") value = await run.invokeTool(args[0] as string, args[1], args[2] as never)
        else if (name === "invokeMcp") value = await run.invokeMcp!(args[0] as never)
        else if (name === "session") value = await run.session(args[0] as never)
        else if (name === "assert") value = await run.assert(args[0] as never)
        else if (name === "resetState") {
          if (runtime !== undefined) runtime.resetState()
          value = undefined
        } else if (name === "armUncertain") {
          if (runtime !== undefined) runtime.armUncertain(args[0] as string)
          value = undefined
        } else if (name === "clearUncertain") {
          if (runtime !== undefined) runtime.clearUncertain()
          value = undefined
        } else if (name === "close") {
          await run.close()
          send({ type: "command-result", id, ok: true, value: undefined }, () => {
            try {
              process.disconnect()
            } catch {
              // The parent may already have disconnected.
            }
            process.exit(0)
          })
          return
        } else throw new Error(`unknown worker command ${name}`)
        send({ type: "command-result", id, ok: true, value, snapshot: snapshotOf() })
      } catch (error) {
        send({ type: "command-result", id, ok: false, error: serializeError(error), snapshot: snapshotOf() })
      }
    })
  }
}

process.on("message", (message) => {
  void handleMessage(message)
})
process.on("disconnect", () => {
  process.exit(0)
})

const init = await initPromise
if (init.synthetic !== undefined) {
  const serialized = init.synthetic
  const bridge: SyntheticAdapterBridge = {
    hasFetch: serialized.hasFetch,
    hasAnswerAsk: serialized.hasAnswerAsk,
    hasMcpCall: serialized.hasMcpCall,
    fetch: (request: SyntheticFetchRequest, context: SyntheticAdapterCallContext): Promise<SyntheticAdapterOutcome> =>
      callParent("fetch", { request, context }) as Promise<SyntheticAdapterOutcome>,
    ask: (ask: SyntheticAsk): Promise<SyntheticAskDecision> => callParent("ask", { ask }) as Promise<SyntheticAskDecision>,
    mcpCall: (call: SyntheticMcpCall, context: SyntheticAdapterCallContext): Promise<SyntheticAdapterOutcome> =>
      callParent("mcp-call", { call, context }) as Promise<SyntheticAdapterOutcome>,
  }
  const spec: SyntheticProviderFixtureSpec = {
    plugin: serialized.plugin,
    accounts: serialized.accounts,
    options: serialized.options,
    state: serialized.state,
    inputs: serialized.inputs,
    expectedEffects: serialized.expectedEffects,
    mcpStatus: serialized.mcpStatus,
    ...(serialized.uncertain === undefined ? {} : { uncertain: serialized.uncertain }),
    ...(serialized.hasMcp ? { mcp: { tools: serialized.mcpTools } } : {}),
  }
  runtime = new SyntheticRuntime({ spec, pluginName: init.options.pluginId, bridge })
}
try {
  run = await createHostCore(init.options, runtime)
} catch (error) {
  startupFailure = `HOST_WORKER: the conformance host worker failed during setup: ${error instanceof Error ? error.message : String(error)}`
}
initialised = true
send({ type: "ready", snapshot: snapshotOf() })
