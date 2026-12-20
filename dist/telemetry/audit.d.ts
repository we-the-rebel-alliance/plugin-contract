import type { Validator } from "../internal/checked.js";
/** Who performed or authorised an audited act (opaque ids only). */
export interface AuditPrincipal {
    readonly kind: "person" | "agent" | "service" | "operator";
    readonly id: string;
}
/** Which resource an audited act targeted. */
export interface AuditResource {
    readonly type: string;
    readonly id: string;
}
/** One grant binding recorded on an audit row (`grant_id` + `grant_rev`). */
export interface AuditGrantBinding {
    readonly grant_id: string;
    readonly grant_rev: number;
}
/** A hash-chained audit row before `hash` is computed. */
export interface AuditRecordInput {
    readonly chain: string;
    readonly seq: number;
    readonly at: string;
    readonly actor: AuditPrincipal;
    readonly on_behalf_of?: AuditPrincipal | null | undefined;
    readonly agent_id?: string | null | undefined;
    readonly project_id?: string | null | undefined;
    readonly project_role?: "owner" | "manage" | "edit" | "view" | null | undefined;
    readonly session_id?: string | null | undefined;
    readonly turn_id?: string | null | undefined;
    readonly ask_id?: string | null | undefined;
    readonly grants?: readonly AuditGrantBinding[] | null | undefined;
    readonly claims_version?: number | null | undefined;
    readonly action: string;
    readonly resource: AuditResource;
    readonly outcome: "allowed" | "denied" | "failed";
    readonly reason?: string | null | undefined;
    readonly request_id?: string | null | undefined;
    readonly prev_hash: string;
}
/** One complete `audit.record@1` row. */
export interface AuditRecord {
    readonly chain: string;
    readonly seq: number;
    readonly at: string;
    readonly actor: AuditPrincipal;
    readonly on_behalf_of?: AuditPrincipal | null | undefined;
    readonly agent_id?: string | null | undefined;
    readonly project_id?: string | null | undefined;
    readonly project_role?: "owner" | "manage" | "edit" | "view" | null | undefined;
    readonly session_id?: string | null | undefined;
    readonly turn_id?: string | null | undefined;
    readonly ask_id?: string | null | undefined;
    readonly grants?: readonly AuditGrantBinding[] | null | undefined;
    readonly claims_version?: number | null | undefined;
    readonly action: string;
    readonly resource: AuditResource;
    readonly outcome: "allowed" | "denied" | "failed";
    readonly reason?: string | null | undefined;
    readonly request_id?: string | null | undefined;
    readonly prev_hash: string;
    readonly hash: string;
}
/** Result of validating one audit record or chain. */
export type AuditValidationResult = {
    readonly ok: true;
} | {
    readonly ok: false;
    readonly field: string;
    readonly message: string;
};
/** `prev_hash` for `seq === 1`: 64 lower-case hex zeros. */
export declare const GENESIS_PREV_HASH: string;
/** Validator for `audit.record@1` data rows, published as `dist/schemas/telemetry.audit-record.json`. */
export declare const AUDIT_RECORD_SCHEMA: Validator<AuditRecord>;
/** Canonical JSON of an audit row excluding `hash` (`prev_hash` included). */
export declare function auditHashInput(record: AuditRecordInput | AuditRecord): string;
/** Compute lower-case hex `SHA-256(canonical_json(row without hash))`. */
export declare function computeAuditHash(record: AuditRecordInput | AuditRecord): string;
/** Seal an unhashed audit row with its SHA-256 chain hash, or throw when invalid. */
export declare function sealAuditRecord(record: AuditRecordInput): AuditRecord;
/** Validate one `audit.record@1` row against its schema, genesis rule, and SHA-256 hash. */
export declare function validateAuditRecord(value: unknown): AuditValidationResult;
/** Verify an ordered sequence of `audit.record@1` rows belonging to one chain. */
export declare function verifyAuditChain(records: readonly AuditRecord[]): AuditValidationResult;
