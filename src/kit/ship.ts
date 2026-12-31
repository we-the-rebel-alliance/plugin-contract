/**
 * `plugin-kit ship`: standalone OTLP/HTTP JSON spool shipper for local `$XDG_DATA_HOME/opencode/plugin-data/<plugin>/events.jsonl`
 * spools on machines without a managed collector agent (decision 0053 §§3, 13; decision 0060).
 */
import { randomUUID } from "node:crypto"
import { lookup } from "node:dns/promises"
import {
  closeSync,
  existsSync,
  fchmodSync,
  fstatSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  writeSync,
} from "node:fs"
import { isIPv4, isIPv6 } from "node:net"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import type { TelemetryEvent } from "../telemetry/definition.ts"
import { toOtlpExportRequest, toOtlpLogRecord, type OtlpExportLogsServiceRequest } from "../telemetry/otlp.ts"
import { validateCollectorAddress } from "../telemetry/rules.ts"
import { TELEMETRY_EVENT_SCHEMA } from "../telemetry/schema.ts"
import type { CommandContext } from "./types.ts"
import { KitError } from "./types.ts"

export const DEFAULT_SHIP_BATCH = 100
export const MAX_SHIP_BATCH = 1000
export const DEFAULT_SHIP_INTERVAL_SEC = 30
export const SHIP_STATE_FILENAME = ".ship-state.json"

const DEFAULT_HTTP_TIMEOUT_MS = 30_000
const HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

export type ShipAuthMode = "none" | "bearer-file"

export interface ShipConfigInput {
  readonly dataDir?: string | undefined
  readonly endpoint?: string | undefined
  readonly headers?: Readonly<Record<string, string>> | undefined
  readonly auth?: ShipAuthMode | undefined
  readonly bearerTokenFile?: string | undefined
  readonly allowPrivate?: boolean | undefined
  readonly batchSize?: number | undefined
  readonly intervalSec?: number | undefined
  readonly watch?: boolean | undefined
  readonly dryRun?: boolean | undefined
  readonly serviceName?: string | undefined
  readonly env?: Readonly<Record<string, string | undefined>> | undefined
}

export interface ShipConfig {
  readonly dataDir: string
  readonly endpoint: string
  readonly logsUrl: string
  readonly headers: Readonly<Record<string, string>>
  readonly auth: ShipAuthMode
  readonly bearerTokenFile?: string | undefined
  readonly allowPrivate: boolean
  readonly batchSize: number
  readonly intervalSec: number
  readonly watch: boolean
  readonly dryRun: boolean
  readonly serviceName?: string | undefined
}

export interface ShipFileCursor {
  readonly inode: number
  readonly size: number
  readonly offset: number
}

export interface ShipState {
  readonly version: 1
  readonly files: Readonly<Record<string, ShipFileCursor>>
}

export interface ShipFileSummary {
  readonly plugin: string
  readonly path: string
  readonly eventsShipped: number
  readonly eventsSkipped: number
  readonly batchesSent: number
  readonly offset: number
  readonly rotated: boolean
  readonly error?: string | undefined
}

export interface ShipSummary {
  readonly ok: boolean
  readonly endpoint: string
  readonly dataDir: string
  readonly dryRun: boolean
  readonly filesScanned: number
  readonly eventsShipped: number
  readonly eventsSkipped: number
  readonly batchesSent: number
  readonly files: readonly ShipFileSummary[]
  readonly errors: readonly string[]
}

export interface ShipSpoolsOptions {
  readonly fetch?: typeof globalThis.fetch | undefined
  readonly resolvedIps?: readonly string[] | undefined
  readonly signal?: AbortSignal | undefined
  readonly timeoutMs?: number | undefined
}

export interface RunShipOptions {
  readonly dataDir?: string | undefined
  readonly endpoint?: string | undefined
  readonly batchSize?: number | undefined
  readonly intervalSec?: number | undefined
  readonly once?: boolean | undefined
  readonly watch?: boolean | undefined
  readonly dryRun?: boolean | undefined
  readonly env?: Readonly<Record<string, string | undefined>> | undefined
  readonly shipOptions?: ShipSpoolsOptions | undefined
}

