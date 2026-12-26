# Supported plugins

The plugins in the programme, and whether each meets the plugin standard at this contract version. `plugin-kit
supported` prints a row from the plugin's manifest at the listed tag (repository, tag, account mechanism, sources,
write classes, signals and suggested cadence) and a maintainer pastes it here. `Wave` and `Status` are programme
decisions rather than manifest data, passed as `--wave` and `--status`.

`Status: supported` is the only claim that the listed tag passes `plugin-kit check` with a conformance report, pins this
contract version in its `package.json`, and ships `conformance.json` and `SHA256SUMS` with its Release. `planned` and
`in progress` are not a conformance claim; `failing` means a tag that passed before no longer does. A plugin that does
not reach `supported` is not listed as supported under this contract version.


Every row below is a historical v1 release, recorded on OpenCode `2.6.4` with `tested` including `"2.6.4"` (inside
`>=2.5.1 <2.7.0`); rows that also tested the `2.5.1` compatibility floor list it alongside `"2.6.4"`.

Contract: `plugin-contract` **v0.10.0**. OpenCode: **2.6.7** exact beta host baseline (`2.6.7`; `tested: []` pending independent stock binary verification). Unmodified `2.6.7` has the same C3/RPC/storage-CAS limitations as `2.6.6`; the historical v1 rows and pins are unchanged.

