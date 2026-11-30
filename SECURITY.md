# Security

## Reporting a vulnerability

Report a vulnerability through GitHub's private vulnerability reporting on this repository. Do not open a public issue
with a credential, a token or a person's data in it.

## What is in scope

The contract and the plugin-kit. A report is in scope when it shows a manifest, an event, a cursor, a grant or a plan
that the contract accepts or delivers when it should refuse it; a secret that reaches an event, a log, a status or a
fixture; or a kit command that reads or writes outside the plugin it was given.

The contract and the kit hold no credential. The kit's only network call of its own is the `git fetch origin master` that
`release` makes before it tags. The kit runs a plugin's code on this machine during a conformance check, so run it only
on a plugin you trust, as you would run that plugin's tests. A record pass redacts a credential, a person's data and a
sensitive query value before it writes a fixture, and the forbidden scan reports a credential in a plugin's text.

See [the contract](docs/reference/contract.md) and [the kit](docs/reference/kit.md) for the trust rules, the secret
screen, the redaction and the host harness.
