import assert from "node:assert/strict"
import { afterEach, describe, test } from "node:test"
import {
  CONNECTOR_TOKEN_AUTH_ENV,
  CONNECTOR_TOKEN_URL_ENV,
  connectorToken,
  createServiceReadAccessor,
  DEFAULT_CONNECTOR_TOKEN_SYMBOL,
  DEFAULT_RESOURCE_TOKEN_SYMBOL,
  DEFAULT_SERVICE_READ_SYMBOL,
  hasServiceRead,
  SERVICE_READ_AUTH_ENV,
  SERVICE_READ_URL_ENV,
  serviceRead,
} from "../src/credentials.ts"

const g = globalThis as Record<PropertyKey, unknown>

afterEach(() => {
  delete g[Symbol.for(DEFAULT_SERVICE_READ_SYMBOL)]
  delete g[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)]
  delete g[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)]
})

describe("v0.8.2 connectorToken fixes", () => {
  test("HTTP endpoint forwards account in the JSON POST body", async () => {
    let sentBody: Record<string, unknown> | undefined
    const result = await connectorToken("example", {
      account: "work",
      endpoint: "http://127.0.0.1:9999/v1/auth/connector-tokens",
      env: {},
      fetch: (async (_url, init) => {
        sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ accessToken: "tok_test", expiresIn: 300 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      }) as typeof fetch,
    })
    assert.equal(result.ok, true)
    assert.equal(sentBody?.["kind"], "example")
    assert.equal(sentBody?.["account"], "work")
  })

  test("HTTP endpoint preserves body.error alongside body.message", async () => {
    const cases = [
      { status: 403, expectedCode: "PERMISSION_DENIED", error: "principal_disabled", message: "Access blocked" },
      { status: 400, expectedCode: "INPUT_INVALID", error: "unattended_ship_floor", message: "Background policy refused" },
      { status: 503, expectedCode: "UNAVAILABLE", error: "broker_down", message: "Try shortly" },
    ]
    for (const c of cases) {
      const result = await connectorToken("example", {
        account: "work",
        endpoint: "http://127.0.0.1:9999/v1/auth/connector-tokens",
        env: {},
        fetch: (async () =>
          new Response(JSON.stringify({ error: c.error, message: c.message }), {
            status: c.status,
            headers: { "content-type": "application/json" },
          })) as typeof fetch,
      })
      assert.equal(result.ok, false)
      if (result.ok) continue
      assert.equal(result.code, c.expectedCode)
      assert.match(result.what, new RegExp(c.error))
      assert.match(result.what, new RegExp(c.message))
    }
  })

  test("preserves what on NOT_CONFIGURED refusals from bridge and HTTP 401", async () => {
    g[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)] = async () => ({
      ok: false,
      code: "NOT_CONFIGURED",
      what: "Your administrator has not set up Example yet.",
    })
    const fromBridge = await connectorToken("example", { env: {} })
    assert.equal(fromBridge.ok, false)
    if (!fromBridge.ok) {
      assert.equal(fromBridge.code, "NEEDS_SIGN_IN")
      assert.equal(fromBridge.what, "Your administrator has not set up Example yet")
    }

    const fromHttp = await connectorToken("example", {
      endpoint: "http://127.0.0.1:9999/v1/auth/connector-tokens",
      env: {},
      fetch: (async () =>
        new Response(JSON.stringify({ ok: false, code: "NOT_CONFIGURED", what: "Connector is not set up." }), {
          status: 401,
          headers: { "content-type": "application/json" },
        })) as typeof fetch,
    })
    assert.equal(fromHttp.ok, false)
    if (!fromHttp.ok) {
      assert.equal(fromHttp.code, "NEEDS_SIGN_IN")
      assert.equal(fromHttp.what, "Connector is not set up")
    }
  })
})

