# Release-ready: what a plugin repo must be before its v0.0.0 tag

Every plugin's release is **v0.0.0**: `package.json` says `0.0.0`, and the CHANGELOG has exactly one section,
`## 0.0.0 (2026-11-25)`. Never pick another version. An existing v0.0.0 tag, whether an old pre-transfer one or a 4b
release found broken before anyone used it, is replaced by the lead's release bot, never by a lane. Everything here is
checked on the whole repository at `master`, not only a diff.

**Never create, fork or rename a repository, and never re-host or rename a third party's files**, even to clear a
release-bot finding. Pinned upstream sources and vendor downloads keep their upstream address; their sha256 pins are
the integrity check. Copied upstream licence and notice texts stay byte-for-byte as upstream wrote them. If a bot
finding looks wrong (third-party text, a vendor's asset name), say so in your report and stop: the lead fixes the bot.
`we-the-rebel-alliance/plugin-template` (master) is the reference for layout, files and wording.

## Where it goes
- Your 4b PR not merged yet: put all of this in it now.
- Your 4b PR already merged: one PR `lane/p4b-<name>-release`, titled `chore(release): prepare v0.0.0`.
Either way the PR body says `Closes #<tracking issue>` (from `.lane/tracking-issues.txt`).

## The checklist
0. **It installs in OpenCode (release-blocking; ashby and affinity v0.0.0 shipped without it and don't install):**
   - no `package.json` script named `build`, `prepack`, `prepare`, `preinstall`, `install` or `postinstall`. npm
     "prepares" a git dependency that has any of them by running `npm install` inside it, and inside OpenCode 2.4.1
     that fails ("git dep preparation failed"). Rename `build` to `bundle` and update every caller (check, CI, docs);
   - `dist/` is committed (remove it from `.gitignore`), built by `npm run bundle`, and CI fails when it isn't current:
     `npm run bundle && git diff --exit-code dist/`;
   - proof, after pushing your branch, in an isolated home so your own config isn't touched:
     `H=$(mktemp -d); HOME=$H XDG_CONFIG_HOME=$H/c XDG_CACHE_HOME=$H/k XDG_DATA_HOME=$H/d XDG_STATE_HOME=$H/s opencode plugin add github:we-the-rebel-alliance/<name>-plugin#<pushed sha>`
     must succeed, and `$H/k/opencode/npm/*/*/node_modules/@we-the-rebel-alliance/<name>-plugin/dist/index.js` must exist.
0b. **Its skills load in OpenCode (release-blocking; all six plugins released so far shipped skills that never load):**
   - the contract's `register` does not register skills, and the template didn't either. Register them yourself at
     setup: restore your plugin's own `src/skills.ts` from its last pre-4b tag (`git show v0.0.<n>:src/skills.ts`),
     which reads `skills/*/SKILL.md` and calls `ctx.skill.transform((editor) => editor.add({ id, name, description,
     path, content }))` with `Skill` from `@opencode/plugin`, and call it from setup. Validate the frontmatter: the
     name equals the directory, a description exists, and the content isn't empty;
   - a host test on the real 2.4.1 host proves that every `skills/*/SKILL.md` id is registered after load;
   - the release bot proves it again on a real headless OpenCode server after installing the commit.
0c. **Everything the old version gave still works on a real host (release-blocking; linear v0.0.0 lost its MCP server):**
   - an `mcp`-mechanism plugin registers one MCP server per account (`<name>` for default, `<name>-<alias>` otherwise). A
     real-host test with an EMPTY project and an isolated config asserts each server is registered with the host, and
     fails when the registration is removed;
   - the skills test asserts every registered skill's id AND description (not '>' or '|');
   - the PR body's parity table (capability | old v0.0.<n> | new) is checked against the old tag, and every number is
     shown, e.g. tools 78 -> 82.
0d. **The release publishes (release-blocking; colab's failed):** `.github/workflows/release.yml` is the template's. It names exactly the package `*.tgz`, `conformance.json` and `SHA256SUMS`, never a bare `release/*` glob (a directory there fails the upload). Any extra file, such as gws's native binaries, is named explicitly, with a reason in CONTRIBUTING.
1. **CI:** the workflow job, and so the check, is named exactly `ci`, as in the template. The merge bot merges only on a
   green `ci`.
2. **package.json:**
   - `version` is `0.0.0`;
   - `description` is one plain sentence that says what the plugin gives an agent, with no "Unofficial" and no app
     name beyond the service the plugin is for (it becomes the repository description);
   - `repository`, `homepage` and `bugs` point at `we-the-rebel-alliance/<name>-plugin`;
   - `license`, `keywords`, `engines` and `files` are as in the template;
   - no runtime dependencies;
   - the devDependency is `github:we-the-rebel-alliance/plugin-contract#v0.0.0`, and the lockfile resolves it to
     `f7f0e011f6c036766e721ead9d4d902587e04c44`.
3. **CHANGELOG.md:** exactly one section, `## 0.0.0 (2026-11-25)`, describing the plugin as it is now (greenfield:
   delete every older section and every reference to an older version).
4. **README.md:**
   - what the plugin does, in a sentence or two;
   - the install line `github:we-the-rebel-alliance/<name>-plugin#v0.0.0`, and EVERY install example in the README
     and docs (`opencode plugin add …`, each `"package": …` in a plugins entry) uses exactly that spec, never an npm
     name (the plugins aren't on npm);
   - sign-in and accounts, options, access levels;
   - the generated methods, sources, actions and events (`plugin-kit docs`, current);
   - troubleshooting;
   - a link to plugin-contract.
5. **The template's file set:**
   - `.github/CODEOWNERS`, `ISSUE_TEMPLATE/{bug,feature}.yml`, `PULL_REQUEST_TEMPLATE.md`;
   - `workflows/ci.yml` and `workflows/release.yml`;
   - `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`, `LICENSE`;
   - `docs/` pages that apply to the plugin;
   - `skills/<name>/SKILL.md` matching the tool names and the manifest.

   Each of these is written for this plugin, not left as template text. `.github/CODEOWNERS` names teams, not people:
   `*` → `@we-the-rebel-alliance/plugin-maintainers`; `/package.json`, `/AGENTS.md`, `/docs/` →
   `@we-the-rebel-alliance/contract-maintainers`.
6. **No old world:**
   - none of `opencode-<name>`, `joe-broadhead`, `jelly`, OpenCode versions before 2.4.1, or references to the
     copied kit (the contract's own `allowUntestedHost` option stays: it's part of the standard);
   - no TODO or FIXME;
   - no skipped tests;
   - no `main` branch links.
7. **Scan allowances:** each `.plugin-kit/forbidden-allow` line has a true, specific reason (see the lead's note).
8. **Checks:** `npm ci && npm run check` passes from a clean clone. So do `plugin-kit check` (T0 and T1 on the real
   2.4.1 host) and `plugin-kit release 0.0.0 --dry-run`, which you can run on a clean clone of the PR head only by
   reading its findings: the branch and HEAD guards fail off master, which is expected.

## After merge
The lead's release bot runs the same checks on master and cuts `v0.0.0`. You don't tag, push tags or publish. If the
bot finds a gap, the lead sends it back to you.
