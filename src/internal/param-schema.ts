/**
 * A param's JSON Schema, read the one way the manifest check and a read both read it.
 *
 * A param declaration is a JSON Schema 2020-12 with annotations beside it. `required` may be the boolean annotation
 * (`true` when every read must supply the param), and that is the one annotation a schema reader would misread as a
 * JSON Schema keyword: an object schema's `required` is a list. The boolean is taken out before zod reads the schema;
 * a list is left where it is.
 */
import * as z from "zod"

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** A param's JSON Schema, or undefined when the declaration is not a JSON Schema object. */
export function paramSchemaOf(spec: unknown): Record<string, unknown> | undefined {
  if (!plain(spec)) return undefined
  if (typeof spec["required"] !== "boolean") return spec
  const { required: _required, ...schema } = spec
  return schema
}

/** A param's JSON Schema compiled, or undefined when this package cannot read it. */
export function compileParamSchema(spec: unknown): z.ZodType | undefined {
  const schema = paramSchemaOf(spec)
  if (schema === undefined) return undefined
  try {
    return z.fromJSONSchema(schema as z.core.JSONSchema.JSONSchema)
  } catch {
    return undefined
  }
}

/** Every problem with a param's JSON Schema, one sentence each. */
export function paramSchemaProblems(spec: unknown, what: string): string[] {
  const schema = paramSchemaOf(spec)
  if (schema === undefined) return [`${what} must be a JSON Schema object`]
  try {
    z.fromJSONSchema(schema as z.core.JSONSchema.JSONSchema)
  } catch (error) {
    const reason = error instanceof Error ? error.message.replace(/\s+/g, " ").slice(0, 200) : "it cannot be read"
    return [`${what} must be a JSON Schema 2020-12 object: ${reason}`]
  }
  return []
}
