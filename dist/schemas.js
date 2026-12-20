// @we-the-rebel-alliance/plugin-contract 0.9.1. Built by scripts/build.mjs; do not edit.
import "./chunks/chunk-GPBCYWRR.js";
import {
  HINT_SCHEMA
} from "./chunks/chunk-VVTMNTIJ.js";
import {
  PRESENTATION_SCHEMA
} from "./chunks/chunk-RIWTVF3Y.js";
import {
  AUDIT_SCHEMA
} from "./chunks/chunk-OFURD6SE.js";
import "./chunks/chunk-LMTHWLIK.js";
import "./chunks/chunk-GMVPDJF6.js";
import {
  MANIFEST_SCHEMA
} from "./chunks/chunk-STHWJL2F.js";
import "./chunks/chunk-5IM5CA2I.js";
import {
  OUTPUTS
} from "./chunks/chunk-WNKZQFSO.js";
import {
  ATTENDANCE_RESPONSES,
  COMMITMENT_STATES,
  EVENT_LIMITS,
  EVENT_SCHEMA,
  PAGE_SCHEMA,
  REMOVAL_SCHEMA
} from "./chunks/chunk-2J42ABLK.js";
import "./chunks/chunk-422Y2AQC.js";
import "./chunks/chunk-2EJNYND2.js";
import {
  AUDIT_RECORD_SCHEMA,
  BRICK_CATALOGUE_SCHEMA,
  COST_LINE_SCHEMA,
  TELEMETRY_EVENT_SCHEMA
} from "./chunks/chunk-R4ZNO373.js";
import "./chunks/chunk-EQRHUZF4.js";
import "./chunks/chunk-7U27TDXU.js";
import {
  jsonSchemaValidator,
  validator
} from "./chunks/chunk-K7XX4ZFZ.js";
import {
  _enum,
  boolean,
  literal,
  object,
  string
} from "./chunks/chunk-DCUUOMFP.js";
import "./chunks/chunk-5MRRVBK4.js";
import "./chunks/chunk-6WZRZJJW.js";
import "./chunks/chunk-5DUNYYZC.js";

// src/internal/schema/facts.ts
var actorId = string().min(1).max(EVENT_LIMITS.actorId).describe("An actor id on the same event.");
var httpsUrl = string().max(EVENT_LIMITS.url).refine((value) => /^https:\/\/\S+$/.test(value), { error: "must be an https URL" });
var commitment = object({
  type: literal("commitment"),
  key: string().min(1).max(EVENT_LIMITS.factKey).describe("A stable id of this commitment within the source and account."),
  title: string().min(1).max(EVENT_LIMITS.factTitle),
  owner: actorId,
  counterparty: actorId.optional(),
  due: string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "must be a date such as 2026-11-30" }).optional(),
  state: _enum(COMMITMENT_STATES),
  url: httpsUrl.optional()
}).strict();
var personAttribute = object({
  type: literal("person.attribute"),
  actor: actorId,
  org: string().min(1).max(EVENT_LIMITS.factAttribute).optional(),
  team: string().min(1).max(EVENT_LIMITS.factAttribute).optional(),
  role: string().min(1).max(EVENT_LIMITS.factAttribute).optional()
}).strict().refine((value) => value.org !== void 0 || value.team !== void 0 || value.role !== void 0, {
  error: "must name org, team or role: a person's attribute comes from structured profile or directory data"
}).describe("A person's attribute, from structured profile or directory data only: at least one of org, team or role.");
var meetingAttended = object({
  type: literal("meeting.attended"),
  actor: actorId,
  response: _enum(ATTENDANCE_RESPONSES),
  organizer: boolean()
}).strict();
var FACT_SCHEMAS = {
  commitment: validator("fact.commitment", commitment),
  "person.attribute": validator("fact.person.attribute", personAttribute),
  "meeting.attended": validator("fact.meeting.attended", meetingAttended)
};

// src/schemas.ts
var SCHEMAS = [
  PRESENTATION_SCHEMA,
  MANIFEST_SCHEMA,
  jsonSchemaValidator("events.event", EVENT_SCHEMA),
  jsonSchemaValidator("events.page", PAGE_SCHEMA),
  jsonSchemaValidator("events.removal", REMOVAL_SCHEMA),
  ...Object.values(OUTPUTS),
  ...Object.values(FACT_SCHEMAS),
  HINT_SCHEMA,
  AUDIT_SCHEMA,
  TELEMETRY_EVENT_SCHEMA,
  AUDIT_RECORD_SCHEMA,
  COST_LINE_SCHEMA,
  BRICK_CATALOGUE_SCHEMA
];
export {
  SCHEMAS
};
