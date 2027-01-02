# plugin-contract

The contract between OpenCode plugins and the apps that use them: one manifest, one data model, one error table, and
the library that reads all three. A plugin declares once what it reads, what it does and how risky each call is; any app
can then use it, and no app is named.

## For whom

Plugin authors who declare a capability once and reach every door OpenCode offers. App authors who discover the
installed plugins, read a source and commit an action under a person's grant. People who run the conformance kit in CI.

## Where to start

| I want to | Read |
|---|---|
| Install the package in a plugin or an app | [Installation](getting-started/installation.md), [Quick start](getting-started/quickstart.md) |
| Build a plugin on the contract | [Build a plugin](guides/build-a-plugin.md), [The plugin standard](reference/plugin-standard.md) |
| Build an app that reads and acts | [How an app uses the contract](guides/consumers.md) |
| Look up a module, an error or a schema | [The contract](reference/contract.md), the modules below |
| Build, test, release or follow CI | [Architecture](development/architecture.md), [Testing](development/testing.md), [CI](development/ci.md), [Release](development/release.md) |

## Reference

### The contract and the standard

- [The contract](reference/contract.md): the whole agreement, from the manifest and accounts to sources, actions,
  doors, bus events, status, errors, trust, catalogue, conformance and versions.
- [The plugin standard](reference/plugin-standard.md): what every `<name>-plugin` repository must be, and its definition
  of done.
- [Decisions](decisions/index.md): the settled decisions behind contract v0.

### Plugin modules

- [plugin-contract](reference/plugin-contract.md): the root entry, with the contract wire version and the plain
  validator types.
- [manifest](reference/manifest.md): the `capabilities` key, its schema, validation, lookups and canonical hash.
- [accounts](reference/accounts.md): profiles, names, registration, `account` resolution, status, identity and account events.
- [lazy](reference/lazy.md): zero-dependency lazy entry stubs for light plugin startup while keeping Connect and catalogue status working.
- [access](reference/access.md): the three access levels as permission rules, and the fences a grant compiles to.
- [register](reference/register.md): doors 1 to 3 from one handler table, with input, account, permission and output
  checks.
- [events](reference/events.md): the event and page model, the normaliser, hash, secret screening and the error table.
- [telemetry](reference/telemetry.md): the CloudEvents 1.0 envelope, catalogues, chained audit records, cost lines, trace propagation, OTLP codec and local spool.
- [cursor](reference/cursor.md): the opaque cursor, bound to plugin, source, account and scope.
- [bus](reference/bus.md): typed `changed`, `status` and `account` nudges, and the reader that decodes them.
- [credentials](reference/credentials.md): host-neutral `resourceToken(audience, { project? })` and `connectorToken(kind)` credential access, host-asserted principal, across managed hosts and standalone OpenCode.
- [service](reference/service.md): host-neutral service-embedding declarations and stable-identity service tickets for embedded service plugins.
- [grant](reference/grant.md): the host-signed, single-use action grant, its signer, verifier and codes.
- [execution](reference/execution.md): the durable execution record, single-use grant ledger, status lookup and authenticated host adapter.
- [host-work](reference/host-work.md): the shared Computer-fetches-work pull wire, four-outcome result schemas and RFC 8785 JCS choice digest.
- [sync-observation](reference/sync-observation.md): passive sync health for an authorised Computer.
- [hints](reference/hints.md): the generic hint file a source may ship for a model-based consumer.
- [schemas](reference/schemas.md): every JSON Schema the package publishes, by name.
- [release](reference/release.md): the beta tag grammar, staged dependency pins, release manifests, sums and publication receipts.

### App modules

- [read](reference/read.md): fenced reads, detail reads and `probe`, through the catalogue or embedded.
- [read-policy](reference/read-policy.md): frozen v2 read authority, selection, param, cache, cursor and direct-ingest policy.
- [act](reference/act.md): preview then commit of a register-minted plan under a host-signed action grant.
- [presentation](reference/presentation.md) for portable connection screens and package artwork.
- [sign-in](reference/sign-in.md): the five-call client over OpenCode's own sign-in routes, with its device code and fake OpenCode.
- [audit](reference/audit.md): what each installed plugin may read and do for a person, with the grant behind it.
- [params](reference/params.md): a snapshot's param schemas, relative times, windows and `$me`, resolved at read time.
- [pick](reference/pick.md): field selection, checked against the output's schema.
- [catalog](reference/catalog.md): installed manifests, the broker request and the consumer's reader.
- [outputs](reference/outputs.md): the snapshot shape registry and its JSON Schemas.

### Conformance and the kit

- [conformance](reference/conformance.md): T0, T1 and every recorded check, as one report.
- [kit](reference/kit.md): the `plugin-kit` binary, its commands, the host harness and the release guards.

## Development

The repository's own guide and commands are in [AGENTS.md](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/AGENTS.md)
and [CONTRIBUTING.md](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/CONTRIBUTING.md). The site
also covers [architecture](development/architecture.md), [testing](development/testing.md), [CI](development/ci.md) and
[release](development/release.md).