describe("v0.8.2 serviceRead", () => {
  test("hasServiceRead ignores a resourceToken-only callable function", () => {
    assert.equal(hasServiceRead({ env: {} }), false)
    g[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = async () => ({ accessToken: "tok" })
    assert.equal(hasServiceRead({ env: {} }), false)
    g[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = { serviceRead: async () => ({ ok: true, status: 200, body: {} }) }
    assert.equal(hasServiceRead({ env: {} }), true)
    assert.equal(hasServiceRead({ env: { [SERVICE_READ_URL_ENV]: "http://127.0.0.1:9999/v1/auth/service-read" } }), true)
  })

  test("HTTP endpoint sends strict payload without orgId and parses success metadata", async () => {
    let seenHeaders: Headers | undefined
    let seenBody: Record<string, unknown> | undefined
    const accessor = createServiceReadAccessor({
      env: {
        [SERVICE_READ_URL_ENV]: "http://127.0.0.1:9999/v1/auth/service-read",
        [SERVICE_READ_AUTH_ENV]: "eng_test_auth",
      },
      fetch: (async (_url, init) => {
        seenHeaders = new Headers(init?.headers)
        seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>
        return new Response(
          JSON.stringify({
            ok: true,
            status: 200,
            body: { ok: true, items: [1] },
            contentType: "application/json",
            credentialID: "cred_1",
            credentialRevision: "rev_2",
            omittedCount: 1,
            scopes: "read:items",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      }) as typeof fetch,
    })

    const res = await accessor.read("chat", "messages.list", {
      account: "work",
      sessionID: "ses_1",
      timeoutMs: 99_000,
      params: { channel: "C123" },
    })
    assert.equal(res.ok, true)
    if (res.ok) {
      assert.equal(res.status, 200)
      assert.equal(res.credentialID, "cred_1")
      assert.equal(res.credentialRevision, "rev_2")
      assert.equal(res.omittedCount, 1)
      assert.equal(res.scopes, "read:items")
    }
    assert.equal(seenHeaders?.get("authorization"), "Bearer eng_test_auth")
    assert.deepEqual(Object.keys(seenBody ?? {}).sort(), ["account", "method", "params", "service", "sessionID", "timeoutMs"])
    assert.equal(seenBody?.["timeoutMs"], 15_000)
    assert.equal("orgId" in (seenBody ?? {}), false)
  })

  test("HTTP 429 maps to RATE_LIMITED with clamped retryAfterSeconds", async () => {
    const res = await serviceRead("chat", "messages.list", {
      endpoint: "http://127.0.0.1:9999/v1/auth/service-read",
      env: {},
      fetch: (async () =>
        new Response(JSON.stringify({ ok: false, code: "RATE_LIMITED", status: 429, what: "upstream rate limit reached" }), {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "999999" },
        })) as typeof fetch,
    })
    assert.equal(res.ok, false)
    if (!res.ok) {
      assert.equal(res.code, "RATE_LIMITED")
      assert.equal(res.status, 429)
      assert.equal(res.retryAfterSeconds, 300)
    }
  })

  test("validates params and does not echo thrown bridge errors", async () => {
    const bad = await serviceRead("chat", "messages.list", {
      params: JSON.parse('{"__proto__":"x"}') as Record<string, string>,
      env: {},
    })
    assert.equal(bad.ok, false)
    if (!bad.ok) assert.equal(bad.code, "INPUT_INVALID")

    const badDate = await serviceRead("chat", "messages.list", {
      params: new Date() as unknown as Record<string, string>,
      env: {},
    })
    assert.equal(badDate.ok, false)
    if (!badDate.ok) assert.equal(badDate.code, "INPUT_INVALID")

    const badMethod = await serviceRead("chat", "../admin", { env: {} })
    assert.equal(badMethod.ok, false)
    if (!badMethod.ok) assert.equal(badMethod.code, "INPUT_INVALID")

    g[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)] = async () => {
      throw Object.assign(new Error("internal_error_should_not_echo"), { code: "NOT_CONFIGURED" })
    }
    const thrownConn = await connectorToken("gws", { env: {} })
    assert.equal(thrownConn.ok, false)
    if (!thrownConn.ok) assert.doesNotMatch(thrownConn.what, /internal_error_should_not_echo/)

    g[Symbol.for(DEFAULT_SERVICE_READ_SYMBOL)] = async () => {
      throw new Error("secret_value_should_not_appear")
    }
    const thrown = await serviceRead("chat", "messages.list", { env: {} })
    assert.equal(thrown.ok, false)
    if (!thrown.ok) {
      assert.equal(thrown.code, "UNAVAILABLE")
      assert.doesNotMatch(thrown.what, /secret_value_should_not_appear/)
    }
  })

  test("cross-origin explicit endpoint overrides do not forward env broker auth tokens", async () => {
    const seen: Record<string, string | null> = {}
    const env = {
      [SERVICE_READ_URL_ENV]: "http://127.0.0.1:9999/v1/auth/service-read",
      [SERVICE_READ_AUTH_ENV]: "eng_sr_secret",
      [CONNECTOR_TOKEN_URL_ENV]: "http://127.0.0.1:9999/v1/auth/connector-tokens",
      [CONNECTOR_TOKEN_AUTH_ENV]: "eng_conn_secret",
    }
    const fetchMock = (async (url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      seen[String(url)] = headers.get("authorization")
      return new Response(JSON.stringify({ ok: true, status: 200, body: {}, access_token: "ya29.ok", expires_in: 60 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    }) as typeof fetch

    await serviceRead("chat", "messages.list", {
      env,
      endpoint: "https://other.example/v1/auth/service-read",
      fetch: fetchMock,
    })
    assert.equal(seen["https://other.example/v1/auth/service-read"], null)

    await serviceRead("chat", "messages.list", {
      env,
      endpoint: "http://127.0.0.1:9999/alt/service-read",
      fetch: fetchMock,
    })
    assert.equal(seen["http://127.0.0.1:9999/alt/service-read"], "Bearer eng_sr_secret")

    await connectorToken("gws", {
      env,
      endpoint: "https://other.example/v1/auth/connector-tokens",
      fetch: fetchMock,
    })
    assert.equal(seen["https://other.example/v1/auth/connector-tokens"], null)

    await connectorToken("gws", {
      env,
      endpoint: "http://127.0.0.1:9999/alt/connector-tokens",
      fetch: fetchMock,
    })
    assert.equal(seen["http://127.0.0.1:9999/alt/connector-tokens"], "Bearer eng_conn_secret")
  })
})
