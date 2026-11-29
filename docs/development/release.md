# Release

Releases are tagged GitHub releases, not npm releases. A consumer pins the tag and installs with no build:

```sh
npm install github:we-the-rebel-alliance/plugin-contract#v<version>
```

## Prepare a release

A release is prepared in one pull request, `chore(release): prepare vX.Y.Z`, with:

- the version in `package.json` and `package-lock.json`, set with `npm version X.Y.Z --no-git-tag-version`;
- the `CHANGELOG.md` section for the release;
- `dist/` rebuilt with `npm run build`.

The pull request merges only when `npm run check` and the `ci` check pass.

## Tag it

Only the owner pushes the tag, on the merged commit once `master`'s `ci` has passed:

```sh
git tag vX.Y.Z
git push origin vX.Y.Z
```

The release workflow checks that the tag matches `package.json`, runs the gate, confirms that `dist/` is what a fresh
build makes, and creates the GitHub Release. The release carries the packed package, the conformance kit as one file, the
JSON Schema bundle and `SHA256SUMS`.

## What a release contains

The release files come from `node scripts/release.mjs <tag>`. The dry run shows them without writing a tag:

```sh
node scripts/release.mjs --dry-run
```

The `CHANGELOG.md` section lists the features and fixes the release ships. [CI](ci.md) describes the gate the tagged
commit must pass.
