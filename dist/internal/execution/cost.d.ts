/**
 * Exact USD micros for spending action bounds, host ceilings and measured usage (contract §8, C3).
 *
 * A cost amount is an object with exactly one of `usd_micros` (a non-negative safe integer) or `usd` (a finite
 * non-negative number that scales exactly to whole USD micros without rounding). `currency` is optional and must be
 * `USD`; `kind` is optional and must match the role: `bound` (or `estimate`/`estimated`) for a preview upper bound and
 * `measured` (or `actual`/`usage`) for measured usage. Quotas, credits and unit counts are never converted to USD.
 */
import type { FailureCode } from "../failure.js";
/** Whole USD micros: one US dollar is 1_000_000 micros. Always a non-negative safe integer. */
export type UsdMicros = number;
/** A cost refusal in the contract's code and wording, before a module wraps it in its own refusal shape. */
export interface CostRefusal {
    readonly ok: false;
    readonly code: FailureCode;
    readonly what: string;
    readonly next: string;
}
/** The parsed exact USD micros, or the refusal. */
export type CostOutcome = {
    readonly ok: true;
    readonly micros: UsdMicros;
} | CostRefusal;
/**
 * An unknown-price spending bound in the vendor's own units. It states what is known and never invents a USD price:
 * `kind` is `unknown`, `unit` names the vendor unit (1 to 40 characters), and `limit`/`estimate`/`note` are optional.
 * A USD field is refused on an unknown price so a plugin cannot report 0 for a call that costs something.
 */
export interface UnknownCost {
    readonly kind: "unknown";
    readonly unit: string;
    readonly limit?: number;
    readonly estimate?: number;
    readonly note?: string;
}
/** The parsed unknown-price cost, or the refusal. */
export type UnknownCostOutcome = {
    readonly ok: true;
    readonly value: UnknownCost;
} | CostRefusal;
/** A spend preview bound: exact USD micros, or an unknown price in vendor units when no host authority is present. */
export type SpendCostOutcome = {
    readonly ok: true;
    readonly kind: "usd";
    readonly micros: UsdMicros;
} | {
    readonly ok: true;
    readonly kind: "unknown";
    readonly cost: UnknownCost;
} | CostRefusal;
/** Parse an unknown-price cost in vendor units. Strict: no USD field, no unknown key, and bounded unit, limit, estimate and note. */
export declare function parseUnknownUnitCost(value: unknown): UnknownCostOutcome;
/** Parse a finite exact positive or zero monetary upper bound for a spend action preview. */
export declare function parseCostBoundMicros(value: unknown): CostOutcome;
/** Parse a spend preview bound, accepting an unknown price in vendor units only when explicitly allowed. */
export declare function parseSpendCostBound(value: unknown, options?: {
    readonly allowUnknown?: boolean;
}): SpendCostOutcome;
/** One concise question summary of a spend cost, naming price unknown, its unit and any limit or estimate. */
export declare function spendCostSummary(value: unknown): string | undefined;
/** Parse one exact measured monetary amount in whole USD micros. Data only: a handler report is never cost authority. */
export declare function parseMeasuredAmountMicros(value: unknown): CostOutcome;
/** Parse the exact host ceiling from authenticated execution context: a non-negative safe integer of USD micros. */
export declare function parseHostCostCeiling(value: unknown): CostOutcome;
