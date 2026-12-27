/**
 * Shared Computer-fetches-work pull wire for Decisions and Artifacts.
 *
 * Neither service calls into a person's Computer. The Computer fetches pending work over outbound HTTPS, runs it
 * locally through the catalogue broker, and posts one of four distinct outcomes back: `confirmed`, `failed`, `declined`,
 * or `uncertain`.
 *
 * Decisions `beta.6` keeps its existing `/v1/outbox/*` endpoints unchanged; both services share the envelope, waiting
 * heartbeat, result shape, press-proof trust-root contract, and RFC 8785 JCS choice digest helper defined here.
 *
 * Security note: until two independent reviewers approve the press-proof signer and verification flow, OpenCode's second
 * confirmation question stays enabled for every `act_commit`.
 */
import { createHash } from "node:crypto"
import * as z from "zod"
import { validator } from "./internal/validator.ts"
import { canonicalJson } from "./manifest/canonical.ts"

/** Existing Decisions `beta.6` endpoints, kept unchanged for backwards compatibility. */
export const DECISIONS_PRESS_ROUTES = Object.freeze({
  capabilities: "/v1/capabilities",
  claim: "/v1/outbox/claim",
  waiting: "/v1/outbox/{id}/waiting",
  receipt: "/v1/outbox/{id}/receipt",
})

/** Shared pull-wire endpoints for services adopting the canonical host-work routes directly. */
export const HOST_WORK_ROUTES = Object.freeze({
  list: "/v1/host-work",
  waiting: "/v1/host-work/{id}/waiting",
  result: "/v1/host-work/{id}/result",
})

export const HOST_WORK_KINDS = ["read", "act_preview", "act_commit"] as const
export type HostWorkKind = (typeof HOST_WORK_KINDS)[number]

export const HOST_WORK_CONSUMERS = ["decisions", "artifacts"] as const
export type HostWorkConsumer = (typeof HOST_WORK_CONSUMERS)[number]

export const HOST_WORK_ORIGIN_TYPES = ["card", "page"] as const
export type HostWorkOriginType = (typeof HOST_WORK_ORIGIN_TYPES)[number]

export const HOST_WORK_OUTCOMES = ["confirmed", "failed", "declined", "uncertain"] as const
export type HostWorkOutcome = (typeof HOST_WORK_OUTCOMES)[number]

export const HOST_WORK_WAKE_REASONS = ["visit", "user"] as const
export type HostWorkWakeReason = (typeof HOST_WORK_WAKE_REASONS)[number]

/** RFC 8785 JCS choice object bound into a press proof digest (`pressVersion: 1`). */
export interface PressChoice {
  readonly account: string
  readonly action: string
  readonly input: Readonly<Record<string, unknown>>
  readonly plugin: string
  readonly pluginVersion: string | null
}

/**
 * Explicit press-proof claims minted only by the authenticated human HTTP press endpoint.
 *
 * `pressedBy` identifies the authenticated human principal who pressed the card or button (which may differ from
 * `origin.ownerPrincipalId` on a shared card or page; the signer and verifier enforce membership/authority).
 */
export interface PressProofClaims {
  readonly workId: string
  readonly action: string
  readonly inputHash: string
  readonly account: string
  readonly pressedBy: string
  readonly iat: number
  readonly exp: number
  readonly jti?: string | undefined
  readonly kid?: string | undefined
}

/** Trust-root configuration describing how a plugin verifies a server-signed press proof. */
export interface PressProofTrustRoot {
  readonly issuer: string
  readonly audience: string
  readonly jwksUrl?: string | undefined
  readonly pinnedKeys?: readonly { readonly kid: string; readonly jwk: Readonly<Record<string, unknown>> }[] | undefined
  readonly maxTtlSec: number
}

export interface HostWorkOrigin {
  readonly type: HostWorkOriginType
  readonly id: string
  readonly ownerPrincipalId: string
  readonly consentHash?: string | undefined
}

export interface HostWorkRequest {
  readonly package: string
  readonly version: string
  readonly manifestHash?: string | undefined
  readonly source?: string | undefined
  readonly action?: string | undefined
  readonly account: string
  readonly input?: Readonly<Record<string, unknown>> | undefined
  readonly planId?: string | undefined
  readonly scope?: Readonly<Record<string, string | readonly string[]>> | undefined
  readonly cursor?: string | undefined
  readonly since?: string | undefined
  readonly pressProof?: PressProofClaims | undefined
}

