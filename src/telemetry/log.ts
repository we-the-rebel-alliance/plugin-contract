/**
 * The local, append-only spool every plugin writes into its data directory (decision 0053 §§2, 10, 16).
 *
 * One line is one CloudEvents 1.0 JSON record, fsynced before `append` or `appendAudit` returns. `appendAudit`
 * maintains monotonic `(seq, prev_hash)` chains per `chain` across reopens, sealing each row with
 * `sha256(canonical_json(row without hash))` and failing closed when the spool cannot be written.
 */
import { randomUUID } from "node:crypto"
import { closeSync, existsSync, fchmodSync, fstatSync, fsyncSync, ftruncateSync, mkdirSync, openSync, readFileSync, readSync, writeSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { GENESIS_PREV_HASH, sealAuditRecord, type AuditRecord, type AuditRecordInput } from "./audit.ts"
import { CONTRACT_CATALOGUES, type EventContentLevel, type TelemetryCatalogue, type TelemetryEvent } from "./definition.ts"
import { createEvent, type TelemetrySource } from "./envelope.ts"
import type { TelemetrySubject } from "./subject.ts"
import { validateEvent } from "./validate.ts"

/** Where the spool lives and which catalogue(s) it validates against. */
export interface EventLogOptions {
  /** The JSON Lines spool file. Its parent directory is created when missing. */
  readonly path: string
  /** Catalogue(s) to validate against; `CONTRACT_CATALOGUES` by default. */
  readonly catalogue?: TelemetryCatalogue | undefined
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

  function writeLine(line: string): boolean {
    try {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
      repairTornTail(path)
      const created = !existsSync(path)
      const fd = openSync(path, "a", 0o600)
      try {
        try {
          fchmodSync(fd, 0o600)
        } catch {
          // Non-POSIX filesystems may omit fchmod.
        }
        const bytes = Buffer.from(line)
        let offset = 0
        while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset)
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }
      if (created) syncDirectory(dirname(path))
      return true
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
      if (!writeLine(line)) return { ok: false, reason: "unavailable" }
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
      if (!writeLine(line)) return { ok: false, reason: "unavailable" }
      chains.set(sealed.chain, { seq: sealed.seq, hash: sealed.hash })
      return { ok: true, id: event.id, record: sealed }
    },
    read: readAll,
  }
}
