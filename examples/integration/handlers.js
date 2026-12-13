// The Harbour plugin's one handler table.
//
// `index.js` passes this table to `register` once. Every method is written here as a schema pair and a `run`; the
// register owns the tool, Code Mode, RPC and permission doors, and the provider module owns the fake Harbour API.
import { accountStatuses, accountsOf, createAccountTelemetry, STATUS_SCHEMA, statusAnswer } from "../../dist/accounts.js"
import { decodeBoundCursor, encodeBoundCursor } from "../../dist/cursor.js"
import { eventsListResult, EVENTS_LIST_INPUT_SCHEMA, fitPage, LIST_OPTIONS_SCHEMA, makeEvent, MAX_PAGE_BYTES, PAGE_SCHEMA, parseEventsListInput, PROBE_SCHEMA, probeResult } from "../../dist/events.js"
import { findSource, maxBytesOf } from "../../dist/manifest.js"
import { refusal, RegisterError } from "../../dist/register.js"
import { ProviderError } from "./provider.js"

const PACKAGE = "@we-the-rebel-alliance/harbour-plugin"
const PLUGIN = "harbour"
const SOURCE = "notes"
const SOURCE_ID = "harbour.notes"
const EMPTY = { type: "object", properties: {}, additionalProperties: false }

const binding = (account, scope) => ({ plugin: PLUGIN, source: SOURCE, account, ...(scope === undefined ? {} : { scope }) })

/** The contract refusal for a Harbour API failure. The request id is safe to show; no credential is. */
function refusalFor(error, call, action, next) {
  if (error instanceof ProviderError) {
    if (error.code === "UNAUTHENTICATED") {
      return new RegisterError(refusal("NEEDS_SIGN_IN", `${action} could not sign in to ${call.account} (request ${error.requestId})`, `Sign in again as ${call.account}.`))
    }
    if (error.code === "RATE_LIMITED") {
      return new RegisterError(refusal("RATE_LIMITED", `Harbour asked to slow down (request ${error.requestId})`, "Try again after a short wait."))
    }
    if (error.code === "FORBIDDEN") {
      return new RegisterError(refusal("PERMISSION_DENIED", `${action} is outside what ${call.account} may read (request ${error.requestId})`, next))
    }
    if (error.code === "NOT_FOUND") {
      return new RegisterError(refusal("INPUT_INVALID", `${action} found nothing for that input (request ${error.requestId})`, next))
    }
  }
  const reason = error instanceof Error ? error.message : String(error)
  return new RegisterError(refusal("UNAVAILABLE", `${action} failed: ${reason}`, "Try again; if it keeps failing, check the plugin's status."))
}

/** One note as a contract event, through the shared normaliser. */
function noteEvent(note, account) {
  return makeEvent({
    source: SOURCE,
    account,
    external_id: note.id,
    kind: "doc",
    occurred_at: note.updated_at,
    actors: [{ role: "from", id: note.author.id, name: note.author.name }],
    title: note.title,
    text: note.text,
    url: note.url,
    labels: [note.space],
  })
}

/**
 * The handler table.
 *
 * @param {object} parts
 * @param {ReturnType<import("./provider.js").createHarbourProvider>} parts.provider the fake Harbour API
 * @param {object} parts.manifest the installed capabilities
 * @param {object} [parts.options] the plugin options, including the account profiles
 * @param {string} parts.version the installed package version, for status
 * @param {string} parts.hostVersion the OpenCode release the plugin runs on, for status
 * @param {string[]} [parts.accountProblems] what registering the accounts could not do, for status
 */
