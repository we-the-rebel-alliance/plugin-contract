// @we-the-rebel-alliance/plugin-contract 0.4.3. Built by scripts/build.mjs; do not edit.
import {
  HINT_SCHEMA
} from "./chunks/chunk-LX43UIY2.js";
import {
  AUDIT_SCHEMA
} from "./chunks/chunk-EABSQIQE.js";
import "./chunks/chunk-O33HPFHP.js";
import "./chunks/chunk-YDYPTOYQ.js";
import {
  MANIFEST_SCHEMA
} from "./chunks/chunk-WJN7IICE.js";
import {
  OUTPUTS
} from "./chunks/chunk-PQKRJJSL.js";
import {
  ATTENDANCE_RESPONSES,
  COMMITMENT_STATES,
  EVENT_LIMITS,
  EVENT_SCHEMA,
  PAGE_SCHEMA,
  REMOVAL_SCHEMA
} from "./chunks/chunk-2QQ36JYW.js";
import "./chunks/chunk-23XGCXP4.js";
import "./chunks/chunk-X3AUPBKL.js";
import "./chunks/chunk-5T6HLVLS.js";
import {
  TELEMETRY_EVENT_SCHEMA
} from "./chunks/chunk-RYXFJ53Z.js";
import {
  jsonSchemaValidator,
  validator
} from "./chunks/chunk-4RNXXYWX.js";
import "./chunks/chunk-PLIGXT35.js";
import {
  _enum,
  boolean,
  literal,
  object,
  string
} from "./chunks/chunk-WCYLXFXK.js";
import "./chunks/chunk-Z2HZIRBK.js";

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
  MANIFEST_SCHEMA,
  jsonSchemaValidator("events.event", EVENT_SCHEMA),
  jsonSchemaValidator("events.page", PAGE_SCHEMA),
  jsonSchemaValidator("events.removal", REMOVAL_SCHEMA),
  ...Object.values(OUTPUTS),
  ...Object.values(FACT_SCHEMAS),
  HINT_SCHEMA,
  AUDIT_SCHEMA,
  TELEMETRY_EVENT_SCHEMA
];
export {
  SCHEMAS
};
