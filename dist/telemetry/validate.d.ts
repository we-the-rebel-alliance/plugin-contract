/**
 * Validate one telemetry event against a catalogue (decision 0053 §§3, 5, 9, 10, 16).
 *
 * Checks:
 * - the CloudEvents 1.0 envelope (`TELEMETRY_EVENT_SCHEMA`), including `<name>@<version>`, RFC 3339 time, plain subjects and W3C trace context;
 * - membership in the supplied catalogue (defaulting to `CONTRACT_CATALOGUES`: `plugin.*`, `account.*`, `core.*`);
 * - dedicated strict schemas for `audit.record@1` (including SHA-256 hash) and `cost.line@2` (18 fields);
 * - declared field types, required call/account fields, and rejection of undeclared fields;
 * - secret screening across `id`, `source`, `subjects` and `data`, naming only paths and kinds, never secret values.
 */
import type { Checked } from "../internal/checked.js";
import { type TelemetryCatalogue, type TelemetryEvent } from "./definition.js";
/**
 * Validate one telemetry event against `catalogue` (`CONTRACT_CATALOGUES` by default).
 * Returns `{ ok: true, value }` or `{ ok: false, problems }` without throwing.
 */
export declare function validateEvent(event: unknown, catalogue?: TelemetryCatalogue): Checked<TelemetryEvent>;
