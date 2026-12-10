/**
 * The two readings of a source's `service` field (contract §7), so a host never writes its own `typeof` check.
 *
 *   identityServiceOf(source)   // "slack" for `service: "slack"`, undefined for `{ id, label }` or none
 *   productOf(source)           // { id, label } for `service: { id, label }`, undefined for a bare name or none
 *
 * `service` carries one form, never both: a bare name is an identity service, and an object is the product a person
 * turns on or off. A source with neither is address-only.
 */
import type { Service, SourceItem } from "./types.ts"

/** The product form of a source's `service`, or `undefined` when it names a bare identity service or none. */
export function productOf(source: SourceItem): Service | undefined {
  return typeof source.service === "object" ? source.service : undefined
}

/** The identity service a source names as a bare string, or `undefined` for the product form or no service. */
export function identityServiceOf(source: SourceItem): string | undefined {
  return typeof source.service === "string" ? source.service : undefined
}
