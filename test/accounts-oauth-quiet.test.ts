import assert from "node:assert/strict"
import { describe, test } from "node:test"
import {
  createQuietSurface,
  hasConnectedAccount,
  OAUTH_CLIENT_OPTIONS_SCHEMA,
  oauthClientOptions,
  openCodeOAuthConfig,
} from "../src/accounts.ts"

describe("oauthClientOptions", () => {
  test("returns undefined when options.oauth is absent", () => {
    assert.deepEqual(oauthClientOptions(undefined), { ok: true, value: undefined })
    assert.deepEqual(oauthClientOptions({}), { ok: true, value: undefined })
    assert.deepEqual(oauthClientOptions({ oauth: undefined }), { ok: true, value: undefined })
  })

  test("accepts CIMD clientId + redirectUri and emits config with no client_secret or callback_port", () => {
    const checked = oauthClientOptions({
      oauth: {
        clientId: "https://app.example.test/oauth/client.json",
        redirectUri: "https://app.example.test/connected",
      },
    })
    assert.equal(checked.ok, true)
    if (!checked.ok || !checked.value) return
    const cfg = openCodeOAuthConfig(checked.value)
    assert.deepEqual(cfg, {
      client_id: "https://app.example.test/oauth/client.json",
      redirect_uri: "https://app.example.test/connected",
    })
    assert.equal("client_secret" in cfg, false)
    assert.equal("callback_port" in cfg, false)
  })

  test("accepts redirectUri alone for dynamic client registration", () => {
    const checked = oauthClientOptions({ oauth: { redirectUri: "https://app.example.test/connected" } })
    assert.equal(checked.ok, true)
    if (!checked.ok || !checked.value) return
    const cfg = openCodeOAuthConfig(checked.value)
    assert.deepEqual(cfg, { redirect_uri: "https://app.example.test/connected" })
    assert.equal("client_id" in cfg, false)
    assert.equal("client_secret" in cfg, false)
  })

  test("allows HTTPS loopback clientId for local TLS testing while forbidding explicit port on redirectUri", () => {
    const localClient = oauthClientOptions({
      oauth: {
        clientId: "https://127.0.0.1:46511/oauth/client.json",
        redirectUri: "https://app.example.test/connected",
      },
    })
    assert.equal(localClient.ok, true)

    const withPort = oauthClientOptions({
      oauth: {
        clientId: "https://app.example.test/oauth/client.json",
        redirectUri: "https://app.example.test:8443/connected",
      },
    })
    assert.equal(withPort.ok, false)
    assert.ok(!withPort.ok && withPort.problems.some((p) => p.includes("port")))

    const withDefaultPort = oauthClientOptions({
      oauth: { redirectUri: "https://app.example.test:443/connected" },
    })
    assert.equal(withDefaultPort.ok, false)
  })

  test("rejects client_secret (including empty string), callback_port, http://, query strings and fragments", () => {
    for (const bad of [
      { redirectUri: "https://app.example.test/connected", clientSecret: "" },
      { redirectUri: "https://app.example.test/connected", client_secret: "secret" },
      { redirectUri: "https://app.example.test/connected", callbackPort: 4321 },
      { redirectUri: "https://app.example.test/connected", callback_port: 4321 },
      { redirectUri: "http://app.example.test/connected" },
      { redirectUri: "https://app.example.test/connected?foo=bar" },
      { redirectUri: "https://app.example.test/connected#frag" },
      { redirectUri: "https://user:pass@app.example.test/connected" },
      { clientId: "http://app.example.test/oauth/client.json", redirectUri: "https://app.example.test/connected" },
      { clientId: "https://app.example.test/oauth/client.json" },
    ]) {
      const checked = oauthClientOptions({ oauth: bad })
      assert.equal(checked.ok, false, `expected failure for ${JSON.stringify(bad)}`)
    }
    const badUrls = [
      "https://app.example.test:4\t43/connected",
      "https://app.example.test:443\t/connected",
      "https://app.example.test:443\n/connected",
      "https://app.example.test:/connected",
      "https://[::1]:/connected",
      "https://app.example.test/connected?",
      "https://app.example.test/connected#",
      "https://@app.example.test/connected",
      "https://:@app.example.test/connected",
      "https://app.ex\tample.test/connected",
      "https://app.example.test\\connected",
      "https:\\\\app.example.test:443\\connected",
      "https:app.example.test:443/connected",
      "https:/app.example.test:443/connected",
      "https:///app.example.test:443/connected",
      "https:////app.example.test:443/connected",
      "https://app.example.test/co\u0085nnected",
    ]
    for (const redirectUri of badUrls) {
      assert.equal(oauthClientOptions({ oauth: { redirectUri } }).ok, false, `should reject ${JSON.stringify(redirectUri)}`)
    }
    assert.equal(
      oauthClientOptions({ oauth: { clientId: "https://127.0.0.1:/oauth/client.json", redirectUri: "https://app.example.test/connected" } }).ok,
      false,
    )
    assert.equal(
      oauthClientOptions({ oauth: { clientId: "https://evil.example:9999/oauth/client.json", redirectUri: "https://app.example.test/connected" } }).ok,
      false,
    )
    assert.equal(oauthClientOptions({ oauth: new Date() as unknown as Record<string, unknown> }).ok, false)
    assert.throws(() => openCodeOAuthConfig({ redirectUri: "http://app.example.test/connected" }), /OPTIONS_INVALID/)
    assert.equal(OAUTH_CLIENT_OPTIONS_SCHEMA.additionalProperties, false)
  })
})

