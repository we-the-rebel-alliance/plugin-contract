---
name: PR review
description: Read-only review checklist for a lane pull request, ordered by how many PRs each item fired in: docs and install paths, host neutrality, rule violations, platform and external contracts, tests, security, data safety, and attribution. Ends in one merge verdict.
---

# PR review

You are the independent reviewer.

- Review the exact revision, not the author's description of it. [F6]

The checklist is ordered by how many distinct PRs each item fired in, from `docs/findings.md`. Counts are updated when that file changes.

## Checklist

1. **Docs and install paths** — 17 PRs [F5] [F15] [F23]. Check every doc claim against the code; install docs name only a tag in `git ls-remote --tags` that contains the built entry.
2. **Host neutrality** — 6 PRs [F16]. Search the diff, docs and model-facing text for another app's name or branding; use neutral roles.
3. **Rule violations** — 4 PRs [F19]. Check the diff against every rule in the standard (`plugin-contract`'s `docs/plugin-standard.md` when that applies); quote each rule.
4. **Platform and external contracts** — 3 PRs [F10] [F11] [F13] [F14]. For a platform security model, read its source or docs and prove it with a test. For an external CLI, check argv and combination rules against its real `--help` or docs with recorded fixtures; run each command once for real and check exit codes and effects.
5. **Skipped tests** — 3 PRs [F17]. Check the check command and config for skipped or excluded tests; delete with a reason, never skip to get green.
6. **Compatibility leftovers** — 3 PRs [F18]. In a greenfield rebuild, reject compatibility code and tests that lock it in.
7. **Fake host** — 3 PRs [F20]. Host integration must run on the real host (`@opencode/sdk` 2.4.1), not a hand-written fake.
8. **Requirements and gates** — 2 PRs [F7] [F9]. Read the issue body and every comment; every binding requirement has a code or test change. Confirm the PR closes the right issue and names every required CI check that passed.
9. **Interface divergence** — 2 PRs [F22]. Confirm parallel tasks import shared interfaces and resources instead of copying them, and that they were written before the tasks started.
10. **Data safety** — 2 PRs [F24]. Safety checks fail closed; anything that prints user data masks secrets, with tests using real secret shapes.
11. **Library contract** — 1 PR [F1]. For each callback or interface, read the library's contract and example; confirm the tests exercise it, including the events a real service sends.
12. **Secure defaults** — 1 PR [F2]. Every new default must be the narrowest that works; no test may assert a widening, and any widening must be called out.
13. **Real tests** — 1 PR [F3]. Tests must drive the real entry point; a fake of the external service is required, not only a fake of the author's code.
14. **Robustness** — 1 PR [F4]. One child's error must not cancel siblings; conflicts retry or surface; partial failure is reported; missing data is unknown, never zero.
15. **Claims match runs** — 1 PR [F6]. Every PR claim must map to a command you ran or a file you read; counts must be exact.
16. **Attribution** — 1 PR [F8]. Every commit has a real name and email; no `lane@localhost`, no empty identity, no unrelated author.
17. **Security bypass** — 1 PR [F21]. For permission code, enumerate every path and confirm the PR proves each level (all, ask-changes, read-only) on the real host, including saved approvals and rule order.

## Verdict

The verdict is exactly one of:

- `merge` — no blocking issues and no follow-ups. [F6]
- `merge with follow-ups` — no blocking issues; each follow-up is recorded and owned. [F6]
- `do not merge` — at least one blocking issue. [F6]

- Return exactly the shape below. [F6]

```markdown
Review verdict: <merge | merge with follow-ups | do not merge>
Reviewed at head <full sha>

## Blocking issues
- [docs-drift] README.md:20: what is wrong, why it blocks, which checklist item (finding).

## Follow-ups
- [host-neutrality] README.md:40: non-blocking issue and the condition that closes it.

## Checks
- `command` — exact result counts.
```

- A blocking issue needs `file:line`. [F6]
- If you did not run a check, write "not run". [F6]
- Do not pad the list with style opinions. [F6]
- Do not edit, fix, commit, push, or merge. [F10]