function defaultDataDirFromEnv(env: Readonly<Record<string, string | undefined>>): string {
  const data = env["XDG_DATA_HOME"] || join(homedir(), ".local", "share")
  return join(data, "opencode", "plugin-data")
}

/** Normalise an OTLP base or logs endpoint URL to target `<endpoint>/v1/logs` without duplicating `/v1/logs`. */
export function resolveShipEndpoint(rawEndpoint: string): string {
  const trimmed = rawEndpoint.trim()
  if (trimmed === "") {
    throw new KitError("KIT_SHIP_CONFIG", "no OTLP collector endpoint is configured", "Pass --endpoint <url> or set OTEL_EXPORTER_OTLP_ENDPOINT.")
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new KitError("KIT_SHIP_CONFIG", "collector endpoint is not a valid URL", "Pass a valid http:// or https:// collector URL.")
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, "")
  parsed.pathname = normalizedPath.endsWith("/v1/logs") ? normalizedPath : `${normalizedPath}/v1/logs`
  return parsed.toString()
}

/** Parse standard `OTEL_EXPORTER_OTLP_HEADERS` (`key=value,key2=value2`) into a safe header map. */
export function parseOtlpHeaders(raw: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {}
  if (raw === undefined || raw.trim() === "") return headers
  for (const part of raw.split(",")) {
    const trimmed = part.trim()
    if (trimmed === "") continue
    const eq = trimmed.indexOf("=")
    if (eq <= 0) {
      throw new KitError("KIT_SHIP_CONFIG", "OTEL_EXPORTER_OTLP_HEADERS contains an entry without key=value", "Format headers as comma-separated key=value pairs.")
    }
    const key = trimmed.slice(0, eq).trim()
    if (!HEADER_NAME_RE.test(key)) {
      throw new KitError("KIT_SHIP_CONFIG", `OTEL_EXPORTER_OTLP_HEADERS contains invalid header name "${key}"`, "Use valid HTTP header token names.")
    }
    const rawValue = trimmed.slice(eq + 1).trim()
    let value = rawValue
    try {
      value = decodeURIComponent(rawValue)
    } catch {
      value = rawValue
    }
    if (/[\r\n\0]/.test(value)) {
      throw new KitError("KIT_SHIP_CONFIG", `OTEL_EXPORTER_OTLP_HEADERS header "${key}" contains control characters`, "Remove newline or NUL bytes from header values.")
    }
    headers[key] = value
  }
  return headers
}

function validateEndpointOrThrow(logsUrl: string, allowPrivate: boolean, resolvedIps?: readonly string[] | undefined): void {
  const verdict = validateCollectorAddress(logsUrl, { allowPrivate, resolvedIps })
  if (verdict.ok) return
  const next = verdict.reason.includes("TELEMETRY_OTLP_ALLOW_PRIVATE")
    ? "Use an https:// collector endpoint or set TELEMETRY_OTLP_ALLOW_PRIVATE=true for a private collector."
    : "Use an allowed https:// collector endpoint (or loopback http://localhost for local collectors)."
  throw new KitError("KIT_SHIP_ENDPOINT", `collector endpoint refused (${verdict.reason})`, next)
}

