import assert from "node:assert/strict"
import { describe, test } from "node:test"
import {
  createSignIn,
  deviceCode,
  fakeOpenCode,
  orderMethods,
  SIGN_IN_REASONS,
  type FakeIntegration,
  type SignInClient,
  type SignInMethod,
  type SignInResult,
} from "../src/sign-in.ts"

const method = (input: Partial<SignInMethod> & Pick<SignInMethod, "id" | "type">): SignInMethod => ({
  label: input.id,
  form: [],
  ...input,
})

function must<T>(result: SignInResult<T>): T {
  if (!result.ok) throw new Error(result.message)
  return result.value
}

function failureOf<T>(result: SignInResult<T>): { readonly reason: string; readonly message: string } {
  if (result.ok) throw new Error("expected a refusal")
  return result
}

const integration = (change: (value: { methods: FakeIntegration["methods"] }) => void = () => {}): FakeIntegration => {
  const value: { id: string; name: string; methods: FakeIntegration["methods"] } = {
    id: "demo",
    name: "Demo",
    methods: [
      { type: "env", names: ["DEMO_TOKEN"] },
      { type: "command", id: "command", label: "Run a command", command: ["demo"] },
      { type: "key", label: "API key", key: "secret-key" },
      { type: "oauth", id: "device", label: "Sign in with a code", mode: "auto", url: "https://example.com/device", instructions: "Enter code WDJB-MJHT on the page" },
      { type: "oauth", id: "code", label: "Paste a code", mode: "code", url: "https://example.com/code", instructions: "Paste the code", code: "right-code" },
      { type: "external", id: "external", label: "External" },
    ],
  }
  change(value)
  return value
}

function clientFor(fake: ReturnType<typeof fakeOpenCode>, now = 1_000): SignInClient {
  return createSignIn({ url: fake.url, fetch: fake.fetch, now: () => now, sleep: async () => {} })
}

describe("methods and device codes", () => {
  test("the order keeps OpenCode's, puts the key last, and leaves out methods nobody completes", async () => {
    const fake = fakeOpenCode({ integrations: [integration()] })
    const ways = must(await clientFor(fake).methods("demo"))
    assert.deepEqual(ways.map((way) => `${way.type}:${way.id}`), ["oauth:device", "oauth:code", "key:key"])
    assert.equal(ways[0]!.label, "Sign in with a code")
    assert.equal(ways[2]!.label, "API key")
  })

  test("orderMethods is stable and a key never comes first", () => {
    const oauth = method({ id: "one", type: "oauth" })
    const key = method({ id: "key", type: "key" })
    assert.deepEqual(orderMethods([key, oauth]).map((entry) => entry.id), ["one", "key"])
    assert.deepEqual(orderMethods([oauth, method({ id: "two", type: "oauth" })]).map((entry) => entry.id), ["one", "two"])
  })

  test("a device code is two groups of four or more capitals or digits around one dash", () => {
    assert.equal(deviceCode("Enter code WDJB-MJHT on GitHub"), "WDJB-MJHT")
    assert.equal(deviceCode("Enter code 12AB-3456 on the page"), "12AB-3456")
    assert.equal(deviceCode("Enter code WDJB-MJH on the page"), undefined)
    assert.equal(deviceCode("enter code wdjb-mjht"), undefined)
    assert.equal(deviceCode("Enter code WDJBMJHT"), undefined)
    assert.equal(deviceCode("Enter the code on the page"), undefined)
  })

  test("a start reads the device code from the instructions or the page's user_code", async () => {
    const fake = fakeOpenCode({ integrations: [integration()] })
    const client = clientFor(fake)
    const ways = must(await client.methods("demo"))
    const device = must(await client.start({ integration: "demo", method: ways[0]! }))
    assert.equal(device.status, "pending")
    if (device.status !== "pending") return
    assert.equal(device.attempt.deviceCode, "WDJB-MJHT")
    assert.equal(device.attempt.mode, "auto")
    assert.equal(device.attempt.expiresAt > device.attempt.createdAt, true)

    const withUrlCode = fakeOpenCode({
      integrations: [integration((value) => {
        value.methods = [{ type: "oauth", id: "device", label: "Device", url: "https://example.com/device?user_code=ABCD-1234", instructions: "Open the page" }]
      })],
    })
    const fromUrl = must(await clientFor(withUrlCode).start({ integration: "demo", method: ways[0]! }))
    assert.equal(fromUrl.status, "pending")
    if (fromUrl.status === "pending") assert.equal(fromUrl.attempt.deviceCode, "ABCD-1234")
  })

  test("an integration OpenCode does not list needs a sign-in, and an integration with no way in says so", async () => {
    const fake = fakeOpenCode({ integrations: [integration()] })
    const client = clientFor(fake)
    const missing = failureOf(await client.methods("other"))
    assert.equal(missing.reason, "NEEDS_SIGN_IN")
    assert.match(missing.message, /^NEEDS_SIGN_IN: /)

    fake.add({ id: "empty", methods: [{ type: "env", names: ["TOKEN"] }] })
    const empty = failureOf(await client.methods("empty"))
    assert.equal(empty.reason, "NEEDS_SIGN_IN")
  })
})

