/**
 * The sign-in client over OpenCode's own routes (`/api/integration`, contract §5 and §15).
 *
 * OpenCode keeps every sign-in state: this module lists an integration's methods, starts an attempt, reads its status,
 * submits a code and cancels it. It never calls `/complete` to finish an `auto` attempt: that call races a pending
 * attempt and answers 500 (2.2.5 through 2.4.5), and it answers 204 even for a failed attempt. An `auto` attempt is
 * settled by its status; a `code` or pasted redirect is submitted with its code and then read to its status.
 */
import { traceHeaders } from "../telemetry/subject.ts"
import { deviceCode, orderMethods, signInMethod } from "./methods.ts"
import type {
  SignInAttempt,
  SignInClient,
  SignInFailure,
  SignInMethod,
  SignInOptions,
  SignInReason,
  SignInResult,
  SignInStart,
  SignInStartRequest,
  SignInWaitOptions,
} from "./types.ts"

const plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const DEFAULT_INTERVAL_MS = 500
const DEFAULT_ATTEMPT_MS = 10 * 60 * 1000
const MAX_MESSAGE = 500

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** One line of text from OpenCode or a provider, safe to show: no control characters and no more than 500 characters. */
function safeText(value: string): string {
  const line = value.replace(/[\u0000-\u001f\u007f]+/gu, " ").replace(/\s+/gu, " ").trim()
  return line.length <= MAX_MESSAGE ? line : `${line.slice(0, MAX_MESSAGE - 1)}…`
}

/** The message OpenCode put in an error body, when it put one there. */
function messageOf(body: unknown): string | undefined {
  if (typeof body === "string" && body.trim() !== "") return safeText(body)
  if (!plain(body)) return undefined
  if (typeof body["message"] === "string" && body["message"].trim() !== "") return safeText(body["message"])
  if (plain(body["error"]) && typeof body["error"]["message"] === "string" && body["error"]["message"].trim() !== "") {
    return safeText(body["error"]["message"])
  }
  if (typeof body["_tag"] === "string" && body["_tag"] !== "") return safeText(body["_tag"])
  return undefined
}

/** A failure in one form. `NEEDS_SIGN_IN` is a contract code; the other reasons are the client's own. */
function failure(reason: SignInReason, what: string, next: string): SignInFailure {
  const sentence = what.replace(/[.\s]+$/u, "")
  return { ok: false, reason, message: `${reason}: ${sentence}. Next step: ${next}`, next }
}

/** A refusal OpenCode answered with, or a malformed answer from it. */
function refused(what: string, next: string): SignInFailure {
  return failure("refused", what, next)
}

/** The answer to one HTTP request: a status and the parsed body, or a refusal the client can return. */
type Answer = { readonly status: number; readonly body: unknown } | { readonly refused: SignInFailure }

/** The URL of one route, with the location query OpenCode uses. */
function endpoint(options: SignInOptions, path: string): string {
  const base = options.url.replace(/\/+$/u, "")
  try {
    const url = new URL(`${base}${path}`)
    if (options.directory !== undefined) url.searchParams.set("location[directory]", options.directory)
    return url.toString()
  } catch {
    // An address that is not a URL still reaches `fetch`, which reports one refusal like any other unreachable server.
    return `${base}${path}`
  }
}

/** Read `data` from OpenCode's `{ location, data }` envelope, or undefined when the answer is not that shape. */
function dataOf(body: unknown): unknown {
  return plain(body) && "data" in body ? body["data"] : undefined
}

/** One call, with an AbortSignal, and its body parsed when there is one. */
async function ask(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
): Promise<Answer> {
  if (signal?.aborted === true) return { refused: failure("cancelled", "the sign-in was cancelled", "Start the sign-in again.") }
  let response: Response
  try {
    response = await fetchImpl(url, { ...init, ...(signal === undefined ? {} : { signal }) })
  } catch (error) {
    if (signal?.aborted) return { refused: failure("cancelled", "the sign-in was cancelled", "Start the sign-in again.") }
    const detail = error instanceof Error ? safeText(error.message) : ""
    return {
      refused: refused(
        detail === "" ? "OpenCode could not be reached" : `OpenCode could not be reached: ${detail}`,
        "Check that OpenCode is running and that its address is right, then try again.",
      ),
    }
  }
  const text = await response.text().catch(() => "")
  let body: unknown = undefined
  if (text !== "") {
    try {
      body = JSON.parse(text) as unknown
    } catch {
      body = text
    }
  }
  return { status: response.status, body }
}