/** Resolve and validate `plugin-kit ship` configuration from CLI options and environment variables. */
export function resolveShipConfig(input: ShipConfigInput = {}): ShipConfig {
  const env = input.env ?? process.env
  const dataDir = input.dataDir !== undefined && input.dataDir.trim() !== "" ? resolve(input.dataDir) : defaultDataDirFromEnv(env)
  const rawEndpoint = input.endpoint ?? env["OTEL_EXPORTER_OTLP_ENDPOINT"] ?? ""
  const logsUrl = resolveShipEndpoint(rawEndpoint)

  const allowPrivate =
    input.allowPrivate !== undefined ? input.allowPrivate : (env["TELEMETRY_OTLP_ALLOW_PRIVATE"] ?? "").trim().toLowerCase() === "true"

  validateEndpointOrThrow(logsUrl, allowPrivate)

  const envHeaders = parseOtlpHeaders(env["OTEL_EXPORTER_OTLP_HEADERS"])
  const headers: Record<string, string> = { ...envHeaders }
  if (input.headers !== undefined) {
    for (const [key, value] of Object.entries(input.headers)) {
      if (!HEADER_NAME_RE.test(key) || /[\r\n\0]/.test(value)) {
        throw new KitError("KIT_SHIP_CONFIG", `invalid header "${key}"`, "Use valid HTTP header names and values without control characters.")
      }
      headers[key] = value
    }
  }

  const rawAuth = input.auth ?? ((env["TELEMETRY_OTLP_AUTH"] ?? "").trim() || "none")
  if (rawAuth !== "none" && rawAuth !== "bearer-file") {
    throw new KitError(
      "KIT_SHIP_CONFIG",
      `TELEMETRY_OTLP_AUTH "${String(rawAuth)}" is not supported`,
      'Set TELEMETRY_OTLP_AUTH to "none" or "bearer-file".',
    )
  }
  const auth: ShipAuthMode = rawAuth
  const bearerTokenFile =
    auth === "bearer-file" ? (input.bearerTokenFile ?? (env["TELEMETRY_OTLP_BEARER_TOKEN_FILE"] ?? "").trim()) : undefined
  if (auth === "bearer-file" && (bearerTokenFile === undefined || bearerTokenFile === "")) {
    throw new KitError(
      "KIT_SHIP_CONFIG",
      'TELEMETRY_OTLP_AUTH="bearer-file" requires TELEMETRY_OTLP_BEARER_TOKEN_FILE',
      "Set TELEMETRY_OTLP_BEARER_TOKEN_FILE to a readable file holding the bearer token.",
    )
  }

  const batchSize = input.batchSize ?? DEFAULT_SHIP_BATCH
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > MAX_SHIP_BATCH) {
    throw new KitError("KIT_USAGE", `--batch must be an integer between 1 and ${MAX_SHIP_BATCH}`, `Pass --batch <n> with 1 <= n <= ${MAX_SHIP_BATCH}.`)
  }

  const intervalSec = input.intervalSec ?? DEFAULT_SHIP_INTERVAL_SEC
  if (typeof intervalSec !== "number" || !Number.isFinite(intervalSec) || intervalSec <= 0) {
    throw new KitError("KIT_USAGE", "--interval must be a positive number of seconds", "Pass --interval <seconds> greater than 0.")
  }

  return {
    dataDir,
    endpoint: rawEndpoint.trim(),
    logsUrl,
    headers,
    auth,
    ...(bearerTokenFile === undefined ? {} : { bearerTokenFile }),
    allowPrivate,
    batchSize,
    intervalSec,
    watch: input.watch === true,
    dryRun: input.dryRun === true,
    ...(input.serviceName === undefined ? {} : { serviceName: input.serviceName }),
  }
}

/** Read durable per-file byte cursors from `<dataDir>/.ship-state.json`. */
export function readShipState(dataDir: string): ShipState {
  const statePath = join(dataDir, SHIP_STATE_FILENAME)
  if (!existsSync(statePath)) return { version: 1, files: {} }
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(statePath, "utf8"))
  } catch {
    return { version: 1, files: {} }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { version: 1, files: {} }
  const record = parsed as Record<string, unknown>
  if (record["version"] !== 1 || typeof record["files"] !== "object" || record["files"] === null || Array.isArray(record["files"])) {
    return { version: 1, files: {} }
  }
  const files: Record<string, ShipFileCursor> = {}
  for (const [key, value] of Object.entries(record["files"] as Record<string, unknown>)) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue
    const entry = value as Record<string, unknown>
    const inode = entry["inode"]
    const size = entry["size"]
    const offset = entry["offset"]
    if (
      typeof inode === "number" &&
      Number.isSafeInteger(inode) &&
      inode >= 0 &&
      typeof size === "number" &&
      Number.isSafeInteger(size) &&
      size >= 0 &&
      typeof offset === "number" &&
      Number.isSafeInteger(offset) &&
      offset >= 0
    ) {
      files[key] = { inode, size, offset }
    }
  }
  return { version: 1, files }
}

