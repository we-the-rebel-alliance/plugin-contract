/**
 * Deterministic, vendor-neutral classification of a declared source into a semantic `SourceCategory` (contract §7, #197).
 *
 *   sourceCategoryOf(source)          // "email" | "chat" | ... | undefined
 *   resolveSourceCategory(source)     // { ok: true, category, via } | { ok: false, reason, ... }
 *
 * Precedence:
 * 1. Explicit `source.category`, when declared (`via: "declared"`).
 * 2. Unambiguous core event kind in `source.reads` (`via: "reads"`).
 * 3. Unambiguous registry snapshot shape in `source.output` (`via: "output"`).
 * 4. Generic domain words in the capability segment(s) of `source.id` after the first dot (`via: "id"`).
 * 5. Generic domain words in `source.service` (`via: "service"`).
 *
 * No vendor, product or app name appears in the token table. When two categories tie at a token tier, resolution
 * stops and returns `{ ok: false, reason: "ambiguous", candidates, via }` rather than guessing.
 */
import { type SourceCategory, type SourceCategoryResolution, type SourceItem } from "./types.js";
/**
 * The documented generic domain vocabulary for each `SourceCategory`.
 * Every entry is a pairwise-disjoint, vendor-neutral word; plugin package names and vendor brands never belong here.
 */
export declare const SOURCE_CATEGORY_TOKENS: Readonly<Record<SourceCategory, readonly string[]>>;
/**
 * Resolve a source declaration into a canonical `SourceCategory` with provenance (`via`) or a fail-closed failure reason.
 */
export declare function resolveSourceCategory(source: SourceItem): SourceCategoryResolution;
/** The canonical `SourceCategory` for a declared source, or `undefined` when unmatched or ambiguous. */
export declare function sourceCategoryOf(source: SourceItem): SourceCategory | undefined;
