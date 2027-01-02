// @we-the-rebel-alliance/plugin-contract 0.8.4. Built by scripts/build.mjs; do not edit.
import {
  canonicalJson,
  validator
} from "./chunk-IQBLFXNI.js";
import {
  _enum,
  boolean,
  int,
  literal,
  strictObject,
  string,
  union
} from "./chunk-EZPP4GLM.js";

// src/sync-observation.ts
var SYNC_OBSERVATION_LIMIT = 1024;
var SYNC_OBSERVATION_TTL_MS = 45e3;
var opaque = string().regex(/^[a-f0-9]{32}$/);
var version = literal(1);
var timestamp = int().positive().max(864e13);
var count = int().min(0).max(4294967295);
var request = strictObject({ version, scope: opaque });
var sample = union([
  strictObject({
    version,
    state: _enum(["running", "degraded"]),
    observedAt: timestamp,
    lastPassAt: timestamp.nullable(),
    waiting: count,
    approvals: count,
    storageFull: boolean()
  }),
  strictObject({ version, state: _enum(["inactive", "uninitialised", "sign_in_required", "unknown"]), observedAt: timestamp })
]);
var snapshot = strictObject({ binding: opaque, status: sample });
var response = union([sample, strictObject({ version, state: _enum(["unsupported", "unavailable", "stale"]) })]);
var SYNC_OBSERVATION_REQUEST_SCHEMA = validator("sync-observation.request", request);
var SYNC_OBSERVATION_SNAPSHOT_SCHEMA = validator("sync-observation.snapshot", snapshot);
var SYNC_OBSERVATION_SCHEMA = validator("sync-observation.response", response);
async function observeSync(host, input, signal, now = Date.now) {
  const unavailable = { version: 1, state: "unavailable" };
  if (!host) return { version: 1, state: "unsupported" };
  try {
    const parsed = request.safeParse(input);
    if (!parsed.success || signal.aborted) return unavailable;
    const { scope } = parsed.data;
    const lease = host.authorise(scope);
    if (!lease) return unavailable;
    const { binding, generation } = lease;
    if (!opaque.safeParse(binding).success || !Number.isSafeInteger(generation) || generation < 0) return unavailable;
    const data = await host.read(binding, SYNC_OBSERVATION_LIMIT, signal);
    if (signal.aborted || data.byteLength > SYNC_OBSERVATION_LIMIT) return unavailable;
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
    const decoded = snapshot.safeParse(JSON.parse(text));
    if (!decoded.success || decoded.data.binding !== binding || canonicalJson(decoded.data) !== text) return unavailable;
    const { status } = decoded.data;
    const clock = now();
    if (!Number.isSafeInteger(clock) || status.observedAt > clock || "lastPassAt" in status && status.lastPassAt !== null && status.lastPassAt > clock) return unavailable;
    const current = host.authorise(scope);
    if (signal.aborted || current?.binding !== binding || current.generation !== generation) return unavailable;
    return clock - status.observedAt > SYNC_OBSERVATION_TTL_MS ? { version: 1, state: "stale" } : status;
  } catch {
    return unavailable;
  }
}

export {
  SYNC_OBSERVATION_LIMIT,
  SYNC_OBSERVATION_TTL_MS,
  SYNC_OBSERVATION_REQUEST_SCHEMA,
  SYNC_OBSERVATION_SNAPSHOT_SCHEMA,
  SYNC_OBSERVATION_SCHEMA,
  observeSync
};
