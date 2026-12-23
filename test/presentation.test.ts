import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { indexPresentation, presentationFindings } from "../src/kit/presentation.ts"
import { readPlugin } from "../src/kit/plugin.ts"
import {
  connectionCard, connectionPage, connectionView, parsePresentation, PRESENTATION_SCHEMA,
  type ConnectionInput, type ConnectionTarget, type PluginPresentation,
} from "../src/presentation.ts"
import { manifest } from "./support/manifest.ts"

const icon = { iconIndex: 0, purpose: "provider", background: "light" } as const
const connection = {
  accountLabel: "Team",
  instructions: "Choose a team.",
  scopeDescriptions: { read: "Read messages.", write: "Send messages." },
}
const presentation: PluginPresentation = {
  schemaVersion: 1, provider: { id: "demo", label: "Demo" }, artwork: [icon], connection,
}
const target: ConnectionTarget = {
  host: "host", subject: "person", workspace: "workspace", provider: "demo", alias: "work", attempt: "one",
}
const input: ConnectionInput = { presentation, stage: "review", account: "Design", scopes: ["read", "write"], target }
const observed = { target, state: "ready", grantedScopes: ["read"] } as const
const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="

test("the sidecar binds provider, account mechanism and local assets to one installed manifest", () => {
  assert.deepEqual(parsePresentation(presentation, manifest()), presentation)
  for (const version of [undefined, 1, "2", 3]) {
    assert.throws(() => parsePresentation(presentation, { ...manifest(), version }))
  }
  assert.throws(() => parsePresentation({ ...presentation, schemaVersion: 2 }, manifest()))
  assert.equal(PRESENTATION_SCHEMA.check(presentation).ok, true)
  for (const bad of [
    { schemaVersion: 2 }, { provider: { id: "other", label: "Demo" } }, { brand: "Host" },
    { artwork: [] }, { artwork: [icon, icon] }, { artwork: [{ ...icon, iconIndex: 1 }] },
    { artwork: [{ ...icon, size: 128 }] }, { connection: undefined },
    { connection: { ...connection, instructions: "line\nbreak" } },
    { connection: { ...connection, redirect: "https://example.test" } },
    { connection: { ...connection, setup: { kind: "provider_registration", audience: "user" } } },
    { connection: { ...connection, scopeDescriptions: { constructor: "invalid" } } },
  ]) assert.throws(() => parsePresentation({ ...presentation, ...bad }, manifest()))
  for (const src of ["/file.svg", "../file.svg", "dir/../file.svg", "https://example.test/icon.svg", "icon.png", "a\\b.svg"]) {
    assert.throws(() => parsePresentation(presentation, manifest(m => { m.plugin.icons[0].src = src })))
  }
  assert.throws(() => parsePresentation(presentation, manifest(m => { delete m.accounts })))
})

test("a passive plugin can show status without suggesting an account or approval", () => {
  const { connection: _, ...passive } = presentation
  const checked = parsePresentation(passive, manifest(m => { delete m.accounts }))
  const view = connectionView({ ...input, presentation: checked, stage: "ready" })
  assert.equal(view.account, undefined)
  assert.deepEqual(view.access, [])
  assert.throws(() => connectionView({ ...input, presentation: checked }))
  assert.throws(() => connectionView({ ...input, stage: "ready" }))
  assert.throws(() => connectionView({ ...input, stage: "constructor" as never }))
})

test("only requested scopes appear at review, only observed scopes after verification", () => {
  const view = connectionView({ ...input, scopes: ["read", "read", "unlisted", "toString"] })
  assert.deepEqual(view.access, [
    { scope: "read", description: "Read messages." },
    { scope: "unlisted", description: "unlisted" },
    { scope: "toString", description: "toString" },
  ])
  const ready = connectionView({ ...input, stage: "connected", observation: observed })
  assert.equal(ready.stage, "connected")
  assert.equal(ready.accountLabel, "Team")
  assert.deepEqual(ready.access, [{ scope: "read", description: "Read messages." }])
  for (const stage of ["received", "waiting", "verifying", "expired", "cancelled", "unavailable", "failed"] as const) {
    const state = connectionView({ ...input, stage, observation: observed })
    assert.equal(state.stage, stage)
    assert.deepEqual(state.access, [])
    assert.doesNotMatch(state.title, /connected/i)
  }
})

test("a receipt or stale account cannot become a success screen", () => {
  const pending = { ...input, stage: "connected", title: "Success", body: "Authorised" } as const
  assert.equal(connectionView(pending).stage, "verifying")
  assert.doesNotMatch(connectionCard(pending, "Open team"), /<button|Open team/)
  assert.doesNotMatch(connectionPage(pending), /Success|Authorised|Design|Granted access/)
  for (const key of Object.keys(target)) {
    const observation = { ...observed, target: { ...target, [key]: "other" } }
    const result = connectionView({ ...pending, observation })
    assert.equal(result.stage, "failed")
    assert.equal(result.account, undefined)
    assert.deepEqual(result.access, [])
    assert.notEqual(result.title, pending.title)
    assert.doesNotMatch(connectionCard({ ...pending, observation }, "Open team"), /<button|Open team/)
  }
  for (const selection of [{ ...target, attempt: " " }, { ...target, provider: "another" }]) {
    assert.equal(connectionView({ ...pending, target: selection, observation: { ...observed, target: selection } }).stage, "failed")
  }
  for (const state of ["needs_sign_in", "error"] as const) {
    assert.equal(connectionView({ ...pending, observation: { ...observed, state } }).stage, "failed")
  }
})