/** Atomically persist `<dataDir>/.ship-state.json` via temp file + fsync + rename with `0o600` mode. */
export function writeShipState(dataDir: string, state: ShipState): void {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const statePath = join(dataDir, SHIP_STATE_FILENAME)
  const tmpPath = join(dataDir, `${SHIP_STATE_FILENAME}.tmp.${process.pid}.${randomUUID()}`)
  let fd: number | undefined
  try {
    fd = openSync(tmpPath, "w", 0o600)
    try {
      fchmodSync(fd, 0o600)
    } catch {
      // Non-POSIX filesystems may omit fchmod.
    }
    const bytes = Buffer.from(`${JSON.stringify(state, null, 2)}\n`, "utf8")
    let written = 0
    while (written < bytes.length) written += writeSync(fd, bytes, written, bytes.length - written)
    fsyncSync(fd)
    closeSync(fd)
    fd = undefined
    renameSync(tmpPath, statePath)
  } catch (error) {
    if (fd !== undefined) {
      try {
        closeSync(fd)
      } catch {
        // Ignore close failure during error cleanup.
      }
    }
    try {
      rmSync(tmpPath, { force: true })
    } catch {
      // Ignore temp cleanup failure.
    }
    throw error
  }
}

/** Encode a batch of `TelemetryEvent`s into a Decision 0053 OTLP/HTTP JSON `ExportLogsServiceRequest`. */
export function encodeOtlpLogs(
  events: readonly TelemetryEvent[],
  serviceName = "opencode-plugin",
): OtlpExportLogsServiceRequest {
  return toOtlpExportRequest(events, {
    serviceName,
    scopeName: "plugin-kit.ship",
  })
}

function readBearerToken(filePath: string): string {
  let raw: string
  try {
    raw = readFileSync(filePath, "utf8")
  } catch {
    throw new Error(`could not read bearer token file "${filePath}"`)
  }
  const token = raw.trim()
  if (token === "") throw new Error(`bearer token file "${filePath}" is empty`)
  if (/[\r\n\0]/.test(token)) throw new Error(`bearer token file "${filePath}" contains invalid control characters`)
  return token
}

function buildRequestHeaders(config: ShipConfig): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(config.headers)) {
    const lower = key.toLowerCase()
    if (lower === "content-type") continue
    if (config.auth === "bearer-file" && lower === "authorization") continue
    out[key] = value
  }
  if (config.auth === "bearer-file") {
    const token = readBearerToken(config.bearerTokenFile!)
    out["authorization"] = `Bearer ${token}`
  }
  out["content-type"] = "application/json"
  return out
}

async function resolveAndValidateTarget(config: ShipConfig, options: ShipSpoolsOptions): Promise<void> {
  if (options.resolvedIps !== undefined) {
    validateEndpointOrThrow(config.logsUrl, config.allowPrivate, options.resolvedIps)
    return
  }
  validateEndpointOrThrow(config.logsUrl, config.allowPrivate)
  if (config.dryRun || options.fetch !== undefined) return
  const parsed = new URL(config.logsUrl)
  const hostLower = parsed.hostname.toLowerCase()
  const bareHost = hostLower.startsWith("[") && hostLower.endsWith("]") ? hostLower.slice(1, -1) : hostLower
  if (bareHost === "localhost" || isIPv4(bareHost) || isIPv6(bareHost)) return
  let addresses: readonly { readonly address: string }[]
  try {
    addresses = await lookup(bareHost, { all: true })
  } catch {
    throw new KitError("KIT_SHIP_ENDPOINT", `collector host "${bareHost}" could not be resolved`, "Verify the collector hostname and network connectivity.")
  }
  validateEndpointOrThrow(
    config.logsUrl,
    config.allowPrivate,
    addresses.map((entry) => entry.address),
  )
}

