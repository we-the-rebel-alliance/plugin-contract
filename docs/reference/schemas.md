# `schemas`

Every JSON Schema the package publishes, by name. `npm run build` writes each one to `dist/schemas/<name>.json`, and a
release attaches the directory as one bundle.

```js
import { SCHEMAS } from "@we-the-rebel-alliance/plugin-contract/schemas"

for (const schema of SCHEMAS) console.log(schema.name, schema.jsonSchema())
```

The bundle holds the manifest (`capabilities.json`), the events (`events.event.json`, `events.page.json` and
`events.removal.json`), every registry output (`output.<name>.json`), the core fact types (`fact.<type>.json`), the hint
frontmatter (`hint.json`), the audit report (`audit.json`), the telemetry envelope (`telemetry.event.json`), the
chained audit record (`telemetry.audit-record.json`), the 18-field cost line (`telemetry.cost-line.json`), the brick
catalogue (`telemetry.catalogue.json`), and the shared host-work pull wire (`host-work.envelope.json`,
`host-work.waiting.json` and `host-work.result.json`). A module
that adds a validator adds it to `SCHEMAS` in `src/schemas.ts`, and the build writes its JSON Schema. The manifest,
outputs, facts, hint, audit and telemetry schemas are generated from zod; the three events schemas are the canonical
documents `events` exports, republished byte for byte.

A consumer that validates a value itself reads the same JSON Schema from this bundle; one that renders an output reads
it from the registry in `outputs`. The manifest (`capabilities.json`) and audit (`audit.json`) schemas carry identical
price restrictions: positive USD, at most `9007199254.74099`, an exact `multipleOf: 0.000001` micro step and the same
`free`, `billed` and `metered` branches. The events page schema (`events.page.json`) restricts `cost` to non-empty
units, exact non-negative USD within the safe micro range, or safe non-negative `usd_micros`, never both monetary forms
and with no extra fields. Runtime validators apply the same exact decimal checks rather than a floating tolerance. The
events ids and their fields are in [events](events.md#canonical-schemas), and their `additionalProperties: true` is
the forward-compatibility rule in contract §17. See [manifest](manifest.md), [outputs](outputs.md), [hints](hints.md),
[audit](audit.md) and [telemetry](telemetry.md).

## USD number and `multipleOf: 0.000001` contract

JSON numbers in these schemas are IEEE-754 binary64 values. An exact USD amount is checked by taking the canonical
binary64 shortest roundtrip decimal string, equivalent to JavaScript `String(value)`, and requiring it to scale
exactly to a whole safe integer count of USD micros (`1 USD = 1,000,000 micros`, at most `9007199254.74099` USD for a
price and `9007199254740991` micros for `usd_micros`). The published JSON Schema `multipleOf: 0.000001` is a
cross-language hint for that rule, not a substitute for it: at `2^33` the binary64 ULP exceeds `1e-6`, so decimal JSON
tokens above that magnitude round to binary64 with different results in standard Python `jsonschema`, zod's
`floatSafeRemainder`, exact-binary arithmetic and exact-decimal token parsers. Consumers MUST implement the canonical
binary64 shortest-roundtrip-to-exact-decimal rule, and MUST use `usd_micros` for bound, ceiling and measured-usage
amounts where unambiguous integer micros are available. Price units have no `usd_micros` field and therefore require
the canonical rule.

Metal parity requires the same rule: Metal's schema and declaration readers must agree with this package and the
shared metering and validation vectors on the binary64 rounding boundaries (including `9007199254.7409904`,
`9007199254.7409907`, `1e9` and high-magnitude non-multiples), not rely on a library's default `multipleOf` tolerance
or raw decimal token exactness. These requirements do not weaken the positive, safe, exact micro rules.

## Exports

| Export | Does |
|---|---|
| `SCHEMAS` | every published validator, in bundle order: the manifest, the events, the outputs, the facts, the hint, the audit report and the telemetry schemas (`telemetry.event`, `telemetry.audit-record`, `telemetry.cost-line`, `telemetry.catalogue`) |
