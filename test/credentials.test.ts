/**
 * Host-neutral `resourceToken(audience)` credential accessor (decision 0055 §3; contract row 23).
 */
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, test } from "node:test"
import {
  CONNECTOR_TOKEN_AUTH_ENV,
  CONNECTOR_TOKEN_URL_ENV,
  connectorToken,
  createConnectorTokenAccessor,
  createResourceTokenAccessor,
  DEFAULT_CONNECTOR_TOKEN_SYMBOL,
  DEFAULT_RESOURCE_TOKEN_SYMBOL,
  RESOURCE_TOKEN_AUTH_ENV,
  RESOURCE_TOKEN_URL_ENV,
  resolveCredential,
  resourceToken,
  type ResourceTokenIntegrationContext,
} from "../src/credentials.ts"
import { checkManifest, type Manifest } from "../src/manifest.ts"
import { createHostRegistration, register, type HandlerTable } from "../src/register.ts"
import { manifest } from "./support/manifest.ts"
import { makeHarness } from "./support/register-context.ts"

const scratch = mkdtempSync(join(tmpdir(), "plugin-contract-credentials-"))
after(() => rmSync(scratch, { recursive: true, force: true }))

const LEGACY_SYMBOL_NAME = ["met", "al.identity"].join("")

const assertEqualsCode = (actual: string, expected: string): void => {
  assert.equal(actual, expected)
}

function withAudiences(audiences?: readonly string[]): Manifest {
  const checked = checkManifest(
    manifest((m) => {
      if (audiences === undefined) delete m.audiences
      else m.audiences = audiences
    }),
  )
  assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
  if (!checked.ok) throw new Error("fixture")
  return checked.value
}

function clearGlobalBridges(): void {
  const store = globalThis as unknown as Record<symbol, unknown>
  delete store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)]
  delete store[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)]
  delete store[Symbol.for(LEGACY_SYMBOL_NAME)]
  delete store[Symbol.for("custom.neutral.accessor")]
  delete store[Symbol.for("custom.connector.accessor")]
}

