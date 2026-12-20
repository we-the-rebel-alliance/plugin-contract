# Quick start

The shortest way to see the contract work is to run the kit on one of the repository's examples.

```sh
git clone https://github.com/we-the-rebel-alliance/plugin-contract.git
cd plugin-contract
npm ci --ignore-scripts
node bin/plugin-kit.js check --dir examples/tools
```

The kit reads the example's manifest, validates it against the contract, runs T0 and T1 on the tested host, and checks
the generated documentation and the forbidden patterns. It exits `0` when the example passes.

## In your own plugin

After [installing](../getting-started/installation.md) the package, run the same checks from the plugin's root:

```sh
npx plugin-kit check
```

Use `npx plugin-kit docs --check` to confirm that the generated doc sections match the manifest, and
`npx plugin-kit conformance` for the whole report. The [kit reference](../reference/kit.md) lists every command.

## The repository's own gate

```sh
npm run check
```

This runs the typecheck, the build, the committed `dist/` check, the Node tests and the conformance self-test on every
example. [Testing](../development/testing.md) explains each step, and [Build a plugin](../guides/build-a-plugin.md)
takes a plugin from its manifest to its first passing check.
