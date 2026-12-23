import type { Service, SourceItem } from "./types.ts"

export function productOf(source: SourceItem): Service | undefined {
  return source.service
}

export function identityServiceOf(source: SourceItem): string | undefined {
  return source.identityService
}
