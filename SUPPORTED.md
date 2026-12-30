# Supported plugins

The plugins in the programme, and whether each meets the plugin standard at this contract version. `plugin-kit
supported` prints a row from the plugin's manifest at the listed tag (repository, tag, account mechanism, sources,
write classes, signals and suggested cadence) and a maintainer pastes it here. `Wave` and `Status` are programme
decisions rather than manifest data, passed as `--wave` and `--status`.

`Status: supported` is the only claim that the listed tag passes `plugin-kit check` with a conformance report, pins this
contract version in its `package.json`, and ships `conformance.json` and `SHA256SUMS` with its Release. `planned` and
`in progress` are not a conformance claim; `failing` means a tag that passed before no longer does. A plugin that does
not reach `supported` is not listed as supported under this contract version.

Contract: `plugin-contract` **v0.8.3**. OpenCode: **2.6.7** (record `host.tested: ["2.6.7"]` only after independent
stock OpenCode `2.6.7` verification).

Legend:
- **Tag:** the plugin's released tag the row was read at: plain `vX.Y.Z` matching `package.json` (Decision 0092).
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
| slack | `slack-plugin` | v0.0.15 | mcp (profile per alias) | slack.channels (snapshot: table), slack.workspace (events: message), slack.mentions (events: message), slack.direct (events: message) | write, send, share, delete | bus | 2 min | pilot | in progress |
| x | `x-plugin` | v0.0.10 | mcp (profile per alias) | x.mentions (events: message), x.bookmarks (events: bookmark), x.timeline (events: message), x.dms (snapshot: inbox) | write, send, delete, export, admin | bus | 5 min | pilot | in progress |
| gws | `gws-plugin` | v0.1.2 | integration (profile per alias) | gws.gmail (events: message), gws.gmail.attention (snapshot: inbox), gws.calendar (events: event), gws.calendar.today (snapshot: agenda), gws.image (snapshot: image), gws.doc (snapshot: note), gws.chat (events: message), gws.drive (events: file), gws.tasks (snapshot: list) | write, send, share, delete, export, admin | bus | 2 min | pilot | in progress |
| github | `github-plugin` | v0.0.12 | mcp (profile per alias) | github.activity (events: event), github.issues (snapshot: table), github.pulls (snapshot: table), github.notifications (snapshot: inbox) | write, send, delete, admin | bus | 2 min | A | in progress |
| linear | `linear-plugin` | v0.0.12 | mcp (profile per alias) | linear.activity (events: issue), linear.issues (snapshot: x-linear/issues), linear.notifications (snapshot: x-linear/inbox), linear.projects (snapshot: table), linear.cycles (snapshot: table) | write, send, share, delete, admin | bus | 5 min | A | in progress |
| jira | `jira-plugin` | v0.0.10 | mcp (profile per alias) | jira.activity (events: issue), jira.issues (snapshot: table), jira.sprints (snapshot: table) | write, send, delete, export, admin | bus | 5 min | A | in progress |
| notion | `notion-plugin` | v0.0.13 | mcp (profile per alias) | notion.pages (events: doc), notion.calendar (snapshot: agenda), notion.databases (snapshot: table) | write, send, share, delete, export, admin | bus | 10 min | A | in progress |
| granola | `granola-plugin` | v0.0.12 | mcp (profile per alias) | granola.meetings (events: meeting), granola.meetings.list (snapshot: list) | write, send, share, delete, export, admin | bus | 5 min | A | in progress |
| wisprflow | `wisprflow-plugin` | v0.0.15 | mcp (profile per alias) | wisprflow.meetings (events: meeting), wisprflow.meetings.list (snapshot: list), wisprflow.calendar (snapshot: agenda) | write, share, delete, admin | bus | 5 min | A | in progress |
| plaud | `plaud-plugin` | v0.0.9 | mcp (profile per alias) | plaud.recordings (events: meeting), plaud.recent (snapshot: list) | export, admin | none | 15 min | A | in progress |
| metaview | `metaview-plugin` | v0.0.9 | mcp (profile per alias) | metaview.conversations (events: meeting), metaview.conversations.list (snapshot: table) | write, send, share, delete, admin | bus | 15 min | A | in progress |
| ashby | `ashby-plugin` | v0.0.11 | mcp (profile per alias) | ashby.interviews (events: meeting), ashby.tasks (snapshot: list), ashby.pipeline (snapshot: table) | write, send, admin | bus | 2 min | A | in progress |
| affinity | `affinity-plugin` | v0.0.9 | mcp (profile per alias) | affinity.meetings (events: meeting), affinity.companies (snapshot: table) | write, send, share, delete, export, admin | none | 2 min | A | in progress |
| elevenlabs | `elevenlabs-plugin` | v0.0.14 | mcp (profile per alias) | elevenlabs.conversations (events: session), elevenlabs.conversations.list (snapshot: list) | write, send, delete, export, admin | none | 2 min | A | in progress |
| docusign | `docusign-plugin` | v0.0.9 | mcp (profile per alias) | docusign.envelopes (events: x-docusign/envelope), docusign.envelopes.list (snapshot: table), docusign.workflows.list (snapshot: table) | write, send, delete, admin | bus | 15 min | A | in progress |
| bigquery | `bigquery-plugin` | v0.0.8 | integration (profile per alias) | bigquery.jobs (events: x-bigquery/job), bigquery.saved (snapshot: table), bigquery.query (snapshot: table) | write, share, delete, export, admin | bus | 5 min | B | in progress |
| databricks | `databricks-plugin` | v0.0.9 | integration (profile per alias) | databricks.queries (events: x-databricks/query), databricks.runs (events: x-databricks/run), databricks.saved (snapshot: table) | write, share, delete, export, admin | bus | 2 min | B | in progress |
| colab | `colab-plugin` | v0.0.8 | mcp (profile per alias) | colab.runs (events: x-colab/run), colab.runtimes (snapshot: table) | write, delete, export, admin | bus | none | B | in progress |
| openrouter | `openrouter-plugin` | v0.0.10 | mcp (profile per alias) | openrouter.credits (snapshot: metric) | write, send | bus | none | C | in progress |

