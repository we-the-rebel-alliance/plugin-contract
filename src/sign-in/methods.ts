/**
 * The two rules every app needs before it draws a sign-in: which methods are ways in, in what order, and what device code
 * the instructions carry.
 */
import type { SignInField, SignInMethod } from "./types.ts"

const plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** The device code OpenCode puts in an attempt's instructions: two runs of four or more capitals or digits, one dash. */
const DEVICE_CODE = /\b([A-Z0-9]{4,}-[A-Z0-9]{4,})\b/u

/**
 * The device code in an attempt's instructions, such as `WDJB-MJHT` in "Enter code WDJB-MJHT on GitHub", or undefined.
 *
 * OpenCode has no structured device code; a plugin writes it in the instructions. This is OpenCode's own reading, and
 * the client also takes a `user_code` from the attempt's URL when the page carries one.
 */
export function deviceCode(instructions: string): string | undefined {
  return DEVICE_CODE.exec(instructions)?.[1]
}

/** The fields of one method, as OpenCode sent them, or none when the list is absent. */
function fieldsOf(value: unknown): readonly SignInField[] {
  if (!Array.isArray(value)) return []
  return value.filter((field): field is SignInField => plain(field) && typeof field["key"] === "string") as readonly SignInField[]
}

/**
 * One method a person can complete, or undefined for a method the client does not offer.
 *
 * An OAuth method needs an id and a label. A key method has no id in OpenCode; the client names it `key` and gives it the
 * label the plugin wrote, or "API key" when it wrote none.
 */
export function signInMethod(value: unknown): SignInMethod | undefined {
  if (!plain(value)) return undefined
  const type = value["type"]
  if (type === "oauth") {
    const id = value["id"]
    const label = value["label"]
    if (typeof id !== "string" || id === "" || typeof label !== "string") return undefined
    return { id, type, label, form: fieldsOf(value["form"]) }
  }
  if (type === "key") {
    const label = value["label"]
    return { id: "key", type, label: typeof label === "string" && label !== "" ? label : "API key", form: fieldsOf(value["form"]) }
  }
  return undefined
}

/**
 * The methods in the order a person sees them: OpenCode's own order, except that a key is last. The first method is the
 * main way in and the rest are the other ways. The order is stable, so two equal methods never swap.
 */
export function orderMethods(methods: readonly SignInMethod[]): readonly SignInMethod[] {
  return [...methods.filter((method) => method.type !== "key"), ...methods.filter((method) => method.type === "key")]
}