describe("quiet-until-connected helpers", () => {
  test("hasConnectedAccount is true only when at least one account is ready", () => {
    assert.equal(hasConnectedAccount([]), false)
    assert.equal(hasConnectedAccount([{ state: "needs_sign_in" }, { state: "error" }]), false)
    assert.equal(hasConnectedAccount([{ state: "needs_sign_in" }, { state: "ready" }]), true)
  })

  test("createQuietSurface defers registration while disconnected and serialises toggles", async () => {
    let registers = 0
    let disposes = 0
    const surface = await createQuietSurface({
      connected: false,
      register: async () => {
        registers++
        return async () => {
          disposes++
        }
      },
    })
    assert.equal(surface.active, false)
    assert.equal(registers, 0)

    await Promise.all([surface.setConnected(true), surface.setConnected(true)])
    assert.equal(surface.active, true)
    assert.equal(registers, 1)
    assert.equal(disposes, 0)

    await surface.setConnected(false)
    assert.equal(surface.active, false)
    assert.equal(disposes, 1)

    await surface.setConnected(true)
    assert.equal(surface.active, true)
    assert.equal(registers, 2)

    await surface.dispose()
    assert.equal(surface.active, false)
    assert.equal(disposes, 2)

    await surface.setConnected(true)
    assert.equal(surface.active, false)
    assert.equal(registers, 2)
  })

  test("createQuietSurface handles synchronous void disposers and synchronous throws safely", async () => {
    const syncVoid = await createQuietSurface({
      connected: true,
      register: () => () => undefined,
    })
    assert.equal(syncVoid.active, true)
    await syncVoid.setConnected(false)
    assert.equal(syncVoid.active, false)
    await syncVoid.setConnected(true)
    await syncVoid.dispose()
    assert.equal(syncVoid.active, false)

    const syncThrow = await createQuietSurface({
      connected: true,
      register: () => () => {
        throw new Error("sync boom")
      },
    })
    assert.equal(syncThrow.active, true)
    await syncThrow.setConnected(false)
    assert.equal(syncThrow.active, false)
    await syncThrow.setConnected(true)
    await syncThrow.dispose()
    assert.equal(syncThrow.active, false)
  })
})