describe("automatic attempts", () => {
  test("wait settles by status and never sends an empty complete", async () => {
    const fake = fakeOpenCode({ integrations: [integration()] })
    const client = clientFor(fake)
    const ways = must(await client.methods("demo"))
    const started = must(await client.start({ integration: "demo", method: ways[0]! }))
    assert.equal(started.status, "pending")
    if (started.status !== "pending") return
    const attempt = started.attempt
    assert.equal(fake.settle({ integration: "demo", attemptID: attempt.attemptID, status: "complete" }), true)
    assert.deepEqual(await client.wait(attempt), { ok: true, value: "complete" })
    assert.equal(fake.calls.some((call) => call.method === "POST" && call.path.endsWith("/complete")), false)
  })

  test("a failed attempt is a refusal with its message, and an expired attempt is expired", async () => {
    const fake = fakeOpenCode({ integrations: [integration()] })
    const client = clientFor(fake)
    const ways = must(await client.methods("demo"))
    const first = must(await client.start({ integration: "demo", method: ways[0]! }))
    assert.equal(first.status, "pending")
    if (first.status !== "pending") return
    fake.settle({ integration: "demo", attemptID: first.attempt.attemptID, status: "failed", message: "The provider said no" })
    const refused = failureOf(await client.wait(first.attempt))
    assert.equal(refused.reason, "refused")
    assert.match(refused.message, /The provider said no/)

    const second = must(await client.start({ integration: "demo", method: ways[0]! }))
    assert.equal(second.status, "pending")
    if (second.status !== "pending") return
    fake.settle({ integration: "demo", attemptID: second.attempt.attemptID, status: "expired" })
    assert.equal(failureOf(await client.wait(second.attempt)).reason, "expired")
  })

  test("an attempt OpenCode has forgotten is expired, and cancelling it is still fine", async () => {
    const fake = fakeOpenCode({ integrations: [integration()] })
    const client = clientFor(fake)
    const ways = must(await client.methods("demo"))
    const started = must(await client.start({ integration: "demo", method: ways[0]! }))
    assert.equal(started.status, "pending")
    if (started.status !== "pending") return
    assert.deepEqual(await client.cancel(started.attempt), { ok: true, value: undefined })
    assert.equal(failureOf(await client.wait(started.attempt)).reason, "expired")
    assert.deepEqual(await client.cancel(started.attempt), { ok: true, value: undefined })
  })

  test("aborting a wait cancels the attempt and answers cancelled", async () => {
    const fake = fakeOpenCode({ integrations: [integration()] })
    const client = clientFor(fake)
    const ways = must(await client.methods("demo"))
    const started = must(await client.start({ integration: "demo", method: ways[0]! }))
    assert.equal(started.status, "pending")
    if (started.status !== "pending") return
    const aborted = new AbortController()
    aborted.abort()
    const result = failureOf(await client.wait(started.attempt, { signal: aborted.signal }))
    assert.equal(result.reason, "cancelled")
    assert.equal(fake.calls.some((call) => call.method === "DELETE"), true)
  })

  test("an abort while the status is being read cancels the attempt too", async () => {
    const fake = fakeOpenCode({ integrations: [integration()] })
    const ways = must(await clientFor(fake).methods("demo"))
    const started = must(await clientFor(fake).start({ integration: "demo", method: ways[0]! }))
    assert.equal(started.status, "pending")
    if (started.status !== "pending") return
    const aborted = new AbortController()
    let deletes = 0
    const client = createSignIn({
      url: "http://fake",
      sleep: async () => {},
      fetch: async (input, init) => {
        const path = new URL(typeof input === "string" ? input : input instanceof Request ? input.url : input.toString()).pathname
        if (path.endsWith("/complete")) return new Response(null, { status: 204 })
        if (init?.method === "DELETE") {
          deletes++
          return new Response(null, { status: 204 })
        }
        aborted.abort()
        throw new DOMException("aborted", "AbortError")
      },
    })
    const result = failureOf(await client.wait(started.attempt, { signal: aborted.signal }))
    assert.equal(result.reason, "cancelled")
    assert.equal(deletes, 1)
  })

  test("submitting a code or a pasted address to an automatic attempt without paste is refused and calls nothing", async () => {
    const fake = fakeOpenCode({ integrations: [integration()] })
    const client = clientFor(fake)
    const ways = must(await client.methods("demo"))
    const started = must(await client.start({ integration: "demo", method: ways[0]! }))
    assert.equal(started.status, "pending")
    if (started.status !== "pending") return
    const before = fake.calls.length
    const refused = failureOf(await client.submit(started.attempt, "WDJB-MJHT"))
    assert.equal(refused.reason, "refused")
    assert.equal(fake.calls.length, before)
  })

  test("a paste attempt accepts the redirect, then settles by status", async () => {
    const fake = fakeOpenCode({ integrations: [integration((value) => {
      value.methods = [{ type: "oauth", id: "paste", label: "Paste the address", mode: "auto", paste: true, url: "https://example.com/return", instructions: "Paste the address", code: "https://example.com/return?code=ok" }]
    })] })
    const client = clientFor(fake)
    const ways = must(await client.methods("demo"))
    const started = must(await client.start({ integration: "demo", method: ways[0]! }))
    assert.equal(started.status, "pending")
    if (started.status !== "pending") return
    fake.settle({ integration: "demo", attemptID: started.attempt.attemptID, status: "complete" })
    assert.deepEqual(await client.submit(started.attempt, "https://example.com/return?code=ok"), { ok: true, value: "complete" })
  })
})

