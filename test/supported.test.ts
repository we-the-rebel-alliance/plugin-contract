/**
 * `SUPPORTED.md` is the programme's claim at this contract version, and each row is the `plugin-kit supported` row for a
 * plugin's package at its listed tag. The table's shape, all 40 plugins (released v2 rows plus pending clean-tag rows)
 * and the two MCP marks are pinned here, so a stale cell or a wrong status fails the suite instead of going out as a
 * claim.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const matrix = readFileSync(join(root, "SUPPORTED.md"), "utf8")

const PENDING_HEADING = "## Pending clean vX.Y.Z release"
const MCP_HEADING = "## Built on the company's MCP server"
const NOT_ON_CONTRACT = "## Not on the contract"

/** Every released v2 plain-tag row as `plugin-kit supported --wave <wave> --status <status>` prints it at the tag. */
const ROWS: Record<string, string[]> = {
  affinity: ["affinity", "`affinity-plugin`", "v0.0.9", "mcp (profile per alias)", "affinity.meetings (events: meeting), affinity.companies (snapshot: table)", "write, send, share, delete, export, admin", "none", "2 min", "A", "in progress"],
  ashby: ["ashby", "`ashby-plugin`", "v0.0.11", "mcp (profile per alias)", "ashby.interviews (events: meeting), ashby.tasks (snapshot: list), ashby.pipeline (snapshot: table)", "write, send, admin", "bus", "2 min", "A", "in progress"],
  bigquery: ["bigquery", "`bigquery-plugin`", "v0.0.8", "integration (profile per alias)", "bigquery.jobs (events: x-bigquery/job), bigquery.saved (snapshot: table), bigquery.query (snapshot: table)", "write, share, delete, export, admin", "bus", "5 min", "B", "in progress"],
  colab: ["colab", "`colab-plugin`", "v0.0.8", "mcp (profile per alias)", "colab.runs (events: x-colab/run), colab.runtimes (snapshot: table)", "write, delete, export, admin", "bus", "none", "B", "in progress"],
  databricks: ["databricks", "`databricks-plugin`", "v0.0.9", "integration (profile per alias)", "databricks.queries (events: x-databricks/query), databricks.runs (events: x-databricks/run), databricks.saved (snapshot: table)", "write, share, delete, export, admin", "bus", "2 min", "B", "in progress"],
  docusign: ["docusign", "`docusign-plugin`", "v0.0.9", "mcp (profile per alias)", "docusign.envelopes (events: x-docusign/envelope), docusign.envelopes.list (snapshot: table), docusign.workflows.list (snapshot: table)", "write, send, delete, admin", "bus", "15 min", "A", "in progress"],
  elevenlabs: ["elevenlabs", "`elevenlabs-plugin`", "v0.0.14", "mcp (profile per alias)", "elevenlabs.conversations (events: session), elevenlabs.conversations.list (snapshot: list)", "write, send, delete, export, admin", "none", "2 min", "A", "in progress"],
  github: ["github", "`github-plugin`", "v0.0.12", "mcp (profile per alias)", "github.activity (events: event), github.issues (snapshot: table), github.pulls (snapshot: table), github.notifications (snapshot: inbox)", "write, send, delete, admin", "bus", "2 min", "A", "in progress"],
  granola: ["granola", "`granola-plugin`", "v0.0.12", "mcp (profile per alias)", "granola.meetings (events: meeting), granola.meetings.list (snapshot: list)", "write, send, share, delete, export, admin", "bus", "5 min", "A", "in progress"],
  gws: ["gws", "`gws-plugin`", "v0.1.2", "integration (profile per alias)", "gws.gmail (events: message), gws.gmail.attention (snapshot: inbox), gws.calendar (events: event), gws.calendar.today (snapshot: agenda), gws.image (snapshot: image), gws.doc (snapshot: note), gws.chat (events: message), gws.drive (events: file), gws.tasks (snapshot: list)", "write, send, share, delete, export, admin", "bus", "2 min", "pilot", "in progress"],
  jira: ["jira", "`jira-plugin`", "v0.0.10", "mcp (profile per alias)", "jira.activity (events: issue), jira.issues (snapshot: table), jira.sprints (snapshot: table)", "write, send, delete, export, admin", "bus", "5 min", "A", "in progress"],
  linear: ["linear", "`linear-plugin`", "v0.0.12", "mcp (profile per alias)", "linear.activity (events: issue), linear.issues (snapshot: x-linear/issues), linear.notifications (snapshot: x-linear/inbox), linear.projects (snapshot: table), linear.cycles (snapshot: table)", "write, send, share, delete, admin", "bus", "5 min", "A", "in progress"],
  messaging: ["messaging", "`messaging-plugin`", "v0.0.12", "none", "messaging.conversations (events: message), messaging.tasks (events: task), messaging.inbox (snapshot: inbox), messaging.threads (snapshot: list), messaging.people (snapshot: list)", "send", "bus", "5 min", "core", "in progress"],
  metaview: ["metaview", "`metaview-plugin`", "v0.0.9", "mcp (profile per alias)", "metaview.conversations (events: meeting), metaview.conversations.list (snapshot: table)", "write, send, share, delete, admin", "bus", "15 min", "A", "in progress"],
  notion: ["notion", "`notion-plugin`", "v0.0.13", "mcp (profile per alias)", "notion.pages (events: doc), notion.calendar (snapshot: agenda), notion.databases (snapshot: table)", "write, send, share, delete, export, admin", "bus", "10 min", "A", "in progress"],
  openrouter: ["openrouter", "`openrouter-plugin`", "v0.0.10", "mcp (profile per alias)", "openrouter.credits (snapshot: metric)", "write, send", "bus", "none", "C", "in progress"],
  plaud: ["plaud", "`plaud-plugin`", "v0.0.9", "mcp (profile per alias)", "plaud.recordings (events: meeting), plaud.recent (snapshot: list)", "export, admin", "none", "15 min", "A", "in progress"],
  slack: ["slack", "`slack-plugin`", "v0.0.15", "mcp (profile per alias)", "slack.channels (snapshot: table), slack.workspace (events: message), slack.mentions (events: message), slack.direct (events: message)", "write, send, share, delete", "bus", "2 min", "pilot", "in progress"],
  tavily: ["tavily", "`tavily-plugin`", "v0.0.14", "mcp (profile per alias)", "none", "write", "none", "none", "C", "in progress"],
  wisprflow: ["wisprflow", "`wisprflow-plugin`", "v0.0.15", "mcp (profile per alias)", "wisprflow.meetings (events: meeting), wisprflow.meetings.list (snapshot: list), wisprflow.calendar (snapshot: agenda)", "write, share, delete, admin", "bus", "5 min", "A", "in progress"],
  x: ["x", "`x-plugin`", "v0.0.10", "mcp (profile per alias)", "x.mentions (events: message), x.bookmarks (events: bookmark), x.timeline (events: message), x.dms (snapshot: inbox)", "write, send, delete, export, admin", "bus", "5 min", "pilot", "in progress"],
}

