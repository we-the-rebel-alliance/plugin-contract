import type { Checked, Validator } from "./internal/checked.js";
/**
 * The most characters a `dataUri` takes: 1 MB less 4 KB, so the whole answer (the data URI, the other fields and the
 * envelope) fits in the 1 MB that `maxBytes` allows, counted as the answer's JSON bytes (#7, decision 21). That is about
 * 760 KB of image; a source downsizes a larger one, or answers an https `url`.
 */
export declare const IMAGE_DATA_URI_MAX: number;
/** The column types an analytical `table` column names. */
export declare const TABLE_COLUMN_TYPES: readonly ["string", "number", "integer", "boolean", "date", "date-time", "json"];
/**
 * The bounds of a `table` snapshot. The registry grows rather than narrows, so these bounds are wider than the first
 * display table (8 columns, 100 rows and 200 characters a cell) and still bounded: a source's `maxBytes` (64 KB by
 * default, 1 MB at most) caps the whole answer, and `maxBytes` below caps the table's own JSON.
 */
export declare const TABLE_LIMITS: {
    readonly columns: 32;
    readonly rows: 500;
    readonly cell: 4096;
    readonly maxBytes: number;
};
/** Every registered output, by name. */
export declare const OUTPUTS: {
    agenda: Validator<{
        items: {
            title: string;
            start: string;
            id: string;
            end?: string | undefined;
            allDay?: boolean | undefined;
            location?: string | undefined;
            calendar?: string | undefined;
            joinUrl?: string | undefined;
            url?: string | undefined;
            ask?: string | undefined;
        }[];
        rangeEnd?: string | undefined;
    }>;
    inbox: Validator<{
        unread: number | null;
        items: {
            title: string;
            at: string;
            id: string;
            from?: string | undefined;
            preview?: string | undefined;
            count?: number | undefined;
            important?: boolean | undefined;
            url?: string | undefined;
            ask?: string | undefined;
        }[];
        unit?: string | undefined;
        label?: string | undefined;
    }>;
    metric: Validator<{
        label: string;
        value: string | number;
        unit?: string | undefined;
        delta?: {
            value: number;
            direction: "flat" | "up" | "down";
            good?: boolean | undefined;
        } | undefined;
        spark?: number[] | undefined;
    }>;
    list: Validator<{
        items: {
            id: string;
            text: string;
            done?: boolean | undefined;
            note?: string | undefined;
            due?: string | undefined;
        }[];
        editable: boolean;
    }>;
    progress: Validator<{
        label: string;
        value: number;
        max: number;
        steps?: {
            label: string;
            done: boolean;
        }[] | undefined;
        eta?: string | undefined;
    }>;
    note: Validator<{
        markdown: string;
    }>;
    links: Validator<{
        items: {
            title: string;
            url: string;
            id: string;
            hint?: string | undefined;
            ask?: string | undefined;
        }[];
    }>;
    countdown: Validator<{
        label: string;
        target: string;
        style: "relative" | "timer";
    }>;
    image: Validator<{
        alt: string;
        url?: string | undefined;
        dataUri?: string | undefined;
        caption?: string | undefined;
    }>;
    thread: Validator<{
        subject: string;
        messages: {
            from: string;
            at: string;
            body: string;
            id: string;
            quoted?: string | undefined;
            url?: string | undefined;
            ask?: string | undefined;
        }[];
    }>;
    table: Validator<{
        columns: ({
            key: string;
            label: string;
        } | {
            name: string;
            type: "string" | "number" | "boolean" | "integer" | "date" | "date-time" | "json";
            label?: string | undefined;
        })[];
        rows: Record<string, string | number | boolean | null>[];
        asOf?: string | undefined;
        truncated?: boolean | undefined;
        provenance?: {
            manifestSha256?: string | undefined;
            sqlHash?: string | undefined;
            recipeId?: string | undefined;
        } | undefined;
        dryRun?: boolean | undefined;
        bytesEstimated?: number | undefined;
        rowCount?: number | undefined;
        notice?: string | undefined;
    }>;
    record: Validator<{
        title: string;
        fields: {
            label: string;
            value: string;
        }[];
    }>;
};
/** A registered output's name. */
export type OutputName = keyof typeof OUTPUTS;
/** The `data` a source with this output answers. */
export type Output<N extends OutputName> = (typeof OUTPUTS)[N] extends Validator<infer T> ? T : never;
/** Every registered name, in the order above. */
export declare const OUTPUT_NAMES: OutputName[];
/** True when `name` is a registered output. */
export declare function isOutputName(name: unknown): name is OutputName;
/** The validator of a registered output, or undefined for a name the registry does not hold. */
export declare function outputValidator(name: string): Validator<unknown> | undefined;
/**
 * True when `name` is an extension output (`EXTENSION_NAME`), which the registry does not hold. Its schema travels with
 * the source, inline.
 */
export declare function isExtensionOutput(name: unknown): name is string;
/**
 * A JSON Schema an `x-` output's source states inline, as a check this package can run. The check is a plain function,
 * so no zod type leaves the package, and a schema that does not compile is a problem rather than a throw.
 *
 * The manifest validator uses this to refuse a schema that does not compile, named by its path, and `checkOutput` and
 * `pickProblemsForOutput` use it to run the source's own schema. All three read it from the installed manifest, which
 * the manifest validator checked first; a source that skipped that check is refused here rather than throwing.
 */
export declare function inlineOutputSchema(schema: unknown): {
    readonly check?: (data: unknown) => Checked<unknown>;
    readonly problem?: string;
};
/**
 * `data` checked against the named output; a name the registry does not hold is a problem, not a throw.
 *
 * An `x-` output has no registry schema: `schema` is the source's inline `outputSchema`, and it is what validates.
 */
export declare function checkOutput(name: string, data: unknown, schema?: Readonly<Record<string, unknown>> | boolean): Checked<unknown>;