interface ParsedLineEvent {
  readonly event: TelemetryEvent
  readonly endOffset: number
}

interface ParsedSpoolChunk {
  readonly events: readonly ParsedLineEvent[]
  readonly skipped: number
  readonly completeEndOffset: number
}

function parseSpoolBuffer(buf: Buffer, baseOffset: number): ParsedSpoolChunk {
  const events: ParsedLineEvent[] = []
  let skipped = 0
  let pos = 0
  let completeEndOffset = baseOffset

  while (pos < buf.length) {
    const nl = buf.indexOf(0x0a, pos)
    if (nl === -1) {
      // Partial trailing line without terminating LF: leave cursor before this line.
      break
    }
    const end = nl > pos && buf[nl - 1] === 0x0d ? nl - 1 : nl
    const nextOffset = baseOffset + nl + 1
    completeEndOffset = nextOffset
    const lineText = buf.subarray(pos, end).toString("utf8")
    pos = nl + 1

    if (lineText.trim() === "") continue

    let parsed: unknown
    try {
      parsed = JSON.parse(lineText)
    } catch {
      skipped += 1
      continue
    }
    const checked = TELEMETRY_EVENT_SCHEMA.check(parsed)
    if (!checked.ok) {
      skipped += 1
      continue
    }
    try {
      // Ensure the event encodes cleanly to Decision 0053 OTLP before batching.
      toOtlpLogRecord(checked.value)
    } catch {
      skipped += 1
      continue
    }
    events.push({ event: checked.value, endOffset: nextOffset })
  }

  return { events, skipped, completeEndOffset }
}

function readRange(fd: number, offset: number, length: number): Buffer {
  const buf = Buffer.alloc(length)
  let filled = 0
  while (filled < length) {
    const bytesRead = readSync(fd, buf, filled, length - filled, offset + filled)
    if (bytesRead === 0) break
    filled += bytesRead
  }
  return filled === length ? buf : buf.subarray(0, filled)
}

async function postBatch(
  config: ShipConfig,
  payload: OtlpExportLogsServiceRequest,
  options: ShipSpoolsOptions,
): Promise<void> {
  const headers = buildRequestHeaders(config)
  const fetchFn = options.fetch ?? globalThis.fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const signal = options.signal !== undefined ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal

  let response: Response
  try {
    response = await fetchFn(config.logsUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      redirect: "error",
      signal,
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`collector POST failed: ${detail}`)
  }

  try {
    await response.body?.cancel().catch(() => {})
  } catch {
    // Ignore body cancel errors.
  }

  if (response.status >= 300 && response.status < 400) {
    throw new Error(`collector responded with HTTP ${response.status} redirect (redirects are refused)`)
  }
  if (!response.ok) {
    throw new Error(`collector responded with HTTP ${response.status}`)
  }
}

/**
 * Scan `<dataDir>/<plugin>/events.jsonl`, encode complete Decision 0053 `TelemetryEvent` lines into OTLP/HTTP JSON
 * batches, POST to `<endpoint>/v1/logs`, and durably persist byte cursors per file after each accepted batch.
 */
