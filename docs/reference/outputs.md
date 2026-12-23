# Outputs

`outputs` is the snapshot shape registry (contract §7). A snapshot source names one shape in its manifest, and its read
answers `data` valid against it:

```json
{ "kind": "snapshot", "output": "agenda", "tool": "calendar_today" }
```

An app that can render a shape can render every source that outputs it: an `agenda` is an agenda, whichever plugin read
it. Apps render shapes; plugins never render.

## The shapes

`agenda`, `inbox`, `metric`, `list`, `progress`, `note`, `links`, `countdown`, `image`, `thread`, `table`, `record`.

Each is a closed schema: a producer must send a known value, and an unknown key is refused. `image` takes an https
`url` or a `dataUri`, and its `dataUri` is capped so the whole answer fits in the 1 MB a source's `maxBytes` allows.
`IMAGE_DATA_URI_MAX` is that cap.

### The `table` shape

`table` carries both a display table and a read-only analytical snapshot. A column is one of two strict forms:
`{ key, label }` for a display table, or `{ name, type, label? }` for an analytical table. `type` is one of
`TABLE_COLUMN_TYPES`: `string`, `number`, `integer`, `boolean`, `date`, `date-time` or `json`. Each row is an object
whose values are one-line strings, finite numbers, booleans or `null`.

Analytical tables may also carry `asOf` (an ISO date-time with an offset), `truncated`, `provenance`
(`{ manifestSha256?, sqlHash?, recipeId? }`), `dryRun`, `bytesEstimated`, `rowCount` and `notice`. A hash is 64
lowercase hex digits, optionally prefixed with `sha256:`. `dryRun: true` carries no rows, and the table's own JSON is
capped at `TABLE_LIMITS.maxBytes` (1 MB). `TABLE_LIMITS` sets the column cap at 32, the row cap at 500 and a cell at
4,096 characters. A source's `maxBytes` still caps the whole snapshot and stays 64 KB unless the source declares more,
so the defaults remain safe.

## Exports

| Export | Does |
|---|---|
| `OUTPUTS` | every shape, by name, as a `Validator` |
| `OUTPUT_NAMES` | the names, in registry order |
| `OutputName`, `Output` | the name type, and the `data` type of one shape (`Output<N>`) |
| `isOutputName` | true for a registered name |
| `outputValidator` | the validator, or undefined |
| `checkOutput` | `data` checked against the shape; a name the registry does not hold is a problem, not a throw |
| `inlineOutputSchema` | an `x-` source's inline JSON Schema as a validator, or why it does not compile |
| `isExtensionOutput` | true for `x-<name>/<name>` (the shared `EXTENSION_NAME` rule) |
| `IMAGE_DATA_URI_MAX` | the cap that keeps an image inside a source's `maxBytes` |
| `TABLE_COLUMN_TYPES` | the closed column types of an analytical `table` |
| `TABLE_LIMITS` | the `table` bounds: columns, rows, cell length and JSON bytes |

An `x-` shape has no registry schema: its source carries the JSON Schema inline as `outputSchema`, and `checkOutput`
uses it. A source that states none is a problem, not a throw. The registry only grows within wire version 2: a name is
never removed or narrowed, so a source that validates today still validates under a later minor version.

`npm run build` writes each shape to `dist/schemas/output.<name>.json`.
