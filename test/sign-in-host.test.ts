/**
 * The sign-in client on the real OpenCode 2.4.5 routes.
 *
 * `@opencode/server/fetch` serves the same HTTP API as `opencode serve`, in memory and without a listener, and loads the
 * fixture plugin through OpenCode's own plugin loader. The client therefore speaks to the real routes: the real method
 * list, the real attempt status, the real code and paste completion, and the real cancel. The request log proves the
 * client never finishes an automatic attempt with an empty `/complete`.
 */
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { Effect, Logger } from "effect"
import { createSignIn, type SignInClient, type SignInMethod, type SignInResult } from "../src/sign-in.ts"

const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "sign-in-host")
const nodeMajor = Number(process.versions.node.split(".")[0])
const skipHost =
  process.env["SIGN_IN_HOST"] !== "1"
    ? "run by `npm run test:sign-in-host`, after the unit tests, so one real OpenCode host does not compete with them"
    : nodeMajor < 24
      ? "the embedded OpenCode server needs Node 24's explicit resource management"
      : false

function must<T>(result: SignInResult<T>): T {
  if (!result.ok) throw new Error(result.message)
  return result.value
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(client: SignInClient): Promise<readonly SignInMethod[]> {
  // The full suite runs many files at once; a cold OpenCode location can take longer than its first five seconds.
  for (let attempt = 0; attempt < 1_200; attempt++) {
    const ways = await client.methods("demo")
    if (ways.ok) return ways.value
    await pause(25)
  }
  throw new Error("the fixture plugin never listed its integration")
}

async function exercise(client: SignInClient, calls: { method: string; path: string }[]): Promise<void> {
  const ways = await waitFor(client)
  assert.deepEqual(ways.map((way) => way.id), ["device", "code", "paste", "key"])
  assert.equal(ways[0]!.type, "oauth")
  assert.equal(ways.at(-1)!.type, "key")

  const device = must(await client.start({ integration: "demo", method: ways[0]! }))
  assert.equal(device.status, "pending")
  if (device.status !== "pending") return
  assert.equal(device.attempt.deviceCode, "WDJB-MJHT")
  assert.deepEqual(await client.wait(device.attempt), { ok: true, value: "complete" })
  assert.equal(calls.some((call) => call.method === "POST" && call.path.endsWith("/complete")), false)

  const wrongCode = must(await client.start({ integration: "demo", method: ways[1]! }))
  assert.equal(wrongCode.status, "pending")
  if (wrongCode.status !== "pending") return
  const wrong = await client.submit(wrongCode.attempt, "wrong-code")
  assert.equal(wrong.ok, false)
  if (!wrong.ok) assert.equal(wrong.reason, "refused")

  const code = must(await client.start({ integration: "demo", method: ways[1]! }))
  assert.equal(code.status, "pending")
  if (code.status !== "pending") return
  assert.deepEqual(await client.submit(code.attempt, "right-code"), { ok: true, value: "complete" })

  const paste = must(await client.start({ integration: "demo", method: ways[2]! }))
  assert.equal(paste.status, "pending")
  if (paste.status !== "pending") return
  assert.equal(paste.attempt.paste, true)
  assert.deepEqual(await client.submit(paste.attempt, "https://example.com/return?code=pasted"), { ok: true, value: "complete" })

  const cancelled = must(await client.start({ integration: "demo", method: ways[0]! }))
  assert.equal(cancelled.status, "pending")
  if (cancelled.status !== "pending") return
  assert.deepEqual(await client.cancel(cancelled.attempt), { ok: true, value: undefined })
  const after = await client.wait(cancelled.attempt)
  assert.equal(after.ok, false)
  if (!after.ok) assert.equal(after.reason, "expired")
}

describe("the sign-in client on OpenCode 2.4.5", () => {
  test("lists, starts, waits, submits and cancels on the real routes", { timeout: 60_000, skip: skipHost }, async () => {
    const { make } = await import("@opencode/server/fetch")
    const directory = await mkdtemp(join(tmpdir(), "plugin-contract-sign-in-"))
    const calls: { method: string; path: string }[] = []

    try {
      const program = Effect.gen(function* () {
        const handler = yield* make({
          config: { directory, content: JSON.stringify({ plugin: [fixture] }) },
          database: { path: join(directory, "opencode.db") },
        })
        const fetch: typeof globalThis.fetch = async (input, init) => {
          const request = input instanceof Request ? input : new Request(input, init)
          calls.push({ method: request.method, path: new URL(request.url).pathname })
          return handler(request)
        }
        const client = createSignIn({ url: "http://opencode.test", directory, fetch, intervalMs: 10 })
        yield* Effect.promise(() => exercise(client, calls))
      })
      await Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(Logger.layer([Logger.make(() => {})]))))
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
