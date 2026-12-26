# Telemetry

Every plugin captures its events in one CloudEvents 1.0 envelope into a local, durable spool, and only its host sends
the spool to the deployment's collector (decision 0053 §§3, 5, 9, 10, 16). This module holds the envelope, the
`plugin.*` and `account.*` catalogues, the shared core catalogue, chained `audit.record@1` hashing, 18-field
`cost.line@2` validation, W3C trace propagation, OTLP/JSON encoding, contract rules and the local spool log. It captures;
it never exports.

```ts
import {
  createBrickFetch,
  createEvent,
  createEventLog,
  toOtlpExportRequest,
  validateEvent,
} from "@we-the-rebel-alliance/plugin-contract/telemetry"

const event = createEvent({
  type: "plugin.read@1",
  source: { component: "slack", version: "1.2.3", deployment: "work" },
  subjects: { acct: "acct_123", agent: "build", session: "ses_1" },
  fields: {
    method: "events_list",
    method_class: "read",
    effect: "none",
    account: "work",
    consumer: "notes",
    allowed_by: "grant",
    outcome: "ok",
    duration_ms: 42,
    count: 12,
  },
  traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
})

const log = createEventLog({ path: "/var/lib/slack-plugin/events.jsonl" })
log.append(event) // { ok: true, id } or a refusal
```

## The envelope

An event, a cost line and an audit record are each one CloudEvents 1.0 record (sent over HTTP as OTLP/JSON or protobuf):

| Field | What it holds |
|---|---|
| `specversion` | `1.0` |
| `id` | A unique id, set once when the record enters the spool |
| `time` | RFC 3339 instant with up to nine fractional digits inside signed 64-bit nanoseconds |
| `type` | `<name>@<version>`, such as `plugin.read@1`, `audit.record@1`, `cost.line@2`, or `plugin.<plugin>.<event>@<version>` |
| `source` | `plugin://<component>/<version>` or `plugin://<component>/<version>/<deployment>` |
| `subjects` | Plain unhashed subject ids (`tenant`, `acct`, `org`, `host`, `agent`, `session`, `turn`, `call`, `routine`, `device`); the collector keys them |
| `traceparent` | W3C trace context (`00-<32hex>-<16hex>-<2hex>`), when the work has a trace |
| `tracestate` | Optional W3C trace state carried alongside `traceparent` |
| `content` | Optional consent level (`none`, `metadata` or `content`) |
| `data` | Plain JSON fields matching the catalogue, encoded as canonical JSON on OTLP wire |

`createEvent` builds one CloudEvent and validates it against the catalogue. `toOtlpLogRecord`, `fromOtlpLogRecord` and
`toOtlpExportRequest` convert between CloudEvents JSON and OTLP/JSON `ExportLogsServiceRequest`, preserving exact
`BigInt` nanosecond timestamps (`parseTimeToUnixNano`) and rejecting the five legacy encodings (`legacyShape`).

## Trace propagation

`register()` continues a valid host `traceparent` (`continueTraceparent`, preserving the 32-hex trace id with a child
span id and `tracestate`) or starts a fresh trace (`startTraceparent`). Handlers receive `call.traceparent` and
`call.tracestate`.

`createBrickFetch(trace, { brickOrigins, brickHosts })` wraps `fetch` so requests to first-party bricks carry
`traceparent` and `tracestate`, while requests to external services strip `traceparent`, `tracestate`, `baggage` and
`x-request-id` (`stripTraceHeaders`).

## Catalogues

`plugin-contract` ships two v2 brick catalogues (`telemetry/catalogue.json` and `telemetry/account.catalogue.json`) plus a
copy of the shared 17-entry core catalogue (`CORE_CATALOGUE`, copied from `telemetry/contract/`):

