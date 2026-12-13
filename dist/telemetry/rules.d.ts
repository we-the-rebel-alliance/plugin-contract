/** Machine-readable contract rules matching `telemetry/contract/rules/contract-rules.v1.json`. */
export interface ContractRules {
    readonly version: 1;
    readonly scrub: {
        readonly denied_keys: readonly string[];
        readonly denied_suffix: string;
        readonly raw_id_patterns: readonly string[];
        readonly alias_subjects: Readonly<Record<string, string>>;
        readonly correlation_keys: readonly string[];
        readonly stripped_span_attributes: readonly string[];
        readonly stripped_span_prefixes: readonly string[];
        readonly allowed_resource_attributes: readonly string[];
        readonly redacted_placeholder: string;
    };
    readonly reduced: {
        readonly max_body_bytes: number;
        readonly max_depth: number;
        readonly max_members: number;
        readonly max_array_items: number;
        readonly key_pattern: string;
        readonly scalar_pattern: string;
        readonly max_digit_part_length: number;
        readonly max_part_length: number;
        readonly redacted_placeholder: string;
    };
    readonly collector_address: {
        readonly allowed_schemes: readonly string[];
        readonly metadata_ips: readonly string[];
        readonly link_local_cidrs: readonly string[];
        readonly private_cidrs: readonly string[];
        readonly disallowed_cidrs: readonly string[];
        readonly loopback_hosts: readonly string[];
    };
}
export declare const CONTRACT_RULES: ContractRules;
/** Normalise a key by replacing dots with underscores and lowercasing (decision 0053 §7). */
export declare function normaliseScrubKey(key: string): string;
/** True when `key` is a correlation key exempted from denied-key and raw-id stripping. */
export declare function isCorrelationKey(key: string): boolean;
/** True when `key` is denied under decision 0053 §7 (after dot-to-underscore normalisation). */
export declare function isDeniedKey(key: string, rules?: ContractRules): boolean;
/** True when `value` matches a raw-id pattern from decision 0053 §7. */
export declare function isRawIdValue(value: string, extraPatterns?: readonly string[]): boolean;
/** Scrub a record body before durable write (decision 0053 §7). */
export declare function scrubRecordValue(value: unknown, options?: {
    readonly keyedPointers?: ReadonlySet<string> | undefined;
    readonly extraRawIdPatterns?: readonly string[] | undefined;
}): unknown;
/** True when `value` is shaped like an identifier under decision 0053 §6. */
export declare function isIdentifierShaped(value: string, extraRawIdPatterns?: readonly string[]): boolean;
export type ReducedResult = {
    readonly disposition: "reduced";
    readonly body: Record<string, unknown>;
} | {
    readonly disposition: "quarantined";
    readonly reason: string;
};
/** Reduce an uncatalogued service/host event body under decision 0053 §6. */
export declare function reduceUnknownBody(rawBody: unknown, options?: {
    readonly extraRawIdPatterns?: readonly string[] | undefined;
    readonly rawByteLength?: number | undefined;
}): ReducedResult;
export type AddressResult = {
    readonly ok: true;
    readonly category: "loopback" | "private" | "public";
} | {
    readonly ok: false;
    readonly reason: string;
};
/** Validate a collector endpoint against decision 0053 §13. */
export declare function validateCollectorAddress(rawUrl: string, options?: {
    readonly allowPrivate?: boolean | undefined;
    readonly resolvedIps?: readonly string[] | undefined;
}): AddressResult;
