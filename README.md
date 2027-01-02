# plugin-contract

<!-- header:start -->
<!-- header:meta {"title":"Plugin Contract","tagline_1":"The contract between OpenCode plugins and the apps that use them.","tagline_2":"One manifest, one data model, one error table, one conformance kit.","strip":"wire v2 \u00b7 5 doors \u00b7 Decision 0053 telemetry \u00b7 T0/T1 kit","licence":"MIT","lang":"TypeScript","has_release":true} -->

<div align="center">

[![ci](https://github.com/we-the-rebel-alliance/plugin-contract/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/we-the-rebel-alliance/plugin-contract/actions/workflows/ci.yml)
[![docs](https://img.shields.io/badge/docs-mkdocs%20material-blue.svg)](https://we-the-rebel-alliance.github.io/plugin-contract/)
[![release](https://img.shields.io/github/v/release/we-the-rebel-alliance/plugin-contract?include_prereleases&label=release&logo=github)](https://github.com/we-the-rebel-alliance/plugin-contract/releases)
[![licence](https://img.shields.io/badge/licence-MIT-yellow.svg)](LICENSE)
[![runtime](https://img.shields.io/badge/runtime-TypeScript-orange.svg)](#development)

</div>

```text
 ____  _             _          ____            _                  _
|  _ \| |_   _  __ _(_)_ __    / ___|___  _ __ | |_ _ __ __ _  ___| |_
| |_) | | | | |/ _` | | '_ \  | |   / _ \| '_ \| __| '__/ _` |/ __| __|
|  __/| | |_| | (_| | | | | | | |__| (_) | | | | |_| | | (_| | (__| |_
|_|   |_|\__,_|\__, |_|_| |_|  \____\___/|_| |_|\__|_|  \__,_|\___|\__|
               |___/

   The contract between OpenCode plugins and the apps that use them.
   One manifest, one data model, one error table, one conformance kit.
```

<div align="center">

**The contract between OpenCode plugins and the apps that use them. One manifest, one data model, one error table, one conformance kit.**
wire v2 · 5 doors · Decision 0053 telemetry · T0/T1 kit

[Docs](https://we-the-rebel-alliance.github.io/plugin-contract/) · [Quickstart](#30-second-start) · [Contract](docs/reference/contract.md) · [Development](#development) · [Security](https://github.com/we-the-rebel-alliance/plugin-contract/security/policy)

</div>

<!-- header:end -->

The contract between OpenCode plugins and the apps that use them: one manifest, one data model, one error table, and the
library that reads all three. A plugin declares once what it reads, what it does and how risky each call is; any app can
then use it, and no app is named. It is for plugin authors who declare a capability and for app authors who read and act
on it under a person's grant.

## What it does

- Declares a plugin's identity, host range, accounts, options, methods, sources, actions and bus events in one
  `capabilities` key in its `package.json`, then validates and hashes it from the installed package on disk.
- Wires one handler table to the agent tool, Code Mode and RPC doors, with the input, account, permission and output
  checks in one place.
- Reads an events feed or a snapshot under a grant, with a cursor bound to the plugin, source, account and scope.
- Previews a write, shows what it reaches and changes, then commits it once under a host-signed action grant.
- Reports what each installed plugin may read and do for a person, with the grant behind it.
- Runs the conformance kit, including the recorded host checks and the telemetry catalogue, as one report.

## Contract

- **For:** plugin authors, who declare a provider's capability once and reach every door OpenCode offers, and app
  authors, who discover the installed plugins and read or act under a person's grant; also the people who run the
  conformance kit in a plugin's CI.
- **Not for:** a plugin's own provider calls, which live in its `we-the-rebel-alliance/<name>-plugin` repository, with
  a new plugin starting from [`plugin-template`](https://github.com/we-the-rebel-alliance/plugin-template); the OpenCode
  host, whose own repository holds sign-in, permissions, sessions, scheduling and transport; or an app's placement,
  rendering, consent screens, cadence and caches, which each app holds in its own repository.
- **Publishes:** pushing a `v*` tag triggers `.github/workflows/release.yml` (using `scripts/release.mjs`), which creates a
  GitHub Release holding `plugin-contract-<version>.tgz`, `plugin-contract-conformance-<version>.mjs`,
  `plugin-contract-schemas-<version>.json`, and `SHA256SUMS` (Decision 0092 plain `vX.Y.Z` tags, non-prerelease). Nothing
  is published to npm; a consumer pins the tag, and the committed `dist/` means that install runs no build. Staged
  candidates are installed by full commit and staged asset digests without waiting for a tag.
- **Consumes:** nothing from another repository at runtime: `dist/` imports only Node built-ins. It bundles zod 4.6.7
  (MIT), pinned in `package-lock.json` by version and integrity digest, and the Public Suffix List (MPL-2.0), vendored
  from publicsuffix.org with no version pin. Its build and tests use OpenCode's `@opencode/plugin` and `@opencode/sdk`
  2.6.7, the host API it targets, pinned exactly with their integrity digests, and the rest of its toolchain from npm,
  pinned the same way. Its workflows pin every action by commit and actionlint 1.7.12 by version, checked against its
  release's SHA-256 checksums.
- **Run by:** the plugins that consume it, each pinning an exact release tag and bundling the runtime modules it
  imports; [`plugin-template`](https://github.com/we-the-rebel-alliance/plugin-template) pins a release tag as the
  starting point. `deploy` runs the plugins, not this package.

## Highlights

- **Wired doors from one handler table.** `register` wires the agent tool, Code Mode and RPC doors plus the typed bus writer (`rpc.<name>.<event>`); `accounts` wires vendor MCP servers, and OpenCode `2.6.7` handles MCP Events natively. A plugin writes no door code.
- **No runtime dependencies.** `dist/` imports only Node built-ins, and a published declaration names nothing outside the
  package. A plugin bundles what it imports.
- **Host-neutral.** No module, page or test names an app. An app-only hint is an `x-<app>` key that every other app
  ignores.
- **Untrusted by default.** Provider text is data, never an instruction. Events are screened for secrets, and status and
  logs never carry credentials.
- **One error table.** Every failure reads `CODE: What happened. Next step: What to do.`
- **Greenfield at contract v0.** No compatibility shims, no legacy aliases and no dead code.
- **A release installs with no build.** `dist/` is committed, and a tag carries the package, the conformance kit, the
  JSON Schema bundle and `SHA256SUMS`.

## 30-second start

Node 22 or later. Install a verified v2 package and ask the kit for its host target. The tag example applies after publication:

```sh
npm install github:we-the-rebel-alliance/plugin-contract#v0.8.4
npx plugin-kit hosts
```

It prints `[2.6.7]`. A plugin adds the package as a `devDependency`, starts from
[`plugin-template`](https://github.com/we-the-rebel-alliance/plugin-template) and runs `npx plugin-kit check`. Keep v1 consumers on a separate installation. The v2 reader rejects v1 before registration.
See [manifest v2](docs/reference/manifest.md#canonical-hashing) for consent rules and [shared vectors](fixtures/v2/).

## Documentation

The site is at **https://we-the-rebel-alliance.github.io/plugin-contract/**.

| Section | Pages |
|---|---|
| Getting started | [Installation](docs/getting-started/installation.md), [Quick start](docs/getting-started/quickstart.md) |
| Guides | [Build a plugin](docs/guides/build-a-plugin.md), [How an app uses the contract](docs/guides/consumers.md) |
| Reference | [The contract](docs/reference/contract.md), [The plugin standard](docs/reference/plugin-standard.md), [Decisions](docs/decisions/index.md), the modules below |
| Development | [Architecture](docs/development/architecture.md), [Testing](docs/development/testing.md), [CI](docs/development/ci.md), [Release](docs/development/release.md) |

### Modules

Each module is its own entry point: `import { read } from "@we-the-rebel-alliance/plugin-contract/read"`. A plugin
bundles only what it imports.

| Module | Side | Does | Docs |
|---|---|---|---|
| `.` (root) | both | the contract wire version and the plain validator types | [plugin-contract](docs/reference/plugin-contract.md) |
| `manifest` | both | `capabilities`: schema, validation, lookups and hashing | [manifest](docs/reference/manifest.md) |
| `accounts` | plugin | profiles, names, registration, `account` resolution, status, identity and account events | [accounts](docs/reference/accounts.md) |
| `lazy` | plugin | zero-dependency lazy entry stubs for light plugin startup while keeping Connect and catalogue status working | [lazy](docs/reference/lazy.md) |
| `access` | plugin | the three access levels as permission rules, and the fences a grant compiles to | [access](docs/reference/access.md) |
| `register` | plugin | doors 1 to 3 from one handler table, with input, account, permission and output checks | [register](docs/reference/register.md) |
| `events` | plugin | the event and page model, normaliser, hash, secret screening and the error table | [events](docs/reference/events.md) |
| `telemetry` | plugin | the CloudEvents 1.0 envelope, catalogues, chained audit records, cost lines, trace propagation, OTLP codec and local spool | [telemetry](docs/reference/telemetry.md) |
| `cursor` | plugin | the opaque cursor, bound to plugin, source, account and scope | [cursor](docs/reference/cursor.md) |
| `bus` | plugin | typed `changed`, `status` and `account` nudges, and the reader that decodes them | [bus](docs/reference/bus.md) |
| `credentials` | plugin | host-neutral `resourceToken(audience, { project? })`, `connectorToken(kind)`, host-asserted principal types and hosted workspace credentials | [credentials](docs/reference/credentials.md) |
| `service` | plugin | host-neutral service-embedding declarations and stable-identity service tickets | [service](docs/reference/service.md) |
| `grant` | plugin | the host-signed, single-use action grant: signer, verifier and codes | [grant](docs/reference/grant.md) |
| `execution` | both | durable execution record, single-use grant ledger, status lookup and the authenticated host adapter | [execution](docs/reference/execution.md) |
| `host-work` | both | shared Computer-fetches-work pull wire, four-outcome result schemas and RFC 8785 JCS choice digest | [host-work](docs/reference/host-work.md) |
| `sync-observation` | both | passive local sync snapshots and host authority checks | [sync-observation](docs/reference/sync-observation.md) |
| `presentation` | both | provider metadata, icon references, verified connection state and a neutral browser renderer | [presentation](docs/reference/presentation.md) |
| `sign-in` | app | the five-call client over OpenCode's sign-in routes, its device code and its fake OpenCode | [sign-in](docs/reference/sign-in.md) |
| `outputs` | both | the snapshot shape registry and its JSON Schemas | [outputs](docs/reference/outputs.md) |
| `read` | app | fenced reads, detail reads and `probe`, through the catalogue or embedded | [read](docs/reference/read.md) |
| `read-policy` | both | frozen v2 read authority, selection, param, cache, cursor and direct-ingest policy | [read-policy](docs/reference/read-policy.md) |
| `act` | app | preview then commit of a register-minted plan under a host-signed action grant | [act](docs/reference/act.md) |
| `audit` | app | what each installed plugin may read and do for a person, with the grant behind it, and its Markdown report | [audit](docs/reference/audit.md) |
| `params` | app | a snapshot's param schemas, relative times, windows and `$me`, resolved at read time | [params](docs/reference/params.md) |
| `pick` | app | field selection, checked against the output's schema | [pick](docs/reference/pick.md) |
| `catalog` | app, catalogue | installed manifests, the broker request and the consumer's reader | [catalog](docs/reference/catalog.md) |
| `hints` | plugin | the generic hint file: frontmatter, limits and checks | [hints](docs/reference/hints.md) |
| `schemas` | both | every published JSON Schema, by name | [schemas](docs/reference/schemas.md) |
| `release` | dev, CI | plain `vX.Y.Z` tag grammar, canonical staged pins, `release.v1` manifests, `sealed-bundle.v1`, sums and `publication-receipt.v1` | [release](docs/reference/release.md) |
| `conformance` | CI | T0, T1 and every recorded check, as one report | [conformance](docs/reference/conformance.md) |
| `kit` | dev | the `plugin-kit` binary, the release guards and the shared host harness | [kit](docs/reference/kit.md) |

The [contract](docs/reference/contract.md) is the authority; [how an app uses the contract](docs/guides/consumers.md) is
the app's end-to-end guide; the event and cursor model is in [events](docs/reference/events.md) and
[cursor](docs/reference/cursor.md).

### `plugin-kit`

`plugin-kit` ships inside this package as a binary and a dev export. A plugin adds the package as a `devDependency` and
runs the binary from `node_modules/.bin/plugin-kit`; it never bundles the kit into its own `dist/`. Every command runs
from the plugin's root, or with `--dir <path>`; `--json` prints one JSON object; a command exits `0` when it passes, `1`
when a finding is an error, and `2` for a usage mistake.

| Command | Does |
|---|---|
| `npx plugin-kit check` | everything a pull request needs: the conformance report, the doc file set, forbidden patterns, no bundled kit |
| `npx plugin-kit docs --check` | every generated doc section matches the manifest |
| `npx plugin-kit record --account work` | the record pass, then redact `fixtures/conformance.json` |
| `npx plugin-kit conformance --host 2.6.7` | the whole report; `--record` while a fixture is being written |
| `npx plugin-kit hosts` | the OpenCode release matrix: `[2.6.7]` |
| `npx plugin-kit release 0.0.1 --dry-run` | in a plugin repo: the release guard and local `v0.0.1` tag plan |
| `npx plugin-kit supported --wave A --status planned` | this plugin's `SUPPORTED.md` row |
| `npx plugin-kit forbidden` | app identifiers, `main`-branch links and secrets |
| `npx plugin-kit friction` | summarise local `plugin.refused@1` and `tool.friction@1` spools without PII |
| `npx plugin-kit ship --endpoint https://otel.example.com` | ship local telemetry spools to an OTLP/HTTP JSON collector |

[docs/reference/kit.md](docs/reference/kit.md) describes each command, the generated sections, the fixture redaction, the
release guards and the host harness.

## Development

You need Node 22.18 or later, and Python 3 for the docs site.

```sh
npm ci --ignore-scripts
npm run check

python3 -m venv /tmp/plugin-contract-docs
/tmp/plugin-contract-docs/bin/pip install -r docs/requirements.txt
/tmp/plugin-contract-docs/bin/mkdocs build --strict --site-dir /tmp/plugin-contract-site
```

`npm run check` runs the typecheck, the build, the committed `dist/` check, the Node tests and the conformance self-test.
CI also runs the Bun tests, the kit on every example, the release dry run and actionlint. See
[CONTRIBUTING.md](CONTRIBUTING.md) and [Testing](docs/development/testing.md).

## Release

A release is prepared in one pull request, `chore(release): prepare vX.Y.Z`: the plain version in `package.json` and
`package-lock.json`, the `CHANGELOG.md` section, and `dist/` rebuilt. Pushing a `vX.Y.Z` tag on `master`
runs `.github/workflows/release.yml` (using `scripts/release.mjs`); nothing is published to npm. The staged sidecar and cold-install steps are in
[Release](docs/development/release.md) and [release](docs/reference/release.md).

## Licence

MIT. See [LICENSE](LICENSE). `dist/` bundles zod (MIT); see [dist/THIRD-PARTY-NOTICES.md](dist/THIRD-PARTY-NOTICES.md).