test("the passive page is self-contained and keeps product and provider independent", () => {
  const neutral = connectionPage({ ...input, providerIcon: pixel })
  assert.match(neutral, /<title>Connect Demo<\/title>/)
  assert.match(neutral, /rel="icon"/)
  assert.match(neutral, /default-src 'none'/)
  assert.doesNotMatch(neutral, /<script|<button|<form|<a |class="brand"/)
  const branded = connectionPage({ ...input, providerIcon: pixel, providerBackground: "dark", theme: "dark",
    brand: { name: "Sample", accent: "#eeeeee", icon: pixel } })
  assert.match(branded, /Connect Demo · Sample/)
  assert.match(branded, /data-theme="dark"/)
  assert.match(branded, /data-plate="dark"/)
  assert.match(branded, /--on:#000/)
  assert.equal(branded.match(/<img /g)?.length, 2)
  assert.match(connectionCard(input, "Review"), /<button type="button"[^>]+>Review<\/button>/)
})

test("an untrusted string stays text and invalid images fall back to letters", () => {
  const text = '</style><script>alert("x")</script>'
  for (const url of ["https://example.test", "data:image/svg+xml,<svg>", "data:image/png;base64,YnJva2Vu", pixel + "a".repeat(131072)]) {
    const html = connectionCard({ ...input, title: text, account: text, scopes: [text], providerIcon: url,
      brand: { name: text, accent: "#000000;display:none", icon: url } }, text)
    assert.match(html, /&lt;script&gt;/)
    assert.doesNotMatch(html, /<script|<img|display:none|<svg/)
  }
})

test("the kit checks opt-in exports, bytes, dimensions, digests and symlinks", () => {
  const dir = mkdtempSync(join(tmpdir(), "presentation-"))
  try {
    mkdirSync(join(dir, "assets"))
    const write = (name: string, value: unknown) => writeFileSync(join(dir, name), JSON.stringify(value))
    const pkg = { name: "demo", version: "1.2.3", capabilities: manifest() }
    const findings = () => presentationFindings(readPlugin(dir))
    write("package.json", pkg)
    assert.deepEqual(findings(), [])
    const exports = { "./presentation.v1.json": "./presentation.v1.json", "./package.json": "./package.json" }
    write("package.json", { ...pkg, exports })
    assert.equal(findings()[0]?.id, "KIT_PRESENTATION")
    write("presentation.v1.json", presentation)
    assert.equal(findings()[0]?.id, "KIT_PRESENTATION")
    const asset = join(dir, "assets/icon.svg")
    writeFileSync(asset, "<svg></svg>")
    assert.equal(findings()[0]?.id, "KIT_PRESENTATION")
    write("package.json", { ...pkg, exports: { ...exports, "./icon.svg": "./assets/icon.svg" } })
    assert.deepEqual(findings(), [])
    const first = indexPresentation(dir)
    assert.equal(first.version, "1.2.3")
    assert.match(first.artwork[0]!.hash, /^sha256:[0-9a-f]{64}$/)
    write("presentation.v1.json", { ...presentation, connection: { ...connection, instructions: "New copy" } })
    const next = indexPresentation(dir)
    assert.equal(next.manifestHash, first.manifestHash)
    assert.notEqual(next.presentationHash, first.presentationHash)
    write("package.json", { ...pkg, exports: {} })
    assert.throws(() => indexPresentation(dir))
    write("package.json", pkg)
    writeFileSync(asset, "<svg>" + "x".repeat(100000))
    assert.throws(() => indexPresentation(dir))
    rmSync(asset)
    writeFileSync(join(dir, "other.svg"), "<svg></svg>")
    symlinkSync("../other.svg", asset)
    assert.throws(() => indexPresentation(dir))
    pkg.capabilities.plugin.icons = [{ src: "assets/icon.png", type: "image/png" }]
    write("package.json", pkg)
    const png = join(dir, "assets/icon.png")
    writeFileSync(png, Buffer.from(pixel.split(",")[1]!, "base64"))
    write("presentation.v1.json", { ...presentation, artwork: [{ ...icon, size: 1 }] })
    assert.equal(indexPresentation(dir).artwork[0]!.size, 1)
    write("presentation.v1.json", { ...presentation, artwork: [{ ...icon, size: 2 }] })
    assert.throws(() => indexPresentation(dir))
    writeFileSync(png, "invalid")
    assert.throws(() => indexPresentation(dir))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
