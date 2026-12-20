/**
 * `audit.record@1`, the hash-chained audit record (decision 0053 §§10, 16).
 *
 * Every act and refusal in a plugin writes one `audit.record@1` chained by `prev_hash` (`64` zeros at sequence 1) and
 * `hash = sha256(canonical_json(row without hash))`. Actors carry opaque ids only; raw actor ids are never
 * pseudonymised in `audit.record@1`.
 */
import { createHash } from "node:crypto"
import * as z from "zod"
import type { Validator } from "../internal/checked.ts"
import { validator } from "../internal/validator.ts"
import { canonicalJson } from "./canonical.ts"
import { isEventTime } from "./time.ts"

/** Who performed or authorised an audited act (opaque ids only). */
export interface AuditPrincipal {
  readonly kind: "person" | "agent" | "service" | "operator"
  readonly id: string
}

/** Which resource an audited act targeted. */
export interface AuditResource {
  readonly type: string
  readonly id: string
}

/** One grant binding recorded on an audit row (`grant_id` + `grant_rev`). */
export interface AuditGrantBinding {
  readonly grant_id: string
  readonly grant_rev: number
}

/** A hash-chained audit row before `hash` is computed. */
export interface AuditRecordInput {
  readonly chain: string
  readonly seq: number
  readonly at: string
  readonly actor: AuditPrincipal
  readonly on_behalf_of?: AuditPrincipal | null | undefined
  readonly agent_id?: string | null | undefined
  readonly project_id?: string | null | undefined
  readonly project_role?: "owner" | "manage" | "edit" | "view" | null | undefined
  readonly session_id?: string | null | undefined
  readonly turn_id?: string | null | undefined
  readonly ask_id?: string | null | undefined
  readonly grants?: readonly AuditGrantBinding[] | null | undefined
  readonly claims_version?: number | null | undefined
  readonly action: string
  readonly resource: AuditResource
  readonly outcome: "allowed" | "denied" | "failed"
  readonly reason?: string | null | undefined
  readonly request_id?: string | null | undefined
  readonly prev_hash: string
}

/** One complete `audit.record@1` row. */
export interface AuditRecord {
  readonly chain: string
  readonly seq: number
  readonly at: string
  readonly actor: AuditPrincipal
  readonly on_behalf_of?: AuditPrincipal | null | undefined
  readonly agent_id?: string | null | undefined
  readonly project_id?: string | null | undefined
  readonly project_role?: "owner" | "manage" | "edit" | "view" | null | undefined
  readonly session_id?: string | null | undefined
  readonly turn_id?: string | null | undefined
  readonly ask_id?: string | null | undefined
  readonly grants?: readonly AuditGrantBinding[] | null | undefined
  readonly claims_version?: number | null | undefined
  readonly action: string
  readonly resource: AuditResource
  readonly outcome: "allowed" | "denied" | "failed"
  readonly reason?: string | null | undefined
  readonly request_id?: string | null | undefined
  readonly prev_hash: string
  readonly hash: string
}

/** Result of validating one audit record or chain. */
export type AuditValidationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly field: string; readonly message: string }

/** `prev_hash` for `seq === 1`: 64 lower-case hex zeros. */
export const GENESIS_PREV_HASH = "0".repeat(64)

const AT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/
const ACTION_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/
const HEX64_PATTERN = /^[0-9a-f]{64}$/

const principalSchema = z.strictObject({
  kind: z.enum(["person", "agent", "service", "operator"]),
  id: z.string().min(1),
})

const grantBindingSchema = z.strictObject({
  grant_id: z.string().min(1),
  grant_rev: z.number().int().min(0),
})

const auditRecordZod = z.strictObject({
  chain: z.string().min(1),
  seq: z.number().int().min(1),
  at: z.string().regex(AT_PATTERN, { error: "must be an RFC 3339 UTC timestamp" }).refine(isEventTime, { error: "must be a valid instant" }),
  actor: principalSchema,
  on_behalf_of: principalSchema.nullable().optional(),
  agent_id: z.string().min(1).nullable().optional(),
  project_id: z.string().min(1).nullable().optional(),
  project_role: z.enum(["owner", "manage", "edit", "view"]).nullable().optional(),
  session_id: z.string().min(1).nullable().optional(),
  turn_id: z.string().min(1).nullable().optional(),
  ask_id: z.string().min(1).nullable().optional(),
  grants: z.array(grantBindingSchema).nullable().optional(),
  claims_version: z.number().int().min(1).nullable().optional(),
  action: z.string().regex(ACTION_PATTERN, { error: "must be a dotted lowercase action such as plugin.demo.send" }),
  resource: z.strictObject({ type: z.string().min(1), id: z.string().min(1) }),
  outcome: z.enum(["allowed", "denied", "failed"]),
  reason: z.string().nullable().optional(),
  request_id: z.string().regex(REQUEST_ID_PATTERN, { error: "must be 8 to 64 request-id characters" }).nullable().optional(),
  prev_hash: z.string().regex(HEX64_PATTERN, { error: "must be 64 lower-case hex digits" }),
  hash: z.string().regex(HEX64_PATTERN, { error: "must be 64 lower-case hex digits" }),
})

