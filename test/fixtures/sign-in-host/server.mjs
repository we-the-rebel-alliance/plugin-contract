/**
 * A plugin for the sign-in conformance test: methods of every kind, so the test reads OpenCode's own list, starts each
 * kind of OAuth attempt and settles it through the real 2.4.5 routes. It is a test fixture, not a plugin to install.
 */

const credential = (methodID) => ({ type: "oauth", methodID, access: "access", refresh: "refresh", expires: 0 })

export default {
  id: "sign-in-fixture",
  async setup(context) {
    await context.integration.transform((editor) => {
      editor.update("demo", (ref) => {
        ref.name = "Demo"
      })
      editor.method.update({ integrationID: "demo", method: { type: "env", names: ["DEMO_TOKEN"] } })
      editor.method.update({ integrationID: "demo", method: { type: "command", id: "command", label: "Run a command", command: ["true"] } })
      editor.method.update({ integrationID: "demo", method: { type: "key", label: "API key" } })
      editor.method.update({
        integrationID: "demo",
        method: { id: "device", type: "oauth", label: "Use a device code" },
        async authorize() {
          const { promise, resolve } = Promise.withResolvers()
          setTimeout(() => resolve(credential("device")), 50)
          return {
            url: "https://example.com/device",
            instructions: "Enter code WDJB-MJHT on the page",
            mode: "auto",
            callback: promise,
          }
        },
      })
      editor.method.update({
        integrationID: "demo",
        method: { id: "code", type: "oauth", label: "Paste a code" },
        async authorize() {
          return {
            url: "https://example.com/code",
            instructions: "Paste the code",
            mode: "code",
            callback: async (code) => {
              if (code !== "right-code") throw new Error("The code is not right")
              return credential("code")
            },
          }
        },
      })
      editor.method.update({
        integrationID: "demo",
        method: { id: "paste", type: "oauth", label: "Paste the address" },
        async authorize() {
          const { promise, resolve } = Promise.withResolvers()
          return {
            url: "https://example.com/return",
            instructions: "Paste the address the browser landed on",
            mode: "auto",
            callback: promise,
            async submit(redirect) {
              if (!redirect.includes("code=pasted")) throw new Error("The address is not right")
              resolve(credential("paste"))
            },
          }
        },
      })
      editor.method.update({ integrationID: "demo", method: { type: "external", id: "external", label: "External" } })
    })
  },
}
