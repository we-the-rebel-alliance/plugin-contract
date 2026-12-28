// @we-the-rebel-alliance/plugin-contract 0.0.0-beta.10. Built by scripts/build.mjs; do not edit.
import {
  fromJSONSchema
} from "./chunk-LLPJXQ7V.js";

// src/internal/param-schema.ts
var plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function paramSchemaOf(spec) {
  if (!plain(spec)) return void 0;
  const { binding: _binding, relative: _relative, me: _me, describe: _describe, ...schema } = spec;
  if (typeof schema["required"] !== "boolean") return schema;
  const { required: _required, ...rest } = schema;
  return rest;
}
function compileParamSchema(spec) {
  const schema = paramSchemaOf(spec);
  if (schema === void 0) return void 0;
  try {
    return fromJSONSchema(schema);
  } catch {
    return void 0;
  }
}
function paramSchemaProblems(spec, what) {
  const schema = paramSchemaOf(spec);
  if (schema === void 0) return [`${what} must be a JSON Schema object`];
  try {
    fromJSONSchema(schema);
  } catch (error) {
    const reason = error instanceof Error ? error.message.replace(/\s+/g, " ").slice(0, 200) : "it cannot be read";
    return [`${what} must be a JSON Schema 2020-12 object: ${reason}`];
  }
  return [];
}

export {
  compileParamSchema,
  paramSchemaProblems
};
