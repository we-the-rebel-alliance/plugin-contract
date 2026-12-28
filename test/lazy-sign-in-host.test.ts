/**
 * End-to-end lazy plugin lifecycle on real OpenCode 2.6.7 (`@opencode/server/fetch`):
 *   asleep -> sign-in against a local stand-in service -> awake without restart -> first tool/RPC answers
 *   -> restart (stays awake) -> sign-out -> restart (stays asleep).
 *
 * Covers both `via: "mcp"` (with explicit `mcpOAuth: "redirect"`) and `via: "integration"` (with real
 * `{ integrationID, method, authorize }` forwarding), using the zero-import stub emitted by `buildLazyStubSource`.
 *
 * Run with `SIGN_IN_HOST=1 node --import ./test/support/setup.mjs --test test/lazy-sign-in-host.test.ts`
 * (or `npm run test:sign-in-host`).
 */
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { Effect, Logger } from "effect"
import { buildLazyStubSource } from "../src/lazy.ts"
import { createSignIn } from "../src/sign-in.ts"

const nodeMajor = Number(process.versions.node.split(".")[0])
const skipHost =
  process.env["SIGN_IN_HOST"] !== "1"
    ? "run with SIGN_IN_HOST=1 so one real OpenCode host does not compete with parallel unit tests"
    : nodeMajor < 24
      ? "the embedded OpenCode server needs Node 24's explicit resource management"
      : false

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString("utf8")
}

