/**
 * `telemetry`: the CloudEvents 1.0 over OTLP wire contract, plugin/account/core catalogues, chained audit records,
 * 18-field cost lines, trace propagation and the durable local spool (decision 0053 §§3, 5, 9, 10, 13, 16).
 */
export { canonicalJson, parseJson } from "./telemetry/canonical.js";
export { isEventTime, isUnixNanoText, parseTimeToUnixNano, unixNanoToTime } from "./telemetry/time.js";
export { AUDIT_RECORD_SCHEMA, auditHashInput, computeAuditHash, GENESIS_PREV_HASH, sealAuditRecord, validateAuditRecord, verifyAuditChain, } from "./telemetry/audit.js";
export type { AuditGrantBinding, AuditPrincipal, AuditRecord, AuditRecordInput, AuditResource, AuditValidationResult } from "./telemetry/audit.js";
export { COST_LINE_FIELDS, COST_LINE_SCHEMA, validateCostLine } from "./telemetry/cost-line.js";
export type { CostLine, CostLineValidationResult } from "./telemetry/cost-line.js";
export { ACCOUNT_CATALOGUE, BRICK_CATALOGUE_SCHEMA, catalogueEvent, catalogueEvents, CONTENT_LEVELS, CONTRACT_CATALOGUES, CORE_CATALOGUE, EVENT_STAGES, EVENT_TYPE_PATTERN, eventType, isEventType, parseEventType, PLUGIN_CATALOGUE, PLUGIN_EVENT_TYPES, TELEMETRY_CATALOGUE, TELEMETRY_FIELD_CLASSES, TELEMETRY_FIELD_TYPES, validateBrickCatalogue, } from "./telemetry/definition.js";
export type { BrickCatalogue, BrickCatalogueEvent, BrickCatalogueField, BrickCatalogueProblem, BrickCatalogueResult, BrickCatalogueRule, EventContentLevel, EventStage, ParsedEventType, PluginEventType, TelemetryCatalogue, TelemetryEvent, TelemetryFieldClass, TelemetryFieldType, } from "./telemetry/definition.js";
export { createEvent } from "./telemetry/envelope.js";
export type { CreateEventInput, TelemetrySource } from "./telemetry/envelope.js";
export { createEventLog, DEFAULT_SPOOL_MAX_BYTES } from "./telemetry/log.js";
export type { AppendAuditInput, EventLog, EventLogAppendAuditResult, EventLogAppendResult, EventLogOptions, } from "./telemetry/log.js";
export { attributeMap, fromOtlpLogRecord, legacyShape, logRecords, textOf, toOtlpExportRequest, toOtlpLogRecord, } from "./telemetry/otlp.js";
export type { DecodedOtlpRecord, LegacyWireShape, OtlpAnyValue, OtlpExportLogsServiceRequest, OtlpKeyValue, OtlpLogRecord, } from "./telemetry/otlp.js";
export { CONTRACT_RULES, isCorrelationKey, isDeniedKey, isIdentifierShaped, isRawIdValue, normaliseScrubKey, reduceUnknownBody, scrubRecordValue, validateCollectorAddress, } from "./telemetry/rules.js";
export type { AddressResult, ContractRules, ReducedResult } from "./telemetry/rules.js";
export { TELEMETRY_EVENT_SCHEMA } from "./telemetry/schema.js";
export { continueTraceparent, createBrickFetch, formatTraceparent, isTraceparent, isTracestate, parseTraceparent, PSEUDONYM_KINDS, startTraceparent, stripTraceHeaders, SUBJECT_KINDS, traceHeaders, traceIdOf, } from "./telemetry/subject.js";
export type { BrickFetchOptions, PseudonymKind, SubjectKind, TelemetrySubject, TraceContext } from "./telemetry/subject.js";
export { validateEvent } from "./telemetry/validate.js";
