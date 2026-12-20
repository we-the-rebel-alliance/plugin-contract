/**
 * `SUPPORTED.md` is the programme's claim at this contract version, and each row is the `plugin-kit supported` row for a
 * plugin's package at its listed tag. The table's shape, all 40 rows and the two MCP marks are pinned here, so a stale
 * cell or a wrong status fails the suite instead of going out as a claim.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const matrix = readFileSync(join(root, "SUPPORTED.md"), "utf8")

const MCP_HEADING = "## Built on the company's MCP server"
const NOT_ON_CONTRACT = "## Not on the contract"

/** Every row as `plugin-kit supported --wave <wave> --status <status>` printed it at the plugin's released tag. */
const ROWS: Record<string, string[]> = {
  affinity: ["affinity","`affinity-plugin`","v0.0.8","mcp (profile per alias)","affinity.meetings (events: meeting), affinity.companies (snapshot: list)","write, send, share, delete, export","none","2 min","A","supported"],
  artifacts: ["artifacts","`artifacts-plugin`","v0.1.10","integration (profile per alias)","artifacts.files (snapshot: table), artifacts.folders (snapshot: table), artifacts.versions (snapshot: table)","write, send, share, delete, export","none","15 min","core","supported"],
  ashby: ["ashby","`ashby-plugin`","v0.0.9","mcp (profile per alias)","ashby.interviews (events: meeting)","write, send","none","2 min","A","supported"],
  baku: ["baku","`baku-plugin`","v0.0.7","none","none","write, delete, export, admin","none","none","C","supported"],
  bigquery: ["bigquery","`bigquery-plugin`","v0.0.7","integration (profile per alias)","bigquery.jobs (events: x-bigquery/job), bigquery.saved (snapshot: table), bigquery.query (snapshot: table)","write, share, delete, export, admin","bus","5 min","B","supported"],
  boxd: ["boxd","`boxd-plugin`","v0.1.7","none","boxd.works (events: x-boxd/work), boxd.works.list (snapshot: list)","write, delete, export, admin","bus","1 min","C","supported"],
  browse: ["browse","`browse-plugin`","v0.0.13","none","none","write, delete, export, admin","none","none","C","supported"],
  catalog: ["catalog","`catalog-plugin`","v0.0.8","none","none","write","none","none","6","supported"],
  charts: ["charts","`charts-plugin`","v0.0.13","none","charts.state (snapshot: list)","write","bus","none","C","supported"],
  colab: ["colab","`colab-plugin`","v0.0.7","mcp (profile per alias)","colab.runs (events: x-colab/run), colab.runtimes (snapshot: table)","write, delete, export","bus","none","B","supported"],
  computer: ["computer","`computer-plugin`","v0.0.6","none","none","write","none","none","core","supported"],
  databricks: ["databricks","`databricks-plugin`","v0.0.6","integration (profile per alias)","databricks.queries (events: x-databricks/query), databricks.runs (events: x-databricks/run), databricks.saved (snapshot: table)","write, share, delete, export, admin","bus","2 min","B","supported"],
  decisions: ["decisions","`decisions-plugin`","v0.0.15","integration (profile per alias)","decisions.queue (snapshot: inbox), decisions.held-back (snapshot: inbox), decisions.calibration (snapshot: record)","write, send","bus","1 min","core","supported"],
  docusign: ["docusign","`docusign-plugin`","v0.0.6","mcp (profile per alias)","docusign.envelopes (events: x-docusign/envelope)","write, send, delete, admin","bus","15 min","A","supported"],
  elevenlabs: ["elevenlabs","`elevenlabs-plugin`","v0.0.12","mcp (profile per alias)","elevenlabs.conversations (events: session), elevenlabs.conversations.list (snapshot: list)","write, send, delete, export","none","2 min","A","supported"],
  engineering: ["engineering","`engineering-plugin`","v0.0.6","none","engineering.fleet.lanes (snapshot: x-engineering/fleet-lanes), engineering.fleet.prs (snapshot: x-engineering/fleet-prs), engineering.fleet.issues (snapshot: x-engineering/fleet-issues), engineering.fleet.ci (snapshot: x-engineering/fleet-ci), engineering.fleet.spend (snapshot: x-engineering/fleet-spend), engineering.fleet.velocity (snapshot: x-engineering/fleet-velocity), engineering.fleet.products (snapshot: x-engineering/fleet-products), engineering.fleet.health (snapshot: x-engineering/fleet-health), engineering.fleet.events (events: x-engineering/fleet-event)","none","none","none","core","supported"],
  github: ["github","`github-plugin`","v0.0.10","mcp (profile per alias)","github.activity (events: event), github.issues (snapshot: table)","write, send, delete, admin","bus","2 min","A","supported"],
  granola: ["granola","`granola-plugin`","v0.0.10","mcp (profile per alias)","granola.meetings (events: meeting), granola.meetings.list (snapshot: list)","write, send, share, delete, export","none","5 min","A","supported"],
  gws: ["gws","`gws-plugin`","v0.1.0","integration (profile per alias)","none","write, send, share, delete, export","none","none","pilot","supported"],
  inference: ["inference","`inference-plugin`","v0.0.13","integration (profile per alias)","none","send","none","none","C","supported"],
  jira: ["jira","`jira-plugin`","v0.0.8","mcp (profile per alias)","jira.activity (events: issue)","write, send, delete, export, admin","none","5 min","A","supported"],
  linear: ["linear","`linear-plugin`","v0.0.10","mcp (profile per alias)","linear.activity (events: issue), linear.issues (snapshot: list)","write, send, share, delete","bus","5 min","A","supported"],
  memory: ["memory","`memory-plugin`","v0.1.13","none","memory.index (snapshot: note), memory.due (snapshot: list)","write, share, delete","none","none","core","supported"],
  messaging: ["messaging","`messaging-plugin`","v0.0.11","none","messaging.conversations (events: message), messaging.tasks (events: task), messaging.inbox (snapshot: inbox), messaging.threads (snapshot: list), messaging.people (snapshot: list)","send","none","5 min","core","supported"],
  metaview: ["metaview","`metaview-plugin`","v0.0.7","mcp (profile per alias)","metaview.conversations (events: meeting)","write, send, share, delete","none","15 min","A","supported"],
  model: ["model","`model-plugin`","v0.0.11","integration (profile per alias)","none","delete, admin","none","none","core","supported"],
  notion: ["notion","`notion-plugin`","v0.0.11","mcp (profile per alias)","notion.pages (events: doc)","write, send, share, delete, export, admin","none","10 min","A","supported"],
  nova: ["nova","`nova-plugin`","v0.0.10","mcp (profile per alias)","nova.recipe (snapshot: x-nova/recipe)","write, admin","none","none","core","supported"],
  openrouter: ["openrouter","`openrouter-plugin`","v0.0.8","mcp (profile per alias)","none","write, send","none","none","C","supported"],
  pdf: ["pdf","`pdf-plugin`","v0.0.5","none","none","write, delete, export","none","none","none","supported"],
  plaud: ["plaud","`plaud-plugin`","v0.0.7","mcp (profile per alias)","plaud.recordings (events: meeting), plaud.recent (snapshot: list)","export","none","15 min","A","supported"],
  psychoengine: ["psychoengine","`psychoengine-plugin`","v0.0.1","none","none","write, send, delete, export, admin","none","none","C","supported"],
  slack: ["slack","`slack-plugin`","v0.0.12","mcp (profile per alias)","slack.workspace (events: message), slack.mentions (events: message), slack.direct (events: message)","write, send, share, delete","bus","2 min","pilot","supported"],
  specter: ["specter","`specter-plugin`","v0.0.7","mcp (profile per alias)","specter.saved (events: x-specter/company)","write","none","10 min","A","supported"],
  speech: ["speech","`speech-plugin`","v0.0.8","none","none","write","none","none","C","supported"],
  tavily: ["tavily","`tavily-plugin`","v0.0.12","mcp (profile per alias)","none","write","none","none","C","supported"],
  telegram: ["telegram","`telegram-plugin`","v0.0.3","integration (profile per alias)","telegram.chats (events: message), telegram.direct (events: message), telegram.mentions (events: message)","write, send, delete, export","bus","2 min","none","supported"],
  utilities: ["utilities","`utilities-plugin`","v0.0.12","none","none","write, delete, export, admin","none","none","C","supported"],
  wisprflow: ["wisprflow","`wisprflow-plugin`","v0.0.13","mcp (profile per alias)","wisprflow.meetings (events: meeting), wisprflow.meetings.list (snapshot: list)","none","none","5 min","A","supported"],
  x: ["x","`x-plugin`","v0.0.8","mcp (profile per alias)","x.mentions (events: message), x.bookmarks (events: bookmark), x.timeline (events: message)","write, send, delete, export, admin","none","5 min","pilot","supported"],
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

/** The plugin rows, as cells, from the three tables above the MCP section. */
function pluginRows(text: string): string[][] {
  return tableRows(text.split(MCP_HEADING)[0]!, "## Data sources", NOT_ON_CONTRACT)
}

const MCP_PLUGINS = ["affinity","artifacts","ashby","baku","bigquery","boxd","browse","catalog","charts","colab","computer","databricks","decisions","docusign","elevenlabs","engineering","github","granola","gws","inference","jira","linear","memory","messaging","metaview","model","notion","nova","openrouter","pdf","plaud","psychoengine","slack","specter","speech","tavily","telegram","utilities","wisprflow","x"]
const BUILT_ON = ["affinity","ashby","colab","docusign","elevenlabs","github","granola","jira","linear","metaview","notion","openrouter","plaud","slack","specter","tavily","wisprflow","x"]
const NO_SERVER = ["artifacts","baku","bigquery","boxd","browse","catalog","charts","computer","databricks","decisions","engineering","gws","inference","memory","messaging","model","nova","pdf","psychoengine","speech","telegram","utilities"]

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

  test("lists each plugin once, in order", () => {
    const names = pluginRows(matrix).map((cells) => cells[0] ?? "")
    assert.deepEqual([...new Set(names)], names)
  })

  test("lists all 40 plugins, including docusign, catalog, messaging, baku, nova, pdf, psychoengine and telegram", () => {
    const names = pluginRows(matrix).map((cells) => cells[0] ?? "")
    assert.equal(names.length, 40)
    assert.deepEqual([...names].sort(), MCP_PLUGINS)
    for (const name of ["docusign", "catalog", "baku", "nova", "pdf", "psychoengine", "telegram"]) assert.equal(names.filter((found) => found === name).length, 1)
  })

  test("names the contract version every row was read at", () => {
    assert.match(matrix, /^Contract: `plugin-contract` \*\*v0\.10\.0\*\*\./m)
  })

  test("every row names a released tag", () => {
    for (const cells of pluginRows(matrix)) assert.match(cells[2] ?? "", /^v\d+\.\d+\.\d+$/, `the ${cells[0]} row names its tag`)
  })

  test("every row is the row plugin-kit supported printed at its tag", () => {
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
      assert.match(accounts.get(name) ?? "", /^mcp\b/, `${name}'s matrix row says mcp`)
    }
  })

  test("every no-server plugin names its evidence", () => {
    for (const name of NO_SERVER) {
      const cells = byPlugin.get(name)
      assert.ok(cells, `${name} has a mark`)
      assert.match(cells[2] ?? "", /^none\b/, `${name} has no company server`)
      const mark = cells[3] ?? ""
      assert.match(mark, /^\*\*no server to build on\*\*: /)
      assert.match(mark, /our own code|\]\(https:\/\//, `${name} has evidence`)
    }
  })

  test("telegram is integration-held and names the company's own API as its evidence", () => {
    const cells = byPlugin.get("telegram")
    assert.ok(cells, "telegram has a mark")
    assert.equal(cells[1], "Telegram")
    assert.equal(cells[2], "none")
    const mark = cells[3] ?? ""
    assert.match(mark, /^\*\*no server to build on\*\*: /)
    assert.ok(mark.includes("](https://core.telegram.org/api)"), "telegram names the company's own API")
    const accounts = new Map(pluginRows(matrix).map((row) => [row[0] ?? "", row[3] ?? ""]))
    assert.equal(accounts.get("telegram"), "integration (profile per alias)")
  })

  test("no plugin is left marked not yet", () => {
    const left = rows.filter((cells) => (cells[3] ?? "").startsWith("**not yet**"))
    assert.deepEqual(left.map((cells) => cells[0]), [])
  })

  test("the two marks are exactly the two sets, with no plugin left out", () => {
    const marked = ["built on it", "no server to build on"]
    const counts = marked.map((mark) => rows.filter((cells) => (cells[3] ?? "").startsWith(`**${mark}**`)).length)
    assert.deepEqual(counts, [BUILT_ON.length, NO_SERVER.length])
    assert.equal(counts.reduce((sum, count) => sum + count, 0), MCP_PLUGINS.length)
  })
})
