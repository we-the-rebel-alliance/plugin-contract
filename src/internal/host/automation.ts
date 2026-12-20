/**
 * OpenCode 2.4 behaviours 2 and 3: the embedded `@opencode/sdk` host never runs automations, and
 * `experimental.schedule` is gone (automations are under `/api/experimental/automation`).
 *
 * A plugin test that needs a scheduled run uses the server host, or passes a scheduler override. The harness never
 * calls the removed client method: it routes every automation through `experimental.automation.create`, the 2.4
 * surface, and names the replacement when a host lacks it.
 */
import { HostError } from "./errors.ts"

/** The two OpenCode 2.4 hosts a plugin's tests run on. */
export type HostKind = "server" | "sdk"

/** A trigger, in the shape OpenCode 2.4's automation API takes. */
export type AutomationTrigger =
  | { readonly type: "at"; readonly at: string; readonly tz?: string | undefined }
  | { readonly type: "every"; readonly every: string; readonly tz?: string | undefined }
  | { readonly type: "cron"; readonly cron: string; readonly tz?: string | undefined }
  | { readonly type: "event"; readonly server: string; readonly event: string; readonly args?: Readonly<Record<string, unknown>> | undefined }

/** An action, in the shape OpenCode 2.4's automation API takes. */
export type AutomationAction =
  | { readonly type: "prompt"; readonly prompt: string; readonly to?: { readonly session: string } | { readonly subagent: string } | undefined }
  | { readonly type: "code"; readonly code: string; readonly args?: unknown }
  | { readonly type: "shell"; readonly command: string }

/** What a test creates: the API's input, with the fields a release test needs. */
export interface AutomationSpec {
  readonly name: string
  readonly trigger: AutomationTrigger
  readonly action: AutomationAction
  readonly tz?: string | undefined
  readonly expires?: string | undefined
}

/** The one automation call the harness uses to create an automation, and the one call it uses to run it. */
export interface AutomationApi {
  create(spec: AutomationSpec): Promise<{ readonly id: string }>
  run?(id: string): Promise<{ readonly id?: string } | undefined>
}

/** A client's experimental surface, as much as the harness reads. */
export interface AutomationClient {
  readonly experimental?:
    | {
        readonly automation?: AutomationApi | undefined
        /** Removed in 2.4; present only on an older fake, so the harness can prove it is not called. */
        readonly schedule?: unknown
      }
    | undefined
}

/** The result of asking a host to run an automation. */
export type AutomationRunResult = { readonly status: "ran"; readonly id: string } | { readonly status: "skipped"; readonly reason: string }

/** The result of asking a host to create an automation. */
export type AutomationResult = { readonly status: "created"; readonly id: string } | { readonly status: "skipped"; readonly reason: string }

/** Where an automation runs. */
export interface AutomationHost {
  readonly kind: HostKind
}

/**
 * Create an automation, or explain why this host cannot run one. `allowScheduler` is the scheduler override the
 * standard names: a test on the embedded host that supplies its own scheduler may create and run it.
 */
export async function createAutomation(host: AutomationHost, api: AutomationApi, spec: AutomationSpec, options: { readonly allowScheduler?: boolean | undefined } = {}): Promise<AutomationResult> {
  if (host.kind === "sdk" && options.allowScheduler !== true) {
    return { status: "skipped", reason: "the embedded @opencode/sdk host never runs automations; only @opencode/server starts the scheduler" }
  }
  const created = await api.create(spec)
  return { status: "created", id: created.id }
}

/** The 2.4 automation API from a client, or a `HOST_API_GONE` naming what to use instead. */
export function automationApi(client: AutomationClient): AutomationApi {
  const api = client.experimental?.automation
  if (api === undefined || typeof api.create !== "function") {
    const legacy = client.experimental?.schedule !== undefined
    throw new HostError(
      "HOST_API_GONE",
      legacy ? "experimental.schedule is gone from OpenCode 2.4" : "this host has no experimental.automation API",
      "create the automation with ctx.experimental.automation.create, which posts to /api/experimental/automation",
    )
  }
  return api
}

/**
 * Run an automation once, now, through `POST /api/experimental/automation/:automationID/run` (OpenCode 2.4.5).
 * A host without `run` is a `HOST_API_GONE` that names the 2.4.5 route, so a 2.4.1 host is told what to upgrade
 * rather than handed an obscure `TypeError`. The embedded `@opencode/sdk` host never runs automations, so a run on it
 * is skipped unless `allowScheduler` is set, exactly as `createAutomation` is.
 */
export async function runAutomation(host: AutomationHost, api: AutomationApi, id: string, options: { readonly allowScheduler?: boolean | undefined } = {}): Promise<AutomationRunResult> {
  if (host.kind === "sdk" && options.allowScheduler !== true) {
    return { status: "skipped", reason: "the embedded @opencode/sdk host never runs automations; only @opencode/server starts the scheduler" }
  }
  if (typeof api.run !== "function") {
    throw new HostError(
      "HOST_API_GONE",
      "this host has no experimental.automation.run, which OpenCode 2.4.5 adds",
      "run the automation with ctx.experimental.automation.run, which posts to /api/experimental/automation/:automationID/run",
    )
  }
  const answer = await api.run(id)
  return { status: "ran", id: answer?.id ?? id }
}
