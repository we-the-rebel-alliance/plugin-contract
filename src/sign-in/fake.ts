/**
 * A fake OpenCode for an app's sign-in tests, with the routes and the quirks the client is written against.
 *
 * It serves `/api/integration` in memory: an integration's methods, an OAuth attempt's start and status, a code or a
 * pasted redirect, a key, and a cancel. An `auto` attempt stays pending until a test settles it, and an empty `complete`
 * on a pending `auto` attempt answers 500, as OpenCode 2.4.1 does. A test can therefore prove that the client never
 * finishes an automatic attempt with an empty `/complete`.
 *
 * The fake answers the same `{ location, data }` envelope as OpenCode's server, so the client reads it as it reads a
 * real one. Pass `fake.fetch` to `createSignIn({ fetch: fake.fetch })`.
 */
import type { SignInField } from "./types.ts"

const plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** One OAuth method a fake integration offers. */
export interface FakeOAuthMethod {
  readonly type: "oauth"
  readonly id: string
  readonly label?: string
  readonly form?: readonly SignInField[]
  /** `auto` starts its own callback; `code` waits for a code. Default: `auto`. */
  readonly mode?: "auto" | "code"
  readonly url?: string
  readonly instructions?: string
  /** The code a `code` method accepts, or the redirect a `paste` attempt accepts. Default: any non-empty code. */
  readonly code?: string
  /** An `auto` attempt that also accepts the redirect URL from a browser as its code. */
  readonly paste?: boolean
  /** The attempt's lifetime. Default: 10 minutes. */
  readonly expiresInMs?: number
}

/** One key method a fake integration offers. */
export interface FakeKeyMethod {
  readonly type: "key"
  readonly label?: string
  readonly form?: readonly SignInField[]
  /** The key the method accepts. Default: any non-empty key. */
  readonly key?: string
}

/** A method the client lists but does not offer, so a test can prove it is dropped. */
export interface FakeOtherMethod {
  readonly type: "env" | "command" | "external"
  readonly id?: string
  readonly label?: string
  readonly names?: readonly string[]
  readonly command?: readonly string[]
  readonly form?: readonly SignInField[]
}

export type FakeMethod = FakeOAuthMethod | FakeKeyMethod | FakeOtherMethod

/** One integration the fake lists. */
export interface FakeIntegration {
  readonly id: string
  readonly name?: string
  readonly methods: readonly FakeMethod[]
}

/** One request the fake answered. */
export interface FakeCall {
  readonly method: string
  readonly path: string
  readonly body?: unknown
}

/** One attempt the fake holds. */
export interface FakeAttempt {
  readonly integration: string
  readonly attemptID: string
  readonly methodID: string
  readonly mode: "auto" | "code"
  readonly paste: boolean
  readonly status: "pending" | "complete" | "failed" | "expired"
  readonly url: string
  readonly instructions: string
  readonly createdAt: number
  readonly expiresAt: number
  readonly message?: string
}

/** How a test settles an attempt. */
export type FakeSettlement =
  | { readonly integration: string; readonly attemptID: string; readonly status: "complete" | "expired" }
  | { readonly integration: string; readonly attemptID: string; readonly status: "failed"; readonly message: string }

/** The fake's handle. */
export interface FakeOpenCode {
  /** The address to pass to `createSignIn`; it is never reached because `fetch` answers. */
  readonly url: string
  /** The fetch to pass to `createSignIn`. */
  readonly fetch: typeof fetch
  /** Every request the fake answered, in order. */
  readonly calls: readonly FakeCall[]
  /** Add or replace one integration. */
  add(integration: FakeIntegration): void
  /** Remove one integration. Its attempts stay until they expire or are cancelled. */
  remove(integration: string): void
  /** Settle one pending attempt. False when the fake does not hold it as pending. */
  settle(settlement: FakeSettlement): boolean
  /** The attempts the fake holds now. */
  attempts(): readonly FakeAttempt[]
}

/** What a fake starts with. */
export interface FakeOpenCodeOptions {
  readonly integrations?: readonly FakeIntegration[]
}

interface HeldAttempt {
  integration: string
  attemptID: string
  methodID: string
  mode: "auto" | "code"
  paste: boolean
  status: "pending" | "complete" | "failed" | "expired"
  url: string
  instructions: string
  createdAt: number
  expiresAt: number
  message?: string
  /** The methods' expected code, when a test set one. */
  code?: string
}

