# CI

Every job runs on the organisation's public runner, `boxd-public`. The workflow is
[`.github/workflows/ci.yml`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/.github/workflows/ci.yml).

## The jobs

| Job | What it does |
|---|---|
| `check` | installs the tooling, runs actionlint, `npm run check`, the committed `dist/` check, the kit on every example, the Bun tests, the release dry run and the Node 22 tests |
| `docs` | installs the pinned requirements and runs `mkdocs build --strict` |
| `ci` | the required check: it runs even when a job it needs failed and fails unless both succeeded |

The org ruleset requires the check named exactly `ci`. The aggregate reads `needs.check.result` and `needs.docs.result`,
so a failed or skipped job cannot pass it.

## Publishing the site

[`.github/workflows/docs.yml`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/.github/workflows/docs.yml)
builds the site when `docs/`, `mkdocs.yml` or `README.md` changes on `master`, and publishes it to GitHub Pages. The
deploy job carries the condition:

```yaml
if: github.event_name == 'push' && github.ref == 'refs/heads/master'
```

A manual run on another branch builds and stops, and a pull request never deploys.

## Release

A tag `v<package.json version>` on a `master` commit whose `ci` passed starts the release workflow. It runs the gate,
checks the committed `dist/` and the release files, and creates the GitHub Release. [Release](release.md) has the
steps.

## The same commands locally

```sh
npm ci --ignore-scripts
npm run check
npm run test:bun
node scripts/release.mjs --dry-run
```

The docs commands are in [Testing](testing.md).
