// @we-the-rebel-alliance/plugin-contract 0.8.5. Built by scripts/build.mjs; do not edit.
import "./chunks/chunk-XSQYAQJA.js";
import {
  SYNC_OBSERVATION_DISCOVERY_SCHEMA,
  SYNC_OBSERVATION_REQUEST_SCHEMA,
  SYNC_OBSERVATION_SCHEMA,
  SYNC_OBSERVATION_SNAPSHOT_SCHEMA
} from "./chunks/chunk-RWELGJUU.js";
import {
  HINT_SCHEMA
} from "./chunks/chunk-URO7YN2H.js";
import {
  HOST_WORK_ENVELOPE_SCHEMA,
  HOST_WORK_RESULT_SCHEMA,
  HOST_WORK_WAITING_SCHEMA
} from "./chunks/chunk-4ZAE5GAB.js";
import {
  PRESENTATION_SCHEMA
} from "./chunks/chunk-7HXJN46K.js";
import {
  AUDIT_SCHEMA
} from "./chunks/chunk-FIWIANUK.js";
import "./chunks/chunk-F2VFM25G.js";
import "./chunks/chunk-IR3YXD3K.js";
import {
  AUDIT_RECORD_SCHEMA,
  BRICK_CATALOGUE_SCHEMA,
  COST_LINE_SCHEMA,
  TELEMETRY_EVENT_SCHEMA
} from "./chunks/chunk-QNJHWK4X.js";
import {
  MANIFEST_SCHEMA
} from "./chunks/chunk-VQZV4ZTF.js";
import "./chunks/chunk-WRF5LZ2Y.js";
import {
  OUTPUTS
} from "./chunks/chunk-LLBNC4JC.js";
import "./chunks/chunk-4HO4TIBS.js";
import "./chunks/chunk-H3HBSYJT.js";
import "./chunks/chunk-P545CQ5N.js";
import {
  ATTENDANCE_RESPONSES,
  COMMITMENT_STATES,
  EVENT_LIMITS,
  EVENT_SCHEMA,
  PAGE_SCHEMA,
  REMOVAL_SCHEMA
} from "./chunks/chunk-B66JMU53.js";
import "./chunks/chunk-F3EFK46C.js";
import "./chunks/chunk-CSMAKQTV.js";
import "./chunks/chunk-5WYOMWKL.js";
import {
  jsonSchemaValidator,
  validator
} from "./chunks/chunk-OPZAYV7U.js";
import "./chunks/chunk-UVA6XUJL.js";
import {
  _enum,
  boolean,
  literal,
  object,
  string
} from "./chunks/chunk-TJ3YWLSJ.js";
import "./chunks/chunk-ZLNFUV2W.js";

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
  BRICK_CATALOGUE_SCHEMA
];
export {
  SCHEMAS
};
