/**
 * Exact RFC 3339 timestamps to 64-bit integer nanoseconds via `BigInt` (decision 0053 §3).
 *
 * `timeUnixNano` is never computed via floating-point multiplication (`Date.parse(...) * 1_000_000`), which drops
 * low-order nanosecond digits.
 */
/** True when `time` is a valid RFC 3339 instant within the signed 64-bit nanosecond range. */
export declare function isEventTime(time: unknown): time is string;
/** Parse an RFC 3339 instant (with up to 9 fractional digits) into exact nanoseconds since the Unix epoch. */
export declare function parseTimeToUnixNano(time: string): bigint;
/** Convert an exact nanosecond epoch timestamp into canonical RFC 3339 UTC text. */
export declare function unixNanoToTime(nanos: bigint): string;
/** True when `value` is a canonical unsigned decimal string representing an int64 nanosecond count. */
export declare function isUnixNanoText(value: unknown): value is string;