export interface HostWorkEnvelope {
  readonly id: string
  readonly kind: HostWorkKind
  readonly consumer: HostWorkConsumer
  readonly workerId: string
  readonly attemptCount: number
  readonly lockedUntil: string
  readonly origin: HostWorkOrigin
  readonly request: HostWorkRequest
  readonly createdAt: string
  readonly expiresAt: string
}

export interface HostWorkWaiting {
  readonly id: string
  readonly workerId: string
  readonly attemptCount: number
  readonly lockedUntil: string
}

export type HostWorkResult =
  | {
      readonly id: string
      readonly workerId: string
      readonly attemptCount: number
      readonly idempotencyKey: string
      readonly outcome: "confirmed"
      readonly data?: unknown
      readonly answer?: unknown
      readonly next?: string | undefined
    }
  | {
      readonly id: string
      readonly workerId: string
      readonly attemptCount: number
      readonly idempotencyKey: string
      readonly outcome: "failed"
      readonly code: string
      readonly message: string
      readonly next?: string | undefined
      readonly retryAfterSec?: number | undefined
    }
  | {
      readonly id: string
      readonly workerId: string
      readonly attemptCount: number
      readonly idempotencyKey: string
      readonly outcome: "declined"
      readonly reason: string
      readonly next?: string | undefined
    }
  | {
      readonly id: string
      readonly workerId: string
      readonly attemptCount: number
      readonly idempotencyKey: string
      readonly outcome: "uncertain"
      readonly code: string
      readonly message: string
      readonly reconcileBy: "holder"
      readonly next?: string | undefined
    }

const SHA256_HASH = /^sha256:[0-9a-f]{64}$/
const ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?Z$/
const MAX_JCS_DEPTH = 64
const MAX_JCS_NODES = 100_000

function hasValidIsoUtc(value: string): boolean {
  const match = ISO_UTC.exec(value)
  if (match === null) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = Number(match[6])
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return false
  const parsed = new Date(ms)
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() + 1 === month &&
    parsed.getUTCDate() === day &&
    parsed.getUTCHours() === hour &&
    parsed.getUTCMinutes() === minute &&
    parsed.getUTCSeconds() === second
  )
}

function hasLoneSurrogate(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true
      index++
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true
    }
  }
  return false
}

function snapshotStrictJson(value: unknown, path: string, seen: Set<object>, depth: number, budget: { nodes: number }): unknown {
  if (depth > MAX_JCS_DEPTH) throw new TypeError(`${path}: nesting depth exceeds ${MAX_JCS_DEPTH}`)
  budget.nodes += 1
  if (budget.nodes > MAX_JCS_NODES) throw new TypeError(`${path}: JSON node count exceeds ${MAX_JCS_NODES}`)
  if (value === null) return null
  switch (typeof value) {
    case "boolean":
      return value
    case "number":
      if (!Number.isFinite(value)) throw new TypeError(`${path}: non-finite numbers are not valid RFC 8785 JCS values`)
      return value === 0 ? 0 : value
    case "string":
      if (hasLoneSurrogate(value)) throw new TypeError(`${path}: lone UTF-16 surrogates are not valid RFC 8785 JCS strings`)
      return value
    case "object":
      break
    default:
      throw new TypeError(`${path}: ${typeof value} is not a valid JSON value`)
  }
  const obj = value as object
  if (seen.has(obj)) throw new TypeError(`${path}: cyclic values are not valid JSON`)
  seen.add(obj)
  try {
    if (Array.isArray(value)) {
      if (value.length > MAX_JCS_NODES - budget.nodes) {
        throw new TypeError(`${path}: JSON node count exceeds ${MAX_JCS_NODES}`)
      }
      const out: unknown[] = new Array(value.length)
      for (let index = 0; index < value.length; index++) {
        if (!Object.hasOwn(value, index)) throw new TypeError(`${path}[${index}]: sparse arrays are not valid JSON`)
        out[index] = snapshotStrictJson(value[index], `${path}[${index}]`, seen, depth + 1, budget)
      }
      return out
    }
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) {
      throw new TypeError(`${path}: only plain objects are valid JSON values`)
    }
    const out: Record<string, unknown> = Object.create(null)
    for (const key of Object.keys(value)) {
      if (hasLoneSurrogate(key)) throw new TypeError(`${path}.${key}: lone UTF-16 surrogates are not valid JCS keys`)
      out[key] = snapshotStrictJson((value as Record<string, unknown>)[key], `${path}.${key}`, seen, depth + 1, budget)
    }
    return out
  } finally {
    seen.delete(obj)
  }
}

