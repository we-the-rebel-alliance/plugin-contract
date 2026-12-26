# Execution vectors

These synthetic JSON vectors declare the durable action-execution behaviour for consumers (contract §8, C3). They use
only built-in JSON types and contain no provider, account or credential data. A consumer replays them against its own
execution record implementation and compares every declared outcome.

`vectors.json` is one list of scenarios. Each scenario has a logical `binding`, a preview `plan`, an `input`, optional
journal limits and ordered `steps`. A binding with `effects: ["spend"]` carries the distinct host ceiling
`maxCostUsdMicros` as a non-negative safe integer of USD micros; its preview `plan.cost` is a finite exact positive or
zero USD micros upper bound as `{ "usd_micros": <integer> }` (or exact `{ "usd": <number> }`), never a class, quota or
credit count. A spending execution needs the host's trusted independent measurement capability before dispatch
(`measurementAvailable: true`), and its completion supplies a measurement bound to the exact execution, plan, binding,
approved bound and ceiling. The host measurement must be complete and its total must equal the exact sum of its calls;
each call carries `{ id, complete: true, usage }` with unique call ids. Handler-supplied `usage` or `cost` is untrusted
data, never proves actual spend and the reserved top-level handler `usage` is stripped after JSON normalization from
stored, status, replay and public results, including legacy rows, `toJSON` and own `__proto__` values, while nested
`output.usage` remains untrusted provider payload: a handler
`{ "usage": { "usd_micros": 0 } }` with no trusted measurement, an
incomplete call list, an ambiguous or duplicate call sum, a stale plan binding, an unavailable measurement, or a total
above either the preview bound or the host ceiling leaves the execution `uncertain` with no success and no automatic
retry. Direct `beginDirect` execution of a spending binding is refused before the grant is consumed. These vectors cover
missing bounds and ceilings, over-ceiling bounds, zero bounds, exact batch call sums, missing or mismatched trusted
measurements, unavailable pre-dispatch measurement, changed ceiling and direct spending refusal, plus non-JSON results,
`toJSON` and own `__proto__` usage attempts, and legacy stored usage stripped from status and replay reads.

- `record` records a new plan with the vector's `planId`, `input` and `plan`;
- `reserve` reserves the plan with the binding plus any `context` overrides;
- `claim` atomically consumes the optional `grant` jti and records execution intent;
- `beginDispatch`, `complete` and `fail` advance the claimed execution; a `complete` step may mark `nonJsonResult`,
  `toJsonUsage` or `ownProtoUsage` to exercise durable uncertainty and top-level usage stripping;
- `setLegacyResult` writes a legacy stored result containing top-level `usage` so the following `status`, `reserve`
  replay and `claim` replay must strip it;
- `recover` fences prior claimants; `restart` closes and reopens the durable journal at the same file path;
- `status` performs an authorised lookup with the binding plus any `context` overrides;
- `prune` evicts terminal tombstones past the retention window;
- `beginDirect` claims a direct execution and requires the binding's host-authenticated stable `operationId` plus a single-use grant; `consume` checks the durable grant ledger directly.

`policy.json` is a list of confirmation-policy cases. Start with `fixtures/v2/capabilities.json`, apply each case's
flat dotted `patch` map (for example `methods.ask_read` or `sources.0.cost`), and compare the method's confirmation rule
with `rule`. The same rule applies to native tools, RPC, raw MCP rows, read-class commits and metered or billed reads.

A step's `expect` fields are compared with the operation's answer (`ok`, `code`, `kind`, `state`, `restricted`,
`result`, `replay`, `records`, `ambiguous`). `grant` is a compact description of verified grant claims: the vector
runner fills `aud`, `consumer`, `capability`, `account`, `manifest`, `act`, `iat` and `digest` from the binding and
plan id, applying the listed overrides. `consume` checks the durable grant ledger directly.

These fixtures prove the contract helper. They claim no stock host or provider test. A consumer must still prove the
same vectors at its own executing door and with its own durable storage.
