# Installation

`plugin-contract` is a TypeScript package with no runtime dependencies. Node 22 or later runs it. The conformance host
needs Node 24 or Bun, and OpenCode 2.6.7 is its target host.

The package is published as GitHub release tags, not to npm. Pin the exact tag you test. The beta commands below apply after publication. Keep v1 consumers on their separate installed release line.

## In a plugin

A plugin adds the package as a `devDependency` and bundles the modules it imports into its own `dist/`. A new plugin
starts from [`plugin-template`](https://github.com/we-the-rebel-alliance/plugin-template).

```sh
npm install --save-dev github:we-the-rebel-alliance/plugin-contract#v0.0.0-beta.3
```

Then import the entry points the plugin uses. Each module is its own entry point, so the plugin bundles only what it
imports:

```ts
import { assertHost, register } from "@we-the-rebel-alliance/plugin-contract/register"
import { read } from "@we-the-rebel-alliance/plugin-contract/read"
```

The kit ships in the same package as the `plugin-kit` binary:

```sh
npx plugin-kit check
```

## In an app

An app installs the package the same way, without `--save-dev`, and imports the consumer modules:

```sh
npm install github:we-the-rebel-alliance/plugin-contract#v0.0.0-beta.3
```

`dist/` imports only Node built-ins, so the install runs no build and needs no compiler.

## Check the install

```sh
node --input-type=module -e 'import { CONTRACT_VERSION } from "@we-the-rebel-alliance/plugin-contract"; console.log(CONTRACT_VERSION)'
```

It prints `2`, the manifest wire version.

## Next

[Quick start](quickstart.md) runs the kit on an example and shows what it checks. [Build a plugin](../guides/build-a-plugin.md)
takes a plugin from its manifest to its first passing check.
