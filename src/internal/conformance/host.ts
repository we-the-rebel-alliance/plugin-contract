/**
 * T1, the host gate on the real embedded OpenCode 2.5.1 host.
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
 * - a non-read method over RPC with an allow rule and no grant is refused (LD-5, `T1.rpc-confirmation`);
 * - a grant for one alias allows its own MCP tool, and the host denies another alias's with `PERMISSION_DENIED`, each
 *   assert bounded so a rule that asks is a finding and not a hang (`T1.grant-alias`);
 * - a pinned tool matches the manifest and its signature stays within the Code Mode budget (`T1.pinned`);
 * - two aliases ask for a missing account and refuse an unknown one against the running plugin (`T1.accounts`);
 * - every event the run wrote validates against the contract's catalogue, every call left its event, and a ready account
 *   left its sign-in (`T1.telemetry`).
 *
 * An unsupported release must refuse with `HOST_UNTESTED` and a next step, unless `allowUntestedHost` is true.
 */
import { effectFor, evaluate, serverOf, sessionRules, toolAction, type AccessLevel, type PermissionRule } from "../../access.ts"
import { canonicalJson, hostInRange, OPENCODE_RANGE, type Manifest } from "../../manifest.ts"
import { createHost, type AssertResult, type HostRun } from "../host/index.ts"
import type { RecordedPrincipalCase } from "./fixture.ts"
import { principalCaseFindings } from "./principals.ts"
import { error, warning, type Finding } from "./report.ts"
import { telemetryFindings, telemetryStart } from "./telemetry.ts"

/** The primary release the contract is built and tested against. */
export const SUPPORTED_HOST = "2.6.4"

/** Temporary 1-release compatibility floor while hosts upgrade from 2.5.1 to 2.6.4. */
export const FLOOR_HOST = "2.5.1"

/** The first release outside the v0 range, for the unsupported-host check. */
export const UNSUPPORTED_HOST = "2.7.0"

/** The Node major a real host needs: `@opencode/sdk` 2.6.4 uses `await using`. */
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

/** What a T1 check found, the real run it judged, and the check ids that ran. */
export interface HostInspection {
  readonly findings: readonly Finding[]
  readonly run?: HostRun | undefined
  readonly checks?: readonly string[] | undefined
}

