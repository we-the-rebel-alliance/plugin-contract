import assert from "node:assert/strict"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import { buildSync } from "esbuild"

test("the browser component bundles without server modules, registers once and emits a data-free action", () => {
  const bundle = buildSync({
    entryPoints: ["src/presentation/element.ts"], platform: "browser", bundle: true, write: false,
    format: "iife", globalName: "component",
  }).outputFiles[0]!.text
  const root = {
    innerHTML: "",
    replaceChildren() { this.innerHTML = "" },
    querySelector(selector: string) { return selector === "button" && this.innerHTML.includes("<button") ? button : null },
  }
  const button = new EventTarget()
  const registry = new Map()
  class Element extends EventTarget {
    attachShadow() { return root }
  }
  const customElements = {
    get: (name: string) => registry.get(name),
    define(name: string, value: unknown) {
      assert.equal(registry.has(name), false)
      registry.set(name, value)
    },
  }
  const api = runInNewContext(bundle + "\ncomponent", { HTMLElement: Element, customElements, CustomEvent })
  api.defineConnectionElement()
  api.defineConnectionElement()
  const tag = new (registry.get("plugin-connection"))()
  const target = {
    host: "opaque-host", subject: "opaque-subject", workspace: "opaque-workspace",
    provider: "demo", alias: "work", attempt: "opaque-attempt",
  }
  const input = {
    presentation: {
      provider: { id: "demo", label: "Demo" }, artwork: [],
      connection: { instructions: "Choose an account.", accountLabel: "Account" },
    },
    stage: "review",
    target,
    selection: { target, site: "Work site", account: "Design" },
  }
  tag.connection = { input, action: "Continue" }
  assert.match(root.innerHTML, /Connect Demo/)
  assert.match(root.innerHTML, /Intended site<\/span><b>Work site<\/b>/)
  assert.doesNotMatch(root.innerHTML, /opaque-/)
  let actions = 0
  tag.addEventListener("connection-action", (event: CustomEvent) => {
    assert.equal(event.detail, null)
    assert.equal(event.bubbles, true)
    assert.equal(event.composed, true)
    actions++
  })
  button.dispatchEvent(new Event("click"))
  assert.equal(actions, 1)
  tag.connection = null
  assert.equal(root.innerHTML, "")
})
