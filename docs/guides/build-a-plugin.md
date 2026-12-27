# Build a plugin

An OpenCode plugin on this contract declares its capabilities once, wires one handler table, and lets the kit prove the
declaration against the code. This guide follows that path for a new plugin.

## 1. Start from the template

[`plugin-template`](https://github.com/we-the-rebel-alliance/plugin-template) has the layout, the manifest, the
handlers, the tests and the CI the [plugin standard](../reference/plugin-standard.md) asks for. Add the contract as a
`devDependency` and pin the release tag you test:

```sh
npm install --save-dev github:we-the-rebel-alliance/plugin-contract#v0.0.0-beta.2
```

## 2. Declare the manifest

The plugin's `package.json` carries one top-level `capabilities` key. It names the plugin, its host range, its accounts,
its options, every method and its class, the sources an app may bind to, the actions a person may take, and the bus
events it emits. [The manifest](../reference/manifest.md) is the full shape, and the contract is the authority.

A method is declared with its class and, when it takes an account, `accounts: "optional"`. A write is a preview method
with `plans: true` and a commit method with `commits: "<preview>"`. The plugin kit checks both against the live tools.

## 3. Wire the doors

One `register` call wires the agent tools, Code Mode and RPC from one handler table. The host check runs first, so an
OpenCode release without a required API leaves no half-wired plugin behind:

```ts
import { Plugin } from "@opencode/plugin"
import { assertHost, register } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest } from "./manifest.ts"
import { handlers } from "./handlers/index.ts"

export default Plugin.define({
  id: manifest.plugin.name,
  async setup(ctx) {
    assertHost(ctx, manifest)
    const registration = await register(ctx, manifest, handlers)
    return () => registration.dispose()
  },
})
```

[`register`](../reference/register.md) describes the handler table, the account and permission checks, the plan and
commit rules, and the errors it returns.

A handler's answer is checked against the method's `output` schema and answered over RPC as it is. When the agent should
read hand-written text instead of the JSON of the value, answer `{ content, metadata? }`: `content` is the tool's text
and `metadata` an object the host keeps beside it. Every other answer keeps the default text, itself for a string and
its JSON otherwise. The answer passes the same gate, access rules and grants as any other.

## 4. Capture what happens

Every call through the agent tools and RPC writes a CloudEvents 1.0 record (`plugin.read@1`, `plugin.plan@1`,
`plugin.commit@1` or `plugin.refused@1`) to the local spool, and every act and refusal appends a chained
`audit.record@1` (failing closed on acts when the spool cannot be written). Pass `telemetry: { version }` in
`register`'s fourth argument so events carry your package version, and attach `createBrickFetch` when calling first-party
bricks or external providers so `call.traceparent` and `call.tracestate` propagate only inside first-party trust
boundaries. Provider-reported monetary charges emit 18-field `cost.line@2` records, and plugins with domain events
declare a `capabilities.telemetry` brick catalogue (`plugin.<plugin>.<event>@<version>`). A handler emits its nudges on
`call.bus`; provider text, input, output, credentials and grants are never captured.
[Telemetry](../reference/telemetry.md) describes the envelope, catalogues, audit chains and local spool.

## 5. Run the kit

```sh
npx plugin-kit check
```

The command runs T0 and T1 on every tested host, checks the generated documentation, scans for forbidden patterns and
confirms that the plugin does not bundle the kit. [The kit](../reference/kit.md) has every command and its options.

Record the conformance fixtures from a real account before a release:

```sh
npx plugin-kit record --account work
```

The record pass redacts secrets and personal data and writes the fixture the plugin's CI replays.

## Next

- [The plugin standard](../reference/plugin-standard.md) is the bar every plugin repository meets.
- [How an app uses the contract](consumers.md) is the other side of the same declaration.
- [CI](../development/ci.md) shows the workflow that runs the kit on every pull request.