describe("resourceToken(audience)", () => {
  test("refuses invalid audiences and undeclared manifest audiences", async () => {
    const declared = withAudiences(["artifacts"])
    const invalid = await resourceToken("Bad Audience", { manifest: declared })
    assert.equal(invalid.ok, false)
    if (!invalid.ok) {
      assert.equal(invalid.code, "INPUT_INVALID")
      assert.match(invalid.message, /^INPUT_INVALID: .*Next step: /)
    }

    const undeclared = await resourceToken("models", { manifest: declared })
    assert.equal(undeclared.ok, false)
    if (!undeclared.ok) {
      assert.equal(undeclared.code, "PERMISSION_DENIED")
      assert.match(undeclared.message, /does not declare audience "models"/)
    }

    const noAudiences = withAudiences(undefined)
    const missing = await resourceToken("artifacts", { manifest: noAudiences })
    assert.equal(missing.ok, false)
    if (!missing.ok) assert.equal(missing.code, "PERMISSION_DENIED")
  })

  test("managed host HTTP broker backend issues short-lived tokens, propagates traceparent, and never falls back", async () => {
    const received: { body: unknown; traceparent: string | null; auth: string | null }[] = []
    let status = 200
    let payload: unknown = { accessToken: "jwt_host_artifacts_1", expiresAt: 1_800_000_600 }
    const server = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on("data", (chunk: Buffer) => chunks.push(chunk))
      req.on("end", () => {
        received.push({
          body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
          traceparent: typeof req.headers["traceparent"] === "string" ? req.headers["traceparent"] : null,
          auth: typeof req.headers["authorization"] === "string" ? req.headers["authorization"] : null,
        })
        res.writeHead(status, { "content-type": "application/json" })
        res.end(JSON.stringify(payload))
      })
    })
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
    const address = server.address()
    assert.ok(address !== null && typeof address === "object")
    const endpoint = `http://127.0.0.1:${address.port}/resource-tokens`
    const traceparent = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
    const declared = withAudiences(["artifacts"])

    try {
      const ok = await resourceToken("artifacts", {
        manifest: declared,
        account: "work",
        sessionID: "ses_123",
        traceparent,
        env: { [RESOURCE_TOKEN_URL_ENV]: endpoint, [RESOURCE_TOKEN_AUTH_ENV]: "broker_local_secret" },
        staticToken: "standalone_should_not_be_used",
      })
      assert.equal(ok.ok, true)
      if (ok.ok) {
        assert.equal(ok.value.accessToken, "jwt_host_artifacts_1")
        assert.equal(ok.value.audience, "artifacts")
        assert.equal(ok.value.source, "host")
        assert.equal(ok.value.expiresAt, 1_800_000_600)
      }
      assert.deepEqual(received[0]?.body, { audience: "artifacts", account: "work", sessionID: "ses_123" })
      assert.equal(received[0]?.traceparent, traceparent)
      assert.equal(received[0]?.auth, "Bearer broker_local_secret")

      // A managed host refusal is exclusive: never fall back to standalone staticToken or /connect.
      status = 403
      payload = { error: "authority denied" }
      const denied = await resourceToken("artifacts", {
        manifest: declared,
        endpoint,
        staticToken: "standalone_should_not_be_used",
      })
      assert.equal(denied.ok, false)
      if (!denied.ok) assert.equal(denied.code, "PERMISSION_DENIED")

      status = 401
      const unauth = await resourceToken("artifacts", {
        manifest: declared,
        endpoint,
        staticToken: "standalone_should_not_be_used",
      })
      assert.equal(unauth.ok, false)
      if (!unauth.ok) assert.equal(unauth.code, "NEEDS_SIGN_IN")

      // Secret-bearing error bodies are scrubbed.
      status = 502
      payload = { message: "failed with token ghp_0123456789abcdefghijklmnopqrstuvwxyz" }
      const scrubbed = await resourceToken("artifacts", { manifest: declared, endpoint })
      assert.equal(scrubbed.ok, false)
      if (!scrubbed.ok) {
        assert.equal(scrubbed.code, "UNAVAILABLE")
        assert.equal(scrubbed.message.includes("ghp_"), false)
        assert.match(scrubbed.message, /redacted token/)
      }
    } finally {
      await new Promise<void>((closed) => server.close(() => closed()))
    }
  })

  test("managed host neutral globalThis symbol bridge resolves tokens and blocks standalone fallback", async () => {
    clearGlobalBridges()
    const store = globalThis as unknown as Record<symbol, unknown>
    try {
      const calls: { audience: string; sessionID?: string | undefined; account?: string | undefined }[] = []
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        async resourceToken(audience: string, opts?: { sessionID?: string; account?: string }) {
          calls.push({ audience, sessionID: opts?.sessionID, account: opts?.account })
          return { accessToken: "jwt_bridge_1", expiresAt: 1_900_000_000 }
        },
      }
      const declared = withAudiences(["models"])
      const res = await resourceToken("models", {
        manifest: declared,
        sessionID: "ses_abc",
        account: "work",
        staticToken: "standalone_ignored",
      })
      assert.equal(res.ok, true)
      if (res.ok) {
        assert.equal(res.value.accessToken, "jwt_bridge_1")
        assert.equal(res.value.source, "host")
      }
      assert.deepEqual(calls, [{ audience: "models", sessionID: "ses_abc", account: "work" }])

      // Bridge throwing or returning empty refuses exclusively without leaking exception text or falling back.
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        async resourceToken() {
          throw new Error("secret_key=sk-1234567890abcdefghijklmnop")
        },
      }
      const failed = await resourceToken("models", {
        manifest: declared,
        staticToken: "standalone_ignored",
      })
      assert.equal(failed.ok, false)
      if (!failed.ok) {
        assert.equal(failed.code, "NEEDS_SIGN_IN")
        assert.equal(failed.message.includes("sk-"), false)
      }
    } finally {
      clearGlobalBridges()
    }
  })

  test("prefers sealed neutral bridge over OPENCODE_RESOURCE_TOKEN_URL when OPENCODE_RESOURCE_TOKEN_AUTH is absent", async () => {
    clearGlobalBridges()
    const store = globalThis as unknown as Record<symbol, unknown>
    const httpCalls: { auth: string | null; body: unknown }[] = []
    const server = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on("data", (chunk: Buffer) => chunks.push(chunk))
      req.on("end", () => {
        const auth = typeof req.headers["authorization"] === "string" ? req.headers["authorization"] : null
        httpCalls.push({ auth, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) })
        if (!auth) {
          res.writeHead(401, { "content-type": "application/json" })
          res.end(JSON.stringify({ error: "missing bearer credential" }))
          return
        }
        res.writeHead(200, { "content-type": "application/json" })
        res.end(JSON.stringify({ accessToken: "jwt_endpoint_with_auth", expiresAt: 1_900_000_100 }))
      })
    })
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
    const address = server.address()
    assert.ok(address !== null && typeof address === "object")
    const endpoint = `http://127.0.0.1:${address.port}/v1/auth/resource-tokens`
    const declared = withAudiences(["decisions"])

    try {
      const bridgeCalls: { audience: string; sessionID?: string | undefined; account?: string | undefined }[] = []
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = Object.freeze({
        async resourceToken(audience: string, opts?: { sessionID?: string; account?: string }) {
          bridgeCalls.push({ audience, sessionID: opts?.sessionID, account: opts?.account })
          return { accessToken: "jwt_sealed_bridge", expiresAt: 1_900_000_200 }
        },
      })

      // URL set, AUTH absent, neutral bridge present -> bridge resolves with zero unauthenticated HTTP POSTs
      const viaBridge = await resourceToken("decisions", {
        manifest: declared,
        account: "default",
        sessionID: "ses_bridge",
        env: { [RESOURCE_TOKEN_URL_ENV]: endpoint },
      })
      assert.equal(viaBridge.ok, true)
      if (viaBridge.ok) {
        assert.equal(viaBridge.value.accessToken, "jwt_sealed_bridge")
        assert.equal(viaBridge.value.source, "host")
      }
      assert.deepEqual(bridgeCalls, [{ audience: "decisions", sessionID: "ses_bridge", account: "default" }])
      assert.equal(httpCalls.length, 0)

      // URL + AUTH both set -> HTTP broker endpoint is still used cleanly
      const viaEndpoint = await resourceToken("decisions", {
        manifest: declared,
        account: "default",
        sessionID: "ses_http",
        env: { [RESOURCE_TOKEN_URL_ENV]: endpoint, [RESOURCE_TOKEN_AUTH_ENV]: "broker_bearer_secret" },
      })
      assert.equal(viaEndpoint.ok, true)
      if (viaEndpoint.ok) {
        assert.equal(viaEndpoint.value.accessToken, "jwt_endpoint_with_auth")
        assert.equal(viaEndpoint.value.source, "host")
      }
      assert.equal(httpCalls.length, 1)
      assert.equal(httpCalls[0]?.auth, "Bearer broker_bearer_secret")
      assert.equal(bridgeCalls.length, 1)

      // URL set, AUTH absent, no neutral bridge -> falls back to endpoint
      clearGlobalBridges()
      const noBridge = await resourceToken("decisions", {
        manifest: declared,
        env: { [RESOURCE_TOKEN_URL_ENV]: endpoint },
      })
      assert.equal(noBridge.ok, false)
      if (!noBridge.ok) assert.equal(noBridge.code, "NEEDS_SIGN_IN")
      assert.equal(httpCalls.length, 2)
      assert.equal(httpCalls[1]?.auth, null)

      // Different-origin explicit endpoint / resourceTokenEndpoint must never receive env[RESOURCE_TOKEN_AUTH_ENV]
      const foreign = await resourceToken("decisions", {
        manifest: declared,
        endpoint,
        env: {
          [RESOURCE_TOKEN_URL_ENV]: "http://127.0.0.1:9999/other-origin",
          [RESOURCE_TOKEN_AUTH_ENV]: "do_not_leak_to_foreign_origin",
        },
      })
      assert.equal(foreign.ok, false)
      if (!foreign.ok) assert.equal(foreign.code, "NEEDS_SIGN_IN")
      assert.equal(httpCalls.length, 3)
      assert.equal(httpCalls[2]?.auth, null)

      const foreignOption = await resourceToken("decisions", {
        manifest: declared,
        options: { resourceTokenEndpoint: endpoint },
        brokerToken: "   ",
        env: {
          [RESOURCE_TOKEN_URL_ENV]: "http://127.0.0.1:9999/other-origin",
          [RESOURCE_TOKEN_AUTH_ENV]: "do_not_leak_to_foreign_origin",
        },
      })
      assert.equal(foreignOption.ok, false)
      if (!foreignOption.ok) assert.equal(foreignOption.code, "NEEDS_SIGN_IN")
      assert.equal(httpCalls.length, 4)
      assert.equal(httpCalls[3]?.auth, null)

      // Same-origin explicit endpoint override still receives env[RESOURCE_TOKEN_AUTH_ENV] and passes redirect: "error"
      const sameOriginCalls: { redirect?: string | undefined; auth: string | null }[] = []
      const sameOrigin = await resourceToken("decisions", {
        manifest: declared,
        endpoint: `${new URL(endpoint).origin}/custom-path`,
        env: {
          [RESOURCE_TOKEN_URL_ENV]: endpoint,
          [RESOURCE_TOKEN_AUTH_ENV]: "same_origin_bearer",
        },
        fetch: (async (_url, init) => {
          const h = (init?.headers ?? {}) as Record<string, string>
          sameOriginCalls.push({ redirect: init?.redirect, auth: h["authorization"] ?? null })
          return new Response(JSON.stringify({ accessToken: "jwt_same_origin" }), { status: 200 })
        }) as typeof fetch,
      })
      assert.equal(sameOrigin.ok, true)
      assert.deepEqual(sameOriginCalls, [{ redirect: "error", auth: "Bearer same_origin_bearer" }])
    } finally {
      clearGlobalBridges()
      await new Promise<void>((closed) => server.close(() => closed()))
    }
  })

  test("ignores legacy globalThis symbol and legacy identityAccessor option when no neutral backend is present", async () => {
    clearGlobalBridges()
    const store = globalThis as unknown as Record<symbol, unknown>
    try {
      store[Symbol.for(LEGACY_SYMBOL_NAME)] = {
        async token(resource: string, opts: { session: string }) {
          return { accessToken: `legacy_${resource}_${opts.session}`, expiresAt: 1_800_000_100 }
        },
      }
      const declared = withAudiences(["artifacts"])
      const skipped = await resourceToken("artifacts", {
        manifest: declared,
        options: { identityAccessor: LEGACY_SYMBOL_NAME },
        sessionID: "ses_legacy",
      })
      assert.equal(skipped.ok, false)
      if (!skipped.ok) assert.equal(skipped.code, "NEEDS_SIGN_IN")

      // Neutral symbol resolves cleanly even if legacy symbol is also present.
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        async resourceToken() {
          return { accessToken: "neutral_wins" }
        },
      }
      const neutral = await resourceToken("artifacts", {
        manifest: declared,
        options: { identityAccessor: LEGACY_SYMBOL_NAME },
        sessionID: "ses_both",
      })
      assert.equal(neutral.ok, true)
      if (neutral.ok) {
        assert.equal(neutral.value.accessToken, "neutral_wins")
        assert.equal(neutral.value.source, "host")
      }
    } finally {
      clearGlobalBridges()
    }
  })

  test("standalone OpenCode 2.5.1 falls back to ctx.integration, oidcToken, or static/file credentials", async () => {
    clearGlobalBridges()
    const declared = withAudiences(["artifacts"])
    const integrationCalls: string[] = []
    const integration: ResourceTokenIntegrationContext = {
      connection: {
        async active(integrationID) {
          integrationCalls.push(integrationID)
          if (integrationID === "demo-work") return { type: "credential", id: "cred_1" }
          if (integrationID === "demo") return { type: "credential", id: "cred_2" }
          return undefined
        },
        async resolve(conn) {
          const id = (conn as { id: string }).id
          if (id === "cred_1") return { type: "oauth", access: "oc_oauth_work", expires: 1_900_000_000 }
          if (id === "cred_2") return { type: "key", key: "oc_key_default" }
          return undefined
        },
      },
    }

    // Even if a stale identityAccessor option is present, standalone OpenCode resolves through ctx.integration.
    const work = await resourceToken("artifacts", {
      manifest: declared,
      options: { identityAccessor: LEGACY_SYMBOL_NAME },
      account: "work",
      integration,
    })
    assert.equal(work.ok, true)
    if (work.ok) {
      assert.equal(work.value.accessToken, "oc_oauth_work")
      assert.equal(work.value.source, "opencode")
      assert.equal(work.value.expiresAt, 1_900_000_000)
    }

    const def = await resourceToken("artifacts", { manifest: declared, integration })
    assert.equal(def.ok, true)
    if (def.ok) assert.equal(def.value.accessToken, "oc_key_default")
    assert.deepEqual(integrationCalls, ["demo-work", "demo"])

    // OIDC callback fallback when integration has no active connection.
    const emptyIntegration: ResourceTokenIntegrationContext = {
      connection: {
        async active() {
          return undefined
        },
        async resolve() {
          return undefined
        },
      },
    }
    const oidc = await resourceToken("artifacts", {
      manifest: declared,
      integration: emptyIntegration,
      oidcToken: async () => ({ accessToken: "oidc_pkce_token", expiresAt: 1_850_000_000 }),
    })
    assert.equal(oidc.ok, true)
    if (oidc.ok) {
      assert.equal(oidc.value.accessToken, "oidc_pkce_token")
      assert.equal(oidc.value.source, "opencode")
    }

    // tokenFile fallback per account profile.
    const tokenPath = join(scratch, "work.token")
    writeFileSync(tokenPath, "file_token_work\n")
    const fromFile = await resourceToken("artifacts", {
      manifest: declared,
      account: "work",
      options: { accounts: { work: { tokenFile: tokenPath } } },
    })
    assert.equal(fromFile.ok, true)
    if (fromFile.ok) assert.equal(fromFile.value.accessToken, "file_token_work")

    // Missing everywhere -> NEEDS_SIGN_IN.
    const none = await resourceToken("artifacts", { manifest: declared, integration: emptyIntegration })
    assert.equal(none.ok, false)
    if (!none.ok) assert.equal(none.code, "NEEDS_SIGN_IN")
  })

  test("project-scoped resourceToken sends project on HTTP JSON/SSE and sealed bridge wires, confirms the scope and never falls back (#216)", async () => {
    clearGlobalBridges()
    const store = globalThis as unknown as Record<symbol, unknown>
    const received: { body: unknown; projectHeader: string | null }[] = []
    let status = 200
    let contentType = "application/json"
    let payload: unknown = {
      accessToken: "jwt_project_artifacts",
      expiresAt: 1_800_000_600,
      project: "prj_alpha_1",
      project_role: "edit",
    }
    const server = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on("data", (chunk: Buffer) => chunks.push(chunk))
      req.on("end", () => {
        received.push({
          body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
          projectHeader: typeof req.headers["x-opencode-project"] === "string" ? req.headers["x-opencode-project"] : null,
        })
        res.writeHead(status, { "content-type": contentType })
        res.end(typeof payload === "string" ? payload : JSON.stringify(payload))
      })
    })
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
    const address = server.address()
    assert.ok(address !== null && typeof address === "object")
    const endpoint = `http://127.0.0.1:${address.port}/resource-tokens`
    const declared = withAudiences(["artifacts"])

    try {
      const ok = await resourceToken("artifacts", {
        manifest: declared,
        account: "work",
        sessionID: "ses_1",
        project: "prj_alpha_1",
        env: { [RESOURCE_TOKEN_URL_ENV]: endpoint, [RESOURCE_TOKEN_AUTH_ENV]: "broker_secret" },
      })
      assert.equal(ok.ok, true)
      if (ok.ok) {
        assert.equal(ok.value.project, "prj_alpha_1")
        assert.equal(ok.value.projectRole, "edit")
        assert.equal(ok.value.audience, "artifacts")
        assert.equal(ok.value.expiresAt, 1_800_000_600)
      }
      assert.deepEqual(received[0]?.body, { audience: "artifacts", account: "work", sessionID: "ses_1", project: "prj_alpha_1" })
      assert.equal(received[0]?.projectHeader, "prj_alpha_1")

      // SSE stream parity: the same scoped answer is parsed from text/event-stream.
      contentType = "text/event-stream"
      payload = `event: token\ndata: ${JSON.stringify({ accessToken: "jwt_project_sse", expiresAt: 1_800_000_600, project: "prj_alpha_1", projectRole: "view" })}\n\ndata: [DONE]\n\n`
      const sse = await resourceToken("artifacts", { manifest: declared, project: "prj_alpha_1", env: { [RESOURCE_TOKEN_URL_ENV]: endpoint } })
      assert.equal(sse.ok, true)
      if (sse.ok) {
        assert.equal(sse.value.accessToken, "jwt_project_sse")
        assert.equal(sse.value.project, "prj_alpha_1")
        assert.equal(sse.value.projectRole, "view")
      }

      // Missing or mismatched project confirmation is refused, never treated as a wider token.
      contentType = "application/json"
      status = 200
      payload = { accessToken: "jwt_unscoped", expiresAt: 1_800_000_600 }
      const unconfirmed = await resourceToken("artifacts", {
        manifest: declared,
        project: "prj_alpha_1",
        staticToken: "standalone_wider_token",
        env: { [RESOURCE_TOKEN_URL_ENV]: endpoint },
      })
      assert.equal(unconfirmed.ok, false)
      if (!unconfirmed.ok) assertEqualsCode(unconfirmed.code, "PERMISSION_DENIED")
      payload = { accessToken: "jwt_wrong_project", project: "prj_beta_2" }
      const mismatched = await resourceToken("artifacts", { manifest: declared, project: "prj_alpha_1", env: { [RESOURCE_TOKEN_URL_ENV]: endpoint } })
      assert.equal(mismatched.ok, false)
      if (!mismatched.ok) assertEqualsCode(mismatched.code, "PERMISSION_DENIED")

      // Host refusals map by status and never fall back to a static token.
      for (const [code, expected] of [
        [401, "NEEDS_SIGN_IN"],
        [403, "PERMISSION_DENIED"],
        [404, "PERMISSION_DENIED"],
        [400, "INPUT_INVALID"],
        [422, "INPUT_INVALID"],
        [502, "UNAVAILABLE"],
      ] as const) {
        status = code
        payload = { error: "refused" }
        const refused = await resourceToken("artifacts", {
          manifest: declared,
          project: "prj_alpha_1",
          staticToken: "standalone_wider_token",
          env: { [RESOURCE_TOKEN_URL_ENV]: endpoint },
        })
        assert.equal(refused.ok, false)
        if (!refused.ok) assertEqualsCode(refused.code, expected)
      }

      // Invalid project id is INPUT_INVALID, while the audience allowlist is checked first.
      const badProject = await resourceToken("artifacts", { manifest: declared, project: "not-a-project", staticToken: "standalone" })
      assert.equal(badProject.ok, false)
      if (!badProject.ok) assertEqualsCode(badProject.code, "INPUT_INVALID")
      const undeclaredAudience = await resourceToken("models", { manifest: declared, project: "not-a-project" })
      assert.equal(undeclaredAudience.ok, false)
      if (!undeclaredAudience.ok) {
        assertEqualsCode(undeclaredAudience.code, "PERMISSION_DENIED")
        assert.match(undeclaredAudience.message, /does not declare audience "models"/)
      }

      // Standalone OpenCode cannot verify a project: refuse, never return a wider stored/static token.
      for (const standalone of [
        { manifest: withAudiences(["artifacts"]), project: "prj_alpha_1", staticToken: "standalone_wider_token" },
        { manifest: withAudiences(["artifacts"]), project: "prj_alpha_1", oidcToken: async () => ({ accessToken: "oidc_wider" }) },
        { manifest: withAudiences(["artifacts"]), project: "prj_alpha_1", options: { token: "option_wider" } },
      ]) {
        const refused = await resourceToken("artifacts", standalone)
        assert.equal(refused.ok, false)
        if (!refused.ok) {
          assertEqualsCode(refused.code, "PERMISSION_DENIED")
          assert.equal(refused.message.includes("wider"), false)
        }
      }
      assert.equal(received.some((entry) => entry.body && typeof entry.body === "object" && (entry.body as Record<string, unknown>)["project"] === "prj_alpha_1"), true)

      // Sealed bridge receives project and confirms it; two projects never share a call result/cache entry.
      const bridgeCalls: { audience: string; project?: string | undefined }[] = []
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        async resourceToken(audience: string, opts?: { project?: string }) {
          bridgeCalls.push({ audience, project: opts?.project })
          return {
            accessToken: `jwt_${opts?.project ?? "none"}`,
            expiresAt: 1_800_000_600,
            project: opts?.project,
            project_role: "view",
          }
        },
      }
      const first = await resourceToken("artifacts", { manifest: declared, project: "prj_alpha_1", staticToken: "standalone" })
      const second = await resourceToken("artifacts", { manifest: declared, project: "prj_beta_2", staticToken: "standalone" })
      assert.equal(first.ok, true)
      assert.equal(second.ok, true)
      if (first.ok && second.ok) {
        assert.equal(first.value.accessToken, "jwt_prj_alpha_1")
        assert.equal(second.value.accessToken, "jwt_prj_beta_2")
        assert.equal(first.value.project, "prj_alpha_1")
        assert.equal(second.value.project, "prj_beta_2")
      }
      assert.deepEqual(bridgeCalls, [
        { audience: "artifacts", project: "prj_alpha_1" },
        { audience: "artifacts", project: "prj_beta_2" },
      ])

      // A bridge that omits confirmation or returns a structured refusal is refused with no wider fallback.
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = { async resourceToken() { return { accessToken: "jwt_unscoped" } } }
      const bridgeUnconfirmed = await resourceToken("artifacts", { manifest: declared, project: "prj_alpha_1", staticToken: "standalone" })
      assert.equal(bridgeUnconfirmed.ok, false)
      if (!bridgeUnconfirmed.ok) assertEqualsCode(bridgeUnconfirmed.code, "PERMISSION_DENIED")
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        async resourceToken() {
          return { ok: false, code: "PERMISSION_DENIED", what: "project is not bound to this session", next: "Bind the project to the session, then try again." }
        },
      }
      const bridgeRefused = await resourceToken("artifacts", { manifest: declared, project: "prj_alpha_1", staticToken: "standalone" })
      assert.equal(bridgeRefused.ok, false)
      if (!bridgeRefused.ok) {
        assertEqualsCode(bridgeRefused.code, "PERMISSION_DENIED")
        assert.match(bridgeRefused.message, /not bound to this session/)
      }
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        async resourceToken() {
          throw Object.assign(new Error("forbidden"), { code: "PROJECT_UNBOUND" })
        },
      }
      const bridgeThrown = await resourceToken("artifacts", { manifest: declared, project: "prj_alpha_1", staticToken: "standalone" })
      assert.equal(bridgeThrown.ok, false)
      if (!bridgeThrown.ok) assertEqualsCode(bridgeThrown.code, "PERMISSION_DENIED")

      // Accessor forwards project too.
      const accessor = createResourceTokenAccessor({ manifest: declared, staticToken: "accessor_unscoped" })
      const accessorRefused = await accessor.token("artifacts", { project: "prj_alpha_1" })
      assert.equal(accessorRefused.ok, false)
      if (!accessorRefused.ok) assertEqualsCode(accessorRefused.code, "PERMISSION_DENIED")
    } finally {
      clearGlobalBridges()
      await new Promise<void>((closed) => server.close(() => closed()))
    }
  })

  test("createResourceTokenAccessor and register() wire call.resourceToken(audience) into handlers", async () => {
    clearGlobalBridges()
    const declared = withAudiences(["artifacts"])
    const accessor = createResourceTokenAccessor({
      manifest: declared,
      staticToken: "bound_accessor_token",
    })
    const direct = await accessor.token("artifacts")
    assert.equal(direct.ok, true)
    if (direct.ok) assert.equal(direct.value.accessToken, "bound_accessor_token")

    // Wire through register() with standalone OpenCode integration context.
    const harness = makeHarness({ options: { access: "all", accounts: { work: {} } } })
    const richContext = {
      ...harness.ctx,
      integration: {
        connection: {
          async active(id: string) {
            return id === "demo-work" ? { type: "credential", id: "c1" } : undefined
          },
          async resolve() {
            return { type: "oauth", access: "registered_call_token", expires: 1_999_999_999 }
          },
        },
      },
    }
    const EMPTY = { type: "object", properties: {}, additionalProperties: false }
    const OK = { type: "object", properties: { token: { type: "string" } }, required: ["token"], additionalProperties: false }
    const handlers: HandlerTable = {
      status: {
        description: "Status.",
        input: EMPTY,
        output: { type: "object", properties: { ok: { type: "boolean" } }, additionalProperties: false },
        run: async () => ({ ok: true }),
      },
      probe: {
        description: "Probe.",
        input: EMPTY,
        output: OK,
        run: async (_input, call) => {
          const got = await call.resourceToken?.("artifacts")
          assert.ok(got && got.ok)
          return { token: got.value.accessToken }
        },
      },
      events_list: { description: "Events.", input: EMPTY, output: EMPTY, run: async () => ({}) },
      events_detail: { description: "Detail.", input: EMPTY, output: EMPTY, run: async () => ({}) },
      list_channels: { description: "Channels.", input: EMPTY, output: EMPTY, run: async () => ({}) },
      plan_send: { description: "Plan.", input: EMPTY, output: { type: "object", additionalProperties: true }, run: async () => ({ method: "send_message" }) },
      send_message: { description: "Send.", input: EMPTY, output: EMPTY, run: async () => ({}) },
    }
    assert.ok(harness.capability)
    const registration = await createHostRegistration(harness.capability).register(richContext, declared, handlers, {
      telemetry: { path: join(scratch, "reg-cred.jsonl"), version: "0.6.0" },
    })
    try {
      const tool = harness.tools.get("demo_probe")
      assert.ok(tool, "probe tool is registered")
      const answer = await tool.tool.execute(
        { account: "work" },
        {
          sessionID: "s1",
          agent: "build",
          messageID: "msg_1",
          id: "call_1",
          signal: new AbortController().signal,
          progress: async () => {},
        },
      )
      assert.deepEqual(answer.output, { token: "registered_call_token" })
    } finally {
      await registration.dispose()
    }
  })

  test("register() forwards call.resourceToken(audience, { project }) to the host bridge (#216)", async () => {
    clearGlobalBridges()
    const store = globalThis as unknown as Record<symbol, unknown>
    const seen: { audience: string; opts: unknown }[] = []
    store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = Object.freeze({
      resourceToken: async (audience: string, opts?: unknown) => {
        seen.push({ audience, opts })
        const project = (opts as { project?: string } | undefined)?.project
        return { accessToken: `jwt_${project}`, expiresAt: 1_800_000_600, project, project_role: "edit" }
      },
    })
    const declared = withAudiences(["artifacts"])
    const harness = makeHarness({ options: { access: "all", accounts: { work: {} } } })
    const EMPTY = { type: "object", properties: {}, additionalProperties: false }
    const OK = { type: "object", properties: { token: { type: "string" }, project: { type: "string" } }, required: ["token", "project"], additionalProperties: false }
    const handlers: HandlerTable = {
      status: { description: "Status.", input: EMPTY, output: { type: "object", properties: { ok: { type: "boolean" } }, additionalProperties: false }, run: async () => ({ ok: true }) },
      probe: {
        description: "Probe.",
        input: EMPTY,
        output: OK,
        run: async (_input, call) => {
          const got = await call.resourceToken?.("artifacts", { project: "prj_call_1" })
          assert.ok(got && got.ok)
          const refreshed = await call.resourceToken?.("artifacts", { project: "prj_call_1", forceRefresh: true })
          assert.ok(refreshed && refreshed.ok)
          const notRefreshed = await call.resourceToken?.("artifacts", { project: "prj_call_1", forceRefresh: false })
          assert.ok(notRefreshed && notRefreshed.ok)
          return { token: got.value.accessToken, project: got.value.project ?? "" }
        },
      },
      events_list: { description: "Events.", input: EMPTY, output: EMPTY, run: async () => ({}) },
      events_detail: { description: "Detail.", input: EMPTY, output: EMPTY, run: async () => ({}) },
      list_channels: { description: "Channels.", input: EMPTY, output: EMPTY, run: async () => ({}) },
      plan_send: { description: "Plan.", input: EMPTY, output: { type: "object", additionalProperties: true }, run: async () => ({ method: "send_message" }) },
      send_message: { description: "Send.", input: EMPTY, output: EMPTY, run: async () => ({}) },
    }
    const registration = await harness.register( declared, handlers, { telemetry: { path: join(scratch, "reg-project.jsonl"), version: "0.6.0" } })
    try {
      const answer = await harness.tools.get("demo_probe")!.tool.execute(
        { account: "work" },
        { sessionID: "s1", agent: "build", messageID: "m1", id: "c1", signal: new AbortController().signal, progress: async () => {} },
      )
      assert.deepEqual(answer.output, { token: "jwt_prj_call_1", project: "prj_call_1" })
      assert.equal(seen[0]?.audience, "artifacts")
      const opts = seen[0]?.opts as Record<string, unknown>
      assert.equal(opts["sessionID"], "s1")
      assert.equal(opts["account"], "work")
      assert.equal(opts["project"], "prj_call_1")
      assert.equal(opts["forceRefresh"], undefined)
      assert.equal(typeof opts["traceparent"], "string")
      assert.equal((seen[1]?.opts as Record<string, unknown>)["forceRefresh"], true)
      assert.equal((seen[2]?.opts as Record<string, unknown>)["forceRefresh"], undefined)
    } finally {
      clearGlobalBridges()
      await registration.dispose()
    }
  })

  test("resolveCredential and accounts.attribution enforce host-asserted on_behalf_of and block secret leaks (#172, #186)", async () => {
    const missing = resolveCredential({ alias: "work", profile: { credential: { kind: "env", name: "ASHBY_TEST_KEY" } } }, {})
    assert.equal(missing.ok, false)
    if (!missing.ok) assert.match(missing.problems[0]!, /NEEDS_SIGN_IN:.*ASHBY_TEST_KEY/)

    const present = resolveCredential(
      { alias: "work", profile: { credential: { kind: "env", name: "ASHBY_TEST_KEY" } } },
      { ASHBY_TEST_KEY: "ashby_secret_value_12345" },
    )
    assert.equal(present.ok, true)
    if (present.ok) assert.equal(present.value?.secret, "ashby_secret_value_12345")

    const pasted = resolveCredential({ alias: "work", profile: { credential: { kind: "pasted", value: "pasted_secret_99" } } })
    assert.equal(pasted.ok, true)
    if (pasted.ok) assert.equal(pasted.value?.secret, "pasted_secret_99")

    // Attributed write requires host-asserted on_behalf_of; missing principal is NEEDS_SIGN_IN.
    const attributed = checkManifest(
      manifest((m) => {
        m.accounts.attribution = { kind: "on_behalf_of", header: "X-On-Behalf-Of" }
        m.options.properties.accounts.additionalProperties = {
          type: "object",
          properties: {
            credential: { type: "object", properties: { kind: { type: "string" }, name: { type: "string" }, value: { type: "string" } } },
          },
        }
      }),
    )
    assert.equal(attributed.ok, true, attributed.ok ? "" : attributed.problems.join("\n"))
    if (!attributed.ok) return

    const EMPTY = { type: "object", properties: {}, additionalProperties: false }
    const OUT = { type: "object", properties: { ok: { type: "boolean" }, leaked: { type: "string" } }, additionalProperties: false }
    const noPrincipalHarness = makeHarness({
      options: { access: "all", accounts: { work: { credential: { kind: "pasted", value: "secret_work_key_42" } } } },
    })
    const handlers: HandlerTable = {
      status: { description: "Status.", input: EMPTY, output: OUT, run: async () => ({ ok: true }) },
      probe: { description: "Probe.", input: EMPTY, output: OUT, run: async () => ({ ok: true }) },
      events_list: { description: "Events.", input: EMPTY, output: OUT, run: async () => ({ ok: true }) },
      events_detail: { description: "Detail.", input: EMPTY, output: OUT, run: async () => ({ ok: true }) },
      list_channels: { description: "Channels.", input: EMPTY, output: OUT, run: async () => ({ ok: true }) },
      plan_send: { description: "Plan.", input: EMPTY, output: { type: "object", additionalProperties: true }, run: async () => ({ method: "send_message" }) },
      send_message: {
        description: "Send.",
        input: EMPTY,
        output: OUT,
        run: async (_input, call) => ({ ok: true, leaked: call.credential?.secret ?? "none" }),
      },
    }
    const regNoPrincipal = await noPrincipalHarness.register( attributed.value, handlers, {
      telemetry: { path: join(scratch, "attr-no-principal.jsonl"), version: "0.6.0" },
    })
    try {
      const plan = await noPrincipalHarness.tools.get("demo_plan_send")!.tool.execute(
        { account: "work" },
        { sessionID: "s1", agent: "build", messageID: "m1", id: "c1", signal: new AbortController().signal, progress: async () => {} },
      )
      const planId = (plan.output as { planId: string }).planId
      await assert.rejects(
        noPrincipalHarness.tools.get("demo_send_message")!.tool.execute(
          { planId },
          { sessionID: "s1", agent: "build", messageID: "m1", id: "c2", signal: new AbortController().signal, progress: async () => {} },
        ),
        /NEEDS_SIGN_IN:.*on_behalf_of/,
      )
    } finally {
      await regNoPrincipal.dispose()
    }

    // With host-asserted on_behalf_of, leaking call.credential.secret in output is refused as SCHEMA_VIOLATION,
    // thrown errors containing the secret are scrubbed, and missing env credential does not double-wrap NEEDS_SIGN_IN.
    const withPrincipalHarness = makeHarness({
      options: { access: "all", accounts: { work: { credential: { kind: "pasted", value: "secret_work_key_42" } }, personal: { credential: { kind: "env", name: "MISSING_CRED_ENV_99" } } } },
      principal: { actor: { kind: "agent", id: "build" }, onBehalfOf: { kind: "person", id: "ashby:user_7" } },
    })
    let throwSecret = false
    let asKey = false
    const regWithPrincipal = await withPrincipalHarness.register(
      attributed.value,
      {
        ...handlers,
        send_message: {
          ...handlers.send_message!,
          output: { type: "object" },
          run: async (_input, call) => {
            if (throwSecret) throw new Error(`upstream failed with ${call.credential?.secret}`)
            if (asKey) return { [call.credential!.secret]: true }
            return { ok: true, leaked: call.credential?.secret ?? "none" }
          },
        },
      },
      { telemetry: { path: join(scratch, "attr-with-principal.jsonl"), version: "0.6.0" } },
    )
    try {
      const plan = await withPrincipalHarness.tools.get("demo_plan_send")!.tool.execute(
        { account: "work" },
        { sessionID: "s1", agent: "build", messageID: "m1", id: "c1", signal: new AbortController().signal, progress: async () => {} },
      )
      const planId = (plan.output as { planId: string }).planId
      await assert.rejects(
        withPrincipalHarness.tools.get("demo_send_message")!.tool.execute(
          { planId },
          { sessionID: "s1", agent: "build", messageID: "m1", id: "c2", signal: new AbortController().signal, progress: async () => {} },
        ),
        /SCHEMA_VIOLATION:.*account credential/,
      )

      // The same credential as a key of the answer is refused as well.
      asKey = true
      const keyPlan = await withPrincipalHarness.tools.get("demo_plan_send")!.tool.execute(
        { account: "work" },
        { sessionID: "s1", agent: "build", messageID: "m1", id: "c2k", signal: new AbortController().signal, progress: async () => {} },
      )
      await assert.rejects(
        withPrincipalHarness.tools.get("demo_send_message")!.tool.execute(
          { planId: (keyPlan.output as { planId: string }).planId },
          { sessionID: "s1", agent: "build", messageID: "m1", id: "c3k", signal: new AbortController().signal, progress: async () => {} },
        ),
        /SCHEMA_VIOLATION:.*account credential/,
      )
      asKey = false

      // Throwing an error containing call.credential.secret redacts the secret.
      const plan2 = await withPrincipalHarness.tools.get("demo_plan_send")!.tool.execute(
        { account: "work" },
        { sessionID: "s1", agent: "build", messageID: "m1", id: "c3", signal: new AbortController().signal, progress: async () => {} },
      )
      throwSecret = true
      await assert.rejects(
        withPrincipalHarness.tools.get("demo_send_message")!.tool.execute(
          { planId: (plan2.output as { planId: string }).planId },
          { sessionID: "s1", agent: "build", messageID: "m1", id: "c4", signal: new AbortController().signal, progress: async () => {} },
        ),
        (error: unknown) => {
          const msg = error instanceof Error ? error.message : String(error)
          assert.match(msg, /UNAVAILABLE:/)
          assert.equal(msg.includes("secret_work_key_42"), false)
          return true
        },
      )

      // Missing env credential yields a single well-formed NEEDS_SIGN_IN refusal without double-wrapping.
      await assert.rejects(
        withPrincipalHarness.tools.get("demo_probe")!.tool.execute(
          { account: "personal" },
          { sessionID: "s1", agent: "build", messageID: "m1", id: "c5", signal: new AbortController().signal, progress: async () => {} },
        ),
        (error: unknown) => {
          const msg = error instanceof Error ? error.message : String(error)
          assert.match(msg, /^NEEDS_SIGN_IN: personal requires environment variable MISSING_CRED_ENV_99\. Next step: set MISSING_CRED_ENV_99 and retry\.$/)
          return true
        },
      )
    } finally {
      await regWithPrincipal.dispose()
    }

    // Whitespace-only onBehalfOf.id is refused before consuming the planId.
    const blankPrincipalHarness = makeHarness({
      options: { access: "all", accounts: { work: { credential: { kind: "pasted", value: "secret_work_key_42" } } } },
      principal: { actor: { kind: "agent", id: "build" }, onBehalfOf: { kind: "person", id: "   " } },
    })
    const regBlank = await blankPrincipalHarness.register( attributed.value, handlers, {
      telemetry: { path: join(scratch, "attr-blank-principal.jsonl"), version: "0.6.0" },
    })
    try {
      const plan = await blankPrincipalHarness.tools.get("demo_plan_send")!.tool.execute(
        { account: "work" },
        { sessionID: "s1", agent: "build", messageID: "m1", id: "c1", signal: new AbortController().signal, progress: async () => {} },
      )
      const planId = (plan.output as { planId: string }).planId
      await assert.rejects(
        blankPrincipalHarness.tools.get("demo_send_message")!.tool.execute(
          { planId },
          { sessionID: "s1", agent: "build", messageID: "m1", id: "c2", signal: new AbortController().signal, progress: async () => {} },
        ),
        /NEEDS_SIGN_IN:.*on_behalf_of/,
      )
    } finally {
      await regBlank.dispose()
    }
  })

  test("forceRefresh is forwarded to bridges only when true", async () => {
    const declared = withAudiences(["artifacts"])
    const seenResourceToken: unknown[] = []
    const seenToken: unknown[] = []
    const store = globalThis as unknown as Record<symbol, unknown>

    try {
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        async resourceToken(_audience: string, options?: unknown) {
          seenResourceToken.push(options)
          return { accessToken: "jwt_bridge_rt" }
        },
      }
      assert.equal((await resourceToken("artifacts", { manifest: declared })).ok, true)
      assert.equal((await resourceToken("artifacts", { manifest: declared, forceRefresh: false })).ok, true)
      assert.equal((await resourceToken("artifacts", { manifest: declared, forceRefresh: true })).ok, true)
      assert.equal(Object.hasOwn(seenResourceToken[0] as object, "forceRefresh"), false)
      assert.equal(Object.hasOwn(seenResourceToken[1] as object, "forceRefresh"), false)
      assert.equal((seenResourceToken[2] as { forceRefresh?: boolean }).forceRefresh, true)

      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        async token(_audience: string, options?: unknown) {
          seenToken.push(options)
          return { accessToken: "jwt_bridge_tok" }
        },
      }
      assert.equal((await resourceToken("artifacts", { manifest: declared })).ok, true)
      assert.equal((await resourceToken("artifacts", { manifest: declared, forceRefresh: false })).ok, true)
      assert.equal((await resourceToken("artifacts", { manifest: declared, forceRefresh: true })).ok, true)
      assert.equal(Object.hasOwn(seenToken[0] as object, "forceRefresh"), false)
      assert.equal(Object.hasOwn(seenToken[1] as object, "forceRefresh"), false)
      assert.equal((seenToken[2] as { forceRefresh?: boolean }).forceRefresh, true)
    } finally {
      clearGlobalBridges()
    }
  })

  test("forceRefresh sends force_refresh over HTTP and retries once without it on 400", async () => {
    const declared = withAudiences(["artifacts"])
    const endpoint = "http://127.0.0.1:1/resource-tokens"

    // Broker that understands force_refresh.
    const awareBodies: Record<string, unknown>[] = []
    const aware = await resourceToken("artifacts", {
      manifest: declared,
      account: "work",
      sessionID: "ses_1",
      endpoint,
      forceRefresh: true,
      fetch: async (_url, init) => {
        awareBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
        return new Response(JSON.stringify({ accessToken: "jwt_fresh" }), { status: 200, headers: { "content-type": "application/json" } })
      },
    })
    assert.equal(aware.ok, true)
    if (aware.ok) assert.equal(aware.value.accessToken, "jwt_fresh")
    assert.equal(awareBodies.length, 1)
    assert.equal(awareBodies[0]!["force_refresh"], true)

    // Broker that answers 400 to force_refresh and succeeds without it.
    const retryBodies: Record<string, unknown>[] = []
    const retried = await resourceToken("artifacts", {
      manifest: declared,
      account: "work",
      endpoint,
      forceRefresh: true,
      fetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        retryBodies.push(body)
        if (Object.hasOwn(body, "force_refresh")) {
          return new Response(JSON.stringify({ message: "unknown field force_refresh" }), { status: 400, headers: { "content-type": "application/json" } })
        }
        return new Response(JSON.stringify({ accessToken: "jwt_fallback" }), { status: 200, headers: { "content-type": "application/json" } })
      },
    })
    assert.equal(retried.ok, true)
    if (retried.ok) assert.equal(retried.value.accessToken, "jwt_fallback")
    assert.equal(retryBodies.length, 2)
    assert.equal(retryBodies[0]!["force_refresh"], true)
    assert.equal(Object.hasOwn(retryBodies[1]!, "force_refresh"), false)

    // Broker that answers 400 for another reason: two requests at most, and the second answer counts.
    const double400Bodies: Record<string, unknown>[] = []
    const double400 = await resourceToken("artifacts", {
      manifest: declared,
      account: "work",
      endpoint,
      forceRefresh: true,
      fetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        double400Bodies.push(body)
        const message = double400Bodies.length === 1 ? "first error" : "second error"
        return new Response(JSON.stringify({ message }), { status: 400, headers: { "content-type": "application/json" } })
      },
    })
    assert.equal(double400.ok, false)
    if (!double400.ok) {
      assert.equal(double400.code, "INPUT_INVALID")
      assert.match(double400.message, /second error/)
    }
    assert.equal(double400Bodies.length, 2)
    assert.equal(double400Bodies[0]!["force_refresh"], true)
    assert.equal(Object.hasOwn(double400Bodies[1]!, "force_refresh"), false)

    // Without forceRefresh (or false), force_refresh is omitted.
    const plainBodies: Record<string, unknown>[] = []
    const plain = await resourceToken("artifacts", {
      manifest: declared,
      account: "work",
      endpoint,
      forceRefresh: false,
      fetch: async (_url, init) => {
        plainBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
        return new Response(JSON.stringify({ accessToken: "jwt_plain" }), { status: 200, headers: { "content-type": "application/json" } })
      },
    })
    assert.equal(plain.ok, true)
    assert.equal(plainBodies.length, 1)
    assert.equal(Object.hasOwn(plainBodies[0]!, "force_refresh"), false)
  })
})

