import assert from "node:assert/strict"
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import {
  encodeOtlpLogs,
  KitError,
  main,
  parseOtlpHeaders,
  readShipState,
  resolveShipConfig,
  resolveShipEndpoint,
  runShip,
  SHIP_STATE_FILENAME,
  shipSpools,
  writeShipState,
} from "../src/kit.ts"
import { fromOtlpLogRecord, logRecords, type OtlpExportLogsServiceRequest, type TelemetryEvent } from "../src/telemetry.ts"

function sampleEvent(id: string, seq: number, extra: Partial<TelemetryEvent> = {}): TelemetryEvent {
  return {
    specversion: "1.0",
    id,
    time: `2026-12-30T10:00:0${seq % 10}.123456789Z`,
    type: "plugin.refused@1",
    source: "plugin://demo/0.1.0",
    traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
    subjects: { agent: "build", session: "ses_abc123" },
    content: "metadata",
    data: {
      method: "events_list",
      method_class: "read",
      effect: "none",
      account: "work",
      consumer: "build",
      allowed_by: "rule",
      outcome: "INPUT_INVALID",
      duration_ms: seq,
    },
    ...extra,
  }
}

interface CapturedRequest {
  readonly method: string
  readonly url: string
  readonly headers: Readonly<Record<string, string | string[] | undefined>>
  readonly body: string
}

async function startCollector(
  handler?: (req: CapturedRequest, res: ServerResponse) => void,
): Promise<{
  readonly url: string
  readonly requests: CapturedRequest[]
  readonly close: () => Promise<void>
}> {
  const requests: CapturedRequest[] = []
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => {
      const captured: CapturedRequest = {
        method: req.method ?? "",
        url: req.url ?? "",
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      }
      requests.push(captured)
      if (handler !== undefined) {
        handler(captured, res)
        return
      }
      res.writeHead(200, { "content-type": "application/json" })
      res.end("{}")
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()))
  const address = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  }
}

