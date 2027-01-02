/**
 * Every schema the package publishes, by name. `npm run build` writes each to `dist/schemas/<name>.json`, and the
 * release attaches them as one bundle. A module that adds a validator adds it here.
 */
import type { Validator } from "./internal/checked.ts"
import { AUDIT_SCHEMA } from "./audit.ts"
import { HINT_SCHEMA } from "./hints.ts"
import { HOST_WORK_ENVELOPE_SCHEMA, HOST_WORK_RESULT_SCHEMA, HOST_WORK_WAITING_SCHEMA } from "./host-work.ts"
import { EVENT_SCHEMA, PAGE_SCHEMA, REMOVAL_SCHEMA } from "./internal/events.ts"
import { jsonSchemaValidator } from "./internal/validator.ts"
import { MANIFEST_SCHEMA } from "./manifest.ts"
import { PRESENTATION_SCHEMA } from "./presentation.ts"
import { OUTPUTS } from "./outputs.ts"
import { FACT_SCHEMAS } from "./internal/schema/facts.ts"
import { SYNC_OBSERVATION_DISCOVERY_SCHEMA, SYNC_OBSERVATION_REQUEST_SCHEMA, SYNC_OBSERVATION_SCHEMA, SYNC_OBSERVATION_SNAPSHOT_SCHEMA } from "./sync-observation.ts"
import { AUDIT_RECORD_SCHEMA, BRICK_CATALOGUE_SCHEMA, COST_LINE_SCHEMA, TELEMETRY_EVENT_SCHEMA } from "./telemetry.ts"

export const SCHEMAS: readonly Validator<unknown>[] = [
  PRESENTATION_SCHEMA,
  MANIFEST_SCHEMA,
  jsonSchemaValidator("events.event", EVENT_SCHEMA),
  jsonSchemaValidator("events.page", PAGE_SCHEMA),
  jsonSchemaValidator("events.removal", REMOVAL_SCHEMA),
  ...Object.values(OUTPUTS),
  ...Object.values(FACT_SCHEMAS),
  HINT_SCHEMA,
  HOST_WORK_ENVELOPE_SCHEMA,
  HOST_WORK_WAITING_SCHEMA,
  HOST_WORK_RESULT_SCHEMA,
  SYNC_OBSERVATION_DISCOVERY_SCHEMA,
  SYNC_OBSERVATION_REQUEST_SCHEMA,
  SYNC_OBSERVATION_SNAPSHOT_SCHEMA,
  SYNC_OBSERVATION_SCHEMA,
  AUDIT_SCHEMA,
  TELEMETRY_EVENT_SCHEMA,
  AUDIT_RECORD_SCHEMA,
  COST_LINE_SCHEMA,
  BRICK_CATALOGUE_SCHEMA,
]