const ATTEMPT_MS = 10 * 60 * 1000

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function envelope(data: unknown): Response {
  return json({ location: { directory: "/" }, data })
}

function methodOf(integration: FakeIntegration, id: string): FakeOAuthMethod | undefined {
  return integration.methods.find((method): method is FakeOAuthMethod => method.type === "oauth" && method.id === id)
}

/** Build a fake OpenCode. */
export function fakeOpenCode(options: FakeOpenCodeOptions = {}): FakeOpenCode {
  const integrations = new Map<string, FakeIntegration>(
    (options.integrations ?? []).map((integration) => [integration.id, integration]),
  )
  const held = new Map<string, HeldAttempt>()
  const calls: FakeCall[] = []
  let nextAttempt = 0

  const start = (integration: FakeIntegration, body: Record<string, unknown>): Response => {
    const methodID = body["methodID"]
    if (typeof methodID !== "string") return json({ message: "A method is required." }, 400)
    const method = methodOf(integration, methodID)
    if (method === undefined) return json({ message: "There is no such method." }, 404)
    const now = Date.now()
    const created = now
    const expires = now + (method.expiresInMs ?? ATTEMPT_MS)
    const attemptID = `con_${++nextAttempt}`
    held.set(attemptID, {
      integration: integration.id,
      attemptID,
      methodID,
      mode: method.mode ?? "auto",
      paste: method.paste === true,
      status: "pending",
      url: method.url ?? "https://example.com/sign-in",
      instructions: method.instructions ?? "Sign in in the browser.",
      createdAt: created,
      expiresAt: expires,
      ...(method.code === undefined ? {} : { code: method.code }),
    })
    return envelope({
      attemptID,
      url: method.url ?? "https://example.com/sign-in",
      instructions: method.instructions ?? "Sign in in the browser.",
      mode: method.mode ?? "auto",
      ...(method.paste === true ? { paste: true } : {}),
      time: { created, expires },
    })
  }

  const status = (attempt: HeldAttempt): Response => {
    if (attempt.status === "pending" && Date.now() >= attempt.expiresAt) attempt.status = "expired"
    const time = { created: attempt.createdAt, expires: attempt.expiresAt }
    if (attempt.status === "failed") {
      return envelope({ status: attempt.status, message: attempt.message ?? "The sign-in failed.", time })
    }
    return envelope({ status: attempt.status, time })
  }

  const settleWith = (attempt: HeldAttempt, status: HeldAttempt["status"], message?: string): void => {
    attempt.status = status
    if (message !== undefined) attempt.message = message
  }

  const complete = (attempt: HeldAttempt, body: Record<string, unknown>): Response => {
    if (attempt.status !== "pending") return new Response(null, { status: 204 })
    const code = body["code"]
    if (attempt.mode === "code") {
      if (typeof code !== "string" || code === "") {
        return json({ message: "A code is required." }, 400)
      }
      if (attempt.code !== undefined && code !== attempt.code) {
        return json({ message: "The code is not right." }, 400)
      }
      settleWith(attempt, "complete")
      return new Response(null, { status: 204 })
    }
    // An automatic attempt has already started its callback. Completing it again is the defect the client avoids.
    if (!attempt.paste) return json({ message: "OAuth attempt already completing" }, 500)
    if (typeof code !== "string" || code === "") return json({ message: "A code is required." }, 400)
    if (attempt.code !== undefined && code !== attempt.code) {
      return json({ message: "The pasted address is not right." }, 400)
    }
    // The real `submit` accepts the address and settles through the plugin's callback later.
    return new Response(null, { status: 204 })
  }

  const fetchImpl: typeof fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init)
    const url = new URL(request.url)
    const path = url.pathname
    const method = request.method
    const text = await request.text()
    let body: unknown = undefined
    if (text !== "") {
      try {
        body = JSON.parse(text) as unknown
      } catch {
        body = text
      }
    }
    calls.push({ method, path, ...(body === undefined ? {} : { body }) })

    const list = /^\/api\/integration$/u.exec(path)
    if (list !== null) {
      if (method !== "GET") return json({ message: "Method not allowed." }, 405)
      return envelope(
        [...integrations.values()].map((integration) => ({
          id: integration.id,
          name: integration.name ?? integration.id,
          methods: integration.methods.map((entry) => {
            const { type } = entry
            if (type === "oauth") {
              return {
                id: entry.id,
                type,
                label: entry.label ?? entry.id,
                ...(entry.form === undefined ? {} : { form: entry.form }),
              }
            }
            if (type === "key") return { type, ...(entry.label === undefined ? {} : { label: entry.label }), ...(entry.form === undefined ? {} : { form: entry.form }) }
            if (type === "env") return { type, names: entry.names ?? [] }
            return { id: entry.id ?? type, type, label: entry.label ?? type, ...(entry.form === undefined ? {} : { form: entry.form }) }
          }),
          connections: [],
        })),
      )
    }

    const one = /^\/api\/integration\/([^/]+)$/u.exec(path)
    if (one !== null) {
      if (method !== "GET") return json({ message: "Method not allowed." }, 405)
      const integration = integrations.get(decodeURIComponent(one[1]!))
      if (integration === undefined) return json({ message: "There is no such integration." }, 404)
      return envelope({ id: integration.id, name: integration.name ?? integration.id, methods: integration.methods, connections: [] })
    }

    const key = /^\/api\/integration\/([^/]+)\/connect\/key$/u.exec(path)
    if (key !== null) {
      if (method !== "POST") return json({ message: "Method not allowed." }, 405)
      const integration = integrations.get(decodeURIComponent(key[1]!))
      if (integration === undefined) return json({ message: "There is no such integration." }, 404)
      const keyMethod = integration.methods.find((entry): entry is FakeKeyMethod => entry.type === "key")
      if (keyMethod === undefined) return json({ message: "There is no key method." }, 404)
      const value = plain(body) ? body["key"] : undefined
      if (typeof value !== "string" || value.trim() === "") return json({ message: "A key is required." }, 400)
      if (keyMethod.key !== undefined && value !== keyMethod.key) return json({ message: "The key is not right." }, 400)
      return new Response(null, { status: 204 })
    }

    const oauth = /^\/api\/integration\/([^/]+)\/connect\/oauth$/u.exec(path)
    if (oauth !== null) {
      if (method !== "POST") return json({ message: "Method not allowed." }, 405)
      const integration = integrations.get(decodeURIComponent(oauth[1]!))
      if (integration === undefined) return json({ message: "There is no such integration." }, 404)
      return start(integration, plain(body) ? body : {})
    }

    const completePath = /^\/api\/integration\/([^/]+)\/connect\/oauth\/([^/]+)\/complete$/u.exec(path)
    if (completePath !== null) {
      if (method !== "POST") return json({ message: "Method not allowed." }, 405)
      const attempt = held.get(decodeURIComponent(completePath[2]!))
      if (attempt === undefined || attempt.integration !== decodeURIComponent(completePath[1]!)) {
        return json({ message: "There is no such attempt." }, 404)
      }
      return complete(attempt, plain(body) ? body : {})
    }

    const attemptPath = /^\/api\/integration\/([^/]+)\/connect\/oauth\/([^/]+)$/u.exec(path)
    if (attemptPath !== null) {
      const integration = decodeURIComponent(attemptPath[1]!)
      const attempt = held.get(decodeURIComponent(attemptPath[2]!))
      if (attempt === undefined || attempt.integration !== integration) {
        return json({ message: "There is no such attempt." }, 404)
      }
      if (method === "GET") return status(attempt)
      if (method === "DELETE") {
        held.delete(attempt.attemptID)
        return new Response(null, { status: 204 })
      }
      return json({ message: "Method not allowed." }, 405)
    }

    return json({ message: "There is no such route." }, 404)
  }

  return {
    url: "http://opencode.test",
    fetch: fetchImpl,
    calls,
    add(integration) {
      integrations.set(integration.id, integration)
    },
    remove(integration) {
      integrations.delete(integration)
    },
    settle(settlement) {
      const attempt = held.get(settlement.attemptID)
      if (attempt === undefined || attempt.integration !== settlement.integration || attempt.status !== "pending") return false
      if (settlement.status === "failed") settleWith(attempt, "failed", settlement.message)
      else settleWith(attempt, settlement.status)
      return true
    },
    attempts() {
      return [...held.values()].map((attempt) => ({ ...attempt }))
    },
  }
}