export function createHandlers({ provider, manifest, options = {}, version, hostVersion, accountProblems = [] }) {
  const source = findSource(manifest, SOURCE_ID)
  const maxBytes = source === undefined ? MAX_PAGE_BYTES : maxBytesOf(source)
  const accountEvents = createAccountTelemetry(manifest, { version })

  async function ownersByAlias() {
    const plan = accountsOf(manifest, options)
    if (!plan.ok) return { profiles: [], signals: {} }
    const signals = {}
    for (const profile of plan.value.accounts) {
      try {
        const answer = await provider.whoami({ account: profile.alias })
        signals[profile.alias] = { state: "ready", owner: answer.owner }
      } catch (error) {
        if (error instanceof ProviderError && error.code === "UNAUTHENTICATED") signals[profile.alias] = { state: "needs_sign_in" }
        else signals[profile.alias] = { state: "error", reason: error instanceof Error ? error.message : String(error) }
      }
    }
    return { profiles: plan.value.accounts, signals }
  }

  return {
    status: {
      description: "Read Harbour's state, its host range and every account alias.",
      input: EMPTY,
      output: STATUS_SCHEMA,
      async run(_input, call) {
        const { profiles, signals } = await ownersByAlias()
        const statuses = profiles.length === 0 ? [] : accountStatuses(profiles, signals)
        accountEvents.record(statuses, { traceparent: call.traceparent, ...(call.tracestate === undefined ? {} : { tracestate: call.tracestate }) })
        return statusAnswer({
          manifest,
          version,
          hostVersion,
          accounts: statuses,
          problems: [...accountProblems],
          unguardedAgents: await call.unguardedAgents(),
        })
      },
    },

    probe: {
      description: "Read the signed-in Harbour owner for an account, without reading any note.",
      input: EMPTY,
      output: PROBE_SCHEMA,
      async run(_input, call) {
        try {
          const answer = await provider.whoami({ account: call.account })
          return probeResult({ source: SOURCE, account: call.account, owner: answer.owner }, { scopes: ["spaces"] })
        } catch (error) {
          throw refusalFor(error, call, "probe", "Sign the account in again, then probe it.")
        }
      },
    },

    events_list: {
      description: "List Harbour notes as contract events, oldest first, with a cursor that belongs to the account and scope.",
      input: EVENTS_LIST_INPUT_SCHEMA,
      output: PAGE_SCHEMA,
      async run(input, call) {
        const parsed = parseEventsListInput(input, { scopeKeys: ["spaces"] })
        if (!parsed.ok) {
          throw new RegisterError(refusal("INPUT_INVALID", `events_list's input breaks its schema: ${parsed.problems.join("; ")}`, "Pass only the input events_list's schema describes."))
        }
        const request = parsed.value
        if (request.source !== undefined && request.source !== SOURCE) {
          throw new RegisterError(refusal("SOURCE_UNKNOWN", `${PLUGIN} has no source ${request.source}`, `Read the ${SOURCE} source.`))
        }
        const scope = request.scope
        let position = 0
        // A page after a since read keeps the same window: the cursor carries it, because a cursor read has no since input.
        let since = request.cursor === undefined && request.since !== undefined ? new Date(request.since).toISOString() : undefined
        if (request.cursor !== undefined) {
          const decoded = decodeBoundCursor(binding(call.account, scope), request.cursor)
          if (!decoded.ok) {
            throw new RegisterError(refusal("CURSOR_INVALID", `the cursor is ${decoded.reason} to ${call.account}, so this read cannot use it`, "Read again without a cursor."))
          }
          if (typeof decoded.state.position !== "number" || !Number.isInteger(decoded.state.position) || decoded.state.position < 0) {
            throw new RegisterError(refusal("CURSOR_INVALID", "the cursor carries no page Harbour issued", "Read again without a cursor."))
          }
          if (decoded.state.since !== undefined && typeof decoded.state.since !== "string") {
            throw new RegisterError(refusal("CURSOR_INVALID", "the cursor carries a since this source did not issue", "Read again without a cursor."))
          }
          position = decoded.state.position
          since = decoded.state.since
        }
        try {
          const answer = await provider.listNotes({
            account: call.account,
            ...(scope?.spaces === undefined ? {} : { spaces: scope.spaces }),
            ...(since === undefined ? {} : { since }),
            position,
            limit: request.limit,
          })
          const owner = await provider.whoami({ account: call.account })
          const events = answer.notes.map((note) => noteEvent(note, call.account))
          const fit = fitPage(events, request.limit, maxBytes)
          return eventsListResult(
            { source: SOURCE, account: call.account, owner: owner.owner },
            events.slice(0, fit),
            encodeBoundCursor(binding(call.account, scope), { position: position + fit, ...(since === undefined ? {} : { since }) }),
            answer.more || fit < events.length,
            { plugin: PACKAGE, asOf: provider.asOf },
          )
        } catch (error) {
          throw refusalFor(error, call, "events_list", "Confirm a space this account can read, then read again.")
        }
      },
    },

    read_note: {
      description: "Read one Harbour note, taken from the external_id of the event that listed it.",
      input: { type: "object", properties: { external_id: { type: "string" } }, required: ["external_id"], additionalProperties: false },
      output: PAGE_SCHEMA,
      async run(input, call) {
        let page
        try {
          const answer = await provider.readNote({ account: call.account, id: input.external_id })
          const owner = await provider.whoami({ account: call.account })
          const events = [noteEvent(answer.note, call.account)]
          page = eventsListResult(
            { source: SOURCE, account: call.account, owner: owner.owner },
            events,
            encodeBoundCursor(binding(call.account), { detail: input.external_id }),
            false,
            { plugin: PACKAGE, asOf: provider.asOf },
          )
        } catch (error) {
          throw refusalFor(error, call, "read_note", "Read the note that belongs to this account.")
        }
        // A detail read is not trimmed: a page over the source's limit is refused, so the note is whole or not at all.
        const bytes = Buffer.byteLength(JSON.stringify(page), "utf8")
        if (bytes > maxBytes) {
          throw new RegisterError(refusal("TOO_LARGE", `the note's detail page is ${bytes} bytes, over the ${maxBytes}-byte limit of ${SOURCE_ID}`, "Request a narrower detail, or read within the source's configured limit."))
        }
        return page
      },
    },

    list_spaces: {
      description: "List the Harbour spaces this account may confirm for a read.",
      input: EMPTY,
      output: LIST_OPTIONS_SCHEMA,
      async run(_input, call) {
        try {
          const answer = await provider.listSpaces({ account: call.account })
          return { options: answer.spaces.map((space) => ({ id: space.id, label: space.label })) }
        } catch (error) {
          throw refusalFor(error, call, "list_spaces", "Sign the account in again, then list its spaces.")
        }
      },
    },
  }
}
