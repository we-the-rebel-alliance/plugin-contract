// @we-the-rebel-alliance/plugin-contract 0.8.1. Built by scripts/build.mjs; do not edit.
import "./chunks/chunk-I3HYQG2R.js";
import {
  HINT_SCHEMA
} from "./chunks/chunk-TIZINIR5.js";
import {
  HOST_WORK_ENVELOPE_SCHEMA,
  HOST_WORK_RESULT_SCHEMA,
  HOST_WORK_WAITING_SCHEMA
} from "./chunks/chunk-IM5KG5ZK.js";
import {
  PRESENTATION_SCHEMA
} from "./chunks/chunk-DGOVHLGC.js";
import {
  AUDIT_SCHEMA
} from "./chunks/chunk-BMMKIZBN.js";
import "./chunks/chunk-QLZBQIOU.js";
import "./chunks/chunk-QXVJCGYA.js";
import {
  AUDIT_RECORD_SCHEMA,
  BRICK_CATALOGUE_SCHEMA,
  COST_LINE_SCHEMA,
  TELEMETRY_EVENT_SCHEMA
} from "./chunks/chunk-HE247U2X.js";
import {
  MANIFEST_SCHEMA
} from "./chunks/chunk-O6WZOBU5.js";
import "./chunks/chunk-S2LSFEXC.js";
import {
  OUTPUTS
} from "./chunks/chunk-5Z7WPNTT.js";
import "./chunks/chunk-UDMMPCPN.js";
import "./chunks/chunk-3GXA6EEI.js";
import "./chunks/chunk-JWQ44YFG.js";
import {
  ATTENDANCE_RESPONSES,
  COMMITMENT_STATES,
  EVENT_LIMITS,
  EVENT_SCHEMA,
  PAGE_SCHEMA,
  REMOVAL_SCHEMA
} from "./chunks/chunk-6HHIMZVK.js";
import "./chunks/chunk-PDZJNHYP.js";
import "./chunks/chunk-4MOQNNFW.js";
import "./chunks/chunk-YASOASEL.js";
import {
  jsonSchemaValidator,
  validator
} from "./chunks/chunk-QOB3SVGX.js";
import "./chunks/chunk-2ZM6CFJK.js";
import {
  _enum,
  boolean,
  literal,
  object,
  string
} from "./chunks/chunk-UOJDHX52.js";
import "./chunks/chunk-KFRRSU5C.js";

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
  AUDIT_SCHEMA,
  TELEMETRY_EVENT_SCHEMA,
  AUDIT_RECORD_SCHEMA,
  COST_LINE_SCHEMA,
  BRICK_CATALOGUE_SCHEMA
];
export {
  SCHEMAS
};