/** The rows of the table under `heading`, as cells, up to the next `stop` heading. */
function tableRows(text: string, heading: string, stop: string): string[][] {
  const section = text.split(heading)[1]
  assert.ok(section !== undefined, `the ${heading} section exists`)
  const found: string[][] = []
  for (const line of section.split(stop)[0]!.split("\n")) {
    if (!line.startsWith("| ")) continue
    const cells = line.slice(1, -1).split("|").map((cell) => cell.trim())
    if (cells[0] === "Plugin") continue
    if (cells.every((cell) => /^:?-{3,}:?$/.test(cell))) continue
    found.push(cells)
  }
  return found
}

/** The ten-cell plugin rows, as cells, from the three tables above the Pending section. */
function pluginRows(text: string): string[][] {
  return tableRows(text.split(PENDING_HEADING)[0]!, "## Data sources", NOT_ON_CONTRACT)
}

/** The pending clean-release plugin names. */
function pendingRows(text: string): string[][] {
  return tableRows(text, PENDING_HEADING, MCP_HEADING)
}

const MCP_PLUGINS = ["affinity", "artifacts", "ashby", "baku", "bigquery", "boxd", "browse", "catalog", "charts", "colab", "computer", "databricks", "decisions", "docusign", "elevenlabs", "engineering", "github", "granola", "gws", "inference", "jira", "linear", "memory", "messaging", "metaview", "model", "notion", "nova", "openrouter", "pdf", "plaud", "psychoengine", "slack", "specter", "speech", "tavily", "telegram", "utilities", "wisprflow", "x"]
const BUILT_ON = ["affinity", "ashby", "colab", "docusign", "elevenlabs", "github", "granola", "jira", "linear", "metaview", "notion", "openrouter", "plaud", "slack", "specter", "tavily", "wisprflow", "x"]
const NO_SERVER = ["artifacts", "baku", "bigquery", "boxd", "browse", "catalog", "charts", "computer", "databricks", "decisions", "engineering", "gws", "inference", "memory", "messaging", "model", "nova", "pdf", "psychoengine", "speech", "telegram", "utilities"]

