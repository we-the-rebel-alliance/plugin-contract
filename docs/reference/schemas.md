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
chained audit record (`telemetry.audit-record.json`), the 18-field cost line (`telemetry.cost-line.json`) and the brick
catalogue (`telemetry.catalogue.json`). A module
that adds a validator adds it to `SCHEMAS` in `src/schemas.ts`, and the build writes its JSON Schema. The manifest,
outputs, facts, hint, audit and telemetry schemas are generated from zod; the three events schemas are the canonical
documents `events` exports, republished byte for byte.

A consumer that validates a value itself reads the same JSON Schema from this bundle; one that renders an output reads
it from the registry in `outputs`. The events ids and their fields are in [events](events.md#canonical-schemas), and
their `additionalProperties: true` is the forward-compatibility rule in contract §17. See [manifest](manifest.md),
[outputs](outputs.md), [hints](hints.md), [audit](audit.md) and [telemetry](telemetry.md).

## Exports

| Export | Does |
|---|---|
| `SCHEMAS` | every published validator, in bundle order: the manifest, the events, the outputs, the facts, the hint, the audit report and the telemetry schemas (`telemetry.event`, `telemetry.audit-record`, `telemetry.cost-line`, `telemetry.catalogue`) |
