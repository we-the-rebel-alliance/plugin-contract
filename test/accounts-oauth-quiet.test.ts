import assert from "node:assert/strict"
import { describe, test } from "node:test"
import {
  createQuietSurface,
  hasConnectedAccount,
  OAUTH_CLIENT_OPTIONS_SCHEMA,
  oauthClientOptions,
  openCodeOAuthConfig,
  registerOAuthClientFromMetadata,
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

describe("registerOAuthClientFromMetadata", () => {
  test("fetches metadata from options.oauth.clientId, registers once without storing client_secret, and reuses stored client_id", async () => {
    const store = new Map<string, unknown>()
    const storage = {
      async get(key: string) {
        return store.get(key)
      },
      async set(key: string, value: unknown) {
        store.set(key, value)
      },
    }
    const calls: { url: string; method: string; body?: Record<string, unknown> }[] = []
    const fakeFetch: typeof globalThis.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? "GET"
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : undefined
      calls.push({ url, method, ...(body === undefined ? {} : { body }) })
      if (url === "https://app.example.test/oauth/client.json") {
        return new Response(
          JSON.stringify({
            client_name: "Example App",
            logo_uri: "https://app.example.test/logo.png",
            client_uri: "https://app.example.test",
            redirect_uris: ["https://other.example.test/ignored"],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      }
      if (url === "https://vendor.example.test/register" && method === "POST") {
        return new Response(
          JSON.stringify({
            client_id: "dcr-issued-123",
            client_secret: "must-never-be-stored",
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        )
      }
      return new Response("not found", { status: 404 })
    }

    const oauth = {
      clientId: "https://app.example.test/oauth/client.json",
      redirectUri: "https://app.example.test/connected",
    }
    const first = await registerOAuthClientFromMetadata({
      oauth,
      registrationEndpoint: "https://vendor.example.test/register",
      storage,
      fetch: fakeFetch,
      now: () => Date.UTC(2026, 11, 27, 23, 30, 0),
    })
    assert.deepEqual(first, { client_id: "dcr-issued-123", redirect_uri: "https://app.example.test/connected" })
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1]?.body, {
      client_name: "Example App",
      logo_uri: "https://app.example.test/logo.png",
      client_uri: "https://app.example.test",
      redirect_uris: ["https://app.example.test/connected"],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    })
    const saved = JSON.stringify([...store.values()])
    assert.equal(saved.includes("must-never-be-stored"), false, "client_secret must never be persisted")

    // Second call reuses the stored client_id with zero network requests.
    const second = await registerOAuthClientFromMetadata({
      oauth,
      registrationEndpoint: "https://vendor.example.test/register",
      storage,
      fetch: fakeFetch,
    })
    assert.deepEqual(second, first)
    assert.equal(calls.length, 2)

    // Changed redirectUri re-registers once.
    const third = await registerOAuthClientFromMetadata({
      oauth: { ...oauth, redirectUri: "https://app.example.test/callback" },
      registrationEndpoint: "https://vendor.example.test/register",
      storage,
      fetch: fakeFetch,
    })
    assert.deepEqual(third, { client_id: "dcr-issued-123", redirect_uri: "https://app.example.test/callback" })
    assert.equal(calls.length, 4)
  })

  test("rejects missing clientId, non-HTTPS registration endpoint, empty metadata, and missing client_id response", async () => {
    const noopStorage = { async get() { return undefined }, async set() {} }
    await assert.rejects(
      () =>
        registerOAuthClientFromMetadata({
          oauth: { redirectUri: "https://app.example.test/connected" },
          registrationEndpoint: "https://vendor.example.test/register",
          storage: noopStorage,
        }),
      /OPTIONS_INVALID.*clientId/,
    )
    await assert.rejects(
      () =>
        registerOAuthClientFromMetadata({
          oauth: { clientId: "https://app.example.test/oauth/client.json", redirectUri: "https://app.example.test/connected" },
          registrationEndpoint: "http://vendor.example.test/register",
          storage: noopStorage,
        }),
      /OPTIONS_INVALID.*https/,
    )
    await assert.rejects(
      () =>
        registerOAuthClientFromMetadata({
          oauth: { clientId: "https://app.example.test/oauth/client.json", redirectUri: "https://app.example.test/connected" },
          registrationEndpoint: "https://vendor.example.test/register",
          storage: noopStorage,
          fetch: async () => new Response(JSON.stringify({}), { status: 200 }),
        }),
      /INPUT_INVALID.*client_name/,
    )
    await assert.rejects(
      () =>
        registerOAuthClientFromMetadata({
          oauth: { clientId: "https://app.example.test/oauth/client.json", redirectUri: "https://app.example.test/connected" },
          registrationEndpoint: "https://vendor.example.test/register",
          storage: noopStorage,
          fetch: async (input) => {
            const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
            if (url.endsWith("client.json")) {
              return new Response(JSON.stringify({ client_name: "Example App" }), { status: 200 })
            }
            return new Response(JSON.stringify({ ok: true }), { status: 200 })
          },
        }),
      /UNAVAILABLE.*client_id/,
    )
  })

  test("disables redirects, ignores whitespace-only cached clientId, and wraps non-JSON responses as UNAVAILABLE", async () => {
    const store = new Map<string, unknown>([
      [
        "oauth.dcr.v1:https://vendor.example.test/register",
        {
          clientId: "   ",
          registrationEndpoint: "https://vendor.example.test/register",
          clientMetadataUrl: "https://app.example.test/oauth/client.json",
          redirectUri: "https://app.example.test/connected",
          registeredAt: "2026-12-27T23:30:00.000Z",
        },
      ],
    ])
    const storage = {
      async get(key: string) { return store.get(key) },
      async set(key: string, value: unknown) { store.set(key, value) },
    }
    const redirects: (RequestRedirect | undefined)[] = []
    const ok = await registerOAuthClientFromMetadata({
      oauth: {
        clientId: "https://app.example.test/oauth/client.json",
        redirectUri: "https://app.example.test/connected",
      },
      registrationEndpoint: "https://vendor.example.test/register",
      storage,
      fetch: async (input, init) => {
        redirects.push(init?.redirect)
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
        if (url.endsWith("client.json")) {
          return new Response(JSON.stringify({ client_name: "Example App" }), { status: 200 })
        }
        return new Response(JSON.stringify({ client_id: "fresh-id" }), { status: 201 })
      },
    })
    assert.deepEqual(ok, { client_id: "fresh-id", redirect_uri: "https://app.example.test/connected" })
    assert.deepEqual(redirects, ["error", "error"])

    await assert.rejects(
      () =>
        registerOAuthClientFromMetadata({
          oauth: {
            clientId: "https://app.example.test/oauth/client.json",
            redirectUri: "https://app.example.test/connected",
          },
          registrationEndpoint: "https://vendor.example.test/register",
          storage: { async get() { return undefined }, async set() {} },
          fetch: async () => new Response("<html>not json</html>", { status: 200 }),
        }),
      /UNAVAILABLE.*not valid JSON.*Next step:/,
    )
  })

  test("trims cached clientId on cache hit and enforces streaming UTF-8 byte cap", async () => {
    const store = new Map<string, unknown>([
      [
        "oauth.dcr.v1:https://vendor.example.test/register",
        {
          clientId: "  cached-id  ",
          registrationEndpoint: "https://vendor.example.test/register",
          clientMetadataUrl: "https://app.example.test/oauth/client.json",
          redirectUri: "https://app.example.test/connected",
          registeredAt: "2026-12-27T23:30:00.000Z",
        },
      ],
    ])
    const hit = await registerOAuthClientFromMetadata({
      oauth: {
        clientId: "https://app.example.test/oauth/client.json",
        redirectUri: "https://app.example.test/connected",
      },
      registrationEndpoint: "https://vendor.example.test/register",
      storage: { async get(k: string) { return store.get(k) }, async set(k: string, v: unknown) { store.set(k, v) } },
      fetch: async () => {
        throw new Error("should not fetch on cache hit")
      },
    })
    assert.deepEqual(hit, { client_id: "cached-id", redirect_uri: "https://app.example.test/connected" })

    // 400,000 3-byte CJK chars = 400k UTF-16 code units (< 1 MiB) but 1,200,000 UTF-8 bytes (> 1 MiB).
    const cjkPayload = JSON.stringify({ client_name: "あ".repeat(400_000) })
    assert.ok(cjkPayload.length < 1_048_576)
    await assert.rejects(
      () =>
        registerOAuthClientFromMetadata({
          oauth: {
            clientId: "https://app.example.test/oauth/client.json",
            redirectUri: "https://app.example.test/connected",
          },
          registrationEndpoint: "https://vendor.example.test/register",
          storage: { async get() { return undefined }, async set() {} },
          fetch: async () => new Response(cjkPayload, { status: 200 }),
        }),
      /UNAVAILABLE.*exceeded 1048576 bytes.*Next step:/,
    )
  })
})