const STATUSES = ["planned", "in progress", "supported", "failing"]

describe("the SUPPORTED.md matrix", () => {
  test("every plugin row has the ten columns and a status the legend defines", () => {
    const rows = pluginRows(matrix)
    assert.ok(rows.length > 0, "the matrix has plugin rows")
    for (const cells of rows) {
      assert.equal(cells.length, 10, `the ${cells[0]} row has ${cells.length} cells`)
      assert.ok(STATUSES.includes(cells[9] ?? ""), `the ${cells[0]} row has an unknown status: ${cells[9]}`)
    }
  })

  test("lists each plugin once across released and pending tables, covering all 40 plugins", () => {
    const released = pluginRows(matrix).map((cells) => cells[0] ?? "")
    const pending = pendingRows(matrix).map((cells) => cells[0] ?? "")
    const all = [...released, ...pending]
    assert.deepEqual([...new Set(all)], all)
    assert.equal(all.length, 40)
    assert.deepEqual([...all].sort(), MCP_PLUGINS)
  })

  test("names the contract version every row was read at", () => {
    assert.match(matrix, /^Contract: `plugin-contract` \*\*v0\.8\.3\*\*\./m)
  })

  test("every released row names a plain vX.Y.Z tag", () => {
    for (const cells of pluginRows(matrix)) assert.match(cells[2] ?? "", /^v\d+\.\d+\.\d+$/, `the ${cells[0]} row names its tag`)
  })

  test("every released row is the row plugin-kit supported printed at its tag", () => {
    const rows = pluginRows(matrix)
    assert.deepEqual(rows.map((cells) => cells[0]).sort(), Object.keys(ROWS).sort())
    for (const cells of rows) assert.deepEqual(cells, ROWS[cells[0] ?? ""], `the ${cells[0]} row`)
  })
})

describe("the MCP server marks", () => {
  const rows = tableRows(matrix, MCP_HEADING, NOT_ON_CONTRACT)
  const byPlugin = new Map(rows.map((cells) => [cells[0] ?? "", cells]))

  test("one row per plugin, with four cells", () => {
    assert.deepEqual(rows.map((cells) => cells[0]).sort(), MCP_PLUGINS)
    for (const cells of rows) assert.equal(cells.length, 4, `the ${cells[0]} mark has ${cells.length} cells`)
  })

  test("every built-on-it plugin has the mcp account mechanism and a server", () => {
    const accounts = new Map(pluginRows(matrix).map((cells) => [cells[0] ?? "", cells[3] ?? ""]))
    for (const name of BUILT_ON) {
      const cells = byPlugin.get(name)
      assert.ok(cells, `${name} has a mark`)
      assert.ok((cells[1] ?? "").length > 0 && cells[1] !== "none" && cells[1] !== "—", `${name} names its company`)
      assert.ok((cells[2] ?? "").startsWith("https://"), `${name} names its server URL`)
      assert.match(cells[3] ?? "", /^\*\*built on it\*\*/)
      const acct = accounts.get(name)
      if (acct !== undefined) assert.match(acct, /^mcp\b/, `${name}'s matrix row says mcp`)
    }
  })

  test("every no-server plugin names its evidence", () => {
    for (const name of NO_SERVER) {
      const cells = byPlugin.get(name)
      assert.ok(cells, `${name} has a mark`)
      assert.match(cells[2] ?? "", /^none\b/, `${name} has no company server`)
      assert.match(cells[3] ?? "", /^\*\*no server to build on\*\*:\s+\S/)
    }
  })
})
