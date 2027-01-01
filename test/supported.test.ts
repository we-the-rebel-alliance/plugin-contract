/**
 * `SUPPORTED.md` is the programme's claim at this contract version, and each row is the `plugin-kit supported` row for a
 * plugin's package at its listed tag. The table's shape, all 44 plugins (released v2 rows plus pending clean-tag rows)
 * and the MCP marks are pinned here, so a stale cell or a wrong status fails the suite instead of going out as a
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
  affinity: ["affinity","`affinity-plugin`","v0.0.11","mcp (profile per alias)","affinity.meetings (events: meeting), affinity.companies (snapshot: table), affinity.lists (snapshot: table), affinity.people (snapshot: table), affinity.opportunities (snapshot: table), affinity.reminders (snapshot: list), affinity.notes (snapshot: table)","write, send, share, delete, export, admin","none","2 min","A","supported"],
  artifacts: ["artifacts","`artifacts-plugin`","v0.0.11","integration (profile per alias)","artifacts.files (snapshot: table), artifacts.folders (snapshot: table), artifacts.versions (snapshot: table), artifacts.change-requests (snapshot: table), artifacts.quota (snapshot: table), artifacts.documents (events: doc)","write, send, share, delete, export","bus","15 min","core","supported"],
  ashby: ["ashby","`ashby-plugin`","v0.0.13","mcp (profile per alias)","ashby.interviews (events: meeting), ashby.tasks (snapshot: list), ashby.pipeline (snapshot: table), ashby.candidates (snapshot: table), ashby.jobs (snapshot: table), ashby.feedback-forms (snapshot: list)","write, send, admin","bus","2 min","A","supported"],
  baku: ["baku","`baku-plugin`","v0.0.12","none","none","write, delete, export, admin","none","none","C","supported"],
  bleed: ["bleed","`bleed-plugin`","v0.0.1","none","none","write","none","none","none","supported"],
  bloodshot: ["bloodshot","`bloodshot-plugin`","v0.0.2","none","none","write","none","none","none","supported"],
  bloodsound: ["bloodsound","`bloodsound-plugin`","v0.0.1","none","none","write","none","none","none","supported"],
  bigquery: ["bigquery","`bigquery-plugin`","v0.0.10","integration (profile per alias)","bigquery.jobs (events: x-bigquery/job), bigquery.datasets (snapshot: list), bigquery.tables (snapshot: list), bigquery.routines (snapshot: list), bigquery.saved (snapshot: table), bigquery.query (snapshot: table)","write, share, delete, export, admin","bus","5 min","B","supported"],
  boxd: ["boxd","`boxd-plugin`","v0.1.9","none","boxd.works (events: x-boxd/work), boxd.works.list (snapshot: list), boxd.machines.list (snapshot: x-boxd/machines)","write, delete, export, admin","bus","1 min","C","supported"],
  browse: ["browse","`browse-plugin`","v0.0.15","none","none","write, export, admin","none","none","C","supported"],
  catalog: ["catalog","`catalog-plugin`","v0.0.9","none","none","write","none","none","6","supported"],
  charts: ["charts","`charts-plugin`","v0.0.15","none","charts.state (snapshot: list), charts.themes (snapshot: list), charts.catalogue (snapshot: table), charts.capabilities (snapshot: record)","write","bus","none","C","supported"],
  colab: ["colab","`colab-plugin`","v0.0.10","mcp (profile per alias)","colab.runs (events: x-colab/run), colab.runtimes (snapshot: table), colab.jobs (snapshot: table), colab.schedules (snapshot: table), colab.specs (snapshot: table), colab.usage (snapshot: record)","write, delete, export, admin","bus","none","B","supported"],
  computer: ["computer","`computer-plugin`","v0.0.8","none","none","write","none","none","core","supported"],
  databricks: ["databricks","`databricks-plugin`","v0.0.11","integration (profile per alias)","databricks.queries (events: x-databricks/query), databricks.runs (events: x-databricks/run), databricks.saved (snapshot: table), databricks.warehouses (snapshot: table), databricks.jobs (snapshot: table), databricks.catalogs (snapshot: table)","write, share, delete, export, admin","bus","2 min","B","supported"],
  decisions: ["decisions","`decisions-plugin`","v0.0.17","integration (profile per alias)","decisions.queue (snapshot: inbox), decisions.held-back (snapshot: inbox), decisions.calibration (snapshot: record), decisions.rules (snapshot: list), decisions.drafts (snapshot: list), decisions.outbox (snapshot: list), decisions.handoffs (snapshot: list), decisions.context (snapshot: list)","write, send, delete","bus","1 min","core","supported"],
  docusign: ["docusign","`docusign-plugin`","v0.0.11","mcp (profile per alias)","docusign.envelopes (events: x-docusign/envelope), docusign.envelopes.list (snapshot: table), docusign.workflows.list (snapshot: table), docusign.templates.list (snapshot: table)","write, send, delete, admin","bus","15 min","A","supported"],
  elevenlabs: ["elevenlabs","`elevenlabs-plugin`","v0.0.16","mcp (profile per alias)","elevenlabs.conversations (events: session), elevenlabs.conversations.list (snapshot: list), elevenlabs.agents (snapshot: table), elevenlabs.voices (snapshot: table), elevenlabs.knowledge-base (snapshot: list)","write, send, delete, export, admin","none","2 min","A","supported"],
  engineering: ["engineering","`engineering-plugin`","v0.0.8","none","engineering.fleet.lanes (snapshot: x-engineering/fleet-lanes), engineering.fleet.prs (snapshot: x-engineering/fleet-prs), engineering.fleet.issues (snapshot: x-engineering/fleet-issues), engineering.fleet.ci (snapshot: x-engineering/fleet-ci), engineering.fleet.spend (snapshot: x-engineering/fleet-spend), engineering.fleet.velocity (snapshot: x-engineering/fleet-velocity), engineering.fleet.products (snapshot: x-engineering/fleet-products), engineering.fleet.health (snapshot: x-engineering/fleet-health), engineering.fleet.events (events: x-engineering/fleet-event)","none","none","none","core","supported"],
  github: ["github","`github-plugin`","v0.0.14","mcp (profile per alias)","github.activity (events: event), github.issues (snapshot: table), github.pulls (snapshot: table), github.notifications (snapshot: inbox), github.releases (snapshot: table), github.runs (snapshot: table), github.workflows (snapshot: table), github.repos (snapshot: table)","write, send, delete, admin","bus","2 min","A","supported"],
  granola: ["granola","`granola-plugin`","v0.0.14","mcp (profile per alias)","granola.meetings (events: meeting), granola.meetings.list (snapshot: list), granola.folders (snapshot: list)","write, send, share, delete, export, admin","bus","5 min","A","supported"],
  gws: ["gws","`gws-plugin`","v0.1.4","integration (profile per alias)","gws.gmail (events: message), gws.gmail.attention (snapshot: inbox), gws.calendar (events: event), gws.calendar.today (snapshot: agenda), gws.image (snapshot: image), gws.doc (snapshot: note), gws.chat (events: message), gws.drive (events: file), gws.tasks (snapshot: list), gws.people (snapshot: table)","write, send, share, delete, export, admin","bus","2 min","pilot","supported"],
  inference: ["inference","`inference-plugin`","v0.0.15","integration (profile per alias)","none","send","none","none","C","supported"],
  jira: ["jira","`jira-plugin`","v0.0.12","mcp (profile per alias)","jira.activity (events: issue), jira.issues (snapshot: table), jira.sprints (snapshot: table), jira.boards (snapshot: table), jira.versions (snapshot: table), jira.filters (snapshot: list)","write, send, delete, export, admin","bus","5 min","A","supported"],
  linear: ["linear","`linear-plugin`","v0.0.14","mcp (profile per alias)","linear.activity (events: issue), linear.issues (snapshot: x-linear/issues), linear.notifications (snapshot: x-linear/inbox), linear.projects (snapshot: table), linear.cycles (snapshot: table), linear.documents (snapshot: table), linear.initiatives (snapshot: table)","write, send, share, delete, admin","bus","5 min","A","supported"],
  messaging: ["messaging","`messaging-plugin`","v0.0.12","none","messaging.conversations (events: message), messaging.tasks (events: task), messaging.inbox (snapshot: inbox), messaging.threads (snapshot: list), messaging.people (snapshot: list)","send","bus","5 min","core","in progress"],
  metaview: ["metaview","`metaview-plugin`","v0.0.11","mcp (profile per alias)","metaview.conversations (events: meeting), metaview.conversations.list (snapshot: table), metaview.screens (snapshot: table), metaview.application-reviews (snapshot: table), metaview.reports (snapshot: list)","write, send, share, delete, admin","bus","15 min","A","supported"],
  model: ["model","`model-plugin`","v0.1.8","integration (profile per alias)","model.providers (snapshot: table), model.models (snapshot: table), model.breakers (snapshot: table), model.audit (snapshot: table)","delete, admin","none","5 min","core","supported"],
  notion: ["notion","`notion-plugin`","v0.0.15","mcp (profile per alias)","notion.pages (events: doc), notion.calendar (snapshot: agenda), notion.databases (snapshot: table), notion.comments (snapshot: table), notion.users (snapshot: table)","write, send, share, delete, export, admin","bus","10 min","A","supported"],
  nova: ["nova","`nova-plugin`","v0.0.13","mcp (profile per alias)","nova.recipe (snapshot: x-nova/recipe)","write, admin","bus","none","core","supported"],
  openrouter: ["openrouter","`openrouter-plugin`","v0.0.12","mcp (profile per alias)","openrouter.credits (snapshot: metric), openrouter.models (snapshot: table), openrouter.providers (snapshot: table), openrouter.keys (snapshot: table), openrouter.presets (snapshot: list), openrouter.batches (snapshot: table)","write, send","bus","none","C","supported"],
  pdf: ["pdf","`pdf-plugin`","v0.0.9","none","none","write, delete, export","none","none","none","supported"],
  plaud: ["plaud","`plaud-plugin`","v0.0.10","mcp (profile per alias)","plaud.recordings (events: meeting), plaud.recent (snapshot: list)","export, admin","none","15 min","A","supported"],
  psychoengine: ["psychoengine","`psychoengine-plugin`","v0.0.6","none","none","write, send, share, delete, export, admin","none","none","C","supported"],
  slack: ["slack","`slack-plugin`","v0.0.17","mcp (profile per alias)","slack.channels (snapshot: table), slack.users (snapshot: table), slack.workspace (events: message), slack.mentions (events: message), slack.direct (events: message)","write, send, share, delete","bus","2 min","pilot","supported"],
  specter: ["specter","`specter-plugin`","v0.0.9","mcp (profile per alias)","specter.saved (events: x-specter/company), specter.saved-searches (snapshot: table), specter.companies (snapshot: table)","admin","none","10 min","A","supported"],
  speech: ["speech","`speech-plugin`","v0.0.9","none","none","write","none","none","C","supported"],
  tavily: ["tavily","`tavily-plugin`","v0.0.16","mcp (profile per alias)","none","write","none","none","C","supported"],
  telegram: ["telegram","`telegram-plugin`","v0.0.7","integration (profile per alias)","telegram.chats (events: message), telegram.direct (events: message), telegram.mentions (events: message), telegram.saved (events: message), telegram.chats.list (snapshot: table), telegram.inbox (snapshot: inbox), telegram.folders (snapshot: list), telegram.scheduled (snapshot: list)","write, send, share, delete, export","bus","2 min","none","supported"],
  telemetry: ["telemetry","`telemetry-plugin`","v0.0.1","none","telemetry.friction (snapshot: table)","none","none","none","core","supported"],
  utilities: ["utilities","`utilities-plugin`","v0.0.14","none","utilities.timers (snapshot: table), utilities.sessions (snapshot: table), utilities.weather (snapshot: record)","write, delete, export, admin","bus","15 min","C","supported"],
  wisprflow: ["wisprflow","`wisprflow-plugin`","v0.0.17","mcp (profile per alias)","wisprflow.meetings (events: meeting), wisprflow.meetings.list (snapshot: list), wisprflow.calendar (snapshot: agenda), wisprflow.folders (snapshot: list), wisprflow.scratchpad (snapshot: list), wisprflow.series (snapshot: list)","write, share, delete, admin","bus","5 min","A","supported"],
  x: ["x","`x-plugin`","v0.0.12","mcp (profile per alias)","x.mentions (events: message), x.bookmarks (events: bookmark), x.timeline (events: message), x.dms (snapshot: inbox), x.trends (snapshot: list), x.lists (snapshot: list)","write, send, delete, export, admin","bus","5 min","pilot","supported"],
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

const MCP_PLUGINS = ["affinity", "artifacts", "ashby", "baku", "bigquery", "bleed", "bloodshot", "bloodsound", "boxd", "browse", "catalog", "charts", "colab", "computer", "databricks", "decisions", "docusign", "elevenlabs", "engineering", "github", "granola", "gws", "inference", "jira", "linear", "memory", "messaging", "metaview", "model", "notion", "nova", "openrouter", "pdf", "plaud", "psychoengine", "slack", "specter", "speech", "tavily", "telegram", "telemetry", "utilities", "wisprflow", "x"]
const BUILT_ON = ["affinity", "ashby", "colab", "docusign", "elevenlabs", "github", "granola", "jira", "linear", "metaview", "notion", "openrouter", "plaud", "slack", "specter", "tavily", "wisprflow", "x"]
const NO_SERVER = ["artifacts", "bigquery", "bloodshot", "bloodsound", "boxd", "browse", "catalog", "charts", "computer", "databricks", "decisions", "engineering", "gws", "inference", "memory", "messaging", "model", "nova", "psychoengine", "speech", "telegram", "telemetry", "utilities"]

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

  test("lists each plugin once across released and pending tables, covering all 44 plugins", () => {
    const released = pluginRows(matrix).map((cells) => cells[0] ?? "")
    const pending = pendingRows(matrix).map((cells) => cells[0] ?? "")
    const all = [...released, ...pending]
    assert.deepEqual([...new Set(all)], all)
    assert.equal(all.length, 44)
    assert.deepEqual([...all].sort(), MCP_PLUGINS)
  })

  test("names the contract version every row was read at", () => {
    assert.match(matrix, /^Contract: `plugin-contract` \*\*v0\.8\.4\*\*\./m)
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

  test("local servers distinguish Baku and Bleed MCP transports from direct Darkline commands", () => {
    const accounts = new Map(pluginRows(matrix).map((cells) => [cells[0], cells[3]]))
    for (const [name, command, mark] of [
      ["baku", "ba mcp", "built on it"],
      ["bleed", "bleed mcp", "built on it"],
      ["pdf", "darkline mcp", "uses the CLI directly"],
    ] as const) {
      const cells = byPlugin.get(name)
      assert.equal(cells?.[2], `\`${command}\` (local stdio)`)
      assert.ok(cells?.[3]?.startsWith(`**${mark}**: `))
      assert.equal(accounts.get(name), "none")
    }
  })

  test("every plugin built on a hosted server has the mcp account mechanism and a server URL", () => {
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
