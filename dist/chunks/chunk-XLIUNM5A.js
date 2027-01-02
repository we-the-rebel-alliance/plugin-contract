// @we-the-rebel-alliance/plugin-contract 0.8.4. Built by scripts/build.mjs; do not edit.
import {
  canonicalJson,
  validator
} from "./chunk-IQBLFXNI.js";
import {
  _enum,
  array,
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
var discovery = strictObject({
  version,
  scopes: array(strictObject({ plugin: string().regex(/^[a-z][a-z0-9-]{0,62}$/), scope: opaque })).max(64)
}).refine(({ scopes }) => new Set(scopes.map((s) => s.plugin)).size === scopes.length && new Set(scopes.map((s) => s.scope)).size === scopes.length, "Duplicate plugin or scope");
var request = strictObject({ version, scope: opaque });
var active = strictObject({
  version,
  state: _enum(["running", "degraded", "sign_in_required"]),
  observedAt: timestamp,
  lastPassAt: timestamp.nullable(),
  waiting: count,
  approvals: count,
  storageFull: boolean()
});
var quiet = strictObject({ version, state: _enum(["inactive", "uninitialised", "unknown"]), observedAt: timestamp });
var sample = union([active, quiet]);
var snapshot = strictObject({ binding: opaque, status: sample });
var ageMs = int().min(0).max(SYNC_OBSERVATION_TTL_MS);
var response = union([
  active.extend({ ageMs }),
  quiet.extend({ ageMs }),
  strictObject({ version, state: _enum(["unsupported", "unavailable", "stale"]) })
]);
var SYNC_OBSERVATION_DISCOVERY_SCHEMA = validator("sync-observation.discovery", discovery);
var SYNC_OBSERVATION_REQUEST_SCHEMA = validator("sync-observation.request", request);
var SYNC_OBSERVATION_SNAPSHOT_SCHEMA = validator("sync-observation.snapshot", snapshot);
var SYNC_OBSERVATION_SCHEMA = validator("sync-observation.response", response);
async function readOnce(host, binding, signal) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  const deadline = setTimeout(stop, 1e3);
  signal.addEventListener("abort", stop, { once: true });
  try {
    if (signal.aborted) return void 0;
    const cancelled = new Promise((resolve) => {
      controller.signal.addEventListener("abort", () => resolve(void 0), { once: true });
    });
    return await Promise.race([cancelled, host.read(binding, SYNC_OBSERVATION_LIMIT + 1, controller.signal)]);
  } finally {
    clearTimeout(deadline);
    signal.removeEventListener("abort", stop);
  }
}
async function observeSync(host, input, signal, now = Date.now) {
  const unavailable = { version: 1, state: "unavailable" };
  if (signal.aborted) return unavailable;
  if (!host) return { version: 1, state: "unsupported" };
  try {
    const parsed = request.safeParse(input);
    if (!parsed.success || signal.aborted) return unavailable;
    const { scope } = parsed.data;
    const lease = host.authorise(scope);
    if (!lease) return unavailable;
    const { binding, generation } = lease;
    if (binding === scope || !opaque.safeParse(binding).success || !Number.isSafeInteger(generation) || generation < 0) return unavailable;
    const data = await readOnce(host, binding, signal);
    if (signal.aborted || !data || data.byteLength > SYNC_OBSERVATION_LIMIT) return unavailable;
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
    const decoded = snapshot.safeParse(JSON.parse(text));
    if (!decoded.success || decoded.data.binding !== binding || canonicalJson(decoded.data) !== text) return unavailable;
    const { status } = decoded.data;
    const clock = now();
    if (!Number.isSafeInteger(clock) || status.observedAt > clock || "lastPassAt" in status && status.lastPassAt !== null && status.lastPassAt > clock) return unavailable;
    const current = host.authorise(scope);
    if (signal.aborted || current?.binding !== binding || current.generation !== generation) return unavailable;
    const ageMs2 = clock - status.observedAt;
    return ageMs2 > SYNC_OBSERVATION_TTL_MS ? { version: 1, state: "stale" } : { ...status, ageMs: ageMs2 };
  } catch {
    return unavailable;
  }
}

export {
  SYNC_OBSERVATION_LIMIT,
  SYNC_OBSERVATION_TTL_MS,
  SYNC_OBSERVATION_DISCOVERY_SCHEMA,
  SYNC_OBSERVATION_REQUEST_SCHEMA,
  SYNC_OBSERVATION_SNAPSHOT_SCHEMA,
  SYNC_OBSERVATION_SCHEMA,
  observeSync
};
