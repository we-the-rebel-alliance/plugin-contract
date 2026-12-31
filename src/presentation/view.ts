import type { PluginPresentation } from "./schema.ts"

/** One host-owned connection. The subject identifies the signed-in person, never a credential. */
export interface ConnectionTarget {
  readonly host: string
  readonly subject: string
  readonly workspace: string
  readonly provider: string
  readonly alias: string
  readonly attempt: string
}

export type ConnectionStage = "review" | "waiting" | "received" | "verifying" | "connected" | "cancelled" | "expired" | "failed" | "unavailable" | "ready"

/** Human-facing labels for the original target, supplied by the trusted host. */
export interface ConnectionSelection {
  readonly site: string
  readonly account: string
}

/** A selection is opt-in and bound to the original target, not to a later observation. */
export interface ConnectionSelectionInput extends ConnectionSelection {
  readonly target: ConnectionTarget
}

export interface ConnectionBrand {
  readonly name: string
  /** A six-digit CSS hex colour. */
  readonly accent?: string
  /** A local PNG data URL supplied by the deployment. */
  readonly icon?: string
}

export interface ConnectionInput {
  readonly presentation: PluginPresentation
  readonly stage: ConnectionStage
  readonly brand?: ConnectionBrand
  readonly providerIcon?: string
  /** Background specified by the selected artwork. */
  readonly providerBackground?: "light" | "dark" | "either"
  readonly theme?: "auto" | "light" | "dark"
  /** Host copy only. Do not pass an error message, redirect or instructions from a provider. */
  readonly title?: string
  readonly body?: string
  readonly account?: string
  /** Trusted host display labels for the intended site and account, tied to the original target. */
  readonly selection?: ConnectionSelectionInput
  /** Requested at review time. Replace with the actual grant after a fresh probe. */
  readonly scopes?: readonly string[]
  readonly target?: ConnectionTarget
  readonly observation?: {
    readonly target: ConnectionTarget
    readonly state: "ready" | "needs_sign_in" | "error"
    readonly grantedScopes: readonly string[]
  }
}

export interface ConnectionView {
  readonly stage: ConnectionStage
  readonly title: string
  readonly body: string
  readonly provider: string
  readonly accountLabel?: string
  readonly account?: string
  readonly selection?: ConnectionSelection
  readonly access: readonly { readonly scope: string; readonly description: string }[]
}

const messages = {
  review: ["Connect", "Review the requested access before continuing."],
  waiting: ["Waiting for approval", "Finish the steps in the window you opened."],
  received: ["Approval received", "Return to the app to check the connection."],
  verifying: ["Checking the connection", "Checking the selected account and the access it granted."],
  connected: ["Connected", "The selected account is ready."],
  unavailable: ["Connection unavailable", "Check your workspace settings or ask an administrator for help."],
  cancelled: ["Connection cancelled", "Return to the app to start again."],
  expired: ["This request expired", "Return to the app to start a new request."],
  failed: ["Connection failed", "Return to the app to review the account and try again."],
  ready: ["Ready", "This plugin needs no separate sign-in."],
} as const

const targetKeys = ["host", "subject", "workspace", "provider", "alias", "attempt"] as const

function validTarget(target: unknown): target is ConnectionTarget {
  if (typeof target !== "object" || target === null || Array.isArray(target)) return false
  const value = target as Record<string, unknown>
  return targetKeys.every(k => Object.hasOwn(target, k) && typeof value[k] === "string" && value[k].trim() !== "")
}

function exactTarget(target: unknown): target is ConnectionTarget {
  return validTarget(target) && Object.keys(target).length === targetKeys.length
}

function sameTarget(left: ConnectionTarget, right: ConnectionTarget): boolean {
  return targetKeys.every(k => left[k] === right[k])
}

function hasEvidence(input: ConnectionInput): boolean {
  const { target, observation } = input
  if (!validTarget(target) || observation?.state !== "ready" || !validTarget(observation.target) ||
      target.provider !== input.presentation.provider.id) return false
  if (!Array.isArray(observation.grantedScopes) ||
      !observation.grantedScopes.every(scope => typeof scope === "string" && scope.trim())) return false
  return sameTarget(target, observation.target)
}

const display = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value &&
  !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)

function selectionFor(input: ConnectionInput): ConnectionSelection | undefined {
  if (input.selection === undefined) return undefined
  const { selection, target } = input
  if (typeof selection !== "object" || selection === null || Array.isArray(selection) ||
      Object.keys(selection).some(key => !["target", "site", "account"].includes(key)) ||
      !Object.hasOwn(selection, "target") || !Object.hasOwn(selection, "site") || !Object.hasOwn(selection, "account") ||
      !display(selection.site, 200) || !display(selection.account, 200) || !exactTarget(selection.target)) {
    throw new Error("Invalid connection selection")
  }
  if (!validTarget(target) || !sameTarget(target, selection.target)) {
    throw new Error("Connection selection does not match the original target")
  }
  return { site: selection.site, account: selection.account }
}

/** A pure model for a native or browser client. A callback alone never confirms a connection. */
export function connectionView(input: ConnectionInput): ConnectionView {
  const { connection, provider } = input.presentation
  let stage = input.stage
  if (!Object.hasOwn(messages, stage)) throw new Error("Unknown connection stage")
  if (connection === undefined && stage !== "ready" && stage !== "unavailable") throw new Error("Plugin has no account flow")
  if (connection && stage === "ready") throw new Error("An account requires verification")
  const selection = selectionFor(input)
  if (stage === "connected" && !hasEvidence(input)) stage = input.observation ? "failed" : "verifying"
  const [title, body] = messages[stage]
  const matched = stage === input.stage && stage !== "failed"
  const scopes = stage === "connected" ? input.observation!.grantedScopes : stage === "review" ? input.scopes ?? [] : []
  const labels = connection?.scopeDescriptions ?? {}
  return {
    stage,
    provider: provider.label,
    title: matched && input.title ? input.title : stage === "review" ? title + " " + provider.label : title,
    body: matched && input.body ? input.body : stage === "review" ? connection!.instructions : body,
    ...(input.account && matched && connection ? { accountLabel: connection.accountLabel, account: input.account } : {}),
    ...(selection && connection && (stage === "review" || stage === "expired" || stage === "failed") ? { selection } : {}),
    access: [...new Set(scopes)].map(scope => ({
      scope,
      description: Object.hasOwn(labels, scope) ? labels[scope]! : scope,
    })),
  }
}
