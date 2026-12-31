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

test("scope and setup copy accept the bounds, preserve reviewed text and refuse malformed values", () => {
  const withSetup: PluginPresentation = {
    ...presentation,
    connection: {
      ...connection,
      setup: { kind: "provider_registration", audience: "admin" },
      scopeDescriptions: { read: "x".repeat(240), write: "Send messages." },
    },
  }
  const parsed = parsePresentation(withSetup, manifest())
  assert.deepEqual(parsed.connection?.setup, { kind: "provider_registration", audience: "admin" })
  assert.equal(parsed.connection?.scopeDescriptions?.["read"]?.length, 240)
  const proto = JSON.parse('{"__proto__":"Read."}') as Record<string, string>
  for (const bad of [
    { connection: { ...connection, setup: { kind: "provider_registration" } } },
    { connection: { ...connection, setup: { kind: "provider_registration", audience: "user" } } },
    { connection: { ...connection, setup: { kind: "provider_registration", audience: "admin", copy: "Run setup." } } },
    { connection: { ...connection, scopeDescriptions: { read: "x".repeat(241) } } },
    { connection: { ...connection, scopeDescriptions: { read: " " } } },
    { connection: { ...connection, scopeDescriptions: { "": "Read." } } },
    { connection: { ...connection, scopeDescriptions: { ["a".repeat(257)]: "Read." } } },
    { connection: { ...connection, scopeDescriptions: proto } },
    { connection: { ...connection, instructions: "x".repeat(501) } },
    { connection: { ...connection, accountLabel: "x".repeat(81) } },
  ]) {
    assert.throws(() => parsePresentation({ ...presentation, ...bad }, manifest()), JSON.stringify(bad))
    assert.equal(PRESENTATION_SCHEMA.check({ ...presentation, ...bad }).ok, false)
  }
  const unknown = parsePresentation(
    { ...presentation, connection: { ...connection, scopeDescriptions: { read: "Read messages.", toString: "not a prototype lookup" } } },
    manifest(),
  )
  const view = connectionView({ ...input, presentation: unknown, stage: "review", scopes: ["read", "write", "missing"] })
  assert.deepEqual(view.access, [
    { scope: "read", description: "Read messages." },
    { scope: "write", description: "write" },
    { scope: "missing", description: "missing" },
  ])
  const granted = connectionView({ ...input, presentation: unknown, stage: "connected", observation: { ...observed, grantedScopes: ["read"] } })
  assert.deepEqual(granted.access, [{ scope: "read", description: "Read messages." }])
})

test("connection state fallback never reuses host success copy or an unverified account", () => {
  const pending = { ...input, stage: "connected", title: "Success", body: "Authorised", account: "Design" } as const
  const verifying = connectionView(pending)
  assert.equal(verifying.stage, "verifying")
  assert.equal(verifying.title, "Checking the connection")
  assert.equal(verifying.body, "Checking the selected account and the access it granted.")
  assert.equal(verifying.account, undefined)
  assert.deepEqual(verifying.access, [])
  assert.doesNotMatch(connectionCard(pending, "Open team"), /Success|Authorised|<button/)
  const mismatch = connectionView({ ...pending, observation: { ...observed, target: { ...target, workspace: "elsewhere" } } })
  assert.equal(mismatch.stage, "failed")
  assert.equal(mismatch.title, "Connection failed")
  assert.equal(mismatch.body, "Return to the app to review the account and try again.")
  assert.equal(mismatch.account, undefined)
  assert.deepEqual(mismatch.access, [])
  for (const observation of [
    { ...observed, grantedScopes: [" "] },
    { ...observed, grantedScopes: "read" as never },
    { ...observed, target: { ...target, subject: " " } },
    { ...observed, state: "needs_sign_in" as const },
    { ...observed, state: "error" as const },
    { ...observed, target: undefined as never },
  ]) {
    const result = connectionView({ ...pending, observation })
    assert.equal(result.stage, "failed")
    assert.equal(result.account, undefined)
    assert.deepEqual(result.access, [])
    assert.doesNotMatch(result.title, /Success|Connected/)
  }
  const reviewed = connectionView({ ...input, title: "Host title", body: "Host body" })
  assert.equal(reviewed.title, "Host title")
  assert.equal(reviewed.body, "Host body")
  const waiting = connectionView({ ...input, stage: "waiting", title: "Host title", body: "Host body", account: "Design" })
  assert.equal(waiting.title, "Host title")
  assert.equal(waiting.body, "Host body")
  assert.equal(waiting.account, "Design")
  const downgraded = connectionView({ ...input, stage: "connected", title: "Host success", body: "Host body", account: "Design" })
  assert.equal(downgraded.stage, "verifying")
  assert.equal(downgraded.title, "Checking the connection")
  assert.equal(downgraded.body, "Checking the selected account and the access it granted.")
  assert.equal(downgraded.account, undefined)
  // A reduced or empty grant is a real connected state with no implied scopes.
  const limited = connectionView({ ...pending, observation: { ...observed, grantedScopes: [] } })
  assert.equal(limited.stage, "connected")
  assert.equal(limited.accountLabel, "Team")
  assert.equal(limited.account, "Design")
  assert.deepEqual(limited.access, [])
})

