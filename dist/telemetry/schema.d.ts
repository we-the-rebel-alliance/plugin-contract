import type { Validator } from "../internal/checked.js";
import { type TelemetryEvent } from "./definition.js";
/** Validator for CloudEvents 1.0 spool events, published as `dist/schemas/telemetry.event.json`. */
export declare const TELEMETRY_EVENT_SCHEMA: Validator<TelemetryEvent>;