## Local sources

| Plugin | Repository | Tag | Accounts | Sources (kind: reads/output) | Write classes | Signals | Suggested cadence | Wave | Status |
|---|---|---|---|---|---|---|---|---|---|
| messaging | `messaging-plugin` | v0.0.12 | none | messaging.conversations (events: message), messaging.tasks (events: task), messaging.inbox (snapshot: inbox), messaging.threads (snapshot: list), messaging.people (snapshot: list) | send | bus | 5 min | core | in progress |

## Tools only (no sources)

| Plugin | Repository | Tag | Accounts | Sources (kind: reads/output) | Write classes | Signals | Suggested cadence | Wave | Status |
|---|---|---|---|---|---|---|---|---|---|
| tavily | `tavily-plugin` | v0.0.14 | mcp (profile per alias) | none | write | none | none | C | in progress |

## Pending clean vX.Y.Z release

Plugins currently on prerelease tags (or with an unreleased v2 migration on `master`), moving into the tables above as
each pins `v0.8.3` and cuts a clean `vX.Y.Z` release:

| Plugin | Repository | Shape | Wave |
|---|---|---|---|
| artifacts | `artifacts-plugin` | data sources and actions | core |
| baku | `baku-plugin` | tools only (localMachine) | C |
| boxd | `boxd-plugin` | local sources and actions | C |
| browse | `browse-plugin` | tools only | C |
| catalog | `catalog-plugin` | tools only (broker) | 6 |
| charts | `charts-plugin` | local sources and actions | C |
| computer | `computer-plugin` | actions only (localMachine) | core |
| decisions | `decisions-plugin` | data sources and actions | core |
| engineering | `engineering-plugin` | local sources only (read-only fleet) | core |
| inference | `inference-plugin` | actions only | C |
| memory | `memory-plugin` | local sources and actions | core |
| model | `model-plugin` | actions only (admin) | core |
| nova | `nova-plugin` | data sources and actions | core |
| pdf | `pdf-plugin` | actions only | none |
| psychoengine | `psychoengine-plugin` | tools only (localMachine) | C |
| specter | `specter-plugin` | data sources only | A |
| speech | `speech-plugin` | actions only | C |
| telegram | `telegram-plugin` | data sources and actions | none |
| utilities | `utilities-plugin` | actions only | C |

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
