// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.10. Built by scripts/build.mjs; do not edit.
import {
  MANIFEST_VERSION
} from "./chunk-PU4HC2UY.js";
import {
  validator
} from "./chunk-7EOJZZGQ.js";
import {
  _enum,
  array,
  literal,
  number,
  object,
  preprocess,
  record,
  strictObject,
  string
} from "./chunk-TC7K63WA.js";

// src/presentation/schema.ts
var line = (max) => string().min(1).max(max).regex(/^[^\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]+$/u).refine((s) => s.trim() === s);
var name = string().regex(/^[a-z0-9]{1,31}$/);
var scope = line(256).refine((key) => !["__proto__", "prototype", "constructor"].includes(key));
var scopeMap = record(scope, line(240)).refine((map) => Object.keys(map).length <= 128);
var scopeDescriptions = preprocess(
  (value) => typeof value === "object" && value !== null && !Array.isArray(value) && Object.hasOwn(value, "__proto__") ? null : value,
  scopeMap
).optional();
var iconIndex = number().int().min(0).max(15);
var presentation = strictObject({
  schemaVersion: literal(1),
  provider: strictObject({ id: name, label: line(80) }),
  artwork: array(strictObject({
    iconIndex,
    purpose: _enum(["plugin", "provider"]),
    background: _enum(["light", "dark", "either"]),
    size: number().int().min(1).max(1024).optional()
  })).min(1).max(16),
  connection: strictObject({
    accountLabel: line(80),
    instructions: line(500),
    setup: strictObject({ kind: literal("provider_registration"), audience: literal("admin") }).optional(),
    scopeDescriptions
  }).optional()
});
var PRESENTATION_SCHEMA = validator("presentation.v1", presentation);
var projection = object({
  version: literal(MANIFEST_VERSION),
  plugin: object({
    name,
    title: line(80),
    icons: array(object({ src: string().max(200), type: string() })).min(1)
  }),
  accounts: object({ via: _enum(["mcp", "integration"]) }).optional()
});
function parsePresentation(raw, capabilities) {
  const result = PRESENTATION_SCHEMA.check(raw);
  if (!result.ok) throw new Error("Invalid presentation.v1.json");
  const data = result.value;
  const parsed = projection.safeParse(capabilities);
  if (!parsed.success) throw new Error("Missing plugin identity or invalid account mechanism");
  const { plugin, accounts } = parsed.data;
  if (plugin.name !== data.provider.id || plugin.title !== data.provider.label) throw new Error("Presentation does not match the plugin");
  if (Boolean(accounts) !== Boolean(data.connection)) throw new Error("Connection metadata must match account support");
  const seen = /* @__PURE__ */ new Set();
  for (const art of data.artwork) {
    const icon = plugin.icons[art.iconIndex];
    if (icon === void 0 || seen.has(art.iconIndex)) throw new Error("Unknown or duplicate icon index");
    seen.add(art.iconIndex);
    const format = icon.type === "image/png" ? "png" : icon.type === "image/svg+xml" ? "svg" : void 0;
    if (!format || !/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(png|svg)$/.test(icon.src) || !icon.src.endsWith("." + format)) {
      throw new Error("Expected a package-relative PNG or SVG icon");
    }
    if (format === "png" !== (art.size !== void 0)) throw new Error("Only PNG icons require a pixel size");
  }
  return data;
}

export {
  PRESENTATION_SCHEMA,
  parsePresentation
};
