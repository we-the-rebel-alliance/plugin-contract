/// <reference lib="dom" />
/// <reference lib="dom.iterable" />

import { connectionCard } from "./render.ts"
import type { ConnectionInput } from "./view.ts"

/** Register once in a browser. Importing this entry on a server never touches the DOM. */
export function defineConnectionElement(): void {
  if (customElements.get("plugin-connection")) return
  customElements.define("plugin-connection", class extends HTMLElement {
    readonly #root = this.attachShadow({ mode: "open" })

    /** Pass reviewed data as a property. Never read credentials or JSON from the element's attributes. */
    set connection(value: { input: ConnectionInput; action?: string } | null) {
      this.#root.replaceChildren()
      if (!value) return
      this.#root.innerHTML = connectionCard(value.input, value.action)
      this.#root.querySelector("button")?.addEventListener("click", () => {
        this.dispatchEvent(new CustomEvent("connection-action", { bubbles: true, composed: true }))
      })
    }
  })
}