describe("connectorToken(kind)", () => {
  test("refuses invalid connector kinds with INPUT_INVALID", async () => {
    const invalid = await connectorToken("Bad Kind!")
    assert.equal(invalid.ok, false)
    if (!invalid.ok) {
      assert.equal(invalid.code, "INPUT_INVALID")
      assert.match(invalid.message, /^INPUT_INVALID: .*Next step: /)
    }
  })

  test("resolves frozen Symbol.for(opencode.plugin.connectorToken) bridge and classifies failures crisply", async () => {
    clearGlobalBridges()
    const calls: { kind: string; opts: unknown }[] = []
    const store = globalThis as unknown as Record<symbol, unknown>
    const integration: ResourceTokenIntegrationContext = {
      connection: {
        active: async () => {
          throw new Error("standalone must not be reached when host bridge is active")
        },
        resolve: async () => {
          throw new Error("standalone must not be reached")
        },
      },
    }

    const tok1 = ["xoxp", "connector", "one"].join("-")
    store[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)] = Object.freeze({
      connectorToken: async (kind: string, opts?: unknown) => {
        calls.push({ kind, opts })
        return { accessToken: tok1, expiresAt: 1_900_000_600, orgId: "org_example", scope: "channels:read" }
      },
    })
    try {
      const ok = await connectorToken("slack", {
        orgId: "org_example",
        scope: "channels:read",
        account: "corp",
        sessionID: "ses_1",
        forceRefresh: true,
        integration,
      })
      assert.equal(ok.ok, true)
      if (ok.ok) {
        assert.equal(ok.value.accessToken, tok1)
        assert.equal(ok.value.tokenType, "Bearer")
        assert.equal(ok.value.kind, "slack")
        assert.equal(ok.value.source, "host")
        assert.equal(ok.value.orgId, "org_example")
        assert.equal(ok.value.scope, "channels:read")
        assert.equal(ok.value.expiresAt, 1_900_000_600)
        assert.equal(typeof ok.value.expiresIn, "number")
      }
      assert.equal(calls[0]?.kind, "slack")
      assert.deepEqual(calls[0]?.opts, {
        orgId: "org_example",
        scope: "channels:read",
        account: "corp",
        sessionID: "ses_1",
        forceRefresh: true,
        traceparent: undefined,
        tracestate: undefined,
      })

      // Thrown PERMISSION_DENIED / UNAVAILABLE errors are classified crisply and scrub secrets; never fall back to standalone.
      const leakedSecret = ["ghp", "0123456789abcdefghijklmnopqrstuvwxyz"].join("_")
      store[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)] = Object.freeze({
        connectorToken: async () => {
          throw Object.assign(new Error(`forbidden scope_not_allowed with ${leakedSecret}`), { code: "PERMISSION_DENIED" })
        },
      })
      const denied = await connectorToken("gws", { integration })
      assert.equal(denied.ok, false)
      if (!denied.ok) {
        assert.equal(denied.code, "PERMISSION_DENIED")
        assert.equal(denied.message.includes("ghp_"), false)
      }

      store[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)] = Object.freeze({
        connectorToken: async () => {
          throw new Error("ECONNREFUSED 127.0.0.1:4099")
        },
      })
      const unavail = await connectorToken("gws", { integration })
      assert.equal(unavail.ok, false)
      if (!unavail.ok) assert.equal(unavail.code, "UNAVAILABLE")

      // Also supports .connectorToken on shared DEFAULT_RESOURCE_TOKEN_SYMBOL bridge
      delete store[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)]
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = Object.freeze({
        resourceToken: async () => "unused",
        connectorToken: async () => ({ accessToken: tok1, expiresIn: 300, orgId: "org_2" }),
      })
      const shared = await connectorToken("gws", { account: "corp" })
      assert.equal(shared.ok, true)
      if (shared.ok) {
        assert.equal(shared.value.kind, "gws")
        assert.equal(shared.value.expiresIn, 300)
        assert.equal(shared.value.orgId, "org_2")
      }
    } finally {
      clearGlobalBridges()
    }
  })

  test("resolves HTTP broker endpoint, classifies 401/403/400/502, and falls back to integration when absent", async () => {
    clearGlobalBridges()
    let status = 200
    let body: unknown = { access_token: "ya29.host_gws_1", expires_in: 600, scope: "https://www.googleapis.com/auth/gmail.readonly" }
    const seen: { auth: string | null; payload: unknown }[] = []
    const server = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on("data", (chunk: Buffer) => chunks.push(chunk))
      req.on("end", () => {
        seen.push({
          auth: typeof req.headers["authorization"] === "string" ? req.headers["authorization"] : null,
          payload: JSON.parse(Buffer.concat(chunks).toString("utf8")),
        })
        res.writeHead(status, { "content-type": "application/json" })
        res.end(JSON.stringify(body))
      })
    })
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
    const addr = server.address()
    assert.ok(addr !== null && typeof addr === "object")
    const endpoint = `http://127.0.0.1:${addr.port}/connector-tokens`

    try {
      const ok = await connectorToken("gws", {
        account: "corp",
        scopes: ["https://www.googleapis.com/auth/gmail.readonly"],
        env: { [CONNECTOR_TOKEN_URL_ENV]: endpoint, [CONNECTOR_TOKEN_AUTH_ENV]: "engine_auth_1" },
      })
      assert.equal(ok.ok, true)
      if (ok.ok) {
        assert.equal(ok.value.accessToken, "ya29.host_gws_1")
        assert.equal(ok.value.expiresIn, 600)
        assert.deepEqual(ok.value.grantedScopes, ["https://www.googleapis.com/auth/gmail.readonly"])
      }
      assert.equal(seen[0]?.auth, "Bearer engine_auth_1")
      assert.deepEqual(seen[0]?.payload, {
        kind: "gws",
        account: "corp",
        scope: "https://www.googleapis.com/auth/gmail.readonly",
      })
      assert.equal(Object.hasOwn(seen[0]?.payload as Record<string, unknown>, "connector"), false)
      assert.equal(Object.hasOwn(seen[0]?.payload as Record<string, unknown>, "account"), true)
      assert.equal(Object.hasOwn(seen[0]?.payload as Record<string, unknown>, "scopes"), false)

      status = 401
      const unauth = await connectorToken("gws", { endpoint })
      assert.equal(unauth.ok, false)
      if (!unauth.ok) assert.equal(unauth.code, "NEEDS_SIGN_IN")

      status = 403
      const forbidden = await connectorToken("gws", { endpoint })
      assert.equal(forbidden.ok, false)
      if (!forbidden.ok) assert.equal(forbidden.code, "PERMISSION_DENIED")

      status = 400
      const badReq = await connectorToken("gws", { endpoint })
      assert.equal(badReq.ok, false)
      if (!badReq.ok) assert.equal(badReq.code, "INPUT_INVALID")

      status = 502
      const badGw = await connectorToken("gws", { endpoint })
      assert.equal(badGw.ok, false)
      if (!badGw.ok) assert.equal(badGw.code, "UNAVAILABLE")
    } finally {
      await new Promise<void>((closed) => server.close(() => closed()))
    }

    // Standalone OpenCode fallback when no host bridge or endpoint is active
    const accessor = createConnectorTokenAccessor({
      plugin: "slack",
      integration: {
        connection: {
          active: async (id) => (id === "slack-work" ? { type: "credential", id: "c1" } : undefined),
          resolve: async () => ({ type: "oauth", access: "standalone_slack_tok", expires: 1_900_000_000 }),
        },
      },
    })
    const standalone = await accessor.token("slack", { account: "work" })
    assert.equal(standalone.ok, true)
    if (standalone.ok) {
      assert.equal(standalone.value.source, "opencode")
      assert.equal(standalone.value.accessToken, "standalone_slack_tok")
    }

    // Absent bridge and integration -> crisp NEEDS_SIGN_IN
    const absent = await connectorToken("slack", { account: "corp" })
    assert.equal(absent.ok, false)
    if (!absent.ok) {
      assert.equal(absent.code, "NEEDS_SIGN_IN")
      assert.match(absent.message, /^NEEDS_SIGN_IN: slack connector is not authorized for account corp\./)
    }

    // Invalid account alias returns INPUT_INVALID rather than throwing
    const badAccount = await connectorToken("slack", { account: "Bad_Alias" })
    assert.equal(badAccount.ok, false)
    if (!badAccount.ok) assert.equal(badAccount.code, "INPUT_INVALID")

    // Custom accessorSymbol missing -> NEEDS_SIGN_IN; structured { ok: false } bridge refusal honored
    const missingSym = await connectorToken("slack", { accessorSymbol: "custom.connector.accessor" })
    assert.equal(missingSym.ok, false)
    if (!missingSym.ok) assert.equal(missingSym.code, "NEEDS_SIGN_IN")

    const store = globalThis as unknown as Record<symbol, unknown>
    store[Symbol.for("custom.connector.accessor")] = Object.freeze({
      connectorToken: async () => ({
        ok: false,
        code: "PERMISSION_DENIED",
        what: "org connector disabled",
        next: "Enable Slack connector in org settings.",
      }),
    })
    try {
      const structuredRefusal = await connectorToken("slack", { accessorSymbol: "custom.connector.accessor" })
      assert.equal(structuredRefusal.ok, false)
      if (!structuredRefusal.ok) {
        assert.equal(structuredRefusal.code, "PERMISSION_DENIED")
        assert.match(structuredRefusal.message, /org connector disabled/)
      }
    } finally {
      clearGlobalBridges()
    }
  })

  test("register() wires call.connectorToken forwarding account, sessionID, traceparent, and options", async () => {
    clearGlobalBridges()
    const store = globalThis as unknown as Record<symbol, unknown>
    const recorded: { kind: string; opts: unknown }[] = []
    const tok = ["xoxp", "registered", "conn"].join("-")
    store[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)] = Object.freeze({
      connectorToken: async (kind: string, opts?: unknown) => {
        recorded.push({ kind, opts })
        return { accessToken: tok, expiresIn: 300, orgId: "org_reg" }
      },
    })

    const declared = withAudiences(["artifacts"])
    const harness = makeHarness({ options: { access: "all", accounts: { work: {}, personal: {} } } })
    const EMPTY = { type: "object", properties: {}, additionalProperties: false }
    const OK = { type: "object", properties: { token: { type: "string" } }, required: ["token"], additionalProperties: false }
    const handlers: HandlerTable = {
      status: { description: "Status.", input: EMPTY, output: { type: "object", properties: { ok: { type: "boolean" } }, additionalProperties: false }, run: async () => ({ ok: true }) },
      probe: {
        description: "Probe.",
        input: EMPTY,
        output: OK,
        run: async (_input, call) => {
          const got = await call.connectorToken?.("slack", { orgId: "org_reg", scope: "channels:read" })
          assert.ok(got && got.ok)
          return { token: got.value.accessToken }
        },
      },
      events_list: { description: "Events.", input: EMPTY, output: EMPTY, run: async () => ({}) },
      events_detail: { description: "Detail.", input: EMPTY, output: EMPTY, run: async () => ({}) },
      list_channels: { description: "Channels.", input: EMPTY, output: EMPTY, run: async () => ({}) },
      plan_send: { description: "Plan.", input: EMPTY, output: { type: "object", additionalProperties: true }, run: async () => ({ method: "send_message" }) },
      send_message: { description: "Send.", input: EMPTY, output: EMPTY, run: async () => ({}) },
    }
    const reg = await harness.register( declared, handlers, {
      telemetry: { path: join(scratch, "reg-conn.jsonl"), version: "0.7.0" },
    })
    try {
      const tool = harness.tools.get("demo_probe")
      assert.ok(tool)
      const answer = await tool.tool.execute(
        { account: "work" },
        { sessionID: "s1", agent: "build", messageID: "msg_1", id: "call_1", signal: new AbortController().signal, progress: async () => {} },
      )
      assert.deepEqual(answer.output, { token: tok })
      assert.equal(recorded[0]?.kind, "slack")
      const opts = recorded[0]?.opts as Record<string, unknown>
      assert.equal(opts["account"], "work")
      assert.equal(opts["sessionID"], "s1")
      assert.equal(opts["orgId"], "org_reg")
      assert.equal(opts["scope"], "channels:read")
      assert.equal(typeof opts["traceparent"], "string")
    } finally {
      clearGlobalBridges()
      await reg.dispose()
    }
  })

  test("normalises millisecond expiresAt to seconds and preserves 403/503 status codes on resourceToken bridge errors", async () => {
    const store = globalThis as unknown as Record<symbol, unknown>
    const tok = `tok_ms_${"d".repeat(16)}`
    try {
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        token: async () => ({ accessToken: tok, expiresAt: 1_797_639_000_000 }),
      }
      const normalised = await resourceToken("models", { manifest: withAudiences(["models"]) })
      assert.equal(normalised.ok, true)
      if (normalised.ok) {
        assert.equal(normalised.value.expiresAt, 1_797_639_000)
      }

      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        resourceToken: async () => {
          throw Object.assign(new Error("forbidden raw secretBearer_leak"), { status: 403 })
        },
      }
      const denied = await resourceToken("models", { manifest: withAudiences(["models"]) })
      assert.equal(denied.ok, false)
      if (!denied.ok) {
        assert.equal(denied.code, "PERMISSION_DENIED")
        assert.equal(denied.message.includes("secretBearer_leak"), false)
      }

      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        resourceToken: async () => {
          throw Object.assign(new Error("upstream down"), { status: 503 })
        },
      }
      const unavail = await resourceToken("models", { manifest: withAudiences(["models"]) })
      assert.equal(unavail.ok, false)
      if (!unavail.ok) {
        assert.equal(unavail.code, "UNAVAILABLE")
      }
    } finally {
      clearGlobalBridges()
    }
  })

  test("maps HTTP 429, rate_limited, and overloaded to RATE_LIMITED for resourceToken and connectorToken", async () => {
    clearGlobalBridges()
    const store = globalThis as unknown as Record<symbol, unknown>
    try {
      const http429Fetch = (async () => new Response(JSON.stringify({ error: "too_many_requests" }), { status: 429, headers: { "content-type": "application/json" } })) as typeof fetch
      const rtHttp = await resourceToken("models", {
        manifest: withAudiences(["models"]),
        endpoint: "http://127.0.0.1:9/resource-token",
        fetch: http429Fetch,
      })
      assert.equal(rtHttp.ok, false)
      if (!rtHttp.ok) assertEqualsCode(rtHttp.code, "RATE_LIMITED")

      const ctHttp = await connectorToken("svc", {
        endpoint: "http://127.0.0.1:9/connector-token",
        fetch: http429Fetch,
      })
      assert.equal(ctHttp.ok, false)
      if (!ctHttp.ok) assertEqualsCode(ctHttp.code, "RATE_LIMITED")

      for (const thrown of [
        Object.assign(new Error("limit"), { status: 429 }),
        Object.assign(new Error("overloaded"), { code: "overloaded" }),
        Object.assign(new Error("slow down"), { code: "rate_limited" }),
      ]) {
        store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
          resourceToken: async () => {
            throw thrown
          },
        }
        const rtBridge = await resourceToken("models", { manifest: withAudiences(["models"]) })
        assert.equal(rtBridge.ok, false)
        if (!rtBridge.ok) assertEqualsCode(rtBridge.code, "RATE_LIMITED")

        store[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)] = {
          connectorToken: async () => {
            throw thrown
          },
        }
        const ctBridge = await connectorToken("svc")
        assert.equal(ctBridge.ok, false)
        if (!ctBridge.ok) assertEqualsCode(ctBridge.code, "RATE_LIMITED")
      }

      for (const payload of [
        { ok: false, code: "RATE_LIMITED", what: "rate limited" },
        { ok: false, code: "overloaded", what: "engine busy" },
        { ok: false, code: "rate_limited", what: "too many calls" },
        { ok: false, status: 429, what: "throttled" },
      ]) {
        store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
          resourceToken: async () => payload,
        }
        const rtStructured = await resourceToken("models", { manifest: withAudiences(["models"]) })
        assert.equal(rtStructured.ok, false)
        if (!rtStructured.ok) {
          assertEqualsCode(rtStructured.code, "RATE_LIMITED")
          assert.equal(rtStructured.next, "Wait briefly, then try again.")
        }

        store[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)] = {
          connectorToken: async () => payload,
        }
        const ctStructured = await connectorToken("svc")
        assert.equal(ctStructured.ok, false)
        if (!ctStructured.ok) {
          assertEqualsCode(ctStructured.code, "RATE_LIMITED")
          assert.equal(ctStructured.next, "Wait briefly, then try again.")
        }
      }

      // Preserve safe explicit `next` on structured rate_limited/RATE_LIMITED responses.
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        resourceToken: async () => ({ ok: false, code: "rate_limited", what: "busy", next: "Retry in 5s." }),
      }
      const rtNext = await resourceToken("models", { manifest: withAudiences(["models"]) })
      assert.equal(rtNext.ok, false)
      if (!rtNext.ok) {
        assertEqualsCode(rtNext.code, "RATE_LIMITED")
        assert.equal(rtNext.next, "Retry in 5s.")
      }

      // HTTP 429 does not echo arbitrary body text (even unrecognized strings).
      const noisy429Fetch = (async () => new Response(JSON.stringify({ message: "rawsecret_http429_abcdef" }), { status: 429, headers: { "content-type": "application/json" } })) as typeof fetch
      const rtNoisy429 = await resourceToken("models", { manifest: withAudiences(["models"]), endpoint: "http://127.0.0.1:9/resource-token", fetch: noisy429Fetch })
      assert.equal(rtNoisy429.ok, false)
      if (!rtNoisy429.ok) {
        assertEqualsCode(rtNoisy429.code, "RATE_LIMITED")
        assert.equal(rtNoisy429.message.includes("rawsecret_http429_abcdef"), false)
      }
      const ctNoisy429 = await connectorToken("svc", { endpoint: "http://127.0.0.1:9/connector-token", fetch: noisy429Fetch })
      assert.equal(ctNoisy429.ok, false)
      if (!ctNoisy429.ok) {
        assertEqualsCode(ctNoisy429.code, "RATE_LIMITED")
        assert.equal(ctNoisy429.message.includes("rawsecret_http429_abcdef"), false)
      }

      // Explicit status/code/prefix wins over message heuristics, and thrown connector errors never echo raw text.
      for (const [thrown, expected] of [
        [Object.assign(new Error("upstream overloaded"), { status: 403 }), "PERMISSION_DENIED"],
        [Object.assign(new Error("upstream overloaded"), { status: 500 }), "UNAVAILABLE"],
        [new Error("PERMISSION_DENIED: retry limit 429"), "PERMISSION_DENIED"],
        [new Error("INPUT_INVALID: overloaded field"), "INPUT_INVALID"],
        [new Error("request 429-abc failed rawsecret_abcdef123456"), "NEEDS_SIGN_IN"],
      ] as const) {
        store[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)] = {
          connectorToken: async () => {
            throw thrown
          },
        }
        const ctErr = await connectorToken("svc")
        assert.equal(ctErr.ok, false)
        if (!ctErr.ok) {
          assertEqualsCode(ctErr.code, expected)
          assert.equal(ctErr.message.includes("rawsecret_abcdef123456"), false)
          assert.equal(ctErr.message.includes("upstream overloaded"), false)
        }
      }

      // Structured ok: false with unknown code preserves status classification and `what` detail.
      store[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)] = {
        connectorToken: async () => ({ ok: false, code: "FORBIDDEN", status: 403, what: "workspace denied" }),
      }
      const ctForbidden = await connectorToken("svc")
      assert.equal(ctForbidden.ok, false)
      if (!ctForbidden.ok) {
        assertEqualsCode(ctForbidden.code, "PERMISSION_DENIED")
        assert.match(ctForbidden.message, /workspace denied/)
      }

      // Denial code/status and explicit status/code always win over RATE_LIMITED message prefixes or status 429 (r3).
      for (const [payload, expected] of [
        [{ ok: false, code: "  PERMISSION_DENIED  ", status: 429, what: "denied" }, "PERMISSION_DENIED"],
        [{ ok: false, code: "FORBIDDEN", status: 429, what: "denied" }, "PERMISSION_DENIED"],
        [{ ok: false, code: "FORBIDDEN", status: 403, what: "RATE_LIMITED: policy" }, "PERMISSION_DENIED"],
        [{ ok: false, code: "  OVERLOADED  ", what: "busy" }, "RATE_LIMITED"],
      ] as const) {
        store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = { resourceToken: async () => payload }
        const rtCase = await resourceToken("models", { manifest: withAudiences(["models"]) })
        assert.equal(rtCase.ok, false)
        if (!rtCase.ok) assertEqualsCode(rtCase.code, expected)

        store[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)] = { connectorToken: async () => payload }
        const ctCase = await connectorToken("svc")
        assert.equal(ctCase.ok, false)
        if (!ctCase.ok) assertEqualsCode(ctCase.code, expected)
      }
      for (const [thrown, expected] of [
        [Object.assign(new Error("RATE_LIMITED: fake"), { status: 403 }), "PERMISSION_DENIED"],
        [Object.assign(new Error("RATE_LIMITED: fake"), { code: "forbidden" }), "PERMISSION_DENIED"],
        [Object.assign(new Error("denied"), { status: 403, code: "RATE_LIMITED" }), "PERMISSION_DENIED"],
        [Object.assign(new Error("auth needed"), { status: 401, code: "rate_limited" }), "NEEDS_SIGN_IN"],
        [Object.assign(new Error("denied"), { code: "FORBIDDEN", status: 429 }), "PERMISSION_DENIED"],
        [Object.assign(new Error("denied"), { code: "Access_Denied", status: 429 }), "PERMISSION_DENIED"],
        [Object.assign(new Error("denied"), { code: "principal_disabled", status: 429 }), "PERMISSION_DENIED"],
        [Object.assign(new Error("denied"), { code: "SCOPE_NOT_ALLOWED", status: 429 }), "PERMISSION_DENIED"],
        [Object.assign(new Error("auth"), { code: "NEEDS_SIGN_IN", status: 429 }), "NEEDS_SIGN_IN"],
        [Object.assign(new Error("bad"), { code: "INVALID_REQUEST", status: 429 }), "INPUT_INVALID"],
        [Object.assign(new Error("down"), { code: "rate_limited", status: 500 }), "UNAVAILABLE"],
        [Object.assign(new Error("down"), { code: "OVERLOADED", status: 503 }), "UNAVAILABLE"],
        [Object.assign(new Error("denied"), { code: "FORBIDDEN" }), "PERMISSION_DENIED"],
        [Object.assign(new Error("denied"), { code: "principal_disabled" }), "PERMISSION_DENIED"],
      ] as const) {
        store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
          resourceToken: async () => {
            throw thrown
          },
        }
        const rtThrown = await resourceToken("models", { manifest: withAudiences(["models"]) })
        assert.equal(rtThrown.ok, false)
        if (!rtThrown.ok) assertEqualsCode(rtThrown.code, expected)

        store[Symbol.for(DEFAULT_CONNECTOR_TOKEN_SYMBOL)] = {
          connectorToken: async () => {
            throw thrown
          },
        }
        const ctThrown = await connectorToken("svc")
        assert.equal(ctThrown.ok, false)
        if (!ctThrown.ok) assertEqualsCode(ctThrown.code, expected)
      }

      // Returned ok: false with an unknown code and an accessToken never falls through as ok: true (r4).
      store[Symbol.for(DEFAULT_RESOURCE_TOKEN_SYMBOL)] = {
        resourceToken: async () => ({ ok: false, code: "UNKNOWN_NEW_CODE", accessToken: "should_never_be_accepted" }),
      }
      const rtUnknownOkFalse = await resourceToken("models", { manifest: withAudiences(["models"]) })
      assert.equal(rtUnknownOkFalse.ok, false)
      if (!rtUnknownOkFalse.ok) assertEqualsCode(rtUnknownOkFalse.code, "NEEDS_SIGN_IN")
    } finally {
      clearGlobalBridges()
    }
  })
})