export async function shipSpools(config: ShipConfig, options: ShipSpoolsOptions = {}): Promise<ShipSummary> {
  await resolveAndValidateTarget(config, options)

  if (!existsSync(config.dataDir)) {
    return {
      ok: true,
      endpoint: config.logsUrl,
      dataDir: config.dataDir,
      dryRun: config.dryRun,
      filesScanned: 0,
      eventsShipped: 0,
      eventsSkipped: 0,
      batchesSent: 0,
      files: [],
      errors: [],
    }
  }

  const state = readShipState(config.dataDir)
  const mutableFiles: Record<string, ShipFileCursor> = { ...state.files }

  let pluginDirs: string[]
  try {
    pluginDirs = readdirSync(config.dataDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      ok: false,
      endpoint: config.logsUrl,
      dataDir: config.dataDir,
      dryRun: config.dryRun,
      filesScanned: 0,
      eventsShipped: 0,
      eventsSkipped: 0,
      batchesSent: 0,
      files: [],
      errors: [`could not read spool directory: ${message}`],
    }
  }

  const fileSummaries: ShipFileSummary[] = []
  const errors: string[] = []
  let filesScanned = 0
  let totalShipped = 0
  let totalSkipped = 0
  let totalBatches = 0

  for (const plugin of pluginDirs) {
    if (options.signal?.aborted) break
    const spoolPath = join(config.dataDir, plugin, "events.jsonl")
    if (!existsSync(spoolPath)) continue

    filesScanned += 1
    const fileKey = `${plugin}/events.jsonl`
    const previous = mutableFiles[fileKey]

    let fd: number
    let inode: number
    let size: number
    let buf: Buffer
    let startOffset: number
    let rotated: boolean

    try {
      fd = openSync(spoolPath, "r")
    } catch (error) {
      const msg = `${fileKey}: could not open spool: ${error instanceof Error ? error.message : String(error)}`
      errors.push(msg)
      fileSummaries.push({
        plugin,
        path: spoolPath,
        eventsShipped: 0,
        eventsSkipped: 0,
        batchesSent: 0,
        offset: previous?.offset ?? 0,
        rotated: false,
        error: msg,
      })
      continue
    }

    try {
      const st = fstatSync(fd)
      inode = Number(st.ino)
      size = st.size
      rotated = previous !== undefined && (previous.inode !== inode || size < previous.offset)
      startOffset = previous === undefined || rotated ? 0 : previous.offset
      const toRead = Math.max(0, size - startOffset)
      buf = toRead > 0 ? readRange(fd, startOffset, toRead) : Buffer.alloc(0)
    } finally {
      closeSync(fd)
    }

    if (buf.length === 0) {
      const currentOffset = startOffset
      if (rotated && !config.dryRun) {
        mutableFiles[fileKey] = { inode, size, offset: currentOffset }
        writeShipState(config.dataDir, { version: 1, files: mutableFiles })
      }
      fileSummaries.push({
        plugin,
        path: spoolPath,
        eventsShipped: 0,
        eventsSkipped: 0,
        batchesSent: 0,
        offset: config.dryRun ? (previous?.offset ?? 0) : currentOffset,
        rotated,
      })
      continue
    }

    const parsed = parseSpoolBuffer(buf, startOffset)
    totalSkipped += parsed.skipped

    let fileShipped = 0
    let fileBatches = 0
    let committedOffset = config.dryRun ? (previous?.offset ?? 0) : startOffset
    let fileError: string | undefined

    if (parsed.events.length === 0) {
      if (!config.dryRun && (parsed.completeEndOffset !== startOffset || rotated)) {
        committedOffset = parsed.completeEndOffset
        mutableFiles[fileKey] = { inode, size, offset: committedOffset }
        writeShipState(config.dataDir, { version: 1, files: mutableFiles })
      }
    } else {
      const serviceName = config.serviceName ?? plugin
      for (let i = 0; i < parsed.events.length; i += config.batchSize) {
        if (options.signal?.aborted) break
        const slice = parsed.events.slice(i, i + config.batchSize)
        const isLastBatch = i + config.batchSize >= parsed.events.length
        const batchEndOffset = isLastBatch ? parsed.completeEndOffset : slice[slice.length - 1]!.endOffset
        const payload = encodeOtlpLogs(
          slice.map((item) => item.event),
          serviceName,
        )

        if (config.dryRun) {
          // Validate full JSON serialisation without POSTing or advancing the cursor.
          JSON.stringify(payload)
          fileShipped += slice.length
          fileBatches += 1
          continue
        }

        try {
          await postBatch(config, payload, options)
        } catch (error) {
          fileError = `${fileKey}: ${error instanceof Error ? error.message : String(error)}`
          errors.push(fileError)
          break
        }

        fileShipped += slice.length
        fileBatches += 1
        committedOffset = batchEndOffset
        mutableFiles[fileKey] = { inode, size, offset: committedOffset }
        writeShipState(config.dataDir, { version: 1, files: mutableFiles })
      }
    }

    totalShipped += fileShipped
    totalBatches += fileBatches
    fileSummaries.push({
      plugin,
      path: spoolPath,
      eventsShipped: fileShipped,
      eventsSkipped: parsed.skipped,
      batchesSent: fileBatches,
      offset: committedOffset,
      rotated,
      ...(fileError === undefined ? {} : { error: fileError }),
    })
  }

  return {
    ok: errors.length === 0,
    endpoint: config.logsUrl,
    dataDir: config.dataDir,
    dryRun: config.dryRun,
    filesScanned,
    eventsShipped: totalShipped,
    eventsSkipped: totalSkipped,
    batchesSent: totalBatches,
    files: fileSummaries,
    errors,
  }
}

