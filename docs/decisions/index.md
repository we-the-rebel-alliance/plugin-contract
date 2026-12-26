# Decisions

The decisions that shape `plugin-contract` v0. Each is settled; none is open. The roadmap records the same decisions
in full.

## Contract decisions

- **D1: the repository and package are renamed.** `source-contract` becomes `plugin-contract`, and the package
  `@we-the-rebel-alliance/plugin-contract`.
- **D2: plugin repositories move with their history.** Each is transferred with its history, issues and redirects,
  renamed `<name>-plugin`, and its old releases and tags are then deleted.
- **D3: every default branch is `master`.** The 27 plugins already are; this repository moves from `main`.
- **D4: every package restarts at `v0.0.0`.** The first release in the new organisation is cut when the package meets
  the standard.
- **D5: boxd and voice stay; inference stays separate from openrouter; history is retired (LD-1).**
- **D6: `plugin-kit` ships inside `plugin-contract`.** It is a binary and a dev export, never bundled; `plugin-template`
  is its own repository.
- **D7: a fixed list does not migrate now.** It is mem, mem-deploy, messaging, evals, the app's model provider, hindsight,
  web-runtime, vps, release-rehearsal and every archived repository; history (LD-1) and jobs (LD-2) are retired.
- **D8: OpenCode 2.6.4 primary target with 2.5.1 1-release floor.** Dev dependencies pin `2.6.4` (alongside `psychoscript` `0.20.0` / Rust `0.9.0`), the host range is `>=2.6.4 <2.7.0`, and `tested` includes `"2.6.4"` while `2.5.1` stays in the kit's `hosts` matrix for one release while host master cuts over to `v0.1.0`.
- **D8 beta update (24 Dec 2026: exact 2.6.7).** Supersedes the beta host baseline (`2.6.6` → `2.6.7`) while keeping the historical v1 D8 obligations above intact for unmigrated lines. The v2 beta pins dev dependencies to exact `2.6.7` (alongside `psychoscript` `0.20.0` / Rust `0.9.0`), supports exactly `2.6.7`, and keeps `tested` empty (`[]`) pending independent stock binary proof; unmodified `2.6.7` shares the same C3/RPC/storage-CAS limitations as `2.6.6`.
- **D9: `catalog-plugin` comes in phase 6.** Every current consumer runs beside OpenCode and reads installed packages
  through the `catalog` module; the plugin is needed for the first remote app, and grants are keyed on `consumer`.
- **D10: the contract keeps generic `hints`.** Routines are one consumer's extraction engine, so they leave the
  contract and move into that consumer; `hints` stay for any model-based consumer.
- **D11: PR #49 was merged with no release.** The work stays in history, and phase 1.3 builds on it: `service` moves into
  the `capabilities` manifest with the same label rule, and its tests and pinned hashes carry over.

## Decisions of 24 November (lead)

