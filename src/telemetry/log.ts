/**
 * The local, append-only spool every plugin writes into its data directory (decision 0053 §§2, 10, 16).
 *
 * One line is one CloudEvents 1.0 JSON record, fsynced before `append` or `appendAudit` returns. `appendAudit`
 * maintains monotonic `(seq, prev_hash)` chains per `chain` across reopens, sealing each row with
 * `sha256(canonical_json(row without hash))` and failing closed when the spool cannot be written.
 */
import { randomUUID } from "node:crypto"
import { closeSync, existsSync, fchmodSync, fstatSync, fsyncSync, ftruncateSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { GENESIS_PREV_HASH, sealAuditRecord, type AuditRecord, type AuditRecordInput } from "./audit.ts"
import { CONTRACT_CATALOGUES, type EventContentLevel, type TelemetryCatalogue, type TelemetryEvent } from "./definition.ts"
import { createEvent, type TelemetrySource } from "./envelope.ts"
import type { TelemetrySubject } from "./subject.ts"
import { validateEvent } from "./validate.ts"

/** Default local spool size cap (256 MiB, per `TELEMETRY_SPOOL_MAX_BYTES`). */
export const DEFAULT_SPOOL_MAX_BYTES = 256 * 1024 * 1024

/** Where the spool lives and which catalogue(s) it validates against. */
export interface EventLogOptions {
  /** The JSON Lines spool file. Its parent directory is created when missing. */
  readonly path: string
  /** Catalogue(s) to validate against; `CONTRACT_CATALOGUES` by default. */
  readonly catalogue?: TelemetryCatalogue | undefined
  /** Hard byte limit for the spool file. Defaults to `TELEMETRY_SPOOL_MAX_BYTES` env var or 256 MiB. */
  readonly maxBytes?: number | undefined
}

/** Input to `appendAudit`: one unsealed audit entry (its `seq`, `prev_hash` and `hash` are filled by the log). */
export interface AppendAuditInput {
  readonly source: TelemetrySource
  readonly subjects?: TelemetrySubject | undefined
  readonly traceparent?: string | undefined
  readonly tracestate?: string | undefined
  readonly content?: EventContentLevel | undefined
  readonly id?: string | undefined
  readonly record: Omit<AuditRecordInput, "seq" | "prev_hash">
}

/** Result of appending an event or audit record. */
export type EventLogAppendResult =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly reason: "invalid"; readonly problems: readonly string[] }
  | { readonly ok: false; readonly reason: "unavailable" }

/** Result of appending a chained audit record. */
export type EventLogAppendAuditResult =
  | { readonly ok: true; readonly id: string; readonly record: AuditRecord }
  | { readonly ok: false; readonly reason: "invalid"; readonly problems: readonly string[] }
  | { readonly ok: false; readonly reason: "unavailable" }

/** A durable local CloudEvents JSON Lines spool. */
export interface EventLog {
  readonly path: string
  /** True when the spool directory and file can be created and opened for append. */
  checkWritable(): boolean
  /** Validate and fsync-append one event. Never throws. */
  append(event: unknown): EventLogAppendResult
  /** Seal and fsync-append one chained `audit.record@1` in the same spool. Never throws. */
  appendAudit(input: AppendAuditInput): EventLogAppendAuditResult
  /** Read every valid complete line, oldest first. Torn trailing lines are skipped. */
  read(): TelemetryEvent[]
}

function syncDirectory(directory: string): void {
  let fd: number | undefined
  try {
    fd = openSync(directory, "r")
    fsyncSync(fd)
  } catch {
    // Not every filesystem supports opening or fsyncing directories.
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd)
      } catch {
        // Close failure after durable append does not invalidate the write.
      }
    }
  }
}