/** Format a `ShipSummary` as concise human-readable text. */
export function formatShipSummary(summary: ShipSummary): string {
  const mode = summary.dryRun ? "dry-run" : summary.ok ? "ok" : "error"
  const lines: string[] = [
    `ship (${mode}): ${summary.eventsShipped} event(s) in ${summary.batchesSent} batch(es) from ${summary.filesScanned} spool file(s) -> ${summary.endpoint}`,
  ]
  if (summary.eventsSkipped > 0) {
    lines.push(`  skipped ${summary.eventsSkipped} malformed line(s)`)
  }
  for (const error of summary.errors) {
    lines.push(`  error: ${error}`)
  }
  return `${lines.join("\n")}\n`
}

function waitInterval(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((done) => {
    const onAbort = (): void => {
      clearTimeout(timer)
      done()
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort)
      done()
    }, ms)
    signal.addEventListener("abort", onAbort, { once: true })
  })
}

/** `plugin-kit ship`: ship local plugin telemetry spools to an OTLP/HTTP JSON collector. */
export async function runShip(context: CommandContext, options: RunShipOptions = {}): Promise<number> {
  if (options.once === true && options.watch === true) {
    throw new KitError("KIT_USAGE", "--once and --watch cannot be combined", "Pass either --once (default) or --watch.")
  }
  const config = resolveShipConfig({
    dataDir: options.dataDir,
    endpoint: options.endpoint,
    batchSize: options.batchSize,
    intervalSec: options.intervalSec,
    watch: options.watch === true,
    dryRun: options.dryRun === true,
    env: options.env,
  })

  if (!config.watch) {
    const summary = await shipSpools(config, options.shipOptions)
    context.io.stdout(context.json ? `${JSON.stringify(summary, null, 2)}\n` : formatShipSummary(summary))
    return summary.ok ? 0 : 1
  }

  const controller = new AbortController()
  const externalSignal = options.shipOptions?.signal
  const onExternalAbort = (): void => controller.abort()
  if (externalSignal !== undefined) {
    if (externalSignal.aborted) controller.abort()
    else externalSignal.addEventListener("abort", onExternalAbort, { once: true })
  }
  const onSignal = (): void => controller.abort()
  process.on("SIGINT", onSignal)
  process.on("SIGTERM", onSignal)

  try {
    while (!controller.signal.aborted) {
      const summary = await shipSpools(config, { ...options.shipOptions, signal: controller.signal })
      context.io.stdout(context.json ? `${JSON.stringify(summary)}\n` : formatShipSummary(summary))
      if (controller.signal.aborted) break
      await waitInterval(config.intervalSec * 1000, controller.signal)
    }
    return 0
  } finally {
    process.off("SIGINT", onSignal)
    process.off("SIGTERM", onSignal)
    if (externalSignal !== undefined) externalSignal.removeEventListener("abort", onExternalAbort)
  }
}
