/**
 * Canonical JSON for telemetry payloads and audit chain hashing (decision 0053 §§3, 10).
 *
 * Object keys are sorted by UTF-16 code unit, arrays keep their order, insignificant whitespace is omitted, and
 * non-JSON values (`undefined`, functions, `bigint`, non-finite numbers, class instances and cycles) are refused.
 */
/** Canonical JSON of `value`, matching the telemetry wire contract byte for byte. */
export declare function canonicalJson(value: unknown): string;
/** Parse JSON text, or throw a `TypeError`. */
export declare function parseJson(text: string): unknown;
