/**
 * Link schemes on events (#202): the allow-list of extra schemes an events source may declare for an event's `url`.
 *
 * `https` is always allowed and is not declared. A source may declare at most `URL_SCHEMES_MAX` other lowercase scheme
 * names in `urlSchemes`, such as `tg`, and never one in `FORBIDDEN_URL_SCHEMES`. The check is the one rule both the
 * manifest validator, `makeEvent` and `eventProblems` use.
 */
/** An RFC 3986 scheme name, lowercase only, at most 32 characters: no colon and no slashes. */
export declare const URL_SCHEME_PATTERN: RegExp;
/** The most schemes one source may declare in `urlSchemes`. */
export declare const URL_SCHEMES_MAX = 8;
/**
 * Schemes no source may declare: a client that opens one runs code, reads local data, or reaches a place a link in a
 * feed must never reach.
 */
export declare const FORBIDDEN_URL_SCHEMES: readonly string[];
/** Why one declared scheme is refused, or null when it is allowed. */
export declare function urlSchemeProblem(scheme: unknown): string | null;
/** The lowercase scheme of a link, read from the characters before its first `:`, or null when there is none. */
export declare function urlSchemeOf(url: string): string | null;
/**
 * The single rule for an event's `url`: true when it is a string of at most `maxLength` characters with no whitespace
 * or control character, and either an `https` link or a link whose lowercase scheme is declared in `urlSchemes` and
 * passes `urlSchemeProblem`. A scheme in `urlSchemes` that is itself forbidden is still refused.
 */
export declare function eventUrlAllowed(url: unknown, urlSchemes?: readonly string[], maxLength?: number): boolean;
