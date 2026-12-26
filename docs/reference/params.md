# `params`

What a read's inputs may say that only the reader can resolve (contract §7). A plugin receives plain values and never
resolves them itself.

- **Relative times**, in the person's time zone: `"now"`, or a signed whole number of minutes, hours, days or weeks,
  `"-90m"`, `"+2h"`, `"-7d"`, `"+1w"`. Minutes and hours are exact; days and weeks move the date in the person's time
  zone and keep the time of day. The result is UTC, rounded down to the minute, so every read within one minute sends
  the same input. At most 366 days either way.
- **Windows**, in the person's time zone: `"today"`, `"yesterday"` and `"tomorrow"`, each `{ since, until }` from
  midnight to midnight; or `{ since, until }` with each a relative or absolute time.
- **`$me`**: the signed-in account, as `probe` names its owner (`owner.id`).

Which params a snapshot source takes, its manifest says: each is a JSON Schema 2020-12 for the value the plugin
receives, with `binding`, `relative`, `me`, `required` and `describe` as annotations beside it. Every param publishes
a `binding` (`scope`, `trusted` or `authority`), or implies `trusted` only through `relative: true` or `me: true`; a
param with neither fails validation. The binding is part of `manifestHash` and `consentHash`.

```json
"params": {
  "window": { "relative": true },
  "owner": { "type": "string", "me": true },
  "sql": {
    "type": "string", "maxLength": 10000, "required": true, "describe": "The SELECT to run.",
    "binding": { "kind": "scope", "key": "query" }
  },
  "project": {
    "type": "string", "required": true, "describe": "The project to read.",
    "binding": { "kind": "scope", "key": "project" }
  },
  "limit": {
    "type": "integer", "minimum": 1, "maximum": 100, "describe": "The largest page to return.",
    "binding": { "kind": "authority", "capability": "query:read" }
  }
}
```

Here the source declares scalar scope keys `query` and `project`; `sql` and `project` must equal their granted
values, while `limit` is separately authorised for its exact name and value. A relative time resolves to an ISO
date-time and a named window to `{ since, until }`, so a schema for a resolved
window describes that object. `$me` resolves to the account's owner id, a string; for a `me: true` param a literal
value must equal that trusted signed-in owner, and a default must be `"$me"` rather than an arbitrary literal id. The
schema checks the exact canonical value after resolution and normalization, including a published default; the
params a read does not supply are left out. An events source declares no params: its `since` may always be relative.

## Exports

| Export | Does |
|---|---|
| `resolveParams` | `resolveParams(declared, given, context)`: a snapshot read's params, or every problem |
| `resolveSince` | `resolveSince(since, context)`: an events read's `since` |
| `resolveRelativeTime` | one relative time, as a UTC ISO date-time |
| `resolveWindow` | a named window, midnight to midnight |
| `ParamsContext` | `{ now, timeZone, me? }` |
| `ParamSpec` | one manifest param: its JSON Schema, with `binding?`, `relative?`, `me?`, `required?` and `describe?` |
| `ME`, `WINDOWS`, `WindowName`, `ResolvedWindow` | the marker, the windows and their shapes |
| `MAX_RELATIVE_DAYS`, `isTimeZone` | the bound, and whether the runtime knows a zone |

## Example

```js
import { resolveParams, resolveSince } from "@we-the-rebel-alliance/plugin-contract/params"

const context = { now: new Date("2026-11-24T09:41:00Z"), timeZone: "Europe/Amsterdam", me: "mailto:sam@example.com" }

resolveSince("-1d", context)                         // { ok: true, value: "2026-11-23T09:41:00.000Z" }
resolveParams({ window: { relative: true } }, { window: "today" }, context)
// { ok: true, value: { window: { since: "2026-11-23T23:00:00.000Z", until: "2026-11-24T23:00:00.000Z" } } }
resolveParams({ owner: { me: true } }, { owner: "$me" }, context)
// { ok: true, value: { owner: "mailto:sam@example.com" } }
resolveParams({ limit: { type: "integer", minimum: 1, maximum: 10 } }, { limit: 5 }, context)
// { ok: true, value: { limit: 5 } }
```

`resolveParams` itself accepts the legacy raw annotation shape for callers that already use it; the manifest check
requires each snapshot param to publish a binding (or a truthful `trusted` default from `relative`/`me`).

A param the source does not declare is refused, and so is `$me` where the param does not allow it, one that fails its
JSON Schema, and a required one the read leaves out.
