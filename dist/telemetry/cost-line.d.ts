import type { Validator } from "../internal/checked.js";
/** One 18-field `cost.line@2` record. */
export interface CostLine {
    readonly payer?: string | null | undefined;
    readonly org?: string | null | undefined;
    readonly plan?: string | null | undefined;
    readonly app?: string | null | undefined;
    readonly service: string;
    readonly meter: string;
    readonly quantity: number;
    readonly unit_price?: number | null | undefined;
    readonly cost: number;
    readonly currency: string;
    readonly provider?: string | null | undefined;
    readonly sub_provider?: string | null | undefined;
    readonly model?: string | null | undefined;
    readonly price_version: string;
    readonly request_id?: string | null | undefined;
    readonly host?: string | null | undefined;
    readonly agent?: string | null | undefined;
    readonly session?: string | null | undefined;
}
/** Result of validating one `cost.line@2`. */
export type CostLineValidationResult = {
    readonly ok: true;
    readonly line: CostLine;
} | {
    readonly ok: false;
    readonly field: string;
    readonly message: string;
};
/** All eighteen fields of `cost.line@2`, in schema order. */
export declare const COST_LINE_FIELDS: readonly (keyof CostLine)[];
/** Validator for `cost.line@2`, published as `dist/schemas/telemetry.cost-line.json`. */
export declare const COST_LINE_SCHEMA: Validator<CostLine>;
/** Validate one `cost.line@2` record, returning the first failing field name on error. */
export declare function validateCostLine(value: unknown): CostLineValidationResult;