describe("code, key and bad answers", () => {
  test("a code attempt refuses a wrong code and completes the right one", async () => {
    const fake = fakeOpenCode({ integrations: [integration()] })
    const client = clientFor(fake)
    const ways = must(await client.methods("demo"))
    const started = must(await client.start({ integration: "demo", method: ways[1]! }))
    assert.equal(started.status, "pending")
    if (started.status !== "pending") return
    const wrong = failureOf(await client.submit(started.attempt, "wrong"))
    assert.equal(wrong.reason, "refused")
    assert.match(wrong.message, /The code is not right/)
    assert.deepEqual(await client.submit(started.attempt, "right-code"), { ok: true, value: "complete" })
  })

  test("a key is stored at once, and an empty or wrong key is refused", async () => {
    const fake = fakeOpenCode({ integrations: [integration()] })
    const client = clientFor(fake)
    const ways = must(await client.methods("demo"))
    const key = ways.find((way) => way.type === "key")!
    assert.deepEqual(await client.start({ integration: "demo", method: key, key: "secret-key" }), { ok: true, value: { status: "complete" } })
    assert.equal(failureOf(await client.start({ integration: "demo", method: key })).reason, "refused")
    assert.equal(failureOf(await client.start({ integration: "demo", method: key, key: "wrong" })).reason, "refused")
  })

  test("a malformed start or status is refused rather than thrown", async () => {
    const fake = fakeOpenCode()
    const answer = async (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })
    const client = createSignIn({
      url: "http://fake",
      fetch: async (input) => {
        const path = new URL(typeof input === "string" ? input : input instanceof Request ? input.url : input.toString()).pathname
        if (path === "/api/integration") return answer({ location: {}, data: [{ id: "demo", methods: [{ type: "oauth", id: "device", label: "Device" }] }] })
        return answer({ location: {}, data: { attemptID: 7 } })
      },
      sleep: async () => {},
    })
    const ways = must(await client.methods("demo"))
    const malformed = failureOf(await client.start({ integration: "demo", method: ways[0]! }))
    assert.equal(malformed.reason, "refused")
    assert.match(malformed.message, /does not understand/)

    const noEnvelope = createSignIn({ url: "http://fake", fetch: async () => answer({ nope: true }) })
    const missing = failureOf(await noEnvelope.methods("demo"))
    assert.equal(missing.reason, "refused")
    assert.match(missing.message, /data envelope/)
  })

  test("an unreachable OpenCode is refused, and every reason is from the one published set", async () => {
    const client = createSignIn({ url: "http://127.0.0.1:1", fetch: async () => Promise.reject(new Error("connection refused")) })
    const result = failureOf(await client.methods("demo"))
    assert.equal(result.reason, "refused")
    assert.match(result.message, /could not be reached/)
    assert.deepEqual([...SIGN_IN_REASONS], ["NEEDS_SIGN_IN", "expired", "refused", "cancelled"])
  })

  test("the fake itself answers 500 to an empty complete on a pending automatic attempt", async () => {
    const fake = fakeOpenCode({ integrations: [integration()] })
    const ways = must(await clientFor(fake).methods("demo"))
    const started = must(await clientFor(fake).start({ integration: "demo", method: ways[0]! }))
    assert.equal(started.status, "pending")
    if (started.status !== "pending") return
    const response = await fake.fetch(`http://fake/api/integration/demo/connect/oauth/${started.attempt.attemptID}/complete`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    })
    assert.equal(response.status, 500)
  })
})