function makeTempDataDir(prefix = "plugin-kit-ship-"): { readonly dir: string; readonly cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

function writeSpool(dataDir: string, plugin: string, content: string): string {
  const pluginDir = join(dataDir, plugin)
  mkdirSync(pluginDir, { recursive: true })
  const spoolPath = join(pluginDir, "events.jsonl")
  writeFileSync(spoolPath, content, "utf8")
  return spoolPath
}

describe("plugin-kit ship config and collector validation", () => {
  test("resolveShipEndpoint normalises /v1/logs without duplicating it", () => {
    assert.equal(resolveShipEndpoint("https://otel.example.com"), "https://otel.example.com/v1/logs")
    assert.equal(resolveShipEndpoint("https://otel.example.com/"), "https://otel.example.com/v1/logs")
    assert.equal(resolveShipEndpoint("https://otel.example.com/ingest"), "https://otel.example.com/ingest/v1/logs")
    assert.equal(resolveShipEndpoint("https://otel.example.com/v1/logs"), "https://otel.example.com/v1/logs")
    assert.equal(resolveShipEndpoint("https://otel.example.com/ingest/v1/logs/"), "https://otel.example.com/ingest/v1/logs")
  })

  test("parseOtlpHeaders parses comma-separated pairs with percent-decoding and rejects control chars", () => {
    assert.deepEqual(parseOtlpHeaders("x-tenant=acme, x-token=abc%3D123%20ok"), {
      "x-tenant": "acme",
      "x-token": "abc=123 ok",
    })
    assert.deepEqual(parseOtlpHeaders(undefined), {})
    assert.throws(() => parseOtlpHeaders("badentry"), KitError)
    assert.throws(() => parseOtlpHeaders("x-bad=foo%0d%0abar"), KitError)
  })

  test("validateCollectorAddress refuses public plain HTTP, metadata IPs, link-local, and private IPs unless opted in", () => {
    assert.throws(
      () => resolveShipConfig({ endpoint: "http://collector.example.com:4318", env: {} }),
      (err: unknown) => err instanceof KitError && err.code === "KIT_SHIP_ENDPOINT",
    )
    assert.throws(
      () => resolveShipConfig({ endpoint: "http://169.254.169.254/latest", env: {} }),
      (err: unknown) => err instanceof KitError && err.code === "KIT_SHIP_ENDPOINT" && err.message.includes("metadata_ip_refused"),
    )
    assert.throws(
      () => resolveShipConfig({ endpoint: "https://169.254.169.254/v1/logs", env: { TELEMETRY_OTLP_ALLOW_PRIVATE: "true" } }),
      (err: unknown) => err instanceof KitError && err.code === "KIT_SHIP_ENDPOINT" && err.message.includes("metadata_ip_refused"),
    )
    assert.throws(
      () => resolveShipConfig({ endpoint: "http://169.254.10.20:4318", env: { TELEMETRY_OTLP_ALLOW_PRIVATE: "true" } }),
      (err: unknown) => err instanceof KitError && err.code === "KIT_SHIP_ENDPOINT" && err.message.includes("link_local_refused"),
    )
    assert.throws(
      () => resolveShipConfig({ endpoint: "http://10.0.0.5:4318", env: {} }),
      (err: unknown) => err instanceof KitError && err.code === "KIT_SHIP_ENDPOINT" && err.message.includes("TELEMETRY_OTLP_ALLOW_PRIVATE"),
    )
    const allowedPrivate = resolveShipConfig({
      endpoint: "http://10.0.0.5:4318",
      env: { TELEMETRY_OTLP_ALLOW_PRIVATE: "true" },
    })
    assert.equal(allowedPrivate.logsUrl, "http://10.0.0.5:4318/v1/logs")
    assert.equal(allowedPrivate.allowPrivate, true)

    const allowedPublicHttps = resolveShipConfig({ endpoint: "https://otel.example.com", env: {} })
    assert.equal(allowedPublicHttps.logsUrl, "https://otel.example.com/v1/logs")
  })

  test("bearer-file auth requires TELEMETRY_OTLP_BEARER_TOKEN_FILE and rejects unknown auth modes", () => {
    assert.throws(
      () => resolveShipConfig({ endpoint: "http://127.0.0.1:4318", env: { TELEMETRY_OTLP_AUTH: "bearer-file" } }),
      (err: unknown) => err instanceof KitError && err.code === "KIT_SHIP_CONFIG",
    )
    assert.throws(
      () => resolveShipConfig({ endpoint: "http://127.0.0.1:4318", env: { TELEMETRY_OTLP_AUTH: "basic" } }),
      (err: unknown) => err instanceof KitError && err.code === "KIT_SHIP_CONFIG",
    )
  })
})

describe("plugin-kit ship OTLP shipping, cursors and resilience", () => {
  test("ships exact Decision 0053 OTLP/HTTP JSON round-tripping through fromOtlpLogRecord and resumes durably across runs", async () => {
    const tmp = makeTempDataDir()
    const collector = await startCollector()
    try {
      const ev1 = sampleEvent("00000000-0000-4000-8000-000000000001", 1)
      const ev2 = sampleEvent("00000000-0000-4000-8000-000000000002", 2)
      const spoolPath = writeSpool(tmp.dir, "demo", `${JSON.stringify(ev1)}\n${JSON.stringify(ev2)}\n`)

      const config = resolveShipConfig({
        dataDir: tmp.dir,
        endpoint: collector.url,
        env: { OTEL_EXPORTER_OTLP_HEADERS: "x-org=rebel,x-env=prod" },
      })
      const first = await shipSpools(config)
      assert.equal(first.ok, true)
      assert.equal(first.filesScanned, 1)
      assert.equal(first.eventsShipped, 2)
      assert.equal(first.batchesSent, 1)
      assert.equal(collector.requests.length, 1)

      const req = collector.requests[0]!
      assert.equal(req.method, "POST")
      assert.equal(req.url, "/v1/logs")
      assert.equal(req.headers["content-type"], "application/json")
      assert.equal(req.headers["x-org"], "rebel")
      assert.equal(req.headers["x-env"], "prod")

      const wire = JSON.parse(req.body) as OtlpExportLogsServiceRequest
      const decoded = logRecords(wire).map((record) => fromOtlpLogRecord(record).event)
      assert.deepEqual(decoded, [ev1, ev2])
      assert.deepEqual(encodeOtlpLogs([ev1, ev2], "demo"), wire)

      // Durable state written with 0o600 mode and exact byte offset.
      const statePath = join(tmp.dir, SHIP_STATE_FILENAME)
      assert.equal(statSync(statePath).mode & 0o777, 0o600)
      const state = readShipState(tmp.dir)
      assert.equal(state.files["demo/events.jsonl"]?.offset, statSync(spoolPath).size)

      // Second run without new events sends nothing.
      const second = await shipSpools(config)
      assert.equal(second.ok, true)
      assert.equal(second.eventsShipped, 0)
      assert.equal(second.batchesSent, 0)
      assert.equal(collector.requests.length, 1)

      // Appending one new event ships only the new event, never re-sending ev1/ev2.
      const ev3 = sampleEvent("00000000-0000-4000-8000-000000000003", 3)
      appendFileSync(spoolPath, `${JSON.stringify(ev3)}\n`, "utf8")
      const third = await shipSpools(config)
      assert.equal(third.ok, true)
      assert.equal(third.eventsShipped, 1)
      assert.equal(collector.requests.length, 2)
      const decodedThird = logRecords(JSON.parse(collector.requests[1]!.body) as OtlpExportLogsServiceRequest).map(
        (record) => fromOtlpLogRecord(record).event,
      )
      assert.deepEqual(decodedThird, [ev3])
    } finally {
      await collector.close()
      tmp.cleanup()
    }
  })

  test("handles file rotation (new inode) and file truncation (size < offset) cleanly", async () => {
    const tmp = makeTempDataDir()
    const collector = await startCollector()
    try {
      const ev1 = sampleEvent("00000000-0000-4000-8000-000000000011", 1)
      const ev2 = sampleEvent("00000000-0000-4000-8000-000000000012", 2)
      const spoolPath = writeSpool(tmp.dir, "demo", `${JSON.stringify(ev1)}\n${JSON.stringify(ev2)}\n`)
      const config = resolveShipConfig({ dataDir: tmp.dir, endpoint: `${collector.url}/v1/logs`, env: {} })

      const first = await shipSpools(config)
      assert.equal(first.eventsShipped, 2)

      // Truncate in place to a single shorter event (same inode, stat.size < offset).
      const ev3 = sampleEvent("00000000-0000-4000-8000-000000000013", 3)
      writeFileSync(spoolPath, `${JSON.stringify(ev3)}\n`, "utf8")
      const afterTruncate = await shipSpools(config)
      assert.equal(afterTruncate.ok, true)
      assert.equal(afterTruncate.eventsShipped, 1)
      assert.equal(afterTruncate.files[0]?.rotated, true)

      // Rotate by renaming old file (holding its inode) and creating a fresh file with two larger events (new inode, size > offset).
      renameSync(spoolPath, `${spoolPath}.1`)
      const ev4 = sampleEvent("00000000-0000-4000-8000-000000000014", 4)
      const ev5 = sampleEvent("00000000-0000-4000-8000-000000000015", 5)
      writeFileSync(spoolPath, `${JSON.stringify(ev4)}\n${JSON.stringify(ev5)}\n`, "utf8")
      const afterRotate = await shipSpools(config)
      assert.equal(afterRotate.ok, true)
      assert.equal(afterRotate.eventsShipped, 2)
      assert.equal(afterRotate.files[0]?.rotated, true)

      const ids = collector.requests.flatMap((req) =>
        logRecords(JSON.parse(req.body) as OtlpExportLogsServiceRequest).map((rec) => fromOtlpLogRecord(rec).event.id),
      )
      assert.deepEqual(ids, [ev1.id, ev2.id, ev3.id, ev4.id, ev5.id])
    } finally {
      await collector.close()
      tmp.cleanup()
    }
  })

  test("re-reads TELEMETRY_OTLP_BEARER_TOKEN_FILE on each batch so rotated tokens work without restart", async () => {
    const tmp = makeTempDataDir()
    const tokenFile = join(tmp.dir, "otlp.token")
    writeFileSync(tokenFile, "token-alpha-1\n", { mode: 0o600 })
    const seenAuth: string[] = []
    const collector = await startCollector((req, res) => {
      seenAuth.push(String(req.headers["authorization"] ?? ""))
      // Rotate the bearer token on disk after batch 1 arrives.
      if (seenAuth.length === 1) writeFileSync(tokenFile, "token-beta-2\n", { mode: 0o600 })
      res.writeHead(200, { "content-type": "application/json" })
      res.end("{}")
    })
    try {
      const ev1 = sampleEvent("00000000-0000-4000-8000-000000000021", 1)
      const ev2 = sampleEvent("00000000-0000-4000-8000-000000000022", 2)
      writeSpool(tmp.dir, "demo", `${JSON.stringify(ev1)}\n${JSON.stringify(ev2)}\n`)

      const config = resolveShipConfig({
        dataDir: tmp.dir,
        endpoint: collector.url,
        batchSize: 1,
        env: {
          TELEMETRY_OTLP_AUTH: "bearer-file",
          TELEMETRY_OTLP_BEARER_TOKEN_FILE: tokenFile,
          OTEL_EXPORTER_OTLP_HEADERS: "Authorization=Bearer stale-header",
        },
      })
      const summary = await shipSpools(config)
      assert.equal(summary.ok, true)
      assert.equal(summary.batchesSent, 2)
      assert.deepEqual(seenAuth, ["Bearer token-alpha-1", "Bearer token-beta-2"])
    } finally {
      await collector.close()
      tmp.cleanup()
    }
  })

  test("skips malformed complete lines and does not advance past a partial trailing line", async () => {
    const tmp = makeTempDataDir()
    const collector = await startCollector()
    try {
      const ev1 = sampleEvent("00000000-0000-4000-8000-000000000031", 1)
      const ev2 = sampleEvent("00000000-0000-4000-8000-000000000032", 2)
      const ev2Json = JSON.stringify(ev2)
      const splitAt = Math.floor(ev2Json.length / 2)
      const firstHalf = ev2Json.slice(0, splitAt)
      const secondHalf = ev2Json.slice(splitAt)

      const spoolPath = writeSpool(
        tmp.dir,
        "demo",
        `${JSON.stringify(ev1)}\n{not-json}\n{"specversion":"1.0","missing":"fields"}\n${firstHalf}`,
      )
      const config = resolveShipConfig({ dataDir: tmp.dir, endpoint: collector.url, env: {} })

      const first = await shipSpools(config)
      assert.equal(first.ok, true)
      assert.equal(first.eventsShipped, 1)
      assert.equal(first.eventsSkipped, 2)

      const expectedOffsetAfterComplete =
        Buffer.byteLength(`${JSON.stringify(ev1)}\n{not-json}\n{"specversion":"1.0","missing":"fields"}\n`, "utf8")
      assert.equal(readShipState(tmp.dir).files["demo/events.jsonl"]?.offset, expectedOffsetAfterComplete)

      // Complete the trailing line and ship again: ev2 ships cleanly, ev1 is never re-sent.
      appendFileSync(spoolPath, `${secondHalf}\n`, "utf8")
      const second = await shipSpools(config)
      assert.equal(second.ok, true)
      assert.equal(second.eventsShipped, 1)
      assert.equal(second.eventsSkipped, 0)

      const ids = collector.requests.flatMap((req) =>
        logRecords(JSON.parse(req.body) as OtlpExportLogsServiceRequest).map((rec) => fromOtlpLogRecord(rec).event.id),
      )
      assert.deepEqual(ids, [ev1.id, ev2.id])
    } finally {
      await collector.close()
      tmp.cleanup()
    }
  })

  test("non-2xx response leaves failed batch cursor unadvanced and preserves earlier succeeded batch cursor", async () => {
    const tmp = makeTempDataDir()
    let failSecond = true
    let calls = 0
    const collector = await startCollector((_req, res) => {
      calls += 1
      if (calls === 2 && failSecond) {
        res.writeHead(503, { "content-type": "text/plain" })
        res.end("unavailable")
        return
      }
      res.writeHead(200, { "content-type": "application/json" })
      res.end("{}")
    })
    try {
      const ev1 = sampleEvent("00000000-0000-4000-8000-000000000041", 1)
      const ev2 = sampleEvent("00000000-0000-4000-8000-000000000042", 2)
      writeSpool(tmp.dir, "demo", `${JSON.stringify(ev1)}\n${JSON.stringify(ev2)}\n`)
      const config = resolveShipConfig({ dataDir: tmp.dir, endpoint: collector.url, batchSize: 1, env: {} })

      const failed = await shipSpools(config)
      assert.equal(failed.ok, false)
      assert.equal(failed.eventsShipped, 1)
      assert.equal(failed.batchesSent, 1)
      assert.match(failed.errors[0] ?? "", /HTTP 503/)
      const offsetAfterBatch1 = Buffer.byteLength(`${JSON.stringify(ev1)}\n`, "utf8")
      assert.equal(readShipState(tmp.dir).files["demo/events.jsonl"]?.offset, offsetAfterBatch1)

      // Retry after collector recovers: only ev2 is sent.
      failSecond = false
      const recovered = await shipSpools(config)
      assert.equal(recovered.ok, true)
      assert.equal(recovered.eventsShipped, 1)
      assert.equal(recovered.batchesSent, 1)

      // Request 3 (the retry) carried only ev2.
      const retriedIds = logRecords(JSON.parse(collector.requests[2]!.body) as OtlpExportLogsServiceRequest).map(
        (rec) => fromOtlpLogRecord(rec).event.id,
      )
      assert.deepEqual(retriedIds, [ev2.id])
    } finally {
      await collector.close()
      tmp.cleanup()
    }
  })

  test("refuses HTTP redirects via redirect: error and leaves cursor unadvanced", async () => {
    const tmp = makeTempDataDir()
    const collector = await startCollector((_req, res) => {
      res.writeHead(307, { location: "https://evil.example.test/v1/logs" })
      res.end()
    })
    try {
      const ev1 = sampleEvent("00000000-0000-4000-8000-000000000051", 1)
      writeSpool(tmp.dir, "demo", `${JSON.stringify(ev1)}\n`)
      const config = resolveShipConfig({ dataDir: tmp.dir, endpoint: collector.url, env: {} })

      const summary = await shipSpools(config)
      assert.equal(summary.ok, false)
      assert.equal(summary.eventsShipped, 0)
      assert.equal(existsSync(join(tmp.dir, SHIP_STATE_FILENAME)), false)
    } finally {
      await collector.close()
      tmp.cleanup()
    }
  })

  test("--dry-run validates and encodes batches without HTTP POST or advancing cursor", async () => {
    const tmp = makeTempDataDir()
    const collector = await startCollector()
    try {
      const ev1 = sampleEvent("00000000-0000-4000-8000-000000000061", 1)
      writeSpool(tmp.dir, "demo", `${JSON.stringify(ev1)}\n`)
      const config = resolveShipConfig({ dataDir: tmp.dir, endpoint: collector.url, dryRun: true, env: {} })

      const summary = await shipSpools(config)
      assert.equal(summary.ok, true)
      assert.equal(summary.dryRun, true)
      assert.equal(summary.eventsShipped, 1)
      assert.equal(summary.batchesSent, 1)
      assert.equal(summary.files[0]?.offset, 0)
      assert.equal(collector.requests.length, 0)
      assert.equal(existsSync(join(tmp.dir, SHIP_STATE_FILENAME)), false)
    } finally {
      await collector.close()
      tmp.cleanup()
    }
  })

  test("writeShipState and readShipState round-trip atomically and ignore corrupt files", () => {
    const tmp = makeTempDataDir()
    try {
      writeShipState(tmp.dir, { version: 1, files: { "demo/events.jsonl": { inode: 42, size: 100, offset: 80 } } })
      assert.deepEqual(readShipState(tmp.dir), { version: 1, files: { "demo/events.jsonl": { inode: 42, size: 100, offset: 80 } } })
      writeFileSync(join(tmp.dir, SHIP_STATE_FILENAME), "not-json", "utf8")
      assert.deepEqual(readShipState(tmp.dir), { version: 1, files: {} })
    } finally {
      tmp.cleanup()
    }
  })

  test("CLI main wires ship flags (--dir, --endpoint, --batch, --once, --dry-run, --json) and watch shutdown", async () => {
    const tmp = makeTempDataDir()
    const collector = await startCollector()
    try {
      const ev1 = sampleEvent("00000000-0000-4000-8000-000000000071", 1)
      writeSpool(tmp.dir, "demo", `${JSON.stringify(ev1)}\n`)

      let out = ""
      let err = ""
      const code = await main(
        ["ship", "--dir", tmp.dir, "--endpoint", collector.url, "--batch", "50", "--once", "--json"],
        { stdout: (t) => (out += t), stderr: (t) => (err += t) },
      )
      assert.equal(code, 0, err)
      const parsed = JSON.parse(out) as { ok: boolean; eventsShipped: number; endpoint: string }
      assert.equal(parsed.ok, true)
      assert.equal(parsed.eventsShipped, 1)
      assert.equal(parsed.endpoint, `${collector.url}/v1/logs`)

      // Usage errors return exit code 2.
      let conflictErr = ""
      const conflictCode = await main(["ship", "--once", "--watch", "--endpoint", collector.url], {
        stdout: () => {},
        stderr: (t) => (conflictErr += t),
      })
      assert.equal(conflictCode, 2)
      assert.match(conflictErr, /KIT_USAGE/)

      const badBatchCode = await main(["ship", "--batch", "1001", "--endpoint", collector.url], {
        stdout: () => {},
        stderr: () => {},
      })
      assert.equal(badBatchCode, 2)

      // Watch mode flushes and shuts down cleanly when aborted.
      const ev2 = sampleEvent("00000000-0000-4000-8000-000000000072", 2)
      appendFileSync(join(tmp.dir, "demo", "events.jsonl"), `${JSON.stringify(ev2)}\n`, "utf8")
      const controller = new AbortController()
      let watchOut = ""
      const watchCode = await runShip(
        {
          dir: tmp.dir,
          io: {
            stdout: (t) => {
              watchOut += t
              controller.abort()
            },
            stderr: () => {},
          },
          conformance: async () => {
            throw new Error("unused")
          },
          git: async () => ({ code: 0, stdout: "", stderr: "" }),
          now: () => new Date(),
          json: true,
        },
        {
          dataDir: tmp.dir,
          endpoint: collector.url,
          watch: true,
          intervalSec: 60,
          env: {},
          shipOptions: { signal: controller.signal },
        },
      )
      assert.equal(watchCode, 0)
      const watchLine = JSON.parse(watchOut.trim()) as { ok: boolean; eventsShipped: number }
      assert.equal(watchLine.ok, true)
      assert.equal(watchLine.eventsShipped, 1)
    } finally {
      await collector.close()
      tmp.cleanup()
    }
  })
})
