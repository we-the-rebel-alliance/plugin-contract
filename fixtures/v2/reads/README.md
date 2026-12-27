# Read policy vectors

Synthetic positive and negative vectors for the frozen v2 read policy, shared by TypeScript and Rust consumers.

- `scope-vectors.json` covers selection equality, restricted sets, independent static subsets, dynamic and opaque filters,
  scalar type preservation and string limits, declared cardinality on sets and opaque arrays (with scalar cardinality
  rejected), explicit empty selections, empty scalar and opaque restrictions including nested empties and explicit
  null values in requests, grants, inherited selections and descriptor defaults, lost keys, unknown keys, canonical
  selection bytes and digests, `$me` trusted-owner equality, exact canonical schema validation of supplied and
  defaulted scope-bound sets after normalisation, source classification and privacy. The parameter cases require
  `authorisedParams` to bind each supplied or defaulted authority-bound name and value exactly.
- `authority-vectors.json` covers host authority evidence, destination and audit authority (including a mixed-content source
  that can return private and other items, classified `private: true`, allowed for personal destinations and refused for
  shared ones), expiry, revocation,
  identity bytes, exact `authorisedParams` proof shape and changes, expected checkpoint bindings, and cursor binding
  hashes across tenant, account, credential, identity, selection and feed changes. Patches mutate a fresh copy of the
  base object: walk `path`, delete the last member when `delete` is true, or replace it with `value` including literal
  null.
- `metering-vectors.json` covers source cost declarations (`free` forbids units, `billed` requires exact nonempty
  priced units, `metered` without units means unknown unit price, never free or zero), paid read host authority
  (`cost.bound` and `cost.ceiling` in exact USD micros, exact decimal USD or declared unit counts) and host-authenticated
  measured usage and bounds. `cost.ceiling` is the current host ceiling; a paid read needs a positive bound no greater
  than it, and missing, unconvertible or over-ceiling authority refuses before provider transport. Measured usage must
  be host-authenticated exact `{ invocationId, usd_micros }` evidence for the plan's invocation; self-reported
  `{ usd_micros?, usd?, units? }` handler or provider JSON is refused as proof, and over-bound, malformed, missing or
  wrongly attributed host usage refuses. The host must verify exact totals across concurrent or batched calls.
  `schemaCases.prices` and `schemaCases.usageCosts` are the shared
  positive, negative and boundary values for every price and measured usage schema: positive safe exact USD micros,
  at most `9007199254.74099` (the largest JavaScript number that converts exactly to safe whole micros), rejected
  near-one values such as `1.0000000000000002`, high-magnitude non-multiples such as `1000000000.0000001`, binary64
  rounding boundaries `9007199254.7409904` (rounds to the safe maximum) and `9007199254.7409907` (rounds to overflow),
  `-0`, `1e-6`, `1e9`, overflow `9007199254.740992`, unsafe `usd_micros` above `9007199254740991`, units counts,
  non-empty units, extras and both monetary forms together. USD `multipleOf: 0.000001` is evaluated on the canonical
  IEEE-754 binary64 shortest roundtrip decimal string (`String(value)`), not a tolerant remainder or raw JSON token;
  at and above `2^33` binary64 ULP exceeds `1e-6`, so standard Python `jsonschema`, zod `floatSafeRemainder`,
  exact-binary and exact-decimal token parsers disagree. Metal and every cross-language consumer must implement the
  canonical rule and use `usd_micros` where unambiguous. The same cases drive manifest, audit, compilation, source
  validation, authority and usage checks, the actual published `capabilities.json`, `audit.json` and
  `events.page.json` schemas, and the runtime result checks in TypeScript. Patches use the same `path`, `delete` and
  `value` rules as the other vector files.

Every authority checkpoint query carries the exact canonical `selection`, resolved `params`, resolved `feed` and
fixed `sourceInput` so the authenticated host can authorise the real request. A supplied or defaulted authority-bound
param needs both its capability name in `authorities` and an exact value under its own param name in
`authorisedParams`; a capability list alone does not authorise a different selector.

The frozen scope descriptor fields are `keys[].key`, `keys[].kind` (`set`, `scalar` or `opaque`), optional
`independent`, `dynamic`, `cardinality`, `default` and `describe`. A restricted selection is
`{ "kind": "restricted", "values": { ... } }`; whole-source consent is `{ "kind": "whole" }`.
Cardinality bounds are positive integers and grant revisions are non-negative integers. Both have an inclusive
maximum of `9007199254740991`, so each value can round-trip exactly through JavaScript.

Paid read bounds, ceilings and measured usage live only in authenticated host authority evidence; request JSON
carries no cost approval or usage proof. Each paid plan has an exact `invocationId` sent on paid dispatch queries, the
paid host call and the paid broker request, so concurrent identical operations have separate trusted transport
dispatches; host usage must belong to that exact invocation at paid cache, delivery, cursor and direct-ingest
checkpoints and is never an echo of request JSON. A self-reported answer or page `cost` is parsed only for a
consistency cross-check against the host-verified total, never accepted as proof. Settlement and consistency checks run
even on invalid answers, exceptions and cache-to-delivery paths, and uncertain paid failures carry no retry guidance or
`retryAfterSec`. Cache keys and direct-ingest provenance include the authenticated cost authority; direct ingest binds
the unique provenance token into its operation digest. Missing, mismatched, unconvertible or over-bound host usage
refuses before delivery or cursor advance. Free reads keep their ordinary behaviour and need no cost authority or
measured usage; paid detail and probe routes are refused.

The v2 manifest declares required source classification, category, operations and cost, strict `scope.keys`
descriptors and param bindings. `compileReadPolicySource` consumes those declarations directly: a bare scope key is
the truthful shorthand for an exact, non-independent, non-dynamic set with no invented cardinality or default; an
object descriptor publishes its own kind, exactness, cardinality, default and meaning. A param declares `binding` as
`scope`, `trusted` or `authority`, or implies `trusted` only through `relative: true`/`me: true`; a param that is
neither annotated nor bound fails closed. The manifest and consent hash include all of these fields, so changing
exactness, cardinality, default, description or a binding requires fresh consent. Reviewed host metadata is only an
exact restatement of the manifest declaration and cannot add or widen semantics. These vectors are synthetic and
claim no live host or provider test.