/** Validator for `audit.record@1` data rows, published as `dist/schemas/telemetry.audit-record.json`. */
export const AUDIT_RECORD_SCHEMA: Validator<AuditRecord> = validator("telemetry.audit-record", auditRecordZod)

/** Canonical JSON of an audit row excluding `hash` (`prev_hash` included). */
export function auditHashInput(record: AuditRecordInput | AuditRecord): string {
  const withoutHash: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record)) {
    if (key === "hash" || value === undefined) continue
    withoutHash[key] = value
  }
  return canonicalJson(withoutHash)
}

/** Compute lower-case hex `SHA-256(canonical_json(row without hash))`. */
export function computeAuditHash(record: AuditRecordInput | AuditRecord): string {
  return createHash("sha256").update(auditHashInput(record), "utf8").digest("hex")
}

/** Seal an unhashed audit row with its SHA-256 chain hash, or throw when invalid. */
export function sealAuditRecord(record: AuditRecordInput): AuditRecord {
  const hash = computeAuditHash(record)
  const sealed: AuditRecord = { ...record, hash }
  const result = validateAuditRecord(sealed)
  if (!result.ok) throw new TypeError(`telemetry.audit: ${result.field}: ${result.message}`)
  return sealed
}

/** Validate one `audit.record@1` row against its schema, genesis rule, and SHA-256 hash. */
export function validateAuditRecord(value: unknown): AuditValidationResult {
  const checked = AUDIT_RECORD_SCHEMA.check(value)
  if (!checked.ok) {
    const first = checked.problems[0] ?? "the audit record does not match its schema"
    const colon = first.indexOf(": ")
    const field = colon > 0 ? first.slice(0, colon).split(".")[0]!.split("[")[0]! : "(root)"
    const message = colon > 0 ? first.slice(colon + 2) : first
    return { ok: false, field: field === "the value" ? "(root)" : field, message }
  }
  const record = checked.value
  if (record.seq === 1 && record.prev_hash !== GENESIS_PREV_HASH) {
    return { ok: false, field: "prev_hash", message: "Sequence 1 must carry 64 zeros as prev_hash." }
  }
  const expected = computeAuditHash(record)
  if (record.hash !== expected) {
    return { ok: false, field: "hash", message: `hash mismatch: expected ${expected}, got ${record.hash}.` }
  }
  return { ok: true }
}

/** Verify an ordered sequence of `audit.record@1` rows belonging to one chain. */
export function verifyAuditChain(records: readonly AuditRecord[]): AuditValidationResult {
  if (records.length === 0) return { ok: false, field: "(root)", message: "Audit chain is empty." }
  let expectedChain: string | undefined
  let expectedSeq: number | undefined
  let expectedPrevHash: string | undefined

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]
    if (record === undefined) continue
    const single = validateAuditRecord(record)
    if (!single.ok) return { ok: false, field: `[${index}].${single.field}`, message: single.message }
    if (expectedChain === undefined) {
      expectedChain = record.chain
      expectedSeq = record.seq
      expectedPrevHash = record.prev_hash
    } else {
      if (record.chain !== expectedChain) {
        return { ok: false, field: `[${index}].chain`, message: `chain "${record.chain}" does not match "${expectedChain}".` }
      }
      if (record.seq !== expectedSeq) {
        return { ok: false, field: `[${index}].seq`, message: `seq ${record.seq} is out of sequence; expected ${expectedSeq}.` }
      }
      if (record.prev_hash !== expectedPrevHash) {
        return { ok: false, field: `[${index}].prev_hash`, message: `prev_hash ${record.prev_hash} does not match preceding hash ${expectedPrevHash}.` }
      }
    }
    expectedSeq = record.seq + 1
    expectedPrevHash = record.hash
  }
  return { ok: true }
}
