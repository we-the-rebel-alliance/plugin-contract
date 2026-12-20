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

## Principal, project and service-declaration wave plan

The wave (#206, #207, #215-#219) stays in the `Unreleased` changelog section until the programme's release stage. Its
companion order is:

1. Identity mints the additive claim version (`cv: 2`) with `agt`, asker `on_behalf_of`, `project`, `project_role`,
   `grant_id`/`grant_rev` and `grants`, and accepts project-scoped host requests.
2. Hosts accept the strict resource-token body `{ audience, account, sessionID?, project? }`, confirm
   `project`/`project_role` responses, supply the extended host principal, and optionally register the neutral service
   bridge `Symbol.for("opencode.plugin.services")` with host capabilities.
3. `plugin-contract` ships this wave as the next compatible minor at the programme release stage, with the recorded conformance fixtures
   (`principals`, `resourceToken`, `service`) and rebuilt `dist/` and schema bundle.
4. Service plugins and hosts feature-detect the new fields, run `plugin-kit conformance` with the new fixture sections,
   and pin the new tag together; the OpenCode baseline stays `>=2.5.1 <2.7.0` with `2.6.4` tested (ADR 0008, `#208`).
5. `normal-deploy` refreshes the BOM pins after the companion releases, and the programme's integration suite runs the
   Metal, Identity, plugin-contract and service-plugin round trip before any beta tag.

Rollback is a pin back to `v0.9.0`: all new manifest and credential fields are additive, and a host without project
support refuses project requests without issuing a wider token.
