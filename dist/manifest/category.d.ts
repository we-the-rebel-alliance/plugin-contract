import { type SourceItem, type SourceCategoryResolution, type SourceCategory } from "./types.js";
/** Never infer classification from provider text or identifiers. */
export declare function resolveSourceCategory(source: SourceItem): SourceCategoryResolution;
export declare function sourceCategoryOf(source: SourceItem): SourceCategory | undefined;