/** A successful answer's `data`, or a refusal because the answer was not shaped as OpenCode's routes promise. */
function readData(answer: Answer): { readonly data: unknown } | { readonly refused: SignInFailure } {
  if ("refused" in answer) return answer
  if (answer.status < 200 || answer.status >= 300) {
    const said = messageOf(answer.body)
    return {
      refused: refused(
        said === undefined ? `OpenCode answered ${answer.status}` : `OpenCode answered ${answer.status}: ${said}`,
        answer.status === 404
          ? "Install or enable the plugin that owns this integration, then sign in again."
          : "Read OpenCode's log for the sign-in, then try again.",
      ),
    }
  }
  const data = dataOf(answer.body)
  if (data === undefined) {
    return {
      refused: refused(
        "OpenCode answered without a data envelope",
        "Check that this is an OpenCode 2.4.5 server, then try again.",
      ),
    }
  }
  return { data }
}

/** An attempt's answers as OpenCode's `time` gives them, or the default lifetime when it gives none. */
function timesOf(value: unknown, now: number): { readonly createdAt: number; readonly expiresAt: number } {
  if (!plain(value)) return { createdAt: now, expiresAt: now + DEFAULT_ATTEMPT_MS }
  const created = value["created"]
  const expires = value["expires"]
  const createdAt = typeof created === "number" && Number.isFinite(created) ? created : now
  const expiresAt = typeof expires === "number" && Number.isFinite(expires) ? expires : createdAt + DEFAULT_ATTEMPT_MS
  return { createdAt, expiresAt }
}

/** The `user_code` an attempt's URL carries, when its page names one. */
function deviceCodeOf(url: string, instructions: string): string | undefined {
  try {
    const code = new URL(url).searchParams.get("user_code")
    if (code !== null && code.trim() !== "") return code.trim()
  } catch {
    // A URL that does not parse is still shown as OpenCode gave it; only its code is missing.
  }
  return deviceCode(instructions)
}

/** One attempt from OpenCode's start answer, or undefined when the answer is malformed. */
function attemptOf(value: unknown, integration: string, now: number): SignInAttempt | undefined {
  if (!plain(value)) return undefined
  const attemptID = value["attemptID"]
  const url = value["url"]
  const instructions = value["instructions"]
  const mode = value["mode"]
  if (typeof attemptID !== "string" || attemptID === "") return undefined
  if (typeof url !== "string") return undefined
  if (typeof instructions !== "string") return undefined
  if (mode !== "auto" && mode !== "code") return undefined
  const times = timesOf(value["time"], now)
  const device = deviceCodeOf(url, instructions)
  return {
    integration,
    attemptID,
    url,
    instructions,
    mode,
    paste: value["paste"] === true,
    createdAt: times.createdAt,
    expiresAt: times.expiresAt,
    ...(device === undefined ? {} : { deviceCode: device }),
  }
}

/**
 * The status of one attempt as this client reads it: `pending`, `complete`, `failed` with a message, `expired`, or a
 * refusal for an answer that is not one of those.
 */
type AttemptStatus =
  | { readonly status: "pending" }
  | { readonly status: "complete" }
  | { readonly status: "expired" }
  | { readonly status: "missing" }
  | { readonly status: "failed"; readonly message: string }
  | { readonly status: "refused"; readonly failure: SignInFailure }

async function statusOf(
  fetchImpl: typeof fetch,
  options: SignInOptions,
  attempt: SignInAttempt,
  signal: AbortSignal | undefined,
): Promise<AttemptStatus> {
  const answered = await ask(
    fetchImpl,
    endpoint(options, `/api/integration/${encodeURIComponent(attempt.integration)}/connect/oauth/${encodeURIComponent(attempt.attemptID)}`),
    { method: "GET" },
    signal,
  )
  if ("refused" in answered) return { status: "refused", failure: answered.refused }
  if (answered.status === 404) return { status: "missing" }
  if (answered.status < 200 || answered.status >= 300) {
    const said = messageOf(answered.body)
    return {
      status: "refused",
      failure: refused(
        said === undefined ? `OpenCode answered ${answered.status}` : `OpenCode answered ${answered.status}: ${said}`,
        "Read OpenCode's log for the sign-in, then try again.",
      ),
    }
  }
  const data = dataOf(answered.body)
  if (!plain(data)) {
    return {
      status: "refused",
      failure: refused("OpenCode answered the attempt with no status", "Update OpenCode or report this answer."),
    }
  }
  const status = data["status"]
  if (status === "pending") return { status }
  if (status === "complete") return { status }
  if (status === "expired") return { status }
  if (status === "failed") {
    const said = data["message"]
    return {
      status: "failed",
      message: typeof said === "string" && said.trim() !== "" ? safeText(said) : "OpenCode marked the sign-in failed",
    }
  }
  return {
    status: "refused",
    failure: refused("OpenCode answered an attempt status this client does not know", "Update OpenCode or report this answer."),
  }
}