function repairTornTail(path: string): void {
  let fd: number | undefined
  try {
    fd = openSync(path, "r+")
  } catch {
    return
  }
  try {
    const size = fstatSync(fd).size
    if (size === 0) return
    const last = Buffer.alloc(1)
    readSync(fd, last, 0, 1, size - 1)
    if (last[0] === 0x0a) return
    let end = size
    let truncate = 0
    while (end > 0) {
      const start = Math.max(0, end - 64 * 1024)
      const chunk = Buffer.alloc(end - start)
      readSync(fd, chunk, 0, chunk.length, start)
      const found = chunk.lastIndexOf(0x0a)
      if (found !== -1) {
        truncate = start + found + 1
        break
      }
      end = start
    }
    ftruncateSync(fd, truncate)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

interface ChainTip {
  readonly seq: number
  readonly hash: string
}

/** Create a local durable spool at `options.path`. Throws only if `options.path` is not a string. */
export function createEventLog(options: EventLogOptions): EventLog {
  if (typeof options?.path !== "string" || options.path.trim() === "") throw new TypeError("telemetry: the event log needs a path")
  const path = resolve(options.path)
  const catalogue = options.catalogue ?? CONTRACT_CATALOGUES
  const chains = new Map<string, ChainTip>()
  let chainsLoaded = false

  function readAll(): TelemetryEvent[] {
    try {
      const text = readFileSync(path, "utf8")
      const lines = text.split("\n")
      if (lines.at(-1) === "") lines.pop()
      const events: TelemetryEvent[] = []
      for (const line of lines) {
        if (line === "") continue
        try {
          const value: unknown = JSON.parse(line)
          const checked = validateEvent(value, catalogue)
          if (checked.ok) events.push(checked.value)
        } catch {
          // A torn or corrupt line is skipped rather than thrown at the reader.
        }
      }
      return events
    } catch {
      return []
    }
  }

  function loadChains(): void {
    if (chainsLoaded) return
    chainsLoaded = true
    for (const event of readAll()) {
      if (event.type !== "audit.record@1") continue
      const row = event.data as unknown as AuditRecord
      const tip = chains.get(row.chain)
      if (tip === undefined || row.seq > tip.seq) {
        chains.set(row.chain, { seq: row.seq, hash: row.hash })
      }
    }
  }

  function resolveMaxBytes(): number {
    if (typeof options.maxBytes === "number" && Number.isFinite(options.maxBytes) && options.maxBytes > 0) {
      return Math.floor(options.maxBytes)
    }
    const raw = process.env["TELEMETRY_SPOOL_MAX_BYTES"]
    if (raw !== undefined && raw.trim() !== "") {
      const parsed = Number(raw)
      if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed)
    }
    return DEFAULT_SPOOL_MAX_BYTES
  }

  function isProtected(type: string): boolean {
    return type === "audit.record@1" || type === "cost.line@2"
  }

  function isSpoolDroppedEvent(event: TelemetryEvent): boolean {
    return event.type === "telemetry.dropped@1" && event.data["reason"] === "spool_max_bytes"
  }

  function droppedLineFor(source: string, count: number): { readonly line: string; readonly bytes: number } | undefined {
    const candidate: TelemetryEvent = {
      specversion: "1.0",
      id: randomUUID(),
      time: new Date().toISOString(),
      type: "telemetry.dropped@1",
      source,
      data: { count, reason: "spool_max_bytes" },
    }
    const checked = validateEvent(candidate, catalogue)
    if (!checked.ok) return undefined
    const line = `${JSON.stringify(checked.value)}\n`
    return { line, bytes: Buffer.byteLength(line, "utf8") }
  }

  function writeAtomic(lines: readonly string[]): boolean {
    const tmpPath = `${path}.tmp.${process.pid}.${randomUUID()}`
    let fd: number | undefined
    try {
      const existed = existsSync(path)
      fd = openSync(tmpPath, "w", 0o600)
      try {
        fchmodSync(fd, 0o600)
      } catch {
        // Non-POSIX filesystems may omit fchmod.
      }
      const bytes = Buffer.from(lines.join(""), "utf8")
      let offset = 0
      while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset)
      fsyncSync(fd)
      closeSync(fd)
      fd = undefined
      renameSync(tmpPath, path)
      if (!existed) syncDirectory(dirname(path))
      return true
    } catch {
      if (fd !== undefined) {
        try {
          closeSync(fd)
        } catch {
          // Ignore close failure on error cleanup.
        }
      }
      try {
        rmSync(tmpPath, { force: true })
      } catch {
        // Ignore temp cleanup failure.
      }
      return false
    }
  }

  function appendLineDirect(line: string): boolean {
    const created = !existsSync(path)
    const fd = openSync(path, "a", 0o600)
    try {
      try {
        fchmodSync(fd, 0o600)
      } catch {
        // Non-POSIX filesystems may omit fchmod.
      }
      const bytes = Buffer.from(line, "utf8")
      let offset = 0
      while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    if (created) syncDirectory(dirname(path))
    return true
  }

  function writeBounded(event: TelemetryEvent, line: string): boolean {
    try {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
      repairTornTail(path)
      const maxBytes = resolveMaxBytes()
      const lineBytes = Buffer.byteLength(line, "utf8")
      const currentSize = existsSync(path) ? statSync(path).size : 0
      if (currentSize + lineBytes <= maxBytes) {
        return appendLineDirect(line)
      }

      const existing = readAll()
      const entries: { readonly index: number; readonly event: TelemetryEvent; readonly line: string; readonly bytes: number }[] = []
      let priorDropped = 0
      for (const item of existing) {
        if (isSpoolDroppedEvent(item)) {
          const prevCount = typeof item.data["count"] === "number" && Number.isFinite(item.data["count"]) ? item.data["count"] : 1
          priorDropped += prevCount
          continue
        }
        const itemLine = `${JSON.stringify(item)}\n`
        entries.push({ index: entries.length, event: item, line: itemLine, bytes: Buffer.byteLength(itemLine, "utf8") })
      }

      const protectedEntries = entries.filter((item) => isProtected(item.event.type))
      const evictableEntries = entries.filter((item) => !isProtected(item.event.type))
      const protectedBytes = protectedEntries.reduce((sum, item) => sum + item.bytes, 0)

      const newIsProtected = isProtected(event.type)
      let keepNew = newIsProtected
      let newlyDropped = 0

      if (!newIsProtected) {
        const minMarker = droppedLineFor(event.source, priorDropped + evictableEntries.length + 1)
        const minMarkerBytes = minMarker?.bytes ?? 0
        if (protectedBytes + lineBytes + minMarkerBytes <= maxBytes || protectedBytes + lineBytes <= maxBytes) {
          keepNew = true
        } else {
          keepNew = false
          newlyDropped += 1
        }
      }

      // Keep newest evictable entries that fit alongside protected entries, new entry (if kept), and dropped marker.
      const keptEvictable = [...evictableEntries]
      let evictableBytes = keptEvictable.reduce((sum, item) => sum + item.bytes, 0)
      const newBytes = keepNew ? lineBytes : 0

      while (keptEvictable.length > 0) {
        const totalDropped = priorDropped + newlyDropped
        const marker = totalDropped > 0 ? droppedLineFor(event.source, totalDropped) : undefined
        const markerBytes = marker?.bytes ?? 0
        if (protectedBytes + evictableBytes + newBytes + markerBytes <= maxBytes) break
        const oldest = keptEvictable.shift()!
        evictableBytes -= oldest.bytes
        newlyDropped += 1
      }

      // Check once more if adding the dropped marker pushes a non-protected new event over maxBytes.
      let totalDropped = priorDropped + newlyDropped
      let marker = totalDropped > 0 ? droppedLineFor(event.source, totalDropped) : undefined
      if (!newIsProtected && keepNew && marker !== undefined && protectedBytes + evictableBytes + newBytes + marker.bytes > maxBytes) {
        if (keptEvictable.length === 0) {
          keepNew = false
          newlyDropped += 1
          totalDropped = priorDropped + newlyDropped
          marker = droppedLineFor(event.source, totalDropped)
        }
      }

      const keptSet = new Set(keptEvictable.map((item) => item.index))
      const outLines: string[] = []
      for (const item of entries) {
        if (isProtected(item.event.type) || keptSet.has(item.index)) {
          outLines.push(item.line)
        }
      }
      if (keepNew) outLines.push(line)
      if (marker !== undefined) {
        const currentTotal = outLines.reduce((sum, item) => sum + Buffer.byteLength(item, "utf8"), 0)
        if (currentTotal + marker.bytes <= maxBytes || newIsProtected) {
          if (currentTotal + marker.bytes <= maxBytes) outLines.push(marker.line)
        }
      }

      return writeAtomic(outLines)
    } catch {
      return false
    }
  }

  return {
    path,
    checkWritable() {
      try {
        mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
        const fd = openSync(path, "a", 0o600)
        closeSync(fd)
        return true
      } catch {
        return false
      }
    },
    append(event) {
      let checked
      try {
        checked = validateEvent(event, catalogue)
      } catch {
        return { ok: false, reason: "invalid", problems: ["the event could not be read"] }
      }
      if (!checked.ok) return { ok: false, reason: "invalid", problems: checked.problems }

      let line: string
      try {
        line = `${JSON.stringify(checked.value)}\n`
      } catch {
        return { ok: false, reason: "invalid", problems: ["the event is not JSON"] }
      }
      if (!writeBounded(checked.value, line)) return { ok: false, reason: "unavailable" }
      if (checked.value.type === "audit.record@1") {
        loadChains()
        const row = checked.value.data as unknown as AuditRecord
        chains.set(row.chain, { seq: row.seq, hash: row.hash })
      }
      return { ok: true, id: checked.value.id }
    },
    appendAudit(input) {
      loadChains()
      const tip = chains.get(input.record.chain)
      const seq = tip === undefined ? 1 : tip.seq + 1
      const prevHash = tip === undefined ? GENESIS_PREV_HASH : tip.hash
      let sealed: AuditRecord
      let event: TelemetryEvent
      try {
        sealed = sealAuditRecord({ ...input.record, seq, prev_hash: prevHash })
        event = createEvent({
          type: "audit.record@1",
          source: input.source,
          ...(input.subjects === undefined ? {} : { subjects: input.subjects }),
          ...(input.traceparent === undefined ? {} : { traceparent: input.traceparent }),
          ...(input.tracestate === undefined ? {} : { tracestate: input.tracestate }),
          ...(input.content === undefined ? {} : { content: input.content }),
          id: input.id ?? randomUUID(),
          time: sealed.at,
          fields: sealed as unknown as Readonly<Record<string, unknown>>,
          catalogue,
        })
      } catch (error) {
        return { ok: false, reason: "invalid", problems: [error instanceof Error ? error.message : String(error)] }
      }
      let line: string
      try {
        line = `${JSON.stringify(event)}\n`
      } catch {
        return { ok: false, reason: "invalid", problems: ["the audit event is not JSON"] }
      }
      if (!writeBounded(event, line)) return { ok: false, reason: "unavailable" }
      chains.set(sealed.chain, { seq: sealed.seq, hash: sealed.hash })
      return { ok: true, id: event.id, record: sealed }
    },
    read: readAll,
  }
}
