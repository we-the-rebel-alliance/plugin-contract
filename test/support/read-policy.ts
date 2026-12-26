/** Test-only trusted server-side read policy adapter. It builds current host evidence from the authority query. */
import type {
  ReadAuthorityBinding,
  ReadAuthorityHost,
  ReadAuthorityQuery,
  ReadAuthorityResult,
  ReadPolicyAttachment,
  ReadPolicyDestination,
  ReadPolicyHost,
  ReadPolicySelection,
} from "../../src/read-policy.ts"

export interface TestPolicyOptions {
  readonly now?: Date | number | (() => Date | number)
  readonly selection?: ReadPolicySelection | ((query: ReadAuthorityQuery) => ReadPolicySelection)
  readonly destination?: ReadPolicyDestination
  readonly authorities?: readonly string[]
  readonly authorisedParams?:
    | Readonly<Record<string, unknown>>
    | ((query: ReadAuthorityQuery) => Readonly<Record<string, unknown>>)
  readonly metadata?: ReadPolicyHost["metadata"]
  readonly identity?: ReadAuthorityBinding["identity"]
  /** Host-authenticated exact usage micros for query.usageInvocationId; null omits the proof. Defaults to 10000. */
  readonly usageMicros?: number | null
  /** Optional wrong or custom invocation id in returned usage evidence; defaults to echoing the query id. */
  readonly usageInvocationId?: string | null
  readonly overrides?: Partial<ReadAuthorityBinding>
  readonly resolve?: (query: ReadAuthorityQuery) => ReadAuthorityResult | undefined
}

export function testPolicyHost(options: TestPolicyOptions = {}): {
  readonly hostPolicy: ReadPolicyHost
  readonly queries: ReadAuthorityQuery[]
  setSelection(selection: ReadPolicySelection): void
  setNow(value: Date | number | (() => Date | number)): void
} {
  let staticSelection: ReadPolicySelection = typeof options.selection === "function" ? { kind: "whole" } : options.selection ?? { kind: "whole" }
  let selectionFor: (query: ReadAuthorityQuery) => ReadPolicySelection = typeof options.selection === "function" ? options.selection : () => staticSelection
  let now: Date | number | (() => Date | number) = options.now ?? new Date("2026-12-03T12:00:00Z")
  const queries: ReadAuthorityQuery[] = []
  const dispatched = new Set<string>()
  const authority: ReadAuthorityHost = {
    now() {
      const value = typeof now === "function" ? now() : now
      return value instanceof Date ? new Date(value.getTime()) : value
    },
    async resolve(query: ReadAuthorityQuery): Promise<ReadAuthorityResult> {
      queries.push(query)
      if (query.check === "dispatch" && query.invocationId !== undefined) dispatched.add(query.invocationId)
      const custom = options.resolve?.(query)
      if (custom !== undefined) return custom
      const time = typeof now === "function" ? now() : now
      const millis = time instanceof Date ? time.getTime() : time
      const usage =
        query.usageInvocationId === undefined || options.usageMicros === null || !dispatched.has(query.usageInvocationId)
          ? undefined
          : {
              invocationId:
                options.usageInvocationId === undefined || options.usageInvocationId === null
                  ? query.usageInvocationId
                  : options.usageInvocationId,
              usd_micros: options.usageMicros ?? 10_000,
            }
      const evidence: ReadAuthorityBinding = {
        principal: "prn_test",
        consumer: query.consumer,
        tenant: "tenant-test",
        destination: options.destination ?? { id: query.destinationId ?? "personal-test", kind: "personal", authorized: true },
        bindingId: "bnd_test",
        plugin: query.plugin,
        package: query.package,
        version: query.version,
        source: query.source,
        account: query.account,
        ...(options.identity === undefined ? {} : { identity: options.identity }),
        manifestHash: query.manifestHash,
        consentHash: query.consentHash ?? `sha256:${"0".repeat(64)}`,
        packageHash: `sha256:${"c".repeat(64)}`,
        grantId: query.grantId,
        grantRevision: 1,
        selection: selectionFor(query),
        expiresAt: new Date(millis + 3_600_000).toISOString(),
        authorities: [...(options.authorities ?? [])],
        authorisedParams:
          typeof options.authorisedParams === "function"
            ? options.authorisedParams(query)
            : options.authorisedParams ?? (query.params === undefined ? {} : JSON.parse(JSON.stringify(query.params)) as Record<string, unknown>),
        ...(usage === undefined ? {} : { usage }),
        ...options.overrides,
      }
      return { ok: true, evidence }
    },
  }
  return {
    hostPolicy: { authority, ...(options.metadata === undefined ? {} : { metadata: options.metadata }) },
    queries,
    setSelection(selection: ReadPolicySelection) {
      staticSelection = selection
      selectionFor = () => staticSelection
    },
    setNow(value: Date | number | (() => Date | number)) {
      now = value
    },
  }
}

export function policyAttachment(extra: Partial<ReadPolicyAttachment> = {}): ReadPolicyAttachment {
  return { grantId: "grn_test", ...extra }
}
