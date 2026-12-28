import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { redactReason } from "../src/accounts/status.ts"
import { openExecutionJournal, openUnavailableExecutionJournal } from "../src/internal/execution/journal.ts"
import { boundedSecretKinds, SECRET_SCAN_LIMIT, secretKinds } from "../src/internal/secrets.ts"
import { jsonSchemaNumberEvaluation, VALIDATOR_STEP_LIMIT } from "../src/internal/validator.ts"
import { checkManifest } from "../src/manifest.ts"
import { permissionInputSummary } from "../src/register/assertions.ts"
import { createMcpActionAllowance, installMcpGuard, type McpPermissionEvaluation } from "../src/register/mcp-guard.ts"
import { currentMethodAllowance, methodAllowanceCovers, runWithMethodAllowance } from "../src/register/method-allowance.ts"
import { manifest } from "./support/manifest.ts"

describe("bounded scans, validator limits and redaction", () => {
  test("boundedSecretKinds never passes more than SECRET_SCAN_LIMIT characters to the detector", () => {
    const seen: number[] = []
    const spy = (value: unknown): string[] => {
      if (typeof value === "string") seen.push(value.length)
      return secretKinds(value)
    }
    const long = "a.".repeat(32_000)
    assert.deepEqual(boundedSecretKinds(long, SECRET_SCAN_LIMIT, spy), [])
    assert.deepEqual(seen, [SECRET_SCAN_LIMIT])
  })

  test("permissionInputSummary redacts early and tail secrets and omits middle bytes outside the scan windows", () => {
    const early = ["sk", "proj", "0123456789abcdefghijkl"].join("-")
    const mid = ["sk", "proj", "mmmmmmmmmmmm0123456789"].join("-")
    const late = ["sk", "proj", "zzzzzzzzzzzz0123456789"].join("-")
    const summaryEarly = permissionInputSummary({ body: `${early} ${"x".repeat(10_000)}` })
    assert.equal(summaryEarly["body"], "[redacted]")
    const summaryLate = permissionInputSummary({ body: `${"x".repeat(SECRET_SCAN_LIMIT + 500)} ${late}` })
    assert.equal(summaryLate["body"], "[redacted]")
    const summaryMiddle = permissionInputSummary({ body: `${"a".repeat(SECRET_SCAN_LIMIT + 500)} ${mid} ${"b".repeat(SECRET_SCAN_LIMIT + 500)}` })
    assert.equal(typeof summaryMiddle["body"], "string")
    const middleText = String(summaryMiddle["body"])
    assert.equal(middleText.includes("mmmm"), false)
    assert.equal(middleText.startsWith("aaa"), true)
    assert.equal(middleText.endsWith("bbb"), true)
    assert.match(middleText, /\(\d+ of \d+ chars omitted; full text in call input\)/)
  })

  test("redactReason keeps the prefix before the first finding and never leaks secrets", () => {
    const googleKey = ["AIza", "0123456789abcdefghijklmnopqrstuvwx"].join("")
    const gitlabTok = ["glpat", "0123456789abcdefghijkl"].join("-")
    const awsKey = ["AKIA", "0123456789ABCDEF"].join("")
    const pgUrl = ["postgres", "://app:", "samplepass", "@db.example/main"].join("")
    assert.equal(redactReason(`provider said: bad key ${googleKey}`), "provider said: bad key [redacted]")
    assert.equal(redactReason(`provider said: bad token ${gitlabTok}`), "provider said: bad token [redacted]")
    assert.equal(redactReason(`provider said: ${pgUrl}`), "provider said: [redacted]")
    assert.equal(redactReason(`provider said: id ${awsKey}`), "provider said: id [redacted]")
    assert.equal(redactReason("password=sample-value-123456"), "password= [redacted]")
    assert.equal(redactReason("x-api-key: sample-value-123456"), "[redacted]")
    assert.equal(redactReason('{"client_secret":"sample-value-123456"}'), '{"client_secret":" [redacted]')
    assert.equal(redactReason("token: expired_token"), "token: [redacted]")
    assert.equal(redactReason("secret: not_found"), "secret: [redacted]")
    const longLate = `${"ok ".repeat(200)}${googleKey}`
    const cutLate = redactReason(longLate)
    assert.ok(cutLate.length <= 160, `expected <= 160 chars, got ${cutLate.length}`)
    assert.equal(cutLate.includes("AIza"), false)
    assert.ok(cutLate.endsWith("…"))
    const longLate2 = `${"ok ".repeat(2_000)}${googleKey}`
    assert.ok(redactReason(longLate2).length <= 160)
    assert.equal(redactReason(longLate2).includes("AIza"), false)
  })

  test("permissionInputSummary enforces one shared 16,384-character scan budget across nested strings", () => {
    const big = "a.".repeat(2_000)
    const nested: Record<string, unknown> = {}
    for (let i = 0; i < 6; i += 1) {
      nested[`g${i}`] = [big, big, big, big]
    }
    const summary = permissionInputSummary(nested)
    assert.match(JSON.stringify(summary), /\[not shown\]/)
  })

  test("validator checks maxItems before uniqueItems, compares canonical JSON, and enforces the step limit", () => {
    const overMaxSchema = {
      type: "array",
      maxItems: 5,
      uniqueItems: true,
      items: { type: "number", multipleOf: 1 },
    }
    const stepsOver = { count: 0 }
    const over = jsonSchemaNumberEvaluation(overMaxSchema, [1, 1, 1, 1, 1, 1], { steps: stepsOver })
    assert.equal(over.valid, false)
    assert.equal(over.issues.some((issue) => /at most 5 items/.test(issue.message)), true)
    assert.equal(over.issues.some((issue) => /duplicate items/.test(issue.message)), false)

    const dupSchema = {
      type: "array",
      uniqueItems: true,
      items: { type: "object", properties: { n: { type: "number", multipleOf: 1 } } },
    }
    const dup = jsonSchemaNumberEvaluation(dupSchema, [{ a: 1, b: 2, n: 1 }, { b: 2, a: 1, n: 1 }])
    assert.equal(dup.valid, false)
    assert.equal(dup.issues.some((issue) => /duplicate items/.test(issue.message)), true)

    const recursiveSchema = {
      $defs: {
        node: {
          anyOf: [
            { type: "number", multipleOf: 1 },
            { type: "object", properties: { left: { $ref: "#/$defs/node" }, right: { $ref: "#/$defs/node" } } },
            { type: "object", properties: { left: { $ref: "#/$defs/node" }, right: { $ref: "#/$defs/node" } } },
          ],
        },
      },
      $ref: "#/$defs/node",
    }
    let nested: unknown = "leaf"
    for (let i = 0; i < 16; i += 1) nested = { left: nested, right: nested }
    const stepsRec = { count: 0 }
    const limited = jsonSchemaNumberEvaluation(recursiveSchema, nested, { steps: stepsRec, stepLimit: 250 })
    assert.equal(limited.valid, false)
    assert.equal(stepsRec.count, 253)
    assert.equal(limited.valid, false)
    assert.equal(stepsRec.count, 253)
    assert.equal(limited.issues.some((issue) => /step limit/.test(issue.message)), true)
    assert.equal(VALIDATOR_STEP_LIMIT, 250_000)

    const negatedRecursive = {
      $defs: recursiveSchema.$defs,
      not: { $ref: "#/$defs/node" },
    }
    const negatedLimited = jsonSchemaNumberEvaluation(negatedRecursive, nested, { stepLimit: 250 })
    assert.equal(negatedLimited.valid, false, "step-limit exhaustion inside `not` must never accept")
    assert.equal(negatedLimited.issues.some((issue) => /step limit/.test(issue.message)), true)

    const ifThenFalse = {
      $defs: recursiveSchema.$defs,
      if: { $ref: "#/$defs/node" },
      then: false,
    }
    const ifLimited = jsonSchemaNumberEvaluation(ifThenFalse, nested, { stepLimit: 250 })
    assert.equal(ifLimited.valid, false, "step-limit exhaustion inside `if` must never accept")
    assert.equal(ifLimited.issues.some((issue) => /step limit/.test(issue.message)), true)
  })

  test("methodAllowanceCovers enforces exact class match (plus read), never spending, plugin identity, and active lifetime", async () => {
    let detached: ReturnType<typeof import("../src/register/method-allowance.ts").currentMethodAllowance>
    const result = await runWithMethodAllowance(
      { plugin: "alpha", method: "remove", methodClass: "delete", asked: true, sessionID: "s1", agent: "build", messageID: "m1" },
      async () => {
        const { currentMethodAllowance } = await import("../src/register/method-allowance.ts")
        const live = currentMethodAllowance()
        detached = live
        assert.equal(methodAllowanceCovers(live, { plugin: "alpha", sessionID: "s1", agent: "build", vendorClass: "read", vendorForced: true }), true)
        assert.equal(methodAllowanceCovers(live, { plugin: "alpha", sessionID: "s1", agent: "build", vendorClass: "delete", vendorForced: true }), true)
        assert.equal(methodAllowanceCovers(live, { plugin: "alpha", sessionID: "s1", agent: "build", vendorClass: "send", vendorForced: true }), false)
        assert.equal(methodAllowanceCovers(live, { plugin: "alpha", sessionID: "s1", agent: "build", vendorClass: "share", vendorForced: true }), false)
        assert.equal(methodAllowanceCovers(live, { plugin: "alpha", sessionID: "s1", agent: "build", vendorClass: "export", vendorForced: true }), false)
        assert.equal(methodAllowanceCovers(live, { plugin: "alpha", sessionID: "s1", agent: "build", vendorClass: "write", vendorForced: false, vendorSpending: true }), false)
        assert.equal(methodAllowanceCovers(live, { plugin: "alpha", sessionID: "s1", agent: "build", vendorClass: "delete", vendorForced: true, vendorSpending: true }), false)
        assert.equal(methodAllowanceCovers(live, { plugin: "beta", sessionID: "s1", agent: "build", vendorClass: "read", vendorForced: false }), false)
        return "ok"
      },
    )
    assert.equal(result, "ok")
    assert.equal(methodAllowanceCovers(detached, { plugin: "alpha", sessionID: "s1", agent: "build", vendorClass: "read", vendorForced: false }), false)

    await runWithMethodAllowance(
      { plugin: "alpha", method: "tidy", methodClass: "write", asked: false, sessionID: "s1", agent: "build", messageID: "m2" },
      async () => {
        const { currentMethodAllowance } = await import("../src/register/method-allowance.ts")
        const live = currentMethodAllowance()
        assert.equal(methodAllowanceCovers(live, { plugin: "alpha", sessionID: "s1", agent: "build", vendorClass: "read", vendorForced: false }), true)
        assert.equal(methodAllowanceCovers(live, { plugin: "alpha", sessionID: "s1", agent: "build", vendorClass: "read", vendorForced: true }), false)
        assert.equal(methodAllowanceCovers(live, { plugin: "alpha", sessionID: "s1", agent: "build", vendorClass: "write", vendorForced: false }), false)
        assert.equal(methodAllowanceCovers(live, { plugin: "alpha", sessionID: "s1", agent: "build", vendorClass: "read", vendorForced: false, vendorSpending: true }), false)
      },
    )

    // Headless/rule-allowed method covers a static effect: "ask" read ONLY when declared in its own operations on the same account.
    await runWithMethodAllowance(
      {
        plugin: "alpha",
        method: "events_list",
        methodClass: "read",
        asked: false,
        sessionID: "s1",
        agent: "build",
        messageID: "m3",
        account: "work",
        methodOperations: ["mcp:search_conversations", "list.items"],
      },
      async () => {
        const { currentMethodAllowance } = await import("../src/register/method-allowance.ts")
        const live = currentMethodAllowance()
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "search_conversations",
            vendorClass: "read",
            vendorForced: true,
            vendorExplicitAskOnly: true,
          }),
          true,
        )
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "list_items",
            vendorClass: "read",
            vendorForced: true,
            vendorExplicitAskOnly: true,
          }),
          true,
        )
        // Wrong account fails.
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "personal",
            vendorToolName: "search_conversations",
            vendorClass: "read",
            vendorForced: true,
            vendorExplicitAskOnly: true,
          }),
          false,
        )
        // Undeclared operation fails.
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "other_read",
            vendorClass: "read",
            vendorForced: true,
            vendorExplicitAskOnly: true,
          }),
          false,
        )
        // Dynamic/non-explicitAskOnly forced read (e.g. classifyMcpCall { forced: true }) fails.
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "search_conversations",
            vendorClass: "read",
            vendorForced: true,
            vendorExplicitAskOnly: false,
          }),
          false,
        )
        // Spending or non-read fails even if declared.
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "search_conversations",
            vendorClass: "read",
            vendorForced: true,
            vendorExplicitAskOnly: true,
            vendorSpending: true,
          }),
          false,
        )
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "search_conversations",
            vendorClass: "write",
            vendorForced: true,
            vendorExplicitAskOnly: true,
          }),
          false,
        )
      },
    )

    // Metered/billed source read tools (vendorSpending: true, vendorActionSpending: false):
    // allowed inside an explicitly asked outer method (same account) or inside a fenced dailyLimit
    // background RPC read (same account + declared op); action spending stays blocked unconditionally.
    await runWithMethodAllowance(
      {
        plugin: "alpha",
        method: "events_list",
        methodClass: "read",
        asked: true,
        hasAccounts: true,
        sessionID: "s1",
        agent: "build",
        messageID: "m4",
        account: "work",
        methodOperations: ["mcp:get_users_mentions"],
      },
      async () => {
        const { currentMethodAllowance } = await import("../src/register/method-allowance.ts")
        const live = currentMethodAllowance()
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "get_users_mentions",
            vendorClass: "read",
            vendorForced: true,
            vendorSpending: true,
            vendorActionSpending: false,
          }),
          true,
        )
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "get_users_mentions",
            vendorClass: "read",
            vendorForced: true,
            vendorSpending: true,
            vendorActionSpending: false,
            vendorClassifierForced: true,
          }),
          false,
        )
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "personal",
            vendorToolName: "get_users_mentions",
            vendorClass: "read",
            vendorForced: true,
            vendorSpending: true,
            vendorActionSpending: false,
          }),
          false,
        )
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "spend_tool",
            vendorClass: "read",
            vendorForced: true,
            vendorSpending: true,
            vendorActionSpending: true,
          }),
          false,
        )
      },
    )

    // Account-scoped plugin with an `accounts: "none"` asked method (`account: undefined`) must not cover paid reads.
    await runWithMethodAllowance(
      {
        plugin: "alpha",
        method: "status",
        methodClass: "read",
        asked: true,
        hasAccounts: true,
        sessionID: "s1",
        agent: "build",
        messageID: "m4b",
        account: undefined,
        methodOperations: ["mcp:get_users_mentions"],
      },
      async () => {
        const { currentMethodAllowance } = await import("../src/register/method-allowance.ts")
        assert.equal(
          methodAllowanceCovers(currentMethodAllowance(), {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "get_users_mentions",
            vendorClass: "read",
            vendorForced: true,
            vendorSpending: true,
            vendorActionSpending: false,
          }),
          false,
        )
      },
    )

    await runWithMethodAllowance(
      {
        plugin: "alpha",
        method: "events_list",
        methodClass: "read",
        asked: false,
        fencedSourceOperations: ["mcp:get_users_mentions"],
        hasAccounts: true,
        sessionID: "s1",
        agent: "build",
        messageID: "m5",
        account: "work",
        methodOperations: ["mcp:get_users_mentions", "mcp:other_source_paid_read"],
      },
      async () => {
        const { currentMethodAllowance } = await import("../src/register/method-allowance.ts")
        const live = currentMethodAllowance()
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "get_users_mentions",
            vendorClass: "read",
            vendorForced: true,
            vendorSpending: true,
            vendorActionSpending: false,
          }),
          true,
        )
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "get_users_mentions",
            vendorClass: "read",
            vendorForced: true,
            vendorSpending: true,
            vendorActionSpending: false,
            vendorClassifierForced: true,
          }),
          false,
        )
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "other_source_paid_read",
            vendorClass: "read",
            vendorForced: true,
            vendorSpending: true,
            vendorActionSpending: false,
          }),
          false,
        )
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "other_metered_read",
            vendorClass: "read",
            vendorForced: true,
            vendorSpending: true,
            vendorActionSpending: false,
          }),
          false,
        )
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "personal",
            vendorToolName: "get_users_mentions",
            vendorClass: "read",
            vendorForced: true,
            vendorSpending: true,
            vendorActionSpending: false,
          }),
          false,
        )
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "work",
            vendorToolName: "get_users_mentions",
            vendorClass: "read",
            vendorForced: true,
            vendorSpending: true,
            vendorActionSpending: true,
          }),
          false,
        )
      },
    )
  })

  test("mcp-guard normalizes dotted manifest operations against OpenCode tool names under mcp:*", async () => {
    const raw = manifest((value) => {
      value.plugin.name = "dotguard"
      value.sources = []
      value.events = {}
      value.actions = [
        {
          id: "dotguard.issue-create",
          title: "Create issue",
          description: "Create an issue.",
          reversible: false,
          effects: ["notify"],
          preview: "plan_issue",
          commit: "commit_issue",
          input: { type: "object", additionalProperties: false, properties: {} },
          output: { type: "object", additionalProperties: false, properties: {} },
        },
        {
          id: "dotguard.paid-run",
          title: "Paid run",
          description: "Run paid job.",
          reversible: false,
          effects: ["spend"],
          preview: "plan_paid",
          commit: "commit_paid",
          input: { type: "object", additionalProperties: false, properties: {} },
          output: { type: "object", additionalProperties: false, properties: {} },
        },
      ]
      value.methods = {
        status: { class: "read", accounts: "none" },
        plan_issue: { class: "read", plans: true, accounts: "none", operations: ["issues.create"] },
        commit_issue: { class: "send", effect: "ask", commits: "plan_issue", accounts: "none", operations: ["issues.create"] },
        plan_paid: { class: "read", plans: true, accounts: "none", operations: ["paid.run"] },
        commit_paid: { class: "send", effect: "ask", commits: "plan_paid", accounts: "none", operations: ["paid.run"] },
        "mcp:*": { class: "write", accounts: "none" },
      }
      delete value.accounts
      delete value.options.properties.accounts
    })
    const checked = checkManifest(raw)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return
    let evaluateHook: ((event: McpPermissionEvaluation) => void | Promise<void>) | undefined
    const guard = await installMcpGuard(
      {
        permission: {
          async assert() {},
          async hook(_name, cb) {
            evaluateHook = cb
            return { async dispose() {} }
          },
        },
        tool: { async transform() { return { async dispose() {} } } },
      },
      checked.value,
      [],
      { accessLevel: "all", localMachine: false },
    )
    try {
      const issueEvent: McpPermissionEvaluation = { sessionID: "s1", action: "dotguard_issues_create", resources: ["*"], effect: "allow", metadata: { input: {} } }
      await evaluateHook?.(issueEvent)
      assert.equal(issueEvent.effect, "ask", "dotted action operation must ask through mcp:*")
      assert.equal(issueEvent.metadata?.["required"], true)
      const paidEvent: McpPermissionEvaluation = { sessionID: "s1", action: "dotguard_paid_run", resources: ["*"], effect: "allow", metadata: { input: {} } }
      await evaluateHook?.(paidEvent)
      assert.equal(paidEvent.effect, "ask", "dotted spending action operation must ask through mcp:*")
      assert.equal(paidEvent.metadata?.["required"], true)
      assert.equal(paidEvent.metadata?.["cost"], "price unknown")
    } finally {
      await guard.dispose()
    }
  })

  test("permissionInputSummary marks every cut, allows 600-char fields, 24 keys with named more, 10 changes (2400 total), and 20 reaches", () => {
    const input: Record<string, unknown> = {
      list: [1, 2, 3, 4, 5, 6],
      nested: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8 },
      post: `${"p".repeat(350)}${"q".repeat(350)}`,
    }
    for (let i = 1; i <= 25; i += 1) input[`k${i}`] = i
    const twelveChanges = Array.from({ length: 12 }, (_, i) => `c${i + 1}`)
    const twentyTwoReaches = Array.from({ length: 22 }, (_, i) => `u${i + 1}@example.com`)
    const summary = permissionInputSummary(input, {
      plan: {
        reaches: twentyTwoReaches,
        changes: twelveChanges,
      },
    })
    assert.equal(String(summary["post"]).length, 600)
    assert.ok(String(summary["post"]).startsWith("p"))
    assert.ok(String(summary["post"]).endsWith("q"))
    assert.match(String(summary["post"]), /… \(\d+ of 700 chars omitted; full text in call input\) …/)
    const parsedChanges = JSON.parse(String(summary["changes"])) as string[]
    assert.equal(parsedChanges.length, 11)
    assert.equal(parsedChanges[9], "c10")
    assert.equal(parsedChanges[10], "… and 2 more")
    const parsedReaches = JSON.parse(String(summary["reaches"])) as string[]
    assert.equal(parsedReaches.length, 21)
    assert.equal(parsedReaches[19], "u20@example.com")
    assert.equal(parsedReaches[20], "… and 2 more")
    assert.equal(summary["more"], "and 4 more: k22, k23, k24, k25")
    assert.match(String(summary["list"]), /… and 2 more/)
    assert.match(String(summary["nested"]), /and 2 more/)

    const longReaches = Array.from({ length: 25 }, (_, i) => `person-${String(i + 1).padStart(2, "0")}-${"r".repeat(90)}`)
    const longReachesSummary = permissionInputSummary({}, { plan: { reaches: longReaches } })
    const parsedLongReaches = JSON.parse(String(longReachesSummary["reaches"])) as string[]
    assert.equal(parsedLongReaches.length, 21)
    assert.equal(parsedLongReaches[19], longReaches[19])
    assert.equal(parsedLongReaches[20], "… and 5 more")

    const twoLongChanges = [`first-${"a".repeat(400)}-ONE`, `second-${"b".repeat(400)}-TWO-TAIL`]
    const twoChangesSummary = permissionInputSummary({}, { plan: { changes: twoLongChanges } })
    const parsedTwoChanges = JSON.parse(String(twoChangesSummary["changes"])) as string[]
    assert.equal(parsedTwoChanges.length, 2)
    assert.equal(parsedTwoChanges[1]?.endsWith("-TWO-TAIL"), true)

    const longMessage = `START-${"m".repeat(776)}-END-790`
    assert.equal(longMessage.length, 790)
    const msgSummary = permissionInputSummary({
      body: longMessage,
      recipient: "bob@example.com",
      account: "work",
    })
    assert.deepEqual(Object.keys(msgSummary), ["account", "recipient", "body"])
    const cutBody = String(msgSummary["body"])
    assert.equal(cutBody.length, 600)
    assert.equal(cutBody.startsWith("START-"), true)
    assert.equal(cutBody.endsWith("-END-790"), true)
    const match = /\((\d+) of 790 chars omitted; full text in call input\)/.exec(cutBody)
    assert.ok(match !== null)
    const omittedCount = Number(match[1])
    assert.equal(omittedCount, 790 - (cutBody.length - match[0].length - 6))

    const longPlanChange = `PLAN-START-${"c".repeat(760)}-PLAN-END`
    const planChangeSummary = permissionInputSummary({}, { plan: { changes: [longPlanChange] } })
    const parsedPlanChange = JSON.parse(String(planChangeSummary["changes"])) as string[]
    assert.equal(parsedPlanChange[0]?.startsWith("PLAN-START-"), true)
    assert.equal(parsedPlanChange[0]?.endsWith("-PLAN-END"), true)
    assert.match(String(parsedPlanChange[0]), /\(\d+ of \d+ chars omitted; full text in plan preview\)/)

    const hugeChanges = Array.from({ length: 10 }, (_, i) => `${i}:${"d".repeat(550)}`)
    const capped = permissionInputSummary({}, { plan: { changes: hugeChanges } })
    const cappedText = String(capped["changes"])
    assert.ok(cappedText.length <= 2_400, `changes exceeded 2400 chars: ${cappedText.length}`)
    assert.match(cappedText, /and \d+ more/)
  })

  test("permissionInputSummary prioritizes destination keys, bounds more, strips invisible characters, and summarizes plan output when changes and reaches are absent", () => {
    const filler: Record<string, unknown> = {}
    for (let i = 1; i <= 26; i += 1) filler[`note${i}`] = `v${i}`
    const ordered = permissionInputSummary({
      ...filler,
      "to\u202e": "alice\u200b@example.com",
      channel_id: "C123",
      repoName: "org/app",
      targetPath: "/tmp/out.txt",
      share_with_team_ids: ["T1"],
    })
    const keys = Object.keys(ordered).filter((key) => key !== "more")
    assert.equal(keys.length, 24)
    assert.deepEqual(keys.slice(0, 5), ["to", "channel_id", "repoName", "targetPath", "share_with_team_ids"])
    assert.equal(ordered["to"], "alice@example.com")
    assert.match(String(ordered["more"]), /^and 7 more: note20, note21, note22, note23, note24, note25, note26$/)

    const many: Record<string, unknown> = {}
    for (let i = 1; i <= 60; i += 1) many[`field_${String(i).padStart(2, "0")}_long_name`] = i
    const manySummary = permissionInputSummary(many)
    assert.ok(String(manySummary["more"]).length <= 300)
    assert.match(String(manySummary["more"]), /^and 36 more: field_25_long_name/)
    assert.ok(String(manySummary["more"]).endsWith(", …"))

    const colliding = permissionInputSummary({ "t\u200bo": "first@example.com", to: "second@example.com" })
    assert.equal(colliding["to"], "first@example.com")
    assert.equal(colliding["to (2)"], "second@example.com")

    const splitToken = ["sk", "-\u200bproj", "-", "0123456789abcdefghijkl"].join("")
    const hidden = permissionInputSummary({
      body: `before\u202e ${splitToken}\ufeff after`,
      "api_\u2066secret\u2069": "should-not-show",
    })
    assert.equal(hidden["body"], "[redacted]")
    assert.equal(hidden["api_secret"], "[redacted]")

    const withOutputOnly = permissionInputSummary(
      { planId: "p1" },
      { plan: { method: "commit_send", output: { f1: 1, f2: 2, f3: 3, f4: 4, f5: 5, f6: 6, to: "bob@example.com" } } },
    )
    assert.match(String(withOutputOnly["output"]), /"to":"bob@example.com"/)

    const withEmptyLists = permissionInputSummary(
      { planId: "p1" },
      { plan: { method: "commit_send", changes: [], reaches: [], output: { to: "carol@example.com" } } },
    )
    assert.match(String(withEmptyLists["output"]), /"to":"carol@example.com"/)

    const withChanges = permissionInputSummary(
      { planId: "p1" },
      { plan: { method: "commit_send", changes: ["Send note"], output: { to: "dave@example.com" } } },
    )
    assert.equal(withChanges["output"], undefined)

    const withReaches = permissionInputSummary(
      { planId: "p1" },
      { plan: { method: "commit_send", reaches: ["dave@example.com"], output: { to: "dave@example.com" } } },
    )
    assert.equal(withReaches["output"], undefined)

    const secretOutput = permissionInputSummary(
      { planId: "p1" },
      { plan: { method: "commit_send", output: { note: `${"a".repeat(700)} ${["sk", "proj", "0123456789abcdefghijkl"].join("-")}` } } },
    )
    assert.equal(secretOutput["output"], JSON.stringify({ note: "[redacted]" }))
  })

  test("execution journal hardens modes, keeps oversized commit answers, prunes expired plans, and provides an unavailable stub", () => {
    const root = mkdtempSync(join(tmpdir(), "plugin-contract-journal-bounds-"))
    try {
      const dir = join(root, "data")
      mkdirSync(dir, { recursive: true })
      if (process.platform !== "win32") chmodSync(dir, 0o755)
      const dbPath = join(dir, "execution.sqlite")
      writeFileSync(dbPath, "")
      if (process.platform !== "win32") chmodSync(dbPath, 0o644)
      let clock = 1_800_000_000_000
      const journal = openExecutionJournal({ path: dbPath, now: () => clock, resultMaxBytes: 512 })
      try {
        if (process.platform !== "win32") {
          assert.equal(statSync(dir).mode & 0o777, 0o755, "existing custom directory keeps its mode")
          assert.equal(statSync(dbPath).mode & 0o777, 0o600)
        }
        const defaultDir = join(root, "owned-default")
        const ownedJournal = openExecutionJournal({ path: join(defaultDir, "execution.sqlite"), now: () => clock })
        try {
          if (process.platform !== "win32") assert.equal(statSync(defaultDir).mode & 0o777, 0o700, "newly created directory gets 0700")
        } finally {
          ownedJournal.close()
        }
        const binding = {
          package: "@example/demo-plugin",
          plugin: "demo",
          manifest: `sha256:${"0".repeat(64)}`,
          action: "demo.export",
          capability: "demo.commit_export",
          previewMethod: "plan_export",
          commitMethod: "commit_export",
          consumer: "consumer:notes",
          account: "work",
          principal: { actor: { kind: "person" as const, id: "acc_ana" }, onBehalfOf: null },
          effects: ["local"] as const,
          authoritySource: "plugin-local" as const,
        }
        const claimContext = {
          package: binding.package,
          plugin: binding.plugin,
          manifest: binding.manifest,
          action: binding.action,
          capability: binding.capability,
          previewMethod: binding.previewMethod,
          commitMethod: binding.commitMethod,
          consumer: binding.consumer,
          account: binding.account,
          principal: binding.principal,
          effects: binding.effects,
          authoritySource: binding.authoritySource,
        }
        const p1 = journal.recordPlan({ ...binding, planId: "exp_1", input: {}, plan: { method: "commit_export", trust: "untrusted" }, ttlMs: 1000 })
        assert.equal(p1.ok, true)
        const p2 = journal.recordPlan({ ...binding, planId: "big_1", input: {}, plan: { method: "commit_export", trust: "untrusted" }, ttlMs: 60_000 })
        assert.equal(p2.ok, true)
        clock += 5_000
        const p3 = journal.recordPlan({ ...binding, planId: "fresh_1", input: {}, plan: { method: "commit_export", trust: "untrusted" }, ttlMs: 60_000 })
        assert.equal(p3.ok, true)
        assert.equal(journal.accountOf("exp_1"), undefined, "recordPlan prunes expired unexecuted plans")

        const res = journal.reserve("big_1", claimContext)
        assert.equal(res.ok, true)
        if (!res.ok) return
        const claimed = journal.claim(res.reservation)
        assert.ok(claimed.ok && claimed.kind === "executing")
        assert.equal(journal.beginDispatch(claimed.claim).ok, true)
        const done = journal.complete(claimed.claim, { payload: "x".repeat(2000) })
        assert.equal(done.ok, true, "oversized answer succeeds and omits replay body instead of becoming uncertain")
        const st = journal.status("big_1", claimContext)
        assert.ok(st.ok && st.status.state === "succeeded")
        const resAgain = journal.reserve("big_1", claimContext)
        assert.ok(resAgain.ok)
        const replay = journal.claim(resAgain.reservation)
        assert.equal(replay.ok, false)
        if (!replay.ok) assert.equal(replay.code, "PLAN_USED")
      } finally {
        journal.close()
      }
      const stub = openUnavailableExecutionJournal(dbPath, "corrupt sqlite")
      const refused = stub.recordPlan({} as never)
      assert.equal(refused.ok, false)
      if (!refused.ok) assert.equal(refused.code, "UNAVAILABLE")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("HOST_WORKER and HOST_TIMEOUT stay hard errors even without a fixture", async () => {
    const { replayFindings, rpcFindings } = await import("../src/internal/conformance/host.ts")
    const { isOk } = await import("../src/internal/conformance/report.ts")
    const checked = checkManifest(manifest())
    assert.equal(checked.ok, true)
    if (!checked.ok) return
    for (const code of ["HOST_WORKER", "HOST_TIMEOUT"] as const) {
      const deadRun = {
        rpc: { id: "demo", methods: Object.keys(checked.value.methods), events: [] },
        tools: [],
        calls: [],
        promptedAsks: [],
        providerRefusals: [],
        async session() { return "" },
        async assert() { return { ok: false, code, message: "worker stopped" } },
        async call() { return { ok: false, code, message: "worker stopped" } },
        async invokeTool() { return { ok: false, code, message: "worker stopped" } },
        async close() {},
      } as unknown as import("../src/internal/host/index.ts").HostRun
      const unp: import("../src/internal/conformance/report.ts").UnprovenCheck[] = []
      assert.equal(isOk(await replayFindings(checked.value, deadRun, {}, ["ana@example.com"], false, unp)), false)
      assert.equal(isOk(await rpcFindings(checked.value, deadRun, {}, ["ana@example.com"], false, unp)), false)
      assert.deepEqual(unp, [])
    }
  })

  test("postDispatchFailure preserves non-UNAVAILABLE refusals and appends redacted reasons for UNAVAILABLE or unknown errors", async () => {
    const { postDispatchFailure } = await import("../src/register/invoke.ts")
    const { refusal, RegisterError } = await import("../src/register/errors.ts")
    const entry = { name: "send_note" } as never
    const googleKey = ["AIza", "0123456789abcdefghijklmnopqrstuvwx"].join("")

    const denied = postDispatchFailure(entry, new RegisterError(refusal("PERMISSION_DENIED", `you have no access (${googleKey})`, "Open the approval link.")))
    assert.equal(denied.code, "PERMISSION_DENIED")
    assert.equal(denied.what, "you have no access ( [redacted]")
    assert.equal(denied.what.includes("AIza"), false)
    assert.equal(denied.next, "Open the approval link.")

    const unavailable = postDispatchFailure(entry, new RegisterError(refusal("UNAVAILABLE", `gateway returned 503 with ${googleKey}`, "Try again.")))
    assert.equal(unavailable.code, "UNAVAILABLE")
    assert.equal(unavailable.what, "send_note was dispatched, but its outcome could not be confirmed: gateway returned 503 with [redacted]")
    assert.equal(unavailable.what.includes("AIza"), false)
    assert.match(unavailable.next, /Do not retry automatically/)

    const unknown = postDispatchFailure(entry, new Error("socket closed mid-write"))
    assert.equal(unknown.code, "UNAVAILABLE")
    assert.equal(unknown.what, "send_note was dispatched, but its outcome could not be confirmed: socket closed mid-write")
    assert.match(unknown.next, /Do not retry automatically/)

    // Negated "not dispatched" / "never dispatched" in completed failure must not suppress the dispatched prefix.
    const negatedCompleted = postDispatchFailure(entry, undefined, undefined, { code: "TIMEOUT", what: "request was not dispatched cleanly" })
    assert.equal(negatedCompleted.code, "TIMEOUT")
    assert.match(negatedCompleted.what, /^send_note was dispatched, but its outcome could not be confirmed: request was not dispatched cleanly/)

    const retryCompleted = postDispatchFailure(entry, undefined, undefined, { code: "TIMEOUT", what: "please re-try or resubmit later" })
    assert.equal(retryCompleted.code, "TIMEOUT")
    assert.equal(retryCompleted.what, "send_note was dispatched, but its outcome could not be confirmed")

    // Own typed refusal whose text or next mentions retry wording must emit dispatched wording + RECONCILIATION_NEXT.
    const ownSendAgain = postDispatchFailure(entry, new RegisterError(refusal("RATE_LIMITED", "Wait 60 seconds and send again.", "Check status.")))
    assert.equal(ownSendAgain.what, "send_note was dispatched, but its outcome could not be confirmed")
    assert.match(ownSendAgain.next, /Do not retry automatically/)

    const ownRetryNext = postDispatchFailure(entry, new RegisterError(refusal("RATE_LIMITED", "upstream stalled", "Re-submit later.")))
    assert.equal(ownRetryNext.what, "send_note was dispatched, but its outcome could not be confirmed: upstream stalled")
    assert.match(ownRetryNext.next, /Do not retry automatically/)

    // Long method names are still capped at 160 chars.
    const longEntry = { name: "m".repeat(180) } as never
    const longFailure = postDispatchFailure(longEntry, new Error("boom"))
    assert.equal(longFailure.what.length, 160)
  })

  test("wrapped MCP guard decision overrides shortened metadata summary, locked journal has distinct message, and trailing text/account/intent are preserved", async () => {
    const raw = manifest((value) => {
      value.plugin.name = "fullinput"
      value.sources = []
      value.events = {}
      value.actions = []
      value.methods = {
        status: { class: "read", accounts: "none" },
        "mcp:flex": { class: "read", accounts: "none" },
      }
      delete value.accounts
      delete value.options.properties.accounts
    })
    const checked = checkManifest(raw)
    assert.equal(checked.ok, true)
    if (!checked.ok) return
    let evaluateHook: ((event: McpPermissionEvaluation) => void | Promise<void>) | undefined
    let wrappedExecute: ((input: unknown, call: Record<string, unknown>) => Promise<unknown>) | undefined
    let seenEffect: string | undefined
    const guard = await installMcpGuard(
      {
        permission: {
          async assert(req) {
            const event: McpPermissionEvaluation = {
              sessionID: req.sessionID,
              agent: req.agent,
              action: req.action,
              resources: req.resources,
              effect: "allow",
              metadata: { ...(req.metadata ?? {}) },
            }
            await evaluateHook?.(event)
            seenEffect = event.effect
          },
          async hook(_name, cb) {
            evaluateHook = cb
            return { async dispose() {} }
          },
        },
        tool: {
          async transform(cb) {
            const entry = {
              id: "fullinput_flex",
              options: {},
              execute: async () => ({ ok: true }),
            }
            cb({
              list: () => [entry],
              update: (_id: string, fn: (tool: typeof entry) => void) => {
                fn(entry)
                wrappedExecute = entry.execute as typeof wrappedExecute
              },
            })
            return { async dispose() {} }
          },
        },
      },
      checked.value,
      [],
      {
        accessLevel: "all",
        localMachine: false,
        classifyMcpCall: (_name, input) => {
          const rec = input as { nested?: { mode?: string } }
          return rec.nested?.mode === "delete" ? "delete" : "read"
        },
      },
    )
    try {
      for (const door of ["tool", "codemode", "rpc"] as const) {
        seenEffect = undefined
        await runWithMethodAllowance(
          { plugin: "fullinput", method: "status", methodClass: "read", asked: false, sessionID: "s1", agent: "build", messageID: "m1" },
          () => wrappedExecute!({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8, nested: { mode: "delete" } }, { sessionID: "s1", agent: "build", messageID: "m1", id: `c_${door}`, codemode: door === "codemode" }),
        )
        assert.equal(seenEffect, "ask", `${door}: full-input delete classification must ask even inside read scope`)
      }
    } finally {
      await guard.dispose()
    }

    const lockedStub = openUnavailableExecutionJournal(
      "/tmp/locked.sqlite",
      "another OpenCode window is using it, try again",
      "Close or wait for the other OpenCode window and try again.",
    )
    const lockedRes = lockedStub.recordPlan({} as never)
    assert.equal(lockedRes.ok, false)
    if (!lockedRes.ok) {
      assert.match(lockedRes.what, /another OpenCode window is using it/)
      assert.equal(/damaged/i.test(lockedRes.next), false)
    }

    const spacesSummary = permissionInputSummary({ body: `Lunch at 12?${" ".repeat(4_200)}later`, account: "acct-1", intent: "send-now" })
    assert.equal(spacesSummary["body"], "Lunch at 12? later")
    assert.equal(spacesSummary["account"], "acct-1")
    assert.equal(spacesSummary["intent"], "send-now")

    const splitSecret = `${"a".repeat(16_380)} ${["sk", "proj", "0123456789abcdefghijkl"].join("-")}`
    const splitSummary = permissionInputSummary({
      first: "x".repeat(4_096),
      second: "y".repeat(4_096),
      third: "z".repeat(4_096),
      fourth: "w".repeat(4_090),
      fifth: splitSecret,
    })
    assert.equal(splitSummary["fifth"], "[not shown]")
  })

  test("action-backed vendor calls need their own question inside a method scope", async () => {
    const raw = manifest((value) => {
      value.plugin.name = "actscope"
      value.sources = []
      value.events = {}
      value.actions = [
        {
          id: "actscope.write-note",
          title: "Write note",
          description: "Write a note.",
          reversible: false,
          effects: ["local"],
          preview: "plan_note",
          commit: "commit_note",
          input: { type: "object", additionalProperties: false, properties: {} },
          output: { type: "object", additionalProperties: false, properties: {} },
        },
      ]
      value.methods = {
        status: { class: "read", accounts: "none" },
        plan_note: { class: "read", plans: true, accounts: "none", operations: ["write_note"] },
        commit_note: { class: "write", effect: "ask", commits: "plan_note", accounts: "none", operations: ["write_note"] },
        "mcp:write_note": { class: "write", accounts: "none" },
      }
      delete value.accounts
      delete value.options.properties.accounts
    })
    const checked = checkManifest(raw)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return

    const allowance = createMcpActionAllowance({
      plugin: "actscope",
      aliases: ["default"],
      manifest: checked.value,
      routes: { write_note: "actscope.write-note" },
    })
    let runs = 0
    let asks = 0
    let rejectVendor = true
    let evaluateHook: ((event: McpPermissionEvaluation) => void | Promise<void>) | undefined
    let wrappedExecute: ((input: unknown, call: Record<string, unknown>) => Promise<unknown>) | undefined
    const guard = await installMcpGuard(
      {
        permission: {
          async assert(req) {
            const event: McpPermissionEvaluation = {
              sessionID: req.sessionID,
              agent: req.agent,
              action: req.action,
              resources: req.resources,
              effect: "allow",
              metadata: { ...(req.metadata ?? {}) },
              ...(req.source === undefined ? {} : { source: req.source }),
            }
            await evaluateHook?.(event)
            if (event.effect === "ask") {
              asks += 1
              if (rejectVendor) throw new Error("rejected")
            }
          },
          async hook(_name, cb) {
            evaluateHook = cb
            return { async dispose() {} }
          },
        },
        tool: {
          async transform(cb) {
            const entry = {
              id: "actscope_write_note",
              options: {},
              execute: async () => {
                runs += 1
                return { ok: true }
              },
            }
            cb({
              list: () => [entry],
              update: (_id: string, fn: (tool: typeof entry) => void) => {
                fn(entry)
                wrappedExecute = entry.execute as typeof wrappedExecute
              },
            })
            return { async dispose() {} }
          },
        },
      },
      checked.value,
      [],
      { accessLevel: "all", localMachine: false, wiring: allowance },
    )
    try {
      // Forced write method approved once; calling the action-backed vendor tool without a token asks again and declining runs nothing.
      asks = 1
      await assert.rejects(
        runWithMethodAllowance(
          { plugin: "actscope", method: "commit_note", methodClass: "write", asked: true, sessionID: "s1", agent: "build", messageID: "m1" },
          () => wrappedExecute!({}, { sessionID: "s1", agent: "build", messageID: "m1", id: "call_no_token" }),
        ),
        /rejected/,
      )
      assert.equal(asks, 2, "without a token the vendor tool asks a second time")
      assert.equal(runs, 0, "declining the second question sends nothing")

      // Same forced write method with the commit's dispatch token runs with only the method's single question.
      asks = 1
      rejectVendor = false
      const innerId = "call_with_token"
      const release = allowance.dispatch(innerId, "actscope_write_note")
      try {
        await runWithMethodAllowance(
          { plugin: "actscope", method: "commit_note", methodClass: "write", asked: true, sessionID: "s1", agent: "build", messageID: "m1" },
          () => wrappedExecute!({}, { sessionID: "s1", agent: "build", messageID: "m1", id: innerId }),
        )
      } finally {
        release()
      }
      assert.equal(asks, 1, "with the dispatch token only the method's single question ran")
      assert.equal(runs, 1)
    } finally {
      await guard.dispose()
    }
  })

  test("declared effect:ask read runs inside headless events_list scope while raw, undeclared, wrong-account, and classify-forced calls still ask", async () => {
    const raw = manifest((value) => {
      value.plugin.name = "readask"
      value.sources = []
      value.events = {}
      value.actions = []
      value.methods = {
        status: { class: "read", accounts: "none" },
        probe: { class: "read", accounts: "optional" },
        events_list: { class: "read", accounts: "optional", operations: ["search_conversations"] },
        "mcp:search_conversations": { class: "read", accounts: "none", effect: "ask" },
        "mcp:other_ask_read": { class: "read", accounts: "none", effect: "ask" },
      }
    })
    const checked = checkManifest(raw)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return

    let evaluateHook: ((event: McpPermissionEvaluation) => void | Promise<void>) | undefined
    const wrapped = new Map<string, (input: unknown, call: Record<string, unknown>) => Promise<unknown>>()
    let lastEffect: string | undefined
    const guard = await installMcpGuard(
      {
        permission: {
          async assert(req) {
            const event: McpPermissionEvaluation = {
              sessionID: req.sessionID,
              agent: req.agent,
              action: req.action,
              resources: req.resources,
              effect: "allow",
              metadata: { ...(req.metadata ?? {}) },
              ...(req.source === undefined ? {} : { source: req.source }),
            }
            await evaluateHook?.(event)
            lastEffect = event.effect
          },
          async hook(_name, cb) {
            evaluateHook = cb
            return { async dispose() {} }
          },
        },
        tool: {
          async transform(cb) {
            const entries = ["readask_search_conversations", "readask-work_search_conversations", "readask-work_other_ask_read"].map((id) => ({
              id,
              options: {},
              execute: async () => ({ ok: true }),
            }))
            cb({
              list: () => entries,
              update: (id: string, fn: (tool: (typeof entries)[number]) => void) => {
                const entry = entries.find((item) => item.id === id)!
                fn(entry)
                wrapped.set(id, entry.execute as (input: unknown, call: Record<string, unknown>) => Promise<unknown>)
              },
            })
            return { async dispose() {} }
          },
        },
      },
      checked.value,
      [{ alias: "default" }, { alias: "work" }],
      {
        accessLevel: "all",
        localMachine: false,
        classifyMcpCall: (_name, input) => {
          const rec = input as { ai?: boolean }
          return rec.ai === true ? { class: "read", forced: true } : undefined
        },
      },
    )
    try {
      // 1. Direct raw call outside any method scope STILL asks.
      lastEffect = undefined
      await wrapped.get("readask-work_search_conversations")!({}, { sessionID: "s1", agent: "build", messageID: "m1", id: "c1" })
      assert.equal(lastEffect, "ask", "direct raw effect:ask read must still ask")

      // 2. Inside headless events_list scope on account "work" declaring search_conversations -> allowed.
      await runWithMethodAllowance(
        {
          plugin: "readask",
          method: "events_list",
          methodClass: "read",
          asked: false,
          sessionID: "s1",
          agent: "build",
          messageID: "m2",
          account: "work",
          methodOperations: ["search_conversations"],
        },
        async () => {
          lastEffect = undefined
          await wrapped.get("readask-work_search_conversations")!({}, { sessionID: "s1", agent: "build", messageID: "m2", id: "c2" })
          assert.equal(lastEffect, "allow", "declared effect:ask read on same account runs inside events_list")

          // 3. Wrong account ("default" instead of "work") STILL asks.
          lastEffect = undefined
          await wrapped.get("readask_search_conversations")!({}, { sessionID: "s1", agent: "build", messageID: "m2", id: "c3" })
          assert.equal(lastEffect, "ask", "different account must still ask")

          // 4. Undeclared effect:ask read STILL asks.
          lastEffect = undefined
          await wrapped.get("readask-work_other_ask_read")!({}, { sessionID: "s1", agent: "build", messageID: "m2", id: "c4" })
          assert.equal(lastEffect, "ask", "undeclared effect:ask read must still ask")

          // 5. Dynamic classifyMcpCall { forced: true } STILL asks.
          lastEffect = undefined
          await wrapped.get("readask-work_search_conversations")!({ ai: true }, { sessionID: "s1", agent: "build", messageID: "m2", id: "c5" })
          assert.equal(lastEffect, "ask", "classifyMcpCall forced:true must still ask")
        },
      )
    } finally {
      await guard.dispose()
    }
  })

  test("methodAllowanceCovers fails closed on missing sessionID, agent, or account", async () => {
    await runWithMethodAllowance(
      {
        plugin: "alpha",
        method: "events_list",
        methodClass: "read",
        asked: false,
        sessionID: "s1",
        agent: "build",
        messageID: "m1",
        account: undefined,
        methodOperations: ["search_conversations"],
      },
      async () => {
        const live = currentMethodAllowance()
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: undefined,
            agent: "build",
            account: "default",
            vendorToolName: "search_conversations",
            vendorClass: "read",
            vendorForced: false,
          }),
          false,
          "missing sessionID must fail closed",
        )
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: undefined,
            account: "default",
            vendorToolName: "search_conversations",
            vendorClass: "read",
            vendorForced: false,
          }),
          false,
          "missing agent must fail closed",
        )
        assert.equal(
          methodAllowanceCovers(live, {
            plugin: "alpha",
            sessionID: "s1",
            agent: "build",
            account: "default",
            vendorToolName: "search_conversations",
            vendorClass: "read",
            vendorForced: true,
            vendorExplicitAskOnly: true,
          }),
          false,
          "missing scope.account must fail closed for effect:ask reads",
        )
      },
    )
  })

  test("metered read effect:ask and classifyMcpCall returning same read class still ask", async () => {
    const raw = manifest((value) => {
      value.plugin.name = "spendask"
      value.sources = [
        {
          id: "spendask.paid",
          kind: "events",
          category: "work",
          private: true,
          reads: "message",
          operations: ["expensive_read"],
          method: "events_list",
          cost: { class: "metered", units: [{ per: "call", usd: 0.01 }] },
        },
      ]
      value.events = {}
      value.actions = []
      value.methods = {
        status: { class: "read", accounts: "none" },
        probe: { class: "read", accounts: "optional" },
        events_list: { class: "read", accounts: "optional", operations: ["expensive_read"] },
        "mcp:expensive_read": { class: "read", accounts: "none", effect: "ask" },
        "mcp:cls_same_read": { class: "read", accounts: "none", effect: "ask" },
      }
    })
    const checked = checkManifest(raw)
    assert.equal(checked.ok, true, checked.ok ? "" : checked.problems.join("\n"))
    if (!checked.ok) return

    let evaluateHook: ((event: McpPermissionEvaluation) => void | Promise<void>) | undefined
    const wrapped = new Map<string, (input: unknown, call: Record<string, unknown>) => Promise<unknown>>()
    let lastEffect: string | undefined
    const guard = await installMcpGuard(
      {
        permission: {
          async assert(req) {
            const event: McpPermissionEvaluation = {
              sessionID: req.sessionID,
              agent: req.agent,
              action: req.action,
              resources: req.resources,
              effect: "allow",
              metadata: { ...(req.metadata ?? {}) },
              ...(req.source === undefined ? {} : { source: req.source }),
            }
            await evaluateHook?.(event)
            lastEffect = event.effect
          },
          async hook(_name, cb) {
            evaluateHook = cb
            return { async dispose() {} }
          },
        },
        tool: {
          async transform(cb) {
            const entries = ["spendask-work_expensive_read", "spendask-work_cls_same_read"].map((id) => ({
              id,
              options: {},
              execute: async () => ({ ok: true }),
            }))
            cb({
              list: () => entries,
              update: (id: string, fn: (tool: (typeof entries)[number]) => void) => {
                const entry = entries.find((item) => item.id === id)!
                fn(entry)
                wrapped.set(id, entry.execute as (input: unknown, call: Record<string, unknown>) => Promise<unknown>)
              },
            })
            return { async dispose() {} }
          },
        },
      },
      checked.value,
      [{ alias: "default" }, { alias: "work" }],
      {
        accessLevel: "all",
        localMachine: false,
        classifyMcpCall: (tool) => (tool === "cls_same_read" ? { class: "read" } : undefined),
      },
    )
    try {
      await runWithMethodAllowance(
        {
          plugin: "spendask",
          method: "events_list",
          methodClass: "read",
          asked: false,
          sessionID: "s1",
          agent: "build",
          messageID: "m1",
          account: "work",
          methodOperations: ["expensive_read"],
        },
        async () => {
          lastEffect = undefined
          await wrapped.get("spendask-work_expensive_read")!({}, { sessionID: "s1", agent: "build", messageID: "m1", id: "c1" })
          assert.equal(lastEffect, "ask", "metered read with effect:ask must still ask inside events_list")
        },
      )
      lastEffect = undefined
      await wrapped.get("spendask-work_cls_same_read")!({}, { sessionID: "s1", agent: "build", messageID: "m2", id: "c2" })
      assert.equal(lastEffect, "ask", "classifyMcpCall returning same read class must preserve effect:ask")
    } finally {
      await guard.dispose()
    }
  })
})