test("an account-free plugin has no connection flow and shows no sign-in", () => {
  const { connection: _connection, ...passive } = presentation
  const checked = parsePresentation(passive, manifest((value) => {
    delete value.accounts
  }))
  assert.equal(checked.connection, undefined)
  assert.throws(() => parsePresentation({ ...passive, connection }, manifest((value) => {
    delete value.accounts
  })))
  assert.throws(() => parsePresentation(presentation, manifest((value) => {
    delete value.accounts
  })))
  for (const stage of ["ready", "unavailable"] as const) {
    const view = connectionView({ ...input, presentation: checked, stage, account: "ignored" })
    assert.equal(view.stage, stage)
    assert.equal(view.account, undefined)
    assert.equal(view.accountLabel, undefined)
    assert.deepEqual(view.access, [])
  }
  for (const stage of ["review", "waiting", "received", "verifying", "connected", "cancelled", "expired", "failed"] as const) {
    assert.throws(() => connectionView({ ...input, presentation: checked, stage }))
  }
  const page = connectionPage({ presentation: checked, stage: "ready", account: "ignored" })
  assert.match(page, /<title>Ready · Demo<\/title>/)
  assert.match(page, /This plugin needs no separate sign-in\./)
  assert.doesNotMatch(page, /Sign in|Connect Demo|ignored|<button|<script/)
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

test("an opt-in selection shows the intended site and account separately on review, expiry and both mismatches", () => {
  const parts = {
    target: { ...target, host: "opaque-host-id", subject: "opaque-subject-id", workspace: "opaque-workspace-id", alias: "opaque-alias-id", attempt: "opaque-attempt-id" },
    site: "Intended site",
    account: "Design",
  }
  const chosen = { target: parts.target, site: parts.site, account: parts.account }
  const opaque = ["opaque-host-id", "opaque-subject-id", "opaque-workspace-id", "opaque-alias-id", "opaque-attempt-id"]

  const plainReview = connectionView({ ...input, account: "Design" })
  assert.equal("selection" in plainReview, false)
  assert.deepEqual(connectionView({ ...input, account: "Design" }), plainReview)

  const variants = [
    { label: "neutral", brand: undefined },
    { label: "branded", brand: { name: "Sample host", accent: "#3454bc" } },
  ]
  for (const { label, brand } of variants) {
    const base: ConnectionInput = { ...input, target: parts.target, account: "Design", selection: chosen, ...(brand ? { brand } : {}) }
    const review = connectionView({ ...base, stage: "review", scopes: ["read"] })
    assert.equal(review.stage, "review", label)
    assert.deepEqual(review.selection, { site: "Intended site", account: "Design" }, label)
    assert.deepEqual(review.access, [{ scope: "read", description: "Read messages." }], label)
    assert.equal(review.account, "Design", label)

    const expired = connectionView({ ...base, stage: "expired" })
    assert.equal(expired.stage, "expired", label)
    assert.deepEqual(expired.selection, { site: "Intended site", account: "Design" }, label)
    assert.deepEqual(expired.access, [], label)
    assert.equal(expired.account, "Design", label)

    const mismatchTargets = [
      { ...parts.target, subject: "opaque-other-subject" },
      { ...parts.target, workspace: "opaque-other-workspace" },
      { ...parts.target, host: "opaque-other-host" },
    ]
    for (const observedTarget of mismatchTargets) {
      const mismatchInput: ConnectionInput = {
        ...base,
        stage: "connected",
        observation: { target: observedTarget, state: "ready", grantedScopes: ["read", "write"] },
      }
      const mismatch = connectionView(mismatchInput)
      assert.equal(mismatch.stage, "failed", label)
      assert.equal(mismatch.account, undefined, label)
      assert.deepEqual(mismatch.selection, { site: "Intended site", account: "Design" }, label)
      assert.deepEqual(mismatch.access, [], label)
      assert.doesNotMatch(mismatch.title, /connected|approved/i, label)
      assert.doesNotMatch(mismatch.body, /granted|ready/i, label)

      const page = connectionPage(mismatchInput)
      const card = connectionCard(mismatchInput, "Continue")
      for (const surface of [page, card]) {
        assert.match(surface, /Intended site/, label)
        assert.match(surface, /Intended account/, label)
        assert.ok(surface.includes("Intended site"), label)
        assert.ok(surface.includes("Design"), label)
        assert.ok(surface.includes("Connection failed"), label)
        assert.ok(surface.includes('data-stage="failed"'), label)
        assert.doesNotMatch(surface, /Read messages\.|Send messages\.|Granted access|Connected|>Continue</, label)
        assert.equal(surface.includes("opaque-other-"), false, label)
        assert.equal(surface.includes("Sample host"), brand !== undefined, label)
        for (const value of opaque) assert.equal(surface.includes(value), false, `${label} ${value}`)
      }
      assert.doesNotMatch(page, /<button/, label)
      assert.doesNotMatch(card, /<button/, label)
    }

    const reviewPage = connectionPage({ ...base, stage: "review", scopes: ["read"] })
    const reviewCard = connectionCard({ ...base, stage: "review", scopes: ["read"] }, "Continue")
    const expiredPage = connectionPage({ ...base, stage: "expired" })
    const expiredCard = connectionCard({ ...base, stage: "expired" }, "Try again")
    for (const surface of [reviewPage, reviewCard, expiredPage, expiredCard]) {
      assert.match(surface, /data-selection="intended"/, label)
      assert.ok(surface.includes("Intended site"), label)
      assert.ok(surface.includes("Intended account"), label)
      assert.equal(surface.includes("Sample host"), brand !== undefined, label)
      for (const value of opaque) assert.equal(surface.includes(value), false, `${label} ${value}`)
    }
    assert.ok(reviewPage.includes("Read messages."), label)
    assert.ok(expiredPage.includes("start a new request"), label)
    assert.doesNotMatch(expiredPage, /<button/, label)
    assert.match(expiredCard, />Try again</, label)
  }
})

test("the same display name on a mismatched observation never becomes confirmed", () => {
  const target = { host: "opaque-host", subject: "subject-a", workspace: "opaque-workspace", provider: "demo", alias: "work", attempt: "opaque-attempt" }
  const selection = { target, site: "Work site", account: "Ana Silva" }
  const mismatch = connectionView({
    presentation, stage: "connected", target, account: "Ana Silva", selection,
    observation: { target: { ...target, subject: "subject-b" }, state: "ready", grantedScopes: ["write"] },
  })
  assert.equal(mismatch.stage, "failed")
  assert.equal(mismatch.account, undefined)
  assert.equal(mismatch.accountLabel, undefined)
  assert.deepEqual(mismatch.selection, { site: "Work site", account: "Ana Silva" })
  assert.deepEqual(mismatch.access, [])
  const card = connectionCard({ presentation, stage: "connected", target, account: "Ana Silva", selection,
    observation: { target: { ...target, subject: "subject-b" }, state: "ready", grantedScopes: ["write"] } }, "Continue")
  assert.match(card, /Intended account<\/span><b>Ana Silva<\/b>/)
  assert.doesNotMatch(card, /Send messages\.|>write<|Granted access|Continue/)
})

test("malformed or untied selections are refused and selection labels are escaped", () => {
  const good = { target, site: "Work site", account: "Design" }
  const bad = [
    null, "site", [], {},
    { ...good, target: undefined },
    { ...good, target: null },
    { ...good, target: { ...target, extra: "nope" } },
    { ...good, target: { ...target, subject: " " } },
    { ...good, target: { ...target, workspace: "other" } },
    { ...good, target: { ...target, subject: "other" } },
    { ...good, site: "" }, { ...good, site: " Work" }, { ...good, site: "Work\nsite" },
    { ...good, account: "Design\r" }, { ...good, account: "x".repeat(201) },
    { ...good, site: "\u202eWork" }, { ...good, account: "\u2066Design" },
    { ...good, site: 42 }, { ...good, account: null },
    { ...good, extra: "nope" },
    { target: good.target, site: "Work site" },
    { target: good.target, account: "Design" },
  ]
  for (const selection of bad) {
    assert.throws(() => connectionView({ ...input, selection: selection as never }), /selection/i, JSON.stringify(selection))
    assert.throws(() => connectionCard({ ...input, selection: selection as never }), /selection/i)
    assert.throws(() => connectionPage({ ...input, selection: selection as never }), /selection/i)
  }
  assert.throws(() => connectionView({ ...input, target: undefined as never, selection: good }), /selection/i)
  const text = '</style><script>alert("x")</script> & "quote"'
  const inputWithText: ConnectionInput = {
    ...input,
    selection: { target, site: text, account: text },
    brand: { name: "Sample", icon: pixel },
  }
  for (const surface of [connectionCard(inputWithText, text), connectionPage(inputWithText)]) {
    assert.match(surface, /&lt;\/style&gt;&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; &amp; &quot;quote&quot;/)
    assert.doesNotMatch(surface, /<script|<style><\/style>alert|>quote<\/b>/)
  }
  const stored = connectionView(inputWithText)
  assert.deepEqual(stored.selection, { site: text, account: text })
  assert.equal(JSON.stringify(stored).includes("subject"), false)
})

test("an explicit failed stage and every downgraded mismatch suppress success cues across all target fields and brands", () => {
  const baseTarget = {
    host: "opaque-host", subject: "opaque-subject", workspace: "opaque-workspace",
    provider: "demo", alias: "work", attempt: "opaque-attempt",
  }
  const selection = { target: baseTarget, site: "Intended site", account: "Design" }
  const fields = ["host", "subject", "workspace", "provider", "alias", "attempt"] as const
  const variants = [
    { label: "neutral", brand: undefined },
    { label: "branded", brand: { name: "Sample host", accent: "#3454bc" } },
  ]
  for (const { label, brand } of variants) {
    for (const field of fields) {
      const observationTarget = { ...baseTarget, [field]: "other-" + field }
      for (const explicit of [true, false]) {
        const failedInput: ConnectionInput = {
          ...input,
          ...(brand ? { brand } : {}),
          stage: explicit ? "failed" : "connected",
          target: baseTarget,
          selection,
          account: "Other account",
          title: "Connected",
          body: "Authorised and ready",
          scopes: ["read", "write"],
          observation: { target: observationTarget, state: "ready", grantedScopes: ["read", "write"] },
        }
        const view = connectionView(failedInput)
        assert.equal(view.stage, "failed", `${label} ${field} explicit=${explicit}`)
        assert.equal(view.title, "Connection failed", `${label} ${field} explicit=${explicit}`)
        assert.equal(view.body, "Return to the app to review the account and try again.", `${label} ${field} explicit=${explicit}`)
        assert.equal(view.account, undefined, `${label} ${field} explicit=${explicit}`)
        assert.equal(view.accountLabel, undefined, `${label} ${field} explicit=${explicit}`)
        assert.deepEqual(view.access, [], `${label} ${field} explicit=${explicit}`)
        assert.deepEqual(view.selection, { site: "Intended site", account: "Design" }, `${label} ${field} explicit=${explicit}`)

        const page = connectionPage(failedInput)
        const card = connectionCard(failedInput, "Continue")
        for (const surface of [page, card]) {
          assert.ok(surface.includes("Intended site"), `${label} ${field} explicit=${explicit}`)
          assert.ok(surface.includes("Design"), `${label} ${field} explicit=${explicit}`)
          assert.ok(surface.includes("Connection failed"), `${label} ${field} explicit=${explicit}`)
          assert.ok(surface.includes('data-stage="failed"'), `${label} ${field} explicit=${explicit}`)
          assert.doesNotMatch(surface, /Other account|Connected|Authorised and ready|Requested access|Granted access|Read messages\.|Send messages\.|>Continue</, `${label} ${field} explicit=${explicit}`)
          assert.equal(surface.includes("Sample host"), brand !== undefined, `${label} ${field} explicit=${explicit}`)
          for (const value of Object.values(baseTarget)) {
            assert.equal(surface.includes(value), false, `${label} ${field} ${value} explicit=${explicit}`)
          }
        }
        assert.doesNotMatch(page, /<button/, `${label} ${field} explicit=${explicit}`)
        assert.doesNotMatch(card, /<button/, `${label} ${field} explicit=${explicit}`)
      }
    }
  }
})

test("success and recovery states keep their intended cues beside an opt-in selection", () => {
  const connectedInput: ConnectionInput = {
    ...input,
    stage: "connected",
    target,
    selection: { target, site: "Intended site", account: "Design" },
    account: "Design",
    observation: { target, state: "ready", grantedScopes: ["read"] },
  }
  const connected = connectionView(connectedInput)
  assert.equal(connected.stage, "connected")
  assert.equal(connected.account, "Design")
  assert.equal(connected.accountLabel, "Team")
  assert.deepEqual(connected.access, [{ scope: "read", description: "Read messages." }])
  assert.equal(connected.selection, undefined)
  assert.match(connectionCard(connectedInput, "Continue"), /Granted access|<button/)

  const reviewInput: ConnectionInput = { ...input, stage: "review", selection: { target, site: "Intended site", account: "Design" }, scopes: ["read"] }
  const review = connectionView(reviewInput)
  assert.equal(review.stage, "review")
  assert.deepEqual(review.selection, { site: "Intended site", account: "Design" })
  assert.deepEqual(review.access, [{ scope: "read", description: "Read messages." }])
  assert.match(connectionCard(reviewInput, "Continue"), /Requested access|<button/)

  const expiredInput: ConnectionInput = { ...input, stage: "expired", target, selection: { target, site: "Intended site", account: "Design" }, account: "Design" }
  const expired = connectionView(expiredInput)
  assert.equal(expired.stage, "expired")
  assert.equal(expired.account, "Design")
  assert.deepEqual(expired.selection, { site: "Intended site", account: "Design" })
  assert.deepEqual(expired.access, [])
  assert.match(connectionCard(expiredInput, "Try again"), />Try again</)
  assert.doesNotMatch(connectionPage(expiredInput), /<button/)

  const verifyingInput: ConnectionInput = { ...input, stage: "connected", target, selection: { target, site: "Intended site", account: "Design" }, account: "Design", title: "Connected", body: "Authorised" }
  const verifying = connectionView(verifyingInput)
  assert.equal(verifying.stage, "verifying")
  assert.equal(verifying.account, undefined)
  assert.equal(verifying.selection, undefined)
  assert.doesNotMatch(connectionCard(verifyingInput, "Continue"), /Connected|Authorised|<button/)
})

test("intended site and account labels refuse embedded control and bidi characters on both surfaces", () => {
  for (const character of ["\u0085", "\u200e", "\u200f", "\u061c"]) {
    for (const field of ["site", "account"] as const) {
      const label = field === "site" ? `Work${character}site` : `Design${character}er`
      const selection = { target, site: "Work site", account: "Design", [field]: label }
      const codePoint = "U+" + character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")
      const message = `${field} ${codePoint}`
      assert.throws(() => connectionView({ ...input, selection }), /Invalid connection selection/, message)
      assert.throws(() => connectionCard({ ...input, selection }, "Continue"), /Invalid connection selection/, message)
      assert.throws(() => connectionPage({ ...input, selection }), /Invalid connection selection/, message)
    }
  }
})