/** The failure an attempt's terminal status is. */
function stopped(status: { readonly status: "failed"; readonly message: string } | { readonly status: "expired" }): SignInFailure {
  if (status.status === "expired") {
    return failure("expired", "the sign-in attempt expired", "Start the sign-in again.")
  }
  return failure("refused", status.message, "Read OpenCode's log for the sign-in, then try again.")
}

/**
 * The five-call client. `options.url` is the OpenCode server; `options.directory` names the folder whose engine answers.
 */
export function createSignIn(options: SignInOptions): SignInClient {
  const rawFetch = options.fetch ?? globalThis.fetch
  const trace = traceHeaders(options)
  const fetchImpl: typeof fetch =
    Object.keys(trace).length === 0
      ? rawFetch
      : (input, init) => {
          const headers = new Headers(init?.headers)
          if (trace["traceparent"] !== undefined && !headers.has("traceparent")) headers.set("traceparent", trace["traceparent"])
          if (trace["tracestate"] !== undefined && !headers.has("tracestate")) headers.set("tracestate", trace["tracestate"])
          return rawFetch(input, { ...init, headers })
        }
  const interval = options.intervalMs ?? DEFAULT_INTERVAL_MS
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? defaultSleep

  const cancel = async (attempt: SignInAttempt, signal: AbortSignal | undefined): Promise<SignInResult<undefined>> => {
    const answered = await ask(
      fetchImpl,
      endpoint(options, `/api/integration/${encodeURIComponent(attempt.integration)}/connect/oauth/${encodeURIComponent(attempt.attemptID)}`),
      { method: "DELETE" },
      signal,
    )
    if ("refused" in answered) return answered.refused
    if (answered.status === 404 || (answered.status >= 200 && answered.status < 300)) return { ok: true, value: undefined }
    const said = messageOf(answered.body)
    return refused(
      said === undefined ? `OpenCode answered ${answered.status} when the attempt was cancelled` : `OpenCode answered ${answered.status}: ${said}`,
      "Read OpenCode's log for the sign-in, then cancel it again.",
    )
  }

  const wait = async (attempt: SignInAttempt, waitOptions: SignInWaitOptions = {}): Promise<SignInResult<"complete">> => {
    const signal = waitOptions.signal
    for (;;) {
      if (signal?.aborted === true) {
        await cancel(attempt, undefined)
        return failure("cancelled", "the sign-in was cancelled", "Start the sign-in again.")
      }
      const status = await statusOf(fetchImpl, options, attempt, signal)
      if (status.status === "refused") {
        if (status.failure.reason === "cancelled") await cancel(attempt, undefined)
        return status.failure
      }
      if (status.status === "complete") return { ok: true, value: "complete" }
      if (status.status === "failed" || status.status === "expired") return stopped(status)
      if (status.status === "missing") return failure("expired", "the sign-in attempt expired", "Start the sign-in again.")
      if (now() >= attempt.expiresAt) {
        await cancel(attempt, undefined)
        return failure("expired", "the sign-in attempt expired", "Start the sign-in again.")
      }
      const pause = Math.max(1, Math.min(interval, attempt.expiresAt - now()))
      await sleep(pause)
    }
  }

  return {
    async methods(integration, methodOptions = {}) {
      if (integration.trim() === "") return refused("no integration was named", "Pass the integration's id.")
      const answered = await ask(fetchImpl, endpoint(options, "/api/integration"), { method: "GET" }, methodOptions.signal)
      const read = readData(answered)
      if ("refused" in read) return read.refused
      if (!Array.isArray(read.data)) {
        return refused("OpenCode answered the integration list with no list", "Check that this is an OpenCode 2.4.5 server, then try again.")
      }
      const found = read.data.find((entry): entry is Record<string, unknown> => plain(entry) && entry["id"] === integration)
      if (found === undefined) {
        return failure(
          "NEEDS_SIGN_IN",
          `OpenCode lists no integration named ${integration}`,
          "Install or enable the plugin that owns this integration, then sign in again.",
        )
      }
      const raw = Array.isArray(found["methods"]) ? found["methods"] : []
      const methods = raw.map(signInMethod).filter((method): method is SignInMethod => method !== undefined)
      if (methods.length === 0) {
        return failure(
          "NEEDS_SIGN_IN",
          `${integration} offers no way to sign in`,
          "Update the plugin so that it offers OAuth or a key, then sign in again.",
        )
      }
      return { ok: true, value: orderMethods(methods) }
    },

    async start(request) {
      if (request.integration.trim() === "") return refused("no integration was named", "Pass the integration's id.")
      if (request.method.type === "key") {
        const key = request.key?.trim() ?? ""
        if (key === "") return refused("the key is empty", "Paste the key first.")
        const answered = await ask(
          fetchImpl,
          endpoint(options, `/api/integration/${encodeURIComponent(request.integration)}/connect/key`),
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              key,
              ...(request.answer === undefined ? {} : { answer: request.answer }),
              ...(request.label === undefined ? {} : { label: request.label }),
            }),
          },
          request.signal,
        )
        if ("refused" in answered) return answered.refused
        if (answered.status >= 200 && answered.status < 300) return { ok: true, value: { status: "complete" } }
        if (answered.status === 404) {
          return failure(
            "NEEDS_SIGN_IN",
            `OpenCode lists no integration named ${request.integration}`,
            "Install or enable the plugin that owns this integration, then sign in again.",
          )
        }
        const said = messageOf(answered.body)
        return refused(
          said === undefined ? `OpenCode answered ${answered.status}` : `OpenCode answered ${answered.status}: ${said}`,
          "Check the key and the form's answers, then try again.",
        )
      }
      if (request.method.type !== "oauth") return refused("that method cannot start a sign-in", "Choose an OAuth or key method.")
      const answered = await ask(
        fetchImpl,
        endpoint(options, `/api/integration/${encodeURIComponent(request.integration)}/connect/oauth`),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            methodID: request.method.id,
            ...(request.answer === undefined ? {} : { answer: request.answer }),
            ...(request.label === undefined ? {} : { label: request.label }),
          }),
        },
        request.signal,
      )
      const read = readData(answered)
      if ("refused" in read) return read.refused
      const attempt = attemptOf(read.data, request.integration, now())
      if (attempt === undefined) {
        return refused(
          "OpenCode answered with an attempt this client does not understand",
          "Update OpenCode or report this answer.",
        )
      }
      return { ok: true, value: { status: "pending", attempt } }
    },

    wait,

    async submit(attempt, code, submitOptions = {}) {
      const value = code.trim()
      if (value === "") return refused("the code is empty", "Paste the code or the address first.")
      if (attempt.mode === "auto" && !attempt.paste) {
        return refused(
          "this sign-in finishes in the browser",
          "Finish it in the browser, then wait for the attempt's status.",
        )
      }
      const answered = await ask(
        fetchImpl,
        endpoint(
          options,
          `/api/integration/${encodeURIComponent(attempt.integration)}/connect/oauth/${encodeURIComponent(attempt.attemptID)}/complete`,
        ),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code: value }),
        },
        submitOptions.signal,
      )
      if ("refused" in answered) return answered.refused
      if (answered.status === 404) return failure("expired", "the sign-in attempt expired", "Start the sign-in again.")
      if (answered.status < 200 || answered.status >= 300) {
        const said = messageOf(answered.body)
        return refused(
          said === undefined ? `OpenCode answered ${answered.status}` : `OpenCode answered ${answered.status}: ${said}`,
          attempt.mode === "auto" ? "Paste the address the browser landed on, then try again." : "Check the code, then try again.",
        )
      }
      // A code attempt stores its credential before it answers; an auto attempt with a paste settles later. Read both
      // to their status. A forgotten attempt after a 2xx stored its credential, so that is complete; an attempt whose
      // status still says expired was expired before the submit, because OpenCode answers 204 for a terminal attempt.
      const status = await statusOf(fetchImpl, options, attempt, submitOptions.signal)
      if (status.status === "refused") {
        if (status.failure.reason === "cancelled") await cancel(attempt, undefined)
        return status.failure
      }
      if (status.status === "complete") return { ok: true, value: "complete" }
      if (status.status === "failed") return stopped(status)
      if (status.status === "expired") return stopped(status)
      if (status.status === "missing") return attempt.mode === "code" ? { ok: true, value: "complete" } : stopped({ status: "expired" })
      return wait(attempt, submitOptions)
    },

    cancel: (attempt, cancelOptions = {}) => cancel(attempt, cancelOptions.signal),
  }
}