/** Every T1 finding for one host, and the real run when it happened. */
export async function inspectHost(directory: string, manifest: Manifest, host: string, options: { readonly accounts?: readonly string[]; readonly realAccounts?: boolean | undefined; readonly accountMethod?: string | undefined; readonly accountCursor?: { readonly method?: unknown; readonly account?: unknown; readonly other?: unknown } | undefined; readonly inputs?: Readonly<Record<string, unknown>>; readonly principals?: readonly RecordedPrincipalCase[] | undefined } = {}): Promise<HostInspection> {
  const runtime = hostRuntimeProblem()
  if (runtime !== undefined) return { findings: [runtime] }
  const supported = hostInRange(host)
  const pluginOptions = { access: "all", ...(options.accounts === undefined || options.accounts.length === 0 ? {} : { accounts: Object.fromEntries(options.accounts.map((alias) => [alias, {}])) }) }

  if (!supported) {
    const refused = await createHost({ directory, version: host, pluginId: manifest.plugin.name, options: { ...pluginOptions, allowUntestedHost: false } })
    try {
      if (refused.refusal === undefined) {
        return {
          run: refused,
          findings: [
            error("T1.unsupported-host", `OpenCode ${host} is outside ${OPENCODE_RANGE}, and the plugin ${refused.failure === undefined ? "started" : `failed with "${refused.failure}"`} instead of refusing with HOST_UNTESTED`, {
              path: "capabilities.plugin.host",
              fix: "Refuse an untested host with HOST_UNTESTED and a next step, unless options.allowUntestedHost is true.",
            }),
          ],
        }
      }
      const findings: Finding[] = []
      if (!refused.refusal.includes("Next step: ")) findings.push(error("T1.unsupported-host", `the refusal of OpenCode ${host} reads "${refused.refusal.slice(0, 160)}", and every failure reads CODE: What happened. Next step: What to do.`, { path: "capabilities.plugin.host" }))
      return { run: refused, findings, checks: ["T1.unsupported-host"] }
    } finally {
      await refused.close()
    }
  }

  const telemetry = telemetryStart(manifest)
  const run = await createHost({ directory, version: host, pluginId: manifest.plugin.name, options: pluginOptions })
  try {
    if (run.refusal !== undefined) {
      return {
        run,
        findings: [error("T1.load", `the plugin refused OpenCode ${host}, which its manifest says it supports: ${run.refusal.slice(0, 160)}`, { path: "capabilities.plugin.host" })],
      }
    }
    if (run.failure !== undefined) {
      const dependency = run.failure.includes("@opencode/sdk") ? "@opencode/sdk" : run.failure.includes("@opencode/plugin") ? "@opencode/plugin" : undefined
      return {
        run,
        findings: [
          dependency === undefined
            ? error("T1.load", `${manifest.plugin.name} does not load on OpenCode ${host}: ${run.failure}`, { path: run.entry ?? "package.json", fix: "Build the plugin and fix the error setup reports." })
            : error("T1.host", `the conformance host cannot load ${dependency}`, { path: "package.json", fix: `Add ${dependency} 2.6.4 as a devDependency and run T1 again.` }),
        ],
      }
    }
    if (run.definition === undefined) return { run, findings: [error("T1.load", `${manifest.plugin.name} loads on OpenCode ${host} and exports no Plugin.define({ id, setup }) value`, { path: "package.json" })] }

    const findings: Finding[] = []
    if (run.definition.id !== manifest.plugin.name) findings.push(error("T1.id", `the plugin's id is ${run.definition.id}, and capabilities.plugin.name is ${manifest.plugin.name}`, { path: "package.json" }))
    if (run.namespace === undefined) findings.push(error("T1.doors", `${manifest.plugin.name} registers no tool namespace`, { path: run.entry, fix: "Call ctx.tool.namespace({ name, description }) before adding tools." }))
    else if (run.namespace.name !== manifest.plugin.name) findings.push(error("T1.doors", `the tool namespace is ${run.namespace.name}, and the plugin's name is ${manifest.plugin.name}`, { path: run.entry }))
    findings.push(...doorFindings(manifest, run))
    findings.push(...codemodeFindings(manifest, run))
    findings.push(...methodFindings(manifest, run))
    findings.push(...eventFindings(manifest, run))
    findings.push(...pinnedFindings(manifest, run))
    findings.push(...(await permissionFindings(directory, manifest, host, run, pluginOptions, options.accounts ?? [])))
    findings.push(...(await policyFindings(directory, manifest, host, pluginOptions, options.accounts ?? [])))
    findings.push(...(await rpcFindings(manifest, run, options.inputs ?? {}, options.accounts ?? [])))
    findings.push(...(await replayFindings(manifest, run, options.inputs ?? {}, options.accounts ?? [])))
    findings.push(...(await grantAliasFindings(manifest, run, options.accounts ?? [])))
    if (options.realAccounts === true) findings.push(...(await accountFindings(manifest, run, options.accounts ?? [], options.inputs ?? {}, options.accountMethod, options.accountCursor)))
    if (run.rpc !== undefined) findings.push(...(await telemetryFindings(manifest, run, telemetry, directory)))
    if ((options.principals ?? []).length > 0) findings.push(...(await principalCaseFindings(directory, manifest, host, pluginOptions, options.principals ?? [])))
    const checks = ["T1.id", "T1.doors", "T1.codemode", "T1.methods", "T1.events", "T1.pinned", "T1.permissions", "T1.policies"]
    if (run.rpc !== undefined) checks.push("T1.rpc-confirmation", "T1.telemetry")
    if (Object.values(manifest.methods).some((item) => item.commits !== undefined)) checks.push("T1.replay-safe")
    if (grantAliasApplies(manifest, options.accounts ?? [])) checks.push("T1.grant-alias")
    if (options.realAccounts === true && manifest.accounts !== undefined && (options.accounts ?? []).length >= 2) checks.push("T1.accounts")
    if ((options.principals ?? []).length > 0) checks.push("T1.principal-claims")
    return { run, findings, checks }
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
export async function hostFindings(directory: string, manifest: Manifest, host: string, options: { readonly accounts?: readonly string[]; readonly realAccounts?: boolean | undefined; readonly accountMethod?: string | undefined; readonly accountCursor?: { readonly method?: unknown; readonly account?: unknown; readonly other?: unknown } | undefined; readonly inputs?: Readonly<Record<string, unknown>>; readonly principals?: readonly RecordedPrincipalCase[] | undefined } = {}): Promise<Finding[]> {
  return [...(await inspectHost(directory, manifest, host, options)).findings]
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
async function permissionFindings(directory: string, manifest: Manifest, host: string, all: HostRun, options: Readonly<Record<string, unknown>>, aliases: readonly string[]): Promise<Finding[]> {
  const findings: Finding[] = []
  if (all.agents.every((agent) => agent.permissions.length === 0)) {
    return [error("T1.permissions", `${manifest.plugin.name} installs no permission rules, so an agent keeps its own defaults`, { path: "src/index.ts", fix: "Generate the access rules into every agent with ctx.agent.transform, as contract §6 requires." })]
  }
  const levels = Object.values(manifest.methods).every((item) => item.class === "read" && item.effect === undefined) ? (["all"] as const) : (["all", "ask-changes", "read-only"] as const)
  for (const level of levels) {
    const run = level === "all" ? all : await createHost({ directory, version: host, pluginId: manifest.plugin.name, options: { ...options, access: level } })
    try {
      if (run.failure !== undefined) continue
      for (const agent of run.agents) {
        // An agent whose last catch-all rule is deny is narrowed by its own configuration, which a plugin must not
        // widen; the access rules cannot decide it. The primary agents are the ones the transform guards.
        if (evaluate(agent.permissions, "*", "*") === "deny") continue
        for (const [method, item] of Object.entries(manifest.methods)) {
          const expected = effectFor(item, level as AccessLevel)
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
): Promise<Finding[]> {
  const run = await createHost({
    directory,
    version: host,
    pluginId: manifest.plugin.name,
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

/**
 * Replay-safe commit idempotency (`#186`): replaying a completed commit with the same `planId` returns the first
 * result without re-executing or failing with `PLAN_USED`.
 */
async function replayFindings(
  manifest: Manifest,
  run: HostRun,
  inputs: Readonly<Record<string, unknown>>,
  aliases: readonly string[],
): Promise<Finding[]> {
  const findings: Finding[] = []
  const account = aliases[0]
  const name = manifest.plugin.name
  const sessionID = await run.session([{ action: "*", resource: "*", effect: "allow" }])
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (item.commits === undefined || method.startsWith("mcp:")) continue
    const planMethod = item.commits
    const planInput = {
      ...(inputs[planMethod] ?? {}),
      ...(account !== undefined && manifest.methods[planMethod]?.accounts !== "none" ? { account } : {}),
    }
    const planned = await run.invokeTool(`${name}.${planMethod}`, planInput, { sessionID, codemode: true })
    const planId = planned.ok && planned.output !== null && typeof planned.output === "object" ? (planned.output as { planId?: unknown }).planId : undefined
    if (typeof planId !== "string" || planId === "") continue
    const first = await run.invokeTool(`${name}.${method}`, { planId }, { sessionID, codemode: true })
    if (!first.ok) continue
    const second = await run.invokeTool(`${name}.${method}`, { planId }, { sessionID, codemode: true })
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
  }
  return findings
}

/** LD-5: a non-read RPC method with an allow rule and no grant is refused; with no permission check it runs. */
async function rpcFindings(manifest: Manifest, run: HostRun, inputs: Readonly<Record<string, unknown>>, aliases: readonly string[]): Promise<Finding[]> {
  if (run.rpc === undefined) return []
  const findings: Finding[] = []
  const rules: PermissionRule[] = [{ action: "*", resource: "*", effect: "allow" }]
  const account = aliases[0]
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (item.class === "read" || method.startsWith("mcp:")) continue
    let input = { ...(inputs[method] ?? {}) } as Record<string, unknown>
    if (item.commits !== undefined) {
      // A commit takes only the planId its planning method answered; plan first, as a person would.
      const planInput = {
        ...(inputs[item.commits] ?? {}),
        ...(account !== undefined && manifest.methods[item.commits]?.accounts !== "none" ? { account } : {}),
      }
      const planned = await run.call(item.commits, planInput, { rules })
      const planId = planned.ok && planned.output !== null && typeof planned.output === "object" ? (planned.output as { planId?: unknown }).planId : undefined
      if (typeof planId !== "string") {
        findings.push(warning("T1.rpc-confirmation", `${method} commits ${item.commits}, whose plan did not answer a planId, so LD-5 is unproven for it`, { path: `capabilities.methods.${method}` }))
        continue
      }
      input = { planId }
    } else if (account !== undefined && item.accounts === "optional" && input["account"] === undefined) {
      input = { ...input, account }
    }
    const answer = await run.call(method, input, { rules })
    if (answer.ok || answer.code !== "PERMISSION_DENIED") {
      findings.push(error("T1.rpc-confirmation", `${method} is class ${item.class} and its RPC call ran with an allow rule and no grant${answer.ok ? "" : ` (${answer.code})`}`, { path: `capabilities.methods.${method}`, fix: "Refuse a non-read method over RPC unless an ask was answered or a valid action grant verifies (contract §8)." }))
    }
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
function grantAliasApplies(manifest: Manifest, aliases: readonly string[]): boolean {
  return (
    aliases.length >= 2 &&
    Object.keys(manifest.methods).some((method) => method.startsWith("mcp:")) &&
    manifest.sources.some((entry) => (entry.operations ?? []).some((operation) => !operation.includes(".")))
  )
}

/** The most time one assert may take: a rule the host turns into an ask never answers on its own. Exported so a test can measure the bound. */
export const GRANT_ASSERT_TIMEOUT_MS = 1_500

/** One assert, answered by the host or by the clock; a never-answering ask is a `TIMEOUT`, never a hang. */
async function assertWithin(run: HostRun, input: { readonly sessionID: string; readonly action: string; readonly resources: readonly string[] }): Promise<AssertResult> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<AssertResult>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, code: "TIMEOUT", message: `the host did not answer the assert for ${input.action} within ${GRANT_ASSERT_TIMEOUT_MS} ms` }), GRANT_ASSERT_TIMEOUT_MS)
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
export async function grantAliasFindings(manifest: Manifest, run: HostRun, aliases: readonly string[]): Promise<Finding[]> {
  if (!grantAliasApplies(manifest, aliases)) return []
  const source = manifest.sources.find((entry) => (entry.operations ?? []).some((operation) => !operation.includes(".")))
  if (source === undefined) return []
  const operation = (source.operations ?? []).find((entry) => !entry.includes("."))
  const first = aliases[0]
  const second = aliases[1]
  if (operation === undefined || first === undefined || second === undefined) return []
  const works = serverOf(manifest.plugin.name, first, aliases)
  const other = serverOf(manifest.plugin.name, second, aliases)
  if (!works.ok || !other.ok) return []
  const fenced = sessionRules(source, { source: source.id, account: first }, aliases)
  if (!fenced.ok) {
    return [error("T1.grant-alias", `a grant for ${first} could not compile to session rules: ${fenced.problems.join("; ")}`, { path: `capabilities.sources.${source.id}`, fix: "Declare an operation that derives a fenced rule for each alias." })]
  }
  const allowed = toolAction(works.value, operation)
  const denied = toolAction(other.value, operation)
  const sessionID = await run.session(fenced.value)
  const findings: Finding[] = []
  const own = await assertWithin(run, { sessionID, action: allowed, resources: ["*"] })
  if (!own.ok) {
    findings.push(
      error("T1.grant-alias", `a grant for ${first} does not allow its own tool ${allowed} (${own.code}: ${own.message})`, {
        path: `capabilities.sources.${source.id}`,
        fix: "Derive the fenced rule from operationRule, so the granted alias's MCP tool is allowed.",
      }),
    )
  }
  const crossed = await assertWithin(run, { sessionID, action: denied, resources: ["*"] })
  if (crossed.ok) {
    findings.push(
      error("T1.grant-alias", `a grant for ${first} allows ${second}'s tool ${denied}, so one alias can reach another alias's tools`, {
        path: `capabilities.sources.${source.id}`,
        fix: "Compile the grant to the granted alias's server only, never to a wildcard that matches another alias.",
      }),
    )
  } else if (crossed.code !== "PERMISSION_DENIED") {
    findings.push(
      error("T1.grant-alias", `a grant for ${first} does not deny ${second}'s tool ${denied} with PERMISSION_DENIED: the host answered ${crossed.code} (${crossed.message})`, {
        path: `capabilities.sources.${source.id}`,
        fix: "Compile the grant to a deny for every other alias's server, so the other alias's tool is refused, not asked.",
      }),
    )
  }
  return findings
}

/** Two aliases, on the running plugin: a missing account and an unknown one are the contract's refusals. */
async function accountFindings(manifest: Manifest, run: HostRun, aliases: readonly string[], inputs: Readonly<Record<string, unknown>>, preferred?: string, cursor?: { readonly method?: unknown; readonly account?: unknown; readonly other?: unknown }): Promise<Finding[]> {
  if (manifest.accounts === undefined || aliases.length < 2) return []
  const method = preferred !== undefined && manifest.methods[preferred]?.accounts === "optional" ? preferred : Object.keys(manifest.methods).find((name) => manifest.methods[name]?.accounts === "optional" && !name.startsWith("mcp:"))
  if (method === undefined) return []
  const findings: Finding[] = []
  const base = inputs[method] ?? {}
  const missing = await run.call(method, base, {})
  if (missing.ok || missing.code !== "ACCOUNT_REQUIRED") findings.push(error("T1.accounts", `${method} with two aliases and no account answered ${missing.ok ? "a result" : missing.code}, not ACCOUNT_REQUIRED`, { path: `capabilities.methods.${method}.accounts` }))
  const unknown = await run.call(method, { ...base, account: "nobodyhere" }, {})
  if (unknown.ok || unknown.code !== "ACCOUNT_UNKNOWN") findings.push(error("T1.accounts", `${method} with the unknown alias nobodyhere answered ${unknown.ok ? "a result" : unknown.code}, not ACCOUNT_UNKNOWN`, { path: `capabilities.methods.${method}.accounts` }))
  const cursorMethod = typeof cursor?.method === "string" && manifest.methods[cursor.method] !== undefined ? cursor.method : method === "events_list" ? method : undefined
  const first = typeof cursor?.account === "string" && aliases.includes(cursor.account) ? cursor.account : aliases[0]
  const second = typeof cursor?.other === "string" && aliases.includes(cursor.other) ? cursor.other : aliases[1]
  if (cursorMethod !== undefined && first !== undefined && second !== undefined && first !== second) {
    const issued = await run.call(cursorMethod, { ...(inputs[cursorMethod] ?? {}), account: first }, {})
    const token = issued.ok && issued.output !== null && typeof issued.output === "object" ? (issued.output as { cursor?: unknown }).cursor : undefined
    if (typeof token === "string") {
      const crossed = await run.call(cursorMethod, { ...(inputs[cursorMethod] ?? {}), account: second, cursor: token }, {})
      if (crossed.ok || crossed.code !== "CURSOR_INVALID") findings.push(error("T1.accounts", `${first}'s cursor read under ${second} answered ${crossed.ok ? "a page" : crossed.code}, not CURSOR_INVALID`, { path: `capabilities.methods.${cursorMethod}.accounts` }))
    }
  }
  return findings
}
