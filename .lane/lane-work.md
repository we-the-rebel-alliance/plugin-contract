---
name: Lane work
description: Rules for a delegated lane taking one issue to a reviewed pull request: verify requirements, docs and external contracts, test real behaviour on the real host, self-review the diff, and report only what you ran.
---

# Lane work

You own one issue, one branch, one pull request.

## Before you write code

- Read the issue body and every comment; list every binding requirement and where you will satisfy it. [F7]
- Collect every gate: the repository's check commands and the CI check names the org ruleset requires. [F9]
- For a library callback or interface, read its contract and a complete example first, and cite the section. [F1]
- Before relying on a platform's security model, read its source or docs and prove it with a test. For permission code, enumerate every path and prove each level (all, ask-changes, read-only) on the real host, including saved approvals and rule order. [F10] [F21]
- For every external CLI, check argv and combination rules against its real `--help` or docs with recorded fixtures; run each command once for real and check exit codes and effects. [F11] [F13] [F14]
- When docs and code disagree, find which matches the real wire format before changing either. [F12]
- Verify every doc claim against the code. Install docs name only a tag in `git ls-remote --tags` that contains the built entry. [F5] [F15] [F23]
- Greenfield means delete compatibility code and its tests. [F18]

## Design

- Choose the narrowest access that works: private over public, allowlists over wildcards, deny over allow. Call out any widening in the PR and beside the setting. [F2]
- A long-running process must survive one child's failure, report partial results, and treat missing data as unknown, never zero. [F4]
- Safety checks fail closed; mask secrets in printed user data, with tests using real secret shapes. [F24]
- Name no other app in code, docs, or model-facing text; use neutral roles ("a collector", "an app"). [F16]

## Tests

- Drive the real entry point. Fake the external service faithfully: it sends the request ids, events and errors its contract defines; never test only fakes of your own code. Test host integration on the real host (`@opencode/sdk` 2.4.1), never a hand-written fake. [F3] [F1] [F20]
- Assert observable behaviour, not calls your assumptions invented. [F3]
- A test must not lock in a widening of access. [F2]
- Never skip a test to get green: fix it or delete it with a reason; run every test. [F17]

## Checks before done

- Self-review your diff with the `pr-review` checklist and fix what it finds; that checklist covers the rest. [F15] [F19] [F24]
- Run the full check from a clean state: every gate above. Report exact counts; if a check cannot run, say why. Never substitute a claim for a run. [F9] [F6]
- Check the diff against every rule in the standard (`plugin-contract`'s `docs/plugin-standard.md` when that applies) before claiming compliance; quote the rule. [F19]

## Commit and PR

- Configure a real git identity: a name and email that identify the lane's operator. Check `git log -1 --format='%an <%ae>'`; never `lane@localhost` or an empty identity. [F8]
- Write the PR body with exactly these sections: [F6] [F7]
  - **What changed** — observable, not a file list. [F6]
  - **Why** — problem and requirement. [F7]
  - **Spec section** — issue comment or contract section, with link. [F7] [F1]
  - **Checks** — commands and exact counts. [F6]
  - **Closes #n** — issue closed. [F7]
  - **Open questions** — unresolved items or "None". [F6]
- Before pushing, compare every sentence in the PR body with something you ran or read; delete or qualify anything you did not verify. [F6]
