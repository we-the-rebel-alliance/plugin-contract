import { SOURCE_CATEGORIES, type SourceItem, type SourceCategoryResolution, type SourceCategory } from "./types.ts"

/** Never infer classification from provider text or identifiers. */
export function resolveSourceCategory(source: SourceItem): SourceCategoryResolution {
  return SOURCE_CATEGORIES.includes(source.category)
    ? { ok: true, category: source.category, via: "declared" }
    : { ok: false, reason: "unmatched" }
}

export function sourceCategoryOf(source: SourceItem): SourceCategory | undefined {
  const resolved = resolveSourceCategory(source)
  return resolved.ok ? resolved.category : undefined
}