- **LD-1: history is retired** (owner's decision). It is not migrated and there is no `history-plugin`;
  `joe-broadhead/opencode-history` is archived with its issues and pull requests closed, and `utilities-plugin` gains
  two session stopgaps in phase 4.
- **LD-2: jobs is retired** (owner's decision). `joe-broadhead/opencode-jobs` is archived; OpenCode automations replace
  it, and nothing migrates.
- **LD-3: the owner's plugin rules and owner table are in the plugin standard, §0.** T0 and T1 are hard gates on every
  pull request; the routing pack is not a gate until the evals HALT is lifted; no tool is pinned by default and no
  plugin adds per-request hooks.
- **LD-4: the local `chore/opencode-2.4.1` branches are not pushed.** Phase 4 rewrites each plugin from `master`, and
  the six OpenCode 2.4 behaviour changes become requirements for the kit's host harness (standard §8).
- **LD-5: "write and export tools never become RPC methods" is superseded.** A non-read method over RPC runs only with a
  permission ask or a valid action grant, and conformance refuses it otherwise (contract §8).
- **LD-6: gws keeps its per-class commit tools** and trims their descriptions; the audit's single merged commit tool is
  rejected because each method has one class and access is decided per class.
- **LD-7: nothing is filed upstream.** A hosted MCP server's text is countered in the connector's own namespace line.
- **LD-8: per-plugin phase 4 items stand.** boxd's skill becomes `boxd-sessions`; slack and tavily say "OpenCode
  automation", never "cron job"; charts unpins its five tools; boxd, colab and databricks drop their cost-line hooks.
- **LD-9: Frankfurt only.** Lanes and CI use `fra`, never `auto` or `nyc`.

## Decision of 27 November

- **D12: a tools-only plugin over a vendor's MCP server declares no `sources` and no `actions`.** The vendor's server
  owns the tools, `register` has no handler for an `mcp:` method, and the tool takes no `account`, so there is no read
  for a source to name and no preview and commit for an action to name. Such a plugin classifies its tools under
  `methods` (`mcp:*` and `mcp:<tool>`) and shows a sending or billed tool by its class and `effect: "ask"` (contract §6,
  plugin-contract#74 item 3). Confirmed by the master on plugin-contract#74
  (https://github.com/we-the-rebel-alliance/plugin-contract/issues/74#issuecomment-7228215308).

## Old open questions

The questions the earlier `docs/events.md` left open (Q1–Q20), and where v0 settles each. Two are not settled.

- **Q1, required or optional page parts:** settled by contract §7, which lists the page and its parts; a part a source
  does not have is left out.
- **Q2, the hash:** settled by contract §7: every event carries `hash`, and a source re-lists an item when it changes.
- **Q3, codes for malformed input and an unknown source:** settled by contract §12: `INPUT_INVALID` and `SOURCE_UNKNOWN`
  are in the one table.
- **Q4, the gap:** settled by contract §7: `gap` carries `expired` or `window-truncated` and a `since`; there is no
  `until`.
- **Q5, instruction-shaped text:** there is no default detector; a source passes its own predicate to `screenEvents`.
  Does the package own a heuristic, and who writes it? A wrong positive drops a real event for good.
  **open: lead decides in phase 1**
- **Q6, cost on the page:** settled by contract §7: `cost` is `{ units: [{ per, count }], usd? }`, and the units are
  the source's declared price units (§4).
- **Q7, the scope echo and `setup`:** settled by contract §7: the confirmed scope belongs to the source and the grant,
  and no page carries a `setup` sentence.
- **Q8, the owner:** settled by contract §5 and §11: an owner is `{ id, label, verified?, orgs? }`, and a probe never
  answers `owner: null`.
- **Q9, actors:** settled by contract §7: an actor is `{ role, id, name?, kind?, identities?, self? }`.
- **Q10, the default page cap:** settled by contract §7: `maxBytes` defaults to 64 KB and is capped at 1 MB.
- **Q11, identity:** settled by contract §11: `probe` is the one method that reads the signed-in account.
- **Q12, scope canonical form:** settled by contract §5 and §7: a cursor is bound to the plugin, capability, account
  and scope, so a scope has one canonical form.
- **Q13, extension kinds:** each segment is at most 32 characters (`EXTENSION_NAME`). The `<plugin>` word is not
  checked against the plugin's id. Should conformance check it against the manifest? **open: lead decides in phase 1**
- **Q14, who owns `secrets.ts`:** settled by contract §13 and §15: screening belongs to `events`.
- **Q15, one kind or several:** settled by contract §4 and §7: `reads` names one kind, and a second kind is a second
  source.
- **Q16, which string `CursorBinding.plugin` is:** settled by contract §3 and §5: the plugin's `<name>`, not its
  package name or RPC id.
- **Q17, `acceptV1` with a scope:** settled by contract §18: the compatibility path is removed, so there is no
  version-1 cursor to accept.
- **Q18, forgery:** settled by contract §13: the grant fences each call, and the cursor's binding hash is a mix-up
  guard, not a signature.
- **Q19, retractions:** settled by contract §7: `removals[]` on the page.
- **Q20, actor, event and fact metadata:** settled by contract §7 (actors, `reply_to`/`audience`/`domains`,
  `sections`/`parts`, `facts`) and §18 (hints stay, routines leave).
- **R1, `maxBytes` and images:** settled by contract §7 and §15: `maxBytes` counts the answer's bytes, and the
  `outputs` image cap keeps a data URI inside it.