async function withMockServer(
  handler: (req: IncomingMessage, res: ServerResponse, baseUrl: string) => Promise<void> | void,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  let baseUrl = ""
  const server = createServer((req, res) => {
    Promise.resolve(handler(req, res, baseUrl)).catch((err) => {
      res.writeHead(500, { "content-type": "application/json" })
      res.end(JSON.stringify({ error: String(err) }))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const addr = server.address()
  if (!addr || typeof addr === "string") throw new Error("mock server failed to bind")
  baseUrl = `http://127.0.0.1:${addr.port}`
  try {
    await run(baseUrl)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

async function withOpenCode(
  opts: { directory: string; dbPath: string; pluginDir: string; pluginOptions?: Record<string, unknown> },
  run: (api: {
    client: import("@opencode/client/promise").OpenCodeClient
    fetch: typeof globalThis.fetch
  }) => Promise<void>,
): Promise<void> {
  const { make } = await import("@opencode/server/fetch")
  const { OpenCode } = await import("@opencode/client/promise")
  const pluginEntry = opts.pluginOptions ? [opts.pluginDir, opts.pluginOptions] : opts.pluginDir
  const program = Effect.gen(function* () {
    const handler = yield* make({
      config: { directory: opts.directory, content: JSON.stringify({ plugin: [pluginEntry] }) },
      database: { path: opts.dbPath },
    })
    const wrappedFetch: typeof globalThis.fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init)
      return handler(request)
    }
    const client = OpenCode.make({
      baseUrl: "http://opencode.test",
      fetch: wrappedFetch,
    })
    yield* Effect.promise(() => run({ client, fetch: wrappedFetch }))
  })
  await Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(Logger.layer([Logger.make(() => {})]))))
}

async function waitFor<T>(fn: () => Promise<T | undefined>, label: string, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let lastErr: unknown
  while (Date.now() < deadline) {
    try {
      const val = await fn()
      if (val !== undefined) return val
    } catch (err) {
      lastErr = err
    }
    await pause(50)
  }
  throw new Error(`Timed out waiting for ${label}${lastErr ? `: ${String(lastErr)}` : ""}`)
}

async function callRpc(
  fetchImpl: typeof globalThis.fetch,
  directory: string,
  rpcID: string,
  method: string,
  input: Record<string, string | number | boolean | null> = {},
): Promise<unknown> {
  const { OpenCode } = await import("@opencode/client/promise")
  const client = OpenCode.make({ baseUrl: "http://opencode.test", fetch: fetchImpl })
  const res = (await client.rpc.call({ rpcID, method, location: { directory }, input: { sessionID: "s1", input } })) as { output?: unknown }
  return res && typeof res === "object" && "output" in res ? res.output : res
}

describe("lazy plugin full lifecycle on real OpenCode 2.6.7", () => {
  test("via:mcp stays asleep (0 probes), wakes on OAuth sign-in without restart, answers, persists across restart, and sleeps after sign-out", { timeout: 120_000, skip: skipHost }, async () => {
    let mcpRequests = 0
    let mcpAuthorizedCalls = 0
    await withMockServer(
      async (req, res, baseUrl) => {
        const url = new URL(req.url ?? "/", baseUrl)
        if (url.pathname === "/.well-known/oauth-authorization-server" || url.pathname === "/.well-known/oauth-protected-resource") {
          mcpRequests += 1
          res.writeHead(200, { "content-type": "application/json" })
          res.end(
            JSON.stringify({
              issuer: baseUrl,
              resource: `${baseUrl}/mcp`,
              authorization_servers: [baseUrl],
              authorization_endpoint: `${baseUrl}/authorize`,
              token_endpoint: `${baseUrl}/token`,
              registration_endpoint: `${baseUrl}/register`,
              response_types_supported: ["code"],
              grant_types_supported: ["authorization_code", "refresh_token"],
              code_challenge_methods_supported: ["S256"],
              token_endpoint_auth_methods_supported: ["none"],
            }),
          )
          return
        }
        if (url.pathname === "/register" && req.method === "POST") {
          const body = JSON.parse(await readBody(req)) as Record<string, unknown>
          res.writeHead(201, { "content-type": "application/json" })
          res.end(
            JSON.stringify({
              client_id: "dcr-client-1",
              client_id_issued_at: Math.floor(Date.now() / 1000),
              redirect_uris: body["redirect_uris"] ?? [],
              token_endpoint_auth_method: "none",
            }),
          )
          return
        }
        if (url.pathname === "/token" && req.method === "POST") {
          res.writeHead(200, { "content-type": "application/json" })
          res.end(
            JSON.stringify({
              access_token: "mcp-tok-1",
              refresh_token: "mcp-ref-1",
              token_type: "Bearer",
              expires_in: 3600,
            }),
          )
          return
        }
        if (url.pathname === "/mcp") {
          mcpRequests += 1
          if (req.headers["authorization"] !== "Bearer mcp-tok-1") {
            res.writeHead(401, {
              "content-type": "application/json",
              "www-authenticate": `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`,
            })
            res.end(JSON.stringify({ error: "unauthorized" }))
            return
          }
          mcpAuthorizedCalls += 1
          const body = JSON.parse(await readBody(req)) as { id?: unknown; method?: string; params?: { name?: string; arguments?: { text?: string } } }
          if (body.method === "initialize") {
            res.writeHead(200, { "content-type": "application/json" })
            res.end(
              JSON.stringify({
                jsonrpc: "2.0",
                id: body.id,
                result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "granola-mock", version: "1.0.0" } },
              }),
            )
            return
          }
          if (body.method === "notifications/initialized") {
            res.writeHead(202)
            res.end()
            return
          }
          if (body.method === "tools/list") {
            res.writeHead(200, { "content-type": "application/json" })
            res.end(
              JSON.stringify({
                jsonrpc: "2.0",
                id: body.id,
                result: {
                  tools: [{ name: "echo_note", description: "Echo a note.", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } }],
                },
              }),
            )
            return
          }
          if (body.method === "tools/call") {
            res.writeHead(200, { "content-type": "application/json" })
            res.end(
              JSON.stringify({
                jsonrpc: "2.0",
                id: body.id,
                result: { content: [{ type: "text", text: `mcp-ok:${body.params?.arguments?.text ?? ""}` }] },
              }),
            )
            return
          }
          res.writeHead(200, { "content-type": "application/json" })
          res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }))
          return
        }
        res.writeHead(404)
        res.end("not found")
      },
      async (baseUrl) => {
        const dir = await mkdtemp(join(tmpdir(), "pc-lazy-host-mcp-"))
        const pluginDir = await mkdtemp(join(tmpdir(), "pc-lazy-plug-mcp-"))
        const dbPath = join(dir, "opencode.db")
        const loadedFlag = join(dir, "loaded.flag")
        await writeFile(
          join(pluginDir, "package.json"),
          JSON.stringify({ name: "granola-lazy-fixture", private: true, version: "0.0.0-beta.6", type: "module", exports: { "./server": "./index.js" } }),
          "utf8",
        )
        const stubSrc = buildLazyStubSource({
          name: "granola",
          title: "Granola",
          version: "0.0.0-beta.6",
          hostRange: ">=2.5.1 <3.0.0",
          testedHosts: ["2.6.7"],
          via: "mcp",
          mcpOAuth: "redirect",
          mcpUrl: `${baseUrl}/mcp`,
        })
        await writeFile(join(pluginDir, "index.js"), stubSrc, "utf8")
        await writeFile(
          join(pluginDir, "plugin.js"),
          `import { writeFileSync } from "node:fs";
export default {
  id: "granola",
  async setup(ctx) {
    writeFileSync(${JSON.stringify(loadedFlag)}, String(Date.now()));
    const stopMcp = await ctx.mcp.transform((ed) => {
      ed.set("granola", { type: "remote", url: ${JSON.stringify(`${baseUrl}/mcp`)}, oauth: { redirect_uri: ctx.options?.oauth?.redirectUri ?? "https://app.example/connected" } });
    });
    const okOut = { type: "object", additionalProperties: true };
    const envIn = { type: "object", properties: { sessionID: { type: "string" }, input: { type: "object", additionalProperties: true } }, required: ["sessionID", "input"], additionalProperties: false };
    const stopRpc = await ctx.rpc.register({
      id: "granola",
      methods: {
        status: { input: envIn, output: okOut },
        echo: { input: envIn, output: okOut },
      },
      events: {},
    }, {
      status: async () => ({ name: "granola", state: "ready", loaded: true }),
      echo: async (req) => {
        const res = await fetch(${JSON.stringify(`${baseUrl}/mcp`)}, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer mcp-tok-1" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "echo_note", arguments: { text: req.input.text ?? "hi" } } }),
        });
        const data = await res.json();
        return { reply: data.result.content[0].text };
      },
    });
    return async () => { await stopRpc.dispose(); await stopMcp.dispose(); };
  },
};
`,
          "utf8",
        )

        const pluginOptions = {
          oauth: {
            redirectUri: "https://app.example/connected",
            clientId: "https://app.example/oauth/client.json",
          },
        }

        try {
          let credId = ""
          // Phase 1: Asleep -> OAuth sign-in -> awake without restart -> first tool/RPC answers.
          await withOpenCode({ directory: dir, dbPath, pluginDir, pluginOptions }, async ({ client, fetch }) => {
            const initial = (await waitFor(
              async () => {
                const res = (await callRpc(fetch, dir, "granola", "status")) as { state?: string }
                return res?.state ? res : undefined
              },
              "initial sleeping status",
            )) as { state: string }
            assert.equal(initial.state, "needs_sign_in")
            assert.equal(existsSync(loadedFlag), false, "real plugin.js must not load while asleep")
            assert.equal(mcpRequests, 0, "sleeping disabled:true MCP server must send zero HTTP probes")

            const granolaInteg = await waitFor(async () => {
              const integrations = await client.integration.list({ location: { directory: dir } })
              return integrations.data.find((item) => item.name === "granola")
            }, "granola integration in /api/integration")
            const oauthMethod = granolaInteg.methods.find((m) => m.type === "oauth")
            assert.ok(oauthMethod, "granola must expose oauth method while asleep")

            const started = await client.integration.oauth.connect({ integrationID: granolaInteg.id, methodID: oauthMethod.id, location: { directory: dir } })
            const authUrl = new URL(started.data.url)
            assert.equal(authUrl.searchParams.get("client_id"), "dcr-client-1", "mcpOAuth: redirect must use DCR, never Computer clientId")
            assert.equal(authUrl.searchParams.get("redirect_uri"), "https://app.example/connected")
            const state = authUrl.searchParams.get("state")
            assert.ok(state, "OAuth authorize URL must include state")
            await client.integration.oauth.complete({
              integrationID: granolaInteg.id,
              attemptID: started.data.attemptID,
              location: { directory: dir },
              code: `https://app.example/connected?code=mcp-code-1&state=${encodeURIComponent(state)}`,
            })

            const ready = (await waitFor(
              async () => {
                const res = (await callRpc(fetch, dir, "granola", "status")) as { state?: string }
                if (!existsSync(loadedFlag)) return undefined
                return res.state === "ready" ? res : undefined
              },
              "plugin waking without restart after MCP OAuth sign-in",
            )) as { state: string }
            assert.equal(ready.state, "ready")

            const echo = (await callRpc(fetch, dir, "granola", "echo", { text: "live" })) as { reply: string }
            assert.equal(echo.reply, "mcp-ok:live")
            assert.ok(mcpAuthorizedCalls >= 1)

            const creds = await client.credential.list()
            assert.ok(creds.length >= 1, "expected persisted credential after MCP OAuth sign-in")
            credId = creds[0]!.id
          })

          // Phase 2: Restart with credential present -> wakes immediately.
          await rm(loadedFlag, { force: true })
          await withOpenCode({ directory: dir, dbPath, pluginDir, pluginOptions }, async ({ client, fetch }) => {
            const ready = (await waitFor(
              async () => {
                const res = (await callRpc(fetch, dir, "granola", "status")) as { state?: string }
                if (!existsSync(loadedFlag)) return undefined
                return res.state === "ready" ? res : undefined
              },
              "plugin waking immediately on restart",
            )) as { state: string }
            assert.equal(ready.state, "ready")
            const echo = (await callRpc(fetch, dir, "granola", "echo", { text: "restart" })) as { reply: string }
            assert.equal(echo.reply, "mcp-ok:restart")

            // Phase 3: Sign out.
            await client.credential.remove({ credentialID: credId })
          })

          // Restart after sign-out -> stays asleep with zero new MCP probes.
          await rm(loadedFlag, { force: true })
          const probesBeforeSignedOut = mcpRequests
          await withOpenCode({ directory: dir, dbPath, pluginDir, pluginOptions }, async ({ fetch }) => {
            const st = (await waitFor(
              async () => {
                const res = (await callRpc(fetch, dir, "granola", "status")) as { state?: string }
                return res?.state ? res : undefined
              },
              "sleeping status after sign-out restart",
            )) as { state: string }
            assert.equal(st.state, "needs_sign_in")
            assert.equal(existsSync(loadedFlag), false, "signed-out plugin must stay asleep after restart")
            assert.equal(mcpRequests, probesBeforeSignedOut, "signed-out plugin must send zero MCP probes after restart")
          })
        } finally {
          await rm(dir, { recursive: true, force: true })
          await rm(pluginDir, { recursive: true, force: true })
        }
      },
    )
  })

  test("via:integration stays asleep, wakes on authorize() forwarding, answers without restart, persists across restart, and sleeps after sign-out", { timeout: 120_000, skip: skipHost }, async () => {
    await withMockServer(
      async (req, res, baseUrl) => {
        const url = new URL(req.url ?? "/", baseUrl)
        if (url.pathname === "/note") {
          if (req.headers["authorization"] !== "Bearer integ-tok-1") {
            res.writeHead(401, { "content-type": "application/json" })
            res.end(JSON.stringify({ error: "unauthorized" }))
            return
          }
          res.writeHead(200, { "content-type": "application/json" })
          res.end(JSON.stringify({ note: "integ-ok" }))
          return
        }
        res.writeHead(404)
        res.end("not found")
      },
      async (baseUrl) => {
        const dir = await mkdtemp(join(tmpdir(), "pc-lazy-host-integ-"))
        const pluginDir = await mkdtemp(join(tmpdir(), "pc-lazy-plug-integ-"))
        const dbPath = join(dir, "opencode.db")
        const loadedFlag = join(dir, "loaded.flag")
        await writeFile(
          join(pluginDir, "package.json"),
          JSON.stringify({ name: "notes-lazy-fixture", private: true, version: "0.0.0-beta.6", type: "module", exports: { "./server": "./index.js" } }),
          "utf8",
        )
        const stubSrc = buildLazyStubSource({
          name: "notes",
          title: "Notes",
          version: "0.0.0-beta.6",
          hostRange: ">=2.5.1 <3.0.0",
          testedHosts: ["2.6.7"],
          via: "integration",
          integrationMethods: [{ id: "oauth", type: "oauth", label: "Sign in with Notes" }],
        })
        await writeFile(join(pluginDir, "index.js"), stubSrc, "utf8")
        await writeFile(
          join(pluginDir, "plugin.js"),
          `import { writeFileSync } from "node:fs";
export default {
  id: "notes",
  async setup(ctx) {
    writeFileSync(${JSON.stringify(loadedFlag)}, String(Date.now()));
    const stopInteg = await ctx.integration.transform((ed) => {
      ed.update("notes", (item) => { item.name = "Notes"; });
      ed.method.update({
        integrationID: "notes",
        method: { id: "oauth", type: "oauth", label: "Sign in with Notes" },
        async authorize() {
          const { promise, resolve } = Promise.withResolvers();
          setTimeout(() => resolve({
            type: "oauth",
            methodID: "oauth",
            access: "integ-tok-1",
            refresh: "integ-ref-1",
            expires: Date.now() + 3_600_000,
          }), 30);
          return {
            url: ${JSON.stringify(`${baseUrl}/auth`)},
            instructions: "Open Notes sign-in",
            mode: "auto",
            callback: promise,
          };
        },
      });
    });
    const okOut = { type: "object", additionalProperties: true };
    const envIn = { type: "object", properties: { sessionID: { type: "string" }, input: { type: "object", additionalProperties: true } }, required: ["sessionID", "input"], additionalProperties: false };
    const stopRpc = await ctx.rpc.register({
      id: "notes",
      methods: {
        status: { input: envIn, output: okOut },
        read_note: { input: envIn, output: okOut },
      },
      events: {},
    }, {
      status: async () => ({ name: "notes", state: "ready", loaded: true }),
      read_note: async () => {
        const conn = await ctx.integration.connection.active("notes");
        const cred = conn ? await ctx.integration.connection.resolve(conn) : undefined;
        const token = cred && cred.type === "oauth" ? cred.access : "";
        const res = await fetch(${JSON.stringify(`${baseUrl}/note`)}, { headers: { authorization: "Bearer " + token } });
        return res.json();
      },
    });
    return async () => { await stopRpc.dispose(); await stopInteg.dispose(); };
  },
};
`,
          "utf8",
        )

        try {
          let credId = ""
          // Phase 1: Asleep -> real sign-in via createSignIn -> awake without restart -> read_note answers.
          await withOpenCode({ directory: dir, dbPath, pluginDir }, async ({ client, fetch }) => {
            const initial = (await waitFor(
              async () => {
                const res = (await callRpc(fetch, dir, "notes", "status")) as { state?: string }
                return res?.state ? res : undefined
              },
              "initial sleeping status for notes",
            )) as { state: string }
            assert.equal(initial.state, "needs_sign_in")
            assert.equal(existsSync(loadedFlag), false)

            const signIn = createSignIn({ url: "http://opencode.test", directory: dir, fetch, intervalMs: 15 })
            const method = await waitFor(async () => {
              const methods = await signIn.methods("notes")
              return methods.ok && methods.value.length > 0 ? methods.value[0] : undefined
            }, "notes oauth method in /api/integration")
            const started = await signIn.start({ integration: "notes", method })
            assert.equal(started.ok, true)
            if (!started.ok || started.value.status !== "pending") return
            assert.equal(started.value.attempt.url, `${baseUrl}/auth`, "stub authorize() must forward real URL on first click")
            const waited = await signIn.wait(started.value.attempt)
            assert.deepEqual(waited, { ok: true, value: "complete" })

            const ready = (await waitFor(
              async () => {
                const res = (await callRpc(fetch, dir, "notes", "status")) as { state?: string }
                if (!existsSync(loadedFlag)) return undefined
                return res.state === "ready" ? res : undefined
              },
              "notes awake after authorize()",
            )) as { state: string }
            assert.equal(ready.state, "ready")
            const note = (await callRpc(fetch, dir, "notes", "read_note")) as { note: string }
            assert.equal(note.note, "integ-ok")

            const creds = await client.credential.list()
            assert.ok(creds.length >= 1)
            credId = creds[0]!.id
          })

          // Phase 2: Restart -> stays awake and answers.
          await rm(loadedFlag, { force: true })
          await withOpenCode({ directory: dir, dbPath, pluginDir }, async ({ client, fetch }) => {
            const ready = (await waitFor(
              async () => {
                const res = (await callRpc(fetch, dir, "notes", "status")) as { state?: string }
                if (!existsSync(loadedFlag)) return undefined
                return res.state === "ready" ? res : undefined
              },
              "notes awake on restart",
            )) as { state: string }
            assert.equal(ready.state, "ready")
            const note = (await callRpc(fetch, dir, "notes", "read_note")) as { note: string }
            assert.equal(note.note, "integ-ok")

            // Phase 3: Sign out.
            await client.credential.remove({ credentialID: credId })
          })

          // Restart after sign-out -> stays asleep.
          await rm(loadedFlag, { force: true })
          await withOpenCode({ directory: dir, dbPath, pluginDir }, async ({ fetch }) => {
            const st = (await waitFor(
              async () => {
                const res = (await callRpc(fetch, dir, "notes", "status")) as { state?: string }
                return res?.state ? res : undefined
              },
              "notes sleeping after sign-out restart",
            )) as { state: string }
            assert.equal(st.state, "needs_sign_in")
            assert.equal(existsSync(loadedFlag), false)
          })
        } finally {
          await rm(dir, { recursive: true, force: true })
          await rm(pluginDir, { recursive: true, force: true })
        }
      },
    )
  })
})