/**
 * Canonical RFC 8785 JCS JSON string for a {@link PressChoice} over the exact five fields
 * `account`, `action`, `input`, `plugin`, and `pluginVersion` (UTF-16 code-unit key sorting).
 */
export function pressChoiceCanonicalJson(choice: PressChoice): string {
  if (typeof choice !== "object" || choice === null || Array.isArray(choice)) {
    throw new TypeError("pressChoiceCanonicalJson: choice must be a plain object")
  }
  const choiceProto = Object.getPrototypeOf(choice)
  if (choiceProto !== Object.prototype && choiceProto !== null) {
    throw new TypeError("pressChoiceCanonicalJson: choice must be a plain object")
  }
  const account = choice.account
  const action = choice.action
  const input = choice.input
  const plugin = choice.plugin
  const pluginVersion = choice.pluginVersion
  if (typeof account !== "string" || typeof action !== "string" || typeof plugin !== "string") {
    throw new TypeError("pressChoiceCanonicalJson: account, action and plugin must be strings")
  }
  if (pluginVersion !== null && typeof pluginVersion !== "string") {
    throw new TypeError("pressChoiceCanonicalJson: pluginVersion must be a string or null")
  }
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new TypeError("pressChoiceCanonicalJson: input must be a plain object")
  }
  const projected: Record<string, unknown> = {
    account,
    action,
    input,
    plugin,
    pluginVersion,
  }
  const snapshot = snapshotStrictJson(projected, "choice", new Set(), 0, { nodes: 0 })
  return canonicalJson(snapshot)
}

/**
 * Compute `sha256:<64 lowercase hex digits>` over the RFC 8785 JCS UTF-8 bytes of a {@link PressChoice}.
 */
export function pressChoiceDigest(choice: PressChoice): string {
  const canonical = pressChoiceCanonicalJson(choice)
  return `sha256:${createHash("sha256").update(canonical, "utf8").digest("hex")}`
}

const isoUtcSchema = z
  .string()
  .regex(ISO_UTC, "must be a valid ISO-8601 UTC timestamp")
  .refine(hasValidIsoUtc, "must be a valid calendar ISO-8601 UTC timestamp")
const hashSchema = z.string().regex(SHA256_HASH, "must be sha256:<64 lowercase hex digits>")

const pressProofSchema = z
  .object({
    workId: z.string().min(1),
    action: z.string().min(1),
    inputHash: hashSchema,
    account: z.string().min(1),
    pressedBy: z.string().min(1),
    iat: z.number().int().nonnegative(),
    exp: z.number().int().nonnegative(),
    jti: z.string().min(1).optional(),
    kid: z.string().min(1).optional(),
  })
  .strict()
  .refine((proof) => proof.exp > proof.iat, "exp must be greater than iat")

const originSchema = z
  .object({
    type: z.enum(HOST_WORK_ORIGIN_TYPES),
    id: z.string().min(1),
    ownerPrincipalId: z.string().min(1),
    consentHash: hashSchema.optional(),
  })
  .strict()

const requestSchema = z
  .object({
    package: z.string().min(1),
    version: z.string().min(1),
    manifestHash: hashSchema.optional(),
    source: z.string().min(1).optional(),
    action: z.string().min(1).optional(),
    account: z.string().min(1),
    input: z.record(z.string(), z.unknown()).optional(),
    planId: z.string().min(1).optional(),
    scope: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional(),
    cursor: z.string().min(1).optional(),
    since: z.string().min(1).optional(),
    pressProof: pressProofSchema.optional(),
  })
  .strict()

const envelopeSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(HOST_WORK_KINDS),
    consumer: z.enum(HOST_WORK_CONSUMERS),
    workerId: z.string().min(1),
    attemptCount: z.number().int().min(1),
    lockedUntil: isoUtcSchema,
    origin: originSchema,
    request: requestSchema,
    createdAt: isoUtcSchema,
    expiresAt: isoUtcSchema,
  })
  .strict()
  .superRefine((env, ctx) => {
    if (env.kind === "read" && env.request.source === undefined) {
      ctx.addIssue({ code: "custom", path: ["request", "source"], message: "read work requires request.source" })
    }
    if ((env.kind === "act_preview" || env.kind === "act_commit") && env.request.action === undefined) {
      ctx.addIssue({ code: "custom", path: ["request", "action"], message: `${env.kind} work requires request.action` })
    }
    if (env.kind === "act_commit" && env.request.pressProof === undefined) {
      ctx.addIssue({ code: "custom", path: ["request", "pressProof"], message: "act_commit work requires request.pressProof" })
    }
    if (env.kind !== "act_commit" && env.request.pressProof !== undefined) {
      ctx.addIssue({ code: "custom", path: ["request", "pressProof"], message: `request.pressProof is only valid on act_commit work, not ${env.kind}` })
    }
    if (env.request.pressProof !== undefined) {
      if (env.request.pressProof.workId !== env.id) {
        ctx.addIssue({ code: "custom", path: ["request", "pressProof", "workId"], message: "pressProof.workId must match envelope id" })
      }
      if (env.request.action !== undefined && env.request.pressProof.action !== env.request.action) {
        ctx.addIssue({ code: "custom", path: ["request", "pressProof", "action"], message: "pressProof.action must match request.action" })
      }
      if (env.request.pressProof.account !== env.request.account) {
        ctx.addIssue({ code: "custom", path: ["request", "pressProof", "account"], message: "pressProof.account must match request.account" })
      }
    }
    if (Date.parse(env.expiresAt) <= Date.parse(env.createdAt)) {
      ctx.addIssue({ code: "custom", path: ["expiresAt"], message: "expiresAt must be after createdAt" })
    }
  })

const waitingSchema = z
  .object({
    id: z.string().min(1),
    workerId: z.string().min(1),
    attemptCount: z.number().int().min(1),
    lockedUntil: isoUtcSchema,
  })
  .strict()

const resultBase = {
  id: z.string().min(1),
  workerId: z.string().min(1),
  attemptCount: z.number().int().min(1),
  idempotencyKey: z.string().min(1),
}

const resultSchema = z.discriminatedUnion("outcome", [
  z
    .object({
      ...resultBase,
      outcome: z.literal("confirmed"),
      data: z.unknown().optional(),
      answer: z.unknown().optional(),
      next: z.string().min(1).optional(),
    })
    .strict(),
  z
    .object({
      ...resultBase,
      outcome: z.literal("failed"),
      code: z.string().min(1),
      message: z.string().min(1),
      next: z.string().min(1).optional(),
      retryAfterSec: z.number().finite().nonnegative().optional(),
    })
    .strict(),
  z
    .object({
      ...resultBase,
      outcome: z.literal("declined"),
      reason: z.string().min(1),
      next: z.string().min(1).optional(),
    })
    .strict(),
  z
    .object({
      ...resultBase,
      outcome: z.literal("uncertain"),
      code: z.string().min(1),
      message: z.string().min(1),
      reconcileBy: z.literal("holder"),
      next: z.string().min(1).optional(),
    })
    .strict(),
])

export const HOST_WORK_ENVELOPE_SCHEMA = validator("host-work.envelope", envelopeSchema)
export const HOST_WORK_WAITING_SCHEMA = validator("host-work.waiting", waitingSchema)
export const HOST_WORK_RESULT_SCHEMA = validator("host-work.result", resultSchema)

/** True when `value` is a valid {@link HostWorkEnvelope}. */
export function isHostWorkEnvelope(value: unknown): value is HostWorkEnvelope {
  return envelopeSchema.safeParse(value).success
}

/** True when `value` is a valid {@link HostWorkWaiting} heartbeat. */
export function isHostWorkWaiting(value: unknown): value is HostWorkWaiting {
  return waitingSchema.safeParse(value).success
}

/** True when `value` is a valid {@link HostWorkResult}. */
export function isHostWorkResult(value: unknown): value is HostWorkResult {
  return resultSchema.safeParse(value).success
}