Legend:
- **Tag:** the plugin's released tag the row was read at: `v<version>` from its `package.json`.
- **Accounts:** the manifest's `accounts.via`: `integration` (the plugin holds the credentials: one OpenCode integration
  per alias), `mcp` (the vendor's MCP server holds them: one server per alias), `local` (machine or OS user), `none`
  (signs in to nothing). `(profile per alias)` when the manifest profiles each alias.
- **Sources:** `<id> (events: <reads>)` or `<id> (snapshot: <output>)`, exactly the kit's cell; `none` for a tools-only
  plugin.
- **Write classes:** the method classes, in the contract's order: `write`, `send`, `share`, `delete`, `export`, `admin`.
- **Signals:** how a source can nudge (`bus` (`rpc.<name>.changed`), `mcp-events`, `webhook`) as the manifest declares
  them; a plugin lists only the ones it has, or `none`.
- **Suggested cadence:** the smallest `suggestMinutes` in the manifest, as `2 min`, `1 hour` or `1 day`.
- **Status:** `planned`, `in progress`, `supported`, `failing`.
- **Built on the company's MCP server:** `built on it` when the manifest has `accounts.via: "mcp"` and the plugin passes
  the server's tools through (`mcp:*` or `mcp:<tool>` rows) or calls them from `src/provider/`; `no server to build on`
  when there is no outside company, the company has no MCP server, or its servers cover none of the plugin's job, with
  one clause of evidence (a link to the company's docs, or "our own code"); `not yet` when a company server exists or may
  exist and the plugin does not use it, with a link to the task that will settle it.

## Data sources

| Plugin | Repository | Tag | Accounts | Sources (kind: reads/output) | Write classes | Signals | Suggested cadence | Wave | Status |
|---|---|---|---|---|---|---|---|---|---|
| slack | `slack-plugin` | v0.0.12 | mcp (profile per alias) | slack.workspace (events: message), slack.mentions (events: message), slack.direct (events: message) | write, send, share, delete | bus | 2 min | pilot | supported |
| x | `x-plugin` | v0.0.8 | mcp (profile per alias) | x.mentions (events: message), x.bookmarks (events: bookmark), x.timeline (events: message) | write, send, delete, export, admin | none | 5 min | pilot | supported |
| github | `github-plugin` | v0.0.10 | mcp (profile per alias) | github.activity (events: event), github.issues (snapshot: table) | write, send, delete, admin | bus | 2 min | A | supported |
| linear | `linear-plugin` | v0.0.10 | mcp (profile per alias) | linear.activity (events: issue), linear.issues (snapshot: list) | write, send, share, delete | bus | 5 min | A | supported |
| jira | `jira-plugin` | v0.0.8 | mcp (profile per alias) | jira.activity (events: issue) | write, send, delete, export, admin | none | 5 min | A | supported |
| notion | `notion-plugin` | v0.0.11 | mcp (profile per alias) | notion.pages (events: doc) | write, send, share, delete, export, admin | none | 10 min | A | supported |
| granola | `granola-plugin` | v0.0.10 | mcp (profile per alias) | granola.meetings (events: meeting), granola.meetings.list (snapshot: list) | write, send, share, delete, export | none | 5 min | A | supported |
| wisprflow | `wisprflow-plugin` | v0.0.13 | mcp (profile per alias) | wisprflow.meetings (events: meeting), wisprflow.meetings.list (snapshot: list) | none | none | 5 min | A | supported |
| plaud | `plaud-plugin` | v0.0.7 | mcp (profile per alias) | plaud.recordings (events: meeting), plaud.recent (snapshot: list) | export | none | 15 min | A | supported |
| metaview | `metaview-plugin` | v0.0.7 | mcp (profile per alias) | metaview.conversations (events: meeting) | write, send, share, delete | none | 15 min | A | supported |
| ashby | `ashby-plugin` | v0.0.9 | mcp (profile per alias) | ashby.interviews (events: meeting) | write, send | none | 2 min | A | supported |
| affinity | `affinity-plugin` | v0.0.8 | mcp (profile per alias) | affinity.meetings (events: meeting), affinity.companies (snapshot: list) | write, send, share, delete, export | none | 2 min | A | supported |
| elevenlabs | `elevenlabs-plugin` | v0.0.12 | mcp (profile per alias) | elevenlabs.conversations (events: session), elevenlabs.conversations.list (snapshot: list) | write, send, delete, export | none | 2 min | A | supported |
| specter | `specter-plugin` | v0.0.7 | mcp (profile per alias) | specter.saved (events: x-specter/company) | write | none | 10 min | A | supported |
| docusign | `docusign-plugin` | v0.0.6 | mcp (profile per alias) | docusign.envelopes (events: x-docusign/envelope) | write, send, delete, admin | bus | 15 min | A | supported |
| bigquery | `bigquery-plugin` | v0.0.7 | integration (profile per alias) | bigquery.jobs (events: x-bigquery/job), bigquery.saved (snapshot: table), bigquery.query (snapshot: table) | write, share, delete, export, admin | bus | 5 min | B | supported |
| databricks | `databricks-plugin` | v0.0.6 | integration (profile per alias) | databricks.queries (events: x-databricks/query), databricks.runs (events: x-databricks/run), databricks.saved (snapshot: table) | write, share, delete, export, admin | bus | 2 min | B | supported |
| colab | `colab-plugin` | v0.0.7 | mcp (profile per alias) | colab.runs (events: x-colab/run), colab.runtimes (snapshot: table) | write, delete, export | bus | none | B | supported |
| artifacts | `artifacts-plugin` | v0.1.10 | integration (profile per alias) | artifacts.files (snapshot: table), artifacts.folders (snapshot: table), artifacts.versions (snapshot: table) | write, send, share, delete, export | none | 15 min | core | supported |
| decisions | `decisions-plugin` | v0.0.15 | integration (profile per alias) | decisions.queue (snapshot: inbox), decisions.held-back (snapshot: inbox), decisions.calibration (snapshot: record) | write, send | bus | 1 min | core | supported |
| telegram | `telegram-plugin` | v0.0.3 | integration (profile per alias) | telegram.chats (events: message), telegram.direct (events: message), telegram.mentions (events: message) | write, send, delete, export | bus | 2 min | none | supported |
| nova | `nova-plugin` | v0.0.10 | mcp (profile per alias) | nova.recipe (snapshot: x-nova/recipe) | write, admin | none | none | core | supported |

## Local sources

| Plugin | Repository | Tag | Accounts | Sources (kind: reads/output) | Write classes | Signals | Suggested cadence | Wave | Status |
|---|---|---|---|---|---|---|---|---|---|
| boxd | `boxd-plugin` | v0.1.7 | none | boxd.works (events: x-boxd/work), boxd.works.list (snapshot: list) | write, delete, export, admin | bus | 1 min | C | supported |
| charts | `charts-plugin` | v0.0.13 | none | charts.state (snapshot: list) | write | bus | none | C | supported |
| engineering | `engineering-plugin` | v0.0.6 | none | engineering.fleet.lanes (snapshot: x-engineering/fleet-lanes), engineering.fleet.prs (snapshot: x-engineering/fleet-prs), engineering.fleet.issues (snapshot: x-engineering/fleet-issues), engineering.fleet.ci (snapshot: x-engineering/fleet-ci), engineering.fleet.spend (snapshot: x-engineering/fleet-spend), engineering.fleet.velocity (snapshot: x-engineering/fleet-velocity), engineering.fleet.products (snapshot: x-engineering/fleet-products), engineering.fleet.health (snapshot: x-engineering/fleet-health), engineering.fleet.events (events: x-engineering/fleet-event) | none | none | none | core | supported |
| memory | `memory-plugin` | v0.1.13 | none | memory.index (snapshot: note), memory.due (snapshot: list) | write, share, delete | none | none | core | supported |
| messaging | `messaging-plugin` | v0.0.11 | none | messaging.conversations (events: message), messaging.tasks (events: task), messaging.inbox (snapshot: inbox), messaging.threads (snapshot: list), messaging.people (snapshot: list) | send | none | 5 min | core | supported |

## Tools only (no sources)

| Plugin | Repository | Tag | Accounts | Sources (kind: reads/output) | Write classes | Signals | Suggested cadence | Wave | Status |
|---|---|---|---|---|---|---|---|---|---|
| gws | `gws-plugin` | v0.1.0 | integration (profile per alias) | none | write, send, share, delete, export | none | none | pilot | supported |
| tavily | `tavily-plugin` | v0.0.12 | mcp (profile per alias) | none | write | none | none | C | supported |
| openrouter | `openrouter-plugin` | v0.0.8 | mcp (profile per alias) | none | write, send | none | none | C | supported |
| inference | `inference-plugin` | v0.0.13 | integration (profile per alias) | none | send | none | none | C | supported |
| browse | `browse-plugin` | v0.0.13 | none | none | write, delete, export, admin | none | none | C | supported |
| utilities | `utilities-plugin` | v0.0.12 | none | none | write, delete, export, admin | none | none | C | supported |
| speech | `speech-plugin` | v0.0.8 | none | none | write | none | none | C | supported |
| catalog | `catalog-plugin` | v0.0.8 | none | none | write | none | none | 6 | supported |
| computer | `computer-plugin` | v0.0.6 | none | none | write | none | none | core | supported |
| model | `model-plugin` | v0.0.11 | integration (profile per alias) | none | delete, admin | none | none | core | supported |
| baku | `baku-plugin` | v0.0.7 | none | none | write, delete, export, admin | none | none | C | supported |
| psychoengine | `psychoengine-plugin` | v0.0.1 | none | none | write, send, delete, export, admin | none | none | C | supported |
| pdf | `pdf-plugin` | v0.0.5 | none | none | write, delete, export | none | none | none | supported |

## Built on the company's MCP server


| Plugin | Company | Company's MCP server | Mark |
|---|---|---|---|
| gws | Google Workspace | none | **no server to build on**: the official [gwscli](https://developers.google.com/workspace/guides/workspace-cli) is Google's agent path across these nine services; the per-product `*mcp.googleapis.com` services are OAuth prerequisites, not one plugin MCP server |
| slack | Slack | https://mcp.slack.com/mcp | **built on it** |
| x | X | https://api.x.com/mcp | **built on it** |
| github | GitHub | https://api.githubcopilot.com/mcp/ | **built on it** |
| linear | Linear | https://mcp.linear.app/mcp | **built on it** |
| jira | Atlassian | https://mcp.atlassian.com/v2/mcp?tools=all | **built on it** |
| notion | Notion | https://mcp.notion.com/mcp | **built on it** |
| granola | Granola | https://mcp.granola.ai/mcp | **built on it** |
| wisprflow | Wispr Flow | https://api.wisprflow.ai/connect/mcp | **built on it** |
| plaud | Plaud | https://mcp.plaud.ai/mcp | **built on it** |
| metaview | Metaview | https://mcp.metaview.ai/mcp | **built on it** |
| ashby | Ashby | https://mcp.ashbyhq.com/mcp/v1 | **built on it** |
| affinity | Affinity | https://mcp.affinity.co/mcp | **built on it** |
| elevenlabs | ElevenLabs | https://api.elevenlabs.io/v1/mcp (region per profile) | **built on it** |
| specter | Specter | https://mcp.tryspecter.com/mcp | **built on it** |
| docusign | Docusign | https://mcp.docusign.com/mcp | **built on it** |
| bigquery | Google Cloud | none that covers the job | **no server to build on**: [Google's BigQuery MCP server](https://cloud.google.com/bigquery/docs/reference/mcp) takes no byte cap and has no jobs feed, saved-query snapshot, export or plan-then-commit |
| databricks | Databricks | none that covers the job | **no server to build on**: [Databricks' managed MCP servers](https://docs.databricks.com/aws/en/agents/mcp-tools/built-in-mcp-services) run raw SQL, answer Genie questions and call one Unity Catalog function, not this plugin's job |
| colab | Google Colab | https://aiplatform.googleapis.com/mcp/notebook (Agent Platform) | **built on it** |
| boxd | none (ours) | none | **no server to build on**: our own code |
| charts | none (ours) | none | **no server to build on**: our own code |
| tavily | Tavily | https://mcp.tavily.com/mcp/ | **built on it** |
| openrouter | OpenRouter | https://mcp.openrouter.ai/mcp | **built on it** |
| inference | OpenRouter | none for typed extraction | **no server to build on**: [OpenRouter's MCP server](https://openrouter.ai/docs/guides/overview/mcp-server) tests prompts and live data, not typed extraction |
| browse | none (ours) | none | **no server to build on**: our own code, the browse extension |
| utilities | none (ours) | none | **no server to build on**: our own code |
| speech | none (ours) | none | **no server to build on**: our own code |
| catalog | none (ours) | none | **no server to build on**: our own code |
| artifacts | none (ours) | none | **no server to build on**: our own code |
| decisions | none (ours) | none | **no server to build on**: our own code |
| telegram | Telegram | none | **no server to build on**: Telegram hosts no MCP server for a person's account, only [its own API](https://core.telegram.org/api) |
| engineering | none (ours) | none | **no server to build on**: our own code |
| memory | none (ours) | none | **no server to build on**: our own code |
| messaging | none (ours) | none | **no server to build on**: our own code |
| computer | none (ours) | none | **no server to build on**: our own code |
| model | none (ours) | none | **no server to build on**: our own code |
| baku | none (ours) | none | **no server to build on**: our own code |
| nova | none (ours) | none | **no server to build on**: our own code |
| psychoengine | none (ours) | none | **no server to build on**: our own code |
| pdf | Darkline | none | **no server to build on**: [Darkline](https://github.com/anomalyco/darkline) is a local CLI with no MCP server |

## Not on the contract
| Repository (today) | Why |
|---|---|
| `opencode-mem`, `opencode-mem-deploy` | a consumer and its own service, not a plugin on this standard for now |
| `opencode-messaging` | not needed now |
| `opencode-evals` | tooling, not a plugin on this standard |
| `opencode-history` | retired and archived (owner, 24 Nov): OpenCode's session tools replace it, and `utilities-plugin` carries two stopgaps until OpenCode covers the rest |
| `opencode-jobs` | retired and archived (owner, 24 Nov): OpenCode automations replace its scheduler; nothing to migrate |
| an app's own model provider | owned by that app, in its own repository |
| `opencode-hindsight`, `opencode-web-runtime`, `opencode-vps` | not plugins on this standard |
| `opencode-release-rehearsal` | replaced by `plugin-kit release --dry-run` |
| every `*-archive` and archived repository | archived; not migrated |