| Type | Stage | When |
|---|---|---|
| `plugin.read@1` | `s1` | A read returned, with call metadata and `count` |
| `plugin.plan@1` | `s1` | A planning call returned a plan without writing anything |
| `plugin.commit@1` | `s1` | An act or commit completed |
| `plugin.refused@1` | `s1` | A call was refused with a contract error code; input validation refusals include `problem_code`, schema-declared `problem_path`, `problem_count` and metadata `unknown_key_count`, the number of undeclared input keys (their names and values are never recorded, #206) |
| `account.signed_in@1` | `s1` | An account became ready |
| `account.signed_out@1` | `s1` | An account signed out |
| `account.needs_sign_in@1` | `s1` | An account needs a person to sign in again |

Because `account` is a denied scrub key in `CONTRACT_RULES`, every `plugin.*@1` and `account.*@1` catalogue entry
declares `/account` as `"class": "personal", "pseudonym": "ref"` so the collector keys it in place. Plugins that emit
domain events declare `"telemetry": { "catalogue": "telemetry/catalogue.json" }` in `capabilities`, with namespace
`plugin.<plugin>` and types `plugin.<plugin>.<event>@<version>`. `validateBrickCatalogue` checks schema, namespace,
unique pointers, vendor neutrality, denied metadata keys and optional `enum`/`pattern` constraints on `metadata` string
fields (enforced by `validateEvent`).

`createEventLog` enforces a hard byte limit (`options.maxBytes`, then `TELEMETRY_SPOOL_MAX_BYTES`, defaulting to
`DEFAULT_SPOOL_MAX_BYTES` = 256 MiB), evicting the oldest non-protected records and recording `telemetry.dropped@1`
(`reason: "spool_max_bytes"`) while never dropping `audit.record@1` or `cost.line@2`.

## Audit chains and cost lines

- **Audit (`audit.record@1`):** Every act and refusal writes a chained `audit.record@1` row (`chain`, monotonic `seq`,
  `at`, opaque `actor` and `on_behalf_of`, optional `agent_id`, `project_id`, `project_role`, `session_id`, `turn_id`,
  `ask_id`, `grants` (`[{ grant_id, grant_rev }]`) and `claims_version`, `action`, `resource`, `outcome`, `reason`,
  `request_id`, `prev_hash` and `hash = sha256(canonicalJson(row without hash))`). `on_behalf_of` is `null` for
  agent-initiated calls; all attribution fields derive strictly from the host-asserted principal. Without a host-asserted
  principal, `on_behalf_of`, `agent_id`, `project_id`, `project_role`, `grants` and `claims_version` stay null and no
  verified issuer, person, project or grant is claimed. `appendAudit`
  maintains chains across process restarts, and acts fail closed when the spool cannot be written.
- **Cost (`cost.line@2`):** Provider-reported monetary charges on completed reads and commits (`plans !== true`, excluding idempotent replays) emit
  18-field `cost.line@2` records (`COST_LINE_FIELDS`), validated by `validateCostLine` and carrying plain `payer` and
  `agent` from the host-asserted principal (`ctx.principal`; payer is asker `onBehalfOf`, person actor or owner, and
  agent is the `agt_…` principal when present). A handler cannot override payer, agent or session. Dry-run previews
  (`plans: true`) carry only estimated confirmation `cost` and never emit `cost.line@2`.
- **Call events (`plugin.*@1`):** when the host supplies them, call events carry metadata `agent_id` and
  `project_role`, and personal-with-`ref` `project_id` (never metadata, since the `_id` suffix is denied for metadata);
  `plugin.refused@1` input refusals carry `problem_code`, schema-declared `problem_path`, `problem_count` and
  metadata `unknown_key_count` only, never undeclared key names (#206).

## Exports

| Export | Does |
|---|---|
| `canonicalJson`, `parseJson` | canonical JSON serialisation and strict parsing |
| `isEventTime`, `isUnixNanoText`, `parseTimeToUnixNano`, `unixNanoToTime` | RFC 3339 to exact `BigInt` nanosecond conversions |
| `AUDIT_RECORD_SCHEMA`, `auditHashInput`, `computeAuditHash`, `GENESIS_PREV_HASH`, `sealAuditRecord`, `validateAuditRecord`, `verifyAuditChain` | `audit.record@1` schema, canonical SHA-256 chain sealing and verification |
| `AuditGrantBinding`, `AuditPrincipal`, `AuditRecord`, `AuditRecordInput`, `AuditResource`, `AuditValidationResult` | types for chained `audit.record@1` rows |
| `COST_LINE_FIELDS`, `COST_LINE_SCHEMA`, `validateCostLine`, `CostLine`, `CostLineValidationResult` | 18-field `cost.line@2` validator and types |
| `ACCOUNT_CATALOGUE`, `BRICK_CATALOGUE_SCHEMA`, `catalogueEvent`, `catalogueEvents`, `CONTENT_LEVELS`, `CONTRACT_CATALOGUES`, `CORE_CATALOGUE`, `EVENT_STAGES`, `EVENT_TYPE_PATTERN`, `eventType`, `isEventType`, `parseEventType`, `PLUGIN_CATALOGUE`, `PLUGIN_EVENT_TYPES`, `TELEMETRY_CATALOGUE`, `TELEMETRY_FIELD_CLASSES`, `TELEMETRY_FIELD_TYPES`, `validateBrickCatalogue` | v2 brick catalogues, core/plugin/account catalogues and type parsers |
| `BrickCatalogue`, `BrickCatalogueEvent`, `BrickCatalogueField`, `BrickCatalogueProblem`, `BrickCatalogueResult`, `BrickCatalogueRule`, `EventContentLevel`, `EventStage`, `ParsedEventType`, `PluginEventType`, `TelemetryCatalogue`, `TelemetryEvent`, `TelemetryFieldClass`, `TelemetryFieldType` | catalogue and CloudEvent TypeScript interfaces |
| `createEvent`, `CreateEventInput`, `TelemetrySource` | build and validate one CloudEvent 1.0 record |
| `createEventLog`, `DEFAULT_SPOOL_MAX_BYTES`, `AppendAuditInput`, `EventLog`, `EventLogAppendAuditResult`, `EventLogAppendResult`, `EventLogOptions` | durable bounded fsynced JSON Lines spool with chained `appendAudit` and torn-tail repair |
| `attributeMap`, `fromOtlpLogRecord`, `legacyShape`, `logRecords`, `textOf`, `toOtlpExportRequest`, `toOtlpLogRecord`, `DecodedOtlpRecord`, `LegacyWireShape`, `OtlpAnyValue`, `OtlpExportLogsServiceRequest`, `OtlpKeyValue`, `OtlpLogRecord` | OTLP/JSON encoder, decoder and legacy-encoding detector |
| `CONTRACT_RULES`, `isCorrelationKey`, `isDeniedKey`, `isIdentifierShaped`, `isRawIdValue`, `normaliseScrubKey`, `reduceUnknownBody`, `scrubRecordValue`, `validateCollectorAddress`, `AddressResult`, `ContractRules`, `ReducedResult` | machine-readable contract scrub, reduction and collector-address rules |
| `TELEMETRY_EVENT_SCHEMA` | CloudEvents 1.0 spool envelope validator (`dist/schemas/telemetry.event.json`) |
| `continueTraceparent`, `createBrickFetch`, `formatTraceparent`, `isTraceparent`, `isTracestate`, `parseTraceparent`, `PSEUDONYM_KINDS`, `startTraceparent`, `stripTraceHeaders`, `SUBJECT_KINDS`, `traceHeaders`, `traceIdOf`, `BrickFetchOptions`, `PseudonymKind`, `SubjectKind`, `TelemetrySubject`, `TraceContext` | W3C trace propagation, external header stripping and plain subject types |
| `validateEvent` | validate one event against one or more catalogues and screen it for secrets |
