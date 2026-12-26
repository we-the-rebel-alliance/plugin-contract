import * as z from "zod"
import type { Validator } from "../internal/checked.ts"
import { validator } from "../internal/validator.ts"
import { MANIFEST_VERSION } from "../manifest/types.ts"

/** Static display metadata only. A host discovers methods and grants separately. */
export interface PluginPresentation {
  readonly schemaVersion: 1
  readonly provider: { readonly id: string; readonly label: string }
  readonly artwork: readonly {
    readonly iconIndex: number
    readonly purpose: "plugin" | "provider"
    readonly background: "light" | "dark" | "either"
    readonly size?: number | undefined
  }[]
  readonly connection?: {
    readonly accountLabel: string
    readonly instructions: string
    readonly setup?: { readonly kind: "provider_registration"; readonly audience: "admin" } | undefined
    readonly scopeDescriptions?: Readonly<Record<string, string>> | undefined
  } | undefined
}

const line = (max: number) => z.string().min(1).max(max).regex(/^[^\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]+$/u).refine(s => s.trim() === s)
const name = z.string().regex(/^[a-z0-9]{1,31}$/)
const scope = line(256).refine(key => !["__proto__", "prototype", "constructor"].includes(key))
const scopeMap = z.record(scope, line(240)).refine(map => Object.keys(map).length <= 128)
// JSON.parse can create an own "__proto__" key; assign it to an ordinary object would mutate its prototype and hide it,
// so reject the own key before the record parses.
const scopeDescriptions = z.preprocess(
  value => (typeof value === "object" && value !== null && !Array.isArray(value) && Object.hasOwn(value, "__proto__") ? null : value),
  scopeMap,
).optional()
const iconIndex = z.number().int().min(0).max(15)
const presentation = z.strictObject({
  schemaVersion: z.literal(1),
  provider: z.strictObject({ id: name, label: line(80) }),
  artwork: z.array(z.strictObject({
    iconIndex,
    purpose: z.enum(["plugin", "provider"]),
    background: z.enum(["light", "dark", "either"]),
    size: z.number().int().min(1).max(1024).optional(),
  })).min(1).max(16),
  connection: z.strictObject({
    accountLabel: line(80),
    instructions: line(500),
    setup: z.strictObject({ kind: z.literal("provider_registration"), audience: z.literal("admin") }).optional(),
    scopeDescriptions,
  }).optional(),
})

export const PRESENTATION_SCHEMA: Validator<PluginPresentation> = validator("presentation.v1", presentation)

// Read only the identity and account fields here. The full manifest checker lives in the Node entry.
const projection = z.object({
  version: z.literal(MANIFEST_VERSION),
  plugin: z.object({
    name, title: line(80),
    icons: z.array(z.object({ src: z.string().max(200), type: z.string() })).min(1),
  }),
  accounts: z.object({ via: z.enum(["mcp", "integration"]) }).optional(),
})

/** Validate the sidecar against the same package's already checked capabilities. */
export function parsePresentation(raw: unknown, capabilities: unknown): PluginPresentation {
  const result = PRESENTATION_SCHEMA.check(raw)
  if (!result.ok) throw new Error("Invalid presentation.v1.json")
  const data = result.value
  const parsed = projection.safeParse(capabilities)
  if (!parsed.success) throw new Error("Missing plugin identity or invalid account mechanism")
  const { plugin, accounts } = parsed.data
  if (plugin.name !== data.provider.id || plugin.title !== data.provider.label) throw new Error("Presentation does not match the plugin")
  if (Boolean(accounts) !== Boolean(data.connection)) throw new Error("Connection metadata must match account support")
  const seen = new Set<number>()
  for (const art of data.artwork) {
    const icon = plugin.icons[art.iconIndex]
    if (icon === undefined || seen.has(art.iconIndex)) throw new Error("Unknown or duplicate icon index")
    seen.add(art.iconIndex)
    const format = icon.type === "image/png" ? "png" : icon.type === "image/svg+xml" ? "svg" : undefined
    if (!format || !/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(png|svg)$/.test(icon.src) || !icon.src.endsWith("." + format)) {
      throw new Error("Expected a package-relative PNG or SVG icon")
    }
    if ((format === "png") !== (art.size !== undefined)) throw new Error("Only PNG icons require a pixel size")
  }
  return data
}
